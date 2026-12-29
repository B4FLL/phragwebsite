const { demo, sb, getMember, access, labelAccount, googleEnabled, signInWithGoogle } = window.phrag;
const $ = (id) => document.getElementById(id);
const RESEND_SECONDS = 60;

// Until the role check answers (it can take seconds), label the menu button from the saved sign-in.
if (window.phrag.savedSignIn()) document.querySelector(".nav-account").textContent = "My account";

async function render() {
  $("demo-note").hidden = !demo;
  $("demo-btn").hidden = !demo;
  const member = await getMember();
  // The menu's account button. This page keeps it current itself, since it signs people in and out.
  labelAccount(document.querySelector(".nav-account"), member);
  // The page itself uses the same name as the button that leads here.
  document.querySelector("main h1").textContent = member ? "My account" : "Sign in";
  document.title = (member ? "My Account" : "Sign In") + " · Phragmites Project";
  // Let the page editor (cms.js) show or hide its bar to match, without a reload.
  window.dispatchEvent(new Event("phrag:member-changed"));
  $("signed-out").hidden = !!member;
  $("signed-in").hidden = !member;
  if (!member) return;
  $("who").textContent = member.email;
  // Access comes only from this email's row(s) in the member list, never from a button.
  const hints = [];
  if (member.isEditor) hints.push("Open any page and use the bar at the bottom to edit it.");
  if (member.isExpert) hints.push("Open the map to verify or reject reports.");
  $("status").textContent = member.roleError ? "Couldn't check"
    : member.isEditor && member.isExpert ? "Editor and expert"
    : member.isEditor ? "Editor"
    : member.isExpert ? "Expert"
    : "Community member";
  $("status-hint").textContent = hints.join(" ");
  $("dashboard-link").hidden = !member.isExpert;
  $("role-error").hidden = !member.roleError;
  $("no-role").hidden = member.isEditor || member.isExpert || member.roleError;
  if (!member.roleError) {
    showRequests(member);
    if (member.isEditor) { showMembers(); showActivity(); } else $("manage-members").hidden = $("activity-log").hidden = true;
    showModNote(member);
  }
}

// Experts and editors: say when shared photos or comments (Report Phragmites page) wait for a moderator
// (supabase/moderation.sql; stays hidden until that file is run).
async function showModNote(member) {
  const note = $("mod-note");
  if (!(member.isEditor || member.isExpert)) { note.hidden = true; return; }
  const { data } = await access("count_moderation");
  const n = Number(data) || 0;
  note.hidden = !n;
  if (!n) return;
  const link = document.createElement("a");
  link.href = "community.html#moderation";
  link.textContent = "Review them";
  note.replaceChildren(`${n} shared ${n === 1 ? "photo or comment needs" : "photos or comments need"} a moderator. `, link);
}

// ---- Asking for a role ----
// Signed-in people without a role pick one and say who they are. The request waits for an
// editor (see showMembers). Needs supabase/access-requests.sql; until it's run this stays hidden.
const ROLE_NAME = { editor: "Editor", expert: "Expert" };
const day = (iso) => new Date(iso).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" });

async function showRequests(member) {
  const box = $("request-access");
  const lacking = ["editor", "expert"].filter((r) => !(r === "editor" ? member.isEditor : member.isExpert));
  if (!lacking.length) { box.hidden = true; return; }
  const { data, missing, error } = await access("my_access_requests");
  if (missing || error) {
    box.hidden = true;
    if (missing) $("no-role").textContent = "You can share photos and comment on Report Phragmites. If you expected team or expert access, ask an admin to add this email address to the member list, then reload.";
    return;
  }
  const waiting = (data || []).filter((r) => lacking.includes(r.role));
  const list = $("my-requests");
  list.replaceChildren(...waiting.map((r) => {
    const li = document.createElement("li");
    const cancel = document.createElement("button");
    cancel.type = "button"; cancel.className = "link-btn"; cancel.textContent = "Cancel request";
    cancel.addEventListener("click", async () => {
      cancel.disabled = true;
      const res = await access("cancel_access_request", { p_role: r.role });
      $("request-msg").textContent = res.error ? "Couldn't cancel it. Try again." : "Request cancelled.";
      showRequests(member);
    });
    li.append(`Waiting for approval: ${ROLE_NAME[r.role]} (asked ${day(r.requested_at)}). `, cancel);
    return li;
  }));
  // Offer only roles this person doesn't have and hasn't already asked for.
  const open = lacking.filter((r) => !waiting.some((w) => w.role === r));
  const form = $("request-form");
  form.querySelectorAll("input[name=role]").forEach((input) => {
    input.closest("label").hidden = !open.includes(input.value);
    if (!open.includes(input.value)) input.checked = false;
  });
  form.hidden = !open.length;
  box.hidden = false;
}

$("request-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  const role = (form.querySelector("input[name=role]:checked") || {}).value;
  const msg = $("request-msg");
  if (!role) { msg.textContent = "Pick one: team or expert."; return; }
  const button = form.querySelector("[type=submit]");
  button.disabled = true;
  const { error } = await access("request_access", { p_role: role, p_note: form.note.value.trim() });
  button.disabled = false;
  if (error) { msg.textContent = "Couldn't send the request. Try again in a minute."; return; }
  form.reset();
  msg.textContent = "Request sent. A team member will approve it; then reload this page to get your tools.";
  showRequests(await getMember());
});

// ---- Editors: approve requests and manage the member list ----
let membersBusy = false;
async function showMembers() {
  const box = $("manage-members");
  const [reqs, mems, own] = await Promise.all([access("list_access_requests"), access("list_members"), access("is_owner")]);
  if (reqs.missing || mems.missing) { box.hidden = true; return; }
  // Owners (supabase/members.sql) are the only ones who can add, approve or remove editors, so
  // one editor's account can't lock the others out. Before that SQL is run, there are no owners.
  const iOwn = own.missing || own.data === true;
  $("owner-note").hidden = iOwn;
  const editorOpt = $("add-member-form").querySelector('option[value="editor"]');
  editorOpt.disabled = !iOwn;
  if (!iOwn && $("add-member-form").role.value === "editor") $("add-member-form").role.value = "expert";
  box.hidden = false;
  const msg = $("members-msg");
  if (reqs.error || mems.error) { msg.textContent = "Couldn't load the member list. Reload to try again."; return; }

  const requests = reqs.data || [];
  $("requests-heading").textContent = requests.length ? `Waiting for approval (${requests.length})` : "Waiting for approval";
  $("requests-empty").hidden = requests.length > 0;
  $("request-list").replaceChildren(...requests.map((r) => {
    const li = document.createElement("li");
    const who = document.createElement("div");
    const email = document.createElement("strong");
    email.textContent = r.email;
    who.append(email, ` wants to be ${r.role === "editor" ? "an editor" : "an expert"} · ${day(r.requested_at)}`);
    if (r.note) {
      const note = document.createElement("div");
      note.className = "member-note";
      note.textContent = `“${r.note}”`;
      who.append(note);
    }
    const yes = actionButton("Approve", "button", async () => {
      const res = await access("decide_access_request", { p_user: r.user_id, p_role: r.role, p_approve: true });
      return res.error ? res.error.message || "Couldn't approve it." : `Approved: ${r.email} is now ${r.role === "editor" ? "an editor" : "an expert"}. They get it on their next page load.`;
    });
    const no = actionButton("Decline", "link-btn", async () => {
      if (!confirm(`Decline ${r.email}'s request? They can ask again.`)) return null;
      const res = await access("decide_access_request", { p_user: r.user_id, p_role: r.role, p_approve: false });
      return res.error ? res.error.message || "Couldn't decline it." : `Declined ${r.email}'s request.`;
    });
    if (r.role === "editor" && !iOwn) { yes.disabled = true; yes.title = "Only an owner can approve a new editor."; }
    const actions = document.createElement("div");
    actions.className = "member-actions";
    actions.append(yes, no);
    li.append(who, actions);
    return li;
  }));

  const me = ((await getMember()) || {}).email;
  const members = mems.data || [];
  $("member-list").replaceChildren(...(members.length ? members.map((m) => {
    const li = document.createElement("li");
    const who = document.createElement("div");
    const email = document.createElement("strong");
    email.textContent = m.email;
    who.append(email, ` · ${ROLE_NAME[m.role]}`);
    if (m.is_owner) who.append(Object.assign(document.createElement("span"), { className: "owner-badge", textContent: "Owner" }));
    const self = m.role === "editor" && me && m.email === me.toLowerCase();
    const remove = actionButton("Remove", "link-btn", async () => {
      if (!confirm(`Remove ${m.email} as ${m.role === "editor" ? "an editor" : "an expert"}? They lose it on their next page load.`)) return null;
      const res = await access("remove_member", { p_email: m.email, p_role: m.role });
      return res.error ? res.error.message || "Couldn't remove them." : `Removed ${m.email} as ${m.role === "editor" ? "an editor" : "an expert"}.`;
    });
    if (self) { remove.disabled = true; remove.title = "You can't remove your own editor access. Ask another editor."; }
    else if (m.is_owner) { remove.disabled = true; remove.title = "Owners can only be changed in the Supabase dashboard."; }
    else if (m.role === "editor" && !iOwn) { remove.disabled = true; remove.title = "Only an owner can remove an editor."; }
    li.append(who, remove);
    return li;
  }) : [Object.assign(document.createElement("li"), { className: "small", textContent: "No one yet." })]));
  if (location.hash === "#manage-members" && !showMembers.scrolled) {
    showMembers.scrolled = true;
    box.scrollIntoView({ block: "start" });
  }
}

// ---- Editors: the activity log (supabase/members.sql list_audit_log), newest first ----
const AUDIT_SAYS = {
  member_added: (t, d) => `added ${t} as ${auditRole(d)}`,
  member_removed: (t, d) => `removed ${t} as ${auditRole(d)}`,
  request_approved: (t, d) => `approved ${t}'s request to be ${auditRole(d)}`,
  request_declined: (t, d) => `declined ${t}'s request to be ${auditRole(d)}`,
  report_verified: () => "verified a map report",
  report_rejected: () => "rejected a map report",
  report_unverified: () => "returned a map report to review",
  report_deleted: () => "deleted a rejected map report for good",
  post_approved: () => "approved a shared photo",
  hidden: (t, d) => `hid ${auditItem(t)} by ${(d && d.author) || "someone"}`,
  restored: (t, d) => `put back ${auditItem(t)} by ${(d && d.author) || "someone"}`,
  kept_hidden: (t, d) => `kept ${auditItem(t)} by ${(d && d.author) || "someone"} hidden`,
  auto_hidden: (t) => `hid ${auditItem(t)} automatically after it was reported several times`,
  reports_dismissed: (t) => `dismissed reports on ${auditItem(t)}`,
  blocked: (t, d) => `blocked ${t}${d && d.reason ? ` (“${d.reason}”)` : ""}`,
  unblocked: (t) => `unblocked ${t}`,
  emails_viewed: (t, d) => `looked at the emails of ${(d && d.count) || "some"} ${t === "comment" ? "commenter" : "poster"}${d && d.count === 1 ? "" : "s"}`,
  herd_removed: (t) => `removed the cow herd “${t}”`,
  site_event_deleted: (t) => `deleted a treatment record at ${t}`,
  treatment_outcome_changed: (t, d) => `changed someone else's treatment result${d ? ` from ${d.from || "none"} to ${d.to || "none"}` : ""}`,
};
const auditRole = (d) => (d && d.role === "editor" ? "an editor" : "an expert");
const auditItem = (t) => (/^comments?:/.test(t || "") ? "a comment" : "a photo");

let activityBefore = null;
async function showActivity(more) {
  const box = $("activity-log"), list = $("activity-list"), btn = $("activity-more");
  const res = await access("list_audit_log", { p_before: more ? activityBefore : null, p_limit: 50 });
  if (res.missing) { box.hidden = true; return; }
  box.hidden = false;
  if (!more) list.replaceChildren();
  if (res.error) { list.append(Object.assign(document.createElement("li"), { className: "small", textContent: "Couldn't load the activity log." })); return; }
  const rows = res.data || [];
  for (const r of rows) {
    const li = document.createElement("li");
    const when = document.createElement("time");
    when.dateTime = r.at;
    when.textContent = new Date(r.at).toLocaleString();
    const who = document.createElement("strong");
    who.textContent = r.actor_email || "The website";
    const say = AUDIT_SAYS[r.action];
    li.append(when, who, " " + (say ? say(r.target || "", r.details) : `${r.action} ${r.target || ""}`));
    list.append(li);
  }
  if (!more && !rows.length) list.append(Object.assign(document.createElement("li"), { className: "small", textContent: "Nothing yet." }));
  if (rows.length) activityBefore = rows[rows.length - 1].id;
  btn.hidden = rows.length < 50;
}
$("activity-more").addEventListener("click", () => showActivity(true));

// A button that runs one change, shows its message, then redraws the lists and the menu's number.
function actionButton(text, className, run) {
  const b = document.createElement("button");
  b.type = "button"; b.className = className; b.textContent = text;
  b.addEventListener("click", async () => {
    if (membersBusy) return;
    membersBusy = true; b.disabled = true;
    try {
      const said = await run();
      if (said) $("members-msg").textContent = said;
    } finally {
      membersBusy = false; b.disabled = false;
    }
    await showMembers();
    showActivity();
    labelAccount(document.querySelector(".nav-account"), await getMember());
  });
  return b;
}

$("add-member-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.target;
  if (membersBusy) return;
  membersBusy = true;
  const email = form.email.value.trim().toLowerCase(), role = form.role.value;
  const res = await access("add_member", { p_email: email, p_role: role });
  membersBusy = false;
  $("members-msg").textContent = res.error ? res.error.message || "Couldn't add them."
    : `Added ${email} as ${role === "editor" ? "an editor" : "an expert"}. They get it when they sign in with that email.`;
  if (!res.error) form.reset();
  await showMembers();
  showActivity();
  labelAccount(document.querySelector(".nav-account"), await getMember());
});

// The sign-in email links back to whatever address this page is on. From a local preview
// (localhost) that link only works on this computer while the preview server is running,
// so say so instead of letting members hit a dead page.
if (!demo && ["localhost", "127.0.0.1"].includes(location.hostname)) {
  const note = document.createElement("p");
  note.className = "notice";
  note.textContent = "You're on a local preview. The sign-in link will open localhost, which only works on this computer. To sign in as a real member, use the live website address.";
  $("login-form").before(note);
}

$("login-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  const msg = $("login-msg");
  if (demo) { msg.textContent = "Demo mode has no email. Use the demo button instead."; return; }
  const email = e.target.email.value.trim();
  // Supabase's free email sender allows only a few emails per hour, so block repeat taps.
  const button = e.target.querySelector("[type=submit]");
  if (button.disabled) return;
  button.disabled = true;
  const { error } = await sb.auth.signInWithOtp({
    email,
    options: { emailRedirectTo: location.origin + location.pathname },
  });
  if (error) {
    msg.textContent = "Couldn't send the link. Wait a minute and try again.";
    setTimeout(() => (button.disabled = false), 5000);
    return;
  }
  let left = RESEND_SECONDS;
  const tick = () => {
    msg.textContent = `Link sent. Check your email (look in spam too). You can send another in ${left} seconds.`;
    if (left-- <= 0) {
      msg.textContent = "Check your email for the sign-in link (look in spam too). Didn't get it? You can send another now.";
      button.disabled = false;
    } else setTimeout(tick, 1000);
  };
  tick();
});

// "Continue with Google" appears once Google sign-in is switched on in Supabase (see README).
googleEnabled().then((on) => { $("google-signin").hidden = !on; });
$("google-btn").addEventListener("click", async () => {
  $("google-btn").disabled = true;
  const problem = await signInWithGoogle();
  if (problem) { $("login-msg").textContent = problem; $("google-btn").disabled = false; }
});

$("demo-btn").addEventListener("click", () => {
  localStorage.setItem("phragDemoMember", "1");
  render();
});

$("logout-btn").addEventListener("click", async () => {
  $("login-msg").textContent = "";
  if (demo) localStorage.removeItem("phragDemoMember");
  else await sb.auth.signOut();
  render();
});

// Only react to real sign-in/sign-out. The callback must not wait on other Supabase calls
// (Supabase's docs warn that can freeze its auth lock), so it just schedules a redraw.
if (sb) sb.auth.onAuthStateChange((event) => {
  if (event === "SIGNED_IN" || event === "SIGNED_OUT") setTimeout(render, 0);
});
render();
