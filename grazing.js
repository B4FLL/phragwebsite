// "Is this suitable for cows?" on every Phragmites dot, plus two map layers that show where cows
// could graze.
//
// The card is an estimate, built when a popup opens from:
//  - what the site already knows: invasive or native, still there, patch size and acres, herbicide
//    or grazing logged on the site, cow herds on our map, and the time of year;
//  - three public map services, asked about this one spot (rounded to about 100 m, or 1 km for
//    community reports, the same as their public spot):
//      * who manages the land: Utah land ownership (Utah Trust Lands Administration, shared via UGRC);
//      * what the land is used for: Utah Water Related Land Use (Utah Division of Water Resources,
//        via UGRC): wetland, farmland, town, open water; and whether pasture or hay fields lie
//        within 3 km (cattle nearby);
//      * BLM grazing allotments: land where cattle already graze under permit.
// The rules follow USU Extension's grazing fact sheet (Duncan et al. 2019, home page source [1]):
// grazing suits invasive stands where the water can be drained, cows can be fenced in and kept off
// native plants, from about May to mid-September, before seed heads form, at about 1.2 AUM per acre.
// Water depth, fencing and the owner's permission can only be checked on site, so the card says so.
//
// Load BEFORE map.js (map.js calls window.phragGrazing.attach while it draws the dots, which can
// happen before later scripts have run). It uses map.js's globals (map, siteState, distanceKm,
// herdList) only when a popup opens or a layer box is ticked, by which time they exist.
(function () {
  if (!window.L) return;
  const $ = (id) => document.getElementById(id);

  const OWNERS = "https://gis.trustlands.utah.gov/mapping/rest/services/Land_Ownership/FeatureServer/0/query";
  const LAND_USE = "https://services1.arcgis.com/99lidPhWCzftIe9K/ArcGIS/rest/services/WaterRelatedLandUse/FeatureServer/0/query";
  const ALLOTMENTS = "https://gis.blm.gov/arcgis/rest/services/range/BLM_Natl_Grazing_Allotment/MapServer/12/query";
  const TIMEOUT_MS = 10000;
  const PASTURE_KM = 3;
  const AUM_PER_ACRE = 1.2;   // USU: 1.2 AUM/acre over a summer cut Phragmites biomass by 67%
  const SEASON_MONTHS = 3.5;  // about June 1 to mid-September
  const HERD_NEAR_KM = 15;  // a herd this close counts in the spot's favor
  const HERD_LIST_KM = 50;  // farther herds aren't mentioned

  // ---------- Asking the map services about one spot ----------
  async function ask(url, lat, lng, extra) {
    const params = new URLSearchParams({
      geometry: `${lng},${lat}`, geometryType: "esriGeometryPoint", inSR: "4326",
      spatialRel: "esriSpatialRelIntersects", returnGeometry: "false", f: "json", ...extra,
    });
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(`${url}?${params}`, { signal: ctrl.signal });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json();
      if (data.error) throw new Error(data.error.message || "service error");
      return data;
    } finally { clearTimeout(timer); }
  }

  const cache = new Map(); // "lat,lng" -> Promise of the lookups; a failed lookup is dropped so it can be retried
  function lookUp(lat, lng) {
    const key = `${lat},${lng}`;
    if (!cache.has(key)) {
      const job = Promise.allSettled([
        ask(OWNERS, lat, lng, { outFields: "owner,admin,desig,label_state,label_federal" }),
        ask(LAND_USE, lat, lng, { outFields: "Landuse,CropGroup,Description" }),
        ask(LAND_USE, lat, lng, { where: "CropGroup IN ('Pasture Land','Hay/Turf')", distance: String(PASTURE_KM * 1000), units: "esriSRUnit_Meter", returnCountOnly: "true" }),
        ask(ALLOTMENTS, lat, lng, { outFields: "ALLOT_NAME" }),
      ]).then(([own, use, pasture, allot]) => {
        const feats = (r) => (r.status === "fulfilled" ? (r.value.features || []).map((f) => f.attributes) : null);
        const out = {
          owner: feats(own), use: feats(use), allot: feats(allot),
          pasture: pasture.status === "fulfilled" ? Number(pasture.value.count) || 0 : null,
        };
        if (out.owner === null && out.use === null && out.allot === null) cache.delete(key);
        return out;
      });
      cache.set(key, job);
    }
    return cache.get(key);
  }

  // ---------- Turning what we know into reasons ----------
  // Each reason: { mark: "yes" | "maybe" | "no" | "info", text, land?: true }
  const UDWR_LINK = { text: "Utah Division of Wildlife Resources", href: "https://wildlife.utah.gov/" };
  const BLM_LINK = { text: "the BLM's Utah office", href: "https://www.blm.gov/utah" };
  const LAND = {
    UDWR: ["yes", "State wildlife management area. Utah's wildlife managers already graze cattle on Phragmites in some of these.", UDWR_LINK],
    BLM: ["yes", "Bureau of Land Management land. Much of it is grazed under permits.", BLM_LINK],
    SITLA: ["yes", "State trust land. It is often leased for grazing.", { text: "the Utah Trust Lands Administration" }],
    FFSL: ["maybe", "State sovereign land (a lake or river bed).", { text: "Utah Forestry, Fire & State Lands" }],
    USFWS: ["maybe", "National wildlife refuge. Grazing needs the refuge's permission.", { text: "the refuge office" }],
    USFS: ["maybe", "National forest. Grazing is by permit.", { text: "the Forest Service ranger district" }],
    BR: ["maybe", "Bureau of Reclamation land.", { text: "the Bureau of Reclamation" }],
    USP: ["maybe", "State park.", { text: "the park's office" }],
    DNR: ["maybe", "State land.", { text: "the state agency that manages it" }],
    OS: ["maybe", "State land.", { text: "the state agency that manages it" }],
    Tribal: ["maybe", "Tribal land.", { text: "the tribe" }],
    Private: ["maybe", "Private land. Grazing needs the owner's OK.", { text: "the landowner (your county recorder's office can tell you who owns it)" }],
    NPS: ["no", "National park land. Grazing usually isn't allowed."],
    DOD: ["no", "Military land."],
    DOE: ["no", "Federal land closed to the public."],
    UDOT: ["no", "Road land. Not safe for cows."],
  };

  function landReason(rows) {
    if (rows === null) return { mark: "maybe", text: "Couldn't look up who manages this land right now.", land: true, failed: true };
    if (!rows.length) return { mark: "maybe", text: "No land manager is mapped here.", land: true };
    const a = rows[0];
    const known = LAND[a.admin] || LAND[a.owner];
    let [mark, text, ask] = known || ["maybe", "Public land.", { text: "whoever manages the land" }];
    if (/Wilderness|Monument/.test(a.desig || "") && mark === "yes") { mark = "maybe"; text += ` This part is a ${/Wilderness/.test(a.desig) ? "wilderness area" : "national monument"}, where grazing has extra limits.`; }
    const name = a.label_federal || a.label_state;
    if (name) text = `${name}: ${text[0].toLowerCase()}${text.slice(1)}`;
    return { mark, text, ask, land: true };
  }

  function useReason(rows) {
    if (!rows || !rows.length) return null;
    const u = rows[0];
    if (u.Landuse === "Urban") return { mark: "no", text: "In a town or city. Cows can't graze here safely." };
    if (u.Landuse === "Water") return { mark: "maybe", text: "Mapped as open water. Cows can only graze it if the water can be drained first." };
    if (u.Landuse === "Riparian/Wetland") return { mark: "yes", text: "Wetland or streamside: where cows graze Phragmites in Utah, as long as the water can be drained first.", land: true };
    if (u.Landuse === "Agricultural") {
      const what = u.CropGroup === "Pasture Land" ? "pasture" : u.CropGroup === "Hay/Turf" ? "a hay field" : "farmland";
      return { mark: "yes", text: `Mapped as ${what}.`, land: true };
    }
    return null;
  }

  const cowsFor = (acres) => (acres * AUM_PER_ACRE) / SEASON_MONTHS;
  function sizeReason(info) {
    const acres = Number(info.acres);
    if (acres > 0) {
      const cows = cowsFor(acres);
      const feeds = cows < 1 ? "less than one cow for a summer" : `about ${Math.round(cows).toLocaleString()} cow${Math.round(cows) === 1 ? "" : "s"} for a summer`;
      return { mark: acres >= 5 ? "yes" : "maybe", text: `About ${acres.toLocaleString(undefined, { maximumFractionDigits: 2 })} acres: enough for ${feeds} (USU's rate: 1.2 cow-months per acre).${acres < 5 ? " Fencing a small patch can cost more than other treatments." : ""}` };
    }
    if (["single", "small", "medium"].includes(info.size)) return { mark: "maybe", text: "Small patch (under 100 m²). Fencing it for cows would likely cost more than other treatments." };
    if (info.size === "large") return { mark: "info", text: "Over 100 m², acres unknown. Measure it (Measure an area) to see how many cows it could feed." };
    return { mark: "info", text: "Patch size unknown." };
  }

  const KIND = {
    invasive: { mark: "yes", text: "Invasive Phragmites: cows eating it helps." },
    native: { mark: "no", text: "Native Phragmites. Leave it: it belongs in healthy wetlands." },
    unsure: { mark: "maybe", text: "Not confirmed as the invasive kind yet. An expert should check before anyone grazes it." },
    unspecified: { mark: "maybe", text: "Only identified as Phragmites, not which kind. Make sure it's the invasive kind first." },
  };

  function inSeason(d) { const m = d.getMonth() + 1; return (m >= 5 && m <= 8) || (m === 9 && d.getDate() <= 15); }

  function judge(info, land, now = new Date()) {
    const st = siteState(info.site);
    const reasons = [KIND[info.cat] || KIND.unspecified];
    if (st.gone) reasons.push({ mark: "no", text: "The last check found no Phragmites here." });
    const owner = landReason(land.owner);
    reasons.push(owner);
    const use = useReason(land.use);
    if (use) reasons.push(use);
    if (land.allot && land.allot.length) reasons.push({ mark: "yes", text: `Inside the ${land.allot[0].ALLOT_NAME || "a"} BLM grazing allotment: cattle already graze here under permit.`, land: true });
    if (land.pasture > 0) reasons.push({ mark: "yes", text: `Pasture or hay fields within ${PASTURE_KM} km, so there are likely cattle nearby.` });
    else if (land.pasture === 0) reasons.push({ mark: "info", text: `No pasture or hay fields mapped within ${PASTURE_KM} km. Cows would likely be trucked in.` });
    const herds = typeof herdList !== "undefined" ? herdList : [];
    if (herds.length) {
      let best = null;
      for (const h of herds) { const d = distanceKm(info.lat, info.lng, h.lat, h.lng); if (!best || d < best.d) best = { h, d }; }
      if (best.d <= HERD_LIST_KM) reasons.push({ mark: best.d <= HERD_NEAR_KM ? "yes" : "info", text: `Nearest herd on our map: ${best.h.name}, ${best.d.toFixed(1)} km away.` });
    }
    reasons.push(sizeReason(info));
    const yearAgo = new Date(now); yearAgo.setFullYear(now.getFullYear() - 1);
    const sprayed = st.treatments.filter((t) => t.method === "herbicide" && new Date(t.happened_on) >= yearAgo).pop();
    if (sprayed) reasons.push({ mark: "maybe", text: `Sprayed with herbicide on ${sprayed.happened_on}. Check the product label for how long cows must stay off.` });
    const grazed = st.treatments.filter((t) => t.method === "grazing").pop();
    if (grazed) reasons.push({ mark: "yes", text: `Grazed before (${grazed.happened_on}).` });
    reasons.push({ mark: "info", text: inSeason(now)
      ? "It's grazing season now (about May to mid-September, before seed heads form)."
      : "Best time to graze: about May to mid-September, before seed heads form." });

    const has = (m) => reasons.some((r) => r.mark === m);
    let verdict;
    if (has("no")) verdict = "no";
    else if (has("maybe") || reasons[0].mark !== "yes" || !reasons.some((r) => r.land && r.mark === "yes")) verdict = "maybe";
    else verdict = "good";
    return { verdict, reasons, ask: owner.ask && verdict !== "no" ? owner.ask : null, failed: !!owner.failed };
  }

  // ---------- The card in each popup ----------
  const VERDICT = { good: "Good candidate", maybe: "Maybe: check first", no: "Not suitable", wait: "Checking…" };
  const MARK = { yes: ["✓", "Good"], maybe: ["!", "Check first"], no: ["✗", "Problem"], info: ["i", "Note"] };
  const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };

  function render(card, info) {
    const pill = card.querySelector(".cow-verdict");
    const body = card.querySelector(".cow-body");
    const point = spot(info);
    pill.className = "cow-verdict cow-wait"; pill.textContent = VERDICT.wait;
    body.replaceChildren(mk("p", "small", "Looking up the land at this spot…"));
    lookUp(point.lat, point.lng).then((land) => {
      if (!card.isConnected) return;
      const j = judge(info, land);
      pill.className = "cow-verdict cow-" + j.verdict; pill.textContent = VERDICT[j.verdict];
      const ul = mk("ul", "cow-reasons");
      for (const r of j.reasons) {
        const li = mk("li", "cow-r-" + r.mark);
        const m = mk("span", "cow-mark", MARK[r.mark][0]);
        m.setAttribute("aria-hidden", "true");
        li.append(m, mk("span", "visually-hidden", MARK[r.mark][1] + ": "), document.createTextNode(r.text));
        ul.append(li);
      }
      const parts = [ul];
      if (j.ask) {
        const p = mk("p", "cow-ask");
        p.append(mk("strong", "", "Who to ask: "));
        if (j.ask.href) { const a = mk("a", "", j.ask.text); a.href = j.ask.href; a.target = "_blank"; a.rel = "noopener"; p.append(a); }
        else p.append(j.ask.text);
        parts.push(p);
      }
      if (j.failed) {
        const retry = mk("button", "link-btn", "Try again");
        retry.type = "button";
        retry.addEventListener("click", () => render(card, info));
        parts.push(retry);
      }
      const note = mk("p", "cow-note small", "Our estimate from public maps and USU's grazing research. Water depth, fencing and the owner's OK can only be checked on site. ");
      const how = mk("a", "", "How grazing works");
      how.href = "index.html#grazing";
      note.append(how);
      parts.push(note);
      body.replaceChildren(...parts);
    });
  }

  // The spot sent to the map services: about 100 m for public records, about 1 km for community
  // reports (their public spot is already rounded that far).
  function spot(info) {
    const places = info.kind === "report" ? 2 : 3;
    const r = (v) => Number(v.toFixed(places));
    return { lat: r(info.lat), lng: r(info.lng) };
  }

  // Called by map.js for every Phragmites dot. info: { lat, lng, cat, site, size, acres, kind }
  function attach(marker, el, info) {
    const card = mk("details", "cow-card");
    const sum = mk("summary");
    sum.append(mk("span", "cow-q", "🐄 Suitable for cows?"), " ", mk("span", "cow-verdict cow-wait", "Open to check"));
    card.append(sum, mk("div", "cow-body"));
    const head = el.querySelector(".old-warning") || el.querySelector(".popup-sub") || el.querySelector("h4");
    head.after(card);
    // Ask the map services only when someone opens the card, not every time a popup opens.
    card.addEventListener("toggle", () => { if (card.open) render(card, info); });
    marker.on("popupopen", () => { if (card.open) render(card, info); });
  }

  // ---------- Map layers: who manages the land, and BLM grazing allotments ----------
  // ArcGIS map services draw any box as a picture, so each tile asks for its own box.
  const ArcTiles = L.TileLayer.extend({
    getTileUrl(coords) {
      const size = this.getTileSize();
      const nw = coords.scaleBy(size), se = nw.add(size);
      const crs = this._map.options.crs;
      const a = crs.project(this._map.unproject(nw, coords.z)), b = crs.project(this._map.unproject(se, coords.z));
      const q = new URLSearchParams({
        bbox: [a.x, b.y, b.x, a.y].map((n) => n.toFixed(1)).join(","), bboxSR: "3857", imageSR: "3857",
        size: `${size.x},${size.y}`, format: "png32", transparent: "true", f: "image", ...this.options.params,
      });
      return `${this._url}?${q}`;
    },
  });
  const layers = {
    owners: new ArcTiles("https://gis.trustlands.utah.gov/mapping/rest/services/Land_Ownership/MapServer/export", {
      opacity: 0.55, minZoom: 6, maxZoom: 19, params: {},
      attribution: 'Land ownership: <a href="https://gis.utah.gov/data/cadastre/land-ownership" target="_blank" rel="noopener">Utah Trust Lands Administration / UGRC</a>',
    }),
    allotments: new ArcTiles("https://gis.blm.gov/arcgis/rest/services/range/BLM_Natl_Grazing_Allotment/MapServer/export", {
      opacity: 0.7, minZoom: 6, maxZoom: 19, params: { layers: "show:12" },
      attribution: 'Grazing allotments: <a href="https://www.blm.gov/programs/natural-resources/rangelands-and-grazing" target="_blank" rel="noopener">BLM</a>',
    }),
  };
  for (const [id, name] of [["show-owners", "owners"], ["show-allotments", "allotments"]]) {
    const box = $(id);
    if (!box) continue;
    box.checked = false; // not remembered: some browsers restore ticks on reload without drawing the layer
    box.addEventListener("change", () => {
      box.checked ? layers[name].addTo(map) : map.removeLayer(layers[name]);
      if (name === "owners") $("owner-legend").hidden = !box.checked;
    });
  }

  window.phragGrazing = { attach, judge, lookUp, cowsFor };
})();
