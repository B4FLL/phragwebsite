// Checks the fixes from the 2026-11-29 reviewer feedback (docs/feedback/2026-11-29-reviewers.md),
// in DEMO MODE (empty config.js, localStorage only; the live database is never touched).
//
// Run (needs Playwright; see docs/testing.md):
//   python3 tests/serve.py                           # in the project root
//   NODE_PATH=$HOME/.claude/skills/playwright/node_modules TARGET_URL=http://localhost:8000 node tests/feedback-fixes.check.js
const { chromium, devices } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const DEMO_CONFIG = 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };';

const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
};

(async () => {
  const browser = await chromium.launch({ headless: true });
  const newPage = async (opts) => {
    const ctx = await browser.newContext(opts);
    await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "text/javascript", body: DEMO_CONFIG }));
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log("  pageerror:", e.message));
    return page;
  };

  // Menu shows the current page; home page leads with the invasive count.
  {
    const page = await newPage({ viewport: { width: 1280, height: 800 } });
    for (const [pg, label] of [["index", "Project"], ["map", "Map"], ["community", "Report Phragmites"], ["identify", "Identify"]]) {
      await page.goto(`${URL}/${pg}.html`, { waitUntil: "domcontentloaded" });
      const cur = page.locator('.site-nav a[aria-current="page"]');
      const style = await cur.evaluate((a) => getComputedStyle(a).textDecorationLine);
      check(`${label} is underlined in the menu on its own page`, (await cur.textContent()).trim() === label && style.includes("underline"));
    }
    await page.goto(`${URL}/index.html`, { waitUntil: "networkidle" });
    await page.waitForSelector("#record-stats:not([hidden])");
    const invasive = Number((await page.textContent("#stat-invasive")).replace(/,/g, ""));
    const total = Number((await page.textContent("#stat-total")).replace(/,/g, ""));
    check("Home page shows how many records are reported as invasive", invasive > 0 && invasive < total, `${invasive} of ${total}`);

    await page.goto(`${URL}/identify.html`, { waitUntil: "domcontentloaded" });
    const ring = async (sel) => { await page.focus(sel); await page.keyboard.press("Shift+Tab"); await page.keyboard.press("Tab"); return page.evaluate((s) => getComputedStyle(document.activeElement).outlineColor, sel); };
    const light = await ring("main a"), dark = await ring(".site-nav a");
    check("Focus outline is dark green on the page and tan in the header", light === "rgb(31, 61, 43)" && dark === "rgb(201, 166, 107)", `${light} / ${dark}`);
    await page.context().close();
  }

  // Footer at the bottom of short pages; taller footer links; headings and landmarks; filter buttons.
  {
    const page = await newPage({ viewport: { width: 1280, height: 1400 } });
    for (const pg of ["login", "community", "identify"]) {
      await page.goto(`${URL}/${pg}.html`, { waitUntil: "networkidle" });
      const bottom = await page.evaluate(() => Math.round(document.querySelector(".site-footer").getBoundingClientRect().bottom));
      check(`${pg}: footer reaches the bottom of a tall window`, bottom >= 1399, `${bottom} of 1400`);
    }
    const heights = await page.$$eval(".site-footer a", (as) => as.filter((a) => a.offsetParent).map((a) => a.getBoundingClientRect().height));
    check("Footer links are at least 24px tall", heights.length > 0 && heights.every((h) => h >= 24), heights.map(Math.round).join(","));

    for (const pg of ["map", "identify", "privacy", "community"]) {
      await page.goto(`${URL}/${pg}.html`, { waitUntil: "domcontentloaded" });
      const levels = await page.$$eval("main h1, main h2, main h3, main h4, main h5, main h6", (hs) => hs.map((h) => +h.tagName[1]));
      const jumps = levels.some((l, i) => i > 0 && l > levels[i - 1] + 1);
      check(`${pg}: has a main landmark and no skipped heading level`, (await page.locator("main").count()) === 1 && levels[0] === 1 && !jumps, levels.join(""));
    }

    await page.goto(`${URL}/community.html`, { waitUntil: "domcontentloaded" });
    const pressed = () => page.$$eval("[data-guess]", (bs) => bs.filter((b) => b.getAttribute("aria-pressed") === "true").map((b) => b.dataset.guess).join(","));
    const before = await pressed();
    await page.click("[data-guess=native]");
    check("Neighborhood filter buttons tell screen readers which one is on", before === "all" && (await pressed()) === "native", `${before} -> ${await pressed()}`);
    await page.context().close();
  }

  // Phone map: on a first visit "How to read this map" opens, and the gesture tip follows once it's
  // closed; the tip doesn't cover the ? button; grey dots are explained in plain words.
  {
    const page = await newPage({ ...devices["iPhone 13"] });
    await page.goto(`${URL}/map.html`, { waitUntil: "networkidle" });
    await page.waitForSelector("#map-help:not([hidden])");
    await page.click("#map-help-ok");
    await page.waitForSelector("#map-hint:not([hidden])");
    const box = (s) => page.evaluate((s) => { const r = document.querySelector(s).getBoundingClientRect(); return { l: r.left, r: r.right, t: r.top, b: r.bottom }; }, s);
    const h = await box("#map-hint"), lg = await box("#help-btn");
    check("On a phone the map tip doesn't cover the ? button", h.r <= lg.l || lg.r <= h.l || h.b <= lg.t || lg.b <= h.t);
    check("Grey dots are explained in plain words", (await page.textContent("#map-help")).includes("not sure"));
    check("Herd panel no longer says the count is what a herd can graze", !(await page.textContent(".panel")).includes("roughly what it can graze"));
    await page.context().close();
  }

  await browser.close();
  const failed = results.filter((r) => !r).length;
  console.log(failed ? `\n${failed} FAILED` : `\nAll ${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})();
