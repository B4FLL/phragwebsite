// Checks the code-side suggestions from the critical review (see docs/evidence/suggestion-fixes.md):
// integrity hashes on the CDN libraries (pages still load), "My account" used for the account page,
// the hero eyebrow's contrast, and the plant height matching the Identify page.
// Demo mode only (config.js is replaced). Run as in docs/testing.md.
const { chromium } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };

async function demoContext(browser, member) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript((m) => { try { if (m) localStorage.setItem("phragDemoMember", "1"); } catch (e) {} }, member);
  return ctx;
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];

  // 1. Every CDN library tag has an integrity hash, and the pages still load with it.
  {
    const ctx = await demoContext(browser, true);
    for (const [path, test] of [
      ["/map.html", () => typeof L !== "undefined" && !!L.Map.prototype.setBearing && typeof exifr !== "undefined"],
      ["/community.html", () => typeof L !== "undefined" && typeof exifr !== "undefined"],
      ["/review.html", () => typeof L !== "undefined"],
    ]) {
      const page = await ctx.newPage();
      page.on("pageerror", (e) => errors.push(path + ": " + e.message));
      const blocked = [];
      page.on("console", (m) => { if (/integrity/i.test(m.text())) blocked.push(m.text()); });
      await page.goto(URL + path, { waitUntil: "load" });
      await page.waitForTimeout(1500);
      const tags = await page.evaluate(() => [...document.querySelectorAll('script[src*="unpkg"], script[src*="jsdelivr"], link[href*="unpkg"]')]
        .filter((e) => !/supabase-js/.test(e.src || ""))
        .map((e) => !!e.integrity && e.crossOrigin === "anonymous"));
      ok(`${path}: library tags carry integrity hashes and the libraries load`, tags.length > 0 && tags.every(Boolean) && await page.evaluate(test) && !blocked.length,
        JSON.stringify({ tags, blocked }));
      await page.close();
    }
    await ctx.close();
  }

  // 2. "My account" everywhere for a signed-in member; "Sign in" for a visitor.
  {
    const ctx = await demoContext(browser, true);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await page.waitForTimeout(800);
    ok("Editor bar links to \"My account\"", (await page.locator(".cms-bar a").innerText()).trim() === "My account");
    await page.goto(URL + "/login.html", { waitUntil: "load" });
    await page.waitForTimeout(800);
    ok("Signed in: the account page is headed \"My account\"", (await page.locator("main h1").innerText()).trim() === "My account" && /^My Account/.test(await page.title()));
    await page.click("#logout-btn");
    await page.waitForTimeout(800);
    ok("Signed out: it says \"Sign in\" again", (await page.locator("main h1").innerText()).trim() === "Sign in" && /^Sign In/.test(await page.title()));
    await ctx.close();
  }

  // 3. Hero eyebrow contrast and the plant height.
  {
    const ctx = await demoContext(browser, false);
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await page.waitForTimeout(600);
    const ratio = await page.evaluate(() => {
      const rgb = getComputedStyle(document.querySelector(".hero .eyebrow")).color.match(/\d+/g).map(Number);
      const lum = (c) => { const v = c.map((x) => x / 255).map((x) => (x <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4)); return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2]; };
      const a = lum(rgb), b = lum([0x2f, 0x6b, 0x45]); // the lightest green of the hero gradient
      return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
    });
    ok("Hero eyebrow is at least 4.5:1 on the lightest green", ratio >= 4.5, ratio.toFixed(2));
    ok("The Problem's plant height matches the Identify page (4–5 m)", /4–5 meters \(13–16 feet\)/.test(await page.locator("#problem").innerText()));
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors.join(" / "));
  await browser.close();
  console.log(failed ? `\n${failed} check(s) failed` : "\nAll checks passed");
  process.exit(failed ? 1 : 0);
})();
