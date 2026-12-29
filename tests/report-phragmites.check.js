// Checks the "Neighborhood" page's new name, "Report Phragmites", and its two ways to report
// (see docs/evidence/report-phragmites.md). Demo mode only (config.js is replaced, Supabase is
// blocked). Run as in docs/testing.md.
const { chromium } = require("playwright");
const SP = process.env.OUT_DIR || "/tmp";
const URL = process.env.TARGET_URL || "http://localhost:8000";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };

async function demoContext(browser, { width = 1280, height = 900 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  return ctx;
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const watch = (p) => p.on("pageerror", (e) => errors.push(e.message));

  // 1. The menu says "Report Phragmites" everywhere, and no page says "Neighborhood" any more.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    for (const f of ["index.html", "map.html", "community.html", "identify.html", "team.html", "privacy.html", "login.html", "review.html", "404.html"]) {
      await page.goto(`${URL}/${f}`, { waitUntil: "domcontentloaded" });
      const label = await page.locator('#site-nav a[href="community.html"]').innerText();
      const html = await page.content();
      ok(`${f}: menu says Report Phragmites, no "Neighborhood" left`, label === "Report Phragmites" && !/Neighborhood/.test(html), label);
    }
    await ctx.close();
  }

  // 2. The page: title, heading, two ways to report, and the photo feed under them.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/community.html", { waitUntil: "domcontentloaded" });
    ok("Page title", /^Report Phragmites/.test(await page.title()), await page.title());
    ok("Heading", await page.locator("h1").innerText() === "Report Phragmites");
    const ways = await page.locator(".report-way strong").allInnerTexts();
    ok("Two ways to report: map and photo", JSON.stringify(ways) === JSON.stringify(["Put it on the map", "Share a photo"]), JSON.stringify(ways));
    ok("Menu marks it current", await page.locator("#site-nav a[aria-current=page]").innerText() === "Report Phragmites");
    await page.screenshot({ path: `${SP}/report-phragmites-desktop.png` });
    await page.click("text=Share a photo >> nth=0");
    await page.waitForTimeout(400);
    const top = await page.evaluate(() => document.getElementById("feed-start").getBoundingClientRect().top);
    ok("\"Share a photo\" scrolls to the photo feed", top >= 0 && top < 200, String(top));

    // "Put it on the map" opens the map with the report form ready for a pin.
    await Promise.all([page.waitForURL(/map\.html/), page.click(".report-way >> text=Put it on the map")]);
    await page.waitForSelector("#report-form:not([hidden])", { timeout: 8000 }).catch(() => {});
    ok("\"Put it on the map\": the map's report form is open", await page.locator("#report-form").isVisible());
    ok("\"Put it on the map\": the form asks for a pin", /place your pin/.test(await page.locator("#pick-info").innerText()));
    ok("\"Put it on the map\": #report is taken out of the address", !page.url().includes("#report"), page.url());
    const formTop = await page.evaluate(() => document.getElementById("report-form").getBoundingClientRect().top);
    ok("\"Put it on the map\": the form is on screen", formTop >= 0 && formTop < 900, String(formTop));
    await page.screenshot({ path: `${SP}/report-phragmites-map-form.png` });
    await page.reload({ waitUntil: "domcontentloaded" });
    await page.waitForTimeout(600);
    ok("Reloading the map doesn't reopen the form", await page.locator("#report-form").isHidden());
    await ctx.close();
  }

  // 3. Phone: the two buttons stack and the menu fits.
  {
    const ctx = await demoContext(browser, { width: 390, height: 844 });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/community.html", { waitUntil: "domcontentloaded" });
    const boxes = await page.locator(".report-way").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
    ok("Phone: the two ways stack", boxes[1] > boxes[0], JSON.stringify(boxes));
    ok("Phone: no sideways scrolling", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `${SP}/report-phragmites-phone.png` });
    await page.click(".nav-toggle");
    ok("Phone: Report Phragmites is in the menu", await page.locator("#site-nav a", { hasText: "Report Phragmites" }).isVisible());
    await ctx.close();
  }

  // 4. Narrowest desktop menu (961px, just above the phone layout) still fits on one line.
  {
    const ctx = await demoContext(browser, { width: 961, height: 700 });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/index.html", { waitUntil: "domcontentloaded" });
    const mids = await page.locator("#site-nav > a").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return Math.round(r.top + r.height / 2); }));
    ok("961px: menu links on one line, no sideways scrolling",
      Math.max(...mids) - Math.min(...mids) <= 4 && await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), JSON.stringify(mids));
    await page.screenshot({ path: `${SP}/report-phragmites-menu-961.png`, clip: { x: 0, y: 0, width: 961, height: 70 } });
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors.join(" / "));
  await browser.close();
  console.log(failed ? `${failed} FAILED` : "ALL PASSED");
  process.exit(failed ? 1 : 0);
})();
