// Report Phragmites page (formerly "Neighborhood"): the photo feed, photos with locations, comments, and an "Expert" tag on comments
// from approved experts. Anyone can read; posting and commenting need a sign-in.
// With no Supabase keys in config.js it runs in demo mode (everything stays in this browser).
// All text is written with textContent, never as HTML.

const { cfg, demo, sb, getMember, photoUrls, access, labelAccount } = window.phrag;
const $ = (id) => document.getElementById(id);

const BUCKET = "community-photos";
const PAGE_SIZE = 100;  // photos loaded at a time; "Show more photos" asks for another page
const ID_LABELS = { invasive: "Looks invasive", native: "Looks native", unsure: "Not sure" };
const SAFE_PATH = /^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,80}$/;
const inUtah = (lat, lng) => window.phragUtah.contains(lat, lng); // geocode.js

let me = null;          // signed-in person ({ id, email, isEditor, isExpert }) or null
let posts = [];
let mode = "new";       // "new" or "near"
let userPos = null;     // where the viewer is, for "Near me"
let flagsReady = false; // is the "Report this" table set up?
let flags = {};         // moderators only: item id -> list of reasons people gave
let hashHandled = false; // has the link's #post-... jump already happened?
let postLimit = PAGE_SIZE; // how many photos to ask for (grows with "Show more photos")
let loadFailed = false;  // did the last photo load fail? (keeps the error text from being overwritten)
let guess = "all";       // identification filter: "all", "invasive", "native" or "unsure"
let modReady = false;    // has supabase/moderation.sql been run? (approval, blocking, emails)
let pending = [];        // photos waiting for approval: all of them for moderators, your own for others
let emails = {};         // moderators only: post/comment id -> the sign-in email of whoever wrote it
let flagKinds = {};      // moderators only: reported item id -> "post" or "comment"
const isMod = () => !!(me && (me.isExpert || me.isEditor));
let heldReady = false;   // has supabase/auto-moderation.sql been run? (held text, photo flags)
const textCheck = (t) => (window.phragTextCheck ? window.phragTextCheck(t) : null); // text-check.js
const photoCheck = window.phragPhotoCheck; // photo-check.js
// An error about a column the database doesn't have yet (an older SQL setup).
const missingColumn = (error, col) => !!error && (error.code === "PGRST204" || error.code === "42703") && (error.message || "").includes(col);
const DEMO_PHOTO_FLAGS = "phragPhotoFlags";

// ---------- Tiny DOM helper ----------
function h(tag, props, ...kids) {
  const e = document.createElement(tag);
  Object.assign(e, props || {});
  for (const k of kids) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
  return e;
}
const badge = () => h("span", { className: "badge-expert", title: "Approved Phragmites expert" }, "✓ Expert");
const DATE_STYLE = { year: "numeric", month: "short", day: "numeric" };
const when = (iso) => new Date(iso).toLocaleDateString(undefined, DATE_STYLE);
// A date-only "2026-10-30" (the day a photo was taken), shown the same way as comment dates.
// Read as a local date: new Date("2026-10-30") would be midnight UTC, the evening before in Utah.
const day = (ymd) => {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(ymd || "");
  return m ? new Date(+m[1], m[2] - 1, +m[3]).toLocaleDateString(undefined, DATE_STYLE) : ymd || "";
};

// ---------- Data access ----------
const DEMO_POSTS = "phragPosts", DEMO_COMMENTS = "phragComments";
const readDemo = (k) => JSON.parse(localStorage.getItem(k) || "[]");
const writeDemo = (k, v) => localStorage.setItem(k, JSON.stringify(v));
const round = (n) => Math.round(n * 100) / 100;
const DEMO_BLOCKED = "phragBlocked";
const demoKey = (table) => (table === "posts" ? DEMO_POSTS : DEMO_COMMENTS);
const demoClearFlags = (id) => writeDemo("phragFlags", readDemo("phragFlags").filter((f) => f.item_id !== id));
// Errors from our own moderation functions are plain sentences meant for people: show them.
const rpc = async (fn, args) => {
  const { data, error } = await access(fn, args);
  if (error) throw error;
  return data;
};

const store = {
  async listPosts(limit = PAGE_SIZE) {
    if (demo) {
      const comments = readDemo(DEMO_COMMENTS);
      return readDemo(DEMO_POSTS)
        .filter((p) => p.status === "visible" && p.approved !== false)
        .map((p) => ({
          ...p,
          imageUrl: p.image_url,
          lat: p.precise ? p.lat : round(p.lat),
          lng: p.precise ? p.lng : round(p.lng),
          is_mine: !!me && p.user_id === me.id,
          comment_count: comments.filter((c) => c.post_id === p.id && c.status === "visible" && !c.held_reason).length,
        }))
        .reverse();
    }
    const { data, error } = await sb.from("public_posts").select("*").order("created_at", { ascending: false }).limit(limit);
    if (error) throw error;
    const urls = await photoUrls(BUCKET, data.map((p) => p.image_path).filter((x) => SAFE_PATH.test(x)));
    return data.map((p) => ({ ...p, imageUrl: urls[p.image_path] || "" }));
  },

  // photoHold: the photo check wasn't sure, so the post waits for a moderator.
  async createPost(post, blob, photoHold) {
    if (demo) {
      const image_url = await new Promise((res, rej) => {
        const r = new FileReader();
        r.onload = () => res(r.result);
        r.onerror = rej;
        r.readAsDataURL(blob);
      });
      const all = readDemo(DEMO_POSTS);
      // Same rule as supabase/moderation.sql: experts, editors and members with 3 approved photos
      // go straight up; everyone else waits for a moderator.
      let approved = me.isExpert || me.isEditor
        || all.filter((p) => p.user_id === me.id && p.status === "visible" && p.approved !== false).length >= 3;
      // Same as supabase/auto-moderation.sql: a caption or name the text check catches is held too.
      const textHit = isMod() ? null : textCheck(`${post.caption || ""} ${post.author_name}`);
      const held_reason = [photoHold && "the photo check", textHit].filter(Boolean).join("; ") || null;
      if (held_reason) approved = false;
      const id = "demo-" + Date.now();
      all.push({ ...post, id, created_at: new Date().toISOString(), user_id: me.id, email: me.email,
        image_url, status: "visible", approved, held_reason, photo_cleared: false, author_is_expert: me.isExpert });
      writeDemo(DEMO_POSTS, all);
      return { id };
    }
    // A random folder, so the photo's address doesn't contain the poster's user id (community.sql
    // checks who uploaded it instead). A database that hasn't run that SQL yet only accepts the
    // old "<user id>/..." name, so try that if the new one is refused.
    let image_path = `${crypto.randomUUID()}/photo.jpg`;
    const opts = { contentType: "image/jpeg", cacheControl: "31536000" };
    let up = await sb.storage.from(BUCKET).upload(image_path, blob, opts);
    if (up.error) {
      const old = `${me.id}/${Date.now()}-${Math.random().toString(36).slice(2, 8)}.jpg`;
      const again = await sb.storage.from(BUCKET).upload(old, blob, opts);
      if (again.error) throw up.error;
      image_path = old;
    }
    const row = { ...post, user_id: me.id, image_path };
    if (photoHold) row.held_reason = "photo"; // any value: the database writes its own reason
    let { error } = await sb.from("posts").insert(row);
    if (missingColumn(error, "held_reason")) { // auto-moderation.sql not run yet
      delete row.held_reason;
      ({ error } = await sb.from("posts").insert(row));
    }
    if (error) {
      await sb.storage.from(BUCKET).remove([image_path]); // don't leave an orphan photo behind
      throw error;
    }
    return { image_path };
  },

  // Photos waiting for approval. Moderators get all of them; anyone else only their own
  // (the database's read rule does that). Empty until supabase/moderation.sql is run.
  async listPending() {
    if (!me || !modReady) return [];
    if (demo) {
      return readDemo(DEMO_POSTS)
        .filter((p) => p.status === "visible" && p.approved === false && (isMod() || p.user_id === me.id))
        .map((p) => ({ ...p, imageUrl: p.image_url, is_mine: p.user_id === me.id }))
        .reverse();
    }
    const ask = (cols) => sb.from("posts").select(cols)
      .eq("status", "visible").eq("approved", false).order("created_at", { ascending: false }).limit(100);
    const COLS = "id,created_at,user_id,author_name,lat,lng,precise,taken_on,id_guess,caption,image_path";
    let { data, error } = await ask(COLS + ",held_reason");
    if (missingColumn(error, "held_reason")) ({ data, error } = await ask(COLS));
    if (error) { console.error(error); return []; }
    const urls = await photoUrls(BUCKET, data.map((p) => p.image_path).filter((x) => SAFE_PATH.test(x)));
    return data.map((p) => ({ ...p, imageUrl: urls[p.image_path] || "", is_mine: p.user_id === me.id }));
  },

  async approve(id) {
    if (demo) {
      const all = readDemo(DEMO_POSTS);
      const row = all.find((r) => r.id === id);
      if (!row) throw { message: "That photo is gone. Someone may have already handled it." };
      row.approved = true;
      row.photo_cleared = true; // a moderator has seen it: no more blurring
      writeDemo(DEMO_POSTS, all);
      return;
    }
    await rpc("approve_post", { p_id: id });
  },

  // Moderators only: the sign-in email behind each post or comment (kind "post" or "comment").
  async emailsFor(kind, ids) {
    if (!isMod() || !modReady || !ids.length) return {};
    if (demo) {
      const rows = readDemo(kind === "post" ? DEMO_POSTS : DEMO_COMMENTS);
      return Object.fromEntries(rows.filter((r) => ids.includes(r.id)).map((r) => [r.id, r.email || "no email (demo)"]));
    }
    const { data, error } = await access("author_emails", { p_kind: kind, p_ids: ids });
    if (error) return {};
    return Object.fromEntries((data || []).map((r) => [r.id, r.email]));
  },

  // Moderators only: block the account behind a post or comment. Hides everything it posted.
  async block(kind, id, reason) {
    if (demo) {
      const item = readDemo(kind === "post" ? DEMO_POSTS : DEMO_COMMENTS).find((r) => r.id === id);
      if (!item) throw { message: "That item is gone. Someone may have already handled it." };
      if (item.user_id === me.id) throw { message: "You can't block yourself." };
      const hid = {};
      for (const table of ["posts", "comments"]) {
        const all = readDemo(demoKey(table));
        hid[table] = all.filter((r) => r.user_id === item.user_id && r.status === "visible").map((r) => r.id);
        all.forEach((r) => { if (hid[table].includes(r.id)) { r.status = "hidden"; r.auto = false; } });
        writeDemo(demoKey(table), all);
      }
      const list = readDemo(DEMO_BLOCKED).filter((b) => b.user_id !== item.user_id);
      list.unshift({ user_id: item.user_id, email: item.email || "no email (demo)", blocked_at: new Date().toISOString(),
        reason, blocked_by_email: me.email, hidden_posts: hid.posts, hidden_comments: hid.comments });
      writeDemo(DEMO_BLOCKED, list);
      return;
    }
    await rpc("block_author", { p_kind: kind, p_id: id, p_reason: reason });
  },

  async unblock(userId) {
    if (demo) {
      const list = readDemo(DEMO_BLOCKED);
      const b = list.find((x) => x.user_id === userId);
      writeDemo(DEMO_BLOCKED, list.filter((x) => x !== b));
      if (!b) return;
      for (const [table, ids] of [["posts", b.hidden_posts], ["comments", b.hidden_comments]]) {
        const all = readDemo(demoKey(table));
        all.forEach((r) => { if (ids.includes(r.id) && r.status === "hidden") r.status = "visible"; });
        writeDemo(demoKey(table), all);
      }
      return;
    }
    await rpc("unblock_user", { p_user: userId });
  },

  async listBlocked() {
    if (demo) {
      return readDemo(DEMO_BLOCKED).map((b) => ({ ...b, hidden_count: b.hidden_posts.length + b.hidden_comments.length }));
    }
    return (await rpc("list_blocked")) || [];
  },

  // Moderators only: reported comments (to show them in the Reported list with their photo).
  async commentsById(ids) {
    if (!ids.length) return [];
    if (demo) return readDemo(DEMO_COMMENTS).filter((c) => ids.includes(c.id));
    const { data, error } = await sb.from("comments").select("id,post_id,user_id,author_name,body,status,created_at").in("id", ids);
    if (error) throw error;
    return data;
  },

  // Public comments, plus your own held ones (only you see those, marked as waiting).
  async listComments(postId) {
    if (demo) {
      return readDemo(DEMO_COMMENTS)
        .filter((c) => c.post_id === postId && c.status === "visible" && (!c.held_reason || (me && c.user_id === me.id)))
        .map((c) => ({ ...c, is_mine: !!me && c.user_id === me.id }));
    }
    const { data, error } = await sb.from("public_comments").select("*").eq("post_id", postId).order("created_at");
    if (error) throw error;
    if (!me || !heldReady) return data;
    const own = await sb.from("comments").select("id,post_id,created_at,author_name,body,held_reason")
      .eq("post_id", postId).eq("user_id", me.id).eq("status", "visible").not("held_reason", "is", null);
    if (own.error) { console.error(own.error); return data; }
    return [...data, ...own.data.map((c) => ({ ...c, is_mine: true, author_is_expert: false }))]
      .sort((a, b) => a.created_at.localeCompare(b.created_at));
  },

  async createComment(postId, author_name, body) {
    if (demo) {
      const all = readDemo(DEMO_COMMENTS);
      all.push({ id: "democ-" + Date.now(), post_id: postId, created_at: new Date().toISOString(), user_id: me.id,
        email: me.email, author_name, body, status: "visible", author_is_expert: me.isExpert,
        held_reason: isMod() ? null : textCheck(`${body} ${author_name}`) });
      writeDemo(DEMO_COMMENTS, all);
      return;
    }
    const { error } = await sb.from("comments").insert({ post_id: postId, user_id: me.id, author_name, body });
    if (error) throw error;
  },

  async hide(table, id) {
    if (demo) {
      const key = table === "posts" ? DEMO_POSTS : DEMO_COMMENTS;
      const all = readDemo(key);
      const row = all.find((r) => r.id === id);
      if (row) { row.status = "hidden"; row.auto = false; }
      writeDemo(key, all);
      demoClearFlags(id); // connected, moderation.sql's trigger clears the reports
      return;
    }
    const { error } = await sb.from(table).update({ status: "hidden", hidden_by: me.id }).eq("id", id);
    if (error) throw error;
  },

  // An item hidden automatically by reports: a moderator agrees it should stay hidden.
  async keepHidden(table, id) {
    if (demo) {
      const all = readDemo(demoKey(table));
      const row = all.find((r) => r.id === id);
      if (row) row.auto = false;
      writeDemo(demoKey(table), all);
      demoClearFlags(id);
      return;
    }
    const { error } = await sb.from(table).update({ hidden_by: me.id }).eq("id", id);
    if (error) throw error;
  },

  async remove(table, id, imagePath) {
    if (demo) {
      const key = table === "posts" ? DEMO_POSTS : DEMO_COMMENTS;
      writeDemo(key, readDemo(key).filter((r) => r.id !== id));
      return;
    }
    const { error } = await sb.from(table).delete().eq("id", id);
    if (error) throw error;
    if (imagePath && SAFE_PATH.test(imagePath)) await sb.storage.from(BUCKET).remove([imagePath]);
  },

  // Moderators only: posts and comments that were hidden, so they can be put back.
  // auto: hidden automatically by 3 reports (no moderator has decided yet).
  async listHidden() {
    if (demo) {
      const posts = readDemo(DEMO_POSTS).filter((p) => p.status === "hidden")
        .map((p) => ({ table: "posts", id: p.id, userId: p.user_id, who: p.author_name, text: p.caption || "(no caption)", at: p.created_at,
          imageUrl: p.image_url, auto: !!p.auto, waiting: p.approved === false }));
      const comments = readDemo(DEMO_COMMENTS).filter((c) => c.status === "hidden")
        .map((c) => ({ table: "comments", id: c.id, userId: c.user_id, who: c.author_name, text: c.body, at: c.created_at, postId: c.post_id, auto: !!c.auto }));
      return [...posts, ...comments];
    }
    const [p, c] = await Promise.all([
      sb.from("posts").select("id,user_id,author_name,caption,created_at,image_path,hidden_by" + (modReady ? ",approved" : ""))
        .eq("status", "hidden").order("created_at", { ascending: false }).limit(50),
      sb.from("comments").select("id,post_id,user_id,author_name,body,created_at,hidden_by").eq("status", "hidden").order("created_at", { ascending: false }).limit(50),
    ]);
    if (p.error) throw p.error;
    if (c.error) throw c.error;
    const urls = await photoUrls(BUCKET, p.data.map((x) => x.image_path).filter((x) => SAFE_PATH.test(x)));
    return [
      ...p.data.map((x) => ({ table: "posts", id: x.id, userId: x.user_id, who: x.author_name, text: x.caption || "(no caption)", at: x.created_at,
        imageUrl: urls[x.image_path] || "", auto: modReady && !x.hidden_by, waiting: x.approved === false })),
      ...c.data.map((x) => ({ table: "comments", id: x.id, userId: x.user_id, who: x.author_name, text: x.body, at: x.created_at, postId: x.post_id,
        auto: modReady && !x.hidden_by })),
    ];
  },

  // This browser blurred a public photo: put it in the moderators' list (never hides it).
  async autoFlag(postId, score) {
    if (demo) {
      const all = readDemo(DEMO_PHOTO_FLAGS);
      if (!all.some((f) => f.post_id === postId)) all.push({ post_id: postId, score, created_at: new Date().toISOString() });
      writeDemo(DEMO_PHOTO_FLAGS, all);
      return;
    }
    const { error } = await sb.rpc("auto_flag_photo", { p_post: postId, p_score: score });
    if (error) console.warn(error);
  },

  // Moderators: everything the automatic checks held (supabase/auto-moderation.sql's list_held).
  // null when that SQL hasn't been run yet.
  async listHeld() {
    if (demo) {
      const posts = readDemo(DEMO_POSTS);
      const flagged = readDemo(DEMO_PHOTO_FLAGS).flatMap((f) => {
        const p = posts.find((x) => x.id === f.post_id && x.status === "visible" && x.approved !== false && !x.photo_cleared);
        return p ? [{ kind: "photo", id: p.id, created_at: f.created_at, reason: "the photo check", body: p.caption, author: p.author_name,
          imageUrl: p.image_url, score: f.score }] : [];
      });
      const comments = readDemo(DEMO_COMMENTS).filter((c) => c.held_reason && c.status === "visible")
        .map((c) => ({ kind: "comment", id: c.id, created_at: c.created_at, reason: c.held_reason, body: c.body, author: c.author_name, place: "post-" + c.post_id }));
      const reports = JSON.parse(localStorage.getItem("phragReports") || "[]").filter((r) => r.held_reason)
        .map((r) => ({ kind: "report", id: r.id, created_at: r.created_at, reason: r.held_reason, body: r.notes, place: "report-" + r.id }));
      const events = JSON.parse(localStorage.getItem("phragSiteEvents") || "[]").filter((e) => e.held_reason)
        .map((e) => ({ kind: "event", id: e.id, created_at: e.created_at, reason: e.held_reason,
          body: [e.done_by, e.notes].filter(Boolean).join(" · "), place: e.site }));
      return [...comments, ...reports, ...events, ...flagged].sort((a, b) => b.created_at.localeCompare(a.created_at));
    }
    const { data, error } = await sb.rpc("list_held");
    if (error) {
      if (["PGRST202", "42883"].includes(error.code) || error.status === 404) return null;
      throw error;
    }
    const photos = data.filter((x) => x.kind === "photo" && SAFE_PATH.test(x.image_path || ""));
    const urls = photos.length ? await photoUrls(BUCKET, photos.map((x) => x.image_path)) : {};
    return data.map((x) => ({ ...x, imageUrl: urls[x.image_path] || "" }));
  },

  async releaseHeld(kind, id, allow) {
    if (demo) {
      if (kind === "photo") {
        writeDemo(DEMO_PHOTO_FLAGS, readDemo(DEMO_PHOTO_FLAGS).filter((f) => f.post_id !== id));
        const all = readDemo(DEMO_POSTS);
        const row = all.find((p) => p.id === id);
        if (row) { if (allow) row.photo_cleared = true; else row.status = "hidden"; }
        writeDemo(DEMO_POSTS, all);
        return;
      }
      const key = { comment: DEMO_COMMENTS, report: "phragReports", event: "phragSiteEvents" }[kind];
      const all = readDemo(key);
      const row = all.find((r) => r.id === id);
      if (row) {
        row.held_reason = null;
        if (!allow && kind === "comment") row.status = "hidden";
        if (!allow && kind !== "comment") { row.notes = null; if (kind === "event") row.done_by = null; }
      }
      writeDemo(key, all);
      return;
    }
    await rpc("release_held", { p_kind: kind, p_id: id, p_allow: allow });
  },

  async restore(table, id) {
    if (demo) {
      const key = table === "posts" ? DEMO_POSTS : DEMO_COMMENTS;
      const all = readDemo(key);
      const row = all.find((r) => r.id === id);
      if (row) { row.status = "visible"; row.auto = false; }
      writeDemo(key, all);
      demoClearFlags(id);
      return;
    }
    const { error } = await sb.from(table).update({ status: "visible", hidden_by: null }).eq("id", id);
    if (error) throw error;
  },

  // "Report this": is the flags table set up yet? (Lets the site be published before the database
  // script is run: the Report button just stays hidden until the table exists.)
  async flagsAvailable() {
    if (demo) return true;
    const { error } = await sb.from("flags").select("id").limit(1);
    return !(error && (error.code === "PGRST205" || error.status === 404));
  },

  async report(kind, itemId, reason) {
    if (demo) {
      const all = readDemo("phragFlags");
      if (all.some((f) => f.user_id === me.id && f.kind === kind && f.item_id === itemId)) throw { code: "23505" };
      all.push({ user_id: me.id, kind, item_id: itemId, reason });
      writeDemo("phragFlags", all);
      // 3 reports from different people hide the item at once (as moderation.sql does).
      if (new Set(all.filter((f) => f.kind === kind && f.item_id === itemId).map((f) => f.user_id)).size >= 3) {
        const rows = readDemo(demoKey(kind === "post" ? "posts" : "comments"));
        const row = rows.find((r) => r.id === itemId && r.status === "visible");
        if (row) { row.status = "hidden"; row.auto = true; }
        writeDemo(demoKey(kind === "post" ? "posts" : "comments"), rows);
      }
      return;
    }
    const { error } = await sb.from("flags").insert({ user_id: me.id, kind, item_id: itemId, reason });
    if (error) throw error;
  },

  async clearFlags(itemId) { // moderators only: the reports were looked at, so stop showing them
    if (demo) { writeDemo("phragFlags", readDemo("phragFlags").filter((f) => f.item_id !== itemId)); return; }
    // dismiss_flags (community.sql) marks them resolved and logs who did it. Before that SQL is
    // run, fall back to deleting them.
    const { error } = await sb.rpc("dismiss_flags", { p_kind: flagKinds[itemId] || "post", p_id: itemId });
    if (!error) return;
    if (!/dismiss_flags|PGRST202|42883/.test(error.message + error.code)) throw error;
    const { error: e2 } = await sb.from("flags").delete().eq("item_id", itemId);
    if (e2) throw e2;
  },

  async listFlags() { // moderators only
    if (demo) return readDemo("phragFlags");
    const { data, error } = await sb.from("flags").select("kind,item_id,reason");
    if (error) throw error;
    return data;
  },
};

// Moderators see how many people reported an item, and why.
function flagNote(id) {
  const reasons = flags[id];
  if (!reasons || !reasons.length) return [];
  const note = h("p", { className: "flagged" }, `⚑ Reported ${reasons.length}×: ${reasons.join(" · ")} `);
  note.append(actionBtn("Dismiss reports", "link-btn", async () => {
    await store.clearFlags(id);
    delete flags[id];
    note.remove();
    if (modReady) await renderHidden(); // the Reported list and the menu's number follow
  }));
  return [note];
}

async function loadFlags() {
  flags = {};
  flagKinds = {};
  if (!me || !flagsReady || !isMod()) return;
  try {
    for (const f of await store.listFlags()) {
      (flags[f.item_id] = flags[f.item_id] || []).push(f.reason);
      flagKinds[f.item_id] = f.kind;
    }
  } catch (e) { console.error(e); }
}

// A small form right under an item (not a browser pop-up), with the answer shown in it.
// Used by "Report" (everyone) and "Block account" (moderators).
function inlineForm(after, o) {
  const open = after.parentNode.querySelector(`.report-form[data-for="${o.name}"]`);
  if (open) { open.querySelector("textarea").focus(); return Promise.resolve(); }
  const reason = h("textarea", { rows: 2, maxLength: 300, placeholder: o.placeholder }); // blank is checked below, with a clearer message
  reason.setAttribute("aria-label", o.question);
  const send = h("button", { type: "submit", className: "button small-btn" + (o.danger ? " danger" : "") }, o.sendLabel);
  const cancel = h("button", { type: "button", className: "link-btn" }, "Cancel");
  const msg = h("p", { className: "small", role: "status" });
  const form = h("form", { className: "report-form" },
    h("p", { className: "small" }, h("strong", {}, o.question), " " + o.note),
    reason, h("div", { className: "report-actions" }, send, cancel), msg);
  form.dataset.for = o.name;
  const close = () => { form.remove(); [...after.querySelectorAll("button")].find((b) => b.textContent === o.opener)?.focus(); };
  cancel.addEventListener("click", close);
  form.addEventListener("keydown", (e) => { if (e.key === "Escape") { e.stopPropagation(); close(); } });
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (o.required && !reason.value.trim()) { msg.textContent = "Please say why, in a few words."; reason.focus(); return; }
    send.disabled = true;
    try {
      await o.send(reason.value.trim().slice(0, 300));
      form.replaceChildren(h("p", { className: "small", role: "status" }, o.done));
      setTimeout(() => form.remove(), 6000);
      if (o.after) await o.after();
    } catch (err) {
      console.error(err);
      msg.textContent = o.error(err);
      send.disabled = false;
    }
  });
  after.after(form);
  reason.focus();
  return Promise.resolve();
}

function reportItem(kind, id, after) {
  return inlineForm(after, {
    name: "report", opener: "Report", question: "Why are you reporting this?", note: "A moderator will read it.",
    placeholder: "For example: shows a person's face, isn't Phragmites, rude or spam",
    sendLabel: "Send report", required: true, done: "Thank you. A moderator will take a look.",
    send: (why) => store.report(kind, id, why),
    error: (err) => err && err.code === "23505" ? "You've already reported this." : friendly(err, "Couldn't send your report. Please try again."),
  });
}

// Moderators: block the account behind a post or comment. Everything it posted is hidden and it
// can't post, comment or report any more, until someone unblocks it under "Blocked accounts".
function blockItem(kind, id, after) {
  return inlineForm(after, {
    name: "block", opener: "Block account", danger: true, question: "Block this account?",
    note: "Everything it posted is hidden and it can't post, comment or report. You can undo this under Blocked accounts.",
    placeholder: "Reason (optional, only moderators see it)", sendLabel: "Block account",
    done: "Account blocked.",
    send: (why) => store.block(kind, id, why),
    after: async () => {
      await reload();
      $("mod-msg").textContent = "Account blocked. Everything it posted is hidden. To undo, use Unblock under Blocked accounts.";
    },
    error: (err) => (err && err.message) || "Couldn't block this account. Please try again.",
  });
}

// Moderators: the sign-in email of whoever posted, next to their name. Never shown to anyone else.
function emailTag(id) {
  if (!emails[id]) return null;
  const tag = h("span", { className: "author-email", title: "Sign-in email (only experts and editors see this)" }, emails[id]);
  tag.setAttribute("translate", "no");
  return tag;
}

// Server rate-limit messages start with "You've"; show those, keep other errors generic.
const friendly = (err, fallback) => (err && /^(You've|Your account)/.test(err.message || "") ? err.message : fallback);

// ---------- Feed ----------
function km(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(x));
}

function coordsText(p) {
  return p.precise
    ? `${p.lat.toFixed(5)}, ${p.lng.toFixed(5)}`
    : `≈ ${p.lat.toFixed(2)}, ${p.lng.toFixed(2)} (approximate)`;
}

function renderFeed() {
  const feed = $("feed");
  // Hiding, restoring or filtering redraws the feed: reopen the comment panels that were open.
  const wasOpen = new Set([...feed.querySelectorAll(".post")]
    .filter((card) => !card.querySelector(".comments").hidden).map((card) => card.id));
  feed.textContent = "";
  let list = posts.filter((p) => guess === "all" || p.id_guess === guess);
  list.forEach((p) => delete p.km);
  if (mode === "new" && !loadFailed) {
    $("feed-status").textContent = guess !== "all" && posts.length
      ? `${list.length} of ${posts.length} photo${posts.length === 1 ? "" : "s"}`
      : `${posts.length} photo${posts.length === 1 ? "" : "s"}`;
  }
  if (mode === "near" && userPos) {
    list.forEach((p) => (p.km = km(userPos, p)));
    list.sort((a, b) => a.km - b.km);
    const radius = Number($("radius").value); // 0 means all of Utah
    if (radius) list = list.filter((p) => p.km <= radius);
    $("feed-status").textContent = radius
      ? `${list.length} photo${list.length === 1 ? "" : "s"} within ${radius} km of you`
      : `${list.length} photo${list.length === 1 ? "" : "s"}, nearest first`;
  }
  if (!list.length) {
    const nearby = mode === "near" && userPos;
    if (!posts.length && !nearby && !loadFailed) {
      // Nothing has been shared at all: say what to do next instead of just "nothing here".
      feed.append(h("div", { className: "empty empty-start" },
        h("h2", {}, "Be the first to share a photo"),
        h("p", {}, "Seen a tall reed near water? Photograph it from public land or your own property, then share it here."),
        h("p", {}, h("a", { href: "identify.html" }, "How to tell invasive from native Phragmites"))));
    } else {
      feed.append(h("p", { className: "empty" }, guess !== "all" && posts.length
        ? "No photos match this filter. Choose All to see every photo."
        : nearby
          ? "No photos near you yet. Try a wider distance, or be the first to share one!"
          : "No photos yet. Be the first to share one!"));
    }
    appendMore(feed);
    return;
  }
  list.forEach((p) => {
    const card = renderPost(p);
    feed.append(card);
    if (wasOpen.has(card.id)) card.querySelector(".actions button").click();
  });
  appendMore(feed);
  // Jump to a linked post (#post-...) only when the page first opens, not on every redraw.
  if (!hashHandled) {
    const target = location.hash && document.getElementById(location.hash.slice(1));
    if (target) target.scrollIntoView();
  }
}

// A full page of photos means there may be older ones: offer to load another page.
function appendMore(feed) {
  if (demo || loadFailed || posts.length < postLimit) return;
  const btn = h("button", { type: "button", className: "button more-btn" }, "Show more photos");
  btn.addEventListener("click", async () => { btn.disabled = true; postLimit += PAGE_SIZE; await reload(); });
  feed.append(btn);
}

// The photo check (photo-check.js) on a photo: blurred while checked, heavily blurred if it may be
// inappropriate. Moderators get a Show button. Without photo-check.js the photo just shows.
function guardPhoto(img, opts) {
  if (photoCheck && img) photoCheck.guard(img, { canShow: isMod(), ...opts });
}
const heldText = (reason) => `It has ${reason}, so a moderator will check it before anyone else sees it.`;

function renderPost(p) {
  const card = h("article", { className: "post", id: "post-" + p.id });
  const head = h("div", { className: "post-head" }, h("span", { className: "who" }, p.author_name), emailTag(p.id));
  if (p.author_is_expert) head.append(badge());
  head.append(h("span", { className: "tag" }, ID_LABELS[p.id_guess] || ""));
  card.append(head);
  if (p.imageUrl) {
    const img = h("img", { className: "post-photo", src: p.imageUrl, loading: "lazy",
      alt: p.caption ? "Phragmites photo: " + p.caption : "Photo of Phragmites" });
    card.append(img);
    guardPhoto(img, { key: p.image_path || p.id, cleared: p.photo_cleared || p.author_is_expert,
      onFlag: (score) => store.autoFlag(p.id, score) });
  }

  const body = h("div", { className: "post-body" });
  if (p.caption) body.append(h("p", {}, p.caption));
  const meta = h("p", { className: "meta" },
    `Seen ${day(p.taken_on)} · ${coordsText(p)} · `,
    h("a", { href: `map.html?lat=${p.lat}&lng=${p.lng}&zoom=${p.precise ? 16 : 13}` }, "View on map"),
    p.km != null ? ` · ${p.km < 10 ? p.km.toFixed(1) : Math.round(p.km)} km away` : "");
  body.append(meta, ...flagNote(p.id));

  const panel = h("div", { className: "comments", hidden: true });
  const toggle = h("button", { type: "button" }, `Comments (${p.comment_count})`);
  toggle.addEventListener("click", async () => {
    panel.hidden = !panel.hidden;
    if (!panel.hidden) await renderComments(p, panel, toggle);
  });
  const actions = h("div", { className: "actions" }, toggle);
  if (me && (me.isExpert || me.isEditor) && !p.is_mine) actions.append(actionBtn("Hide", "", async () => {
    if (!confirm("Hide this photo from the public feed?")) return;
    await store.hide("posts", p.id); await reload();
  }));
  if (p.is_mine) actions.append(actionBtn("Delete", "danger", async () => {
    if (!confirm("Delete your photo and its comments?")) return;
    await store.remove("posts", p.id, p.image_path); await reload();
  }));
  if (me && flagsReady && !p.is_mine) actions.append(actionBtn("Report", "", () => reportItem("post", p.id, actions)));
  if (isMod() && modReady && !p.is_mine && !p.author_is_expert) actions.append(actionBtn("Block account", "", () => blockItem("post", p.id, actions)));
  body.append(actions);
  card.append(body, panel);
  return card;
}

function actionBtn(label, cls, fn) {
  const b = h("button", { type: "button", className: cls }, label);
  b.addEventListener("click", () => fn().catch((e) => { console.error(e); alert("That didn't work. Please try again."); }));
  return b;
}

async function renderComments(p, panel, toggle) {
  panel.textContent = "Loading…";
  let comments;
  try { comments = await store.listComments(p.id); }
  catch (e) { console.error(e); panel.textContent = "Couldn't load comments."; return; }
  Object.assign(emails, await store.emailsFor("comment", comments.map((c) => c.id)));
  panel.textContent = "";
  toggle.textContent = `Comments (${comments.length})`;
  if (!comments.length) panel.append(h("p", { className: "small" }, "No comments yet."));

  for (const c of comments) {
    const row = h("div", { className: "comment" + (c.author_is_expert ? " by-expert" : "") });
    const who = h("p", {}, h("strong", {}, c.author_name), " ");
    if (emails[c.id]) who.append(emailTag(c.id), " ");
    if (c.author_is_expert) who.append(badge(), " ");
    who.append(h("span", { className: "meta" }, when(c.created_at)));
    if (c.held_reason) who.append(h("span", { className: "held-tag" }, "Waiting for a moderator"));
    row.append(who, h("p", {}, c.body), ...flagNote(c.id));
    if (c.held_reason) row.append(h("p", { className: "small" }, "Only you can see this comment for now. " + heldText(c.held_reason)));
    const acts = h("div", { className: "actions" });
    if (me && (me.isExpert || me.isEditor) && !c.is_mine) acts.append(actionBtn("Hide", "", async () => {
      if (!confirm("Hide this comment from the public?")) return;
      await store.hide("comments", c.id); await renderComments(p, panel, toggle); await renderHidden();
    }));
    if (c.is_mine) acts.append(actionBtn("Delete", "danger", async () => {
      if (!confirm("Delete your comment?")) return;
      await store.remove("comments", c.id); await renderComments(p, panel, toggle);
    }));
    if (me && flagsReady && !c.is_mine) acts.append(actionBtn("Report", "", () => reportItem("comment", c.id, acts)));
    if (isMod() && modReady && !c.is_mine && !c.author_is_expert) acts.append(actionBtn("Block account", "", () => blockItem("comment", c.id, acts)));
    if (acts.children.length) row.append(acts);
    panel.append(row);
  }

  if (!me) {
    const link = h("a", { href: "login.html" }, "Sign in");
    link.setAttribute("data-signin", ""); // opens the sign-in panel under the header (signin-bar.js)
    panel.append(h("p", { className: "small" }, link, " to comment."));
    return;
  }
  const name = h("input", { type: "text", maxLength: 60, placeholder: "Your name", required: true,
    value: localStorage.getItem("phragName") || "" });
  name.setAttribute("aria-label", "Your name");
  const text = h("textarea", { rows: 3, maxLength: 1000, placeholder: "Add a comment…", required: true });
  text.setAttribute("aria-label", "Comment");
  const send = h("button", { type: "submit" }, "Post comment");
  const msg = h("p", { className: "small", role: "status" });
  const form = h("form", { className: "comment-form" }, name, text, send, msg);
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    // "required" accepts a field of only spaces, and the database would refuse it with no reason given.
    if (!name.value.trim()) { msg.textContent = "Please type your name."; name.focus(); return; }
    if (!text.value.trim()) { msg.textContent = "Please type a comment."; text.focus(); return; }
    if (window.phragHeldWarning && window.phragHeldWarning(form, `${text.value.trim()} ${name.value.trim()}`, isMod())) return;
    send.disabled = true;
    try {
      localStorage.setItem("phragName", name.value.trim());
      await store.createComment(p.id, name.value.trim(), text.value.trim());
      await renderComments(p, panel, toggle);
    } catch (err) {
      console.error(err);
      msg.textContent = friendly(err, "Couldn't post your comment. Please try again.");
      send.disabled = false;
    }
  });
  panel.append(form);
}

async function reload() {
  $("feed-status").textContent = "Loading…";
  loadFailed = false;
  try {
    posts = await store.listPosts(postLimit);
    await loadFlags();
    emails = await store.emailsFor("post", posts.map((p) => p.id));
  } catch (e) {
    console.error(e);
    $("feed-status").textContent = "Couldn't load photos.";
    loadFailed = true;
    posts = [];
  }
  try { pending = await store.listPending(); } catch (e) { console.error(e); pending = []; }
  renderFeed();
  hashHandled = true;
  renderMyPending();
  await renderHidden();
}

// A small row for the moderator lists: photo (if any), what it is, who wrote it (and their email),
// the text, then buttons.
function modRow(o) {
  const row = h("div", { className: "hidden-item" });
  if (o.imageUrl) row.append(h("img", { src: o.imageUrl, alt: o.alt || "Photo", loading: "lazy" }));
  const head = h("p", {}, h("strong", {}, o.label), ` by ${o.who} `);
  if (o.email) { const e = h("span", { className: "author-email" }, o.email); e.setAttribute("translate", "no"); head.append(e, " "); }
  head.append(`· ${when(o.at)}`);
  const info = h("div", {}, head, h("p", { className: "small" }, o.text));
  for (const extra of o.extras || []) info.append(extra);
  const btns = h("div", { className: "mod-actions" }, ...o.buttons);
  info.append(btns);
  row.append(info);
  return row;
}

// The poster's own photos that wait for a moderator (shown to new members, not moderators).
function renderMyPending(note) {
  const box = $("my-pending");
  const mine = isMod() ? [] : pending.filter((p) => p.is_mine);
  box.hidden = !mine.length;
  if (note) $("my-pending-msg").textContent = note;
  const list = $("my-pending-list");
  list.textContent = "";
  for (const p of mine) {
    list.append(modRow({ label: "Your photo", who: p.author_name, at: p.created_at, text: p.caption || "(no caption)",
      imageUrl: p.imageUrl, alt: "Your photo waiting for approval",
      extras: p.held_reason ? [h("p", { className: "small" }, heldText(p.held_reason))] : [],
      buttons: [actionBtn("Delete", "danger", async () => {
        if (!confirm("Delete your photo?")) return;
        await store.remove("posts", p.id, p.image_path); await reload();
      })] }));
  }
}

// Experts and editors: everything that needs a look, in one place (community.html#moderation).
// "Hidden items" works with community.sql alone; the other lists need moderation.sql.
let modScrolled = false;
async function renderHidden() {
  const isModNow = isMod();
  $("moderation").hidden = !isModNow;
  $("hidden-panel").hidden = !isModNow;
  for (const id of ["pending-panel", "reported-panel", "blocked-panel"]) $(id).hidden = !isModNow || !modReady;
  if (!isModNow) return;
  const list = $("hidden-list");
  list.textContent = "Loading…";
  let items, blocked = [];
  try {
    [items, blocked] = await Promise.all([store.listHidden(), modReady ? store.listBlocked() : []]);
  } catch (e) { console.error(e); list.textContent = "Couldn't load hidden items."; return; }
  const blockedIds = new Set(blocked.map((b) => b.user_id));
  const hiddenEmails = {
    ...(await store.emailsFor("post", items.filter((x) => x.table === "posts").map((x) => x.id))),
    ...(await store.emailsFor("comment", items.filter((x) => x.table === "comments").map((x) => x.id))),
  };
  const blockBtn = (kind, id, userId, host) => (modReady && !blockedIds.has(userId) && userId !== me.id
    ? actionBtn("Block account", "", () => blockItem(kind, id, host())) : null);
  const say = (text) => { $("mod-msg").textContent = text; };

  // Waiting for approval
  if (modReady) {
    const pl = $("pending-list");
    pl.textContent = "";
    $("pending-count").textContent = pending.length;
    if (pending.length) $("pending-panel").open = true;
    if (!pending.length) pl.append(h("p", { className: "small" }, "No photos are waiting."));
    const pendEmails = await store.emailsFor("post", pending.map((p) => p.id));
    for (const p of pending) {
      let row;
      const where = h("a", { href: `map.html?lat=${p.lat}&lng=${p.lng}&zoom=${p.precise ? 16 : 13}` }, "View on map");
      row = modRow({ label: "Photo", who: p.author_name, email: pendEmails[p.id], at: p.created_at,
        text: `${ID_LABELS[p.id_guess] || ""} · seen ${day(p.taken_on)} · ${p.caption || "(no caption)"}`,
        imageUrl: p.imageUrl, alt: p.caption ? "Waiting photo: " + p.caption : "Photo waiting for approval",
        extras: [p.held_reason ? h("p", { className: "flagged" }, `Held by the automatic check: it has ${p.held_reason}.`) : null,
          h("p", { className: "small" }, where)].filter(Boolean),
        buttons: [
          actionBtn("Approve", "", async () => { await store.approve(p.id); await reload(); say("Photo approved: it's on the public feed now."); }),
          actionBtn("Hide", "", async () => { await store.hide("posts", p.id); await reload(); say("Photo hidden. It's in Hidden items if you change your mind."); }),
          blockBtn("post", p.id, p.user_id, () => row.querySelector(".mod-actions")),
        ].filter(Boolean) });
      pl.append(row);
      guardPhoto(row.querySelector("img"), { key: p.image_path || p.id, flagged: /photo check/.test(p.held_reason || "") });
    }

    // Reported, still public
    const rl = $("reported-list");
    rl.textContent = "";
    const reportedPosts = posts.filter((p) => flags[p.id]);
    let reportedComments = [];
    try {
      reportedComments = (await store.commentsById(Object.keys(flags).filter((id) => flagKinds[id] === "comment")))
        .filter((c) => c.status === "visible");
    } catch (e) { console.error(e); }
    const repEmails = { ...emails, ...(await store.emailsFor("comment", reportedComments.map((c) => c.id))) };
    $("reported-count").textContent = reportedPosts.length + reportedComments.length;
    if (reportedPosts.length + reportedComments.length) $("reported-panel").open = true;
    else rl.append(h("p", { className: "small" }, "Nothing reported right now."));
    const reasons = (id) => h("p", { className: "flagged" }, `⚑ Reported ${flags[id].length}×: ${flags[id].join(" · ")}`);
    for (const p of reportedPosts) {
      let row;
      row = modRow({ label: "Photo", who: p.author_name, email: repEmails[p.id], at: p.created_at, text: p.caption || "(no caption)",
        imageUrl: p.imageUrl, alt: "Reported photo", extras: [reasons(p.id), h("p", { className: "small" }, h("a", { href: "#post-" + p.id }, "Show it in the feed"))],
        buttons: [
          actionBtn("Hide", "", async () => { await store.hide("posts", p.id); await reload(); say("Photo hidden."); }),
          actionBtn("Dismiss reports", "", async () => { await store.clearFlags(p.id); await reload(); say("Reports dismissed. The photo stays up."); }),
          p.author_is_expert || p.is_mine ? null : blockBtn("post", p.id, null, () => row.querySelector(".mod-actions")),
        ].filter(Boolean) });
      rl.append(row);
      guardPhoto(row.querySelector("img"), { key: p.image_path || p.id, cleared: p.photo_cleared });
    }
    for (const c of reportedComments) {
      let row;
      row = modRow({ label: "Comment", who: c.author_name, email: repEmails[c.id], at: c.created_at, text: c.body,
        extras: [reasons(c.id), h("p", { className: "small" }, h("a", { href: "#post-" + c.post_id }, "Show its photo in the feed"))],
        buttons: [
          actionBtn("Hide", "", async () => { await store.hide("comments", c.id); await reload(); say("Comment hidden."); }),
          actionBtn("Dismiss reports", "", async () => { await store.clearFlags(c.id); await reload(); say("Reports dismissed. The comment stays up."); }),
          blockBtn("comment", c.id, c.user_id, () => row.querySelector(".mod-actions")),
        ].filter(Boolean) });
      rl.append(row);
    }

    // Blocked accounts
    const bl = $("blocked-list");
    bl.textContent = "";
    $("blocked-count").textContent = blocked.length;
    if (!blocked.length) bl.append(h("p", { className: "small" }, "No accounts are blocked."));
    for (const b of blocked) {
      const row = h("div", { className: "hidden-item" });
      const email = h("strong", {}, b.email || "(account deleted)");
      email.setAttribute("translate", "no");
      row.append(h("div", {},
        h("p", {}, email, ` · blocked ${when(b.blocked_at)}${b.blocked_by_email ? " by " + b.blocked_by_email : ""}`),
        h("p", { className: "small" }, (b.reason ? "Reason: " + b.reason + ". " : "") +
          `${b.hidden_count} post${b.hidden_count === 1 ? "" : "s"} and comments hidden by the block.`),
        h("div", { className: "mod-actions" }, actionBtn("Unblock", "", async () => {
          if (!confirm(`Unblock ${b.email || "this account"}? Their hidden posts and comments come back.`)) return;
          await store.unblock(b.user_id); await reload(); say("Account unblocked. Its posts are back.");
        }))));
      bl.append(row);
    }
  }

  // Held for a check (supabase/auto-moderation.sql)
  $("held-panel").hidden = !heldReady;
  if (heldReady) await renderHeld(say);

  // Hidden items
  $("hidden-count").textContent = items.length;
  list.textContent = "";
  $("hidden-msg").textContent = "";
  if (!items.length) list.append(h("p", { className: "small" }, "Nothing is hidden."));
  for (const it of items) {
    const kind = it.table === "posts" ? "post" : "comment";
    const extras = [];
    if (it.auto) extras.push(h("p", { className: "flagged" }, `Hidden automatically after ${flags[it.id] ? flags[it.id].length : 3} reports` +
      (flags[it.id] ? `: ${flags[it.id].join(" · ")}` : "") + ". Restore it or keep it hidden."));
    if (it.waiting) extras.push(h("p", { className: "small" }, "Was waiting for approval: restoring puts it back in that list."));
    if (blockedIds.has(it.userId)) extras.push(h("p", { className: "small" }, "This account is blocked."));
    let row;
    row = modRow({ label: it.table === "posts" ? "Photo" : "Comment", who: it.who, email: hiddenEmails[it.id], at: it.at, text: it.text,
      imageUrl: it.imageUrl, alt: "Hidden photo", extras,
      buttons: [
        actionBtn("Restore", "", async () => {
          await store.restore(it.table, it.id);
          const photoHidden = it.table === "comments" && items.some((x) => x.table === "posts" && x.id === it.postId);
          await reload();
          $("hidden-msg").textContent = photoHidden
            ? "Comment restored. Its photo is still hidden, so nobody will see the comment until you restore the photo too."
            : it.waiting ? "Photo restored to the waiting-for-approval list."
            : it.table === "posts" ? "Photo restored to the public feed." : "Comment restored.";
        }),
        it.auto ? actionBtn("Keep hidden", "", async () => { await store.keepHidden(it.table, it.id); await reload(); $("hidden-msg").textContent = "Kept hidden."; }) : null,
        blockBtn(kind, it.id, it.userId, () => row.querySelector(".mod-actions")),
      ].filter(Boolean) });
    list.append(row);
    guardPhoto(row.querySelector("img"), { key: it.imagePath || it.id });
  }
  if (location.hash === "#moderation" && !modScrolled) { modScrolled = true; $("moderation").scrollIntoView(); }
  labelAccount(document.querySelector(".nav-account"), me); // the menu's number follows what's left
}

// What the automatic checks held: allow it, or hide/remove it. Each decision is logged.
const HELD_KINDS = {
  comment: { label: "Comment", allow: "Allow", remove: "Hide", allowed: "Comment allowed: everyone can see it now.", removed: "Comment hidden. It's in Hidden items if you change your mind." },
  report: { label: "Notes on a map report", allow: "Allow", remove: "Remove the notes", allowed: "Notes allowed: they show on the map now.", removed: "Notes removed. The report stays on the map." },
  event: { label: "Notes on a site check or treatment", allow: "Allow", remove: "Remove the notes", allowed: "Notes allowed: they show in the site's history now.", removed: "Notes removed. The entry stays in the history." },
  photo: { label: "Photo blurred by the photo check", allow: "Looks fine", remove: "Hide photo", allowed: "Photo marked as fine: it won't be blurred any more.", removed: "Photo hidden. It's in Hidden items if you change your mind." },
};
async function renderHeld(say) {
  const list = $("held-list");
  let held;
  try { held = await store.listHeld(); }
  catch (e) { console.error(e); list.textContent = "Couldn't load held items."; return; }
  held = held || [];
  list.textContent = "";
  $("held-count").textContent = held.length;
  if (held.length) $("held-panel").open = true;
  else list.append(h("p", { className: "small" }, "Nothing is held right now."));
  for (const x of held) {
    const k = HELD_KINDS[x.kind];
    if (!k) continue;
    const extras = [h("p", { className: "flagged" }, x.kind === "photo"
      ? `A visitor's browser blurred it${x.score != null ? ` (score ${Math.round(x.score * 100)}%)` : ""}. Nobody else's view changes until you decide.`
      : `Held because it has ${x.reason}.`)];
    if (x.kind === "photo") extras.push(h("p", { className: "small" }, h("a", { href: "#post-" + x.id }, "Show it in the feed")));
    if (x.kind === "comment" && x.place) extras.push(h("p", { className: "small" }, h("a", { href: "#" + x.place }, "Show its photo in the feed")));
    else if (x.place) extras.push(h("p", { className: "small" }, h("a", { href: "map.html?site=" + encodeURIComponent(x.place) }, "Show it on the map")));
    const decide = (allow) => async () => {
      await store.releaseHeld(x.kind, x.id, allow);
      await reload();
      say(allow ? k.allowed : k.removed);
    };
    const row = modRow({ label: k.label, who: x.author || "a visitor", at: x.created_at, text: x.body || "(no text)",
      imageUrl: x.imageUrl, alt: "Photo blurred by the photo check", extras,
      buttons: [actionBtn(k.allow, "", decide(true)), actionBtn(k.remove, "danger", decide(false))] });
    list.append(row);
    if (x.kind === "photo") guardPhoto(row.querySelector("img"), { flagged: true });
  }
}

// Chips show the current choice by colour, and tell screen readers with aria-pressed.
const press = (btn, on) => { btn.classList.toggle("active", on); btn.setAttribute("aria-pressed", String(on)); };
$("new-btn").addEventListener("click", () => {
  mode = "new";
  press($("new-btn"), true); press($("near-btn"), false);
  $("radius").hidden = true;
  $("feed-status").textContent = `${posts.length} photo${posts.length === 1 ? "" : "s"}`;
  renderFeed();
});
$("radius").addEventListener("change", renderFeed);
document.querySelectorAll("[data-guess]").forEach((btn) => btn.addEventListener("click", () => {
  guess = btn.dataset.guess;
  document.querySelectorAll("[data-guess]").forEach((b) => press(b, b === btn));
  renderFeed();
}));
$("near-btn").addEventListener("click", () => {
  if (!navigator.geolocation) { $("feed-status").textContent = "Your browser can't share location."; return; }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      userPos = { lat: pos.coords.latitude, lng: pos.coords.longitude };
      mode = "near";
      press($("near-btn"), true); press($("new-btn"), false);
      $("radius").hidden = false;
      renderFeed();
    },
    () => { $("feed-status").textContent = "Couldn't get your location."; }
  );
});

// ---------- Composer ----------
const form = $("post-form");
let pickMap = null, pin = null;

function setPin(lat, lng, note) {
  if (!inUtah(lat, lng)) { $("loc-info").textContent = "That spot is outside Utah. Pick a location inside Utah."; return false; }
  if (!pickMap) pin = { getLatLng: () => ({ lat, lng }) }; // no map library: just keep the spot
  else if (pin) pin.setLatLng([lat, lng]);
  else {
    pin = L.marker([lat, lng], { draggable: true }).addTo(pickMap);
    pin.on("dragend", () => { const p = pin.getLatLng(); setPin(p.lat, p.lng); });
  }
  $("loc-info").textContent = (note ? note + " " : "") + `Location: ${lat.toFixed(5)}, ${lng.toFixed(5)}.` + (pickMap ? " Drag the pin to adjust." : "");
  return true;
}

function initPickMap() {
  if (pickMap) { pickMap.invalidateSize(); return; }
  if (typeof L === "undefined") { // map library blocked: the address search and photo location still work
    $("pick-map").textContent = "The map couldn't load on this network. Use the address search or your photo's location.";
    return;
  }
  pickMap = L.map("pick-map", { minZoom: 5 }).setView([39.3, -111.6], 6);
  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
  }).addTo(pickMap);
  pickMap.on("click", (e) => setPin(e.latlng.lat, e.latlng.lng));
}

function closeComposer() {
  form.reset();
  if (window.phragHeldWarning) window.phragHeldWarning.clear(form);
  form.hidden = true;
  $("preview").hidden = true;
  $("post-msg").textContent = "";
  addrResults.hidden = true;
  if (pin && pickMap) pickMap.removeLayer(pin);
  pin = null;
  $("loc-info").textContent = "Choose a photo and we'll use its location if it has one. You can also click the map.";
}

// Today's date where the visitor is. toISOString() alone gives the UTC date, which is already
// tomorrow on Utah evenings.
const localDate = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);

$("share-btn").addEventListener("click", () => {
  form.hidden = false;
  form.taken_on.value = localDate(new Date());
  form.taken_on.max = form.taken_on.value;
  form.author_name.value = localStorage.getItem("phragName") || "";
  initPickMap();
  setTimeout(() => pickMap && pickMap.invalidateSize(), 50);
  form.scrollIntoView({ behavior: "smooth", block: "start" });
  form.photo.focus({ preventScroll: true });
});
$("cancel-post").addEventListener("click", closeComposer);
// Escape closes the composer (unless it's closing the address results list) and goes back to its button.
form.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!addrResults.hidden) { addrResults.hidden = true; return; }
  closeComposer();
  $("share-btn").focus();
});

// Search an address instead of clicking the map.
const addrResults = $("addr-results");
async function findAddress() {
  const q = $("addr-input").value.trim();
  if (q.length < 3) {
    addrResults.hidden = false;
    addrResults.textContent = "";
    addrResults.append(h("li", {}, h("div", { className: "note" }, "Type at least 3 letters of the address or place.")));
    return;
  }
  const btn = $("addr-btn");
  btn.disabled = true;
  addrResults.hidden = false;
  addrResults.textContent = "";
  const note = (text) => addrResults.append(h("li", {}, h("div", { className: "note" }, text)));
  const pick = (r) => {
    addrResults.hidden = true;
    if (setPin(r.lat, r.lng, "Using the address you searched.")) pickMap?.setView([r.lat, r.lng], 16);
  };
  note("Searching…");
  try {
    const found = await window.phragGeocode.search(q);
    addrResults.textContent = "";
    if (!found.length) { note("No matches in Utah. Try adding the city."); return; }
    if (found.length === 1) { pick(found[0]); return; }
    for (const r of found) {
      const b = h("button", { type: "button" }, r.name);
      b.addEventListener("click", () => pick(r));
      addrResults.append(h("li", {}, b));
    }
  } catch (e) {
    console.error(e);
    addrResults.textContent = "";
    note("Search isn't working right now. Click the map instead.");
  } finally {
    btn.disabled = false;
  }
}
$("addr-btn").addEventListener("click", findAddress);
$("addr-input").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); findAddress(); } });

// Photos carry their GPS position and date. We read them here, then the saved copy is
// re-drawn without that hidden data.
form.photo.addEventListener("change", async () => {
  if (photoCheck && !isMod()) photoCheck.warm(); // ready by the time they press Post
  const file = form.photo.files[0];
  if (!file) return;
  $("post-msg").textContent = "";
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) {
    $("preview").hidden = true;
    $("post-msg").textContent = "Please choose a JPG, PNG or WebP photo.";
    return;
  }
  $("preview").src = URL.createObjectURL(file);
  $("preview").hidden = false;
  const noLocation = "This photo has no location saved in it. Click the map or use your current location.";
  // The "lite" exifr build reads JPEG photos only (it throws "Unknown file format" on PNG), and
  // PNG screenshots rarely carry a location anyway, so say so straight away.
  if (typeof exifr === "undefined" || file.type !== "image/jpeg") { $("loc-info").textContent = noLocation; return; }
  try {
    const gps = await exifr.gps(file);
    if (gps && Number.isFinite(gps.latitude) && Number.isFinite(gps.longitude)) {
      if (setPin(gps.latitude, gps.longitude, "Location read from your photo.")) pickMap?.setView([gps.latitude, gps.longitude], 14);
      else $("loc-info").textContent = "This photo's location is outside Utah. Click the map to choose where it was taken.";
    } else {
      $("loc-info").textContent = noLocation;
    }
    // The "lite" exifr build the page loads throws on a list of tags, so read the default set.
    const meta = await exifr.parse(file);
    const d = meta && meta.DateTimeOriginal;
    if (d instanceof Date && !isNaN(d)) {
      const iso = localDate(d);
      if (iso <= form.taken_on.max) form.taken_on.value = iso;
    }
  } catch (e) { console.error(e); $("loc-info").textContent = noLocation; }
});

$("gps-btn").addEventListener("click", () => {
  if (!navigator.geolocation) { $("loc-info").textContent = "Your browser can't share location."; return; }
  navigator.geolocation.getCurrentPosition(
    (p) => { if (setPin(p.coords.latitude, p.coords.longitude, "Using your current location.")) pickMap?.setView([p.coords.latitude, p.coords.longitude], 14); },
    () => { $("loc-info").textContent = "Couldn't get your location. Click the map instead."; }
  );
});

// Re-draws the photo as a JPEG: shrinks big phone photos and drops hidden metadata.
// (Same approach as cms.js; kept separate so each page loads only what it needs.)
async function shrink(file) {
  const bmp = await createImageBitmap(file);
  const maxW = demo ? 1000 : 1600;
  const scale = Math.min(1, maxW / bmp.width);
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, "image/jpeg", 0.82));
}

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("post-msg");
  const file = form.photo.files[0];
  if (!file) { msg.textContent = "Choose a photo first."; return; }
  if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { msg.textContent = "Please choose a JPG, PNG or WebP photo."; return; }
  if (file.size > 25 * 1024 * 1024) { msg.textContent = "That photo is too large (over 25 MB)."; return; }
  if (!pin) { msg.textContent = "Place the pin where the photo was taken."; return; }
  if (!form.author_name.value.trim()) { msg.textContent = "Please type the name to show with your post."; form.author_name.focus(); return; }
  const { lat, lng } = pin.getLatLng();
  if (window.phragHeldWarning && window.phragHeldWarning(form, `${form.caption.value.trim()} ${form.author_name.value.trim()}`, isMod())) return;
  const submit = form.querySelector("[type=submit]");
  submit.disabled = true;
  msg.textContent = "Posting…";
  try {
    const name = form.author_name.value.trim();
    localStorage.setItem("phragName", name);
    const blob = await shrink(file);
    // The photo check (photo-check.js, in this browser). Experts and editors skip it.
    let photoHold = false;
    if (photoCheck && !isMod()) {
      msg.textContent = "Checking the photo…";
      const result = await photoCheck.scoreBlob(blob);
      if (result && result.verdict === "block") {
        msg.textContent = "This photo can't be posted: our automatic photo check says it may be inappropriate. If that's a mistake, try another photo of the plants.";
        return;
      }
      photoHold = !!(result && result.verdict === "hold");
      msg.textContent = "Posting…";
    }
    const made = await store.createPost({
      author_name: name, lat, lng, precise: form.precise.checked, taken_on: form.taken_on.value,
      id_guess: form.id_guess.value, caption: form.caption.value.trim() || null,
    }, blob, photoHold) || {};
    closeComposer();
    await reload();
    const mine = pending.find((p) => p.is_mine && (p.id === made.id || p.image_path === made.image_path));
    if (mine) {
      renderMyPending(mine.held_reason
        ? `Thanks! Your photo was sent to a moderator first: ${heldText(mine.held_reason).replace(/^It/, "it")} This usually takes a day or two.`
        : "Thanks! Your photo was sent to a moderator. It will appear for everyone once it's approved, usually within a day or two. Members' photos go up straight away after 3 are approved.");
      $("my-pending").scrollIntoView({ behavior: "smooth", block: "start" });
    }
  } catch (err) {
    console.error(err);
    msg.textContent = friendly(err, "Couldn't post your photo. Please try again.");
  } finally {
    submit.disabled = false;
  }
});

// ---------- Start up ----------
(async function init() {
  $("demo-note").hidden = !demo;
  try { me = await getMember(); } catch (e) { console.error(e); }
  if (me) { try { flagsReady = await store.flagsAvailable(); } catch (e) { console.error(e); } }
  if (me) { // is supabase/moderation.sql set up? (count_moderation answers 0 for non-moderators)
    const { missing, error } = await access("count_moderation");
    modReady = !missing && !error;
  }
  // Is supabase/auto-moderation.sql set up? (held text and photo flags)
  if (demo) heldReady = true;
  else if (me) {
    const { error } = await sb.from("comments").select("held_reason").limit(1);
    heldReady = !error;
  }
  $("share-btn").hidden = !me;
  $("signin-link").hidden = !!me;
  await reload();
})();
