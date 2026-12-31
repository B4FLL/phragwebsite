// Checks the county, year and status filters on the map and the "What to do first" guide on the
// Identify page (see docs/evidence/map-filters.md). Runs in demo mode with a few made-up reports and
// site events saved in this browser; *.supabase.co is blocked. Run as in docs/testing.md.
const { chromium } = require("playwright");
// The map panel folds most of its sections (simpler map, Dec 2026): open the one holding a control first.
const unfold = (pg, sel) => pg.evaluate((s) => { const d = document.querySelector(s); const f = d && d.closest("details"); if (f) f.open = true; }, sel);
const fs = require("fs");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const OUT = process.env.OUT_DIR || "/tmp";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];

// Two community reports in Salt Lake County (one verified, one waiting) and one in Cache County.
const REPORTS = [
  { id: "demo-a", lat: 40.76, lng: -111.89, observed_on: "2026-07-01", id_guess: "invasive", patch_size: "large", status: "verified", created_at: "2026-07-01T00:00:00Z" },
  { id: "demo-b", lat: 40.70, lng: -111.95, observed_on: "2025-08-01", id_guess: "unsure", patch_size: "small", status: "unverified", created_at: "2025-08-01T00:00:00Z" },
  { id: "demo-c", lat: 41.73, lng: -111.83, observed_on: "2026-06-01", id_guess: "invasive", patch_size: "medium", status: "unverified", created_at: "2026-06-01T00:00:00Z" },
];
// demo-a was treated; demo-c's last check found none.
const EVENTS = [
  { id: "demo-ev-1", site: "report-demo-a", kind: "treatment", happened_on: "2026-09-20", method: "herbicide", outcome: "not_checked", created_at: "2026-09-20T00:00:00Z" },
  { id: "demo-ev-2", site: "report-demo-c", kind: "check", happened_on: "2026-10-01", condition: "gone", created_at: "2026-10-01T00:00:00Z" },
];

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript(([reports, events]) => {
    try {
      if (!sessionStorage.getItem("s")) {
        sessionStorage.setItem("s", "1");
        localStorage.setItem("phragReports", JSON.stringify(reports));
        localStorage.setItem("phragSiteEvents", JSON.stringify(events));
      }
    } catch (e) {}
  }, [REPORTS, EVENTS]);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL + "/map.html", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof markers !== "undefined" && markers.length > 100, null, { timeout: 30000 });
  await page.click("summary:has-text('Filters')");

  // ---------- Counties ----------
  const options = await page.$$eval("#filter-county option", (o) => o.map((x) => x.textContent));
  ok("County list: all 29 Utah counties", options.length === 30 && options.includes("Salt Lake County") && options.includes("Daggett County"), options.length);
  const places = await page.evaluate(() => ({
    slc: countyOf(40.7608, -111.8910), provo: countyOf(40.2338, -111.6585), stgeorge: countyOf(37.0965, -113.5684),
    logan: countyOf(41.737, -111.8338), moab: countyOf(38.5733, -109.5498), vernal: countyOf(40.4555, -109.5287), reno: countyOf(39.53, -119.81),
  }));
  ok("Known towns land in the right county", places.slc === "Salt Lake" && places.provo === "Utah" && places.stgeorge === "Washington"
    && places.logan === "Cache" && places.moab === "Grand" && places.vernal === "Uintah" && places.reno === "", JSON.stringify(places));
  const share = await page.evaluate(() => markers.filter((x) => x.rec.county).length / markers.length);
  ok("Almost every record gets a county", share > 0.97, share.toFixed(3));

  await page.selectOption("#filter-county", "Box Elder");
  await page.waitForTimeout(400);
  const be = await page.evaluate(() => {
    const vis = visibleMarkers();
    const c = counties.find((x) => x.name === "Box Elder");
    const b = map.getBounds();
    return { n: vis.length, all: vis.every((x) => x.rec.county === "Box Elder"), shown: shown.getLayers().length,
      outline: countyLine.getLayers().length, zoomed: b.contains([(c.box[1] + c.box[3]) / 2, (c.box[0] + c.box[2]) / 2]) && b.getNorth() - b.getSouth() < 3 };
  });
  ok("Box Elder County: only its records, outlined and zoomed to", be.n > 0 && be.all && be.shown === be.n && be.outline === 1 && be.zoomed, JSON.stringify(be));
  ok("...the count says how many", new RegExp(`Showing ${be.n.toLocaleString()} of`).test(await page.textContent("#filter-count")), await page.textContent("#filter-count"));
  await page.screenshot({ path: OUT + "/map-filters-county.png" });
  const popup = await page.evaluate(() => { const x = visibleMarkers()[0]; x.m.openPopup(); return document.querySelector(".leaflet-popup-content").textContent; });
  ok("Popups say the county", /County:?\s*Box Elder County/.test(popup), popup.slice(0, 120));
  await page.evaluate(() => map.closePopup());

  // CSV follows the filters and has a county column.
  const dl = page.waitForEvent("download");
  await unfold(page, "#dl-csv");
  await page.click("#dl-csv");
  const csv = fs.readFileSync(await (await dl).path(), "utf8").trim().split("\r\n");
  ok("CSV download: only the filtered records, with a county column", csv[0].split(",").pop() === "county" && csv.length - 1 === be.n && csv.slice(1).every((l) => l.endsWith(",Box Elder")), `${csv.length - 1} rows`);

  // ---------- Years ----------
  await page.click("#filter-clear");
  ok("Clear: everything back, outline gone, count and button hidden", (await page.evaluate(() => visibleMarkers().length === shown.getLayers().length && countyLine.getLayers().length === 0))
    && !(await page.textContent("#filter-count")) && await page.isHidden("#filter-clear"));
  const years = await page.$$eval("#filter-from option", (o) => o.map((x) => x.value).filter(Boolean).map(Number));
  ok("Year lists run from the newest year to the oldest record", years[0] >= new Date().getFullYear() && years[years.length - 1] < 2000, `${years[0]}…${years[years.length - 1]}`);
  await unfold(page, "#show-old");
  await page.uncheck("#show-old");
  await page.selectOption("#filter-from", "2010");
  await page.selectOption("#filter-to", "2012");
  const y = await page.evaluate(() => { const v = visibleMarkers(); return { n: v.length, ok: v.every((x) => x.year >= 2010 && x.year <= 2012), old: v.filter((x) => x.old).length }; });
  ok("2010 to 2012: only those years, old records included even with 'older than 5 years' unticked", y.n > 0 && y.ok && y.old === y.n, JSON.stringify(y));
  await page.selectOption("#filter-from", "2015"); // "to" is still 2012
  ok("A backwards range is swapped", (await page.inputValue("#filter-from")) === "2012" && (await page.inputValue("#filter-to")) === "2015");
  await page.click("#filter-clear");
  await unfold(page, "#show-old");
  await page.check("#show-old");
  await page.check("#show-gone"); // gone sites start hidden since the simpler map; demo-c's last check found none

  // ---------- Status ----------
  const status = async (v) => { await page.selectOption("#filter-status", v); return page.evaluate(() => visibleMarkers().map((x) => x.site).sort().join(",")); };
  ok("Status 'verified': the verified report only", (await status("verified")) === "report-demo-a");
  ok("Status 'waiting': the two unverified reports", (await status("waiting")) === "report-demo-b,report-demo-c");
  ok("Status 'treated': the treated site", (await status("treated")).split(",").includes("report-demo-a"));
  await unfold(page, "#show-gone");
  await page.uncheck("#show-gone");
  ok("Status 'last check found none': shows it even with that box unticked", (await status("gone")).split(",").includes("report-demo-c"));
  await unfold(page, "#show-gone");
  await page.check("#show-gone");
  await page.selectOption("#filter-status", "verified");
  await page.selectOption("#filter-county", "Cache");
  await page.waitForTimeout(300);
  ok("Nothing matches: says so", /No records match these filters/.test(await page.textContent("#filter-count")) && (await page.evaluate(() => shown.getLayers().length)) === 0);
  await page.selectOption("#filter-county", "Salt Lake");
  ok("Filters combine (Salt Lake + verified)", (await page.evaluate(() => visibleMarkers().map((x) => x.site).join(","))) === "report-demo-a");
  await page.screenshot({ path: OUT + "/map-filters-status.png" });
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof markers !== "undefined" && markers.length > 100, null, { timeout: 30000 });
  ok("County, year and status aren't remembered after a reload", (await page.inputValue("#filter-county")) === "" && (await page.inputValue("#filter-status")) === "");

  // ---------- Thank-you panel links to the guide ----------
  ok("The thank-you panel links to 'what to do first'", !!(await page.$('#report-done a[href="identify.html#first-steps"]')));

  // ---------- Identify page guide ----------
  await page.goto(URL + "/identify.html#first-steps", { waitUntil: "domcontentloaded" });
  await page.waitForSelector("#first-steps");
  const guide = await page.textContent("#first-steps");
  ok("Guide: safety, report, don't cut/pull/dig, who to tell", /Stay safe/.test(guide) && /Report it on the map/.test(guide) && /Don't cut, pull, dig or mow/.test(guide) && /county's weed control department/.test(guide) && /USU Extension/.test(guide));
  ok("...by patch size, fall timing (sourced), water rules, seed heads bagged", /under 10 m²/.test(guide) && /Over 100|over 100 m²/.test(guide) && /fall works best.*\[1\]/.test(guide) && /labeled for use in or near water/.test(guide) && /bag them/.test(guide));
  const edits = await page.$$eval("#first-steps [data-edit]", (e) => e.map((x) => x.dataset.edit));
  ok("...every text is editable with Edit page, with unique keys", edits.length >= 20 && new Set(edits).size === edits.length && (await page.$$eval("#first-steps [data-edit] a", (a) => a.length)) === 0, edits.length);
  ok("...links work: USU Extension offices and the sources", !!(await page.$('#first-steps a[href="https://extension.usu.edu/locations"]')) && !!(await page.$('#first-steps a[href="index.html#grazing-sources"]')));
  await page.setViewportSize({ width: 375, height: 800 });
  await page.waitForTimeout(300);
  ok("...fits a phone screen", await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth));
  await page.locator("#first-steps").screenshot({ path: OUT + "/map-filters-guide.png" });

  await browser.close();
  ok("No page errors", errors.length === 0, errors.join(" | "));
  console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
  process.exit(failed ? 1 : 0);
})();
