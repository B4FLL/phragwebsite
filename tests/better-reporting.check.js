// Checks the report form additions (see docs/evidence/better-reporting.md): plant stage, "I own or
// manage this land" with "keep it off the public map", and the "already on the map near here"
// note when the pin lands near an existing record. Also the expert views and exports, and that a
// private report is never published by a database that hasn't run the new SQL.
// Part 1 runs in demo mode; part 2 points config.js at a made-up address (fakeproj.invalid) and
// answers every request from this script. *.supabase.co is blocked. Run as in docs/testing.md.
const { chromium } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const OUT = process.env.OUT_DIR || "/tmp";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];

async function demoPage(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript(() => { try { if (!sessionStorage.getItem("s")) { sessionStorage.setItem("s", "1"); localStorage.setItem("phragDemoMember", "1"); } } catch (e) {} });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  return { ctx, page };
}
const ready = (page) => page.waitForFunction(() => typeof markers !== "undefined" && markers.length > 100, null, { timeout: 30000 });
// A spot with no record within 1.2 km, and an iNaturalist record to stand next to.
const spots = (page) => page.evaluate(() => {
  const inat = markers.find((x) => x.rec.source === "iNaturalist").m.getLatLng();
  let empty = null;
  for (let lat = 37.2; lat < 41.9 && !empty; lat += 0.13) for (let lng = -113.9; lng < -109.2 && !empty; lng += 0.17) {
    if (markers.every((x) => distanceKm(lat, lng, x.m.getLatLng().lat, x.m.getLatLng().lng) > 1.2)) empty = { lat, lng };
  }
  return { inat: { lat: inat.lat, lng: inat.lng }, empty };
});
async function fill(page, { stage = "", landowner = false, priv = false } = {}) {
  await page.fill("#report-form [name=observed_on]", "2026-08-20");
  await page.selectOption("#report-form [name=id_guess]", "invasive");
  await page.selectOption("#report-form [name=patch_size]", "medium");
  if (stage) await page.selectOption("#report-form [name=plant_stage]", stage);
  if (landowner) await page.check("#report-form [name=landowner]");
  if (priv) await page.check("#report-form [name=private]");
}

(async () => {
  const browser = await chromium.launch({ headless: true });

  // ---------- Part 1: demo ----------
  {
    const { ctx, page } = await demoPage(browser);
    await page.goto(URL + "/map.html");
    await ready(page);
    const { inat, empty } = await spots(page);
    await page.click("#pick-btn");
    // ~50 m north of an iNaturalist record
    await page.evaluate((p) => setPin(L.latLng(p.lat + 0.00045, p.lng)), inat);
    const note = await page.textContent("#pin-nearby");
    ok("Pin next to a record: says it's already on the map, with the distance", await page.isVisible("#pin-nearby") && /Already on the map near here/.test(note) && /\b(4\d|5\d) m away \(iNaturalist/.test(note), note.slice(0, 120));
    await page.click("#pin-nearby button");
    await page.waitForSelector(".leaflet-popup");
    ok("...Show it opens that record", true);
    await page.evaluate(() => map.closePopup());
    await page.evaluate((p) => setPin(L.latLng(p.lat, p.lng)), empty);
    ok("Pin far from everything: no note", await page.isHidden("#pin-nearby"));

    ok("Keep-it-private only shows for landowners", await page.isHidden("#private-row"));
    await page.check("#report-form [name=landowner]");
    ok("...ticking 'I own or manage this land' shows it", await page.isVisible("#private-row"));
    await page.check("#report-form [name=private]");
    await page.uncheck("#report-form [name=landowner]");
    ok("...unticking hides it and clears it", await page.isHidden("#private-row") && !(await page.isChecked("#report-form [name=private]")));

    // A private landowner report.
    const before = await page.evaluate(() => markers.filter((x) => x.rec.source === "Community report").length);
    await fill(page, { stage: "flowering", landowner: true, priv: true });
    await page.click("#report-form [type=submit]");
    await page.waitForSelector("#report-done:not([hidden])");
    await page.waitForTimeout(800);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("phragReports")).pop());
    ok("Private report saved with stage, landowner and private", saved.plant_stage === "flowering" && saved.landowner === true && saved.private === true, JSON.stringify(saved).slice(0, 160));
    ok("...it's not on the public map", (await page.evaluate(() => markers.filter((x) => x.rec.source === "Community report").length)) === before);
    ok("...and the reporter is told", /off the public map/.test(await page.textContent("#report-extra-note")));
    ok("...the form is reset (private box hidden again)", await page.isHidden("#private-row"));

    // A normal report with a stage shows it in its popup.
    await page.click("#pick-btn");
    await page.evaluate((p) => setPin(L.latLng(p.lat + 0.05, p.lng)), empty);
    await fill(page, { stage: "seeds" });
    await page.click("#report-form [type=submit]");
    await page.waitForSelector("#report-done:not([hidden])");
    await page.waitForFunction((n) => markers.filter((x) => x.rec.source === "Community report").length === n + 1, before, { timeout: 10000 });
    const popup = await page.evaluate(() => { const x = markers.filter((m) => m.rec.source === "Community report").pop(); x.m.openPopup(); return document.querySelector(".leaflet-popup-content").textContent; });
    ok("A public report shows what the plants looked like", /Looked like:?\s*Fluffy seed heads/.test(popup), popup.slice(0, 120));

    // Expert views: the map queue and the review dashboard.
    const queue = await page.textContent("#queue");
    ok("Expert queue: stage and landowner shown", /Flowering \(purple or tan plumes\)/.test(queue) && /owns or manages this land; asked to keep it off the public map/.test(queue));
    await page.goto(URL + "/review.html");
    await page.waitForSelector("#app:not([hidden])");
    await page.locator(".rv-row", { hasText: "2026-08-20" }).first().click().catch(() => {});
    const privRow = await page.evaluate(() => {
      const rows = [...document.querySelectorAll(".rv-row")];
      for (const r of rows) { r.click(); if (/Hidden: the landowner asked/.test(document.getElementById("detail-facts").textContent)) return document.getElementById("detail-facts").textContent; }
      return "";
    });
    ok("Review dashboard: a private report says not to share the spot", /owns or manages this land/.test(privRow) && /Don't share the exact spot/.test(privRow), privRow.slice(0, 160));
    await page.screenshot({ path: OUT + "/better-reporting-review.png" });

    // Darwin Core leaves out private reports.
    await page.evaluate(() => {
      const all = JSON.parse(localStorage.getItem("phragReports"));
      all.forEach((r) => (r.status = "verified"));
      localStorage.setItem("phragReports", JSON.stringify(all));
    });
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    const dl = page.waitForEvent("download");
    const msgs = [];
    page.removeAllListeners("dialog");
    page.on("dialog", (d) => { msgs.push(d.message()); d.accept(); });
    await page.click("#dwc-btn").catch(() => page.evaluate(() => exportDarwinCore && exportDarwinCore()));
    const file = await (await dl).path();
    const csv = require("fs").readFileSync(file, "utf8");
    ok("Darwin Core: private landowner reports are left out, and the expert is told", csv.trim().split("\n").length === 2 && /1 private landowner report is left out/.test(msgs.join(" ")), msgs.join(" ").slice(-80));
    await ctx.close();
  }

  // ---------- Part 2: an older database ----------
  {
    const FAKE = "https://fakeproj.invalid";
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: `window.PHRAG_CONFIG = { supabaseUrl: "${FAKE}", supabaseKey: "fake-key" };` }));
    await ctx.route(/supabase\.co/, (r) => r.abort());
    const inserts = [];
    await ctx.route(FAKE + "/**", async (r) => {
      const req = r.request(), u = new (require("url").URL)(req.url());
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
      if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      const json = (b, status = 200) => r.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(b) });
      if (u.pathname === "/rest/v1/reports" && req.method() === "POST") {
        const row = req.postDataJSON();
        inserts.push(row);
        // The live database before this change: none of the three new columns.
        const unknown = ["plant_stage", "landowner", "private"].find((k) => k in row);
        if (unknown) return json({ code: "PGRST204", message: `Could not find the '${unknown}' column of 'reports' in the schema cache` }, 400);
        return json(null, 201);
      }
      if (u.pathname.startsWith("/rest/v1/rpc/")) return json(null);
      if (u.pathname.startsWith("/auth/v1/")) return json({});
      return json([]);
    });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(URL + "/map.html");
    await ready(page);
    const { empty } = await spots(page);
    await page.click("#pick-btn");
    await page.evaluate((p) => setPin(L.latLng(p.lat, p.lng)), empty);
    await fill(page, { stage: "green", landowner: true, priv: true });
    await page.click("#report-form [type=submit]");
    await page.waitForFunction(() => /isn't switched on yet/.test(document.getElementById("form-msg").textContent), null, { timeout: 10000 }).catch(() => {});
    ok("Older database: a private report is NOT sent without its privacy", /isn't switched on yet/.test(await page.textContent("#form-msg"))
      && !inserts.some((r) => !("private" in r)), JSON.stringify(inserts.map((r) => Object.keys(r).length)));
    await page.uncheck("#report-form [name=landowner]");
    await page.click("#report-form [type=submit]");
    await page.waitForSelector("#report-done:not([hidden])", { timeout: 10000 }).catch(() => {});
    ok("...a normal report still goes, and says the plant stage wasn't saved", /plant stage couldn't be saved yet/.test(await page.textContent("#report-extra-note"))
      && inserts.some((r) => !("plant_stage" in r) && !("private" in r)), await page.textContent("#report-extra-note"));
    await ctx.close();
  }

  await browser.close();
  ok("No page errors", errors.length === 0, errors.join(" | "));
  console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
  process.exit(failed ? 1 : 0);
})();
