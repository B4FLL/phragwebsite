// Text check before anything is posted: rude or hurtful words, email addresses, phone numbers,
// links to other sites, and long runs of the same character. Returns a short reason or null.
//
// The database runs the same rules (text_flag() in supabase/auto-moderation.sql) and holds
// flagged captions, comments and notes for a moderator. This copy only warns the person before
// they send, and does the job in demo mode. Keep the two in step: tests/auto-moderation.check.js
// runs the same sentences through both and compares the word lists.
//
// The words are stored base64-encoded so the list isn't readable at a glance in this public
// repo. A "*" at the end means "and longer words that start with it". To see the list, run
// atob() on each one in the browser console.
(function () {
  const WORDS = [
    "ZnVjayo=", "bW90aGVyZnVjayo=", "ZmNr", "ZnVrKg==", "ZnVxKg==", "c2hpdA==", "c2hpdHM=", "c2hpdHR5",
    "c2hpdGhlYWQq", "YnVsbHNoaXQq", "aG9yc2VzaGl0", "Yml0Y2gq", "YmFzdGFyZCo=", "YXNzaG9sZSo=", "YXNz", "amFja2Fzcyo=",
    "ZHVtYmFzcyo=", "Y3VudCo=", "dHdhdCo=", "d2Fua2VyKg==", "Y29jaw==", "Y29ja3M=", "Y29ja3N1Y2tlcio=", "ZGlja2hlYWQq",
    "cHVzc3k=", "cG9ybio=", "bnVkZQ==", "bnVkZXM=", "c2V4", "c2V4eQ==", "Ym9vYio=", "dGl0cw==",
    "dGl0dGllcw==", "cGVuaXMq", "dmFnaW5hKg==", "ZGlsZG8q", "Y3Vt", "aG9ybnk=", "bWlsZg==", "aGVudGFp",
    "eHh4", "b25seWZhbnM=", "Ymxvd2pvYio=", "aGFuZGpvYio=", "aml6eio=", "c2x1dCo=", "d2hvcmUq", "cmFwZQ==",
    "cmFwZWQ=", "cmFwaXN0Kg==", "a3lz", "bmlnZ2VyKg==", "bmlnZ2Eq", "ZmFnZ290Kg==", "ZmFn", "ZmFncw==",
    "cmV0YXJkKg==", "dHJhbm55", "Y2hpbms=", "Y2hpbmtz", "c3BpYw==", "c3BpY3M=", "a2lrZQ==", "a2lrZXM=",
    "d2V0YmFjayo=", "YmVhbmVyKg==", "Z29vayo=", "bmF6aQ==", "bmF6aXM=",
  ].map((w) => atob(w));

  // Sites that are fine to link to: government and school sites, iNaturalist, GBIF and this site.
  const OK_HOST = /(^|\.)(gov|edu)$|(^|\.)(inaturalist\.org|gbif\.org|b4fll\.github\.io)$/;
  const BARE_HOST = /\b(?:[a-z0-9-]+\.)+(?:com|net|org|io|co|gg|xyz|me|ly|info|biz|app|dev|link|site|online|top|tv|ru|cn|tk|to|gl|be|us|uk|ca|edu|gov|live|shop|store|club|fun)\b/g;

  // "fuuuuck" -> "fuck" and "fuuck": runs of 3 or more of a letter, squeezed to 1 and to 2.
  const variants = (tok) => [tok, tok.replace(/([a-z])\1{2,}/g, "$1"), tok.replace(/([a-z])\1{2,}/g, "$1$1")];

  function hasRudeWord(lower) {
    let t = lower.replace(/[013457@$!|]/g, (c) => "oieastasii"["013457@$!|".indexOf(c)]);
    t = t.replace(/[*']/g, "").replace(/pussy ?willows?/g, " ").replace(/[^a-z]+/g, " ").trim();
    if (!t) return false;
    // Spaced-out letters ("f u c k") are joined back into one word.
    const tokens = [];
    let run = "";
    for (const tok of t.split(" ")) {
      if (tok.length === 1) { run += tok; continue; }
      if (run.length >= 3) tokens.push(run);
      run = "";
      tokens.push(tok);
    }
    if (run.length >= 3) tokens.push(run);
    return tokens.some((tok) => variants(tok).some((v) => WORDS.some((w) =>
      w.endsWith("*") ? v.startsWith(w.slice(0, -1)) : v === w)));
  }

  function textCheck(text) {
    const t = String(text || "").toLowerCase();
    if (!t.trim()) return null;
    if (hasRudeWord(t)) return "a rude or hurtful word";
    if (/[a-z0-9._%+-]+@[a-z0-9-]+(\.[a-z0-9-]+)*\.[a-z]{2,}/.test(t)) return "an email address";
    if (/(^|[^0-9])\(?[0-9]{3}\)?[ .-]?[0-9]{3}[ .-][0-9]{4}([^0-9]|$)/.test(t)) return "a phone number";
    const hosts = [...t.matchAll(/(?:https?:\/\/|www\.)([a-z0-9.-]+)/g)].map((m) => m[1])
      .concat(t.match(BARE_HOST) || []);
    if (hosts.some((h) => !OK_HOST.test(h.replace(/^www\./, "").replace(/\.+$/, "")))) return "a link to another site";
    if (/(.)\1{9,}/.test(t)) return "a long run of the same character";
    return null;
  }

  // Before sending: if the text would be held, show a heads-up under the form once and return true
  // (stop, so the person can change it). Sending the same text again goes ahead. Experts and editors
  // (skip) are never held. Returns false when there's nothing to say.
  function heldWarning(form, text, skip) {
    let box = form.querySelector(".text-warning");
    const reason = skip ? null : textCheck(text);
    if (!reason) { if (box) box.remove(); delete form.dataset.warned; return false; }
    if (form.dataset.warned === text) return false;
    form.dataset.warned = text;
    if (!box) {
      box = document.createElement("p");
      box.className = "text-warning";
      box.setAttribute("role", "alert");
      form.append(box);
    }
    const privacy = /email|phone/.test(reason) ? " Please don't share phone numbers or email addresses here." : "";
    box.textContent = `Heads-up: this has ${reason}, so a moderator will check it before anyone else sees it.${privacy} ` +
      "Change it, or send again to send it anyway.";
    return true;
  }

  // Forget the heads-up (after sending, or when the form is closed).
  heldWarning.clear = (form) => {
    const box = form.querySelector(".text-warning");
    if (box) box.remove();
    delete form.dataset.warned;
  };

  window.phragTextCheck = textCheck;
  window.phragHeldWarning = heldWarning;
})();
