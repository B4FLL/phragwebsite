// Checks the GIS downloads on the map (KML and zipped Shapefile) and the Darwin Core export of verified
// reports on the review dashboard (see docs/evidence/quick-wins.md). Demo mode only.
// The Shapefile is also opened with a real reader when SHP_PYTHON points to a Python that has pyshp
// installed (pip install pyshp); without it, the zip and file headers are checked here.
// Run as in docs/testing.md.
const { chromium } = require("playwright");
// The map panel folds most of its sections (simpler map, Dec 2026): open the one holding a control first.
const unfold = (pg, sel) => pg.evaluate((s) => { const d = document.querySelector(s); const f = d && d.closest("details"); if (f) f.open = true; }, sel);
const fs = require("fs");
const path = require("path");
const { execFileSync } = require("child_process");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const OUT = process.env.OUT_DIR || "/tmp";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];

const REPORTS = [
  { id: "demo-1", lat: 40.52345, lng: -111.88765, observed_on: "2026-06-01", id_guess: "invasive", patch_size: "large", area_acres: 2.5,
    notes: "Along the canal, café sign", reporter: "Sam Kid", contact: "kid@example.org", status: "verified", expert_note: "Confirmed: tan stems", created_at: "2026-06-02T10:00:00Z" },
  { id: "demo-2", lat: 40.6, lng: -111.9, observed_on: "2026-07-01", id_guess: "unsure", patch_size: "small", notes: "", status: "unverified", created_at: "2026-07-01T10:00:00Z" },
];
const EVENTS = [{ id: "e1", site: "report-demo-1", kind: "treatment", happened_on: "2026-09-20", method: "herbicide", done_by: "Weed crew & Sons <Utah>", outcome: "worked", created_at: "2026-09-20T10:00:00Z" }];

async function demoPage(browser, url) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript(({ reports, events }) => {
    localStorage.setItem("phragDemoMember", "1");
    localStorage.setItem("phragSeenMapTip", "1");
    localStorage.setItem("phragReports", JSON.stringify(reports));
    localStorage.setItem("phragSiteEvents", JSON.stringify(events));
  }, { reports: REPORTS, events: EVENTS });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("dialog", (d) => d.accept());
  await page.goto(URL + url, { waitUntil: "load" });
  return page;
}
const grab = async (page, click) => {
  const [dl] = await Promise.all([page.waitForEvent("download"), click()]);
  const file = path.join(OUT, dl.suggestedFilename());
  await dl.saveAs(file);
  return file;
};

(async () => {
  const browser = await chromium.launch({ headless: true });

  // ---- Map: KML and Shapefile ----
  {
    const page = await demoPage(browser, "/map.html");
    await page.waitForFunction(() => /public record/.test(document.getElementById("stats").textContent), null, { timeout: 15000 });
    await page.evaluate(() => { document.querySelector(".panel-fold").open = true; });
    const shown = await page.evaluate(() => visibleMarkers().length);

    await unfold(page, "#dl-kml");
    const kmlFile = await grab(page, () => page.click("#dl-kml"));
    const kml = fs.readFileSync(kmlFile, "utf8");
    const placemarks = (kml.match(/<Placemark>/g) || []).length;
    const parsed = await page.evaluate((t) => { const d = new DOMParser().parseFromString(t, "application/xml"); return { err: !!d.querySelector("parsererror"), n: d.getElementsByTagName("Placemark").length }; }, kml);
    ok("KML is valid XML with one placemark per shown record", !parsed.err && parsed.n === shown && placemarks === shown, `${parsed.n} of ${shown}`);
    const rep = kml.split("<Placemark>").find((p) => /Source: Community report/.test(p)) || "";
    ok("KML placemark has [lng,lat] and the treatment, with & and < escaped", /<coordinates>-111\.8\d*,40\.5\d*,0<\/coordinates>/.test(rep)
      && rep.includes("Herbicide by Weed crew &amp; Sons &lt;Utah&gt; (it worked)") && !rep.includes("Sons <Utah>"), rep.slice(0, 160));
    ok("KML is colored by kind", /<Style id="invasive"><IconStyle><color>ff2b39c0<\/color>/.test(kml));

    await unfold(page, "#dl-shp");
    const zipFile = await grab(page, () => page.click("#dl-shp"));
    const zip = fs.readFileSync(zipFile);
    const names = [];
    for (let i = 0; i + 4 < zip.length; i++) if (zip.readUInt32LE(i) === 0x04034b50) { const n = zip.readUInt16LE(i + 26); names.push(zip.slice(i + 30, i + 30 + n).toString()); }
    ok("Shapefile zip holds .shp .shx .dbf .prj .cpg", ["shp", "shx", "dbf", "prj", "cpg"].every((x) => names.includes("utah-phragmites." + x)), names.join(" "));
    // CRCs match (checked with the page's own crc32 against Node's zlib if available).
    const zlib = require("zlib");
    let crcOk = typeof zlib.crc32 === "function";
    if (crcOk) {
      for (let i = 0; i + 4 < zip.length; i++) if (zip.readUInt32LE(i) === 0x04034b50) {
        const crc = zip.readUInt32LE(i + 14), size = zip.readUInt32LE(i + 18), n = zip.readUInt16LE(i + 26);
        if (zlib.crc32(zip.slice(i + 30 + n, i + 30 + n + size)) !== crc) crcOk = false;
      }
    }
    ok("Zip checksums are right", crcOk || typeof zlib.crc32 !== "function");

    if (process.env.SHP_PYTHON) {
      const dir = path.join(OUT, "shp-unzipped");
      fs.mkdirSync(dir, { recursive: true });
      execFileSync("unzip", ["-o", "-q", zipFile, "-d", dir]);
      const out = JSON.parse(execFileSync(process.env.SHP_PYTHON, ["-I", "-c", `
import json, shapefile, sys
r = shapefile.Reader(sys.argv[1], encoding="utf-8")
recs = r.records()
rep = [x for x in recs if x["SOURCE"] == "Community report"]
print(json.dumps({"n": len(r), "type": r.shapeTypeName, "fields": [f[0] for f in r.fields[1:]],
  "bbox": list(r.bbox), "first": list(r.shape(0).points[0]),
  "rep": dict(rep[0].as_dict()) if rep else None}))`, path.join(dir, "utah-phragmites")]).toString());
      ok("A real Shapefile reader (pyshp) opens it: points, one per record", out.n === shown && out.type === "POINT", `${out.n} ${out.type}`);
      ok("Its fields include acres and history", ["ACRES", "LASTCHECK", "LASTCOND", "TREATMENTS"].every((f) => out.fields.includes(f)));
      ok("Community report row: acres, treatment, UTF-8 text intact", out.rep && out.rep.ACRES === 2.5 && out.rep.TREATMENTS.includes("Herbicide by Weed crew & Sons <Utah>")
        && out.bbox[0] < -109 && out.bbox[1] > 36, JSON.stringify(out.rep));
    } else console.log("SKIP  pyshp check (set SHP_PYTHON to a Python with pyshp)");
    await page.context().close();
  }

  // ---- Review dashboard: Darwin Core ----
  {
    const page = await demoPage(browser, "/review.html");
    await page.waitForTimeout(1500);
    const file = await grab(page, () => page.click("#dwc-btn"));
    const text = fs.readFileSync(file, "utf8").replace(/^﻿/, "");
    const lines = text.trim().split(/\r\n/);
    const head = lines[0].replace(/"/g, "").split(",");
    ok("Darwin Core file: only verified reports", lines.length === 2, `${lines.length - 1} rows`);
    ok("Darwin Core columns", ["occurrenceID", "scientificName", "eventDate", "decimalLatitude", "decimalLongitude", "identificationVerificationStatus", "organismQuantity"].every((c) => head.includes(c)));
    const row = lines[1];
    ok("Exact location, subspecies, expert note, acres", /"40\.523450","-111\.887650"/.test(row) && /Phragmites australis subsp\. australis/.test(row)
      && /Confirmed: tan stems/.test(row) && /"2\.5","acres"/.test(row), row);
    ok("No reporter name or email", !/Sam Kid|kid@example\.org/.test(text));
    await page.context().close();
  }

  ok("No page errors", errors.length === 0, errors.join(" || "));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
  process.exit(failed ? 1 : 0);
})();
