// HYPSO Data Portal, basket.js: the Basket and My requests page.
import { $, METHODS, SITE, api, basket, basketFiles, copyText, demo, esc, fail, filesOf, keep, kind, loadSets, mayProcess, mayRequest, orderId, orderNote, orderSort, page, place, placeOrder, read, size, stamp, state, toggleBasket, undoable, url, useKey } from "./core.js";
import { datasetMenu, wireSetMenu } from "./capture.js";
import { whoAmI } from "./session.js";
import { REQUEST_METHODS, alsoMethods, editButton, georefDefault, loadSetup, mayNow, requestText, setupChoice, setupData, setupInfo } from "./processing.js";
import { ago, capWhy, requestDetail, requestTable, startActions, wireStart } from "./requests.js";
import { inform, okText } from "../app.js";
let allowNow = null;                             // the person's allocation (Account, Usage), for the estimates
/* laid out like the queue page: a bar (the title, Basket or My requests, where to choose captures), then on the left what is in
   it, Find and keeping it (saved orders), or Find among the requests; the captures or the requests in the middle; on the right
   downloading and processing the basket, or the request clicked */
let basketFind = "", myReqPick = null;          /* words to find in the basket; the request on the right */
const basketTicked = new Set();                  /* ticked captures */
/* takes captures out of the basket, with Undo */
function takeOut(names, text) {
  const items = [...basket.items];
  names.forEach(n => { basket.items.delete(n); basketTicked.delete(n); }); keep(); showBasket();
  undoable(text, () => { basket.items = new Set(items); keep(); showBasket(); });
}
const nCaps = n => `${n} capture${n === 1 ? "" : "s"}`;
const newMenu = () => `<details class="linkmenu"><summary title="Choose captures or ask for something new">New request ▾</summary><div><a href="#/captures" title="Choose captures on the map and add them to the basket">Choose captures in Explore</a>${mayRequest() || mayProcess() ? `<a href="#/request/processing" title="Captures on the HYPSO servers, to be processed here">Capture processing</a>` : ""}${mayRequest() ? `<a href="#/request/target" title="Ask for a new capture of a place">Request a target</a>` : ""}</div></details>`;
const mayRequests = () => !!state.user && (state.may === "order" || mayRequest() || mayProcess());
/* the basket (#/basket): one column, the captures, then downloading the processed ones and processing the others; saving it
   and the saved orders in the bar's menus. My requests is a page of its own (#/requests) */
export function basketPage() {
  document.title = `Basket - ${SITE}`;
  if (state.may !== "order") { if (mayRequests()) return location.replace("#/requests"); page.innerHTML = `<div class="home account"><h1>Basket</h1><p>Downloading several captures at once, or having them processed, needs an account here. <a href="#/account">Sign in</a></p></div>`; return; }
  page.innerHTML = `<div class="basketpage"><div class="procbar"><h1>Basket <span class="qn" id="bn-basket"></span></h1><span class="grow"></span>${state.user ? `<details class="linkmenu bmenu"><summary title="Keep what is in the basket: as an order to open again, or as a dataset">Save ▾</summary><div><form class="save" id="save"><input name="name" aria-label="Name" placeholder="Name" maxlength="80" required><div class="qbtns"><button value="order">Save as order</button><button value="set">Save as new dataset</button></div><p class="problem" role="alert"></p></form><div id="bsetmenu"></div></div></details><details class="linkmenu bmenu"><summary title="Orders you saved: open one to put its captures in the basket">Saved orders <span class="mute" id="ocount"></span> ▾</summary><div id="savedorders"></div></details>` : ""}${mayRequests() ? `<a class="button" href="#/requests" title="What you sent from here or Capture processing, and the answers">My requests</a>` : ""}${newMenu()}</div><div class="bcol" id="basket"></div></div>`;
  allowNow = null; showBasket(); savedOrders();
  if (state.user && !state.demo) api("usage").then(a => { allowNow = a; if ($("#basket")) showBasket(); }).catch(() => {});
}
function wireSave() {
  const f = $("#save"); if (!f || f.dataset.wired) return; f.dataset.wired = "1";
  const m = $("#bsetmenu"); if (m) { m.innerHTML = datasetMenu([...basket.items], "Add to existing dataset"); wireSetMenu(m, () => [...basket.items]); }
  f.onsubmit = async e => { e.preventDefault(); const name = f.name.value, note = $(".problem", f); try { if (e.submitter?.value === "set") { await api("sets/add", { name, captures: [...basket.items] }); await loadSets(); okText(note, "Saved under Datasets."); } else { await api("orders", { name, items: [...basket.items], kinds: [...basket.kinds] }); okText(note, "Saved."); savedOrders(); } } catch (err) { note.classList.remove("ok"); note.textContent = err.message; } };
}
/* My requests (#/requests): processing and target requests, Find on the left, the one clicked on the right */
export function requestsPage() {
  document.title = `My requests - ${SITE}`;
  if (!mayRequests()) { page.innerHTML = `<div class="home account"><h1>My requests</h1><p>Requests need an account here. <a href="#/account">Sign in</a></p></div>`; return; }
  page.innerHTML = `<div class="procpage qpage bpage" data-tab="requests"><div class="procbar"><h1>My requests <span class="qn" id="bn-requests"></span></h1><span class="grow"></span>${state.may === "order" ? `<a class="button" href="#/basket" title="Captures to download or to have processed">Basket</a>` : ""}${newMenu()}</div><div class="procgrid" id="myreqs"></div></div>`;
  myRequests($("#myreqs"));
}
/* finished requests out of a list (hidden, not deleted): my own (hidden_own), or for who answers them (hidden_staff) */
export const REQ_FINISHED = ["done", "partial", "failed", "rejected", "cancelled"];   /* partial: some captures processed, the others not */
state.myReqShowHidden = false;
state.staffShowHidden = false;
export const hideButton = (r, col) => !REQ_FINISHED.includes(r.status) ? "" : r[col] ? `<button type="button" data-unhide>Show in the list again</button>` : `<button type="button" data-hide title="Out of this list; nothing is deleted">Remove from the list</button>`;
export const hideBar = (list, hiddenN, showing, col) => { const done = list.filter(r => REQ_FINISHED.includes(r.status) && !r[col]).length;
  return done || hiddenN ? `<div class="row formbtns">${done ? `<button type="button" data-hidedone>Clear finished (${done})</button>` : ""}${hiddenN ? `<button type="button" data-showhidden>${showing ? "Hide removed" : `Show ${hiddenN} removed`}</button>` : ""}<span class="mute small">Finished: done, partial, failed, rejected or cancelled. Removing only takes them out of this list.</span></div>` : ""; };
export const wireHide = (t, r, staff, after) => { const h = $("[data-hide]", t), u = $("[data-unhide]", t);
  if (h) h.onclick = async () => { await api("requests/hide", { ids: [r.id], staff }); after(); };
  if (u) u.onclick = async () => { await api("requests/hide", { ids: [r.id], staff, hide: false }); after(); }; };
export const wireHideBar = (el, list, staff, after, toggle) => { const col = staff ? "hidden_staff" : "hidden_own", d = $("[data-hidedone]", el), s = $("[data-showhidden]", el);
  if (d) d.onclick = async () => { const ids = list.filter(r => REQ_FINISHED.includes(r.status) && !r[col]).map(r => r.id); if (!confirm(`Remove ${ids.length} finished requests from this list?\n\nNothing is deleted; "Show removed" brings them back.`)) return; await api("requests/hide", { ids, staff }); after(); };
  if (s) s.onclick = toggle; };
/* a request to open when its list is drawn (a capture page links the requests it was in): opened, scrolled to, then forgotten */
state.reqOpen = null;
/* a capture's folder on its HYPSO capture server: only for who holds the permission servers (the server sends the addresses then) */
/* the folder is <target folder>/<name>/; the target folder is the name's target except for some (airglow_minusZ in airglow/):
   those come from the server listing (server_captures.json dirs) */
state.serverDirs = {};
export const serverUrl = (name, sat) => { const base = state.user?.servers?.[sat]; return base && /^[A-Za-z0-9_.-]+$/.test(name) ? `${base}/${encodeURIComponent(state.serverDirs[sat]?.[name] || name.replace(/_[^_]*$/, ""))}/${encodeURIComponent(name)}/` : ""; };
/* captures in open processing requests ({name: {id?, status, state, own}}, /api/requests/open): Capture processing marks them and links the request */
state.openReqs = {};
export const OPEN_STATE = { started: "processing", waiting: "queued", failed: "step failed", partial: "AC method failed", new: "asked for", accepted: "approved" };
document.addEventListener("click", e => { const a = e.target.closest?.("a[data-openreq]"); if (a) state.reqOpen = +a.dataset.openreq; });
const showReqOpen = el => { if (!state.reqOpen) return; const t = el.querySelector(`tr.reqrow[data-r="${state.reqOpen}"]`); state.reqOpen = null; if (t) { t.scrollIntoView({ block: "center" }); t.focus({ preventScroll: true }); } };
async function myRequests(el) {                 // my requests (processing and targets): what was sent from the basket or Capture processing, and its answers
  if (!el || !state.user) return; const all = await api("requests").catch(() => []); if (!document.body.contains(el)) return;
  const again = () => myRequests(el), hiddenN = all.filter(r => r.hidden_own).length, requests = state.myReqShowHidden ? all : all.filter(r => !r.hidden_own), waiting = requests.filter(r => r.status === "new").length;
  if ($("#bn-requests")) $("#bn-requests").textContent = requests.length || "";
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
  { const tools = $(".breqs .ptools", el), about = $(".qabout", el); if (tools && about) { about.classList.add("grow"); tools.querySelector(":scope > .grow")?.remove(); tools.prepend(about); } }   // the note and Columns, CSV on one row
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
  return `<details class="sub againbox" ${todo.length <= 5 ? "open" : ""}><summary>Again for the ${todo.length} not processed</summary><p class="mute small">Tick the captures to process again; the same methods and setup, as a new request${mayProcess() ? " queued at once" : " that a person approves"}.${some ? " Those where a retry is not recommended are not ticked." : ""}</p>${todo.length >= 10 ? `<input type="search" class="capfind" data-againfind placeholder="Find a capture" aria-label="Find a capture">` : ""}
    <label class="check small"><input type="checkbox" data-againall ${some ? "" : "checked"}> All</label><ul class="caplines againlines">${todo.map(c => { const n = String(c).split(" ")[0]; return `<li data-cap="${esc(n.toLowerCase())}"><label class="check"><input type="checkbox" data-againcap="${esc(c)}" ${hopeless(n) ? "" : "checked"}> <span title="${esc(n)}">${esc(n)}</span></label><span class="badge ${(r.progress || {})[n] === "failed" ? "st-rejected" : "st-new"}" title="${esc(why(n).map(x => `${x.name}: ${x.reason}`).join("\n"))}">${(r.progress || {})[n] === "failed" ? (why(n).length ? esc([...new Set(why(n).map(x => x.short))].join(", ")) : "a step failed") : "not done"}</span>${capWhy(why(n))}</li>`; }).join("")}</ul>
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
/* a saved order keeps kind names: its cells and versions again, from its captures' files of those kinds */
function fromKinds(o) { const fs = o.items.map(n => state.byName.get(n)).filter(c => c?.processed).flatMap(c => filesOf(c)).filter(p => o.kinds.includes(kind(p))); if (!fs.length) return; basket.cells = new Set(fs.map(fileCell)); basket.variants = new Set(fs.flatMap(tokensOf)); }
async function savedOrders() {
  const el = $("#savedorders"); if (!el || !state.user) return; const orders = await api("orders").catch(() => []); if (!document.body.contains(el)) return;
  if ($("#ocount")) $("#ocount").textContent = orders.length ? `(${orders.length})` : "";
  el.innerHTML = `${orders.length ? `<ul class="olist">${orders.map(o => `<li><b title="${esc(o.name)}">${esc(o.name)}</b><span class="mute small">${new Date(o.created * 1000).toISOString().slice(0, 10)}, ${o.items.length} captures</span><span class="obtns"><button type="button" class="small" data-open="${o.id}" title="Put these captures in the basket, instead of what is in it">Open</button><button type="button" class="small" data-del="${o.id}" aria-label="Delete ${esc(o.name)}">Delete</button></span></li>`).join("")}</ul>` : `<p class="mute small">None yet: name the basket under Save, then Save as order.</p>`}`;
  el.querySelectorAll("[data-open]").forEach(b => b.onclick = () => { const o = orders.find(x => x.id === +b.dataset.open); basket.items = new Set(o.items); basket.kinds = new Set(o.kinds); fromKinds(o); keep(); el.closest("details")?.removeAttribute("open"); showBasket(); window.scrollTo(0, 0); page.scrollTop = 0; });
  el.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => { if (confirm(`Delete the saved order ${orders.find(x => x.id === +b.dataset.del)?.name}?`)) { await api("orders/delete", { id: +b.dataset.del }); savedOrders(); } });
}
function basketEstimate(units, bytes) {          // what the basket uses of the allocation (44)
  const a = allowNow; if (!a) return { process: "", download: "" }; if (a.exempt) return { process: "Not limited (admin).", download: "Not limited (admin)." };
  const q = a.quota || {}, left = q.process_units ? q.process_units - a.process.units : null, gb = q.download_gb ? q.download_gb - a.download.bytes / 1e9 : null;
  const wait = a.cooldown_until ? ` Your next processing is possible after ${new Date(a.cooldown_until * 1000).toISOString().slice(0, 16).replace("T", " ")} UTC.` : "";
  return { process: (left == null ? `${units} units (captures × ${REQUEST_METHODS.length} methods); processing is not limited for you.` : `${units} units (captures × ${REQUEST_METHODS.length} methods) of the ${Math.max(0, left).toLocaleString("en")} left of ${q.process_units.toLocaleString("en")} in ${a.process_days} days${units > left ? ": <b>more than is left</b>, so it becomes a request" : ""}.`) + wait,
    download: gb == null ? "Downloads are not limited for you." : `${size(bytes)} of the ${Math.max(0, gb).toFixed(2)} GB left of ${q.download_gb} GB in ${a.download_days} days${bytes / 1e9 > gb ? ": <b>more than is left</b>" : ""}.` };
}
/* which files the basket downloads: by cell (a level, or a method and L2A, L2B or its extra file), with variants (labels such
   as direct, unmasked, v31v2spec) left out unless chosen; basket.kinds (the kind names the server knows) follows from them */
const fileCell = p => p.level === "L2A" ? `${p.method}|${p.grp === "AUX" ? "aux" : "l2a"}` : p.level === "L2B" ? `${p.method}|l2b` : `l1|${p.level}`;
const tokensOf = p => (p.label || "").split("-").filter(Boolean);
const wanted = p => basket.cells.has(fileCell(p)) && tokensOf(p).every(t => basket.variants.has(t));
const COLS = [["l2a", "L2A", "Reflectance after atmospheric correction (Rrs or rhos)"], ["l2b", "L2B", "Water quality made from it (chlorophyll, IOPs and others)"], ["aux", "Extras", "The method's own extra outputs (L2A AUX: aerosol, flags, uncertainties)"]];
const VARIANTS = { direct: "Direct georeferencing (from the satellite's position and attitude), as well as the default", unmasked: "Without the cloud and land mask, as well as the masked one", v31v2spec: "Made with calibration release V3.1v2spec, the one OC-SMART needs" };
const PRESETS = [["std", "Level 1C and OC-SMART's L2A (the standard)", c => c === "l1|L1C" || c === "ocsmart|l2a"], ["l1c", "Level 1C only (top of atmosphere)", c => c === "l1|L1C"], ["l2a", "Level 1C and every method's L2A", c => c === "l1|L1C" || c.endsWith("|l2a")], ["l2", "Level 1C, L2A and L2B", c => c === "l1|L1C" || /\|l2[ab]$/.test(c)], ["all", "Everything", () => true]];
function syncKinds(files) { if (!files.length) return; basket.kinds = new Set(files.filter(wanted).map(kind)); try { localStorage.setItem("hypso.kinds", JSON.stringify([...basket.kinds])); } catch { /* */ } }   /* only the kinds: the rest is kept when it changes */
function fileChoice(files) {
  const cells = new Map(); for (const p of files) { const c = fileCell(p); const x = cells.get(c) || { n: 0, bytes: 0, any: 0 }; x.any++; if (tokensOf(p).every(t => basket.variants.has(t))) { x.n++; x.bytes += p.size; } cells.set(c, x); }
  const preset = PRESETS.find(([, , f]) => [...cells.keys()].every(c => f(c) === basket.cells.has(c)))?.[0] || "";
  const box = (c, label, tip = "") => { const x = cells.get(c); return x ? `<label class="check" title="${esc(`${x.n} file${x.n === 1 ? "" : "s"}${tip ? ": " + tip : ""}`)}"><span><span class="bk">${esc(label)} </span><span class="mute small">${x.n ? size(x.bytes) : "none"}</span></span><input type="checkbox" data-cell="${esc(c)}" ${basket.cells.has(c) ? "checked" : ""}></label>` : ""; };
  const l1 = [...cells.keys()].filter(c => c.startsWith("l1|")).sort(), methods = Object.keys(METHODS).filter(m => COLS.some(([k]) => cells.has(`${m}|${k}`)));
  const cols = COLS.filter(([k]) => methods.some(m => cells.has(`${m}|${k}`)));
  const tokens = [...new Set(files.flatMap(tokensOf))].sort(), L1TIP = { L1A: "as downlinked, raw counts", L1C: "calibrated and georeferenced, top of atmosphere" };
  const NAMES = { direct: "Direct georeferencing", unmasked: "Unmasked", v31v2spec: "Calibration V3.1v2spec" };
  return `<label class="bfield">Files<select id="bpreset" title="A choice of levels and methods; tick below for your own">${PRESETS.map(([k, t]) => `<option value="${k}" ${k === preset ? "selected" : ""}>${t}</option>`).join("")}<option value="" ${preset ? "" : "selected"}>Own choice</option></select></label>
    ${l1.length ? `<div class="bfiles"><h3>Level 1</h3><table class="bfiletable"><thead><tr><th></th>${l1.map(c => `<th title="${esc(L1TIP[c.slice(3)] || "")}">${c.slice(3)}</th>`).join("")}</tr></thead><tbody><tr><th>HYPSO</th>${l1.map(c => `<td>${box(c, c.slice(3), L1TIP[c.slice(3)] || "")}</td>`).join("")}</tr></tbody></table></div>` : ""}
    ${methods.length ? `<div class="bfiles"><h3>Level 2</h3><table class="bfiletable"><thead><tr><th></th>${cols.map(([, t, tip]) => `<th title="${esc(tip)}">${t}</th>`).join("")}</tr></thead><tbody>
      ${methods.map(m => `<tr><th>${esc(METHODS[m])}</th>${cols.map(([k, t, tip]) => `<td>${box(`${m}|${k}`, t, tip)}</td>`).join("")}</tr>`).join("")}</tbody></table></div>` : ""}
    ${tokens.length ? `<div class="bfiles"><h3 title="Some captures have these too; the default files are always included">Versions</h3><div class="bchecks">${tokens.map(t => `<label class="check" title="${esc(VARIANTS[t] || t)}"><span>${esc(NAMES[t] || t)}</span><input type="checkbox" data-variant="${esc(t)}" ${basket.variants.has(t) ? "checked" : ""}></label>`).join("")}</div></div>` : ""}`;
}
const procChoice = { choice: "", priority: "normal", upto: "L2", georef: "", tried: false };       // the basket's Setup and Priority, kept while it is redrawn
function showBasket() {
  if (state.may !== "order") return;
  if (location.hash.split("?")[0] !== "#/basket") { location.hash = "#/basket"; return; }
  const box = $("#basket"); if (!box) return; const caps = [...basket.items].map(n => state.byName.get(n)).filter(Boolean);
  const done = caps.filter(c => c.processed), todo = caps.filter(c => !c.processed), direct = mayProcess();
  const files = done.flatMap(c => filesOf(c)); syncKinds(files);
  const chosen = done.flatMap(c => basketFiles(c).map(p => [c, p]));
  const total = chosen.reduce((n, [, p]) => n + p.size, 0), base = new URL(".", location.href.split("#")[0]).href;
  const id = orderId(chosen.map(([c, p]) => p.sha256 || c.name + p.file)), est = basketEstimate(todo.length * REQUEST_METHODS.length, total);
  const lines = ["#!/bin/sh", `# HYPSO Data Portal, order ${id}`, `# ${chosen.length} files, ${size(total)}. An interrupted download goes on when this is run again.`, "set -e",
    ...chosen.map(([c, p]) => `curl -fL -C - --create-dirs -o '${c.name}/${p.file.split("/").pop()}' '${base}${url(c, p.file)}'`),
    "cat > SHA256SUMS <<'EOF'", ...chosen.filter(([, p]) => p.sha256).map(([c, p]) => `${p.sha256}  ${c.name}/${p.file.split("/").pop()}`), "EOF", "sha256sum -c SHA256SUMS"].join("\n") + "\n";
  const head = [["name", "Capture"], ["time", "Time (UTC)"], ["place", "Place"], ["then", "Then"], ["size", "Files"]];
  const rows = caps.map(c => { const mine = c.processed ? basketFiles(c) : []; return { c, name: c.name, place: place(c), time: stamp(c).replace(" UTC", ""), satellite: c.satellite || "", then: c.processed ? "download" : "process", files: mine.length, size: mine.reduce((n, p) => n + p.size, 0) }; });
  rows.sort((a, b) => { const x = a[orderSort.key], y = b[orderSort.key]; return (typeof x === "number" ? x - y : x.localeCompare(y)) * (orderSort.down ? -1 : 1); });
  for (const n of [...basketTicked]) if (!basket.items.has(n)) basketTicked.delete(n);
  const ticked = caps.filter(c => basketTicked.has(c.name)).map(c => c.name), reason = $("#breason", box)?.value || "";
  const words = basketFind.toLowerCase().split(/\s+/).filter(Boolean), hit = r => words.every(w => `${r.name} ${r.place} ${r.satellite} ${r.then}`.toLowerCase().includes(w));
  const at = $(".ordersheet", box), was = at ? [at.scrollTop, at.scrollLeft] : null;
  box.innerHTML = !caps.length ? `<section class="card bempty"><p>Nothing in the basket yet.</p><p class="mute small">Add captures in Explore${state.user ? ", or open a saved order (Saved orders, above)" : ""}.</p></section>`
    : `<section class="card bcaps"><div class="boxhead"><h2>${nCaps(caps.length)}</h2><span class="mute small">${done.length} to download, ${todo.length} to process</span></div>
    <div class="row btools"><input type="search" id="bword" value="${esc(basketFind)}" placeholder="Find: name, place, satellite" aria-label="Find in the basket"><span class="grow"></span><button type="button" id="tickout" ${ticked.length ? "" : "disabled"} title="Take the ticked captures out of the basket">Take out ticked</button><button type="button" id="tickkeep" ${ticked.length && ticked.length < caps.length ? "" : "disabled"} title="Take every capture but the ticked ones out of the basket">Keep only ticked</button><button type="button" id="empty" title="Take every capture out of the basket (Undo brings them back)">Empty the basket</button></div>
    <div class="proctable sheet ordersheet"><table><thead><tr><th class="tick"><input type="checkbox" data-tickall aria-label="Tick all shown" ${rows.filter(hit).length && rows.filter(hit).every(r => basketTicked.has(r.name)) ? "checked" : ""}></th>${head.map(([k, t]) => `<th aria-sort="${k === orderSort.key ? (orderSort.down ? "descending" : "ascending") : "none"}"><button type="button" data-osort="${k}">${t}<i>${k === orderSort.key ? (orderSort.down ? "▼" : "▲") : ""}</i></button></th>`).join("")}<th></th></tr></thead>
      <tbody>${rows.map(r => `<tr data-find="${esc(`${r.name} ${r.place} ${r.satellite} ${r.then}`.toLowerCase())}" ${hit(r) ? "" : "hidden"}><td class="tick"><input type="checkbox" data-tick="${esc(r.name)}" aria-label="Tick ${esc(r.name)}" ${basketTicked.has(r.name) ? "checked" : ""}></td><td><a href="#/captures/${encodeURIComponent(r.c.name)}" title="${esc(r.c.name)}${r.satellite ? `, ${esc(r.satellite)}` : ""}">${esc(r.c.name.replace(/_\d{4}-\d\d-\d\dT[\d-]+Z$/, ""))}</a></td><td class="nowrap" title="${esc(r.time)} UTC">${esc(r.time.slice(0, 16))}</td><td class="bplace" title="${esc(r.place)}">${esc(r.place)}</td><td><span class="badge ${r.then === "process" ? "st-new" : "st-done"}">${r.then}</span></td><td class="n nowrap">${r.c.processed ? `${r.files} file${r.files === 1 ? "" : "s"}, ${size(r.size)}` : ""}</td><td><button type="button" class="x" data-drop="${esc(r.c.name)}" aria-label="Remove ${esc(r.c.name)}" title="Take out of the basket">×</button></td></tr>`).join("")}</tbody></table></div></section>
    ${done.length ? `<section class="card basketpart"><div class="boxhead"><h2>Download ${nCaps(done.length)}</h2></div>${fileChoice(files)}
      <p class="bline"><b>${chosen.length} file${chosen.length === 1 ? "" : "s"}, ${size(total)}</b> <span class="mute small">order ${id}</span></p>${est.download ? `<p class="mute small">${est.download}</p>` : ""}
      ${orderNote(done.length)}<p class="problem" id="orderbad" role="alert"></p>${state.scripts ? `<div class="row formbtns"><button class="primary" id="script" ${chosen.length ? "" : "disabled"}>Download script (curl)</button><button id="list" ${chosen.length ? "" : "disabled"}>File list</button><button type="button" id="copycmd" ${chosen.length ? "" : "disabled"} title="Copy the whole script, with its download key">Copy the script</button></div><details class="sub bscript"><summary>Show the script</summary><pre>${esc(lines.split("\n").slice(0, 12).join("\n"))}${lines.split("\n").length > 12 ? "\n…" : ""}</pre></details>` : `<p class="mute">Downloads by script are switched off here: download files on the page of each capture.</p>`}</section>` : ""}
    ${todo.length ? `<section class="card basketpart"><div class="boxhead"><h2>Process ${nCaps(todo.length)}</h2></div>
      <p class="mute small">${est.process}</p>${setupChoice(procChoice.choice, procChoice.priority, procChoice.upto, procChoice.georef)}${todo.some(c => c.satellite === "HYPSO-1") ? `<p class="mute small">HYPSO-1: atmospheric correction is not developed yet; it may only give Level 1.</p>` : ""}
      <div class="fieldgrid"><label class="wide">What it is for, and anything special${direct ? " (needed for a request)" : ""}<textarea id="breason" rows="3" maxlength="2000">${esc(reason)}</textarea></label></div><label class="check" title="After the processing, the portal's analysis pages of the captures it processed, made one request at a time when the machine has room; the Inbox tells you"><input type="checkbox" id="bpages" checked> Also make the analysis pages of these captures afterwards</label><p class="problem" id="processbad" role="alert"></p>
      <div class="row formbtns">${direct ? `<button class="primary" data-run="queue">Process: queue</button>${mayNow() ? `<button data-run="now">Process now in the background</button>` : ""}<button data-run="request">Send as a request</button>` : `<button class="primary" data-run="request">Send request</button>`}</div></section>` : ""}`;
  const bc = $("#bn-basket"); if (bc) bc.textContent = caps.length ? `${caps.length}` : "";
  const bw = $("#bword", box); if (bw) bw.oninput = () => { basketFind = bw.value; const w = basketFind.toLowerCase().split(/\s+/).filter(Boolean); box.querySelectorAll(".ordersheet tbody tr[data-find]").forEach(t => { t.hidden = !w.every(x => t.dataset.find.includes(x)); }); };
  if ($("#empty", box)) $("#empty", box).onclick = () => takeOut([...basket.items], `Basket emptied: ${nCaps(basket.items.size)} taken out.`);
  if ($("#tickout", box)) { $("#tickout", box).onclick = () => takeOut(ticked, `${nCaps(ticked.length)} taken out of the basket.`); $("#tickkeep", box).onclick = () => { const out = caps.map(c => c.name).filter(n => !basketTicked.has(n)); takeOut(out, `${nCaps(out.length)} taken out: only the ${ticked.length} ticked are left.`); }; }
  const sheet = $(".ordersheet", box); if (sheet) sheet.onchange = e => { const t = e.target;
    if (t.matches("[data-tick]")) { t.checked ? basketTicked.add(t.dataset.tick) : basketTicked.delete(t.dataset.tick); showBasket(); }
    else if (t.matches("[data-tickall]")) { rows.filter(hit).forEach(r => t.checked ? basketTicked.add(r.name) : basketTicked.delete(r.name)); showBasket(); } };
  box.querySelectorAll("[data-cell]").forEach(i => i.onchange = () => { i.checked ? basket.cells.add(i.dataset.cell) : basket.cells.delete(i.dataset.cell); keep(); showBasket(); });
  box.querySelectorAll("[data-variant]").forEach(i => i.onchange = () => { i.checked ? basket.variants.add(i.dataset.variant) : basket.variants.delete(i.dataset.variant); keep(); showBasket(); });
  const ps = $("#bpreset", box); if (ps) ps.onchange = () => { const f = PRESETS.find(([k]) => k === ps.value)?.[2]; if (!f) return; const present = new Set(files.map(fileCell)); basket.cells = new Set([...basket.cells].filter(c => !present.has(c))); present.forEach(c => f(c) && basket.cells.add(c)); keep(); showBasket(); };
  if ($("#copycmd", box)) $("#copycmd", box).onclick = async e => {
    const b = e.currentTarget; try { const text = useKey(await placeOrder(), lines); await copyText(text); b.textContent = "Copied"; setTimeout(() => { b.textContent = "Copy the script"; }, 1500); } catch (err) { $("#orderbad", box).textContent = err.message; }
  };
  const take = async (name, text) => { try { const key = await placeOrder(); saveText(name, useKey(key, text)); } catch (e) { $("#orderbad", box).textContent = e.message; } };
  if (state.scripts && $("#script", box)) { $("#script", box).onclick = () => take(`hypso_order_${id}.sh`, lines); $("#list", box).onclick = () => take(`hypso_order_${id}.txt`, chosen.map(([c, p]) => base + url(c, p.file)).join("\n") + "\n"); }
  box.querySelectorAll("[data-run]").forEach(b => b.onclick = async () => {
    const how = b.dataset.run, text = $("#breason", box).value, bad = $("#processbad", box); bad.textContent = "";
    const data = { captures: todo.map(c => `${c.name} ${c.satellite}`), methods: [...REQUEST_METHODS.map(m => m[0]), ...(procChoice.choice ? [] : alsoMethods(box))], mask: true, reason: text, ...setupData(procChoice.choice, procChoice.priority, procChoice.upto, procChoice.georef || georefDefault()), ...($("#bpages", box)?.checked ? { pages: true } : {}) };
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
  for (const [k, n] of [["choice", "setupchoice"], ["priority", "priority"], ["upto", "upto"], ["georef", "georefmode"]]) { const s = $(`[name=${n}]`, box); if (s) s.onchange = () => { procChoice[k] = s.value; }; }
  if (todo.length && state.user && !setupInfo && !procChoice.tried) { procChoice.tried = true; loadSetup().then(() => { if (location.hash.startsWith("#/basket")) showBasket(); }).catch(() => {}); }
  box.querySelectorAll("[data-osort]").forEach(b => b.onclick = () => { const k = b.dataset.osort; if (orderSort.key === k) orderSort.down = !orderSort.down; else Object.assign(orderSort, { key: k, down: ["time", "files", "size"].includes(k) }); showBasket(); $(`[data-osort="${k}"]`, box).focus({ preventScroll: true }); });
  if (was && $(".ordersheet", box)) { const el = $(".ordersheet", box); [el.scrollTop, el.scrollLeft] = was; }
  box.querySelectorAll("[data-drop]").forEach(b => b.onclick = () => takeOut([b.dataset.drop], `${b.dataset.drop} taken out of the basket.`));
  wireSave();
}
export function saveText(name, text) { if (demo) text = demo.text(name, text); const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }
