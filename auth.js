// Shared sign-in helper. Creates the one Supabase client for the page and tells other
// scripts who is signed in. With no keys in config.js it runs in demo mode: "signing in"
// only sets a flag in this browser, and edits stay in this browser too.
(function () {
  const cfg = window.PHRAG_CONFIG || {};
  const demo = !cfg.supabaseUrl || !cfg.supabaseKey;
  const sb = demo ? null : window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey);

  const ROLE_CACHE = "phragRoles"; // last role check that worked, kept for this browser tab
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  // Instant guess at whether someone is signed in, from the sign-in this browser has saved
  // (no network). The account button uses it so it doesn't say "Sign in" while getMember waits
  // on the database for roles, which can take seconds when it is slow or waking up. getMember
  // still has the final say (a saved sign-in can turn out to be expired).
  function savedSignIn() {
    try {
      if (demo) return localStorage.getItem("phragDemoMember") === "1";
      const key = (sb.auth && sb.auth.storageKey) || `sb-${new URL(cfg.supabaseUrl).hostname.split(".")[0]}-auth-token`;
      return !!localStorage.getItem(key);
    } catch (e) { return false; }
  }

  // Returns null when signed out, else { id, email, isEditor, isExpert, roleError }.
  // Anyone signed in is returned; the flags say whether they also have a member role.
  // roleError is true when the role check itself failed (not the same as "no role"), so pages
  // can say "couldn't check" instead of quietly turning editing off.
  // Callers that ask at the same moment share one check.
  let pending = null;
  function getMember() {
    if (!pending) pending = loadMember().finally(() => { pending = null; });
    return pending;
  }

  async function loadMember() {
    if (demo) {
      // The demo member has both roles. phragDemoRole = "member" (set by the tests) makes it an
      // ordinary member instead, to try what a new member sees.
      const role = localStorage.getItem("phragDemoRole") !== "member";
      return localStorage.getItem("phragDemoMember") === "1"
        ? { id: "demo-user", email: "Demo member", isEditor: role, isExpert: role, roleError: false }
        : null;
    }
    const { data } = await sb.auth.getSession();
    const user = data.session && data.session.user;
    if (!user) return null;

    const [editor, expert] = await Promise.all([
      checkRole("is_editor", "editors", user.id),
      checkRole("is_expert", "experts", user.id),
    ]);
    if (editor.ok && expert.ok) {
      saveCache(user.id, editor.value, expert.value);
      return { id: user.id, email: user.email, isEditor: editor.value, isExpert: expert.value, roleError: false };
    }
    // The check failed (network blip, expired token mid-refresh...). Fall back to the last
    // answer that worked for this same person, if there is one.
    const cached = readCache(user.id);
    return {
      id: user.id, email: user.email,
      isEditor: editor.ok ? editor.value : !!(cached && cached.isEditor),
      isExpert: expert.ok ? expert.value : !!(cached && cached.isExpert),
      roleError: !cached,
    };
  }

  // { ok: true, value } when the database gave a real answer, { ok: false } when it didn't.
  // Roles come from the approved-email list or the older user-ID tables, both checked by the
  // database function. If supabase/members.sql hasn't been run yet the function doesn't exist,
  // so use the user-ID table instead.
  async function checkRole(fn, table, userId) {
    for (let attempt = 0; attempt < 2; attempt++) {
      const { data, error } = await sb.rpc(fn);
      if (!error) return { ok: true, value: data === true };
      if (error.code === "PGRST202" || error.status === 404) {
        const row = await sb.from(table).select("user_id").eq("user_id", userId).maybeSingle();
        if (!row.error) return { ok: true, value: !!row.data };
      }
      if (attempt === 0) await sleep(800);
    }
    return { ok: false };
  }

  function saveCache(id, isEditor, isExpert) {
    try { sessionStorage.setItem(ROLE_CACHE, JSON.stringify({ id, isEditor, isExpert })); } catch (e) { /* storage blocked */ }
  }
  function readCache(id) {
    try {
      const c = JSON.parse(sessionStorage.getItem(ROLE_CACHE) || "null");
      return c && c.id === id ? c : null;
    } catch (e) { return null; }
  }

  // Web addresses for stored photos. Hidden photos are protected by making the bucket private, so
  // each visible photo gets a temporary signed address. If signing isn't possible (the bucket is
  // still public because the SQL hasn't been re-run), fall back to the plain public address.
  async function photoUrls(bucket, paths) {
    const out = {};
    paths.forEach((p) => { out[p] = `${cfg.supabaseUrl}/storage/v1/object/public/${bucket}/${p}`; });
    if (demo || !sb || !paths.length) return out;
    try {
      const { data, error } = await sb.storage.from(bucket).createSignedUrls(paths, 3600);
      if (!error && data) data.forEach((d) => { if (d.signedUrl && d.path) out[d.path] = d.signedUrl; });
    } catch (e) { console.error(e); }
    return out;
  }

  // Is "Continue with Google" switched on in Supabase (Authentication > Sign In / Providers)?
  // Supabase's public settings say so, which lets the button appear by itself once an admin
  // turns Google on, and stay hidden before that (or in demo mode, or if the check fails).
  // Remembered for this tab so each page doesn't ask again.
  const GOOGLE_CACHE = "phragGoogleOn";
  let googleCheck = null;
  function googleEnabled() {
    if (demo) return Promise.resolve(false);
    if (!googleCheck) googleCheck = (async () => {
      try {
        const saved = sessionStorage.getItem(GOOGLE_CACHE);
        if (saved !== null) return saved === "1";
      } catch (e) { /* storage blocked */ }
      try {
        const res = await fetch(cfg.supabaseUrl + "/auth/v1/settings", { headers: { apikey: cfg.supabaseKey } });
        if (!res.ok) return false;
        const on = !!((await res.json()).external || {}).google;
        try { sessionStorage.setItem(GOOGLE_CACHE, on ? "1" : "0"); } catch (e) { /* storage blocked */ }
        return on;
      } catch (e) { return false; }
    })();
    return googleCheck;
  }

  // Leaves for Google's sign-in screen, which sends the person back to this same page.
  // Returns an error message, or nothing (the page is already leaving).
  async function signInWithGoogle() {
    const { error } = await sb.auth.signInWithOAuth({
      provider: "google",
      options: { redirectTo: location.origin + location.pathname },
    });
    if (error) { console.error(error); return "Couldn't open Google sign-in. Try the email link instead."; }
  }

  // Access requests and the member list (supabase/access-requests.sql), by function name.
  // Resolves to { data, error, missing }: missing is true when that SQL file hasn't been run
  // yet, so pages can hide these tools instead of showing an error. In demo mode the same
  // calls work on lists kept in this browser.
  async function access(fn, args) {
    if (demo) return demoAccess(fn, args || {});
    const { data, error } = await sb.rpc(fn, args || {});
    const missing = !!error && (error.code === "PGRST202" || error.status === 404);
    if (error && !missing) console.error(error);
    return { data, error, missing };
  }

  // Demo: the demo member is an owner unless phragDemoOwner = "0" (set by the tests), and the
  // activity log is a list in this browser.
  const DEMO_REQ = "phragDemoRequests", DEMO_MEM = "phragDemoMembers", DEMO_LOG = "phragDemoAudit";
  const load = (k) => { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch (e) { return []; } };
  const store = (k, v) => localStorage.setItem(k, JSON.stringify(v));
  function demoAccess(fn, a) {
    let req = load(DEMO_REQ), mem = load(DEMO_MEM);
    const ok = (data) => ({ data: data === undefined ? null : data, error: null, missing: false });
    const now = new Date().toISOString();
    const owner = localStorage.getItem("phragDemoOwner") !== "0";
    const refuse = (message) => ({ data: null, error: { message }, missing: false });
    const log = (action, target, details) => {
      const all = load(DEMO_LOG);
      all.push({ id: all.length + 1, at: now, actor_email: "Demo member", action, target, details });
      store(DEMO_LOG, all.slice(-500));
    };
    switch (fn) {
      case "is_owner": return ok(owner);
      case "list_audit_log": {
        const all = load(DEMO_LOG).reverse().filter((r) => a.p_before == null || r.id < a.p_before);
        return ok(all.slice(0, a.p_limit || 100));
      }
      case "my_access_requests": return ok([]); // the demo member already has both roles
      case "list_access_requests": return ok(req);
      case "count_access_requests": return ok(req.length);
      case "list_members": return ok(mem.slice().sort((x, y) => (x.role + x.email).localeCompare(y.role + y.email)));
      case "decide_access_request": {
        const r = req.find((x) => x.user_id === a.p_user && x.role === a.p_role);
        if (!r) return { data: null, error: { message: "That request is gone. Someone may have already handled it." }, missing: false };
        if (a.p_approve && r.role === "editor" && !owner) return refuse("Only an owner can make someone an editor. Ask an owner to approve this one.");
        log(a.p_approve ? "request_approved" : "request_declined", r.email, { role: r.role });
        store(DEMO_REQ, req.filter((x) => x !== r));
        if (a.p_approve && !mem.some((m) => m.email === r.email && m.role === r.role)) {
          mem.push({ email: r.email, role: r.role, note: "Approved on the website (demo)", added_at: now });
          store(DEMO_MEM, mem);
        }
        return ok();
      }
      case "add_member": {
        const email = String(a.p_email || "").trim().toLowerCase();
        if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { data: null, error: { message: "That doesn't look like an email address." }, missing: false };
        if (a.p_role === "editor" && !owner) return refuse("Only an owner can make someone an editor.");
        if (!mem.some((m) => m.email === email && m.role === a.p_role)) log("member_added", email, { role: a.p_role });
        if (!mem.some((m) => m.email === email && m.role === a.p_role)) mem.push({ email, role: a.p_role, note: "Added on the website (demo)", added_at: now });
        store(DEMO_MEM, mem);
        store(DEMO_REQ, req.filter((x) => !(x.email === email && x.role === a.p_role)));
        return ok();
      }
      case "count_moderation": { // same rule as supabase/moderation.sql, on community.js's lists
        const posts = load("phragPosts"), comments = load("phragComments"), flags = load("phragFlags");
        const flagged = (id) => flags.some((f) => f.item_id === id);
        const review = (r) => (r.status === "hidden" && r.auto) || (r.status === "visible" && flagged(r.id));
        return ok(posts.filter((p) => p.status === "visible" && p.approved === false).length
          + posts.filter(review).length + comments.filter(review).length);
      }
      case "remove_member": {
        if (a.p_role === "editor" && !owner) return refuse("Only an owner can take editor access away.");
        const left = mem.filter((m) => !(m.email === String(a.p_email).toLowerCase() && m.role === a.p_role));
        if (left.length < mem.length) log("member_removed", String(a.p_email).toLowerCase(), { role: a.p_role });
        store(DEMO_MEM, left);
        return ok();
      }
      default: return ok();
    }
  }

  // The menu's account button: "Sign in", or "My account" plus, for experts and editors, a number
  // when something waits for them: access requests (editors) and shared photos or comments (Report Phragmites page)
  // to review (supabase/moderation.sql). The number links straight to whatever is waiting.
  async function labelAccount(link, member) {
    if (!link) return;
    const turn = (link.phragLabelTurn = (link.phragLabelTurn || 0) + 1); // only the latest call adds a number
    link.textContent = member ? "My account" : "Sign in";
    link.setAttribute("href", "login.html");
    if (!member || !(member.isEditor || member.isExpert)) return;
    const [req, mod] = await Promise.all([
      member.isEditor ? access("count_access_requests") : { data: 0 },
      access("count_moderation"),
    ]);
    const nReq = Number(req.data) || 0, nMod = Number(mod.data) || 0;
    if (!(nReq + nMod) || turn !== link.phragLabelTurn) return;
    const parts = [];
    if (nReq) parts.push(nReq === 1 ? "1 access request waiting" : `${nReq} access requests waiting`);
    if (nMod) parts.push(nMod === 1 ? "1 shared photo or comment to review" : `${nMod} shared photos or comments to review`);
    const badge = document.createElement("span");
    badge.className = "nav-count";
    badge.textContent = nReq + nMod;
    const hidden = document.createElement("span");
    hidden.className = "visually-hidden";
    hidden.textContent = ` (${parts.join(", ")})`;
    link.append(" ", badge, hidden);
    link.setAttribute("href", nReq ? "login.html#manage-members" : "community.html#moderation");
  }

  window.phrag = { cfg, demo, sb, getMember, savedSignIn, photoUrls, googleEnabled, signInWithGoogle, access, labelAccount };
})();
