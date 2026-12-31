// Checks the site timeline on the map: re-visit checks and treatments on any dot, how they change the
// dot (re-checked old records not faded, hollow when gone, ring when treated), the filter, downloads,
// and acres on reports (see docs/evidence/site-timeline.md).
// Demo mode, plus a made-up database address (fakeproj.invalid) answered by this script for the
// "SQL not run yet" cases. *.supabase.co is blocked. Run as in docs/testing.md.
const { chromium } = require("playwright");
// The map panel folds most of its sections (simpler map, Dec 2026): open the one holding a control first.
const unfold = (pg, sel) => pg.evaluate((s) => { const d = document.querySelector(s); const f = d && d.closest("details"); if (f) f.open = true; }, sel);
const fs = require("fs");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const OUT = process.env.OUT_DIR || "/tmp";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];

const OLD_INAT = "inat-69148";      // recorded 2010, so normally faded
const GBIF = "gbif-5937710686";     // recorded 2024
const REPORT = { id: "demo-1", lat: 40.52, lng: -111.88, observed_on: "2026-06-01", id_guess: "invasive", patch_size: "large",
  area_acres: 2.5, notes: "", status: "unverified", created_at: "2026-06-01T10:00:00Z" };
const EVENTS = [
  { id: "e1", site: OLD_INAT, kind: "check", happened_on: "2026-11-01", condition: "still_there", notes: "Big stand by the canal", created_at: "2026-11-01T10:00:00Z", by_expert: false, is_mine: false },
  { id: "e2", site: GBIF, kind: "check", happened_on: "2026-10-15", condition: "gone", created_at: "2026-10-15T10:00:00Z", by_expert: true, is_mine: false },
  { id: "e3", site: "report-demo-1", kind: "treatment", happened_on: "2026-09-20", method: "herbicide", done_by: "Utah County weed crew", outcome: "not_checked", created_at: "2026-09-20T10:00:00Z", by_expert: false, is_mine: false },
];

async function demoPage(browser, { member = false, width = 1280 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 }, acceptDownloads: true });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript(({ member, report, events }) => {
    if (sessionStorage.getItem("seeded")) return;
    sessionStorage.setItem("seeded", "1");
    localStorage.setItem("phragSeenMapTip", "1");
    if (member) localStorage.setItem("phragDemoMember", "1");
    localStorage.setItem("phragReports", JSON.stringify([report]));
    localStorage.setItem("phragSiteEvents", JSON.stringify(events));
  }, { member, report: REPORT, events: EVENTS });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(URL + "/map.html", { waitUntil: "load" });
  await page.waitForFunction(() => /public record/.test(document.getElementById("stats").textContent), null, { timeout: 15000 });
  return page;
}
const marker = (page, site) => page.evaluate((s) => {
  const x = markers.find((m) => m.site === s);
  if (!x) return null;
  const el = x.m.getElement ? x.m.getElement() : null;
  return { old: x.old, gone: x.gone, pin: x.m instanceof L.Marker, ring: x.m instanceof L.FeatureGroup, fill: x.m.options.fillOpacity, pinClass: el && el.querySelector(".rp-pin") ? el.querySelector(".rp-pin").className : "", rec: x.rec };
}, site);
const openPopup = async (page, site) => {
  await page.evaluate(() => map.closePopup());
  await page.waitForFunction(() => !document.querySelector(".leaflet-popup"));
  await page.evaluate((s) => { const x = markers.find((m) => m.site === s); map.setView(x.m.getLatLng(), 12); if (!shown.hasLayer(x.m)) x.m.addTo(shown); x.m.openPopup(); }, site);
  await page.waitForSelector(".leaflet-popup .site-history h5");
  await page.evaluate(() => { const d = document.querySelector(".leaflet-popup .popup-more"); if (d) d.open = true; }); // "More details" starts folded
  return page.locator(".leaflet-popup");
};

(async () => {
  const browser = await chromium.launch({ headless: true });

  // ---- Visitor (signed out) ----
  {
    const page = await demoPage(browser);
    const inat = await marker(page, OLD_INAT), gbif = await marker(page, GBIF), rep = await marker(page, "report-demo-1");
    ok("An old record checked recently as still there is no longer faded", inat && inat.old === false && inat.fill > 0.5, JSON.stringify(inat));
    ok("A dot whose last check found none is hollow", gbif && gbif.gone === true && gbif.fill === 0);
    ok("A treated site has no ring on the map any more (simpler map); the report is a pin", rep && rep.pin && !rep.ring, JSON.stringify(rep));
    ok("Stats count the checks and treatments", /3 site checks and treatments/.test(await page.textContent("#stats")));

    let pop = await openPopup(page, "report-demo-1");
    let text = await pop.innerText();
    ok("Report popup shows acres", /Over 100 m² · about 2\.5 acres/.test(text), text.split("\n").find((l) => /Size/.test(l)));
    ok("Report popup lists the treatment and its follow-up as text for visitors",
      /Treated: Herbicide by Utah County weed crew/.test(text) && /Did it work\? Not checked yet/.test(text) && (await pop.locator("select").count()) === 0 && (await pop.locator(".history-delete").count()) === 0);
    pop = await openPopup(page, OLD_INAT);
    text = await pop.innerText();
    ok("Old record popup: last check line, no 'older record' warning, note shown",
      /Last check: Still there \(Nov 1, 2026\)/.test(text) && !/Older record/.test(text) && /Big stand by the canal/.test(text));
    await page.screenshot({ path: `${OUT}/timeline-popup.png` });
    pop = await openPopup(page, GBIF);
    ok("Expert entries carry the Expert tag", /✓ Expert/.test(await pop.innerText()));

    // A visitor can add a check, but a treatment needs a sign-in.
    await pop.getByRole("button", { name: "Log a treatment" }).click();
    ok("Log a treatment opens the form in the panel, asks a visitor to sign in", await page.locator("#site-update").isVisible()
      && await page.locator("#site-signin-note").isVisible() && await page.locator("#site-form [type=submit]").isDisabled()
      && /GBIF record from 2024/.test(await page.textContent("#site-update-what")));
    await page.check("#site-form input[value=check]");
    ok("Switching to a check allows saving", await page.locator("#site-form [type=submit]").isEnabled() && await page.locator("#site-signin-note").isHidden());
    await page.selectOption("#site-form [name=condition]", "smaller");
    await page.fill("#site-form [name=notes]", "Regrowing at the edge");
    await page.screenshot({ path: `${OUT}/timeline-form.png` });
    await page.click("#site-form [type=submit]");
    await page.waitForFunction(() => /4 site checks/.test(document.getElementById("stats").textContent), null, { timeout: 8000 }).catch(() => {});
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("phragSiteEvents")).pop());
    ok("The check is saved and the form closes", saved.site === GBIF && saved.condition === "smaller" && saved.notes === "Regrowing at the edge" && await page.locator("#site-update").isHidden(), JSON.stringify(saved));
    const gbif2 = await marker(page, GBIF);
    ok("The newer 'smaller' check makes the dot solid again", gbif2.gone === false && gbif2.fill > 0.5);

    // Filter for gone sites: mark one gone, then untick.
    await page.evaluate(() => { const a = JSON.parse(localStorage.getItem("phragSiteEvents")); a.push({ id: "e9", site: "gbif-4948979374", kind: "check", happened_on: "2026-12-01", condition: "gone", created_at: "2026-12-01T00:00:00Z" }); localStorage.setItem("phragSiteEvents", JSON.stringify(a)); });
    await page.evaluate(() => load());
    await page.waitForTimeout(800);
    await page.evaluate(() => { document.querySelector(".filter-fold").open = true; });
    await unfold(page, "#show-gone");
    await page.check("#show-gone"); // gone sites start hidden since the simpler map
    const before = await page.evaluate(() => visibleMarkers().some((x) => x.site === "gbif-4948979374"));
    await page.uncheck("#show-gone");
    const after = await page.evaluate(() => visibleMarkers().some((x) => x.site === "gbif-4948979374"));
    ok("Unticking 'last check found none' hides those sites", before && !after);
    await unfold(page, "#show-gone");
    await page.check("#show-gone");

    // Downloads carry the history.
    await page.evaluate(() => { document.querySelector(".panel-fold").open = true; });
    await unfold(page, "#dl-csv");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#dl-csv")]);
    const csv = fs.readFileSync(await dl.path(), "utf8").split(/\r\n/);
    const head = csv[0].split(",");
    const repRow = csv.find((l) => l.startsWith("Community report"));
    ok("CSV has acres and history columns", csv[0].startsWith("source,category,taxon") && ["acres", "last_checked", "last_condition", "treatments"].every((c) => head.includes(c))
      && /,2\.5,/.test(repRow) && /2026-09-20 Herbicide by Utah County weed crew \(not checked yet\)/.test(repRow), repRow);
    await page.context().close();
  }

  // ---- Signed-in member (the demo member is an expert and editor) ----
  {
    const page = await demoPage(browser, { member: true });
    await page.waitForTimeout(800);
    let pop = await openPopup(page, "report-demo-1");
    const sel = pop.locator(".history-follow select");
    ok("Experts get a 'Did it work?' picker", (await sel.count()) === 1);
    await sel.selectOption("worked");
    await page.waitForTimeout(300);
    const stored = await page.evaluate(() => JSON.parse(localStorage.getItem("phragSiteEvents")).find((e) => e.id === "e3").outcome);
    ok("Changing it saves the follow-up", stored === "worked");
    await pop.getByRole("button", { name: "Log a treatment" }).click();
    ok("Signed in: a treatment can be saved", await page.locator("#site-signin-note").isHidden() && await page.locator("#site-form [type=submit]").isEnabled());
    await page.selectOption("#site-form [name=method]", "grazing");
    await page.fill("#site-form [name=done_by]", "Smith Ranch");
    await page.selectOption("#site-form [name=outcome]", "partly");
    await page.click("#site-form [type=submit]");
    await page.waitForTimeout(1200);
    pop = await openPopup(page, "report-demo-1");
    const t = await pop.innerText();
    ok("The new treatment shows first, marked as by an expert", /Treated: Grazing by Smith Ranch/.test(t) && t.indexOf("Grazing") < t.indexOf("Herbicide") && /✓ Expert/.test(t));
    await page.screenshot({ path: `${OUT}/timeline-expert-popup.png` });
    const n0 = await page.evaluate(() => JSON.parse(localStorage.getItem("phragSiteEvents")).length);
    await pop.locator(".history-delete").first().click();
    await page.waitForTimeout(1000);
    ok("Delete removes an entry", (await page.evaluate(() => JSON.parse(localStorage.getItem("phragSiteEvents")).length)) === n0 - 1);

    // Acres on a new report.
    await page.click("#pick-btn");
    await page.click("#center-btn");
    await page.fill("#report-form [name=area_acres]", "3");
    await page.click("#report-form [type=submit]");
    await page.waitForSelector("#report-done:not([hidden])");
    const last = await page.evaluate(() => JSON.parse(localStorage.getItem("phragReports")).pop());
    ok("A new report keeps its acres", last.area_acres === 3, JSON.stringify(last.area_acres));
    await page.click("#pick-btn");
    await page.click("#center-btn");
    await page.fill("#report-form [name=area_acres]", "0");
    await page.click("#report-form [type=submit]");
    await page.waitForTimeout(300);
    ok("Zero acres is refused with a message", /Acres should be a number above 0/.test(await page.textContent("#form-msg"))
      || await page.evaluate(() => !document.querySelector("#report-form [name=area_acres]").validity.valid));
    await page.context().close();
  }

  // ---- Phone width ----
  {
    const page = await demoPage(browser, { width: 375 });
    const pop = await openPopup(page, "report-demo-1");
    const box = await pop.boundingBox();
    ok("Phone: the popup with history fits the screen", box.x >= 0 && box.x + box.width <= 375, JSON.stringify(box));
    await page.screenshot({ path: `${OUT}/timeline-phone.png` });
    await page.context().close();
  }

  // ---- Database without supabase/site-history.sql ----
  {
    const FAKE = "https://fakeproj.invalid";
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: `window.PHRAG_CONFIG = { supabaseUrl: "${FAKE}", supabaseKey: "k" };` }));
    await ctx.route(/supabase\.co/, (r) => r.abort());
    const inserts = [];
    await ctx.route(FAKE + "/**", (r) => {
      const req = r.request(), path = new (require("url").URL)(req.url()).pathname;
      const json = (b, s = 200) => r.fulfill({ status: s, contentType: "application/json", body: JSON.stringify(b) });
      if (path === "/rest/v1/public_site_events") return json({ code: "PGRST205", message: "Could not find the table 'public.public_site_events' in the schema cache" }, 404);
      if (path === "/rest/v1/reports" && req.method() === "POST") {
        const body = JSON.parse(req.postData()); inserts.push(body);
        if ("area_acres" in body) return json({ code: "PGRST204", message: "Could not find the 'area_acres' column of 'reports' in the schema cache" }, 400);
        return r.fulfill({ status: 201, body: "" });
      }
      if (path === "/rest/v1/public_reports") return json([{ ...REPORT, id: "11111111-1111-1111-1111-111111111111" }]);
      return json([]);
    });
    const page = await ctx.newPage();
    const errs = [];
    page.on("pageerror", (e) => errs.push(e.message));
    await page.goto(URL + "/map.html", { waitUntil: "load" });
    await page.waitForFunction(() => /community report/.test(document.getElementById("stats").textContent), null, { timeout: 15000 });
    const hasHistory = await page.evaluate(() => { const x = markers.find((m) => m.site.startsWith("report-")); x.m.openPopup(); return !!document.querySelector(".leaflet-popup .site-history"); });
    ok("Without the SQL: the map loads and popups show no history section", !hasHistory && errs.length === 0, errs.join(" | "));
    await page.click("#pick-btn");
    await page.click("#center-btn");
    await page.fill("#report-form [name=area_acres]", "1.5");
    await page.click("#report-form [type=submit]");
    await page.waitForSelector("#report-done:not([hidden])", { timeout: 8000 }).catch(() => {});
    ok("Without the SQL: a report with acres is saved without them, and says so",
      inserts.length === 2 && !("area_acres" in inserts[1]) && /Your acres couldn't be saved yet/.test(await page.textContent("#report-extra-note")),
      `${inserts.length} inserts · ${await page.textContent("#report-extra-note")}`);
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors.join(" || "));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
  process.exit(failed ? 1 : 0);
})();
