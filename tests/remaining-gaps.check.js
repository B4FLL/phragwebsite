// Checks the follow-up safeguards (see docs/evidence/remaining-gaps.md) on the website side:
// new Neighborhood photos get a random folder instead of the poster's user id (falling back to the
// old name on a database that hasn't run the new SQL), and report photos use a one-time name from
// report_photo_slot (with its limit message passed on, and a random name before that SQL is run).
// Never talks to a real database: config.js points at a made-up address (fakeproj.invalid) and
// this script answers every request. *.supabase.co is blocked. Run as in docs/testing.md.
const { chromium } = require("playwright");
const URL = process.env.TARGET_URL || "http://localhost:8000";
let failed = 0;
const ok = (label, pass, extra = "") => { console.log(`${pass ? "PASS" : "FAIL"}  ${label}${extra ? " | " + extra : ""}`); if (!pass) failed++; };
const errors = [];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// A fake connected site. `rpc(fn, args)` answers database functions (return undefined for null);
// `rest(path, method)` answers table reads and writes. Every request is recorded in `calls`.
const FAKE = "https://fakeproj.invalid";
async function fakeContext(browser, { rpc = () => undefined, rest = () => [] } = {}) {
  const calls = [];
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  await ctx.route("**/config.js", (r) => r.fulfill({ contentType: "application/javascript",
    body: `window.PHRAG_CONFIG = { supabaseUrl: "${FAKE}", supabaseKey: "fake-key" };` }));
  await ctx.route(/supabase\.co/, (r) => r.abort());
  await ctx.route(FAKE + "/**", async (r) => {
    const u = new (require("url").URL)(r.request().url());
    const method = r.request().method();
    const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
    if (method === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
    const json = (body, status = 200) => r.fulfill({ status, headers: cors, contentType: "application/json", body: JSON.stringify(body) });
    calls.push({ method, path: u.pathname, search: u.search, body: r.request().postDataJSON ? (() => { try { return r.request().postDataJSON(); } catch (e) { return null; } })() : null });
    if (u.pathname === "/auth/v1/settings") return json({ external: { email: true } });
    if (u.pathname.startsWith("/rest/v1/rpc/")) {
      const fn = u.pathname.split("/").pop();
      const out = rpc(fn, calls[calls.length - 1].body || {});
      if (out && out.status) return json(out.body, out.status);
      return json(out === undefined ? null : out);
    }
    if (u.pathname.startsWith("/rest/v1/")) {
      const out = rest(u.pathname.slice(9), method, u);
      if (out && out.status) return json(out.body, out.status);
      return json(out || []);
    }
    if (u.pathname.startsWith("/storage/v1/")) return json([]);
    return r.fulfill({ status: 200, headers: cors, contentType: "image/jpeg", body: "" });
  });
  await ctx.addInitScript(() => {
    const b64 = (o) => btoa(JSON.stringify(o)).replace(/=+$/, "");
    const exp = Math.floor(Date.now() / 1000) + 3600;
    const token = b64({ alg: "HS256" }) + "." + b64({ sub: "u-1", email: "me@example.org", exp, role: "authenticated" }) + ".sig";
    localStorage.setItem("sb-fakeproj-auth-token", JSON.stringify({
      access_token: token, refresh_token: "r", token_type: "bearer", expires_in: 3600, expires_at: exp,
      user: { id: "u-1", email: "me@example.org", aud: "authenticated", role: "authenticated", app_metadata: {}, user_metadata: {} },
    }));
  });
  return { ctx, calls };
}
const MISSING = { status: 404, body: { code: "PGRST202", message: "Could not find the function in the schema cache" } };
const watch = (page) => { page.on("pageerror", (e) => errors.push(e.message)); return page; };
const uploads = (calls, bucket) => calls.filter((c) => c.method === "POST" && c.path.startsWith(`/storage/v1/object/${bucket}/`))
  .map((c) => c.path.slice(`/storage/v1/object/${bucket}/`.length));

(async () => {
  const browser = await chromium.launch({ headless: true });

  // ---------- Neighborhood: random photo folder ----------
  for (const oldDb of [false, true]) {
    const { ctx, calls } = await fakeContext(browser, {
      rpc: (fn) => fn === "is_editor" || fn === "is_expert" ? false : fn === "count_moderation" ? 0 : undefined,
    });
    // The new name is refused by a database still on the old rules.
    await ctx.route(FAKE + "/storage/v1/object/community-photos/**", (r) => {
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      const path = new (require("url").URL)(r.request().url()).pathname;
      calls.push({ method: r.request().method(), path });
      const isNew = /\/photo\.jpg$/.test(path);
      if (oldDb && isNew) return r.fulfill({ status: 400, headers: cors, contentType: "application/json",
        body: JSON.stringify({ statusCode: "403", error: "Unauthorized", message: "new row violates row-level security policy" }) });
      r.fulfill({ headers: cors, contentType: "application/json", body: JSON.stringify({ Key: "community-photos" + path }) });
    });
    const page = watch(await ctx.newPage());
    await page.goto(URL + "/community.html");
    await page.waitForFunction(() => typeof me !== "undefined" && me && me.id === "u-1");
    const out = await page.evaluate(async () => {
      const blob = new Blob([new Uint8Array([255, 216, 255])], { type: "image/jpeg" });
      try { return await store.createPost({ author_name: "Me", lat: 40.5, lng: -111.9, taken_on: "2026-06-01", id_guess: "unsure", caption: "", precise: false }, blob); }
      catch (e) { return { error: e.message }; }
    });
    const sent = calls.find((c) => c.method === "POST" && c.path === "/rest/v1/posts");
    const ups = uploads(calls, "community-photos");
    if (!oldDb) {
      const [folder, file] = (out.image_path || "").split("/");
      ok("Neighborhood: a new photo goes in a random folder named photo.jpg", UUID.test(folder) && file === "photo.jpg", out.image_path || out.error);
      ok("...with no user id in its address", !out.image_path.includes("u-1") && ups.length === 1);
      ok("...and the post points at it", sent && sent.body.image_path === out.image_path);
    } else {
      ok("Before the new SQL: it falls back to the old name and still posts", ups.length === 2 && /^u-1\//.test(out.image_path || "")
        && sent && sent.body.image_path === out.image_path, JSON.stringify(out));
    }
    await ctx.close();
  }

  // ---------- Map: report photo names come from report_photo_slot ----------
  {
    let mode = "slot";
    const SLOT = "12345678-1234-4123-8123-123456789abc";
    const { ctx, calls } = await fakeContext(browser, {
      rpc: (fn) => {
        if (fn !== "report_photo_slot") return undefined;
        if (mode === "missing") return MISSING;
        if (mode === "limit") return { status: 400, body: { code: "P0001", message: "You've attached a lot of photos in the last hour. Please wait a while before adding more." } };
        return SLOT;
      },
    });
    await ctx.route(FAKE + "/storage/v1/object/report-photos/**", (r) => {
      const cors = { "access-control-allow-origin": "*", "access-control-allow-headers": "*", "access-control-allow-methods": "*" };
      if (r.request().method() === "OPTIONS") return r.fulfill({ status: 204, headers: cors });
      calls.push({ method: r.request().method(), path: new (require("url").URL)(r.request().url()).pathname });
      r.fulfill({ headers: cors, contentType: "application/json", body: JSON.stringify({ Key: "x" }) });
    });
    const page = watch(await ctx.newPage());
    await page.goto(URL + "/map.html");
    await page.waitForTimeout(800);
    const up = () => page.evaluate(async () => {
      try { return await store.uploadPhoto(new Blob([new Uint8Array([255, 216, 255])], { type: "image/jpeg" })); }
      catch (e) { return { error: e.message, said: !!e.said }; }
    });
    let out = await up();
    ok("Map: a report photo uses the name the database handed out", out === SLOT + ".jpg" && uploads(calls, "report-photos").pop() === SLOT + ".jpg", JSON.stringify(out));
    mode = "limit";
    const before = uploads(calls, "report-photos").length;
    out = await up();
    ok("...over the limit, nothing is uploaded and the reason is passed on", out.said && /a lot of photos/.test(out.error) && uploads(calls, "report-photos").length === before, JSON.stringify(out));
    mode = "missing";
    out = await up();
    ok("Before the new SQL: a random name, as before", typeof out === "string" && UUID.test(out.replace(/\.jpg$/, "")) && out !== SLOT + ".jpg", JSON.stringify(out));
    await ctx.close();
  }

  await browser.close();
  const real = errors.filter((e) => !/fakeproj|Failed to fetch|NetworkError|Load failed/.test(e));
  ok("No script errors", real.length === 0, real.join(" | "));
  console.log(failed ? `\n${failed} FAILED` : "\nAll checks passed");
  process.exit(failed ? 1 : 0);
})();
