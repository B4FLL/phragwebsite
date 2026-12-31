// Checks the simpler map (see docs/evidence/simpler-map.md): the three kind chips over the map,
// older records and gone sites hidden by default, community reports drawn as pins (✓ when verified),
// the panel's two big buttons and folded sections, popups that read title / one line / More details,
// and the "How to read this map" box. Runs in demo mode with made-up reports and site events saved in
// this browser; *.supabase.co and map services are blocked. Run as in docs/testing.md.
const { chromium } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const OUT = process.env.OUT_DIR || "/tmp";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];

const REPORTS = [
  { id: "demo-a", lat: 40.76, lng: -111.89, observed_on: "2026-07-01", id_guess: "invasive", patch_size: "large", status: "verified", created_at: "2026-07-01T00:00:00Z" },
  { id: "demo-b", lat: 40.70, lng: -111.95, observed_on: "2025-08-01", id_guess: "unsure", patch_size: "small", status: "unverified", created_at: "2025-08-01T00:00:00Z", notes: "By the canal" },
  { id: "demo-c", lat: 41.73, lng: -111.83, observed_on: "2026-06-01", id_guess: "invasive", patch_size: "medium", status: "unverified", created_at: "2026-06-01T00:00:00Z" },
];
// demo-a was treated; demo-c's last check found none.
const EVENTS = [
  { id: "demo-ev-1", site: "report-demo-a", kind: "treatment", happened_on: "2026-09-20", method: "herbicide", outcome: "not_checked", created_at: "2026-09-20T00:00:00Z" },
  { id: "demo-ev-2", site: "report-demo-c", kind: "check", happened_on: "2026-10-01", condition: "gone", created_at: "2026-10-01T00:00:00Z" },
];

async function openMap(ctx, seedHelpSeen) {
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL + "/map.html", { waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof markers !== "undefined" && markers.length > 100 && document.querySelector(".chip-count").textContent !== "", null, { timeout: 30000 });
  return page;
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co|tile\.openstreetmap|arcgisonline|arcgis\.com|trustlands|blm\.gov|nominatim/, (r) => r.abort());
  await ctx.addInitScript(([reports, events]) => {
    try {
      if (!sessionStorage.getItem("s")) {
        sessionStorage.setItem("s", "1");
        localStorage.setItem("phragReports", JSON.stringify(reports));
        localStorage.setItem("phragSiteEvents", JSON.stringify(events));
      }
    } catch (e) {}
  }, [REPORTS, EVENTS]);
  let page = await openMap(ctx);

  // ---------- How to read this map ----------
  ok("First visit: 'How to read this map' is open", await page.isVisible("#map-help"));
  await page.screenshot({ path: `${OUT}/simpler-map-first-visit.png` });
  await page.click("#map-help-ok");
  ok("'Got it' closes it", !(await page.isVisible("#map-help")));
  await page.reload({ waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof markers !== "undefined" && markers.length > 100, null, { timeout: 30000 });
  ok("Second visit: it stays closed", !(await page.isVisible("#map-help")));
  await page.click("#help-btn");
  ok("The ? button brings it back", await page.isVisible("#map-help"));
  await page.keyboard.press("Escape");
  ok("Esc closes it", !(await page.isVisible("#map-help")));

  // ---------- Kind chips ----------
  const chips = await page.$$eval(".kind-chip", (c) => c.map((x) => x.textContent.replace(/\s+/g, " ").trim()));
  ok("Three chips: Invasive, Native, Not sure which kind", chips.length === 3 && /^Invasive \d/.test(chips[0]) && /^Native \d/.test(chips[1]) && /^Not sure which kind [\d,]+$/.test(chips[2]), JSON.stringify(chips));
  const counts = await page.evaluate(() => {
    const vis = visibleMarkers(true), n = (c) => vis.filter((x) => c.includes(x.cat)).length;
    const shown = [...document.querySelectorAll(".chip-count")].map((e) => Number(e.textContent.replace(/,/g, "")));
    return { shown, expect: [n(["invasive"]), n(["native"]), n(["unspecified", "unsure"])] };
  });
  ok("Chip counts match the records they stand for", JSON.stringify(counts.shown) === JSON.stringify(counts.expect), JSON.stringify(counts));
  const before = await page.evaluate(() => visibleMarkers().filter((x) => x.cat === "invasive").length);
  await page.click(".kind-chip:has-text('Invasive')");
  const after = await page.evaluate(() => ({ inv: visibleMarkers().filter((x) => x.cat === "invasive").length, off: document.querySelector(".kind-chip").classList.contains("off") }));
  ok("Tapping Invasive hides invasive records and greys the chip", before > 0 && after.inv === 0 && after.off, `${before} -> ${after.inv}`);
  await page.click(".kind-chip:has-text('Invasive')");
  await page.click(".kind-chip:has-text('Not sure')");
  const unsureGone = await page.evaluate(() => visibleMarkers().filter((x) => x.cat === "unspecified" || x.cat === "unsure").length);
  ok("'Not sure which kind' covers both unidentified records and 'not sure' reports", unsureGone === 0, unsureGone);
  await page.click(".kind-chip:has-text('Not sure')");
  for (const name of ["Invasive", "Native", "Not sure"]) await page.click(`.kind-chip:has-text('${name}')`);
  ok("All three off: a message says how to bring them back", await page.isVisible("#filters-empty"));
  for (const name of ["Invasive", "Native", "Not sure"]) await page.click(`.kind-chip:has-text('${name}')`);
  ok("Message goes away again", !(await page.isVisible("#filters-empty")));
  const colours = await page.evaluate(() => [...new Set(markers.filter((x) => x.m instanceof L.CircleMarker).map((x) => x.m.options.fillColor))].sort());
  ok("Dots use only three colours", colours.length === 3, JSON.stringify(colours));

  // ---------- Older and gone hidden by default ----------
  const hidden = await page.evaluate(() => ({ old: markers.filter((x) => x.old).length, oldShown: visibleMarkers().filter((x) => x.old).length, goneShown: visibleMarkers().filter((x) => x.gone).length, stats: $("stats").textContent }));
  ok("Older records are hidden by default", hidden.old > 0 && hidden.oldShown === 0, `${hidden.old} old`);
  ok("Gone sites are hidden by default", hidden.goneShown === 0);
  ok("The counts line says older records are hidden", /older records are hidden/.test(hidden.stats), hidden.stats);
  await page.click("summary:has-text('Filters')");
  await page.check("#show-old");
  await page.check("#show-gone");
  const shownNow = await page.evaluate(() => ({ old: visibleMarkers().filter((x) => x.old).length, gone: visibleMarkers().filter((x) => x.gone).length, stats: $("stats").textContent }));
  ok("Switches bring older records and gone sites back", shownNow.old === hidden.old && shownNow.gone >= 1, JSON.stringify(shownNow));
  ok("Counts line follows the switch", /drawn faded/.test(shownNow.stats), shownNow.stats);
  await page.uncheck("#show-old");
  await page.uncheck("#show-gone");

  // ---------- Report pins ----------
  const pins = await page.evaluate(() => markers.filter((x) => x.site.startsWith("report-")).map((x) => {
    const el = x.m.getElement && x.m.getElement();
    return { site: x.site, pin: x.m instanceof L.Marker, check: el ? el.querySelector(".rp-check").textContent : null, cls: el ? el.querySelector(".rp-pin").className : null };
  }));
  const a = pins.find((p) => p.site === "report-demo-a"), b = pins.find((p) => p.site === "report-demo-b");
  ok("Community reports are pins", pins.length === 3 && pins.every((p) => p.pin), JSON.stringify(pins));
  ok("Verified report pin has a ✓, unverified has none", a && a.check === "✓" && b && b.check === "", JSON.stringify([a, b]));
  ok("Pins take their kind's colour", a && /rp-invasive/.test(a.cls) && b && /rp-unsure/.test(b.cls));
  ok("No black 'treated' rings any more", await page.evaluate(() => !markers.some((x) => x.m instanceof L.FeatureGroup)));

  // ---------- Popups ----------
  await page.evaluate(() => { const x = markers.find((m) => m.site === "report-demo-a"); map.setView(x.m.getLatLng(), 13); x.m.openPopup(); });
  await page.waitForSelector(".leaflet-popup .popup-sub");
  await page.waitForTimeout(400);
  const pop = await page.evaluate(() => {
    const p = document.querySelector(".leaflet-popup .popup");
    const kids = [...p.children].map((c) => c.className || c.tagName);
    const box = document.querySelector(".leaflet-popup").getBoundingClientRect(), chips = $("kind-chips").getBoundingClientRect();
    return { title: p.querySelector("h4").textContent, sub: p.querySelector(".popup-sub").textContent, kids, moreOpen: p.querySelector(".popup-more").open,
      treated: p.textContent.includes("Treated:"), clear: box.top >= chips.bottom - 1, notesHidden: !p.querySelector(".popup-more").open };
  });
  ok("Popup title is the kind", pop.title === "Invasive Phragmites", pop.title);
  ok("One line under it: verified, seen, county", /✓ Verified by an expert · Seen .*2026 · Salt Lake County/.test(pop.sub), pop.sub);
  ok("Order: title, line, cow card, facts, More details, site history", pop.kids[0] === "H4" && pop.kids[1] === "popup-sub" && pop.kids[2] === "cow-card" && pop.kids.indexOf("popup-more") < pop.kids.indexOf("site-history"), JSON.stringify(pop.kids));
  ok("More details starts folded", pop.moreOpen === false);
  ok("Treatment shows as a line in the popup", pop.treated);
  ok("Popup opens below the chips, not under them", pop.clear);
  await page.screenshot({ path: `${OUT}/simpler-map-popup.png` });
  await page.click(".leaflet-popup summary:has-text('More details')");
  ok("More details opens to show the size", await page.isVisible(".leaflet-popup .popup-more p:has-text('Size')"));
  await page.evaluate(() => map.closePopup());

  // ---------- Panel ----------
  const panel = await page.evaluate(() => ({
    pick: $("pick-btn").textContent.trim(), nearby: $("nearby-btn").textContent.trim(),
    pickFirst: $("pick-btn").getBoundingClientRect().top < $("nearby-btn").getBoundingClientRect().top,
    folds: [...document.querySelectorAll(".panel > details.panel-fold > summary")].map((s) => s.textContent.trim()),
    open: [...document.querySelectorAll(".panel > details.panel-fold")].filter((d) => d.open).length,
  }));
  ok("Two big buttons: Report Phragmites, then Find Phragmites near me", /Report Phragmites/.test(panel.pick) && /Find Phragmites near me/.test(panel.nearby) && panel.pickFirst, JSON.stringify(panel));
  ok("The rest is folded: Filters, Map layers, This time of year, Tools, About this data",
    JSON.stringify(panel.folds) === JSON.stringify(["Filters", "Map layers", "This time of year", "Tools: measure, share, download", "About this data"]) && panel.open === 1, JSON.stringify(panel.folds));
  await page.screenshot({ path: `${OUT}/simpler-map-desktop.png` });

  // ---------- Downloads still follow the filters ----------
  await page.click(".kind-chip:has-text('Native')");
  await page.click("summary:has-text('Tools')");
  const [dl] = await Promise.all([page.waitForEvent("download"), page.click("#dl-csv")]);
  const csv = require("fs").readFileSync(await dl.path(), "utf8");
  const rows = csv.trim().split(/\r?\n/).length - 1;
  const expectRows = await page.evaluate(() => visibleMarkers().length);
  ok("CSV download follows the chips", rows === expectRows && !/,native,/.test(csv), `${rows} rows, expected ${expectRows}`);
  await page.click(".kind-chip:has-text('Native')");

  // ---------- Phone ----------
  const phone = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  await phone.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await phone.route(/supabase\.co|tile\.openstreetmap|arcgisonline|arcgis\.com|trustlands|blm\.gov|nominatim/, (r) => r.abort());
  page = await openMap(phone);
  const ph = await page.evaluate(() => {
    const row = $("kind-chips").getBoundingClientRect(), last = [...document.querySelectorAll(".kind-chip")].pop().getBoundingClientRect();
    const help = $("map-help").getBoundingClientRect(), okBtn = $("map-help-ok").getBoundingClientRect(), wrap = $("map-wrap").getBoundingClientRect();
    return { fits: last.right <= row.right + 1, sideways: document.documentElement.scrollWidth > innerWidth, helpBelowChips: help.top >= row.bottom, okVisible: okBtn.bottom <= help.bottom && okBtn.bottom <= wrap.bottom };
  });
  ok("Phone: all three chips fit", ph.fits, JSON.stringify(ph));
  ok("Phone: no sideways scroll", !ph.sideways);
  ok("Phone: the help box sits below the chips and 'Got it' is in view", ph.helpBelowChips && ph.okVisible, JSON.stringify(ph));
  await page.screenshot({ path: `${OUT}/simpler-map-phone.png` });

  ok("No page errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nALL PASSED");
  process.exit(failed ? 1 : 0);
})();
