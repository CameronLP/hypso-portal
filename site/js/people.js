// HYPSO Data Portal, people.js: Administration, Accounts (TODO 132). The people in a sheet (or all their permissions at once
// in a grid), the chosen person, an account request or an invitation on the right, with one permissions panel for all three.
import { $, api, esc, read, state } from "./core.js";
import { ASK_COLUMNS, PERMISSION_HELP, PERMISSION_NAMES, adminPage, permsOf, requestTable, userInfoForm, wireUserInfo } from "./requests.js";
import { PERM_GROUPS, onForm, presetMark, presetRow, ticked, whoAmI } from "./session.js";
import { foldBox, wireFolds } from "./capture.js";
import { inform, okText } from "../app.js";

/* what each group is for, and what a permission needs to be of use (any one of them) */
const GROUP_ABOUT = { Data: "seeing captures and getting their files", Processing: "having captures processed", Approving: "deciding on other people's requests",
  "Datasets and front page": "collections of captures, and what the front page shows", "Running the portal": "the processing queue and setups", Other: "" };
const NEEDS = { download: ["view"], order: ["download"], servers: ["view"], process_now: ["process"], start_processing: ["approve_processing"], publish: ["datasets"],
  choose_setup: ["request", "process"], reprocess: ["request", "process"], ac_polymer: ["request", "process"], ac_acolite: ["request", "process"], ac_toybox: ["request", "process"], experimental: ["request", "process"], feature: ["view"], insitu: ["view"] };
const SHORT = { view: "View", download: "Download", order: "Order", servers: "Server links", request: "Request", process: "Queue", process_now: "At once", choose_setup: "Setup",
  reprocess: "Reprocess", experimental: "Exp. slots", approve_processing: "Processing", approve_target: "Targets", start_processing: "Start", datasets: "Make",
  publish: "Publish", feature: "Feature", queue: "Queue", setups: "Setups", admin: "Admin", ac_polymer: "POLYMER", ac_acolite: "ACOLITE", ac_toybox: "Toybox", insitu: "In-situ" };
const pname = k => PERMISSION_NAMES[k] || k;
const needText = k => NEEDS[k] ? `needs ${NEEDS[k].map(pname).join(" or ")}` : "";
const permGroupsOf = keys => { const set = new Set(keys), seen = new Set(PERM_GROUPS.flatMap(([, ks]) => ks));
  return PERM_GROUPS.map(([g, ks]) => [g, ks.filter(k => set.has(k))]).concat([["Other", keys.filter(k => k !== "admin" && !seen.has(k))]]).filter(([, ks]) => ks.length); };

/* the permissions panel: presets, admin on its own, then each group with what it is for and each permission with what it
   allows; marks: asked (an account request's), has (what the person may already). The same everywhere: a person, an
   invitation, an account request. */
export function permPanel(keys, on = [], { name = "perm", disabled = false, presets = true, asked = [], has = [] } = {}) {
  const row = k => `<label class="prow${asked.includes(k) ? " asked" : ""}"><input type="checkbox" name="${name}" value="${k}" ${on.includes(k) ? "checked" : ""} ${disabled ? "disabled" : ""}><span class="ptext"><b>${esc(pname(k))}</b>${asked.includes(k) ? ' <span class="tag">asked</span>' : ""}${has.includes(k) ? ' <span class="tag">has</span>' : ""}<span class="mute small phelp">${esc(PERMISSION_HELP[k] || "")}</span><span class="small pneed warn-text" data-need="${k}" hidden>${esc(needText(k))}</span></span></label>`;
  return `<div class="permpick ppanel" data-name="${name}" data-has="${esc(has.join(" "))}">${presets && !disabled ? presetRow(keys, on) : ""}${keys.includes("admin") ? `<div class="pgsec padmin">${row("admin")}</div>` : ""}${permGroupsOf(keys).map(([g, ks]) => `<section class="pgsec"><h3>${esc(g)}${GROUP_ABOUT[g] ? ` <span class="mute small">${esc(GROUP_ABOUT[g])}</span>` : ""}</h3>${ks.map(row).join("")}</section>`).join("")}</div>`;
}
/* the panel's live parts: what needs another, everything implied by admin */
export function wirePerms(box, onChange = () => {}) {
  const pick = $(".ppanel", box); if (!pick) return; const name = pick.dataset.name;
  const has = (pick.dataset.has || "").split(" ").filter(Boolean);
  const show = () => { const n = new Set([...ticked(pick, name), ...has]), admin = n.has("admin"); pick.classList.toggle("alladmin", admin);
    pick.querySelectorAll("[data-need]").forEach(s => { const k = s.dataset.need; s.hidden = admin || !n.has(k) || !NEEDS[k] || NEEDS[k].some(x => n.has(x)); });
    onChange(n); };
  pick.addEventListener("change", show); pick.addEventListener("click", e => { if (e.target.closest("[data-preset]")) setTimeout(show); }); show(); return show;
}
const confirmAdds = (who, added, n) => (!added.includes("admin") || confirm(`Make ${who} an admin?\n\nAdmins can do everything: accounts, all requests, logs, settings.`))
  && (!added.includes("start_processing") || n.has("admin") || confirm(`Let ${who} start processing?\n\nIt takes hours of the machine that others use too.`));
const summary = u => { const p = permsOf(u); if (u.role === "admin" || p.includes("admin")) return "admin (everything)"; return p.length ? `${p.length}: ${p.map(k => SHORT[k] || k).join(", ")}` : "none"; };

let chosen = null, view = null, mayFilter = "";      /* kept while the tab is drawn again after a change */
export function accountsTab(el, d, { act, showLink }) {
  view = view || read("accttab", "people");
  const me = state.user.name, date = t => t ? new Date(t * 1000).toISOString().slice(0, 16).replace("T", " ") : "", keys = Object.keys(d.permissions || PERMISSION_NAMES);
  const asks = (d.account_requests || []).map(r => ({ ...r, status: r.has ? "more permissions" : "new account", kind: "account", data: {}, note: "" }));
  const people = d.users.map((u, i) => ({ ...u, id: i + 1, status_note: u.enabled && u.expires && u.expires * 1000 <= Date.now() ? date(u.expires).slice(0, 10) : "", status: !u.enabled ? "disabled" : u.expires && u.expires * 1000 <= Date.now() ? "expired" : u.joined ? "active" : u.last_login ? "password reset" : "invited", kind: "account", data: {}, note: "", user: u.name }));
  const may = u => u.role === "admin" || permsOf(u).includes("admin") || permsOf(u).includes(mayFilter), shownPeople = () => people.filter(u => !mayFilter || may(u));
  const limit = (u, k) => u[k] ?? (u.role === "admin" ? 0 : d.limits[k]), limitOf = (u, k) => `<input type="number" min="0" data-limit="${k}" value="${u[k] ?? ""}" placeholder="${u.role === "admin" ? "none" : d.limits[k] || "none"}" aria-label="${k === "order_max" ? "Captures in one order" : "Minutes between orders"} of ${esc(u.name)}">`;
  const tabs = [["people", `People <span class="mute">${people.length}</span>`], ["grid", "Permissions"], ["asks", `Requests${asks.length ? ` <span class="badge bell">${asks.length}</span>` : ""}`], ["settings", "Settings"]];
  el.innerHTML = `<div class="acctpage procpage qpage" data-view="${view}"><div class="procbar"><span class="pair acctabs" role="tablist" aria-label="What to show">${tabs.map(([k, t]) => `<button type="button" role="tab" data-atab="${k}" aria-selected="${k === view}" class="${k === view ? "on" : ""}">${t}</button>`).join("")}</span><span class="grow"></span></div><div class="procgrid"><aside class="procfilters bside"><h2 class="procfh">Find</h2><div class="afind"></div>
      <label class="amay">Who may<select id="maysel"><option value="">Anything (everyone)</option>${permGroupsOf(keys).map(([g, ks]) => `<optgroup label="${esc(g)}">${ks.map(k => `<option value="${k}" ${k === mayFilter ? "selected" : ""}>${esc(pname(k))}</option>`).join("")}</optgroup>`).join("")}</select></label>
      <h2 class="procfh">New</h2><button type="button" id="invbtn" class="primary">Invite a person</button><div id="link" class="card" hidden></div>
      <label class="check small"><input type="checkbox" id="asking" ${d.asking ? "checked" : ""}> People may ask for an account or more permissions in the portal</label><p class="problem" role="alert"></p></aside>
    <section class="proccenter"><div id="acenter"></div></section>
    <aside class="procside"><section class="card qpanel" id="apanel" aria-live="polite"></section></aside></div></div>`;
  const panel = $("#apanel", el), center = $("#acenter", el), find = $(".afind", el), bad = $(".problem", el);
  const unpick = () => el.querySelectorAll("tr.reqrow.picked").forEach(t => { t.classList.remove("picked"); t.setAttribute("aria-selected", "false"); });
  const head = (title, sub = "") => `<div class="qphead"><h2>${title}</h2><span class="grow"></span><button type="button" class="small" data-qclose aria-label="Close">×</button></div>${sub}`;
  const toPanel = () => { const g = $(".procgrid", el); if (window.innerWidth < 900 && g) { g.classList.remove("open-left"); g.classList.add("open-right"); } };     /* on a phone: the details as the right drawer (as a row's click opens it) */
  const closeable = () => { panel.scrollTop = 0; const x = $("[data-qclose]", panel); if (x) x.onclick = () => { chosen = null; unpick(); empty(); }; };
  const empty = () => { panel.innerHTML = `<p class="mute">${view === "asks" ? (asks.length ? "Click a request to answer it here." : "No account requests.") : "Click a person to see and change their details and permissions here. Invite a person: the button on the left."}</p>`; };

  /* one person: details, permissions (Save, Undo), orders, expiry, the account's buttons */
  function showPerson(u) {
    chosen = { kind: "person", name: u.name }; const own = u.name === me, before = new Set(permsOf(u));
    panel.innerHTML = `${head(esc(u.name) + (own ? ' <span class="mute small">(you)</span>' : ""), `<p class="small"><span class="badge st-${esc(u.status)}">${esc(u.status)}</span>${u.status_note ? ` <span class="mute">${esc(u.status_note)}</span>` : ""} ${esc(u.full_name || "")}${u.affiliation ? ", " + esc(u.affiliation) : ""}<br><span class="mute">${u.email ? esc(u.email) + (u.email_verified ? "" : " (not confirmed)") : u.role === "admin" ? "no e-mail (recommended)" : "no e-mail (needed)"}; last activity ${esc(date(u.last_seen || u.last_login) || "never")}</span></p>`)}
      ${userInfoForm(u)}
      <h3 class="aphead">Permissions${own ? ' <span class="mute small">yours: another admin changes them</span>' : ""}</h3>${permPanel(keys, permsOf(u), { name: "uperm", disabled: own })}
      ${own ? "" : `<div class="row formbtns apsave"><button type="button" class="primary" data-permsave disabled>Save permissions</button><button type="button" data-permundo disabled>Undo</button><span class="mute small" data-permnote></span></div>`}
      <h3 class="aphead">Orders <span class="mute small">empty: the default (${d.limits.order_max || "no limit"} captures, ${d.limits.order_wait || 0} minutes); 0: no limit</span></h3><div class="row alimits"><label>Captures in one${limitOf(u, "order_max")}</label><label>Minutes between two${limitOf(u, "order_wait")}</label></div>
      <h3 class="aphead">Expires (UTC)${u.expires && u.expires * 1000 <= Date.now() ? ` <b>expired ${date(u.expires).slice(0, 10)}</b>` : ""}</h3><div class="row alimits"><input type="date" data-expires value="${u.expires ? date(u.expires).slice(0, 10) : ""}" aria-label="Expiry date of ${esc(u.name)}"><button type="button" class="small" data-expyear title="A year from today">+1 year</button><button type="button" class="small" data-expnever>Never</button></div>
      ${own ? "" : `<div class="row startrow"><button type="button" data-reset>Reset link</button><button type="button" data-en="${u.enabled ? 0 : 1}">${u.enabled ? "Disable" : "Enable"}</button><button type="button" data-rm class="danger">Remove</button></div>`}`;
    closeable(); const q = s => $(s, panel), n = u.name, again = async () => { await whoAmI(); adminPage("users"); };
    wireUserInfo(q("form.userinfo"), n, () => adminPage("users"));
    const sv = q("[data-permsave]"), un = q("[data-permundo]"), note = q("[data-permnote]");
    wirePerms(panel, now => { if (!sv) return; const added = [...now].filter(k => !before.has(k)), gone = [...before].filter(k => !now.has(k)), changed = added.length + gone.length > 0;
      sv.disabled = un.disabled = !changed; note.textContent = changed ? [added.length ? "adds " + added.map(pname).join(", ") : "", gone.length ? "removes " + gone.map(pname).join(", ") : ""].filter(Boolean).join("; ") : ""; });
    if (sv) { sv.onclick = () => { const now = new Set(ticked(panel, "uperm")), added = [...now].filter(k => !before.has(k)); if (!confirmAdds(n, added, now)) return;
        act("permissions", { name: n, permissions: now.has("admin") ? ["admin", ...[...now].filter(k => k !== "admin" && before.has(k))] : [...now] }, again); };
      un.onclick = () => { panel.querySelectorAll("input[name=uperm]").forEach(i => { i.checked = before.has(i.value); }); presetMark($(".ppanel", panel)); $(".ppanel", panel).dispatchEvent(new Event("change")); }; }
    panel.querySelectorAll("[data-limit]").forEach(i => i.onchange = () => { const v = k => { const x = q(`[data-limit=${k}]`).value; return x === "" ? null : +x; }; act("user_limits", { name: n, order_max: v("order_max"), order_wait: v("order_wait") }, again); });
    const expire = t => act("expiry", { name: n, expires: t }, () => adminPage("users"));
    q("[data-expires]").onchange = e => { const v = e.target.value; if (!v) return expire(null); const t = Date.parse(v + "T23:59:59Z") / 1000; if (t * 1000 <= Date.now() && !confirm(`${n} cannot sign in after this day, and is signed out now. Go on?`)) return; expire(t); };
    q("[data-expyear]").onclick = () => expire(Math.round(Date.now() / 1000) + 365 * 86400); q("[data-expnever]").onclick = () => expire(null);
    if (q("[data-reset]")) q("[data-reset]").onclick = () => confirm(`Make a new link for ${n}?\n\nIt signs them out everywhere, and whoever has the link can set the password.`) && act("reset", { name: n }, r => showLink(n, r.token, r.mailed));
    if (q("[data-en]")) q("[data-en]").onclick = e => { if (+e.target.dataset.en || confirm(`Disable ${n}?\n\nThey are signed out at once and cannot sign in. Nothing is deleted.`)) act("enabled", { name: n, enabled: +e.target.dataset.en }); };
    if (q("[data-rm]")) q("[data-rm]").onclick = () => { if (prompt(`Remove ${n} for good?\n\nTheir profile, orders, requests, messages and datasets are deleted. This cannot be undone.\n\nType the name to confirm:`) === n) { chosen = null; act("remove", { name: n }); } };
    toPanel();
  }
  /* an account request: who and why, what is asked for ticked and marked, Approve or Deny */
  function showAsk(r) {
    chosen = { kind: "ask", id: r.id }; const who = r.has ? r.name : r.full_name;
    panel.innerHTML = `${head(esc(r.has ? `${r.name}: more permissions` : `New account: ${r.full_name}`), `<p class="small">${r.has ? "" : `${esc(r.affiliation || "")}${r.affiliation ? ", " : ""}<a href="mailto:${esc(r.contact_email)}">${esc(r.contact_email)}</a>, as <b>${esc(r.role)}</b><br>`}<span class="mute">${esc(date(r.created))} UTC</span></p><p class="pre">${esc(r.reason)}</p>`)}
      <form class="stackform" data-ask="${r.id}">${r.has ? "" : `<label>Name to sign in with<input name="name" value="${esc(r.name)}" maxlength="32"></label>`}<h3 class="aphead">Give <span class="mute small">what is asked for is ticked and marked; what the person has already is not listed</span></h3>
      ${permPanel(keys.filter(k => k !== "admin" && !(r.now || []).includes(k)), r.permissions, { asked: r.permissions, has: r.now || [] })}${r.has && (r.now || []).length ? `<p class="mute small">Has already: ${esc(r.now.map(pname).join(", "))}</p>` : ""}
      ${r.has ? `<label>Note to ${esc(r.name)}<textarea name="note" rows="2" maxlength="500"></textarea></label>` : ""}<div class="row startrow"><button class="primary" name="go" value="yes">Approve</button><button name="go" value="no">Deny</button></div></form>`;
    closeable(); wirePerms(panel); const f = $("form", panel);
    f.onsubmit = e => { e.preventDefault(); const yes = e.submitter?.value === "yes", v = k => f.elements[k]?.value || ""; if (!yes && !confirm(`Deny and delete the request of ${who}?`)) return; chosen = null;
      act("account_answer", { id: r.id, approve: yes, permissions: ticked(f), name: v("name"), note: v("note") }, async x => { await whoAmI(); await adminPage("users"); if (x.token) showLink(`${r.full_name} (${r.contact_email})`, x.token, x.mailed); }); };
    toPanel();
  }
  /* an invitation: name, e-mail, permissions; the link is shown on the left (and mailed) */
  function showInvite() {
    chosen = { kind: "invite" }; unpick();
    panel.innerHTML = `${head("Invite a person")}<form class="stackform" id="inv"><label>Name to sign in with<input name="name" placeholder="A-Z a-z 0-9 . _ -" required maxlength="32"></label><label>E-mail <span class="mute small" data-mailnote>the link is mailed to it</span><input name="email" type="email" maxlength="254" required></label>
      <h3 class="aphead">Permissions</h3>${permPanel(keys, ["view", "download"])}<p class="problem" role="alert"></p><div class="row startrow"><button class="primary">Invite</button></div></form><p class="mute small">A one-time link for a new account, valid 7 days.</p>`;
    closeable(); const f = $("#inv", panel);
    wirePerms(panel, now => { f.email.required = !now.has("admin"); $("[data-mailnote]", f).textContent = now.has("admin") ? "recommended for an admin too" : "the link is mailed to it"; });
    onForm(f, async x => { const permissions = ticked(f); if (permissions.includes("admin") && !confirm(`Invite ${x.name} as an admin?\n\nThe admin permission gives everything: accounts, all requests, logs, settings.`)) return; delete x.perm; const r = await api("admin/invite", { ...x, permissions }); chosen = null; await adminPage("users"); showLink(x.name, r.token, r.mailed); });
    toPanel(); f.name.focus({ preventScroll: true });
  }
  /* everybody's permissions at once: people as rows, permissions as columns by group; changes saved together */
  function grid() {
    const groups = permGroupsOf(keys), cols = [...(keys.includes("admin") ? ["admin"] : []), ...groups.flatMap(([, ks]) => ks)], list = shownPeople();
    find.innerHTML = `<div class="row reqbar"><label>Words<input type="search" id="gfind" placeholder="Find a person" aria-label="Find a person"></label></div>`;
    const changes = new Map(), wasOf = name => new Set(permsOf(people.find(x => x.name === name)));     /* changes: name: Set of permissions as ticked now */
    const paint = () => { const q = ($("#gfind", el)?.value || "").toLowerCase().split(/\s+/).filter(Boolean), rows = list.filter(u => q.every(w => `${u.name} ${u.full_name || ""} ${u.affiliation || ""}`.toLowerCase().includes(w)));
      center.innerHTML = `<div class="ptools agtools"><span class="mute small" data-gnote>${changes.size ? "" : "Tick or untick, then save the changes together."}</span><span class="grow"></span><button type="button" class="primary" data-gsave ${changes.size ? "" : "disabled"}>Save changes</button><button type="button" data-gundo ${changes.size ? "" : "disabled"}>Undo</button></div>
        <div class="sheet proctable agrid"><table><thead><tr><th rowspan="2" class="agname">Person</th>${keys.includes("admin") ? `<th rowspan="2" title="${esc(PERMISSION_HELP.admin)}">Admin</th>` : ""}${groups.map(([g, ks]) => `<th colspan="${ks.length}" class="aggroup" title="${esc(GROUP_ABOUT[g] || "")}">${esc(g)}</th>`).join("")}</tr><tr>${groups.flatMap(([, ks]) => ks).map(k => `<th class="agperm" title="${esc(pname(k) + ": " + (PERMISSION_HELP[k] || ""))}">${esc(SHORT[k] || k)}</th>`).join("")}</tr></thead>
        <tbody>${rows.map(u => { const own = u.name === me, now = changes.get(u.name) || new Set(permsOf(u)), admin = now.has("admin"), was = new Set(permsOf(u));
          return `<tr data-gu="${esc(u.name)}" class="${changes.has(u.name) ? "chg" : ""}"><th class="agname" title="${esc([u.full_name, u.affiliation].filter(Boolean).join(", "))}"><button type="button" class="linkbtn" data-gperson="${esc(u.name)}">${esc(u.name)}</button>${own ? ' <span class="mute small">you</span>' : ""}${u.enabled ? "" : ' <span class="mute small">disabled</span>'}</th>${cols.map(k => { const on = now.has(k) || (admin && k !== "admin"), diff = now.has(k) !== was.has(k);
            return `<td class="${diff ? "diff" : ""}${admin && k !== "admin" ? " implied" : ""}"><input type="checkbox" data-gk="${k}" ${on ? "checked" : ""} ${own || (admin && k !== "admin") ? "disabled" : ""} aria-label="${esc(u.name)}: ${esc(pname(k))}"></td>`; }).join("")}</tr>`; }).join("")}</tbody></table></div>
        <p class="mute small">Admin gives everything (the other ticks are then implied). Point at a head for what it allows; a name opens the person. ${mayFilter ? `Only people who may ${esc(pname(mayFilter))} (Who may, on the left).` : ""}</p>`;
      const n = changes.size, note = $("[data-gnote]", center); if (n) note.textContent = `${n} ${n === 1 ? "person" : "people"} changed`;
      center.querySelectorAll("[data-gperson]").forEach(b => b.onclick = () => { if (changes.size && !confirm("Leave the grid? The changes not saved are lost.")) return; chosen = { kind: "person", name: b.dataset.gperson }; view = "people"; draw(); });
      center.querySelector("tbody").onchange = e => { const i = e.target.closest("[data-gk]"); if (!i) return; const name = i.closest("tr").dataset.gu, u = people.find(x => x.name === name), now = new Set(changes.get(name) || permsOf(u));
        i.checked ? now.add(i.dataset.gk) : now.delete(i.dataset.gk); const was = new Set(permsOf(u)); if (now.size === was.size && [...now].every(k => was.has(k))) changes.delete(name); else changes.set(name, now); paint(); };
      $("[data-gundo]", center).onclick = () => { changes.clear(); paint(); };
      $("[data-gsave]", center).onclick = async () => { for (const [name, now] of changes) if (!confirmAdds(name, [...now].filter(k => !wasOf(name).has(k)), now)) return;
        bad.textContent = ""; try { for (const [name, now] of changes) { await api("admin/permissions", { name, permissions: now.has("admin") ? ["admin", ...[...now].filter(k => k !== "admin" && wasOf(name).has(k))] : [...now] }); changes.delete(name); } } catch (e) { bad.textContent = e.message; paint(); return; } await whoAmI(); adminPage("users"); }; };
    paint(); $("#gfind", el).oninput = paint;
  }
  function settings() {
    find.innerHTML = "";
    center.innerHTML = `${foldBox("acct-expiry", "Expiry and passwords", `<form class="row save" id="lifetime"><b>New accounts expire after</b><label class="check"><input type="number" name="account_days" min="0" max="3650" value="${d.options.account_days}" required> days</label><button class="primary">Save</button><span class="mute small">0: never. Admins' accounts do not expire unless set for them. Each account's date: in its panel.</span><span class="problem" role="alert"></span></form>
        <form class="row save" id="forcereset"><b>Force a password reset:</b><select name="scope" aria-label="Whose passwords"><option value="account">One account</option><option value="role">Everyone who is</option><option value="all">All accounts</option></select><select name="name" aria-label="Account">${d.users.filter(u => u.name !== me).map(u => `<option>${esc(u.name)}</option>`).join("")}</select><select name="role" aria-label="Which accounts" hidden>${[["user", "a user (not an admin)"], ["admin", "an admin"]].map(([v, t]) => `<option value="${v}">${t}</option>`).join("")}</select><label class="check" style="white-space:nowrap"><input type="checkbox" name="mail" value="1" checked> Mail each a link to choose a new one</label><button class="danger">Reset passwords</button><span class="problem" role="alert"></span></form><p class="mute small">Clears the passwords (they no longer work), signs the people out everywhere and ends their links. Not your own account; accounts that sign in with a mailed link have no password. Without a mailed link, people use "Forgot your password?", or you send them a Reset link.</p>`, `new accounts: ${d.options.account_days ? `${d.options.account_days} days` : "never expire"}`)}
      ${foldBox("acct-orders", "Orders and scripts", `<form class="row save" id="limits"><b>Orders, unless set for a person:</b><label class="check">at most <input type="number" name="order_max" min="0" max="5000" value="${d.limits.order_max}" required> captures in one,</label><label class="check"><input type="number" name="order_wait" min="0" max="10080" value="${d.limits.order_wait}" required> minutes between two</label><button class="primary">Save</button><span class="mute small">0: no limit</span><span class="problem" role="alert"></span></form><label class="check"><input type="checkbox" id="scripts" ${d.options.scripts ? "checked" : ""}> Downloads by script (curl) and file lists; off: files are downloaded one by one on the captures' pages</label>`, `at most ${d.limits.order_max || "any number of"} captures an order; scripts ${d.options.scripts ? "on" : "off"}`)}
      ${foldBox("acct-about", "About accounts and permissions", `<p class="mute small">What an account may do is only its permissions, ticked in its panel (People) or in the grid (Permissions). The permission admin gives everything, this page too; an account with it is an admin, any other a user. Presets tick a usual set of the data, processing, approving and running groups at once; datasets and server links stay. A permission that needs another to be of use says so when it is ticked alone. Approving: whoever may is told of new requests of that kind and approves or denies them; not their own. Orders: how many captures one order may have and how many minutes are between two; empty is the default (admins: no limit), 0 is no limit. Disabling ends the account's sessions. Removing deletes its orders and requests.</p>`)}`;
    wireFolds(center);
    $("#scripts", center).onchange = e => { if (!e.target.checked && !confirm("Switch off downloads by script?\n\nScripts that people have already stop working at once.")) { e.target.checked = true; return; } act("options", { scripts: e.target.checked ? 1 : 0 }, async () => { await whoAmI(); adminPage("users"); }); };
    onForm($("#lifetime", center), async f => { await api("admin/options", { account_days: +f.account_days }); await adminPage("users"); okText($("#lifetime .problem"), "Saved."); });
    { const fr = $("#forcereset", center), show = () => { const v = fr.scope.value; fr.name.hidden = v !== "account"; fr.role.hidden = v !== "role"; }; fr.scope.onchange = show; show();
      onForm(fr, async f => { const who = f.scope === "account" ? `the account ${f.name}` : f.scope === "role" ? `every ${f.role} (except you)` : "ALL accounts (except yours)";
        if (!confirm(`Reset the passwords of ${who}?\n\nTheir passwords stop working at once and they are signed out everywhere.${f.mail ? " Each with a confirmed address gets a link to choose a new one." : ""}`)) return;
        const r = await api("admin/force_reset", { scope: f.scope, name: f.name, role: f.role, mail: !!f.mail }); await adminPage("users");
        inform(`${r.reset.length} password${r.reset.length === 1 ? "" : "s"} reset${r.reset.length ? `: ${r.reset.join(", ")}` : ""}.${f.mail ? ` Mailed a link: ${r.mailed.join(", ") || "none"}.${r.unmailed.length ? ` No confirmed address (send them a Reset link): ${r.unmailed.join(", ")}.` : ""}` : ""}`); }); }
    onForm($("#limits", center), async f => { await api("admin/limits", { order_max: +f.order_max, order_wait: +f.order_wait }); await whoAmI(); await adminPage("users"); okText($("#limits .problem"), "Saved."); });
  }
  function draw() { el.querySelector(".acctpage").dataset.view = view; el.querySelectorAll("[data-atab]").forEach(b => { const on = b.dataset.atab === view; b.classList.toggle("on", on); b.setAttribute("aria-selected", String(on)); });
    if (view === "people") requestTable(center, shownPeople(), { title: "Accounts", key: "people", kinds: false, sort: "who", csv: "hypso_accounts", find: "Find a person", side: find, status: true,
      pick: showPerson, picked: chosen?.kind === "person" ? people.find(u => u.name === chosen.name)?.id : null, hide: ["login", "made", "orders", "aff", "email", "expires"], filters: [["role", "Kind", r => r.role]],
      columns: [["who", "Name", r => r.name + (r.name === me ? " (you)" : "")], ["full", "Full name", r => r.full_name], ["aff", "Affiliation", r => r.affiliation], ["email", "E-mail", r => r.email ? r.email + (r.email_verified ? "" : " (not confirmed)") : r.role === "admin" ? "none (recommended)" : "none (needed)"], ["role", "Kind", r => r.role], ["status", "State", r => r.status], ["rights", "Permissions", summary], ["limit", "Captures per order", r => limit(r, "order_max") || "no limit"], ["seen", "Last activity (UTC)", r => date(r.last_seen || r.last_login)], ["expires", "Expires (UTC)", r => r.expires ? date(r.expires).slice(0, 10) : "never"], ["login", "Last sign-in (UTC)", r => date(r.last_login)], ["made", "Created (UTC)", r => date(r.created)], ["orders", "Saved orders", r => r.orders || 0], ["reqs", "Requests", r => r.requests || 0], ["sets", "Datasets", r => r.sets || 0]] });
    else if (view === "asks") requestTable(center, asks, { title: "Account requests", key: "accounts", kinds: false, columns: ASK_COLUMNS, side: find, pick: showAsk, picked: chosen?.kind === "ask" ? chosen.id : null, hide: ["full", "aff", "mail", "now", "reason"] });
    else if (view === "grid") grid(); else settings();
    $("#maysel", el).closest("label").hidden = view === "asks" || view === "settings";
    const keepPick = chosen?.kind === "person" ? people.find(u => u.name === chosen.name) : chosen?.kind === "ask" ? asks.find(r => r.id === chosen.id) : null;
    if (chosen?.kind === "invite") showInvite(); else if (keepPick) (chosen.kind === "ask" ? showAsk : showPerson)(keepPick); else { chosen = null; empty(); } }
  el.querySelectorAll("[data-atab]").forEach(b => b.onclick = () => { view = b.dataset.atab; try { localStorage.setItem("hypso.accttab", JSON.stringify(view)); } catch { /* */ } if (chosen?.kind === "ask" && view !== "asks") chosen = null; draw(); });
  $("#maysel", el).onchange = e => { mayFilter = e.target.value; draw(); };
  $("#invbtn", el).onclick = () => { if (view === "grid" || view === "asks") { view = "people"; chosen = { kind: "invite" }; draw(); } else showInvite(); };
  $("#asking", el).onchange = e => act("options", { account_requests: e.target.checked }, async () => { await whoAmI(); adminPage("users"); });
  if (asks.length && !chosen && view === "people" && !read("accttab", "")) view = "asks";
  draw();
}
