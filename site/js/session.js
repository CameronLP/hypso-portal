// HYPSO Data Portal, session.js: signing in, who is signed in, the inbox, asking for an account and permissions.
import { $, SITE, api, demo, esc, hides, loadHides, loadRates, loadSets, page, rates, read, state, viewOnly } from "./core.js";
import { PERMISSION_HELP, PERMISSION_NAMES, ago, permsOf, requestTable } from "./requests.js";
import { route, userMenu } from "../app.js";
let lastUnread = -1;
async function tellBrowser() {               // a notice of the browser, when the person has switched that on (Inbox)
  if (!read("notices", false) || !("Notification" in window) || Notification.permission !== "granted") return;
  const m = (await api("inbox").catch(() => [])).find(x => !x.read); if (!m) return;
  const note = new Notification("HYPSO Data Portal", { body: m.text, tag: "hypso-" + m.id }); note.onclick = () => { window.focus(); location.hash = "#/inbox"; note.close(); };
}
/* the Inbox as a sheet, like the request lists: Find, kind and read on the left, the messages in the middle (ticks for Mark read and
   Delete), the one clicked on the right; opening one marks it read */
const MESSAGE_KINDS = { request: "My request", decide: "To decide", failure: "Failed request", account_ask: "Account wish", account: "My account", place: "New captures", share: "Shared dataset", library: "Library check", down: "Portal status" };
const MESSAGE_COLUMNS = [["created", "Date", m => m.time], ["mkind", "Kind", m => MESSAGE_KINDS[m.kind] || m.kind], ["what", "Subject", m => m.text], ["from", "From", m => m.sender || "the portal"], ["readc", "Read", m => m.read ? "read" : "unread"]];
let inboxPick = null;
export async function inboxPage() {
  if (!state.user) return signIn();
  const at = location.hash, list = await api("inbox"); if (location.hash !== at) return;
  const can = "Notification" in window, on = can && read("notices", false) && Notification.permission === "granted", unread = list.filter(m => !m.read).length;
  document.title = `Inbox - ${SITE}`;
  page.innerHTML = `<div class="procpage qpage bpage inboxpage"><div class="procbar"><h1>Inbox</h1><span class="mute" id="mcount">${unread} unread of ${list.length}</span><span class="grow"></span><button type="button" id="allread" ${unread ? "" : "disabled"}>Mark all read</button><button type="button" id="clean" ${list.some(m => m.read) ? "" : "disabled"}>Delete read</button></div>
    <div class="procgrid"><aside class="procfilters bside"><h2 class="procfh">Find</h2><div class="mfind"></div><h2 class="procfh">Ticked</h2><div class="row mticked"><button type="button" id="tickread" disabled>Mark read</button><button type="button" id="tickdel" disabled>Delete</button></div>
      ${can ? `<h2 class="procfh">Notices</h2><label class="check small"><input type="checkbox" id="notices" ${on ? "checked" : ""}> Notify me in this browser, while the portal is open</label>` : ""}<p class="problem" role="alert"></p><p class="mute small">News about your requests and account, and new requests if you decide on them. Read messages are kept for 180 days, at most 300 in all.</p></aside>
    <section class="proccenter"><div class="msheet"></div></section><aside class="procside"><section class="card qpanel" id="mpanel" aria-live="polite"></section></aside></div></div>`;
  const panel = $("#mpanel"), act = async (a, d) => { try { await api("inbox/" + a, d); await whoAmI(); inboxPage(); } catch (e) { $(".inboxpage .problem").textContent = e.message; } };
  let chosenIds = [];
  const show = m => { inboxPick = m ? m.id : null;
    if (!m) { panel.innerHTML = `<p class="mute">${list.length ? "Click a message to read it here." : "Nothing yet. News about your requests, and new requests if you decide on them, come here."}</p>`; return; }
    const day = new Date(m.time * 1000).toISOString().slice(0, 16).replace("T", " ");
    panel.innerHTML = `<div class="qphead"><h2>${esc(MESSAGE_KINDS[m.kind] || "Message")}</h2><span class="grow"></span><button type="button" class="small" data-qclose aria-label="Close the message">×</button></div><p class="mute small">${esc(day)} UTC, ${esc(ago(m.time))}; from ${esc(m.sender || "the portal")}</p><p>${esc(m.text)}</p>
      <div class="row startrow">${m.link ? `<a class="button primary" href="${esc(m.link)}">Open</a>` : ""}<button type="button" data-unread>Mark unread</button><button type="button" data-del>Delete</button></div>`;
    $("[data-qclose]", panel).onclick = () => { show(null); page.querySelectorAll("tr.reqrow.picked").forEach(t => { t.classList.remove("picked"); t.setAttribute("aria-selected", "false"); }); };
    $("[data-unread]", panel).onclick = () => act("read", { id: m.id, unread: true }); $("[data-del]", panel).onclick = () => act("delete", { id: m.id });
    if (!m.read) { m.read = 1; api("inbox/read", { id: m.id }).then(whoAmI).catch(() => {}); const t = page.querySelector(`tr.reqrow[data-r="${m.id}"]`); t?.classList.remove("unread"); $("#mcount").textContent = `${list.filter(x => !x.read).length} unread of ${list.length}`; }
    if (window.innerWidth < 900) panel.scrollIntoView({ behavior: "smooth", block: "start" }); };
  requestTable($(".msheet"), list, { title: "Inbox", key: "inbox", columns: MESSAGE_COLUMNS, kinds: false, status: false, csv: "hypso_inbox", side: $(".mfind"), pick: show, picked: inboxPick,
    filters: [["mkind", "Kind", m => MESSAGE_KINDS[m.kind] || m.kind], ["read", "Read", m => m.read ? "read" : "unread"]], rowClass: m => m.read ? "" : "unread",
    tick: ids => { chosenIds = ids; $("#tickread").disabled = $("#tickdel").disabled = !ids.length; $("#tickread").textContent = ids.length ? `Mark ${ids.length} read` : "Mark read"; $("#tickdel").textContent = ids.length ? `Delete ${ids.length}` : "Delete"; } });
  $("#tickread").onclick = () => act("read", { ids: chosenIds }); $("#tickdel").onclick = () => { if (confirm(`Delete ${chosenIds.length} message${chosenIds.length === 1 ? "" : "s"}?`)) act("delete", { ids: chosenIds }); };
  $("#allread").onclick = () => act("read", {}); $("#clean").onclick = () => { if (confirm("Delete all read messages?")) act("delete", {}); };
  show(list.find(m => m.id === inboxPick));
  if (can) $("#notices").onchange = async e => { let ok = e.target.checked; if (ok) ok = (await Notification.requestPermission()) === "granted"; if (e.target.checked && !ok) $(".inboxpage .problem").textContent = "The browser does not allow notices for this site."; e.target.checked = ok; try { localStorage.setItem("hypso.notices", JSON.stringify(ok)); } catch { /* */ } };
}
// the page's own files changed on the server since this page was loaded: offer to reload (also checked every 5 minutes)
let siteLoaded = null;
const siteCheck = me => { const v = me?.site; if (!v) return; if (siteLoaded === null) { siteLoaded = v; return; } if (v === siteLoaded || $("#siteupdate")) return;
  const bar = document.createElement("div"); bar.id = "siteupdate"; bar.setAttribute("role", "status"); bar.innerHTML = `The portal was updated. <button type="button" class="small primary">Reload</button>`; $("button", bar).onclick = () => location.reload(); document.body.prepend(bar); };
const siteRecheck = () => { if (document.visibilityState === "visible") api("me").then(siteCheck).catch(() => {}); };
setInterval(siteRecheck, 5 * 60 * 1000);
document.addEventListener("visibilitychange", siteRecheck);
export async function whoAmI() {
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
export function onForm(el, action) {
  el.onsubmit = async e => { e.preventDefault(); const b = $("button", el); b.disabled = true; const p = $(".problem", el); p.textContent = ""; p.classList.remove("ok"); try { await action(Object.fromEntries(new FormData(el)), e.submitter); } catch (err) { p.classList.remove("ok"); p.textContent = err.message; } finally { b.disabled = false; } };
}
export function signIn() {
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
export const myPermissions = u => { const have = permsOf(u); if (have.includes("admin")) return `<p>You are an <b>admin</b>: you may do everything on the portal, including managing accounts.</p>`;
  return `${have.length ? `<ul class="myperms">${have.map(k => `<li><b>${esc(PERMISSION_NAMES[k] || k)}</b>${PERMISSION_HELP[k] && PERMISSION_HELP[k] !== PERMISSION_NAMES[k] ? `<span class="mute">: ${esc(PERMISSION_HELP[k])}</span>` : ""}</li>`).join("")}</ul>` : `<p>None yet.</p>`}${state.asking ? `<p class="small"><a href="#/ask">Request permissions</a></p>` : ""}`; };
export const kindOf = u => !u ? "" : u.role === "admin" ? "admin" : "user";
/* an account's permissions (Administration,Accounts): ticking changes nothing until Save; admin ticked greys the others (it
   gives everything); a warning for making an admin and for starting processing */
export const wirePermEdit = (tr, u, save) => { const box = $(".permedit", tr); if (!box) return; const sv = $("[data-permsave]", box), un = $("[data-permundo]", box), note = $("[data-permnote]", box); if (!sv) return;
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
export const permBoxes = (keys, on = [], name = "perm", attrs = "", presets = false) => { const set = new Set(keys), seen = new Set(PERM_GROUPS.flatMap(([, ks]) => ks));
  const groups = PERM_GROUPS.map(([g, ks]) => [g, ks.filter(k => set.has(k))]).concat([["Other", keys.filter(k => k !== "admin" && !seen.has(k))]]).filter(([, ks]) => ks.length);
  return `<div class="permpick">${presets ? presetRow(keys, on) : ""}${set.has("admin") ?`<div class="pgroup padmin">${permChip("admin", on.includes("admin"), name, attrs)}<span class="mute small">everything, the management of accounts too</span></div>` : ""}${groups.map(([g, ks]) => `<div class="pgroup"><span class="pgname">${g}</span><span class="pgchips">${ks.map(k => permChip(k, on.includes(k), name, attrs)).join("")}</span></div>`).join("")}</div>`; };
export const ticked = (el, name = "perm") => [...el.querySelectorAll(`[name=${name}]:checked`)].map(x => x.value);
export function askPage() {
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
export function forgotPage() {
  page.innerHTML = `<div class="home account"><h1>Forgot your password?</h1><p class="mute">A link to choose a new one goes to the e-mail address confirmed in your account. Without one, please ask an admin (<a href="#/contact">Contact</a>).</p><form><label for="who">Your name or e-mail address</label><input id="who" name="who" autocomplete="username" required maxlength="254"><p class="problem" role="alert"></p><button class="primary">Send the link</button></form></div>`;
  onForm($("form"), async f => { await api("forgot", f); $("form").outerHTML = "<p><b>If an account with a confirmed address matches, the link is on its way.</b> It works for two hours.</p>"; });
}
export function resetPage(token) {
  page.innerHTML = formBox("A new password", [["password", "New password (10 characters or more)", "password", "new-password"], ["again", "Once more", "password", "new-password"]], "Set password and sign in", "<p class='mute'>Your other sessions are signed out.</p>");
  onForm($("form"), async f => { if (f.password !== f.again) throw Error("the two differ"); await api("reset", { token, password: f.password }); history.replaceState(null, "", "#/account"); if (state.required) return location.reload(); await whoAmI(); route(); });
}
export async function linkPage(kind, token) {
  page.innerHTML = `<div class="home account"><h1>${kind === "verify" ? "Confirming your address" : "Signing in"}</h1><p class="mute">One moment.</p></div>`;
  try {
    if (kind === "verify") { const r = await api("verify", { token }); page.innerHTML = `<div class="home account"><h1>Address confirmed</h1><p>${esc(r.address)} is confirmed. ${state.user ? '<a href="#/account/settings">Settings</a>' : '<a href="#/account">Sign in</a>'}</p></div>`; return; }
    await api("signin", { token }); history.replaceState(null, "", "#/"); if (state.required) return location.reload(); await whoAmI(); route();
  } catch (err) { page.innerHTML = `<div class="home account"><h1>That link did not work</h1><p>${esc(err.message)}</p><p><a href="#/account">${kind === "verify" ? "Account" : "Ask for a new link"}</a></p></div>`; }
}
export function join(token) {
  page.innerHTML = formBox("Welcome", [["password", "Choose a password (10 characters or more)", "password", "new-password"], ["again", "Once more", "password", "new-password"]], "Set password and sign in", "<p class='mute'>What is kept about you: <a href='#/privacy'>Privacy</a>.</p>");
  onForm($("form"), async f => { if (f.password !== f.again) throw Error("the two differ"); await api("join", { token, password: f.password }); history.replaceState(null, "", "#/account"); if (state.required) return location.reload(); await whoAmI(); route(); });
}
