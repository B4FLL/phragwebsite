// Expert review dashboard: work through map reports quickly, one at a time or in batches,
// or through a spreadsheet. Only approved experts get in. The database enforces that
// (see supabase/members.sql); the check here only decides what to show.
// All report text is written with textContent, never as HTML.
(function () {
  const { demo, sb, getMember, photoUrls } = window.phrag;
  const csv = window.phragCsv;
  const $ = (id) => document.getElementById(id);

  const DEMO_KEY = "phragReports";
  const PAGE_SIZE = 100;   // list rows drawn at a time
  const NEAR_KM = 1;       // "nearby public records" radius
  const DUP_KM = 0.1;      // two reports this close may be the same patch
  const GUESS = { invasive: "Invasive", native: "Native", unsure: "Not sure" };
  const SIZES = { single: "A few stems", small: "Under 10 m²", medium: "10–100 m²", large: "Over 100 m²" };
  const STAGES = { green: "Green, no plumes yet", flowering: "Flowering (purple or tan plumes)", seeds: "Fluffy seed heads", dead: "Dry brown stalks" };
  const DONE = { verified: "verified", rejected: "rejected", unverified: "returned to review" };
  const QUICK_NOTES = [
    "Confirmed on site.",
    "Matches known stands nearby.",
    "Needs a site visit to confirm.",
    "Duplicate of another report.",
    "Not enough detail to confirm.",
  ];

  // ---------- Data ----------
  const readDemo = () => JSON.parse(localStorage.getItem(DEMO_KEY) || "[]");
  const store = {
    async listAll() {
      if (demo) return readDemo();
      const all = [];
      for (let from = 0; ; from += 1000) { // the database returns at most 1000 rows per request
        const { data, error } = await sb.from("reports").select("*").order("created_at").order("id").range(from, from + 999);
        if (error) throw error;
        all.push(...data);
        if (data.length < 1000) return all;
      }
    },
    // Saves only if the report still has the status we saw, so two experts can't silently
    // overwrite each other. Throws { code: "STALE" } if someone else got there first.
    async update(id, fromStatus, status, note) {
      if (demo) {
        const all = readDemo();
        const r = all.find((x) => x.id === id);
        if (!r || r.status !== fromStatus) throw { code: "STALE" };
        Object.assign(r, { status, expert_note: note, decided_at: status === "unverified" ? null : new Date().toISOString() });
        localStorage.setItem(DEMO_KEY, JSON.stringify(all));
        return;
      }
      const { data: auth } = await sb.auth.getUser();
      const { data, error } = await sb.from("reports")
        .update({ status, expert_note: note, verified_by: status === "unverified" ? null : auth.user.id })
        .eq("id", id).eq("status", fromStatus).select("id");
      if (error) throw error;
      if (!data.length) throw { code: "STALE" };
    },
    // Permanently deletes a report, only if it is still rejected (the database allows nothing else,
    // see supabase/members.sql). Throws { code: "STALE" } if it was already gone or changed.
    async removeRejected(id) {
      if (demo) {
        const all = readDemo();
        const left = all.filter((x) => !(x.id === id && x.status === "rejected"));
        if (left.length === all.length) throw { code: "STALE" };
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
        if (!data.length) throw { code: "STALE" };
        photo = data[0].photo_path;
      } else if (res.error) {
        if (/gone|Only rejected/.test(res.error.message)) throw { code: "STALE" };
        throw { code: "REFUSED", message: res.error.message };
      } else photo = res.data;
      if (photo) { // its photo goes too; if that fails the report is still gone
        const { error: e2 } = await sb.storage.from("report-photos").remove([photo]);
        if (e2) console.error(e2);
      }
    },
  };

  // ---------- State ----------
  let reports = [];
  let publicRecords = [];   // iNaturalist + GBIF, used as evidence
  let tab = "unverified";
  let currentId = null;
  let shownLimit = PAGE_SIZE;
  let busy = false;
  let undoSteps = [];
  const selected = new Set();
  // Notes typed but not yet saved, per report. Kept in this browser too, so a reload or a closed
  // tab doesn't lose them. They're removed once the decision is saved.
  const DRAFT_KEY = "phragReviewDrafts";
  class SavedDrafts extends Map {
    set(k, v) { super.set(k, v); this.save(); return this; }
    delete(k) { const had = super.delete(k); if (had) this.save(); return had; }
    save() { try { localStorage.setItem(DRAFT_KEY, JSON.stringify(Object.fromEntries(this))); } catch (e) { /* storage blocked */ } }
  }
  const drafts = new SavedDrafts((() => {
    try { return Object.entries(JSON.parse(localStorage.getItem(DRAFT_KEY) || "{}")); } catch (e) { return []; }
  })());

  // ---------- Helpers ----------
  function el(tag, props, ...kids) {
    const e = document.createElement(tag);
    Object.assign(e, props || {});
    for (const k of kids) if (k != null && k !== false) e.append(k.nodeType ? k : document.createTextNode(k));
    return e;
  }
  function km(a, b) {
    const rad = (d) => (d * Math.PI) / 180;
    const x = Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
      Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
    return 12742 * Math.asin(Math.sqrt(x));
  }
  const category = (taxon) =>
    /americanus/i.test(taxon) ? "native" : /australis (subsp\. |ssp\. )?australis/i.test(taxon) ? "invasive" : "unspecified";
  const nearRecords = (r) => publicRecords.filter((p) => Math.abs(p.lat - r.lat) < 0.02 && km(r, p) <= NEAR_KM);
  const twins = (r) => reports.filter((o) => o.id !== r.id && o.status !== "rejected" && Math.abs(o.lat - r.lat) < 0.002 && km(r, o) <= DUP_KM);
  const filed = (r) => (r.created_at ? new Date(r.created_at).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "unknown");

  function visible() {
    const q = $("search").value.trim().toLowerCase();
    const guess = $("guess").value;
    const order = {
      oldest: (a, b) => String(a.created_at || "").localeCompare(String(b.created_at || "")),
      newest: (a, b) => String(b.created_at || "").localeCompare(String(a.created_at || "")),
      seen: (a, b) => String(b.observed_on).localeCompare(String(a.observed_on)),
      north: (a, b) => b.lat - a.lat,
    }[$("sort").value];
    return reports
      .filter((r) => r.status === tab && (!guess || r.id_guess === guess))
      .filter((r) => !q || [r.notes, r.reporter, r.expert_note].some((t) => (t || "").toLowerCase().includes(q)))
      .sort(order);
  }
  const current = () => reports.find((r) => r.id === currentId) || null;

  // ---------- List ----------
  function renderList() {
    const list = visible();
    for (const s of ["unverified", "verified", "rejected"]) $("count-" + s).textContent = reports.filter((r) => r.status === s).length;

    // Only reports you can currently see stay ticked, so a batch never includes hidden ones.
    const inView = new Set(list.map((r) => r.id));
    for (const id of [...selected]) if (!inView.has(id)) selected.delete(id);
    if (!inView.has(currentId)) currentId = list.length ? list[0].id : null;
    const at = list.findIndex((r) => r.id === currentId);
    if (at >= shownLimit) shownLimit = at + PAGE_SIZE;

    const ul = $("list");
    // Rebuilding the list would drop keyboard focus to the page; put it back on the current row.
    const hadFocus = ul.contains(document.activeElement);
    ul.textContent = "";
    for (const r of list.slice(0, shownLimit)) {
      const box = el("input", { type: "checkbox", checked: selected.has(r.id) });
      box.setAttribute("aria-label", `Select report seen ${r.observed_on}`);
      box.addEventListener("change", () => { box.checked ? selected.add(r.id) : selected.delete(r.id); renderBulk(); });
      const open = el("button", { type: "button" },
        el("span", { className: "rv-row-top" },
          el("span", {}, el("span", { className: "rv-dot " + r.id_guess }), GUESS[r.id_guess] || r.id_guess),
          twins(r).length ? el("span", { className: "rv-flag" }, "Possible duplicate") : null),
        el("span", { className: "rv-row-sub" }, `Seen ${r.observed_on} · ${SIZES[r.patch_size] || r.patch_size}`),
        el("span", { className: "rv-row-sub" }, r.notes || "No notes"));
      open.addEventListener("click", () => select(r.id, true));
      const li = el("li", { className: "rv-row" + (r.id === currentId ? " current" : ""), id: "row-" + r.id }, box, open);
      // Tabbing onto a row shows that report, so V, R, U and X act on the one that has focus
      // (not on a report highlighted earlier). The list isn't redrawn, so focus stays put.
      li.addEventListener("focusin", () => {
        if (currentId === r.id) return;
        currentId = r.id;
        ul.querySelectorAll(".rv-row.current").forEach((x) => x.classList.remove("current"));
        li.classList.add("current");
        renderDetail();
      });
      ul.append(li);
    }
    if (!list.length) ul.append(el("li", { className: "rv-empty" },
      tab === "unverified" ? "All caught up. Nothing waiting for review." : "No reports here."));
    if (hadFocus && currentId) {
      const row = document.getElementById("row-" + currentId);
      const btn = row && row.querySelector("button");
      if (btn) btn.focus({ preventScroll: true });
    }
    $("more-btn").hidden = list.length <= shownLimit;
    $("list-summary").textContent = `Select all shown · ${list.length} report${list.length === 1 ? "" : "s"}`;
    renderBulk();
  }

  function renderBulk() {
    const n = selected.size;
    $("bulk").hidden = !n;
    $("bulk-count").textContent = `${n} selected`;
    document.querySelectorAll("[data-bulk]").forEach((b) => (b.hidden = b.dataset.bulk === tab));
    $("bulk-delete").hidden = tab !== "rejected";
    const shown = visible().slice(0, shownLimit);
    $("select-all").checked = shown.length > 0 && shown.every((r) => selected.has(r.id));
  }

  // ---------- Detail ----------
  let detailMap = null, detailLayer = null;
  function initMap() {
    if (detailMap) return;
    if (typeof L === "undefined") { // map library blocked: the rest of the dashboard still works
      $("detail-map").textContent = "The map couldn't load on this network.";
      return;
    }
    detailMap = L.map("detail-map", { minZoom: 5 }).setView([39.3, -111.6], 7);
    const satellite = L.tileLayer("https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
      { maxZoom: 18, attribution: "Tiles &copy; Esri, Maxar, Earthstar Geographics" }).addTo(detailMap);
    const street = L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png",
      { maxZoom: 18, attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors' });
    L.control.layers({ Satellite: satellite, Street: street }).addTo(detailMap);
    detailLayer = L.layerGroup().addTo(detailMap);
  }

  function renderDetail() {
    const r = current();
    $("detail-empty").hidden = !!r;
    $("detail-body").hidden = !r;
    if (!r) { $("detail").classList.remove("open"); return; }

    $("detail-title").textContent = `${GUESS[r.id_guess] || r.id_guess} · seen ${r.observed_on}`;
    const facts = $("detail-facts");
    facts.textContent = "";
    const fact = (label, ...value) => facts.append(el("dt", {}, label), el("dd", {}, ...value));
    fact("Patch size", (SIZES[r.patch_size] || r.patch_size) + (r.area_acres ? ` · about ${Number(r.area_acres).toLocaleString(undefined, { maximumFractionDigits: 2 })} acre${Number(r.area_acres) === 1 ? "" : "s"}` : ""));
    if (r.plant_stage) fact("Looked like", STAGES[r.plant_stage] || r.plant_stage);
    fact("Notes", r.notes || "None");
    // Held by the automatic text check (supabase/auto-moderation.sql): not on the public map yet.
    if (r.held_reason && r.notes) fact("Notes on the map", `Hidden from the public: they have ${r.held_reason}. Allow or remove them under "Held for a check" on the Report Phragmites page.`);
    fact("Reported by", (r.reporter || "No name given") + (r.landowner ? " · owns or manages this land" : ""));
    if (r.private) fact("Public map", "Hidden: the landowner asked to keep it off the public map. Don't share the exact spot.");
    // Email given by the reporter (only experts can read it). Opens a ready-to-send email.
    if (r.contact) {
      const subject = `Your Phragmites report from ${r.observed_on}`;
      const body = `Hi${r.reporter ? " " + r.reporter : ""},\n\nThanks for reporting Phragmites on our map (seen ${r.observed_on}, near ${(+r.lat).toFixed(4)}, ${(+r.lng).toFixed(4)}).\n\n`;
      fact("Contact", el("a", { href: `mailto:${encodeURIComponent(r.contact)}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}` }, "Email the reporter"), ` (${r.contact})`);
    } else fact("Contact", "None given");
    fact("Filed", filed(r));
    fact("Exact location", `${(+r.lat).toFixed(5)}, ${(+r.lng).toFixed(5)} · `,
      el("a", { href: `https://www.google.com/maps/search/?api=1&query=${+r.lat},${+r.lng}`, target: "_blank", rel: "noopener" }, "Google Maps"));

    renderPhoto(r);

    const near = nearRecords(r);
    const tally = (c) => near.filter((p) => category(p.taxon) === c).length;
    const evidence = $("detail-evidence");
    evidence.textContent = "";
    evidence.append(el("p", {}, near.length
      ? `${near.length} public record${near.length === 1 ? "" : "s"} within ${NEAR_KM} km: ${tally("invasive")} invasive, ${tally("native")} native, ${tally("unspecified")} not identified.`
      : `No public records within ${NEAR_KM} km. That doesn't mean the report is wrong.`));
    if (near.length) {
      const latest = near.map((p) => p.date || "").sort().pop();
      if (latest) evidence.append(el("p", {}, `Most recent nearby record: ${latest}.`));
    }
    const same = twins(r);
    if (same.length) evidence.append(el("p", {}, `⚠ ${same.length} other report${same.length === 1 ? "" : "s"} within 100 m. Check for duplicates.`));

    $("note").value = drafts.has(r.id) ? drafts.get(r.id) : r.expert_note || "";
    document.querySelectorAll("[data-act]").forEach((b) => (b.hidden = b.dataset.act === r.status));
    $("delete-btn").hidden = r.status !== "rejected";

    initMap();
    if (!detailMap) return; // map library didn't load
    detailLayer.clearLayers();
    const colors = { invasive: "#c0392b", native: "#2a6fb0", unspecified: "#b5b5aa" };
    for (const p of near) {
      L.circleMarker([p.lat, p.lng], { radius: 5, color: "#fff", weight: 1, fillColor: colors[category(p.taxon)], fillOpacity: 0.95 })
        .bindTooltip(`Public record, ${p.date || "no date"}`).addTo(detailLayer);
    }
    L.circle([r.lat, r.lng], { radius: NEAR_KM * 1000, color: "#ffd84d", weight: 2, dashArray: "5 5", fill: false, interactive: false }).addTo(detailLayer);
    for (const o of same) L.circleMarker([o.lat, o.lng], { radius: 7, color: "#ffd84d", weight: 3, fill: false }).bindTooltip("Another report").addTo(detailLayer);
    L.circleMarker([r.lat, r.lng], { radius: 11, color: "#ffd84d", weight: 4, fillColor: "#d89a1b", fillOpacity: 0.6 })
      .bindTooltip("This report").addTo(detailLayer);
    // Show the whole 1 km circle the evidence counts, so the nearby records are on screen too.
    setTimeout(() => { detailMap.invalidateSize(); detailMap.fitBounds(L.latLng(r.lat, r.lng).toBounds(NEAR_KM * 2000), { animate: false }); }, 0);
  }

  // The reporter's photo (experts only). Fetched as a temporary signed address; demo mode keeps it inline.
  let photoFor = null;
  async function renderPhoto(r) {
    const box = $("detail-photo");
    box.textContent = "";
    photoFor = r.id;
    if (!r.photo_path) { box.append(el("p", { className: "rv-muted" }, "No photo attached.")); return; }
    let src = r.photo_path;
    if (!src.startsWith("data:")) {
      box.append(el("p", { className: "rv-muted" }, "Loading photo…"));
      try { src = (await photoUrls("report-photos", [r.photo_path]))[r.photo_path]; } catch (e) { console.error(e); }
      if (photoFor !== r.id) return; // another report was opened meanwhile
      box.textContent = "";
    }
    const link = el("a", { href: src, target: "_blank", rel: "noopener" }, el("img", { src, alt: "Photo sent with this report" }));
    link.querySelector("img").addEventListener("error", () => { box.textContent = ""; box.append(el("p", { className: "rv-muted" }, "The photo couldn't be loaded.")); });
    box.append(link);
    // The photo check (photo-check.js): blurred while checked and if it may be inappropriate, with a
    // Show button (only experts see this page).
    if (window.phragPhotoCheck) window.phragPhotoCheck.guard(link.querySelector("img"), { key: r.photo_path, canShow: true });
  }

  // On a phone the detail covers the list. Opening it adds a history entry, so the browser's
  // Back button closes it instead of leaving the dashboard.
  const phoneDetail = () => window.matchMedia("(max-width: 860px)").matches;
  function openDetail() {
    const d = $("detail");
    if (d.classList.contains("open")) return;
    d.classList.add("open");
    if (phoneDetail()) history.pushState({ rvDetail: true }, "");
  }
  function closeDetail() {
    if (history.state && history.state.rvDetail) history.back(); // popstate closes it
    else $("detail").classList.remove("open");
  }

  function select(id, openOnPhone) {
    currentId = id;
    if (openOnPhone) openDetail();
    renderList();
    renderDetail();
    const row = $("row-" + id);
    if (row) row.scrollIntoView({ block: "nearest" });
  }

  function step(direction) {
    const list = visible();
    if (!list.length) return;
    const at = list.findIndex((r) => r.id === currentId);
    const next = list[Math.min(list.length - 1, Math.max(0, at + direction))];
    select(next.id, $("detail").classList.contains("open"));
  }

  // ---------- Decisions ----------
  function setBusy(on) {
    busy = on;
    document.querySelectorAll("[data-act], [data-bulk], #delete-btn, #bulk-delete, #import-apply, #refresh-btn, #toast-undo").forEach((b) => (b.disabled = on));
  }

  // changes: [{ report, status, note }]. Saved one at a time; reports what worked.
  async function apply(changes, { undoable = true } = {}) {
    if (busy || !changes.length) return;
    setBusy(true);
    const done = [];
    let stale = 0, failed = 0;
    for (const c of changes) {
      const before = { status: c.report.status, note: c.report.expert_note || null };
      try {
        await store.update(c.report.id, before.status, c.status, c.note);
        Object.assign(c.report, { status: c.status, expert_note: c.note });
        drafts.delete(c.report.id);
        selected.delete(c.report.id);
        done.push({ report: c.report, status: c.status, before });
      } catch (err) {
        console.error(err);
        if (err && err.code === "STALE") stale++;
        else if (err && err.code === "REFUSED") refused = err.message;
        else failed++;
      }
      if (changes.length > 1) toast(`Saving ${done.length + stale + failed} of ${changes.length}…`);
    }
    if (stale) await load();
    setBusy(false);

    const parts = [];
    if (done.length) {
      const same = done.every((d) => d.status === done[0].status);
      parts.push(`${done.length} report${done.length === 1 ? "" : "s"} ${same ? DONE[done[0].status] : "updated"}.`);
    }
    if (stale) parts.push(`${stale} skipped: someone else changed ${stale === 1 ? "it" : "them"} first.`);
    if (failed) parts.push(`${failed} couldn't be saved. Check your connection and sign-in, then try again.`);
    undoSteps = undoable ? done : [];
    toast(parts.join(" "), undoSteps.length > 0);
  }

  async function decideCurrent(status) {
    const r = current();
    if (!r || r.status === status || busy) return;
    // Remember what comes next so you can keep going without clicking.
    const list = visible();
    const at = list.findIndex((x) => x.id === r.id);
    const next = list[at + 1] || list[at - 1];
    const note = status === "unverified" ? null : $("note").value.trim() || null;
    await apply([{ report: r, status, note }]);
    if (r.status === status) currentId = next ? next.id : null;
    renderList();
    renderDetail();
  }

  async function decideSelected(status) {
    const chosen = visible().filter((r) => selected.has(r.id) && r.status !== status);
    if (!chosen.length || busy) return;
    const n = chosen.length === 1 ? "1 report" : `${chosen.length} reports`;
    const question = status === "verified"
      ? `Verify ${n}?\n\nVerifying tells the public an expert has checked ${chosen.length === 1 ? "it" : "each one"}.`
      : `${status === "rejected" ? "Reject" : "Return to review"} ${n}?`;
    if (!confirm(question)) return;
    const shared = $("bulk-note").value.trim();
    await apply(chosen.map((r) => ({ report: r, status, note: status === "unverified" ? null : shared || r.expert_note || null })));
    $("bulk-note").value = "";
    renderList();
    renderDetail();
  }

  // Deleting can't be undone, so it always asks first and never joins the Undo list.
  async function deleteForever(list) {
    list = list.filter((r) => r.status === "rejected");
    if (busy || !list.length) return;
    const many = list.length > 1;
    if (!confirm(`Delete ${many ? list.length + " rejected reports" : "this rejected report"} for good?\n\n` +
      `${many ? "They" : "It"} can't be brought back. Use Return to review instead if ${many ? "any" : "it"} might be real.`)) return;
    setBusy(true);
    let gone = 0, stale = 0, failed = 0, refused = "";
    for (const r of list) {
      try {
        await store.removeRejected(r.id);
        reports = reports.filter((x) => x.id !== r.id);
        selected.delete(r.id);
        drafts.delete(r.id);
        gone++;
      } catch (err) {
        console.error(err);
        if (err && err.code === "STALE") stale++;
        else if (err && err.code === "REFUSED") refused = err.message;
        else failed++;
      }
      if (many) toast(`Deleting ${gone + stale + failed} of ${list.length}…`);
    }
    if (stale) await load();
    setBusy(false);
    undoSteps = [];
    const parts = [];
    if (gone) parts.push(`${gone} report${gone === 1 ? "" : "s"} deleted for good.`);
    if (stale) parts.push(`${stale} skipped: already deleted or no longer rejected.`);
    if (failed) parts.push(`${failed} couldn't be deleted. Check your connection and sign-in, then try again.`);
    if (refused) parts.push(refused);
    toast(parts.join(" "), false);
    renderList();
    renderDetail();
  }

  async function undoLast() {
    const steps = undoSteps;
    undoSteps = [];
    // Use the latest copy of each report, and leave alone any that changed since our action
    // (for example by another expert), so Undo never overwrites someone else's decision.
    const back = [];
    for (const d of steps) {
      const live = reports.find((r) => r.id === d.report.id);
      if (live && live.status === d.status) back.push({ report: live, status: d.before.status, note: d.before.note });
    }
    if (!back.length) { toast("Nothing to undo: those reports have changed since."); return; }
    await apply(back, { undoable: false });
    renderList();
    renderDetail();
  }

  let toastTimer = null;
  function toast(text, canUndo) {
    $("toast").hidden = false;
    $("toast-text").textContent = text;
    $("toast-undo").hidden = !canUndo;
    clearTimeout(toastTimer);
    if (!canUndo) toastTimer = setTimeout(() => ($("toast").hidden = true), 6000);
  }

  // ---------- Spreadsheet ----------
  const COLUMNS = ["id", "current_status", "decision", "expert_note", "observed_on", "reporter_guess", "patch_size",
    "notes", "reporter", "latitude", "longitude", "map_link", "filed_at", "public_records_within_1km", "possible_duplicate",
    "plant_stage", "landowner", "private"];

  function sheetRows(list) {
    return list.map((r) => ({
      id: r.id, current_status: r.status, decision: "", expert_note: r.expert_note || "", observed_on: r.observed_on,
      reporter_guess: GUESS[r.id_guess] || r.id_guess, patch_size: SIZES[r.patch_size] || r.patch_size,
      notes: r.notes || "", reporter: r.reporter || "", latitude: r.lat, longitude: r.lng,
      map_link: `https://www.google.com/maps/search/?api=1&query=${+r.lat},${+r.lng}`,
      filed_at: r.created_at || "", public_records_within_1km: nearRecords(r).length,
      possible_duplicate: twins(r).length ? "yes" : "",
      plant_stage: STAGES[r.plant_stage] || r.plant_stage || "", landowner: r.landowner ? "yes" : "", private: r.private ? "yes" : "",
    }));
  }

  function exportSheet() {
    const list = visible();
    if (!list.length) { toast("There are no reports in this view to download."); return; }
    if (!confirm(`Download ${list.length} report${list.length === 1 ? "" : "s"}?\n\nThe file contains exact locations and reporters' names. Keep it private and delete it when you're done.`)) return;
    const blob = new Blob([csv.build(COLUMNS, sheetRows(list))], { type: "text/csv;charset=utf-8" });
    const a = el("a", { href: URL.createObjectURL(blob), download: `phragmites-review-${new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)}.csv` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  // Every verified report in Darwin Core (https://dwc.tdwg.org/terms/), the column set GBIF and many
  // invasive-species databases read. Exact locations, but never reporters' names or emails.
  const DWC = ["occurrenceID", "basisOfRecord", "scientificName", "taxonRank", "eventDate", "decimalLatitude", "decimalLongitude",
    "geodeticDatum", "countryCode", "stateProvince", "identificationVerificationStatus", "identificationRemarks",
    "occurrenceRemarks", "organismQuantity", "organismQuantityType", "recordedBy", "institutionCode", "datasetName", "modified"];
  const DWC_NAME = { invasive: ["Phragmites australis subsp. australis", "subspecies"], native: ["Phragmites australis subsp. americanus", "subspecies"], unsure: ["Phragmites australis", "species"] };
  function exportDarwinCore() {
    // Reports a landowner asked to keep off the public map stay out of shared files too.
    const list = reports.filter((r) => r.status === "verified" && !r.private);
    const kept = reports.filter((r) => r.status === "verified" && r.private).length;
    const keptNote = kept ? `\n\n${kept} private landowner report${kept === 1 ? " is" : "s are"} left out.` : "";
    if (!list.length) { toast("There are no verified reports to share yet." + (kept ? " Private landowner reports are left out." : "")); return; }
    if (!confirm(`Download ${list.length} verified report${list.length === 1 ? "" : "s"} in Darwin Core?\n\nThe file has exact locations (no names or emails). Share it only with agencies that need them.${keptNote}`)) return;
    const rows = list.map((r) => {
      const [name, rank] = DWC_NAME[r.id_guess] || DWC_NAME.unsure;
      return {
        occurrenceID: `phragmites-project-utah:report:${r.id}`, basisOfRecord: "HumanObservation", scientificName: name, taxonRank: rank,
        eventDate: r.observed_on, decimalLatitude: (+r.lat).toFixed(6), decimalLongitude: (+r.lng).toFixed(6), geodeticDatum: "WGS84",
        countryCode: "US", stateProvince: "Utah", identificationVerificationStatus: "verified by expert",
        identificationRemarks: r.expert_note || "", occurrenceRemarks: [`Patch size: ${SIZES[r.patch_size] || r.patch_size}`, r.held_reason ? null : r.notes].filter(Boolean).join(". "), // held notes aren't shared
        organismQuantity: r.area_acres || "", organismQuantityType: r.area_acres ? "acres" : "",
        recordedBy: "Phragmites Project community reporter", institutionCode: "Phragmites Project (Utah)",
        datasetName: "Phragmites Project community reports", modified: (r.created_at || "").slice(0, 10),
      };
    });
    const blob = new Blob([csv.build(DWC, rows)], { type: "text/csv;charset=utf-8" });
    const a = el("a", { href: URL.createObjectURL(blob), download: `phragmites-verified-darwin-core-${new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10)}.csv` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  }

  let pendingImport = [];
  async function previewImport(file) {
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast("That file is too large. Upload the CSV you downloaded here."); return; }
    const rows = csv.parse(await file.text());
    if (!rows.length || !("id" in rows[0]) || !("decision" in rows[0])) {
      toast("That doesn't look like a review spreadsheet. It needs the id and decision columns, saved as CSV.");
      return;
    }
    await load(); // compare against the very latest reports
    const result = csv.plan(rows, reports);
    pendingImport = result.changes;
    const box = $("import-summary");
    box.textContent = "";
    const n = (s) => result.changes.filter((c) => c.status === s).length;
    box.append(el("ul", {},
      el("li", {}, `${n("verified")} to verify`),
      el("li", {}, `${n("rejected")} to reject`),
      el("li", {}, `${n("unverified")} to return to review`),
      el("li", {}, `${result.blank} left blank (skipped)`),
      el("li", {}, `${result.same} already up to date`)));
    if (result.problems.length) {
      box.append(el("p", {}, el("strong", {}, `${result.problems.length} row${result.problems.length === 1 ? "" : "s"} can't be applied:`)),
        el("ul", {}, ...result.problems.slice(0, 15).map((p) => el("li", {}, p))));
      if (result.problems.length > 15) box.append(el("p", {}, `…and ${result.problems.length - 15} more.`));
    }
    if (result.changes.length) box.append(el("p", { className: "rv-warning" }, "Notes become public on the map. Verifying tells the public an expert checked each report."));
    $("import-apply").hidden = !result.changes.length;
    $("import-dialog").showModal();
  }

  // ---------- Loading ----------
  async function load() {
    try {
      reports = await store.listAll();
    } catch (e) {
      console.error(e);
      toast("Couldn't load reports. Check your connection, then press Refresh.");
    }
  }
  async function loadPublicRecords() {
    const files = ["data/inat-utah.json", "data/gbif-utah.json"];
    const found = await Promise.all(files.map((f) => fetch(f).then((r) => r.json()).then((d) => d.records).catch(() => [])));
    publicRecords = found.flat();
  }
  async function refresh() {
    await load();
    renderList();
    renderDetail();
  }

  // ---------- Wiring ----------
  document.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => {
    tab = b.dataset.tab;
    document.querySelectorAll("[data-tab]").forEach((x) => x.setAttribute("aria-selected", String(x === b)));
    selected.clear(); currentId = null; shownLimit = PAGE_SIZE;
    $("detail").classList.remove("open");
    renderList(); renderDetail();
  }));
  // Tabs: left and right arrows move between them, as screen-reader users expect.
  document.querySelector("[role=tablist]").addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    const tabs = [...document.querySelectorAll("[data-tab]")];
    const at = tabs.indexOf(document.activeElement);
    if (at < 0) return;
    e.preventDefault();
    const next = tabs[(at + (e.key === "ArrowRight" ? 1 : -1) + tabs.length) % tabs.length];
    next.focus(); next.click();
    next.scrollIntoView({ block: "nearest", inline: "nearest" });
  });
  // On a narrow phone the tabs scroll sideways: fade the edge that has more tabs past it.
  const tabBar = document.querySelector(".rv-tabs");
  const fadeTabs = () => {
    const more = tabBar.scrollWidth - tabBar.clientWidth;
    tabBar.classList.toggle("more-right", more > 1 && tabBar.scrollLeft < more - 1);
    tabBar.classList.toggle("more-left", more > 1 && tabBar.scrollLeft > 1);
  };
  tabBar.addEventListener("scroll", fadeTabs, { passive: true });
  const tabSizes = new ResizeObserver(fadeTabs); // the bar, and each tab as its count changes
  [tabBar, ...tabBar.children].forEach((el) => tabSizes.observe(el));
  for (const id of ["search", "guess", "sort"]) $(id).addEventListener("input", () => { shownLimit = PAGE_SIZE; renderList(); renderDetail(); });
  $("more-btn").addEventListener("click", () => { shownLimit += PAGE_SIZE; renderList(); });
  $("select-all").addEventListener("change", (e) => {
    for (const r of visible().slice(0, shownLimit)) e.target.checked ? selected.add(r.id) : selected.delete(r.id);
    renderList();
  });
  $("bulk-clear").addEventListener("click", () => { selected.clear(); renderList(); });
  document.querySelectorAll("[data-bulk]").forEach((b) => b.addEventListener("click", () => decideSelected(b.dataset.bulk)));
  document.querySelectorAll("[data-act]").forEach((b) => b.addEventListener("click", () => decideCurrent(b.dataset.act)));
  $("skip-btn").addEventListener("click", () => step(1));
  $("delete-btn").addEventListener("click", () => { const r = current(); if (r) deleteForever([r]); });
  $("bulk-delete").addEventListener("click", () => deleteForever(visible().filter((r) => selected.has(r.id))));
  $("back-btn").addEventListener("click", closeDetail);
  window.addEventListener("popstate", () => $("detail").classList.remove("open"));
  $("note").addEventListener("input", () => { if (currentId) drafts.set(currentId, $("note").value); });
  for (const text of QUICK_NOTES) {
    const chip = el("button", { type: "button" }, text);
    chip.addEventListener("click", () => {
      const had = $("note").value.trim();
      $("note").value = (had ? had + " " : "") + text;
      $("note").dispatchEvent(new Event("input"));
    });
    $("quick-notes").append(chip);
  }
  $("refresh-btn").addEventListener("click", async () => { await refresh(); toast("Up to date."); });
  $("export-btn").addEventListener("click", exportSheet);
  $("dwc-btn").addEventListener("click", exportDarwinCore);
  $("import-btn").addEventListener("click", () => $("import-file").click());
  $("import-file").addEventListener("change", async (e) => {
    const file = e.target.files[0];
    e.target.value = ""; // so the same file can be chosen again
    await previewImport(file);
    renderList(); renderDetail();
  });
  $("import-apply").addEventListener("click", async () => {
    $("import-dialog").close();
    const changes = pendingImport;
    pendingImport = [];
    await apply(changes);
    renderList(); renderDetail();
  });
  $("import-cancel").addEventListener("click", () => { pendingImport = []; $("import-dialog").close(); });
  $("help-btn").addEventListener("click", () => $("help-dialog").showModal());
  $("toast-undo").addEventListener("click", undoLast);
  $("toast-close").addEventListener("click", () => ($("toast").hidden = true));

  document.addEventListener("keydown", (e) => {
    if ($("app").hidden || e.ctrlKey || e.metaKey || e.altKey || document.querySelector("dialog[open]")) return;
    const typing = e.target.matches("textarea, select, input:not([type=checkbox])");
    if (typing) { if (e.key === "Escape") e.target.blur(); return; }
    if (e.target.closest(".leaflet-container")) return; // arrows move the map there
    const key = e.key.toLowerCase();
    const decide = { v: "verified", r: "rejected", u: "unverified" }[key];
    if (decide) { if (!e.repeat) decideCurrent(decide); }  // holding a key must not decide many reports
    else if (key === "j" || e.key === "ArrowDown") step(1);
    else if (key === "k" || e.key === "ArrowUp") step(-1);
    else if (key === "x" && currentId) { selected.has(currentId) ? selected.delete(currentId) : selected.add(currentId); renderList(); }
    else if (key === "n") $("note").focus();
    else if (key === "/") $("search").focus();
    else return;
    e.preventDefault();
  });

  (async function start() {
    let member = null;
    try { member = await getMember(); } catch (e) { console.error(e); }
    if (!member || !member.isExpert) {
      $("gate-msg").textContent = !member ? "This page is for approved experts. Please sign in first."
        : member.roleError ? "We couldn't check your access just now. Reload the page to try again."
        : `You're signed in as ${member.email}, which isn't on the expert list. Ask a team admin to add it.`;
      $("gate-actions").hidden = !!member;
      return;
    }
    $("who").textContent = member.email;
    await Promise.all([load(), loadPublicRecords()]);
    $("gate").hidden = true;
    $("app").hidden = false;
    renderList();
    renderDetail();
  })();
})();
