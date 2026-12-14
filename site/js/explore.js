// HYPSO Data Portal, explore.js: Explore: the timeline, grouping and exploding, search and filters, the explorer itself.
import { $, LEVELS, LEVEL_NAMES, METHODS, SITE, addAllButton, applyGeo, atLeast, api, geoShown, basket, bounds, copyText, day, esc, fail, hasPicture, heading, hideOf, loadSets, netClass, page, pictureUrl, place, productNow, rateOf, rates, read, stamp, state, tags, thumb, title, url, levelOf, viewOnly } from "./core.js";
import { CRAFT, EXTRAS, mineBar, polarView, showBits, setOutlinesHidden, setTickLine, syncOutlineBoxes, tickLineOn, FS_IN, FS_OUT, GOTO_FORM, MARK_PARTS, PINS, ROIS, baseControl, byTouch, capsOff, colourBox, covers, denseView, extras, fillColours, fsButton, groupsOf, isPin, layerControl, layerGate, layersOff, loadMine, makeMap, mapAway, mine, mineOf, outlinesHidden, placeBounds, ready, satNow, satNowSet, setColour, setOutlines, showColours, showExtras, showMe, showNight, showOn, showSpace, tabButton, wireBase, wireGlobe, wireGoto, wireShow, zoomButton } from "./maps.js";
import { EXPORT_CAP_MAX, COAST_MARGIN, MOSAIC_HIDE, MOSAIC_MAX, MOSAIC_TOPS, sortStack, RGB_OPACITY, STATS, exportPlan, exportSet, mosaicFront, mosaicSet, saveMosaicPng, saveMosaicTiff, setMosaicFront, mosaicOut, setMosaicOut, dimmed, fieldTitle, haveCount, lackMark, lackMode, lacks, loadStats, pictureOf, pixBoxes, pixFilter, pixRead, pixelTools, productLabel, productOptions, pvMatch, pvNew, pvParts, pvRead, pvReadRow, pvRow, pvText, rgbOverlay, rgbSelect, rgbStart, setPixFilter, wireRgb, withCount } from "./pictures.js";
import { datasetMenu, panel, productName, setOf, setSections, wireFolds, wirePanel, wirePicture, wireSetMenu, wireSetSections, setPath } from "./capture.js";
import { COLUMNS, MODES, TB, factOf, fitTopbar, saveCsv, tableView, tbl, viewLayout } from "./tables.js";
import { GEOREF_NAMES, loadServerPlaces, serverFx } from "./processing.js";
import { slideView } from "./slides.js";
import { drawn, narrow, route, setDrawer } from "../app.js";
import { wireTargets } from "./targets.js";

// A timeline with a start and an end handle, the number of captures over time, and dates whose spacing follows the scale.
// Wheel or pinch on it zooms, dragging the axis moves it, dragging the period moves the period, double click shows all.
export const DAY = 864e5;
function dateTicks(a, b, room) {
  const days = (b - a) / DAY, want = Math.max(2, room / 58), M = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"], out = [], at = (y, m = 0, d = 1, h = 0) => Date.UTC(y, m, d, h);
  const y0 = new Date(a).getUTCFullYear(), y1 = new Date(b).getUTCFullYear(), push = (t, label, major) => { if (t >= a && t <= b) out.push({ t, label, major }); };
  const months = [1, 2, 3, 6].find(n => days / 30.4 / n <= want), dd = [1, 2, 5, 7, 14].find(n => days / n <= want), hh = [1, 3, 6, 12].find(n => days * 24 / n <= want);
  if (hh && days < 4) for (let t = Math.ceil(a / (hh * 36e5)) * hh * 36e5; t <= b; t += hh * 36e5) { const x = new Date(t), h = x.getUTCHours(); push(t, h ? `${String(h).padStart(2, "0")}:00` : `${x.getUTCDate()} ${M[x.getUTCMonth()]}`, !h); }
  else if (dd && days < 75) for (let t = Math.ceil(a / DAY) * DAY, n = 0; t <= b; t += DAY) { const x = new Date(t), d = x.getUTCDate(); if (dd === 1 || (dd === 2 ? d % 2 === 1 && d < 31 : dd === 5 ? [1, 6, 11, 16, 21, 26].includes(d) : dd === 7 ? x.getUTCDay() === 1 : d === 1 || d === 15)) push(t, d === 1 || !n++ ? `${d} ${M[x.getUTCMonth()]}${d === 1 && !x.getUTCMonth() ? " " + x.getUTCFullYear() : ""}` : `${d} ${M[x.getUTCMonth()]}`, d === 1); }
  else if (months) for (let y = y0; y <= y1; y++) for (let m = 0; m < 12; m += months) push(at(y, m), m ? M[m] : String(y), !m);
  else { const ys = [1, 2, 5, 10].find(n => (y1 - y0 + 1) / n <= want) || 20; for (let y = Math.ceil(y0 / ys) * ys; y <= y1; y += ys) push(at(y), String(y), true); }
  if (out.length && !out.some(x => /\d{4}/.test(x.label))) out[0].label += ` ${new Date(out[0].t).getUTCFullYear()}`;
  return out;
}
function timeline(el, { onChange, onPoint = () => {}, onPick = () => {}, onCursor = () => {} }) {
  el.className = "timeline"; el.innerHTML = `<svg aria-hidden="true"></svg><div class="period"></div><div class="knob" role="slider" tabindex="0" aria-label="From"><span></span></div><div class="knob" role="slider" tabindex="0" aria-label="Until"><span></span></div><div class="sum"></div><div class="cur" hidden><span></span><button type="button" title="Remove the time marker (Esc)" aria-label="Remove the time marker">×</button></div><div class="at" hidden><span></span></div>`;
  const svg = $("svg", el), period = $(".period", el), knobs = [...el.querySelectorAll(".knob")], pad = 14, H = 58;
  const sum = $(".sum", el), mark = $(".at", el), cur = $(".cur", el); let cursor = null, said = "", part = null, times = [], bars = [], full = [0, 1], view = [0, 1], sel = [null, null], zoomed = false, width = 300, queued = false;
  const X = t => pad + (t - view[0]) / (view[1] - view[0]) * (width - 2 * pad), T = x => view[0] + (x - pad) / (width - 2 * pad) * (view[1] - view[0]), lo = () => sel[0] ?? full[0], hi = () => sel[1] ?? full[1];
  const iso = t => new Date(t).toISOString().slice(0, 10), clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const tell = () => { if (!queued) { queued = true; requestAnimationFrame(() => { queued = false; onChange(sel[0], sel[1]); }); } };
  function choose(a, b) { a = clamp(a, full[0], full[1]); b = clamp(b, full[0], full[1]); sel = [a <= full[0] ? null : a, b >= full[1] ? null : b]; draw(); tell(); }
  function draw() {
    width = Math.max(140, el.clientWidth); svg.setAttribute("viewBox", `0 0 ${width} ${H}`); svg.setAttribute("width", width);
    const bins = Math.max(10, Math.floor(width / 6)), n = new Array(bins).fill(0); for (const t of times) { const k = Math.floor((X(t) - pad) / (width - 2 * pad) * bins); if (k >= 0 && k < bins) n[k]++; }
    bars = n; const top = Math.max(1, ...n), bw = (width - 2 * pad) / bins; let last = -1e9;
    const m = part && new Array(bins).fill(0); if (m) for (const t of part) { const k = Math.floor((X(t) - pad) / (width - 2 * pad) * bins); if (k >= 0 && k < bins) m[k]++; }
    svg.innerHTML = n.map((v, k) => v && m ? `<rect class="off" x="${pad + k * bw}" y="${34 - 24 * v / top}" width="${Math.max(1, bw - 1)}" height="${24 * v / top}"/>${m[k] ? `<rect class="in" x="${pad + k * bw}" y="${34 - 24 * Math.min(v, m[k]) / top}" width="${Math.max(1, bw - 1)}" height="${24 * Math.min(v, m[k]) / top}"/>` : ""}` : v ? `<rect x="${pad + k * bw}" y="${34 - 24 * v / top}" width="${Math.max(1, bw - 1)}" height="${24 * v / top}"/>` : "").join("") + `<line class="axis" x1="${pad}" x2="${width - pad}" y1="34" y2="34"/>`
      + dateTicks(view[0], view[1], width - 2 * pad).map(k => { const x = X(k.t), w = k.label.length * 6.2, fits = x - w / 2 > last + 4 && x + w / 2 < width && x - w / 2 > 0; if (fits) last = x + w / 2; return `<line class="${k.major ? "major" : ""}" x1="${x}" x2="${x}" y1="34" y2="${k.major ? 43 : 39}"/>${fits ? `<text class="${k.major ? "major" : ""}" x="${x}" y="54" text-anchor="middle">${k.label}</text>` : ""}`; }).join("");
    const a = clamp(X(lo()), pad, width - pad), b = clamp(X(hi()), pad, width - pad); period.style.left = a + "px"; period.style.width = Math.max(0, b - a) + "px";
    [[a, lo()], [b, hi()]].forEach(([x, t], k) => { const e = knobs[k]; e.style.left = x + "px"; $("span", e).textContent = iso(t); e.setAttribute("aria-valuetext", iso(t)); e.setAttribute("aria-valuenow", Math.round(t / DAY)); e.setAttribute("aria-valuemin", Math.round(full[0] / DAY)); e.setAttribute("aria-valuemax", Math.round(full[1] / DAY)); e.classList.toggle("off", X(t) < pad - 1 || X(t) > width - pad + 1); });
    const cx = cursor == null ? -1 : X(cursor); cur.hidden = cursor == null || cx < pad - 1 || cx > width - pad + 1; if (!cur.hidden) { cur.style.left = cx + "px"; const l = $("span", cur), shut = $("button", cur); l.textContent = said || iso(cursor); const half = l.offsetWidth / 2; const lx = clamp(cx, half, Math.max(half, width - half - 18)) - cx; l.style.left = lx + "px"; shut.style.left = lx + half + "px"; }
    let inside = 0; for (const t of times) if (t >= lo() && t <= hi()) inside++;
    sum.textContent = `${inside} capture${inside === 1 ? "" : "s"}`; const half = sum.offsetWidth / 2 || 40; sum.style.left = clamp((a + b) / 2, half, Math.max(half, width - half)) + "px";
    const close = b - a < 92; knobs[0].classList.toggle("left", close); knobs[1].classList.toggle("right", close);
    knobs.forEach((e, k) => { const sp = $("span", e), w = sp.offsetWidth, x = k ? b : a, f = close ? (k ? -0.04 : -0.96) : -0.5, at = Math.min(Math.max(x + f * w, 0), Math.max(0, width - w)); sp.style.transform = `translateX(${at - x}px)`; });   // dates stay inside
  }
  function setView(a, b) { const least = DAY / 2, most = full[1] - full[0]; let w = clamp(b - a, Math.min(least, most), most); if (b - a !== w) { const m = (a + b) / 2; a = m - w / 2; } a = clamp(a, full[0], full[1] - w); view = [a, a + w]; zoomed = w < most * 0.999; draw(); }
  const here = e => e.clientX - el.getBoundingClientRect().left;
  el.addEventListener("wheel", e => { e.preventDefault(); const t = T(here(e)), k = Math.exp(clamp(e.deltaY, -120, 120) * 0.004); setView(t - (t - view[0]) * k, t + (view[1] - t) * k); }, { passive: false });
  el.addEventListener("dblclick", () => api.reset());
  // a line under the mouse, with the date there and the captures of that bar; while a handle moves, the handle says it
  let pointed = "";
  const pointTo = r => { const key = r ? r.join() : ""; if (key !== pointed) { pointed = key; onPoint(r); } };
  function point(x) {
    const on = x != null && x >= pad && x <= width - pad && !(drag && drag.knob >= 0); mark.hidden = !on; if (!on) return pointTo(null);
    const w = (width - 2 * pad) / bars.length, k = clamp(Math.floor((x - pad) / w), 0, bars.length - 1), from = T(pad + k * w), to = T(pad + (k + 1) * w), n = bars[k], a = iso(from), b = iso(to - 1), hours = to - from < DAY;
    const label = $("span", mark); label.textContent = `${hours ? new Date(T(x)).toISOString().slice(0, 16).replace("T", " ") : a === b ? a : `${a} to ${b}`}: ${n} capture${n === 1 ? "" : "s"}`; mark.style.left = x + "px"; pointTo(n ? [from, to] : null);
    const half = label.offsetWidth / 2; label.style.left = clamp(x, half, Math.max(half, width - half)) - x + "px";
  }
  $("button", cur).onclick = e => { e.stopPropagation(); onCursor(null); }; $("button", cur).addEventListener("pointerdown", e => e.stopPropagation());
  const fingers = new Map(); let drag = null;
  el.addEventListener("pointermove", e => { if (e.pointerType === "mouse") point(here(e)); }); el.addEventListener("pointerleave", () => point(null));
  el.addEventListener("pointerdown", e => {
    if (e.button) return; el.setPointerCapture(e.pointerId); fingers.set(e.pointerId, here(e)); e.preventDefault();
    const k = knobs.findIndex(n => n.contains(e.target)); if (k >= 0) knobs[k].focus({ preventScroll: true });
    drag = fingers.size === 2 ? { pinch: Math.abs([...fingers.values()][0] - [...fingers.values()][1]), view: [...view], mid: T(([...fingers.values()][0] + [...fingers.values()][1]) / 2) } : { knob: k, period: e.target === period, x: here(e), lo: lo(), hi: hi(), view: [...view] };
  });
  el.addEventListener("pointermove", e => {
    if (!drag || !fingers.has(e.pointerId)) return; fingers.set(e.pointerId, here(e));
    if (drag.pinch) { if (fingers.size === 2) { const [p, q] = [...fingers.values()], r = drag.pinch / Math.max(10, Math.abs(p - q)); setView(drag.mid - (drag.mid - drag.view[0]) * r, drag.mid + (drag.view[1] - drag.mid) * r); } return; }
    const dt = (here(e) - drag.x) / (width - 2 * pad) * (drag.view[1] - drag.view[0]);
    if (drag.knob === 0) choose(Math.min(drag.lo + dt, hi()), hi()); else if (drag.knob === 1) choose(lo(), Math.max(drag.hi + dt, lo()));
    else if (drag.period && (sel[0] != null || sel[1] != null)) { const w = drag.hi - drag.lo, a = clamp(drag.lo + dt, full[0], full[1] - w); choose(a, a + w); }
    else if (zoomed) setView(drag.view[0] - dt, drag.view[1] - dt);
  });
  // a click on a bar picks its captures
  el.addEventListener("pointerup", e => { if (!drag || drag.pinch || drag.knob >= 0 || Math.abs(here(e) - drag.x) > 4) return; const w = (width - 2 * pad) / bars.length, k = Math.floor((here(e) - pad) / w); onCursor(T(here(e))); if (bars[k]) onPick([T(pad + k * w), T(pad + (k + 1) * w)]); });
  for (const type of ["pointerup", "pointercancel"]) el.addEventListener(type, e => { fingers.delete(e.pointerId); drag = null; });
  knobs.forEach((e, k) => e.addEventListener("keydown", ev => { const d = { ArrowLeft: -1, ArrowDown: -1, ArrowRight: 1, ArrowUp: 1, PageDown: -30, PageUp: 30 }[ev.key], t = ev.key === "Home" ? full[0] : ev.key === "End" ? full[1] : d ? (k ? hi() : lo()) + d * DAY * (ev.shiftKey ? 7 : 1) : null; if (t == null) return; ev.preventDefault(); k ? choose(lo(), Math.max(t, lo())) : choose(Math.min(t, hi()), hi()); }));
  new ResizeObserver(() => document.body.contains(el) && draw()).observe(el);
  const api = {
    el,
    data(list) {                               // follows the captures that were found: the scale covers them
      times = list; const a = list.length ? Math.min(...list) : Date.now() - 365 * DAY, b = list.length ? Math.max(...list) : Date.now(), m = Math.max(DAY / 2, (b - a) * 0.01), was = view; full = [a - m, b + m];
      sel = sel.map(t => t == null ? null : t <= full[0] || t >= full[1] ? null : t); if (zoomed && was[0] >= full[0] && was[1] <= full[1]) draw(); else { view = [...full]; zoomed = false; draw(); }
    },
    part(list) { part = list; draw(); },       // the bars of these stand out; null: all alike
    cursor(t, text = "") { if (t !== undefined) { cursor = t; said = text; if (t != null && zoomed && (t < view[0] || t > view[1])) { const w = view[1] - view[0]; setView(t - w / 2, t + w / 2); } else draw(); } return cursor; },   // null: none
    fit() { const a = lo(), b = hi(), m = Math.max(DAY / 4, (b - a) * 0.04); setView(a - m, b + m); },   // to the chosen period
    zoom(k) { const m = (view[0] + view[1]) / 2, w = (view[1] - view[0]) / 2 * k; setView(m - w, m + w); },
    reset() { view = [...full]; zoomed = false; sel = [null, null]; draw(); tell(); },
    startPlay() { const w = hi() - lo(), all = full[1] - full[0]; if (w > all * 0.9) choose(full[0], full[0] + all / 8); else if (sel[1] == null) choose(full[0], full[0] + w); },
    step() { const w = hi() - lo(), d = (full[1] - full[0]) / 240, a = Math.min(lo() + d, full[1] - w); choose(a, a + w); return a + w < full[1]; },
    restart() { const w = hi() - lo(); choose(full[0], full[0] + w); },
  };
  return api;
}

// Explode view: captures that overlap where the map was clicked, spread out around that point with their pictures.
// Very many captures of a place are shown in groups, and a group opens in place until at most this many are in it. The levels
// of a way of grouping (Group by, in the bar) are always the same, so that a capture is found again where it was; Time:
// place, year, month, (week, only when a month has more days than fit), day. A level where all are in one group is passed (its
// label shown beside the crumbs); place is also passed when there are too many places for the map. Calendar boundaries (UTC),
// not equal parts: new captures do not move the others. What is left over (more on one day than fit; Flat) comes in pages.
export const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const MONTH_NAMES = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const GROUP_BY = { time: ["Time", "Place, year, month, day", ["place", "year", "month", "week", "day"]], season: ["Season", "Place, month of the year (all years), year, day", ["place", "season", "year", "day"]],
  satellite: ["Satellite", "Satellite, year, month, day", ["satellite", "year", "month", "week", "day"]], flat: ["Flat", "No groups: newest first, in pages", []] };
const groupBy = () => { const g = read("explodeGroup", "time"); return GROUP_BY[g] ? g : "time"; };
function groupSteps(caps, most, depth = 0, how = groupBy()) {
  if (caps.length <= most) return null;
  const utc = c => new Date(c.ms), by = (f, label, order) => { const m = new Map(); for (const c of caps) { const k = f(c); if (!m.has(k)) m.set(k, []); m.get(k).push(c); } return [...m].sort((x, y) => order(x[0], y[0])).map(([k, l]) => ({ label: label(k, l), caps: l, test: c => f(c) === k })); };
  const newest = (x, y) => y - x, ym = c => utc(c).getUTCFullYear() * 12 + utc(c).getUTCMonth(), mon = k => `${MONTHS[k % 12]} ${Math.floor(k / 12)}`, days = new Set(caps.map(c => day(c.time))).size;
  const level = {
    place: () => groupsOf(caps).sort((x, y) => y.list.length - x.list.length).map(g => { const names = new Set(g.list.map(c => c.name)), n = new Map(); for (const c of g.list) n.set(place(c), (n.get(place(c)) || 0) + 1); return { label: [...n].sort((x, y) => y[1] - x[1])[0][0], caps: g.list, test: c => names.has(c.name) }; }),
    year: () => by(c => utc(c).getUTCFullYear(), String, newest),
    month: () => by(ym, mon, newest),
    week: () => by(c => ym(c) * 8 + Math.min(4, Math.floor((utc(c).getUTCDate() - 1) / 7)), k => { const w = k % 8, m = Math.floor(k / 8); return `${w * 7 + 1} to ${w === 4 ? new Date(Date.UTC(Math.floor(m / 12), m % 12 + 1, 0)).getUTCDate() : w * 7 + 7} ${mon(m)}`; }, newest),
    day: () => by(c => day(c.time), k => k, (x, y) => y.localeCompare(x)),
    season: () => by(c => utc(c).getUTCMonth(), k => `${MONTH_NAMES[k]}, all years`, (x, y) => x - y),
    satellite: () => by(c => c.satellite || "unknown", k => k, (x, y) => x.localeCompare(y)),
  };
  const skipped = [], levels = GROUP_BY[how][2];
  for (let lv = depth; lv < levels.length; lv++) {
    const name = levels[lv]; if (name === "week" && days <= most) continue;   // weeks only when the days of a month do not fit
    const g = level[name]();
    if (g.length === 1) { skipped.push(g[0].label); continue; }                        // all in one: that says where they are
    if (g.length > most && name === "place") continue;                                 // too many places for the map: by time
    if (g.length > 1) return { groups: g, level: lv, skipped };
  }
  if (depth > levels.length) return null;                                            // a page is not opened into pages again
  const list = [...caps].sort((a, b) => b.ms - a.ms), n = Math.min(most, Math.ceil(list.length / most)), size = Math.ceil(list.length / n), out = [];   // the rest in pages, newest first
  for (let i = 0; i < list.length; i += size) { const part = list.slice(i, i + size), names = new Set(part.map(c => c.name)), a = part[part.length - 1], b = part[0], one = day(a.time) === day(b.time);
    out.push({ label: one ? (levels.length ? `${stamp(a).slice(11, 16)} to ${stamp(b).slice(11, 16)}` : day(a.time)) : `${day(a.time)} to ${day(b.time)}`, caps: part, test: c => names.has(c.name) }); }
  return out.length > 1 ? { groups: out, level: levels.length, skipped } : null;
}
// where one was in the explode view at a place (the labels of the groups opened): opened there again, it goes back to it
const explodeKey = caps => { const n = new Map(); for (const c of caps) n.set(place(c), (n.get(place(c)) || 0) + 1); const p = [...n].sort((x, y) => y[1] - x[1])[0]?.[0]; return p ? `${groupBy()}:${p}` : ""; };
const explodeWas = key => (read("explodePaths", {}) || {})[key] || [];
function explodeKeep(key, labels) { if (!key) return; const all = read("explodePaths", {}) || {}; delete all[key]; if (labels.length) all[key] = labels; const keys = Object.keys(all); for (const k of keys.slice(0, Math.max(0, keys.length - 60))) delete all[k]; try { localStorage.setItem("hypso.explodePaths", JSON.stringify(all)); } catch { /* private window */ } }
// the picture of a group: the one with the most water (no flag set), not badly corrupted
const bestOf = caps => caps.reduce((a, c) => { const q = x => !x.hasImages ? -2 : x.corrupted > 0.2 ? -1 : factOf(x, "clear_water") ?? 0; return q(c) > q(a) ? c : a; }, caps[0]);
const EXPLODE_MAX = 24, XBAR = 48;           /* EXPLODE_MAX: the gallery strip's month marks; the explode view's own limit scales with the map (explodeMost) */
/* how many pictures the explode view shows before it groups them: what fits in up to three columns each side at a readable size (8 to 60) */
const explodeMost = el => { const W = el.clientWidth || innerWidth, H = el.clientHeight || innerHeight, small = W < 600, w = small ? 54 : 84, h = Math.round(w * 1.08), gap = 8, top = (small ? 100 : 118) + XBAR, bottom = 138;
  const rows = Math.max(1, Math.floor((H - top - bottom + gap) / (h + gap))), perSide = Math.max(1, Math.min(3, Math.floor(W * 0.3 / (w + gap)))); return Math.max(8, Math.min(60, rows * perSide * 2)); };           // XBAR: height of the bar at the top of the map while open (style.css .xbar)                      // the newest of them; all are in the side bar
const severalNow = () => { const v = read("ring", "explode"); return v === true ? "explode" : v === false ? "list" : ["explode", "gallery", "list", "hover"].includes(v) ? v : "explode"; };
// The same as a gallery: a strip of pictures at the bottom of the map. The one chosen is shown on the map; arrow keys go on.
function galleryStrip(map, { choose, hover, toggled = () => {}, picture = c => "" }) {
  const el = document.createElement("div"); el.className = "strip"; el.hidden = true; map.getContainer().parentElement.appendChild(el); let now = null, on = null;
  const FILM = [56, 92, 420], film = (v, keep) => { v = Math.round(Math.max(FILM[0], Math.min(FILM[2], v, (map.getContainer().clientHeight || 600) * 0.6))); el.style.setProperty("--film", v + "px"); if (keep) try { localStorage.setItem("hypso.film", JSON.stringify(v)); } catch { /* */ } return v; };
  let size = film(read("film", FILM[1]));
  const close = () => { if (el.hidden) return; el.hidden = true; el.innerHTML = ""; now = null; on = null; toggled(); };
  const mark = name => { on = name; el.querySelectorAll(".film").forEach(b => b.classList.toggle("on", b.dataset.n === on)); const b = el.querySelector(".film.on"); if (b) b.scrollIntoView({ block: "nearest", inline: "center", behavior: "smooth" }); if (now) { const i = now.captures.findIndex(c => c.name === on); $(".at", el).textContent = i >= 0 ? `${i + 1} of ${now.captures.length}` : ""; } };
  const go = d => { const L = now.captures, i = L.findIndex(c => c.name === on), c = L[i < 0 ? 0 : (i + d + L.length) % L.length]; if (c) choose(c); };
  function draw() {
    el.innerHTML = `<div class="stripgrip" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="Size of the pictures" title="Drag up or down to make the pictures larger or smaller; double click to reset"></div><div class="row nowrap striphead"><b>${now.captures.length} captures here</b>${withCount(now.captures)}<span class="mute at"></span><span class="row nowrap"><span class="pair player"><button type="button" data-go="-1" title="Before (←)" aria-label="Before">|◀</button><button type="button" data-go="1" title="Next (→)" aria-label="Next">▶|</button></span><button type="button" class="x" data-close aria-label="Close">×</button></span></div><div class="films">${now.captures.slice(0, 600).map((c, i, l) => `${l.length > EXPLODE_MAX && (!i || day(c.time).slice(0, 7) !== day(l[i - 1].time).slice(0, 7)) ? `<span class="filmsep">${esc(`${MONTHS[+day(c.time).slice(5, 7) - 1]} ${day(c.time).slice(0, 4)}`)}</span>` : ""}<button type="button" class="film${dimmed([c]) ? " lacks" : ""}" data-n="${esc(c.name)}" title="${esc(title(c))}${dimmed([c]) ? `: no ${esc(productLabel(productNow()))}` : ""}"><span class="pic">${picture(c) ? `<img loading="lazy" alt="" src="${picture(c)}">` : thumb(c)}${lackMark([c])}</span><span>${esc(day(c.time))}</span></button>`).join("")}</div>`;
    el.querySelectorAll(".film").forEach(b => { const c = state.byName.get(b.dataset.n); b.onclick = () => choose(c); b.onmouseenter = b.onfocus = () => hover(c.name, true); b.onmouseleave = b.onblur = () => hover(c.name, false); });
    const g = $(".stripgrip", el); let from = null;
    g.onpointerdown = e => { if (e.button) return; from = [e.clientY, size]; g.setPointerCapture(e.pointerId); g.classList.add("on"); e.preventDefault(); };
    g.onpointermove = e => { if (from) size = film(from[1] + from[0] - e.clientY); }; g.onpointerup = g.onpointercancel = () => { if (!from) return; from = null; g.classList.remove("on"); size = film(size, true); };
    g.ondblclick = () => { size = film(FILM[1], true); }; g.onkeydown = e => { const d = { ArrowUp: 20, ArrowDown: -20 }[e.key]; if (d) { e.preventDefault(); e.stopPropagation(); size = film(size + d, true); } };
    el.querySelectorAll("[data-go]").forEach(b => b.onclick = () => go(+b.dataset.go)); $("[data-close]", el).onclick = close; $(".films", el).onwheel = e => { if (!e.deltaX) { e.preventDefault(); $(".films", el).scrollLeft += e.deltaY; } }; mark(on);
  }
  window.addEventListener("keydown", function key(e) { if (!document.body.contains(el)) return window.removeEventListener("keydown", key, true); if (e.key === "Escape" && !$("#basket")?.open && !el.hidden && !document.querySelector("dialog[open]")) { e.closedSomething = true; close(); } }, true);
  return {
    open(lngLat, captures, get) { now = { captures, get }; on = null; el.hidden = false; draw(); toggled(); }, close, mark,
    refresh() { if (!now?.get) return; const next = now.get().sort((a, b) => b.ms - a.ms); if (next.length === now.captures.length && next.every((c, i) => c === now.captures[i])) return; now.captures = next; draw(); },
    redraw() { if (now) draw(); }, enlarge(names) { el.querySelectorAll(".film").forEach(b => b.classList.toggle("big", names.has(b.dataset.n))); const b = el.querySelector(".film.big"); if (b) b.scrollIntoView({ block: "nearest", inline: "nearest" }); }, closed: () => el.hidden, locked: () => false,
  };
}
function explodeView(map, { choose, hover, toggled = () => {}, hoverMany = () => {}, opened = () => {}, others = () => true, level = () => {}, tick = null, isTicked = () => false }) {   // tick: Ctrl/⌘ click selects (Shift with it: a range), as in the list
  const layer = document.createElement("div"); layer.className = "explode"; layer.hidden = true; map.getContainer().appendChild(layer);
  let list = [], now = null, locked = true, frame = 0, big = new Set(), on = null, pointedAt = null, path = [];
  // what is shown: captures, or groups of them, inside the groups that were opened
  const inside = () => path.reduce((l, g) => l.filter(g.test), now.captures), holds = (it, name) => it.caps.some(c => c.name === name);
  function fill() {
    let caps = inside(); while (path.length && !caps.length) { path.pop(); caps = inside(); }
    const most = now.most = explodeMost(map.getContainer()), step = groupSteps(caps, most, path.length ? path[path.length - 1].level + 1 : 0), groups = step?.groups; now.context = step?.skipped || [];
    list = groups ? groups.map(g => ({ ...g, c: bestOf(g.caps), level: step.level })) : caps.slice(0, most).map(c => ({ c, caps: [c], label: day(c.time), single: true })); if (now.at) now.at = null; explodeKeep(now.key, path.map(g => g.label));
    opened(path.length ? caps : null); level(caps.map(c => c.name));   /* level: the captures of the bin shown now, for the outlines */
  }
  const centre = it => { const l = it.caps.filter(c => c.lon != null); return l.length ? map.project([l.reduce((n, c) => n + c.lon, 0) / l.length, l.reduce((n, c) => n + c.lat, 0) / l.length]) : map.project(now.lngLat); };
  // pointing at a capture: only its own line stays, so that nothing lies over its picture on the map
  const edge = (c, x, y, q) => {                // where the line from (x, y) to the centre q meets the capture's outline
    const g = state.footprints.get(c.name); let best = 1; if (!g) return q;
    for (const poly of g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]) { const r = poly[0].map(v => map.project(v)); for (let i = 1; i < r.length; i++) { const a = r[i - 1], b = r[i], dx = q.x - x, dy = q.y - y, ex = b.x - a.x, ey = b.y - a.y, d = dx * ey - dy * ex; if (!d) continue; const t = ((a.x - x) * ey - (a.y - y) * ex) / d, u = ((a.x - x) * dy - (a.y - y) * dx) / d; if (t >= 0 && t <= 1 && u >= 0 && u <= 1) best = Math.min(best, t); } }
    return { x: x + (q.x - x) * best, y: y + (q.y - y) * best };
  };
  const point = name => {
    pointedAt = name; const at = name == null ? -1 : list.findIndex(it => holds(it, name));
    if (now?.at) layer.querySelectorAll("g[data-k]").forEach((g, k) => { const l = g.querySelector("line"), dot = g.querySelector("circle"), q = { x: +dot.getAttribute("cx"), y: +dot.getAttribute("cy") }, e = k === at && list[k].single ? edge(list[k].c, +l.getAttribute("x2"), +l.getAttribute("y2"), q) : q; l.setAttribute("x1", e.x); l.setAttribute("y1", e.y); g.classList.toggle("at", k === at); });
    layer.classList.toggle("pointing", at >= 0);
  };
  const close = () => { if (layer.hidden) return; layer.hidden = true; level(null); layer.innerHTML = ""; map.getContainer().classList.remove("exploding"); if (pointedAt) hover(pointedAt, false); hoverMany(null); list = []; now = null; path = []; toggled(); };
  const enlarge = names => { big = names; point(names.size === 1 ? [...names][0] : null); layer.querySelectorAll(".burst").forEach((e, k) => e.classList.toggle("big", !!list[k] && list[k].caps.some(c => big.has(c.name)))); };   // e.g. from the timeline
  const mark = name => { on = name; layer.querySelectorAll(".burst").forEach((e, k) => e.classList.toggle("on", !!list[k] && holds(list[k], on))); };
  const loosely = e => { if (layer.hidden) return; if (e?.type === "resize" && now) { now.at = null; if (explodeMost(map.getContainer()) !== now.most) fill(); } if (!frame) frame = requestAnimationFrame(() => { frame = 0; if (now) draw(false); }); };   // panning and zooming keep it open (the lines go with the map, the pictures stay); it stays open until dismissed (× Dismiss, Escape, a click on empty map) or another place is opened
  // where the pictures go: columns at the left and right edges of the map, so that the captures between them stay free
  function sides(W, H, n, lngLat) {
    const small = W < 600, top = (small ? 100 : 118) + XBAR, bottom = 138, gap = 8, b = bounds(list.flatMap(it => it.caps).slice(0, 200)), p = map.project(lngLat); let x0 = p.x, x1 = p.x;
    if (!b.isEmpty()) for (const q of [b.getNorthWest(), b.getNorthEast(), b.getSouthWest(), b.getSouthEast()]) { const v = map.project(q); if (v.y > -H && v.y < 2 * H) { x0 = Math.min(x0, v.x); x1 = Math.max(x1, v.x); } }
    x0 = Math.max(0, Math.min(W, x0)); x1 = Math.max(0, Math.min(W, x1)); let best = null;
    for (const w of small ? [64, 54, 46] : [96, 84, 72, 62]) {
      const h = Math.round(w * 1.08), rows = Math.max(1, Math.floor((H - top - bottom + gap) / (h + gap))), cols = Math.ceil(n / rows), roomL = Math.floor(x0 / (w + gap)), roomR = Math.floor((W - x1) / (w + gap));
      let left = Math.min(roomL, Math.ceil(cols / 2)), right = Math.min(roomR, cols - left); left = Math.min(roomL, cols - right); const missing = cols - left - right, done = { w, h, rows, left: left + Math.ceil(missing / 2), right: right + Math.floor(missing / 2) };
      if (!best || missing < best.missing) best = { ...done, missing }; if (!missing) break;
    }
    const { w, h, rows, left, right } = best, spots = [], cols = [...Array(left).keys()].map(k => 10 + w / 2 + k * (w + gap)).concat([...Array(right).keys()].map(k => W - 10 - w / 2 - (right - 1 - k) * (w + gap) - (k === right - 1 && !small ? 0 : 0)));
    const per = Math.ceil(n / Math.max(1, cols.length)), room = H - top - bottom;
    cols.forEach((x, c) => { const m = Math.min(per, n - c * per); for (let k = 0; k < m; k++) spots.push([x, top + (room - (m * (h + gap) - gap)) / 2 + k * (h + gap) + h / 2, c < left]); });
    return { at: spots, w, h, W, H, n };
  }
  function back() {                           // back where one was here, with this way of grouping
    now.key = explodeKey(now.captures); path = [];
    for (const label of explodeWas(now.key)) { const step = groupSteps(inside(), explodeMost(map.getContainer()), path.length ? path[path.length - 1].level + 1 : 0), g = step?.groups.find(x => x.label === label); if (!g) break; path.push({ label, test: g.test, level: step.level }); }
  }
  function open(lngLat, captures, get) {
    close(); now = { lngLat, captures: [...captures].sort((a, b) => b.ms - a.ms), get, at: null }; back(); fill(); big = new Set(); layer.hidden = false; map.getContainer().classList.add("exploding"); draw(true); toggled(); }
  function refresh() {                        // what is searched for or the period has changed
    if (!now || !now.get) return; const next = now.get().sort((a, b) => b.ms - a.ms); if (next.length === now.captures.length && next.every((c, i) => c === now.captures[i])) return; now.captures = next; fill(); draw(false);
  }
  function draw(fresh) {
    const { lngLat } = now, lines = read("explodeLines", true) !== false; layer.classList.toggle("still", !fresh); layer.classList.toggle("nolines", !lines);
    const W = layer.clientWidth, H = layer.clientHeight, n = list.length, p = map.project(lngLat); if (!now.at || now.at.n !== n || now.at.W !== W || now.at.H !== H) now.at = sides(W, H, n, lngLat); const { at, w, h } = now.at, total = inside().length;
    layer.innerHTML = `<svg width="${W}" height="${H}" aria-hidden="true">${at.map(([x, y, left], k) => { const q = centre(list[k]); return `<g data-k="${k}" class="${pointedAt && holds(list[k], pointedAt) ? "at" : ""}"><line x1="${q.x}" y1="${q.y}" x2="${left ? x + w / 2 : x - w / 2}" y2="${y}"/><circle cx="${q.x}" cy="${q.y}" r="${list[k].single ? 3.5 : 5}"/></g>`; }).join("")}</svg>
      ${list.map((it, k) => `<button type="button" class="burst ${it.single ? "" : "stack"} ${at[k][2] ? "atleft" : "atright"} ${it.caps.some(c => big.has(c.name)) ? "big" : ""} ${on && holds(it, on) ? "on" : ""} ${dimmed(it.caps) ? "lacks" : ""} ${it.caps.some(c => isTicked(c.name)) ? "ticked" : ""}" style="left:${at[k][0] - w / 2}px;top:${at[k][1] - h / 2}px;width:${w}px;height:${h}px;--dx:${p.x - at[k][0]}px;--dy:${p.y - at[k][1]}px;animation-delay:${k * 12}ms" data-k="${k}" title="${esc(it.single ? title(it.c) : `${it.label}: ${it.caps.length} captures, click to open`)}"><span class="pic">${thumb(productNow() === "l1c" ? it.c : it.caps.find(c => !lacks(c)) || it.c)}${lackMark(it.caps)}${haveCount(it)}${it.single ? "" : `<b class="num">${it.caps.length}</b>`}</span><span class="d">${esc(it.label)}</span></button>`).join("")}
      <div class="xbar" role="toolbar" aria-label="Captures here">${path.length ? `<button type="button" class="xback" data-up="${path.length - 1}" title="Back up one level (Backspace)">‹ Back</button>` : ""}<div class="xcrumbs">${path.length ? `<button type="button" data-up="0" title="All captures here">All ${now.captures.length}</button>${path.map((g, k) => `<span class="sep">›</span><button type="button" data-up="${k + 1}" ${k === path.length - 1 ? "disabled" : ""}>${esc(g.label)}</button>`).join("")}<span class="n">${total}</span>` : `<span class="here">${total} captures here</span>`}${now.context?.length ? `<span class="ctx" title="All of these are in it">${now.context.map(esc).join(" · ")}</span>` : ""}${withCount(inside())}</div><label class="xgroup" title="Group by: ${esc(GROUP_BY[groupBy()][1])}"><span class="xl">Group by</span><select data-groupby aria-label="Group by">${Object.entries(GROUP_BY).map(([k, [t, why]]) => `<option value="${k}" title="${esc(why)}" ${k === groupBy() ? "selected" : ""}>${t}</option>`).join("")}</select></label><button type="button" class="xlines" data-lines aria-pressed="${lines}" aria-label="Lines to the captures" title="${lines ? "Hide" : "Show"} the lines from the pictures to the captures"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 18 18 6"/><circle cx="19" cy="5" r="2"/></svg><span class="xl">Lines</span></button>${(o => `<button type="button" class="xlines" data-others aria-pressed="${!o}" aria-label="Outlines of the other captures" title="${o ? "Show" : "Hide"} the outlines of the other captures on the map (while this is open; the lasting choice is in Show: then only their outlines)"><svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><path d="M3 7l6-3 6 3 6-3v13l-6 3-6-3-6 3z"/></svg><span class="xl">Others</span></button>`)(others())}<button type="button" class="xclose" data-close aria-label="Close" title="Close (Escape)">✕ Close</button></div>`;
    layer.querySelectorAll(".burst").forEach((e, k) => {
      const it = list[k], into = () => { hoverMany(null); path.push({ label: it.label, test: it.test, level: it.level }); fill(); draw(true); point(null); };
      e.onclick = ev => { if (tick && (ev.ctrlKey || ev.metaKey)) { tick(it.single ? [it.c] : it.caps, ev.shiftKey); layer.querySelectorAll(".burst").forEach((b, j) => b.classList.toggle("ticked", list[j].caps.some(c => isTicked(c.name)))); return; }   /* Ctrl/⌘: select, stays open; a stack: all in it */
        if (!it.single) return into(); if (locked) mark(it.c.name); else close(); choose(it.c); };
      e.onmouseenter = e.onfocus = () => { if (it.single) hover(it.c.name, true); else { hoverMany(it.caps); point(it.c.name); } }; e.onmouseleave = e.onblur = () => { if (it.single) hover(it.c.name, false); else { hoverMany(null); point(null); } };
    });
    layer.querySelectorAll("[data-up]").forEach(b => b.onclick = () => { path.length = +b.dataset.up; fill(); draw(true); });
    layer.querySelector("[data-close]").onclick = close;
    const gb = layer.querySelector("[data-groupby]"); gb.onchange = () => { try { localStorage.setItem("hypso.explodeGroup", JSON.stringify(gb.value)); } catch { /* private window */ } back(); fill(); draw(true); }; gb.onkeydown = e => e.stopPropagation();
    layer.querySelector("[data-others]").onclick = () => { others(!others()); draw(false); };
    layer.querySelector("[data-lines]").onclick = () => { try { localStorage.setItem("hypso.explodeLines", JSON.stringify(!lines)); } catch { /* */ } draw(false); };
  }
  map.on("move", loosely); map.on("resize", loosely);
  window.addEventListener("keydown", function key(e) { if (!document.body.contains(layer)) return window.removeEventListener("keydown", key, true); if (e.key === "Escape") { if (!layer.hidden && !document.querySelector("dialog[open]")) { e.closedSomething = true; close(); } } else if (e.key === "Backspace" && path.length && !layer.hidden && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName)) { e.preventDefault(); path.pop(); fill(); draw(true); } }, true);   /* Escape first (capture): forms and popups that keep their keys do not hold the explode view open */
  return { open, close, refresh, redraw: () => { if (now && !layer.hidden) draw(false); }, enlarge, mark, point, closed: () => layer.hidden, locked: () => locked };
}
// every capture whose outline holds the point, newest first
export function capturesAt(list, lngLat) {
  const holds = (ring, x, y) => { let odd = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const w = v => ((v - ring[0][0] + 540) % 360) - 180, xi = w(ring[i][0]) - w(x), xj = w(ring[j][0]) - w(x), yi = ring[i][1] - y, yj = ring[j][1] - y; if ((yi > 0) !== (yj > 0) && 0 < xj - yj * (xi - xj) / (yi - yj)) odd = !odd; } return odd; };
  return list.filter(c => { const g = state.footprints.get(c.name); return g && (g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]).some(p => holds(p[0], lngLat.lng, lngLat.lat)); }).sort((a, b) => b.ms - a.ms);
}

// ---------------------------------------------------------------- filters: in the address, so a search can be shared
// regions: the country at the end of a place's name, and seas and bays as boxes [west, south, east, north] around a capture's centre
const SEAS = [["Adriatic Sea", [12, 40, 20, 46]], ["Baltic Sea", [9.5, 53.5, 30, 66]], ["Black Sea", [27.5, 40.8, 42, 47.3]], ["Chesapeake Bay", [-77.6, 36.5, -75.4, 39.8]], ["East China and Yellow Seas", [118, 24, 131, 41]], ["Mediterranean Sea", [-6, 30, 36.5, 46], [27.5, 40.8, 42, 47.3]], ["North Sea", [-4, 51, 9, 61]], ["Oslofjord", [10.1, 58.8, 11.3, 60.1]], ["Río de la Plata", [-59.5, -37, -54, -33]]];
const inBox = (c, [w, s, e, n]) => c.lon != null && c.lon >= w && c.lon <= e && c.lat >= s && c.lat <= n;
const country = c => { const name = state.sitePlaces[c.name] || state.places[c.name]; return name && name.includes(", ") ? name.split(", ").pop() : ""; };
const inRegion = (c, name) => { const sea = SEAS.find(x => x[0] === name); return sea ? inBox(c, sea[1]) && !(sea[2] && inBox(c, sea[2])) : country(c) === name; };
export const CORRUPT = "20";                        // per cent of corrupted lines at most, unless something else is asked for; 100: all
// how captures were processed: "field=value" joined by "|"; a capture passes when one of its products has the value
export const processedAt = c => { const fs = Object.values(state.prov.captures[c.name]?.files || {}).filter(Boolean).sort(); const t = fs.at(-1); return t ? `${t.slice(0, 10)} ${t.slice(11, 16)} UTC` : provOf(c, "processed")[0] || ""; };   // when the newest file was made, to the minute
export const provOf = (c, k) => state.prov.captures[c.name]?.values[k] || [], provParts = t => (t || "").split("|").filter(Boolean).map(x => [x.slice(0, x.indexOf("=")), x.slice(x.indexOf("=") + 1)]);
const FILTERS = ["pv", "prov", "pfrom", "pto", "corrupt", "region", "q", "sat", "dataset", "from", "to", "cloud", "level", "method", "georef", "processed", "top", "matchup", "site", "atsite", "set", "bbox", "mine", "stars", "fav", "hidden"];
// the search box: words it knows set a filter (satellite, level, method, network, matchups, cloud, dates); the others are
// looked for in the name, target, place, satellite and sites. A word found in no capture is taken as the nearest one that is
// (a typo: one letter off, two in long words). parseQuery says what it understood, for the chips under the box.
const monthOf = w => { if (w.length < 3) return 0; const k = "january february march april may june july august september october november december".split(" ").findIndex(m => m.startsWith(w) && w.startsWith(m.slice(0, 3))); return k + 1; };   /* jan, janu ... january */
const hay = c => ((c.name + " " + c.target + " " + place(c) + " " + (c.satellite || "") + " " + c.sites.map(x => x.name.replace(/_/g, " ") + " " + x.network).join(" ")).toLowerCase());
let vocab = null, vocabOf = null;
const vocabKey = () => [state.captures, state.places, state.sitePlaces];
function words() {                             // every word of every capture, once (for typos)
  const key = vocabKey(); if (vocabOf && key.every((x, i) => x === vocabOf[i])) return vocab; vocabOf = key; vocab = new Set(); for (const c of state.captures) for (const w of hay(c).split(/[^a-z0-9àáâäãåæçèéêëìíîïñòóôöøùúûüýœ'-]+/)) if (w.length > 2) vocab.add(w); return vocab;
}
function nearest(w) {                          // the closest word captures have, by edit distance; null when none is close
  if (w.length < 4 || /\d/.test(w)) return null; const most = w.length >= 7 ? 2 : 1; let best = null, bd = most + 1;
  const ed = (a, b) => { if (Math.abs(a.length - b.length) > most) return 99; let prev = Array.from({ length: b.length + 1 }, (_, j) => j); for (let i = 1; i <= a.length; i++) { const cur = [i]; let low = i; for (let j = 1; j <= b.length; j++) { cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1)); low = Math.min(low, cur[j]); } if (low > most) return 99; prev = cur; } return prev[b.length]; };
  for (const v of words()) { const d = ed(w, v); if (d < bd || (d === bd && best && v.length === w.length && best.length !== w.length)) { bd = d; best = v; } } return bd <= most ? best : null;
}
const dateSpan = t => { const m = /^(\d{4})(?:-(\d{2}))?(?:-(\d{2}))?$/.exec(t); if (!m || m[1] < "2015" || m[1] > "2040") return null; return [`${m[1]}-${m[2] || "01"}-${m[3] || "01"}`, `${m[1]}-${m[2] || "12"}-${m[3] || "31"}`]; };
let lastQ = null, lastParsed = null;
function parseQuery(q) {
  if (q === lastQ && lastParsed.key.every((x, i) => x === vocabKey()[i])) return lastParsed;
  const raw = (q || "").trim().split(/\s+/).filter(Boolean), out = { tests: [], chips: [] }, add = (label, test, used) => { out.tests.push(test); out.chips.push({ label, used }); };
  const sats = uniq(state.captures, c => [c.satellite]).filter(Boolean), nets = uniq(state.captures, c => c.networks), levels = uniq(state.captures, c => [...c.levels]), methods = uniq(state.captures, c => [...c.methods]);
  const flat = x => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  for (let i = 0; i < raw.length; i++) {
    const t = raw[i], w = t.toLowerCase(), fw = flat(w), used = [i];
    let m;
    const sat = sats.find(x => flat(x) === fw || flat(x).replace("hypso", "h") === fw);
    if (sat) { add(`satellite: ${sat}`, c => c.satellite === sat, used); continue; }
    const lv = levels.find(x => x.toLowerCase() === w); if (lv) { add(`level: ${lv} or more`, c => atLeast(c, lv), used); continue; }
    const me = methods.find(x => flat(x) === fw || flat(METHODS[x] || "") === fw); if (me) { add(`method: ${METHODS[me] || me}`, c => c.methods.has(me), used); continue; }
    const net = nets.find(x => flat(x) === fw || (fw.length >= 5 && flat(x).startsWith(fw))); if (net) { add(`site: ${net}`, c => c.networks.includes(net), used); continue; }
    if (/^match-?ups?$/.test(w)) { add("with matchups", c => !!c.matchups, used); continue; }
    if (w === "processed" || w === "unprocessed") { const on = w === "processed"; add(on ? "processed" : "not processed", c => !!c.processed === on, used); continue; }
    if ((m = /^clouds?([<>]=?)(\d{1,3})%?$/.exec(w))) { const v = +m[2] / 100, lt = m[1][0] === "<"; add(`cloud ${m[1]} ${m[2]}%`, c => c.cloud != null && (lt ? c.cloud <= v : c.cloud >= v), used); continue; }
    if ((m = /^(.+)\.\.(.+)$/.exec(w)) && dateSpan(m[1]) && dateSpan(m[2])) { const a = dateSpan(m[1])[0], b = dateSpan(m[2])[1]; add(`from ${m[1]} to ${m[2]}`, c => day(c.time) >= a && day(c.time) <= b, used); continue; }
    const mo = monthOf(w);
    if (mo) {                                   // a month, with a year before or after it, or in every year
      const yi = [i + 1, i - 1].find(j => j >= 0 && j < raw.length && /^\d{4}$/.test(raw[j]) && dateSpan(raw[j]) && !out.chips.some(x => x.used.includes(j)));
      const mm = String(mo).padStart(2, "0");
      if (yi != null) { const y = raw[yi]; if (yi < i) { const k = out.chips.findIndex(x => x.used.includes(yi)); if (k >= 0) { out.chips.splice(k, 1); out.tests.splice(k, 1); } } else i++; add(`month: ${y}-${mm}`, c => day(c.time).startsWith(`${y}-${mm}`), [i, yi]); }
      else add(`month: ${MONTHS[mo - 1]} (any year)`, c => day(c.time).slice(5, 7) === mm, used);
      continue;
    }
    const span = dateSpan(w); if (span) { const [a, b] = span; add(a.slice(0, w.length) === w && w.length === 10 ? `day: ${w}` : `${w.length === 4 ? "year" : "month"}: ${w}`, c => day(c.time) >= a && day(c.time) <= b, used); continue; }
    const sea = w.length >= 4 && SEAS.find(x => x[0].toLowerCase().split(/[\s-]+/).includes(w)); if (sea) { add(`area: ${sea[0]}`, c => inRegion(c, sea[0]) || hay(c).includes(w), used); continue; }   /* a sea or bay by its box, and what is named after it */
    if (state.captures.some(c => hay(c).includes(w))) { add(`“${t}”`, c => hay(c).includes(w), used); continue; }
    const near = nearest(w); if (near) { add(`“${t}” → ${near}`, c => hay(c).includes(near), used); continue; }
    add(`“${t}” (no capture has it)`, c => hay(c).includes(w), used);
  }
  lastQ = q; lastParsed = { ...out, raw, key: vocabKey() }; return lastParsed;
}
const withoutChip = (q, k) => { const p = parseQuery(q), drop = new Set(p.chips[k].used); return p.raw.filter((_, i) => !drop.has(i)).join(" "); };
function matches(c, f) {
  if (f.hidden === "only" ? !hideOf(c.name) : f.hidden !== "show" && hideOf(c.name)) return false;   // hidden as bad quality: left out unless asked for
  if (f.q && !parseQuery(f.q).tests.every(t => t(c))) return false;
  if (f.sat && c.satellite !== f.sat) return false;
  if (f.dataset && !c.datasets.some(d => d.dataset === f.dataset)) return false;
  if (f.from && day(c.time) < f.from) return false;
  if (f.to && day(c.time) > f.to) return false;
  if (f.cloud && !(c.cloud != null && c.cloud * 100 <= +f.cloud)) return false;
  if (f.corrupt && c.corrupted != null && c.corrupted * 100 > +f.corrupt) return false;   // not known before processing
  if (f.pv && STATS && !pvParts(f.pv).every(p => pvMatch(c, p))) return false;   /* before the statistics are there: as if not asked */
  if (f.prov && !provParts(f.prov).every(([k, v]) => v === "!" ? !provOf(c, k).length : provOf(c, k).includes(v))) return false;
  if (f.pfrom && !(provOf(c, "processed")[0] >= f.pfrom)) return false;
  if (f.pto && !(provOf(c, "processed")[0] <= f.pto)) return false;
  if (f.region && !f.region.split("|").some(r => inRegion(c, r))) return false;
  if (f.level && !atLeast(c, f.level)) return false;
  if (f.top && (f.top === "below" ? LEVELS.indexOf(levelOf(c)) >= LEVELS.indexOf("L1C") : levelOf(c) !== f.top)) return false;   // the highest level here; below: only raw data, to process again
  if (f.method && !c.methods.has(f.method)) return false;
  if (f.georef === "redo") { if (!(c.georeferencing === "direct" && serverFx(c).ig === 1)) return false; }
  else if (f.georef === "both") { if (!c.versions) return false; }
  else if (f.georef && c.georeferencing !== f.georef && !c.versions?.[f.georef]) return false;
  if (f.processed && !c.processed) return false;
  if (f.stars && !((rateOf(c.name)?.[0] ?? 0) >= +f.stars)) return false;
  if (f.fav && !rates.favs.has(c.name)) return false;
  if (f.matchup && !(f.dataset ? c.datasets.some(d => d.dataset === f.dataset && d.matchups) : c.matchups)) return false;
  if (f.site && !c.networks.includes(f.site)) return false;
  if (f.set) { const x = setOf(f.set); if (!x || !x.names.has(c.name)) return false; }
  if (f.atsite && !c.sites.some(s => s.name === f.atsite)) return false;
  if (f.mine) { const p = mineOf(f.mine); if (!p || !covers(state.footprints.get(c.name), p.geometry)) return false; }
  if (f.bbox) {
    const [w, s, e, n] = f.bbox.split(",").map(Number);
    if (c.lon == null || c.lat < s || c.lat > n || !(w <= e ? c.lon >= w && c.lon <= e : c.lon >= w || c.lon <= e)) return false;
  }
  return true;
}
export const degrees = (v, pos, neg) => `${Math.abs(v).toFixed(3)}° ${v < 0 ? neg : pos}`;
export const latlon = c => c.lat == null || c.lon == null ? "" : `${degrees(c.lat, "N", "S")}, ${degrees(c.lon, "E", "W")}`;   // centre of the capture
export const uniq = (list, get) => [...new Set(list.flatMap(get))].filter(Boolean).sort();
const options = (values, now, names = {}) => `<option value="">Any</option>` + values.map(v => `<option value="${esc(v)}" ${v === now ? "selected" : ""}>${esc(names[v] || v)}</option>`).join("");

const isShow = v => v === "show" || v === "sat";   // the gallery and the satellite view share the stage (and the look of the page)
export async function explorer(f, fixed, start = "map") {
  const linkAt = String(f.at || ""), position = /^-?[\d.]+,-?[\d.]+,[\d.]+/.test(linkAt);   // at: a link's map position (lat,lon,zoom[,bearing,pitch]), or a capture ("Show in Explore")
  let startAt = position ? linkAt.split(",").map(Number) : [], startOpen = f.open; const find = position ? undefined : f.at || undefined; delete f.at; delete f.open;
  { const at = location.hash; await loadMine(); if (location.hash !== at) return; }
  const showing = f.show; delete f.show; if (f.corrupt == null) f.corrupt = CORRUPT; if (!MODES.some(m => m[0] === start)) start = "map"; const sort = { key: f.sort, dir: f.dir };
  /* TODO 154: where Explore was left (the map's position and the open capture), per dataset view, kept in this browser; used
     when the address asks for nothing else (no position, capture, place or filter): a link still wins */
  const viewKey = fixed ? "dataset:" + fixed : "all", plainAddress = !FILTERS.some(k => f[k] && !(fixed && k === "dataset") && !(k === "corrupt" && f[k] === CORRUPT));
  { const kept = (read("exploreView", {}) || {})[viewKey]; if (kept && !position && !find && !startOpen && !showing && plainAddress) { startAt = String(kept.at || "").split(",").map(Number); startOpen = kept.open || undefined; } }
  if (fixed) f.dataset = fixed;
  const D = fixed && state.datasets.find(d => d.name === fixed);
  const all = state.captures, years = all.map(c => c.ms).filter(Number.isFinite), lo = Math.min(...years), hi = Math.max(...years);
  page.innerHTML = `<div class="explorer">
    <aside class="filters" aria-label="Filters and view"><div class="modes" role="tablist" aria-label="Left side bar">${tabButton("left-set", "dataset", "Dataset")}${tabButton("left-filters", "filters", "Captures")}${tabButton("left-view", "view", "Look")}${tabButton("left-mosaic", "tools", "Tools")}${tabButton("left-places", "sites", "Places")}<button type="button" class="x" data-hide="filters" title="Collapse" aria-label="Collapse this side bar">«</button></div>
    <div class="sidepane setbox" id="setbox" role="tabpanel" hidden><div id="setbody"></div></div><form class="filterform" id="filterform" aria-label="Filters"><div class="row"><b>${D ? esc(D.title) : "All captures"}</b><span class="row"><button type="button" id="fitall" title="Show all captures that were found on the map">Fit</button><button type="button" id="clear">Clear</button><button type="button" class="foldall"></button></span></div>
      ${D ? `<p class="mute">${esc(D.description)} Processing profile: ${esc(D.profile || "none")}. <a href="#/captures">All captures</a></p>` : ""}
      <details class="regions fsec" data-fold="flt-find" data-active="${f.q || f.dataset || f.sat ? 1 : ""}"><summary>Search, dataset and satellite</summary>
      <label for="q">Search</label><input id="q" name="q" value="${esc(f.q)}" placeholder="venice l2a polymer march 2025" title="Places, targets, names and sites; and words that filter: hypso-2, l1c, l2a, polymer, acolite, oc-smart, aeronet, matchups, processed, cloud<20, 2025, 2025-03, march 2025, 2025-03..2025-06"><div id="qchips" class="qchips" aria-live="polite"></div>
      ${D ? "" : `<label for="dataset">Dataset</label><select id="dataset" name="dataset">${options(state.datasets.map(d => d.name), f.dataset, Object.fromEntries(state.datasets.map(d => [d.name, d.title])))}</select>`}
      <label for="sat">Satellite</label><select id="sat" name="sat">${options(uniq(all, c => [c.satellite]), f.sat)}</select>
      </details>
      <details class="regions fsec" data-fold="flt-dates" data-active="${f.from || f.to ? 1 : ""}"><summary>Dates</summary>
      <label for="dfrom">From</label><input id="dfrom" type="date" name="from" value="${esc(f.from)}"><label for="dto">To</label><input id="dto" type="date" name="to" value="${esc(f.to)}">
      </details>
      <details class="regions fsec" data-fold="flt-quality" data-active="${f.cloud || f.hidden || (f.corrupt && f.corrupt !== CORRUPT) ? 1 : ""}"><summary>Quality</summary>
      <label for="cloud">Cloud at most (%)</label><input id="cloud" name="cloud" type="number" min="0" max="100" value="${esc(f.cloud)}">
      <label for="corrupt">Corrupted lines at most (%)</label><input id="corrupt" name="corrupt" type="number" min="0" max="100" value="${esc(f.corrupt)}" placeholder="all"><p class="mute small" id="corruptnote"></p>
      <label for="hidden">Hidden as bad quality</label><select id="hidden" name="hidden" title="Captures an admin hid for everyone, or you for yourself (⊘ in a capture's details)">${[["", "Left out"], ["show", "Shown, marked ⊘"], ["only", "Only these"]].map(([v, t]) => `<option value="${v}" ${(f.hidden || "") === v ? "selected" : ""}>${t}</option>`).join("")}</select><p class="mute small" id="hidnote"></p>
      </details>
      <details class="regions fsec" data-fold="flt-ratings" data-active="${f.stars || f.fav ? 1 : ""}"><summary>${viewOnly ? "Favourites" : "Ratings"}</summary>
      ${viewOnly ? "" : `<label for="stars">Rated by users at least</label><select id="stars" name="stars" title="The average of all users' ratings"><option value="">Any, rated or not</option>${[[1, "Rated (1 ★ or more)"], [2, "2 ★"], [3, "3 ★"], [4, "4 ★"], [4.5, "4.5 ★"]].map(([v, t]) => `<option value="${v}" ${String(f.stars) === String(v) ? "selected" : ""}>${t}</option>`).join("")}</select>`}
      <label class="check"><input type="checkbox" name="fav" value="1" ${f.fav ? "checked" : ""}> My favourites only (♥)</label>
      <p class="mute small">${viewOnly ? "The heart (♥) on a capture keeps it in your Favourites, in this browser." : "Ratings are given on a capture's page or in its details (☆ Rate); the heart keeps it in your Favourites."}</p>
      </details>
      <details class="regions fsec" data-fold="flt-products" data-active="${f.level || f.top || f.method || f.georef || f.processed ? 1 : ""}"><summary>Products</summary>
      <label for="level" title="Captures processed here at least to this level">Level at least</label><select id="level" name="level">${options(LEVELS, f.level, LEVEL_NAMES)}</select>
      <label for="top" title="The highest level processed here. Below L1C: only the raw data (L1A) is here, so the capture is not on the map as a picture and can be processed again (select them, then the basket, Download or process; or Capture processing)">Highest level</label><select id="top" name="top">${options(["below", ...LEVELS], f.top, { below: "Below L1C: to process again", ...LEVEL_NAMES })}</select>
      <label for="method">Atmospheric correction</label><select id="method" name="method">${options(uniq(all, c => [...c.methods]), f.method, METHODS)}</select>
      <label for="georef">Georeferencing</label><select id="georef" name="georef" title="Indirect: matched to a map by the ground processing, accurate. Direct: from the satellite's position and attitude only, can be km off.">${options(["indirect", "direct", "both", "redo"], f.georef, GEOREF_NAMES)}</select><p class="mute small" id="georefnote"></p>
      <label class="check"><input type="checkbox" name="processed" value="1" ${f.processed ? "checked" : ""}> Processed only</label>
      </details>
      ${Object.keys(state.renders.fields).length ? `<details class="regions fsec pvsec" data-fold="flt-values" data-active="${f.pv ? 1 : ""}"><summary>Product values</summary>
      <p class="mute small">Captures by their products' values, from each capture's statistics.</p><div id="pvrows">${pvParts(f.pv).map(pvRow).join("")}</div><button type="button" id="pvadd">Add a condition</button><p class="mute small" id="pvnote"></p>
      <div id="pvmap" class="pvmap"></div></details>` : ""}
      <details class="regions fsec" data-fold="flt-matchups" data-active="${f.site || f.matchup ? 1 : ""}"><summary>Matchups</summary>
      <label for="site">Matchup site</label><select id="site" name="site">${options(uniq(all, c => c.networks), f.site)}</select>
      <label class="check"><input type="checkbox" name="matchup" value="1" ${f.matchup ? "checked" : ""}> With a matchup</label>
      </details>
      <details class="regions fsec" data-fold="flt-area" data-active="${f.bbox || f.mine || f.atsite || f.set ? 1 : ""}"><summary>Area</summary>
      <button type="button" id="box">Use the map view as area</button><label for="minepick">Over a pin or region</label><select id="minepick" title="Captures whose footprint covers the pin, or overlaps the region"></select><p class="mute" id="boxnote"></p>
      </details>
      <details class="regions regpick" ${f.region ? "open" : ""}><summary>Countries and seas</summary><input type="search" class="findin" aria-label="Find a country or sea" placeholder="Find a country or sea"><div class="regchips qchips"></div>${[["Countries", uniq(all, c => [country(c)])], ["Seas and bays", SEAS.map(x => x[0])]].map(([t, l]) => { const has = l.map(r => [r, all.filter(c => inRegion(c, r)).length]).filter(x => x[1]); return has.length ? `<div class="vgroup"><p class="vsubhead">${t}</p>${has.map(([r, n]) => `<label class="check"><input type="checkbox" name="region" value="${esc(r)}" ${(f.region || "").split("|").includes(r) ? "checked" : ""}> ${esc(r)} <span class="mute small">${n}</span></label>`).join("")}</div>` : ""; }).join("")}</details>
      ${Object.keys(state.prov.captures).length ? `<details class="regions provs" ${f.prov || f.pfrom || f.pto ? "open" : ""}><summary>Advanced: processing and calibration</summary>${Object.entries(state.prov.fields).filter(([k]) => k !== "processed").map(([k, t]) => { const now = Object.fromEntries(provParts(f.prov))[k] || "", count = new Map(); let none = 0; for (const c of all) { if (!c.processed) continue; const v = provOf(c, k); if (!v.length) none++; for (const x of v) count.set(x, (count.get(x) || 0) + 1); } return count.size ? `<label for="pv-${k}">${esc(t)}</label><select id="pv-${k}" data-prov="${k}"><option value="">Any</option>${[...count].sort((a, b) => a[0] < b[0] ? 1 : -1).map(([v, n]) => `<option value="${esc(v)}" ${v === now ? "selected" : ""}>${esc(v)} (${n})</option>`).join("")}${none ? `<option value="!" ${now === "!" ? "selected" : ""}>Not stated (${none})</option>` : ""}</select>` : ""; }).join("")}<label>Processed on</label><div class="two"><input type="date" name="pfrom" aria-label="Processed from" value="${esc(f.pfrom)}"><input type="date" name="pto" aria-label="Processed until" value="${esc(f.pto)}"></div></details>` : ""}
      <button type="button" class="primary only-small" id="show">Show captures</button></form>
      <div class="sidepane viewpane" id="viewpane" role="tabpanel" hidden><div class="setfind"><input type="search" placeholder="Find a setting" aria-label="Find a setting (in Captures, Look and Tools)"><div class="setfound" role="list" hidden></div></div>${(b => `<div class="showmenu viewshow"><details class="vsec sec" data-fold="look-captures" open><summary title="How the captures are drawn on the map: their pictures, outlines, shading, dots">Captures</summary><p class="mute small vmosaicnote" hidden>A mosaic is on: the pictures and outlines are its own (Tools, Mosaic); turned off, yours are back.</p><p class="vsubhead vpics" title="The pictures of the captures on the map; the product they show is picked in the top bar; which captures have one: Opened and Other captures below">Pictures</p><label class="vrow" hidden><span>What they show</span><select id="product" aria-label="What the pictures show"></select></label><span hidden>${rgbSelect(["outline", "one", "all"])}</span><label class="vrow"><span>Opacity</span>${RGB_OPACITY}</label><label class="vrow"><span>Captures without this product</span><select id="lacking" aria-label="Captures without a picture of it" title="Captures that have no picture of the chosen product: greyed out, hidden (also from the map and the counts), or with their true colour picture as usual"><option value="dim">Greyed out</option><option value="hide">Hidden</option><option value="show">As usual</option></select></label><p class="mute small" id="lacknote"></p><label class="vrow"><span>Georeferencing shown</span><select id="geoshown" aria-label="Georeferencing shown" title="For captures processed with both georeferencings: which one the pictures, outlines, mosaics and pixel values are of. Captures without it show their own, marked"><option value="">Each capture's main one</option><option value="indirect">Indirect where there is one</option><option value="direct">Direct where there is one</option></select></label><p class="vsubhead" title="The capture whose Details are open (clicked)">Opened</p><label class="check vpics" title="The picture of the opened capture, in the product chosen in the top bar"><input type="checkbox" id="picone"> Picture</label>${b.opened}<p class="vsubhead" title="The ticked captures (Ctrl/⌘-click, the ticks in the lists, a box in Select mode)">Selected</p>${b.selected}<p class="vsubhead" title="The capture under the mouse">Pointed at</p>${b.pointed}<p class="vsubhead" title="All the others on the map">Other captures</p><label class="check vpics" title="Their pictures too: at most 40, those nearest the middle of the map first"><input type="checkbox" id="picall"> Pictures</label><label class="vrow" title="The colour of the outlines and dots of the captures"><span>Coloured by</span><select id="colour"><option value="satellite">Satellite</option><option value="date">Date</option><option value="cloud">Cloud</option><option value="matchups">Matchups</option></select></label>${b.others}${b.shade}<p class="vsubhead" title="How the captures show when the map is zoomed out">Zoomed out</p><label class="check"><input type="checkbox" data-zmark="dots"> Dots ${colourBox("dotColour", "Colour of the dots")}</label><label class="check"><input type="checkbox" data-zmark="counts"> Numbers</label><label class="check"><input type="checkbox" data-zmark="heat"> Heatmap</label><label class="vrow sub heatop"><span>Opacity</span><input type="range" data-heatop min="0.1" max="1" step="0.05" aria-label="Opacity of the heatmap"></label><label class="check" title="The dots, numbers and heatmap hidden while a capture is open"><input type="checkbox" data-show="marksAway"> Hidden while one is open</label></details><details class="vsec sec" data-fold="view-map" open><summary>Map</summary><div class="vgroup"><p class="vsubhead" title="The map under the captures">Map type</p><label class="vrow"><span>Base map</span>${baseControl()}</label><label class="vrow"><span>Shape</span><select id="shapesel" aria-label="Shape of the map"><option value="globe">Globe (3D)</option><option value="flat">Flat map (2D)</option><option value="npolar">North polar</option><option value="spolar">South polar</option></select></label><button type="button" id="globe" hidden></button></div><div class="vgroup"><p class="vsubhead" title="Lines, names and the night drawn over the map">Overlays</p>${b.lines}</div><div class="vgroup forglobe"><p class="vsubhead" title="Only on the globe: the sky behind it and the air at its edge">Globe</p>${b.globe}</div><div class="vgroup"><p class="vsubhead" title="The height of the ground: hillshade and 3D terrain">Terrain</p>${b.terrain}</div><div class="vgroup"><p class="vsubhead" title="The buttons and readouts on the map">Controls</p>${b.tools}</div></details><details class="vsec sec" data-fold="look-interaction" open><summary>Interaction</summary><label class="vrow" title="What opens on the map where several captures overlap; the side bar always lists them all"><span>Where captures overlap</span><select id="ring"><option value="explode">Explode view</option><option value="gallery">Gallery strip</option><option value="list">Only the side bar</option><option value="hover">RGB under the mouse</option></select></label><label class="check sub"><input type="checkbox" data-show="openOnly"> Then only their outlines</label><label class="check" title="The right side bar (captures and details) opens when a capture is selected and closes when it is deselected; its button still opens it by hand"><input type="checkbox" data-show="sideAuto"> Captures side bar only while one is open</label><label class="check"><input type="checkbox" id="autofit"> Fit the map when filters change</label></details><div class="panefoot">${b.reset}</div></div>`)(showBits())}</div><div class="sidepane viewpane mosaicpane toolspane" id="mosaicpane" role="tabpanel" hidden><div class="setfind"><input type="search" placeholder="Find a setting" aria-label="Find a setting (in Captures, Look and Tools)"><div class="setfound" role="list" hidden></div></div><details class="vsec sec" data-fold="view-timeline" open><summary>Timeline</summary><label class="vrow"><span>Play</span><select id="tmode" aria-label="What playing moves" title="Captures: one by one in time, from the cursor (a click in the timeline) or from the start. Period: the chosen period moves through time (choose one by dragging in the timeline)"><option value="captures">Captures</option><option value="period">Period</option></select></label><label class="vrow"><span>Speed</span><select id="tspeed" aria-label="Speed of playing"><option value="0.5">½×</option><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option><option value="10">10×</option></select></label><label class="check" title="Playing and ◀ ▶ step only through the captures in view on the map (the map stays where it is; move it and the next steps follow); off: through all those listed, the map flying to each"><input type="checkbox" id="tinview"> Only captures in view</label><label class="check" title="When the end is reached, start again from the beginning"><input type="checkbox" id="tloop"> Loop</label></details><details class="vsec sec" data-fold="mosaic-make" open><summary>Mosaic</summary><label class="check" title="The selected captures' pictures of the product, stacked in the order of the Stack; Pictures of waits while it is on"><input type="checkbox" class="mosaicon"> Mosaic of the selected captures</label><p class="mute small" title="Tick them in the list, Ctrl/⌘-click on the map or in explode view, or drag a box in Select mode. New ones go on top. Clicking a capture only opens it. The product is the one in the top bar">Select captures to put them in; order them in the Stack.</p><div class="mosaicrow" hidden><div class="vgroup"><p class="vsubhead" title="While the mosaic is on, these have their own values (off at first); the same switches as in Look, Captures on the map">Outlines</p><label class="check"><input type="checkbox" data-mpline="tickLine"> Selected captures</label><label class="check"><input type="checkbox" data-mpline="outlines"> Other captures</label></div><div class="vgroup"><p class="vsubhead" title="Which picture is seen where pictures overlap">Where pictures overlap</p><label class="vrow"><span>On top</span><select data-mosaic="top" aria-label="On top in the mosaic">${Object.entries(MOSAIC_TOPS).map(([k, w]) => `<option value="${k}">${w}</option>`).join("")}</select></label></div><div class="vgroup"><p class="vsubhead" title="Pixels left out of each picture, so the pictures under it show there (captures without masks go under the others)">Leave out</p>${MOSAIC_HIDE.map(([k, w]) => `<label class="check"><input type="checkbox" data-mosaichide="${k}"> ${w[0].toUpperCase() + w.slice(1)}</label>`).join("")}<label class="vrow sub coastrow" hidden title="Land (map) and water (map) leave out by OpenStreetMap's coast, not by the capture's own land mask. A capture placed a little off gets its coast moved: + grows the land into the sea by so many pixels, − shrinks it. Captures without the map's coast yet are left as they are"><span>Coast margin</span><span class="unitin"><input type="number" data-mosaic="coast" min="-${COAST_MARGIN}" max="${COAST_MARGIN}" step="1" inputmode="numeric" aria-label="Coast margin in pixels"> px</span></label></div><p class="mute small mosaicnote"></p></div></details><details class="vsec sec mosaicrow" data-fold="mosaic-export" open hidden><summary>Mosaic export</summary><div class="vgroup"><p class="vsubhead" title="The size and area of the file (PNG or GeoTIFF)">File</p><label class="vrow" title="Ground metres per pixel; empty: the finest picture's own pixel"><span>Pixel size</span><span class="unitin"><input type="number" data-export="px" min="1" step="any" inputmode="decimal" placeholder="native" aria-label="Pixel size in metres (empty: native)"> m</span></label><label class="vrow" title="What the file covers"><span>Area</span><select data-export="area" aria-label="Area of the export"></select></label><label class="vrow" title="The most pixels in the file (0.1 to ${EXPORT_CAP_MAX} million); over it, the pixels get coarser"><span>At most</span><span class="unitin"><input type="number" data-export="cap" min="0.1" max="${EXPORT_CAP_MAX}" step="any" inputmode="decimal" aria-label="The most megapixels"> MP</span></label></div><div class="vgroup"><p class="vsubhead" title="What a PNG shows besides the pictures; the GeoTIFF has only the values">PNG only</p><label class="check" title="The map as on the screen, with the base map (then the pixel size and area are those of the screen)"><input type="checkbox" data-export="base"> Base map</label><div class="pngparts sub" hidden title="On the PNG besides the pictures, if shown on the map; never the dots, the HYPSO orbit or the night side"><label class="check"><input type="checkbox" data-export="names"> Place names and grid</label><label class="check"><input type="checkbox" data-export="places"> Your places and cal/val sites</label><label class="check"><input type="checkbox" data-export="outlines"> Capture outlines</label></div><label class="check" title="What it shows (product, captures, dates) and the colour scale, in a strip under the picture"><input type="checkbox" data-export="text"> Caption and colour scale</label></div><p class="small explan" aria-live="polite"></p><div class="row mpsave"><button type="button" data-mosaicsave="png">Save PNG</button><button type="button" data-mosaicsave="tiff" title="The mosaic as a GeoTIFF: values (or RGB) and which capture each pixel is from, with the captures listed in it">Save GeoTIFF</button></div><p class="mute small mpprog" hidden></p></details><details class="vsec sec mosaicrow" data-fold="mosaic-stack" open hidden><summary>Mosaic stack</summary><div class="mosaicstack"></div></details><div class="galtools"><div class="radiopane gsetpane vgal" id="gsetpane" hidden><label class="check radioopt" title="Music from radio stations near the captures (Radio Browser), with its own section here. Off unless chosen; your browser then connects to Radio Browser and the stations"><input type="checkbox" id="radioon"> Radio while the gallery plays</label><div class="showmenu">${[["show", "Gallery"], ["camera", "Camera"], ["screen", "Screen"]].map(([k, w]) => `<details class="vsec sec" data-fold="gset-${k}" open><summary>${w}</summary><div class="gsethere" data-tab="${k}"></div></details>`).join("")}</div></div><div class="radiopane" id="radiopane" hidden><div class="showmenu"><details class="vsec sec" data-fold="radio-main" open><summary>Radio</summary><div class="radiohere"></div><p class="mute small">Local radio while the gallery or the satellite view plays: stations of Radio Browser near what is shown.</p></details></div></div></div><details class="vsec sec" data-fold="view-satnow" open><summary>HYPSO now</summary><label class="check"><input type="checkbox" data-satnowon> Where the satellites are now</label><div class="vgroup"><p class="vsubhead" title="How the satellite is shown">Satellite</p><label class="vrow" title="3D: once the map is tilted, a stalk up to the satellite at its height and its orbit there; 2D: a dot on the ground below it; Ground track: only the line on the ground"><span>Drawn as</span><select data-satnow="look"><option value="3d">3D when tilted</option><option value="2d">2D dot</option><option value="track">Ground track only</option></select></label><div class="vrow"><span>Satellite colour</span><span><input type="color" data-satnowcol="craft" aria-label="Satellite colour"> <button type="button" class="small" data-satnowreset title="Back to the usual colours" aria-label="Back to the usual colours">↺</button></span></div></div><div class="vgroup"><p class="vsubhead" title="The satellite's path over the ground">Track</p><label class="vrow" title="How much of its track, back and ahead"><span>Length</span><select data-satnow="span"><option value="0">None</option><option value="25">25 min each way</option><option value="50">50 min each way</option><option value="96">One orbit each way</option></select></label><label class="check"><input type="checkbox" data-satnowck="ground"> Ground track</label><label class="vrow"><span>Which part</span><select data-satnow="side"><option value="both">Back and ahead</option><option value="next">Ahead only</option><option value="past">Back only</option></select></label><label class="vrow"><span>Colour</span><input type="color" data-satnowcol="colour" aria-label="Colour of the track"></label></div><div class="vgroup"><p class="vsubhead" title="Once the map is tilted (Drawn as: 3D when tilted)">3D, when tilted</p><label class="check"><input type="checkbox" data-satnowck="orbit"> Orbit at its height</label><label class="check"><input type="checkbox" data-satnowck="stalk"> Line down to the ground</label><label class="check"><input type="checkbox" data-satnowck="dot"> Dot on the ground</label><label class="vrow"><span>Satellite as</span><select data-satnow="model"><option value="hypso">HYPSO (the Satellite view's model)</option><option value="point">A point</option><option value="craft">HYPSO, simple (body and panels)</option><option value="box">A box</option><option value="ball">A ball</option></select></label></div><p class="mute small">From CelesTrak's latest orbit elements. <a href="#/hypso/HYPSO-2">Orbit and TLE</a></p></details><details class="vsec sec" data-fold="tools-mapview" open><summary>Map view</summary><button type="button" id="viewreset" title="Forget where the map was left and which capture was open: all the captures found, nothing open, north up">Reset the view</button><p class="mute small">Explore opens where you left it, in this browser: the map's position and the open capture, for each dataset. A link to a place or capture goes there instead.</p></details></div><div class="sidepane placespane" id="placespane" role="tabpanel" hidden><details class="vsec sec" data-fold="places-goto" open><summary>Go to</summary><div class="gotobox">${GOTO_FORM}</div></details><details class="vsec sec" data-fold="places-pins" open><summary>Pins</summary>${PINS}</details><details class="vsec sec" data-fold="places-rois" open><summary>Regions of interest</summary>${ROIS}</details>${state.sites.length ? `<details class="vsec sec" data-fold="places-sites" open><summary>Cal/val sites</summary><div class="sitebox"></div></details>` : ""}<details class="vsec sec" data-fold="places-targets"><summary title="Targets captured lately, from the list of captures on the HYPSO servers">Capture targets</summary><div class="targetbox"></div></details></div></aside>
    <div class="center"><div id="dsbanner" class="dsbanner" role="status" hidden></div><div class="topbar"><button type="button" class="sidebtn" id="hide-filters" aria-label="Filters, view and places" title="Show or hide the left side bar: filters, view and places">${tbl(TB.side, "Side bar")}</button><span class="pair views" role="group" aria-label="View">${MODES.map(m => `<button type="button" data-view="${m[0]}" aria-label="${m[1]}" title="${m[1]}">${tbl(TB[m[0]], m[1])}</button>`).join("")}</span><span class="tools tprod" data-for="map show" hidden><label class="tprodl" title="What the pictures show">${TB.product}<select id="tproduct" aria-label="What the pictures show"></select></label></span><span class="tools tlayers layerctl" data-for="map show" hidden></span><button type="button" class="sidebtn timetoggle" id="timetoggle" aria-pressed="true" aria-label="Timeline" title="Show or hide the timeline">${TB.time}<span class="tl">Timeline</span><i class="tdot" hidden></i></button><button type="button" class="sidebtn selmode" id="selmode" hidden aria-pressed="false" title="Select captures on the map: a click (or tap) adds one or takes it out, a drag adds all in a box, Alt (⌥) and a drag takes them out (Esc ends)"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" stroke-dasharray="0"/><path d="M10 10l7 3-3 1-1 3z"/></svg><span class="tl">Select</span></button><button type="button" id="isolate" hidden aria-pressed="false" aria-label="Only this one: the open capture alone on the map" title="Only the open capture on the map: no other outlines, dots, pictures or explode view (I)"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg><span class="tl"> Only this one</span></button><button type="button" id="deselect" hidden aria-label="Close" title="Close the capture (Esc)">×<span class="tl"> Close</span></button><button type="button" id="onlyticked" hidden aria-pressed="false" title="Only the selected captures: on the map, in the list, the table and the gallery"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12.5l3 3 5-6"/></svg><span class="tl"> Only selected</span></button><button type="button" id="untick" hidden title="Clear the selection: no capture selected"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9l6 6M15 9l-6 6"/></svg><span class="tl"> Clear selection</span><span class="tn"></span></button>
      <span class="tools" data-for="table" hidden><details class="cols"><summary aria-label="Columns" title="Columns">${tbl(TB.cols, "Columns")}</summary><div>${COLUMNS.map(k => `<label class="check"><input type="checkbox" data-col="${k[0]}" ${k[0] === "name" ? "disabled" : ""}> ${esc(k[1])}</label>`).join("")}<p class="mute small">Drag the heads of the columns to change their order.</p><button type="button" class="small" data-colreset>Reset columns</button></div></details><button type="button" class="csvbtn" id="tcsv" aria-label="CSV" title="Download the table as CSV">${tbl(TB.csv, "CSV")}</button><button type="button" class="addbtn" id="tadd"></button>${datasetMenu([], "To dataset")}<span class="mute" id="tcount"></span></span>
      <span class="tools" data-for="show" hidden><span class="pair player"><button type="button" id="gprev" title="Before (←)" aria-label="Before">|◀</button><button type="button" id="grw" title="Rewind: fly backwards" aria-label="Rewind" aria-pressed="false" hidden>◀◀</button><button type="button" id="gplay"></button><button type="button" id="gff" title="Forward" aria-label="Forward" aria-pressed="true" hidden>▶▶</button><button type="button" id="gnext" title="Next (→)" aria-label="Next">▶|</button></span><button type="button" id="glive" aria-pressed="false" title="Fly with HYPSO-2 now: the Satellite view on its real orbit, in real time" aria-label="Fly with HYPSO-2 now">${TB.sat}<i class="livedot" aria-hidden="true"></i><span class="tl"> HYPSO-2 now</span></button><button type="button" id="greset" title="Back to the capture: its view again, and the camera moves on (C)" aria-label="Reset the view" hidden>⟲<span class="tl"> Reset view</span></button><button type="button" id="present" class="iconbtn" title="Present: full screen, playing, the controls only when the mouse moves (Esc ends)" aria-label="Present: full screen and playing">${TB.present}</button><button type="button" class="gsetbtn" id="gsetbtn" title="Settings of the gallery (in the left side bar, Tools)" aria-label="Settings of the gallery">⚙<span class="tl"> Settings</span></button><div class="gsecs" hidden><section class="gsec" data-tab="show" role="tabpanel" aria-label="Show"><label class="vrow"><span>Order</span><select id="gorder" aria-label="Order"></select></label><label class="vrow"><span>Picture</span><select id="gview" aria-label="Picture"></select></label><label class="vrow"><span>At once</span><select id="gmany" aria-label="How many at once" title="How many captures at once, near each other"></select></label><label class="vrow"><span>Time per picture</span><select id="gspeed" aria-label="Time per picture"></select></label><label class="vrow" id="gcustomrow" hidden><span>Seconds</span><input type="number" id="gcustom" min="1" max="3600" step="1" aria-label="Seconds per picture" title="Time per picture, in seconds (1 to 3600)"></label></section><section class="gsec" data-tab="camera" role="tabpanel" aria-label="Camera"><label class="vrow"><span>Movement</span><select id="gmove" aria-label="Speed of the movement" title="Speed of the movement between captures"></select></label><label class="vrow"><span>Zoom</span><select id="gzoom" aria-label="How far out" title="How far out the view is: fit the capture, or farther out to see its surroundings"></select></label><label class="vrow"><span>Angle</span><select id="gangle" aria-label="Angle of view" title="Look at each capture straight down, or from the side (off nadir)"></select></label><label class="vrow"><span>Looking</span><select id="glook" aria-label="Direction of view" title="Which way the view faces; the sun's direction is worked out from the capture's time and place; Orbit turns around the capture while it is shown; Satellite view flies over the captures as a satellite does and lights up the ones under you"></select></label><label class="vrow satrow" hidden><span>Track</span><select id="gstrack" aria-label="Track of the satellite" title="Along each capture's own track, one after another; each capture when it was taken; a custom orbit from elements you set, without end, lighting up the captures it passes over; or HYPSO-2's real orbit now, in real time"></select></label><label class="vrow satrow" hidden><span>Height (km)</span><input type="number" id="gsalt" min="200" max="2000" step="10" aria-label="Height of the orbit in km" title="Height of the satellite: HYPSO flies at about 500 to 540 km; it sets the zoom and the ground speed"></label><label class="vrow satorb" hidden><span>Inclination (°)</span><input type="number" id="gsinc" min="0" max="180" step="0.1" aria-label="Inclination (°)" title="Inclination of the orbit: 97.5° is sun-synchronous at this height (HYPSO); 51.6° the ISS"></label><label class="vrow satorb" hidden><span>Crossing</span><select id="gssun" aria-label="When the orbit crosses" title="Over local noon: a sun-synchronous orbit whose day side passes over every place near noon, the clock starting now (HYPSO images by day); or a fixed node, set below"><option value="noon">Over local noon (sun-synchronous)</option><option value="fixed">At a fixed node</option></select></label><label class="vrow satorb" hidden><span>Ascending node (°E)</span><input type="number" id="gsnode" min="-180" max="180" step="1" aria-label="Ascending node (°E)" title="Longitude where the orbit crosses the equator going north, at the start"></label><label class="vrow satorb" hidden><span>Start (° along the orbit)</span><input type="number" id="gsu" min="0" max="360" step="1" aria-label="Start (° along the orbit)" title="Where on the orbit the flight starts. Over local noon: degrees after its farthest north (on the day side, going south); at a fixed node: degrees after the ascending node (90: farthest north)"></label><label class="vrow satrow" hidden><span>Speed</span><select id="gsatv" aria-label="Speed of the satellite" title="How fast the ground goes by: the real ground speed at this height (about 7 km/s at 540 km), or faster"></select></label><label class="vrow satrow" hidden><span>Pictures at once</span><select id="gsatmost" aria-label="Pictures at once" title="How many pictures are shown at a time, the nearest to the centre first"></select></label><label class="vrow satrow" hidden><span>Overlap</span><select id="gsatgap" aria-label="Overlapping pictures" title="Leave out pictures that overlap a nearer one, or show them on top of each other"></select></label><label class="vrow satrow" hidden><span>Swath line</span><select id="gssweep" aria-label="Swath line" title="A line across the capture shown, under the satellite, sweeping over it as it passes (as the imager scans)"><option value="1">Sweeping across the capture</option><option value="0">None</option></select></label><p class="satrow mute small" hidden>Satellite view is an animation for illustration only: the orbit, the pointing, the scanning and the model are simplified and not an accurate simulation of HYPSO-1 or HYPSO-2.</p><label class="vrow satrow" hidden><span>Satellite size</span><select id="gssize" aria-label="Size of the satellite" title="Not to scale (it would be far below a pixel): the size of the symbol; it gets smaller as you zoom out"><option value="s">Small</option><option value="m">Medium</option><option value="l">Large</option></select></label><label class="vrow satrow" hidden><span>Night side</span><select id="gsnight" aria-label="Night side" title="The side of the planet away from the sun, darker, at the satellite's time"><option value="1">Shown</option><option value="0">Not shown</option></select></label><label class="vrow satrow" hidden><span>Sun</span><select id="gssunsky" aria-label="The sun" title="The sun in space behind the globe, where it is at the satellite's time"><option value="1">Shown</option><option value="0">Not shown</option></select></label><label class="vrow"><span>HYPSO now</span><select id="gsnow" aria-label="HYPSO now" title="A box with where HYPSO-2 is now: position, height, speed, sunlight"><option value="0">Not shown</option><option value="1">Live position and orbit</option></select></label><label class="vrow satrow" hidden><span>Picture in a scan</span><select id="gsreveal" aria-label="The picture during a scan" title="Revealed line by line as the swath sweeps over the capture (a faint ghost of the rest), or the whole picture faded in"><option value="1">Revealed by the scan</option><option value="0">Whole, faded in</option></select></label><label class="vrow satrow" hidden><span>Satellite</span><select id="gscraft" aria-label="Satellite model" title="The satellite drawn above the point below it, turned toward the swath it takes; its imager is at the small end facing down"><option value="auto">The one that took the capture</option><option value="h2">HYPSO-2 (fold-out panels)</option><option value="h1">HYPSO-1</option><option value="0">Hidden</option></select></label><label class="vrow satrow" hidden><span>Fade in (ahead)</span><select id="gsfin" aria-label="Fade in of pictures ahead" title="How pictures ahead appear: sharp (late and quick) to very soft (early and slow)"></select></label><label class="vrow satrow" hidden><span>Fade out (behind)</span><select id="gsfout" aria-label="Fade out of pictures behind" title="How pictures behind go: sharp (late and quick) to very soft (early and slow)"></select></label><label class="vrow satorb" hidden><span>Slow down before</span><select id="gsslow" aria-label="Slow down before a capture" title="With speeding up or fading to black: how far before the next capture it is back at the chosen speed"><option value="10">10 km</option><option value="25">25 km</option><option value="50">50 km</option><option value="100">100 km</option><option value="150">150 km</option><option value="400">400 km</option><option value="800">800 km</option><option value="1500">1500 km</option><option value="3000">3000 km</option></select></label><label class="vrow satorb" hidden><span>Speed up after</span><select id="gsafter" aria-label="Speed up after a capture" title="With speeding up or fading to black: how long it stays at the chosen speed after a scan"><option value="0">At once</option><option value="3">3 s</option><option value="8">8 s</option><option value="15">15 s</option><option value="30">30 s</option></select></label><label class="vrow satorb" hidden><span>Without captures</span><select id="gsskip" aria-label="Over ground without captures" title="Over open ocean and other ground without captures: fly on, speed up to the next ones, or fade to black meanwhile"></select></label><label class="vrow satrow" hidden><span>Off nadir</span><select id="gsatdir" aria-label="Which way the camera leans" title="With an angle off nadir (Angle), lean ahead along the track or to the side"></select></label><details class="gmore"><summary>More camera movement</summary><label class="vrow"><span>Angle movement</span><select id="gtilt" aria-label="Angle movement" title="Keep the angle; let it swing gently up and down around it; or make one slow sweep over the stay at each capture"></select></label><label class="vrow"><span>Swing speed</span><select id="gswing" aria-label="Swing speed" title="How fast the angle swings up and down"></select></label><label class="vrow"><span>Orbit speed</span><select id="gorbit" aria-label="Orbit speed" title="How fast the view turns around the capture"></select></label><label class="vrow"><span>Orbit direction</span><select id="godir" aria-label="Orbit direction"></select></label><label class="vrow"><span>Height between</span><select id="ghop" aria-label="Height between captures" title="How far the view rises on the way from one capture to the next"></select></label></details></section><section class="gsec" data-tab="screen" role="tabpanel" aria-label="On screen"><label class="vrow"><span>Caption</span><select id="gcapset" aria-label="Caption" title="The name, time and tags of the capture at the bottom"></select></label><label class="vrow"><span>Labels</span><select id="glabels" aria-label="Labels" title="With several at once: the labels and their lines to the captures fade in on arrival, or are there all along the flight"></select></label><label class="vrow"><span>Outlines</span><select id="glines" aria-label="Outlines" title="The outlines of the captures in the gallery on the map"></select></label><label class="vrow"><span>Earlier ones</span><select id="gkeep" aria-label="Earlier captures" title="Keep the pictures of earlier captures on the map until they are out of view"></select></label><label class="vrow"><span>Fade</span><select id="gfade" aria-label="Fade" title="Let each picture fade in, and the one before fade out"></select></label></section><section class="gsec" data-tab="radio" role="tabpanel" aria-label="Radio"><label class="vrow"><span>Radio</span><select id="gradioset" aria-label="Radio" title="Radio while the gallery plays, from Radio Browser (radio-browser.info): your browser then connects to Radio Browser and to the station"><option value="off">Off</option><option value="local" title="Near each capture; in satellite view, near the ground below the satellite">Local</option><option value="one">One station</option></select></label><label class="vrow" id="gstationrow" hidden><span>Station</span><input type="search" id="gstationq" placeholder="Search by name" aria-label="Search for a station by name"></label><label class="vrow" id="gstationpick" hidden><span></span><select id="gstation" aria-label="Station"></select></label><label class="vrow" id="grrangerow" hidden><span>Range</span><select id="grrange" aria-label="Range of the local radio" title="How far a station may be from the capture (in satellite view, from the ground below the satellite) to be heard"><option value="50">50 km</option><option value="100">100 km</option><option value="200">200 km</option><option value="300">300 km</option><option value="500">500 km</option><option value="1000">1000 km</option><option value="2000">2000 km</option></select></label><label class="vrow" id="gsrchgrow" hidden><span>Change station</span><select id="gsrchg" aria-label="How often the station changes" title="Satellite view: the station is one near the ground under the satellite (within the range); how long one plays before another near is chosen"><option value="20">Every 20 s</option><option value="60">Every minute</option><option value="180">Every 3 minutes</option><option value="0">Only when out of range</option><option value="custom">Custom</option></select></label><label class="vrow" id="gsrchgcrow" hidden><span>Seconds</span><input type="number" id="gsrchgc" min="5" max="3600" step="1" aria-label="Seconds before the station changes" title="How long a station plays before another near is chosen, in seconds (5 to 3600)"></label><label class="vrow" id="gsrsearow" hidden><span>No station in range</span><select id="gsrsea" aria-label="When no station is in range" title="With no station within the range (the open sea, empty land): fade the radio out; keep the last station until a new one is in range; play the nearest farther away (up to 1500 km); or, in satellite view, a station from the next place along the orbit with one in range (up to 6000 km on), until one is in range here"><option value="fade">Fade out</option><option value="keep">Keep the last station until a new one is in range</option><option value="far">The nearest farther away (up to 1500 km)</option><option value="ahead">The next one ahead along the orbit (in the gallery: the nearest farther away)</option></select></label><label class="vrow" id="gvolrow" hidden><span>Volume</span><input type="range" id="gvol" min="0" max="1" step="0.05" aria-label="Volume of the radio"></label><label class="vrow" id="grfaderow" hidden><span>Fade between</span><select id="grfade" aria-label="Fade between stations" title="When the station changes, the old one fades out while the new one fades in"><option value="0">Off</option><option value="2">2 s</option><option value="3">3 s</option><option value="5">5 s</option><option value="8">8 s</option></select></label><label class="vrow" id="gnowrow" hidden><span>Now playing</span><span class="check" title="What plays, in the bottom right corner: in satellite view, in full screen and in Present (the blue bar above the map shows it otherwise)"><input type="checkbox" id="gnowp"> On screen</span></label><label class="vrow" id="gpinrow" hidden><span>Station</span><span class="check"><input type="checkbox" id="gpin"> On the map</span></label><div class="vrow ghistrow" id="ghistrow" hidden><span>Played <button type="button" class="small" id="ghistclear" title="Clear the history of stations in this browser">Clear</button></span><ol id="ghist" class="ghist" aria-label="Radio stations played, newest first"></ol></div></section></div><span class="mute" id="gcount"></span><span class="gradio" id="gradio" role="region" aria-label="Radio" hidden><span class="rnote" aria-hidden="true">♪</span><a class="rname" target="_blank" rel="noopener noreferrer"></a><button type="button" class="rpause"></button><button type="button" class="roff" title="Radio off" aria-label="Radio off">✕<span class="xl"> Radio off</span></button></span></span>
      <span class="grow"></span><button type="button" id="copylink" class="iconbtn" title="Copy a link to what is shown: the filters or dataset, the map's position and the opened capture" aria-label="Copy a link to this view">${TB.link}</button><button type="button" id="full" class="iconbtn" title="Full screen" aria-label="Full screen">${FS_IN}</button><button type="button" class="sidebtn" id="hide-results" aria-label="Captures" title="Show or hide the captures and details">${tbl(TB.list, "Captures")}</button></div>
    <div class="mapbox"><div class="map"></div><div class="sheet tableview" tabindex="0" aria-label="Captures" hidden><table></table></div><div class="maplegend" hidden></div><div class="slide" hidden><div class="slabels"></div><div class="sgrid" hidden></div><img id="gpic" alt="" hidden><p id="gnone" hidden>No pictures for this search.</p><div class="gcap"><b id="gtitle"></b><span id="gsub"></span><span id="gtags"></span></div><div class="satblack" aria-hidden="true"></div><svg class="satbeam" aria-hidden="true" hidden><polygon points=""/><line/><line/></svg><div class="satwrap" aria-hidden="true" hidden>${CRAFT}</div><div class="gside"><div class="gsat gsatlive" id="gsatlive" hidden></div><div class="gsat" id="gsatinfo" hidden></div><div class="gnow" id="gnow" hidden></div></div><div class="gbar"><i></i></div><div class="fsbar" role="group" aria-label="Gallery"><button type="button" data-fs="gprev" aria-label="Before">|◀</button><button type="button" data-fs="grw" aria-label="Rewind" hidden>◀◀</button><button type="button" data-fs="gplay" aria-label="Play or pause"></button><button type="button" data-fs="gff" aria-label="Forward" hidden>▶▶</button><button type="button" data-fs="gnext" aria-label="Next">▶|</button><button type="button" data-fs="greset" title="Reset the view (C)" aria-label="Reset the view" hidden>⟲</button><span class="fscount"></span><button type="button" data-fs="exit" class="iconbtn" title="Leave full screen (Esc)" aria-label="Leave full screen">${FS_OUT}</button></div></div><div class="grip left" role="separator" aria-orientation="vertical" tabindex="0" aria-label="Width of the filters" title="Drag to resize, double click to reset"></div><div class="grip right" role="separator" aria-orientation="vertical" tabindex="0" aria-label="Width of the captures" title="Drag to resize, double click to reset"></div>
      <div class="time"><span class="pair player"><button type="button" id="tprev" title="Capture before (in time)" aria-label="Capture before">|◀</button><button type="button" id="tback" title="Play backwards, capture by capture" aria-label="Play backwards">◀</button><button type="button" id="play" aria-label="Play" title="Play: from the cursor capture by capture; without a cursor the chosen period moves">▶</button><button type="button" id="tnext" title="Capture after (in time)" aria-label="Capture after">▶|</button><button type="button" id="tstop" title="Stop, and remove the time marker" aria-label="Stop and remove the time marker">■</button></span><button type="button" class="gsetbtn" id="tsetbtn" title="Settings of the timeline: what Play moves, speed, in view, loop (in the left side bar, Tools)" aria-label="Settings of the timeline">⚙<span class="tl"> Settings</span></button><div id="timeline"></div><span class="pair tzoom"><button type="button" id="tout" title="Zoom out (also with the wheel over the timeline)" aria-label="Zoom out of the timeline">−</button><button type="button" id="tin" title="Zoom in (also with the wheel over the timeline, or two fingers)" aria-label="Zoom into the timeline">+</button><button type="button" id="tfit" title="Zoom to the chosen period" aria-label="Zoom to the chosen period">⇤⇥</button></span><button type="button" id="alltime" title="All dates, and no zoom">All</button></div></div></div>
    <section class="results peek" aria-label="Results"><button type="button" class="grabber" aria-label="Show more or less of the captures and details" title="More or less (on a phone)"><i></i></button><div class="modes" role="tablist" aria-label="Side bar"><button type="button" class="x" data-hide="results" title="Collapse" aria-label="Collapse this side bar">»</button>${tabButton("mode-many", "many", "Captures")}${tabButton("mode-sel", "sel", "Selected")}${tabButton("mode-one", "one", "Details")}</div>
      <div id="many"><div id="spot" hidden><div class="row nowrap"><b id="spotname"></b><span class="pair tzoom"><button type="button" id="stout" title="Zoom out" aria-label="Zoom out of the timeline">−</button><button type="button" id="stin" title="Zoom in" aria-label="Zoom into the timeline">+</button><button type="button" id="stfit" title="Zoom to the chosen period" aria-label="Zoom to the chosen period">⇤⇥</button></span><button type="button" class="x" id="spotclose" aria-label="Back to all captures" title="Back to all captures (Esc)">×</button></div><div id="spotline"></div></div><div class="scope" id="scope" aria-live="polite"></div><div class="row"><b id="count" hidden></b><span class="row manytools"><span class="pair" role="group" aria-label="Show as"><button type="button" data-as="tiles" title="Tiles" aria-label="Tiles">▦</button><button type="button" data-as="lines" title="List" aria-label="List">☰</button></span>${zoomButton()}<details class="cols moremenu"><summary title="More" aria-label="More">⋯</summary><div><button type="button" id="badges" title="Labels of sites and matchups on the captures">Labels on the tiles</button><button type="button" id="csv" title="What was found, as a CSV file">CSV of these captures</button></div></details><button type="button" id="add"></button>${datasetMenu([], "To dataset")}</span></div><div class="row nowrap tickbar" id="tickbar" hidden><b id="tickn" title="On the map: Select (or Ctrl/⌘ or Shift and a click) adds one, a drag all in a box"></b><button type="button" id="tickview" class="small linkish" title="The selected captures, as a list">See them</button><span class="grow"></span><button type="button" id="tickall" class="small" title="Select all the captures listed here">Select all</button><button type="button" id="ticknone" class="small" title="Clear the selection">Clear</button></div><div class="thumbs" id="list"></div></div>
      <div id="sel" hidden><div class="row selhead"><b id="selcount"></b><span class="row seltools manytools"><button type="button" id="seladd"></button>${datasetMenu([], "To dataset")}<button type="button" id="selonly" aria-pressed="false" title="Only the selected captures on the map, in Captures, the table and the gallery">Only these</button><details class="cols moremenu"><summary title="More" aria-label="More">⋯</summary><div><button type="button" data-selsort="new">Sort: newest first</button><button type="button" data-selsort="old">Sort: oldest first</button><button type="button" data-selsort="rev">Reverse the order</button><button type="button" id="selcsv">CSV of the selected</button><button type="button" id="selclear">Clear the selection</button></div></details></span></div><ol class="sellist" id="sellist" aria-label="The selected captures"></ol><p class="mute small" id="selnone">Nothing selected yet. Tick captures under Captures or in the table, or use Select on the map (Ctrl/⌘ or Shift and a click, a drag for a box). The selection stays while you search and filter.</p></div>
      <div id="one" hidden><div class="row step"><button type="button" id="before" aria-label="Previous capture">‹ Newer</button><span class="mute small" id="place"></span><button type="button" id="after" aria-label="Next capture">Older ›</button></div><div id="detail"></div><p class="mute" id="nothing">No capture open. Click one on the map, under Captures or under Selected.</p></div></section></div>`;
  if (start === "table") $(".map").style.display = "none";          /* opened on the table: the map is not drawn until it is wanted */
  const map = makeMap($(".map")); mapAway(map, start === "table"); await ready(map); layerGate(map); satNow(map); const dense = denseView(map);   /* dense areas: fading, at every stop */
  if (!document.body.contains(map.getContainer())) return;
  let chosen = null, shown = [], found = [], timer = null;
  const span = { from: null, to: null };       // null: open
  const line = timeline($("#timeline"), { onChange: (from, to) => { span.from = from; span.to = to; show(); playModeUi(); }, onPoint: r => pointed(r, shown), onPick: r => picked(r, shown), onCursor: t => setCursor(t) });
  // the captures of the bar under the mouse: their outlines, the RGB when it is one, and their tiles
  function pointed(range, list) {
    if (playDir) return; if (!range && atCapture && line.cursor() != null) return toCapture(atCapture);   // playing goes on; the cursor's capture stays in front
    const hit = range ? list.filter(c => c.ms >= range[0] && c.ms < range[1]) : []; overlay.set({ peeks: hit, peek: hit.length === 1 ? hit[0] : null });
    const names = new Set(hit.map(c => c.name)); burst.enlarge(names); document.querySelectorAll(".tableview tr[data-row]").forEach(t => t.classList.toggle("hi", names.has(t.dataset.row))); document.querySelectorAll("#list .thumb").forEach(b => b.classList.toggle("hi", names.has(b.dataset.n))); if (hit.length) document.querySelector("#list .thumb.hi")?.scrollIntoView({ block: "nearest" });
  }
  function picked(range, list) {               // the captures of the bar that was clicked are listed in the side bar; none is chosen yet
    const hit = list.filter(c => c.ms >= range[0] && c.ms < range[1]).sort((a, b) => b.ms - a.ms); if (!hit.length) return;
    const names = new Set(hit.map(c => c.name)), c = hit.find(x => x.lon != null), a = day(hit[hit.length - 1].time), b = day(hit[0].time);
    openSpot(c ? [c.lon, c.lat] : null, () => shown.filter(x => names.has(x.name)), n => `${n} capture${n === 1 ? "" : "s"}, ${a === b ? a : `${a} to ${b}`}`, true);
  }
  const overlay = rgbOverlay(map, fixed, rgbStart()); wireRgb(overlay, ["mosaic"]);
  { const one = $("#picone"), every = $("#picall"), sel = $("#rgb"), base = overlay.showRgb;   // Look, Captures: Picture (Opened) and Pictures (Other captures) set the mode of the pictures
    const sync = () => { const m = overlay.mode, mo = m === "mosaic"; every.checked = m === "all" || mo; one.checked = m !== "outline"; every.disabled = mo; one.disabled = mo || every.checked;
      every.closest("label").title = mo ? "A mosaic is on (Tools, Mosaic): all in view, stacked" : "Their pictures too: at most 40, those nearest the middle of the map first"; one.closest("label").title = mo ? "A mosaic is on (Tools, Mosaic)" : every.checked ? "Shown with the others (Pictures, under Other captures)" : "The picture of the opened capture, in the product chosen in the top bar"; };
    overlay.showRgb = () => { base(); sync(); }; sel.addEventListener("change", sync);
    const set = () => { sel.value = every.checked ? "all" : one.checked ? "one" : "outline"; sel.dispatchEvent(new Event("change")); };
    one.onchange = set; every.onchange = set; sync(); }
  state.mosaicOn = overlay.mode === "mosaic";   // the outline switches follow it (maps.js); the old way kept the usual value here while a mosaic was on
  { const was = read("mosaicOutlinesBefore", null); if (was !== null) { try { if (state.mosaicOn) localStorage.setItem("hypso.outlinesHidden", JSON.stringify(was)); localStorage.removeItem("hypso.mosaicOutlinesBefore"); } catch { /* */ } } }
  syncOutlineBoxes();
  // the mosaic: View, Mosaic (all its settings) and a panel on the map (the Mosaic button, top right) with what is used while
  // making one: on/off, which captures, at most, outlines, saving; clicking a capture only selects it, never changes the mosaic. The controls are the same settings, kept in step.
  const mosaicUi = () => { const on = overlay.mode === "mosaic", m = overlay.mosaic; document.querySelectorAll(".mosaicrow").forEach(x => { x.hidden = !on; });
    const text = !on || !m ? "" : !m.selected ? "" : m.total === 0 ? "None of the selected has a picture of this product." : `${m.shown} of ${m.selected} selected drawn${m.shown < m.total ? " (the others are out of view, or hidden in the Stack)" : ""}.${m.unmasked ? ` ${m.unmasked} without masks, under the others.` : ""}`;
    document.querySelectorAll(".mosaicnote").forEach(n => { n.textContent = text; }); };
  const mosaicForm = () => { const s = mosaicSet(); document.querySelectorAll("[data-mosaic]").forEach(x => { x.value = String(s[x.dataset.mosaic]); });
    document.querySelectorAll(".coastrow").forEach(r => { r.hidden = !s.hide.some(n => n === "mapland" || n === "mapwater"); });
    document.querySelectorAll("[data-mosaichide]").forEach(x => { x.checked = s.hide.includes(x.dataset.mosaichide); }); syncOutlineBoxes(); };
  const mosaicSave = x => { const s = { ...read("mosaic", {}), ...(({ top, hide, coast }) => ({ top, hide, coast }))(mosaicSet()) };
    if (x.dataset.mosaic) s[x.dataset.mosaic] = x.dataset.mosaic === "coast" ? Math.max(-COAST_MARGIN, Math.min(COAST_MARGIN, Math.round(+x.value) || 0)) : x.value;
    if (x.dataset.mosaichide) s.hide = x.checked ? [...new Set([...s.hide, x.dataset.mosaichide])] : s.hide.filter(n => n !== x.dataset.mosaichide);
    try { localStorage.setItem("hypso.mosaic", JSON.stringify(s)); } catch { /* */ } mosaicForm(); overlay.reset(); pixels(productNow()); overlay.draw(); };
  // the Stack (Mosaic tab): the selected captures, the one on top first (select to put one in, new ones on top); drag to
  // reorder, ⤒ to the top, × out of the selection (and the mosaic); the tick shows or hides it without losing its place.
  // Rows as the side bar's list (☰), made as the list is scrolled
  const STACK_STEP = 40; let stackUpto = STACK_STEP, stackObs = null, stackKey = null, stackChosen, stackHover = null;
  const frontList = () => {
    const m = overlay.mosaic, box = $(".mosaicstack"); if (!box) return; const stack = m?.stack || [], out = new Set(mosaicOut());
    const keep = names => { setMosaicFront(names.slice().reverse()); overlay.draw(); };     // the whole order, top first
    const row = name => {
        const c = state.byName.get(name), left = out.has(name), nopic = !!m.nopic?.has(name), away = !left && !nopic && !!c && !overlay.inView(c), over = !left && !nopic && !away && !m.drawn.has(name);
        const off = left || nopic || away || over, tip = left ? "Hidden: tick to show it again" : nopic ? "No picture of this product" : away ? "Not in view: drawn when the map shows it" : over ? `Not drawn: ${MOSAIC_MAX} at once at most` : "Shown: untick to hide it (it keeps its place)";
        return `<div class="thumb ${left || nopic ? "" : "ticked"} ${off ? "lacks" : ""} ${chosen?.name === name ? "on" : ""}" data-n="${esc(name)}" draggable="true" role="listitem" tabindex="0" title="${esc(name)}"><div class="pic">${c ? thumb(c) : ""}<span class="tick" data-in role="checkbox" aria-checked="${!left && !nopic}" tabindex="-1" title="${tip}" aria-label="${esc(name)} shown in the mosaic"></span></div><span><span class="t">${esc(c ? place(c) || name : name)}</span><span class="w">${esc(c ? stamp(c) : "")}${off && !left ? ` · ${nopic ? "no picture" : away ? "not in view" : "not drawn"}` : ""}</span></span><span class="rowbtns"><span class="rowbtn mgrip" title="Drag to move it up or down" aria-hidden="true"><svg viewBox="0 0 16 16" width="14" height="14" fill="currentColor" aria-hidden="true"><circle cx="5.5" cy="3.5" r="1.4"/><circle cx="10.5" cy="3.5" r="1.4"/><circle cx="5.5" cy="8" r="1.4"/><circle cx="10.5" cy="8" r="1.4"/><circle cx="5.5" cy="12.5" r="1.4"/><circle cx="10.5" cy="12.5" r="1.4"/></svg></span><span class="rowbtn" data-top role="button" tabindex="-1" title="To the top" aria-label="Move ${esc(name)} to the top"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 2.5h10M8 14V6M4.5 9.5 8 6l3.5 3.5"/></svg></span><span class="rowbtn" data-out role="button" tabindex="-1" title="Out of the mosaic (unselected)" aria-label="Take ${esc(name)} out of the mosaic"><svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8"/></svg></span></span></div>`; };
    const key = [overlay.mode, stack.join(), [...(m?.drawn || [])].join(), [...out].join(), chosen?.name].join("|");
    if (key === stackKey && box.firstChild) return; stackKey = key;
    const at = chosen ? stack.indexOf(chosen.name) : -1; if (at >= stackUpto) stackUpto = (Math.floor(at / STACK_STEP) + 1) * STACK_STEP;   // the opened one's row is made
    stackObs?.disconnect(); stackObs = null; if (stackHover) { hover(stackHover, false); stackHover = null; }   // its rows are made again
    box.innerHTML = overlay.mode !== "mosaic" ? `<p class="mute small">Turn the mosaic on to see its captures here.</p>`
      : !stack.length ? `<p class="mute small" title="Tick them in the side bar's list, Ctrl/⌘-click them on the map or in explode view, or drag a box in Select mode">Nothing selected yet: select captures to put them in.</p>`
      : `<div class="mfhead"><span class="mute small">${stack.length} selected, the top one first; new ones go on top, drag to reorder</span><button type="button" class="small" data-sortrule title="Order them by On top (best, clearest, ...)">Sort by On top</button></div><div class="thumbs lines mstack" role="list">${stack.slice(0, stackUpto).map(row).join("")}</div><div class="stackmore" aria-hidden="true"></div>`;
    const list = $(".mstack", box), more = $(".stackmore", box);
    if (list && more && stack.length > stackUpto) {
      stackObs = new IntersectionObserver(es => { if (!es.some(e => e.isIntersecting)) return; const from = stackUpto; stackUpto += STACK_STEP;
        list.insertAdjacentHTML("beforeend", stack.slice(from, stackUpto).map(row).join("")); if (stackUpto >= stack.length) { stackObs.disconnect(); more.remove(); } }, { rootMargin: "300px" });
      stackObs.observe(more);
    }
    if (!list) return;
    const nameOf = e => e.target.closest(".thumb")?.dataset.n;
    list.onclick = e => { const li = e.target.closest(".thumb"), name = li?.dataset.n; if (!name) return; e.preventDefault();
      if (e.target.closest("[data-in]")) { setMosaicOut(out.has(name) ? mosaicOut().filter(n => n !== name) : [...mosaicOut(), name]); overlay.draw(); return; }   // show or hide: its place stays
      if (e.target.closest("[data-out]")) { ticked.delete(name); ticks(); if (view === "table") table.draw(); return; }
      if (e.target.closest("[data-top]")) { keep([name, ...stack.filter(n => n !== name)]); return; }
      const c = state.byName.get(name); if (c) choose(c, true); };   // a click opens it (Details), as everywhere: the mosaic stays as it is
    list.onmouseover = e => { const n = nameOf(e) || null; if (n === stackHover) return; if (stackHover) hover(stackHover, false); stackHover = n; if (n) hover(n, true); };   // pointing at a row lights the capture on the map, as in the side bar's list
    list.onmouseleave = () => { if (stackHover) hover(stackHover, false); stackHover = null; };
    const clear = () => list.querySelectorAll(".dropbefore, .dropafter").forEach(x => x.classList.remove("dropbefore", "dropafter"));
    list.ondragstart = e => { const name = nameOf(e); if (!name) return; e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", name); e.target.closest(".thumb").classList.add("dragging"); };
    list.ondragend = e => { e.target.closest(".thumb")?.classList.remove("dragging"); clear(); };
    list.ondragover = e => { const li = e.target.closest(".thumb"); if (!li) return; e.preventDefault(); const r = li.getBoundingClientRect(), after = e.clientY > r.top + r.height / 2; clear(); li.classList.add(after ? "dropafter" : "dropbefore"); };
    list.ondrop = e => { const li = e.target.closest(".thumb"), name = li?.dataset.n; if (!name) return; e.preventDefault(); const from = e.dataTransfer.getData("text/plain"), after = li.classList.contains("dropafter"); clear(); if (!from || from === name || !stack.includes(from)) return;
      const rest = stack.filter(x => x !== from); rest.splice(rest.indexOf(name) + (after ? 1 : 0), 0, from); keep(rest); };
    const sr = $("[data-sortrule]", box); if (sr) sr.onclick = () => { sortStack(stack); overlay.draw(); };
    if (chosen?.name !== stackChosen) { stackChosen = chosen?.name; if (at >= 0) list.querySelector(`.thumb[data-n="${CSS.escape(chosen.name)}"]`)?.scrollIntoView({ block: "nearest" }); }   // newly opened: shown in the Stack
  };
  overlay.ticked = () => { try { return ticked; } catch { return null; } };   // (declared below: a mosaic drawn at the start finds none yet, and keeps the Stack as it is)
  const mosaicMode = () => { const on = overlay.mode === "mosaic"; document.querySelectorAll(".mosaicon").forEach(b => { b.checked = on; }); mosaicUi(); if (!$("#mosaicpane")?.hidden) frontList(); };
  overlay.onDraw = () => { mosaicUi(); overlay.onExport?.(); if (!$("#mosaicpane")?.hidden) frontList(); }; $("#rgb").addEventListener("change", () => { overlay.reset(); overlay.draw(); mosaicMode(); }); mosaicForm(); mosaicMode();
  document.querySelectorAll(".mosaicon").forEach(b => { b.onchange = e => { const on = e.target.checked; if (on && overlay.mode !== "mosaic") overlay.before = overlay.mode;   // off: back to what Pictures of was
    state.mosaicOn = on;   // the outline switches: the mosaic's own values while it is on (maps.js)
    overlay.reset(); overlay.set({ mode: on ? "mosaic" : overlay.before || "outline" }); overlay.saveRgb(); overlay.showRgb(); mosaicMode(); outlines(); tickLook(); syncOutlineBoxes(); e.target.blur(); }; });
  $("#left-mosaic").addEventListener("click", () => { frontList(); exportForm(); });
  document.querySelectorAll("[data-mosaic], [data-mosaichide]").forEach(x => { x.onchange = () => { mosaicSave(x); x.blur(); }; });
  document.querySelectorAll("[data-mpline]").forEach(x => { x.onchange = () => { if (x.dataset.mpline === "outlines") { setOutlinesHidden(!x.checked); outlines(); } else setTickLine(x.checked); tickLook(); syncOutlineBoxes(); x.blur(); }; });
  document.querySelectorAll("[data-mosaicsave]").forEach(b => { b.onclick = async () => {
    const prog = b.closest(".mosaicrow")?.querySelector(".mpprog"), say = t => { if (prog) { prog.hidden = !t; prog.textContent = t; } };
    document.querySelectorAll("[data-mosaicsave]").forEach(x => { x.disabled = true; });
    try {
      const step = (i, n) => say(`Reading the pictures: ${i} of ${n}…`), r = await (b.dataset.mosaicsave === "png" ? saveMosaicPng : saveMosaicTiff)(map, overlay, productNow(), fixed, exportArea(), step);
      say(r ? `Saved: ${r.captures} capture${r.captures === 1 ? "" : "s"}, ${r.width} × ${r.height} pixels of ${metresText(r.metres)}.` : "");
    } catch (x) { say(""); alert(`It could not be saved: ${x.message}`); } finally { document.querySelectorAll("[data-mosaicsave]").forEach(x => { x.disabled = false; }); }
  }; });
  // Export (Mosaic tab): pixel size, area, size cap, base map; what a save would make, said before saving
  const metresText = m => m >= 1000 ? `${+(m / 1000).toPrecision(3)} km` : `${Math.round(m)} m`;
  const exportArea = () => { const a = exportSet().area, bb = b => [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()];
    if (a === "all") return null; const p = a.startsWith("place:") ? mine.list.find(x => String(x.id) === a.slice(6)) : null; return p && !isPin(p) ? bb(placeBounds(p)) : bb(map.getBounds()); };
  const exportSay = () => { const s = exportSet(), q = overlay.mode === "mosaic" ? exportPlan(map, overlay, exportArea()) : null;
    const t = !q ? "" : `${q.W} × ${q.H} pixels of ${metresText(q.metres)}${q.capped ? ` (coarser, to stay under ${s.cap} MP)` : ""}; GeoTIFF about ${q.mb >= 100 ? Math.round(q.mb) : +q.mb.toPrecision(2)} MB.${s.base ? " PNG: the screen." : ""}`;
    document.querySelectorAll(".explan").forEach(x => { x.textContent = t; }); };
  const exportForm = () => { const s = exportSet(), regions = mine.list.filter(p => !isPin(p));
    document.querySelectorAll('select[data-export="area"]').forEach(x => { x.innerHTML = `<option value="view">The view</option><option value="all">All the captures of the mosaic</option>${regions.length ? `<optgroup label="Regions of interest">${regions.map(p => `<option value="place:${esc(String(p.id))}">${esc(p.name)}</option>`).join("")}</optgroup>` : ""}`; x.value = s.area; if (x.value !== s.area) x.value = "view"; });
    document.querySelectorAll('input[data-export="px"]').forEach(x => { if (document.activeElement !== x) x.value = s.px ? String(s.px) : ""; });
    document.querySelectorAll('input[data-export="cap"]').forEach(x => { if (document.activeElement !== x) x.value = String(s.cap); });
    document.querySelectorAll('input[type="checkbox"][data-export]').forEach(x => { x.checked = !!s[x.dataset.export]; }); document.querySelectorAll(".pngparts").forEach(x => { x.hidden = !s.base; }); exportSay(); };
  document.querySelectorAll("[data-export]").forEach(x => { x.onchange = () => { const s = { ...exportSet() }, k = x.dataset.export;
    s[k] = x.type === "checkbox" ? x.checked : k === "area" ? x.value : k === "px" ? Math.max(0, +x.value || 0) : Math.max(0.1, Math.min(EXPORT_CAP_MAX, +x.value || 8));
    try { localStorage.setItem("hypso.mosaicExport", JSON.stringify(s)); } catch { /* */ } exportForm(); }; });
  overlay.onExport = exportSay; map.on("moveend", exportSay); addEventListener("hypso-places", exportForm); exportForm();
 const pixels = pixelTools(map, overlay, $(".mapbox .maplegend"), fixed, { filterOf: k => pvMapFilter(k), edit: () => openPv() });
  const useProduct = k => { try { localStorage.setItem("hypso.product", JSON.stringify(k)); } catch { /* */ } overlay.reset(); overlay.picture = k === "l1c" ? null : c => pictureUrl(c, k, fixed); overlay.has = k === "l1c" ? null : c => hasPicture(c, k); pixels(k); pvMapBlock(); overlay.draw(); if (lackMode() === "hide") { pick(); draw(); } else { lackOutlines(); if (listed) drawList(); } strip.redraw(); ringed.redraw(); panelPicture?.(k); };
  const lackOutlines = () => { map.lackNames = lackMode() === "dim" && productNow() !== "l1c" ? shown.filter(lacks).map(c => c.name) : []; if (map.getLayer("fp-line")) setOutlines(map, map.outlineOpts || {}); };
  $("#product").onchange = e => { useProduct(e.target.value); if (isShow(view)) slides.use(e.target.value); e.target.blur(); syncProduct(); };
  // the choice of the top bar; a hidden copy stays under View, Pictures for the code that reads it, kept in step both ways
  const syncProduct = () => { const a = $("#product"), b = $("#tproduct"); if (!a || !b) return; if (b.innerHTML !== a.innerHTML) b.innerHTML = a.innerHTML; b.value = a.value; b.closest("label").classList.toggle("set", a.value !== "l1c"); b.closest("label").title = `What the pictures show: ${a.selectedOptions[0]?.textContent || ""}`; };
  new MutationObserver(syncProduct).observe($("#product"), { childList: true, subtree: true, attributes: true }); syncProduct();
  $("#geoshown").value = geoShown(); $("#geoshown").onchange = e => { try { localStorage.setItem("hypso.georefShown", JSON.stringify(e.target.value)); } catch { /* */ } applyGeo(); e.target.blur(); route(); };
  $("#lacking").value = lackMode(); $("#lacking").onchange = e => { try { localStorage.setItem("hypso.lacking", JSON.stringify(e.target.value)); } catch { /* */ } e.target.blur(); pick(); draw(); strip.redraw(); ringed.redraw(); };
  $("#tproduct").onchange = e => { const a = $("#product"); a.value = e.target.value; a.dispatchEvent(new Event("change")); e.target.blur(); };
  const form = $("#filterform");
  const current = () => { const o = {}; for (const [k, v] of new FormData(form)) if (v) o[k] = k === "region" && o.region ? o.region + "|" + v : v; const pv = [...form.querySelectorAll("[data-prov]")].filter(x => x.value).map(x => `${x.dataset.prov}=${x.value}`).join("|"); if (pv) o.prov = pv; const pvs = pvText(pvRead(form)); if (pvs) o.pv = pvs; if (!o.corrupt) o.corrupt = "100"; if (f.bbox) o.bbox = f.bbox; if (f.atsite) o.atsite = f.atsite; if (f.set) o.set = f.set; return o; };
  // Product values: the conditions (in the address), and on the map the pixels of the product shown: within the conditions' ranges
  // (when so chosen), masks and flags hidden (kept in this browser, as the capture page's legend)
  function pvMapFilter(k) {
    const own = pixFilter(k) || {}, F = { hide: own.hide || [], only: own.only || null, out: "hide", stretch: read("pvstretch", false) };
    if (read("pvmap", true)) for (const p of pvParts(f.pv)) if (p.k === k && p.s !== "flag") { if (p.lo != null) F.lo = F.lo == null ? p.lo : Math.max(F.lo, p.lo); if (p.hi != null) F.hi = F.hi == null ? p.hi : Math.min(F.hi, p.hi); }
    return F;
  }
  function openPv() { if ($(".explorer")?.classList.contains("no-filters")) $("#hide-filters")?.click(); leftTab("filters"); const d = $(".pvsec"); if (d) { d.open = true; d.scrollIntoView({ block: "nearest" }); } }
  function pvMapBlock() {
    const el = $("#pvmap"); if (!el) return; const k = productNow(), fl = state.renders.fields[k];
    if (!fl) { el.innerHTML = `<p class="mute small">On the map: choose a product (in the top bar) to filter its pixels too.</p>`; return; }
    el.innerHTML = `<b class="small">On the map: ${esc(fieldTitle(k, fl))}</b>${fl.bits ? "" : `<label class="check"><input type="checkbox" data-pvm="pvmap" ${read("pvmap", true) ? "checked" : ""}> Only the pixels within the ranges above</label><label class="check"><input type="checkbox" data-pvm="pvstretch" ${read("pvstretch", false) ? "checked" : ""}> Colours stretched to that range</label>`}${pixBoxes(k, pixFilter(k) || {})}`;
    el.onchange = e => { const x = e.target; if (x.dataset.pvm) { try { localStorage.setItem("hypso." + x.dataset.pvm, JSON.stringify(x.checked)); } catch { /* */ } } else { const own = pixFilter(k) || {}; setPixFilter(k, { ...own, ...pixRead(el, k, own) }); } pixels.refresh(); };
  }
  { const rows = $("#pvrows");
    if (rows) {
      $("#pvadd").onclick = () => { rows.insertAdjacentHTML("beforeend", pvRow(pvNew(state.renders.fields[productNow()] ? productNow() : Object.keys(state.renders.fields)[0]))); update(); };
      rows.addEventListener("click", e => { const x = e.target.closest(".pvx"); if (x) { x.closest("[data-pvrow]").remove(); update(); } });
      rows.addEventListener("change", e => { const x = e.target; if (x.dataset.pv !== "k" && x.dataset.pv !== "s") return; const r = x.closest("[data-pvrow]"); r.outerHTML = pvRow(pvReadRow(r)); update(); });
    } }
  // a place with many captures, opened from the map: its captures only are in the side bar, the other outlines are dimmed
  let spot = null, room = 0, listed = "";
  const tiles = () => spot ? spot.shown : shown, TILES = 120;
  let somethingOpen = false;
  let openNames = null;                       // the captures of an open explode view or gallery strip
  let levelNames = null;                       /* the captures of the explode view's bin shown now (all of them at the top level) */
  let othersOff = null;                        // the explode bar's Others button: hides (true) or shows (false) the other outlines while open; null: as in Show
  const onlyOpen = () => othersOff ?? extras().openOnly;
  let alone = false;                           /* Isolate (top bar, I): only the selected capture on the map; off when nothing is selected */
  const outlines = () => { if (alone && chosen && !isShow(view)) return setOutlines(map, { hide: true }); const opened = onlyOpen() && somethingOpen && (levelNames || openNames) || null;    // then only theirs; else all as usual
    isShow(view) ? setOutlines(map, { hide: (read("gallery", {}).lines || "all") !== "all", line: 0.35 }) : setOutlines(map, { hide: outlinesHidden(), only: opened ? opened : spot ? spot.all.map(c => c.name) : null, rest: opened ? 0 : 1 }); };
  const spotLine = timeline($("#spotline"), { onChange: (from, to) => { if (spot) { spot.from = from; spot.to = to; spotPick(); drawList(); step(); } }, onPoint: r => pointed(r, spot ? spot.shown : []), onPick: r => picked(r, spot ? spot.shown : []) });
  function spotPick() { spot.shown = spot.all.filter(c => (!spot.only || spot.only.has(c.name)) && (spot.from == null || c.ms >= spot.from) && (spot.to == null || c.ms <= spot.to)); }
  function spotFill() { spot.all = spot.get().sort((a, b) => b.ms - a.ms); if (!spot.all.length) return closeSpot(false); spotLine.data(spot.all.map(c => c.ms).filter(Number.isFinite)); spotPick(); outlines(); }
  function openSpot(lngLat, get, label, time, stay, quiet) {
    closeSpot(false); if (chosen) choose(null);
    const dot = document.createElement("div"); dot.className = "spotdot";
    spot = { get, time: !!time, label: label || (n => `${n} captures here`), all: [], shown: [], from: null, to: null, marker: lngLat && !time ? new maplibregl.Marker({ element: dot }).setLngLat(lngLat).addTo(map) : null };
    $("#spotline").hidden = !!time;
    $("#spot").hidden = false; $("#many").classList.add("atspot"); spotLine.reset(); spotFill(); drawList(); if (!quiet) hideSide("results", false); mode("many"); step(); badges();
    if (innerWidth <= 900 && !stay && !quiet) $(".results").scrollIntoView({ behavior: "smooth" });
  }
  function closeSpot(redraw = true) { if (!spot) return; spot.marker?.remove(); spot = null; $("#spot").hidden = true; $("#many").classList.remove("atspot"); outlines(); badges(); if (redraw) { drawList(); step(); mode("many"); } }
  $("#spotclose").onclick = () => closeSpot();
  // the number of captures, where several lie on each other; from the zoom at which the dots of the groups end
  let marks = [];
  function badges() {
    marks.forEach(m => m.remove()); marks = []; if (spot || view !== "map" || map.getZoom() < 5) return;
    const b = map.getBounds().toArray(), pad = 1, near = g => g.list.length > 1 && g.lat > b[0][1] - pad && g.lat < b[1][1] + pad && (b[1][0] - b[0][0] > 180 || ((g.lon - b[0][0] + pad + 720) % 360) < b[1][0] - b[0][0] + 2 * pad);
    const { dots: withDots, counts } = extras(); if (!withDots && !counts) return;
    for (const g of groupsOf(shown).filter(near).sort((x, y) => y.list.length - x.list.length).slice(0, 60)) { const e = document.createElement("button"); e.type = "button"; e.className = "badgeon"; e.textContent = counts ? g.list.length : ""; if (counts) e.dataset.n = g.list.length < 10 ? "s" : g.list.length < 50 ? "m" : "l";   /* sized as the groups further out (cluster) */ e.title = `${g.list.length} captures here`; e.onclick = v => { v.stopPropagation(); burst.close(); many(new maplibregl.LngLat(g.lon, g.lat), g.list, () => shown.filter(c => c.lon != null && Math.abs(c.lat - g.lat) < 0.7 && Math.abs(((c.lon - g.lon + 540) % 360) - 180) * Math.cos(g.lat * Math.PI / 180) < 0.7)); }; marks.push(new maplibregl.Marker({ element: e }).setLngLat([g.lon, g.lat]).addTo(map)); }
  }
  map.on("moveend", badges);
  // dots and numbers of captures: shown or not, and the dots' colour
  let exploded = false;                        // the explode view is open: no dots, numbers or heatmap under it
  // pins (View, Captures as): every capture as a pin at its middle, not counted together; when zoomed out, or at every zoom (no outlines)
  map.addSource("pins", { type: "geojson", data: { type: "FeatureCollection", features: [] }, promoteId: "name" });
  map.addLayer({ id: "pins", type: "circle", source: "pins", layout: { visibility: "none" }, paint: { "circle-color": ["case", ["boolean", ["feature-state", "on"], false], "#ffb300", extras().dotColour], "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, ["case", ["boolean", ["feature-state", "hover"], false], 6, 3.5], 8, ["case", ["boolean", ["feature-state", "hover"], false], 9, 6]], "circle-stroke-color": "#fff", "circle-stroke-width": ["interpolate", ["linear"], ["zoom"], 1, 0.8, 8, 1.5], "circle-opacity": 0.9 } }, "one-halo");
  const pinsNow = () => { const p = extras().pins; return p === "always" || (p === "far" && map.getZoom() < 2.5); };
  map.on("zoomend", () => { if (extras().pins === "far") dots(); });
  let pinOn = null; const pinMark = c => { if (pinOn) map.setFeatureState({ source: "pins", id: pinOn }, { on: false }); pinOn = c?.name || null; if (pinOn) map.setFeatureState({ source: "pins", id: pinOn }, { on: true }); };
  function dots() {
    const x = extras(), pins = x.pins !== "off", always = x.pins === "always", on = !isShow(view) && !(x.marksAway && chosen && !always) && !(alone && chosen) && !exploded, c = x.dotColour, light = [1, 3, 5].reduce((n, k, i) => n + parseInt(c.slice(k, k + 2), 16) * [0.299, 0.587, 0.114][i], 0) > 150, ink = !x.dots || light ? "#15222e" : "#ffffff";
    for (const [l, v] of [["cluster", x.dots && !pins], ["point", x.dots && !pins], ["cluster-count", x.counts && !pins], ["heat", x.heat && !always], ["pins", pins && pinsNow()]]) map.setLayoutProperty(l, "visibility", (l === "pins" ? !isShow(view) && !exploded && !(alone && chosen) : on) && v ? "visible" : "none");
    for (const l of ["fp-fill", "fp-line"]) map.setLayoutProperty(l, "visibility", always && !isShow(view) ? "none" : "visible"); map.setPaintProperty("pins", "circle-color", ["case", ["boolean", ["feature-state", "on"], false], x.chosenColour || "#ffb300", c]);
    map.setPaintProperty("cluster", "circle-color", c); map.setPaintProperty("cluster-count", "text-color", ink); map.setPaintProperty("cluster-count", "text-halo-color", "#fff"); map.setPaintProperty("cluster-count", "text-halo-width", x.dots ? 0 : 2);
    box.style.setProperty("--dot", c); box.style.setProperty("--dot-ink", ink); box.classList.toggle("no-dots", !x.dots); badges();
  }
  /* list rows: a 34 px crop of a north-up product picture is mostly its empty background, so they show the capture's RGB thumbnail (hidden in tiles) */
  const rowPic = c => productNow() !== "l1c" && c.hasImages && hasPicture(c, productNow()) ? `<img class="rowpic" loading="lazy" alt="" src="${url(c, "images/thumb.webp")}">` : "";
  const showAs = as => { $("#list").classList.toggle("lines", as === "lines"); document.querySelectorAll("[data-as]").forEach(b => { b.classList.toggle("on", b.dataset.as === as); b.setAttribute("aria-pressed", String(b.dataset.as === as)); }); try { localStorage.setItem("hypso.sideAs", JSON.stringify(as)); } catch { /* */ } };
  document.querySelectorAll("[data-as]").forEach(b => b.onclick = () => showAs(b.dataset.as)); showAs(read("sideAs", "tiles"));
  // several captures at one place: a ring of pictures, or the side bar when they are too many for that
  function many(lngLat, list, get) {             // the explode view keeps the side bar closed until one of its captures is chosen
    const names = new Set(list.map(c => c.name)), current = get || (() => shown.filter(c => names.has(c.name))), exploding = severalNow() === "explode";
    side(lngLat, list, current, severalNow() !== "list", exploding); if (severalNow() !== "list") burst.open(lngLat, list, current);
    if (exploding && !hidden.results) { hideSide("results", true, false); explodeHid = true; }
  }
  function side(lngLat, list, get, stay, quiet) { const names = new Set(list.map(c => c.name)); openSpot(lngLat, get || (() => shown.filter(c => names.has(c.name))), null, false, stay, quiet); }
  const more = new IntersectionObserver(e => { if (e.some(x => x.isIntersecting)) grow(room + TILES); }, { rootMargin: "600px" });
  function grow(to) {                          // tiles up to this number; more come when the end is scrolled to
    const list = $("#list"); if (!list) return more.disconnect(); const L = tiles(); list.querySelector(".end")?.remove();
    const html = L.slice(room, to).map(c => `<button type="button" class="thumb ${chosen === c ? "on" : ""} ${ticked.has(c.name) ? "ticked" : ""} ${dimmed([c]) ? "lacks" : ""}" data-n="${esc(c.name)}" title="${esc(c.name)}${dimmed([c]) ? `: no ${esc(productLabel(productNow()))}` : ""}"><div class="pic">${thumb(c)}${rowPic(c)}${lackMark([c])}<span class="tick" data-tick role="checkbox" aria-checked="${ticked.has(c.name)}" tabindex="-1" title="Select (Shift: all from the last one; Ctrl or ⌘ and a click on the tile also selects)" aria-label="Select ${esc(c.name)}"></span>${c.lon != null ? `<span class="locate" data-locate role="button" tabindex="-1" title="Find it on the map" aria-label="Find ${esc(c.name)} on the map"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg></span>` : ""}</div><span><span class="t">${esc(place(c))}</span><span class="w">${esc(stamp(c))}</span><small class="mute">${esc(c.name)}</small>${tags(c)} ${basket.items.has(c.name) ? "· in order" : ""}</span></button>`).join("");
    const old = list.children.length; list.insertAdjacentHTML("beforeend", html); room = Math.min(to, L.length);
    for (const b of [...list.children].slice(old)) { const c = state.byName.get(b.dataset.n); b.onclick = e => e.target.closest("[data-locate]") ? locate(c) : e.target.closest("[data-tick]") || e.ctrlKey || e.metaKey ? tick(c, e.shiftKey) : choose(c, !spot); b.onmouseenter = () => hover(c.name, true); b.onmouseleave = () => hover(c.name, false); }
    more.disconnect(); if (room < L.length) { list.insertAdjacentHTML("beforeend", `<p class="end mute">${L.length - room} more</p>`); more.observe(list.lastElementChild); }
  }
  // ticked tiles: what Add to order and To dataset take, instead of all that are listed
  const ticked = new Set(); let lastTick = null, onlyTicked = false;
  if (overlay.mode === "mosaic") { for (const n of mosaicFront()) if (state.byName.has(n)) ticked.add(n); if (ticked.size) map.once("idle", () => ticks()); }   // the mosaic is the selection: kept over a reload
  // the top bar: Only ticked (as a filter: map, list, table and gallery) and Untick (all), there while something is ticked
  function tickTools() {
    if (onlyTicked && !ticked.size) { onlyTicked = false; pick(); draw(); }
    const o = $("#onlyticked"), u = $("#untick"); if (!o || !u) return; o.hidden = u.hidden = !ticked.size; o.setAttribute("aria-pressed", String(onlyTicked)); o.classList.toggle("on", onlyTicked);
    o.title = onlyTicked ? "Show all the captures again" : "Only the selected captures: on the map, in the list, the table and the gallery"; $(".tn", u).textContent = ticked.size ? ` (${ticked.size})` : "";
  }
  function tick(c, range) {
    const L = tiles(), on = !ticked.has(c.name), i = L.indexOf(c), j = range && lastTick ? L.findIndex(x => x.name === lastTick) : -1;
    for (const x of j >= 0 ? L.slice(Math.min(i, j), Math.max(i, j) + 1) : [c]) on || j >= 0 ? ticked.add(x.name) : ticked.delete(x.name);
    lastTick = c.name; ticks();
  }
  function ticks() {
    document.querySelectorAll("#list .thumb").forEach(b => { const on = ticked.has(b.dataset.n); b.classList.toggle("ticked", on); b.querySelector("[data-tick]")?.setAttribute("aria-checked", on); });
    $("#list").classList.toggle("ticking", ticked.size > 0); const L = tiles(), t = selList(), here = new Set(L.map(c => c.name)), off = t.filter(c => !here.has(c.name)).length;
    if (overlay.mode === "mosaic") overlay.draw();   // the mosaic is the selection: at once
    $("#tickbar").hidden = !ticked.size; $("#tickn").textContent = `${t.length} selected` + (off ? ` (${off} not listed here)` : ""); addAllButton($("#add"), t.length ? t : L, () => update()); drawTicked(); drawSel(); tickTools();
  }
  // above the Captures list: what narrows it, each a chip that takes that away
  function scope(here) {
    const base = fixed ? all.filter(c => c.datasets.some(d => d.dataset === fixed)).length : all.length, el = $("#scope"); if (!el) return;
    const filt = FILTERS.filter(k => f[k] && !(fixed && k === "dataset") && !(k === "corrupt" && f[k] === CORRUPT)).length, lack = spanned.length - (lackMode() === "hide" ? spanned.filter(c => !lacks(c)).length : spanned.length);
    const chips = [];
    if (filt) chips.push(["filters", `${filt} filter${filt === 1 ? "" : "s"}`, "Clear the filters"]);
    if (span.from != null || span.to != null) chips.push(["time", "Dates on the time line", "All the time again"]);
    if (lack > 0) chips.push(["lack", `${lack} without ${productLabel(productNow())} hidden`, "Show them"]);
    if (onlyTicked) chips.push(["only", "Only selected", "Show all, not only the selected"]);
    if (spot) chips.push(["spot", spot.label(spot.all.length), "Back to all the captures"]);
    el.innerHTML = `<span class="scopen"><b>${here.length}</b> of ${base} captures</span>` + chips.map(([k, t, why]) => `<button type="button" class="chip" data-scope="${k}" title="${esc(why)}">${esc(t)} <span aria-hidden="true">×</span></button>`).join("");
    el.onclick = e => { const k = e.target.closest("[data-scope]")?.dataset.scope; if (!k) return;
      if (k === "filters") $("#clear").click(); else if (k === "time") $("#alltime").click(); else if (k === "lack") { $("#lacking").value = "dim"; $("#lacking").dispatchEvent(new Event("change")); } else if (k === "only") $("#onlyticked").click(); else if (k === "spot") closeSpot(); };
  }
  // the selection, in the order it was made; kept whatever the filters show
  const selList = () => [...ticked].map(n => state.byName.get(n)).filter(Boolean);
  function drawSel() {
    const l = selList(), vis = new Set(shown.map(c => c.name)), n = l.length, off = l.filter(c => !vis.has(c.name)).length;
    const tab = $("#mode-sel"); $(".tn", tab).textContent = n || ""; tab.title = n ? `Selected (${n})` : "Selected";
    $("#selcount").textContent = n ? `${n} selected` + (off ? `, ${off} hidden by the filters` : "") : "";
    $(".selhead").hidden = !n; $("#selnone").hidden = n > 0; addAllButton($("#seladd"), l, () => update());
    const o = $("#selonly"); o.setAttribute("aria-pressed", String(onlyTicked)); o.classList.toggle("on", onlyTicked);
    $("#sellist").innerHTML = l.map(c => { const h = !vis.has(c.name); return `<li class="selrow${h ? " gone" : ""}${c === chosen ? " on" : ""}" data-n="${esc(c.name)}"><span class="selgrip" draggable="true" title="Drag to move it in the order (or Alt and ↑ ↓ on the row)" aria-hidden="true">⋮⋮</span><button type="button" class="selopen" title="${h ? "Hidden by the filters. " : ""}Open its details (Alt and ↑ ↓: move it in the order)"><span class="selpic">${thumb(c)}</span><span class="seltext"><b>${esc(place(c) || c.name)}</b><span class="small mute">${esc(stamp(c))}</span><span class="small mute selname">${esc(c.name)}</span>${h ? `<span class="small selgone">hidden by the filters</span>` : ""}</span></button><button type="button" class="x selx" data-untick title="Take it out of the selection" aria-label="Take ${esc(c.name)} out of the selection">×</button></li>`; }).join("");
  }
  $("#sellist").onclick = e => {
    const li = e.target.closest(".selrow"); if (!li) return; const c = state.byName.get(li.dataset.n); if (!c) return;
    if (e.target.closest("[data-untick]")) { ticked.delete(c.name); ticks(); if (view === "table") table.draw(); return; }
    fromNext = "sel"; choose(c, true);
  };
  // the order of the selection (Previous and Next step through it): drag a row by its grip, Alt and ↑ ↓ on a row, or sort it in ⋯
  function reorder(names, focus) {
    ticked.clear(); for (const n of names) ticked.add(n); ticks(); step(); if (view === "table") table.draw();
    if (focus) $(`#sellist .selrow[data-n="${CSS.escape(focus)}"] .selopen`)?.focus();
  }
  { const L = $("#sellist"); let dragged = null;
    const spotAt = e => { const li = e.target.closest?.(".selrow"); if (!li || li.dataset.n === dragged) return null; const r = li.getBoundingClientRect(); return { li, after: e.clientY > r.top + r.height / 2 }; };
    const clearMarks = () => L.querySelectorAll(".dropbefore, .dropafter").forEach(x => x.classList.remove("dropbefore", "dropafter"));
    L.addEventListener("dragstart", e => { const li = e.target.closest(".selrow"); if (!li) return; dragged = li.dataset.n; li.classList.add("dragging"); e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", dragged); e.dataTransfer.setDragImage(li, 20, 20); });
    L.addEventListener("dragover", e => { if (!dragged) return; e.preventDefault(); clearMarks(); const a = spotAt(e); if (a) a.li.classList.add(a.after ? "dropafter" : "dropbefore"); });
    L.addEventListener("dragleave", e => { if (!L.contains(e.relatedTarget)) clearMarks(); });
    L.addEventListener("drop", e => { if (!dragged) return; e.preventDefault(); const a = spotAt(e), was = dragged; clearMarks(); dragged = null; if (!a) return;
      const names = [...ticked].filter(n => n !== was); names.splice(names.indexOf(a.li.dataset.n) + (a.after ? 1 : 0), 0, was); reorder(names); });
    L.addEventListener("dragend", () => { dragged = null; clearMarks(); L.querySelectorAll(".dragging").forEach(x => x.classList.remove("dragging")); });
    L.addEventListener("keydown", e => { const li = e.target.closest(".selrow"); if (!li || !e.altKey || !["ArrowUp", "ArrowDown"].includes(e.key)) return; e.preventDefault();
      const names = [...ticked], i = names.indexOf(li.dataset.n), j = i + (e.key === "ArrowUp" ? -1 : 1); if (i < 0 || j < 0 || j >= names.length) return; [names[i], names[j]] = [names[j], names[i]]; reorder(names, li.dataset.n); });
    $("#sel .moremenu").addEventListener("click", e => { const b = e.target.closest("[data-selsort]"); if (!b) return; const how = b.dataset.selsort, l = selList();
      if (how === "rev") l.reverse(); else l.sort((x, y) => how === "new" ? y.ms - x.ms : x.ms - y.ms); $("#sel .moremenu").open = false; reorder(l.map(c => c.name)); }); }
  $("#sellist").addEventListener("mouseover", e => { const n = e.target.closest(".selrow")?.dataset.n || null; if (n === selHover) return; if (selHover) hover(selHover, false); selHover = n; if (n) hover(n, true); });
  $("#sellist").addEventListener("mouseleave", () => { if (selHover) hover(selHover, false); selHover = null; });
  let selHover = null;
  $("#selonly").onclick = () => $("#onlyticked").click();
  $("#selclear").onclick = () => { $("#untick").click(); $("#sel .moremenu").open = false; };
  $("#selcsv").onclick = () => { saveCsv(selList()); $("#sel .moremenu").open = false; };
  // the ticked captures on the map: outlined and lightly filled in their own colour (points when zoomed out); Ctrl/Cmd or Shift and a click ticks one, Shift and a drag all in a box
  const TICK = "#38bdf8", D2R_ = Math.PI / 180, angDist = (la1, lo1, la2, lo2) => Math.acos(Math.max(-1, Math.min(1, Math.sin(la1 * D2R_) * Math.sin(la2 * D2R_) + Math.cos(la1 * D2R_) * Math.cos(la2 * D2R_) * Math.cos((lo2 - lo1) * D2R_))));
  function drawTicked() {
    if (!map.getSource?.("fp")) return;
    if (!map.getSource("ticked")) {
      map.addSource("ticked", { type: "geojson", data: { type: "FeatureCollection", features: [] } }); const below = map.getLayer("one-line") ? "one-line" : undefined;
      map.addLayer({ id: "tick-fill", type: "fill", source: "ticked", minzoom: 2.5, filter: ["!=", ["geometry-type"], "Point"], paint: { "fill-color": TICK, "fill-opacity": 0.28 } }, below);
      map.addLayer({ id: "tick-line", type: "line", source: "ticked", minzoom: 2.5, filter: ["!=", ["geometry-type"], "Point"], paint: { "line-color": TICK, "line-width": 2.4 } }, below);
      map.addLayer({ id: "tick-pt", type: "circle", source: "ticked", maxzoom: 2.5, filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": TICK, "circle-radius": 6, "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } }, below);
    }
    const feats = []; for (const c of shown) { if (!ticked.has(c.name)) continue; const g = state.footprints.get(c.name); if (g) feats.push({ type: "Feature", properties: { name: c.name }, geometry: g }); if (c.lon != null) feats.push({ type: "Feature", properties: { name: c.name }, geometry: { type: "Point", coordinates: [c.lon, c.lat] } }); }
    map.getSource("ticked").setData({ type: "FeatureCollection", features: feats }); tickLook();
  }
  // the selected ones' blue: the fill only when wanted (View) and never in a mosaic (it is the selection there); in a mosaic
  // their outlines follow its "outlines of the captures"
  function tickLook() { if (!map.getLayer?.("tick-fill")) return; const x = extras(), mo = overlay.mode === "mosaic", vis = on => on ? "visible" : "none";   // View, Captures style, Selected
    map.setLayoutProperty("tick-fill", "visibility", vis(!mo && x.tickTint !== false)); for (const id of ["tick-line", "tick-pt"]) map.setLayoutProperty(id, "visibility", vis(tickLineOn()));
    for (const [l, p] of [["tick-fill", "fill-color"], ["tick-line", "line-color"], ["tick-pt", "circle-color"]]) map.setPaintProperty(l, p, x.tickColour || TICK); }
  let spanned = [];                            // in the time span, before captures without the chosen product are hidden
  const pick = () => { spanned = found.filter(c => (span.from == null || c.ms >= span.from) && (span.to == null || c.ms <= span.to)); shown = lackMode() === "hide" ? spanned.filter(c => !lacks(c)) : spanned; if (onlyTicked) shown = shown.filter(c => ticked.has(c.name)); lackNote(); lackOutlines(); };   // onlyTicked: Only ticked in the top bar
  const lackNote = () => { const n = $("#lacknote"); if (!n) return; const off = spanned.length - shown.length; n.innerHTML = off ? `${off} hidden: without ${esc(productLabel(productNow()))}. <button type="button">Show them</button>` : ""; if (off) $("button", n).onclick = () => { $("#lacking").value = "dim"; $("#lacking").dispatchEvent(new Event("change")); }; };
  // Only near the middle of the map (Look, Captures, Other captures): the captures drawn are those whose middle is within the
  // circle, and the opened and selected ones; the lists and counts stay as they are. A ring shows the circle; it follows the map.
  const kmTo = (a, b) => { const r = Math.PI / 180, h = Math.sin((b[1] - a[1]) * r / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin((b[0] - a[0]) * r / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(h))); };
  const nearOn = () => !!extras().nearOnly && view === "map";
  const near = list => { if (!nearOn()) return list; const c = map.getCenter(), m = [c.lng, c.lat], r = extras().nearKm; return list.filter(x => x === chosen || ticked.has(x.name) || (x.lon != null && kmTo(m, [x.lon, x.lat]) <= r)); };
  const nearRing = () => { if (!map.getSource("nearring")) { map.addSource("nearring", { type: "geojson", data: { type: "FeatureCollection", features: [] } }); map.addLayer({ id: "nearring", type: "line", source: "nearring", paint: { "line-color": "#94a3b8", "line-width": 1.5, "line-dasharray": [3, 3], "line-opacity": 0.8 } }); }
    const c = map.getCenter(), r = extras().nearKm / 6371, la = c.lat * Math.PI / 180, lo = c.lng * Math.PI / 180, pts = [];
    if (nearOn()) for (let i = 0; i <= 96; i++) { const b = i / 96 * 2 * Math.PI, la2 = Math.asin(Math.sin(la) * Math.cos(r) + Math.cos(la) * Math.sin(r) * Math.cos(b)), lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(r) * Math.cos(la), Math.cos(r) - Math.sin(la) * Math.sin(la2)); pts.push([lo2 * 180 / Math.PI, la2 * 180 / Math.PI]); }
    map.getSource("nearring").setData({ type: "FeatureCollection", features: pts.length ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: pts } }] : [] }); };
  map.nearRing = () => { if (nearOn()) nearRing(); };
  map.nearRedraw = () => { const l = near(shown); showOn(map, l); dense.set(isShow(view) || extras().pins === "always" ? [] : l); nearRing(); };
  map.on("move", () => { if (nearOn()) nearRing(); }); map.on("moveend", () => { if (nearOn()) map.nearRedraw(); });
  document.addEventListener("change", e => { if (e.target.matches?.("[data-show=nearOnly]") && document.body.contains(map.getContainer())) map.nearRedraw(); });
  function draw() {
    { const l = near(shown); showOn(map, l); dense.set(isShow(view) || extras().pins === "always" ? [] : l); nearRing(); } overlay.set({ list: shown }); if (spot) spotFill(); badges(); burst.refresh(); drawList(); step(); if (view === "table") table.draw(); if (isShow(view)) slides.refresh();
  }
  function drawList() {
    const here = tiles(); line.part(spot ? here.map(c => c.ms).filter(Number.isFinite) : null); if (spot) $("#spotname").textContent = spot.label(spot.all.length);
    $("#count").textContent = spot ? `${here.length} of ${spot.all.length} captures` : `${shown.length} of ${fixed ? all.filter(c => c.datasets.some(d => d.dataset === fixed)).length : all.length} captures`;
    $("#csv").onclick = () => saveCsv(here); scope(here);
    const labels = on => { document.body.classList.toggle("no-badges", !on); $("#badges").classList.toggle("on", on); $("#badges").setAttribute("aria-pressed", on); }; labels(read("badges", true)); $("#badges").onclick = () => { const on = document.body.classList.contains("no-badges"); try { localStorage.setItem("hypso.badges", JSON.stringify(on)); } catch { /* */ } labels(on); };
    /* the selection stays whatever the filters show (Selected lists what they hide, greyed) */
    if (!isShow(view)) $("#product").innerHTML = productOptions(productNow(), spanned.filter(c => c.processed));  $("#mode-many .tn").textContent = here.length; $("#mode-many").title = `Captures (${here.length})`;
    const now = here.length + " " + here[0]?.name + " " + !!spot, to = now === listed ? Math.max(TILES, room) : TILES; listed = now; room = 0; $("#list").innerHTML = here.length ? "" : `<p class="mute">No captures.</p>`; if (here.length) grow(to); ticks();
  }
  // the address says what is searched for and how it is shown, so that it can be shared
  let view = null, placed = false;   /* placed: the first view is set (a link's position or the fit), so the address may say where the map is */
  function address() {
    const sx = !fixed && f.set && setOf(f.set), sp = sx ? setPath(sx) : !fixed && String(f.set || "").startsWith("user:") ? "user/" + f.set.slice(5) : null;   // a dataset of users: #/user/<owner>/<name>
    const q = new URLSearchParams(FILTERS.filter(k => f[k] && !(fixed && k === "dataset") && !(sp && k === "set") && !(k === "corrupt" && f[k] === CORRUPT)).map(k => [k, f[k]])); if ((fixed || sp) && view !== "map") q.set("mode", view); if (view === "table") { q.set("sort", table.key); q.set("dir", table.down ? "down" : "up"); }
    if (chosen) q.set("open", chosen.name);
    if (view === "map" && placed && !map.polarCtl?.side()) { const c = map.getCenter(), b = map.getBearing(), t = map.getPitch(); q.set("at", [c.lat.toFixed(4), c.lng.toFixed(4), map.getZoom().toFixed(2), ...(b || t ? [b.toFixed(0), t.toFixed(0)] : [])].join(",")); }   // where the map is: lat,lon,zoom[,bearing,pitch]
    history.replaceState(null, "", `#/${fixed ? "datasets/" + encodeURIComponent(fixed) : sp ? sp : { map: "captures", table: "list", show: "gallery", sat: "satellite" }[view]}${String(q) ? "?" + String(q).replace(/%2C/g, ",") : ""}`); state.lastExplore = location.hash;
    if (placed) { try { const all = read("exploreView", {}) || {}; all[viewKey] = { at: q.get("at") || all[viewKey]?.at || "", open: chosen ? chosen.name : "" }; localStorage.setItem("hypso.exploreView", JSON.stringify(all)); } catch { /* */ } }   // TODO 154
  }
  const show = () => { pick(); draw(); };
  let fitted = null;
  const fillMinePick = () => { const s = $("#minepick"); if (!s) return; s.innerHTML = `<option value="">Any</option>` + [["Pins", mine.list.filter(isPin)], ["Regions of interest", mine.list.filter(p => !isPin(p))]].filter(([, l]) => l.length).map(([t, l]) => `<optgroup label="${t}">${l.map(p => `<option value="${esc(String(p.id))}">${esc(p.name)}</option>`).join("")}</optgroup>`).join(""); s.value = f.mine && mineOf(f.mine) ? String(f.mine) : ""; s.disabled = !mine.list.length; if (!mine.list.length) s.title = "None yet: make pins and regions under Places"; };
  const dsDismissed = () => { try { return JSON.parse(sessionStorage.getItem("hypso.dsDismissed")) || []; } catch { return []; } };
  let setShown = null, openSetTab = () => {}, goSetting = () => {};
  function setBox() {                           // a dataset of users shown: its sections in the tab Dataset, left of Filters (drawn again when it changes)
    const b = $("#setbody"), x = f.set && setOf(f.set), k = x ? JSON.stringify([x.id, x.name, x.description, x.everyone, x.people, x.captures.length, x.changed]) : "";
    if (!b || k === setShown) return; setShown = k; b.innerHTML = x ? setSections(x) : ""; $("#left-set").hidden = !x;
    if (x) { wireSetSections(b, x, () => update()); document.title = `${x.name} - ${SITE}`; } else if ($("#left-set").getAttribute("aria-selected") === "true") $("#left-filters").click();
  }
  function dsBanner() {                         // a dataset shown, not all captures: said plainly over the map, with the way back
    const b = $("#dsbanner"); if (!b) return; const name = f.dataset, d = name && state.datasets.find(x => x.name === name), gone = dsDismissed();
    const s = !name && f.set && setOf(f.set);
    if (!name && f.set && !s) { b.hidden = false;   /* a link to a dataset of users that this person may not see (or one deleted) */
      b.innerHTML = `<span>${viewOnly ? "The dataset of this link is not in HYPSO Viewer." : state.user ? "The dataset of this link is not shared with you, or it no longer exists." : "The dataset of this link is not public: sign in to see it, if it is shared with you."}</span>${state.user || viewOnly ? "" : `<a href="#/account">Sign in</a>`}<button type="button" class="small" data-dsall>Show all captures</button>`;
      $("[data-dsall]", b).onclick = () => { delete f.set; update(); }; return; }
    if (s) { const n = s.captures.length; b.hidden = gone.includes("set:" + s.id);
      b.innerHTML = `<span>Showing the dataset <b>${esc(s.name)}</b>: ${found.length === n ? `its ${n} captures` : `${found.length} of its ${n} captures`}, not all captures.</span><button type="button" class="small" data-dssettings title="The tab Dataset of the left side bar: about it, managing it, citing it">Dataset settings</button><button type="button" class="small" data-dsall>Show all captures</button><button type="button" class="dsx" aria-label="Dismiss" title="Hide this note for this dataset (until the tab is closed)">×</button>`;
      $("[data-dssettings]", b).onclick = () => openSetTab();
      $(".dsx", b).onclick = () => { try { sessionStorage.setItem("hypso.dsDismissed", JSON.stringify([...gone, "set:" + s.id])); } catch { /* */ } b.hidden = true; };
      $("[data-dsall]", b).onclick = () => { delete f.set; update(); }; return; }
    b.hidden = !name || gone.includes(name);   /* dismissed (×): not again for this dataset while the tab is open */
    if (!name) return; const n = all.filter(c => c.datasets.some(x => x.dataset === name)).length;
    b.innerHTML = `<span>Showing the dataset <b>${esc(d ? d.title : name)}</b>: ${found.length === n ? `its ${n} captures` : `${found.length} of its ${n} captures`}, not all captures.</span>${fixed ? "" : `<a href="#/datasets/${encodeURIComponent(name)}">Its own page</a>`}<button type="button" class="small" data-dsall>Show all captures</button><button type="button" class="dsx" aria-label="Dismiss" title="Hide this note for this dataset (until the tab is closed)">×</button>`;
    $(".dsx", b).onclick = () => { try { sessionStorage.setItem("hypso.dsDismissed", JSON.stringify([...gone, name])); } catch { /* */ } b.hidden = true; };
    $("[data-dsall]", b).onclick = () => { if (fixed) { location.hash = "#/captures"; return; } const s = $("#dataset"); if (s) s.value = ""; update(); };
  }
  function qChips() {                          // what the search understood; × takes that part out
    const box = $("#qchips"); if (!box) return; const p = f.q ? parseQuery(f.q) : null;
    box.innerHTML = p && p.chips.length ? p.chips.map((x, k) => `<span class="qchip${/no capture has it/.test(x.label) ? " none" : / → /.test(x.label) ? " guess" : ""}">${esc(x.label)}<button type="button" data-k="${k}" aria-label="Remove ${esc(x.label)}">×</button></span>`).join("") : "";
    box.querySelectorAll("[data-k]").forEach(b => b.onclick = () => { $("#q").value = withoutChip(f.q, +b.dataset.k); update(); });
  }
  function update(fit) {
    Object.keys(f).forEach(k => !["bbox", "atsite", "set", "mine"].includes(k) && delete f[k]); Object.assign(f, current()); if (fixed) f.dataset = fixed;
    if (f.pv && !STATS) loadStats().then(() => update());
    if (f.georef === "redo" && !state.serverPlaces) loadServerPlaces().then(() => update());
    found = all.filter(c => matches(c, f)); qChips();
    { const n = $("#georefnote"); if (n) n.textContent = f.georef !== "redo" ? "" : !state.serverPlaces ? "Loading what the capture servers have…" : "Processed here with direct georeferencing; the capture server has made the indirect one since: processing again would place them better."; }
    { const n = $("#pvnote"); if (n) n.textContent = !f.pv ? "" : !STATS ? "Loading the statistics…" : `${all.filter(c => STATS.captures[c.name]).length} of ${all.length} captures have statistics so far; the others do not match.`; }
    pixels.refresh(); dsBanner(); setBox(); line.data(found.map(c => c.ms).filter(Number.isFinite)); pick();
    address();
    draw();
    const off = f.corrupt && +f.corrupt < 100 ? all.filter(c => !matches(c, f) && matches(c, { ...f, corrupt: "100" })).length : 0, note = $("#corruptnote"); note.innerHTML = off ? `${off} hidden: more than ${esc(f.corrupt)}% corrupted. <button type="button">Show them</button>` : ""; if (off) $("button", note).onclick = () => { $("#corrupt").value = "100"; update(); };
    const hid = f.hidden ? 0 : all.filter(c => hideOf(c.name) && matches(c, { ...f, hidden: "show" })).length, hn = $("#hidnote"); hn.innerHTML = hid ? `${hid} hidden as bad quality. <button type="button">Show them</button>` : ""; if (hid) $("button", hn).onclick = () => { $("#hidden").value = "show"; update(); };
    $("#boxnote").innerHTML = (f.bbox ? `Area: ${esc(f.bbox.split(",").map(v => (+v).toFixed(1)).join(", "))} <button type="button" id="nobox">remove</button><br>` : "") + (f.atsite ? `Site: ${esc(f.atsite.replace(/_/g, " "))} <button type="button" id="nosite">remove</button><br>` : "") + (f.mine ? `${mineOf(f.mine) && isPin(mineOf(f.mine)) ? "Over the pin" : "Over the region"}: <b>${esc(mineOf(f.mine)?.name || "not found")}</b> <button type="button" id="nomine">remove</button><br>` : "") + (f.set ? `Dataset: <a href="#/sets/${esc(f.set)}">${esc(setOf(f.set)?.name || "not found")}</a> <button type="button" id="noset">remove</button>` : "");
    if (f.bbox) $("#nobox").onclick = () => { delete f.bbox; update(); };
    if (f.set) $("#noset").onclick = () => { delete f.set; update(); };
    if (f.mine) $("#nomine").onclick = () => { delete f.mine; update(); };
    fillMinePick();
    if (f.atsite) $("#nosite").onclick = () => { delete f.atsite; update(); };
    const key = found.map(c => c.name).join(), auto = !fit && view === "map" && read("autofit", false) && fitted != null && key !== fitted; fitted = key;
    if (fit && shown.length) { const b = bounds(shown); if (!b.isEmpty()) map.fitBounds(b, { padding: 60, maxZoom: 6, animate: false }); } else if (auto && shown.length) fitShown(true);
  }
  // pointing at a capture (tile, list or explode view): its outline, and its RGB unless only outlines are shown
  let peekTimer;
  function hover(name, on, from) {
    if (on && byTouch()) return;
    if (on && alone && chosen && name !== chosen.name) return;   /* Only this one: no preview of the captures it hides */
    if (view === "table" && name) {           // the table and the side bar follow each other: the row or tile pointed at is lit and scrolled to
      const tr = document.querySelector(`.tableview tr[data-row="${CSS.escape(name)}"]`), tile = document.querySelector(`#list .thumb[data-n="${CSS.escape(name)}"]`);
      tr?.classList.toggle("hovered", on); tile?.classList.toggle("hovered", on);
      if (on && from !== "table" && tr) { const sc = $(".tableview"), r = tr.getBoundingClientRect(), b = sc.getBoundingClientRect(), head = $("thead", sc)?.offsetHeight || 0;
        if (r.top < b.top + head || r.bottom > b.bottom) sc.scrollTo({ top: sc.scrollTop + r.top - b.top - head - (sc.clientHeight - head) / 2 + r.height / 2, behavior: "smooth" }); }
      if (on && from === "table" && tile && !$("#many").hidden) tile.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    ringed.point(on ? name : null); map.getContainer().classList.toggle("pointing", on); map.setFeatureState({ source: "fp", id: name }, { hover: on }); if (map.getSource("pins")) map.setFeatureState({ source: "pins", id: name }, { hover: on }); clearTimeout(peekTimer); peekTimer = setTimeout(() => overlay.set({ peek: on ? state.byName.get(name) : null }), on ? 0 : 60); }
  // the right side bar: many captures as tiles, or the details of the one chosen
  function mode(which) { for (const k of ["many", "sel", "one"]) { $("#" + k).hidden = k !== which; $("#mode-" + k).setAttribute("aria-selected", k === which); } $(".results").scrollTop = 0; if (which === "many" && chosen) { const i = tiles().indexOf(chosen); if (i >= room) grow(i + TILES / 2); } if (which === "many" && chosen) document.querySelector(`.thumb[data-n="${CSS.escape(chosen.name)}"]`)?.scrollIntoView({ block: "center" }); }
  let stepFrom = "many", fromNext = null, panelPicture = null;   // panelPicture(k): the open capture's picture to product k            // Newer/Older step through Captures, or through Selected when opened from there
  const stepList = () => stepFrom === "sel" && ticked.size ? selList() : tiles();
  function step() { const L = stepList(), i = chosen ? L.indexOf(chosen) : -1; $("#place").textContent = i >= 0 ? `${i + 1} of ${L.length}${stepFrom === "sel" && ticked.size ? " selected" : spot ? " here" : ""}` : ""; $("#before").disabled = i <= 0; $("#after").disabled = i < 0 || i >= L.length - 1;
    const sel = stepFrom === "sel" && ticked.size; $("#before").textContent = sel ? "‹ Previous" : "‹ Newer"; $("#after").textContent = sel ? "Next ›" : "Older ›"; }   // the selected ones are in the order they were selected, not in time
  $("#mode-many").onclick = () => mode("many"); $("#mode-sel").onclick = () => mode("sel"); $("#mode-one").onclick = () => mode("one"); mode("many");
  $("#tickview").onclick = () => mode("sel");
  for (const [id, d] of [["before", -1], ["after", 1]]) $("#" + id).onclick = () => stepBy(d);
  function stepBy(d) { const L = stepList(), c = chosen && L.includes(chosen) ? L[L.indexOf(chosen) + d] : L[0]; if (c) { fromNext = stepFrom; choose(c, !spot); } }
  function detail(c) {
    panelPicture = null; $("#detail").innerHTML = c ? panel(c, fixed) : ""; $("#nothing").hidden = !!c; step();
    const acts = c && $("#detail .actions");             // the buttons two by two: open, find on the map, add to dataset, add to order
    if (acts) { if (c.lon != null) { const fig = $("#detail figure.pics"); (fig || acts).insertAdjacentHTML("afterbegin", `<button type="button" class="locatebtn${fig ? " onpic" : ""}" id="locate" title="Locate: zoom the map to this capture" aria-label="Locate on the map"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg>${fig ? "" : " Locate"}</button>`); $("#locate").onclick = () => locate(c); } }
    if (c) { wirePanel($("#detail"), c, () => update(), () => isShow(view) ? detail(null) : choose(null)); wireSetMenu($("#detail"), [c.name]); }
    { const sx = acts && f.set && setOf(f.set); if (sx && sx.edit && sx.names.has(c.name)) {       /* a dataset of users shown that one may edit: the capture out of it */
      acts.insertAdjacentHTML("beforeend", `<button type="button" data-setout title="Take it out of the dataset ${esc(sx.name)}; the capture itself stays">Remove from this dataset</button>`);
      $("[data-setout]", acts).onclick = async () => { try { await api("sets/items", { id: sx.id, remove: [c.name] }); await loadSets(); choose(null); update(); } catch (e) { fail(e.message); } }; } }
    { const fig = c && $("#detail figure.pics"); if (fig && $("img", fig)) panelPicture = wirePicture(fig, c, fixed, productNow()); }
    const row = c && $("#detail .actions"); if (row) {                    // the open one in the selection or not: beside Add to basket (the actions two by two)
      const b = document.createElement("button"); b.type = "button"; b.className = "tickbtn"; const put = () => { const on = ticked.has(c.name); b.textContent = on ? "☑ Selected" : "☐ Select"; b.setAttribute("aria-pressed", String(on)); b.title = on ? "Take it out of the selection" : "Add it to the selection (with others: Only selected, Add to basket, To dataset)"; };
      put(); b.onclick = () => { ticked.has(c.name) ? ticked.delete(c.name) : ticked.add(c.name); ticks(); put(); if (view === "table") table.draw(); };
      const after = $("[data-order]", row) || row.firstElementChild; after.after(b);   /* Open | Add to basket, Select | Add to dataset, then ♡ Rate ⋯ */
    }
  }
  // to the capture on the map, with its outline lit for a moment: to see where it is
  let litTimer = 0;
  function locate(c) {
    if (view !== "map") setView("map"); const b = bounds([c]); if (b.isEmpty()) return;
    burst.close?.(); map.fitBounds(b, { padding: 90, maxZoom: 8, duration: matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : 1200 });
    clearTimeout(litTimer); overlay.set({ peek: c }); hover(c.name, true); litTimer = setTimeout(() => { overlay.set({ peek: null }); hover(c.name, false); }, 2600);
  }
  function choose(c, fly) {
    if (isShow(view)) return c && slides.jump(c);
    stepFrom = fromNext || "many"; fromNext = null; chosen = c; pinMark(c); if (!c && alone) isolate(false); overlay.set({ chosen: c, peek: null }); deselectShow(); if (extras().marksAway || alone) dots(); if (alone) outlines();
    map.getContainer().classList.toggle("haschosen", !!c); detail(c); burst.mark(c?.name); if (view === "table") { table.mark(); if (!c) hideSide("results", true); } else if (!c && sideAuto() && !hidden.results) hideSide("results", true, false);
    if (c) { explodeHid = false; hideSide("results", false); mode("one"); $("#one").scrollTop = 0; if (innerWidth <= 900 && $(".results").classList.contains("peek")) sheetTo("half"); if (fly) { const b = bounds([c]); if (!b.isEmpty()) map.fitBounds(b, { padding: 70, maxZoom: 8 }); } } else mode("many");
    document.querySelectorAll(".thumb").forEach(b => b.classList.toggle("on", c && b.dataset.n === c.name)); document.querySelectorAll(".selrow").forEach(b => b.classList.toggle("on", !!c && b.dataset.n === c.name));
    if (placed) address();
  }
  // the side bars can be hidden, so that the map gets the width; kept in this browser
  const hidden = { filters: false, results: false, ...read("sides", {}) }, box = $(".explorer");
  document.addEventListener("hypso:hides", function again() { if (!document.body.contains(box)) return document.removeEventListener("hypso:hides", again); update(); });
  let explodeHid = false;                         // the explode view closed the side bar for a while (not kept)
  // phones: the captures and details are a sheet at the bottom: peek (its tabs only), half, or full height
  const SHEETS = ["peek", "half", "full"];
  const PEEK = 58, sheetHeight = r => r.style.height ? parseFloat(r.style.height) : r.classList.contains("peek") ? PEEK : r.classList.contains("full") ? innerHeight - 64 : Math.round(innerHeight * 0.52);
  function sheetTo(to) { const r = $(".results"); if (!r) return; r.style.height = ""; SHEETS.forEach(k => r.classList.toggle(k, k === to)); $(".grabber")?.setAttribute("aria-expanded", String(to !== "peek")); sheetPad(); }
  /* a phone: the drawer covers the bottom of the map; the map's padding says how much, so that choosing, locating and fitting
     frame captures in the part above it. What the map shows now does not move when the drawer does. */
  function sheetPad() {
    const r = $(".results"); if (!r || map.isAway?.() || map.polarCtl?.side()) return; const bottom = innerWidth <= 900 && !isShow(view) ? Math.max(0, sheetHeight(r) - PEEK) : 0, now = map.getPadding();
    if (Math.abs((now.bottom || 0) - bottom) < 2) return; const W = map.getContainer().clientWidth, H = map.getContainer().clientHeight;
    const at = map.unproject([W / 2, Math.max(0, (H - bottom) / 2)]); map.setPadding({ top: 0, left: 0, right: 0, bottom }); if (Number.isFinite(at.lng) && Number.isFinite(at.lat)) map.jumpTo({ center: at });
  }
  addEventListener("resize", () => sheetPad());
  /* the grabber and the tabs row: a tap on the grabber goes peek, half, full (a tap on a tab picks it); dragging either sets any height, snapping near the ends */
  let dragged = false;
  $(".grabber").onclick = () => { if (dragged) { dragged = false; return; } const r = $(".results"), at = SHEETS.findIndex(k => r.classList.contains(k)); sheetTo(SHEETS[(at + 1) % 3]); };
  $(".results .modes").addEventListener("click", e => { if (dragged) { dragged = false; e.stopPropagation(); e.preventDefault(); } }, true);
  for (const handle of [$(".grabber"), $(".results .modes")]) handle.addEventListener("pointerdown", e => {
    if (innerWidth > 900 || e.button > 0) return; const r = $(".results"), g = e.currentTarget, y0 = e.clientY, h0 = r.offsetHeight, high = innerHeight - 64; let h = h0, held = false; dragged = false;
    const move = ev => { if (!dragged && Math.abs(ev.clientY - y0) < 8) return; if (!held) { held = true; g.setPointerCapture(ev.pointerId); r.style.transition = "none"; } dragged = true; h = Math.max(PEEK, Math.min(high, h0 + y0 - ev.clientY)); r.style.height = `${h}px`; if (r.classList.contains("peek") && h > PEEK + 20) { r.classList.remove("peek"); r.classList.add("half"); } };
    const up = () => { g.removeEventListener("pointermove", move); g.removeEventListener("pointerup", up); g.removeEventListener("pointercancel", up); r.style.transition = "";
      if (!dragged) return; if (h < PEEK + 50) sheetTo("peek"); else if (h > high - 50) sheetTo("full"); else { SHEETS.forEach(k => r.classList.toggle(k, k === "half")); r.style.height = `${h}px`; $(".grabber").setAttribute("aria-expanded", "true"); sheetPad(); } };
    g.addEventListener("pointermove", move); g.addEventListener("pointerup", up); g.addEventListener("pointercancel", up);
  });
  $(".results .modes").addEventListener("click", e => { if (innerWidth <= 900 && e.target.closest("[role=tab]") && $(".results").classList.contains("peek")) sheetTo("half"); });
  function hideSide(side, on, save = true) { hidden[side] = on; const keepIt = save && (view === "map" || view == null); box.classList.toggle("no-" + side, on); const b = $("#hide-" + side); b.classList.toggle("on", !on); b.setAttribute("aria-pressed", String(!on)); b.title = `${on ? "Show" : "Hide"} the ${side === "filters" ? "side bar of filters, view and places" : "captures and details"}`; if (keepIt) { try { localStorage.setItem("hypso.sides", JSON.stringify(hidden)); } catch { /* */ } } map.resize(); }
  function sideAuto() { return !!extras().sideAuto && (view === "map" || view == null); }   // the right side bar: open while a capture is selected, else closed (View, On the map)
  document.querySelectorAll('[data-show="sideAuto"]').forEach(i => i.addEventListener("change", () => { if (i.checked && !chosen) hideSide("results", true, false); }));
  document.querySelectorAll('[data-show="tickTint"], [data-show="tickLine"]').forEach(i => i.addEventListener("change", () => setTimeout(tickLook)));
  for (const side of ["filters", "results"]) { if (side === "results" && sideAuto() && !chosen) hideSide(side, true, false); else hideSide(side, hidden[side]); $("#hide-" + side).onclick = () => { if (side === "results") explodeHid = false; side === "filters" && innerWidth <= 900 ? setDrawer(!document.body.classList.contains("drawer")) : side === "results" && innerWidth <= 900 ? sheetTo("half") : hideSide(side, !hidden[side]); }; $(`[data-hide=${side}]`).onclick = () => { if (side === "results") explodeHid = false; if (innerWidth <= 900) return side === "filters" ? setDrawer(false) : sheetTo("peek"); hideSide(side, true); }; }   // a side bar opened or closed by hand stays so when the explode view closes
  // Deselect in the top bar: whenever something is chosen or opened on the map (a capture, a place's captures, the explode view
  // or its strip); it closes all of them at once
  function deselectShow() { const dz = $("#deselect"); if (!dz) return; const what = [chosen && "the capture", spot && "the captures here", (() => { try { return !burst.closed(); } catch { return false; } })() && "the explode view"].filter(Boolean); const hide = !what.length || isShow(view), title = what.length ? `Close ${what.join(", ")} (Esc)` : ""; if (dz.hidden !== hide) dz.hidden = hide; if (dz.title !== title) dz.title = title; const iz = $("#isolate"), ih = !chosen || view !== "map"; if (iz && iz.hidden !== ih) iz.hidden = ih; }   // only on a change: the observer below watches this button too
  function isolate(on) {
    alone = on; overlay.set({ alone: on }); map.getContainer().classList.toggle("alone", on); outlines(); dots(); deselectShow();
    const b = $("#isolate"); if (b) { b.setAttribute("aria-pressed", String(on)); b.title = on ? "Show the other captures again (I)" : "Only the open capture on the map: no other outlines, dots, pictures or explode view (I)"; }
  }
  $(".topbar > .grow").before($("#isolate"), $("#deselect")); { const g = document.createElement("span"); g.className = "pair selgrp"; g.setAttribute("role", "group"); g.setAttribute("aria-label", "Selection"); $("#selmode").before(g); g.append($("#selmode"), $("#onlyticked"), $("#untick")); }   /* at the end of the bar: the count and the view's tools stay together after the view buttons */
  $("#isolate").onclick = () => isolate(!alone);
  $("#onlyticked").onclick = () => { onlyTicked = !onlyTicked && ticked.size > 0; pick(); draw(); tickTools(); };
  $("#untick").onclick = () => { ticked.clear(); if (onlyTicked) { onlyTicked = false; pick(); draw(); } ticks(); if (view === "table") table.draw(); };
  window.addEventListener("keydown", function layerKey(e) { if (!document.body.contains(box)) return window.removeEventListener("keydown", layerKey); if ((e.key === "h" || e.key === "H") && !e.ctrlKey && !e.metaKey && !e.altKey && view === "map" && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && !document.querySelector("dialog[open]")) (map.toggleShown || map.toggleLayer)?.("captures");
    if ((e.key === "t" || e.key === "T") && !e.ctrlKey && !e.metaKey && !e.altKey && view === "map" && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && !document.querySelector("dialog[open]")) { const v = $('#viewpane [data-show="pointTip"]'); if (v) { v.checked = !v.checked; v.dispatchEvent(new Event("change", { bubbles: true })); map.layersButton?.(); } } });   // T: the name and picture when pointing, on or off   // H: the captures hidden or shown (the eye in the top bar)
  window.addEventListener("keydown", function iso(e) { if (!document.body.contains(box)) return window.removeEventListener("keydown", iso); if ((e.key === "i" || e.key === "I") && !e.ctrlKey && !e.metaKey && !e.altKey && chosen && view === "map" && !/^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement?.tagName) && !document.activeElement?.isContentEditable) isolate(!alone); });
  $("#deselect").onclick = () => { burst.close(); if (chosen) choose(null); closeSpot(); deselectShow(); };
  new MutationObserver(deselectShow).observe(box, { subtree: true, attributes: true, attributeFilter: ["hidden"] });
  deselectShow();
  window.addEventListener("keydown", function esc(e) { if (!document.body.contains(box)) return window.removeEventListener("keydown", esc); if (e.key === "Escape" && !e.closedSomething && burst.closed() && !drawn() && !$("#basket")?.open) {   /* one Escape, one thing closed */ if (line.cursor() != null) setCursor(null); else if (chosen) choose(null); else closeSpot(); } });
  window.addEventListener("keydown", function arrows(e) {   // through the captures of the open place; before the map moves by them
    if (!document.body.contains(box)) return window.removeEventListener("keydown", arrows, true);
    if (!spot || !["ArrowLeft", "ArrowRight"].includes(e.key) || e.ctrlKey || e.altKey || e.metaKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.closest?.(".timeline, .modes, .grip") || $("#basket")?.open) return;
    e.preventDefault(); e.stopPropagation(); stepBy(e.key === "ArrowRight" ? 1 : -1);
  }, true);
  // the width of the side bars: dragging their inner edge, or the arrow keys on it; kept in this browser
  const WIDTHS = { filters: 250, results: 360 }, widths = { ...WIDTHS, ...read("widths", {}) };
  const setWidth = (side, v, keep) => {
    const other = side === "filters" ? "results" : "filters", room = box.clientWidth - (hidden[other] ? 0 : widths[other]) - 320;
    widths[side] = Math.round(Math.max(170, Math.min(v, Math.max(170, room)))); box.style.setProperty("--w-" + side, widths[side] + "px"); if (keep) { try { localStorage.setItem("hypso.widths", JSON.stringify(widths)); } catch { /* */ } }
  };
  for (const [side, g] of [["filters", $(".grip.left")], ["results", $(".grip.right")]]) {
    const at = e => side === "filters" ? e.clientX - box.getBoundingClientRect().left : box.getBoundingClientRect().right - e.clientX;
    let off = null; setWidth(side, widths[side]);
    g.onpointerdown = e => { if (e.button) return; off = at(e) - widths[side]; g.setPointerCapture(e.pointerId); g.classList.add("on"); e.preventDefault(); };
    g.onpointermove = e => { if (off != null) setWidth(side, at(e) - off); };
    g.onpointerup = g.onpointercancel = () => { if (off == null) return; off = null; g.classList.remove("on"); setWidth(side, widths[side], true); map.resize(); };
    g.ondblclick = () => { setWidth(side, WIDTHS[side], true); map.resize(); };
    g.onkeydown = e => { const d = { ArrowLeft: -20, ArrowRight: 20 }[e.key]; if (!d) return; e.preventDefault(); e.stopPropagation(); setWidth(side, widths[side] + (side === "filters" ? d : -d), true); map.resize(); };
  }
  wireSetMenu($("#many"), () => ticked.size ? [...ticked].filter(n => state.byName.has(n)) : tiles().map(c => c.name)); wireSetMenu($("#sel"), () => [...ticked].filter(n => state.byName.has(n)));
  $("#tickall").onclick = () => { tiles().forEach(c => ticked.add(c.name)); ticks(); }; $("#ticknone").onclick = () => { ticked.clear(); ticks(); }; wireSetMenu($(".tools[data-for=table]"), () => table.picked().map(c => c.name)); const viewNow = viewLayout($("#viewpane"), () => { wireShow($("#viewpane"), outlines, null, dots); state.maps.forEach(m => { showExtras(m); showColours(m); showSpace(m); showMe(m, extras().me); }); dots(); outlines(); });
  wireShow($("#viewpane"), outlines, null, dots); viewNow(); groupRows($("aside.filters")); { const vp = $("#mosaicpane"), on = $("[data-satnowon]", vp), fill = () => { const v = satNowSet(); vp.querySelectorAll("[data-satnow]").forEach(x => { x.value = String(v[x.dataset.satnow]); }); vp.querySelectorAll("[data-satnowck]").forEach(x => { x.checked = !!v[x.dataset.satnowck]; }); vp.querySelectorAll("[data-satnowcol]").forEach(x => { x.value = v[x.dataset.satnowcol]; }); vp.querySelectorAll("[data-satnowck], [data-satnow=model], [data-satnow=side]").forEach(x => { x.disabled = v.look !== "3d" && !!((x.dataset.satnowck && x.dataset.satnowck !== "ground") || x.dataset.satnow === "model") || (x.dataset.satnow === "side" && !v.span); }); on.checked = !layersOff().has("satnow"); };
    vp.querySelectorAll("[data-satnow]").forEach(x => x.onchange = () => { const k = x.dataset.satnow; try { localStorage.setItem("hypso.satnow", JSON.stringify({ ...satNowSet(), [k]: k === "span" ? +x.value : x.value })); } catch { /* */ } map.satNowDraw?.(); fill(); });
    vp.querySelectorAll("[data-satnowck]").forEach(x => x.onchange = () => { try { localStorage.setItem("hypso.satnow", JSON.stringify({ ...satNowSet(), [x.dataset.satnowck]: x.checked })); } catch { /* */ } map.satNowDraw?.(); });
    const keepSat = (k, val) => { try { localStorage.setItem("hypso.satnow", JSON.stringify({ ...satNowSet(), [k]: val })); } catch { /* */ } map.satNowDraw?.(); };
    vp.querySelectorAll("[data-satnowcol]").forEach(x => x.oninput = () => keepSat(x.dataset.satnowcol, x.value)); $("[data-satnowreset]", vp).onclick = () => { keepSat("colour", "#f472b6"); keepSat("craft", "#ffffff"); fill(); };
    on.onchange = () => map.toggleLayer?.("satnow", on.checked); fill(); map.satNowFill = fill; }
  layerControl(map, () => { dense.soon(0); burst.close(); }); wireGoto($("#placespane"), map); outlines();
  // in full screen the gallery keeps a small bar of controls, shown while the mouse moves; Present: full screen and playing
  const fsbar = $(".fsbar"), stage = $(".mapbox"); let idle = 0;
  const fsSync = () => { $("[data-fs=gplay]", fsbar).textContent = $("#gplay").textContent; $(".fscount", fsbar).textContent = $("#gcount").textContent; };
  const awake = () => { stage.classList.remove("idle"); fsSync(); clearTimeout(idle); idle = setTimeout(() => document.fullscreenElement === stage && stage.classList.add("idle"), 2500); };
  fsbar.onclick = e => { const b = e.target.closest("[data-fs]"); if (!b) return; if (b.dataset.fs === "exit") document.exitFullscreen(); else $("#" + b.dataset.fs).click(); setTimeout(fsSync, 50); awake(); };
  stage.addEventListener("mousemove", awake); stage.addEventListener("touchstart", awake, { passive: true }); document.addEventListener("fullscreenchange", () => { if (document.fullscreenElement === stage) awake(); else { stage.classList.remove("idle", "presenting"); clearTimeout(idle); } });
  $("#present").onclick = () => stage.requestFullscreen().then(() => { stage.classList.add("presenting"); if ($("#gplay").textContent !== "❚❚") $("#gplay").click(); awake(); }).catch(() => {});
  const full = $("#full"); full.hidden = !box.requestFullscreen; full.onclick = () => document.fullscreenElement ? document.exitFullscreen() : (isShow(view) ? $(".mapbox") : box).requestFullscreen().catch(() => {});
  box.onfullscreenchange = () => { fsButton(full, !!document.fullscreenElement); map.resize(); };
  const ring = $("#ring"); ring.value = severalNow(); ring.onchange = () => { try { localStorage.setItem("hypso.ring", JSON.stringify(ring.value)); } catch { /* */ } burst.close(); setUnder(null); overlay.hoverRgb = ring.value === "hover"; overlay.draw(); };
  const af = $("#autofit"); af.checked = read("autofit", false); af.onchange = e => { e.stopPropagation(); try { localStorage.setItem("hypso.autofit", JSON.stringify(af.checked)); } catch { /* */ } if (af.checked) fitShown(true); };
  function fitShown(move) { const b = bounds(tiles()); if (!b.isEmpty()) map.fitBounds(b, { padding: 60, maxZoom: 7, animate: move, duration: 900 }); }
  $("#fitall").onclick = () => fitShown(true);
  $("#viewreset").onclick = () => { if (chosen) choose(null); const b = bounds(tiles()); if (!b.isEmpty()) map.fitBounds(b, { padding: 60, maxZoom: 7, bearing: 0, pitch: 0, duration: 900 }); };   // TODO 154
  form.oninput = () => update(); form.onsubmit = e => { e.preventDefault(); update(true); };
  // Region: a box to find a country or sea among the many, and the chosen ones as chips above the list
  { const d = $(".regpick"), q = d && $(".findin", d), chips = d && $(".regchips", d);
    const chipsNow = () => { const h = [...d.querySelectorAll("input[name=region]:checked")].map(i => `<span class="qchip">${esc(i.value)}<button type="button" data-reg="${esc(i.value)}" aria-label="Remove ${esc(i.value)}">×</button></span>`).join(""); if (chips.innerHTML !== h) chips.innerHTML = h; };
    if (d) {
      q.addEventListener("input", e => { e.stopPropagation(); const w = q.value.trim().toLowerCase(); for (const l of d.querySelectorAll("label.check")) l.hidden = !!w && !l.textContent.toLowerCase().includes(w); });
      q.addEventListener("change", e => e.stopPropagation());   /* its own change (on leaving it) is no filter, and would redraw the chips under a click */
      q.addEventListener("keydown", e => { if (e.key === "Enter") { e.preventDefault(); const l = [...d.querySelectorAll("label.check")].filter(x => !x.hidden); if (l.length === 1) l[0].querySelector("input").click(); } });
      chips.onclick = e => { const b = e.target.closest("[data-reg]"); if (!b) return; const i = [...d.querySelectorAll("input[name=region]")].find(x => x.value === b.dataset.reg); if (i) { i.checked = false; update(); chipsNow(); } };
      d.addEventListener("change", chipsNow); chipsNow(); } }
  $("#show").onclick = () => { setDrawer(false); sheetTo("half"); };
  $("#clear").onclick = () => { delete f.bbox; delete f.atsite; delete f.set; delete f.mine; form.querySelectorAll("input,select").forEach(i => i.type === "checkbox" ? i.checked = false : i.value = i.name === "corrupt" ? CORRUPT : ""); form.querySelectorAll(".regpick label.check").forEach(l => { l.hidden = false; }); $(".regchips") && ($(".regchips").innerHTML = ""); update(true); };
  wireGlobe($("#globe"), () => map); { const ss = $("#shapesel"), isG = () => !!(map?.isGlobe ?? read("globe", true)), sync = () => { if (!document.body.contains(ss)) return; const p = map?.polarCtl?.side(); ss.value = p ? (p > 0 ? "npolar" : "spolar") : isG() ? "globe" : "flat"; };
    sync(); addEventListener("hypso-globe", sync); ss.onchange = () => { const v = ss.value; if (v.endsWith("polar")) return polarView(map).on(v === "npolar"); map.polarCtl?.off(); if ((v === "globe") !== isG()) $("#globe").click(); sync(); };
    polarView(map); const p = read("polar", ""); if (p && isG()) map.once("idle", () => polarView(map).on(p === "n")); }   // Shape: a menu of the shapes (the globe button it drives is hidden); the polar view kept
  for (const d of document.querySelectorAll(".gsettings, .moremenu")) document.addEventListener("click", function out(e) { if (!document.body.contains(d)) return document.removeEventListener("click", out); if (d.open && !d.contains(e.target)) d.open = false; });
  $(".moremenu #csv").addEventListener("click", () => { $(".moremenu").open = false; });
  // the left side bar: Filters, or View (the view options, which were over the map); kept in this browser
  const PANES = { set: "#setbox", filters: "#filterform", view: "#viewpane", places: "#placespane", mosaic: "#mosaicpane" };   /* set: the dataset of users shown (its tab only then) */   // the gallery's and the radio's settings: sections of View
  // Fold all, in each tab's head row (Filters: beside Fit and Clear; the others get a head of their own): all of its sections shut
  // when any is open, else all open. Alt- or Shift-click on a section's heading does the same, as that section goes.
  const FOLD_ICONS = { shut: '<path d="M7 4l5 5 5-5M7 20l5-5 5 5"/>', open: '<path d="M7 9l5-5 5 5M7 15l5 5 5-5"/>' }, TAB_NAMES = { set: "Dataset", view: "Look", places: "Places", mosaic: "Tools" };
  const sections = pane => [...pane.querySelectorAll("details")].filter(d => !d.parentElement.closest("details") && !d.closest(".barmenu, .moremenu") && !d.hidden && !inHidden(d, pane));
  const inHidden = (d, pane) => { for (let e = d.parentElement; e && e !== pane; e = e.parentElement) if (e.hidden) return true; return false; };
  const foldIcon = pane => { const b = $(".foldall", pane); if (!b) return; const l = sections(pane), shut = l.some(d => d.open); b.hidden = l.length < 2; const w = `${shut ? "Fold" : "Unfold"} all sections (or Alt-click a heading)`; b.title = w; b.setAttribute("aria-label", w); b.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${FOLD_ICONS[shut ? "shut" : "open"]}</svg>`; };
  for (const [k, s] of Object.entries(PANES)) {
    const pane = $(s); if (!pane) continue;
    if (!$(".foldall", pane)) pane.insertAdjacentHTML("afterbegin", `<div class="row panehead"><b>${TAB_NAMES[k] || ""}</b><button type="button" class="foldall"></button></div>`);
    $(".foldall", pane).onclick = () => { const l = sections(pane), shut = l.some(d => d.open); for (const d of l) d.open = !shut; foldIcon(pane); };
    pane.addEventListener("toggle", () => foldIcon(pane), true);
    pane.addEventListener("click", e => { const sum = e.target.closest("summary"), d = sum?.parentElement; if (!sum || !(e.altKey || e.shiftKey) || !sections(pane).includes(d)) return; e.preventDefault(); const open = !d.open; for (const x of sections(pane)) x.open = open; foldIcon(pane); });
    foldIcon(pane);
  }
  /* TODO 154: how far each tab of the left side bar was scrolled, kept in this browser; back there when the tab is shown again */
  const sideScroll = $("aside.filters"), scrolled = () => read("exploreScroll", {}) || {}; let tabNow = null, scrollWait = 0;
  sideScroll.addEventListener("scroll", () => { clearTimeout(scrollWait); scrollWait = setTimeout(() => { if (tabNow) try { localStorage.setItem("hypso.exploreScroll", JSON.stringify({ ...scrolled(), [tabNow]: Math.round(sideScroll.scrollTop) })); } catch { /* */ } }, 250); }, { passive: true });
  const leftTab = (k, keep = true) => { if (k === "set" && !(f.set && setOf(f.set))) k = "filters"; for (const t in PANES) { $("#left-" + t).setAttribute("aria-selected", t === k); $(PANES[t]).hidden = t !== k; } if (keep) try { localStorage.setItem("hypso.leftTab", JSON.stringify(k)); } catch { /* */ }
    if (tabNow !== k) { tabNow = k; sideScroll.scrollTop = scrolled()[k] || 0; } };
  for (const t in PANES) $("#left-" + t).onclick = () => leftTab(t); leftTab(read("leftTab", "filters") in PANES ? read("leftTab", "filters") : "filters", false);
  $("#left-set").hidden = !(f.set && setOf(f.set)); openSetTab = () => { if (narrow()) setDrawer(true); else if ($(".explorer")?.classList.contains("no-filters")) $("#hide-filters")?.click(); leftTab("set", false); $("aside.filters").scrollTop = 0; };   /* the yellow bar's Dataset settings */

  // the sections of the side panes fold, and stay as they were left
  for (const d of document.querySelectorAll(".sidepane [data-fold]")) d.open = read("fold." + d.dataset.fold, !d.hasAttribute("data-shut")); wireFolds($("#viewpane")); wireFolds($("#mosaicpane")); wireFolds($("#placespane")); $("#filterform").querySelectorAll("details.fsec").forEach(d => { d.open = !!d.dataset.active || read("fold." + d.dataset.fold, true); }); wireFolds($("#filterform"));
  wireBase(map);
  $("#colour").onchange = e => { try { localStorage.setItem("hypso.extras", JSON.stringify({ ...extras(), outlineColour: null, shadeColour: null })); } catch { /* */ } fillColours($("#viewpane .viewshow")); setColour(map, e.target.value); };   // instead of a colour of one's own
  $("#box").onclick = () => { const b = map.getBounds(); f.bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(3)).join(","); update(); };
  // Playing. With a cursor in the timeline (a click sets it): capture by capture in time, each brought to the front on the map.
  // Without: the chosen period moves through time.
  let playDir = 0, atCapture = null;
  const speed = $("#tspeed"); speed.value = ["0.5", "1", "2", "4", "10"].includes(read("playSpeed", "1")) ? read("playSpeed", "1") : "1";
  const stop = () => { clearInterval(timer); timer = null; playDir = 0; if ($("#play")) { $("#play").textContent = "▶"; $("#tback").textContent = "◀"; } };
  // what Play moves, said by the switch (not by whether a cursor is set): captures one by one, or the chosen period (greyed
  // out without one); loop: from the start again at the end
  const playMode = $("#tmode"), playLoop = $("#tloop"), hasPeriod = () => span.from != null || span.to != null;
  playMode.value = read("playMode", "captures") === "period" ? "period" : "captures"; playLoop.checked = read("playLoop", false) === true;
  const keepPlay = (k, v) => { try { localStorage.setItem("hypso." + k, JSON.stringify(v)); } catch { /* */ } };
  function playModeUi() { const p = playMode.querySelector('[value="period"]'); if (!p) return; p.disabled = !hasPeriod(); p.textContent = hasPeriod() ? "Period" : "Period (choose one)"; if (!hasPeriod() && playMode.value === "period") playMode.value = "captures";
    $("#play").title = playMode.value === "period" ? "Play: the chosen period moves through time" : "Play: capture by capture in time, from the cursor or from the start"; }
  playMode.onchange = () => { stop(); keepPlay("playMode", playMode.value); playModeUi(); playMode.blur(); }; playLoop.onchange = () => { keepPlay("playLoop", playLoop.checked); playLoop.blur(); };
  const inView = $("#tinview"); inView.checked = read("playInView", true) !== false; inView.onchange = () => { try { localStorage.setItem("hypso.playInView", JSON.stringify(inView.checked)); } catch { /* */ } inView.blur(); };
  const inTime = () => tiles().filter(c => Number.isFinite(c.ms) && (!inView.checked || view !== "map" || overlay.inView(c))).sort((a, b) => a.ms - b.ms);   // in view: those the map shows now
  function toCapture(c) {
    atCapture = c; line.cursor(c.ms, `${stamp(c).slice(0, 16)} ${place(c)}`.slice(0, 60)); overlay.set({ peeks: [c], peek: c }); burst.enlarge(new Set([c.name]));
    document.querySelectorAll("#list .thumb").forEach(b => b.classList.toggle("hi", b.dataset.n === c.name)); document.querySelectorAll(".tableview tr[data-row]").forEach(t => t.classList.toggle("hi", t.dataset.row === c.name));
    const i = tiles().indexOf(c); if (i >= room) grow(i + TILES / 2); document.querySelector("#list .thumb.hi")?.scrollIntoView({ block: "nearest" });
    if (c.lon != null && view === "map" && (map.getZoom() < 3.5 || !map.getBounds().contains([c.lon, c.lat]))) { const b = bounds([c]); if (!b.isEmpty()) map.fitBounds(b, { padding: 90, maxZoom: Math.max(5, Math.min(7, map.getZoom())), duration: Math.min(900, 900 / +speed.value) }); }
  }
  function stepTime(d) {                       // to the next capture before or after the cursor; false at the end
    if (spot?.time) closeSpot(); const L = inTime(); if (!L.length) return false; const t = line.cursor(); let c;   // the list of one day gives way to all
    if (t == null) c = d > 0 ? L[0] : L[L.length - 1]; else { const i = atCapture && atCapture.ms === t ? L.indexOf(atCapture) : -1; c = i >= 0 ? L[i + d] : d > 0 ? L.find(x => x.ms > t) : [...L].reverse().find(x => x.ms < t); }
    if (!c) return false; toCapture(c); return true;
  }
  function playTime(d) {
    const same = playDir === d; stop(); if (same) return; playDir = d; $(d > 0 ? "#play" : "#tback").textContent = "❚❚"; if (!stepTime(d)) return stop();
    timer = setInterval(() => { if (!document.body.contains(line.el)) return clearInterval(timer); if (document.hidden || stepTime(d)) return; if (playLoop.checked) { atCapture = null; line.cursor(null); if (stepTime(d)) return; } stop(); }, 1400 / +speed.value);
  }
  speed.onchange = () => { try { localStorage.setItem("hypso.playSpeed", JSON.stringify(speed.value)); } catch { /* */ } const d = playDir; if (d) { stop(); playTime(d); } };
  function setCursor(t) { stop(); atCapture = null; line.cursor(t); if (t == null) { overlay.set({ peeks: [], peek: null }); burst.enlarge(new Set()); document.querySelectorAll(".thumb.hi, tr.hi").forEach(b => b.classList.remove("hi")); } }
  $("#tprev").onclick = () => { stop(); stepTime(-1); }; $("#tnext").onclick = () => { stop(); stepTime(1); }; $("#tback").onclick = () => playTime(-1); $("#tstop").onclick = () => setCursor(null);
  $("#play").onclick = e => {
    if (playMode.value !== "period" || !hasPeriod() || playDir) return playTime(1);
    if (timer) return stop(); setCursor(null);
    e.target.textContent = "❚❚"; line.startPlay();
    timer = setInterval(() => { if (!document.body.contains(line.el)) return clearInterval(timer); if (line.step()) return; if (playLoop.checked) line.restart(); else stop(); }, 120 / Math.min(4, +speed.value));
  };
  playModeUi();
  $("#alltime").onclick = () => { setCursor(null); line.reset(); }; $("#tin").onclick = () => line.zoom(0.5); $("#tout").onclick = () => line.zoom(2); $("#tfit").onclick = () => line.fit(); $("#stfit").onclick = () => spotLine.fit(); $("#stin").onclick = () => spotLine.zoom(0.5); $("#stout").onclick = () => spotLine.zoom(2);
  const showTime = (on, keep = view === "map" || view == null) => {
    $(".time").hidden = !on; box.classList.toggle("time-on", on); const tb = $("#timetoggle"); tb.classList.toggle("on", on); tb.setAttribute("aria-pressed", String(on)); if (!on) stop(); if (keep) { try { localStorage.setItem("hypso.timeline", JSON.stringify(on)); } catch { /* */ } }
    const iso = t => new Date(t).toISOString().slice(0, 10); const period = span.from != null || span.to != null; $(".tdot", tb).hidden = on || !period; tb.title = (on ? "Hide the timeline" : "Show the timeline") + (period ? ` (period chosen: ${span.from != null ? iso(span.from) : "…"} to ${span.to != null ? iso(span.to) : "…"})` : "");   // a chosen period still holds while hidden: a dot says so
  };
  fitTopbar($(".topbar"));
  $("#timetoggle").onclick = () => showTime($(".time").hidden); showTime(read("timeline", true) !== false);
  const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false });
  for (const layer of ["fp-fill", "point", "pins"]) {
    map.on("mousemove", layer, e => { const c = state.byName.get(e.features[0].properties.name); if (alone && chosen && c !== chosen) { map.getCanvas().style.cursor = ""; return popup.remove(); } map.getCanvas().style.cursor = "pointer"; if (!extras().pointTip) return popup.remove(); const k = productNow(), pic = k === "l1c" ? (c.hasImages ? { k, src: url(c, "images/thumb.webp") } : null) : pictureOf(c, k, fixed);   /* the product chosen above the map, else its RGB, said */
      popup.setLngLat(e.lngLat).setHTML(`<b>${heading(c)}</b><br>${esc(c.name)}${pic ? `<br><span class="tippic${pic.missing ? " lacks" : ""}"><img alt="" width="120" src="${pic.k === "l1c" ? url(c, "images/thumb.webp") : pic.src}">${pic.missing ? `<span class="lackmark">No ${esc(productName(pic.missing))}</span>` : ""}</span>` : ""}`).addTo(map); });
    map.on("mouseleave", layer, () => { map.getCanvas().style.cursor = ""; popup.remove(); });
  }
  // calibration and validation sites: which are shown, and a list to jump to one
  if (state.sites.length) {
    const all = [...new Set(state.sites.map(x => x.network))].sort(), off = new Set(read("sitesOff", [])), count = new Map(); for (const c of state.captures) for (const x of c.sites) count.set(x.name, (count.get(x.name) || 0) + 1);
    const apply = () => { const on = all.filter(n => !off.has(n)); map.setLayoutProperty("sites", "visibility", on.length ? "visible" : "none"); map.setFilter("sites", ["in", ["get", "network"], ["literal", on]]); try { localStorage.setItem("hypso.sitesOff", JSON.stringify([...off])); } catch { /* */ } };
    const sb = $(".sitebox"); sb.innerHTML = `<div class="vgroup"><p class="vsubhead" title="The networks of cal/val sites drawn on the map">Show on the map</p>${all.map(n => `<label class="check"><input type="checkbox" data-net="${esc(n)}" ${off.has(n) ? "" : "checked"}> <span class="badge ${netClass(n)}">${esc(n)}</span></label>`).join("")}</div>
      <div class="vgroup placegroup"><p class="vsubhead" title="A click on a site goes there; the number is the captures with a matchup at it">Go to a site</p><label class="check" title="Only the sites on the map as it is now; the list follows the map"><input type="checkbox" class="mineview" ${read("mineInView", false) ? "checked" : ""}> In view only</label><input type="search" placeholder="Find a site" aria-label="Find a site by name or place"><ul></ul></div>`;
    const ul = $("ul", sb), find = $("input[type=search]", sb), inView = $(".mineview", sb), fill = () => { const q = find.value.toLowerCase(), vb = inView.checked ? map.getBounds() : null, list = state.sites.filter(x => !off.has(x.network) && (!vb || vb.contains([x.lon, x.lat])) && (x.name.replace(/_/g, " ") + " " + (x.place || "") + " " + x.network).toLowerCase().includes(q)).sort((a, b) => a.name < b.name ? -1 : 1); ul.innerHTML = list.map(x => { const n = count.get(x.name) || 0; return `<li class="placerow"><span class="sw badge ${netClass(x.network)}" title="${esc(x.network)}"></span><button type="button" class="pname" data-jump="${state.sites.indexOf(x)}" title="Go there"><b>${esc(x.name.replace(/_/g, " "))}</b><small class="mute">${esc(x.place || x.network)}</small></button>${n ? `<button type="button" class="small count" data-only="${esc(x.name)}" title="Captures with a matchup at this site (a click: only those)">${n}</button>` : ""}</li>`; }).join("") || `<li class="mute small">No site ${inView.checked ? "in view" : ""}${inView.checked && q ? " " : ""}${q ? "matches that" : ""}.</li>`; };
    sb.filter = fill; map.on("moveend", () => { if (inView.checked && document.body.contains(sb)) fill(); });
    sb.addEventListener("change", e => { if (!e.target.matches(".mineview")) return; try { localStorage.setItem("hypso.mineInView", JSON.stringify(e.target.checked)); } catch { /* */ } document.querySelectorAll(".minelist, .sitebox, .targetbox").forEach(x => { const c = $(".mineview", x); if (c) c.checked = e.target.checked; x.filter?.(); }); });   // one In view only for pins, regions and sites
    sb.oninput = e => { const n = e.target.dataset.net; if (n) { e.target.checked ? off.delete(n) : off.add(n); apply(); } fill(); };
    sb.onclick = e => { const b = e.target.closest("button"); if (!b) return; const menu = $("details.sites"); if (b.dataset.jump != null) { const x = state.sites[b.dataset.jump]; map.flyTo({ center: [x.lon, x.lat], zoom: Math.max(6.5, map.getZoom()) }); tipAt(x); if (menu) menu.open = innerWidth > 900 && menu.open; } else if (b.dataset.only) { const x = state.sites.find(v => v.name === b.dataset.only); f.atsite = x.name; update(); map.flyTo({ center: [x.lon, x.lat], zoom: Math.max(6, map.getZoom()) }); mode("many"); } };
    const tip = new maplibregl.Popup({ closeButton: true, offset: 8 });
    const tipAt = x => tip.setLngLat([x.lon, x.lat]).setHTML(`<b>${esc(x.network)}</b><br>${esc(x.name.replace(/_/g, " "))}<br>${esc(x.place || "")}`).addTo(map);
    fill(); apply();
    document.addEventListener("click", function out(e) { const m = $("details.sites"); if (!m) return document.removeEventListener("click", out); if (m.open && !m.contains(e.target) && !m.closest(".sidepane")) m.open = false; });
  }
  // capture targets of the last days (Places): from the captures on the HYPSO servers; the count shows their captures here
  { const tb = $(".targetbox"); if (tb) { wireTargets(map, tb, name => { $("#q").value = name; update(true); });
    tb.addEventListener("change", e => { if (!e.target.matches(".mineview")) return; try { localStorage.setItem("hypso.mineInView", JSON.stringify(e.target.checked)); } catch { /* */ } document.querySelectorAll(".minelist, .sitebox, .targetbox").forEach(x => { const c = $(".mineview", x); if (c) c.checked = e.target.checked; x.filter?.(); }); }); } }
  const opened = () => { if (explodeHid && ringed.closed()) { explodeHid = false; hideSide("results", false, false); } somethingOpen = !ringed.closed() || !strip.closed(); if (ringed.closed()) othersOff = null; outlines(); box.classList.toggle("stripped", !strip.closed()); };
  const ringed = explodeView(map, { choose: c => choose(c, false), hover, isTicked: n => ticked.has(n),
    tick: (caps, range) => { if (caps.length === 1) return tick(caps[0], range && tiles().includes(caps[0])); const all = caps.every(c => ticked.has(c.name)); for (const c of caps) all ? ticked.delete(c.name) : ticked.add(c.name); ticks(); }, toggled: () => { opened(); exploded = !ringed.closed(); dots(); },
    hoverMany: l => { if (l && byTouch()) return; overlay.set({ peeks: l ? l.slice(0, 60) : [], peek: null }); map.getContainer().classList.toggle("pointing", !!l); const names = new Set((l || []).map(c => c.name)); document.querySelectorAll("#list .thumb").forEach(b => b.classList.toggle("hi", names.has(b.dataset.n))); },
    others: v => { if (v !== undefined) { othersOff = v; outlines(); } return onlyOpen(); },
    level: names => { levelNames = names; outlines(); },
    opened: l => { if (spot && !spot.time) { spot.only = l ? new Set(l.map(c => c.name)) : null; spotPick(); drawList(); step(); } } }), strip = galleryStrip(map, { choose: c => choose(c, false), hover, toggled: () => opened(), picture: c => productNow() !== "l1c" && hasPicture(c, productNow()) ? pictureUrl(c, productNow(), fixed) : "" });
  const each = f => { f(ringed); f(strip); }, burst = { open: (...a) => { each(x => x.close()); openNames = (a[1] || []).map(c => c.name); (severalNow() === "gallery" ? strip : ringed).open(...a); }, close: () => each(x => x.close()), refresh: () => each(x => x.refresh()), enlarge: n => each(x => x.enlarge(n)), mark: n => each(x => x.mark(n)), closed: () => ringed.closed() && strip.closed(), locked: () => ringed.locked() };
  // RGB under the mouse (several at a place: "RGB under the mouse"): the newest capture under the pointer shows its RGB, one at a
  // time; a click chooses that one. Nothing opens; the other ways and views are not touched.
  let under = null, underFrame = 0;
  const hovering = () => view === "map" && severalNow() === "hover" && !map.placing && extras().pins !== "always" && !capsOff();   /* pins only: the pin's own tip */
  const setUnder = c => { if (c === under) return; if (under) hover(under.name, false); under = c; if (c) hover(c.name, true); document.querySelectorAll("#list .thumb").forEach(b => b.classList.toggle("hi", !!c && b.dataset.n === c.name)); };
  overlay.hoverRgb = severalNow() === "hover";
  map.on("mousemove", e => { if (!hovering()) return; cancelAnimationFrame(underFrame); underFrame = requestAnimationFrame(() => setUnder(map.getZoom() >= 2.5 ? capturesAt(alone && chosen ? [chosen] : shown, e.lngLat)[0] || null : null)); });
  map.getCanvas().addEventListener("mouseleave", () => { cancelAnimationFrame(underFrame); if (hovering()) setUnder(null); });
  // Shift and a drag: tick all the captures whose centre is in the box (instead of zooming to it)
  let boxedAt = 0, selMode = false; map.boxZoom.disable();
  // Select (map view): clicks and taps add or take out, a drag selects a box; dragging no longer moves the map (zoom, the arrow buttons and two fingers do)
  const selectMode = on => { selMode = on; map.getContainer().classList.toggle("selecting", on); on ? map.dragPan.disable() : map.dragPan.enable(); const b = $("#selmode"); if (b) { b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
    const bar = map.getContainer().querySelector(".minebar");   // while on, how it works, in the bar drawing a place uses
    if (on) { const h = mineBar(map, `<b>Select</b><span class="mute small">Drag: add all in the box. Alt (⌥) and drag: take them out. Click: add or take out one. Esc ends.</span><button type="button" data-no>Done</button>`); h.dataset.sel = "1"; $("[data-no]", h).onclick = () => selectMode(false); }
    else if (bar?.dataset.sel) mineBar(map, null); };
  $("#selmode").onclick = () => selectMode(!selMode);
  window.addEventListener("keydown", function selEsc(e) { if (!document.body.contains(box)) return window.removeEventListener("keydown", selEsc); if (e.key === "Escape" && selMode) selectMode(false); });
  map.getCanvasContainer().addEventListener("pointerdown", e => {
    if (!(e.shiftKey || selMode) || !e.isPrimary || e.button !== 0 || view !== "map" || map.placing) return; e.preventDefault(); e.stopPropagation(); map.dragPan.disable();
    const mb = map.getContainer(), r0 = mb.getBoundingClientRect(),   /* the map itself: its canvas container has no height */ x0 = e.clientX - r0.left, y0 = e.clientY - r0.top, el = document.createElement("div"); el.className = "tickbox"; mb.append(el);
    const at = ev => [Math.max(0, Math.min(r0.width, ev.clientX - r0.left)), Math.max(0, Math.min(r0.height, ev.clientY - r0.top))];
    const move = ev => { const [x, y] = at(ev); el.classList.toggle("out", ev.altKey); Object.assign(el.style, { left: `${Math.min(x, x0)}px`, top: `${Math.min(y, y0)}px`, width: `${Math.abs(x - x0)}px`, height: `${Math.abs(y - y0)}px` }); };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); el.remove(); if (!selMode) map.dragPan.enable(); const [x, y] = at(ev);
      if (Math.abs(x - x0) < 4 && Math.abs(y - y0) < 4) return;   // no drag: a Shift click (ticks one)
      boxedAt = performance.now(); const [a, b, c, d] = [Math.min(x, x0), Math.max(x, x0), Math.min(y, y0), Math.max(y, y0)], ctr = map.getCenter(), far = 90 * D2R_;
      const inBox = shown.filter(k => { if (k.lon == null) return false; const p = map.project([k.lon, k.lat]); return p.x >= a && p.x <= b && p.y >= c && p.y <= d && (!map.getProjection?.()?.type?.includes?.("globe") || angDist(ctr.lat, ctr.lng, k.lat, k.lon) < far); });   // on the globe: only the near side
      const on = !(ev.altKey || e.altKey); for (const k of inBox) on ? ticked.add(k.name) : ticked.delete(k.name); ticks();   // a drag adds; with Alt (Option) it takes out
    };
    window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
  }, true);
  map.on("click", async e => {                // one capture: choose it; several: explode view
    if (view !== "map" || map.placing || performance.now() - boxedAt < 400 || capsOff()) return;
    if (alone && chosen) return;               /* Isolate (I): clicks on the map choose, tick or explode nothing; I or the button ends it */
    const kept = !ringed.closed();   /* captures hidden (Layers): nothing to click */   // an open explode view is held until dismissed (the gallery strip closes as before)
    if (!kept) { burst.close(); closeSpot(); }
    const here = map.queryRenderedFeatures(e.point, { layers: ["cluster", "cluster-count", "point"] }), group = here.find(f => f.properties.cluster_id != null), mod = selMode || (e.originalEvent && (e.originalEvent.ctrlKey || e.originalEvent.metaKey || e.originalEvent.shiftKey));
    if (group && mod) { const leaves = (await map.getSource("pt").getClusterLeaves(group.properties.cluster_id, 1e5, 0)).map(f => f.properties.name), on = !leaves.every(n => ticked.has(n)); for (const n of leaves) on ? ticked.add(n) : ticked.delete(n); return ticks(); }   // Ctrl/Cmd or Shift on a cluster: tick (or untick) all in it
    if (group) {
      const src = map.getSource("pt"), all = (await src.getClusterLeaves(group.properties.cluster_id, 1e5, 0)).map(f => state.byName.get(f.properties.name)).sort((a, b) => b.ms - a.ms);
      const b = bounds(all.filter(c => c.lon != null)), centres = all.map(c => [c.lon, c.lat]), near = centres.every(q => Math.hypot(q[0] - centres[0][0], q[1] - centres[0][1]) < 1.5);
      if (near || map.getZoom() >= 5) many(new maplibregl.LngLat(...group.geometry.coordinates), all);
      else { let z; try { z = await src.getClusterExpansionZoom(group.properties.cluster_id); } catch { z = map.getZoom() + 2; } map.easeTo({ center: group.geometry.coordinates, zoom: z + 0.5 }); side(new maplibregl.LngLat(...group.geometry.coordinates), all, null, true); }
      return;
    }
    const pinsOn = map.getLayoutProperty("pins", "visibility") === "visible", pinHit = pinsOn ? map.queryRenderedFeatures([[e.point.x - 7, e.point.y - 7], [e.point.x + 7, e.point.y + 7]], { layers: ["pins"] }).map(f => state.byName.get(f.properties.name)).filter(Boolean).sort((a, b) => b.ms - a.ms) : [];
    const at = map.getZoom() >= 2.5 && extras().pins !== "always" ? capturesAt(shown, e.lngLat) : [], dot = here.find(f => f.layer.id === "point"), list = [...new Set([...pinHit, ...(dot ? [state.byName.get(dot.properties.name)] : []), ...at])];
    if (mod) { const c = under && list.includes(under) ? under : list[0]; if (c) { ticked.has(c.name) ? ticked.delete(c.name) : ticked.add(c.name); lastTick = c.name; ticks(); } return; }   // Ctrl/Cmd or Shift: tick or untick the one under the pointer
    if (severalNow() === "hover") { const c = under || list[0]; if (c) choose(c, false); return; }     // the one whose RGB is shown
    if (kept && !list.length) { burst.close(); closeSpot(); return; }   // a click on empty map dismisses the explode view
    if (kept && list.length === 1) { choose(list[0], false); return; }   // one capture: chosen, the explode view stays open
    if (list.length > 1) many(e.lngLat, list, dot ? null : () => capturesAt(shown, e.lngLat)); else if (list.length) choose(list[0], false);
  });
  // map, table and gallery of the same captures
  const table = tableView({ el: $(".tableview"), sort, list: () => shown, chosen: () => chosen, choose: c => choose(c, false), changed: () => address(), point: (n, on) => hover(n, on, "table"), picked: ticked, onPick: () => ticks() });
  const slides = slideView({ map, overlay, dataset: fixed, stage: $(".mapbox"), list: () => shown, product: k => { $("#product").value = k; useProduct(k); syncProduct(); }, onSlide: c => { chosen = c; detail(c); document.querySelectorAll(".thumb").forEach(b => b.classList.toggle("on", b.dataset.n === c.name)); } });
  { const sec = $(".gsec[data-tab=radio]"), here = $(".radiohere"); if (sec && here) { here.append(...sec.children); sec.remove(); } }
  { const on = $("#radioon"); if (on) { on.checked = read("radioOn", false); on.onchange = () => {   /* the radio: hidden unless chosen in the gallery's Settings */
      try { localStorage.setItem("hypso.radioOn", JSON.stringify(on.checked)); } catch { /* */ } const sec = $("#radiopane"); sec.hidden = !on.checked; foldIcon($("#viewpane"));
      const r = $("#gradioset"); if (!on.checked && r && r.value !== "off") { r.value = "off"; r.dispatchEvent(new Event("change", { bubbles: true })); } if (on.checked) sec.scrollIntoView({ block: "nearest" }); }; } }
  for (const here of document.querySelectorAll(".gsethere")) { const sec = $(`.gsecs .gsec[data-tab=${here.dataset.tab}]`); if (sec) { sec.removeAttribute("role"); here.append(sec); } }   // the settings of the gallery and the satellite view: the first sections of View
  $(".gsecs")?.remove();
  // a tool's ⚙ opens its own section in Tools (and the Layers menu's shortcuts their home): the side bar, the tab, the section
  // opened and scrolled to, and the row lit for a moment
  goSetting = (tab, sel) => { if (narrow()) setDrawer(true); else if (box.classList.contains("no-filters")) $("#hide-filters")?.click(); leftTab(tab); const at = typeof sel === "string" ? $(sel) : sel; if (!at) return; const el = at.matches("input, select") ? at.closest("label, .vrow") || at : at;
    for (let d = el.matches("details") ? el : el.closest("details"); d; d = d.parentElement?.closest("details")) d.open = true; requestAnimationFrame(() => { el.scrollIntoView({ block: el.matches("details, .galtools") ? "start" : "center" }); if (!el.matches("details, .galtools")) { el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); } }); };
  $("#tsetbtn").onclick = () => goSetting("mosaic", 'details[data-fold="view-timeline"]');   // the timeline's settings: Tools, Timeline
  $("#gsetbtn").onclick = () => goSetting("mosaic", ".galtools");   // the gallery's settings: Tools, Gallery
  map.goSetting = goSetting;
  /* Find a setting: every row of Captures, Look and Tools by its name, with where it is (tab › section › group); a click goes there */
  const SET_TABS = [["filters", ".filterform", "Captures"], ["view", "#viewpane", "Look"], ["mosaic", "#mosaicpane", "Tools"]];
  const setIndex = () => SET_TABS.flatMap(([tab, sel, tname]) => [...document.querySelectorAll(`aside.filters ${sel} :is(label.check, .vrow, label[for])`)].filter(el => !el.closest(".setfind, .regpick, .sitebox, .minelist") && !(el.matches("label[for]") && el.closest(".vrow"))).map(el => {
    const name = (el.matches(".vrow") ? el.querySelector(":scope > span")?.textContent : [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(" ")).replace(/\s+/g, " ").trim();
    const sec = el.closest("details")?.querySelector(":scope > summary")?.childNodes[0]?.textContent.trim(), grp = el.closest(".vgroup")?.querySelector(".vsubhead")?.textContent.trim();
    const parent = el.matches(".sub") ? (() => { let x = el.previousElementSibling; while (x && x.matches(".sub")) x = x.previousElementSibling; return x && x.matches("label.check, .vrow") ? (x.matches(".vrow") ? x.querySelector(":scope > span")?.textContent : [...x.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(" ")).trim() : ""; })() : "";
    return { el, tab, name: parent ? `${parent}: ${name}` : name, where: [tname, sec, grp].filter(Boolean).join(" › "), hay: [name, parent, sec, grp, el.title, el.querySelector("[title]")?.title].join(" ").toLowerCase() };
  })).filter(r => r.name);
  document.querySelectorAll("aside.filters .setfind").forEach(f => { const inp = $("input", f), out = $(".setfound", f);
    const show = () => { const words = inp.value.toLowerCase().split(/\s+/).filter(Boolean); if (!words.length) { out.hidden = true; out.innerHTML = ""; return; }
      const hits = setIndex().filter(r => words.every(w => r.hay.includes(w))).sort((a, b) => (b.name.toLowerCase().startsWith(words[0]) - a.name.toLowerCase().startsWith(words[0]))).slice(0, 12);
      out.hidden = false; out.innerHTML = hits.length ? hits.map((r, i) => `<button type="button" role="listitem" data-hit="${i}"><b>${esc(r.name)}</b><span>${esc(r.where)}</span></button>`).join("") : `<p class="mute small">No setting called that. Try another word.</p>`;
      out.onclick = e => { const b = e.target.closest("[data-hit]"); if (!b) return; const r = hits[+b.dataset.hit]; inp.value = ""; out.hidden = true; out.innerHTML = ""; goSetting(r.tab, r.el); }; };
    inp.addEventListener("input", show); inp.addEventListener("keydown", e => { if (e.key === "Escape") { inp.value = ""; show(); } if (e.key === "Enter") $("[data-hit]", out)?.click(); }); });   // for the Layers menu (maps.js)
  function setView(v) {
    if (v === view) return; const before = view; burst.close(); if (spot) closeSpot(false); clearTimeout(peekTimer); overlay.set({ peek: null, peeks: [] }); if (isShow(before)) slides.leave(); stop();
    view = v; box.dataset.view = isShow(v) ? "show" : v; box.toggleAttribute("data-sat", v === "sat"); Object.assign(EXTRAS, isShow(v) ? { key: "extrasShow", hidden: "outlinesHiddenShow" } : { key: "extras", hidden: "outlinesHidden" });
    wireShow($("#viewpane"), outlines, null, dots); viewNow(); ready(map).then(() => { if (!state.maps.includes(map)) return; showExtras(map); showColours(map); showSpace(map); showNight(map); showMe(map, extras().me); dots(); outlines(); });
    document.querySelectorAll("[data-view].on, .views button").forEach(b => { if (b.parentElement.classList.contains("views")) { b.classList.toggle("on", b.dataset.view === v); b.setAttribute("aria-pressed", String(b.dataset.view === v)); } });
    document.querySelectorAll(".tools").forEach(t => { t.hidden = !t.dataset.for.split(" ").includes(isShow(v) ? "show" : v); });
    { const sb = $("#selmode"); if (sb) { if (v !== "map" && sb.getAttribute("aria-pressed") === "true") sb.click(); sb.hidden = v !== "map"; } }   // Select: the map view only
    $("#gsetpane").hidden = !isShow(v); $("#radiopane").hidden = !read("radioOn", false); foldIcon($("#viewpane")); $(".tableview").hidden = v !== "table"; $(".slide").hidden = !isShow(v); map.away(v === "table"); if (v !== "table") sheetPad();
    const kept = { filters: false, results: false, ...read("sides", {}) };   // the gallery gets the whole width, the table the right side bar too
    hideSide("filters", isShow(v) ? (isShow(before) ? hidden.filters : true) : kept.filters);   // between the gallery and the satellite view the left side bar stays as it is (its settings)
    if (v === "map" && extras().sideAuto) hideSide("results", !chosen, false); else hideSide("results", isShow(v) || (v === "table" && !chosen) || (v === "map" && kept.results));
    map.setLayoutProperty("fp-fill", "visibility", isShow(v) ? "none" : "visible"); dots();
    showTime(v === "map" && read("timeline", true) !== false, false);
    outlines(); if (before) { address(); draw(); } if (isShow(v) && before) slides.enter(chosen, v === "sat");
    if (!isShow(v) && chosen) { overlay.set({ chosen }); if (isShow(before)) { detail(chosen); const b = bounds([chosen]); if (v === "map" && !b.isEmpty()) map.fitBounds(b, { padding: 70, maxZoom: 8, animate: false }); } if (v === "table") table.mark(true); }
  }
  document.querySelectorAll(".views [data-view]").forEach(b => b.onclick = () => setView(b.dataset.view));
  useProduct(productNow()); setView(start);
  { const ok = startAt.length >= 3 && startAt.slice(0, 3).every(Number.isFinite) && Math.abs(startAt[0]) <= 90;   // a link with a position: there, not fitted to the captures
    update(!ok); if (ok) map.jumpTo({ center: [startAt[1], startAt[0]], zoom: startAt[2], bearing: startAt[3] || 0, pitch: startAt[4] || 0 });
    const c = startOpen && all.find(x => x.name === startOpen); if (c) choose(c, !ok);
    placed = true; address(); map.on("moveend", () => { if (view === "map") address(); }); }
  $("#copylink").onclick = async () => { address(); await copyText(location.href); const b = $("#copylink"); b.classList.add("done"); b.title = "Link copied"; setTimeout(() => { b.classList.remove("done"); b.title = "Copy a link to what is shown: the filters or dataset, the map's position and the opened capture"; }, 1500); };
  const toPlace = id => { const p = mineOf(id); if (p) ready(map).then(() => p.geometry.type === "Point" ? map.flyTo({ center: p.geometry.coordinates, zoom: Math.max(5, map.getZoom()) }) : map.fitBounds(placeBounds(p), { padding: 60, maxZoom: 9 })); };
  state.usePlace = id => { f.mine = String(id); update(); toPlace(id); };
  $("#minepick").onchange = e => { const v = e.target.value; if (v) state.usePlace(v); else { delete f.mine; update(); } }; mine.after = () => { if (f.mine && !mineOf(f.mine)) { delete f.mine; update(); } else fillMinePick(); }; if (f.mine) toPlace(f.mine);
  if (showing && mineOf(showing)) { $("#left-places").click(); if ($(".explorer")?.classList.contains("no-filters")) $("#hide-filters")?.click(); const go = () => { const l = [...document.querySelectorAll("#placespane .minelist")].find(b => b.open && b.redraw); if (!l) return setTimeout(go, 100); document.querySelectorAll("#placespane .minelist").forEach(b => b.open(showing)); toPlace(showing); }; go(); }
  if (find && state.byName.has(find)) { const c = state.byName.get(find); if (!shown.includes(c)) { $("#corrupt").value = "100"; update(); } if (shown.includes(c)) choose(c, true); } if (isShow(view)) slides.enter(null, view === "sat");
}
/* the side bar's groups (a .vsubhead and the rows after it, up to the next heading or the section's reset): one card each,
   so a heading reads as the name of the rows under it, not as a row itself */
function groupRows(root) {
  for (const h of [...root.querySelectorAll(".vsubhead")]) {
    if (h.parentElement.classList.contains("vgroup")) continue;
    const g = document.createElement("div"); g.className = "vgroup"; h.before(g);
    let n = h; while (n && !(n !== h && n.matches?.(".vsubhead, .sreset"))) { const next = n.nextSibling; g.append(n); n = next; }
  }
}
