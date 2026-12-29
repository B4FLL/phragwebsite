// Checks the Neighborhood moderation tools (see docs/evidence/moderation.md): new members' photos
// wait for approval, 3 reports hide an item, the moderators' number on the account button,
// blocking and unblocking an account, and sign-in emails shown to experts and editors only.
// Never talks to a real database: part 1 runs in demo mode; part 2 points config.js at a made-up
// address (fakeproj.invalid) and answers every request from this script. *.supabase.co is blocked.
// Run as in docs/testing.md.
const { chromium } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const OUT = process.env.OUT_DIR || "/tmp";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];

const post = (id, user, email, name, extra = {}) => ({ id, user_id: user, email, author_name: name, lat: 40.2, lng: -111.7, precise: false,
  taken_on: "2026-11-01", id_guess: "invasive", caption: name + "'s reeds", created_at: "2026-11-02T10:00:00Z", status: "visible",
  image_url: "", author_is_expert: false, ...extra });

async function demoContext(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript((seed) => {
    try {
      if (localStorage.getItem("seeded")) return;
      localStorage.setItem("seeded", "1");
      localStorage.setItem("phragDemoMember", "1");
      localStorage.setItem("phragPosts", JSON.stringify(seed.posts));
      localStorage.setItem("phragComments", JSON.stringify(seed.comments));
      localStorage.setItem("phragFlags", JSON.stringify(seed.flags));
    } catch (e) {}
  }, {
    posts: [
      post("p-ann", "u-ann", "ann@example.org", "Ann"),
      post("p-bob", "u-bob", "bob@example.org", "Bob"),
      post("p-exp", "u-exp", "expert@usu.edu", "Dr. Reed", { author_is_expert: true }),
    ],
    comments: [{ id: "c-bob", post_id: "p-exp", user_id: "u-bob", email: "bob@example.org", author_name: "Bob", body: "Cheap herbicide here!!",
      created_at: "2026-11-03T10:00:00Z", status: "visible", author_is_expert: false }],
    flags: [
      { user_id: "u-x1", kind: "post", item_id: "p-ann", reason: "shows a face" },
      { user_id: "u-x2", kind: "post", item_id: "p-ann", reason: "not Phragmites" },
    ],
  });
  return ctx;
}

const setRole = (page, role) => page.evaluate((r) => { if (r) localStorage.setItem("phragDemoRole", r); else localStorage.removeItem("phragDemoRole"); }, role);
const ids = (page) => page.$$eval(".post", (els) => els.map((e) => e.id));

async function sharePhoto(page) {
  const jpeg = await (async () => {
    const p = await page.context().newPage();
    await p.setContent('<body style="margin:0"><div style="width:320px;height:240px;background:#7a9"></div></body>');
    const b = await p.screenshot({ type: "jpeg", clip: { x: 0, y: 0, width: 320, height: 240 } });
    await p.close();
    return b;
  })();
  await page.click("#share-btn");
  await page.setInputFiles("[name=photo]", { name: "p.jpg", mimeType: "image/jpeg", buffer: jpeg });
  await page.evaluate(() => setPin(40.3, -111.7));
  await page.fill("[name=author_name]", "New Neighbor");
  await page.fill("[name=caption]", "My first photo");
  await page.click("#post-form [type=submit]");
  await page.waitForFunction(() => document.getElementById("post-form").hidden);
}

(async () => {
  const browser = await chromium.launch({ headless: true });

  // ---- Part 1: demo mode ----
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());
    await page.goto(URL + "/community.html");
    await setRole(page, "member");
    await page.reload();
    await page.waitForSelector("#share-btn:not([hidden])");
    await page.waitForSelector(".post");

    // A new member
    ok("Members see no emails", (await page.locator(".author-email").count()) === 0);
    ok("Members don't see the moderation panel or Block buttons",
      await page.locator("#moderation").isHidden() && (await page.locator("button:has-text('Block account')").count()) === 0);
    await sharePhoto(page);
    await page.waitForSelector("#my-pending:not([hidden])");
    ok("A new member's photo waits for approval and says so",
      /sent to a moderator/.test(await page.textContent("#my-pending-msg")) && /My first photo/.test(await page.textContent("#my-pending-list")));
    ok("...and isn't in the public feed", (await ids(page)).length === 3, (await ids(page)).join(","));
    await page.screenshot({ path: OUT + "/moderation-1-waiting.png", fullPage: false });

    // The third different report hides Ann's photo
    await page.click("#post-p-ann button:has-text('Report')");
    await page.fill(".report-form textarea", "spam");
    await page.click(".report-form button:has-text('Send report')");
    await page.waitForSelector("text=Thank you. A moderator will take a look.");
    await page.reload();
    await page.waitForSelector(".post");
    ok("3 reports from different people hide a photo", !(await ids(page)).includes("post-p-ann"), (await ids(page)).join(","));

    // Signed out
    await page.evaluate(() => localStorage.removeItem("phragDemoMember"));
    await page.reload();
    await page.waitForSelector(".post");
    ok("Visitors see neither the waiting photo nor emails",
      (await ids(page)).length === 2 && (await page.locator(".author-email").count()) === 0 && await page.locator("#my-pending").isHidden());

    // A moderator (the demo member's usual expert + editor roles)
    await page.evaluate(() => localStorage.setItem("phragDemoMember", "1"));
    await setRole(page, null);
    await page.goto(URL + "/login.html");
    await page.waitForSelector("#mod-note:not([hidden])");
    ok("My account says what's waiting", /2 shared photos or comments need a moderator/.test(await page.textContent("#mod-note")),
      await page.textContent("#mod-note"));
    const acct = page.locator(".nav-account");
    await page.waitForSelector(".nav-account .nav-count");
    ok("The account button shows 2 and links to the moderation panel",
      (await acct.locator(".nav-count").innerText()) === "2" && (await acct.getAttribute("href")) === "community.html#moderation"
      && /1 photo waiting|2 shared photos or comments to review/.test(await acct.innerText()), await acct.innerText());
    await acct.click();
    await page.waitForSelector("#moderation:not([hidden])");
    await page.waitForSelector("#pending-list .hidden-item");
    ok("The link scrolls to the moderation panel",
      await page.waitForFunction(() => window.scrollY > 100, null, { timeout: 5000 }).then(() => true, () => false));
    ok("Moderators see the poster's email in the feed",
      (await page.textContent("#post-p-bob .author-email")) === "bob@example.org");
    ok("No Block button on an expert's photo, one on a member's",
      (await page.locator("#post-p-exp button:has-text('Block account')").count()) === 0
      && (await page.locator("#post-p-bob button:has-text('Block account')").count()) === 1);
    await page.click("#post-p-exp .actions button:has-text('Comments')");
    await page.waitForSelector("#post-p-exp .comment");
    ok("...and the commenter's email next to a comment", /bob@example\.org/.test(await page.textContent("#post-p-exp .comment")));
    ok("Pending list shows the waiting photo", (await page.locator("#pending-list .hidden-item").count()) === 1
      && /My first photo/.test(await page.textContent("#pending-list")) && (await page.textContent("#pending-count")) === "1");
    ok("Hidden items marks Ann's photo as hidden automatically with the reasons",
      /Hidden automatically after 3 reports: shows a face · not Phragmites · spam/.test(await page.textContent("#hidden-list")));
    await page.click("#hidden-panel summary");
    ok("Ann's email shows in the hidden list", /ann@example\.org/.test(await page.textContent("#hidden-list")));
    await page.screenshot({ path: OUT + "/moderation-2-panel.png", fullPage: true });

    await page.click("#pending-list button:has-text('Approve')");
    await page.waitForFunction(() => document.getElementById("pending-count").textContent === "0");
    ok("Approve puts the photo on the public feed", (await ids(page)).length === 3 && /photo approved/i.test(await page.textContent("#mod-msg")));
    await page.click("#hidden-list button:has-text('Keep hidden')");
    await page.waitForFunction(() => !/Hidden automatically/.test(document.getElementById("hidden-list").textContent));
    const flagsLeft = await page.evaluate(() => JSON.parse(localStorage.getItem("phragFlags")).length);
    ok("Keep hidden clears the reports and leaves it hidden", flagsLeft === 0 && !(await ids(page)).includes("post-p-ann"));
    await page.waitForFunction(() => !document.querySelector(".nav-account .nav-count"));
    ok("Nothing waiting: the account number goes away", (await acct.getAttribute("href")) === "login.html");

    // Block Bob from his photo
    await page.click("#post-p-bob button:has-text('Block account')");
    await page.fill(".report-form[data-for=block] textarea", "selling herbicide");
    await page.click(".report-form[data-for=block] button[type=submit]");
    await page.waitForFunction(() => !document.getElementById("post-p-bob") && document.getElementById("blocked-count").textContent === "1");
    ok("Blocking hides the account's photo", true);
    const bobComment = await page.evaluate(() => JSON.parse(localStorage.getItem("phragComments")).find((c) => c.id === "c-bob").status);
    ok("...and its comment", bobComment === "hidden");
    ok("Blocked accounts lists the email and reason",
      /bob@example\.org/.test(await page.textContent("#blocked-list")) && /selling herbicide/.test(await page.textContent("#blocked-list"))
      && (await page.textContent("#blocked-count")) === "1");
    const bobRows = page.locator("#hidden-list .hidden-item", { hasText: "bob@example.org" });
    ok("Hidden items says Bob's account is blocked, with no second Block button for him",
      (await bobRows.count()) === 2 && (await bobRows.filter({ hasText: "This account is blocked" }).count()) === 2
      && (await bobRows.locator("button:has-text('Block account')").count()) === 0
      && (await page.locator("#hidden-list button:has-text('Block account')").count()) === 1); // Ann's photo can still be blocked
    await page.click("#blocked-panel summary");
    await page.screenshot({ path: OUT + "/moderation-3-blocked.png", fullPage: true });
    await page.click("#blocked-list button:has-text('Unblock')");
    await page.waitForSelector("#post-p-bob");
    const back = await page.evaluate(() => JSON.parse(localStorage.getItem("phragComments")).find((c) => c.id === "c-bob").status);
    ok("Unblock puts the photo and comment back", back === "visible" && (await page.textContent("#blocked-count")) === "0");
    ok("...but Ann's photo, hidden for another reason, stays hidden", !(await ids(page)).includes("post-p-ann"));
    await ctx.close();
  }

  // ---- Part 2: a fake connected site ----
  const FAKE = "https://fakeproj.invalid";
  const P1 = "11111111-1111-4111-8111-111111111111";
  async function fake({ session, editor = false, expert = false, missing = false }) {
    const calls = [], gets = [];
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript",
      body: `window.PHRAG_CONFIG = { supabaseUrl: "${FAKE}", supabaseKey: "fake-key" };` }));
    await ctx.route(/supabase\.co/, (r) => r.abort());
    await ctx.route(FAKE + "/**", async (r) => {
      const u = new (require("url").URL)(r.request().url());
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      const json = (body, status = 200) => r.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
      if (u.pathname.startsWith("/rest/v1/rpc/")) {
        const fn = u.pathname.split("/").pop();
        calls.push({ fn, args: r.request().postDataJSON() || {} });
        if (fn === "is_editor") return json(editor);
        if (fn === "is_expert") return json(expert);
        if (missing && /moderation|author_emails|list_blocked/.test(fn)) return json({ code: "PGRST202", message: "not found" }, 404);
        if (fn === "count_moderation") return json(0);
        if (fn === "author_emails") return json(editor || expert ? [{ id: P1, email: "poster@example.org" }] : []);
        if (fn === "list_blocked") return json([]);
        return json(null);
      }
      if (u.pathname.startsWith("/storage/v1/object/sign")) {
        const paths = (r.request().postDataJSON() || {}).paths || [];
        return json(paths.map((p) => ({ path: p, signedURL: `/object/sign/community-photos/${p}?token=T` })));
      }
      if (u.pathname.startsWith("/rest/v1/")) {
        gets.push(u.pathname + u.search);
        if (u.pathname === "/rest/v1/public_posts") return json([{ id: P1, created_at: "2026-11-02T10:00:00Z", author_name: "Poster", lat: 40.2, lng: -111.7,
          precise: false, taken_on: "2026-11-01", id_guess: "unsure", caption: "", image_path: `${P1}/a.jpg`, author_is_expert: false, comment_count: 0, is_mine: false }]);
        return json([]);
      }
      return r.fulfill({ status: 200, headers: cors, contentType: "image/jpeg", body: "" });
    });
    if (session) await ctx.addInitScript(() => {
      const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, "");
      const exp = Math.floor(Date.now() / 1000) + 3600;
      const token = b64({ alg: "HS256" }) + "." + b64({ sub: "u-1", email: "me@example.org", exp, role: "authenticated" }) + ".sig";
      localStorage.setItem("sb-fakeproj-auth-token", JSON.stringify({
        access_token: token, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: exp,
        user: { id: "u-1", email: "me@example.org", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} },
      }));
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(URL + "/community.html");
    await page.waitForSelector(".post");
    await page.waitForTimeout(800);
    return { ctx, page, calls, gets };
  }

  {
    const { ctx, page, calls } = await fake({ session: true, editor: true });
    const asked = calls.find((c) => c.fn === "author_emails");
    ok("Connected, editor: emails are asked for with the photo ids", asked && asked.args.p_kind === "post" && asked.args.p_ids[0] === P1);
    ok("...and shown next to the name", (await page.textContent(`#post-${P1} .author-email`)) === "poster@example.org");
    ok("...with the moderation lists and a Block button", await page.locator("#pending-panel").isVisible()
      && (await page.locator(`#post-${P1} button:has-text('Block account')`).count()) === 1);
    await ctx.close();
  }
  {
    const { ctx, page, calls } = await fake({ session: true, expert: true });
    ok("Connected, expert: also sees emails", (await page.textContent(`#post-${P1} .author-email`)) === "poster@example.org");
    await ctx.close();
  }
  {
    const { ctx, page, calls } = await fake({ session: true });
    ok("Connected, plain member: never asks for emails and shows none",
      !calls.some((c) => c.fn === "author_emails") && (await page.locator(".author-email").count()) === 0);
    await ctx.close();
  }
  {
    const { ctx, page, calls } = await fake({ session: false });
    ok("Connected, visitor: no email or moderation calls", !calls.some((c) => /author_emails|moderation|blocked/.test(c.fn))
      && (await page.locator(".author-email").count()) === 0);
    await ctx.close();
  }
  {
    const { ctx, page, calls, gets } = await fake({ session: true, editor: true, missing: true });
    ok("moderation.sql not run yet: the old Hidden items panel still works", await page.locator("#hidden-panel").isVisible()
      && await page.locator("#pending-panel").isHidden() && await page.locator("#blocked-panel").isHidden());
    ok("...no Block buttons, no email calls, no 'approved' column asked for",
      (await page.locator("button:has-text('Block account')").count()) === 0 && !calls.some((c) => c.fn === "author_emails")
      && !gets.some((g) => /approved/.test(g)), gets.filter((g) => /posts/.test(g)).join(" "));
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
  process.exit(failed ? 1 : 0);
})();
