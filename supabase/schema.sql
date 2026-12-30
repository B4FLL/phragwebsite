-- Run in Supabase: Dashboard > SQL Editor > New query > paste > Run.
-- Safe to run more than once: it skips anything that already exists.

create table if not exists public.reports (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  lat          double precision not null check (lat between 36.9 and 42.1),
  lng          double precision not null check (lng between -114.1 and -108.9),
  observed_on  date not null check (observed_on <= current_date),
  id_guess     text not null check (id_guess in ('invasive','native','unsure')),
  patch_size   text not null check (patch_size in ('single','small','medium','large')),
  notes        text check (char_length(notes) <= 1000),
  reporter     text check (char_length(reporter) <= 80),
  status       text not null default 'unverified' check (status in ('unverified','verified','rejected')),
  expert_note  text check (char_length(expert_note) <= 1000),
  verified_by  uuid references auth.users(id)
);

-- People allowed to verify reports. Add a row per expert (their auth.users id).
create table if not exists public.experts (
  user_id uuid primary key references auth.users(id) on delete cascade
);

alter table public.reports enable row level security;
alter table public.experts enable row level security;

-- Anyone may submit, but only as "unverified".
drop policy if exists "anyone can submit" on public.reports;
create policy "anyone can submit" on public.reports
  for insert to anon, authenticated
  with check (status = 'unverified' and verified_by is null and expert_note is null);

-- Experts can read exact data and change status.
drop policy if exists "experts read" on public.reports;
create policy "experts read" on public.reports
  for select to authenticated
  using (exists (select 1 from public.experts e where e.user_id = auth.uid()));

drop policy if exists "experts update" on public.reports;
create policy "experts update" on public.reports
  for update to authenticated
  using (exists (select 1 from public.experts e where e.user_id = auth.uid()))
  with check (exists (select 1 from public.experts e where e.user_id = auth.uid()));

drop policy if exists "experts see own row" on public.experts;
create policy "experts see own row" on public.experts
  for select to authenticated using (user_id = auth.uid());

-- Optional size in acres (its limits are set in site-history.sql). Here too so the view below
-- can list it, and so re-running this file doesn't try to drop it from the view.
alter table public.reports add column if not exists area_acres numeric;
-- From the report form (all optional): what the plants look like now, whether the reporter owns or
-- manages the land, and whether they asked to keep it off the public map. Private reports are
-- left out of the view below, so only experts see them. The landowner flag is never public.
alter table public.reports add column if not exists plant_stage text;
alter table public.reports drop constraint if exists reports_plant_stage_check;
alter table public.reports add constraint reports_plant_stage_check
  check (plant_stage is null or plant_stage in ('green', 'flowering', 'seeds', 'dead'));
alter table public.reports add column if not exists landowner boolean not null default false;
alter table public.reports add column if not exists private boolean not null default false;
-- Why the notes are held for a moderator (auto-moderation.sql); held notes stay off the public map.
alter table public.reports add column if not exists held_reason text;

-- Public map reads this view: coordinates rounded to 2 decimals (~1 km) to
-- protect private land, and rejected reports are hidden.
create or replace view public.public_reports as
  select id, round(lat::numeric, 2)::float8 as lat, round(lng::numeric, 2)::float8 as lng,
         observed_on, id_guess, patch_size, case when held_reason is null then notes end as notes,
         status, expert_note, created_at, area_acres, plant_stage
  from public.reports
  where status <> 'rejected' and not private;

grant select on public.public_reports to anon, authenticated;
-- Views are for reading only. Supabase gives visitors every right on new tables and views by
-- default, and a simple view like this one would otherwise let anyone change or delete reports
-- through it (the view skips the table's row rules). Every public_* view does the same.
revoke insert, update, delete, truncate, references, trigger on public.public_reports from anon, authenticated;
grant insert on public.reports to anon, authenticated;


-- ---------- Spam limit on public reports ----------
-- Anyone can file a report without signing in, so the database itself caps how many one connection
-- can send per hour (the form's own checks can be skipped by a script). Each report remembers a
-- one-way hash of where it came from, never the address itself. A second, overall cap stops a flood
-- from many addresses.
alter table public.reports add column if not exists submitter_hash text;

-- A secret only the database knows, mixed into those hashes so they can't be turned back into an
-- address by trying every possible one. No policies and no grants: nobody reads it from the site.
create table if not exists public.private_settings (
  name  text primary key,
  value text not null
);
alter table public.private_settings enable row level security;
revoke all on public.private_settings from anon, authenticated;
insert into public.private_settings (name, value)
values ('hash_pepper', md5(random()::text || clock_timestamp()::text) || md5(random()::text || gen_random_uuid()::text))
on conflict (name) do nothing;

-- The one-way hash of a connection, for spam limits. Used by limit_reports() and site-history.sql.
create or replace function public.connection_hash(p_kind text) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  headers json;
  ip text;
begin
  begin
    headers := current_setting('request.headers', true)::json;
  exception when others then headers := null;
  end;
  ip := coalesce(headers ->> 'cf-connecting-ip',
                 trim(split_part(coalesce(headers ->> 'x-forwarded-for', ''), ',', 1)), '');
  if ip = '' then return null; end if;
  return md5((select value from public.private_settings where name = 'hash_pepper') || ':' || p_kind || ':' || ip);
end $$;
revoke execute on function public.connection_hash(text) from public, anon, authenticated;

create or replace function public.limit_reports() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- The time comes from the database: a back-dated or future-dated report would dodge the limits
  -- below or block everyone else.
  new.created_at := now();
  new.submitter_hash := public.connection_hash('reports');  -- never trust a value sent by the client
  -- Hashes are only needed for the last hour's limit: forget older ones.
  update public.reports set submitter_hash = null
  where submitter_hash is not null and created_at < now() - interval '2 hours';

  if new.submitter_hash is not null and
     (select count(*) from public.reports
      where submitter_hash = new.submitter_hash and created_at > now() - interval '1 hour') >= 6 then
    raise exception 'Too many reports from this connection. Please try again in an hour.';
  end if;
  if (select count(*) from public.reports where created_at > now() - interval '1 hour') >= 100 then
    raise exception 'Too many reports right now. Please try again in an hour.';
  end if;
  return new;
end $$;

drop trigger if exists reports_limit on public.reports;
create trigger reports_limit before insert on public.reports
  for each row execute function public.limit_reports();

-- Hashes made before the secret existed could be reversed: drop them all (this only resets the
-- hourly limit once). Pull back any report dated in the future (it would count against the
-- hourly limit forever).
update public.reports set submitter_hash = null where submitter_hash is not null;
update public.reports set created_at = now() where created_at > now();
