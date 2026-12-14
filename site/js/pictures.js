// HYPSO Data Portal, pictures.js: product pictures on the maps, pixel values and their filters, product values, the RGB overlay.
import { $, RGBS, bounds, esc, geoHooks, hasPicture, pictureUrl, productNow, read, state, url } from "./core.js";
import { covers, extras, ringsOf } from "./maps.js";
import { uniq } from "./explore.js";
import { productName } from "./capture.js";
// The captures' reprojected RGB in their true place, on map or globe. Modes: "outline" none, "one" the chosen capture's,
// "all" those in view (at most RGB_MAX, nearest the centre first). The outlines stay in every mode.
export const fpClear = (a, b) => { const fa = state.footprints.get(a.name), fb = state.footprints.get(b.name); return !fa || !fb || !ringsOf(fb).some(r => covers(fa, { type: "Polygon", coordinates: [[...r, r[0]]] })); };   // their footprints do not overlap
const RGB_MAX = 40, RGB_NAMES = { outline: "Outlines only", one: "Picture: selected", all: "Pictures: all in view", mosaic: "Mosaic: all in view, stacked" };
// Mosaic: every capture in view with a picture of the product (the list as filtered, also Only ticked), at full opacity,
// none faded toward the sides, stacked by a rule (the one on top is seen where they overlap), and pixels left out by their
// masks (cloud, corrupted, saturated; land if asked) so the pictures under them show there. A view, not a product: each
// picture is from its own day.
export const MOSAIC_TOPS = { best: "Fewest bad pixels (cloud, corrupted)", clear: "Least cloud", water: "Most clear water", newest: "Newest", oldest: "Oldest" };
export const MOSAIC_HIDE = [["cloud", "cloud"], ["corrupted", "corrupted"], ["saturated", "saturated"], ["land", "land"], ["water", "water"], ["mapland", "land (map)"], ["mapwater", "water (map)"]], MOSAIC_MAX = 100;   // drawn at once: up to 100 (the top ones); was At most, 5 at first
// the mosaic is the selection (Explore's ticked captures), in the Stack's order: select to put one in, untick or remove to
// take it out; new ones go on top; clicking only opens a capture (2026-12-09; "all in view", At most and clicked-to-front are gone)
export const mosaicSet = () => { const s = { top: "best", hide: ["cloud", "corrupted", "saturated"], coast: 0, outlines: true, ...read("mosaic", {}), front: mosaicFront() };
  if (!(s.top in MOSAIC_TOPS)) s.top = "best"; if (!Array.isArray(s.hide)) s.hide = []; return s; };
const timeOf = c => Number.isFinite(c.ms) ? c.ms : Date.parse(c.time) || 0;
const composition = c => state.facts?.[c.name]?.composition;
const valuesIn = (x, k) => Array.isArray(x?.values) ? x.values.includes(k) : !!x?.values;   // a list: a copy with some products' values; else its format (2), all of them
const maskable = c => valuesIn(state.renders.captures?.[c.name], "flags") && hasPicture(c, "flags");
// the Stack's order (this browser): the mosaic's captures, the bottom one first, the top one last
export const MOSAIC_FRONT_MOST = 5000, mosaicFront = () => { const l = read("mosaicFront", []); return Array.isArray(l) ? l.filter(n => typeof n === "string").slice(-MOSAIC_FRONT_MOST) : []; };
export const setMosaicFront = l => { try { localStorage.setItem("hypso.mosaicFront", JSON.stringify(l.slice(-MOSAIC_FRONT_MOST))); } catch { /* */ } };
// captures left out of the mosaic by hand (unticked in its Stack): still listed there, not drawn
export const mosaicOut = () => { const l = read("mosaicOut", []); return Array.isArray(l) ? l.filter(n => typeof n === "string").slice(-2000) : []; };
export const setMosaicOut = l => { try { localStorage.setItem("hypso.mosaicOut", JSON.stringify(l.slice(-2000))); } catch { /* */ } };
// the Stack kept in step with the selection: the ones still selected keep their order, newly selected ones go on top
// (among themselves by On top); a Stack from before 2026-12-09 (clicked captures, not chosen as a mosaic) is forgotten once
export function syncStack(ticked, s = mosaicSet()) {
  const had = mosaicFront(), keep = had.filter(n => ticked.has(n)), inIt = new Set(keep);
  const added = [...ticked].filter(n => !inIt.has(n)).map(n => state.byName.get(n)).filter(Boolean).sort((a, b) => ruleRank(a, s) - ruleRank(b, s)).map(c => c.name);
  const l = [...keep, ...added]; if (l.length !== had.length || l.some((n, k) => n !== had[k])) setMosaicFront(l); return l;
}
if (!read("mosaicStack2", false)) { setMosaicFront([]); try { localStorage.setItem("hypso.mosaicStack2", "true"); } catch { /* */ } }   // at load: before Explore restores the selection from it
export const sortStack = (names, s = mosaicSet()) => setMosaicFront(names.map(n => state.byName.get(n)).filter(Boolean).sort((a, b) => ruleRank(a, s) - ruleRank(b, s)).map(c => c.name));   // Sort by On top
const frontRank = (c, s) => { const i = (s.front || []).indexOf(c.name); return i < 0 ? null : 100 + i; };
export const mosaicRank = (c, s = mosaicSet()) => frontRank(c, s) ?? ruleRank(c, s);
const ruleRank = (c, s) => {     // higher: more on top; without facts (or without masks when pixels are left out), under the others
  const k = composition(c), bad = k ? (k.cloud || 0) + (k.corrupted || 0) + (k.saturated || 0) : null;
  const r = s.top === "oldest" ? -timeOf(c) / 1e13 : s.top === "newest" ? timeOf(c) / 1e13 : s.top === "clear" ? (k && k.cloud != null ? 1 - k.cloud : -1) : s.top === "water" ? (k && k.clear_water != null ? k.clear_water : -1) : (bad != null ? 1 - bad : -1);
  return s.hide.length && !maskable(c) ? r - 10 : r;
};
// a picture with the pixels of some masks left out (transparent): the picture as drawn and the capture's mask values
// (f_flags_map.v.png, the same grid as its map pictures); an object URL, or null (no masks: as it is)
const MASKED = new Map();
// which flags pixels the names leave out: their bits, and "water" (no bit of its own): neither land nor cloud; "mapland" and
// "mapwater" by a map's coast (portal.build.coast: bits 8 to 14, the signed distance to it in cells, 0: not known, then
// nothing is left out), moved by the mosaic's coast margin (+: the land grows into the sea)
export const COAST_MARGIN = 30;
export function maskTest(names) {
  const B = state.renders.fields.flags?.bits || [], bit = n => B.filter(([x]) => x === n).reduce((a, [, b]) => a | b, 0);
  const bits = B.filter(([n]) => names.includes(n)).reduce((a, [, b]) => a | b, 0), water = names.includes("water") ? bit("land") | bit("cloud") : -1;
  const ml = names.includes("mapland"), mw = names.includes("mapwater"), C = state.renders.fields.flags?.coast || { shift: 8, mask: 127, zero: 64 };
  const m = ml || mw ? Math.max(-COAST_MARGIN, Math.min(COAST_MARGIN, Math.round(+mosaicSet().coast || 0))) : 0;
  if (!bits && water < 0 && !ml && !mw) return null;
  const land = code => { const d = code - C.zero; return m >= 0 ? d >= -m : d > -m; };
  const test = v => { if (v & bits || (water >= 0 && !(v & water))) return true; if (!ml && !mw) return false; const code = (v >> C.shift) & C.mask; return !!code && (land(code) ? ml : mw); };
  test.key = `${bits}|${water}|${ml ? "L" : ""}${mw ? "W" : ""}${m}`; return test;
}
export async function maskedPicture(c, src, names, dataset) {
  const hides = maskTest(names);
  if (!hides || !maskable(c)) return null;
  const key = `${src}|${hides.key}`; if (MASKED.has(key)) return MASKED.get(key);
  const made = (async () => {
    const [m, bm] = await Promise.all([valuesOf(c, "flags", dataset), fetch(src).then(r => r.ok ? r.blob() : null).then(b => b && createImageBitmap(b)).catch(() => null)]);
    if (!m || !bm) return null;
    const cv = document.createElement("canvas"); cv.width = bm.width; cv.height = bm.height; const g = cv.getContext("2d", { willReadFrequently: true }); g.drawImage(bm, 0, 0);
    const img = g.getImageData(0, 0, bm.width, bm.height), d = img.data, sx = m.w / bm.width, sy = m.h / bm.height;
    for (let y = 0; y < bm.height; y++) { const my = Math.min(m.h - 1, Math.floor(y * sy)) * m.w; for (let x = 0; x < bm.width; x++) { const i = my + Math.min(m.w - 1, Math.floor(x * sx)); if (m.d[i * 4 + 3] && hides((m.d[i * 4] << 8) | m.d[i * 4 + 1])) d[(y * bm.width + x) * 4 + 3] = 0; } }
    g.putImageData(img, 0, 0); const blob = await new Promise(r => cv.toBlob(r, "image/png")); return blob ? URL.createObjectURL(blob) : null;
  })();
  if (MASKED.size >= 400) { const [k0, v0] = MASKED.entries().next().value; MASKED.delete(k0); v0.then(u => u && setTimeout(() => URL.revokeObjectURL(u), 5000)); }
  MASKED.set(key, made); return made;
}
export const fieldTitle = (k, f) => `${f.level || (k === "flags" ? "L1C" : /^(rrs|rhos|aod)/.test(k) ? "L2A" : "L2B")} ${f.title}`;
// a picture made from a variant (other settings than the defaults, e.g. unmasked): its label, shown as a badge
const variantOf = (c, k) => state.swaths[c.name]?.variants?.[k] || state.renders.captures[c.name]?.variants?.[k] || "";
export const variantBadge = (c, k) => { const v = variantOf(c, k); return v ? ` <span class="badge variant" title="Made with other settings than the defaults (${esc(v)}): this capture has no result of this method with the defaults">${esc(v)}</span>` : ""; };
// captures without a picture of the chosen product: greyed out (default), hidden (a filter, so also off the map and the counts), or as usual (their true colour picture)
export const lackMode = () => { const m = read("lacking", "dim"); return ["dim", "hide", "show"].includes(m) ? m : "dim"; };
export const lacks = c => { const k = productNow(); return k !== "l1c" && !hasPicture(c, k); };
export const dimmed = caps => lackMode() === "dim" && caps.every(lacks);
// in a stack: how many of its captures have a picture of the chosen product (with true colour, all of them do: nothing shown)
export const haveCount = it => { const k = productNow(); if (it.single || k === "l1c") return ""; const n = it.caps.filter(c => !lacks(c)).length; return `<span class="havecount${n ? "" : " none"}" title="${n} of ${it.caps.length} captures here have ${esc(productName(k))}">${n} of ${it.caps.length}</span>`; };
export const withCount = caps => { const k = productNow(); if (k === "l1c" || !caps?.length) return ""; const n = caps.filter(c => !lacks(c)).length; return `<span class="xwith" title="${n} of ${caps.length} have a picture of ${esc(productName(k))}">${n} with ${esc(productName(k))}</span>`; };
export const lackMark = caps => dimmed(caps) ? `<span class="lackmark">No ${esc(productLabel(productNow()))}</span>` : "";
// the picture of a capture for a product: that product's, or its RGB when the capture does not have it (missing: what was wanted)
export const pictureOf = (c, k, dataset, map = true) => k !== "l1c" && hasPicture(c, k) ? { k, src: pictureUrl(c, k, dataset, map) } : c.hasImages ? { k: "l1c", src: url(c, map ? "images/map.webp" : "images/rgb.webp", dataset), missing: k !== "l1c" ? k : null } : null;
export const productLabel = k => RGBS.find(x => x[0] === k)?.[1] || (state.renders.fields[k] ? fieldTitle(k, state.renders.fields[k]) : productName(k));   // as in the menu above the map
export const pictureNote = (k, missing) => missing ? `No ${productLabel(missing)} for this capture: ${productLabel(k)} shown` : "";
export function productOptions(now, list) {           // with how many captures of the list have it
  const n = k => list.filter(c => hasPicture(c, k)).length, opt = (k, t) => { const m = n(k); return `<option value="${k}" ${k === now ? "selected" : ""} ${m || k === now ? "" : "disabled"}>${esc(t)} (${m})</option>`; }, F = Object.entries(state.renders.fields);
  return `<optgroup label="RGB">${RGBS.map(([k, t]) => opt(k, t)).join("")}</optgroup>${uniq(F, x => [x[1].heading]).map(h => `<optgroup label="${esc(h)}">${F.filter(x => x[1].heading === h).map(([k, v]) => opt(k, fieldTitle(k, v))).join("")}</optgroup>`).join("")}`;
}
export function showLegend(el, key, range) {          // the colour scale of a product; none for RGBs. range: another min and max (a filter's)
  const f = state.renders.fields[key] && { ...state.renders.fields[key], ...range }; el.hidden = !f; if (!f) return; const num = v => +v.toPrecision(3);
  if (f.classes) { el.innerHTML = `<b>${esc(fieldTitle(key, f))}</b><div class="classes">${f.classes.map(([n, c]) => `<span><i style="background:${esc(c)}"></i>${esc(n)}</span>`).join("")}</div>`; return; }
  const ticks = f.log ? [f.min, 0.001, 0.003, 0.01, 0.03, 0.1, 0.3, 1, 3, 10, 30, 100, f.max].filter((v, i, a) => v >= f.min && v <= f.max && a.indexOf(v) === i) : [0, 0.25, 0.5, 0.75, 1].map(x => f.min + x * (f.max - f.min)), at = v => 100 * (f.log ? Math.log(v / f.min) / Math.log(f.max / f.min) : (v - f.min) / (f.max - f.min));
  /* labels that do not touch: by their width (about 6.3 px a character at this size); the ends sit inside the bar, the last one always shown */
  const W = Math.max(120, (el.clientWidth || 270) - 30), span = (v, k, n) => { const x = at(v) / 100 * W, w = String(num(v)).length * 6.3; return k === 0 ? [x, x + w] : k === n - 1 ? [x - w, x] : [x - w / 2, x + w / 2]; };
  const kept = []; ticks.forEach((v, k) => { const [a] = span(v, k, ticks.length), [, b] = span(v, k, ticks.length); if (k === ticks.length - 1) { while (kept.length > 1 && span(kept[kept.length - 1], 1, 3)[1] + 6 > a) kept.pop(); kept.push(v); } else if (!kept.length || span(kept[kept.length - 1], kept.length === 1 ? 0 : 1, 3)[1] + 6 <= a) kept.push(v); void b; });
  el.innerHTML = `<b>${esc(fieldTitle(key, f))}</b>${f.units && f.units !== "1" ? ` <span class="mute">${esc(f.units)}</span>` : ""}<div class="scale" style="background:linear-gradient(90deg, ${f.stops.map(esc).join(", ")})"></div><div class="ticks">${kept.map((v, i) => `<span class="${i === 0 ? "first" : i === kept.length - 1 ? "last" : ""}" style="left:${at(v)}%">${num(v)}</span>`).join("")}</div>`;
}
// The values under the mouse and the filters of a product's pictures. Beside every f_<field>_map.webp the build leaves
// f_<field>_map.v.png: red and green the value as a half float (masks and quality flags: their bits), alpha 0 without one.
const VALUES = new Map();
const half = h => { const s = h & 0x8000 ? -1 : 1, e = (h >> 10) & 31, m = h & 1023; return e === 0 ? s * m * 2 ** -24 : e === 31 ? (m ? NaN : s * Infinity) : s * (1 + m / 1024) * 2 ** (e - 15); };
const hasValues = (c, k) => valuesIn(state.renders.captures[c.name], k) && hasPicture(c, k);
function valuesOf(c, k, dataset) {
  if (!hasValues(c, k)) return Promise.resolve(null);
  const u = pictureUrl(c, k, dataset).replace(/\.webp$/, ".v.png");
  if (!VALUES.has(u)) {
    if (VALUES.size >= 40) VALUES.delete(VALUES.keys().next().value);
    VALUES.set(u, fetch(u).then(r => r.ok ? r.blob() : null).then(b => b && createImageBitmap(b, { colorSpaceConversion: "none", premultiplyAlpha: "none" })).then(bm => {
      if (!bm) return null; const cv = document.createElement("canvas"); cv.width = bm.width; cv.height = bm.height; const g = cv.getContext("2d", { willReadFrequently: true }); g.drawImage(bm, 0, 0);
      return { w: bm.width, h: bm.height, d: g.getImageData(0, 0, bm.width, bm.height).data };
    }).catch(() => null));
  }
  return VALUES.get(u);
}
const valueAt = (v, i, integer) => v.d[i * 4 + 3] ? (integer ? (v.d[i * 4] << 8) | v.d[i * 4 + 1] : half((v.d[i * 4] << 8) | v.d[i * 4 + 1])) : null;
function cellOf(c, v, lng, lat) {              /* the cell of a capture's map picture under a place: Web Mercator between its corners */
  const [[w, n], [e], [, s]] = c.map_corners, wrap = d => ((d + 540) % 360) - 180, y = l => Math.asinh(Math.tan(l * Math.PI / 180));
  const fx = wrap(lng - w) / (wrap(e - w) || 360), fy = (y(n) - y(lat)) / (y(n) - y(s)), col = Math.floor(fx * v.w), row = Math.floor(fy * v.h);
  return col >= 0 && col < v.w && row >= 0 && row < v.h ? row * v.w + col : -1;
}
const isBits = k => !!state.renders.fields[k]?.bits;
const bitNames = (k, x) => (state.renders.fields[k]?.bits || []).filter(([, b]) => x & b).map(([n]) => n);
const qualityOf = k => { const m = state.renders.fields[k]?.method, q = m && "q_" + m; return q && q !== k && state.renders.fields[q] ? q : null; };
export const fmtValue = (x, f) => x == null ? "no value" : !isFinite(x) ? (x > 0 ? "over 65000" : "under -65000") : `${+x.toPrecision(3)}${f.units && f.units !== "1" ? " " + f.units : ""}`;
// the colours of a field: its 17 stops, between them linearly
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function colourOf(f, lo, hi) { const stops = f.stops.map(hexRgb), n = stops.length - 1; return x => { const p = f.log ? Math.log(x / lo) / Math.log(hi / lo) : (x - lo) / (hi - lo), q = Math.max(0, Math.min(1, isFinite(p) ? p : x > 0 ? 1 : 0)) * n, i = Math.min(n - 1, Math.floor(q)), r = q - i; return stops[i].map((a, j) => a + (stops[i + 1][j] - a) * r); }; }
// the filter of each field, kept in this browser: lo, hi (blank: the scale), out "hide" or "clip", stretch (the colours to lo..hi), hide (bit names of the L1C masks and the quality flags), only (classes shown)
export const pixFilters = () => read("pixfilter", {}), pixFilter = k => pixFilters()[k] || null;
const filterOn = f => !!f && (f.lo != null || f.hi != null || (f.hide || []).length > 0 || f.only != null);
export function setPixFilter(k, f) { const all = pixFilters(); if (filterOn(f)) all[k] = f; else delete all[k]; try { localStorage.setItem("hypso.pixfilter", JSON.stringify(all)); } catch { /* */ } }
const filterRange = (k, F) => { const f = state.renders.fields[k]; return F?.stretch && (F.lo != null || F.hi != null) ? { min: F.lo ?? f.min, max: F.hi ?? f.max } : null; };
async function filteredPicture(c, k, dataset, F) {    /* the picture again from its values, with the filter: an object URL, or null (as it was) */
  const f = state.renders.fields[k], q = qualityOf(k), hideNames = new Set(F.hide || []);
  const [v, m, qq] = await Promise.all([valuesOf(c, k, dataset), [...hideNames].some(n => n === "water" || bitNames("flags", 65535).includes(n)) && k !== "flags" ? valuesOf(c, "flags", dataset) : null, q && [...hideNames].some(n => bitNames(q, 65535).includes(n)) ? valuesOf(c, q, dataset) : null]);
  if (!v) return null;
  const bitsOf = (key, names) => (state.renders.fields[key]?.bits || []).filter(([n]) => names.has(n)).reduce((a, [, b]) => a | b, 0), mHide = k === "flags" ? null : maskTest([...hideNames]), qHide = q ? bitsOf(q, hideNames) : 0;
  const out = new ImageData(v.w, v.h), o = out.data, integer = isBits(k), r = filterRange(k, F), col = integer ? null : colourOf(f, r?.min ?? f.min, r?.max ?? f.max);
  const classes = integer ? f.classes.map(([, h]) => hexRgb(h)) : null, only = F.only ? new Set(F.only) : null;
  for (let i = 0; i < v.w * v.h; i++) {
    const x = valueAt(v, i, integer); if (x == null) continue;
    if (mHide && m && valueAt(m, i, true) != null && mHide(valueAt(m, i, true))) continue;
    if (qHide && qq && (valueAt(qq, i, true) & qHide)) continue;
    let rgb;
    if (integer) { let w = 0; f.bits.forEach(([, b], j) => { if (x & b) w = j + 1; }); if (only && !only.has(f.classes[w][0])) continue; rgb = classes[w]; }
    else { if ((F.lo != null && x < F.lo) || (F.hi != null && x > F.hi)) { if (F.out !== "clip") continue; } if (f.log && !(x > 0)) continue; rgb = col(x); }
    o[i * 4] = rgb[0]; o[i * 4 + 1] = rgb[1]; o[i * 4 + 2] = rgb[2]; o[i * 4 + 3] = 255;
  }
  const cv = document.createElement("canvas"); cv.width = v.w; cv.height = v.h; cv.getContext("2d").putImageData(out, 0, 0);
  const blob = await new Promise(res => cv.toBlob(res, "image/png")); return blob ? URL.createObjectURL(blob) : null;
}
// The masks and flags to hide on the map, and the classes to show of a mask or flag product: checkboxes, and reading them back
export function pixBoxes(k, F) {
  const f = state.renders.fields[k], q = qualityOf(k), hidden = new Set(F.hide || []), flagNames = k === "flags" ? [] : bitNames("flags", 65535), qNames = q ? bitNames(q, 65535) : [];
  const box = (title, names) => names.length ? `<div class="pfhide"><span class="mute">${esc(title)}</span>${names.map(n => `<label class="check"><input type="checkbox" data-hide="${esc(n)}" ${hidden.has(n) ? "checked" : ""}> ${esc(n)}</label>`).join("")}</div>` : "";
  const only = f.bits ? `<div class="pfhide"><span class="mute">Show</span>${f.classes.map(([n]) => `<label class="check"><input type="checkbox" data-only="${esc(n)}" ${!F.only || F.only.includes(n) ? "checked" : ""}> ${esc(n)}</label>`).join("")}</div>` : "";
  return only + box("Hide L1C masks", flagNames) + box(q ? `Hide ${state.renders.fields[q].title.replace(/^Quality flags, /, "")} flags` : "", qNames);
}
export function pixRead(el, k, F) {
  const f = state.renders.fields[k], g = { ...F }, on = [...el.querySelectorAll("[data-only]")].filter(x => x.checked).map(x => x.dataset.only);
  if (f.bits) g.only = on.length === f.classes.length ? null : on;
  g.hide = [...el.querySelectorAll("[data-hide]")].filter(x => x.checked).map(x => x.dataset.hide); return g;
}
const filterWords = (k, F) => { const f = state.renders.fields[k], u = f.units && f.units !== "1" ? " " + f.units : "", out = [];
  if (F.lo != null || F.hi != null) out.push(F.lo != null && F.hi != null ? `${F.lo} to ${F.hi}${u}` : F.lo != null ? `from ${F.lo}${u}` : `up to ${F.hi}${u}`);
  if (F.only) out.push(`only ${F.only.join(", ") || "nothing"}`); if ((F.hide || []).length) out.push(`hidden: ${F.hide.join(", ")}`); return out.join("; "); };
// On a map with an overlay: the value under the mouse in the legend, and the pixels filtered. Returns use(k), the product chosen, with
// use.refresh() after the filter changed. opts.filterOf(k): the filter from elsewhere (Explore: the Filters panel, whose Edit opens it:
// opts.edit()); without it the legend has its own.
export function pixelTools(map, overlay, legend, dataset, opts = {}) {
  let key = null, made = new Map(), turn = 0, at = null, queued = false, sig = "";
  const ownFilter = k => opts.filterOf ? opts.filterOf(k) : pixFilter(k) || {};
  const filterOf = k => { const F = ownFilter(k), more = overlay.maskNames?.() || []; return filterOn(F) && more.length ? { ...F, hide: [...new Set([...(F.hide || []), ...more])] } : F; };
  overlay.valueFiltered = c => !!key && filterOn(ownFilter(key)) && hasValues(c, key);
  const forget = () => { for (const u of made.values()) if (u) URL.revokeObjectURL(u); made = new Map(); };
  const apply = c => { const F = filterOf(key), k = key, n = turn; if (!filterOn(F) || !hasValues(c, k)) return;
    filteredPicture(c, k, dataset, F).then(u => { const s = map.getSource("rgb " + c.name); if (!u || n !== turn || !s) { if (u) URL.revokeObjectURL(u); return; } const old = made.get(c.name); made.set(c.name, u); s.updateImage({ url: u, coordinates: c.map_corners }); if (old) setTimeout(() => URL.revokeObjectURL(old), 2000); }); };
  overlay.after = c => { if (key) apply(c); };
  const redraw = () => { turn++; forget(); const F = filterOf(key); for (const c of overlay.shown()) { if (filterOn(F)) apply(c); else map.getSource("rgb " + c.name)?.updateImage({ url: overlay.urlOf(c), coordinates: c.map_corners }); } };
  const hint = () => hasAny() ? "Point at a picture for its value." : "Values under the mouse come with the next build of the pictures.";
  function draw() {
    const f = state.renders.fields[key]; if (!f) return; const F = filterOf(key);
    showLegend(legend, key, filterRange(key, F));
    legend.insertAdjacentHTML("beforeend", `<div class="probe mute" aria-live="polite">${hint()}</div>`);
    if (opts.filterOf) {
      legend.insertAdjacentHTML("beforeend", `<div class="pfsum">${filterOn(F) ? `<span>Filtered: ${esc(filterWords(key, F))}</span>` : `<span class="mute">Not filtered</span>`} <a href="#" class="pfedit">${filterOn(F) ? "Edit" : "Filter"}</a></div>`);
      $(".pfedit", legend).onclick = e => { e.preventDefault(); opts.edit?.(); }; return;
    }
    const range = f.bits ? "" : `<div class="pfrange"><label>From <input type="number" step="any" name="lo" value="${F.lo ?? ""}" placeholder="${f.min}"></label><label>to <input type="number" step="any" name="hi" value="${F.hi ?? ""}" placeholder="${f.max}"></label><span class="mute">${esc(f.units && f.units !== "1" ? f.units : "")}</span></div><div class="pfrow"><select name="out" aria-label="Outside the range"><option value="hide">Outside: hidden</option><option value="clip" ${F.out === "clip" ? "selected" : ""}>Outside: end colours</option></select><label class="check"><input type="checkbox" name="stretch" ${F.stretch ? "checked" : ""}> Colours to this range</label></div>`;
    legend.insertAdjacentHTML("beforeend", `<details class="pfilter" ${filterOn(F) || legend.dataset.open === key ? "open" : ""}><summary>Filter${filterOn(F) ? " (on)" : ""}</summary>${range}${pixBoxes(key, F)}<button type="button" class="pfreset" ${filterOn(F) ? "" : "disabled"}>Reset</button></details>`);
    const det = $(".pfilter", legend); det.ontoggle = () => { legend.dataset.open = det.open ? key : ""; };
    const save = () => { const g = pixRead(legend, key, F), val = n => { const x = $(`[name=${n}]`, legend)?.value; return x === "" || x == null || !isFinite(+x) ? null : +x; };
      if (!f.bits) { g.lo = val("lo"); g.hi = val("hi"); g.out = $("[name=out]", legend).value; g.stretch = $("[name=stretch]", legend).checked; }
      setPixFilter(key, g); draw(); redraw(); };
    legend.querySelectorAll(".pfilter input, .pfilter select").forEach(x => x.onchange = save);
    $(".pfreset", legend).onclick = () => { setPixFilter(key, null); draw(); redraw(); };
  }
  const hasAny = () => Object.values(state.renders.captures).some(x => valuesIn(x, key) && x.fields.includes(key));
  async function probe() {
    queued = false; const p = $(".probe", legend); if (!p || !at || !key) return; const { lng, lat } = at, f = state.renders.fields[key], here = at;
    const order = [...new Set([overlay.peek, ...overlay.peeks, overlay.chosen, ...overlay.group, ...overlay.shown()])].filter(c => c && overlay.shown().includes(c) && hasValues(c, key));
    for (const c of order) {
      const v = await valuesOf(c, key, dataset); if (here !== at) return; if (!v) continue;
      const i = cellOf(c, v, lng, lat); if (i < 0 || !v.d[i * 4 + 3]) continue;
      const x = valueAt(v, i, isBits(key)), q = qualityOf(key), [m, qq] = await Promise.all([key !== "flags" ? valuesOf(c, "flags", dataset) : null, q ? valuesOf(c, q, dataset) : null]); if (here !== at) return;
      const mask = m ? bitNames("flags", valueAt(m, i, true) || 0) : [], qual = q && qq ? bitNames(q, valueAt(qq, i, true) || 0) : [];
      const what = isBits(key) ? (bitNames(key, x).join(", ") || f.classes[0][0]) : fmtValue(x, f);
      p.classList.remove("mute"); p.innerHTML = `<b>${esc(what)}</b> <span class="mute">${esc(c.name)}</span>${mask.length ? `<br>L1C: ${esc(mask.join(", "))}` : ""}${qual.length ? `<br>${esc(state.renders.fields[q].title.replace(/^Quality flags, /, ""))}: ${esc(qual.join(", "))}` : ""}`;
      const r = { ...f, ...filterRange(key, filterOf(key)) }, s = $(".scale", legend);
      if (s && x != null && isFinite(x) && !isBits(key)) { const pc = 100 * Math.max(0, Math.min(1, r.log ? Math.log(x / r.min) / Math.log(r.max / r.min) : (x - r.min) / (r.max - r.min))); s.innerHTML = isFinite(pc) ? `<i class="pmark" style="left:${pc}%"></i>` : ""; } else if (s) s.innerHTML = "";
      return;
    }
    p.classList.add("mute"); p.textContent = hint(); const s = $(".scale", legend); if (s) s.innerHTML = "";
  }
  map.on("mousemove", e => { if (!key) return; at = e.lngLat; if (!queued) { queued = true; requestAnimationFrame(probe); } });
  map.getCanvas().addEventListener("mouseleave", () => { at = null; const p = $(".probe", legend); if (p) { p.classList.add("mute"); p.textContent = hint(); } const s = $(".scale", legend); if (s) s.innerHTML = ""; });
  const use = k => { turn++; forget(); key = state.renders.fields[k] ? k : null; sig = key ? JSON.stringify(filterOf(key)) : ""; showLegend(legend, k); if (key) draw(); };
  use.refresh = () => { if (!key) return; const now = JSON.stringify(filterOf(key)); if (now === sig) return; sig = now; draw(); redraw(); };
  return use;
}
// Filters, Product values: conditions on the captures' statistics (reports/stats.json, loaded when a condition needs it).
// "key,share,lo,hi,n": at least n% of the valid pixels between lo and hi; "key,median,lo,hi"; "key,flag,name,lt|gt,n": that flag on
// at most (lt) or at least (gt) n% of the pixels. Joined by "|", in the address as pv.
export let STATS = null, statsWait = null;
export const loadStats = () => statsWait ||= fetch("reports/stats.json").then(r => r.ok ? r.json() : {}).catch(() => ({})).then(s => {
  STATS = { edges: s.edges || {}, captures: s.captures || {} };
  const main = new Map(), swap = (name, g) => {      // TODO 164: the statistics of the georeferencing version shown (core applyGeo)
    if (!g) { if (main.has(name)) { STATS.captures[name] = main.get(name); main.delete(name); } return; }
    const m = main.get(name) || STATS.captures[name]; if (!m) return; main.set(name, m); STATS.captures[name] = m.geo?.[g] || {};
  };
  geoHooks.push(swap); for (const c of state.captures) if (c._geo) swap(c.name, c._geo);
  return STATS; });
const numOf = x => x === "" || x == null || !isFinite(+x) ? null : +x;
export const pvParts = t => (t || "").split("|").filter(Boolean).map(x => { const [k, s, a, b, n] = x.split(","); return s === "flag" ? { k, s, flag: a, op: b === "gt" ? "gt" : "lt", n: numOf(n) ?? 0 } : { k, s: s === "median" ? "median" : "share", lo: numOf(a), hi: numOf(b), n: numOf(n) ?? 0 }; }).filter(p => state.renders.fields[p.k]);
export const pvText = list => list.map(p => (p.s === "flag" ? [p.k, "flag", p.flag, p.op, p.n] : p.s === "median" ? [p.k, "median", p.lo ?? "", p.hi ?? ""] : [p.k, "share", p.lo ?? "", p.hi ?? "", p.n]).join(",")).join("|");
function shareIn(k, h, lo, hi) {               /* of the valid pixels, the share between lo and hi: from the histogram, evenly within a bin (on the log scale where the field's is) */
  const e = STATS?.edges[k], f = state.renders.fields[k]; if (!e || !h) return null; const n = h.reduce((a, b) => a + b, 0); if (!n) return null;
  const T = x => f.log ? Math.log(x) : x, L = lo ?? -Infinity, H = hi ?? Infinity; let s = 0;
  if (L < e[0]) s += h[0]; if (H > e[e.length - 1]) s += h[h.length - 1];
  for (let i = 0; i + 1 < e.length; i++) { const a = Math.max(e[i], L), b = Math.min(e[i + 1], H); if (b > a) s += h[i + 1] * (T(b) - T(a)) / (T(e[i + 1]) - T(e[i])); }
  return s / n;
}
export function pvMatch(c, p) {
  const s = STATS?.captures[c.name]?.[p.k]; if (!s || !s.n) return false;
  if (p.s === "flag") { const share = 100 * (s.f?.[p.flag] ?? 0) / s.n; return p.op === "gt" ? share >= p.n : share <= p.n; }
  if (p.s === "median") return (p.lo == null || s.p50 >= p.lo) && (p.hi == null || s.p50 <= p.hi);
  const x = shareIn(p.k, s.h, p.lo, p.hi); return x != null && 100 * x >= p.n;
}
const pvWords = p => { const f = state.renders.fields[p.k], u = f.units && f.units !== "1" ? " " + f.units : "", r = p.lo != null && p.hi != null ? `${p.lo} to ${p.hi}${u}` : p.lo != null ? `≥ ${p.lo}${u}` : p.hi != null ? `≤ ${p.hi}${u}` : "";
  return p.s === "flag" ? `${f.title}: ${p.flag} on ${p.op === "gt" ? "≥" : "≤"} ${p.n}%` : p.s === "median" ? `${f.title}: median ${r || "any"}` : `${f.title}: ${p.n}%+ of pixels ${r || "valid"}`; };
const pvFieldOptions = now => { const F = Object.entries(state.renders.fields); return uniq(F, x => [x[1].heading]).map(h => `<optgroup label="${esc(h)}">${F.filter(x => x[1].heading === h).map(([k, v]) => `<option value="${k}" ${k === now ? "selected" : ""}>${esc(fieldTitle(k, v))}</option>`).join("")}</optgroup>`).join(""); };
export function pvRow(p) {
  const f = state.renders.fields[p.k], u = f.units && f.units !== "1" ? `<span class="mute">${esc(f.units)}</span>` : "", n = `<input type="number" data-pv="n" min="0" max="100" step="any" value="${p.n}" aria-label="Per cent of the pixels">`;
  const what = f.bits ? `<select data-pv="flag" aria-label="Flag">${f.bits.map(([x]) => `<option ${x === p.flag ? "selected" : ""}>${esc(x)}</option>`).join("")}</select><span class="row nowrap"><select data-pv="op" aria-label="At most or at least"><option value="lt">On at most</option><option value="gt" ${p.op === "gt" ? "selected" : ""}>On at least</option></select>${n}<span>% of pixels</span></span>`
    : `<span class="row nowrap"><select data-pv="s" aria-label="Statistic"><option value="share">At least</option><option value="median" ${p.s === "median" ? "selected" : ""}>Median</option></select>${p.s === "median" ? "" : `${n}<span>% of pixels</span>`}</span><span class="row nowrap"><input type="number" data-pv="lo" step="any" value="${p.lo ?? ""}" placeholder="${f.min}" aria-label="From"><span>to</span><input type="number" data-pv="hi" step="any" value="${p.hi ?? ""}" placeholder="${f.max}" aria-label="To">${u}</span>`;
  return `<div class="pvrow" data-pvrow data-k="${p.k}"><div class="row nowrap"><select data-pv="k" aria-label="Product">${pvFieldOptions(p.k)}</select><button type="button" class="pvx" title="Remove this condition" aria-label="Remove this condition">×</button></div><div class="pvwhat">${what}</div></div>`;
}
export const pvNew = k => state.renders.fields[k]?.bits ? { k, s: "flag", flag: state.renders.fields[k].bits[0][0], op: "lt", n: 10 } : { k, s: "share", lo: null, hi: null, n: 10 };
export function pvReadRow(r) {
  const g = n => r.querySelector(`[data-pv=${n}]`)?.value, k = g("k"), f = state.renders.fields[k], was = r.dataset.k;
  if (was && was !== k && !!state.renders.fields[was]?.bits !== !!f.bits) return pvNew(k);   /* a value product for a flag one or back: start again */
  return f.bits ? { k, s: "flag", flag: f.bits.some(([x]) => x === g("flag")) ? g("flag") : f.bits[0][0], op: g("op") === "gt" ? "gt" : "lt", n: numOf(g("n")) ?? 10 } : { k, s: g("s") === "median" ? "median" : "share", lo: numOf(g("lo")), hi: numOf(g("hi")), n: numOf(g("n")) ?? 10 };
}
export const pvRead = el => [...el.querySelectorAll("[data-pvrow]")].map(pvReadRow);
export function rgbOverlay(map, dataset, { mode, opacity, picture }) {
  const o = { mode, opacity, picture, chosen: null, peek: null, peeks: [], group: [], list: [], trail: [], fade: 0 }, have = new Set(), leaving = new Map();   // fade: ms (the slideshow), pictures fade in and out
  const drop = n => { if (!map.style) return; const id = "rgb " + n; if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); };
  const usable = c => c && c.map_corners && c.hasImages && (!o.has || o.has(c));
  o.urlOf = c => new URL(o.picture ? o.picture(c) : url(c, "images/map.webp", dataset), location.href.split("#")[0]).href;
  // how far from the middle of the view (0 there, 1 in the corners); and how much of a picture is left there
  // (Toward the sides, which thinned and faded pictures and outlines away from the middle, was removed on 2026-12-09)
  const focusK = () => 1;
  o.kept = new Set(); o.plan = () => {};
  o.outlineFade = () => { if (!o.faded || !map.getSource("fp")) return; for (const c of o.list) if (state.footprints.has(c.name)) map.removeFeatureState({ source: "fp", id: c.name }, "fk"); o.faded = false; };
  map.rgb = o;
  function wanted() {
    if (o.sat) {                              // satellite view: the nearest to the centre first, at most satMost, without overlap if asked
      const ctr = map.getCenter(), kept = o.chosen && usable(o.chosen) ? [o.chosen] : [];
      for (const c of o.list.filter(c => c !== o.chosen && usable(c) && o.inView(c) && o.sat(c) > 0.02).map(c => [c, ctr.distanceTo(new maplibregl.LngLat(c.lon, c.lat))]).sort((a, b) => a[1] - b[1]).map(x => x[0])) {
        if (kept.length >= (o.satMost || 10)) break;
        if (o.satGap && kept.some(y => !fpClear(c, y) || !fpClear(y, c))) continue;
        kept.push(c);
      }
      return kept;
    }
    if (o.mode === "outline") return o.hoverRgb && usable(o.peek) ? [o.peek] : [];
    if (o.alone && o.chosen && o.mode !== "mosaic") return [o.chosen, ...o.group].filter(usable);   /* Isolate: the selected capture only */      // RGB under the mouse: that one, also with outlines only
    const one = [...new Set([o.peek, ...o.peeks.slice(0, 8), ...o.group, o.chosen, ...o.trail])].filter(usable);
    if (o.mode === "one" || (map.getZoom() < 3 && o.mode !== "mosaic")) return one;
    const centre = map.getCenter(), b = map.getBounds(), d = c => centre.distanceTo(new maplibregl.LngLat(c.lon, c.lat));
    if (o.mode === "mosaic") {                // the selected ones in the Stack's order; drawn: those in view, hidden ones not, the top MOSAIC_MAX
      const s = mosaicSet(), out = new Set(mosaicOut());
      const t = o.ticked?.(), all = (t ? syncStack(t, s) : mosaicFront()).slice()   /* no selection yet (starting): the Stack as kept */.reverse().map(n => state.byName.get(n)).filter(Boolean), stack = all.filter(usable);   // top first
      const drawn = stack.filter(c => !out.has(c.name) && o.inView(c)).slice(0, MOSAIC_MAX), seenNow = one.filter(c => !stack.includes(c));   // seenNow: pointed at, not in the mosaic
      o.mosaic = { total: stack.filter(c => !out.has(c.name)).length, shown: drawn.length, unmasked: s.hide.length ? drawn.filter(c => !maskable(c)).length : 0, stack: all.map(c => c.name), drawn: new Set(drawn.map(c => c.name)), nopic: new Set(all.filter(c => !usable(c)).map(c => c.name)), selected: all.length };
      return [...seenNow, ...drawn];
    }
    const seen = c => { const f = state.footprints.get(c.name); if (!f) return false; const r = bounds([c]); return !(r.getEast() < b.getWest() || r.getWest() > b.getEast() || r.getNorth() < b.getSouth() || r.getSouth() > b.getNorth()); };
    const focus = false, most = RGB_MAX;   // Pictures at once: only with fewer toward the sides
    return [...one, ...o.list.filter(c => usable(c) && !one.includes(c) && seen(c) && (!focus || o.kept.has(c.name))).sort((x, y) => d(x) - d(y)).slice(0, Math.max(0, most - one.length))];
  }
  o.draw = () => {
    const key = [o.chosen, ...o.group].filter(Boolean).map(c => c.name).join();
    if (o.fade && !o.noLines && key !== o.oneKey && o.oneData?.features.length && map.getLayer("one-line")) {   // the old outline fades out as its picture does
      if (!map.getSource("oneout")) { map.addSource("oneout", { type: "geojson", data: { type: "FeatureCollection", features: [] } }); map.addLayer({ id: "oneout-line", type: "line", source: "oneout", paint: { "line-color": map.getPaintProperty("one-line", "line-color"), "line-width": 3, "line-opacity-transition": { duration: 0, delay: 0 } } }, "one-halo"); }
      map.setPaintProperty("oneout-line", "line-color", map.getPaintProperty("one-line", "line-color")); map.setPaintProperty("oneout-line", "line-opacity-transition", { duration: 0, delay: 0 }); map.setPaintProperty("oneout-line", "line-opacity", 1); map.getSource("oneout").setData(o.oneData);
      requestAnimationFrame(() => { if (map.getLayer("oneout-line")) { map.setPaintProperty("oneout-line", "line-opacity-transition", { duration: o.fade, delay: 0 }); map.setPaintProperty("oneout-line", "line-opacity", 0); } });
    }
    if (o.fade && !o.noLines && key && key !== o.oneKey && map.getLayer("one-line")) {      // the slideshow: the outline of the new one fades in with its picture
      const to = [["one-halo", 0.55], ["one-line", 1]];
      for (const [id] of to) { map.setPaintProperty(id, "line-opacity-transition", { duration: 0, delay: 0 }); map.setPaintProperty(id, "line-opacity", 0); }
      requestAnimationFrame(() => { for (const [id, v] of to) if (map.getLayer(id)) { map.setPaintProperty(id, "line-opacity-transition", { duration: o.fade, delay: 0 }); map.setPaintProperty(id, "line-opacity", v); } });
    }
    o.oneKey = key; o.oneData = { type: "FeatureCollection", features: [...new Set([o.chosen, ...o.group])].filter(c => c && state.footprints.has(c.name)).map(c => ({ type: "Feature", properties: {}, geometry: state.footprints.get(c.name) })) };
    map.getSource("one").setData(o.oneData);
    if (o.noLines) for (const id of ["one-line", "one-halo"]) { map.setPaintProperty(id, "line-opacity-transition", { duration: 0, delay: 0 }); map.setPaintProperty(id, "line-opacity", 0); }   // the gallery without outlines
    const want = wanted(), names = new Set(want.map(c => c.name));
    for (const n of [...have]) if (!names.has(n)) {
      have.delete(n); if (!o.fade) { drop(n); continue; }
      const id = "rgb " + n; map.setPaintProperty(id, "raster-opacity-transition", { duration: o.fade, delay: 0 }); map.setPaintProperty(id, "raster-opacity", 0); leaving.set(n, setTimeout(() => { leaving.delete(n); drop(n); }, o.fade + 50));
    }
    const front = c => c === o.peek || o.peeks.includes(c), some = o.peek || o.peeks.length, seen = c => o.sat ? o.opacity * o.sat(c) : front(c) ? 1 : (some && want.length > 1 ? o.opacity * 0.5 : o.opacity) * focusK(c);   // the one pointed at stands out
    for (const c of want) {
      const id = "rgb " + c.name;
      if (leaving.has(c.name)) { clearTimeout(leaving.get(c.name)); leaving.delete(c.name); have.add(c.name); map.setPaintProperty(id, "raster-opacity", seen(c)); continue; }   // wanted again while fading out
      if (!have.has(c.name)) {
        map.addSource(id, { type: "image", url: new URL(o.picture ? o.picture(c) : url(c, "images/map.webp", dataset), location.href.split("#")[0]).href, coordinates: c.map_corners });
        map.addLayer({ id, type: "raster", source: id, paint: { "raster-fade-duration": 0, "raster-opacity": o.fade ? 0 : seen(c), "raster-opacity-transition": { duration: o.fade, delay: 0 } } }, "fp-line"); have.add(c.name); o.after?.(c); o.applyMask(c);
        if (o.fade) { const to = seen(c); requestAnimationFrame(() => { if (map.getLayer(id)) map.setPaintProperty(id, "raster-opacity", to); }); }
      } else map.setPaintProperty(id, "raster-opacity", seen(c));
    }
    // below the outlines, except in front: the chosen one(s), then what is pointed at (only as long as it is)
    const order = [...new Set(o.mode === "mosaic" ? [o.peek, ...o.peeks] : [o.peek, ...o.peeks, o.chosen, ...o.group])].filter(c => c && have.has(c.name)).reverse(), top = new Set(order.map(c => c.name));
    const rest = [...have].filter(n => !top.has(n)); if (o.mode === "mosaic") { const r = n => { const c = state.byName.get(n); return c ? mosaicRank(c) : -Infinity; }; rest.sort((a, b) => r(a) - r(b)); }   // bottom first: each moved goes on top of the last
    for (const n of rest) map.moveLayer("rgb " + n, "fp-line");
    const above = map.getLayer("tick-line") ? "tick-line" : "cluster"; for (const c of order) map.moveLayer("rgb " + c.name, above);   /* over the light fill of the selected ones, under their outlines */
    if (o.mode !== "mosaic") o.mosaic = null; o.onDraw?.();
    map.getSource("peek").setData({ type: "FeatureCollection", features: [...new Set([o.peek, ...o.peeks])].filter(c => c && state.footprints.has(c.name)).map(c => ({ type: "Feature", properties: {}, geometry: state.footprints.get(c.name) })) });
  };
  o.maskNames = () => o.mode === "mosaic" ? mosaicSet().hide : [];
  o.applyMask = c => { const names = o.maskNames(); if (!names.length || o.valueFiltered?.(c)) return; const src = o.urlOf(c);
    maskedPicture(c, src, names, dataset).then(u => { const s = map.getSource("rgb " + c.name); if (u && s && have.has(c.name) && o.urlOf(c) === src && o.maskNames().join() === names.join()) s.updateImage({ url: u, coordinates: c.map_corners }); }); };
  o.shown = () => [...have].filter(n => !leaving.has(n)).map(n => state.byName.get(n)).filter(Boolean);
  o.set = change => { Object.assign(o, change);
    if ("list" in change) { o.plan(); o.outlineFade(); } o.draw(); };
  o.refocus = () => { o.plan(); o.outlineFade(); o.draw(); };
  o.reset = () => { for (const n of [...have]) { drop(n); have.delete(n); } for (const [n, t] of leaving) { clearTimeout(t); drop(n); } leaving.clear(); };   // other pictures from now on
  o.inView = c => { const b = map.getBounds(), r = bounds([c]); return !r.isEmpty() && !(r.getEast() < b.getWest() || r.getWest() > b.getEast() || r.getNorth() < b.getSouth() || r.getSouth() > b.getNorth()); };
  map.on("moveend", () => { const left = o.trail.filter(o.inView), gone = left.length !== o.trail.length; o.trail = left; o.plan(); o.outlineFade(); if (o.mode === "all" || o.mode === "mosaic" || gone) o.draw(); });   // earlier ones go once wholly out of view
  return o;
}
export const rgbSelect = modes => `<select id="rgb" aria-label="Captures as">${modes.map(m => `<option value="${m}">${modes.length === 2 && m === "one" ? "RGB" : modes.length === 2 ? "Outline" : RGB_NAMES[m]}</option>`).join("")}</select>`, RGB_OPACITY = `<input type="range" id="opacity" min="0" max="100" aria-label="RGB opacity">`;
export const rgbControls = modes => `${rgbSelect(modes)}<label class="fade">opacity ${RGB_OPACITY}</label>`;
export function wireRgb(o, extra = []) {     // extra: modes set elsewhere (Explore's Mosaic section), not in this menu; while one is on, the menu waits
  const s = $("#rgb"), f = $("#opacity"), save = () => { try { localStorage.setItem("hypso.rgb", JSON.stringify({ mode: o.mode, opacity: o.opacity, before: o.before })); } catch { /* */ } };
  const show = () => { const other = extra.includes(o.mode); s.value = other ? "all" : o.mode; s.disabled = other; s.title = other ? "A mosaic is on: all in view, stacked (the Mosaic tab); turned off, back to what was here" : ""; f.value = Math.round(o.opacity * 100); f.disabled = o.mode === "outline"; };
  o.before ??= read("rgb", {}).before; o.saveRgb = save; o.showRgb = show;
  if (!extra.includes(o.mode) && ![...s.options].some(x => x.value === o.mode)) o.mode = "one";
  s.onchange = () => { o.set({ mode: s.value }); show(); save(); };
  f.oninput = () => o.set({ opacity: f.value / 100 }); f.onchange = save; show();
}
export const rgbStart = (mode = "one") => ({ mode, opacity: 1, ...read("rgb", {}) });   // Explore: the selected capture's picture at first (kept: what one chose)
// The map as a PNG, with a strip under it: what it shows (product, how many captures, their dates, which is on top), the
// colour scale of the product and the credits. The map keeps its drawing (preserveDrawingBuffer), so it is read as drawn.
// a PNG of the screen: never the dots, their numbers, the heatmap, the HYPSO orbit and satellite, the night side or what is
// pointed at; the outlines (all, the selected and the opened one's), the place names and grid, and the user's places and the
// cal/val sites only when ticked under Export
const MARK_LAYERS = ["nearring", "point", "cluster", "cluster-count", "heat", "pins", "peek-halo", "peek-line", "night", "satnow-past", "satnow-next", "satnow-dot", "satnow-hit", "satnow-3d", "satnow-name", "satsweep", "satsweep-glow", "satreveal", "sattrack", "fp-fill", "tick-fill", "tick-pt"];
const PNG_PARTS = { outlines: ["fp-line", "one-line", "one-halo", "oneout-line", "tick-line"], names: ["name-sea", "name-country", "name-place", "place-dot", "grid", "grid-text"], places: ["mine-fill", "mine-line", "mine-name", "sites"] };
export async function saveMapPng(map, overlay, key) {
  const ex = exportSet(), off = [...MARK_LAYERS, ...Object.entries(PNG_PARTS).filter(([k]) => !ex[k]).flatMap(([, l]) => l)];
  const was = off.filter(id => map.getLayer(id) && map.getLayoutProperty(id, "visibility") !== "none"); was.forEach(id => map.setLayoutProperty(id, "visibility", "none"));
  try { await new Promise(r => { map.once("render", r); map.triggerRepaint(); }); await shot(map, overlay, key); } finally { was.forEach(id => map.setLayoutProperty(id, "visibility", "visible")); }
}
async function shot(map, overlay, key) {
  const src = map.getCanvas(), k = (src.width / (src.clientWidth || src.width)) || 1, caps = overlay.shown().filter(c => c);
  const lines = captionOf(overlay, key, caps, `HYPSO Data Portal, ${location.host}; ${[...map.getContainer().querySelectorAll(".maplibregl-ctrl-attrib-inner")].map(e => e.textContent.trim()).filter(Boolean).join(" ") || "base map: see the portal"}`);
  await pngWithStrip(src, key, lines, k, `hypso_${overlay.mode === "mosaic" ? "mosaic" : "map"}_${key}_${lastDay(caps)}.png`);
}
const isoDay = ms => new Date(ms).toISOString().slice(0, 10), lastDay = caps => { const t = caps.map(timeOf).filter(Boolean).sort((a, b) => a - b); return t.length ? isoDay(t.at(-1)) : isoDay(Date.now()); };
function captionOf(overlay, key, caps, credit, extra = "") {
  const times = caps.map(c => timeOf(c)).filter(Boolean).sort((a, b) => a - b), d = isoDay, sats = [...new Set(caps.map(c => c.sat).filter(Boolean))].sort();
  return [`${productLabel(key)}${overlay.mode === "mosaic" ? " · mosaic" : ""}`,
    `${caps.length} capture${caps.length === 1 ? "" : "s"}${sats.length ? ` (${sats.join(", ")})` : ""}${times.length ? `, ${d(times[0]) === d(times.at(-1)) ? d(times[0]) : `${d(times[0])} to ${d(times.at(-1))}`}` : ""}${overlay.mode === "mosaic" ? `; on top: ${MOSAIC_TOPS[mosaicSet().top].toLowerCase()}${mosaicSet().hide.length ? `; left out: ${mosaicSet().hide.join(", ")}` : ""}` : ""}${extra}`,
    `Each picture is from its own day. ${credit}`];
}
async function pngWithStrip(src, key, lines, k, file) {     // the picture with a strip under it: the caption, the colour scale (Export: text off: none)
  if (!exportSet().text) lines = [];
  const W = lines.length ? Math.max(src.width, Math.round(640 * k)) : src.width, f = lines.length ? state.renders.fields[key] : null, fs = Math.round(13 * k), pad = Math.round(10 * k), bar = f && !f.classes ? Math.round(14 * k) : 0, H = lines.length ? src.height + pad * 2 + fs * 1.4 * lines.length + (bar ? bar + fs * 1.8 : 0) : src.height;
  const out = document.createElement("canvas"); out.width = W; out.height = Math.ceil(H); const g = out.getContext("2d");
  g.fillStyle = "#fff"; g.fillRect(0, src.height, W, out.height - src.height); g.drawImage(src, 0, 0);   // transparent where the picture has none
  g.fillStyle = "#111"; let y = src.height + pad + fs;
  lines.forEach((l, i) => { g.font = `${i === 0 ? "600 " : ""}${fs}px system-ui, sans-serif`; g.fillText(l, pad, y, W - 2 * pad); y += fs * 1.4; });
  if (bar) {                                  // the colour scale, as the legend draws it
    const x0 = pad, x1 = Math.min(W - pad, x0 + 360 * k), lg = g.createLinearGradient(x0, 0, x1, 0); f.stops.forEach((s, i) => lg.addColorStop(i / Math.max(1, f.stops.length - 1), s));
    g.fillStyle = lg; g.fillRect(x0, y - fs * 0.6, x1 - x0, bar); g.fillStyle = "#111"; g.font = `${Math.round(fs * 0.9)}px system-ui, sans-serif`;
    const at = v => x0 + (x1 - x0) * (f.log ? Math.log(v / f.min) / Math.log(f.max / f.min) : (v - f.min) / (f.max - f.min)), num = v => String(+v.toPrecision(3));
    const ticks = f.log ? [f.min, 0.01, 0.1, 1, 10, 100, f.max].filter((v, i, a) => v >= f.min && v <= f.max && a.indexOf(v) === i) : [f.min, (f.min + f.max) / 2, f.max];
    ticks.forEach((v, i) => { g.textAlign = i === 0 ? "left" : i === ticks.length - 1 ? "right" : "center"; g.fillText(num(v), at(v), y - fs * 0.6 + bar + fs); });
    g.textAlign = "left"; if (f.units && f.units !== "1") g.fillText(f.units, x1 + 8 * k, y - fs * 0.6 + bar * 0.8);
  }
  const blob = await new Promise(r => out.toBlob(r, "image/png")); if (!blob) throw Error("the map could not be read (a base map without CORS?)");
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob); a.download = file; document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
}
// Export (Mosaic tab): the pixel size (0: the finest picture's own; else ground metres), the area (the view, all the
// captures of the mosaic, or one's region: the caller gives it as [west, south, east, north] or null for all), a cap in
// megapixels (the pixels get coarser to keep under it), and for PNG the base map (then it is the map as on the screen).
export const EXPORT_CAP_MAX = 50;
export const exportSet = () => { const s = { px: 0, area: "view", cap: 8, base: false, text: true, names: true, places: false, outlines: false, ...read("mosaicExport", {}) };
  s.px = Math.max(0, +s.px || 0); s.cap = Math.max(0.1, Math.min(EXPORT_CAP_MAX, +s.cap || 8)); return s; };
const R = 6378137, mercLat = y => 2 * Math.atan(Math.exp(y / R)) - Math.PI / 2, mercXY = (lon, lat) => [R * lon * Math.PI / 180, R * Math.log(Math.tan(Math.PI / 4 + Math.max(-85.05, Math.min(85.05, lat)) * Math.PI / 360))];
const boxOf = c => { const [[w, n], [e], [, so]] = c.map_corners, [x0, yT] = mercXY(w, n), [x1, yB] = mercXY(e, so); return [x0, x1, yT, yB]; };
function gridOf(boxes, area, natives, s) {           // the grid over the area: [x0, x1, yTop, yBottom] in Web Mercator, the pixel
  let [X0, X1, YT, YB] = [Math.min(...boxes.map(x => x[0])), Math.max(...boxes.map(x => x[1])), Math.max(...boxes.map(x => x[2])), Math.min(...boxes.map(x => x[3]))];
  if (area) { const [a0, a3] = mercXY(area[0], area[1]), [a1, a2] = mercXY(area[2], area[3]); X0 = Math.max(X0, a0); X1 = Math.min(X1, a1); YT = Math.min(YT, a2); YB = Math.max(YB, a3); }
  if (!(X1 > X0 && YT > YB)) return null;
  const k = 1 / Math.cos(mercLat((YT + YB) / 2));     // Web Mercator metres per ground metre there
  let px = s.px ? s.px * k : Math.min(...natives.filter(n => n > 0)); if (!Number.isFinite(px)) px = (X1 - X0) / 2000;
  const most = s.cap * 1e6, capped = (X1 - X0) * (YT - YB) / (px * px) > most; if (capped) px = Math.sqrt((X1 - X0) * (YT - YB) / most);
  return { X0, X1, YT, YB, px, W: Math.max(1, Math.round((X1 - X0) / px)), H: Math.max(1, Math.round((YT - YB) / px)), metres: px / k, capped };
}
// what a save would make, before reading the pictures (their sizes as drawn on the map; else a guess)
export function exportPlan(map, overlay, area) {
  const caps = overlay.shown().filter(c => c.map_corners); if (!caps.length) return null; const s = exportSet(), boxes = caps.map(boxOf);
  const natives = caps.map((c, i) => { const im = map.getSource("rgb " + c.name)?.image; return im?.width ? (boxes[i][1] - boxes[i][0]) / im.width : 0; });
  const g = gridOf(boxes, area, natives, s); return g && { ...g, captures: caps.length, mb: g.W * g.H * 8 / 1e6 };
}
const MOSAIC_MASK = s => maskTest(s.hide);
async function mosaicLayers(overlay, key, dataset, valued, progress) {   // the pictures (or values) and masks, bottom first
  const s = mosaicSet(), bits = MOSAIC_MASK(s), caps = overlay.shown().filter(c => c.map_corners).sort((a, b) => mosaicRank(a, s) - mosaicRank(b, s));
  if (!caps.length) throw Error("no pictures in the mosaic now");
  const layers = []; let done = 0;
  for (const c of caps) {
    const [v, m] = await Promise.all([valued ? (hasValues(c, key) ? valuesOf(c, key, dataset) : null) : pixelsOf(o2url(overlay, c)), bits && maskable(c) ? valuesOf(c, "flags", dataset) : null]);
    if (v) layers.push({ c, v, m, box: boxOf(c) }); progress(++done, caps.length);
  }
  if (!layers.length) throw Error(valued ? "none of these pictures has its values yet" : "the pictures could not be read");
  return { layers, bits, s };
}
function compose(layers, bits, g, valued) {          // nearest pixel, bottom to top, masked pixels let the ones under show
  const { X0, YT, px, W, H } = g, N = W * H;
  const source = valued ? new Float32Array(N) : new Uint16Array(N), val = valued ? new Float32Array(N).fill(NaN) : null, rgb = valued ? null : [new Uint16Array(N), new Uint16Array(N), new Uint16Array(N)];
  layers.forEach((l, k) => {
    const [cx0, cx1, cyT, cyB] = l.box, { w, h, d } = l.v, m = l.m;
    const i0 = Math.max(0, Math.floor((cx0 - X0) / px)), i1 = Math.min(W, Math.ceil((cx1 - X0) / px)), j0 = Math.max(0, Math.floor((YT - cyT) / px)), j1 = Math.min(H, Math.ceil((YT - cyB) / px));
    for (let j = j0; j < j1; j++) {
      const y = YT - (j + 0.5) * px, v = Math.floor((cyT - y) / (cyT - cyB) * h); if (v < 0 || v >= h) continue;
      for (let i = i0; i < i1; i++) {
        const x = X0 + (i + 0.5) * px, u = Math.floor((x - cx0) / (cx1 - cx0) * w); if (u < 0 || u >= w) continue;
        const q = v * w + u; if (!d[q * 4 + 3]) continue;
        if (m) { const mq = Math.min(m.h - 1, Math.floor(v * m.h / h)) * m.w + Math.min(m.w - 1, Math.floor(u * m.w / w)); if (m.d[mq * 4 + 3] && bits((m.d[mq * 4] << 8) | m.d[mq * 4 + 1])) continue; }
        const o = j * W + i;
        if (valued) { const x2 = valueAt(l.v, q, false); if (x2 == null || !Number.isFinite(x2)) continue; val[o] = x2; } else { rgb[0][o] = d[q * 4]; rgb[1][o] = d[q * 4 + 1]; rgb[2][o] = d[q * 4 + 2]; }
        source[o] = k + 1;
      }
    }
  });
  return { source, val, rgb };
}
// The mosaic as a PNG from the pictures themselves (no base map, transparent where none), at the Export pixel size and area,
// with the caption and colour scale under it. With "base map" ticked: the map as on the screen (saveMapPng).
export async function saveMosaicPng(map, overlay, key, dataset, area, progress = () => {}) {
  const ex = exportSet(); if (ex.base) { await saveMapPng(map, overlay, key); return null; }
  const { layers, bits } = await mosaicLayers(overlay, key, dataset, false, progress);
  const g = gridOf(layers.map(l => l.box), area, layers.map(l => (l.box[1] - l.box[0]) / l.v.w), ex); if (!g) throw Error("the pictures are not in the area");
  const { source, rgb } = compose(layers, bits, g, false), cv = document.createElement("canvas"); cv.width = g.W; cv.height = g.H;
  const cx = cv.getContext("2d"), im = cx.createImageData(g.W, g.H);
  for (let o = 0; o < g.W * g.H; o++) if (source[o]) { im.data[o * 4] = rgb[0][o]; im.data[o * 4 + 1] = rgb[1][o]; im.data[o * 4 + 2] = rgb[2][o]; im.data[o * 4 + 3] = 255; }
  cx.putImageData(im, 0, 0);
  const caps = layers.map(l => l.c), lines = captionOf(overlay, key, caps, `HYPSO Data Portal, ${location.host}`, `; pixels of ${Math.round(g.metres)} m`);
  await pngWithStrip(cv, key, lines, Math.max(1, g.W / 1200), `hypso_mosaic_${key}_${lastDay(caps)}.png`);
  return { captures: layers.length, width: g.W, height: g.H, metres: g.metres };
}
// The mosaic as a GeoTIFF (EPSG:3857, north up): the pictures drawn now, stacked as on the map (bottom first) with the
// mosaic's masks, on one grid over the Export area (its pixel size, under its cap), and a band "source": which
// capture each pixel is from (1, 2, ... as the items source_1, source_2, ... say; 0: none). A product with values (chl, spm,
// ...): its values (float32, NaN: none), as the pictures hold them (half floats, about 3 significant digits); else the
// picture's red, green and blue (uint16, 0 to 255). Nearest pixel, no new processing: for analysis, the products themselves.
async function pixelsOf(src) {
  const bm = await fetch(src).then(r => r.ok ? r.blob() : null).then(b => b && createImageBitmap(b)).catch(() => null); if (!bm) return null;
  const cv = document.createElement("canvas"); cv.width = bm.width; cv.height = bm.height; const g = cv.getContext("2d", { willReadFrequently: true }); g.drawImage(bm, 0, 0);
  return { w: bm.width, h: bm.height, d: g.getImageData(0, 0, bm.width, bm.height).data };
}
export async function saveMosaicTiff(map, overlay, key, dataset, area, progress = () => {}) {
  const { geotiffBytes } = await import("./geotiff.js");
  const f = state.renders.fields[key], valued = !!f && !f.classes && !f.bits && key !== "l1c", ex = exportSet();
  const { layers, bits, s } = await mosaicLayers(overlay, key, dataset, valued, progress);
  const g = gridOf(layers.map(l => l.box), area, layers.map(l => (l.box[1] - l.box[0]) / l.v.w), ex); if (!g) throw Error("the pictures are not in the area");
  const { X0, YT, px, W, H } = g, { source, val, rgb } = compose(layers, bits, g, valued);
  const unit = f?.units && f.units !== "1" ? ` [${f.units}]` : "", times = layers.map(l => timeOf(l.c)).filter(Boolean).sort((a, b) => a - b), day = ms => new Date(ms).toISOString().slice(0, 10);
  const meta = { product: productLabel(key), product_key: key, units: f?.units || "", made: new Date().toISOString().slice(0, 19) + "Z", portal: location.host, captures: String(layers.length),
    dates: times.length ? `${day(times[0])} to ${day(times.at(-1))}` : "", on_top: MOSAIC_TOPS[s.top].toLowerCase(), left_out: s.hide.join(", ") || "nothing", which_captures: "the selected ones, in the order of the Stack",
    pixel_metres: g.metres.toFixed(1), pixel_web_mercator: px.toFixed(2), how: "nearest pixel of the portal's map pictures (Web Mercator), stacked bottom to top as on the map; values as the pictures hold them (half floats, about 3 significant digits); a view, not a product: use the products for analysis",
    ...Object.fromEntries(layers.map((l, k) => [`source_${k + 1}`, `${l.c.name} ${l.c.time || ""} ${l.c.sat || ""}`.trim()])) };
  const bands = valued ? [{ name: `${productLabel(key)}${unit}`, data: val }, { name: "source (capture number, see source_N; 0 none)", data: source }]
    : [{ name: "red", data: rgb[0] }, { name: "green", data: rgb[1] }, { name: "blue", data: rgb[2] }, { name: "source (capture number, see source_N; 0 none)", data: source }];
  const bytes = geotiffBytes({ width: W, height: H, bands, type: valued ? "float32" : "uint16", x0: X0, yTop: YT, px, meta, nodata: valued ? NaN : null, description: `HYPSO mosaic: ${productLabel(key)}, ${layers.length} captures` });
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([bytes], { type: "image/tiff" })); a.download = `hypso_mosaic_${key}_${times.length ? day(times.at(-1)) : day(Date.now())}.tif`;
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return { captures: layers.length, width: W, height: H, metres: g.metres };
}
const o2url = (overlay, c) => overlay.urlOf(c);
