// HYPSO Data Portal, account.js: news of one's places, the Pins and regions page, Favourites, the Account page.
import { $, SITE, api, basketable, day, esc, favSet, loadRates, mayProcess, mayRequest, page, read, state, toggleBasket, viewOnly } from "./core.js";
import { saveText } from "./basket.js";
import { LOCAL_MOST, MINE_COLOUR, lockBox, wireLock, SHAPE_WORDS, SITES_TOO, distanceKm, drawNew, editCorners, inAccount, inRing, isPin, loadMine, makeMap, mapBox, mine, mineDo, mineOf, overPlace, placeBounds, placeWhere, placesFromGeoJSON, placesToGeoJSON, ready, showSites, wireBase, wireGlobe, wireGoto, wireShow } from "./maps.js";
import { kindOf, myPermissions, onForm, signIn, whoAmI } from "./session.js";
import { serverCaptures } from "./processing.js";
import { PROFILE_FIELDS, manageTable, requestTable, usageTab } from "./requests.js";
import { setHref } from "./capture.js";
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
export async function minePage(el) {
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
      <p class="mute small">${acc ? "Kept in your account (up to 200). A watched pin or region gives you a message in your inbox when a new capture covers it." : `Kept in this browser only (up to ${LOCAL_MOST}).${state.user || viewOnly ? "" : " Signed in, they are kept in your account, follow you to other computers and can be watched."}`} The same are in Explore, side bar, Places, and under Go to on every map.</p></aside>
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
    const detail = r => `<form class="mineedit wide"><div class="row" style="justify-content:start;align-items:end"><label>Name <input name="name" maxlength="80" required value="${esc(r.name)}"></label><label>Colour <input type="color" name="colour" value="${esc(r.colour || MINE_COLOUR)}"></label>${acc ? `<label class="check"><input type="checkbox" name="watch" ${r.watch ? "checked" : ""}> Watch: a message when a new capture covers it</label>` : ""}</div><label>Note <textarea name="note" rows="2" maxlength="1000">${esc(r.note || "")}</textarea></label>${lockBox(r)}<p class="mute small">${esc(r.where)}${isPin(r) && !r.locked ? "; drag the pin on the map to move it (Ctrl+Z puts it back)" : ""}</p><div class="row" style="justify-content:start"><button class="primary">Save</button><button type="button" data-show>Show on the map</button>${isPin(r) ? "" : `<button type="button" data-corners ${r.locked ? 'disabled title="Locked: unlock it to edit its corners"' : ""}>Edit corners</button>`}<a class="button" href="#/captures?show=${encodeURIComponent(r.pid)}" data-toplaces>Open in Explore</a><a class="button" href="#/captures?mine=${encodeURIComponent(r.pid)}">Captures here (${r.over})</a><button type="button" data-del>Delete</button></div><p class="problem small" role="alert"></p></form>`;
    const wire = (t, r) => {
      const f = $("form", t); if (!f) return; const p = mineOf(r.pid);
      f.onsubmit = async e => { e.preventDefault(); try { await mineDo("change", { id: r.pid, name: f.name.value, colour: f.colour.value, note: f.note.value, ...(f.watch ? { watch: f.watch.checked } : {}) }); } catch (x) { $(".problem", f).textContent = x.message; } };
      $("[data-show]", f).onclick = () => showOn(p);
      if ($("[data-corners]", f)) $("[data-corners]", f).onclick = () => { showOn(p); editCorners(map, p); };
      wireLock(f, p);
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
export async function favouritesPage() {               // the captures one keeps a heart on (64)
  await loadRates();
  location.replace(favSet() ? setHref(favSet()) : "#/captures?fav=1");     /* in Explore: signed in, the dataset Favourites; else the hearts kept in this browser */
}
// the person's pages (the user menu, in this order): Basket and requests (#/basket); Pins and regions; Answer requests (who
// approves); My account: Usage, Profile, Account settings; Administration (admins)
export const ACCOUNT_TABS = [["usage", "Usage"], ["profile", "Profile"], ["settings", "Account settings"]];
export const manages = u => ["processing", "target"].filter(k => u.role === "admin" || u.approves.includes(k));
export async function account(tab = "profile") {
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
      ${state.demo ? "<p class='mute'>The demo has no passwords.</p>" : u.api_only ? `<p class="mute">You sign in with an API key; this account has no password. An admin can add one (and an e-mail address) later.</p>` : me.email_login ? `<p class="mute">You sign in with a link mailed to <b>${esc(me.email_login)}</b>; there is no password.</p>` : `<form id="pw"><label for="old">Old password</label><input id="old" name="old" type="password" autocomplete="current-password" required><label for="new">New password (10 characters or more)</label><input id="new" name="new" type="password" autocomplete="new-password" minlength="10" maxlength="200" required><p class="problem" role="status"></p><button>Change password</button></form>`}
      <h2>API keys</h2><div id="mykeys"><p class="mute">Loading...</p></div>
      <h2>Permissions</h2>${myPermissions(u)}
      <h2>E-mail</h2><form id="mail"><label for="email">E-mail address (${u.role === "admin" ? "recommended: an admin may go without, but should have one" : u.api_only ? "optional for an account with API keys" : "needed"}; seen by you and the admins)</label><input id="email" name="email" type="email" autocomplete="email" maxlength="254" value="${esc(s.email)}" ${me.email_login ? "readonly" : ""} ${u.role === "admin" || u.api_only ? "" : "required"}>${s.email ? `<p class="small">${s.email_verified ? "✓ Confirmed." : `Not confirmed yet: open the link sent to it. <button type="button" class="small" id="resend">Send the link again</button>`}</p>` : ""}<label class="check"><input type="checkbox" name="email_notices" value="1" ${s.email_notices ? "checked" : ""}> Send me news by e-mail too</label><fieldset class="topics"><legend class="small">By e-mail, about</legend>${(me.topics || []).map(x => `<label class="check"><input type="checkbox" data-topic="${esc(x.key)}" ${(s.topics || {})[x.key] === false ? "" : "checked"}> ${esc(x.label)}</label>`).join("")}</fieldset><p class="mute small">${state.mail ? "News always come to the <a href=\"#/inbox\">Inbox</a>; by e-mail too once the address is confirmed. A new address gets a link to confirm it." : "The portal does not send e-mail yet: news come to the <a href=\"#/inbox\">Inbox</a>. Your choice is kept for when it does."}</p><p class="problem" role="status"></p><button>Save</button></form>
      <h2>Sessions</h2><p>${me.sessions} session${me.sessions === 1 ? "" : "s"} signed in.</p><div class="row" style="justify-content:start"><button id="out">Sign out</button><button id="all">Sign out everywhere</button></div>
      <h2>My data</h2><p><button id="mine">Download everything kept about me</button> <a href="#/privacy">Privacy</a></p>
      ${u.role === "admin" ? "<p class='mute'>Admins cannot delete their own account: another admin removes it, or takes the admin permission away first.</p>" : u.api_only ? "<p class='mute'>An account with API keys only is removed by an admin: ask one.</p>" : `<details class="fold"><summary><h2>Delete my account</h2></summary><form id="gone"><p>Deletes your profile, settings, orders, requests and messages. It cannot be undone.</p>${state.demo || me.email_login ? "" : `<label for="gpw">Password</label><input id="gpw" name="password" type="password" autocomplete="current-password" required>`}<p class="problem" role="alert"></p><button>Delete my account</button></form></details>`}`;
    myKeys($("#mykeys"));
    if ($("#pw")) onForm($("#pw"), async f => { await api("password", f); $("#pw").reset(); said($("#pw"), "Changed. Other sessions were signed out."); });
    onForm($("#mail"), async f => { const topics = Object.fromEntries([...document.querySelectorAll("#mail [data-topic]")].map(i => [i.dataset.topic, i.checked])), r = await api("settings", { email: f.email, email_notices: !!f.email_notices, topics }); await whoAmI(); await account("settings"); said($("#mail"), r.sent ? "Saved. A link to confirm the address is on its way." : "Saved."); });
    if ($("#resend")) $("#resend").onclick = async e => { e.target.disabled = true; try { const r = await api("settings", { email: s.email, email_notices: !!s.email_notices, resend: true }); said($("#mail"), r.sent ? "Sent." : "Not sent: please try again later."); } catch (err) { said($("#mail"), err.message); } };
    const left = async () => { await whoAmI(); if (state.required) return location.reload(); location.hash = "#/"; }, leave = async everywhere => { await api("logout", { everywhere }); left(); };
    $("#out").onclick = () => leave(false); $("#all").onclick = () => leave(true);
    $("#mine").onclick = async () => saveText(`hypso_portal_${u.name}_${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await api("my_data"), null, 1));
    if ($("#gone")) onForm($("#gone"), async f => { if (!confirm("Delete your account and everything in it?")) return; await api("delete_me", f); left(); });
  }
}

/* one's own API keys (never their secrets): an admin gives them, in Administration, API keys */
async function myKeys(el) {
  const day = t => t ? new Date(t * 1000).toISOString().slice(0, 10) : "";
  if (state.demo) { el.innerHTML = `<p class="mute">The demo has no API keys.</p>`; return; }
  let me; try { me = await api("v1/me"); } catch (e) { el.innerHTML = `<p class="problem">${esc(e.message)}</p>`; return; }
  const keys = me.keys || [];
  el.innerHTML = (keys.length ? `<div class="sheet"><table><thead><tr><th>Key</th><th>For</th><th>Made</th><th>Valid until</th><th>Last used</th></tr></thead><tbody>${keys.map(k => `<tr><td><code>hyp_${esc(k.id)}_...</code></td><td>${esc(k.label)}</td><td>${day(k.created)}</td><td>${k.expires ? day(k.expires) : "Never ends"}</td><td>${day(k.last_used) || "Not yet"}</td></tr>`).join("")}</tbody></table></div>` : `<p>None.</p>`)
    + `<p class="mute small">A key lets scripts search and download with your permissions and quotas (<a href="api/v1/openapi.json">the API</a>), sent as <code>Authorization: Bearer hyp_...</code>. Keys are given by an admin; ask one for a key, or to end one that may have leaked.</p>`;
}
