// Checks the life-stage photos on the Identify page and the link to them from the map's report
// form (see docs/evidence/life-stages.md). Demo mode only (config.js is replaced, Supabase is
// blocked). Run as in docs/testing.md.
const { chromium } = require("playwright");
const SP = process.env.OUT_DIR || "/tmp";
const URL = process.env.TARGET_URL || "http://localhost:8000";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };

async function demoContext(browser, { width = 1280, height = 900, editor = false } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  if (editor) await ctx.addInitScript(() => { try { localStorage.setItem("phragDemoMember", "1"); } catch (e) {} });
  return ctx;
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const watch = (p) => p.on("pageerror", (e) => errors.push(e.message));

  // 1. Desktop: four photos in a row, each loaded, with a stage name, text and a credit link.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/identify.html#life-stages", { waitUntil: "load" });
    const figs = page.locator("#life-stages .life-stage");
    ok("Four life stages", await figs.count() === 4);
    await page.locator("#life-stages img").evaluateAll((imgs) => Promise.all(imgs.map((i) => { i.loading = "eager"; return i.decode().catch(() => {}); })));
    const loaded = await page.locator("#life-stages img").evaluateAll((imgs) => imgs.map((i) => i.complete && i.naturalWidth > 0));
    ok("Every photo loads", loaded.every(Boolean), JSON.stringify(loaded));
    const titles = await page.locator("#life-stages figcaption strong").allInnerTexts();
    ok("Stages run from beginning to end", /^Beginning/.test(titles[0]) && /^Middle/.test(titles[1]) && /^Late/.test(titles[2]) && /^End/.test(titles[3]), JSON.stringify(titles));
    const credits = await page.locator("#life-stages .credit").evaluateAll((els) => els.map((e) => ({ text: e.textContent, obs: e.querySelector('a[href*="inaturalist.org/observations/"]') !== null, lic: e.querySelector('a[href*="creativecommons.org"]') !== null })));
    ok("Every photo credits its photographer, links the observation and the license", credits.every((c) => c.obs && c.lic && /^Photo: /.test(c.text)), JSON.stringify(credits.map((c) => c.text)));
    const alts = await page.locator("#life-stages img").evaluateAll((imgs) => imgs.map((i) => i.alt));
    ok("Every photo has a description", alts.every((a) => a.length > 20), JSON.stringify(alts));
    const tops = await figs.evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
    ok("Desktop: the four sit in one row", new Set(tops).size === 1, JSON.stringify(tops));
    const bytes = await page.evaluate(() => performance.getEntriesByType("resource").filter((r) => r.name.includes("/images/life/")).reduce((n, r) => n + (r.encodedBodySize || r.transferSize || 0), 0));
    ok("The four photos together are under 600 KB", bytes > 0 && bytes < 600 * 1024, `${Math.round(bytes / 1024)} KB`);
    await page.locator("#life-stages").screenshot({ path: `${SP}/life-stages-desktop.png` });
    await ctx.close();
  }

  // 2. Phone: one per row, no sideways scrolling.
  {
    const ctx = await demoContext(browser, { width: 390, height: 844 });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/identify.html#life-stages", { waitUntil: "load" });
    const lefts = await page.locator("#life-stages .life-stage").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().left)));
    ok("Phone: one photo per row", new Set(lefts).size === 1, JSON.stringify(lefts));
    ok("Phone: no sideways scrolling", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.screenshot({ path: `${SP}/life-stages-phone.png` });
    await ctx.close();
  }

  // 3. Editors can change the captions but not the credits.
  {
    const ctx = await demoContext(browser, { editor: true });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/identify.html", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);
    await page.locator(".cms-bar button.cms-primary:visible").first().click();
    const editable = await page.evaluate(() => ({
      caption: document.querySelector('[data-edit="life-1-text"]').isContentEditable,
      credit: document.querySelector("#life-stages .credit").isContentEditable,
    }));
    ok("Editing: captions are editable, credits are not", editable.caption && !editable.credit, JSON.stringify(editable));
    await ctx.close();
  }

  // 4. The map's report form links to the photos in a new tab.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/map.html", { waitUntil: "domcontentloaded" });
    await page.click("#pick-btn");
    const link = page.locator('#report-form a[href="identify.html#life-stages"]');
    ok("Report form: links to the stage photos", await link.isVisible());
    ok("Report form: the link opens a new tab, so the report isn't lost", await link.getAttribute("target") === "_blank");
    await page.locator('select[name="plant_stage"]').scrollIntoViewIfNeeded();
    await page.locator("#report-form").screenshot({ path: `${SP}/life-stages-form.png` });
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors.join(" / "));
  await browser.close();
  console.log(failed ? `${failed} FAILED` : "ALL PASSED");
  process.exit(failed ? 1 : 0);
})();
