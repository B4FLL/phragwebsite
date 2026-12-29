// Checks the home page, editing and language fixes from the December 2026 QA pass
// (see docs/evidence/home-editing-qa.md). Demo mode only (config.js is replaced). The translated
// menu check needs internet (Google Translate). Run as in docs/testing.md.
const { chromium } = require("playwright");
const SP = process.env.OUT_DIR || "/tmp";
const URL = process.env.TARGET_URL || "http://localhost:8000";
const host = new globalThis.URL(URL).hostname;
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };

async function demoContext(browser, { editor = true, width = 1280, height = 900, seed = null, lang = null } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript(([m, s]) => {
    try {
      if (m) localStorage.setItem("phragDemoMember", "1");
      if (s && !sessionStorage.getItem("seeded")) { for (const k in s) localStorage.setItem(k, JSON.stringify(s[k])); sessionStorage.setItem("seeded", "1"); }
    } catch (e) {}
  }, [editor, seed]);
  if (lang) await ctx.addCookies([{ name: "googtrans", value: "/en/" + lang, domain: host, path: "/" }]);
  return ctx;
}
const editBtn = (page) => page.locator(".cms-bar button.cms-primary:visible").first();
const saveBtn = (page) => page.locator(".cms-bar button", { hasText: "Save changes" });
const cookieOf = async (ctx) => ((await ctx.cookies()).find((c) => c.name === "googtrans" && c.value) || {}).value || "";

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const watch = (p) => p.on("pageerror", (e) => errors.push(e.message));

  // 1. Picking a language with unsaved edits asks first; "No" keeps the edits and the language.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await page.waitForTimeout(800);
    await editBtn(page).click();
    await page.click("h1[data-edit]");
    await page.keyboard.type(" today");
    const asked = [];
    page.once("dialog", async (d) => { asked.push(d.message()); await d.dismiss(); });
    await page.click(".lang-toggle");
    await page.click('.lang-list button[data-lang="es"]');
    await page.waitForTimeout(500);
    ok("Language while editing: asks about unsaved changes first", /unsaved changes/.test(asked[0] || ""), asked[0]);
    ok("Language while editing: choosing to stay keeps English and the edit",
      (await cookieOf(ctx)) === "" && /today$/.test(await page.locator("h1[data-edit]").innerText()) && await page.evaluate(() => document.body.classList.contains("editing")));
    page.once("dialog", (d) => d.accept());
    if (await page.locator("#lang-panel").isHidden()) await page.click(".lang-toggle");   // still open after "stay"
    await Promise.all([page.waitForEvent("load"), page.click('.lang-list button[data-lang="es"]')]);
    ok("Language while editing: choosing to switch does switch", (await cookieOf(ctx)) === "/en/es");
    await ctx.close();
  }

  // 2. A removed added box can be brought back with Previous versions.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    page.on("dialog", (d) => d.accept());
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await page.waitForTimeout(800);
    await editBtn(page).click();
    await page.click("text=+ Add another expert");
    await page.keyboard.type("Expert Seven");
    const key = await page.evaluate(() => document.activeElement.dataset.edit);
    await saveBtn(page).click();
    await page.waitForTimeout(500);
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(800);
    await editBtn(page).click();
    await page.click(`[data-edit="${key}"]`);
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.press("Backspace");
    await saveBtn(page).click();
    await page.waitForTimeout(500);
    await page.reload({ waitUntil: "load" });
    await page.waitForTimeout(800);
    const gone = (await page.locator(`[data-edit="${key}"]`).count()) === 0;
    await page.click(".cms-bar button:has-text('Previous versions')");
    await page.waitForTimeout(500);
    const row = page.locator(".cms-history-row", { hasText: "Expert Seven" });
    const listed = (await row.count()) > 0;
    if (listed) { await row.first().locator("button").click(); await page.waitForTimeout(500); }
    const back = await page.locator(`[data-edit="${key}"]`).count() ? await page.locator(`[data-edit="${key}"]`).innerText() : "";
    ok("Previous versions: a removed added box is listed and comes back", gone && listed && back === "Expert Seven", `${key}: gone=${gone} listed=${listed} back="${back}"`);
    await ctx.close();
  }

  // 3. A "0" in the impact band is hidden; other numbers show.
  {
    const ctx = await demoContext(browser, { editor: false, seed: { phragContent: { "impact-experts": "0", "impact-people": "120" } } });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await page.waitForTimeout(800);
    const zero = await page.locator('[data-edit="impact-experts"]').isVisible();
    const people = await page.locator('[data-edit="impact-people"]').isVisible();
    ok("Impact band: a 0 is hidden from visitors, a real number shows", !zero && people, `0 visible=${zero}, 120 visible=${people}`);
    await ctx.close();
  }

  // 4. Hints: a box cleared with the keyboard shows its hint again; team cards and new rows are hinted.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    page.on("dialog", (d) => d.accept());
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await page.waitForTimeout(800);
    await editBtn(page).click();
    await page.click('[data-edit="impact-experts"]');
    await page.keyboard.press("ControlOrMeta+A");
    await page.keyboard.press("Backspace");
    await page.waitForTimeout(100);
    const hint = await page.evaluate(() => {
      const e = document.querySelector('[data-edit="impact-experts"]');
      return { html: e.innerHTML, before: getComputedStyle(e, "::before").content };
    });
    ok("Editing: a box cleared with the keyboard shows its hint again", hint.html === "" && /Number/.test(hint.before), JSON.stringify(hint));
    // The team cards live on team.html now; read their hints from that page's HTML.
    const team = await page.evaluate(async () => {
      const d = new DOMParser().parseFromString(await (await fetch("team.html")).text(), "text/html");
      return [d.querySelector('[data-edit="member-1-name"]').dataset.hint, d.querySelector('[data-edit="member-1-role"]').dataset.hint];
    });
    ok("Editing: team cards say which box is the name and which the role", team[0] === "Name" && /^Role/.test(team[1]), JSON.stringify(team));
    await page.click("text=+ Add another method row");
    const th = await page.evaluate(() => [...document.querySelectorAll("tbody[data-grow=compare] tr")].pop().querySelector("th").dataset.hint);
    ok("Editing: a new comparison row's first box says Method", th === "Method", th);
    await page.click("text=+ Add another step");
    const step = await page.evaluate(() => [...document.querySelectorAll("ol.grazing-plan li")].pop().dataset.hint);
    ok("Editing: a new plan step has a hint", step === "A step in the plan", step);
    await ctx.close();
  }

  // 5. Pages with only social links get matching instructions; phones get a slim bar.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/privacy.html", { waitUntil: "load" });
    await page.waitForTimeout(800);
    await editBtn(page).click();
    const msg = await page.locator(".cms-status").innerText();
    ok("Editor bar: privacy page instructions mention only the social links", /social link/.test(msg) && !/photo|dashed|Add another/.test(msg), msg);
    await ctx.close();
    const phone = await demoContext(browser, { width: 375, height: 667 });
    const p2 = await phone.newPage(); watch(p2);
    await p2.goto(URL + "/index.html", { waitUntil: "load" });
    await p2.waitForTimeout(800);
    await editBtn(p2).click();
    await p2.waitForTimeout(300);
    const h = await p2.evaluate(() => document.querySelector(".cms-bar").offsetHeight);
    ok("Editor bar: slim on a phone while editing", h <= 120, `${h}px (was 178px)`);
    await p2.screenshot({ path: `${SP}/editor-bar-phone.png` });
    await phone.close();
  }

  // 6. Signing out on the Members page hides the editor bar straight away.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/login.html", { waitUntil: "load" });
    await page.waitForTimeout(800);
    const before = await page.locator(".cms-bar").isVisible();
    await page.click("#logout-btn");
    await page.waitForTimeout(500);
    ok("Members page: signing out hides the editor bar without a reload", before && await page.locator(".cms-bar").isHidden());
    await ctx.close();
  }

  // 7. Language card: closes when keyboard focus leaves it; search ignores accents.
  {
    const ctx = await demoContext(browser, { editor: false });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await page.waitForTimeout(500);
    await page.click(".lang-toggle");
    await page.keyboard.type("espanol");
    const shown = await page.locator(".lang-list li:not([hidden]) button").allInnerTexts();
    ok("Language search: 'espanol' finds Español", shown.length === 1 && shown[0].startsWith("Español"), JSON.stringify(shown));
    await page.focus('.lang-list button[data-lang="ga"]');
    await page.keyboard.press("Tab");   // past the last language, out of the card
    await page.keyboard.press("Tab");
    await page.waitForTimeout(200);
    ok("Language card: closes when keyboard focus leaves it", await page.locator("#lang-panel").isHidden());
    await ctx.close();
  }

  // 8. Ukrainian at 960px: the menu fits (no sideways scrolling), signed in as an editor.
  {
    const ctx = await demoContext(browser, { width: 960, lang: "uk" });
    const page = await ctx.newPage();
    await page.goto(URL + "/index.html", { waitUntil: "load" });
    await page.waitForFunction(() => /translated/.test(document.documentElement.className), null, { timeout: 20000 }).catch(() => {});
    await page.waitForTimeout(3000);
    const w = await page.evaluate(() => ({ page: document.documentElement.scrollWidth, tight: document.documentElement.classList.contains("nav-tight"),
      account: Math.round(document.querySelector(".nav-account").getBoundingClientRect().right) }));
    ok("Translated menu (Ukrainian, 960px): fits without sideways scrolling", w.page <= 960 && w.account <= 960, JSON.stringify(w));
    await page.screenshot({ path: `${SP}/translate-uk-960.png` });
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors[0] || "");
  await browser.close();
  console.log(failed ? `${failed} check(s) failed` : "All checks passed");
  process.exitCode = failed ? 1 : 0;
})();
