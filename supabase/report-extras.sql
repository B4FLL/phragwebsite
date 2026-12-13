-- Extras for map sighting reports: an optional photo and an optional contact email.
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

drop policy if exists "anyone uploads a report photo" on storage.objects;
create policy "anyone uploads a report photo" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'report-photos'
              and name ~ '^[0-9a-f-]{36}\.jpg$'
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
