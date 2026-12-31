// Checks "Is this suitable for cows?" on map dots and the "Where cows could graze" layers
// (see docs/evidence/grazing-card.md). Demo mode only: config.js is replaced, *.supabase.co is
// blocked, the record files are swapped for a few made-up records, and the three public map
// services (Utah land ownership, Utah land use, BLM grazing allotments) are answered by this script,
// so the test never depends on them. Run as in docs/testing.md.
const { chromium } = require("playwright");
// The map panel folds most of its sections (simpler map, Dec 2026): open the one holding a control first.
const unfold = (pg, sel) => pg.evaluate((s) => { const d = document.querySelector(s); const f = d && d.closest("details"); if (f) f.open = true; }, sel);
const SP = process.env.OUT_DIR || "/tmp";
const URL = process.env.TARGET_URL || "http://localhost:8000";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };

// Made-up spots. Each key is the spot as grazing.js sends it (3 decimals for records, 2 for reports).
const LAND = {
  "40.961,-111.931": { owner: { owner: "State", admin: "UDWR", desig: "Wildlife Reserve/Management Area" }, use: { Landuse: "Riparian/Wetland", CropGroup: "None" }, pasture: 14 },
  "40.761,-111.891": { owner: { owner: "Private", admin: "Private", desig: "N/A" }, use: { Landuse: "Urban", CropGroup: "None" }, pasture: 0 },
  "41.48,-112.25": { owner: { owner: "Federal", admin: "USFWS", desig: "National Wildlife Refuge", label_federal: "Bear River National Migratory Bird Refuge" }, use: { Landuse: "Riparian/Wetland", CropGroup: "None" }, pasture: 0 },
  "38.5,-113.5": { owner: { owner: "Federal", admin: "BLM", desig: "N/A" }, use: null, pasture: 3, allot: "Hardpan" },
  "40.4,-111.9": { owner: { owner: "Private", admin: "Private", desig: "N/A" }, use: { Landuse: "Agricultural", CropGroup: "Pasture Land" }, pasture: 40 },
};
const INAT = { fetched: "2026-12-28", source: "iNaturalist", records: [
  { id: "inat-1", lat: 40.9611, lng: -111.9312, date: "2025-07-01", taxon: "Phragmites australis australis", dataset: "iNaturalist (research)", license: "cc-by", url: "https://www.inaturalist.org/observations/1" },
  { id: "inat-2", lat: 40.7612, lng: -111.8911, date: "2025-07-01", taxon: "Phragmites australis australis", dataset: "iNaturalist (research)", license: "cc-by", url: "https://www.inaturalist.org/observations/2" },
  { id: "inat-3", lat: 40.9611, lng: -111.9312, date: "2025-07-02", taxon: "Phragmites australis americanus", dataset: "iNaturalist (research)", license: "cc-by", url: "https://www.inaturalist.org/observations/3" },
  { id: "inat-4", lat: 41.4801, lng: -112.2502, date: "2025-07-03", taxon: "Phragmites australis", dataset: "iNaturalist (research)", license: "cc-by", url: "https://www.inaturalist.org/observations/4" },
] };
const GBIF = { fetched: "2026-12-28", source: "GBIF", records: [] };
const REPORTS = [
  { id: "demo-blm", lat: 38.5, lng: -113.5, observed_on: "2026-06-01", id_guess: "invasive", patch_size: "large", area_acres: 20, status: "verified", created_at: "2026-06-01T00:00:00Z" },
  { id: "demo-farm", lat: 40.4, lng: -111.9, observed_on: "2026-06-01", id_guess: "invasive", patch_size: "small", status: "unverified", created_at: "2026-06-01T00:00:00Z" },
];
const EVENTS = [
  { id: "ev-1", site: "report-demo-farm", kind: "treatment", happened_on: new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10), method: "herbicide", outcome: "not_checked", created_at: "2026-01-01T00:00:00Z" },
];
const HERDS = [{ id: "demo-herd-1", name: "Test herd", lat: 40.95, lng: -111.95, activity: "grazing", seen_on: "2026-06-01", head_count: 30 }];

const requests = [];
function landAnswer(url) {
  const u = new globalThis.URL(url);
  const [lng, lat] = u.searchParams.get("geometry").split(",").map(Number);
  requests.push({ host: u.hostname, lat, lng, url });
  const spot = LAND[`${lat},${lng}`];
  const feats = (a) => ({ features: a ? [{ attributes: a }] : [] });
  if (u.hostname === "gis.trustlands.utah.gov") return feats(spot && spot.owner);
  if (u.hostname === "gis.blm.gov") return feats(spot && spot.allot ? { ALLOT_NAME: spot.allot } : null);
  if (u.searchParams.get("returnCountOnly") === "true") return { count: spot ? spot.pasture : 0 };
  return feats(spot && spot.use);
}

async function context(browser, { width = 1280, height = 900, failLand = false, month = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.route("**/data/inat-utah.json", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(INAT) }));
  await ctx.route("**/data/gbif-utah.json", (r) => r.fulfill({ contentType: "application/json", body: JSON.stringify(GBIF) }));
  await ctx.route(/(gis\.trustlands\.utah\.gov|services1\.arcgis\.com|gis\.blm\.gov)\/.*\/query/, (r) => {
    if (failLand && r.request().url().includes("trustlands")) return r.abort();
    r.fulfill({ contentType: "application/json", headers: { "Access-Control-Allow-Origin": "*" }, body: JSON.stringify(landAnswer(r.request().url())) });
  });
  // Map layer pictures: a see-through 1x1 PNG (the test only checks they are asked for).
  const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");
  await ctx.route(/\/MapServer\/export/, (r) => { requests.push({ host: new globalThis.URL(r.request().url()).hostname, tile: true }); r.fulfill({ contentType: "image/png", body: PNG }); });
  await ctx.addInitScript(([reports, events, herds, month]) => {
    try {
      localStorage.setItem("phragReports", JSON.stringify(reports));
      localStorage.setItem("phragSiteEvents", JSON.stringify(events));
      localStorage.setItem("phragHerds", JSON.stringify(herds));
    } catch (e) {}
    if (month) { // pretend it's the 10th of that month this year, for the season line
      const real = Date, fixed = new real(new real().getFullYear(), month - 1, 10, 12).getTime();
      // eslint-disable-next-line no-global-assign
      Date = class extends real { constructor(...a) { super(...(a.length ? a : [fixed])); } static now() { return fixed; } };
    }
  }, [REPORTS, EVENTS, HERDS, month]);
  return ctx;
}

async function openPopup(page, site) {
  await page.evaluate(() => map.closePopup());
  await page.waitForFunction(() => !document.querySelector(".leaflet-popup"), null, { timeout: 5000 }).catch(() => {});
  await page.evaluate((s) => { const x = markers.find((k) => k.site === s); map.setView(x.m.getLatLng(), 14, { animate: false }); x.m.openPopup(); }, site);
  return page.locator(".leaflet-popup .cow-card");
}
async function openCard(page, site) {
  const card = await openPopup(page, site);
  if (!(await card.evaluate((d) => d.open))) await card.locator("summary").click();
  await page.waitForFunction(() => { const p = document.querySelector(".leaflet-popup .cow-verdict"); return p && !p.classList.contains("cow-wait"); }, null, { timeout: 8000 }).catch(() => {});
  return {
    verdict: await card.locator(".cow-verdict").innerText(),
    reasons: await card.locator(".cow-reasons li").evaluateAll((lis) => lis.map((li) => li.lastChild.textContent)),
    ask: (await card.locator(".cow-ask").count()) ? await card.locator(".cow-ask").innerText() : "",
    card,
  };
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const watch = (p) => p.on("pageerror", (e) => errors.push(e.message));

  {
    const ctx = await context(browser, { month: 7 });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/map.html", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => typeof markers !== "undefined" && markers.length === 6 && herdList.length === 1, null, { timeout: 20000 });
    ok("No map-service requests when the map loads", requests.filter((r) => !r.tile).length === 0, String(requests.length));
    const shut = await openPopup(page, "inat-2");
    await page.waitForTimeout(500);
    ok("Opening a popup doesn't ask the services until the cow card is opened",
      requests.filter((r) => !r.tile).length === 0 && await shut.locator(".cow-verdict").innerText() === "Open to check");

    // Every Phragmites dot has the card, closed, saying to open it.
    const cards = await page.evaluate(() => markers.map((x) => { const el = x.m.getPopup().getContent(); return !!el.querySelector(".cow-card:not([open])"); }));
    ok("Every dot's popup has a closed \"Suitable for cows?\" card", cards.every(Boolean), JSON.stringify(cards));

    // 1. Wildlife area wetland, invasive, herd close by: good candidate.
    let c = await openCard(page, "inat-1");
    ok("Wildlife area wetland: Good candidate", c.verdict === "Good candidate", c.verdict);
    ok("Wildlife area: says managers already graze cattle there", c.reasons.some((t) => /wildlife management area.*already graze cattle/i.test(t)), c.reasons.join(" / "));
    ok("Wildlife area: wetland reason mentions draining", c.reasons.some((t) => /Wetland.*drained/.test(t)));
    ok("Wildlife area: pasture nearby and the nearest herd", c.reasons.some((t) => /Pasture or hay fields within 3 km/.test(t)) && c.reasons.some((t) => /Nearest herd on our map: Test herd, \d+\.\d km/.test(t)));
    ok("In July: says it's grazing season", c.reasons.some((t) => /grazing season now/.test(t)));
    ok("Who to ask: Utah Division of Wildlife Resources, linked", /Utah Division of Wildlife Resources/.test(c.ask) && await c.card.locator('.cow-ask a[href="https://wildlife.utah.gov/"]').count() === 1, c.ask);
    ok("Card says it's an estimate and links to how grazing works", await c.card.locator('.cow-note a[href="index.html#grazing"]').count() === 1);
    const sent = requests.filter((r) => !r.tile);
    ok("Asks all three services (4 questions), about the spot rounded to ~100 m", sent.length === 4 && sent.every((r) => r.lat === 40.961 && r.lng === -111.931)
      && new Set(sent.map((r) => r.host)).size === 3, JSON.stringify(sent.map((r) => [r.host, r.lat, r.lng])));
    await page.locator(".leaflet-popup").screenshot({ path: `${SP}/grazing-card-good.png` });

    // Opening the same spot again uses what it already looked up.
    await page.evaluate(() => map.closePopup());
    const before = requests.length;
    c = await openCard(page, "inat-1");
    ok("Opening it again doesn't ask the services again", requests.length === before && c.verdict === "Good candidate");

    // 2. Native at the same spot: not suitable.
    c = await openCard(page, "inat-3");
    ok("Native Phragmites: Not suitable, says leave it", c.verdict === "Not suitable" && /Native Phragmites. Leave it/.test(c.reasons[0]), c.verdict + " | " + c.reasons[0]);
    ok("Not suitable: no \"Who to ask\"", c.ask === "");

    // 3. Private land in town: not suitable.
    c = await openCard(page, "inat-2");
    ok("In town: Not suitable", c.verdict === "Not suitable" && c.reasons.some((t) => /In a town or city/.test(t)), c.verdict);
    ok("No pasture nearby: says cows would be trucked in", c.reasons.some((t) => /No pasture or hay fields mapped within 3 km/.test(t)));

    // 4. Refuge, kind not identified: maybe, with the refuge's name.
    c = await openCard(page, "inat-4");
    ok("Refuge, kind unknown: Maybe", c.verdict === "Maybe: check first", c.verdict);
    ok("Refuge: named, and asks for the refuge's permission", c.reasons.some((t) => /^Bear River National Migratory Bird Refuge: national wildlife refuge\. Grazing needs the refuge's permission\.$/.test(t)), c.reasons.join(" / "));
    ok("Kind unknown: says to make sure it's invasive first", c.reasons.some((t) => /not which kind/.test(t)));

    // 5. Community report on BLM land inside an allotment, 20 acres: good, with a cow count.
    c = await openCard(page, "report-demo-blm");
    ok("BLM allotment, 20 acres: Good candidate", c.verdict === "Good candidate", c.verdict + " | " + c.reasons.join(" / "));
    ok("Names the grazing allotment", c.reasons.some((t) => /Inside the Hardpan BLM grazing allotment/.test(t)));
    ok("A herd 300 km away isn't mentioned", !c.reasons.some((t) => /Nearest herd/.test(t)));
    ok("20 acres: about 7 cows for a summer (1.2 AUM/acre over 3.5 months)", c.reasons.some((t) => /About 20 acres: enough for about 7 cows for a summer/.test(t)), c.reasons.find((t) => /acres/.test(t)));
    ok("Reports are looked up at their rounded public spot (~1 km)", requests.some((r) => r.lat === 38.5 && r.lng === -113.5) && !requests.some((r) => String(r.lat).split(".")[1]?.length > 3));

    // 6. Private pasture, small patch, sprayed last month: maybe, ask the landowner.
    c = await openCard(page, "report-demo-farm");
    ok("Private pasture, small, sprayed: Maybe", c.verdict === "Maybe: check first", c.verdict);
    ok("Sprayed: says to check the herbicide label", c.reasons.some((t) => /Sprayed with herbicide on .*product label/.test(t)));
    ok("Small patch: says fencing may cost more", c.reasons.some((t) => /Small patch.*Fencing/.test(t)));
    ok("Private: who to ask is the landowner", /landowner/.test(c.ask), c.ask);
    await page.locator(".leaflet-popup").screenshot({ path: `${SP}/grazing-card-maybe.png` });

    // 7. The two layers.
    await page.evaluate(() => map.closePopup());
    ok("Layers start unticked, legend hidden", !(await page.isChecked("#show-owners")) && !(await page.isChecked("#show-allotments")) && await page.locator("#owner-legend").isHidden());
    await page.evaluate(() => map.setView([40.9, -112.0], 10, { animate: false }));
    await unfold(page, "#show-owners");
    await page.check("#show-owners");
    await page.waitForTimeout(800);
    ok("Who manages the land: tiles are asked from the Utah land ownership map, legend shows",
      requests.some((r) => r.tile && r.host === "gis.trustlands.utah.gov") && await page.locator("#owner-legend").isVisible());
    await unfold(page, "#show-allotments");
    await page.check("#show-allotments");
    await page.waitForTimeout(800);
    ok("BLM grazing allotments: tiles are asked from BLM", requests.some((r) => r.tile && r.host === "gis.blm.gov"));
    const attrib = await page.locator(".leaflet-control-attribution").innerText();
    ok("Both layers are credited on the map", /Utah Trust Lands Administration/.test(attrib) && /BLM/.test(attrib), attrib);
    await page.locator("#grazing-land").screenshot({ path: `${SP}/grazing-layers-panel.png` });
    await unfold(page, "#show-owners");
    await page.uncheck("#show-owners");
    ok("Unticking hides the legend", await page.locator("#owner-legend").isHidden());
    await ctx.close();
  }

  // 8. Out of season, and a land lookup that fails: says when to graze, offers Try again.
  {
    requests.length = 0;
    const ctx = await context(browser, { month: 12, failLand: true });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/map.html", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => typeof markers !== "undefined" && markers.length === 6, null, { timeout: 20000 });
    const c = await openCard(page, "inat-1");
    ok("In December: says the best time is May to mid-September", c.reasons.some((t) => /Best time to graze: about May to mid-September/.test(t)));
    ok("Land lookup failed: says so, verdict is Maybe, offers Try again",
      c.reasons.some((t) => /Couldn't look up who manages this land/.test(t)) && c.verdict === "Maybe: check first" && await c.card.locator("button", { hasText: "Try again" }).count() === 1, c.verdict);
    await ctx.close();
  }

  // 9. Phone: the card fits in the popup without sideways scrolling.
  {
    const ctx = await context(browser, { width: 390, height: 844, month: 7 });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/map.html", { waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => typeof markers !== "undefined" && markers.length === 6, null, { timeout: 20000 });
    await openCard(page, "report-demo-blm");
    const fit = await page.evaluate(() => { const p = document.querySelector(".leaflet-popup-content .popup"); return { sw: p.scrollWidth, cw: p.clientWidth, page: document.documentElement.scrollWidth <= innerWidth }; });
    ok("Phone: the card fits the popup, no sideways scrolling", fit.sw <= fit.cw + 1 && fit.page, JSON.stringify(fit));
    await page.locator(".leaflet-popup").screenshot({ path: `${SP}/grazing-card-phone.png` });
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors.join(" / "));
  await browser.close();
  console.log(failed ? `${failed} FAILED` : "ALL PASSED");
  process.exit(failed ? 1 : 0);
})();
