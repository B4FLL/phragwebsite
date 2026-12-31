// Checks "Phragmites near me" on phones (see docs/evidence/nearby-iphone.md), after a friend on an
// iPhone (Brave) pressed Start "a hundred times" and saw nothing: the "location blocked" message
// was printed below the screen, because Start scrolled the page up to the map first.
// Runs an emulated iPhone in WebKit (the engine of every iPhone browser) and an Android phone in
// Chromium, in demo mode; *.supabase.co is blocked. Needs WebKit for Playwright
// (~/playwright-tools/node_modules/.bin/playwright install webkit). Run as in docs/testing.md.
const { webkit, chromium, devices } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const OUT = process.env.OUT_DIR || "/tmp";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];
const SLC = { latitude: 40.7608, longitude: -111.891 };

async function phone(engine, device, { allow = false, silent = false } = {}) {
  const browser = await engine.launch({ headless: true });
  const ctx = await browser.newContext({ ...devices[device], permissions: allow ? ["geolocation"] : [], geolocation: allow ? SLC : undefined });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  // A location blocker that never answers at all (no position, no error).
  // Count sound set-ups, to check the sound is switched on by the tap itself (iPhones mute sound
  // that wasn't started by a tap).
  await ctx.addInitScript(() => {
    const A = window.AudioContext || window.webkitAudioContext;
    if (!A) return;
    const Counted = class extends A { constructor(...a) { super(...a); window.__sound = (window.__sound || 0) + 1; } };
    window.AudioContext = Counted; window.webkitAudioContext = Counted;
  });
  if (silent) await ctx.addInitScript(() => { navigator.geolocation.watchPosition = () => 1; navigator.geolocation.clearWatch = () => {}; });
  const page = await ctx.newPage();
  page.on("pageerror", (e) => errors.push(`${device}: ${e.message}`));
  await page.goto(URL + "/map.html");
  await page.waitForFunction(() => typeof markers !== "undefined" && markers.length > 100, null, { timeout: 30000 });
  return { browser, page };
}
// The whole message is on screen (below the sticky header, above the bottom edge).
const onScreen = (page, sel) => page.evaluate((sel) => {
  const r = document.querySelector(sel).getBoundingClientRect();
  return r.height > 0 && r.top >= 50 && r.bottom <= innerHeight + 1;
}, sel);
const settle = (page) => page.waitForTimeout(1200);   // smooth scrolling

(async () => {
  // ---- iPhone, location blocked ----
  {
    const { browser, page } = await phone(webkit, "iPhone 13");
    await page.click("#nearby-btn");
    await page.waitForSelector("#nearby-status.nearby-problem", { timeout: 10000 }).catch(() => {});
    await settle(page);
    const text = await page.textContent("#nearby-status");
    ok("iPhone, location blocked: the message is on screen right away", await onScreen(page, "#nearby-status"), text.slice(0, 60));
    ok("...it says where to turn it on, for iPhone", /Settings > Privacy & Security > Location Services/.test(text) && /Brave/.test(text));
    ok("...mentions location blockers", /block or fake your location/.test(text));
    ok("...and the button is back to Find Phragmites near me", (await page.textContent("#nearby-btn")) === "🧭 Find Phragmites near me");
    await page.screenshot({ path: OUT + "/nearby-iphone-blocked.png" });
    await page.click("#nearby-btn");
    await settle(page);
    ok("Pressing Start again shows it again", await onScreen(page, "#nearby-status") && /blocked/.test(await page.textContent("#nearby-status")));
    await browser.close();
  }

  // ---- iPhone, a blocker that never answers ----
  {
    const { browser, page } = await phone(webkit, "iPhone 13", { silent: true });
    await page.click("#nearby-btn");
    ok("No answer: says it's finding you first", /Finding you/.test(await page.textContent("#nearby-status")));
    await page.waitForSelector("#nearby-status.nearby-problem", { timeout: 20000 }).catch(() => {});
    await settle(page);
    ok("...after 15 seconds, explains that location may be blocked, on screen", /may be turned off or blocked/.test(await page.textContent("#nearby-status"))
      && await onScreen(page, "#nearby-status"));
    await browser.close();
  }

  // ---- iPhone, location allowed ----
  {
    const { browser, page } = await phone(webkit, "iPhone 13", { allow: true });
    ok("iPhone: notifications are explained up front (Home Screen only)", await page.isDisabled("#nearby-notify")
      && /Add to Home Screen/.test(await page.textContent("#nearby-notify-note")));
    ok("...and the sound option doesn't promise vibration", /^Beep for alerts/.test(await page.textContent("#nearby-sound + span")));
    const before = await page.evaluate(() => window.__sound || 0);
    await page.click("#nearby-btn");
    const after = await page.evaluate(() => window.__sound || 0);
    await page.waitForFunction(() => /Following you/.test(document.getElementById("nearby-status").textContent), null, { timeout: 15000 }).catch(() => {});
    await settle(page);
    ok("iPhone, allowed: it follows you", /Following you/.test(await page.textContent("#nearby-status")), await page.textContent("#nearby-status"));
    ok("...and brings the map into view once you're found", await page.evaluate(() => Math.abs(document.getElementById("map-wrap").getBoundingClientRect().top) < 120));
    ok("...the sound was switched on by the tap itself, before any alert", before === 0 && after === 1, `${before} -> ${after}`);
    await page.screenshot({ path: OUT + "/nearby-iphone-following.png" });
    // The Home Screen app pieces are there.
    const man = await page.evaluate(async () => {
      const href = document.querySelector('link[rel="manifest"]').href;
      const m = await (await fetch(href)).json();
      const icons = await Promise.all(m.icons.map(async (i) => (await fetch(new URL(i.src, href))).status));
      const touch = (await fetch(document.querySelector('link[rel="apple-touch-icon"]').href)).status;
      return { display: m.display, start: m.start_url, icons, touch };
    });
    ok("Add to Home Screen: the manifest opens the map as an app, with icons", man.display === "standalone" && man.start === "map.html"
      && man.icons.every((s) => s === 200) && man.touch === 200, JSON.stringify(man));
    await browser.close();
  }

  // ---- Android phone, location blocked ----
  {
    const { browser, page } = await phone(chromium, "Pixel 7");
    await page.click("#nearby-btn");
    await page.waitForSelector("#nearby-status.nearby-problem", { timeout: 10000 }).catch(() => {});
    await settle(page);
    const text = await page.textContent("#nearby-status");
    ok("Android, location blocked: on screen, with Android steps", await onScreen(page, "#nearby-status") && /On Android/.test(text), text.slice(0, 80));
    ok("...notifications aren't ruled out on Android", !(await page.isDisabled("#nearby-notify")));
    await page.screenshot({ path: OUT + "/nearby-android-blocked.png" });
    await browser.close();
  }

  ok("No page errors", errors.length === 0, errors.join(" | "));
  console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
  process.exit(failed ? 1 : 0);
})();
