// HYPSO Data Portal, core.js: the shared base: small helpers ($, esc, dates), the shared state, loading the catalog, the API, permissions (may...), ratings, hiding, the basket store. Imports nothing, so it runs first.

export const $ = (sel, el = document) => el.querySelector(sel);
export const page = $("#page");
export const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
export const size = b => b == null ? "" : b > 1e9 ? (b / 1e9).toFixed(2) + " GB" : b > 1e6 ? (b / 1e6).toFixed(0) + " MB" : (b / 1e3).toFixed(0) + " kB";
export const day = t => (t || "").slice(0, 10);
// what a capture is for calibration and validation: its matchup sites by network, and whether matchups were made
export const netClass = n => "net-" + n.toLowerCase().replace(/[^a-z]+/g, "-");
export function tags(c, long, { georef = true } = {}) {   /* georef: false where Georeferencing shown is chosen beside them (the capture page) */
  const t = long ? c.sites.map(s => `<span class="badge ${netClass(s.network)}">${esc(s.network)}: ${esc(s.name.replace(/_/g, " "))}</span>`) : c.networks.map(n => `<span class="badge ${netClass(n)}" title="${esc(c.sites.filter(s => s.network === n).map(s => s.name.replace(/_/g, " ")).join(", "))}">${esc(n)}</span>`);
  if (c.matchups) t.push(`<span class="badge has-matchup">${c.matchups} matchup${c.matchups > 1 ? "s" : ""}</span>`);
  if (c.versions) { if (georef) t.push(`<span class="badge georef" title="Processed with both georeferencings: Georeferencing shown chooses which one the pictures and outlines are of">${c._geo === "direct" || (!c._geo && c.georeferencing === "direct") ? "Direct" : "Indirect"} shown, both made</span>`); }
  else if (c._geoOther) t.push(`<span class="badge georef" title="No version with the georeferencing chosen in Georeferencing shown: this capture's own is shown">${c.georeferencing === "direct" ? "Direct" : "Indirect"} only</span>`);
  const noAnc = (state.prov?.captures?.[c.name]?.values?.ancillary || []).filter(x => /: none/.test(x)).map(x => x.split(":")[0]);
  if (noAnc.length) t.push(`<span class="badge noanc" title="${esc(`${noAnc.join(", ")} corrected without ancillary data (ozone, water vapour, pressure and wind): fixed values were used, so its Rrs is less reliable. See Processing provenance, AC ancillary data`)}">No ancillary: ${esc(noAnc.join(", "))}</span>`);
  const climAnc = (state.prov?.captures?.[c.name]?.values?.ancillary || []).filter(x => /: climatology/.test(x)).map(x => x.split(":")[0]);
  if (climAnc.length) t.push(`<span class="badge climanc" title="${esc(`${climAnc.join(", ")} corrected with climatological ancillary data (month-of-year means of MERRA-2, 2015-2024) because the day's GMAO files could not be had: closer than fixed values, but not the day's ozone and water vapour. See Processing provenance, AC ancillary data`)}">Climatology ancillary: ${esc(climAnc.join(", "))}</span>`);
  const rb = rateBadge(c); if (rb) t.push(rb); const hb = hideBadge(c); if (hb) t.push(hb); t.push(`<span class="badge faved" data-favbadge="${esc(c.name)}" title="One of your favourites" ${rates.favs.has(c.name) ? "" : "hidden"}>♥</span>`);
  return t.length ? `<span class="badges">${t.join("")}</span>` : "";
}
export const localStamp = t => { const d = new Date(t * 1000), z = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`; };
export const stamp = c => Number.isFinite(c.ms) ? new Date(c.ms).toISOString().slice(0, 19).replace("T", " ") + " UTC" : "";
export const title = c => `${place(c)} | ${stamp(c)}`;      // in one line, for tips and the window
export const heading = c => `${esc(place(c))}<span class="when">${esc(stamp(c))}</span>`;
export function localTime(c) {                      // clock time at the capture's centre (time zone looked up offline)
  if (c.lat == null || !Number.isFinite(c.ms)) return "";
  try {
    const zone = tzlookup(c.lat, c.lon), o = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZoneName: "shortOffset" }).formatToParts(new Date(c.ms)).map(p => [p.type, p.value]));
    return `${o.year}-${o.month}-${o.day} ${o.hour}:${o.minute}:${o.second} ${o.timeZoneName.replace("GMT", "UTC")} (${zone.replace(/_/g, " ")})`;
  } catch { return ""; }
}
export const place = c => state.sitePlaces[c.name] || state.places[c.name] || c.target;   // the matchup site's place, else Nominatim's
export const when = t => (t || "").replace("T", " ").replace("Z", " UTC");
export const METHODS = { ocsmart: "OC-SMART", machi: "MACHI", dps: "DPS", srem: "SREM", polymer: "POLYMER", acolite: "ACOLITE", toybox: "Toybox" };
export const LAND_METHODS = ["srem"];           // corrections for land: a capture with their products gets the land viewers in Open in…
export const state = { captures: [], datasets: [], byName: new Map(), footprints: new Map(), land: null, built: "", reports: new Set(), places: {}, sites: [], siteOf: {}, sitePlaces: {}, facts: {}, swaths: {}, renders: { fields: {}, captures: {}, kinds: {}, overview: {}, methods: {} }, prov: { fields: {}, captures: {} }, sets: [], user: null };
state.maps = [];

// ---------------------------------------------------------------- data
function prepCapture(x) {
  x.ms = Date.parse(x.time);
  x.files = x.products.filter(p => p.role === "data" || p.role === "source");
  x.levels = new Set(x.files.map(p => p.level));
  x.methods = new Set(x.files.map(p => p.method).filter(Boolean));
  x.matchups = x.datasets.reduce((n, m) => n + m.matchups, 0);
  x.hasImages = x.products.some(p => p.file === "images/thumb.webp");
  state.byName.set(x.name, x);
}
/* the catalog again, when it was rebuilt since (a request done while a page is open): only the captures, each new or changed
   one taking the place of the old; true when something changed */
export async function reloadCatalog() {
  const c = await fetch("catalog/captures.json", { cache: "no-cache" }).then(r => r.ok ? r.json() : null).catch(() => null);
  if (!c || c.built === state.built) return false;
  applyGeo("");
  state.built = c.built; state.captures = c.captures; state.byName.clear(); for (const x of state.captures) prepCapture(x); applyGeo(); return true;
}
/* TODO 164: the georeferencing shown, for every page: "" each capture's main one, else "direct" or "indirect": that
   version where a capture has it (hypso-workflow images/<kind>/, the portal builds' <kind>/ folders and "geo" entries),
   its own elsewhere. applyGeo puts the chosen version's corners, outline, facts and pictures in place of the main ones
   (and back), so the pages need not know; url() and pictureUrl() add the version's folder. */
export const GEO_KINDS = ["direct", "indirect"];
export const geoShown = () => { const g = read("georefShown", ""); return GEO_KINDS.includes(g) ? g : ""; };
const geoMain = new Map();      // capture: its main corners, outline, facts, swaths and renders entries, while another version is shown
export const geoHooks = [];     // more to swap (the statistics, loaded later): f(capture, version or "")
export function applyGeo(g = geoShown()) {
  for (const [name, m] of geoMain) {               // back to the main ones first
    const c = state.byName.get(name); if (c) { c.map_corners = m.corners; delete c._geo; }
    if (m.fp) state.footprints.set(name, m.fp); state.facts[name] = m.facts; state.swaths[name] = m.sw; state.renders.captures[name] = m.rd;
    geoHooks.forEach(f => f(name, ""));
  }
  geoMain.clear();
  for (const c of state.captures) {
    c._geoOther = !!g && !c.versions?.[g] && (c.georeferencing || "") !== g && c.processed;   // shown with its own: marked
    const v = g && c.versions?.[g]; if (!v) continue;
    const m = { corners: c.map_corners, fp: state.footprints.get(c.name), facts: state.facts[c.name], sw: state.swaths[c.name], rd: state.renders.captures[c.name] };
    geoMain.set(c.name, m); c._geo = g;
    if (v.map_corners) c.map_corners = v.map_corners;
    if (v.footprint) state.footprints.set(c.name, v.footprint);
    state.facts[c.name] = m.facts?.geo?.[g];
    state.swaths[c.name] = m.sw?.geo?.[g] && { ...m.sw, ...m.sw.geo[g], variants: m.sw.geo[g].variants };
    state.renders.captures[c.name] = m.rd?.geo?.[g] && { ...m.rd, ...m.rd.geo[g], variants: m.rd.geo[g].variants };
    geoHooks.forEach(f => f(c.name, g));
  }
}
/* the georeferencing of what is shown of a capture ("direct", "indirect"; "" not known) */
export const geoNow = c => c._geo || c.georeferencing || "";
export async function load() {
  /* all at once (each was asked after the one before: 11 round trips in a row); the reports may be missing */
  const opt = (u, other) => fetch(u).then(r => r.ok ? r.json() : other).catch(() => other);
  const extra = Promise.all([opt("reports/available.json", []), opt("reports/places.json", {}), opt("reports/sites.json", {}), opt("reports/facts.json", {}), opt("reports/renders.json", {}), opt("reports/provenance.json", {}), opt("reports/swaths.json", {})]);
  const [c, d, f, w] = await Promise.all(["catalog/captures.json", "catalog/datasets.json", "catalog/footprints.json", "vendor/world-110m.json"]
    .map(u => fetch(u).then(r => { if (!r.ok) throw Error(`${u}: ${r.status}`); return r.json(); })));
  Object.assign(state, { captures: c.captures, datasets: d.datasets, built: c.built });
  for (const x of state.captures) prepCapture(x);
  for (const x of f.features) state.footprints.set(x.id, x.geometry);
  const [available, places, sites, facts, renders, prov, swaths] = await extra;     // a site without reports still works
  state.reports = new Set(Array.isArray(available) ? available.map(x => String(x).split("/").pop()) : []);   // capture names (dataset/capture in older copies)
  state.places = places.captures || {};
  state.sites = sites.sites || []; state.siteOf = sites.captures || {}; state.sitePlaces = sites.places || {};
  state.facts = facts.captures || {};
  state.renders = { fields: renders.fields || {}, captures: renders.captures || {}, kinds: renders.kinds || {}, overview: renders.overview || {}, methods: renders.methods || {} };   // kinds, overview: products.yaml
  state.prov = { fields: prov.fields || {}, captures: prov.captures || {} };
  state.swaths = swaths.captures || {};
  applyGeo();
  for (const x of state.captures) { x.sites = (state.siteOf[x.name] || []).map(k => state.sites[k]); x.networks = [...new Set(x.sites.map(v => v.network))]; }
  state.land = unwrapped(topojson.feature(w, w.objects.land || w.objects.countries));
}
// rings across the date line (Fiji, Chukotka) as continuous longitudes, else they are drawn around the whole globe
function unwrapped(fc) {
  const ring = r => { let shift = 0; const out = r.map((p, i) => { if (i) { const d = p[0] - r[i - 1][0]; if (d > 180) shift -= 360; else if (d < -180) shift += 360; } return [p[0] + shift, p[1]]; }); return shift ? r : out; };
  const walk = c => typeof c[0][0] === "number" ? ring(c) : c.map(walk), one = f => ({ ...f, geometry: { ...f.geometry, coordinates: walk(f.geometry.coordinates) } });
  return fc.type === "FeatureCollection" ? { ...fc, features: fc.features.map(one) } : one(fc);
}
// the files a page shows: those of one dataset's folder, or of the first that holds the capture
export function holder(c, dataset) { return c.datasets.find(d => d.dataset === dataset) || c.datasets[0]; }
export function filesOf(c, dataset) { const h = holder(c, dataset); return c.files.filter(p => p.folder === h.folder); }
export function url(c, file, dataset) { if (c._geo && /^images\/[^/]+$/.test(file)) file = `images/${c._geo}/${file.slice(7)}`; return `files/${capturePath(c.name)}/${file.split("/").map(encodeURIComponent).join("/")}`; }   // one folder per capture, whichever dataset lists it
// a capture's place under files/, swaths/ and reports/: YYYY/YYYY_MM/<capture> from the time in its name, as the library
// (portal.common.paths.shard), or undated/<capture>
export const capturePath = name => { const m = /_(\d{4})-(\d{2})-\d{2}T\d{2}-\d{2}-\d{2}Z$/.exec(name); return [...(m ? [m[1], `${m[1]}_${m[2]}`] : ["undated"]), name].map(encodeURIComponent).join("/"); };
// the product chosen, when it is not the RGB and this capture has it
export const tilePicture = c => productNow() !== "l1c" && hasPicture(c, productNow()) ? pictureUrl(c, productNow()) : "";
export function thumb(c, k) { const p = k === undefined ? tilePicture(c) : k !== "l1c" && hasPicture(c, k) ? pictureUrl(c, k) : ""; if (p) return `<img loading="lazy" alt="" src="${p}">`; return c.hasImages ? `<img loading="lazy" alt="" src="${url(c, "images/thumb.webp")}">` : `<span class="nopic">${c.processed ? "No picture" : "Not processed"}</span>`; }

// ---------------------------------------------------------------- order (kept in this browser)
export const basket = { items: new Set(read("basket", [])), kinds: new Set(read("kinds", ["L1C", "L2A RRS ocsmart"])), cells: new Set(read("bcells", ["l1|L1C", "ocsmart|l2a"])), variants: new Set(read("bvariants", [])) };   // cells, variants: the basket's choice of files (basket.js); kinds follow from them
// ---------------------------------------------------------------- ratings by users and favourites (TODO 63, 64)
// A rating: 1 to 5 stars and a note, one per person and capture; everyone sees the average of all and the notes (without
// names). Favourites: a heart, which keeps the capture in one's private dataset "Favourites" (made at the first heart; also
// for viewers); without an account in this browser, moved into that dataset at sign-in.
export const rates = { all: new Map(), mine: new Map(), favs: new Set(), ready: null, who: undefined };
const STAR_WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];
export const rateOf = name => rates.all.get(name) || null;              // [average, number]
export function loadRates(again) {
  if (rates.ready && !again && rates.who === state.user?.name) return rates.ready;
  rates.who = state.user?.name;
  return rates.ready = (async () => {
    const r = await api("ratings").catch(() => null), local = read("favs", []);
    rates.all = new Map(Object.entries(r?.ratings || {})); rates.mine = new Map(Object.entries(r?.mine || {}));
    if (state.user && local.length) { try { await api("favourites/set", { captures: local, on: true }); localStorage.removeItem("hypso.favs"); await loadSets(); } catch { /* kept in the browser */ } }
    favsFromSets(); showRates();
  })();
}
export const favSet = () => state.user ? (state.sets || []).find(x => x.mine && x.name === "Favourites") || null : null;
function favsFromSets() { rates.favs = state.user ? new Set(favSet()?.captures || []) : new Set(read("favs", [])); }
export const favButton = (c, words = false) => { const on = rates.favs.has(c.name); return `<button type="button" class="favbtn${on ? " on" : ""}" data-fav="${esc(c.name)}" aria-pressed="${on}" title="${on ? "A favourite: click to take it off" : "Keep as a favourite"}"><span class="heart" aria-hidden="true">${on ? "♥" : "♡"}</span>${words ? `<span class="fl">Favourite</span>` : ""}</button>`; };
const rateLabel = name => { const r = rateOf(name); return r ? `<span class="star" aria-hidden="true">★</span> ${r[0].toFixed(1)} <span class="mute">(${r[1]})</span>` : `<span class="star" aria-hidden="true">☆</span> Rate`; };
export const rateMenu = (c, inline) => inline ? `<details class="setmenu ratemenu inline" data-ratefor="${esc(c.name)}"><summary title="Ratings by users: the average of everyone's, and yours">${rateLabel(c.name)}</summary></details>` : `<details class="setmenu ratemenu" data-ratefor="${esc(c.name)}"><summary title="Ratings by users: the average of everyone's, and yours">${rateLabel(c.name)}</summary><div class="rateinside"><p class="mute small">Reading …</p></div></details>`;
const rateBadge = c => { const r = rateOf(c.name); return r ? `<span class="badge rated" title="Rated ${r[0].toFixed(1)} of 5 by ${r[1]} user${r[1] === 1 ? "" : "s"}">★ ${r[0].toFixed(1)}</span>` : ""; };
function showRates() {                          // what is on the page now follows the ratings and favourites
  document.querySelectorAll("[data-fav]").forEach(b => { const on = rates.favs.has(b.dataset.fav); b.classList.toggle("on", on); b.setAttribute("aria-pressed", on); b.title = on ? "A favourite: click to take it off" : "Keep as a favourite"; $(".heart", b).textContent = on ? "♥" : "♡"; });
  document.querySelectorAll("[data-favbadge]").forEach(m => { m.hidden = !rates.favs.has(m.dataset.favbadge); });
  document.querySelectorAll("[data-ratefor] > summary").forEach(x => { x.innerHTML = rateLabel(x.parentElement.dataset.ratefor); });
}
async function setFavourite(names, on) {
  if (state.user) { await api("favourites/set", { captures: names, on }); await loadSets(); favsFromSets(); }
  else names.forEach(n => on ? rates.favs.add(n) : rates.favs.delete(n));
  if (!state.user) try { localStorage.setItem("hypso.favs", JSON.stringify([...rates.favs])); } catch { /* private window */ }
  showRates();
}
async function fillRate(d) {
  const name = d.dataset.ratefor, slot = d.classList.contains("inline") ? d.closest(".panel")?.querySelector(".rateslot") : null, box = slot || $(".rateinside", d);
  if (slot) { slot.hidden = false; box.innerHTML = `<p class="mute small">Reading …</p>`; }
  const r = await api("ratings/" + encodeURIComponent(name)).catch(e => ({ error: e.message })); if (!d.isConnected) return;
  if (r.error) { box.innerHTML = `<p class="problem">${esc(r.error)}</p>`; return; }
  let pick = r.mine?.stars || 0;
  box.innerHTML = `<p class="rhead"><b>${r.count ? `${r.average.toFixed(1)} of 5` : "Not rated yet"}</b> <span class="mute small">${r.count ? `${r.count} rating${r.count === 1 ? "" : "s"} by users` : ""}</span></p>
    ${r.count ? `<div class="ratebars">${[5, 4, 3, 2, 1].map(k => `<span>${k} ★</span><i><b style="width:${(r.stars[k] || 0) / r.count * 100}%"></b></i><span class="mute">${r.stars[k] || 0}</span>`).join("")}</div>` : ""}
    ${state.user ? `<form class="rateform"><p class="fieldname">Your rating</p><div class="stars" role="radiogroup" aria-label="Your rating">${[1, 2, 3, 4, 5].map(k => `<button type="button" role="radio" data-star="${k}" title="${k}: ${STAR_WORDS[k]}" aria-label="${k} of 5, ${STAR_WORDS[k]}">★</button>`).join("")}<span class="mute small sw"></span></div>
      <textarea name="note" rows="2" maxlength="300" placeholder="A note, optional: clouds, glint, striping, a useful scene">${esc(r.mine?.note || "")}</textarea>
      <div class="row rbtns"><button class="primary">Save</button>${r.mine ? `<button type="button" data-unrate>Take mine back</button>` : ""}</div><p class="problem small" role="alert"></p><p class="mute small">Everyone sees the average and the notes, not who wrote them.</p></form>`
      : `<p class="mute small"><a href="#/account">Sign in</a> to rate it.</p>`}
    ${r.notes.length ? `<p class="fieldname">Notes</p><ul class="ratenotes">${r.notes.map(n => `<li><span class="st" title="${n.stars} of 5">${"★".repeat(n.stars)}</span> ${esc(n.note)} <span class="mute small">${new Date(n.time * 1000).toISOString().slice(0, 10)}${n.mine ? ", yours" : ""}</span></li>`).join("")}</ul>` : ""}`;
  const form = $("form", box); if (!form) return;
  const paint = () => { form.querySelectorAll("[data-star]").forEach(b => { b.classList.toggle("on", +b.dataset.star <= pick); b.setAttribute("aria-checked", String(+b.dataset.star === pick)); }); $(".sw", form).textContent = pick ? STAR_WORDS[pick] : "Choose 1 to 5 stars"; };
  paint(); form.querySelectorAll("[data-star]").forEach(b => b.onclick = () => { pick = +b.dataset.star; paint(); });
  const send = async stars => { try { const out = await api("ratings/set", { capture: name, stars, note: form.note.value }); if (out.count) rates.all.set(name, [out.average, out.count]); else rates.all.delete(name); stars ? rates.mine.set(name, stars) : rates.mine.delete(name); showRates(); fillRate(d); } catch (e) { $(".problem", form).textContent = e.message; } };
  form.onsubmit = e => { e.preventDefault(); if (!pick) { $(".problem", form).textContent = "Choose 1 to 5 stars first."; return; } send(pick); };
  const back = $("[data-unrate]", form); if (back) back.onclick = () => send(0);
  form.addEventListener("keydown", e => e.stopPropagation());
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-fav]");
  if (b) { e.preventDefault(); e.stopPropagation(); const n = b.dataset.fav; setFavourite([n], !rates.favs.has(n)).catch(x => fail(x.message)); return; }
  for (const d of document.querySelectorAll("details.ratemenu[open]:not(.inline)")) if (!d.contains(e.target)) d.open = false;
}, true);
document.addEventListener("toggle", e => { const d = e.target; if (!d.matches?.("details.ratemenu")) return; if (d.open) fillRate(d); else if (d.classList.contains("inline")) { const slot = d.closest(".panel")?.querySelector(".rateslot"); if (slot) { slot.hidden = true; slot.innerHTML = ""; } } }, true);

// ---------------------------------------------------------------- captures hidden as bad quality (portal/web/hides.py)
// By an admin for everyone, or by a signed-in person for themselves. Left out of the explorer and Files by default;
// "Hidden as bad quality" in the Quality filters shows them, marked with the reason, or only them.
export const hides = { site: new Map(), mine: new Map(), ready: null, who: undefined };
export const hideOf = name => { const s = hides.site.get(name), m = hides.mine.get(name); return s ? { ...s, everyone: true, mine: m || null } : m ? { ...m, everyone: false } : null; };
function takeHides(r) { hides.site = new Map(Object.entries(r?.site || {})); hides.mine = new Map(Object.entries(r?.mine || {})); }
export function loadHides(again) {
  if (hides.ready && !again && hides.who === state.user?.name) return hides.ready;
  hides.who = state.user?.name;
  return hides.ready = (async () => takeHides(await api("hidden").catch(() => null)))();
}
const hideWhy = h => `${h.everyone ? "Hidden for everyone as bad quality" : "Hidden by you"}${h.reason ? ": " + h.reason : ""}`;
export const hideBadge = c => { const h = hideOf(c.name); return h ? `<span class="badge hiddenq" title="${esc(hideWhy(h))}">⊘ Hidden</span>` : ""; };
const hideDay = t => t ? new Date(t * 1000).toISOString().slice(0, 10) : "";
const hideWho = h => [[hideDay(h.time), h.by && "by " + h.by].filter(Boolean).join(" "), h.changed ? `changed ${hideDay(h.changed)}${h.changed_by ? " by " + h.changed_by : ""}` : ""].filter(Boolean).join(", ");   /* who: admins only */
export const hideNote = c => { const h = hideOf(c.name); if (!h) return ""; const who = hideWho(h); return `⊘ ${esc(hideWhy(h))}${who ? ` <span class="mute">(${esc(who)})</span>` : ""}${h.everyone && h.mine ? `<br>Also hidden by you${h.mine.reason ? ": " + esc(h.mine.reason) : ""}` : ""}`; };
// a capture's ⋯ menu (details card, capture page): copy its name or link; hide it as bad quality (the form opens in the menu)
export const hideMenu = c => `<details class="setmenu hidemenu cardmore" data-hidefor="${esc(c.name)}"><summary title="More: copy the name or link, hide as bad quality" aria-label="More">⋯${hideOf(c.name) ? `<span class="hidedot" title="Hidden as bad quality">⊘</span>` : ""}</summary><div class="hideinside"></div></details>`;
// The same place and day elsewhere: NASA Worldview (PACE OCI, Sentinel-2 by HLS, Sentinel-3 OLCI chlorophyll, VIIRS and MODIS) and the Copernicus Browser
// (Sentinel-2, Sentinel-3 OLCI). A capture with products of a land correction (LAND_METHODS) gets the land viewers first: NDVI, EVI
// and SAVI of HLS Sentinel-2 and Landsat 8 and 9 and VIIRS NDVI in Worldview; Sentinel-2 NDVI and false colour, Landsat 8-9 NDVI and
// Sentinel-3 SYNERGY NDVI in the Copernicus Browser. Layer and dataset ids from their own lists: worldview.earthdata.nasa.gov/config/wv.json,
// browser.dataspace.copernicus.eu/datasets/index.txt (land ids and first days checked 2027-01-01); link formats from their docs
// (Worldview doc/url_parameters.md, Copernicus Browser public/deep-linking.txt)
export function elsewhereMenu(c) {
  if (c.lon == null || !Number.isFinite(c.ms)) return "";
  const b = bounds([c]), sw = b.getSouthWest(), ne = b.getNorthEast(), pad = Math.max(0.3, 0.25 * Math.max(ne.lng - sw.lng, ne.lat - sw.lat));
  const v = [sw.lng - pad, sw.lat - pad, ne.lng + pad, ne.lat + pad].map(x => x.toFixed(3)).join(","), day = new Date(c.ms).toISOString().slice(0, 10);
  const zoom = Math.max(5, Math.min(12, Math.round(Math.log2(360 / Math.max(0.05, ne.lng - sw.lng + 2 * pad))) + 1)), at = b.getCenter();
  const wv = (layers, t = day) => `https://worldview.earthdata.nasa.gov/?${new URLSearchParams({ v, t: `${t}-T00:00:00Z`, l: [...layers, "Coastlines_15m"].join(",") })}`;
  const cb = (dataset, layer) => `https://browser.dataspace.copernicus.eu/?${new URLSearchParams({ zoom, lat: at.lat.toFixed(4), lng: at.lng.toFixed(4), themeId: "DEFAULT-THEME", datasetId: dataset, layerId: layer, fromTime: `${day}T00:00:00.000Z`, toTime: `${day}T23:59:59.999Z` })}`;
  const land = (c.files || []).some(p => LAND_METHODS.includes(p.method)) ? [["NASA Worldview: land", [
      day >= "2015-11-28" && ["Sentinel-2 (HLS), NDVI, EVI and SAVI", wv(["HLS_NDVI_Sentinel", "HLS_EVI_Sentinel(hidden)", "HLS_SAVI_Sentinel(hidden)", "HLS_S30_Nadir_BRDF_Adjusted_Reflectance"])],
      day >= "2013-04-11" && ["Landsat 8 and 9 (HLS), NDVI, EVI and SAVI", wv(["HLS_NDVI_Landsat", "HLS_EVI_Landsat(hidden)", "HLS_SAVI_Landsat(hidden)", "HLS_L30_Nadir_BRDF_Adjusted_Reflectance"])],
      day >= "2018-01-01" && ["VIIRS, NDVI and EVI (16 days)", wv(["VIIRS_NOAA20_L3_NDVI_16Day", "VIIRS_NOAA20_L3_EVI_16Day(hidden)", "VIIRS_NOAA20_CorrectedReflectance_TrueColor"])]]],
    ["Copernicus Browser: land", [["Sentinel-2 L2A, NDVI", cb("S2_L2A_CDAS", "3_NDVI")], ["Sentinel-2 L2A, false colour", cb("S2_L2A_CDAS", "2_FALSE_COLOR")],
      ["Landsat 8-9 L1, NDVI", cb("CDAS_L8_L9_LOTL1", "5_NDVI")], ["Sentinel-3 SYNERGY, NDVI (1 day)", cb("S3SYNERGY_L2_VG1", "NDVI_VG1")]]]] : [];
  const links = [...land, ["NASA Worldview", [
      day >= "2024-02-25" && ["PACE OCI, true colour and chlorophyll a", wv(["OCI_PACE_Chlorophyll_a(hidden)", "OCI_PACE_True_Color"])],
      ["Sentinel-2 (HLS), true colour", wv(["HLS_S30_Nadir_BRDF_Adjusted_Reflectance", "VIIRS_NOAA20_CorrectedReflectance_TrueColor(hidden)"])],
      day >= "2016-04-25" && ["Sentinel-3 OLCI, chlorophyll a", wv([...(day >= "2018-05-14" ? ["S3B_OLCI_Chlorophyll_a"] : []), "S3A_OLCI_Chlorophyll_a", day >= "2018-01-01" ? "VIIRS_NOAA20_CorrectedReflectance_TrueColor" : "MODIS_Terra_CorrectedReflectance_TrueColor"])],
      ["VIIRS and MODIS, true colour", wv(["MODIS_Aqua_CorrectedReflectance_TrueColor(hidden)", "MODIS_Terra_CorrectedReflectance_TrueColor(hidden)", "VIIRS_NOAA20_CorrectedReflectance_TrueColor"])]]],
    ["Copernicus Browser", [["Sentinel-2 L2A, true colour", cb("S2_L2A_CDAS", "1_TRUE_COLOR")], ["Sentinel-3 OLCI, true colour", cb("S3OLCI_CDAS", "1_TRUE_COLOR")], ["Sentinel-3 OLCI, chlorophyll (complex waters)", cb("S3OLCIL2_WATER", "8_WATER_CHL_NN")]]]];
  return `<details class="setmenu elsewhere"><summary title="The same place and day in other viewers: other satellites, for comparison">Open in…</summary><div>${links.map(([t, l]) => `<b class="small">${t}</b>${l.filter(Boolean).map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(n)}</a>`).join("")}`).join("")}<p class="mute small">${day}, the capture's area. Other satellites pass at other times of the day; the Copernicus Browser shows its nearest images on its timeline.</p></div></details>`;
}
const captureLink = name => location.href.split("#")[0] + "#/captures/" + encodeURIComponent(name);
function showHides() {                          // what is on the page now follows the hidden captures; the explorer filters again
  document.querySelectorAll("[data-hidnote]").forEach(p => { const c = state.byName.get(p.dataset.hidnote); p.innerHTML = c ? hideNote(c) : ""; p.hidden = !p.innerHTML; });
  document.querySelectorAll(".hidemenu > summary").forEach(x => { const on = !!hideOf(x.parentElement.dataset.hidefor), dot = $(".hidedot", x); if (on && !dot) x.insertAdjacentHTML("beforeend", `<span class="hidedot" title="Hidden as bad quality">⊘</span>`); else if (!on && dot) dot.remove(); });
  document.dispatchEvent(new CustomEvent("hypso:hides"));
}
function fillHide(d) {
  const name = d.dataset.hidefor, box = $(".hideinside", d), h = hideOf(name);
  const featOn = !!state.featured?.some(f => f.capture === name);
  box.innerHTML = `<div class="moreacts"><button type="button" data-copy="name">Copy the name</button><button type="button" data-copy="link">Copy the link</button>${false && state.featuredMay ? `<button type="button" data-feat title="The front page's Featured captures (admins and members choose them)">${featOn ? "★ Featured: take it off the front page" : "☆ Feature on the front page"}</button>` : ""}${viewOnly ? "" : `<button type="button" data-hideopen aria-expanded="false">⊘ ${h ? "Hidden as bad quality: change …" : "Hide as bad quality …"}</button>`}</div><p class="mute small copied" role="status"></p><div class="hidebox" hidden></div>`;
  box.querySelectorAll("[data-copy]").forEach(b => b.onclick = async () => { const t = b.dataset.copy === "name" ? name : captureLink(name); try { await navigator.clipboard.writeText(t); $(".copied", box).textContent = `Copied: ${t}`; } catch { $(".copied", box).textContent = t; } });
  const fb = $("[data-feat]", box); if (fb) fb.onclick = () => api("featured/set", { capture: name, on: !featOn }).then(x => { state.featured = x.featured; fillHide(d); }, e => { $(".copied", box).textContent = e.message; });
  if (state.featuredMay === undefined && !viewOnly) api("featured").then(x => { state.featured = x.featured || []; state.featuredMay = !!x.may; if (x.may && d.open) fillHide(d); }, () => { state.featuredMay = false; });
  const open = $("[data-hideopen]", box); if (open) open.onclick = () => { const hb = $(".hidebox", box), on = hb.hidden; hb.hidden = !on; open.setAttribute("aria-expanded", String(on)); if (on) hideForm(d, hb); };
}
function hideForm(d, box) {
  const name = d.dataset.hidefor, s = hides.site.get(name), m = hides.mine.get(name), admin = state.user?.role === "admin", siteWhy = s ? esc(hideWhy({ ...s, everyone: true })) : "";
  if (!state.user) { box.innerHTML = `<p class="small">${siteWhy ? siteWhy + "<br>" : ""}<a href="#/account">Sign in</a> to hide captures of bad quality from your own views.</p>`; return; }
  box.innerHTML = `<form class="hideform"><p class="mute small">Left out of the map, lists, table, gallery and Files. "Hidden as bad quality" in the Quality filters shows them again.</p>
    ${s && !admin ? `<p class="small">${siteWhy}. An admin can show it again.</p>` : ""}
    <fieldset class="hidepart"><legend>Only for you</legend><input name="mine" maxlength="200" placeholder="Why (a note for you): striping, all cloud ..." value="${esc(m?.reason || "")}" aria-label="Why, for you"><div class="hidebtns">${m ? `<button type="button" data-hide="mine-on">Save</button><button type="button" data-hide="mine-off">Show again for me</button>` : `<button type="button" data-hide="mine-on">Hide for me</button>`}</div></fieldset>
    ${admin ? `<fieldset class="hidepart"><legend>For everyone <span class="mute small">(admins; any admin can change it)</span></legend>${s ? `<p class="mute small">Hidden ${esc(hideWho(s))}.</p>` : ""}<input name="all" maxlength="200" placeholder="Why, shown to everyone: striping, all cloud ..." value="${esc(s?.reason || "")}" aria-label="Why, for everyone"><div class="hidebtns">${s ? `<button type="button" data-hide="all-on">Save the reason</button><button type="button" data-hide="all-off">Show again for everyone</button>` : `<button type="button" class="danger" data-hide="all-on">Hide for everyone</button>`}</div></fieldset>` : ""}
    <p class="problem small" role="alert"></p></form>`;
  const form = $("form", box); form.onsubmit = e => e.preventDefault(); form.addEventListener("keydown", e => { e.stopPropagation(); if (e.key === "Enter") e.preventDefault(); });
  form.querySelectorAll("[data-hide]").forEach(b => b.onclick = async () => { const [who, on] = b.dataset.hide.split("-");
    try { takeHides(await api("hidden/set", { capture: name, hide: on === "on", everyone: who === "all", reason: form.elements[who].value })); d.open = false; showHides(); } catch (e) { $(".problem", form).textContent = e.message; } });
}
document.addEventListener("toggle", e => { const d = e.target; if (d.matches?.("details.hidemenu") && d.open) fillHide(d); }, true);
document.addEventListener("click", e => { for (const d of document.querySelectorAll("details.hidemenu[open], details.linkmenu[open]")) if (!d.contains(e.target)) d.open = false; }, true);

export function read(key, other) { try { return JSON.parse(localStorage.getItem("hypso." + key)) ?? other; } catch { return other; } }
export function keep() { try { localStorage.setItem("hypso.basket", JSON.stringify([...basket.items])); localStorage.setItem("hypso.kinds", JSON.stringify([...basket.kinds])); localStorage.setItem("hypso.bcells", JSON.stringify([...basket.cells])); localStorage.setItem("hypso.bvariants", JSON.stringify([...basket.variants])); } catch { /* private window */ } const n = $("#basket-count"); n.textContent = basket.items.size; n.hidden = !basket.items.size; }
export const kind = p => [p.level, p.grp, p.method, p.label].filter(Boolean).join(" ");
export const basketFiles = c => filesOf(c).filter(p => basket.kinds.has(kind(p)));   // what the basket downloads of a capture
export function toggleBasket(names, on) {            // false: it would be more than one order may have
  const most = state.limits?.max || 0, after = on && most ? new Set([...basket.items, ...names]).size : 0;
  if (on && most && after > most) { fail(`The basket may have at most ${most} captures: ${basket.items.size} are in it, ${after - basket.items.size} more were chosen.`); return false; }
  for (const n of names) on ? basket.items.add(n) : basket.items.delete(n); keep(); return true;
}
// "Add N to order", for what is listed or ticked
export function addAllButton(b, list, done) {
  const usable = list.filter(basketable), full = usable.length > 0 && usable.every(c => basket.items.has(c.name)), most = state.limits?.max || 0, much = !full && most > 0 && new Set([...basket.items, ...usable.map(c => c.name)]).size > most;
  b.textContent = full ? `Remove ${usable.length} from basket` : `Add ${usable.length} to basket`; b.disabled = !usable.length || much; b.title = much ? `The basket may have at most ${most} captures. Filter or choose fewer.` : "";
  b.onclick = () => { if (toggleBasket(usable.map(c => c.name), !full)) done(); };
}
// taking the order out: the portal's limits (server, or kept in the browser without an account)
// Gives the key with which a script may download what was ordered (signed in).
export const useKey = (key, lines) => key ? lines.replace(/^(#!.*\n)/, `$1# The key below stands for your account, for these captures only, for 7 days. Do not pass it on.\nKEY='${key}'\n`).replaceAll("curl -fL ", 'curl -fL -H "X-Download-Key: $KEY" ') : lines;
export async function copyText(text) {                // the clipboard; where it is not allowed (http from elsewhere), a hidden text area
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  const t = document.createElement("textarea"); t.value = text; t.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(t); t.select();
  const ok = document.execCommand("copy"); t.remove(); if (!ok) throw Error("could not copy: use Download script");
}
export async function placeOrder() {
  if (!state.scripts) throw Error("downloads by script are switched off");
  const items = [...basket.items].filter(n => state.byName.get(n)?.processed);   // the order: the processed ones; the others go to processing
  if (!items.length) throw Error("none of the captures in the basket is processed: there is nothing to download");
  if (state.user) { const r = await api("orders/place", { items, kinds: [...basket.kinds] }); state.limits = r.limits; return r.key; }
  const { max, wait } = state.limits || {}, key = JSON.stringify([items.sort(), [...basket.kinds].sort()]), last = read("placed", null);
  if (max && items.length > max) throw Error(`an order may have at most ${max} captures`);
  if (last?.key === key) return; const left = wait && last ? last.time + wait * 6e4 - Date.now() : 0; if (left > 0) throw Error(`the next order is possible in ${Math.max(1, Math.round(left / 6e4))} min`);
  try { localStorage.setItem("hypso.placed", JSON.stringify({ key, time: Date.now() })); } catch { /* */ }
}
// date (UTC) and a short number of what was chosen: the same files have the same number
export function orderId(names) { let h = 0x811c9dc5; for (const ch of [...names].sort().join("\n")) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0; return `${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "")}Z_${h.toString(16).padStart(8, "0")}`; }
export const orderNote = n => { const l = state.limits || {}, wait = l.until ? Math.max(1, Math.round((l.until * 1000 - Date.now()) / 6e4)) : 0, parts = [l.max ? `At most ${l.max} captures in one order${n > l.max ? `: <b>${n - l.max} too many</b>` : ""}.` : "", l.wait ? `${l.wait} min between two orders${wait ? `: <b>the next one in ${wait} min</b> (the same order again is always possible)` : ""}.` : ""].filter(Boolean); return parts.length ? `<p class="mute small">${parts.join(" ")}</p>` : ""; };
export const orderSort = { key: "time", down: true };
// the basket (TODO 45): one front door. Processed captures are downloaded (an order: files, nobody approves it); the others
// are processed (directly with the permission process, within the allocation; else a request that a person approves).
// Its page (#/basket) has the saved orders under it.
/* processing levels, lowest first; c.level is the highest a capture reached here (the catalog's, else from its files) */
export const LEVELS = ["L1A", "L1B", "L1C", "L2A", "L2B"];
export const LEVEL_NAMES = { L1A: "L1A (raw)", L1B: "L1B (radiance)", L1C: "L1C (reflectance)", L2A: "L2A (corrected)", L2B: "L2B (derived products)" };
export const levelOf = c => c?.level || (c?.levels ? LEVELS.filter(l => c.levels.has(l)).at(-1) : null) || null;
export const atLeast = (c, lv) => LEVELS.indexOf(levelOf(c)) >= LEVELS.indexOf(lv);
export const basketable = c => c.processed ? state.may === "order" : !!(mayRequest() || mayProcess());
export function bounds(list) {
  const b = new maplibregl.LngLatBounds();
  const walk = x => typeof x[0] === "number" ? b.extend(x) : x.forEach(walk);
  list.forEach(c => state.footprints.has(c.name) ? walk(state.footprints.get(c.name).coordinates) : c.lon != null && b.extend([c.lon, c.lat]));
  return b;
}
export const RGBS = [["l1c", "L1C RGB, TOA reflectance"], ["l1a", "L1A RGB, raw counts"], ["l2a_rrs_ocsmart", "L2A RGB, Rrs (OC-SMART)"], ["l2a_rhos_dps", "L2A RGB, rhos (DPS)"], ["l2a_rhos_machi", "L2A RGB, rhos (MACHI)"], ["l2a_rhos_srem", "L2A RGB, rhos (SREM)"], ["l2a_rrs_polymer", "L2A RGB, Rrs (POLYMER)"], ["l2a_rrs_acolite", "L2A RGB, Rrs (ACOLITE)"], ["l2a_rrs_toybox", "L2A RGB, Rrs (Toybox)"]];
export const knownProduct = k => RGBS.some(x => x[0] === k) || k in state.renders.fields, productNow = () => knownProduct(read("product", "l1c")) ? read("product", "l1c") : "l1c";
export const hasPicture = (c, k) => k === "l1c" ? c.hasImages : k in state.renders.fields ? !!state.renders.captures[c.name]?.fields.includes(k) : !!state.swaths[c.name]?.products.includes(k);
export const pictureUrl = (c, k, dataset, map = true) => k === "l1c" ? url(c, map ? "images/map.webp" : "images/rgb.webp", dataset) : `swaths/${capturePath(c.name)}/${c._geo ? c._geo + "/" : ""}${k in state.renders.fields ? "f_" : ""}${k}${map || mapOnly ? "_map" : ""}.webp`;
/* a copy made smaller for a web space (portal.demo --map-only) has only the north-up pictures of the products */
export const mapOnly = !!document.querySelector('meta[name="hypso-swaths"][content="map"]');
export async function loadSets() { const list = await api("sets").catch(() => []); state.sets = list.map(x => ({ ...x, names: new Set(x.captures) })); favsFromSets(); showRates(); }
export const percent = v => v == null ? "unknown" : v > 0 && v < 0.001 ? "<0.1%" : `${(100 * v).toFixed(v < 0.1 ? 1 : 0)}%`;
const cells = (row, tag) => row.map(v => `<${tag}${typeof v === "number" ? ' class="n"' : ""}>${esc(typeof v === "number" && !Number.isInteger(v) ? +v.toPrecision(5) : Array.isArray(v) ? v.join(", ") : v)}</${tag}>`).join("");
export const table = (rows, head) => `<div class="scroll"><table>${head ? `<thead><tr>${cells(head, "th")}</tr></thead>` : ""}<tbody>${rows.map(r => `<tr>${cells(r, "td")}</tr>`).join("")}</tbody></table></div>`;

// ---------------------------------------------------------------- accounts
export const demo = window.hypsoDemo;               // a static copy with simulated accounts (demo/demo.js); never in the real portal
export const viewOnly = !!document.querySelector('meta[name="hypso-view"]'), SITE = viewOnly ? "HYPSO Viewer" : "HYPSO Data Portal";   /* the view-only copy is called HYPSO Viewer */         // a static copy only for looking (python -m portal.demo --view-only): no accounts, basket, requests or downloads
export const VIEW_ONLY = "HYPSO Viewer is for viewing only: a copy of the HYPSO Data Portal without accounts, orders or downloads.";
function viewApi(action, data) {             // what the copy answers in place of the server: a visitor who may look
  const a = action.split("?")[0];
  if (data) throw Error(VIEW_ONLY);
  if (a === "me") return { user: null, may: "view", view: true, scripts: false };
  if (a === "ratings") return { ratings: {}, mine: {} };
  if (a === "popular") return fetch("reports/popular.json").then(r => r.ok ? r.json() : {}).then(x => ({ popular: x.popular || [] })).catch(() => ({ popular: [] }));
  if (a === "featured") return fetch("reports/featured.json").then(r => r.ok ? r.json() : {}).then(x => ({ featured: x.featured || [], may: false })).catch(() => ({ featured: [], may: false }));
  if (a === "hidden") return fetch("reports/hidden.json").then(r => r.ok ? r.json() : {}).then(x => ({ site: x.site || {}, mine: {} })).catch(() => ({ site: {}, mine: {} }));   /* hidden for everyone when the copy was made */
  if (a === "sets" || a === "inbox") return [];
  throw Error(VIEW_ONLY);
}
export async function api(action, data) {
  if (demo) return demo.api(action, data);
  if (viewOnly) return viewApi(action, data);
  const r = await fetch("api/" + action, data ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) } : {});
  const out = await r.json().catch(() => ({ error: `${r.status}` })); if (!r.ok) throw Object.assign(Error(out.error || r.status), { over: !!out.over }); return out;
}
export const may = k => !!state.user?.permissions?.includes(k);
export const mayRequest = () => may("request");
export const mayProcess = () => may("process");      // processes directly, within the allocation, through the queue (TODO 43)
let undoTimer = 0;
export function fail(e, good = false) {
  clearTimeout(undoTimer); const box = $("#error"), text = String((e && e.message) || e || "unknown error"); box.classList.toggle("info", good); box.setAttribute("role", good ? "status" : "alert");
  box.innerHTML = `<span>${esc(text)}</span><button type="button" aria-label="Dismiss">×</button>`; box.hidden = false; $("button", box).onclick = () => { box.hidden = true; };
}
// news with an Undo button (the same box as inform), gone by itself after 12 s
export function undoable(text, undo) {
  fail(text, true); const box = $("#error"), b = document.createElement("button"); b.type = "button"; b.className = "undo"; b.textContent = "Undo";
  b.onclick = () => { box.hidden = true; clearTimeout(undoTimer); undo(); }; box.insertBefore(b, box.lastElementChild); undoTimer = setTimeout(() => { box.hidden = true; }, 12000);
}
// a drop-down menu (details > div, absolutely placed) opened near an edge: moved sideways so it stays inside the panel that
// clips it (the side bar, its scroll box) or the window, and never wider than that
const clipOf = el => { for (let p = el.parentElement; p && p !== document.body; p = p.parentElement) if (getComputedStyle(p).overflowX !== "visible") return p.getBoundingClientRect(); return { left: 0, right: innerWidth }; };
export function keepInside(box) {
  box.style.translate = ""; box.style.maxWidth = "";
  const c = clipOf(box), room = c.right - c.left - 12; if (box.getBoundingClientRect().width > room) box.style.maxWidth = `${Math.max(160, room)}px`;
  const r = box.getBoundingClientRect(); if (!r.width) return; const dx = r.left < c.left + 6 ? c.left + 6 - r.left : r.right > c.right - 6 ? Math.max(c.left + 6 - r.left, c.right - 6 - r.right) : 0;
  if (dx) box.style.translate = `${Math.round(dx)}px 0`;
}
document.addEventListener("toggle", e => { const d = e.target; if (!(d instanceof HTMLDetailsElement) || !d.open) return; const box = d.querySelector(":scope > div"); if (box && getComputedStyle(box).position === "absolute") requestAnimationFrame(() => keepInside(box)); }, true);
