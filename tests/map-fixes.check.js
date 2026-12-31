// Checks the Map and review fixes from the December 2026 QA pass (see docs/evidence/map-qa.md):
// Utah dates on Utah evenings, CSV longitudes kept as numbers, compass direction, two experts
// deciding the same report, Escape only closing the form it was pressed in, location outside Utah,
// phone scrolling, long text wrapping, wrong photo files, bad share links, the stats line after
// adding a herd, short searches, unknown sizes, and review-dashboard keyboard focus.
// Demo mode only (config.js is replaced). Run as in docs/testing.md.
const { chromium } = require("playwright");
// The map panel folds most of its sections (simpler map, Dec 2026): open the one holding a control first.
const unfold = (pg, sel) => pg.evaluate((s) => { const d = document.querySelector(s); const f = d && d.closest("details"); if (f) f.open = true; }, sel);
const fs = require("fs");
const SP = process.env.OUT_DIR || "/tmp";
const URL = process.env.TARGET_URL || "http://localhost:8000";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };

const UTAH_EVENING = new Date("2026-12-09T03:30:00Z");   // Dec 8 2026, 8:30pm in Utah
const report = (o) => Object.assign({ id: "u1", lat: 40.76, lng: -111.89, observed_on: "2026-11-20", patch_size: "small",
  id_guess: "invasive", notes: "By the canal", status: "unverified", created_at: "2026-11-20T18:00:00Z" }, o);

async function demoContext(browser, { expert = true, width = 1280, height = 900, seed = null, geo = null } = {}) {
  const opts = { viewport: { width, height }, timezoneId: "America/Denver", acceptDownloads: true };
  if (geo) { opts.geolocation = geo; opts.permissions = ["geolocation"]; }
  if (width < 500) { opts.isMobile = true; opts.hasTouch = true; }
  const ctx = await browser.newContext(opts);
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript(([m, s]) => {
    try {
      if (m) localStorage.setItem("phragDemoMember", "1");
      if (s && !sessionStorage.getItem("seeded")) { for (const k in s) localStorage.setItem(k, JSON.stringify(s[k])); sessionStorage.setItem("seeded", "1"); }
    } catch (e) {}
  }, [expert, seed]);
  return ctx;
}
const open = async (ctx, path = "/map.html") => { const p = await ctx.newPage(); await p.goto(URL + path, { waitUntil: "load" }); await p.waitForTimeout(2500); return p; };
const inUtah = (c) => c.lat > 36.9 && c.lat < 42.1 && c.lng > -114.1 && c.lng < -108.9;

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const watch = (p) => p.on("pageerror", (e) => errors.push(e.message));

  // 1. Desktop, as an expert: dates, CSV, compass, short search, Escape, wrong photo, herd stats, layout.
  {
    const seed = { phragReports: [report({ id: "u2", patch_size: "weird", notes: "x".repeat(400) })] };
    const ctx = await demoContext(browser, { seed });
    const page = await ctx.newPage(); watch(page);
    await page.clock.setFixedTime(UTAH_EVENING);
    await page.goto(URL + "/map.html", { waitUntil: "load" });
    await page.waitForTimeout(2500);

    await page.click("#pick-btn");
    ok("Report form: date is today in Utah on a Utah evening", await page.inputValue("#report-form [name=observed_on]") === "2026-12-08");

    await page.setInputFiles("#report-form [name=photo]", { name: "notes.jpg", mimeType: "text/plain", buffer: Buffer.from("not a photo") });
    await page.waitForTimeout(200);
    ok("Report form: a non-image file is refused straight away", await page.locator("#report-preview").isHidden() && /JPG, PNG or WebP/.test(await page.locator("#form-msg").innerText()));
    await page.setInputFiles("#report-form [name=photo]", { name: "empty.jpg", mimeType: "image/jpeg", buffer: Buffer.alloc(0) });
    await page.waitForTimeout(200);
    ok("Report form: an empty photo file is refused straight away", /empty/.test(await page.locator("#form-msg").innerText()));

    // Place a pin by clicking the map, then press Escape in the search box: the form must stay.
    const box = await page.locator("#map").boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.fill("#search-input", "ab");
    await page.press("#search-input", "Enter");
    await page.waitForTimeout(200);
    ok("Search: a too-short search says why", /at least 3 letters/.test(await page.locator("#search-results").innerText()));
    await page.press("#search-input", "Escape");
    await page.waitForTimeout(200);
    ok("Escape in the search box keeps the report form and its pin",
      await page.locator("#report-form").isVisible() && await page.evaluate(() => !!document.querySelector(".report-pin")));
    await page.focus("#report-form [name=observed_on]");
    await page.keyboard.press("Escape");
    await page.waitForTimeout(200);
    ok("Escape inside the report form closes it and removes the pin",
      await page.locator("#report-form").isHidden() && await page.evaluate(() => !document.querySelector(".report-pin")));

    await unfold(page, "#herd-btn");
    await page.click("#herd-btn");
    ok("Herd form: date is today in Utah on a Utah evening", await page.inputValue("#herd-form [name=seen_on]") === "2026-12-08");
    await page.fill("#herd-form [name=name]", "North pasture");
    await page.mouse.click(box.x + box.width / 2 + 40, box.y + box.height / 2);
    await page.click("#herd-form [type=submit]");
    await page.waitForTimeout(800);
    ok("Stats line counts a new herd without a reload", /1 cow herd/.test(await page.locator("#stats").innerText()));

    await page.evaluate(() => { document.querySelector(".panel-fold").open = true; });   // "Share and download" fold
    await unfold(page, "#dl-csv");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#dl-csv")]);
    const csv = fs.readFileSync(await dl.path(), "utf8").trim().split(/\r?\n/);
    const head = csv[0].replace(/^﻿/, "").split(",");
    const lngCol = head.indexOf("lng");
    const quoted = csv.slice(1).filter((l) => l.split(",")[lngCol].startsWith("'")).length;
    ok("CSV download: longitudes stay numbers (no apostrophe)", lngCol >= 0 && quoted === 0 && csv.length > 100, `${quoted} of ${csv.length - 1} rows quoted`);

    await page.click("[title='Rotate right']");
    await page.waitForTimeout(600);
    const compass = await page.evaluate(() => {
      const a = map.latLngToContainerPoint([40, -111.9]), n = map.latLngToContainerPoint([41, -111.9]);
      const north = Math.round(Math.atan2(n.x - a.x, -(n.y - a.y)) * 180 / Math.PI);
      const m = /rotate\((-?[\d.]+)deg\)/.exec(document.querySelector(".compass-needle").style.transform);
      return { north, needle: m ? Math.round(+m[1]) : null };
    });
    ok("Compass: after rotating, the needle points where north is on screen", compass.needle === compass.north, JSON.stringify(compass));
    await page.click("[title='Compass: tap to point north up']");

    const size = await page.locator("#queue .queue-item").first().innerText();
    ok("Expert queue: an unknown size is shown instead of 'undefined'", !/undefined/.test(size) && /weird/.test(size));
    const wrap = await page.evaluate(() => getComputedStyle(document.querySelector(".queue-item")).overflowWrap);
    ok("Long text wraps in popups, herd cards and the queue", wrap === "anywhere", wrap);
    const line = await page.evaluate(() => getComputedStyle(document.getElementById("expert-section")).borderTopWidth);
    ok("Expert verification has its own gap and line", line === "1px", line);
    const label = await page.locator("#queue .queue-item input[type=text]").first().getAttribute("aria-label");
    ok("Expert queue: the note box has a label", !!label, label);
    await ctx.close();
  }

  // 2. Two experts, one report: the second decision is refused, not silently applied.
  {
    const ctx = await demoContext(browser, { seed: { phragReports: [report()] } });
    const a = await open(ctx); watch(a);
    const b = await open(ctx); watch(b);
    await b.locator("#queue .queue-item button", { hasText: "Reject" }).click();
    await b.waitForTimeout(500);
    await a.locator("#queue .queue-item button", { hasText: "Verify" }).click();
    await a.waitForTimeout(800);
    const status = await a.evaluate(() => JSON.parse(localStorage.getItem("phragReports"))[0].status);
    const hint = await a.evaluate(() => document.body.innerText.includes("Another expert already changed this report"));
    ok("Two experts: a stale Verify doesn't overwrite the other expert's Reject", status === "rejected" && hint, status);
    await ctx.close();
  }

  // 3. Location outside Utah, and share links with bad values.
  {
    const ctx = await demoContext(browser, { expert: false, geo: { latitude: 48.85, longitude: 2.35 } });
    const page = await open(ctx); watch(page);
    await page.click("#pick-btn");
    await page.click("#gps-btn");
    await page.waitForTimeout(800);
    const c = await page.evaluate(() => map.getCenter());
    ok("Use my current location outside Utah: map stays on Utah", inUtah(c), `${c.lat.toFixed(2)}, ${c.lng.toFixed(2)}`);
    await page.goto(URL + "/map.html?lat=&lng=&zoom=13", { waitUntil: "load" });
    await page.waitForTimeout(1500);
    const c2 = await page.evaluate(() => map.getCenter());
    ok("Share link with empty values: map opens on Utah, not 0,0", inUtah(c2), `${c2.lat.toFixed(2)}, ${c2.lng.toFixed(2)}`);
    await ctx.close();
  }

  // 4. Phone: Place a pin and Show scroll the map into view below the header.
  {
    const ctx = await demoContext(browser, { width: 375, height: 740, seed: { phragReports: [report()] } });
    const page = await open(ctx); watch(page);
    await page.click("#pick-btn");
    await page.waitForTimeout(1200);
    const top = await page.evaluate(() => document.getElementById("map-wrap").getBoundingClientRect().top);
    ok("Phone: Place a pin scrolls the map to just below the header", top >= 59 && top < 120, `map top ${Math.round(top)}`);
    await page.click("#cancel-btn");
    await page.locator("#queue .queue-item button", { hasText: "Show" }).scrollIntoViewIfNeeded();
    await page.locator("#queue .queue-item button", { hasText: "Show" }).click();
    await page.waitForTimeout(1200);
    const r = await page.evaluate(() => { const b = document.getElementById("map-wrap").getBoundingClientRect(); return { top: b.top, bottom: b.bottom }; });
    ok("Phone: Show in the expert list scrolls up to the map", r.bottom > 200 && r.top < 400, JSON.stringify(r));
    await page.screenshot({ path: `${SP}/map-phone-show.png` });
    await ctx.close();
  }

  // 5. Review dashboard: keyboard focus stays on the list, arrows move between tabs.
  {
    const seed = { phragReports: [report({ id: "r1" }), report({ id: "r2", observed_on: "2026-11-21" }), report({ id: "r3", status: "verified" })] };
    const ctx = await demoContext(browser, { seed });
    const page = await open(ctx, "/review.html"); watch(page);
    await page.locator("#list .rv-row button").first().focus();
    await page.keyboard.press("Enter");
    await page.waitForTimeout(300);
    await page.keyboard.press("j");
    await page.waitForTimeout(300);
    const where = await page.evaluate(() => document.activeElement.closest("#list") ? "list" : document.activeElement.tagName);
    ok("Review: keyboard focus stays in the list after it redraws", where === "list", where);
    await page.focus("[data-tab=unverified]");
    await page.keyboard.press("ArrowRight");
    await page.waitForTimeout(300);
    const sel = await page.evaluate(() => document.activeElement.dataset.tab + "/" + document.activeElement.getAttribute("aria-selected"));
    ok("Review: the right arrow moves to the next tab", sel === "verified/true", sel);
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors[0] || "");
  await browser.close();
  console.log(failed ? `${failed} check(s) failed` : "All checks passed");
  process.exitCode = failed ? 1 : 0;
})();
