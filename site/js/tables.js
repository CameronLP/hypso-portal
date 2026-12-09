// HYPSO Data Portal, tables.js: table columns, CSV, the view menus and layout, the table view.
import { $, METHODS, addAllButton, levelOf, basket, basketable, esc, filesOf, hideOf, localTime, orderId, page, percent, place, rateOf, rates, read, size, stamp, state } from "./core.js";
import { saveText } from "./basket.js";
import { EXTRAS, EXTRA_DEFAULTS, kept } from "./maps.js";
import { provOf } from "./explore.js";
// ---------------------------------------------------------------- list: all captures as a table, sortable, and as CSV
export const factOf = (c, k) => state.facts[c.name]?.composition?.[k];
// columns in the order chosen (dragging their heads), kept in this browser
const columnsInOrder = () => { const o = read("colOrder", []), at = k => { const i = o.indexOf(k[0]); return i < 0 ? 1000 + COLUMNS.indexOf(k) : i; }; return [...COLUMNS].sort((a, b) => at(a) - at(b)); };
const resetColumns = () => { for (const k of ["columns", "colOrder"]) localStorage.removeItem("hypso." + k); };
export const COLUMNS = [                             // key, title, value (number, string or null), how it is shown, shown at first
  ["name", "Granule", c => c.name, null, true], ["place", "Place", place, null, true], ["time", "UTC time", c => stamp(c).slice(0, 19), null, true], ["local", "Local time", c => localTime(c).slice(0, 19), null, false],
  ["satellite", "Satellite", c => c.satellite, null, true], ["target", "Target", c => c.target, null, false], ["sites", "Matchup sites", c => c.sites.map(s => s.network + ": " + s.name.replace(/_/g, " ")).join("; "), null, true], ["datasets", "Datasets", c => c.datasets.map(d => d.dataset).filter(d => d !== "_library").join("; "), null, false],
  ["processed", "Processed", c => c.processed ? "yes" : "no", null, true], ["level", "Level", c => levelOf(c), null, true], ["rating", "Rating", c => rateOf(c.name)?.[0] ?? null, v => v.toFixed(1) + " ★", true], ["ratings", "Ratings", c => rateOf(c.name)?.[1] ?? null, null, false], ["hiddenq", "Hidden", c => { const h = hideOf(c.name); return h ? (h.everyone ? "for everyone" : "by you") + (h.reason ? ": " + h.reason : "") : null; }, null, false], ["fav", "♥", c => rates.favs.has(c.name) ? "♥" : null, null, true], ["matchups", "Matchups", c => c.matchups, null, true], ["lat", "Latitude", c => c.lat, v => v.toFixed(3), false], ["lon", "Longitude", c => c.lon, v => v.toFixed(3), false],
  ["clear", "Water", c => factOf(c, "clear_water"), percent, true], ["usable", "Water usable", c => state.facts[c.name]?.usable, percent, false], ["cloud", "Cloud", c => factOf(c, "cloud") ?? c.cloud, percent, true], ["land", "Land", c => factOf(c, "land") ?? c.land, percent, false], ["saturated", "Saturated", c => factOf(c, "saturated") ?? c.saturated, percent, false], ["corrupted", "Corrupted", c => factOf(c, "corrupted") ?? c.corrupted, percent, true],
  ["sun", "Sun zenith", c => c.solar_zenith, v => v.toFixed(1) + "°", true], ["view", "View zenith", c => c.sensor_zenith, v => v.toFixed(1) + "°", true], ["georef", "Georeferencing", c => c.georeferencing, null, false],
  ["chl", "Chl-a median (mg m⁻³)", c => state.facts[c.name]?.water?.chlor_a_yoc?.median, v => +v.toPrecision(3), false], ["tsm", "TSM median (g m⁻³)", c => state.facts[c.name]?.water?.tsm_yoc?.median, v => +v.toPrecision(3), false], ["aod", "AOD 560 median", c => state.facts[c.name]?.water?.aod_560?.median, v => +v.toPrecision(3), false],
  ["calibration", "Calibration", c => provOf(c, "calibration").join(", "), null, false], ["package", "hypso-package", c => provOf(c, "package").join(", "), null, false], ["vocsmart", "OC-SMART version", c => provOf(c, "ocsmart").join(", "), null, false], ["masking", "Masking", c => provOf(c, "masking").join("; "), null, false], ["profile", "Profile", c => provOf(c, "profile").join(", "), null, false], ["processedon", "Processed on", c => provOf(c, "processed")[0] || "", null, false],
  ["levels", "Levels", c => [...c.levels].sort().join(" "), null, false], ["methods", "Methods", c => [...c.methods].map(m => METHODS[m] || m).sort().join(", "), null, false], ["files", "Files", c => c.files.length, null, false], ["bytes", "Size", c => c.processed ? filesOf(c).reduce((n, p) => n + p.size, 0) : null, size, true],
];
export const blank = v => v == null || v === "" || (typeof v === "number" && !isFinite(v));
function sorted(list, key, down) {            // what has no value is last, whichever the direction
  const col = COLUMNS.find(k => k[0] === key) || COLUMNS[2], cmp = new Intl.Collator("en", { numeric: true }).compare;
  return list.map(c => [col[2](c), c]).sort(([a, x], [b, y]) => blank(a) || blank(b) ? blank(a) - blank(b) || y.ms - x.ms : ((typeof a === "number" && typeof b === "number" ? a - b : cmp(String(a), String(b))) * (down ? -1 : 1)) || y.ms - x.ms).map(x => x[1]);
}
function toCsv(list) {
  const cell = v => { if (blank(v)) return ""; if (typeof v === "number") return String(v); v = String(v); if (/^[=+@\t\r-]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  return [COLUMNS.map(k => cell(k[1])), ...list.map(c => COLUMNS.map(k => cell(k[2](c))))].map(r => r.join(",")).join("\r\n") + "\r\n";
}
const csvName = list => `hypso_captures_${orderId(list.map(c => c.name))}.csv`;
export function saveCsv(list) { if (state.may === "view") return; saveText(csvName(list), "\ufeff" + toCsv(list)); }
// the buttons of the explorer's top bar: an icon, and a label that goes when the bar is too narrow for all of them (fitTopbar)
const ICO = d => `<svg class="ico" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
export const TB = { present: ICO('<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M10.5 8.2l4.5 2.3-4.5 2.3z"/><path d="M8 21h8M12 17v4"/>'), sat: ICO('<path d="M9.5 9.5l5 5"/><rect x="10" y="4" width="5" height="9" rx="1" transform="rotate(45 12.5 8.5)"/><path d="M4 14l3 3M2.5 17.5l4 4M14 20a6 6 0 0 0 6-6"/>'), layers: ICO('<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>'), product: ICO('<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 1.6-2.1-.5-1.3.3-2.4 1.7-2.4H18a3 3 0 0 0 3-3c0-5-4-8.5-9-8.5z"/><circle cx="7.5" cy="11.5" r="1.2"/><circle cx="9.8" cy="7.3" r="1.2"/><circle cx="14.8" cy="7.3" r="1.2"/>'), tools: ICO('<path d="M3 5h18l-7 8v6l-4 2v-8z"/>'), side: ICO('<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M9.5 4v16M5.5 8.5h1.5M5.5 11.5h1.5"/>'), map: ICO('<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>'), table: ICO('<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M3 10h18M3 15h18M9 5v14"/>'),
  show: ICO('<rect x="3" y="5" width="18" height="14" rx="1"/><circle cx="15.5" cy="9.5" r="1.5"/><path d="m3 17 5-5 4 4 2-2 7 6"/>'), time: ICO('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>'), list: ICO('<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>'),
  cols: ICO('<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M9 4v16M15 4v16"/>'), eye: ICO('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'), eyeoff: ICO('<path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.4 3.3M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7c1.9 0 3.6-.6 5-1.5M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/>'), csv: ICO('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>') };
export const tbl = (icon, label) => `${icon}<span class="tl">${label}</span>`;
Object.assign(TB, { info: ICO('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>'), find: ICO('<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>'), saved: ICO('<path d="M6 3h12v18l-6-4-6 4z"/>'), queue: ICO('<path d="M3 6h11M3 12h11M3 18h7"/><path d="M16 14v6l5-3z"/>'), pin: ICO('<path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2"/>') });
export const MODES = [["map", "Map"], ["table", "Table"], ["show", "Gallery"], ["sat", "Satellite"]];
// the station's name in the radio bar: scrolling slowly back and forth when longer than its room
export function radioScroll(el) {
  const a = el && $(".rname", el), t = a && $(".rtext", a); if (!t) return;
  if (!el.watched) { el.watched = true; new ResizeObserver(() => requestAnimationFrame(() => radioScroll(el))).observe(el); }
  const over = t.scrollWidth - a.clientWidth; a.classList.toggle("scroll", over > 4); a.style.setProperty("--over", `${Math.max(0, over)}px`); a.style.setProperty("--dur", `${(4 + over / 22).toFixed(1)}s`);
}
// icons only when the labels would not fit on one line: checked when the bar changes size or what it shows
/* Explore's View, by thing: Captures (how they show; their look folded under Style), Pictures (the rarer options folded), Map (the
   grid's rows only with the grid, the globe's only on the globe). A dot on a section's heading when one of its settings is not the
   usual, and a reset for that section. The rows come from showParts, shared with the other maps; here they are only moved. */
const XKEY = { pins: "pins", dense: "dense", density: "density", lineop: "outlineOpacity", strength: "shadeStrength", heatop: "heatOpacity", rgbmost: "rgbMost", focus: "focus", air: "air" };
const keysIn = el => { const ks = new Set(); for (const i of el.querySelectorAll("input, select")) { const d = i.dataset; if (d.show) ks.add(d.show); else if (d.zmark) ks.add(d.zmark); else if (d.colour) ks.add(d.colour); else for (const a in XKEY) if (a in d) ks.add(XKEY[a]); } return ks; };
export function viewLayout(pane, rewire) {
  const v = $(".viewshow", pane); if (!v) return () => {};
  const sec = k => $(`details[data-fold="${k}"]`, v), row = el => el && el.closest("label, .vrow");
  const sub = (key, title) => { const d = document.createElement("details"); d.className = "vsub"; d.dataset.fold = key; d.setAttribute("data-shut", ""); d.innerHTML = `<summary>${title}</summary>`; return d; };
  const main = sec("view-main"), caps = sec("view-captures"), pics = sec("view-pictures"), mapS = sec("view-map");
  if (main && caps) {
    $("summary", main).textContent = "Captures";
    const style = sub("view-capstyle", "Style: outlines, shading, dots, heatmap");
    main.append(...[row($("[data-pins]", caps)), row($('[data-show="tip"]', caps)), style].filter(Boolean));
    style.append(...[...caps.children].filter(x => x.tagName !== "SUMMARY")); caps.remove();
  }
  if (pics && main) main.after(pics);   // Captures, Pictures, then the map
  if (pics) { const more = sub("view-picmore", "More picture options"); more.append(...[row($("[data-focus]", pics)), row($('[data-show="noOverlap"]', pics)), row($("[data-rgbmost]", pics))].filter(Boolean)); pics.append(more); }
  if (mapS) {
    for (const q of ["[data-density]", '[data-show="gridText"]']) row($(q, mapS))?.classList.add("forgrid");
    for (const q of ['[data-show="space"]', '[data-show="sun"]', "[data-air]"]) row($(q, mapS))?.classList.add("forglobe");
  }
  const tops = [...v.children].filter(d => d.matches("details.vsec"));
  for (const d of tops) if (keysIn(d).size) { const b = document.createElement("button"); b.type = "button"; b.className = "small sreset"; b.textContent = "Reset this section"; b.hidden = true; d.append(b); $("summary", d).insertAdjacentHTML("beforeend", '<i class="chdot" hidden title="Changed from the usual"></i>'); }
  const changed = k => { if (k === "outlines") return !!read(EXTRAS.hidden, false); const x = kept(); return k in x && JSON.stringify(x[k]) !== JSON.stringify(EXTRA_DEFAULTS[k]); };
  const now = () => {
    const grid = !!$('[data-show="grid"]', v)?.checked, globe = read("globe", true) !== false;
    v.querySelectorAll(".forgrid").forEach(r => { r.hidden = !grid; }); v.querySelectorAll(".forglobe").forEach(r => { r.hidden = !globe; });
    for (const d of tops) { const b = $(".sreset", d); if (!b) continue; const on = [...keysIn(d)].some(changed); b.hidden = !on; $(".chdot", d).hidden = !on; }
  };
  v.addEventListener("click", e => {
    const b = e.target.closest(".sreset");
    if (b) { const ks = keysIn(b.closest("details")), x = read(EXTRAS.key, null) ?? read("extras", {}); for (const k of ks) delete x[k];
      try { localStorage.setItem("hypso." + EXTRAS.key, JSON.stringify(x)); if (ks.has("outlines")) localStorage.removeItem("hypso." + EXTRAS.hidden); } catch { /* */ } rewire(); }
    setTimeout(now);
  });
  v.addEventListener("change", () => setTimeout(now)); v.addEventListener("input", () => setTimeout(now));
  $("#globe")?.addEventListener("click", () => setTimeout(now));
  return now;
}
/* at the narrowest (topbar.narrow) the view buttons show only the current one; it opens the others below it */
function viewMenu(bar) {
  const v = $(".views", bar); if (!v || v.dataset.menu) return; v.dataset.menu = 1;
  const shut = () => { v.classList.remove("open"); for (const b of v.children) b.style.top = ""; };
  v.addEventListener("click", e => { const b = e.target.closest("button"); if (!b || !bar.classList.contains("narrow")) return;
    if (!v.classList.contains("open")) { if (!b.classList.contains("on")) return; e.stopImmediatePropagation(); v.classList.add("open"); let k = 1; for (const x of v.children) if (!x.classList.contains("on")) x.style.top = `${k++ * 100}%`; return; }
    if (b.classList.contains("on")) e.stopImmediatePropagation(); shut(); }, true);
  document.addEventListener("click", e => { if (v.classList.contains("open") && !v.contains(e.target)) shut(); });
  document.addEventListener("keydown", e => { if (e.key === "Escape" && v.classList.contains("open")) shut(); });
}
export function fitTopbar(bar) {
  if (!bar) return;
  /* narrower in steps while the bar wraps: compact (no text beside the icons), then tight (the product menu as its icon only) */
  const wraps = () => { const kids = [...bar.children].filter(e => e.offsetParent && e.offsetHeight), top = kids.map(e => e.offsetTop), row = Math.min(...kids.map(e => e.offsetHeight)); return top.length > 0 && (Math.max(...top) - Math.min(...top) > 8 || kids.some(e => e.offsetHeight > row * 1.6)); };
  const check = () => { if ($(".views.open", bar)) return; bar.classList.remove("compact", "tight", "narrow"); if (!wraps()) return; bar.classList.add("compact"); if (!wraps()) return; bar.classList.add("tight"); if (wraps() && $(".views", bar)) bar.classList.add("narrow"); };
  viewMenu(bar);
  new ResizeObserver(check).observe(bar); new MutationObserver(check).observe(bar, { subtree: true, attributes: true, attributeFilter: ["hidden"], childList: true, characterData: true }); check();
}
// the table of the explorer
// column widths of any table, set by dragging the right edge of a column's head; kept in the browser per kind of table and column name
// (a table's kind: what it is, e.g. "explore", or its columns); double-click on the edge: back to fitting its contents
const COLW_MIN = 40;
export function colResize(tab, kind) {
  if (!tab || !tab.tHead || !tab.tHead.rows.length) return;
  const id = "w" + [...kind].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) >>> 0, 7).toString(36), ths = [...tab.tHead.rows[tab.tHead.rows.length - 1].cells];
  const name = th => (th.dataset.key || (th.querySelector("button")?.firstChild?.textContent ?? th.textContent)).trim(), store = w => { try { localStorage.setItem("hypso.colWidths", JSON.stringify(w)); } catch { /* */ } };
  tab.dataset.colw = id;
  const apply = () => {
    const w = read("colWidths", {}); let css = document.getElementById("colw-" + id); if (!css) { css = document.createElement("style"); css.id = "colw-" + id; document.head.appendChild(css); }
    css.textContent = ths.map((th, i) => { const px = w[kind + "|" + name(th)]; return px ? `table[data-colw="${id}"] > * > tr > :nth-child(${i + 1}) { width:${px}px; min-width:${px}px; max-width:${px}px; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }` : ""; }).join("\n");
  };
  ths.forEach(th => {
    if (th.classList.contains("pickcol") || !name(th) || th.querySelector(".colgrip")) return;
    const key = kind + "|" + name(th), g = document.createElement("span"); g.className = "colgrip"; g.title = "Drag to make the column wider or narrower; double-click: fit"; th.appendChild(g);
    g.onpointerdown = e => {
      e.preventDefault(); e.stopPropagation(); const drag = th.draggable; th.draggable = false; g.setPointerCapture(e.pointerId);
      const x0 = e.clientX, w0 = th.getBoundingClientRect().width, w = read("colWidths", {});
      g.onpointermove = m => { w[key] = Math.max(COLW_MIN, Math.round(w0 + m.clientX - x0)); store(w); apply(); };
      g.onpointerup = () => { g.onpointermove = g.onpointerup = null; th.draggable = drag; };
    };
    g.onclick = e => e.stopPropagation();
    g.ondblclick = e => { e.stopPropagation(); const w = read("colWidths", {}); delete w[key]; store(w); apply(); };
  });
  apply();
}
export function tableView({ el, sort, list, chosen, choose, changed, point = () => {}, picked = new Set(), onPick = () => {} }) {   // picked: the ticked captures, shared with the map and its list
  const saved = read("columns", null), on = new Set(Array.isArray(saved) ? saved : COLUMNS.filter(k => k[4]).map(k => k[0])); on.add("name");
  const tab = $("table", el), t = { key: COLUMNS.some(k => k[0] === sort.key) ? sort.key : "time", room: 200 }; t.down = sort.dir ? sort.dir === "down" : t.key === "time"; let found = [], last = null;
  t.picked = () => found.filter(c => picked.has(c.name));
  let over = null; const at = n => { if (n === over) return; if (over) point(over, false); over = n; if (n) point(n, true); };   // a row pointed at: its tile and outline too
  tab.addEventListener("mouseover", e => at(e.target.closest("tr[data-row]")?.dataset.row || null)); tab.addEventListener("mouseleave", () => at(null));
  t.mark = scroll => { tab.querySelectorAll("tr[data-row]").forEach(r => r.classList.toggle("chosen", r.dataset.row === chosen()?.name)); if (scroll) $("tr.chosen", tab)?.scrollIntoView({ block: "center" }); };
  t.draw = () => {
    const cols = columnsInOrder().filter(k => on.has(k[0])); found = sorted(list(), t.key, t.down);
    const was = [el.scrollTop, el.scrollLeft]; const here = new Set(found.map(c => c.name)); /* the selection stays when filtered out */
    tab.innerHTML = `<thead><tr><th class="pickcol"><input type="checkbox" id="pickall" aria-label="Select all" title="Select all ${found.length}"></th>${cols.map(k => `<th draggable="true" data-key="${k[0]}" title="Drag to move the column" aria-sort="${k[0] === t.key ? (t.down ? "descending" : "ascending") : "none"}"><button type="button" data-sort="${k[0]}">${esc(k[1])}<i>${k[0] === t.key ? (t.down ? "▼" : "▲") : ""}</i></button></th>`).join("")}</tr></thead>
      <tbody>${found.slice(0, t.room).map(c => `<tr data-row="${esc(c.name)}" class="${basket.items.has(c.name) ? "ordered" : ""}"><td class="pickcol"><input type="checkbox" data-pick="${esc(c.name)}" aria-label="Select ${esc(c.name)}" ${picked.has(c.name) ? "checked" : ""}></td>${cols.map(k => { const v = k[2](c), x = blank(v) ? "" : k[3] ? k[3](v) : v; return `<td class="${typeof v === "number" ? "n" : ""}"${x !== "" && typeof v !== "number" ? ` title="${esc(x)}"` : ""}>${k[0] === "name" ? `<a href="#/captures/${encodeURIComponent(c.name)}">${esc(x)}</a>${basket.items.has(c.name) ? ` <span class="tag">in order</span>` : ""}` : esc(x)}</td>`; }).join("")}</tr>`).join("")}</tbody>${found.length > t.room ? `<tfoot><tr><td colspan="${cols.length + 1}"><button type="button" id="more">Show ${Math.min(500, found.length - t.room)} more of ${found.length - t.room}</button></td></tr></tfoot>` : ""}`;
    [el.scrollTop, el.scrollLeft] = was; t.mark(); tools();
    let dragged = null; tab.querySelectorAll("th[data-key]").forEach(th => {     // moving a column: drag its head onto another
      th.ondragstart = e => { dragged = th.dataset.key; e.dataTransfer.effectAllowed = "move"; th.classList.add("dragging"); }; th.ondragend = () => th.classList.remove("dragging");
      th.ondragover = e => { if (dragged && dragged !== th.dataset.key) { e.preventDefault(); th.classList.add("dropon"); } }; th.ondragleave = () => th.classList.remove("dropon");
      th.ondrop = e => { e.preventDefault(); th.classList.remove("dropon"); if (!dragged || dragged === th.dataset.key) return; const o = columnsInOrder().map(k => k[0]); o.splice(o.indexOf(dragged), 1); o.splice(o.indexOf(th.dataset.key), 0, dragged); try { localStorage.setItem("hypso.colOrder", JSON.stringify(o)); } catch { /* */ } dragged = null; t.draw(); };
    }); colResize(tab, "explore"); const more = $("#more", tab); if (more) more.onclick = () => { t.room += 500; t.draw(); };
  };
  function tools() {                          // act on what is ticked; the CSV on all when nothing is
    onPick(); const p = t.picked(), all = $("#pickall", tab); $("#tcount").innerHTML = p.length ? `${p.length} of ${found.length}<span class="tw"> selected</span>` : `${found.length}<span class="tw"> capture${found.length === 1 ? "" : "s"}</span>`;   /* .tw: words left out when the bar is tight */
    all.checked = p.length > 0 && p.length === found.length; all.indeterminate = p.length > 0 && p.length < found.length;
    addAllButton($("#tadd"), p, () => t.draw()); if (!p.length) { $("#tadd").textContent = "Add to basket"; $("#tadd").title = "Select captures first"; } else if (!p.some(basketable)) $("#tadd").title = "None of these can go in the basket";
    $("#tcsv").disabled = !found.length; $("#tcsv").innerHTML = tbl(TB.csv, p.length ? `CSV (${p.length})` : "CSV"); const m = $(".tools[data-for=table] .setmenu"); if (m) m.hidden = !p.length;
  }
  tab.onclick = e => {
    const pick = e.target.closest("[data-pick]");
    if (pick) {                               // with shift: all between this and the one before
      const rows = [...tab.querySelectorAll("[data-pick]")], i = rows.indexOf(pick), k = rows.findIndex(x => x.dataset.pick === last), range = e.shiftKey && k >= 0 ? rows.slice(Math.min(i, k), Math.max(i, k) + 1) : [pick];
      for (const x of range) { x.checked = pick.checked; pick.checked ? picked.add(x.dataset.pick) : picked.delete(x.dataset.pick); } last = pick.dataset.pick; return tools();
    }
    if (e.target.id === "pickall") { picked.clear(); if (e.target.checked) found.forEach(c => picked.add(c.name)); return t.draw(); }
    const b = e.target.closest("[data-sort]"), r = e.target.closest("tr[data-row]");
    if (b) { const k = b.dataset.sort; if (k === t.key) t.down = !t.down; else { t.key = k; const v = found.map(COLUMNS.find(x => x[0] === k)[2]).find(x => !blank(x)); t.down = typeof v === "number" || k === "time" || k === "local"; } t.draw(); changed(); $(`[data-sort="${k}"]`, tab).focus({ preventScroll: true }); }
    else if (r && !e.target.closest("a, input")) choose(state.byName.get(r.dataset.row));
  };
  $("#tcsv").onclick = () => { const p = t.picked(); saveCsv(p.length ? p : found); };
  page.querySelectorAll("[data-colreset]").forEach(b => b.onclick = () => { resetColumns(); on.clear(); COLUMNS.filter(k => k[4]).forEach(k => on.add(k[0])); on.add("name"); page.querySelectorAll("[data-col]").forEach(i => { i.checked = on.has(i.dataset.col); }); t.draw(); });
  page.querySelectorAll("[data-col]").forEach(i => { i.checked = on.has(i.dataset.col); i.onchange = () => { i.checked ? on.add(i.dataset.col) : on.delete(i.dataset.col); try { localStorage.setItem("hypso.columns", JSON.stringify([...on])); } catch { /* */ } t.draw(); }; });
  return t;
}
