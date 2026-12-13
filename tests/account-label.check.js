// Checks that the menu's account button says "My account" right away for a signed-in person, even
// while the database is slow to answer the role check (see docs/evidence/account-label.md).
// Never talks to a real database: config.js points at a made-up address (fakeproj.invalid) that this
// script answers, with role checks delayed by 3 seconds. *.supabase.co is blocked. Run as in docs/testing.md.
const { chromium } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const FAKE = "https://fakeproj.invalid";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString("base64url");
const user = { id: "u-1", email: "me@x.org", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} };

async function context(browser, { session, expired, editor = false }) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: `window.PHRAG_CONFIG = { supabaseUrl: "${FAKE}", supabaseKey: "k" };` }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.route(FAKE + "/**", (r) => {
    const path = new (require("url").URL)(r.request().url()).pathname;
    const json = (b, s = 200) => r.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(b) });
    if (path === "/auth/v1/token") return json({ error: "invalid_grant", error_description: "Refresh Token Not Found" }, 400);
    if (path === "/auth/v1/user") return json(user);
    if (path === "/auth/v1/settings") return json({ external: { google: false } });
    if (path === "/rest/v1/rpc/is_editor") return setTimeout(() => json(editor), 3000);
    if (path === "/rest/v1/rpc/is_expert") return setTimeout(() => json(false), 3000);
    if (path === "/rest/v1/rpc/count_access_requests") return json(2);
    if (path.startsWith("/rest/v1/rpc/")) return json(null);
    return json([]);
  });
  if (session) {
    const exp = Math.floor(Date.now() / 1000) + (expired ? -3600 : 3600);
    const token = b64({ alg: "HS256" }) + "." + b64({ sub: "u-1", email: user.email, exp }) + ".sig";
    await ctx.addInitScript((s) => localStorage.setItem("sb-fakeproj-auth-token", s), JSON.stringify({
      access_token: token, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: exp, user }));
  }
  return ctx;
}

async function labelAt(page, path, ms) {
  await page.goto(URL + path, { waitUntil: "domcontentloaded" });
  await page.waitForTimeout(ms);
  return (await page.locator(".nav-account").first().innerText()).replace(/\s+/g, " ").trim();
}

(async () => {
  const browser = await chromium.launch({ headless: true });

  {
    const ctx = await context(browser, { session: true });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    for (const path of ["/map.html", "/index.html", "/community.html", "/login.html"]) {
      ok(`${path}: "My account" within half a second, while the role check is still waiting`, (await labelAt(page, path, 500)) === "My account");
    }
    await page.goto(URL + "/map.html", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(500);
    await page.click(".site-nav .nav-account");
    await page.waitForURL(/login\.html/, { timeout: 3000 }).catch(() => {});
    ok("Clicking it goes to My account (doesn't open the sign-in panel)", /login\.html/.test(page.url()));
    await ctx.close();
  }
  {
    const ctx = await context(browser, { session: true, editor: true });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    const early = await labelAt(page, "/map.html", 500);
    await page.waitForTimeout(3500);
    const late = (await page.locator(".nav-account").innerText()).replace(/\s+/g, " ").trim();
    ok("Editor: the waiting-requests number is added once the role check answers", early === "My account" && /^My account 2/.test(late), `${early} → ${late}`);
    await ctx.close();
  }
  {
    const ctx = await context(browser, {});
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    ok("Signed out: \"Sign in\"", (await labelAt(page, "/map.html", 1000)) === "Sign in");
    await page.click(".site-nav .nav-account");
    ok("Signed out: clicking opens the sign-in panel", await page.locator("#signin-bar").isVisible());
    await ctx.close();
  }
  {
    const ctx = await context(browser, { session: true, expired: true });
    const page = await ctx.newPage();
    const label = await labelAt(page, "/map.html", 2500);
    ok("An expired saved sign-in that can't be renewed ends up as \"Sign in\"", label === "Sign in", label);
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors.join(" || "));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
  process.exit(failed ? 1 : 0);
})();
