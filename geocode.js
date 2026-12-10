// Address / place search for Utah, using OpenStreetMap's free Nominatim service.
// Their rules: search only when the user asks (no search-as-you-type) and at most one request
// per second, which is enforced below. Results are limited to a box around Utah.
// Utah's shape, shared by every page that checks a location (map pins, photo locations).
// A plain box would also take in part of Arizona and Wyoming's corner (north of 41°N, east of
// 111.05°W). The edges allow about 1 km for GPS error.
window.phragUtah = {
  contains(lat, lng) {
    const e = 0.01;
    if (!(lat >= 37 - e && lat <= 42 + e && lng >= -114.05 - e && lng <= -109.05 + e)) return false;
    return !(lat > 41 + e && lng > -111.05 + e); // Wyoming's corner
  },
};

(function () {
  const UTAH_VIEWBOX = "-114.1,42.1,-108.9,36.9"; // left, top, right, bottom
  let lastRequest = 0;

  // Resolves to [{ lat, lng, name, bounds: [[south, west], [north, east]] }, ...] (maybe empty).
  async function search(query) {
    const q = query.trim();
    if (q.length < 3) return [];
    const wait = 1100 - (Date.now() - lastRequest);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    lastRequest = Date.now();
    const params = new URLSearchParams({
      q, format: "jsonv2", limit: "6", countrycodes: "us",
      viewbox: UTAH_VIEWBOX, bounded: "1", "accept-language": "en",
    });
    const res = await fetch("https://nominatim.openstreetmap.org/search?" + params);
    if (!res.ok) throw new Error("Search failed: " + res.status);
    const rows = await res.json();
    return rows.map((r) => ({
      lat: Number(r.lat),
      lng: Number(r.lon),
      name: r.display_name,
      bounds: r.boundingbox
        ? [[Number(r.boundingbox[0]), Number(r.boundingbox[2])], [Number(r.boundingbox[1]), Number(r.boundingbox[3])]]
        : null,
    })).filter((r, i, all) => Number.isFinite(r.lat) && Number.isFinite(r.lng) &&
      all.findIndex((o) => o.name === r.name) === i); // the service sometimes returns the same place twice
  }

  window.phragGeocode = { search };
})();
