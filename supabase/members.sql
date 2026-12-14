-- Approved-email list: run AFTER schema.sql and cms.sql. Safe to run more than once.
-- Supabase > SQL Editor > New query > paste > Run.
--
-- To add a member: Table Editor > member_emails > Insert row > type their email,
-- pick a role (editor or expert), Save. When they sign in with that email they get the role.
-- (Editors can also do this on the website's My account page; see access-requests.sql.)
-- The old `editors` and `experts` tables are no longer used: their rows are moved into
-- member_emails below, so nobody can hold a role that the member list doesn't show.
--
-- Also here, because every later file uses them:
--   - owners: editors who can't be removed from the website and who alone can add or remove
--     editors there. Change it only in the dashboard (Table Editor > owners).
--   - audit_log: a record of who did what (members, report decisions, moderation, deletions)
--     that nobody can change or delete from the website. Editors read it on My account.

do $$ begin
  create type public.member_role as enum ('editor', 'expert');
exception when duplicate_object then null;
end $$;

create table if not exists public.member_emails (
  email    text not null check (email ~ '^[^@\s]+@[^@\s]+$'),
  role     public.member_role not null,
  note     text,
  added_at timestamptz not null default now(),
  primary key (email, role)
);

-- Emails are matched in lowercase, so store them that way however they were typed.
create or replace function public.normalize_member_email() returns trigger
language plpgsql as $$
begin
  new.email := lower(btrim(new.email));
  return new;
end $$;

drop trigger if exists member_emails_normalize on public.member_emails;
create trigger member_emails_normalize
  before insert or update on public.member_emails
  for each row execute function public.normalize_member_email();

-- No policies on purpose: nobody can read or change this list through the website.
-- You manage it from the Supabase dashboard, which isn't blocked by these rules.
alter table public.member_emails enable row level security;

-- ---------- Who is signed in ----------
-- Their sign-in email, only once it has been confirmed (a magic link opened, or Google's word).
-- Roles never come from an unconfirmed address, so nobody can claim an approved email by
-- signing up with it before its owner does.
create or replace function public.my_email() returns text
language sql stable security definer set search_path = public as $$
  select lower(u.email) from auth.users u where u.id = auth.uid() and u.email_confirmed_at is not null;
$$;
revoke execute on function public.my_email() from public, anon, authenticated;

create or replace function public.is_editor() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.member_emails where role = 'editor' and email = public.my_email());
$$;

create or replace function public.is_expert() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.member_emails where role = 'expert' and email = public.my_email());
$$;

revoke execute on function public.is_editor(), public.is_expert() from public, anon;
grant execute on function public.is_editor(), public.is_expert() to authenticated;

-- Move anyone still in the old editors/experts tables into member_emails (once; safe to repeat).
insert into public.member_emails (email, role, note)
select lower(u.email), 'editor', 'Moved from the old editors table'
from public.editors e join auth.users u on u.id = e.user_id where u.email is not null
on conflict (email, role) do nothing;
insert into public.member_emails (email, role, note)
select lower(u.email), 'expert', 'Moved from the old experts table'
from public.experts x join auth.users u on u.id = x.user_id where u.email is not null
on conflict (email, role) do nothing;
delete from public.editors;
delete from public.experts;

-- ---------- Owners ----------
create table if not exists public.owners (
  email    text primary key check (email = lower(btrim(email))),
  added_at timestamptz not null default now()
);
alter table public.owners enable row level security;  -- no policies: dashboard only
revoke all on public.owners from anon, authenticated;
-- The first time this runs, everyone who is an editor today becomes an owner.
insert into public.owners (email)
select m.email from public.member_emails m
where m.role = 'editor' and not exists (select 1 from public.owners)
on conflict do nothing;

create or replace function public.is_owner() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_editor() and exists (select 1 from public.owners where email = public.my_email());
$$;
revoke execute on function public.is_owner() from public, anon;
grant execute on function public.is_owner() to authenticated;

-- ---------- Activity log ----------
create table if not exists public.audit_log (
  id          bigint generated always as identity primary key,
  at          timestamptz not null default now(),
  actor_id    uuid,
  actor_email text,
  action      text not null,
  target      text,
  details     jsonb
);
create index if not exists audit_log_actor on public.audit_log (actor_id, action, at);
alter table public.audit_log enable row level security;  -- no policies: written only by the functions here
revoke all on public.audit_log from anon, authenticated;

create or replace function public.log_action(p_action text, p_target text default null, p_details jsonb default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (actor_id, actor_email, action, target, details)
  values (auth.uid(), coalesce(public.my_email(), lower(auth.jwt() ->> 'email')), p_action, p_target, p_details);
end $$;
revoke execute on function public.log_action(text, text, jsonb) from public, anon, authenticated;

-- Editors only: the newest entries first, 100 at a time (pass the last id seen for older ones).
create or replace function public.list_audit_log(p_before bigint default null, p_limit int default 100)
returns table (id bigint, at timestamptz, actor_email text, action text, target text, details jsonb)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_editor() then raise exception 'Editors only.'; end if;
  return query
    select a.id, a.at, a.actor_email, a.action, a.target, a.details from public.audit_log a
    where p_before is null or a.id < p_before
    order by a.id desc limit least(greatest(coalesce(p_limit, 100), 1), 200);
end $$;
revoke execute on function public.list_audit_log(bigint, int) from public, anon;
grant execute on function public.list_audit_log(bigint, int) to authenticated;

-- Counts only (no names, emails or values) of what happened after the given log and history ids,
-- for the hourly alert in .github/workflows/activity-alerts.yml, which posts them on the public
-- GitHub repository so the team gets an email. Anyone may call it, since the counts end up public
-- anyway. With no ids it returns just the latest ids, to start from. Looks back at most 7 days.
create or replace function public.activity_digest(p_after_log bigint default null, p_after_save bigint default null)
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'last_log', (select coalesce(max(id), 0) from public.audit_log),
    'last_save', (select coalesce(max(id), 0) from public.site_content_history),
    'actions', coalesce((select jsonb_object_agg(action, n) from (
        select action, count(*) n from public.audit_log
        where p_after_log is not null and id > p_after_log and at > now() - interval '7 days'
        group by action) a), '{}'::jsonb),
    'people', (select count(distinct who) from (
        select actor_id who from public.audit_log
        where p_after_log is not null and id > p_after_log and at > now() - interval '7 days'
        union all
        select changed_by from public.site_content_history
        where p_after_save is not null and id > p_after_save and changed_at > now() - interval '7 days') x),
    'saves', (select count(*) from public.site_content_history
              where p_after_save is not null and id > p_after_save and changed_at > now() - interval '7 days'),
    'savers', (select count(distinct changed_by) from public.site_content_history
               where p_after_save is not null and id > p_after_save and changed_at > now() - interval '7 days'),
    'keys', coalesce((select jsonb_agg(key order by key) from (
        select distinct key from public.site_content_history
        where p_after_save is not null and id > p_after_save and changed_at > now() - interval '7 days'
        order by key limit 25) k), '[]'::jsonb));
$$;
revoke execute on function public.activity_digest(bigint, bigint) from public;
grant execute on function public.activity_digest(bigint, bigint) to anon, authenticated;

-- ---------- Map reports: what experts may do ----------
drop policy if exists "experts read" on public.reports;
create policy "experts read" on public.reports
  for select to authenticated using (public.is_expert());

-- Experts change a report's status and note, nothing else (not its place, words or date).
drop policy if exists "experts update" on public.reports;
create policy "experts update" on public.reports
  for update to authenticated
  using (public.is_expert()) with check (public.is_expert());
revoke update on public.reports from anon, authenticated;
grant update (status, expert_note, verified_by) on public.reports to authenticated;

-- Who decided is always the person signed in (never a name sent by the browser), and every
-- decision is logged.
alter table public.reports add column if not exists decided_at timestamptz;
create or replace function public.stamp_report_decision() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status or new.expert_note is distinct from old.expert_note then
    new.verified_by := case when new.status = 'unverified' then null else auth.uid() end;
    if new.status is distinct from old.status then
      new.decided_at := case when new.status = 'unverified' then null else now() end;
    end if;
    perform public.log_action('report_' || new.status, new.id::text,
      jsonb_build_object('from', old.status, 'note', new.expert_note));
  else
    new.verified_by := old.verified_by;
    new.decided_at := old.decided_at;
  end if;
  return new;
end $$;
drop trigger if exists reports_stamp_decision on public.reports;
create trigger reports_stamp_decision before update on public.reports
  for each row execute function public.stamp_report_decision();

-- Deleting for good goes through delete_rejected_report() only: a report rejected at least 7 days
-- ago (so a wrong or hostile rejection can still be undone), at most 30 a day per expert, and
-- logged with its contents so it could be put back from the dashboard.
drop policy if exists "experts delete rejected" on public.reports;
revoke delete on public.reports from anon, authenticated;
create or replace function public.delete_rejected_report(p_id uuid) returns text
language plpgsql security definer set search_path = public as $$
declare
  r public.reports;
begin
  if not public.is_expert() then raise exception 'Experts only.'; end if;
  select * into r from public.reports where id = p_id;
  if r.id is null then raise exception 'That report is gone. Someone may have already deleted it.'; end if;
  if r.status <> 'rejected' then raise exception 'Only rejected reports can be deleted.'; end if;
  if r.decided_at is not null and r.decided_at > now() - interval '7 days' then
    raise exception 'A report can be deleted for good 7 days after it was rejected, so a mistake can still be undone. It stays off the public map until then.';
  end if;
  if (select count(*) from public.audit_log where actor_id = auth.uid() and action = 'report_deleted'
      and at > now() - interval '1 day') >= 30 then
    raise exception 'You''ve deleted a lot of reports today. Please wait until tomorrow.';
  end if;
  delete from public.reports where id = p_id;
  perform public.log_action('report_deleted', p_id::text, to_jsonb(r) - 'submitter_hash' - 'contact');
  return r.photo_path;
end $$;
revoke execute on function public.delete_rejected_report(uuid) from public, anon;
grant execute on function public.delete_rejected_report(uuid) to authenticated;

-- ---------- Website text and photos ----------
drop policy if exists "editors add content" on public.site_content;
create policy "editors add content" on public.site_content
  for insert to authenticated with check (public.is_editor());

drop policy if exists "editors change content" on public.site_content;
create policy "editors change content" on public.site_content
  for update to authenticated
  using (public.is_editor()) with check (public.is_editor());

drop policy if exists "editors read history" on public.site_content_history;
create policy "editors read history" on public.site_content_history
  for select to authenticated using (public.is_editor());

-- Editors only: earlier versions of the given keys (and of boxes whose key starts with one of the
-- prefixes), newest first, with the email of who saved each one.
create or replace function public.content_history(p_keys text[], p_prefixes text[] default '{}', p_limit int default 200)
returns table (id bigint, key text, value text, changed_at timestamptz, changed_by_email text)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_editor() then raise exception 'Editors only.'; end if;
  return query
    select h.id, h.key, h.value, h.changed_at, lower(u.email)::text
    from public.site_content_history h left join auth.users u on u.id = h.changed_by
    where h.key = any (p_keys) or exists (select 1 from unnest(p_prefixes) p where h.key like p || '-%')
    order by h.changed_at desc, h.id desc limit least(greatest(coalesce(p_limit, 200), 1), 500);
end $$;
revoke execute on function public.content_history(text[], text[], int) from public, anon;
grant execute on function public.content_history(text[], text[], int) to authenticated;

-- Photo uploads: editors only, named the way the site names them, at most 30 an hour site-wide.
create or replace function public.site_image_quota_ok() returns boolean
language sql stable security definer set search_path = '' as $$
  select count(*) < 30 from storage.objects
  where bucket_id = 'site-images' and created_at > now() - interval '1 hour';
$$;
revoke execute on function public.site_image_quota_ok() from public, anon;
grant execute on function public.site_image_quota_ok() to authenticated;

drop policy if exists "editors upload photos" on storage.objects;
create policy "editors upload photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'site-images' and public.is_editor()
              and name ~ '^[a-z0-9-]{1,64}-[0-9]{13}\.jpg$' and public.site_image_quota_ok());
