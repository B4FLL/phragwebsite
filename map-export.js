// File formats for downloads that GIS teams use: KML (Google Earth and most GIS programs) and a
// zipped Esri Shapefile (ArcGIS, QGIS). Both are built here in the browser, with no library.
// map.js passes the same rows it puts in the CSV download: { source, category, taxon, date, lat,
// lng, status, dataset, license, url, credit, acres, last_checked, last_condition, treatments }.
// Load before map.js.
(function () {
  const enc = new TextEncoder();

  // ---------- KML ----------
  const COLORS = { invasive: "c0392b", native: "2a6fb0", unspecified: "8a8a80", unsure: "d89a1b" };
  const LABELS = { invasive: "Invasive Phragmites", native: "Native Phragmites", unspecified: "Phragmites (type unknown)", unsure: "Community report, unsure" };
  const xml = (s) => String(s ?? "").replace(/[<>&"']/g, (c) => ({ "<": "&lt;", ">": "&gt;", "&": "&amp;", '"': "&quot;", "'": "&apos;" }[c]));
  // KML colors are aabbggrr.
  const kmlColor = (hex) => "ff" + hex.slice(4, 6) + hex.slice(2, 4) + hex.slice(0, 2);

  function kml(rows, credits) {
    const styles = Object.keys(COLORS).map((k) => `<Style id="${k}"><IconStyle><color>${kmlColor(COLORS[k])}</color><scale>0.8</scale>` +
      `<Icon><href>http://maps.google.com/mapfiles/kml/shapes/shaded_dot.png</href></Icon></IconStyle></Style>`).join("");
    const marks = rows.map((r) => {
      const lines = [
        ["Source", r.source], ["Recorded as", r.taxon], ["Date", r.date], ["County", r.county], ["Status", r.status], ["Acres", r.acres],
        ["Last check", r.last_checked && `${r.last_checked} (${String(r.last_condition).replace(/_/g, " ")})`],
        ["Treatments", r.treatments], ["Dataset", r.dataset], ["License", r.license], ["Credit", r.credit],
      ].filter(([, v]) => v !== "" && v != null).map(([k, v]) => `${k}: ${v}`);
      const fields = ["source", "category", "taxon", "date", "status", "acres", "last_checked", "last_condition", "treatments", "county", "dataset", "license", "url", "credit"]
        .map((f) => `<Data name="${f}"><value>${xml(r[f])}</value></Data>`).join("");
      return `<Placemark><name>${xml(LABELS[r.category] || r.category)}</name>` +
        `<description>${xml(lines.join("\n") + (r.url ? "\n" + r.url : ""))}</description>` +
        `<styleUrl>#${COLORS[r.category] ? r.category : "unspecified"}</styleUrl><ExtendedData>${fields}</ExtendedData>` +
        `<Point><coordinates>${+r.lng},${+r.lat},0</coordinates></Point></Placemark>`;
    }).join("\n");
    return `<?xml version="1.0" encoding="UTF-8"?>\n<kml xmlns="http://www.opengis.net/kml/2.2"><Document>` +
      `<name>Utah Phragmites records</name><description>${xml(credits)}</description>${styles}\n${marks}\n</Document></kml>\n`;
  }

  // ---------- Shapefile (points, WGS84) ----------
  // dBASE fields: name (max 10 letters), type C (text) or N (number), width, decimals.
  const FIELDS = [
    ["SOURCE", "C", 20, 0, "source"], ["CATEGORY", "C", 12, 0, "category"], ["TAXON", "C", 80, 0, "taxon"],
    ["DATE", "C", 10, 0, "date"], ["STATUS", "C", 10, 0, "status"], ["ACRES", "N", 12, 2, "acres"],
    ["LASTCHECK", "C", 10, 0, "last_checked"], ["LASTCOND", "C", 12, 0, "last_condition"],
    ["TREATMENTS", "C", 254, 0, "treatments"], ["DATASET", "C", 120, 0, "dataset"], ["LICENSE", "C", 100, 0, "license"],
    ["URL", "C", 120, 0, "url"], ["CREDIT", "C", 30, 0, "credit"], ["COUNTY", "C", 20, 0, "county"],
  ];
  const PRJ = 'GEOGCS["GCS_WGS_1984",DATUM["D_WGS_1984",SPHEROID["WGS_1984",6378137.0,298.257223563]],PRIMEM["Greenwich",0.0],UNIT["Degree",0.0174532925199433]]';

  // Text cut to fit a field by bytes (UTF-8), without splitting a character.
  function fit(text, width) {
    let bytes = enc.encode(String(text ?? ""));
    if (bytes.length <= width) return bytes;
    let s = String(text);
    while (enc.encode(s).length > width) s = s.slice(0, -1);
    return enc.encode(s);
  }

  function shapefile(rows) {
    const n = rows.length;
    const xs = rows.map((r) => +r.lng), ys = rows.map((r) => +r.lat);
    const box = n ? [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] : [0, 0, 0, 0];

    // .shp and .shx share a 100-byte header (big-endian lengths in 16-bit words, the rest little-endian).
    function header(view, totalBytes) {
      view.setInt32(0, 9994, false);
      view.setInt32(24, totalBytes / 2, false);
      view.setInt32(28, 1000, true);
      view.setInt32(32, 1, true); // point
      box.forEach((v, i) => view.setFloat64(36 + i * 8, v, true));
    }
    const shp = new DataView(new ArrayBuffer(100 + n * 28));
    const shx = new DataView(new ArrayBuffer(100 + n * 8));
    header(shp, shp.byteLength);
    header(shx, shx.byteLength);
    rows.forEach((r, i) => {
      const at = 100 + i * 28;
      shp.setInt32(at, i + 1, false);   // record number
      shp.setInt32(at + 4, 10, false);  // content length: 20 bytes
      shp.setInt32(at + 8, 1, true);
      shp.setFloat64(at + 12, xs[i], true);
      shp.setFloat64(at + 20, ys[i], true);
      shx.setInt32(100 + i * 8, at / 2, false);
      shx.setInt32(100 + i * 8 + 4, 10, false);
    });

    // .dbf: header, field descriptors, then fixed-width records.
    const recLen = 1 + FIELDS.reduce((s, f) => s + f[2], 0);
    const headLen = 32 + FIELDS.length * 32 + 1;
    const dbf = new Uint8Array(headLen + n * recLen + 1);
    const dv = new DataView(dbf.buffer);
    const now = new Date();
    dbf[0] = 0x03;
    dbf[1] = now.getFullYear() - 1900; dbf[2] = now.getMonth() + 1; dbf[3] = now.getDate();
    dv.setUint32(4, n, true);
    dv.setUint16(8, headLen, true);
    dv.setUint16(10, recLen, true);
    dbf[29] = 0x00;
    FIELDS.forEach(([name, type, width, dec], i) => {
      const at = 32 + i * 32;
      dbf.set(enc.encode(name), at);
      dbf[at + 11] = type.charCodeAt(0);
      dbf[at + 16] = width;
      dbf[at + 17] = dec;
    });
    dbf[headLen - 1] = 0x0d;
    rows.forEach((r, i) => {
      let at = headLen + i * recLen;
      dbf[at++] = 0x20; // not deleted
      for (const [, type, width, dec, key] of FIELDS) {
        dbf.fill(0x20, at, at + width);
        const v = r[key];
        if (type === "N") {
          if (v !== "" && v != null && Number.isFinite(+v)) {
            const s = (+v).toFixed(dec).slice(0, width);
            dbf.set(enc.encode(s), at + width - s.length); // numbers are right-aligned
          }
        } else dbf.set(fit(v, width), at);
        at += width;
      }
    });
    dbf[dbf.length - 1] = 0x1a;

    return zip([
      ["utah-phragmites.shp", new Uint8Array(shp.buffer)],
      ["utah-phragmites.shx", new Uint8Array(shx.buffer)],
      ["utah-phragmites.dbf", dbf],
      ["utah-phragmites.prj", enc.encode(PRJ)],
      ["utah-phragmites.cpg", enc.encode("UTF-8")],
    ]);
  }

  // ---------- A plain .zip (files stored, not compressed) ----------
  const CRC = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (bytes) => { let c = 0xffffffff; for (const b of bytes) c = CRC[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

  function zip(files) {
    const d = new Date();
    const time = (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1);
    const date = ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate();
    const parts = [], central = [];
    let offset = 0;
    for (const [name, data] of files) {
      const nameBytes = enc.encode(name), crc = crc32(data);
      const local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(8, 0, true);
      local.setUint16(10, time, true); local.setUint16(12, date, true); local.setUint32(14, crc, true);
      local.setUint32(18, data.length, true); local.setUint32(22, data.length, true); local.setUint16(26, nameBytes.length, true);
      parts.push(new Uint8Array(local.buffer), nameBytes, data);
      const cen = new DataView(new ArrayBuffer(46));
      cen.setUint32(0, 0x02014b50, true); cen.setUint16(4, 20, true); cen.setUint16(6, 20, true);
      cen.setUint16(12, time, true); cen.setUint16(14, date, true); cen.setUint32(16, crc, true);
      cen.setUint32(20, data.length, true); cen.setUint32(24, data.length, true); cen.setUint16(28, nameBytes.length, true);
      cen.setUint32(42, offset, true);
      central.push(new Uint8Array(cen.buffer), nameBytes);
      offset += 30 + nameBytes.length + data.length;
    }
    const cenSize = central.reduce((s, p) => s + p.length, 0);
    const end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, cenSize, true); end.setUint32(16, offset, true);
    return new Blob([...parts, ...central, new Uint8Array(end.buffer)], { type: "application/zip" });
  }

  window.phragExport = { kml, shapefile, zip, crc32 };
})();
