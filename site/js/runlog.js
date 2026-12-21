// HYPSO Data Portal, runlog.js: the log of a request's processing (run.log), the same everywhere one is shown (a request
// opened in My requests, in Processing requests, the queue's panel). Read when its fold opens: lines in columns (time,
// source, message; tracebacks and other lines that go on folded under theirs), by capture with its steps and why a step
// failed, Find, only errors or warnings, one capture; followed while the processing runs (only the new bytes); Copy and
// the whole log as a file.
import { $, api, copyText, esc, fail } from "./core.js";

const STATES = ["queued", "running", "done", "partial", "failed"];
export const runLogFold = (id, status) => STATES.includes(status) ? `<details class="sub runlog" data-runlog="${id}"><summary>Log of the processing</summary>
  <div class="logbar"><input type="search" data-logfind placeholder="Find in the log" aria-label="Find in the log"><select data-logshow aria-label="Which lines"><option value="">All lines</option><option value="warn">Warnings and errors</option><option value="error">Errors only</option></select><select data-logcap aria-label="Which capture" hidden></select>
    <label class="check small" title="While it runs, read what is new every 5 s"><span>Follow</span><input type="checkbox" data-logfollow checked></label><span class="grow"></span><button type="button" class="small" data-logagain>Read again</button><button type="button" class="small" data-logcopy title="What is shown here, to paste in a message or a report">Copy</button><a class="button small" data-logfull href="api/requests/${id}/log?full=1" download title="The whole log as a file, also the part not shown here">Whole log</a></div>
  <p class="mute small" data-logwhen></p><div class="logbody"><p class="mute">Reading...</p></div></details>` : "";

const logs = new WeakMap();                       // fold -> {text, start, size, status, steps, failures, progress, timer}
const LINE = /^(\d\d:\d\d(?::\d\d)?) ([\w.-]+): ?(.*)$/;
const lineLevel = (msg, more) => /\b(failed|error|exception)\b|Traceback/i.test(msg) || /Traceback|Error:/.test(more) ? "error"
  : /\bwarn(ing)?\b|could not|not found|missing|skipp|fall(s|ing)? back|without/i.test(msg) ? "warn" : "";
/* the log as entries, each with the capture it is about: the one it names, else the last one named ([n] <capture> starts one) */
function parse(text, names) {
  const out = []; let cur = "";
  for (const line of text.split("\n")) {
    const m = LINE.exec(line);
    if (!m) { if (out.length) out[out.length - 1].more.push(line); else if (line.trim()) out.push({ time: "", src: "", msg: line, more: [], cap: "" }); continue; }
    const named = names.find(n => m[3].includes(n)); if (named) cur = named; else if (/^processed \d+ captures?\b/.test(m[3])) cur = "";   /* the run's summary and what follows: the run's again */
    out.push({ time: m[1], src: m[2], msg: m[3], more: [], cap: cur });
  }
  for (const e of out) { while (e.more.length && !e.more[e.more.length - 1].trim()) e.more.pop(); e.level = lineLevel(e.msg, e.more.join("\n")); }
  return out;
}
const STEP_BADGE = { done: "st-done", failed: "st-failed", started: "st-new", running: "st-new" };
const CAP_BADGE = { done: "st-done", partial: "st-partial", failed: "st-failed", started: "st-new", waiting: "st-new" };
const secs = s => s == null ? "" : s < 90 ? ` ${Math.round(s)} s` : ` ${Math.round(s / 60)} min`;
function capHead(name, x) {
  const steps = (x.steps[name] || []).filter(s => !["record", "images", "maps", "finished"].includes(s.step)), why = x.failures[name] || [];
  return `<summary><b>${esc(name)}</b>${x.progress[name] ? ` <span class="badge ${CAP_BADGE[x.progress[name]] || ""}">${esc(x.progress[name])}</span>` : ""}</summary>
    ${steps.length ? `<div class="logsteps">${steps.map(s => `<span class="badge ${STEP_BADGE[s.status] || ""}" title="${esc(`${s.step}: ${s.status}${secs(s.seconds)}`)}">${esc(s.step)}${s.status === "failed" ? " ✗" : ""}${esc(secs(s.seconds))}</span>`).join("")}</div>` : ""}
    ${why.map(w => `<p class="logwhy small"><b>${esc(w.name || w.step || "")}</b>: ${esc(w.reason || w.short || "")}</p>`).join("")}`;
}
const row = e => `<div class="logline${e.level ? " lv-" + e.level : ""}" data-level="${e.level}" data-text="${esc((e.time + " " + e.src + " " + e.msg + " " + e.more.join(" ")).toLowerCase())}"><span class="lt">${esc(e.time)}</span><span class="ls" title="${esc(e.src)}">${esc(e.src.replace(/^hypso_workflow\./, "workflow.").replace(/^hypso\.processing\./, ""))}</span><span class="lm">${esc(e.msg)}${e.more.length ? `<details class="logmore" ${e.level === "error" && /Traceback/.test(e.more.join("")) ? "" : ""}><summary>${e.more.length} more line${e.more.length === 1 ? "" : "s"}${/Traceback/.test(e.more.join("")) ? " (traceback)" : ""}</summary><pre>${esc(e.more.join("\n"))}</pre></details>` : ""}</span></div>`;
function draw(d) {
  const x = logs.get(d), body = $(".logbody", d), names = Object.keys(x.progress || {});
  if (!x.text.trim()) { body.innerHTML = `<p class="mute">Nothing written yet: it starts when the queue reaches it.</p>`; return; }
  const entries = parse(x.text, names), groups = new Map([["", []]]); for (const n of names) groups.set(n, []);
  for (const e of entries) (groups.get(e.cap) || groups.get("")).push(e);
  const near = body.scrollHeight - body.scrollTop - body.clientHeight < 40, top = body.scrollTop, open = new Set([...body.querySelectorAll("details.logcap:not([open])")].map(g => g.dataset.cap));
  body.innerHTML = [...groups].filter(([n, l]) => l.length || n).map(([n, l]) => `<details class="logcap" data-cap="${esc(n)}" ${open.has(n) ? "" : "open"}>${n ? capHead(n, x) : `<summary><b>The run</b> <span class="mute small">before and around the captures</span></summary>`}${l.map(row).join("") || `<p class="mute small">No lines about it yet.</p>`}</details>`).join("");
  const cap = $("[data-logcap]", d), was = cap.value; cap.hidden = names.length < 2;
  cap.innerHTML = `<option value="">All captures</option>${names.map(n => `<option value="${esc(n)}" ${n === was ? "selected" : ""}>${esc(n)}</option>`).join("")}`;
  filter(d); body.scrollTop = near ? body.scrollHeight : top;
}
function filter(d) {
  const q = $("[data-logfind]", d).value.trim().toLowerCase(), show = $("[data-logshow]", d).value, cap = $("[data-logcap]", d).value;
  for (const g of d.querySelectorAll(".logcap")) {
    let any = 0; for (const l of g.querySelectorAll(".logline")) { const lv = l.dataset.level, on = (!q || l.dataset.text.includes(q)) && (!show || lv === "error" || (show === "warn" && lv === "warn")); l.hidden = !on; any += on; }
    g.hidden = (cap && g.dataset.cap !== cap) || ((q || show) && !any && !g.querySelector(".logwhy"));
  }
}
const readWhen = (d, x) => { $("[data-logwhen]", d).textContent = `Read ${new Date().toTimeString().slice(0, 8)}${x.start > 0 ? `; only the last ${Math.round((x.size - x.start) / 1024)} kB: Whole log for all` : ""}${x.status === "running" ? ($("[data-logfollow]", d).checked ? "; it is running, new lines come by themselves" : "; it is running: Follow or Read again for more") : ""}.`; };
async function readLog(d, more = false) {
  const x = logs.get(d) || {}; clearTimeout(x.timer);
  try {
    const r = await api(`requests/${d.dataset.runlog}/log${more ? `?from=${x.size}` : ""}`);
    const now = more && r.start === x.size ? { ...x, ...r, text: x.text + (x.text && r.log && !x.text.endsWith("\n") ? "\n" : "") + r.log, start: x.start } : { ...r, text: r.log };
    logs.set(d, now); if (!more || r.log) draw(d); readWhen(d, now);
    if (now.status === "running" && d.open && document.body.contains(d) && $("[data-logfollow]", d).checked) now.timer = setTimeout(() => readLog(d, true), 5000);
  } catch (e) { $(".logbody", d).innerHTML = `<p class="problem">${esc(e.message)}</p>`; }
}
document.addEventListener("toggle", e => { const d = e.target; if (d instanceof HTMLDetailsElement && d.dataset.runlog) { if (d.open) readLog(d); else clearTimeout(logs.get(d)?.timer); } }, true);   /* toggle does not bubble: caught on the way down */
document.addEventListener("input", e => { const d = e.target.closest?.("[data-runlog]"); if (d && e.target.matches("[data-logfind], [data-logshow], [data-logcap]")) filter(d); });
document.addEventListener("change", e => { const d = e.target.closest?.("[data-runlog]"); if (d && e.target.matches("[data-logfollow]")) { const x = logs.get(d); if (e.target.checked && x?.status === "running") readLog(d, true); else clearTimeout(x?.timer); } });
document.addEventListener("click", e => {
  const b = e.target.closest?.("[data-logagain]"); if (b) readLog(b.closest("[data-runlog]"));
  const c = e.target.closest?.("[data-logcopy]"); if (c) { const d = c.closest("[data-runlog]"), lines = [...d.querySelectorAll(".logline:not([hidden])")].map(l => [$(".lt", l).textContent, $(".ls", l).title + ":", l.querySelector(".lm").firstChild?.textContent || "", ...[...l.querySelectorAll(".logmore pre")].map(p => "\n" + p.textContent)].join(" ").trim());
    copyText(lines.join("\n") || logs.get(d)?.text || "").then(() => { c.textContent = "Copied"; setTimeout(() => { c.textContent = "Copy"; }, 1500); }).catch(err => fail(err.message)); }
});
