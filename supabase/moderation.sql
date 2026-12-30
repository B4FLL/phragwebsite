-- Neighborhood moderation tools. Run AFTER community.sql (and access-requests.sql).
-- Safe to run more than once. Supabase > SQL Editor > New query > paste > Run.
--
-- 1. New members' photos wait for approval. A photo from someone without 3 approved photos yet
--    is saved with approved = false: only the poster and moderators (experts and editors) can
--    see it until a moderator approves it. Experts and editors are trusted from the start.
-- 2. Auto-hide: when 3 different people report the same photo or comment, it is hidden at once
--    (status 'hidden' with hidden_by empty, so moderators can tell it was automatic).
-- 3. A number for moderators: count_moderation() says how many things need a look.
-- 4. Blocking: a moderator can block the account behind a photo or comment. That hides
--    everything the account posted and stops it posting, commenting or reporting. Unblocking
--    puts back what the block hid.
-- 5. Emails: author_emails() tells moderators (only) the sign-in email behind posts/comments.
--
-- community.sql defines the same "approved" column, public views and photo check as this file,
-- so re-running either file keeps unapproved photos out of public view.
--
-- Guard rails against a careless or hostile moderator (the activity log is in members.sql):
--   - every hide, restore, keep-hidden, approval, block, unblock and email look-up is logged, and
--     hidden_by is always the person who did it (it can't be forged or left blank to fake an
--     automatic hide);
--   - moderators can hide but not delete other people's things (community.sql);
--   - blocking is limited to 10 an hour per moderator, and can't be used on someone whose role
--     was taken away in the last 7 days;
--   - email look-ups are capped at 200 items at a time.

-- ---------- 1. Approval ----------
alter table public.posts add column if not exists approved boolean not null default true;
-- Added by auto-moderation.sql (here too so the views below can use them): text held for a
-- moderator stays out of public view, and photo_cleared means a moderator has looked at the photo.
alter table public.posts add column if not exists photo_cleared boolean not null default false;
alter table public.posts add column if not exists held_reason text;
alter table public.comments add column if not exists held_reason text;

-- Views and the photo check: only approved, visible photos (identical copies in community.sql).
create or replace view public.public_posts as
  select p.id, p.created_at, p.author_name,
         case when p.precise then p.lat else round(p.lat::numeric, 2)::float8 end as lat,
         case when p.precise then p.lng else round(p.lng::numeric, 2)::float8 end as lng,
         p.precise, p.taken_on, p.id_guess, p.caption, p.image_path,
         (exists (select 1 from public.experts x where x.user_id = p.user_id)
          or exists (select 1 from public.member_emails m
                     join auth.users u on lower(u.email) = m.email
                     where u.id = p.user_id and m.role = 'expert')) as author_is_expert,
         (select count(*) from public.comments c
            where c.post_id = p.id and c.status = 'visible' and c.held_reason is null)::int as comment_count,
         coalesce(p.user_id = auth.uid(), false) as is_mine,
         p.photo_cleared
  from public.posts p
  where p.status = 'visible' and p.approved;

create or replace view public.public_comments as
  select c.id, c.post_id, c.created_at, c.author_name, c.body,
         (exists (select 1 from public.experts x where x.user_id = c.user_id)
          or exists (select 1 from public.member_emails m
                     join auth.users u on lower(u.email) = m.email
                     where u.id = c.user_id and m.role = 'expert')) as author_is_expert,
         coalesce(c.user_id = auth.uid(), false) as is_mine
  from public.comments c
  join public.posts p on p.id = c.post_id and p.status = 'visible' and p.approved
  where c.status = 'visible' and c.held_reason is null;

grant select on public.public_posts, public.public_comments to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.public_posts, public.public_comments from anon, authenticated;

create or replace function public.photo_is_visible(path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.posts where image_path = path and status = 'visible' and approved);
$$;
grant execute on function public.photo_is_visible(text) to anon, authenticated;

-- Is this account an expert or editor? (By id, for checks about someone other than the caller.)
create or replace function public.user_is_member(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.experts where user_id = p_user)
      or exists (select 1 from public.editors where user_id = p_user)
      or exists (select 1 from public.member_emails m join auth.users u on lower(u.email) = m.email
                 where u.id = p_user);
$$;
revoke execute on function public.user_is_member(uuid) from public, anon, authenticated;

-- ---------- 4. Blocked accounts (the table; the tools are further down) ----------
-- No policies: only the functions below read or change it.
create table if not exists public.blocked_users (
  user_id         uuid primary key references auth.users (id) on delete cascade,
  blocked_at      timestamptz not null default now(),
  blocked_by      uuid references auth.users (id) on delete set null,
  reason          text not null default '' check (char_length(reason) <= 300),
  hidden_posts    uuid[] not null default '{}',   -- what the block hid, so unblocking can put it back
  hidden_comments uuid[] not null default '{}'
);
alter table public.blocked_users enable row level security;
revoke all on public.blocked_users from anon, authenticated;

create or replace function public.is_blocked(p_user uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.blocked_users where user_id = p_user);
$$;
revoke execute on function public.is_blocked(uuid) from public, anon, authenticated;

-- Runs before every new photo: blocked accounts can't post, and new members wait for approval.
-- (The table's insert rule already makes user_id the signed-in person.)
create or replace function public.prepare_post() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_blocked(new.user_id) then
    raise exception 'Your account can''t post here any more. If you think this is a mistake, contact the project team.';
  end if;
  new.approved := public.is_expert() or public.is_editor()
    or (select count(*) from public.posts
        where user_id = new.user_id and approved and status = 'visible') >= 3;
  return new;
end $$;
drop trigger if exists posts_prepare on public.posts;
create trigger posts_prepare before insert on public.posts
  for each row execute function public.prepare_post();

-- Blocked accounts can't comment or report either.
create or replace function public.refuse_blocked() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_blocked(new.user_id) then
    raise exception 'Your account can''t post here any more. If you think this is a mistake, contact the project team.';
  end if;
  return new;
end $$;
drop trigger if exists comments_refuse_blocked on public.comments;
create trigger comments_refuse_blocked before insert on public.comments
  for each row execute function public.refuse_blocked();
drop trigger if exists flags_refuse_blocked on public.flags;
create trigger flags_refuse_blocked before insert on public.flags
  for each row execute function public.refuse_blocked();

-- Moderators only: approve a waiting photo. Remembers who approved it and when. A moderator has
-- now seen the photo, so browsers stop blurring it (photo_cleared, auto-moderation.sql).
alter table public.posts add column if not exists approved_by uuid references auth.users (id) on delete set null;
alter table public.posts add column if not exists approved_at timestamptz;
create or replace function public.approve_post(p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'Experts and editors only.'; end if;
  update public.posts set approved = true, approved_by = auth.uid(), approved_at = now(), photo_cleared = true
  where id = p_id and not approved;
  if not found then
    if exists (select 1 from public.posts where id = p_id) then return; end if;
    raise exception 'That photo is gone. Someone may have already handled it.';
  end if;
  perform public.log_action('post_approved', 'posts:' || p_id, null);
end $$;
revoke execute on function public.approve_post(uuid) from public, anon;
grant execute on function public.approve_post(uuid) to authenticated;

-- ---------- 2. Auto-hide after 3 different reports ----------
-- Only reports that are still open count, and only from accounts at least a day old, so a few
-- brand-new throwaway accounts can't hide things. Experts' and editors' posts are never hidden
-- automatically (a moderator can still hide them).
create or replace function public.auto_hide_reported() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v_author uuid;
  v_hid boolean;
begin
  if (select count(distinct f.user_id) from public.flags f join auth.users u on u.id = f.user_id
      where f.kind = new.kind and f.item_id = new.item_id and f.resolved_at is null
        and u.created_at < now() - interval '1 day') < 3 then
    return null;
  end if;
  if new.kind = 'post' then select user_id into v_author from public.posts where id = new.item_id;
  else select user_id into v_author from public.comments where id = new.item_id;
  end if;
  if v_author is null or public.user_is_member(v_author) then return null; end if;
  perform set_config('phrag.auto_hide', 'on', true);  -- lets stamp_moderation() keep hidden_by empty
  if new.kind = 'post' then
    update public.posts set status = 'hidden', hidden_by = null where id = new.item_id and status = 'visible';
  else
    update public.comments set status = 'hidden', hidden_by = null where id = new.item_id and status = 'visible';
  end if;
  v_hid := found;
  perform set_config('phrag.auto_hide', 'off', true);
  if v_hid then perform public.log_action('auto_hidden', new.kind || ':' || new.item_id, null); end if;
  return null;
end $$;
drop trigger if exists flags_auto_hide on public.flags;
create trigger flags_auto_hide after insert on public.flags
  for each row execute function public.auto_hide_reported();

-- Who hid or restored something is always the person signed in, and every such decision is
-- logged. (Only the automatic hide above may leave hidden_by empty.)
create or replace function public.stamp_moderation() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if current_setting('phrag.auto_hide', true) = 'on' then return new; end if;
  if new.status is distinct from old.status or new.hidden_by is distinct from old.hidden_by then
    new.hidden_by := case when new.status = 'hidden' then auth.uid() else null end;
    if coalesce(current_setting('phrag.quiet', true), '') <> 'on' then
      perform public.log_action(
        case when new.status = 'visible' then 'restored' when old.status = 'hidden' then 'kept_hidden' else 'hidden' end,
        tg_table_name || ':' || new.id, jsonb_build_object('author', new.author_name));
    end if;
  end if;
  return new;
end $$;
drop trigger if exists posts_stamp_moderation on public.posts;
create trigger posts_stamp_moderation before update on public.posts
  for each row execute function public.stamp_moderation();
drop trigger if exists comments_stamp_moderation on public.comments;
create trigger comments_stamp_moderation before update on public.comments
  for each row execute function public.stamp_moderation();

-- When a moderator decides (hides, keeps hidden, or restores), the reports have been dealt with:
-- mark them resolved (never deleted), so old reports don't hide a restored item again and the
-- same people can't report it again. The automatic hide keeps them open for moderators to read.
create or replace function public.clear_flags_on_decision() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (new.status, new.hidden_by) is distinct from (old.status, old.hidden_by)
     and (new.status = 'visible' or new.hidden_by is not null) then
    update public.flags set resolved_at = now()
    where item_id = new.id and resolved_at is null
      and kind = (case when tg_table_name = 'posts' then 'post' else 'comment' end);
  end if;
  return null;
end $$;
drop trigger if exists posts_clear_flags on public.posts;
create trigger posts_clear_flags after update on public.posts
  for each row execute function public.clear_flags_on_decision();
drop trigger if exists comments_clear_flags on public.comments;
create trigger comments_clear_flags after update on public.comments
  for each row execute function public.clear_flags_on_decision();

-- ---------- 3. The number on the moderators' account button ----------
-- Photos waiting for approval + visible items that were reported + items hidden automatically,
-- plus held text and blurred photos once auto-moderation.sql has been run (list_held()).
-- Returns 0 for everyone else.
create or replace function public.count_moderation() returns int
language plpgsql stable security definer set search_path = public as $$
declare
  v_held int := 0;
begin
  if not public.is_moderator() then return 0; end if;
  if to_regprocedure('public.list_held()') is not null then
    execute 'select count(*) from public.list_held()' into v_held;
  end if;
  return v_held + (select count(*) from public.posts where status = 'visible' and not approved)
       + (select count(*) from public.posts p
          where (p.status = 'hidden' and p.hidden_by is null)
             or (p.status = 'visible' and exists (select 1 from public.flags f where f.kind = 'post' and f.item_id = p.id and f.resolved_at is null)))
       + (select count(*) from public.comments c
          where (c.status = 'hidden' and c.hidden_by is null)
             or (c.status = 'visible' and exists (select 1 from public.flags f where f.kind = 'comment' and f.item_id = c.id and f.resolved_at is null)));
end $$;
revoke execute on function public.count_moderation() from public, anon;
grant execute on function public.count_moderation() to authenticated;

-- ---------- 4. Block and unblock ----------
create or replace function public.block_author(p_kind text, p_id uuid, p_reason text default '')
returns void language plpgsql security definer set search_path = public as $$
declare
  v_user uuid;
  v_posts uuid[];
  v_comments uuid[];
begin
  if not public.is_moderator() then raise exception 'Experts and editors only.'; end if;
  if p_kind = 'post' then select user_id into v_user from public.posts where id = p_id;
  elsif p_kind = 'comment' then select user_id into v_user from public.comments where id = p_id;
  else raise exception 'Unknown item type.';
  end if;
  if v_user is null then raise exception 'That item is gone. Someone may have already handled it.'; end if;
  if v_user = auth.uid() then raise exception 'You can''t block yourself.'; end if;
  if public.user_is_member(v_user) then
    raise exception 'That person is an expert or editor. Remove their role on My account first.';
  end if;
  -- Taking someone's role away and then blocking them would silence a colleague: wait a week.
  if exists (select 1 from public.audit_log a join auth.users u on lower(u.email) = a.target
             where u.id = v_user and a.action = 'member_removed' and a.at > now() - interval '7 days') then
    raise exception 'That person had a team role until recently. Ask an owner before blocking them.';
  end if;
  if (select count(*) from public.audit_log where actor_id = auth.uid() and action = 'blocked'
      and at > now() - interval '1 hour') >= 10 then
    raise exception 'You''ve blocked a lot of accounts in the last hour. Please wait a while.';
  end if;
  perform set_config('phrag.quiet', 'on', true);  -- one log entry for the block, not one per post

  with h as (update public.posts set status = 'hidden', hidden_by = auth.uid()
             where user_id = v_user and status = 'visible' returning id)
  select coalesce(array_agg(id), '{}') into v_posts from h;
  with h as (update public.comments set status = 'hidden', hidden_by = auth.uid()
             where user_id = v_user and status = 'visible' returning id)
  select coalesce(array_agg(id), '{}') into v_comments from h;

  insert into public.blocked_users (user_id, blocked_by, reason, hidden_posts, hidden_comments)
  values (v_user, auth.uid(), left(btrim(coalesce(p_reason, '')), 300), v_posts, v_comments)
  on conflict (user_id) do update
    set hidden_posts = blocked_users.hidden_posts || excluded.hidden_posts,
        hidden_comments = blocked_users.hidden_comments || excluded.hidden_comments;
  perform set_config('phrag.quiet', 'off', true);
  perform public.log_action('blocked', (select lower(email) from auth.users where id = v_user),
    jsonb_build_object('reason', left(btrim(coalesce(p_reason, '')), 300), 'posts', cardinality(v_posts), 'comments', cardinality(v_comments)));
end $$;
revoke execute on function public.block_author(text, uuid, text) from public, anon;
grant execute on function public.block_author(text, uuid, text) to authenticated;

-- Unblocking lets the account post again and puts back what the block hid. Things that were
-- hidden for another reason (by a moderator before the block, or by reports) stay hidden.
create or replace function public.unblock_user(p_user uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  b public.blocked_users;
begin
  if not public.is_moderator() then raise exception 'Experts and editors only.'; end if;
  delete from public.blocked_users where user_id = p_user returning * into b;
  if b.user_id is null then return; end if;
  perform set_config('phrag.quiet', 'on', true);
  update public.posts set status = 'visible', hidden_by = null
    where id = any (b.hidden_posts) and status = 'hidden';
  update public.comments set status = 'visible', hidden_by = null
    where id = any (b.hidden_comments) and status = 'hidden';
  perform set_config('phrag.quiet', 'off', true);
  perform public.log_action('unblocked', (select lower(email) from auth.users where id = p_user),
    jsonb_build_object('blocked_at', b.blocked_at, 'reason', b.reason));
end $$;
revoke execute on function public.unblock_user(uuid) from public, anon;
grant execute on function public.unblock_user(uuid) to authenticated;

create or replace function public.list_blocked()
returns table (user_id uuid, email text, blocked_at timestamptz, reason text, blocked_by_email text,
               hidden_count int)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'Experts and editors only.'; end if;
  return query
    select b.user_id, u.email::text, b.blocked_at, b.reason, bu.email::text,
           (cardinality(b.hidden_posts) + cardinality(b.hidden_comments))::int
    from public.blocked_users b
    left join auth.users u on u.id = b.user_id
    left join auth.users bu on bu.id = b.blocked_by
    order by b.blocked_at desc;
end $$;
revoke execute on function public.list_blocked() from public, anon;
grant execute on function public.list_blocked() to authenticated;

-- ---------- 5. Emails, for moderators only ----------
-- The sign-in email behind each post or comment id given. Everyone else gets nothing back.
create or replace function public.author_emails(p_kind text, p_ids uuid[])
returns table (id uuid, email text)
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then return; end if;
  if cardinality(p_ids) > 200 then raise exception 'At most 200 at a time.'; end if;
  if coalesce(cardinality(p_ids), 0) = 0 then return; end if;
  perform public.log_action('emails_viewed', p_kind, jsonb_build_object('count', cardinality(p_ids)));
  if p_kind = 'post' then
    return query select p.id, u.email::text from public.posts p join auth.users u on u.id = p.user_id
                 where p.id = any (p_ids);
  elsif p_kind = 'comment' then
    return query select c.id, u.email::text from public.comments c join auth.users u on u.id = c.user_id
                 where c.id = any (p_ids);
  end if;
end $$;
revoke execute on function public.author_emails(text, uuid[]) from public, anon;
grant execute on function public.author_emails(text, uuid[]) to authenticated;

-- ---------- Upload limit for Neighborhood photos ----------
-- At most 20 photos an hour per person, and none from a blocked account.
create or replace function public.community_upload_ok() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and not public.is_blocked(auth.uid())
     and (select count(*) from storage.objects
          where bucket_id = 'community-photos'
            and (owner_id = auth.uid()::text or name like auth.uid()::text || '/%')
            and created_at > now() - interval '1 hour') < 20;
$$;
revoke execute on function public.community_upload_ok() from public, anon;
grant execute on function public.community_upload_ok() to authenticated;

drop policy if exists "members upload own community photos" on storage.objects;
create policy "members upload own community photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'community-photos' and name ~ '^[0-9a-f-]{36}/photo\.jpg$'
              and public.community_upload_ok());
