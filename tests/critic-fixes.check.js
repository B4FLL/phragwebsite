// Checks the fixes for the critical review of December 2026 (see docs/evidence/critic-fixes.md):
// review-dashboard keys acting on the focused report, phone Back, plural wording; the map when
// unpkg is blocked; placing a pin on top of record dots; Utah's real shape; oldest date; all
// filters off; the stats line; PNG photos in Neighborhood; number boxes; and layout fixes
// (diagram labels, expert placeholders, popups, the phone editor bar).
// Demo mode only (config.js is replaced). The Spanish check needs internet (Google Translate).
// Run as in docs/testing.md.
const { chromium } = require("playwright");
const SP = process.env.OUT_DIR || "/tmp";
const URL = process.env.TARGET_URL || "http://localhost:8000";
const host = new globalThis.URL(URL).hostname;
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };

const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==", "base64");
const report = (o) => Object.assign({ id: "r1", lat: 40.76, lng: -111.89, observed_on: "2026-11-20", patch_size: "small",
  id_guess: "invasive", notes: "first", status: "unverified", created_at: "2026-11-20T18:00:00Z" }, o);

async function demoContext(browser, { member = true, width = 1280, height = 900, seed = null, block = [], lang = null } = {}) {
  const opts = { viewport: { width, height }, locale: "en-US", timezoneId: "America/Denver" };
  if (width < 500) { opts.isMobile = true; opts.hasTouch = true; }
  const ctx = await browser.newContext(opts);
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  for (const b of block) await ctx.route(b, (r) => r.abort());
  await ctx.addInitScript(([m, s]) => {
    try {
      if (m) localStorage.setItem("phragDemoMember", "1");
      if (s && !sessionStorage.getItem("seeded")) { for (const k in s) localStorage.setItem(k, JSON.stringify(s[k])); sessionStorage.setItem("seeded", "1"); }
    } catch (e) {}
  }, [member, seed]);
  if (lang) await ctx.addCookies([{ name: "googtrans", value: "/en/" + lang, domain: host, path: "/" }]);
  return ctx;
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const watch = (p) => p.on("pageerror", (e) => errors.push(e.message));
  const three = [report({ id: "r1", notes: "first" }), report({ id: "r2", notes: "second", lat: 40.5 }), report({ id: "r3", notes: "third", lat: 40.3 })];

  // 1. Review dashboard: keys act on the focused report; plural wording.
  {
    const ctx = await demoContext(browser, { seed: { phragReports: three } });
    const page = await ctx.newPage(); watch(page);
    const dialogs = [];
    page.on("dialog", (d) => { dialogs.push(d.message()); d.accept(); });
    await page.goto(URL + "/review.html", { waitUntil: "load" });
    await page.waitForTimeout(1500);
    await page.locator(".rv-row button", { hasText: "first" }).first().click();
    await page.waitForTimeout(200);
    const third = page.locator(".rv-row", { hasText: "third" });
    await third.locator("button").focus();
    await page.waitForTimeout(200);
    ok("Review: tabbing to a report shows it", /third/.test(await page.locator("#detail").innerText()));
    await page.keyboard.press("v");
    await page.waitForTimeout(500);
    const st = await page.evaluate(() => Object.fromEntries(JSON.parse(localStorage.getItem("phragReports")).map((r) => [r.notes, r.status])));
    ok("Review: V verifies the focused report, not the one highlighted before", st.third === "verified" && st.first === "unverified", JSON.stringify(st));

    await page.locator(".rv-row", { hasText: "second" }).locator("input[type=checkbox]").check();
    await page.click("[data-bulk=verified]");
    await page.waitForTimeout(300);
    ok("Review: bulk question says \"1 report\", not \"1 reports\"", dialogs.some((m) => /^Verify 1 report\?/.test(m)), JSON.stringify(dialogs));
    await ctx.close();
  }

  // 2. Review on a phone: Back closes the report instead of leaving the dashboard.
  {
    const ctx = await demoContext(browser, { width: 375, height: 740, seed: { phragReports: three } });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/map.html", { waitUntil: "load" });
    await page.goto(URL + "/review.html", { waitUntil: "load" });
    await page.waitForTimeout(1500);
    await page.locator(".rv-row button", { hasText: "second" }).click();
    await page.waitForTimeout(300);
    const opened = await page.locator("#detail.open").isVisible();
    await page.goBack();
    await page.waitForTimeout(400);
    ok("Review (phone): Back closes the open report and stays on the dashboard",
      opened && page.url().includes("review.html") && !(await page.locator("#detail.open").count()));
    await page.locator(".rv-row button", { hasText: "second" }).click();
    await page.waitForTimeout(300);
    await page.click("#back-btn");
    await page.waitForTimeout(400);
    await page.goBack();
    await page.waitForTimeout(600);
    ok("Review (phone): after the report's own Back button, browser Back leaves normally", page.url().includes("map.html"));
    const box = await page.evaluate(() => 0);
    await ctx.close();
  }

  // 3. Map: dense dots, the pin, Utah's shape, oldest date, stats, filters, popups.
  {
    const ctx = await demoContext(browser, { seed: { phragReports: [report({ id: "r9", notes: "x".repeat(900) })] } });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/map.html", { waitUntil: "load" });
    await page.waitForTimeout(2500);

    const stats = await page.locator("#stats").innerText();
    ok("Stats line reads as a sentence (no ISO date, no \"+ 0\")",
      /public records from iNaturalist and GBIF \(updated [A-Z][a-z]{2} \d+, \d{4}\)/.test(stats) && !/\+/.test(stats) && /1 community report/.test(stats), stats);

    // Click the report's own dot: before, this opened its popup; now it places the pin there.
    await page.click("#pick-btn");
    const dot = await page.evaluate(() => { map.setView([40.76, -111.89], 9, { animate: false }); const p = map.latLngToContainerPoint([40.76, -111.89]); return p; });
    await page.waitForTimeout(500);
    const mb = await page.locator("#map").boundingBox();
    await page.mouse.click(mb.x + dot.x, mb.y + dot.y);
    await page.waitForTimeout(300);
    ok("Placing a pin: a click on a record dot places the pin instead of opening a popup",
      await page.evaluate(() => !!document.querySelector(".leaflet-marker-icon.report-pin") && !document.querySelector(".leaflet-popup")));
    const pinBox = await page.locator(".leaflet-marker-icon.report-pin").boundingBox();
    await page.mouse.click(pinBox.x + pinBox.width / 2, pinBox.y + pinBox.height / 2);
    await page.waitForTimeout(300);
    ok("Placing a pin: clicking the pin no longer deletes it", await page.locator(".leaflet-marker-icon.report-pin").count() === 1);
    ok("Report form: dates before 2000 are refused", await page.getAttribute("#report-form [name=observed_on]", "min") === "2000-01-01");

    const shape = await page.evaluate(() => [[41.27, -110.96], [36.95, -112.0], [40.76, -111.89], [40.9, -109.1], [41.5, -111.2], [37.0, -114.0]]
      .map(([a, b]) => window.phragUtah.contains(a, b)));
    ok("Utah's shape: Evanston WY and Arizona refused; Salt Lake, the Uinta basin, Logan area and St. George corner accepted",
      JSON.stringify(shape) === JSON.stringify([false, false, true, true, true, true]), JSON.stringify(shape));
    await page.evaluate(() => map.setView([41.27, -110.96], 10, { animate: false }));
    await page.waitForTimeout(400);
    await page.click("#center-btn");
    ok("Report form: a pin in Wyoming says it's outside Utah", /outside Utah/.test(await page.locator("#pick-info").innerText()));
    await page.click("#cancel-btn");

    // A long note scrolls inside its popup.
    await page.evaluate(() => { map.setView([40.76, -111.89], 9, { animate: false }); });
    await page.waitForTimeout(400);
    const p2 = await page.evaluate(() => map.latLngToContainerPoint([40.76, -111.89]));
    await page.mouse.click(mb.x + p2.x, mb.y + p2.y);
    await page.waitForTimeout(400);
    // Popups are capped at min(340px, 55vh) since the "Suitable for cows?" card (was 260px).
    const pop = await page.evaluate(() => { const e = document.querySelector(".leaflet-popup .popup"); return e && { h: e.getBoundingClientRect().height, link: getComputedStyle(e.querySelector("a")).color }; });
    ok("Popups: long notes scroll inside a short popup; links are site green", pop && pop.h <= 342 && pop.link === "rgb(47, 107, 69)", JSON.stringify(pop));
    await page.keyboard.press("Escape");

    // Untick every kind of record, then reload.
    await page.click(".filter-fold summary");
    for (const k of ["invasive", "native", "unspecified", "unsure"]) await page.uncheck(`[data-layer=${k}]`);
    ok("Filters: unticking every kind says nothing is shown", await page.locator("#filters-empty").isVisible());
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(2000);
    ok("Filters: after a reload the filters open with the same message", await page.locator("#filters-empty").isVisible()
      && await page.evaluate(() => document.querySelector(".filter-fold").open));
    await page.check("[data-layer=invasive]");
    ok("Filters: ticking one hides the message", await page.locator("#filters-empty").isHidden());
    await ctx.close();
  }

  // 4. Map when unpkg.com is blocked, then when both CDNs are blocked; and failed data files.
  {
    const ctx = await demoContext(browser, { block: [/unpkg\.com/] });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/map.html", { waitUntil: "load" });
    await page.waitForTimeout(3000);
    ok("unpkg blocked: the map loads from jsDelivr instead (with rotation)", await page.evaluate(() =>
      typeof L !== "undefined" && !!L.Map.prototype.setBearing && !!document.querySelector("#map.leaflet-container .leaflet-tile-pane"))
      && /public records/.test(await page.locator("#stats").innerText()));
    await ctx.close();

    const ctx2 = await demoContext(browser, { block: [/unpkg\.com/, /cdn\.jsdelivr\.net\/npm\/leaflet/] });
    const p2 = await ctx2.newPage();
    const errs2 = [];
    p2.on("pageerror", (e) => errs2.push(e.message));
    await p2.goto(URL + "/map.html", { waitUntil: "load" });
    await p2.waitForTimeout(1500);
    ok("Both blocked: the map says it couldn't load instead of \"Loading…\" forever",
      /couldn't load/.test(await p2.locator("#map").innerText()) && /couldn't load/.test(await p2.locator("#stats").innerText()));
    await p2.screenshot({ path: `${SP}/map-cdn-blocked.png` });
    ok("Both blocked: only the expected error", errs2.every((m) => /Leaflet didn't load/.test(m)), errs2.join(" / "));
    await ctx2.close();

    const ctx3 = await demoContext(browser, { block: [/data\/.*\.json/] });
    const p3 = await ctx3.newPage(); watch(p3);
    await p3.goto(URL + "/map.html", { waitUntil: "load" });
    await p3.waitForTimeout(2500);
    const s3 = await p3.locator("#stats").innerText();
    ok("Data files blocked: the stats line says so plainly", /iNaturalist records and GBIF records couldn't be loaded\. Reload/.test(s3) && !/failed to load/.test(s3), s3);
    await ctx3.close();
  }

  // 5. Neighborhood: a PNG photo says it has no location, with no error.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    const logs = [];
    page.on("console", (m) => { if (m.type() === "error") logs.push(m.text()); });
    await page.goto(URL + "/community.html", { waitUntil: "load" });
    await page.waitForTimeout(1200);
    await page.click("#share-btn").catch(() => {});
    await page.waitForTimeout(300);
    await page.setInputFiles("#post-form [name=photo]", { name: "shot.png", mimeType: "image/png", buffer: PNG });
    await page.waitForTimeout(800);
    ok("Neighborhood: a PNG photo says it has no location saved", /no location saved/.test(await page.locator("#loc-info").innerText()));
    ok("Neighborhood: no \"Unknown file format\" error", !logs.some((l) => /Unknown file format/.test(l)), logs.join(" / "));
    await ctx.close();
  }

  // 6. Home page: number boxes, diagram labels, expert placeholders, phone editor bar.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await page.waitForTimeout(800);
    await page.locator(".cms-bar button.cms-primary:visible").first().click();
    const box = page.locator("[data-edit=impact-experts]");
    await box.click();
    await page.keyboard.press("Control+A").catch(() => {});
    await box.evaluate((e) => { e.textContent = "abc3"; e.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.locator(".cms-bar button", { hasText: "Save changes" }).click();
    await page.waitForTimeout(400);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("phragContent") || "{}")["impact-experts"]);
    ok("Editor: a number box refuses \"abc3\" and says why", saved === undefined && /isn't a number/.test(await page.locator(".cms-bar .cms-status").innerText()));
    await box.evaluate((e) => { e.textContent = "1,200+"; e.dispatchEvent(new Event("input", { bubbles: true })); });
    await page.locator(".cms-bar button", { hasText: "Save changes" }).click();
    await page.waitForTimeout(600);
    const saved2 = await page.evaluate(() => { const c = JSON.parse(localStorage.getItem("phragContent") || "{}"); return c["impact-experts"]; });
    ok("Editor: a number like 1,200+ saves", /1,200\+/.test(JSON.stringify(saved2)), JSON.stringify(saved2));
    await ctx.close();

    for (const w of [1280, 768, 375, 320]) {
      const c = await demoContext(browser, { width: w, member: false });
      const p = await c.newPage(); watch(p);
      await p.goto(URL + "/index.html", { waitUntil: "load" });
      await p.waitForTimeout(600);
      const r = await p.evaluate(() => {
        const labels = [...document.querySelectorAll(".sd-label")].map((e) => e.getBoundingClientRect());
        const fig = document.querySelector(".sd-wrap").getBoundingClientRect();
        const size = Math.min(...[...document.querySelectorAll(".sd-label")].map((e) => parseFloat(getComputedStyle(e).fontSize)));
        let overlap = false;
        for (let i = 0; i < labels.length; i++) for (let j = i + 1; j < labels.length; j++) {
          const a = labels[i], b = labels[j];
          if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1) overlap = true;
        }
        const inside = labels.every((l) => l.left >= fig.left - 1 && l.right <= fig.right + 1 && l.bottom <= fig.bottom + 1);
        return { size, overlap, inside };
      });
      ok(`Diagram at ${w}px: labels at least 12px, not overlapping, inside the drawing`, r.size >= 12 && !r.overlap && r.inside, JSON.stringify(r));
      if (w === 375) await p.locator(".solution-diagram").screenshot({ path: `${SP}/diagram-375.png` });
      await c.close();
    }

    const c2 = await demoContext(browser, { member: false });
    const p2 = await c2.newPage(); watch(p2);
    await p2.addInitScript(() => { try { localStorage.setItem("phragContent", JSON.stringify({ "expert-3-name": "Third expert", "expert-3-role": "Role", "expert-3-text": "Text" })); } catch (e) {} });
    await p2.goto(URL + "/index.html", { waitUntil: "load" });
    await p2.waitForTimeout(800);
    const tops = await p2.evaluate(() => [...document.querySelectorAll("#experts .card")].filter((c) => c.offsetParent).slice(0, 3)
      .map((c) => Math.round(c.querySelector("h3").getBoundingClientRect().top)));
    ok("Experts without photos get a placeholder, so names line up", tops.length >= 2 && new Set(tops).size === 1, JSON.stringify(tops));
    await p2.locator("#experts").screenshot({ path: `${SP}/experts-placeholder.png` });
    await c2.close();

    const c3 = await demoContext(browser, { width: 375, height: 740 });
    const p3 = await c3.newPage(); watch(p3);
    await p3.goto(URL + "/community.html", { waitUntil: "load" });
    await p3.waitForTimeout(800);
    const barH = await p3.evaluate(() => document.querySelector(".cms-bar").offsetHeight);
    ok("Phone: the editor bar is one slim row", barH <= 62, `${barH}px`);
    await c3.close();
  }

  // 7. Spanish: brand and species names stay; diagram labels are translated.
  {
    const ctx = await demoContext(browser, { lang: "es", member: false });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    try {
      await page.waitForFunction(() => !/Taking on/.test(document.querySelector("h1").innerText), null, { timeout: 20000 });
      await page.waitForTimeout(2500);
      const r = await page.evaluate(() => ({
        eyebrow: document.querySelector(".eyebrow").innerText,
        problem: document.querySelector("#problem p").innerText,
        label: document.querySelector(".sd-label.sd-bottom").innerText,
      }));
      ok("Spanish: \"FIRST LEGO League\" is kept as a name", /FIRST LEGO League/i.test(r.eyebrow) && !/Primera Liga/i.test(r.eyebrow) && !/League[^\s®]/i.test(r.eyebrow), r.eyebrow);
      ok("Spanish: the species name isn't run into the next word", /Phragmites australis\)/.test(r.problem) || /Phragmites australis[\s,)]/.test(r.problem), r.problem.slice(0, 90));
      ok("Spanish: diagram labels are translated", r.label !== "Phragmites patch", r.label);
    } catch (e) {
      ok("Spanish: Google Translate loaded (needs internet)", false, e.message.split("\n")[0]);
    }
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors.join(" / "));
  await browser.close();
  console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
  process.exit(failed ? 1 : 0);
})();
