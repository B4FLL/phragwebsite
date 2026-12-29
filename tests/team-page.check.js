// Checks that the team has its own page (team.html) instead of a section at the bottom of the
// home page (see docs/evidence/team-page.md). Demo mode only (config.js is replaced, Supabase is
// blocked). Run as in docs/testing.md.
const { chromium } = require("playwright");
const SP = process.env.OUT_DIR || "/tmp";
const URL = process.env.TARGET_URL || "http://localhost:8000";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };

const SAVED = {
  "team-text": "We're a FIRST LEGO League team from Utah.",
  "member-1-name": "Test Coach", "member-1-role": "Our coach",
  "member-12-name": "Test Builder", "member-12-role": "Builds robots", // beyond the 10 cards in the HTML
};

async function demoContext(browser, { editor = false, width = 1280, height = 900 } = {}) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript(([m, saved]) => {
    try {
      if (m) localStorage.setItem("phragDemoMember", "1");
      localStorage.setItem("phragContent", JSON.stringify(saved));
    } catch (e) {}
  }, [editor, SAVED]);
  return ctx;
}

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];
  const watch = (p) => p.on("pageerror", (e) => errors.push(e.message));

  // 1. Every page's Team link goes to team.html.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    for (const f of ["index.html", "map.html", "community.html", "identify.html", "privacy.html", "login.html", "review.html", "404.html"]) {
      await page.goto(`${URL}/${f}`, { waitUntil: "domcontentloaded" });
      const href = await page.locator("#site-nav a", { hasText: /^Team$/ }).getAttribute("href");
      ok(`${f}: Team link goes to team.html`, href === "team.html", href);
    }
    await ctx.close();
  }

  // 2. From the map, Team opens a separate page with the saved team text and every member card.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/map.html", { waitUntil: "domcontentloaded" });
    await Promise.all([page.waitForURL(/team\.html$/), page.click("#site-nav a:text-is('Team')")]);
    await page.waitForSelector("h1:text('Our Team')");
    await page.waitForTimeout(600);
    ok("Map > Team: lands on team.html, at the top", page.url().endsWith("/team.html") && await page.evaluate(() => scrollY) === 0, page.url());
    ok("Team page: the menu marks Team as the current page", await page.locator("#site-nav a[aria-current=page]").innerText() === "Team");
    ok("Team page: title says Our Team", /^Our Team/.test(await page.title()), await page.title());
    const names = await page.locator(".cards .card h3:visible").allInnerTexts();
    ok("Team page: saved members show, including ones past the 10 built-in cards", names.includes("Test Coach") && names.includes("Test Builder"), JSON.stringify(names));
    ok("Team page: the team text shows", (await page.locator('[data-edit="team-text"]').innerText()).includes("FIRST LEGO League"));
    await page.screenshot({ path: `${SP}/team-page-desktop.png` });
    await ctx.close();
  }

  // 3. The home page no longer has the team section, and old links to index.html#team still work.
  {
    const ctx = await demoContext(browser);
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/index.html", { waitUntil: "domcontentloaded" });
    ok("Home page: no team section any more", await page.locator("#team, [data-edit=member-1-name]").count() === 0);
    await page.goto(URL + "/index.html#team", { waitUntil: "domcontentloaded" }); // same page: only the hash changes
    await page.waitForURL(/team\.html$/, { timeout: 5000 }).catch(() => {});
    ok("Old link index.html#team (from the home page): goes to team.html", page.url().endsWith("/team.html"), page.url());
    await page.goto(URL + "/map.html", { waitUntil: "domcontentloaded" });
    await page.goto(URL + "/index.html#team", { waitUntil: "domcontentloaded" });
    await page.waitForURL(/team\.html$/, { timeout: 5000 }).catch(() => {});
    ok("Old link index.html#team (from another page): goes to team.html", page.url().endsWith("/team.html"), page.url());
    await ctx.close();
  }

  // 4. Editors can still edit and add members on the new page.
  {
    const ctx = await demoContext(browser, { editor: true });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/team.html", { waitUntil: "domcontentloaded" });
    await page.waitForTimeout(800);
    await page.locator(".cms-bar button.cms-primary:visible").first().click();
    ok("Editing on team page: the add-a-member button shows", await page.locator("text=+ Add another team member").isVisible());
    await page.click('[data-edit="member-1-role"]');
    await page.keyboard.press("End");
    await page.keyboard.type(" and mentor");
    await page.locator(".cms-bar button", { hasText: "Save changes" }).click();
    await page.waitForTimeout(500);
    const saved = await page.evaluate(() => JSON.parse(localStorage.getItem("phragContent") || "{}")["member-1-role"]);
    ok("Editing on team page: saves to the same key as before", saved === "Our coach and mentor", saved);
    await ctx.close();
  }

  // 5. Phone width: the menu opens and Team is in it.
  {
    const ctx = await demoContext(browser, { width: 390, height: 844 });
    const page = await ctx.newPage(); watch(page);
    await page.goto(URL + "/team.html", { waitUntil: "domcontentloaded" });
    await page.click(".nav-toggle");
    ok("Phone: Team is in the menu", await page.locator("#site-nav a:text-is('Team')").isVisible());
    ok("Phone: no sideways scrolling", await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.click(".nav-toggle");
    await page.screenshot({ path: `${SP}/team-page-phone.png`, fullPage: true });
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors.join(" / "));
  await browser.close();
  console.log(failed ? `${failed} FAILED` : "ALL PASSED");
  process.exit(failed ? 1 : 0);
})();
