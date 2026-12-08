// Checks the language picker (translate.js): English never contacts Google, a chosen language
// translates both the HTML text and text saved by editors, Edit page is blocked while translated,
// Arabic flips the page right-to-left but keeps the map left-to-right, and picking English undoes it.
// Needs internet (Google Translate). Run as in docs/testing.md, with tests/serve.py running.
const { chromium } = require("playwright");
const SP = process.env.OUT_DIR || "/tmp";
const URL = process.env.TARGET_URL || "http://localhost:8000";
const host = new globalThis.URL(URL).hostname;
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };

// Demo mode (empty config.js) with a signed-in demo editor and one saved edit, so we can check
// that editor-saved text is translated too and that Edit page is blocked.
const EDITED = "Our team counted many reeds near the lake this summer";
async function demoContext(browser, lang) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.addInitScript((t) => {
    try {   // also runs in Google's sandboxed frame, which has no storage
      localStorage.setItem("phragDemoMember", "1");
      localStorage.setItem("phragContent", JSON.stringify({ "hero-lead": t }));
    } catch (e) {}
  }, EDITED);
  if (lang) await ctx.addCookies([{ name: "googtrans", value: "/en/" + lang, domain: host, path: "/" }]);
  return ctx;
}
// Wait until Google has translated the page (it adds a class) and the given element no longer
// shows its English text. Saved edits from the database can arrive after Google's first pass and
// put English back for a moment; Google translates them again, so wait for the text, not a timer.
const waitTranslated = (page, sel = "h1", english = "Taking on invasive Phragmites") => page.waitForFunction(([s, en]) =>
  /translated-(ltr|rtl)/.test(document.documentElement.className) && document.querySelector(s) && !document.querySelector(s).innerText.includes(en),
  [sel, english], { timeout: 20000 }).catch(() => {}).then(() => page.waitForTimeout(1500));   // on timeout, the checks below report FAIL

(async () => {
  const browser = await chromium.launch({ headless: true });

  // 1. English: picker present, no request to Google.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage();
    const google = [];
    page.on("request", (r) => { if (/translate\.google|translate\.googleapis/.test(r.url())) google.push(r.url()); });
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await page.waitForTimeout(1500);
    const n = await page.locator(".site-nav .lang-list button").count();
    ok("English: picker has 33 choices", n === 33, `found ${n}`);
    ok("English: button reads English, card closed", (await page.locator(".lang-toggle .lang-label").innerText()) === "English" && await page.locator("#lang-panel").isHidden());
    await page.click(".lang-toggle");
    ok("English: button opens the card with the search box focused", await page.locator("#lang-panel").isVisible() && await page.evaluate(() => document.activeElement.classList.contains("lang-search")));
    await page.keyboard.type("tamil");
    const shown = await page.locator(".lang-list li:not([hidden]) button").allInnerTexts();
    ok("English: search 'tamil' leaves only Tamil", shown.length === 1 && shown[0].includes("தமிழ்"), JSON.stringify(shown));
    await page.screenshot({ path: `${SP}/translate-picker-search.png` });
    await page.keyboard.press("Escape");
    ok("English: Escape closes the card", await page.locator("#lang-panel").isHidden());
    await page.click(".lang-toggle");
    await page.waitForTimeout(200);
    await page.screenshot({ path: `${SP}/translate-picker-open.png` });
    await page.mouse.click(400, 600);
    ok("English: clicking elsewhere closes the card", await page.locator("#lang-panel").isHidden());
    ok("English: no request to Google", google.length === 0, google[0] || "");
    ok("English: editor-saved text shown", (await page.locator('[data-edit="hero-lead"]').innerText()).includes(EDITED));
    await ctx.close();
  }

  // 2. Spanish: HTML text and editor-saved text translated, no Google bar, Edit page blocked,
  //    choice carries to another page, and choosing English switches back.
  {
    const ctx = await demoContext(browser, "es");
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log("pageerror:", e.message));
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await waitTranslated(page);
    await waitTranslated(page, '[data-edit="hero-lead"]', EDITED);
    const title = await page.locator("h1").innerText();
    const lead = await page.locator('[data-edit="hero-lead"]').innerText();
    ok("Spanish: page heading translated", title !== "Taking on invasive Phragmites", title);
    ok("Spanish: editor-saved text translated", !lead.includes(EDITED) && lead.trim().length > 0, lead);
    ok("Spanish: button shows Español and it is marked in the list", (await page.locator(".lang-toggle .lang-label").innerText()) === "Español" && (await page.locator('.lang-list button[aria-current="true"]').getAttribute("data-lang")) === "es");
    ok("Spanish: scientific name left alone", (await page.locator('em[translate="no"]').first().innerText()) === "Phragmites australis");
    const top = await page.evaluate(() => getComputedStyle(document.body).top);
    const banner = await page.evaluate(() => [...document.querySelectorAll("iframe.skiptranslate, .goog-te-banner-frame")].some((f) => f.getBoundingClientRect().height > 0));
    ok("Spanish: no Google bar and page not pushed down", !banner && (top === "0px" || top === "auto"), `top=${top}`);
    await page.screenshot({ path: `${SP}/translate-es-home.png` });

    await page.locator(".cms-bar button.cms-primary:visible").first().click();   // Edit page (its label is translated)
    await page.waitForTimeout(500);
    const editing = await page.evaluate(() => document.body.classList.contains("editing"));
    const hasSwitch = await page.locator(".cms-status button").count();
    ok("Spanish: Edit page blocked with a switch-to-English button", !editing && hasSwitch === 1);
    await page.screenshot({ path: `${SP}/translate-es-edit-blocked.png` });

    await page.goto(URL + "/identify.html", { waitUntil: "load" });
    await waitTranslated(page);
    ok("Spanish: choice carries to the Identify page", (await page.locator(".lang-toggle .lang-label").innerText()) === "Español");

    await page.click(".lang-toggle");
    await Promise.all([page.waitForEvent("load"), page.click('.lang-list button[data-lang="en"]')]);
    await page.waitForTimeout(1500);
    const cookie = (await ctx.cookies()).find((c) => c.name === "googtrans" && c.value);
    const cls = await page.evaluate(() => document.documentElement.className);
    ok("English again: cookie cleared and page not translated", !cookie && !/translated/.test(cls), cookie ? cookie.value : "");
    await ctx.close();
  }

  // 3. Arabic on the map: page right-to-left, map left-to-right, panel text translated.
  {
    const ctx = await demoContext(browser, "ar");
    const page = await ctx.newPage();
    page.on("pageerror", (e) => console.log("pageerror:", e.message));
    await page.goto(URL + "/map.html", { waitUntil: "load" });
    await waitTranslated(page, "h2.sub", "Report a sighting");
    const dir = await page.evaluate(() => document.documentElement.dir);
    const mapDir = await page.evaluate(() => getComputedStyle(document.getElementById("map")).direction);
    const h2 = await page.locator("h2.sub").first().innerText();
    ok("Arabic: page is right-to-left", dir === "rtl");
    ok("Arabic: map stays left-to-right", mapDir === "ltr", mapDir);
    ok("Arabic: map panel translated", h2 !== "Report a sighting", h2);
    await page.screenshot({ path: `${SP}/translate-ar-map.png` });
    await ctx.close();
  }

  // 4. Phone width: picker reachable in the open menu.
  {
    const ctx = await demoContext(browser, "hi");
    const page = await ctx.newPage();
    await page.setViewportSize({ width: 375, height: 667 });
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await waitTranslated(page);
    await page.click(".nav-toggle");
    await page.waitForTimeout(300);
    const box = await page.locator(".lang-toggle").boundingBox();
    ok("Phone (Hindi): picker visible in the open menu", !!box && box.x >= 0 && box.x + box.width <= 375, JSON.stringify(box));
    await page.click(".lang-toggle");
    await page.waitForTimeout(200);
    const card = await page.locator("#lang-panel").boundingBox();
    ok("Phone (Hindi): card opens inside the screen width", !!card && card.x >= 0 && card.x + card.width <= 375, JSON.stringify(card));
    await page.screenshot({ path: `${SP}/translate-hi-phone.png` });
    await ctx.close();
  }

  await browser.close();
  console.log(failed ? `${failed} check(s) failed` : "All checks passed");
  process.exitCode = failed ? 1 : 0;
})();
