// Checks the map fixes from the "use it like a real person" test (2026-11-29): report pin, phone flow,
// thank-you panel, photo and email on reports, expert shortcut, review notes kept, review map zoom,
// duplicate search results, and popups clear of the search bar.
// Demo mode (empty config.js, localStorage) plus a fake Supabase address answered by this script.
// The live database and the real address-search service are never touched.
//
// Run (needs Playwright; see docs/testing.md):
//   python3 tests/serve.py                           # in the project root
//   NODE_PATH=$HOME/.claude/skills/playwright/node_modules TARGET_URL=http://localhost:8000 node tests/map-usability.check.js
const { chromium, devices } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const DEMO_CONFIG = 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };';
const FAKE_CONFIG = 'window.PHRAG_CONFIG = { supabaseUrl: "https://fake-project.supabase.co", supabaseKey: "sb_publishable_fake" };';

const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
};

(async () => {
  const browser = await chromium.launch({ headless: true });
  const newPage = async (opts, config = DEMO_CONFIG) => {
    const ctx = await browser.newContext(opts);
    await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "text/javascript", body: config }));
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log("  pageerror:", e.message));
    return page;
  };
  const jpeg = await (async () => {
    const p = await browser.newPage();
    await p.setContent('<body style="margin:0"><div style="width:320px;height:240px;background:#8a7"></div></body>');
    const buf = await p.screenshot({ type: "jpeg", clip: { x: 0, y: 0, width: 320, height: 240 } });
    await p.close();
    return buf;
  })();
  // Fake address search: the same place twice, plus another.
  const fakeSearch = (page) => page.route("**/nominatim.openstreetmap.org/**", (r) => r.fulfill({
    contentType: "application/json", headers: { "access-control-allow-origin": "*" },
    body: JSON.stringify([
      { lat: "40.709", lon: "-111.951", display_name: "Decker Lake, West Valley City, Utah" },
      { lat: "40.709", lon: "-111.951", display_name: "Decker Lake, West Valley City, Utah" },
      { lat: "40.70", lon: "-111.94", display_name: "Decker Lake Station, West Valley City, Utah" },
    ]),
  }));

  // ---------- Visitor on a phone ----------
  {
    const page = await newPage({ ...devices["iPhone 13"] });
    let dialogs = 0;
    page.on("dialog", (d) => { dialogs++; d.accept(); });
    await fakeSearch(page);
    await page.goto(URL + "/map.html", { waitUntil: "networkidle" });

    await page.fill("#search-input", "Decker Lake");
    await page.click("#map-search [type=submit]");
    await page.waitForSelector("#search-results button");
    check("Duplicate search results are shown once", (await page.locator("#search-results button").count()) === 2);
    await page.click("#search-results button >> nth=0");

    // Open "How to read this map" (it replaced the legend): the gesture tip must go away.
    if (await page.isVisible("#map-help")) await page.click("#map-help-ok");
    await page.evaluate(() => { const h = document.getElementById("map-hint"); h.textContent = "tip"; h.hidden = false; });
    await page.click("#help-btn");
    check("Opening 'How to read this map' hides the gesture tip", await page.locator("#map-hint").isHidden());
    await page.click("#map-help-ok");

    await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
    await page.click("#pick-btn");
    await page.waitForTimeout(800);
    const mapTop = await page.evaluate(() => document.getElementById("map-wrap").getBoundingClientRect().top);
    check("Place a pin on a phone brings the map back into view", Math.abs(mapTop) < 80, `map top at ${Math.round(mapTop)}px`);

    await page.evaluate(() => map.closePopup()); // the search result's popup sits in the middle of the map
    const box = await page.locator("#map").boundingBox();
    await page.mouse.click(box.x + box.width * 0.3, box.y + box.height * 0.7);
    await page.waitForSelector(".report-pin");
    check("Your pin is orange and labelled, unlike the search pin",
      (await page.locator(".leaflet-marker-icon.report-pin").count()) === 1 &&
      (await page.textContent(".report-pin-label")).includes("Your sighting") &&
      (await page.locator(".leaflet-marker-icon:not(.report-pin)").count()) >= 1);
    check("On a phone, placing the pin says to scroll down for the form", (await page.textContent("#map-hint")).includes("Scroll down"));

    await page.setInputFiles("#report-form [name=photo]", { name: "reeds.jpg", mimeType: "image/jpeg", buffer: jpeg });
    check("The chosen photo is previewed", await page.locator("#report-preview").isVisible());
    await page.fill("#report-form [name=contact]", "pond.owner@example.com");
    check("Patch sizes have everyday comparisons", (await page.textContent("#report-form [name=patch_size]")).includes("parking space"));
    await page.click("#report-form [type=submit]");
    await page.waitForSelector("#report-done:not([hidden])");
    check("A thank-you panel says what happens next, with no browser pop-up", dialogs === 0 && (await page.textContent("#report-done")).includes("volunteer experts will check it"));
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("phragReports")).pop());
    check("The report keeps the photo and the email", saved.photo_path && saved.photo_path.startsWith("data:image/jpeg") && saved.contact === "pond.owner@example.com");
    await page.context().close();
  }

  // ---------- Popups open below the search bar ----------
  {
    const page = await newPage({ ...devices["iPhone 13"] });
    await page.goto(URL + "/map.html", { waitUntil: "networkidle" });
    await page.evaluate(() => {
      const near = map.containerPointToLatLng([map.getSize().x / 2, 30]); // a spot right under the search bar
      L.popup().setLatLng(near).setContent("<h4>Top of popup</h4><p>a</p><p>b</p>").openOn(map);
    });
    await page.waitForTimeout(800);
    const gap = await page.evaluate(() => document.querySelector(".leaflet-popup-content-wrapper").getBoundingClientRect().top - document.getElementById("map-search").getBoundingClientRect().bottom);
    check("A popup near the top opens below the search bar, not behind it", gap >= 0, `${Math.round(gap)}px below`);
    await page.context().close();
  }

  // ---------- Expert: shortcut, photo, email, notes kept, zoom ----------
  {
    const page = await newPage({ viewport: { width: 1280, height: 900 } });
    await page.addInitScript((photo) => {
      try {
        localStorage.setItem("phragDemoMember", "1");
        if (!localStorage.getItem("phragReports")) localStorage.setItem("phragReports", JSON.stringify([
          { id: "demo-1", lat: 41.03, lng: -112.0, observed_on: "2026-11-02", id_guess: "invasive", patch_size: "large", reporter: "Dana", notes: "big stand", status: "unverified", photo_path: photo, contact: "dana@example.com", created_at: "2026-11-03T00:00:00Z" },
          { id: "demo-2", lat: 40.23, lng: -111.66, observed_on: "2026-10-18", id_guess: "native", patch_size: "small", notes: "by the trail", status: "unverified", created_at: "2026-10-19T00:00:00Z" },
        ]));
      } catch (e) {}
    }, "data:image/jpeg;base64," + jpeg.toString("base64"));
    await page.goto(URL + "/map.html", { waitUntil: "networkidle" });
    await page.waitForFunction(() => document.getElementById("waiting-count").textContent === "2");
    const shortcutY = await page.evaluate(() => document.getElementById("expert-shortcut").getBoundingClientRect().top);
    check("Experts get a Review reports shortcut near the top of the panel", shortcutY < 400, `${Math.round(shortcutY)}px from top`);
    check("The map's quick list mentions the photo and email", (await page.textContent("#queue")).includes("photo attached, reporter left an email"));

    await page.click("#expert-shortcut a[href='review.html']");
    await page.waitForSelector("#app:not([hidden])");
    await page.click("#row-demo-1 button"); // the report with a photo and an email
    await page.waitForSelector("#detail-photo img");
    const mail = await page.getAttribute("#detail-facts a[href^='mailto:']", "href");
    check("The review page shows the photo and an Email the reporter link", !!mail && mail.startsWith("mailto:dana%40example.com?subject="));
    await page.waitForTimeout(300);
    const fit = await page.evaluate(() => {
      const ring = document.querySelector('#detail-map path[stroke-dasharray="5 5"]').getBoundingClientRect();
      const m = document.getElementById("detail-map").getBoundingClientRect();
      return { inside: ring.left >= m.left - 1 && ring.right <= m.right + 1 && ring.top >= m.top - 1 && ring.bottom <= m.bottom + 1, w: ring.width, mw: m.width };
    });
    check("The review map shows the whole 1 km circle the evidence counts", fit.inside && fit.w > 40, `circle ${Math.round(fit.w)}px in a ${Math.round(fit.mw)}px map`);

    await page.fill("#note", "Need a closer photo of the stem base.");
    await page.click("#skip-btn");
    await page.reload();
    await page.waitForSelector("#app:not([hidden])");
    await page.click("#row-demo-1 button");
    check("A typed note survives Skip and a page reload", (await page.inputValue("#note")) === "Need a closer photo of the stem base.");
    await page.click("[data-act=verified]");
    await page.waitForFunction(() => document.getElementById("count-verified").textContent === "1");
    const left = await page.evaluate(() => JSON.parse(localStorage.getItem("phragReviewDrafts") || "{}"));
    check("Saving the decision clears the kept note", !("demo-1" in left));
    await page.click("[data-tab=unverified]");
    check("The other report says no photo is attached", (await page.textContent("#detail-photo")).includes("No photo attached"));
    await page.context().close();
  }

  // ---------- Review page fits a phone ----------
  {
    const page = await newPage({ ...devices["iPhone 13"] });
    await page.addInitScript(() => {
      try {
        localStorage.setItem("phragDemoMember", "1");
        localStorage.setItem("phragReports", JSON.stringify([{ id: "demo-1", lat: 41.03, lng: -112.0, observed_on: "2026-11-02", id_guess: "invasive", patch_size: "large",
          notes: "Huge dense stand along the dike road, taller than me, fluffy purple-gray seed heads, nothing else growing in it.", status: "unverified", created_at: "2026-11-03T00:00:00Z" }]));
      } catch (e) {}
    });
    await page.goto(URL + "/review.html", { waitUntil: "networkidle" });
    await page.waitForSelector("#app:not([hidden])");
    const width = await page.evaluate(() => document.documentElement.scrollWidth);
    check("The review list fits a phone screen (no sideways scrolling)", width <= 390, `${width}px wide`);
    await page.context().close();
  }

  // ---------- Fake database without the new columns yet ----------
  {
    const page = await newPage({ viewport: { width: 1280, height: 900 } }, FAKE_CONFIG);
    const inserts = [];
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    await page.route("**/rest/v1/**", (r) => r.fulfill({ headers: cors, contentType: "application/json", body: "[]" }));
    await page.route("**/auth/v1/**", (r) => r.fulfill({ headers: cors, contentType: "application/json", body: "{}" }));
    await page.route("**/storage/v1/object/report-photos/**", (r) => {
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      r.fulfill({ headers: cors, contentType: "application/json", body: JSON.stringify({ Key: "report-photos/x.jpg" }) });
    });
    await page.route("**/rest/v1/reports*", (r) => {
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      if (r.request().method() !== "POST") return r.fulfill({ headers: cors, contentType: "application/json", body: "[]" });
      const body = JSON.parse(r.request().postData());
      inserts.push(body);
      if ("contact" in body || "photo_path" in body) return r.fulfill({ status: 400, headers: cors, contentType: "application/json", body: JSON.stringify({ code: "PGRST204", message: "Could not find the 'contact' column of 'reports' in the schema cache" }) });
      r.fulfill({ status: 201, headers: cors, body: "" });
    });
    await page.goto(URL + "/map.html", { waitUntil: "networkidle" });
    await page.click("#pick-btn");
    const box = await page.locator("#map").boundingBox();
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await page.setInputFiles("#report-form [name=photo]", { name: "reeds.jpg", mimeType: "image/jpeg", buffer: jpeg });
    await page.fill("#report-form [name=contact]", "a@example.com");
    await page.click("#report-form [type=submit]");
    await page.waitForSelector("#report-done:not([hidden])");
    const photoPath = inserts[0] && inserts[0].photo_path;
    check("The photo is uploaded under a random .jpg name", /^[0-9a-f-]{36}\.jpg$/.test(photoPath || ""), photoPath);
    check("If the new SQL isn't run yet, the report is still saved without the extras",
      inserts.length === 2 && !("contact" in inserts[1]) && !("photo_path" in inserts[1]) &&
      (await page.textContent("#report-extra-note")).includes("couldn't be saved yet"));
    await page.context().close();
  }

  await browser.close();
  const failed = results.filter((r) => !r).length;
  console.log(failed ? `\n${failed} FAILED` : `\nAll ${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})();
