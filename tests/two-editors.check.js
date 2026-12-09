// Two editors add a box to the same list at the same time (both get "expert 7"). Both boxes must be
// kept: the second save moves its box to the next free number, reloads, and says so. Also checks the
// case where the number looks free when checked but is taken by the time of saving (the database's
// duplicate-key refusal), a blank new box (no renumbering), and a single editor (no reload).
// Demo mode: two tabs share this browser's storage, like two people sharing the database.
// Run as in docs/testing.md.
const { chromium } = require("playwright");
const SP = process.env.OUT_DIR || "/tmp";
const URL = process.env.TARGET_URL || "http://localhost:8000";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };

async function demoContext(browser) {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript", body: 'window.PHRAG_CONFIG = { supabaseUrl: "", supabaseKey: "" };' }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.addInitScript(() => { try { localStorage.setItem("phragDemoMember", "1"); } catch (e) {} });
  return ctx;
}
async function editorPage(ctx, errors) {
  const p = await ctx.newPage();
  p.on("pageerror", (e) => errors.push(e.message));
  p.on("dialog", (d) => d.accept());
  await p.goto(URL + "/index.html", { waitUntil: "load" });
  await p.waitForTimeout(800);
  await p.locator(".cms-bar button.cms-primary:visible").first().click();   // Edit page
  return p;
}
async function addExpert(p, name) {
  await p.click("text=+ Add another expert");
  const key = await p.evaluate(() => document.activeElement.dataset.edit);
  if (name) await p.keyboard.type(name);
  return key;
}
const save = (p) => p.locator(".cms-bar button", { hasText: "Save changes" }).click();
const saved = (p) => p.evaluate(() => JSON.parse(localStorage.getItem("phragContent") || "{}"));

(async () => {
  const browser = await chromium.launch({ headless: true });
  const errors = [];

  // 1. Alice and Bob both add "expert 7"; Alice saves first, then Bob.
  {
    const ctx = await demoContext(browser);
    const alice = await editorPage(ctx, errors), bob = await editorPage(ctx, errors);
    const ka = await addExpert(alice, "Alice Expert"), kb = await addExpert(bob, "Bob Expert");
    ok("Both editors' new boxes start with the same number", ka === kb && ka === "expert-7-name", `${ka} / ${kb}`);
    await save(alice);
    await alice.waitForTimeout(500);
    await Promise.all([bob.waitForEvent("load"), save(bob)]);
    await bob.waitForTimeout(1000);
    const c = await saved(bob);
    ok("Both boxes are kept: Alice's as 7, Bob's moved to 8", c["expert-7-name"] === "Alice Expert" && c["expert-8-name"] === "Bob Expert", JSON.stringify({ 7: c["expert-7-name"], 8: c["expert-8-name"] }));
    const shown = await bob.evaluate(() => [7, 8].map((n) => (document.querySelector(`[data-edit="expert-${n}-name"]`) || {}).textContent));
    ok("After the save, Bob's page shows both boxes in order", shown[0] === "Alice Expert" && shown[1] === "Bob Expert", JSON.stringify(shown));
    ok("Bob is told what happened", /Another editor added a box/.test(await bob.locator(".cms-status").innerText()));
    await bob.screenshot({ path: `${SP}/two-editors-after.png` });
    await ctx.close();
  }

  // 2. The number looks free when checked, but is taken just before saving (the database refuses
  //    the duplicate): the save renumbers and tries again instead of overwriting.
  {
    const ctx = await demoContext(browser);
    const alice = await editorPage(ctx, errors), bob = await editorPage(ctx, errors);
    await addExpert(alice, "Alice Expert");
    await addExpert(bob, "Bob Expert");
    await save(alice);
    await alice.waitForTimeout(500);
    // Bob's first look at what's saved misses Alice's box, as if she saved in the same instant.
    await bob.evaluate(() => {
      const real = Storage.prototype.getItem; let first = true;
      Storage.prototype.getItem = function (k) { if (k === "phragContent" && first) { first = false; return "{}"; } return real.call(this, k); };
    });
    await Promise.all([bob.waitForEvent("load"), save(bob)]);
    await bob.waitForTimeout(800);
    const c = await saved(bob);
    ok("Same-instant save: the duplicate is refused and Bob's box goes to 8", c["expert-7-name"] === "Alice Expert" && c["expert-8-name"] === "Bob Expert", JSON.stringify({ 7: c["expert-7-name"], 8: c["expert-8-name"] }));
    await ctx.close();
  }

  // 3. A blank new box on the second page doesn't renumber or reload anything.
  {
    const ctx = await demoContext(browser);
    const alice = await editorPage(ctx, errors), bob = await editorPage(ctx, errors);
    await addExpert(alice, "Alice Expert");
    await addExpert(bob, "");
    await bob.click("h1[data-edit]");
    await bob.keyboard.type(" now");
    await save(alice);
    await alice.waitForTimeout(500);
    let reloaded = false;
    bob.on("load", () => (reloaded = true));
    await save(bob);
    await bob.waitForTimeout(800);
    const c = await saved(bob);
    ok("Blank new box: nothing renumbered, no reload, Alice's box kept", !reloaded && c["expert-7-name"] === "Alice Expert" && !("expert-8-name" in c));
    await ctx.close();
  }

  // 4. One editor on their own: the new box keeps its number and the page doesn't reload.
  {
    const ctx = await demoContext(browser);
    const solo = await editorPage(ctx, errors);
    await addExpert(solo, "Solo Expert");
    let reloaded = false;
    solo.on("load", () => (reloaded = true));
    await save(solo);
    await solo.waitForTimeout(800);
    const c = await saved(solo);
    ok("One editor: the box is saved as 7 with no reload", !reloaded && c["expert-7-name"] === "Solo Expert" && /Saved\./.test(await solo.locator(".cms-status").innerText()));
    // Editing the same box again later is a normal edit (no renumbering).
    await solo.locator(".cms-bar button.cms-primary:visible").first().click();
    await solo.click('[data-edit="expert-7-name"]');
    await solo.keyboard.press("End");
    await solo.keyboard.type(" Jr");
    await save(solo);
    await solo.waitForTimeout(500);
    const c2 = await saved(solo);
    ok("Editing that box again updates it in place", c2["expert-7-name"] === "Solo Expert Jr" && !("expert-8-name" in c2));
    await ctx.close();
  }

  ok("No page errors", errors.length === 0, errors[0] || "");
  await browser.close();
  console.log(failed ? `${failed} check(s) failed` : "All checks passed");
  process.exitCode = failed ? 1 : 0;
})();
