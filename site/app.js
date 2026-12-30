// HYPSO Data Portal: the site's script, no framework and no build step. This file starts it: routing, keys, the side bars,
// menus, the theme. The rest are ES modules in js/ (core first: it imports nothing), loaded by the browser as they are:
// core, basket, maps, pictures, explore, capture, session, tables, processing, slides, requests, account, pages, settings.
import { REPOSITORY } from "./js/settings.js";
import { $, SITE, api, demo, esc, fail, keep, load, loadSets, mayProcess, mayRequest, page, read, state, viewOnly } from "./js/core.js";
import { basketPage, requestsPage } from "./js/basket.js";
import { EXTRAS, css, darkBase, mine, showColours } from "./js/maps.js";
import { explorer } from "./js/explore.js";
import { capturePage, datasetsPage, setPage, setByPath } from "./js/capture.js";
import { askPage, forgotPage, inboxPage, join, kindOf, linkPage, resetPage, signIn, whoAmI } from "./js/session.js";
import { TB, tbl } from "./js/tables.js";
import { editRequest, requestProcessing, requestTarget, setupPage } from "./js/processing.js";
import { satFlying } from "./js/slides.js";
import { adminPage, filesPage, queuePage, setupsPage } from "./js/requests.js";
import { ACCOUNT_TABS, account, favouritesPage, manages, minePage } from "./js/account.js";
import { PAGES, datasetCite, home, infoPage, satPage, wireCopy } from "./js/pages.js";
import { validationCite, validationPage } from "./js/validation.js";
export const notFound = () => { page.innerHTML = `<div class="home"><h1>Not found</h1><p>This capture or dataset is not in the catalog. <a href="#/">Home</a></p></div>`; };

export function route() {
  Object.assign(EXTRAS, { key: "extras", hidden: "outlinesHidden" }); state.mosaicOn = false; state.usePlace = null; mine.after = null; state.maps.forEach(m => m.drawOff && m.drawOff());
  pressed.clear(); $("#keyhelp")?.remove(); state.maps.forEach(m => m.remove()); state.maps = []; if (state.gallery) { state.gallery.stop(); state.gallery = null; }
  const [path, query] = (location.hash.slice(1) || "/").split("?"), p = path.split("/").filter(Boolean).map(decodeURIComponent), f = Object.fromEntries(new URLSearchParams(query));
  document.title = SITE; page.scrollTop = 0; window.scrollTo(0, 0);
  const k = p.indexOf("captures"), about = k >= 0 && p[k + 1] ? `#/${p.slice(0, k + 2).map(encodeURIComponent).join("/")}/cite` : p[0] === "datasets" && p[1] ? `#/datasets/${encodeURIComponent(p[1])}/cite` : p[0] === "validation" ? `#/validation/cite${f.hypso ? `?hypso=${encodeURIComponent(f.hypso)}` : ""}` : "#/cite";
  $("#cite-link").href = about;                // from a capture: that capture's citation; from a dataset: the dataset's; from Validation: its own
  const report = $("#report-link"); if (report) report.href = `${REPOSITORY}/issues/new?` + new URLSearchParams({ title: "Problem: ", body: `Page: ${location.hash || "#/"}\nCopy: ${viewOnly ? "view only" : state.demo ? "demo" : "portal"}\n\nWhat went wrong:\n\n\nWhat you expected:\n\n` });   // the page only, never the server's address
  if (state.required && !state.user && !["join", "ask", "privacy", "contact", "forgot", "reset", "verify", "signin"].includes(p[0])) return signIn();
  if (viewOnly && (["basket", "requests", "request", "inbox", "ask", "join", "admin", "order", "decide", "setup", "queue", "forgot", "reset", "verify", "signin", "files"].includes(p[0]) || (p[0] === "account" && p[1] !== "places"))) return location.replace("#/");
  if (p[0] === "information") return location.replace("#/about");   // the old page, now part of About
  if (state.demo && p[0] === "join") page.innerHTML = `<div class="home"><h1>Not in the demo</h1><p>In the portal, the invited person would choose a password here. The demo has no passwords. <a href="#/">Home</a></p></div>`;
  else if (PAGES[p[0]]) { infoPage(p[0], PAGES[p[0]]()); wireCopy(page); }
  else if (p[0] === "list") explorer(f, undefined, "table");
  else if (p[0] === "gallery") explorer(f, undefined, "show");
  else if (p[0] === "satellite") explorer(f, undefined, "sat");
  else if (p[0] === "hypso") satPage(p[1] || "HYPSO-2");
  else if (p[0] === "sets") setPage(p[1]);
  else if (p[0] === "user" && p[1] && p[2]) { const x = setByPath(p[1], p[2]); explorer({ ...f, set: x ? String(x.id) : `user:${p[1]}/${p[2]}` }, undefined, f.mode || "map"); }   /* a dataset of users by its owner and name; not found: Explore says so */
  else if (p[0] === "inbox") inboxPage();
  else if (p[0] === "decide" || (p[0] === "admin" && p[1] === "requests")) location.replace(state.user && manages(state.user).includes("processing") ? "#/queue" : "#/account/answer");
  else if (p[0] === "admin") adminPage(p[1], p[2]);
  else if (p[0] === "account" && p[1] === "places" && !state.user) { page.innerHTML = `<div class="home account wideinfo"><div id="acc"></div></div>`; minePage($("#acc")); }
  else if (p[0] === "account") account(p[1]);
  else if (p[0] === "ask") askPage();
  else if (p[0] === "basket") { if (location.hash.endsWith("?requests")) location.replace("#/requests"); else basketPage(); }
  else if (p[0] === "requests") requestsPage();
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
  else if (p[0] === "validation" && p[1] === "cite") validationCite(f);
  else if (p[0] === "validation") validationPage(p[1], f);
  else if (p[0] === "datasets" && state.datasets.some(d => d.name === p[1]) && p[2] === "cite") { const d = state.datasets.find(x => x.name === p[1]); infoPage("cite", datasetCite(d)); document.title = `Cite ${d.title} - ${SITE}`; wireCopy(page); }
  else if (p[0] === "datasets" && state.datasets.some(d => d.name === p[1])) p[2] === "captures" ? capturePage(p[3], p[1], p[4]) : explorer(f, p[1], f.mode);
  else notFound();
}
// ---------------------------------------------------------------- moving the map with the keyboard, flat or globe, on any page with a map
const MAP_KEYS = [["W A S D", "move"], ["Z X or − +", "zoom out, in"], ["Q E", "turn"], ["R V", "tilt up, down"], ["N", "north up, not tilted"], ["G", "globe or flat map"], ["Shift", "faster"], ["Ctrl/⌘ or Shift + click", "add a capture to the selection"], ["Shift + drag", "select the captures in a box"], ["C", "gallery: back to the capture (Reset view), the camera moves on"], ["H", "Explore: hide or show the captures"], ["T", "Explore: name and picture when pointing, on or off"], ["?", "this help"]];
const pressed = new Set();
let moving = 0;
const liveMap = () => { const m = state.maps[state.maps.length - 1]; return m && m.getContainer().offsetParent && !m.getContainer().closest("[data-view=table]") && !m.getContainer().parentElement.matches(".picture") ? m : null; };
function moveMap(last) {
  const m = liveMap(); if (!m || !pressed.size) { moving = 0; if (m) m.fire("keymoved"); return; }
  const t = performance.now(), k = Math.min(3, (t - last) / 16) * (pressed.has("shift") ? 3 : 1), on = (a, b) => (pressed.has(a) ? 1 : 0) - (pressed.has(b) ? 1 : 0);
  const x = on("d", "a"), y = on("s", "w"), z = on("x", "z") + on("+", "-"), turn = on("e", "q"), tilt = on("r", "v");
  if (x || y) m.panBy([9 * k * x, 9 * k * y], { duration: 0 }); if (z) m.setZoom(m.getZoom() + 0.028 * k * z); if (turn) m.setBearing(m.getBearing() + 1.3 * k * turn); if (tilt) m.setPitch(Math.max(0, Math.min(m.getMaxPitch(), m.getPitch() + 0.9 * k * tilt)));
  moving = requestAnimationFrame(() => moveMap(t));
}
export function keyHelp() {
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
window.addEventListener("blur", () => pressed.clear());
document.addEventListener("focusin", e => { if (/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) pressed.clear(); });
// everything of display kept in this browser back to the usual (not the order being made, nor one's own pins)
document.addEventListener("click", e => { if (!e.target.closest("[data-resetall]")) return; const keep = new Set(["hypso.basket", "hypso.kinds", "hypso.bcells", "hypso.bvariants", "hypso.marks", "hypso.mine"]); for (const k of Object.keys(localStorage)) if (k.startsWith("hypso.") && !keep.has(k)) localStorage.removeItem(k); const s = $("#resetsaid"); if (s) s.textContent = "Done: the usual choices from now on."; });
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
export const narrow = () => matchMedia("(max-width:900px)").matches;
const sideKind = pp => pp.matches(".acctpage") ? "accounts" : pp.matches(".ppage") ? "places" : pp.matches(".apage") ? "answer" : pp.matches(".bpage") ? (pp.dataset.tab === "basket" ? "basket" : "requests") : pp.matches(".qpage") ? "queue" : "processing";
const SIDE_NAMES = { processing: [["Filters", "tools"], ["Preview", "show"]], queue: [["Queue", "queue"], ["Details", "info"]], basket: [["Orders", "saved"], ["Download or process", "csv"]], requests: [["Find", "find"], ["Details", "info"]], answer: [["Find", "find"], ["Answer", "info"]], places: [["Draw and find", "pin"], ["Pins and regions", "list"]], accounts: [["Find and invite", "find"], ["Details", "info"]] };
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
document.addEventListener("pointerup", pdrop);
document.addEventListener("pointercancel", pdrop);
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
export function userMenu() {
  const a = $("#account"), m = $("#usermenu"), u = state.user;
  a.setAttribute("aria-haspopup", u ? "menu" : "false"); a.setAttribute("aria-expanded", "false"); m.hidden = true;
  if (!u) { a.onclick = null; m.innerHTML = ""; return; }
  a.innerHTML = `${esc(u.name)} <span class="caret" aria-hidden="true">▾</span>`;
  const n = u.inbox || 0, item = (h, t, x = "") => `<a role="menuitem" href="${h}">${t}${x}</a>`;
  m.innerHTML = `<div class="who-head"><b>${esc(u.name)}</b><span class="mute small">${esc(kindOf(u))}</span></div>`
    + item("#/inbox", "Inbox", n ? ` <span class="badge bell">${n}</span>` : "") + `<hr>` + item("#/basket", "Basket") + item("#/requests", "My requests") + item("#/account/places", "Pins and regions") + item("#/favourites", "Favourites") + (mayRequest() || mayProcess() || u.role === "admin" ? item("#/setup", "Processing setup") + item("#/setups", "Processing setups") : "") + (["queue", "request", "process", "process_now", "start_processing", "approve_processing", "admin"].some(k => u.permissions?.includes(k)) || manages(u).includes("processing") ? item("#/queue", "Processing queue", manages(u).includes("processing") && u.decide ? ` <span class="badge bell">${u.decide}</span>` : "") : "")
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
export function setDrawer(open) {
  if (open) setMenu(false);
  document.body.classList.toggle("drawer", open);
  document.querySelectorAll("[data-drawer], #hide-filters").forEach(b => b.setAttribute("aria-expanded", String(open)));
  if (open) $(".side [aria-current]")?.scrollIntoView({ block: "center" });
}
export const drawn = () => document.body.classList.contains("menu") || document.body.classList.contains("drawer");
$("#menu").onclick = () => setMenu(!document.body.classList.contains("menu"));
$("#shade").onclick = () => { setMenu(false); setDrawer(false); };
window.addEventListener("keydown", e => { if (e.key === "Escape" && drawn()) { const m = document.body.classList.contains("menu"); setMenu(false); setDrawer(false); if (m) $("#menu").focus(); } });
window.addEventListener("hashchange", () => { setMenu(false); setDrawer(false); });
document.addEventListener("click", e => { if (e.target.closest("header nav a")) setMenu(false); if (e.target.closest(".side a")) setDrawer(false); if (e.target.closest("[data-drawer]")) setDrawer(!document.body.classList.contains("drawer")); });
// ---------------------------------------------------------------- light and dark: auto follows the system
const dark = matchMedia("(prefers-color-scheme: dark)"), picker = $("#theme");
function setTheme(mode) {
  document.documentElement.dataset.theme = mode === "auto" ? (dark.matches ? "dark" : "light") : mode;
  for (const m of state.maps) if (m.getLayer("sea")) { darkBase(m); showColours(m); m.setPaintProperty("sea", "background-color", css("--sea")); m.setPaintProperty("land", "fill-color", css("--land")); m.setPaintProperty("land", "fill-outline-color", css("--line")); m.polarCtl?.refresh(); }
}
const THEMES = ["auto", "light", "dark"], THEME_ICON = { auto: '<circle cx="12" cy="12" r="8.5"/><path d="M12 3.5a8.5 8.5 0 0 1 0 17z" fill="currentColor"/>', light: '<circle cx="12" cy="12" r="4.2"/><path d="M12 2v2.5M12 19.500v2.500M2 12h2.500M19.5 12H22M4.9 4.900l1.8 1.800M17.3 17.300l1.8 1.800M4.9 19.100l1.8-1.800M17.3 6.700l1.8-1.8"/>', dark: '<path d="M20 14.200A8.3 8.3 0 0 1 9.8 4a8.3 8.3 0 1 0 10.2 10.200z"/>' };
const THEME_TEXT = { auto: "as the device", light: "light", dark: "dark" };
let mode = read("theme", "auto");
if (!THEMES.includes(mode)) mode = "auto";
const modeNext = () => THEMES[(THEMES.indexOf(mode) + 1) % 3];
function showMode() {
  picker.innerHTML = `<svg viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${THEME_ICON[mode]}</svg>`;
  picker.title = `Colours: ${THEME_TEXT[mode]}. Click for ${THEME_TEXT[modeNext()]}`; picker.setAttribute("aria-label", picker.title); setTheme(mode);
}
picker.onclick = () => { mode = modeNext(); try { localStorage.setItem("hypso.theme", JSON.stringify(mode)); } catch { /* */ } showMode(); };
dark.addEventListener("change", () => setTheme(mode));
showMode();
export function inform(text) { fail(text, true); }           /* the same box in green: news, not a problem */
export function okText(el, text) { if (!el) return; el.classList.add("ok"); el.textContent = text; }   /* a form's message line in green */
window.addEventListener("unhandledrejection", e => fail(e.reason));
window.addEventListener("error", e => { if (/^ResizeObserver loop/.test(e.message || "")) return; fail(e.error || e.message); });
$("#basket-button").onclick = () => { location.hash = "#/basket"; };
window.addEventListener("hashchange", route);
const loading = load();
loading.catch(() => {});
whoAmI().then(() => {
  if (state.required && !state.user) { keep(); return route(); }
  return loading.then(() => { keep(); route(); if (demo) demo.page(async () => { await whoAmI(); await loadSets(); route(); }).catch(fail); });
}).catch(fail);
