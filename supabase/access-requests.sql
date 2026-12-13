-- Access requests and member management from the website. Run AFTER members.sql.
-- Safe to run more than once. Supabase > SQL Editor > New query > paste > Run.
--
-- Anyone signed in can ask to become an editor or an expert from the My account page. Editors
-- see the waiting requests on their own My account page (and a number on the menu's account
-- button), and approve or decline them there. Approving adds the person's email to
-- member_emails, exactly as if an admin had typed it in the Table Editor. Editors can also add
-- and remove members by email from the same page, so nobody needs the Supabase dashboard.
--
-- Everything goes through the functions below. The request table has no policies, so the
-- website can't read or change it directly; each function checks who is asking.

create table if not exists public.access_requests (
  user_id      uuid not null references auth.users (id) on delete cascade,
  email        text not null,
  role         public.member_role not null,
  note         text not null default '' check (char_length(note) <= 300),
  requested_at timestamptz not null default now(),
  primary key (user_id, role)
);
alter table public.access_requests enable row level security;

-- The signed-in person asks for a role. The email comes from their verified sign-in, never
-- from what they type. Asking again just updates the note.
create or replace function public.request_access(p_role public.member_role, p_note text default '')
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(auth.jwt() ->> 'email');
begin
  if auth.uid() is null or coalesce(v_email, '') = '' then
    raise exception 'Sign in first.';
  end if;
  if exists (select 1 from public.member_emails where email = v_email and role = p_role) then
    return; -- already has it
  end if;
  insert into public.access_requests (user_id, email, role, note)
  values (auth.uid(), v_email, p_role, left(btrim(coalesce(p_note, '')), 300))
  on conflict (user_id, role) do update set note = excluded.note, requested_at = now();
end $$;

-- Roles the signed-in person is still waiting for.
create or replace function public.my_access_requests()
returns table (role public.member_role, requested_at timestamptz)
language sql stable security definer set search_path = public as $$
  select r.role, r.requested_at from public.access_requests r where r.user_id = auth.uid();
$$;

-- The person withdraws their own request.
create or replace function public.cancel_access_request(p_role public.member_role)
returns void language sql security definer set search_path = public as $$
  delete from public.access_requests where user_id = auth.uid() and role = p_role;
$$;

-- Editors only: waiting requests, oldest first.
create or replace function public.list_access_requests()
returns table (user_id uuid, email text, role public.member_role, note text, requested_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_editor() then raise exception 'Editors only.'; end if;
  return query
    select r.user_id, r.email, r.role, r.note, r.requested_at
    from public.access_requests r order by r.requested_at;
end $$;

-- Editors only: how many are waiting (for the number on the menu button).
create or replace function public.count_access_requests()
returns integer language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_editor() then return 0; end if;
  return (select count(*) from public.access_requests);
end $$;

-- Editors only: approve (adds the email to member_emails) or decline (just removes the request).
create or replace function public.decide_access_request(p_user uuid, p_role public.member_role, p_approve boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email text;
begin
  if not public.is_editor() then raise exception 'Editors only.'; end if;
  delete from public.access_requests where user_id = p_user and role = p_role returning email into v_email;
  if v_email is null then raise exception 'That request is gone. Someone may have already handled it.'; end if;
  if p_approve then
    insert into public.member_emails (email, role, note)
    values (v_email, p_role, 'Approved on the website by ' || lower(auth.jwt() ->> 'email'))
    on conflict (email, role) do nothing;
  end if;
end $$;

-- Editors only: the member list.
create or replace function public.list_members()
returns table (email text, role public.member_role, note text, added_at timestamptz)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_editor() then raise exception 'Editors only.'; end if;
  return query select m.email, m.role, m.note, m.added_at from public.member_emails m order by m.role, m.email;
end $$;

-- Editors only: add someone by email before (or after) they sign in.
create or replace function public.add_member(p_email text, p_role public.member_role)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if not public.is_editor() then raise exception 'Editors only.'; end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then raise exception 'That doesn''t look like an email address.'; end if;
  insert into public.member_emails (email, role, note)
  values (v_email, p_role, 'Added on the website by ' || lower(auth.jwt() ->> 'email'))
  on conflict (email, role) do nothing;
  -- Their waiting request for this role, if any, is now answered.
  delete from public.access_requests where email = v_email and role = p_role;
end $$;

-- Editors only: remove a role. An editor can't remove their own editor role, so the team can't
-- lock itself out by accident (another editor, or the Supabase dashboard, can).
create or replace function public.remove_member(p_email text, p_role public.member_role)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_email text := lower(btrim(coalesce(p_email, '')));
begin
  if not public.is_editor() then raise exception 'Editors only.'; end if;
  if p_role = 'editor' and v_email = lower(auth.jwt() ->> 'email') then
    raise exception 'You can''t remove your own editor access. Ask another editor.';
  end if;
  delete from public.member_emails where email = v_email and role = p_role;
end $$;

revoke execute on function
  public.request_access(public.member_role, text), public.my_access_requests(),
  public.cancel_access_request(public.member_role), public.list_access_requests(),
  public.count_access_requests(), public.decide_access_request(uuid, public.member_role, boolean),
  public.list_members(), public.add_member(text, public.member_role),
  public.remove_member(text, public.member_role)
  from public, anon;
grant execute on function
  public.request_access(public.member_role, text), public.my_access_requests(),
  public.cancel_access_request(public.member_role), public.list_access_requests(),
  public.count_access_requests(), public.decide_access_request(uuid, public.member_role, boolean),
  public.list_members(), public.add_member(text, public.member_role),
  public.remove_member(text, public.member_role)
  to authenticated;
