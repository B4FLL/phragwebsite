// Utah Phragmites map: GBIF records + community reports + expert verification.
// With no Supabase keys in config.js this runs in demo mode (reports stay in this browser).

const { cfg, demo, sb, getMember, photoUrls } = window.phrag; // shared sign-in client from auth.js

// The map library comes from unpkg (or jsDelivr if that's blocked, see map.html). If neither
// loaded, say so instead of leaving a blank box and "Loading…" forever.
if (typeof L === "undefined") {
  const msg = "The map couldn't load. The network may be blocking the map library, or you may be offline. Try reloading, or another network.";
  const box = document.getElementById("map");
  box.textContent = "";
  box.classList.add("map-failed");
  box.append(Object.assign(document.createElement("p"), { textContent: msg }));
  document.getElementById("stats").textContent = msg;
  const herds = document.getElementById("herd-list");
  if (herds) herds.textContent = "Not available without the map.";
  document.getElementById("pick-btn").hidden = true; // reporting needs the map to place the pin
  throw new Error("Leaflet didn't load");
}

// Colour = kind, and only three of them: "not sure" community reports share the grey of records
// nobody identified to subspecies, so the map reads red / blue / grey.
const COLORS = { invasive: "#c0392b", native: "#2a6fb0", unspecified: "#8a8a80", unsure: "#8a8a80" };
const STAGES = { green: "Green, no plumes yet", flowering: "Flowering (purple or tan plumes)", seeds: "Fluffy seed heads", dead: "Dry brown stalks" };
const LABELS = { invasive: "Invasive Phragmites", native: "Native Phragmites", unsure: "Not sure which kind", unspecified: "Phragmites, kind not known" };
const SIZES = { single: "A few stems", small: "Under 10 m²", medium: "10–100 m²", large: "Over 100 m²" };
const $ = (id) => document.getElementById(id);
let me = null; // the signed-in member (from getMember), once known; null for visitors
// "Dec 7, 2026" from "2026-12-07", read as a local day (not UTC midnight, which is the day before in Utah).
const fmtDay = (ymd) => { const [y, m, d] = String(ymd).split("-").map(Number); return y && m && d ? new Date(y, m - 1, d).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" }) : ymd; };

// ---------- Data access ----------
const DEMO_KEY = "phragReports";
// Experts and editors are never held by the automatic text check (supabase/auto-moderation.sql).
const isMember = () => !!(me && (me.isExpert || me.isEditor));
const textHold = (text) => (isMember() || !window.phragTextCheck ? null : window.phragTextCheck(text)); // text-check.js
const heldWarning = (form, text) => !!(window.phragHeldWarning && window.phragHeldWarning(form, text, isMember()));
const OLDEST_DATE = "2000-01-01"; // earliest "date seen" the report and herd forms accept
class StaleError extends Error { constructor() { super("changed by someone else"); this.stale = true; } }
const STALE_MSG = "Another expert already changed this report. The lists have been refreshed.";

const store = {
  async listPublic() {
    // Rounded to 2 decimals (about 1 km) like the database's public_reports view, so demo mode
    // shows the same thing visitors would see.
    const r2 = (n) => Math.round(n * 100) / 100;
    if (demo) return JSON.parse(localStorage.getItem(DEMO_KEY) || "[]").filter((r) => r.status !== "rejected" && !r.private)
      .map((r) => ({ ...r, lat: r2(r.lat), lng: r2(r.lng), notes: r.held_reason ? null : r.notes })); // held notes stay private
    const { data, error } = await sb.from("public_reports").select("*");
    if (error) throw error;
    return data;
  },
  // Returns the optional details that had to be left out because the database doesn't have their
  // columns yet (photo_path and contact need supabase/report-extras.sql, area_acres needs
  // supabase/site-history.sql). An empty list means everything was saved.
  async submit(r) {
    if (demo) {
      const all = JSON.parse(localStorage.getItem(DEMO_KEY) || "[]");
      all.push({ ...r, id: "demo-" + Date.now(), status: "unverified", created_at: new Date().toISOString(), held_reason: textHold(r.notes) });
      localStorage.setItem(DEMO_KEY, JSON.stringify(all));
      return [];
    }
    // Grouped by the SQL file that adds them, since those columns arrive together.
    const GROUPS = [["photo_path", "contact"], ["area_acres"], ["plant_stage", "landowner", "private"], ["status_key"]];
    const row = { ...r }, dropped = [];
    for (;;) {
      const { error } = await sb.from("reports").insert(row);
      if (!error) return dropped;
      const msg = (error && error.message) || "";
      const left = GROUPS.filter((g) => g.some((k) => k in row));
      if (!left.length || !(error.code === "PGRST204" || left.flat().some((k) => msg.includes(k)))) throw error;
      // Leave out the group whose column the database named, or every optional one if it named none.
      const named = left.filter((g) => g.some((k) => msg.includes(`'${k}'`)));
      const drop = (named.length ? named : left).flat();
      // Never publish a report someone asked to keep private just because the database is older.
      if (row.private && drop.includes("private")) throw { code: "NO_PRIVATE" };
      for (const k of drop) if (k in row) { delete row[k]; dropped.push(k); }
    }
  },
  // Saves a report photo (already re-drawn as a JPEG) and returns its path. Demo mode keeps it in
  // this browser as a data address instead.
  async uploadPhoto(blob) {
    if (demo) return new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob); });
    // report_photo_slot (report-extras.sql) hands out a one-time name, at most 6 an hour per
    // connection. Before that SQL is run, make up a random name as before.
    let name = crypto.randomUUID();
    const slot = await sb.rpc("report_photo_slot");
    if (!slot.error) { if (/^[0-9a-f-]{36}$/.test(slot.data)) name = slot.data; }
    else if (!/report_photo_slot|PGRST202|42883/.test(slot.error.message + slot.error.code)) {
      throw Object.assign(new Error(slot.error.message), { said: true });
    }
    const path = name + ".jpg";
    const { error } = await sb.storage.from("report-photos").upload(path, blob, { contentType: "image/jpeg" });
    if (error) throw error;
    return path;
  },
  // What experts decided about the reports with these private keys (report-extras.sql). null means the
  // database doesn't have report_status() yet.
  async reportStatus(keys) {
    if (demo) return JSON.parse(localStorage.getItem(DEMO_KEY) || "[]").filter((r) => r.status_key && keys.includes(r.status_key))
      .map((r) => ({ key: r.status_key, status: r.status, decided_at: r.decided_at || null, observed_on: r.observed_on, expert_note: r.expert_note || null }));
    const { data, error } = await sb.rpc("report_status", { p_keys: keys });
    if (error) { if (/report_status|PGRST202|42883/.test(error.message + error.code)) return null; throw error; }
    return data;
  },
  async listUnverified() {
    if (demo) return JSON.parse(localStorage.getItem(DEMO_KEY) || "[]").filter((r) => r.status === "unverified");
    const { data, error } = await sb.from("reports").select("*").eq("status", "unverified").order("created_at");
    if (error) throw error;
    return data;
  },
  async listByStatus(status) { // experts only; the 50 most recently filed
    if (demo) return JSON.parse(localStorage.getItem(DEMO_KEY) || "[]").filter((r) => r.status === status).reverse().slice(0, 50);
    const { data, error } = await sb.from("reports").select("*").eq("status", status).order("created_at", { ascending: false }).limit(50);
    if (error) throw error;
    return data;
  },
  // fromStatus is the state this page showed. If another expert changed the report meanwhile,
  // nothing is updated and a StaleError is thrown, so one expert can't silently undo another.
  async setStatus(id, status, expert_note, fromStatus) {
    if (demo) {
      const all = JSON.parse(localStorage.getItem(DEMO_KEY) || "[]");
      const r = all.find((x) => x.id === id);
      if (!r || (fromStatus && r.status !== fromStatus)) throw new StaleError();
      Object.assign(r, { status, expert_note, decided_at: status === "unverified" ? null : new Date().toISOString() });
      localStorage.setItem(DEMO_KEY, JSON.stringify(all));
      return;
    }
    const { data: { user } } = await sb.auth.getUser();
    let q = sb.from("reports").update({ status, expert_note, verified_by: status === "unverified" ? null : user.id }).eq("id", id);
    if (fromStatus) q = q.eq("status", fromStatus);
    const { data, error } = await q.select("id");
    if (error) throw error;
    if (!data || !data.length) throw new StaleError();
  },
  // Permanently removes a rejected report. Only rejected ones (the database rule in
  // supabase/members.sql enforces the same). Throws if nothing was deleted.
  async removeRejected(id) {
    if (demo) {
      const all = JSON.parse(localStorage.getItem(DEMO_KEY) || "[]");
      const left = all.filter((x) => !(x.id === id && x.status === "rejected"));
      if (left.length === all.length) throw new Error("not deleted");
      localStorage.setItem(DEMO_KEY, JSON.stringify(left));
      return;
    }
    // delete_rejected_report (members.sql) only allows it 7 days after the rejection, logs it,
    // and returns the photo's path. Before that SQL is run, fall back to a plain delete.
    let photo = null;
    const res = await sb.rpc("delete_rejected_report", { p_id: id });
    if (res.error && /delete_rejected_report|PGRST202|42883/.test(res.error.message + res.error.code)) {
      const { data, error } = await sb.from("reports").delete().eq("id", id).eq("status", "rejected").select("id, photo_path");
      if (error) throw error;
      if (!data.length) throw new Error("not deleted (already gone, no longer rejected, or members.sql not re-run)");
      photo = data[0].photo_path;
    } else if (res.error) throw Object.assign(new Error(res.error.message), { refused: true });
    else photo = res.data;
    if (photo) { // its photo goes too; if that fails the report is still gone
      const { error: e2 } = await sb.storage.from("report-photos").remove([photo]);
      if (e2) console.error(e2);
    }
  },
};

// Cow herds (team-entered). Real mode: the cow_herds table (supabase/herds.sql). Demo mode: this browser only.
const HERD_KEY = "phragHerds";
const herdStore = {
  async list() {
    if (demo) return JSON.parse(localStorage.getItem(HERD_KEY) || "[]");
    const { data, error } = await sb.from("cow_herds").select("*").order("created_at");
    if (error) throw error;
    return data;
  },
  async add(h) {
    if (demo) {
      const all = JSON.parse(localStorage.getItem(HERD_KEY) || "[]");
      all.push({ ...h, id: "demo-herd-" + Date.now() });
      localStorage.setItem(HERD_KEY, JSON.stringify(all));
      return;
    }
    const { error } = await sb.from("cow_herds").insert(h);
    if (error) throw error;
  },
  async remove(id) {
    if (demo) {
      localStorage.setItem(HERD_KEY, JSON.stringify(JSON.parse(localStorage.getItem(HERD_KEY) || "[]").filter((x) => x.id !== id)));
      return;
    }
    const { error } = await sb.from("cow_herds").delete().eq("id", id);
    if (error) throw error;
  },
};

// Site history: dated checks ("still there", "gone"...) and treatments on any dot
// (supabase/site-history.sql). A site is the dot's id: "inat-…", "gbif-…" or "report-<id>".
// Demo mode keeps them in this browser. list() returns null when the SQL hasn't been run yet,
// so the map simply has no history then.
const EVENT_KEY = "phragSiteEvents";
const readDemoEvents = () => JSON.parse(localStorage.getItem(EVENT_KEY) || "[]");
const eventStore = {
  async list() {
    if (demo) return readDemoEvents().map((e) => (e.held_reason ? { ...e, notes: null, done_by: null } : e)); // held text stays private
    const { data, error } = await sb.from("public_site_events").select("*");
    if (error) {
      if (["42P01", "PGRST205"].includes(error.code) || error.status === 404) return null;
      throw error;
    }
    return data;
  },
  async add(ev) {
    if (demo) {
      const all = readDemoEvents();
      all.push({ ...ev, id: "demo-ev-" + Date.now(), created_at: new Date().toISOString(), by_expert: !!(me && me.isExpert), is_mine: !!me,
        held_reason: textHold([ev.notes, ev.done_by].filter(Boolean).join(" ")) });
      localStorage.setItem(EVENT_KEY, JSON.stringify(all));
      return;
    }
    const { error } = await sb.from("site_events").insert(ev);
    if (error) throw error;
  },
  async setOutcome(id, outcome) {
    if (demo) {
      const all = readDemoEvents();
      const ev = all.find((x) => x.id === id);
      if (ev) ev.outcome = outcome;
      localStorage.setItem(EVENT_KEY, JSON.stringify(all));
      return;
    }
    const { error } = await sb.rpc("set_treatment_outcome", { p_id: id, p_outcome: outcome });
    if (error) throw error;
  },
  async remove(id) {
    if (demo) {
      localStorage.setItem(EVENT_KEY, JSON.stringify(readDemoEvents().filter((x) => x.id !== id)));
      return;
    }
    const { data, error } = await sb.from("site_events").delete().eq("id", id).select("id");
    if (error) throw error;
    if (!data || !data.length) throw new Error("not deleted");
  },
};

// ---------- Map ----------
// Popups move the map so they open below the search bar (top) and above the credits (bottom),
// not hidden behind them. Set before any popup is made.
L.Popup.mergeOptions({ autoPanPaddingTopLeft: L.point(12, 132), autoPanPaddingBottomRight: L.point(12, 36) }); // clear of the search box and kind chips
// leaflet-rotate adds bearing support; touchRotate lets phones twist with two fingers.
// minZoom 5 keeps the whole western US in reach but stops zooming out so far that the world repeats.
const map = L.map("map", { rotate: true, bearing: 0, touchRotate: true, rotateControl: false, minZoom: 5 }).setView([39.3, -111.6], 7);
// leaflet-rotate's popups don't honour the padding above when they pan, so a popup near the top
// opened under the search box and kind chips. Measure the open popup and move the map ourselves.
map.on("popupopen", (e) => {
  setTimeout(() => {
    const box = e.popup.getElement && e.popup.getElement();
    if (!box || !box.isConnected) return;
    const p = box.getBoundingClientRect(), c = map.getContainer().getBoundingClientRect();
    const top = 132, side = 12, bottom = 36;
    let dx = 0, dy = 0;
    if (p.top - c.top < top) dy = p.top - c.top - top;
    else if (c.bottom - p.bottom < bottom && p.height < c.height - top - bottom) dy = bottom - (c.bottom - p.bottom);
    if (p.left - c.left < side) dx = p.left - c.left - side;
    else if (c.right - p.right < side) dx = side - (c.right - p.right);
    if (dx || dy) map.panBy([dx, dy]);
  }, 60);
});

// Leaflet's own buttons (zoom, layers) are links with role="button", which Enter presses but
// Space doesn't. Make Space work too, as it does on real buttons.
map.getContainer().addEventListener("keydown", (e) => {
  const t = e.target;
  if (e.key === " " && t.matches && t.matches('.leaflet-control a[role="button"], .leaflet-control a[href="#"]')) {
    e.preventDefault();
    t.click();
  }
});
const street = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
  maxZoom: 18,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
}).addTo(map);
const satellite = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}", {
  maxZoom: 18,
  attribution: "Tiles &copy; Esri, Maxar, Earthstar Geographics",
});
L.control.layers({ Street: street, Satellite: satellite }, null, { position: "topright" }).addTo(map);

// A stack of map buttons. Each item: [label, title, onClick] and returns the <a> it made.
function addButtons(position, className, items) {
  const C = L.Control.extend({
    options: { position },
    onAdd() {
      const bar = L.DomUtil.create("div", "leaflet-bar " + className);
      for (const [label, title, fn, id] of items) {
        const a = L.DomUtil.create("a", "", bar);
        a.href = "#"; a.title = title;
        a.setAttribute("role", "button"); a.setAttribute("aria-label", title);
        if (id) a.id = id;
        if (label.nodeType) a.append(label); else a.textContent = label;
        L.DomEvent.on(a, "click", (e) => { L.DomEvent.stop(e); fn(a); });
      }
      L.DomEvent.disableClickPropagation(bar);
      return bar;
    },
  });
  new C().addTo(map);
}

// Rotation: two-finger twist on phones, Shift+drag on a computer (both built in), plus buttons.
// The compass needle turns as the map turns, so it always points to north; tap it to reset.
const needle = document.createElement("span");
needle.className = "compass-needle";
needle.textContent = "▲";
addButtons("topleft", "rotate-bar", [
  ["↺", "Rotate left", () => map.setBearing(((map.getBearing() - 45) % 360 + 360) % 360)],
  ["↻", "Rotate right", () => map.setBearing((map.getBearing() + 45) % 360)],
  [needle, "Compass: tap to point north up", () => map.setBearing(0), "compass-btn"],
]);
map.on("rotate", () => { needle.style.transform = `rotate(${map.getBearing()}deg)`; });   // north turns clockwise with the bearing

// Today's date (or a photo's date) where the visitor is, as YYYY-MM-DD. toISOString() alone gives
// the UTC date, which is already tomorrow on Utah evenings.
function localDate(d) { return new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10); }

// On a phone the map is above the panel. Buttons in the panel that move the map scroll up to it
// first, or they would seem to do nothing.
function revealMap() {
  if (!window.matchMedia("(max-width: 760px)").matches) return;
  const r = $("map-wrap").getBoundingClientRect();
  if (r.bottom < 80 || r.top > window.innerHeight - 80) $("map-wrap").scrollIntoView({ behavior: "smooth", block: "start" });
}

// Short message over the map (used for the touch tip and location errors).
let hintTimer = null;
function showHint(text, ms = 5000) {
  const el = $("map-hint");
  el.textContent = text;
  el.hidden = false;
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => (el.hidden = true), ms);
}
// The touch tip shows once per visit; on a first visit it waits until "How to read this map" is closed.
let pendingHint = null;
try {
  if (window.matchMedia("(pointer: coarse)").matches && !sessionStorage.getItem("phragMapHint")) {
    sessionStorage.setItem("phragMapHint", "1");
    pendingHint = "Drag to move · two fingers to zoom and twist to rotate";
  }
} catch (e) { /* storage blocked: skip the tip */ }
function showPendingHint() { if (pendingHint) { showHint(pendingHint, 7000); pendingHint = null; } }

// My location and full screen.
let youMarker = null, youAccuracy = null;
function locateMe() {
  if (!navigator.geolocation) { showHint("Your browser can't share location."); return; }
  navigator.geolocation.getCurrentPosition(
    (pos) => {
      const ll = [pos.coords.latitude, pos.coords.longitude];
      [youMarker, youAccuracy].forEach((l) => l && map.removeLayer(l));
      youAccuracy = L.circle(ll, { radius: pos.coords.accuracy, weight: 1, color: "#2a6fb0", fillOpacity: 0.12 }).addTo(map);
      youMarker = L.circleMarker(ll, { radius: 8, weight: 3, color: "#fff", fillColor: "#2a6fb0", fillOpacity: 1, className: "you-are-here" })
        .bindPopup("You are here").addTo(map);
      map.setView(ll, Math.max(map.getZoom(), 14));
    },
    () => showHint("Couldn't get your location. Check that location is allowed for this site.")
  );
}

const wrap = $("map-wrap");
function setFullscreen(on) {
  wrap.classList.toggle("full", on);
  document.body.style.overflow = on ? "hidden" : "";
  const btn = $("full-btn");
  btn.textContent = on ? "✕" : "⛶";
  btn.title = on ? "Exit full screen" : "Full screen map";
  btn.setAttribute("aria-label", btn.title);
  setTimeout(() => map.invalidateSize(), 50);
}
addButtons("topleft", "map-btn", [
  ["◎", "Show my location", locateMe],
  ["⛶", "Full screen map", () => setFullscreen(!wrap.classList.contains("full")), "full-btn"],
]);
document.addEventListener("keydown", (e) => { if (e.key === "Escape" && wrap.classList.contains("full")) setFullscreen(false); });

// ---------- Address search ----------
const searchForm = $("map-search"), searchInput = $("search-input"), results = $("search-results");
let searchPin = null, searching = false;

function resultRow(content, isNote) {
  const li = document.createElement("li");
  if (isNote) { const n = document.createElement("div"); n.className = "note"; n.textContent = content; li.append(n); }
  else li.append(content);
  return li;
}

function goTo(r) {
  results.hidden = true;
  if (searchPin) map.removeLayer(searchPin);
  searchPin = L.marker([r.lat, r.lng]).addTo(map).bindPopup(document.createTextNode(r.name)).openPopup(); // text, never HTML
  if (r.bounds) map.fitBounds(r.bounds, { maxZoom: 17, padding: [30, 30] });
  else map.setView([r.lat, r.lng], 15);
}

searchForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (searching) return;
  const q = searchInput.value.trim();
  if (q.length < 3) {
    results.hidden = false;
    results.textContent = "";
    results.append(resultRow("Type at least 3 letters of the address or place.", true));
    return;
  }
  searching = true;
  results.hidden = false;
  results.textContent = "";
  results.append(resultRow("Searching…", true));
  try {
    const found = await window.phragGeocode.search(q);
    results.textContent = "";
    if (!found.length) { results.append(resultRow("No matches in Utah. Try adding the city, like “123 Main St, Provo”.", true)); return; }
    if (found.length === 1) { goTo(found[0]); return; }
    for (const r of found) {
      const b = document.createElement("button");
      b.type = "button"; b.textContent = r.name;
      b.addEventListener("click", () => goTo(r));
      results.append(resultRow(b));
    }
  } catch (err) {
    console.error(err);
    results.textContent = "";
    results.append(resultRow("Search isn't working right now. Please try again in a moment.", true));
  } finally {
    searching = false;
  }
});
searchInput.addEventListener("keydown", (e) => { if (e.key === "Escape") results.hidden = true; });
searchInput.addEventListener("input", () => { if (!searchInput.value.trim()) results.hidden = true; });
map.on("click", () => { results.hidden = true; });

// Records older than this many years are faded and can be hidden: a patch seen long ago
// may have grown, moved, or been treated.
const OLD_YEARS = 5;
const cutoff = new Date(new Date().setFullYear(new Date().getFullYear() - OLD_YEARS)).toISOString().slice(0, 10);
const isOld = (date) => !!date && date < cutoff; // ISO strings compare correctly, even a bare "2009"

// Opened from a shared photo on Report Phragmites ("View on map"): map.html?lat=..&lng=..&zoom=..
const linked = new URLSearchParams(location.search);
if (linked.has("lat") && linked.has("lng")) {
  const lat = parseFloat(linked.get("lat")), lng = parseFloat(linked.get("lng"));   // parseFloat("") is NaN, Number("") is 0
  if (Number.isFinite(lat) && Number.isFinite(lng) && Math.abs(lat) <= 90 && Math.abs(lng) <= 180) map.setView([lat, lng], Math.min(18, Number(linked.get("zoom")) || 13));
}

// Neighbor photos from the Report Phragmites page, drawn as purple pins.
const photoLayer = L.layerGroup().addTo(map);

// Every marker is kept here so the filters can show/hide them without refetching.
const shown = L.layerGroup().addTo(map);
let markers = [];

// ---------- Counties ----------
// data/utah-counties.json: Utah's 29 county outlines from the US Census Bureau's 1:20,000,000
// cartographic boundaries (coordinates rounded to about 10 m). They are simplified, so a dot within
// about a kilometer of a county line can land in the neighbouring county.
let counties = null; // [{ name, box: [minLng, minLat, maxLng, maxLat], polys, feature }]
let countiesLoad = null;
function loadCounties() {
  if (!countiesLoad) countiesLoad = fetch("data/utah-counties.json")
    .then((res) => { if (!res.ok) throw new Error("counties: HTTP " + res.status); return res.json(); })
    .then((geo) => {
      counties = geo.features.map((f) => {
        const polys = f.geometry.type === "Polygon" ? [f.geometry.coordinates] : f.geometry.coordinates;
        const pts = polys.flat(2);
        const box = [Math.min(...pts.map((c) => c[0])), Math.min(...pts.map((c) => c[1])), Math.max(...pts.map((c) => c[0])), Math.max(...pts.map((c) => c[1]))];
        return { name: f.properties.name, box, polys, feature: f };
      });
    })
    .catch((err) => { console.error(err); countiesLoad = null; }); // the map still works without counties
  return countiesLoad;
}
// Ray casting: is [lng, lat] inside this ring?
function inRing(x, y, ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}
// "Salt Lake" for a spot in Salt Lake County, or "" if outside Utah's counties (or they didn't load).
function countyOf(lat, lng) {
  if (!counties) return "";
  for (const c of counties) {
    if (lng < c.box[0] || lng > c.box[2] || lat < c.box[1] || lat > c.box[3]) continue;
    // A polygon is an outer ring plus holes: inside the outer ring and in none of the holes.
    if (c.polys.some(([outer, ...holes]) => inRing(lng, lat, outer) && !holes.some((h) => inRing(lng, lat, h)))) return c.name;
  }
  return "";
}

// County, year and status choices (not remembered between visits, unlike the checkboxes, so the
// map never opens mysteriously half-empty). Picking years shows old records, and the status
// "Last check found none" shows those sites, even if the checkboxes above would hide them.
const moreFilters = () => ({
  county: $("filter-county").value, from: Number($("filter-from").value) || 0, to: Number($("filter-to").value) || 0, status: $("filter-status").value,
});
const STATUS_TEST = {
  verified: (x) => x.rec.status === "verified",
  waiting: (x) => x.rec.status === "unverified",
  treated: (x) => !!x.rec.treatments,
  gone: (x) => x.gone,
};
// Which kinds are switched on by the chips over the map. A chip can cover two kinds (data-also):
// "Not sure which kind" is both unidentified records and "not sure" community reports.
function kindsOn() {
  const on = {};
  document.querySelectorAll("[data-layer]").forEach((box) => {
    on[box.dataset.layer] = box.checked;
    if (box.dataset.also) on[box.dataset.also] = box.checked;
  });
  return on;
}
// The records that pass the current filters (used for drawing and for downloads). anyKind: ignore
// the chips, for counting what each chip would show.
function visibleMarkers(anyKind) {
  const on = kindsOn();
  const f = moreFilters();
  const showOld = $("show-old").checked || !!(f.from || f.to), showGone = $("show-gone").checked || f.status === "gone";
  return markers.filter((x) => (anyKind || on[x.cat]) && (showOld || !x.old) && (showGone || !x.gone)
    && (!f.county || x.rec.county === f.county)
    && (!f.from || (x.year && x.year >= f.from)) && (!f.to || (x.year && x.year <= f.to))
    && (!f.status || STATUS_TEST[f.status](x)));
}
function applyFilters() {
  shown.clearLayers();
  const vis = visibleMarkers();
  // Grey dots first, so red and blue ones are drawn on top of them where they overlap.
  for (const { m, cat } of vis) if (cat === "unspecified") m.addTo(shown);
  for (const { m, cat } of vis) if (cat !== "unspecified") m.addTo(shown);
  // Each chip shows how many records of its kind pass the other filters, and looks pressed when on.
  const counts = {};
  for (const x of visibleMarkers(true)) counts[x.cat] = (counts[x.cat] || 0) + 1;
  document.querySelectorAll("#kind-chips [data-layer]").forEach((box) => {
    const n = (counts[box.dataset.layer] || 0) + (box.dataset.also ? counts[box.dataset.also] || 0 : 0);
    box.closest(".kind-chip").querySelector(".chip-count").textContent = n.toLocaleString();
    box.closest(".kind-chip").classList.toggle("off", !box.checked);
  });
  const f = moreFilters(), active = !!(f.county || f.from || f.to || f.status);
  $("filter-count").textContent = !active ? ""
    : vis.length ? `Showing ${vis.length.toLocaleString()} of ${markers.length.toLocaleString()} records.`
    : "No records match these filters.";
  $("filter-clear").hidden = !active;
}

// Remember the checkboxes between visits (this browser only). A new name when the map was simplified
// (December 2026), so older records and gone sites start hidden for everyone once.
const FILTER_KEY = "phragMapFilters";
const filterBoxes = () => document.querySelectorAll("[data-layer], #show-old, #show-gone, #show-photos, #show-herds, #show-range");
function saveFilters() {
  try {
    const o = {};
    filterBoxes().forEach((b) => (o[b.dataset.layer || b.id] = b.checked));
    localStorage.setItem(FILTER_KEY, JSON.stringify(o));
  } catch (e) { /* storage blocked: filters just aren't remembered */ }
}
function restoreFilters() {
  try {
    const o = JSON.parse(localStorage.getItem(FILTER_KEY) || "{}");
    filterBoxes().forEach((b) => { const k = b.dataset.layer || b.id; if (typeof o[k] === "boolean") b.checked = o[k]; });
  } catch (e) { /* ignore */ }
}

function row(parent, label, value) {
  const p = document.createElement("p");
  const b = document.createElement("strong");
  b.textContent = label + ": ";
  p.append(b, document.createTextNode(value));
  parent.appendChild(p);
}

function gbifCategory(taxon) {
  if (/americanus/i.test(taxon)) return "native";
  // GBIF writes "subsp. australis", iNaturalist writes "Phragmites australis australis"
  if (/australis (subsp\. |ssp\. )?australis/i.test(taxon)) return "invasive";
  return "unspecified";
}

// ---------- Site history (checks and treatments) ----------
// Loaded once per load(): site id -> its entries, newest first. null when supabase/site-history.sql
// hasn't been run (or the list couldn't load), and then the dots show no history at all.
let siteEvents = null;
const CONDITIONS = { still_there: "Still there", bigger: "Bigger than before", smaller: "Smaller than before", gone: "Gone (none found)" };
const METHODS = { herbicide: "Herbicide", mowing: "Mowing or cutting", grazing: "Grazing", burning: "Burning", other: "Other" };
const OUTCOMES = { not_checked: "Not checked yet", worked: "It worked", partly: "Partly worked", did_not_work: "Didn't work" };
const byNewest = (a, b) => String(b.happened_on).localeCompare(String(a.happened_on)) || String(b.created_at).localeCompare(String(a.created_at));

function groupEvents(list) {
  const bySite = new Map();
  for (const e of list) { if (!bySite.has(e.site)) bySite.set(e.site, []); bySite.get(e.site).push(e); }
  for (const l of bySite.values()) l.sort(byNewest);
  return bySite;
}

// What the history says about a site: the latest check, the treatments, whether the last check found
// it gone, and whether a recent check (within OLD_YEARS) found it still there, so an old record
// that someone has re-checked is no longer drawn faded.
function siteState(site) {
  const list = (siteEvents && siteEvents.get(site)) || [];
  const lastCheck = list.find((e) => e.kind === "check") || null;
  return {
    list, lastCheck,
    treatments: list.filter((e) => e.kind === "treatment"),
    gone: !!lastCheck && lastCheck.condition === "gone",
    recent: !!lastCheck && lastCheck.condition !== "gone" && !isOld(lastCheck.happened_on),
  };
}
const treatmentText = (t) => `${METHODS[t.method] || t.method}${t.done_by ? " by " + t.done_by : ""}`;
// Extra download columns.
const historyFields = (st) => ({
  last_checked: st.lastCheck ? st.lastCheck.happened_on : "",
  last_condition: st.lastCheck ? st.lastCheck.condition : "",
  treatments: st.treatments.map((t) => `${t.happened_on} ${treatmentText(t)} (${(OUTCOMES[t.outcome] || t.outcome).toLowerCase()})`).join("; "),
});

// The dot for a public record. Hollow when the last check found none (only drawn when "Show places
// where it's gone" is on). Treatments are listed in the popup, not drawn.
function siteMarker(latlng, style, st) {
  return L.circleMarker(latlng, st.gone ? { ...style, fillOpacity: 0, color: style.fillColor, weight: 2.5 } : style);
}
// A community report: a pin in its kind's colour, with a ✓ once an expert has verified it, so reports
// can't be mistaken for the many small public-record dots.
function reportPin(latlng, cat, verified, st) {
  const icon = L.divIcon({
    className: "rp-pin-wrap",
    html: `<span class="rp-pin rp-${cat}${st.gone ? " rp-gone" : ""}"><span class="rp-check">${verified ? "✓" : ""}</span></span>`,
    iconSize: [28, 36], iconAnchor: [14, 34], popupAnchor: [0, -30],
  });
  const label = `Community report: ${LABELS[cat]}${verified ? ", verified by an expert" : ""}`;
  return L.marker(latlng, { icon, title: label, alt: label, riseOnHover: true });
}

// Every dot's popup reads top-down: a big title, one line of key facts, (grazing.js adds its cow card
// here,) the last check, then everything else folded under "More details", then the site history.
function popupShell(title, sub) {
  const el = document.createElement("div");
  el.className = "popup";
  const h = document.createElement("h4");
  h.textContent = title;
  const line = document.createElement("p");
  line.className = "popup-sub";
  line.textContent = sub;
  const more = document.createElement("details");
  more.className = "popup-more";
  const sum = document.createElement("summary");
  sum.textContent = "More details";
  more.append(sum);
  el.append(h, line, more);
  return { el, more };
}

// "Last check" and "Treated" lines above "More details", and the full history at the bottom, redrawn
// each time the popup opens so it shows the latest entries and the right buttons for whoever is signed in.
function addHistory(m, el, site, what) {
  if (!siteEvents) return;
  const st = siteState(site);
  const more = el.querySelector(".popup-more");
  const facts = document.createElement("div");
  if (st.lastCheck) row(facts, "Last check", `${CONDITIONS[st.lastCheck.condition]} (${fmtDay(st.lastCheck.happened_on)})`);
  const t = st.treatments[0];
  if (t) row(facts, "Treated", `${treatmentText(t)}, ${fmtDay(t.happened_on)}${st.treatments.length > 1 ? ` (and ${st.treatments.length - 1} more)` : ""}`);
  more.before(...facts.childNodes);
  const box = document.createElement("div");
  box.className = "site-history";
  el.appendChild(box);
  m.on("popupopen", () => fillHistory(box, site, what));
}

const canChange = (e) => !!(e.is_mine || (me && (me.isExpert || me.isEditor)));
function fillHistory(box, site, what) {
  const { list } = siteState(site);
  const mk = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text) n.textContent = text; return n; };
  box.replaceChildren(mk("h5", "", "Site history"));
  if (!list.length) box.append(mk("p", "small", "No checks or treatments logged yet."));
  const ul = mk("ul", "history-list");
  for (const e of list) {
    const li = mk("li");
    li.append(mk("strong", "", fmtDay(e.happened_on)), " · ",
      e.kind === "check" ? `Checked: ${CONDITIONS[e.condition] || e.condition}` : `Treated: ${treatmentText(e)}`);
    if (e.by_expert) li.append(" ", mk("span", "history-expert", "✓ Expert"));
    if (e.kind === "treatment") {
      const follow = mk("div", "history-follow");
      if (canChange(e)) {
        const label = mk("label", "", "Did it work? ");
        const sel = document.createElement("select");
        for (const [v, t] of Object.entries(OUTCOMES)) sel.append(new Option(t, v, false, v === e.outcome));
        sel.addEventListener("change", async () => {
          sel.disabled = true;
          try { await eventStore.setOutcome(e.id, sel.value); e.outcome = sel.value; }
          catch (err) { console.error(err); sel.value = e.outcome; showHint("Couldn't save the follow-up. Try again."); }
          finally { sel.disabled = false; }
        });
        label.append(sel);
        follow.append(label);
      } else follow.textContent = `Did it work? ${OUTCOMES[e.outcome] || e.outcome}`;
      li.append(follow);
    }
    if (e.notes) li.append(mk("div", "history-note", e.notes));
    if (canChange(e)) {
      const del = mk("button", "link-btn history-delete", "Delete");
      del.type = "button";
      del.addEventListener("click", async () => {
        if (!confirm("Delete this entry from the site's history?")) return;
        try { await eventStore.remove(e.id); map.closePopup(); load(); }
        catch (err) { console.error(err); showHint("Couldn't delete it. Try again."); }
      });
      li.append(" ", del);
    }
    ul.append(li);
  }
  if (list.length) box.append(ul);
  const actions = mk("p", "history-actions");
  for (const [kind, text] of [["check", "Add a check"], ["treatment", "Log a treatment"]]) {
    const b = mk("button", "link-btn", text);
    b.type = "button";
    b.addEventListener("click", () => openSiteForm(site, what, kind));
    actions.append(b, kind === "check" ? " · " : "");
  }
  box.append(actions);
}

function addPublicRecord(r, source) {
  const cat = gbifCategory(r.taxon);
  const site = String(r.id || "");
  const st = siteState(site);
  const old = isOld(r.date) && !st.recent;
  // Grey "kind not known" dots are most of the data, so they are drawn smaller and lighter than the
  // red and blue ones, which are what people look for.
  const known = cat !== "unspecified";
  const m = siteMarker([r.lat, r.lng], {
    radius: known ? 7 : 5, color: "#fff", weight: known ? 1.5 : 1, fillColor: COLORS[cat], fillOpacity: old ? 0.3 : known ? 0.95 : 0.7,
  }, st);
  const county = countyOf(r.lat, r.lng);
  const { el, more } = popupShell(LABELS[cat], [r.date ? "Seen " + fmtDay(r.date) : "", county && county + " County", source].filter(Boolean).join(" · "));
  if (old) {
    const w = document.createElement("p");
    w.className = "old-warning";
    w.textContent = "Older record: the patch may have changed or been treated since.";
    more.before(w);
  }
  row(more, "Recorded as", r.taxon);
  if (r.date) row(more, "Date", r.date);
  if (county) row(more, "County", county + " County");
  if (r.dataset) row(more, "Dataset", r.dataset);
  const a = document.createElement("a");
  a.href = r.url; a.target = "_blank"; a.rel = "noopener"; a.textContent = `View on ${source}`;
  const links = document.createElement("p");
  links.append(a, document.createTextNode(" · "), googleLink(r.lat, r.lng));
  more.append(links);
  if (/^(inat|gbif)-\d+$/.test(site)) addHistory(m, el, site, `${LABELS[cat]}: ${source} record from ${r.date || "an unknown date"}`);
  if (window.phragGrazing) phragGrazing.attach(m, el, { lat: r.lat, lng: r.lng, cat, site, kind: "record" });
  m.bindPopup(el);
  markers.push({ m, cat, old, gone: st.gone, site, year: yearOf(r.date), rec: {
    source, category: cat, taxon: r.taxon || "", date: r.date || "", lat: r.lat, lng: r.lng, status: "",
    dataset: r.dataset || "", license: r.license || "", url: r.url || "", credit: source === "GBIF" ? "GBIF.org" : "iNaturalist",
    acres: "", ...historyFields(st), county,
  } });
}

// 2019 from "2019-06-01" or "2019"; null when there's no usable date.
function yearOf(date) { const y = Number(String(date || "").slice(0, 4)); return y > 1000 ? y : null; }

function googleLink(lat, lng) {
  const a = document.createElement("a");
  a.href = `https://www.google.com/maps/search/?api=1&query=${lat},${lng}`;
  a.target = "_blank"; a.rel = "noopener"; a.textContent = "Open in Google Maps";
  return a;
}

// "2.5 acres", "1 acre", "0.25 acres"
const acresText = (n) => { const v = Number(n); return `${v.toLocaleString(undefined, { maximumFractionDigits: 2 })} acre${v === 1 ? "" : "s"}`; };

function addReport(r) {
  const cat = r.id_guess === "invasive" ? "invasive" : r.id_guess === "native" ? "native" : "unsure";
  const verified = r.status === "verified";
  const site = "report-" + r.id;
  const st = siteState(site);
  const m = reportPin([r.lat, r.lng], cat, verified, st);
  const county = countyOf(r.lat, r.lng);
  const { el, more } = popupShell(cat === "unsure" ? "Phragmites (not sure which kind)" : LABELS[cat],
    [verified ? "✓ Verified by an expert" : "Community report, waiting for an expert", "Seen " + fmtDay(r.observed_on), county && county + " County"].filter(Boolean).join(" · "));
  row(more, "Date", r.observed_on);
  if (county) row(more, "County", county + " County");
  row(more, "Size", (SIZES[r.patch_size] || r.patch_size) + (r.area_acres ? ` · about ${acresText(r.area_acres)}` : ""));
  if (r.plant_stage) row(more, "Looked like", STAGES[r.plant_stage] || r.plant_stage);
  if (r.notes) row(more, "Notes", r.notes);
  if (r.expert_note) row(more, "Expert note", r.expert_note);
  const links = document.createElement("p");
  links.append(googleLink(r.lat, r.lng));
  more.append(links);
  addHistory(m, el, site, `Community report (${LABELS[cat]}), seen ${fmtDay(r.observed_on)}`);
  if (window.phragGrazing) phragGrazing.attach(m, el, { lat: r.lat, lng: r.lng, cat, site, size: r.patch_size, acres: r.area_acres, kind: "report" });
  m.bindPopup(el);
  markers.push({ m, cat, old: false, gone: st.gone, site, year: yearOf(r.observed_on), rec: {
    source: "Community report", category: cat, taxon: "", date: r.observed_on, lat: r.lat, lng: r.lng, status: r.status,
    dataset: "Phragmites Project community reports (Utah; locations rounded to about 1 km)", license: "", url: "", credit: "Phragmites Project",
    acres: r.area_acres ?? "", ...historyFields(st), county,
  } });
}

const PHOTO_PATH = /^[0-9a-f-]{36}\/[A-Za-z0-9._-]{1,80}$/;

async function listPhotoPosts() {
  if (demo) {
    return JSON.parse(localStorage.getItem("phragPosts") || "[]")
      .filter((p) => p.status === "visible" && p.approved !== false) // waiting photos stay off the map
      .map((p) => ({
        ...p, imageUrl: p.image_url,
        lat: p.precise ? p.lat : Math.round(p.lat * 100) / 100,
        lng: p.precise ? p.lng : Math.round(p.lng * 100) / 100,
      }));
  }
  const COLS = "id,lat,lng,author_name,caption,image_path,author_is_expert,taken_on";
  let { data, error } = await sb.from("public_posts").select(COLS + ",photo_cleared");
  if (error && /photo_cleared/.test(error.message || "")) ({ data, error } = await sb.from("public_posts").select(COLS)); // auto-moderation.sql not run yet
  if (error) throw error;
  const ok = data.filter((p) => PHOTO_PATH.test(p.image_path));
  const urls = await photoUrls("community-photos", ok.map((p) => p.image_path));
  return ok.map((p) => ({ ...p, imageUrl: urls[p.image_path] }));
}

async function addPhotoPins() {
  const photos = await listPhotoPosts();
  photoLayer.clearLayers(); // cleared only after the fetch, so two overlapping loads can't both add pins
  for (const p of photos) {
    const m = L.circleMarker([p.lat, p.lng], { radius: 8, color: "#fff", weight: 2, fillColor: "#6b3fa0", fillOpacity: 0.95 });
    const el = document.createElement("div");
    el.className = "popup";
    const img = document.createElement("img");
    img.src = p.imageUrl; img.alt = p.caption || "Neighbor photo of Phragmites"; img.style.maxWidth = "200px"; img.style.borderRadius = "6px";
    const h = document.createElement("h4");
    h.textContent = "Neighbor photo";
    el.append(h, img);
    // The photo check (photo-check.js): blurred while checked, and if it may be inappropriate.
    if (window.phragPhotoCheck) window.phragPhotoCheck.guard(img, { key: p.image_path || p.id, cleared: p.photo_cleared || p.author_is_expert, canShow: isMember() });
    if (p.caption) row(el, "Caption", p.caption);
    row(el, "Posted by", p.author_name + (p.author_is_expert ? " (expert)" : ""));
    const a = document.createElement("a");
    a.href = "community.html#post-" + p.id; a.textContent = "See photo and comments";
    el.append(a);
    m.bindPopup(el);
    m.addTo(photoLayer);
  }
  return photos.length;
}

const SOURCES = [
  { file: "data/inat-utah.json", name: "iNaturalist" },
  { file: "data/gbif-utah.json", name: "GBIF" },
];

// The two record files only change weekly, so fetch each once per visit, not after every report.
const recordCache = {};
function loadRecords(s) {
  if (!recordCache[s.file]) {
    recordCache[s.file] = fetch(s.file)
      .then((res) => { if (!res.ok) throw new Error(`${s.file}: HTTP ${res.status}`); return res.json(); })
      .catch((err) => { delete recordCache[s.file]; throw err; }); // a failed load can be retried
  }
  return recordCache[s.file];
}

let loadRun = 0; // newest load() call; an older one still running must stop, or its records get added twice
async function load() {
  const run = ++loadRun;
  const stale = () => run !== loadRun;
  markers = [];
  const loaded = [], failed = [];
  let publicCount = 0, reportCount = 0, reportsFailed = false, eventCount = 0;
  await loadCounties();
  if (stale()) return;
  try {
    const events = await eventStore.list();
    if (stale()) return;
    siteEvents = events ? groupEvents(events) : null;
    eventCount = events ? events.length : 0;
  } catch (e) { console.error(e); siteEvents = null; }
  for (const s of SOURCES) {
    try {
      const data = await loadRecords(s);
      if (stale()) return;
      data.records.forEach((r) => addPublicRecord(r, s.name));
      publicCount += data.records.length;
      loaded.push({ name: s.name, fetched: data.fetched });
    } catch (e) {
      console.error(e);
      failed.push(s.name);
    }
  }
  try {
    const reports = await store.listPublic();
    if (stale()) return;
    reports.forEach(addReport);
    reportCount = reports.length;
  } catch (e) {
    console.error(e);
    reportsFailed = true;
  }
  let photoCount = 0;
  try { photoCount = await addPhotoPins(); } catch (e) { console.error(e); }
  if (stale()) return;
  fillFilterChoices();
  applyFilters();
  const herdCount = await refreshHerds(); // after the records load, so each herd can count the Phragmites near it
  if (stale()) return;
  statsParts = { publicCount, loaded, failed, reportsFailed, reportCount, photoCount, eventCount };
  renderStats(herdCount);
}

// The line of counts above the map. Kept so adding or removing a herd can update it without a reload.
let statsParts = null;
function renderStats(herdCount) {
  if (!statsParts) return;
  const { publicCount, loaded, failed, reportsFailed, reportCount, photoCount, eventCount } = statsParts;
  const oldCount = markers.filter((x) => x.old).length;
  const plural = (n, word) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
  // "Dec 7, 2026" from the data files' "2026-12-07" (read as a local day, not UTC midnight).
  const day = fmtDay;
  const parts = [];
  if (loaded.length) {
    const newest = loaded.map((x) => x.fetched).sort().pop();
    parts.push(`${plural(publicCount, "public record")} from ${loaded.map((x) => x.name).join(" and ")} (updated ${day(newest)})`);
  }
  if (!reportsFailed) parts.push(reportCount ? plural(reportCount, "community report") : "no community reports yet");
  if (eventCount) parts.push(eventCount === 1 ? "1 site check or treatment" : `${eventCount.toLocaleString()} site checks and treatments`);
  if (photoCount) parts.push(plural(photoCount, "neighbor photo"));
  if (herdCount) parts.push(plural(herdCount, "cow herd"));
  let text = parts.length ? parts.join(" · ") + "." : "";
  if (oldCount) text += $("show-old").checked
    ? ` ${oldCount.toLocaleString()} ${oldCount === 1 ? "record is" : "records are"} older than ${OLD_YEARS} years (drawn faded).`
    : ` ${oldCount.toLocaleString()} older ${oldCount === 1 ? "record is" : "records are"} hidden (turn them on under Filters).`;
  const missing = [...failed.map((n) => `${n} records`), ...(reportsFailed ? ["community reports"] : [])];
  if (missing.length) text += ` ${missing.join(" and ")} couldn't be loaded. Reload the page to try again.`;
  $("stats").textContent = text.trim();
}

// With every kind switched off the map looks broken, so say why under the chips (also after a
// reload, since the choice is remembered).
function checkNothingShown() {
  const none = ![...document.querySelectorAll("[data-layer]")].some((b) => b.checked);
  $("filters-empty").hidden = !none;
}
// County, years and status. Choosing a county outlines it and zooms to it.
const countyLine = L.layerGroup().addTo(map);
function fillFilterChoices() {
  const sel = $("filter-county");
  if (counties && sel.options.length === 1) for (const c of counties) sel.append(new Option(c.name + " County", c.name));
  const years = markers.map((x) => x.year).filter(Boolean);
  if (!years.length) return;
  const lo = Math.min(...years), hi = Math.max(new Date().getFullYear(), ...years);
  for (const id of ["filter-from", "filter-to"]) {
    const box = $(id), keep = box.value;
    box.replaceChildren(new Option("Any year", ""));
    for (let y = hi; y >= lo; y--) box.append(new Option(String(y), String(y)));
    box.value = keep;
  }
}
function showCounty() {
  countyLine.clearLayers();
  const name = $("filter-county").value;
  const c = name && counties && counties.find((x) => x.name === name);
  if (!c) return;
  const outline = L.geoJSON(c.feature, { style: { color: "#1f3d2b", weight: 2, dashArray: "6 4", fill: false }, interactive: false }).addTo(countyLine);
  map.fitBounds(outline.getBounds(), { padding: [20, 20] });
}
for (const id of ["filter-county", "filter-from", "filter-to", "filter-status"]) {
  $(id).addEventListener("change", () => {
    const from = $("filter-from"), to = $("filter-to");
    if (from.value && to.value && Number(from.value) > Number(to.value)) [from.value, to.value] = [to.value, from.value]; // a backwards range is swapped
    if (id === "filter-county") showCounty();
    applyFilters();
  });
}
$("filter-clear").addEventListener("click", () => {
  for (const id of ["filter-county", "filter-from", "filter-to", "filter-status"]) $(id).value = "";
  countyLine.clearLayers();
  applyFilters();
});

document.querySelectorAll("[data-layer], #show-old, #show-gone").forEach((box) => box.addEventListener("change", () => { applyFilters(); saveFilters(); checkNothingShown(); renderStats(herdList.length); }));
$("show-photos").addEventListener("change", (e) => { (e.target.checked ? photoLayer.addTo(map) : map.removeLayer(photoLayer)); saveFilters(); });

// ---------- Cow herds ----------
// Herds are drawn as cow markers with a dashed ring showing roughly how far they can graze.
// Each herd is tied to Phragmites by counting the invasive records inside that ring.
const RANGE_KM = 2;
const ACTIVITY = { grazing: "Grazing", moving: "Being moved", resting: "Resting" };
const herdLayer = L.layerGroup().addTo(map);
const rangeLayer = L.layerGroup().addTo(map);
let canManageHerds = false;
let herdList = []; // the herds last drawn; grazing.js finds the nearest one for its cow card

function distanceKm(aLat, aLng, bLat, bLng) {
  const t = Math.PI / 180, dLat = (bLat - aLat) * t, dLng = (bLng - aLng) * t;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(aLat * t) * Math.cos(bLat * t) * Math.sin(dLng / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}

// How much invasive Phragmites a herd can reach: records inside the range, and the closest one.
function herdReach(h) {
  let inRange = 0, nearest = Infinity;
  for (const { cat, rec } of markers) {
    if (cat !== "invasive") continue;
    const d = distanceKm(h.lat, h.lng, rec.lat, rec.lng);
    if (d <= RANGE_KM) inRange++;
    if (d < nearest) nearest = d;
  }
  return { inRange, nearest };
}
const reachText = (r) => r.inRange
  ? `${r.inRange.toLocaleString()} invasive Phragmites record${r.inRange === 1 ? "" : "s"} within ${RANGE_KM} km`
  : r.nearest === Infinity ? "No invasive Phragmites records on the map yet"
  : `No invasive Phragmites within ${RANGE_KM} km (nearest is ${r.nearest.toFixed(1)} km away)`;

function applyHerdVisibility() {
  const on = $("show-herds").checked;
  on ? herdLayer.addTo(map) : map.removeLayer(herdLayer);
  on && $("show-range").checked ? rangeLayer.addTo(map) : map.removeLayer(rangeLayer);
}

async function refreshHerds() {
  const list = $("herd-list");
  let herds = [];
  try { herds = await herdStore.list(); }
  catch (e) {
    console.error(e);
    list.textContent = "Couldn't load the herds.";
    return 0;
  }
  // Clear only now (after the fetch), so two refreshes running at once can't draw the herds twice.
  herdList = herds;
  herdLayer.clearLayers();
  rangeLayer.clearLayers();
  list.textContent = herds.length ? "" : "No herds have been added yet.";
  for (const h of herds) {
    const reach = herdReach(h);
    const icon = L.divIcon({ className: "herd-icon", html: "🐄", iconSize: [30, 30], iconAnchor: [15, 15] });
    const m = L.marker([h.lat, h.lng], { icon, title: h.name, keyboard: true });
    const el = document.createElement("div");
    el.className = "popup";
    const title = document.createElement("h4");
    title.textContent = "Cow herd: " + h.name;
    el.appendChild(title);
    if (h.head_count) row(el, "Cows", String(h.head_count));
    row(el, "Activity", ACTIVITY[h.activity] || h.activity);
    row(el, "Seen", h.seen_on);
    if (h.note) row(el, "Notes", h.note);
    const link = document.createElement("p");
    link.className = "reach";
    link.textContent = reachText(reach);
    el.append(link, googleLink(h.lat, h.lng));
    if (canManageHerds) el.append(document.createTextNode(" · "), removeHerdButton(h));
    m.bindPopup(el);
    m.addTo(herdLayer);
    L.circle([h.lat, h.lng], { radius: RANGE_KM * 1000, color: "#7a4a21", weight: 1.5, dashArray: "6 5", fillColor: "#7a4a21", fillOpacity: 0.08, interactive: false }).addTo(rangeLayer);

    const item = document.createElement("div");
    item.className = "herd-item";
    const name = document.createElement("strong");
    name.textContent = h.name + (h.head_count ? ` (${h.head_count} cows)` : "");
    const detail = document.createElement("p");
    detail.textContent = `${ACTIVITY[h.activity] || h.activity}, seen ${h.seen_on}`;
    const reachP = document.createElement("p");
    reachP.className = "reach";
    reachP.textContent = reachText(reach);
    const show = document.createElement("button");
    show.type = "button"; show.className = "link-btn"; show.textContent = "Show on map";
    show.addEventListener("click", () => { revealMap(); map.setView([h.lat, h.lng], 13); m.openPopup(); });
    item.append(name, detail, reachP, show);
    list.appendChild(item);
  }
  applyHerdVisibility();
  return herds.length;
}

function removeHerdButton(h) {
  const b = document.createElement("button");
  b.type = "button"; b.className = "link-btn"; b.textContent = "Remove herd";
  b.addEventListener("click", async () => {
    if (!confirm(`Remove the herd "${h.name}" from the map?`)) return;
    b.disabled = true;
    try { await herdStore.remove(h.id); renderStats(await refreshHerds()); }
    catch (err) { console.error(err); b.disabled = false; showHint("Couldn't remove the herd. Check you're still signed in."); }
  });
  return b;
}

$("show-herds").addEventListener("change", () => { applyHerdVisibility(); saveFilters(); });
$("show-range").addEventListener("change", () => { applyHerdVisibility(); saveFilters(); });

// Add-a-herd form (editors and experts only; the section stays hidden for everyone else).
const herdForm = $("herd-form");
let herdPin = null;
const inUtah = ({ lat, lng }) => window.phragUtah.contains(lat, lng);

function setHerdPin(latlng) {
  if (!inUtah(latlng)) { $("herd-pick-info").textContent = "That spot is outside Utah. Pick a location inside Utah."; return; }
  if (herdPin) herdPin.setLatLng(latlng);
  else {
    herdPin = L.marker(latlng, { draggable: true, icon: new L.Icon.Default({ className: "herd-pin" }) }).addTo(map);
    herdPin.on("dragend", () => setHerdPin(herdPin.getLatLng()));
  }
  $("herd-pick-info").textContent = `Herd at ${latlng.lat.toFixed(4)}, ${latlng.lng.toFixed(4)}. Drag the pin to adjust.`;
}
const onHerdMapClick = (e) => setHerdPin(e.latlng);
function closeHerdForm() {
  setPicking(false);
  herdForm.hidden = true;
  $("herd-btn").hidden = false;
  if (herdPin) { map.removeLayer(herdPin); herdPin = null; }
  map.off("click", onHerdMapClick);
}
$("herd-btn").addEventListener("click", () => {
  closeSiteForm(); // only one form open at a time
  closeForm(); // only one pin form open at a time
  herdForm.hidden = false;
  $("herd-btn").hidden = true;
  $("herd-msg").textContent = "";
  $("herd-pick-info").textContent = "Click the map to place the herd.";
  herdForm.seen_on.value = localDate(new Date());
  herdForm.seen_on.max = herdForm.seen_on.value;
  herdForm.seen_on.min = OLDEST_DATE;
  map.closePopup();
  setPicking(true);
  map.on("click", onHerdMapClick);
});
$("herd-cancel").addEventListener("click", closeHerdForm);
$("herd-center-btn").addEventListener("click", () => setHerdPin(map.getCenter()));
herdForm.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeHerdForm(); $("herd-btn").focus(); } });

herdForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!herdPin) { $("herd-msg").textContent = "Place the herd on the map first."; return; }
  const { lat, lng } = herdPin.getLatLng();
  const count = herdForm.head_count.value.trim();
  const herd = {
    name: herdForm.name.value.trim(),
    lat, lng,
    head_count: count ? Math.max(1, Math.min(10000, parseInt(count, 10) || 1)) : null,
    activity: herdForm.activity.value,
    seen_on: herdForm.seen_on.value,
    note: herdForm.note.value.trim() || null,
  };
  if (!herd.name) { $("herd-msg").textContent = "Give the herd a name."; return; }
  try {
    await herdStore.add(herd);
    herdForm.reset();
    closeHerdForm();
    renderStats(await refreshHerds());
    map.setView([lat, lng], Math.max(map.getZoom(), 11));
  } catch (err) {
    console.error(err);
    $("herd-msg").textContent = "Couldn't save the herd. Check you're signed in as an editor or expert, then try again.";
  }
});

// ---------- How to read this map ----------
// The kinds are always on the chips at the top of the map; this box explains the rest in three
// lines. It opens by itself on the first visit (this browser), then from the ? button.
const helpBox = $("map-help");
L.DomEvent.disableClickPropagation(helpBox);
L.DomEvent.disableScrollPropagation(helpBox);
L.DomEvent.disableClickPropagation($("kind-chips"));
function setHelp(open, focus) {
  helpBox.hidden = !open;
  $("help-btn").setAttribute("aria-expanded", String(open));
  if (open) { clearTimeout(hintTimer); $("map-hint").hidden = true; } else showPendingHint();
  if (focus) (open ? $("map-help-ok") : $("help-btn")).focus();
  try { localStorage.setItem("phragMapHelpSeen", "1"); } catch (e) { /* storage blocked: it may show again */ }
}
addButtons("bottomright", "help-bar", [["?", "How to read this map", () => setHelp(helpBox.hidden, true), "help-btn"]]);
$("map-help-ok").addEventListener("click", () => setHelp(false, true));
helpBox.addEventListener("keydown", (e) => { if (e.key === "Escape") setHelp(false, true); });
try { if (!localStorage.getItem("phragMapHelpSeen")) setHelp(true, false); } catch (e) { /* storage blocked: skip */ }
if (helpBox.hidden) showPendingHint();

// ---------- Share and download ----------
$("copy-link").addEventListener("click", async () => {
  const c = map.getCenter();
  const url = `${location.origin}${location.pathname}?lat=${c.lat.toFixed(5)}&lng=${c.lng.toFixed(5)}&zoom=${map.getZoom()}`;
  try {
    await navigator.clipboard.writeText(url);
    showHint("Link copied. It opens the map at this spot.");
  } catch (e) {
    prompt("Copy this link:", url); // clipboard blocked (for example on plain http)
  }
});

function download(filename, type, text) {
  const a = document.createElement("a");
  a.href = URL.createObjectURL(text instanceof Blob ? text : new Blob([text], { type }));
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
// Spreadsheet programs run text starting with = + - @ as a formula, so defuse those.
// Real numbers (every longitude in Utah is negative) are left alone, as in review-csv.js.
const csvCell = (v) => {
  let s = String(v ?? "");
  if (/^[=+\-@\t\r]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)) s = "'" + s;
  return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
};
const FIELDS = ["source", "category", "taxon", "date", "lat", "lng", "status", "dataset", "license", "url", "credit",
  "acres", "last_checked", "last_condition", "treatments", "county"];
const stamp = () => localDate(new Date());

const CREDITS = "Records from iNaturalist and GBIF.org (licensed per record, see each license field) and community reports from the Phragmites Project (Utah). Community report locations are rounded to about 1 km.";
$("dl-csv").addEventListener("click", () => {
  const rows = visibleMarkers().map((x) => x.rec);
  const csv = [FIELDS.join(","), ...rows.map((r) => FIELDS.map((f) => csvCell(r[f])).join(","))].join("\r\n");
  download(`utah-phragmites-${stamp()}.csv`, "text/csv;charset=utf-8", csv);
  showHint(`Downloaded ${rows.length.toLocaleString()} records.`);
});
$("dl-geojson").addEventListener("click", () => {
  const rows = visibleMarkers().map((x) => x.rec);
  const geo = {
    type: "FeatureCollection",
    credits: CREDITS,
    features: rows.map(({ lat, lng, ...props }) => ({ type: "Feature", geometry: { type: "Point", coordinates: [lng, lat] }, properties: props })),
  };
  download(`utah-phragmites-${stamp()}.geojson`, "application/geo+json", JSON.stringify(geo));
  showHint(`Downloaded ${rows.length.toLocaleString()} records.`);
});

$("dl-kml").addEventListener("click", () => {
  const rows = visibleMarkers().map((x) => x.rec);
  download(`utah-phragmites-${stamp()}.kml`, "application/vnd.google-earth.kml+xml", window.phragExport.kml(rows, CREDITS));
  showHint(`Downloaded ${rows.length.toLocaleString()} records.`);
});
$("dl-shp").addEventListener("click", () => {
  const rows = visibleMarkers().map((x) => x.rec);
  download(`utah-phragmites-shapefile-${stamp()}.zip`, "application/zip", window.phragExport.shapefile(rows));
  showHint(`Downloaded ${rows.length.toLocaleString()} records. Unzip the file, then open the .shp in your GIS program.`);
});

if (demo) {
  const b = $("mode-banner");
  b.hidden = false;
  b.textContent = "Demo mode: reports are saved only in this browser. The team still needs to connect the database (see README).";
}

restoreFilters();
checkNothingShown();
if (!$("show-photos").checked) map.removeLayer(photoLayer);

// ---------- Report form ----------
let pin = null;
const form = $("report-form");

function setPin(latlng) {
  const { lat, lng } = latlng;
  if (!inUtah(latlng)) {
    $("pick-info").textContent = "That spot is outside Utah. Pick a location inside Utah.";
    return false;
  }
  if (pin) pin.setLatLng(latlng);
  else {
    pin = L.marker(latlng, { draggable: true, icon: new L.Icon.Default({ className: "report-pin" }), title: "Your sighting" }).addTo(map);
    // The offset puts the label's arrow just above the pin, centered: Leaflet's default icon
    // anchors tooltips 16px right of its tip and 28px up. Checked in tests/qa-leftovers.check.js.
    pin.bindTooltip("Your sighting", { permanent: true, direction: "top", offset: [-15, -15], className: "report-pin-label" });
    pin.on("dragend", () => setPin(pin.getLatLng()));
    if (phoneLayout()) showHint("Pin placed. Scroll down to fill in the details.", 5000);
  }
  $("pick-info").textContent = `Your orange “Your sighting” pin is placed (${lat.toFixed(4)}, ${lng.toFixed(4)}). Drag it, or click somewhere else on the map, to move it.`;
  showAlreadyNearby(latlng);
  return true;
}

// Before sending, say if this patch may already be on the map, so people can add a check to that
// record instead (or report anyway: a new report shows the patch is still there). Community
// reports are shown rounded to about 1 km, so they count within 1 km and are marked approximate.
const NEAR_M = 150;
function showAlreadyNearby(latlng) {
  const box = $("pin-nearby");
  if (!box) return;
  const near = markers.map((x) => {
    const ll = x.m.getLatLng();
    return { x, d: distanceKm(latlng.lat, latlng.lng, ll.lat, ll.lng) * 1000 };
  }).filter((r) => r.d <= (r.x.rec.source === "Community report" ? 1000 : NEAR_M)).sort((a, b) => a.d - b.d);
  box.textContent = "";
  box.hidden = !near.length;
  if (!near.length) return;
  const c = near[0], community = c.x.rec.source === "Community report";
  const what = [c.x.rec.source, c.x.rec.date && String(c.x.rec.date).slice(0, 4), LABELS[c.x.cat]].filter(Boolean).join(", ");
  box.append(`Already on the map near here: ${near.length === 1 ? "1 record" : near.length + " records"}. The closest is ` +
    (community ? `a community report within about 1 km (${what}). ` : `${Math.round(c.d)} m away (${what}). `) +
    "If it's the same patch, you can add a check to that record instead, or still send this report: it shows the patch is still there. ");
  const b = document.createElement("button");
  b.type = "button"; b.className = "link-btn"; b.textContent = "Show it";
  b.addEventListener("click", () => {
    map.setView(c.x.m.getLatLng(), Math.max(map.getZoom(), 16));
    if (!shown.hasLayer(c.x.m)) c.x.m.addTo(shown); // an older or gone record is hidden by default; show this one
    c.x.m.openPopup();
  });
  box.append(b);
}

// While a pin form is open, clicks go to the map, not to the record dots under them: on the
// Wasatch Front the dots are so dense that most clicks used to open a popup instead.
const setPicking = (on) => map.getContainer().classList.toggle("picking", on);

function closeForm() {
  setPicking(false);
  form.hidden = true;
  $("pick-btn").hidden = false;
  if (pin) { map.removeLayer(pin); pin = null; }
  map.off("click", onMapClick);
}
function onMapClick(e) { setPin(e.latlng); }
const phoneLayout = () => window.matchMedia("(max-width: 760px)").matches; // map above the panel

$("pick-btn").addEventListener("click", () => {
  closeSiteForm(); // only one form open at a time
  closeHerdForm(); // only one pin form open at a time
  form.hidden = false;
  $("pick-btn").hidden = true;
  $("form-msg").textContent = "";
  $("pick-info").textContent = phoneLayout() ? "Tap the map above to place your pin." : "Click the map to place your pin.";
  $("report-done").hidden = true;
  if (phoneLayout()) $("map-wrap").scrollIntoView({ behavior: "smooth", block: "start" });
  form.observed_on.value = localDate(new Date());
  form.observed_on.max = form.observed_on.value;
  form.observed_on.min = OLDEST_DATE;
  map.closePopup();
  setPicking(true);
  map.on("click", onMapClick);
});
$("cancel-btn").addEventListener("click", () => { clearPhoto(); closeForm(); });

// "Not sure which kind?" checklist (id-helper.js). Its answer fills in the guess, and a short line of
// the answers is added to the notes when the report is sent, so the expert sees what was observed.
let checklistSummary = "";
const idHelper = window.phragIdHelper && window.phragIdHelper.mount($("id-help-box"), {
  onUse(guess, summary) {
    form.id_guess.value = guess;
    checklistSummary = summary;
    $("id-help").open = false;
    form.id_guess.focus();
  },
});

// Photo: show it, and use the location saved in it (if any) for the pin.
function clearPhoto() { form.photo.value = ""; $("report-preview").hidden = true; $("report-preview").removeAttribute("src"); }
form.photo.addEventListener("change", async () => {
  if (window.phragPhotoCheck && !isMember()) window.phragPhotoCheck.warm(); // ready by the time they send
  const file = form.photo.files[0];
  if (!file) { clearPhoto(); return; }
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || !file.size) {
    clearPhoto();
    $("form-msg").textContent = file.size ? "Please choose a JPG, PNG or WebP photo." : "That photo file is empty. Please choose another.";
    return;
  }
  $("form-msg").textContent = "";
  $("report-preview").src = URL.createObjectURL(file);
  $("report-preview").hidden = false;
  if (typeof exifr === "undefined" || file.type !== "image/jpeg") return; // the "lite" exifr build reads JPEG only
  try {
    const gps = await exifr.gps(file);
    if (gps && Number.isFinite(gps.latitude) && Number.isFinite(gps.longitude)) {
      const ll = L.latLng(gps.latitude, gps.longitude);
      setPin(ll);
      if (pin && pin.getLatLng().equals(ll)) { map.setView(ll, 15); $("pick-info").textContent = "Pin placed from the location saved in your photo. Drag it to adjust."; }
    }
  } catch (e) { console.error(e); }
});

// Re-draws the photo as a JPEG: shrinks big phone photos and drops hidden data such as location.
// (Same approach as community.js and cms.js; each page keeps its own copy.)
async function shrinkPhoto(file) {
  const bmp = await createImageBitmap(file);
  const scale = Math.min(1, (demo ? 1000 : 1600) / bmp.width);
  const c = document.createElement("canvas");
  c.width = Math.round(bmp.width * scale);
  c.height = Math.round(bmp.height * scale);
  const ctx = c.getContext("2d");
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, c.width, c.height);
  ctx.drawImage(bmp, 0, 0, c.width, c.height);
  return new Promise((res) => c.toBlob(res, "image/jpeg", 0.82));
}
form.addEventListener("keydown", (e) => { if (e.key === "Escape") { clearPhoto(); closeForm(); $("pick-btn").focus(); } });

// Keyboard users can move the map with the arrow keys (or search for a place), then pin its center.
$("center-btn").addEventListener("click", () => {
  if (setPin(map.getCenter())) $("pick-info").textContent += " Placed at the center of the map.";
});

$("gps-btn").addEventListener("click", () => {
  if (!navigator.geolocation) { $("pick-info").textContent = "Your browser can't share location."; return; }
  navigator.geolocation.getCurrentPosition(
    (p) => { const ll = L.latLng(p.coords.latitude, p.coords.longitude); if (setPin(ll)) map.setView(ll, 14); },
    () => { $("pick-info").textContent = "Couldn't get your location. Click the map instead."; }
  );
});

// "Keep it off the public map" is offered to landowners.
form.landowner.addEventListener("change", () => {
  $("private-row").hidden = !form.landowner.checked;
  if (!form.landowner.checked) form.private.checked = false;
});

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (form.website.value) return; // spam trap
  if (!pin) { $("form-msg").textContent = "Place a pin on the map first."; return; }
  const { lat, lng } = pin.getLatLng();
  const report = {
    lat, lng,
    observed_on: form.observed_on.value,
    id_guess: form.id_guess.value,
    patch_size: form.patch_size.value,
    notes: [form.notes.value.trim(), checklistSummary].filter(Boolean).join("\n").slice(0, 1000) || null,
    reporter: form.reporter.value.trim() || null,
  };
  // Optional extras: sent only when used, so an older database still takes the report.
  if (form.plant_stage.value) report.plant_stage = form.plant_stage.value;
  // The private status link's key (see "Your reports" below).
  if (crypto.randomUUID) report.status_key = crypto.randomUUID();
  if (form.landowner.checked) report.landowner = true;
  if (form.landowner.checked && form.private.checked) report.private = true;
  const acres = Number(form.area_acres.value);
  if (form.area_acres.value !== "" && !(acres > 0 && acres <= 100000)) { $("form-msg").textContent = "Acres should be a number above 0, like 0.5 or 3. Or leave it blank."; return; }
  if (acres) report.area_acres = acres;
  const contact = form.contact.value.trim();
  if (contact) report.contact = contact;
  // Notes with a link, an email, a phone number or rude words are held for a moderator: say so first.
  if (heldWarning(form, form.notes.value.trim())) return;
  const notesHeld = !!textHold(form.notes.value.trim());
  const submitBtn = form.querySelector("[type=submit]");
  submitBtn.disabled = true;
  $("form-msg").textContent = "Sending…";
  let photoProblem = false;
  try {
    const file = form.photo.files[0];
    if (file) {
      try {
        const blob = await shrinkPhoto(file);
        // The photo check (photo-check.js, in this browser): a clearly inappropriate photo isn't sent.
        const check = window.phragPhotoCheck && !isMember() ? await window.phragPhotoCheck.scoreBlob(blob) : null;
        if (check && check.verdict === "block") throw Object.assign(new Error("Our automatic photo check says it may be inappropriate."), { said: true });
        report.photo_path = await store.uploadPhoto(blob);
      }
      catch (err) { console.error(err); photoProblem = (err && err.said && err.message) || true; } // the report still goes, without the photo
    }
    const dropped = await store.submit(report);
    const lost = [dropped.includes("photo_path") && "photo", dropped.includes("contact") && "email", dropped.includes("area_acres") && "acres",
      dropped.includes("plant_stage") && "plant stage"].filter(Boolean);
    $("report-extra-note").textContent = lost.length
      ? `Your ${lost.join(" and ").replace(/ and (?=.* and )/, ", ")} couldn't be saved yet (the site is still being set up), but the report itself was.`
      : photoProblem === true ? "We couldn't attach your photo, so the report was sent without it."
      : photoProblem ? `Your report was sent without the photo. ${photoProblem}` : "";
    if (report.private) $("report-extra-note").textContent = ("It stays off the public map: only our experts see it. " + $("report-extra-note").textContent).trim();
    else if (notesHeld) $("report-extra-note").textContent = ("Your notes will show on the map after a team member checks them. " + $("report-extra-note").textContent).trim();
    $("report-extra-note").hidden = !$("report-extra-note").textContent;
    const linkKey = report.status_key && !dropped.includes("status_key") ? report.status_key : null;
    $("report-link-box").hidden = !linkKey;
    if (linkKey) { rememberReport(linkKey, report.observed_on); $("report-link").value = reportLink(linkKey); refreshMyReports(); }
    form.reset();
    if (window.phragHeldWarning) window.phragHeldWarning.clear(form);
    $("private-row").hidden = true;
    $("pin-nearby").hidden = true;
    checklistSummary = "";
    if (idHelper) idHelper.reset();
    clearPhoto();
    closeForm();
    $("form-msg").textContent = "";
    const done = $("report-done");
    done.hidden = false;
    done.scrollIntoView({ behavior: "smooth", block: "nearest" });
    load();
    if (!$("expert-section").hidden) renderQueue(); // an expert sees their own new report in the queue
  } catch (err) {
    console.error(err);
    $("form-msg").textContent = err && err.code === "NO_PRIVATE"
      ? "Keeping a report off the public map isn't switched on yet (the site is still being set up). Untick that box to send it now, or try again later."
      : /Too many/.test(err && err.message) ? err.message : "Couldn't save your report. Please try again.";
  } finally {
    submitBtn.disabled = false;
  }
});

// ---------- This time of year ----------
// Show the season for today's month (the visitor's own clock); fold the other three under "Other seasons".
(function showSeason() {
  const box = $("seasons");
  if (!box) return;
  const month = new Date().getMonth() + 1;
  const all = [...box.querySelectorAll(".season")];
  const now = all.find((x) => x.dataset.months.split(",").map(Number).includes(month)) || all[0];
  now.classList.add("season-now");
  const more = document.createElement("details");
  more.className = "season-more";
  const sum = document.createElement("summary");
  sum.textContent = "Other seasons";
  more.append(sum);
  // In calendar order, starting after the current season.
  const at = all.indexOf(now);
  for (let i = 1; i < all.length; i++) more.append(all[(at + i) % all.length]);
  now.after(more);
})();

// ---------- Site update form (a check or a treatment on an existing dot) ----------
const siteForm = $("site-form");
let siteTarget = null;
function syncSiteKind() {
  const treatment = siteForm.kind.value === "treatment";
  siteForm.querySelector('[data-for="check"]').hidden = treatment;
  siteForm.querySelector('[data-for="treatment"]').hidden = !treatment;
  const needsSignIn = treatment && !me;
  $("site-signin-note").hidden = !needsSignIn;
  siteForm.querySelector("[type=submit]").disabled = needsSignIn;
}
function openSiteForm(site, what, kind) {
  closeForm(); closeHerdForm(); // one form at a time
  $("site-remind").hidden = true;
  siteTarget = site;
  siteForm.reset();
  siteForm.kind.value = kind;
  siteForm.happened_on.value = localDate(new Date());
  siteForm.happened_on.max = siteForm.happened_on.value;
  siteForm.happened_on.min = OLDEST_DATE;
  $("site-update-what").textContent = what;
  $("site-msg").textContent = "";
  $("site-update").hidden = false;
  syncSiteKind();
  map.closePopup();
  $("site-update").scrollIntoView({ behavior: "smooth", block: "start" });
  siteForm.querySelector(`input[name=kind][value=${kind}]`).focus({ preventScroll: true });
}
function closeSiteForm() {
  $("site-update").hidden = true;
  siteTarget = null;
  if (window.phragHeldWarning) window.phragHeldWarning.clear(siteForm);
}
siteForm.querySelectorAll("input[name=kind]").forEach((r) => r.addEventListener("change", syncSiteKind));
$("site-cancel").addEventListener("click", closeSiteForm);
siteForm.addEventListener("keydown", (e) => { if (e.key === "Escape") closeSiteForm(); });
siteForm.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!siteTarget) return;
  const kind = siteForm.kind.value;
  const ev = { site: siteTarget, kind, happened_on: siteForm.happened_on.value, notes: siteForm.notes.value.trim() || null };
  if (!ev.happened_on) { $("site-msg").textContent = "Pick the date."; return; }
  if (kind === "check") ev.condition = siteForm.condition.value;
  else Object.assign(ev, { method: siteForm.method.value, done_by: siteForm.done_by.value.trim() || null, outcome: siteForm.outcome.value });
  if (heldWarning(siteForm, [ev.notes, ev.done_by].filter(Boolean).join(" "))) return;
  const button = siteForm.querySelector("[type=submit]");
  button.disabled = true;
  $("site-msg").textContent = "Saving…";
  try {
    await eventStore.add(ev);
    const what = $("site-update-what").textContent;
    closeSiteForm();
    offerReminder({ site: ev.site, what, kind, on: ev.happened_on });
    showHint(kind === "check" ? "Check saved. Thanks for keeping the map up to date." : "Treatment saved to the site's history.");
    await load();
  } catch (err) {
    console.error(err);
    const m = (err && err.message) || "";
    $("site-msg").textContent = /Too many|Sign in|no longer exists/.test(m) ? m : "Couldn't save it. Please try again.";
  } finally {
    button.disabled = false;
    syncSiteKind();
  }
});

// ---------- Your reports (private status links) ----------
// Each report sent from this browser gets a random key. The browser keeps the keys and asks
// report_status() (supabase/report-extras.sql) what experts decided; the private link
// map.html#my-report=<key> does the same on another device. Nothing here needs an account or an email.
const MY_KEY = "phragMyReports";
const KEY_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const readMine = () => { try { const l = JSON.parse(localStorage.getItem(MY_KEY) || "[]"); return Array.isArray(l) ? l.filter((x) => x && KEY_RE.test(x.key)) : []; } catch { return []; } };
const saveMine = (list) => localStorage.setItem(MY_KEY, JSON.stringify(list.slice(-50))); // report_status takes at most 50
function rememberReport(key, observed_on) {
  const list = readMine();
  if (!list.some((x) => x.key === key)) list.push({ key, observed_on: observed_on || "", seen: "unverified" });
  saveMine(list);
}
const reportLink = (key) => new URL("map.html#my-report=" + key, location.href).href;
const onDay = (ts) => (ts ? " on " + fmtDay(localDate(new Date(ts))) : ""); // decided_at is a timestamp
const STATUS_TEXT = {
  unverified: () => "Waiting for an expert to check it",
  verified: (d) => `Verified by an expert${onDay(d)}. Thank you!`,
  rejected: (d) => `Checked by an expert${onDay(d)}: not confirmed, so it isn't on the map`,
  gone: () => "No longer on file (removed after review)",
};

async function refreshMyReports() {
  const box = $("my-reports");
  const list = readMine();
  box.hidden = !list.length;
  if (!list.length) return;
  const ul = $("my-reports-list");
  let found;
  try { found = await store.reportStatus(list.map((x) => x.key)); }
  catch (e) { console.error(e); ul.replaceChildren(Object.assign(document.createElement("li"), { textContent: "Couldn't check your reports just now. Reload to try again." })); return; }
  if (!found) { ul.replaceChildren(Object.assign(document.createElement("li"), { textContent: "Checking on reports isn't switched on yet (the site is still being set up)." })); return; }
  const byKey = new Map(found.map((r) => [r.key, r]));
  let changed = 0;
  ul.replaceChildren();
  for (const x of [...list].reverse()) {
    const r = byKey.get(x.key);
    const status = r ? r.status : "gone";
    if (r && r.observed_on) x.observed_on = String(r.observed_on).slice(0, 10);
    const isNew = status !== x.seen && status !== "unverified";
    if (isNew) changed++;
    x.seen = status;
    const li = document.createElement("li");
    li.className = "my-report " + status;
    const head = document.createElement("strong");
    head.textContent = x.observed_on ? `Seen ${fmtDay(x.observed_on)}` : "Your report";
    li.append(head);
    if (isNew) li.append(" ", Object.assign(document.createElement("span"), { className: "my-report-new", textContent: "New" }));
    li.append(Object.assign(document.createElement("div"), { textContent: STATUS_TEXT[status](r && r.decided_at) }));
    if (r && r.expert_note) li.append(Object.assign(document.createElement("div"), { className: "history-note", textContent: "Expert note: " + r.expert_note }));
    const copy = Object.assign(document.createElement("button"), { type: "button", className: "link-btn", textContent: "Copy private link" });
    copy.addEventListener("click", () => copyText(reportLink(x.key), copy));
    li.append(copy);
    ul.append(li);
  }
  saveMine(list);
  $("my-reports-news").hidden = !changed;
  $("my-reports-news").textContent = changed === 1 ? "An expert has checked one of your reports." : `Experts have checked ${changed} of your reports.`;
}

async function copyText(text, button) {
  const was = button.textContent;
  try { await navigator.clipboard.writeText(text); button.textContent = "Copied"; }
  catch { window.prompt("Copy this link:", text); return; }
  setTimeout(() => { button.textContent = was; }, 2000);
}

// Opened from a private link: take the key out of the address bar, remember it, and show the box.
function openMyReportLink() {
  const m = /^#my-report=(.+)$/.exec(location.hash);
  if (!m) return false;
  history.replaceState(null, "", location.pathname + location.search);
  if (!KEY_RE.test(m[1])) return false;
  rememberReport(m[1]);
  refreshMyReports().then(() => $("my-reports").scrollIntoView({ behavior: "smooth", block: "start" }));
  return true;
}
$("report-link-copy").addEventListener("click", () => copyText($("report-link").value, $("report-link-copy")));
$("my-reports-forget").addEventListener("click", () => {
  if (!confirm("Forget your reports in this browser? The reports stay on the map; you'd need their private links to follow them again.")) return;
  localStorage.removeItem(MY_KEY);
  $("my-reports").hidden = true;
});

// ---------- "Remind me to check this site again" ----------
// Offered after a check or treatment is saved. It makes a calendar file (.ics, which Apple Calendar,
// Outlook and phone calendars open) or a Google Calendar link: no account, email or server needed.
// The event links back to the site with map.html?site=<id>.
let remindFor = null; // { site, what, kind, on } of the entry just saved
function remindDate(choice) {
  const d = new Date();
  if (choice === "summer") { // mid-July, when plumes make Phragmites easy to spot
    const y = d.getMonth() < 5 || (d.getMonth() === 5 && d.getDate() < 15) ? d.getFullYear() : d.getFullYear() + 1;
    return `${y}-07-15`;
  }
  d.setDate(d.getDate() + Number(choice));
  return localDate(d);
}
function remindEvent() {
  const day = remindDate($("remind-when").value);
  const next = new Date(day + "T12:00:00"); next.setDate(next.getDate() + 1);
  const url = new URL("map.html?site=" + encodeURIComponent(remindFor.site), location.href).href;
  const did = remindFor.kind === "treatment" ? "logged a treatment" : "checked";
  return {
    start: day.replaceAll("-", ""), end: localDate(next).replaceAll("-", ""), url,
    title: "Check the Phragmites site again",
    details: `You ${did} this site on ${fmtDay(remindFor.on)}: ${remindFor.what}.\n` +
      "See whether the Phragmites is still there, then add a check on the map so everyone knows:\n" + url,
  };
}
// iCalendar text: escaped, CRLF line ends, lines folded at 75 bytes.
function icsText(ev) {
  const esc = (s) => String(s).replace(/\\/g, "\\\\").replace(/;/g, "\\;").replace(/,/g, "\\,").replace(/\r?\n/g, "\\n");
  const enc = new TextEncoder();
  const fold = (line) => {
    const out = []; let cur = "";
    for (const ch of line) {
      if (enc.encode(cur + ch).length > (out.length ? 74 : 75)) { out.push(cur); cur = ""; }
      cur += ch;
    }
    out.push(cur);
    return out.join("\r\n ");
  };
  const stamp = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+/, "");
  return [
    "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//Phragmites Project//Site reminder//EN", "CALSCALE:GREGORIAN", "METHOD:PUBLISH",
    "BEGIN:VEVENT", `UID:${crypto.randomUUID ? crypto.randomUUID() : Date.now()}@phragwebsite`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${ev.start}`, `DTEND;VALUE=DATE:${ev.end}`,
    `SUMMARY:${esc(ev.title)}`, `DESCRIPTION:${esc(ev.details)}`, `URL:${ev.url}`, "TRANSP:TRANSPARENT",
    "BEGIN:VALARM", "ACTION:DISPLAY", `DESCRIPTION:${esc(ev.title)}`, "TRIGGER:PT9H", "END:VALARM", // 9 am that day
    "END:VEVENT", "END:VCALENDAR",
  ].map(fold).join("\r\n") + "\r\n";
}
function updateGoogleLink() {
  if (!remindFor) return;
  const ev = remindEvent();
  const q = new URLSearchParams({ action: "TEMPLATE", text: ev.title, dates: `${ev.start}/${ev.end}`, details: ev.details });
  $("remind-google").href = "https://calendar.google.com/calendar/render?" + q;
}
function offerReminder(info) {
  remindFor = info;
  $("remind-when").value = info.kind === "treatment" ? "summer" : "91";
  $("remind-msg").textContent = "";
  updateGoogleLink();
  $("site-remind").hidden = false;
  $("site-remind").scrollIntoView({ behavior: "smooth", block: "nearest" });
}
$("remind-when").addEventListener("change", () => { updateGoogleLink(); $("remind-msg").textContent = ""; });
$("remind-ics").addEventListener("click", () => {
  if (!remindFor) return;
  const blob = new Blob([icsText(remindEvent())], { type: "text/calendar;charset=utf-8" });
  const a = Object.assign(document.createElement("a"), { href: URL.createObjectURL(blob), download: "phragmites-site-check.ics" });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  $("remind-msg").textContent = `Saved for ${fmtDay(remindDate($("remind-when").value))}. Open the file to add it to your calendar.`;
});
$("remind-google").addEventListener("click", () => { $("remind-msg").textContent = "Opened Google Calendar in a new tab. Press Save there."; });
$("remind-close").addEventListener("click", () => { $("site-remind").hidden = true; remindFor = null; });

// Opened from a reminder (map.html?site=<id>): zoom to that dot and open its popup once the map has loaded.
function openLinkedSite() {
  const site = linked.get("site");
  if (!site || !/^((inat|gbif)-\d{1,20}|report-[0-9a-f-]{36})$/.test(site)) return;
  const hit = markers.find((x) => x.site === site);
  if (!hit) { showHint("That site isn't on the map any more (or it's hidden from the public map).", 8000); return; }
  map.setView(hit.m.getLatLng(), Math.max(map.getZoom(), 15));
  if (!shown.hasLayer(hit.m)) hit.m.addTo(shown); // shown even if the filters would hide it
  hit.m.openPopup();
}

// ---------- Expert verification ----------
async function renderQueue() {
  const q = $("queue");
  q.textContent = "Loading…";
  let items;
  try { items = await store.listUnverified(); }
  catch (e) { q.textContent = "Couldn't load reports (is this account an expert?)."; return; }
  q.textContent = items.length ? "" : "Nothing waiting for review.";
  $("waiting-count").textContent = items.length;
  for (const r of items) {
    const box = document.createElement("div");
    box.className = "queue-item";
    row(box, "Guess", LABELS[r.id_guess === "unsure" ? "unsure" : r.id_guess]);
    row(box, "Seen", `${r.observed_on} at ${(+r.lat).toFixed(4)}, ${(+r.lng).toFixed(4)}`);
    row(box, "Size", SIZES[r.patch_size] || r.patch_size || "not given");
    if (r.plant_stage) row(box, "Looked like", STAGES[r.plant_stage] || r.plant_stage);
    if (r.landowner || r.private) row(box, "Reporter", [r.landowner && "owns or manages this land", r.private && "asked to keep it off the public map"].filter(Boolean).join("; "));
    if (r.notes) row(box, "Notes", r.notes + (r.held_reason ? ` (hidden from the public: it has ${r.held_reason}; allow it under Held for a check on Report Phragmites)` : ""));
    if (r.photo_path || r.contact) row(box, "Extras", [r.photo_path && "photo attached", r.contact && "reporter left an email"].filter(Boolean).join(", ") + " (see the review dashboard)");
    const note = document.createElement("input");
    note.type = "text"; note.placeholder = "Expert note (optional, public; the reporter sees it too)"; note.maxLength = 1000;
    note.setAttribute("aria-label", `Expert note for the report seen ${r.observed_on}`);
    box.appendChild(note);
    const actions = document.createElement("div");
    actions.className = "queue-actions";
    for (const [status, label, cls] of [["verified", "Verify", "ok"], ["rejected", "Reject", ""]]) {
      const btn = document.createElement("button");
      btn.type = "button"; btn.textContent = label; btn.className = cls;
      btn.setAttribute("aria-label", `${label} the report seen ${r.observed_on}`);
      btn.addEventListener("click", async () => {
        const buttons = actions.querySelectorAll("button");
        buttons.forEach((b) => (b.disabled = true)); // no double-sends while saving
        try {
          await store.setStatus(r.id, status, note.value.trim() || null, "unverified");
          renderQueue(); renderVerified(); renderRejected(); load();
        } catch (err) {
          console.error(err);
          if (err.stale) { showHint(STALE_MSG, 6000); renderQueue(); renderVerified(); renderRejected(); load(); return; }
          buttons.forEach((b) => (b.disabled = false));
          let msg = box.querySelector(".queue-error");
          if (!msg) { msg = document.createElement("p"); msg.className = "small queue-error"; msg.setAttribute("role", "alert"); box.appendChild(msg); }
          msg.textContent = "Couldn't save. Check your connection and that you're still signed in, then try again.";
        }
      });
      actions.appendChild(btn);
    }
    const go = document.createElement("button");
    go.type = "button"; go.textContent = "Show";
    go.addEventListener("click", () => { revealMap(); map.setView([r.lat, r.lng], 14); });
    actions.appendChild(go);
    box.appendChild(actions);
    q.appendChild(box);
  }
}

// Reports that have already been decided are listed with an Undo, in case of a wrong click.
// Undo puts the report back as unverified (it shows on the map as unverified and returns to the
// queue). It also clears the expert note.
async function renderDecided({ fetchItems, boxId, countId, emptyText, errorText, undoLabel, canDelete = false }) {
  const box = $(boxId);
  let items;
  try { items = await fetchItems(); }
  catch (e) { console.error(e); box.textContent = errorText; return; }
  $(countId).textContent = items.length;
  box.textContent = "";
  if (!items.length) { box.textContent = emptyText; return; }
  for (const r of items) {
    const item = document.createElement("div");
    item.className = "queue-item";
    row(item, "Guess", LABELS[r.id_guess === "unsure" ? "unsure" : r.id_guess]);
    row(item, "Seen", `${r.observed_on} at ${(+r.lat).toFixed(4)}, ${(+r.lng).toFixed(4)}`);
    if (r.notes) row(item, "Notes", r.notes + (r.held_reason ? ` (hidden from the public: it has ${r.held_reason}; allow it under Held for a check on Report Phragmites)` : ""));
    if (r.expert_note) row(item, "Expert note", r.expert_note);
    const undo = document.createElement("button");
    undo.type = "button"; undo.textContent = undoLabel;
    undo.addEventListener("click", async () => {
      undo.disabled = true;
      try {
        await store.setStatus(r.id, "unverified", null, r.status);
        renderVerified(); renderRejected(); renderQueue(); load();
      } catch (err) {
        console.error(err);
        if (err.stale) { showHint(STALE_MSG, 6000); renderVerified(); renderRejected(); renderQueue(); load(); return; }
        undo.disabled = false;
        undo.textContent = "Couldn't undo, try again";
      }
    });
    const go = document.createElement("button");
    go.type = "button"; go.textContent = "Show";
    go.addEventListener("click", () => { revealMap(); map.setView([r.lat, r.lng], 14); });
    const actions = document.createElement("div");
    actions.className = "queue-actions";
    actions.append(undo, go);
    if (canDelete) {
      const del = document.createElement("button");
      del.type = "button"; del.className = "danger"; del.textContent = "Delete forever";
      del.addEventListener("click", async () => {
        if (!confirm("Delete this report for good?\n\nIt can't be brought back. Use Undo reject instead if it might be real.")) return;
        del.disabled = true;
        try {
          await store.removeRejected(r.id);
          renderRejected();
        } catch (err) {
          console.error(err);
          del.disabled = false;
          del.textContent = "Couldn't delete, try again";
          if (err && err.refused) { del.textContent = "Can't delete yet"; del.title = err.message; alert(err.message); }
        }
      });
      actions.append(del);
    }
    item.appendChild(actions);
    box.appendChild(item);
  }
}

const renderVerified = () => renderDecided({
  fetchItems: () => store.listByStatus("verified"), boxId: "verified-list", countId: "verified-count",
  emptyText: "No verified reports.", errorText: "Couldn't load verified reports.", undoLabel: "Undo approval",
});
// Rejected reports vanish from the map and the queue, so this list is the only way to reach them here.
const renderRejected = () => renderDecided({
  fetchItems: () => store.listByStatus("rejected"), boxId: "rejected-list", countId: "rejected-count",
  emptyText: "No rejected reports.", errorText: "Couldn't load rejected reports.", undoLabel: "Undo reject", canDelete: true,
});

// Experts see the review queue; everyone else never sees this section.
(async function showExpertQueue() {
  try {
    const member = await getMember();
    me = member;
    if (member && (member.isEditor || member.isExpert)) {
      canManageHerds = true;
      $("herd-admin").hidden = false;
      refreshHerds(); // redraw so the popups get their Remove button
    }
    if (!member || !member.isExpert) return;
    $("expert-section").hidden = false;
    $("expert-shortcut").hidden = false;
    $("expert-email").textContent = member.email;
    renderQueue();
    renderVerified();
    renderRejected();
  } catch (e) { console.error(e); }
})();

load().then(openLinkedSite);
// map.html#report (the "Put it on the map" button on the Report Phragmites page) opens the report form. Last, so every
// form's code (closeSiteForm, closeHerdForm) is ready.
if (location.hash === "#report") {
  history.replaceState(null, "", location.pathname + location.search);
  $("pick-btn").click();
  if (!phoneLayout()) $("pick-btn").closest("section").scrollIntoView({ block: "start" });
}
if (!openMyReportLink()) refreshMyReports();
