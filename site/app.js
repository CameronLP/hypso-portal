// HYPSO Data Portal: home, explorer (map, globe, filters), datasets, one capture, order. No framework.
import { INSTITUTION, LAB, HOME, CONTACT, CONTACT_EMAIL, REPOSITORY } from "./js/settings.js";
const $ = (sel, el = document) => el.querySelector(sel);
const page = $("#page");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const size = b => b == null ? "" : b > 1e9 ? (b / 1e9).toFixed(2) + " GB" : b > 1e6 ? (b / 1e6).toFixed(0) + " MB" : (b / 1e3).toFixed(0) + " kB";
const day = t => (t || "").slice(0, 10);
// what a capture is for calibration and validation: its matchup sites by network, and whether matchups were made
const netClass = n => "net-" + n.toLowerCase().replace(/[^a-z]+/g, "-");
function tags(c, long) {
  const t = long ? c.sites.map(s => `<span class="badge ${netClass(s.network)}">${esc(s.network)}: ${esc(s.name.replace(/_/g, " "))}</span>`) : c.networks.map(n => `<span class="badge ${netClass(n)}" title="${esc(c.sites.filter(s => s.network === n).map(s => s.name.replace(/_/g, " ")).join(", "))}">${esc(n)}</span>`);
  if (c.matchups) t.push(`<span class="badge has-matchup">${c.matchups} matchup${c.matchups > 1 ? "s" : ""}</span>`);
  const rb = rateBadge(c); if (rb) t.push(rb); const hb = hideBadge(c); if (hb) t.push(hb); t.push(`<span class="badge faved" data-favbadge="${esc(c.name)}" title="One of your favourites" ${rates.favs.has(c.name) ? "" : "hidden"}>♥</span>`);
  return t.length ? `<span class="badges">${t.join("")}</span>` : "";
}
const localStamp = t => { const d = new Date(t * 1000), z = n => String(n).padStart(2, "0"); return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())} ${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`; };
const stamp = c => Number.isFinite(c.ms) ? new Date(c.ms).toISOString().slice(0, 19).replace("T", " ") + " UTC" : "";
const title = c => `${place(c)} | ${stamp(c)}`;      // in one line, for tips and the window
const heading = c => `${esc(place(c))}<span class="when">${esc(stamp(c))}</span>`;
function localTime(c) {                      // clock time at the capture's centre (time zone looked up offline)
  if (c.lat == null || !Number.isFinite(c.ms)) return "";
  try {
    const zone = tzlookup(c.lat, c.lon), o = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hourCycle: "h23", timeZoneName: "shortOffset" }).formatToParts(new Date(c.ms)).map(p => [p.type, p.value]));
    return `${o.year}-${o.month}-${o.day} ${o.hour}:${o.minute}:${o.second} ${o.timeZoneName.replace("GMT", "UTC")} (${zone.replace(/_/g, " ")})`;
  } catch { return ""; }
}
const place = c => state.sitePlaces[c.name] || state.places[c.name] || c.target;   // the matchup site's place, else Nominatim's
const when = t => (t || "").replace("T", " ").replace("Z", " UTC");
const METHODS = { ocsmart: "OC-SMART", machi: "MACHI", dps: "DPS", polymer: "POLYMER", acolite: "ACOLITE" };
const state = { captures: [], datasets: [], byName: new Map(), footprints: new Map(), land: null, built: "", reports: new Set(), places: {}, sites: [], siteOf: {}, sitePlaces: {}, facts: {}, swaths: {}, renders: { fields: {}, captures: {} }, prov: { fields: {}, captures: {} }, sets: [], user: null };
state.maps = [];

// ---------------------------------------------------------------- data
async function load() {
  /* all at once (each was asked after the one before: 11 round trips in a row); the reports may be missing */
  const opt = (u, other) => fetch(u).then(r => r.ok ? r.json() : other).catch(() => other);
  const extra = Promise.all([opt("reports/available.json", []), opt("reports/places.json", {}), opt("reports/sites.json", {}), opt("reports/facts.json", {}), opt("reports/renders.json", {}), opt("reports/provenance.json", {}), opt("reports/swaths.json", {})]);
  const [c, d, f, w] = await Promise.all(["catalog/captures.json", "catalog/datasets.json", "catalog/footprints.json", "vendor/world-110m.json"]
    .map(u => fetch(u).then(r => { if (!r.ok) throw Error(`${u}: ${r.status}`); return r.json(); })));
  Object.assign(state, { captures: c.captures, datasets: d.datasets, built: c.built });
  for (const x of state.captures) {
    x.ms = Date.parse(x.time);
    x.files = x.products.filter(p => p.role === "data" || p.role === "source");
    x.levels = new Set(x.files.map(p => p.level));
    x.methods = new Set(x.files.map(p => p.method).filter(Boolean));
    x.matchups = x.datasets.reduce((n, m) => n + m.matchups, 0);
    x.hasImages = x.products.some(p => p.file === "images/thumb.webp");
    state.byName.set(x.name, x);
  }
  for (const x of f.features) state.footprints.set(x.id, x.geometry);
  const [available, places, sites, facts, renders, prov, swaths] = await extra;     // a site without reports still works
  state.reports = new Set(Array.isArray(available) ? available : []);
  state.places = places.captures || {};
  state.sites = sites.sites || []; state.siteOf = sites.captures || {}; state.sitePlaces = sites.places || {};
  state.facts = facts.captures || {};
  state.renders = { fields: renders.fields || {}, captures: renders.captures || {} };
  state.prov = { fields: prov.fields || {}, captures: prov.captures || {} };
  state.swaths = swaths.captures || {};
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
function holder(c, dataset) { return c.datasets.find(d => d.dataset === dataset) || c.datasets[0]; }
function filesOf(c, dataset) { const h = holder(c, dataset); return c.files.filter(p => p.folder === h.folder); }
function url(c, file, dataset) { return `files/${[holder(c, dataset).dataset, c.name, ...file.split("/")].map(encodeURIComponent).join("/")}`; }
// the product chosen, when it is not the RGB and this capture has it
const tilePicture = c => productNow() !== "l1c" && hasPicture(c, productNow()) ? pictureUrl(c, productNow()) : "";
function thumb(c, k) { const p = k === undefined ? tilePicture(c) : k !== "l1c" && hasPicture(c, k) ? pictureUrl(c, k) : ""; if (p) return `<img loading="lazy" alt="" src="${p}">`; return c.hasImages ? `<img loading="lazy" alt="" src="${url(c, "images/thumb.webp")}">` : (c.processed ? "no image" : "not processed"); }

// ---------------------------------------------------------------- order (kept in this browser)
const basket = { items: new Set(read("basket", [])), kinds: new Set(read("kinds", ["L1C", "L2A RRS ocsmart"])) };
// ---------------------------------------------------------------- ratings by users and favourites (TODO 63, 64)
// A rating: 1 to 5 stars and a note, one per person and capture; everyone sees the average of all and the notes (without
// names). Favourites: a heart, which keeps the capture in one's private dataset "Favourites" (made at the first heart; also
// for viewers); without an account in this browser, moved into that dataset at sign-in.
const rates = { all: new Map(), mine: new Map(), favs: new Set(), ready: null, who: undefined };
const STAR_WORDS = ["", "Poor", "Fair", "Good", "Very good", "Excellent"];
const rateOf = name => rates.all.get(name) || null;              // [average, number]
function loadRates(again) {
  if (rates.ready && !again && rates.who === state.user?.name) return rates.ready;
  rates.who = state.user?.name;
  return rates.ready = (async () => {
    const r = await api("ratings").catch(() => null), local = read("favs", []);
    rates.all = new Map(Object.entries(r?.ratings || {})); rates.mine = new Map(Object.entries(r?.mine || {}));
    if (state.user && local.length) { try { await api("favourites/set", { captures: local, on: true }); localStorage.removeItem("hypso.favs"); await loadSets(); } catch { /* kept in the browser */ } }
    favsFromSets(); showRates();
  })();
}
const favSet = () => state.user ? (state.sets || []).find(x => x.mine && x.name === "Favourites") || null : null;
function favsFromSets() { rates.favs = state.user ? new Set(favSet()?.captures || []) : new Set(read("favs", [])); }
const favButton = (c, words = false) => { const on = rates.favs.has(c.name); return `<button type="button" class="favbtn${on ? " on" : ""}" data-fav="${esc(c.name)}" aria-pressed="${on}" title="${on ? "A favourite: click to take it off" : "Keep as a favourite"}"><span class="heart" aria-hidden="true">${on ? "♥" : "♡"}</span>${words ? `<span class="fl">Favourite</span>` : ""}</button>`; };
const rateLabel = name => { const r = rateOf(name); return r ? `<span class="star" aria-hidden="true">★</span> ${r[0].toFixed(1)} <span class="mute">(${r[1]})</span>` : `<span class="star" aria-hidden="true">☆</span> Rate`; };
const rateMenu = (c, inline) => inline ? `<details class="setmenu ratemenu inline" data-ratefor="${esc(c.name)}"><summary title="Ratings by users: the average of everyone's, and yours">${rateLabel(c.name)}</summary></details>` : `<details class="setmenu ratemenu" data-ratefor="${esc(c.name)}"><summary title="Ratings by users: the average of everyone's, and yours">${rateLabel(c.name)}</summary><div class="rateinside"><p class="mute small">Reading …</p></div></details>`;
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
const hides = { site: new Map(), mine: new Map(), ready: null, who: undefined };
const hideOf = name => { const s = hides.site.get(name), m = hides.mine.get(name); return s ? { ...s, everyone: true, mine: m || null } : m ? { ...m, everyone: false } : null; };
function takeHides(r) { hides.site = new Map(Object.entries(r?.site || {})); hides.mine = new Map(Object.entries(r?.mine || {})); }
function loadHides(again) {
  if (hides.ready && !again && hides.who === state.user?.name) return hides.ready;
  hides.who = state.user?.name;
  return hides.ready = (async () => takeHides(await api("hidden").catch(() => null)))();
}
const hideWhy = h => `${h.everyone ? "Hidden for everyone as bad quality" : "Hidden by you"}${h.reason ? ": " + h.reason : ""}`;
const hideBadge = c => { const h = hideOf(c.name); return h ? `<span class="badge hiddenq" title="${esc(hideWhy(h))}">⊘ Hidden</span>` : ""; };
const hideDay = t => t ? new Date(t * 1000).toISOString().slice(0, 10) : "";
const hideWho = h => [[hideDay(h.time), h.by && "by " + h.by].filter(Boolean).join(" "), h.changed ? `changed ${hideDay(h.changed)}${h.changed_by ? " by " + h.changed_by : ""}` : ""].filter(Boolean).join(", ");   /* who: admins only */
const hideNote = c => { const h = hideOf(c.name); if (!h) return ""; const who = hideWho(h); return `⊘ ${esc(hideWhy(h))}${who ? ` <span class="mute">(${esc(who)})</span>` : ""}${h.everyone && h.mine ? `<br>Also hidden by you${h.mine.reason ? ": " + esc(h.mine.reason) : ""}` : ""}`; };
// a capture's ⋯ menu (details card, capture page): copy its name or link; hide it as bad quality (the form opens in the menu)
const hideMenu = c => `<details class="setmenu hidemenu cardmore" data-hidefor="${esc(c.name)}"><summary title="More: copy the name or link, hide as bad quality" aria-label="More">⋯${hideOf(c.name) ? `<span class="hidedot" title="Hidden as bad quality">⊘</span>` : ""}</summary><div class="hideinside"></div></details>`;
// The same place and day elsewhere: NASA Worldview (PACE OCI, Sentinel-2 by HLS, VIIRS and MODIS) and the Copernicus Browser
// (Sentinel-2, Sentinel-3 OLCI). Layer and dataset ids from their own lists: worldview.earthdata.nasa.gov/config/wv.json,
// browser.dataspace.copernicus.eu/datasets/index.txt; link formats from their docs (Worldview doc/url_parameters.md,
// Copernicus Browser public/deep-linking.txt)
function elsewhereMenu(c) {
  if (c.lon == null || !Number.isFinite(c.ms)) return "";
  const b = bounds([c]), sw = b.getSouthWest(), ne = b.getNorthEast(), pad = Math.max(0.3, 0.25 * Math.max(ne.lng - sw.lng, ne.lat - sw.lat));
  const v = [sw.lng - pad, sw.lat - pad, ne.lng + pad, ne.lat + pad].map(x => x.toFixed(3)).join(","), day = new Date(c.ms).toISOString().slice(0, 10);
  const zoom = Math.max(5, Math.min(12, Math.round(Math.log2(360 / Math.max(0.05, ne.lng - sw.lng + 2 * pad))) + 1)), at = b.getCenter();
  const wv = (layers, t = day) => `https://worldview.earthdata.nasa.gov/?${new URLSearchParams({ v, t: `${t}-T00:00:00Z`, l: [...layers, "Coastlines_15m"].join(",") })}`;
  const cb = (dataset, layer) => `https://browser.dataspace.copernicus.eu/?${new URLSearchParams({ zoom, lat: at.lat.toFixed(4), lng: at.lng.toFixed(4), themeId: "DEFAULT-THEME", datasetId: dataset, layerId: layer, fromTime: `${day}T00:00:00.000Z`, toTime: `${day}T23:59:59.999Z` })}`;
  const links = [["NASA Worldview", [
      day >= "2024-02-25" && ["PACE OCI, true colour and chlorophyll a", wv(["OCI_PACE_Chlorophyll_a(hidden)", "OCI_PACE_True_Color"])],
      ["Sentinel-2 (HLS), true colour", wv(["HLS_S30_Nadir_BRDF_Adjusted_Reflectance", "VIIRS_NOAA20_CorrectedReflectance_TrueColor(hidden)"])],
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
document.addEventListener("click", e => { for (const d of document.querySelectorAll("details.hidemenu[open]")) if (!d.contains(e.target)) d.open = false; }, true);

function read(key, other) { try { return JSON.parse(localStorage.getItem("hypso." + key)) ?? other; } catch { return other; } }
function keep() { try { localStorage.setItem("hypso.basket", JSON.stringify([...basket.items])); localStorage.setItem("hypso.kinds", JSON.stringify([...basket.kinds])); } catch { /* private window */ } const n = $("#basket-count"); n.textContent = basket.items.size; n.hidden = !basket.items.size; }
const kind = p => [p.level, p.grp, p.method, p.label].filter(Boolean).join(" ");
function toggleBasket(names, on) {            // false: it would be more than one order may have
  const most = state.limits?.max || 0, after = on && most ? new Set([...basket.items, ...names]).size : 0;
  if (on && most && after > most) { fail(`The basket may have at most ${most} captures: ${basket.items.size} are in it, ${after - basket.items.size} more were chosen.`); return false; }
  for (const n of names) on ? basket.items.add(n) : basket.items.delete(n); keep(); return true;
}
// "Add N to order", for what is listed or ticked
function addAllButton(b, list, done) {
  const usable = list.filter(basketable), full = usable.length > 0 && usable.every(c => basket.items.has(c.name)), most = state.limits?.max || 0, much = !full && most > 0 && new Set([...basket.items, ...usable.map(c => c.name)]).size > most;
  b.textContent = full ? `Remove ${usable.length} from basket` : `Add ${usable.length} to basket`; b.disabled = !usable.length || much; b.title = much ? `The basket may have at most ${most} captures. Filter or choose fewer.` : "";
  b.onclick = () => { if (toggleBasket(usable.map(c => c.name), !full)) done(); };
}
// taking the order out: the portal's limits (server, or kept in the browser without an account)
// Gives the key with which a script may download what was ordered (signed in).
const useKey = (key, lines) => key ? lines.replace(/^(#!.*\n)/, `$1# The key below stands for your account, for these captures only, for 7 days. Do not pass it on.\nKEY='${key}'\n`).replaceAll("curl -fL ", 'curl -fL -H "X-Download-Key: $KEY" ') : lines;
async function copyText(text) {                // the clipboard; where it is not allowed (http from elsewhere), a hidden text area
  if (navigator.clipboard && window.isSecureContext) return navigator.clipboard.writeText(text);
  const t = document.createElement("textarea"); t.value = text; t.style.cssText = "position:fixed;opacity:0"; document.body.appendChild(t); t.select();
  const ok = document.execCommand("copy"); t.remove(); if (!ok) throw Error("could not copy: use Download script");
}
async function placeOrder() {
  if (!state.scripts) throw Error("downloads by script are switched off");
  if (state.user) { const r = await api("orders/place", { items: [...basket.items], kinds: [...basket.kinds] }); state.limits = r.limits; return r.key; }
  const { max, wait } = state.limits || {}, key = JSON.stringify([[...basket.items].sort(), [...basket.kinds].sort()]), last = read("placed", null);
  if (max && basket.items.size > max) throw Error(`an order may have at most ${max} captures`);
  if (last?.key === key) return; const left = wait && last ? last.time + wait * 6e4 - Date.now() : 0; if (left > 0) throw Error(`the next order is possible in ${Math.max(1, Math.round(left / 6e4))} min`);
  try { localStorage.setItem("hypso.placed", JSON.stringify({ key, time: Date.now() })); } catch { /* */ }
}
// date (UTC) and a short number of what was chosen: the same files have the same number
function orderId(names) { let h = 0x811c9dc5; for (const ch of [...names].sort().join("\n")) h = Math.imul(h ^ ch.codePointAt(0), 0x01000193) >>> 0; return `${new Date().toISOString().slice(0, 19).replace(/[-:]/g, "")}Z_${h.toString(16).padStart(8, "0")}`; }
const orderNote = n => { const l = state.limits || {}, wait = l.until ? Math.max(1, Math.round((l.until * 1000 - Date.now()) / 6e4)) : 0, parts = [l.max ? `At most ${l.max} captures in one order${n > l.max ? `: <b>${n - l.max} too many</b>` : ""}.` : "", l.wait ? `${l.wait} min between two orders${wait ? `: <b>the next one in ${wait} min</b> (the same order again is always possible)` : ""}.` : ""].filter(Boolean); return parts.length ? `<p class="mute small">${parts.join(" ")}</p>` : ""; };
const orderSort = { key: "time", down: true };
// the basket (TODO 45): one front door. Processed captures are downloaded (an order: files, nobody approves it); the others
// are processed (directly with the permission process, within the allocation; else a request that a person approves).
// Its page (#/basket) has the saved orders under it.
const basketable = c => c.processed ? state.may === "order" : !!(mayRequest() || mayProcess());
let allowNow = null;                             // the person's allocation (Account, Usage), for the estimates
/* laid out like the queue page: a bar (the title, Basket or My requests, where to choose captures), then on the left what is in
   it, Find and keeping it (saved orders), or Find among the requests; the captures or the requests in the middle; on the right
   downloading and processing the basket, or the request clicked */
const BASKET_TABS = [["basket", "Basket"], ["requests", "My requests"]];
let basketFind = "", myReqPick = null;          /* words to find in the basket; the request on the right */
function basketPage() {
  document.title = `Basket and requests - ${SITE}`;
  const withBasket = state.may === "order", withReqs = !!state.user && (withBasket || mayRequest() || mayProcess());
  if (!withBasket && !withReqs) { page.innerHTML = `<div class="home account"><h1>Basket</h1><p>Downloading several captures at once, or having them processed, needs an account here. <a href="#/account">Sign in</a></p></div>`; return; }
  const tabs = BASKET_TABS.filter(([k]) => k === "basket" ? withBasket : withReqs);
  let tab = location.hash.endsWith("?requests") ? "requests" : read("btab", "basket"); if (!tabs.some(t => t[0] === tab)) tab = tabs[0][0];
  page.innerHTML = `<div class="procpage qpage bpage orderpage" data-tab="${tab}"><div class="procbar"><h1>Basket and requests</h1>${tabs.length > 1 ? `<span class="pair" role="tablist" aria-label="Which list" id="btabs">${tabs.map(([k, t]) => `<button type="button" role="tab" aria-selected="${k === tab}" class="${k === tab ? "on" : ""}" data-btab="${k}">${t} <span class="qn" id="bn-${k}"></span></button>`).join("")}</span>` : ""}<span class="grow"></span><a class="button" href="#/captures">Choose in Explore</a>${mayRequest() || mayProcess() ? `<a class="button" href="#/request/processing">Capture processing</a>` : ""}${mayRequest() ? `<a class="button" href="#/request/target">Request a target</a>` : ""}</div>
    <div class="procgrid" id="${tab === "basket" ? "basket" : "myreqs"}"></div></div>`;
  page.querySelectorAll("[data-btab]").forEach(b => b.onclick = () => { try { localStorage.setItem("hypso.btab", JSON.stringify(b.dataset.btab)); } catch { /* */ } if (location.hash !== "#/basket") history.replaceState(null, "", "#/basket"); basketPage(); });
  const count = (k, v) => { const e = $("#bn-" + k); if (e) e.textContent = v; };
  if (withBasket) count("basket", basket.items.size);
  if (tab === "requests") { myRequests($("#myreqs")); return; }
  if (withReqs) api("requests").then(l => count("requests", l.filter(r => !r.hidden_own).length)).catch(() => {});
  allowNow = null; showBasket();
  if (state.user && !state.demo) api("usage").then(a => { allowNow = a; if ($("#basket")) showBasket(); }).catch(() => {});
}
/* finished requests out of a list (hidden, not deleted): my own (hidden_own), or for who answers them (hidden_staff) */
const REQ_FINISHED = ["done", "partial", "failed", "rejected", "cancelled"];   /* partial: some captures processed, the others not */
state.myReqShowHidden = false; state.staffShowHidden = false;
const hideButton = (r, col) => !REQ_FINISHED.includes(r.status) ? "" : r[col] ? `<button type="button" data-unhide>Show in the list again</button>` : `<button type="button" data-hide title="Out of this list; nothing is deleted">Remove from the list</button>`;
const hideBar = (list, hiddenN, showing, col) => { const done = list.filter(r => REQ_FINISHED.includes(r.status) && !r[col]).length;
  return done || hiddenN ? `<div class="row formbtns">${done ? `<button type="button" data-hidedone>Clear finished (${done})</button>` : ""}${hiddenN ? `<button type="button" data-showhidden>${showing ? "Hide removed" : `Show ${hiddenN} removed`}</button>` : ""}<span class="mute small">Finished: done, partial, failed, rejected or cancelled. Removing only takes them out of this list.</span></div>` : ""; };
const wireHide = (t, r, staff, after) => { const h = $("[data-hide]", t), u = $("[data-unhide]", t);
  if (h) h.onclick = async () => { await api("requests/hide", { ids: [r.id], staff }); after(); };
  if (u) u.onclick = async () => { await api("requests/hide", { ids: [r.id], staff, hide: false }); after(); }; };
const wireHideBar = (el, list, staff, after, toggle) => { const col = staff ? "hidden_staff" : "hidden_own", d = $("[data-hidedone]", el), s = $("[data-showhidden]", el);
  if (d) d.onclick = async () => { const ids = list.filter(r => REQ_FINISHED.includes(r.status) && !r[col]).map(r => r.id); if (!confirm(`Remove ${ids.length} finished requests from this list?\n\nNothing is deleted; "Show removed" brings them back.`)) return; await api("requests/hide", { ids, staff }); after(); };
  if (s) s.onclick = toggle; };
/* a request to open when its list is drawn (a capture page links the requests it was in): opened, scrolled to, then forgotten */
state.reqOpen = null;
/* a capture's folder on its HYPSO capture server: only for who holds the permission servers (the server sends the addresses then) */
/* the folder is <target folder>/<name>/; the target folder is the name's target except for some (airglow_minusZ in airglow/):
   those come from the server listing (server_captures.json dirs) */
state.serverDirs = {};
const serverUrl = (name, sat) => { const base = state.user?.servers?.[sat]; return base && /^[A-Za-z0-9_.-]+$/.test(name) ? `${base}/${encodeURIComponent(state.serverDirs[sat]?.[name] || name.replace(/_[^_]*$/, ""))}/${encodeURIComponent(name)}/` : ""; };
/* captures in open processing requests ({name: {id?, status, state, own}}, /api/requests/open): Capture processing marks them and links the request */
state.openReqs = {};
const OPEN_STATE = { started: "processing", waiting: "queued", failed: "step failed", new: "asked for", accepted: "approved" };
document.addEventListener("click", e => { const a = e.target.closest?.("a[data-openreq]"); if (a) state.reqOpen = +a.dataset.openreq; });
const showReqOpen = el => { if (!state.reqOpen) return; const t = el.querySelector(`tr.reqrow[data-r="${state.reqOpen}"]`); state.reqOpen = null; if (t) { t.scrollIntoView({ block: "center" }); t.focus({ preventScroll: true }); } };
async function myRequests(el) {                 // my requests (processing and targets): what was sent from the basket or Capture processing, and its answers
  if (!el || !state.user) return; const all = await api("requests").catch(() => []); if (!document.body.contains(el)) return;
  const again = () => myRequests(el), hiddenN = all.filter(r => r.hidden_own).length, requests = state.myReqShowHidden ? all : all.filter(r => !r.hidden_own), waiting = requests.filter(r => r.status === "new").length;
  if ($("#bn-requests")) $("#bn-requests").textContent = requests.length;
  if (state.reqOpen) { myReqPick = state.reqOpen; state.reqOpen = null; } else if (!requests.some(r => r.id === myReqPick)) myReqPick = requests.find(r => r.unseen)?.id ?? null;
  const hide = hideBar(requests, hiddenN, state.myReqShowHidden, "hidden_own");
  el.innerHTML = `<aside class="procfilters bside"><h2 class="procfh">Find</h2><div class="breqfind"></div>${hide ? `<h2 class="procfh">Finished requests</h2><div class="bhide">${hide}</div>` : ""}<p class="mute small">Processing requests come from the basket or Capture processing, target requests from Request a target. Answers also come to your inbox.</p></aside>
    <section class="proccenter"><p class="mute small qabout">${requests.length ? `${requests.length} request${requests.length === 1 ? "" : "s"}${waiting ? `, ${waiting} waiting for an answer` : ""}. Click one for what was asked, its answer and what can be done with it.` : "None yet."}</p><div class="breqs"></div></section>
    <aside class="procside"><section class="card qpanel" id="reqpanel" aria-live="polite"></section></aside>`;
  const panel = $("#reqpanel", el), actions = r => { const more = editButton(r) + (r.status === "new" ? `<button type="button" data-withdraw="${r.id}">Withdraw</button>` : "") + hideButton(r, "hidden_own"); return r.direct ? startActions(r, more) : more ? `<div class="row startrow">${more}</div>` : ""; };
  const show = (r, scroll = true) => { myReqPick = r ? r.id : null;
    if (!r) { panel.innerHTML = `<p class="mute">Click a request for what was asked, its answer and what can be done with it.</p>`; return; }
    panel.innerHTML = `<div class="qphead"><h2>Request ${r.id}</h2><span class="badge st-${esc(r.status)}">${esc(r.status)}</span><span class="grow"></span><button type="button" class="small" data-qclose aria-label="Close the details">×</button></div><p class="small">${r.kind === "target" ? "Target" : "Processing"}: ${esc(requestText(r))} <span class="mute">${esc(ago(r.created))}</span></p>${actions(r)}${againBox(r)}<div class="reqdetail">${requestDetail(r)}</div>`;
    $("[data-qclose]", panel).onclick = () => { show(null); el.querySelectorAll("tr.reqrow.picked").forEach(t => { t.classList.remove("picked"); t.setAttribute("aria-selected", "false"); }); };
    wireAgain(panel, r, again); if (r.direct) wireStart(panel, r, again); const b = $("[data-withdraw]", panel); if (b) b.onclick = async () => { await api("requests/withdraw", { id: r.id }); again(); }; wireHide(panel, r, false, again);
    if (scroll && window.innerWidth < 900) panel.scrollIntoView({ behavior: "smooth", block: "start" }); };
  requestTable($(".breqs", el), requests, { title: "My requests", key: "mine", own: true, side: $(".breqfind", el), hide: ["reason", "by", "note"], pick: r => show(r), picked: myReqPick });
  if ($(".bhide", el)) wireHideBar($(".bhide", el), requests, false, again, () => { state.myReqShowHidden = !state.myReqShowHidden; again(); });
  show(requests.find(r => r.id === myReqPick), false);
  const t = myReqPick && el.querySelector(`tr.reqrow[data-r="${myReqPick}"]`); if (t) t.scrollIntoView({ block: "nearest" });
  if (requests.some(r => r.unseen)) api("seen", {}).then(whoAmI).catch(() => {});
}
/* a request that ended with captures not processed (failed or partial): those captures, chosen one by one, sent again as a
   request of their own with the same methods and setup (processed directly for who may, else a person approves it) */
const notProcessed = r => r.kind === "processing" && ["failed", "partial"].includes(r.status) ? (r.data.captures || []).filter(c => (r.progress || {})[String(c).split(" ")[0]] !== "done") : [];
const againBox = r => { const todo = notProcessed(r); if (!todo.length) return "";
  const why = n => r.failures?.[n] || [], hopeless = n => why(n).length > 0 && why(n).every(x => x.again === false), some = todo.some(c => hopeless(String(c).split(" ")[0]));   /* trying again will not help: not ticked at first */
  return `<details class="sub againbox" ${todo.length <= 5 ? "open" : ""}><summary>Again for the ${todo.length} not processed</summary><p class="mute small">Tick the captures to process again; the same methods and setup, as a new request${mayProcess() ? " queued at once" : " that a person approves"}.${some ? " Those where trying again will not help are not ticked." : ""}</p>${todo.length >= 10 ? `<input type="search" class="capfind" data-againfind placeholder="Find a capture" aria-label="Find a capture">` : ""}
    <label class="check small"><input type="checkbox" data-againall ${some ? "" : "checked"}> all</label><ul class="caplines againlines">${todo.map(c => { const n = String(c).split(" ")[0]; return `<li data-cap="${esc(n.toLowerCase())}"><label class="check"><input type="checkbox" data-againcap="${esc(c)}" ${hopeless(n) ? "" : "checked"}> <span title="${esc(n)}">${esc(n)}</span></label><span class="badge ${(r.progress || {})[n] === "failed" ? "st-rejected" : "st-new"}" title="${esc(why(n).map(x => `${x.name}: ${x.reason}`).join("\n"))}">${(r.progress || {})[n] === "failed" ? (why(n).length ? esc([...new Set(why(n).map(x => x.short))].join(", ")) : "a step failed") : "not done"}</span>${capWhy(why(n))}</li>`; }).join("")}</ul>
    <div class="row formbtns"><button type="button" class="primary small" data-again>${mayProcess() ? "Process the ticked again" : "Ask again for the ticked"}</button></div><p class="problem" data-againbad role="alert"></p></details>`; };
function wireAgain(t, r, after) {
  const box = $(".againbox", t); if (!box) return; const ticks = () => [...box.querySelectorAll("[data-againcap]")], go = $("[data-again]", box);
  const count = () => { const n = ticks().filter(x => x.checked).length; go.disabled = !n; go.textContent = `${mayProcess() ? "Process" : "Ask again for"} the ${n} ticked${mayProcess() ? " again" : ""}`; $("[data-againall]", box).checked = n === ticks().length; };
  $("[data-againall]", box).onchange = e => { ticks().forEach(x => { if (!x.closest("li").hidden) x.checked = e.target.checked; }); count(); };
  box.querySelectorAll("[data-againcap]").forEach(x => x.onchange = count);
  const f = $("[data-againfind]", box); if (f) f.oninput = () => { const q = f.value.trim().toLowerCase(); box.querySelectorAll(".againlines li").forEach(li => { li.hidden = !!q && !li.dataset.cap.includes(q); }); };
  count();
  go.onclick = async () => { const captures = ticks().filter(x => x.checked).map(x => x.dataset.againcap), bad = $("[data-againbad]", box); bad.textContent = "";
    const data = { ...r.data, captures, reason: `Again, from request ${r.id}: ${r.data.reason || ""}`.slice(0, 2000) };
    if (!confirm(`${mayProcess() ? "Process" : "Ask for"} ${captures.length} capture${captures.length === 1 ? "" : "s"} of request ${r.id} again, as a new request?`)) return;
    go.disabled = true;
    try {
      if (mayProcess()) { const x = await api("process", { data, mode: "queue" }); (x.started || x.request ? inform : fail)(x.request ? `Sent as request ${x.id} for an approver: ${x.why}` : x.started ? `Request ${x.id}: queued.` : `Request ${x.id} is kept, but was not started: ${x.why}.`); myReqPick = x.id; }
      else { const x = await api("requests", { kind: "processing", data }); inform(`Sent as request ${x.id}: a person decides; the answer comes to your inbox.`); myReqPick = x.id; }
      after();
    } catch (e) { bad.textContent = e.message; go.disabled = false; } };
}
async function savedOrders() {
  const el = $("#savedorders"); if (!el || !state.user) return; const orders = await api("orders").catch(() => []); if (!document.body.contains(el)) return;
  if ($("#ocount")) $("#ocount").textContent = orders.length ? `(${orders.length})` : "";
  el.innerHTML = `${orders.length ? `<ul class="olist">${orders.map(o => `<li><b title="${esc(o.name)}">${esc(o.name)}</b><span class="mute small">${new Date(o.created * 1000).toISOString().slice(0, 10)}, ${o.items.length} captures</span><span class="obtns"><button type="button" class="small" data-open="${o.id}" title="Put these captures in the basket, instead of what is in it">Open</button><button type="button" class="small" data-del="${o.id}" aria-label="Delete ${esc(o.name)}">Delete</button></span></li>`).join("")}</ul>` : `<p class="mute small">None yet: name the basket under Keep these captures, then Save as order.</p>`}`;
  el.querySelectorAll("[data-open]").forEach(b => b.onclick = () => { const o = orders.find(x => x.id === +b.dataset.open); basket.items = new Set(o.items); basket.kinds = new Set(o.kinds); keep(); showBasket(); window.scrollTo(0, 0); page.scrollTop = 0; });
  el.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => { if (confirm(`Delete the saved order ${orders.find(x => x.id === +b.dataset.del)?.name}?`)) { await api("orders/delete", { id: +b.dataset.del }); savedOrders(); } });
}
function basketEstimate(units, bytes) {          // what the basket uses of the allocation (44)
  const a = allowNow; if (!a) return { process: "", download: "" }; if (a.exempt) return { process: "Not limited (admin).", download: "Not limited (admin)." };
  const q = a.quota || {}, left = q.process_units ? q.process_units - a.process.units : null, gb = q.download_gb ? q.download_gb - a.download.bytes / 1e9 : null;
  const wait = a.cooldown_until ? ` Your next processing is possible after ${new Date(a.cooldown_until * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC.` : "";
  return { process: (left == null ? `${units} units (captures × ${REQUEST_METHODS.length} methods); processing is not limited for you.` : `${units} units (captures × ${REQUEST_METHODS.length} methods) of the ${Math.max(0, left).toLocaleString("en")} left of ${q.process_units.toLocaleString("en")} in ${a.process_days} days${units > left ? ": <b>more than is left</b>, so it becomes a request" : ""}.`) + wait,
    download: gb == null ? "Downloads are not limited for you." : `${size(bytes)} of the ${Math.max(0, gb).toFixed(2)} GB left of ${q.download_gb} GB in ${a.download_days} days${bytes / 1e9 > gb ? ": <b>more than is left</b>" : ""}.` };
}
const procChoice = { choice: "", priority: "normal", tried: false };       // the basket's Setup and Priority, kept while it is redrawn
function showBasket() {
  if (state.may !== "order") return;
  if (location.hash.split("?")[0] !== "#/basket") { location.hash = "#/basket"; return; }
  const box = $("#basket"); if (!box) return; const caps = [...basket.items].map(n => state.byName.get(n)).filter(Boolean);
  const done = caps.filter(c => c.processed), todo = caps.filter(c => !c.processed), direct = mayProcess();
  const kinds = [...new Set(done.flatMap(c => filesOf(c).map(kind)))].sort();
  const chosen = done.flatMap(c => filesOf(c).filter(p => basket.kinds.has(kind(p))).map(p => [c, p]));
  const total = chosen.reduce((n, [, p]) => n + p.size, 0), base = new URL(".", location.href.split("#")[0]).href;
  const id = orderId(chosen.map(([c, p]) => p.sha256 || c.name + p.file)), est = basketEstimate(todo.length * REQUEST_METHODS.length, total);
  const lines = ["#!/bin/sh", `# HYPSO Data Portal, order ${id}`, `# ${chosen.length} files, ${size(total)}. An interrupted download goes on when this is run again.`, "set -e",
    ...chosen.map(([c, p]) => `curl -fL -C - --create-dirs -o '${c.name}/${p.file.split("/").pop()}' '${base}${url(c, p.file)}'`),
    "cat > SHA256SUMS <<'EOF'", ...chosen.filter(([, p]) => p.sha256).map(([c, p]) => `${p.sha256}  ${c.name}/${p.file.split("/").pop()}`), "EOF", "sha256sum -c SHA256SUMS"].join("\n") + "\n";
  const head = [["name", "Capture"], ["time", "Time (UTC)"], ["place", "Place"], ["then", "Then"], ["size", "Files"]];
  const rows = caps.map(c => { const mine = c.processed ? filesOf(c).filter(p => basket.kinds.has(kind(p))) : []; return { c, name: c.name, place: place(c), time: stamp(c).replace(" UTC", ""), satellite: c.satellite || "", then: c.processed ? "download" : "process", files: mine.length, size: mine.reduce((n, p) => n + p.size, 0) }; });
  rows.sort((a, b) => { const x = a[orderSort.key], y = b[orderSort.key]; return (typeof x === "number" ? x - y : x.localeCompare(y)) * (orderSort.down ? -1 : 1); });
  const at = $(".ordersheet", box), was = at ? [at.scrollTop, at.scrollLeft] : null, reason = $("#breason", box)?.value || "";
  const words = basketFind.toLowerCase().split(/\s+/).filter(Boolean), hit = r => words.every(w => `${r.name} ${r.place} ${r.satellite} ${r.then}`.toLowerCase().includes(w));
  box.innerHTML = `<aside class="procfilters bside">${caps.length ? `<h2 class="procfh">Find</h2><div class="qfind"><label>Words<input type="search" id="bword" value="${esc(basketFind)}" placeholder="name, place, satellite"></label></div>` : ""}
    ${state.user && caps.length ? `<h2 class="procfh">Keep these captures</h2><div class="bkeep"><form class="save" id="save"><input name="name" aria-label="Name" placeholder="Name" maxlength="80" required><div class="qbtns"><button value="order">Save as order</button><button value="set">Save as new dataset</button></div><p class="problem" role="alert"></p></form>${datasetMenu(caps, "Add to existing dataset")}</div>` : ""}
    ${state.user ? `<h2 class="procfh">Saved orders <span class="mute small" id="ocount"></span></h2><div id="savedorders"></div>` : ""}</aside>
    <section class="proccenter"><p class="mute small qabout">${caps.length ? `Processed captures can be downloaded: as an order, by a script or as a list of links (on the right). The others can be processed: ${direct ? "directly within your allowance, and beyond it by a request that a person approves" : "by a request that a person approves"}.` : "Choose captures in Explore (Add to basket)."}</p>
    ${caps.length ? `<div class="proctable sheet ordersheet"><table><thead><tr>${head.map(([k, t]) => `<th aria-sort="${k === orderSort.key ? (orderSort.down ? "descending" : "ascending") : "none"}"><button type="button" data-osort="${k}">${t}<i>${k === orderSort.key ? (orderSort.down ? "▼" : "▲") : ""}</i></button></th>`).join("")}<th></th></tr></thead>
      <tbody>${rows.map(r => `<tr data-find="${esc(`${r.name} ${r.place} ${r.satellite} ${r.then}`.toLowerCase())}" ${hit(r) ? "" : "hidden"}><td><a href="#/captures/${encodeURIComponent(r.c.name)}" title="${esc(r.c.name)}${r.satellite ? `, ${esc(r.satellite)}` : ""}">${esc(r.c.name.replace(/_\d{4}-\d\d-\d\dT[\d-]+Z$/, ""))}</a></td><td class="nowrap">${esc(r.time)}</td><td class="bplace" title="${esc(r.place)}">${esc(r.place)}</td><td><span class="badge ${r.then === "process" ? "st-new" : "st-done"}">${r.then}</span></td><td class="n nowrap">${r.c.processed ? `${r.files} file${r.files === 1 ? "" : "s"}, ${size(r.size)}` : ""}</td><td><button type="button" class="x" data-drop="${esc(r.c.name)}" aria-label="Remove ${esc(r.c.name)}" title="Take out of the basket">×</button></td></tr>`).join("")}</tbody></table></div>` : `<div class="card bempty"><p>Nothing in the basket yet.</p><p class="mute small">Add captures in Explore${state.user ? ", or open a saved order on the left" : ""}.</p></div>`}</section>
    <aside class="procside bacts"><section class="card bsum"><div class="boxhead"><h2>In the basket</h2></div><p class="small">${caps.length ? `<b>${caps.length} capture${caps.length === 1 ? "" : "s"}</b>: ${done.length} to download${done.length ? ` (${size(total)} in the files chosen)` : ""}, ${todo.length} to process.` : "Nothing yet. Downloading and processing what is in the basket is done here."}</p>${caps.length ? `<div class="qbtns"><button type="button" id="empty">Empty the basket</button></div>` : ""}</section>
    ${done.length ? `<section class="card basketpart"><div class="boxhead"><h2>Download ${done.length} capture${done.length === 1 ? "" : "s"}</h2></div>
      <p class="fieldname">Which files</p><div class="cards" style="grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:.2rem;margin:0">${kinds.map(k => `<label><input type="checkbox" data-kind="${esc(k)}" ${basket.kinds.has(k) ? "checked" : ""}> ${esc(k)}</label>`).join("")}</div>
      <p><b>${chosen.length} files, ${size(total)}</b> <span class="mute">order ${id}</span></p>${est.download ? `<p class="mute small">${est.download}</p>` : ""}
      ${orderNote(done.length)}<p class="problem" id="orderbad" role="alert"></p>${state.scripts ? "" : `<p class="mute">Downloads by script are switched off here: download files on the page of each capture.</p>`}<div class="row formbtns">${state.scripts ? `<button class="primary" id="script" ${chosen.length ? "" : "disabled"}>Download script (curl)</button><button id="list" ${chosen.length ? "" : "disabled"}>File list</button>` : ""}</div>
      ${state.scripts ? `<div class="precopy"><pre>${esc(lines.split("\n").slice(0, 8).join("\n"))}${lines.split("\n").length > 8 ? "\n…" : ""}</pre><button type="button" class="small" id="copycmd" ${chosen.length ? "" : "disabled"} title="Copy the whole script, with its download key">Copy</button></div>` : ""}</section>` : ""}
    ${todo.length ? `<section class="card basketpart"><div class="boxhead"><h2>Process ${todo.length} capture${todo.length === 1 ? "" : "s"}</h2></div>
      <p class="mute small">${est.process}</p>${setupChoice(procChoice.choice, procChoice.priority)}${todo.some(c => c.satellite === "HYPSO-1") ? `<p class="mute small">HYPSO-1: atmospheric correction is not developed yet; it may only give Level 1.</p>` : ""}
      <div class="fieldgrid"><label class="wide">What it is for, and anything special${direct ? " (needed for a request)" : ""}<textarea id="breason" rows="3" maxlength="2000">${esc(reason)}</textarea></label></div><label class="check" title="After the processing, the portal's analysis pages of the captures it processed, made one request at a time when the machine has room; the Inbox tells you"><input type="checkbox" id="bpages" checked> Also make the analysis pages of these captures afterwards</label><p class="problem" id="processbad" role="alert"></p>
      <div class="row formbtns">${direct ? `<button class="primary" data-run="queue">Process: queue</button>${mayNow() ? `<button data-run="now">Process now in the background</button>` : ""}<button data-run="request">Send as a request</button>` : `<button class="primary" data-run="request">Send request</button>`}</div></section>` : ""}</aside>`;
  const bc = $("#bn-basket"); if (bc) bc.textContent = caps.length;
  const bw = $("#bword", box); if (bw) bw.oninput = () => { basketFind = bw.value; const w = basketFind.toLowerCase().split(/\s+/).filter(Boolean); box.querySelectorAll(".ordersheet tbody tr").forEach(t => { t.hidden = !w.every(x => t.dataset.find.includes(x)); }); };
  if ($("#save", box)) $("#save", box).onsubmit = async e => { e.preventDefault(); const name = e.target.name.value, note = $("#save .problem", box); try { if (e.submitter?.value === "set") { await api("sets/add", { name, captures: [...basket.items] }); await loadSets(); okText(note, "Saved under Datasets."); } else { await api("orders", { name, items: [...basket.items], kinds: [...basket.kinds] }); okText(note, "Saved."); savedOrders(); } } catch (err) { note.classList.remove("ok"); note.textContent = err.message; } };
  wireSetMenu(box, () => [...basket.items]);
  if ($("#empty", box)) $("#empty", box).onclick = () => { if (confirm("Take everything out of the basket?")) { basket.items.clear(); keep(); showBasket(); } };
  if ($("#copycmd", box)) $("#copycmd", box).onclick = async e => {
    const b = e.currentTarget; try { const text = useKey(await placeOrder(), lines); await copyText(text); b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy"; }, 1500); } catch (err) { $("#orderbad", box).textContent = err.message; }
  };
  const take = async (name, text) => { try { const key = await placeOrder(); saveText(name, useKey(key, text)); } catch (e) { $("#orderbad", box).textContent = e.message; } };
  if (state.scripts && $("#script", box)) { $("#script", box).onclick = () => take(`hypso_order_${id}.sh`, lines); $("#list", box).onclick = () => take(`hypso_order_${id}.txt`, chosen.map(([c, p]) => base + url(c, p.file)).join("\n") + "\n"); }
  box.querySelectorAll("[data-run]").forEach(b => b.onclick = async () => {
    const how = b.dataset.run, text = $("#breason", box).value, bad = $("#processbad", box); bad.textContent = "";
    const data = { captures: todo.map(c => `${c.name} ${c.satellite}`), methods: REQUEST_METHODS.map(m => m[0]), mask: true, reason: text, ...setupData(procChoice.choice, procChoice.priority), ...($("#bpages", box)?.checked ? { pages: true } : {}) };
    if (how === "request" && !text.trim()) { bad.textContent = "Please say what it is for."; return; }
    if (how === "now" && !confirm(`Process ${todo.length} captures now, beside what is running?\n\nBoth get slower, and the machine is shared with others. Queue them instead unless it is urgent.`)) return;
    box.querySelectorAll("[data-run]").forEach(x => { x.disabled = true; });
    try {
      let said;
      if (how === "request") { const r = await api("requests", { kind: "processing", data }); said = `Sent as request ${r.id}: a person decides; the answer comes to your inbox.`; }
      else { const r = await api("process", { data, mode: how }); said = r.request ? `Sent as request ${r.id} for an approver: ${r.why}` : r.started ? `Request ${r.id}: ${r.started === "now" ? "processing started" : "queued"}.` : `Request ${r.id} is kept, but was not started: ${r.why}. Start it again from your requests.`; }
      todo.forEach(c => basket.items.delete(c.name)); keep(); (/was not started/.test(said) ? fail : inform)(said); if (allowNow) api("usage").then(a => { allowNow = a; showBasket(); }).catch(() => {}); showBasket();
    } catch (e) { bad.textContent = e.message; box.querySelectorAll("[data-run]").forEach(x => { x.disabled = false; }); }
  });
  box.querySelectorAll("[data-kind]").forEach(i => i.onchange = () => { i.checked ? basket.kinds.add(i.dataset.kind) : basket.kinds.delete(i.dataset.kind); keep(); showBasket(); });
  for (const [k, n] of [["choice", "setupchoice"], ["priority", "priority"]]) { const s = $(`[name=${n}]`, box); if (s) s.onchange = () => { procChoice[k] = s.value; }; }
  if (todo.length && state.user && !setupInfo && !procChoice.tried) { procChoice.tried = true; loadSetup().then(() => { if (location.hash.startsWith("#/basket")) showBasket(); }).catch(() => {}); }
  box.querySelectorAll("[data-osort]").forEach(b => b.onclick = () => { const k = b.dataset.osort; if (orderSort.key === k) orderSort.down = !orderSort.down; else Object.assign(orderSort, { key: k, down: ["time", "files", "size"].includes(k) }); showBasket(); $(`[data-osort="${k}"]`, box).focus({ preventScroll: true }); });
  if (was && $(".ordersheet", box)) { const el = $(".ordersheet", box); [el.scrollTop, el.scrollLeft] = was; }
  box.querySelectorAll("[data-drop]").forEach(b => b.onclick = () => { toggleBasket([b.dataset.drop], false); showBasket(); });
  savedOrders();
}
function saveText(name, text) { if (demo) text = demo.text(name, text); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }

// ---------------------------------------------------------------- pointing at a tile shows its picture large; can be turned off
const zooms = () => read("zoom", true);
const zoomButton = () => `<button type="button" class="zoombtn ${zooms() ? "on" : ""}" data-zoom aria-pressed="${zooms()}" title="Enlarge pictures when pointing at them" aria-label="Enlarge pictures when pointing at them"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M10.5 7.5v6M7.5 10.5h6"/></svg></button>`;
let zoomBox = null, zoomAt = null, zoomTimer;
function zoomOff() { clearTimeout(zoomTimer); zoomAt = null; if (zoomBox) zoomBox.remove(); zoomBox = null; }
document.addEventListener("pointerover", e => {
  const pic = e.target.closest?.(".thumb, .figures figure, .previews a"); if (pic === zoomAt) return; zoomOff();
  if (!pic || e.pointerType !== "mouse" || !zooms()) return;
  const figure = pic.matches(".thumb") ? null : pic.querySelector("img"), c = figure ? null : state.byName.get(pic.dataset.n || decodeURIComponent((pic.getAttribute("href") || "").split("/captures/")[1] || "")); if (!figure && (!c || !c.hasImages)) return;
  zoomAt = pic;
  zoomTimer = setTimeout(() => {
    const img = new Image(); img.alt = "";
    img.onload = () => {
      if (zoomAt !== pic || !document.body.contains(pic)) return;
      const r = pic.getBoundingClientRect(), W = innerWidth, H = innerHeight, gap = 12, side = Math.max(r.left, W - r.right) - 2 * gap, k = Math.min((figure ? 0.86 : 0.68) * H / img.naturalHeight, Math.min(side, figure ? 900 : 560) / img.naturalWidth, figure ? 1.5 : 3); if (side < 160) return;
      const w = img.naturalWidth * k, h = img.naturalHeight * k, box = document.createElement("div"); box.className = "zoomed"; box.innerHTML = `<div class="cap">${figure ? esc(figure.alt || pic.textContent) : heading(c)}</div>`; img.style.width = w + "px"; img.style.height = h + "px"; box.prepend(img); (document.fullscreenElement || document.body).appendChild(box); zoomBox = box;
      const b = box.getBoundingClientRect(), right = W - r.right > r.left; box.style.left = (right ? r.right + gap : r.left - gap - b.width) + "px"; box.style.top = Math.max(8, Math.min(H - b.height - 8, r.top + r.height / 2 - b.height / 2)) + "px";
    };
    img.src = figure ? figure.src : tilePicture(c) || url(c, "images/map.webp");
  }, 300);
});
for (const type of ["scroll", "pointerdown", "wheel"]) document.addEventListener(type, zoomOff, { capture: true, passive: true });
document.addEventListener("pointerleave", zoomOff); window.addEventListener("hashchange", zoomOff);
document.addEventListener("click", e => { if (e.target.closest("[data-keys]")) keyHelp(); });
document.addEventListener("click", e => {
  if (!e.target.closest("[data-zoom]")) return; const on = !zooms(); try { localStorage.setItem("hypso.zoom", JSON.stringify(on)); } catch { /* */ }
  document.querySelectorAll("[data-zoom]").forEach(b => { b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
});

// ---------------------------------------------------------------- map and globe
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const COLORS = {
  satellite: ["match", ["get", "satellite"], "HYPSO-1", "#e0751a", "HYPSO-2", "#6d4bd1", "#777"],
  cloud: ["case", ["==", ["get", "cloud"], null], "#777", ["interpolate", ["linear"], ["get", "cloud"], 0, "#1f7a4d", 0.5, "#d9a62b", 1, "#9aa5b1"]],
  date: ["interpolate", ["linear"], ["get", "ms"], Date.UTC(2022, 0), "#2b3f8c", Date.UTC(2026, 11), "#f0b429"],
  matchups: ["case", [">", ["get", "matchups"], 0], "#b83280", "#777"],
};
const ON_DARK = ["match", ["get", "satellite"], "HYPSO-1", "#ffb066", "HYPSO-2", "#b9a3ff", "#ccc"];   // the satellites' colours on dark maps
// base maps: "plain" comes with the portal; the others are tiles that the browser loads from elsewhere, so only when chosen
const DEM_TILES = "https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png", DEM_CREDIT = '<a href="https://registry.opendata.aws/terrain-tiles/">Terrain: AWS Terrain Tiles</a> (SRTM, GMTED2010, ETOPO1)';
const BASES = {
  plain: { title: "Plain map" },
  osm: { title: "Street map (OSM)", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], maxzoom: 18, by: "© OpenStreetMap contributors" },
  topo: { title: "Topographic (OpenTopoMap)", tiles: ["a", "b", "c"].map(k => `https://${k}.tile.opentopomap.org/{z}/{x}/{y}.png`), maxzoom: 16, by: "© OpenStreetMap contributors, SRTM; style © OpenTopoMap (CC-BY-SA)" },
  blue: { title: "Blue Marble (NASA)", tiles: ["https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg"], maxzoom: 8, by: "NASA GIBS, Blue Marble" },
};
// the street map has no dark version: in dark mode it is inverted (with the hues kept); the topographic map and the satellite picture stay
const isDark = () => document.documentElement.dataset.theme === "dark";
function darkBase(map) {
  if (!map.getLayer("base")) return; const on = isDark() && !["blue", "topo"].includes(map.baseKey), put = (k, v) => map.setPaintProperty("base", "raster-" + k, v);
  put("brightness-min", on ? 0.92 : 0); put("brightness-max", on ? 0.06 : 1); put("hue-rotate", on ? 180 : 0); put("saturation", on ? -0.35 : 0); put("contrast", on ? -0.08 : 0);
}
function setBase(map, key) {
  if (!BASES[key]) key = "plain";
  if (map.getLayer("base")) map.removeLayer("base"); if (map.getSource("base")) map.removeSource("base");
  map.baseKey = key; const b = BASES[key];
  if (b.tiles) { map.addSource("base", { type: "raster", tiles: b.tiles, tileSize: 256, maxzoom: b.maxzoom, attribution: b.by }); map.addLayer({ id: "base", type: "raster", source: "base" }, map.getLayer("night") ? "night" : "fp-fill"); darkBase(map); }
  showColours(map);   // below everything else
  if (map.nightCanvas && nightOn(map)) showNight(map);   // the city lights: with Blue Marble only
}
const baseStart = () => BASES[read("base", "plain")] ? read("base", "plain") : "plain";
const baseControl = () => `<select id="base" aria-label="Base map">${Object.entries(BASES).map(([k, b]) => `<option value="${k}" ${k === baseStart() ? "selected" : ""}>${b.title}</option>`).join("")}</select>`;
function chooseBase(map, key) { setBase(map, key); try { localStorage.setItem("hypso.base", JSON.stringify(key)); } catch { /* */ } for (const s of document.querySelectorAll("select#base")) s.value = key; }
function wireBase(map) { setBase(map, baseStart()); $("#base").onchange = e => chooseBase(map, e.target.value); baseButton(map); }
// the base maps also from a button on the map itself (under the zoom buttons), as on most map sites; the same choice as View, Map
function baseButton(map) {
  if (map.baseBox) return;
  const box = map.baseBox = document.createElement("div"); box.className = "maplibregl-ctrl maplibregl-ctrl-group basectl";
  box.innerHTML = `<button type="button" title="Base map" aria-label="Base map" aria-haspopup="true" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z"/><path d="M9 4v13.5M15 6.5V20"/></svg></button><div class="basepick" role="menu" hidden></div>`;
  const btn = box.firstChild, list = box.lastChild;
  const close = () => { list.hidden = true; btn.setAttribute("aria-expanded", "false"); };
  btn.onclick = e => { e.stopPropagation(); if (!list.hidden) return close(); list.innerHTML = `<b>Base map</b>` + Object.entries(BASES).map(([k, b]) => `<button type="button" role="menuitemradio" aria-checked="${k === map.baseKey}" data-k="${k}">${esc(b.title)}</button>`).join(""); list.hidden = false; btn.setAttribute("aria-expanded", "true"); };
  list.onclick = e => { e.stopPropagation(); const k = e.target.closest("[data-k]")?.dataset.k; if (k) { chooseBase(map, k); close(); } };
  map.getContainer().addEventListener("pointerdown", e => { if (!box.contains(e.target)) close(); });
  box.addEventListener("keydown", e => { if (e.key === "Escape" && !list.hidden) { e.stopPropagation(); e.closedSomething = true; close(); btn.focus(); } });
  map.addControl({ onAdd: () => box, onRemove: () => box.remove() }, "top-right");
}
function makeMap(el, { globe = read("globe", true), colour = "satellite", day = false } = {}) {   // day: never the night side or the sun (the home page, a capture's own map)
  const map = new maplibregl.Map({
    container: el, attributionControl: { compact: true }, maxZoom: 14, center: [10, 35], zoom: 1.4, canvasContextAttributes: { preserveDrawingBuffer: true },
    style: { version: 8, projection: { type: globe ? "globe" : "mercator" }, sources: {
        land: { type: "geojson", data: state.land, attribution: "Natural Earth, place names © OpenStreetMap contributors" },
        fp: { type: "geojson", data: empty(), promoteId: "name" }, pt: { type: "geojson", data: empty(), cluster: true, clusterRadius: 34, clusterMaxZoom: 4 }, heat: { type: "geojson", data: empty() }, one: { type: "geojson", data: empty() }, peek: { type: "geojson", data: empty() }, mine: { type: "geojson", data: empty() }, sites: { type: "geojson", data: { type: "FeatureCollection", features: state.sites.map(s => ({ type: "Feature", properties: { name: s.name.replace(/_/g, " "), network: s.network }, geometry: { type: "Point", coordinates: [s.lon, s.lat] } })) } } },
      layers: [{ id: "sea", type: "background", paint: { "background-color": css("--sea") } },
        { id: "land", type: "fill", source: "land", paint: { "fill-color": css("--land"), "fill-outline-color": css("--line") } },
        { id: "fp-fill", type: "fill", source: "fp", minzoom: 2.5, paint: { "fill-color": COLORS[colour], "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.5, 0.18] } },
        { id: "fp-line", type: "line", source: "fp", minzoom: 2.5, paint: { "line-color": COLORS[colour], "line-width": 1.2 } },
        { id: "heat", type: "heatmap", source: "heat", maxzoom: 10, layout: { visibility: "none" }, paint: { "heatmap-weight": 1, "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 0, 0.12, 4, 0.3, 9, 1.2], "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 0, 22, 3, 34, 6, 45, 9, 60], "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.75, 10, 0],
          "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(68,1,84,0)", 0.12, "rgba(68,1,84,0.55)", 0.3, "rgb(59,82,139)", 0.55, "rgb(33,145,140)", 0.8, "rgb(94,201,98)", 1, "rgb(253,231,37)"] } },   /* viridis */
        { id: "cluster", type: "circle", source: "pt", maxzoom: 5, filter: ["has", "point_count"], paint: { "circle-color": "#0b6e8f", "circle-opacity": 0.85, "circle-radius": ["step", ["get", "point_count"], 11, 10, 15, 50, 20] } },
        { id: "point", type: "circle", source: "pt", maxzoom: 5, filter: ["!", ["has", "point_count"]], paint: { "circle-color": COLORS[colour], "circle-radius": 4.5, "circle-stroke-color": "#fff", "circle-stroke-width": 1 } },
        { id: "cluster-count", type: "symbol", source: "pt", maxzoom: 5, filter: ["has", "point_count"], layout: { "text-field": ["to-string", ["get", "point_count"]], "text-font": ["Open Sans Bold"], "text-size": 12, "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": "#fff" } },
        { id: "one-halo", type: "line", source: "one", paint: { "line-color": "#15222e", "line-width": 5.5, "line-opacity": 0.55 } },
        { id: "one-line", type: "line", source: "one", paint: { "line-color": "#ffb300", "line-width": 3 } },
        { id: "peek-halo", type: "line", source: "peek", paint: { "line-color": "#15222e", "line-width": 6, "line-opacity": 0.6 } },
        { id: "peek-line", type: "line", source: "peek", paint: { "line-color": "#00e5ff", "line-width": 3 } },
        { id: "mine-fill", type: "fill", source: "mine", paint: { "fill-color": ["get", "colour"], "fill-opacity": 0.12 } },
        { id: "mine-line", type: "line", source: "mine", paint: { "line-color": ["get", "colour"], "line-width": 2.2, "line-dasharray": [3, 1.5] } },
        { id: "mine-name", type: "symbol", source: "mine", minzoom: 3, layout: { "text-field": ["get", "name"], "text-font": ["Open Sans Bold"], "text-size": 12 }, paint: { "text-color": ["get", "colour"], "text-halo-color": "#fff", "text-halo-width": 1.4 } },
        { id: "sites", type: "circle", source: "sites", minzoom: 4, paint: { "circle-color": "#fff", "circle-radius": 4, "circle-stroke-color": "#d11149", "circle-stroke-width": 2.5 } }] } });
  map.addControl(new maplibregl.NavigationControl(), "top-right");
  padControl(map);
  // the coordinates under the mouse
  // and the scale of distances (MapLibre's, which follows zoom and latitude), in the same corner
  const where = document.createElement("div"); where.className = "where-mouse"; el.appendChild(where); const xy = document.createElement("span"); xy.className = "xy"; xy.hidden = true;
  const scale = new maplibregl.ScaleControl({ maxWidth: 110, unit: "metric" }); map.addControl(scale, "bottom-left"); const bar = scale._container; if (bar) where.appendChild(bar); where.appendChild(xy);
  map.showScale = () => { if (bar) bar.hidden = !extras().scale; where.hidden = (!bar || bar.hidden) && xy.hidden; }; map.showScale();
  map.on("mousemove", e => { const { lng, lat } = e.lngLat.wrap(); xy.hidden = !extras().coords || !isFinite(lat); if (!xy.hidden) { const h = map.getTerrain?.() ? map.queryTerrainElevation?.(e.lngLat) : null; xy.textContent = `${degrees(lat, "N", "S")}, ${degrees(lng, "E", "W")}${h != null && isFinite(h) ? `, ${Math.round(h / (map.getTerrain().exaggeration || 1))} m` : ""}`; } map.showScale(); }); map.on("mouseout", () => { xy.hidden = true; map.showScale(); });
  const fold = () => el.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"); map.once("load", () => setTimeout(fold, 30)); map.once("idle", fold);   // the credits: a click on the dot
  const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 });
  map.on("mouseenter", "sites", e => tip.setLngLat(e.features[0].geometry.coordinates).setHTML(`<b>${esc(e.features[0].properties.network)}</b><br>${esc(e.features[0].properties.name)}`).addTo(map));
  map.on("mouseleave", "sites", () => tip.remove());
  map.isGlobe = globe; state.maps.push(map); ready(map).then(() => state.maps.includes(map) && addExtras(map));
  map.dayOnly = day; return map;
}
// latitude and longitude lines, and names (Natural Earth, from the portal itself): options of every map
// the Show menu keeps its choices for maps, and apart for the gallery (which starts with those of the maps)
const EXTRAS = { key: "extras", hidden: "outlinesHidden" };
/* touch: the browser also sends mouse-over to what is under the finger when a tap ends (e.g. a tile that slid there as the
   drawer opened); pointing previews are for a mouse only, so they are ignored just after a touch */
let touchedAt = 0; addEventListener("pointerdown", e => { if (e.pointerType && e.pointerType !== "mouse") touchedAt = Date.now(); }, true); addEventListener("touchstart", () => { touchedAt = Date.now(); }, { capture: true, passive: true });
const noHover = matchMedia("(hover: none)"), byTouch = () => noHover.matches || Date.now() - touchedAt < 1000;   /* phones and tablets: never */
const kept = () => { const x = read(EXTRAS.key, null) ?? read("extras", {}); if (x.chosenColour === "#ffd23f") delete x.chosenColour; if (x.rgbFocus) { x.focus ??= "pictures"; delete x.rgbFocus; } return x; };   // the old usual colour
const EXTRA_DEFAULTS = { pins: "off", dense: "fade", grid: false, labels: false, sites: true, density: "normal", dots: true, counts: true, heat: false, heatOpacity: 1, marksAway: true, outlineOpacity: 1, rgbMost: 40, focus: "off", noOverlap: false, gridText: true, space: true, night: false, sun: false, coords: true, pad: true, scale: true, me: false, chosen: true, openOnly: true, pointed: true, pointedColour: "#00e5ff", dotColour: "#0b6e8f", outlineColour: null, chosenColour: "#ffb300", shade: true, shadeColour: null, shadeStrength: 0.7, tip: true, air: 0.5 };
const extras = () => ({ ...EXTRA_DEFAULTS, ...kept() });
let names = null;                              // loaded when first wanted
const GRID_STEPS = [[2, 30], [3.2, 15], [4.4, 10], [5.4, 5], [6.6, 2], [7.8, 1], [9, 0.5], [10, 0.2], [99, 0.1]];
const GRID_SIZES = GRID_STEPS.map(g => g[1]), DENSITIES = [["sparse", "Sparse"], ["normal", "Normal"], ["dense", "Dense"], ["very", "Very dense"], ...GRID_SIZES.map(v => [String(v), `every ${v}°`])];
function gridStep(map) {                     // by zoom and density, or fixed; never more than about 60 lines across the view
  const z = map.getZoom(), d = extras().density, b = map.getBounds(), k = { sparse: -1, normal: 0, dense: 1, very: 2 }[d], at = GRID_STEPS.findIndex(g => z < g[0]);
  const want = k == null ? +d || 10 : GRID_SIZES[Math.max(0, Math.min(GRID_SIZES.length - 1, at + k))], least = Math.min(180, Math.max(b.getEast() - b.getWest(), b.getNorth() - b.getSouth())) / 60;
  return Math.max(want, Math.min(...GRID_SIZES.filter(v => v >= least)));
}
function gridLines(map) {
  const step = gridStep(map), all = step >= 5, b = map.getBounds(), down = v => Math.floor(v / step) * step, up = v => Math.ceil(v / step) * step, f = v => +v.toFixed(1);
  let w = -180, e = 180, so = -90 + step, n = 90 - step; if (!all) { const cx = map.getCenter().lng, half = Math.min(60, Math.max(b.getEast() - cx, cx - b.getWest()) + step); w = down(cx - half); e = up(cx + half); so = Math.max(-85, down(b.getSouth() - step)); n = Math.min(85, up(b.getNorth() + step)); }
  const fine = Math.min(step, 2), out = [], line = (coords, label) => out.push({ type: "Feature", properties: { label }, geometry: { type: "LineString", coordinates: coords } }), run = (a, z) => { const r = []; for (let v = a; v < z - 1e-9; v += fine) r.push(v); r.push(z); return r; };
  for (let x = w; x < e + (all ? -1e-9 : 1e-9); x += step) { const k = ((f(x) + 540) % 360) - 180, v = Math.abs(f(k)); line(run(all ? -85 : so, all ? 85 : n).map(y => [x, y]), v === 0 || v === 180 ? `${v}°` : `${v}° ${k < 0 ? "W" : "E"}`); }
  for (let y = so; y <= n + 1e-9; y += step) { const v = Math.abs(f(y)); line(run(w, e).map(x => [x, y]), v ? `${v}° ${y < 0 ? "S" : "N"}` : "0°"); }
  return { type: "FeatureCollection", features: out };
}
function addExtras(map) {
  if (map.getSource("grid")) return;
  map.addSource("grid", { type: "geojson", data: empty() }); map.addSource("names", { type: "geojson", data: empty(), attribution: "Names: Natural Earth" });
  const font = ["Open Sans Regular"], text = { "text-color": "#1b2a36", "text-halo-color": "#ffffffd9", "text-halo-width": 1.6 }, zoom = ["zoom"];
  map.addLayer({ id: "grid", type: "line", source: "grid", paint: { "line-color": "#4b6373", "line-opacity": 0.55, "line-width": 0.8 } });
  map.addLayer({ id: "grid-text", type: "symbol", source: "grid", layout: { "symbol-placement": "line", "symbol-spacing": 320, "text-field": ["get", "label"], "text-font": font, "text-size": 11, "text-max-angle": 60 }, paint: text });
  const layer = (id, kind, min, max, filter, layout, paint = {}) => map.addLayer({ id, type: "symbol", source: "names", minzoom: min, maxzoom: max, filter: ["all", ["==", ["get", "kind"], kind], ...filter], layout: { "text-field": ["get", "name"], "text-font": font, "symbol-sort-key": ["get", "rank"], "text-max-width": 8, "text-padding": 4, ...layout }, paint: { ...text, ...paint } });
  layer("name-sea", "s", 0, 9, [["<=", ["get", "rank"], ["step", zoom, 1, 3, 3, 4.5, 5, 6, 9]]], { "text-size": 12, "text-letter-spacing": 0.08 }, { "text-color": "#2c6a8c" });
  layer("name-country", "c", 1, 7, [["<=", ["get", "rank"], ["+", zoom, 1.5]]], { "text-size": ["interpolate", ["linear"], zoom, 1, 10, 5, 14], "text-transform": "uppercase", "text-letter-spacing": 0.05 });
  layer("name-place", "p", 3.5, 24, [["<=", ["get", "rank"], ["step", zoom, 1, 4.5, 2, 5.2, 3, 6, 4, 7, 10]]], { "text-size": 12, "text-anchor": "left", "text-offset": [0.5, 0] });
  map.addLayer({ id: "place-dot", type: "circle", source: "names", minzoom: 3.5, filter: ["all", ["==", ["get", "kind"], "p"], ["<=", ["get", "rank"], ["step", zoom, 1, 4.5, 2, 5.2, 3, 6, 4, 7, 10]]], paint: { "circle-radius": 2.2, "circle-color": "#1b2a36", "circle-stroke-color": "#fff", "circle-stroke-width": 1 } }, "name-sea");
  map.on("moveend", () => extras().grid && map.getSource("grid").setData(gridLines(map)));
  /* the height of the ground (and the sea floor): AWS Terrain Tiles (Terrarium), from SRTM, GMTED2010 and ETOPO1; asked for only when on.
     Two sources, as MapLibre advises: one for the terrain, one for the hillshade. TODO (TODO.md): our own tiles from Copernicus GLO-30 */
  const dem = { type: "raster-dem", tiles: [DEM_TILES], tileSize: 256, maxzoom: 15, encoding: "terrarium", attribution: DEM_CREDIT };
  map.addSource("dem", dem); map.addSource("dem-shade", { ...dem });
  map.addLayer({ id: "hillshade", type: "hillshade", source: "dem-shade", layout: { visibility: "none" }, paint: { "hillshade-exaggeration": 0.45, "hillshade-shadow-color": "#0b1620", "hillshade-highlight-color": "#ffffff" } }, map.getLayer("fp-fill") ? "fp-fill" : undefined);
  showExtras(map); showColours(map); showSpace(map); showMe(map); showNight(map);
}
/* the height of the ground: one choice for every map and view (hypso.terrain), not per view as the rest of View: Heights
   (none, or where the heights come from), then hillshade and 3D terrain, which need heights. Before 2026-12-06 kept in hypso.extras */
const DEM_SOURCES = [["none", "None"], ["aws", "AWS Terrain Tiles (SRTM, GMTED2010, ETOPO1)"], ["copernicus", "Copernicus GLO-30 (not yet available)", true]];
function terrainSet() {
  const t = read("terrain", null); if (t) return { dem: "none", hillshade: true, terrain: false, relief: 1.5, ...t };
  const old = read("extras", {}); return { dem: old.terrain || old.hillshade ? "aws" : "none", hillshade: old.hillshade ?? true, terrain: !!old.terrain, relief: old.relief || 1.5 };
}
const terrainNow = () => { const t = terrainSet(), on = DEM_SOURCES.some(([k, , off]) => k === t.dem && k !== "none" && !off); return { shade: on && !!t.hillshade, d3: on && !!t.terrain, relief: +t.relief || 1.5 }; };
function terrainControls() {                    // every Terrain menu on the page shows the same
  const t = terrainSet(), on = t.dem !== "none";
  document.querySelectorAll(".terrainset").forEach(box => {
    $("[data-demsource]", box).value = t.dem;
    box.querySelectorAll("[data-terrain]").forEach(i => { i.checked = !!t[i.dataset.terrain]; i.disabled = !on; i.closest("label").classList.toggle("off", !on); i.closest("label").title = on ? i.dataset.tip : "Choose where the heights come from first"; });
    const rel = $("[data-relief]", box); rel.value = t.relief; $("[data-reliefv]", box).textContent = t.relief; rel.closest("label").hidden = !(on && t.terrain);
  });
}
function wireTerrain(d) {
  const box = $(".terrainset", d); if (!box) return;
  const put = v => { try { localStorage.setItem("hypso.terrain", JSON.stringify({ ...terrainSet(), ...v })); } catch { /* */ } terrainControls(); state.maps.forEach(showExtras); };
  $("[data-demsource]", box).onchange = e => put({ dem: e.target.value });
  box.querySelectorAll("[data-terrain]").forEach(i => i.onchange = () => put({ [i.dataset.terrain]: i.checked }));
  $("[data-relief]", box).oninput = e => put({ relief: +e.target.value });
  terrainControls();
}
async function showExtras(map) {
  map.showScale?.(); const x = extras(); if (!map.getSource("grid")) return;
  const tn = terrainNow(); if (map.getLayer("hillshade")) map.setLayoutProperty("hillshade", "visibility", tn.shade ? "visible" : "none");
  if (map.getSource("dem")) { const want = tn.d3 ? { source: "dem", exaggeration: tn.relief } : null, now = map.getTerrain?.(); if (!want !== !now || (want && now.exaggeration !== want.exaggeration)) map.setTerrain(want); }
  for (const [l, v] of [["grid", x.grid], ["grid-text", x.grid && x.gridText]]) map.setLayoutProperty(l, "visibility", v ? "visible" : "none"); if (x.grid) map.getSource("grid").setData(gridLines(map));
  for (const l of ["name-sea", "name-country", "name-place", "place-dot"]) map.setLayoutProperty(l, "visibility", x.labels ? "visible" : "none");
  if (x.labels) { names ||= fetch("vendor/labels.json").then(r => r.json()).then(l => ({ type: "FeatureCollection", features: l.map(([kind, name, lon, lat, rank]) => ({ type: "Feature", properties: { kind, name, rank }, geometry: { type: "Point", coordinates: [lon, lat] } })) })).catch(() => { names = null; return empty(); }); const data = await names; if (state.maps.includes(map)) map.getSource("names").setData(data); }
}
const empty = () => ({ type: "FeatureCollection", features: [] });
const ready = map => map.isStyleLoaded() ? Promise.resolve() : new Promise(r => map.once("load", r));
function project(map, globe) { map.setProjection({ type: globe ? "globe" : "mercator" }); map.isGlobe = globe; showSpace(map); }
function setGlobe(map, on) { project(map, on); try { localStorage.setItem("hypso.globe", JSON.stringify(on)); } catch { /* */ } }
// the same button on every map: globe or flat, kept for all
// the view options on a map can be folded; kept for all maps
// controls above, the map below; "Wide" gives it the whole width (kept for both pages)
// the bar above a map (all maps but Explore's): Map, Captures, Tools and Places, as the folds of Explore's View and Places tabs
const barMenu = (title, body) => `<details class="barmenu"><summary>${title}</summary><div>${body}</div></details>`;
const mapBox = (player, more, inner) => { const x = showParts(...more); return `<div class="lbar">${player}<span class="grow"></span><button type="button" class="widen"></button><div class="showmenu barmenus">${barMenu("Map", `<label class="vrow"><span>Base map</span>${baseControl()}</label><div class="vrow"><span>Shape</span><button type="button" id="lglobe"></button></div>${x.map}`)}${barMenu("Terrain", x.terrain)}${barMenu("Captures", x.captures)}${barMenu("Tools", x.tools + x.reset)}</div>${GOTO}<span class="lselects">${inner.selects}</span></div><div class="lmap"><div class="map"></div><div class="maplegend" hidden></div>${inner.over || ""}</div>` };
// arrow buttons on the map, under the zoom: move (held: on and on), turn and tilt; folded to one button (remembered), or
// hidden altogether in Show ("arrow buttons on the map"); not in satellite view, where the satellite moves the camera
// Layers (the map in Explore): whole groups hidden and shown at once, H for the captures. What is drawn within a group stays
// as set under View; a hidden group comes back as it was. The first four are held here: every change of a layer's visibility
// goes through a gate that keeps a hidden group hidden; the others are View's own switches (the same setting, both places).
const LAYERS = [["captures", "Captures", "outlines, shading, dots, numbers, pins, heatmap, dense areas", ["fp-fill", "fp-line", "cluster", "point", "cluster-count", "heat", "pins"], "nocaptures"],
  ["pictures", "Pictures", "the RGB pictures on the map", [], "nopictures"], ["selected", "Selected", "the outlines of the selected captures", ["tick-fill", "tick-line", "tick-pt"], "noselected"],
  ["mine", "My places", "your own pins and areas", ["mine-fill", "mine-line", "mine-name"], "nomine"], ["sites", "Calibration sites", "AERONET-OC and other sites", ["sites"], "nosites"], ["satnow", "HYPSO now", "where the satellites are, with their track 50 min back and ahead", ["satnow-past", "satnow-next", "satnow-dot", "satnow-name", "satnow-3d", "satnow-hit"], "nosatnow"]];
const VIEW_LAYERS = [["tip", "Name and picture", "when pointing at a capture (T)"], ["labels", "Place names", ""], ["grid", "Grid", "latitude and longitude"], ["night", "Night side", "at the time of the capture shown"]];
const layersOff = () => new Set(read("layersOff", [])), capsOff = () => layersOff().has("captures");
function orbitOf(s) {                          // where a satellite is at a time (ms), from its TLE: SGP4's secular J2/J4 terms and the drag of line 1; a few km off
  const f = (l, a, b) => +s[l].slice(a, b), D = Math.PI / 180, J2 = 1.082616e-3, J4 = -1.65597e-6, XKE = 60 / Math.sqrt(6378.135 ** 3 / 398600.8), RE = 6378.135;
  const yy = f("line1", 18, 20), t0 = Date.UTC(yy < 57 ? 2000 + yy : 1900 + yy, 0, 1) + (f("line1", 20, 32) - 1) * 864e5, ndot = +s.line1.slice(33, 43);
  const i = f("line2", 8, 16) * D, O0 = f("line2", 17, 25) * D, e = +("." + s.line2.slice(26, 33).trim()), w0 = f("line2", 34, 42) * D, M0 = f("line2", 43, 51) * D, n0 = f("line2", 52, 63) * 2 * Math.PI / 1440;
  const c = Math.cos(i), c2 = c * c, b2 = 1 - e * e, b = Math.sqrt(b2), a1 = (XKE / n0) ** (2 / 3), d1 = 0.75 * J2 * (3 * c2 - 1) / (b * b2 * a1 * a1), a0 = a1 * (1 - d1 / 3 - d1 * d1 - 134 / 81 * d1 ** 3), d0 = 0.75 * J2 * (3 * c2 - 1) / (b * b2 * a0 * a0);
  const n = n0 / (1 + d0), a = a0 / (1 - d0), pin = 1 / (a * a * b2 * b2), t1 = 1.5 * J2 * pin * n, t2 = 0.5 * t1 * J2 * pin, t3 = -0.46875 * J4 * pin * pin * n;
  const Md = n + 0.5 * t1 * b * (3 * c2 - 1) + 0.0625 * t2 * b * (13 - 78 * c2 + 137 * c2 * c2), wd = -0.5 * t1 * (1 - 5 * c2) + 0.0625 * t2 * (7 - 114 * c2 + 395 * c2 * c2) + t3 * (3 - 36 * c2 + 49 * c2 * c2), Od = (-t1 + (0.5 * t2 * (4 - 19 * c2) + 2 * t3 * (3 - 7 * c2))) * c;
  return ms => {
    const m = (ms - t0) / 6e4, M = M0 + Md * m + 2 * Math.PI * ndot * (m / 1440) ** 2, w = w0 + wd * m, O = O0 + Od * m; let E = M;
    for (let k = 0; k < 8; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    const r = a * (1 - e * Math.cos(E)) * RE, v = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2)), u = w + v;
    const x = r * (Math.cos(O) * Math.cos(u) - Math.sin(O) * Math.sin(u) * c), y = r * (Math.sin(O) * Math.cos(u) + Math.cos(O) * Math.sin(u) * c), z = r * Math.sin(u) * Math.sin(i);
    const T = (ms / 864e5 + 2440587.5 - 2451545) / 36525, g = ((67310.54841 + (876600 * 3600 + 8640184.812866) * T + 0.093104 * T * T) % 86400) / 240;
    const lon = ((Math.atan2(y, x) / D - g) % 360 + 540) % 360 - 180, gc = Math.asin(z / r), lat = Math.atan(Math.tan(gc) / (1 - 1 / 298.257) ** 2) / D;
    return [lon, lat, r - RE * (1 - Math.sin(gc) ** 2 / 298.257)];
  };
}
const CRAFT = `<div class="craft"><i class="f top"><b></b><b></b></i><i class="f bottom"><b></b></i><i class="f fore"></i><i class="f aft"></i><i class="f right"></i><i class="f left"></i><i class="wing r"><i class="cells"></i><i class="back"></i></i><i class="wing l"><i class="cells"></i><i class="back"></i></i><i class="ant a1"></i><i class="ant a2"></i><i class="ant a3"></i><i class="ant a4"></i><i class="fov" hidden></i></div>`;   // HYPSO as drawn in the Satellite view (and over the map in Explore)
function satState(s, ms = Date.now()) {         // where it is, how high and fast, which way, in sunlight or not, the local time below
  const [lon, lat, alt] = s.at(ms), [lon2, lat2] = s.at(ms + 1000), D = Math.PI / 180, R = 6371, dl = (lon2 - lon) * D;
  const hd = (Math.atan2(Math.sin(dl) * Math.cos(lat2 * D), Math.cos(lat * D) * Math.sin(lat2 * D) - Math.sin(lat * D) * Math.cos(lat2 * D) * Math.cos(dl)) / D + 360) % 360;
  const ground = 2 * R * Math.asin(Math.sqrt(Math.sin((lat2 - lat) * D / 2) ** 2 + Math.cos(lat * D) * Math.cos(lat2 * D) * Math.sin(dl / 2) ** 2)), period = 1440 / +s.line2.slice(52, 63), orbital = 2 * Math.PI * (6378.137 + alt) / (period * 60);
  const sun = sunAt(ms), U = Math.sin(lat * D) * Math.sin(sun.lat * D) + Math.cos(lat * D) * Math.cos(sun.lat * D) * Math.cos((lon - sun.lon) * D);
  return { lon, lat, alt, hd, ground, orbital, period, up: lat2 > lat, lit: !(U < 0 && Math.sqrt(1 - U * U) < R / (R + alt)), sunUp: sunHeight(sun, lat, lon), lt: ((12 + (lon - sun.lon) / 15) % 24 + 24) % 24, age: (ms - Date.parse(s.epoch)) / 36e5 };
}
const hhmm = h => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.floor(h % 1 * 60)).padStart(2, "0")}`;
const satRows = (s, ms = Date.now()) => { const x = satState(s, ms); return [`${degrees(x.lat, "N", "S")}, ${degrees(x.lon, "E", "W")}`, `${Math.round(x.alt)} km up · ${x.orbital.toFixed(2)} km/s (${x.ground.toFixed(2)} over the ground)`,
  `${x.up ? "Ascending (northward)" : "Descending (southward)"} · heading ${Math.round(x.hd)}° · one orbit ${x.period.toFixed(1)} min`, `${x.lit ? "In sunlight" : "In the Earth's shadow"} · below: ${hhmm(x.lt)} local solar time, sun ${Math.abs(Math.round(x.sunUp))}° ${x.sunUp >= 0 ? "up" : "down"}`, `Orbit elements ${Math.round(x.age)} h old (CelesTrak); a few km off`]; };
let tleLoad = null; const tleNow = () => (tleLoad ||= fetch("reports/tle.json").then(r => r.ok ? r.json() : null).catch(() => null).then(x => (x?.satellites || []).filter(s => Date.now() - Date.parse(s.epoch) < 30 * 864e5).map(s => ({ ...s, at: orbitOf(s) })))).then(l => { setTimeout(() => { tleLoad = null; }, 36e5); return l; });   /* read again after an hour */
const satFly = () => { try { localStorage.setItem("hypso.gallery", JSON.stringify({ ...read("gallery", {}), strack: "live" })); } catch { /* */ } dispatchEvent(new Event("hypso-satfly")); };   /* a gallery already open takes it too */   // the Satellite view, flying with HYPSO-2 now
const satNowSet = () => ({ look: "3d", span: 50, side: "both", stalk: true, dot: true, model: "hypso", ground: true, orbit: true, colour: "#f472b6", craft: "#ffffff", ...read("satnow", {}) });   // the View tab's HYPSO now: 3d, 2d or track (only the ground track); minutes of track each way (0 none) and which way; in 3D the line down, the dot below and the shape
/* a map nobody sees: the tab in the background, or covered (the table over the explorer's map); its timers then skip their redraws */
function unseen(map) {
  if (document.hidden) return true; const r = map.getContainer().getBoundingClientRect(); if (!r.width || !r.height) return true;
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!top && !map.getContainer().contains(top) && !!top.closest(".tableview");
}
function satNow(map) {                       // where the HYPSO satellites are now, and their track 50 minutes back and ahead (reports/tle.json, from CelesTrak)
  tleNow().then(sats => {
    if (!sats.length || !map.style) return; let at0 = Date.now(), pinned = null;
    map.addSource("satnow", { type: "geojson", data: empty() });
    map.addLayer({ id: "satnow-past", type: "line", source: "satnow", filter: ["==", ["get", "part"], "past"], paint: { "line-color": "#f472b6", "line-width": 1.6, "line-opacity": 0.55 } });
    map.addLayer({ id: "satnow-next", type: "line", source: "satnow", filter: ["==", ["get", "part"], "next"], paint: { "line-color": "#f472b6", "line-width": 1.6, "line-opacity": 0.8, "line-dasharray": [2, 2] } });
    map.addLayer({ id: "satnow-dot", type: "circle", source: "satnow", filter: ["==", ["get", "part"], "now"], paint: { "circle-color": "#f472b6", "circle-radius": 7, "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
    map.addLayer({ id: "satnow-hit", type: "line", source: "satnow", filter: ["in", ["get", "part"], ["literal", ["past", "next"]]], paint: { "line-color": "#000", "line-width": 14, "line-opacity": 0 } });   /* wide and unseen: for the mouse */
    map.addSource("satnow3d", { type: "geojson", data: empty() });   /* in 3D: a stalk up to the satellite at its height, and its orbit there as a ribbon (seen once the map is tilted) */
    map.addLayer({ id: "satnow-3d", type: "fill-extrusion", source: "satnow3d", paint: { "fill-extrusion-color": ["get", "colour"], "fill-extrusion-base": ["get", "base"], "fill-extrusion-height": ["get", "top"], "fill-extrusion-opacity": 0.85 } });
    map.addLayer({ id: "satnow-name", type: "symbol", source: "satnow", filter: ["==", ["get", "part"], "name"], layout: { "text-field": ["concat", ["get", "name"], " · ", ["to-string", ["get", "alt"]], " km"], "text-font": ["Open Sans Bold"], "text-size": 12, "text-offset": [0, -1.4], "text-allow-overlap": true }, paint: { "text-color": "#fff", "text-halo-color": "#831843", "text-halo-width": 1.6 } });
    const track = (s, a, b) => { const lines = [[]]; let last = null; for (let m = a; m <= b; m += 0.5) { const [lon, lat] = s.at(Date.now() + m * 6e4); if (last != null && Math.abs(lon - last) > 180) lines.push([]); lines[lines.length - 1].push([lon, lat]); last = lon; } return lines.filter(l => l.length > 1); };
    const inSat = () => !!map.getContainer().closest("[data-sat]"), flying = () => inSat() && map.satLiveOn;   /* the Satellite view draws its own craft */
    const gone = () => !map.style || !document.body.contains(map.getContainer()), draw = () => { if (gone()) return clearInterval(tick); if (document.hidden || !map.getSource("satnow")) return;
      map.getSource("satnow").setData({ type: "FeatureCollection", features: sats.flatMap(s => { const [lon, lat, alt] = s.at(Date.now()), { look, span, side, dot, ground } = satNowSet(), up = look === "3d" && map.getPitch() > 8, pt = { type: "Point", coordinates: [lon, lat] };
        return [...look === "track" || flying() ? [] : [{ type: "Feature", properties: { part: "name", name: s.name, alt: Math.round(alt) }, geometry: pt }, ...up && !dot ? [] : [{ type: "Feature", properties: { part: "now", name: s.name, alt: Math.round(alt) }, geometry: pt }]], ...span && ground && side !== "next" ? [{ type: "Feature", properties: { part: "past" }, geometry: { type: "MultiLineString", coordinates: track(s, -span, 0) } }] : [], ...span && ground && side !== "past" ? [{ type: "Feature", properties: { part: "next" }, geometry: { type: "MultiLineString", coordinates: track(s, 0, span) } }] : []]; }) }); };
    const box = (lon, lat, km) => { const dy = km / 110.57, dx = Math.min(km / (111.32 * Math.max(0.05, Math.cos(lat * Math.PI / 180))), 179.9 - Math.abs(lon)); lat = Math.max(-89.5 + dy, Math.min(89.5 - dy, lat)); return [[[lon - dx, lat - dy], [lon + dx, lat - dy], [lon + dx, lat + dy], [lon - dx, lat + dy], [lon - dx, lat - dy]]]; };
    /* shapes on the ground's scale (km east and north of the point, turned to the heading h), raised between two heights (km) */
    const at = (lon, lat, e, n, h = 0) => { const c = Math.cos(h), sn = Math.sin(h), E = e * c + n * sn, N = -e * sn + n * c; return [lon + E / (111.32 * Math.max(0.05, Math.cos(lat * Math.PI / 180))), Math.max(-89.9, Math.min(89.9, lat + N / 110.57))]; };
    const ring = (lon, lat, r, k = 24, turn0 = 0) => { const pts = []; for (let j = 0; j <= k; j++) { const a = (j % k) / k * 2 * Math.PI + turn0 * Math.PI / 180; pts.push(at(lon, lat, r * Math.cos(a), r * Math.sin(a))); } return [pts]; };
    const rect = (lon, lat, e0, e1, n0, n1, h) => [[[e0, n0], [e1, n0], [e1, n1], [e0, n1], [e0, n0]].map(([e, n]) => at(lon, lat, e, n, h))];
    const prism = (lon, lat, b, t, coordinates, colour) => ({ type: "Feature", properties: { colour, base: b * 1000, top: t * 1000 }, geometry: { type: "Polygon", coordinates } });
    const shape = (m, lon, lat, alt, h, col) => Math.abs(lon) > 179 || m === "hypso" || m === "point" ? [] : m === "box" ? [prism(lon, lat, alt - 12, alt + 12, rect(lon, lat, -14, 14, -14, 14, h), col)]
      : m === "ball" ? [-3, -2, -1, 0, 1, 2, 3].map(k => prism(lon, lat, alt + k * 4 - 2, alt + k * 4 + 2, ring(lon, lat, 15 * Math.sqrt(Math.max(0.05, 1 - (k / 3.6) ** 2))), col))
      : [prism(lon, lat, alt - 8, alt + 8, rect(lon, lat, -7, 7, -9, 9, h), col), prism(lon, lat, alt - 1.2, alt + 1.2, rect(lon, lat, 8, 46, -7, 7, h), "#eab308"), prism(lon, lat, alt - 1.2, alt + 1.2, rect(lon, lat, -46, -8, -7, 7, h), "#eab308")];   /* HYPSO: a body and its two solar panels across the track */
    const darker = c => { const n = parseInt(c.slice(1), 16); return "#" + [16, 8, 0].map(k => Math.round(((n >> k) & 255) * 0.62).toString(16).padStart(2, "0")).join(""); };
    const paint = () => { const { colour, craft } = satNowSet(); for (const id of ["satnow-past", "satnow-next"]) map.setPaintProperty(id, "line-color", colour); map.setPaintProperty("satnow-dot", "circle-color", colour); map.setPaintProperty("satnow-dot", "circle-stroke-color", craft); map.setPaintProperty("satnow-name", "text-halo-color", darker(darker(colour))); };
    const ribbon = (s, a, b, colour) => { const out = []; let q = s.at(Date.now() + a * 6e4); for (let m = a + 0.5; m <= b; m += 0.5) { const r = s.at(Date.now() + m * 6e4); if (Math.abs(r[0] - q[0]) < 180 && Math.abs(r[0]) < 179.5 && Math.abs(q[0]) < 179.5) { const k = 4 / 111.32, dx = r[0] - q[0], dy = r[1] - q[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * k, ny = dx / l * k; out.push({ type: "Feature", properties: { colour, base: (q[2] - 1.5) * 1000, top: (q[2] + 1.5) * 1000 }, geometry: { type: "Polygon", coordinates: [[[q[0] + nx, q[1] + ny], [r[0] + nx, r[1] + ny], [r[0] - nx, r[1] - ny], [q[0] - nx, q[1] - ny], [q[0] + nx, q[1] + ny]]] } }); } q = r; } return out; };
    const draw3d = () => { if (gone()) return; const { look, span } = satNowSet(), src3 = map.getSource("satnow3d"); if (!src3) return; if (look !== "3d" || map.getPitch() <= 8 || inSat()) return src3.setData(empty());   /* flat seen from above: the 2D marks say it all */
      src3.setData({ type: "FeatureCollection", features: sats.flatMap(s => { const [lon, lat, alt] = s.at(at0), [lon2, lat2] = s.at(at0 + 5000), { stalk, model, side, orbit, colour, craft } = satNowSet(), dim = darker(colour); return [...stalk ? [prism(lon, lat, 0, alt - 12, ring(lon, lat, 2.5, 4, 45), colour)] : [], ...shape(model, lon, lat, alt, Math.atan2((lon2 - lon) * Math.cos(lat * Math.PI / 180), lat2 - lat), craft), ...span && orbit && side !== "next" ? ribbon(s, -span, 0, dim) : [], ...span && orbit && side !== "past" ? ribbon(s, 0, span, colour) : []]; }) }); };
    const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12 }), pin = new maplibregl.Popup({ closeOnClick: false, offset: 12, maxWidth: "340px" });
    const info = (s, short) => { const { span } = satNowSet(); return `<b>${esc(s.name)} now</b><br>${satRows(s).map(esc).join("<br>")}${short ? `<br><span class="mute small">Click: keep this open. ${span ? `Line: the last ${span} min, dashes: the next ${span}.` : ""}</span>` : ""}`; };
    const pinAt = () => { if (!pinned) return; const [lon, lat] = pinned.at(Date.now()); pin.setLngLat([lon, lat]).setHTML(info(pinned) + `<div class="row"><button type="button" class="small" data-satgo>Go there</button><button type="button" class="small" data-satfly>Fly with it</button><a class="button small" href="#/hypso/${encodeURIComponent(pinned.name)}">Orbit and TLE</a></div>`); if (!pin.isOpen()) pin.addTo(map);
      const el = pin.getElement(); $("[data-satgo]", el).onclick = () => map.easeTo({ center: pinned.at(Date.now()).slice(0, 2), duration: 800 }); $("[data-satfly]", el).onclick = () => { satFly(); location.hash = "#/satellite"; }; };
    pin.on("close", () => { pinned = null; });
    map.on("mouseenter", ["satnow-dot", "satnow-name"], e => { const f = e.features[0], s = sats.find(x => x.name === f.properties.name); map.getCanvas().style.cursor = "pointer"; const [lon, lat] = f.geometry.coordinates;
      tip.setLngLat([lon, lat]).setHTML(info(s, true)).addTo(map); });
    map.on("mouseleave", ["satnow-dot", "satnow-name"], () => { tip.remove(); map.getCanvas().style.cursor = ""; });
    map.on("mousemove", "satnow-hit", e => {      /* on the track: when the satellite is (or was) over that point */
      if (map.queryRenderedFeatures(e.point, { layers: ["satnow-dot", "satnow-name"] }).length) return; const { span, side } = satNowSet(), m0 = side === "next" ? 0 : -span, m1 = side === "past" ? 0 : span, t0 = Date.now();
      let best = null; for (const s of sats) for (let m = m0; m <= m1; m += 0.1) { const [lon, lat] = s.at(t0 + m * 6e4); if (map.transform?.isLocationOccluded?.(new maplibregl.LngLat(lon, lat))) continue; const q = map.project([lon, lat]), d = Math.hypot(q.x - e.point.x, q.y - e.point.y); if (!best || d < best.d) best = { d, m, s, lon, lat }; }
      if (!best || best.d > 20) return tip.remove(); const when = new Date(t0 + best.m * 6e4), mins = Math.round(Math.abs(best.m)), ago = mins < 1 ? "now" : best.m < 0 ? `${mins} min ago` : `in ${mins} min`;
      map.getCanvas().style.cursor = "crosshair"; tip.setLngLat([best.lon, best.lat]).setHTML(`<b>${esc(best.s.name)} here ${ago}</b><br>${when.toISOString().slice(11, 19)} UTC · ${degrees(best.lat, "N", "S")}, ${degrees(best.lon, "E", "W")}`).addTo(map); });
    map.on("mouseleave", "satnow-hit", () => { tip.remove(); map.getCanvas().style.cursor = ""; });
    map.on("click", ["satnow-dot", "satnow-name"], e => { pinned = sats.find(x => x.name === e.features[0].properties.name); tip.remove(); pinAt(); });
    /* the satellite as a model or a point at its height, over the map: placed by the map's own projection each frame */
    const float = document.createElement("div"); float.className = "satnowfloat"; float.innerHTML = `<div class="satwrap nowcraft" title="">${CRAFT}</div><i class="nowpoint"></i>`; map.getContainer().appendChild(float);
    const wrap = $(".nowcraft", float), point = $(".nowpoint", float);
    const place = () => {
      const { look, model, colour, craft } = satNowSet(), s = sats[0], [lon, lat, alt] = s.at(at0), tr = map.transform, show = look === "3d" && (model === "hypso" || model === "point") && map.getPitch() > 8 && !inSat() && !layersOff().has("satnow") && tr.getMatrixForModel && !tr.isLocationOccluded?.(new maplibregl.LngLat(lon, lat));
      wrap.hidden = point.hidden = true; if (!show) return;
      const M = tr.getMatrixForModel([lon, lat], alt * 1000), P = tr.getProjectionDataForCustomLayer(true).mainMatrix, c = [0, 1, 2, 3].map(i => P[i] * M[12] + P[4 + i] * M[13] + P[8 + i] * M[14] + P[12 + i] * M[15]);
      if (!(c[3] > 0)) return; const cv = map.getCanvas(), x = (c[0] / c[3] + 1) / 2 * cv.clientWidth, y = (1 - c[1] / c[3]) / 2 * cv.clientHeight; float.dataset.x = x; float.dataset.y = y;
      if (model === "point") { point.hidden = false; point.style.transform = `translate(${x}px, ${y}px)`; point.style.background = craft; point.style.borderColor = colour; return; }
      const zk = Math.max(0.12, Math.min(0.7, 0.18 * 2 ** ((map.getZoom() - 3) / 1.6))), hd = satState(s, at0).hd;
      wrap.hidden = false; wrap.style.transform = `translate(${x}px, ${y}px) perspective(700px) scale3d(${zk}, ${zk}, ${zk}) rotateX(${Math.min(80, map.getPitch())}deg) rotateZ(${-map.getBearing()}deg) rotateZ(${hd}deg)`;
    };
    map.on("render", place);
    const fromFloat = () => { const s = sats[0], [lon, lat] = s.at(at0), g = map.project([lon, lat]); tip.setOffset([0, Math.min(-12, +float.dataset.y - g.y - 14)]); return [lon, lat]; };
    for (const x of [wrap, point]) { x.onmouseenter = () => { if (!pinned) tip.setLngLat(fromFloat()).setHTML(info(sats[0], true)).addTo(map); }; x.onmouseleave = () => { tip.remove(); tip.setOffset(12); }; x.onclick = () => { pinned = sats[0]; tip.remove(); tip.setOffset(12); pinAt(); }; }
    /* started only now that all is set up */
    let tick = 0; tick = setInterval(() => { if (unseen(map)) return; at0 = Date.now(); draw(); draw3d(); if (pinned && pin.isOpen()) pinAt(); place(); }, 2000);
    map.on("pitchend", () => { draw(); draw3d(); }); paint(); draw(); draw3d(); map.satNowDraw = () => { paint(); draw(); draw3d(); place(); };
    if (read("satnowFocus", false)) { try { localStorage.removeItem("hypso.satnowFocus"); } catch { /* */ } map.flyTo({ center: sats[0].at(Date.now()).slice(0, 2), zoom: 3, duration: 1500 }); pinned = sats[0]; setTimeout(pinAt, 1600); }
    map.layersNow?.();
  });
}
/* the table over the map: the map not drawn at all (its box display:none, so no frames, also not the first ones), its
   camera kept for when it is back: fits asked meanwhile are done then, the view's bounds are the last ones seen */
function mapAway(map, away = false) {
  const el = map.getContainer(), fit = map.fitBounds.bind(map), bounds = map.getBounds.bind(map);
  let pending = null, last = null;
  el.style.display = away ? "none" : "";
  map.fitBounds = (b, o, e) => { if (!away) return fit(b, o, e); pending = [b, { ...o, animate: false, duration: 0 }, e]; return map; };
  map.getBounds = () => away ? last || new maplibregl.LngLatBounds([-180, -85], [180, 85]) : bounds();
  map.isAway = () => away;
  map.away = on => { if (on === away) return; if (on) { last = bounds(); away = true; el.style.display = "none"; return; }
    away = false; el.style.display = ""; map.resize(); if (pending) { const p = pending; pending = null; fit(...p); } map.triggerRepaint(); };
}
function layerGate(map) {
  const group = id => id.startsWith("rgb ") ? "pictures" : LAYERS.find(l => l[3].includes(id))?.[0], wanted = new Map(), set = map.setLayoutProperty.bind(map), add = map.addLayer.bind(map);
  map.setLayoutProperty = (id, k, v, o) => { if (k !== "visibility") return set(id, k, v, o); const g = group(id); if (!g) return set(id, k, v, o); wanted.set(id, v); return set(id, k, layersOff().has(g) ? "none" : v, o); };
  map.addLayer = (layer, before) => { const r = add(layer, before), g = group(layer.id); if (g && layersOff().has(g)) { wanted.set(layer.id, layer.layout?.visibility ?? "visible"); set(layer.id, "visibility", "none"); } return r; };
  map.layersNow = () => { const off = layersOff(); for (const l of map.getStyle().layers) { const g = group(l.id); if (!g) continue; if (!wanted.has(l.id)) wanted.set(l.id, map.getLayoutProperty(l.id, "visibility") ?? "visible"); set(l.id, "visibility", off.has(g) ? "none" : wanted.get(l.id)); }
    const box = map.getContainer().closest(".mapbox") || map.getContainer(); for (const l of LAYERS) box.classList.toggle(l[4], off.has(l[0])); map.layersButton?.(); };
}
function layerControl(map, changed) {           // the Layers button in the top bar, its panel under it
  const box = $(".topbar .tlayers"); if (!box) return;
  box.innerHTML = `<button type="button" class="sidebtn eyebtn" aria-pressed="false"></button><button type="button" class="sidebtn layerbtn" aria-expanded="false" aria-label="Layers">${TB.layers}<span class="tl">Layers</span><i class="layerdot" hidden></i></button><div class="layerpanel" hidden role="group" aria-label="Layers"><b>Layers</b><div class="layerrows"></div><p class="mute small">How each is drawn: View, in the left side bar.</p></div>`;
  const btn = $(".layerbtn", box), panel = $(".layerpanel", box), view = k => $(`#viewpane [data-show="${k}"]`);
  const row = (k, t, note, on, own) => `<label class="layerrow${on ? "" : " off"}"><input type="checkbox" data-layer="${k}" data-own="${own ? 1 : ""}" ${on ? "checked" : ""}><span><b>${esc(t)}</b>${note ? `<span class="mute small"> ${esc(note)}</span>` : ""}</span></label>`;
  const fill = () => { const off = layersOff(); $(".layerrows", panel).innerHTML = LAYERS.map(l => row(l[0], l[1], l[2], !off.has(l[0]), true)).join("") + VIEW_LAYERS.filter(l => view(l[0])).map(l => row(l[0], l[1], l[2], !!extras()[l[0]], false)).join(""); };
  const eye = $(".eyebtn", box), PEEK = ["captures", "pictures", "selected"], hiddenAll = () => { const off = layersOff(); return PEEK.every(k => off.has(k)); };
  /* the eye: all that comes from the captures (outlines, dots, pictures, the selected) hidden at once, to see the map under them; again: all shown */
  map.toggleShown = () => { const off = layersOff(), show = hiddenAll(); for (const k of PEEK) show ? off.delete(k) : off.add(k); try { localStorage.setItem("hypso.layersOff", JSON.stringify([...off])); } catch { /* */ } map.layersNow(); changed?.("captures"); };
  eye.onclick = () => map.toggleShown();
  map.layersButton = () => { const h = hiddenAll(); eye.innerHTML = h ? TB.eyeoff : TB.eye; eye.setAttribute("aria-pressed", String(h)); eye.setAttribute("aria-label", h ? "Show the captures" : "Hide the captures"); eye.title = h ? "Captures hidden: show them again (H)" : "Hide the captures, their pictures and the selection, to see the map under them (H)"; eye.classList.toggle("on", h);
    const n = layersOff().size; $(".layerdot", box).hidden = !n; btn.title = `Layers: show or hide what is on the map (the eye or H: all the captures)${n ? `; ${n} hidden` : ""}`; if (!panel.hidden) fill(); };
  map.toggleLayer = (k, on) => { const off = layersOff(); on ?? (on = off.has(k)); on ? off.delete(k) : off.add(k); try { localStorage.setItem("hypso.layersOff", JSON.stringify([...off])); } catch { /* */ } map.layersNow(); changed?.(k); map.satNowFill?.(); };
  const place = () => { const r = btn.getBoundingClientRect(), w = Math.min(300, innerWidth - 16); Object.assign(panel.style, { width: w + "px", left: Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px", top: r.bottom + 6 + "px", maxHeight: Math.max(160, innerHeight - r.bottom - 16) + "px" }); };
  addEventListener("resize", () => { if (!panel.hidden) place(); });
  btn.onclick = () => { panel.hidden = !panel.hidden; if (!panel.hidden) place(); btn.setAttribute("aria-expanded", String(!panel.hidden)); if (!panel.hidden) fill(); };
  panel.onchange = e => { const i = e.target.closest("[data-layer]"); if (!i) return; if (i.dataset.own) map.toggleLayer(i.dataset.layer, i.checked); else { const v = view(i.dataset.layer); if (v) { v.checked = i.checked; v.dispatchEvent(new Event("change", { bubbles: true })); } } fill(); };
  document.addEventListener("click", function out(e) { if (!document.body.contains(box)) return document.removeEventListener("click", out); if (!panel.hidden && !box.contains(e.target)) { panel.hidden = true; btn.setAttribute("aria-expanded", "false"); } });
  map.layersNow();
}
function padControl(map) {
  const pad = document.createElement("div"); pad.className = "maplibregl-ctrl maplibregl-ctrl-group padctl";
  const B = (k, t, sym) => `<button type="button" data-pad="${k}" title="${t}" aria-label="${t}">${sym}</button>`;
  pad.innerHTML = B("open", "Arrow buttons: move, turn and tilt the map", "✥") + `<div class="padgrid" role="group" aria-label="Arrow buttons">${B("rl", "Turn left", "⟲")}${B("u", "Move up (hold to go on)", "↑")}${B("rr", "Turn right", "⟳")}${B("l", "Move left (hold to go on)", "←")}${B("close", "Fold the arrow buttons", "✕")}${B("r", "Move right (hold to go on)", "→")}${B("tu", "Tilt up", "⤒")}${B("d", "Move down (hold to go on)", "↓")}${B("td", "Tilt down", "⤓")}</div>`;
  map.addControl({ onAdd: () => pad, onRemove: () => pad.remove() }, "top-right");
  const open = on => { pad.classList.toggle("open", on); try { localStorage.setItem("hypso.padOpen", JSON.stringify(on)); } catch { /* */ } };
  pad.classList.toggle("open", read("padOpen", false)); map.showPad = () => { pad.hidden = !extras().pad; }; map.showPad();
  const PAN = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };
  const once = k => {                          // a click: one step, eased
    if (PAN[k]) { const w = map.getContainer().clientWidth / 4, h = map.getContainer().clientHeight / 4; return map.panBy([PAN[k][0] * w, PAN[k][1] * h], { duration: 300 }); }
    if (k === "rl" || k === "rr") return map.easeTo({ bearing: map.getBearing() + (k === "rl" ? -20 : 20), duration: 300 });
    if (k === "tu" || k === "td") return map.easeTo({ pitch: Math.max(0, Math.min(map.getMaxPitch(), map.getPitch() + (k === "tu" ? 12 : -12))), duration: 300 });
  };
  const go = (k, dt) => {                      // held: on and on, dt ms since the last frame
    if (PAN[k]) map.panBy([PAN[k][0] * dt * 0.7, PAN[k][1] * dt * 0.7], { duration: 0 });
    else if (k === "rl" || k === "rr") map.setBearing(map.getBearing() + (k === "rl" ? -1 : 1) * dt * 0.08);
    else map.setPitch(Math.max(0, Math.min(map.getMaxPitch(), map.getPitch() + (k === "tu" ? 1 : -1) * dt * 0.05)));
  };
  pad.addEventListener("click", e => { const b = e.target.closest("[data-pad]"); if (!b) return; const k = b.dataset.pad; if (k === "open" || k === "close") { open(k === "open"); pad.querySelector(k === "open" ? "[data-pad=close]" : "[data-pad=open]")?.focus(); return; } if (e.detail === 0) once(k); });   // the keyboard (Enter, Space): one step
  pad.addEventListener("pointerdown", e => {
    const b = e.target.closest("[data-pad]"); if (!b || e.button > 0) return; const k = b.dataset.pad; if (k === "open" || k === "close") return;
    e.preventDefault(); state.gallery?.pause?.(); map.stop(); let raf = 0, last = 0;
    const loop = t => { go(k, Math.min(50, t - last)); last = t; raf = requestAnimationFrame(loop); };
    const hold = setTimeout(() => { last = performance.now(); raf = requestAnimationFrame(loop); }, 300);   // held past 0.3 s: on and on; else one step
    const stop = () => { clearTimeout(hold); if (raf) cancelAnimationFrame(raf); else once(k); window.removeEventListener("pointerup", stop); window.removeEventListener("pointercancel", stop); };
    window.addEventListener("pointerup", stop); window.addEventListener("pointercancel", stop);
  });
}
// a button on the map (top left: the small maps hide the top right) that brings the capture back after panning or zooming away; it stands out
// while the capture is out of sight
function centreButton(map, b, where = "top-left") {   // b: the bounds, or a function that gives them (the front page: the capture shown now)
  const get = typeof b === "function" ? b : () => b;
  const box = document.createElement("div"); box.className = "maplibregl-ctrl maplibregl-ctrl-group centrectl";
  box.innerHTML = `<button type="button" title="Centre on the capture" aria-label="Centre on the capture"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="7.5"/></svg></button>`;
  box.firstChild.onclick = () => { const x = get(); if (x) map.fitBounds(x, { padding: 50, maxZoom: 9, duration: 800 }); };
  map.addControl({ onAdd: () => box, onRemove: () => box.remove() }, where);
  const away = () => { const x = get(); if (x) box.classList.toggle("lost", !map.getBounds().contains(x.getCenter())); };
  map.on("moveend", away); away();
}
function wireWide(holder, map, refit) {
  const b = $(".widen", holder), put = on => { holder.classList.toggle("widemap", on); b.textContent = on ? "Narrow" : "Wide"; b.title = on ? "Back to its usual width" : "Give the map the whole width"; b.setAttribute("aria-pressed", String(on)); };
  put(read("wideMap", false)); b.onclick = () => { const on = !holder.classList.contains("widemap"); try { localStorage.setItem("hypso.wideMap", JSON.stringify(on)); } catch { /* */ } put(on); requestAnimationFrame(() => { map().resize(); refit(); }); };
}
const FOLD = `<button type="button" id="viewfold" aria-expanded="true"></button>`;
// the side bars' tabs: a symbol and a word; where the side bar is narrow only the symbol (the word stays as its title)
const TAB_ICONS = { sel: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12.5l3 3 5-6"/>', gset: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>', filters: '<path d="M4 5h16l-6 7.5V18l-4 2v-7.5z"/>', view: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', sites: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  many: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>', radio: '<rect x="3" y="9" width="18" height="11" rx="2"/><circle cx="8" cy="14.5" r="2.5"/><path d="M14 13h4M14 16h4M6 9l11-5"/>', one: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.6v.2"/>', dataset: '<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6"/>' };
const tabButton = (id, key, word) => `<button type="button" role="tab" id="${id}" title="${word}" aria-label="${word}"><svg class="icon tabicon" viewBox="0 0 24 24" aria-hidden="true">${TAB_ICONS[key]}</svg><span class="tl">${word}</span><span class="tn"></span></button>`;
// full screen: corners out to go in, corners in to come back
const FS_IN = `<svg class="icon fsicon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>`, FS_OUT = `<svg class="icon fsicon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/></svg>`;
const fsButton = (b, on) => { b.innerHTML = on ? FS_OUT : FS_IN; b.title = on ? "Leave full screen (Esc)" : "Full screen"; b.setAttribute("aria-label", b.title); };
function wireFold(bar) {
  const b = $("#viewfold", bar), set = on => { bar.classList.toggle("folded", on); b.textContent = on ? "View »" : "«"; b.title = on ? "Show the view options" : "Hide the view options"; b.setAttribute("aria-label", b.title); b.setAttribute("aria-expanded", String(!on)); try { localStorage.setItem("hypso.viewFold", JSON.stringify(on)); } catch { /* */ } };
  b.onclick = () => set(!bar.classList.contains("folded")); set(read("viewFold", false));
}
function wireGlobe(button, map) { let on = read("globe", true); const label = () => { button.textContent = on ? "Flat map" : "3D globe"; button.title = on ? "Show as a flat map" : "Show as a globe"; }; label(); button.onclick = () => { on = !on; setGlobe(map(), on); label(); }; }
// space behind the globe: a sky of stars, fixed around the planet (always the same ones), drawn each time through the map's camera, and
// a thin atmosphere. Each star is a direction (x toward 0°N 0°E, y toward 0°N 90°E, z toward the north pole)
let STARS = null;
function starList() {
  if (STARS) return STARS; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; STARS = [];
  for (let i = 0; i < 2600; i++) {
    const z = 2 * rnd() - 1, t = 2 * Math.PI * rnd(), q = Math.sqrt(1 - z * z), b = rnd();
    STARS.push({ v: [q * Math.cos(t), q * Math.sin(t), z], r: b > 0.985 ? 1.6 : b > 0.85 ? 1.05 : 0.65, a: 0.25 + 0.75 * rnd() * (b > 0.85 ? 1 : 0.8), c: ["#ffffff", "#cfe0ff", "#fff1d6"][Math.floor(rnd() * 3)] });
  }
  return STARS;
}
// the sun: the point where it stands overhead at a time (ms), by a short formula (good to about a tenth of a degree), and its height over a place
function sunAt(ms) {
  const r = Math.PI / 180, n = (ms - 946728000000) / 864e5, L = 280.46 + 0.9856474 * n, g = (357.528 + 0.9856003 * n) * r, lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, eps = (23.439 - 4e-7 * n) * r;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)) / r, dec = Math.asin(Math.sin(eps) * Math.sin(lam)) / r, gmst = 280.46061837 + 360.98564736629 * n;
  return { lat: dec, lon: (((ra - gmst) % 360) + 540) % 360 - 180 };
}
const sunHeight = (sun, lat, lon) => { const r = Math.PI / 180; return Math.asin(Math.sin(lat * r) * Math.sin(sun.lat * r) + Math.cos(lat * r) * Math.cos(sun.lat * r) * Math.cos((lon - sun.lon) * r)) / r; };
// night: the side of the planet away from the sun, darker through twilight (the sun 0° to 12° below the horizon), drawn into a small canvas
// over the whole world (in Mercator rows), at the time the map shows: now, or the satellite's time in the gallery's satellite view (map.nightAt)
const nightOn = map => !map.dayOnly && !!(map.nightForce ?? extras().night), sunOn = map => !map.dayOnly && !!(map.sunForce ?? extras().sun);   /* the gallery's satellite view has its own choices */
const NIGHT_EDGE = 85.0511, NIGHT_PX = 2048;
// city lights at night: NASA's Black Marble (VIIRS, 2016) from GIBS, 64 tiles of the whole world, the lights alone kept (their glow as
// transparency, the dark land around them left out); loaded once, when the night side is first shown over Blue Marble (the only base map they go with)
let LIGHTS = null;
function nightLights() {
  if (LIGHTS) return LIGHTS.p; const cv = Object.assign(document.createElement("canvas"), { width: NIGHT_PX, height: NIGHT_PX }), g = cv.getContext("2d", { willReadFrequently: true }), z = 3, n = 2 ** z, px = NIGHT_PX / n;
  const one = (x, y) => new Promise(ok => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => { g.drawImage(i, x * px, y * px, px, px); ok(); }; i.onerror = () => ok(); i.src = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/${z}/${y}/${x}.png`; });
  const all = []; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) all.push(one(x, y));
  LIGHTS = { cv: null, p: Promise.all(all).then(() => {
    const img = g.getImageData(0, 0, NIGHT_PX, NIGHT_PX), d = img.data;
    for (let o = 0; o < d.length; o += 4) { const m = Math.max(d[o], d[o + 1], d[o + 2]), a = Math.max(0, Math.min(1, (m - 38) / 130)); d[o] = 255; d[o + 1] = 222; d[o + 2] = 165; d[o + 3] = Math.round(255 * a ** 0.8); }
    g.putImageData(img, 0, 0); LIGHTS.cv = cv;
  }) };
  return LIGHTS.p;
}
function showNight(map) {
  if (!map.getLayer("fp-fill")) return; const on = nightOn(map);
  clearInterval(map.nightTimer); map.nightTimer = nightOn(map) || sunOn(map) ? setInterval(() => { if (!unseen(map)) drawNight(map); }, 30000) : null;   // on with the time
  if (!on) { if (map.getLayer("night")) map.setLayoutProperty("night", "visibility", "none"); starsFor(map); return; }
  map.nightCanvas ||= Object.assign(document.createElement("canvas"), { width: NIGHT_PX, height: NIGHT_PX }); map.nightKey = null;
  if (map.baseKey === "blue") nightLights().then(() => state.maps.includes(map) && drawNight(map, true));   // the city lights (Black Marble): only over Blue Marble
  if (!map.getSource("night")) {
    map.addSource("night", { type: "canvas", canvas: map.nightCanvas, coordinates: [[-180, NIGHT_EDGE], [180, NIGHT_EDGE], [180, -NIGHT_EDGE], [-180, -NIGHT_EDGE]], animate: false });
    map.addLayer({ id: "night", type: "raster", source: "night", paint: { "raster-fade-duration": 0, "raster-resampling": "linear" } }, "fp-fill");
  }
  map.setLayoutProperty("night", "visibility", "visible"); drawNight(map, true);
}
function drawNight(map, now) {
  if (!nightOn(map) || !map.nightCanvas) return starsFor(map); const ms = (map.nightAt || Date.now)(), key = Math.round(ms / 60000), t = performance.now();
  if (!now && (key === map.nightKey || t - (map.nightDrawn || 0) < 400)) return; map.nightKey = key; map.nightDrawn = t;
  // worked out on a small grid (darkness, and where the lights show: the sun more than about 3° down), then laid smoothly over the whole canvas
  map.nightDark ||= Object.assign(document.createElement("canvas"), { width: 360, height: 200 }); map.nightMask ||= Object.assign(document.createElement("canvas"), { width: 360, height: 200 });
  map.nightTmp ||= Object.assign(document.createElement("canvas"), { width: NIGHT_PX, height: NIGHT_PX });
  const cv = map.nightDark, W = cv.width, H = cv.height, g = cv.getContext("2d"), img = g.createImageData(W, H), d = img.data, mk = new ImageData(W, H), md = mk.data, sun = sunAt(ms), r = Math.PI / 180;
  const sd = Math.sin(sun.lat * r), cd = Math.cos(sun.lat * r), ym = Math.log(Math.tan(Math.PI / 4 + NIGHT_EDGE * r / 2)), cosl = [];
  for (let i = 0; i < W; i++) cosl.push(Math.cos((-180 + (i + 0.5) / W * 360 - sun.lon) * r));
  for (let j = 0; j < H; j++) {
    const lat = 2 * Math.atan(Math.exp(ym - (j + 0.5) / H * 2 * ym)) - Math.PI / 2, a = Math.sin(lat) * sd, b = Math.cos(lat) * cd;
    for (let i = 0; i < W; i++) {
      const h = Math.asin(Math.max(-1, Math.min(1, a + b * cosl[i]))) / r, k = h >= 0.5 ? 0 : h <= -12 ? 1 : (0.5 - h) / 12.5, o = 4 * (j * W + i);
      d[o] = 3; d[o + 1] = 8; d[o + 2] = 26; d[o + 3] = Math.round(255 * 0.8 * k * k * (3 - 2 * k));
      md[o + 3] = Math.round(255 * Math.max(0, Math.min(1, (-1 - h) / 5)));
    }
  }
  g.putImageData(img, 0, 0); map.nightMask.getContext("2d").putImageData(mk, 0, 0);
  const out = map.nightCanvas.getContext("2d"), N = NIGHT_PX; out.clearRect(0, 0, N, N); out.imageSmoothingEnabled = true; out.drawImage(cv, 0, 0, N, N);
  if (LIGHTS?.cv && map.baseKey === "blue") { const tg = map.nightTmp.getContext("2d"); tg.globalCompositeOperation = "copy"; tg.drawImage(LIGHTS.cv, 0, 0); tg.globalCompositeOperation = "destination-in"; tg.drawImage(map.nightMask, 0, 0, N, N); tg.globalCompositeOperation = "source-over"; out.drawImage(map.nightTmp, 0, 0); }
  const src = map.getSource("night"); if (src?.play) { src.play(); map.triggerRepaint(); requestAnimationFrame(() => requestAnimationFrame(() => src.pause())); }
  starsFor(map);
}
// one's own position: off at first; the browser asks, and it stays in the browser
function showMe(map, ask) {
  const on = extras().me && navigator.geolocation && window.isSecureContext; if (!on) { if (map.me) { map.removeControl(map.me); map.me = null; } return; }
  if (!map.me) { map.me = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, showAccuracyCircle: true, fitBoundsOptions: { maxZoom: 7 } }); map.addControl(map.me, "top-right"); if (ask) setTimeout(() => map.me && map.me.trigger(), 400); }
}
function showSpace(map) {
  const on = !!map.isGlobe && extras().space, el = map.getContainer(); el.classList.toggle("space", on);
  let sky = el.querySelector(":scope > .starsky"); if (on && !sky) { sky = document.createElement("canvas"); sky.className = "starsky"; sky.setAttribute("aria-hidden", "true"); el.prepend(sky); }
  if (sky) sky.hidden = !on;
  map.spaceOn = on; map.skyKey = null; airFor(map); starsFor(map);
  if (!map.airWired) { map.airWired = true; let f = 0; map.on("move", () => { if (map.spaceOn && !f) f = requestAnimationFrame(() => { f = 0; airFor(map); starsFor(map); }); }); }
}
function starsFor(map) {
  const sky = map.spaceOn && map.getContainer().querySelector(":scope > .starsky"); if (!sky) return;
  const box = map.getContainer(), W = box.clientWidth, H = box.clientHeight, dpr = window.devicePixelRatio || 1;
  if (sky.width !== Math.round(W * dpr) || sky.height !== Math.round(H * dpr)) { sky.width = Math.round(W * dpr); sky.height = Math.round(H * dpr); }
  const g = sky.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = "#04070f"; g.fillRect(0, 0, W, H);
  // the camera, as the map has it: it looks at the centre, tilted from straight down by the pitch, toward the bearing; the screen's up
  // and right follow. In the planet's frame: up, east and north at the centre
  const r = Math.PI / 180, c = map.getCenter(), la = c.lat * r, lo = c.lng * r, b = map.getBearing() * r, pt = map.getPitch() * r;
  const up = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)], east = [-Math.sin(lo), Math.cos(lo), 0], north = [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)];
  const mix = (a, ka, bb, kb) => [a[0] * ka + bb[0] * kb, a[1] * ka + bb[1] * kb, a[2] * ka + bb[2] * kb];
  const ahead = mix(north, Math.cos(b), east, Math.sin(b)), right = mix(east, Math.cos(b), north, -Math.sin(b));
  const fwd = mix(up, -Math.cos(pt), ahead, Math.sin(pt)), top = mix(up, Math.sin(pt), ahead, Math.cos(pt));
  const pad = map.getPadding(), cx = (W + (pad.left || 0) - (pad.right || 0)) / 2, cy = (H + (pad.top || 0) - (pad.bottom || 0)) / 2;
  const F = (H / 2) / Math.tan((map.getVerticalFieldOfView?.() ?? 36.87) * r / 2), dot = (a, v) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
  for (const st of starList()) {
    const d = dot(fwd, st.v); if (d <= 0.05) continue;
    const x = cx + dot(right, st.v) / d * F, y = cy - dot(top, st.v) / d * F; if (x < -2 || y < -2 || x > W + 2 || y > H + 2) continue;
    g.globalAlpha = st.a; g.fillStyle = st.c; g.fillRect(x - st.r / 2, y - st.r / 2, st.r, st.r);
  }
  g.globalAlpha = 1;
  if (sunOn(map)) {                            // the sun, where it is in the sky (hidden behind the planet when it is behind it)
    const s = sunAt((map.nightAt || Date.now)()), v = [Math.cos(s.lat * r) * Math.cos(s.lon * r), Math.cos(s.lat * r) * Math.sin(s.lon * r), Math.sin(s.lat * r)], d = dot(fwd, v);
    if (d > 0.05) {
      const x = cx + dot(right, v) / d * F, y = cy - dot(top, v) / d * F, R = Math.max(10, 0.0093 * F) * 5;
      if (x > -R && y > -R && x < W + R && y < H + R) {
        const glow = g.createRadialGradient(x, y, 0, x, y, R); glow.addColorStop(0, "rgba(255,255,245,1)"); glow.addColorStop(0.12, "rgba(255,247,210,0.95)"); glow.addColorStop(0.3, "rgba(255,214,120,0.35)"); glow.addColorStop(1, "rgba(255,190,90,0)");
        g.fillStyle = glow; g.fillRect(x - R, y - R, 2 * R, 2 * R);
      }
    }
  }
}
// the air over the globe: thin from far out; looking sideways (pitched) toward the limb, more haze there and a sky above it
function airFor(map) {
  const z = map.getZoom(), p = map.getPitch(), far = (z <= 4 ? 0.7 - 0.05 * z : Math.max(0, 0.5 - (z - 4) * 0.25)) * Math.min(1.4, (extras().air ?? 0.5) / 0.5), side = Math.min(1, Math.max(0, (p - 15) / 45)) * (extras().air ?? 0.5);   // air: the strength chosen in View (1 was the first, too strong)
  const atm = Math.round(Math.min(1, Math.max(far, 0.85 * side)) * 0.6 * 20) / 20, key = map.spaceOn ? `${atm}|${Math.round(side * 10)}` : "off"; if (key === map.skyKey) return; map.skyKey = key;
  try { map.setSky(map.spaceOn ? { "sky-color": "#04070f", "horizon-color": "#7da3cf", "fog-color": "#8fb2da", "sky-horizon-blend": Math.min(1, 0.5 + 0.4 * side), "horizon-fog-blend": Math.min(1, 0.3 + 0.6 * side), "fog-ground-blend": Math.max(0, 1 - 0.6 * side), "atmosphere-blend": atm } : { "atmosphere-blend": 0 }); } catch { /* */ }
}
function setColour(map, key) { if (key) map.colourBy = key; showColours(map); }
function showColours(map) {                   // outlines by satellite, date ... or in a colour of one's own; the chosen capture's outline
  if (!map.getLayer("fp-line")) return; const x = extras(), by = map.colourBy || "satellite", c = x.outlineColour || (by === "satellite" && (map.baseKey === "blue" || isDark()) ? ON_DARK : COLORS[by]);
  for (const [l, p] of [["fp-fill", "fill-color"], ["fp-line", "line-color"], ["point", "circle-color"]]) map.setPaintProperty(l, p, l === "fp-fill" ? x.shadeColour || c : c); map.setPaintProperty("one-line", "line-color", x.chosenColour); map.setPaintProperty("one-line", "line-opacity", x.chosen ? 1 : 0); map.setPaintProperty("one-halo", "line-opacity", x.chosen ? 0.55 : 0); map.setPaintProperty("peek-line", "line-color", x.pointedColour); map.setPaintProperty("peek-line", "line-opacity", x.pointed ? 1 : 0); map.setPaintProperty("peek-halo", "line-opacity", x.pointed ? 0.6 : 0);
}
const props = c => ({ name: c.name, satellite: c.satellite, cloud: c.cloud, ms: c.ms, matchups: c.matchups });
// captures of about the same place: their outlines lie on each other
function groupsOf(list) {
  const groups = [];
  for (const c of list) { if (c.lon == null) continue; const k = Math.cos(c.lat * Math.PI / 180), g = groups.find(x => Math.abs(x.lat - c.lat) < 0.7 && Math.abs(((x.lon - c.lon + 540) % 360) - 180) * k < 0.7); if (g) g.list.push(c); else groups.push({ lon: c.lon, lat: c.lat, list: [c] }); }
  return groups;
}
// Dense areas (View, Dense areas): with many captures over each other, outlines and shading add up to one solid colour. At
// every stop of the map, how many captures lie over each part of the view is counted (their outlines drawn into a small canvas,
// each adding one). Fade: each capture gets a share of a fixed amount of ink, by how many lie over it. Off: as before (fainter
// by how many are near, fixed). Counted in map coordinates: the same on the globe, tilted and turned maps.
function denseView(map) {
  const count = document.createElement("canvas"), cx = count.getContext("2d", { willReadFrequently: true });
  let list = [], timer = 0, set = new Set();
  const clear = () => { for (const n of set) map.removeFeatureState({ source: "fp", id: n }, "dfill"), map.removeFeatureState({ source: "fp", id: n }, "dline"); set = new Set(); };
  function run() {
    timer = 0; if (!map.style || !map.getSource("fp")) return;
    if (extras().dense === "off" || map.getZoom() < 2.5 || outlinesHidden() || extras().pins === "always") return clear();   // pins only: no outlines to thin out
    const W = map.getContainer().clientWidth, H = map.getContainer().clientHeight; if (!W || !H) return;
    // in map coordinates (Web Mercator), not on the screen: the view and a margin around it
    const bb = map.getBounds(); let lw = bb.getWest(), le = bb.getEast(); if (le - lw >= 360) { lw = -180; le = 180; } const cLon = (lw + le) / 2;
    const MX = l => (l + 180) / 360, MY = la => { const t = Math.max(-85, Math.min(85, la)) * Math.PI / 180; return (1 - Math.log(Math.tan(Math.PI / 4 + t / 2)) / Math.PI) / 2; };
    const ix0 = MX(lw), ix1 = MX(le), iy0 = MY(bb.getNorth()), iy1 = MY(bb.getSouth()), dx = ix1 - ix0, dy = Math.max(1e-9, iy1 - iy0);
    const gx0 = ix0 - dx * 0.25, gx1 = ix1 + dx * 0.25, gy0 = Math.max(MY(85), iy0 - dy * 0.25), gy1 = Math.min(MY(-85), iy1 + dy * 0.25);
    let k = W / 4 / dx; const most2 = 6e5; if ((gx1 - gx0) * (gy1 - gy0) * k * k > most2) k = Math.sqrt(most2 / ((gx1 - gx0) * (gy1 - gy0)));   // about four screen pixels a cell: only counts are needed
    const w = Math.max(1, Math.ceil((gx1 - gx0) * k)), h = Math.max(1, Math.ceil((gy1 - gy0) * k)), vis = [];
    for (const c of list) {
      const g = state.footprints.get(c.name); if (!g) continue; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      const polys = (g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]).map(p => { let prev = cLon; return p[0].map(([lon, lat]) => { lon += 360 * Math.round((prev - lon) / 360); prev = lon; const q = { x: (MX(lon) - gx0) * k, y: (MY(lat) - gy0) * k }; x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); return q; }); });
      if (x1 < 0 || x0 > w || y1 < 0 || y0 > h) continue; vis.push([c, polys]);
    }
    count.width = w; count.height = h; const sum = new Uint16Array(w * h);           // each outline adds one; a channel holds 255, so in batches
    for (let b = 0; b < vis.length; b += 250) {
      cx.globalCompositeOperation = "source-over"; cx.clearRect(0, 0, w, h); cx.globalCompositeOperation = "lighter"; cx.fillStyle = "rgb(1,0,0)";
      for (const [, polys] of vis.slice(b, b + 250)) { cx.beginPath(); for (const r of polys) r.forEach((q, i) => i ? cx.lineTo(q.x, q.y) : cx.moveTo(q.x, q.y)); cx.fill(); }
      const d = cx.getImageData(0, 0, w, h).data; for (let i = 0; i < sum.length; i++) sum[i] += d[i * 4];
    }
    const at = (x, y) => sum[Math.max(0, Math.min(h - 1, Math.round(y))) * w + Math.max(0, Math.min(w - 1, Math.round(x)))], now = new Set();
    for (const [c, polys] of vis) {
      const r = polys[0], cx0 = r.reduce((s, q) => s + q.x, 0) / r.length, cy0 = r.reduce((s, q) => s + q.y, 0) / r.length;   // how many lie over it: the most at its middle and halfway to its corners
      let d = at(cx0, cy0); for (const q of r) d = Math.max(d, at((cx0 + q.x) / 2, (cy0 + q.y) / 2)); d = Math.max(1, d);
      map.setFeatureState({ source: "fp", id: c.name }, { dfill: 1 - 0.6 ** (1 / d), dline: Math.max(0.05, Math.min(1, 2.2 / d ** 0.75)) }); now.add(c.name);
    }
    for (const n of set) if (!now.has(n)) { map.removeFeatureState({ source: "fp", id: n }, "dfill"); map.removeFeatureState({ source: "fp", id: n }, "dline"); } set = now;
  }
  const soon = (ms = 150) => { clearTimeout(timer); timer = setTimeout(run, ms); };
  map.on("moveend", () => soon(60)); map.on("resize", () => soon());
  map.dense = { set(l) { list = l; soon(0); }, soon };
  return map.dense;
}
// The outlines: fainter where many overlap, the others dimmed when a place is open (only), or hidden except for the capture
// chosen or pointed at, whose own lines are always drawn. Hidden is transparent, so captures can still be pointed at and clicked.
const outlinesHidden = () => read(EXTRAS.hidden, null) ?? read("outlinesHidden", false);
function setOutlines(map, opts = {}) {      // rest: how much of the others (those not in only) is left
  map.outlineOpts = opts; const { hide = outlinesHidden(), only = null, line = 1, rest = 1 } = opts; map.dense?.soon();
  const lack = v => map.lackNames?.length ? ["*", ["case", ["in", ["get", "name"], ["literal", map.lackNames]], 0.25, 1], v] : v;   // captures without a picture of the chosen product, greyed out
  const inside = (yes, no) => only ? ["case", ["in", ["get", "name"], ["literal", only]], yes, no * rest] : yes, hover = v => ["case", ["boolean", ["feature-state", "hover"], false], 0.5, v];
  const { shade, shadeStrength: k } = extras(), fk = v => ["*", ["coalesce", ["feature-state", "fk"], 1], v];   // fk: fewer and fainter toward the sides
  map.setPaintProperty("fp-fill", "fill-opacity", hide || !shade ? 0 : fk(lack(hover(inside(["min", 0.9, ["*", k, ["coalesce", ["feature-state", "dfill"], ["get", "fill"], 0.18]]], 0.02)))));   // dfill, dline: dense areas (denseView)
  const op = Math.max(0, Math.min(1, extras().outlineOpacity ?? 1));   // the slider in Captures
  map.setPaintProperty("fp-line", "line-opacity", hide ? 0 : fk(lack(inside(["*", line * op, ["coalesce", ["feature-state", "dline"], ["get", "line"], 1]], 0.06 * op))));
  const hop = Math.max(0.05, Math.min(1, extras().heatOpacity ?? 1));   // the heatmap's own slider
  map.heatOp = hide || !op ? hop : ["interpolate", ["linear"], ["zoom"], 2.5, hop, 4, 0]; if (map.getLayer("heat")) map.setPaintProperty("heat", "heatmap-opacity", map.heatOp);   // the outlines take over from the heatmap when zooming in (they start at 2.5)
}
// the menu of what a map shows; the choices hold for all maps and are kept in this browser
const showSites = map => map && map.getLayer("sites") && map.setLayoutProperty("sites", "visibility", extras().sites ? "visible" : "none");   // not the explorer, which has its Sites menu
const SITES_TOO = `<label class="check"><input type="checkbox" data-show="sites"> cal/val sites</label>`;
const colourBox = (key, what) => `<input type="color" data-colour="${key}" aria-label="${what}" title="${what}"><button type="button" class="small" data-colourreset="${key}" title="The usual colour">reset</button>`;
// how captures show when zoomed out: one choice for the three switches dots, counts (their numbers) and heat
const MARK_PARTS = [["dots", "Dots"], ["counts", "Numbers"], ["heat", "Heatmap"]];   // how the captures show when zoomed out: any combination
const SHADE = `<label class="vrow pinsrow" title="Outlines: the area each capture covers (numbers when zoomed out). Pins: one pin at each capture's middle, all of them, never counted together."><span>Drawn as</span><select data-pins aria-label="Captures drawn as"><option value="off">Outlines</option><option value="far">Pins when zoomed out</option><option value="always">Pins</option></select></label><label class="vrow dense" title="Where many captures lie over each other. Fade: every outline and shading fainter by how many lie over it."><span>Dense areas</span><select data-dense aria-label="Dense areas"><option value="fade">Fade</option><option value="off">As they are</option></select></label><label class="check"><input type="checkbox" data-show="shade"> shaded area ${colourBox("shadeColour", "Colour of the shaded area")}</label><label class="check strength">strength <input type="range" data-strength min="0.2" max="4" step="0.1" aria-label="Strength of the shading"></label>`;
const OWN = { pointedColour: "#00e5ff", dotColour: "#0b6e8f", outlineColour: null, shadeColour: null, chosenColour: "#ffb300" };   // the usual colours
/* the height of the ground (View, Terrain): its own section, both off unless chosen; Copernicus GLO-30 self-hosted is to come (TODO 119) */
const TERRAIN = `<div class="terrainset"><label class="vrow" title="Where the heights come from; None: no hillshade and no 3D terrain (nothing is loaded)"><span>Heights</span><select data-demsource aria-label="Terrain source">${DEM_SOURCES.map(([k, t, off]) => `<option value="${k}" ${off ? "disabled" : ""}>${t}</option>`).join("")}</select></label>`
  + `<label class="check sub"><input type="checkbox" data-terrain="hillshade" data-tip="Shading from the height of the ground and sea floor"> hillshade</label><label class="check sub"><input type="checkbox" data-terrain="terrain" data-tip="The ground in 3D, seen once the map is tilted; the captures lie on it"> terrain in 3D</label><label class="check strength sub reliefrow">relief ×<span data-reliefv></span> <input type="range" data-relief min="1" max="5" step="0.5" aria-label="How much the terrain is raised"></label>`
  + `<p class="mute small gpunote">⚠ GPU intensive: 3D terrain especially can make the map slow on laptops and phones. The heights are loaded from AWS while either is on. The same for all maps.</p></div>`;
const showParts = (more = "", outlines = true) => { const sites = more.includes(SITES_TOO), rest = more.replace(SITES_TOO, ""); return { terrain: TERRAIN, reset: `<button type="button" class="small" data-showreset title="The usual choices of this menu">Reset to the usual</button>`, captures: `<label class="check"><input type="checkbox" data-show="chosen"> selected outline ${colourBox("chosenColour", "Colour of the selected outline")}</label><label class="check"><input type="checkbox" data-show="tip"> name and picture when pointing</label><label class="check"><input type="checkbox" data-show="pointed"> outline when pointing ${colourBox("pointedColour", "Colour of the outline when pointing")}</label>${outlines ? `<label class="check"><input type="checkbox" data-show="outlines"> other captures' outlines ${colourBox("outlineColour", "Colour of the outlines")}</label><label class="check strength">opacity <input type="range" data-lineop min="0.05" max="1" step="0.05" aria-label="Opacity of the outlines"></label>${more.includes("<!--shade-->") ? SHADE : ""}` : ""}${rest}`, map: `<label class="check"><input type="checkbox" data-show="grid"> latitude and longitude</label><label class="vrow sub"><span>Line spacing</span><select data-density aria-label="Distance of the latitude and longitude lines">${DENSITIES.map(([k, t]) => `<option value="${k}">${t}</option>`).join("")}</select></label><label class="check sub"><input type="checkbox" data-show="gridText"> numbers on the lines</label><label class="check"><input type="checkbox" data-show="labels"> names of places</label>${sites ? SITES_TOO : ""}<label class="check"><input type="checkbox" data-show="space"> space behind the globe</label><label class="check"><input type="checkbox" data-show="night"> night side<span class="mute small"> (city lights with Blue Marble)</span></label><label class="check"><input type="checkbox" data-show="sun"> the sun (in space behind the globe)</label><label class="vrow airrow"><span>Air at the limb</span><input type="range" data-air min="0" max="1.5" step="0.05" aria-label="Strength of the air toward the limb" title="How much haze and glow toward the horizon when the view is tilted (0: none)"></label>`, tools: `<label class="check"><input type="checkbox" data-show="scale"> distance scale</label><label class="check"><input type="checkbox" data-show="coords"> coordinates under the mouse</label><label class="check"><input type="checkbox" data-show="pad"> arrow buttons on the map</label><button type="button" class="small keys" data-keys>Keyboard: W A S D … (?)</button>${navigator.geolocation && window.isSecureContext ? `<label class="check" title="The browser asks you; your position stays in your browser"><input type="checkbox" data-show="me"> my location</label>` : ""}` }; };
const fillColours = d => d.querySelectorAll("[data-colour]").forEach(i => { const v = extras()[i.dataset.colour]; i.value = v || "#6d4bd1"; $(`[data-colourreset=${i.dataset.colour}]`, d).hidden = v === OWN[i.dataset.colour]; });
// coordinates to go to, the poles, and places of one's own (points, rectangles, polygons): on all maps; kept in the account
// when signed in (and watched there), else in this browser
const GOTO_FORM = `<form class="row nowrap"><input name="where" placeholder="63.42, 10.39" aria-label="Latitude and longitude" autocomplete="off"><button class="primary">Go</button></form><p class="problem small" role="alert"></p><div class="row" style="justify-content:start"><button type="button" data-mark>Add a pin there</button><button type="button" data-pole="n" title="The globe turned to the North Pole">North pole</button><button type="button" data-pole="s" title="The globe turned to the South Pole">South pole</button></div><p class="mute small">Latitude, longitude: 63.42 10.39, 63.42N 10.39E or 63°25'N 10°23'E. A right click on the map offers to set a pin there.</p>`, PINS = `<div class="minelist" data-kind="pins"></div>`, ROIS = `<div class="minelist" data-kind="rois"></div>`;
const GOTO = `<details class="gotomenu"><summary>Places</summary><div><h3 class="pinshead">Go to</h3>${GOTO_FORM}<h3 class="pinshead">Pins</h3>${PINS}<h3 class="pinshead">Regions of interest</h3>${ROIS}</div></details>`;
function parseCoords(text) {                   // [lat, lon] or null
  const t = text.trim().toUpperCase().replace(/[,;]/g, " ").replace(/−/g, "-"), part = /([-+]?\d+(?:\.\d+)?)\s*°?\s*(?:(\d+(?:\.\d+)?)\s*['′’]\s*)?(?:(\d+(?:\.\d+)?)\s*(?:"|″|''|”)\s*)?([NSEWØV])?/g, found = [...t.matchAll(part)].filter(m => m[0].trim());
  if (found.length !== 2) return null; const one = m => ({ v: (Math.abs(+m[1]) + (+m[2] || 0) / 60 + (+m[3] || 0) / 3600) * (m[1].startsWith("-") ? -1 : 1) * (/[SWV]/.test(m[4] || "") ? -1 : 1), h: m[4] || "" });
  let [a, b] = found.map(one); if (/[EWØV]/.test(a.h) || /[NS]/.test(b.h)) [a, b] = [b, a]; if ((a.h && !/[NS]/.test(a.h)) || (b.h && !/[EWØV]/.test(b.h))) return null;
  return Math.abs(a.v) <= 90 && Math.abs(b.v) <= 360 ? [a.v, ((b.v + 540) % 360) - 180] : null;
}
const MINE_COLOUR = "#e4572e", LOCAL_MOST = 50, SHAPE_WORDS = { point: "Pin", box: "Rectangle", polygon: "Polygon" };
const isPin = p => p.geometry.type === "Point", newName = shape => shape === "point" ? `Pin ${mine.list.filter(isPin).length + 1}` : `Region ${mine.list.filter(p => !isPin(p)).length + 1}`;
const mine = { list: [], who: undefined, open: new Set(), after: null };
const inAccount = () => !!state.user && !state.demo;
function localPlaces() {                      // the old markers (hypso.marks) become points the first time
  let l = read("mine", null);
  if (!Array.isArray(l)) { const old = read("marks", []); l = (Array.isArray(old) ? old : []).filter(m => isFinite(m.lat) && isFinite(m.lon)).map((m, i) => ({ name: m.label || `Marker ${i + 1}`, shape: "point", geometry: { type: "Point", coordinates: [m.lon, m.lat] } })); }
  return l.filter(p => p && p.geometry && SHAPE_WORDS[p.shape]).slice(0, LOCAL_MOST).map((p, i) => ({ colour: MINE_COLOUR, note: "", ...p, id: "b" + i, local: true, watch: false }));
}
const keepLocal = l => { try { localStorage.setItem("hypso.mine", JSON.stringify(l.slice(0, LOCAL_MOST).map(({ id, local, watch, ...p }) => p))); } catch { /* */ } };
async function loadMine(force) {
  const who = inAccount() ? state.user.name : null; if (!force && mine.who === who) return mine.list;
  mine.list = who ? (await api("places").catch(() => ({ places: [] }))).places : localPlaces(); mine.who = who; return mine.list;
}
const mineOf = id => mine.list.find(p => String(p.id) === String(id));
async function mineDo(action, data) {          // add (one, or {places: [...]}), change ({id, ...}), delete ({id})
  let out = {};
  if (inAccount()) out = await api("places/" + action, data);
  else {
    let l = localPlaces();
    if (action === "add") { const items = data.places || [data]; if (l.length + items.length > LOCAL_MOST) throw Error(`At most ${LOCAL_MOST} pins in this browser; signed in, up to 200 are kept in your account.`); out.id = data.places ? items.map((_, i) => "b" + (l.length + i)) : "b" + l.length; l = [...l, ...items.map(x => ({ colour: MINE_COLOUR, note: "", ...x }))]; }
    else if (action === "change") l = l.map(p => p.id === data.id ? { ...p, ...data, id: p.id } : p);
    else l = l.filter(p => p.id !== data.id);
    keepLocal(l);
  }
  await loadMine(true); redrawMine(); return out;
}
const redrawMine = () => { state.maps.forEach(drawMine); document.querySelectorAll(".minelist").forEach(b => b.redraw && b.redraw()); if (mine.after) mine.after(); };
// geometry: a footprint covers a point, or overlaps an area (as the server's watch does)
const ringsOf = g => (g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]).map(p => p[0].slice(0, -1));
function inRing(ring, x, y) { let odd = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) odd = !odd; } return odd; }
function crosses(a, b, c, d) { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; }
function covers(fp, g) {
  if (!fp || !g) return false; const rings = ringsOf(fp);
  if (g.type === "Point") return rings.some(r => inRing(r, ...g.coordinates));
  const area = g.coordinates[0].slice(0, -1), edges = r => r.map((p, i) => [p, r[(i + 1) % r.length]]);
  return rings.some(r => area.some(p => inRing(r, ...p)) || r.some(p => inRing(area, ...p)) || edges(r).some(([a, b]) => edges(area).some(([c, d]) => crosses(a, b, c, d))));
}
function distanceKm(q, g) {                    // from [lon, lat] to a pin, or to the edge of a region; flat near q, enough for some hundred km
  const k = Math.cos(q[1] * Math.PI / 180), xy = r => [(((r[0] - q[0] + 540) % 360) - 180) * 111.32 * k, (r[1] - q[1]) * 110.57];
  if (g.type === "Point") return Math.hypot(...xy(g.coordinates));
  const r = g.coordinates[0].map(xy); let best = Infinity;
  for (let i = 0; i + 1 < r.length; i++) { const [a, b] = [r[i], r[i + 1]], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy || 1))); best = Math.min(best, Math.hypot(a[0] + t * dx, a[1] + t * dy)); }
  return best;
}
const overPlace = (p, list = state.captures) => list.filter(c => covers(state.footprints.get(c.name), p.geometry));
const placeCentre = p => { if (p.geometry.type === "Point") return p.geometry.coordinates; const r = p.geometry.coordinates[0].slice(0, -1); return [r.reduce((s, q) => s + q[0], 0) / r.length, r.reduce((s, q) => s + q[1], 0) / r.length]; };
const placeBounds = p => { const b = new maplibregl.LngLatBounds(); (p.geometry.type === "Point" ? [p.geometry.coordinates] : p.geometry.coordinates[0]).forEach(q => b.extend(q)); return b; };
function placeWhere(p) {
  if (p.geometry.type === "Point") { const [x, y] = p.geometry.coordinates; return `${degrees(y, "N", "S")}, ${degrees(x, "E", "W")}`; }
  const r = p.geometry.coordinates[0].slice(0, -1), y0 = Math.min(...r.map(q => q[1])), y1 = Math.max(...r.map(q => q[1])), x0 = Math.min(...r.map(q => q[0])), x1 = Math.max(...r.map(q => q[0]));
  const k = 111.32, km = Math.abs(r.reduce((s, q, i) => { const n = r[(i + 1) % r.length]; return s + (q[0] * n[1] - n[0] * q[1]); }, 0) / 2) * k * k * Math.cos((y0 + y1) / 2 * Math.PI / 180);
  return `${r.length} corners, ${degrees(y0, "N", "S")} to ${degrees(y1, "N", "S")}, ${degrees(x0, "E", "W")} to ${degrees(x1, "E", "W")}, about ${km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString("en")} km²`;
}
const boxRing = (a, b) => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]], [a[0], a[1]]];
const rounded = q => [+(+q[0]).toFixed(5), +(+q[1]).toFixed(5)];
// GeoJSON in and out
function placesFromGeoJSON(data) {
  const feats = data.type === "FeatureCollection" ? data.features : data.type === "Feature" ? [data] : [{ type: "Feature", properties: {}, geometry: data }], out = [];
  for (const f of feats || []) {
    const g = f && f.geometry, pr = (f && f.properties) || {}, colour = [pr.colour, pr.color, pr["marker-color"], pr.stroke].find(v => /^#[0-9a-f]{6}$/i.test(v || "")) || MINE_COLOUR;
    const base = { name: String(pr.name || pr.title || pr.Name || `Imported ${out.length + 1}`).slice(0, 80), note: String(pr.note || pr.description || "").slice(0, 1000), colour, watch: !!pr.watch };
    if (!g) continue;
    if (g.type === "Point") out.push({ ...base, shape: "point", geometry: { type: "Point", coordinates: rounded(g.coordinates) } });
    for (const poly of g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []) {
      const ring = poly[0].map(rounded), xs = new Set(ring.map(q => q[0])), ys = new Set(ring.map(q => q[1]));
      out.push({ ...base, shape: pr.shape === "box" || (ring.length === 5 && xs.size === 2 && ys.size === 2) ? "box" : "polygon", geometry: { type: "Polygon", coordinates: [ring] } });
    }
  }
  return out;
}
const placesToGeoJSON = list => JSON.stringify({ type: "FeatureCollection", features: list.map(p => ({ type: "Feature", properties: { name: p.name, shape: p.shape, colour: p.colour, note: p.note, watch: !!p.watch }, geometry: p.geometry })) }, null, 1);
// on a map: points as markers (dragged to move them), areas as a layer; the editor of corners and the drawing of new places
function pinPopup(p) {                          // a pin's popup on the map: change its name and colour, or delete it, there
  const el = document.createElement("form"); el.className = "pinpop";
  el.innerHTML = `<input name="name" maxlength="80" required value="${esc(p.name)}" aria-label="Name"><div class="row"><input type="color" name="colour" value="${esc(p.colour || MINE_COLOUR)}" aria-label="Colour"><button class="primary small">Save</button><button type="button" class="small" data-del>Delete</button></div><p class="mute small">${placeWhere(p)}${p.note ? `<br>${esc(p.note)}` : ""}</p><a href="#/captures?mine=${encodeURIComponent(p.id)}">Captures here</a> <span class="mute small">Drag the pin to move it.</span><p class="problem small" role="alert"></p>`;
  el.onsubmit = e => { e.preventDefault(); mineDo("change", { id: p.id, name: el.elements.name.value, colour: el.elements.colour.value }).catch(x => { $(".problem", el).textContent = x.message; }); };
  $("[data-del]", el).onclick = () => mineDo("delete", { id: p.id }).catch(x => { $(".problem", el).textContent = x.message; });
  el.addEventListener("click", e => e.stopPropagation()); el.addEventListener("keydown", e => e.stopPropagation()); return el;
}
function drawMine(map) {
  (map.marks || []).forEach(m => m.remove());
  map.marks = mine.list.filter(p => p.geometry.type === "Point" && p.id !== map.editing?.id).map(p => {
    const m = new maplibregl.Marker({ color: p.colour || MINE_COLOUR, draggable: true, className: "minemarker" }).setLngLat(p.geometry.coordinates).setPopup(new maplibregl.Popup({ offset: 28, maxWidth: "260px" }).setDOMContent(pinPopup(p))).addTo(map);
    let dragged = false; m.on("dragstart", () => { dragged = true; });
    m.on("dragend", () => { setTimeout(() => { dragged = false; }, 0); const q = m.getLngLat().wrap(); mineDo("change", { id: p.id, shape: "point", geometry: { type: "Point", coordinates: rounded([q.lng, q.lat]) } }).catch(e => alert(e.message)); });
    m.getElement().addEventListener("click", e => { e.stopPropagation(); if (!dragged) m.togglePopup(); }); m.getElement().title = p.name; return m;
  });
  const areas = mine.list.filter(p => p.geometry.type === "Polygon").map(p => ({ type: "Feature", properties: { id: String(p.id), name: p.name, colour: p.colour || MINE_COLOUR }, geometry: map.editing?.id === p.id ? map.editing.geometry : p.geometry }));
  if (map.editing && map.editing.id == null) areas.push({ type: "Feature", properties: { id: "", name: "", colour: MINE_COLOUR }, geometry: map.editing.geometry });
  const src = map.getSource && map.getSource("mine"); if (src) src.setData({ type: "FeatureCollection", features: areas });
}
function mineBar(map, html) {
  let bar = map.getContainer().querySelector(".minebar"); if (!html) { bar?.remove(); return null; }
  if (!bar) { bar = document.createElement("div"); bar.className = "minebar"; map.getContainer().appendChild(bar); }
  bar.innerHTML = html; return bar;
}
function stopEditing(map) {
  (map.handles || []).forEach(h => h.remove()); map.handles = []; map.editing = null; map.placing = false; map.getCanvas().style.cursor = "";
  if (map.drawOff) { map.drawOff(); map.drawOff = null; } mineBar(map, ""); map.doubleClickZoom.enable(); drawMine(map);
}
function editCorners(map, p) {                 // drag the corners; the small ones between add a corner; a right click on a corner takes it away
  stopEditing(map); const ring = p.geometry.coordinates[0].slice(0, -1).map(q => [...q]), box = p.shape === "box";
  map.editing = { id: p.id, geometry: p.geometry };
  const show = () => { map.editing.geometry = { type: "Polygon", coordinates: [[...ring, ring[0]]] }; drawMine(map); };
  const handles = () => {
    (map.handles || []).forEach(h => h.remove()); map.handles = [];
    ring.forEach((q, i) => {
      const el = document.createElement("div"); el.className = "vtx"; el.title = box ? "Drag" : "Drag; a right click takes this corner away";
      const h = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(q).addTo(map);
      h.on("drag", () => { const l = h.getLngLat(); if (box) { const o = ring[(i + 2) % 4]; ring.splice(0, 4, ...boxRing([o[0], o[1]], [l.lng, l.lat]).slice(0, 4)); map.handles.forEach((x, j) => j < 4 && j !== i && x.setLngLat(ring[j])); } else ring[i] = [l.lng, l.lat]; show(); });
      h.on("dragend", handles);
      el.addEventListener("contextmenu", e => { e.preventDefault(); e.stopPropagation(); if (!box && ring.length > 3) { ring.splice(i, 1); show(); handles(); } });
      el.addEventListener("click", e => e.stopPropagation()); map.handles.push(h);
    });
    if (!box) ring.forEach((q, i) => {
      const n = ring[(i + 1) % ring.length], el = document.createElement("div"); el.className = "vtx mid"; el.title = "Click or drag: a corner here";
      const h = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([(q[0] + n[0]) / 2, (q[1] + n[1]) / 2]).addTo(map);
      const add = () => { const l = h.getLngLat(); ring.splice(i + 1, 0, [l.lng, l.lat]); show(); handles(); };
      h.on("dragend", add); el.addEventListener("click", e => { e.stopPropagation(); add(); }); map.handles.push(h);
    });
  };
  const bar = mineBar(map, `<b>${esc(p.name)}</b> <span class="mute small">${box ? "drag the corners" : "drag the corners; the small dots add one; a right click on a corner takes it away"}</span><button type="button" class="primary" data-ok>Save</button><button type="button" data-no>Cancel</button><p class="problem small" role="alert"></p>`);
  $("[data-no]", bar).onclick = () => stopEditing(map);
  $("[data-ok]", bar).onclick = async () => { try { await mineDo("change", { id: p.id, shape: p.shape, geometry: { type: "Polygon", coordinates: [[...ring, ring[0]].map(rounded)] } }); stopEditing(map); } catch (e) { $(".problem", bar).textContent = e.message; } };
  show(); handles(); map.fitBounds(placeBounds(p), { padding: 80, maxZoom: 10 });
}
function drawNew(map, shape) {                  // a click: a point; two clicks: a rectangle; clicks, then a double click or Enter: a polygon
  stopEditing(map); map.placing = true; map.getCanvas().style.cursor = "crosshair"; map.doubleClickZoom.disable();
  const pts = [], say = { point: "Click where it is.", box: "Click one corner, then the opposite one.", polygon: "Click the corners; a double click, Enter or a click on the first corner ends it. Backspace takes the last one back." }[shape];
  const bar = mineBar(map, `<b>New ${SHAPE_WORDS[shape].toLowerCase()}</b> <span class="mute small">${say} Esc stops.</span>${shape === "polygon" ? `<button type="button" class="primary" data-ok>Finish</button>` : ""}<button type="button" data-no>Cancel</button><p class="problem small" role="alert"></p>`);
  const draft = (to) => { map.editing = { id: null, geometry: null }; const l = to ? [...pts, to] : pts; if (shape === "box" && l.length === 2) map.editing.geometry = { type: "Polygon", coordinates: [boxRing(l[0], l[1])] }; else if (l.length >= 2) map.editing.geometry = { type: "Polygon", coordinates: [[...l, l[0]]] }; else map.editing = null; drawMine(map); };
  const finish = async () => {
    const name = newName(shape);
    const g = shape === "point" ? { type: "Point", coordinates: rounded(pts[0]) } : { type: "Polygon", coordinates: [(shape === "box" ? boxRing(pts[0], pts[1]) : [...pts, pts[0]]).map(rounded)] };
    try { const out = await mineDo("add", { name, shape, geometry: g }); stopEditing(map); document.querySelectorAll(".minelist").forEach(b => b.open && b.open(out.id)); } catch (e) { $(".problem", bar).textContent = e.message; }
  };
  const lng = e => { const q = e.lngLat.wrap(); return [q.lng, q.lat]; };
  const click = e => {
    const q = lng(e); if (shape === "polygon" && pts.length >= 3) { const a = map.project(pts[0]); if (Math.hypot(a.x - e.point.x, a.y - e.point.y) < 10) return finish(); }
    pts.push(q); if (shape === "point" || (shape === "box" && pts.length === 2)) return finish(); draft();
  };
  const move = e => { if (pts.length) draft(lng(e)); };
  const dbl = e => { e.preventDefault(); if (shape === "polygon") { pts.pop(); if (pts.length >= 3) finish(); } };
  const key = e => { if (e.key === "Escape") stopEditing(map); else if (e.key === "Enter" && shape === "polygon" && pts.length >= 3) finish(); else if (e.key === "Backspace" && pts.length && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); pts.pop(); draft(); } };
  map.on("click", click); map.on("mousemove", move); map.on("dblclick", dbl); document.addEventListener("keydown", key);
  map.drawOff = () => { map.off("click", click); map.off("mousemove", move); map.off("dblclick", dbl); document.removeEventListener("keydown", key); };
  $("[data-no]", bar).onclick = () => stopEditing(map); if ($("[data-ok]", bar)) $("[data-ok]", bar).onclick = () => pts.length >= 3 ? finish() : ($(".problem", bar).textContent = "At least 3 corners.");
}
function toPole(map, north) {
  if (!map.isGlobe) { const b = document.querySelector("#globe, #lglobe"); if (b) b.click(); else setGlobe(map, true); }
  map.flyTo({ center: [0, north ? 85 : -85], zoom: Math.min(map.getZoom(), 2.2), bearing: 0, pitch: 0, duration: 1200 });
}
// the list of one's places (Places tab of Explore, Go to of the other maps)
function wireMineList(box, map) {               // each pin or region a fold: what it is, change it, go there
  const fly = p => { if (isPin(p)) map.flyTo({ center: p.geometry.coordinates, zoom: Math.max(6, Math.min(9, map.getZoom())) }); else map.fitBounds(placeBounds(p), { padding: 60, maxZoom: 10 }); };
  const pins = box.dataset.kind !== "rois", word = pins ? "pin" : "region";
  box.redraw = () => {
    const l = mine.list.filter(p => isPin(p) === pins), local = inAccount() && pins ? localPlaces() : [];
    box.innerHTML = `<div class="row minetools" role="group" aria-label="New ${word}">${pins ? `<button type="button" data-new="point" title="A pin: then click on the map (or a right click on the map: Add a pin here)">+ Pin</button>` : `<button type="button" data-new="box" title="A rectangle: then click two opposite corners">▭ Rectangle</button><button type="button" data-new="polygon" title="A polygon: then click its corners">⬠ Polygon</button>`}${l.length > 1 ? `<button type="button" class="small" data-fold-all title="Fold all">▴</button>` : ""}</div>
      ${local.length ? `<p class="small">${local.length} pin${local.length > 1 ? "s" : ""} or region${local.length > 1 ? "s" : ""} kept in this browser only. <button type="button" class="small" data-move>Move to your account</button></p>` : ""}
      <div class="minefolds">${l.map(p => `<details class="minefold" data-id="${esc(String(p.id))}" ${mine.open.has(String(p.id)) ? "open" : ""}><summary><span class="sw" style="background:${esc(p.colour || MINE_COLOUR)}"></span><span class="nm">${esc(p.name)}</span>${p.watch ? '<span title="Watched: a message when a new capture covers it">🔔</span>' : ""}<button type="button" class="x" data-fly title="Go there" aria-label="Go to ${esc(p.name)}">⌖</button></summary>
        <form class="mineedit"><p class="mute small">${isPin(p) ? "" : SHAPE_WORDS[p.shape] + ": "}${placeWhere(p)}</p><label>Name <input name="name" maxlength="80" required value="${esc(p.name)}"></label><label class="vrow"><span>Colour</span><input type="color" name="colour" value="${esc(p.colour || MINE_COLOUR)}"></label><label>Note <textarea name="note" rows="2" maxlength="1000">${esc(p.note || "")}</textarea></label>${inAccount() ? `<label class="check"><input type="checkbox" name="watch" ${p.watch ? "checked" : ""}> watch: a message when a new capture covers it</label>` : `<p class="mute small">Signed in, a ${word} can be watched: a message when a new capture covers it.</p>`}<div class="row" style="justify-content:start"><button class="primary">Save</button>${isPin(p) ? "" : `<button type="button" data-corners>Edit corners</button>`}<button type="button" data-here>Captures here</button><button type="button" data-del>Delete</button></div>${isPin(p) ? `<p class="mute small">Drag the pin on the map to move it.</p>` : ""}<p class="problem small" role="alert"></p></form></details>`).join("")}</div>
      ${l.length ? "" : `<p class="mute small">${pins ? "None yet: + Pin, or a right click on the map, then Add a pin here." : "None yet: draw a rectangle or a polygon, or import GeoJSON under Pins and regions."}</p>`}
      <p class="small"><a href="#/account/places">Pins and regions</a>: all of them, import, export${inAccount() ? ", watching" : `; kept in this browser only${state.user ? "" : " (signed in, in your account, and they can be watched)"}`}.</p>`;
    box.querySelectorAll("details.minefold").forEach(d => {
      const p = mineOf(d.dataset.id), f = $("form", d);
      d.ontoggle = () => d.open ? mine.open.add(String(p.id)) : mine.open.delete(String(p.id));
      f.colour.oninput = () => { $(".sw", d).style.background = f.colour.value; };
      f.onsubmit = async e => { e.preventDefault(); try { await mineDo("change", { id: p.id, name: f.name.value, colour: f.colour.value, note: f.note.value, ...(f.watch ? { watch: f.watch.checked } : {}) }); } catch (x) { $(".problem", f).textContent = x.message; } };
      if ($("[data-corners]", f)) $("[data-corners]", f).onclick = () => editCorners(map, p);
      $("[data-here]", f).onclick = () => state.usePlace ? state.usePlace(p.id) : (location.hash = "#/captures?mine=" + encodeURIComponent(p.id));
      $("[data-del]", f).onclick = () => { if (confirm(`Delete ${p.name}?`)) mineDo("delete", { id: p.id }).catch(x => { $(".problem", f).textContent = x.message; }); };
      $("[data-fly]", d).onclick = e => { e.preventDefault(); e.stopPropagation(); fly(p); };
    });
  };
  box.open = (id, go) => { const p = mineOf(id); if (p && isPin(p) === pins) { mine.open.add(String(id)); box.redraw(); const d = box.querySelector(`details[data-id="${CSS.escape(String(id))}"]`); if (d) d.scrollIntoView({ block: "nearest" }); if (go) fly(p); } };
  box.onclick = async e => {
    const b = e.target.closest("button"); if (!b || b.closest(".minefold")) return; e.stopPropagation();
    if (b.dataset.new) return drawNew(map, b.dataset.new);
    if (b.dataset.foldAll != null) { box.querySelectorAll("details.minefold").forEach(d => { d.open = false; }); return; }
    if (b.dataset.move != null) { try { await api("places/add", { places: localPlaces().map(({ id, local, watch, ...p }) => p) }); localStorage.removeItem("hypso.mine"); localStorage.setItem("hypso.marks", "[]"); await loadMine(true); redrawMine(); } catch (x) { alert(x.message); } }
  };
  box.redraw();
}
function wireGoto(box, map) {
  const d = $(".gotomenu", box) || box, form = $("form", d), bad = $(".problem", d), say = t => { bad.textContent = t; }, fly = (lat, lon) => map.flyTo({ center: [lon, lat], zoom: Math.max(6, Math.min(9, map.getZoom())) });
  const typed = () => { const c = parseCoords(form.elements.where.value); say(c ? "" : "Latitude and longitude, for example 63.42, 10.39"); return c; };
  const mark = (lat, lon) => mineDo("add", { name: newName("point"), shape: "point", geometry: { type: "Point", coordinates: rounded([lon, lat]) } }).then(out => document.querySelectorAll(".minelist").forEach(b => b.open && b.open(out.id))).catch(e => say(e.message));
  form.onsubmit = e => { e.preventDefault(); const c = typed(); if (c) fly(...c); };
  $("[data-mark]", d).onclick = () => { const c = typed(); if (c) { mark(...c); fly(...c); } };
  d.querySelectorAll("[data-pole]").forEach(b => b.onclick = () => toPole(map, b.dataset.pole === "n"));
  map.on("contextmenu", ev => {                // a right click asks first: a pin set by accident was too easy (TODO 57)
    if (map.placing) return; ev.preventDefault(); const p = ev.lngLat.wrap(), el = document.createElement("div"); el.className = "pinask";
    el.innerHTML = `<p class="mute small">${degrees(p.lat, "N", "S")}, ${degrees(p.lng, "E", "W")}</p><button type="button" class="small primary">Add a pin here</button>`;
    const pop = new maplibregl.Popup({ closeButton: true, closeOnClick: true, offset: 6 }).setLngLat(ev.lngLat).setDOMContent(el).addTo(map);
    $("button", el).onclick = e => { e.stopPropagation(); pop.remove(); mark(p.lat, p.lng); }; el.addEventListener("click", e => e.stopPropagation());
  });
  ready(map).then(() => { if (!map.getSource("mine")) return; map.on("mouseenter", "mine-fill", e => { if (!map.placing) map.getCanvas().title = e.features[0].properties.name; }); map.on("mouseleave", "mine-fill", () => { map.getCanvas().title = ""; }); });
  loadMine().then(() => { box.querySelectorAll(".minelist").forEach(l => wireMineList(l, map)); drawMine(map); });
  const out = e => { if (!document.body.contains(d)) return document.removeEventListener("click", out); if (d.matches("details") && d.open && e.target.isConnected && !d.contains(e.target) && !map.placing && !d.closest(".sidepane") && !e.target.closest(".minebar, .vtx")) d.open = false; }; document.addEventListener("click", out);
}
document.addEventListener("click", e => { for (const d of document.querySelectorAll("details.barmenu[open]")) if (!d.contains(e.target)) d.open = false; });
document.addEventListener("toggle", e => { const d = e.target; if (d.matches?.("details.barmenu, .lbar details.gotomenu") && d.open) d.closest(".lbar").querySelectorAll("details.barmenu[open], details.gotomenu[open]").forEach(x => { if (x !== d && !x.contains(d)) x.open = false; }); }, true);   /* a menu inside another (Map options) leaves its parent open */
function wireShow(box, outlines, sitesOn, dotsOn) {
  const d = $(".viewshow", box) || $(".showmenu", box); if (!d) return; const save = (k, v) => { try { localStorage.setItem("hypso." + k, JSON.stringify(v)); } catch { /* */ } };
  d.querySelectorAll("[data-show]").forEach(i => { const k = i.dataset.show; i.checked = k === "outlines" ? !outlinesHidden() : extras()[k]; i.onchange = () => { if (k === "outlines") { save(EXTRAS.hidden, !i.checked); outlines && outlines(); } else { save(EXTRAS.key, { ...extras(), [k]: i.checked }); state.maps.forEach(showExtras); state.maps.forEach(m => m.showPad?.()); state.maps.forEach(showColours); state.maps.forEach(showSpace); state.maps.forEach(showNight); state.maps.forEach(starsFor); if (k === "me") state.maps.forEach(m => showMe(m, i.checked)); if (k === "sites") showSites(sitesOn()); if (k === "dots" || k === "counts" || k === "heat" || k === "marksAway") dotsOn && dotsOn(); if (k === "noOverlap") state.maps.forEach(m => m.rgb && m.rgb.refocus()); if (k === "shade" || k === "openOnly") outlines && outlines(); } }; });
  const put = (k, v) => { save(EXTRAS.key, { ...extras(), [k]: v }); fillColours(d); k === "dotColour" ? dotsOn && dotsOn() : state.maps.forEach(showColours); };
  d.querySelectorAll("[data-colour]").forEach(i => i.oninput = () => put(i.dataset.colour, i.value)); d.querySelectorAll("[data-colourreset]").forEach(b => b.onclick = e => { e.preventDefault(); put(b.dataset.colourreset, OWN[b.dataset.colourreset]); }); fillColours(d);
  wireTerrain(d);
  const air = $("[data-air]", d); if (air) { air.value = extras().air; air.oninput = () => { save(EXTRAS.key, { ...extras(), air: +air.value }); state.maps.forEach(m => { m.skyKey = null; airFor(m); }); }; }
  const lo = $("[data-lineop]", d); if (lo) { lo.value = extras().outlineOpacity; lo.oninput = () => { save(EXTRAS.key, { ...extras(), outlineOpacity: +lo.value }); outlines && outlines(); }; }
  const most = $("[data-rgbmost]", d), foc = $("[data-focus]", d), dep = () => { const f = extras().focus; if (most) most.disabled = f === "off"; const no = $("[data-show=noOverlap]", d); if (no) no.disabled = f === "off"; };
  if (most) { most.value = String(extras().rgbMost); most.onchange = () => { save(EXTRAS.key, { ...extras(), rgbMost: +most.value }); state.maps.forEach(m => m.rgb && m.rgb.refocus()); }; }
  if (foc) { foc.value = extras().focus; foc.onchange = () => { save(EXTRAS.key, { ...extras(), focus: foc.value }); dep(); state.maps.forEach(m => m.rgb && m.rgb.refocus()); }; dep(); }
  const mks = d.querySelectorAll("[data-zmark]"); mks.forEach(b => { b.checked = !!extras()[b.dataset.zmark]; b.onchange = () => { save(EXTRAS.key, { ...extras(), [b.dataset.zmark]: b.checked }); $("[data-colour=dotColour]", d)?.closest("label")?.classList.toggle("off", !extras().dots); $(".heatop", d)?.classList.toggle("off", !extras().heat); dotsOn && dotsOn(); }; });
  $(".heatop", d)?.classList.toggle("off", !extras().heat); const ho = $("[data-heatop]", d); if (ho) { ho.value = extras().heatOpacity ?? 1; ho.oninput = () => { save(EXTRAS.key, { ...extras(), heatOpacity: +ho.value }); outlines && outlines(); }; }
  const pn = $("[data-pins]", d); if (pn) { pn.value = extras().pins; pn.onchange = () => { save(EXTRAS.key, { ...extras(), pins: pn.value }); dotsOn && dotsOn(); outlines && outlines(); }; }
  const dn = $("[data-dense]", d); if (dn) { if (extras().dense === "coverage") save(EXTRAS.key, { ...extras(), dense: "fade" }); dn.value = extras().dense;   /* the coverage map is gone: its choosers get Fade */ dn.onchange = () => { save(EXTRAS.key, { ...extras(), dense: dn.value }); state.maps.forEach(m => m.dense?.soon(0)); }; }
  const st = $("[data-strength]", d); if (st) { st.value = extras().shadeStrength; st.oninput = () => { save(EXTRAS.key, { ...extras(), shadeStrength: +st.value }); outlines(); }; }
  const rs = $("[data-showreset]", d); if (rs) rs.onclick = () => { for (const k of [EXTRAS.key, EXTRAS.hidden]) localStorage.removeItem("hypso." + k); if (EXTRAS.key !== "extras") localStorage.setItem("hypso." + EXTRAS.key, "{}"); wireShow(box, outlines, sitesOn, dotsOn); state.maps.forEach(m => { showExtras(m); showColours(m); showSpace(m); showMe(m, extras().me); }); if (sitesOn) showSites(sitesOn()); dotsOn && dotsOn(); outlines && outlines(); };
  const dens = $("[data-density]", d); dens.value = extras().density; const gt = $("[data-show=gridText]", d); dens.disabled = gt.disabled = !extras().grid; dens.onchange = () => { save(EXTRAS.key, { ...extras(), density: dens.value }); state.maps.forEach(showExtras); };
  $("[data-show=grid]", d).addEventListener("change", e => { dens.disabled = gt.disabled = !e.target.checked; });
  const out = e => { if (!document.body.contains(d)) return document.removeEventListener("click", out); if (d.open && !d.contains(e.target) && !d.closest(".sidepane")) d.open = false; }; document.addEventListener("click", out);
}
function showOn(map, list) {
  const look = new Map(); for (const g of groupsOf(list)) for (const c of g.list) look.set(c.name, { fill: Math.max(0.012, Math.min(0.18, 1 - 0.6 ** (1 / g.list.length))), line: Math.max(0.2, Math.min(1, 2.5 / Math.sqrt(g.list.length))) });
  map.getSource("fp").setData({ type: "FeatureCollection", features: list.filter(c => state.footprints.has(c.name)).map(c => ({ type: "Feature", properties: { ...props(c), ...look.get(c.name) }, geometry: state.footprints.get(c.name) })) });
  const pts = { type: "FeatureCollection", features: list.filter(c => c.lon != null).map(c => ({ type: "Feature", properties: props(c), geometry: { type: "Point", coordinates: [c.lon, c.lat] } })) };
  map.getSource("pt").setData(pts); map.getSource("heat")?.setData(pts); map.getSource("pins")?.setData(pts);
}
function bounds(list) {
  const b = new maplibregl.LngLatBounds();
  const walk = x => typeof x[0] === "number" ? b.extend(x) : x.forEach(walk);
  list.forEach(c => state.footprints.has(c.name) ? walk(state.footprints.get(c.name).coordinates) : c.lon != null && b.extend([c.lon, c.lat]));
  return b;
}
// The captures' reprojected RGB in their true place, on map or globe. Modes: "outline" none, "one" the chosen capture's,
// "all" those in view (at most RGB_MAX, nearest the centre first). The outlines stay in every mode.
const fpClear = (a, b) => { const fa = state.footprints.get(a.name), fb = state.footprints.get(b.name); return !fa || !fb || !ringsOf(fb).some(r => covers(fa, { type: "Polygon", coordinates: [[...r, r[0]]] })); };   // their footprints do not overlap
const hash01 = t => { let h = 2166136261; for (let i = 0; i < t.length; i++) h = Math.imul(h ^ t.charCodeAt(i), 16777619); return (h >>> 0) / 4294967296; };   // the same for a name every time
const RGB_MAX = 40, RGB_NAMES = { outline: "Outlines only", one: "Picture: selected", all: "Pictures: all in view" };
const RGBS = [["l1c", "L1C RGB, TOA reflectance"], ["l1a", "L1A RGB, raw counts"], ["l2a_rrs_ocsmart", "L2A RGB, Rrs (OC-SMART)"], ["l2a_rhos_dps", "L2A RGB, rhos (DPS)"], ["l2a_rhos_machi", "L2A RGB, rhos (MACHI)"], ["l2a_rrs_polymer", "L2A RGB, Rrs (POLYMER)"], ["l2a_rrs_acolite", "L2A RGB, Rrs (ACOLITE)"]];
const fieldTitle = (k, f) => `${f.level || (k === "flags" ? "L1C" : /^(rrs|rhos|aod)/.test(k) ? "L2A" : "L2B")} ${f.title}`;
const knownProduct = k => RGBS.some(x => x[0] === k) || k in state.renders.fields, productNow = () => knownProduct(read("product", "l1c")) ? read("product", "l1c") : "l1c";
// a picture made from a variant (other settings than the defaults, e.g. unmasked): its label, shown as a badge
const variantOf = (c, k) => state.swaths[c.name]?.variants?.[k] || state.renders.captures[c.name]?.variants?.[k] || "";
const variantBadge = (c, k) => { const v = variantOf(c, k); return v ? ` <span class="badge variant" title="Made with other settings than the defaults (${esc(v)}): this capture has no result of this method with the defaults">${esc(v)}</span>` : ""; };
// captures without a picture of the chosen product: greyed out (default), hidden (a filter, so also off the map and the counts), or as usual (their true colour picture)
const lackMode = () => { const m = read("lacking", "dim"); return ["dim", "hide", "show"].includes(m) ? m : "dim"; };
const lacks = c => { const k = productNow(); return k !== "l1c" && !hasPicture(c, k); };
const dimmed = caps => lackMode() === "dim" && caps.every(lacks);
// in a stack: how many of its captures have a picture of the chosen product (with true colour, all of them do: nothing shown)
const haveCount = it => { const k = productNow(); if (it.single || k === "l1c") return ""; const n = it.caps.filter(c => !lacks(c)).length; return `<span class="havecount${n ? "" : " none"}" title="${n} of ${it.caps.length} captures here have ${esc(productName(k))}">${n} of ${it.caps.length}</span>`; };
const withCount = caps => { const k = productNow(); if (k === "l1c" || !caps?.length) return ""; const n = caps.filter(c => !lacks(c)).length; return `<span class="xwith" title="${n} of ${caps.length} have a picture of ${esc(productName(k))}">${n} with ${esc(productName(k))}</span>`; };
const lackMark = caps => dimmed(caps) ? `<span class="lackmark">No ${esc(productName(productNow()))}</span>` : "";
const hasPicture = (c, k) => k === "l1c" ? c.hasImages : k in state.renders.fields ? !!state.renders.captures[c.name]?.fields.includes(k) : !!state.swaths[c.name]?.products.includes(k);
const pictureUrl = (c, k, dataset, map = true) => k === "l1c" ? url(c, map ? "images/map.webp" : "images/rgb.webp", dataset) : `swaths/${[holder(c, dataset).dataset, c.name].map(encodeURIComponent).join("/")}/${k in state.renders.fields ? "f_" : ""}${k}${map || mapOnly ? "_map" : ""}.webp`;
/* a copy made smaller for a web space (portal.demo --map-only) has only the north-up pictures of the products */
const mapOnly = !!document.querySelector('meta[name="hypso-swaths"][content="map"]');
// the picture of a capture for a product: that product's, or its RGB when the capture does not have it (missing: what was wanted)
const pictureOf = (c, k, dataset, map = true) => k !== "l1c" && hasPicture(c, k) ? { k, src: pictureUrl(c, k, dataset, map) } : c.hasImages ? { k: "l1c", src: url(c, map ? "images/map.webp" : "images/rgb.webp", dataset), missing: k !== "l1c" ? k : null } : null;
const productLabel = k => RGBS.find(x => x[0] === k)?.[1] || (state.renders.fields[k] ? fieldTitle(k, state.renders.fields[k]) : productName(k));   // as in the menu above the map
const pictureNote = (k, missing) => missing ? `No ${productLabel(missing)} for this capture: ${productLabel(k)} shown` : "";
function productOptions(now, list) {           // with how many captures of the list have it
  const n = k => list.filter(c => hasPicture(c, k)).length, opt = (k, t) => { const m = n(k); return `<option value="${k}" ${k === now ? "selected" : ""} ${m || k === now ? "" : "disabled"}>${esc(t)} (${m})</option>`; }, F = Object.entries(state.renders.fields);
  return `<optgroup label="RGB">${RGBS.map(([k, t]) => opt(k, t)).join("")}</optgroup>${uniq(F, x => [x[1].heading]).map(h => `<optgroup label="${esc(h)}">${F.filter(x => x[1].heading === h).map(([k, v]) => opt(k, fieldTitle(k, v))).join("")}</optgroup>`).join("")}`;
}
function showLegend(el, key, range) {          // the colour scale of a product; none for RGBs. range: another min and max (a filter's)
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
const hasValues = (c, k) => !!state.renders.captures[c.name]?.values && hasPicture(c, k);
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
const fmtValue = (x, f) => x == null ? "no value" : !isFinite(x) ? (x > 0 ? "over 65000" : "under -65000") : `${+x.toPrecision(3)}${f.units && f.units !== "1" ? " " + f.units : ""}`;
// the colours of a field: its 17 stops, between them linearly
const hexRgb = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16));
function colourOf(f, lo, hi) { const stops = f.stops.map(hexRgb), n = stops.length - 1; return x => { const p = f.log ? Math.log(x / lo) / Math.log(hi / lo) : (x - lo) / (hi - lo), q = Math.max(0, Math.min(1, isFinite(p) ? p : x > 0 ? 1 : 0)) * n, i = Math.min(n - 1, Math.floor(q)), r = q - i; return stops[i].map((a, j) => a + (stops[i + 1][j] - a) * r); }; }
// the filter of each field, kept in this browser: lo, hi (blank: the scale), out "hide" or "clip", stretch (the colours to lo..hi), hide (bit names of the L1C masks and the quality flags), only (classes shown)
const pixFilters = () => read("pixfilter", {}), pixFilter = k => pixFilters()[k] || null;
const filterOn = f => !!f && (f.lo != null || f.hi != null || (f.hide || []).length > 0 || f.only != null);
function setPixFilter(k, f) { const all = pixFilters(); if (filterOn(f)) all[k] = f; else delete all[k]; try { localStorage.setItem("hypso.pixfilter", JSON.stringify(all)); } catch { /* */ } }
const filterRange = (k, F) => { const f = state.renders.fields[k]; return F?.stretch && (F.lo != null || F.hi != null) ? { min: F.lo ?? f.min, max: F.hi ?? f.max } : null; };
async function filteredPicture(c, k, dataset, F) {    /* the picture again from its values, with the filter: an object URL, or null (as it was) */
  const f = state.renders.fields[k], q = qualityOf(k), hideNames = new Set(F.hide || []);
  const [v, m, qq] = await Promise.all([valuesOf(c, k, dataset), [...hideNames].some(n => bitNames("flags", 65535).includes(n)) && k !== "flags" ? valuesOf(c, "flags", dataset) : null, q && [...hideNames].some(n => bitNames(q, 65535).includes(n)) ? valuesOf(c, q, dataset) : null]);
  if (!v) return null;
  const bitsOf = (key, names) => (state.renders.fields[key]?.bits || []).filter(([n]) => names.has(n)).reduce((a, [, b]) => a | b, 0), mHide = bitsOf("flags", hideNames), qHide = q ? bitsOf(q, hideNames) : 0;
  const out = new ImageData(v.w, v.h), o = out.data, integer = isBits(k), r = filterRange(k, F), col = integer ? null : colourOf(f, r?.min ?? f.min, r?.max ?? f.max);
  const classes = integer ? f.classes.map(([, h]) => hexRgb(h)) : null, only = F.only ? new Set(F.only) : null;
  for (let i = 0; i < v.w * v.h; i++) {
    const x = valueAt(v, i, integer); if (x == null) continue;
    if (mHide && m && (valueAt(m, i, true) & mHide)) continue;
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
function pixBoxes(k, F) {
  const f = state.renders.fields[k], q = qualityOf(k), hidden = new Set(F.hide || []), flagNames = k === "flags" ? [] : bitNames("flags", 65535), qNames = q ? bitNames(q, 65535) : [];
  const box = (title, names) => names.length ? `<div class="pfhide"><span class="mute">${esc(title)}</span>${names.map(n => `<label class="check"><input type="checkbox" data-hide="${esc(n)}" ${hidden.has(n) ? "checked" : ""}> ${esc(n)}</label>`).join("")}</div>` : "";
  const only = f.bits ? `<div class="pfhide"><span class="mute">Show</span>${f.classes.map(([n]) => `<label class="check"><input type="checkbox" data-only="${esc(n)}" ${!F.only || F.only.includes(n) ? "checked" : ""}> ${esc(n)}</label>`).join("")}</div>` : "";
  return only + box("Hide L1C masks", flagNames) + box(q ? `Hide ${state.renders.fields[q].title.replace(/^Quality flags, /, "")} flags` : "", qNames);
}
function pixRead(el, k, F) {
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
function pixelTools(map, overlay, legend, dataset, opts = {}) {
  let key = null, made = new Map(), turn = 0, at = null, queued = false, sig = "";
  const filterOf = k => opts.filterOf ? opts.filterOf(k) : pixFilter(k) || {};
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
    const range = f.bits ? "" : `<div class="pfrange"><label>From <input type="number" step="any" name="lo" value="${F.lo ?? ""}" placeholder="${f.min}"></label><label>to <input type="number" step="any" name="hi" value="${F.hi ?? ""}" placeholder="${f.max}"></label><span class="mute">${esc(f.units && f.units !== "1" ? f.units : "")}</span></div><div class="pfrow"><select name="out" aria-label="Outside the range"><option value="hide">outside: hidden</option><option value="clip" ${F.out === "clip" ? "selected" : ""}>outside: end colours</option></select><label class="check"><input type="checkbox" name="stretch" ${F.stretch ? "checked" : ""}> colours to this range</label></div>`;
    legend.insertAdjacentHTML("beforeend", `<details class="pfilter" ${filterOn(F) || legend.dataset.open === key ? "open" : ""}><summary>Filter${filterOn(F) ? " (on)" : ""}</summary>${range}${pixBoxes(key, F)}<button type="button" class="pfreset" ${filterOn(F) ? "" : "disabled"}>Reset</button></details>`);
    const det = $(".pfilter", legend); det.ontoggle = () => { legend.dataset.open = det.open ? key : ""; };
    const save = () => { const g = pixRead(legend, key, F), val = n => { const x = $(`[name=${n}]`, legend)?.value; return x === "" || x == null || !isFinite(+x) ? null : +x; };
      if (!f.bits) { g.lo = val("lo"); g.hi = val("hi"); g.out = $("[name=out]", legend).value; g.stretch = $("[name=stretch]", legend).checked; }
      setPixFilter(key, g); draw(); redraw(); };
    legend.querySelectorAll(".pfilter input, .pfilter select").forEach(x => x.onchange = save);
    $(".pfreset", legend).onclick = () => { setPixFilter(key, null); draw(); redraw(); };
  }
  const hasAny = () => Object.values(state.renders.captures).some(x => x.values && x.fields.includes(key));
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
let STATS = null, statsWait = null;
const loadStats = () => statsWait ||= fetch("reports/stats.json").then(r => r.ok ? r.json() : {}).catch(() => ({})).then(s => { STATS = { edges: s.edges || {}, captures: s.captures || {} }; return STATS; });
const numOf = x => x === "" || x == null || !isFinite(+x) ? null : +x;
const pvParts = t => (t || "").split("|").filter(Boolean).map(x => { const [k, s, a, b, n] = x.split(","); return s === "flag" ? { k, s, flag: a, op: b === "gt" ? "gt" : "lt", n: numOf(n) ?? 0 } : { k, s: s === "median" ? "median" : "share", lo: numOf(a), hi: numOf(b), n: numOf(n) ?? 0 }; }).filter(p => state.renders.fields[p.k]);
const pvText = list => list.map(p => (p.s === "flag" ? [p.k, "flag", p.flag, p.op, p.n] : p.s === "median" ? [p.k, "median", p.lo ?? "", p.hi ?? ""] : [p.k, "share", p.lo ?? "", p.hi ?? "", p.n]).join(",")).join("|");
function shareIn(k, h, lo, hi) {               /* of the valid pixels, the share between lo and hi: from the histogram, evenly within a bin (on the log scale where the field's is) */
  const e = STATS?.edges[k], f = state.renders.fields[k]; if (!e || !h) return null; const n = h.reduce((a, b) => a + b, 0); if (!n) return null;
  const T = x => f.log ? Math.log(x) : x, L = lo ?? -Infinity, H = hi ?? Infinity; let s = 0;
  if (L < e[0]) s += h[0]; if (H > e[e.length - 1]) s += h[h.length - 1];
  for (let i = 0; i + 1 < e.length; i++) { const a = Math.max(e[i], L), b = Math.min(e[i + 1], H); if (b > a) s += h[i + 1] * (T(b) - T(a)) / (T(e[i + 1]) - T(e[i])); }
  return s / n;
}
function pvMatch(c, p) {
  const s = STATS?.captures[c.name]?.[p.k]; if (!s || !s.n) return false;
  if (p.s === "flag") { const share = 100 * (s.f?.[p.flag] ?? 0) / s.n; return p.op === "gt" ? share >= p.n : share <= p.n; }
  if (p.s === "median") return (p.lo == null || s.p50 >= p.lo) && (p.hi == null || s.p50 <= p.hi);
  const x = shareIn(p.k, s.h, p.lo, p.hi); return x != null && 100 * x >= p.n;
}
const pvWords = p => { const f = state.renders.fields[p.k], u = f.units && f.units !== "1" ? " " + f.units : "", r = p.lo != null && p.hi != null ? `${p.lo} to ${p.hi}${u}` : p.lo != null ? `≥ ${p.lo}${u}` : p.hi != null ? `≤ ${p.hi}${u}` : "";
  return p.s === "flag" ? `${f.title}: ${p.flag} on ${p.op === "gt" ? "≥" : "≤"} ${p.n}%` : p.s === "median" ? `${f.title}: median ${r || "any"}` : `${f.title}: ${p.n}%+ of pixels ${r || "valid"}`; };
const pvFieldOptions = now => { const F = Object.entries(state.renders.fields); return uniq(F, x => [x[1].heading]).map(h => `<optgroup label="${esc(h)}">${F.filter(x => x[1].heading === h).map(([k, v]) => `<option value="${k}" ${k === now ? "selected" : ""}>${esc(fieldTitle(k, v))}</option>`).join("")}</optgroup>`).join(""); };
function pvRow(p) {
  const f = state.renders.fields[p.k], u = f.units && f.units !== "1" ? `<span class="mute">${esc(f.units)}</span>` : "", n = `<input type="number" data-pv="n" min="0" max="100" step="any" value="${p.n}" aria-label="Per cent of the pixels">`;
  const what = f.bits ? `<select data-pv="flag" aria-label="Flag">${f.bits.map(([x]) => `<option ${x === p.flag ? "selected" : ""}>${esc(x)}</option>`).join("")}</select><span class="row nowrap"><select data-pv="op" aria-label="At most or at least"><option value="lt">on at most</option><option value="gt" ${p.op === "gt" ? "selected" : ""}>on at least</option></select>${n}<span>% of pixels</span></span>`
    : `<span class="row nowrap"><select data-pv="s" aria-label="Statistic"><option value="share">at least</option><option value="median" ${p.s === "median" ? "selected" : ""}>median</option></select>${p.s === "median" ? "" : `${n}<span>% of pixels</span>`}</span><span class="row nowrap"><input type="number" data-pv="lo" step="any" value="${p.lo ?? ""}" placeholder="${f.min}" aria-label="From"><span>to</span><input type="number" data-pv="hi" step="any" value="${p.hi ?? ""}" placeholder="${f.max}" aria-label="To">${u}</span>`;
  return `<div class="pvrow" data-pvrow data-k="${p.k}"><div class="row nowrap"><select data-pv="k" aria-label="Product">${pvFieldOptions(p.k)}</select><button type="button" class="pvx" title="Remove this condition" aria-label="Remove this condition">×</button></div><div class="pvwhat">${what}</div></div>`;
}
const pvNew = k => state.renders.fields[k]?.bits ? { k, s: "flag", flag: state.renders.fields[k].bits[0][0], op: "lt", n: 10 } : { k, s: "share", lo: null, hi: null, n: 10 };
function pvReadRow(r) {
  const g = n => r.querySelector(`[data-pv=${n}]`)?.value, k = g("k"), f = state.renders.fields[k], was = r.dataset.k;
  if (was && was !== k && !!state.renders.fields[was]?.bits !== !!f.bits) return pvNew(k);   /* a value product for a flag one or back: start again */
  return f.bits ? { k, s: "flag", flag: f.bits.some(([x]) => x === g("flag")) ? g("flag") : f.bits[0][0], op: g("op") === "gt" ? "gt" : "lt", n: numOf(g("n")) ?? 10 } : { k, s: g("s") === "median" ? "median" : "share", lo: numOf(g("lo")), hi: numOf(g("hi")), n: numOf(g("n")) ?? 10 };
}
const pvRead = el => [...el.querySelectorAll("[data-pvrow]")].map(pvReadRow);
function rgbOverlay(map, dataset, { mode, opacity, picture }) {
  const o = { mode, opacity, picture, chosen: null, peek: null, peeks: [], group: [], list: [], trail: [], fade: 0 }, have = new Set(), leaving = new Map();   // fade: ms (the slideshow), pictures fade in and out
  const drop = n => { if (!map.style) return; const id = "rgb " + n; if (map.getLayer(id)) map.removeLayer(id); if (map.getSource(id)) map.removeSource(id); };
  const usable = c => c && c.map_corners && c.hasImages && (!o.has || o.has(c));
  o.urlOf = c => new URL(o.picture ? o.picture(c) : url(c, "images/map.webp", dataset), location.href.split("#")[0]).href;
  // how far from the middle of the view (0 there, 1 in the corners); and how much of a picture is left there
  o.radial = c => { const box = map.getContainer(), W = box.clientWidth / 2 || 1, H = box.clientHeight / 2 || 1, p = map.project([c.lon, c.lat]); return Math.hypot((p.x - W) / W, (p.y - H) / H) / Math.SQRT2; };
  // fewer and fainter toward the sides (View, Pictures: of the pictures, the outlines or both): which are kept is chosen when the
  // map stops (from the middle out, thinner outward, none over another if so chosen); how faint, at every frame by the distance
  const focusOf = what => { const f = extras().focus; return f === "both" || f === what; }, fixed = c => [o.chosen, o.peek, ...o.peeks, ...o.group].includes(c);
  const fade = c => fixed(c) ? 1 : !o.kept.has(c.name) ? 0 : Math.max(0, Math.min(1, 1 - (o.radial(c) - 0.35) / 0.45));
  const focusK = c => o.mode !== "all" || !focusOf("pictures") ? 1 : fade(c);
  o.kept = new Set();
  o.plan = () => {
    const x = extras(); o.kept = new Set(); if (x.focus === "off") return; const kept = [], most = Math.max(1, Math.min(150, +x.rgbMost || RGB_MAX));   // At once: how many are kept

    const cands = o.list.filter(c => c.lon != null && !fixed(c) && o.inView(c)).map(c => [c, o.radial(c)]).sort((a, b) => a[1] - b[1]);
    for (const c of [o.chosen, o.peek, ...o.group]) if (c) kept.push(c);
    for (const [c, r] of cands) {
      if (r >= 0.8 || (r >= 0.35 && hash01(c.name) >= ((0.8 - r) / 0.45) ** 1.5)) continue;
      if (x.noOverlap && kept.some(y => !fpClear(c, y))) continue;
      kept.push(c); o.kept.add(c.name); if (o.kept.size >= most) break;
    }
  };
  o.outlineFade = () => {                     // the outlines: their feature state fk (setOutlines multiplies by it)
    if (!map.getSource("fp")) return; const on = focusOf("outlines");
    if (!on) { if (o.faded) { for (const c of o.list) if (state.footprints.has(c.name)) map.removeFeatureState({ source: "fp", id: c.name }, "fk"); o.faded = false; } return; }
    o.faded = true; for (const c of o.list) if (c.lon != null && state.footprints.has(c.name)) map.setFeatureState({ source: "fp", id: c.name }, { fk: o.inView(c) ? fade(c) : 0 });
  };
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
    if (o.alone && o.chosen) return [o.chosen, ...o.group].filter(usable);   /* Isolate: the selected capture only */      // RGB under the mouse: that one, also with outlines only
    const one = [...new Set([o.peek, ...o.peeks.slice(0, 8), ...o.group, o.chosen, ...o.trail])].filter(usable);
    if (o.mode === "one" || map.getZoom() < 3) return one;
    const centre = map.getCenter(), b = map.getBounds(), d = c => centre.distanceTo(new maplibregl.LngLat(c.lon, c.lat));
    const seen = c => { const f = state.footprints.get(c.name); if (!f) return false; const r = bounds([c]); return !(r.getEast() < b.getWest() || r.getWest() > b.getEast() || r.getNorth() < b.getSouth() || r.getSouth() > b.getNorth()); };
    const focus = o.mode === "all" && focusOf("pictures"), most = focus ? Math.max(1, Math.min(120, +extras().rgbMost || RGB_MAX)) : RGB_MAX;   // Pictures at once: only with fewer toward the sides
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
        map.addLayer({ id, type: "raster", source: id, paint: { "raster-fade-duration": 0, "raster-opacity": o.fade ? 0 : seen(c), "raster-opacity-transition": { duration: o.fade, delay: 0 } } }, "fp-line"); have.add(c.name); o.after?.(c);
        if (o.fade) { const to = seen(c); requestAnimationFrame(() => { if (map.getLayer(id)) map.setPaintProperty(id, "raster-opacity", to); }); }
      } else map.setPaintProperty(id, "raster-opacity", seen(c));
    }
    // below the outlines, except in front: the chosen one(s), then what is pointed at (only as long as it is)
    const order = [...new Set([o.peek, ...o.peeks, o.chosen, ...o.group])].filter(c => c && have.has(c.name)).reverse(), top = new Set(order.map(c => c.name)); for (const n of have) if (!top.has(n)) map.moveLayer("rgb " + n, "fp-line");
    const above = map.getLayer("tick-line") ? "tick-line" : "cluster"; for (const c of order) map.moveLayer("rgb " + c.name, above);   /* over the light fill of the selected ones, under their outlines */
    map.getSource("peek").setData({ type: "FeatureCollection", features: [...new Set([o.peek, ...o.peeks])].filter(c => c && state.footprints.has(c.name)).map(c => ({ type: "Feature", properties: {}, geometry: state.footprints.get(c.name) })) });
  };
  o.shown = () => [...have].filter(n => !leaving.has(n)).map(n => state.byName.get(n)).filter(Boolean);
  o.set = change => { Object.assign(o, change); if ("list" in change) { o.plan(); o.outlineFade(); } o.draw(); };
  o.refocus = () => { o.plan(); o.outlineFade(); o.draw(); };
  o.reset = () => { for (const n of [...have]) { drop(n); have.delete(n); } for (const [n, t] of leaving) { clearTimeout(t); drop(n); } leaving.clear(); };   // other pictures from now on
  o.inView = c => { const b = map.getBounds(), r = bounds([c]); return !r.isEmpty() && !(r.getEast() < b.getWest() || r.getWest() > b.getEast() || r.getNorth() < b.getSouth() || r.getSouth() > b.getNorth()); };
  let fk = 0; map.on("move", () => { if (extras().focus === "off" || fk) return; fk = requestAnimationFrame(() => { fk = 0; o.outlineFade(); if (o.mode !== "all" || !focusOf("pictures")) return; const some = o.peek || o.peeks.length; for (const n of have) { const c = state.byName.get(n), id = "rgb " + n; if (c && map.getLayer(id) && !leaving.has(n)) map.setPaintProperty(id, "raster-opacity", c === o.peek || o.peeks.includes(c) ? 1 : (some ? o.opacity * 0.5 : o.opacity) * focusK(c)); } }); });   // fading toward the sides while the map moves
  map.on("moveend", () => { const left = o.trail.filter(o.inView), gone = left.length !== o.trail.length; o.trail = left; o.plan(); o.outlineFade(); if (o.mode === "all" || gone) o.draw(); });   // earlier ones go once wholly out of view
  return o;
}
const rgbSelect = modes => `<select id="rgb" aria-label="Captures as">${modes.map(m => `<option value="${m}">${modes.length === 2 && m === "one" ? "RGB" : modes.length === 2 ? "Outline" : RGB_NAMES[m]}</option>`).join("")}</select>`, RGB_OPACITY = `<input type="range" id="opacity" min="0" max="100" aria-label="RGB opacity">`;
const rgbControls = modes => `${rgbSelect(modes)}<label class="fade">opacity ${RGB_OPACITY}</label>`;
function wireRgb(o) {
  const s = $("#rgb"), f = $("#opacity"), save = () => { try { localStorage.setItem("hypso.rgb", JSON.stringify({ mode: o.mode, opacity: o.opacity })); } catch { /* */ } };
  const show = () => { s.value = o.mode; f.value = Math.round(o.opacity * 100); f.disabled = o.mode === "outline"; };
  if (![...s.options].some(x => x.value === o.mode)) o.mode = "one";
  s.onchange = () => { o.set({ mode: s.value }); show(); save(); };
  f.oninput = () => o.set({ opacity: f.value / 100 }); f.onchange = save; show();
}
const rgbStart = () => ({ mode: "one", opacity: 1, ...read("rgb", {}) });

// A timeline with a start and an end handle, the number of captures over time, and dates whose spacing follows the scale.
// Wheel or pinch on it zooms, dragging the axis moves it, dragging the period moves the period, double click shows all.
const DAY = 864e5;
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
  };
  return api;
}

// Explode view: captures that overlap where the map was clicked, spread out around that point with their pictures.
// Very many captures of a place are shown in groups, and a group opens in place until at most this many are in it. The levels
// of a way of grouping (Group by, in the bar) are always the same, so that a capture is found again where it was; Time:
// place, year, month, (week, only when a month has more days than fit), day. A level where all are in one group is passed (its
// label shown beside the crumbs); place is also passed when there are too many places for the map. Calendar boundaries (UTC),
// not equal parts: new captures do not move the others. What is left over (more on one day than fit; Flat) comes in pages.
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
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
    el.innerHTML = `<div class="stripgrip" role="separator" aria-orientation="horizontal" tabindex="0" aria-label="Size of the pictures" title="Drag up or down to make the pictures larger or smaller; double click to reset"></div><div class="row nowrap striphead"><b>${now.captures.length} captures here</b>${withCount(now.captures)}<span class="mute at"></span><span class="row nowrap"><span class="pair player"><button type="button" data-go="-1" title="Before (←)" aria-label="Before">|◀</button><button type="button" data-go="1" title="Next (→)" aria-label="Next">▶|</button></span><button type="button" class="x" data-close aria-label="Close">×</button></span></div><div class="films">${now.captures.slice(0, 600).map((c, i, l) => `${l.length > EXPLODE_MAX && (!i || day(c.time).slice(0, 7) !== day(l[i - 1].time).slice(0, 7)) ? `<span class="filmsep">${esc(`${MONTHS[+day(c.time).slice(5, 7) - 1]} ${day(c.time).slice(0, 4)}`)}</span>` : ""}<button type="button" class="film${dimmed([c]) ? " lacks" : ""}" data-n="${esc(c.name)}" title="${esc(title(c))}${dimmed([c]) ? `: no ${esc(productName(productNow()))}` : ""}"><span class="pic">${picture(c) ? `<img loading="lazy" alt="" src="${picture(c)}">` : thumb(c)}${lackMark([c])}</span><span>${esc(day(c.time))}</span></button>`).join("")}</div>`;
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
function capturesAt(list, lngLat) {
  const holds = (ring, x, y) => { let odd = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const w = v => ((v - ring[0][0] + 540) % 360) - 180, xi = w(ring[i][0]) - w(x), xj = w(ring[j][0]) - w(x), yi = ring[i][1] - y, yj = ring[j][1] - y; if ((yi > 0) !== (yj > 0) && 0 < xj - yj * (xi - xj) / (yi - yj)) odd = !odd; } return odd; };
  return list.filter(c => { const g = state.footprints.get(c.name); return g && (g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]).some(p => holds(p[0], lngLat.lng, lngLat.lat)); }).sort((a, b) => b.ms - a.ms);
}

// ---------------------------------------------------------------- filters: in the address, so a search can be shared
// regions: the country at the end of a place's name, and seas and bays as boxes [west, south, east, north] around a capture's centre
const SEAS = [["Adriatic Sea", [12, 40, 20, 46]], ["Baltic Sea", [9.5, 53.5, 30, 66]], ["Black Sea", [27.5, 40.8, 42, 47.3]], ["Chesapeake Bay", [-77.6, 36.5, -75.4, 39.8]], ["East China and Yellow Seas", [118, 24, 131, 41]], ["Mediterranean Sea", [-6, 30, 36.5, 46], [27.5, 40.8, 42, 47.3]], ["North Sea", [-4, 51, 9, 61]], ["Oslofjord", [10.1, 58.8, 11.3, 60.1]], ["Río de la Plata", [-59.5, -37, -54, -33]]];
const inBox = (c, [w, s, e, n]) => c.lon != null && c.lon >= w && c.lon <= e && c.lat >= s && c.lat <= n;
const country = c => { const name = state.sitePlaces[c.name] || state.places[c.name]; return name && name.includes(", ") ? name.split(", ").pop() : ""; };
const inRegion = (c, name) => { const sea = SEAS.find(x => x[0] === name); return sea ? inBox(c, sea[1]) && !(sea[2] && inBox(c, sea[2])) : country(c) === name; };
const CORRUPT = "20";                        // per cent of corrupted lines at most, unless something else is asked for; 100: all
// how captures were processed: "field=value" joined by "|"; a capture passes when one of its products has the value
const provOf = (c, k) => state.prov.captures[c.name]?.values[k] || [], provParts = t => (t || "").split("|").filter(Boolean).map(x => [x.slice(0, x.indexOf("=")), x.slice(x.indexOf("=") + 1)]);
const FILTERS = ["pv", "prov", "pfrom", "pto", "corrupt", "region", "q", "sat", "dataset", "from", "to", "cloud", "level", "method", "georef", "processed", "matchup", "site", "atsite", "set", "bbox", "mine", "stars", "fav", "hidden"];
// the search box: words it knows set a filter (satellite, level, method, network, matchups, cloud, dates); the others are
// looked for in the name, target, place, satellite and sites. A word found in no capture is taken as the nearest one that is
// (a typo: one letter off, two in long words). parseQuery says what it understood, for the chips under the box.
const monthOf = w => { if (w.length < 3) return 0; const k = "january february march april may june july august september october november december".split(" ").findIndex(m => m.startsWith(w) && w.startsWith(m.slice(0, 3))); return k + 1; };   /* jan, janu ... january */
const hay = c => ((c.name + " " + c.target + " " + place(c) + " " + (c.satellite || "") + " " + c.sites.map(x => x.name.replace(/_/g, " ") + " " + x.network).join(" ")).toLowerCase());
let vocab = null, vocabOf = null; const vocabKey = () => [state.captures, state.places, state.sitePlaces];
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
    const lv = levels.find(x => x.toLowerCase() === w); if (lv) { add(`level: ${lv}`, c => c.levels.has(lv), used); continue; }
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
  if (f.level && !c.levels.has(f.level)) return false;
  if (f.method && !c.methods.has(f.method)) return false;
  if (f.georef === "redo") { if (!(c.georeferencing === "direct" && serverFx(c).ig === 1)) return false; } else if (f.georef && c.georeferencing !== f.georef) return false;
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
const degrees = (v, pos, neg) => `${Math.abs(v).toFixed(3)}° ${v < 0 ? neg : pos}`;
const latlon = c => c.lat == null || c.lon == null ? "" : `${degrees(c.lat, "N", "S")}, ${degrees(c.lon, "E", "W")}`;   // centre of the capture
const uniq = (list, get) => [...new Set(list.flatMap(get))].filter(Boolean).sort();
const options = (values, now, names = {}) => `<option value="">any</option>` + values.map(v => `<option value="${esc(v)}" ${v === now ? "selected" : ""}>${esc(names[v] || v)}</option>`).join("");

const isShow = v => v === "show" || v === "sat";   // the gallery and the satellite view share the stage (and the look of the page)
async function explorer(f, fixed, start = "map") {
  { const at = location.hash; await loadMine(); if (location.hash !== at) return; }
  const find = f.at, showing = f.show; delete f.at; delete f.show; if (f.corrupt == null) f.corrupt = CORRUPT; if (!MODES.some(m => m[0] === start)) start = "map"; const sort = { key: f.sort, dir: f.dir };
  if (fixed) f.dataset = fixed;
  const D = fixed && state.datasets.find(d => d.name === fixed);
  const all = state.captures, years = all.map(c => c.ms).filter(Number.isFinite), lo = Math.min(...years), hi = Math.max(...years);
  page.innerHTML = `<div class="explorer">
    <aside class="filters" aria-label="Filters and view"><div class="modes" role="tablist" aria-label="Left side bar">${tabButton("left-set", "dataset", "Dataset")}${tabButton("left-filters", "filters", "Filters")}${tabButton("left-view", "view", "View")}${tabButton("left-places", "sites", "Places")}<button type="button" class="x" data-hide="filters" title="Collapse" aria-label="Collapse this side bar">«</button></div>
    <div class="sidepane setbox" id="setbox" role="tabpanel" hidden><div id="setbody"></div></div><form class="filterform" id="filterform" aria-label="Filters"><div class="row"><b>${D ? esc(D.title) : "All captures"}</b><span class="row"><button type="button" id="fitall" title="Show all captures that were found on the map">Fit</button><button type="button" id="clear">Clear</button><button type="button" class="foldall"></button></span></div>
      ${D ? `<p class="mute">${esc(D.description)} Processing profile: ${esc(D.profile || "none")}. <a href="#/captures">All captures</a></p>` : ""}
      <details class="regions fsec" data-fold="flt-find" data-active="${f.q || f.dataset || f.sat ? 1 : ""}"><summary>Search</summary>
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
      <label for="hidden">Hidden as bad quality</label><select id="hidden" name="hidden" title="Captures an admin hid for everyone, or you for yourself (⊘ in a capture's details)">${[["", "left out"], ["show", "shown, marked ⊘"], ["only", "only these"]].map(([v, t]) => `<option value="${v}" ${(f.hidden || "") === v ? "selected" : ""}>${t}</option>`).join("")}</select><p class="mute small" id="hidnote"></p>
      </details>
      <details class="regions fsec" data-fold="flt-ratings" data-active="${f.stars || f.fav ? 1 : ""}"><summary>Ratings</summary>
      <label for="stars">Rated by users at least</label><select id="stars" name="stars" title="The average of all users' ratings"><option value="">any, rated or not</option>${[[1, "rated (1 ★ or more)"], [2, "2 ★"], [3, "3 ★"], [4, "4 ★"], [4.5, "4.5 ★"]].map(([v, t]) => `<option value="${v}" ${String(f.stars) === String(v) ? "selected" : ""}>${t}</option>`).join("")}</select>
      <label class="check"><input type="checkbox" name="fav" value="1" ${f.fav ? "checked" : ""}> my favourites only (♥)</label>
      <p class="mute small">Ratings are given on a capture's page or in its details (☆ Rate); the heart keeps it in your Favourites.</p>
      </details>
      <details class="regions fsec" data-fold="flt-products" data-active="${f.level || f.method || f.georef || f.processed ? 1 : ""}"><summary>Products</summary>
      <label for="level">Level</label><select id="level" name="level">${options(uniq(all, c => [...c.levels]), f.level)}</select>
      <label for="method">Atmospheric correction</label><select id="method" name="method">${options(uniq(all, c => [...c.methods]), f.method, METHODS)}</select>
      <label for="georef">Georeferencing</label><select id="georef" name="georef" title="Indirect: matched to a map by the ground processing, accurate. Direct: from the satellite's position and attitude only, can be km off.">${options(["indirect", "direct", "redo"], f.georef, GEOREF_NAMES)}</select><p class="mute small" id="georefnote"></p>
      <label class="check"><input type="checkbox" name="processed" value="1" ${f.processed ? "checked" : ""}> processed only</label>
      </details>
      ${Object.keys(state.renders.fields).length ? `<details class="regions fsec pvsec" data-fold="flt-values" data-active="${f.pv ? 1 : ""}"><summary>Product values</summary>
      <p class="mute small">Captures by their products' values, from each capture's statistics.</p><div id="pvrows">${pvParts(f.pv).map(pvRow).join("")}</div><button type="button" id="pvadd">Add a condition</button><p class="mute small" id="pvnote"></p>
      <div id="pvmap" class="pvmap"></div></details>` : ""}
      <details class="regions fsec" data-fold="flt-matchups" data-active="${f.site || f.matchup ? 1 : ""}"><summary>Matchups</summary>
      <label for="site">Matchup site</label><select id="site" name="site">${options(uniq(all, c => c.networks), f.site)}</select>
      <label class="check"><input type="checkbox" name="matchup" value="1" ${f.matchup ? "checked" : ""}> with a matchup</label>
      </details>
      <details class="regions fsec" data-fold="flt-area" data-active="${f.bbox || f.mine || f.atsite || f.set ? 1 : ""}"><summary>Area</summary>
      <button type="button" id="box">Use the map view as area</button><label for="minepick">Over a pin or region</label><select id="minepick" title="Captures whose footprint covers the pin, or overlaps the region"></select><p class="mute" id="boxnote"></p>
      </details>
      <details class="regions regpick" ${f.region ? "open" : ""}><summary>Region</summary><input type="search" class="findin" aria-label="Find a country or sea" placeholder="Find a country or sea"><div class="regchips qchips"></div>${[["Countries", uniq(all, c => [country(c)])], ["Seas and bays", SEAS.map(x => x[0])]].map(([t, l]) => { const has = l.map(r => [r, all.filter(c => inRegion(c, r)).length]).filter(x => x[1]); return has.length ? `<p class="small mute">${t}</p>${has.map(([r, n]) => `<label class="check"><input type="checkbox" name="region" value="${esc(r)}" ${(f.region || "").split("|").includes(r) ? "checked" : ""}> ${esc(r)} <span class="mute small">${n}</span></label>`).join("")}` : ""; }).join("")}</details>
      ${Object.keys(state.prov.captures).length ? `<details class="regions provs" ${f.prov || f.pfrom || f.pto ? "open" : ""}><summary>Advanced: processing and calibration</summary>${Object.entries(state.prov.fields).filter(([k]) => k !== "processed").map(([k, t]) => { const now = Object.fromEntries(provParts(f.prov))[k] || "", count = new Map(); let none = 0; for (const c of all) { if (!c.processed) continue; const v = provOf(c, k); if (!v.length) none++; for (const x of v) count.set(x, (count.get(x) || 0) + 1); } return count.size ? `<label for="pv-${k}">${esc(t)}</label><select id="pv-${k}" data-prov="${k}"><option value="">any</option>${[...count].sort((a, b) => a[0] < b[0] ? 1 : -1).map(([v, n]) => `<option value="${esc(v)}" ${v === now ? "selected" : ""}>${esc(v)} (${n})</option>`).join("")}${none ? `<option value="!" ${now === "!" ? "selected" : ""}>not stated (${none})</option>` : ""}</select>` : ""; }).join("")}<label>Processed on</label><div class="two"><input type="date" name="pfrom" aria-label="Processed from" value="${esc(f.pfrom)}"><input type="date" name="pto" aria-label="Processed until" value="${esc(f.pto)}"></div></details>` : ""}
      <button type="button" class="primary only-small" id="show">Show captures</button></form>
      <div class="sidepane viewpane" id="viewpane" role="tabpanel" hidden><div class="radiopane gsetpane vgal" id="gsetpane" hidden><label class="check radioopt" title="Music from radio stations near the captures (Radio Browser), with its own section here. Off unless chosen; your browser then connects to Radio Browser and the stations"><input type="checkbox" id="radioon"> Radio while the gallery plays</label><div class="showmenu">${[["show", "Gallery"], ["camera", "Camera"], ["screen", "Screen"]].map(([k, w]) => `<details class="vsec sec" data-fold="gset-${k}" open><summary>${w}</summary><div class="gsethere" data-tab="${k}"></div></details>`).join("")}</div></div><div class="radiopane" id="radiopane" hidden><div class="showmenu"><details class="vsec sec" data-fold="radio-main" open><summary>Radio</summary><div class="radiohere"></div><p class="mute small">Local radio while the gallery or the satellite view plays: stations of Radio Browser near what is shown.</p></details></div></div>
      ${(x => `<div class="showmenu viewshow"><details class="vsec sec vfront" data-fold="view-main" open><summary>On the map</summary><label class="vrow" title="What opens on the map where several captures overlap; the side bar always lists them all"><span>Where captures overlap</span><select id="ring"><option value="explode">explode view</option><option value="gallery">gallery strip</option><option value="list">only the side bar</option><option value="hover">RGB under the mouse</option></select></label><label class="check sub"><input type="checkbox" data-show="openOnly"> then only their outlines (else all)</label><label class="check"><input type="checkbox" id="autofit"> fit the map when filters change</label><label class="vrow" title="The colour of the outlines and dots of the captures"><span>Coloured by</span><select id="colour"><option value="satellite">satellite</option><option value="date">date</option><option value="cloud">cloud</option><option value="matchups">matchups</option></select></label></details><details class="vsec sec" data-fold="view-map" open><summary>Map</summary><label class="vrow"><span>Base map</span>${baseControl()}</label><div class="vrow"><span>Shape</span><button type="button" id="globe"></button></div>${x.map}</details><details class="vsec sec vmore" data-fold="view-terrain" data-shut><summary>Terrain</summary>${x.terrain}</details>
      <details class="vsec sec vpics" data-fold="view-pictures" open><summary>Pictures</summary><p class="mute small">The product they show is picked in the top bar.</p><label class="vrow" hidden><span>What they show</span><select id="product" aria-label="What the pictures show"></select></label><label class="vrow"><span>Without it</span><select id="lacking" aria-label="Captures without a picture of it" title="Captures that have no picture of the chosen product: greyed out, hidden (also from the map and the counts), or with their true colour picture as usual"><option value="dim">Greyed out</option><option value="hide">Hidden</option><option value="show">As usual</option></select></label><p class="mute small" id="lacknote"></p><label class="vrow"><span>Pictures of</span>${rgbSelect(["outline", "one", "all"])}</label><label class="vrow"><span>Opacity</span>${RGB_OPACITY}</label><label class="vrow" title="Pictures (with Pictures: all in view) and outlines thin out and fade toward the sides of the view, and come and go as the map moves"><span>Toward the sides</span><select data-focus aria-label="Toward the sides"><option value="off">all alike</option><option value="pictures">fewer and fainter pictures</option><option value="outlines">fewer and fainter outlines</option><option value="both">fewer and fainter, both</option></select></label><label class="check sub" title="Of the captures kept, none whose footprint overlaps one nearer the middle"><input type="checkbox" data-show="noOverlap"> none on top of each other</label><label class="vrow sub" title="With fewer and fainter toward the sides: how many pictures or outlines at most, nearest the middle first"><span>At once</span><select data-rgbmost aria-label="How many at once">${[5, 10, 20, 40, 80, 150].map(n => `<option value="${n}">${n}</option>`).join("")}</select></label></details>
      <details class="vsec sec vmore" data-fold="view-captures" open><summary>Captures style</summary>${x.captures}</details>
      <details class="vsec sec vmore" data-fold="view-satnow" open><summary>HYPSO now</summary><label class="check"><input type="checkbox" data-satnowon> where the satellites are now</label><label class="vrow" title="3D: once the map is tilted, a stalk up to the satellite at its height and its orbit there; 2D: a dot on the ground below it; Ground track: only the line on the ground"><span>Drawn as</span><select data-satnow="look"><option value="3d">3D when tilted</option><option value="2d">2D dot</option><option value="track">ground track only</option></select></label><label class="vrow" title="How much of its track, back and ahead"><span>Track</span><select data-satnow="span"><option value="0">none</option><option value="25">25 min each way</option><option value="50">50 min each way</option><option value="96">one orbit each way</option></select></label><label class="check sub"><input type="checkbox" data-satnowck="ground"> ground track</label><label class="vrow sub"><span>Which part</span><select data-satnow="side"><option value="both">back and ahead</option><option value="next">ahead only</option><option value="past">back only</option></select></label><label class="check sub"><input type="checkbox" data-satnowck="orbit"> 3D: orbit at its height</label><label class="check sub"><input type="checkbox" data-satnowck="stalk"> 3D: line down to the ground</label><label class="check sub"><input type="checkbox" data-satnowck="dot"> 3D: dot on the ground</label><label class="vrow sub"><span>Satellite as</span><select data-satnow="model"><option value="hypso">HYPSO (the Satellite view's model)</option><option value="point">a point</option><option value="craft">HYPSO, simple (body and panels)</option><option value="box">a box</option><option value="ball">a ball</option></select></label><label class="vrow"><span>Track colour</span><input type="color" data-satnowcol="colour"></label><div class="vrow"><span>Satellite colour</span><span><input type="color" data-satnowcol="craft" aria-label="Satellite colour"> <button type="button" class="small" data-satnowreset title="The usual colours">reset</button></span></div><p class="mute small">From CelesTrak's latest orbit elements; also in Layers. <a href="#/hypso/HYPSO-2">Orbit and TLE</a></p></details>
      <details class="vsec sec vmore" data-fold="view-tools" open><summary>Tools</summary>${x.tools}${x.reset}</details></div><button type="button" class="vmorebtn" id="vmore"></button>`)(showParts(`<!--shade--><div class="vrow marks" role="group" aria-label="Captures when zoomed out" title="How the captures show when zoomed out, in any combination: dots, their number where several lie together, and a heatmap of where there are many (warm colours), which fades out when zoomed in close"><span>Zoomed out</span><span class="markchecks">${MARK_PARTS.map(([k, t]) => `<label class="check"><input type="checkbox" data-zmark="${k}"> ${t}</label>`).join("")}</span></div><label class="check strength sub heatop">heatmap opacity <input type="range" data-heatop min="0.1" max="1" step="0.05" aria-label="Opacity of the heatmap"></label><label class="check sub">dot colour ${colourBox("dotColour", "Colour of the dots")}</label><label class="check sub" title="The heatmap, dots and numbers go while a capture is selected, and come back when it is deselected"><input type="checkbox" data-show="marksAway"> hide them while a capture is selected</label>`))}</div><div class="sidepane placespane" id="placespane" role="tabpanel" hidden><details class="vsec sec" data-fold="places-goto" open><summary>Go to</summary><div class="gotobox">${GOTO_FORM}</div></details><details class="vsec sec" data-fold="places-pins" open><summary>Pins</summary>${PINS}</details><details class="vsec sec" data-fold="places-rois" open><summary>Regions of interest</summary>${ROIS}</details>${state.sites.length ? `<details class="vsec sec" data-fold="places-sites" open><summary>Cal/val sites</summary><div class="sitebox"></div></details>` : ""}</div></aside>
    <div class="center"><div id="dsbanner" class="dsbanner" role="status" hidden></div><div class="topbar"><button type="button" class="sidebtn" id="hide-filters" aria-label="Filters, view and places" title="Show or hide the left side bar: filters, view and places">${tbl(TB.tools, "Filters")}</button><span class="pair views" role="group" aria-label="View">${MODES.map(m => `<button type="button" data-view="${m[0]}" aria-label="${m[1]}" title="${m[1]}">${tbl(TB[m[0]], m[1])}</button>`).join("")}</span><span class="tools tprod" data-for="map show" hidden><label class="tprodl" title="What the pictures show">${TB.product}<select id="tproduct" aria-label="What the pictures show"></select></label></span><span class="tools tlayers layerctl" data-for="map show" hidden></span><button type="button" class="sidebtn timetoggle" id="timetoggle" aria-pressed="true" aria-label="Timeline" title="Show or hide the timeline">${TB.time}<span class="tl">Timeline</span><i class="tdot" hidden></i></button><button type="button" class="sidebtn selmode" id="selmode" hidden aria-pressed="false" title="Select captures on the map: a click (or tap) adds one or takes it out, a drag selects all in a box (Esc ends)"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 9V5a1 1 0 0 1 1-1h4M15 4h4a1 1 0 0 1 1 1v4M20 15v4a1 1 0 0 1-1 1h-4M9 20H5a1 1 0 0 1-1-1v-4" stroke-dasharray="0"/><path d="M10 10l7 3-3 1-1 3z"/></svg><span class="tl">Select</span></button><button type="button" id="isolate" hidden aria-pressed="false" aria-label="Only this one: the open capture alone on the map" title="Only the open capture on the map: no other outlines, dots, pictures or explode view (I)"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3"/></svg><span class="tl"> Only this one</span></button><button type="button" id="deselect" hidden aria-label="Close" title="Close the capture (Esc)">×<span class="tl"> Close</span></button><button type="button" id="onlyticked" hidden aria-pressed="false" title="Only the selected captures: on the map, in the list, the table and the gallery"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12.5l3 3 5-6"/></svg><span class="tl"> Only selected</span></button><button type="button" id="untick" hidden title="Clear the selection: no capture selected"><svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2"><rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9l6 6M15 9l-6 6"/></svg><span class="tl"> Clear selection</span><span class="tn"></span></button>
      <span class="tools" data-for="table" hidden><details class="cols"><summary aria-label="Columns" title="Columns">${tbl(TB.cols, "Columns")}</summary><div>${COLUMNS.map(k => `<label class="check"><input type="checkbox" data-col="${k[0]}" ${k[0] === "name" ? "disabled" : ""}> ${esc(k[1])}</label>`).join("")}<p class="mute small">Drag the heads of the columns to change their order.</p><button type="button" class="small" data-colreset>Reset columns</button></div></details><button type="button" class="csvbtn" id="tcsv" aria-label="CSV" title="Download the table as CSV">${tbl(TB.csv, "CSV")}</button><button type="button" class="addbtn" id="tadd"></button>${datasetMenu([], "To dataset")}<span class="mute" id="tcount"></span></span>
      <span class="tools" data-for="show" hidden><span class="pair player"><button type="button" id="gprev" title="Before (←)" aria-label="Before">|◀</button><button type="button" id="grw" title="Rewind: fly backwards" aria-label="Rewind" aria-pressed="false" hidden>◀◀</button><button type="button" id="gplay"></button><button type="button" id="gff" title="Forward" aria-label="Forward" aria-pressed="true" hidden>▶▶</button><button type="button" id="gnext" title="Next (→)" aria-label="Next">▶|</button></span><button type="button" id="glive" aria-pressed="false" title="Fly with HYPSO-2 now: the Satellite view on its real orbit, in real time" aria-label="Fly with HYPSO-2 now">${TB.sat}<i class="livedot" aria-hidden="true"></i><span class="tl"> HYPSO-2 now</span></button><button type="button" id="greset" title="Back to the capture: its view again, and the camera moves on (C)" aria-label="Reset the view" hidden>⟲<span class="tl"> Reset view</span></button><button type="button" id="present" class="iconbtn" title="Present: full screen, playing, the controls only when the mouse moves (Esc ends)" aria-label="Present: full screen and playing">${TB.present}</button><button type="button" class="gsetbtn" id="gsetbtn" title="Settings of the gallery (in the left side bar, View)" aria-label="Settings of the gallery">⚙<span class="tl"> Settings</span></button><div class="gsecs" hidden><section class="gsec" data-tab="show" role="tabpanel" aria-label="Show"><label class="vrow"><span>Order</span><select id="gorder" aria-label="Order"></select></label><label class="vrow"><span>Picture</span><select id="gview" aria-label="Picture"></select></label><label class="vrow"><span>At once</span><select id="gmany" aria-label="How many at once" title="How many captures at once, near each other"></select></label><label class="vrow"><span>Time per picture</span><select id="gspeed" aria-label="Time per picture"></select></label><label class="vrow" id="gcustomrow" hidden><span>Seconds</span><input type="number" id="gcustom" min="1" max="3600" step="1" aria-label="Seconds per picture" title="Time per picture, in seconds (1 to 3600)"></label></section><section class="gsec" data-tab="camera" role="tabpanel" aria-label="Camera"><label class="vrow"><span>Movement</span><select id="gmove" aria-label="Speed of the movement" title="Speed of the movement between captures"></select></label><label class="vrow"><span>Zoom</span><select id="gzoom" aria-label="How far out" title="How far out the view is: fit the capture, or farther out to see its surroundings"></select></label><label class="vrow"><span>Angle</span><select id="gangle" aria-label="Angle of view" title="Look at each capture straight down, or from the side (off nadir)"></select></label><label class="vrow"><span>Looking</span><select id="glook" aria-label="Direction of view" title="Which way the view faces; the sun's direction is worked out from the capture's time and place; Orbit turns around the capture while it is shown; Satellite view flies over the captures as a satellite does and lights up the ones under you"></select></label><label class="vrow satrow" hidden><span>Track</span><select id="gstrack" aria-label="Track of the satellite" title="Along each capture's own track, one after another; each capture when it was taken; a custom orbit from elements you set, without end, lighting up the captures it passes over; or HYPSO-2's real orbit now, in real time"></select></label><label class="vrow satrow" hidden><span>Height (km)</span><input type="number" id="gsalt" min="200" max="2000" step="10" aria-label="Height of the orbit in km" title="Height of the satellite: HYPSO flies at about 500 to 540 km; it sets the zoom and the ground speed"></label><label class="vrow satorb" hidden><span>Inclination (°)</span><input type="number" id="gsinc" min="0" max="180" step="0.1" aria-label="Inclination (°)" title="Inclination of the orbit: 97.5° is sun-synchronous at this height (HYPSO); 51.6° the ISS"></label><label class="vrow satorb" hidden><span>Crossing</span><select id="gssun" aria-label="When the orbit crosses" title="Over local noon: a sun-synchronous orbit whose day side passes over every place near noon, the clock starting now (HYPSO images by day); or a fixed node, set below"><option value="noon">Over local noon (sun-synchronous)</option><option value="fixed">At a fixed node</option></select></label><label class="vrow satorb" hidden><span>Ascending node (°E)</span><input type="number" id="gsnode" min="-180" max="180" step="1" aria-label="Ascending node (°E)" title="Longitude where the orbit crosses the equator going north, at the start"></label><label class="vrow satorb" hidden><span>Start (° along the orbit)</span><input type="number" id="gsu" min="0" max="360" step="1" aria-label="Start (° along the orbit)" title="Where on the orbit the flight starts. Over local noon: degrees after its farthest north (on the day side, going south); at a fixed node: degrees after the ascending node (90: farthest north)"></label><label class="vrow satrow" hidden><span>Speed</span><select id="gsatv" aria-label="Speed of the satellite" title="How fast the ground goes by: the real ground speed at this height (about 7 km/s at 540 km), or faster"></select></label><label class="vrow satrow" hidden><span>Pictures at once</span><select id="gsatmost" aria-label="Pictures at once" title="How many pictures are shown at a time, the nearest to the centre first"></select></label><label class="vrow satrow" hidden><span>Overlap</span><select id="gsatgap" aria-label="Overlapping pictures" title="Leave out pictures that overlap a nearer one, or show them on top of each other"></select></label><label class="vrow satrow" hidden><span>Swath line</span><select id="gssweep" aria-label="Swath line" title="A line across the capture shown, under the satellite, sweeping over it as it passes (as the imager scans)"><option value="1">Sweeping across the capture</option><option value="0">None</option></select></label><p class="satrow mute small" hidden>Satellite view is an animation for illustration only: the orbit, the pointing, the scanning and the model are simplified and not an accurate simulation of HYPSO-1 or HYPSO-2.</p><label class="vrow satrow" hidden><span>Satellite size</span><select id="gssize" aria-label="Size of the satellite" title="Not to scale (it would be far below a pixel): the size of the symbol; it gets smaller as you zoom out"><option value="s">Small</option><option value="m">Medium</option><option value="l">Large</option></select></label><label class="vrow satrow" hidden><span>Night side</span><select id="gsnight" aria-label="Night side" title="The side of the planet away from the sun, darker, at the satellite's time"><option value="1">Shown</option><option value="0">Not shown</option></select></label><label class="vrow satrow" hidden><span>Sun</span><select id="gssunsky" aria-label="The sun" title="The sun in space behind the globe, where it is at the satellite's time"><option value="1">Shown</option><option value="0">Not shown</option></select></label><label class="vrow"><span>HYPSO now</span><select id="gsnow" aria-label="HYPSO now" title="A box with where HYPSO-2 is now: position, height, speed, sunlight"><option value="0">Not shown</option><option value="1">Live position and orbit</option></select></label><label class="vrow satrow" hidden><span>Picture in a scan</span><select id="gsreveal" aria-label="The picture during a scan" title="Revealed line by line as the swath sweeps over the capture (a faint ghost of the rest), or the whole picture faded in"><option value="1">Revealed by the scan</option><option value="0">Whole, faded in</option></select></label><label class="vrow satrow" hidden><span>Satellite</span><select id="gscraft" aria-label="Satellite model" title="The satellite drawn above the point below it, turned toward the swath it takes; its imager is at the small end facing down"><option value="auto">The one that took the capture</option><option value="h2">HYPSO-2 (fold-out panels)</option><option value="h1">HYPSO-1</option><option value="0">Hidden</option></select></label><label class="vrow satrow" hidden><span>Fade in (ahead)</span><select id="gsfin" aria-label="Fade in of pictures ahead" title="How pictures ahead appear: sharp (late and quick) to very soft (early and slow)"></select></label><label class="vrow satrow" hidden><span>Fade out (behind)</span><select id="gsfout" aria-label="Fade out of pictures behind" title="How pictures behind go: sharp (late and quick) to very soft (early and slow)"></select></label><label class="vrow satorb" hidden><span>Slow down before</span><select id="gsslow" aria-label="Slow down before a capture" title="With speeding up or fading to black: how far before the next capture it is back at the chosen speed"><option value="10">10 km</option><option value="25">25 km</option><option value="50">50 km</option><option value="100">100 km</option><option value="150">150 km</option><option value="400">400 km</option><option value="800">800 km</option><option value="1500">1500 km</option><option value="3000">3000 km</option></select></label><label class="vrow satorb" hidden><span>Speed up after</span><select id="gsafter" aria-label="Speed up after a capture" title="With speeding up or fading to black: how long it stays at the chosen speed after a scan"><option value="0">At once</option><option value="3">3 s</option><option value="8">8 s</option><option value="15">15 s</option><option value="30">30 s</option></select></label><label class="vrow satorb" hidden><span>Without captures</span><select id="gsskip" aria-label="Over ground without captures" title="Over open ocean and other ground without captures: fly on, speed up to the next ones, or fade to black meanwhile"></select></label><label class="vrow satrow" hidden><span>Off nadir</span><select id="gsatdir" aria-label="Which way the camera leans" title="With an angle off nadir (Angle), lean ahead along the track or to the side"></select></label><details class="gmore"><summary>More camera movement</summary><label class="vrow"><span>Angle movement</span><select id="gtilt" aria-label="Angle movement" title="Keep the angle; let it swing gently up and down around it; or make one slow sweep over the stay at each capture"></select></label><label class="vrow"><span>Swing speed</span><select id="gswing" aria-label="Swing speed" title="How fast the angle swings up and down"></select></label><label class="vrow"><span>Orbit speed</span><select id="gorbit" aria-label="Orbit speed" title="How fast the view turns around the capture"></select></label><label class="vrow"><span>Orbit direction</span><select id="godir" aria-label="Orbit direction"></select></label><label class="vrow"><span>Height between</span><select id="ghop" aria-label="Height between captures" title="How far the view rises on the way from one capture to the next"></select></label></details></section><section class="gsec" data-tab="screen" role="tabpanel" aria-label="On screen"><label class="vrow"><span>Caption</span><select id="gcapset" aria-label="Caption" title="The name, time and tags of the capture at the bottom"></select></label><label class="vrow"><span>Labels</span><select id="glabels" aria-label="Labels" title="With several at once: the labels and their lines to the captures fade in on arrival, or are there all along the flight"></select></label><label class="vrow"><span>Outlines</span><select id="glines" aria-label="Outlines" title="The outlines of the captures in the gallery on the map"></select></label><label class="vrow"><span>Earlier ones</span><select id="gkeep" aria-label="Earlier captures" title="Keep the pictures of earlier captures on the map until they are out of view"></select></label><label class="vrow"><span>Fade</span><select id="gfade" aria-label="Fade" title="Let each picture fade in, and the one before fade out"></select></label></section><section class="gsec" data-tab="radio" role="tabpanel" aria-label="Radio"><label class="vrow"><span>Radio</span><select id="gradioset" aria-label="Radio" title="Radio while the gallery plays, from Radio Browser (radio-browser.info): your browser then connects to Radio Browser and to the station"><option value="off">Off</option><option value="local" title="Near each capture; in satellite view, near the ground below the satellite">Local</option><option value="one">One station</option></select></label><label class="vrow" id="gstationrow" hidden><span>Station</span><input type="search" id="gstationq" placeholder="Search by name" aria-label="Search for a station by name"></label><label class="vrow" id="gstationpick" hidden><span></span><select id="gstation" aria-label="Station"></select></label><label class="vrow" id="grrangerow" hidden><span>Range</span><select id="grrange" aria-label="Range of the local radio" title="How far a station may be from the capture (in satellite view, from the ground below the satellite) to be heard"><option value="50">50 km</option><option value="100">100 km</option><option value="200">200 km</option><option value="300">300 km</option><option value="500">500 km</option><option value="1000">1000 km</option><option value="2000">2000 km</option></select></label><label class="vrow" id="gsrchgrow" hidden><span>Change station</span><select id="gsrchg" aria-label="How often the station changes" title="Satellite view: the station is one near the ground under the satellite (within the range); how long one plays before another near is chosen"><option value="20">Every 20 s</option><option value="60">Every minute</option><option value="180">Every 3 minutes</option><option value="0">Only when out of range</option><option value="custom">Custom</option></select></label><label class="vrow" id="gsrchgcrow" hidden><span>Seconds</span><input type="number" id="gsrchgc" min="5" max="3600" step="1" aria-label="Seconds before the station changes" title="How long a station plays before another near is chosen, in seconds (5 to 3600)"></label><label class="vrow" id="gsrsearow" hidden><span>No station in range</span><select id="gsrsea" aria-label="When no station is in range" title="With no station within the range (the open sea, empty land): fade the radio out; keep the last station until a new one is in range; play the nearest farther away (up to 1500 km); or, in satellite view, a station from the next place along the orbit with one in range (up to 6000 km on), until one is in range here"><option value="fade">Fade out</option><option value="keep">Keep the last station until a new one is in range</option><option value="far">The nearest farther away (up to 1500 km)</option><option value="ahead">The next one ahead along the orbit (in the gallery: the nearest farther away)</option></select></label><label class="vrow" id="gvolrow" hidden><span>Volume</span><input type="range" id="gvol" min="0" max="1" step="0.05" aria-label="Volume of the radio"></label><label class="vrow" id="grfaderow" hidden><span>Fade between</span><select id="grfade" aria-label="Fade between stations" title="When the station changes, the old one fades out while the new one fades in"><option value="0">Off</option><option value="2">2 s</option><option value="3">3 s</option><option value="5">5 s</option><option value="8">8 s</option></select></label><label class="vrow" id="gnowrow" hidden><span>Now playing</span><span class="check" title="What plays, in the bottom right corner: in satellite view, in full screen and in Present (the blue bar above the map shows it otherwise)"><input type="checkbox" id="gnowp"> on screen</span></label><label class="vrow" id="gpinrow" hidden><span>Station</span><span class="check"><input type="checkbox" id="gpin"> on the map</span></label><div class="vrow ghistrow" id="ghistrow" hidden><span>Played <button type="button" class="small" id="ghistclear" title="Clear the history of stations in this browser">Clear</button></span><ol id="ghist" class="ghist" aria-label="Radio stations played, newest first"></ol></div></section></div><span class="mute" id="gcount"></span><span class="gradio" id="gradio" role="region" aria-label="Radio" hidden><span class="rnote" aria-hidden="true">♪</span><a class="rname" target="_blank" rel="noopener noreferrer"></a><button type="button" class="rpause"></button><button type="button" class="roff" title="Radio off" aria-label="Radio off">✕<span class="xl"> Radio off</span></button></span></span>
      <span class="grow"></span><button type="button" id="full" class="iconbtn" title="Full screen" aria-label="Full screen">${FS_IN}</button><button type="button" class="sidebtn" id="hide-results" aria-label="Captures" title="Show or hide the captures and details">${tbl(TB.list, "Captures")}</button></div>
    <div class="mapbox"><div class="map"></div><div class="sheet tableview" tabindex="0" aria-label="Captures" hidden><table></table></div><div class="maplegend" hidden></div><div class="slide" hidden><div class="slabels"></div><div class="sgrid" hidden></div><img id="gpic" alt="" hidden><p id="gnone" hidden>No pictures for this search.</p><div class="gcap"><b id="gtitle"></b><span id="gsub"></span><span id="gtags"></span></div><div class="satblack" aria-hidden="true"></div><svg class="satbeam" aria-hidden="true" hidden><polygon points=""/><line/><line/></svg><div class="satwrap" aria-hidden="true" hidden>${CRAFT}</div><div class="gside"><div class="gsat gsatlive" id="gsatlive" hidden></div><div class="gsat" id="gsatinfo" hidden></div><div class="gnow" id="gnow" hidden></div></div><div class="gbar"><i></i></div><div class="fsbar" role="group" aria-label="Gallery"><button type="button" data-fs="gprev" aria-label="Before">|◀</button><button type="button" data-fs="grw" aria-label="Rewind" hidden>◀◀</button><button type="button" data-fs="gplay" aria-label="Play or pause"></button><button type="button" data-fs="gff" aria-label="Forward" hidden>▶▶</button><button type="button" data-fs="gnext" aria-label="Next">▶|</button><button type="button" data-fs="greset" title="Reset the view (C)" aria-label="Reset the view" hidden>⟲</button><span class="fscount"></span><button type="button" data-fs="exit" class="iconbtn" title="Leave full screen (Esc)" aria-label="Leave full screen">${FS_OUT}</button></div></div><div class="grip left" role="separator" aria-orientation="vertical" tabindex="0" aria-label="Width of the filters" title="Drag to resize, double click to reset"></div><div class="grip right" role="separator" aria-orientation="vertical" tabindex="0" aria-label="Width of the captures" title="Drag to resize, double click to reset"></div>
      <div class="time"><span class="pair player"><button type="button" id="tprev" title="Capture before (in time)" aria-label="Capture before">|◀</button><button type="button" id="tback" title="Play backwards, capture by capture" aria-label="Play backwards">◀</button><button type="button" id="play" aria-label="Play" title="Play: from the cursor capture by capture; without a cursor the chosen period moves">▶</button><button type="button" id="tnext" title="Capture after (in time)" aria-label="Capture after">▶|</button><button type="button" id="tstop" title="Stop, and remove the time marker" aria-label="Stop and remove the time marker">■</button></span><select id="tspeed" aria-label="Speed of playing"><option value="0.5">½×</option><option value="1">1×</option><option value="2">2×</option><option value="4">4×</option><option value="10">10×</option></select><div id="timeline"></div><span class="pair tzoom"><button type="button" id="tout" title="Zoom out (also with the wheel over the timeline)" aria-label="Zoom out of the timeline">−</button><button type="button" id="tin" title="Zoom in (also with the wheel over the timeline, or two fingers)" aria-label="Zoom into the timeline">+</button><button type="button" id="tfit" title="Zoom to the chosen period" aria-label="Zoom to the chosen period">⇤⇥</button></span><button type="button" id="alltime" title="All dates, and no zoom">All</button></div></div></div>
    <section class="results peek" aria-label="Results"><button type="button" class="grabber" aria-label="Show more or less of the captures and details" title="More or less (on a phone)"><i></i></button><div class="modes" role="tablist" aria-label="Side bar"><button type="button" class="x" data-hide="results" title="Collapse" aria-label="Collapse this side bar">»</button>${tabButton("mode-many", "many", "Captures")}${tabButton("mode-sel", "sel", "Selected")}${tabButton("mode-one", "one", "Details")}</div>
      <div id="many"><div id="spot" hidden><div class="row nowrap"><b id="spotname"></b><span class="pair tzoom"><button type="button" id="stout" title="Zoom out" aria-label="Zoom out of the timeline">−</button><button type="button" id="stin" title="Zoom in" aria-label="Zoom into the timeline">+</button><button type="button" id="stfit" title="Zoom to the chosen period" aria-label="Zoom to the chosen period">⇤⇥</button></span><button type="button" class="x" id="spotclose" aria-label="Back to all captures" title="Back to all captures (Esc)">×</button></div><div id="spotline"></div></div><div class="scope" id="scope" aria-live="polite"></div><div class="row"><b id="count" hidden></b><span class="row manytools"><span class="pair" role="group" aria-label="Show as"><button type="button" data-as="tiles" title="Tiles" aria-label="Tiles">▦</button><button type="button" data-as="lines" title="List" aria-label="List">☰</button></span>${zoomButton()}<details class="cols moremenu"><summary title="More" aria-label="More">⋯</summary><div><button type="button" id="badges" title="Labels of sites and matchups on the captures">Labels on the tiles</button><button type="button" id="csv" title="What was found, as a CSV file">CSV of these captures</button></div></details><button type="button" id="add"></button>${datasetMenu([], "To dataset")}</span></div><div class="row nowrap tickbar" id="tickbar" hidden><b id="tickn" title="On the map: Select (or Ctrl/⌘ or Shift and a click) adds one, a drag all in a box"></b><button type="button" id="tickview" class="small linkish" title="The selected captures, as a list">See them</button><span class="grow"></span><button type="button" id="tickall" class="small" title="Select all the captures listed here">Select all</button><button type="button" id="ticknone" class="small" title="Clear the selection">Clear</button></div><div class="thumbs" id="list"></div></div>
      <div id="sel" hidden><div class="row selhead"><b id="selcount"></b><span class="row seltools manytools"><button type="button" id="seladd"></button>${datasetMenu([], "To dataset")}<button type="button" id="selonly" aria-pressed="false" title="Only the selected captures on the map, in Captures, the table and the gallery">Only these</button><details class="cols moremenu"><summary title="More" aria-label="More">⋯</summary><div><button type="button" data-selsort="new">Sort: newest first</button><button type="button" data-selsort="old">Sort: oldest first</button><button type="button" data-selsort="rev">Reverse the order</button><button type="button" id="selcsv">CSV of the selected</button><button type="button" id="selclear">Clear the selection</button></div></details></span></div><ol class="sellist" id="sellist" aria-label="The selected captures"></ol><p class="mute small" id="selnone">Nothing selected yet. Tick captures under Captures or in the table, or use Select on the map (Ctrl/⌘ or Shift and a click, a drag for a box). The selection stays while you search and filter.</p></div>
      <div id="one" hidden><div class="row step"><button type="button" id="before" aria-label="Previous capture">‹ Newer</button><span class="mute small" id="place"></span><button type="button" id="after" aria-label="Next capture">Older ›</button></div><div id="detail"></div><p class="mute" id="nothing">No capture open. Click one on the map, under Captures or under Selected.</p></div></section></div>`;
  if (start === "table") $(".map").style.display = "none";          /* opened on the table: the map is not drawn until it is wanted */
  const map = makeMap($(".map")); mapAway(map, start === "table"); await ready(map); layerGate(map); satNow(map); const dense = denseView(map);   /* dense areas: fading, at every stop */
  if (!document.body.contains(map.getContainer())) return;
  let chosen = null, shown = [], found = [], timer = null;
  const span = { from: null, to: null };       // null: open
  const line = timeline($("#timeline"), { onChange: (from, to) => { span.from = from; span.to = to; show(); }, onPoint: r => pointed(r, shown), onPick: r => picked(r, shown), onCursor: t => setCursor(t) });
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
  const overlay = rgbOverlay(map, fixed, rgbStart()); wireRgb(overlay); const pixels = pixelTools(map, overlay, $(".mapbox .maplegend"), fixed, { filterOf: k => pvMapFilter(k), edit: () => openPv() });
  const useProduct = k => { try { localStorage.setItem("hypso.product", JSON.stringify(k)); } catch { /* */ } overlay.reset(); overlay.picture = k === "l1c" ? null : c => pictureUrl(c, k, fixed); overlay.has = k === "l1c" ? null : c => hasPicture(c, k); pixels(k); pvMapBlock(); overlay.draw(); if (lackMode() === "hide") { pick(); draw(); } else { lackOutlines(); if (listed) drawList(); } strip.redraw(); ringed.redraw(); panelPicture?.(k); };
  const lackOutlines = () => { map.lackNames = lackMode() === "dim" && productNow() !== "l1c" ? shown.filter(lacks).map(c => c.name) : []; if (map.getLayer("fp-line")) setOutlines(map, map.outlineOpts || {}); };
  $("#product").onchange = e => { useProduct(e.target.value); if (isShow(view)) slides.use(e.target.value); e.target.blur(); syncProduct(); };
  // the choice of the top bar; a hidden copy stays under View, Pictures for the code that reads it, kept in step both ways
  const syncProduct = () => { const a = $("#product"), b = $("#tproduct"); if (!a || !b) return; if (b.innerHTML !== a.innerHTML) b.innerHTML = a.innerHTML; b.value = a.value; b.closest("label").classList.toggle("set", a.value !== "l1c"); b.closest("label").title = `What the pictures show: ${a.selectedOptions[0]?.textContent || ""}`; };
  new MutationObserver(syncProduct).observe($("#product"), { childList: true, subtree: true, attributes: true }); syncProduct();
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
    el.innerHTML = `<b class="small">On the map: ${esc(fieldTitle(k, fl))}</b>${fl.bits ? "" : `<label class="check"><input type="checkbox" data-pvm="pvmap" ${read("pvmap", true) ? "checked" : ""}> only the pixels within the ranges above</label><label class="check"><input type="checkbox" data-pvm="pvstretch" ${read("pvstretch", false) ? "checked" : ""}> colours stretched to that range</label>`}${pixBoxes(k, pixFilter(k) || {})}`;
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
    const html = L.slice(room, to).map(c => `<button type="button" class="thumb ${chosen === c ? "on" : ""} ${ticked.has(c.name) ? "ticked" : ""} ${dimmed([c]) ? "lacks" : ""}" data-n="${esc(c.name)}" title="${esc(c.name)}${dimmed([c]) ? `: no ${esc(productName(productNow()))}` : ""}"><div class="pic">${thumb(c)}${lackMark([c])}<span class="tick" data-tick role="checkbox" aria-checked="${ticked.has(c.name)}" tabindex="-1" title="Select (Shift: all from the last one; Ctrl or ⌘ and a click on the tile also selects)" aria-label="Select ${esc(c.name)}"></span>${c.lon != null ? `<span class="locate" data-locate role="button" tabindex="-1" title="Find it on the map" aria-label="Find ${esc(c.name)} on the map"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/></svg></span>` : ""}</div><span><span class="t">${esc(place(c))}</span><span class="w">${esc(stamp(c))}</span><small class="mute">${esc(c.name)}</small>${tags(c)} ${basket.items.has(c.name) ? "· in order" : ""}</span></button>`).join("");
    const old = list.children.length; list.insertAdjacentHTML("beforeend", html); room = Math.min(to, L.length);
    for (const b of [...list.children].slice(old)) { const c = state.byName.get(b.dataset.n); b.onclick = e => e.target.closest("[data-locate]") ? locate(c) : e.target.closest("[data-tick]") || e.ctrlKey || e.metaKey ? tick(c, e.shiftKey) : choose(c, !spot); b.onmouseenter = () => hover(c.name, true); b.onmouseleave = () => hover(c.name, false); }
    more.disconnect(); if (room < L.length) { list.insertAdjacentHTML("beforeend", `<p class="end mute">${L.length - room} more</p>`); more.observe(list.lastElementChild); }
  }
  // ticked tiles: what Add to order and To dataset take, instead of all that are listed
  const ticked = new Set(); let lastTick = null, onlyTicked = false;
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
    $("#tickbar").hidden = !ticked.size; $("#tickn").textContent = `${t.length} selected` + (off ? ` (${off} not listed here)` : ""); addAllButton($("#add"), t.length ? t : L, () => update()); drawTicked(); drawSel(); tickTools();
  }
  // above the Captures list: what narrows it, each a chip that takes that away
  function scope(here) {
    const base = fixed ? all.filter(c => c.datasets.some(d => d.dataset === fixed)).length : all.length, el = $("#scope"); if (!el) return;
    const filt = FILTERS.filter(k => f[k] && !(fixed && k === "dataset") && !(k === "corrupt" && f[k] === CORRUPT)).length, lack = spanned.length - (lackMode() === "hide" ? spanned.filter(c => !lacks(c)).length : spanned.length);
    const chips = [];
    if (filt) chips.push(["filters", `${filt} filter${filt === 1 ? "" : "s"}`, "Clear the filters"]);
    if (span.from != null || span.to != null) chips.push(["time", "Dates on the time line", "All the time again"]);
    if (lack > 0) chips.push(["lack", `${lack} without ${productName(productNow())} hidden`, "Show them"]);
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
    map.getSource("ticked").setData({ type: "FeatureCollection", features: feats });
  }
  let spanned = [];                            // in the time span, before captures without the chosen product are hidden
  const pick = () => { spanned = found.filter(c => (span.from == null || c.ms >= span.from) && (span.to == null || c.ms <= span.to)); shown = lackMode() === "hide" ? spanned.filter(c => !lacks(c)) : spanned; if (onlyTicked) shown = shown.filter(c => ticked.has(c.name)); lackNote(); lackOutlines(); };   // onlyTicked: Only ticked in the top bar
  const lackNote = () => { const n = $("#lacknote"); if (!n) return; const off = spanned.length - shown.length; n.innerHTML = off ? `${off} hidden: without ${esc(productName(productNow()))}. <button type="button">Show them</button>` : ""; if (off) $("button", n).onclick = () => { $("#lacking").value = "dim"; $("#lacking").dispatchEvent(new Event("change")); }; };
  function draw() {
    showOn(map, shown); dense.set(isShow(view) || extras().pins === "always" ? [] : shown); overlay.set({ list: shown }); if (spot) spotFill(); badges(); burst.refresh(); drawList(); step(); if (view === "table") table.draw(); if (isShow(view)) slides.refresh();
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
  let view = null;
  function address() {
    const q = new URLSearchParams(FILTERS.filter(k => f[k] && !(fixed && k === "dataset") && !(k === "corrupt" && f[k] === CORRUPT)).map(k => [k, f[k]])); if (fixed && view !== "map") q.set("mode", view); if (view === "table") { q.set("sort", table.key); q.set("dir", table.down ? "down" : "up"); }
    history.replaceState(null, "", `#/${fixed ? "datasets/" + encodeURIComponent(fixed) : { map: "captures", table: "list", show: "gallery", sat: "satellite" }[view]}${String(q) ? "?" + q : ""}`); state.lastExplore = location.hash;
  }
  const show = () => { pick(); draw(); };
  let fitted = null;
  const fillMinePick = () => { const s = $("#minepick"); if (!s) return; s.innerHTML = `<option value="">any</option>` + [["Pins", mine.list.filter(isPin)], ["Regions of interest", mine.list.filter(p => !isPin(p))]].filter(([, l]) => l.length).map(([t, l]) => `<optgroup label="${t}">${l.map(p => `<option value="${esc(String(p.id))}">${esc(p.name)}</option>`).join("")}</optgroup>`).join(""); s.value = f.mine && mineOf(f.mine) ? String(f.mine) : ""; s.disabled = !mine.list.length; if (!mine.list.length) s.title = "None yet: make pins and regions under Places"; };
  const dsDismissed = () => { try { return JSON.parse(sessionStorage.getItem("hypso.dsDismissed")) || []; } catch { return []; } };
  let setShown = null, openSetTab = () => {};
  function setBox() {                           // a dataset of users shown: its sections in the tab Dataset, left of Filters (drawn again when it changes)
    const b = $("#setbody"), x = f.set && setOf(f.set), k = x ? JSON.stringify([x.id, x.name, x.description, x.everyone, x.people, x.captures.length, x.changed]) : "";
    if (!b || k === setShown) return; setShown = k; b.innerHTML = x ? setSections(x) : ""; $("#left-set").hidden = !x;
    if (x) { wireSetSections(b, x, () => update()); document.title = `${x.name} - ${SITE}`; } else if ($("#left-set").getAttribute("aria-selected") === "true") $("#left-filters").click();
  }
  function dsBanner() {                         // a dataset shown, not all captures: said plainly over the map, with the way back
    const b = $("#dsbanner"); if (!b) return; const name = f.dataset, d = name && state.datasets.find(x => x.name === name), gone = dsDismissed();
    const s = !name && f.set && setOf(f.set);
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
    map.getContainer().classList.toggle("haschosen", !!c); detail(c); burst.mark(c?.name); if (view === "table") { table.mark(); if (!c) hideSide("results", true); }
    if (c) { explodeHid = false; hideSide("results", false); mode("one"); $("#one").scrollTop = 0; if (innerWidth <= 900 && $(".results").classList.contains("peek")) sheetTo("half"); if (fly) { const b = bounds([c]); if (!b.isEmpty()) map.fitBounds(b, { padding: 70, maxZoom: 8 }); } } else mode("many");
    document.querySelectorAll(".thumb").forEach(b => b.classList.toggle("on", c && b.dataset.n === c.name)); document.querySelectorAll(".selrow").forEach(b => b.classList.toggle("on", !!c && b.dataset.n === c.name));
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
    const r = $(".results"); if (!r || map.isAway?.()) return; const bottom = innerWidth <= 900 && !isShow(view) ? Math.max(0, sheetHeight(r) - PEEK) : 0, now = map.getPadding();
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
  for (const side of ["filters", "results"]) { hideSide(side, hidden[side]); $("#hide-" + side).onclick = () => { if (side === "results") explodeHid = false; side === "filters" && innerWidth <= 900 ? setDrawer(!document.body.classList.contains("drawer")) : side === "results" && innerWidth <= 900 ? sheetTo("half") : hideSide(side, !hidden[side]); }; $(`[data-hide=${side}]`).onclick = () => { if (side === "results") explodeHid = false; if (innerWidth <= 900) return side === "filters" ? setDrawer(false) : sheetTo("peek"); hideSide(side, true); }; }   // a side bar opened or closed by hand stays so when the explode view closes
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
    if ((e.key === "t" || e.key === "T") && !e.ctrlKey && !e.metaKey && !e.altKey && view === "map" && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) && !document.querySelector("dialog[open]")) { const v = $('#viewpane [data-show="tip"]'); if (v) { v.checked = !v.checked; v.dispatchEvent(new Event("change", { bubbles: true })); map.layersButton?.(); } } });   // T: the name and picture when pointing, on or off   // H: the captures hidden or shown (the eye in the top bar)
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
  wireShow($("#viewpane"), outlines, null, dots); viewNow(); { const vp = $("#viewpane"), on = $("[data-satnowon]", vp), fill = () => { const v = satNowSet(); vp.querySelectorAll("[data-satnow]").forEach(x => { x.value = String(v[x.dataset.satnow]); }); vp.querySelectorAll("[data-satnowck]").forEach(x => { x.checked = !!v[x.dataset.satnowck]; }); vp.querySelectorAll("[data-satnowcol]").forEach(x => { x.value = v[x.dataset.satnowcol]; }); vp.querySelectorAll("[data-satnowck], [data-satnow=model], [data-satnow=side]").forEach(x => { x.disabled = v.look !== "3d" && !!((x.dataset.satnowck && x.dataset.satnowck !== "ground") || x.dataset.satnow === "model") || (x.dataset.satnow === "side" && !v.span); }); on.checked = !layersOff().has("satnow"); };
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
  wireGlobe($("#globe"), () => map);
  for (const d of document.querySelectorAll(".gsettings, .moremenu")) document.addEventListener("click", function out(e) { if (!document.body.contains(d)) return document.removeEventListener("click", out); if (d.open && !d.contains(e.target)) d.open = false; });
  $(".moremenu #csv").addEventListener("click", () => { $(".moremenu").open = false; });
  // the left side bar: Filters, or View (the view options, which were over the map); kept in this browser
  const PANES = { set: "#setbox", filters: "#filterform", view: "#viewpane", places: "#placespane" };   /* set: the dataset of users shown (its tab only then) */   // the gallery's and the radio's settings: sections of View
  // Fold all, in each tab's head row (Filters: beside Fit and Clear; the others get a head of their own): all of its sections shut
  // when any is open, else all open. Alt- or Shift-click on a section's heading does the same, as that section goes.
  const FOLD_ICONS = { shut: '<path d="M7 4l5 5 5-5M7 20l5-5 5 5"/>', open: '<path d="M7 9l5-5 5 5M7 15l5 5 5-5"/>' }, TAB_NAMES = { set: "Dataset", view: "View", places: "Places" };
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
  const leftTab = (k, keep = true) => { if (k === "set" && !(f.set && setOf(f.set))) k = "filters"; for (const t in PANES) { $("#left-" + t).setAttribute("aria-selected", t === k); $(PANES[t]).hidden = t !== k; } if (keep) try { localStorage.setItem("hypso.leftTab", JSON.stringify(k)); } catch { /* */ } };
  // View: the usual sections, and More for the rarely changed ones (terrain, the look of the captures, HYPSO now, tools)
  const vmore = on => { for (const d of document.querySelectorAll("#viewpane .vmore")) d.hidden = !on; const b = $("#vmore"); b.textContent = on ? "Fewer settings" : "More settings: terrain, HYPSO now, tools"; b.setAttribute("aria-expanded", String(on)); foldIcon($("#viewpane")); };
  $("#vmore").onclick = () => { const on = !read("viewMore", false); try { localStorage.setItem("hypso.viewMore", JSON.stringify(on)); } catch { /* */ } vmore(on); }; vmore(read("viewMore", false));
  for (const t in PANES) $("#left-" + t).onclick = () => leftTab(t); leftTab(read("leftTab", "filters") in PANES ? read("leftTab", "filters") : "filters", false);
  $("#left-set").hidden = !(f.set && setOf(f.set)); openSetTab = () => { if (narrow()) setDrawer(true); else if ($(".explorer")?.classList.contains("no-filters")) $("#hide-filters")?.click(); leftTab("set", false); $("aside.filters").scrollTop = 0; };   /* the yellow bar's Dataset settings */

  // the sections of the side panes fold, and stay as they were left
  for (const d of document.querySelectorAll(".sidepane [data-fold]")) d.open = read("fold." + d.dataset.fold, !d.hasAttribute("data-shut")); wireFolds($("#viewpane")); wireFolds($("#placespane")); $("#filterform").querySelectorAll("details.fsec").forEach(d => { d.open = !!d.dataset.active || read("fold." + d.dataset.fold, true); }); wireFolds($("#filterform"));
  wireBase(map);
  $("#colour").onchange = e => { try { localStorage.setItem("hypso.extras", JSON.stringify({ ...extras(), outlineColour: null, shadeColour: null })); } catch { /* */ } fillColours($("#viewpane .viewshow")); setColour(map, e.target.value); };   // instead of a colour of one's own
  $("#box").onclick = () => { const b = map.getBounds(); f.bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(3)).join(","); update(); };
  // Playing. With a cursor in the timeline (a click sets it): capture by capture in time, each brought to the front on the map.
  // Without: the chosen period moves through time.
  let playDir = 0, atCapture = null;
  const speed = $("#tspeed"); speed.value = ["0.5", "1", "2", "4", "10"].includes(read("playSpeed", "1")) ? read("playSpeed", "1") : "1";
  const stop = () => { clearInterval(timer); timer = null; playDir = 0; if ($("#play")) { $("#play").textContent = "▶"; $("#tback").textContent = "◀"; } };
  const inTime = () => tiles().filter(c => Number.isFinite(c.ms)).sort((a, b) => a.ms - b.ms);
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
    timer = setInterval(() => { if (!document.body.contains(line.el)) return clearInterval(timer); if (!document.hidden && !stepTime(d)) stop(); }, 1400 / +speed.value);
  }
  speed.onchange = () => { try { localStorage.setItem("hypso.playSpeed", JSON.stringify(speed.value)); } catch { /* */ } const d = playDir; if (d) { stop(); playTime(d); } };
  function setCursor(t) { stop(); atCapture = null; line.cursor(t); if (t == null) { overlay.set({ peeks: [], peek: null }); burst.enlarge(new Set()); document.querySelectorAll(".thumb.hi, tr.hi").forEach(b => b.classList.remove("hi")); } }
  $("#tprev").onclick = () => { stop(); stepTime(-1); }; $("#tnext").onclick = () => { stop(); stepTime(1); }; $("#tback").onclick = () => playTime(-1); $("#tstop").onclick = () => setCursor(null);
  $("#play").onclick = e => {
    if (line.cursor() != null || playDir) return playTime(1);
    if (timer) return stop(); const part = span.from != null || span.to != null; if (!part) return playTime(1);
    e.target.textContent = "❚❚"; line.startPlay();
    timer = setInterval(() => { if (!document.body.contains(line.el)) return clearInterval(timer); if (!line.step()) stop(); }, 120 / Math.min(4, +speed.value));
  };
  $("#alltime").onclick = () => { setCursor(null); line.reset(); }; $("#tin").onclick = () => line.zoom(0.5); $("#tout").onclick = () => line.zoom(2); $("#tfit").onclick = () => line.fit(); $("#stfit").onclick = () => spotLine.fit(); $("#stin").onclick = () => spotLine.zoom(0.5); $("#stout").onclick = () => spotLine.zoom(2);
  const showTime = (on, keep = view === "map" || view == null) => {
    $(".time").hidden = !on; box.classList.toggle("time-on", on); const tb = $("#timetoggle"); tb.classList.toggle("on", on); tb.setAttribute("aria-pressed", String(on)); if (!on) stop(); if (keep) { try { localStorage.setItem("hypso.timeline", JSON.stringify(on)); } catch { /* */ } }
    const iso = t => new Date(t).toISOString().slice(0, 10); const period = span.from != null || span.to != null; $(".tdot", tb).hidden = on || !period; tb.title = (on ? "Hide the timeline" : "Show the timeline") + (period ? ` (period chosen: ${span.from != null ? iso(span.from) : "…"} to ${span.to != null ? iso(span.to) : "…"})` : "");   // a chosen period still holds while hidden: a dot says so
  };
  fitTopbar($(".topbar"));
  $("#timetoggle").onclick = () => showTime($(".time").hidden); showTime(read("timeline", true) !== false);
  const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false });
  for (const layer of ["fp-fill", "point", "pins"]) {
    map.on("mousemove", layer, e => { const c = state.byName.get(e.features[0].properties.name); if (alone && chosen && c !== chosen) { map.getCanvas().style.cursor = ""; return popup.remove(); } map.getCanvas().style.cursor = "pointer"; if (!extras().tip) return popup.remove(); const k = productNow(), pic = k === "l1c" ? (c.hasImages ? { k, src: url(c, "images/thumb.webp") } : null) : pictureOf(c, k, fixed);   /* the product chosen above the map, else its RGB, said */
      popup.setLngLat(e.lngLat).setHTML(`<b>${heading(c)}</b><br>${esc(c.name)}${pic ? `<br><span class="tippic${pic.missing ? " lacks" : ""}"><img alt="" width="120" src="${pic.k === "l1c" ? url(c, "images/thumb.webp") : pic.src}">${pic.missing ? `<span class="lackmark">No ${esc(productName(pic.missing))}</span>` : ""}</span>` : ""}`).addTo(map); });
    map.on("mouseleave", layer, () => { map.getCanvas().style.cursor = ""; popup.remove(); });
  }
  // calibration and validation sites: which are shown, and a list to jump to one
  if (state.sites.length) {
    const all = [...new Set(state.sites.map(x => x.network))].sort(), off = new Set(read("sitesOff", [])), count = new Map(); for (const c of state.captures) for (const x of c.sites) count.set(x.name, (count.get(x.name) || 0) + 1);
    const apply = () => { const on = all.filter(n => !off.has(n)); map.setLayoutProperty("sites", "visibility", on.length ? "visible" : "none"); map.setFilter("sites", ["in", ["get", "network"], ["literal", on]]); try { localStorage.setItem("hypso.sitesOff", JSON.stringify([...off])); } catch { /* */ } };
    const sb = $(".sitebox"); sb.innerHTML = `<p class="row small"><b>Show on the map</b></p>${all.map(n => `<label class="check"><input type="checkbox" data-net="${esc(n)}" ${off.has(n) ? "" : "checked"}> <span class="badge ${netClass(n)}">${esc(n)}</span></label>`).join("")}
      <p class="small"><b>Jump to</b></p><input type="search" placeholder="Site or place" aria-label="Find a site"><ul></ul>`;
    const ul = $("ul", sb), find = $("input[type=search]", sb), fill = () => { const q = find.value.toLowerCase(), list = state.sites.filter(x => !off.has(x.network) && (x.name.replace(/_/g, " ") + " " + (x.place || "") + " " + x.network).toLowerCase().includes(q)).sort((a, b) => a.name < b.name ? -1 : 1); ul.innerHTML = list.map(x => { const n = count.get(x.name) || 0; return `<li><button type="button" data-jump="${state.sites.indexOf(x)}"><b>${esc(x.name.replace(/_/g, " "))}</b><small class="mute">${esc(x.place || x.network)}</small></button>${n ? `<button type="button" class="small" data-only="${esc(x.name)}" title="Only captures of this site">${n}</button>` : ""}</li>`; }).join("") || "<li class='mute'>none</li>"; };
    sb.oninput = e => { const n = e.target.dataset.net; if (n) { e.target.checked ? off.delete(n) : off.add(n); apply(); } fill(); };
    sb.onclick = e => { const b = e.target.closest("button"); if (!b) return; const menu = $("details.sites"); if (b.dataset.jump != null) { const x = state.sites[b.dataset.jump]; map.flyTo({ center: [x.lon, x.lat], zoom: Math.max(6.5, map.getZoom()) }); tipAt(x); if (menu) menu.open = innerWidth > 900 && menu.open; } else if (b.dataset.only) { const x = state.sites.find(v => v.name === b.dataset.only); f.atsite = x.name; update(); map.flyTo({ center: [x.lon, x.lat], zoom: Math.max(6, map.getZoom()) }); mode("many"); } };
    const tip = new maplibregl.Popup({ closeButton: true, offset: 8 });
    const tipAt = x => tip.setLngLat([x.lon, x.lat]).setHTML(`<b>${esc(x.network)}</b><br>${esc(x.name.replace(/_/g, " "))}<br>${esc(x.place || "")}`).addTo(map);
    fill(); apply();
    document.addEventListener("click", function out(e) { const m = $("details.sites"); if (!m) return document.removeEventListener("click", out); if (m.open && !m.contains(e.target) && !m.closest(".sidepane")) m.open = false; });
  }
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
  const selectMode = on => { selMode = on; map.getContainer().classList.toggle("selecting", on); on ? map.dragPan.disable() : map.dragPan.enable(); const b = $("#selmode"); if (b) { b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); } };
  $("#selmode").onclick = () => selectMode(!selMode);
  window.addEventListener("keydown", function selEsc(e) { if (!document.body.contains(box)) return window.removeEventListener("keydown", selEsc); if (e.key === "Escape" && selMode) selectMode(false); });
  map.getCanvasContainer().addEventListener("pointerdown", e => {
    if (!(e.shiftKey || selMode) || !e.isPrimary || e.button !== 0 || view !== "map" || map.placing) return; e.preventDefault(); e.stopPropagation(); map.dragPan.disable();
    const mb = map.getContainer(), r0 = mb.getBoundingClientRect(),   /* the map itself: its canvas container has no height */ x0 = e.clientX - r0.left, y0 = e.clientY - r0.top, el = document.createElement("div"); el.className = "tickbox"; mb.append(el);
    const at = ev => [Math.max(0, Math.min(r0.width, ev.clientX - r0.left)), Math.max(0, Math.min(r0.height, ev.clientY - r0.top))];
    const move = ev => { const [x, y] = at(ev); Object.assign(el.style, { left: `${Math.min(x, x0)}px`, top: `${Math.min(y, y0)}px`, width: `${Math.abs(x - x0)}px`, height: `${Math.abs(y - y0)}px` }); };
    const up = ev => {
      if (ev.pointerId !== e.pointerId) return; window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); el.remove(); if (!selMode) map.dragPan.enable(); const [x, y] = at(ev);
      if (Math.abs(x - x0) < 4 && Math.abs(y - y0) < 4) return;   // no drag: a Shift click (ticks one)
      boxedAt = performance.now(); const [a, b, c, d] = [Math.min(x, x0), Math.max(x, x0), Math.min(y, y0), Math.max(y, y0)], ctr = map.getCenter(), far = 90 * D2R_;
      const inBox = shown.filter(k => { if (k.lon == null) return false; const p = map.project([k.lon, k.lat]); return p.x >= a && p.x <= b && p.y >= c && p.y <= d && (!map.getProjection?.()?.type?.includes?.("globe") || angDist(ctr.lat, ctr.lng, k.lat, k.lon) < far); });   // on the globe: only the near side
      const on = !inBox.every(k => ticked.has(k.name)); for (const k of inBox) on ? ticked.add(k.name) : ticked.delete(k.name); ticks();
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
  $("#gsetbtn").onclick = () => { if (box.classList.contains("no-filters")) $("#hide-filters")?.click(); leftTab("view"); $("aside.filters").scrollTop = 0; };   // the gallery's settings: the first sections of View
  function setView(v) {
    if (v === view) return; const before = view; burst.close(); if (spot) closeSpot(false); clearTimeout(peekTimer); overlay.set({ peek: null, peeks: [] }); if (isShow(before)) slides.leave(); stop();
    view = v; box.dataset.view = isShow(v) ? "show" : v; box.toggleAttribute("data-sat", v === "sat"); Object.assign(EXTRAS, isShow(v) ? { key: "extrasShow", hidden: "outlinesHiddenShow" } : { key: "extras", hidden: "outlinesHidden" });
    wireShow($("#viewpane"), outlines, null, dots); viewNow(); ready(map).then(() => { if (!state.maps.includes(map)) return; showExtras(map); showColours(map); showSpace(map); showNight(map); showMe(map, extras().me); dots(); outlines(); });
    document.querySelectorAll("[data-view].on, .views button").forEach(b => { if (b.parentElement.classList.contains("views")) { b.classList.toggle("on", b.dataset.view === v); b.setAttribute("aria-pressed", String(b.dataset.view === v)); } });
    document.querySelectorAll(".tools").forEach(t => { t.hidden = !t.dataset.for.split(" ").includes(isShow(v) ? "show" : v); });
    { const sb = $("#selmode"); if (sb) { if (v !== "map" && sb.getAttribute("aria-pressed") === "true") sb.click(); sb.hidden = v !== "map"; } }   // Select: the map view only
    $("#gsetpane").hidden = !isShow(v); $("#radiopane").hidden = !read("radioOn", false); foldIcon($("#viewpane")); $(".tableview").hidden = v !== "table"; $(".slide").hidden = !isShow(v); map.away(v === "table"); if (v !== "table") sheetPad();
    const kept = { filters: false, results: false, ...read("sides", {}) };   // the gallery gets the whole width, the table the right side bar too
    hideSide("filters", isShow(v) ? (isShow(before) ? hidden.filters : true) : kept.filters);   // between the gallery and the satellite view the left side bar stays as it is (its settings) hideSide("results", isShow(v) || (v === "table" && !chosen) || (v === "map" && kept.results));
    map.setLayoutProperty("fp-fill", "visibility", isShow(v) ? "none" : "visible"); dots();
    showTime(v === "map" && read("timeline", true) !== false, false);
    outlines(); if (before) { address(); draw(); } if (isShow(v) && before) slides.enter(chosen, v === "sat");
    if (!isShow(v) && chosen) { overlay.set({ chosen }); if (isShow(before)) { detail(chosen); const b = bounds([chosen]); if (v === "map" && !b.isEmpty()) map.fitBounds(b, { padding: 70, maxZoom: 8, animate: false }); } if (v === "table") table.mark(true); }
  }
  document.querySelectorAll(".views [data-view]").forEach(b => b.onclick = () => setView(b.dataset.view));
  useProduct(productNow()); setView(start); update(true);
  const toPlace = id => { const p = mineOf(id); if (p) ready(map).then(() => p.geometry.type === "Point" ? map.flyTo({ center: p.geometry.coordinates, zoom: Math.max(5, map.getZoom()) }) : map.fitBounds(placeBounds(p), { padding: 60, maxZoom: 9 })); };
  state.usePlace = id => { f.mine = String(id); update(); toPlace(id); };
  $("#minepick").onchange = e => { const v = e.target.value; if (v) state.usePlace(v); else { delete f.mine; update(); } }; mine.after = () => { if (f.mine && !mineOf(f.mine)) { delete f.mine; update(); } else fillMinePick(); }; if (f.mine) toPlace(f.mine);
  if (showing && mineOf(showing)) { $("#left-places").click(); if ($(".explorer")?.classList.contains("no-filters")) $("#hide-filters")?.click(); const go = () => { const l = [...document.querySelectorAll("#placespane .minelist")].find(b => b.open && b.redraw); if (!l) return setTimeout(go, 100); document.querySelectorAll("#placespane .minelist").forEach(b => b.open(showing)); toPlace(showing); }; go(); }
  if (find && state.byName.has(find)) { const c = state.byName.get(find); if (!shown.includes(c)) { $("#corrupt").value = "100"; update(); } if (shown.includes(c)) choose(c, true); } if (isShow(view)) slides.enter(null, view === "sat");
}


// ---------------------------------------------------------------- one capture
const productStem = c => (c.files.find(p => p.level === "L1C")?.file || "").split("/").pop().replace(/\.L1C.*$/, "");
function facts(c) {
  const pct = v => v == null ? "unknown" : (100 * v).toFixed(0) + "%";
  return `<table><tr><th>Granule name</th><td>${esc(c.name)}</td></tr>${productStem(c) ? `<tr><th>Product name</th><td>${esc(productStem(c))}</td></tr>` : ""}<tr><th>UTC time</th><td>${esc(stamp(c))}</td></tr>${localTime(c) ? `<tr><th>Local time</th><td>${esc(localTime(c))}</td></tr>` : ""}<tr><th>Satellite</th><td>${esc(c.satellite || "unknown")}</td></tr><tr><th>Target</th><td>${esc(c.target)}</td></tr>
    ${c.processed ? `<tr><th>Centre</th><td>${c.lat}, ${c.lon}</td></tr><tr><th>Georeferencing</th><td>${esc(c.georeferencing)}${c.georeferencing === "direct" ? " (can be km off)" : ""}</td></tr>
    <tr><th>Sun, sensor zenith</th><td>${c.solar_zenith?.toFixed(0)}°, ${c.sensor_zenith?.toFixed(0)}°</td></tr><tr><th>Cloud, land, saturated</th><td>${pct(c.cloud)}, ${pct(c.land)}, ${pct(c.saturated)}</td></tr>${c.corrupted ? `<tr><th>Corrupted lines</th><td>${pct(c.corrupted)} of the capture (masked)</td></tr>` : ""}` : `<tr><th>Processing</th><td>not processed</td></tr>`}
    ${c.sites.length ? `<tr><th>Matchup sites</th><td>${c.sites.map(s => `${esc(s.network)}: ${esc(s.name.replace(/_/g, " "))} (${s.lat.toFixed(3)}, ${s.lon.toFixed(3)})`).join("<br>")}</td></tr>` : ""}${[["calibration", "Calibration"], ["package", "hypso-package"], ["processed", "Processed on"]].map(([k, t]) => provOf(c, k).length ? `<tr><th>${t}</th><td>${esc(provOf(c, k).join(", "))}</td></tr>` : "").join("")}${(sets => sets.length ? `<tr><th>Datasets</th><td>${sets.map(d => `<a href="#/datasets/${encodeURIComponent(d.dataset)}">${esc(d.dataset)}</a>${d.matchups ? ` <span class="tag">${d.matchups} matchup${d.matchups > 1 ? "s" : ""}</span>` : ""}`).join(", ")}</td></tr>` : "")(c.datasets.filter(d => state.datasets.some(x => x.name === d.dataset)))}</table>`;   /* none: only in the library */
}
function fileTable(c, dataset) {
  return `<table><thead><tr><th>File</th><th>Release</th><th></th></tr></thead>${filesOf(c, dataset).sort((a, b) => a.file < b.file ? -1 : 1).map(p => `<tr><td><a href="${url(c, p.file, dataset)}" download>${esc(kind(p) || p.file)}</a></td><td>${esc(p.release_label || "")}</td><td class="n">${size(p.size)}</td></tr>`).join("")}</table>`;
}
// datasets of users
const setOf = id => state.sets.find(x => String(x.id) === String(id));
async function loadSets() { const list = await api("sets").catch(() => []); state.sets = list.map(x => ({ ...x, names: new Set(x.captures) })); favsFromSets(); showRates(); }
const mayMakeSets = () => state.user && state.may === "order";
function datasetMenu(names, label = "Add to dataset") { // a menu that adds captures to a dataset one may edit, or makes a new one
  if (!mayMakeSets() || !names) return "";
  return `<details class="setmenu"><summary>${label}</summary><div></div></details>`;
}
function wireSetMenu(el, names) {
  const d = $(".setmenu:not(.ratemenu):not(.hidemenu):not(.elsewhere)", el); if (!d) return; const box = $("div", d), list = () => typeof names === "function" ? names() : names;
  const fill = () => {
    const mine = state.sets.filter(x => x.edit), ns = list();
    box.innerHTML = `<p class="small mute">${ns.length} capture${ns.length === 1 ? "" : "s"}</p>${mine.map(x => { const inIt = ns.filter(n => x.names.has(n)).length, all = ns.length && inIt === ns.length; return `<label class="check"><input type="checkbox" data-set="${x.id}" ${all ? "checked" : ""}> ${esc(x.name)}${x.mine ? "" : ` <small class="mute">${esc(x.owner)}</small>`}${inIt && !all ? ` <small class="mute">${inIt} of ${ns.length} in it</small>` : ""}</label>`; }).join("") || `<p class="small mute">No dataset you may edit yet.</p>`}<form class="row nowrap"><input name="name" placeholder="New dataset" maxlength="80" required aria-label="Name of a new dataset"><button style="flex:none">Make</button></form><p class="problem" role="alert"></p>`;
    box.querySelectorAll("[data-set]").forEach(i => i.onchange = async () => { try { await api("sets/items", { id: +i.dataset.set, [i.checked ? "add" : "remove"]: list() }); await loadSets(); fill(); } catch (e) { $(".problem", box).textContent = e.message; } });
    $("form", box).onsubmit = async e => { e.preventDefault(); try { await api("sets/add", { name: e.target.name.value, captures: list() }); await loadSets(); fill(); } catch (err) { $(".problem", box).textContent = err.message; } };
  };
  d.ontoggle = () => { if (d.open) fill(); };
  const out = e => { if (!document.body.contains(d)) return document.removeEventListener("click", out); if (d.open && e.target.isConnected && !d.contains(e.target)) d.open = false; }; document.addEventListener("click", out);
}
async function setPage(id) {
  const x = setOf(id); if (!x) { page.innerHTML = `<div class="home"><h1>Not found</h1><p>This dataset does not exist or is not shared with you.${state.user ? "" : ' <a href="#/account">Sign in</a>'} <a href="#/datasets">Datasets</a></p></div>`; return; }
  location.replace(`#/captures?set=${x.id}`);     /* a dataset of users is shown in Explore: its captures, and the dataset itself at the top of Filters */
}
/* the sections of a dataset of users in Explore's Filters, while it is shown: about it, managing it (its owner), citing it */
function setSections(x) {
  const known = x.captures.map(n => state.byName.get(n)).filter(Boolean);
  return `<details class="regions fsec setsec" data-fold="flt-set" open><summary>${esc(x.name)}</summary><p class="mute small">${x.mine ? "Yours" : `By ${esc(x.owner)}`}, ${x.everyone ? "for everyone" : x.mine ? (x.people.length ? `shared with ${x.people.length}` : "private") : `shared with you${x.edit ? ", you may edit" : ""}`}; ${x.captures.length} capture${x.captures.length === 1 ? "" : "s"}, changed ${esc(ago(x.changed))}. One of the <a href="#/datasets">datasets</a>.</p>${x.description ? `<p class="pre small">${esc(x.description)}</p>` : ""}<div class="qbtns">${known.some(basketable) ? `<button type="button" data-setbasket>Add all to basket</button>` : ""}${mayMakeSets() ? `<button type="button" data-setcopy>Copy as mine</button>` : ""}${!x.mine && x.everyone && x.name !== "Favourites" && state.user?.role === "admin" ? `<button type="button" data-setdel>Delete</button>` : ""}</div>${x.captures.length > known.length ? `<p class="mute small">${x.captures.length - known.length} of its captures are not in the catalog.</p>` : ""}<p class="problem" role="alert" data-setproblem></p></details>
    ${x.mine ? `<details class="regions fsec setsec" data-fold="flt-setmanage"><summary>Manage</summary><form data-setedit><label for="sname">Name</label><input id="sname" name="name" maxlength="80" required value="${esc(x.name)}" ${x.favourites ? `readonly title="Favourites keeps its name"` : ""}><label for="sdesc">Description</label><textarea id="sdesc" name="description" rows="3" maxlength="2000">${esc(x.description)}</textarea>${state.user.publishes || x.everyone ? `<label class="check"><input type="checkbox" name="everyone" value="1" ${x.everyone ? "checked" : ""}> Visible to everyone</label>` : "<p class='mute small'>Making datasets visible to everyone needs a privilege that an admin can give.</p>"}<p class="problem" role="status"></p><button class="primary">Save</button></form>
      <label>Shared with</label>${x.people.length ? `<ul class="people">${x.people.map(p => `<li><b>${esc(p.name)}</b><select data-person="${esc(p.name)}" aria-label="Rights of ${esc(p.name)}"><option value="look" ${p.edit ? "" : "selected"}>can look</option><option value="edit" ${p.edit ? "selected" : ""}>can add and remove captures</option></select><button type="button" data-off="${esc(p.name)}">Remove</button></li>`).join("")}</ul>` : "<p class='mute small'>Nobody yet.</p>"}<form data-setshare><input name="user" placeholder="Account name" aria-label="Account name" maxlength="32" required><select name="edit" aria-label="Rights"><option value="">can look</option><option value="1">can add and remove captures</option></select><button>Share</button><span class="problem" role="alert"></span></form>
      ${x.favourites ? `<p class="mute small">Favourites cannot be deleted: it holds the captures with a heart. Take the hearts off to empty it.</p>` : `<button type="button" data-setdel>Delete this dataset</button>`}</details>` : ""}
    <details class="regions fsec setsec" data-fold="flt-setcite" data-shut><summary>Cite</summary>${setCite(x, known)}</details>`;
}
function wireSetSections(box, x, redo) {           // redo(): drawn again, after a change
  const act = async (a, d, after) => { try { const r = await api("sets/" + a, d); await loadSets(); (after || redo)(r); } catch (e) { $("[data-setproblem]", box).textContent = e.message; } };
  box.querySelectorAll("details[data-fold]").forEach(d => { d.open = read("fold." + d.dataset.fold, !d.hasAttribute("data-shut")); }); wireFolds(box); wireCopy(box);
  const on = (s, fn) => { const b = $(s, box); if (b) b.onclick = fn; };
  on("[data-setbasket]", e => { const n = x.captures.map(k => state.byName.get(k)).filter(c => c && basketable(c)).map(c => c.name); if (toggleBasket(n, true)) e.target.textContent = `${n.length} in the basket`; });
  on("[data-setcopy]", () => act("add", { name: `${x.name} (copy)`.slice(0, 80), description: x.description, captures: x.captures }, r => { location.hash = `#/captures?set=${r.id}`; }));
  box.querySelectorAll("[data-setdel]").forEach(b => b.onclick = () => { if (confirm(`Delete the dataset ${x.name}? Captures and their files stay.`)) act("delete", { id: x.id }, () => { location.hash = "#/datasets"; }); });
  if (!x.mine) return;
  onForm($("[data-setedit]", box), async f => { await api("sets/change", { id: x.id, name: f.name, description: f.description, everyone: $("[data-setedit] [name=everyone]", box) ? !!f.everyone : x.everyone }); await loadSets(); redo(); okText($("[data-setedit] .problem", box), "Saved."); });
  onForm($("[data-setshare]", box), async f => { await api("sets/share", { id: x.id, user: f.user, edit: !!f.edit }); await loadSets(); redo(); });
  box.querySelectorAll("[data-person]").forEach(i => i.onchange = () => act("share", { id: x.id, user: i.dataset.person, edit: i.value === "edit" }));
  box.querySelectorAll("[data-off]").forEach(b => b.onclick = () => act("share", { id: x.id, user: b.dataset.off, off: true }));
}
const setCard = x => `<div class="card"><h3><a href="#/sets/${x.id}">${esc(x.name)}</a></h3><p>${esc(x.description.slice(0, 200))}</p><p class="mute">${x.captures.length} captures, ${x.mine ? (x.everyone ? "yours, for everyone" : x.people.length ? `yours, shared with ${x.people.length}` : "yours, private") : `by ${esc(x.owner)}${x.edit ? ", you may edit" : ""}`}</p></div>`;
function datasetsPage() {
  const mine = state.sets.filter(x => x.mine), shared = state.sets.filter(x => !x.mine && x.shared), open = state.sets.filter(x => !x.mine && !x.shared), part = (t, l, none = "") => l.length || none ? `<h2>${t}</h2>${l.length ? `<div class="cards">${l.map(setCard).join("")}</div>` : `<p class="mute">${none}</p>`}` : "";
  page.innerHTML = `<div class="home"><div class="row"><h1>Datasets</h1>${asPair("sets")}</div><div id="setcards"><div class="cards">${state.datasets.map(datasetCard).join("")}</div>${part("For everyone, by users", open)}${part("Shared with me", shared)}${state.user ? part("My datasets", mine, "None yet.") : ""}</div><div id="settable"></div>${state.user ? "" : state.demo ? "" : `<p class="mute"><a href="#/account">Sign in</a> to make your own datasets.</p>`}
    ${mayMakeSets() ? `<form class="row save" id="newset"><input name="name" placeholder="Name of a new dataset" maxlength="80" required><input name="description" placeholder="Description" maxlength="2000">${state.user.publishes ? `<label class="check"><input type="checkbox" name="everyone" value="1"> for everyone</label>` : ""}<button class="primary">Make dataset</button><span class="problem" role="alert"></span></form>` : ""}<p><a href="#/captures">All captures, whatever the dataset</a></p></div>`;
  const kind = x => x.mine ? "mine" : x.shared ? "shared with me" : "for everyone", when2 = t => t ? new Date(t * 1000).toISOString().slice(0, 10) : "", spanOf = names => { const d = names.map(n => state.byName.get(n)).filter(Boolean).map(c => day(c.time)).sort(); return [d[0] || "", d[d.length - 1] || ""]; };
  const rows = [...state.datasets.map(d => ({ title: d.title, href: `#/datasets/${encodeURIComponent(d.name)}`, kind: "portal", owner: "", captures: d.captures, first: d.first ? day(d.first) : "", last: d.last ? day(d.last) : "", matchups: d.matchups, changed: "", text: d.description })), ...state.sets.map(x => { const [a, b] = spanOf(x.captures); return { title: x.name, href: `#/sets/${x.id}`, kind: kind(x), owner: x.owner, captures: x.captures.length, first: a, last: b, matchups: x.captures.reduce((n, c) => n + (state.byName.get(c)?.matchups || 0), 0), changed: when2(x.changed), text: x.description }; })];
  homeTable($("#settable"), [["Dataset", r => r.title, null, r => r.href], ["Kind", r => r.kind], ["Owner", r => r.owner], ["Captures", r => r.captures], ["First", r => r.first], ["Last", r => r.last], ["Matchups", r => r.matchups], ["Changed", r => r.changed], ["Description", r => r.text]], rows);
  const as = v => { $("#setcards").hidden = v === "table"; $("#settable").hidden = v !== "table"; page.querySelectorAll("[data-home=sets] button").forEach(b => { b.classList.toggle("on", b.dataset.as === v); b.setAttribute("aria-pressed", String(b.dataset.as === v)); b.onclick = () => { try { localStorage.setItem("hypso.setsAs", JSON.stringify(b.dataset.as)); } catch { /* */ } as(b.dataset.as); }; }); }; as(read("setsAs", "tiles") === "table" ? "table" : "tiles");
  if ($("#newset")) onForm($("#newset"), async f => { const r = await api("sets/add", { name: f.name, description: f.description, everyone: !!f.everyone, captures: [] }); await loadSets(); location.hash = `#/sets/${r.id}`; });
}
const orderButton = c => basketable(c) ? `<button type="button" class="primary" data-order aria-pressed="${basket.items.has(c.name)}" title="${basket.items.has(c.name) ? "In the basket: click to take it out" : c.processed ? "To download it, with others" : "To have it processed, with others"}">${basket.items.has(c.name) ? "✓ In basket" : "Add to basket"}</button>` : "";
function panel(c, dataset) {
  const link = `#/${dataset ? "datasets/" + encodeURIComponent(dataset) + "/" : ""}captures/${encodeURIComponent(c.name)}`;
  return `<div class="panel card"><div class="row nowrap"><b>${heading(c)}</b><button type="button" class="x" data-unselect aria-label="Close this capture" title="Close (Esc)">×</button></div><div class="sub mute">${esc(c.name)}</div>${tags(c, true)}<p class="hidnote small" data-hidnote="${esc(c.name)}" ${hideOf(c.name) ? "" : "hidden"}>${hideNote(c)}</p><div class="actions"><a class="button primary" href="${link}">Open capture</a>${orderButton(c)}${datasetMenu([c.name])}<div class="rateline">${favButton(c)}${rateMenu(c, true)}${hideMenu(c)}</div></div><div class="rateslot" hidden></div>${c.hasImages ? `<figure class="pics"><span class="picbox"><img alt="" src=""><span class="lackmark" hidden></span></span><figcaption><select class="picprod" aria-label="What the picture shows" title="What the picture shows (Explore's choice above the map when you open a capture)">${productOptions("l1c", [c]).replace(/ \(\d+\)<\/option>/g, "</option>")}</select><span class="picwhat"></span></figcaption></figure>` : ""}${facts(c)}</div>`;
}
function wirePicture(fig, c, fixed, first) {          // the picture of a capture's panel: a product (its own menu too), click it (or ⤢) to look at it closely
  const img = $("img", fig), sel = $(".picprod", fig); let k = "l1c";
  const show = want => { const p = pictureOf(c, want, fixed); if (!p) return; k = p.k; img.src = p.src; img.alt = `${productLabel(k)} of ${c.name}, north up`; sel.value = k; $(".picwhat", fig).textContent = "reprojected, north up"; const m = $(".lackmark", fig); fig.classList.toggle("lacks", !!p.missing); m.hidden = !p.missing; m.textContent = p.missing ? `No ${productName(p.missing)}` : ""; fig.title = pictureNote(k, p.missing); };   /* as the tiles and the explode view: grey, "No ..." */
  sel.onchange = () => { show(sel.value); sel.blur(); }; show(first);
  const look = () => picViewer([{ title: "North up", src: pictureOf(c, k, fixed).src, note: `${productLabel(k)}: reprojected to Web Mercator, north up` }, { title: "As recorded", src: pictureOf(c, k, fixed, false).src, note: `${productLabel(k)}: the swath as the instrument recorded it, in no map projection` }], 0, heading(c));
  fig.insertAdjacentHTML("afterbegin", `<button type="button" class="enlargebtn onpic" title="Look closely: zoom in, move around" aria-label="Enlarge the picture"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg></button>`);
  $(".enlargebtn", fig).onclick = look; img.onclick = look; img.classList.add("canzoom"); img.title = "Click to look closely";
  return show;
}
function wirePanel(el, c, done, unselect) { const x = $("[data-unselect]", el); if (x) x.onclick = unselect; const b = $("[data-order]", el); if (b) b.onclick = () => { toggleBasket([c.name], !basket.items.has(c.name)); b.textContent = basket.items.has(c.name) ? "✓ In basket" : "Add to basket"; b.title = basket.items.has(c.name) ? "In the basket: click to take it out" : c.processed ? "To download it, with others" : "To have it processed, with others"; b.setAttribute("aria-pressed", String(basket.items.has(c.name))); done && done(); }; }
// A sidebar as in the capture reports: overview, downloads, quality ..., then the products of each level, with their
// variables (figures and listing) and metadata. Products and downloads come from the catalog, so every processed capture
// has them; the analysis (page.json) fills in the rest when it has been made.
const DESCRIPTIONS = { L1A: "Raw counts as downlinked", L1C: "Top-of-atmosphere reflectance, calibrated and georeferenced", RRS: "Remote-sensing reflectance above water", RHOS: "Surface reflectance", AUX: "Intermediate results of the atmospheric correction: geometry, flags, transmittances", BGC: "Chlorophyll-a and suspended matter", IOP: "Inherent optical properties" };
const productKey = p => p.level.startsWith("L1") ? p.level.toLowerCase() : `${p.level === "L2A" && p.grp !== "AUX" ? "l2a_" : ""}${p.grp.toLowerCase()}_${p.method}`;
const about = p => DESCRIPTIONS[p.grp || p.level] || "";
function figureProduct(f, m) {             // the product a figure of a method's section belongs to
  const n = f.src || f.csv || "", t = f.title;
  if (/^comparison\//.test(n) || /before and after/.test(t)) return "comparison";
  if (/AOD/.test(t) || /^indices\//.test(n)) return "indices";
  if (/^iop_products\//.test(n) || /^(adg|apg|aph|bbp|bp)\b/.test(t)) return `iop_${m}`;
  if (/^bgc_products\//.test(n)) return `bgc_${m}`;
  if (/Rrs_/.test(n)) return `l2a_rrs_${m}`;
  return /rhos_/.test(n) ? `l2a_rhos_${m}` : "indices";
}
// a product made with other settings than the defaults (e.g. unmasked) next to the default one: its own page, its label in the title
const pageKey = (p, files) => productKey(p) + (twinOf(p, files) ? "." + p.label : "");   // the plain key when there is no default one beside it
const twinOf = (p, files) => !!p.label && !p.level.startsWith("L1") && files.some(x => x !== p && !x.label && productKey(x) === productKey(p));   // the report describes the default one
const hasRgb = p => p.level === "L1A" || p.level === "L1C" || (p.level === "L2A" && ["RRS", "RHOS"].includes(p.grp));
function captureTree(c, files, made) {
  const sec = id => made && made.sections.find(x => x.id === id), figs = m => sec(m)?.figures || [], leaf = (id, title) => ({ id, title });
  const main = files.filter(p => p.level && !(p.level.startsWith("L1") && p.label)), levels = l => main.filter(p => p.level.startsWith(l));
  const pages = p => ({ title: (p.grp ? `${p.level} ${p.grp}` : p.level) + (p.label && !p.level.startsWith("L1") ? ` (${p.label})` : ""), children: [...(hasRgb(p) && !twinOf(p, main) ? [leaf(pageKey(p, main) + "_rgb", "RGB")] : []), leaf(pageKey(p, main) + "_variables", "Variables"), leaf(pageKey(p, main) + "_metadata", "Metadata")] });
  const methods = [...new Set(levels("L2").map(p => p.method))].sort((a, b) => (a !== "ocsmart") - (b !== "ocsmart") || (a < b ? -1 : 1));
  return [leaf("overview", "Capture Overview"), leaf("downloads", viewOnly ? "Downloads" : "Data Downloads"),
    ...[["quality", "Quality & Masks"], ["geometry", "Viewing Geometry"], ["provenance", "Processing Provenance"], ["metadata", "Capture Metadata"]].filter(([id]) => sec(id)).map(x => leaf(...x)),
    { title: "Level 1", open: true, children: levels("L1").sort((a, b) => a.level < b.level ? -1 : 1).map(pages) },
    { title: "Level 2", open: true, children: methods.map(m => ({ title: METHODS[m] || m, children: [...levels("L2").filter(p => p.method === m).sort((a, b) => kind(a) < kind(b) ? -1 : 1).map(pages),
        ...[["indices", "AOD"], ["comparison", "Comparison with L1C"]].filter(([k]) => figs(m).some(f => figureProduct(f, m) === k)).map(([k, t]) => leaf(`${m}_${k}`, t))] })) },
    ...(sec("compare") ? [{ title: "Comparison", open: true, children: [leaf("compare", "Methods")] }] : []),
    leaf("cite", "Cite this capture")].filter(n => n.id || n.children.length);
}
const leaves = (nodes, up = []) => nodes.flatMap(n => n.children ? leaves(n.children, [...up, n.title]) : [{ ...n, up }]);
function treeHtml(nodes, base, here) {
  const holds = n => n.id === here || (n.children || []).some(holds);
  return nodes.map(n => n.children ? `<details ${n.open || holds(n) ? "open" : ""}><summary>${esc(n.title)}</summary><div class="kids">${treeHtml(n.children, base, here)}</div></details>`
    : `<a href="${n.href || base + (n.id === "overview" ? "" : "/" + n.id)}" ${n.id === here ? 'aria-current="page"' : ""}>${esc(n.title)}</a>`).join("");
}
async function capturePage(name, dataset, tab = "overview") {
  const c = state.byName.get(name); if (!c) return notFound();
  if (dataset && !c.datasets.some(d => d.dataset === dataset)) return notFound();
  const list = state.captures.filter(x => !dataset || x.datasets.some(d => d.dataset === dataset)), same = read("sameTarget", false), walk = same ? list.filter(x => x.target === c.target) : list, i = walk.indexOf(c), targets = list.filter(x => x.target === c.target).length;
  const base = x => `#/${dataset ? "datasets/" + encodeURIComponent(dataset) + "/" : ""}captures/${encodeURIComponent(x.name)}`;
  const at = location.hash, from = reportBase(c, dataset), made = from ? await pageOf(from) : null;
  if (location.hash !== at) return;
  const files = c.processed ? filesOf(c, dataset) : [], tree = captureTree(c, files, made), all = leaves(tree), now = all.find(l => l.id === tab && !l.href) || all[0];
  page.innerHTML = `<div class="capture-page"><div class="capture-head"><div class="row"><div><button type="button" class="drawerbtn" data-drawer aria-expanded="false" title="The parts of this capture">☰ Parts</button><h2>${heading(c)}</h2><div class="sub mute">${esc(c.name)}</div>${tags(c, true)}<p class="hidnote small" data-hidnote="${esc(c.name)}" ${hideOf(c.name) ? "" : "hidden"}>${hideNote(c)}</p><p class="capreqs small" id="capreqs" data-cap="${esc(c.name)}" hidden></p></div><div class="row captools"><span class="tg tgwalk"><span class="pair">${[["Newer", walk[i - 1], "‹ Newer"], ["Older", walk[i + 1], "Older ›"]].map(([k, x, t]) => x ? `<a class="button" href="${base(x)}" title="${k}: ${esc(title(x))}">${t}</a>` : `<span class="button off">${t}</span>`).join("")}</span><label class="check sametarget" title="Newer and Older go through the captures of ${esc(c.target)} only"><input type="checkbox" id="same" ${same ? "checked" : ""}> same target <span class="mute small">${same ? `${i + 1} of ` : ""}${targets}</span></label></span><span class="tg tgmine">${favButton(c)}${rateMenu(c)}${hideMenu(c)}</span><span class="tg tggo"><a class="button" href="#/captures?${new URLSearchParams({ at: c.name })}" title="Where it is on the map, among the other captures">Show in Explore</a>${state.user?.servers?.[c.satellite] ? `<a class="button capsrv" hidden target="_blank" rel="noopener" data-name="${esc(c.name)}" data-sat="${esc(c.satellite)}" title="Its folder on the ${esc(c.satellite)} capture server, with the files as downlinked (opens in the NTNU network)">Open on ${esc(c.satellite)} server</a>` : ""}${elsewhereMenu(c)}</span><span class="tg tgtake">${datasetMenu([c.name])}${orderButton(c)}</span></div></div></div>
    <nav class="side" aria-label="Parts of this capture"><a class="backto" href="${esc(state.lastExplore || (dataset ? "#/datasets/" + encodeURIComponent(dataset) : "#/captures"))}">‹ ${state.lastExplore ? "Back to the captures" : dataset ? esc(state.datasets.find(d => d.name === dataset)?.title || dataset) : "All captures"}</a>${treeHtml(tree, base(c), now.id)}</nav>
    <div class="part"><p class="crumbs mute">${esc([...now.up, now.title].join(" / "))}</p><div id="tab"></div></div></div>`;
  document.title = `${title(c)} - ${c.name}`;
  $("#same").onchange = e => { try { localStorage.setItem("hypso.sameTarget", JSON.stringify(e.target.checked)); } catch { /* */ } route(); };
  wirePanel($(".capture-head"), c); wireSetMenu($(".capture-head"), [c.name]); captureRequests(c.name);
  const el = $("#tab"), sec = id => made && made.sections.find(x => x.id === id);
  if (now.id === "overview") return overview(el, c, dataset, made, from, base(c));
  if (now.id === "cite") { el.innerHTML = `<div class="info">${captureCite(c, dataset)}</div>`; return wireCopy(el); }
  if (now.id === "downloads") return downloads(el, c, dataset, files, made, from);
  if (sec(now.id)) return showSection(el, now.id === "metadata" ? { ...sec("metadata"), products: [] } : sec(now.id), from);
  const method = made && made.sections.find(x => new RegExp(`^${x.id}_(indices|comparison)$`).test(now.id));
  if (method) return showSection(el, { figures: method.figures.filter(f => `${method.id}_${figureProduct(f, method.id)}` === now.id) }, from);
  productPage(el, c, dataset, now, files, sec, from);
}
/* under a capture's name, for who is signed in: the processing requests it was in (one's own; all of them for who approves,
   starts or queues processing), each linked to the list that opens it */
async function captureRequests(name) {
  if (!state.user) return;
  const srv = $(".capsrv"); if (srv) serverCaptures().catch(() => null).then(() => { const u = serverUrl(srv.dataset.name, srv.dataset.sat); if (srv.isConnected && u) { srv.href = u; srv.hidden = false; } }); let d; try { d = await api(`requests/of/${encodeURIComponent(name)}`); } catch { return; }
  const p = $("#capreqs"); if (!p || p.dataset.cap !== name || !d.requests.length) return;   /* another capture's page by now */
  p.innerHTML = `Processing requests with this capture: ${d.requests.map(r => `<a href="${r.own ? "#/basket?requests" : "#/queue"}" data-openreq="${r.id}" title="${esc(r.methods.map(m => METHODS[m] || m).join(", "))}">request ${r.id}</a> <span class="mute">(${esc(r.status)}${r.own ? ", yours" : r.user ? `, ${esc(r.user)}` : ""})</span>`).join(", ")}`;
  p.hidden = false; p.onclick = e => { const a = e.target.closest("[data-openreq]"); if (a) state.reqOpen = +a.dataset.openreq; };
}
let lastPage = {};                           // the page.json in use: going from part to part reads it once
async function pageOf(from) {
  if (lastPage.from !== from || !lastPage.page) lastPage = { from, page: await fetch(from + "page.json").then(r => r.ok ? r.json() : null).catch(() => null) };
  return lastPage.page;
}
// Variables: the many bands of one quantity (rhot_379, rhot_382 ...) are one closed section
// metadata and variables as a spreadsheet: sorted by a click on a column, found by any word, long values wrapped, and as CSV
const cellText = v => v == null ? "" : typeof v === "object" ? JSON.stringify(v) : String(v);
/* rows to CSV text (with a BOM for spreadsheets); a cell that could start a formula gets a quote first */
const csvText = rows => "\ufeff" + rows.map(r => r.map(v => { v = cellText(v); if (/^[=+@\t\r-]/.test(v) && !isFinite(+v)) v = "'" + v; return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(",")).join("\r\n") + "\r\n";
const fileName = name => String(name).replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^_+|_+$/g, "") || "table";
function dataSheet(el, head, rows, { name = "table", group = -1, wrap = [], open = null, first = 400, tools: always = false } = {}) {
  const groups = group < 0 ? [] : uniq(rows, r => [r[group]]), tools = always || rows.length > 12, cmp = new Intl.Collator("en", { numeric: true }).compare; let key = -1, down = false, word = "", only = "", room = first, shownRows = [];
  const numeric = head.map((_, k) => rows.some(r => typeof r[k] === "number") && rows.every(r => blank(r[k]) || typeof r[k] === "number"));
  el.classList.add("datasheet"); el.innerHTML = `${tools ? `<div class="row sheetbar"><input type="search" placeholder="Find" aria-label="Find in ${esc(name)}">${groups.length > 1 ? `<select aria-label="${esc(head[group])}"><option value="">all ${rows.length}</option>${groups.map(g => `<option value="${esc(g)}">${esc(g)} (${rows.filter(r => r[group] === g).length})</option>`).join("")}</select>` : ""}<span class="mute small" data-n></span><button type="button" class="csvbtn">CSV</button></div>` : state.may === "view" ? "" : `<div class="row sheetbar few"><button type="button" class="csvbtn" title="This table as a CSV file">CSV</button></div>`}<div class="sheet" tabindex="0" aria-label="${esc(name)}"><table></table></div>`;
  const found = () => { const q = word.toLowerCase().split(/\s+/).filter(Boolean), list = rows.filter(r => (!only || r[group] === only) && q.every(w => r.map(cellText).join(" ").toLowerCase().includes(w))); return key < 0 ? list : [...list].sort((a, b) => { const x = a[key], y = b[key]; return blank(x) || blank(y) ? blank(x) - blank(y) : (typeof x === "number" && typeof y === "number" ? x - y : cmp(cellText(x), cellText(y))) * (down ? -1 : 1); }); };
  const draw = () => {
    const list = found(); shownRows = list; if (tools) $("[data-n]", el).textContent = list.length === rows.length ? `${rows.length} rows` : `${list.length} of ${rows.length} rows`;
    $("table", el).innerHTML = `<thead><tr>${head.map((h, k) => `<th aria-sort="${k === key ? (down ? "descending" : "ascending") : "none"}"><button type="button" data-k="${k}">${esc(h)}<i>${k === key ? (down ? "▼" : "▲") : ""}</i></button></th>`).join("")}</tr></thead><tbody>${list.slice(0, room).map((r, i) => `<tr ${open && open(r, true) ? `class="canopen" data-i="${i}" tabindex="0"` : ""}>${r.slice(0, head.length).map((v, k) => { const t = cellText(v); return `<td class="${numeric[k] ? "n" : ""} ${wrap.includes(k) || t.length > 40 ? "long" : ""}">${/^https?:\/\/\S+$/.test(t) ? `<a href="${esc(t)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(t)}</td>`; }).join("")}</tr>`).join("") || `<tr><td colspan="${head.length}" class="mute">None.</td></tr>`}</tbody>${list.length > room ? `<tfoot><tr><td colspan="${head.length}"><button type="button" data-more>Show ${Math.min(1000, list.length - room)} more of ${list.length - room}</button></td></tr></tfoot>` : ""}`;
    colResize($("table", el), "sheet:" + head.join("|"));
  };
  $("table", el).onkeydown = e => { if (e.key === "Enter" && e.target.matches(".canopen")) e.target.click(); };
  $("table", el).onclick = e => { if (e.target.closest("[data-more]")) { room += 1000; return draw(); } const t = e.target.closest(".canopen"); if (t && !e.target.closest("a")) return open(shownRows[+t.dataset.i], false); const b = e.target.closest("[data-k]"); if (!b) return; const k = +b.dataset.k; if (k === key) { if (down) { key = -1; down = false; } else down = true; } else { key = k; down = false; } draw(); $(`[data-k="${k}"]`, el).focus({ preventScroll: true }); };
  if (tools) { $("input", el).oninput = e => { word = e.target.value; draw(); }; const g = $("select", el); if (g) g.onchange = () => { only = g.value; draw(); }; }
  const csv = $(".csvbtn", el); if (csv) csv.onclick = () => { if (state.may === "view") return; saveText(`${fileName(name)}.csv`, csvText([head, ...found()])); };
  draw();
}
// a picture to look at closely: zoom with the wheel, a pinch, + − or a double click, drag to move; pixels stay sharp from 200 %
// host: in that element (the capture overview's Picture), not a window over the page; then .set(pics) changes the pictures
function picViewer(pics, start = 0, title = "", host = null, barHost = null) {   // barHost: its buttons go there (a toolbar of the page)
  const d = document.createElement(host ? "div" : "dialog"); d.className = "picview" + (host ? " inplace" : ""); d.setAttribute("aria-label", "Picture");
  d.innerHTML = `<div class="pvbar"><b class="pvtitle">${title}</b>${pics.length > 1 ? `<span class="pair" role="group" aria-label="Which picture">${pics.map((p, i) => `<button type="button" data-pv="${i}">${esc(p.title)}</button>`).join("")}</span>` : ""}<span class="pvz mute small" aria-live="polite"></span><span class="pvtools"><button type="button" data-z="out" title="Zoom out (−)" aria-label="Zoom out">−</button><button type="button" data-z="fit" title="Fit the window (0)">Fit</button><button type="button" data-z="one" title="One picture pixel to one screen pixel (1)">1:1</button><button type="button" data-z="in" title="Zoom in (+)" aria-label="Zoom in">+</button><a class="button" download title="Download this picture">Download</a>${host ? "" : `<button type="button" class="x" data-close title="Close (Esc)" aria-label="Close">×</button>`}</span></div><div class="pvstage" tabindex="0" aria-label="The picture: drag to move, wheel or + − to zoom"><img alt="" draggable="false"></div><p class="pvnote mute small"></p>`;
  if (host) { host.innerHTML = ""; host.appendChild(d); } else { (document.fullscreenElement || document.body).appendChild(d); d.showModal(); }
  const bar = $(".pvbar", d); if (barHost) { barHost.innerHTML = ""; barHost.appendChild(bar); }
  const stage = $(".pvstage", d), img = $("img", d), most = 16; let k = 1, x = 0, y = 0, at = -1, least = 0.05;
  const draw = () => { img.style.transform = `translate(${x}px, ${y}px) scale(${k})`; img.classList.toggle("px", k >= 2); $(".pvz", bar).textContent = img.naturalWidth ? `${Math.round(k * 100)} %` : ""; };
  const fitK = () => Math.min(stage.clientWidth / img.naturalWidth, stage.clientHeight / img.naturalHeight, 4);
  const fit = () => { k = fitK(); least = Math.min(k, 1) / 2; x = (stage.clientWidth - img.naturalWidth * k) / 2; y = (stage.clientHeight - img.naturalHeight * k) / 2; draw(); };
  const zoomAt = (px, py, f) => { const n = Math.max(least, Math.min(most, k * f)); x = px - (px - x) * n / k; y = py - (py - y) * n / k; k = n; draw(); };
  const middle = () => [stage.clientWidth / 2, stage.clientHeight / 2];
  const show = (i, again) => { if (i === at && !again) return; at = i; const p = pics[i]; bar.querySelectorAll("[data-pv]").forEach(b => b.setAttribute("aria-pressed", String(+b.dataset.pv === i))); $(".pvnote", d).textContent = p.note || ""; $("a[download]", bar).href = p.src; img.alt = p.title; img.onload = fit; img.src = p.src; };
  const clicked = e => { const b = e.target.closest("button, a"); if (!b) return; if (b.dataset.close != null) d.close(); else if (b.dataset.pv) show(+b.dataset.pv); else if (b.dataset.z) { const [mx, my] = middle(); if (b.dataset.z === "fit") fit(); else if (b.dataset.z === "one") zoomAt(mx, my, 1 / k); else zoomAt(mx, my, b.dataset.z === "in" ? 1.6 : 1 / 1.6); } }; d.onclick = clicked; if (barHost) bar.onclick = clicked;
  const local = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  stage.addEventListener("wheel", e => { e.preventDefault(); zoomAt(...local(e), Math.exp(-e.deltaY * (e.deltaMode ? 0.05 : 0.0015))); }, { passive: false });
  stage.ondblclick = e => zoomAt(...local(e), e.shiftKey ? 1 / 2 : 2);
  const down = new Map(); let pinch = 0;                     // dragging with one pointer, pinching with two
  stage.onpointerdown = e => { stage.setPointerCapture(e.pointerId); down.set(e.pointerId, local(e)); stage.classList.add("moving"); if (down.size === 2) { const [a, b] = [...down.values()]; pinch = Math.hypot(a[0] - b[0], a[1] - b[1]); } };
  stage.onpointermove = e => { if (!down.has(e.pointerId)) return; const was = down.get(e.pointerId), now = local(e); down.set(e.pointerId, now);
    if (down.size === 1) { x += now[0] - was[0]; y += now[1] - was[1]; draw(); } else if (down.size === 2) { const [a, b] = [...down.values()], dist = Math.hypot(a[0] - b[0], a[1] - b[1]); if (pinch) zoomAt((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, dist / pinch); pinch = dist; } };
  stage.onpointerup = stage.onpointercancel = e => { down.delete(e.pointerId); pinch = 0; if (!down.size) stage.classList.remove("moving"); };
  d.addEventListener("keydown", e => { if (host && e.key === "Escape") return; e.stopPropagation(); const [mx, my] = middle(), step = 60;   /* the page's own keys (map, gallery, Esc closing the capture) wait */
    if (e.key === "+" || e.key === "=") zoomAt(mx, my, 1.6); else if (e.key === "-" || e.key === "_") zoomAt(mx, my, 1 / 1.6); else if (e.key === "0") fit(); else if (e.key === "1") zoomAt(mx, my, 1 / k);
    else if (e.key.startsWith("Arrow")) { e.preventDefault(); x += { ArrowLeft: step, ArrowRight: -step }[e.key] || 0; y += { ArrowUp: step, ArrowDown: -step }[e.key] || 0; draw(); } });
  let wasW = 0, wasH = 0; const sized = new ResizeObserver(() => { const w = stage.clientWidth, h = stage.clientHeight; if (!w || !h) return; if (img.naturalWidth && (!wasW || k <= Math.min(wasW / img.naturalWidth, wasH / img.naturalHeight, 4) * 1.01)) fit(); wasW = w; wasH = h; }); sized.observe(stage);   /* a new size: still fitted if it was */
  d.addEventListener("close", () => { sized.disconnect(); d.remove(); });
  show(start);
  return { set(list, title2) { pics = list; bar.querySelectorAll("[data-pv]").forEach((b, i) => { b.hidden = !pics[i]; b.textContent = pics[i]?.title || ""; }); if (title2 != null) $(".pvtitle", bar).innerHTML = title2; show(Math.min(at, pics.length - 1), true); }, fit: () => img.naturalWidth && fit() };
}
// a section that folds, and stays as it was left (per key, in this browser)
const foldBox = (key, title, inner, note = "") => `<details class="fold" data-fold="${esc(key)}" ${read("fold." + key, true) ? "open" : ""}><summary><h2>${title}</h2>${note ? `<span class="mute">${note}</span>` : ""}</summary>${inner}</details>`;
const wireFolds = el => el.querySelectorAll("[data-fold]").forEach(d => d.ontoggle = e => { if (e.target === d) try { localStorage.setItem("hypso.fold." + d.dataset.fold, JSON.stringify(d.open)); } catch { /* */ } });
// places for sheets in a page that is written as text: mark() where one goes, fill() when the text is in the page
function sheetPlaces() { const list = []; return { list, mark: (...a) => `<div data-sheet="${list.push(a) - 1}"></div>`, fill: el => el.querySelectorAll("[data-sheet]").forEach(d => dataSheet(d, ...list[+d.dataset.sheet])) }; }
/* all the tables of a page in one CSV: each under a line with its name, a blank line between them */
const sheetsCsv = (list, cut = "") => csvText(list.flatMap(([head, rows, o = {}], k) => [...(k ? [[]] : []), [String(o.name || "table").replace(cut, "").replace(/\s+/g, " ").trim() || "table"], head, ...rows.map(r => r.slice(0, head.length))]));
// [group, name, band in nm, shape, type, units, description]; a group is five or more variables that differ by the wavelength only
const VARIABLE_HEAD = ["Group", "Name", "Wavelength (nm)", "Shape", "Type", "Units", "Description"];
function variableRows(variables) {
  const bands = new Map(), part = v => /^(.+?)_?(\d+(?:\.\d+)?)(?:nm)?$/.exec(v[0]); for (const v of variables) { const m = part(v); if (m) bands.set(m[1], (bands.get(m[1]) || 0) + 1); }
  return variables.map(v => { const m = part(v), in5 = m && bands.get(m[1]) >= 5; return [in5 ? m[1] : "other", v[0], in5 ? +m[2] : null, ...v.slice(1)]; });
}
function rgbPage(el, c, dataset, key, p) {
  const swaths = (f) => `swaths/${[holder(c, dataset).dataset, c.name].map(encodeURIComponent).join("/")}/${key}${f}.webp`, there = key === "l1c" ? c.hasImages : state.swaths[c.name]?.products.includes(key);
  const what = key === "l1a" ? "Raw counts" : key === "l1c" ? "Top-of-atmosphere reflectance" : about(p), both = [["map", "North up", "Reprojected to Web Mercator (EPSG:3857)", key === "l1c" ? url(c, "images/map.webp", dataset) : swaths("_map")], ["swath", "As recorded", "The swath as the instrument saw it, in no map projection: no coordinates can be read from it", key === "l1c" ? url(c, "images/rgb.webp", dataset) : swaths("")]].filter(x => x[0] === "map" || !mapOnly || key === "l1c");
  if (!there) { el.innerHTML = `<h3 style="margin-top:0">${esc(productName(key))}, RGB</h3><p class="mute">Not made yet.</p>`; return; }
  el.innerHTML = `<div class="row"><h3 style="margin:0">${esc(productName(key))}, RGB${variantBadge(c, key)}</h3>${both.length > 1 ? `<span class="pair" role="group" aria-label="Picture">${[["both", "Both"], ...both].map(([k, t]) => `<button type="button" data-rgb="${k}">${t}</button>`).join("")}</span>` : ""}</div><p class="mute">${esc(what)}. 640, 560 and 480 nm; masked pixels are transparent.</p><div class="rgbs"></div>`;
  const show = k => { try { localStorage.setItem("hypso.rgbPage", JSON.stringify(k)); } catch { /* */ } el.querySelectorAll("[data-rgb]").forEach(b => { b.classList.toggle("on", b.dataset.rgb === k); b.setAttribute("aria-pressed", String(b.dataset.rgb === k)); });
    $(".rgbs", el).innerHTML = both.filter(x => k === "both" || x[0] === k).map(([f, t, note, src]) => `<figure class="swath"><a href="${src}" target="_blank" rel="noopener"><img alt="RGB of ${esc(productName(key))}, ${t.toLowerCase()}" src="${src}"></a><figcaption><b>${t}</b><br>${note}. Click for full size. <a href="${src}" download="${esc(c.name)}_${key}_rgb${f === "map" ? "_map" : ""}.webp">Download</a></figcaption></figure>`).join(""); };
  el.querySelectorAll("[data-rgb]").forEach(b => b.onclick = () => show(b.dataset.rgb)); show(both.length < 2 ? "map" : ["both", "map", "swath"].includes(read("rgbPage", "both")) ? read("rgbPage", "both") : "both");
}
/* A product's values on its page, from reports/stats.json (portal.renders): for each field of the map pictures made from this
   product, the valid pixels, the 10th, 50th and 90th percentiles and the histogram on the colour bar's scale; for masks and quality
   flags, the share of the pixels with each flag. Shown also when the capture's analysis has not been made yet. Only on the page of
   the file the pictures were made from (renders.json, variants). */
const groupGuess = (k, f) => f.level === "L1C" ? null : /^(chl|tsm)_/.test(k) ? "BGC" : /^(adg|aph|bbp)_/.test(k) ? "IOP" : /^rhos_/.test(k) ? "RHOS" : "RRS";   // legends written before they carried the group
function productValues(el, c, p) {
  const F = state.renders?.fields || {}, same = (a, b) => (a || "") === (b || "");
  const made = state.renders?.captures?.[c.name] || {}, ks = Object.keys(F).filter(k => { const f = F[k]; return (made.fields || []).includes(k) && f.level === p.level && same(f.method, p.method) && same(f.group || groupGuess(k, f), p.grp) && same(made.variants?.[k], p.label); });   /* the file the picture was made from: the default, or the variant when there is no default */
  if (!el || !ks.length) return;
  loadStats().then(S => {
    const mine = S.captures[c.name]; if (!mine || !document.body.contains(el)) return;
    const pct = (a, n) => n ? `${(100 * a / n).toFixed(a / n < 0.001 && a ? 2 : 1)}%` : "";
    const one = k => { const f = F[k], x = mine[k]; if (!x || !x.n) return "";
      if (x.f) { const colour = Object.fromEntries(f.classes || []), rows = Object.entries(x.f).filter(([, a]) => a).sort((a, b) => b[1] - a[1]);
        return `<figure class="pvfig"><figcaption><b>${esc(f.title)}</b> <span class="mute small">${x.n.toLocaleString("en")} pixels</span></figcaption>${rows.length ? `<table class="pvflags"><tr><th>Flag</th><th>Pixels</th><th>Share</th></tr>${rows.map(([t, a]) => `<tr><td><i class="sw" style="background:${colour[t] || "#999"}"></i>${esc(t)}</td><td>${a.toLocaleString("en")}</td><td>${pct(a, x.n)}</td></tr>`).join("")}</table><p class="mute small">A pixel can have several flags. Flags on no pixel are left out.</p>` : `<p class="mute small">No pixel has any of the flags.</p>`}</figure>`; }
      if (!x.h) return ""; const h = x.h, most = Math.max(...h, 1), stops = f.stops || [], W = 260, H = 70, bw = W / h.length;
      const fill = i => i === 0 || i === h.length - 1 ? "#999" : stops[Math.round((i - 1) / Math.max(1, h.length - 3) * (stops.length - 1))] || "#2b7bba";
      const bars = h.map((a, i) => `<rect x="${(i * bw).toFixed(1)}" y="${(H - H * a / most).toFixed(1)}" width="${(bw - 1).toFixed(1)}" height="${(H * a / most).toFixed(1)}" fill="${fill(i)}"><title>${i === 0 ? `below ${fmtValue(f.min, f)}` : i === h.length - 1 ? `above ${fmtValue(f.max, f)}` : `${fmtValue((S.edges[k] || [])[i - 1], f)} to ${fmtValue((S.edges[k] || [])[i], f)}`}: ${a.toLocaleString("en")} pixels (${pct(a, x.n)})</title></rect>`).join("");
      return `<figure class="pvfig"><figcaption><b>${esc(f.title)}</b> <span class="mute small">${x.n.toLocaleString("en")} pixels with a value</span></figcaption><svg class="pvhist" viewBox="0 0 ${W} ${H}" role="img" aria-label="Histogram of ${esc(f.title)}">${bars}</svg><div class="pvaxis mute small"><span>${fmtValue(f.min, f)}${f.log ? " (log)" : ""}</span><span>${fmtValue(f.max, f)}</span></div>`
        + `<p class="small">Median <b>${fmtValue(x.p50, f)}</b>; 10th to 90th percentile ${fmtValue(x.p10, f)} to ${fmtValue(x.p90, f)}</p></figure>`; };
    const html = ks.map(one).join(""); if (!html) return;
    el.innerHTML = `<h3>Values</h3><p class="mute small">Of the pixels of the map pictures. Grey bars: below or above the colour bar's range. In Explore, Filters, Product values finds captures by these.</p><div class="pvfigs">${html}</div>`;
  });
}
function productPage(el, c, dataset, now, files, sec, from) {
  if (now.id.endsWith("_rgb")) { const k = now.id.slice(0, -4), q = files.find(x => pageKey(x, files) === k && !(x.level.startsWith("L1") && x.label)); return rgbPage(el, c, dataset, q ? productKey(q) : k, q); }
  const id = now.id.replace(/_(variables|metadata)$/, ""), wantsMeta = now.id.endsWith("_metadata"), p = files.find(x => pageKey(x, files) === id && !(x.level.startsWith("L1") && x.label)), key = p ? productKey(p) : id, twin = p && twinOf(p, files);
  const info = twin ? null : (sec("metadata")?.products || []).find(x => x.product === key), none = twin ? `<p class='mute'>Made with other settings than the defaults (${esc(p.label)}). The analysis pages describe the default ${esc(productName(key))}; this file is the same product without those defaults.</p>` : "<p class='mute'>The analysis of this capture has not been made yet.</p>";
  const sheets = sheetPlaces();
  el.innerHTML = `<div class="row"><div><h3 style="margin:0">${esc(productName(key))}${p.label && !p.level.startsWith("L1") ? ` (${esc(p.label)})` : ""}</h3><p class="mute">${esc(about(p))}</p></div><a class="button" href="${url(c, p.file, dataset)}" download>Download (${size(p.size)})</a></div><div id="pvals"></div><div id="figs"></div>
    ${!info ? none : wantsMeta ? sheets.mark(["Attribute", "Value"], info.attributes, { name: `${c.name} ${key} metadata` }) : info.variables.length ? `<h3>Variables</h3>${sheets.mark(VARIABLE_HEAD, variableRows(info.variables), { name: `${c.name} ${key} variables`, group: 0, wrap: [6] })}` : "<p class='mute'>The variables of this product are not listed.</p>"}`;
  sheets.fill(el);
  if (!wantsMeta && p) productValues($("#pvals", el), c, p);
  if (wantsMeta || !info) return;
  const m = p.method, figs = key === "l1c" ? sec("toa")?.figures : key.startsWith("aux_") ? [...(sec("geometry")?.figures || []), ...(sec("quality")?.figures || []).filter(f => (f.src || "").startsWith("aux_products/"))] : m ? (sec(m)?.figures || []).filter(f => figureProduct(f, m) === key) : [];
  const flags = (sec("quality")?.flags || []).filter(f => f.product === key);
  if ((figs && figs.length) || flags.length) showSection($("#figs", el), { figures: figs || [], flags }, from);
}
// the outline of a capture as a file, made in the browser from the outline the map draws (when the report has none, as in the static copies)
const wktOf = g => { const ring = r => `(${r.map(q => q.join(" ")).join(", ")})`, poly = q => `(${q.map(ring).join(", ")})`; return g.type === "Polygon" ? `POLYGON ${poly(g.coordinates)}` : g.type === "MultiPolygon" ? `MULTIPOLYGON (${g.coordinates.map(poly).join(", ")})` : ""; };
const footprintLines = c => state.footprints.has(c.name) ? `<h3>Footprint</h3><div class="downloads">${[["geojson", "GeoJSON"], ["wkt", "WKT"]].map(([k, t]) => `<div class="line"><b>${t}</b> <span class="mute">outline of the capture</span><span class="right"><button type="button" class="button" data-fp="${k}">Download</button></span></div>`).join("")}</div>` : "";
function wireFootprints(el, c) {
  el.querySelectorAll("[data-fp]").forEach(b => b.onclick = () => {
    const g = state.footprints.get(c.name); if (!g) return; const geo = b.dataset.fp === "geojson";
    const text = geo ? JSON.stringify({ type: "Feature", properties: { name: c.name, satellite: c.satellite, time: c.time }, geometry: g }, null, 1) : wktOf(g) + "\n";
    const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: geo ? "application/geo+json" : "text/plain" })); a.download = `${c.name}.${geo ? "geojson" : "wkt"}`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4);
  });
}
function downloads(el, c, dataset, files, made, from) {
  if (viewOnly) {                             // a copy for viewing: its pictures and the outline, not the data files
    const line = (title, href, note) => `<div class="line"><b>${esc(title)}</b> <span class="mute">${esc(note)}</span><span class="right"><a class="button keepdl" href="${href}" download>Download</a></span></div>`;
    el.innerHTML = `<p class="mute">${VIEW_ONLY} Its data files are not in it; the pictures and the outline are.</p>
      ${c.hasImages ? `<h3>Images</h3><div class="downloads">${line("RGB map", url(c, "images/map.webp", dataset), "Web Mercator, north up")}${line("Full RGB", url(c, "images/rgb.webp", dataset), "the swath as recorded")}${line("Thumbnail", url(c, "images/thumb.webp", dataset), "")}</div>` : ""}${footprintLines(c)}`;
    return wireFootprints(el, c);
  }
  if (state.may === "view") { el.innerHTML = `<p class="mute">${state.demo ? "Viewers cannot download: choose another person at the top to see the downloads." : "This account can view captures but not download files. " + (state.asking ? `<a href="#/ask">Request downloads</a>` : "An admin of the portal can change that.")}</p>`; return; }
  const group = (title, items) => items.length ? `<h3>${title}</h3><div class="downloads">${items.join("")}</div>` : "";
  const file = p => `<details data-file="${esc(p.file.split("/").pop())}"><summary><span class="tag">${esc(p.level)}</span> <b>${esc([p.grp || p.level, p.label].filter(Boolean).join(" "))}</b> ${p.method ? `<span class="tag">${esc(METHODS[p.method] || p.method)}</span>` : ""}${releaseOf(c, p.file) ? ` <span class="tag release" title="AC release: the checkout of the method that made this file (Explore filter: Processing and calibration, AC release)">${esc(releaseOf(c, p.file).replace(/^\S+ /, ""))}</span>` : ""}<span class="right">${madeOn(c, p.file) ? `<span class="mute small" title="Processed (UTC)">${madeOn(c, p.file)}</span> ` : ""}${size(p.size)} <a class="button" href="${url(c, p.file, dataset)}" download>Download</a></span></summary>
    <p>${esc(about(p))}${p.release_label ? `. Calibration release ${esc(p.release_label)}` : ""}</p><p class="mute">${esc(p.file.split("/").pop())}${p.sha256 ? `<br>sha256 ${esc(p.sha256)}` : ""}</p></details>`;
  const plain = (title, href, note) => `<div class="line"><b>${esc(title)}</b> <span class="mute">${esc(note)}</span><span class="right"><a class="button" href="${href}" download>Download</a></span></div>`;
  const by = l => files.filter(p => p.level === l).sort((a, b) => a.file < b.file ? -1 : 1).map(file), total = files.reduce((n, p) => n + p.size, 0);
  const csvs = made ? [...new Map(made.sections.flatMap(s => s.figures || []).filter(f => f.csv).map(f => [f.csv, f])).values()] : [];
  const src = f => from + f.split("/").map(encodeURIComponent).join("/");
  el.innerHTML = `<div class="row"><p>${files.length} files, ${size(total)}. <span class="ordering">Several captures at once: <b>Add to basket</b>, then Basket.</span></p>${state.scripts ? `<button type="button" class="primary" id="whole" ${files.length ? "" : "disabled"}>Script for all files (curl)</button>` : ""}</div>
    ${group("Level 1", [...by("L1A"), ...by("L1B"), ...by("L1C")])}${group("Level 2A", by("L2A"))}${group("Level 2B", by("L2B"))}
    ${group("Images", c.hasImages ? [plain("RGB map", url(c, "images/map.webp", dataset), "Web Mercator, north up"), plain("Full RGB", url(c, "images/rgb.webp", dataset), "the swath as recorded"), plain("Thumbnail", url(c, "images/thumb.webp", dataset), "")] : [])}
    ${made?.downloads?.length ? group("Footprint", made.downloads.map(d => plain(d.split(".").pop() === "wkt" ? "WKT" : "GeoJSON", from + encodeURIComponent(d), "outline of the capture"))) : footprintLines(c)}
    ${group("Analysis outputs", [...(made && made.sections.some(s => s.masks) ? [plain("Mask summary", src("masks/mask_summary.csv"), "CSV: pixels of each mask")] : []), ...csvs.map(f => plain(f.title, src(f.csv), "CSV"))])}`;
  el.querySelectorAll("summary a").forEach(a => a.onclick = e => e.stopPropagation()); wireFootprints(el, c);
  { const want = new URLSearchParams(location.hash.split("?")[1] || "").get("file"), d = want && [...el.querySelectorAll("details[data-file]")].find(x => x.dataset.file === want);   // from Files: that file, open
    if (d) { d.open = true; d.classList.add("wanted"); requestAnimationFrame(() => d.scrollIntoView({ block: "center" })); } }
  if ($("#whole", el)) $("#whole", el).onclick = async () => { const key = state.user ? (await api("orders/key", { items: [c.name] })).key : ""; const root = new URL(".", location.href.split("#")[0]).href; const id = orderId(files.map(p => p.sha256 || p.file)); saveText(`hypso_order_${id}_${c.name}.sh`, useKey(key, `#!/bin/sh\n# HYPSO Data Portal, order ${id}\nset -e\n` + files.map(p => `curl -fL -C - --create-dirs -o '${c.name}/${p.file.split("/").pop()}' '${root}${url(c, p.file, dataset)}'`).join("\n") + "\n")); };
}
const PARTS = [["clear_water", "Water"], ["land", "Land"], ["cloud", "Cloud"], ["saturated", "Saturated"], ["corrupted", "Corrupted"]];
const percent = v => v == null ? "unknown" : v > 0 && v < 0.001 ? "<0.1%" : `${(100 * v).toFixed(v < 0.1 ? 1 : 0)}%`;
const bar = (share, kind = "") => `<span class="meter"><i class="${kind}" style="width:${Math.max(0, Math.min(100, 100 * share)).toFixed(1)}%"></i></span>`;
// the quick facts of a capture: cards, scene composition, verdicts, water quality (facts.json; none for an unprocessed capture)
function quickFacts(c) {
  const f = state.facts[c.name]; if (!f) return "";
  const s = f.composition, num = (v, d = 0) => v == null ? null : v.toFixed(d), card = (value, label) => value == null ? "" : `<div class="stat"><b>${value}</b><span>${label}</span></div>`;
  const cards = [card(`${f.lines} × ${f.samples}`, "Pixels"), card(f.bands, "Bands"), card(f.area_km2 ? Math.round(f.area_km2).toLocaleString("en") : null, "Area (km²)"), card(f.gsd_along_m ? `${num(f.gsd_along_m)} × ${num(f.gsd_across_m)}` : null, "Pixel size, along × across (m)"),
    card(percent(s.clear_water), "Water"), card(percent(s.cloud), "Cloud"), card(c.solar_zenith == null ? null : `${num(c.solar_zenith)}°`, "Sun zenith"), card(c.sensor_zenith == null ? null : `${num(c.sensor_zenith)}°`, "View zenith"), card(f.exposure_ms ? `${num(f.exposure_ms, 1)} ms` : null, "Exposure"), card(f.clear_pixels.toLocaleString("en"), "Water pixels")].join("");
  const u = f.usable, scene = u == null ? ["No water", "bad"] : u > 0.7 ? ["Excellent", "ok"] : u > 0.4 ? ["Good", "warn"] : ["Poor", "bad"];
  const level = (v, ok, warn) => v == null ? "" : v < ok ? "ok" : v < warn ? "warn" : "bad", v = [];
  const verdict = (kind, title, text, share) => { if (kind) v.push(`<div class="verdict ${kind}"><b>${title}</b><span>${text}</span>${share == null ? "" : bar(share, kind)}</div>`); };
  verdict(u == null ? "bad" : scene[1], "Water", u == null ? "No water in this capture" : `${percent(u)} of what is not land is water with no flag set`, u ?? 0);
  verdict(level(s.cloud, 0.1, 0.3), "Cloud", `${percent(s.cloud)}: ${s.cloud < 0.1 ? "mostly clear" : s.cloud < 0.3 ? "partly cloudy" : "heavily clouded"}`, s.cloud);
  verdict(level(c.solar_zenith, 45, 65), "Sun", `Zenith ${num(c.solar_zenith)}°: ${c.solar_zenith < 45 ? "good light" : c.solar_zenith < 65 ? "low sun, some caution" : "very low sun"}`);
  verdict(level(c.sensor_zenith, 40, 60), "View", `Zenith ${num(c.sensor_zenith)}°: ${c.sensor_zenith < 40 ? "near nadir to moderate" : c.sensor_zenith < 60 ? "oblique" : "very oblique"}`);
  verdict(s.saturated < 0.02 ? "ok" : s.saturated < 0.1 ? "warn" : "bad", "Saturation", `${percent(s.saturated)} saturated`, s.saturated);
  verdict(s.corrupted === 0 ? "ok" : s.corrupted < 0.3 ? "warn" : "bad", "Data", s.corrupted ? `${percent(s.corrupted)} corrupted lines (masked)` : "No corrupted lines", s.corrupted || null);
  verdict(c.georeferencing === "indirect" ? "ok" : "warn", "Position", c.georeferencing === "indirect" ? "Indirect georeferencing" : `${esc(c.georeferencing || "unknown")} georeferencing: can be km off`);
  const shown = PARTS.filter(([k]) => s[k] > 0), q = f.water || {}, water = [["chlor_a_yoc", "Chlorophyll-a (YOC)", "mg m⁻³"], ["tsm_yoc", "Suspended matter (YOC)", "g m⁻³"], ["aod_560", "Aerosol optical depth, 560 nm", ""]].filter(([k]) => q[k]);
  const methods = Object.entries(f.coverage || {});
  return `<section class="facts" aria-label="Quick facts"><div class="stats">${cards}</div>
    <div class="blocks"><div class="block"><div class="row"><h3>Scene composition</h3><b class="${scene[1]}-text">${scene[0]}</b></div>
      <div class="compo" role="img" aria-label="${esc(shown.map(([k, t]) => `${t} ${percent(s[k])}`).join(", "))}">${shown.map(([k, t]) => `<i class="part-${k}" style="width:${(100 * s[k]).toFixed(2)}%" title="${t}: ${percent(s[k])}"></i>`).join("")}</div>
      <div class="key">${shown.map(([k, t]) => `<span><i class="part-${k}"></i>${t} <b>${percent(s[k])}</b></span>`).join("")}</div>
      <p class="mute small">Every pixel once (corrupted before cloud, land, saturated). Water: pixels with no flag set. Rated by water among what is not land: excellent above 70%, good above 40%.</p></div>
    ${methods.length ? `<div class="block"><h3>Atmospheric correction coverage</h3>${methods.map(([m, x]) => `<div class="cover"><span>${esc(METHODS[m] || m)}${f.variants?.[m] ? ` <span class="badge variant" title="From a run with other settings than the defaults (${esc(f.variants[m])})">${esc(f.variants[m])}</span>` : ""}</span>${bar(x, "plain")}<b>${percent(x)}</b></div>`).join("")}<p class="mute small">Valid pixels at 560 nm as a share of water pixels.</p></div>` : ""}
    ${water.length ? `<div class="block"><h3>Water and air (OC-SMART)</h3>${water.map(([k, t, unit]) => `<div class="qty"><span>${t}</span><b>${+q[k].median.toPrecision(3)} <small>${unit}</small></b><small class="mute">5 to 95%: ${+q[k].p5.toPrecision(2)} to ${+q[k].p95.toPrecision(2)}</small></div>`).join("")}<p class="mute small">Median of the valid pixels. Not validated.</p></div>` : ""}</div>
    <h3>Capture quality</h3><div class="verdicts">${v.join("")}</div></section>`;
}
// pictures of the analysis, each leading to its product's page
function previews(c, dataset, made, from, base) {
  if (!made) return "";
  const sec = id => made.sections.find(x => x.id === id), pick = [], add = (id, page, re, n = 1) => (sec(id)?.figures || []).filter(f => f.src && re.test(f.src)).slice(0, n).forEach(f => pick.push([f, page]));
  add("toa", "l1c_variables", /rgb_natural/); add("ocsmart", "l2a_rrs_ocsmart_variables", /Rrs_rgb_natural/); add("ocsmart", "bgc_ocsmart_variables", /chlor_a_yoc_map/); add("ocsmart", "bgc_ocsmart_variables", /tsm_yoc_map/); add("dps", "l2a_rhos_dps_variables", /rhos_rgb_natural/); add("machi", "l2a_rhos_machi_variables", /rhos_rgb_natural/); add("quality", "quality", /mask_overlay/); add("ocsmart", "ocsmart_indices", /aod_map/);
  return pick.length ? `<div class="row"><h3>Analysis previews</h3>${zoomButton()}</div><div class="previews">${pick.map(([f, page]) => `<a href="${base}/${page}"><img loading="lazy" alt="" src="${from}${f.src.split("/").map(encodeURIComponent).join("/")}"><span>${esc(page === "quality" ? "Masks" : page.includes("dps") ? "DPS RGB" : page.includes("machi") ? "MACHI RGB" : f.title)}</span></a>`).join("")}</div>` : "";
}
async function overview(el, c, dataset, made, from, base) {
  el.innerHTML = `<div class="capture"><div>
    <section class="latest" aria-label="Map">${mapBox("", [SITES_TOO, false], { selects: `<span class="pair ovmode" role="group" aria-label="Map or picture"><button type="button" data-ovmode="map" title="The capture on the map">Map</button><button type="button" data-ovmode="pic" title="The picture alone: zoom in to its pixels, north up or as recorded">Picture</button></span><select id="product" aria-label="What the picture shows" title="What the picture shows"></select>${rgbControls(["outline", "one"])}`, over: `<div class="lpic" hidden></div>` })}</section>
    </div>
    <div class="about"><h3 class="row">About${state.may === "view" ? "" : `<button type="button" id="aboutcsv" class="csvbtn" title="These facts, the numbers under them and the processing provenance as one CSV file">CSV</button>`}</h3>${facts(c)}${c.processed ? "" : `<p class="mute">Not processed.${mayRequest() || mayProcess() ? ` <a href="#/request/processing/${encodeURIComponent(c.name)}">${mayProcess() ? "Process it" : "Request processing"}</a>` : ""}</p>`}</div></div>
    ${quickFacts(c)}
    ${made || !c.processed ? "" : "<p class='mute'>The analysis of this capture (spectra, masks, maps) has not been made yet.</p>"}${previews(c, dataset, made, from, base)}`;
  { const L = $(".capture .latest"), bar = $(".lbar", L), sel = $(".lselects", bar), row = document.createElement("div"), mt = document.createElement("span"), pt = document.createElement("span");   // one layout for both: Map | Picture, the product, Wide; under it the tools of the one shown
    row.className = "lbar lrow2"; mt.className = "maptools"; pt.className = "pictools"; bar.after(row); bar.prepend($(".ovmode", sel), $("#product", sel)); const opts = document.createElement("details"); opts.className = "barmenu optmenu"; opts.innerHTML = `<summary>Map options</summary><div class="optsecs"></div>`;   /* the map's five menus in one: the base map and recentring are buttons on the map */
    $(".optsecs", opts).append(...[$(".showmenu", bar), $(".gotomenu", bar)].filter(Boolean)); mt.append(...sel.childNodes, opts); row.append(mt, pt); sel.remove(); }
  { const b = $("#aboutcsv"); if (b) b.onclick = () => aboutCsv(c); }
  if (c.lon == null) { $(".latest").hidden = true; return; }
  const map = makeMap($(".map"), { day: true }); await ready(map); if (!document.body.contains(map.getContainer())) return;
  const shown = rgbOverlay(map, dataset, rgbStart()); wireRgb(shown); let picNow = null, viewer = null; const pixels = pixelTools(map, shown, $(".maplegend"), dataset);
  // Map or Picture: the picture of the product chosen, alone, to zoom into (north up or as recorded)
  const pics = k => hasPicture(c, k) ? [{ title: "North up", src: pictureUrl(c, k, dataset, true), note: `${productLabel(k)}: reprojected to Web Mercator, north up` }, ...(mapOnly && k !== "l1c" ? [] : [{ title: "As recorded", src: pictureUrl(c, k, dataset, false), note: `${productLabel(k)}: the swath as the instrument recorded it, in no map projection` }])] : null;
  const mode = m => { const pic = m === "pic" && !!pics(picNow || "l1c"); try { localStorage.setItem("hypso.ovmode", JSON.stringify(pic ? "pic" : "map")); } catch { /* */ }
    document.querySelectorAll("[data-ovmode]").forEach(b => b.setAttribute("aria-pressed", String((b.dataset.ovmode === "pic") === pic))); $(".lpic").hidden = !pic; $(".capture .latest").classList.toggle("picmode", pic);   /* the map's own controls hidden meanwhile */
    if (pic) { const l = pics(picNow); if (viewer) viewer.set(l); else viewer = picViewer(l, 0, "", $(".lpic"), $(".capture .pictools")); } };
  document.querySelectorAll("[data-ovmode]").forEach(b => b.onclick = () => mode(b.dataset.ovmode));
  const use = k => { picNow = k; shown.reset(); shown.picture = k === "l1c" ? null : x => pictureUrl(x, k, dataset); pixels(k); shown.draw(); if (!$(".lpic").hidden) mode("pic"); };
  const first = hasPicture(c, productNow()) ? productNow() : "l1c"; $("#product").innerHTML = productOptions(first, [c]).replace(/ \(\d+\)<\/option>/g, "</option>"); $("#product").onchange = e => { try { localStorage.setItem("hypso.product", JSON.stringify(e.target.value)); } catch { /* */ } use(e.target.value); }; use(first); shown.set({ chosen: c }); const b = bounds([c]); if (!b.isEmpty()) map.fitBounds(b, { padding: 50, maxZoom: 9, animate: false });
  wireGlobe($("#lglobe"), () => map); wireWide($(".capture"), () => map, () => { if (!b.isEmpty()) map.fitBounds(b, { padding: 40, maxZoom: 9, animate: false }); });
  if (!b.isEmpty()) centreButton(map, b);
  wireBase(map); wireShow($(".latest"), null, () => map); wireGoto($(".latest"), map); showSites(map);
  mode(read("ovmode", "map"));
}

/* the capture overview as a CSV of [part, name, value]: the About table and the numbers shown on the page, then every
   provenance field kept for it (portal.provenance), and when, by what and in which release each file was made */
function aboutCsv(c) {
  const rows = [["Part", "Name", "Value"]], text = e => e.innerText.replace(/\s*\n\s*/g, "; ").trim();
  document.querySelectorAll(".capture .about table tr").forEach(tr => { const th = $("th", tr), td = $("td", tr); if (th && td && text(th) !== "Centre") rows.push(["About", text(th), text(td)]); else if (td) rows.push(["About", "Centre latitude", c.lat], ["About", "Centre longitude", c.lon]); });   /* numbers, not "-34.8, 138.2" (which a spreadsheet would read as a formula) */
  document.querySelectorAll(".capture .stat").forEach(d => { const v = $("b", d), n = $("span", d); if (v && n) rows.push(["Numbers", text(n), text(v)]); });
  document.querySelectorAll(".capture .verdict").forEach(d => { const t = $("b", d), v = $("span", d); if (t && v) rows.push(["Quality", text(t), text(v)]); });
  const p = state.prov.captures[c.name] || {};
  const all = v => Array.isArray(v) ? v.join(", ") : v;
  for (const [k, v] of Object.entries(p.values || {})) rows.push(["Provenance", state.prov.fields[k] || k, all(v)]);
  for (const [part, key] of [["File made (UTC)", "files"], ["File made by", "tools"], ["File release", "releases"]]) for (const [f, v] of Object.entries(p[key] || {})) rows.push([part, f, all(v)]);
  saveText(`${fileName(c.name)}_overview.csv`, csvText(rows));
}

// ---------------------------------------------------------------- the analysis of a capture
function reportBase(c, dataset) {
  const h = holder(c, dataset);
  return h && state.reports.has(`${h.dataset}/${c.name}`) ? `reports/${encodeURIComponent(h.dataset)}/${encodeURIComponent(c.name)}/` : "";
}
const cells = (row, tag) => row.map(v => `<${tag}${typeof v === "number" ? ' class="n"' : ""}>${esc(typeof v === "number" && !Number.isInteger(v) ? +v.toPrecision(5) : Array.isArray(v) ? v.join(", ") : v)}</${tag}>`).join("");
const table = (rows, head) => `<div class="scroll"><table>${head ? `<thead><tr>${cells(head, "th")}</tr></thead>` : ""}<tbody>${rows.map(r => `<tr>${cells(r, "td")}</tr>`).join("")}</tbody></table></div>`;
// lines such as "34.0° Solar Zenith" or "423 m GSD" are numbers with their names: shown as blocks
const NUMBER = /^([-+]?[\d.,]+(?:e[-+]?\d+)?\s?(?:°|%|km²|km|m|ms|s|nm|px|MB|GB)?)\s+([A-Z][A-Za-z0-9 ()/-]{1,40})$/;
const STAT_NAMES = { "Solar Zenith": "Sun zenith", "Sensor Zenith": "View zenith", GSD: "Ground sampling distance", Area: "Area" };
function blocksHtml(blocks, sheets, name = "table") {
  let out = "", run = [], h = ""; const end = () => { if (run.length) out += `<div class="stats">${run.map(([v, n]) => `<div class="stat"><b>${esc(v.replace(/^[\d.]+/, x => +x >= 1000 ? (+x).toLocaleString("en", { maximumFractionDigits: 0 }) : x))}</b><span>${esc(STAT_NAMES[n] || n)}</span></div>`).join("")}</div>`; run = []; };
  for (const b of blocks) { const m = b.type === "text" && NUMBER.exec(b.text.trim()); if (m) run.push([m[1], m[2]]); else { end(); if (b.type === "heading") h = b.text; out += block(sheets, `${name} ${h}`)(b); } } end(); return out;
}
const block = (sheets, name = "table") => b => b.type === "heading" ? `<h3>${esc(b.text)}</h3>` : b.type === "pre" ? `<pre>${esc(b.text)}</pre>` : b.type === "table" ? sheets.mark(b.rows[0], b.rows.slice(1), { name }) : `<p>${esc(b.text)}</p>`;
const productName = p => p.replace(/^l1/, "L1").replace(/^l2a_(\w+?)_(\w+)$/, (_, q, m) => `L2A ${q.toUpperCase()} ${METHODS[m] || m}`).replace(/^(aux|bgc|iop)_(\w+)$/, (_, q, m) => `${q === "aux" ? "L2A" : "L2B"} ${q.toUpperCase()} ${METHODS[m] || m}`).replace(/^L1(.)$/, (_, l) => "L1" + l.toUpperCase());
function showSection(el, s, from) {
  const sheets = sheetPlaces(), cap = decodeURIComponent(from.split("/").filter(Boolean).pop() || ""), named = t => `${cap} ${s.id || ""} ${t}`;
  const charts = s.figures.filter(f => f.chart), pics = s.figures.filter(f => f.src), src = f => from + f.split("/").map(encodeURIComponent).join("/");
  const m = s.masks, kinds = m ? [["clear_water", "Water"], ["land", "Land"], ["cloud", "Cloud"], ["saturated", "Saturated"], ["corrupted", "Corrupted"], ["flagged", "Flagged in all"]].filter(([k]) => m[k + "_pixels"] != null) : [];
  el.innerHTML = `<div class="section">
    ${kinds.length ? `<h3>Pixels</h3>${sheets.mark(["Pixels of", "Pixels", "Share (%)"], kinds.map(([k, t]) => [t, m[k + "_pixels"], +m[k + "_percent"].toFixed(1)]), { name: named("pixels") })}` : ""}
    ${charts.length ? `<div class="charts">${charts.map((f, k) => `<figure><figcaption><b>${esc(f.title)}</b>${f.csv ? ` <a href="${src(f.csv)}" download>CSV</a>` : ""}</figcaption><div class="chart" data-k="${k}"></div></figure>`).join("")}</div>` : ""}
    ${pics.length ? `<div class="row figbar">${zoomButton()}</div><div class="figures">${pics.map(f => `<figure><a href="${src(f.src)}" target="_blank" rel="noopener"><img loading="lazy" alt="${esc(f.title)}" src="${src(f.src)}"></a><figcaption><b>${esc(f.title)}</b>${f.text ? `<br>${esc(f.text)}` : ""}</figcaption></figure>`).join("")}</div>` : ""}
    ${blocksHtml(s.blocks || [], sheets, named(""))}
    ${(s.flags || []).length ? `<h3>Flags</h3>${s.flags.map(t => `<details><summary>${esc(productName(t.product))}, ${t.kind === "pixel" ? "pixel flags" : "OC-SMART flags"}</summary>${sheets.mark(t.columns, t.rows.map(r => r.map(v => typeof v === "number" && !Number.isInteger(v) ? +v.toFixed(3) : v)), { name: named(`${t.product} ${t.kind} flags`) })}</details>`).join("")}` : ""}
    ${(s.products || []).length ? `<h3>Products</h3>${s.products.map(p => `<details><summary>${esc(productName(p.product))}</summary><h4>Attributes</h4>${sheets.mark(["Attribute", "Value"], p.attributes, { name: named(p.product + " attributes") })}<h4>Variables</h4>${sheets.mark(VARIABLE_HEAD, variableRows(p.variables), { name: named(p.product + " variables"), group: 0, wrap: [6] })}</details>`).join("")}` : ""}</div>`;
  el.querySelectorAll(".chart").forEach(d => lineChart(d, charts[d.dataset.k].chart)); sheets.fill(el);
  if (sheets.list.length > 1 && state.may !== "view") { const bar = document.createElement("div"), b = document.createElement("button"); bar.className = "row sheetbar allcsv"; b.type = "button"; b.className = "csvbtn"; b.textContent = `All ${sheets.list.length} tables (CSV)`; b.title = "Every table of this page in one CSV file, each under its name"; bar.append(b); $(".section", el).prepend(bar);
    b.onclick = () => saveText(`${fileName(named("tables"))}.csv`, sheetsCsv(sheets.list, cap)); }
}
const LINES = ["--line1", "--line2", "--line3", "--line4", "--line5", "--line6"];
function lineChart(el, { x, y, lines: given }) {      // lines with axes, and the values under the pointer
  const lines = given.filter(l => l.y.some(v => v != null));
  const W = 560, H = 290, L = 62, R = 12, T = 10, B = 42, pts = lines.map(l => l.x.map((v, i) => [v, l.y[i]]).filter(p => p[0] != null && p[1] != null && isFinite(p[1])));
  const all = pts.flat(); if (!all.length) { el.innerHTML = "<p class='mute'>No valid values.</p>"; return; }
  const ext = k => all.reduce(([a, b], p) => [Math.min(a, p[k]), Math.max(b, p[k])], [Infinity, -Infinity]);
  const [x0, x1] = ext(0); let [y0, y1] = ext(1); if (y0 > 0 && y0 < y1 * 0.5) y0 = 0; if (y0 === y1) { y0 -= Math.abs(y0) || 1; y1 += Math.abs(y1) || 1; }
  const ticks = (a, b, n) => { const raw = (b - a) / n || 1, p = 10 ** Math.floor(Math.log10(raw)), step = [1, 2, 5, 10].map(m => m * p).find(v => v >= raw), out = []; for (let v = Math.ceil(a / step) * step; v <= b + step * 1e-6; v += step) out.push(+v.toPrecision(10)); return out; };
  const X = v => L + (v - x0) / (x1 - x0 || 1) * (W - L - R), Y = v => H - B - (v - y0) / (y1 - y0) * (H - T - B), num = v => Math.abs(v) >= 0.001 || v === 0 ? +v.toPrecision(4) : v.toExponential(2);
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(lines.map(l => l.name).join(", "))} against ${esc(x)}">
    ${ticks(y0, y1, 5).map(v => `<line class="grid" x1="${L}" x2="${W - R}" y1="${Y(v)}" y2="${Y(v)}"/><text x="${L - 6}" y="${Y(v) + 4}" text-anchor="end">${num(v)}</text>`).join("")}
    ${ticks(x0, x1, 7).map(v => `<text x="${X(v)}" y="${H - B + 17}" text-anchor="middle">${num(v)}</text>`).join("")}
    <text x="${(L + W - R) / 2}" y="${H - 6}" text-anchor="middle">${esc(x)}</text><text transform="translate(13 ${(T + H - B) / 2}) rotate(-90)" text-anchor="middle">${esc(y)}</text>
    ${pts.map((p, k) => `<path d="${p.map((v, i) => (i ? "L" : "M") + X(v[0]).toFixed(1) + " " + Y(v[1]).toFixed(1)).join("")}" style="stroke:var(${LINES[k % LINES.length]})"/>`).join("")}<line class="at" y1="${T}" y2="${H - B}" style="display:none"/></svg>
    <div class="legend">${lines.map((l, k) => `<span><i style="background:var(${LINES[k % LINES.length]})"></i>${esc(l.name)} <b></b></span>`).join("")}<span class="mute where"></span></div>`;
  const svg = $("svg", el), bar = $(".at", el), out = el.querySelectorAll(".legend b");
  svg.onpointermove = e => {
    const r = svg.getBoundingClientRect(), v = x0 + ((e.clientX - r.left) / r.width * W - L) / (W - L - R) * (x1 - x0);
    const near = pts.map(p => p.reduce((a, q) => Math.abs(q[0] - v) < Math.abs(a[0] - v) ? q : a, p[0] || [v, NaN])), at = near.find(q => isFinite(q[1]));
    if (!at) return; bar.style.display = ""; bar.setAttribute("x1", X(at[0])); bar.setAttribute("x2", X(at[0]));
    near.forEach((q, k) => out[k].textContent = isFinite(q[1]) ? num(q[1]) : ""); $(".where", el).textContent = `${+at[0].toFixed(1)} ${x.includes("nm") ? "nm" : ""}`;
  };
  svg.onpointerleave = () => { bar.style.display = "none"; out.forEach(b => b.textContent = ""); $(".where", el).textContent = ""; };
}

// ---------------------------------------------------------------- accounts
const demo = window.hypsoDemo;               // a static copy with simulated accounts (demo/demo.js); never in the real portal
const viewOnly = !!document.querySelector('meta[name="hypso-view"]'), SITE = viewOnly ? "HYPSO Viewer" : "HYPSO Data Portal";   /* the view-only copy is called HYPSO Viewer */         // a static copy only for looking (python -m portal.demo --view-only): no accounts, basket, requests or downloads
const VIEW_ONLY = "HYPSO Viewer is for viewing only: a copy of the HYPSO Data Portal without accounts, orders or downloads.";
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
async function api(action, data) {
  if (demo) return demo.api(action, data);
  if (viewOnly) return viewApi(action, data);
  const r = await fetch("api/" + action, data ? { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(data) } : {});
  const out = await r.json().catch(() => ({ error: `${r.status}` })); if (!r.ok) throw Object.assign(Error(out.error || r.status), { over: !!out.over }); return out;
}
let lastUnread = -1;
async function tellBrowser() {               // a notice of the browser, when the person has switched that on (Inbox)
  if (!read("notices", false) || !("Notification" in window) || Notification.permission !== "granted") return;
  const m = (await api("inbox").catch(() => [])).find(x => !x.read); if (!m) return;
  const note = new Notification("HYPSO Data Portal", { body: m.text, tag: "hypso-" + m.id }); note.onclick = () => { window.focus(); location.hash = "#/inbox"; note.close(); };
}
async function inboxPage() {
  if (!state.user) return signIn();
  const at = location.hash, list = await api("inbox"); if (location.hash !== at) return;
  const can = "Notification" in window, on = can && read("notices", false) && Notification.permission === "granted", unread = list.filter(m => !m.read).length;
  page.innerHTML = `<div class="home info"><h1>Inbox</h1><div class="row"><span class="mute">${unread} unread of ${list.length}</span><span class="row"><button id="allread" ${unread ? "" : "disabled"}>Mark all read</button><button id="clean" ${list.some(m => m.read) ? "" : "disabled"}>Delete read</button>${can ? `<label class="check small"><input type="checkbox" id="notices" ${on ? "checked" : ""}> Notify me in this browser, while the portal is open</label>` : ""}</span></div><p class="problem" role="alert"></p>
    ${list.length ? `<ul class="mails">${list.map(m => `<li class="${m.read ? "" : "unread"}"><a href="${esc(m.link || "#/inbox")}" data-open="${m.id}"><span>${esc(m.text)}</span><small class="mute">${esc(new Date(m.time * 1000).toISOString().slice(0, 16).replace("T", " "))} UTC, ${esc(ago(m.time))}</small></a>${m.read ? "" : `<button type="button" class="small" data-read="${m.id}">Mark read</button>`}<button type="button" class="x" data-del="${m.id}" aria-label="Delete">×</button></li>`).join("")}</ul>` : "<p class='mute'>Nothing yet. News about your requests, and new requests if you decide on them, come here.</p>"}</div>`;
  document.title = `Inbox - ${SITE}`;
  const act = async (a, d) => { try { await api("inbox/" + a, d); await whoAmI(); inboxPage(); } catch (e) { $(".problem").textContent = e.message; } };
  $("#allread").onclick = () => act("read", {}); $("#clean").onclick = () => act("delete", {});
  page.querySelectorAll("[data-read]").forEach(b => b.onclick = () => act("read", { id: +b.dataset.read })); page.querySelectorAll("[data-del]").forEach(b => b.onclick = () => act("delete", { id: +b.dataset.del }));
  page.querySelectorAll("[data-open]").forEach(b => b.onclick = () => { api("inbox/read", { id: +b.dataset.open }).then(whoAmI).catch(() => {}); });
  if (can) $("#notices").onchange = async e => { let ok = e.target.checked; if (ok) ok = (await Notification.requestPermission()) === "granted"; if (e.target.checked && !ok) $(".problem").textContent = "The browser does not allow notices for this site."; e.target.checked = ok; try { localStorage.setItem("hypso.notices", JSON.stringify(ok)); } catch { /* */ } };
}
// the page's own files changed on the server since this page was loaded: offer to reload (also checked every 5 minutes)
let siteLoaded = null;
const siteCheck = me => { const v = me?.site; if (!v) return; if (siteLoaded === null) { siteLoaded = v; return; } if (v === siteLoaded || $("#siteupdate")) return;
  const bar = document.createElement("div"); bar.id = "siteupdate"; bar.setAttribute("role", "status"); bar.innerHTML = `The portal was updated. <button type="button" class="small primary">Reload</button>`; $("button", bar).onclick = () => location.reload(); document.body.prepend(bar); };
const siteRecheck = () => { if (document.visibilityState === "visible") api("me").then(siteCheck).catch(() => {}); };
setInterval(siteRecheck, 5 * 60 * 1000); document.addEventListener("visibilitychange", siteRecheck);
async function whoAmI() {
  const before = state.user?.name;
  const me = await api("me").catch(() => null); state.user = me && me.user; state.required = !!(me && me.required); state.may = me?.may || "order"; state.limits = me?.limits || {}; state.demo = !!me?.demo; state.asking = !!me?.asking; state.emailSignin = me?.email_signin || []; state.mail = !!me?.mail; state.scripts = me ? !!me.scripts : true; state.metered = !!me?.metered; document.body.classList.toggle("no-order", state.may !== "order"); document.body.classList.toggle("no-download", state.may === "view");
  siteCheck(me);
  { let bar = $("#sitebanner"); if (me?.banner) { if (!bar) { bar = document.createElement("div"); bar.id = "sitebanner"; bar.setAttribute("role", "note"); const h = document.querySelector("body > header"); if (h) h.after(bar); else page.before(bar); } bar.textContent = me.banner; } else bar?.remove(); }
  { let bar = $("#needmail"); if (me?.needs_email) { if (!bar) { bar = document.createElement("div"); bar.id = "needmail"; bar.setAttribute("role", "status"); page.before(bar); } bar.innerHTML = `Your account needs an e-mail address: every account except an admin's is linked to one. <a href="#/account/settings">Add it in Account, Settings</a>`; } else bar?.remove(); }
  document.body.classList.toggle("is-admin", state.user?.role === "admin"); document.body.classList.toggle("view-only", viewOnly); if (viewOnly) { const b = $(".brand"); if (b) b.textContent = SITE; } const a = $("#account"); a.hidden = !me || viewOnly; a.textContent = state.user ? state.user.name : "Sign in"; userMenu();
  const box = $("#inbox"), n = state.user?.inbox || 0; box.hidden = !state.user; box.innerHTML = `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.5-6"/></svg>${n ? `<span class="badge bell">${n}</span>` : ""}`; box.setAttribute("aria-label", `Inbox, ${n} unread`); box.title = box.getAttribute("aria-label");
  if (n > lastUnread && lastUnread >= 0) tellBrowser(n); lastUnread = state.user ? n : -1;
  const sets = before !== state.user?.name || !state.setsLoaded;      /* the three at once */
  if (sets) state.setsLoaded = true;
  await Promise.all([sets ? loadSets() : null, rates.who !== state.user?.name || !rates.ready ? loadRates(true) : null, hides.who !== state.user?.name || !hides.ready ? loadHides(true) : null]);
}
setInterval(() => { if (state.user && !document.hidden) whoAmI(); }, 60000);      // new requests and answers show within a minute
const formBox = (title, fields, button, note = "") => `<div class="home account"><h1>${title}</h1>${note}<form>${fields.map(([n, t, type, auto]) => `<label for="${n}">${t}</label><input id="${n}" name="${n}" type="${type}" autocomplete="${auto}" required ${auto === "new-password" ? 'minlength="10" maxlength="200"' : ""}>`).join("")}<p class="problem" role="alert"></p><button class="primary">${button}</button></form></div>`;
function onForm(el, action) {
  el.onsubmit = async e => { e.preventDefault(); const b = $("button", el); b.disabled = true; const p = $(".problem", el); p.textContent = ""; p.classList.remove("ok"); try { await action(Object.fromEntries(new FormData(el)), e.submitter); } catch (err) { p.classList.remove("ok"); p.textContent = err.message; } finally { b.disabled = false; } };
}
function signIn() {
  if (state.demo) { page.innerHTML = `<div class="home"><h1>Who are you?</h1><p>This is a demo: the accounts are simulated, with made-up people and no passwords. What you do is kept in this browser only.</p><div class="cards">${demo.PEOPLE.map(([k, t, x]) => `<button type="button" class="card who" data-who="${k}"><h3>${esc(t)}</h3><p>${esc(x)}</p></button>`).join("")}</div></div>`; page.querySelectorAll("[data-who]").forEach(b => b.onclick = async () => { demo.become(b.dataset.who); await whoAmI(); location.hash === "#/account" ? route() : location.hash = b.dataset.who === "visitor" ? "#/" : "#/account"; }); return; }
  const ends = state.emailSignin.map(d => "@" + d), forgot = state.mail ? ' <a href="#/forgot">Forgot your password?</a>' : "";
  if (ends.length) {             /* signing in by a mailed link (portal.serve --email-signin): no password; names and passwords stay for the others */
    page.innerHTML = `<div class="home account"><h1>Sign in</h1><p class="mute">With your ${ends.map(esc).join(" or ")} address: a link to sign in comes by e-mail. The first time, it makes your account. No password.</p>
      <form id="byemail"><label for="se">E-mail address</label><input id="se" name="email" type="email" autocomplete="email" required maxlength="254" placeholder="name${esc(ends[0])}"><p class="problem" role="alert"></p><button class="primary">Send me a link</button></form>
      <details class="fold"><summary>Sign in with a name and password</summary><form id="bypw"><label for="name">Name</label><input id="name" name="name" autocomplete="username" required><label for="password">Password</label><input id="password" name="password" type="password" autocomplete="current-password" required><p class="problem" role="alert"></p><button>Sign in</button></form><p class="mute small">For accounts made by an admin.${forgot}</p></details></div>`;
    onForm($("#byemail"), async f => { await api("signin/ask", f); $("#byemail").outerHTML = `<p><b>Check your inbox.</b> A link was sent to ${esc(f.email)}; it works for 30 minutes. Nothing there? Look in the spam folder, or <a href="#/account" data-reload>try again</a>.</p>`; $("[data-reload]").onclick = () => location.reload(); });
  } else page.innerHTML = formBox("Sign in", [["name", "Name", "text", "username"], ["password", "Password", "password", "current-password"]], "Sign in", `<p class="mute">${state.asking ? 'No account yet? <a href="#/ask">Request one</a>.' : "Accounts are by invitation."} Without one you can still look around, where the portal allows it.${forgot}</p>`);
  onForm($("#bypw") || $("form"), async f => { const locked = state.required; await api("login", f); await whoAmI(); if (locked) return location.reload(); location.hash = "#/account"; route(); });
}
// asking for an account, or with one for a higher role; admins answer (Administration,Accounts) and can switch this off
// what an account may do is its permissions only; admin gives everything. Boxes to tick them, and the ticked ones of a form
// the user's own permissions on Account settings: only those held, so management rights one lacks are not listed
const myPermissions = u => { const have = permsOf(u); if (have.includes("admin")) return `<p>You are an <b>admin</b>: you may do everything on the portal, including managing accounts.</p>`;
  return `${have.length ? `<ul class="myperms">${have.map(k => `<li><b>${esc(PERMISSION_NAMES[k] || k)}</b>${PERMISSION_HELP[k] && PERMISSION_HELP[k] !== PERMISSION_NAMES[k] ? `<span class="mute">: ${esc(PERMISSION_HELP[k])}</span>` : ""}</li>`).join("")}</ul>` : `<p>None yet.</p>`}${state.asking ? `<p class="small"><a href="#/ask">Request permissions</a></p>` : ""}`; };
const kindOf = u => !u ? "" : u.role === "admin" ? "admin" : "user";
/* an account's permissions (Administration,Accounts): ticking changes nothing until Save; admin ticked greys the others (it
   gives everything); a warning for making an admin and for starting processing */
const wirePermEdit = (tr, u, save) => { const box = $(".permedit", tr); if (!box) return; const sv = $("[data-permsave]", box), un = $("[data-permundo]", box), note = $("[data-permnote]", box); if (!sv) return;
  const before = new Set(permsOf(u)), now = () => new Set([...box.querySelectorAll("input[name=uperm]:checked")].map(i => i.value));
  const show = () => { const n = now(), admin = n.has("admin"); box.querySelectorAll(".pgroup:not(.padmin) input").forEach(i => { i.disabled = admin; });
    const added = [...n].filter(k => !before.has(k)), gone = [...before].filter(k => !n.has(k)), changed = added.length + gone.length > 0;
    sv.disabled = un.disabled = !changed; note.textContent = changed ? [added.length ? "adds " + added.map(k => PERMISSION_NAMES[k] || k).join(", ") : "", gone.length ? "removes " + gone.map(k => PERMISSION_NAMES[k] || k).join(", ") : ""].filter(Boolean).join("; ") : ""; };
  box.querySelectorAll("input[name=uperm]").forEach(i => i.onchange = show); show();
  un.onclick = () => { box.querySelectorAll("input[name=uperm]").forEach(i => { i.checked = before.has(i.value); }); show(); const pick = $(".permpick", box); if (pick && $("[data-preset]", pick)) presetMark(pick); };
  sv.onclick = () => { const n = now(), added = [...n].filter(k => !before.has(k));
    if (added.includes("admin") && !confirm(`Make ${u.name} an admin?\n\nAdmins can do everything: accounts, all requests, logs, settings.`)) return;
    if (added.includes("start_processing") && !n.has("admin") && !confirm(`Let ${u.name} start processing?\n\nIt takes hours of the machine that others use too.`)) return;
    save(n.has("admin") ? ["admin", ...[...n].filter(k => k !== "admin" && before.has(k))] : [...n]); }; };
/* permissions grouped by what they are for, as toggle chips (a checkbox each, styled); admin alone, above the others */
const PERM_GROUPS = [["Data", ["view", "download", "order", "servers"]], ["Processing", ["request", "process", "process_now", "choose_setup", "reprocess", "experimental"]], ["Approving", ["approve_processing", "approve_target", "start_processing"]],
  ["Datasets and front page", ["datasets", "publish", "feature"]], ["Running the portal", ["queue", "setups"]]];
const permChip = (k, on, name, attrs = "") => `<label class="pchip" title="${esc(PERMISSION_HELP[k] || "")}"><input type="checkbox" name="${name}" value="${k}" ${on ? "checked" : ""} ${attrs}><span>${esc(PERMISSION_NAMES[k] || k)}</span></label>`;
/* presets for who gives permissions (the user, 2026-12-07): each one sets the Data, Processing, Approving and Running groups
   (and takes admin away); Datasets and front page, and experimental slots, stay as they are. Nothing is saved until Save. */
const PERM_PRESETS = [["Data user", ["view", "download", "order"], "look at captures, download files, order several at once"],
  ["Requester", ["view", "download", "order", "request"], "and ask for processing and targets; a person approves each request"],
  ["Processor", ["view", "download", "order", "request", "process", "choose_setup"], "and put processing straight into the queue, without approval (within the processing allocation; beyond it, it becomes a request), with a setup of their choice"],
  ["Approver", ["view", "download", "order", "request", "process", "choose_setup", "process_now", "approve_processing", "approve_target", "start_processing"], "a processor who also approves and starts others' requests and may run at once (Urgent)"],
  ["Operator", ["view", "download", "order", "request", "process", "choose_setup", "process_now", "approve_processing", "approve_target", "start_processing", "reprocess", "queue", "setups"], "everything about processing: also reprocessing, managing the queue and the processing setups"]];
const PRESET_KEYS = new Set(PERM_PRESETS.at(-1)[1]);
const presetRow = (keys, on) => { const now = new Set(on.filter(k => PRESET_KEYS.has(k) || k === "admin"));
  return `<div class="ppresets"><span class="pgname">Presets</span><span class="pgchips">${PERM_PRESETS.filter(([, ks]) => ks.every(k => keys.includes(k))).map(([t, ks, help]) => `<button type="button" class="small ${ks.length === now.size && ks.every(k => now.has(k)) ? "on" : ""}" data-preset="${esc(ks.join(" "))}" title="${esc(help)}">${esc(t)}</button>`).join("")}</span><span class="mute small pphelp">Sets data, processing, approving and running the portal; datasets and server links stay. Nothing changes until it is saved or sent.</span></div>`; };
const presetMark = pick => { const on = new Set([...pick.querySelectorAll("input[type=checkbox]:checked")].map(i => i.value).filter(k => PRESET_KEYS.has(k) || k === "admin"));
  pick.querySelectorAll("[data-preset]").forEach(b => { const ks = b.dataset.preset.split(" "); b.classList.toggle("on", ks.length === on.size && ks.every(k => on.has(k))); }); };
document.addEventListener("click", e => { const b = e.target.closest?.("[data-preset]"); if (!b) return; const pick = b.closest(".permpick"), ks = new Set(b.dataset.preset.split(" "));
  pick.querySelectorAll("input[type=checkbox]").forEach(i => { if (!(PRESET_KEYS.has(i.value) || i.value === "admin") || i.disabled && i.value !== "admin") return; const want = ks.has(i.value); if (i.checked !== want) { i.checked = want; i.dispatchEvent(new Event("change", { bubbles: true })); } });
  presetMark(pick); });
document.addEventListener("change", e => { const pick = e.target.closest?.(".permpick"); if (pick && pick.querySelector("[data-preset]")) presetMark(pick); });
const permBoxes = (keys, on = [], name = "perm", attrs = "", presets = false) => { const set = new Set(keys), seen = new Set(PERM_GROUPS.flatMap(([, ks]) => ks));
  const groups = PERM_GROUPS.map(([g, ks]) => [g, ks.filter(k => set.has(k))]).concat([["Other", keys.filter(k => k !== "admin" && !seen.has(k))]]).filter(([, ks]) => ks.length);
  return `<div class="permpick">${presets ? presetRow(keys, on) : ""}${set.has("admin") ?`<div class="pgroup padmin">${permChip("admin", on.includes("admin"), name, attrs)}<span class="mute small">everything, the management of accounts too</span></div>` : ""}${groups.map(([g, ks]) => `<div class="pgroup"><span class="pgname">${g}</span><span class="pgchips">${ks.map(k => permChip(k, on.includes(k), name, attrs)).join("")}</span></div>`).join("")}</div>`; };
const ticked = (el, name = "perm") => [...el.querySelectorAll(`[name=${name}]:checked`)].map(x => x.value);
function askPage() {
  const u = state.user, head = u ? "Request permissions" : "Request an account", have = u ? u.permissions : [], open = Object.keys(PERMISSION_NAMES).filter(k => k !== "admin" && !have.includes(k));
  document.title = `${head} - ${SITE}`;
  if (!state.asking || !open.length) { page.innerHTML = `<div class="home account"><h1>${head}</h1><p>${open.length ? `This cannot be requested here. Please see <a href="#/contact">Contact</a>.` : "Your account has every permission that can be requested here."}</p></div>`; return; }
  page.innerHTML = `<div class="home account"><h1>${head}</h1><p class="mute">${u ? `The answer comes to your <a href="#/inbox">Inbox</a>.` : state.mail ? "An admin reads this. If it is approved, a link to choose your password comes to the e-mail address you give." : "An admin reads this and writes to you with a link to choose your password. The portal itself sends no e-mail."}</p><form id="ask">
    ${u ? `<p class="small">You may now: ${have.map(k => esc(PERMISSION_NAMES[k] || k)).join(", ") || "nothing yet"}.</p>` : ""}
    ${u ? `<span class="fieldname">Also wanted</span>${permBoxes(open, [])}` : ""}
    ${u ? "" : `<label for="a-full">Full name</label><input id="a-full" name="full_name" required maxlength="100" autocomplete="name"><label for="a-aff">Affiliation</label><input id="a-aff" name="affiliation" maxlength="150" autocomplete="organization"><label for="a-mail">E-mail</label><input id="a-mail" name="contact_email" type="email" required maxlength="254" autocomplete="email"><label for="a-name">Name to sign in with (A-Z a-z 0-9 . _ -)</label><input id="a-name" name="name" required minlength="2" maxlength="32" pattern="[A-Za-z0-9][A-Za-z0-9._\\-]{1,31}" autocomplete="username" autocapitalize="none">`}
    <label for="a-why">What you want to do with it</label><textarea id="a-why" name="reason" rows="4" required maxlength="1000"></textarea>
    ${u ? "" : `<div class="away" aria-hidden="true"><label for="a-web">Leave this empty</label><input id="a-web" name="website" tabindex="-1" autocomplete="off"></div><p class="mute small">Seen by the portal's admins only, and deleted when answered or after 90 days. If you get an account, name, affiliation and e-mail go into your profile, which you can change. <a href="#/privacy">Privacy</a></p>`}
    <p class="problem" role="alert"></p><button class="primary">Send</button></form></div>`;
  onForm($("#ask"), async f => { const permissions = u ? ticked($("#ask")) : ["view", "download"].filter(k => open.includes(k)); if (!permissions.length) throw Error("tick at least one permission"); delete f.perm; await api("ask_account", { ...f, permissions }); page.innerHTML = `<div class="home account"><h1>Sent</h1><p>${u ? "The answer comes to your Inbox." : state.mail ? "If it is approved, a link comes to the e-mail address you gave." : "An admin will write to the e-mail address you gave."}</p><p><a href="#/">Home</a></p></div>`; if (u) whoAmI(); });
}
// the pages of the mailed links: a new password, an address confirmed, signed in; and asking for a new password
function forgotPage() {
  page.innerHTML = `<div class="home account"><h1>Forgot your password?</h1><p class="mute">A link to choose a new one goes to the e-mail address confirmed in your account. Without one, please ask an admin (<a href="#/contact">Contact</a>).</p><form><label for="who">Your name or e-mail address</label><input id="who" name="who" autocomplete="username" required maxlength="254"><p class="problem" role="alert"></p><button class="primary">Send the link</button></form></div>`;
  onForm($("form"), async f => { await api("forgot", f); $("form").outerHTML = "<p><b>If an account with a confirmed address matches, the link is on its way.</b> It works for two hours.</p>"; });
}
function resetPage(token) {
  page.innerHTML = formBox("A new password", [["password", "New password (10 characters or more)", "password", "new-password"], ["again", "Once more", "password", "new-password"]], "Set password and sign in", "<p class='mute'>Your other sessions are signed out.</p>");
  onForm($("form"), async f => { if (f.password !== f.again) throw Error("the two differ"); await api("reset", { token, password: f.password }); history.replaceState(null, "", "#/account"); if (state.required) return location.reload(); await whoAmI(); route(); });
}
async function linkPage(kind, token) {
  page.innerHTML = `<div class="home account"><h1>${kind === "verify" ? "Confirming your address" : "Signing in"}</h1><p class="mute">One moment.</p></div>`;
  try {
    if (kind === "verify") { const r = await api("verify", { token }); page.innerHTML = `<div class="home account"><h1>Address confirmed</h1><p>${esc(r.address)} is confirmed. ${state.user ? '<a href="#/account/settings">Settings</a>' : '<a href="#/account">Sign in</a>'}</p></div>`; return; }
    await api("signin", { token }); history.replaceState(null, "", "#/"); if (state.required) return location.reload(); await whoAmI(); route();
  } catch (err) { page.innerHTML = `<div class="home account"><h1>That link did not work</h1><p>${esc(err.message)}</p><p><a href="#/account">${kind === "verify" ? "Account" : "Ask for a new link"}</a></p></div>`; }
}
function join(token) {
  page.innerHTML = formBox("Welcome", [["password", "Choose a password (10 characters or more)", "password", "new-password"], ["again", "Once more", "password", "new-password"]], "Set password and sign in", "<p class='mute'>What is kept about you: <a href='#/privacy'>Privacy</a>.</p>");
  onForm($("form"), async f => { if (f.password !== f.again) throw Error("the two differ"); await api("join", { token, password: f.password }); history.replaceState(null, "", "#/account"); if (state.required) return location.reload(); await whoAmI(); route(); });
}
// ---------------------------------------------------------------- list: all captures as a table, sortable, and as CSV
const factOf = (c, k) => state.facts[c.name]?.composition?.[k];
// columns in the order chosen (dragging their heads), kept in this browser
const columnsInOrder = () => { const o = read("colOrder", []), at = k => { const i = o.indexOf(k[0]); return i < 0 ? 1000 + COLUMNS.indexOf(k) : i; }; return [...COLUMNS].sort((a, b) => at(a) - at(b)); };
const resetColumns = () => { for (const k of ["columns", "colOrder"]) localStorage.removeItem("hypso." + k); };
const COLUMNS = [                             // key, title, value (number, string or null), how it is shown, shown at first
  ["name", "Granule", c => c.name, null, true], ["place", "Place", place, null, true], ["time", "UTC time", c => stamp(c).slice(0, 19), null, true], ["local", "Local time", c => localTime(c).slice(0, 19), null, false],
  ["satellite", "Satellite", c => c.satellite, null, true], ["target", "Target", c => c.target, null, false], ["sites", "Matchup sites", c => c.sites.map(s => s.network + ": " + s.name.replace(/_/g, " ")).join("; "), null, true], ["datasets", "Datasets", c => c.datasets.map(d => d.dataset).filter(d => d !== "_library").join("; "), null, false],
  ["processed", "Processed", c => c.processed ? "yes" : "no", null, true], ["rating", "Rating", c => rateOf(c.name)?.[0] ?? null, v => v.toFixed(1) + " ★", true], ["ratings", "Ratings", c => rateOf(c.name)?.[1] ?? null, null, false], ["hiddenq", "Hidden", c => { const h = hideOf(c.name); return h ? (h.everyone ? "for everyone" : "by you") + (h.reason ? ": " + h.reason : "") : null; }, null, false], ["fav", "♥", c => rates.favs.has(c.name) ? "♥" : null, null, true], ["matchups", "Matchups", c => c.matchups, null, true], ["lat", "Latitude", c => c.lat, v => v.toFixed(3), false], ["lon", "Longitude", c => c.lon, v => v.toFixed(3), false],
  ["clear", "Water", c => factOf(c, "clear_water"), percent, true], ["usable", "Water usable", c => state.facts[c.name]?.usable, percent, false], ["cloud", "Cloud", c => factOf(c, "cloud") ?? c.cloud, percent, true], ["land", "Land", c => factOf(c, "land") ?? c.land, percent, false], ["saturated", "Saturated", c => factOf(c, "saturated") ?? c.saturated, percent, false], ["corrupted", "Corrupted", c => factOf(c, "corrupted") ?? c.corrupted, percent, true],
  ["sun", "Sun zenith", c => c.solar_zenith, v => v.toFixed(1) + "°", true], ["view", "View zenith", c => c.sensor_zenith, v => v.toFixed(1) + "°", true], ["georef", "Georeferencing", c => c.georeferencing, null, false],
  ["chl", "Chl-a median (mg m⁻³)", c => state.facts[c.name]?.water?.chlor_a_yoc?.median, v => +v.toPrecision(3), false], ["tsm", "TSM median (g m⁻³)", c => state.facts[c.name]?.water?.tsm_yoc?.median, v => +v.toPrecision(3), false], ["aod", "AOD 560 median", c => state.facts[c.name]?.water?.aod_560?.median, v => +v.toPrecision(3), false],
  ["calibration", "Calibration", c => provOf(c, "calibration").join(", "), null, false], ["package", "hypso-package", c => provOf(c, "package").join(", "), null, false], ["vocsmart", "OC-SMART version", c => provOf(c, "ocsmart").join(", "), null, false], ["masking", "Masking", c => provOf(c, "masking").join("; "), null, false], ["profile", "Profile", c => provOf(c, "profile").join(", "), null, false], ["processedon", "Processed on", c => provOf(c, "processed")[0] || "", null, false],
  ["levels", "Levels", c => [...c.levels].sort().join(" "), null, false], ["methods", "Methods", c => [...c.methods].map(m => METHODS[m] || m).sort().join(", "), null, false], ["files", "Files", c => c.files.length, null, false], ["bytes", "Size", c => c.processed ? filesOf(c).reduce((n, p) => n + p.size, 0) : null, size, true],
];
const blank = v => v == null || v === "" || (typeof v === "number" && !isFinite(v));
function sorted(list, key, down) {            // what has no value is last, whichever the direction
  const col = COLUMNS.find(k => k[0] === key) || COLUMNS[2], cmp = new Intl.Collator("en", { numeric: true }).compare;
  return list.map(c => [col[2](c), c]).sort(([a, x], [b, y]) => blank(a) || blank(b) ? blank(a) - blank(b) || y.ms - x.ms : ((typeof a === "number" && typeof b === "number" ? a - b : cmp(String(a), String(b))) * (down ? -1 : 1)) || y.ms - x.ms).map(x => x[1]);
}
function toCsv(list) {
  const cell = v => { if (blank(v)) return ""; if (typeof v === "number") return String(v); v = String(v); if (/^[=+@\t\r-]/.test(v)) v = "'" + v; return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; };
  return [COLUMNS.map(k => cell(k[1])), ...list.map(c => COLUMNS.map(k => cell(k[2](c))))].map(r => r.join(",")).join("\r\n") + "\r\n";
}
const csvName = list => `hypso_captures_${orderId(list.map(c => c.name))}.csv`;
function saveCsv(list) { if (state.may === "view") return; saveText(csvName(list), "\ufeff" + toCsv(list)); }
// the buttons of the explorer's top bar: an icon, and a label that goes when the bar is too narrow for all of them (fitTopbar)
const ICO = d => `<svg class="ico" viewBox="0 0 24 24" width="17" height="17" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${d}</svg>`;
const TB = { present: ICO('<rect x="3" y="4" width="18" height="13" rx="2"/><path d="M10.5 8.2l4.5 2.3-4.5 2.3z"/><path d="M8 21h8M12 17v4"/>'), sat: ICO('<path d="M9.5 9.5l5 5"/><rect x="10" y="4" width="5" height="9" rx="1" transform="rotate(45 12.5 8.5)"/><path d="M4 14l3 3M2.5 17.5l4 4M14 20a6 6 0 0 0 6-6"/>'), layers: ICO('<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 13 9 5 9-5"/>'), product: ICO('<path d="M12 3a9 9 0 1 0 0 18c1.4 0 2-1 1.6-2.1-.5-1.3.3-2.4 1.7-2.4H18a3 3 0 0 0 3-3c0-5-4-8.5-9-8.5z"/><circle cx="7.5" cy="11.5" r="1.2"/><circle cx="9.8" cy="7.3" r="1.2"/><circle cx="14.8" cy="7.3" r="1.2"/>'), tools: ICO('<path d="M3 5h18l-7 8v6l-4 2v-8z"/>'), map: ICO('<path d="M9 4 3 6v14l6-2 6 2 6-2V4l-6 2z"/><path d="M9 4v14M15 6v14"/>'), table: ICO('<rect x="3" y="5" width="18" height="14" rx="1"/><path d="M3 10h18M3 15h18M9 5v14"/>'),
  show: ICO('<rect x="3" y="5" width="18" height="14" rx="1"/><circle cx="15.5" cy="9.5" r="1.5"/><path d="m3 17 5-5 4 4 2-2 7 6"/>'), time: ICO('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>'), list: ICO('<path d="M9 6h12M9 12h12M9 18h12M4 6h.01M4 12h.01M4 18h.01"/>'),
  cols: ICO('<rect x="3" y="4" width="18" height="16" rx="1"/><path d="M9 4v16M15 4v16"/>'), eye: ICO('<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>'), eyeoff: ICO('<path d="M10.6 5.1A10.4 10.4 0 0 1 12 5c6.5 0 10 7 10 7a17 17 0 0 1-2.4 3.3M6.6 6.6C3.7 8.4 2 12 2 12s3.5 7 10 7c1.9 0 3.6-.6 5-1.5M9.9 9.9a3 3 0 0 0 4.2 4.2M3 3l18 18"/>'), csv: ICO('<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>') };
const tbl = (icon, label) => `${icon}<span class="tl">${label}</span>`;
Object.assign(TB, { info: ICO('<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5h.01"/>'), find: ICO('<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>'), saved: ICO('<path d="M6 3h12v18l-6-4-6 4z"/>'), queue: ICO('<path d="M3 6h11M3 12h11M3 18h7"/><path d="M16 14v6l5-3z"/>'), pin: ICO('<path d="M12 21s-6-5.5-6-11a6 6 0 0 1 12 0c0 5.5-6 11-6 11z"/><circle cx="12" cy="10" r="2"/>') });
const MODES = [["map", "Map"], ["table", "Table"], ["show", "Gallery"], ["sat", "Satellite"]];
// the station's name in the radio bar: scrolling slowly back and forth when longer than its room
function radioScroll(el) {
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
function viewLayout(pane, rewire) {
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
function fitTopbar(bar) {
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
function colResize(tab, kind) {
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
function tableView({ el, sort, list, chosen, choose, changed, point = () => {}, picked = new Set(), onPick = () => {} }) {   // picked: the ticked captures, shared with the map and its list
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

// ---------------------------------------------------------------- requests: processing of captures, and new targets. A person decides on
// them (python -m portal.accounts requests); nothing starts by itself.
const needAccount = what => { page.innerHTML = `<div class="home account"><h1>${what}</h1><p>${state.user ? `Your account (${esc(kindOf(state.user))}) cannot make requests. ${state.asking ? `<a href="#/ask">Request permissions</a>` : "An admin can change that."}` : `Requests need an account. <a href="#/account">Sign in</a>, or ${state.asking ? `<a href="#/ask">request an account</a>` : `ask the ${LAB} for an invitation`}.`}</p></div>`; };
const may = k => !!state.user?.permissions?.includes(k);
const mayRequest = () => may("request");
const mayProcess = () => may("process");      // processes directly, within the allocation, through the queue (TODO 43)
const mayNow = () => may("process_now");      // and at once, beside the queue (2026-12-07)
const REQUEST_METHODS = [["ocsmart", "OC-SMART"], ["machi", "MACHI"], ["dps", "DPS"]];
let onServers = null;                        // the captures on the HYPSO servers: { name, sat, time, target }, newest first
async function serverCaptures() {
  if (!onServers) {
    const x = await fetch("reports/server_captures.json").then(r => { if (!r.ok) throw Error("the list of the servers' captures is not there yet"); return r.json(); });
    onServers = Object.entries(x.captures).flatMap(([sat, names]) => names.map(name => { const m = /^(.*)_(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)Z$/.exec(name); return { name, sat, target: m ? m[1] : name, time: m ? `${m[2]} ${m[3]}:${m[4]}:${m[5]}` : "" }; })).sort((a, b) => a.time < b.time ? 1 : -1);
    onServers.made = x.made; state.serverDirs = x.dirs || {};
  }
  return onServers;
}
// where a capture on the servers is, and its picture: from the catalog when it is processed here, else from its server (through the portal)
const serverPlace = new Map(); state.serverPlaces = null; state.serverPlacesLoad = null;   // {satellite: {name: [lat, lon, time, {facts}]}} from portal.server_places
const loadServerPlaces = () => state.serverPlacesLoad ||= fetch("reports/server_places.json").then(r => r.ok ? r.json() : null).then(x => { state.serverPlaces = x?.captures || {}; }).catch(() => { state.serverPlaces = {}; });
const serverFx = c => (c.satellite ? state.serverPlaces?.[c.satellite]?.[c.name] : state.serverPlaces?.["HYPSO-2"]?.[c.name] || state.serverPlaces?.["HYPSO-1"]?.[c.name])?.[3] || {};   /* what the capture server says of a capture (portal.server_places) */
const GEOREF_NAMES = { indirect: "indirect (accurate)", direct: "direct (can be km off)", redo: "direct here, indirect on the server" };
function placeOf(c) {
  const known = state.serverPlaces?.[c.sat]?.[c.name]; if (known) return Promise.resolve([known[1], known[0]]);
  const x = state.byName.get(c.name); if (x && x.lon != null && (!x.satellite || x.satellite === c.sat)) return Promise.resolve([x.lon, x.lat]);
  const k = `${c.sat} ${c.name}`; if (!serverPlace.has(k)) serverPlace.set(k, fetch(`api/preview/${encodeURIComponent(c.sat)}/${encodeURIComponent(c.name)}/meta`).then(r => r.ok ? r.json() : null).then(m => { const q = m ? [Number(m.target_longitude), Number(m.target_latitude)] : []; return m && m.target_longitude !== "" && m.target_longitude != null && q.every(Number.isFinite) && Math.abs(q[1]) <= 90 ? q : null; }).catch(() => null));
  return serverPlace.get(k);
}
const serverPicture = c => { const x = state.byName.get(c.name); return x && x.hasImages && (!x.satellite || x.satellite === c.sat) ? url(x, "images/thumb.webp") : `api/preview/${encodeURIComponent(c.sat)}/${encodeURIComponent(c.name)}/picture`; };
// Capture processing: the captures of the HYPSO servers as a table (filters left, preview and map right); those selected go
// on with Order processing to the second step (the setup, the reason, and send)
// The columns of Capture processing: key, title, shown at first. What is in them comes from the server's meta of each capture
// (portal.server_places: its 4th value) or, for a capture processed here, the catalog
const PROC_COLUMNS = [["target", "Target", true], ["dist", "Distance (km)", false], ["time", "Time (UTC)", true], ["sat", "Satellite", true], ["here", "Processed here", true], ["server", "On the server", true], ["place", "Target place", true],
  ["sza", "Sun zenith (°)", false], ["vza", "Sensor zenith (°)", false], ["off", "Off-nadir (°)", false], ["cloud", "Cloud (%)", false], ["land", "Land (%)", false],
  ["exp", "Exposure (ms)", false], ["fps", "Frame rate (fps)", false], ["size", "Lines × samples", false], ["bands", "Bands", false], ["bin", "Binning", false],
  ["over", "Overexposed (%)", false], ["gsd", "Pixel size (m), along × across", false], ["area", "Area (km²)", false], ["mb", "Size (MB)", false],
  ["down", "Downlinked (UTC)", false], ["geo", "Georeferencing", true], ["files", "Files on the server", false], ["dc", "Centre from target (km)", false], ["stb", "Star tracker blinded (%)", false],
  ["poe", "Pointed off Earth", false], ["flags", "Flags", false]];
const SERVER_FILES = [["l1a", "L1A", "The raw cube as L1A (-l1a.nc)"], ["bip", "raw", "The raw cube (.bip)"], ["slc", "labels", "Sea-land-cloud labels of the ground processing"], ["gcp", "GCPs", "Ground control points of the indirect georeferencing"], ["rgbc", "RGB camera", "A picture of the RGB camera"]];
const GEOREF_TIPS = { indirect: "Indirect georeferencing: matched to a map by the ground processing, accurate", direct: "Only direct georeferencing so far: from position and attitude, can be km off; the indirect one can come some days later", "direct here, indirect on server": "Processed here with direct georeferencing; the server has the indirect one now: processing again places it better" };
let near = null;                                 // [lon, lat] of Near in Capture processing: the distance column shows, nearest first
const procColOk = k => k[0] !== "server" || !!state.user?.servers;    /* the server column only for who holds the permission servers */
const procCols = () => { const on = new Set(read("procCols", PROC_COLUMNS.filter(k => k[2]).map(k => k[0]))), o = read("procOrder", []), at = k => { const i = o.indexOf(k[0]); return i < 0 ? 1000 + PROC_COLUMNS.indexOf(k) : i; }; on.add("target"); if (near) on.add("dist"); if (!read("procServerSeen", false)) on.add("server"); return PROC_COLUMNS.filter(k => on.has(k[0]) && procColOk(k)).sort((a, b) => at(a) - at(b)); };
const procKeep = (k, v) => { try { localStorage.setItem("hypso." + k, JSON.stringify(v)); } catch { /* */ } };
async function requestProcessing(first, edit) {
  if (!mayRequest() && !mayProcess() && !edit) return needAccount("Capture processing");
  const direct = !edit && mayProcess(), title = edit ? `Edit request ${edit.id}` : "Capture processing";
  const at = location.hash; let all; try { all = await serverCaptures(); } catch (e) { page.innerHTML = `<div class="home account"><h1>Capture processing</h1><p>${esc(e.message)}</p></div>`; return; }
  if (location.hash !== at) return;
  const key = c => `${c.name} ${c.sat}`, byKey = new Map(all.map(c => [key(c), c])), chosen = new Set();
  if (edit) for (const k of edit.data.captures) { if (!byKey.has(k)) { const [name, sat] = k.split(" "), c = { name, sat, target: name.split("_")[0], time: "" }; all.push(c); byKey.set(k, c); } chosen.add(k); }
  const start = edit || state.pickPreset ? [] : first ? [first] : [...basket.items]; for (const n of start) { const c = state.byName.get(n), sat = c && c.satellite, k = all.find(x => x.name === n && (!sat || x.sat === sat)); if (k) chosen.add(key(k)); }
  const count = sat => all.filter(c => c.sat === sat).length;
  page.innerHTML = `<div class="procpage" data-step="pick">
    <div class="procbar"><h1>${title}</h1><span class="pair" role="group" aria-label="Show as"><button type="button" data-pm="list">Table</button><button type="button" data-pm="folders">Folders</button><button type="button" data-pm="map">Map</button></span><span class="grow"></span><button type="button" id="toorder" class="primary">Order processing</button></div>    <div class="procgrid"><aside class="procfilters"><p class="mute small">${edit ? `From ${esc(edit.user)}. ` : ""}Captures on the HYPSO servers: ${count("HYPSO-1").toLocaleString("en")} of HYPSO-1 and ${count("HYPSO-2").toLocaleString("en")} of HYPSO-2, listed ${esc(when(all.made))}. Select them in the table, then Order processing. ${direct ? "Within your allocation (Account, Usage) they are processed directly; over it, they become a request that a person decides on." : "A person decides; you see the answer in your account."}</p>
      <div class="row procfrow"><h2 class="procfh">Filters</h2><button type="button" id="freset" class="small" title="Clear every filter, Near too" disabled>Reset filters</button></div><div id="find" class="findgrid"><label class="wide">Target, name or date<input name="q" type="search" placeholder="venice 2025-03"></label>
        <label>Satellite<select name="sat"><option value="">both</option><option>HYPSO-1</option><option>HYPSO-2</option></select></label><label>From<input type="date" name="from"></label><label>Until<input type="date" name="to"></label>
        <label title="Indirect: matched to a map by the ground processing, accurate; it can come some days after the capture. Direct: from position and attitude, can be km off.">Georeferencing<select name="georef"><option value="">any</option><option value="indirect">indirect available</option><option value="direct">direct only so far</option><option value="unknown">not known yet</option></select></label><label title="The capture server's cloud estimate (or ours, when processed here)">Cloud at most<select name="cloud"><option value="">any</option><option value="10">10 %</option><option value="25">25 %</option><option value="50">50 %</option><option value="75">75 %</option></select></label>
        <div class="minefilter wide"><label>Over a pin or region<select name="mine" title="Captures over one of your pins or regions"><option value="">any place</option></select></label><label>Target at most<select name="km" title="How far the target may be from the pin or region (captures processed here also count when their footprint covers it)"><option value="0">at it</option><option value="25">25 km away</option><option value="50" selected>50 km away</option><option value="100">100 km away</option><option value="250">250 km away</option></select></label></div>
        <div class="nearfilter wide"><label>Near<input name="near" type="search" placeholder="63.43, 10.40 or a target" title="Latitude, longitude; or a target or place name; or Pick on map"></label><div class="row nowrap"><button type="button" id="nearpick" class="small" title="Then click the map">Pick on map</button><button type="button" id="nearoff" class="small" title="Remove the point: no distance, no Within" hidden>Remove</button><label>Within<select name="nearkm"><option value="">any distance</option><option value="25">25 km</option><option value="50">50 km</option><option value="100">100 km</option><option value="250">250 km</option><option value="500">500 km</option><option value="1000">1000 km</option></select></label></div><span class="mute small" id="nearnote"></span></div>
        ${may("reprocess") ? `<label class="check wide" title="On at first; the choice is remembered"><input type="checkbox" name="fresh" ${read("pfresh", true) ? "checked" : ""} data-keep="pfresh"> Only captures not processed</label>` : `<p class="mute small wide">Only captures not processed here are listed: processing them again needs the permission reprocess.<input type="checkbox" name="fresh" checked hidden></p>`}</div>
      <details class="pastebox"><summary>Add by pasting links or names</summary><p class="mute small">Links to captures on the HYPSO servers or on a portal, or their names, one or more per line; each found is chosen.</p><textarea id="pasted" rows="3" aria-label="Links or names of captures" placeholder="http://…:8009/flesbergfire/flesbergfire_2025-06-30T11-21-00Z/"></textarea><div class="row" style="justify-content:start"><button type="button" id="addpasted">Choose these</button><span class="mute small" id="pastenote"></span></div></details></aside>
      <section class="proccenter"><div class="ptools"><span id="hits" class="mute small"></span><span class="grow"></span><details class="cols" id="pcols"><summary title="Which columns, in which order">Columns</summary><div>${PROC_COLUMNS.filter(procColOk).map(k => `<label class="check"><input type="checkbox" data-pcol="${k[0]}" ${k[0] === "target" ? "disabled" : ""}> ${esc(k[1])}</label>`).join("")}<p class="mute small">Drag the heads of the columns to change their order.</p><button type="button" class="small" id="pcolreset">Reset columns</button></div></details><button type="button" id="prand" class="small" title="The list in a random order, shuffled again with each click (for a random sample: shuffle, then select the first ones); a click on a column head sorts it again">Random order</button><button type="button" id="all" class="small"></button><button type="button" id="none" class="small">Clear selection</button></div><nav class="crumbs small" id="pcrumbs" hidden></nav><div class="proctable sheet"><table id="ptable"><thead id="phead"></thead><tbody id="hitlist"></tbody></table></div></section>
      <aside class="procside"><section class="card pvcard"><div class="row pvline"><span><b id="pvname">Point at a capture in the table to see its picture and place</b> <span class="mute small" id="pvnote"></span></span><a id="pvserver" class="button small" hidden target="_blank" rel="noopener" title="Its folder on the HYPSO capture server (opens in the NTNU network)">Open on server</a><button type="button" id="pvchoose" class="small" hidden></button></div><div class="pvpic"><img id="pvimg" alt="" hidden><span class="mute small" id="pvnone"></span></div><p class="mute small">Pictures not processed here are the quick looks of the capture servers.</p></section><section class="card mapcard"><section class="latest pvmap" aria-label="Map">${mapBox("", [SITES_TOO, false], { selects: "" })}</section><p class="mute small">The place is the target the satellite aimed at; blue dots are the chosen captures. In the view Map, the list shows the captures in the map's view.</p></section></aside></div>
    <div class="procorder"><div class="procbar"><button type="button" id="back">‹ Back to the selection</button><h1>Order processing <span class="mute" id="nchosen"></span></h1></div>
      <div class="ordergrid"><section class="card"><div class="row"><h2>Chosen captures</h2><span class="grow"></span><button type="button" id="none2" class="small">Remove all</button></div><div class="proctable sheet short"><table><thead id="ohead"></thead><tbody id="chosen"></tbody></table></div></section>
      <form id="reqform" class="card"><h2>${direct ? "Setup, and process" : "Setup, and send"}</h2><div id="setupslot">${setupChoice(choiceOf(edit?.data), edit?.data.priority)}</div><p class="mute small" id="h1note"></p>
    <label for="reason">What it is for, and anything special${direct ? " (needed for a request)" : ""}</label><textarea id="reason" name="reason" rows="4" maxlength="2000" ${direct ? "" : "required"}>${esc(edit?.data.reason)}</textarea><label class="check" id="notifyrow"><input type="checkbox" name="notify" value="1" ${edit && !edit.data.notify ? "" : "checked"}> E-mail me when the processing has ended, with links to the captures</label><p class="mute small" id="notifynote" hidden></p><label class="check" title="After the processing, the portal's analysis pages (maps, spectra, quick facts) of the captures it processed. They need much memory, so they are made one request at a time when the machine has room; the Inbox tells you when they are there."><input type="checkbox" name="pages" value="1" ${edit && !edit.data.pages ? "" : "checked"}> Also make the analysis pages of these captures afterwards</label><p class="problem" role="alert"></p><div class="row formbtns">${direct ? `<button class="primary" value="queue">Process: queue</button>${mayNow() ? `<button value="now">Process now in the background</button>` : ""}<button value="request">Send as a request</button>` : `<button class="primary">${edit ? "Save changes" : "Send request"}</button>`}<a class="button" href="#/basket?requests">Cancel</a></div></form></div></div></div>`;
  let srt = { k: "time", down: true }, room = 300, lastK = null;
  let quiet = false, viewHits = [], hits = [], pm = read("pickAs", "list"), fpath = [], folderHits = null, mapHits = null, pv = null, pvTimer = 0, unplaced = 0;
  const spot = c => { const k = state.serverPlaces?.[c.sat]?.[c.name]; if (k) return [k[1], k[0]]; const x = here(c); return x && x.lon != null ? [x.lon, x.lat] : null; };
  const nearMine = (c, p, km) => {                    // footprint over it (processed here), else the target within km of the pin or region
    const x = here(c), fp = x && state.footprints.get(x.name); if (fp && covers(fp, p.geometry)) return true;
    const q = spot(c); if (!q) { unplaced++; return false; }
    if (!isPin(p) && inRing(p.geometry.coordinates[0], ...q)) return true;
    return km > 0 && distanceKm(q, p.geometry) <= km;
  };
  state.serverPlaces = await fetch("reports/server_places.json").then(r => r.ok ? r.json() : null).then(x => x?.captures || null).catch(() => null); if (location.hash !== at) return;
  state.openReqs = state.user ? await api("requests/open").then(x => x.captures || {}).catch(() => ({})) : {}; if (location.hash !== at) return;
  const here = c => { const x = state.byName.get(c.name); return x && (!x.satellite || x.satellite === c.sat) ? x : null; };
  const placeText = c => { const q = spot(c); return q ? `${q[1].toFixed(2)}, ${q[0].toFixed(2)}` : ""; };
  const fx = c => state.serverPlaces?.[c.sat]?.[c.name]?.[3] || {}, georefOn = c => fx(c).ig === 1 ? "indirect" : fx(c).ig === 0 ? "direct" : "", pct = v => v == null ? null : Math.round(v * 1000) / 10, num = v => typeof v === "number" && Number.isFinite(v) ? v : null;
  const kmTo = (a, b) => { const r = Math.PI / 180, h = Math.sin((b[1] - a[1]) * r / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin((b[0] - a[0]) * r / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(h))); };
  const distOf = c => { if (!near) return null; const q = spot(c); return q ? Math.round(kmTo(near, q)) : null; };
  const colOf = { dist: distOf, target: c => c.target || c.name.split("_")[0], time: c => c.time, sat: c => c.sat, here: c => here(c)?.processed ? "yes" : state.openReqs[c.name] ? "in " + state.openReqs[c.name].state : "", place: placeText,   // the value, for sorting too (numbers sort as numbers)
    sza: c => num(fx(c).sza ?? (here(c)?.solar_zenith != null ? Math.round(here(c).solar_zenith * 10) / 10 : null)), vza: c => num(fx(c).vza ?? (here(c)?.sensor_zenith != null ? Math.round(here(c).sensor_zenith * 10) / 10 : null)),
    off: c => num(fx(c).off), cloud: c => num(pct(here(c)?.cloud) ?? fx(c).cl), land: c => num(pct(here(c)?.land)), exp: c => num(fx(c).exp), fps: c => num(fx(c).fps),
    size: c => fx(c).lines ? fx(c).lines * (fx(c).samples || 1) : null, bands: c => num(fx(c).bands), bin: c => num(fx(c).bin), over: c => num(fx(c).over), gsd: c => num(fx(c).gal), area: c => num(fx(c).area), mb: c => num(fx(c).mb),
    down: c => fx(c).down ? new Date(fx(c).down * 1000).toISOString().slice(0, 16).replace("T", " ") : "", geo: c => { const h = here(c)?.processed && here(c).georeferencing, s = georefOn(c); return h === "direct" && s === "indirect" ? "direct here, indirect on server" : h || s; },
    files: c => SERVER_FILES.filter(k => fx(c)[k[0]]).map(k => k[1]).join(", "), dc: c => num(fx(c).dc), stb: c => num(fx(c).stb), poe: c => fx(c).poe == null ? "" : fx(c).poe ? "yes" : "no", flags: c => fx(c).flags || "" };
  const georefOf = c => here(c)?.processed && here(c).georeferencing === "indirect" ? "indirect" : georefOn(c);   // the best there is: indirect here or on the server
  const shown = { size: c => fx(c).lines ? `${fx(c).lines} × ${fx(c).samples ?? "?"}` : "", gsd: c => fx(c).gal ? `${fx(c).gal} × ${fx(c).gac ?? "?"}` : "", area: c => fx(c).area != null ? fx(c).area.toLocaleString("en") : "" };
  const cell = (k, c) => { const x = here(c); switch (k) {
    case "target": return `<td title="${esc(c.name)}"><b>${esc(colOf.target(c))}</b></td>`;
    case "server": { const u = serverUrl(c.name, c.sat); return `<td class="nowrap">${u ? `<a href="${esc(u)}" target="_blank" rel="noopener" title="${esc(c.name)}: its folder on the ${esc(c.sat)} capture server (opens in the NTNU network)">Open folder</a>` : ""}</td>`; } case "time": return `<td class="nowrap">${esc(c.time)}</td>`;
    case "sat": return `<td><span class="tag">${esc(c.sat)}</span></td>`; case "here": { const q = !(x && x.processed) && state.openReqs[c.name];
      return `<td class="nowrap">${x && x.processed ? '<span class="tag">processed here</span>' : q ? (q.id ? `<a class="tag inreq" href="${q.own ? "#/basket?requests" : "#/account/answer"}" data-openreq="${q.id}" title="${esc(`Request ${q.id}${q.own ? " (yours)" : ""}: ${q.status}; this capture: ${q.state}`)}">${OPEN_STATE[q.state] || esc(q.state)}, request ${q.id}</a>` : `<span class="tag inreq" title="In another person's request (${esc(q.status)})">${OPEN_STATE[q.state] || esc(q.state)}</span>`) : ""}</td>`; }
    case "place": return `<td class="mute nowrap">${esc(placeText(c))}</td>`; case "down": case "poe": case "flags": return `<td class="nowrap">${esc(colOf[k](c))}</td>`;
    case "geo": { const g = colOf.geo(c); return `<td class="nowrap" title="${esc(GEOREF_TIPS[g] || "Not known yet: the capture's folder on its server has not been listed yet")}">${g === "indirect" ? '<span class="tag">indirect</span>' : esc(g)}</td>`; }
    case "files": return `<td class="nowrap">${SERVER_FILES.filter(f => fx(c)[f[0]]).map(f => `<span class="tag" title="${esc(f[2])}">${esc(f[1])}</span>`).join(" ")}</td>`;
    default: { const v = shown[k] ? shown[k](c) : colOf[k](c); return `<td class="n nowrap">${v == null ? "" : esc(String(v))}</td>`; } } };
  let cols = procCols();
  const item = (c, on) => `<tr data-row="${esc(key(c))}" class="${on ? "picked" : ""}"><td class="pickcol"><input type="checkbox" data-k="${esc(key(c))}" ${on ? "checked" : ""} aria-label="Select ${esc(c.name)}"></td>${cols.map(k => cell(k[0], c)).join("")}</tr>`;
  const note = (t, cls = "mute small") => `<tr><td colspan="${cols.length + 1}" class="${cls}">${t}</td></tr>`;
  /* Random order: each capture gets a number from its name and the seed (FNV-1a), so the order stays while filtering, until shuffled again */
  const shuffled = (c, seed) => { let h = 2166136261 ^ seed; for (const ch of key(c)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const sortHits = l => { if (srt.k === "random") return [...l].sort((a, b) => shuffled(a, srt.seed) - shuffled(b, srt.seed));
    const get = colOf[srt.k] || colOf.time, cmp = new Intl.Collator("en", { numeric: true }).compare, blank = v => v == null || v === "";   // blanks last either way
    return [...l].sort((a, b) => { const x = get(a), y = get(b); if (blank(x) || blank(y)) return blank(x) - blank(y); return (typeof x === "number" && typeof y === "number" ? x - y : cmp(String(x), String(y))) * (srt.down ? -1 : 1); }); };
  function nearOf(text) {                     // latitude, longitude; else a target's place; else a place of the catalog
    const t = text.trim(), m = /^(-?\d+(?:\.\d+)?)\s*[,; ]\s*(-?\d+(?:\.\d+)?)$/.exec(t), say = x => { $("#nearnote").textContent = x; };
    if (!t) { say(""); return null; }
    if (m) { const lat = +m[1], lon = +m[2]; if (Math.abs(lat) <= 90 && Math.abs(lon) <= 180) { say(""); return [lon, lat]; } say("Latitude, longitude: latitude -90 to 90, longitude -180 to 180."); return null; }
    const low = t.toLowerCase(), tg = all.find(c => colOf.target(c).toLowerCase() === low && spot(c)); if (tg) { const q = spot(tg); say(`The target ${colOf.target(tg)}: ${q[1].toFixed(2)}, ${q[0].toFixed(2)}`); return q; }
    const x = state.captures.find(c => c.lon != null && place(c).toLowerCase().includes(low)); if (x) { say(`${place(x)}: ${x.lat.toFixed(2)}, ${x.lon.toFixed(2)}`); return [x.lon, x.lat]; }
    say("Not a known target or place: give latitude, longitude, or Pick on map."); return null;
  }
  const nearOff = () => { $("#find [name=near]").value = ""; $("#find [name=nearkm]").value = ""; draw(); };
  let nmark = null; function nearMark() { $("#nearoff").hidden = !near; if (!near) { nmark?.remove(); nmark = null; return; } if (!nmark) { nmark = new maplibregl.Marker({ color: "#1f6feb", scale: .8 }); const el = nmark.getElement(); el.style.cursor = "pointer"; el.title = "Near: click to remove"; el.addEventListener("click", e => { e.stopPropagation(); nearOff(); }); } nmark.setLngLat(near).addTo(pmap); if (pm !== "map") pmap.easeTo({ center: near, zoom: Math.max(pmap.getZoom(), 4), duration: 500 }); }
  function heads() {                           // the heads of both tables: the columns chosen, in their order; drag a head onto another to move it
    cols = procCols(); const th = (k, sort) => sort ? `<th draggable="true" data-key="${k[0]}" title="Drag to move the column" aria-sort="${k[0] === srt.k ? (srt.down ? "descending" : "ascending") : "none"}"><button type="button" data-psort="${k[0]}">${esc(k[1])}<i>${k[0] === srt.k ? (srt.down ? "▼" : "▲") : ""}</i></button></th>` : `<th>${esc(k[1])}</th>`;
    $("#phead").innerHTML = `<tr><th class="pickcol"><input type="checkbox" id="pickall" aria-label="Select all shown"></th>${cols.map(k => th(k, true)).join("")}</tr>`; $("#pickall").onchange = pickAll;
    $("#ohead").innerHTML = `<tr><th class="pickcol"></th>${cols.map(k => th(k, false)).join("")}</tr>`;
    let dragged = null; $("#phead").querySelectorAll("th[data-key]").forEach(h => {
      h.ondragstart = e => { dragged = h.dataset.key; e.dataTransfer.effectAllowed = "move"; h.classList.add("dragging"); }; h.ondragend = () => h.classList.remove("dragging");
      h.ondragover = e => { if (dragged && dragged !== h.dataset.key) { e.preventDefault(); h.classList.add("dropon"); } }; h.ondragleave = () => h.classList.remove("dropon");
      h.ondrop = e => { e.preventDefault(); h.classList.remove("dropon"); if (!dragged || dragged === h.dataset.key) return; const o = [...procCols().map(k => k[0]), ...PROC_COLUMNS.map(k => k[0])].filter((k, i, l) => l.indexOf(k) === i); o.splice(o.indexOf(dragged), 1); o.splice(o.indexOf(h.dataset.key), 0, dragged); procKeep("procOrder", o); dragged = null; draw(); };
    }); colResize($("#ptable"), "proc");
  }
  function draw() {
    heads(); const v = n => $(`#find [name=${n}]`).value, words = v("q").toLowerCase().split(/\s+/).filter(Boolean);
    const fresh = $("#find [name=fresh]").checked, over = mineOf(v("mine")), km = +v("km"); $("#find [name=km]").disabled = !over; unplaced = 0;
    const was = near; near = nearOf(v("near")); if (near && !was) srt = { k: "dist", down: false }; if (!near && srt.k === "dist") srt = { k: "time", down: true }; if (String(near) !== String(was)) { heads(); nearMark(); }
    $("#freset").disabled = ![...$("#find").querySelectorAll("input, select")].some(x => x.type === "checkbox" ? x.checked : x.name === "km" ? x.value !== "50" : x.value !== "");
    const within = near && +v("nearkm"); $("#find [name=nearkm]").disabled = !near;
    const gf = v("georef"), cf = v("cloud");
    hits = all.filter(c => (!gf || georefOf(c) === (gf === "unknown" ? "" : gf)) && (!cf || (colOf.cloud(c) ?? Infinity) <= +cf) && (!within || (distOf(c) ?? Infinity) <= within) && (!fresh || !here(c)?.processed) && (!over || nearMine(c, over, km)) && (!v("sat") || c.sat === v("sat")) && (!v("from") || c.time.slice(0, 10) >= v("from")) && (!v("to") || c.time.slice(0, 10) <= v("to")) && words.every(w => (c.name + " " + c.time + " " + place(here(c) || { name: c.name, target: c.target })).toLowerCase().includes(w)));
    document.querySelectorAll("[data-pm]").forEach(b => b.classList.toggle("on", b.dataset.pm === pm));
    if (pm === "folders") {                     // target, year, then the captures: choose a whole folder at once
      const level = [c => c.target || c.name.split("_")[0], c => c.time.slice(0, 4)], inside = hits.filter(c => fpath.every((v, i) => level[i](c) === v)); folderHits = inside;
      $("#pcrumbs").hidden = false; $("#pcrumbs").innerHTML = ["All", ...fpath].map((x, i) => i < fpath.length ? `<a href="#" data-up="${i}">${esc(x)}</a>` : `<b>${esc(x)}</b>`).join(" / ");
      $("#hits").textContent = `${inside.length.toLocaleString("en")} capture${inside.length === 1 ? "" : "s"}`; $("#all").textContent = `Select all ${inside.length}`; $("#all").disabled = !inside.length || inside.length > 500;
      if (fpath.length < 2) { const g = new Map(); for (const c of inside) { const k = level[fpath.length](c); if (!g.has(k)) g.set(k, []); g.get(k).push(c); }
        const rows = [...g].map(([k, l]) => { const t = l.map(c => c.time).sort(), firstPlace = l.find(c => spot(c)); return { k, l, n: l.filter(c => chosen.has(key(c))).length, newest: t[t.length - 1], oldest: t[0], sats: [...new Set(l.map(c => c.sat))].sort(), done: l.filter(c => here(c)?.processed).length, place: firstPlace ? placeText(firstPlace) : "", dist: near ? Math.min(...l.map(c => distOf(c) ?? Infinity)) : Infinity }; });
        const fget = { target: r => r.k, time: r => r.newest, sat: r => r.sats.join(" "), here: r => String(r.done).padStart(6, "0"), place: r => r.place, dist: r => String(Number.isFinite(r.dist) ? r.dist : 99999).padStart(6, "0") }[srt.k] || (r => r.k), cmp = new Intl.Collator("en", { numeric: true }).compare;
        rows.sort((a, b) => cmp(fget(a), fget(b)) * (srt.down ? -1 : 1) || cmp(a.k, b.k));
        $("#hitlist").innerHTML = rows.map(r => `<tr class="folderrow" data-into="${esc(r.k)}" title="Open ${esc(r.k)}"><td class="pickcol"><input type="checkbox" data-fk="${esc(r.k)}" ${r.n === r.l.length ? "checked" : ""} ${r.n && r.n < r.l.length ? "data-part" : ""} ${r.l.length > 500 && !r.n ? "disabled" : ""} aria-label="Select all of ${esc(r.k)}" title="${r.l.length > 500 ? "More than 500 captures: open the folder and select there" : `Select all ${r.l.length} of ${esc(r.k)}`}"></td>${cols.map(k => ({ target: () => `<td class="nowrap"><svg class="ficon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.2l2 2h8.8A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg><b>${esc(r.k)}</b> <span class="mute small">${r.l.length.toLocaleString("en")}${r.n ? `, ${r.n === r.l.length && r.n > 1 ? "all" : r.n} chosen` : ""}</span></td>`, time: () => `<td class="nowrap">${r.l.length === 1 ? esc(r.newest) : r.oldest.slice(0, 10) === r.newest.slice(0, 10) ? esc(r.newest.slice(0, 10)) : `${esc(r.oldest.slice(0, 10))} to ${esc(r.newest.slice(0, 10))}`}</td>`, sat: () => `<td>${r.sats.map(x => `<span class="tag">${esc(x)}</span>`).join(" ")}</td>`, here: () => `<td>${r.done ? `<span class="tag" title="${r.done} of ${r.l.length} processed here">${r.done === r.l.length ? "all" : `${r.done} of ${r.l.length}`}</span>` : ""}</td>`, place: () => `<td class="mute nowrap">${esc(r.place)}</td>` })[k[0]]?.() ?? (k[0] === "dist" && Number.isFinite(r.dist) ? `<td class="n" title="The nearest of the folder">${r.dist.toLocaleString("en")}</td>` : "<td></td>")).join("")}</tr>`).join("") || note("Nothing found.");
        $("#hitlist").querySelectorAll("[data-part]").forEach(x => x.indeterminate = true);
      } else $("#hitlist").innerHTML = sortHits(inside).map(c => item(c, chosen.has(key(c)))).join("");
      return side();
    }
    if (pm === "map") {                         // every capture found, at its target on the map below; a click shows it and it can be chosen
      $("#pcrumbs").hidden = true; folderHits = null; const pts = hits.map(c => { const x = here(c), p = x && x.lon != null ? [x.lon, x.lat] : state.serverPlaces?.[c.sat]?.[c.name]?.slice(0, 2).reverse(); return p ? { type: "Feature", properties: { k: key(c) }, geometry: { type: "Point", coordinates: p } } : null; }).filter(Boolean);
      $("#hits").textContent = `${hits.length.toLocaleString("en")} capture${hits.length === 1 ? "" : "s"}, ${pts.length.toLocaleString("en")} with a known place`; $("#all").textContent = `Select these ${Math.min(hits.length, 500)}`; $("#all").disabled = !hits.length;
      mapHits = pts; showHits(); inView(); return side();
    }
    mapHits = null; showHits();
    $("#pcrumbs").hidden = true; folderHits = null;
    hits = sortHits(hits); const some = hits.slice(0, room);
    $("#hits").textContent = `${hits.length.toLocaleString("en")} capture${hits.length === 1 ? "" : "s"}${hits.length > some.length ? `, ${some.length} shown` : ""}${unplaced ? `; ${unplaced.toLocaleString("en")} without a known place left out` : ""}`; $("#all").textContent = `Select all ${Math.min(hits.length, 500)}`; $("#all").disabled = !hits.length;
    $("#hitlist").innerHTML = some.map(c => item(c, chosen.has(key(c)))).join("") + (hits.length > some.length ? note(`<button type="button" class="small" id="more">Show ${Math.min(500, hits.length - some.length)} more</button>`, "") : "") || note("No captures match the filters."); side();
  }
  function side() {
    pvButton(); const n = chosen.size; $("#nchosen").textContent = n ? `(${n.toLocaleString("en")} capture${n === 1 ? "" : "s"})` : ""; $("#none").disabled = !n; $("#none2").disabled = !n; const list = [...chosen].map(k => byKey.get(k)).sort((a, b) => a.time < b.time ? 1 : -1);
    const tb = $("#toorder"); tb.disabled = !n; tb.textContent = n ? `Order processing (${n.toLocaleString("en")})` : "Order processing"; tb.title = n ? "" : "Select captures in the table first";
    const shown = $("#hitlist").querySelectorAll("[data-k], [data-fk]"), all2 = $("#pickall"); all2.checked = shown.length > 0 && [...shown].every(x => x.checked); all2.indeterminate = !all2.checked && [...shown].some(x => x.checked || x.indeterminate);
    $("#chosen").innerHTML = list.slice(0, 500).map(c => item(c, true)).join("") || note("None yet: select captures in the table.");
    dotsOf(list);
    $("#h1note").textContent = list.some(c => c.sat === "HYPSO-1") ? "HYPSO-1: atmospheric correction is not developed yet. The request is kept, but may only give Level 1." : "";
  }
  const toggle = e => { const fk = e.target.dataset.fk; if (fk != null && folderHits) { const level = [c => c.target || c.name.split("_")[0], c => c.time.slice(0, 4)][fpath.length], l = folderHits.filter(c => level(c) === fk); l.forEach(c => e.target.checked ? chosen.add(key(c)) : chosen.delete(key(c))); const y = $(".proccenter .proctable").scrollTop; draw(); $(".proccenter .proctable").scrollTop = y; return; } const k = e.target.dataset.k; if (!k) return; e.target.checked ? chosen.add(k) : chosen.delete(k); const y = $(".proccenter .proctable").scrollTop; draw(); $(".proccenter .proctable").scrollTop = y; };
  $("#find").oninput = e => { draw(); if (e.target.name === "mine") { const p = mineOf(e.target.value); if (p) isPin(p) ? pmap.flyTo({ center: p.geometry.coordinates, zoom: Math.max(6, pmap.getZoom()) }) : pmap.fitBounds(placeBounds(p), { padding: 50, maxZoom: 9 }); } };
  const fillMine = () => { const sel = $("#find [name=mine]"), now = sel.value; sel.innerHTML = `<option value="">any place</option>` + [["Pins", mine.list.filter(isPin)], ["Regions of interest", mine.list.filter(p => !isPin(p))]].filter(([, l]) => l.length).map(([t, l]) => `<optgroup label="${t}">${l.map(p => `<option value="${esc(String(p.id))}">over ${esc(p.name)}</option>`).join("")}</optgroup>`).join(""); sel.value = mineOf(now) ? now : ""; $("#find .minefilter").hidden = !mine.list.length; };
  await loadMine(); if (location.hash !== at) return; fillMine(); mine.after = () => { fillMine(); draw(); }; $("#hitlist").onchange = toggle; $("#chosen").onchange = toggle;
  $("#all").onclick = () => { (folderHits || (pm === "map" ? viewHits.slice(0, 500) : hits.slice(0, 200))).forEach(c => chosen.add(key(c))); draw(); };
  if (state.pickPreset && !edit) {                   // a draft from Pins and regions: that place, the new captures chosen
    const pr = state.pickPreset, f = $("#find"); state.pickPreset = null; if (mineOf(pr.mine)) { f.querySelector("[name=mine]").value = pr.mine; f.querySelector("[name=fresh]").checked = true; }
    for (const k of pr.keys) if (byKey.has(k)) chosen.add(k); if (!$("#reason").value) $("#reason").value = pr.reason; draw();
  }
  document.querySelectorAll("[data-pm]").forEach(b => b.onclick = () => { pm = b.dataset.pm; fpath = []; try { localStorage.setItem("hypso.pickAs", JSON.stringify(pm)); } catch { /* */ } draw(); });
  $("#hitlist").addEventListener("click", e => { const f = e.target.closest("[data-into]"); if (f && !e.target.closest("input")) { fpath.push(f.dataset.into); draw(); } });
  $("#addpasted").onclick = () => {                          // a server's port tells the satellite; else the name, if only one satellite has it
    const text = $("#pasted").value, ports = { 8008: "HYPSO-1", 8009: "HYPSO-2" }, found = [], missing = [];
    for (const m of text.matchAll(/(?:https?:\/\/[^\s/]+:(\d+)[^\s]*?)?([A-Za-z0-9_-]+?_\d{4}-\d\d-\d\dT\d\d-\d\d-\d\dZ)/g)) {
      const sat = ports[m[1]], hit = all.filter(c => c.name === m[2] && (!sat || c.sat === sat));
      if (hit.length) hit.forEach(c => { chosen.add(key(c)); found.push(c); }); else missing.push(m[2]);
    }
    $("#pastenote").textContent = `${found.length} chosen${missing.length ? `; not on the servers' list: ${[...new Set(missing)].slice(0, 5).join(", ")}${missing.length > 5 ? " ..." : ""}` : ""}`; if (found.length) { draw(); preview(found[0]); }
  };
  $("#pcrumbs").onclick = e => { const a = e.target.closest("[data-up]"); if (a) { e.preventDefault(); fpath = fpath.slice(0, +a.dataset.up); draw(); } }; $("#none").onclick = () => { chosen.clear(); draw(); };
  const pmap = makeMap($(".pvmap .map"), { globe: read("globe", true) }); $("#nearoff").onclick = nearOff; $("#freset").onclick = () => { $("#find").querySelectorAll("input, select").forEach(x => { if (x.type === "checkbox") x.checked = false; else x.value = x.name === "km" ? "50" : ""; }); $("#nearnote").textContent = ""; draw(); }; $("#nearpick").onclick = () => { const b = $("#nearpick"), cv = pmap.getCanvas(); b.classList.add("on"); b.textContent = "Click the map…"; cv.style.cursor = "crosshair"; pmap.once("click", e => { cv.style.cursor = ""; b.classList.remove("on"); b.textContent = "Pick on map"; $("#find [name=near]").value = `${e.lngLat.lat.toFixed(3)}, ${e.lngLat.wrap().lng.toFixed(3)}`; draw(); }); }; let pmark = null, dotsAsked = 0;
  wireFolds($(".procpage"));
  const step = to => { $(".procpage").dataset.step = to; page.scrollTop = 0; if (to === "pick") setTimeout(() => pmap.resize(), 50); };
  $("#toorder").onclick = () => { if (chosen.size > 500) return fail("500 captures at most in one order"); step("order"); }; $("#back").onclick = () => step("pick");
  $("#none2").onclick = () => { chosen.clear(); draw(); };
  $(".proctable thead").onclick = e => { const b = e.target.closest("[data-psort]"); if (!b) return; const k = b.dataset.psort; srt = { k, down: k === srt.k ? !srt.down : k === "time" }; room = 300; $("#prand").classList.remove("on"); draw(); };
  $("#prand").onclick = () => { srt = { k: "random", seed: crypto.getRandomValues(new Uint32Array(1))[0], down: false }; room = 300; $("#prand").classList.add("on"); draw(); };
  const pcolsSync = () => { const on = new Set(procCols().map(k => k[0])); document.querySelectorAll("[data-pcol]").forEach(i => { i.checked = on.has(i.dataset.pcol); }); };
  pcolsSync(); document.querySelectorAll("[data-pcol]").forEach(i => i.onchange = () => { procKeep("procCols", [...document.querySelectorAll("[data-pcol]")].filter(x => x.checked).map(x => x.dataset.pcol)); procKeep("procServerSeen", true); draw(); });
  $("#pcolreset").onclick = () => { for (const k of ["procCols", "procOrder"]) localStorage.removeItem("hypso." + k); pcolsSync(); draw(); };
  function pickAll(e) { if (folderHits && fpath.length < 2) { folderHits.slice(0, 500).forEach(c => e.target.checked ? chosen.add(key(c)) : chosen.delete(key(c))); return draw(); } $("#hitlist").querySelectorAll("[data-k]").forEach(x => e.target.checked ? chosen.add(x.dataset.k) : chosen.delete(x.dataset.k)); draw(); };
  $("#hitlist").addEventListener("click", e => {          // a row: its preview; shift with a box: all between it and the one before
    if (e.target.id === "more") { room += 500; return draw(); }
    const box = e.target.closest("[data-k]");
    if (box) { if (e.shiftKey && lastK) { const ks = [...$("#hitlist").querySelectorAll("[data-k]")].map(x => x.dataset.k), i = ks.indexOf(box.dataset.k), j = ks.indexOf(lastK); if (j >= 0) ks.slice(Math.min(i, j), Math.max(i, j) + 1).forEach(k => box.checked ? chosen.add(k) : chosen.delete(k)); } lastK = box.dataset.k; return; }
    const r = e.target.closest("tr[data-row]"); if (r && !e.target.closest("button, a")) preview(byKey.get(r.dataset.row)); });
  loadSetup().then(() => { const s = $("#setupslot"); if (s) { const c = $("[name=setupchoice]", s).value, pr = $("[name=priority]", s).value; s.innerHTML = setupChoice(c || choiceOf(edit?.data), pr); } }).catch(() => {});
  ready(pmap).then(() => { if (!document.body.contains(pmap.getContainer())) return; wireBase(pmap); wireShow($(".pvmap"), null, () => pmap); wireGoto($(".pvmap"), pmap); showSites(pmap); wireGlobe($("#lglobe"), () => pmap); pmap.addSource("chosenpts", { type: "geojson", data: empty() }); pmap.addLayer({ id: "chosenpts", type: "circle", source: "chosenpts", paint: { "circle-radius": 4.5, "circle-color": "#0b6e8f", "circle-stroke-color": "#fff", "circle-stroke-width": 1.2 } });
    pmap.addSource("hitpts", { type: "geojson", data: empty(), cluster: true, clusterRadius: 40, clusterMaxZoom: 9 });
    pmap.addLayer({ id: "hitcl", type: "circle", source: "hitpts", filter: ["has", "point_count"], paint: { "circle-color": "#e4572e", "circle-opacity": 0.85, "circle-radius": ["step", ["get", "point_count"], 11, 20, 15, 200, 20], "circle-stroke-color": "#fff", "circle-stroke-width": 1.5 } }, "chosenpts");
    pmap.addLayer({ id: "hitcl-n", type: "symbol", source: "hitpts", filter: ["has", "point_count"], layout: { "text-field": ["to-string", ["get", "point_count"]], "text-font": ["Open Sans Bold"], "text-size": 11, "text-allow-overlap": true }, paint: { "text-color": "#fff" } });
    pmap.addLayer({ id: "hitpt", type: "circle", source: "hitpts", filter: ["!", ["has", "point_count"]], paint: { "circle-color": "#e4572e", "circle-radius": 5, "circle-stroke-color": "#fff", "circle-stroke-width": 1.2 } }, "chosenpts");
    pmap.on("click", "hitcl", e => pmap.easeTo({ center: e.features[0].geometry.coordinates, zoom: pmap.getZoom() + 2 }));
    pmap.on("click", "hitpt", e => preview(byKey.get(e.features[0].properties.k))); pmap.on("moveend", inView);
    for (const l of ["hitcl", "hitpt"]) { pmap.on("mouseenter", l, () => { pmap.getCanvas().style.cursor = "pointer"; }); pmap.on("mouseleave", l, () => { pmap.getCanvas().style.cursor = ""; }); }
    side(); showHits(); });
  if (!chosen.size && first) $("#find [name=q]").value = first; draw();
  for (const ul of ["#hitlist", "#chosen"]) { $(ul).addEventListener("mouseover", e => { const k = e.target.closest("tr[data-row]")?.dataset.row; if (k) { clearTimeout(pvTimer); pvTimer = setTimeout(() => preview(byKey.get(k)), 200); } }); $(ul).addEventListener("focusin", e => { const k = e.target.dataset?.k; if (k) preview(byKey.get(k)); }); }
  function pvButton() { const b = $("#pvchoose"); if (!pv) return; b.hidden = false; const on = chosen.has(key(pv)); b.textContent = on ? "Unselect it" : "Select it"; b.classList.toggle("primary", !on); }
  $("#pvchoose").onclick = () => { if (!pv) return; const k = key(pv); chosen.has(k) ? chosen.delete(k) : chosen.add(k); draw(); pvButton(); };
  function inView() {                            // the view Map: the captures found that are in the map's view, newest first
    if (quiet) { quiet = false; return; } if (pm !== "map" || !mapHits) return; const b = pmap.getBounds?.(); if (!b) return;
    const keys = new Set(mapHits.filter(p => b.contains(p.geometry.coordinates)).map(p => p.properties.k)), seen = hits.filter(c => keys.has(key(c)));
    viewHits = seen; const some = seen.slice(0, 300);
    $("#hits").textContent = `${seen.length.toLocaleString("en")} in the map's view (of ${hits.length.toLocaleString("en")} found, ${mapHits.length.toLocaleString("en")} with a known place)`; $("#all").textContent = `Select these ${Math.min(seen.length, 500)}`; $("#all").disabled = !seen.length;
    const y = $(".proccenter .proctable").scrollTop; $("#hitlist").innerHTML = some.map(c => item(c, chosen.has(key(c)))).join("") + (seen.length > some.length ? note(`${(seen.length - some.length).toLocaleString("en")} more: zoom in.`) : "") || note(`None in the map's view: move or zoom out the map.${state.serverPlaces ? "" : " Places of captures not processed here are known once an admin has fetched them (Administration,Rescan)."}`); $(".proccenter .proctable").scrollTop = y;
  }
  function showHits() {
    const src = pmap.getSource?.("hitpts"); if (!src) return; src.setData({ type: "FeatureCollection", features: mapHits || [] });
    for (const l of ["hitcl", "hitcl-n", "hitpt"]) pmap.setLayoutProperty(l, "visibility", mapHits ? "visible" : "none");
    const sig = mapHits ? mapHits.length + " " + (mapHits[0]?.properties.k || "") : ""; if (mapHits?.length && showHits.sig !== sig) { showHits.sig = sig; const b = new maplibregl.LngLatBounds(); mapHits.forEach(p => b.extend(p.geometry.coordinates)); pmap.fitBounds(b, { padding: 40, maxZoom: 6, animate: false }); }
  }
  async function dotsOf(list) {
    const n = ++dotsAsked, pts = []; if (!pmap.getSource?.("chosenpts")) return;
    for (const c of list.slice(0, 300)) { const at = await placeOf(c); if (n !== dotsAsked) return; if (at) pts.push({ type: "Feature", properties: {}, geometry: { type: "Point", coordinates: at } }); }
    pmap.getSource("chosenpts")?.setData({ type: "FeatureCollection", features: pts });
    if (pts.length && !pmark) { const b = new maplibregl.LngLatBounds(); pts.forEach(p => b.extend(p.geometry.coordinates)); pmap.fitBounds(b, { padding: 40, maxZoom: 6, animate: false }); }
  }
  async function preview(c) {
    if (!c || pv === c) return; pv = c; const img = $("#pvimg"); pvButton(); $("#pvname").textContent = `${c.name} (${c.sat})`; { const a = $("#pvserver"), u = serverUrl(c.name, c.sat); a.hidden = !u; if (u) a.href = u; } $("#pvnote").textContent = "loading..."; $("#pvnone").textContent = "";
    img.hidden = true; img.onload = () => { if (pv === c) { img.hidden = false; $("#pvnote").textContent = ""; } }; img.onerror = () => { if (pv === c) { $("#pvnone").textContent = "No picture on the server."; $("#pvnote").textContent = ""; } }; img.src = serverPicture(c);
    const at = await placeOf(c); if (pv !== c) return; if (!at) { $("#pvnote").textContent += " (place not known)"; return; }
    pmark = (pmark || new maplibregl.Marker({ color: "#d11149" })).setLngLat(at).addTo(pmap); quiet = pm === "map"; pmap.easeTo({ center: at, zoom: Math.max(pmap.getZoom(), 4), duration: 600 });
  }
  if (!state.demo) api("profile").then(me => { const s = me.settings || {}, box = $("#notifyrow input"), note = $("#notifynote"); if (!box || s.email_verified && s.email) return;   /* no confirmed address: the mail cannot be sent */
    box.checked = false; box.disabled = true; note.hidden = false; note.innerHTML = `${s.email ? "Your e-mail address is not confirmed yet" : "No e-mail address in your account"}: add or confirm one in <a href="#/account/settings">Account, Settings</a>. The Inbox tells you in any case.`; }).catch(() => {});
  onForm($("#reqform"), async (f, b) => {
    if (!chosen.size) throw Error("choose captures first"); if (chosen.size > 500) throw Error("500 captures at most");
    const data = { captures: [...chosen], methods: REQUEST_METHODS.map(m => m[0]), mask: true, reason: f.reason, ...setupData(f.setupchoice, f.priority), ...(f.notify ? { notify: true } : {}), ...(f.pages ? { pages: true } : {}) }, how = direct ? b?.value || "queue" : "request";
    if (how === "request") { if (!f.reason.trim()) throw Error("please say what it is for"); await sendRequest(edit, "processing", data); location.hash = "#/basket?requests"; return; }
    if (how === "now" && !confirm(`Process ${chosen.size} captures now, beside what is running?\n\nBoth get slower, and the machine is shared with others. Queue them instead unless it is urgent.`)) return;
    const r = await api("process", { data, mode: how }); location.hash = "#/basket?requests";
    (r.request || r.started ? inform : fail)(r.request ? `Sent as request ${r.id} for an approver: ${r.why}` : r.started ? `Request ${r.id}: ${r.started === "now" ? "processing started" : "queued"}.` : `Request ${r.id} is kept, but was not started: ${r.why}. Start it again from your requests.`);
  });
}
// ---------------------------------------------------------------- Processing setup: how captures are processed, every option with what it
// does, from hypso-workflow itself (GET api/setup, python -m hypso_workflow.schema); checked by it as it is changed. Used
// for a request (the menu Setup there: "My setup"), or saved by an admin as a profile (profiles/<name>.yaml)
const PRIORITIES = [["low", "Low"], ["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]];
let setupInfo = null, setupAsked = null;
const loadSetup = () => setupInfo ? Promise.resolve(setupInfo) : setupAsked || (setupAsked = api("setup").then(x => (setupInfo = x)).finally(() => { setupAsked = null; }));
const keepSetup = (k, v) => { try { v == null ? localStorage.removeItem("hypso." + k) : localStorage.setItem("hypso." + k, JSON.stringify(v)); } catch { /* */ } };
/* the Setup and Priority menus of a processing form; the choice: "" (standard), "p:<profile>", "mine" (the setup page's) */
function setupChoice(choice, priority) {
  const profiles = (setupInfo?.options.profiles || []).filter(p => p.ok && p.name !== "standard"), mine = read("setup", "");
  const may = setupInfo?.may || {}, fixed = setupInfo?.default_setup || "standard";
  const setupMenu = may.choose_setup === false   /* without the permission choose_setup: the default setup, set by the admins */
    ? `<label>Setup<select name="setupchoice" disabled title="The default setup, chosen by the admins (Administration,Overview). Choosing another needs the permission choose_setup"><option value="">${esc(fixed)}${fixed === "standard" ? ": OC-SMART, MACHI and DPS, masked" : ""} (the default)</option></select></label>`
    : `<label>Setup<select name="setupchoice" title="How they are processed: the profile standard, another profile, or your own setup"><option value="">standard: OC-SMART, MACHI and DPS, masked</option>${profiles.map(p => `<option value="p:${esc(p.name)}" ${choice === "p:" + p.name ? "selected" : ""}>${esc(p.name)}: ${esc(p.settings.methods.map(m => METHODS[m.method] + (m.masked ? "" : " unmasked")).join(", "))}</option>`).join("")}${mine ? `<option value="mine" ${choice === "mine" ? "selected" : ""}>My setup (Processing setup)</option>` : ""}</select></label>`;
  return `<div class="fieldgrid setupchoice">${setupMenu}
    <label>Priority<select name="priority" title="Its place in the queue: Urgent first, then High, Normal, Low; the oldest first within each. Who approves may change it">${PRIORITIES.map(([k, t]) => `<option value="${k}" ${k === (priority || "normal") ? "selected" : ""} ${k === "urgent" && !may.urgent ? "disabled" : ""}>${t}${k === "urgent" && !may.urgent ? " (needs the permission process_now)" : ""}</option>`).join("")}</select></label>
    <p class="mute small wide">Every option of the processing, with what it does: <a href="#/setup">Processing setup</a>. Captures that have all the results of the setup already are left out.</p></div>`;
}
const setupData = (choice, priority) => ({ ...(choice === "mine" && read("setup", "") ? { setup: read("setup", "") } : choice?.startsWith("p:") ? { profile: choice.slice(2) } : {}), ...(priority && priority !== "normal" ? { priority } : {}) });
const choiceOf = d => d?.setup ? "mine" : d?.profile ? "p:" + d.profile : "";
async function setupPage() {
  if (!state.user) return signIn();
  page.innerHTML = `<div class="home account wide"><h1>Processing setup</h1><p class="mute">Loading the options of the processing…</p></div>`;
  const at = location.hash; let info; try { info = await loadSetup(); } catch (e) { page.innerHTML = `<div class="home account"><h1>Processing setup</h1><p class="problem">${esc(e.message)}</p></div>`; return; }
  if (location.hash !== at) return;
  const o = info.options, docs = Object.fromEntries([...o.processing, ...o.method.map(f => ({ ...f, name: "m." + f.name }))].map(f => [f.name, f.doc]));
  const fixed = Object.fromEntries(o.methods.filter(m => m.release).map(m => [m.name, m.release])), rel = Object.fromEntries(o.releases.map(r => [r.name, r]));
  const same = (a, b) => a.length === b.length && a.every(x => b.includes(x));
  const fromSettings = st => ({ coeff_type: st.coeff_type, release: st.release, release_label: !!st.release_label, mask_flags: [...st.mask_flags], save_l1a: st.save_l1a !== false, save_l1b: !!st.save_l1b,
    methods: st.methods.map(m => ({ method: m.method, release: m.release === (fixed[m.method] || st.release) ? "" : m.release, masked: m.masked, flags: m.masked && !same(m.mask_flags, st.mask_flags) ? [...m.mask_flags] : null, derive: [...m.derive] })) });
  const standard = o.profiles.find(p => p.name === "standard" && p.ok);
  let S = read("setupState", null) || (standard ? fromSettings(standard.settings) : { coeff_type: o.defaults.coeff_type, release: o.defaults.release, release_label: false, mask_flags: [...o.defaults.mask_flags], save_l1a: true, save_l1b: false, methods: [{ method: "machi", release: "", masked: true, flags: null, derive: [] }] });
  const q = JSON.stringify, list = a => `[${a.map(x => q(x)).join(", ")}]`;
  const yaml = () => [`coeff_type: ${S.coeff_type}`, `release: ${q(S.release)}`, ...(S.release_label ? ["release_label: true"] : []), `mask_flags: ${list(S.mask_flags)}`, ...(S.save_l1a ? [] : ["save_l1a: false"]), ...(S.save_l1b ? ["save_l1b: true"] : []),
    "methods:", ...S.methods.map(m => `  - { method: ${m.method}${m.release ? `, release: ${q(m.release)}` : ""}${m.masked ? "" : ", masked: false"}${m.masked && m.flags ? `, mask_flags: ${list(m.flags)}` : ""}${m.derive.length ? `, derive: ${list(m.derive)}` : ""} }`)].join("\n") + "\n";
  const doc = (k, quiet) => docs[k] && !quiet ? `<span class="mute small setdoc">${esc(docs[k])}</span>` : "";   /* quiet: the methods after the first (their options said once) */
  const relLabel = r => `${r.id !== r.name ? `${r.id} (${r.name})` : r.name}${r.date ? `, ${r.date}` : ""}${r.default ? ", the default" : ""}${r.only_for.length ? `, ${r.only_for.map(m => METHODS[m]).join(", ")}'s` : ""}`;
  const relOptions = (cur, blank) => (blank ? `<option value="">${esc(blank)}</option>` : "") + o.releases.map(r => `<option value="${esc(r.name)}" ${r.name === cur ? "selected" : ""}>${esc(relLabel(r))}</option>`).join("");
  const flagBoxes = (on, key) => o.mask_flags.map(f => `<label class="check" title="${esc(f.doc)}"><input type="checkbox" data-${key}="${esc(f.name)}" ${on.includes(f.name) ? "checked" : ""}> ${esc(f.name)}</label>`).join("");
  const methodRow = (m, i) => { const fx = fixed[m.method], meth = o.methods.find(x => x.name === m.method);
    return `<div class="card setmethod" data-i="${i}"><div class="row"><label><b>Method</b><select data-m="method">${o.methods.map(x => `<option value="${x.name}" ${x.name === m.method ? "selected" : ""}>${METHODS[x.name] || x.name}</option>`).join("")}</select></label><span class="grow"></span><button type="button" class="small" data-m="remove" ${S.methods.length < 2 ? "disabled" : ""}>Remove</button></div>
      <p class="mute small">${esc(meth?.doc || "")} Input: ${esc(meth?.input || "")}.</p>
      <label class="check"><input type="checkbox" data-m="masked" ${m.masked ? "checked" : ""}> Masked</label>${doc("m.masked", i > 0)}
      <label>Release<select data-m="release" ${fx ? "disabled" : ""}>${fx ? `<option>${esc(relLabel(rel[fx] || { name: fx, id: fx, only_for: [] }))}</option>` : relOptions(m.release, `the profile's (${S.release})`)}</select></label>${doc("m.release", i > 0)}
      ${m.masked ? `<label class="check"><input type="checkbox" data-m="ownflags" ${m.flags ? "checked" : ""}> Its own mask flags</label>${m.flags ? `<div class="row setflags">${flagBoxes(m.flags, "mflag")}</div>` : ""}` : ""}
      ${o.algorithms.length ? `<details ${m.derive.length ? "open" : ""}><summary class="small">L2B products from it (${m.derive.length || "none"})</summary>${doc("m.derive", i > 0)}<div class="setalgs">${o.algorithms.map(a => `<label class="check" title="${esc(a.reference)}"><input type="checkbox" data-alg="${esc(a.name)}" ${m.derive.includes(a.name) ? "checked" : ""}> ${esc(a.name)} <span class="mute small">${esc(a.reference)}</span></label>`).join("")}</div></details>` : ""}</div>`; };
  page.innerHTML = `<div class="home account wide setuppage"><h1>Processing setup</h1>
    <p class="small"><a href="#/setups">All processing setups (profiles)</a>: what each does and what uses it${info.may.save ? "; change or delete them" : ""}.</p>
    <p class="mute">Choose the calibration, the masking and the atmospheric corrections; each option says what it does. The processing (hypso-workflow) checks your choices as you make them. Use the result in a processing request (Setup: My setup)${info.may.save ? ", save it as a profile" : ""} or copy it as a YAML profile.</p>
    <div class="setupgrid"><form class="setupform" id="setupform"></form><aside class="setupside"><div class="card"><div class="boxhead"><h2>Check</h2></div><p id="setcheck" class="small" role="status">…</p></div>
      <div class="card"><div class="boxhead"><h2>As a profile (YAML)</h2></div><pre id="setyaml" class="setyaml"></pre><div class="row formbtns"><button type="button" class="primary" id="setuse">Use for processing</button><button type="button" id="setcopy">Copy</button><button type="button" id="setdown">Download</button></div><p class="small mute" id="setused" role="status"></p></div>
      ${info.may.save ? `<div class="card"><div class="boxhead"><h2>Save as a profile</h2></div><p class="mute small">A new profile in profiles/, for datasets and requests (one there already is never changed: datasets and queued jobs use them).</p><form id="setsave" class="fieldgrid"><label>Name<input name="name" pattern="[a-z0-9][a-z0-9_\\-]{0,39}" maxlength="40" required placeholder="polymer_unmasked"></label><label class="wide">What it is for<textarea name="about" rows="2" maxlength="500"></textarea></label><div class="row formbtns wide"><button class="primary">Save</button><span class="problem" role="alert"></span></div></form></div>` : ""}
      <div class="card"><div class="boxhead"><h2>Rules</h2></div><ul class="small">${o.rules.map(r => `<li>${esc(r)}</li>`).join("")}</ul></div></aside></div></div>`;
  const form = $("#setupform"); form.onsubmit = e => e.preventDefault();
  let timer = 0, seq = 0;
  const check = () => { clearTimeout(timer); const text = yaml(), n = ++seq; $("#setyaml").textContent = text; $("#setcheck").textContent = "Checking…"; keepSetup("setupState", S);
    timer = setTimeout(async () => { try { const r = await api("setup/check", { text }); if (n !== seq || !$("#setcheck")) return;   /* left the page meanwhile: nothing to fill */
      $("#setcheck").innerHTML = r.ok ? `<b class="ok">✓ The processing takes it.</b> It makes, in each capture's folder:<br><span class="mute">L1C:</span> ${r.files.l1c.map(f => `<code>${esc(f)}</code>`).join(", ")}<br><span class="mute">L2A:</span> ${r.files.l2a.map(f => `<code>${esc(f)}</code>`).join(", ")}<br><span class="mute">A label after the level (.unmasked, .v2 …) marks settings other than the defaults; plain names are the defaults.</span>` : `<b class="problem">✗ ${esc(r.error)}</b>`;
      $("#setuse").disabled = !r.ok; } catch (e) { if (n === seq && $("#setcheck")) $("#setcheck").innerHTML = `<span class="problem">${esc(e.message)}</span>`; } }, 400); };
  const draw = () => { const r = rel[S.release];
    if (r && !r.coeff_types.includes(S.coeff_type)) S.coeff_type = r.coeff_types[0];
    form.innerHTML = `<section class="card"><div class="boxhead"><h2>Start from</h2></div><label>A profile<select id="setfrom"><option value="">(as it is now)</option>${o.profiles.filter(p => p.ok).map(p => `<option value="${esc(p.name)}">${esc(p.name)}</option>`).join("")}</select></label><p class="mute small" id="setabout"></p></section>
      <section class="card"><div class="boxhead"><h2>Calibration (L1)</h2></div>
        <label>Release<select data-p="release">${relOptions(S.release)}</select></label>${r ? `<span class="mute small setdoc">${esc(r.note || "")} ${esc(r.satellites.join(" and "))}${r.satellites.length < 2 ? " only" : ""}.</span>` : ""}${doc("release")}
        <label>Coefficients<select data-p="coeff_type">${(r?.coeff_types || [S.coeff_type]).map(c => `<option ${c === S.coeff_type ? "selected" : ""}>${esc(c)}</option>`).join("")}</select></label>${doc("coeff_type")}
        <label class="check"><input type="checkbox" data-p="release_label" ${S.release_label ? "checked" : ""}> Release in every file name</label>${doc("release_label")}
        <label class="check"><input type="checkbox" data-p="save_l1a" ${S.save_l1a ? "checked" : ""}> Also write the L1A</label>${doc("save_l1a")}
        <label class="check"><input type="checkbox" data-p="save_l1b" ${S.save_l1b ? "checked" : ""}> Also write the L1B</label>${doc("save_l1b")}
        <p class="mute small">Experimental calibrations (exp-&lt;name&gt;) and comparison slots come with the release folders. Until then, another release or masking already sits beside the default, in labelled files.</p></section>
      <section class="card"><div class="boxhead"><h2>Masking</h2></div>${doc("mask_flags")}<div class="setflaglist">${o.mask_flags.map(f => `<label class="check"><input type="checkbox" data-flag="${esc(f.name)}" ${S.mask_flags.includes(f.name) ? "checked" : ""}> <b>${esc(f.name)}</b> <span class="mute small">${esc(f.doc)}</span></label>`).join("")}</div></section>
      <section class="card"><div class="boxhead"><h2>Atmospheric corrections (L2)</h2></div>${doc("methods")}${S.methods.map(methodRow).join("")}<button type="button" id="setadd">Add a method</button></section>`;
    check(); };
  form.addEventListener("change", e => { const t = e.target, row = t.closest("[data-i]"), m = row && S.methods[+row.dataset.i];
    if (t.id === "setfrom") { const p = o.profiles.find(x => x.name === t.value); if (p) { S = fromSettings(p.settings); draw(); $("#setfrom").value = p.name; $("#setabout").textContent = p.about; } return; }
    if (t.dataset.p) S[t.dataset.p] = t.type === "checkbox" ? t.checked : t.value;
    else if (t.dataset.flag) S.mask_flags = o.mask_flags.map(f => f.name).filter(n => form.querySelector(`[data-flag="${n}"]`).checked);
    else if (m && t.dataset.m === "method") { m.method = t.value; if (fixed[m.method]) m.release = ""; }
    else if (m && t.dataset.m === "masked") m.masked = t.checked;
    else if (m && t.dataset.m === "release") m.release = t.value;
    else if (m && t.dataset.m === "ownflags") m.flags = t.checked ? [...S.mask_flags] : null;
    else if (m && t.dataset.mflag) m.flags = o.mask_flags.map(f => f.name).filter(n => row.querySelector(`[data-mflag="${n}"]`).checked);
    else if (m && t.dataset.alg) m.derive = o.algorithms.map(a => a.name).filter(n => row.querySelector(`[data-alg="${n}"]`).checked);
    draw(); });
  form.addEventListener("click", e => { const b = e.target.closest("button"); if (!b) return;
    if (b.id === "setadd") { const free = o.methods.find(x => !S.methods.some(m => m.method === x.name)) || o.methods[0]; S.methods.push({ method: free.name, release: "", masked: true, flags: null, derive: [] }); draw(); }
    else if (b.dataset.m === "remove") { S.methods.splice(+b.closest("[data-i]").dataset.i, 1); draw(); } });
  $("#setuse").onclick = () => { keepSetup("setup", yaml()); $("#setused").innerHTML = `Kept in this browser as <b>My setup</b>: choose it under Setup when you process: <a href="#/request">Capture processing</a>, <a href="#/basket">the basket</a>.`; };
  $("#setcopy").onclick = async () => { await copyText(yaml()); $("#setused").textContent = "Copied."; };
  $("#setdown").onclick = () => saveText("profile.yaml", yaml());
  const sv = $("#setsave"); if (sv) sv.onsubmit = async e => { e.preventDefault(); const bad = $(".problem", sv); bad.textContent = ""; try { await api("setup/save", { name: sv.name.value, about: sv.about.value, text: yaml() }); setupInfo = null; bad.textContent = `Saved as the profile ${sv.name.value}.`; } catch (err) { bad.textContent = err.message; } };
  draw();
}
const sendRequest = (edit, kind, data) => edit ? api("requests/edit", { id: edit.id, data }) : api("requests", { kind, data });
async function editRequest(id) {
  if (!state.user) return signIn();
  const at = location.hash, [own, managed] = await Promise.all([api("requests"), state.user.approves.length || state.user.role === "admin" ? api("decide") : []]); if (location.hash !== at) return;
  const r = [...own, ...managed].find(x => String(x.id) === String(id)); if (!r || !canEdit(r)) { page.innerHTML = `<div class="home account"><h1>Edit request</h1><p>This request does not exist, or cannot be changed (any more) by you. <a href="#/basket?requests">Requests</a></p></div>`; return; }
  return r.kind === "target" ? requestTarget(r) : requestProcessing(null, r);
}
const canEdit = r => { const u = state.user; if (!u) return false; if (r.user === u.name && r.status === "new") return state.may === "order"; return (u.role === "admin" || (u.approves.includes(r.kind) && r.user !== u.name)) && ["new", "accepted", "failed", "partial"].includes(r.status); };
const editButton = r => canEdit(r) ? `<a class="button" href="#/request/edit/${r.id}">Edit</a>` : "";
async function requestTarget(edit) {
  if (!mayRequest() && !edit) return needAccount("Request a target");
  const today = new Date().toISOString().slice(0, 10), later = new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10);
  page.innerHTML = `<div class="home account wide pickpage"><h1>${edit ? `Edit request ${edit.id}` : "Request a target"}</h1><p class="mute">A place that HYPSO should capture. A person decides; the satellites' passes and the weather limit what is possible.</p>
    <div class="pickgrid"><aside class="pickside"><details class="card pickfold" data-fold="target-map" ${read("fold.target-map", true) ? "open" : ""}><summary class="boxhead"><h2>Map</h2></summary><section class="latest pickmap" aria-label="Map">${mapBox("", [SITES_TOO, false], { selects: "" })}</section><p class="mute small">A click on the map sets the place. Drawing pins and regions: Go to.</p></details></aside>
    <form id="reqform" class="pickmain reqgroups">
      <details class="card pickfold" data-fold="target-where" ${read("fold.target-where", true) ? "open" : ""}><summary class="boxhead"><h2><span class="step">1</span>Where</h2></summary><div class="fieldgrid two"><label class="wide">From your pins and regions<select id="frommine"><option value="">none</option></select><small class="mute">A region gives its middle; a click on the map also sets the place.</small></label><label class="wide">Name of the target<input id="name" name="name" maxlength="80" required></label><label>Latitude<input id="lat" name="lat" type="number" min="-90" max="90" step="any" required placeholder="63.42"></label><label>Longitude<input id="lon" name="lon" type="number" min="-180" max="180" step="any" required placeholder="10.39"></label></div></details>
      <details class="card pickfold" data-fold="target-when" ${read("fold.target-when", true) ? "open" : ""}><summary class="boxhead"><h2><span class="step">2</span>When</h2></summary><div class="fieldgrid two"><label>First day<input id="from" name="from" type="date" value="${today}" required></label><label>Last day<input id="to" name="to" type="date" value="${later}" required></label></div></details>
      <details class="card pickfold" data-fold="target-what" ${read("fold.target-what", true) ? "open" : ""}><summary class="boxhead"><h2><span class="step">3</span>What</h2></summary><div class="fieldgrid three"><label>Satellite<select id="satellite" name="satellite"><option value="any">either</option><option>HYPSO-1</option><option>HYPSO-2</option></select></label><label>Captures<input id="times" name="times" type="number" min="1" max="100" value="1" required></label><label>Cloud at most (%)<input id="cloud" name="cloud" type="number" min="0" max="100" value="30" required></label></div></details>
      <details class="card pickfold" data-fold="target-why" ${read("fold.target-why", true) ? "open" : ""}><summary class="boxhead"><h2><span class="step">4</span>Why, and send</h2></summary><div class="fieldgrid"><label class="wide">What it is for, and anything special<textarea id="reason" name="reason" rows="4" maxlength="2000" required></textarea></label></div>
      <p class="problem" role="alert"></p><div class="row formbtns"><button class="primary">Send request</button><a class="button" href="#/basket?requests">Cancel</a></div></details></form></div></div>`;
  onForm($("#reqform"), async f => { await sendRequest(edit, "target", { ...f, lat: +f.lat, lon: +f.lon, times: +f.times, cloud: +f.cloud }); location.hash = "#/basket?requests"; });
  if (edit) { for (const [k, v] of Object.entries(edit.data)) if ($(`#reqform [name=${k}]`)) $(`#reqform [name=${k}]`).value = v; $("#reqform .primary").textContent = "Save changes"; }
  const map = makeMap($(".pickmap .map"), { globe: read("globe", true) }); await ready(map); if (!document.body.contains(map.getContainer())) return;
  wireBase(map); wireShow($(".pickmap"), null, () => map); wireGoto($(".pickmap"), map); showSites(map); wireGlobe($("#lglobe"), () => map);
  wireFolds($(".pickpage")); $('[data-fold="target-map"]').addEventListener("toggle", e => { if (e.target.open) map.resize(); });
  $("#reqform").addEventListener("invalid", e => { const d = e.target.closest("details"); if (d) d.open = true; }, true);   // a field left empty in a folded box: open it
  let mark; const put = () => { const a = +$("#lat").value, o = +$("#lon").value; if ($("#lat").value === "" || $("#lon").value === "" || Math.abs(a) > 90) return; mark = (mark || new maplibregl.Marker({ color: "#d11149" })).setLngLat([o, a]).addTo(map); };
  map.on("click", e => { if (map.placing) return; const w = e.lngLat.wrap(); $("#lat").value = w.lat.toFixed(4); $("#lon").value = w.lng.toFixed(4); put(); });
  const pick = $("#frommine"), fill = () => { const now = pick.value; pick.innerHTML = `<option value="">none</option>` + [["Pins", mine.list.filter(isPin)], ["Regions of interest", mine.list.filter(p => !isPin(p))]].filter(([, l]) => l.length).map(([t, l]) => `<optgroup label="${t}">${l.map(p => `<option value="${esc(String(p.id))}">${esc(p.name)}</option>`).join("")}</optgroup>`).join(""); pick.value = now; };
  loadMine().then(fill); pick.onfocus = fill;
  pick.onchange = () => { const p = mineOf(pick.value); if (!p) return; const [o, a] = placeCentre(p); $("#lat").value = a.toFixed(4); $("#lon").value = o.toFixed(4); if (!$("#name").value) $("#name").value = p.name; put(); isPin(p) ? map.flyTo({ center: [o, a], zoom: Math.max(5, map.getZoom()) }) : map.fitBounds(placeBounds(p), { padding: 60, maxZoom: 9 }); };
  $("#lat").oninput = $("#lon").oninput = put; if (edit) { put(); map.jumpTo({ center: [edit.data.lon, edit.data.lat], zoom: 5 }); }
}
const requestText = r => r.kind === "target" ? `${r.data.name} (${r.data.lat}, ${r.data.lon}), ${r.data.from} to ${r.data.to}, ${r.data.times} capture${r.data.times > 1 ? "s" : ""}, ${r.data.satellite === "any" ? "either satellite" : r.data.satellite}` : `${r.data.captures.length} capture${r.data.captures.length > 1 ? "s" : ""}: ${r.data.methods.map(m => METHODS[m]).join(", ")}${r.data.setup ? " (own setup)" : r.data.profile ? ` (${r.data.profile})` : ""}${r.data.priority && r.data.priority !== "normal" ? `, ${r.data.priority} priority` : ""}`;
// ---------------------------------------------------------------- gallery: captures one after the other, in order or at random
// SPEEDS: seconds per picture; "custom": a number typed in; 0: stays until Next (→) is pressed
const SPEEDS = [[3, "3 s"], [5, "5 s"], [8, "8 s"], [15, "15 s"], [30, "30 s"], [60, "1 min"], [120, "2 min"], [300, "5 min"], [600, "10 min"], ["custom", "Custom…"], [0, "Until Next ▶|"]], VIEWS = [["globe", "On the map"], ["map", "Picture, north up"], ["swath", "Picture, as recorded"]], ORDERS = [["new", "Newest first"], ["old", "Oldest first"], ["place", "By place"], ["near", "Nearest next"], ["random", "Random"]], MANY = [["1", "One at a time"], ["2", "2 at once"], ["3", "3 at once"], ["4", "4 at once"], ["place", "All of a place"]], GROUP_KM = 1500, GROUP_MAX = 8, KEEPS = [["0", "Only the current"], ["1", "Keep earlier ones in view"]], LABELS = [["land", "Labels and lines on arrival"], ["follow", "Labels and lines all along"]], GLINES = [["all", "All outlines"], ["current", "Only the current capture"], ["none", "No outlines"]], MOVES = [["0", "Jump"], ["0.5", "Fast move"], ["1", "Normal move"], ["2", "Slow move"], ["4", "Very slow move"]],
  ANGLES = [["0", "Straight down"], ["30", "30° off nadir"], ["45", "45° off nadir"], ["60", "60° off nadir"]], LOOKS = [["north", "North up"], ["sun", "Sun behind you"], ["tosun", "Toward the sun"], ["orbit", "Orbit around it"]],
  SATV = [["0.5", "Half the real speed"], ["1", "Real speed"], ["3", "3 times faster"], ["10", "10 times faster"], ["30", "30 times faster"], ["100", "100 times faster"], ["300", "300 times faster"], ["1000", "1000 times faster"]], SATMOST = [["1", "1 (only the one below)"], ["3", "3"], ["6", "6"], ["10", "10"], ["20", "20"], ["40", "40"]],
  SATGAP = [["1", "Not overlapping (the nearer one)"], ["0", "Overlapping too"]], SATSKIP = [["fly", "Fly on at the same speed"], ["fast", "Speed up (to the next captures)"], ["black", "Fade to black and speed up"]],
  SATFADES = [["sharp", "Sharp"], ["normal", "Normal"], ["soft", "Soft"], ["vsoft", "Very soft"]], SATDIR = [["ahead", "Ahead (along the track)"], ["side", "To the side (across the track)"]],
  STRACKS = [["glide", "Over each capture, gliding on between them"], ["captures", "Over each capture (its own track), moving to the next"], ["orbit", "Custom orbit (elements below)"], ["history", "When they were taken (each at its own time, in time order)"], ["live", "With HYPSO-2 now (its real orbit, over earlier captures)"]],
  ORBITS = [["0", "No orbit (keep the heading)"], ["5", "Slow orbit"], ["12", "Orbit"], ["24", "Fast orbit"]], CAPS = [["full", "Name, time and details"], ["short", "Name and time"], ["off", "No caption"]], ODIRS = [["cw", "Clockwise"], ["ccw", "Anticlockwise"], ["alt", "Alternate at each capture"]], TILTS = [["fixed", "Fixed angle"], ["swing", "Angle swings gently"], ["sweep", "One sweep at each capture"]], SWINGS = [["24", "Slow swing"], ["14", "Swing"], ["7", "Fast swing"]], FADES = [["0", "No fade"], ["600", "Quick fade"], ["1500", "Slow fade"]], HOPS = [["0", "Stay low"], ["1", "A little up"], ["2", "Up"], ["fit", "High: both in view"]], ZOOMS = [["0", "Fit the capture"], ["1", "A little farther"], ["2", "Farther"], ["3.5", "The region"], ["5.5", "Far out"]];
function sunAzimuth(ms, lat, lon) {          // degrees from north, east positive; good to about a degree (TODO 60)
  const r = Math.PI / 180, d = ms / 86400000 + 2440587.5 - 2451545, g = (357.529 + 0.98560028 * d) * r, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = (23.439 - 0.00000036 * d) * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L)), gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const H = (gmst * 15 + lon) * r - ra, phi = lat * r;
  return (Math.atan2(-Math.sin(H), Math.cos(phi) * Math.tan(dec) - Math.sin(phi) * Math.cos(H)) / r + 360) % 360;
}
// radio while the gallery plays, off unless chosen: stations of Radio Browser (radio-browser.info, open data, no account).
// "local": the most listened station near each capture, changed only when the gallery is more than the Range (RADIO_KM by default) from it;
// "one": a station searched for by name. Only https streams that a browser can play by itself (no HLS). Starting sound
// may need a click in the page (browsers block it otherwise): the chip then says so.
const RADIO_STAY = 3, RADIO_KM = 300, RADIO_FAR_KM = 1500;
const radio = (() => {
  let base = null, audio = null, now = null, seq = 0, set = { radio: "off", rvol: 0.6, rfade: "3", nowPlaying: true, station: null }, blocked = false, paused = false, fading = [], pre = null, live = false, why = "";   /* live: the gallery or satellite view is open (the bar shows); why: "none" when no station is in range */   // pre: the next station, already playing silently, so that it is heard during the move
  const server = async () => base || (base = "https://de1.api.radio-browser.info");   // its server list (all.api…) does not answer browsers (no CORS)
  const get = async q => { const r = await fetch(`${await server()}/json/${q}`); if (!r.ok) throw new Error("Radio Browser: " + r.status); return r.json(); };
  const playable = x => typeof x.url_resolved === "string" && x.url_resolved.startsWith("https://") && !x.hls && x.lastcheckok !== 0;
  const web = u => typeof u === "string" && /^https?:\/\/[^\s"'<>]+$/i.test(u.trim()) ? u.trim() : "";   // the station's own page: only http(s); the data is the community's
  // the community's data has placeholders ("-", "N/A") for the region: only real names are shown
  const region = x => { const r = typeof x.state === "string" ? x.state.trim() : ""; return /\p{L}{2}/u.test(r) && !/^(n\/?a|none|unknown|null)$/i.test(r) && r.toLowerCase() !== String(x.country || "").trim().toLowerCase() ? r : ""; };
  const cc = x => typeof x.countrycode === "string" && /^[A-Z]{2}$/i.test(x.countrycode.trim()) ? x.countrycode.trim().toUpperCase() : "";
  const where = x => [region(x), cc(x)].filter(Boolean).join(", ");
  const label = x => { const w = where(x); return `${x.name.trim()}${w ? ` (${w})` : ""}`; };
  let countries = null; const country = c => { try { countries ||= new Intl.DisplayNames(undefined, { type: "region" }); return c ? countries.of(c) || c : ""; } catch { return c || ""; } };
  const vol = () => Math.max(0, Math.min(1, +set.rvol || 0.6));
  const km = (a, b, c, d) => { const r = Math.PI / 180, h = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
  const near = (lat, lon, dist) => get(`stations/search?geo_lat=${lat.toFixed(3)}&geo_long=${lon.toFixed(3)}&geo_distance=${dist * 1000}&has_geo_info=true&is_https=true&hidebroken=true&order=clickcount&reverse=true&limit=60`).then(l => l.filter(playable));
  // the stations that played, newest first, kept in this browser (at most 50)
  const history = () => { const l = read("radioLog", []); return Array.isArray(l) ? l : []; };
  const logged = x => { const l = history().filter((e, k) => !(k === 0 && e.uuid === x.stationuuid)); l.unshift({ t: Date.now(), uuid: x.stationuuid, name: x.name.trim(), region: region(x), cc: cc(x), home: web(x.homepage) }); try { localStorage.setItem("hypso.radioLog", JSON.stringify(l.slice(0, 50))); } catch { /* */ } drawHistory(); };
  // the history: grouped by day, each station with its flag, its page, where it is, when, and a button to play it again
  function drawHistory() {
    const ol = $("#ghist"); if (!ol) return; const l = history().filter(e => e && typeof e.uuid === "string" && typeof e.name === "string"); ol.replaceChildren(); $("#ghistclear")?.toggleAttribute("disabled", !l.length);
    if (!l.length) { const li = document.createElement("li"); li.className = "hempty"; li.textContent = "No stations yet. They are listed here as they play."; ol.append(li); return; }
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const day = t => { const d = new Date(t), today = new Date(); today.setHours(0, 0, 0, 0); const k = Math.round((today - new Date(d).setHours(0, 0, 0, 0)) / 864e5); return k === 0 ? "Today" : k === 1 ? "Yesterday" : d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }); };
    let last = "";
    for (const [k, e] of l.entries()) {
      const d = day(e.t); if (d !== last) { last = d; ol.append(el("li", "hday", d)); }
      const playing = k === 0 && now?.stationuuid === e.uuid && set.radio !== "off", li = el("li", "hrow" + (playing ? " now" : "")), c = e.cc || (e.region === undefined ? (/\(([^()]*)\)\s*$/.exec(e.name)?.[1].split(", ").pop() || "") : "");
      const name = e.region === undefined ? e.name.replace(/\s*\([^()]*\)\s*$/, "") : e.name;   // entries from before: "Name (region, CC)"
      const f = el("abbr", "hcc" + (c ? "" : " none"), c || "?"); f.title = country(c) || "Country not known";
      const body = el("span", "hbody"), h = web(e.home), top = h ? el("a", "hname", name) : el("span", "hname", name); if (h) { top.href = h; top.target = "_blank"; top.rel = "noopener noreferrer"; top.title = `${name}: the station's page`; }
      const t = el("time", "", new Date(e.t).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })); t.dateTime = new Date(e.t).toISOString();
      const sub = el("span", "hsub"); sub.append([e.region, country(c)].filter(Boolean).join(", ") || "Place not known", " · ", t); if (playing) sub.prepend(el("b", "hnow", "Now playing"), " · ");
      body.append(top, sub);
      const b = el("button", "hplay", playing ? "♪" : "▶"); b.type = "button"; b.dataset.replay = e.uuid; b.dataset.name = name + (c ? ` (${c})` : ""); b.disabled = playing; b.title = playing ? "Playing now" : `Play ${name} again (as the one station)`; b.setAttribute("aria-label", b.title);
      li.append(f, body, b); ol.append(li);
    }
  }
  let told;
  function show() {
    const st = set.radio !== "off" && !blocked ? now : null; if (st !== told) { told = st; api.onstation?.(st); }
    const el = $("#gradio"), line = $("#gnow"), on = set.radio !== "off" && !!now, home = now ? web(now.homepage) : "";
    if (el) { el.hidden = !live || set.radio === "off"; if (!el.hidden) { const a = $(".rname", el), tx = document.createElement("span"); tx.className = "rtext";   /* the bar: there while the radio is on, a station playing or not */
      tx.textContent = !now ? (why === "none" ? "No station in range" : "Radio: looking for a station…") : blocked ? "Radio: click ▶ to start" : label(now); a.replaceChildren(tx); requestAnimationFrame(() => radioScroll(el)); el.classList.toggle("quiet", !now);
      if (now && home && !blocked) a.href = home; else a.removeAttribute("href"); a.title = !now ? (why === "none" ? `No station of Radio Browser within ${range()} km (the open sea, or empty land); see Range and No station in range in the Radio tab` : "Radio Browser is asked for a station near here") : blocked ? "The browser waits for a click before it plays sound" : home ? `${label(now)}: the station's page (Radio Browser)` : `${label(now)} (Radio Browser)`;
      const b = $(".rpause", el); b.disabled = !now; b.innerHTML = paused || blocked ? '▶<span class="xl"> Play</span>' : '❚❚<span class="xl"> Pause</span>'; b.setAttribute("aria-label", paused || blocked ? "Play the radio" : "Pause the radio"); b.title = b.getAttribute("aria-label"); } }
    if (line) { line.hidden = !on || !set.nowPlaying || blocked; if (!line.hidden) { line.textContent = "♪ Now playing: "; if (home) { const a = document.createElement("a"); a.href = home; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = label(now); line.append(a); } else line.append(label(now)); if (paused) line.append(" (paused)"); } }
  }
  const quiet = a => { a.pause(); a.removeAttribute("src"); a.load(); };
  const drop = () => { if (pre) { clearTimeout(pre.timer); if (pre.a) quiet(pre.a); pre = null; } };
  // the old station fades out from the start (t0) over secs; the new one fades in from when it plays, to be full at t0 + secs
  function fadeOut(old, t0, secs) {
    const v0 = old.volume, f = { old, timer: 0 }; fading.push(f);
    f.timer = setInterval(() => { const p = Math.min(1, (performance.now() - t0) / (secs * 1000)); old.volume = v0 * (1 - p); if (p >= 1) { clearInterval(f.timer); quiet(old); fading = fading.filter(x => x !== f); } }, 50);
  }
  function fadeIn(a, t0, secs) {
    const start = performance.now(), end = Math.max(t0 + secs * 1000, start + 600), f = { old: null, timer: 0 }; fading.push(f);
    f.timer = setInterval(() => { const p = Math.min(1, (performance.now() - start) / (end - start)); if (audio === a) a.volume = vol() * p; if (p >= 1) { clearInterval(f.timer); fading = fading.filter(x => x !== f); } }, 50);
  }
  function play(x, secs = +set.rfade || 0, rise = false) {
    if (audio && now?.stationuuid === x.stationuuid && audio.src === x.url_resolved) { audio.volume = vol(); paused = false; audio.play().then(() => { blocked = false; show(); }, e => { blocked = e?.name === "NotAllowedError"; show(); }); return show(); }
    const ready = pre && pre.uuid === x.stationuuid && pre.a && !pre.a.paused ? pre.a : null; if (pre && !ready) drop(); else if (ready) { clearTimeout(pre.timer); pre = null; }
    const old = audio && !audio.paused ? audio : null, t0 = performance.now(), a = ready || new Audio(); if (!ready) { a.preload = "none"; a.src = x.url_resolved; } a.volume = (old || rise) && secs ? 0 : vol();
    if (old) { if (secs) fadeOut(old, t0, secs); else quiet(old); } else if (audio) quiet(audio);
    audio = a; now = x; why = ""; paused = false; stays = 0; fetch(`${base}/json/url/${encodeURIComponent(x.stationuuid)}`).catch(() => {});   // the click count Radio Browser asks clients for
    a.onerror = () => { if (audio !== a) return; skip.add(x.stationuuid); if (set.radio === "local") now = null; show(); };
    if (ready) { logged(x); if ((old || rise) && secs) fadeIn(a, t0, secs); else a.volume = vol(); return show(); }
    a.play().then(() => { blocked = false; logged(x); if ((old || rise) && secs) fadeIn(a, t0, secs); else a.volume = vol(); show(); }, e => { blocked = e?.name === "NotAllowedError"; show(); });
    show();
  }
  const skip = new Set();                      // stations that would not play, not tried again
  const ahead = new Map();                     // capture name -> its station (a promise), looked up before the move to it
  // variety: a station stays for at most RADIO_STAY captures in a row; the next one is drawn from all the stations near, weighted gently by how much
  // they are listened to, and not one of the last few played (a third of the number near, at most 12)
  let stays = 0;
  const range = () => Math.max(25, Math.min(3000, +set.rrange || RADIO_KM));   // km: the setting Range
  const keeps = c => now && stays < RADIO_STAY - 1 && now.geo_lat != null && !skip.has(now.stationuuid) && km(c.lat, c.lon, now.geo_lat, now.geo_long) <= range();
  const lists = new Map();                     // capture name -> the stations near it (a promise)
  const nearby = c => {
    const r = range(), far = set.srsea === "far" || set.srsea === "ahead", key = `${c.name}@${r}${far ? "+far" : ""}`;   // farther away (up to RADIO_FAR_KM) only when chosen for no station in range
    if (!lists.has(key)) { const p = (async () => { let l = await near(c.lat, c.lon, r); if (far && l.length < 3 && r < RADIO_FAR_KM) l = l.concat(await near(c.lat, c.lon, RADIO_FAR_KM)); return l; })();
      lists.set(key, p); p.catch(() => lists.delete(key)); if (lists.size > 60) lists.delete(lists.keys().next().value); }
    return lists.get(key);
  };
  const pick = l => {
    l = l.filter(x => !skip.has(x.stationuuid)); const lately = new Set(history().slice(0, Math.min(12, Math.floor(l.length / 3))).map(e => e.uuid)); const fresh = l.filter(x => !lately.has(x.stationuuid) && x.stationuuid !== now?.stationuuid), from = fresh.length ? fresh : l.filter(x => x.stationuuid !== now?.stationuuid).length ? l.filter(x => x.stationuuid !== now?.stationuuid) : l;
    if (!from.length) return null; const w = from.map(x => Math.sqrt((+x.clickcount || 0) + 4)); let r = Math.random() * w.reduce((a, b) => a + b, 0);
    for (const [k, x] of from.entries()) if ((r -= w[k]) <= 0) return x; return from.at(-1);
  };
  const aheadKey = c => `${c.name}@${range()}${set.srsea === "far" || set.srsea === "ahead" ? "+far" : ""}`;
  const lookup = c => {                        // the pick for c, the same until it is used (so the station made ready before the move is the one that plays)
    const k = aheadKey(c); if (!ahead.has(k)) { const p = nearby(c).then(pick); ahead.set(k, p); p.catch(() => ahead.delete(k)); if (ahead.size > 40) ahead.delete(ahead.keys().next().value); }
    return ahead.get(k);
  };
  function prepare(c, inSecs = 0) {           // inSecs: in how long the move to c starts (0: not known, e.g. until Next)
    drop(); if (set.radio !== "local" || c?.lat == null || c?.lon == null || keeps(c) || !+set.rfade || blocked) return;
    const mine = pre = { uuid: null, a: null, timer: 0 };
    lookup(c).then(x => { if (pre !== mine || !x || skip.has(x.stationuuid) || x.stationuuid === now?.stationuuid) return; mine.uuid = x.stationuuid;
      mine.timer = setTimeout(() => { if (pre !== mine) return; const a = new Audio(); a.preload = "none"; a.src = x.url_resolved; a.volume = 0; mine.a = a; a.onerror = () => { if (pre === mine) drop(); }; a.play().catch(() => { if (pre === mine) drop(); }); }, Math.max(0, inSecs - 8) * 1000);
    }).catch(() => {});
  }
  async function at(c, move = 0, next = null, inSecs = 0) {   // move: seconds the camera flies to c (the stations cross over during it); next: the capture after c
    if (set.radio !== "local" || c?.lat == null || c?.lon == null) return;
    if (keeps(c)) { stays++; return prepare(next, inSecs); }
    const n = ++seq, t0 = performance.now();
    try {
      const x = await lookup(c); ahead.delete(aheadKey(c)); if (n !== seq || set.radio !== "local") return;
      if (!x) { if (now && set.srsea !== "keep") silence(Math.max(2, +set.rfade || 0)); else if (!now && why !== "none") { why = "none"; show(); } return prepare(next, inSecs); }   // none in range: fade out, or keep the last one
      if (skip.has(x.stationuuid)) return;
      const left = move - (performance.now() - t0) / 1000, secs = !(+set.rfade) ? 0 : move ? Math.max(1, left) : +set.rfade; play(x, secs); prepare(next, inSecs);
    } catch { /* no radio then */ }
  }
  // satellite view: the stations near the point under the satellite (within the range), one staying for `every` seconds (0: until it is out of
  // range); with none in range (the open sea, empty land) the last one fades away, or with sea "keep" plays on until one is in range again
  const cells = new Map(); let since = 0, checked = 0, busy = false;
  const cellOf = (lat, lon) => { const r = range(), la = Math.round(lat / 2) * 2, lo = Math.round(lon / 2) * 2, k = `${la},${lo}@${r}`;   // 2° cells, each asked once
    if (!cells.has(k)) { const p = near(la, lo, r + 170); cells.set(k, p); p.catch(() => cells.delete(k)); if (cells.size > 300) cells.delete(cells.keys().next().value); }
    return cells.get(k); };
  function silence(secs) { seq++; drop(); if (audio) { if (!audio.paused && secs) fadeOut(audio, performance.now(), secs); else quiet(audio); } audio = null; now = null; why = "none"; blocked = false; show(); }
  const farCells = new Map();
  const farOf = (lat, lon) => { const la = Math.round(lat / 10) * 10, lo = Math.round(lon / 10) * 10, k = `${la},${lo}`;   // 10° cells, for the nearest farther away
    if (!farCells.has(k)) { const p = near(la, lo, RADIO_FAR_KM + 800); farCells.set(k, p); p.catch(() => farCells.delete(k)); if (farCells.size > 100) farCells.delete(farCells.keys().next().value); }
    return farCells.get(k); };
  let heldAhead = 0, triedAhead = 0;         // sea "ahead": a station from farther along the orbit, held (heldAhead: up to this far from it, km) until one is in range here or it is passed
  async function ground(lat, lon, every = 0, sea = "fade", ahead = null) {   // ahead: km -> [lon, lat] that far on along the track
    const t = performance.now(); if (set.radio !== "local" || busy || t - checked < 1000 || !Number.isFinite(lat) || !Number.isFinite(lon)) return; checked = t; busy = true;
    try {
      let reach = range(), l = (await cellOf(lat, lon)).filter(x => x.geo_lat != null && km(lat, lon, x.geo_lat, x.geo_long) <= reach);
      if (!l.length && sea === "far" && reach < RADIO_FAR_KM) { reach = RADIO_FAR_KM; l = (await farOf(lat, lon)).filter(x => x.geo_lat != null && km(lat, lon, x.geo_lat, x.geo_long) <= reach); }
      if (set.radio !== "local") return;
      const fade = Math.max(2, +set.rfade || 0);
      if (!l.length && sea === "ahead" && ahead) {
        if (now && heldAhead && now.geo_lat != null && km(lat, lon, now.geo_lat, now.geo_long) <= heldAhead) return; if (performance.now() - triedAhead < 5000) return; triedAhead = performance.now();
        for (let d = 300; d <= 6000; d += 300) {                // the first place on along the orbit with a station in range
          const q = ahead(d); if (!q) break; const r = range(), l2 = (await cellOf(q[1], q[0])).filter(x => x.geo_lat != null && km(q[1], q[0], x.geo_lat, x.geo_long) <= r); if (set.radio !== "local") return;
          if (l2.length) { const x = pick(l2); if (x && x.stationuuid !== now?.stationuuid) { since = performance.now(); seq++; play(x, fade, !now); } const y = x || now; heldAhead = y?.geo_lat != null ? km(lat, lon, y.geo_lat, y.geo_long) + r : 0; return; }
        }
      }
      if (l.length) heldAhead = 0;
      if (!l.length) { if (now && sea !== "keep") silence(fade); else if (!now && why !== "none") { why = "none"; show(); } return; }
      const inRange = now && now.geo_lat != null && !skip.has(now.stationuuid) && km(lat, lon, now.geo_lat, now.geo_long) <= reach;
      if (now && !blocked && (every ? performance.now() - since < every * 1000 : inRange)) return;
      const x = pick(l); since = performance.now(); if (!x || x.stationuuid === now?.stationuuid) return;
      seq++; play(x, fade, !now);
    } catch { /* no radio then */ } finally { busy = false; }
  }
  function stop() { seq++; drop(); for (const f of fading) { clearInterval(f.timer); if (f.old) quiet(f.old); } fading = []; if (audio) quiet(audio); now = null; why = ""; live = false; blocked = false; show(); drawHistory(); }
  const api = {
    onstation: null,             // the gallery puts the station on the map
    session: "off",              // the radio chosen since the page was opened
    use(s2) { set = s2; drawHistory(); if (set.radio === "off") return stop(); live = true; if (audio) audio.volume = vol(); if (set.radio === "one" && set.station) get(`stations/byuuid/${encodeURIComponent(set.station)}`).then(l => { if (set.radio === "one" && l[0] && playable(l[0])) play(l[0]); }).catch(() => {}); else if (set.radio === "local") { now = null; } show(); },
    at, prepare, ground, stop, show, drawHistory, label, search: q => get(`stations/search?name=${encodeURIComponent(q)}&is_https=true&hidebroken=true&order=clickcount&reverse=true&limit=20`).then(l => l.filter(playable)),
    toggle() { if (!audio || !now) return; if (blocked || audio.paused) play(now); else { audio.pause(); paused = true; show(); } },
    volume(v) { set.rvol = v; if (audio && !fading.length) audio.volume = v; },
    clear() { try { localStorage.removeItem("hypso.radioLog"); } catch { /* */ } drawHistory(); },
    info: () => ({ playing: !!audio && !audio.paused, src: audio?.src || "", time: audio?.currentTime || 0, volume: audio?.volume ?? 0, fading: fading.length, out: fading.filter(f => f.old).map(f => +f.old.volume.toFixed(2)), station: now ? label(now) : "" }),   // for tests
  };
  return api;
})();
let satFlying = () => false;                /* true while a gallery flies in satellite view, which has its own keys */
state.gallery = null;                         // the running show, stopped on leaving
// the gallery of the explorer, on its map or as pictures
function slideView({ map, overlay, dataset, stage, list: captures, onSlide, product }) {
  const set = { order: "new", view: "globe", speed: 5, move: "1", many: "1", keep: "0", labels: "follow", product: "l1c", angle: "0", look: "north", orbit: "12", zoom: "0", odir: "cw", tilt: "fixed", fade: "0", hop: "2", cap: "full", swing: "14", lines: "all", strack: "history", salt: "540", sinc: "97.5", snode: "23", su: "60", ssun: "noon", snight: "1", ssunsky: "1", satv: "10", srchg: "60", srsea: "fade", rrange: "300", satdir: "ahead", satmost: "10", satgap: "1", ssweep: "1", scraft: "auto", ssize: "m", sreveal: "1", sslow: "800", safter: "3", sskip: "fast", sfin: "normal", sfout: "normal", radio: "off", rvol: 0.6, rfade: "3", nowPlaying: true, radioPin: false, station: null, stationName: "", ...read("gallery", {}) }; set.radio = radio.session; /* the radio is off on each visit until it is chosen in the settings (a click, so the browser lets it play); kept while the page is open */ if (set.v !== 2) { set.labels = "land"; set.v = 2; } if (!GLINES.some(a => a[0] === set.lines)) set.lines = "all"; if (!CAPS.some(a => a[0] === set.cap)) set.cap = "full"; if (!HOPS.some(a => a[0] === set.hop)) set.hop = "2"; if (!FADES.some(a => a[0] === set.fade)) set.fade = "0"; if (!ODIRS.some(a => a[0] === set.odir)) set.odir = "cw"; if (!TILTS.some(a => a[0] === set.tilt)) set.tilt = "fixed"; if (!SWINGS.some(a => a[0] === set.swing)) set.swing = "14"; if (!ORBITS.some(a => a[0] === set.orbit)) set.orbit = "12"; if (!ZOOMS.some(a => a[0] === set.zoom)) set.zoom = "0"; if (!ANGLES.some(a => a[0] === set.angle)) set.angle = "0"; if (!LOOKS.some(a => a[0] === set.look)) set.look = "north"; if (!MANY.some(m => m[0] === set.many)) set.many = "1"; if (!MOVES.some(m => m[0] === set.move)) set.move = "1"; if (!ORDERS.some(o => o[0] === set.order)) set.order = "new"; if (set.view === "flat" || !VIEWS.some(v => v[0] === set.view)) set.view = "globe"; if (!(Number.isFinite(set.speed) && set.speed >= 0 && set.speed <= 3600)) set.speed = 5;   // any whole number of seconds (Custom), 0: until Next
  const opts = (l, now) => l.map(([k, t]) => `<option value="${k}" ${k === now ? "selected" : ""}>${t}</option>`).join(""), has = hasPicture, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (set.look === "sat") set.look = "north";   // the satellite view was a look of the gallery; now a view of its own
  let satMode = false;                         // the satellite view (the same stage, another view)
  function liveLock() {                        // flying with HYPSO now goes in real time: no faster, slower, skipping or rewinding
    const live = satMode && set.strack === "live", why = live ? "Off while flying with HYPSO-2 in real time" : "";
    for (const b of [...["gprev", "grw", "gff", "gnext", "gsatv"].map(id => document.getElementById(id)), ...document.querySelectorAll("[data-fs=gprev], [data-fs=grw], [data-fs=gff], [data-fs=gnext]")]) if (b) { b.disabled = live; b.classList.toggle("livelocked", live); if (live) b.dataset.title ??= b.title, b.title = why; else if (b.dataset.title != null) { b.title = b.dataset.title; delete b.dataset.title; } }
    const g = document.getElementById("glive"); if (g) g.setAttribute("aria-pressed", String(live));
  }
  const keepSet = () => { try { localStorage.setItem("hypso.gallery", JSON.stringify(set)); } catch { /* */ } };
  const src = c => pictureUrl(c, set.product, dataset, set.view !== "swath");
  let on = false, every = [], all = [], list = [], groups = [], at = 0, timer = null, playing = !calm, shown = 0, before = null, moving = false, orbited = false, moved = [];
  const bearingFor = c => set.look === "north" ? 0 : (sunAzimuth(c.ms, c.lat, c.lon) + (set.look === "tosun" ? 0 : 180)) % 360;   // MapLibre's bearing: the way the view faces
  // the camera, when it moves by itself (orbit, or the angle swinging): one loop for the turning, the swinging and the flights between
  // captures, so that the turning never stops or jumps; the flight eases only the place and the zoom, out and in on long ones
  const drv = { on: false, last: 0, bearing: 0, flight: null, hold: null, swing0: 0, sign: 1, stay0: 0, dir: 0 };   // dir: the sweep at this capture, +1 up, -1 down
  const driven = () => onMap() && !calm && !satMode && (set.look === "orbit" || set.tilt !== "fixed");
  const rate = () => set.look === "orbit" && playing ? +set.orbit * drv.sign : 0;   // drv.sign: +1 clockwise, -1 anticlockwise, in between while it turns round
  const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2, turn = (a, b) => ((b - a) % 360 + 540) % 360 - 180;
  function camFrame(now) {
    if (!drv.on) return; const dt = Math.min(.1, (now - drv.last) / 1000); drv.last = now; let center = drv.hold?.center, zoom = drv.hold?.zoom, f = drv.flight;
    if (set.look === "orbit") drv.bearing += rate() * dt;
    if (f) {
      const t = Math.min(1, (now - f.t0) / f.dur), e = ease(t), dl = turn(f.from.center[0], f.to.center[0]);
      center = [f.from.center[0] + dl * e, f.from.center[1] + (f.to.center[1] - f.from.center[1]) * e];
      zoom = t < .5 ? f.from.zoom + (f.mid - f.from.zoom) * ease(t * 2) : f.mid + (f.to.zoom - f.mid) * ease(t * 2 - 1);
      if (set.look !== "orbit") drv.bearing = f.from.bearing + turn(f.from.bearing, f.to.bearing) * e;
      drv.sign = f.fromSign + (f.toSign - f.fromSign) * e;   // alternating: slows, stops and turns the other way during the flight
      if (t >= 1) { drv.flight = null; drv.hold = { center: f.to.center, zoom: f.to.zoom }; drv.stay0 = now; drv.dir = -(drv.dir || -1); f.done(); }
    }
    const base = +set.angle, sweep = () => { const d = drv.dir || 1; if (drv.flight) return base + 12 * d; const p = Math.min(1, (now - drv.stay0) / (1000 * (+set.speed || 30))); return base + 12 * d * (2 * ease(p) - 1); };   // sweep: from one side to the other over the stay, the next capture back again
    const pitch = Math.max(0, Math.min(60, set.tilt === "swing" ? base + 12 * Math.sin((now - drv.swing0) / 1000 * 2 * Math.PI / +set.swing) : set.tilt === "sweep" ? sweep() : base));
    if (center) map.jumpTo({ center, zoom, bearing: drv.bearing, pitch });
    if (!drv.flight && !playing) { drv.on = false; return; }      // paused: the camera stays where it is
    requestAnimationFrame(camFrame);
  }
  const drive = () => { if (drv.on) return; drv.on = true; drv.last = performance.now(); if (!drv.swing0) drv.swing0 = drv.last; if (!drv.stay0) { drv.stay0 = drv.last; drv.dir = drv.dir || 1; } requestAnimationFrame(camFrame); };
  const stopDriving = () => { drv.on = false; drv.flight = null; };
  const peak = (a, b, za, zb) => {             // the zoom at the highest point of a move: set.hop levels out, or high enough to see both
    const d = Math.hypot(turn(a[0], b[0]) * Math.cos(b[1] * Math.PI / 180), b[1] - a[1]), low = Math.min(za, zb), fit = Math.log2(360 / Math.max(d * 2.2, 1e-6));
    return Math.max(1, set.hop === "fit" ? Math.min(low, fit) : Math.max(low - +set.hop, Math.min(low, fit)));
  };
  const onMap = () => set.view === "globe", live = n => on && n === shown && document.body.contains(stage), bar = $(".gbar i", stage);
  function gather() {
    every = captures().filter(c => c.processed && c.hasImages); all = every.filter(c => has(c, set.product));
    $("#product").innerHTML = productOptions(set.product, every);
    $("#gnone").hidden = !!all.length; $(".gcap", stage).hidden = !all.length; if (!all.length) { labelled = []; labels.innerHTML = ""; grid.hidden = true; groups = []; list = []; $("#gcount").textContent = ""; $("#gpic").hidden = true; clearTimeout(timer); overlay.set({ chosen: null }); }
  }
  // always on to the nearest one not shown yet (distance on the sphere; at the same place the next in time)
  function nearest(start) {
    const P = c => { const a = c.lat * Math.PI / 180, o = c.lon * Math.PI / 180; return [Math.cos(a) * Math.cos(o), Math.cos(a) * Math.sin(o), Math.sin(a)]; }, rest = all.filter(c => c !== start && c.lon != null).map(c => [c, P(c)]), out = start ? [start] : [];
    let here = start && start.lon != null ? P(start) : rest[0]?.[1], t = start?.ms ?? 0;
    while (rest.length) { let best = 0, d0 = Infinity; rest.forEach(([c, v], i) => { const d = Math.round(1e6 * (1 - v[0] * here[0] - v[1] * here[1] - v[2] * here[2])) + Math.min(0.99, Math.abs(c.ms - t) / 1e13); if (d < d0) { d0 = d; best = i; } }); const [[c, v]] = rest.splice(best, 1); out.push(c); here = v; t = c.ms; }
    return out;
  }
  const clear = fpClear;
  const apart = (a, b) => { const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(x))); };
  // several at once: each with its nearest ones that are not shown yet, not too far away; or all of about the same place
  function group() {
    if (set.many === "1" || !onMap()) return list.map(c => [c]);
    const left = new Set(list), out = [], far = set.many === "place" ? 60 : GROUP_KM, most = set.many === "place" ? GROUP_MAX : +set.many;
    for (const c of list) { if (!left.has(c)) continue; left.delete(c); if (c.lon == null) { out.push([c]); continue; } const near = []; for (const [d, x] of [...left].filter(x => x.lon != null).map(x => [apart(c, x), x]).filter(x => x[0] < far).sort((a, b) => a[0] - b[0])) { if (near.length >= most - 1) break; if (set.many === "place" || (d >= 60 && clear(c, x) && near.every(y => apart(x, y) >= 60 && clear(x, y)))) near.push(x); } near.forEach(x => left.delete(x)); out.push([c, ...near]); }
    return out;
  }
  const current = () => groups[at]?.[0];
  const arrange = first => {
    const now = first || current(), by = (a, b) => set.order === "new" ? b.ms - a.ms : set.order === "old" ? a.ms - b.ms : place(a).localeCompare(place(b)) || b.ms - a.ms;
    list = set.order === "random" ? shuffled(all) : set.order === "near" ? nearest(all.includes(now) ? now : [...all].sort((a, b) => b.ms - a.ms)[0]) : [...all].sort(by);
    const i = list.indexOf(now); if (set.order === "random" && i > 0) { list.splice(i, 1); list.unshift(now); }
    groups = group(); at = Math.max(0, groups.findIndex(g => g.includes(now)));
  };
  // labels at the sides of the map, with a line to each capture; they follow the map
  const labels = $(".slabels", stage), grid = $(".sgrid", stage); let labelled = [], frame = 0;
  function drawLabels() {
    if (labelled.length < 2 || !onMap() || !on) { labels.innerHTML = ""; return; }
    const W = stage.clientWidth, H = stage.clientHeight, top = 70, bottom = H - 150, w = W < 700 ? 150 : 250, pts = labelled.map(c => ({ c, p: map.project([c.lon, c.lat]) })).sort((a, b) => a.p.x - b.p.x), half = Math.ceil(pts.length / 2);
    const side = (l, left) => l.sort((a, b) => a.p.y - b.p.y).map((q, k) => { const room = (bottom - top) / l.length; return { ...q, x: left ? 14 : W - w - 14, y: Math.max(top, Math.min(bottom - 64, top + room * k + room / 2 - 30)), left }; });
    const spots = [...side(pts.slice(0, half), true), ...side(pts.slice(half), false)];
    labels.innerHTML = `<svg width="${W}" height="${H}" aria-hidden="true">${spots.map(q => `<line x1="${q.left ? q.x + w : q.x}" y1="${q.y + 24}" x2="${q.p.x}" y2="${q.p.y}"/><circle cx="${q.p.x}" cy="${q.p.y}" r="5"/>`).join("")}</svg>${spots.map(q => `<a class="slabel" style="left:${q.x}px;top:${q.y}px;width:${w}px" href="#/captures/${encodeURIComponent(q.c.name)}"><b>${esc(place(q.c))}</b><span>${esc(stamp(q.c).slice(0, 16))}</span></a>`).join("")}`;
  }
  map.on("move", () => { if (on && labelled.length > 1 && !frame) frame = requestAnimationFrame(() => { frame = 0; drawLabels(); }); });   // at most once a frame, and never put off: the map moves every frame while it flies
  function captionMany(g) {
    const days = g.map(c => c.ms).sort((a, b) => a - b), d = t => new Date(t).toISOString().slice(0, 10), names = uniq(g, c => [place(c)]);
    $("#gtitle").innerHTML = `${esc(names.length === 1 ? names[0] : `${g.length} captures`)}<span class="when">${d(days[0]) === d(days.at(-1)) ? d(days[0]) : `${d(days[0])} to ${d(days.at(-1))}`}</span>`; $("#gsub").textContent = names.length === 1 ? `${g.length} captures` : names.join(" | "); $("#gtags").innerHTML = ""; $("#gcount").textContent = set.order === "random" ? "" : `${at + 1} of ${groups.length}`; onSlide(g[0]);
  }
  function caption(c) { $("#gtitle").innerHTML = `<a href="#/captures/${encodeURIComponent(c.name)}">${heading(c)}</a>`; $("#gsub").textContent = [c.name, c.satellite, latlon(c), state.facts[c.name] ? `water ${percent(factOf(c, "clear_water"))}` : ""].filter(Boolean).join(" | "); $("#gtags").innerHTML = tags(c) + variantBadge(c, set.product) + favButton(c); $("#gcount").textContent = set.order === "random" ? "" : `${at + 1} of ${groups.length}`; onSlide(c); }
  const still = () => { clearTimeout(timer); bar.style.transition = "none"; bar.style.width = "0"; };
  /* Satellite view: the camera at the satellite's height (the zoom that height gives, farther when off nadir), looking
     down or leaning ahead or to the side. Two tracks:
     - over each capture: along the capture's own track (the long axis of its outline, southward as HYPSO's daytime
       passes), from before it to after it, at the real ground speed or a multiple; then on to the next capture;
     - custom orbit: a circular orbit from elements set here (height, inclination, longitude of the ascending node, start),
       the Earth turning under it, without end.
     The capture under the centre of the view is lit and captioned as it goes by, and the local radio follows it. */
  const MU = 398600.4418, RE = 6371, OMEGA_E = 7.2921159e-5, D2R = Math.PI / 180, SLEW = 6;   // SLEW: degrees ahead at the start of a scan, back at its end
  const slewKm = () => satKm() * Math.tan(SLEW * D2R);
  // the satellite's clock: custom orbit from when it started (now), a pass at the capture's own time (over its middle)
  let satEpoch = Date.now();
  const satTime = me => me?.live ? me.T0 + me.sim * 1000 : me?.hist ? me.T + me.sim * 1000 : me?.orbit ? satEpoch + me.sim * 1000 : me?.lit?.time && me.p ? Date.parse(me.lit.time) + (trackOf(me.lit)?.alongOf(me.p) || 0) / groundSpeed() * 1000 : Date.now();
  // night side and sun as chosen for the satellite view, at its time; back to the map's own choices when it ends
  function satSky(on) {
    if (on) { map.nightForce = set.snight !== "0"; map.sunForce = set.ssunsky !== "0"; map.nightAt = () => satTime(sat); }
    else { map.nightForce = map.sunForce = undefined; map.nightAt = null; }
    showNight(map);
  }
  // the sun seen from the satellite, in the ground frame (x east, y south, z up) at the point below it; null in the Earth's shadow
  function satSun(me) {
    const sun = sunAt(satTime(me)), a = sun.lat * D2R, b = sun.lon * D2R, v = [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)], la = me.p[1] * D2R, lo = me.p[0] * D2R;
    const E = -Math.sin(lo) * v[0] + Math.cos(lo) * v[1], N = -Math.sin(la) * Math.cos(lo) * v[0] - Math.sin(la) * Math.sin(lo) * v[1] + Math.cos(la) * v[2], U = Math.cos(la) * Math.cos(lo) * v[0] + Math.cos(la) * Math.sin(lo) * v[1] + Math.sin(la) * v[2];
    return U < 0 && Math.sqrt(1 - U * U) < RE / (RE + satKm()) ? null : [E, -N, U];
  }
  const dayAt = (c, ms) => sunHeight(sunAt(ms), c.lat, c.lon) > 5;   // HYPSO images by day: the sun at least 5° up
  let sat = null;
  const satKm = () => sat?.live && sat.alt ? sat.alt : Math.max(200, Math.min(2000, +set.salt || 540));   // flying with HYPSO now: its real height
  const groundSpeed = () => { const r = RE + satKm(); return Math.sqrt(MU / r) * RE / r; };   // km/s on the ground (about 7.06 at 540 km)
  const tracks = new Map();
  function trackOf(c) { if (!tracks.has(c.name)) tracks.set(c.name, trackOf0(c)); return tracks.get(c.name); }
  function trackOf0(c) {
    const g = state.footprints.get(c.name); if (!g) return null; const ring = (g.type === "MultiPolygon" ? g.coordinates[0] : g.coordinates)[0];
    const lat0 = c.lat ?? ring.reduce((a, p) => a + p[1], 0) / ring.length, lon0 = c.lon ?? ring.reduce((a, p) => a + p[0], 0) / ring.length, kx = 111.32 * Math.cos(lat0 * D2R), ky = 110.57;
    const pts = ring.map(([x, y]) => [turn(lon0, x) * kx, (y - lat0) * ky]), n = pts.length, mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
    let sxx = 0, syy = 0, sxy = 0; for (const [x, y] of pts) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
    const a = 0.5 * Math.atan2(2 * sxy, sxx - syy); let ex = Math.cos(a), ey = Math.sin(a); if (ey > 0) { ex = -ex; ey = -ey; }   /* the long axis, pointing south */
    const along = pts.map(([x, y]) => (x - mx) * ex + (y - my) * ey), half = (Math.max(...along) - Math.min(...along)) / 2 + 250;
    const across = pts.map(([x, y]) => -(x - mx) * ey + (y - my) * ex), a0 = Math.min(...along), a1 = Math.max(...along), c0 = Math.min(...across), c1 = Math.max(...across);
    const at = k => [lon0 + (mx + ex * k) / kx, lat0 + (my + ey * k) / ky], xy = (a, q) => [lon0 + (mx + ex * a - ey * q) / kx, lat0 + (my + ey * a + ex * q) / ky];
    // the line across it at the point's place along it (under the point, or beside it when taken off nadir), and how far to the side the point is
    const aim = ([lon, lat]) => { const x = turn(lon0, lon) * kx - mx, y = (lat - lat0) * ky - my, a = x * ex + y * ey, q = -x * ey + y * ex; return a < a0 || a > a1 ? null : { line: [xy(a, c0), xy(a, c1)], mid: xy(a, (c0 + c1) / 2), side: q < c0 ? c0 - q : q > c1 ? q - c1 : 0 }; };
    const sweep = p => aim(p)?.line || null;
    // the scan, from the satellite at a (along the track, going the way dir), as HYPSO takes it: a slew manoeuvre. It begins slightly before
    // the satellite reaches the start of the capture, looking a little ahead (SLEW°), pitches back as it flies over, and ends slightly after
    // the end, looking a little back; so the scan line goes over the capture somewhat slower than the satellite moves. k: 0 to 1 while scanning
    const scanAt = (a, dir) => { const L = a1 - a0, A = slewKm(), u = dir > 0 ? a - a0 : a1 - a, k = (u + A) / (L + 2 * A); return { k, u, s: (dir > 0 ? a0 : a1) + (dir > 0 ? 1 : -1) * L * Math.max(0, Math.min(1, k)) }; };
    const alongOf = ([lon, lat]) => (turn(lon0, lon) * kx - mx) * ex + ((lat - lat0) * ky - my) * ey, sideOf = ([lon, lat]) => { const q = -(turn(lon0, lon) * kx - mx) * ey + ((lat - lat0) * ky - my) * ex; return q < c0 ? c0 - q : q > c1 ? q - c1 : 0; };
    return { from: at(-half), to: at(half), km: 2 * half, heading: (Math.atan2(ex, ey) / D2R + 360) % 360, sweep, aim, a0, a1, c0, c1, xy, alongOf, sideOf, lineAt: a => [xy(a, c0), xy(a, c1)], midAt: a => xy(a, (c0 + c1) / 2), scanAt };
  }
  // turning the view while flying: drag with the right mouse button (or Ctrl), two fingers, or A D (turn), W S (tilt), C (back)
  const look = { b: 0, p: 0, z: 0, baseB: 0, baseP: 0, baseZ: 0, maxP: null };   // the view as the user set it: turned, tilted, zoomed (from the satellite)
  let satDir = 1;                              // 1: forward; -1: rewinding (backwards along the orbit or the pass)
  const satJump = cam => { look.baseB = cam.bearing; look.baseP = cam.pitch; look.baseZ = cam.zoom; map.jumpTo({ ...cam, bearing: cam.bearing + look.b, pitch: Math.max(0, Math.min(85, cam.pitch + look.p)), zoom: Math.max(0, Math.min(18, cam.zoom + look.z)) }); };
  // satellite view: one finger or the left button turns and tilts the view, the wheel, two fingers and + − zoom from the satellite
  // (done here: the map's own animated zoom and panning would fight the camera that is set every frame)
  const zoomBy = dz => { look.z = Math.max(-8, Math.min(3, look.z + dz)); };
  if (!map.satDrag) {
    map.satDrag = true; let d = null; const pts = new Map(), span = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const box = map.getCanvasContainer();
    box.addEventListener("pointerdown", e => { if (!sat || e.button !== 0 || e.ctrlKey || e.metaKey) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); d = pts.size === 1 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null; if (pts.size === 2) pts.span = span(); });
    window.addEventListener("pointermove", e => {
      if (!sat || !pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { const now = span(); if (pts.span > 20 && now > 20) zoomBy(Math.log2(now / pts.span)); pts.span = now; return; }   // two fingers apart: in
      if (!d || e.pointerId !== d.id) return; look.b -= (e.clientX - d.x) * 0.3; look.p = Math.max(-85, Math.min(85, look.p + (d.y - e.clientY) * 0.25)); d.x = e.clientX; d.y = e.clientY;
    });
    for (const ev of ["pointerup", "pointercancel"]) window.addEventListener(ev, e => { pts.delete(e.pointerId); if (d?.id === e.pointerId || pts.size !== 1) d = null; });
    box.addEventListener("wheel", e => { if (!sat) return; e.preventDefault(); e.stopPropagation(); zoomBy(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.002)); }, { passive: false, capture: true });
    map.getContainer().addEventListener("click", e => { const z = sat && e.target.closest(".maplibregl-ctrl-zoom-in, .maplibregl-ctrl-zoom-out"); if (!z) return; e.preventDefault(); e.stopPropagation(); zoomBy(z.matches(".maplibregl-ctrl-zoom-in") ? 0.5 : -0.5); }, true);
  }
  if (!map.satTurn) { map.satTurn = true; const turned = e => { if (!e.originalEvent || !sat) return; look.b = map.getBearing() - look.baseB; look.p = map.getPitch() - look.baseP; }; map.on("rotate", turned); map.on("pitch", turned);
  }
  function satCamera(center, heading) {
    const off = +set.angle, H = map.getContainer().clientHeight || 600;
    const zoom = Math.log2(78271.52 * Math.cos(center[1] * D2R) * (H / 2) / (satKm() / Math.cos(off * D2R) * 1000 * Math.tan(D2R * 36.87 / 2)));
    return { center, zoom: Math.max(1, Math.min(14, zoom)), bearing: ((heading + (set.satdir === "side" ? 90 : 0)) % 360 + 360) % 360, pitch: Math.min(60, off) };
  }
  // pictures in satellite view: full near the centre, fading out toward the edge of the view (ahead: in, behind: out)
  const SATBAND = { sharp: [1.1, 1.35, 250], normal: [0.8, 1.7, 500], soft: [0.45, 2.1, 900], vsoft: [0.15, 2.6, 1500] };   // full within, gone beyond (half-widths), transition ms
  const black = $(".satblack", stage) || document.createElement("div");
  const satHalf = () => satKm() * Math.tan(D2R * 36.87 / 2) / Math.cos((+set.angle || 0) * D2R);   // half the height of the view on the ground, km
  const satFade = (on, orbit) => {
    if (!on) { black.classList.remove("on"); satModel(null); revealOff(); satSky(false); look.b = look.p = look.z = 0; if (look.maxP != null) { map.setMaxPitch(look.maxP); look.maxP = null; if (look.pan) { if (look.pan[0]) map.dragPan.enable(); if (look.pan[1]) map.scrollZoom.enable(); if (look.pan[2]) map.touchZoomRotate.enable(); } } if (map.getSource("satsweep")) map.getSource("satsweep").setData({ type: "FeatureCollection", features: [] }); if (overlay.sat) { overlay.sat = null; overlay.fade = calm ? 0 : +set.fade; overlay.set({}); } return; }
    if (look.maxP == null) { look.maxP = map.getMaxPitch(); map.setMaxPitch(85); look.pan = [map.dragPan.isEnabled(), map.scrollZoom.isEnabled(), map.touchZoomRotate.isEnabled()]; map.dragPan.disable(); map.scrollZoom.disable(); map.touchZoomRotate.disable(); }   // turned up to the horizon; dragging turns the view instead of moving the map
    satSky(true); const fin = SATBAND[set.sfin] || SATBAND.normal, fout = SATBAND[set.sfout] || SATBAND.normal;
    overlay.fade = orbit ? SCAN_FADE : Math.max(fin[2], fout[2]); overlay.satMost = +set.satmost || 10; overlay.satGap = set.satgap !== "0";
    overlay.sat = c => {                       // full within the first distance (in half-widths of the view), nothing beyond the second; ahead and behind apart
      if (c === overlay.chosen && reveal.on) return 0.12;   // revealed by the scan: a ghost of the rest
      if (sat?.orbit) return c === overlay.chosen ? 1 : 0;   // custom orbit: the capture scanned, alone
      if (c.lat == null) return 0; const ctr = map.getCenter(), w = satHalf(), d = apart(c, { lat: ctr.lat, lon: ctr.lng });
      const hd = (sat?.hd ?? map.getBearing()) * D2R, dx = turn(ctr.lng, c.lon) * 111.32 * Math.cos(ctr.lat * D2R), dy = (c.lat - ctr.lat) * 110.57, [a, b] = dx * Math.sin(hd) + dy * Math.cos(hd) >= 0 ? fin : fout;
      const k = Math.max(0, Math.min(1, (b * w - d) / ((b - a) * w))); return c === overlay.chosen && sat?.swept ? Math.max(k, 0.95) : k;
    };
  };
  // the swath line: across the capture shown, under the satellite, while over it (as the push broom sweeps)
  function satSweep(me) {
    drawNight(map);
    const t = me?.lit ? trackOf(me.lit) : null; let aim = me?.orbit ? me.aimNow : null;
    if (me && !me.orbit && !me.live) {        // a pass: looking back to the start of the capture once it is passed, then the scan over it
      me.scanS = null; const S = t && me.p && t.sideOf(me.p) < scanReach(me.p[1]) ? t.scanAt(t.alongOf(me.p), (me.dirA || 1) * satDir) : null;
      if (S && S.k >= -0.12 && S.k <= 1) aim = { line: S.k >= 0 ? t.lineAt(S.s) : null, mid: t.midAt(S.s) };
      if (S && S.k >= 0) me.scanS = S.s;   /* kept whole once scanned */
    }
    satReveal(me);
    const drawn = satModel(me, aim) === "drawn", line = set.ssweep !== "0" && aim?.line && !drawn ? aim.line : null;   // on the map only when the model does not draw it
    if (me) me.swept = set.ssweep !== "0" && !!aim?.line;
    if (!map.getSource("satsweep")) { if (!line) return; map.addSource("satsweep", { type: "geojson", data: { type: "FeatureCollection", features: [] } }); map.addLayer({ id: "satsweep-glow", type: "line", source: "satsweep", paint: { "line-color": "#7fe7ff", "line-width": 10, "line-opacity": 0.35, "line-blur": 6 } }); map.addLayer({ id: "satsweep", type: "line", source: "satsweep", paint: { "line-color": "#e8fbff", "line-width": 2.5 } }); }
    if (me) me.swept = set.ssweep !== "0" && !!aim?.line;   // sweeping: the picture stays bright
    if (!line && !me?.mapLine) return; if (me) me.mapLine = !!line;
    map.getSource("satsweep").setData({ type: "FeatureCollection", features: line ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } }] : [] });
  }
  // the satellite (HYPSO-2, a 6U cubesat with two solar wings), drawn in 3D over the point below it, turned toward the swath it takes
  const craft = $(".satwrap", stage), beam = $(".satbeam", stage), fov = $(".satwrap .fov", stage);
  const SAT_LIFT = 110;                        // px
  function satModel(me, aim) {
    if (!craft) return; const show = me && me.p && set.scraft !== "0" && sat === me;
    if (show) { const one = set.scraft === "h1" || (set.scraft === "auto" && /1$/.test(me.lit?.satellite || "")); craft.classList.toggle("h1", one); }
    if (!show) { craft.hidden = true; beam.setAttribute("hidden", ""); return; }
    const box = map.getContainer(), W = box.clientWidth, H = box.clientHeight, dark = me.dark;
    // not to scale (34 cm would be far below a pixel): a symbol of the chosen size, smaller as one zooms out (to a small icon), drawn
    // SAT_LIFT above the point below it, or at its true height (540 km on this screen) once that is less
    const mult = { s: 0.5, m: 0.75, l: 1.15 }[set.ssize] || 0.75, zk = mult * Math.max(0.03, Math.min(2.5, 2 ** look.z));   /* far out: down to a speck */
    const trueLift = satKm() * (H / (2 * satHalf())) * 2 ** look.z, lift = Math.min(SAT_LIFT * Math.min(1, zk / 0.75), trueLift);
    const below = dark ? { x: W / 2, y: H / 2 + lift } : map.project(me.p), pt = { x: below.x, y: below.y - lift };   // drawn above the point below it, so that its view to the swath is seen
    if (!(pt.x > -60 && pt.x < W + 60 && pt.y > -60 && pt.y < H + 60)) { craft.hidden = true; beam.setAttribute("hidden", ""); return; }
    const hd = me.hd ?? 0, h = satKm();
    let roll = 0, pitch = 0;
    if (aim) {                                 // how far off nadir it looks: across the track (roll) and along it (pitch)
      const dx = turn(me.p[0], aim.mid[0]) * 111.32 * Math.cos(me.p[1] * D2R), dy = (aim.mid[1] - me.p[1]) * 110.57, r = hd * D2R;
      const along = dx * Math.sin(r) + dy * Math.cos(r), cross = dx * Math.cos(r) - dy * Math.sin(r); roll = Math.atan2(cross, h) / D2R; pitch = Math.atan2(along, h) / D2R;
    }
    me.aimOff = aim ? Math.round(Math.hypot(roll, pitch)) : null;
    // the imager (the end without antennas) points at what it takes: the middle of the swath line, else straight down. Worked out on the
    // ground (x east, y south, z up, km), turned toward it gently, never jumping; then seen through the view as it is turned and tilted
    let ge = 0, gn = 0; if (aim && !dark) { ge = turn(me.p[0], aim.mid[0]) * 111.32 * Math.cos(me.p[1] * D2R); gn = (aim.mid[1] - me.p[1]) * 110.57; }
    // as seen: the model is drawn lift px over the point below it (not at its 540 km), so it is turned toward where the swath looks to be
    // from there, as high as lift is on the ground's scale; it then turns with the scan as one sees it (the info gives the true angle)
    const seen = (() => {                      // the point of the model's ground frame, at the depth of lift, seen where the target is on the screen
      if (dark || !aim) return null; const Pv = Math.min(80, map.getPitch() + 35), V = new DOMMatrix(`translate(${pt.x}px, ${pt.y}px) perspective(700px) scale3d(${zk}, ${zk}, ${zk}) rotateX(${Pv}deg) rotateZ(${-map.getBearing()}deg)`).scale3d(1.3);
      const q = map.project(aim.mid), z = -Math.max(20, lift / (1.3 * zk)), cx = V.m31 * z + V.m41, cy = V.m32 * z + V.m42, cw = V.m34 * z + V.m44;
      const a = V.m11 - q.x * V.m14, b = V.m21 - q.x * V.m24, c = q.x * cw - cx, d = V.m12 - q.y * V.m14, e = V.m22 - q.y * V.m24, f = q.y * cw - cy, det = a * e - b * d;
      return Math.abs(det) < 1e-9 ? null : [(c * e - b * f) / det, (a * f - c * d) / det, z];
    })();
    const kmpx = (() => { if (dark) return 1; const a = map.project(me.p), b = map.project([me.p[0] + 50 / (111.32 * Math.cos(me.p[1] * D2R)), me.p[1]]), d = Math.hypot(b.x - a.x, b.y - a.y); return d > 0.5 ? 50 / d : 1; })();
    let want = seen || [ge, -gn, -Math.max(1, lift * kmpx)], sun = null;
    if (!aim && !dark && (sun = satSun(me))) {   // not imaging, in sunlight: the cells (aft) face the sun, the imager as near straight down as that allows
      const d = [sun[0] * sun[2], sun[1] * sun[2], -1 + sun[2] * sun[2]], dl = Math.hypot(...d); if (dl > 0.2) want = d.map(v => v * h / dl); else sun = null;
    }
    const wl = Math.hypot(...want);
    const now = performance.now(), dt = Math.min(0.2, (now - (me.turnT || now)) / 1000); me.turnT = now;
    if (!me.dir) me.dir = want.map(v => v / wl);
    const tau = Math.max(0.02, 2 / ((+set.satv || 1) * (me.orbit ? me.boost || 1 : 1)));   // it turns in about 2 s of its own time
    if (me.dir) { const k = Math.min(1, dt / tau); me.dir = me.dir.map((v, i) => v + (want[i] / wl - v) * k); const l = Math.hypot(...me.dir); me.dir = me.dir.map(v => v / l); }
    const [nx, ny, nz] = me.dir, th = Math.acos(Math.max(-1, Math.min(1, -nz))) / D2R, ph = Math.atan2(-nx, ny) / D2R;   // (0,0,-1) turned to n: rotateZ(ph) rotateX(th)
    let spinTo = hd;                           // turned about its long axis: its fore side ahead, or its cells to the sun
    if (sun) { const cp = Math.cos(ph * D2R), sp = Math.sin(ph * D2R), ct = Math.cos(th * D2R), st = Math.sin(th * D2R), x = cp * sun[0] + sp * sun[1], y = -sp * sun[0] + cp * sun[1], qy = ct * y + st * sun[2]; spinTo = Math.atan2(-x, qy) / D2R + ph; }
    else if (aim?.line && !dark) {             // imaging: turned (yawed) so that its slit, across it from wing to wing, lies along the swath line
      const [L0, L1] = aim.line, w = [turn(L0[0], L1[0]) * 111.32 * Math.cos(me.p[1] * D2R), -(L1[1] - L0[1]) * 110.57, 0], wd = w[0] * nx + w[1] * ny, x0 = [w[0] - wd * nx, w[1] - wd * ny, -wd * nz];
      const cp = Math.cos(ph * D2R), sp = Math.sin(ph * D2R), ct = Math.cos(th * D2R), st = Math.sin(th * D2R), qx = cp * x0[0] + sp * x0[1], qy = ct * (-sp * x0[0] + cp * x0[1]) + st * x0[2];
      const yaw = Math.atan2(qy, qx) / D2R + ph, off = ((((yaw - hd) % 360) + 540) % 360) - 180; spinTo = Math.abs(off) > 90 ? yaw + 180 : yaw;   // of the two ways, the one nearer ahead
    }
    me.spinHd = me.spinHd == null ? spinTo : me.spinHd + ((((spinTo - me.spinHd) % 360) + 540) % 360 - 180) * Math.min(1, dt / tau);
    const rigid = aim?.line && !dark ? aim.line : null;   // the swath line on the ground, where its view meets it
    const B = map.getBearing(), P = Math.min(80, (dark ? 0 : map.getPitch()) + 35);   // the view: turned by the bearing, tilted (35° more, so that more than its top end shows)
    craft.hidden = false; craft.style.transform = `translate(${pt.x}px, ${pt.y}px) perspective(700px) scale3d(${zk}, ${zk}, ${zk}) rotateX(${P}deg) rotateZ(${-B}deg) rotateZ(${ph}deg) rotateX(${th}deg) rotateZ(${me.spinHd - ph}deg)`;
    const cb = Math.cos(-B * D2R), sb = Math.sin(-B * D2R), x1 = nx * cb - ny * sb, y1 = nx * sb + ny * cb, y2 = y1 * Math.cos(P * D2R) - nz * Math.sin(P * D2R);
    const lens = { x: pt.x + 35 * zk * x1, y: pt.y + 35 * zk * y2 };   // the imager's end (27 px from the middle, scaled 1.3), as seen
    // the view, part of the model: a flat fan out of the imager end along its slit, turning with it, reaching about as far as the ground
    if (fov) {
      fov.hidden = !rigid;
      if (rigid) {                             // in its slit plane, fixed to it: from the imager to the two ends of the swath line, each found where it
        // is seen in that plane (the plane x, z of the model, through its 3D transform: a screen point back to the plane is a 2 by 2 solve)
        const M = new DOMMatrix(craft.style.transform).scale3d(1.3), back = q => {
          const a = M.m11 - q.x * M.m14, b = M.m31 - q.x * M.m34, c = q.x * M.m44 - M.m41, d = M.m12 - q.y * M.m14, e = M.m32 - q.y * M.m34, f = q.y * M.m44 - M.m42, det = a * e - b * d;
          return Math.abs(det) < 1e-9 ? null : [(c * e - b * f) / det, (a * f - c * d) / det];
        };
        const ends = rigid.map(q => back(map.project(q))), ok = ends.every(v => v && -27 - v[1] > 4 && -27 - v[1] < 5000 && Math.abs(v[0]) < 5000);
        if (!ok) fov.hidden = true;
        else {                                 // the element: rotated into the plane, its top middle at the imager; the triangle cut out of it
          const half = Math.max(...ends.map(v => Math.abs(v[0]))) + 2, deep = Math.max(...ends.map(v => -27 - v[1])), pt2 = v => `${(v[0] + half).toFixed(1)}px ${(-27 - v[1]).toFixed(1)}px`;
          fov.style.setProperty("--fw", `${(2 * half).toFixed(1)}px`); fov.style.setProperty("--fl", `${deep.toFixed(1)}px`);
          fov.style.clipPath = `polygon(${half.toFixed(1)}px 0, ${pt2(ends[0])}, ${pt2(ends[1])})`;
        }
      }
    }
    // the swath line, drawn here on the screen with the model and its view in the same frame (a line on the map comes a frame or more late)
    const sw = rigid && set.ssweep !== "0" ? rigid.map(q => map.project(q)) : null;
    beam.toggleAttribute("hidden", !sw);
    if (sw) { const [fan, e1, e2] = beam.children; fan.setAttribute("points", ""); e2.setAttribute("x1", "0"); e2.setAttribute("y1", "0"); e2.setAttribute("x2", "0"); e2.setAttribute("y2", "0"); e1.classList.add("swath"); e1.setAttribute("x1", sw[0].x.toFixed(1)); e1.setAttribute("y1", sw[0].y.toFixed(1)); e1.setAttribute("x2", sw[1].x.toFixed(1)); e1.setAttribute("y2", sw[1].y.toFixed(1)); }
    return sw ? "drawn" : null;
  }
  // the picture revealed by the scan: drawn into a canvas up to the swath line, from the end the scan began at
  const reveal = { on: false, c: null, img: null, canvas: document.createElement("canvas"), off: null };
  function revealOff() {
    if (!reveal.on) return; reveal.on = false; if (!map.getLayer("satreveal")) return;
    map.setPaintProperty("satreveal", "raster-opacity", 0); clearTimeout(reveal.off);
    reveal.off = setTimeout(() => { if (!reveal.on) { reveal.canvas.getContext("2d").clearRect(0, 0, reveal.canvas.width, reveal.canvas.height); map.getSource("satreveal")?.pause?.(); reveal.c = null; } }, SCAN_FADE + 100);
  }
  function satReveal(me) {
    const c = me?.lit, t = c ? trackOf(c) : null;
    if (set.sreveal === "0" || !t || !c.map_corners || !me.p || me.live || (me.orbit && !me.scan)) return revealOff();
    const sg = me.dirA || 1, entry = me.orbit ? me.scan.entry : sg > 0 ? t.a0 : t.a1, a = me.orbit ? me.scan.s : me.scanS;   // up to the scan line; a pass goes along the capture's axis, from its a0 end
    if (reveal.c !== c) {
      reveal.c = c; reveal.img = new Image(); reveal.img.crossOrigin = "anonymous"; reveal.img.src = overlay.urlOf(c);
      const cv = reveal.canvas; cv.getContext("2d").clearRect(0, 0, cv.width, cv.height);
      if (!map.getSource("satreveal")) { cv.width = cv.height = 2; map.addSource("satreveal", { type: "canvas", canvas: cv, coordinates: c.map_corners, animate: true }); map.addLayer({ id: "satreveal", type: "raster", source: "satreveal", paint: { "raster-fade-duration": 0, "raster-opacity": 0, "raster-opacity-transition": { duration: SCAN_FADE, delay: 0 } } }, map.getLayer("satsweep-glow") ? "satsweep-glow" : undefined); }
      else map.getSource("satreveal").setCoordinates(c.map_corners);
    }
    const img = reveal.img; if (!img.complete || !img.naturalWidth) return;
    const cv = reveal.canvas, w = img.naturalWidth, h = img.naturalHeight; if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    if (!reveal.on) { reveal.on = true; clearTimeout(reveal.off); map.getSource("satreveal").play?.(); map.setPaintProperty("satreveal", "raster-opacity", 1); overlay.set({}); }
    // the part already scanned: behind the swath line (perpendicular to the capture's track), as a shape on the ground, put into the
    // picture's pixels as the map lays it: straight in Mercator, in two triangles between its corners (top left, top right, bottom right, bottom left)
    const merc = ([lon, lat]) => [turn(c.map_corners[0][0], lon) * D2R, Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * D2R / 2))];
    const [TL, TR, BR, BL] = c.map_corners.map(merc), solve = (o, e1, e2, q) => { const a1 = e1[0] - o[0], b1 = e1[1] - o[1], a2 = e2[0] - o[0], b2 = e2[1] - o[1], d = a1 * b2 - a2 * b1, x = q[0] - o[0], y = q[1] - o[1]; return [(x * b2 - y * a2) / d, (a1 * y - b1 * x) / d]; };
    const pix = g => { const q = merc(g); let [u, v] = solve(TL, TR, BL, q); if (u + v > 1) { const [s1, r1] = solve(BR, BL, TR, q); u = 1 - s1; v = 1 - r1; } return [u * w, v * h]; };
    const exit = me.orbit ? me.scan.exit : sg > 0 ? t.a1 : t.a0, back = entry - Math.sign(exit - entry) * 400, wide = 400, done = a != null && Math.sign(exit - entry) * (a - entry) > 0;
    const g = cv.getContext("2d"); g.clearRect(0, 0, w, h);
    if (done) {
      const corners = [[a, t.c0 - wide], [a, t.c1 + wide], [back, t.c1 + wide], [back, t.c0 - wide]], edge = [];   // each side in small steps: straight on the ground, bent where the triangles meet
      for (let i = 0; i < 4; i++) { const [p, q] = [corners[i], corners[(i + 1) % 4]]; for (let k = 0; k < 24; k++) edge.push(t.xy(p[0] + (q[0] - p[0]) * k / 24, p[1] + (q[1] - p[1]) * k / 24)); }
      g.save(); g.beginPath(); edge.map(pix).forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
      g.closePath(); g.clip(); g.drawImage(img, 0, 0); g.restore();
    }
  }
  function satLine(coords) {
    if (!map.getSource("sattrack")) { map.addSource("sattrack", { type: "geojson", data: { type: "FeatureCollection", features: [] } }); map.addLayer({ id: "sattrack", type: "line", source: "sattrack", paint: { "line-color": "#ffffff", "line-width": 1.5, "line-opacity": 0.7, "line-dasharray": [2, 3] } }); }
    map.getSource("sattrack").setData({ type: "FeatureCollection", features: coords ? [{ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: coords } }] : [] });
  }
  const satLL = ([lon, lat]) => `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? "N" : "S"} ${Math.abs(((lon + 540) % 360) - 180).toFixed(1)}°${((lon + 540) % 360) - 180 >= 0 ? "E" : "W"}`;
  // the satellite now: where it is, how high and fast, which way; in the corner of Now playing
  function satInfo(me) {
    const box = $("#gsatinfo"); if (!box) return; if (!me) { box.hidden = true; return; }
    const r = RE + satKm(), period = 2 * Math.PI * Math.sqrt(r ** 3 / MU) / 60, hd = ((me.hd % 360) + 360) % 360, off = +set.angle || 0;
    const north = me.orbit ? me.up : hd < 90 || hd > 270, secs = Math.trunc(me.orbit || me.hist || me.live ? me.sim : me.run * +set.satv / 1000), ss = Math.abs(secs), tt = `T${secs < 0 ? "−" : "+"}${ss >= 3600 ? `${Math.floor(ss / 3600)} h ` : ""}${Math.floor(ss / 60) % 60} min${me.boost > 1.5 ? ` ${String(ss % 60).padStart(2, "0")} s` : ""}`;
    const rows = [`${me.live ? `${me.name}, its real orbit from ${new Date(me.T0).toISOString().slice(11, 16)} UTC (elements ${Math.round((me.T0 - Date.parse(me.tle.epoch)) / 36e5)} h old)` : me.orbit ? "Custom orbit" : me.hist ? `${me.lit?.satellite || "HYPSO"} taking this capture (orbit fitted to it)` : "Pass of this capture"} · ${north ? "ascending" : "descending"}`,
      me.live ? `${Math.round(me.alt)} km · ${groundSpeed().toFixed(2)} km/s · real time · heading ${Math.round(hd)}°` : `${satKm()} km · ${groundSpeed().toFixed(2)} km/s${me.boost > 1.5 ? ` (×${Math.round(+set.satv * me.boost)}, skipping ${satDir < 0 ? "back" : "ahead"})` : +set.satv !== 1 || satDir < 0 ? ` (×${satDir < 0 ? "−" : ""}${set.satv})` : ""}${satDir < 0 ? " · rewinding" : ""} · heading ${Math.round(hd)}°`,
      me.orbit || me.hist ? `Inclination ${(me.hist ? ssoInc() : +set.sinc).toFixed(1)}° · period ${period.toFixed(1)} min · ${tt}` : `Period ${period.toFixed(1)} min · ${tt}`,
      `Below: ${satLL(me.p)}${off ? ` · ${off}° off nadir${set.satdir === "side" ? " to the side" : " ahead"}` : " · nadir"}`];
    { const ms = satTime(me), sn = sunAt(ms), up = sunHeight(sn, me.p[1], me.p[0]), lt = (((12 + (((me.p[0] - sn.lon) % 360) + 540) % 360 / 15 - 12) % 24) + 24) % 24;
      rows.push(`${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC · local ${String(Math.floor(lt)).padStart(2, "0")}:${String(Math.floor(lt % 1 * 60)).padStart(2, "0")} · sun ${Math.round(up)}° ${up >= 0 ? "up" : "down"}${me.p && !satSun(me) ? " · in the Earth's shadow" : ""}`); }
    if (me.aimOff != null && me.lit) rows.push(`Imaging ${me.lit.name.split("_")[0]}: ${me.aimOff}° off nadir${me.scan ? me.scan.k < 0 ? " · coming up" : ` · ${Math.round(me.scan.k * 100)}% scanned` : ""}`);
    if (Math.abs(look.b) > 0.5 || Math.abs(look.p) > 0.5 || Math.abs(look.z) > 0.05) rows.push([Math.abs(look.b) > 0.5 || Math.abs(look.p) > 0.5 ? `View turned ${Math.round(((look.b % 360) + 540) % 360 - 180)}°, tilted ${look.p >= 0 ? "+" : ""}${Math.round(look.p)}°` : "", Math.abs(look.z) > 0.05 ? `zoomed ${look.z < 0 ? "out" : "in"} ${(2 ** Math.abs(look.z)).toFixed(1)}×` : ""].filter(Boolean).join(", ") + " (C: back)");
    const note = document.createElement("div"); note.className = "gsatnote"; note.textContent = me.live ? "Its real orbit from the latest elements (a few km off); the craft and the camera are not to scale" : "An animation for illustration only, not an accurate simulation of the satellite or its orbit";
    box.replaceChildren(...rows.map(t => { const d = document.createElement("div"); d.textContent = t; return d; }), note); box.hidden = false;
  }
  // custom orbit: one capture at a time, and only one the satellite scans completely. Taken up just before the satellite reaches it
  // (its picture fades in), the swath sweeps over all of it, then it fades out; only then the next one, which must still be ahead
  const SCAN_FADE = 1200, alongTrack = (a, b) => { const d = (((a - b) % 180) + 180) % 180; return Math.min(d, 180 - d) < 15; };
  // how far to the side a capture may be: 30° off nadir, and less than half the way to the track of the next orbit (that one is for it)
  const scanReach = lat => Math.min(satKm() * Math.tan(30 * D2R), 0.5 * 2 * Math.PI * Math.sqrt((RE + satKm()) ** 3 / MU) * OMEGA_E * RE * Math.cos(lat * D2R));
  function satScan(me, now, p2, speed) {
    const reach = scanReach(me.p[1]); let sc = me.scan;
    if (sc) {
      const t = trackOf(sc.c), S = t.scanAt(t.alongOf(me.p), sc.exit > sc.entry ? 1 : -1), k = S.k;
      if (k >= 1 || (k < 0 && k < (sc.k ?? k) - 0.02) || t.sideOf(me.p) > reach * 1.1) {   /* done, moving away from it, or out of reach */ me.scan = sc = null; me.nextAt = now + SCAN_FADE; me.holdUntil = now + (+set.safter || 0) * 1000; me.lit = null; me.aimNow = null; overlay.set({ chosen: null, group: [], trail: [] }); }
      else { sc.k = k; sc.s = k >= 0 ? S.s : null; me.aimNow = { line: k >= 0 ? t.lineAt(S.s) : null, mid: t.midAt(S.s) }; }
    }
    if (sc || now < (me.nextAt || 0)) return;
    const lead = Math.max(120, speed * (SCAN_FADE + 400) / 1000) + slewKm(); let best = null;   // km before it: room for the fading in and the look ahead   // km before it: room for the fading in
    for (const c of all) {
      if (c.lat == null || Math.abs(c.lat - me.p[1]) > 8 || !dayAt(c, satEpoch + me.sim * 1000)) continue; const t = trackOf(c); if (!t) continue;
      const a = t.alongOf(me.p), da = t.alongOf(p2) - a; if (Math.abs(da) < 1e-6) continue;
      const entry = da > 0 ? t.a0 : t.a1, exit = da > 0 ? t.a1 : t.a0, before = (entry - a) * Math.sign(da), side = t.sideOf(me.p);
      if (before < 0 || before > lead || side > reach || !alongTrack(t.heading, me.hd)) continue;
      const secs = 2 * (exit - a) / da, end = orbitAt(me.sim + secs * satDir); if (!(secs > 0) || t.sideOf(end) > reach) continue;   // in reach to its end too
      if (!best || side < best.side - 20 || (Math.abs(side - best.side) <= 20 && before < best.before)) best = { c, entry, exit, side, before };
    }
    if (!best) return;
    me.scan = { c: best.c, entry: best.entry, exit: best.exit, k: -1 }; me.lit = best.c;
    overlay.set({ chosen: best.c, group: [], trail: [] }); caption(best.c);
  }
  // the point d km on along the track, the way it flies (for the radio ahead): the custom orbit exactly, the others along a great circle
  function satAhead(me, d) {
    if (me.orbit) return orbitAt(me.sim + d / groundSpeed() * satDir);
    if (!me.p || me.hd == null) return null;
    const b = (me.hd + (satDir < 0 ? 180 : 0)) * D2R, dr = d / RE, la = me.p[1] * D2R, lo = me.p[0] * D2R;
    const la2 = Math.asin(Math.sin(la) * Math.cos(dr) + Math.cos(la) * Math.sin(dr) * Math.cos(b)), lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(dr) * Math.cos(la), Math.cos(dr) - Math.sin(la) * Math.sin(la2));
    return [(lo2 / D2R + 540) % 360 - 180, la2 / D2R];
  }
  // what is under the centre: lit, captioned, and the radio near it
  function satLook(me, now, keep) {
    if (now - (me.seen || 0) < 200) return; me.seen = now; satInfo(me);
    const ctr = map.getCenter(), under = me.p || [ctr.lng, ctr.lat]; radio.ground(under[1], under[0], +set.srchg || 0, set.srsea, d => satAhead(me, d));   // the radio of the ground under the satellite
    overlay.set({});                           // the pictures fade with the distance from the centre
    if (me.hist || me.live) return;            // when they were taken: the capture being taken stays lit and captioned; with HYPSO now: satLive lights them
    if (me.orbit) {
      if (me.scan) return;
      $("#gtitle").textContent = `Over ${satLL([ctr.lng, ctr.lat])}`;
      $("#gsub").textContent = "No capture being taken"; $("#gtags").innerHTML = "";
      return;
    }
    const hits = capturesAt(all, ctr), hit = keep && hits.includes(keep) ? keep : hits.includes(me.lit) ? me.lit : hits[0];
    if (hit && hit !== me.lit) { me.lit = hit; me.radioAt = [ctr.lng, ctr.lat]; me.radioT = now; overlay.set({ chosen: hit, group: [], trail: [] }); caption(hit); }
  }
  function satPass(g, n) {
    const c = g[0], t = trackOf(c); if (!t) return groups.length > 1 && advance(1);
    stopDriving(); map.stop(); still(); $("#gpic").hidden = true; stage.classList.remove("picture"); grid.hidden = true; labelled = []; drawLabels();
    satFade(true); const me = sat = { n, lit: c, run: 0, last: 0, sv0: +set.satv || 1 }, v = groundSpeed() * +set.satv, dur = t.km / v * 1000;
    const pos = k => [t.from[0] + turn(t.from[0], t.to[0]) * k, t.from[1] + (t.to[1] - t.from[1]) * k];
    overlay.set({ chosen: c, group: [], trail: [] }); caption(c); satLine([[t.from, t.to]]);
    const startK = satDir < 0 ? 1 : 0, start = satCamera(pos(startK), t.heading), here = map.getCenter(), far = apart({ lat: here.lat, lon: here.lng }, { lat: start.center[1], lon: start.center[0] });
    const glide = set.strack === "glide" && far > 5 && Math.abs(map.getZoom() - satCamera([here.lng, here.lat], 0).zoom) < 0.3,   /* already at the satellite's height */ took = !glide && far > 30 ? 2600 * +set.move : 0;
    // gliding: from here to the start of the track, at the same height; at the ground speed when near, faster when far (at most ~6 s per move setting)
    const from = [here.lng, here.lat], trip = glide ? Math.min(far / v * 1000, Math.max(1500, 6000 * +set.move)) : 0, hd0 = map.getBearing() - (set.satdir === "side" ? 90 : 0);
    const toward = (() => { const a = from, b = start.center, y = Math.sin((b[0] - a[0]) * D2R) * Math.cos(b[1] * D2R), x = Math.cos(a[1] * D2R) * Math.sin(b[1] * D2R) - Math.sin(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.cos((b[0] - a[0]) * D2R); return Math.atan2(y, x) / D2R; })();
    const ease = x => x * x * (3 - 2 * x), turnTo = (a, b, k) => a + ((((b - a) % 360) + 540) % 360 - 180) * k;
    me.hd = hd0; me.tr = 0; me.k = startK;
    const frame = now => {
      if (sat !== me || !live(n)) return; const dt = playing ? (now - me.last) * (+set.satv || 1) / me.sv0 : 0; me.last = now; me.run = me.tr + me.k * dur;
      if (me.tr < trip) {                      // on the way: turn toward the capture, fly, turn onto its track near the end
        me.tr += dt; const k = Math.min(1, me.tr / trip), kk = ease(k); me.p = [from[0] + turn(from[0], start.center[0]) * kk, from[1] + (start.center[1] - from[1]) * kk];
        const want = k < 0.8 ? toward : turnTo(toward, t.heading, (k - 0.8) / 0.2); me.hd = turnTo(me.hd, want, Math.min(1, dt / 400));
        satJump(satCamera(me.p, me.hd)); satSweep(me); bar.style.width = "0"; satLook(me, now, null); requestAnimationFrame(frame); return;
      }
      me.k = Math.max(0, Math.min(1, me.k + satDir * dt / dur)); const k = me.k;
      me.p = pos(k); me.hd = turnTo(me.hd, t.heading, Math.min(1, dt / 300)); satJump(satCamera(me.p, me.hd)); satSweep(me); bar.style.width = `${(k * 100).toFixed(2)}%`; satLook(me, now, c);
      if (satDir > 0 ? k >= 1 : k <= 0) { sat = null; if (playing && groups.length > 1) advance(satDir); return; }
      requestAnimationFrame(frame);
    };
    const begin = () => { if (sat !== me || !live(n)) return; moving = false; me.last = performance.now(); bar.style.transition = "none"; bar.style.width = "0"; requestAnimationFrame(frame); };
    if (took) { moving = true; map.flyTo({ ...start, duration: took, curve: 1.5, minZoom: peak([here.lng, here.lat], start.center, map.getZoom(), start.zoom), essential: true }); let once = false; const end = () => { if (!once) { once = true; begin(); } }; map.once("moveend", end); setTimeout(end, took + 600); }
    else { if (!glide) map.jumpTo(start); begin(); }
  }
  // "When they were taken": each capture at its own time, on an orbit fitted through it: circular, at the height set, sun-synchronous
  // (the inclination for that height), through its middle at its time, going the way its outline lies (south or north). Then on to the
  // next capture in time, after a short fade to black, the clock jumped on
  const SSO_RATE = 2 * Math.PI / (365.2422 * 86400);
  const ssoInc = () => { const a = RE + satKm(), n = Math.sqrt(MU / a ** 3); return Math.acos(Math.max(-1, -SSO_RATE / (1.5 * n * 1.08263e-3 * (6378.137 / a) ** 2))) / D2R; };
  const courseOf = (a, b) => { const y = Math.sin((b[0] - a[0]) * D2R) * Math.cos(b[1] * D2R), x = Math.cos(a[1] * D2R) * Math.sin(b[1] * D2R) - Math.sin(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.cos((b[0] - a[0]) * D2R); return (Math.atan2(y, x) / D2R + 360) % 360; };
  function fitOrbit(c, north) {                // position at s seconds from the capture's time
    const i = ssoInc() * D2R, n = Math.sqrt(MU / (RE + satKm()) ** 3), q = Math.max(-1, Math.min(1, Math.sin(c.lat * D2R) / Math.sin(i))), u0 = north ? Math.asin(q) : Math.PI - Math.asin(q);
    const node0 = c.lon * D2R - Math.atan2(Math.sin(u0) * Math.cos(i), Math.cos(u0));
    return s => { const u = u0 + n * s, node = node0 - (OMEGA_E - SSO_RATE) * s, x = Math.cos(u), y = Math.sin(u) * Math.cos(i), z = Math.sin(u) * Math.sin(i); return [((Math.atan2(y, x) + node) / D2R + 540) % 360 - 180, Math.asin(z) / D2R]; };
  }
  function historyStep(d) {                    // the next capture in time (or the one before), round again at the ends
    const T = Date.parse(groups[at]?.[0]?.time) || 0, when = g => Date.parse(g[0].time) || 0; let best = -1;
    groups.forEach((g, i) => { const x = when(g); if ((d > 0 ? x > T : x < T) && (best < 0 || (d > 0 ? x < when(groups[best]) : x > when(groups[best])))) best = i; });
    if (best < 0) groups.forEach((g, i) => { if (best < 0 || (d > 0 ? when(g) < when(groups[best]) : when(g) > when(groups[best]))) best = i; });
    if (best >= 0) { at = best; show(); }
  }
  function satHistory(g, n) {
    const c = g[0], t = trackOf(c); if (!t || !c.time || c.lat == null) return groups.length > 1 && historyStep(satDir);
    stopDriving(); map.stop(); still(); $("#gpic").hidden = true; stage.classList.remove("picture"); grid.hidden = true; labelled = []; drawLabels();
    satFade(true); const axis = t.heading % 180, fits = [false, true].map(north => fitOrbit(c, north));
    const miss = f => { const d = Math.abs(courseOf(f(0), f(2)) % 180 - axis); return Math.min(d, 180 - d); }, fit = miss(fits[1]) < miss(fits[0]) ? fits[1] : fits[0];
    const vg = groundSpeed(), S = (t.km / 2) / vg, dirA = Math.sign(t.alongOf(fit(5)) - t.alongOf(fit(0))) || 1;
    const me = sat = { n, lit: c, hist: true, T: Date.parse(c.time), sim: satDir < 0 ? S : -S, last: 0, dirA, dark: true };
    const place = () => { me.p = fit(me.sim); me.hd = courseOf(me.p, fit(me.sim + 2)); };
    overlay.set({ chosen: c, group: [], trail: [] }); caption(c); satLine([[-1.5, -1, -0.5, 0, 0.5, 1, 1.5].map(k => fit(k * S))]);
    place(); black.classList.add("on"); map.jumpTo(satCamera(me.p, me.hd)); setTimeout(() => { if (sat === me) { me.dark = false; black.classList.remove("on"); } }, 450);
    const frame = now => {
      if (sat !== me || !live(n)) return; const dt = playing ? (now - me.last) / 1000 * (+set.satv || 1) : 0; me.last = now;
      if (!me.dark) me.sim += dt * satDir; place(); satJump(satCamera(me.p, me.hd)); satSweep(me); satLook(me, now, c);
      bar.style.width = `${((me.sim + S) / (2 * S) * 100).toFixed(2)}%`;
      if (satDir > 0 ? me.sim >= S : me.sim <= -S) { me.dark = true; black.classList.add("on"); setTimeout(() => { if (sat === me) { sat = null; if (playing && groups.length > 1) historyStep(satDir); } }, 350); return; }
      requestAnimationFrame(frame);
    };
    moving = false; me.last = performance.now(); bar.style.transition = "none"; bar.style.width = "0"; requestAnimationFrame(frame);
  }
  function orbitAt(tSec) {                     // circular orbit; the longitude of the ascending node is where it crosses the equator northward at the start
    const noon = set.ssun !== "fixed", r = RE + satKm(), nrate = Math.sqrt(MU / r ** 3), u = ((+set.su || 0) + (noon ? 90 : 0)) * D2R + nrate * tSec, i = (+set.sinc || 0) * D2R;
    const node = noon ? (sunAt(satEpoch + tSec * 1000).lon + 180) * D2R : (+set.snode || 0) * D2R - OMEGA_E * tSec;   // over local noon: the node stays at midnight, the day side going south at noon
    const x = Math.cos(u), y = Math.sin(u) * Math.cos(i), z = Math.sin(u) * Math.sin(i);
    return [((Math.atan2(y, x) + node) / D2R + 540) % 360 - 180, Math.asin(z) / D2R];
  }
  function satOrbit() {
    if (sat?.orbit && sat.on) return;          // flying already: Next and Before do not stop it
    stopDriving(); map.stop(); still(); $("#gpic").hidden = true; stage.classList.remove("picture"); grid.hidden = true; labelled = []; drawLabels();
    satEpoch = Date.now(); satFade(true, true); const me = sat = { orbit: true, on: true, lit: null, sim: 0, last: 0, boost: 1, boostTo: 1 }, f = () => +set.satv || 1;
    // captures near the ground track ahead: as far as the satellite flies in about a second at the speed now, at least 800 km
    const near = all.filter(c => c.lat != null && trackOf(c));
    const startsAt = (t, D) => {               // a capture that would be scanned whole starts just ahead of the point at time t (going the way D): its start, in reach, along the track
      const p = orbitAt(t), q = orbitAt(t + 5 * D), hd = heading(p, q), at = { lat: p[1], lon: p[0] }, reach = scanReach(p[1]);
      for (const c of near) {
        if (Math.abs(c.lat - p[1]) > 9 || !dayAt(c, satEpoch + t * 1000)) continue; const tr = trackOf(c); if (apart(c, at) > reach + tr.km / 2 || tr.sideOf(p) > reach || !alongTrack(tr.heading, hd)) continue;
        const a = tr.alongOf(p), da = tr.alongOf(q) - a, before = ((da > 0 ? tr.a0 : tr.a1) - a) * Math.sign(da); if (!(before >= 0 && before < 160 + slewKm())) continue;
        const secs = 5 * ((da > 0 ? tr.a1 : tr.a0) - a) / da; if (secs > 0 && tr.sideOf(orbitAt(t + secs * D)) <= reach) return true;   /* in reach to its end too, as satScan asks */
      }
      return false;
    };
    const nearAhead = (t0, factor) => {
      const vg = groundSpeed(), span = Math.min(45000, (+set.sslow || 800) + vg * factor * 0.6), step = 100 / vg;   // slowing down takes about 0.25 s at the speed now
      for (let i = 0; i * step <= span / vg; i++) if (startsAt(t0 + satDir * i * step, satDir)) return true;
      return false;
    };
    const nextScan = t0 => { const vg = groundSpeed(), step = 100 / vg, back = Math.max(10, +set.sslow || 800); for (let i = 0; i * step < 86400; i++) { const t = t0 + satDir * i * step; if (startsAt(t, satDir)) return i * step * vg > back ? t - satDir * back / vg : t0; } return null; };   // lit again this far before it   // within a day, the way it flies
    const heading = (a, b) => { const y = Math.sin((b[0] - a[0]) * D2R) * Math.cos(b[1] * D2R), x = Math.cos(a[1] * D2R) * Math.sin(b[1] * D2R) - Math.sin(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.cos((b[0] - a[0]) * D2R); return Math.atan2(y, x) / D2R; };
    const ground = t0 => { const lines = [], period = 2 * Math.PI * Math.sqrt((RE + satKm()) ** 3 / MU); let line = [], prev = null; for (let s = t0 - period / 2; s <= t0 + period; s += 30) { const p = orbitAt(s); if (prev && Math.abs(p[0] - prev[0]) > 180) { lines.push(line); line = []; } line.push(p); prev = p; } lines.push(line); return lines; };
    const cam = t => { const p = orbitAt(t), h = heading(p, orbitAt(t + 5)); return { ...satCamera(p, h), heading: h }; };
    satLine(ground(0)); let drawnAt = 0;
    const frame = now => {
      if (sat !== me || !on || !satMode || set.strack !== "orbit") { me.on = false; black.classList.remove("on"); return; }
      const dt = playing ? (now - me.last) / 1000 : 0; me.last = now;
      // fade to black: a short cut. Dark (0.35 s), the orbit moved on to just before the next capture it scans whole, a moment for the map, light again
      if (set.sskip === "black") {
        if (!me.scan && !me.jump && playing && now - (me.skipT || 0) > 250) { me.skipT = now; if (now >= (me.holdUntil || 0) && !nearAhead(me.sim, 0)) me.jump = { t0: now }; }
        if (me.jump && !me.jump.done && now - me.jump.t0 > 380) { const t = nextScan(me.sim); if (t != null) me.sim = t; me.jump.done = now; satInfo(me); }
        if (me.jump?.done && now - me.jump.done > 450) { me.jump = null; me.skipT = now + 1500; }
      }
      if (set.sskip !== "black" && now - (me.skipT || 0) > 100) { me.skipT = now; const want = me.scan || set.sskip === "fly" || now < (me.holdUntil || 0) || nearAhead(me.sim, f() * me.boost) ? 1 : Math.max(1, (set.sskip === "black" ? 6000 : 400) / f()); me.boostTo = want; }
      me.boost += (me.boostTo - me.boost) * Math.min(1, dt / (me.boostTo > me.boost ? (set.sskip === "black" ? 0.3 : 0.8) : 0.25));   // speeding up gently, slowing down quickly
      if (me.boostTo === 1 && me.boost < 1.05) me.boost = 1;
      me.sim += dt * f() * me.boost * satDir;
      if (set.sskip === "black") me.boost = me.boostTo = 1;
      const dark = !!me.jump && !(me.jump.done && now - me.jump.done > 300); if (dark !== me.dark) { me.dark = dark; black.classList.toggle("on", dark); me.darkT = now; }
      const { heading: hd, ...c } = cam(me.sim), p2 = orbitAt(me.sim + 2 * satDir); me.p = c.center; me.hd = hd; me.up = orbitAt(me.sim + 2)[1] > c.center[1];
      satScan(me, now, p2, groundSpeed() * f() * me.boost); if (me.scan) me.boostTo = 1;   // slowing down for a scan
      if (!(dark && now - me.darkT > 350 && !me.jump?.done)) satJump(c); satSweep(me);   // in the dark: the map is not moved (no tiles loaded on the way)
      if (me.boost > 1.5) { satInfo(me); if (dark) { me.seen = now; } else satLook(me, now); } else satLook(me, now);
      if (Math.abs(me.sim - drawnAt) > 600) { drawnAt = me.sim; satLine(ground(me.sim)); }   // the ground track ahead and behind, every 10 minutes of flight
      requestAnimationFrame(frame);
    };
    const { heading: _h, ...start } = cam(0), here = map.getCenter(), took = calm ? 0 : 2600 * +set.move;
    const begin = () => { if (sat !== me) return; moving = false; me.last = performance.now(); requestAnimationFrame(frame); };
    if (took) { moving = true; map.flyTo({ ...start, duration: took, curve: 1.5, minZoom: peak([here.lng, here.lat], start.center, map.getZoom(), start.zoom), essential: true }); let once = false; const end = () => { if (!once) { once = true; begin(); } }; map.once("moveend", end); setTimeout(end, took + 600); }
    else { map.jumpTo(start); begin(); }
  }
  /* With HYPSO now: the real satellite from where it is now (its TLE, reports/tle.json), at its real height,
     in real time (the speed, skip and rewind buttons off meanwhile); no scan. An earlier capture it passes over (within reach to the side) is lit and captioned while below. */
  function satLive() {
    if (sat?.live && sat.on) return;           // flying already: Next and Before do not stop it
    stopDriving(); map.stop(); still(); $("#gpic").hidden = true; stage.classList.remove("picture"); grid.hidden = true; labelled = []; drawLabels();
    const me = sat = { live: true, on: false, lit: null, sim: 0, last: 0, boost: 1, boostTo: 1, T0: Date.now() };
    tleNow().then(sats => {
      if (sat !== me || !on || !satMode) return; const s = sats.find(x => x.name === "HYPSO-2") || sats[0];
      if (!s) { $("#gtitle").textContent = "No orbit elements"; $("#gsub").textContent = "The satellites' latest TLE is not there (reports/tle.json)"; $("#gtags").innerHTML = ""; return; }
      Object.assign(me, { on: true, name: s.name, tle: s }); satFade(true, true); liveLock();
      const pos = t => s.at(me.T0 + t * 1000), ll = t => pos(t).slice(0, 2);
      const cam = t => { const p = ll(t), hd = courseOf(p, ll(t + 5)); return { ...satCamera(p, hd), heading: hd }; };
      const period = 2 * Math.PI / (+s.line2.slice(52, 63) * 2 * Math.PI / 86400);
      const ground = t0 => { const lines = [[]]; let prev = null; for (let t = t0 - period / 2; t <= t0 + period; t += 30) { const p = ll(t); if (prev && Math.abs(p[0] - prev[0]) > 180) lines.push([]); lines.at(-1).push(p); prev = p; } return lines.filter(l => l.length > 1); };
      const near = all.filter(c => c.lat != null && trackOf(c)), reach = 350; map.satLiveOn = true;   // km to the side
      const below = p => { let best = null; for (const c of near) { if (Math.abs(c.lat - p[1]) > 6) continue; const t = trackOf(c), a = t.alongOf(p), side = t.sideOf(p); if (a < t.a0 - 40 || a > t.a1 + 40 || side > reach) continue; if (!best || side < best.side) best = { c, side }; } return best?.c || null; };
      satLine(ground(0)); let drawnAt = 0;
      const frame = now => {
        if (sat !== me || !on || !satMode || set.strack !== "live") { me.on = false; map.satLiveOn = false; map.satNowDraw?.(); liveLock(); return; }
        const dt = playing ? (now - me.last) / 1000 : 0; me.last = now;
        if (now - (me.skipT || 0) > 250) { me.skipT = now; me.hit = below(ll(me.sim)); }
        if (playing) me.sim = (Date.now() - me.T0) / 1000;   /* real time: paused, it waits; played again, it is where the satellite is then */
        const { heading: hd, ...c } = cam(me.sim); me.p = c.center; me.hd = hd; me.alt = pos(me.sim)[2];
        if (me.hit !== me.lit) { me.lit = me.hit; overlay.set({ chosen: me.lit, group: [], trail: [] }); if (me.lit) caption(me.lit); }
        if (!me.lit) { $("#gtitle").textContent = `${me.name} over ${satLL(me.p)}`; $("#gsub").textContent = "No earlier capture below"; $("#gtags").innerHTML = ""; }
        satJump(c); satSweep(me); satLook(me, now);
        if (Math.abs(me.sim - drawnAt) > 600) { drawnAt = me.sim; satLine(ground(me.sim)); }
        requestAnimationFrame(frame);
      };
      const { heading: _h, ...start } = cam(0), here = map.getCenter(), took = calm ? 0 : 2600 * +set.move;
      const begin = () => { if (sat !== me) return; moving = false; me.last = performance.now(); requestAnimationFrame(frame); };
      if (took) { moving = true; map.flyTo({ ...start, duration: took, curve: 1.5, minZoom: peak([here.lng, here.lat], start.center, map.getZoom(), start.zoom), essential: true }); let once = false; const end = () => { if (!once) { once = true; begin(); } }; map.once("moveend", end); setTimeout(end, took + 600); }
      else { map.jumpTo(start); begin(); }
    });
  }
  function fly(g, n, quick) {                 // flies from capture to capture, and lays its RGB in its place; quick: back to this one (Reset view)
    if (satMode && !calm) return set.strack === "live" ? satLive() : set.strack === "orbit" ? satOrbit() : set.strack === "history" ? satHistory(g, n) : satPass(g, n);
    sat = null; satInfo(null); satFade(false); if (map.getSource("sattrack")) satLine(null); taken(false);
    const c = g[0]; $("#gpic").hidden = true; stage.classList.remove("picture"); map.resize();
    const b = bounds(g); if (b.isEmpty()) return groups.length > 1 && go(1);
    const same = g.length > 1 && g.every(x => apart(x, c) < 60); labelled = same ? [] : g; grid.hidden = !same;   // on top of each other: side by side instead
    const earlier = set.keep === "1" ? [...new Set([overlay.chosen, ...overlay.group, ...overlay.trail])].filter(x => x && !g.includes(x)).slice(0, 40) : [];
    const fade = set.labels === "land"; labels.classList.toggle("away", fade); const arrive = () => requestAnimationFrame(() => requestAnimationFrame(() => labels.classList.remove("away")));   // two frames: the fading in is seen also after a jump
    overlay.set({ chosen: c, group: g.slice(1), trail: earlier }); if (g.length > 1) captionMany(g); else caption(c); still(); drawLabels();
    if (same) grid.innerHTML = g.map(x => `<a href="#/captures/${encodeURIComponent(x.name)}"><img alt="" src="${src(x)}"><span>${esc(stamp(x).slice(0, 16))}</span></a>`).join("");
    const wide = g.length > 1 && !grid.hidden ? 50 : g.length > 1 ? Math.min(230, stage.clientWidth / 4) : 50, pad = { top: 60, bottom: 150, left: wide, right: wide }, pitch = +set.angle, bearing = set.look === "orbit" && orbited ? map.getBearing() : bearingFor(c), cam = map.cameraForBounds(b, { padding: pad, maxZoom: 9, bearing }), took = calm ? 0 : quick ?? 2600 * +set.move;
    if (cam) Object.assign(cam, { bearing, pitch, zoom: Math.max(1, cam.zoom - pitch / 60 * 0.4 - +set.zoom) });   // off nadir: a little farther, so the capture stays in view
    if (cam && driven()) {                    // the loop above flies, turns and swings
      const c0 = map.getCenter(), from = { center: [c0.lng, c0.lat], zoom: map.getZoom(), bearing: map.getBearing() }, to = { center: [cam.center.lng ?? cam.center[0], cam.center.lat ?? cam.center[1]], zoom: cam.zoom, bearing };
      drv.bearing = from.bearing; orbited = set.look === "orbit";
      const mid = peak(from.center, to.center, from.zoom, to.zoom);
      const started = !!drv.hold, fromSign = started ? drv.sign : set.odir === "ccw" ? -1 : 1, toSign = set.odir === "alt" ? (started ? -Math.sign(fromSign || 1) : 1) : set.odir === "ccw" ? -1 : 1;
      if (!drv.on) drv.sign = fromSign;
      map.stop(); moving = !!took; drv.flight = { from, to, mid, fromSign, toSign, t0: performance.now(), dur: Math.max(1, took), done: () => { moving = false; arrive(); if (live(n)) run(); } }; drive();
    } else { stopDriving();
      if (took && cam) { moving = true; const c0 = map.getCenter(), c1 = cam.center; map.flyTo({ ...cam, duration: took, curve: 1.5, minZoom: peak([c0.lng, c0.lat], [c1.lng ?? c1[0], c1.lat ?? c1[1]], map.getZoom(), cam.zoom), essential: true }); let once = false; const end = () => { if (!once) { once = true; moving = false; arrive(); if (live(n)) run(); } }; map.once("moveend", end); setTimeout(end, took + 600); } else { if (cam) map.jumpTo(cam); else map.fitBounds(b, { padding: pad, maxZoom: 9, animate: false }); arrive(); run(); }
    }
  }
  // the radio: the station of capture c, and the next capture's made ready (it starts silently before the move to it)
  // the station on the map: a radio icon at its place, with its name
  let radioNow = null, radioPin = null;
  function pinStation(x) {
    radioNow = x; const ok = on && set.radioPin && onMap() && x && Number.isFinite(+x.geo_lat) && Number.isFinite(+x.geo_long) && (+x.geo_lat || +x.geo_long);
    if (!ok) { radioPin?.remove(); radioPin = null; return; }
    if (!radioPin) { const el = document.createElement("div"); el.className = "radiopin"; el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zm2-1 10-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="8.5" cy="15" r="2.5" fill="currentColor"/><path d="M14 13h4M14 17h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span></span>`; radioPin = new maplibregl.Marker({ element: el, anchor: "bottom", opacity: "1", opacityWhenCovered: "0" });   /* hidden on the far side of the globe */ }
    const el = radioPin.getElement(); el.querySelector("span").textContent = x.name.trim(); el.title = `Radio: ${radio.label(x)}`; el.setAttribute("aria-label", el.title);
    radioPin.setLngLat([+x.geo_long, +x.geo_lat]).addTo(map);
  }
  radio.onstation = pinStation;
  const radioAt = (c, move) => { const flight = onMap() && !calm ? 2.6 * +set.move : 0; radio.at(c, move, groups[(at + 1) % groups.length]?.[0], +set.speed > 0 ? move + +set.speed + flight : 0); };
  function show() {
    const g = groups[at], n = ++shown; if (!g) return; const c = g[0]; if (!(onMap() && satMode)) radioAt(c, onMap() && !calm ? 2.6 * +set.move : 0); for (const x of groups[(at + 1) % groups.length]) new Image().src = src(x);
    if (onMap()) return fly(g, n);
    grid.hidden = true; labelled = []; drawLabels();
    still(); const img = new Image(); stage.classList.add("picture");
    img.onload = () => { if (!live(n)) return; const p = $("#gpic"); p.hidden = false; p.src = img.src; p.alt = `RGB of ${c.name}`; p.classList.remove("in"); void p.offsetWidth; p.classList.add("in"); caption(c); run(); };
    img.onerror = () => { if (live(n) && groups.length > 1) go(1); }; img.src = src(c);
  }
  satFlying = () => on && onMap() && satMode && !calm;
  function go(d) { if (onMap() && satMode && !calm) return satSpeed(d); advance(d); }   // satellite view: Before and Next are slower and faster
  function satWay(d) {                       // ◀◀ and ▶▶: which way it flies
    satDir = d; for (const [id, on] of [["grw", d < 0], ["gff", d > 0]]) $("#" + id).setAttribute("aria-pressed", String(on));
    if (sat) { if (!playing) play(true); satInfo(sat); }
  }
  $("#grw").onclick = () => satWay(-1); $("#gff").onclick = () => satWay(1);
  function satReal() { set.satv = "10"; satDir = 1; $("#gsatv").value = "10"; for (const [id, v] of [["grw", "false"], ["gff", "true"]]) $("#" + id)?.setAttribute("aria-pressed", v); }   // satellite view starts at 10 times the real speed, forward
  function satSpeed(d) {
    const i = SATV.findIndex(([k]) => k === set.satv), j = Math.max(0, Math.min(SATV.length - 1, (i < 0 ? 1 : i) + d)); if (j === i) return;
    set.satv = SATV[j][0]; keepSet(); $("#gsatv").value = set.satv; if (sat) satInfo(sat);
  }
  function advance(d) { if (!groups.length) return; const was = at; at = (at + d + groups.length) % groups.length; if (d > 0 && at < was && set.order === "random") { const last = groups[was][0]; list = shuffled(all); groups = group(); at = groups[0].includes(last) && groups.length > 1 ? 1 : 0; } show(); }
  function run() { if (sat) return; still(); if (!playing || !on || groups.length < 2 || !(+set.speed > 0)) return;   // 0: until Next
    void bar.offsetWidth; bar.style.transition = `width ${set.speed}s linear`; bar.style.width = "100%"; timer = setTimeout(() => on && document.body.contains(stage) && go(1), set.speed * 1000); }
  function play(v) { playing = v; if (v && driven() && on) drive(); const b = $("#gplay"); b.textContent = v ? "❚❚" : "▶"; b.title = v ? "Pause (space)" : "Play (space)"; b.setAttribute("aria-label", v ? "Pause" : "Play"); if (!(v && moving)) run(); }
  const again = () => { const now = current(); overlay.reset(); gather(); arrange(all.includes(now) ? now : null); show(); };
  $("#gorder").innerHTML = opts(ORDERS, set.order); $("#gview").innerHTML = opts(VIEWS, set.view); $("#gspeed").innerHTML = opts(SPEEDS, SPEEDS.some(([k]) => k === set.speed) ? set.speed : "custom"); $("#gcustomrow").hidden = SPEEDS.some(([k]) => k === set.speed); $("#gcustom").value = set.speed || 30; $("#gmove").innerHTML = opts(MOVES, set.move); $("#gkeep").innerHTML = opts(KEEPS, set.keep); $("#glabels").innerHTML = opts(LABELS, set.labels);
  $("#gkeep").onchange = e => { set.keep = e.target.value; keepSet(); e.target.blur(); if (set.keep !== "1") overlay.set({ trail: [] }); }; $("#glabels").onchange = e => { set.labels = e.target.value; keepSet(); e.target.blur(); };
  const applyLines = () => { overlay.noLines = on && set.lines === "none"; setOutlines(map, { hide: set.lines !== "all", line: 0.35 }); showColours(map); overlay.draw(); };
  $("#glines").innerHTML = opts(GLINES, set.lines); $("#glines").onchange = e => { set.lines = e.target.value; keepSet(); e.target.blur(); applyLines(); };
  $("#gmany").innerHTML = opts(MANY, set.many); $("#gmany").onchange = e => { set.many = e.target.value; keepSet(); e.target.blur(); arrange(); show(); };
  $("#gangle").innerHTML = opts(ANGLES, set.angle); $("#glook").innerHTML = opts(LOOKS, set.look); $("#gorbit").innerHTML = opts(ORBITS, set.orbit); $("#gzoom").innerHTML = opts(ZOOMS, set.zoom); $("#godir").innerHTML = opts(ODIRS, set.odir); $("#gfade").innerHTML = opts(FADES, set.fade); const capShow = () => { const g = $(".gcap"); if (g) { g.classList.toggle("capshort", set.cap === "short"); g.classList.toggle("capoff", set.cap === "off"); } }; $("#gcapset").innerHTML = opts(CAPS, set.cap); capShow(); $("#gcapset").onchange = e => { set.cap = e.target.value; keepSet(); e.target.blur(); capShow(); }; $("#ghop").innerHTML = opts(HOPS, set.hop); $("#ghop").onchange = e => { set.hop = e.target.value; keepSet(); e.target.blur(); }; $("#gfade").onchange = e => { set.fade = e.target.value; keepSet(); e.target.blur(); overlay.fade = calm ? 0 : +set.fade; }; $("#gtilt").innerHTML = opts(TILTS, set.tilt);
  $("#godir").onchange = e => { set.odir = e.target.value; keepSet(); e.target.blur(); }; $("#gswing").innerHTML = opts(SWINGS, set.swing); $("#gswing").onchange = e => { set.swing = e.target.value; keepSet(); e.target.blur(); }; $("#gtilt").onchange = e => { setTimeout(orbitRow); set.tilt = e.target.value; keepSet(); e.target.blur(); if (driven() && playing) { if (!drv.hold) { const c0 = map.getCenter(); drv.hold = { center: [c0.lng, c0.lat], zoom: map.getZoom() }; drv.bearing = map.getBearing(); } drive(); } else stopDriving(); };
  const orbitRow = () => {
    const sv = onMap() && satMode;   // satellite view: − slower, ◀◀ rewind, ▶▶ forward, + faster
    { const x = $("#gsrchgrow"), y = $("#gsrchgcrow"); if (x) x.hidden = set.radio !== "local" || !satMode; if (y) y.hidden = !x || x.hidden || $("#gsrchg").value !== "custom"; }   // changing the station on a clock: satellite view only
    for (const id of ["grw", "gff"]) { const f = stage.closest(".explorer, body").querySelector(`[data-fs=${id}]`); $("#" + id).hidden = !sv; if (f) f.hidden = !sv; }
    for (const [id, a, b, sa, sb] of [["gprev", "Slower", "Before", "−", "|◀"], ["gnext", "Faster", "Next", "+", "▶|"]]) {
      const t = sv ? a : b, x = $("#" + id), k = id === "gprev" ? "←" : "→", f = stage.closest(".explorer, body").querySelector(`[data-fs=${id}]`);
      for (const e of [x, f]) if (e) { e.textContent = sv ? sa : sb; e.setAttribute("aria-label", t); } if (x) x.title = `${t} (${k})`;
    } stage.closest(".explorer, body").querySelectorAll(".satrow").forEach(r => { r.hidden = !onMap() || !satMode; }); stage.closest(".explorer, body").querySelectorAll(".satorb").forEach(r => { r.hidden = !onMap() || !satMode || set.strack !== "orbit"; }); $("#gorbit").closest("label").hidden = $("#godir").closest("label").hidden = !onMap() || set.look !== "orbit"; if (set.orbit === "0") $("#godir").closest("label").hidden = true; $("#gswing").closest("label").hidden = !onMap() || set.tilt !== "swing"; $("#gtilt").closest("label").hidden = $("#ghop").closest("label").hidden = $("#gfade").closest("label").hidden = !onMap();
    if (satMode) {                             // the satellite view: only its own settings (and the pictures, captions and outlines)
      for (const id of ["gorder", "gmany", "gspeed", "gmove", "gzoom", "glook", "gorbit", "godir", "gswing", "gtilt", "ghop", "gcustomrow"]) { const r = $("#" + id)?.closest("label, .vrow") || $("#" + id); if (r) r.hidden = true; }
    } else for (const id of ["gorder", "gmany", "gspeed", "gmove", "gzoom", "glook"]) { const r = $("#" + id)?.closest("label"); if (r) r.hidden = false; }
    const more = stage.closest(".explorer, body").querySelector(".gmore"); if (more) more.hidden = satMode;
    const cam = stage.closest(".explorer, body").querySelector('[data-fold="gset-camera"] > summary'); if (cam) cam.textContent = satMode ? "Satellite" : "Camera"; gtab(); };
  $("#gorbit").onchange = e => { setTimeout(orbitRow); set.orbit = e.target.value; keepSet(); e.target.blur(); }; $("#gzoom").onchange = e => { set.zoom = e.target.value; keepSet(); e.target.blur(); if (onMap()) show(); };
  $("#gangle").onchange = e => { set.angle = e.target.value; keepSet(); e.target.blur(); if (onMap()) show(); }; $("#gsatv").innerHTML = opts(SATV, set.satv); $("#gsatdir").innerHTML = opts(SATDIR, set.satdir); $("#gstrack").innerHTML = opts(STRACKS, set.strack);
  const satAgain = () => { keepSet(); orbitRow(); sat = null; liveLock(); if (onMap() && satMode) show(); };
  let liveT = null; const liveBox = () => { clearInterval(liveT); const box = $("#gsatlive"); if (!box) return; box.hidden = true; if (set.snow !== "1") return;
    tleNow().then(sats => { const s = sats[0]; if (!s || set.snow !== "1") return; const fill = () => { if (!document.body.contains(box)) return clearInterval(liveT); box.hidden = !on; if (on) box.innerHTML = `<div><b>${esc(s.name)} now</b></div>${satRows(s).map(r => `<div>${esc(r)}</div>`).join("")}`; }; liveT = setInterval(fill, 1000); fill(); }); };
  addEventListener("hypso-satfly", function fl() { if (!document.body.contains(stage)) return removeEventListener("hypso-satfly", fl); set.strack = "live"; $("#gstrack").value = "live"; if (satMode) satAgain(); else { keepSet(); sat = null; } });
  $("#glive").onclick = () => { satFly(); if (!satMode) document.querySelector('[data-view="sat"]')?.click(); };
  $("#gsnow").value = set.snow || "0"; $("#gsnow").onchange = e => { set.snow = e.target.value; keepSet(); e.target.blur(); liveBox(); }; liveBox();
  $("#gsatmost").innerHTML = opts(SATMOST, set.satmost); $("#gsatgap").innerHTML = opts(SATGAP, set.satgap); $("#gsfin").innerHTML = opts(SATFADES, set.sfin); $("#gsfout").innerHTML = opts(SATFADES, set.sfout); $("#gsskip").innerHTML = opts(SATSKIP, set.sskip); $("#gssweep").value = set.ssweep; $("#gscraft").value = set.scraft; $("#gssize").value = set.ssize; $("#gsreveal").value = set.sreveal; $("#gsnight").value = set.snight; $("#gssunsky").value = set.ssunsky; $("#gssun").value = set.ssun; $("#gsnode").disabled = set.ssun !== "fixed"; $("#gsslow").value = set.sslow; $("#gsafter").value = set.safter;
  for (const [id, k] of [["gsatmost", "satmost"], ["gsatgap", "satgap"], ["gsfin", "sfin"], ["gssweep", "ssweep"], ["gscraft", "scraft"], ["gssize", "ssize"], ["gsreveal", "sreveal"], ["gsslow", "sslow"], ["gsafter", "safter"], ["gsfout", "sfout"], ["gsskip", "sskip"]]) $("#" + id).onchange = e => { set[k] = e.target.value; keepSet(); e.target.blur(); if (overlay.sat) { satFade(true, !!sat?.orbit); overlay.set({}); } };
  $("#gsatv").onchange = e => { set.satv = e.target.value; keepSet(); e.target.blur(); }; $("#gsatdir").onchange = e => { set.satdir = e.target.value; e.target.blur(); satAgain(); }; $("#gstrack").onchange = e => { set.strack = e.target.value; e.target.blur(); satAgain(); };
  $("#gssun").onchange = e => { set.ssun = e.target.value; $("#gsnode").disabled = set.ssun !== "fixed"; keepSet(); e.target.blur(); satAgain(); };
  for (const [id, k] of [["gsnight", "snight"], ["gssunsky", "ssunsky"]]) $("#" + id).onchange = e => { set[k] = e.target.value; keepSet(); e.target.blur(); if (overlay.sat) satSky(true); };
  for (const [id, k] of [["gsalt", "salt"], ["gsinc", "sinc"], ["gsnode", "snode"], ["gsu", "su"]]) { const i = $("#" + id); i.value = set[k]; i.onchange = () => { const v = +i.value; if (!Number.isFinite(v) || v < +i.min || v > +i.max) { i.value = set[k]; return; } set[k] = String(v); satAgain(); }; }
  $("#glook").onchange = e => { set.look = e.target.value; satReal(); orbited = false; keepSet(); e.target.blur(); orbitRow(); if (onMap()) show(); };
  // the settings in the left side bar: a section without any setting for this view is hidden
  function gtab() { for (const x of document.querySelectorAll(".gsethere")) { const d = x.closest("details"); if (d) d.hidden = !x.querySelector(".vrow:not([hidden])"); } }
  const moves = () => { for (const id of ["#gmove", "#gmany", "#gkeep", "#glabels", "#glines"]) $(id).closest("label").hidden = !onMap(); $("#gangle").closest("label").hidden = $("#glook").closest("label").hidden = $("#gzoom").closest("label").hidden = !onMap(); orbitRow(); if (!onMap()) { groups = list.map(c => [c]); } }; moves(); $("#gmove").onchange = e => { set.move = e.target.value; keepSet(); e.target.blur(); };
  $("#gprev").onclick = () => go(-1); $("#gnext").onclick = () => go(1); $("#gplay").onclick = () => play(!playing);
  $("#gorder").onchange = e => { set.order = e.target.value; keepSet(); e.target.blur(); arrange(); show(); }; $("#gview").onchange = e => { const now = current(); set.view = e.target.value; keepSet(); e.target.blur(); overlay.reset(); moves(); pinStation(radioNow); gtab(read("gtab", "show")); arrange(now); show(); }; $("#gspeed").onchange = e => { const v = e.target.value, custom = v === "custom"; $("#gcustomrow").hidden = !custom; set.speed = custom ? Math.max(1, Math.min(3600, +$("#gcustom").value || 30)) : +v; keepSet(); e.target.blur(); run(); if (custom) $("#gcustom").focus(); };
  { const rs = $("#gradioset"), q = $("#gstationq"), pick = $("#gstation"), vol = $("#gvol"); let wait = 0;
    const rows = () => { $("#gstationrow").hidden = set.radio !== "one"; $("#gstationpick").hidden = set.radio !== "one" || !pick.options.length; for (const r of ["#gvolrow", "#grfaderow", "#gnowrow", "#gpinrow", "#ghistrow"]) $(r).hidden = set.radio === "off"; $("#grfaderow").hidden ||= set.radio !== "local"; $("#grrangerow").hidden = set.radio !== "local"; $("#gsrchgrow").hidden = set.radio !== "local" || !satMode; $("#gsrchgcrow").hidden = $("#gsrchgrow").hidden || $("#gsrchg").value !== "custom"; $("#gsrsearow").hidden = set.radio !== "local"; };
    rs.value = set.radio; vol.value = set.rvol; $("#grfade").value = String(set.rfade); $("#gnowp").checked = set.nowPlaying !== false; $("#gpin").checked = !!set.radioPin; $("#gpin").onchange = e => { set.radioPin = e.target.checked; keepSet(); pinStation(radioNow); };
    $("#grrange").value = set.rrange; $("#grrange").onchange = e => { set.rrange = e.target.value; keepSet(); };   /* the next change of station uses it */ $("#gsrsea").value = set.srsea;
    const chg = $("#gsrchg"), chgc = $("#gsrchgc"), chgRow = () => { const preset = [...chg.options].some(o => o.value === String(set.srchg)); chg.value = preset ? String(set.srchg) : "custom"; $("#gsrchgcrow").hidden = $("#gsrchgrow").hidden || preset; chgc.value = preset ? (+set.srchg || 60) : set.srchg; };
    chgRow(); chg.onchange = () => { if (chg.value === "custom") { $("#gsrchgcrow").hidden = false; chgc.value = +set.srchg || 60; chgc.focus(); return; } set.srchg = chg.value; keepSet(); chgRow(); };   /* Custom: any whole number of seconds */
    chgc.onchange = () => { const v = Math.round(+chgc.value); if (!(v >= 5 && v <= 3600)) { chgc.value = +set.srchg || 60; return; } set.srchg = String(v); keepSet(); chgRow(); }; $("#gsrsea").onchange = e => { set.srsea = e.target.value; keepSet(); }; $("#grfade").onchange = e => { set.rfade = e.target.value; keepSet(); }; $("#gnowp").onchange = e => { set.nowPlaying = e.target.checked; keepSet(); radio.show(); }; $("#ghistclear").onclick = () => { if (confirm("Clear the history of radio stations in this browser?")) radio.clear(); };
    $("#ghist").onclick = e => { const b = e.target.closest("[data-replay]"); if (!b) return; set.radio = radio.session = rs.value = "one"; set.station = b.dataset.replay; set.stationName = b.dataset.name; pick.innerHTML = `<option value="${esc(set.station)}">${esc(set.stationName)}</option>`; keepSet(); rows(); radio.use(set); }; radio.drawHistory(); if (set.station) pick.innerHTML = `<option value="${esc(set.station)}">${esc(set.stationName || "chosen station")}</option>`; rows();
    rs.onchange = () => { set.radio = radio.session = rs.value; keepSet(); rows(); radio.use(set); if (on && set.radio === "local" && current() && !satMode) radioAt(current(), 0); };
    q.oninput = () => { clearTimeout(wait); const t = q.value.trim(); if (t.length < 2) return; wait = setTimeout(() => radio.search(t).then(l => { pick.innerHTML = `<option value="">${l.length ? `${l.length} found: choose one` : "none found"}</option>` + l.map(x => `<option value="${esc(x.stationuuid)}">${esc(radio.label(x))}</option>`).join(""); rows(); }).catch(() => { pick.innerHTML = `<option value="">Radio Browser did not answer</option>`; rows(); }), 400); };
    pick.onchange = () => { if (!pick.value) return; set.station = pick.value; set.stationName = pick.selectedOptions[0].textContent; keepSet(); radio.use(set); };
    vol.oninput = () => { set.rvol = +vol.value; radio.volume(set.rvol); keepSet(); };
    stage.prepend($("#gradio")); $("#gradio .roff").onclick = () => { rs.value = "off"; rs.onchange(); }; $("#gradio .rpause").onclick = () => radio.toggle();   /* the radio bar: across the top of the map or picture */ $("#gradio .rname").onclick = e => { if (!e.currentTarget.getAttribute("href")) { e.preventDefault(); radio.toggle(); } }; }
  $("#gcustom").onchange = e => { set.speed = Math.max(1, Math.min(3600, Math.round(+e.target.value) || 30)); e.target.value = set.speed; keepSet(); if (SPEEDS.some(([k]) => k === set.speed)) { $("#gspeed").value = String(set.speed); $("#gcustomrow").hidden = true; } run(); };
  // looking around (drag, wheel, touch, turning or tilting by hand) takes the camera until the next move; the show goes on
  const grab = () => { if (!on || sat) return;   /* satellite view: wheel, drag and touch adjust the view, it flies on */ const f = drv.flight; stopDriving(); if (f) f.done(); taken(true); };
  // Reset view: back to the capture's own view (or the group's), and the orbit, swing or sweep go on; shown once the camera is taken
  function taken(v) { for (const b of [$("#greset"), stage.closest(".explorer, body").querySelector("[data-fs=greset]")]) if (b) b.hidden = !v; }
  const resetView = () => { const g = groups[at]; if (!on || !g || !onMap() || satMode) return; fly(g, ++shown, 1200); };
  $("#greset").onclick = resetView;
  for (const e of ["wheel", "dragstart", "touchstart"]) map.on(e, grab);
  for (const e of ["rotatestart", "pitchstart"]) map.on(e, ev => { if (ev.originalEvent) grab(); });
  const keys = e => { if (!on || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || $("#basket")?.open) return; if (e.key === "ArrowRight") go(1); else if (e.key === "ArrowLeft") go(-1); else if (e.key === " " && e.target.tagName !== "BUTTON") { e.preventDefault(); play(!playing); } else if (e.key === "f" && !e.ctrlKey && !e.metaKey) $("#full").click(); else if (e.key.toLowerCase() === "c" && !e.ctrlKey && !e.metaKey && !sat && !$("#greset").hidden) resetView();
    else if (sat && !e.ctrlKey && !e.metaKey && "adwsc-=+".includes(e.key.toLowerCase()) && e.key.length === 1) { const k = e.key.toLowerCase(); if (k === "-") zoomBy(-0.5); else if (k === "=" || k === "+") zoomBy(0.5); else if (k === "c") look.b = look.p = look.z = 0; else if (k === "a") look.b -= 15; else if (k === "d") look.b += 15; else if (k === "w") look.p = Math.min(85, look.p + 10); else look.p = Math.max(-85, look.p - 10); } };
  const hide = () => { if (document.hidden) clearTimeout(timer); else if (on && !moving) run(); };
  let x0 = null; const slide = $(".slide", stage); slide.onpointerdown = e => { x0 = e.clientX; }; slide.onpointerup = e => { if (!onMap() && x0 != null && Math.abs(e.clientX - x0) > 60) go(e.clientX < x0 ? 1 : -1); x0 = null; };
  { const gone = () => { if (!document.body.contains(stage)) { radio.stop(); if (on) try { leave(); } catch { /* the map is gone with the page */ } window.removeEventListener("hashchange", check); } };   /* another page: the radio (and the show) stop */
    const check = () => [0, 400, 1500].forEach(ms => setTimeout(gone, ms)); window.addEventListener("hashchange", check); }
  function leave() {
    if (!on) return; on = false; shown++; sat = null; satInfo(null); satFade(false); if (map.getSource("sattrack")) satLine(null); still(); radio.stop(); pinStation(null); window.removeEventListener("keydown", keys); document.removeEventListener("visibilitychange", hide); state.gallery = null; stage.classList.remove("picture"); labelled = []; labels.innerHTML = ""; grid.hidden = true;
    overlay.fade = 0; overlay.noLines = false; showColours(map); for (const [x, parent, next] of moved) { x.classList.remove("undertr"); parent.insertBefore(x, next); } moved = []; map.stop(); stopDriving(); taken(false); drv.hold = null; orbited = false; if (map.getPitch() || map.getBearing()) map.easeTo({ pitch: 0, bearing: 0, duration: 500 }); map.keyboard.enable(); overlay.reset(); overlay.trail = []; labels.classList.remove("away"); overlay.set(before); product(productNow()); $("#opacity").disabled = overlay.mode === "outline";
  }
  return {
    use(k) { if (!on) return; set.product = k; overlay.picture = src; overlay.has = null; again(); },
    enter(first, sv) { satMode = !!sv; liveLock(); orbitRow(); on = true; satReal(); radio.use(set); { const box = map.getContainer(), tr = $(".maplibregl-ctrl-top-right", box); moved = [$(".maplibregl-ctrl-attrib", box), $(".where-mouse", box)].filter(Boolean).map(x => [x, x.parentNode, x.nextSibling]); if (tr) moved.forEach(([x]) => { x.classList.add("undertr"); tr.appendChild(x); }); } set.product = productNow(); before = { mode: overlay.mode, group: [] }; overlay.reset(); Object.assign(overlay, { mode: "one", picture: src, peek: null, fade: calm ? 0 : +set.fade }); $("#opacity").disabled = false; map.keyboard.disable(); window.addEventListener("keydown", keys); document.addEventListener("visibilitychange", hide); state.gallery = { pause() { if (playing) play(false); }, stop() { on = false; shown++; clearTimeout(timer); window.removeEventListener("keydown", keys); document.removeEventListener("visibilitychange", hide); } }; gather(); arrange(first); applyLines(); play(playing); show(); },
    leave, refresh() { if (!on) return; const now = groups[at], key = now?.map(c => c.name).join(); gather(); arrange(); if (groups[at]?.map(c => c.name).join() !== key) show(); else if (now) $("#gcount").textContent = set.order === "random" ? "" : `${at + 1} of ${groups.length}`; },
    jump(c) { const i = groups.findIndex(g => g.includes(c)); if (i >= 0) { at = i; show(); } },
  };
}

// ---------------------------------------------------------------- management (admins): accounts, requests, rescans, state
const ago = t => { if (!t) return "never"; const s = Date.now() / 1000 - t; return s < 90 ? "just now" : s < 5400 ? `${Math.round(s / 60)} min ago` : s < 172800 ? `${Math.round(s / 3600)} h ago` : `${Math.round(s / 86400)} days ago`; };
function personLine(r) {
  const p = r.profile; if (!p || !Object.keys(p).length) return "";
  return `<p><b>From:</b> ${esc(p.full_name || r.user)}${p.position ? ", " + esc(p.position) : ""}${p.affiliation ? ", " + esc(p.affiliation) : ""}${p.contact_email ? `, <a href="mailto:${esc(p.contact_email)}">${esc(p.contact_email)}</a>` : ""}${p.phone ? ", " + esc(p.phone) : ""}${p.website && /^https?:/.test(p.website) ? `, ${ext(esc(p.website), esc(p.website))}` : ""}${p.about ? `<br><span class="mute">${esc(p.about)}</span>` : ""}</p>`;
}
function progressBlock(r) {
  const all = Object.entries(r.progress || {}); if (!all.length) return "";
  const n = k => all.filter(x => x[1] === k).length, share = k => 100 * n(k) / all.length;
  const sw = (k, t) => `<span class="runkey"><i class="part-${k}"></i>${t}</span>`;
  return `<div class="reqprog"><p class="small runhead"><b>Progress</b> ${n("done")} of ${all.length} done</p><div class="compo run" role="img" aria-label="${n("done")} of ${all.length} done"><i class="part-done" style="width:${share("done")}%"></i><i class="part-started" style="width:${share("started")}%"></i><i class="part-failed" style="width:${share("failed")}%"></i></div><p class="small">${sw("done", `done ${n("done")}`)}${sw("started", `being processed ${n("started")}`)}${n("failed") ? sw("failed", `a step failed ${n("failed")}`) : ""}${sw("waiting", `waiting ${all.length - n("done") - n("started") - n("failed")}`)}</p></div>`;
}
/* a request's captures with what became of each (its progress once it runs); the name links to the capture once it is in the catalog */
const REQ_CAP_STATES = { done: ["done", "st-done"], started: ["being processed", "st-running"], failed: ["a step failed", "st-rejected"], waiting: ["waiting", "st-waiting"], asked: ["asked for", "st-new"], none: ["no record", "st-new"] };
const requestCaptures = r => capFold((r.data.captures || []).map(c => { const n = String(c).split(" ")[0]; return [n, r.progress ? r.progress[n] || (REQ_FINISHED.includes(r.status) ? "none" : "waiting") : "asked"]; }), REQ_CAP_STATES, undefined, r.failures);
const STARTS = [["wait", "approve only, start later"], ["queue", "and queue it"], ["now", "and run it now in the background"]];
const canStart = r => r.kind === "processing" && (r.direct && r.user === state.user?.name ? mayProcess() : state.user?.starts && (state.user.role === "admin" || state.user.approves.includes("processing")));
/* who approves or starts processing: its place in the queue (Urgent needs the permission process_now), until it runs */
const priorityMenu = r => r.kind === "processing" && ["new", "accepted", "failed", "partial", "queued"].includes(r.status) ? `<label class="small primenu">Priority <select data-priority title="Its place in the queue: Urgent first, then High, Normal, Low; the oldest first within each">${PRIORITIES.map(([k, x]) => `<option value="${k}" ${k === (r.data.priority || "normal") ? "selected" : ""} ${k === "urgent" && !mayNow() && r.data.priority !== "urgent" ? "disabled" : ""}>${x}</option>`).join("")}</select></label>` : "";
function startActions(r, more = "") {        // for who may start processing: an approved request, one that failed, one that waits;
  const row = b => b || more ? `<div class="row startrow">${b}${more}</div><p class="problem startbad" role="alert"></p>` : "";   // more: Edit, Withdraw, Remove, after them
  if (!canStart(r)) return row("");
  const pri = priorityMenu(r);
  if (["accepted", "failed", "partial"].includes(r.status)) return row(`<button type="button" data-start="queue" class="primary" ${r.status === "partial" ? `title="Processed captures are skipped: only the others are done again"` : ""}>${r.status === "failed" ? "Queue again" : r.status === "partial" ? "Queue again for the rest" : "Queue"}</button>${mayNow() || may("start_processing") ? `<button type="button" data-start="now" title="Start it now, beside what is running (asks first)">Run now</button>` : ""}${pri}`);
  return row(r.status === "queued" ? `<button type="button" data-cancel>Take out of the queue</button>${pri}` : pri);
}
function wireStart(t, r, after) {
  const go = async (a, d) => { try { await api(a, d); await whoAmI(); after(); } catch (e) { if (e.over && r.user !== state.user.name && confirm(`${e.message}\n\nStart it anyway? It is charged to ${r.user} all the same.`)) return go(a, { ...d, over: true }); $(".startbad", t).textContent = e.message; } };
  t.querySelectorAll("[data-start]").forEach(b => b.onclick = () => { if (b.dataset.start !== "now" || confirm(`Process ${r.data.captures.length} captures now, beside what is running?\n\nBoth get slower, and the machine is shared with others. Queue them instead unless it is urgent.`)) go("requests/start", { id: r.id, mode: b.dataset.start }); });
  const c = $("[data-cancel]", t); if (c) c.onclick = () => go("requests/cancel", { id: r.id });
  const p = $("[data-priority]", t); if (p) p.onchange = () => go("requests/priority", { id: r.id, priority: p.value });
}
/* the log of a request's processing (run.log), read when opened; its person and who runs the queue or starts processing */
const runLogFold = (id, status) => ["queued", "running", "done", "partial", "failed"].includes(status) ? `<details class="sub runlog" data-runlog="${id}"><summary>Log of the processing</summary><div class="row small"><button type="button" class="small" data-logagain>Read again</button><button type="button" class="small" data-logcopy title="The whole log, to paste in a message or a report">Copy</button><span class="mute" data-logwhen></span></div><pre class="logtext">Reading...</pre></details>` : "";
async function readRunLog(d) {
  const pre = $(".logtext", d), when = $("[data-logwhen]", d);
  try { const x = await api(`requests/${d.dataset.runlog}/log`); pre.textContent = x.log || "Nothing written yet: it starts when the queue reaches it."; pre.scrollTop = pre.scrollHeight; when.textContent = `read ${new Date().toTimeString().slice(0, 8)}${x.status === "running" ? "; it is running, read again for more" : ""}`; }
  catch (e) { pre.textContent = e.message; }
}
document.addEventListener("toggle", e => { const d = e.target; if (d instanceof HTMLDetailsElement && d.dataset.runlog && d.open) readRunLog(d); }, true);   /* toggle does not bubble: caught on the way down */
document.addEventListener("change", e => { const k = e.target.dataset?.keep; if (k) try { localStorage.setItem("hypso." + k, JSON.stringify(e.target.checked)); } catch { /* */ } });   /* a checkbox remembered (data-keep: its name) */
document.addEventListener("click", e => { const b = e.target.closest?.("[data-logagain]"); if (b) readRunLog(b.closest("[data-runlog]"));
  const c = e.target.closest?.("[data-logcopy]"); if (c) copyText($(".logtext", c.closest("[data-runlog]")).textContent).then(() => { c.textContent = "Copied"; setTimeout(() => { c.textContent = "Copy"; }, 1500); }).catch(err => fail(err.message)); });
/* a request opened in a list: on the left what was asked and what became of it, on the right (below on phones) its progress,
   its captures and the log of its processing */
const requestDetail = r => { const d = r.data, answer = r.status !== "new" || r.note ? `${r.status}${r.decided_by ? `; answered by ${r.decided_by}` : ""}${r.note ? `: ${r.note}` : ""}` : "";
  const facts = r.kind === "processing" ? [["Methods", `${d.methods.map(m => METHODS[m]).join(", ")}; ${d.mask ? "masked" : "not masked"}`], ["Setup", d.setup ? "its own (below)" : d.profile ? `the profile ${d.profile}` : "standard"], ["Priority", d.priority || "normal"], ["Afterwards", [d.notify ? "an e-mail" : "", d.pages ? "the analysis pages of its captures" : ""].filter(Boolean).join(" and ") || "nothing more"]]
    : [["Place", `${d.lat}, ${d.lon}`], ["Cloud", `at most ${d.cloud}%`]];
  const left = `${personLine(r)}${table([...facts, ["Reason", d.reason || ""], ...(answer ? [["State", answer]] : []), ...(r.edited_by ? [["Changed", `by ${r.edited_by}, ${ago(r.edited)}`]] : [])])}${d.setup ? `<details class="sub"><summary>Its setup (YAML)</summary><pre class="logtail">${esc(d.setup)}</pre></details>` : ""}`;
  return r.kind === "processing" ? `<div class="reqgrid"><div>${left}</div><div>${progressBlock(r)}${requestCaptures(r)}${runLogFold(r.id, r.status)}</div></div>` : left; };
const requestHead = r => `<summary><span class="badge st-${esc(r.status)}">${esc(r.status)}</span> <b>${r.kind === "target" ? "Target" : "Processing"}</b> ${esc(requestText(r))} <span class="mute">${esc(r.user)}, ${esc(ago(r.created))}</span></summary>`;
// Requests as a table: sorted by a click on a column, found by words, status and kind; a click on a row opens its details
const REQUEST_COLUMNS = [["id", "No.", r => r.id], ["status", "Status", r => r.status], ["kind", "Kind", r => r.kind], ["what", "What", r => requestText(r)], ["user", "From", r => r.user], ["created", "Date", r => r.created], ["reason", "Reason", r => r.data.reason], ["by", "Answered by", r => r.decided_by], ["note", "Note", r => r.note]];
// Also the sheets of management (accounts, datasets, usage): hide = columns hidden at first (a Columns menu when there are many),
// the first column stays in view when the table scrolls sideways; status = false: no status filter; csv: the file's name
function requestTable(el, list, { title = "Requests", key, actions = () => "", wire = () => {}, own = false, opened = [], fresh = 0, kinds = true, columns = REQUEST_COLUMNS, detail = requestDetail, head = "", filters = [], hide = [], sort = "created", status = true, csv = "hypso_requests", find = "Find", badges = {}, down = sort === "created", pick = null, picked = null, side = null }) {   /* pick(row): a click chooses the row (shown elsewhere) instead of opening it; side: an element for Find (then no fold, the table only) */
  let sel = picked;
  const cols = columns.filter(c => (!own || c[0] !== "user") && (kinds || c[0] !== "kind")), set = { sort, down, folded: false, hide, ...read("req." + key, {}) }, open = new Set(opened), choose = cols.length > 8 || !!side;
  const lab = (t, x) => side ? `<label>${t}${x}</label>` : x;
  const colsMenu = choose ? `<details class="cols"><summary>Columns</summary><div>${cols.slice(1).map(([k, t]) => `<label class="check"><input type="checkbox" data-col="${k}" ${set.hide.includes(k) ? "" : "checked"}> ${esc(t)}</label>`).join("")}</div></details>` : "";   /* with side: above the table, as on the other such pages */
  const bar = `<div class="row reqbar">${lab("Words", `<input type="search" placeholder="${esc(find)}" aria-label="Find in ${esc(title)}">`)}${status ? lab("Status", `<select data-f="status" aria-label="Status"><option value="">all</option>${[...new Set(list.map(r => r.status))].sort().map(v => `<option>${esc(v)}</option>`).join("")}</select>`) : ""}${kinds ? lab("Kind", `<select data-f="kind" aria-label="Kind"><option value="">both kinds</option><option>processing</option><option>target</option></select>`) : ""}${filters.map(([k, t, get]) => `<select data-f="${k}" aria-label="${t}"><option value="">${t}: all</option>${[...new Set(list.map(get))].sort().map(x => `<option>${esc(x)}</option>`).join("")}</select>`).join("")}${side ? "" : colsMenu + `<span class="mute small" data-count></span><button type="button" data-csv>CSV</button>`}</div>`;
  el.innerHTML = side ? `<div class="reqs reqbare">${head}<div class="ptools"><span class="mute small" data-count></span><span class="grow"></span>${colsMenu}<button type="button" data-csv>CSV</button></div><div class="sheet reqsheet proctable"><table></table></div></div>` : `<details class="fold reqs" ${set.folded ? "" : "open"}><summary><h2>${title}</h2><span class="mute">${list.length || "none"}</span>${fresh ? ` <span class="badge bell">${fresh} new</span>` : ""}</summary>${head}${bar}<div class="sheet reqsheet"><table></table></div></details>`;
  if (side) side.innerHTML = bar;
  const B = side || el, fold = $("details.reqs", el), tab = $(".reqsheet table", el), keep = () => { try { localStorage.setItem("hypso.req." + key, JSON.stringify(set)); } catch { /* */ } }, shown = () => cols.filter((c, i) => !i || !set.hide.includes(c[0]));
  if (fold) fold.ontoggle = e => { if (e.target === fold) { set.folded = !fold.open; keep(); } };
  const found = () => { const q = $("input[type=search]", B).value.toLowerCase().split(/\s+/).filter(Boolean), v = n => $(`[data-f=${n}]`, B)?.value || "", get = (cols.find(c => c[0] === set.sort) || cols[0])[2], cmp = new Intl.Collator("en", { numeric: true }).compare;
    return list.filter(r => (!v("status") || r.status === v("status")) && (!v("kind") || r.kind === v("kind")) && filters.every(([k, , get]) => !v(k) || get(r) === v(k)) && q.every(w => (cols.map(c => c[2](r)).join(" ") + " " + (r.data?.captures || []).join(" ")).toLowerCase().includes(w))).sort((a, b) => { const x = get(a) ?? "", y = get(b) ?? ""; return (typeof x === "number" && typeof y === "number" ? x - y : cmp(String(x), String(y))) * (set.down ? -1 : 1) || b.id - a.id; }); };
  const cell = (r, k, v) => k === "status" ? `<span class="badge ${esc(badges[v] || "st-" + v)}">${esc(v)}</span>${r.status_note ? ` <span class="mute small">${esc(r.status_note)}</span>` : ""}${own && r.unseen ? ' <span class="badge bell">new</span>' : ""}` : k === "created" ? esc(new Date(v * 1000).toISOString().slice(0, 16).replace("T", " ")) : esc(v);
  function draw() {
    const rows = found(), vis = shown(), n = $("[data-count]", el); if (n) n.textContent = rows.length === list.length ? "" : `${rows.length} of ${list.length}`;
    tab.innerHTML = `<thead><tr>${vis.map(([k, t]) => `<th aria-sort="${k === set.sort ? (set.down ? "descending" : "ascending") : "none"}"><button type="button" data-sort="${k}">${t}<i>${k === set.sort ? (set.down ? "▼" : "▲") : ""}</i></button></th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr class="reqrow${pick && r.id === sel ? " picked" : ""}" data-r="${r.id}" tabindex="0" ${pick ? `aria-selected="${r.id === sel}"` : `aria-expanded="${open.has(r.id)}"`}>${vis.map(([k, , get], i) => { const v = get(r); return `<td class="${typeof v === "number" && k !== "id" && k !== "created" ? "n" : ""}" title="${esc(k === "reason" || k === "note" || k === "what" ? v : "")}">${i === 0 && !pick ? (open.has(r.id) ? "▾ " : "▸ ") : ""}${cell(r, k, v)}</td>`; }).join("")}</tr>${!pick && open.has(r.id) ? `<tr class="reqopen"><td colspan="${vis.length}"><div class="reqdetail">${detail(r)}${actions(r)}</div></td></tr>` : ""}`).join("") || `<tr><td colspan="${vis.length}" class="mute">None.</td></tr>`}</tbody>`;
    tab.querySelectorAll(".reqopen").forEach(t => wire(t, list.find(r => r.id === +t.previousElementSibling.dataset.r))); colResize(tab, "req:" + key);
  }
  const toggle = t => { const id = +t.dataset.r; if (pick) { sel = id; draw(); pick(list.find(r => r.id === id)); $(`[data-r="${id}"]`, el)?.focus({ preventScroll: true }); return; } open.has(id) ? open.delete(id) : open.add(id); draw(); $(`[data-r="${id}"]`, el).focus({ preventScroll: true }); };
  tab.onclick = e => { const s = e.target.closest("[data-sort]"), t = e.target.closest(".reqrow"); if (s) { const k = s.dataset.sort; set.down = k === set.sort ? !set.down : k === "created" || k === "id"; set.sort = k; keep(); draw(); } else if (t) toggle(t); };
  tab.onkeydown = e => { if ((e.key === "Enter" || e.key === " ") && e.target.matches(".reqrow")) { e.preventDefault(); toggle(e.target); } };
  $(".reqbar", B).oninput = e => { const c = e.target.dataset?.col; if (c) { set.hide = e.target.checked ? set.hide.filter(k => k !== c) : [...set.hide, c]; keep(); } draw(); };
  if (side) $(".ptools", el).oninput = $(".reqbar", B).oninput;
  $("[data-csv]", el).onclick = () => { const q = v => { v = String(v ?? ""); if (/^[=+@\t\r-]/.test(v) && !isFinite(+v)) v = "'" + v; return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }, caps = list.some(r => r.data?.captures);   // every column, also hidden ones
    saveText(`${csv}_${new Date().toISOString().slice(0, 10)}.csv`, "\ufeff" + [[...cols.map(c => c[1] || "No."), ...(caps ? ["Captures"] : [])], ...found().map(r => [...cols.map(c => c[0] === "created" ? new Date(r.created * 1000).toISOString() : c[2](r)), ...(caps ? [(r.data?.captures || []).join("; ")] : [])])].map(r => r.map(q).join(",")).join("\r\n") + "\r\n"); };
  draw();
}
const ASK_COLUMNS = [["id", "No.", r => r.id], ["status", "Wants", r => r.status], ["user", "Name", r => r.name], ["full", "Full name", r => r.full_name || ""], ["aff", "Affiliation", r => r.affiliation || ""], ["mail", "E-mail", r => r.contact_email || ""], ["now", "Has now", r => (r.now || []).map(k => PERMISSION_NAMES[k] || k).join(", ")], ["role", "Asks for", r => (r.permissions || []).map(k => PERMISSION_NAMES[k] || k).join(", ")], ["created", "Date", r => r.created], ["reason", "Reason", r => r.reason]];
// Management, Log: what the processing and the people did
const LOGS = [["processing", "Processing"], ["jobs", "Jobs"], ["actions", "Actions"], ["settings", "Settings"]], span = s => s == null || s === "" ? "" : s < 90 ? `${s} s` : s < 5400 ? `${Math.round(s / 60)} min` : `${(s / 3600).toFixed(1)} h`;
async function logTab(el, options, sub = "processing") {
  if (!LOGS.some(x => x[0] === sub)) sub = "processing";
  el.innerHTML = `<nav class="pair subtabs" aria-label="Logs">${LOGS.map(([k, t]) => `<a class="button ${k === sub ? "on" : ""}" href="#/admin/log/${k}" ${k === sub ? 'aria-current="page"' : ""}>${t}</a>`).join("")}</nav><div id="logsum"></div><div id="logsheet"></div><div id="logtext"></div>`;
  const sheet = $("#logsheet", el), sum = $("#logsum", el), at = location.hash, count = (list, f) => { const n = new Map(); for (const x of list) n.set(f(x), (n.get(f(x)) || 0) + 1); return [...n].sort((a, b) => b[1] - a[1]); };
  if (sub === "settings") {
    const o = options; sum.innerHTML = `<form id="logset"><h2>What is recorded</h2><label class="check"><input type="checkbox" name="log_users" ${o.log_users ? "checked" : ""}> What people do: signing in and out, orders, requests, datasets, changes of profile and settings</label>
      <h2>Automatic deletion</h2><p class="mute small">After so many days; 0 keeps them. What people did is deleted with their account in any case.</p>${[["log_user_days", "What people did"], ["log_admin_days", "What admins and approvers did"], ["log_job_days", "Log files of processing jobs (the files themselves; the captures' own records stay)"]].map(([k, t]) => `<label class="check days"><input type="number" name="${k}" min="0" max="3650" value="${o[k]}" required> days: ${t}</label>`).join("")}<p class="problem" role="status"></p><button class="primary">Save</button></form>`;
    sum.insertAdjacentHTML("beforeend", `<form id="prune"><h2>Delete now</h2><p class="mute small">Once, now: entries older than so many days. It cannot be undone.</p><div class="row" style="justify-content:start"><select name="what" aria-label="Which log"><option value="user">What people did</option><option value="admin">What admins and approvers did</option><option value="jobs">Log files of jobs</option></select><label>older than <input type="number" name="days" min="1" max="3650" value="180" required> days</label><button class="danger">Delete</button></div><p class="problem" role="alert"></p></form>`);
    onForm($("#prune"), async f => { const t = $("#prune [name=what]").selectedOptions[0].textContent; if (!confirm(`Delete "${t}" older than ${f.days} days, now? It cannot be undone.`)) return; const r = await api("admin/prune", { what: f.what, days: +f.days }); okText($("#prune .problem"), `Deleted: ${r.deleted}.`); });
    onForm($("#logset"), async f => { if (+f.log_job_days && !confirm(`Delete log files of jobs older than ${f.log_job_days} days, from now on, every hour?`)) return; await api("admin/options", { log_users: f.log_users ? 1 : 0, log_user_days: +f.log_user_days, log_admin_days: +f.log_admin_days, log_job_days: +f.log_job_days }); okText($("#logset .problem"), "Saved."); }); return;
  }
  sheet.innerHTML = "<p class='mute'>Reading …</p>"; const list = await api(`admin/logs/${{ processing: "steps", jobs: "jobs", actions: "actions" }[sub]}`); if (location.hash !== at || !document.body.contains(sheet)) return; sheet.innerHTML = ""; if (list.length >= (sub === "actions" ? 10000 : 20000)) sum.insertAdjacentHTML("beforeend", `<p class="mute small">The newest ${list.length.toLocaleString("en")} only; older ones are kept but not shown here.</p>`);
  if (sub === "processing") {
    const per = count(list, x => x.status), slow = new Map(); for (const x of list) if (x.seconds != null) { if (!slow.has(x.step)) slow.set(x.step, []); slow.get(x.step).push(x.seconds); }
    const median = v => { const a = [...v].sort((x, y) => x - y); return a[Math.floor(a.length / 2)]; };
    sum.innerHTML = `<p>${new Set(list.map(x => x.capture)).size} captures: ${per.map(([k, n]) => `<span class="badge st-${k === "failed" ? "failed" : k === "done" ? "done" : "new"}">${esc(k)} ${n}</span>`).join(" ")}</p>${slow.size ? `<p class="mute small">Median time: ${[...slow].map(([k, v]) => `${esc(k)} ${span(median(v))}`).join(", ")}</p>` : ""}`;
    dataSheet(sheet, ["UTC", "Capture", "Step", "Status", "Why it failed", "Again helps", "Seconds", "Note", "Profile"], list.map(x => [x.time, x.capture, x.step, x.status, x.why || "", x.again == null ? "" : x.again ? "yes" : "no", x.seconds ?? null, x.note, x.profile]), { name: "processing", group: 3, open: (r, ask) => ask ? state.byName.has(r[1]) : (location.hash = `#/captures/${encodeURIComponent(r[1])}/provenance`) });
  } else if (sub === "jobs") {
    const bad = list.filter(x => /errors|rc=[^0]/.test(x.state)).length, on = list.filter(x => x.state === "running"); const scans = list.filter(x => x.job === "catalog-index" && !x.errors), main = list.filter(x => !scans.includes(x)); sum.innerHTML = `<p>${main.length} jobs${on.length ? `, running: <b>${on.map(x => esc(`${x.job} ${x.dataset}`)).join(", ")}</b>` : ""}${bad ? `, <span class="badge st-failed">${bad} with errors</span>` : ""}</p><p class="mute small">"ended" does not say that the results are right. Click a job to read the end of its log.</p>${scans.length ? `<label class="check"><input type="checkbox" id="scans"> also the ${scans.length} rescans of the catalog without errors</label>` : ""}`;
    const fillJobs = list => dataSheet(sheet, ["Start (UTC)", "Job", "Dataset", "State", "Duration", "End (UTC)", "Errors in log"], list.map(x => [x.start, x.job, x.dataset, x.state, span(x.seconds), x.end, x.errors ?? null, x.file]), { name: "jobs", group: 1, open: (r, ask) => ask ? !!r[7] : api(`admin/log/${r[7]}`).then(x => { const t = $("#logtext", el); t.innerHTML = `<div class="row"><h3>${esc(r[7])}</h3><button type="button" class="x" aria-label="Close">×</button></div><pre class="logpre">${esc(x.text)}</pre>`; $("button", t).onclick = () => { t.innerHTML = ""; }; $("pre", t).scrollTop = 1e9; t.scrollIntoView({ behavior: "smooth" }); }).catch(fail) });
    fillJobs(main); if ($("#scans")) $("#scans").onchange = e => fillJobs(e.target.checked ? list : main);
  } else dataSheet(sheet, ["UTC", "Who", "Action", "Detail", "As"], list.map(x => [new Date(x.time * 1000).toISOString().slice(0, 19).replace("T", " "), x.admin, x.action, x.detail, x.kind === "admin" ? "admin or approver" : "person"]), { name: "actions", group: 4 });
}
// ---------------------------------------------------------------- usage: processing and downloads, each with its own quota
const USAGE_PROCESS = [["quota_process_units", "Processing quota", "units (captures × methods) in the period; 0: none"], ["process_period_days", "Period", "days, counted back from now"], ["process_cooldown_min", "Wait between two runs of a person", "minutes; 0: none"]];
const USAGE_DOWNLOAD = [["quota_download_gb", "Download quota", "GB of data files in the period; 0: none"], ["download_period_days", "Period", "days, counted back from now"]];
const usageWhen = t => new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ");
const usageUse = x => x.kind === "download" || x.bytes ? size(x.bytes) : x.units ? `${+(+x.units).toFixed(3)} units, ${x.captures} captures` : "";
const usageRows = (lines, kinds, who = false) => lines.map(x => [usageWhen(x.time), ...(who ? [x.who] : []), kinds[x.kind] || x.kind, x.ref, usageUse(x), x.detail, x.by]);
const usageHead = (who = false) => ["UTC", ...(who ? ["Who"] : []), "Kind", "Reference", "Use", "Detail", "By"];
const usageMeter = (n, of) => { if (!of) return ""; const f = Math.min(1, n / of); return `<span class="meter" title="${Math.round(100 * f)}%"><i class="${f >= 1 ? "bad" : f > .8 ? "warn" : "ok"}" style="width:${(100 * f).toFixed(1)}%"></i></span>`; };
// Account, Usage: what one used of the processing and of the downloads, against each quota
async function usageTab(el) {
  const at = location.hash, a = await api("usage"); if (location.hash !== at) return;
  const q = a.quota, p = a.process, d = a.download, gbUsed = d.bytes / 1e9, free = a.exempt ? " Admins are not limited; their use is recorded like everyone's." : "";
  const stat = (v, t, extra = "") => `<div class="stat"><b>${v}</b><span>${t}</span>${extra}</div>`;
  el.innerHTML = `<p class="mute">What you used of the processing and of the downloads of data files (pictures are not counted).${free}</p>
    <div class="usetwo"><section class="card"><h2>Processing</h2><p class="mute small">In the last ${a.process_days} days. Counted when a run starts, for whoever asked for it; captures that fail are given back.</p>
    <div class="stats">${stat(`${+(+p.units).toFixed(3)}${q.process_units && !a.exempt ? ` / ${q.process_units}` : ""}`, "processing units (captures × methods)", a.exempt ? "" : usageMeter(p.units, q.process_units))}${stat(p.runs, "runs")}</div>
    <p class="small">${a.exempt || !q.process_units ? "No processing quota." : `At most ${q.process_units} units in ${a.process_days} days.`}${!a.exempt && a.cooldown_min ? ` ${a.cooldown_min} minutes between two runs.` : ""}${a.cooldown_until ? ` <b>Your next processing run can start from ${usageWhen(a.cooldown_until)} UTC.</b>` : ""}</p></section>
    <section class="card"><h2>Downloads</h2><p class="mute small">In the last ${a.download_days} days.</p>
    <div class="stats">${stat(`${gbUsed.toFixed(2)}${q.download_gb && !a.exempt ? ` / ${q.download_gb}` : ""} GB`, "downloaded", a.exempt ? "" : usageMeter(gbUsed, q.download_gb))}${stat(d.files, "files")}${stat(d.captures, "captures")}</div>
    <p class="small">${a.exempt || !q.download_gb ? "No download quota." : `At most ${q.download_gb} GB in ${a.download_days} days.`}</p></section></div>
    <h2>Recent use</h2><p class="mute small">The newest 200 lines.</p><div id="uselines"></div>`;
  dataSheet($("#uselines", el), usageHead(), usageRows(a.lines, a.kinds), { name: `usage_${state.user.name}`, group: 1, tools: true });
}
// Management, Usage: the two quotas, each person's use and own quotas, the whole ledger; each part folds
async function usageAdmin(el, act) {
  const at = location.hash, d = await api("admin/usage"); if (location.hash !== at) return;
  const s = d.settings, month = new Date().toISOString().slice(0, 7), gb = b => +(b / 1e9).toFixed(2), n = v => +(+v).toFixed(3), quota = v => v ? v : "none";
  const fields = list => `<div class="usegrid">${list.map(([k, t, x]) => `<label>${t}<span class="row nowrap"><input type="number" name="${k}" min="${k.endsWith("_days") ? 1 : 0}" max="${d.limits[k][1]}" step="1" value="${s[k]}" required><span class="mute small">${x}</span></span></label>`).join("")}</div>`;
  const set = (k, own) => own[k] ?? s[k], who = d.people.map((p, i) => ({ ...p, id: i + 1, status: p.account ? "account" : "no account", data: {} }));
  el.innerHTML = `<p class="mute">Processing and downloads are counted for each person. Processing counts captures × methods when a run starts, for whoever asked; captures that fail are given back. Downloads count data files only, not pictures. The quotas apply to everyone except admins; visitors without an account have no download quota.</p>
    ${foldBox("usage-quotas", "Quotas", `<form id="useset"><div class="usetwo"><section class="card"><h3>Processing</h3>${fields(USAGE_PROCESS)}<p class="mute small">Over it, a run that its person starts directly becomes a request; who approves may start it anyway.</p></section><section class="card"><h3>Downloads</h3>${fields(USAGE_DOWNLOAD)}<p class="mute small">Over it, data files are refused (scripts stop).</p></section></div><div class="row" style="justify-content:start"><button class="primary">Save</button><p class="problem" role="status"></p></div></form>`,
      `processing ${quota(s.quota_process_units)}${s.quota_process_units ? ` units in ${s.process_period_days} days` : ""}, downloads ${quota(s.quota_download_gb)}${s.quota_download_gb ? ` GB in ${s.download_period_days} days` : ""}`)}
    <div id="usepeople"></div>${foldBox("usage-ledger", "Ledger", `<p class="mute small">Every line, newest first (5000 at most here). Lines are never changed or deleted.</p><div id="ledger"></div>`, `${d.lines.length}${d.lines.length >= 5000 ? "+" : ""} lines`)}`;
  wireFolds(el);
  onForm($("#useset", el), async f => { await api("admin/usage_settings", Object.fromEntries([...USAGE_PROCESS, ...USAGE_DOWNLOAD].map(([k]) => [k, Math.round(+f[k])]))); await whoAmI(); await adminPage("usage"); okText($("#useset .problem"), "Saved."); });
  requestTable($("#usepeople", el), who, { title: "People", key: "usage-people", kinds: false, sort: "name", hide: ["munits", "mgb"], csv: "hypso_usage_people", find: "Find a person", filters: [],
    head: `<p class="mute small">Processing in its period (${s.process_period_days} days), downloads in theirs (${s.download_period_days} days), and both in ${month}. Open a row to give a person quotas of their own.</p>`,
    columns: [["name", "Name", r => r.name], ["units", "Units", r => n(r.process.units)], ["pquota", "Processing quota", r => quota(set("quota_process_units", r.own)) + (r.own.quota_process_units != null ? " (own)" : "")], ["runs", "Runs", r => r.process.runs], ["gb", "GB", r => gb(r.download.bytes)], ["dquota", "Download quota (GB)", r => quota(set("quota_download_gb", r.own)) + (r.own.quota_download_gb != null ? " (own)" : "")], ["files", "Files", r => r.download.files], ["caps", "Captures", r => r.download.captures], ["munits", `Units, ${month}`, r => n(r.month.units)], ["mgb", `GB, ${month}`, r => gb(r.month.bytes)], ["status", "Account", r => r.status]],
    detail: r => `<p><b>${esc(r.name)}</b>${r.account ? "" : " has no account any more; their lines stay."}</p>`,
    actions: r => r.account ? `<form class="row save" data-own style="justify-content:start"><label>Own processing quota <input type="number" min="0" max="${d.limits.quota_process_units[1]}" step="1" name="quota_process_units" value="${r.own.quota_process_units ?? ""}" placeholder="default: ${quota(s.quota_process_units)}"></label><label>Own download quota (GB) <input type="number" min="0" max="${d.limits.quota_download_gb[1]}" step="1" name="quota_download_gb" value="${r.own.quota_download_gb ?? ""}" placeholder="default: ${quota(s.quota_download_gb)}"></label><button>Save</button><span class="mute small">Empty: the default. 0: no limit.</span></form>` : "",
    wire: (t, r) => { const f = $("[data-own]", t); if (f) f.onsubmit = e => { e.preventDefault(); const v = k => f.elements[k].value === "" ? null : Math.round(+f.elements[k].value); act("usage_limits", { name: r.name, quota_process_units: v("quota_process_units"), quota_download_gb: v("quota_download_gb") }, async () => { await whoAmI(); adminPage("usage"); }); }; } });
  dataSheet($("#ledger", el), usageHead(true), usageRows(d.lines, d.kinds, true), { name: "usage", group: 2, tools: true });
}
// with a download quota set, a data file is asked about first, so that a refusal is a message and not a file of the error
document.addEventListener("click", async e => {
  const a = e.target.closest?.('a[href^="files/"]'); if (!a || !state.metered || demo || a.dataset.asked || e.button || e.ctrlKey || e.metaKey) return;
  if (a.getAttribute("href").split("/")[3] === "images") return;
  e.preventDefault(); e.stopPropagation();
  const r = await fetch(a.getAttribute("href") + "?check").catch(() => null), out = r ? await r.json().catch(() => ({})) : {};
  if (r && r.ok) { a.dataset.asked = "1"; a.click(); delete a.dataset.asked; } else alert(`This file cannot be downloaded now: ${out.error || "the portal did not answer"}.`);
}, true);
// what can do harm, or takes the machine's time, is asked about first
const HEAVY = { places_1: "Ask the HYPSO-1 capture server for the places of its captures?\n\nOne small request for each capture not known yet, at most as many a minute as set here. The first run asks for all of them.", places_2: "Ask the HYPSO-2 capture server for the places of its captures?\n\nOne small request for each capture not known yet, at most as many a minute as set here. The first run asks for all of them.", reindex: "Rebuild the whole catalog?\n\nEvery capture is read again. It takes long, loads the disk while captures are processed, and the portal shows the old catalog until it is done.", all: "Rescan everything?\n\nIt reads the whole library and may take many minutes. Processing goes on, but slower.", pages: "Make analysis pages?\n\nIt needs much memory and slows down processing that is running.", renders: "Make the pictures of products that are missing?\n\nAbout 5 seconds per capture, while processing runs.", checksums: "Verify the checksums of the whole library?\n\nEvery product is read again (about 1 TB): hours of reading the shared disk, at the lowest priority. Processing goes on, but slower." };
const PERMISSION_NAMES = { view: "view", download: "download", order: "order downloads", servers: "capture server links",request: "request (approved by a person)", datasets: "make datasets", feature: "feature captures", publish: "publish datasets", approve_processing: "approve processing", approve_target: "approve targets", start_processing: "start processing", process: "queue processing without approval", process_now: "process at once", choose_setup: "choose the setup", reprocess: "reprocess", experimental: "experimental slots", queue: "manage the queue", setups: "processing setups", admin: "admin" };
const PERMISSION_HELP = { view: "look at captures", download: "download files", order: "order captures", servers: "links to the captures' folders on the HYPSO capture servers (Capture processing, capture pages); they open only in the NTNU network", request: "request targets and processing", datasets: "make datasets", feature: "choose the captures featured on the front page", publish: "show own datasets to everyone", approve_processing: "approve processing requests", approve_target: "approve target requests", start_processing: "start approved processing", process: "process captures without approval, within the allocation, through the queue", process_now: "process at once beside the queue, and give processing the Urgent priority", choose_setup: "choose the processing setup; without it the default setup (Administration,Overview) is used", reprocess: "reprocess captures already processed; without it, processed captures are not offered in Capture processing", experimental: "make and remove experimental L2 slots", queue: "pause, stop, resume the processing queue, take jobs out", setups: "add, change and delete processing setups (profiles)", admin: "everything, the management of accounts, requests, logs and settings too" };
const permsOf = u => u.permissions || [];
// the worker does what the website starts (rescans, requests) and its background work; without it nothing starts
const workerNote = s => s && s.worker && !s.worker.alive ? `<p class="problem" role="alert">The portal's worker is not running, so rescans and requests cannot start and watched places are not checked. Start it on the server: <code>python -m portal.worker</code> (see the README).</p>` : "";
async function adminPage(tab = "overview", sub) {
  if (state.user?.role !== "admin") { page.innerHTML = `<div class="home account"><h1>Administration</h1><p>${state.user ? "This page is for admins." : 'Sign in as an admin first. <a href="#/account">Sign in</a>'}</p></div>`; return; }
  const at = location.hash, tabs = [["overview", "Overview"], ["users", "Accounts"], ["datasets", "Datasets"], ["jobs", "Rescan"], ["system", "Status"], ["mail", "E-mail"], ["usage", "Usage"], ["log", "Log"]]; if (tab === "audit") tab = "log"; if (!tabs.some(t => t[0] === tab)) tab = "overview";
  const d = await api("admin"); if (location.hash !== at) return;
  const tabName = tabs.find(x => x[0] === tab)[1];
  page.innerHTML = `<div class="home info wideinfo manage"><h1>Administration: ${tabName}</h1><nav class="tabs" aria-label="Administration">${tabs.map(([k, t]) => `<a href="#/admin/${k}" ${k === tab ? 'aria-current="page"' : ""}>${t}</a>`).join("")}</nav><p class="problem" role="alert"></p><div id="adm"></div></div>`;
  document.title = `${tabName} - Administration - ${SITE}`;
  $(".manage .tabs [aria-current]")?.scrollIntoView({ inline: "center", block: "nearest" });   /* on a phone the strip scrolls: the tab shown in view */
  const el = $("#adm"), bad = $(".problem"), act = async (action, data, after) => { bad.textContent = ""; try { const r = await api("admin/" + action, data); after ? after(r) : adminPage(tab); } catch (e) { bad.textContent = e.message; } };
  const link = token => `${location.href.split("#")[0]}#/join/${token}`;
  const showLink = (who, token, mailed = "") => { const box = $("#link"); box.innerHTML = `<p>${mailed ? `${state.mail ? "Mailed" : "Saved as a mail (no mail server set; see python -m portal.accounts mails)"} to <b>${esc(mailed)}</b>. The link, in case it does not arrive` : `Give this link to <b>${esc(who)}</b>`}. It works once, for 7 days. Anyone who has it can set the password.</p><div class="row nowrap"><pre>${esc(link(token))}</pre><button type="button" data-copy-link>Copy</button></div>`; $("[data-copy-link]").onclick = async e => { try { await navigator.clipboard.writeText(link(token)); e.target.textContent = "Copied"; } catch { e.target.textContent = "Select it"; } }; box.hidden = false; };
  if (tab === "users") {
    const limitOf = (u, k) => `<input type="number" min="0" data-limit="${k}" value="${u[k] ?? ""}" placeholder="${u.role === "admin" ? "none" : d.limits[k] || "none"}" aria-label="${k === "order_max" ? "Captures in one order" : "Minutes between orders"} of ${esc(u.name)}">`;
    const asks = (d.account_requests || []).map(r => ({ ...r, status: r.has ? "more permissions" : "new account", kind: "account", data: {}, note: "" }));
    el.innerHTML = `<div id="asks"></div><div id="accts"></div>${foldBox("acct-invite", "Invite", `<form class="row save" id="inv"><input name="name" placeholder="Name (A-Z a-z 0-9 . _ -)" aria-label="Name to sign in with" required maxlength="32"><details class="cols invperms"><summary>Permissions</summary><div>${permBoxes(Object.keys(PERMISSION_NAMES), ["view", "download"], "perm", "", true)}</div></details><input name="email" type="email" placeholder="E-mail (the link is mailed to it)" aria-label="E-mail address of the account, the link is mailed to it" maxlength="254" required><button class="primary">Invite</button><span class="problem" role="alert"></span></form><div id="link" class="card" hidden></div>`, "a one-time link for a new account")}
      ${foldBox("acct-expiry", "Expiry and passwords", `<form class="row save" id="lifetime"><b>New accounts expire after</b><label class="check"><input type="number" name="account_days" min="0" max="3650" value="${d.options.account_days}" required> days</label><button class="primary">Save</button><span class="mute small">0: never. Admins' accounts do not expire unless set in their row. Each account's date: in its row below.</span><span class="problem" role="alert"></span></form>
        <form class="row save" id="forcereset"><b>Force a password reset:</b><select name="scope" aria-label="Whose passwords"><option value="account">one account</option><option value="role">everyone who is</option><option value="all">all accounts</option></select><select name="name" aria-label="Account">${d.users.filter(u => u.name !== state.user.name).map(u => `<option>${esc(u.name)}</option>`).join("")}</select><select name="role" aria-label="Which accounts" hidden>${[["user", "a user (not an admin)"], ["admin", "an admin"]].map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select><label class="check" style="white-space:nowrap"><input type="checkbox" name="mail" value="1" checked> mail each a link to choose a new one</label><button class="danger">Reset passwords</button><span class="problem" role="alert"></span></form><p class="mute small">Clears the passwords (they no longer work), signs the people out everywhere and ends their links. Not your own account; accounts that sign in with a mailed link have no password. Without a mailed link, people use "Forgot your password?", or you send them a Reset link.</p>`, `new accounts: ${d.options.account_days ? `${d.options.account_days} days` : "never expire"}`)}
      ${foldBox("acct-orders", "Orders and scripts", `<form class="row save" id="limits"><b>Orders, unless set for a person:</b><label class="check">at most <input type="number" name="order_max" min="0" max="5000" value="${d.limits.order_max}" required> captures in one,</label><label class="check"><input type="number" name="order_wait" min="0" max="10080" value="${d.limits.order_wait}" required> minutes between two</label><button class="primary">Save</button><span class="mute small">0: no limit</span><span class="problem" role="alert"></span></form><label class="check"><input type="checkbox" id="scripts" ${d.options.scripts ? "checked" : ""}> Downloads by script (curl) and file lists; off: files are downloaded one by one on the captures' pages</label>`, `at most ${d.limits.order_max || "any number of"} captures an order; scripts ${d.options.scripts ? "on" : "off"}`)}
      ${foldBox("acct-about", "About accounts and permissions", `<p class="mute small">What an account may do is only its permissions, ticked one by one in its row. The permission admin gives everything, this page too; an account with it is an admin, any other a user. Approves: whoever is ticked is told of new requests of that kind (a number beside their name at the top) and approves or denies them; not their own. Start processing: approvers of processing with this can also queue or run what was approved. Orders: how many captures one order may have and how many minutes are between two; empty is the default above (admins: no limit), 0 is no limit. The same order can always be taken out again. Disabling ends the account's sessions. Removing deletes its orders and requests.</p>`)}`;
    wireFolds(el);
    const who = r => r.has ? r.name : r.full_name;
    const fresh = t => { t.querySelectorAll("[data-ask]").forEach(h => h.onsubmit = e => { e.preventDefault(); const yes = e.submitter?.value === "yes", r = asks.find(x => x.id === +h.dataset.ask), v = k => h.elements[k]?.value || ""; if (!yes && !confirm(`Deny and delete the request of ${who(r)}?`)) return; act("account_answer", { id: r.id, approve: yes, permissions: ticked(h), name: v("name"), note: v("note") }, async x => { await whoAmI(); await adminPage("users"); if (x.token) showLink(`${r.full_name} (${r.contact_email})`, x.token, x.mailed); }); }); };
    requestTable($("#asks"), asks, { title: "Account requests", key: "accounts", fresh: asks.length, kinds: false, opened: asks.slice(0, 1).map(r => r.id), columns: ASK_COLUMNS,
      head: `<label class="check"><input type="checkbox" id="asking" ${d.asking ? "checked" : ""}> Accounts and more permissions can be requested in the portal</label>`,
      detail: r => `${r.has ? `<p><b>${esc(r.name)}</b> may now: ${esc((r.now || []).map(k => PERMISSION_NAMES[k] || k).join(", ") || "nothing")}; asks for <b>${esc(r.permissions.map(k => PERMISSION_NAMES[k] || k).join(", "))}</b></p>` : `<p><b>${esc(r.full_name)}</b>${r.affiliation ? ", " + esc(r.affiliation) : ""}, <a href="mailto:${esc(r.contact_email)}">${esc(r.contact_email)}</a>, wants an account as <b>${esc(r.role)}</b></p>`}<p class="pre">${esc(r.reason)}</p>`,
      actions: r => `<form class="stackform" data-ask="${r.id}">${r.has ? "" : `<label>Name to sign in with<input name="name" value="${esc(r.name)}" maxlength="32"></label>`}<span class="fieldname">Give</span>${permBoxes(Object.keys(PERMISSION_NAMES).filter(k => k !== "admin" && !(r.now || []).includes(k)), r.permissions)}${r.has ? `<label>Note to ${esc(r.name)}<textarea name="note" rows="2" maxlength="500"></textarea></label>` : ""}<div class="row" style="justify-content:start"><button class="primary" name="go" value="yes">Approve</button><button name="go" value="no">Deny</button></div></form>`, wire: fresh });
    $("#scripts").onchange = e => { if (!e.target.checked && !confirm("Switch off downloads by script?\n\nScripts that people have already stop working at once.")) { e.target.checked = true; return; } act("options", { scripts: e.target.checked ? 1 : 0 }, async () => { await whoAmI(); adminPage("users"); }); };
    $("#asking").onchange = e => act("options", { account_requests: e.target.checked }, async () => { await whoAmI(); adminPage("users"); });
    onForm($("#lifetime"), async f => { await api("admin/options", { account_days: +f.account_days }); await adminPage("users"); okText($("#lifetime .problem"), "Saved."); });
    { const fr = $("#forcereset"), show = () => { const v = fr.scope.value; fr.name.hidden = v !== "account"; fr.role.hidden = v !== "role"; }; fr.scope.onchange = show; show();
      onForm(fr, async f => { const who = f.scope === "account" ? `the account ${f.name}` : f.scope === "role" ? `every ${f.role} (except you)` : "ALL accounts (except yours)";
        if (!confirm(`Reset the passwords of ${who}?\n\nTheir passwords stop working at once and they are signed out everywhere.${f.mail ? " Each with a confirmed address gets a link to choose a new one." : ""}`)) return;
        const r = await api("admin/force_reset", { scope: f.scope, name: f.name, role: f.role, mail: !!f.mail }); await adminPage("users");
        alert(`${r.reset.length} password${r.reset.length === 1 ? "" : "s"} reset${r.reset.length ? `: ${r.reset.join(", ")}` : ""}.${f.mail ? `\nMailed a link: ${r.mailed.join(", ") || "none"}.${r.unmailed.length ? `\nNo confirmed address (send them a Reset link): ${r.unmailed.join(", ")}.` : ""}` : ""}`); }); }
    onForm($("#limits"), async f => { await api("admin/limits", { order_max: +f.order_max, order_wait: +f.order_wait }); await whoAmI(); await adminPage("users"); okText($("#limits .problem"), "Saved."); });
    $("#inv [value=admin]").onchange = e => { const m = $("#inv [name=email]"); m.required = !e.target.checked; m.placeholder = m.required ? "E-mail (the link is mailed to it)" : "E-mail (recommended for an admin too)"; };
    onForm($("#inv"), async f => { const permissions = ticked($("#inv")); if (permissions.includes("admin") && !confirm(`Invite ${f.name} as an admin?\n\nThe admin permission gives everything: accounts, all requests, logs, settings.`)) return; delete f.perm; const r = await api("admin/invite", { ...f, permissions }); await adminPage("users"); showLink(f.name, r.token, r.mailed); });
    const date = t => t ? new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ") : "", users = d.users.map((u, i) => ({ ...u, id: i + 1, status_note: u.enabled && u.expires && u.expires * 1000 <= Date.now() ? date(u.expires).slice(0, 10) : "", status: !u.enabled ? "disabled" : u.expires && u.expires * 1000 <= Date.now() ? "expired" : u.joined ? "active" : u.last_login ? "password reset" : "invited", kind: "account", data: {}, note: "", user: u.name })), limit = (u, k) => u[k] ?? (u.role === "admin" ? 0 : d.limits[k]);
    requestTable($("#accts"), users, { title: "Accounts", key: "users", kinds: false, sort: "who", csv: "hypso_accounts", find: "Find a person", hide: ["login", "made", "lastorder", "orders", "sessions"], filters: [["role", "Kind", r => r.role]], columns: [["who", "Name", r => r.name + (r.name === state.user.name ? " (you)" : "")], ["full", "Full name", r => r.full_name], ["aff", "Affiliation", r => r.affiliation], ["email", "E-mail", r => r.email ? r.email + (r.email_verified ? "" : " (not confirmed)") : r.role === "admin" ? "none (recommended)" : "none (needed)"], ["role", "Kind", r => r.role], ["status", "State", r => r.status], ["rights", "Permissions", r => r.role === "admin" ? "everything (admin)" : permsOf(r).map(k => PERMISSION_NAMES[k] || k).join(", ") || "none"], ["limit", "Captures per order", r => limit(r, "order_max") || "no limit"], ["seen", "Last activity (UTC)", r => date(r.last_seen || r.last_login)], ["expires", "Expires (UTC)", r => r.expires ? date(r.expires).slice(0, 10) : "never"], ["login", "Last sign-in (UTC)", r => date(r.last_login)], ["made", "Created (UTC)", r => date(r.created)], ["lastorder", "Last order (UTC)", r => date(r.last_order)], ["orders", "Saved orders", r => r.orders || 0], ["reqs", "Requests", r => r.requests || 0], ["sets", "Datasets", r => r.sets || 0], ["sessions", "Sessions", r => r.sessions || 0]],
      detail: u => `<div class="acct" data-u="${esc(u.name)}"><p><b>${esc(u.full_name || u.name)}</b>${u.affiliation ? ", " + esc(u.affiliation) : ""}${u.contact_email ? `, <a href="mailto:${esc(u.contact_email)}">${esc(u.contact_email)}</a>` : ""}</p>${userInfoForm(u)}<div class="acctgrid"><div class="permgrid permedit"><span class="mute small">Permissions${u.name === state.user.name ? " (yours: another admin changes them)" : ""}</span>${permBoxes(Object.keys(d.permissions || PERMISSION_NAMES), permsOf(u), "uperm", u.name === state.user.name ? "disabled" : "", u.name !== state.user.name)}${u.name === state.user.name ? "" : `<div class="row formbtns"><button type="button" class="primary small" data-permsave disabled>Save permissions</button><button type="button" class="small" data-permundo disabled>Undo</button><span class="mute small" data-permnote></span></div>`}</div><div class="limits"><span class="mute small">Orders: captures, minutes between</span><br>${limitOf(u, "order_max")}${limitOf(u, "order_wait")}</div><div class="limits expiry"><span class="mute small">Expires (UTC)${u.expires && u.expires * 1000 <= Date.now() ? `: <b>expired ${date(u.expires).slice(0, 10)}</b>` : ""}</span><br><input type="date" data-expires value="${u.expires ? date(u.expires).slice(0, 10) : ""}" aria-label="Expiry date of ${esc(u.name)}"> <button type="button" class="small" data-expyear title="A year from today">+1 year</button> <button type="button" class="small" data-expnever>Never</button></div></div>${u.name === state.user.name ? "" : `<div class="row startrow"><button data-reset>Reset link</button><button data-en="${u.enabled ? 0 : 1}">${u.enabled ? "Disable" : "Enable"}</button><button data-rm class="danger">Remove</button></div>`}</div>`,
      wire: (tr, u) => { const n = u.name, q = s => $(s, tr); wireUserInfo(q("form.userinfo"), n, () => adminPage(tab)); const expire = t => act("expiry", { name: n, expires: t }, () => adminPage(tab)); if (q("[data-expires]")) { q("[data-expires]").onchange = e => { const v = e.target.value; if (!v) return expire(null); const t = Date.parse(v + "T23:59:59Z") / 1000; if (t * 1000 <= Date.now() && !confirm(`${n} cannot sign in after this day, and is signed out now. Go on?`)) return; expire(t); }; q("[data-expyear]").onclick = () => expire(Math.round(Date.now() / 1000) + 365 * 86400); q("[data-expnever]").onclick = () => expire(null); } tr.querySelectorAll("[data-limit]").forEach(i => i.onchange = () => { const v = k => { const x = q(`[data-limit=${k}]`).value; return x === "" ? null : +x; }; act("user_limits", { name: n, order_max: v("order_max"), order_wait: v("order_wait") }, async () => { await whoAmI(); adminPage(tab); }); }); wirePermEdit(tr, u, list => act("permissions", { name: n, permissions: list }, async () => { await whoAmI(); adminPage(tab); })); if (q("[data-reset]")) q("[data-reset]").onclick = () => confirm(`Make a new link for ${n}?\n\nIt signs them out everywhere, and whoever has the link can set the password.`) && act("reset", { name: n }, r => showLink(n, r.token, r.mailed)); if (q("[data-en]")) q("[data-en]").onclick = e => { if (+e.target.dataset.en || confirm(`Disable ${n}?\n\nThey are signed out at once and cannot sign in. Nothing is deleted.`)) act("enabled", { name: n, enabled: +e.target.dataset.en }); }; if (q("[data-rm]")) q("[data-rm]").onclick = () => { if (prompt(`Remove ${n} for good?\n\nTheir profile, orders, requests, messages and datasets are deleted. This cannot be undone.\n\nType the name to confirm:`) === n) act("remove", { name: n }); }; } });
  } else if (tab === "overview") {
    await adminOverview(el, d, at);
  } else if (tab === "datasets") {                        // datasets of the catalog: shown to everyone, or to admins only; and those made in the portal
    const shown = d.datasets_shown || {}, day = t => t ? String(t).slice(0, 10) : "", date = t => t ? new Date(t * 1000).toISOString().slice(0, 10) : "";
    await loadSets(); if (location.hash !== at) return;
    el.innerHTML = `<div id="catsets"></div><div id="mysets"></div>`;
    const cat = state.datasets.map((x, i) => ({ ...x, id: i + 1, captures: +x.captures || 0, matchups: +x.matchups || 0, status: shown[x.name] === false ? "admins only" : "everyone", data: {} }));
    requestTable($("#catsets"), cat, { title: "Datasets of the catalog", key: "admin-datasets", kinds: false, sort: "title", csv: "hypso_datasets", find: "Find a dataset",
      head: `<p class="mute">A dataset that appears in the catalog is shown to admins only until it is shown to everyone here. Hidden, only the dataset itself is not listed for others (like a private playlist); its captures, pictures, reports and files are there for everyone as usual. Open a row to change it.</p>`,
      filters: [["catalog", "Catalog", r => r.visibility || ""], ["profile", "Profile", r => r.profile || ""]],
      columns: [["title", "Dataset", r => r.title || r.name], ["name", "Name", r => r.name], ["status", "Shown to", r => r.status], ["captures", "Captures", r => r.captures], ["matchups", "Matchups", r => r.matchups], ["first", "First", r => day(r.first)], ["last", "Last", r => day(r.last)], ["profile", "Profile", r => r.profile || ""], ["catalog", "Catalog", r => r.visibility || ""]],
      detail: r => `<p><b>${esc(r.title || r.name)}</b> <a href="#/datasets/${encodeURIComponent(r.name)}">open</a></p>${r.description ? `<p>${esc(r.description)}</p>` : ""}`,
      actions: r => `<label class="row nowrap" style="justify-content:start">Shown to <select data-shown="${esc(r.name)}" aria-label="Who sees ${esc(r.name)}"><option value="1" ${r.status === "everyone" ? "selected" : ""}>Everyone</option><option value="0" ${r.status !== "everyone" ? "selected" : ""}>Admins only</option></select></label>`,
      wire: t => { const sel = $("[data-shown]", t); sel.onchange = () => { const on = sel.value === "1"; if (on && !confirm(`Show the dataset ${sel.dataset.shown} to everyone who may see the portal?`)) { sel.value = "0"; return; } act("dataset_shown", { dataset: sel.dataset.shown, shown: on }, () => adminPage("datasets")); }; } });
    const mine = state.sets.map((x, i) => ({ ...x, id: i + 1, status: x.everyone ? "everyone" : x.shared ? "shared with you" : x.mine ? "private" : "", data: { captures: x.captures } }));
    requestTable($("#mysets"), mine, { title: "Datasets made in the portal", key: "admin-mysets", kinds: false, sort: "name", csv: "hypso_portal_datasets", find: "Find a dataset",
      head: `<p class="mute">Those you can see: for everyone, shared with you, or yours. Others' private datasets are not listed. Their owners share them; publishing for everyone needs the permission "publish datasets".</p>`,
      columns: [["name", "Dataset", r => r.name], ["owner", "Owner", r => r.owner], ["status", "Shown to", r => r.status], ["n", "Captures", r => r.captures.length], ["made", "Made", r => date(r.created)], ["changed", "Changed", r => date(r.changed)]],
      detail: r => `<p><b>${esc(r.name)}</b> <a href="#/sets/${r.id ? state.sets[r.id - 1].id : ""}">open</a></p>${r.description ? `<p>${esc(r.description)}</p>` : ""}`, actions: () => "" });
  } else if (tab === "jobs") {
    const opt = d.options || {}, fetchSettings = n => `<div class="row small fetchset"><label>at most <input type="number" data-opt="fetch_rate_${n}" min="1" max="600" value="${opt["fetch_rate_" + n] ?? 30}"> requests a minute</label><label>by itself every <input type="number" data-opt="fetch_every_${n}" min="0" max="720" value="${opt["fetch_every_" + n] ?? 0}"> hours (0: only by hand)</label></div>`;
    const draw = js => { el.innerHTML = `${workerNote(d.system)}<p class="mute">Rescans only read what is already there: none of them processes captures. They run in the background, so you can leave this page. The places from the servers depend on the capture servers and can be slow.</p>${js.map(j => `<div class="line jobline"><button data-job="${j.name}" ${j.state === "running" ? "disabled" : ""} >${j.state === "running" ? "Running" : "Start"}</button><div><b>${esc(j.title)}</b>${j.name in HEAVY ? ` <span class="badge danger">careful</span>` : ""}${j.about ? `<div class="small jobabout">${esc(j.about)}</div>` : ""}${j.name.startsWith("places_") ? fetchSettings(j.name.slice(-1)) : ""}${j.name === "library" ? `<div class="row small fetchset"><label>by itself every <input type="number" data-opt="library_every" min="0" max="720" value="${opt.library_every ?? 24}"> hours (0: only by hand)</label></div>` : ""}<div class="mute small">${j.last ? `last ${esc(ago(j.last))}, ${esc(new Date(j.last * 1000).toISOString().slice(0, 16).replace("T", " "))} UTC` : "no date known"}</div>${j.state ? `<div class="mute small">${j.state === "running" ? `since ${esc(ago(j.started))}${j.now && j.now !== j.name ? ", " + esc(j.now) : ""}` : `${esc(j.state)} ${esc(ago(j.ended))}${j.now ? ": " + esc(j.now) : ""}`}</div>${j.text && j.state !== "running" ? `<details><summary class="small">log</summary><pre>${esc(j.text)}</pre></details>` : ""}` : ""}</div></div>`).join("")}`; el.querySelectorAll("[data-job]").forEach(b => b.onclick = () => { if (!HEAVY[b.dataset.job] || confirm(HEAVY[b.dataset.job])) act("run", { job: b.dataset.job }, () => setTimeout(poll, 300)); });
      el.querySelectorAll("[data-opt]").forEach(i => i.onchange = () => { const v = Math.round(+i.value); if (i.dataset.opt.startsWith("fetch_every") && v > 0 && !confirm(`Ask the capture server by itself every ${v} hours?`)) { i.value = opt[i.dataset.opt] ?? 0; return; } act("options", { [i.dataset.opt]: v }, () => { opt[i.dataset.opt] = v; }); }); };
    const poll = async () => { if (location.hash !== at && location.hash !== "#/admin/jobs") return; const x = await api("admin").catch(() => null); if (!x || !document.body.contains(el)) return; draw(x.jobs); if (x.jobs.some(j => j.state === "running")) setTimeout(poll, 3000); };
    draw(d.jobs); if (d.jobs.some(j => j.state === "running")) setTimeout(poll, 3000);
  } else if (tab === "system") {
    const s = d.system;
    const fold =(key, title, body, note = "") => `<details class="fold admfold" data-fold="${key}" ${read("fold." + key, true) ? "open" : ""}><summary><h2>${title}</h2>${note ? `<span class="mute">${note}</span>` : ""}</summary>${body}</details>`;
    const w = s.worker || {};
    el.innerHTML = workerNote(s) + fold("adm-banner", "Banner", `<form class="stackform" id="bannerform"><label>Shown to everyone at the top of every page, as plain text; empty: no banner<textarea name="text" rows="2" maxlength="500">${esc(d.banner || "")}</textarea></label><p class="problem" role="alert"></p><div class="row formbtns"><button class="primary">Save banner</button></div></form>`, d.banner ? "on" : "off") + fold("adm-sys", "System", table([["Worker", w.alive ? `running, pid ${w.pid} on ${w.host}${(w.running || []).length ? `; now: ${w.running.join(", ")}` : ""}` : "not running"], ["Captures in the catalog", `${s.captures}, ${s.processed} processed`], ["Catalog built", when(s.catalog)], ["Analysis pages", String(s.pages)], ["Memory free (GB)", String(s.memory_gb)], ["Disk free (TB)", String(s.disk_tb)], ["Being processed now", (s.locked || []).join(", ") || "none"]]))
      + libraryFold(s.library, fold, s.checksums)
      + `<p class="queuelink"><b>Processing queue:</b> ${s.queue_running ? `running${s.queue_current ? " " + esc(s.queue_current) : ""}` : "not running"}${s.queue_paused ? ", paused" : ""}; ${(s.jobs || []).length} job${(s.jobs || []).length === 1 ? "" : "s"} in it. <a href="#/queue">The Processing queue page</a> has everything about it: pause, stop, resume, moving and taking out jobs, done jobs and the datasets' runs.</p>` + (s.note ? `<p class="mute">${esc(s.note)}</p>` : "");
    wireFolds(el); onForm($("#bannerform", el), async f => { await api("admin/banner", f); await whoAmI(); adminPage("system"); });
  } else if (tab === "mail") {
    mailBox(el, d.mail, act);
  } else if (tab === "usage") await usageAdmin(el, act);
  else await logTab(el, d.options, sub);
}
/* Management, System: the room the library takes and its products against their records (portal.build.library_usage, once a day) */
const LIB_KINDS = { L1A: "L1A products", L1B: "L1B products", L1C: "L1C products", L1D: "L1D products", L2A: "L2A products", L2B: "L2B products", pictures: "Pictures (images/)", inputs: "Inputs (input/: downloaded L1A, metadata, processing-temp)", work: "Intermediate files (work/)", records: "Records and logs", other: "Other" };
function libraryFold(L, fold, C) {
  if (!L) return fold("adm-lib", "Library", `<p class="mute">Not measured yet: the worker does it once a day, or Rescan, Measure the library.</p>`);
  const tb = b => b >= 1e12 ? `${(b / 1e12).toFixed(2)} TB` : `${(b / 1e9).toFixed(1)} GB`, pc = b => L.bytes ? `${(100 * b / L.bytes).toFixed(0)}%` : "";
  const sheet = (head, rows) => `<div class="scroll"><table class="libtable"><thead><tr>${head.map((h, i) => `<th${i ? ' class="n"' : ""}>${h}</th>`).join("")}</tr></thead><tbody>${rows.map(r => `<tr>${r.map((v, i) => `<td${i ? ' class="n"' : ""}>${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const r = L.records || {}, bad = (r.missing || 0) + (r.size || 0) + (r.changed || 0), h = L.history || [], back = h.length > 1 ? h.find(x => x.day >= new Date(Date.now() - 30 * 864e5).toISOString().slice(0, 10)) || h[0] : null;
  const grew = back && back.day !== h.at(-1).day ? `; ${L.bytes >= back.bytes ? "+" : "−"}${tb(Math.abs(L.bytes - back.bytes))} since ${esc(back.day)}` : "";
  const examples = ["missing", "size", "changed", "unrecorded"].filter(k => (r.examples?.[k] || []).length).map(k => `<details class="fold"><summary>${{ missing: "Missing", size: "Another size than recorded", changed: "Changed since recorded", unrecorded: "Products not in their record" }[k]}: ${r[k]}</summary><ul class="small">${r.examples[k].map(x => `<li><code>${esc(x)}</code></li>`).join("")}</ul></details>`).join("");
  const body = table([["Library", `${tb(L.bytes)} in ${L.files.toLocaleString()} files, ${L.captures} capture folders${grew}`], ["Disk it is on", L.disk ? `${tb(L.disk.free)} free of ${tb(L.disk.total)} (${(100 * L.disk.used / L.disk.total).toFixed(0)}% used; shared with what else is on it)` : "unknown"],
      ["Products against their records", r.checked ? (bad || r.unrecorded ? `PROBLEMS: ${r.missing} missing, ${r.size} another size, ${r.changed} changed${r.unrecorded ? `, ${r.unrecorded} not in their record` : ""} (of ${r.checked.toLocaleString()} checked)` : `all ${r.checked.toLocaleString()} as recorded (present, same size and time)`) + (r.without_record ? `; ${r.without_record} folders without a record (not processed, or being processed)` : "") : "none checked"],
      ["Measured", `${when(L.made)} (${L.seconds} s); sizes and times only: the files' contents (sha256) are not read`],
      ["Checksums (sha256)", !C ? "never verified: Rescan, Verify checksums (by hand, hours)" : `${C.done ? "" : `RUNNING: ${C.checked.toLocaleString()} of ${C.planned.toLocaleString()} read; `}${C.done ? `${C.checked.toLocaleString()} products read (${tb(C.bytes)}) in ${Math.round(C.seconds / 60)} min, started ${when(C.started)}: ` : ""}${C.differs.length + C.missing.length + C.unreadable.length ? `PROBLEMS: ${C.differs.length} differ from their record, ${C.missing.length} missing, ${C.unreadable.length} unreadable` : C.done ? "all as recorded" : "no problem so far"}`]])
    + ["differs", "missing", "unreadable"].filter(k => (C?.[k] || []).length).map(k => `<details class="fold"><summary>${{ differs: "Contents differ from the record (sha256)", missing: "Missing when read", unreadable: "Could not be read" }[k]}: ${C[k].length}</summary><ul class="small">${C[k].map(x => `<li><code>${esc(x)}</code></li>`).join("")}</ul></details>`).join("")
    + examples
    + `<h3>By kind</h3>` + sheet(["Kind", "Size", "Share", "Files"], Object.entries(L.kinds).sort((a, b) => b[1].bytes - a[1].bytes).map(([k, v]) => [esc(LIB_KINDS[k] || k), tb(v.bytes), pc(v.bytes), v.files.toLocaleString()]))
    + `<div class="libtwo"><div><h3>By year of capture</h3>${sheet(["Year", "Size", "Captures"], Object.entries(L.years).reverse().map(([y, v]) => [esc(y), tb(v.bytes), v.captures]))}</div><div><h3>By satellite</h3>${sheet(["Satellite", "Size", "Captures"], Object.entries(L.satellites).map(([s, v]) => [esc(s === "unknown" ? "unknown (no record)" : s), tb(v.bytes), v.captures]))}</div></div>`
    + `<h3>Largest captures</h3>` + sheet(["Capture", "Size"], (L.largest || []).map(x => [`<a href="#/captures/${encodeURIComponent(x.capture)}">${esc(x.capture)}</a>`, tb(x.bytes)]));
  return fold("adm-lib", "Library", body, `${tb(L.bytes)}${bad || (C && C.differs.length + C.missing.length + C.unreadable.length) ? ", problems" : ""}`);
}
// Management, Status: the mail (settings from HYPSO_MAIL_CONFIG on the server), a test message, the newest mails and what became of them
function mailBox(el, m, act) {
  if (!m) return; const st = { sent: "st-done", saved: "st-waiting", waiting: "st-waiting", failed: "st-failed", dropped: "st-failed" }, recent = m.recent || [];
  const fold = (key, title, body, note = "") => `<details class="fold admfold" data-fold="${key}" ${read("fold." + key, true) ? "open" : ""}><summary><h2>${title}</h2>${note ? `<span class="mute">${note}</span>` : ""}</summary>${body}</details>`;
  const counts = Object.entries(recent.reduce((n, x) => (n[x.state] = (n[x.state] || 0) + 1, n), {})).map(([k, v]) => `${v} ${k}`).join(", ");
  el.innerHTML = fold("adm-mailset", "Sending", table([["State", m.on ? "sent" : m.problem ? `not sent: ${m.problem}` : "not sent: no mail server set (HYPSO_MAIL_CONFIG), each mail is saved as a file on the server"], ["Mail server", m.host || ""], ["From", m.sender || ""], ["Answers to", m.reply_to || ""], ["Links point to", m.site || ""]])
      + `<form class="row nowrap" id="mailtest"><input name="email" type="email" value="${esc(m.mine || "")}" placeholder="E-mail address" aria-label="Send the test to" maxlength="254"><button class="primary">Send a test e-mail</button><span class="problem" role="alert"></span></form><p class="mute small" id="mailtestsaid" role="status"></p>`, m.on ? "on" : "off")
    + `<div class="admsheet" id="admmails"></div>`;
  requestTable($("#admmails", el), recent.map((x, i) => ({ ...x, id: i + 1, status: x.state })), { title: "Mails", key: "admin-mails", kinds: false, sort: "created", csv: "hypso_mails", find: "Find a mail", badges: MAIL_BADGES, hide: ["error"],
    head: `<p class="mute small">The newest ${recent.length}${counts ? `: ${counts}` : ""}.</p>`, filters: [["kind", "What", r => r.kind]],
    columns: [["created", "When (UTC)", r => r.time], ["to", "To", r => r.address], ["kind", "What", r => r.kind], ["subject", "Subject", r => r.subject], ["status", "State", r => r.status], ["tries", "Tries", r => r.tries || 0], ["error", "Error", r => r.error || ""]],
    detail: r => table([["To", r.address], ["What", r.kind], ["Subject", r.subject], ["State", r.state], ["Tries", String(r.tries || 0)], ["Error", r.error || "none"]]) });
  wireFolds(el);
  onForm($("#mailtest", el), async f => { const r = await api("admin/mail_test", f); $("#mailtestsaid", el).textContent = `Queued for ${r.mailed}: ${m.on ? "sent within a few seconds" : "saved as a file (no mail server)"}.`; setTimeout(() => { if (document.body.contains($("#mailtest"))) adminPage("mail"); }, 8000); });
}
const RUN_BADGES = { running: "st-running", finished: "st-done", "finished with errors": "st-failed", stopped: "st-waiting" };
const MAIL_BADGES = { sent: "st-done", saved: "st-waiting", waiting: "st-waiting", failed: "st-failed", dropped: "st-failed" };
/* captures of a job or a request, which may be hundreds: counts in the heading, one line each (the name, linked once it is in
   the catalog, and its state) in a box that scrolls, a find box from 10 on. list: [[name, state key]]; states: key -> [text, badge] */
/* why a capture's processing failed (portal.common.failures through the request's failures): each failed step in plain words, whether trying again can help, the raw error for who answers requests */
const AGAIN_TEXT = { true: "Trying again can help.", false: "Trying again will not help." };
const capWhy = steps => steps?.length ? `<div class="capwhy">${steps.map(x => `<p><b>${esc(x.name)}:</b> ${esc(x.reason)}${x.again != null ? ` <span class="mute">${AGAIN_TEXT[x.again]}</span>` : ""}${x.raw ? `<code title="The error as the step left it">${esc(x.raw)}</code>` : ""}</p>`).join("")}</div>` : "";
function capFold(list, states, open = list.length <= 5, why = null) {
  if (!list.length) return "";
  const counts = Object.keys(states).map(k => [k, list.filter(c => c[1] === k).length]).filter(c => c[1]).map(([k, v]) => `${v} ${states[k][0]}`).join(", ");
  return `<details class="sub capfold" ${open ? "open" : ""}><summary>Captures <span class="mute">(${list.length}${list.length > 1 ? `: ${counts}` : ""})</span></summary>${list.length >= 10 ? `<input type="search" class="capfind" data-capfind placeholder="Find a capture" aria-label="Find a capture">` : ""}<ul class="caplines">${list.map(([n, k]) => { const there = state.byName.has(n); return `<li data-cap="${esc(n.toLowerCase())}">${there ? `<a href="#/captures/${encodeURIComponent(n)}" title="${esc(n)}">${esc(n)}</a>` : `<span title="${esc(n)}: not in the portal's catalog yet">${esc(n)}</span>`}<span class="badge ${states[k][1]}">${states[k][0]}</span>${capWhy(why?.[n])}</li>`; }).join("")}</ul></details>`;
}
const CAP_STATES = { processed: ["processed", "st-done"], waiting: ["not yet", "st-waiting"], missing: ["not listed", "st-new"] };   /* not listed: not in the portal's catalog (yet) */
const jobCaptures = j => capFold((j.captures_list || []).map(c => { const n = String(c).split(" ")[0], x = state.byName.get(n); return [n, x ? (x.processed ? "processed" : "waiting") : "missing"]; }), CAP_STATES);
document.addEventListener("input", e => { const f = e.target.closest?.("[data-capfind]"); if (!f) return; const q = f.value.trim().toLowerCase(); f.nextElementSibling.querySelectorAll("li").forEach(li => li.hidden = !!q && !li.dataset.cap.includes(q)); });
const jobFiles = (j, where) => `<a class="button small" href="api/queue/file/${where}/${encodeURIComponent(j.file)}" download title="The job file, the workflow.yaml it runs and, for a request, its setup and captures, as one text file">Download job files</a>`;
/* the columns of the three job lists of the queue page (waiting, done, taken out), the same in each; extra: more after Added */
const JOB_HIDDEN = ["limit", "listed", "pace"];
const jobColumns = (...extra) => [["id", "#", r => r.id], ["dataset", "Dataset", r => r.dataset], ["status", "State", r => r.status], ["who", "Asked / added by", r => r.request ? r.asked_by + (r.queued_by && r.queued_by !== r.asked_by ? ` (queued by ${r.queued_by})` : "") : r.queued_by || ""], ["ncap", "Captures", r => (r.captures_list || []).length || (r.captures ?? "")], ["priority", "Priority", r => r.priority], ["added", "Added", r => r.added], ...extra, ["limit", "Captures this job", r => r.limit || "all"], ["listed", "Captures listed", r => r.captures ?? ""], ["pace", "Pace", r => r.pace || ""], ["file", "Job file", r => r.file]];
const jobRequest = j => +(j.request || /^request-(\d+)$/.exec(j.dataset || "")?.[1] || 0) || null;   /* the request a job came from (its dataset is request-N) */
const jobMore = (j, where = "waiting", ended = null, slim = false) => { const r = j.last_run;   /* slim: its request's details are shown above (its captures and log there) */
  return `<div class="jobmore">${table([...(j.request ? [["Request", `${j.request} (${j.request_status})`], ["Asked by", j.asked_by], ["Queued by", `${j.queued_by || "not recorded"}${j.queued ? `, ${j.queued}` : ""}`], ["Setup", j.setup]] : [["Added by", j.queued_by || ""]]), ["Dataset", j.dataset], ["Captures listed", j.captures_list?.length ? String(j.captures_list.length) : j.captures == null ? "unknown" : String(j.captures)], ["Captures this job", j.limit ? `the first ${j.limit} not done` : "all not done yet"], ["Pace", j.pace || "as fast as possible"], ["Priority", j.priority], ["Added", j.added], ...(ended ? [ended] : []), ["Job file", j.file],
    ...(r || where === "waiting" ? [["Last run", r ? `${j.status === "running" ? "running" : r.state}, started ${r.started}${r.ended ? `, ended ${r.ended}` : ""} on ${r.host}; steps: ${r.steps.map(x => x.step + (x.rc == null ? " (at it)" : x.rc ? ` (rc=${x.rc})` : "")).join(", ") || "none"}` : "none"]] : [])])}
    ${slim ? "" : jobCaptures(j)}${j.request && !slim ? runLogFold(j.request, j.request_status) : ""}${j.workflow ? `<details class="sub"><summary>workflow.yaml <span class="mute">(hypso-prod datasets/${esc(j.dataset)})</span></summary><pre class="logtail">${esc(j.workflow)}</pre></details>` : ""}<p class="row formbtns">${jobFiles(j, where)}</p></div>`; };
/* hypso-prod's queue (queue.sh) on the Processing queue page, laid out like Capture processing: a bar (the title, which list,
   Columns, CSV); on the left the queue's state and buttons, Find, and tidying up old jobs and runs; one sheet in the middle;
   on the right the chosen job or run and what can be done with it. Who may submit processing sees the waiting jobs, only
   their own in full; who holds the permission queue sees and does everything. The worker does the buttons, so the page is
   read again a moment later. */
const QUEUE_TABS = [["waiting", "In the queue"], ["done", "Done"], ["taken out", "Taken out"], ["", "All jobs"], ["runs", "Dataset runs"]];
const JOB_BADGES = { waiting: "st-waiting", running: "st-running", stopping: "st-running", done: "st-done", "taken out": "st-rejected" };
const STOP_ASK = "Stop the queue now?\n\nThe running job is ended; the capture it is at is done again when the queue is resumed. The queue stays paused until then.";
const RUN_COLUMNS = [["dataset", "Dataset", r => r.dataset + (r.gone ? " (cleared)" : "")], ["status", "State", r => r.status], ["started", "Started", r => r.started], ["ended", "Ended", r => r.ended || (r.state === "running" ? "" : localStamp(r.changed) + " (last line)")], ["host", "Host", r => r.host], ["steps", "Steps", r => r.steps.map(x => x.step + (x.rc == null ? " …" : x.rc ? ` rc=${x.rc}` : "")).join(", ")], ["runs", "Runs in log", r => r.runs]];
const PUBLIC_JOB_COLUMNS = [["id", "#", r => r.id], ["what", "Job", r => r.mine ? `your request ${r.request}` : r.dataset], ["status", "State", r => r.status], ["ncap", "Captures", r => (r.captures_list || []).length || (r.captures ?? "")], ["priority", "Priority", r => r.priority], ["added", "Added", r => r.added]];
const QUEUE_ABOUT = { waiting: "In the order they are taken: Urgent and High first, then by the time they were added.", manage: " To run another first: Stop now, move it to Next, then Resume.", done: "Jobs the queue has finished, the newest first.", "taken out": "Jobs taken out before they finished (queue/cleared/), the newest first.", "": "Every job: waiting, done and taken out.", runs: "The newest run of each dataset, from hypso-prod's run_dataset.sh logs." };
let queuePick = null, queueTicked = new Set(), queueAllRuns = false;   /* the job or run on the right ({list, file}), ticked old jobs, cleared runs shown: kept when the page is read again */
const stepChips = r => r.steps.map(x => `<span class="stepchip ${x.rc == null ? "now" : x.rc ? "bad" : "ok"}" title="${esc(x.start)}${x.end ? " to " + esc(x.end) : ""}">${esc(x.step)}${x.rc ? ` <b>rc=${x.rc}</b>` : x.rc == null ? " …" : ""}</span>`).join(" ");
const queueSide = (s, manage) => { const run = s.queue_running, paused = s.queue_paused, log = s.log || [];
  return `<h2 class="procfh">The queue</h2><p class="qstate">${run ? `<span class="badge st-running">running</span>` : `<span class="badge">not running</span>`}${s.queue_stopping ? ` <span class="badge st-waiting">stopping after the capture</span>` : ""}${paused ? ` <span class="badge st-waiting">paused</span>` : ""}</p>${manage && (run || paused) ? `<p class="small qnow">${run && s.queue_current ? `At <b>${esc(s.queue_current)}</b>. ` : ""}${paused ? `${esc(paused)}: ${run ? "no further job is taken." : "nothing starts it until it is resumed."}` : ""}</p>` : ""}
    ${manage ? `<div class="qbtns"><button type="button" data-q="resume" ${paused || !run ? "" : "disabled"} title="Not paused any more, and start it">${paused ? "Resume" : "Start"}</button><button type="button" data-q="pause" ${paused ? "disabled" : ""} title="Take no further job: the running one finishes first">Pause after the job</button><button type="button" data-q="pause-after" ${run && !s.queue_stopping ? "" : "disabled"} title="Start no further capture: the capture being processed finishes, then the running job stops and waits in the queue with its other captures">Pause after the capture</button><button type="button" class="danger" data-q="stop" ${run ? "" : "disabled"} title="End the running job now (it goes on from where it stopped when resumed) and pause">Stop now</button></div>
    <details class="sub" data-fold="adm-qlog" ${read("fold.adm-qlog", false) ? "open" : ""}><summary>Queue log <span class="mute">(last ${log.length} lines)</span></summary><pre class="logtail">${esc(log.join("\n"))}</pre></details>` : ""}
    <p class="mute small">One job at a time. Finished captures are kept, so a stopped job carries on where it left off.${manage ? "" : " Your own jobs are shown in full, and you can take your own waiting requests out; managing the queue needs the permission \"manage the queue\"."}</p>`; };
async function queuePage() {
  if (!state.user) return signIn();
  const at = location.hash; let s; try { s = await api("queue"); } catch (e) { page.innerHTML = `<div class="home account"><h1>Processing queue</h1><p class="problem">${esc(e.message)}</p></div>`; return; }
  if (location.hash !== at) return;
  document.title = `Processing queue - ${SITE}`;
  const manage = !!s.manage, again = () => queuePage(), cur = j => s.queue_running && j.file === s.queue_current;
  let n = 0;
  const jobs = [...(s.jobs || []).map(j => ({ ...j, id: ++n, list: "waiting", where: "waiting", status: cur(j) ? (s.queue_stopping ? "stopping" : "running") : "waiting" })),
    ...(s.done || []).map(j => ({ ...j, id: ++n, list: "done", where: "done", status: "done" })), ...(s.cleared || []).map(j => ({ ...j, id: ++n, list: "taken out", where: "cleared", status: "taken out" }))];
  const runsCleared = s.runs_cleared || {}, allRuns = (s.runs || []).map(r => ({ ...r, status: r.state, gone: runsCleared[r.dataset] >= r.changed, file: r.dataset, list: "runs" })), hiddenRuns = allRuns.filter(r => r.gone).length;
  /* the processing requests to answer, for who approves them or an admin: the first tab (the Answer page keeps target requests) */
  const asks = manages(state.user).includes("processing") ? (await api("decide").catch(() => [])).filter(r => r.kind === "processing") : null;
  if (location.hash !== at) return;
  const runs = allRuns.filter(r => queueAllRuns || !r.gone), tabs = [...(asks ? [["requests", "Requests"]] : []), ...(manage ? QUEUE_TABS : QUEUE_TABS.slice(0, 1))];
  let tab = asks && state.reqOpen ? "requests" : read("qtab", asks && asks.some(r => r.status === "new") ? "requests" : "waiting"); if (!tabs.some(t => t[0] === tab)) tab = "waiting";
  const reqOf = j => asks && asks.find(r => r.id === jobRequest(j));
  for (const j of jobs) { const r = reqOf(j); if (r) { j.request ||= r.id; j.asked_by ||= r.user; j.request_status ||= r.status; if (!j.captures_list?.length) j.captures_list = r.data?.captures || []; } }   /* a job's columns from its request where its file lacks them */
  const rowsOf = k => k === "runs" ? runs : jobs.filter(r => !k || r.list === k), kind = () => tab === "runs" ? "runs" : manage ? "jobs" : "public";
  const colsOf = () => kind() === "runs" ? RUN_COLUMNS : kind() === "jobs" ? jobColumns(["ended", "Ended or taken out", r => r.list !== "waiting" && r.changed ? localStamp(r.changed) : ""]) : PUBLIC_JOB_COLUMNS;
  const hidden = () => read("qhide." + kind(), kind() === "jobs" ? JOB_HIDDEN : []), sortOf = () => read("qsort." + (tab || "all"), tab === "runs" ? ["dataset", false] : tab === "waiting" ? ["id", false] : ["ended", true]);
  const keep = (k, v) => { try { localStorage.setItem("hypso." + k, JSON.stringify(v)); } catch { /* */ } };
  const tickable = r => manage && (r.list === "done" || r.list === "taken out");
  page.innerHTML = `<div class="procpage qpage"><div class="procbar"><h1>Processing queue</h1>${tabs.length > 1 ? `<span class="pair" role="tablist" aria-label="Which list" id="qtabs"></span>` : ""}<span class="grow"></span></div>
    <div class="procgrid"><aside class="procfilters qside">${queueSide(s, manage)}<h2 class="procfh">Find</h2><div class="findgrid qfind"><label>Words<input type="search" id="qword" placeholder="request-8, venice"></label><label>State<select id="qstate"></select></label><label id="qprio">Priority<select><option value="">any</option>${PRIORITIES.map(([k, t]) => `<option value="${k}">${t}</option>`).join("")}</select></label></div><div id="qtidy"></div></aside>
    <section class="proccenter"><p class="mute small qabout" id="qabout"></p><div class="ptools"><span id="qhits" class="mute small"></span><span class="grow"></span><details class="cols" id="qcols"><summary title="Which columns">Columns</summary><div></div></details><button type="button" id="qcsv" title="The rows shown, as a CSV file">CSV</button></div><div class="proctable sheet"><table id="qtable"></table></div></section>
    <aside class="procside"><section class="card qpanel" id="qpanel" aria-live="polite"></section></aside></div></div>`;
  wireFolds(page);
  const panel = $("#qpanel"), tableEl = $("#qtable");
  const go = async (d, b) => { if (b) b.disabled = true; try { await api("queue", d); setTimeout(again, 2500); } catch (e) { if (b) b.disabled = false; fail(e.message); } };
  const forget = async (body, b) => { if (b) b.disabled = true; try { const lists = body.lists || [body.list]; let gone = 0; for (const list of lists) gone += (await api("queue", { action: "forget", ...body, list, lists: undefined })).removed || 0; queuePick = null; queueTicked.clear(); inform(`${gone} job${gone === 1 ? "" : "s"} taken out of the lists (kept in queue/forgotten/).`); again(); } catch (e) { if (b) b.disabled = false; fail(e.message); } };
  const clearRuns = async (body, b) => { if (b) b.disabled = true; try { await api("queue", { action: "runs_clear", ...body }); queuePick = null; again(); } catch (e) { if (b) b.disabled = false; fail(e.message); } };
  page.querySelectorAll(".qside [data-q]").forEach(b => b.onclick = () => { if (b.dataset.q === "stop" && !confirm(STOP_ASK)) return; go({ action: b.dataset.q }, b); });
  const tabsHtml = () => tabs.map(([k, t]) => { const n = k === "requests" ? asks.filter(r => !r.hidden_staff).length : rowsOf(k).length, nw = k === "requests" ? asks.filter(r => r.status === "new").length : 0;
    return `<button type="button" role="tab" aria-selected="${k === tab}" class="${k === tab ? "on" : ""}" data-qtab="${k}">${t} <span class="qn">${n}</span>${nw ? ` <span class="badge bell">${nw} new</span>` : ""}</button>`; }).join("");
  page.querySelector(".procbar").onclick = e => { const b = e.target.closest("[data-qtab]"); if (!b) return; const was = tab; tab = b.dataset.qtab; keep("qtab", tab); queuePick = null; if (was === "requests" || tab === "requests") return again(); draw(); show(null); };
  if (tab === "requests") {                                  /* the requests: the Answer page's table and details, the queue's controls on top on the left */
    if ($("#qtabs")) $("#qtabs").innerHTML = tabsHtml();
    const grid = $(".procgrid", page);
    manageTable(grid, asks, "processing", { again, pre: queueSide(s, manage), jobs, toJob: j => { queuePick = { file: j.file, list: j.list }; tab = j.list; keep("qtab", tab); again(); } });
    grid.querySelector(".procfilters")?.classList.add("qside");
    grid.querySelectorAll(".procfilters [data-q]").forEach(b => b.onclick = () => { if (b.dataset.q === "stop" && !confirm(STOP_ASK)) return; go({ action: b.dataset.q }, b); });
    wireFolds(grid); return;
  }
  const actionsOf = j => j.list === "waiting" ? (cur(j) ? `<div class="row formbtns"><button type="button" class="small" data-q="pause-after" ${s.queue_stopping ? "disabled" : ""} title="The capture being processed finishes, then the job stops and waits in the queue with its other captures">Pause after the capture</button><button type="button" class="small" data-q="pause" ${s.queue_paused ? "disabled" : ""} title="Let this job finish, then take no further job">Pause after the job</button><button type="button" class="small danger" data-q="stop" title="End it now; it goes on from where it stopped when the queue is resumed (the capture it is at is done again)">Stop now</button><button type="button" class="small danger" data-qremove title="End it now and take it out of the queue (kept in queue/cleared/); the queue goes on with the next job unless it was paused">Stop and take out</button>${s.queue_paused ? `<button type="button" class="small" data-q="resume">Resume</button>` : ""}</div>`
      : `<div class="row formbtns"><span class="mute small">Move:</span><button type="button" class="small" data-qmove="next" title="Next after the running job">Next</button><button type="button" class="small" data-qmove="up" title="One place earlier">▲ Up</button><button type="button" class="small" data-qmove="down" title="One place later">▼ Down</button><button type="button" class="small" data-qmove="last" title="After all others">Last</button></div><div class="row formbtns"><button type="button" class="small danger" data-qclear title="Take it out of the queue (kept in queue/cleared/)">Take out of the queue</button></div>`)
    : `<div class="row formbtns"><button type="button" class="small" data-qforget title="Only out of this list: the file is kept in queue/forgotten/">Remove from the list</button></div>`;
  const wirePanel = (t, j) => {
    const b = $("[data-qclear]", t); if (b) b.onclick = () => { if (!confirm(`Take ${j.file} out of the queue?\n\nIt is kept in queue/cleared/.`)) return; go({ action: "clear", job: j.file }, b); };
    t.querySelectorAll("[data-q]").forEach(q => q.onclick = () => { const k = q.dataset.q; if (k === "stop" && !confirm(STOP_ASK)) return; go({ action: k }, q); });
    const rm = $("[data-qremove]", t); if (rm) rm.onclick = () => { if (!confirm(`Stop ${j.file} now and take it out of the queue?\n\nIt is kept in queue/cleared/; finished captures stay done. ${s.queue_paused ? "The queue stays paused." : "The queue goes on with the next job."}`)) return; go({ action: "remove", job: j.file }, rm); };
    t.querySelectorAll("[data-qmove]").forEach(m => m.onclick = async () => { m.disabled = true; try { await api("queue", { action: "move", job: j.file, where: m.dataset.qmove }); again(); } catch (e) { m.disabled = false; fail(e.message); } });
    const f = $("[data-qforget]", t); if (f) f.onclick = () => forget({ list: j.where, jobs: [j.file] }, f);
    const c = $("[data-runclear]", t); if (c) c.onclick = () => clearRuns({ runs: { [j.dataset]: j.changed } }, c);
    const tr = $("[data-toreq]", t); if (tr) tr.onclick = e => { e.preventDefault(); state.answerPick = +tr.dataset.toreq; tab = "requests"; keep("qtab", tab); again(); };
    const m = $("[data-mycancel]", t); if (m) m.onclick = async () => { if (!confirm(`Take your request ${j.request} out of the queue?\n\nIt is not processed; you can start or ask for it again later.`)) return; try { await api("requests/cancel", { id: j.request }); queuePick = null; again(); } catch (e) { fail(e.message); } };
  };
  const ended = j => j.list === "waiting" ? null : [j.list === "done" ? "Ended" : "Taken out", j.changed ? localStamp(j.changed) : ""];
  const head = (title, j) => `<div class="qphead"><h2>${title}</h2><span class="badge ${(j.list === "runs" ? RUN_BADGES : JOB_BADGES)[j.status] || ""}">${esc(j.status)}</span><span class="grow"></span><button type="button" class="small" data-qclose aria-label="Close the details">×</button></div>`;
  const show = j => {
    queuePick = j ? { file: j.file, list: j.list } : null;
    if (!j) { panel.innerHTML = `<p class="mute">Click a ${tab === "runs" ? "run" : manage ? "job" : "job of yours"} for its details and what can be done with it.</p>`; return; }
    panel.innerHTML = j.list === "runs" ? head(esc(j.dataset), j) + (j.state === "running" || !manage ? "" : `<div class="row formbtns"><button type="button" class="small" data-runclear title="Out of this list until its next run">Clear this run</button></div>`) + `<p class="runs"><span class="steps">${stepChips(j)}</span></p>${table([["Started", j.started], ["Ended", RUN_COLUMNS[3][2](j)], ["Host", j.host], ["Runs in log", String(j.runs)]])}<details class="sub" open><summary>End of its log</summary><pre class="logtail">${esc((j.tail || []).join("\n"))}</pre></details>`
      : manage ? head(esc(j.dataset), j) + actionsOf(j) + (r => r ? `<p class="small jobline1">From <a href="#/queue" data-toreq="${r.id}">request ${r.id}</a> of ${esc(r.user)} <span class="badge st-${esc(r.status)}">${esc(r.status)}</span>: ${esc(requestText(r))}</p><div class="reqdetail">${requestDetail(r)}</div>` : "")(reqOf(j)) + jobMore(j, j.where, ended(j), !!reqOf(j))
      : head(j.mine ? `Your request ${j.request}` : "Another job", j) + (j.mine ? (cur(j) ? "" : `<div class="row formbtns"><button type="button" class="small danger" data-mycancel>Take my request out of the queue</button></div>`) + table([["Request", `${j.request} (${j.request_status})`], ["Queued by", `${j.queued_by || "not recorded"}${j.queued ? `, ${j.queued}` : ""}`], ["Setup", j.setup], ["Priority", j.priority], ["Added", j.added]]) + jobCaptures(j) + runLogFold(j.request, j.request_status) : `<p class="mute small">Its details are seen by those who manage the queue.</p>`);
    $("[data-qclose]", panel).onclick = () => { show(null); draw(); };
    wirePanel(panel, j);
    if (window.innerWidth < 900) panel.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  const tidy = () => {
    const el = $("#qtidy"); if (!manage) { el.innerHTML = ""; return; }
    if (tab === "runs") { el.innerHTML = `<h2 class="procfh">Old runs</h2><p class="mute small">Clearing takes a run out of this list until the dataset runs again; the files stay.${hiddenRuns ? ` ${hiddenRuns} cleared.` : ""}</p><div class="qbtns"><button type="button" id="runsclear" ${runs.some(r => r.state !== "running" && !r.gone) ? "" : "disabled"}>Clear all but running</button>${hiddenRuns ? `<button type="button" id="runsall">${queueAllRuns ? "Hide the cleared" : `Show ${hiddenRuns} cleared`}</button><button type="button" id="runsback">Restore all</button>` : ""}</div>`;
      $("#runsclear").onclick = e => clearRuns({ runs: Object.fromEntries(runs.filter(r => r.state !== "running" && !r.gone).map(r => [r.dataset, r.changed])) }, e.target);
      if ($("#runsall")) { $("#runsall").onclick = () => { queueAllRuns = !queueAllRuns; again(); }; $("#runsback").onclick = e => clearRuns({ restore: true }, e.target); }
      return; }
    if (tab === "waiting") { el.innerHTML = ""; return; }
    const lists = tab === "done" ? ["done"] : tab === "taken out" ? ["cleared"] : ["done", "cleared"], name = { done: "Done", cleared: "Taken out" };
    const total = { done: s.done_total ?? (s.done || []).length, cleared: s.cleared_total ?? (s.cleared || []).length }, listed = { done: (s.done || []).length, cleared: (s.cleared || []).length };
    const ticked = jobs.filter(r => tickable(r) && queueTicked.has(r.where + "/" + r.file));
    el.innerHTML = `<h2 class="procfh">Old jobs</h2><p class="mute small">${lists.map(k => `${total[k]} in ${name[k]}${total[k] > listed[k] ? ` (the newest ${listed[k]} listed)` : ""}`).join(", ")}. Removing takes jobs out of these lists only: their files move to queue/forgotten/, nothing is deleted.</p>
      <div class="qbtns"><button type="button" id="qticked" ${ticked.length ? "" : "disabled"}>Remove the ${ticked.length || ""} ticked</button></div>
      <div class="qolder"><label for="qdays" class="small">Those that ended more than</label><select id="qdays"><option value="7">7 days ago</option><option value="30" selected>30 days ago</option><option value="90">90 days ago</option><option value="365">a year ago</option></select><button type="button" id="qolder">Remove</button></div>
      <div class="qbtns"><button type="button" class="danger" id="qall" ${lists.some(k => total[k]) ? "" : "disabled"}>${lists.length > 1 ? "Clear both lists" : `Clear all of ${name[lists[0]]}`}</button></div>`;
    $("#qticked").onclick = e => { const by = {}; for (const r of ticked) (by[r.where] ||= []).push(r.file); (async () => { e.target.disabled = true; try { let gone = 0; for (const [list, files] of Object.entries(by)) gone += (await api("queue", { action: "forget", list, jobs: files })).removed || 0; queueTicked.clear(); queuePick = null; inform(`${gone} job${gone === 1 ? "" : "s"} taken out of the lists (kept in queue/forgotten/).`); again(); } catch (x) { e.target.disabled = false; fail(x.message); } })(); };
    $("#qolder").onclick = e => { const d = +$("#qdays").value; if (confirm(`Remove the jobs that ended more than ${d} days ago from ${lists.map(k => name[k]).join(" and ")}?\n\nAlso those older than listed. Their files move to queue/forgotten/; nothing is deleted.`)) forget({ lists, older_days: d }, e.target); };
    $("#qall").onclick = e => { if (confirm(`Clear ${lists.map(k => `"${name[k]}"`).join(" and ")}?\n\nAll ${lists.reduce((a, k) => a + total[k], 0)} job files (also those older than listed) move to queue/forgotten/; nothing is deleted.`)) forget({ lists }, e.target); };
  };
  let lastTab = null;
  const draw = () => {
    if ($("#qtabs")) $("#qtabs").innerHTML = tabsHtml();
    const all = rowsOf(tab), cols = colsOf(), hide = hidden(), vis = cols.filter((c, i) => !i || !hide.includes(c[0])), [sk, down] = sortOf(), get = (cols.find(c => c[0] === sk) || cols[0])[2], cmp = new Intl.Collator("en", { numeric: true }).compare;
    if (tab !== lastTab) { lastTab = tab; $("#qstate").innerHTML = `<option value="">any</option>${[...new Set(all.map(r => r.status))].sort().map(v => `<option>${esc(v)}</option>`).join("")}`; $("#qprio").hidden = tab === "runs"; $("#qabout").textContent = (QUEUE_ABOUT[tab] || "") + (tab === "waiting" && manage ? QUEUE_ABOUT.manage : ""); tidy(); }
    const words = $("#qword").value.toLowerCase().split(/\s+/).filter(Boolean), st = $("#qstate").value, pr = tab === "runs" ? "" : $("#qprio select").value;
    const list = all.filter(r => (!st || r.status === st) && (!pr || r.priority === pr) && words.every(w => (cols.map(c => c[2](r)).join(" ") + " " + (r.captures_list || []).join(" ")).toLowerCase().includes(w)))
      .sort((a, b) => { const x = get(a) ?? "", y = get(b) ?? ""; return (typeof x === "number" && typeof y === "number" ? x - y : cmp(String(x), String(y))) * (down ? -1 : 1); });
    $("#qhits").textContent = list.length === all.length ? `${all.length} ${tab === "runs" ? "runs" : "jobs"}` : `${list.length} of ${all.length}`;
    const ticks = list.some(tickable), sel = queuePick && list.find(r => r.list === queuePick.list && r.file === queuePick.file);
    tableEl.innerHTML = `<thead><tr>${ticks ? `<th class="pickcol"><input type="checkbox" data-tickall aria-label="Tick all shown" ${list.filter(tickable).every(r => queueTicked.has(r.where + "/" + r.file)) ? "checked" : ""}></th>` : ""}${vis.map(([k, t]) => `<th aria-sort="${k === sk ? (down ? "descending" : "ascending") : "none"}"><button type="button" data-sort="${k}">${esc(t)}<i>${k === sk ? (down ? "▼" : "▲") : ""}</i></button></th>`).join("")}</tr></thead>
      <tbody>${list.map((r, i) => `<tr class="reqrow${r === sel ? " picked" : ""}" data-i="${i}" tabindex="0" aria-selected="${r === sel}">${ticks ? `<td class="pickcol">${tickable(r) ? `<input type="checkbox" data-tick="${i}" aria-label="Tick" ${queueTicked.has(r.where + "/" + r.file) ? "checked" : ""}>` : ""}</td>` : ""}${vis.map(([k, , g]) => { const v = g(r); return `<td class="${typeof v === "number" ? "n" : ""}" title="${esc(String(v ?? ""))}">${k === "status" ? `<span class="badge ${(tab === "runs" ? RUN_BADGES : JOB_BADGES)[v] || ""}">${esc(v)}</span>` : esc(v ?? "")}</td>`; }).join("")}</tr>`).join("") || `<tr><td colspan="${vis.length + (ticks ? 1 : 0)}" class="mute">${all.length ? "None found." : "None."}</td></tr>`}</tbody>`;
    colResize(tableEl, "q:" + kind());
    $("#qcols > div").innerHTML = cols.slice(1).map(([k, t]) => `<label class="check"><input type="checkbox" data-col="${k}" ${hide.includes(k) ? "" : "checked"}> ${esc(t)}</label>`).join("");
    tableEl.onclick = e => {
      const s2 = e.target.closest("[data-sort]"); if (s2) { const k = s2.dataset.sort; keep("qsort." + (tab || "all"), [k, k === sk ? !down : false]); return draw(); }
      if (e.target.matches("[data-tickall]")) { list.filter(tickable).forEach(r => e.target.checked ? queueTicked.add(r.where + "/" + r.file) : queueTicked.delete(r.where + "/" + r.file)); draw(); return tidy(); }
      if (e.target.matches("[data-tick]")) { const r = list[+e.target.dataset.tick], k = r.where + "/" + r.file; e.target.checked ? queueTicked.add(k) : queueTicked.delete(k); return tidy(); }
      const t = e.target.closest("tr.reqrow"); if (t && !e.target.closest("a")) { show(list[+t.dataset.i]); draw(); $(`tr[data-i="${t.dataset.i}"]`, tableEl)?.focus({ preventScroll: true }); }
    };
    tableEl.onkeydown = e => { if ((e.key === "Enter" || e.key === " ") && e.target.matches("tr.reqrow")) { e.preventDefault(); e.target.click(); } };
    $("#qcsv").onclick = () => saveText(`hypso_queue_${tab || "all"}_${new Date().toISOString().slice(0, 10)}.csv`, csvText([vis.map(c => c[1]), ...list.map(r => vis.map(c => c[2](r)))]));
    if (!sel && queuePick) show(null);
  };
  $("#qcols").onchange = e => { const k = e.target.dataset.col; if (!k) return; const h = hidden(); keep("qhide." + kind(), e.target.checked ? h.filter(x => x !== k) : [...h, k]); draw(); };
  $(".qfind").oninput = () => draw();
  draw();
  const first = queuePick && rowsOf(tab).find(r => r.list === queuePick.list && r.file === queuePick.file); show(first || null); if (first) draw();
}
/* Processing setups: every profile, what it runs and what uses it; with the permission setups: new (the Processing setup
   page), change the text of one nothing uses, delete one nothing uses (the old text is kept in profiles/.old/) */
async function setupsPage() {
  if (!state.user) return signIn();
  const at = location.hash; let d; try { d = await api("setups"); } catch (e) { page.innerHTML = `<div class="home account"><h1>Processing setups</h1><p class="problem">${esc(e.message)}</p></div>`; return; }
  if (location.hash !== at) return;
  document.title = `Processing setups - ${SITE}`;
  page.innerHTML = `<div class="home account wideinfo"><h1>Processing setups</h1><p class="mute">The profiles datasets and processing requests run with: their methods and settings. ${d.may ? `<a href="#/setup">Make a new one</a> on the Processing setup page. A profile that a dataset or an unfinished request uses cannot be changed or deleted (save the change as a new profile instead); the old text of a changed or deleted one is kept (profiles/.old/).` : "Adding, changing and deleting them needs the permission processing setups."}</p><div id="setupslist"></div></div>`;
  const rows = d.profiles.map((x, i) => ({ ...x, id: i + 1, status: x.used_by.length ? "in use" : "unused" }));
  requestTable($("#setupslist"), rows, { title: "Profiles", key: "setups", kinds: false, sort: "name", csv: "hypso_profiles", find: "Find a profile", badges: { "in use": "st-running", unused: "st-waiting" },
    columns: [["name", "Profile", r => r.name], ["status", "State", r => r.status], ["methods", "Methods", r => r.methods.join(", ")], ["used", "Used by", r => r.used_by.join(", ")], ["changed", "Changed", r => localStamp(r.changed)], ["about", "About", r => r.about.slice(0, 120)]],
    detail: r => `<p>${esc(r.about)}</p>${r.used_by.length ? `<p class="small"><b>Used by:</b> ${esc(r.used_by.join(", "))}</p>` : ""}<pre class="setyaml">${esc(r.text)}</pre>`,
    actions: r => !d.may ? "" : r.used_by.length ? `<p class="mute small">In use: to change it, save a new profile on the <a href="#/setup">Processing setup</a> page.</p>` : `<form class="stackform" data-prof="${esc(r.name)}"><label>The profile (YAML)<textarea name="text" rows="10" spellcheck="false">${esc(r.text.split("\n").filter(l => !l.startsWith("#")).join("\n").trim())}</textarea></label><label>What it is for<textarea name="about" rows="2" maxlength="500">${esc(r.about.replace(/^A processing profile; the file name is its name\. Made with the portal's Processing setup by \S+ on \S+\.\s*/, ""))}</textarea></label><p class="problem" role="alert"></p><div class="row formbtns"><button class="primary">Save the change</button>${r.kept ? "" : `<button type="button" class="danger" data-profdel>Delete</button>`}</div></form>`,
    wire: (t, r) => { const f = $("form[data-prof]", t); if (!f) return;
      onForm(f, async v => { await api("setup/change", { name: r.name, text: v.text, about: v.about }); setupsPage(); });
      const del = $("[data-profdel]", f); if (del) del.onclick = async () => { if (!confirm(`Delete the profile ${r.name}?\n\nIts text is kept in profiles/.old/.`)) return; try { await api("setup/delete", { name: r.name }); setupsPage(); } catch (e) { $(".problem", f).textContent = e.message; } }; } });
}
// The first page of management: numbers of captures, processing, accounts and requests at a glance
async function adminOverview(el, d, at) {
  el.innerHTML = `<p class="mute">Counting...</p>`;
  const [reqs, steps] = await Promise.all([api("decide").catch(() => []), api("admin/logs/steps").catch(() => [])]); if (location.hash !== at) return;
  const caps = state.captures, s = d.system || {}, now = Date.now() / 1000, DAY = 86400, num = v => v == null || v === "" ? "?" : Number(v).toLocaleString("en"), pct = (a, b) => b ? Math.round(100 * a / b) + "%" : "";
  const count = (list, key) => list.reduce((o, x) => { const k = key(x); o[k] = (o[k] || 0) + 1; return o; }, {});
  const raw = (rows, head, nw = []) => `<div class="scroll"><table class="ovt">${head ? `<thead><tr>${head.map(h => `<th>${h}</th>`).join("")}</tr></thead>` : ""}<tbody>${rows.map(r => `<tr>${r.map((v, i) => `<td${nw.includes(i) ? ' class="nw"' : ""}>${v}</td>`).join("")}</tr>`).join("")}</tbody></table></div>`;
  const folds = read("ovOpen", {}), sec = (id, title, body, wide = false) => `<details class="block ovsec${wide ? " wide" : ""}" data-ov="${id}" ${folds[id] === false ? "" : "open"}><summary><h2>${title}</h2></summary>${body}</details>`;
  const stat = (v, t, h) => `<${h ? `a href="${h}"` : "div"} class="stat">${"<b>" + v + "</b>"}<span>${t}</span></${h ? "a" : "div"}>`;
  const processed = caps.filter(c => c.processed).length, users = d.users || [], seen = u => u.last_seen || u.last_login || 0;
  const active = users.filter(u => u.enabled && u.joined).length, recent = users.filter(u => seen(u) > now - 7 * DAY).length, waiting = (d.account_requests || []).length + reqs.filter(r => r.status === "new").length;
  const busy = reqs.filter(r => ["accepted", "queued", "running"].includes(r.status)).length, sats = count(caps, c => c.satellite || "unknown");
  const tiles = [stat(num(caps.length), "captures", "#/captures"), stat(`${num(processed)} <small>${pct(processed, caps.length)}</small>`, "processed"), ...Object.entries(sats).sort().map(([k, n]) => stat(num(n), k === "unknown" ? "satellite not known" : esc(k))),
    stat(num(state.datasets.length), "datasets", "#/datasets"), stat(num(s.pages), "analysis pages"), stat(num(active), "active accounts", "#/admin/users"), stat(num(recent), "used in 7 days"),
    stat(num(waiting), "waiting for an answer", "#/queue"), stat(num(busy), "requests being done"), stat((s.locked || []).length ? num(s.locked.length) : "none", "being processed now"),
    stat(num(s.disk_tb), "TB disk free", "#/admin/system"), stat(num(s.memory_gb), "GB memory free")];
  // captures per month of acquisition, processed or not
  const month = c => (c.time || "").slice(0, 7), months = [...new Set(caps.map(month).filter(Boolean))].sort(), all = count(caps, month), done = count(caps.filter(c => c.processed), month);
  const span = []; if (months.length) for (let [y, m] = months[0].split("-").map(Number); `${y}-${String(m).padStart(2, "0")}` <= months.at(-1); m === 12 ? (y++, m = 1) : m++) span.push(`${y}-${String(m).padStart(2, "0")}`);
  const top = Math.max(1, ...Object.values(all));
  const bars = `<div class="monthbars" role="img" aria-label="Captures per month">${span.map(k => `<div class="mb" title="${k}: ${all[k] || 0} captures, ${done[k] || 0} processed"><i style="height:${100 * ((all[k] || 0) - (done[k] || 0)) / top}%"></i><i class="p" style="height:${100 * (done[k] || 0) / top}%"></i></div>`).join("")}</div><div class="monthaxis"><span>${span[0] || ""}</span><span>${span.at(-1) || ""}</span></div><p class="mute small"><span class="swatch p"></span> processed <span class="swatch"></span> not processed. Highest month: ${top}.</p>`;
  // processing: each step's results
  const bySteps = {}; for (const r of steps) { const o = bySteps[r.step] ||= { done: 0, failed: 0, skipped: 0, other: 0, last: "" }; o[["done", "failed", "skipped"].includes(r.status) ? r.status : "other"]++; if (r.time > o.last) o.last = r.time; }
  const stepRows = Object.entries(bySteps).sort((a, b) => b[1].last.localeCompare(a[1].last)).map(([k, o]) => [k, num(o.done), o.failed ? `<b class="bad-text">${num(o.failed)}</b>` : "0", num(o.skipped), num(o.other), esc(o.last.slice(0, 16))]);
  const fails = steps.filter(r => r.status === "failed").slice(0, 8).map(r => [esc(r.time.slice(0, 16)), `<a href="#/captures/${encodeURIComponent(r.capture)}">${esc(r.capture)}</a>`, esc(r.step), `<span class="small" title="${esc(r.note)}">${esc((r.why || r.note).slice(0, 160))}</span>`]);
  const roles = count(users, u => u.role), states = count(users, u => u.enabled ? (u.joined ? "active" : "invited") : "disabled");
  const kinds = [...new Set(reqs.map(r => r.kind))].sort(), rstat = ["new", "accepted", "queued", "running", "done", "partial", "failed", "rejected"];
  const perDataset = count(caps.flatMap(c => (c.datasets || []).map(x => x.dataset).filter(x => x !== "_library")), x => x);   /* _library: the captures of the library in no dataset, not a dataset */
  const setupNames = await loadSetup().then(x => (x.options.profiles || []).filter(p => p.ok).map(p => p.name)).catch(() => []); if (location.hash !== at) return;
  const def = d.default_setup || "standard", defNames = setupNames.includes(def) ? setupNames : [def, ...setupNames];
  const defBox = `<form id="defsetup" class="row formbtns"><select name="name" aria-label="Default processing setup">${defNames.map(n => `<option ${n === def ? "selected" : ""}>${esc(n)}</option>`).join("")}</select><button>Save</button><p class="problem" role="alert"></p></form><p class="mute small">The setup of processing for accounts without the permission choose_setup (their Setup menu shows it and cannot be changed). Requests already sent keep theirs. <a href="#/setups">Processing setups</a></p>`;
  el.innerHTML = `${workerNote(d.system)}<div class="stats overview">${tiles.join("")}</div>
    <div class="blocks">${sec("defsetup", "Default processing setup", defBox, true)}${sec("months", "Captures per month of acquisition", bars, true)}
    ${sec("steps", "Processing steps", (stepRows.length ? raw(stepRows, ["Step", "Done", "Failed", "Skipped", "Other", "Last (UTC)"], [5]) : '<p class="mute">Nothing recorded.</p>') + '<p class="small"><a href="#/admin/log/processing">Log of processing</a></p>', true)}
    ${sec("fails", "Latest failures", fails.length ? raw(fails, ["When (UTC)", "Capture", "Step", "Why"], [0, 2]) : '<p class="mute">None.</p>', true)}
    ${sec("accounts", "Accounts", raw([...Object.entries(roles).sort().map(([k, n]) => [esc(k), num(n)]), ["<i>active, invited, disabled</i>", [states.active || 0, states.invited || 0, states.disabled || 0].join(", ")], ["<i>new in 30 days</i>", num(users.filter(u => u.created > now - 30 * DAY).length)], ["<i>used in 30 days</i>", num(users.filter(u => seen(u) > now - 30 * DAY).length)], ["<i>asking for an account or role</i>", num((d.account_requests || []).length)]], ["Role", "Accounts"], [1]) + '<p class="small"><a href="#/admin/users">Accounts</a></p>')}
    ${sec("requests", "Requests", kinds.length ? raw(rstat.map(x => [x, ...kinds.map(k => num(reqs.filter(r => r.kind === k && r.status === x).length))]), ["Status", ...kinds.map(esc)]) + '<p class="small"><a href="#/account/answer">Answer requests</a></p>' : '<p class="mute">None yet.</p>')}
    ${sec("datasets", "Datasets", raw(Object.entries(perDataset).sort((a, b) => b[1] - a[1]).map(([k, n]) => [`<a href="#/datasets/${encodeURIComponent(k)}">${esc(k)}</a>`, num(n)]), ["Dataset", "Captures"], [1]))}
    ${sec("rescans", "Rescans", raw((d.jobs || []).filter(j => j.name !== "all").map(j => [esc(j.title), j.state === "running" ? "running" : esc(j.last ? ago(j.last) : "no date")]), ["Rescan", "Last"], [1]) + '<p class="small"><a href="#/admin/jobs">Start one</a></p>', true)}</div>`;
  el.querySelectorAll("[data-ov]").forEach(x => x.ontoggle = () => { folds[x.dataset.ov] = x.open; try { localStorage.setItem("hypso.ovOpen", JSON.stringify(folds)); } catch { /* */ } });
  onForm($("#defsetup"), async f => { if (f.name !== d.default_setup && !confirm(`Make ${f.name} the default processing setup?\n\nAccounts without the permission choose_setup process with it from now on.`)) return; const r = await api("admin/default_setup", { name: f.name }); d.default_setup = r.default_setup; if (setupInfo) setupInfo.default_setup = r.default_setup; okText($("#defsetup .problem"), "Saved."); });
}
// ---------------------------------------------------------------- Files (#/files): the captures as folders, dataset / target / year / month / capture / files
const FILES_ALL = "_all", filesName = k => k === FILES_ALL ? "All processed captures" : k;   // Files: every processed capture, whichever datasets hold it, beside the datasets
const FILES_LEVELS = [["Dataset", (c, ds) => ds], ["Target", c => c.target || "unknown"], ["Year", c => (c.time || "").slice(0, 4) || "unknown"], ["Month", c => (c.time || "").slice(0, 7) || "unknown"]];
const FOLDER_ICON = '<svg class="ficon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5A1.5 1.5 0 0 1 4.5 5h4.2l2 2h8.8A1.5 1.5 0 0 1 21 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 17.5z"/></svg>';
function filesPage(path, word = "") {
  const showHid = read("fileshidden", false), nHid = state.captures.filter(c => hideOf(c.name)).length;
  const ds = path[0], held = d => state.captures.filter(c => (d === FILES_ALL ? c.processed : c.datasets.some(x => x.dataset === d)) && (showHid || !hideOf(c.name))), crumbs = ["Files", ...path.map((x, i) => i ? x : filesName(x))], link = n => "#/files" + path.slice(0, n).map(x => "/" + encodeURIComponent(x)).join("");
  let caps = ds ? held(ds) : []; for (let i = 1; i < Math.min(path.length, 4); i++) caps = caps.filter(c => FILES_LEVELS[i][1](c, ds) === path[i]);
  const one = path.length === 5 ? caps.find(c => c.name === path[4]) : null, capHref = c => ds === FILES_ALL ? `#/captures/${encodeURIComponent(c.name)}` : `#/datasets/${encodeURIComponent(ds)}/captures/${encodeURIComponent(c.name)}`;
  const head = `<nav class="crumbs" aria-label="Where">${crumbs.map((x, i) => i < crumbs.length - 1 ? `<a href="${link(i)}">${esc(x)}</a>` : `<b>${esc(x)}</b>`).join('<span aria-hidden="true">/</span>')}</nav>`;
  const day = c => (c.time || "").slice(0, 10), newest = l => l.reduce((a, c) => (c.time || "") > a ? c.time : a, "").slice(0, 10), oldest = l => l.reduce((a, c) => !a || (c.time || "") < a ? c.time : a, "").slice(0, 10), mb = b => b == null ? null : Math.round(b / 1e5) / 10;
  const filter = `<input id="bfind" type="search" placeholder="Find in this folder" aria-label="Find in this folder" value="${esc(word)}">`, match = t => !word || t.toLowerCase().includes(word.toLowerCase());
  let top = "", sheet, body = "";                               // the folders: links; a capture's files: a spreadsheet (sort, find, CSV)
  if (one) {                                                    // a capture: its files
    const files = filesOf(one, ds).sort((a, b) => (a.level + a.file).localeCompare(b.level + b.file));
    top = `<div class="bcap"><a class="thumb" href="${capHref(one)}" title="The capture's overview"><div class="pic">${thumb(one)}</div></a><div><h2>${heading(one)}</h2><p class="mute">${esc([one.satellite, latlon(one), one.name].filter(Boolean).join(" | "))}</p>${tags(one)}<p class="row" style="justify-content:start"><a class="button primary" href="${capHref(one)}">Open the capture</a><a class="button" href="${ds === FILES_ALL ? "#/captures" : `#/datasets/${encodeURIComponent(ds)}`}?q=${encodeURIComponent(one.name)}">Show in Explore</a></p></div></div>
      ${files.length ? `<p class="mute small">Click a file to open it in the capture's Data Downloads, with what it holds and how to download it (or several captures at once: Add to basket).</p>` : `<p class="mute">No files: not processed yet.</p>`}`;
    if (files.length) sheet = [["File", "Level", "Product", "Method", "Release", "Made (UTC)", "Size (MB)"], files.map(p => [p.file.split("/").pop(), p.level || "", [p.grp, p.label].filter(Boolean).join(" "), METHODS[p.method] || p.method || "", releaseOf(one, p.file), madeOn(one, p.file), mb(p.size)]),
      { name: "files", tools: true, open: (r, test) => test || (location.hash = `${capHref(one)}/downloads?file=${encodeURIComponent(r[0])}`) }];
  } else if (path.length === 4) {                               // a month: its captures, as links (to the capture's files)
    const list = caps.filter(c => match(c.name + " " + place(c))).sort((a, b) => (b.time || "").localeCompare(a.time || ""));
    body = `<div class="scroll"><table class="folders"><thead><tr><th>Capture</th><th>Place</th><th>Time (UTC)</th><th class="n">Cloud</th><th>Processed</th><th class="n">Files</th></tr></thead><tbody>${list.map(c => `<tr><td>${FOLDER_ICON}<a href="${link(4)}/${encodeURIComponent(c.name)}">${esc(c.name)}</a> ${hideBadge(c)}</td><td>${esc(place(c))}</td><td>${esc(stamp(c).replace(" UTC", ""))}</td><td class="n">${c.cloud == null ? "" : percent(c.cloud)}</td><td>${c.processed ? "yes" : "no"}</td><td class="n">${filesOf(c, ds).length}</td></tr>`).join("")}</tbody></table></div>`;
  } else {                                                      // datasets, targets, years or months: folders with counts, as links
    const level = path.length, key = level ? FILES_LEVELS[level][1] : null, groups = new Map();
    if (!level) { groups.set(FILES_ALL, held(FILES_ALL)); for (const d of state.datasets) groups.set(d.name, held(d.name)); } else for (const c of caps) { const k = key(c, ds); if (!groups.has(k)) groups.set(k, []); groups.get(k).push(c); }
    const rows = [...groups].filter(([k, l]) => match(filesName(k) + " " + (level === 1 && l[0] ? place(l[0]) : ""))).sort((a, b) => level >= 2 ? b[0].localeCompare(a[0]) : (b[0] === FILES_ALL) - (a[0] === FILES_ALL) || a[0].localeCompare(b[0]));   /* All processed captures first */
    body = `<div class="scroll"><table class="folders"><thead><tr><th>${FILES_LEVELS[level][0]}</th>${level === 1 ? "<th>Place</th>" : ""}<th class="n">Captures</th><th class="n">Processed</th><th>From</th><th>To</th></tr></thead><tbody>${rows.map(([k, l]) => `<tr><td>${FOLDER_ICON}<a href="${link(level)}/${encodeURIComponent(k)}">${esc(level === 3 ? `${MONTHS[+k.slice(5) - 1] || ""} ${k.slice(0, 4)}` : level ? k : filesName(k))}</a></td>${level === 1 ? `<td class="mute">${l[0] ? esc(place(l[0])) : ""}</td>` : ""}<td class="n">${l.length}</td><td class="n">${l.filter(c => c.processed).length}</td><td>${oldest(l)}</td><td>${newest(l)}</td></tr>`).join("") || `<tr><td colspan="6" class="mute">Nothing here.</td></tr>`}</tbody></table></div>`;
  }
  page.innerHTML = `<div class="home info wideinfo filespage"><h1>Files</h1><p class="mute">The captures as folders: dataset, target, year, month, capture, files.</p><div class="row bbar">${head}${one ? "" : filter}</div>${nHid ? `<p class="mute small">${nHid} capture${nHid === 1 ? "" : "s"} hidden as bad quality ${showHid ? "shown (⊘)" : "left out"}. <button type="button" id="bhid" class="small">${showHid ? "Leave them out" : "Show them"}</button></p>` : ""}${top}${body}${sheet ? `<div class="bsheet"></div>` : ""}</div>`;
  if (sheet) { const [h, rows] = sheet, keep = h.map((_, k) => !k || rows.some(r => !blank(r[k])));   /* columns empty in every row left out (Release, Made before portal.provenance) */
    sheet[0] = h.filter((_, k) => keep[k]); sheet[1] = rows.map(r => [...r.slice(0, h.length).filter((_, k) => keep[k]), ...r.slice(h.length)]);
    dataSheet($(".bsheet", page), ...sheet); }
  if ($("#bhid")) $("#bhid").onclick = () => { try { localStorage.setItem("hypso.fileshidden", JSON.stringify(!showHid)); } catch { /* private window */ } filesPage(path, word); };
  for (const t of page.querySelectorAll("table.folders")) { const hs = [...(t.tHead?.rows[0]?.cells || [])].map(h => h.textContent.trim()); for (const r of t.tBodies[0]?.rows || []) [...r.cells].forEach((c, i) => { if (hs[i]) c.dataset.l = hs[i]; }); }   // the labels of a row as a card on a phone
  document.title = `${crumbs.at(-1)} - Files - ${SITE}`;
  if ($("#bfind")) $("#bfind").oninput = e => { const at = e.target.selectionStart; filesPage(path, e.target.value); const i = $("#bfind"); i.focus(); i.setSelectionRange(at, at); };
}
// when a file of a capture was made (from portal.provenance, which reads capture.json)
const releaseOf = (c, file) => state.prov.captures[c.name]?.releases?.[file.split("/").pop()] || "";   // "POLYMER 2026.12" (portal.provenance)
const madeOn = (c, file) => (state.prov.captures[c.name]?.files?.[file.split("/").pop()] || "").replace("T", " ").slice(0, 16);
// Management, Accounts: an admin corrects someone's details; a new address is confirmed by its owner (a link is mailed to it)
const userInfoForm = u => { const p = u.profile || {}, admin = u.role === "admin" || permsOf(u).includes("admin");
  return `<details class="sub"><summary>Edit details</summary><form class="userinfo stackform"><div class="fieldgrid two"><label class="wide">E-mail address of the account (${admin ? "recommended" : "needed"}; a new one gets a link to confirm it)<input name="email" type="email" maxlength="254" value="${esc(u.email)}" ${admin ? "" : "required"}></label>${PROFILE_FIELDS.map(([k, t, type, , n]) => `<label>${t}<input name="${k}" type="${type}" maxlength="${n}" value="${esc(p[k])}"></label>`).join("")}<label class="wide">About<textarea name="about" rows="3" maxlength="500">${esc(p.about)}</textarea></label></div><p class="problem" role="alert"></p><div class="row formbtns"><button class="primary">Save details</button></div></form></details>`; };
const wireUserInfo = (form, name, after) => { if (form) onForm(form, async f => { const { email, ...profile } = f, r = await api("admin/user_info", { name, email, profile }); if (r.sent) alert(`A link to confirm ${email} was mailed to it.`); after(); }); };
const PROFILE_FIELDS = [["full_name", "Full name", "text", "name", 100], ["affiliation", "Affiliation", "text", "organization", 150], ["position", "Position", "text", "organization-title", 100], ["contact_email", "Contact e-mail", "email", "email", 254], ["phone", "Phone", "tel", "tel", 40], ["website", "Website", "url", "url", 200]];
// Requests of one kind for who approves them, or an admin: answer new ones, start and follow processing, set a status (admins)
function manageTable(el, list, kind, { again = () => account("answer"), pre = "", jobs = [], toJob = null } = {}) {   /* pre: more on top of the left side bar; jobs: the queue's, a request's own linked (toJob(job)) */
  const u = state.user, approver = u.approves.includes(kind), admin = u.role === "admin";
  const jobOf = r => jobs.find(j => jobRequest(j) === r.id);
  const answer = r => `<form data-answer="${r.id}"><label for="n${r.id}">Note to ${esc(r.user)} (needed to deny)</label><textarea id="n${r.id}" name="note" rows="2" maxlength="500"></textarea>${priorityMenu(r)}${canStart(r) ? `<label for="s${r.id}">When approved</label><select id="s${r.id}" name="start">${STARTS.map(([k, x]) => `<option value="${k}">${x}</option>`).join("")}</select>` : r.kind === "processing" ? `<p class="mute small">Approving does not start it: somebody with that right starts it.</p>` : ""}<p class="problem" role="alert"></p><div class="row" style="justify-content:start"><button name="go" value="yes" class="primary">Approve</button><button name="go" value="no">Deny</button></div></form>`;
  const status = r => `<details class="setstatus"><summary class="small">Set the status by hand (admin)</summary><form class="row save" data-set="${r.id}"><select name="status" aria-label="Status">${["new", "accepted", "queued", "running", "done", "partial", "failed", "rejected"].map(x => `<option ${x === r.status ? "selected" : ""}>${x}</option>`).join("")}</select><input name="note" value="${esc(r.note)}" placeholder="Note to the person" maxlength="500"><button>Save</button><span class="problem" role="alert"></span></form></details>`;
  const every = list.filter(r => r.kind === kind), hiddenN = every.filter(r => r.hidden_staff).length, mine = state.staffShowHidden ? every : every.filter(r => !r.hidden_staff), fresh = mine.filter(r => r.status === "new");
  const actions = r => { const remove = (["queued", "running"].includes(r.status) ? "" : `<button type="button" class="danger" data-remove="${r.id}" title="Delete it for good, for everyone">Delete</button>`) + hideButton(r, "hidden_staff");
    return (r.status === "new" && approver && r.user !== u.name ? answer(r) + `<div class="row startrow">${editButton(r)}${remove}</div>` : startActions(r, editButton(r) + remove)) + (admin ? status(r) : ""); };
  const wire = (t, r) => {
    wireStart(t, r, again); wireHide(t, r, true, again);
    const rm = $("[data-remove]", t); if (rm) rm.onclick = async () => { if (!confirm(`Delete request ${r.id} (${r.kind}, from ${r.user}, ${r.status}) for good?\n\nIt is deleted from every list, also that of ${r.user}. To only take it out of your list, use "Remove from the list".`)) return; try { await api("requests/delete", { id: r.id }); await whoAmI(); again(); } catch (e) { fail(e.message); } };
    const f = $("[data-answer]", t); if (f) f.onsubmit = async e => { e.preventDefault(); const yes = e.submitter.value === "yes"; try { const x = await api("decide", { id: r.id, approve: yes, note: f.note.value, start: f.start?.value }); if (x.told) fail(x.told); await whoAmI(); again(); } catch (err) { $(".problem", f).textContent = err.message; } };
    const h = $("[data-set]", t); if (h) h.onsubmit = async e => { e.preventDefault(); try { await api("admin/decide", { id: r.id, status: h.status.value, note: h.note.value }); await whoAmI(); again(); } catch (err) { $(".problem", h).textContent = err.message; } };
  };
  /* the picked request: one asked for from a capture page, the one picked before, or else the first new one of somebody else */
  if (state.reqOpen && kind === "processing") { state.answerPick = state.reqOpen; state.reqOpen = null; } else if (!mine.some(r => r.id === state.answerPick)) state.answerPick = approver ? fresh.find(r => r.user !== u.name)?.id ?? null : null;
  const hide = hideBar(mine, hiddenN, state.staffShowHidden, "hidden_staff");
  el.innerHTML = `<aside class="procfilters bside">${pre}<h2 class="procfh">Find</h2><div class="breqfind"></div>${hide ? `<h2 class="procfh">Finished requests</h2><div class="bhide">${hide}</div>` : ""}<p class="mute small">${kind === "processing" ? "Processing requests" : "Target requests"} of others that you ${admin ? "manage as an admin" : `approve (${esc(u.approves.join(" and "))})`}. Your own requests are in Basket and requests, My requests.</p></aside>
    <section class="proccenter"><p class="mute small qabout">${mine.length ? `${mine.length} request${mine.length === 1 ? "" : "s"}${fresh.length ? `, ${fresh.length} waiting for an answer` : ""}. Click one to see it and to answer.` : "None."}</p><div class="breqs"></div></section>
    <aside class="procside"><section class="card qpanel" id="anspanel" aria-live="polite"></section></aside>`;
  const panel = $("#anspanel", el);
  const show = r => { state.answerPick = r ? r.id : null;
    if (!r) { panel.innerHTML = `<p class="mute">Click a request to see it and to answer.</p>`; return; }
    panel.innerHTML = `<div class="qphead"><h2>Request ${r.id}</h2><span class="badge st-${esc(r.status)}">${esc(r.status)}</span><span class="grow"></span><button type="button" class="small" data-qclose aria-label="Close the details">×</button></div><p class="small">${r.kind === "target" ? "Target" : "Processing"} from ${esc(r.user)}: ${esc(requestText(r))} <span class="mute">${esc(ago(r.created))}</span></p>${(j => j && toJob ? `<p class="small jobline1">In the queue as <a href="#/queue" data-tojob>the job ${esc(j.dataset)}</a> <span class="badge ${JOB_BADGES[j.status] || ""}">${esc(j.status)}</span></p>` : "")(jobOf(r))}${actions(r)}<div class="reqdetail">${requestDetail(r)}</div>`;
    $("[data-qclose]", panel).onclick = () => { show(null); el.querySelectorAll("tr.reqrow.picked").forEach(t => { t.classList.remove("picked"); t.setAttribute("aria-selected", "false"); }); };
    const tj = $("[data-tojob]", panel); if (tj) tj.onclick = e => { e.preventDefault(); toJob(jobOf(r)); };
    wire(panel, r); };
  requestTable($(".breqs", el), mine, { title: kind === "target" ? "Target requests" : "Processing requests", key: "manage-" + kind, kinds: false, side: $(".breqfind", el), pick: r => show(r), picked: state.answerPick });
  if ($(".bhide", el)) wireHideBar($(".bhide", el), mine, true, again, () => { state.staffShowHidden = !state.staffShowHidden; again(); });
  show(mine.find(r => r.id === state.answerPick));
  const t = state.answerPick && el.querySelector(`tr.reqrow[data-r="${state.answerPick}"]`); if (t) t.scrollIntoView({ block: "nearest" });
}
state.answerPick = null;
// all one's pins and regions of interest: a map to draw and change them, two tables, import and export (Account, Pins and
// regions; also without an account)
// New captures at one's pins and regions (the user, 2026-12-03): processed here (the footprint covers it) and on the HYPSO
// servers, not processed yet (the target within NEWS_KM; their footprints are not known); "new" until marked seen, in this
// browser. From them a draft: an order (the basket) or a processing request, both checked and sent by the person.
const NEWS_KM = 50, seenAt = () => read("placeSeen", {});
state.pickPreset = null;                         // a request draft: the place, and the captures chosen in Capture processing
async function placeNews(box) {
  if (!box || !mine.list.length) { if (box) box.innerHTML = ""; return; }
  let server = []; try { server = await serverCaptures(); } catch { /* not there yet */ }
  if (!state.serverPlaces) state.serverPlaces = await fetch("reports/server_places.json").then(r => r.ok ? r.json() : null).then(x => x?.captures || null).catch(() => null);
  if (!document.body.contains(box)) return;
  const here = c => { const x = state.byName.get(c.name); return x && (!x.satellite || x.satellite === c.sat) ? x : null; }, seen = seenAt();
  const at = (c, p) => { const k = state.serverPlaces?.[c.sat]?.[c.name]; if (!k) return false; const q = [k[1], k[0]]; return (!isPin(p) && inRing(p.geometry.coordinates[0], ...q)) || distanceKm(q, p.geometry) <= NEWS_KM; };
  const rows = mine.list.map(p => {
    const old = new Set(seen[String(p.id)] || []), done = overPlace(p).filter(c => c.processed), raw = server.filter(c => !here(c)?.processed && at(c, p));
    return { p, done, raw, newDone: done.filter(c => !old.has(c.name)), newRaw: raw.filter(c => !old.has(`${c.name} ${c.sat}`)) };
  });
  const any = rows.some(r => r.newDone.length || r.newRaw.length), may = !!(mayRequest() || mayProcess()), mayOrder = state.may === "order";
  /* in the left side bar: one block a place with something new, stacked to fit */
  box.innerHTML = `${any ? `<div class="newslist">${rows.filter(r => r.newDone.length || r.newRaw.length).map(r => `<div class="newsplace" data-pid="${esc(String(r.p.id))}"><p><a href="#/account/places" data-pickplace><b>${esc(r.p.name)}</b></a> <span class="mute small">${esc(SHAPE_WORDS[r.p.shape])}</span></p>
      <p class="small">${r.newDone.length ? `${r.newDone.length} new processed <span class="mute">of ${r.done.length}, newest ${esc(day(r.newDone.reduce((a, c) => c.ms > a.ms ? c : a).time))}</span>` : ""}${r.newDone.length && r.newRaw.length ? "<br>" : ""}${r.newRaw.length ? `${r.newRaw.length} new not processed <span class="mute">of ${r.raw.length}, newest ${esc(r.newRaw[0].time.slice(0, 10))}</span>` : ""}</p>
      <div class="qbtns"><a class="button" href="#/captures?mine=${encodeURIComponent(String(r.p.id))}">Show</a>${r.newDone.length ? `<button type="button" data-draft="order" ${mayOrder ? "" : "disabled title='Downloads need an account that may order'"}>Order draft</button>` : ""}${r.newRaw.length ? `<button type="button" data-draft="request" ${may ? "" : "disabled title='Requests need an account that may request processing'"}>${mayProcess() ? "Processing draft" : "Request draft"}</button>` : ""}<button type="button" data-draft="seen">Mark seen</button></div></div>`).join("")}</div>
      <div class="qbtns"><button type="button" data-draft="allseen">Mark all seen</button></div>` : `<p class="mute small">Nothing new at your ${mine.list.length} pins and regions.</p>`}
    <p class="mute small">Processed: the footprint covers the pin or overlaps the region. Not processed: on the HYPSO servers, the target inside the region or within ${NEWS_KM} km${state.serverPlaces ? "" : "; the places of the servers' captures are not listed yet, so none are found"}. New until marked seen (in this browser). A draft is only a start: you check it and send it.</p>`;
  const mark = list => { const s = seenAt(); for (const r of list) s[String(r.p.id)] = [...new Set([...(s[String(r.p.id)] || []), ...r.done.map(c => c.name), ...r.raw.map(c => `${c.name} ${c.sat}`)])].slice(-5000); try { localStorage.setItem("hypso.placeSeen", JSON.stringify(s)); } catch { /* */ } placeNews(box); };
  box.onclick = e => {
    const pk = e.target.closest("[data-pickplace]"); if (pk) { e.preventDefault(); return box.dispatchEvent(new CustomEvent("pickplace", { detail: pk.closest("[data-pid]").dataset.pid })); }
    const b = e.target.closest("[data-draft]"); if (!b) return; const tr = b.closest("[data-pid]"), r = tr && rows.find(x => String(x.p.id) === tr.dataset.pid);
    if (b.dataset.draft === "allseen") return mark(rows);
    if (!r) return; if (b.dataset.draft === "seen") return mark([r]);
    if (b.dataset.draft === "order") { if (toggleBasket(r.newDone.filter(basketable).map(c => c.name), true)) location.hash = "#/basket"; return; }
    state.pickPreset = { mine: String(r.p.id), keys: r.newRaw.map(c => `${c.name} ${c.sat}`), reason: `New captures at ${r.p.name}.` }; location.hash = "#/request";
  };
}
let minePick = null;                           // the pin or region picked on Pins and regions (its id)
async function minePage(el) {
  const at = location.hash; await loadMine(true); if (location.hash !== at) return;
  const acc = inAccount(), rowId = p => typeof p.id === "number" ? p.id : 1e6 + +String(p.id).slice(1);
  /* laid out like the processing pages: drawing, finding, what is new and import or export on the left; the map in the middle;
     the list of pins and regions on the right, the picked one under it */
  document.title = `Pins and regions - ${SITE}`;
  page.innerHTML = `<div class="procpage qpage ppage"><div class="procbar"><h1>Pins and regions</h1><span class="grow"></span><a class="button" href="#/captures" data-toplaces>Open in Explore</a></div>
    <div class="procgrid"><aside class="procfilters">
      <h2 class="procfh">Draw</h2><div class="qbtns minetools" role="group" aria-label="New"><button type="button" data-new="point">+ Pin</button><button type="button" data-new="box">▭ Rectangle</button><button type="button" data-new="polygon">⬠ Polygon</button></div><p class="mute small">Or a right click on any map, to set a pin.</p>
      <h2 class="procfh">Find</h2><div class="minefind"></div>
      <h2 class="procfh">New captures</h2><div id="minenews"></div>
      <h2 class="procfh">Import and export</h2><div class="qbtns"><label class="button">Import GeoJSON<input type="file" accept=".geojson,.json,application/geo+json,application/json" hidden id="mineimport"></label><button type="button" id="mineexport">Export GeoJSON</button></div><p class="problem" role="alert" id="mineproblem"></p>
      <p class="mute small">${acc ? "Kept in your account (up to 200). A watched pin or region gives you a message in your inbox when a new capture covers it." : `Kept in this browser only (up to ${LOCAL_MOST}).${state.user ? "" : " Signed in, they are kept in your account, follow you to other computers and can be watched."}`} The same are in Explore, side bar, Places, and under Go to on every map.</p></aside>
    <section class="proccenter"><section class="latest pickmap minemap" aria-label="Map of your pins and regions">${mapBox("", [SITES_TOO, false], { selects: "" })}</section></section>
    <aside class="procside"><div id="minelist"></div><section class="card qpanel" id="minepanel" aria-live="polite"></section></aside></div></div>`;
  el = page;
  const problem = t => { $("#mineproblem").textContent = t; };
  $("[data-toplaces]", el).onclick = () => { try { localStorage.setItem("hypso.leftTab", JSON.stringify("places")); } catch { /* */ } };
  $("#mineexport", el).onclick = () => mine.list.length ? saveText("hypso_pins_and_regions.geojson", placesToGeoJSON(mine.list)) : problem("Nothing to export yet.");
  $("#mineimport", el).onchange = async e => {
    const file = e.target.files[0]; e.target.value = ""; if (!file) return;
    try { const got = placesFromGeoJSON(JSON.parse(await file.text())); if (!got.length) throw Error("no points or polygons in this file"); await mineDo("add", { places: got }); problem(""); if (map) fitAll(); }
    catch (x) { problem(`Not imported: ${x.message}`); }
  };
  let map = null;
  const fitAll = () => { const b = new maplibregl.LngLatBounds(); mine.list.forEach(p => b.extend(placeBounds(p))); if (!b.isEmpty()) map.fitBounds(b, { padding: 60, maxZoom: 8 }); };
  const showOn = p => { if (!map) return; isPin(p) ? map.flyTo({ center: p.geometry.coordinates, zoom: Math.max(6, map.getZoom()) }) : map.fitBounds(placeBounds(p), { padding: 60, maxZoom: 10 }); };
  const tables = () => {
    if (!document.body.contains(el)) { mine.after = null; return; }
    const seen = state.captures, newest = l => l.reduce((a, c) => !a || c.ms > a.ms ? c : a, null);
    const rows = mine.list.map(p => { const over = overPlace(p, seen), last = newest(over); return { ...p, pid: p.id, id: rowId(p), over: over.length, last: last ? day(last.time) : "", where: placeWhere(p), kind: SHAPE_WORDS[p.shape], watched: p.watch ? "yes" : "", when: p.changed ? new Date(p.changed * 1000).toISOString().slice(0, 10) : "" }; });
    const columns = [["name", "Name", r => r.name], ["shape", "Kind", r => r.kind], ["where", "Where", r => r.where], ["over", "Captures", r => r.over], ["last", "Newest capture", r => r.last], ...(acc ? [["watched", "Watched", r => r.watched]] : []), ["note", "Note", r => r.note], ["when", "Changed", r => r.when]];
    const detail = r => `<form class="mineedit wide"><div class="row" style="justify-content:start;align-items:end"><label>Name <input name="name" maxlength="80" required value="${esc(r.name)}"></label><label>Colour <input type="color" name="colour" value="${esc(r.colour || MINE_COLOUR)}"></label>${acc ? `<label class="check"><input type="checkbox" name="watch" ${r.watch ? "checked" : ""}> watch: a message when a new capture covers it</label>` : ""}</div><label>Note <textarea name="note" rows="2" maxlength="1000">${esc(r.note || "")}</textarea></label><p class="mute small">${esc(r.where)}${isPin(r) ? "; drag the pin on the map to move it" : ""}</p><div class="row" style="justify-content:start"><button class="primary">Save</button><button type="button" data-show>Show on the map</button>${isPin(r) ? "" : `<button type="button" data-corners>Edit corners</button>`}<a class="button" href="#/captures?show=${encodeURIComponent(r.pid)}" data-toplaces>Open in Explore</a><a class="button" href="#/captures?mine=${encodeURIComponent(r.pid)}">Captures here (${r.over})</a><button type="button" data-del>Delete</button></div><p class="problem small" role="alert"></p></form>`;
    const wire = (t, r) => {
      const f = $("form", t); if (!f) return; const p = mineOf(r.pid);
      f.onsubmit = async e => { e.preventDefault(); try { await mineDo("change", { id: r.pid, name: f.name.value, colour: f.colour.value, note: f.note.value, ...(f.watch ? { watch: f.watch.checked } : {}) }); } catch (x) { $(".problem", f).textContent = x.message; } };
      $("[data-show]", f).onclick = () => showOn(p);
      if ($("[data-corners]", f)) $("[data-corners]", f).onclick = () => { showOn(p); editCorners(map, p); };
      $("[data-del]", f).onclick = async () => { if (confirm(`Delete ${r.name}?`)) { try { await mineDo("delete", { id: r.pid }); } catch (x) { $(".problem", f).textContent = x.message; } } };
    };
    /* one list, pins and regions together; a click picks one: its details under the list, and the map goes to it */
    const panel = $("#minepanel", el), picked = rows.find(r => String(r.pid) === String(minePick));
    const show = (r, go = true) => { minePick = r ? r.pid : null;
      if (!r) { panel.innerHTML = `<p class="mute">${rows.length ? "Click a pin or region for its details." : "None yet: draw one on the left, or import GeoJSON."}</p>`; return; }
      panel.innerHTML = `<div class="qphead"><h2>${esc(r.name)}</h2><span class="badge">${esc(r.kind)}</span><span class="grow"></span><button type="button" class="small" data-qclose aria-label="Close the details">×</button></div><p class="small">${r.over} capture${r.over === 1 ? "" : "s"} here${r.last ? `, the newest ${esc(r.last)}` : ""}.</p>${detail(r)}`;
      $("[data-qclose]", panel).onclick = () => { show(null); el.querySelectorAll("#minelist tr.reqrow.picked").forEach(t => { t.classList.remove("picked"); t.setAttribute("aria-selected", "false"); }); };
      wire(panel, r); panel.querySelectorAll("[data-toplaces]").forEach(a => a.onclick = () => { try { localStorage.setItem("hypso.leftTab", JSON.stringify("places")); } catch { /* */ } });
      if (go) showOn(mineOf(r.pid)); };
    requestTable($("#minelist", el), rows, { kinds: false, status: false, columns, sort: "name", find: "Find by name or note", hide: ["where", "last", "note", "when"], title: "Pins and regions", key: "mine-all", csv: "hypso_pins_and_regions", filters: [["shape", "Kind", r => r.kind]], side: $(".minefind", el), pick: r => show(r), picked: picked ? picked.id : null });
    show(picked, false);
    el.querySelectorAll("[data-toplaces]").forEach(a => a.onclick = () => { try { localStorage.setItem("hypso.leftTab", JSON.stringify("places")); } catch { /* */ } });
  };
  $("#minenews", el).addEventListener("pickplace", e => { minePick = e.detail; tables(); const p = mineOf(e.detail); if (p) showOn(p); });
  mine.after = () => { tables(); placeNews($("#minenews", el)); }; tables(); placeNews($("#minenews", el));
  map = makeMap($(".minemap .map", el), { globe: read("globe", true) }); await ready(map); if (!document.body.contains(map.getContainer())) return;
  wireBase(map); wireShow($(".minemap", el), null, () => map); wireGoto($(".minemap", el), map); showSites(map); wireGlobe($("#lglobe"), () => map);
  el.querySelectorAll(".minetools [data-new]").forEach(b => b.onclick = () => drawNew(map, b.dataset.new)); fitAll();
}
async function favouritesPage() {               // the captures one keeps a heart on (64)
  await loadRates();
  location.replace(favSet() ? `#/captures?set=${favSet().id}` : "#/captures?fav=1");     /* in Explore: signed in, the dataset Favourites; else the hearts kept in this browser */
}
// the person's pages (the user menu, in this order): Basket and requests (#/basket); Pins and regions; Answer requests (who
// approves); My account: Usage, Profile, Account settings; Administration (admins)
const ACCOUNT_TABS = [["usage", "Usage"], ["profile", "Profile"], ["settings", "Account settings"]];
const manages = u => ["processing", "target"].filter(k => u.role === "admin" || u.approves.includes(k));
async function account(tab = "profile") {
  if (!state.user) return signIn();
  const u = state.user;
  if (tab === "orders") return location.replace("#/basket");
  if (tab === "requests") return location.replace(manages(u).length && u.decide ? (manages(u).includes("processing") ? "#/queue" : "#/account/answer") : "#/basket?requests");   // the old page of both
  if (tab === "answer" && !manages(u).length) return location.replace("#/basket?requests");
  const tabs = ACCOUNT_TABS, own = tab === "places" || tab === "answer"; if (!own && !tabs.some(t => t[0] === tab)) tab = "profile";
  const at = location.hash, [me, decide] = await Promise.all([api("profile"), tab === "answer" ? api("decide") : []]);
  if (location.hash !== at) return;
  const p = me.profile;
  if (own) {
    const title = tab === "places" ? "Pins and regions" : "Answer requests"; document.title = `${title} - ${SITE}`;
    page.innerHTML = `<div class="home account wideinfo"><h1>${title}</h1><div id="acc"></div></div>`; const el = $("#acc");
    if (tab === "places") return minePage(el);
    /* target requests only: the processing requests are answered on the Processing queue page (its tab Requests) */
    if (!manages(u).includes("target")) return location.replace("#/queue");
    const waiting = decide.filter(r => r.kind === "target" && r.status === "new").length; document.title = `Target requests - ${SITE}`;
    page.innerHTML = `<div class="procpage qpage apage" data-tab="target"><div class="procbar"><h1>Target requests</h1>${waiting ? `<span class="badge bell">${waiting} new</span>` : ""}<span class="grow"></span>${manages(u).includes("processing") ? `<a class="button" href="#/queue">Processing requests</a>` : ""}<a class="button" href="#/basket?requests">My requests</a></div><div class="procgrid" id="answers"></div></div>`;
    manageTable($("#answers"), decide, "target");
    return;
  }
  page.innerHTML = `<div class="home account wideinfo"><div class="row"><div><h1>${esc(p.full_name || u.name)}</h1><p class="mute">${p.full_name ? `${esc(u.name)}, ` : ""}${esc(kindOf(u))}${u.approves.length ? `, approves ${esc(u.approves.join(" and "))} requests` : ""}${p.affiliation ? ` | ${esc(p.affiliation)}` : ""}</p></div>${u.role === "admin" ? `<a class="button primary" href="#/admin">Administration</a>` : ""}</div>
    <nav class="tabs" aria-label="Your account">${tabs.map(([k, t]) => `<a href="#/account/${k}" ${k === tab ? 'aria-current="page"' : ""}>${t}</a>`).join("")}</nav><div id="acc"></div></div>`;
  document.title = `${tabs.find(t => t[0] === tab)[1]} - ${SITE}`;
  const el = $("#acc"), said = (f, text) => { const p = $(".problem", f); if (!p) return; p.textContent = ""; let ok = $(".saidok", f); if (!ok) { ok = document.createElement("p"); ok.className = "saidok"; ok.setAttribute("role", "status"); p.after(ok); } ok.textContent = text; };
  if (tab === "usage") {
    await usageTab(el);
  } else if (tab === "profile") {
    el.innerHTML = `<p class="mute">All optional. Shown to admins, and to the people who decide on your requests.</p><form id="prof">${PROFILE_FIELDS.map(([k, t, type, auto, n]) => `<label for="p-${k}">${t}</label><input id="p-${k}" name="${k}" type="${type}" autocomplete="${auto}" maxlength="${n}" value="${esc(p[k])}">`).join("")}<label for="p-about">About you and your use of the data</label><textarea id="p-about" name="about" rows="4" maxlength="500">${esc(p.about)}</textarea><p class="problem" role="status"></p><button class="primary">Save profile</button></form>`;
    onForm($("#prof"), async f => { await api("profile", f); const form = $("#prof"); await account("profile"); said($("#prof") || form, "Saved."); });
  } else {
    const s = me.settings;
    el.innerHTML = `<h2>Sign-in</h2><p>Name: <b>${esc(u.name)}</b>. Account made ${esc(new Date(me.created * 1000).toISOString().slice(0, 10))}.</p>
      ${state.demo ? "<p class='mute'>The demo has no passwords.</p>" : me.email_login ? `<p class="mute">You sign in with a link mailed to <b>${esc(me.email_login)}</b>; there is no password.</p>` : `<form id="pw"><label for="old">Old password</label><input id="old" name="old" type="password" autocomplete="current-password" required><label for="new">New password (10 characters or more)</label><input id="new" name="new" type="password" autocomplete="new-password" minlength="10" maxlength="200" required><p class="problem" role="status"></p><button>Change password</button></form>`}
      <h2>Permissions</h2>${myPermissions(u)}
      <h2>E-mail</h2><form id="mail"><label for="email">E-mail address (${u.role === "admin" ? "recommended: an admin may go without, but should have one" : "needed"}; seen by you and the admins)</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" value="${esc(s.email)}" ${me.email_login ? "readonly" : ""} ${u.role === "admin" ? "" : "required"}>${s.email ? `<p class="small">${s.email_verified ? "✓ Confirmed." : `Not confirmed yet: open the link sent to it. <button type="button" class="small" id="resend">Send the link again</button>`}</p>` : ""}<label class="check"><input type="checkbox" name="email_notices" value="1" ${s.email_notices ? "checked" : ""}> Send me news by e-mail too</label><fieldset class="topics"><legend class="small">By e-mail, about</legend>${(me.topics || []).map(x => `<label class="check"><input type="checkbox" data-topic="${esc(x.key)}" ${(s.topics || {})[x.key] === false ? "" : "checked"}> ${esc(x.label)}</label>`).join("")}</fieldset><p class="mute small">${state.mail ? "News always come to the <a href=\"#/inbox\">Inbox</a>; by e-mail too once the address is confirmed. A new address gets a link to confirm it." : "The portal does not send e-mail yet: news come to the <a href=\"#/inbox\">Inbox</a>. Your choice is kept for when it does."}</p><p class="problem" role="status"></p><button>Save</button></form>
      <h2>Sessions</h2><p>${me.sessions} session${me.sessions === 1 ? "" : "s"} signed in.</p><div class="row" style="justify-content:start"><button id="out">Sign out</button><button id="all">Sign out everywhere</button></div>
      <h2>My data</h2><p><button id="mine">Download everything kept about me</button> <a href="#/privacy">Privacy</a></p>
      ${u.role === "admin" ? "<p class='mute'>Admins cannot delete their own account: another admin removes it, or takes the admin permission away first.</p>" : `<details class="fold"><summary><h2>Delete my account</h2></summary><form id="gone"><p>Deletes your profile, settings, orders, requests and messages. It cannot be undone.</p>${state.demo || me.email_login ? "" : `<label for="gpw">Password</label><input id="gpw" name="password" type="password" autocomplete="current-password" required>`}<p class="problem" role="alert"></p><button>Delete my account</button></form></details>`}`;
    if ($("#pw")) onForm($("#pw"), async f => { await api("password", f); $("#pw").reset(); said($("#pw"), "Changed. Other sessions were signed out."); });
    onForm($("#mail"), async f => { const topics = Object.fromEntries([...document.querySelectorAll("#mail [data-topic]")].map(i => [i.dataset.topic, i.checked])), r = await api("settings", { email: f.email, email_notices: !!f.email_notices, topics }); await whoAmI(); await account("settings"); said($("#mail"), r.sent ? "Saved. A link to confirm the address is on its way." : "Saved."); });
    if ($("#resend")) $("#resend").onclick = async e => { e.target.disabled = true; try { const r = await api("settings", { email: s.email, email_notices: !!s.email_notices, resend: true }); said($("#mail"), r.sent ? "Sent." : "Not sent: please try again later."); } catch (err) { said($("#mail"), err.message); } };
    const left = async () => { await whoAmI(); if (state.required) return location.reload(); location.hash = "#/"; }, leave = async everywhere => { await api("logout", { everywhere }); left(); };
    $("#out").onclick = () => leave(false); $("#all").onclick = () => leave(true);
    $("#mine").onclick = async () => saveText(`hypso_portal_${u.name}_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await api("my_data"), null, 1));
    if ($("#gone")) onForm($("#gone"), async f => { if (!confirm("Delete your account and everything in it?")) return; await api("delete_me", f); left(); });
  }
}

// ---------------------------------------------------------------- about (with the information), contact, cite: the same everywhere; only Cite
// is also specific to a capture (or a dataset) when opened from one
const ext = (u, t) => `<a href="${u}" target="_blank" rel="noopener">${t}</a>`;
const INFO = [["about", "About"], ["contact", "Contact"], ["cite", "Cite"], ["privacy", "Privacy"]];
const infoPage = (id, body) => { page.innerHTML = `<div class="home info"><nav class="tabs" aria-label="About this portal">${INFO.map(([k, t]) => `<a href="#/${k}" ${k === id ? 'aria-current="page"' : ""}>${t}</a>`).join("")}</nav><h1>${INFO.find(x => x[0] === id)[1]}</h1>${body}</div>`; document.title = `${INFO.find(x => x[0] === id)[1]} - ${SITE}`; };
const INFORMATION = `<h2>Product levels</h2>${table([["L1A", "Raw sensor counts"], ["L1B", "Calibrated radiance"], ["L1C", "Top-of-atmosphere reflectance, georeferenced"], ["L2A", "After atmospheric correction: remote-sensing reflectance (RRS) or surface reflectance (RHOS), and the intermediate results (AUX)"], ["L2B", "Derived: chlorophyll-a and suspended matter (BGC), inherent optical properties (IOP)"]], ["Level", "Content"])}
    <h2>Atmospheric correction</h2>${table([["OC-SMART", "RRS, BGC, IOP, AUX", "Made from calibration release V3.1v2spec (file label v31v2spec), which its networks need"], ["MACHI", "RHOS", "Calibration release of the main L1C"], ["DPS", "RHOS", "Calibration release of the main L1C"]], ["Method", "Products", "Calibration"])}
    <h2>Masks</h2><p>Land, cloud, saturated and corrupted pixels are flagged (<code>pixel_flags</code>); Level 2 is masked where land, saturated or corrupted. Corrupted lines are found from the correlation of neighbouring bands; from shortly before the first bad line to the end of the capture everything is masked. The pictures (RGB) are not masked.</p>
    <h2>File names</h2><p><code>HYPSO2_HSI.20260825T153759.mvco.L2A.RRS.ocsmart.nc</code>: satellite and instrument, time (UTC), target, level, product, method. A label such as <code>.v31v2spec</code> is another calibration release than the main one. Files are NetCDF-4.</p>
    <h2>Quality of a capture</h2><p>In the quick facts every pixel is counted once: corrupted, else cloud, else land, else saturated, else water (no flag set). The scene is rated by water among what is not land: excellent above 70%, good above 40%. Derived quantities are medians of the valid pixels and are not validated.</p>
    <h2>Places and times</h2><p>A capture of a matchup site has that site's name; other names come from Nominatim (© OpenStreetMap contributors) for the point the satellite aimed at: "Near" within 60 km, "Off" farther out. Local time is the clock time at the centre of the capture. Georeferencing called "direct" can be kilometres off.</p>
    <h2>Data policy</h2><p>Open access for scientific and educational use. Please <a href="#/cite">cite</a> the data.</p>`;   // product levels, methods, masks, ...: part of About
const PAGES = {
  privacy: () => state.demo ? `<p>This is a static copy of the portal. Its accounts are simulated: made-up people, no passwords, and what you enter stays in this browser (Reset at the bottom deletes it). It sets no cookies and sends nothing. Choices such as the colours or the last view are kept in your browser only. If you choose another base map than the plain one, your browser loads its tiles from OpenStreetMap, OpenTopoMap or NASA, who then see your address; if you switch on the radio of the gallery, it connects to Radio Browser and to the station. The web server that holds this copy may keep its usual logs.</p>` : `<p class="mute">Draft of 2026-12-01, describing what the portal does technically. To be reviewed by NTNU before the portal is opened to others.</p>
    <p>You can look at the portal without an account, unless it is set to require one. The portal has no advertising, no analytics and no tracking, and shows no content of third parties except base maps of others if you choose one.</p>
    <h2>Who is responsible</h2><p>${CONTACT} (<a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>), who runs this portal. See <a href="#/contact">Contact</a>.</p>
    <h2>What is kept when you only look</h2><p>On the server: nothing about you. The portal's own server writes no access log. A web server in front of it may keep one, under the rules of who runs it.</p>
    <p>In your browser (local storage, never sent to the server): your order, and settings such as colour mode, map and globe, side bars, columns and gallery. Delete them in your browser's settings.</p>
    <h2>What is kept with an account</h2>${table([
      ["Name, kind of account (user or admin) and permissions", "To sign you in", "Until the account is removed"],
      ["Profile, all optional: full name, affiliation, position, contact e-mail, phone, website, about", "Shown to the admins and to the approvers of your requests, so that they know who asks", "Until you change it or the account is removed"],
      ["E-mail address in the settings: needed for every account (an admin's may go without, but normally has one)", "Seen by you and the admins. Used for the links to sign up and to choose a new password, for the mails you ask for with a request, and for notices if you switch them on", "Until you delete it or the account is removed"],
      ["Password", "Only a one-way hash (scrypt); nobody can read it", "Until changed or the account is removed"],
      ["Times the account was made, last signed in, last used and last ordered", "Management of accounts", "Until the account is removed"],
      ["Session", "To keep you signed in, as a hash of the cookie", "30 days, or until you sign out"],
      ["Last order", "Its time and a checksum, for the limits on orders", "Until the next order or the account is removed"],
      ["Request for an account: full name, affiliation, e-mail, wished name and permissions, reason", "Seen by the admins, to answer it. For the limit on such requests, your network address is kept in memory for an hour when the portal is reached directly", "Until answered, at most 90 days; with an account, name, affiliation and e-mail go into your profile"],
      ["Saved orders", "Only you see them in the portal", "Until you delete them or the account is removed"],
      ["Requests (captures or target, dates, your reason, the answer)", "Seen by the portal's admins and by the approvers of such requests; the answer carries the name of who gave it", "Until you withdraw an open one or the account is removed"],
      ["Datasets you make", "Seen by you, whom you share them with, or everyone if published, with your account name", "Until you delete them or the account is removed"],
      ["Messages in the inbox", "To tell you about requests", "Read ones for 180 days, at most 300; until deleted or the account is removed"],
      ["What people do with an account: signing in (also failed) and out, orders, requests, datasets, changes of profile and settings, with time and name. Not which files are downloaded, and never what was written", "Seen by the admins, to find out what went wrong and against misuse. Admins can switch it off", "As set by the admins (180 days at first), or until the account is removed"],
      ["Keys of download scripts, as a hash, with the captures they are for", "So that a script can download for you", "7 days"],
      ["What admins and approvers do (time, their name, action, account or request concerned)", "Accountability", "As set by the admins (at first kept), also after an account is removed"]], ["What", "Why", "How long"])}
    <p>Wrong passwords are counted per name, and per network address when the portal is reached directly, for 15 minutes in memory, to slow down guessing. They are not stored.</p>
    <h2>Kept in this browser</h2><p>Choices of display (maps, columns, views, colours), the order being put together and your pins (when not signed in) are kept in this browser only (local storage), never sent. <button type="button" data-resetall class="small">Reset all display choices</button> <span class="mute small" id="resetsaid"></span></p><h2>Cookies</h2><p>One, <code>session</code>, set when you sign in and needed to stay signed in. It cannot be read by scripts and is not sent to other sites. Without an account there are no cookies.</p>
    <h2>Other services</h2><ul><li>Base maps (the plain one at first, which comes from this server): if you choose another, your browser loads its tiles from OpenStreetMap (${ext("https://osmfoundation.org/wiki/Privacy_Policy", "policy")}), OpenTopoMap (${ext("https://opentopomap.org/about", "about")}) or NASA GIBS (${ext("https://www.nasa.gov/privacy/", "policy")}), who see your network address. The choice is remembered. With hillshade or terrain in 3D on (View, Map; off unless you turn them on), your browser loads the heights of the ground from Amazon Web Services (AWS Terrain Tiles, ${ext("https://aws.amazon.com/privacy/", "policy")}), who see your network address too. City lights on the night side (when it is shown over the Blue Marble base map) come from NASA GIBS too.</li><li>Radio in the gallery and the satellite view (off unless you choose it in the gallery's settings: left side bar, View): your browser then asks Radio Browser (${ext("https://www.radio-browser.info/", "radio-browser.info")}) for stations, sending the position of the capture shown (Local) or the name you search for, and plays the station from its own server; both see your network address. The choice is remembered.</li><li>Place names: the portal's server asks Nominatim (OpenStreetMap) for names of places, sending only coordinates of captures, nothing about visitors.</li><li>Everything else (pages, maps, fonts, scripts) comes from this server.</li></ul>
    <h2>Who sees it, and your rights</h2><p>Data of accounts are seen by the portal's admins, requests also by the approvers, and nothing is given to others. In your account you can see, correct and download what is kept about you, and delete the account (admins: ask another admin). You can also ask ${CONTACT}, and you can complain to the Norwegian Data Protection Authority (${ext("https://www.datatilsynet.no/en/", "Datatilsynet")}). An admin can remove your account with everything in it, too.</p>
    <h2>Please do not</h2><p>write personal or confidential details into requests: they are read by the people who run the portal.</p>`,
  about: () => `<p class="llmnote" id="llm"><b>LLM disclaimer: this website was created using an LLM.</b> Its code and texts were written with large language models (Claude, by Anthropic, and models on ${ext("https://www.hpc.ntnu.no/idun/documentation/ai-coding-assistant-and-large-language-models-llms-on-idun/#ib-toc-anchor-18", "NTNU's LLM API server on IDUN")}) and have not been reviewed line by line. Check anything that matters before you rely on it.</p>${DATA_NOTE}<p>${viewOnly ? "HYPSO Viewer, a view-only copy of the HYPSO Data Portal," : "The HYPSO Data Portal"} shows the captures of the HYPSO satellites and lets you search, view, compare and download them: ${state.captures.length} captures, ${state.captures.filter(c => c.processed).length} processed, ${state.datasets.length} datasets.</p>
    <p>HYPSO-1 and HYPSO-2 are Norwegian small satellites of the ${LAB} at the ${INSTITUTION} (NTNU). Their hyperspectral imager (HSI) records about 120 bands from visible to near-infrared light, for research on ocean colour, water quality and coastal waters.</p>
    <h2>What is here</h2><ul><li>${`<a href="#/captures">Explore</a>`}: all captures on a map or globe, by place, date, cloud, level and site</li><li>${`<a href="#/datasets">Datasets</a>`}: captures grouped for a purpose, with their results</li><li>A page per capture: map, quick facts, every product, its quality, geometry, provenance and downloads</li><li>${`<a href="#/about">Below</a>`}: product levels, methods, masks, file names and the data policy</li></ul>
    ${INFORMATION}
    ${SECURITY()}
    <h2>Links</h2><ul><li>${ext(HOME, "HYPSO website")}</li><li>${ext("https://www.ntnu.edu/smallsat", LAB)}</li><li>${ext("https://github.com/NTNU-SmallSat-Lab/hypso-package", "hypso-package")}, the processing software</li><li>${ext(REPOSITORY, "hypso-portal")}, the code of this website</li><li>Contact: ${CONTACT}, <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a></li></ul>
    <h2>Credits</h2><ul><li>Written with large language models: Claude (Anthropic) and ${ext("https://www.hpc.ntnu.no/idun/documentation/ai-coding-assistant-and-large-language-models-llms-on-idun/#ib-toc-anchor-18", "NTNU's LLM API server")} on ${ext("https://www.hpc.ntnu.no/idun/", "IDUN")}, NTNU's high-performance computing cluster: M. Själander, M. Jahre, G. Tufte and N. Reissmann (2019), <i>EPIC: An Energy-Efficient, High-Performance GPGPU Computing Research Infrastructure</i>, ${ext("https://arxiv.org/abs/1912.05848", "arXiv:1912.05848")}</li><li>Maps drawn with ${ext("https://maplibre.org/", "MapLibre GL JS")} (BSD 3-Clause licence)</li><li>Coastlines, countries and map labels: ${ext("https://www.naturalearthdata.com/", "Natural Earth")}, read with ${ext("https://github.com/topojson/topojson-client", "topojson-client")}</li><li>Place names: © ${ext("https://www.openstreetmap.org/copyright", "OpenStreetMap contributors")}, looked up with ${ext("https://nominatim.org/", "Nominatim")}</li><li>Other base maps, when chosen: ${ext("https://www.openstreetmap.org/copyright", "OpenStreetMap")}, ${ext("https://opentopomap.org/about", "OpenTopoMap")} and ${ext("https://earthdata.nasa.gov/gibs", "NASA GIBS")} (Blue Marble; Black Marble city lights)</li><li>Hillshade and terrain, when on: ${ext("https://registry.opendata.aws/terrain-tiles/", "AWS Terrain Tiles")} (from SRTM, GMTED2010 and ETOPO1)</li><li>Local times: ${ext("https://github.com/darkskyapp/tz-lookup-oss", "tz-lookup")}</li><li>Radio in the gallery and the satellite view: ${ext("https://www.radio-browser.info/", "Radio Browser")}, a community directory of radio stations; each station streams from its own server</li></ul>`,
  contact: () => `<h2>This portal</h2><p>${CONTACT}, who made and runs this portal: <a href="mailto:${CONTACT_EMAIL}">${CONTACT_EMAIL}</a>.</p><p>For questions about the data, and for collaboration, please contact the ${LAB}; from a capture, give its granule name.</p>
    <h2>Data provider</h2><p>${LAB}<br>${INSTITUTION} (NTNU)<br>Trondheim, Norway</p><ul><li>${ext(HOME, "HYPSO website")}</li><li>${ext("https://www.ntnu.edu/smallsat", LAB)}</li><li>${ext("https://www.ntnu.edu/", "NTNU")}</li></ul>
    <h2>Problems with the software</h2><p>${ext("https://github.com/NTNU-SmallSat-Lab/hypso-package/issues", "hypso-package on GitHub")} (processing), ${ext(REPOSITORY + "/issues", "hypso-portal on GitHub")} (this website)</p>`,
  cite: () => `<p>For one capture, open it and choose Cite there: it names the capture, its time and place. Generally:</p>${citations({ key: "hypso_data_portal", title: "HYPSO hyperspectral data", year: new Date().getUTCFullYear(), sat: "HYPSO-1 and HYPSO-2", when: "", note: "Accessed " + new Date().toISOString().slice(0, 10) })}`,
};
// About: how accounts and passwords are kept safe (portal/web/accounts.py, serve.py, common/security.py); keep in step with them
const SECURITY = () => state.demo || viewOnly ? "" : `<h2 id="security">Security and your account</h2>
    ${location.protocol === "http:" && !["localhost", "127.0.0.1"].includes(location.hostname) ? `<p class="hidnote"><b>This connection is not encrypted yet</b> (http, not https): what you type, your password too, crosses the network readable. Please use a password you use nowhere else. The portal gets an encrypted address when it moves to a server of the university.</p>` : ""}
    <ul><li><b>Accounts.</b> There are two kinds: users and admins. What a user may do (look, download, order, request, make datasets, and more) is set permission by permission by an admin. An account is made by an admin's invitation, by a request that an admin approves, or, where it is switched on, by a sign-in link mailed to an address of the institution. User accounts run out after a time the admins set (a year at first); you are told two weeks before, and an admin can extend them.</li>
    <li><b>Your password is yours.</b> You choose it yourself, on the page of a one-time link (it works once, for 7 days). Nobody else ever sees it: it is never mailed, never written to a log, and the admins cannot read or set it. 10 to 200 characters; a long phrase is best.</li>
    <li><b>How it is kept.</b> Only a hash: scrypt (deliberately slow and memory-hungry, N = 32768, r = 8, p = 1) with a random salt for each password, so it cannot be turned back into the password, and two same passwords look different. A check takes as long for a name that does not exist.</li>
    <li><b>Forgotten or reset.</b> A link to choose a new one goes to your confirmed e-mail address and works once, for 2 hours. An admin can only clear a password (for example after a leak): it then stops working, you are signed out everywhere, and you get a link to choose a new one.</li>
    <li><b>Signing in.</b> A random 256-bit token in a cookie that the page's scripts cannot read (HttpOnly) and that other sites cannot send along (SameSite=Strict); the portal keeps only a hash of it. It lasts 30 days or until you sign out. A new password, a reset, a disabled or expired account end every sign-in at once. Five wrong passwords for a name (or 20 from one network address) in 15 minutes pause signing in.</li>
    <li><b>Links by e-mail.</b> Each works once and for a short time (sign-in 30 minutes, new password 2 hours, confirming an address 2 days, invitation 7 days); only their hashes are kept.</li>
    <li><b>Download scripts</b> carry a key that is shown once, kept only as a hash and works for 7 days.</li>
    <li><b>The site.</b> Changes are taken only from this site's own pages (checked origin, JSON only); a content security policy allows no scripts but the portal's own, and the pages cannot be put inside another site. The accounts database can be read only by the account the portal runs under, and is never served.</li>
    <li><b>Not yet:</b> a second factor (a code from an app). What is kept about you, and for how long: <a href="#/privacy">Privacy</a>.</li></ul>`;
function citations({ key, title, year, sat, when, note, link = HOME }) {
  const tex = v => String(v).replace(/[&%$#_{}]/g, "\\$&");
  const list = [["BibTeX", `@misc{${key},\n  title = {${tex(title)}},\n  author = {{${INSTITUTION}}},\n  year = {${year}},\n  publisher = {${LAB}},\n  howpublished = {Dataset},\n  url = {${link}},\n  note = {${tex(note)}}\n}`],
    ["APA", `${INSTITUTION}. (${year}). ${title} [Data set]. ${LAB}. ${link}`], ["Chicago", `${INSTITUTION}. "${title}." ${LAB}, ${when || year}. ${link}.`], ["IEEE", `${INSTITUTION}, "${title}," ${LAB}, ${when || year}. [Online]. Available: ${link}`], ["Plain text", `${title}. ${sat} hyperspectral imager, ${LAB}, ${INSTITUTION}. ${when ? when + ". " : ""}${link}`]];
  return list.map(([t, text]) => `<div class="row"><h3>${t}</h3><button type="button" data-copy>Copy</button></div><pre>${esc(text)}</pre>`).join("") + `<h3>Acknowledgement</h3><pre>${esc(`This research used data from ${sat}, provided by the ${LAB} at the ${INSTITUTION} (NTNU).`)}</pre>`;
}
function wireCopy(el) { el.querySelectorAll("[data-copy]").forEach(b => b.onclick = async () => { try { await navigator.clipboard.writeText(b.parentElement.nextElementSibling.textContent); b.textContent = "Copied"; } catch { const r = document.createRange(); r.selectNodeContents(b.parentElement.nextElementSibling); getSelection().removeAllRanges(); getSelection().addRange(r); b.textContent = "Selected"; } setTimeout(() => { b.textContent = "Copy"; }, 1500); }); }
// the address of a page of this portal, for citations (the HYPSO home page when the portal runs on this machine only)
const portalLink = hash => ["localhost", "127.0.0.1", "::1", ""].includes(location.hostname) || state.demo ? HOME : `${location.origin}${location.pathname}${hash}`;
function datasetCite(d) {                       // a catalog dataset: made from its title, captures, dates and profile
  const caps = state.captures.filter(c => c.datasets.some(x => x.dataset === d.name)), sats = [...new Set(caps.map(c => c.satellite).filter(Boolean))].sort();
  const sat = sats.length ? sats.join(" and ") : "HYPSO", span = d.first ? (day(d.first) === day(d.last) ? day(d.first) : `${day(d.first)} to ${day(d.last)}`) : "";
  const note = `${d.captures} captures${span ? ", " + span : ""}${d.matchups ? `, ${d.matchups} matchups` : ""}; processing profile ${d.profile || "unknown"}. ${d.description || ""} Accessed ${new Date().toISOString().slice(0, 10)}.`;
  return `<p>This dataset, as it is today (datasets grow: the note gives its size and the day you looked):</p>${citations({ key: "hypso_" + d.name.replace(/[^A-Za-z0-9]+/g, "_"), title: `${d.title}: ${sat} hyperspectral dataset`, year: d.last ? new Date(d.last).getUTCFullYear() : new Date().getUTCFullYear(), sat, when: span, note, link: portalLink(`#/datasets/${encodeURIComponent(d.name)}`) })}<p><a href="#/datasets/${encodeURIComponent(d.name)}">Open the dataset</a> · <a href="#/cite">Citing HYPSO data in general</a></p>`;
}
function setCite(x, caps) {                     // a dataset made by someone in the portal: the captures they chose
  const ms = caps.filter(c => c.ms).map(c => c.ms), sats = [...new Set(caps.map(c => c.satellite).filter(Boolean))].sort(), sat = sats.length ? sats.join(" and ") : "HYPSO";
  const span = ms.length ? [Math.min(...ms), Math.max(...ms)].map(t => new Date(t).toISOString().slice(0, 10)).filter((v, i, a) => a.indexOf(v) === i).join(" to ") : "";
  return citations({ key: "hypso_set_" + x.id, title: `${x.name}: ${sat} hyperspectral captures`, year: ms.length ? new Date(Math.max(...ms)).getUTCFullYear() : new Date().getUTCFullYear(), sat, when: span,
    note: `${caps.length} captures${span ? ", " + span : ""}, chosen by ${x.mine ? state.user?.name || "me" : x.owner}. Accessed ${new Date().toISOString().slice(0, 10)}.`, link: portalLink(`#/sets/${x.id}`) });
}
function captureCite(c, dataset) {
  const products = c.processed ? [...new Set(filesOf(c, dataset).filter(p => p.level).map(p => [p.level, p.grp, METHODS[p.method] || p.method].filter(Boolean).join(" ")))].sort().join(", ") : "", at = c.lat == null ? "" : ` Centre ${Math.abs(c.lat).toFixed(3)}°${c.lat < 0 ? "S" : "N"}, ${Math.abs(c.lon).toFixed(3)}°${c.lon < 0 ? "W" : "E"}.`;
  return `<p>This capture:</p>${citations({ key: c.name.replace(/[^A-Za-z0-9]+/g, "_"), title: `${c.satellite || "HYPSO"} hyperspectral capture ${c.name}, ${place(c)}`, year: new Date(c.ms).getUTCFullYear(), sat: c.satellite || "HYPSO", when: stamp(c), note: `Acquired ${stamp(c)}.${at}${products ? " Products: " + products + "." : ""}` })}<p><a href="#/cite">Citing HYPSO data in general</a></p>`;
}

// ---------------------------------------------------------------- home and datasets
const ICONS = {                               // line drawings on a 24 x 24 grid
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c3 2.6 4.2 5.6 4.2 9S15 18.4 12 21c-3-2.6-4.2-5.6-4.2-9S9 5.6 12 3z"/>',
  list: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 9.3h18M3 14.7h18M9 4v16"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5c1-4 4-6 7.5-6s6.500 2 7.500 6"/>',
  mail: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3.5 7 8.5 6 8.500-6"/>',
  layers: '<path d="M12 3 3 8l9 5 9-5-9-5z"/><path d="m3 12.2 9 5 9-5M3 16.4l9 5 9-5"/>',
  target: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 1.5v5M12 17.5v5M1.5 12h5M17.5 12h5"/>',
  process: '<path d="M4 7h9M18 7h2M4 12h2M11 12h9M4 17h7M16 17h4"/><circle cx="15.5" cy="7" r="2.3"/><circle cx="8.5" cy="12" r="2.3"/><circle cx="13.5" cy="17" r="2.3"/>',
  dice: '<rect x="3.5" y="3.5" width="17" height="17" rx="3"/><circle cx="8.3" cy="8.3" r="1.2"/><circle cx="15.7" cy="8.3" r="1.2"/><circle cx="12" cy="12" r="1.2"/><circle cx="8.3" cy="15.7" r="1.2"/><circle cx="15.7" cy="15.7" r="1.2"/>',
  play: '<rect x="2.5" y="4.5" width="19" height="15" rx="2"/><path d="m10 9 5.5 3-5.5 3z"/>',
  new: '<rect x="3" y="4.5" width="18" height="15" rx="2"/><path d="m3.5 17 5-5 4 4 3-3 5 4.5"/><circle cx="15.8" cy="9" r="1.7"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[name]}</svg>`;
const shuffled = list => { const a = [...list]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const tileLink = c => `<a class="thumb" href="#/captures/${encodeURIComponent(c.name)}"><div class="pic">${thumb(c)}</div><span><span class="t">${esc(place(c))}</span><span class="w">${esc(stamp(c))}</span><small class="mute">${esc(c.name)}</small>${tags(c)}</span></a>`;
// the newest captures on a map on the home page, one after the other
const FRONT_SECONDS = 9;
async function frontMap(every, changed) {
  // the newest ones that have what is to be shown; the RGB when none has
  const having = k => every.filter(c => hasPicture(c, k)).slice(0, 12); let key = having(productNow()).length ? productNow() : "l1c", list = having(key);
  const box = $(".latest"), calm = matchMedia("(prefers-reduced-motion: reduce)").matches; if (!list.length) { box.hidden = true; return; }
  let at = 0, timer = null, playing = !calm, turn = 0, globe = read("globe", true), over = null;
  const map = makeMap($(".map", box), { globe, day: true }); map.scrollZoom.disable(); map.keyboard.disable(); map.touchZoomRotate.disableRotation();
  const bar = $(".gbar i", box), caption = c => { const a = $("#lcap"); a.href = `#/captures/${encodeURIComponent(c.name)}`; a.innerHTML = `<span class="l"><b>${esc(place(c))}</b><span>${esc(stamp(c))}</span></span><span class="r"><small>${at ? `${at + 1} of the ${list.length} newest` : "Most recent capture"}</small>${tags(c)}</span>`; a.title = [c.name, latlon(c)].filter(Boolean).join(", "); };
  const wait = () => { clearTimeout(timer); bar.style.transition = "none"; bar.style.width = "0"; if (!playing || list.length < 2) return; void bar.offsetWidth; bar.style.transition = `width ${FRONT_SECONDS}s linear`; bar.style.width = "100%"; timer = setTimeout(() => go(1), FRONT_SECONDS * 1000); };
  function show(first) {
    map.resize(); const c = list[at], n = ++turn, pad = { top: 24, bottom: 105, left: 24, right: 24 }, b = bounds([c]), next = list[(at + 1) % list.length]; caption(c); over.set({ chosen: c }); new Image().src = pictureUrl(next, key);
    const cam = map.cameraForBounds(b, { padding: pad, maxZoom: 7 }); clearTimeout(timer); bar.style.transition = "none"; bar.style.width = "0";
    if (first || calm || !cam) { map.fitBounds(b, { padding: pad, maxZoom: 7, animate: false }); wait(); } else { map.flyTo({ ...cam, duration: 4000, curve: 1.5, essential: true }); setTimeout(() => { if (n === turn && document.body.contains(box)) wait(); }, 4200); }
  }
  function go(d) { if (!document.body.contains(box)) return; at = (at + d + list.length) % list.length; show(); }
  const label = () => { $("#lplay").textContent = playing ? "❚❚" : "▶"; $("#lplay").setAttribute("aria-label", playing ? "Pause" : "Play"); };
  caption(list[0]); label();
  const hide = () => { if (document.hidden) clearTimeout(timer); else if (over) wait(); }; document.addEventListener("visibilitychange", hide);
  state.gallery = { stop() { clearTimeout(timer); turn = -1; document.removeEventListener("visibilitychange", hide); } };
  await ready(map); if (!document.body.contains(box)) return;
  for (const l of ["cluster", "cluster-count", "point", "fp-fill"]) map.setLayoutProperty(l, "visibility", "none"); setOutlines(map, { line: 0.35 }); wireShow(box, () => setOutlines(map, { line: 0.35 }), () => map); wireGoto(box, map); showSites(map); wireBase(map); centreButton(map, () => list[at] && bounds([list[at]]), "top-right");
  showOn(map, list); over = rgbOverlay(map, undefined, { mode: "one", opacity: 1 });
  const use = k => { over.reset(); over.picture = k === "l1c" ? null : c => pictureUrl(c, k); showLegend($(".maplegend", box), k); };
  const sel = $("#lproduct"); sel.innerHTML = productOptions(key, every); sel.onchange = () => { key = sel.value; try { localStorage.setItem("hypso.product", JSON.stringify(key)); } catch { /* */ } const now = list[at]; list = having(key); at = Math.max(0, list.indexOf(now)); showOn(map, list); use(key); show(true); if (changed) changed(); };
  use(key); show(true);
  $("#lprev").onclick = () => go(-1); $("#lnext").onclick = () => go(1); $("#lplay").onclick = () => { playing = !playing; label(); wait(); };
  wireGlobe($("#lglobe"), () => map); wireWide($(".front"), () => map, () => show(true));
}
// on the home page: tiles or a table, per section, kept in this browser
const asPair = (name, big = true) => `<span class="pair" role="group" aria-label="Show as" data-home="${name}">${big ? `<button type="button" data-as="carousel" title="Carousel: one at a time, large" aria-label="Carousel">▭</button><button type="button" data-as="large" title="Large tiles" aria-label="Large tiles">⊞</button>` : ""}<button type="button" data-as="tiles" title="Tiles" aria-label="Tiles">▦</button><button type="button" data-as="table" title="Table" aria-label="Table">☰</button></span>`;
const featuredNote = name => state.featured?.find(f => f.capture === name)?.note || "";
const bigTile = k => c => { const pic = pictureOf(c, k, undefined, true), note = featuredNote(c.name);
  return `<a class="bigtile" href="#/captures/${encodeURIComponent(c.name)}"><div class="bigpic">${pic ? `<img loading="lazy" alt="" src="${esc(pic.src)}">` : `<span class="mute">no picture</span>`}</div><span class="bigcap"><span class="t">${esc(place(c))}</span><span class="w">${esc(stamp(c))} · ${esc(c.satellite || "")}</span>${note ? `<span class="note">${esc(note)}</span>` : ""}${tags(c)}</span></a>`; };
function carousel(el, list, k) {                 // one capture at a time, large, North up; on by itself every 7 s unless pointed at, focused or reduced motion
  if (!list.length) { el.innerHTML = ""; return; }
  let i = 0, timer = 0; const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  el.innerHTML = `<div class="carousel" tabindex="0" role="region" aria-roledescription="carousel" aria-label="Captures"><div class="cstage"><img class="cback" alt="" aria-hidden="true"><img class="cpic" alt=""><div class="cinfo"></div>
    <button type="button" class="cnav prev" aria-label="Before">‹</button><button type="button" class="cnav next" aria-label="Next">›</button></div><div class="cstrip">${list.map((c, j) => `<button type="button" class="cthumb" data-i="${j}" aria-label="${esc(place(c))}">${thumb(c, k)}</button>`).join("")}</div></div>`;
  const box = $(".carousel", el), pic = $(".cpic", box), back = $(".cback", box), info = $(".cinfo", box);
  const show = j => { i = (j + list.length) % list.length; const c = list[i], p = pictureOf(c, k, undefined, true), note = featuredNote(c.name);
    pic.classList.remove("in"); requestAnimationFrame(() => { pic.src = back.src = p ? p.src : ""; pic.alt = place(c); pic.onload = () => pic.classList.add("in"); });
    info.innerHTML = `<div class="ct">${esc(place(c))}</div><div class="cw">${esc(stamp(c))} · ${esc(c.satellite || "")}${p?.missing ? ` · <span class="mute">${esc(pictureNote(p.k, p.missing))}</span>` : ""}</div>${note ? `<div class="cnote">${esc(note)}</div>` : ""}<div class="ctags">${tags(c)}</div><div class="row"><a class="button primary" href="#/captures/${encodeURIComponent(c.name)}">Open</a><a class="button" href="#/captures?${new URLSearchParams({ at: c.name })}">On the map</a><span class="mute small">${i + 1} of ${list.length}</span></div>`;
    box.querySelectorAll(".cthumb").forEach(b => { const on = +b.dataset.i === i; b.classList.toggle("on", on); b.setAttribute("aria-current", String(on)); if (on && box.matches(":hover, :focus-within") === false) b.scrollIntoView({ block: "nearest", inline: "nearest" }); }); };
  const go = () => { clearTimeout(timer); if (calm || !document.body.contains(box)) return; timer = setTimeout(() => { if (!document.body.contains(box)) return; if (!box.matches(":hover, :focus-within") && !document.hidden) show(i + 1); go(); }, 7000); };
  $(".prev", box).onclick = () => { show(i - 1); go(); }; $(".next", box).onclick = () => { show(i + 1); go(); };
  box.querySelectorAll(".cthumb").forEach(b => b.onclick = () => { show(+b.dataset.i); go(); });
  box.onkeydown = e => { const d = { ArrowLeft: -1, ArrowRight: 1 }[e.key]; if (d) { e.preventDefault(); show(i + d); go(); } };
  show(0); go();
}
// tiles of the newest or random captures with the picture chosen
const tileWith = k => c => `<a class="thumb" href="#/captures/${encodeURIComponent(c.name)}"><div class="pic">${thumb(c, k)}</div><span><span class="t">${esc(place(c))}</span><span class="w">${esc(stamp(c))}</span><small class="mute">${esc(c.name)}</small>${tags(c)}</span></a>`;
const HOME_COLUMNS = ["fav", "name", "place", "time", "satellite", "rating", "sites", "clear", "cloud", "corrupted", "matchups", "bytes"];
function homeTable(el, cols, rows) {          // cols: [title, value, shown, link]; sorted by clicking a column
  let key = null, down = false;
  const draw = () => {
    const cmp = new Intl.Collator("en", { numeric: true }).compare, list = key == null ? rows : [...rows].sort((a, b) => { const x = cols[key][1](a), y = cols[key][1](b); return blank(x) || blank(y) ? blank(x) - blank(y) : (typeof x === "number" && typeof y === "number" ? x - y : cmp(String(x), String(y))) * (down ? -1 : 1); });
    el.innerHTML = `<div class="sheet ordersheet setsheet" tabindex="0"><table><thead><tr>${cols.map((c, k) => `<th aria-sort="${k === key ? (down ? "descending" : "ascending") : "none"}"><button type="button" data-k="${k}">${esc(c[0])}<i>${k === key ? (down ? "▼" : "▲") : ""}</i></button></th>`).join("")}</tr></thead><tbody>${list.map(r => `<tr>${cols.map(c => { const v = c[1](r), t = blank(v) ? "" : c[2] ? c[2](v) : v; return `<td class="${typeof v === "number" ? "n" : ""}" title="${esc(t)}">${c[3] ? `<a href="${c[3](r)}">${esc(t)}</a>` : esc(t)}</td>`; }).join("")}</tr>`).join("")}</tbody></table></div>`;
    colResize($("table", el), "home:" + cols.map(c => c[0]).join("|"));
    el.querySelectorAll("[data-k]").forEach(b => b.onclick = () => { const k = +b.dataset.k; if (k === key) down = !down; else { key = k; down = rows.some(r => typeof cols[k][1](r) === "number"); } draw(); $(`[data-k="${k}"]`, el).focus({ preventScroll: true }); });
  };
  draw();
}
const captureTable = (el, list) => homeTable(el, HOME_COLUMNS.map(k => COLUMNS.find(c => c[0] === k)).map(c => [c[1], c[2], c[3], c[0] === "name" ? r => `#/captures/${encodeURIComponent(r.name)}` : null]), list);
const datasetTable = (el, list) => homeTable(el, [["Dataset", d => d.title, null, d => `#/datasets/${encodeURIComponent(d.name)}`], ["Captures", d => d.captures], ["First", d => d.first && day(d.first)], ["Last", d => d.last && day(d.last)], ["Matchups", d => d.matchups], ["Profile", d => d.profile], ["Description", d => d.description]], list);
const datasetCard = d => `<div class="card"><h3><a href="#/datasets/${encodeURIComponent(d.name)}">${esc(d.title)}</a></h3><p>${esc(d.description)}</p><p class="mute">${d.captures} captures${d.first ? `, ${day(d.first)} to ${day(d.last)}` : ""}${d.matchups ? `, ${d.matchups} matchups` : ""} · <a href="#/datasets/${encodeURIComponent(d.name)}/cite">Cite</a></p></div>`;
function tleElements(s) {                      // what the two lines say, and what follows from them
  const l1 = s.line1, l2 = s.line2, ex = t => { t = t.trim(); const m = t.match(/^([+-]?)(\d+)([+-]\d)$/); return m ? +(m[1] + "0." + m[2]) * 10 ** +m[3] : +t || 0; };
  const id = l1.slice(9, 17).trim(), yy = +id.slice(0, 2), n = +l2.slice(52, 63), e = +("." + l2.slice(26, 33).trim()), i = +l2.slice(8, 16), mu = 398600.4418, RE = 6378.137, J2 = 1.08262668e-3;
  const a = (mu / (n * 2 * Math.PI / 86400) ** 2) ** (1 / 3), p = a * (1 - e * e), drift = -1.5 * (n * 2 * Math.PI / 86400) * J2 * (RE / p) ** 2 * Math.cos(i * Math.PI / 180) * 180 / Math.PI * 86400;
  return { norad: +l1.slice(2, 7), id: id ? `${yy < 57 ? 2000 + yy : 1900 + yy}-${id.slice(2)}` : "", epoch: s.epoch, i, raan: +l2.slice(17, 25), e, argp: +l2.slice(34, 42), M: +l2.slice(43, 51), n, rev: +l2.slice(63, 68),
    ndot: +l1.slice(33, 43), nddot: ex(l1.slice(44, 52)), bstar: ex(l1.slice(53, 61)), set: +l1.slice(64, 68), a, perigee: a * (1 - e) - RE, apogee: a * (1 + e) - RE, period: 1440 / n, drift };
}
function satNodes(s, from = Date.now()) {        // the next equator crossings going south and north, with the local solar time there
  const out = {}; let t = from, prev = s.at(t)[1];
  for (let k = 0; k < 800 && !(out.down && out.up); k++) { const t2 = t + 15e3, lat = s.at(t2)[1];
    if ((prev > 0) !== (lat > 0)) { let lo = t, hi = t2; for (let j = 0; j < 20; j++) { const m = (lo + hi) / 2; if ((s.at(m)[1] > 0) === (prev > 0)) lo = m; else hi = m; } const [lon] = s.at(hi), sun = sunAt(hi), k2 = prev > 0 ? "down" : "up"; out[k2] ||= { t: hi, lon, lt: ((12 + (lon - sun.lon) / 15) % 24 + 24) % 24 }; }
    t = t2; prev = lat; }
  return out;
}
function satPage(name) {                        // #/hypso/<name>: a satellite's state now, its orbit and the TLE it comes from
  page.innerHTML = `<div class="home satpage"><p class="mute">Loading…</p></div>`; document.title = `${name}: status and orbit · ${SITE}`;
  Promise.all([tleNow(), fetch("reports/tle.json").then(r => r.ok ? r.json() : {}).catch(() => ({}))]).then(([sats, x]) => {
    const box = $(".satpage"); if (!box) return; const s = sats.find(y => y.name === name), st = (x.status || []).find(r => r.name === name), caps = state.captures.filter(c => c.satellite === name), times = caps.map(c => c.time).filter(Boolean).sort();
    const others = [...new Set([...sats.map(y => y.name), ...(x.status || []).map(r => r.name)])].filter(n => n !== name).map(n => `<a href="#/hypso/${encodeURIComponent(n)}">${esc(n)}</a>`).join(" · ");
    const capRow = `${caps.length} captures in the archive${times.length ? `, ${esc(times[0].slice(0, 10))} to ${esc(times.at(-1).slice(0, 10))}` : ""} (${caps.filter(c => c.processed).length} processed). <a href="#/captures?sat=${encodeURIComponent(name)}">On the map</a>`;
    if (!s) { box.innerHTML = `<h1>${esc(name)}</h1>${st?.decay ? `<p><b>No longer in orbit.</b> Launched ${esc(st.launch)}, re-entered the atmosphere ${esc(st.decay)}.</p>` : `<p class="mute">No orbit elements for ${esc(name)}.</p>`}<p>${capRow}</p>${others ? `<p class="mute">Also: ${others}</p>` : ""}`; return; }
    const el = tleElements(s), f = (v, d) => (+v).toFixed(d), nodes = satNodes(s), utc = t => new Date(t).toISOString().slice(0, 16).replace("T", " ") + " UTC";
    const tle = `${s.name}\n${s.line1}\n${s.line2}`;
    box.innerHTML = `<h1>${esc(s.name)} <span class="satok">in orbit</span></h1>
      <p class="mute">NORAD ${el.norad} · international designator ${esc(el.id)}${st?.launch ? ` · launched ${esc(st.launch)}` : ""}. Orbit elements from CelesTrak${x.made ? `, fetched ${esc(x.made.replace("T", " ").replace("Z", " UTC"))}` : ""}.${others ? ` Also: ${others}` : ""}</p>
      <div class="row"><a class="button" href="#/captures" data-satfocus>On the map</a><a class="button" href="#/satellite" data-satfly>Fly with it</a></div>
      <h2>Now</h2><div class="satrows" id="satlive"></div>
      <h2>Orbit</h2>${table([["Height", `${f(el.perigee, 1)} to ${f(el.apogee, 1)} km (perigee to apogee)`], ["Semi-major axis", `${f(el.a, 1)} km`], ["Period", `${f(el.period, 2)} min, ${f(el.n, 4)} orbits a day`], ["Inclination", `${f(el.i, 4)}°`],
        ["Eccentricity", f(el.e, 7)], ["Right ascension of the ascending node", `${f(el.raan, 4)}°, turning ${f(el.drift, 4)}° a day (sun-synchronous: +0.9856)`], ["Argument of perigee", `${f(el.argp, 4)}°`], ["Mean anomaly", `${f(el.M, 4)}°`],
        ["Equator, going south (descending node)", nodes.down ? `next ${utc(nodes.down.t)} at ${f(Math.abs(nodes.down.lon), 1)}° ${nodes.down.lon < 0 ? "W" : "E"}, local solar time ${hhmm(nodes.down.lt)}` : "–"],
        ["Equator, going north (ascending node)", nodes.up ? `next ${utc(nodes.up.t)} at ${f(Math.abs(nodes.up.lon), 1)}° ${nodes.up.lon < 0 ? "W" : "E"}, local solar time ${hhmm(nodes.up.lt)}` : "–"],
        ["Epoch of the elements", `${el.epoch.replace("T", " ").replace("Z", " UTC")} (${Math.round((Date.now() - Date.parse(s.epoch)) / 36e5)} h before this page was opened)`], ["Revolution at epoch", String(el.rev)], ["Drag term B*", `${el.bstar.toExponential(4)} per Earth radius`], ["Change of the mean motion, halved", `${el.ndot} orbits a day²`], ["Element set", String(el.set)]])}
      <h2>Two-line elements (TLE)</h2><div class="row"><button type="button" class="small" data-copy>Copy</button><a class="button small" download="${esc(s.name)}.tle" href="data:text/plain;charset=utf-8,${encodeURIComponent(tle + "\n")}">Download .tle</a></div><pre class="tle">${esc(tle)}</pre>
      <p class="mute small">Positions on this site are worked out in the browser from these elements (SGP4's long-term terms: a few km off). For precise work use an SGP4 library with the lines above.</p>
      <h2>Captures</h2><p>${capRow}</p>`;
    wireCopy(box); box.querySelector("[data-satfocus]").onclick = () => { try { localStorage.setItem("hypso.satnowFocus", "true"); } catch { /* */ } }; box.querySelector("[data-satfly]").onclick = satFly;
    const tick = () => { if (!document.body.contains(box)) return clearInterval(t); $("#satlive").innerHTML = satRows(s).map(r => `<div>${esc(r)}</div>`).join(""); };
    const t = setInterval(tick, 1000); tick();
  });
}
function homeSat() {                          // the front page's HYPSO Status: each satellite in orbit, live; the ones that have come down
  const box = $("#homesat"); if (!box) return;
  Promise.all([tleNow(), fetch("reports/tle.json").then(r => r.ok ? r.json() : {}).catch(() => ({}))]).then(([sats, x]) => {
    if (!document.body.contains(box)) return; const cat = x.status || [], of = n => cat.find(r => r.name === n), caps = n => state.captures.filter(c => c.satellite === n).length;
    const years = (a, b) => ((Date.parse(b) - Date.parse(a)) / 3.15576e10).toFixed(1);
    $("#satnowsum").textContent = sats.length ? `${sats.map(s => s.name).join(", ")} in orbit` : "no orbit elements";
    box.innerHTML = `<div class="satcards">${sats.map(s => `<div class="satcard card" data-sat="${esc(s.name)}"><div class="row"><b>${esc(s.name)}</b><span class="satok">in orbit</span><span class="mute small">${of(s.name)?.launch ? `launched ${esc(of(s.name).launch)} · ` : ""}${caps(s.name)} captures here</span></div><div class="satrows small"></div><div class="row"><a class="button" href="#/captures" data-satfocus>On the map</a><a class="button" href="#/satellite" data-satfly>Fly with it</a><a class="button" href="#/hypso/${encodeURIComponent(s.name)}">Status and orbit</a></div></div>`).join("")}${cat.filter(r => r.decay).map(r => `<div class="satcard card gone"><div class="row"><b>${esc(r.name)}</b><span class="mute">re-entered</span></div><p class="small mute">Launched ${esc(r.launch)}, came down ${esc(r.decay)} after ${years(r.launch, r.decay)} years in orbit. Its ${caps(r.name)} captures here stay in the archive.</p></div>`).join("")}</div>${sats.length ? "" : `<p class="mute">The orbit elements are not there yet.</p>`}`;
    const tick = () => { if (!document.body.contains(box)) return clearInterval(t); box.querySelectorAll(".satcard[data-sat]").forEach(card => { const s = sats.find(y => y.name === card.dataset.sat); $(".satrows", card).innerHTML = satRows(s).map(r => `<div>${esc(r)}</div>`).join(""); }); };
    const t = setInterval(tick, 1000); tick();
    box.querySelectorAll("[data-satfocus]").forEach(a => a.onclick = () => { try { localStorage.setItem("hypso.satnowFocus", "true"); } catch { /* */ } });
    box.querySelectorAll("[data-satfly]").forEach(a => a.onclick = satFly);
  });
}
// the front page's banner, and the data disclaimer on About beside the LLM one
const DATA_NOTE = `<p class="llmnote datanote" id="data"><b>Data disclaimer: the products are not final.</b> The processing is built on the hypso package and on several atmospheric correction processors (such as OC-SMART, POLYMER and ACOLITE) that are still being developed and validated for HYPSO. The NetCDF files and other products here are research products, not final or operational ones, and may be changed, renamed or removed at any time. Labelled product releases are made on a best-effort basis and may still contain errors or experimental processing. If you use data from this portal, download it and keep your own copy.</p>`;
const HOME_NOTE_V = 1;                         /* raise when its words change: shown again to those who dismissed it */
const HOME_NOTE = `<p class="homenote" role="note"><button type="button" class="x homenotex" title="Dismiss (the disclaimers stay on About)" aria-label="Dismiss this notice">×</button><b>Research preview.</b> This portal was written with large language models and its code has not been fully reviewed. Its products come from processing that is still being developed and validated for HYPSO: they are not final or operational, and may change, be renamed or be removed at any time. Download and keep a copy of any data you use. <a href="#/about">Disclaimers</a></p>`;
function home() {
  const processed = state.captures.filter(c => c.processed), latest = processed.find(c => c.hasImages);
  page.innerHTML = `<div class="home"><h1>${SITE}</h1><p class="mute">${state.captures.length} captures, ${processed.length} processed, ${state.datasets.length} datasets. Updated ${esc(when(state.built))}.</p>${read("homeNoteOff", 0) >= HOME_NOTE_V ? "" : HOME_NOTE}
    <form class="search"><input name="q" aria-label="Search" placeholder="Place, target, capture name or date"><button class="primary">Search</button></form>
    <div class="front"><div class="frontleft"><div class="entries"><a class="entry" href="#/captures">${icon("globe")}<span><b>Explore</b>Map and globe, filters and timeline</span></a><a class="entry" href="#/list">${icon("list")}<span><b>Table</b>All captures as a sortable table, with CSV</span></a><a class="entry" href="#/gallery">${icon("play")}<span><b>Gallery</b>Captures one after the other, in order or at random</span></a><a class="entry" href="#/datasets">${icon("layers")}<span><b>Datasets</b>Captures grouped for a purpose</span></a></div>
    <div class="entries second">${viewOnly ? "" : (state.user ? mayRequest() || mayProcess() ? [mayRequest() ? ["#/request/target", "target", "Request a target", "A place that HYPSO should capture"] : ["#/account", "person", "My account", `${esc(state.user.name)}, ${esc(kindOf(state.user))}`], ["#/request/processing", "process", "Capture processing", "Atmospheric correction of captures"]]
      : [["#/account", "person", "My account", `${esc(state.user.name)}, ${esc(kindOf(state.user))}`], state.asking ? ["#/ask", "mail", "Request permissions", "Ask an admin to let you do more"] : ["#/contact", "mail", "Contact", "Orders, requests and datasets need a member account"]]
      : [["#/account", "person", "Sign in", "To order, request targets or processing, and make datasets"], state.asking ? ["#/ask", "mail", "Request an account", ""] : ["#/contact", "mail", "Contact", "Accounts are by invitation"]]).map(([h, k, t, x]) => `<a class="entry quiet" href="${h}">${icon(k)}<span><b>${t}</b>${x}</span></a>`).join("")}</div></div>${latest ? `<section class="latest" aria-label="Newest captures on the map">${mapBox('<span class="pair player"><button type="button" id="lprev" title="Before" aria-label="Before">|◀</button><button type="button" id="lplay" aria-label="Pause">❚❚</button><button type="button" id="lnext" title="Next" aria-label="Next">▶|</button></span>', [SITES_TOO], { selects: '<select id="lproduct" aria-label="What the pictures show" title="What the pictures show, here and on the tiles"></select>', over: '<a class="lcap" id="lcap"></a><div class="gbar"><i></i></div>' })}</section>` : ""}</div>
    <details class="fold" data-fold="captures"><summary>${icon("new")}<h2>Captures</h2><span class="mute" id="newcount"></span></summary>
      <div class="row pager"><span class="pair hometabs" role="tablist" aria-label="Which captures"><button type="button" role="tab" data-htab="newest">Newest</button><button type="button" role="tab" data-htab="popular" title="The most used in the last 30 days: downloaded, rated and in Favourites (♥)">Popular</button><button type="button" role="tab" data-htab="random">Random</button><button type="button" role="tab" data-htab="top" title="The best rated by users">Top rated</button></span><span class="grow"></span>
      <span class="row" data-hpanel="newest"><button type="button" id="newer" aria-label="Newer captures">‹ Newer</button><button type="button" id="older" aria-label="Older captures">Older ›</button><select data-prod="newest" aria-label="Picture of the newest captures"></select>${asPair("newest")}${zoomButton()}</span>
      <span class="row" data-hpanel="featured" hidden><select data-prod="featured" aria-label="Picture of the featured captures"></select>${asPair("featured")}${zoomButton()}</span>
      <span class="row" data-hpanel="random" hidden><button type="button" id="again">Other ones</button><select data-prod="random" aria-label="Picture of the random captures"></select>${asPair("random")}${zoomButton()}</span>
      <span class="row" data-hpanel="popular" hidden><select data-prod="popular" aria-label="Picture of the popular captures"></select>${asPair("popular")}${zoomButton()}</span>
      <span class="row" data-hpanel="top" hidden><a class="button" href="#/captures?stars=1" title="All rated captures in Explore">All rated</a><select data-prod="top" aria-label="Picture of the top rated captures"></select>${asPair("top")}${zoomButton()}</span></div>
      <div id="feattiles" data-hpanel="featured" hidden></div><details class="featmanage" data-hpanel="featured" hidden><summary>Manage the featured captures</summary><div id="featmanage"></div></details><div id="newtiles" tabindex="-1" data-hpanel="newest"></div><div id="randoms" data-hpanel="random" hidden></div><div id="poptiles" data-hpanel="popular" hidden></div><div id="toptiles" data-hpanel="top" hidden></div></details>
    <details class="fold" data-fold="datasets"><summary>${icon("layers")}<h2>Datasets</h2><span class="mute">${state.datasets.length}</span></summary><div class="row pager">${asPair("datasets", false)}</div><div id="homesets"></div></details>
    <details class="fold" data-fold="satnow"><summary>${icon("target")}<h2>HYPSO Status</h2><span class="mute" id="satnowsum"></span></summary><div id="homesat"><p class="mute">Loading the orbits…</p></div></details>
</div>`;
  { const x = $(".homenotex"); if (x) x.onclick = () => { try { localStorage.setItem("hypso.homeNoteOff", JSON.stringify(HOME_NOTE_V)); } catch { /* */ } x.parentElement.remove(); }; }
  homeSat();
  const how = { datasets: "tiles", newest: "tiles", random: "tiles", top: "tiles", popular: "tiles", featured: "carousel", ...read("homeAs", {}) },  prod = { newest: "l1c", random: "l1c", top: "l1c", popular: "l1c", featured: "l1c", ...read("homeProd", {}) }; for (const k of ["newest", "random", "top", "popular", "featured"]) if (!["tiles", "table", "large", "carousel"].includes(how[k])) how[k] = "tiles";
  if (how.datasets !== "table") how.datasets = "tiles"; let feat = [];
  const chose = read("homeTab", null) != null; let page12 = [], random12 = [], top12 = [], pop12 = [], popText = "", tab = ["random", "top", "popular"].includes(read("homeTab", "newest")) ? read("homeTab", "newest") : "newest", newText = "", randText = "", topText = "", featText = "";
  const put = name => {
    const el = $({ datasets: "#homesets", newest: "#newtiles", random: "#randoms", top: "#toptiles", popular: "#poptiles", featured: "#feattiles" }[name]), table = how[name] === "table", list = { datasets: state.datasets, newest: page12, random: random12, top: top12, popular: pop12, featured: feat }[name];
    page.querySelectorAll(`[data-home=${name}] button`).forEach(b => { b.classList.toggle("on", b.dataset.as === how[name]); b.setAttribute("aria-pressed", String(b.dataset.as === how[name])); });
    if (name === "top" && !list.length) { el.innerHTML = `<p class="mute">No capture is rated yet${prod.top === "l1c" ? "" : " with this picture"}. Rate one on its page or in Explore's details: ☆ Rate.</p>`; return; }
    if (name === "popular" && !list.length) { el.innerHTML = `<p class="mute">${state.popular ? `Nothing used in the last 30 days${prod.popular === "l1c" ? "" : " with this picture"}.` : "Loading…"}</p>`; return; }
    if (name === "featured" && !list.length) { el.innerHTML = `<p class="mute">Nothing featured yet.${state.featuredMay ? ` Choose one from a capture's ⋯ menu: ★ Feature on the front page.` : ""}</p>`; return; }
    if (table) (name === "datasets" ? datasetTable : captureTable)(el, list);
    else if (name !== "datasets" && how[name] === "carousel") carousel(el, list, prod[name]);
    else if (name !== "datasets" && how[name] === "large") el.innerHTML = `<div class="bigtiles">${list.map(bigTile(prod[name])).join("")}</div>`;
    else el.innerHTML = `<div class="${name === "datasets" ? "cards" : "thumbs"}">${list.map(name === "datasets" ? datasetCard : tileWith(prod[name])).join("")}</div>`;
  };
  page.querySelectorAll("[data-home] button").forEach(b => b.onclick = () => { const n = b.parentElement.dataset.home; how[n] = b.dataset.as; try { localStorage.setItem("hypso.homeAs", JSON.stringify(how)); } catch { /* */ } put(n); }); put("datasets");
  // with a product chosen on the map, only the captures that have it: no mix of products and RGBs
  const withPic = name => { const k = prod[name], fine = processed.filter(c => !(c.corrupted * 100 > +CORRUPT)); return k === "l1c" ? fine : fine.filter(c => hasPicture(c, k)); };   // badly corrupted ones not, as on the map
  let from = 0; const PAGE = 12, turn = (to, by) => {  // newest captures, 12 at a time
    const all = withPic("newest"); from = Math.max(0, Math.min(to, Math.floor(Math.max(0, all.length - 1) / PAGE) * PAGE)); const list = all.slice(from, from + PAGE);
    page12 = list; put("newest"); newText = list.length ? `newest ${from + 1} to ${from + list.length} of ${all.length} ${prod.newest === "l1c" ? "processed" : "with this picture"}` : "none yet"; if (tab === "newest") $("#newcount").textContent = newText; $("#newer").disabled = !from; $("#older").disabled = from + PAGE >= all.length;
    if (by) $("#newtiles").focus({ preventScroll: true });   // a disabled button or a removed tile would lose the arrow keys
  };
  page.querySelectorAll("[data-prod]").forEach(s => { const n = s.dataset.prod; s.innerHTML = productOptions(prod[n], processed); s.value = prod[n]; s.onchange = () => { prod[n] = s.value; try { localStorage.setItem("hypso.homeProd", JSON.stringify(prod)); } catch { /* */ } n === "newest" ? turn(0) : n === "top" ? drawTop() : n === "featured" ? drawFeat() : n === "popular" ? drawPop() : draw(); }; });
  turn(0); $("#newer").onclick = () => turn(from - PAGE, true); $("#older").onclick = () => turn(from + PAGE, true);
  $("[data-fold=captures]").onkeydown = e => { const d = { ArrowLeft: -PAGE, ArrowRight: PAGE }[e.key]; if (d && !e.ctrlKey && !e.altKey && !e.metaKey) { e.preventDefault(); turn(from + d, true); } };
  const draw = () => { const l = withPic("random").filter(c => c.hasImages); random12 = shuffled(l).slice(0, 12); randText = `12 at random of ${l.length}`; if (tab === "random") $("#newcount").textContent = randText; put("random"); };
  const drawTop = () => {                       // the best rated by users: the average, then how many rated it, then the newest
    const r = c => rateOf(c.name), l = withPic("top").filter(r).sort((a, b) => r(b)[0] - r(a)[0] || r(b)[1] - r(a)[1] || b.ms - a.ms);
    top12 = l.slice(0, 12); topText = l.length ? `the ${top12.length} best rated of ${l.length} rated` : "none rated yet"; if (tab === "top") $("#newcount").textContent = topText; put("top");
  };
  const showTab = t => { tab = t; page.querySelectorAll("[data-htab]").forEach(b => { b.classList.toggle("on", b.dataset.htab === t); b.setAttribute("aria-selected", String(b.dataset.htab === t)); }); page.querySelectorAll("[data-hpanel]").forEach(p => { p.hidden = p.dataset.hpanel !== t; }); $("#newcount").textContent = t === "newest" ? newText : t === "top" ? topText : t === "popular" ? popText : t === "featured" ? featText : randText; try { localStorage.setItem("hypso.homeTab", JSON.stringify(t)); } catch { /* */ } };
  page.querySelectorAll("[data-htab]").forEach(b => b.onclick = () => showTab(b.dataset.htab)); draw(); drawTop(); $("#again").onclick = draw; showTab(tab);
  const drawPop = () => {                       // the most used lately (portal.web.popular): downloads, ratings, hearts
    const fine = new Set(withPic("popular").map(c => c.name)), l = (state.popular || []).filter(p => fine.has(p.capture)).map(p => state.byName.get(p.capture)).filter(Boolean);
    pop12 = l.slice(0, 12); popText = !state.popular ? "" : l.length ? `the ${pop12.length} most used in the last 30 days` : "none yet"; if (tab === "popular") $("#newcount").textContent = popText; put("popular");
  };
  api("popular").then(x => { state.popular = x.popular || []; }, () => { state.popular = []; }).then(() => { if (document.body.contains(page.querySelector("#poptiles"))) drawPop(); });
  const drawFeat = () => { feat = (state.featured || []).map(f => state.byName.get(f.capture)).filter(c => c && c.processed && (prod.featured === "l1c" || hasPicture(c, prod.featured)));
    featText = feat.length ? `${feat.length} chosen by the HYPSO team` : "none yet"; if (tab === "featured") $("#newcount").textContent = featText; put("featured"); manage();
    const fb = page.querySelector('[data-htab="featured"]'); if (fb) { fb.hidden = !feat.length && !state.featuredMay; if (fb.hidden && tab === "featured") showTab("newest"); } };   /* no Featured tab for visitors while none is chosen */
  const manage = () => { const d = $(".featmanage"), box = $("#featmanage"); if (!d) return; d.classList.toggle("may", !!state.featuredMay); if (!state.featuredMay) return;
    const l = state.featured || []; box.innerHTML = l.length ? `<ol class="featlist">${l.map((f, j) => `<li data-cap="${esc(f.capture)}"><a href="#/captures/${encodeURIComponent(f.capture)}">${esc(state.byName.get(f.capture) ? place(state.byName.get(f.capture)) : f.capture)}</a> <small class="mute">${esc(f.capture)}${f.by ? `, by ${esc(f.by)}` : ""}</small><input data-note maxlength="300" placeholder="A note shown with it" value="${esc(f.note)}" aria-label="Note"><span class="pair"><button type="button" class="small" data-mv="-1" ${j ? "" : "disabled"} aria-label="Up">↑</button><button type="button" class="small" data-mv="1" ${j < l.length - 1 ? "" : "disabled"} aria-label="Down">↓</button><button type="button" class="small" data-rm aria-label="Remove">×</button></span></li>`).join("")}</ol>` : "";
    box.innerHTML += `<p class="mute small">Add one from its ⋯ menu (capture page, Explore's details): ★ Feature on the front page. Those with the permission to feature captures choose them.</p><p class="problem small" role="alert"></p>`;
    const take = x => { state.featured = x.featured; state.featuredMay = x.may; drawFeat(); }, fail2 = e => { $(".problem", box).textContent = e.message; };
    box.querySelectorAll("li").forEach(li => { const name = li.dataset.cap;
      $("[data-rm]", li).onclick = () => api("featured/set", { capture: name, on: false }).then(take, fail2);
      $("[data-note]", li).onchange = e => api("featured/set", { capture: name, on: true, note: e.target.value }).then(take, fail2);
      li.querySelectorAll("[data-mv]").forEach(b => b.onclick = () => { const names = l.map(f => f.capture), j = names.indexOf(name), k = j + +b.dataset.mv; [names[j], names[k]] = [names[k], names[j]]; api("featured/order", { captures: names }).then(take, fail2); }); }); };
  api("featured").then(x => { state.featured = x.featured || []; state.featuredMay = !!x.may; }, () => { state.featured = []; state.featuredMay = false; }).then(() => { if (!document.body.contains(page.querySelector(".home") || document.body)) return; drawFeat(); if (!chose && feat.length) showTab("featured"); });
  if (latest) frontMap(processed.filter(c => c.hasImages && c.map_corners && !(c.corrupted * 100 > +CORRUPT)), () => {}).catch(fail);
  const open = read("homefolds", {});          // which are open is kept in this browser; open until closed
  page.querySelectorAll("[data-fold]").forEach(d => { d.open = open[d.dataset.fold] ?? true; d.ontoggle = () => { open[d.dataset.fold] = d.open; try { localStorage.setItem("hypso.homefolds", JSON.stringify(open)); } catch { /* */ } }; });
  $(".search").onsubmit = e => { e.preventDefault(); location.hash = "#/captures?" + new URLSearchParams({ q: new FormData(e.target).get("q") }); };
}
const notFound = () => { page.innerHTML = `<div class="home"><h1>Not found</h1><p>This capture or dataset is not in the catalog. <a href="#/">Home</a></p></div>`; };

function route() {
  Object.assign(EXTRAS, { key: "extras", hidden: "outlinesHidden" }); state.usePlace = null; mine.after = null; state.maps.forEach(m => m.drawOff && m.drawOff());
  pressed.clear(); $("#keyhelp")?.remove(); state.maps.forEach(m => m.remove()); state.maps = []; if (state.gallery) { state.gallery.stop(); state.gallery = null; }
  const [path, query] = (location.hash.slice(1) || "/").split("?"), p = path.split("/").filter(Boolean).map(decodeURIComponent), f = Object.fromEntries(new URLSearchParams(query));
  document.title = SITE; page.scrollTop = 0; window.scrollTo(0, 0);
  const k = p.indexOf("captures"), about = k >= 0 && p[k + 1] ? `#/${p.slice(0, k + 2).map(encodeURIComponent).join("/")}/cite` : p[0] === "datasets" && p[1] ? `#/datasets/${encodeURIComponent(p[1])}/cite` : "#/cite";
  $("#cite-link").href = about;                // from a capture: that capture's citation; from a dataset: the dataset's
  const report = $("#report-link"); if (report) report.href = `${REPOSITORY}/issues/new?` + new URLSearchParams({ title: "Problem: ", body: `Page: ${location.hash || "#/"}\nCopy: ${viewOnly ? "view only" : state.demo ? "demo" : "portal"}\n\nWhat went wrong:\n\n\nWhat you expected:\n\n` });   // the page only, never the server's address
  if (state.required && !state.user && !["join", "ask", "privacy", "contact", "forgot", "reset", "verify", "signin"].includes(p[0])) return signIn();
  if (viewOnly && (["basket", "request", "inbox", "ask", "join", "admin", "order", "decide", "setup", "queue", "forgot", "reset", "verify", "signin"].includes(p[0]) || (p[0] === "account" && p[1] !== "places"))) return location.replace("#/");
  if (p[0] === "information") return location.replace("#/about");   // the old page, now part of About
  if (state.demo && p[0] === "join") page.innerHTML = `<div class="home"><h1>Not in the demo</h1><p>In the portal, the invited person would choose a password here. The demo has no passwords. <a href="#/">Home</a></p></div>`;
  else if (PAGES[p[0]]) { infoPage(p[0], PAGES[p[0]]()); wireCopy(page); }
  else if (p[0] === "list") explorer(f, undefined, "table");
  else if (p[0] === "gallery") explorer(f, undefined, "show");
  else if (p[0] === "satellite") explorer(f, undefined, "sat");
  else if (p[0] === "hypso") satPage(p[1] || "HYPSO-2");
  else if (p[0] === "sets") setPage(p[1]);
  else if (p[0] === "inbox") inboxPage();
  else if (p[0] === "decide" || (p[0] === "admin" && p[1] === "requests")) location.replace(state.user && manages(state.user).includes("processing") ? "#/queue" : "#/account/answer");
  else if (p[0] === "admin") adminPage(p[1], p[2]);
  else if (p[0] === "account" && p[1] === "places" && !state.user) { page.innerHTML = `<div class="home account wideinfo"><div id="acc"></div></div>`; minePage($("#acc")); }
  else if (p[0] === "account") account(p[1]);
  else if (p[0] === "ask") askPage();
  else if (p[0] === "basket") basketPage();
  else if (p[0] === "setup") setupPage();
  else if (p[0] === "setups") setupsPage();
  else if (p[0] === "queue") queuePage();
  else if (p[0] === "favourites") favouritesPage();
  else if (p[0] === "order") location.replace("#/basket");
  else if (p[0] === "request" && p[1] === "edit") editRequest(p[2]);
  else if (p[0] === "request" && p[1] === "target") requestTarget();
  else if (p[0] === "request") requestProcessing(p[2]);
  else if (p[0] === "join" && p[1]) join(p[1]);
  else if (p[0] === "forgot") forgotPage();
  else if (p[0] === "reset" && p[1]) resetPage(p[1]);
  else if ((p[0] === "verify" || p[0] === "signin") && p[1]) linkPage(p[0], p[1]);
  else if (!p.length) home();
  else if (p[0] === "files") filesPage(p.slice(1), f.q || "");  else if (p[0] === "captures" && p.length === 1) explorer(f);
  else if (p[0] === "captures") capturePage(p[1], undefined, p[2]);
  else if (p[0] === "datasets" && p.length === 1) datasetsPage();
  else if (p[0] === "datasets" && state.datasets.some(d => d.name === p[1]) && p[2] === "cite") { const d = state.datasets.find(x => x.name === p[1]); infoPage("cite", datasetCite(d)); document.title = `Cite ${d.title} - ${SITE}`; wireCopy(page); }
  else if (p[0] === "datasets" && state.datasets.some(d => d.name === p[1])) p[2] === "captures" ? capturePage(p[3], p[1], p[4]) : explorer(f, p[1], f.mode);
  else notFound();
}
// ---------------------------------------------------------------- moving the map with the keyboard, flat or globe, on any page with a map
const MAP_KEYS = [["W A S D", "move"], ["Z X or − +", "zoom out, in"], ["Q E", "turn"], ["R V", "tilt up, down"], ["N", "north up, not tilted"], ["G", "globe or flat map"], ["Shift", "faster"], ["Ctrl/⌘ or Shift + click", "add a capture to the selection"], ["Shift + drag", "select the captures in a box"], ["C", "gallery: back to the capture (Reset view), the camera moves on"], ["H", "Explore: hide or show the captures"], ["T", "Explore: name and picture when pointing, on or off"], ["?", "this help"]];
const pressed = new Set(); let moving = 0;
const liveMap = () => { const m = state.maps[state.maps.length - 1]; return m && m.getContainer().offsetParent && !m.getContainer().closest("[data-view=table]") && !m.getContainer().parentElement.matches(".picture") ? m : null; };
function moveMap(last) {
  const m = liveMap(); if (!m || !pressed.size) { moving = 0; if (m) m.fire("keymoved"); return; }
  const t = performance.now(), k = Math.min(3, (t - last) / 16) * (pressed.has("shift") ? 3 : 1), on = (a, b) => (pressed.has(a) ? 1 : 0) - (pressed.has(b) ? 1 : 0);
  const x = on("d", "a"), y = on("s", "w"), z = on("x", "z") + on("+", "-"), turn = on("e", "q"), tilt = on("r", "v");
  if (x || y) m.panBy([9 * k * x, 9 * k * y], { duration: 0 }); if (z) m.setZoom(m.getZoom() + 0.028 * k * z); if (turn) m.setBearing(m.getBearing() + 1.3 * k * turn); if (tilt) m.setPitch(Math.max(0, Math.min(m.getMaxPitch(), m.getPitch() + 0.9 * k * tilt)));
  moving = requestAnimationFrame(() => moveMap(t));
}
function keyHelp() {
  const old = $("#keyhelp"); if (old) return old.remove(); const m = liveMap(), el = document.createElement("div"); el.id = "keyhelp"; el.innerHTML = `<div class="row nowrap"><b>Moving the map</b><button type="button" class="x" aria-label="Close">×</button></div><table>${MAP_KEYS.map(([k, t]) => `<tr><th>${esc(k)}</th><td>${esc(t)}</td></tr>`).join("")}</table>`; $("button", el).onclick = () => el.remove(); (document.fullscreenElement || document.body).appendChild(el);
}
window.addEventListener("keydown", e => {
  if (e.ctrlKey || e.metaKey || e.altKey || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || e.target.isContentEditable || document.querySelector("dialog[open]")) return;
  const k = e.key === "=" ? "+" : e.key === "_" ? "-" : e.key.toLowerCase(); if (k === "escape") { $("#keyhelp")?.remove(); return; } const m = liveMap(); if (!m) return;
  if (k === "?") return keyHelp(); if (k === "n") return m.easeTo({ bearing: 0, pitch: 0 }); if (k === "g") { const b = $("#globe, #lglobe"); if (b) b.click(); return; }
  if (satFlying()) return; /* satellite view has its own keys */ if (k === "shift") { pressed.add(k); return; } if (!"wasdqezxrv+-".includes(k) || k.length !== 1 || (e.target.closest?.(".maplibregl-canvas-container") && "+-".includes(k))) return;
  e.preventDefault(); pressed.add(k); state.gallery?.pause?.(); if (!moving) { m.stop(); moving = requestAnimationFrame(() => moveMap(performance.now())); }
});
window.addEventListener("keyup", e => { const k = e.key === "=" ? "+" : e.key === "_" ? "-" : e.key.toLowerCase(); pressed.delete(k); if (k === "shift") pressed.delete("shift"); if (pressed.size === 1 && pressed.has("shift")) pressed.clear(); });
window.addEventListener("blur", () => pressed.clear()); document.addEventListener("focusin", e => { if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) pressed.clear(); });
// everything of display kept in this browser back to the usual (not the order being made, nor one's own pins)
document.addEventListener("click", e => { if (!e.target.closest("[data-resetall]")) return; const keep = new Set(["hypso.basket", "hypso.kinds", "hypso.marks", "hypso.mine"]); for (const k of Object.keys(localStorage)) if (k.startsWith("hypso.") && !keep.has(k)) localStorage.removeItem(k); const s = $("#resetsaid"); if (s) s.textContent = "Done: the usual choices from now on."; });
/* the left side bars of Capture processing, the queue and Basket and requests in sections that fold, as in Explore: each heading
   and what follows it up to the next; which are folded is kept in this browser, per page and heading */
function foldSide(aside) {
  const heads = [...aside.querySelectorAll(".procfh, .procfrow")].filter(h => !h.closest("summary") && !(h.matches(".procfh") && h.parentElement.matches(".procfrow")) && (h.parentElement === aside || h.parentElement.parentElement === aside)); if (!heads.length) return;   /* also those in a part drawn apart (the queue's Old jobs) */
  const shut = read("sidefold", {}), where = location.hash.split("?")[0];
  for (const h of heads) {
    const t = ((h.matches(".procfrow") ? $(".procfh", h) : h)?.childNodes[0]?.textContent || "").trim(), key = `${where}|${t}`;
    const d = document.createElement("details"), s = document.createElement("summary"); d.className = "psec"; d.open = !shut[key];
    h.before(d); d.append(s); s.append(h);
    while (d.nextSibling && !(d.nextSibling.matches?.(".procfh, .procfrow"))) d.append(d.nextSibling);
    d.addEventListener("toggle", () => { const now = read("sidefold", {}); if (d.open) delete now[key]; else now[key] = true; try { localStorage.setItem("hypso.sidefold", JSON.stringify(now)); } catch { /* */ } });
  }
}
/* on a phone the side bars of these pages are drawers: a button in the top bar for each opens it over the table; a tap beside it,
   its × or Esc closes it. In the queue and My requests a tap on a row opens the right one, where the row's details are */
const narrow = () => matchMedia("(max-width:900px)").matches;
const sideKind = pp => pp.matches(".ppage") ? "places" : pp.matches(".apage") ? "answer" : pp.matches(".bpage") ? (pp.dataset.tab === "basket" ? "basket" : "requests") : pp.matches(".qpage") ? "queue" : "processing";
const SIDE_NAMES = { processing: [["Filters", "tools"], ["Preview", "show"]], queue: [["Queue", "queue"], ["Details", "info"]], basket: [["Orders", "saved"], ["Download or process", "csv"]], requests: [["Find", "find"], ["Details", "info"]], answer: [["Find", "find"], ["Answer", "info"]], places: [["Draw and find", "pin"], ["Pins and regions", "list"]] };
function sideDrawers(pp) {
  const bar = $(":scope > .procbar", pp), grid = $(":scope > .procgrid", pp); if (!bar || !grid) return;
  const left = $(":scope > .procfilters", grid), right = $(":scope > .procside", grid);
  const kind = sideKind(pp), [[lt, li], [rt, ri]] = SIDE_NAMES[kind];
  for (const [s, icon, t, there] of [["left", li, lt, left], ["right", ri, rt, right]]) {
    let b = $(`:scope > .sidetoggle[data-drawerside=${s}]`, bar);
    if (b && b.dataset.kind !== kind) { b.remove(); b = null; }
    if (!b) { bar.insertAdjacentHTML(s === "left" ? "afterbegin" : "beforeend", `<button type="button" class="sidebtn sidetoggle ${s}" data-drawerside="${s}" data-kind="${kind}" aria-pressed="true" title="Show or hide the ${s} side bar: ${t}" aria-label="${t}">${tbl(TB[icon], t)}</button>`); b = $(`:scope > .sidetoggle[data-drawerside=${s}]`, bar); }
    b.hidden = !there;
  }
  if (kind === "queue" || kind === "requests" || kind === "answer") {         /* the details side bar shows once a row is picked, until closed for that row */
    const picked = $(":scope > .proccenter tr.reqrow.picked", grid), id = picked ? picked.dataset.r || picked.dataset.i : "";
    if (!grid.dataset.auto) { grid.dataset.auto = "1"; grid.classList.add("fold-right"); }
    if (id && id !== grid.dataset.shutfor && grid.classList.contains("fold-right")) { grid.classList.remove("fold-right"); window.dispatchEvent(new Event("resize")); }
  }
  sidePressed(pp);
  if (!grid.dataset.pw) { grid.dataset.pw = "1"; const w = read("pwidths", {})[sideKey(pp)] || {}; for (const s of ["left", "right"]) if (w[s]) grid.style.setProperty(`--pw-${s}`, w[s] + "px"); }
  if (!grid.dataset.pf) { grid.dataset.pf = "1"; const f = read("pfolds", {})[sideKey(pp)] || {}; grid.classList.toggle("fold-left", !!f.left); if (!grid.dataset.auto) grid.classList.toggle("fold-right", !!f.right); }
  if (!$(":scope > .pgrip", grid)) grid.insertAdjacentHTML("beforeend", ["left", "right"].map(s => `<div class="pgrip ${s}" data-pgrip="${s}" role="separator" aria-orientation="vertical" tabindex="0" aria-label="Width of the ${s} side bar" title="Drag to resize, double click to reset"></div>`).join(""));
  for (const g of grid.querySelectorAll(":scope > .pgrip")) g.hidden = !$(`:scope > ${g.dataset.pgrip === "left" ? ".procfilters" : ".procside"}`, grid);
  if (!$(":scope > .drawerback", grid)) grid.insertAdjacentHTML("beforeend", `<div class="drawerback" data-drawershut></div><button type="button" class="x drawerx dxleft" data-drawershut title="Collapse" aria-label="Collapse this side bar">«</button><button type="button" class="x drawerx dxright" data-drawershut title="Collapse" aria-label="Collapse this side bar">»</button>`);
}
/* the widths of these side bars, dragged at their edges as in Explore; kept per page (the basket and My requests apart) */
const sideKey = pp => location.hash.split("?")[0] + (pp.dataset.tab ? ":" + pp.dataset.tab : "");
function sideWidth(grid, side, px, keep) {
  const box = grid.getBoundingClientRect(), other = side === "left" ? $(":scope > .procside", grid) : $(":scope > .procfilters", grid);
  const most = box.width - (other ? other.getBoundingClientRect().width : 0) - 320, w = Math.round(Math.max(side === "left" ? 180 : 240, Math.min(px, most)));
  grid.style.setProperty(`--pw-${side}`, w + "px");
  if (keep) { const all = read("pwidths", {}), k = sideKey(grid.closest(".procpage")); all[k] = { ...all[k], [side]: w }; try { localStorage.setItem("hypso.pwidths", JSON.stringify(all)); } catch { /* */ } }
}
let pdrag = null;
document.addEventListener("pointerdown", e => {
  const g = e.target.closest(".pgrip"); if (!g || e.button) return;
  const grid = g.parentElement, side = g.dataset.pgrip, at = x => side === "left" ? x - grid.getBoundingClientRect().left : grid.getBoundingClientRect().right - x;
  const now = $(`:scope > ${side === "left" ? ".procfilters" : ".procside"}`, grid).getBoundingClientRect().width;
  pdrag = { g, grid, side, at, off: at(e.clientX) - now }; g.setPointerCapture(e.pointerId); g.classList.add("on"); e.preventDefault();
});
document.addEventListener("pointermove", e => { if (pdrag) sideWidth(pdrag.grid, pdrag.side, pdrag.at(e.clientX) - pdrag.off); });
const pdrop = () => { if (!pdrag) return; const { g, grid, side } = pdrag; pdrag = null; g.classList.remove("on"); sideWidth(grid, side, $(`:scope > ${side === "left" ? ".procfilters" : ".procside"}`, grid).getBoundingClientRect().width, true); };
document.addEventListener("pointerup", pdrop); document.addEventListener("pointercancel", pdrop);
document.addEventListener("dblclick", e => {
  const g = e.target.closest(".pgrip"); if (!g) return; const grid = g.parentElement, side = g.dataset.pgrip; grid.style.removeProperty(`--pw-${side}`);
  const all = read("pwidths", {}), k = sideKey(grid.closest(".procpage")); if (all[k]) { delete all[k][side]; try { localStorage.setItem("hypso.pwidths", JSON.stringify(all)); } catch { /* */ } }
});
document.addEventListener("keydown", e => {
  const g = e.target.closest?.(".pgrip"), d = { ArrowLeft: -20, ArrowRight: 20 }[e.key]; if (!g || !d) return; e.preventDefault();
  const grid = g.parentElement, side = g.dataset.pgrip, now = $(`:scope > ${side === "left" ? ".procfilters" : ".procside"}`, grid).getBoundingClientRect().width;
  sideWidth(grid, side, now + (side === "left" ? d : -d), true);
});
function sidePressed(pp) {                     /* the side bar buttons of the top bar pressed while their side bar shows */
  const grid = pp && $(":scope > .procgrid", pp); if (!grid) return;
  for (const b of pp.querySelectorAll(":scope > .procbar > .sidetoggle")) { const s = b.dataset.drawerside, on = narrow() ? grid.classList.contains(`open-${s}`) : !grid.classList.contains(`fold-${s}`); if (b.getAttribute("aria-pressed") !== String(on)) b.setAttribute("aria-pressed", String(on)); b.classList.toggle("on", on); }
}
window.addEventListener("resize", () => page.querySelectorAll(".procpage").forEach(sidePressed));
function sideFold(grid, side, shut) {             /* a side bar collapsed (« or ») or back (its button in the top bar), on a wide screen */
  grid.classList.toggle(`fold-${side}`, shut);
  if (side === "right" && grid.dataset.auto) { const p = $(":scope > .proccenter tr.reqrow.picked", grid); grid.dataset.shutfor = shut && p ? p.dataset.r || p.dataset.i : ""; window.dispatchEvent(new Event("resize")); return; }
  const all = read("pfolds", {}), k = sideKey(grid.closest(".procpage")); all[k] = { ...all[k], [side]: shut }; try { localStorage.setItem("hypso.pfolds", JSON.stringify(all)); } catch { /* */ }
  window.dispatchEvent(new Event("resize"));
}
const drawer = (grid, side) => { grid.classList.remove("open-left", "open-right"); if (side) grid.classList.add(`open-${side}`); sidePressed(grid.closest(".procpage")); };
document.addEventListener("click", e => {
  const b = e.target.closest("[data-drawerside]"), grid = e.target.closest(".procpage")?.querySelector(":scope > .procgrid"); if (!grid) return;
  if (b && !narrow()) return sideFold(grid, b.dataset.drawerside, !grid.classList.contains(`fold-${b.dataset.drawerside}`));
  if (b) { const s = b.dataset.drawerside; drawer(grid, grid.classList.contains(`open-${s}`) ? null : s); return; }
  if (e.target.closest("[data-drawershut]")) return drawer(grid, null);
});
document.addEventListener("click", e => {                 /* the × of the details closes its side bar (caught first: the × draws its panel again) */
  const grid = e.target.closest(".procside [data-qclose]") && e.target.closest(".procgrid");
  if (grid) setTimeout(() => narrow() ? drawer(grid, null) : sideFold(grid, "right", true), 0);
}, true);
document.addEventListener("click", e => {                 /* before the row's own click, which may draw the table again */
  const grid = narrow() && !e.target.closest("input, a, button") && e.target.closest(".qpage .proccenter tr.reqrow") && e.target.closest(".procpage").querySelector(":scope > .procgrid");
  if (grid) setTimeout(() => drawer(grid, "right"), 0);
}, true);
document.addEventListener("keydown", e => { if (e.key === "Escape") for (const g of page.querySelectorAll(".procgrid.open-left, .procgrid.open-right")) drawer(g, null); });
new MutationObserver(() => { for (const a of page.querySelectorAll(".procfilters")) foldSide(a); for (const pp of page.querySelectorAll(".procpage")) sideDrawers(pp); }).observe(page, { childList: true, subtree: true });
// ---------------------------------------------------------------- the account menu under the name
function userMenu() {
  const a = $("#account"), m = $("#usermenu"), u = state.user;
  a.setAttribute("aria-haspopup", u ? "menu" : "false"); a.setAttribute("aria-expanded", "false"); m.hidden = true;
  if (!u) { a.onclick = null; m.innerHTML = ""; return; }
  a.innerHTML = `${esc(u.name)} <span class="caret" aria-hidden="true">▾</span>`;
  const n = u.inbox || 0, item = (h, t, x = "") => `<a role="menuitem" href="${h}">${t}${x}</a>`;
  m.innerHTML = `<div class="who-head"><b>${esc(u.name)}</b><span class="mute small">${esc(kindOf(u))}</span></div>`
    + item("#/inbox", "Inbox", n ? ` <span class="badge bell">${n}</span>` : "") + `<hr>` + item("#/basket", "Basket and requests") + item("#/account/places", "Pins and regions") + item("#/favourites", "Favourites") + (mayRequest() || mayProcess() || u.role === "admin" ? item("#/setup", "Processing setup") + item("#/setups", "Processing setups") : "") + (["queue", "request", "process", "process_now", "start_processing", "approve_processing", "admin"].some(k => u.permissions?.includes(k)) || manages(u).includes("processing") ? item("#/queue", "Processing queue", manages(u).includes("processing") && u.decide ? ` <span class="badge bell">${u.decide}</span>` : "") : "")
    + (manages(u).includes("target") ? item("#/account/answer", "Target requests") : "")
    + `<hr>` + ACCOUNT_TABS.map(([k, t]) => item("#/account/" + k, t)).join("")
    + (u.role === "admin" ? `<hr>${item("#/admin", "Administration")}` : "") + `<hr><button type="button" role="menuitem" id="signout">Sign out</button>`;
  a.onclick = e => { e.preventDefault(); showUserMenu(m.hidden); };
  $("#signout").onclick = async () => { showUserMenu(false); await api("logout", { everywhere: false }).catch(() => {}); await whoAmI(); if (state.required) return location.reload(); location.hash = "#/"; };
}
function showUserMenu(open) { const m = $("#usermenu"); m.hidden = !open; $("#account").setAttribute("aria-expanded", open); if (open) $("a, button", m)?.focus(); }
document.addEventListener("click", e => { if (!$("#usermenu").hidden && !$("#who").contains(e.target)) showUserMenu(false); });
window.addEventListener("keydown", e => { if (e.key === "Escape" && !$("#usermenu").hidden) { showUserMenu(false); $("#account").focus(); } });
window.addEventListener("hashchange", () => showUserMenu(false));
// ---------------------------------------------------------------- small screens: sidebar or filters in a drawer
// two drawers, never both: the hamburger opens the site's menu (body.menu), the Tools or Parts button the page's side bar (body.drawer)
function setMenu(open) {
  if (open) setDrawer(false);
  document.body.classList.toggle("menu", open); $("#menu").setAttribute("aria-expanded", open);
}
function setDrawer(open) {
  if (open) setMenu(false);
  document.body.classList.toggle("drawer", open);
  document.querySelectorAll("[data-drawer], #hide-filters").forEach(b => b.setAttribute("aria-expanded", String(open)));
  if (open) $(".side [aria-current]")?.scrollIntoView({ block: "center" });
}
const drawn = () => document.body.classList.contains("menu") || document.body.classList.contains("drawer");
$("#menu").onclick = () => setMenu(!document.body.classList.contains("menu"));
$("#shade").onclick = () => { setMenu(false); setDrawer(false); };
window.addEventListener("keydown", e => { if (e.key === "Escape" && drawn()) { const m = document.body.classList.contains("menu"); setMenu(false); setDrawer(false); if (m) $("#menu").focus(); } });
window.addEventListener("hashchange", () => { setMenu(false); setDrawer(false); });
document.addEventListener("click", e => { if (e.target.closest("header nav a")) setMenu(false); if (e.target.closest(".side a")) setDrawer(false); if (e.target.closest("[data-drawer]")) setDrawer(!document.body.classList.contains("drawer")); });
// ---------------------------------------------------------------- light and dark: auto follows the system
const dark = matchMedia("(prefers-color-scheme: dark)"), picker = $("#theme");
function setTheme(mode) {
  document.documentElement.dataset.theme = mode === "auto" ? (dark.matches ? "dark" : "light") : mode;
  for (const m of state.maps) if (m.getLayer("sea")) { darkBase(m); showColours(m); m.setPaintProperty("sea", "background-color", css("--sea")); m.setPaintProperty("land", "fill-color", css("--land")); m.setPaintProperty("land", "fill-outline-color", css("--line")); }
}
const THEMES = ["auto", "light", "dark"], THEME_ICON = { auto: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>', light: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2v2.5M12 19.500v2.500M2 12h2.500M19.5 12H22M4.9 4.900l1.8 1.800M17.3 17.300l1.8 1.800M4.9 19.100l1.8-1.800M17.3 6.700l1.8-1.8"/>', dark: '<path d="M20 14.200A8.3 8.3 0 0 1 9.8 4a8.3 8.3 0 1 0 10.2 10.200z"/>' };
const THEME_TEXT = { auto: "as the device", light: "light", dark: "dark" };
let mode = read("theme", "auto"); if (!THEMES.includes(mode)) mode = "auto";
const modeNext = () => THEMES[(THEMES.indexOf(mode) + 1) % 3];
function showMode() {
  picker.innerHTML = `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${THEME_ICON[mode]}</svg>`;
  picker.title = `Colours: ${THEME_TEXT[mode]}. Click for ${THEME_TEXT[modeNext()]}`; picker.setAttribute("aria-label", picker.title); setTheme(mode);
}
picker.onclick = () => { mode = modeNext(); try { localStorage.setItem("hypso.theme", JSON.stringify(mode)); } catch { /* */ } showMode(); };
dark.addEventListener("change", () => setTheme(mode)); showMode();
function fail(e, good = false) {
  const box = $("#error"), text = String((e && e.message) || e || "unknown error"); box.classList.toggle("info", good); box.setAttribute("role", good ? "status" : "alert");
  box.innerHTML = `<span>${esc(text)}</span><button type="button" aria-label="Dismiss">×</button>`; box.hidden = false; $("button", box).onclick = () => { box.hidden = true; };
}
function inform(text) { fail(text, true); }           /* the same box in green: news, not a problem */
function okText(el, text) { if (!el) return; el.classList.add("ok"); el.textContent = text; }   /* a form's message line in green */
window.addEventListener("unhandledrejection", e => fail(e.reason)); window.addEventListener("error", e => { if (/^ResizeObserver loop/.test(e.message || "")) return; fail(e.error || e.message); });   /* the browser's notice that a resize was put off to the next frame: harmless */
$("#basket-button").onclick = () => { location.hash = "#/basket"; }; window.addEventListener("hashchange", route);
const loading = load(); loading.catch(() => {});        /* the catalog at once, beside who is signed in (without an account where one is required it fails: not used then) */
whoAmI().then(() => {
  if (state.required && !state.user) { keep(); return route(); }
  return loading.then(() => { keep(); route(); if (demo) demo.page(async () => { await whoAmI(); await loadSets(); route(); }).catch(fail); });
}).catch(fail);
