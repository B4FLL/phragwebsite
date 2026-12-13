// Checks the website side of the insider-abuse safeguards (see docs/evidence/insider-abuse.md):
// owners on My account (only they can add, approve or remove editors), the activity log, social
// links that must go to their own network, photos only from the site's own bucket, report
// deletes and report dismissals through the new database functions (with the old way kept for
// a database that hasn't run the new SQL), "who saved it" in Previous versions, the map search
// popup showing text only, and the integrity hash on supabase-js.
// Never talks to a real database: part 1 runs in demo mode; part 2 points config.js at a made-up
// address (fakeproj.invalid) and answers every request from this script. *.supabase.co is blocked.
// Run as in docs/testing.md.
const { chromium } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const OUT = process.env.OUT_DIR || "/tmp";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];

async function demoContext(browser, seed = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript((seed) => {
    try {
      if (sessionStorage.getItem("seeded")) return;
      sessionStorage.setItem("seeded", "1");
      localStorage.setItem("phragDemoMember", "1");
      for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, typeof v === "string" ? v : JSON.stringify(v));
    } catch (e) {}
  }, seed);
  return ctx;
}

// A fake connected site. `rpc(fn, args)` answers database functions (return undefined for null);
// `rest(path, method)` answers table reads and writes. Every request is recorded in `calls`.
const FAKE = "https://fakeproj.invalid";
async function fakeContext(browser, { rpc = () => undefined, rest = () => [] } = {}) {
  const calls = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript",
    body: `window.PHRAG_CONFIG = { supabaseUrl: "${FAKE}", supabaseKey: "fake-key" };` }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.route(FAKE + "/**", async (r) => {
    const u = new (require("url").URL)(r.request().url());
    const method = r.request().method();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (method === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
    const json = (body, status = 200) => r.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
    calls.push({ method, path: u.pathname, search: u.search, body: r.request().postDataJSON ? (() => { try { return r.request().postDataJSON(); } catch (e) { return null; } })() : null });
    if (u.pathname === "/auth/v1/settings") return json({ external: { email: true } });
    if (u.pathname.startsWith("/rest/v1/rpc/")) {
      const fn = u.pathname.split("/").pop();
      const out = rpc(fn, calls[calls.length - 1].body || {});
      if (out && out.status) return json(out.body, out.status);
      return json(out === undefined ? null : out);
    }
    if (u.pathname.startsWith("/rest/v1/")) {
      const out = rest(u.pathname.slice(9), method, u);
      if (out && out.status) return json(out.body, out.status);
      return json(out || []);
    }
    if (u.pathname.startsWith("/storage/v1/")) return json([]);
    return r.fulfill({ status: 200, headers: cors, contentType: "image/jpeg", body: "" });
  });
  await ctx.addInitScript(() => {
    const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, "");
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = b64({ alg: "HS256" }) + "." + b64({ sub: "u-1", email: "me@example.org", exp, role: "authenticated" }) + ".sig";
    localStorage.setItem("sb-fakeproj-auth-token", JSON.stringify({
      access_token: token, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: exp,
      user: { id: "u-1", email: "me@example.org", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} },
    }));
  });
  return { ctx, calls };
}
const MISSING = { status: 404, body: { code: "PGRST202", message: "Could not find the function in the schema cache" } };
const watch = (page) => { page.on("pageerror", (e) => errors.push(e.message)); return page; };

(async () => {
  const browser = await chromium.launch({ headless: true });

  // ---------- Part 1: demo mode ----------
  {
    const ctx = await demoContext(browser);
    const page = watch(await ctx.newPage());
    await page.goto(URL + "/login.html");
    await page.waitForSelector("#activity-log:not([hidden])");
    ok("Demo owner: the activity log shows and starts empty", (await page.textContent("#activity-list")).includes("Nothing yet."));
    ok("...the owner note is hidden and Editor can be picked", await page.locator("#owner-note").isHidden()
      && !(await page.locator('#add-member-form option[value="editor"]').isDisabled()));
    await page.fill("#add-member-form [name=email]", "helper@example.org");
    await page.selectOption("#add-member-form [name=role]", "expert");
    await page.click("#add-member-form button[type=submit]");
    await page.waitForFunction(() => document.getElementById("activity-list").textContent.includes("helper@example.org"));
    ok("Adding someone is written to the activity log", /Demo member\s*added helper@example\.org as an expert/.test(await page.textContent("#activity-list")),
      await page.textContent("#activity-list"));
    await page.screenshot({ path: OUT + "/insider-activity-log.png", fullPage: true });
    await ctx.close();
  }
  {
    const ctx = await demoContext(browser, {
      phragDemoOwner: "0",
      phragDemoMembers: [
        { email: "ed@example.org", role: "editor", note: "", added_at: "2026-11-01T00:00:00Z" },
        { email: "ex@example.org", role: "expert", note: "", added_at: "2026-11-01T00:00:00Z" },
      ],
      phragDemoRequests: [{ user_id: "u-9", email: "wants@example.org", role: "editor", note: "", requested_at: "2026-11-02T00:00:00Z" }],
    });
    const page = watch(await ctx.newPage());
    page.on("dialog", (d) => d.accept());
    await page.goto(URL + "/login.html");
    await page.waitForSelector("#member-list li strong");
    ok("Demo non-owner editor: Editor can't be picked when adding someone", await page.locator('#add-member-form option[value="editor"]').isDisabled());
    ok("...the owner note explains why", await page.locator("#owner-note").isVisible());
    const removeFor = (email) => page.locator("#member-list li", { hasText: email }).locator("button", { hasText: "Remove" });
    ok("...Remove is off for an editor, with the reason", await removeFor("ed@example.org").isDisabled()
      && (await removeFor("ed@example.org").getAttribute("title")) === "Only an owner can remove an editor.");
    ok("...Remove still works for an expert", !(await removeFor("ex@example.org").isDisabled()));
    ok("...Approve is off for an editor request", await page.locator("#request-list li button", { hasText: "Approve" }).isDisabled());
    const refused = await page.evaluate(() => window.phrag.access("remove_member", { p_email: "ed@example.org", p_role: "editor" }));
    ok("...and the demo database refuses it too", refused.error && /owner/.test(refused.error.message));
    await ctx.close();
  }
  {
    const ctx = await demoContext(browser);
    const page = watch(await ctx.newPage());
    let answer = "";
    page.on("dialog", (d) => (d.type() === "prompt" ? d.accept(answer) : d.accept()));
    await page.goto(URL + "/index.html");
    await page.waitForTimeout(800);
    await page.locator(".cms-bar button", { hasText: "Edit page" }).click();
    const insta = page.locator('a[data-edit-url="social-instagram"]');
    answer = "https://evil.example/login";
    await insta.click();
    const said = await page.textContent(".cms-bar [role=status], .cms-status").catch(() => "");
    ok("Editing: an Instagram link to another site is refused", /must go to Instagram itself/.test(said || await page.textContent(".cms-bar")), said);
    ok("...and the link isn't changed", (await insta.getAttribute("href")) === "https://www.instagram.com/b4.robotics/");
    answer = "https://www.instagram.com/b4.robotics/?hl=en";
    await insta.click();
    ok("...a real Instagram address is accepted", (await insta.getAttribute("href")) === answer);
    await page.locator(".cms-bar button", { hasText: "Cancel" }).click();

    // A photo saved from somewhere other than this browser's upload isn't shown in demo mode.
    const key = await page.getAttribute("[data-edit-img]", "data-edit-img");
    await page.evaluate((key) => localStorage.setItem("phragContent", JSON.stringify({ [key]: JSON.stringify({ url: "https://evil.example/a.jpg", alt: "x" }) })), key);
    await page.reload();
    await page.waitForTimeout(800);
    ok("Demo: a photo address from another site isn't shown", (await page.getAttribute(`[data-edit-img="${key}"] img`, "src")) === null);
    await ctx.close();
  }

  // ---------- Part 2: a fake connected site ----------
  // The supabase-js file must match its integrity hash, or every page loses its database.
  {
    const { ctx } = await fakeContext(browser);
    const page = watch(await ctx.newPage());
    await page.goto(URL + "/map.html");
    await page.waitForTimeout(800);
    ok("supabase-js loads with its integrity hash", await page.evaluate(() => typeof (window.supabase && window.supabase.createClient) === "function"));
    ok("...and the tag has the hash", /^sha384-/.test(await page.getAttribute('script[src*="supabase-js"]', "integrity")));

    // A search result's name is shown as text, so a crafted place name can't add HTML.
    await page.evaluate(() => goTo({ lat: 40.5, lng: -111.9, name: '<img id="pwn" src="x"> Fake Lake' }));
    await page.waitForSelector(".leaflet-popup-content");
    ok("The search popup shows the name as text", (await page.locator("#pwn").count()) === 0
      && (await page.textContent(".leaflet-popup-content")).includes('<img id="pwn"'));
    await ctx.close();
  }

  // Map: deleting a rejected report goes through delete_rejected_report.
  {
    let mode = "refuse";
    const { ctx, calls } = await fakeContext(browser, {
      rpc: (fn) => {
        if (fn !== "delete_rejected_report") return undefined;
        if (mode === "missing") return MISSING;
        if (mode === "refuse") return { status: 400, body: { code: "P0001", message: "A report can be deleted for good 7 days after it was rejected, so a mistake can still be undone. It stays off the public map until then." } };
        return "abc/photo.jpg";
      },
      rest: (path, method) => (path === "reports" && method === "DELETE" ? [{ id: "r1", photo_path: null }] : []),
    });
    const page = watch(await ctx.newPage());
    await page.goto(URL + "/map.html");
    await page.waitForTimeout(800);
    const run = () => page.evaluate(async () => { try { await store.removeRejected("r1"); return "ok"; } catch (e) { return (e.refused ? "refused: " : "") + e.message; } });
    let out = await run();
    ok("Map: the database's 7-day refusal reaches the expert", /^refused: A report can be deleted for good 7 days/.test(out), out);
    ok("...and nothing is deleted from the table directly", !calls.some((c) => c.method === "DELETE" && c.path === "/rest/v1/reports"));
    mode = "ok";
    out = await run();
    const rm = calls.find((c) => c.method === "DELETE" && c.path.startsWith("/storage/v1/object/report-photos"));
    ok("Map: an allowed delete removes the photo the database names", out === "ok" && rm && JSON.stringify(rm.body).includes("abc/photo.jpg"), out);
    mode = "missing";
    out = await run();
    const del = calls.find((c) => c.method === "DELETE" && c.path === "/rest/v1/reports");
    ok("Map: before the new SQL is run, the old delete is used", out === "ok" && del && /id=eq\.r1/.test(del.search) && /status=eq\.rejected/.test(del.search), out);
    await ctx.close();
  }

  // Review dashboard: the refusal is shown in the message.
  {
    const rejected = { id: "r1", lat: 40.5, lng: -111.8, observed_on: "2026-01-01", id_guess: "invasive", patch_size: "small", notes: "n",
      status: "rejected", created_at: "2026-01-01T00:00:00Z" };
    const { ctx } = await fakeContext(browser, {
      rpc: (fn) => fn === "is_expert" ? true : fn === "is_editor" ? false
        : fn === "delete_rejected_report" ? { status: 400, body: { code: "P0001", message: "A report can be deleted for good 7 days after it was rejected, so a mistake can still be undone." } } : undefined,
      rest: (path, method) => (path === "reports" && method === "GET" ? [rejected] : []),
    });
    const page = watch(await ctx.newPage());
    page.on("dialog", (d) => d.accept());
    await page.goto(URL + "/review.html");
    await page.waitForSelector("#app:not([hidden])");
    await page.click("[data-tab=rejected]");
    await page.waitForSelector("#delete-btn:visible");
    await page.click("#delete-btn");
    await page.waitForFunction(() => /7 days/.test(document.getElementById("toast-text").textContent));
    ok("Review: the 7-day rule is explained in the message", true);
    ok("...and the report stays in the list", (await page.textContent("#count-rejected")) === "1");
    await ctx.close();
  }

  // Neighborhood: Dismiss reports marks them resolved through dismiss_flags.
  for (const missing of [false, true]) {
    const P1 = "11111111-1111-4111-8111-111111111111";
    const { ctx, calls } = await fakeContext(browser, {
      rpc: (fn) => fn === "is_editor" ? true : fn === "is_expert" ? false : fn === "count_moderation" ? 1
        : fn === "author_emails" || fn === "list_blocked" ? [] : fn === "dismiss_flags" && missing ? MISSING : undefined,
      rest: (path) => path === "public_posts" ? [{ id: P1, created_at: "2026-11-02T10:00:00Z", author_name: "Poster", lat: 40.2, lng: -111.7, precise: false,
        taken_on: "2026-11-01", id_guess: "unsure", caption: "", image_path: `${P1}/a.jpg`, author_is_expert: false, comment_count: 0, is_mine: false }]
        : path === "flags" ? [{ id: 1, kind: "post", item_id: P1, reason: "spam" }] : [],
    });
    const page = watch(await ctx.newPage());
    await page.goto(URL + "/community.html");
    await page.waitForSelector(`#post-${P1} .flagged`);
    await page.locator(`#post-${P1} button`, { hasText: "Dismiss reports" }).click();
    await page.waitForTimeout(800);
    const rpc = calls.find((c) => c.path === "/rest/v1/rpc/dismiss_flags");
    const del = calls.find((c) => c.method === "DELETE" && c.path === "/rest/v1/flags");
    if (!missing) ok("Neighborhood: Dismiss reports calls dismiss_flags with the kind and id", rpc && rpc.body.p_kind === "post" && rpc.body.p_id === P1 && !del);
    else ok("...and falls back to deleting them before the new SQL is run", rpc && del && del.search.includes(P1));
    await ctx.close();
  }

  // Editing, connected: who saved each version, and photos only from the site's own bucket.
  {
    let key = null, imgUrl = "";
    const { ctx } = await fakeContext(browser, {
      rpc: (fn, args) => fn === "is_editor" ? true : fn === "is_expert" ? false
        : fn === "content_history" ? (args.p_keys.includes(key) ? [{ id: 9, key, value: "Words someone else saved", changed_at: "2026-12-01T10:00:00Z", changed_by_email: "other@example.org" }] : [])
        : undefined,
      rest: (path) => path === "site_content" && imgUrl ? [{ key: imgKey, value: JSON.stringify({ url: imgUrl, alt: "Team" }), updated_at: "2026-12-01T10:00:00Z" }] : [],
    });
    const page = watch(await ctx.newPage());
    await page.goto(URL + "/index.html");
    await page.waitForSelector(".cms-bar button:has-text('Previous versions')");
    key = await page.getAttribute("[data-edit]", "data-edit");
    var imgKey = await page.getAttribute("[data-edit-img]", "data-edit-img");
    await page.locator(".cms-bar button", { hasText: "Previous versions" }).click();
    await page.waitForSelector(".cms-history-row");
    ok("Previous versions says who saved each one", (await page.textContent(".cms-history-row")).includes("by other@example.org"));

    imgUrl = "https://evil.example/team.jpg";
    await page.reload();
    await page.waitForTimeout(1200);
    ok("Connected: a photo address outside the site's bucket isn't shown", (await page.getAttribute(`[data-edit-img="${imgKey}"] img`, "src")) === null);
    imgUrl = `${FAKE}/storage/v1/object/public/site-images/${imgKey}-1765000000000.jpg`;
    await page.reload();
    await page.waitForTimeout(1200);
    ok("...a photo the site uploaded is shown", (await page.getAttribute(`[data-edit-img="${imgKey}"] img`, "src")) === imgUrl);
    await ctx.close();
  }

  // My account, connected: owner badge, owner-only buttons, and the activity log.
  for (const owner of [false, true]) {
    const { ctx } = await fakeContext(browser, {
      rpc: (fn) => fn === "is_editor" ? true : fn === "is_expert" ? false : fn === "is_owner" ? owner
        : fn === "list_access_requests" || fn === "my_access_requests" ? [] : fn === "count_access_requests" || fn === "count_moderation" ? 0
        : fn === "list_members" ? [
          { email: "boss@example.org", role: "editor", note: "", added_at: "2026-11-01T00:00:00Z", is_owner: true },
          { email: "ed2@example.org", role: "editor", note: "", added_at: "2026-11-01T00:00:00Z", is_owner: false },
          { email: "ex@example.org", role: "expert", note: "", added_at: "2026-11-01T00:00:00Z", is_owner: false },
        ]
        : fn === "list_audit_log" ? (owner ? MISSING : [
          { id: 3, at: "2026-12-10T10:00:00Z", actor_email: "ed2@example.org", action: "blocked", target: "bad@example.org", details: { reason: "spam", posts: 2, comments: 0 } },
          { id: 2, at: "2026-12-09T10:00:00Z", actor_email: "ed2@example.org", action: "emails_viewed", target: "post", details: { count: 1 } },
          { id: 1, at: "2026-12-08T10:00:00Z", actor_email: null, action: "auto_hidden", target: "comments:abc", details: null },
        ])
        : undefined,
    });
    const page = watch(await ctx.newPage());
    await page.goto(URL + "/login.html");
    await page.waitForSelector("#member-list li strong");
    const row = (email) => page.locator("#member-list li", { hasText: email });
    const removeFor = (email) => row(email).locator("button", { hasText: "Remove" });
    if (!owner) {
      ok("Connected: owners get a badge", (await row("boss@example.org").locator(".owner-badge").count()) === 1
        && (await row("ed2@example.org").locator(".owner-badge").count()) === 0);
      ok("...nobody can remove an owner from the website", await removeFor("boss@example.org").isDisabled()
        && /Supabase dashboard/.test(await removeFor("boss@example.org").getAttribute("title")));
      ok("...a non-owner can't remove an editor, but can remove an expert", await removeFor("ed2@example.org").isDisabled() && !(await removeFor("ex@example.org").isDisabled()));
      await page.waitForSelector("#activity-list li time");
      const log = await page.textContent("#activity-list");
      ok("The activity log reads as sentences", log.includes("ed2@example.org blocked bad@example.org (“spam”)")
        && log.includes("looked at the emails of 1 poster") && log.includes("The website hid a comment automatically after it was reported several times"), log);
      ok("...and shows no Load older button for a short log", await page.locator("#activity-more").isHidden());
      await page.screenshot({ path: OUT + "/insider-account.png", fullPage: true });
    } else {
      ok("Connected owner: can remove another editor (not an owner)", !(await removeFor("ed2@example.org").isDisabled()) && await removeFor("boss@example.org").isDisabled());
      ok("...and the activity log hides itself before the new SQL is run", await page.locator("#activity-log").isHidden());
    }
    await ctx.close();
  }

  await browser.close();
  const real = errors.filter((e) => !/fakeproj|Failed to fetch|NetworkError|Load failed/.test(e));
  ok("No script errors", real.length === 0, real.join(" | "));
  console.log(failed ? `\n${failed} FAILED` : "\nAll checks passed");
  process.exit(failed ? 1 : 0);
})();
