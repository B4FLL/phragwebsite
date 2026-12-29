// The small account button at the end of the menu, and the sign-in panel it opens.
// In the HTML it's a plain "Sign in" link to the Members page, so it works even without this
// script. For signed-out visitors, clicking it opens a one-line email form under the header
// instead; entering an email sends the same sign-in link as the Members page (Supabase creates
// the account the first time, so there is no separate sign-up). Once Google sign-in is switched
// on in Supabase, a "Continue with Google" button appears there too. For signed-in visitors it reads
// "My account" and goes to the Members page. Needs auth.js loaded first.
(function () {
  const { demo, sb, getMember, savedSignIn, labelAccount, googleEnabled, signInWithGoogle } = window.phrag;
  const header = document.querySelector(".site-header");
  const account = header && header.querySelector(".nav-account");
  if (!account) return;

  const RESEND_SECONDS = 60;
  // Google's "G", as Google asks sign-in buttons to show it.
  const GOOGLE_ICON = '<svg aria-hidden="true" viewBox="0 0 48 48" width="16" height="16"><path fill="#EA4335" d="M24 9.5c3.5 0 6.6 1.2 9.1 3.6l6.8-6.8C35.8 2.4 30.3 0 24 0 14.6 0 6.6 5.4 2.7 13.2l7.9 6.2C12.5 13.6 17.8 9.5 24 9.5z"/><path fill="#4285F4" d="M46.1 24.6c0-1.6-.1-3.1-.4-4.6H24v9h12.4c-.5 2.9-2.2 5.3-4.6 6.9l7.4 5.8c4.3-4 6.9-9.9 6.9-17.1z"/><path fill="#FBBC05" d="M10.6 28.6c-.5-1.4-.8-3-.8-4.6s.3-3.2.8-4.6l-7.9-6.2C1 16.6 0 20.2 0 24s1 7.4 2.7 10.8l7.9-6.2z"/><path fill="#34A853" d="M24 48c6.5 0 11.9-2.1 15.9-5.8l-7.4-5.8c-2.1 1.4-4.8 2.3-8.5 2.3-6.2 0-11.5-4.2-13.4-9.9l-7.9 6.2C6.6 42.6 14.6 48 24 48z"/></svg>';
  const bar = document.createElement("div");
  bar.id = "signin-bar";
  bar.className = "signin-bar";
  bar.hidden = true;
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Sign in");

  const form = document.createElement("form");
  const label = document.createElement("label");
  label.textContent = "Email";
  const input = document.createElement("input");
  input.type = "email"; input.name = "email"; input.placeholder = "you@example.org";
  input.autocomplete = "email"; input.required = true;
  label.appendChild(input);
  const send = document.createElement("button");
  send.type = "submit"; send.textContent = demo ? "Sign in as demo member" : "Email me a link";
  if (demo) input.required = false;
  form.append(label, send);

  // Team members and experts sign in on the Members page, which brings them back there to
  // check their role and (for experts) open the review dashboard.
  const team = document.createElement("a");
  team.href = "login.html"; team.className = "signin-team"; team.textContent = "Team or expert sign-in";
  const msg = document.createElement("span");
  msg.className = "signin-msg"; msg.setAttribute("role", "status");
  const close = document.createElement("button");
  close.type = "button"; close.className = "signin-close"; close.textContent = "×";
  close.setAttribute("aria-label", "Close sign-in");
  // "Continue with Google", shown only once Google sign-in is switched on in Supabase.
  const google = document.createElement("button");
  google.type = "button"; google.className = "google-btn"; google.hidden = true;
  google.innerHTML = GOOGLE_ICON;
  google.append(Object.assign(document.createElement("span"), { textContent: "Continue with Google" }));
  const or = document.createElement("span");
  or.className = "signin-or"; or.textContent = "or"; or.hidden = true;
  googleEnabled().then((on) => { google.hidden = or.hidden = !on; syncHeight(); });
  google.addEventListener("click", async () => {
    google.disabled = true;
    const problem = await signInWithGoogle();
    if (problem) { msg.textContent = problem; google.disabled = false; }
  });
  bar.append(google, or, form, team, msg, close);
  header.appendChild(bar);

  // The map fills the screen below the header, so tell it how tall this panel is.
  const syncHeight = () => document.documentElement.style.setProperty("--bar-h", bar.hidden ? "0px" : bar.offsetHeight + "px");
  new ResizeObserver(syncHeight).observe(bar);

  let signedIn = null; // null until we know; until then the link behaves like a normal link
  function setOpen(open) {
    bar.hidden = !open;
    if (signedIn === false) account.setAttribute("aria-expanded", String(open));
    syncHeight();
  }

  account.addEventListener("click", (e) => {
    // Signed in, or opening in a new tab: let the link go to the Members page.
    if (signedIn !== false || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    setOpen(bar.hidden);
    if (!bar.hidden) input.focus();
  });
  close.addEventListener("click", () => { setOpen(false); account.focus(); });
  bar.addEventListener("keydown", (e) => { if (e.key === "Escape") { setOpen(false); account.focus(); } });

  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    if (send.disabled) return;
    if (demo) { localStorage.setItem("phragDemoMember", "1"); location.reload(); return; }
    send.disabled = true;
    const { error } = await sb.auth.signInWithOtp({
      email: input.value.trim(),
      options: { emailRedirectTo: location.origin + location.pathname },
    });
    if (error) {
      msg.textContent = "Couldn't send the link. Wait a minute and try again.";
      setTimeout(() => (send.disabled = false), 5000);
      return;
    }
    let left = RESEND_SECONDS;
    const tick = () => {
      msg.textContent = `Link sent. Check your email (look in spam too). Resend in ${left}s.`;
      if (left-- <= 0) { msg.textContent = "Didn't get it? You can send another now."; send.disabled = false; }
      else setTimeout(tick, 1000);
    };
    tick();
  });

  // Other "Sign in" links marked data-signin (e.g. "Sign in to comment" on Report Phragmites) open
  // this same panel, since the Members page is worded for the team. Without this script, or
  // when signed in, they stay plain links to the Members page.
  document.addEventListener("click", (e) => {
    const link = e.target.closest && e.target.closest("a[data-signin]");
    if (!link || signedIn !== false || e.ctrlKey || e.metaKey || e.shiftKey) return;
    e.preventDefault();
    setOpen(true);
    header.scrollIntoView({ block: "nearest" });
    input.focus();
  });

  // Label the button to match who is here, and close the panel right after a sign-in.
  // The role check (getMember) asks the database and can take seconds, so the button first
  // follows the saved sign-in, then gets its final label (and an editor's number) after.
  function show(on, member) {
    signedIn = on;
    if (member !== undefined) labelAccount(account, member);
    else account.textContent = on ? "My account" : "Sign in";
    if (signedIn) {
      account.removeAttribute("aria-expanded");
      account.removeAttribute("aria-controls");
      setOpen(false);
    } else {
      account.setAttribute("aria-controls", bar.id);
      account.setAttribute("aria-expanded", String(!bar.hidden));
    }
  }
  async function refresh() {
    if (sb) {
      try {
        const { data } = await sb.auth.getSession(); // no database call; also picks up a sign-in just finished
        if (data.session && !signedIn) show(true);
      } catch (e) { /* the full check below decides */ }
    }
    let member = null;
    try { member = await getMember(); } catch (e) { /* treat as signed out */ }
    show(!!member, member);
  }
  if (savedSignIn()) show(true);
  if (sb) sb.auth.onAuthStateChange((event) => {
    if (event === "SIGNED_IN" || event === "SIGNED_OUT") setTimeout(refresh, 0);
  });
  refresh();
})();
