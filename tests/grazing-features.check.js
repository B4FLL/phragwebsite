// Checks the home page's "Does grazing work?", "Our journey" and "What we've done so far" sections,
// in DEMO MODE (empty config.js, localStorage only; the live database is never touched).
//
// Run (needs Playwright; see docs/testing.md):
//   python3 tests/serve.py                           # in the project root
//   NODE_PATH=$HOME/.claude/skills/playwright/node_modules TARGET_URL=http://localhost:8000 node tests/grazing-features.check.js
const { chromium, devices } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
const DEMO_CONFIG = 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };';
const SHOTS = process.env.SHOTS; // folder for screenshots, optional

const results = [];
const check = (name, ok, detail = "") => {
  results.push(ok);
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${detail ? "  (" + detail + ")" : ""}`);
};

(async () => {
  const browser = await chromium.launch({ headless: true });
  const newPage = async (opts, demoData) => {
    const ctx = await browser.newContext(opts);
    await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "text/javascript", body: DEMO_CONFIG }));
    if (demoData) await ctx.addInitScript((d) => { for (const k of Object.keys(d)) localStorage.setItem(k, JSON.stringify(d[k])); }, demoData);
    const page = await ctx.newPage();
    const errors = [];
    page.on("pageerror", (e) => errors.push(e.message));
    page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
    return { page, errors };
  };
  const shown = (page, sel) => page.$eval(sel, (el) => !!(el.offsetWidth || el.offsetHeight || el.getClientRects().length)).catch(() => false);

  // A fresh visitor with no demo data.
  {
    const { page, errors } = await newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(`${URL}/index.html`, { waitUntil: "networkidle" });
    check("Does grazing work? is shown", await shown(page, "#grazing"));
    const text = await page.textContent("#grazing");
    check("It says grazing cuts Phragmites by 67% but doesn't kill it", text.includes("67%") && text.includes("doesn't kill"));
    check("The comparison table has four methods", (await page.$$("#grazing .compare tbody tr")).length === 4);
    const links = await page.$$eval("#grazing .grazing-sources a", (as) => as.map((a) => a.href));
    check("Every [n] in the section has a linked source", links.length === 3 && links.every((h) => h.startsWith("https://")) &&
      [...text.matchAll(/\[(\d)\]/g)].every((m) => +m[1] <= links.length), links.length + " sources");
    check("Our journey stays hidden until the team fills it in", !(await shown(page, "#journey")));
    check("What we've done so far shows the experts-consulted number", await shown(page, "#impact") && (await page.textContent("#impact")).includes("experts consulted"));
    check("No errors on the home page", errors.length === 0, errors.join(" | "));
    if (SHOTS) await page.locator("#grazing").screenshot({ path: `${SHOTS}/grazing-desktop.png` });
    await page.context().close();
  }

  // Demo data: two live reports (one verified), one rejected, one photo, no herds.
  {
    const data = {
      phragReports: [
        { id: "a", status: "verified", lat: 41, lng: -112 },
        { id: "b", status: "unverified", lat: 41, lng: -112 },
        { id: "c", status: "rejected", lat: 41, lng: -112 },
      ],
      phragPosts: [{ id: "p", status: "visible" }, { id: "q", status: "hidden" }],
    };
    const { page, errors } = await newPage({ viewport: { width: 1280, height: 900 } }, data);
    await page.goto(`${URL}/index.html`, { waitUntil: "networkidle" });
    const nums = await page.$$eval("#impact .impact-item:not([hidden])", (els) =>
      els.map((e) => `${e.querySelector("dd").textContent}:${e.querySelector("dt").textContent}`));
    check("Impact band appears once there is something to count", await shown(page, "#impact"));
    check("It counts reports (not rejected), verified reports and visible photos, and skips zero herds",
      nums.join("|") === "2:sightings reported on our map|1:sightings checked by an expert|1:photos shared by neighbors|3:experts consulted", nums.join(" | "));
    check("No errors with demo data", errors.length === 0, errors.join(" | "));
    if (SHOTS) await page.locator("#impact").screenshot({ path: `${SHOTS}/impact-desktop.png` });
    await page.context().close();
  }

  // Editors see the empty journey steps and impact numbers with their hints (edit mode styles).
  {
    const { page } = await newPage({ viewport: { width: 1280, height: 900 } });
    await page.goto(`${URL}/index.html`, { waitUntil: "networkidle" });
    await page.evaluate(() => {
      document.body.classList.add("editing");
      document.querySelectorAll("#journey, #journey [data-optional], #impact [data-optional]").forEach((e) => (e.hidden = false));
    });
    const hint = await page.$eval('[data-edit="journey-1-learned"]', (el) => getComputedStyle(el, "::before").content);
    check("In edit mode, empty journey fields show what to write", hint.includes("What we learned"), hint);
    check("In edit mode, the impact band shows its blank numbers", await shown(page, "#impact"));
    await page.context().close();
  }

  // Phone: nothing makes the page scroll sideways; the table scrolls inside its own box.
  {
    const { page } = await newPage({ ...devices["iPhone 13"] });
    await page.goto(`${URL}/index.html`, { waitUntil: "networkidle" });
    const wide = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    check("Phone: the page doesn't scroll sideways", wide <= 0, `${wide}px extra`);
    const table = await page.$eval("#grazing .table-wrap", (el) => el.scrollWidth > el.clientWidth);
    check("Phone: each method is a card that fits the screen, with its labels", !table && (await page.$eval("#grazing .compare td", (td) => getComputedStyle(td, "::before").content)).includes("What it does"));
    if (SHOTS) await page.locator("#grazing").screenshot({ path: `${SHOTS}/grazing-phone.png` });
    await page.context().close();
  }

  await browser.close();
  const failed = results.filter((r) => !r).length;
  console.log(failed ? `\n${failed} FAILED` : `\nAll ${results.length} checks passed`);
  process.exit(failed ? 1 : 0);
})();
