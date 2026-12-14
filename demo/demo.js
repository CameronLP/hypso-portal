// Only in the demo (python -m portal.demo): simulated accounts. It answers the calls that the portal's server would answer, from made-up
// people, requests and messages kept in this browser. No passwords, nothing is sent anywhere, and nothing here is a check of rights.
(() => {
  const KEY = "hypso-demo.db", WHO = "hypso-demo.who", HOUR = 3600, now = () => Date.now() / 1000;
  const PEOPLE = [["visitor", "Visitor", "without an account: looks and downloads"], ["demo-look", "Looks", "may only look"], ["demo-download", "Downloads", "may look and download"], ["demo-order", "Orders", "may also order, request and make datasets"], ["demo-approver", "Approver", "may also decide on requests and start processing"], ["demo-admin", "Admin", "has the admin permission: manages the portal"]];
  const JOBS = { all: "Rescan everything (all below except pages and rebuild)", index: "Rescan the library (new and changed captures)", reindex: "Rebuild the whole catalog", servers: "List the captures on the HYPSO servers", sites: "Matchup sites and tags", places: "Place names (new places only)", facts: "Quick facts", swaths: "RGBs as recorded", pages: "Make analysis pages (at most 10)" };
  const perms = u => !u ? [] : (u.permissions || []).includes("admin") ? ["view", "download", "order", "request", "datasets", "feature", "publish", "approve_processing", "approve_target", "start_processing", "process", "reprocess", "experimental", "urgent", "queue", "admin"] : u.permissions || [];   // as accounts.effective
  const may = u => { const p = perms(u); return p.includes("order") ? "order" : p.includes("download") ? "download" : "view"; }, clone = x => JSON.parse(JSON.stringify(x));
  let db = null, jobs = {};
  class Refused extends Error {}
  const need = (ok, text) => { if (!ok) throw new Refused(text); };
  const store = () => { try { localStorage.setItem(KEY, JSON.stringify(db)); } catch { /* private window: until the page is closed */ } };

  async function open() {
    if (db) return; try { db = JSON.parse(localStorage.getItem(KEY)); } catch { /* */ }
    if (db?.version === 6) return;
    const all = (await fetch("catalog/captures.json").then(r => r.json())).captures, pick = (from, n) => all.slice(from, from + n), id = c => `${c.name} ${c.satellite}`, t = now();
    const user = (name, permissions, more = {}) => ({ name, permissions, role: permissions.includes("admin") ? "admin" : "user", approves: [], publishes: false, starts: false, enabled: 1, joined: 1, order_max: null, order_wait: null, last_order: 0, last_key: "", created: t - 4000 * HOUR, last_login: t - 30 * HOUR, profile: {}, settings: {}, ...more });
    const ask = (n, u, kind, data, hours, more = {}) => ({ id: n, user: u, kind, data, created: t - hours * HOUR, status: "new", note: "", decided_by: "", unseen: 0, edited_by: "", edited: null, started: 0, ...more });
    const work = (from, n, reason) => ({ captures: pick(from, n).map(id).sort(), methods: ["dps", "machi", "ocsmart"], mask: true, reason });
    const target = (name, lat, lon, reason) => ({ name, lat, lon, from: "2027-04-01", to: "2027-05-31", satellite: "any", times: 4, cloud: 40, reason });
    db = { version: 6, next: 100, limits: { order_max: 20, order_wait: 30 }, users: [
      user("demo-admin", ["admin"]), user("demo-approver", [...["view", "download", "order", "request", "datasets", "feature"], "approve_processing", "approve_target", "start_processing"], { approves: ["processing", "target"], starts: true }), user("demo-download", ["view", "download"]),
      user("demo-order", ["view", "download", "order", "request", "datasets", "feature"], { profile: { full_name: "Example Person", affiliation: "Example University", position: "PhD candidate", about: "A made-up person of this demo." } }), user("demo-look", ["view"]),
      user("example-a", ["view", "download", "order", "request", "datasets", "feature"], { profile: { full_name: "Example Person A", affiliation: "Example Institute" } }), user("example-b", ["view", "download", "order", "request", "datasets", "feature"], { order_max: 5, order_wait: 120 }), user("example-c", ["view"], { joined: 0, last_login: null })],
    requests: [ask(7, "example-a", "processing", work(3, 3, "Spring bloom, comparison with ship data (example)."), 5), ask(6, "example-b", "target", target("Example Fjord", 63.45, 10.4, "Turbidity after snow melt (example)."), 20),
      ask(5, "demo-order", "processing", work(8, 2, "Test of the atmospheric correction methods (example)."), 30), ask(4, "demo-order", "target", target("Example Bay", 44.4, 12.6, "Coastal validation site (example)."), 60, { status: "accepted", decided_by: "demo-approver", note: "Planned for April.", unseen: 1 }),
      ask(3, "demo-order", "processing", work(12, 4, "Time series (example)."), 200, { status: "done", decided_by: "demo-approver", note: "4 of 4 captures done" }), ask(2, "example-a", "target", target("Example Lake", 60.9, 10.7, "Too small for the instrument? (example)"), 300, { status: "rejected", decided_by: "demo-approver", note: "The lake is narrower than two pixels." })],
    ratings: all.filter(c => c.processed).slice(0, 40).filter((c, i) => i % 3 === 0).flatMap((c, i) => ["example-a", "example-b", "example-c"].slice(0, 1 + i % 3).map((who, k) => ({ user: who, capture: c.name, stars: [5, 4, 3, 4, 5, 2][(i + k) % 6], note: k === 0 && i % 2 === 0 ? ["Clear water, a useful scene (example).", "Some glint in the east (example).", "Clouds over half of it (example)."][i % 3] : "", time: t - (i + k) * 10 * HOUR }))),
    messages: [], orders: [{ id: 1, user: "demo-order", name: "Example order", created: t - 100 * HOUR, items: pick(0, 4).map(c => c.name), kinds: ["L1C", "L2A RRS ocsmart"] }],
    sets: [{ id: 1, owner: "demo-order", name: "My example dataset", description: "Made up for the demo.", everyone: 0, created: t - 400 * HOUR, changed: t - 50 * HOUR, captures: pick(0, 6).map(c => c.name).sort(), people: [{ name: "demo-approver", edit: 1 }] },
      { id: 2, owner: "demo-admin", name: "Example for everyone", description: "A published example dataset.", everyone: 1, created: t - 900 * HOUR, changed: t - 300 * HOUR, captures: pick(10, 9).map(c => c.name).sort(), people: [] }],
    asking: 1, options: { scripts: 1, log_users: 1, log_user_days: 180, log_admin_days: 0, log_job_days: 0 }, asks: [{ id: 1, has: false, now: null, name: "example-d", permissions: ["view", "download"], full_name: "Example Person D", affiliation: "Example Institute", contact_email: "person@example.org", reason: "Comparison with our own measurements (example).", created: t - 8 * HOUR }, { id: 2, has: true, now: null, name: "demo-look", permissions: ["download"], reason: "I would like to use the files (example).", created: t - 3 * HOUR }],
    audit: [{ time: t - 30 * HOUR, admin: "demo-order", action: "sign in", detail: "", kind: "user" }, { time: t - 31 * HOUR, admin: "example-b", action: "failed sign-in", detail: "", kind: "user" }, { time: t - 60 * HOUR, admin: "demo-approver", action: "approve", detail: "4", kind: "admin" }, { time: t - 100 * HOUR, admin: "demo-order", action: "order taken out", detail: "4 captures", kind: "user" }, { time: t - 900 * HOUR, admin: "demo-admin", action: "publish dataset", detail: "Example for everyone", kind: "admin" }], log: pick(0, 12).map(c => [c.name, c.satellite]) };
    tell(["demo-order"], "Your request 4 (target Example Bay): approved by demo-approver. Planned for April."); tell(["demo-approver", "demo-admin"], "New request 7 from example-a: processing of 3 captures"); tell(["demo-approver", "demo-admin"], "New request 6 from example-b: target Example Fjord");
    store();
  }
  function tell(names, text, link = "#/account/requests") { for (const n of new Set(names)) db.messages.unshift({ id: ++db.next, user: n, time: now(), text, link, read: 0 }); }
  const note = (u, action, detail) => db.audit.unshift({ time: now(), admin: u.name, action, detail: String(detail), kind: "admin" });
  const act = (name, action, detail = "") => { if (db.options.log_users) db.audit.unshift({ time: now(), admin: name, action, detail: String(detail), kind: "user" }); };
  const DONE = { orders: ["order saved", d => `${d.items.length} captures`], "orders/place": ["order taken out", d => `${d.items.length} captures`], requests: ["request made", d => d.kind], "requests/withdraw": ["request withdrawn", d => d.id], "sets/add": ["dataset made", d => `${(d.captures || []).length} captures`], "sets/items": ["dataset changed", d => d.id], "sets/share": ["dataset shared", d => d.user], "sets/delete": ["dataset deleted", d => d.id], profile: ["profile changed", () => ""], settings: ["settings changed", () => ""], logout: ["sign out", () => ""] };
  const what = r => r.kind === "target" ? `target ${r.data.name}` : `processing of ${r.data.captures.length} capture${r.data.captures.length === 1 ? "" : "s"}`;
  const find = n => db.users.find(u => u.name === n), who = () => { let n = null; try { n = localStorage.getItem(WHO); } catch { /* */ } const u = find(n); return u && u.enabled && u.joined ? u : null; };
  const full = u => ({ ...u, publishes: u.publishes || u.role === "admin", starts: u.starts || u.role === "admin", process: u.role === "admin" || !!u.permissions?.includes("process") });
  const request = id => { const r = db.requests.find(x => x.id === id); need(r, "no such request"); return r; };
  const answered = (r, text, by) => { r.unseen = 1; tell([r.user], `Your request ${r.id} (${what(r)}): ${text}${by ? ` by ${by}` : ""}${r.note ? `. ${r.note}` : ""}`); };

  // pretended processing: a few seconds per capture
  const PER = 6;
  function progress(r) { if (r.kind !== "processing" || !["queued", "running", "done", "failed"].includes(r.status)) return r; const k = r.status === "done" ? 1e9 : r.status === "running" ? Math.floor((now() - r.started) / PER) : -1; return { ...r, progress: Object.fromEntries(r.data.captures.map((c, i) => [c.split(" ")[0], i < k ? "done" : i === k ? "started" : "waiting"])) }; }
  function tick() {
    let changed = false;
    for (const r of db.requests) {
      if (r.status === "queued" && now() - r.started > 10) { r.status = "running"; r.started = now(); changed = true; }
      if (r.status === "running" && now() - r.started > PER * r.data.captures.length) { r.status = "done"; r.note = `${r.data.captures.length} of ${r.data.captures.length} captures done (pretended)`; answered(r, "done", ""); changed = true; }
    }
    if (changed) store();
  }
  const limits = u => { const v = k => u && u[k] != null ? u[k] : u?.role === "admin" ? 0 : db.limits[k], until = u?.last_order ? u.last_order + 60 * v("order_wait") : 0; return { max: v("order_max"), wait: v("order_wait"), until: v("order_wait") && until > now() ? until : 0 }; };
  function check(kind, d) {
    need(d && (d.reason || "").trim(), "please say what it is for (at most 2000 characters)"); const reason = d.reason.trim().slice(0, 2000);
    if (kind === "processing") { need(d.captures?.length >= 1 && d.captures.length <= 500, "choose 1 to 500 captures"); need(d.methods?.length, "choose atmospheric correction methods: ocsmart, machi, dps"); return { captures: [...new Set(d.captures)].sort(), methods: [...d.methods].sort(), mask: d.mask !== false, reason }; }
    need((d.name || "").trim() && isFinite(d.lat) && isFinite(d.lon), "a target needs a name, a latitude and a longitude"); need(d.from && d.to && d.to >= d.from, "the dates must be from a first to a last day");
    return { name: d.name.trim().slice(0, 80), lat: +(+d.lat).toFixed(5), lon: +(+d.lon).toFixed(5), from: d.from, to: d.to, satellite: d.satellite || "any", times: +d.times, cloud: +d.cloud, reason };
  }
  const mayEdit = (u, r) => r.user === u.name && r.status === "new" ? may(u) === "order" : (u.role === "admin" || (u.approves.includes(r.kind) && r.user !== u.name)) && ["new", "accepted", "failed"].includes(r.status);
  function start(u, r, mode) { need(r.kind === "processing" && (r.direct && r.user === u.name ? full(u).process : full(u).starts && (u.role === "admin" || u.approves.includes(r.kind))), "you may not start processing"); need(["accepted", "failed"].includes(r.status), "only approved requests that are not waiting or running can be started"); r.status = mode === "now" ? "running" : "queued"; r.started = now(); r.note = ""; note(u, `start ${mode}`, r.id); }
  const sets = u => db.sets.filter(s => s.everyone || (u && (s.owner === u.name || s.people.some(p => p.name === u.name)))).map(s => { const p = u && s.people.find(x => x.name === u.name), mine = !!u && s.owner === u.name; return { id: s.id, name: s.name, description: s.description, owner: s.owner, everyone: !!s.everyone, mine, shared: !!p, edit: mine || !!p?.edit, created: s.created, changed: s.changed, captures: s.captures, people: mine ? s.people.map(x => ({ name: x.name, edit: !!x.edit })) : [] }; });
  const setOf = (u, id, owner = true) => { const s = db.sets.find(x => x.id === id); need(s && (s.owner === u.name || (!owner && s.people.some(p => p.name === u.name && p.edit))), "no such dataset of yours"); return s; };

  // usage: processing and downloads, each with its own quota; a small made-up ledger, kept in this browser like the rest
  const USAGE_KINDS = { process: "Processing", download: "Download", refund: "Given back" };
  const USAGE_LIMITS = { quota_process_units: [0, 1e7], process_period_days: [7, 366], process_cooldown_min: [0, 10080], quota_download_gb: [0, 1e7], download_period_days: [7, 366] };
  const line = (who, kind, x, hours) => ({ time: now() - hours * HOUR, who, kind, units: 0, bytes: 0, captures: 0, ref: "", detail: "", by: "", ...x });
  const ledger = () => db.ledger || (db.ledger = { settings: Object.fromEntries(Object.entries(USAGE_LIMITS).map(([k, v]) => [k, v[0]])), own: {}, lines: [
    line("demo-order", "process", { units: 6, captures: 2, ref: "request 3", by: "demo-approver" }, 100),
    line("demo-order", "download", { bytes: 812e6, captures: 1, ref: "example/example_capture/file.nc", detail: "example_capture" }, 30), line("example-a", "download", { bytes: 2.4e9, captures: 1, ref: "example/example_b/file.nc", detail: "example_b" }, 4)].map((x, i) => ({ ...x, id: i + 1 })) });
  const within = (who, since, until = 1e18) => ledger().lines.filter(x => x.who === who && x.time >= since && x.time < until);
  const used = (who, since, until) => { const l = within(who, since, until), dl = l.filter(x => x.kind === "download"); return { units: l.filter(x => ["process", "refund"].includes(x.kind)).reduce((a, x) => a + x.units, 0), bytes: dl.reduce((a, x) => a + x.bytes, 0), files: new Set(dl.map(x => x.ref)).size, captures: new Set(dl.map(x => x.detail)).size, runs: l.filter(x => x.kind === "process").length }; };
  const newest = l => [...l].sort((a, b) => b.time - a.time), days = k => now() - ledger().settings[k] * 86400;
  function allowance(u) {
    const s = ledger().settings, own = ledger().own[u.name] || { quota_process_units: null, quota_download_gb: null }, q = k => own[k] ?? s[k];
    return { process_days: s.process_period_days, download_days: s.download_period_days, cooldown_min: s.process_cooldown_min, exempt: u.role === "admin", process: used(u.name, days("process_period_days")), download: used(u.name, days("download_period_days")), quota: { process_units: q("quota_process_units"), download_gb: q("quota_download_gb") }, own, cooldown_until: 0 };
  }
  const GET = {
    me: u => ({ user: u && { name: u.name, role: u.role, permissions: perms(u), approves: u.approves, publishes: full(u).publishes, starts: full(u).starts, decide: db.requests.filter(r => r.status === "new" && r.user !== u.name && u.approves.includes(r.kind)).length, answers: db.requests.filter(r => r.user === u.name && r.unseen).length, inbox: db.messages.filter(m => m.user === u.name && !m.read).length }, required: false, may: u ? may(u) : "download", limits: limits(u), asking: !!db.asking, scripts: !!db.options.scripts, demo: true }),
    sets: u => sets(u),
    usage: u => ({ ...allowance(u), lines: newest(within(u.name, 0)), kinds: USAGE_KINDS }),
    "admin/usage": u => { need(u.role === "admin", "only admins"); const s = ledger().settings, month = new Date().toISOString().slice(0, 7), from = Date.UTC(+month.slice(0, 4), +month.slice(5) - 1, 1) / 1000, known = new Set(db.users.map(x => x.name));
      const names = [...new Set([...known, ...ledger().lines.map(x => x.who)])].sort();
      return { settings: s, people: names.map(n => ({ name: n, account: known.has(n), process: used(n, days("process_period_days")), download: used(n, days("download_period_days")), month: used(n, from), own: ledger().own[n] || { quota_process_units: null, quota_download_gb: null } })), lines: newest(ledger().lines), kinds: USAGE_KINDS, limits: USAGE_LIMITS }; },
    orders: u => db.orders.filter(o => o.user === u.name), requests: u => db.requests.filter(r => r.user === u.name).map(progress), inbox: u => db.messages.filter(m => m.user === u.name),
    profile: u => ({ name: u.name, role: u.role, approves: u.approves, created: u.created, last_login: u.last_login, sessions: 1, profile: u.profile, settings: u.settings }),
    my_data: u => ({ demo: "made-up data", ratings: db.ratings.filter(r => r.user === u.name), ...GET.profile(u), orders: GET.orders(u), requests: GET.requests(u), messages: GET.inbox(u), datasets: sets(u).filter(s => s.mine) }),
    decide: u => { need(u.role === "admin" || u.approves.length, "only approvers"); return db.requests.filter(r => u.role === "admin" || (u.approves.includes(r.kind) && r.user !== u.name)).map(r => ({ ...progress(r), profile: find(r.user)?.profile || {} })); },
    "admin/prune": (u, x) => { need(u.role === "admin", "only admins"); const before = db.audit.length; if (x.what === "user" || x.what === "admin") db.audit = db.audit.filter(e => e.kind !== x.what || e.time >= now() - x.days * 86400); return { deleted: before - db.audit.length }; },
    "admin/logs/actions": u => { need(u.role === "admin", "only admins"); return db.audit; },
    "admin/logs/steps": u => { need(u.role === "admin", "only admins"); const s = x => new Date(x * 1000).toISOString().slice(0, 19).replace("T", " "); return db.log.flatMap(([c], i) => [["fetch", 12], ["l1c", 80], ["l2a.machi", 15], ["l2a.dps", 6], ["l2a.ocsmart", 110 + 9 * i], ["record", null]].map(([step, sec], k) => ({ time: s(now() - (i + 1) * 900 + k * 60), capture: c, profile: "standard", step, status: i === 5 && k > 3 ? (k === 4 ? "failed" : "skipped") : "done", seconds: sec, note: i === 5 && k === 4 ? "example of an error" : "" }))).sort((a, b) => a.time < b.time ? 1 : -1); },
    "admin/logs/jobs": u => { need(u.role === "admin", "only admins"); const s = x => new Date(x * 1000).toISOString().slice(0, 19).replace("T", " "); return [["update", 18000, "ended", 0], ["matchups", 1400, "ended", 0], ["tables", 9, "errors in the log", 2]].map(([job, sec, state, errors], i) => ({ start: s(now() - (3 - i) * 20000), end: s(now() - (3 - i) * 20000 + sec), job, dataset: "example", state, seconds: sec, errors, file: `2026-12/example_${job}.log` })).reverse(); },
    admin: u => {
      need(u.role === "admin", "only admins"); for (const j of Object.values(jobs)) if (j.state === "running" && now() - j.started > 5) Object.assign(j, { state: "done", ended: now(), text: "pretended in the demo" });
      return { users: [...db.users].sort((a, b) => a.name < b.name ? -1 : 1).map(x => ({ name: x.name, role: x.role, permissions: x.permissions, enabled: x.enabled, approves: x.approves.join(" "), publishes: x.publishes ? 1 : 0, starts: x.starts ? 1 : 0, order_max: x.order_max, order_wait: x.order_wait, joined: x.joined, last_login: x.last_login, last_seen: x.last_login, created: x.created, last_order: x.last_order || null, full_name: x.profile.full_name || "", affiliation: x.profile.affiliation || "", contact_email: "", orders: db.orders.filter(o => o.user === x.name).length, requests: db.requests.filter(r => r.user === x.name).length, sets: db.sets.filter(s => s.owner === x.name).length, sessions: x.joined ? 1 : 0 })), limits: db.limits, asking: !!db.asking, options: db.options, account_requests: db.asks.map(a => ({ ...a, now: a.has ? find(a.name)?.permissions : null })).filter(a => !a.has || a.now), audit: db.audit.slice(0, 50),
        jobs: Object.entries(JOBS).map(([name, title]) => ({ name, title, last: now() - 7200, ...(jobs[name] || { state: "", started: null, ended: null, now: "", text: "" }) })), system: { memory_gb: 32.0, disk_tb: 10.0, queue: [], datasets: {}, pages: 0, captures: 0, processed: 0, catalog: "", locked: [], note: "The demo has no server: these numbers are examples." } };
    },
  };
  const rateOf = (c, u) => {                   // as portal/ratings.py: everyone's average, the notes without names, one's own
    const rows = db.ratings.filter(r => r.capture === c).sort((a, b) => b.time - a.time), own = u && rows.find(r => r.user === u.name), avg = l => Math.round(l.reduce((s, x) => s + x, 0) / l.length * 100) / 100;
    return { capture: c, average: rows.length ? avg(rows.map(r => r.stars)) : null, count: rows.length, stars: Object.fromEntries([1, 2, 3, 4, 5].map(k => [k, rows.filter(r => r.stars === k).length])),
      notes: rows.filter(r => r.note).map(r => ({ stars: r.stars, note: r.note, time: r.time, mine: !!u && r.user === u.name })), mine: own ? { stars: own.stars, note: own.note } : null };
  };
  GET.ratings = u => { const all = {}; for (const r of db.ratings) (all[r.capture] ||= []).push(r.stars);
    return { ratings: Object.fromEntries(Object.entries(all).map(([k, v]) => [k, [Math.round(v.reduce((s, x) => s + x, 0) / v.length * 100) / 100, v.length]])), mine: u ? Object.fromEntries(db.ratings.filter(r => r.user === u.name).map(r => [r.capture, r.stars])) : {}, }; };
  GET.hidden = u => ({ site: Object.fromEntries(Object.entries(db.site_hides).map(([k, v]) => [k, u?.role === "admin" ? v : { reason: v.reason, time: v.time }])), mine: u ? db.own_hides[u.name] || {} : {} });   // as portal/web/hides.py
  const POST = {
    "hidden/set": (u, d) => { need(typeof d.hide === "boolean", "hide and everyone: true or false"); need(!d.everyone || u.role === "admin", "only admins hide captures for everyone");
      const reason = String(d.reason || "").split(/\s+/).join(" ").trim().slice(0, 200), at = d.everyone ? db.site_hides : (db.own_hides[u.name] ||= {});
      const was = at[d.capture];   // any admin changes a hide for everyone; who hid it stays
      if (d.hide) at[d.capture] = d.everyone && was ? { ...was, reason, changed_by: u.name, changed: now() } : { reason, time: now(), ...(d.everyone ? { by: u.name } : {}) }; else delete at[d.capture]; return GET.hidden(u); },
    "ratings/set": (u, d) => { need(Number.isInteger(d.stars) && d.stars >= 0 && d.stars <= 5, "stars: 1 to 5, or 0 to take it back"); db.ratings = db.ratings.filter(r => !(r.user === u.name && r.capture === d.capture));
      if (d.stars) db.ratings.push({ user: u.name, capture: d.capture, stars: d.stars, note: String(d.note || "").trim().slice(0, 300), time: now() }); return rateOf(d.capture, u); },
    "requests/delete": (u, d) => { const r = request(d.id); need(u.role === "admin" || u.approves.includes(r.kind), "no such request of those you answer"); need(!["queued", "running"].includes(r.status), `it is ${r.status}: take it out of the queue or let it end first`); db.requests = db.requests.filter(x => x !== r); },
    "favourites/set": (u, d) => {                // as Accounts.favourites: the private dataset "Favourites", made at the first heart
      let s = db.sets.find(x => x.owner === u.name && x.name === "Favourites"); if (!s && !d.on) return { ok: true, id: null };
      if (!s) { s = { id: ++db.next, owner: u.name, name: "Favourites", description: "Captures with a heart (♥ Favourite). Only you see it, unless you share it.", everyone: 0, created: now(), changed: now(), captures: [], people: [] }; db.sets.unshift(s); }
      const f = new Set(s.captures); for (const c of d.captures || []) d.on ? f.add(c) : f.delete(c); s.captures = [...f].sort(); s.changed = now(); return { ok: true, id: s.id }; },
    logout: () => { become("visitor"); },
    profile: (u, d) => { u.profile = Object.fromEntries(Object.entries(d).filter(([, v]) => v)); }, settings: (u, d) => { u.settings = d; },
    delete_me: u => { need(u.role !== "admin", "admins cannot delete their own account"); gone(u); become("visitor"); },
    orders: (u, d) => { need(may(u) === "order", "your account cannot save orders"); size(u, d.items); const id = ++db.next; db.orders.unshift({ id, user: u.name, name: d.name, created: now(), items: d.items, kinds: d.kinds }); return { id }; },
    "orders/delete": (u, d) => { db.orders = db.orders.filter(o => !(o.id === d.id && o.user === u.name)); },
    "orders/place": (u, d) => { need(may(u) === "order", "your account cannot order"); need(db.options.scripts, "downloads by script are switched off"); size(u, d.items); const key = JSON.stringify([[...d.items].sort(), [...d.kinds].sort()]), l = limits(u); if (u.last_key !== key) { need(!l.until, `the next order is possible in ${Math.max(1, Math.round((l.until - now()) / 60))} min`); u.last_order = now(); u.last_key = key; } return { ok: true, limits: limits(u), key: "not-in-the-demo" }; },
    "orders/key": u => { need(may(u) !== "view", "your account cannot download"); return { key: "not-in-the-demo" }; },
    requests: (u, d) => {
      need(may(u) === "order", "your account cannot make requests"); const r = { id: Math.max(0, ...db.requests.map(x => x.id)) + 1, user: u.name, kind: d.kind, data: check(d.kind, d.data), created: now(), status: "new", note: "", decided_by: "", unseen: 0, edited_by: "", edited: null, started: 0 }; db.requests.unshift(r);
      tell(db.users.filter(x => x.name !== u.name && (x.role === "admin" || x.approves.includes(r.kind))).map(x => x.name), `New request ${r.id} from ${u.name}: ${what(r)}`); tell([u.name], `Your request ${r.id} was received: ${what(r)}`); return { id: r.id };
    },
    process: (u, d) => {                    // direct processing (permission process); the demo has no allocation to be over
      need(full(u).process, "your account cannot process directly: send a request"); need(["now", "queue"].includes(d.mode || "queue"), "start: now or queue");
      const r = { id: Math.max(0, ...db.requests.map(x => x.id)) + 1, user: u.name, kind: "processing", data: check("processing", { ...d.data, reason: (d.data?.reason || "").trim() || "processed directly" }), created: now(), status: "accepted", note: "processed directly", decided_by: u.name, unseen: 0, edited_by: "", edited: null, started: 0, direct: 1 };
      db.requests.unshift(r); note(u, "process directly", r.id); start(u, r, d.mode || "queue"); return { id: r.id, started: d.mode || "queue" };
    },
    "requests/withdraw": (u, d) => { const n = db.requests.length; db.requests = db.requests.filter(r => !(r.id === d.id && r.user === u.name && r.status === "new")); need(db.requests.length < n, "no such open request"); },
    "requests/edit": (u, d) => { const r = request(d.id); need(mayEdit(u, r), "this request cannot be changed (any more) by you"); const clean = check(r.kind, d.data), changed = Object.keys(clean).filter(k => JSON.stringify(clean[k]) !== JSON.stringify(r.data[k])).join(", "); if (!changed) return; r.data = clean; r.edited_by = u.name; r.edited = now(); if (r.user !== u.name) tell([r.user], `Your request ${r.id} (${what(r)}) was changed by ${u.name}: ${changed}`); else tell(db.users.filter(x => x.name !== u.name && x.approves.includes(r.kind)).map(x => x.name), `${u.name} changed request ${r.id} (${what(r)}): ${changed}`); note(u, "edit request", `${r.id}: ${changed}`); },
    "requests/start": (u, d) => start(u, request(d.id), d.mode), "requests/cancel": (u, d) => { const r = request(d.id); need(r.direct && r.user === u.name ? full(u).process : full(u).starts, "you may not do this"); r.status = "accepted"; note(u, "cancel", r.id); answered(r, "approved, not started", ""); },
    seen: u => db.requests.forEach(r => { if (r.user === u.name) r.unseen = 0; }),
    decide: (u, d) => { const r = request(d.id); need(u.approves.includes(r.kind), "you do not decide on this request"); need(r.user !== u.name, "somebody else decides on your own requests"); need(r.status === "new", "somebody has already answered this request"); need(d.approve || (d.note || "").trim(), "please say why it is denied"); r.status = d.approve ? "accepted" : "rejected"; r.note = (d.note || "").trim(); r.decided_by = u.name; answered(r, d.approve ? "approved" : "denied", u.name); note(u, d.approve ? "approve" : "deny", r.id); if (d.approve && ["now", "queue"].includes(d.start)) start(u, r, d.start); return { ok: true, told: null }; },
    "inbox/read": (u, d) => db.messages.forEach(m => { if (m.user === u.name && (d.id == null || m.id === d.id)) m.read = 1; }), "inbox/delete": (u, d) => { db.messages = db.messages.filter(m => !(m.user === u.name && (d.id == null || m.id === d.id))); },
    "sets/add": (u, d) => { need(may(u) === "order", "your account cannot make datasets"); need((d.name || "").trim(), "a dataset needs a name"); need(!d.everyone || full(u).publishes, "you may not make datasets for everyone"); const id = ++db.next; db.sets.unshift({ id, owner: u.name, name: d.name.trim().slice(0, 80), description: d.description || "", everyone: d.everyone ? 1 : 0, created: now(), changed: now(), captures: [...new Set(d.captures || [])].sort(), people: [] }); return { id }; },
    "sets/change": (u, d) => { const s = setOf(u, d.id); need(!d.everyone || s.everyone || full(u).publishes, "you may not make datasets for everyone"); Object.assign(s, { name: d.name, description: d.description || "", everyone: d.everyone ? 1 : 0, changed: now() }); },
    "sets/items": (u, d) => { const s = setOf(u, d.id, false); s.captures = [...new Set([...s.captures, ...(d.add || [])])].filter(c => !(d.remove || []).includes(c)).sort(); s.changed = now(); },
    "sets/share": (u, d) => { const s = setOf(u, d.id), p = (d.user || "").trim().toLowerCase(); need(find(p), "no such account"); need(p !== u.name, "this is your own dataset"); s.people = s.people.filter(x => x.name !== p); if (!d.off) { s.people.push({ name: p, edit: d.edit ? 1 : 0 }); tell([p], `${u.name} shares the dataset ${s.name} with you`, `#/sets/${s.id}`); } },
    "sets/delete": (u, d) => { const s = db.sets.find(x => x.id === d.id); need(s && (s.owner === u.name || (s.everyone && u.role === "admin")), "no such dataset of yours"); db.sets = db.sets.filter(x => x !== s); },
  };
  const size = (u, items) => { const most = limits(u).max; need(!most || new Set(items).size <= most, `an order may have at most ${most} captures`); };
  function gone(u) { db.users = db.users.filter(x => x !== u); for (const k of ["requests", "orders", "messages"]) db[k] = db[k].filter(x => x.user !== u.name); db.sets = db.sets.filter(s => s.owner !== u.name); }
  function admin(u, action, d) {
    need(u.role === "admin", "only admins"); if (action === "run") { jobs[d.job] = { state: "running", started: now(), ended: null, now: "", text: "" }; note(u, "run", d.job); return; }
    const name = (d.name || "").trim().toLowerCase(), x = find(name); if (!["invite", "limits", "decide", "options", "account_answer", "usage_settings"].includes(action)) need(x, "no such account"); if (["permissions", "enabled", "remove", "reset"].includes(action)) need(name !== u.name, "not for your own account here (use your account page)");
    if (action === "options") { if ("account_requests" in d) db.asking = d.account_requests ? 1 : 0; for (const k in db.options) if (k in d) db.options[k] = +d[k]; note(u, action, JSON.stringify(d)); return; }
    if (action === "account_answer") {
      const a = db.asks.find(y => y.id === d.id); need(a, "no such request: perhaps answered already"); const n = (d.name || a.name).trim().toLowerCase(); need(!d.approve || a.has || (/^[a-z0-9][a-z0-9._-]{1,31}$/.test(n) && !find(n)), `the name ${n} is taken: give another`); db.asks = db.asks.filter(y => y !== a); note(u, action, `${d.approve ? "approved" : "denied"} ${n}`);
      const give = (d.permissions || []).filter(k => k !== "admin");
      if (a.has) { const y = find(a.name); if (d.approve) y.permissions = [...new Set([...y.permissions, ...give])]; tell([a.name], (d.approve ? `You have the permissions ${give.join(" ")} now` : `Your wish for the permissions ${a.permissions.join(" ")} was denied`) + (d.note ? `. ${d.note}` : ""), "#/account"); return; }
      if (d.approve) { db.users.push({ name: n, permissions: give, role: "user", approves: [], publishes: false, starts: false, enabled: 1, joined: 0, order_max: null, order_wait: null, last_order: 0, last_key: "", created: now(), last_login: null, profile: { full_name: a.full_name, affiliation: a.affiliation }, settings: {} }); return { ok: true, token: "not-in-the-demo", name: n }; } return;
    }
    if (action === "invite") { need(/^[a-z0-9][a-z0-9._-]{1,31}$/.test(name), "names: 2 to 32 of a-z 0-9 . _ -, starting with a letter or digit"); need(!x, "this account exists: use Reset"); db.users.push({ name, permissions: d.permissions || ["view", "download"], role: (d.permissions || []).includes("admin") ? "admin" : "user", approves: [], publishes: false, starts: false, enabled: 1, joined: 0, order_max: null, order_wait: null, last_order: 0, last_key: "", created: now(), last_login: null, profile: {}, settings: {} }); note(u, action, name); return { ok: true, token: "not-in-the-demo" }; }
    if (action === "reset") { note(u, action, name); return { ok: true, token: "not-in-the-demo" }; }
    if (action === "permissions") {        // as the server: only permissions; admin gives everything; the old flags follow
      const p = new Set(d.permissions || []); x.role = p.has("admin") ? "admin" : "user";
      x.approves = ["processing", "target"].filter(k => p.has("approve_" + k)); x.publishes = p.has("publish"); x.starts = p.has("start_processing"); x.permissions = [...p];
    } else if (action === "enabled") x.enabled = d.enabled ? 1 : 0; else if (action === "approver") x.approves = [...d.kinds].sort(); else if (action === "publisher") x.publishes = !!d.on; else if (action === "starter") x.starts = !!d.on; else if (action === "remove") gone(x);
    else if (action === "usage_settings") { const bad = Object.entries(d).find(([k, v]) => !USAGE_LIMITS[k] || !Number.isInteger(v) || v < (k.endsWith("_days") ? 1 : 0) || v > USAGE_LIMITS[k][1]); need(!bad, `${bad?.[0]}: a whole number in range`); Object.assign(ledger().settings, d); }
    else if (action === "usage_limits") ledger().own[name] = { quota_process_units: d.quota_process_units ?? null, quota_download_gb: d.quota_download_gb ?? null };
    else if (action === "limits") db.limits = { order_max: +d.order_max, order_wait: +d.order_wait }; else if (action === "user_limits") Object.assign(x, { order_max: d.order_max, order_wait: d.order_wait });
    else if (action === "decide") { const r = request(d.id); Object.assign(r, { status: d.status, note: (d.note || "").trim(), decided_by: u.name }); if (["running", "queued"].includes(r.status)) r.started = now(); answered(r, d.status, u.name); }
    else need(false, "no such action"); note(u, action, name || d.id || JSON.stringify(d));
  }
  async function api(action, data) {
    await open(); tick(); const u = who();
    if (!db.site_hides) { db.site_hides = await fetch("reports/hidden.json").then(r => r.ok ? r.json() : {}).then(x => x.site || {}).catch(() => ({})); db.own_hides = db.own_hides || {}; store(); }   // as hidden for everyone when the copy was made
    if (!data && action.startsWith("admin/log/")) { need(u?.role === "admin", "only admins"); return { text: "2026-12-01 12:00:00 INFO: an example of a log\n2026-12-01 12:00:09 INFO: done\n" }; }
    if (!data && action.startsWith("ratings/")) return clone(rateOf(decodeURIComponent(action.slice(8)), u));
    if (!data) { need(GET[action], "not in the demo"); need(u || ["me", "sets", "ratings", "hidden"].includes(action), "sign in first"); return clone(GET[action](u)); }
    if (["login", "join", "password"].includes(action)) throw new Refused("The demo has no passwords: choose who you are at the top.");
    if (action === "ask_account") { need(db.asking, "accounts cannot be asked for here"); const wanted = (data.permissions || ["view"]).filter(k => k !== "admin" && !perms(u).includes(k)), role = wanted.join(" "); need(wanted.length, "your account may do that already"); need((data.reason || "").trim(), "please say what you want to do with it"); db.asks = db.asks.filter(a => !(u && a.name === u.name)); db.asks.push({ id: ++db.next, has: !!u, now: null, name: u ? u.name : data.name, permissions: wanted, full_name: data.full_name || "", affiliation: data.affiliation || "", contact_email: data.contact_email || "", reason: data.reason.trim(), created: now() }); tell(["demo-admin"], u ? `${u.name} asks for the permissions ${role}` : `${data.full_name} asks for an account (${role})`, "#/admin/users"); store(); return { ok: true }; }
    need(u, "sign in first"); const f = POST[action]; need(f || action.startsWith("admin/"), "not in the demo");
    const out = f ? f(u, data) : admin(u, action.slice(6), data); if (DONE[action]) act(u.name, DONE[action][0], DONE[action][1](data)); store(); return clone(out || { ok: true });
  }
  function become(name) { try { localStorage.setItem(WHO, name); } catch { /* */ } const u = db && find(name); if (u) { u.last_login = now(); store(); } mark(); }
  function mark() { const s = document.querySelector("#demo-who"); if (s) s.value = who()?.name && PEOPLE.some(p => p[0] === who().name) ? who().name : "visitor"; }

  // who one is, in the header; what this is, in the footer
  async function page(changed) {
    await open(); const box = document.createElement("select"); box.id = "demo-who"; box.setAttribute("aria-label", "Demo: who you are"); box.title = "Demo: simulated accounts"; box.innerHTML = PEOPLE.map(([k, t]) => `<option value="${k}">Demo: ${t}</option>`).join(""); document.querySelector("#theme").before(box); mark();
    box.onchange = async () => { become(box.value); await changed(); };
    const f = document.createElement("span"); f.className = "demo-note"; f.innerHTML = 'Demo: simulated accounts with made-up data, kept in this browser only. <button type="button" class="small">Reset</button>'; document.querySelector("footer").appendChild(f);
    f.querySelector("button").onclick = async () => { try { localStorage.removeItem(KEY); localStorage.removeItem(WHO); } catch { /* */ } db = null; jobs = {}; await open(); mark(); await changed(); };
  }
  const say = text => { const e = document.querySelector("#error"); e.innerHTML = `<span></span><button type="button" aria-label="Dismiss">×</button>`; e.firstChild.textContent = text; e.hidden = false; e.lastChild.onclick = () => { e.hidden = true; }; };
  document.addEventListener("click", e => { const a = e.target.closest?.("a[download]"); if (a && !/\.webp$/.test(a.getAttribute("href") || "")) { e.preventDefault(); say("Demo: this link is dead, the file is not included. In the portal it would be downloaded now."); } }, true);
  const text = (name, t) => /\.(sh|txt)$/.test(name) ? t.replace(/^(#!.*\n)?/, "$1# DEMO: the files named here are not on this server.\n") : t;
  window.hypsoDemo = { api, page, become, text, PEOPLE };
})();
