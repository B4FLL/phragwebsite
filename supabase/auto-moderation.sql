-- Automatic checks on text and photos, for a site that kids use. Run LAST, after every other file
-- (schema, cms, members, community, herds, report-extras, access-requests, site-history, moderation).
-- Safe to run more than once. Supabase > SQL Editor > New query > paste > Run.
--
-- TEXT: captions, comments, report notes and site-history notes are checked when they are saved for
-- rude or hurtful words, email addresses, phone numbers, links to other sites (government, school,
-- iNaturalist and GBIF links are fine) and long runs of one character. A hit doesn't refuse the
-- text: it is saved but HELD, so only the poster and moderators see it until a moderator allows it.
--   - a photo post waits for approval like a new member's photo (approved = false);
--   - a comment stays out of the public views;
--   - a map report or a site-history entry still shows on the map, but without its notes (and,
--     for treatments, without "done by") until it is allowed.
-- Experts and editors are never held. Moderators see the reason and allow or remove the text in
-- the moderation panel on the Report Phragmites page (list_held, release_held).
--
-- PHOTOS: the site checks photos with NSFWJS in the browser (photo-check.js); nothing is sent
-- anywhere for that. A photo that looks clearly inappropriate is refused before it's uploaded; a
-- borderline one is sent held (held_reason). When a visitor's browser blurs a public photo, it tells
-- the database through auto_flag_photo(), which only puts the photo in the moderators' list: it
-- never hides anything by itself, so nobody can hide other people's photos with it. "Looks fine"
-- sets photo_cleared, and browsers stop blurring that photo.
--
-- text-check.js has a copy of these rules for the warning shown before sending and for demo mode:
-- change both together (tests/auto-moderation.check.js compares them).

-- ---------- Word list ----------
-- Stored base64-encoded, so the list isn't readable at a glance in this public repo. A "*" at the
-- end means "and longer words that start with it". No policies: only text_flag() reads it.
-- To add a word, run (with your word):
--   insert into public.moderation_words values (encode(convert_to('word', 'UTF8'), 'base64'));
create table if not exists public.moderation_words (word_b64 text primary key);
alter table public.moderation_words enable row level security;
revoke all on public.moderation_words from anon, authenticated;
insert into public.moderation_words (word_b64) values
  ('ZnVjayo='),
  ('bW90aGVyZnVjayo='),
  ('ZmNr'),
  ('ZnVrKg=='),
  ('ZnVxKg=='),
  ('c2hpdA=='),
  ('c2hpdHM='),
  ('c2hpdHR5'),
  ('c2hpdGhlYWQq'),
  ('YnVsbHNoaXQq'),
  ('aG9yc2VzaGl0'),
  ('Yml0Y2gq'),
  ('YmFzdGFyZCo='),
  ('YXNzaG9sZSo='),
  ('YXNz'),
  ('amFja2Fzcyo='),
  ('ZHVtYmFzcyo='),
  ('Y3VudCo='),
  ('dHdhdCo='),
  ('d2Fua2VyKg=='),
  ('Y29jaw=='),
  ('Y29ja3M='),
  ('Y29ja3N1Y2tlcio='),
  ('ZGlja2hlYWQq'),
  ('cHVzc3k='),
  ('cG9ybio='),
  ('bnVkZQ=='),
  ('bnVkZXM='),
  ('c2V4'),
  ('c2V4eQ=='),
  ('Ym9vYio='),
  ('dGl0cw=='),
  ('dGl0dGllcw=='),
  ('cGVuaXMq'),
  ('dmFnaW5hKg=='),
  ('ZGlsZG8q'),
  ('Y3Vt'),
  ('aG9ybnk='),
  ('bWlsZg=='),
  ('aGVudGFp'),
  ('eHh4'),
  ('b25seWZhbnM='),
  ('Ymxvd2pvYio='),
  ('aGFuZGpvYio='),
  ('aml6eio='),
  ('c2x1dCo='),
  ('d2hvcmUq'),
  ('cmFwZQ=='),
  ('cmFwZWQ='),
  ('cmFwaXN0Kg=='),
  ('a3lz'),
  ('bmlnZ2VyKg=='),
  ('bmlnZ2Eq'),
  ('ZmFnZ290Kg=='),
  ('ZmFn'),
  ('ZmFncw=='),
  ('cmV0YXJkKg=='),
  ('dHJhbm55'),
  ('Y2hpbms='),
  ('Y2hpbmtz'),
  ('c3BpYw=='),
  ('c3BpY3M='),
  ('a2lrZQ=='),
  ('a2lrZXM='),
  ('d2V0YmFjayo='),
  ('YmVhbmVyKg=='),
  ('Z29vayo='),
  ('bmF6aQ=='),
  ('bmF6aXM=')
on conflict do nothing;

-- ---------- The check ----------
-- Returns a short reason ("a link to another site") or null when the text is fine.
create or replace function public.text_flag(p_text text) returns text
language plpgsql stable security definer set search_path = public as $$
declare
  t text := lower(coalesce(p_text, ''));
  n text;
  tokens text[] := '{}';
  run text := '';
  tok text;
  v text;
  w text;
  host text;
  words text[];
begin
  if btrim(t) = '' then return null; end if;

  -- Rude or hurtful words. Look-alike characters count as letters (5h1t), spaced-out letters are
  -- joined (f u c k) and stretched letters are squeezed (fuuuck).
  n := translate(t, '013457@$!|', 'oieastasii');
  n := regexp_replace(n, '[*'']', '', 'g');
  n := regexp_replace(n, 'pussy ?willows?', ' ', 'g');
  n := btrim(regexp_replace(n, '[^a-z]+', ' ', 'g'));
  if n <> '' then
    foreach tok in array string_to_array(n, ' ') loop
      if char_length(tok) = 1 then run := run || tok; continue; end if;
      if char_length(run) >= 3 then tokens := tokens || run; end if;
      run := '';
      tokens := tokens || tok;
    end loop;
    if char_length(run) >= 3 then tokens := tokens || run; end if;
    select array_agg(convert_from(decode(word_b64, 'base64'), 'UTF8')) into words from public.moderation_words;
    foreach tok in array tokens loop
      foreach v in array array[tok, regexp_replace(tok, '([a-z])\1{2,}', '\1', 'g'),
                                regexp_replace(tok, '([a-z])\1{2,}', '\1\1', 'g')] loop
        foreach w in array coalesce(words, '{}') loop
          if (right(w, 1) = '*' and left(v, char_length(w) - 1) = left(w, -1)) or v = w then
            return 'a rude or hurtful word';
          end if;
        end loop;
      end loop;
    end loop;
  end if;

  if t ~ '[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}' then return 'an email address'; end if;
  if t ~ '(^|[^0-9])\(?[0-9]{3}\)?[ .-]?[0-9]{3}[ .-][0-9]{4}([^0-9]|$)' then return 'a phone number'; end if;

  -- Links: anything after http(s):// or www., and bare names like bit.ly or example.com.
  for host in
    select m[1] from regexp_matches(t, '(?:https?://|www\.)([a-z0-9.-]+)', 'g') as m
    union all
    select m[1] from regexp_matches(t,
      '\m((?:[a-z0-9-]+\.)+(?:com|net|org|io|co|gg|xyz|me|ly|info|biz|app|dev|link|site|online|top|tv|ru|cn|tk|to|gl|be|us|uk|ca|edu|gov|live|shop|store|club|fun))\M', 'g') as m
  loop
    host := regexp_replace(regexp_replace(host, '^www\.', ''), '\.+$', '');
    if host !~ '(^|\.)(gov|edu)$' and host !~ '(^|\.)(inaturalist\.org|gbif\.org|b4fll\.github\.io)$' then
      return 'a link to another site';
    end if;
  end loop;

  if t ~ '(.)\1{9,}' then return 'a long run of the same character'; end if;
  return null;
end $$;
revoke execute on function public.text_flag(text) from public, anon, authenticated;

-- Is the person signed in an expert or editor? (Their text is never held.)
create or replace function public.caller_is_member() returns boolean
language sql stable security definer set search_path = public as $$
  select auth.uid() is not null and public.user_is_member(auth.uid());
$$;
revoke execute on function public.caller_is_member() from public, anon, authenticated;

-- ---------- Columns ----------
-- held_reason: why the text is held (null = not held). The same columns are added by community.sql,
-- moderation.sql, schema.sql and site-history.sql, whose public views leave held text out.
alter table public.posts add column if not exists held_reason text;
alter table public.posts add column if not exists photo_cleared boolean not null default false;
alter table public.comments add column if not exists held_reason text;
alter table public.reports add column if not exists held_reason text;
alter table public.site_events add column if not exists held_reason text;

-- ---------- Holding new text ----------
-- Photo posts: the browser may ask for a hold when its photo check wasn't sure (any value it sends
-- becomes "the photo check"); the caption and name are checked here. A held post waits for approval.
create or replace function public.hold_flagged_post() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  v text;
begin
  new.photo_cleared := false;
  new.held_reason := case when new.held_reason is not null then 'the photo check' end;
  if not public.user_is_member(new.user_id) then
    v := public.text_flag(coalesce(new.caption, '') || ' ' || new.author_name);
    if v is not null then new.held_reason := concat_ws('; ', new.held_reason, v); end if;
  end if;
  if new.held_reason is not null then new.approved := false; end if;
  return new;
end $$;
revoke execute on function public.hold_flagged_post() from public, anon, authenticated;
-- (Named so it runs after posts_prepare, which decides approval first.)
drop trigger if exists posts_text_hold on public.posts;
create trigger posts_text_hold before insert on public.posts
  for each row execute function public.hold_flagged_post();

create or replace function public.hold_flagged_comment() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.held_reason := case when public.user_is_member(new.user_id) then null
                          else public.text_flag(new.body || ' ' || new.author_name) end;
  return new;
end $$;
revoke execute on function public.hold_flagged_comment() from public, anon, authenticated;
drop trigger if exists comments_text_hold on public.comments;
create trigger comments_text_hold before insert on public.comments
  for each row execute function public.hold_flagged_comment();

-- Map reports: only the notes are public (the reporter's name and email never are).
create or replace function public.hold_flagged_report() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.held_reason := case when public.caller_is_member() then null else public.text_flag(new.notes) end;
  return new;
end $$;
revoke execute on function public.hold_flagged_report() from public, anon, authenticated;
drop trigger if exists reports_text_hold on public.reports;
create trigger reports_text_hold before insert on public.reports
  for each row execute function public.hold_flagged_report();

create or replace function public.hold_flagged_site_event() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.held_reason := case when public.caller_is_member() then null
                          else public.text_flag(concat_ws(' ', new.notes, new.done_by)) end;
  return new;
end $$;
revoke execute on function public.hold_flagged_site_event() from public, anon, authenticated;
drop trigger if exists site_events_text_hold on public.site_events;
create trigger site_events_text_hold before insert on public.site_events
  for each row execute function public.hold_flagged_site_event();

-- ---------- What the public sees ----------
-- The same view definitions as community.sql / moderation.sql (posts and comments), schema.sql /
-- site-history.sql (reports) and site-history.sql (site events): change them together.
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

create or replace view public.public_reports as
  select id, round(lat::numeric, 2)::float8 as lat, round(lng::numeric, 2)::float8 as lng,
         observed_on, id_guess, patch_size, case when held_reason is null then notes end as notes,
         status, expert_note, created_at, area_acres, plant_stage
  from public.reports
  where status <> 'rejected' and not private;
grant select on public.public_reports to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.public_reports from anon, authenticated;

create or replace view public.public_site_events as
  select e.id, e.created_at, e.site, e.kind, e.happened_on, e.condition, e.method,
         case when e.held_reason is null then e.done_by end as done_by,
         e.outcome, case when e.held_reason is null then e.notes end as notes,
         (e.user_id is not null and (
            exists (select 1 from public.experts x where x.user_id = e.user_id)
            or exists (select 1 from public.member_emails m
                       join auth.users u on lower(u.email) = m.email
                       where u.id = e.user_id and m.role = 'expert'))) as by_expert,
         coalesce(e.user_id = auth.uid(), false) as is_mine
  from public.site_events e;
grant select on public.public_site_events to anon, authenticated;
revoke insert, update, delete, truncate, references, trigger on public.public_site_events from anon, authenticated;

-- ---------- Photos a visitor's browser blurred ----------
-- One row per photo. No policies: only the functions below read or change it.
create table if not exists public.photo_flags (
  post_id        uuid primary key references public.posts (id) on delete cascade,
  created_at     timestamptz not null default now(),
  score          real not null default 0 check (score between 0 and 1),
  submitter_hash text,
  resolved_at    timestamptz
);
alter table public.photo_flags enable row level security;
revoke all on public.photo_flags from anon, authenticated;

-- Anyone (no sign-in needed: visitors see photos too) can say "my browser blurred this photo".
-- It only adds the photo to the moderators' list. Ignored for photos a moderator already said look
-- fine, and limited to 30 an hour from one connection and 300 an hour overall.
create or replace function public.auto_flag_photo(p_post uuid, p_score real) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_hash text := public.connection_hash('photo-flags');
begin
  if not exists (select 1 from public.posts where id = p_post and status = 'visible' and approved and not photo_cleared) then
    return;
  end if;
  if exists (select 1 from public.photo_flags where post_id = p_post) then return; end if;
  update public.photo_flags set submitter_hash = null
  where submitter_hash is not null and created_at < now() - interval '2 hours';
  if v_hash is not null and (select count(*) from public.photo_flags
      where submitter_hash = v_hash and created_at > now() - interval '1 hour') >= 30 then
    return;
  end if;
  if (select count(*) from public.photo_flags where created_at > now() - interval '1 hour') >= 300 then return; end if;
  insert into public.photo_flags (post_id, score, submitter_hash)
  values (p_post, least(greatest(coalesce(p_score, 0), 0), 1), v_hash)
  on conflict (post_id) do nothing;
end $$;
revoke execute on function public.auto_flag_photo(uuid, real) from public;
grant execute on function public.auto_flag_photo(uuid, real) to anon, authenticated;

-- ---------- For moderators ----------
-- Everything held or flagged, newest first: comments, report notes, site-history notes, and public
-- photos a browser blurred. (Held photo posts are in the "waiting for approval" list instead.)
-- place: "post-<id>" for a comment's photo, or the map site ("report-<id>", "inat-<n>") for notes.
create or replace function public.list_held()
returns table (kind text, id uuid, created_at timestamptz, reason text, body text, author text,
               place text, image_path text, score real)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_moderator() then raise exception 'Experts and editors only.'; end if;
  return query
    select * from (
      select 'comment'::text, c.id, c.created_at, c.held_reason, c.body, c.author_name, 'post-' || c.post_id, null::text, null::real
      from public.comments c where c.held_reason is not null and c.status = 'visible'
      union all
      select 'report', r.id, r.created_at, r.held_reason, r.notes, null, 'report-' || r.id, null, null
      from public.reports r where r.held_reason is not null
      union all
      select 'event', e.id, e.created_at, e.held_reason, concat_ws(' · ', e.done_by, e.notes), null, e.site, null, null
      from public.site_events e where e.held_reason is not null
      union all
      select 'photo', p.id, f.created_at, 'the photo check', p.caption, p.author_name, null, p.image_path, f.score
      from public.photo_flags f join public.posts p on p.id = f.post_id
      where f.resolved_at is null and p.status = 'visible' and p.approved and not p.photo_cleared
    ) x
    order by 3 desc
    limit 200;
end $$;
revoke execute on function public.list_held() from public, anon;
grant execute on function public.list_held() to authenticated;

-- Allow (p_allow = true) or remove held text, or decide on a blurred photo. Logged.
--   comment: allow = public; remove = hidden (it can be restored from the hidden list).
--   report / event: allow = notes public; remove = the notes (and "done by") are blanked. The log
--     keeps the removed words in case they're needed.
--   photo: allow = "looks fine" (stops the blur for everyone); remove = the post is hidden.
create or replace function public.release_held(p_kind text, p_id uuid, p_allow boolean) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_old text;
begin
  if not public.is_moderator() then raise exception 'Experts and editors only.'; end if;
  if p_kind = 'comment' then
    select body into v_old from public.comments where id = p_id and held_reason is not null and status = 'visible';
    update public.comments set held_reason = null,
           status = case when p_allow then status else 'hidden' end
    where id = p_id and held_reason is not null and status = 'visible';
  elsif p_kind = 'report' then
    select notes into v_old from public.reports where id = p_id and held_reason is not null;
    update public.reports set held_reason = null, notes = case when p_allow then notes end
    where id = p_id and held_reason is not null;
  elsif p_kind = 'event' then
    select concat_ws(' · ', done_by, notes) into v_old from public.site_events where id = p_id and held_reason is not null;
    update public.site_events set held_reason = null,
           notes = case when p_allow then notes end, done_by = case when p_allow then done_by end
    where id = p_id and held_reason is not null;
  elsif p_kind = 'photo' then
    update public.photo_flags set resolved_at = now() where post_id = p_id and resolved_at is null;
    if p_allow then
      update public.posts set photo_cleared = true where id = p_id;
    else
      update public.posts set status = 'hidden' where id = p_id and status = 'visible';  -- stamp_moderation() logs it
    end if;
  else
    raise exception 'Unknown item type.';
  end if;
  if not found then return; end if;  -- someone else already decided
  perform public.log_action(case when p_allow then 'held_allowed' else 'held_removed' end,
    p_kind || ':' || p_id, case when p_allow then null else jsonb_build_object('text', v_old) end);
end $$;
revoke execute on function public.release_held(text, uuid, boolean) from public, anon;
grant execute on function public.release_held(text, uuid, boolean) to authenticated;

-- approve_post() and count_moderation() are in moderation.sql: approving sets photo_cleared, and the
-- count includes everything list_held() returns once this file has been run.
