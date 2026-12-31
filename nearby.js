// "Phragmites near me" on the map: follows the visitor's location live (while the page is open),
// lists the closest invasive Phragmites records, and alerts them when they come within the distance
// they chose: a banner on the map, a vibration and a short beep, plus a phone/computer notification
// if they allow it and the page is in the background.
// The location never leaves the device: nothing here sends or saves it.
// A website can't track anyone with the browser closed or the phone locked; the screen is kept on
// while following (where the browser allows it) so tracking doesn't stop by itself.
// Uses map.js's globals (map, markers, LABELS, distanceKm, showHint, and the "Show my location"
// marker), so load it after map.js.
(function () {
  // The map itself didn't load (see area-tool.js for why Leaflet is checked first).
  if (typeof L === "undefined") return;
  try { if (!(map instanceof L.Map)) return; } catch (e) { return; }
  const $ = (id) => document.getElementById(id);
  const RANGE_KEY = "phragNearbyRange";
  const box = $("nearby-panel");
  if (!box) return;

  let watchId = null, last = null, followCam = true, wakeLock = null;
  let alerted = new Set();   // keys of records already alerted for (until you move well away)
  const key = (x) => x.site || `${x.rec.lat},${x.rec.lng}`; // stays the same when the map reloads its records
  const layer = L.layerGroup().addTo(map);
  let dot = null, ring = null, accuracy = null;

  // ---------- Which records count ----------
  // Invasive records, except sites last checked as gone. Community reports are shown publicly
  // rounded to about 1 km, so their distance is approximate.
  const targets = () => markers.filter((x) => x.cat === "invasive" && !x.gone);
  const meters = (km) => km * 1000;
  // "40 m", "650 m", "1 km", "2.4 km", "15 km" (rounded first, so 999.9 m reads "1 km", not "1000 m")
  const distText = (m) => {
    const r = m < 100 ? Math.round(m) : Math.round(m / 10) * 10;
    return r < 1000 ? `${r} m` : `${(r / 1000).toLocaleString(undefined, { maximumFractionDigits: r < 10000 ? 1 : 0 })} km`;
  };
  const DIRS = ["north", "northeast", "east", "southeast", "south", "southwest", "west", "northwest"];
  function direction(a, b) {
    const t = Math.PI / 180;
    const y = Math.sin((b.lng - a.lng) * t) * Math.cos(b.lat * t);
    const x = Math.cos(a.lat * t) * Math.sin(b.lat * t) - Math.sin(a.lat * t) * Math.cos(b.lat * t) * Math.cos((b.lng - a.lng) * t);
    const deg = (Math.atan2(y, x) / t + 360) % 360;
    return DIRS[Math.round(deg / 45) % 8];
  }
  const range = () => Number($("nearby-range").value) || 250;

  // ---------- Phones and browsers ----------
  // iPhones and iPads (every browser on them is Safari underneath) don't vibrate and only show
  // notifications for a site added to the Home Screen and opened from there.
  const iOS = /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const android = /Android/.test(navigator.userAgent);
  const homeScreen = (window.matchMedia && matchMedia("(display-mode: standalone)").matches) || navigator.standalone === true;
  // Where to turn location on, for the phone or browser in hand.
  function locationHelp() {
    if (iOS) return "On iPhone or iPad: open Settings > Privacy & Security > Location Services, make sure it's on, then tap your browser " +
      "(Safari Websites, Brave, Chrome…) and choose \"While Using the App\". In Safari you can also tap aA > Website Settings > Location > Allow. " +
      "Then reload this page and press Start again.";
    if (android) return "On Android: turn Location on in your quick settings, then tap the icon to the left of the web address > " +
      "Permissions (or Site settings) > Location > Allow. Then reload this page and press Start again.";
    return "Click the icon to the left of the web address and allow Location for this site, then reload this page and press Start again.";
  }
  const BLOCKERS = " Privacy apps, VPNs or browser extensions that block or fake your location also stop this from working.";
  // Problems are shown in the panel and brought on screen, so pressing Start never seems to do nothing.
  function problem(text) {
    const st = $("nearby-status");
    st.textContent = text;
    st.classList.add("nearby-problem");
    st.scrollIntoView({ block: "center", behavior: "smooth" });
  }
  function say(text) {
    $("nearby-status").classList.remove("nearby-problem");
    $("nearby-status").textContent = text;
  }
  const label = (x) => [x.rec.source, x.rec.date && String(x.rec.date).slice(0, 4), x.old && "older record",
    x.rec.source === "Community report" && "location approximate"].filter(Boolean).join(", ");

  // ---------- Alerts ----------
  // Phones (iPhones especially) only allow sound that was started by a tap, so the sound is
  // switched on when Start is pressed; alerts that come later can then beep.
  let audio = null;
  function unlockSound() {
    try {
      audio = audio || new (window.AudioContext || window.webkitAudioContext)();
      if (audio.state === "suspended") audio.resume();
      const b = audio.createBufferSource();   // a silent moment, which unlocks sound on iPhone
      b.buffer = audio.createBuffer(1, 1, 22050);
      b.connect(audio.destination);
      b.start(0);
    } catch (e) { /* no sound available */ }
  }
  function beep() {
    try {
      if (!audio) unlockSound();
      if (audio.state === "suspended") audio.resume();
      for (let i = 0; i < 3; i++) {   // three short beeps, easier to notice than one
        const t = audio.currentTime + i * 0.45;
        const o = audio.createOscillator(), g = audio.createGain();
        o.frequency.value = 880;
        g.gain.setValueAtTime(0.2, t);
        g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
        o.connect(g).connect(audio.destination);
        o.start(t);
        o.stop(t + 0.3);
      }
    } catch (e) { /* no sound available */ }
  }
  async function systemNotice(text) {
    if (!("Notification" in window) || Notification.permission !== "granted" || !$("nearby-notify").checked) return;
    // Phones need a service worker to show a notification; computers can use either.
    try {
      const reg = "serviceWorker" in navigator && await navigator.serviceWorker.register("notify-sw.js");
      if (reg) { await navigator.serviceWorker.ready; await reg.showNotification("Phragmites nearby", { body: text, tag: "phrag-nearby", renotify: true, icon: "social-preview.png" }); return; }
    } catch (e) { console.error(e); }
    try { new Notification("Phragmites nearby", { body: text, tag: "phrag-nearby" }); } catch (e) { /* not allowed here */ }
  }
  function alertNear(list) {
    const nearest = list[0];
    const text = list.length === 1
      ? `Invasive Phragmites about ${distText(nearest.d)} ${direction(last, nearest.x.m.getLatLng())} of you (${label(nearest.x)}).`
      : `${list.length} invasive Phragmites records within ${distText(range())}. The closest is about ${distText(nearest.d)} ${direction(last, nearest.x.m.getLatLng())}.`;
    const banner = $("nearby-alert");
    banner.textContent = "";
    banner.append(text + " ");
    const show = document.createElement("button");
    show.type = "button";
    show.className = "link-btn";
    show.textContent = "Show it";
    show.addEventListener("click", () => openRecord(nearest.x));
    const close = document.createElement("button");
    close.type = "button";
    close.className = "link-btn";
    close.textContent = "Dismiss";
    close.addEventListener("click", () => { banner.hidden = true; });
    banner.append(show, " · ", close);
    banner.hidden = false;
    if ($("nearby-sound").checked) {
      if (navigator.vibrate) navigator.vibrate([250, 120, 250]);
      beep();
    }
    if (document.hidden) systemNotice(text);
  }

  function openRecord(x) {
    followCam = false;
    $("nearby-recenter").hidden = false;
    map.setView(x.m.getLatLng(), Math.max(map.getZoom(), 15));
    if (!shown.hasLayer(x.m)) x.m.addTo(shown); // older records are hidden by default; show this one
    x.m.openPopup();
  }

  // ---------- Following ----------
  function draw(pos) {
    const ll = [pos.coords.latitude, pos.coords.longitude];
    // Replace map.js's one-off "Show my location" dot, so there's only one "you are here".
    try { [youMarker, youAccuracy].forEach((l) => l && map.removeLayer(l)); } catch (e) { /* not there */ }
    if (!dot) {
      accuracy = L.circle(ll, { radius: pos.coords.accuracy, weight: 1, color: "#2a6fb0", fillOpacity: 0.1, interactive: false }).addTo(layer);
      ring = L.circle(ll, { radius: range(), weight: 2, color: "#c0392b", dashArray: "6 6", fill: false, interactive: false }).addTo(layer);
      dot = L.circleMarker(ll, { radius: 8, weight: 3, color: "#fff", fillColor: "#2a6fb0", fillOpacity: 1, className: "you-are-here" })
        .bindPopup("You are here").addTo(layer);
    } else {
      dot.setLatLng(ll);
      accuracy.setLatLng(ll).setRadius(pos.coords.accuracy);
      ring.setLatLng(ll).setRadius(range());
    }
    if (followCam) map.setView(ll, Math.max(map.getZoom(), 14), { animate: false });
  }

  function update() {
    if (!last) return;
    const all = targets()
      .map((x) => ({ x, d: meters(distanceKm(last.lat, last.lng, x.m.getLatLng().lat, x.m.getLatLng().lng)) }))
      .sort((a, b) => a.d - b.d);
    const status = $("nearby-status");
    status.classList.remove("nearby-problem");
    const list = $("nearby-list");
    list.textContent = "";
    if (!all.length) { status.textContent = "Following you. No invasive Phragmites records are loaded yet."; return; }
    const inRange = all.filter((r) => r.d <= range());
    const acc = last.accuracy > range() ? ` Your location is only accurate to about ${distText(last.accuracy)} right now.` : "";
    status.textContent = inRange.length
      ? `Following you. ${inRange.length} invasive record${inRange.length === 1 ? "" : "s"} within ${distText(range())}.${acc}`
      : `Following you. Nearest invasive record: ${distText(all[0].d)} ${direction(last, all[0].x.m.getLatLng())}.${acc}`;
    for (const r of all.slice(0, 5)) {
      const li = document.createElement("li");
      const b = document.createElement("button");
      b.type = "button";
      b.className = "link-btn";
      b.textContent = `${distText(r.d)} ${direction(last, r.x.m.getLatLng())}`;
      b.addEventListener("click", () => openRecord(r.x));
      li.append(b, ` · ${label(r.x)}`);
      if (r.x.rec.treatments) li.append(" · treated");
      list.append(li);
    }
    const fresh = inRange.filter((r) => !alerted.has(key(r.x)));
    if (fresh.length) {
      fresh.forEach((r) => alerted.add(key(r.x)));
      alertNear(fresh);
    }
    // Leaving a record's range well behind lets it alert again next time.
    for (const r of all) if (r.d > range() * 1.5) alerted.delete(key(r.x));
  }

  async function keepAwake() {
    if (!("wakeLock" in navigator) || watchId === null || document.hidden) return;
    try { wakeLock = await navigator.wakeLock.request("screen"); } catch (e) { /* not allowed: fine */ }
  }

  let watchdog = null, found = false;
  function start() {
    if (!navigator.geolocation) { problem("This browser can't share your location, so following doesn't work here. Try another browser."); return; }
    if (!window.isSecureContext) { problem("Location only works on the https:// address of this site."); return; }
    if (watchId !== null) return;
    unlockSound();
    found = false;
    alerted = new Set();
    followCam = true;
    box.classList.add("on");
    $("nearby-btn").textContent = "⏹ Stop following me";
    $("nearby-btn").setAttribute("aria-pressed", "true");
    say("Finding you… (allow location if your browser asks)");
    $("nearby-more").hidden = false;
    // If nothing at all comes back (no answer and no error, which some location blockers cause),
    // say so instead of "Finding you…" forever.
    clearTimeout(watchdog);
    watchdog = setTimeout(() => {
      if (watchId !== null && !found) problem("Still looking for you. If your browser never asked to use your location, it may be turned off or blocked. " + locationHelp() + BLOCKERS);
    }, 15000);
    watchId = navigator.geolocation.watchPosition(
      (pos) => {
        last = { lat: pos.coords.latitude, lng: pos.coords.longitude, accuracy: pos.coords.accuracy };
        // Phones show the map above this panel: once you're found, bring the map (and its alert
        // banner) into view. Not before, or a "location blocked" message would be off screen.
        if (!found && window.matchMedia("(max-width: 760px)").matches) $("map-wrap").scrollIntoView({ block: "start" });
        found = true;
        draw(pos);
        update();
      },
      (err) => {
        if (err.code === 1) {
          stop();
          problem("Location is turned off or blocked for this site, so the map can't follow you. " + locationHelp() + BLOCKERS);
        } else if (err.code === 2) {
          problem("Your device couldn't work out where you are. Make sure Location (GPS) is on, or step outside. Still trying…" + (found ? "" : BLOCKERS));
        } else if (!found) {
          say("Still finding you… (this can take a minute indoors)");
        }
      },
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 30000 }
    );
    keepAwake();
  }

  function stop() {
    if (watchId !== null) navigator.geolocation.clearWatch(watchId);
    watchId = null;
    clearTimeout(watchdog);
    last = null;
    layer.clearLayers();
    dot = ring = accuracy = null;
    if (wakeLock) { wakeLock.release().catch(() => {}); wakeLock = null; }
    box.classList.remove("on");
    $("nearby-btn").textContent = "🧭 Find Phragmites near me";
    $("nearby-btn").setAttribute("aria-pressed", "false");
    $("nearby-list").textContent = "";
    $("nearby-alert").hidden = true;
    $("nearby-recenter").hidden = true;
    $("nearby-more").hidden = true;
    if (!$("nearby-status").classList.contains("nearby-problem")) $("nearby-status").textContent = "";
  }

  // ---------- Controls ----------
  try { const saved = localStorage.getItem(RANGE_KEY); if (saved && $("nearby-range").querySelector(`option[value="${saved}"]`)) $("nearby-range").value = saved; } catch (e) {}
  $("nearby-btn").addEventListener("click", () => (watchId === null ? start() : stop()));
  $("nearby-range").addEventListener("change", () => {
    try { localStorage.setItem(RANGE_KEY, $("nearby-range").value); } catch (e) {}
    if (ring) ring.setRadius(range());
    alerted = new Set();
    update();
  });
  // Say what each phone can do, before anyone ticks the box.
  if (!("vibrate" in navigator)) $("nearby-sound").nextElementSibling.textContent = "Beep for alerts (turn your ringer on to hear it)";
  if (iOS && !homeScreen) {
    $("nearby-notify").disabled = true;
    $("nearby-notify-note").textContent = "iPhone and iPad only allow notifications from a website on your Home Screen. In Safari, tap Share > " +
      "Add to Home Screen, open the site from that new icon, and tick this box there. Until then, alerts show and beep on this page.";
  } else if (iOS) {
    $("nearby-notify-note").textContent = "iPhone pauses websites soon after the screen locks or you switch apps, so keep this open while walking.";
  }
  $("nearby-notify").addEventListener("change", async (e) => {
    if (!e.target.checked) return;
    if (!("Notification" in window)) { e.target.checked = false; $("nearby-notify-note").textContent = "This browser can't show notifications. The alert on this page still works."; return; }
    const p = Notification.permission === "default" ? await Notification.requestPermission() : Notification.permission;
    if (p !== "granted") { e.target.checked = false; $("nearby-notify-note").textContent = "Notifications are blocked for this site. The alert on the map still works."; }
    else $("nearby-notify-note").textContent = "You'll get a notification when this page is in the background.";
  });
  $("nearby-recenter").addEventListener("click", () => {
    followCam = true;
    $("nearby-recenter").hidden = true;
    if (last) map.setView([last.lat, last.lng], Math.max(map.getZoom(), 14));
  });
  // Moving the map yourself stops it snapping back to you, until "Back to me".
  map.on("dragstart", () => { if (watchId !== null) { followCam = false; $("nearby-recenter").hidden = false; } });
  document.addEventListener("visibilitychange", () => { if (!document.hidden) keepAwake(); });
  // Records load after this script runs (and reload when someone reports): re-check when they change.
  let count = -1;
  setInterval(() => { if (watchId !== null && markers.length !== count) { count = markers.length; update(); } }, 2000);

  window.phragNearby = { start, stop, active: () => watchId !== null, direction };
})();
