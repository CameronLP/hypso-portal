// HYPSO Data Portal, capture.js: datasets (also one's own), capture pages, product pages, data sheets, charts.
import { $, METHODS, VIEW_ONLY, api, applyGeo, capturePath, geoNow, basket, basketable, bounds, day, elsewhereMenu, esc, favButton, filesOf, hasPicture, heading, hideMenu, hideNote, hideOf, kind, loadSets, localTime, mapOnly, mayProcess, mayRequest, orderId, page, percent, pictureUrl, productNow, rateMenu, read, size, stamp, state, tags, title, toggleBasket, url, useKey, viewOnly } from "./core.js";
import { saveText, serverUrl } from "./basket.js";
import { SITES_TOO, centreButton, makeMap, mapBox, ready, showSites, wireBase, wireGlobe, wireGoto, wireShow, wireWide, zoomButton } from "./maps.js";
import { fmtValue, loadStats, pictureNote, pictureOf, pixelTools, productLabel, productOptions, rgbControls, rgbOverlay, rgbStart, variantBadge, wireRgb } from "./pictures.js";
import { provOf, uniq, processedAt } from "./explore.js";
import { onForm } from "./session.js";
import { blank, colResize } from "./tables.js";
import { serverCaptures } from "./processing.js";
import { ago, madeOn, releaseOf } from "./requests.js";
import { asPair, captureCite, datasetCard, homeTable, setCite, wireCopy } from "./pages.js";
import { notFound, okText, route } from "../app.js";
import { captureValidation, validationOf } from "./validation.js";


// ---------------------------------------------------------------- one capture
const productStem = c => (c.files.find(p => p.level === "L1C")?.file || "").split("/").pop().replace(/\.L1C.*$/, "");
/* how far a capture got here: c.level is the highest level of its products (catalog), processed = an L1C or more */
const LEVEL_TEXT = { L1A: "not processed: only the L1A is here (its outline is from the L1A)", L1B: "not finished: up to L1B (radiance), no L1C",
  L1C: "processed: up to L1C (reflectance)", L2A: "processed: up to L2A (atmospherically corrected)", L2B: "processed: up to L2B (derived products)" };
export const levelText = c => LEVEL_TEXT[c.level] || (c.processed ? "processed" : "not processed");
function facts(c) {
  const pct = v => v == null ? "unknown" : (100 * v).toFixed(0) + "%";
  return `<table><tr><th>Granule name</th><td>${esc(c.name)}</td></tr>${productStem(c) ? `<tr><th>Product name</th><td>${esc(productStem(c))}</td></tr>` : ""}<tr><th>UTC time</th><td>${esc(stamp(c))}</td></tr>${localTime(c) ? `<tr><th>Local time</th><td>${esc(localTime(c))}</td></tr>` : ""}<tr><th>Satellite</th><td>${esc(c.satellite || "unknown")}</td></tr><tr><th>Target</th><td>${esc(c.target)}</td></tr>
    ${c.lat != null && c.georeferencing ? `<tr><th>Centre</th><td>${c.lat}, ${c.lon}</td></tr><tr><th>Georeferencing</th><td>${georefRow(c)}${c.processed ? "" : " <span class=\"mute\">(from the L1A)</span>"}</td></tr>
    <tr><th>Sun, sensor zenith</th><td>${c.solar_zenith?.toFixed(0)}°, ${c.sensor_zenith?.toFixed(0)}°</td></tr>` : ""}${c.processed ? `<tr><th>Cloud, land, saturated</th><td>${pct(c.cloud)}, ${pct(c.land)}, ${pct(c.saturated)}</td></tr>${c.corrupted ? `<tr><th>Corrupted lines</th><td>${pct(c.corrupted)} of the capture (masked)</td></tr>` : ""}` : ""}
    <tr><th>Processing</th><td>${esc(levelText(c))}</td></tr>
    ${c.sites.length ? `<tr><th>Matchup sites</th><td>${c.sites.map(s => `${esc(s.network)}: ${esc(s.name.replace(/_/g, " "))} (${s.lat.toFixed(3)}, ${s.lon.toFixed(3)})`).join("<br>")}</td></tr>` : ""}${[["calibration", "Calibration"], ["package", "HYPSO package"], ["processed", "Processed on"]].map(([k, t]) => provOf(c, k).length ? `<tr><th>${t}</th><td>${esc(k === "processed" ? processedAt(c) : provOf(c, k).join(", "))}</td></tr>` : "").join("")}${(sets => sets.length ? `<tr><th>Datasets</th><td>${sets.map(d => `<a href="#/datasets/${encodeURIComponent(d.dataset)}">${esc(d.dataset)}</a>${d.matchups ? ` <span class="tag">${d.matchups} matchup${d.matchups > 1 ? "s" : ""}</span>` : ""}`).join(", ")}</td></tr>` : "")(c.datasets.filter(d => state.datasets.some(x => x.name === d.dataset)))}</table>`;   /* none: only in the library */
}
function fileTable(c, dataset) {
  return `<table><thead><tr><th>File</th><th>Release</th><th></th></tr></thead>${filesOf(c, dataset).sort((a, b) => a.file < b.file ? -1 : 1).map(p => `<tr><td><a href="${url(c, p.file, dataset)}" download>${esc(kind(p) || p.file)}</a></td><td>${esc(p.release_label || "")}</td><td class="n">${size(p.size)}</td></tr>`).join("")}</table>`;
}
// datasets of users
export const setOf = id => state.sets.find(x => String(x.id) === String(id));
// a readable address for a dataset of users: #/user/<owner>/<name in small letters, words joined by ->; set=<id> when its
// owner has two of that name
export const setSlug = n => String(n).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "") || "dataset";
export const setByPath = (owner, slug) => { const l = state.sets.filter(x => x.owner === owner && setSlug(x.name) === slug); return l.length === 1 ? l[0] : null; };
export const setPath = x => x.owner && setByPath(x.owner, setSlug(x.name)) === x ? `user/${encodeURIComponent(x.owner)}/${setSlug(x.name)}` : null;
export const setHref = x => { const p = setPath(x); return p ? `#/${p}` : `#/captures?set=${x.id}`; };
const mayMakeSets = () => state.user && state.may === "order";
export function datasetMenu(names, label = "Add to dataset") { // a menu that adds captures to a dataset one may edit, or makes a new one
  if (!mayMakeSets() || !names) return "";
  return `<details class="setmenu"><summary>${label}</summary><div></div></details>`;
}
export function wireSetMenu(el, names) {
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
export async function setPage(id) {
  const x = setOf(id); if (!x) { page.innerHTML = `<div class="home"><h1>Not found</h1><p>This dataset does not exist or is not shared with you.${state.user ? "" : ' <a href="#/account">Sign in</a>'} <a href="#/datasets">Datasets</a></p></div>`; return; }
  location.replace(setHref(x));     /* a dataset of users is shown in Explore: its captures, and the dataset itself at the top of Filters */
}
/* the sections of a dataset of users in Explore's Filters, while it is shown: about it, managing it (its owner), citing it */
export function setSections(x) {
  const known = x.captures.map(n => state.byName.get(n)).filter(Boolean);
  return `<details class="regions fsec setsec" data-fold="flt-set" open><summary>${esc(x.name)}</summary><p class="mute small">${x.mine ? "Yours" : `By ${esc(x.owner)}`}, ${x.everyone ? "for everyone" : x.mine ? (x.people.length ? `shared with ${x.people.length}` : "private") : `shared with you${x.edit ? ", you may edit" : ""}`}; ${x.captures.length} capture${x.captures.length === 1 ? "" : "s"}, changed ${esc(ago(x.changed))}. One of the <a href="#/datasets">datasets</a>.</p>${x.description ? `<p class="pre small">${esc(x.description)}</p>` : ""}<div class="qbtns">${known.some(basketable) ? `<button type="button" data-setbasket>Add all to basket</button>` : ""}${mayMakeSets() ? `<button type="button" data-setcopy>Copy as mine</button>` : ""}${!x.mine && x.everyone && x.name !== "Favourites" && state.user?.role === "admin" ? `<button type="button" data-setdel>Delete</button>` : ""}</div>${x.captures.length > known.length ? `<p class="mute small">${x.captures.length - known.length} of its captures are not in the catalog.</p>` : ""}<p class="problem" role="alert" data-setproblem></p></details>
    ${x.mine ? `<details class="regions fsec setsec" data-fold="flt-setmanage"><summary>Manage</summary><form data-setedit><label for="sname">Name</label><input id="sname" name="name" maxlength="80" required value="${esc(x.name)}" ${x.favourites ? `readonly title="Favourites keeps its name"` : ""}><label for="sdesc">Description</label><textarea id="sdesc" name="description" rows="3" maxlength="2000">${esc(x.description)}</textarea>${state.user.publishes || x.everyone ? `<label class="check"><input type="checkbox" name="everyone" value="1" ${x.everyone ? "checked" : ""}> Visible to everyone</label>` : "<p class='mute small'>Making datasets visible to everyone needs a privilege that an admin can give.</p>"}<p class="problem" role="status"></p><button class="primary">Save</button></form>
      <label>Shared with</label>${x.people.length ? `<ul class="people">${x.people.map(p => `<li><b>${esc(p.name)}</b><select data-person="${esc(p.name)}" aria-label="Rights of ${esc(p.name)}"><option value="look" ${p.edit ? "" : "selected"}>Can look</option><option value="edit" ${p.edit ? "selected" : ""}>Can add and remove captures</option></select><button type="button" data-off="${esc(p.name)}">Remove</button></li>`).join("")}</ul>` : "<p class='mute small'>Nobody yet.</p>"}<form data-setshare><input name="user" placeholder="Account name" aria-label="Account name" maxlength="32" required><select name="edit" aria-label="Rights"><option value="">Can look</option><option value="1">Can add and remove captures</option></select><button>Share</button><span class="problem" role="alert"></span></form>
      ${x.favourites ? `<p class="mute small">Favourites cannot be deleted: it holds the captures with a heart. Take the hearts off to empty it.</p>` : `<button type="button" data-setdel>Delete this dataset</button>`}</details>` : ""}
    <details class="regions fsec setsec" data-fold="flt-setcite" data-shut><summary>Cite</summary>${setCite(x, known)}</details>`;
}
export function wireSetSections(box, x, redo) {           // redo(): drawn again, after a change
  const act = async (a, d, after) => { try { const r = await api("sets/" + a, d); await loadSets(); (after || redo)(r); } catch (e) { $("[data-setproblem]", box).textContent = e.message; } };
  box.querySelectorAll("details[data-fold]").forEach(d => { d.open = read("fold." + d.dataset.fold, !d.hasAttribute("data-shut")); }); wireFolds(box); wireCopy(box);
  const on = (s, fn) => { const b = $(s, box); if (b) b.onclick = fn; };
  on("[data-setbasket]", e => { const n = x.captures.map(k => state.byName.get(k)).filter(c => c && basketable(c)).map(c => c.name); if (toggleBasket(n, true)) e.target.textContent = `${n.length} in the basket`; });
  on("[data-setcopy]", () => act("add", { name: `${x.name} (copy)`.slice(0, 80), description: x.description, captures: x.captures }, r => { const y = setOf(r.id); location.hash = y ? setHref(y) : `#/captures?set=${r.id}`; }));
  box.querySelectorAll("[data-setdel]").forEach(b => b.onclick = () => { if (confirm(`Delete the dataset ${x.name}? Captures and their files stay.`)) act("delete", { id: x.id }, () => { location.hash = "#/datasets"; }); });
  if (!x.mine) return;
  onForm($("[data-setedit]", box), async f => { await api("sets/change", { id: x.id, name: f.name, description: f.description, everyone: $("[data-setedit] [name=everyone]", box) ? !!f.everyone : x.everyone }); await loadSets(); redo(); okText($("[data-setedit] .problem", box), "Saved."); });
  onForm($("[data-setshare]", box), async f => { await api("sets/share", { id: x.id, user: f.user, edit: !!f.edit }); await loadSets(); redo(); });
  box.querySelectorAll("[data-person]").forEach(i => i.onchange = () => act("share", { id: x.id, user: i.dataset.person, edit: i.value === "edit" }));
  box.querySelectorAll("[data-off]").forEach(b => b.onclick = () => act("share", { id: x.id, user: b.dataset.off, off: true }));
}
const setCard = x => `<div class="card"><h3><a href="${setHref(x)}">${esc(x.name)}</a></h3><p>${esc(x.description.slice(0, 200))}</p><p class="mute">${x.captures.length} captures, ${x.mine ? (x.everyone ? "yours, for everyone" : x.people.length ? `yours, shared with ${x.people.length}` : "yours, private") : `by ${esc(x.owner)}${x.edit ? ", you may edit" : ""}`}</p></div>`;
export function datasetsPage() {
  const mine = state.sets.filter(x => x.mine), shared = state.sets.filter(x => !x.mine && x.shared), open = state.sets.filter(x => !x.mine && !x.shared), part = (t, l, none = "") => l.length || none ? `<h2 id="ds-${setSlug(t)}">${t}</h2>${l.length ? `<div class="cards">${l.map(setCard).join("")}</div>` : `<p class="mute">${none}</p>`}` : "";
  page.innerHTML = `<div class="home"><div class="row"><h1>Datasets</h1>${asPair("sets")}</div><div id="setcards"><div class="cards">${state.datasets.map(datasetCard).join("")}</div>${viewOnly ? "" : part("For everyone, by users", open)}${part("Shared with me", shared)}${state.user ? part("My datasets", mine, "None yet.") : ""}</div><div id="settable"></div>${state.user || state.demo || viewOnly ? "" : `<p class="mute"><a href="#/account">Sign in</a> to make your own datasets.</p>`}
    ${mayMakeSets() ? `<form class="row save" id="newset"><input name="name" placeholder="Name of a new dataset" maxlength="80" required><input name="description" placeholder="Description" maxlength="2000">${state.user.publishes ? `<label class="check"><input type="checkbox" name="everyone" value="1"> For everyone</label>` : ""}<button class="primary">Make dataset</button><span class="problem" role="alert"></span></form>` : ""}<p><a href="#/captures">All captures, whatever the dataset</a></p></div>`;
  const kind = x => x.mine ? "mine" : x.shared ? "shared with me" : "for everyone", when2 = t => t ? new Date(t * 1000).toISOString().slice(0, 10) : "", spanOf = names => { const d = names.map(n => state.byName.get(n)).filter(Boolean).map(c => day(c.time)).sort(); return [d[0] || "", d[d.length - 1] || ""]; };
  const rows = [...state.datasets.map(d => ({ title: d.title, href: `#/datasets/${encodeURIComponent(d.name)}`, kind: "portal", owner: "", captures: d.captures, first: d.first ? day(d.first) : "", last: d.last ? day(d.last) : "", matchups: d.matchups, changed: "", text: d.description })), ...state.sets.map(x => { const [a, b] = spanOf(x.captures); return { title: x.name, href: `#/sets/${x.id}`, kind: kind(x), owner: x.owner, captures: x.captures.length, first: a, last: b, matchups: x.captures.reduce((n, c) => n + (state.byName.get(c)?.matchups || 0), 0), changed: when2(x.changed), text: x.description }; })];
  homeTable($("#settable"), [["Dataset", r => r.title, null, r => r.href], ["Kind", r => r.kind], ["Owner", r => r.owner], ["Captures", r => r.captures], ["First", r => r.first], ["Last", r => r.last], ["Matchups", r => r.matchups], ["Changed", r => r.changed], ["Description", r => r.text]], rows);
  const as = v => { $("#setcards").hidden = v === "table"; $("#settable").hidden = v !== "table"; page.querySelectorAll("[data-home=sets] button").forEach(b => { b.classList.toggle("on", b.dataset.as === v); b.setAttribute("aria-pressed", String(b.dataset.as === v)); b.onclick = () => { try { localStorage.setItem("hypso.setsAs", JSON.stringify(b.dataset.as)); } catch { /* */ } as(b.dataset.as); }; }); }; as(read("setsAs", "tiles") === "table" ? "table" : "tiles");
  if (/[?&]mine\b/.test(location.hash)) { const h = $("#ds-my-datasets") || $("#ds-for-everyone-by-users"); if (h && $("#setcards").hidden === false) h.scrollIntoView({ block: "start" }); else if (h) { $("#settable").hidden = true; $("#setcards").hidden = false; h.scrollIntoView({ block: "start" }); } }   /* from the front page: straight to one's own */
  if ($("#newset")) onForm($("#newset"), async f => { const r = await api("sets/add", { name: f.name, description: f.description, everyone: !!f.everyone, captures: [] }); await loadSets(); location.hash = `#/sets/${r.id}`; });
}
const orderButton = c => basketable(c) ? `<button type="button" class="primary" data-order aria-pressed="${basket.items.has(c.name)}" title="${basket.items.has(c.name) ? "In the basket: click to take it out" : c.processed ? "To download it, with others" : "To have it processed, with others"}">${basket.items.has(c.name) ? "✓ In basket" : "Add to basket"}</button>` : "";
export function panel(c, dataset) {
  const link = `#/${dataset ? "datasets/" + encodeURIComponent(dataset) + "/" : ""}captures/${encodeURIComponent(c.name)}`;
  return `<div class="panel card"><div class="row nowrap"><b>${heading(c)}</b><button type="button" class="x" data-unselect aria-label="Close this capture" title="Close (Esc)">×</button></div><div class="sub mute">${esc(c.name)}</div>${tags(c, true)}<p class="hidnote small" data-hidnote="${esc(c.name)}" ${hideOf(c.name) ? "" : "hidden"}>${hideNote(c)}</p><div class="actions"><a class="button primary" href="${link}">Open capture</a>${orderButton(c)}${datasetMenu([c.name])}<div class="rateline">${favButton(c)}${rateMenu(c, true)}${hideMenu(c)}</div></div><div class="rateslot" hidden></div>${c.hasImages ? `<figure class="pics"><span class="picbox"><img alt="" src=""><span class="lackmark" hidden></span></span><figcaption><select class="picprod" aria-label="What the picture shows" title="What the picture shows (Explore's choice above the map when you open a capture)">${productOptions("l1c", [c]).replace(/ \(\d+\)<\/option>/g, "</option>")}</select><span class="picwhat"></span></figcaption></figure>` : ""}${facts(c)}</div>`;
}
export function wirePicture(fig, c, fixed, first) {          // the picture of a capture's panel: a product (its own menu too), click it (or ⤢) to look at it closely
  const img = $("img", fig), sel = $(".picprod", fig); let k = "l1c";
  const show = want => { const p = pictureOf(c, want, fixed); if (!p) return; k = p.k; img.src = p.src; img.alt = `${productLabel(k)} of ${c.name}, north up`; sel.value = k; $(".picwhat", fig).textContent = "reprojected, north up"; const m = $(".lackmark", fig); fig.classList.toggle("lacks", !!p.missing); m.hidden = !p.missing; m.textContent = p.missing ? `No ${productName(p.missing)}` : ""; fig.title = pictureNote(k, p.missing); };   /* as the tiles and the explode view: grey, "No ..." */
  sel.onchange = () => { show(sel.value); sel.blur(); }; show(first);
  const look = () => picViewer([{ title: "North up", src: pictureOf(c, k, fixed).src, note: `${productLabel(k)}: reprojected to Web Mercator, north up` }, { title: "As recorded", src: pictureOf(c, k, fixed, false).src, note: `${productLabel(k)}: the swath as the instrument recorded it, in no map projection` }], 0, heading(c));
  fig.insertAdjacentHTML("afterbegin", `<button type="button" class="enlargebtn onpic" title="Look closely: zoom in, move around" aria-label="Enlarge the picture"><svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/></svg></button>`);
  $(".enlargebtn", fig).onclick = look; img.onclick = look; img.classList.add("canzoom"); img.title = "Click to look closely";
  return show;
}
export function wirePanel(el, c, done, unselect) { const x = $("[data-unselect]", el); if (x) x.onclick = unselect; const b = $("[data-order]", el); if (b) b.onclick = () => { toggleBasket([c.name], !basket.items.has(c.name)); b.textContent = basket.items.has(c.name) ? "✓ In basket" : "Add to basket"; b.title = basket.items.has(c.name) ? "In the basket: click to take it out" : c.processed ? "To download it, with others" : "To have it processed, with others"; b.setAttribute("aria-pressed", String(basket.items.has(c.name))); done && done(); }; }
// A sidebar as in the capture reports: overview, downloads, quality ..., then the products of each level, with their
// variables (figures and listing) and metadata. Products and downloads come from the catalog, so every processed capture
// has them; the analysis (page.json) fills in the rest when it has been made.
const DESCRIPTIONS = { L1A: "Raw counts as downlinked", L1C: "Top-of-atmosphere reflectance, calibrated and georeferenced", RRS: "Remote-sensing reflectance above water", RHOS: "Surface reflectance", AUX: "Intermediate results of the atmospheric correction: geometry, flags, transmittances", BGC: "Chlorophyll-a and suspended matter", IOP: "Inherent optical properties", LANDVI: "Land vegetation indices: NDVI, EVI and SAVI" };
const productKey = p => p.level.startsWith("L1") ? p.level.toLowerCase() : `${p.level === "L2A" && p.grp !== "AUX" ? "l2a_" : ""}${p.grp.toLowerCase()}_${p.method}`;
const about = p => DESCRIPTIONS[p.grp || p.level] || "";
function figureProduct(f, m) {             // the product a figure of a method's section belongs to
  const n = f.src || f.csv || "", t = f.title;
  if (/^comparison\//.test(n) || /before and after/.test(t)) return "comparison";
  if (/AOD/.test(t) || /^indices\//.test(n)) return "indices";
  if (/^iop_products\//.test(n) || /^(adg|apg|aph|bbp|bp)\b/.test(t)) return `iop_${m}`;
  if (/^bgc_products\//.test(n)) return `bgc_${m}`;
  if (/^landvi_products\//.test(n)) return `landvi_${m}`;
  if (/Rrs_/.test(n)) return `l2a_rrs_${m}`;
  return /rhos_/.test(n) ? `l2a_rhos_${m}` : "indices";
}
// a product made with other settings than the defaults (e.g. unmasked) next to the default one: its own page, its label in the title
const pageKey = (p, files) => productKey(p) + (twinOf(p, files) ? "." + p.label : "");   // the plain key when there is no default one beside it
const twinOf = (p, files) => !!p.label && !p.level.startsWith("L1") && files.some(x => x !== p && !x.label && productKey(x) === productKey(p));   // the report describes the default one
const hasRgb = p => p.level === "L1A" || p.level === "L1C" || (p.level === "L2A" && ["RRS", "RHOS"].includes(p.grp));
function captureTree(c, files, made, matched) {
  const sec = id => made && made.sections.find(x => x.id === id), figs = m => sec(m)?.figures || [], leaf = (id, title) => ({ id, title });
  const main = files.filter(p => p.level && !(p.level.startsWith("L1") && p.label)), levels = l => main.filter(p => p.level.startsWith(l));
  const pages = p => ({ title: (p.grp ? `${p.level} ${p.grp}` : p.level) + (p.label && !p.level.startsWith("L1") ? ` (${p.label})` : ""), children: [...(hasRgb(p) && !twinOf(p, main) ? [leaf(pageKey(p, main) + "_rgb", "RGB")] : []), leaf(pageKey(p, main) + "_variables", "Variables"), leaf(pageKey(p, main) + "_metadata", "Metadata")] });
  const methods = [...new Set(levels("L2").map(p => p.method))].sort((a, b) => (a !== "ocsmart") - (b !== "ocsmart") || (a < b ? -1 : 1));
  return [leaf("overview", "Capture Overview"), leaf("downloads", viewOnly ? "Downloads" : "Data Downloads"),
    ...[["quality", "Quality & Masks"], ["geometry", "Viewing Geometry"], ["provenance", "Processing Provenance"], ["metadata", "Capture Metadata"]].filter(([id]) => sec(id)).map(x => leaf(...x)),
    { title: "Level 1", open: true, children: levels("L1").sort((a, b) => a.level < b.level ? -1 : 1).map(pages) },
    { title: "Level 2", open: true, children: methods.map(m => ({ title: METHODS[m] || m, children: [...levels("L2").filter(p => p.method === m).sort((a, b) => kind(a) < kind(b) ? -1 : 1).map(pages),
        ...[["indices", "AOD"], ["comparison", "Comparison with L1C"]].filter(([k]) => figs(m).some(f => figureProduct(f, m) === k)).map(([k, t]) => leaf(`${m}_${k}`, t))] })) },
    ...(sec("compare") || matched ? [{ title: "Comparison", open: true, children: [...(sec("compare") ? [leaf("compare", "Methods")] : []), ...(matched ? [leaf("validation", "In-situ matchups")] : [])] }] : []),
    leaf("cite", "Cite this capture")].filter(n => n.id || n.children.length);
}
const leaves = (nodes, up = []) => nodes.flatMap(n => n.children ? leaves(n.children, [...up, n.title]) : [{ ...n, up }]);
function treeHtml(nodes, base, here) {
  const holds = n => n.id === here || (n.children || []).some(holds);
  return nodes.map(n => n.children ? `<details ${n.open || holds(n) ? "open" : ""}><summary>${esc(n.title)}</summary><div class="kids">${treeHtml(n.children, base, here)}</div></details>`
    : `<a href="${n.href || base + (n.id === "overview" ? "" : "/" + n.id)}" ${n.id === here ? 'aria-current="page"' : ""}>${esc(n.title)}</a>`).join("");
}
/* TODO 164: a capture processed with both georeferencings: which one its map, pictures, values and facts show (the same
   choice as Explore's Georeferencing shown); one without the version chosen says that its own is shown */
const GEO_NAME = { direct: "Direct", indirect: "Indirect" }, GEO_TIP = { direct: "Direct georeferencing: positions from the satellite's position and attitude only, can be kilometres off", indirect: "Indirect georeferencing: positions matched to a map by the ground processing" };
const geoKinds = c => [...new Set([c.georeferencing || "indirect", ...Object.keys(c.versions || {})])];
/* Georeferencing shown, for a capture made both ways: a select among the tools of the head, as in Explore's View (one setting for both) */
function geoSelect(c) {
  if (!c.versions) return "";
  return `<span class="tg tggeo"><select id="geoshown" aria-label="Georeferencing shown" title="Which georeferencing the map, pictures, values and facts of this capture are of. ${GEO_TIP.indirect}. ${GEO_TIP.direct}. The same choice as Georeferencing shown in Explore">${geoKinds(c).map(k => `<option value="${k}" ${k === geoNow(c) ? "selected" : ""}>${GEO_NAME[k]} georeferencing</option>`).join("")}</select></span>`;
}
const georefRow = c => geoKinds(c).map(k => `${GEO_NAME[k] || esc(k)}${k === "direct" ? " (can be km off)" : ""}${c.versions && k === geoNow(c) ? " <span class=\"mute\">(shown)</span>" : ""}`).join(c.versions ? ", and " : "");
export async function capturePage(name, dataset, tab = "overview") {
  const c = state.byName.get(name); if (!c) return notFound();
  if (dataset && !c.datasets.some(d => d.dataset === dataset)) return notFound();
  const list = state.captures.filter(x => !dataset || x.datasets.some(d => d.dataset === dataset)), same = read("sameTarget", false), walk = same ? list.filter(x => x.target === c.target) : list, i = walk.indexOf(c), targets = list.filter(x => x.target === c.target).length;
  const base = x => `#/${dataset ? "datasets/" + encodeURIComponent(dataset) + "/" : ""}captures/${encodeURIComponent(x.name)}`;
  const at = location.hash, from = reportBase(c, dataset), [made, val] = await Promise.all([from ? pageOf(from) : null, c.processed ? validationOf(c) : null]);
  if (location.hash !== at) return;
  const files = c.processed ? filesOf(c, dataset) : [], tree = captureTree(c, files, made, !!(val?.captures?.includes(c.name) || val?.unmatched?.[c.name])), all = leaves(tree), now = all.find(l => l.id === tab && !l.href) || all[0];
  page.innerHTML = `<div class="capture-page"><div class="capture-head"><div class="row"><div><button type="button" class="drawerbtn" data-drawer aria-expanded="false" title="The parts of this capture">☰ Parts</button><h2>${heading(c)}</h2><div class="sub mute">${esc(c.name)}</div>${tags(c, true, { georef: false })}<p class="hidnote small" data-hidnote="${esc(c.name)}" ${hideOf(c.name) ? "" : "hidden"}>${hideNote(c)}</p><p class="capreqs small" id="capreqs" data-cap="${esc(c.name)}" hidden></p></div><div class="row captools">${geoSelect(c)}<span class="tg tgwalk"><span class="pair">${[["Newer", walk[i - 1], "‹ Newer"], ["Older", walk[i + 1], "Older ›"]].map(([k, x, t]) => x ? `<a class="button" href="${base(x)}" title="${k}: ${esc(title(x))}">${t}</a>` : `<span class="button off">${t}</span>`).join("")}</span><label class="check sametarget" title="Newer and Older go through the captures of ${esc(c.target)} only"><input type="checkbox" id="same" ${same ? "checked" : ""}> Same target <span class="mute small">${same ? `${i + 1} of ` : ""}${targets}</span></label></span><span class="tg tgmine">${favButton(c)}${rateMenu(c)}${hideMenu(c)}</span><span class="tg tggo"><a class="button" href="#/captures?${new URLSearchParams({ at: c.name })}" title="Where it is on the map, among the other captures">Show in Explore</a>${state.user?.servers?.[c.satellite] ? `<a class="button capsrv" hidden target="_blank" rel="noopener" data-name="${esc(c.name)}" data-sat="${esc(c.satellite)}" title="Its folder on the ${esc(c.satellite)} capture server, with the files as downlinked (opens in the NTNU network)">Open on ${esc(c.satellite)} server</a>` : ""}${elsewhereMenu(c)}</span><span class="tg tgtake">${datasetMenu([c.name])}${orderButton(c)}</span></div></div></div>
    <nav class="side" aria-label="Parts of this capture"><a class="backto" href="${esc(state.lastExplore || (dataset ? "#/datasets/" + encodeURIComponent(dataset) : "#/captures"))}">‹ ${state.lastExplore ? "Back to the captures" : dataset ? esc(state.datasets.find(d => d.name === dataset)?.title || dataset) : "All captures"}</a>${treeHtml(tree, base(c), now.id)}</nav>
    <div class="part"><p class="crumbs mute">${esc([...now.up, now.title].join(" / "))}</p><div id="tab"></div></div></div>`;
  document.title = `${title(c)} - ${c.name}`;
  $("#same").onchange = e => { try { localStorage.setItem("hypso.sameTarget", JSON.stringify(e.target.checked)); } catch { /* */ } route(); };
  wirePanel($(".capture-head"), c); wireSetMenu($(".capture-head"), [c.name]); captureRequests(c.name);
  { const g = $("#geoshown"); if (g) g.onchange = () => { try { localStorage.setItem("hypso.georefShown", JSON.stringify(g.value)); } catch { /* */ } applyGeo(); route(); }; }
  const el = $("#tab"), sec = id => made && made.sections.find(x => x.id === id);
  if (now.id === "overview") return overview(el, c, dataset, made, from, base(c));
  if (now.id === "cite") { el.innerHTML = `<div class="info">${captureCite(c, dataset)}</div>`; return wireCopy(el); }
  if (now.id === "downloads") return downloads(el, c, dataset, files, made, from);
  if (now.id === "validation") return captureValidation(el, c);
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
  p.innerHTML = `Processing requests with this capture: ${d.requests.map(r => `<a href="${r.own ? "#/requests" : "#/queue"}" data-openreq="${r.id}" title="${esc(r.methods.map(m => METHODS[m] || m).join(", "))}">request ${r.id}</a> <span class="mute">(${esc(r.status)}${r.own ? ", yours" : r.user ? `, ${esc(r.user)}` : ""})</span>`).join(", ")}`;
  p.hidden = false; p.onclick = e => { const a = e.target.closest("[data-openreq]"); if (a) state.reqOpen = +a.dataset.openreq; };
}
let lastPage = {};                           // the page.json in use: going from part to part reads it once
async function pageOf(from) {
  if (lastPage.from !== from || !lastPage.page) lastPage = { from, page: await fetch(from + "page.json").then(r => r.ok ? r.json() : null).catch(() => null) };
  return lastPage.page;
}
// Variables: the many bands of one quantity (rhot_379, rhot_382 ...) are one closed section
// metadata and variables as a spreadsheet: sorted by a click on a column, found by any word, long values wrapped, and as CSV
const cellText = v => v == null ? "" : typeof v === "object" ? (v.href ? v.text : JSON.stringify(v)) : String(v);   // {text, href, title}: a link showing its text
/* rows to CSV text (with a BOM for spreadsheets); a cell that could start a formula gets a quote first */
export const csvText = rows => "\ufeff" + rows.map(r => r.map(v => { v = cellText(v); if (/^[=+@\t\r-]/.test(v) && !isFinite(+v)) v = "'" + v; return /[",\n\r]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v; }).join(",")).join("\r\n") + "\r\n";
const fileName = name => String(name).replace(/[^A-Za-z0-9_.-]+/g, "_").replace(/^_+|_+$/g, "") || "table";
export function dataSheet(el, head, rows, { name = "table", group = -1, wrap = [], open = null, first = 400, tools: always = false, csv: saving = true } = {}) {   // csv false: no CSV button (values that may not be given out as files)
  const groups = group < 0 ? [] : uniq(rows, r => [r[group]]), tools = always || rows.length > 12, cmp = new Intl.Collator("en", { numeric: true }).compare; let key = -1, down = false, word = "", only = "", room = first, shownRows = [];
  const numeric = head.map((_, k) => rows.some(r => typeof r[k] === "number") && rows.every(r => blank(r[k]) || typeof r[k] === "number"));
  el.classList.add("datasheet"); el.innerHTML = `${tools ? `<div class="row sheetbar"><input type="search" placeholder="Find" aria-label="Find in ${esc(name)}">${groups.length > 1 ? `<select aria-label="${esc(head[group])}"><option value="">All ${rows.length}</option>${groups.map(g => `<option value="${esc(g)}">${esc(g)} (${rows.filter(r => r[group] === g).length})</option>`).join("")}</select>` : ""}<span class="mute small" data-n></span>${saving ? `<button type="button" class="csvbtn">CSV</button>` : ""}</div>` : state.may === "view" || !saving ? "" : `<div class="row sheetbar few"><button type="button" class="csvbtn" title="This table as a CSV file">CSV</button></div>`}<div class="sheet" tabindex="0" aria-label="${esc(name)}"><table></table></div>`;
  const found = () => { const q = word.toLowerCase().split(/\s+/).filter(Boolean), list = rows.filter(r => (!only || r[group] === only) && q.every(w => r.map(cellText).join(" ").toLowerCase().includes(w))); return key < 0 ? list : [...list].sort((a, b) => { const x = a[key], y = b[key]; return blank(x) || blank(y) ? blank(x) - blank(y) : (typeof x === "number" && typeof y === "number" ? x - y : cmp(cellText(x), cellText(y))) * (down ? -1 : 1); }); };
  const draw = () => {
    const list = found(); shownRows = list; if (tools) $("[data-n]", el).textContent = list.length === rows.length ? `${rows.length} rows` : `${list.length} of ${rows.length} rows`;
    $("table", el).innerHTML = `<thead><tr>${head.map((h, k) => `<th aria-sort="${k === key ? (down ? "descending" : "ascending") : "none"}"><button type="button" data-k="${k}">${esc(h)}<i>${k === key ? (down ? "▼" : "▲") : ""}</i></button></th>`).join("")}</tr></thead><tbody>${list.slice(0, room).map((r, i) => `<tr ${open && open(r, true) ? `class="canopen" data-i="${i}" tabindex="0"` : ""}>${r.slice(0, head.length).map((v, k) => { const t = cellText(v); return `<td class="${numeric[k] ? "n" : ""} ${wrap.includes(k) || t.length > 40 ? "long" : ""}">${v?.href ? `<a href="${esc(v.href)}" target="_blank" rel="noopener" ${v.title ? `title="${esc(v.title)}"` : ""}>${esc(t)}</a>` : /^https?:\/\/\S+$/.test(t) ? `<a href="${esc(t)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(t)}</td>`; }).join("")}</tr>`).join("") || `<tr><td colspan="${head.length}" class="mute">None.</td></tr>`}</tbody>${list.length > room ? `<tfoot><tr><td colspan="${head.length}"><button type="button" data-more>Show ${Math.min(1000, list.length - room)} more of ${list.length - room}</button></td></tr></tfoot>` : ""}`;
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
// a section that folds, and stays as it was left (per key, in this browser); open the first time unless shut
export const foldBox = (key, title, inner, note = "", shut = false) => `<details class="fold" data-fold="${esc(key)}" ${read("fold." + key, !shut) ? "open" : ""}><summary><h2>${title}</h2>${note ? `<span class="mute">${note}</span>` : ""}</summary>${inner}</details>`;
export const wireFolds = el => el.querySelectorAll("[data-fold]").forEach(d => d.ontoggle = e => { if (e.target === d) try { localStorage.setItem("hypso.fold." + d.dataset.fold, JSON.stringify(d.open)); } catch { /* */ } });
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
  const swaths = (f) => `swaths/${capturePath(c.name)}/${c._geo ? c._geo + "/" : ""}${key}${f}.webp`, there = key === "l1c" ? c.hasImages : state.swaths[c.name]?.products.includes(key);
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
  el.innerHTML = `<div class="row"><div><h3 style="margin:0">${esc(productName(key))}${georefOf(p.label)[0] && !p.level.startsWith("L1") ? ` (${esc(georefOf(p.label)[0])})` : ""}${georefTag(p.label)}</h3><p class="mute">${esc(about(p))}</p></div><a class="button" href="${url(c, p.file, dataset)}" download>Download (${size(p.size)})</a></div><div id="pvals"></div><div id="figs"></div>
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
/* a file label's georeferencing part (the last, "direct" or "indirect"): [the rest, it], shown as a tag beside the name */
const georefOf = label => { const parts = String(label || "").split("-").filter(Boolean), g = ["direct", "indirect"].includes(parts.at(-1)) ? parts.pop() : ""; return [parts.join("-"), g]; };
const georefTag = label => { const g = georefOf(label)[1]; return g ? ` <span class="tag georef" title="${g === "direct" ? "Direct georeferencing: positions from the satellite's position and attitude only, can be kilometres off" : "Indirect georeferencing: positions matched to a map by the ground processing"}">${g === "direct" ? "Direct" : "Indirect"}</span>` : ""; };
function downloads(el, c, dataset, files, made, from) {
  if (viewOnly) {                             // a copy for viewing: its pictures and the outline, not the data files
    const line = (title, href, note) => `<div class="line"><b>${esc(title)}</b> <span class="mute">${esc(note)}</span><span class="right"><a class="button keepdl" href="${href}" download>Download</a></span></div>`;
    el.innerHTML = `<p class="mute">${VIEW_ONLY} Its data files are not in it; the pictures and the outline are.</p>
      ${c.hasImages ? `<h3>Images</h3><div class="downloads">${line("RGB map", url(c, "images/map.webp", dataset), "Web Mercator, north up")}${line("Full RGB", url(c, "images/rgb.webp", dataset), "the swath as recorded")}${line("Thumbnail", url(c, "images/thumb.webp", dataset), "")}</div>` : ""}${footprintLines(c)}`;
    return wireFootprints(el, c);
  }
  if (state.may === "view") { el.innerHTML = `<p class="mute">${state.demo ? "Viewers cannot download: choose another person at the top to see the downloads." : "This account can view captures but not download files. " + (state.asking ? `<a href="#/ask">Request downloads</a>` : "An admin of the portal can change that.")}</p>`; return; }
  const group = (title, items) => items.length ? `<h3>${title}</h3><div class="downloads">${items.join("")}</div>` : "";
  const file = p => `<details data-file="${esc(p.file.split("/").pop())}"><summary><span class="tag">${esc(p.level)}</span> <b>${esc([p.grp || p.level, georefOf(p.label)[0]].filter(Boolean).join(" "))}</b> ${p.method ? `<span class="tag">${esc(METHODS[p.method] || p.method)}</span>` : ""}${georefTag(p.label)}${releaseOf(c, p.file) ? ` <span class="tag release" title="AC release: the checkout of the method that made this file (Explore filter: Processing and calibration, AC release)">${esc(releaseOf(c, p.file).replace(/^\S+ /, ""))}</span>` : ""}<span class="right">${madeOn(c, p.file) ? `<span class="mute small" title="Processed (UTC)">${madeOn(c, p.file)}</span> ` : ""}${size(p.size)} <a class="button" href="${url(c, p.file, dataset)}" download>Download</a></span></summary>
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
  verdict(geoNow(c) === "indirect" ? "ok" : "warn", "Position", geoNow(c) === "indirect" ? "Indirect georeferencing" : `${esc(GEO_NAME[geoNow(c)] || "Unknown")} georeferencing: can be km off`);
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
/* The Capture Overview's previews and statistics, from products.yaml (overview, kinds; in renders.json): by kind of product,
   for every AC method that has it, not by file names, so a new method or variable needs no change here. */
const OVERVIEW = { methods: ["ocsmart", "polymer", "acolite", "machi", "dps", "srem", "toybox"], previews: ["toa", "rgb", "chl", "spm", "vi", "masks", "aod"], per_method: 1, most: 14, statistics: ["chl", "spm"] };
const overviewSetting = () => ({ ...OVERVIEW, ...(state.renders.overview || {}) });
const NOT_METHODS = new Set(["toa", "compare", "quality", "geometry", "metadata", "provenance"]);
export const methodOrder = list => { const o = overviewSetting().methods || [], at = m => (o.indexOf(m) + 1 || 999); return [...list].sort((a, b) => at(a) - at(b) || (a < b ? -1 : 1)); };
const fileOf = f => f.src.split("/").at(-1);
function figurePage(src, m) {                         // the page of the capture that has the figure (as captureTree names them)
  const [top] = src.split("/"), file = src.split("/").at(-1);
  return top === "bgc_products" ? `bgc_${m}_variables` : top === "iop_products" ? `iop_${m}_variables` : top === "landvi_products" ? `landvi_${m}_variables` : top === "indices" ? `${m}_indices`
    : top === "spectral_analysis" ? `l2a_${/^rhos_/.test(file) ? "rhos" : "rrs"}_${m}_variables` : "quality";
}
function ofKind(kind, f) {                            // the figure shows that kind: its own figure name (RGBs), else <variable>_map.png
  const k = state.renders.kinds?.[kind] || {}, file = fileOf(f);
  if (k.figures) return new RegExp(k.figures, "i").test(file);
  const v = file.match(/^(.+)_map\.png$/);
  return !!(v && k.variables && new RegExp(k.variables, "i").test(v[1]));
}
/* the RGB camera's picture of a HYPSO-2 capture (TODO 129): fetched once from the capture server and shrunk (portal.common.previews),
   for who is signed in, as the servers' pictures on Capture processing; as the camera recorded it, not on the map (TODO 148) */
const cameraSrc = c => `api/preview/${encodeURIComponent(c.satellite)}/${encodeURIComponent(c.name)}/camera`;
function cameraBlock(c) {
  if (c.satellite !== "HYPSO-2" || !state.user) return "";
  return `<div class="row"><h3>RGB camera</h3></div><div class="previews camera"><a href="${cameraSrc(c)}" target="_blank" rel="noopener" title="The RGB camera's picture taken with this capture, as the camera recorded it: not turned to north and not placed on the map. Opens larger in a new tab."><img alt="The RGB camera's picture of this capture" src="${cameraSrc(c)}" data-camera><span>As recorded, not north up</span></a></div>`;
}
function wireCamera(el) {
  const im = $("[data-camera]", el); if (!im) return;
  im.onerror = () => { const box = im.closest(".previews"); if (box) box.outerHTML = `<p class="mute small">No RGB camera picture of this capture on the HYPSO-2 server, or the server did not answer.</p>`; };
}
function previews(c, dataset, made, from, base) {
  if (!made) return "";
  const o = overviewSetting(), K = state.renders.kinds || {}, sec = id => made.sections.find(x => x.id === id), figs = id => (sec(id)?.figures || []).filter(f => f.src), pick = [];
  const methods = methodOrder(made.sections.map(x => x.id).filter(id => !NOT_METHODS.has(id)));
  for (const what of o.previews || []) {
    if (what === "toa") { const f = figs("toa").find(f => /rgb_natural/.test(f.src)); if (f) pick.push([f, "l1c_variables", "L1C RGB"]); continue; }
    if (what === "masks") { const f = figs("quality").find(f => /mask_overlay/.test(f.src)); if (f) pick.push([f, "quality", "Masks"]); continue; }
    for (const m of methods)
      figs(m).filter(f => ofKind(what, f)).slice(0, o.per_method || 1).forEach(f => pick.push([f, figurePage(f.src, m),
        `${what === "rgb" ? `${METHODS[m] || m} RGB` : `${K[what]?.title || what}, ${METHODS[m] || m}`}${what === "rgb" || what === "aod" ? "" : ` (${fileOf(f).replace(/_map\.png$/, "")})`}`]));
  }
  const shown = pick.slice(0, o.most || 14);
  return shown.length ? `<div class="row"><h3>Analysis previews</h3>${zoomButton()}</div><div class="previews">${shown.map(([f, page, title]) => `<a href="${base}/${page}" title="${esc(f.title || title)}"><img loading="lazy" alt="" src="${from}${f.src.split("/").map(encodeURIComponent).join("/")}"><span>${esc(title)}</span></a>`).join("")}</div>` : "";
}
// the statistics of the products of the kinds asked (overview.statistics), per method: from the pictures' statistics (stats.json)
function productStats(c) {
  const o = overviewSetting(), F = state.renders.fields, have = state.renders.captures[c.name]?.fields || [];
  const keys = (o.statistics || []).flatMap(kind => methodOrder([...new Set(have.filter(k => F[k]?.kind === kind).map(k => F[k].method))]).flatMap(m => have.filter(k => F[k]?.kind === kind && F[k].method === m)));
  return keys.length ? `<div class="pstats" data-keys="${esc(keys.join(" "))}"></div>` : "";
}
function fillProductStats(c) {
  const el = $(".pstats"); if (!el) return;
  const keys = el.dataset.keys.split(" "), F = state.renders.fields, K = state.renders.kinds || {};
  loadStats().then(S => { const mine = S.captures[c.name] || {}, rows = keys.filter(k => mine[k]?.n);
    if (!document.body.contains(el) || !rows.length) return;
    el.innerHTML = `<h3>Water products</h3><table class="small"><thead><tr><th>Product</th><th>Method</th><th class="n">Median</th><th class="n">10 to 90 %</th><th class="n">Pixels</th></tr></thead><tbody>${rows.map(k => { const f = F[k], s = mine[k];
      return `<tr><td title="${esc(f.title)}">${esc(K[f.kind]?.title || f.kind)}${f.title.includes("(") ? ` <span class="mute">${esc(f.title.replace(/^[^(]*\(|\)$/g, ""))}</span>` : ""}</td><td>${esc(METHODS[f.method] || f.method)}</td><td class="n">${esc(fmtValue(s.p50, f))}</td><td class="n nowrap">${esc(`${+s.p10.toPrecision(3)} to ${fmtValue(s.p90, f)}`)}</td><td class="n">${s.n.toLocaleString("en")}</td></tr>`; }).join("")}</tbody></table>`; });
}
async function overview(el, c, dataset, made, from, base) {
  el.innerHTML = `<div class="capture"><div>
    <section class="latest" aria-label="Map">${mapBox("", [SITES_TOO, false], { selects: `<span class="pair ovmode" role="group" aria-label="Map or picture"><button type="button" data-ovmode="map" title="The capture on the map">Map</button><button type="button" data-ovmode="pic" title="The picture alone: zoom in to its pixels, north up or as recorded">Picture</button></span><select id="product" aria-label="What the picture shows" title="What the picture shows"></select>${rgbControls(["outline", "one"])}`, over: `<div class="lpic" hidden></div>` })}</section>
    </div>
    <div class="about"><h3 class="row">About${state.may === "view" ? "" : `<button type="button" id="aboutcsv" class="csvbtn" title="These facts, the numbers under them and the processing provenance as one CSV file">CSV</button>`}${state.user?.role === "admin" && c.processed ? `<button type="button" id="regen" class="csvbtn" title="Admins: make this capture's pictures of products and analysis pages again (the worker does it; pages when the memory is there)">Make figures again</button>` : ""}</h3>${facts(c)}${c.processed ? "" : `<p class="mute">Not processed.${mayRequest() || mayProcess() ? ` <a href="#/request/processing/${encodeURIComponent(c.name)}">${mayProcess() ? "Process it" : "Request processing"}</a>` : ""}</p>`}</div></div>
    ${quickFacts(c)}${productStats(c)}
    ${made || !c.processed ? "" : "<p class='mute'>The analysis of this capture (spectra, masks, maps) has not been made yet.</p>"}${previews(c, dataset, made, from, base)}${cameraBlock(c)}`;
  { const L = $(".capture .latest"), bar = $(".lbar", L), sel = $(".lselects", bar), row = document.createElement("div"), mt = document.createElement("span"), pt = document.createElement("span");   // one layout for both: Map | Picture, the product, Wide; under it the tools of the one shown
    row.className = "lbar lrow2"; mt.className = "maptools"; pt.className = "pictools"; bar.after(row); bar.prepend($(".ovmode", sel), $("#product", sel)); const opts = document.createElement("details"); opts.className = "barmenu optmenu"; opts.innerHTML = `<summary>Map options</summary><div class="optsecs"></div>`;   /* the map's five menus in one: the base map and recentring are buttons on the map */
    $(".optsecs", opts).append(...[$(".showmenu", bar), $(".gotomenu", bar)].filter(Boolean)); mt.append(...sel.childNodes, opts); row.append(mt, pt); sel.remove(); }
  { const b = $("#aboutcsv"); if (b) b.onclick = () => aboutCsv(c); }
  wireCamera(el);
  fillProductStats(c);
  { const b = $("#regen"); if (b) b.onclick = () => { b.disabled = true; api("admin/regenerate", { captures: [c.name] }).then(() => { b.textContent = "Asked: being made again"; }).catch(e => { b.disabled = false; b.textContent = "Make figures again"; alert(e.message); }); }; }
  if (c.lon == null) { $(".latest").hidden = true; return; }
  const map = makeMap($(".map"), { day: true }); await ready(map); if (!document.body.contains(map.getContainer())) return;
  const shown = rgbOverlay(map, dataset, rgbStart("one")); wireRgb(shown); let picNow = null, viewer = null; const pixels = pixelTools(map, shown, $(".maplegend"), dataset);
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
function reportBase(c) {
  return state.reports.has(c.name) ? `reports/${capturePath(c.name)}/` : "";
}
// lines such as "34.0° Solar Zenith" or "423 m GSD" are numbers with their names: shown as blocks
const NUMBER = /^([-+]?[\d.,]+(?:e[-+]?\d+)?\s?(?:°|%|km²|km|m|ms|s|nm|px|MB|GB)?)\s+([A-Z][A-Za-z0-9 ()/-]{1,40})$/;
const STAT_NAMES = { "Solar Zenith": "Sun zenith", "Sensor Zenith": "View zenith", GSD: "Ground sampling distance", Area: "Area" };
function blocksHtml(blocks, sheets, name = "table") {
  let out = "", run = [], h = ""; const end = () => { if (run.length) out += `<div class="stats">${run.map(([v, n]) => `<div class="stat"><b>${esc(v.replace(/^[\d.]+/, x => +x >= 1000 ? (+x).toLocaleString("en", { maximumFractionDigits: 0 }) : x))}</b><span>${esc(STAT_NAMES[n] || n)}</span></div>`).join("")}</div>`; run = []; };
  for (const b of blocks) { const m = b.type === "text" && NUMBER.exec(b.text.trim()); if (m) run.push([m[1], m[2]]); else { end(); if (b.type === "heading") h = b.text; out += block(sheets, `${name} ${h}`)(b); } } end(); return out;
}
const block = (sheets, name = "table") => b => b.type === "heading" ? `<h3>${esc(b.text)}</h3>` : b.type === "pre" ? `<pre>${esc(b.text)}</pre>` : b.type === "table" ? sheets.mark(b.rows[0], b.rows.slice(1), { name }) : `<p>${esc(b.text)}</p>`;
export const productName = p => p.replace(/^l1/, "L1").replace(/^l2a_(\w+?)_(\w+)$/, (_, q, m) => `L2A ${q.toUpperCase()} ${METHODS[m] || m}`).replace(/^(aux|bgc|iop)_(\w+)$/, (_, q, m) => `${q === "aux" ? "L2A" : "L2B"} ${q.toUpperCase()} ${METHODS[m] || m}`).replace(/^L1(.)$/, (_, l) => "L1" + l.toUpperCase());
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
