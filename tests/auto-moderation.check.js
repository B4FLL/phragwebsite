// Checks the automatic checks (see docs/evidence/auto-moderation.md): text with rude words, links,
// emails or phone numbers is held for a moderator (with a heads-up before sending), and photos are
// checked in the browser with NSFWJS (photo-check.js): refused, held, or blurred on display, with a
// Show button only for moderators.
//
// No real inappropriate image is ever used. The photo model is swapped for a tiny stand-in that
// scores by colour: pure red = "Porn" (refused/blurred), pink = half "Porn" (held), green = fine.
// Part 3 then runs the real model on the four life-stage photos to check they pass.
//
// Never talks to a real database: parts 1 and 3 run in demo mode; part 2 points config.js at a
// made-up address (fakeproj.invalid) and answers every request from this script. *.supabase.co is
// blocked. The NSFWJS library itself loads from jsDelivr, as on the live site. Run as in docs/testing.md.
const { chromium } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const OUT = process.env.OUT_DIR || "/tmp";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];

// ---- The stand-in model: average colour -> Dense(5, softmax). Classes: Drawing, Hentai, Neutral, Porn, Sexy.
const FAKE_MODEL = {
  modelTopology: { class_name: "Sequential", keras_version: "2.2.4", backend: "tensorflow", config: { name: "fake", layers: [
    { class_name: "GlobalAveragePooling2D", config: { name: "gap", trainable: true, batch_input_shape: [null, 224, 224, 3], dtype: "float32", data_format: "channels_last" } },
    { class_name: "Dense", config: { name: "out", trainable: true, units: 5, activation: "softmax", use_bias: true,
      kernel_initializer: { class_name: "Zeros", config: {} }, bias_initializer: { class_name: "Zeros", config: {} },
      kernel_regularizer: null, bias_regularizer: null, activity_regularizer: null, kernel_constraint: null, bias_constraint: null } },
  ] } },
  weightsManifest: [{ paths: ["group1-shard1of1.bin"], weights: [{ name: "out/kernel", shape: [3, 5], dtype: "float32" }, { name: "out/bias", shape: [5], dtype: "float32" }] }],
};
// Red -> Porn x30; green and blue -> Neutral x20 each. Then: red 1,0,0 = Porn; pink 1,.75,.75 = half and half.
const FAKE_WEIGHTS = Buffer.from(new Float32Array([0, 0, 0, 30, 0, /* G */ 0, 0, 20, 0, 0, /* B */ 0, 0, 20, 0, 0, /* bias */ 0, 0, 0, 0, 0]).buffer);
async function fakeModel(ctx) {
  await ctx.route("**/models/nsfw/model.json", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(FAKE_MODEL) }));
  await ctx.route("**/models/nsfw/group1-shard1of1.bin", (r) => r.fulfill({ contentType: "application/octet-stream", body: FAKE_WEIGHTS }));
}

// Solid-colour JPEGs, made by the browser.
async function jpeg(browser, color) {
  const p = await browser.newPage();
  await p.setContent(`<body style="margin:0"><div style="width:320px;height:240px;background:${color}"></div></body>`);
  const b = await p.screenshot({ type: "jpeg", quality: 95, clip: { x: 0, y: 0, width: 320, height: 240 } });
  await p.close();
  return b;
}
const RED = "#ff0000", PINK = "#ffbfbf", GREEN = "#77aa99";

const post = (id, extra = {}) => ({ id, user_id: "u-" + id, email: id + "@example.org", author_name: "Poster " + id, lat: 40.2, lng: -111.7,
  precise: false, taken_on: "2026-11-01", id_guess: "invasive", caption: "Reeds " + id, created_at: "2026-11-02T10:00:00Z",
  status: "visible", approved: true, image_url: "", author_is_expert: false, ...extra });

(async () => {
  const browser = await chromium.launch({ headless: true });
  const img = {};
  for (const [k, c] of Object.entries({ red: RED, pink: PINK, green: GREEN })) img[k] = await jpeg(browser, c);
  const dataUrl = (b) => "data:image/jpeg;base64," + b.toString("base64");

  // ---- Part 1: demo mode ----
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
    await ctx.route(/supabase\.co/, (r) => r.abort());
    await fakeModel(ctx);
    await ctx.addInitScript((seed) => {
      try {
        if (localStorage.getItem("seeded")) return;
        localStorage.setItem("seeded", "1");
        localStorage.setItem("phragPosts", JSON.stringify(seed.posts));
        localStorage.setItem("phragComments", "[]");
        localStorage.setItem("phragReports", JSON.stringify(seed.reports));
        localStorage.setItem("phragSiteEvents", "[]");
      } catch (e) {}
    }, {
      posts: [
        post("green", { image_url: dataUrl(img.green) }),
        post("red", { image_url: dataUrl(img.red) }),
        post("cleared", { image_url: dataUrl(img.red), photo_cleared: true, caption: "Checked by a moderator" }),
      ],
      reports: [{ id: "demo-r1", lat: 40.5, lng: -111.9, observed_on: "2026-10-01", id_guess: "invasive", patch_size: "small",
        notes: "Big patch, see www.example.com", status: "unverified", created_at: "2026-10-02T10:00:00Z", held_reason: "a link to another site" }],
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("dialog", (d) => d.accept());

    // A visitor (not signed in) on Report Phragmites.
    await page.goto(URL + "/community.html");
    await page.waitForSelector("#post-red .photo-guard");
    await page.waitForFunction(() => !document.querySelector(".photo-guard.checking"), null, { timeout: 60000 });
    const state = (id) => page.$eval(`#post-${id} .photo-guard`, (b) => b.className);
    ok("Visitor: a photo that may be inappropriate is heavily blurred", /flagged/.test(await state("red")) && !/shown/.test(await state("red")),
      await state("red"));
    ok("...with the note and no Show button", (await page.textContent("#post-red .photo-guard-note")).includes("Hidden: may be inappropriate. A moderator will check it.")
      && (await page.locator("#post-red .photo-guard-note button").count()) === 0);
    await page.waitForTimeout(400); // the blur fades in over 0.2 s
    const blur = await page.$eval("#post-red .photo-guard img", (i) => getComputedStyle(i).filter);
    ok("...the blur is strong (48px)", /blur\(48px\)/.test(blur), blur);
    ok("A plain plant photo isn't blurred", (await state("green")).trim() === "photo-guard", await state("green"));
    ok("A photo a moderator already cleared isn't checked or blurred", (await state("cleared")).trim() === "photo-guard");
    const flags = await page.evaluate(() => JSON.parse(localStorage.getItem("phragPhotoFlags") || "[]"));
    ok("The blurred photo goes to the moderators' list (once), with its score", flags.length === 1 && flags[0].post_id === "red" && flags[0].score > 0.9,
      JSON.stringify(flags));
    const cache = await page.evaluate(() => JSON.parse(localStorage.getItem("phragPhotoChecks") || "{}"));
    ok("Results are remembered in this browser", cache.red && cache.red.v === "block" && cache.green && cache.green.v === "ok", JSON.stringify(cache));
    await page.screenshot({ path: `${OUT}/automod-visitor-feed.png`, fullPage: false });

    // A plain member: comments.
    await page.evaluate(() => { localStorage.setItem("phragDemoMember", "1"); localStorage.setItem("phragDemoRole", "member"); });
    await page.reload();
    await page.waitForSelector("#post-green");
    await page.click("#post-green .actions button:has-text('Comments')");
    await page.waitForSelector("#post-green .comment-form");
    await page.fill("#post-green .comment-form input", "Kid");
    await page.fill("#post-green .comment-form textarea", "text me 801-555-1234");
    await page.click("#post-green .comment-form [type=submit]");
    await page.waitForSelector("#post-green .text-warning");
    const warn = await page.textContent("#post-green .text-warning");
    ok("Comment with a phone number: a heads-up before sending", /a phone number/.test(warn) && /Please don't share phone numbers/.test(warn), warn);
    ok("...and nothing is saved yet", (await page.evaluate(() => JSON.parse(localStorage.getItem("phragComments")).length)) === 0);
    await page.click("#post-green .comment-form [type=submit]");
    await page.waitForSelector("#post-green .held-tag");
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("phragComments")));
    ok("Sending again saves it, held", saved.length === 1 && saved[0].held_reason === "a phone number");
    ok("...the poster sees it marked 'Waiting for a moderator'", (await page.textContent("#post-green .comment")).includes("Only you can see this comment for now"));
    await page.fill("#post-green .comment-form textarea", "Looks like the invasive kind");
    await page.click("#post-green .comment-form [type=submit]");
    await page.waitForFunction(() => document.querySelectorAll("#post-green .comment").length === 2);
    ok("A normal comment goes straight up, no heads-up", (await page.locator("#post-green .text-warning").count()) === 0
      && (await page.evaluate(() => JSON.parse(localStorage.getItem("phragComments"))[1].held_reason)) === null);

    // A plain member: photo posts.
    async function share(buffer, caption) {
      await page.click("#share-btn");
      await page.setInputFiles("[name=photo]", { name: "p.jpg", mimeType: "image/jpeg", buffer });
      await page.evaluate(() => setPin(40.3, -111.7));
      await page.fill("[name=author_name]", "New Neighbor");
      await page.fill("[name=caption]", caption);
      await page.click("#post-form [type=submit]");
    }
    const before = await page.evaluate(() => JSON.parse(localStorage.getItem("phragPosts")).length);
    await share(img.red, "My photo");
    await page.waitForFunction(() => /can't be posted/.test(document.getElementById("post-msg").textContent), null, { timeout: 60000 });
    ok("A photo the check calls inappropriate is refused before upload", (await page.evaluate(() => JSON.parse(localStorage.getItem("phragPosts")).length)) === before,
      await page.textContent("#post-msg"));
    await page.evaluate(() => closeComposer());
    await share(img.green, "More at bit.ly/free-stuff");
    await page.waitForSelector("#post-form .text-warning");
    ok("Caption with a link: a heads-up first", /a link to another site/.test(await page.textContent("#post-form .text-warning")));
    await page.click("#post-form [type=submit]");
    await page.waitForFunction(() => document.getElementById("post-form").hidden, null, { timeout: 60000 });
    await page.waitForSelector("#my-pending:not([hidden])");
    const mineMsg = await page.textContent("#my-pending");
    ok("...sent again: held, and the poster is told why", /a link to another site/.test(mineMsg) && /moderator/.test(mineMsg), mineMsg.replace(/\s+/g, " ").slice(0, 200));
    await share(img.pink, "Reeds by the pond");
    await page.waitForFunction(() => document.getElementById("post-form").hidden, null, { timeout: 60000 });
    const held = await page.evaluate(() => JSON.parse(localStorage.getItem("phragPosts")).filter((p) => p.held_reason));
    ok("A borderline photo is posted but held for 'the photo check'", held.some((p) => p.held_reason === "the photo check" && p.approved === false),
      JSON.stringify(held.map((p) => [p.caption, p.held_reason])));
    await page.screenshot({ path: `${OUT}/automod-member-pending.png`, fullPage: false });

    // Map: report and site-history notes.
    await page.goto(URL + "/map.html");
    await page.waitForSelector("#pick-btn");
    await page.click("#pick-btn");
    await page.evaluate(() => setPin(L.latLng(40.6, -111.85)));
    await page.fill("#report-form [name=observed_on]", "2026-08-20");
    await page.selectOption("#report-form [name=id_guess]", "invasive");
    await page.selectOption("#report-form [name=patch_size]", "medium");
    await page.fill("#report-form [name=notes]", "Email me at kid@example.com");
    await page.click("#report-form [type=submit]");
    await page.waitForSelector("#report-form .text-warning");
    ok("Map report with an email: a heads-up first", /an email address/.test(await page.textContent("#report-form .text-warning")));
    await page.click("#report-form [type=submit]");
    await page.waitForSelector("#report-done:not([hidden])");
    const reps = await page.evaluate(() => JSON.parse(localStorage.getItem("phragReports")));
    const mine = reps.find((r) => /kid@example/.test(r.notes || ""));
    ok("...sent again: saved with the notes held", mine && mine.held_reason === "an email address");
    ok("...and the reporter is told the notes show after a check", /after a team member checks them/.test(await page.textContent("#report-extra-note")));
    const publicNotes = await page.evaluate(() => store.listPublic().then((l) => l.map((r) => r.notes)));
    ok("Held report notes stay off the public map", !publicNotes.some((n) => /kid@example|example\.com/.test(n || "")), JSON.stringify(publicNotes));

    // A moderator (the demo member with both roles).
    await page.evaluate(() => localStorage.removeItem("phragDemoRole"));
    await page.goto(URL + "/community.html");
    await page.waitForSelector("#held-panel:not([hidden])");
    await page.waitForFunction(() => document.querySelectorAll("#held-list .hidden-item").length >= 4, null, { timeout: 20000 });
    const heldText = await page.textContent("#held-list");
    ok("Moderator: 'Held for a check' lists the comment, both report notes and the blurred photo",
      /801-555-1234/.test(heldText) && /kid@example\.com/.test(heldText) && /www\.example\.com/.test(heldText) && /Photo blurred by the photo check/.test(heldText),
      heldText.replace(/\s+/g, " ").slice(0, 300));
    ok("...with the reasons", /Held because it has a phone number/.test(heldText) && /Held because it has an email address/.test(heldText));
    ok("...the count says how many", (await page.textContent("#held-count")) === "4", await page.textContent("#held-count"));
    const photoRow = page.locator("#held-list .hidden-item", { hasText: "Photo blurred" });
    ok("...the photo is blurred there too, with a Show button", (await photoRow.locator(".photo-guard.flagged").count()) === 1
      && (await photoRow.locator(".photo-guard-note button:has-text('Show')").count()) === 1);
    await photoRow.locator("button:has-text('Show')").click();
    ok("...Show un-blurs it for the moderator", /shown/.test(await photoRow.locator(".photo-guard").getAttribute("class")));
    ok("Moderator: the waiting photos say why they were held", /Held by the automatic check: it has a link to another site/.test(await page.textContent("#pending-list"))
      && /Held by the automatic check: it has the photo check/.test(await page.textContent("#pending-list")));
    ok("...and a photo held by the photo check is blurred with Show", (await page.locator("#pending-list .photo-guard.flagged .photo-guard-note button").count()) >= 1);
    await page.screenshot({ path: `${OUT}/automod-moderator-held.png`, fullPage: true });

    const decide = async (text, button) => {
      await page.locator("#held-list .hidden-item", { hasText: text }).locator(`button:has-text('${button}')`).click();
      await page.waitForFunction((t) => !document.getElementById("held-list").textContent.includes(t), text);
    };
    await decide("Photo blurred", "Looks fine");
    ok("'Looks fine' clears the photo for everyone", await page.evaluate(() => JSON.parse(localStorage.getItem("phragPosts")).find((p) => p.id === "red").photo_cleared === true));
    await decide("801-555-1234", "Allow");
    await decide("kid@example.com", "Remove the notes");
    await decide("www.example.com", "Allow");
    ok("The list is empty after deciding everything", /Nothing is held right now/.test(await page.textContent("#held-list")));
    const after = await page.evaluate(() => ({ c: JSON.parse(localStorage.getItem("phragComments"))[0], r: JSON.parse(localStorage.getItem("phragReports")) }));
    ok("Allowed comment is public; removed report notes are blank; allowed notes are public",
      after.c.held_reason === null && after.c.status === "visible" && after.r.find((r) => r.id === mine.id).notes === null
      && /www\.example\.com/.test(after.r.find((r) => r.id === "demo-r1").notes) && !after.r.find((r) => r.id === "demo-r1").held_reason);

    // Moderators are never held and never warned.
    await page.click("#post-green .actions button:has-text('Comments')");
    await page.waitForSelector("#post-green .comment-form");
    await page.fill("#post-green .comment-form input", "Expert");
    await page.fill("#post-green .comment-form textarea", "Spray guidance: https://extension.example.com/phrag");
    await page.click("#post-green .comment-form [type=submit]");
    await page.waitForFunction(() => JSON.parse(localStorage.getItem("phragComments")).length === 3);
    ok("Experts and editors: no heads-up and nothing held", (await page.evaluate(() => JSON.parse(localStorage.getItem("phragComments"))[2].held_reason)) === null);

    // Visitors after the decisions.
    await page.evaluate(() => { localStorage.removeItem("phragDemoMember"); });
    await page.reload();
    await page.waitForSelector("#post-red .photo-guard");
    await page.waitForFunction(() => !document.querySelector(".photo-guard.checking"), null, { timeout: 30000 });
    ok("Visitor: the cleared photo isn't blurred any more", (await state("red")).trim() === "photo-guard", await state("red"));
    await ctx.close();
  }

  // ---- Part 2: a fake connected site ----
  {
    const FAKE = "https://fakeproj.invalid";
    const P1 = "11111111-1111-4111-8111-111111111111", P2 = "22222222-2222-4222-8222-222222222222";
    async function fake({ session, editor = false, missingHeld = false }) {
      const calls = [], inserts = [];
      const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
      await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript",
        body: `window.PHRAG_CONFIG = { supabaseUrl: "${FAKE}", supabaseKey: "fake-key" };` }));
      await ctx.route(/supabase\.co/, (r) => r.abort());
      await fakeModel(ctx);
      await ctx.route(FAKE + "/**", async (r) => {
        const u = new (require("url").URL)(r.request().url());
        const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
        if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
        const json = (body, status = 200) => r.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
        if (u.pathname.startsWith("/rest/v1/rpc/")) {
          const fn = u.pathname.split("/").pop();
          calls.push({ fn, args: r.request().postDataJSON() || {} });
          if (fn === "is_editor" || fn === "is_expert") return json(editor);
          if (fn === "count_moderation") return json(editor ? 2 : 0);
          if (fn === "list_held") {
            if (missingHeld) return json({ code: "PGRST202", message: "Could not find the function public.list_held" }, 404);
            return json([{ kind: "comment", id: "33333333-3333-4333-8333-333333333333", created_at: "2026-11-03T10:00:00Z", reason: "a link to another site",
              body: "free stuff at bit.ly/x", author: "Spammer", place: "post-" + P1, image_path: null, score: null }]);
          }
          if (fn === "author_emails" || fn === "list_blocked") return json([]);
          return json(null);
        }
        if (u.pathname.startsWith("/storage/v1/object/sign/community-photos/")) { // a signed photo address
          return r.fulfill({ status: 200, headers: cors, contentType: "image/jpeg", body: u.pathname.includes(P2) ? img.red : img.green });
        }
        if (u.pathname.startsWith("/storage/v1/object/sign")) {
          const paths = (r.request().postDataJSON() || {}).paths || [];
          return json(paths.map((p) => ({ path: p, signedURL: `/object/sign/community-photos/${p}?token=T` })));
        }
        if (u.pathname.startsWith("/storage/v1/object/community-photos/")) return json({ Key: "x" }); // an upload
        if (u.pathname.startsWith("/rest/v1/")) {
          if (u.pathname === "/rest/v1/posts" && r.request().method() === "POST") {
            const body = r.request().postDataJSON();
            inserts.push(body);
            if (missingHeld && "held_reason" in (Array.isArray(body) ? body[0] : body)) {
              return json({ code: "PGRST204", message: "Could not find the 'held_reason' column of 'posts' in the schema cache" }, 400);
            }
            return r.fulfill({ status: 201, headers: cors, body: "" });
          }
          if (u.pathname === "/rest/v1/comments" && u.search.includes("held_reason") && missingHeld) {
            return json({ code: "42703", message: "column comments.held_reason does not exist" }, 400);
          }
          if (u.pathname === "/rest/v1/public_posts") return json([
            { id: P1, created_at: "2026-11-02T10:00:00Z", author_name: "Poster", lat: 40.2, lng: -111.7, precise: false, taken_on: "2026-11-01",
              id_guess: "unsure", caption: "", image_path: `${P1}/photo.jpg`, author_is_expert: false, comment_count: 0, is_mine: false, photo_cleared: false },
            { id: P2, created_at: "2026-11-02T09:00:00Z", author_name: "Other", lat: 40.2, lng: -111.7, precise: false, taken_on: "2026-11-01",
              id_guess: "unsure", caption: "", image_path: `${P2}/photo.jpg`, author_is_expert: false, comment_count: 0, is_mine: false, photo_cleared: false },
          ]);
          return json([]);
        }
        return r.fulfill({ status: 404, headers: cors, body: "" });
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
      page.on("dialog", (d) => d.accept());
      await page.goto(URL + "/community.html");
      await page.waitForSelector(".post");
      return { ctx, page, calls, inserts };
    }

    {
      const { ctx, page, calls } = await fake({ session: false });
      await page.waitForFunction(() => !document.querySelector(".photo-guard.checking"), null, { timeout: 60000 });
      await page.waitForTimeout(300);
      const flag = calls.filter((c) => c.fn === "auto_flag_photo");
      ok("Connected, visitor: the blurred photo is reported with auto_flag_photo (that photo only)",
        flag.length === 1 && flag[0].args.p_post === P2 && flag[0].args.p_score > 0.9, JSON.stringify(flag));
      ok("...it's blurred, the other isn't", /flagged/.test(await page.$eval(`#post-${P2} .photo-guard`, (b) => b.className))
        && (await page.$eval(`#post-${P1} .photo-guard`, (b) => b.className)).trim() === "photo-guard");
      ok("...and visitors never ask for the held list", !calls.some((c) => c.fn === "list_held"));
      await ctx.close();
    }
    {
      const { ctx, page, calls } = await fake({ session: true, editor: true });
      await page.waitForSelector("#held-panel:not([hidden]) .hidden-item");
      ok("Connected, editor: list_held is shown in 'Held for a check'", /bit\.ly\/x/.test(await page.textContent("#held-list"))
        && /Held because it has a link to another site/.test(await page.textContent("#held-list")));
      await page.locator("#held-list button:has-text('Allow')").click();
      await page.waitForFunction(() => /Comment allowed/.test(document.getElementById("mod-msg").textContent));
      const rel = calls.find((c) => c.fn === "release_held");
      ok("...Allow calls release_held(comment, id, true)", rel && rel.args.p_kind === "comment" && rel.args.p_id === "33333333-3333-4333-8333-333333333333" && rel.args.p_allow === true,
        JSON.stringify(rel && rel.args));
      await page.waitForFunction(() => !document.querySelector(".photo-guard.checking"), null, { timeout: 60000 });
      ok("...the blurred photo has a Show button for the editor", (await page.locator(`#post-${P2} .photo-guard-note button:has-text('Show')`).count()) === 1);
      await ctx.close();
    }
    {
      const { ctx, page, calls, inserts } = await fake({ session: true, missingHeld: true });
      await page.click("#share-btn");
      await page.setInputFiles("[name=photo]", { name: "p.jpg", mimeType: "image/jpeg", buffer: img.pink });
      await page.evaluate(() => setPin(40.3, -111.7));
      await page.fill("[name=author_name]", "Member");
      await page.click("#post-form [type=submit]");
      await page.waitForFunction(() => document.getElementById("post-form").hidden, null, { timeout: 60000 });
      ok("auto-moderation.sql not run yet: a held photo is sent with held_reason, then again without it",
        inserts.length === 2 && "held_reason" in inserts[0] && !("held_reason" in inserts[1]), JSON.stringify(inserts.map((i) => Object.keys(i))));
      ok("...and the Held panel stays hidden", await page.locator("#held-panel").isHidden());
      await ctx.close();
    }
  }

  // ---- Part 3: the real model on real plant photos ----
  {
    const ctx = await browser.newContext({ viewport: { width: 1000, height: 800 } });
    await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
    await ctx.route(/supabase\.co/, (r) => r.abort());
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(URL + "/community.html");
    await page.waitForFunction(() => window.phragPhotoCheck);
    const t0 = Date.now();
    const results = await page.evaluate(async () => {
      const out = {};
      for (const s of ["spring", "summer", "fall", "winter"]) {
        const blob = await (await fetch(`images/life/${s}.jpg`)).blob();
        out[s] = await window.phragPhotoCheck.scoreBlob(blob, 120000);
      }
      return out;
    });
    const secs = ((Date.now() - t0) / 1000).toFixed(1);
    ok("Real model: all four life-stage photos pass the check", Object.values(results).every((r) => r && r.verdict === "ok"),
      JSON.stringify(results) + ` (${secs}s including the download)`);
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  console.log(failed ? `${failed} FAILED` : "All checks passed.");
  process.exit(failed ? 1 : 0);
})();
