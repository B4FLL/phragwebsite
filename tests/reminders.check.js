// Checks the no-email reminders (see docs/evidence/reminders.md): the reporter's private status link
// and "Your reports" box, the "Remind me to check this site again" calendar file and Google Calendar
// link after a check or treatment, and map.html?site=<id> links that open a site.
// Part 1 runs in demo mode; part 2 points config.js at a made-up address (fakeproj.invalid) and
// answers every request from this script. *.supabase.co is blocked. Run as in docs/testing.md.
const { chromium } = require("playwright");
const fs = require("fs");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const OUT = process.env.OUT_DIR || "/tmp";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];
const KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

async function demoContext(browser, seed = {}) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript((seed) => {
    try {
      if (!sessionStorage.getItem("s")) {
        sessionStorage.setItem("s", "1");
        localStorage.setItem("phragDemoMember", "1");
        for (const [k, v] of Object.entries(seed)) localStorage.setItem(k, v);
      }
    } catch (e) {}
  }, seed);
  return ctx;
}
const newPage = async (ctx) => { const p = await ctx.newPage(); p.on("pageerror", (e) => errors.push(e.message)); p.on("dialog", (d) => d.accept()); return p; };
const ready = (page) => page.waitForFunction(() => typeof markers !== "undefined" && markers.length > 100, null, { timeout: 30000 });
const emptySpot = (page) => page.evaluate(() => {
  for (let lat = 37.2; lat < 41.9; lat += 0.13) for (let lng = -113.9; lng < -109.2; lng += 0.17) {
    if (markers.every((x) => distanceKm(lat, lng, x.m.getLatLng().lat, x.m.getLatLng().lng) > 1.2)) return { lat, lng };
  }
});
async function sendReport(page) {
  const spot = await emptySpot(page);
  await page.click("#pick-btn");
  await page.evaluate((p) => setPin(L.latLng(p.lat, p.lng)), spot);
  await page.fill("#report-form [name=observed_on]", "2026-08-20");
  await page.selectOption("#report-form [name=id_guess]", "invasive");
  await page.selectOption("#report-form [name=patch_size]", "medium");
  await page.click("#report-form [type=submit]");
  await page.waitForSelector("#report-done:not([hidden])", { timeout: 10000 });
}
const icsLinesOk = (text) => text.endsWith("\r\n") && text.split("\r\n").every((l) => Buffer.byteLength(l) <= 75) && !/[^\r]\n/.test(text);

(async () => {
  const browser = await chromium.launch({ headless: true });

  // ---------- Part 1: demo ----------
  let key, reports;
  {
    const ctx = await demoContext(browser);
    const page = await newPage(ctx);
    await page.goto(URL + "/map.html", { waitUntil: "domcontentloaded" });
    await ready(page);
    ok("No 'Your reports' box before any report", await page.isHidden("#my-reports"));
    await sendReport(page);
    const link = await page.inputValue("#report-link");
    key = (link.match(/#my-report=(.+)$/) || [])[1];
    ok("After sending: a private link is shown", await page.isVisible("#report-link-box") && KEY_RE.test(key || "") && link.startsWith(URL + "/map.html#my-report="), link);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("phragReports")).pop());
    const mine = await page.evaluate(() => JSON.parse(localStorage.getItem("phragMyReports")));
    ok("...the key went with the report and is kept in this browser", saved.status_key === key && mine.length === 1 && mine[0].key === key);
    await page.waitForSelector("#my-reports:not([hidden])");
    ok("'Your reports' lists it as waiting", /Seen Aug 20, 2026/.test(await page.textContent("#my-reports-list")) && /Waiting for an expert/.test(await page.textContent("#my-reports-list")));
    await page.screenshot({ path: OUT + "/reminders-link.png" });

    // An expert verifies it (demo data lives in this browser).
    await page.evaluate(() => {
      const all = JSON.parse(localStorage.getItem("phragReports"));
      Object.assign(all[all.length - 1], { status: "verified", decided_at: "2026-08-25T15:00:00Z", expert_note: "Confirmed invasive. Thanks!" });
      localStorage.setItem("phragReports", JSON.stringify(all));
    });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForSelector("#my-reports-news:not([hidden])", { timeout: 10000 }).catch(() => {});
    const list = await page.textContent("#my-reports-list");
    ok("Next visit: a note that an expert checked it", /An expert has checked one of your reports/.test(await page.textContent("#my-reports-news")));
    ok("...the report shows Verified, the date, the note and New", /Verified by an expert on Aug 25, 2026/.test(list) && /Expert note: Confirmed invasive/.test(list) && /New/.test(list), list.slice(0, 200));
    await page.screenshot({ path: OUT + "/reminders-status.png" });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForFunction(() => /Verified/.test(document.getElementById("my-reports-list").textContent), null, { timeout: 10000 });
    ok("...and only once (seen after that)", await page.isHidden("#my-reports-news") && !/New/.test(await page.textContent("#my-reports-list")));
    reports = await page.evaluate(() => localStorage.getItem("phragReports"));

    // A check on an iNaturalist record, then the reminder.
    const site = await page.evaluate(() => { const x = markers.find((m) => m.rec.source === "iNaturalist" && shown.hasLayer(m.m)); x.m.openPopup(); return x.site; });
    await page.click(".leaflet-popup .history-actions button:has-text('Add a check')");
    await page.selectOption("#site-form [name=condition]", "still_there");
    await page.click("#site-form [type=submit]");
    await page.waitForSelector("#site-remind:not([hidden])", { timeout: 10000 });
    ok("After saving a check: 'Remind me to check this site again' appears", true);
    ok("...defaults to 3 months for a check", (await page.inputValue("#remind-when")) === "91");
    const g = new (require("url").URL)(await page.getAttribute("#remind-google", "href"));
    const in91 = new Date(); in91.setDate(in91.getDate() + 91);
    const ymd = (d) => `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
    ok("Google Calendar link: right day, title, and a link back to the site", g.host === "calendar.google.com" && g.searchParams.get("dates").startsWith(ymd(in91) + "/")
      && /Check the Phragmites site again/.test(g.searchParams.get("text")) && g.searchParams.get("details").includes("map.html?site=" + site), g.searchParams.get("dates"));
    const dl = page.waitForEvent("download");
    await page.click("#remind-ics");
    const d = await dl;
    const ics = fs.readFileSync(await d.path(), "utf8");
    ok("Calendar file: an all-day event with a reminder alarm", d.suggestedFilename().endsWith(".ics") && ics.includes("DTSTART;VALUE=DATE:" + ymd(in91)) && /BEGIN:VALARM[\s\S]*TRIGGER:PT9H[\s\S]*END:VALARM/.test(ics));
    ok("...valid lines (CRLF, folded at 75 bytes) and the site link", icsLinesOk(ics) && ics.replace(/\r\n /g, "").includes("map.html?site=" + site));
    ok("...and says it was saved", /Saved for/.test(await page.textContent("#remind-msg")));
    await page.selectOption("#remind-when", "summer");
    const summer = new URLSearchParams((await page.getAttribute("#remind-google", "href")).split("?")[1]).get("dates");
    const now = new Date(), y = now.getMonth() < 5 || (now.getMonth() === 5 && now.getDate() < 15) ? now.getFullYear() : now.getFullYear() + 1;
    ok("'Next summer' means mid-July, and the old 'Saved for' line is cleared", summer.startsWith(`${y}0715/${y}0716`) && !(await page.textContent("#remind-msg")), summer);
    await page.screenshot({ path: OUT + "/reminders-calendar.png" });
    await page.click("#remind-close");
    ok("'No thanks' closes it", await page.isHidden("#site-remind"));

    // A treatment defaults to next summer.
    await page.evaluate((s) => markers.find((m) => m.site === s).m.openPopup(), site);
    await page.click(".leaflet-popup .history-actions button:has-text('Log a treatment')");
    await page.selectOption("#site-form [name=method]", "mowing");
    await page.click("#site-form [type=submit]");
    await page.waitForSelector("#site-remind:not([hidden])", { timeout: 10000 });
    ok("After a treatment: defaults to next summer", (await page.inputValue("#remind-when")) === "summer");

    // The link in the event opens that site.
    await page.goto(URL + "/map.html?site=" + site, { waitUntil: "domcontentloaded" });
    await ready(page);
    await page.waitForSelector(".leaflet-popup", { timeout: 10000 }).catch(() => {});
    const opened = await page.evaluate((s) => { const x = markers.find((m) => m.site === s); return !!x && x.m.isPopupOpen ? x.m.isPopupOpen() || !!document.querySelector(".leaflet-popup") : !!document.querySelector(".leaflet-popup"); }, site);
    ok("map.html?site=<id> opens that site's popup", opened && /Site history/.test(await page.textContent(".leaflet-popup").catch(() => "")));
    // ...even when the filters hide that kind of record
    await page.evaluate(() => { document.querySelectorAll("[data-layer]").forEach((b) => { if (b.checked) b.click(); }); });
    await page.goto(URL + "/map.html?site=" + site, { waitUntil: "domcontentloaded" });
    await ready(page);
    await page.waitForSelector(".leaflet-popup", { timeout: 10000 }).catch(() => {});
    ok("...even when the filters hide it", !!(await page.$(".leaflet-popup")));
    await page.goto(URL + "/map.html?site=gbif-1", { waitUntil: "domcontentloaded" });
    await ready(page);
    await page.waitForTimeout(800);
    ok("A site that isn't there: says so", /isn't on the map/.test(await page.textContent("body")));
    await ctx.close();
  }

  // ---------- Part 1b: the private link on another device ----------
  {
    const ctx = await demoContext(browser, { phragReports: reports });
    const page = await newPage(ctx);
    await page.goto(URL + "/map.html#my-report=" + key, { waitUntil: "domcontentloaded" });
    await page.waitForSelector("#my-reports:not([hidden])", { timeout: 10000 });
    await page.waitForFunction(() => /Verified/.test(document.getElementById("my-reports-list").textContent), null, { timeout: 10000 });
    ok("Private link on another device: shows the report's status", /Verified by an expert/.test(await page.textContent("#my-reports-list")));
    ok("...the key is taken out of the address bar and kept", !page.url().includes("my-report") && (await page.evaluate(() => localStorage.getItem("phragMyReports"))).includes(key));
    await page.click("#my-reports-forget");
    ok("'Forget these' clears them", await page.isHidden("#my-reports") && !(await page.evaluate(() => localStorage.getItem("phragMyReports"))));
    await page.goto(URL + "/map.html#my-report=not-a-key", { waitUntil: "domcontentloaded" });
    await ready(page);
    ok("A link with a bad key is ignored", await page.isHidden("#my-reports") && !(await page.evaluate(() => localStorage.getItem("phragMyReports"))));
    await ctx.close();
  }

  // ---------- Part 2: connected (fake database) ----------
  for (const variant of ["old", "new"]) {
    const FAKE = "https://fakeproj.invalid";
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
    await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: `window.PHRAG_CONFIG = { supabaseUrl: "${FAKE}", supabaseKey: "fake-key" };` }));
    await ctx.route(/supabase\.co/, (r) => r.abort());
    const inserts = [], asked = [];
    await ctx.route(FAKE + "/**", async (r) => {
      const req = r.request(), u = new (require("url").URL)(req.url());
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
      if (req.method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      const json = (b, status = 200) => r.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(b) });
      if (u.pathname === "/rest/v1/reports" && req.method() === "POST") {
        const row = req.postDataJSON();
        inserts.push(row);
        if (variant === "old" && "status_key" in row) return json({ code: "PGRST204", message: "Could not find the 'status_key' column of 'reports' in the schema cache" }, 400);
        return json(null, 201);
      }
      if (u.pathname === "/rest/v1/rpc/report_status") {
        if (variant === "old") return json({ code: "PGRST202", message: "Could not find the function public.report_status(p_keys) in the schema cache" }, 404);
        const keys = req.postDataJSON().p_keys;
        asked.push(keys);
        return json(keys.map((k, i) => ({ key: k, status: i ? "unverified" : "rejected", decided_at: i ? null : "2026-09-01T10:00:00Z", observed_on: "2026-08-20", expert_note: i ? null : "This is native Phragmites." })));
      }
      if (u.pathname.startsWith("/rest/v1/rpc/")) return json(null);
      if (u.pathname.startsWith("/auth/v1/")) return json({});
      return json([]);
    });
    const page = await newPage(ctx);
    await page.goto(URL + "/map.html", { waitUntil: "domcontentloaded" });
    await ready(page);
    await sendReport(page);
    if (variant === "old") {
      ok("Older database: the report still goes without its key", inserts.length === 2 && !("status_key" in inserts[1]) && KEY_RE.test(inserts[0].status_key));
      ok("...no private link is offered and nothing is remembered", await page.isHidden("#report-link-box") && !(await page.evaluate(() => localStorage.getItem("phragMyReports"))));
      await page.evaluate((k) => localStorage.setItem("phragMyReports", JSON.stringify([{ key: k, observed_on: "2026-08-20", seen: "unverified" }])), "6f1c2a3b-4d5e-4f60-8a7b-9c0d1e2f3a4b");
      await page.reload({ waitUntil: "domcontentloaded" });
      await page.waitForFunction(() => /switched on yet/.test(document.getElementById("my-reports-list").textContent), null, { timeout: 10000 }).catch(() => {});
      ok("...and 'Your reports' says status checks aren't switched on yet", /switched on yet/.test(await page.textContent("#my-reports-list")));
    } else {
      ok("Connected: the key is sent with the report", inserts.length === 1 && KEY_RE.test(inserts[0].status_key));
      await page.waitForFunction(() => /not confirmed/.test(document.getElementById("my-reports-list").textContent), null, { timeout: 10000 }).catch(() => {});
      ok("...report_status is asked with only the key", asked.length >= 1 && asked[asked.length - 1].length === 1 && asked[asked.length - 1][0] === inserts[0].status_key);
      ok("...a rejected report says so, with the expert's note", /not confirmed/.test(await page.textContent("#my-reports-list")) && /This is native Phragmites/.test(await page.textContent("#my-reports-list")));
    }
    await ctx.close();
  }

  await browser.close();
  ok("No page errors", errors.length === 0, errors.join(" | "));
  console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
  process.exit(failed ? 1 : 0);
})();
