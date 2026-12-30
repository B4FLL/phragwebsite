-- Neighborhood photo feed + comments. Run AFTER schema.sql, cms.sql and members.sql.
-- Safe to run more than once.
-- Supabase > SQL Editor > New query > paste > Run.

-- ---------- Tables ----------
create table if not exists public.posts (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  user_id     uuid not null references auth.users(id) on delete cascade,
  author_name text not null check (char_length(btrim(author_name)) between 1 and 60),
  lat         double precision not null check (lat between 36.9 and 42.1),
  lng         double precision not null check (lng between -114.1 and -108.9),
  precise     boolean not null default false,   -- poster chose to show the exact spot publicly
  taken_on    date not null check (taken_on <= current_date),
  id_guess    text not null default 'unsure' check (id_guess in ('invasive','native','unsure')),
  caption     text check (char_length(caption) <= 500),
  image_path  text not null check (image_path ~ '^[0-9a-f-]{36}/[A-Za-z0-9._-]{1,80}$'),
  status      text not null default 'visible' check (status in ('visible','hidden')),
  hidden_by   uuid references auth.users(id),
  approved    boolean not null default true      -- false: a new member's photo waiting for a moderator (moderation.sql)
);
-- Photos used to live in a folder named after the poster's user id, which put that id in every
-- public photo address. New photos get a random folder ("<random id>/photo.jpg"); who uploaded
-- them comes from Supabase's own record (storage.objects.owner_id), checked by check_post_photo().
alter table public.posts drop constraint if exists posts_check;

create table if not exists public.comments (
  id          uuid primary key default gen_random_uuid(),
  created_at  timestamptz not null default now(),
  post_id     uuid not null references public.posts(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  author_name text not null check (char_length(btrim(author_name)) between 1 and 60),
  body        text not null check (char_length(btrim(body)) between 1 and 1000),
  status      text not null default 'visible' check (status in ('visible','hidden')),
  hidden_by   uuid references auth.users(id)
);
-- Added later (moderation.sql adds it too): new members' photos wait for approval.
alter table public.posts add column if not exists approved boolean not null default true;
-- Added by auto-moderation.sql (here too so the views below can use them): text held for a
-- moderator stays out of public view, and photo_cleared means a moderator has looked at the photo.
alter table public.posts add column if not exists photo_cleared boolean not null default false;
alter table public.posts add column if not exists held_reason text;
alter table public.comments add column if not exists held_reason text;

create index if not exists comments_post_idx on public.comments (post_id, created_at);
create index if not exists posts_created_idx on public.posts (created_at desc);

-- ---------- Helper checks ----------
-- Experts and editors can hide posts and comments.
create or replace function public.is_moderator() returns boolean
language sql stable security definer set search_path = public as $$
  select public.is_expert() or public.is_editor();
$$;
-- Visitors may run it too (it says no for them): the photo storage rules below mention it, and
-- Postgres refuses the whole rule, even the part that lets visitors see public photos, if a
-- function in it isn't allowed for the visitor.
grant execute on function public.is_moderator() to anon, authenticated;

-- (The expert tag is worked out directly inside the two public views below. A helper function
-- would be refused for website visitors, because Postgres checks permission to run functions
-- inside a view against the visitor, not the view's owner.)

-- ---------- Spam limits ----------
-- The time always comes from the database: a back-dated post would dodge the limit, and a
-- future-dated one would sit at the top of the feed. (Same for comments and flags below.)
create or replace function public.limit_posts() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  if (select count(*) from public.posts
      where user_id = new.user_id and created_at > now() - interval '1 hour') >= 10 then
    raise exception 'You''ve posted a lot in the last hour. Please wait a while before posting again.';
  end if;
  return new;
end $$;
drop trigger if exists posts_limit on public.posts;
create trigger posts_limit before insert on public.posts
  for each row execute function public.limit_posts();

create or replace function public.limit_comments() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  if (select count(*) from public.comments
      where user_id = new.user_id and created_at > now() - interval '1 hour') >= 30 then
    raise exception 'You''ve commented a lot in the last hour. Please wait a while before commenting again.';
  end if;
  return new;
end $$;
drop trigger if exists comments_limit on public.comments;
create trigger comments_limit before insert on public.comments
  for each row execute function public.limit_comments();

-- ---------- Permissions ----------
alter table public.posts enable row level security;
alter table public.comments enable row level security;

revoke all on public.posts, public.comments from anon;
revoke update on public.posts, public.comments from authenticated;
grant select, insert, delete on public.posts, public.comments to authenticated;
-- Moderators may change only the visibility columns, never someone's words.
grant update (status, hidden_by) on public.posts, public.comments to authenticated;

drop policy if exists "signed-in users post" on public.posts;
create policy "signed-in users post" on public.posts
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'visible' and hidden_by is null);

-- Exact locations are visible only to the poster and moderators; everyone else uses the view.
drop policy if exists "own or moderator read" on public.posts;
create policy "own or moderator read" on public.posts
  for select to authenticated using (user_id = auth.uid() or public.is_moderator());

-- Only the poster deletes for good. Moderators hide instead, which can be undone and is logged.
drop policy if exists "own or moderator delete" on public.posts;
drop policy if exists "own delete" on public.posts;
create policy "own delete" on public.posts
  for delete to authenticated using (user_id = auth.uid());

drop policy if exists "moderators hide" on public.posts;
create policy "moderators hide" on public.posts
  for update to authenticated
  using (public.is_moderator()) with check (public.is_moderator());

-- Comments go on public photos (or your own), not on hidden or still-waiting ones.
create or replace function public.can_comment_on(p_post uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.posts p where p.id = p_post
                 and ((p.status = 'visible' and p.approved) or p.user_id = auth.uid()));
$$;
revoke execute on function public.can_comment_on(uuid) from public, anon;
grant execute on function public.can_comment_on(uuid) to authenticated;

drop policy if exists "signed-in users comment" on public.comments;
create policy "signed-in users comment" on public.comments
  for insert to authenticated
  with check (user_id = auth.uid() and status = 'visible' and hidden_by is null and public.can_comment_on(post_id));

drop policy if exists "own or moderator read" on public.comments;
create policy "own or moderator read" on public.comments
  for select to authenticated using (user_id = auth.uid() or public.is_moderator());

drop policy if exists "own or moderator delete" on public.comments;
drop policy if exists "own delete" on public.comments;
create policy "own delete" on public.comments
  for delete to authenticated using (user_id = auth.uid());

drop policy if exists "moderators hide" on public.comments;
create policy "moderators hide" on public.comments
  for update to authenticated
  using (public.is_moderator()) with check (public.is_moderator());

-- ---------- What the public sees ----------
-- Locations are rounded to ~1 km unless the poster chose to show the exact spot.
-- user ids are never exposed; "is_mine" tells the signed-in viewer which items are theirs.
-- Photos waiting for approval stay out. moderation.sql has identical copies of these two views
-- and of photo_is_visible below: change both files together.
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
-- Read only (see the note in schema.sql): otherwise anyone could rewrite or delete posts through them.
revoke insert, update, delete, truncate, references, trigger on public.public_posts, public.public_comments from anon, authenticated;

-- Clean up the helper function from the first version of this script, if it's there.
-- (Safe now: the views above no longer use it.)
drop function if exists public.user_is_expert(uuid);

-- ---------- Photo storage ----------
-- The bucket is PRIVATE: a photo can only be fetched through a temporary signed address that the
-- site requests for photos that are visible. A hidden photo therefore stops working at its old
-- address, instead of staying public to anyone holding the link.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('community-photos', 'community-photos', false, 5242880, array['image/jpeg'])
on conflict (id) do update set public = false;

-- Is this stored file the photo of a visible post? (A function, because visitors can't read the posts table.)
create or replace function public.photo_is_visible(path text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.posts where image_path = path and status = 'visible' and approved);
$$;
grant execute on function public.photo_is_visible(text) to anon, authenticated;

-- A post must use a photo its poster uploaded (an old "<user id>/..." photo, or a new one they
-- own), and no other post may use the same photo.
create or replace function public.check_post_photo() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.image_path not like new.user_id::text || '/%'
     and not exists (select 1 from storage.objects o where o.bucket_id = 'community-photos'
                     and o.name = new.image_path and o.owner_id = new.user_id::text) then
    raise exception 'Upload the photo first.';
  end if;
  if exists (select 1 from public.posts p where p.image_path = new.image_path and p.id <> new.id) then
    raise exception 'That photo is already in another post.';
  end if;
  return new;
end $$;
revoke execute on function public.check_post_photo() from public, anon, authenticated;
drop trigger if exists posts_check_photo on public.posts;
create trigger posts_check_photo before insert or update of image_path, user_id on public.posts
  for each row execute function public.check_post_photo();

drop policy if exists "read visible community photos" on storage.objects;
create policy "read visible community photos" on storage.objects
  for select to anon, authenticated
  using (bucket_id = 'community-photos'
         and (public.photo_is_visible(name)
              or (auth.uid() is not null and ((storage.foldername(name))[1] = auth.uid()::text
                                              or owner_id = auth.uid()::text or public.is_moderator()))));

drop policy if exists "members upload own community photos" on storage.objects;
create policy "members upload own community photos" on storage.objects
  for insert to authenticated
  with check (bucket_id = 'community-photos' and name ~ '^[0-9a-f-]{36}/photo\.jpg$');

drop policy if exists "own or moderator delete community photos" on storage.objects;
drop policy if exists "own delete community photos" on storage.objects;
create policy "own delete community photos" on storage.objects
  for delete to authenticated
  using (bucket_id = 'community-photos'
         and ((storage.foldername(name))[1] = auth.uid()::text or owner_id = auth.uid()::text));

-- ---------- "Report this" from visitors ----------
-- Signed-in people can flag a photo or comment. Only moderators (experts and editors) can read
-- the flags. Each person can flag an item once.
create table if not exists public.flags (
  id         uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  user_id    uuid not null references auth.users(id) on delete cascade,
  kind       text not null check (kind in ('post', 'comment')),
  item_id    uuid not null,
  reason     text not null check (char_length(btrim(reason)) between 1 and 300),
  unique (user_id, kind, item_id)
);
alter table public.flags enable row level security;

-- A report is never deleted, only marked dealt with (resolved_at), through dismiss_flags() or a
-- moderator's decision. So the same person can't report an item again after it is restored, and
-- moderators can't quietly wipe reports. Moderators see the reasons but not who reported.
alter table public.flags add column if not exists resolved_at timestamptz;
revoke all on public.flags from anon;
revoke update, delete, select on public.flags from authenticated;
grant insert on public.flags to authenticated;
grant select (id, created_at, kind, item_id, reason) on public.flags to authenticated;

drop policy if exists "signed-in users report" on public.flags;
create policy "signed-in users report" on public.flags
  for insert to authenticated with check (user_id = auth.uid());

drop policy if exists "moderators read reports" on public.flags;
create policy "moderators read reports" on public.flags
  for select to authenticated using (public.is_moderator() and resolved_at is null);

drop policy if exists "moderators clear reports" on public.flags;

-- Moderators: "Dismiss reports" on an item. Logged.
create or replace function public.dismiss_flags(p_kind text, p_id uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'Experts and editors only.'; end if;
  update public.flags set resolved_at = now() where kind = p_kind and item_id = p_id and resolved_at is null;
  if found then perform public.log_action('reports_dismissed', p_kind || ':' || p_id, null); end if;
end $$;
revoke execute on function public.dismiss_flags(text, uuid) from public, anon;
grant execute on function public.dismiss_flags(text, uuid) to authenticated;

create or replace function public.limit_flags() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.created_at := now();
  if (select count(*) from public.flags
      where user_id = new.user_id and created_at > now() - interval '1 hour') >= 20 then
    raise exception 'You''ve sent a lot of reports in the last hour. Please wait a while.';
  end if;
  return new;
end $$;
drop trigger if exists flags_limit on public.flags;
create trigger flags_limit before insert on public.flags
  for each row execute function public.limit_flags();

-- Pull back anything dated in the future (it would count against the hourly limits forever).
update public.posts set created_at = now() where created_at > now();
update public.comments set created_at = now() where created_at > now();
update public.flags set created_at = now() where created_at > now();
