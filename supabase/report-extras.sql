-- Extras for map sighting reports: an optional photo, an optional contact email, and the reporter's private status link.
-- Run AFTER schema.sql and members.sql (it uses is_expert() from members.sql). Safe to run more than once.
--
-- Supabase > SQL Editor > New query > paste > Run.
--
-- Who sees what:
--   - Photos and contact emails are seen ONLY by experts. The public map reads the public_reports
--     view, which lists its columns by name and doesn't include either of them.
--   - Anyone can attach a photo when reporting (no sign-in needed, like the report itself). Photos
--     go to a PRIVATE bucket that visitors can upload to but never read, list or overwrite.

-- ---------- New columns ----------
alter table public.reports add column if not exists photo_path text;
alter table public.reports add column if not exists contact text;

-- A photo path is always "<random id>.jpg", made by the site. Nothing else is accepted.
alter table public.reports drop constraint if exists reports_photo_path_check;
alter table public.reports add constraint reports_photo_path_check
  check (photo_path is null or photo_path ~ '^[0-9a-f-]{36}\.jpg$');

-- A contact is a plain email address, at most 200 characters.
alter table public.reports drop constraint if exists reports_contact_check;
alter table public.reports add constraint reports_contact_check
  check (contact is null or (char_length(contact) <= 200 and contact ~* '^[^@\s]+@[^@\s]+\.[^@\s]+$'));

-- ---------- Private status link for the reporter ----------
-- When a report is sent, the reporter's browser makes a random key (a UUID), sends it with the report and
-- keeps it (plus a private link, map.html#my-report=<key>). Only a SHA-256 hash of the key is stored, so
-- nobody reading the table (experts included) can rebuild the link. report_status() takes keys and
-- returns just the status, the decision date and the expert note of the matching reports: no location,
-- name or email. A key is 122 random bits, so guessing one isn't practical.
alter table public.reports add column if not exists status_key text;
alter table public.reports drop constraint if exists reports_status_key_check;
alter table public.reports add constraint reports_status_key_check
  check (status_key is null or status_key ~ '^[0-9a-f]{64}$');
create index if not exists reports_status_key on public.reports (status_key) where status_key is not null;

-- Hash the key on the way in (it must be a random UUID, not a ready-made hash) and never let it change.
create or replace function public.hash_status_key() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'UPDATE' then
    new.status_key := old.status_key;
  elsif new.status_key is not null then
    if new.status_key !~ '^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
      raise exception 'That status key isn''t valid.';
    end if;
    new.status_key := encode(sha256(convert_to(new.status_key, 'UTF8')), 'hex');
  end if;
  return new;
end $$;
revoke execute on function public.hash_status_key() from public, anon, authenticated;
drop trigger if exists reports_hash_status_key on public.reports;
create trigger reports_hash_status_key before insert or update on public.reports
  for each row execute function public.hash_status_key();

create or replace function public.report_status(p_keys text[])
returns table (key text, status text, decided_at timestamptz, observed_on date, expert_note text)
language plpgsql stable security definer set search_path = public as $$
#variable_conflict use_column
begin
  if coalesce(array_length(p_keys, 1), 0) > 50 then
    raise exception 'Ask about at most 50 reports at a time.';
  end if;
  return query
    select k.k, r.status, r.decided_at, r.observed_on, r.expert_note
    from unnest(p_keys) as k(k)
    join public.reports r on r.status_key = encode(sha256(convert_to(k.k, 'UTF8')), 'hex')
    where k.k ~ '^[0-9a-f-]{36}$';
end $$;
revoke execute on function public.report_status(text[]) from public;
grant execute on function public.report_status(text[]) to anon, authenticated;

-- ---------- Photo storage ----------
-- Private, JPEG only (the site re-draws every photo as a JPEG, which also strips hidden location data),
-- at most 5 MB each.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('report-photos', 'report-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do update set public = false, file_size_limit = 5242880, allowed_mime_types = array['image/jpeg'];

-- Spam brake for uploads, which need no sign-in: at most 60 report photos per hour across the whole site.
-- (Reports themselves are already limited by limit_reports() in schema.sql.)
create or replace function public.report_photo_quota_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) < 60 from storage.objects
  where bucket_id = 'report-photos' and created_at > now() - interval '1 hour';
$$;
grant execute on function public.report_photo_quota_ok() to anon, authenticated;

-- Per connection too, so one person can't use up the whole hour's quota: the website first asks
-- report_photo_slot() for a one-time name (at most 6 an hour per connection, judged by the same
-- secret-mixed hash as reports, kept 2 hours), and storage accepts only a name handed out in the
-- last 30 minutes. Each name works once, because uploads can't overwrite.
create table if not exists public.report_photo_slots (
  name       text primary key check (name ~ '^[0-9a-f-]{36}$'),
  conn_hash  text,
  created_at timestamptz not null default now()
);
alter table public.report_photo_slots enable row level security;   -- no policies: functions only
revoke all on public.report_photo_slots from anon, authenticated;

create or replace function public.report_photo_slot() returns text
language plpgsql volatile security definer set search_path = public as $$
declare v_hash text := public.connection_hash('report-photos'); v_name text := gen_random_uuid()::text;
begin
  delete from public.report_photo_slots where created_at < now() - interval '2 hours';
  if (select count(*) from public.report_photo_slots where conn_hash = v_hash and created_at > now() - interval '1 hour') >= 6 then
    raise exception 'You''ve attached a lot of photos in the last hour. Please wait a while before adding more.';
  end if;
  if not public.report_photo_quota_ok() then
    raise exception 'A lot of photos were sent in the last hour. Please wait a while before adding more.';
  end if;
  insert into public.report_photo_slots (name, conn_hash) values (v_name, v_hash);
  return v_name;
end $$;
revoke execute on function public.report_photo_slot() from public;
grant execute on function public.report_photo_slot() to anon, authenticated;

create or replace function public.report_photo_slot_ok(p_name text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.report_photo_slots
                 where name || '.jpg' = p_name and created_at > now() - interval '30 minutes');
$$;
revoke execute on function public.report_photo_slot_ok(text) from public;
grant execute on function public.report_photo_slot_ok(text) to anon, authenticated;

drop policy if exists "anyone uploads a report photo" on storage.objects;
create policy "anyone uploads a report photo" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'report-photos'
              and name ~ '^[0-9a-f-]{36}\.jpg$'
              and public.report_photo_slot_ok(name)
              and public.report_photo_quota_ok());

drop policy if exists "experts read report photos" on storage.objects;
create policy "experts read report photos" on storage.objects
  for select to authenticated
  using (bucket_id = 'report-photos' and public.is_expert());

-- So deleting a rejected report for good can take its photo with it. Only a photo that no report
-- uses any more can be deleted, so the photos of existing reports can't be wiped.
drop policy if exists "experts delete report photos" on storage.objects;
create policy "experts delete report photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'report-photos' and public.is_expert()
         and not exists (select 1 from public.reports r where r.photo_path = storage.objects.name));
