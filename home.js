// Home page: real record counts, and a small Utah map drawn from the same public records the
// big map uses (no map tiles). If the files can't be loaded, both simply stay hidden.
(function () {
  // The team section moved to team.html; old links to index.html#team still land on it.
  const toTeam = () => { if (location.hash === "#team") location.replace("team.html"); };
  addEventListener("hashchange", toTeam);
  if (location.hash === "#team") { toTeam(); return; }
  const FILES = ["data/inat-utah.json", "data/gbif-utah.json"];
  const OLD_YEARS = 5; // same cut-off as map.js
  const figure = document.getElementById("hero-map");
  const stats = document.getElementById("record-stats");
  if (!figure || !stats) return;

  // Utah's outline as [longitude, latitude], including the notch in the north-east corner.
  const OUTLINE = [[-114.05, 42], [-111.05, 42], [-111.05, 41], [-109.05, 41], [-109.05, 37], [-114.05, 37]];
  const SCALE = 100; // drawing units per degree of latitude
  const SQUEEZE = Math.cos((39.5 * Math.PI) / 180); // a degree of longitude is shorter than one of latitude
  const x = (lng) => (lng + 114.05) * SCALE * SQUEEZE;
  const y = (lat) => (42 - lat) * SCALE;

  function svg(tag, attrs) {
    const el = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const k of Object.keys(attrs)) el.setAttribute(k, attrs[k]);
    return el;
  }

  function draw(records) {
    const pic = svg("svg", { viewBox: `-8 -8 ${x(-109.05) + 16} ${y(37) + 16}`, "aria-hidden": "true" });
    pic.appendChild(svg("polygon", { class: "hero-map-state", points: OUTLINE.map(([a, b]) => `${x(a)},${y(b)}`).join(" ") }));
    for (const r of records) {
      if (r.lng < -114.1 || r.lng > -109 || r.lat < 36.9 || r.lat > 42.1) continue;
      pic.appendChild(svg("circle", { class: "hero-map-dot", cx: x(r.lng).toFixed(1), cy: y(r.lat).toFixed(1), r: 3 }));
    }
    figure.querySelector("a").appendChild(pic);
    figure.hidden = false;
  }

  Promise.all(FILES.map((f) => fetch(f).then((res) => {
    if (!res.ok) throw new Error(`${f}: HTTP ${res.status}`);
    return res.json();
  }))).then((sets) => {
    const records = sets.flatMap((s) => s.records);
    const cutoff = new Date(new Date().setFullYear(new Date().getFullYear() - OLD_YEARS)).toISOString().slice(0, 10);
    const recent = records.filter((r) => r.date && r.date >= cutoff).length;
    document.getElementById("stat-total").textContent = records.length.toLocaleString();
    document.getElementById("stat-recent").textContent = recent.toLocaleString();
    // Same test as gbifCategory() in map.js: only records named as subsp. australis count as invasive.
    const invasive = records.filter((r) => /australis (subsp\. |ssp\. )?australis/i.test(r.taxon || "")).length;
    document.getElementById("stat-invasive").textContent = invasive.toLocaleString();
    // The older of the two download dates, so the page never claims to be newer than its data.
    const fetched = sets.map((s) => s.fetched).sort()[0];
    document.getElementById("stat-date").textContent =
      new Date(fetched + "T12:00:00").toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" });
    stats.hidden = false;
    draw(records);
  }).catch((e) => console.error(e));
})();

// "What we've done so far": live counts of reports, expert-checked reports, neighborhood photos and
// herds. Each number shows only when it is above zero. Reads the same public views the map and
// Report Phragmites pages read, so no private data is involved. In demo mode it counts this browser's
// demo data instead.
(function () {
  const band = document.getElementById("impact");
  if (!band || !window.phrag) return;
  const { demo, sb } = window.phrag;

  function show(key, n) {
    const item = band.querySelector(`[data-live="${key}"]`);
    if (!item || !(n > 0)) return;
    item.querySelector("dd").textContent = n.toLocaleString();
    item.hidden = false;
  }

  if (demo) {
    const read = (k) => { try { return JSON.parse(localStorage.getItem(k) || "[]"); } catch (e) { return []; } };
    const reports = read("phragReports").filter((r) => r.status !== "rejected");
    show("reports", reports.length);
    show("verified", reports.filter((r) => r.status === "verified").length);
    show("posts", read("phragPosts").filter((p) => p.status === "visible" && p.approved !== false).length);
    show("herds", read("phragHerds").length);
    return;
  }

  // head: true asks only for the count, not the rows.
  const count = (table, filter) => {
    let q = sb.from(table).select("id", { count: "exact", head: true });
    if (filter) q = filter(q);
    return q.then(({ count: n, error }) => { if (error) throw error; return n; });
  };
  const jobs = [
    ["reports", count("public_reports")],
    ["verified", count("public_reports", (q) => q.eq("status", "verified"))],
    ["posts", count("public_posts")],
    ["herds", count("cow_herds")],
  ];
  // Each count stands alone: one failing (say, a table not set up yet) doesn't hide the others.
  for (const [key, job] of jobs) job.then((n) => show(key, n)).catch((e) => console.warn(`impact ${key}:`, e.message || e));
})();
