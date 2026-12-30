// Photo check for a site kids use: NSFWJS (MIT, github.com/infinitered/nsfwjs) runs a small image
// model IN THE BROWSER. Photos are never sent anywhere to be checked.
//
//   warm()           starts downloading the checker (call it when a photo is chosen).
//   scoreBlob(blob)  before upload: { verdict: "ok" | "hold" | "block", score } or null when the
//                    checker couldn't run within 15 seconds (the upload then goes ahead; the
//                    display check below still runs for everyone who looks at the photo).
//   guard(img, opts) on display: blurs a photo while it's being checked and keeps it heavily
//                    blurred if it looks inappropriate ("Hidden: may be inappropriate. A moderator
//                    will check it."). Only moderators get a Show button. opts:
//                      key      a stable id for the photo (its storage path), for the cache below
//                      cleared  a moderator already looked at it: no check, no blur
//                      flagged  blur no matter what (a moderator's list of flagged photos)
//                      canShow  show the Show button (experts and editors)
//                      onFlag   called once with the score when this browser blurs the photo
//
// The library (2.7 MB, includes TensorFlow.js 4.22.0) and the model (2.6 MB) are served from this site
// (models/nsfw/), with jsDelivr as a backup for the library (a CDN once took minutes to send it), and
// load only when a photo needs checking. The library has an integrity hash. Results are remembered in
// localStorage (phragPhotoChecks), so each photo is checked once per browser. A photo that can't be
// checked within 20 seconds is shown (new members' photos are still approved by a person first).
//
// Thresholds: Porn + Hentai >= 0.85 is "block" (refused at upload); Porn + Hentai + Sexy >= 0.5 is
// "hold" (sent to a moderator first, blurred on display). Plain plant photos score near 0.
(function () {
  const LIB_HASH = "sha384-AgEYUP1dk2mGxhfUGZ4muudxnzuhFD4HFvGAOgeRu1a/78Ls+Jmx/TWEF4qU3aOF";
  const LIBS = [new URL("models/nsfw/nsfwjs-4.4.0.min.js", document.baseURI).href,
                "https://cdn.jsdelivr.net/npm/nsfwjs@4.4.0/dist/browser/nsfwjs.min.js"];
  const MODEL = new URL("models/nsfw/model.json", document.baseURI).href;
  const CACHE = "phragPhotoChecks";
  const BLOCK = 0.85, HOLD = 0.5;

  let modelPromise = null;
  const loadScript = (src) => new Promise((resolve, reject) => {
    const s = document.createElement("script");
    Object.assign(s, { src, integrity: LIB_HASH, crossOrigin: "anonymous", onload: resolve, onerror: reject });
    document.head.append(s);
  });
  function model() {
    if (!modelPromise) {
      modelPromise = (async () => {
        if (!window.nsfwjs) {
          try { await loadScript(LIBS[0]); } catch { await loadScript(LIBS[1]); }
        }
        return window.nsfwjs.load(MODEL, { size: 224 });
      })();
    }
    return modelPromise;
  }

  // One photo at a time, so a long feed doesn't freeze a phone.
  let queue = Promise.resolve();
  function classify(source) {
    const job = queue.then(async () => {
      const m = await model();
      const p = {};
      for (const c of await m.classify(source, 5)) p[c.className] = c.probability;
      const bad = (p.Porn || 0) + (p.Hentai || 0);
      const score = Math.min(1, bad + (p.Sexy || 0));
      return { verdict: bad >= BLOCK ? "block" : score >= HOLD ? "hold" : "ok", score: Math.round(score * 1000) / 1000 };
    });
    queue = job.catch(() => {});
    return job;
  }

  // Start downloading the checker early (when someone picks a photo), so the check at upload is quick.
  function warm() { model().catch((e) => console.warn("Photo check didn't load:", e)); }

  async function scoreBlob(blob, timeoutMs = 15000) {
    try {
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement("canvas");
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      canvas.getContext("2d").drawImage(bitmap, 0, 0);
      return await Promise.race([classify(canvas), new Promise((resolve) => setTimeout(() => resolve(null), timeoutMs))]);
    } catch (e) {
      console.warn("Photo check didn't run:", e);
      return null;
    }
  }

  const readCache = () => { try { return JSON.parse(localStorage.getItem(CACHE) || "{}") || {}; } catch { return {}; } };
  function remember(key, result) {
    const all = readCache();
    all[key] = { v: result.verdict, s: result.score };
    const keys = Object.keys(all);
    for (const k of keys.slice(0, Math.max(0, keys.length - 500))) delete all[k]; // keep the newest 500
    try { localStorage.setItem(CACHE, JSON.stringify(all)); } catch { /* storage full or blocked */ }
  }

  // A copy of the photo that the model may read (a photo from another site has to be fetched with
  // CORS for that; the one on the page doesn't need it).
  const readable = (src) => new Promise((resolve, reject) => {
    const im = new Image();
    im.crossOrigin = "anonymous";
    im.onload = () => resolve(im);
    im.onerror = reject;
    im.src = src;
  });

  function setState(box, state, canShow) {
    box.classList.remove("checking", "flagged", "shown");
    box.querySelectorAll(".photo-guard-note").forEach((n) => n.remove());
    if (state === "ok") return;
    box.classList.add(state);
    const note = document.createElement("div");
    note.className = "photo-guard-note";
    const text = document.createElement("span");
    text.textContent = state === "checking" ? "Checking photo…" : "Hidden: may be inappropriate. A moderator will check it.";
    note.append(text);
    if (state === "flagged" && canShow) {
      const show = document.createElement("button");
      show.type = "button";
      show.textContent = "Show";
      show.addEventListener("click", (e) => { e.preventDefault(); e.stopPropagation(); box.classList.add("shown"); note.remove(); });
      note.append(show);
    }
    box.append(note);
  }

  const observer = "IntersectionObserver" in window ? new IntersectionObserver((entries) => {
    for (const e of entries) if (e.isIntersecting) { observer.unobserve(e.target); e.target._phragCheck(); }
  }, { rootMargin: "300px" }) : null;

  function guard(img, opts = {}) {
    let box = img.parentElement;
    if (!box || !box.classList.contains("photo-guard")) {
      box = document.createElement("div");
      box.className = "photo-guard";
      img.replaceWith(box);
      box.append(img);
    }
    // Inside a link (the review page opens the full photo): no opening it while it's blurred.
    const link = box.closest("a");
    if (link && !link._phragGuarded) {
      link._phragGuarded = true;
      link.addEventListener("click", (e) => { if (box.matches(".checking, .flagged:not(.shown)")) e.preventDefault(); });
    }
    let key = String(opts.key || img.src);
    if (key.length > 200) { // a whole photo as a data address (demo mode): remember a short hash instead
      let hash = 2166136261;
      for (let i = 0; i < key.length; i++) hash = Math.imul(hash ^ key.charCodeAt(i), 16777619);
      key = "h" + (hash >>> 0).toString(36) + "-" + key.length;
    }
    if (opts.flagged) { setState(box, "flagged", opts.canShow); return box; }
    if (opts.cleared) { setState(box, "ok"); return box; }
    const known = readCache()[key];
    if (known) { setState(box, known.v === "ok" ? "ok" : "flagged", opts.canShow); return box; }
    setState(box, "checking", opts.canShow);
    box._phragCheck = async () => {
      let result = null;
      try {
        result = await Promise.race([classify(await readable(img.src)), new Promise((resolve) => setTimeout(() => resolve(null), 20000))]);
      }
      catch (e) { console.warn("Photo check didn't run:", e); }
      if (!result) { setState(box, "ok"); return; } // couldn't check: show it (moderators still review new members' photos)
      remember(key, result);
      setState(box, result.verdict === "ok" ? "ok" : "flagged", opts.canShow);
      if (result.verdict !== "ok" && opts.onFlag) opts.onFlag(result.score);
    };
    if (observer) observer.observe(box); else box._phragCheck();
    return box;
  }

  window.phragPhotoCheck = { scoreBlob, guard, warm };
})();
