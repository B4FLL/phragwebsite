// Member-editable content.
//   <p data-edit="some-key">   plain text anyone can read; members can edit it
//   <figure data-edit-img="some-key"><img alt=""></figure>   a photo members can replace
//   <li hidden><a data-edit-url="some-key">Name</a></li>   a link whose web address members can set
//     (an href in the HTML is the default; with no address the item is hidden from visitors)
//   <div data-grow="expert" data-grow-label="expert">   a list editors can add boxes to. Its last
//     child is the template: while editing, "+ Add another expert" copies it with the next number
//     (keys expert-6-name -> expert-7-name). Added boxes are saved like any other text, and an
//     added box left blank disappears when editing stops.
// Everyone sees saved edits. Signed-in editors also get an "Edit page" bar.
// Text is always written with textContent, never as HTML, so edits can't inject markup.
(function () {
  const { cfg, demo, sb, getMember } = window.phrag;
  const STORE_KEY = "phragContent";   // demo mode only
  const HISTORY_KEY = "phragContentHistory";   // demo mode only
  const FLASH_KEY = "phragCmsFlash";   // a message to show after the page reloads itself
  const BUCKET = "site-images";
  // These lists are rebuilt (collect) whenever a box is added or removed.
  let textEls = [], imgEls = [], urlEls = [];
  function collect() {
    textEls = [...document.querySelectorAll("[data-edit]")];
    imgEls = [...document.querySelectorAll("[data-edit-img]")];
    urlEls = [...document.querySelectorAll("[data-edit-url]")];
  }
  collect();
  if (!textEls.length && !imgEls.length && !urlEls.length) return;

  const original = {};      // key -> last saved value (text, or JSON string for photos)
  const pending = {};       // photo key -> { blob, alt } to upload, or null to remove
  const pendingUrls = {};   // link key -> new web address ("" removes it)
  const stamps = {};        // key -> updated_at when this page last read it (connected mode), to spot someone else's edits
  let editing = false;

  const norm = (s) => s.replace(/\s+/g, " ").trim();
  const parseImg = (v) => { try { const o = JSON.parse(v); return o && o.url ? o : null; } catch (e) { return null; } };
  // Only plain https:// addresses are accepted for links, so nobody can save a javascript: link.
  // Social links must also go to their own network (cms.sql refuses anything else, so a
  // compromised account can't point "Instagram" at a scam page).
  const SOCIAL = {
    "social-instagram": /^https:\/\/(www\.)?instagram\.com\//i,
    "social-facebook": /^https:\/\/(www\.|m\.)?facebook\.com\//i,
    "social-youtube": /^https:\/\/((www\.|m\.)?youtube\.com|youtu\.be)\//i,
    "social-tiktok": /^https:\/\/(www\.)?tiktok\.com\//i,
  };
  const safeLink = (u, key) =>
    typeof u === "string" && /^https:\/\/[^\s<>"']{3,500}$/i.test(u) && (!SOCIAL[key] || SOCIAL[key].test(u));
  // Photos: in demo mode a data: image from this browser; connected, only files the site itself
  // uploaded to the site-images bucket (same rule as cms.sql).
  const safeUrl = (u) =>
    typeof u === "string" &&
    (demo ? u.startsWith("data:image/")
      : !!cfg.supabaseUrl && u.startsWith(cfg.supabaseUrl + "/storage/v1/object/public/site-images/") &&
        /^[a-z0-9-]{1,64}-[0-9]{13}\.jpg$/.test(u.slice((cfg.supabaseUrl + "/storage/v1/object/public/site-images/").length)));

  // ---------- Reading and showing content ----------
  async function readContent() {
    if (demo) return JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
    const { data, error } = await sb.from("site_content").select("key,value,updated_at");
    if (error) throw error;
    data.forEach((r) => (stamps[r.key] = r.updated_at));
    return Object.fromEntries(data.map((r) => [r.key, r.value]));
  }

  // Remember when each key was last changed, so our own saves don't look like someone else's.
  async function refreshStamps(keys) {
    if (demo || !keys.length) return;
    try {
      const { data } = await sb.from("site_content").select("key,updated_at").in("key", keys);
      (data || []).forEach((r) => (stamps[r.key] = r.updated_at));
    } catch (e) { console.error(e); }
  }

  // Keys among `keys` that another editor changed after this page loaded them.
  async function changedByOthers(keys) {
    if (demo || !keys.length) return [];
    const { data, error } = await sb.from("site_content").select("key,updated_at").in("key", keys);
    if (error) throw error;
    return data.filter((r) => !stamps[r.key] || new Date(r.updated_at) > new Date(stamps[r.key])).map((r) => r.key);
  }

  function showImage(fig, o) {
    const img = fig.querySelector("img");
    if (o && safeUrl(o.url)) {
      img.src = o.url;
      img.alt = o.alt || "";
      fig.classList.add("has-image");
    } else {
      img.removeAttribute("src");
      fig.classList.remove("has-image");
    }
  }

  // Empty list items, and empty optional cards and sections, stay hidden from visitors. A block
  // marked data-optional shows once it has some text (a section heading alone doesn't count)
  // or a photo.
  // Text counts as filled in when it isn't blank; a box marked data-number also needs a number above 0.
  // Numbers look like 12, 1,200 or 100+ (save() refuses anything else).
  const NUMBER = /^(\d+|\d{1,3}(,\d{3})+)\+?$/;
  const filled = (e) => {
    const t = e.textContent.trim();
    if (!t) return false;
    return !e.hasAttribute("data-number") || (NUMBER.test(t) && Number(t.replace(/[,+]/g, "")) > 0);
  };
  function hideEmpty() {
    document.querySelectorAll("li[data-edit]").forEach((li) => {
      li.hidden = !editing && !li.textContent.trim();
    });
    for (const a of urlEls) {
      const li = a.closest("li") || a;
      li.hidden = !editing && !safeLink(a.getAttribute("href"), a.dataset.editUrl);
    }
    document.querySelectorAll("[data-optional]").forEach((box) => {
      const any = [...box.querySelectorAll("[data-edit]:not(h2)")].some(filled) ||
        !!box.querySelector(".slot.has-image");
      box.hidden = !editing && !any;
    });
    // Keep the section backgrounds alternating, whichever sections are showing.
    [...document.querySelectorAll("main > .section:not(.hero)")].filter((s) => !s.hidden)
      .forEach((s, i, all) => { if (all.length > 1) s.classList.toggle("alt", i % 2 === 1); });
  }

  // ---------- Lists that can grow ----------
  const MAX_ITEMS = 40; // most boxes one list can hold
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const KEY_ATTRS = ["data-edit", "data-edit-img", "data-edit-url"];
  const groups = [...document.querySelectorAll("[data-grow]")].map((box) => ({
    box,
    prefix: box.dataset.grow,
    label: box.dataset.growLabel || "box",
    re: new RegExp("^" + escapeRe(box.dataset.grow) + "-(\\d+)(?:-|$)"),
  }));
  const itemsOf = (g) => [...g.box.children];
  // The highest number any box in the list already uses (expert-6-name -> 6).
  function highest(g) {
    let top = 0;
    for (const item of itemsOf(g)) {
      for (const el of [item, ...item.querySelectorAll("*")]) {
        for (const a of KEY_ATTRS) {
          const m = el.hasAttribute(a) && g.re.exec(el.getAttribute(a));
          if (m) top = Math.max(top, Number(m[1]));
        }
      }
    }
    return top;
  }
  const isBlank = (item) =>
    ![item, ...item.querySelectorAll("[data-edit]")].some((e) => e.matches("[data-edit]") && e.textContent.trim()) &&
    !item.querySelector(".slot.has-image");

  // Adds one blank box at the end of a list, copied from its last box. Returns it, or null at the limit.
  function addItem(g) {
    const items = itemsOf(g);
    if (!items.length || items.length >= MAX_ITEMS) return null;
    const n = highest(g) + 1;
    const keyRe = new RegExp("^" + escapeRe(g.prefix) + "-\\d+");
    const item = items[items.length - 1].cloneNode(true);
    for (const el of [item, ...item.querySelectorAll("*")]) {
      for (const a of KEY_ATTRS) if (el.hasAttribute(a)) el.setAttribute(a, el.getAttribute(a).replace(keyRe, g.prefix + "-" + n));
      if (el.hasAttribute("data-edit")) {
        el.textContent = "";
        el.removeAttribute("contenteditable");
        // A prompt for editors, from the column heading when there is one (the comparison table).
        if (!el.dataset.hint && el.dataset.label) el.dataset.hint = el.dataset.label;
        if (!el.dataset.hint && el.matches("th")) {
          const table = g.box.closest("table");   // the new row isn't on the page yet, so ask the list
          const head = table && table.querySelector("thead th");
          el.dataset.hint = head ? head.textContent.trim() : "Name";
        }
      }
      if (el.hasAttribute("data-edit-img")) {
        el.classList.remove("has-image");
        const img = el.querySelector("img");
        if (img) { img.removeAttribute("src"); img.alt = ""; }
        el.querySelectorAll(".slot-remove").forEach((x) => x.remove());
        el.removeAttribute("tabindex");
        if (el.dataset.alt) el.dataset.alt = el.dataset.alt.replace(/\d+$/, String(n));
      }
    }
    item.removeAttribute("hidden");
    item.dataset.grown = "1";
    // A blank box stays hidden from visitors, like the ready-made blank ones.
    if (!item.matches("[data-edit]")) item.setAttribute("data-optional", "");
    g.box.appendChild(item);
    collect();
    // The box itself counts too: a source or bullet is a single <li data-edit>.
    for (const el of [item, ...item.querySelectorAll("[data-edit]")]) if (el.matches("[data-edit]")) original[el.dataset.edit] = "";
    for (const fig of item.querySelectorAll("[data-edit-img]")) original[fig.dataset.editImg] = "";
    wire();
    return item;
  }

  // Makes sure a list has a box for every saved number (a saved expert-8-name needs box 8 to show in).
  function growTo(content) {
    for (const g of groups) {
      let top = 0;
      for (const key of Object.keys(content)) {
        const m = g.re.exec(key);
        if (m) top = Math.max(top, Number(m[1]));
      }
      while (highest(g) < top && addItem(g)) { /* keep adding */ }
    }
  }

  // Once editing has stopped, boxes added this session that are still blank at the end of a list go away.
  function pruneGrown() {
    if (editing) return;
    let removed = false;
    for (const g of groups) {
      for (let last = itemsOf(g).pop(); last && last.dataset.grown && isBlank(last); last = itemsOf(g).pop()) {
        last.remove();
        removed = true;
      }
    }
    if (removed) collect();
  }

  function apply(content) {
    for (const el of textEls) {
      const key = el.dataset.edit;
      el.textContent = key in content ? content[key] : norm(el.textContent);
      original[key] = el.textContent;
    }
    pruneGrown();
    for (const fig of imgEls) {
      const key = fig.dataset.editImg;
      original[key] = content[key] || "";
      showImage(fig, parseImg(original[key]));
    }
    for (const a of urlEls) {
      const key = a.dataset.editUrl;
      // Like text: the address written in the HTML is the default until an editor saves one.
      // A saved empty address means an editor removed the link.
      const value = key in content ? content[key] : a.getAttribute("href");
      original[key] = safeLink(value, key) ? value : "";
      if (original[key]) a.href = original[key]; else a.removeAttribute("href");
    }
    hideEmpty();
  }

  // ---------- Saving ----------
  // newKeys: keys of boxes added in this editing session. They are inserted, never overwritten, so
  // two editors who both added "expert 7" can't replace each other's box (see save()).
  class TakenError extends Error { constructor() { super("box number already taken"); this.taken = true; } }
  async function writeContent(rows, newKeys = new Set()) {
    if (demo) {
      const all = JSON.parse(localStorage.getItem(STORE_KEY) || "{}");
      if (rows.some((r) => newKeys.has(r.key) && r.key in all)) throw new TakenError();
      rows.forEach((r) => (all[r.key] = r.value));
      localStorage.setItem(STORE_KEY, JSON.stringify(all));
      // Mirror the database trigger: every save is also kept as a history entry.
      const hist = JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]");
      rows.forEach((r) => hist.push({ id: Date.now() + Math.random(), key: r.key, value: r.value, changed_at: new Date().toISOString() }));
      localStorage.setItem(HISTORY_KEY, JSON.stringify(hist.slice(-200)));
      return;
    }
    const fresh = rows.filter((r) => newKeys.has(r.key)), rest = rows.filter((r) => !newKeys.has(r.key));
    if (fresh.length) {
      // One insert statement: all of the new boxes are saved, or (on a duplicate) none are.
      const { error } = await sb.from("site_content").insert(fresh);
      if (error && error.code === "23505") throw new TakenError();
      if (error) throw error;
    }
    if (rest.length) {
      const { error } = await sb.from("site_content").upsert(rest, { onConflict: "key" });
      if (error) throw error;
    }
  }

  // ---------- Two editors adding a box at the same time ----------
  // Each page numbers a new box as "the highest number I can see + 1", so two editors can both add
  // expert-7. Before saving, a new box whose number someone else has saved since is moved to the
  // next free number; both boxes are kept.
  const numberIn = (g, key) => { const m = g.re.exec(key); return m ? Number(m[1]) : null; };
  // Every key inside a box: the box itself and anything in it.
  const keysIn = (item) => [item, ...item.querySelectorAll("*")].flatMap((el) => KEY_ATTRS.filter((a) => el.hasAttribute(a)).map((a) => el.getAttribute(a)));
  async function savedNumbers(g) {
    let keys;
    if (demo) keys = Object.keys(JSON.parse(localStorage.getItem(STORE_KEY) || "{}"));
    else {
      const { data, error } = await sb.from("site_content").select("key").like("key", g.prefix + "-%");
      if (error) throw error;
      keys = data.map((r) => r.key);
    }
    return new Set(keys.map((k) => numberIn(g, k)).filter((n) => n !== null));
  }
  // Renames every key in `item` from number `from` to `to`, and moves anything waiting to be saved.
  function renumber(g, item, from, to) {
    const re = new RegExp("^" + escapeRe(g.prefix) + "-" + from + "(?=-|$)");
    const moved = {};
    for (const el of [item, ...item.querySelectorAll("*")]) {
      for (const a of KEY_ATTRS) {
        if (!el.hasAttribute(a)) continue;
        const oldKey = el.getAttribute(a), newKey = oldKey.replace(re, g.prefix + "-" + to);
        if (oldKey === newKey) continue;
        el.setAttribute(a, newKey);
        moved[oldKey] = newKey;
        for (const store of [original, pending, pendingUrls]) if (oldKey in store) { store[newKey] = store[oldKey]; delete store[oldKey]; }
      }
      if (el.hasAttribute("data-edit-img") && el.dataset.alt) el.dataset.alt = el.dataset.alt.replace(/\d+$/, String(to));
    }
    return moved;
  }
  // Moves this session's new boxes off numbers that are already saved. Returns old key -> new key.
  async function claimFreeNumbers() {
    const moved = {};
    for (const g of groups) {
      const fresh = itemsOf(g).filter((it) => it.dataset.fresh && !isBlank(it));   // blank new boxes are dropped anyway
      if (!fresh.length) continue;
      const taken = await savedNumbers(g);
      for (const it of itemsOf(g)) if (!it.dataset.fresh) for (const k of keysIn(it)) { const n = numberIn(g, k); if (n !== null) taken.add(n); }
      for (const it of fresh) {
        const n = keysIn(it).map((k) => numberIn(g, k)).find((x) => x !== null);
        if (n === undefined || !taken.has(n)) { if (n !== undefined) taken.add(n); continue; }
        const to = Math.max(...taken) + 1;
        Object.assign(moved, renumber(g, it, n, to));
        taken.add(to);
      }
    }
    if (Object.keys(moved).length) collect();
    return moved;
  }

  const toDataUrl = (blob) =>
    new Promise((res, rej) => {
      const r = new FileReader();
      r.onload = () => res(r.result);
      r.onerror = rej;
      r.readAsDataURL(blob);
    });

  async function uploadImage(key, blob) {
    if (demo) return toDataUrl(blob);
    const path = `${key}-${Date.now()}.jpg`;
    const { error } = await sb.storage.from(BUCKET).upload(path, blob, {
      contentType: "image/jpeg", cacheControl: "31536000",
    });
    if (error) throw error;
    return sb.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
  }

  // Re-draws the photo as a JPEG. Shrinks big phone photos and also drops hidden metadata
  // (such as GPS location) that cameras embed.
  async function shrink(file) {
    const bmp = await createImageBitmap(file);
    const maxW = demo ? 1000 : 1600;
    const scale = Math.min(1, maxW / bmp.width);
    const c = document.createElement("canvas");
    c.width = Math.round(bmp.width * scale);
    c.height = Math.round(bmp.height * scale);
    const ctx = c.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
    return new Promise((res) => c.toBlob(res, "image/jpeg", 0.82));
  }

  // ---------- Editing UI ----------
  const bar = document.createElement("div");
  bar.className = "cms-bar";
  bar.hidden = true;
  bar.setAttribute("role", "region");
  bar.setAttribute("aria-label", "Page editor");
  const status = document.createElement("span");
  status.className = "cms-status";
  status.setAttribute("role", "status");
  const mk = (label, cls, fn) => {
    const b = document.createElement("button");
    b.type = "button"; b.textContent = label; b.className = cls;
    b.addEventListener("click", fn);
    return b;
  };
  const editBtn = mk("Edit page", "cms-primary", () => startEditing());
  const saveBtn = mk("Save changes", "cms-primary", () => save());
  const cancelBtn = mk("Cancel", "", () => cancel());
  const historyBtn = mk("Previous versions", "", () => toggleHistory());
  const members = document.createElement("a");
  members.href = "login.html"; members.textContent = "My account";
  const historyBox = document.createElement("div");
  historyBox.className = "cms-history";
  historyBox.hidden = true;
  bar.append(editBtn, saveBtn, cancelBtn, historyBtn, status, members, historyBox);
  document.body.appendChild(bar);

  // Keep the bar from covering the footer: pad the page by the bar's current height
  // (it grows when the buttons wrap on a phone or the Previous versions list is open).
  function padForBar() {
    document.body.style.paddingBottom = bar.hidden ? "" : bar.offsetHeight + "px";
  }
  if (window.ResizeObserver) new ResizeObserver(padForBar).observe(bar);

  function setBar() {
    editBtn.hidden = editing;
    saveBtn.hidden = cancelBtn.hidden = !editing;
    historyBtn.hidden = editing;   // restoring while typing would overwrite unsaved edits
    if (editing) historyBox.hidden = true;
  }

  // ---------- Previous versions ----------
  // Lists earlier saved values of the text and photos on THIS page. Restoring saves that old
  // value as a new change, so it is itself kept in history and can be undone the same way.
  // Connected: content_history (members.sql) returns this page's keys with who saved each
  // version. Before that SQL is run, fall back to reading the table (newest 200 site-wide).
  async function readHistory(keys) {
    if (demo) return JSON.parse(localStorage.getItem(HISTORY_KEY) || "[]").reverse();
    const res = await sb.rpc("content_history", { p_keys: [...keys], p_prefixes: groups.map((g) => g.prefix), p_limit: 200 });
    if (!res.error) return res.data;
    if (!/content_history|PGRST202|42883/.test(res.error.message + res.error.code)) throw res.error;
    const { data, error } = await sb.from("site_content_history")
      .select("id,key,value,changed_at").order("changed_at", { ascending: false }).limit(200);
    if (error) throw error;
    return data;
  }

  const describe = (v) => {
    if (!v) return "(empty)";
    const o = parseImg(v);
    if (o) return "Photo: " + (o.alt || "no description");
    return v.length > 120 ? v.slice(0, 120) + "…" : v;
  };

  async function toggleHistory() {
    if (!historyBox.hidden) { historyBox.hidden = true; return; }
    historyBox.hidden = false;
    historyBox.textContent = "Loading…";
    try {
      const keys = new Set([...textEls.map((e) => e.dataset.edit), ...imgEls.map((f) => f.dataset.editImg), ...urlEls.map((a) => a.dataset.editUrl)]);
      const onThisPage = (key) => keys.has(key) || groups.some((g) => g.re.test(key));   // incl. removed added boxes
      // Skip entries that match what is shown now, and repeats of the same value.
      const seen = new Set();
      const items = (await readHistory(keys)).filter((r) => {
        const id = r.key + "\u0000" + r.value;
        if (!onThisPage(r.key) || r.value === (original[r.key] || "") || seen.has(id)) return false;
        seen.add(id);
        return true;
      }).slice(0, 15);
      historyBox.textContent = "";
      if (!items.length) { historyBox.textContent = "No earlier versions of anything on this page yet."; return; }
      for (const r of items) {
        const row = document.createElement("div");
        row.className = "cms-history-row";
        const text = document.createElement("span");
        const who = r.changed_by_email ? ` · by ${r.changed_by_email}` : "";
        text.textContent = `${new Date(r.changed_at).toLocaleString()}${who} · ${r.key}: ${describe(r.value)}`;
        const b = mk("Restore", "cms-primary", async () => {
          b.disabled = true;
          try {
            await writeContent([{ key: r.key, value: r.value }]);
            await refreshStamps([r.key]);
            growTo({ [r.key]: r.value });   // a removed added box comes back first
            apply({ ...original, [r.key]: r.value });
            status.textContent = "Restored.";
            historyBox.hidden = true;
          } catch (err) {
            console.error(err);
            b.disabled = false;
            status.textContent = "Couldn't restore. Check your connection and that you're still signed in.";
          }
        });
        row.append(text, b);
        historyBox.appendChild(row);
      }
    } catch (err) {
      console.error(err);
      historyBox.textContent = "Couldn't load earlier versions.";
    }
  }

  // Turns the editing controls on for everything inside `root` (the whole page, or one new box).
  function makeEditable(root) {
    for (const el of root.querySelectorAll("[data-edit]")) { el.contentEditable = "true"; el.spellcheck = true; }
    if (root.matches("[data-edit]")) { root.contentEditable = "true"; root.spellcheck = true; }
    for (const fig of root.querySelectorAll("[data-edit-img]")) {
      if (!fig.querySelector(".slot-remove")) {
        const x = document.createElement("button");
        x.type = "button"; x.className = "slot-remove"; x.textContent = "Remove photo";
        x.addEventListener("click", (e) => { e.stopPropagation(); removePhoto(fig); });
        fig.appendChild(x);
      }
      fig.tabIndex = 0;
      labelPhotoBox(fig);
    }
    for (const a of root.querySelectorAll("[data-edit-url]")) { a.tabIndex = 0; a.title = "Click to set the web address"; }
  }

  // While editing, a photo box acts as a button: tell screen readers so, and what pressing it does.
  function labelPhotoBox(fig) {
    fig.setAttribute("role", "button");
    const what = fig.classList.contains("has-image") ? "Change photo" : "Add a photo";
    const img = fig.querySelector("img");
    const about = (fig.classList.contains("has-image") && img && img.alt) || fig.dataset.alt || "";
    fig.setAttribute("aria-label", about ? `${what}: ${about}` : what);
  }

  // Instructions for what this page actually has (some pages only have the footer's social links).
  function editHelp() {
    const phone = window.matchMedia("(max-width: 600px)").matches;
    const parts = [];
    if (textEls.length) parts.push(phone ? "dashed text" : "any dashed text to edit it");
    if (imgEls.length) parts.push(phone ? "a photo box" : "a photo box to add a photo");
    if (urlEls.length) parts.push(phone ? "a social link" : "a social link name to set its address");
    let msg = (phone ? "Tap " : "Click ") + parts.join(parts.length > 2 ? ", " : " or ").replace(/, ([^,]*)$/, ", or $1") + (phone ? " to edit." : ".");
    if (groups.length && !phone) msg += " Use the + Add another buttons for more boxes.";
    return msg;
  }

  function startEditing() {
    // A translated page shows Google's words, not the English text, so saving would overwrite
    // the English with the translation. Editing happens in English only (translate.js).
    const tr = window.phragTranslate;
    if (tr && tr.active()) {
      status.textContent = "Switch the language back to English to edit the page. ";
      status.appendChild(mk("Switch to English", "cms-primary", () => tr.reset()));
      return;
    }
    editing = true;
    document.body.classList.add("editing");
    makeEditable(document.body);
    hideEmpty();
    status.textContent = editHelp();
    setBar();
    window.addEventListener("beforeunload", warnUnsaved);
  }

  // "+ Add another ..." under each list that can grow. Shown only while editing (styles.css).
  for (const g of groups) {
    const btn = mk(`+ Add another ${g.label}`, "cms-add", () => {
      const item = addItem(g);
      if (!item) { status.textContent = `This list is full (${MAX_ITEMS} boxes at most).`; return; }
      item.dataset.fresh = "1";   // new this session: its number is checked again when saving
      makeEditable(item);
      hideEmpty();
      status.textContent = `New ${g.label} box added. Fill it in, then press Save changes. A box left blank disappears.`;
      item.scrollIntoView({ block: "nearest" });
      const first = item.matches("[data-edit]") ? item : item.querySelector("[data-edit]");
      if (first) first.focus();
    });
    (g.box.closest("table") || g.box).after(btn);
  }

  function stopEditing() {
    editing = false;
    document.body.classList.remove("editing");
    for (const el of textEls) el.removeAttribute("contenteditable");
    for (const k of Object.keys(pending)) delete pending[k];
    for (const k of Object.keys(pendingUrls)) delete pendingUrls[k];
    for (const a of urlEls) { a.removeAttribute("tabindex"); a.removeAttribute("title"); }
    for (const fig of imgEls) { fig.removeAttribute("tabindex"); fig.removeAttribute("role"); fig.removeAttribute("aria-label"); }
    window.removeEventListener("beforeunload", warnUnsaved);
    hideEmpty();
    setBar();
  }

  function isDirty() {
    return Object.keys(pending).length > 0 || Object.keys(pendingUrls).length > 0 ||
      textEls.some((el) => norm(el.textContent) !== original[el.dataset.edit]);
  }
  function warnUnsaved(e) { if (isDirty()) { e.preventDefault(); e.returnValue = ""; } }

  function cancel() {
    if (isDirty() && !confirm("Throw away your unsaved changes?")) return;
    stopEditing();
    apply(Object.fromEntries(Object.entries(original)));
    status.textContent = "";
  }

  async function save() {
    const notNumber = textEls.find((el) => el.hasAttribute("data-number") && el.textContent.trim() && !NUMBER.test(el.textContent.trim()));
    if (notNumber) {
      status.textContent = `"${notNumber.textContent.trim().slice(0, 20)}" isn't a number. Type digits only (like 12, 1,200 or 100+), or leave it blank to hide it.`;
      notNumber.focus();
      return;
    }
    saveBtn.disabled = true;
    status.textContent = "Saving…";
    try {
      // Two editors can have the page open at once. If someone saved one of the things we are
      // about to change since we loaded it, ask before overwriting (their version stays in Previous versions).
      const touched = [
        ...textEls.filter((el) => norm(el.textContent) !== original[el.dataset.edit]).map((el) => el.dataset.edit),
        ...Object.keys(pending), ...Object.keys(pendingUrls),
      ];
      const freshKeys = () => new Set([...document.querySelectorAll("[data-fresh]")].flatMap(keysIn));
      // New boxes can't clash with an edit; a number someone else took is handled below.
      const clash = await changedByOthers(touched.filter((k) => !freshKeys().has(k)));
      if (clash.length && !confirm(`Someone else changed ${clash.length} of these items since you opened the page (${clash.slice(0, 5).join(", ")}${clash.length > 5 ? ", …" : ""}).\n\nSave anyway and replace their version? (Theirs stays in Previous versions.)\n\nCancel keeps your edits so you can copy them, then reload the page to see theirs.`)) {
        status.textContent = "Not saved: someone else edited this page first.";
        return;
      }
      const rows = [];
      for (const el of textEls) {
        const key = el.dataset.edit, value = norm(el.textContent);
        if (value !== original[key]) rows.push({ key, value });
      }
      for (const [key, p] of Object.entries(pending)) {
        if (!p) { rows.push({ key, value: "" }); continue; }
        const url = await uploadImage(key, p.blob);
        rows.push({ key, value: JSON.stringify({ url, alt: p.alt }) });
      }
      for (const [key, value] of Object.entries(pendingUrls)) rows.push({ key, value });
      let renumbered = false;
      for (let attempt = 1; rows.length; attempt++) {
        const moved = await claimFreeNumbers();
        if (Object.keys(moved).length) { renumbered = true; rows.forEach((r) => { if (moved[r.key]) r.key = moved[r.key]; }); }
        try { await writeContent(rows, freshKeys()); break; }
        catch (err) { if (!err.taken || attempt >= 3) throw err; /* someone saved the same number just now: go round again */ }
      }
      if (rows.length) await refreshStamps(rows.map((r) => r.key));
      document.querySelectorAll("[data-fresh]").forEach((it) => delete it.dataset.fresh);
      if (renumbered) {
        // The other editor's box belongs between ours and the boxes before it: reload to show both in order.
        try { sessionStorage.setItem(FLASH_KEY, "Saved. Another editor added a box to the same list at the same time, so yours got the next number. Both are kept."); } catch (e) {}
        stopEditing();
        location.reload();
        return;
      }
      const saved = Object.fromEntries(Object.entries(original));
      rows.forEach((r) => (saved[r.key] = r.value));
      stopEditing();
      apply(saved);
      status.textContent = rows.length ? "Saved." : "Nothing changed.";
    } catch (err) {
      console.error(err);
      // The database's own refusals (cms.sql: wrong network for a social link, too many saves in an
      // hour, a photo not uploaded through the site) are written for people, so show them as-is.
      const said = err && /^(That link|You've saved|Photos must|A saved item)/.test(err.message || "") ? err.message + " " : "";
      status.textContent = said || "Couldn't save. Check your connection and that you're still signed in, then try again.";
    } finally {
      saveBtn.disabled = false;
    }
  }

  // Photos
  function pickPhoto(fig) {
    const input = document.createElement("input");
    input.type = "file";
    input.accept = "image/jpeg,image/png,image/webp";
    input.addEventListener("change", async () => {
      const file = input.files[0];
      if (!file) return;
      if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { status.textContent = "Please choose a JPG, PNG or WebP photo."; return; }
      if (file.size > 25 * 1024 * 1024) { status.textContent = "That photo is too large (over 25 MB)."; return; }
      let alt = prompt("Describe this photo for people who can't see it (a short sentence):", fig.dataset.alt || "");
      if (alt === null) return;
      // A blank description leaves screen-reader users with nothing: ask once more before accepting it.
      if (!alt.trim()) {
        alt = prompt("A description helps people who use screen readers know what the photo shows. " +
          "For example: \"Our team testing a GPS collar on a cow\". Add one, or leave it blank to skip:", "");
        if (alt === null) return;
      }
      try {
        const blob = await shrink(file);
        pending[fig.dataset.editImg] = { blob, alt: alt.trim().slice(0, 300) };
        const img = fig.querySelector("img");
        img.src = URL.createObjectURL(blob);
        img.alt = alt;
        fig.classList.add("has-image");
        labelPhotoBox(fig);
        status.textContent = alt.trim()
          ? "Photo ready. Press Save changes to publish it."
          : "Photo ready, with no description. Choose it again to add one, or press Save changes to publish it.";
      } catch (e) {
        console.error(e);
        status.textContent = "Couldn't read that photo. Try a different one.";
      }
    });
    input.click();
  }

  function removePhoto(fig) {
    pending[fig.dataset.editImg] = null;
    showImage(fig, null);
    labelPhotoBox(fig);
    status.textContent = "Photo removed. Press Save changes to publish.";
  }

  // Wires a photo box or link the first time it's seen (boxes added later are wired too).
  const wired = new WeakSet();
  function wire() {
    for (const fig of imgEls) {
      if (wired.has(fig)) continue;
      wired.add(fig);
      fig.addEventListener("click", () => { if (editing) pickPhoto(fig); });
      fig.addEventListener("keydown", (e) => {
        if (editing && e.target === fig && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); pickPhoto(fig); }
      });
    }
    for (const a of urlEls) {
      if (wired.has(a)) continue;
      wired.add(a);
      a.addEventListener("click", (e) => { if (editing) { e.preventDefault(); editLink(a); } });
      a.addEventListener("keydown", (e) => { if (editing && e.key === "Enter") { e.preventDefault(); editLink(a); } });
    }
  }

  // Links: while editing, clicking one asks for its web address instead of following it.
  function editLink(a) {
    const key = a.dataset.editUrl;
    const now = key in pendingUrls ? pendingUrls[key] : original[key];
    const v = prompt(`Web address for ${a.textContent} (starts with https://). Leave empty to hide this link:`, now || "https://");
    if (v === null) return;
    const url = v.trim();
    if (url && !safeLink(url, key)) {
      status.textContent = SOCIAL[key] && safeLink(url)
        ? `That link must go to ${a.textContent} itself, for example https://www.${key.slice(7)}.com/...`
        : "That address must start with https:// and have no spaces.";
      return;
    }
    if (url === original[key]) delete pendingUrls[key]; else pendingUrls[key] = url;
    if (url) a.href = url; else a.removeAttribute("href");
    status.textContent = "Press Save changes to publish the link.";
  }
  wire();

  // Clearing a box with the keyboard can leave a stray <br>, which hides its "(empty)" hint.
  document.addEventListener("input", (e) => {
    if (editing && e.target.matches && e.target.matches("[data-edit]") && !e.target.textContent.trim() && e.target.innerHTML !== "") e.target.innerHTML = "";
  });

  // Keep every text slot to plain text on one paragraph.
  document.addEventListener("keydown", (e) => {
    if (!editing || !e.target.matches || !e.target.matches("[data-edit]")) return;
    if (e.key === "Enter") e.preventDefault();
    if ((e.ctrlKey || e.metaKey) && /^[biu]$/i.test(e.key)) e.preventDefault();
  });
  document.addEventListener("paste", (e) => {
    if (!editing || !e.target.matches || !e.target.matches("[data-edit]")) return;
    e.preventDefault();
    document.execCommand("insertText", false, norm(e.clipboardData.getData("text/plain")));
  });
  document.addEventListener("drop", (e) => {
    if (editing && e.target.matches && e.target.matches("[data-edit]")) e.preventDefault();
  });

  // For translate.js: switching language reloads the page, so it asks first when there are unsaved edits.
  window.phragEditor = {
    hasUnsavedChanges: () => editing && isDirty(),
    discardChanges: () => window.removeEventListener("beforeunload", warnUnsaved),
  };

  window.addEventListener("phrag:member-changed", async () => {
    let member = null;
    try { member = await getMember(); } catch (e) { console.error(e); }
    if (member && member.isEditor) { bar.hidden = false; setBar(); return; }
    if (editing) stopEditing();
    bar.hidden = true;
    padForBar();
  });

  // ---------- Start up ----------
  (async function init() {
    let content = {};
    try { content = await readContent(); } catch (e) { console.error(e); }
    growTo(content);
    apply(content);
    try {
      const member = await getMember();
      if (member && member.isEditor) {
        bar.hidden = false; setBar();
        try { const flash = sessionStorage.getItem(FLASH_KEY); if (flash) { status.textContent = flash; sessionStorage.removeItem(FLASH_KEY); } } catch (e) {}
      }
      else if (member && member.roleError) {
        // Signed in, but the access check itself failed. Say so rather than hiding editing silently.
        bar.hidden = false;
        editBtn.hidden = saveBtn.hidden = cancelBtn.hidden = historyBtn.hidden = true;
        status.textContent = "Couldn't check your editor access.";
        bar.insertBefore(mk("Try again", "cms-primary", () => location.reload()), members);
      }
    } catch (e) { console.error(e); }
  })();
})();
