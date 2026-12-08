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
// To add or remove a language, edit LANGS. Codes are Google's (Hebrew is "iw", not "he").
// Load after script.js on every page. Doesn't need auth.js.
(function () {
  const LANGS = [
    ["en", "English"],
    ["es", "Español"],
    ["ta", "தமிழ்"],
    ["te", "తెలుగు"],
    ["hi", "हिन्दी"],
    ["zh-CN", "中文 (简体)"],
    ["ar", "العربية"],
    ["iw", "עברית"],
    ["ru", "Русский"],
    ["fr", "Français"],
    ["de", "Deutsch"],
    ["it", "Italiano"],
    ["pt", "Português"],
    ["nl", "Nederlands"],
    ["pl", "Polski"],
    ["uk", "Українська"],
    ["el", "Ελληνικά"],
    ["sv", "Svenska"],
    ["no", "Norsk"],
    ["da", "Dansk"],
    ["fi", "Suomi"],
    ["ro", "Română"],
    ["cs", "Čeština"],
    ["sk", "Slovenčina"],
    ["hu", "Magyar"],
    ["bg", "Български"],
    ["hr", "Hrvatski"],
    ["sr", "Српски"],
    ["sl", "Slovenščina"],
    ["lt", "Lietuvių"],
    ["lv", "Latviešu"],
    ["et", "Eesti"],
    ["ga", "Gaeilge"],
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
    setCookie(code === "en" ? "" : "/en/" + code);
    location.reload();
  }

  const lang = current();
  window.phragTranslate = { active: () => lang !== "en", reset: () => choose("en") };

  // The picker, at the end of the menu (before the Sign in button).
  const nav = document.querySelector(".site-nav");
  if (nav) {
    const select = document.createElement("select");
    select.className = "nav-lang notranslate";
    select.setAttribute("translate", "no");
    select.setAttribute("aria-label", "Language");
    select.title = "Language";
    for (const [code, name] of LANGS) {
      const o = document.createElement("option");
      o.value = code; o.textContent = name; o.lang = code === "iw" ? "he" : code;
      select.appendChild(o);
    }
    select.value = lang;
    select.addEventListener("change", () => choose(select.value));
    nav.insertBefore(select, nav.querySelector(".nav-account"));
  }

  if (lang === "en") return;

  // Right-to-left languages: flip the page, but keep maps and the editor bar left-to-right so
  // their controls stay where they belong (styles.css).
  if (RTL.includes(lang)) document.documentElement.dir = "rtl";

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
