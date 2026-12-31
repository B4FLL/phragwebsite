// Checks the "Not sure which kind?" checklist (Identify page and the map's report form) and the
// map's "This time of year" box (see docs/evidence/quick-wins.md). Demo mode only. Run as in docs/testing.md.
const { chromium } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const OUT = process.env.OUT_DIR || "/tmp";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];

async function demoPage(browser, url, { width = 1280, date } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height: 900 } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript(() => { localStorage.setItem("phragSeenMapTip", "1"); });
  const page = await ctx.newPage();
  if (date) await page.clock.setFixedTime(new Date(date));
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto(URL + url, { waitUntil: "load" });
  return page;
}
const pick = (scope, question, answer) => scope.locator("fieldset.idh-q").filter({ has: scope.page().locator("legend", { hasText: question }) }).locator(`input[value=${answer}]`).check();

(async () => {
  const browser = await chromium.launch({ headless: true });

  // ---- Identify page ----
  {
    const page = await demoPage(browser, "/identify.html");
    const box = page.locator("#id-checklist");
    ok("Identify page has the five-question checklist", (await box.locator("fieldset.idh-q").count()) === 5);
    ok("With nothing answered it asks for answers", /Answer what you can see/.test(await box.locator(".idh-result").innerText()));
    await pick(box, "stems like", "invasive");
    ok("Stems alone (an easiest clue) lean invasive", /Leans invasive \(2 points to 0\)/.test(await box.locator(".idh-result").innerText()));
    await pick(box, "How tall", "native");
    ok("One easiest clue against one weaker clue: too close to call", /Can't tell from these answers \(2 points invasive, 1 native\)/.test(await box.locator(".idh-result").innerText()));
    await pick(box, "leaf sheaths", "native");
    ok("Stems and sheaths disagreeing: can't tell, suggests Not sure", /Can't tell/.test(await box.locator(".idh-result").innerText()));
    ok("No 'Use this answer' button on the Identify page", (await box.locator(".idh-use").count()) === 0);
    await page.screenshot({ path: `${OUT}/id-checklist.png`, fullPage: true });
    await page.context().close();
  }

  // ---- Map report form ----
  {
    const page = await demoPage(browser, "/map.html");
    await page.waitForFunction(() => /public record/.test(document.getElementById("stats").textContent), null, { timeout: 15000 });
    await page.click("#pick-btn");
    await page.click("#center-btn");
    await page.click("#id-help summary");
    const box = page.locator("#id-help-box");
    await pick(box, "stems like", "native");
    await pick(box, "leaf sheaths", "native");
    await pick(box, "patch look", "native");
    ok("Report form: native answers lean native", /Leans native \(5 points to 0\)/.test(await box.locator(".idh-result").innerText()));
    await page.screenshot({ path: `${OUT}/id-checklist-form.png`, fullPage: false });
    await box.locator(".idh-use").click();
    ok("'Use “Native”' fills in the guess and folds the checklist", (await page.inputValue("#report-form [name=id_guess]")) === "native" && !(await page.evaluate(() => document.getElementById("id-help").open)));
    await page.fill("#report-form [name=notes]", "By the pond");
    await page.click("#report-form [type=submit]");
    await page.waitForSelector("#report-done:not([hidden])");
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("phragReports")).pop());
    ok("The answers are added to the notes for the expert", saved.id_guess === "native" && saved.notes === "By the pond\nChecklist: stems like native; leaf sheaths like native; patch like native.", JSON.stringify(saved.notes));
    await page.click("#pick-btn");
    const fresh = await box.locator(".idh-result").textContent();
    ok("The checklist starts fresh for the next report", /Answer what you can see/.test(fresh) && (await box.locator('input[value="unknown"]:checked').count()) === 5, fresh);
    await page.context().close();
  }

  // ---- This time of year ----
  for (const [date, season, name] of [["2026-12-13T12:00:00", "winter", "Winter"], ["2026-07-15T12:00:00", "summer", "Summer"], ["2026-10-01T12:00:00", "fall", "Fall"], ["2027-04-02T12:00:00", "spring", "Spring"]]) {
    const page = await demoPage(browser, "/map.html", { date });
    const now = await page.evaluate(() => { const n = document.querySelector("#seasons .season-now"); return n && n.dataset.season; });
    const hidden = await page.evaluate(() => [...document.querySelectorAll("#seasons .season-more .season")].map((s) => s.dataset.season));
    ok(`${date.slice(0, 10)}: shows ${name}, other three folded`, now === season && hidden.length === 3 && !hidden.includes(season), `${now} / ${hidden}`);
    if (season === "winter") { await page.evaluate(() => (document.getElementById("seasons-fold").open = true)); await page.locator("#seasons").screenshot({ path: `${OUT}/seasons.png` }); }
    await page.context().close();
  }

  // ---- Phone ----
  {
    const page = await demoPage(browser, "/identify.html", { width: 375 });
    ok("Phone: the checklist fits the screen", !(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)));
    await page.context().close();
  }

  ok("No page errors", errors.length === 0, errors.join(" || "));
  await browser.close();
  console.log(failed ? `\n${failed} FAILED` : "\nAll passed");
  process.exit(failed ? 1 : 0);
})();
