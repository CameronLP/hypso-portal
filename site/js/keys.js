// HYPSO Data Portal, keys.js: Administration, API keys (TODO 173; docs/API_KEYS.md). Keys are given here (to an account,
// or to a new account that has keys only), rotated and revoked; the same as python -m portal.accounts key|key-account|keys|
// rotate-key|revoke-key on the server. A key is shown once, when it is made: only its hash is kept.
import { $, api, esc } from "./core.js";
import { PERMISSION_HELP, adminPage, requestTable } from "./requests.js";
import { onForm, ticked } from "./session.js";
import { permPanel, wirePerms } from "./people.js";

const keyDay = t => t ? new Date(t * 1000).toISOString().slice(0, 10) : "";

/* the e-mail to the key's holder, for the admin to copy into their own mail program: the key, how to sign in and use it */
function mailText(r, perms) {
  const site = location.href.split("#")[0], ends = r.info.expires ? `until ${keyDay(r.info.expires)}` : "without an end date";
  return `Hello,

Here is your access to the HYPSO Data Portal (${site}).

Account: ${r.info.user}
API key: ${r.key}
Valid ${ends}.${perms.length ? `
What you may do: ${perms.map(k => PERMISSION_HELP[k] || k).join("; ")}.` : ""}

Sign in on the website: open ${site}#/account, choose "Sign in with an API key" and paste the key.

Use it in scripts: send it in a header with every request (never in the address):
  curl -H "Authorization: Bearer ${r.key}" "${site}api/v1/captures?target=venice&level=L2A"
The API is described at ${site}api/v1/openapi.json. Downloads count towards your account's quota.

Keep the key to yourself, like a password: do not share it, put it in code you publish, or send it on. If it may have leaked, tell us and we will replace it.

Best regards,
`;
}

/* the key just made, once: to copy now, never shown again; with the text of a mail to its holder */
function shown(box, r, perms = []) {
  box.innerHTML = `<div class="vgroup keyonce" role="status"><p><b>The API key of ${esc(r.info.user)}</b>, valid ${r.info.expires ? `until ${keyDay(r.info.expires)}` : "without end"}. It is shown only now: copy it and give it to its holder over a safe channel (not in a public chat or a ticket).</p>
    <div class="row"><input readonly value="${esc(r.key)}" aria-label="The new API key" class="keytext"><button type="button" data-copy="key">Copy</button></div>
    <label class="vrow">E-mail to the key's holder<textarea readonly rows="16" class="keymail" aria-label="E-mail to the key's holder">${esc(mailText(r, perms))}</textarea></label>
    <div class="row"><button type="button" data-copy="mail">Copy the e-mail</button></div></div>`;
  const input = $(".keytext", box); input.focus(); input.select();
  box.querySelectorAll("[data-copy]").forEach(b => b.onclick = async () => {
    const el = $(b.dataset.copy === "key" ? ".keytext" : ".keymail", box);
    try { await navigator.clipboard.writeText(el.value); } catch { el.select(); document.execCommand("copy"); }
    b.textContent = "Copied"; });
  box.scrollIntoView({ block: "nearest" });
}

export function keysTab(el, d, { act }) {
  const opt = d.options || {}, keys = d.api_keys || [], users = (d.users || []).filter(u => u.enabled), perms = Object.keys(d.permissions || {}).filter(k => k !== "admin");
  el.innerHTML = `<p class="mute">An API key stands for one account: scripts send it (<code>Authorization: Bearer hyp_...</code>) to search and download with that account's permissions and quotas, and its holder can sign in on the website with it. An account made here for keys has no password and no e-mail address; both can be added later (docs/API_KEYS.md). The same on the server: <code>python -m portal.accounts keys|key|key-account|rotate-key|revoke-key</code>.</p>
    <div id="keyonce"></div>
    <details class="fold" open><summary><h2>Give a key</h2></summary>
      <form class="stackform" id="keynew">
        <label class="vrow">For<select name="for"><option value="account">An existing account</option><option value="new">A new account with API keys only</option></select></label>
        <label class="vrow" data-for="account">Account<select name="name">${users.map(u => `<option>${esc(u.name)}</option>`).join("")}</select></label>
        <label class="vrow" data-for="new" hidden>Name of the new account<input name="newname" placeholder="A-Z a-z 0-9 . _ -" maxlength="32"></label>
        <label class="vrow">What the key is for<input name="label" maxlength="100" placeholder="A script, a person, a machine"></label>
        <label class="vrow" title="0: the key never ends">Valid for (days)<input name="days" type="number" min="0" max="3650" value="${opt.api_key_days ?? 365}"></label>
        <div data-for="new" hidden><h3 class="aphead">Permissions of the new account</h3>${permPanel(perms, ["view", "download"], { name: "kperm" })}</div>
        <p class="problem" role="alert"></p><div class="row startrow"><button class="primary">Make the key</button></div>
      </form>
      <p class="mute small">At most 20 valid keys per account. An admin account cannot be made here (it needs a password): invite it, then give it a key.</p>
    </details>
    <details class="fold" open><summary><h2>Settings</h2></summary>
      <label class="check" title="Off: every key is refused until switched on again; none is deleted">API keys work<input type="checkbox" data-kopt="api_keys" ${opt.api_keys ?? 1 ? "checked" : ""}></label>
      <label class="vrow" title="The default of Give a key; 0: new keys never end">New keys valid for (days)<input type="number" data-kopt="api_key_days" min="0" max="3650" value="${opt.api_key_days ?? 365}"></label>
    </details>
    <div id="keylist"></div>`;
  const f = $("#keynew", el), mode = () => f.for.value;
  f.for.onchange = () => { el.querySelectorAll("[data-for]").forEach(x => { x.hidden = x.dataset.for !== mode(); }); f.newname.required = mode() === "new"; };
  wirePerms(f);
  onForm(f, async x => {
    const days = x.days === "" ? null : Math.round(+x.days), body = mode() === "new" ? { name: x.newname, permissions: ticked(f, "kperm"), label: x.label, days } : { name: x.name, label: x.label, days };
    const r = await api(mode() === "new" ? "admin/key_account" : "admin/key_add", body);
    const given = mode() === "new" ? body.permissions : (users.find(u => u.name === x.name)?.permissions || []);
    await adminPage("keys"); shown($("#keyonce"), r, given);
  });
  el.querySelectorAll("[data-kopt]").forEach(i => i.onchange = () => {
    const k = i.dataset.kopt, v = i.type === "checkbox" ? (i.checked ? 1 : 0) : Math.round(+i.value);
    if (k === "api_keys" && !v && !confirm("Switch API keys off? Every script and every key sign-in stops until they are switched on again.")) { i.checked = true; return; }
    act("options", { [k]: v }, () => { opt[k] = v; });
  });
  const rows = keys.map((k, i) => ({ ...k, id: i + 1, key: k.id, status: k.state, data: {} }));
  requestTable($("#keylist"), rows, { title: "Keys", key: "admin-keys", kinds: false, sort: "made", down: true, csv: "hypso_api_keys", find: "Find a key or account",
    badges: { valid: "st-done", expired: "st-failed", revoked: "st-rejected" },
    head: `<p class="mute">Every key ever made (never the key itself). Open a row to rotate or revoke it. Rotate makes a new key for the same account and use; the old one keeps working 7 more days, so its scripts can be changed.</p>`,
    filters: [["account", "Account", r => r.user]],
    columns: [["key", "Key", r => `hyp_${r.key}_...`], ["user", "Account", r => r.user + (r.api_only ? " (keys only)" : "")], ["label", "For", r => r.label], ["status", "State", r => r.status],
      ["made", "Made", r => keyDay(r.created)], ["by", "Made by", r => r.by], ["ends", "Valid until", r => r.expires ? keyDay(r.expires) : "Never ends"], ["used", "Last used", r => keyDay(r.last_used)],
      ["from", "Last from", r => r.last_address], ["revoked", "Revoked", r => r.revoked ? `${keyDay(r.revoked)}${r.revoked_by ? ` by ${r.revoked_by}` : ""}` : ""]],
    detail: r => `<p><b>hyp_${esc(r.key)}_...</b> of <b>${esc(r.user)}</b>${r.label ? `, for ${esc(r.label)}` : ""}.</p>`,
    actions: r => r.status === "valid" ? `<div class="row nowrap" style="justify-content:start"><button type="button" data-rotate="${esc(r.key)}">Rotate</button><button type="button" class="danger" data-revoke="${esc(r.key)}">Revoke now</button></div>` : "",
    wire: t => {
      const rot = $("[data-rotate]", t), rev = $("[data-revoke]", t);
      if (rot) rot.onclick = () => { if (confirm(`Make a new key for this one's account and use? The old key works 7 more days.`)) act("key_rotate", { id: rot.dataset.rotate }, async r => { const given = (users.find(u => u.name === r.info.user) || {}).permissions || []; await adminPage("keys"); shown($("#keyonce"), r, given); }); };
      if (rev) rev.onclick = () => { if (confirm(`Revoke the key hyp_${rev.dataset.revoke}_... now? Scripts using it stop at once, and website sessions opened with it end.`)) act("key_revoke", { id: rev.dataset.revoke }, () => adminPage("keys")); };
    } });
}
