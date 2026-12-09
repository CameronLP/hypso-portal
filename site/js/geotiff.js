// HYPSO Data Portal, geotiff.js: a small GeoTIFF writer (no other module needed), for the mosaic saved from Explore.
// Uncompressed, pixel-interleaved, one type for all bands (uint16 or float32), Web Mercator (EPSG:3857), north up.
// What GDAL reads: band names and the dataset's items (GDAL_METADATA), no-data (GDAL_NODATA), the place (GeoKeys).
const TYPES = { uint16: { bytes: 2, format: 1, set: (v, o, x) => v.setUint16(o, x, true) }, float32: { bytes: 4, format: 3, set: (v, o, x) => v.setFloat32(o, x, true) } };
const xml = s => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const SUPER = { "⁰": "0", "¹": "1", "²": "2", "³": "3", "⁴": "4", "⁵": "5", "⁶": "6", "⁷": "7", "⁸": "8", "⁹": "9", "⁻": "-", "·": ".", "–": "-", "—": "-" };
const ascii = s => { const out = []; for (const ch of String(s).replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁻·–—]/g, m => SUPER[m])) { const c = ch.codePointAt(0); out.push(c < 128 ? c : 63); } out.push(0); return out; };   // TIFF ASCII: 7-bit (m⁻³ as m-3), ? for the rest

// bands: [{ name, data }] (data: one value per pixel, rows from the north); x0, yTop: the west and north edges (metres,
// EPSG:3857); px: the pixel size (metres); meta: {name: text} for the whole file; nodata: a number or NaN, or null
export function geotiffBytes({ width, height, bands, type = "float32", x0, yTop, px, meta = {}, nodata = null, description = "" }) {
  const T = TYPES[type]; if (!T) throw Error(`no type ${type}`); const n = bands.length, row = width * n * T.bytes;
  const rowsPerStrip = Math.max(1, Math.floor((1 << 20) / Math.max(1, row))), strips = Math.ceil(height / rowsPerStrip);
  const gdal = `<GDALMetadata>${Object.entries(meta).map(([k, v]) => `<Item name="${xml(k)}">${xml(v)}</Item>`).join("")}${bands.map((b, i) => `<Item name="DESCRIPTION" sample="${i}" role="description">${xml(b.name)}</Item>`).join("")}</GDALMetadata>`;
  const geokeys = [1, 1, 0, 3, 1024, 0, 1, 1, 1025, 0, 1, 1, 3072, 0, 1, 3857];   // projected; pixel is area; EPSG:3857
  // the tags, in their order: [tag, type (3 SHORT, 4 LONG, 2 ASCII, 12 DOUBLE), values]
  const tags = [[256, 4, [width]], [257, 4, [height]], [258, 3, bands.map(() => T.bytes * 8)], [259, 3, [1]], [262, 3, [1]], ...(description ? [[270, 2, ascii(description)]] : []),
    [273, 4, new Array(strips).fill(0)], [277, 3, [n]], [278, 4, [rowsPerStrip]], [279, 4, Array.from({ length: strips }, (_, s) => Math.min(rowsPerStrip, height - s * rowsPerStrip) * row)],
    [284, 3, [1]], ...(n > 1 ? [[338, 3, bands.slice(1).map(() => 0)]] : []), [339, 3, bands.map(() => T.format)],   // 338 ExtraSamples: the bands after the first are data
    [33550, 12, [px, px, 0]], [33922, 12, [0, 0, 0, x0, yTop, 0]], [34735, 3, geokeys], [42112, 2, ascii(gdal)],
    ...(nodata === null ? [] : [[42113, 2, ascii(Number.isNaN(nodata) ? "nan" : String(nodata))]])];
  const size = { 2: 1, 3: 2, 4: 4, 12: 8 }, ifd = 8, ifdLen = 2 + tags.length * 12 + 4;
  let extra = ifd + ifdLen; const at = tags.map(([, t, v]) => { const len = size[t] * v.length; if (len <= 4) return null; const o = extra; extra += len + (len % 2); return o; });
  const data = extra, total = data + row * height, buf = new ArrayBuffer(total), v = new DataView(buf);
  tags.find(t => t[0] === 273)[2] = Array.from({ length: strips }, (_, s) => data + s * rowsPerStrip * row);
  v.setUint16(0, 0x4949, true); v.setUint16(2, 42, true); v.setUint32(4, ifd, true); v.setUint16(ifd, tags.length, true);
  const put = (o, t, x) => t === 2 ? v.setUint8(o, x) : t === 3 ? v.setUint16(o, x, true) : t === 4 ? v.setUint32(o, x, true) : v.setFloat64(o, x, true);
  tags.forEach(([tag, t, vals], i) => {
    const e = ifd + 2 + i * 12; v.setUint16(e, tag, true); v.setUint16(e + 2, t, true); v.setUint32(e + 4, vals.length, true);
    const o = at[i] ?? e + 8; if (at[i] != null) v.setUint32(e + 8, at[i], true); vals.forEach((x, k) => put(o + k * size[t], t, x));
  });
  v.setUint32(ifd + 2 + tags.length * 12, 0, true);
  for (let p = 0, o = data; p < width * height; p++) for (let b = 0; b < n; b++, o += T.bytes) T.set(v, o, bands[b].data[p]);
  return new Uint8Array(buf);
}
// Web Mercator (EPSG:3857) from degrees, in metres
export const mercX = lon => 6378137 * lon * Math.PI / 180, mercY = lat => 6378137 * Math.log(Math.tan(Math.PI / 4 + Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 360));
