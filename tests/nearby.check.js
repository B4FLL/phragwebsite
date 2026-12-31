// Checks "Phragmites near me" on the map (nearby.js; see docs/evidence/nearby-alerts.md): live
// location following, the closest-records list, the alert when you walk near invasive Phragmites
// (banner, vibration, background notification), and that the location is never sent anywhere.
// Runs in demo mode with a pretend GPS position (Playwright's geolocation); *.supabase.co is blocked.
// Run as in docs/testing.md.
const { chromium } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const OUT = process.env.OUT_DIR || "/tmp";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];

async function context(browser, opts = {}) {
  const ctx = await browser.newContext({ viewport: opts.width ? { width: opts.width, height: 860 } : { width: 1280, height: 900 },
    permissions: opts.denied ? [] : ["geolocation", "notifications"], geolocation: opts.at });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript(() => {
    window.__vibes = [];
    window.__notes = [];
    navigator.vibrate = (p) => { window.__vibes.push(p); return true; };
    if (window.ServiceWorkerRegistration) ServiceWorkerRegistration.prototype.showNotification = function (title, o) { window.__notes.push(title + ": " + o.body); return Promise.resolve(); };
    // Headless Chromium always answers "denied"; the test decides instead (window.__notify).
    if (window.Notification) Object.defineProperty(Notification, "permission", { configurable: true, get: () => window.__notify || "denied" });
    let hidden = false; // lets the test pretend the page went to the background
    Object.defineProperty(document, "hidden", { configurable: true, get: () => hidden });
    window.__setHidden = (v) => { hidden = v; };
  });
  return ctx;
}

// A point `m` meters north of a spot.
const north = (p, m) => ({ latitude: p.latitude + m / 111320, longitude: p.longitude, accuracy: 10 });

(async () => {
  const browser = await chromium.launch({ headless: true });

  // ---- Find a real invasive record in the data, and a starting spot far from every invasive record ----
  let target, start;
  {
    const ctx = await context(browser);
    const page = await ctx.newPage();
    await page.goto(URL + "/map.html");
    await page.waitForFunction(() => typeof markers !== "undefined" && markers.some((x) => x.cat === "invasive"), null, { timeout: 30000 });
    [target, start] = await page.evaluate(() => {
      const inv = markers.filter((x) => x.cat === "invasive" && !x.gone).map((x) => x.m.getLatLng());
      // a record with no other invasive record within 8 km, so the walk (from 3 km away) meets only it
      const lonely = inv.find((a) => inv.every((b) => b === a || distanceKm(a.lat, a.lng, b.lat, b.lng) > 8));
      const t = lonely || inv[0];
      return [{ latitude: t.lat, longitude: t.lng }, { latitude: t.lat + 3000 / 111320, longitude: t.lng }];
    });
    await ctx.close();
  }
  ok("Found an invasive record to walk to", !!target, JSON.stringify(target));

  // ---- Walk toward it ----
  {
    const ctx = await context(browser, { at: { ...start, accuracy: 10 } });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    const sent = [];
    page.on("request", (r) => sent.push(r.url() + " " + (r.postData() || "")));
    await page.goto(URL + "/map.html");
    await page.waitForFunction(() => typeof markers !== "undefined" && markers.length > 100, null, { timeout: 30000 });
    ok("The panel is near the top of the map page", await page.locator("#nearby-panel").isVisible()
      && (await page.textContent("#nearby-btn")) === "🧭 Find Phragmites near me");

    await page.click("#nearby-btn");
    await page.waitForFunction(() => /Nearest invasive record/.test(document.getElementById("nearby-status").textContent));
    const status = await page.textContent("#nearby-status");
    ok("Following: says how far the nearest invasive record is, and which way", /Nearest invasive record: 3(\.0)? km south/.test(status), status);
    ok("Lists the 5 closest records", (await page.locator("#nearby-list li").count()) === 5);
    ok("No alert while it's 3 km away", await page.locator("#nearby-alert").isHidden());
    ok("Button says Stop and is pressed", (await page.textContent("#nearby-btn")) === "⏹ Stop following me"
      && (await page.getAttribute("#nearby-btn", "aria-pressed")) === "true");
    const center = await page.evaluate(() => map.getCenter());
    ok("The map follows you", Math.abs(center.lat - start.latitude) < 0.001 && Math.abs(center.lng - start.longitude) < 0.001);

    await ctx.setGeolocation(north(target, 600));
    await page.waitForFunction(() => /600 m south/.test(document.getElementById("nearby-status").textContent));
    ok("Walking closer updates the distance (600 m)", await page.locator("#nearby-alert").isHidden());

    await ctx.setGeolocation(north(target, 150));
    await page.waitForSelector("#nearby-alert:not([hidden])");
    const alertText = await page.textContent("#nearby-alert");
    ok("Within 250 m: an alert appears on the map", /Invasive Phragmites about 150 m south of you \((iNaturalist|GBIF), \d{4}(, older record)?\)/.test(alertText), alertText);
    ok("...with a vibration", (await page.evaluate(() => window.__vibes.length)) === 1);
    ok("...and the status counts it", /1 invasive record within 250 m/.test(await page.textContent("#nearby-status")));
    await page.screenshot({ path: OUT + "/nearby-alert.png" });

    await ctx.setGeolocation(north(target, 100));
    await page.waitForFunction(() => /100 m/.test(document.querySelector("#nearby-list li").textContent));
    ok("Moving around inside the range doesn't alert again", (await page.evaluate(() => window.__vibes.length)) === 1);

    await page.click("#nearby-alert button:has-text('Show it')");
    await page.waitForSelector(".leaflet-popup");
    ok("Show it opens the record's popup", /Invasive Phragmites/.test(await page.textContent(".leaflet-popup")));
    ok("...and offers Back to me", await page.locator("#nearby-recenter").isVisible());
    await page.click("#nearby-recenter");

    // Leave, put the page in the background, come back: a notification this time
    await ctx.setGeolocation(north(target, 1000));
    await page.waitForFunction(() => /1(\.0)? km south/.test(document.getElementById("nearby-status").textContent));
    await page.click("#nearby-notify");
    await page.waitForFunction(() => /blocked/.test(document.getElementById("nearby-notify-note").textContent));
    ok("Notifications blocked: the box unticks and says the map alert still works",
      !(await page.isChecked("#nearby-notify")) && /alert on the map still works/.test(await page.textContent("#nearby-notify-note")));
    await page.evaluate(() => { window.__notify = "granted"; });
    await page.click("#nearby-notify");
    await page.waitForFunction(() => /background/.test(document.getElementById("nearby-notify-note").textContent));
    await page.evaluate(() => window.__setHidden(true));
    await ctx.setGeolocation(north(target, 120));
    await page.waitForFunction(() => window.__notes.length > 0, null, { timeout: 10000 }).catch(() => {});
    const notes = await page.evaluate(() => window.__notes);
    ok("Back in range with the page in the background: a notification", notes.length === 1 && /about 120 m south/.test(notes[0]), notes.join(" | "));
    ok("...and a second vibration (alerts again after leaving)", (await page.evaluate(() => window.__vibes.length)) === 2);
    await page.evaluate(() => window.__setHidden(false));

    // Range choice
    await page.selectOption("#nearby-range", "100");
    await page.waitForFunction(() => /Nearest invasive record: 120 m/.test(document.getElementById("nearby-status").textContent));
    ok("A smaller range (100 m) puts 120 m outside it", true);
    const savedRange = await page.evaluate(() => localStorage.getItem("phragNearbyRange"));
    ok("The range is remembered", savedRange === "100");

    const leaked = sent.filter((s) => s.includes(target.latitude.toFixed(4)) || s.includes(north(target, 120).latitude.toFixed(4)));
    ok("The location is never sent anywhere", leaked.length === 0, leaked.slice(0, 2).join(" | "));

    await page.click("#nearby-btn");
    ok("Stop clears the dot, the list and the alert", (await page.textContent("#nearby-btn")) === "🧭 Find Phragmites near me"
      && (await page.locator("#nearby-list li").count()) === 0 && await page.locator("#nearby-alert").isHidden()
      && (await page.locator(".you-are-here").count()) === 0);
    await ctx.close();
  }

  // ---- Phone width ----
  {
    const ctx = await context(browser, { at: { ...north(target, 150) }, width: 390 });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(URL + "/map.html");
    await page.waitForFunction(() => typeof markers !== "undefined" && markers.length > 100, null, { timeout: 30000 });
    await page.click("#nearby-btn");
    await page.waitForSelector("#nearby-alert:not([hidden])");
    // smooth scroll: wait until the map's top sits just below the sticky header
    await page.waitForFunction(() => Math.abs(document.getElementById("map-wrap").getBoundingClientRect().top - 60) < 3, null, { timeout: 8000 }).catch(() => {});
    const box = await page.locator("#nearby-alert").boundingBox();
    ok("Phone: Start brings the map into view and the alert is on screen", box && box.x >= 0 && box.x + box.width <= 390
      && box.y >= 60 && box.y + box.height <= 860, JSON.stringify(box));
    await page.screenshot({ path: OUT + "/nearby-phone.png" });
    await ctx.close();
  }

  // ---- Location blocked ----
  {
    const ctx = await context(browser, { denied: true });
    const page = await ctx.newPage();
    page.on("pageerror", (e) => errors.push(e.message));
    await page.goto(URL + "/map.html");
    await page.waitForFunction(() => typeof markers !== "undefined", null, { timeout: 30000 });
    await page.click("#nearby-btn");
    await page.waitForFunction(() => /blocked/.test(document.getElementById("nearby-status").textContent), null, { timeout: 15000 }).catch(() => {});
    ok("Blocked location: says how to fix it and stops", /turned off or blocked/.test(await page.textContent("#nearby-status"))
      && (await page.textContent("#nearby-btn")) === "🧭 Find Phragmites near me");
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors.join(" | "));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
  process.exit(failed ? 1 : 0);
})();
