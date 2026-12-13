// Checks asking for access, approving it from the website, and "Continue with Google"
// (see docs/evidence/access-requests.md).
// Never talks to a real database: part 1 runs in demo mode; part 2 points config.js at a made-up
// address (fakeproj.invalid) and answers every request to it from this script, with a fake
// signed-in session. *.supabase.co is blocked throughout. Run as in docs/testing.md.
const { chromium } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const OUT = process.env.OUT_DIR || "/tmp";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];

async function demoContext(browser, init) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript(init);
  return ctx;
}

// A fake connected site. `state` holds the answers; `calls` records every function call.
const FAKE = "https://fakeproj.invalid";
async function fakeContext(browser, { session, google, state, calls, width = 1280 }) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript",
    body: `window.PHRAG_CONFIG = { supabaseUrl: "${FAKE}", supabaseKey: "fake-key" };` }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.route(FAKE + "/**", async (r) => {
    const u = new (require("url").URL)(r.request().url());
    const json = (body, status = 200) => r.fulfill({ status, contentType: "application/json", body: JSON.stringify(body) });
    if (u.pathname === "/auth/v1/settings") return json({ external: { google, email: true } });
    if (u.pathname === "/auth/v1/authorize") { calls.push({ fn: "authorize", url: u.href }); return r.abort(); }
    if (u.pathname.startsWith("/rest/v1/rpc/")) {
      const fn = u.pathname.split("/").pop();
      const args = r.request().postDataJSON() || {};
      calls.push({ fn, args });
      if (fn === "is_editor") return json(state.editor);
      if (fn === "is_expert") return json(state.expert);
      if (state.missing) return json({ code: "PGRST202", message: "not found" }, 404);
      if (fn === "my_access_requests") return json(state.mine);
      if (fn === "request_access") { state.mine.push({ role: args.p_role, requested_at: "2026-12-13T10:00:00Z" }); return json(null); }
      if (fn === "cancel_access_request") { state.mine = state.mine.filter((m) => m.role !== args.p_role); return json(null); }
      if (fn === "count_access_requests") return json(state.editor ? state.requests.length : 0);
      if (fn === "list_access_requests") return json(state.requests);
      if (fn === "list_members") return json(state.members);
      if (fn === "decide_access_request") { state.requests = state.requests.filter((q) => q.user_id !== args.p_user); return json(null); }
      return json(null);
    }
    return json({});
  });
  if (session) await ctx.addInitScript((email) => {
    const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, "");
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = b64({ alg: "HS256" }) + "." + b64({ sub: "u-1", email, exp, role: "authenticated" }) + ".sig";
    localStorage.setItem("sb-fakeproj-auth-token", JSON.stringify({
      access_token: token, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: exp,
      user: { id: "u-1", email, aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} },
    }));
  }, session);
  return ctx;
}

(async () => {
  const browser = await chromium.launch({ headless: true });

  // ---- Part 1: demo mode (the demo member is an editor) ----
  {
    const ctx = await demoContext(browser, () => {
      try {
        if (sessionStorage.getItem("seeded")) return;
        sessionStorage.setItem("seeded", "1");
        localStorage.setItem("phragDemoMember", "1");
        localStorage.setItem("phragDemoRequests", JSON.stringify([
          { user_id: "a", email: "dr.lee@usu.edu", role: "expert", note: "Dr. Lee, USU Extension", requested_at: "2026-12-12T15:00:00Z" },
          { user_id: "b", email: "sam@example.org", role: "editor", note: "", requested_at: "2026-12-13T09:00:00Z" },
        ]));
        localStorage.setItem("phragDemoMembers", "[]");
      } catch (e) {}
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push("demo: " + e.message));
    page.on("dialog", (d) => d.accept());
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await page.waitForTimeout(900);
    const acct = page.locator(".site-nav .nav-account");
    ok("Editor's menu button shows the number of people waiting", (await acct.locator(".nav-count").innerText()) === "2"
      && /2 access requests waiting/.test(await acct.innerText()) && (await acct.getAttribute("href")) === "login.html#manage-members",
      await acct.innerText());
    await page.screenshot({ path: `${OUT}/access-badge.png`, clip: { x: 0, y: 0, width: 1280, height: 90 } });
    await acct.click();
    await page.waitForURL(/login\.html#manage-members/);
    await page.waitForTimeout(900);
    ok("Clicking it opens the Members section", await page.locator("#manage-members").isVisible()
      && (await page.locator("#requests-heading").innerText()) === "Waiting for approval (2)");
    ok("Google button stays hidden in demo mode", await page.locator("#google-signin").isHidden());
    ok("Request shows the email, the role and the note", /dr\.lee@usu\.edu wants to be an expert/.test(await page.locator("#request-list li").first().innerText())
      && /Dr\. Lee, USU Extension/.test(await page.locator("#request-list li").first().innerText()));
    await page.screenshot({ path: `${OUT}/access-members.png`, fullPage: true });
    await page.locator("#request-list li").first().getByRole("button", { name: "Approve" }).click();
    await page.waitForTimeout(500);
    ok("Approve moves them to the member list", /Approved: dr\.lee@usu\.edu is now an expert/.test(await page.locator("#members-msg").innerText())
      && /dr\.lee@usu\.edu · Expert/.test(await page.locator("#member-list").innerText()) && (await page.locator("#request-list li").count()) === 1);
    ok("The menu number goes down", (await page.locator(".nav-count").innerText()) === "1");
    await page.locator("#request-list li").first().getByRole("button", { name: "Decline" }).click();
    await page.waitForTimeout(500);
    ok("Decline removes the request without adding them", (await page.locator("#request-list li").count()) === 0
      && !/sam@example\.org/.test(await page.locator("#member-list").innerText()) && await page.locator("#requests-empty").isVisible()
      && (await page.locator(".nav-count").count()) === 0);
    await page.fill("#add-member-form input[name=email]", "  Coach@School.ORG ");
    await page.selectOption("#add-member-form select", "editor");
    await page.click("#add-member-form button");
    await page.waitForTimeout(400);
    ok("Add someone by email (stored lowercase)", /coach@school\.org · Editor/.test(await page.locator("#member-list").innerText()));
    await page.fill("#add-member-form input[name=email]", "nope@nodot");
    await page.click("#add-member-form button");
    await page.waitForTimeout(300);
    ok("A bad email is refused with a message", /doesn't look like an email/.test(await page.locator("#members-msg").innerText()));
    await page.locator("#member-list li", { hasText: "coach@school.org" }).getByRole("button", { name: "Remove" }).click();
    await page.waitForTimeout(400);
    ok("Remove takes them off the list", !/coach@school\.org/.test(await page.locator("#member-list").innerText()));
    ok("The demo member has both roles, so no request form", await page.locator("#request-access").isHidden());
    await page.setViewportSize({ width: 375, height: 800 });
    await page.waitForTimeout(300);
    const wide = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    ok("Members section fits a phone screen", !wide);
    await page.screenshot({ path: `${OUT}/access-members-phone.png`, fullPage: true });
    await ctx.close();
  }

  // ---- Part 2: fake connected site, Google switched on ----
  {
    const calls = [];
    const ctx = await fakeContext(browser, { google: true, state: { editor: false, expert: false, mine: [], requests: [], members: [] }, calls });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push("google: " + e.message));
    await page.goto(URL + "/login.html", { waitUntil: "load" });
    await page.waitForTimeout(1000);
    ok("Google switched on: login page shows Continue with Google", await page.locator("#google-btn").isVisible());
    await page.screenshot({ path: `${OUT}/access-google-login.png`, clip: { x: 0, y: 0, width: 1280, height: 620 } });
    await page.click("#google-btn");
    await page.waitForTimeout(800);
    const auth = calls.find((c) => c.fn === "authorize");
    ok("It goes to Google sign-in and comes back to this page", !!auth && /provider=google/.test(auth.url)
      && decodeURIComponent(auth.url).includes("redirect_to=" + URL + "/login.html"), auth && auth.url);
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await page.waitForTimeout(800);
    await page.click(".site-nav .nav-account");
    await page.waitForTimeout(300);
    ok("Header sign-in bar also shows Continue with Google", await page.locator("#signin-bar .google-btn").isVisible()
      && await page.locator("#signin-bar .signin-or").isVisible());
    await page.screenshot({ path: `${OUT}/access-google-bar.png`, clip: { x: 0, y: 0, width: 1280, height: 140 } });
    await ctx.close();
  }
  {
    const ctx = await fakeContext(browser, { google: false, state: { editor: false, expert: false, mine: [], requests: [], members: [] }, calls: [] });
    const page = await ctx.newPage();
    await page.goto(URL + "/login.html", { waitUntil: "load" });
    await page.waitForTimeout(1000);
    ok("Google switched off: no Google button", await page.locator("#google-signin").isHidden());
    await ctx.close();
  }

  // ---- Part 3: fake connected site, signed in with no role ----
  {
    const calls = [];
    const state = { editor: false, expert: false, mine: [], requests: [], members: [] };
    const ctx = await fakeContext(browser, { session: "newexpert@usu.edu", google: true, state, calls });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push("request: " + e.message));
    await page.goto(URL + "/login.html", { waitUntil: "load" });
    await page.waitForTimeout(1200);
    ok("Signed in with no role: status is Community member and the request form shows",
      (await page.locator("#status").innerText()) === "Community member" && await page.locator("#request-form").isVisible(),
      await page.locator("#status").innerText());
    ok("Members section is hidden for non-editors", await page.locator("#manage-members").isHidden());
    await page.click("#request-form button[type=submit]");
    ok("Sending with no role picked asks to pick one", /Pick one/.test(await page.locator("#request-msg").innerText()));
    await page.check("#request-form input[value=expert]");
    await page.fill("#request-form textarea", "Dr. New, USU Extension");
    await page.screenshot({ path: `${OUT}/access-request-form.png`, fullPage: true });
    await page.click("#request-form button[type=submit]");
    await page.waitForTimeout(800);
    const sent = calls.find((c) => c.fn === "request_access");
    ok("The request is sent with the role and note (no email typed: the database uses the signed-in one)",
      !!sent && sent.args.p_role === "expert" && sent.args.p_note === "Dr. New, USU Extension" && !("p_email" in sent.args), JSON.stringify(sent));
    ok("Page says it's waiting and offers only the other role", /Waiting for approval: Expert/.test(await page.locator("#my-requests").innerText())
      && await page.locator("#request-form input[value=expert]").isHidden() && await page.locator("#request-form input[value=editor]").isVisible());
    await page.screenshot({ path: `${OUT}/access-request-sent.png`, fullPage: true });
    await page.getByRole("button", { name: "Cancel request" }).click();
    await page.waitForTimeout(800);
    ok("Cancel request withdraws it", (await page.locator("#my-requests li").count()) === 0 && await page.locator("#request-form input[value=expert]").isVisible());
    await ctx.close();
  }

  // ---- Part 4: the SQL file hasn't been run yet ----
  {
    const ctx = await fakeContext(browser, { session: "someone@x.org", google: false, state: { editor: true, expert: false, missing: true, mine: [], requests: [], members: [] }, calls: [] });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push("missing: " + e.message));
    await page.goto(URL + "/login.html", { waitUntil: "load" });
    await page.waitForTimeout(1200);
    ok("Without access-requests.sql: both sections stay hidden, no number on the menu",
      await page.locator("#request-access").isHidden() && await page.locator("#manage-members").isHidden()
      && (await page.locator(".nav-count").count()) === 0 && (await page.locator("#status").innerText()) === "Editor");
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors.join(" || "));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
  process.exit(failed ? 1 : 0);
})();
