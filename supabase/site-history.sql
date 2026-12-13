-- Site history: re-visit checks and a treatment log on any map dot, plus the size in acres on reports.
-- Run AFTER schema.sql and members.sql (it uses is_expert()/is_editor()). Safe to run more than once.
-- Supabase > SQL Editor > New query > paste > Run.
--
-- What it allows:
--   - Anyone (no sign-in, like reporting) can add a dated CHECK to a dot: still there, bigger,
--     smaller, or gone. Capped per connection and overall, like reports.
--   - Signed-in people can add a TREATMENT: method, date, who did it, and whether it worked.
--   - The person who logged a treatment, and any expert or editor, can update whether it worked.
--   - The same people (and, for checks, experts and editors) can delete an entry.
--
-- A "site" is the dot's id: "inat-<number>", "gbif-<number>" (the public records in data/),
-- or "report-<report id>" (a community report).

-- ---------- Size in acres on reports (optional) ----------
alter table public.reports add column if not exists area_acres numeric;
alter table public.reports drop constraint if exists reports_area_acres_check;
alter table public.reports add constraint reports_area_acres_check
  check (area_acres is null or (area_acres > 0 and area_acres <= 100000));

-- The public view gets the new column (at the end; schema.sql defines the same view the same way).
create or replace view public.public_reports as
  select id, round(lat::numeric, 2)::float8 as lat, round(lng::numeric, 2)::float8 as lng,
         observed_on, id_guess, patch_size, notes, status, expert_note, created_at, area_acres
  from public.reports
  where status <> 'rejected';
grant select on public.public_reports to anon, authenticated;

-- ---------- Checks and treatments ----------
create table if not exists public.site_events (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  site           text not null check (site ~ '^(inat|gbif)-[0-9]{1,20}$' or site ~ '^report-[0-9a-f-]{36}$'),
  kind           text not null check (kind in ('check', 'treatment')),
  happened_on    date not null check (happened_on >= date '2000-01-01' and happened_on <= current_date + 1),
  condition      text check (condition in ('still_there', 'bigger', 'smaller', 'gone')),
  method         text check (method in ('herbicide', 'mowing', 'grazing', 'burning', 'other')),
  done_by        text check (char_length(done_by) <= 120),
  outcome        text check (outcome in ('not_checked', 'worked', 'partly', 'did_not_work')),
  notes          text check (char_length(notes) <= 500),
  user_id        uuid references auth.users (id) on delete set null,
  submitter_hash text,
  -- A check has a condition and nothing about treatment; a treatment has a method and an outcome.
  constraint site_events_shape check (
    (kind = 'check' and condition is not null and method is null and done_by is null and outcome is null)
    or (kind = 'treatment' and method is not null and outcome is not null and condition is null))
);
create index if not exists site_events_site on public.site_events (site);
alter table public.site_events enable row level security;

-- Who added it comes from the sign-in, never from the browser. Spam limit like limit_reports():
-- 10 entries per hour from one connection, 200 per hour overall. A report must exist and not be rejected.
create or replace function public.prepare_site_event() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  headers json;
  ip text;
begin
  new.user_id := auth.uid();
  if new.kind = 'treatment' and new.user_id is null then
    raise exception 'Sign in to log a treatment.';
  end if;
  if new.site like 'report-%' and not exists (
       select 1 from public.reports where id = substr(new.site, 8)::uuid and status <> 'rejected') then
    raise exception 'That report no longer exists.';
  end if;
  begin
    headers := current_setting('request.headers', true)::json;
  exception when others then headers := null;
  end;
  ip := coalesce(headers ->> 'cf-connecting-ip',
                 trim(split_part(coalesce(headers ->> 'x-forwarded-for', ''), ',', 1)), '');
  new.submitter_hash := case when ip = '' then null else md5('phrag-site-events:' || ip) end;
  if new.submitter_hash is not null and
     (select count(*) from public.site_events
      where submitter_hash = new.submitter_hash and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'Too many updates from this connection. Please try again in an hour.';
  end if;
  if (select count(*) from public.site_events where created_at > now() - interval '1 hour') >= 200 then
    raise exception 'Too many updates right now. Please try again in an hour.';
  end if;
  return new;
end $$;

drop trigger if exists site_events_prepare on public.site_events;
create trigger site_events_prepare before insert on public.site_events
  for each row execute function public.prepare_site_event();

grant insert on public.site_events to anon, authenticated;
grant select, delete on public.site_events to authenticated;

drop policy if exists "anyone adds a check, signed-in people add treatments" on public.site_events;
create policy "anyone adds a check, signed-in people add treatments" on public.site_events
  for insert to anon, authenticated
  with check (kind = 'check' or auth.uid() is not null);

-- Deleting needs to see the row first, so the same people can read those rows directly.
-- Everyone else reads public_site_events below, which leaves out who added each entry.
drop policy if exists "own entries, experts and editors read" on public.site_events;
create policy "own entries, experts and editors read" on public.site_events
  for select to authenticated
  using (user_id = auth.uid() or public.is_expert() or public.is_editor());

drop policy if exists "own entries, experts and editors delete" on public.site_events;
create policy "own entries, experts and editors delete" on public.site_events
  for delete to authenticated
  using (user_id = auth.uid() or public.is_expert() or public.is_editor());

-- Whether a treatment worked, updated later by whoever logged it or an expert or editor.
create or replace function public.set_treatment_outcome(p_id uuid, p_outcome text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_outcome not in ('not_checked', 'worked', 'partly', 'did_not_work') then
    raise exception 'Unknown follow-up.';
  end if;
  update public.site_events set outcome = p_outcome
  where id = p_id and kind = 'treatment'
    and (user_id = auth.uid() or public.is_expert() or public.is_editor());
  if not found then raise exception 'You can''t change that entry.'; end if;
end $$;
revoke execute on function public.set_treatment_outcome(uuid, text) from public, anon;
grant execute on function public.set_treatment_outcome(uuid, text) to authenticated;

-- A report deleted for good takes its history with it.
create or replace function public.drop_report_history() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  delete from public.site_events where site = 'report-' || old.id;
  return old;
end $$;
drop trigger if exists reports_drop_history on public.reports;
create trigger reports_drop_history after delete on public.reports
  for each row execute function public.drop_report_history();

-- ---------- What the public sees ----------
-- Everything except who added it. by_expert marks entries from an approved expert; is_mine tells
-- the signed-in viewer which entries are theirs (they, experts and editors may update or delete them).
create or replace view public.public_site_events as
  select e.id, e.created_at, e.site, e.kind, e.happened_on, e.condition, e.method, e.done_by,
         e.outcome, e.notes,
         (e.user_id is not null and (
            exists (select 1 from public.experts x where x.user_id = e.user_id)
            or exists (select 1 from public.member_emails m
                       join auth.users u on lower(u.email) = m.email
                       where u.id = e.user_id and m.role = 'expert'))) as by_expert,
         coalesce(e.user_id = auth.uid(), false) as is_mine
  from public.site_events e;
grant select on public.public_site_events to anon, authenticated;
