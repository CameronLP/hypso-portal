// HYPSO Data Portal, validation.js: TODO 174: HYPSO's remote-sensing reflectance against in-situ measurements (AERONET-OC,
// WATERHYPERNET). The numbers are made by portal.build.validation (hypso-calval's matchups, hypso-analysis' filters and
// statistics) into reports/validation.json and reports/validation/<capture>.json; this module only shows them: the
// Validation page, a page per site, and the In-situ matchups part of a capture.
import { $, METHODS, esc, page } from "./core.js";
import { homeTable } from "./pages.js";
import { notFound } from "../app.js";

let asked = null;
/* the overview (statistics and every pair), once per page load; null when the portal has none */
export const loadValidation = () => asked || (asked = fetch("reports/validation.json").then(r => r.ok ? r.json() : null).catch(() => null));
const NAMES = { ...METHODS, pace_oci: "PACE OCI", s3a_olci: "Sentinel-3A OLCI", s3b_olci: "Sentinel-3B OLCI", aeronet_oc: "AERONET-OC", hypernets: "WATERHYPERNET" };
const nameOf = m => NAMES[m] || m;
const SHAPES = ["circle", "square", "triangle", "diamond"], DASHES = ["", "6 3", "2 3", "9 3 2 3"];
const fmt = (v, d = 3) => v == null || !isFinite(v) ? "" : Math.abs(v) >= 1000 || (Math.abs(v) < 0.001 && v !== 0) ? v.toExponential(2) : String(+v.toPrecision(d));
const capLink = c => `#/captures/${encodeURIComponent(c)}/validation`;
const ABOUT = v => `Matchups by hypso-calval (its calval window: ${v.settings.box_size} × ${v.settings.box_size} pixels around the site, flagged pixels left out, AERONET-OC within ${v.settings.max_time_diff_min} min and WATERHYPERNET within ${v.settings.hypernets_max_time_diff_min} min of the capture, sun zenith up to ${v.settings.aeronet_sza_max}°). Pairs and statistics by hypso-analysis with its default filters: a method's window is left out when fewer than ${v.settings.filters.min_percent_valid} % of its pixels are valid or its CV (405 to 570 nm) is above ${v.settings.filters.cv_max}, a single value when it is more than ${v.settings.filters.std_max} robust standard deviations from the method's others. MdSA: median symmetric accuracy. Bias: median ratio of HYPSO to in-situ. Slope and R²: type II regression.`;

function marker(i, x, y, r = 3.6) {             // the method's marker: shape by its place in the list
  const s = SHAPES[i % SHAPES.length];
  if (s === "circle") return `<circle cx="${x}" cy="${y}" r="${r}"/>`;
  if (s === "square") return `<rect x="${x - r * 0.85}" y="${y - r * 0.85}" width="${r * 1.7}" height="${r * 1.7}"/>`;
  if (s === "triangle") return `<path d="M${x} ${y - r * 1.1}L${x + r} ${y + r * 0.8}L${x - r} ${y + r * 0.8}z"/>`;
  return `<path d="M${x} ${y - r * 1.2}L${x + r} ${y}L${x} ${y + r * 1.2}L${x - r} ${y}z"/>`;
}
const legend = (methods, reference) => `<div class="vlegend">${reference ? `<span><svg viewBox="0 0 22 12" width="22" height="12" class="vchart"><g class="ref"><path d="M1 6H21"/>${marker(0, 11, 6, 3)}</g></svg>${esc(nameOf(reference))}</span>` : ""}${methods.map((m, i) => `<span><svg viewBox="0 0 22 12" width="22" height="12" class="vchart"><g class="s${i % 4}"><path d="M1 6H21" stroke-dasharray="${DASHES[i % 4]}"/>${marker(i, 11, 6, 3)}</g></svg>${esc(nameOf(m))}</span>`).join("")}</div>`;

/* axes: linear or logarithmic; ticks at 1, 2 and 5 of each decade (log) or at round steps (linear) */
function scale(lo, hi, a, b, log) {
  const f = log ? Math.log10 : x => x, l = f(lo), h = f(hi);
  return v => a + (f(v) - l) / ((h - l) || 1) * (b - a);
}
function ticks(lo, hi, log) {
  if (log) {
    const out = []; for (let e = Math.floor(Math.log10(lo)); e <= Math.ceil(Math.log10(hi)); e++) for (const m of [1, 2, 5]) { const v = m * 10 ** e; if (v >= lo * 0.999 && v <= hi * 1.001) out.push(v); }
    return out.length > 7 ? out.filter(v => /^1/.test(v.toExponential())) : out;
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

/* in-situ against HYPSO at one band, every method; a point opens its capture's matchups */
function scatter(pairs, methods, reference) {
  const W = 460, H = 420, P = { l: 58, r: 14, t: 12, b: 42 };
  const ok = pairs.filter(p => p[6] > 0 && p[7] > 0);
  if (!ok.length) return `<p class="mute">No pairs with values at this band.</p>`;
  const v = ok.flatMap(p => [p[6], p[7]]), lo = Math.min(...v) / 1.3, hi = Math.max(...v) * 1.3;
  const xs = scale(lo, hi, P.l, W - P.r, true), ys = scale(lo, hi, H - P.b, P.t, true), t = ticks(lo, hi, true);
  const dots = ok.map(p => { const i = methods.indexOf(p[4]); return `<a href="${capLink(p[1])}"><g class="s${i % 4}${p[8] ? " out" : ""}">${marker(i, xs(p[6]).toFixed(1), ys(p[7]).toFixed(1))}<title>${esc(`${p[3].slice(0, 10)} ${p[2]}, ${nameOf(p[4])}: in-situ ${fmt(p[6])}, HYPSO ${fmt(p[7])}${p[8] ? ` (left out: ${p[8]})` : ""}`)}</title></g></a>`; }).join("");
  return `<svg class="vchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(nameOf(reference))} against HYPSO">${frame(W, H, P, xs, ys, t, t, `${esc(nameOf(reference))} ${RRS}`, `HYPSO ${RRS}`)}<path d="M${xs(lo)} ${ys(lo)}L${xs(hi)} ${ys(hi)}" class="one"/>${dots}</svg>`;
}

/* HYPSO / in-situ over time at one band */
function overTime(pairs, methods) {
  const W = 700, H = 260, P = { l: 52, r: 14, t: 12, b: 42 };
  const ok = pairs.filter(p => p[6] > 0 && p[7] > 0 && !p[8]);
  if (!ok.length) return `<p class="mute">No pairs with values at this band.</p>`;
  const t = ok.map(p => Date.parse(p[3] + "Z")), r = ok.map(p => p[7] / p[6]), t0 = Math.min(...t) - 864e5 * 10, t1 = Math.max(...t) + 864e5 * 10;
  const lo = Math.min(0.5, ...r) / 1.1, hi = Math.max(2, ...r) * 1.1, xs = scale(t0, t1, P.l, W - P.r, false), ys = scale(lo, hi, H - P.b, P.t, true);
  const months = []; for (let d = new Date(t0); d <= t1; d.setUTCMonth(d.getUTCMonth() + 1)) { d.setUTCDate(1); if (+d >= t0) months.push(+d); }
  const every = Math.ceil(months.length / 8), mt = months.filter((_, i) => i % every === 0);
  const dots = ok.map((p, k) => { const i = methods.indexOf(p[4]); return `<a href="${capLink(p[1])}"><g class="s${i % 4}">${marker(i, xs(t[k]).toFixed(1), ys(r[k]).toFixed(1))}<title>${esc(`${p[3].slice(0, 10)} ${p[2]}, ${nameOf(p[4])}: HYPSO / in-situ ${fmt(r[k])}`)}</title></g></a>`; }).join("");
  return `<svg class="vchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="HYPSO divided by in-situ over time">${frame(W, H, P, xs, ys, mt, ticks(lo, hi, true), "Date", "HYPSO / in-situ", v => new Date(v).toISOString().slice(0, 7))}<path d="M${P.l} ${ys(1)}H${W - P.r}" class="one"/>${dots}</svg>`;
}

/* the spectra of one matchup: in-situ and each method, on their own bands (lines) and at the in-situ bands (markers) */
function spectrum(sources, reference) {
  const W = 700, H = 320, P = { l: 62, r: 14, t: 12, b: 42 };
  const all = sources.flatMap(s => [...(s.native || []), ...(s.aeronet || [])]).filter(p => p[1] != null);
  if (!all.length) return `<p class="mute">No spectra.</p>`;
  const w0 = Math.max(380, Math.min(...all.map(p => p[0])) - 5), w1 = Math.min(900, Math.max(...all.map(p => p[0])) + 5);
  const vals = all.filter(p => p[0] >= w0 && p[0] <= w1).map(p => p[1]), lo = Math.min(0, ...vals), hi = Math.max(...vals) * 1.08;
  const xs = scale(w0, w1, P.l, W - P.r, false), ys = scale(lo, hi, H - P.b, P.t, false);
  const methods = sources.filter(s => s.source !== reference).map(s => s.method);
  const line = pts => pts.filter(p => p[1] != null && p[0] >= w0 && p[0] <= w1).map((p, k) => `${k ? "L" : "M"}${xs(p[0]).toFixed(1)} ${ys(p[1]).toFixed(1)}`).join("");
  const draw = (s, cls, i) => `<g class="${cls}">${s.native ? `<path d="${line(s.native)}" fill="none" stroke-dasharray="${cls === "ref" ? "" : DASHES[i % 4]}"/>` : s.aeronet ? `<path d="${line(s.aeronet)}" fill="none"/>` : ""}${(s.aeronet || []).filter(p => p[1] != null && p[0] >= w0 && p[0] <= w1).map(p => `${marker(i, xs(p[0]).toFixed(1), ys(p[1]).toFixed(1), 3.2)}`).join("")}<title>${esc(nameOf(s.method))}</title></g>`;
  const ref = sources.find(s => s.source === reference);
  return `<svg class="vchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Spectra of the matchup">${frame(W, H, P, xs, ys, ticks(w0, w1, false), ticks(lo, hi, false), "Wavelength (nm)", RRS)}${sources.filter(s => s.source !== reference).map(s => draw(s, `s${methods.indexOf(s.method) % 4}`, methods.indexOf(s.method))).join("")}${ref ? draw(ref, "ref", 0) : ""}</svg>`;
}

/* the reference and band chosen, kept in the address (?ref=hypernets&band=560) */
function chosenView(v, f) {
  const refs = Object.keys(v.references), ref = refs.includes(f.ref) ? f.ref : refs[0], r = v.references[ref];
  const band = r && r.bands.includes(+f.band) ? +f.band : r && (r.bands.includes(560) ? 560 : r.bands[0]);
  return { refs, ref, r, band };
}
function choices(v, c, base, network = true) {
  const go = (k, val) => { const q = new URLSearchParams({ ref: c.ref, band: c.band, [k]: val }); location.hash = `${base}?${q}`; };
  setTimeout(() => { const a = $("#vref"), b = $("#vband"); if (a) a.onchange = () => go("ref", a.value); if (b) b.onchange = () => go("band", b.value); });
  return `<div class="vchoices">${network ? `<label class="vrow">In-situ network<select id="vref" title="Which in-situ measurements HYPSO is compared with">${c.refs.map(k => `<option value="${k}" ${k === c.ref ? "selected" : ""}>${esc(v.references[k].label)} (${v.references[k].matchups} matchups)</option>`).join("")}</select></label>` : ""}
    <label class="vrow">Band<select id="vband" title="The in-situ band the charts show">${c.r.bands.map(b => `<option value="${b}" ${b === c.band ? "selected" : ""}>${b} nm</option>`).join("")}</select></label></div>`;
}
const metricRows = r => r.metrics.map(x => ({ ...x, name: nameOf(x.method) }));
const METRIC_COLS = [["Band (nm)", x => x.band], ["Method", x => x.name], ["Pairs", x => x.n], ["MdSA (%)", x => x.mdsa, v => fmt(v)], ["Bias", x => x.bias, v => fmt(v)], ["Slope", x => x.slope, v => fmt(v)], ["R²", x => x.r2, v => fmt(v)], ["RMSE (sr⁻¹)", x => x.rmse, v => fmt(v)]];

export async function validationPage(site, f = {}) {
  const v = await loadValidation();
  if (!v || !Object.keys(v.references || {}).length) { page.innerHTML = `<div class="home"><h1>Validation</h1><p class="mute">No matchups yet.</p></div>`; return; }
  if (site && !v.sites[site]) return notFound();
  const c = chosenView(v, f), info = site ? v.sites[site] : null, base = site ? `#/validation/${encodeURIComponent(site)}` : "#/validation";
  if (site && !v.references[info.network]) { page.innerHTML = `<div class="home"><p><a href="#/validation">‹ Validation</a></p><h1>${esc(site)}</h1><p class="mute">No matchups at this site yet.</p></div>`; return; }
  const ref = site ? info.network : c.ref, r = v.references[ref], band = r.bands.includes(c.band) ? c.band : r.bands[0], cc = { ...c, ref, r, band };
  const pairs = r.pairs.filter(p => p[5] === band && (!site || p[2] === site)), methods = r.methods;
  document.title = `${site ? site + " - " : ""}Validation`;
  page.innerHTML = `<div class="home wideinfo validation">${site ? `<p><a href="#/validation">‹ Validation</a></p>` : ""}<h1>${site ? `${esc(site)} <span class="mute small">${esc(nameOf(info.network))}</span>` : "Validation"}</h1>
    <p class="mute" title="${esc(ABOUT(v))}">HYPSO's remote-sensing reflectance against in-situ measurements, made again when captures at a site are processed. Compared: ${methods.map(nameOf).map(esc).join(", ")}. Hover for how the matchups and statistics are made.</p>
    ${choices(v, cc, base, !site)}
    ${legend(methods, ref)}
    <div class="vcharts"><figure>${scatter(pairs, methods, ref)}<figcaption class="mute small">${band} nm, ${pairs.filter(p => p[7] != null && !p[8]).length} pairs; hollow: left out by the filters. Click a point for its capture.</figcaption></figure>
      <figure>${overTime(pairs, methods)}<figcaption class="mute small">HYPSO divided by ${esc(nameOf(ref))} at ${band} nm (1: agree); pairs kept by the filters.</figcaption></figure></div>
    <h2>By band</h2><div id="vmetrics"></div>
    ${site ? `<h2>Matchups</h2><div id="vmatchups"></div>` : `<h2>Sites</h2><div id="vsites"></div>`}
    <p class="mute small">Made ${esc((v.built || "").slice(0, 16).replace("T", " "))} UTC. Releases: ${Object.entries(v.releases || {}).map(([m, x]) => `${esc(nameOf(m))} ${esc(x)}`).join(", ")}.</p></div>`;
  if (site) {
    homeTable($("#vmetrics"), METRIC_COLS, (r.site_metrics?.[site] || []).map(x => ({ ...x, name: nameOf(x.method) })));
    const byMatchup = new Map(); for (const p of r.pairs.filter(p => p[2] === site && p[5] === band)) { const m = byMatchup.get(p[0]) || { capture: p[1], time: p[3] }; m[p[4]] = p[7] != null && !p[8] && p[6] > 0 ? p[7] / p[6] : null; m.ref = p[6]; byMatchup.set(p[0], m); }
    homeTable($("#vmatchups"), [["Capture", x => x.time.slice(0, 16).replace("T", " "), null, x => capLink(x.capture)], [`In-situ at ${band} nm`, x => x.ref, v => fmt(v)], ...methods.map(m => [`${nameOf(m)} / in-situ`, x => x[m], v => fmt(v)])], [...byMatchup.values()].sort((a, b) => a.time < b.time ? 1 : -1));
  } else {
    homeTable($("#vmetrics"), METRIC_COLS, metricRows(r));
    const rows = Object.entries(v.sites).filter(([, s]) => s.matchups).map(([name, s]) => { const row = { name, network: nameOf(s.network), matchups: s.matchups }; for (const x of (v.references[s.network]?.by_site || []).filter(x => x.site === name)) { row[x.method + "_mdsa"] = x.mdsa; row[x.method + "_bias"] = x.bias; } return row; });
    homeTable($("#vsites"), [["Site", x => x.name, null, x => `#/validation/${encodeURIComponent(x.name)}`], ["Network", x => x.network], ["Matchups", x => x.matchups], ...methods.flatMap(m => [[`${nameOf(m)} MdSA (%)`, x => x[m + "_mdsa"], v => fmt(v)], [`${nameOf(m)} bias`, x => x[m + "_bias"], v => fmt(v)]])], rows);
  }
}
/* a capture's part "In-situ matchups": each site it matched, with the spectra and the windows' quality */
export async function captureValidation(el, c) {
  el.innerHTML = `<p class="mute">Loading…</p>`;
  const d = await fetch(`reports/validation/${encodeURIComponent(c.name)}.json`).then(r => r.ok ? r.json() : null).catch(() => null);
  if (!d || !d.matchups.length) { el.innerHTML = `<p class="mute">This capture has no matchup with in-situ measurements.</p>`; return; }
  el.innerHTML = d.matchups.map((m, k) => { const ref = m.sources.find(s => s.source === m.network), methods = m.sources.filter(s => s !== ref).map(s => s.method);
    return `<section class="vmatch"><h3><a href="#/validation/${encodeURIComponent(m.site)}">${esc(m.site)}</a> <span class="mute small">${esc(nameOf(m.network))}${ref && ref.time_diff_min != null ? `, ${fmt(Math.abs(ref.time_diff_min), 2)} min ${ref.time_diff_min < 0 ? "before" : "after"} the capture` : ""}</span></h3>
      ${legend(methods, m.network)}<figure>${spectrum(m.sources, m.network)}<figcaption class="mute small">Lines: each on its own bands; markers: at the in-situ bands, as compared.</figcaption></figure><div id="vq${k}"></div></section>`; }).join("") + `<p><a href="#/validation">All matchups: Validation</a></p>`;
  d.matchups.forEach((m, k) => homeTable($(`#vq${k}`, el), [["Method", x => nameOf(x.method)], ["Release", x => x.release], ["Valid pixels (%)", x => x.percent_valid, v => fmt(v)], ["CV, 405 to 570 nm", x => x.cv_median, v => fmt(v)], ["Passes quality", x => x.passes_quality == null ? "" : x.passes_quality ? "Yes" : "No"]], m.sources.filter(s => s.source !== m.network)));
}
