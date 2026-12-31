// Checks the smaller fixes left over from the December 2026 QA pass (see docs/evidence/qa-leftovers.md):
// Neighborhood reporting without browser pop-ups, comment panels staying open, restoring a comment
// whose photo is hidden, photo dates, sign-in links; the 404 page's account button; pinning the map
// center from the keyboard, Space on map buttons, the "Your sighting" label, demo rounding; the
// review tabs' scroll hint; photo boxes while editing; and the grazing sources in the Sources list.
// Demo mode only (config.js is replaced). Run as in docs/testing.md.
const { chromium } = require("playwright");
// The map panel folds most of its sections (simpler map, Dec 2026): open the one holding a control first.
const unfold = (pg, sel) => pg.evaluate((s) => { const d = document.querySelector(s); const f = d && d.closest("details"); if (f) f.open = true; }, sel);
const SP = process.env.OUT_DIR || "/tmp";
const URL = process.env.TARGET_URL || "http://localhost:8000";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };

const PX = "data:image/svg+xml;utf8," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300"><rect width="400" height="300" fill="#7a9"/></svg>');
// A real 1×1 PNG, for the photo picker.
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const seedPost = (o) => Object.assign({ id: "p1", created_at: "2026-11-01T12:00:00Z", user_id: "other-user", author_name: "Neighbor",
  lat: 40.5, lng: -111.9, precise: false, taken_on: "2026-10-30", id_guess: "invasive", caption: "Reeds by the canal",
  image_url: PX, status: "visible", author_is_expert: false }, o);
const seedComment = (o) => Object.assign({ id: "c1", post_id: "p1", created_at: "2026-11-02T12:00:00Z", user_id: "other-user",
  author_name: "Neighbor", body: "Nice find", status: "visible", author_is_expert: false }, o);

async function demoContext(browser, { member = true, width = 1280, height = 900, seed = null } = {}) {
  const opts = { viewport: { width, height }, locale: "en-US", timezoneId: "America/Denver" };
  if (width < 500) { opts.isMobile = true; opts.hasTouch = true; }
  const ctx = await browser.newContext(opts);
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

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const watch = (p) => p.on("pageerror", (e) => errors.push(e.message));

  // 1. Neighborhood, as a moderator.
  {
    const seed = {
      phragPosts: [seedPost({ id: "p1" }), seedPost({ id: "p2", created_at: "2026-11-03T12:00:00Z", caption: "Second patch" })],
      phragComments: [seedComment({})],
    };
    const ctx = await demoContext(browser, { seed });
    const page = await ctx.newPage(); watch(page);
    let dialogs = 0;
    page.on("dialog", (d) => { dialogs++; d.accept(); });
    await page.goto(URL + "/community.html", { waitUntil: "load" });
    await page.waitForTimeout(1200);
    const p1 = page.locator("#post-p1");

    ok("Photo dates look like comment dates (Oct 30, 2026)", /Seen Oct 30, 2026 ·/.test(await p1.locator(".meta").first().innerText()));

    await p1.locator(".actions button", { hasText: "Report" }).click();
    const form = p1.locator(".report-form");
    ok("Report opens a small form under the photo, with no browser pop-up",
      await form.isVisible() && dialogs === 0 && await page.evaluate(() => document.activeElement.matches(".report-form textarea")));
    await form.locator("button[type=submit]").click();
    ok("Report: sending a blank reason says why", /few words/.test(await form.innerText()));
    await form.locator("textarea").fill("Shows a house number");
    await form.locator("button[type=submit]").click();
    await page.waitForTimeout(200);
    const flags = await page.evaluate(() => JSON.parse(localStorage.getItem("phragFlags") || "[]"));
    ok("Report: sending says thank you and saves the reason", /Thank you/.test(await form.innerText()) && flags.length === 1 && flags[0].reason === "Shows a house number");
    await page.waitForTimeout(6200);
    await p1.locator(".actions button", { hasText: "Report" }).first().click();
    await p1.locator(".report-form textarea").fill("again");
    await p1.locator(".report-form button[type=submit]").click();
    await page.waitForTimeout(200);
    ok("Report: reporting twice says so in the form", /already reported/.test(await p1.locator(".report-form").innerText()) && dialogs === 0);
    await p1.locator(".report-form textarea").press("Escape");
    ok("Report: Escape closes the form", await p1.locator(".report-form").count() === 0);

    // Open p1's comments, then hide the other photo: p1's comments must stay open.
    await p1.locator(".actions button", { hasText: "Comments" }).click();
    await page.waitForTimeout(300);
    await page.locator("#post-p2 .actions button", { hasText: "Hide" }).click();
    await page.waitForTimeout(600);
    ok("Hiding another photo keeps open comment panels open", await page.locator("#post-p1 .comments").isVisible()
      && /Nice find/.test(await page.locator("#post-p1 .comments").innerText()));

    // Hide the comment, then its photo; restoring only the comment must say the photo is still hidden.
    await page.locator("#post-p1 .comment .actions button", { hasText: "Hide" }).click();
    await page.waitForTimeout(400);
    await page.locator("#post-p1 .actions button", { hasText: "Hide" }).first().click();
    await page.waitForTimeout(600);
    await page.click("#hidden-panel summary");
    const row = page.locator(".hidden-item", { hasText: "Nice find" });
    await row.locator("button", { hasText: "Restore" }).click();
    await page.waitForTimeout(600);
    ok("Restoring a comment whose photo is hidden says the photo is still hidden",
      /photo is still hidden/.test(await page.locator("#hidden-msg").innerText()));
    await page.locator(".hidden-item", { hasText: "Reeds by the canal" }).locator("button", { hasText: "Restore" }).click();
    await page.waitForTimeout(600);
    ok("Restoring a photo says so", /Photo restored/.test(await page.locator("#hidden-msg").innerText()));
    await ctx.close();
  }

  // 2. Neighborhood and Members page, signed out.
  {
    const ctx = await demoContext(browser, { member: false, seed: { phragPosts: [seedPost({})], phragComments: [seedComment({})] } });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/community.html", { waitUntil: "load" });
    await page.waitForTimeout(1200);
    await page.click("#signin-link");
    await page.waitForTimeout(200);
    ok("Neighborhood: \"Sign in to share or comment\" opens the sign-in panel here",
      page.url().includes("community.html") && await page.locator("#signin-bar").isVisible()
      && await page.evaluate(() => document.activeElement === document.querySelector("#signin-bar input")));
    await page.click(".signin-close");
    await page.locator("#post-p1 .actions button", { hasText: "Comments" }).click();
    await page.waitForTimeout(300);
    await page.locator("#post-p1 .comments a", { hasText: "Sign in" }).click();
    await page.waitForTimeout(200);
    ok("Neighborhood: \"Sign in to comment\" opens the same panel", page.url().includes("community.html") && await page.locator("#signin-bar").isVisible());

    await page.goto(URL + "/login.html", { waitUntil: "load" });
    await page.waitForTimeout(500);
    const text = await page.locator("main").innerText();
    ok("Members page is worded for everyone, not just the team", /^Sign in$/m.test(await page.locator("h1").innerText()) && /Anyone can sign in/.test(text));

    await page.goto(URL + "/no-such-page", { waitUntil: "load" }).catch(() => {});
    await page.goto(URL + "/404.html", { waitUntil: "load" });
    ok("404 page says Sign in when signed out", (await page.locator(".nav-account").innerText()).trim() === "Sign in");
    await page.evaluate(() => localStorage.setItem("phragDemoMember", "1"));
    await page.reload({ waitUntil: "load" });
    ok("404 page says My account when signed in (demo)", (await page.locator(".nav-account").innerText()).trim() === "My account");
    await page.evaluate(() => { localStorage.removeItem("phragDemoMember"); localStorage.setItem("sb-abc-auth-token", "{}"); });
    await page.reload({ waitUntil: "load" });
    ok("404 page says My account when signed in (Supabase)", (await page.locator(".nav-account").innerText()).trim() === "My account");
    await ctx.close();
  }

  // 3. Map: keyboard pin, Space on zoom, the label, demo rounding.
  {
    const seed = { phragReports: [{ id: "r1", lat: 40.76543, lng: -111.89123, observed_on: "2026-11-20", patch_size: "small",
      id_guess: "invasive", notes: "", status: "unverified", created_at: "2026-11-20T18:00:00Z" }] };
    const ctx = await demoContext(browser, { seed });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/map.html", { waitUntil: "load" });
    await page.waitForTimeout(2500);

    const shown = await page.evaluate(() => {
      const out = [];
      for (const x of markers) if (x.site.startsWith("report-")) out.push(x.m.getLatLng());
      return out;
    });
    ok("Demo mode rounds report locations like the live map (about 1 km)", shown.length === 1 && shown[0].lat === 40.77 && shown[0].lng === -111.89, JSON.stringify(shown));

    await page.focus(".leaflet-control-zoom-in");
    const z0 = await page.evaluate(() => map.getZoom());
    await page.keyboard.press("Space");
    await page.waitForFunction((z) => map.getZoom() !== z, z0, { timeout: 5000 }).catch(() => {});
    ok("Space presses the map's zoom button", await page.evaluate(() => map.getZoom()) === z0 + 1);

    await page.click("#pick-btn");
    await page.focus("#center-btn");
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    const at = await page.evaluate(() => {
      const c = map.getCenter(), pin = document.querySelector(".leaflet-marker-icon.report-pin");
      return { pin: !!pin, info: document.getElementById("pick-info").textContent, c };
    });
    ok("Report form: \"Pin the center of the map\" places the pin with the keyboard", at.pin && /center of the map/.test(at.info));
    const m = await page.evaluate(() => {
      const r = (s) => document.querySelector(s).getBoundingClientRect();
      const pin = r(".leaflet-marker-icon.report-pin"), tip = r(".report-pin-label");
      return { gap: pin.top - tip.bottom, dx: (tip.left + tip.width / 2) - (pin.left + pin.width / 2) };
    });
    ok("\"Your sighting\" label sits just above the pin, centered", m.gap >= 4 && m.gap <= 12 && Math.abs(m.dx) <= 2, JSON.stringify(m));
    const pinBox = await page.locator(".leaflet-marker-icon.report-pin").boundingBox();
    await page.screenshot({ path: `${SP}/map-pin-label.png`, clip: { x: pinBox.x - 90, y: pinBox.y - 60, width: 205, height: 115 } });

    await page.click("#cancel-btn");
    await unfold(page, "#herd-btn");
    await page.click("#herd-btn");
    await page.click("#herd-center-btn");
    await page.waitForTimeout(200);
    ok("Herd form: \"Pin the center of the map\" places the herd", /^Herd at /.test(await page.locator("#herd-pick-info").innerText()));
    await ctx.close();
  }

  // 4. Review dashboard on a narrow phone: the tabs show there are more to the side.
  {
    const ctx = await demoContext(browser, { width: 320, height: 700 });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/review.html", { waitUntil: "load" });
    await page.waitForTimeout(1200);
    const st = () => page.evaluate(() => {
      const t = document.querySelector(".rv-tabs");
      return { over: t.scrollWidth > t.clientWidth + 1, right: t.classList.contains("more-right"), left: t.classList.contains("more-left") };
    });
    const a = await st();
    ok("Review tabs: the right edge fades when more tabs are off to the side", a.over ? a.right && !a.left : !a.right && !a.left, JSON.stringify(a));
    await page.screenshot({ path: `${SP}/review-tabs-phone.png`, clip: { x: 0, y: (await page.locator(".rv-tabs").boundingBox()).y - 10, width: 320, height: 70 } });
    await page.evaluate(() => { const t = document.querySelector(".rv-tabs"); t.scrollLeft = t.scrollWidth; });
    await page.waitForTimeout(200);
    const b = await st();
    ok("Review tabs: scrolled to the end, the left edge fades instead", b.over ? b.left && !b.right : !b.left, JSON.stringify(b));
    await ctx.close();
  }

  // 5. Home page: photo boxes while editing, the description nudge, and the Sources list.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    const prompts = [];
    page.on("dialog", (d) => { prompts.push(d.message()); d.type() === "prompt" ? d.accept("") : d.accept(); });
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await page.waitForTimeout(800);

    const sources = page.locator("#sources");
    ok("Sources list includes the three grazing sources", /Does grazing work/.test(await sources.innerText())
      && await sources.locator("ol.sources").nth(1).locator("li").count() === 3
      && /Cattle Grazing for Invasive Phragmites/.test(await sources.innerText()));

    ok("Photo boxes are not buttons before editing", await page.getAttribute("[data-edit-img=problem-photo]", "role") === null);
    await page.locator(".cms-bar button.cms-primary:visible").first().click();
    const fig = page.locator("[data-edit-img=problem-photo]");
    ok("While editing, a photo box is a labelled button for screen readers",
      await fig.getAttribute("role") === "button" && await fig.getAttribute("aria-label") === "Add a photo: Phragmites growing in Utah");

    const chooser = page.waitForEvent("filechooser");
    await fig.focus();
    await page.keyboard.press("Enter");
    await (await chooser).setFiles({ name: "p.png", mimeType: "image/png", buffer: PNG });
    await page.waitForTimeout(800);
    const status = await page.locator(".cms-bar [role=status]").innerText();
    ok("A blank photo description asks once more, then says it has none",
      prompts.length === 2 && /screen readers/.test(prompts[1]) && /no description/.test(status), JSON.stringify({ prompts: prompts.length, status }));
    ok("After choosing a photo the box says Change photo", /^Change photo/.test(await fig.getAttribute("aria-label")));

    await page.locator(".cms-bar button", { hasText: "Cancel" }).click();
    await page.waitForTimeout(300);
    ok("After editing, photo boxes are plain again", await fig.getAttribute("role") === null && await fig.getAttribute("tabindex") === null);
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors.join(" / "));
  await browser.close();
  console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
  process.exit(failed ? 1 : 0);
})();
