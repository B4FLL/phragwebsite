// "Measure an area and estimate costs" on the map: outline a patch or a wetland by clicking its
// corners, then see its size, the records inside it, and rough costs per method. The costs come from
// the home page's "How the methods compare" table, including anything editors changed with Edit page,
// so the numbers stay in step with the cited sources. Only costs written "per acre" are multiplied out;
// the rest (per AUM, per collar) are quoted as written, since turning them into acres would need
// numbers our sources don't give.
// Uses map.js's globals (map, markers, visibleMarkers, LABELS, setPicking, showHint, the form closers),
// so load it after map.js.
(function () {
  // The map itself didn't load (map.js stops early without Leaflet, leaving `map` unusable: even
  // `typeof map` throws then, so check Leaflet first and never touch `map` in that case).
  if (typeof L === "undefined") return;
  try { if (!(map instanceof L.Map)) return; } catch (e) { return; }
  const { demo, sb } = window.phrag;
  const ACRE_M2 = 4046.8564224;
  const $ = (id) => document.getElementById(id);

  // ---------- Geometry ----------
  // Area of a lat/lng polygon on the earth, in square meters (the same formula Leaflet.draw uses).
  function areaM2(points) {
    const R = 6378137, rad = Math.PI / 180;
    let sum = 0;
    for (let i = 0; i < points.length; i++) {
      const a = points[i], b = points[(i + 1) % points.length];
      sum += (b.lng - a.lng) * rad * (2 + Math.sin(a.lat * rad) + Math.sin(b.lat * rad));
    }
    return Math.abs(sum * R * R / 2);
  }
  // Is a point inside the outline? (Ray casting; fine for areas the size of a wetland.)
  function inside(p, poly) {
    let hit = false;
    for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a.lat > p.lat) !== (b.lat > p.lat) && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng) hit = !hit;
    }
    return hit;
  }

  // ---------- Costs from the home page table ----------
  // Rows are compare-N-method / compare-N-cost. The HTML gives the defaults; saved edits win, and a
  // row an editor cleared is left out (as on the home page).
  let costRows = null;
  async function loadCosts() {
    if (costRows) return costRows;
    const values = {};
    try {
      const html = await (await fetch("index.html")).text();
      const doc = new DOMParser().parseFromString(html, "text/html");
      doc.querySelectorAll('[data-edit^="compare-"]').forEach((el) => (values[el.dataset.edit] = el.textContent.trim().replace(/\s+/g, " ")));
    } catch (e) { console.error(e); }
    try {
      if (demo) Object.assign(values, JSON.parse(localStorage.getItem("phragContent") || "{}"));
      else {
        const { data, error } = await sb.from("site_content").select("key,value").like("key", "compare-%");
        if (error) throw error;
        data.forEach((r) => (values[r.key] = r.value));
      }
    } catch (e) { console.error(e); }
    const nums = [...new Set(Object.keys(values).map((k) => (k.match(/^compare-(\d+)-(method|cost)$/) || [])[1]).filter(Boolean))]
      .map(Number).sort((a, b) => a - b);
    costRows = nums.map((n) => ({ method: (values[`compare-${n}-method`] || "").trim(), cost: (values[`compare-${n}-cost`] || "").trim() }))
      .filter((r) => r.method);
    return costRows;
  }
  // "$100 per acre", "$80–120 per acre", "$1,200 an acre" → [low, high]; anything else → null.
  function perAcre(text) {
    const m = String(text).replace(/\[\d+\]/g, "").match(/\$\s?([\d,]+(?:\.\d+)?)(?:\s*(?:–|-|to)\s*\$?\s?([\d,]+(?:\.\d+)?))?\s*(?:per|an|a|\/)\s*acre/i);
    if (!m) return null;
    const lo = +m[1].replace(/,/g, ""), hi = m[2] ? +m[2].replace(/,/g, "") : lo;
    return [lo, hi];
  }
  const money = (n) => "$" + (n >= 1000 ? Math.round(n / 10) * 10 : Math.round(n)).toLocaleString();

  // ---------- Drawing ----------
  const layer = L.layerGroup().addTo(map);
  let points = [], drawing = false, shape = null;

  function redraw() {
    layer.clearLayers();
    points.forEach((p) => L.circleMarker(p, { radius: 5, color: "#fff", weight: 2, fillColor: "#e67e22", fillOpacity: 1, interactive: false }).addTo(layer));
    shape = points.length >= 3 ? L.polygon(points, { color: "#e67e22", weight: 3, fillOpacity: 0.15, interactive: false })
      : points.length === 2 ? L.polyline(points, { color: "#e67e22", weight: 3, dashArray: "6 6", interactive: false }) : null;
    if (shape) shape.addTo(layer);
    $("area-undo").disabled = !points.length;
    $("area-clear").disabled = !points.length;
    report();
  }

  let reportTurn = 0; // only the newest report() draws, since it waits for the cost table
  async function report() {
    const turn = ++reportTurn;
    const out = $("area-result");
    out.textContent = "";
    if (points.length < 3) {
      $("area-info").textContent = drawing
        ? `Click the map at each corner of the area (${points.length} of at least 3 so far).`
        : "Press Outline an area, then click the map at each corner.";
      return;
    }
    if (drawing) $("area-info").textContent = `${points.length} corners. Keep clicking to add more, or press Done.`;
    const m2 = areaM2(points), acres = m2 / ACRE_M2;
    const h = (tag, text, cls) => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
    out.append(h("p", `About ${acres.toLocaleString(undefined, { maximumFractionDigits: acres < 10 ? 2 : 0 })} acres (${(m2 / 10000).toLocaleString(undefined, { maximumFractionDigits: 2 })} hectares)`, "area-size"));

    const inPoly = visibleMarkers().filter((x) => inside(x.m.getLatLng(), points));
    const byCat = {};
    inPoly.forEach((x) => (byCat[x.cat] = (byCat[x.cat] || 0) + 1));
    const treated = inPoly.filter((x) => x.rec.treatments).length, gone = inPoly.filter((x) => x.gone).length;
    const parts = Object.entries(byCat).map(([c, n]) => `${n} ${LABELS[c].toLowerCase()}`);
    out.append(h("p", inPoly.length
      ? `${inPoly.length} record${inPoly.length === 1 ? "" : "s"} shown on the map ${inPoly.length === 1 ? "lies" : "lie"} inside: ${parts.join(", ")}.` +
        (treated ? ` ${treated} already treated.` : "") + (gone ? ` ${gone} last checked as gone.` : "")
      : "No records shown on the map lie inside this outline."));

    const rows = await loadCosts();
    if (turn !== reportTurn || !rows.length) return;
    out.append(h("p", "Rough costs from our sources:", "area-costs-head"));
    const ul = h("ul", "", "area-costs");
    for (const r of rows) {
      const li = h("li");
      li.append(h("strong", r.method + ": "));
      const rate = perAcre(r.cost);
      if (rate) {
        const [lo, hi] = rate.map((v) => v * acres);
        li.append(`about ${lo === hi ? money(lo) : money(lo) + "–" + money(hi)} for this area (${r.cost.replace(/\s*\[\d+\]/g, "").replace(/^about /i, "")}).`);
      } else if (/\$/.test(r.cost)) li.append(`${r.cost} (not a per-acre cost, so not worked out for this area)`);
      else li.append(r.cost || "No cost in our sources yet");
      ul.append(li);
    }
    out.append(ul, h("p", "For planning only. Real costs depend on the site, access, permits, and how many times it must be treated. Numbers in [brackets] refer to the sources on the home page.", "small"));
  }

  function onClick(e) { points.push(e.latlng); redraw(); }
  function start() {
    if (typeof closeForm === "function") closeForm();
    if (typeof closeHerdForm === "function") closeHerdForm();
    if (typeof closeSiteForm === "function") closeSiteForm();
    points = [];
    drawing = true;
    $("area-tools").hidden = false;
    $("area-btn").hidden = true;
    $("area-done").hidden = false;
    map.closePopup();
    setPicking(true);
    map.on("click", onClick);
    if (window.matchMedia("(max-width: 760px)").matches) $("map-wrap").scrollIntoView({ behavior: "smooth", block: "start" });
    redraw();
  }
  function stop() {
    if (!drawing) return;
    drawing = false;
    setPicking(false);
    map.off("click", onClick);
    $("area-btn").hidden = false;
    $("area-btn").textContent = "Outline a new area";
    $("area-done").hidden = true;
    redraw();
  }
  function clearAll() { stop(); points = []; layer.clearLayers(); $("area-tools").hidden = true; $("area-btn").textContent = "Outline an area"; }

  $("area-btn").addEventListener("click", start);
  $("area-done").addEventListener("click", stop);
  $("area-undo").addEventListener("click", () => { points.pop(); redraw(); });
  $("area-clear").addEventListener("click", () => { if (drawing) { points = []; redraw(); } else clearAll(); });
  $("area-center").addEventListener("click", () => { if (!drawing) start(); points.push(map.getCenter()); redraw(); });
  // Starting a report, a herd or a site update ends outlining (one map tool at a time).
  ["pick-btn", "herd-btn"].forEach((id) => $(id) && $(id).addEventListener("click", stop));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape" && drawing) stop(); });

  window.phragArea = { areaM2, inside, perAcre, points: () => points.slice() };
})();
