// Language picker: translates everything on the page with the Google Translate website widget.
// Google translates the page as it is shown, so it covers the starting text in the HTML, the text
// editors saved through Edit page (cms.js writes it into the page) and the text our scripts add
// later (map popups, buttons, messages); the widget keeps translating anything added afterwards.
//
// The choice is kept in the "googtrans" cookie ("/en/es" means English to Spanish), which the
// widget reads on every page, so it carries across the site. Google's script is loaded only when a
// language other than English is chosen: English visitors never contact Google (see privacy.html).
//
// While a translation is on, cms.js refuses to start editing (window.phragTranslate.active()),
// because the translated words would otherwise be saved as the English text.
//
// To add or remove a language, edit LANGS: [Google's code, name in that language, English name].
// Codes are Google's (Hebrew is "iw", not "he").
// Load after script.js on every page. Doesn't need auth.js.
(function () {
  const LANGS = [
    ["en", "English", "English"],
    ["es", "Español", "Spanish"],
    // Languages many Utah families speak at home (after Spanish), so they come first.
    ["vi", "Tiếng Việt", "Vietnamese"],
    ["ko", "한국어", "Korean"],
    ["sm", "Gagana Sāmoa", "Samoan"],
    ["to", "Lea faka-Tonga", "Tongan"],
    ["ta", "தமிழ்", "Tamil"],
    ["te", "తెలుగు", "Telugu"],
    ["hi", "हिन्दी", "Hindi"],
    ["zh-CN", "中文 (简体)", "Chinese (Mandarin)"],
    ["ar", "العربية", "Arabic"],
    ["iw", "עברית", "Hebrew"],
    ["ru", "Русский", "Russian"],
    ["fr", "Français", "French"],
    ["de", "Deutsch", "German"],
    ["it", "Italiano", "Italian"],
    ["pt", "Português", "Portuguese"],
    ["nl", "Nederlands", "Dutch"],
    ["pl", "Polski", "Polish"],
    ["uk", "Українська", "Ukrainian"],
    ["el", "Ελληνικά", "Greek"],
    ["sv", "Svenska", "Swedish"],
    ["no", "Norsk", "Norwegian"],
    ["da", "Dansk", "Danish"],
    ["fi", "Suomi", "Finnish"],
    ["ro", "Română", "Romanian"],
    ["cs", "Čeština", "Czech"],
    ["sk", "Slovenčina", "Slovak"],
    ["hu", "Magyar", "Hungarian"],
    ["bg", "Български", "Bulgarian"],
    ["hr", "Hrvatski", "Croatian"],
    ["sr", "Српски", "Serbian"],
    ["sl", "Slovenščina", "Slovenian"],
    ["lt", "Lietuvių", "Lithuanian"],
    ["lv", "Latviešu", "Latvian"],
    ["et", "Eesti", "Estonian"],
    ["ga", "Gaeilge", "Irish"],
  ];
  const RTL = ["ar", "iw"];
  const codes = LANGS.map((l) => l[0]);

  // The language in the cookie, or "en" when there is none (or it isn't one of ours).
  function current() {
    const m = document.cookie.match(/(?:^|;\s*)googtrans=([^;]*)/);
    const code = m ? decodeURIComponent(m[1]).split("/").pop() : "en";
    return codes.includes(code) ? code : "en";
  }

  // Google sometimes sets the cookie for the whole domain too, so clear both copies.
  function setCookie(value) {
    const expires = value ? "" : "; expires=Thu, 01 Jan 1970 00:00:00 GMT";
    const v = "googtrans=" + (value || "") + "; path=/" + expires;
    document.cookie = v;
    if (!value) document.cookie = v + "; domain=" + location.hostname;
    if (!value) document.cookie = v + "; domain=." + location.hostname;
  }

  function choose(code) {
    if (code === current()) return;
    // Unsaved page edits (cms.js) would be lost by the reload. Ask here, before anything changes,
    // so choosing to stay keeps both the edits and the current language.
    const editor = window.phragEditor;
    if (editor && editor.hasUnsavedChanges()) {
      if (!confirm("You have unsaved changes on this page. Switch language and lose them?")) return;
      editor.discardChanges();
    }
    setCookie(code === "en" ? "" : "/en/" + code);
    location.reload();
  }

  const lang = current();
  window.phragTranslate = { active: () => lang !== "en", reset: () => choose("en") };

  // The picker, at the end of the menu (before the Sign in button): a button showing the current
  // language that opens a card with a search box and every language, in its own name and English.
  const ICON_GLOBE = '<svg viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9M12 3c-2.5 2.6-3.8 5.6-3.8 9s1.3 6.4 3.8 9"/></svg>';
  const ICON_CHEVRON = '<svg class="lang-chev" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
  const htmlLang = (code) => (code === "iw" ? "he" : code);
  const plain = (t) => t.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();   // "Español" -> "espanol"
  const nav = document.querySelector(".site-nav");
  if (nav) {
    const wrap = document.createElement("div");
    wrap.className = "lang-menu notranslate";
    wrap.setAttribute("translate", "no");

    const toggle = document.createElement("button");
    toggle.type = "button";
    toggle.className = "lang-toggle";
    toggle.setAttribute("aria-expanded", "false");
    toggle.setAttribute("aria-controls", "lang-panel");
    toggle.title = "Translate this site";
    const label = document.createElement("span");
    label.className = "lang-label";
    label.textContent = LANGS.find((l) => l[0] === lang)[1];
    label.lang = htmlLang(lang);
    toggle.innerHTML = ICON_GLOBE;
    toggle.append(label);
    toggle.insertAdjacentHTML("beforeend", ICON_CHEVRON);
    toggle.setAttribute("aria-label", "Language: " + LANGS.find((l) => l[0] === lang)[2]);

    const panel = document.createElement("div");
    panel.id = "lang-panel";
    panel.className = "lang-panel";
    panel.hidden = true;
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-label", "Choose a language");
    const search = document.createElement("input");
    search.type = "search";
    search.className = "lang-search";
    search.placeholder = "Search languages";
    search.setAttribute("aria-label", "Search languages");
    search.autocomplete = "off";
    search.dir = "auto";
    const list = document.createElement("ul");
    list.className = "lang-list";
    const empty = document.createElement("p");
    empty.className = "lang-empty";
    empty.textContent = "No language found.";
    empty.hidden = true;
    const note = document.createElement("p");
    note.className = "lang-note";
    note.textContent = "Translated automatically by Google, so wording may not be perfect.";
    note.dir = empty.dir = "auto";   // English sentences, even on a right-to-left page

    const items = LANGS.map(([code, native, english]) => {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.dataset.lang = code;
      if (code === lang) b.setAttribute("aria-current", "true");
      const n = document.createElement("span");
      n.className = "lang-native"; n.textContent = native; n.lang = htmlLang(code);
      const e = document.createElement("span");
      e.className = "lang-en"; e.textContent = english;
      b.append(n, e);
      b.addEventListener("click", () => choose(code));
      li.appendChild(b);
      list.appendChild(li);
      return { li, b, text: plain(native + " " + english + " " + code) };
    });

    const visible = () => items.filter((i) => !i.li.hidden).map((i) => i.b);
    search.addEventListener("input", () => {
      const q = plain(search.value.trim());
      for (const i of items) i.li.hidden = !!q && !i.text.includes(q);
      empty.hidden = visible().length > 0;
    });

    function open() {
      panel.hidden = false;
      toggle.setAttribute("aria-expanded", "true");
      search.value = "";
      search.dispatchEvent(new Event("input"));
      // On a phone the menu is a column, so the card opens in place; don't pop the keyboard up.
      if (window.matchMedia("(min-width: 941px)").matches) search.focus();
      else (items.find((i) => i.b.hasAttribute("aria-current")) || items[0]).b.focus();
    }
    function close(focusToggle) {
      if (panel.hidden) return;
      panel.hidden = true;
      toggle.setAttribute("aria-expanded", "false");
      if (focusToggle) toggle.focus();
    }
    toggle.addEventListener("click", () => (panel.hidden ? open() : close(false)));
    document.addEventListener("click", (e) => { if (!wrap.contains(e.target)) close(false); });
    wrap.addEventListener("focusout", (e) => { if (e.relatedTarget && !wrap.contains(e.relatedTarget)) close(false); });

    // Keyboard: Enter in the search picks the first match, arrows move through the list,
    // Escape closes the card (and only the card, not the phone menu around it).
    panel.addEventListener("keydown", (e) => {
      const btns = visible();
      const at = btns.indexOf(document.activeElement);
      if (e.key === "Escape") { e.stopPropagation(); close(true); }
      else if (e.key === "Enter" && e.target === search && btns.length) { e.preventDefault(); btns[0].click(); }
      else if (e.key === "ArrowDown" && btns.length) { e.preventDefault(); btns[Math.min(at + 1, btns.length - 1)].focus(); }
      else if (e.key === "ArrowUp" && btns.length) { e.preventDefault(); if (at <= 0) search.focus(); else btns[at - 1].focus(); }
    });

    panel.append(search, list, empty, note);
    wrap.append(toggle, panel);
    nav.insertBefore(wrap, nav.querySelector(".nav-account"));
  }

  if (lang === "en") return;

  const inner = document.querySelector(".header-inner");
  function fitMenu() {
    if (!inner) return;
    const root = document.documentElement;
    root.classList.remove("nav-tight");
    if (window.matchMedia("(min-width: 941px)").matches && inner.scrollWidth > inner.clientWidth + 1) root.classList.add("nav-tight");
  }
  // Google changes the words after load (and the menu with them), so check again when it does.
  let fitTimer = null;
  const refit = () => { clearTimeout(fitTimer); fitTimer = setTimeout(fitMenu, 150); };
  window.addEventListener("resize", refit);
  if (inner) new MutationObserver(refit).observe(inner, { subtree: true, characterData: true, childList: true });

  // Right-to-left languages: flip the page, but keep maps and the editor bar left-to-right so
  // their controls stay where they belong (styles.css).
  if (RTL.includes(lang)) document.documentElement.dir = "rtl";

  // Names Google would otherwise translate word by word ("la Primera Liga LEGO"). Editors' text is
  // plain text, so it can't carry translate="no" itself: wrap the names here, including in text
  // the editor code puts on the page later. Editing is off while a translation is on (cms.js),
  // so these wrappers are never saved.
  // The spaces around a name go inside its wrapper too: Google drops a space at the edge of
  // translated text, which ran the name into the next word ("LEAGUEPROYECTO").
  const NAMES = / ?(?:FIRST LEGO League|Phragmites australis) ?/g;
  function keepNames(node) {
    if (node.nodeType === 1) { node.childNodes.forEach(keepNames); return; }
    if (node.nodeType !== 3 || !NAMES.test(node.data)) return;
    NAMES.lastIndex = 0;
    const parent = node.parentElement;
    if (!parent || parent.closest('[translate="no"], .notranslate, script, style, textarea, [contenteditable="true"]')) return;
    const frag = document.createDocumentFragment();
    let last = 0;
    for (const m of node.data.matchAll(NAMES)) {
      frag.append(node.data.slice(last, m.index));
      const keep = document.createElement("span");
      keep.setAttribute("translate", "no");
      keep.className = "notranslate";
      keep.textContent = m[0];
      frag.append(keep);
      last = m.index + m[0].length;
    }
    frag.append(node.data.slice(last));
    node.replaceWith(frag);
  }
  keepNames(document.body);
  new MutationObserver((list) => {
    for (const m of list) {
      if (m.type === "characterData") keepNames(m.target);
      else m.addedNodes.forEach(keepNames);
    }
  }).observe(document.body, { subtree: true, childList: true, characterData: true });

  const box = document.createElement("div");
  box.id = "google-translate";
  box.hidden = true;
  document.body.appendChild(box);
  window.phragTranslateInit = function () {
    new google.translate.TranslateElement({
      pageLanguage: "en",
      includedLanguages: codes.filter((c) => c !== "en").join(","),
      autoDisplay: false,
    }, "google-translate");
  };
  const s = document.createElement("script");
  s.src = "https://translate.google.com/translate_a/element.js?cb=phragTranslateInit";
  s.async = true;
  s.onerror = () => console.warn("Google Translate couldn't load; showing the page in English.");
  document.body.appendChild(s);
})();
