// Checks "Measure an area" on the map: the area math, which costs are worked out per acre, reading the
// cost table (including saved edits), counting records inside, and the buttons
// (see docs/evidence/quick-wins.md). Demo mode only. Run as in docs/testing.md.
const { chromium } = require("playwright");
// The map panel folds most of its sections (simpler map, Dec 2026): open the one holding a control first.
const unfold = (pg, sel) => pg.evaluate((s) => { const d = document.querySelector(s); const f = d && d.closest("details"); if (f) f.open = true; }, sel);
const URL = process.env.TARGET_URL || "http://localhost:8000";
const OUT = process.env.OUT_DIR || "/tmp";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];

async function demoPage(browser, content) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript((content) => {
    localStorage.setItem("phragSeenMapTip", "1");
    localStorage.setItem("phragReports", JSON.stringify([{ id: "demo-1", lat: 40.0, lng: -112.0, observed_on: "2026-06-01", id_guess: "invasive", patch_size: "large", status: "verified", created_at: "2026-06-01T00:00:00Z" }]));
    if (content) localStorage.setItem("phragContent", JSON.stringify(content));
  }, content);
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL + "/map.html", { waitUntil: "load" });
  await page.waitForFunction(() => /community report/.test(document.getElementById("stats").textContent), null, { timeout: 15000 });
  return page;
}
// Click the map at these lat/lngs.
async function clickAt(page, pts) {
  for (const ll of pts) {
    const { x, y } = await page.evaluate((ll) => { const p = map.latLngToContainerPoint(ll); const r = map.getContainer().getBoundingClientRect(); return { x: r.left + p.x, y: r.top + p.y }; }, ll);
    await page.mouse.click(x, y);
    await page.waitForTimeout(150);
  }
}
const SQUARE = [[39.995, -112.005], [40.005, -112.005], [40.005, -111.995], [39.995, -111.995]];

(async () => {
  const browser = await chromium.launch({ headless: true });
  {
    const page = await demoPage(browser);
    // A 0.01° square at 40°N is about 1,113 m × 853 m, so about 949,000 m² (234.6 acres).
    const m2 = await page.evaluate(() => phragArea.areaM2([{ lat: 40, lng: -112 }, { lat: 40.01, lng: -112 }, { lat: 40.01, lng: -111.99 }, { lat: 40, lng: -111.99 }]));
    ok("Area math: a 0.01° square at 40°N is about 949,000 m²", Math.abs(m2 - 949000) / 949000 < 0.005, String(Math.round(m2)));
    const parsed = await page.evaluate(() => ["About $100 per acre [1]", "$80–120 per acre", "$1,200 an acre", "Ranchers can pay about $20 per AUM", "Roughly $250–350 per collar", "Not in our sources yet"].map((t) => phragArea.perAcre(t)));
    ok("Only per-acre costs are multiplied out", JSON.stringify(parsed) === "[[100,100],[80,120],[1200,1200],null,null,null]", JSON.stringify(parsed));

    await page.evaluate(() => map.setView([40.0, -112.0], 14));
    await unfold(page, "#area-btn");
    await page.click("#area-btn");
    ok("Outlining turns on click-to-place (record dots don't steal clicks)", await page.evaluate(() => map.getContainer().classList.contains("picking")));
    await clickAt(page, SQUARE.slice(0, 2));
    ok("Two corners: asks for at least 3", /2 of at least 3/.test(await page.textContent("#area-info")));
    await clickAt(page, SQUARE.slice(2));
    await page.waitForTimeout(600);
    const text = await page.textContent("#area-result");
    const acres = parseFloat(((text.match(/About ([\d.,]+) acres/) || [])[1] || "0").replace(/,/g, ""));
    ok("Four corners: about 234.6 acres (0.01° square)", Math.abs(acres - 234.6) < 3, text.slice(0, 60));
    ok("Counts the community report inside", /1 record shown on the map lies inside: 1 invasive phragmites/.test(text), (text.match(/\d+ records?[^.]*\./) || [])[0]);
    const mow = +(((text.match(/Mowing or trampling: about \$([\d,]+) for this area \(\$100 per acre\)/) || [])[1] || "0").replace(/,/g, ""));
    ok("Mowing cost worked out from $100 per acre (exact area × $100)", Math.abs(mow - 234.6 * 100) < 234.6 * 100 * 0.01, (text.match(/Mowing[^.]*\./) || [])[0]);
    ok("Grazing and collars quoted, not multiplied", /Cattle grazing: Ranchers can pay about \$20 per AUM.*not a per-acre cost/.test(text) && /Virtual fence collars: Roughly \$250–350 per collar.*not a per-acre cost/.test(text));
    ok("Herbicide: 'Not in our sources yet'", /Herbicide in the fall: Not in our sources yet/.test(text));
    await page.screenshot({ path: `${OUT}/area-tool.png` });
    await page.click("#area-undo");
    ok("Undo removes a corner", (await page.evaluate(() => phragArea.points().length)) === 3);
    await page.click("#area-done");
    ok("Done stops adding corners and keeps the result", !(await page.evaluate(() => map.getContainer().classList.contains("picking")))
      && /acres/.test(await page.textContent("#area-result")) && (await page.textContent("#area-btn")) === "Outline a new area");
    await page.click("#area-clear");
    ok("Start over clears it", (await page.evaluate(() => phragArea.points().length)) === 0 && await page.locator("#area-tools").isHidden());

    // Keyboard: pan the map and add its center each time.
    await unfold(page, "#area-btn");
    await page.click("#area-btn");
    for (const d of [[0, 0], [200, 0], [0, 200]]) { await page.evaluate((d) => map.panBy(d, { animate: false }), d); await page.click("#area-center"); }
    ok("Keyboard: 'Add the center of the map' three times makes an area", (await page.evaluate(() => phragArea.points().length)) === 3 && /acres/.test(await page.textContent("#area-result")));
    await page.click("#pick-btn");
    ok("Starting a report stops outlining", (await page.textContent("#area-btn")) === "Outline a new area");
    await page.context().close();
  }
  {
    // An editor changed the mowing cost with Edit page, and added a fifth method.
    const page = await demoPage(browser, { "compare-2-cost": "About $80–120 per acre [1]", "compare-5-method": "Burning", "compare-5-cost": "$50 per acre" });
    await page.evaluate(() => map.setView([40.0, -112.0], 14));
    await unfold(page, "#area-btn");
    await page.click("#area-btn");
    await clickAt(page, SQUARE);
    await page.waitForTimeout(800);
    const text = await page.textContent("#area-result");
    ok("Saved edits to the cost table are used (a range, and a new row)", /Mowing or trampling: about \$[\d,]+–\$[\d,]+ for this area \(\$80–120 per acre\)/.test(text) && /Burning: about \$[\d,]+ for this area/.test(text), (text.match(/Mowing[^.]*\./) || [])[0]);
    await page.context().close();
  }
  ok("No page errors", errors.length === 0, errors.join(" || "));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
  process.exit(failed ? 1 : 0);
})();
