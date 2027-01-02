// HYPSO Data Portal, processing.js: Capture processing, processing setups, requesting a target.
import { AUTHOR, LAB } from "./settings.js";
import { $, LEVELS, LEVEL_NAMES, METHODS, api, atLeast, levelOf, basket, copyText, esc, fail, may, mayProcess, mayRequest, page, place, read, state, url, when, reloadCatalog } from "./core.js";
import { OPEN_STATE, saveText, serverUrl } from "./basket.js";
import { SITES_TOO, covers, distanceKm, empty, inRing, isPin, loadMine, makeMap, mapBox, mine, mineOf, placeBounds, placeCentre, ready, showSites, wireBase, wireGlobe, wireGoto, wireShow } from "./maps.js";
import { DAY } from "./explore.js";
import { levelText, wireFolds } from "./capture.js";
import { kindOf, onForm, signIn } from "./session.js";
import { colResize } from "./tables.js";
import { inform } from "../app.js";

// ---------------------------------------------------------------- requests: processing of captures, and new targets. A person decides on
// them (python -m portal.accounts requests); nothing starts by itself.
const needAccount = what => { page.innerHTML = `<div class="home account"><h1>${what}</h1><p>${state.user ? `Your account (${esc(kindOf(state.user))}) cannot make requests. ${state.asking ? `<a href="#/ask">Request permissions</a>` : "An admin can change that."}` : `Requests need an account. <a href="#/account">Sign in</a>, or ${state.asking ? `<a href="#/ask">request an account</a>` : `ask the ${LAB} for an invitation`}.`}</p></div>`; };
export const mayNow = () => may("process_now");      // and at once, beside the queue (2026-12-07)
export const REQUEST_METHODS = [["ocsmart", "OC-SMART"], ["machi", "MACHI"], ["dps", "DPS"]];   /* the profile standard's, until the setup options are read */
/* The atmospheric corrections of a processing form (Order processing, the basket): a check box each, in this order, its tooltip
   hypso-workflow's own text. The slow or experimental ones need the permission ac_<method> (accounts.SLOW_METHODS; admins: all);
   shown to everyone, without it greyed. A profile or My setup ticks its own and locks them; so does the admins' default setup
   for who may not choose one (standard: its three locked, the others free, as the server takes them, serve.with_setup) */
export const AC_ORDER = ["ocsmart", "machi", "dps", "srem", "polymer", "acolite", "toybox"];
export const SLOW_METHODS = ["polymer", "acolite", "toybox"];
const AC_NOTE = { polymer: "Slow: several minutes a capture.", acolite: "Slow: about ten minutes a capture.", toybox: `By ${AUTHOR.given} ${AUTHOR.family}.` };
export const H1_NOTE = "HYPSO-1: only DPS, MACHI, SREM and toybox (experimental) are run. OC-SMART, POLYMER and ACOLITE are for HYPSO-2 only and are skipped.";
const mayMethod = m => !SLOW_METHODS.includes(m) || state.user?.role === "admin" || (state.user?.permissions || []).includes("ac_" + m);
const profileMethods = name => setupInfo?.options?.profiles?.find(p => p.name === name && p.ok)?.settings.methods.map(m => m.method) || null;
export const standardMethods = () => profileMethods("standard") || REQUEST_METHODS.map(m => m[0]);
export const acMethods = root => [...(root?.querySelectorAll("[name=ac]:checked") || [])].map(i => i.value);
let freeTicks = null;                          // the corrections ticked by hand (both forms, this visit), kept while a profile is looked at
export const tickMethods = m => { freeTicks = m ? [...m] : null; };   /* a request being changed: its own corrections */
/* the corrections a setup choice runs: a profile's, My setup's, or the ones ticked */
export const methodsOf = choice => (choice?.startsWith("p:") ? profileMethods(choice.slice(2)) : choice === "mine" ? (read("setupState", null)?.methods || []).map(m => m.method) : null) || freeTicks || standardMethods();
function acRow(choice, upTo, on) {
  const o = setupInfo?.options?.methods, offered = o ? AC_ORDER.filter(m => o.some(x => x.name === m)) : REQUEST_METHODS.map(m => m[0]);
  const doc = m => o?.find(x => x.name === m)?.doc || "";
  const fixed = setupInfo?.may?.choose_setup === false ? setupInfo?.default_setup || "standard" : null;
  const from = fixed && fixed !== "standard" ? ["the default setup " + fixed, profileMethods(fixed)] : choice?.startsWith("p:") ? ["the profile " + choice.slice(2), profileMethods(choice.slice(2))]
    : choice === "mine" ? ["My setup", (read("setupState", null)?.methods || []).map(m => m.method)] : null;
  const locked = from ? offered : fixed === "standard" ? standardMethods() : [], ticked = from ? from[1] || [] : on || freeTicks || standardMethods();
  const legend = upTo === "L1C" ? "Atmospheric corrections: none, L1C only" : from ? `Atmospheric corrections: from ${from[0]}` : "Atmospheric corrections";
  return `<fieldset class="wide acchoice" ${upTo === "L1C" ? "disabled" : ""}><legend class="small">${esc(legend)}</legend>${offered.map(m => { const no = !mayMethod(m);
    return `<label class="check" title="${esc([doc(m), AC_NOTE[m] || "", no ? `Needs the permission ac_${m}.` : ""].filter(Boolean).join(" "))}">${METHODS[m] || m}<input type="checkbox" name="ac" value="${m}" ${ticked.includes(m) && (from || !no) ? "checked" : ""} ${locked.includes(m) || no ? "disabled" : ""}></label>`; }).join("")}</fieldset>`;
}
/* a form with the rows of setupChoice: its corrections follow the Setup and Process up to menus; the ones ticked by hand are kept */
export function wireAc(form) {
  if (!form || form.dataset.acwired) return; form.dataset.acwired = "1";
  form.addEventListener("change", e => {
    const n = e.target.name, row = form.querySelector(".acchoice"); if (!row) return;
    if (n === "ac" && !form.querySelector("[name=setupchoice]")?.value) freeTicks = acMethods(form);
    if (n === "setupchoice" || n === "upto") row.outerHTML = acRow(form.querySelector("[name=setupchoice]")?.value, form.querySelector("[name=upto]")?.value);
  });
}
/* the corrections a request sends: the ones ticked (a profile's or My setup's are taken from it by the server) */
export function chosenMethods(form, choice, upTo) {
  const m = acMethods(form);
  if (!m.length && !choice && upTo !== "L1C") throw Error("tick at least one atmospheric correction, or process up to L1C only");
  return m.length ? m : standardMethods();
}
let onServers = null;                        // the captures on the HYPSO servers: { name, sat, time, target }, newest first
export async function serverCaptures() {
  if (!onServers) {
    const x = await fetch("reports/server_captures.json").then(r => { if (!r.ok) throw Error("the list of the servers' captures is not there yet"); return r.json(); });
    onServers = Object.entries(x.captures).flatMap(([sat, names]) => names.map(name => { const m = /^(.*)_(\d{4}-\d\d-\d\d)T(\d\d)-(\d\d)-(\d\d)Z$/.exec(name); return { name, sat, target: m ? m[1] : name, time: m ? `${m[2]} ${m[3]}:${m[4]}:${m[5]}` : "" }; })).sort((a, b) => a.time < b.time ? 1 : -1);
    onServers.made = x.made; state.serverDirs = x.dirs || {};
  }
  return onServers;
}
// where a capture on the servers is, and its picture: from the catalog when it is processed here, else from its server (through the portal)
const serverPlace = new Map();
state.serverPlaces = null;
state.serverPlacesLoad = null;
export const loadServerPlaces = () => state.serverPlacesLoad ||= fetch("reports/server_places.json").then(r => r.ok ? r.json() : null).then(x => { state.serverPlaces = x?.captures || {}; }).catch(() => { state.serverPlaces = {}; });
export const serverFx = c => (c.satellite ? state.serverPlaces?.[c.satellite]?.[c.name] : state.serverPlaces?.["HYPSO-2"]?.[c.name] || state.serverPlaces?.["HYPSO-1"]?.[c.name])?.[3] || {};   /* what the capture server says of a capture (portal.server_places) */
export const GEOREF_NAMES = { indirect: "Indirect (accurate)", direct: "Direct (can be km off)", both: "With both versions", redo: "Direct here, indirect on the server" };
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
let near = null, hereQuiet = false;   /* hereQuiet: Only captures not processed is on and none listed is in a request: Processed here would be empty, so it is hidden */
                                // [lon, lat] of Near in Capture processing: the distance column shows, nearest first
const procColOk = k => k[0] !== "server" || !!state.user?.servers;    /* the server column only for who holds the permission servers */
const procCols = () => { const on = new Set(read("procCols", PROC_COLUMNS.filter(k => k[2]).map(k => k[0]))), o = read("procOrder", []), at = k => { const i = o.indexOf(k[0]); return i < 0 ? 1000 + PROC_COLUMNS.indexOf(k) : i; }; on.add("target"); if (near) on.add("dist"); if (!read("procServerSeen", false)) on.add("server"); if (hereQuiet) on.delete("here"); return PROC_COLUMNS.filter(k => on.has(k[0]) && procColOk(k)).sort((a, b) => at(a) - at(b)); };
const procKeep = (k, v) => { try { localStorage.setItem("hypso." + k, JSON.stringify(v)); } catch { /* */ } };
export async function requestProcessing(first, edit) {
  if (!mayRequest() && !mayProcess() && !edit) return needAccount("Capture processing");
  const direct = !edit && mayProcess(), title = edit ? `Edit request ${edit.id}` : "Capture processing";
  if (edit) tickMethods(choiceOf(edit.data) ? null : edit.data.methods);      /* a request being changed: its own corrections ticked */
  const at = location.hash; let all; try { all = await serverCaptures(); } catch (e) { page.innerHTML = `<div class="home account"><h1>Capture processing</h1><p>${esc(e.message)}</p></div>`; return; }
  if (location.hash !== at) return;
  const key = c => `${c.name} ${c.sat}`, byKey = new Map(all.map(c => [key(c), c])), chosen = new Set();
  if (edit) for (const k of edit.data.captures) { if (!byKey.has(k)) { const [name, sat] = k.split(" "), c = { name, sat, target: name.split("_")[0], time: "" }; all.push(c); byKey.set(k, c); } chosen.add(k); }
  const start = edit || state.pickPreset ? [] : first ? [first] : [...basket.items]; for (const n of start) { const c = state.byName.get(n), sat = c && c.satellite, k = all.find(x => x.name === n && (!sat || x.sat === sat)); if (k) chosen.add(key(k)); }
  const count = sat => all.filter(c => c.sat === sat).length;
  const serverLine = () => `Captures on the HYPSO servers: ${count("HYPSO-1").toLocaleString("en")} of HYPSO-1 and ${count("HYPSO-2").toLocaleString("en")} of HYPSO-2, listed ${esc(when(all.made))}.`;
  page.innerHTML = `<div class="procpage" data-step="pick">
    <div class="procbar"><h1>${title}</h1><span class="pair" role="group" aria-label="Show as"><button type="button" data-pm="list">Table</button><button type="button" data-pm="folders">Folders</button><button type="button" data-pm="map">Map</button></span><span class="grow"></span><button type="button" id="toorder" class="primary">Order processing</button></div>    <div class="procgrid"><aside class="procfilters"><p class="mute small">${edit ? `From ${esc(edit.user)}. ` : ""}<span id="srvline">${serverLine()}</span> Select them in the table, then Order processing. ${direct ? "Within your allocation (Account, Usage) they are processed directly; over it, they become a request that a person decides on." : "A person decides; you see the answer in your account."}</p>${state.user?.role === "admin" ? `<div class="row" style="justify-content:start"><button type="button" id="srvscan" class="small" title="Ask the HYPSO servers which captures they have now (names and times; seconds), as Management, Rescan: List the captures on the HYPSO servers. New captures are added to the table; your filters and selection stay.">Rescan the servers</button><span class="mute small" id="srvnote" role="status"></span></div>` : ""}
      <div class="row procfrow"><h2 class="procfh">Filters</h2><button type="button" id="freset" class="small" title="Clear every filter, Near too" disabled>Reset filters</button></div><div id="find" class="findgrid"><label class="wide">Target, name or date<input name="q" type="search" placeholder="venice 2025-03"></label>
        <label>Satellite<select name="sat"><option value="">Both</option><option>HYPSO-1</option><option>HYPSO-2</option></select></label><label>From<input type="date" name="from"></label><label>Until<input type="date" name="to"></label>
        <label title="Indirect: matched to a map by the ground processing, accurate; it can come some days after the capture. Direct: from position and attitude, can be km off.">Georeferencing<select name="georef"><option value="">Any</option><option value="indirect">Indirect available</option><option value="direct">Direct only so far</option><option value="unknown">Not known yet</option></select></label><label title="The capture server's cloud estimate (or ours, when processed here)">Cloud at most<select name="cloud"><option value="">Any</option><option value="10">10 %</option><option value="25">25 %</option><option value="50">50 %</option><option value="75">75 %</option></select></label><label title="The capture's mode, from its metadata on its server: samples across the swath × bands, and the binning of the spectra (9: the usual 120 bands; 1: full spectral resolution). The number of captures in each mode is in its tooltip. Captures whose metadata has not been read yet are in none">Capture mode<select name="mode"><option value="">Any</option></select></label><label title="How far each capture got here (L1A: fetched; L1C: processed)">Here<select name="herelv"><option value="">Any</option><option value="none">Nothing here</option>${may("reprocess") ? `<option value="below" title="Only the raw data (L1A) here: to process again">Below L1C: to process again</option>` : ""}${LEVELS.map(l => `<option value="${l}">${esc(LEVEL_NAMES[l])} or more</option>`).join("")}</select></label>
        <div class="minefilter wide"><label>Over a pin or region<select name="mine" title="Captures over one of your pins or regions"><option value="">Any place</option></select></label><label>Target at most<select name="km" title="How far the target may be from the pin or region (captures processed here also count when their footprint covers it)"><option value="0">At it</option><option value="25">25 km away</option><option value="50" selected>50 km away</option><option value="100">100 km away</option><option value="250">250 km away</option></select></label></div>
        <div class="nearfilter wide"><label>Near<input name="near" type="search" placeholder="63.43, 10.40 or a target" title="Latitude, longitude; or a target or place name; or Pick on map"></label><div class="row nowrap"><button type="button" id="nearpick" class="small" title="Then click the map">Pick on map</button><button type="button" id="nearoff" class="small" title="Remove the point: no distance, no Within" hidden>Remove</button><label>Within<select name="nearkm"><option value="">Any distance</option><option value="25">25 km</option><option value="50">50 km</option><option value="100">100 km</option><option value="250">250 km</option><option value="500">500 km</option><option value="1000">1000 km</option></select></label></div><span class="mute small" id="nearnote"></span></div>
        ${may("reprocess") ? `<label class="check wide" title="On at first; the choice is remembered"><input type="checkbox" name="fresh" ${read("pfresh", true) ? "checked" : ""} data-keep="pfresh"> Only captures not processed</label>` : `<p class="mute small wide">Only captures not processed or tried here are listed: processing them again, also after a failure, needs the permission reprocess.<input type="checkbox" name="fresh" checked hidden></p>`}</div>
      <details class="pastebox"><summary>Add by pasting links or names</summary><p class="mute small">Links to captures on the HYPSO servers or on a portal, or their names, one or more per line; each found is chosen.</p><textarea id="pasted" rows="3" aria-label="Links or names of captures" placeholder="http://…:8009/flesbergfire/flesbergfire_2025-06-30T11-21-00Z/"></textarea><div class="row" style="justify-content:start"><button type="button" id="addpasted">Choose these</button><span class="mute small" id="pastenote"></span></div></details></aside>
      <section class="proccenter"><div class="ptools"><span id="hits" class="mute small"></span><span class="grow"></span><details class="cols" id="pcols"><summary title="Which columns, in which order">Columns</summary><div>${PROC_COLUMNS.filter(procColOk).map(k => `<label class="check"><input type="checkbox" data-pcol="${k[0]}" ${k[0] === "target" ? "disabled" : ""}> ${esc(k[1])}</label>`).join("")}<p class="mute small">Drag the heads of the columns to change their order.</p><button type="button" class="small" id="pcolreset">Reset columns</button></div></details><button type="button" id="prand" class="small" title="The list in a random order, shuffled again with each click (for a random sample: shuffle, then select the first ones); a click on a column head sorts it again">Random order</button><button type="button" id="all" class="small"></button><button type="button" id="none" class="small">Clear selection</button></div><nav class="crumbs small" id="pcrumbs" hidden></nav><div class="proctable sheet"><table id="ptable"><thead id="phead"></thead><tbody id="hitlist"></tbody></table></div></section>
      <aside class="procside"><section class="card pvcard"><div class="row pvline"><b id="pvname">Point at a capture in the table to see its picture and place</b><a id="pvserver" class="button small" hidden target="_blank" rel="noopener" title="Its folder on the HYPSO capture server (opens in the NTNU network)">Open on server</a><button type="button" id="pvchoose" class="small" hidden></button></div><p class="mute small pvnote" id="pvnote"></p><div class="pvpic"><img id="pvimg" alt="" hidden><span class="mute small" id="pvnone"></span></div><p class="mute small">Pictures not processed here are the quick looks of the capture servers.</p></section><section class="card mapcard"><section class="latest pvmap" aria-label="Map">${mapBox("", [SITES_TOO, false], { selects: "" })}</section><p class="mute small">The place is the target the satellite aimed at; blue dots are the chosen captures. In the view Map, the list shows the captures in the map's view.</p></section></aside></div>
    <div class="procorder"><div class="procbar"><button type="button" id="back">‹ Back to the selection</button><h1>Order processing <span class="mute" id="nchosen"></span></h1></div>
      <div class="ordergrid"><section class="card"><div class="row"><h2>Chosen captures</h2><span class="grow"></span><button type="button" id="none2" class="small">Remove all</button></div><div class="proctable sheet short"><table><thead id="ohead"></thead><tbody id="chosen"></tbody></table></div></section>
      <form id="reqform" class="card"><h2>${direct ? "Setup, and process" : "Setup, and send"}</h2><div id="setupslot">${setupChoice(choiceOf(edit?.data), edit?.data.priority, edit?.data.up_to, edit?.data.georeferencing)}</div><p class="mute small" id="h1note"></p>
    <label for="reason">What it is for, and anything special${direct ? " (needed for a request)" : ""}</label><textarea id="reason" name="reason" rows="4" maxlength="2000" ${direct ? "" : "required"}>${esc(edit?.data.reason)}</textarea><label class="check" id="notifyrow"><input type="checkbox" name="notify" value="1" ${edit && !edit.data.notify ? "" : "checked"}> E-mail me when the processing has ended, with links to the captures</label><p class="mute small" id="notifynote" hidden></p><label class="check" title="After the processing, the portal's analysis pages (maps, spectra, quick facts) of the captures it processed. They need much memory, so they are made one request at a time when the machine has room; the Inbox tells you when they are there."><input type="checkbox" name="pages" value="1" ${edit && !edit.data.pages ? "" : "checked"}> Also make the analysis pages of these captures afterwards</label><p class="problem" role="alert"></p><div class="row formbtns">${direct ? `<button class="primary" value="queue">Process: queue</button>${mayNow() ? `<button value="now">Process now in the background</button>` : ""}<button value="request">Send as a request</button>` : `<button class="primary">${edit ? "Save changes" : "Send request"}</button>`}<a class="button" href="#/requests">Cancel</a></div></form></div></div></div>`;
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
  if (state.user) { let until = 0;   // while the page is open: the requests every 30 s; one changed (a capture done, a request ended): the catalog again, until it was rebuilt (at most 10 minutes)
    const watch = setInterval(async () => { if (!document.body.contains($("#find"))) return clearInterval(watch); if (document.hidden) return;
      const now = await api("requests/open").then(x => x.captures || {}).catch(() => null); if (!now) return;
      const moved = JSON.stringify(now) !== JSON.stringify(state.openReqs); state.openReqs = now; if (moved) until = Date.now() + 600000;
      const rebuilt = until > Date.now() && await reloadCatalog(); if (rebuilt) until = 0; if (moved || rebuilt) draw(); }, 30000); }
  const here = c => { const x = state.byName.get(c.name); return x && (!x.satellite || x.satellite === c.sat) ? x : null; };
  const placeText = c => { const q = spot(c); return q ? `${q[1].toFixed(2)}, ${q[0].toFixed(2)}` : ""; };
  const fx = c => state.serverPlaces?.[c.sat]?.[c.name]?.[3] || {}, georefOn = c => fx(c).ig === 1 ? "indirect" : fx(c).ig === 0 ? "direct" : "", pct = v => v == null ? null : Math.round(v * 1000) / 10, num = v => typeof v === "number" && Number.isFinite(v) ? v : null;
  const kmTo = (a, b) => { const r = Math.PI / 180, h = Math.sin((b[1] - a[1]) * r / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin((b[0] - a[0]) * r / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(h))); };
  const distOf = c => { if (!near) return null; const q = spot(c); return q ? Math.round(kmTo(near, q)) : null; };
  const colOf = { dist: distOf, target: c => c.target || c.name.split("_")[0], time: c => c.time, sat: c => c.sat, here: c => state.openReqs[c.name] && (/^(queued|running)$/.test(state.openReqs[c.name].status) || !here(c)?.processed) ? "in " + state.openReqs[c.name].state : here(c)?.processed ? "yes" : here(c)?.level ? here(c).level + " here" : "", place: placeText,   // the value, for sorting too (numbers sort as numbers)
    sza: c => num(fx(c).sza ?? (here(c)?.solar_zenith != null ? Math.round(here(c).solar_zenith * 10) / 10 : null)), vza: c => num(fx(c).vza ?? (here(c)?.sensor_zenith != null ? Math.round(here(c).sensor_zenith * 10) / 10 : null)),
    off: c => num(fx(c).off), cloud: c => num(pct(here(c)?.cloud) ?? fx(c).cl), land: c => num(pct(here(c)?.land)), exp: c => num(fx(c).exp), fps: c => num(fx(c).fps),
    size: c => fx(c).lines ? fx(c).lines * (fx(c).samples || 1) : null, bands: c => num(fx(c).bands), bin: c => num(fx(c).bin), over: c => num(fx(c).over), gsd: c => num(fx(c).gal), area: c => num(fx(c).area), mb: c => num(fx(c).mb),
    down: c => fx(c).down ? new Date(fx(c).down * 1000).toISOString().slice(0, 16).replace("T", " ") : "", geo: c => { const h = here(c)?.processed && here(c).georeferencing, s = georefOn(c); return h === "direct" && s === "indirect" ? "direct here, indirect on server" : h || s; },
    files: c => SERVER_FILES.filter(k => fx(c)[k[0]]).map(k => k[1]).join(", "), dc: c => num(fx(c).dc), stb: c => num(fx(c).stb), poe: c => fx(c).poe == null ? "" : fx(c).poe ? "yes" : "no", flags: c => fx(c).flags || "" };
  const modeOf = c => { const x = fx(c); return x.bands ? `${x.bands}|${x.samples ?? ""}|${x.bin ?? ""}` : ""; };   // bands, samples, binning
  const modeText = k => { const [b, s, n] = k.split("|"); return `${s || "?"} × ${b}, binning ${n || "not given"}`; };   /* samples × bands: short enough for the side bar */
  const dimsText = (c, long = false) => { const x = fx(c); return x.lines ? `${x.lines} lines × ${x.samples ?? "?"} samples, ${x.bands ?? "?"} bands, binning ${x.bin ?? "not given"}${long && x.exp != null ? `; exposure ${x.exp} ms` : ""}${long && x.fps != null ? `, ${x.fps} fps` : ""}` : long ? "Image size not known yet: its metadata on the server has not been read" : ""; };
  { const n = new Map(); for (const c of all) { const k = modeOf(c); if (k) n.set(k, (n.get(k) || 0) + 1); }
    $("#find [name=mode]").insertAdjacentHTML("beforeend", [...n].sort((a, b) => b[1] - a[1]).map(([k, m]) => `<option value="${esc(k)}" title="${esc(`${k.split("|")[0]} bands, ${k.split("|")[1] || "?"} samples, binning ${k.split("|")[2] || "not given"}: ${m.toLocaleString("en")} captures`)}">${esc(modeText(k))}</option>`).join("")); }
  const georefOf = c => here(c)?.processed && here(c).georeferencing === "indirect" ? "indirect" : georefOn(c);   // the best there is: indirect here or on the server
  const shown = { size: c => fx(c).lines ? `${fx(c).lines} × ${fx(c).samples ?? "?"}` : "", gsd: c => fx(c).gal ? `${fx(c).gal} × ${fx(c).gac ?? "?"}` : "", area: c => fx(c).area != null ? fx(c).area.toLocaleString("en") : "" };
  const cell = (k, c) => { const x = here(c); switch (k) {
    case "target": return `<td title="${esc(c.name)}"><b>${esc(colOf.target(c))}</b></td>`;
    case "server": { const u = serverUrl(c.name, c.sat); return `<td class="nowrap">${u ? `<a href="${esc(u)}" target="_blank" rel="noopener" title="${esc(c.name)}: its folder on the ${esc(c.sat)} capture server (opens in the NTNU network)">Open folder</a>` : ""}</td>`; } case "time": return `<td class="nowrap">${esc(c.time)}</td>`;
    case "sat": return `<td><span class="tag">${esc(c.sat)}</span></td>`; case "here": { const o = state.openReqs[c.name], q = o && (/^(queued|running)$/.test(o.status) || !(x && x.processed)) && o;   // being processed: the request first, not its products so far
      return `<td class="nowrap">${x && x.processed && !q ? '<span class="tag">processed here</span>' : x && x.level && !q ? `<span class="tag" title="${esc(levelText(x))}">${esc(x.level)} here</span>` : q ? (q.id ? `<a class="tag inreq" href="${q.own ? "#/requests" : "#/account/answer"}" data-openreq="${q.id}" title="${esc(`Request ${q.id}${q.own ? " (yours)" : ""}: ${q.status}; this capture: ${q.state}`)}">${OPEN_STATE[q.state] || esc(q.state)}, request ${q.id}</a>` : `<span class="tag inreq" title="In another person's request (${esc(q.status)})">${OPEN_STATE[q.state] || esc(q.state)}</span>`) : ""}</td>`; }
    case "place": return `<td class="mute nowrap">${esc(placeText(c))}</td>`; case "down": case "poe": case "flags": return `<td class="nowrap">${esc(colOf[k](c))}</td>`;
    case "geo": { const g = colOf.geo(c); return `<td class="nowrap" title="${esc(GEOREF_TIPS[g] || "Not known yet: the capture's folder on its server has not been listed yet")}">${g ? `<span class="tag">${esc(g)}</span>` : ""}</td>`; }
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
    const gf = v("georef"), cf = v("cloud"), hl = v("herelv"), md = v("mode");
    hits = all.filter(c => (!gf || georefOf(c) === (gf === "unknown" ? "" : gf)) && (!cf || (colOf.cloud(c) ?? Infinity) <= +cf) && (!md || modeOf(c) === md) && (!within || (distOf(c) ?? Infinity) <= within) && (!fresh || !(here(c)?.processed || (!may("reprocess") && here(c)?.level))) && (!hl || (hl === "none" ? !levelOf(here(c)) : hl === "below" ? !!here(c) && LEVELS.indexOf(levelOf(here(c))) < LEVELS.indexOf("L1C") : atLeast(here(c), hl))) && (!over || nearMine(c, over, km)) && (!v("sat") || c.sat === v("sat")) && (!v("from") || c.time.slice(0, 10) >= v("from")) && (!v("to") || c.time.slice(0, 10) <= v("to")) && words.every(w => (c.name + " " + c.time + " " + place(here(c) || { name: c.name, target: c.target })).toLowerCase().includes(w)));
    { const q = fresh && !hits.some(c => state.openReqs[c.name]); if (q !== hereQuiet) { hereQuiet = q; heads(); pcolsSync(); } }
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
    $("#h1note").textContent = list.some(c => c.sat === "HYPSO-1") ? H1_NOTE : "";
  }
  const toggle = e => { const fk = e.target.dataset.fk; if (fk != null && folderHits) { const level = [c => c.target || c.name.split("_")[0], c => c.time.slice(0, 4)][fpath.length], l = folderHits.filter(c => level(c) === fk); l.forEach(c => e.target.checked ? chosen.add(key(c)) : chosen.delete(key(c))); const y = $(".proccenter .proctable").scrollTop; draw(); $(".proccenter .proctable").scrollTop = y; return; } const k = e.target.dataset.k; if (!k) return; e.target.checked ? chosen.add(k) : chosen.delete(k); const y = $(".proccenter .proctable").scrollTop; draw(); $(".proccenter .proctable").scrollTop = y; };
  const fillMine = () => { const sel = $("#find [name=mine]"), now = sel.value; sel.innerHTML = `<option value="">Any place</option>` + [["Pins", mine.list.filter(isPin)], ["Regions of interest", mine.list.filter(p => !isPin(p))]].filter(([, l]) => l.length).map(([t, l]) => `<optgroup label="${t}">${l.map(p => `<option value="${esc(String(p.id))}">Over ${esc(p.name)}</option>`).join("")}</optgroup>`).join(""); sel.value = mineOf(now) ? now : ""; $("#find .minefilter").hidden = !mine.list.length; };
  await loadMine(); if (location.hash !== at) return; fillMine(); mine.after = () => { fillMine(); draw(); }; $("#hitlist").onchange = toggle; $("#chosen").onchange = toggle;
  $("#find").oninput = e => { draw(); if (e.target.name === "mine") { const p = mineOf(e.target.value); if (p) isPin(p) ? pmap.flyTo({ center: p.geometry.coordinates, zoom: Math.max(6, pmap.getZoom()) }) : pmap.fitBounds(placeBounds(p), { padding: 50, maxZoom: 9 }); } };   /* after the await: typed during it, draw() would reach pmap before it is made */
  $("#all").onclick = () => { (folderHits || (pm === "map" ? viewHits.slice(0, 500) : hits.slice(0, 200))).forEach(c => chosen.add(key(c))); draw(); };
  if (state.pickPreset && !edit) {                   // a draft from Pins and regions: that place, the new captures chosen
    const pr = state.pickPreset, f = $("#find"); state.pickPreset = null; if (mineOf(pr.mine)) { f.querySelector("[name=mine]").value = pr.mine; f.querySelector("[name=fresh]").checked = true; }
    for (const k of pr.keys) if (byKey.has(k)) chosen.add(k); if (!$("#reason").value) $("#reason").value = pr.reason; draw();
  }
  document.querySelectorAll("[data-pm]").forEach(b => b.onclick = () => { pm = b.dataset.pm; fpath = []; try { localStorage.setItem("hypso.pickAs", JSON.stringify(pm)); } catch { /* */ } draw(); });
  $("#hitlist").addEventListener("click", e => { const f = e.target.closest("[data-into]"); if (f && !e.target.closest("input")) { fpath.push(f.dataset.into); draw(); } });
  if ($("#srvscan")) $("#srvscan").onclick = async () => {   /* admins: the servers' list made again by the worker (the rescan "servers"), then its new captures added to this table */
    const b = $("#srvscan"), say = t => { $("#srvnote").textContent = t; }, job = x => (x.jobs || []).find(j => j.name === "servers") || {}, busy = j => j.state === "running" || j.state === "waiting";
    b.disabled = true; say("Asking the servers…");
    try {
      const before = job(await api("admin")).started;
      await api("admin/run", { job: "servers" }).catch(e => { if (!/running already/.test(e.message)) throw e; });
      let j = { started: before };                                               // not done until the worker has started it again and ended
      for (let i = 0; i < 90 && !(j.started !== before && !busy(j)); i++) {          // it takes seconds; given up after 3 minutes
        await new Promise(r => setTimeout(r, 2000)); if (!document.body.contains(b)) return;
        j = job(await api("admin"));
      }
      if (busy(j) || j.started === before) throw Error("Still not done after 3 minutes: see Management, Rescan");
      if (j.state === "failed") throw Error(`The rescan failed${j.now ? ": " + j.now : ""} (Management, Rescan)`);
      onServers = null; const fresh = await serverCaptures(), add = fresh.filter(c => !byKey.has(key(c)));
      for (const c of add) { all.push(c); byKey.set(key(c), c); }
      all.sort((a, b) => a.time < b.time ? 1 : -1); all.made = fresh.made;
      $("#srvline").innerHTML = serverLine(); say(add.length ? `${add.length.toLocaleString("en")} new capture${add.length === 1 ? "" : "s"}` : "No new captures"); draw();
    } catch (e) { say(""); fail(e); } finally { b.disabled = false; }
  };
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
  function pcolsSync() { const on = new Set(procCols().map(k => k[0])); document.querySelectorAll("[data-pcol]").forEach(i => { i.checked = on.has(i.dataset.pcol); const q = hereQuiet && i.dataset.pcol === "here"; i.disabled = q; const l = i.closest("label"); if (l) { l.dataset.tip ??= l.title || ""; l.title = q ? "Hidden while Only captures not processed is on and none of them is in a request" : l.dataset.tip; } }); }
  pcolsSync(); document.querySelectorAll("[data-pcol]").forEach(i => i.onchange = () => { procKeep("procCols", [...document.querySelectorAll("[data-pcol]")].filter(x => x.checked).map(x => x.dataset.pcol)); procKeep("procServerSeen", true); draw(); });
  $("#pcolreset").onclick = () => { for (const k of ["procCols", "procOrder"]) localStorage.removeItem("hypso." + k); pcolsSync(); draw(); };
  function pickAll(e) { if (folderHits && fpath.length < 2) { folderHits.slice(0, 500).forEach(c => e.target.checked ? chosen.add(key(c)) : chosen.delete(key(c))); return draw(); } $("#hitlist").querySelectorAll("[data-k]").forEach(x => e.target.checked ? chosen.add(x.dataset.k) : chosen.delete(x.dataset.k)); draw(); };
  $("#hitlist").addEventListener("click", e => {          // a row: its preview; shift with a box: all between it and the one before
    if (e.target.id === "more") { room += 500; return draw(); }
    const box = e.target.closest("[data-k]");
    if (box) { if (e.shiftKey && lastK) { const ks = [...$("#hitlist").querySelectorAll("[data-k]")].map(x => x.dataset.k), i = ks.indexOf(box.dataset.k), j = ks.indexOf(lastK); if (j >= 0) ks.slice(Math.min(i, j), Math.max(i, j) + 1).forEach(k => box.checked ? chosen.add(k) : chosen.delete(k)); } lastK = box.dataset.k; return; }
    const r = e.target.closest("tr[data-row]"); if (r && !e.target.closest("button, a")) preview(byKey.get(r.dataset.row)); });
  loadSetup().then(() => { const s = $("#setupslot"); if (s) { const c = $("[name=setupchoice]", s).value, pr = $("[name=priority]", s).value, up = $("[name=upto]", s)?.value, g = $("[name=georefmode]", s)?.value; s.innerHTML = setupChoice(c || choiceOf(edit?.data), pr, up, g || edit?.data.georeferencing); } }).catch(() => {});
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
    if (!c || pv === c) return; pv = c; const img = $("#pvimg"); pvButton(); $("#pvname").textContent = $("#pvname").title = `${c.name} (${c.sat})`; { const a = $("#pvserver"), u = serverUrl(c.name, c.sat); a.hidden = !u; if (u) a.href = u; } $("#pvnote").textContent = "loading..."; $("#pvnote").title = dimsText(c, true); $("#pvnone").textContent = "";
    img.hidden = true; const loaded = () => { const n = $("#pvnote"); if (n.textContent === "loading...") n.textContent = dimsText(c); }; img.onload = () => { if (pv === c) { img.hidden = false; loaded(); } }; img.onerror = () => { if (pv === c) { $("#pvnone").textContent = "No picture on the server."; loaded(); } }; img.src = serverPicture(c);
    const at = await placeOf(c); if (pv !== c) return; if (!at) { $("#pvnote").textContent = `Place not known. ${dimsText(c)}`; pmark?.remove(); return; }
    pmark = (pmark || new maplibregl.Marker({ color: "#d11149" })).setLngLat(at).addTo(pmap); quiet = pm === "map"; pmap.easeTo({ center: at, zoom: Math.max(pmap.getZoom(), 4), duration: 600 });
  }
  if (!state.demo) api("profile").then(me => { const s = me.settings || {}, box = $("#notifyrow input"), note = $("#notifynote"); if (!box || s.email_verified && s.email) return;   /* no confirmed address: the mail cannot be sent */
    box.checked = false; box.disabled = true; note.hidden = false; note.innerHTML = `${s.email ? "Your e-mail address is not confirmed yet" : "No e-mail address in your account"}: add or confirm one in <a href="#/account/settings">Account, Settings</a>. The Inbox tells you in any case.`; }).catch(() => {});
  wireAc($("#reqform"));
  onForm($("#reqform"), async (f, b) => {
    if (!chosen.size) throw Error("choose captures first"); if (chosen.size > 500) throw Error("500 captures at most");
    const data = { captures: [...chosen], methods: chosenMethods($("#reqform"), f.setupchoice, f.upto), mask: true, reason: f.reason, ...setupData(f.setupchoice, f.priority, f.upto, f.georefmode), ...(f.notify ? { notify: true } : {}), ...(f.pages ? { pages: true } : {}) }, how = direct ? b?.value || "queue" : "request";
    if (how === "request") { if (!f.reason.trim()) throw Error("please say what it is for"); await sendRequest(edit, "processing", data); location.hash = "#/requests"; return; }
    if (how === "now" && !confirm(`Process ${chosen.size} captures now, beside what is running?\n\nBoth get slower, and the machine is shared with others. Queue them instead unless it is urgent.`)) return;
    const r = await api("process", { data, mode: how }); location.hash = "#/requests";
    (r.request || r.started ? inform : fail)(r.request ? `Sent as request ${r.id} for an approver: ${r.why}` : r.started ? `Request ${r.id}: ${r.started === "now" ? "processing started" : "queued"}.` : `Request ${r.id} is kept, but was not started: ${r.why}. Start it again from your requests.`);
  });
}
// ---------------------------------------------------------------- Processing setup: how captures are processed, every option with what it
// does, from hypso-workflow itself (GET api/setup, python -m hypso_workflow.schema); checked by it as it is changed. Used
// for a request (the menu Setup there: "My setup"), or saved by an admin as a profile (profiles/<name>.yaml)
export const PRIORITIES = [["low", "Low"], ["normal", "Normal"], ["high", "High"], ["urgent", "Urgent"]];
export let setupInfo = null, setupAsked = null;
export const loadSetup = () => setupInfo ? Promise.resolve(setupInfo) : setupAsked || (setupAsked = api("setup").then(x => (setupInfo = x)).finally(() => { setupAsked = null; }));
const keepSetup = (k, v) => { try { v == null ? localStorage.removeItem("hypso." + k) : localStorage.setItem("hypso." + k, JSON.stringify(v)); } catch { /* */ } };
/* the Setup and Priority menus of a processing form; the choice: "" (standard), "p:<profile>", "mine" (the setup page's) */
/* Georeferencing of a processing (hypso-workflow processing.georeferencing). The library's default (from hypso-workflow's options)
   decides which kind of files has plain names: auto and indirect only make one kind, direct the other, which gets its kind in its names */
export const GEOREF_CHOICES = [["auto", "Auto: indirect when there, else direct"], ["indirect", "Indirect only"], ["direct", "Direct (can be km off)"], ["both", "Both: the default and direct beside it"]];
export const GEOREF_TIP = "Where the pixels' positions come from. Indirect: matched to a map by the ground processing, accurate; the capture server can have it some days after the capture. Direct: from the satellite's position and attitude only, can be kilometres off. Auto takes the indirect one when the capture server has it, else the direct one. Indirect only: a capture without it fails, and a retry helps once the server has it; one processed here with direct positions is made again. Direct: always from position and attitude. Files of the other kind than the library's default (now: direct) get it in their names and sit beside the others Both: the default first, then direct beside it, each with its own L1C and methods (only once when the capture server has no indirect positions).";
export const georefMenu = (g, name = "georefmode", first = "") => `<label>Georeferencing<select name="${name}" title="${GEOREF_TIP}">${first}${GEOREF_CHOICES.map(([k, t]) => `<option value="${k}" ${k === g ? "selected" : ""}>${t}</option>`).join("")}</select></label>`;
export const georefDefault = () => setupInfo?.options?.defaults?.georeferencing || "auto";
const georefKind = g => g === "direct" ? "direct" : "indirect", otherKind = () => georefKind(georefDefault()) === "direct" ? "indirect" : "direct";
/* the label of a georeferencing's files ("direct", "indirect"), or "" when they are the plain ones */
export const georefLabel = g => g === "both" ? otherKind() : g && georefKind(g) !== georefKind(georefDefault()) ? georefKind(g) : "";
export const georefText = g => g === "both" ? `Both (plain and .${otherKind()} files)` : (g === "indirect" ? "Indirect only" : g === "direct" ? "Direct" : g === "auto" ? "Auto" : "The default") + (georefLabel(g) ? ` (.${georefLabel(g)} files)` : "");
export function setupChoice(choice, priority, upTo, georef, methods) {
  const profiles = (setupInfo?.options.profiles || []).filter(p => p.ok && p.name !== "standard"), mine = read("setup", "");
  const may = setupInfo?.may || {}, fixed = setupInfo?.default_setup || "standard";
  const setupMenu = may.choose_setup === false   /* without the permission choose_setup: the default setup, set by the admins */
    ? `<label>Setup<select name="setupchoice" disabled title="The default setup, chosen by the admins (Administration,Overview). Choosing another needs the permission choose_setup"><option value="">${fixed === "standard" ? "Standard, masked" : esc(fixed)} (the default)</option></select></label>`
    : `<label>Setup<select name="setupchoice" title="How they are processed: the standard settings (calibration, masks) with the atmospheric corrections ticked, a profile, or My setup (Processing setup)"><option value="">Standard, masked, with the corrections ticked</option>${profiles.map(p => { const need = [...new Set(p.settings.methods.map(m => m.method))].filter(m => !mayMethod(m)).map(m => "ac_" + m);
      return `<option value="p:${esc(p.name)}" ${choice === "p:" + p.name && !need.length ? "selected" : ""} ${need.length ? "disabled" : ""}>${esc(p.name)}: ${esc(p.settings.methods.map(m => METHODS[m.method] + (m.masked ? "" : " unmasked")).join(", "))}${need.length ? ` (needs the permission ${need.join(", ")})` : ""}</option>`; }).join("")}${mine ? `<option value="mine" ${choice === "mine" ? "selected" : ""}>My setup (Processing setup)</option>` : ""}</select></label>`;
  return `<div class="fieldgrid setupchoice">${setupMenu}
    <label>Priority<select name="priority" title="Its place in the queue: Urgent first, then High, Normal, Low; the oldest first within each. Who approves may change it">${PRIORITIES.map(([k, t]) => `<option value="${k}" ${k === (priority || "normal") ? "selected" : ""} ${k === "urgent" && !may.urgent ? "disabled" : ""}>${t}${k === "urgent" && !may.urgent ? " (needs the permission process_now)" : ""}</option>`).join("")}</select></label>
    <label>Process up to<select name="upto" title="How far the processing goes: the atmospheric corrections of the setup (L2), or only the calibrated top-of-atmosphere reflectance (L1C), the corrections left for later"><option value="L2">L2: with the atmospheric corrections</option><option value="L1C" ${upTo === "L1C" ? "selected" : ""}>L1C only: calibration, no atmospheric correction</option></select></label>
    ${georefMenu(georef || georefDefault())}${acRow(choice, upTo, methods)}
    <p class="mute small wide">Every option of the processing, with what it does: <a href="#/setup">Processing setup</a>. Captures that have all the results of the setup already are left out.</p></div>`;
}
export const setupData = (choice, priority, upTo, georef) => ({ ...(upTo === "L1C" ? { up_to: "L1C" } : {}), ...(georef ? { georeferencing: georef } : {}), ...(choice === "mine" && read("setup", "") ? { setup: read("setup", "") } : choice?.startsWith("p:") ? { profile: choice.slice(2) } : {}), ...(priority && priority !== "normal" ? { priority } : {}) });
const choiceOf = d => d?.setup ? "mine" : d?.profile ? "p:" + d.profile : "";
export async function setupPage() {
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
export async function editRequest(id) {
  if (!state.user) return signIn();
  const at = location.hash, [own, managed] = await Promise.all([api("requests"), state.user.approves.length || state.user.role === "admin" ? api("decide") : []]); if (location.hash !== at) return;
  const r = [...own, ...managed].find(x => String(x.id) === String(id)); if (!r || !canEdit(r)) { page.innerHTML = `<div class="home account"><h1>Edit request</h1><p>This request does not exist, or cannot be changed (any more) by you. <a href="#/requests">Requests</a></p></div>`; return; }
  return r.kind === "target" ? requestTarget(r) : requestProcessing(null, r);
}
const canEdit = r => { const u = state.user; if (!u) return false; if (r.user === u.name && r.status === "new") return state.may === "order"; return (u.role === "admin" || (u.approves.includes(r.kind) && r.user !== u.name)) && ["new", "accepted", "failed", "partial"].includes(r.status); };
export const editButton = r => canEdit(r) ? `<a class="button" href="#/request/edit/${r.id}">Edit</a>` : "";
export async function requestTarget(edit) {
  if (!mayRequest() && !edit) return needAccount("Request a target");
  const today = new Date().toISOString().slice(0, 10), later = new Date(Date.now() + 30 * DAY).toISOString().slice(0, 10);
  page.innerHTML = `<div class="home account wide pickpage"><h1>${edit ? `Edit request ${edit.id}` : "Request a target"}</h1><p class="mute">A place that HYPSO should capture. A person decides; the satellites' passes and the weather limit what is possible.</p>
    <div class="pickgrid"><aside class="pickside"><details class="card pickfold" data-fold="target-map" ${read("fold.target-map", true) ? "open" : ""}><summary class="boxhead"><h2>Map</h2></summary><section class="latest pickmap" aria-label="Map">${mapBox("", [SITES_TOO, false], { selects: "" })}</section><p class="mute small">A click on the map sets the place. Drawing pins and regions: Go to.</p></details></aside>
    <form id="reqform" class="pickmain reqgroups">
      <details class="card pickfold" data-fold="target-where" ${read("fold.target-where", true) ? "open" : ""}><summary class="boxhead"><h2><span class="step">1</span>Where</h2></summary><div class="fieldgrid two"><label class="wide">From your pins and regions<select id="frommine"><option value="">None</option></select><small class="mute">A region gives its middle; a click on the map also sets the place.</small></label><label class="wide">Name of the target<input id="name" name="name" maxlength="80" required></label><label>Latitude<input id="lat" name="lat" type="number" min="-90" max="90" step="any" required placeholder="63.42"></label><label>Longitude<input id="lon" name="lon" type="number" min="-180" max="180" step="any" required placeholder="10.39"></label></div></details>
      <details class="card pickfold" data-fold="target-when" ${read("fold.target-when", true) ? "open" : ""}><summary class="boxhead"><h2><span class="step">2</span>When</h2></summary><div class="fieldgrid two"><label>First day<input id="from" name="from" type="date" value="${today}" required></label><label>Last day<input id="to" name="to" type="date" value="${later}" required></label></div></details>
      <details class="card pickfold" data-fold="target-what" ${read("fold.target-what", true) ? "open" : ""}><summary class="boxhead"><h2><span class="step">3</span>What</h2></summary><div class="fieldgrid three"><label>Satellite<select id="satellite" name="satellite"><option value="any">Either</option><option>HYPSO-1</option><option>HYPSO-2</option></select></label><label>Captures<input id="times" name="times" type="number" min="1" max="100" value="1" required></label><label>Cloud at most (%)<input id="cloud" name="cloud" type="number" min="0" max="100" value="30" required></label></div></details>
      <details class="card pickfold" data-fold="target-why" ${read("fold.target-why", true) ? "open" : ""}><summary class="boxhead"><h2><span class="step">4</span>Why, and send</h2></summary><div class="fieldgrid"><label class="wide">What it is for, and anything special<textarea id="reason" name="reason" rows="4" maxlength="2000" required></textarea></label></div>
      <p class="problem" role="alert"></p><div class="row formbtns"><button class="primary">Send request</button><a class="button" href="#/requests">Cancel</a></div></details></form></div></div>`;
  onForm($("#reqform"), async f => { await sendRequest(edit, "target", { ...f, lat: +f.lat, lon: +f.lon, times: +f.times, cloud: +f.cloud }); location.hash = "#/requests"; });
  if (edit) { for (const [k, v] of Object.entries(edit.data)) if ($(`#reqform [name=${k}]`)) $(`#reqform [name=${k}]`).value = v; $("#reqform .primary").textContent = "Save changes"; }
  const map = makeMap($(".pickmap .map"), { globe: read("globe", true) }); await ready(map); if (!document.body.contains(map.getContainer())) return;
  wireBase(map); wireShow($(".pickmap"), null, () => map); wireGoto($(".pickmap"), map); showSites(map); wireGlobe($("#lglobe"), () => map);
  wireFolds($(".pickpage")); $('[data-fold="target-map"]').addEventListener("toggle", e => { if (e.target.open) map.resize(); });
  $("#reqform").addEventListener("invalid", e => { const d = e.target.closest("details"); if (d) d.open = true; }, true);   // a field left empty in a folded box: open it
  let mark; const put = () => { const a = +$("#lat").value, o = +$("#lon").value; if ($("#lat").value === "" || $("#lon").value === "" || Math.abs(a) > 90) return; mark = (mark || new maplibregl.Marker({ color: "#d11149" })).setLngLat([o, a]).addTo(map); };
  map.on("click", e => { if (map.placing) return; const w = e.lngLat.wrap(); $("#lat").value = w.lat.toFixed(4); $("#lon").value = w.lng.toFixed(4); put(); });
  const pick = $("#frommine"), fill = () => { const now = pick.value; pick.innerHTML = `<option value="">None</option>` + [["Pins", mine.list.filter(isPin)], ["Regions of interest", mine.list.filter(p => !isPin(p))]].filter(([, l]) => l.length).map(([t, l]) => `<optgroup label="${t}">${l.map(p => `<option value="${esc(String(p.id))}">${esc(p.name)}</option>`).join("")}</optgroup>`).join(""); pick.value = now; };
  loadMine().then(fill); pick.onfocus = fill;
  pick.onchange = () => { const p = mineOf(pick.value); if (!p) return; const [o, a] = placeCentre(p); $("#lat").value = a.toFixed(4); $("#lon").value = o.toFixed(4); if (!$("#name").value) $("#name").value = p.name; put(); isPin(p) ? map.flyTo({ center: [o, a], zoom: Math.max(5, map.getZoom()) }) : map.fitBounds(placeBounds(p), { padding: 60, maxZoom: 9 }); };
  $("#lat").oninput = $("#lon").oninput = put; if (edit) { put(); map.jumpTo({ center: [edit.data.lon, edit.data.lat], zoom: 5 }); }
}
export const requestText = r => r.kind === "target" ? `${r.data.name} (${r.data.lat}, ${r.data.lon}), ${r.data.from} to ${r.data.to}, ${r.data.times} capture${r.data.times > 1 ? "s" : ""}, ${r.data.satellite === "any" ? "either satellite" : r.data.satellite}` : `${r.data.captures.length} capture${r.data.captures.length > 1 ? "s" : ""}: ${r.data.up_to === "L1C" ? "L1C only" : r.data.methods.map(m => METHODS[m]).join(", ")}${r.data.setup ? " (own setup)" : r.data.profile ? ` (${r.data.profile})` : ""}${r.data.georeferencing ? `, ${georefText(r.data.georeferencing).toLowerCase()}` : ""}${r.data.priority && r.data.priority !== "normal" ? `, ${r.data.priority} priority` : ""}`;
