// HYPSO Data Portal, validation.js: TODO 174: HYPSO's remote-sensing reflectance against in-situ measurements (AERONET-OC,
// WATERHYPERNET). The numbers are made by portal.build.validation (hypso-calval's matchups, hypso-analysis' filters and
// statistics) into reports/validation.json and reports/validation/<capture>.json; this module only shows them: the
// Validation page, a page per site, and the In-situ matchups part of a capture.
import { $, METHODS, SITE, api, esc, may, page, state, table } from "./core.js";
import { dataSheet, foldBox, wireFolds } from "./capture.js";
import { css, makeMap, ready, wireBase } from "./maps.js";
import { notFound } from "../app.js";
import { citations, copyable, ext, infoPage, portalLink, toyboxBibtex, toyboxText, wireCopy } from "./pages.js";
import { AUTHOR } from "./settings.js";

/* each HYPSO satellite is validated on its own, never pooled (portal.build.validation HYPSO_SATELLITES): HYPSO-2's files
   in reports/validation.json and reports/validation/, HYPSO-1's the same in reports/validation/hypso1/; ?hypso=HYPSO-1 on
   the page's address. A capture's own file is in reports/validation/ whatever its satellite */
const HYPSO_SATS = { "HYPSO-2": "", "HYPSO-1": "hypso1" }, FIRST_SAT = "HYPSO-2";
const hypsoOf = x => x in HYPSO_SATS ? x : FIRST_SAT;                     // from ?hypso= or a capture's satellite
const dirOf = h => HYPSO_SATS[h] ? `reports/validation/${HYPSO_SATS[h]}` : "reports/validation";
const hq = h => h === FIRST_SAT ? "" : `?hypso=${encodeURIComponent(h)}`;   // a link's query for the HYPSO satellite
const asked = {};
/* a HYPSO satellite's overview (statistics and every pair), once per page load; null when the portal has none */
export const loadValidation = (h = FIRST_SAT) => asked[h] || (asked[h] = fetch(HYPSO_SATS[h] ? `${dirOf(h)}/validation.json` : "reports/validation.json").then(r => r.ok ? r.json() : null).catch(() => null));
/* the overview a capture is in: its satellite's */
export const validationOf = c => loadValidation(hypsoOf(c.satellite));
const NAMES = { ...METHODS, pace_oci: "PACE OCI", s3a_olci: "Sentinel-3A OLCI", s3b_olci: "Sentinel-3B OLCI", aeronet_oc: "AERONET-OC", hypernets: "WATERHYPERNET" };
const nameOf = m => NAMES[m] || m;
const SHAPES = ["circle", "square", "triangle", "diamond", "down", "plus", "hexagon"], DASHES = ["", "6 3", "2 3", "9 3 2 3", "4 2 1 2", "1 2", "8 2"];
/* the operational level-2 products (PACE OCI, Sentinel-3 OLCI), compared at HYPSO's matchups: greys, HYPSO's
   methods shades of the accent; a method keeps its style whatever else is shown (by its place among all of its kind) */
const isSensor = m => /^(pace_oci|s3[ab]_olci)/.test(m);
const styleOf = (m, all) => { const kind = all.filter(x => isSensor(x) === isSensor(m)), j = Math.max(0, kind.indexOf(m)); return isSensor(m) ? 4 + j % 3 : j % 4; };
const whose = ms => ms.length === 1 && isSensor(ms[0]) ? nameOf(ms[0]) : ms.some(isSensor) ? "Satellite" : "HYPSO";      // the axis' name: HYPSO, the satellite, or satellites
/* the two kinds of method, each a field of check boxes: [key, its name, which methods, its tooltip] */
const KINDS = [["hypso", "HYPSO", m => !isSensor(m), "HYPSO's Rrs from each atmospheric correction"],
  ["operational", "Operational L2", isSensor, "The missions' own level-2 Rrs at HYPSO's matchups: NASA's PACE OCI (L2 AOP) and EUMETSAT's Sentinel-3 OLCI (L2 WFR, its recommended flags)"]];
const fmt = (v, d = 3) => v == null || !isFinite(v) ? "" : Math.abs(v) >= 1000 || (Math.abs(v) < 0.001 && v !== 0) ? v.toExponential(2) : String(+v.toPrecision(d));
const capLink = c => `#/captures/${encodeURIComponent(c)}/validation`;
const phone = () => innerWidth < 600;            // a phone: the charts drawn narrower, so their text stays readable
const wideW = () => phone() ? 400 : innerWidth >= 1600 ? 900 : 700;   // a chart across the page: wider on a wide screen, so its text does not grow
/* a section of the page: folds, and stays as it was left (foldBox, as on the home page and in a capture) */
const part = (key, title, inner, shut = false) => foldBox("val-" + key, title, inner, "", shut);
/* rows in the order of the bands (or sites, or groups: as they first come), then of the methods (HYPSO's first, as the
   build lists them) */
function ordered(rows, order, key = "band") {
  const first = new Map(); rows.forEach((x, i) => first.has(x[key]) || first.set(x[key], i));
  const rank = (a, b) => typeof a === "number" && typeof b === "number" ? a - b : first.get(a) - first.get(b);
  return [...rows].sort((a, b) => rank(a[key], b[key]) || order.indexOf(a.method) - order.indexOf(b.method));
}
const OWT_ABOUT = "Optical water types by pyOWT (Bi and Hieronymi 2024), from each Rrs spectrum's shape and brightness: 1, 2, 3a, 3b, 4a, 4b, 5a, 5b, 6 and 7, from clear to turbid water. AVW: the apparent visible wavelength (Vandermeulen et al. 2020), the Rrs-weighted harmonic mean of the wavelengths, low for blue water and high for green to brown water. Classified by hypso-analysis' owt module";
const ABOUT = v => `Matchups by hypso-calval (its calval window: ${v.settings.box_size} × ${v.settings.box_size} pixels around the site, flagged pixels left out, AERONET-OC within ${v.settings.max_time_diff_min} min and WATERHYPERNET within ${v.settings.hypernets_max_time_diff_min} min of the capture, sun zenith up to ${v.settings.aeronet_sza_max}°). Pairs and statistics by hypso-analysis with its default filters: a method's window is left out when fewer than ${v.settings.filters.min_percent_valid} % of its pixels are valid or its CV (405 to 570 nm) is above ${v.settings.filters.cv_max}, a single value when it is more than ${v.settings.filters.std_max} robust standard deviations from the method's others. MdSA: median symmetric accuracy. Bias: median ratio of HYPSO to in-situ. Slope and R²: type II regression.`;

function marker(i, x, y, r = 3.6) {             // the method's marker: shape by its style (styleOf)
  const s = SHAPES[i % SHAPES.length]; x = +x; y = +y;
  if (s === "circle") return `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  if (s === "square") return `<rect x="${x - r * 0.85}" y="${y - r * 0.85}" width="${r * 1.7}" height="${r * 1.7}"/>`;
  if (s === "triangle") return `<path d="M${x} ${y - r * 1.1}L${x + r} ${y + r * 0.8}L${x - r} ${y + r * 0.8}z"/>`;
  if (s === "down") return `<path d="M${x} ${y + r * 1.1}L${x + r} ${y - r * 0.8}L${x - r} ${y - r * 0.8}z"/>`;
  if (s === "plus") { const w = r * 0.42, q = r * 1.05; return `<path d="M${x - w} ${y - q}H${x + w}V${y - w}H${x + q}V${y + w}H${x + w}V${y + q}H${x - w}V${y + w}H${x - q}V${y - w}H${x - w}z"/>`; }
  if (s === "hexagon") return `<path d="${[0, 1, 2, 3, 4, 5].map(k => `${k ? "L" : "M"}${(x + r * 1.05 * Math.cos(Math.PI / 3 * k)).toFixed(1)} ${(y + r * 1.05 * Math.sin(Math.PI / 3 * k)).toFixed(1)}`).join("")}z"/>`;
  return `<path d="M${x} ${y - r * 1.2}L${x + r} ${y}L${x} ${y + r * 1.2}L${x - r} ${y}z"/>`;
}
const legend = (methods, reference, all = methods) => `<div class="vlegend">${reference ? `<span><svg viewBox="0 0 22 12" width="22" height="12" class="vchart"><g class="ref"><path d="M1 6H21"/>${marker(0, 11, 6, 3)}</g></svg>${esc(nameOf(reference))}</span>` : ""}${methods.map(m => { const i = styleOf(m, all); return `<span><svg viewBox="0 0 22 12" width="22" height="12" class="vchart"><g class="s${i}"><path d="M1 6H21" stroke-dasharray="${DASHES[i]}"/>${marker(i, 11, 6, 3)}</g></svg>${esc(nameOf(m))}</span>`; }).join("")}</div>`;

/* axes: linear or logarithmic; ticks at 1, 2 and 5 of each decade, or at 1 and 3, or at the decades (log: the first of these
   with at most `most` ticks), or at round steps (linear) */
function scale(lo, hi, a, b, log) {
  const f = log ? Math.log10 : x => x, l = f(lo), h = f(hi);
  return v => a + (f(v) - l) / ((h - l) || 1) * (b - a);
}
function ticks(lo, hi, log, most = 7) {
  if (log) {
    const at = ms => { const out = []; for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) for (const m of ms) { const v = +(m * 10 ** e).toPrecision(6); if (v >= lo * 0.999 && v <= hi * 1.001) out.push(v); } return out; };
    for (const ms of [[1, 2, 5], [1, 3], [1]]) { const out = at(ms); if (out.length <= most) return out; }
    const out = at([1]), every = Math.ceil(out.length / most); return out.filter((_, i) => i % every === 0);
  }
  const step = 10 ** Math.floor(Math.log10((hi - lo) / 4 || 1)), n = [1, 2, 5, 10].find(k => (hi - lo) / (k * step) <= 6) * step;
  const out = []; for (let v = Math.ceil(lo / n) * n; v <= hi + n * 1e-9; v += n) out.push(+v.toPrecision(10)); return out;
}
const tick = v => String(+v.toPrecision(3));           // 0.0005, not 5.00e-4
function frame(W, H, P, xs, ys, xt, yt, xlab, ylab, xfmt = tick, yfmt = tick) {
  return `<g class="axis">${xt.map(v => `<path d="M${xs(v)} ${P.t}V${H - P.b}" class="grid"/><text x="${xs(v)}" y="${H - P.b + 15}" text-anchor="middle">${xfmt(v)}</text>`).join("")}
    ${yt.map(v => `<path d="M${P.l} ${ys(v)}H${W - P.r}" class="grid"/><text x="${P.l - 5}" y="${ys(v) + 4}" text-anchor="end">${yfmt(v)}</text>`).join("")}
    <rect x="${P.l}" y="${P.t}" width="${W - P.l - P.r}" height="${H - P.t - P.b}" class="box"/>
    <text x="${(P.l + W - P.r) / 2}" y="${H - 4}" text-anchor="middle" class="lab">${xlab}</text><text transform="translate(12 ${(P.t + H - P.b) / 2}) rotate(-90)" text-anchor="middle" class="lab">${ylab}</text></g>`;
}
const RRS = "R<tspan dy=\"3\" font-size=\"9\">rs</tspan><tspan dy=\"-3\"> (sr⁻¹)</tspan>";

/* in-situ (or, in the Satellites view, a satellite) against HYPSO at one band, every method; a point opens its capture's matchups */
const IN_SITU = ["aeronet_oc", "hypernets"];
function scatter(pairs, methods, reference, small = false) {
  const W = small ? 300 : phone() ? 380 : 460, H = small ? 290 : phone() ? 360 : 420, P = small ? { l: 60, r: 10, t: 10, b: 40 } : { l: 58, r: 14, t: 12, b: 42 };
  const ok = pairs.filter(p => p[6] > 0 && p[7] > 0);
  if (!ok.length) return `<p class="mute">No pairs with values at this band.</p>`;
  const v = ok.flatMap(p => [p[6], p[7]]), lo = Math.min(...v) / 1.3, hi = Math.max(...v) * 1.3;
  const xs = scale(lo, hi, P.l, W - P.r, true), ys = scale(lo, hi, H - P.b, P.t, true), t = ticks(lo, hi, true, small ? 4 : phone() ? 5 : 7);
  const x = IN_SITU.includes(reference) ? "in-situ" : nameOf(reference);
  const dots = ok.map(p => { const i = styleOf(p[4], methods); return `<a href="${capLink(p[1])}"><g class="s${i}${p[8] ? " out" : ""}">${marker(i, xs(p[6]).toFixed(1), ys(p[7]).toFixed(1))}<title>${esc(`${p[3].slice(0, 10)} ${p[2]}, ${nameOf(p[4])}: ${x} ${fmt(p[6])}, ${isSensor(p[4]) ? nameOf(p[4]) : "HYPSO"} ${fmt(p[7])}${p[8] ? ` (left out: ${p[8]})` : ""}`)}</title></g></a>`; }).join(""), who = whose([...new Set(ok.map(p => p[4]))]);
  return `<svg class="vchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(nameOf(reference))} against ${who}">${frame(W, H, P, xs, ys, t, t, `${esc(nameOf(reference))} ${RRS}`, `${who} ${RRS}`)}<path d="M${xs(lo)} ${ys(lo)}L${xs(hi)} ${ys(hi)}" class="one"/>${dots}</svg>`;
}

/* HYPSO / in-situ over time at one band; o.what: another ratio's name (the Methods view: one method / the other; the
   Satellites view: HYPSO / the satellite), after the method's name when there are several */
function overTime(pairs, methods, o = {}) {
  const n = phone(), W = wideW(), H = n ? 280 : 260, P = { l: 52, r: 14, t: 12, b: 42 };
  const ok = pairs.filter(p => p[6] > 0 && p[7] > 0 && !p[8]);
  if (!ok.length) return `<p class="mute">No pairs with values at this band.</p>`;
  const t = ok.map(p => Date.parse(p[3] + "Z")), r = ok.map(p => p[7] / p[6]), t0 = Math.min(...t) - 864e5 * 10, t1 = Math.max(...t) + 864e5 * 10;
  const lo = Math.min(0.5, ...r) / 1.1, hi = Math.max(2, ...r) * 1.1, xs = scale(t0, t1, P.l, W - P.r, false), ys = scale(lo, hi, H - P.b, P.t, true);
  const months = []; for (let d = new Date(t0); d <= t1; d.setUTCMonth(d.getUTCMonth() + 1)) { d.setUTCDate(1); if (+d >= t0) months.push(+d); }
  const every = Math.ceil(months.length / (n ? 4 : 8)), mt = months.filter((_, i) => i % every === 0);
  const dots = ok.map((p, k) => { const i = styleOf(p[4], methods); return `<a href="${capLink(p[1])}"><g class="s${i}">${marker(i, xs(t[k]).toFixed(1), ys(r[k]).toFixed(1))}<title>${esc(`${p[3].slice(0, 10)} ${p[2]}, ${o.what ? `${methods.length > 1 ? `${nameOf(p[4])}: ` : ""}${o.what}` : `${nameOf(p[4])}: ${isSensor(p[4]) ? nameOf(p[4]) : "HYPSO"} / in-situ`} ${fmt(r[k])}`)}</title></g></a>`; }).join(""), what = o.what || `${whose([...new Set(ok.map(p => p[4]))])} / in-situ`;
  return `<svg class="vchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(what)} over time">${frame(W, H, P, xs, ys, mt, ticks(lo, hi, true), "Date", esc(what), v => new Date(v).toISOString().slice(0, 7))}<path d="M${P.l} ${ys(1)}H${W - P.r}" class="one"/>${dots}</svg>`;
}

/* the spectra of one matchup: in-situ and each method, on their own bands (lines) and at the in-situ bands (markers) */
function spectrum(sources, reference) {
  const W = phone() ? 400 : 700, H = phone() ? 300 : 320, P = { l: 62, r: 14, t: 12, b: 42 };
  const all = sources.flatMap(s => [...(s.native || []), ...(s.aeronet || [])]).filter(p => p[1] != null);
  if (!all.length) return `<p class="mute">No spectra.</p>`;
  const w0 = Math.max(380, Math.min(...all.map(p => p[0])) - 5), w1 = Math.min(900, Math.max(...all.map(p => p[0])) + 5);
  const vals = all.filter(p => p[0] >= w0 && p[0] <= w1).map(p => p[1]), lo = Math.min(0, ...vals), hi = Math.max(...vals) * 1.08;
  const xs = scale(w0, w1, P.l, W - P.r, false), ys = scale(lo, hi, H - P.b, P.t, false);
  const methods = sources.filter(s => s.source !== reference).map(s => s.method);
  const line = pts => pts.filter(p => p[1] != null && p[0] >= w0 && p[0] <= w1).map((p, k) => `${k ? "L" : "M"}${xs(p[0]).toFixed(1)} ${ys(p[1]).toFixed(1)}`).join("");
  const draw = (s, cls, i) => `<g class="${cls}">${s.native ? `<path d="${line(s.native)}" fill="none" stroke-dasharray="${cls === "ref" ? "" : DASHES[i]}"/>` : s.aeronet ? `<path d="${line(s.aeronet)}" fill="none"/>` : ""}${(s.aeronet || []).filter(p => p[1] != null && p[0] >= w0 && p[0] <= w1).map(p => `${marker(i, xs(p[0]).toFixed(1), ys(p[1]).toFixed(1), 3.2)}`).join("")}<title>${esc(nameOf(s.method))}</title></g>`;
  const ref = sources.find(s => s.source === reference);
  return `<svg class="vchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Spectra of the matchup">${frame(W, H, P, xs, ys, ticks(w0, w1, false), ticks(lo, hi, false), "Wavelength (nm)", RRS)}${sources.filter(s => s.source !== reference).map(s => { const i = styleOf(s.method, methods); return draw(s, `s${i}`, i); }).join("")}${ref ? draw(ref, "ref", 0) : ""}</svg>`;
}

/* a table as the portal's spreadsheet (dataSheet: sorted by a column, Find, CSV, columns resized): cols [title, value,
   (unused), link]; numbers to 4 significant digits and kept numbers (they sort as numbers, CSV keeps them); a column
   with a link makes the rows open it */
const num = v => typeof v === "number" && isFinite(v) ? +v.toPrecision(4) : v ?? "";
function sheet(el, cols, rows, name = "validation", csv = true) {
  const link = cols.find(c => c[3]), data = rows.map(r => Object.assign(cols.map(c => num(c[1](r))), { src: r }));
  dataSheet(el, cols.map(c => c[0]), data, { name, open: link ? (a, check) => check || (location.hash = link[3](a.src)) : null, csv });
}
/* WATERHYPERNET's own values are shown (charts, statistics, tables) but never given as files: its data are shared under CC BY-ND,
   which allows no changed copies (these are normalised and resampled), and only with registered users (the user, 2026-12-26).
   portal.build.validation leaves them out of the files (NO_FILES); its tables of values here have no CSV button */
const closed = network => network === "hypernets";
const noFiles = () => `<p class="mute small">WATERHYPERNET's values are shown on these pages but are in no file to download: its data are shared under the CC BY-ND licence, which allows no changed copies (these are normalised and resampled), and only with registered users. Download them from ${ext("https://waterhypernet.org/data/", "WATERHYPERNET")}.</p>`;
const lowHigh = (title, k, f = 1) => [[`${title} low`, x => x[k + "_low"] == null ? null : f * x[k + "_low"]], [`${title} high`, x => x[k + "_high"] == null ? null : f * x[k + "_high"]]];
const E3 = v => v == null ? null : 1e3 * v;        // sr-1 to 10-3 sr-1, as in the papers

/* the Analysis view: hypso-analysis' report against the network chosen (its figures and main tables, as in the papers),
   made by portal.build.validation into reports/validation/report/<network>/ */
const FIGURE_ORDER = ["metrics_by_wavelength", "pooled_scatter", "errors_by_wavelength", "scatter_", "bland_altman_", "residuals", "spectra", "spectra_by_site", "matchup_spectra_", "shapes", "spectral_angle", "roughness", "variation", "retrieval_rate", "by_solar_zenith", "by_aod", "by_owt", "owt_sites", "owt_agreement", "site_map",
  "ratio_vs_wavelength", "scatter_bands", "foq_factor"];
const figureRank = n => { const i = FIGURE_ORDER.findIndex(k => k.endsWith("_") ? n.startsWith(k) : n === k); return i < 0 ? FIGURE_ORDER.length : i; };
const shortCaption = c => (c || "").split(" Dataset ")[0];
const figureList = (list, base) => `<div class="afigs">${[...list].sort((a, b) => figureRank(a.name) - figureRank(b.name) || (a.name < b.name ? -1 : 1)).map(f => `<figure class="${f.inches >= 6 ? "wide" : ""}"><a href="${base}/figures/${f.name}.png" target="_blank" rel="noopener"><img src="${base}/figures/${f.name}.png" alt="${esc(shortCaption(f.caption))}" loading="lazy" style="${f.inches ? `max-width:${Math.round(f.inches * 110)}px` : ""}"></a><figcaption class="mute small" title="${esc(f.caption)}">${esc(shortCaption(f.caption))} <a href="${base}/figures/${f.name}.pdf" title="The figure as PDF">PDF</a></figcaption></figure>`).join("")}</div>`;
const fileLinks = (names, base) => `<p class="small dlonly">${names.map(n => `<a href="${base}/tables/${encodeURIComponent(n)}" download>${esc(n)}</a>`).join(" · ")}</p>`;

/* MdSA or bias against wavelength, one line per method (HYPSO against WATERHYPERNET on each HYPSO band); a whisker that
   reaches further than half the values' spread beyond them is cut there (its tooltip keeps the whole interval) */
function overWavelength(rows, methods, key, label, one = null, o = {}) {   // o.wide: overTime's shape; o.small: three in a row; o.log: log axis; o.ci: whiskers (key_low, key_high), named o.whiskers (default "95 %"); o.dodge: nm between methods; o.name: the line's name in tooltips
  const n = phone(), W = n ? 400 : o.wide ? wideW() : o.small ? 420 : 560, H = n ? 280 : o.wide ? 260 : o.small ? 250 : 280, P = { l: 56, r: 14, t: 12, b: 42 };
  const ok = rows.filter(r => r[key] != null && isFinite(r[key]) && (!o.log || r[key] > 0));
  if (!ok.length) return `<p class="mute">No values.</p>`;
  const f = o.log ? Math.log10 : x => x, g = o.log ? x => 10 ** x : x => x, at = [...ok.map(r => f(r[key])), ...(one != null ? [f(one)] : [])], a = Math.min(...at), b = Math.max(...at), room = 0.5 * ((b - a) || (o.log ? 1 : Math.abs(a) || 1));
  const cut = x => g(Math.min(b + room, Math.max(a - room, f(x))));
  const low = r => o.ci && isFinite(r[key + "_low"]) && (!o.log || r[key + "_low"] > 0) ? cut(r[key + "_low"]) : r[key], high = r => o.ci && isFinite(r[key + "_high"]) ? cut(r[key + "_high"]) : r[key];
  const w = ok.map(r => r.wavelength_nm), v = ok.flatMap(r => [r[key], low(r), high(r)]), w0 = Math.min(...w) - 8, w1 = Math.max(...w) + 8;
  let lo = Math.min(one ?? Infinity, ...v), hi = Math.max(one ?? -Infinity, ...v);
  if (o.log) { lo /= 1.12; hi *= 1.12; } else { const pad = (hi - lo) * 0.06 || 1; lo -= pad; hi += pad; }
  const xs = scale(w0, w1, P.l, W - P.r, false), ys = scale(lo, hi, H - P.b, P.t, !!o.log), lt = o.log ? ticks(lo, hi, true) : [], yt = lt.length >= 3 ? lt : ticks(lo, hi, false);
  const drawn = methods.filter(m => ok.some(r => r.method === m)), dx = m => o.dodge ? (drawn.indexOf(m) - (drawn.length - 1) / 2) * o.dodge : 0;
  const lines = drawn.map(m => { const i = styleOf(m, methods), pts = ok.filter(r => r.method === m).sort((a, b) => a.wavelength_nm - b.wavelength_nm), x = r => xs(r.wavelength_nm + dx(m)).toFixed(1);
    return `<g class="s${i}"><path d="${pts.map((r, k) => `${k ? "L" : "M"}${x(r)} ${ys(r[key]).toFixed(1)}`).join("")}" fill="none" stroke-dasharray="${DASHES[i]}"/>${pts.map(r => `<g>${o.ci && (low(r) !== r[key] || high(r) !== r[key]) ? `<path d="M${x(r)} ${ys(low(r)).toFixed(1)}V${ys(high(r)).toFixed(1)}" fill="none" stroke-width="1"/>` : ""}${marker(i, x(r), ys(r[key]).toFixed(1), 2.4)}<title>${esc(`${o.name || nameOf(m)}, ${fmt(r.wavelength_nm, 4)} nm: ${label} ${fmt(r[key])}${o.ci && r[key + "_low"] != null ? ` (${o.whiskers || "95 %"}: ${fmt(r[key + "_low"])} to ${fmt(r[key + "_high"])})` : ""}, ${r.n} pairs`)}</title></g>`).join("")}</g>`; }).join("");
  return `<svg class="vchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(label)} against wavelength">${frame(W, H, P, xs, ys, ticks(w0, w1, false), yt, "Wavelength (nm)", esc(label))}${one != null ? `<path d="M${P.l} ${ys(one)}H${W - P.r}" class="one"/>` : ""}${lines}</svg>`;
}
/* HYPSO against WATERHYPERNET on HYPSO's own bands (hypso-analysis' hypernets module): the full spectra, not only the
   bands AERONET-OC has */
function hyperspectralPart(el, h, base, ref, show, order) {
  const methods = [...new Set(h.metrics.map(x => x.method))], hb = `${base}/hyperspectral`, ms = ordered(h.metrics.filter(x => !show || show.includes(x.method)), order, "wavelength_nm");
  el.innerHTML = part("a-hyper", "On HYPSO's bands", `<p class="mute small" title="WATERHYPERNET measures 400 to 900 nm in steps of a few nm: it is convolved to each HYPSO band (its spectral response), so HYPSO is compared at every band from about 400 to 800 nm, not only at the AERONET-OC bands. Pairs: the HYPSO window's mean against the WATERHYPERNET record, f/Q normalised as in the report. A band is listed with ${3} or more pairs. Hover a point for its numbers">HYPSO against WATERHYPERNET at every HYPSO band, from its hyperspectral record. Hover for how.</p>
    ${legend(methods.filter(m => ms.some(x => x.method === m)), null, methods)}<div class="vcharts two"><figure>${overWavelength(ms, methods, "mdsa", "MdSA (%)")}<figcaption class="mute small">Median symmetric accuracy at each HYPSO band.</figcaption></figure><figure>${overWavelength(ms, methods, "bias", "Bias", 1)}<figcaption class="mute small">Bias: median ratio of HYPSO to WATERHYPERNET (1: none).</figcaption></figure></div>
    <div id="athyper"></div>${figureList(h.figures, hb)}<h3 class="dlonly">Files</h3>${fileLinks(h.files || [], hb)}${noFiles()}`);
  wireFolds(el);
  sheet($("#athyper", el), [["Band (nm)", x => x.wavelength_nm], ["Method", x => x.name], ["Pairs", x => x.n], ["MdSA (%)", x => x.mdsa], ["Bias", x => x.bias], ["Ratio, first quartile", x => x.ratio_q1], ["Ratio, third quartile", x => x.ratio_q3]], ms.map(x => ({ ...x, name: nameOf(x.method) })), `validation_${ref}_hyperspectral`);
}
/* how the Satellites view compares (its note's tooltip) */
const SATELLITES_HOW = f => `Not a validation of PACE OCI or OLCI: only HYPSO is scored against the in-situ data. At each HYPSO matchup where the satellite's window passes its own limits too (${f?.satellite_min_percent_valid ?? "?"} % of its pixels valid or more, CV up to ${f?.satellite_cv_max ?? "?"}), the HYPSO spectrum (each method's window mean) is convolved to the satellite's band responses (NASA's OCI response files; EUMETSAT's mean OLCI responses, one file per satellite) and compared with the satellite's level-2 Rrs as delivered, at every band of the satellite. PACE OCI: L2 AOP; OLCI: L2 WFR with EUMETSAT's recommended flags. Ratio: HYPSO over the satellite, per band the median over the matchups, with the quartiles. Spectral angle: per matchup over 400 to 700 nm. Pairs and statistics by hypso-analysis`;
/* the analysis: its main table and figures open, the other tables folded (one line each until opened) */
async function analysisView(el, v, ref, shown = null) {
  el.innerHTML = `<p class="mute">Loading…</p>`;
  const h = hypsoOf(v.hypso), base = `${dirOf(h)}/report/${ref}`, d = await fetch(`${base}/index.json`).then(r => r.ok ? r.json() : null).catch(() => null);
  if (!d) { el.innerHTML = `<p class="mute">The analysis against ${esc(nameOf(ref))} has not been made yet.</p>`; return; }
  const all = d.methods || [], show = shown || all, others = all.filter(m => !show.includes(m)), order = v.references[ref]?.methods || all;   // one method: its rows, its figures and those of all methods
  const named = x => ({ ...x, name: nameOf(x.method) }), T = d.tables || {}, rows = (k, key = "band") => ordered((T[k] || []).filter(x => x.n !== 0 && (!x.method || show.includes(x.method))).map(named), order, key);   // a method without the band: not listed
  el.innerHTML = `<p class="mute small" title="${esc(`Filters: ${Object.entries(d.filters || {}).map(([k, x]) => `${k} ${x}`).join(", ")}. Bootstrap: ${d.bootstrap} draws for the 95 % intervals.`)}">hypso-analysis' report, as made for the papers: ${d.matchups} ${esc(d.label)} matchups at ${d.sites} sites, ${order.filter(m => all.includes(m)).map(nameOf).map(esc).join(", ")}. Hover for the filters.</p>
    ${part("a-band", "By band", `<div id="atband"></div>`)}
    ${part("a-sum", "Over bands", `<p class="mute small">Mean and median over the bands of MdSA, bias and offset, over two ranges of bands.</p><div id="atsum"></div>`, true)}
    ${part("a-err", "Errors", `<p class="mute small">Median percent difference and random error (positive pairs), MAPD (all pairs), with 95 % intervals.</p><div id="aterr"></div>`, true)}
    ${part("a-count", "Counts", `<p class="mute small">Matchups with a valid pair before and after the filters, and pairs per band after.</p><div id="atcount"></div>`, true)}
    ${part("a-site", "By site", `<div id="atsite"></div>`, true)}
    ${T.by_solar_zenith ? part("a-sza", "By sun zenith", `<div id="atsza"></div>`, true) : ""}${T.by_aod ? part("a-aod", "By aerosol optical depth", `<div id="ataod"></div>`, true) : ""}
    ${T.by_owt ? part("a-owt", "By water type", `<p class="mute small" title="${esc(OWT_ABOUT)}">The matchups grouped by the optical water type of the in-situ spectrum. Hover for how the types are found.</p><div id="atowt"></div>`, true) : ""}
    ${T.owt_agreement ? part("a-owtsame", "Same water type as in-situ", `<p class="mute small" title="Each HYPSO spectrum and its in-situ spectrum classified on their own: how often they get the same type, the same main type (the number, 3a and 3b both 3), and Cohen's kappa (agreement beyond chance: 0 none, 1 complete)">How often HYPSO's spectrum gets the in-situ spectrum's water type. Hover for the columns.</p><div id="atowtsame"></div>`, true) : ""}
    ${T.owt_sites ? part("a-owtsite", "Water types by site", `<div id="atowtsite"></div>`, true) : ""}
    ${part("a-figures", "Figures", `${others.length ? `<p class="mute small">${show.length === 1 ? `${esc(nameOf(show[0]))}'s figures` : `The figures of ${show.map(nameOf).map(esc).join(", ")}`}, and those comparing every method.</p>` : ""}${figureList(d.figures.filter(f => !others.some(m => f.name.endsWith("_" + m))), base)}`)}
    <div id="athyperpart"></div>
    ${closed(ref) ? part("a-files", "Files", fileLinks(d.files || [], base) + noFiles()) : `<div class="dlonly">${part("a-files", "Files", fileLinks(d.files || [], base))}</div>`}
    <p class="mute small">Made ${esc((d.made || "").slice(0, 16).replace("T", " "))} UTC by hypso-analysis ${esc(d.code || "")}. Releases: ${Object.entries(d.release || {}).map(([m, x]) => `${esc(nameOf(m))} ${esc(x)}`).join(", ")}.</p>`;
  wireFolds(el);
  if (d.hyperspectral?.metrics?.length) hyperspectralPart($("#athyperpart", el), d.hyperspectral, base, ref, show, order);
  sheet($("#atband", el), [["Band (nm)", x => x.band], ["Method", x => x.name], ["Pairs", x => x.n], ["MdSA (%)", x => x.mdsa], ...lowHigh("MdSA", "mdsa"), ["Bias", x => x.bias], ...lowHigh("Bias", "bias"), ["Offset (10⁻³ sr⁻¹)", x => E3(x.offset)], ...lowHigh("Offset", "offset", 1e3), ["Slope", x => x.slope], ["Intercept (10⁻³ sr⁻¹)", x => E3(x.intercept)], ["R²", x => x.r2], ["RMSE (10⁻³ sr⁻¹)", x => E3(x.rmse)]], rows("metrics_by_band"), `validation_${ref}_by_band`);
  sheet($("#atsum", el), [["Method", x => x.name], ["Bands (nm)", x => x.range], ["Bands", x => x.bands], ["MdSA mean (%)", x => x.mdsa_mean, v => fmt(v)], ["MdSA median (%)", x => x.mdsa_median, v => fmt(v)], ["Bias mean", x => x.bias_mean, v => fmt(v)], ["Bias median", x => x.bias_median, v => fmt(v)], ["Offset mean (10⁻³ sr⁻¹)", x => E3(x.offset_mean)], ["Offset median (10⁻³ sr⁻¹)", x => E3(x.offset_median)]], rows("summary", "range"), `validation_${ref}_over_bands`);
  sheet($("#aterr", el), [["Band (nm)", x => x.band], ["Method", x => x.name], ["Pairs", x => x.n], ["Percent difference (%)", x => x.percent_difference], ...lowHigh("Percent difference", "percent_difference"), ["Random error (%)", x => x.random_error], ...lowHigh("Random error", "random_error"), ["MAPD (%)", x => x.mapd], ...lowHigh("MAPD", "mapd")], rows("error_metrics"), `validation_${ref}_errors`);
  const nb = Object.keys((T.counts || [])[0] || {}).filter(k => /^n_\d+$/.test(k));
  sheet($("#atcount", el), [["Method", x => x.name], ["Before filters", x => x.before], ["After", x => x.after], ...nb.map(k => [`${k.slice(2)} nm`, x => x[k]])], rows("counts", null), `validation_${ref}_counts`);
  sheet($("#atsite", el), [["Site", x => x.site, null, x => `#/validation/${encodeURIComponent(x.site)}${hq(h)}`], ["Method", x => x.name], ["Matchups", x => x.matchups], ["Values", x => x.values], ["MdSA (%)", x => x.mdsa, v => fmt(v)], ["Bias", x => x.bias, v => fmt(v)], ["Offset (10⁻³ sr⁻¹)", x => E3(x.offset)]], rows("by_site", "site"), `validation_${ref}_by_site`);
  for (const [id, k, head] of [["#atsza", "by_solar_zenith", "Sun zenith (°)"], ["#ataod", "by_aod", "AOD at 560 nm"]]) {
    const at = $(id, el), key = k === "by_aod" ? "aod" : "solar_zenith"; if (at) sheet(at, [[head, x => x[key]], ["Method", x => x.name], ["Matchups", x => x.matchups], ["Pairs", x => x.n], ["MdSA (%)", x => x.mdsa, v => fmt(v)], ...lowHigh("MdSA", "mdsa"), ["Bias", x => x.bias], ["Offset (10⁻³ sr⁻¹)", x => E3(x.offset)]], rows(k, key), `validation_${ref}_${k}`);
  }
  if ($("#atowt", el)) sheet($("#atowt", el), [["Water type", x => x.owt], ["Method", x => x.name], ["Matchups", x => x.matchups], ["Pairs", x => x.n], ["MdSA (%)", x => x.mdsa], ...lowHigh("MdSA", "mdsa"), ["Bias", x => x.bias], ["Offset (10⁻³ sr⁻¹)", x => E3(x.offset)]], rows("by_owt", "owt"), `validation_${ref}_by_water_type`);
  if ($("#atowtsame", el)) sheet($("#atowtsame", el), [["Method", x => x.name], ["Matchups", x => x.matchups], ["Same type", x => x.same], ["Same type (%)", x => x.same_percent], ["Same main type", x => x.same_main], ["Same main type (%)", x => x.same_main_percent], ["Kappa", x => x.kappa]], rows("owt_agreement", null), `validation_${ref}_water_type_agreement`);
  if ($("#atowtsite", el)) { const types = Object.keys(T.owt_sites[0] || {}).filter(k => /^n_/.test(k));
    sheet($("#atowtsite", el), [["Site", x => x.site, null, x => `#/validation/${encodeURIComponent(x.site)}${hq(h)}`], ["Matchups", x => x.matchups], ...types.map(k => [`Type ${k.slice(2)}`, x => x[k]]), ["Most common", x => x.main], ["Its share (%)", x => x.main_share == null ? null : 100 * x.main_share]], T.owt_sites, `validation_${ref}_water_types_by_site`); }
}

/* the reference and band chosen, kept in the address (?ref=hypernets&band=560) */
function chosenView(v, f) {
  const refs = Object.keys(v.references), ref = refs.includes(f.ref) ? f.ref : refs[0], r = v.references[ref];
  const near = r && f.band ? nearestBand(r.bands, +f.band) : null;   // from the Satellites view (442.5 nm): the in-situ band within 5 nm
  const band = near != null && Math.abs(near - f.band) <= 5 ? near : r && (r.bands.includes(560) ? 560 : r.bands[0]);
  const known = [...new Set(Object.values(v.references).flatMap(x => x.methods))];   // the methods ticked (?method=ocsmart,pace_oci; none: all); older links: hypso, satellites
  const picked = [...new Set(String(f.method || "").split(",").flatMap(m => m === "hypso" ? known.filter(x => !isSensor(x)) : m === "satellites" ? known.filter(isSensor) : known.includes(m) ? [m] : []))];
  const ms = r ? r.methods : [], ma = ms.includes(f.ma) ? f.ma : ms[0], mb = ms.includes(f.mb) && f.mb !== ma ? f.mb : ms.find(m => m !== ma);   // the Methods view: ma against mb
  return { refs, ref, r, band, picked, ma, mb };
}
function choices(v, c, base, network = true, view = "") {
  const go = (k, val) => { const q = new URLSearchParams({ ...(c.hypso && c.hypso !== FIRST_SAT ? { hypso: c.hypso } : {}), ref: c.ref, band: c.band, ...(view ? { view } : {}), ...(c.picked.length && view !== "methods" ? { method: c.picked.join(",") } : {}), ...(view === "methods" ? { ma: c.ma, mb: c.mb } : {}), ...(view === "satellites" && c.sat ? { sat: c.sat } : {}), [k]: val }); for (const x of ["view", "method", "ma", "mb", "sat", "hypso"]) if (!q.get(x) || (x === "hypso" && q.get(x) === FIRST_SAT)) q.delete(x); location.hash = `${base}?${q}`; };
  setTimeout(() => { const a = $("#vref"), b = $("#vband"), sat = $("#vsat"), boxes = [...document.querySelectorAll("[data-vm]")]; if (a) a.onchange = () => go("ref", a.value); if (b) b.onchange = () => go("band", b.value); if (sat) sat.onchange = () => go("sat", sat.value);
    const on = boxes.filter(x => x.checked); if (on.length === 1) on[0].disabled = true;   // one is always shown
    boxes.forEach(x => x.onchange = () => { const list = boxes.filter(y => y.checked).map(y => y.dataset.vm); go("method", list.length === boxes.length ? "" : list.join(",")); }); for (const [id, k] of [["#vma", "ma"], ["#vmb", "mb"]]) { const x = $(id); if (x) x.onchange = () => go(k, x.value); } document.querySelectorAll("[data-vview]").forEach(x => x.onclick = () => go("view", x.dataset.vview)); document.querySelectorAll("[data-vhypso]").forEach(x => x.onclick = () => go("hypso", x.dataset.vhypso)); });
  const sats = c.hypsos || [], hypso = sats.length > 1 ? `<span class="pair views" role="group" aria-label="HYPSO satellite">${sats.map(x => `<button type="button" data-vhypso="${esc(x.satellite)}" class="${x.satellite === c.hypso ? "on" : ""}" title="${esc(x.satellite)} captures only: ${x.matchups} matchups. The two satellites are validated apart, never pooled">${esc(x.satellite)}</button>`).join("")}</span>` : "";
  return `<div class="vchoices">${hypso}${network ? `<span class="pair views" role="group" aria-label="What is shown"><button type="button" data-vview="" class="${view ? "" : "on"}" title="The charts and statistics of one band, the sites">Overview</button>${c.r.methods.length > 1 ? `<button type="button" data-vview="methods" class="${view === "methods" ? "on" : ""}" title="Two methods against each other${c.r.methods.some(isSensor) ? ", or a method against PACE OCI or Sentinel-3 OLCI" : ""}: at the same matchups, how far apart they are and which is closer to the in-situ measurement">Methods</button>` : ""}<button type="button" data-vview="analysis" class="${view === "analysis" ? "on" : ""}" title="hypso-analysis' report, as made for the papers: MdSA, bias and offset by band, pooled, errors, counts, sites, and its figures">Analysis</button>${v.settings?.pace || v.settings?.olci ? `<button type="button" data-vview="satellites" class="${view === "satellites" ? "on" : ""}" title="HYPSO against PACE OCI and Sentinel-3 OLCI at their own bands; not scored against the in-situ measurements">Satellites</button>` : ""}</span>` : ""}${network && view !== "satellites" ? `<label class="vrow">In-situ network<select id="vref" title="Which in-situ measurements HYPSO is compared with">${c.refs.map(k => `<option value="${k}" ${k === c.ref ? "selected" : ""}>${esc(v.references[k].label)} (${v.references[k].matchups} matchups)</option>`).join("")}</select></label>` : ""}
    ${view === "satellites" && c.sats?.length ? `<label class="vrow">Satellite<select id="vsat" title="The satellite HYPSO is compared with">${c.sats.map(x => `<option value="${x.sensor}" ${x.sensor === c.sat ? "selected" : ""}>${esc(x.name)} (${x.matchups.length} matchups)</option>`).join("")}</select></label>` : ""}
    ${view === "methods" ? `<label class="vrow">Method<select id="vma" title="On the horizontal axis">${methodOptions(c.r.methods, c.ma)}</select></label><label class="vrow">Against<select id="vmb" title="On the vertical axis">${methodOptions(c.r.methods.filter(m => m !== c.ma), c.mb)}</select></label>`
      : ""}
    ${view === "analysis" || (view === "satellites" && !c.sats?.length) ? "" : view === "satellites" ? `<label class="vrow">Band<select id="vband" title="The satellite band the charts show">${c.sbands.map(b => `<option value="${b}" ${b === c.band ? "selected" : ""}>${nm(b)}</option>`).join("")}</select></label>`
      : `<label class="vrow">Band<select id="vband" title="The in-situ band the charts show">${c.r.bands.map(b => `<option value="${b}" ${b === c.band ? "selected" : ""}>${b} nm</option>`).join("")}</select></label>`}
    ${view === "methods" ? "" : `<div class="vmethods">${methodBoxes(c.boxes || c.r.methods, c.shown)}</div>`}</div>`;
}
/* the methods as options, in a group per kind (KINDS) when there are both */
function methodOptions(ms, on) {
  const one = m => `<option value="${m}" ${m === on ? "selected" : ""}>${esc(nameOf(m))}</option>`, kinds = KINDS.map(([, title, of]) => [title, ms.filter(of)]).filter(([, l]) => l.length);
  return kinds.length > 1 ? kinds.map(([title, l]) => `<optgroup label="${esc(title)}">${l.map(one).join("")}</optgroup>`).join("") : ms.map(one).join("");
}
/* the methods shown: a check box each, in a field per kind (KINDS), any combination */
const methodBoxes = (ms, on) => KINDS.map(([k, title, of, about]) => { const list = ms.filter(of); return list.length ? `<div class="vrow" role="group" aria-label="${esc(title)}" title="${esc(about)}"><span>${esc(title)}</span><span class="vchecks">${list.map(m => `<label class="check"><input type="checkbox" data-vm="${m}" ${on.includes(m) ? "checked" : ""}> ${esc(nameOf(m))}</label>`).join("")}</span></div>` : ""; }).join("");
const METRIC_COLS = [["Band (nm)", x => x.band], ["Method", x => x.name], ["Pairs", x => x.n], ["MdSA (%)", x => x.mdsa, v => fmt(v)], ["Bias", x => x.bias, v => fmt(v)], ["Offset (10⁻³ sr⁻¹)", x => E3(x.offset)], ["Slope", x => x.slope, v => fmt(v)], ["R²", x => x.r2, v => fmt(v)], ["RMSE (10⁻³ sr⁻¹)", x => E3(x.rmse)]];

/* the statistics of each band as charts, one line per method with its 95 % bootstrap intervals: MdSA, bias and offset
   as in the papers' figure (hypso-analysis' metrics_by_wavelength), then slope, R² and RMSE as in the table */
const METRIC_CHARTS = [["mdsa", "MdSA (%)", null, true, 1, "Median symmetric accuracy: the typical relative error (0: none)"], ["bias", "Bias", 1, true, 1, "Median ratio to the in-situ value (1: none)"],
  ["offset", "Offset (10⁻³ sr⁻¹)", 0, false, 1e3, "Median difference from the in-situ value (0: none)"], ["slope", "Slope", 1, false, 1, "Of the type II regression (1: the same scale)"],
  ["r2", "R²", null, false, 1, "Of the type II regression (1: every pair on its line)"], ["rmse", "RMSE (10⁻³ sr⁻¹)", null, false, 1e3, "Root mean square difference from the in-situ value"]];
function metricCharts(rows, shown, all, boot) {
  const ms = rows.filter(x => shown.includes(x.method) && x.n);
  if (!ms.length) return "";
  return `${legend(all.filter(m => ms.some(x => x.method === m)), null, all)}<p class="mute small">Each band's statistics with their 95 % intervals (whiskers; ${boot ? `${boot} bootstrap draws` : "bootstrap"}), the methods drawn a little apart; a whisker far beyond the values is cut. Hover a point for its numbers.</p><div class="vcharts two">${METRIC_CHARTS.map(([k, label, one, log, f, about]) => {
    const scaled = ms.map(x => ({ ...x, wavelength_nm: x.band, [k]: x[k] == null ? null : f * x[k], [k + "_low"]: x[k + "_low"] == null ? null : f * x[k + "_low"], [k + "_high"]: x[k + "_high"] == null ? null : f * x[k + "_high"] }));
    return `<figure>${overWavelength(scaled, all, k, label, one, { log, ci: true, dodge: 3, small: true })}<figcaption class="mute small">${esc(about)}.</figcaption></figure>`; }).join("")}</div>`;
}

/* the network's sites with matchups on a map: a circle each, its area by its matchups; a click opens the site's page */
async function sitesMap(el, v, ref) {
  const list = Object.entries(v.sites).filter(([, s]) => s.matchups && s.network === ref && s.latitude != null);
  if (!el || !list.length) return;
  const fold = el.closest("details"); if (fold && !fold.open) { fold.addEventListener("toggle", () => sitesMap(el, v, ref), { once: true }); return; }   // a map drawn while folded has no size
  const map = makeMap(el, { globe: false, day: true }); map.scrollZoom.disable();
  await ready(map); if (!document.body.contains(el)) return;
  for (const l of ["cluster", "cluster-count", "point", "fp-fill", "fp-line", "sites"]) if (map.getLayer(l)) map.setLayoutProperty(l, "visibility", "none");
  wireBase(map);
  const most = Math.max(...list.map(([, s]) => s.matchups));
  map.addSource("vsites", { type: "geojson", data: { type: "FeatureCollection", features: [...list].sort((a, b) => b[1].matchups - a[1].matchups).map(([name, s]) => ({ type: "Feature", properties: { name, network: nameOf(s.network), matchups: s.matchups, r: 5 + 13 * Math.sqrt(s.matchups / most) }, geometry: { type: "Point", coordinates: [s.longitude, s.latitude] } })) } });
  map.addLayer({ id: "vsites", type: "circle", source: "vsites", paint: { "circle-radius": ["get", "r"], "circle-color": css("--accent"), "circle-opacity": 0.55, "circle-stroke-color": css("--card"), "circle-stroke-width": 1.5 } });
  const b = new maplibregl.LngLatBounds(); list.forEach(([, s]) => b.extend([s.longitude, s.latitude])); map.fitBounds(b, { padding: 40, maxZoom: 6, animate: false });
  const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false });
  map.on("mouseenter", "vsites", e => { map.getCanvas().style.cursor = "pointer"; const p = e.features[0].properties; tip.setLngLat(e.features[0].geometry.coordinates).setHTML(`<b>${esc(p.name.replace(/_/g, " "))}</b><br>${esc(p.network)}, ${p.matchups} matchups`).addTo(map); });
  map.on("mouseleave", "vsites", () => { map.getCanvas().style.cursor = ""; tip.remove(); });
  map.on("click", "vsites", e => { tip.remove(); location.hash = `#/validation/${encodeURIComponent(e.features[0].properties.name)}${hq(hypsoOf(v.hypso))}`; });
}

/* the AC methods (and PACE OCI, OLCI) against each other (TODO 179): at each matchup both methods'
   window means on the same band, so they are compared on the same pairs; the in-situ value of the pair says which was closer. Pairs left out by the filters
   (either method's or the in-situ record's) are drawn hollow and not counted */
const median = a => { const b = [...a].sort((x, y) => x - y), n = b.length; return n ? (n % 2 ? b[(n - 1) / 2] : (b[n / 2 - 1] + b[n / 2]) / 2) : null; };
function methodPairs(r, a, b) {               // {band: [{matchup, capture, site, time, ref, x, y, out}]}
  const at = new Map();
  for (const p of r.pairs) if (p[4] === a || p[4] === b) { const k = p[0] + " " + p[5], m = at.get(k) || { matchup: p[0], capture: p[1], site: p[2], time: p[3], band: p[5], ref: p[6], out: "" }; m[p[4] === a ? "x" : "y"] = p[7]; if (p[8]) m.out = m.out ? `${m.out}; ${p[8]}` : p[8]; at.set(k, m); }
  const out = {}; for (const m of at.values()) if (m.x > 0 && m.y > 0) (out[m.band] ||= []).push(m);
  return out;
}
function agreement(list) {                    // MdSA and bias of y against x; each against the in-situ value; how often y is closer
  const k = list.filter(m => !m.out), lr = k.map(m => Math.log(m.y / m.x)), withRef = k.filter(m => m.ref > 0);
  const mdsa = l => l.length ? 100 * (Math.exp(median(l.map(Math.abs))) - 1) : null;
  const lx = k.map(m => Math.log10(m.x)), ly = k.map(m => Math.log10(m.y)), mx = lx.reduce((s, v) => s + v, 0) / (k.length || 1), my = ly.reduce((s, v) => s + v, 0) / (k.length || 1);
  const cov = lx.reduce((s, v, i) => s + (v - mx) * (ly[i] - my), 0), vx = lx.reduce((s, v) => s + (v - mx) ** 2, 0), vy = ly.reduce((s, v) => s + (v - my) ** 2, 0);
  return { n: k.length, mdsa: mdsa(lr), bias: k.length ? Math.exp(median(lr)) : null, r2: k.length > 2 && vx && vy ? cov * cov / (vx * vy) : null, nref: withRef.length,
    closer: withRef.length ? 100 * withRef.filter(m => Math.abs(Math.log(m.y / m.ref)) < Math.abs(Math.log(m.x / m.ref))).length / withRef.length : null,
    mdsa_x: mdsa(withRef.map(m => Math.log(m.x / m.ref))), mdsa_y: mdsa(withRef.map(m => Math.log(m.y / m.ref))) };
}
function methodScatter(list, a, b) {
  const W = phone() ? 380 : 460, H = phone() ? 360 : 420, P = { l: 58, r: 14, t: 12, b: 42 };
  if (!list.length) return `<p class="mute">No matchup has both at this band.</p>`;
  const v = list.flatMap(m => [m.x, m.y]), lo = Math.min(...v) / 1.3, hi = Math.max(...v) * 1.3;
  const xs = scale(lo, hi, P.l, W - P.r, true), ys = scale(lo, hi, H - P.b, P.t, true), t = ticks(lo, hi, true);
  const dots = list.map(m => `<a href="${capLink(m.capture)}"><g class="s0${m.out ? " out" : ""}">${marker(0, xs(m.x).toFixed(1), ys(m.y).toFixed(1))}<title>${esc(`${m.time.slice(0, 10)} ${m.site}: ${nameOf(a)} ${fmt(m.x)}, ${nameOf(b)} ${fmt(m.y)}${m.ref > 0 ? `, in-situ ${fmt(m.ref)}` : ""}${m.out ? ` (left out: ${m.out})` : ""}`)}</title></g></a>`).join("");
  return `<svg class="vchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(nameOf(a))} against ${esc(nameOf(b))}">${frame(W, H, P, xs, ys, t, t, `${esc(nameOf(a))} ${RRS}`, `${esc(nameOf(b))} ${RRS}`)}<path d="M${xs(lo)} ${ys(lo)}L${xs(hi)} ${ys(hi)}" class="one"/>${dots}</svg>`;
}
function methodsView(el, c, ref, v) {
  const { r, band, ma: a, mb: b } = c, by = methodPairs(r, a, b), here = by[band] || [], A = esc(nameOf(a)), B = esc(nameOf(b));
  const rows = r.bands.map(w => ({ wavelength_nm: w, band: w, method: "pair", ...agreement(by[w] || []) })).filter(x => x.n), now = rows.find(x => x.band === band) || {};
  const ratios = here.map(m => [m.matchup, m.capture, m.site, m.time, "pair", band, m.x, m.y, m.out]);   // as pairs for overTime: b / a
  const CHARTS = [["mdsa", "Apart, MdSA (%)", null, true, `Median symmetric accuracy of ${nameOf(b)} against ${nameOf(a)} (0: the same)`], ["bias", `${nameOf(b)} / ${nameOf(a)}`, 1, true, "Median ratio (1: the same)"],
    ["closer", `${nameOf(b)} closer (%)`, 50, false, `How often ${nameOf(b)} is closer to the in-situ value than ${nameOf(a)} (50: as often)`]];
  el.innerHTML = `<p class="mute small">${A} and ${B} at the same ${esc(nameOf(ref))} matchups (${isSensor(a) || isSensor(b) ? "each its own window around the site" : "the same windows"}): how far apart they are, and which is closer to the in-situ measurement.</p>
    ${part("m-at", `At ${band} nm`, `<div class="stats vstats">${[[now.n, "Pairs", `Matchups where both have a value at ${band} nm, kept by the filters`], [now.mdsa != null ? `${fmt(now.mdsa)} %` : null, "Apart (MdSA)", `Median symmetric accuracy of ${nameOf(b)} against ${nameOf(a)} at ${band} nm`], [now.bias != null ? fmt(now.bias) : null, `${nameOf(b)} / ${nameOf(a)}`, "Median ratio (1: the same)"], [now.closer != null ? `${fmt(now.closer, 2)} %` : null, `${nameOf(b)} closer`, `How often ${nameOf(b)} is closer to the in-situ value than ${nameOf(a)} (${now.nref} pairs with an in-situ value)`]].map(([x, l, t]) => stat(x, esc(l), t)).join("")}</div>
      <div class="vcharts"><figure>${methodScatter(here, a, b)}<figcaption class="mute small">${here.filter(m => !m.out).length} pairs; hollow: left out by the filters (not counted). Click a point for its capture.</figcaption></figure>
      <figure>${overTime(ratios, ["pair"], { what: `${nameOf(b)} / ${nameOf(a)}` })}<figcaption class="mute small">${B} divided by ${A} (1: the same); pairs kept by the filters.</figcaption></figure></div>`)}
    ${part("m-band", "By band", `<p class="mute small">On the same pairs at each band: how far apart, the ratio, how often ${B} is closer to the in-situ value, and each one's MdSA against the in-situ value on these pairs only. Hover a point for its numbers.</p>
      <div class="vcharts two">${CHARTS.map(([k, label, one, log, about]) => `<figure>${overWavelength(rows, ["pair"], k, label, one, { log, small: true, name: `${nameOf(b)} against ${nameOf(a)}` })}<figcaption class="mute small">${esc(about)}.</figcaption></figure>`).join("")}</div><div id="vmband"></div>`)}
    ${part("m-list", `Matchups at ${band} nm`, `<div id="vmlist"></div>`)}
    ${made(v)}`;
  wireFolds(el);
  sheet($("#vmband", el), [["Band (nm)", x => x.band], ["Pairs", x => x.n], ["Apart, MdSA (%)", x => x.mdsa, v => fmt(v)], [`${nameOf(b)} / ${nameOf(a)}`, x => x.bias, v => fmt(v)], ["R² (log)", x => x.r2, v => fmt(v)], [`${nameOf(b)} closer (%)`, x => x.closer, v => fmt(v)], [`${nameOf(a)} MdSA vs in-situ (%)`, x => x.mdsa_x, v => fmt(v)], [`${nameOf(b)} MdSA vs in-situ (%)`, x => x.mdsa_y, v => fmt(v)]], rows, `validation_${ref}_${a}_${b}_by_band`);
  sheet($("#vmlist", el), [["Capture", x => x.time.slice(0, 16).replace("T", " "), null, x => capLink(x.capture)], ["Site", x => x.site], [`In-situ`, x => x.ref, v => fmt(v)], [nameOf(a), x => x.x, v => fmt(v)], [nameOf(b), x => x.y, v => fmt(v)], [`${nameOf(b)} / ${nameOf(a)}`, x => x.y / x.x, v => fmt(v)], ["Left out", x => x.out]], [...here].sort((p, q) => p.time < q.time ? 1 : -1), `validation_${ref}_${a}_${b}_${band}`, !closed(ref));
}
/* the Satellites view (?view=satellites&sat=s3a_olci): HYPSO against PACE OCI and Sentinel-3A/B OLCI at each satellite's
   own bands, from reports/validation/satellites.json (portal.build.validation, from hypso-analysis' report): HYPSO
   convolved to the satellite's band responses, the satellite's level-2 Rrs as delivered. A comparison, never a
   validation of the satellites: only HYPSO is scored against the in-situ data */
const satAsked = {};
const loadSatellites = h => satAsked[h] || (satAsked[h] = fetch(`${dirOf(h)}/satellites.json`).then(r => r.ok ? r.json() : null).catch(() => null));
const nm = w => `${+(+w).toFixed(2)} nm`;
const nearestBand = (list, w) => list.reduce((a, b) => Math.abs(b - w) < Math.abs(a - w) ? b : a, list[0]);
/* the satellite chosen and its band nearest to the one asked for (the Overview's 560 nm: the satellite's band there) */
function chosenSatellite(d, f) {
  const list = d?.sensors || [], s = list.find(x => x.sensor === f.sat) || list[0];
  return s ? { s, band: nearestBand(s.bands, +f.band || 560) } : null;
}
/* one band's pairs as the Overview's: [matchup, capture, site, time, method, band, satellite, HYPSO, ""] */
function satellitePairs(s, band, shown) {
  const j = s.bands.indexOf(band), out = [];
  s.matchups.forEach((m, i) => { const x = s.satellite[i][j]; for (const k of shown) { const y = s.hypso[k]?.[i]?.[j]; if (x != null && y != null) out.push([m[0], m[1], m[2], m[3], k, band, x, y, ""]); } });
  return out;
}
function satellitesView(el, s, band, shown, h = FIRST_SAT) {
  const methods = s.methods, S = esc(s.name), pairs = satellitePairs(s, band, shown), j = s.bands.indexOf(band), named = x => ({ ...x, name: nameOf(x.method) });
  const drawn = pairs.filter(p => p[6] > 0 && p[7] > 0).length;   // as the report counts them (hypso-analysis' ratios: both above zero)
  const keep = rows => ordered((rows || []).filter(x => shown.includes(x.method)), methods, "wavelength_nm").map(named);
  const ratios = keep(s.ratios).map(x => ({ ...x, ratio_low: x.q25, ratio_high: x.q75 })), here = ratios.filter(x => Math.abs(x.wavelength_nm - band) < 0.5);   // its rows: 4 digits (560.1), the band 6 (560.104)
  const cards = here.flatMap(x => [stat(fmt(x.ratio), `${esc(x.name)} / ${S}`, `Median ratio over ${x.n} matchups at ${nm(band)}; quartiles ${fmt(x.q25)} to ${fmt(x.q75)}`),
    stat(x.mdsa != null ? `${fmt(x.mdsa)} %` : null, `${esc(x.name)} apart (MdSA)`, `Median symmetric accuracy of ${x.name} against ${s.name} at ${nm(band)} (0: the same)`)]).join("");
  const list = s.matchups.map((m, i) => ({ id: m[0], capture: m[1], site: m[2], time: m[3], dt: m[4], sat: s.satellite[i][j], ...Object.fromEntries(shown.map(k => [k, s.hypso[k]?.[i]?.[j] ?? null])) })).filter(x => x.sat != null && shown.some(k => x[k] != null));
  el.innerHTML = `<p class="mute small" title="${esc(SATELLITES_HOW(s.filters))}">HYPSO compared with ${S} at the ${S} bands: HYPSO convolved to each band response, ${S} as delivered. Not a validation of ${S}. Hover for how.</p>
    ${part("s-at", `At ${nm(band)}`, `<div class="stats vstats">${cards}</div>${legend(shown, null, methods)}
      <div class="vcharts"><figure>${scatter(pairs, methods, s.sensor)}<figcaption class="mute small">${drawn} pairs${pairs.length > drawn ? `; ${pairs.length - drawn} more with a value at or below zero, not drawn and not counted` : ""}. Click a point for its capture.</figcaption></figure>
      <figure>${overTime(pairs, methods, { what: `HYPSO / ${s.name}` })}<figcaption class="mute small">HYPSO divided by ${S} (1: the same).</figcaption></figure></div>`)}
    ${part("s-band", "By band", `${legend(methods.filter(m => ratios.some(x => x.method === m)), null, methods)}<p class="mute small">At every ${S} band, over the matchups. Hover a point for its numbers.</p>
      <div class="vcharts two"><figure>${overWavelength(ratios, methods, "ratio", `HYPSO / ${s.name}`, 1, { log: true, ci: true, whiskers: "quartiles" })}<figcaption class="mute small">Median ratio of HYPSO to ${S}, with the quartiles (1: the same).</figcaption></figure>
      <figure>${overWavelength(ratios, methods, "mdsa", "Apart, MdSA (%)", null, { log: true })}<figcaption class="mute small">Median symmetric accuracy of HYPSO against ${S} (0: the same).</figcaption></figure></div><div id="vsband"></div>`)}
    ${part("s-sum", "Over bands", `<p class="mute small">The spectral angle between the HYPSO and ${S} spectra of each matchup, 400 to 700 nm (0°: the same shape), and the median ratio over three ranges of bands.</p><div id="vssum"></div>`)}
    ${part("s-list", `Matchups at ${nm(band)}`, `<p class="mute small">Minutes after HYPSO: when ${S} passed, negative before the capture.</p><div id="vslist"></div>`)}
    ${s.figures?.length ? part("s-fig", "Figure", figureList(s.figures, `${dirOf(h)}/report/${s.report}`)) : ""}
    <p class="mute small">Made ${esc((s.made || "").slice(0, 16).replace("T", " "))} UTC by hypso-analysis ${esc(s.code || "")}. <a href="#/validation/cite${hq(h)}">Cite these results</a></p>`;
  wireFolds(el);
  sheet($("#vsband", el), [["Band (nm)", x => x.wavelength_nm], ["Method", x => x.name], ["Pairs", x => x.n], ["Ratio", x => x.ratio], ["Ratio, first quartile", x => x.q25], ["Ratio, third quartile", x => x.q75], ["MdSA (%)", x => x.mdsa]], ratios, `validation_${s.sensor}_by_band`);
  sheet($("#vssum", el), [["Method", x => x.name], ["Matchups", x => x.matchups], ["Spectral angle median (°)", x => x.angle_median], ["Spectral angle, first quartile", x => x.angle_q25], ["Spectral angle, third quartile", x => x.angle_q75],
    ["Ratio 400-500 nm", x => x.ratio_400_500], ["Ratio 500-600 nm", x => x.ratio_500_600], ["Ratio 600-700 nm", x => x.ratio_600_700]], ordered((s.summary || []).filter(x => shown.includes(x.method)), methods, null).map(named), `validation_${s.sensor}_summary`);
  sheet($("#vslist", el), [["Capture", x => x.time.slice(0, 16).replace("T", " "), null, x => capLink(x.capture)], ["Site", x => x.site], ["Minutes after HYPSO", x => x.dt], [s.name, x => x.sat, v => fmt(v)],
    ...shown.flatMap(k => [[nameOf(k), x => x[k], v => fmt(v)], [`${nameOf(k)} / ${s.name}`, x => x[k] != null && x.sat > 0 ? x[k] / x.sat : null, v => fmt(v)]])], [...list].sort((a, b) => a.time < b.time ? 1 : -1), `validation_${s.sensor}_${+(+band).toFixed(2)}`);
}
/* the page's first line, the same in every view and on a site's page: what is compared (how: its tooltip) */
const SATELLITES_ABOUT = " PACE OCI and Sentinel-3 OLCI: the missions' own level-2 Rrs (NASA's PACE OCI L2 AOP, EUMETSAT's OLCI L2 WFR with its recommended flags) in a window at the same site, within their own time limits of the HYPSO capture. HYPSO's filters do not apply to them; their own window limits do. They are compared at HYPSO's matchups only.";
const intro = (v, r) => { const sat = r.methods.some(isSensor); return `<p class="mute" title="${esc(ABOUT(v) + (sat ? SATELLITES_ABOUT : ""))}">Remote-sensing reflectance of ${esc(hypsoOf(v.hypso))} against in-situ measurements${sat ? ", and the operational PACE OCI and Sentinel-3 OLCI products at the same matchups" : ""}. Hover for how the matchups and statistics are made.</p>`; };
/* the page's last line: when the numbers were made, from which releases */
const made = v => `<p class="mute small">Made ${esc((v.built || "").slice(0, 16).replace("T", " "))} UTC. Releases: ${Object.entries(v.releases || {}).map(([m, x]) => `${esc(nameOf(m))} ${esc(x)}`).join(", ")}. <a href="#/validation/cite${hq(hypsoOf(v.hypso))}">Cite these results</a></p>`;
// ---------------------------------------------------------------- Cite (#/validation/cite): these results, and what the in-situ networks and the
// operational products ask of whoever publishes their data: the AERONET and HYPERNETS data policies (their key papers; thanks to the sites'
// principal investigators, PIs, which portal.build.validation reads from the AERONET-OC files and hypso-calval's WATERHYPERNET sites file), NASA's
// DOI of the PACE product, Copernicus' notice. Every DOI checked against Crossref (papers) or DataCite (PACE) on 2026-12-25.
const REFS = {
  zibordi2009: { a: ["Zibordi, G.", "Mélin, F.", "Berthon, J.-F.", "Holben, B.", "Slutsker, I.", "Giles, D.", "D’Alimonte, D.", "Vandemark, D.", "Feng, H.", "Schuster, G.", "Fabbri, B. E.", "Kaitala, S.", "Seppälä, J."], y: 2009, t: "AERONET-OC: A Network for the Validation of Ocean Color Primary Products", j: "Journal of Atmospheric and Oceanic Technology", v: "26", n: "8", p: "1634-1651", doi: "10.1175/2009JTECHO654.1" },
  zibordi2021: { a: ["Zibordi, G.", "Holben, B. N.", "Talone, M.", "D’Alimonte, D.", "Slutsker, I.", "Giles, D. M.", "Sorokin, M. G."], y: 2021, t: "Advances in the Ocean Color Component of the Aerosol Robotic Network (AERONET-OC)", j: "Journal of Atmospheric and Oceanic Technology", v: "38", n: "4", p: "725-746", doi: "10.1175/JTECH-D-20-0085.1" },
  ruddick2024hypernets: { a: ["Ruddick, K. G.", "Bialek, A.", "Brando, V. E.", "De Vis, P.", "Dogliotti, A. I.", "Doxaran, D.", "Goryl, P.", "Goyens, C.", "Kuusk, J.", "Spengler, D.", "Turpie, K. R.", "Vanhellemont, Q."], y: 2024, t: "HYPERNETS: a network of automated hyperspectral radiometers to validate water and land surface reflectance (380–1680 nm) from all satellite missions", j: "Frontiers in Remote Sensing", v: "5", n: "", p: "1372085", doi: "10.3389/frsen.2024.1372085" },
  ruddick2024waterhypernet: { a: ["Ruddick, K. G.", "Brando, V. E.", "Corizzi, A.", "Dogliotti, A. I.", "Doxaran, D.", "Goyens, C.", "Kuusk, J.", "Vanhellemont, Q.", "Vansteenwegen, D.", "Bialek, A.", "De Vis, P.", "Lavigne, H.", "Beck, M.", "Flight, K.", "Gammaru, A.", "González Vilas, L.", "Laizans, K.", "Ortenzio, F.", "Perna, P.", "Piegari, E.", "Rubinstein, L.", "Sinclair, M.", "Van der Zande, D."], y: 2024, t: "WATERHYPERNET: a prototype network of automated in situ measurements of hyperspectral water reflectance for satellite validation and water quality monitoring", j: "Frontiers in Remote Sensing", v: "5", n: "", p: "1347520", doi: "10.3389/frsen.2024.1347520" },
  devis2024: { a: ["De Vis, P.", "Goyens, C.", "Hunt, S.", "Vanhellemont, Q.", "Ruddick, K.", "Bialek, A."], y: 2024, t: "Generating hyperspectral reference measurements for surface reflectance from the LANDHYPERNET and WATERHYPERNET networks", j: "Frontiers in Remote Sensing", v: "5", n: "", p: "1347230", doi: "10.3389/frsen.2024.1347230" },
  kuusk2024: { a: ["Kuusk, J.", "Corizzi, A.", "Doxaran, D.", "Duong, K.", "Flight, K.", "Kivastik, J.", "Laizans, K.", "Leymarie, E.", "Muru, S.", "Penkerc’h, C.", "Ruddick, K."], y: 2024, t: "HYPSTAR: a hyperspectral pointable system for terrestrial and aquatic radiometry", j: "Frontiers in Remote Sensing", v: "5", n: "", p: "1347507", doi: "10.3389/frsen.2024.1347507" },
  vansteenwegen2019: { a: ["Vansteenwegen, D.", "Ruddick, K.", "Cattrijsse, A.", "Vanhellemont, Q.", "Beck, M."], y: 2019, t: "The Pan-and-Tilt Hyperspectral Radiometer System (PANTHYR) for Autonomous Satellite Validation Measurements—Prototype Design and Testing", j: "Remote Sensing", v: "11", n: "11", p: "1360", doi: "10.3390/rs11111360" },
  dogliotti2024: { a: ["Dogliotti, A. I.", "Piegari, E.", "Rubinstein, L.", "Perna, P.", "Ruddick, K. G."], y: 2024, t: "Using the automated HYPERNETS hyperspectral system for multi-mission satellite ocean colour validation in the Río de la Plata, accounting for different spatial resolutions", j: "Frontiers in Remote Sensing", v: "5", n: "", p: "1354662", doi: "10.3389/frsen.2024.1354662" },
  doxaran2024: { a: ["Doxaran, D.", "ElKilani, B.", "Corizzi, A.", "Goyens, C."], y: 2024, t: "Validation of satellite-derived water-leaving reflectance in contrasted French coastal waters based on HYPERNETS field measurements", j: "Frontiers in Remote Sensing", v: "4", n: "", p: "1290110", doi: "10.3389/frsen.2023.1290110" },
  morel2002: { a: ["Morel, A.", "Antoine, D.", "Gentili, B."], y: 2002, t: "Bidirectional reflectance of oceanic waters: accounting for Raman emission and varying particle scattering phase function", j: "Applied Optics", v: "41", n: "30", p: "6289", doi: "10.1364/AO.41.006289" },
  morley2018: { a: ["Morley, S. K.", "Brito, T. V.", "Welling, D. T."], y: 2018, t: "Measures of Model Performance Based On the Log Accuracy Ratio", j: "Space Weather", v: "16", n: "1", p: "69-88", doi: "10.1002/2017SW001669" },
  bi2024: { a: ["Bi, S.", "Hieronymi, M."], y: 2024, t: "Holistic optical water type classification for ocean, coastal, and inland waters", j: "Limnology and Oceanography", v: "69", n: "7", p: "1547-1561", doi: "10.1002/lno.12606" },
  bi2023: { a: ["Bi, S.", "Hieronymi, M.", "Röttgers, R."], y: 2023, t: "Bio-geo-optical modelling of natural waters", j: "Frontiers in Marine Science", v: "10", n: "", p: "1196352", doi: "10.3389/fmars.2023.1196352" },
  vandermeulen2020: { a: ["Vandermeulen, R. A.", "Mannino, A.", "Craig, S. E.", "Werdell, P. J."], y: 2020, t: "150 shades of green: Using the full spectrum of remote sensing reflectance to elucidate color shifts in the ocean", j: "Remote Sensing of Environment", v: "247", n: "", p: "111900", doi: "10.1016/j.rse.2020.111900" },
  fan2021: { a: ["Fan, Y.", "Li, W.", "Chen, N.", "Ahn, J.-H.", "Park, Y.-J.", "Kratzer, S.", "Schroeder, T.", "Ishizaka, J.", "Chang, R.", "Stamnes, K."], y: 2021, t: "OC-SMART: A machine learning based data analysis platform for satellite ocean color sensors", j: "Remote Sensing of Environment", v: "253", n: "", p: "112236", doi: "10.1016/j.rse.2020.112236" },
};
const PACE_OCI_REF = { a: ["NASA Ocean Biology Processing Group"], y: 2026, t: "PACE OCI Level-2 Regional Apparent Optical Properties Data, version 3.2", publisher: "NASA Ocean Biology Distributed Active Archive Center", doi: "10.5067/PACE/OCI/L2/OC_AOP/3.2" };
/* what each network's data policy asks to be cited: its key papers, and papers on single sites (HYPERNETS data policy of 2025-04-24) */
const NETWORK_REFS = { aeronet_oc: ["zibordi2009", "zibordi2021"], hypernets: ["ruddick2024hypernets", "ruddick2024waterhypernet", "devis2024", "kuusk2024", "vansteenwegen2019"] };
const SITE_REFS = { LPAR: ["dogliotti2024"], MAFR: ["doxaran2024"], BEFR: ["doxaran2024"] };
const NETWORKS = {
  aeronet_oc: { data: "Version 3, level 1.5 normalised water-leaving radiance (Lwn_f/Q) from NASA's AERONET, divided by the extraterrestrial solar irradiance into Rrs", policy: ["https://aeronet.gsfc.nasa.gov/new_web/data_usage.html", "AERONET data policy"] },
  hypernets: { data: "Release 2 (2026-09-11) water-leaving radiance reflectance of the HYPSTAR and PANTHYR systems, divided by π and normalised with Morel's f/Q as AERONET-OC's. It is shared under the CC BY-ND licence and only with registered users, so no file here holds its values: download them from WATERHYPERNET (waterhypernet.org/data)", policy: ["https://waterhypernet.org/documents/20/HYPERNETS_DataPolicy_2025-04-24.pdf", "HYPERNETS data policy"] } };
const METHOD_REFS = [["Bidirectional normalisation (f/Q) of the in-situ Rrs, and of HYPSO's Rrs where it is in the observed geometry", ["morel2002"]], ["Median symmetric accuracy (MdSA)", ["morley2018"]],
  ["Optical water types: the classification, by pyOWT, and the bio-optical model behind it", ["bi2024", "bi2023"]], ["Apparent visible wavelength (AVW)", ["vandermeulen2020"]], ["OC-SMART", ["fan2021"]]];
const who = a => a.length > 3 ? `${a.slice(0, 3).join(", ")} et al.` : a.length > 1 ? `${a.slice(0, -1).join(", ")} and ${a[a.length - 1]}` : a[0];
const doiLink = d => ext(`https://doi.org/${d}`, `https://doi.org/${esc(d)}`);
const reference = (r, more = "") => `<li>${esc(who(r.a))} (${r.y}). ${esc(r.t)}. ${r.j ? `<i>${esc(r.j)}</i>, ${esc(r.v)}${r.n ? `(${esc(r.n)})` : ""}, ${esc(r.p)}` : esc(r.publisher)}. ${doiLink(r.doi)}${more}</li>`;
const short = r => { const s = r.a.map(x => x.split(",")[0]); return s.length > 2 ? `${s[0]} et al.` : s.join(" and "); };   // Fan et al. (2021)
const bibtex = (key, r) => { const tex = v => String(v).replace(/[&%$#_{}]/g, "\\$&"); return r.j
  ? `@article{${key},\n  author = {${r.a.map(tex).join(" and ")}},\n  title = {${tex(r.t)}},\n  journal = {${tex(r.j)}},\n  year = {${r.y}},\n  volume = {${r.v}},${r.n ? `\n  number = {${r.n}},` : ""}\n  pages = {${String(r.p).replace("-", "--")}},\n  doi = {${r.doi}}\n}`
  : `@misc{${key},\n  author = {{${tex(r.a[0])}}},\n  title = {${tex(r.t)}},\n  publisher = {${tex(r.publisher)}},\n  year = {${r.y}},\n  doi = {${r.doi}}\n}`; };
const andList = list => list.length > 1 ? `${list.slice(0, -1).join(", ")} and ${list[list.length - 1]}` : list[0] || "";
export async function validationCite(f = {}) {
  const h = hypsoOf(f.hypso), v = await loadValidation(h);
  if (!v || !Object.keys(v.references || {}).length) { infoPage("cite", `<p class="mute">No matchups yet.</p>`); return; }
  const today = new Date().toISOString().slice(0, 10), nets = Object.keys(v.references).filter(k => NETWORKS[k]), used = new Set(), cited = keys => (keys.forEach(k => used.add(k)), keys.map(k => reference(REFS[k])).join(""));
  const sats = [...new Set(state.captures.filter(c => v.captures.includes(c.name)).map(c => c.satellite).filter(Boolean))].sort(), sat = sats.join(" and ") || "HYPSO";
  const counts = nets.map(k => `${v.references[k].matchups} ${v.references[k].label}`).join(" and "), hypso = [...new Set(nets.flatMap(k => v.references[k].methods))].filter(m => !isSensor(m)).map(nameOf), toybox = nets.some(k => v.references[k].methods.includes("toybox"));
  const section = k => {
    const sites = Object.entries(v.sites).filter(([, s]) => s.network === k && s.matchups).sort((a, b) => b[1].matchups - a[1].matchups), pis = [...new Set(sites.flatMap(([, s]) => s.pi || []))];
    const own = [...new Set(sites.flatMap(([n]) => SITE_REFS[n] || []))], label = v.references[k].label;
    return `<h2>${esc(label)}</h2><p>${esc(NETWORKS[k].data)}. The ${ext(NETWORKS[k].policy[0], NETWORKS[k].policy[1])} asks you to cite its key papers, to thank the principal investigators (PIs) of the sites used, and to offer them co-authorship when their data are a principal component of the work.</p>
      <h3>Key papers</h3><ul>${cited(NETWORK_REFS[k])}</ul>${own.length ? `<h3>Papers on these sites</h3><ul>${cited(own)}</ul>` : ""}
      <h3>Sites and their PIs</h3>${table(sites.map(([n, s]) => [n, (s.pi || []).join(", ") || "Not given", s.matchups]), ["Site", "PIs", "Matchups"])}
      ${copyable("Acknowledgement", `We thank ${pis.length ? `${andList(pis)}, and their staff,` : "the PIs and their staff"} for establishing and maintaining the ${sites.length} ${label} sites used in this investigation.`)}`;
  };
  const op = v.operational || {}, olci = [...new Set(["s3a_olci", "s3b_olci"].flatMap(k => op[k] || []))].sort(), years = olci.length > 1 ? `${olci[0]}-${olci[olci.length - 1]}` : olci[0];
  const body = `<p>How to cite the validation results, and what the data in them ask of you: the in-situ networks' key papers and thanks to their sites' principal investigators, and the operational products' notices. The citation's note gives the matchups and the day you looked.</p>
    <h2>These results</h2>${citations({ key: "hypso_validation", title: `${sat} remote-sensing reflectance against ${nets.map(k => v.references[k].label).join(" and ")}`, year: (v.built || today).slice(0, 4), sat, when: "",
      note: `${counts} matchups; HYPSO methods ${hypso.join(", ")}. Made ${(v.built || "").slice(0, 10)}. Accessed ${today}.`, link: portalLink(`#/validation${hq(h)}`), authors: [AUTHOR] })}
    ${nets.map(section).join("")}
    ${op.pace_oci?.length || olci.length ? `<h2>PACE OCI and Sentinel-3 OLCI</h2><p>Shown beside HYPSO at the same sites, in each capture's In-situ matchups, and compared with HYPSO at their own bands in the Satellites view; not scored against the in-situ measurements.</p><ul>
      ${op.pace_oci?.length ? reference(PACE_OCI_REF, `. Under ${ext("https://science.nasa.gov/earth-science/earth-science-data/data-information-policy/", "NASA's data policy")}.`) : ""}
      ${olci.length ? `<li>Sentinel-3A and Sentinel-3B OLCI Level-2 Water Full Resolution (OL_2_WFR, collection 004), EUMETSAT. The ${ext("https://sentinels.copernicus.eu/documents/247904/690755/Sentinel_Data_Legal_Notice", "Copernicus legal notice")} asks for the notice below wherever the data are shown or passed on.</li>` : ""}</ul>
      ${olci.length ? copyable("Notice", `Contains modified Copernicus Sentinel data [${years}]`) : ""}` : ""}
    <h2>Methods</h2><ul>${METHOD_REFS.map(([what, keys]) => (keys.forEach(k => used.add(k)), `<li>${esc(what)}: ${keys.map(k => `${esc(short(REFS[k]))} (${REFS[k].y}), ${doiLink(REFS[k].doi)}`).join("; ")}</li>`)).join("")}${toybox ? `<li>Toybox: ${esc(toyboxText())}</li>` : ""}</ul>
    <h2>BibTeX</h2>${copyable("Every reference on this page", [...used].map(k => bibtex(k, REFS[k])).concat(op.pace_oci?.length ? [bibtex("pace_oci_l2_aop_3_2", PACE_OCI_REF)] : [], toybox ? [toyboxBibtex()] : []).join("\n\n"))}
    <p><a href="#/validation${hq(h)}">‹ Validation</a> · <a href="#/cite">Citing HYPSO data in general</a></p>`;
  infoPage("cite", body); document.title = `Cite Validation - ${SITE}`; wireCopy(page);
}
export async function validationPage(site, f = {}) {
  const h = hypsoOf(f.hypso), main = await loadValidation(), v = h === FIRST_SAT ? main : await loadValidation(h), other = h === FIRST_SAT ? "" : `${esc(h)} `;
  if (!v || !Object.keys(v.references || {}).length) { page.innerHTML = `<div class="home"><h1>Validation</h1><p class="mute">No ${other}matchups yet.${other ? ` <a href="#/validation">${FIRST_SAT}</a>` : ""}</p></div>`; return; }
  if (site && !v.sites[site]) return notFound();
  const c = chosenView(v, f), info = site ? v.sites[site] : null, base = site ? `#/validation/${encodeURIComponent(site)}` : "#/validation";
  Object.assign(c, { hypso: h, hypsos: main?.hypso_satellites || [] });
  if (site && !v.references[info.network]) { page.innerHTML = `<div class="home"><p><a href="#/validation${hq(h)}">‹ Validation</a></p><h1>${esc(site)}</h1><p class="mute">No ${other}matchups at this site yet.${other ? ` <a href="${base}">${FIRST_SAT}</a>` : ""}</p></div>`; return; }
  const ref = site ? info.network : c.ref, r = v.references[ref], band = r.bands.includes(c.band) ? c.band : r.bands[0], cc = { ...c, ref, r, band };
  const methods = r.methods, ticked = methods.filter(m => cc.picked.includes(m));   // methods: all, for each one's colour and marker
  const shown = ticked.length ? ticked : methods, mine = p => shown.includes(p[4]); cc.shown = shown;
  const pairs = r.pairs.filter(p => p[5] === band && (!site || p[2] === site) && mine(p)), kept = ps => ps.filter(p => p[7] != null && !p[8]).length;
  const head = `${site ? `<p><a href="#/validation${hq(h)}">‹ Validation</a></p>` : ""}<h1>${site ? `${esc(site)} <span class="mute small">${esc(nameOf(info.network))}</span>` : "Validation"}</h1>${intro(v, r)}`;
  document.title = `${site ? site + " - " : ""}Validation${other ? ` - ${h}` : ""}`;
  if (!site && f.view === "methods" && methods.length > 1) {
    page.innerHTML = `<div class="home wideinfo validation">${head}${choices(v, cc, base, true, "methods")}<div id="vmethods"></div></div>`;
    return methodsView($("#vmethods"), cc, ref, v);
  }
  if (!site && f.view === "satellites") {
    const at = location.hash;
    page.innerHTML = `<div class="home wideinfo validation">${head}<p class="mute">Loading…</p></div>`;
    const d = await loadSatellites(h), pick = chosenSatellite(d, f);
    if (location.hash !== at) return;                // left while it loaded
    if (!pick) { page.innerHTML = `<div class="home wideinfo validation">${head}${choices(v, cc, base, true, "satellites")}<p class="mute">${esc(h)} has not been compared with PACE OCI or Sentinel-3 OLCI yet.</p></div>`; return; }
    const { s, band: sband } = pick, own = s.methods.filter(m => cc.picked.includes(m)), sshown = own.length ? own : s.methods;
    Object.assign(cc, { sat: s.sensor, sats: d.sensors, sbands: s.bands, band: sband, boxes: s.methods, shown: sshown });
    page.innerHTML = `<div class="home wideinfo validation">${head}${choices(v, cc, base, true, "satellites")}<div id="vsats"></div></div>`;
    return satellitesView($("#vsats"), s, sband, sshown, h);
  }
  if (!site && f.view === "analysis") {
    page.innerHTML = `<div class="home wideinfo validation">${head}${choices(v, cc, base, true, "analysis")}<div id="vanalysis"></div></div>`;
    return analysisView($("#vanalysis"), v, ref, shown);
  }
  const metrics = ordered((site ? r.site_metrics?.[site] || [] : r.metrics).filter(x => shown.includes(x.method) && x.n), methods).map(x => ({ ...x, name: nameOf(x.method) }));
  page.innerHTML = `<div class="home wideinfo validation">${head}${choices(v, cc, base, !site, "")}
    ${part("at", `At ${band} nm`, `${legend(shown, ref, methods)}
      <div class="vcharts"><figure>${scatter(pairs, methods, ref)}<figcaption class="mute small">${kept(pairs)} pairs; hollow: left out by the filters. Click a point for its capture.</figcaption></figure>
      <figure>${overTime(pairs, methods)}<figcaption class="mute small">${whose(shown)} divided by ${esc(nameOf(ref))} (1: agree); pairs kept by the filters.</figcaption></figure></div>`)}
    ${shown.length === 1 ? part("every", "Every band", `<p class="mute small">${esc(nameOf(shown[0]))} against ${esc(nameOf(ref))} at each band; hollow: left out by the filters. Click a point for its capture.</p><div class="vbands">${r.bands.map(b => { const at = r.pairs.filter(p => p[5] === b && (!site || p[2] === site) && mine(p)); return `<figure>${scatter(at, methods, ref, true)}<figcaption class="mute small">${b} nm, ${kept(at)} pairs</figcaption></figure>`; }).join("")}</div>`) : ""}
    ${part("band", "By band", `${metricCharts(metrics, shown, methods, v.settings?.bootstrap)}<div id="vmetrics"></div>`)}
    ${site ? part("matchups", `Matchups at ${band} nm`, `<div id="vmatchups"></div>`) : part("sites", "Sites", `<div class="vmap"><div class="map"></div></div><p class="mute small">Circles: the ${esc(r.label)} sites with matchups, larger with more; click one for its page.</p><div id="vsites"></div>`)}
    ${part("downloads", "Downloads", `<p class="small dlonly" title="matchups: one row per capture, site and source (each HYPSO method, the in-situ record, PACE OCI and OLCI) with the window's quality and the in-situ record's details. spectra: every spectrum of those rows (Rrs and, for AERONET-OC, the aerosol optical depth) on each grid, except WATERHYPERNET's. Parquet: the same tables, smaller">${["matchups.csv", "spectra.csv", "matchups.parquet", "spectra.parquet"].map(n => `<a href="reports/validation/tables/${n}" download>${n}</a>`).join(" · ")} <span class="mute">The whole matchup table of every network and of both HYPSO satellites (its column satellite), as hypso-calval makes it. Hover for the columns.</span></p>${v.references.hypernets ? noFiles() : ""}`)}
    ${made(v)}</div>`;
  wireFolds(page);
  sheet($("#vmetrics"), METRIC_COLS, metrics, `validation_${site || ref}_by_band`);
  if (site) {
    const byMatchup = new Map(); for (const p of r.pairs.filter(p => p[2] === site && p[5] === band)) { const m = byMatchup.get(p[0]) || { capture: p[1], time: p[3] }; m[p[4]] = p[7] != null && !p[8] && p[6] > 0 ? p[7] / p[6] : null; m.ref = p[6]; byMatchup.set(p[0], m); }
    sheet($("#vmatchups"), [["Capture", x => x.time.slice(0, 16).replace("T", " "), null, x => capLink(x.capture)], ["In-situ", x => x.ref, v => fmt(v)], ...shown.map(m => [`${nameOf(m)} / in-situ`, x => x[m], v => fmt(v)])], [...byMatchup.values()].sort((a, b) => a.time < b.time ? 1 : -1), `validation_${site}_${band}`, !closed(info.network));
  } else {
    const rows = Object.entries(v.sites).filter(([, s]) => s.matchups && s.network === ref).map(([name, s]) => { const row = { name, matchups: s.matchups }; for (const x of (r.by_site || []).filter(x => x.site === name)) { row[x.method + "_mdsa"] = x.mdsa; row[x.method + "_bias"] = x.bias; } return row; });
    sheet($("#vsites"), [["Site", x => x.name, null, x => `#/validation/${encodeURIComponent(x.name)}${hq(h)}`], ["Matchups", x => x.matchups], ...shown.flatMap(m => [[`${nameOf(m)} MdSA (%)`, x => x[m + "_mdsa"], v => fmt(v)], [`${nameOf(m)} bias`, x => x[m + "_bias"], v => fmt(v)]])], rows.sort((a, b) => b.matchups - a.matchups), `validation_${ref}_sites`);
    sitesMap($(".vmap .map"), v, ref);
  }
}
/* the aerosol optical depth of the AERONET-OC record against wavelength */
function aodChart(aod) {
  const W = phone() ? 380 : 460, H = 220, P = { l: 52, r: 14, t: 12, b: 42 }, ok = aod.filter(p => p[1] != null);
  const w0 = Math.min(...ok.map(p => p[0])) - 15, w1 = Math.max(...ok.map(p => p[0])) + 15, hi = Math.max(...ok.map(p => p[1])) * 1.1 || 0.1;
  const xs = scale(w0, w1, P.l, W - P.r, false), ys = scale(0, hi, H - P.b, P.t, false);
  return `<svg class="vchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Aerosol optical depth against wavelength">${frame(W, H, P, xs, ys, ticks(w0, w1, false), ticks(0, hi, false), "Wavelength (nm)", "Aerosol optical depth")}<g class="ref"><path d="${ok.map((p, k) => `${k ? "L" : "M"}${xs(p[0]).toFixed(1)} ${ys(p[1]).toFixed(1)}`).join("")}" fill="none"/>${ok.map(p => `<g>${marker(0, xs(p[0]).toFixed(1), ys(p[1]).toFixed(1), 3)}<title>${esc(`${fmt(p[0], 4)} nm: ${fmt(p[1])}`)}</title></g>`).join("")}</g></svg>`;
}
/* the Ångström exponent from the AOD at the bands nearest 440 and 870 nm: computed here, not AERONET-OC's own */
function angstrom(aod) {
  const near = w => aod.filter(p => p[1] > 0).reduce((a, p) => !a || Math.abs(p[0] - w) < Math.abs(a[0] - w) ? p : a, null), a = near(440), b = near(870);
  return a && b && a[0] !== b[0] && Math.abs(a[0] - 440) < 15 && Math.abs(b[0] - 870) < 15 ? { value: -Math.log(a[1] / b[1]) / Math.log(a[0] / b[0]), bands: [a[0], b[0]] } : null;
}
const stat = (value, label, title = "") => value == null || value === "" ? "" : `<div class="stat" ${title ? `title="${esc(title)}"` : ""}><b>${value}</b><span>${label}</span></div>`;
/* the in-situ record of a matchup: when, the geometry, the f/Q inputs, the aerosol (AERONET-OC) or the instrument's
   checks (WATERHYPERNET), and its water type */
function recordPart(m, ref) {
  const r = m.reference || {}, aoc = m.network === "aeronet_oc", aod = r.aod || [], ang = aod.length ? angstrom(aod) : null, at = aod.find(p => Math.abs(p[0] - 865) < 3);
  const cards = [
    stat(r.time_utc ? esc(r.time_utc.slice(11, 16)) : null, "Measured (UTC)", r.time_utc ? `${r.time_utc.slice(0, 19).replace("T", " ")} UTC` : ""),
    stat(r.time_diff_min != null ? `${fmt(Math.abs(r.time_diff_min), 2)} min` : null, r.time_diff_min < 0 ? "Before the capture" : "After the capture"),
    stat(r.mean_solar_zenith != null ? `${fmt(r.mean_solar_zenith, 3)}°` : null, "Sun zenith"),
    stat(r.mean_sensor_zenith != null ? `${fmt(r.mean_sensor_zenith, 3)}°, ${fmt(r.mean_relative_azimuth, 3)}°` : null, "View zenith, relative azimuth"),
    stat(r.foq_chl != null ? `${fmt(r.foq_chl)} mg m⁻³` : null, "Chlorophyll-a", "The chlorophyll-a estimate used for the f/Q normalisation of the in-situ Rrs (from the in-situ spectrum, not a measurement)"),
    stat(r.foq_wind != null ? `${fmt(r.foq_wind)} m s⁻¹` : null, "Wind speed", "The wind speed used for the f/Q normalisation"),
    stat(at ? fmt(at[1]) : null, "AOD, 865 nm", "Aerosol optical depth measured by the AERONET-OC photometer at 865 nm"),
    stat(ang ? fmt(ang.value) : null, `Ångström exponent, ${fmt(ang?.bands[0], 3)}/${fmt(ang?.bands[1], 3)} nm`, "Computed here from the AOD at these two bands: −ln(τ₁/τ₂) / ln(λ₁/λ₂). Low (below about 1): large particles such as sea salt or dust; high: small particles such as smoke or pollution"),
    stat(r.data_level ? `Level ${esc(r.data_level)}` : null, "AERONET-OC data", "Level 1.5: cloud-screened and quality-controlled, not yet the final calibration of level 2.0"),
    stat(r.satellite ? esc(r.satellite) : null, "Instrument"),
    stat(r.n_records != null ? `${r.n_passing ?? "?"} of ${r.n_records}` : null, "Records passing", "WATERHYPERNET's measurement sequences in the time window and how many pass its quality checks"),
    stat(r.clear_sky_ratio_750 != null ? fmt(r.clear_sky_ratio_750) : null, "Sky check, 750 nm", "The clear-sky test at 750 nm: sky radiance divided by downwelling irradiance; a record passes below 0.05 (hypso-calval's limit)"),
    stat(r.brdf ? esc(r.brdf === "morel" ? "Morel f/Q" : r.brdf) : null, "Normalisation"),
    stat(ref?.owt ? `${esc(ref.owt)}${ref.avw != null ? `, ${fmt(ref.avw, 3)} nm` : ""}` : null, "Water type, AVW", OWT_ABOUT),
  ].join("");
  return `<div class="stats vstats">${cards}</div>
    ${aod.length ? `<figure class="vaod">${aodChart(aod)}<figcaption class="mute small">Aerosol optical depth at the AERONET-OC record.</figcaption></figure>` : ""}
    ${aoc && r.source_url ? `<p class="small"><a href="${esc(r.source_url)}" target="_blank" rel="noopener" title="The AERONET-OC record of the day as AERONET-OC serves it (level ${esc(r.data_level || "")}, every measurement of the day)">AERONET-OC data of the day</a></p>` : ""}
    ${r.file ? `<p class="mute small" title="The WATERHYPERNET file the record comes from">${esc(r.file)}</p>` : ""}`;
}
/* a capture's part "In-situ matchups": each site it matched, with the spectra and the windows' quality */
const hyperMatchups = h => `${dirOf(h)}/report/hypernets/hyperspectral/figures/matchups`;   // HYPSO against WATERHYPERNET, a figure per matchup
/* the file a window was read from: HYPSO's L2A by name; a PACE OCI granule linked to NASA's OB.DAAC (downloading asks for an
   Earthdata sign-in), an OLCI product to its entry in the Copernicus Data Space catalogue */
const windowFile = s => !s.file ? "" : /^PACE_OCI\./.test(s.file) ? { text: s.file, href: `https://oceandata.sci.gsfc.nasa.gov/getfile/${encodeURIComponent(s.file)}`, title: "The granule at NASA's OB.DAAC (downloading asks for an Earthdata sign-in)" }
  : /^S3[AB]_OL_/.test(s.file) ? { text: s.file, href: `https://catalogue.dataspace.copernicus.eu/odata/v1/Products?$filter=${encodeURIComponent(`Name eq '${s.file}'`)}`, title: "The product's entry in the Copernicus Data Space catalogue (its id, size and dates; downloading needs a Copernicus Data Space account)" } : s.file;
const NOTE = { "no AERONET-OC data": "AERONET-OC had no data for its days (may come later: AERONET-OC publishes days after)", "no AERONET-OC record within the limits": "no AERONET-OC measurement close enough in time" };
function againButton(c) {
  if (!may("insitu")) return "";
  setTimeout(() => { const b = $("#vagain"); if (b) b.onclick = () => { b.disabled = true; api("validation/again", { captures: [c.name] }).then(() => { b.textContent = "Asked: looking again"; $("#vagainnote").textContent = "The worker looks within a minute; open this part again in a few minutes."; }).catch(e => { b.disabled = false; $("#vagainnote").textContent = e.message; }); }; });
  return `<p class="row"><button type="button" id="vagain" title="Look for this capture's in-situ matchups again, asking AERONET-OC again for its days instead of the answers kept from before (for a capture matched before its in-situ data was published). The statistics and the analysis are made again too">Look again</button><span class="mute small" id="vagainnote" role="status"></span></p>`;
}
export async function captureValidation(el, c) {
  el.innerHTML = `<p class="mute">Loading…</p>`;
  const h = hypsoOf(c.satellite), v = await loadValidation(h), d = v?.captures?.includes(c.name) ? await fetch(`reports/validation/${encodeURIComponent(c.name)}.json`).then(r => r.ok ? r.json() : null).catch(() => null) : null;
  if (!d || !d.matchups.length) {
    const u = v?.unmatched?.[c.name], notes = Object.entries(u?.notes || {});
    el.innerHTML = `<p class="mute">This capture has no matchup with in-situ measurements${u ? `, looked ${esc((u.time || "").slice(0, 16).replace("T", " "))} UTC` : ""}.</p>${notes.length ? `<ul class="small">${notes.map(([s, n]) => `<li>${s ? `${esc(s)}: ` : ""}${esc(NOTE[n] || n)}</li>`).join("")}</ul>` : ""}${againButton(c)}`;
    return;
  }
  el.innerHTML = againButton(c) + d.matchups.map((m, k) => { const ref = m.sources.find(s => s.source === m.network), methods = m.sources.filter(s => s !== ref).map(s => s.method);
    return `<section class="vmatch"><h3><a href="#/validation/${encodeURIComponent(m.site)}${hq(h)}">${esc(m.site)}</a> <span class="mute small">${esc(nameOf(m.network))}${ref && ref.time_diff_min != null ? `, ${fmt(Math.abs(ref.time_diff_min), 2)} min ${ref.time_diff_min < 0 ? "before" : "after"} the capture` : ""}</span></h3>
      ${legend(methods, m.network)}<figure>${spectrum(m.sources, m.network)}<figcaption class="mute small">Lines: each on its own bands; markers: at the in-situ bands, as compared.</figcaption></figure><div id="vq${k}"></div>${m.sources.some(s => isSensor(s.method)) ? `<p class="mute small">File: what each window was read from. PACE OCI granules link to NASA's OB.DAAC, OLCI products to their Copernicus Data Space catalogue entry.</p>` : ""}
      ${m.network === "hypernets" ? `<figure class="vhyper" hidden><img alt="HYPSO against WATERHYPERNET on HYPSO's bands" src="${hyperMatchups(h)}/${encodeURIComponent(`${c.name}__${m.site}`)}.png"><figcaption class="mute small">On HYPSO's bands: WATERHYPERNET convolved to each HYPSO band, and HYPSO over it (hypso-analysis' hypernets module). <a href="${hyperMatchups(h)}/${encodeURIComponent(`${c.name}__${m.site}`)}.pdf">PDF</a></figcaption></figure>` : ""}
      <h4>${esc(nameOf(m.network))} record</h4>${recordPart(m, ref)}</section>`; }).join("") + `<p class="small dlonly" title="This capture's rows of the matchup table and their spectra, as on the Validation page's downloads">Downloads: <a href="reports/validation/${encodeURIComponent(c.name)}.matchups.csv" download>matchups.csv</a> · <a href="reports/validation/${encodeURIComponent(c.name)}.spectra.csv" download>spectra.csv</a></p>${d.matchups.some(m => closed(m.network)) ? noFiles() : ""}<p><a href="#/validation">All matchups: Validation</a></p>`;
  el.querySelectorAll(".vhyper img").forEach(i => { i.onload = () => { i.closest("figure").hidden = false; }; });
  d.matchups.forEach((m, k) => sheet($(`#vq${k}`, el), [["Method", x => nameOf(x.method)], ["Release", x => x.release], ["Valid pixels (%)", x => x.percent_valid, v => fmt(v)], ["CV, 405 to 570 nm", x => x.cv_median, v => fmt(v)], ["Passes quality", x => x.passes_quality == null ? "" : x.passes_quality ? "Yes" : "No"], ["Water type", x => x.owt], ["AVW (nm)", x => x.avw], ["File", windowFile]], m.sources.filter(s => s.source !== m.network)));
}
