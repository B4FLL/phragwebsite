// Checks the Neighborhood fixes from the December 2026 QA pass (see docs/evidence/neighborhood-qa.md):
// photo date read from the picture, today's date in Utah (not UTC), blank names/comments refused,
// wrong files refused before a broken preview, short address searches explained, Escape closes the
// composer, labelled comment fields, hiding/deleting a comment asks first and updates the Hidden
// items count, long words wrap, a linked photo isn't under the header, no "0 of 0 photos", and the
// Members page messages. Demo mode only (config.js is replaced). Run as in docs/testing.md.
const { chromium } = require("playwright");
const SP = process.env.OUT_DIR || "/tmp";
const URL = process.env.TARGET_URL || "http://localhost:8000";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };

// Dec 8 2026, 8:30pm in Utah (already Dec 9 in UTC).
const UTAH_EVENING = new Date("2026-12-09T03:30:00Z");
const PX = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#7a9"/></svg>');
const LONG = "https://example.org/" + "a".repeat(300);
const seedPost = (o) => Object.assign({ id: "p1", created_at: "2026-11-01T12:00:00Z", user_id: "other-user", author_name: "Neighbor",
  lat: 40.5, lng: -111.9, precise: false, taken_on: "2026-10-30", id_guess: "invasive", caption: "Reeds by the canal",
  image_url: PX, status: "visible", author_is_expert: false }, o);

async function demoContext(browser, { member = true, width = 1280, seed = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, timezoneId: "America/Denver" });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript(([m, s]) => {
    try {
      if (m) localStorage.setItem("phragDemoMember", "1");
      if (s && !sessionStorage.getItem("seeded")) { for (const k in s) localStorage.setItem(k, JSON.stringify(s[k])); sessionStorage.setItem("seeded", "1"); }
    } catch (e) {}
  }, [member, seed]);
  return ctx;
}

// A small real JPEG carrying an EXIF date and GPS position (big-endian TIFF inside an APP1 segment).
function addExif(jpeg, lat, lng, dateStr) {
  const rat = (arr) => { const b = Buffer.alloc(arr.length * 8); arr.forEach(([n, d], i) => { b.writeUInt32BE(n, i * 8); b.writeUInt32BE(d, i * 8 + 4); }); return b; };
  const dms = (v) => { v = Math.abs(v); const d = Math.floor(v); const mF = (v - d) * 60; const m = Math.floor(mF); return [[d, 1], [m, 1], [Math.round((mF - m) * 60000), 1000]]; };
  const date = Buffer.from(dateStr + "\0", "ascii");
  const offDate = 110, offLat = offDate + date.length, offLng = offLat + 24;
  const t = Buffer.alloc(offLng + 24);
  t.write("MM", 0, "ascii"); t.writeUInt16BE(42, 2); t.writeUInt32BE(8, 4);
  let p = 8;
  const entry = (tag, type, count, val) => {
    t.writeUInt16BE(tag, p); t.writeUInt16BE(type, p + 2); t.writeUInt32BE(count, p + 4);
    if (type === 2 && count <= 4) t.write(val, p + 8, "ascii"); else t.writeUInt32BE(val, p + 8);
    p += 12;
  };
  t.writeUInt16BE(2, p); p += 2; entry(0x8769, 4, 1, 38); entry(0x8825, 4, 1, 56); t.writeUInt32BE(0, p); p += 4;
  t.writeUInt16BE(1, p); p += 2; entry(0x9003, 2, date.length, offDate); t.writeUInt32BE(0, p); p += 4;
  t.writeUInt16BE(4, p); p += 2;
  entry(0x0001, 2, 2, lat >= 0 ? "N\0" : "S\0"); entry(0x0002, 5, 3, offLat);
  entry(0x0003, 2, 2, lng >= 0 ? "E\0" : "W\0"); entry(0x0004, 5, 3, offLng);
  t.writeUInt32BE(0, p);
  date.copy(t, offDate); rat(dms(lat)).copy(t, offLat); rat(dms(lng)).copy(t, offLng);
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "binary"), t]);
  const seg = Buffer.alloc(4); seg[0] = 0xff; seg[1] = 0xe1; seg.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([jpeg.slice(0, 2), seg, payload, jpeg.slice(2)]);
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];

  // 1. Composer: date, photo date, wrong file, blank name, short search, Escape.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.clock.setFixedTime(UTAH_EVENING);
    await page.goto(URL + "/community.html", { waitUntil: "load" });
    await page.click("#share-btn");
    await page.waitForTimeout(400);
    const date = await page.inputValue("[name=taken_on]");
    const max = await page.getAttribute("[name=taken_on]", "max");
    ok("Composer: date is today in Utah on a Utah evening", date === "2026-12-08" && max === "2026-12-08", `${date} max ${max}`);
    ok("Composer: opening it moves focus to the photo field", await page.evaluate(() => document.activeElement && document.activeElement.name === "photo"));

    await page.setInputFiles("[name=photo]", { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") });
    await page.waitForTimeout(200);
    ok("Composer: a non-image file shows a message, not a broken preview",
      await page.locator("#preview").isHidden() && /JPG, PNG or WebP/.test(await page.locator("#post-msg").innerText()));

    const b64 = await page.evaluate(() => new Promise((res) => {
      const c = document.createElement("canvas"); c.width = 320; c.height = 240;
      const x = c.getContext("2d"); x.fillStyle = "#6a8"; x.fillRect(0, 0, 320, 240);
      c.toBlob((b) => { const r = new FileReader(); r.onload = () => res(r.result.split(",")[1]); r.readAsDataURL(b); }, "image/jpeg", 0.9);
    }));
    const jpeg = addExif(Buffer.from(b64, "base64"), 40.5, -111.9, "2026:06:15 10:30:00");
    const consoleErrors = [];
    page.on("console", (m) => { if (m.type() === "error") consoleErrors.push(m.text()); });
    await page.setInputFiles("[name=photo]", { name: "reeds.jpg", mimeType: "image/jpeg", buffer: jpeg });
    await page.waitForTimeout(1200);
    const exifDate = await page.inputValue("[name=taken_on]");
    ok("Composer: the date the photo was taken is read from it", exifDate === "2026-06-15", exifDate);
    ok("Composer: reading the photo logs no error", consoleErrors.length === 0, consoleErrors[0] || "");
    ok("Composer: the photo's location places the pin", /Location read from your photo/.test(await page.locator("#loc-info").innerText()));

    await page.fill("[name=author_name]", "   ");
    await page.click("#post-form [type=submit]");
    await page.waitForTimeout(300);
    ok("Composer: a name of only spaces is refused with a reason", /type the name/.test(await page.locator("#post-msg").innerText()), await page.locator("#post-msg").innerText());
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("phragPosts") || "[]").length);
    ok("Composer: nothing was posted", stored === 0);

    await page.fill("#addr-input", "ab");
    await page.click("#addr-btn");
    await page.waitForTimeout(200);
    ok("Composer: a too-short address search says why", /at least 3 letters/.test(await page.locator("#addr-results").innerText()));

    await page.focus("[name=author_name]");
    await page.keyboard.press("Escape");   // first Escape closes the results list
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    const closed = await page.evaluate(() => document.querySelector("#share-btn") === document.activeElement);
    ok("Composer: Escape closes it and returns to Share a photo", closed && await page.locator("[name=photo]").isHidden());
    await ctx.close();
  }

  // 2. Comments and moderation, with a long-word post at phone width.
  {
    const seed = {
      phragPosts: [seedPost({ caption: LONG, author_name: "N".repeat(60) })],
      phragComments: [{ id: "c1", post_id: "p1", created_at: "2026-11-02T12:00:00Z", user_id: "other-user", author_name: "Neighbor", body: "Nice find", status: "visible", author_is_expert: false }],
    };
    const ctx = await demoContext(browser, { width: 375, seed });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    const dialogs = [];
    let answer = true;
    page.on("dialog", async (d) => { dialogs.push(d.message()); answer ? await d.accept() : await d.dismiss(); });
    await page.goto(URL + "/community.html", { waitUntil: "load" });
    await page.waitForTimeout(800);
    const overflow = await page.evaluate(() => [...document.querySelectorAll(".post-body p, .post-head .who")].some((e) => e.scrollWidth > e.clientWidth + 1));
    ok("Feed: very long words wrap inside the card at 375px", !overflow);
    await page.screenshot({ path: `${SP}/neighborhood-long-words.png` });

    await page.click(".post .actions button >> nth=0");   // Comments (1)
    await page.waitForTimeout(400);
    const labels = await page.evaluate(() => [...document.querySelectorAll(".comment-form input, .comment-form textarea")].map((e) => e.getAttribute("aria-label")));
    ok("Comments: name and comment fields have labels", labels.length === 2 && labels.every(Boolean), JSON.stringify(labels));

    await page.fill(".comment-form input", "   ");
    await page.fill(".comment-form textarea", "   ");
    await page.click(".comment-form [type=submit]");
    await page.waitForTimeout(300);
    const count = await page.evaluate(() => JSON.parse(localStorage.getItem("phragComments")).length);
    ok("Comments: a blank name and comment are refused with a reason", count === 1 && /type your name/.test(await page.locator(".comment-form [role=status]").innerText()));

    await page.fill(".comment-form input", "Me");
    await page.fill(".comment-form textarea", "My own comment");
    await page.click(".comment-form [type=submit]");
    await page.waitForTimeout(400);
    answer = false;
    await page.locator(".comment .actions button.danger").first().click();
    await page.waitForTimeout(300);
    ok("Comments: deleting your own comment asks first, and No keeps it",
      dialogs.includes("Delete your comment?") && (await page.locator(".comment", { hasText: "My own comment" }).count()) === 1);

    answer = true;
    const before = Number(await page.locator("#hidden-count").innerText());
    await page.locator(".comment", { hasText: "Nice find" }).locator("button", { hasText: "Hide" }).click();
    await page.waitForTimeout(500);
    const after = Number(await page.locator("#hidden-count").innerText());
    ok("Moderation: hiding a comment asks first and updates the Hidden items count right away",
      dialogs.includes("Hide this comment from the public?") && after === before + 1, `${before} -> ${after}`);
    await ctx.close();
  }

  // 3. A link to one photo lands below the sticky header.
  {
    const posts = [1, 2, 3, 4, 5].map((i) => seedPost({ id: "p" + i, created_at: `2026-11-0${i}T12:00:00Z` }));
    const ctx = await demoContext(browser, { member: false, seed: { phragPosts: posts } });
    const page = await ctx.newPage();
    await page.goto(URL + "/community.html#post-p1", { waitUntil: "load" });
    await page.waitForTimeout(1000);
    const top = await page.evaluate(() => document.getElementById("post-p1").getBoundingClientRect().top);
    const header = await page.evaluate(() => document.querySelector(".site-header").getBoundingClientRect().bottom);
    ok("Feed: a linked photo starts below the header", top >= header, `post top ${Math.round(top)}, header bottom ${Math.round(header)}`);
    await ctx.close();
  }

  // 4. Empty feed with a filter, and the Members page messages.
  {
    const ctx = await demoContext(browser, { member: false });
    const page = await ctx.newPage();
    await page.goto(URL + "/community.html", { waitUntil: "load" });
    await page.waitForTimeout(500);
    await page.click("[data-guess]:not([data-guess=all])");
    await page.waitForTimeout(200);
    const status = await page.locator("#feed-status").innerText();
    ok("Feed: an empty feed with a filter doesn't say '0 of 0'", !/0 of 0/.test(status), status);

    await page.goto(URL + "/login.html", { waitUntil: "load" });
    await page.waitForTimeout(500);
    ok("Members page: no 'local preview' email note in demo mode", !(await page.locator("text=You're on a local preview").count()));
    await page.locator("#login-form [type=submit]").click();
    await page.click("#demo-btn");
    await page.waitForTimeout(300);
    await page.click("#logout-btn");
    await page.waitForTimeout(300);
    ok("Members page: signing out clears the old message", (await page.locator("#login-msg").innerText()).trim() === "");
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors[0] || "");
  await browser.close();
  console.log(failed ? `${failed} check(s) failed` : "All checks passed");
  process.exitCode = failed ? 1 : 0;
})();
