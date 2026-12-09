// HYPSO Data Portal, slides.js: the slideshow (gallery) and the satellite view.
import { $, bounds, esc, favButton, hasPicture, heading, percent, pictureUrl, place, productNow, read, stamp, state, tags } from "./core.js";
import { drawNight, satFly, satRows, setOutlines, showColours, showNight, sunAt, sunHeight, tleNow } from "./maps.js";
import { fpClear, productOptions, variantBadge } from "./pictures.js";
import { capturesAt, latlon, uniq } from "./explore.js";
import { factOf, radioScroll } from "./tables.js";
import { shuffled } from "./pages.js";
// ---------------------------------------------------------------- gallery: captures one after the other, in order or at random
// SPEEDS: seconds per picture; "custom": a number typed in; 0: stays until Next (→) is pressed
const SPEEDS = [[3, "3 s"], [5, "5 s"], [8, "8 s"], [15, "15 s"], [30, "30 s"], [60, "1 min"], [120, "2 min"], [300, "5 min"], [600, "10 min"], ["custom", "Custom…"], [0, "Until Next ▶|"]], VIEWS = [["globe", "On the map"], ["map", "Picture, north up"], ["swath", "Picture, as recorded"]], ORDERS = [["new", "Newest first"], ["old", "Oldest first"], ["place", "By place"], ["near", "Nearest next"], ["random", "Random"]], MANY = [["1", "One at a time"], ["2", "2 at once"], ["3", "3 at once"], ["4", "4 at once"], ["place", "All of a place"]], GROUP_KM = 1500, GROUP_MAX = 8, KEEPS = [["0", "Only the current"], ["1", "Keep earlier ones in view"]], LABELS = [["land", "Labels and lines on arrival"], ["follow", "Labels and lines all along"]], GLINES = [["all", "All outlines"], ["current", "Only the current capture"], ["none", "No outlines"]], MOVES = [["0", "Jump"], ["0.5", "Fast move"], ["1", "Normal move"], ["2", "Slow move"], ["4", "Very slow move"]],
  ANGLES = [["0", "Straight down"], ["30", "30° off nadir"], ["45", "45° off nadir"], ["60", "60° off nadir"]], LOOKS = [["north", "North up"], ["sun", "Sun behind you"], ["tosun", "Toward the sun"], ["orbit", "Orbit around it"]],
  SATV = [["0.5", "Half the real speed"], ["1", "Real speed"], ["3", "3 times faster"], ["10", "10 times faster"], ["30", "30 times faster"], ["100", "100 times faster"], ["300", "300 times faster"], ["1000", "1000 times faster"]], SATMOST = [["1", "1 (only the one below)"], ["3", "3"], ["6", "6"], ["10", "10"], ["20", "20"], ["40", "40"]],
  SATGAP = [["1", "Not overlapping (the nearer one)"], ["0", "Overlapping too"]], SATSKIP = [["fly", "Fly on at the same speed"], ["fast", "Speed up (to the next captures)"], ["black", "Fade to black and speed up"]],
  SATFADES = [["sharp", "Sharp"], ["normal", "Normal"], ["soft", "Soft"], ["vsoft", "Very soft"]], SATDIR = [["ahead", "Ahead (along the track)"], ["side", "To the side (across the track)"]],
  STRACKS = [["glide", "Over each capture, gliding on between them"], ["captures", "Over each capture (its own track), moving to the next"], ["orbit", "Custom orbit (elements below)"], ["history", "When they were taken (each at its own time, in time order)"], ["live", "With HYPSO-2 now (its real orbit, over earlier captures)"]],
  ORBITS = [["0", "No orbit (keep the heading)"], ["5", "Slow orbit"], ["12", "Orbit"], ["24", "Fast orbit"]], CAPS = [["full", "Name, time and details"], ["short", "Name and time"], ["off", "No caption"]], ODIRS = [["cw", "Clockwise"], ["ccw", "Anticlockwise"], ["alt", "Alternate at each capture"]], TILTS = [["fixed", "Fixed angle"], ["swing", "Angle swings gently"], ["sweep", "One sweep at each capture"]], SWINGS = [["24", "Slow swing"], ["14", "Swing"], ["7", "Fast swing"]], FADES = [["0", "No fade"], ["600", "Quick fade"], ["1500", "Slow fade"]], HOPS = [["0", "Stay low"], ["1", "A little up"], ["2", "Up"], ["fit", "High: both in view"]], ZOOMS = [["0", "Fit the capture"], ["1", "A little farther"], ["2", "Farther"], ["3.5", "The region"], ["5.5", "Far out"]];
function sunAzimuth(ms, lat, lon) {          // degrees from north, east positive; good to about a degree (TODO 60)
  const r = Math.PI / 180, d = ms / 86400000 + 2440587.5 - 2451545, g = (357.529 + 0.98560028 * d) * r, q = 280.459 + 0.98564736 * d;
  const L = (q + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, e = (23.439 - 0.00000036 * d) * r;
  const ra = Math.atan2(Math.cos(e) * Math.sin(L), Math.cos(L)), dec = Math.asin(Math.sin(e) * Math.sin(L)), gmst = (18.697374558 + 24.06570982441908 * d) % 24;
  const H = (gmst * 15 + lon) * r - ra, phi = lat * r;
  return (Math.atan2(-Math.sin(H), Math.cos(phi) * Math.tan(dec) - Math.sin(phi) * Math.cos(H)) / r + 360) % 360;
}
// radio while the gallery plays, off unless chosen: stations of Radio Browser (radio-browser.info, open data, no account).
// "local": the most listened station near each capture, changed only when the gallery is more than the Range (RADIO_KM by default) from it;
// "one": a station searched for by name. Only https streams that a browser can play by itself (no HLS). Starting sound
// may need a click in the page (browsers block it otherwise): the chip then says so.
const RADIO_STAY = 3, RADIO_KM = 300, RADIO_FAR_KM = 1500;
const radio = (() => {
  let base = null, audio = null, now = null, seq = 0, set = { radio: "off", rvol: 0.6, rfade: "3", nowPlaying: true, station: null }, blocked = false, paused = false, fading = [], pre = null, live = false, why = "";   /* live: the gallery or satellite view is open (the bar shows); why: "none" when no station is in range */   // pre: the next station, already playing silently, so that it is heard during the move
  const server = async () => base || (base = "https://de1.api.radio-browser.info");   // its server list (all.api…) does not answer browsers (no CORS)
  const get = async q => { const r = await fetch(`${await server()}/json/${q}`); if (!r.ok) throw new Error("Radio Browser: " + r.status); return r.json(); };
  const playable = x => typeof x.url_resolved === "string" && x.url_resolved.startsWith("https://") && !x.hls && x.lastcheckok !== 0;
  const web = u => typeof u === "string" && /^https?:\/\/[^\s"'<>]+$/i.test(u.trim()) ? u.trim() : "";   // the station's own page: only http(s); the data is the community's
  // the community's data has placeholders ("-", "N/A") for the region: only real names are shown
  const region = x => { const r = typeof x.state === "string" ? x.state.trim() : ""; return /\p{L}{2}/u.test(r) && !/^(n\/?a|none|unknown|null)$/i.test(r) && r.toLowerCase() !== String(x.country || "").trim().toLowerCase() ? r : ""; };
  const cc = x => typeof x.countrycode === "string" && /^[A-Z]{2}$/i.test(x.countrycode.trim()) ? x.countrycode.trim().toUpperCase() : "";
  const where = x => [region(x), cc(x)].filter(Boolean).join(", ");
  const label = x => { const w = where(x); return `${x.name.trim()}${w ? ` (${w})` : ""}`; };
  let countries = null; const country = c => { try { countries ||= new Intl.DisplayNames(undefined, { type: "region" }); return c ? countries.of(c) || c : ""; } catch { return c || ""; } };
  const vol = () => Math.max(0, Math.min(1, +set.rvol || 0.6));
  const km = (a, b, c, d) => { const r = Math.PI / 180, h = Math.sin((c - a) * r / 2) ** 2 + Math.cos(a * r) * Math.cos(c * r) * Math.sin((d - b) * r / 2) ** 2; return 12742 * Math.asin(Math.sqrt(h)); };
  const near = (lat, lon, dist) => get(`stations/search?geo_lat=${lat.toFixed(3)}&geo_long=${lon.toFixed(3)}&geo_distance=${dist * 1000}&has_geo_info=true&is_https=true&hidebroken=true&order=clickcount&reverse=true&limit=60`).then(l => l.filter(playable));
  // the stations that played, newest first, kept in this browser (at most 50)
  const history = () => { const l = read("radioLog", []); return Array.isArray(l) ? l : []; };
  const logged = x => { const l = history().filter((e, k) => !(k === 0 && e.uuid === x.stationuuid)); l.unshift({ t: Date.now(), uuid: x.stationuuid, name: x.name.trim(), region: region(x), cc: cc(x), home: web(x.homepage) }); try { localStorage.setItem("hypso.radioLog", JSON.stringify(l.slice(0, 50))); } catch { /* */ } drawHistory(); };
  // the history: grouped by day, each station with its flag, its page, where it is, when, and a button to play it again
  function drawHistory() {
    const ol = $("#ghist"); if (!ol) return; const l = history().filter(e => e && typeof e.uuid === "string" && typeof e.name === "string"); ol.replaceChildren(); $("#ghistclear")?.toggleAttribute("disabled", !l.length);
    if (!l.length) { const li = document.createElement("li"); li.className = "hempty"; li.textContent = "No stations yet. They are listed here as they play."; ol.append(li); return; }
    const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
    const day = t => { const d = new Date(t), today = new Date(); today.setHours(0, 0, 0, 0); const k = Math.round((today - new Date(d).setHours(0, 0, 0, 0)) / 864e5); return k === 0 ? "Today" : k === 1 ? "Yesterday" : d.toLocaleDateString(undefined, { weekday: "short", month: "short", day: "numeric" }); };
    let last = "";
    for (const [k, e] of l.entries()) {
      const d = day(e.t); if (d !== last) { last = d; ol.append(el("li", "hday", d)); }
      const playing = k === 0 && now?.stationuuid === e.uuid && set.radio !== "off", li = el("li", "hrow" + (playing ? " now" : "")), c = e.cc || (e.region === undefined ? (/\(([^()]*)\)\s*$/.exec(e.name)?.[1].split(", ").pop() || "") : "");
      const name = e.region === undefined ? e.name.replace(/\s*\([^()]*\)\s*$/, "") : e.name;   // entries from before: "Name (region, CC)"
      const f = el("abbr", "hcc" + (c ? "" : " none"), c || "?"); f.title = country(c) || "Country not known";
      const body = el("span", "hbody"), h = web(e.home), top = h ? el("a", "hname", name) : el("span", "hname", name); if (h) { top.href = h; top.target = "_blank"; top.rel = "noopener noreferrer"; top.title = `${name}: the station's page`; }
      const t = el("time", "", new Date(e.t).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit" })); t.dateTime = new Date(e.t).toISOString();
      const sub = el("span", "hsub"); sub.append([e.region, country(c)].filter(Boolean).join(", ") || "Place not known", " · ", t); if (playing) sub.prepend(el("b", "hnow", "Now playing"), " · ");
      body.append(top, sub);
      const b = el("button", "hplay", playing ? "♪" : "▶"); b.type = "button"; b.dataset.replay = e.uuid; b.dataset.name = name + (c ? ` (${c})` : ""); b.disabled = playing; b.title = playing ? "Playing now" : `Play ${name} again (as the one station)`; b.setAttribute("aria-label", b.title);
      li.append(f, body, b); ol.append(li);
    }
  }
  let told;
  function show() {
    const st = set.radio !== "off" && !blocked ? now : null; if (st !== told) { told = st; api.onstation?.(st); }
    const el = $("#gradio"), line = $("#gnow"), on = set.radio !== "off" && !!now, home = now ? web(now.homepage) : "";
    if (el) { el.hidden = !live || set.radio === "off"; if (!el.hidden) { const a = $(".rname", el), tx = document.createElement("span"); tx.className = "rtext";   /* the bar: there while the radio is on, a station playing or not */
      tx.textContent = !now ? (why === "none" ? "No station in range" : "Radio: looking for a station…") : blocked ? "Radio: click ▶ to start" : label(now); a.replaceChildren(tx); requestAnimationFrame(() => radioScroll(el)); el.classList.toggle("quiet", !now);
      if (now && home && !blocked) a.href = home; else a.removeAttribute("href"); a.title = !now ? (why === "none" ? `No station of Radio Browser within ${range()} km (the open sea, or empty land); see Range and No station in range in the Radio tab` : "Radio Browser is asked for a station near here") : blocked ? "The browser waits for a click before it plays sound" : home ? `${label(now)}: the station's page (Radio Browser)` : `${label(now)} (Radio Browser)`;
      const b = $(".rpause", el); b.disabled = !now; b.innerHTML = paused || blocked ? '▶<span class="xl"> Play</span>' : '❚❚<span class="xl"> Pause</span>'; b.setAttribute("aria-label", paused || blocked ? "Play the radio" : "Pause the radio"); b.title = b.getAttribute("aria-label"); } }
    if (line) { line.hidden = !on || !set.nowPlaying || blocked; if (!line.hidden) { line.textContent = "♪ Now playing: "; if (home) { const a = document.createElement("a"); a.href = home; a.target = "_blank"; a.rel = "noopener noreferrer"; a.textContent = label(now); line.append(a); } else line.append(label(now)); if (paused) line.append(" (paused)"); } }
  }
  const quiet = a => { a.pause(); a.removeAttribute("src"); a.load(); };
  const drop = () => { if (pre) { clearTimeout(pre.timer); if (pre.a) quiet(pre.a); pre = null; } };
  // the old station fades out from the start (t0) over secs; the new one fades in from when it plays, to be full at t0 + secs
  function fadeOut(old, t0, secs) {
    const v0 = old.volume, f = { old, timer: 0 }; fading.push(f);
    f.timer = setInterval(() => { const p = Math.min(1, (performance.now() - t0) / (secs * 1000)); old.volume = v0 * (1 - p); if (p >= 1) { clearInterval(f.timer); quiet(old); fading = fading.filter(x => x !== f); } }, 50);
  }
  function fadeIn(a, t0, secs) {
    const start = performance.now(), end = Math.max(t0 + secs * 1000, start + 600), f = { old: null, timer: 0 }; fading.push(f);
    f.timer = setInterval(() => { const p = Math.min(1, (performance.now() - start) / (end - start)); if (audio === a) a.volume = vol() * p; if (p >= 1) { clearInterval(f.timer); fading = fading.filter(x => x !== f); } }, 50);
  }
  function play(x, secs = +set.rfade || 0, rise = false) {
    if (audio && now?.stationuuid === x.stationuuid && audio.src === x.url_resolved) { audio.volume = vol(); paused = false; audio.play().then(() => { blocked = false; show(); }, e => { blocked = e?.name === "NotAllowedError"; show(); }); return show(); }
    const ready = pre && pre.uuid === x.stationuuid && pre.a && !pre.a.paused ? pre.a : null; if (pre && !ready) drop(); else if (ready) { clearTimeout(pre.timer); pre = null; }
    const old = audio && !audio.paused ? audio : null, t0 = performance.now(), a = ready || new Audio(); if (!ready) { a.preload = "none"; a.src = x.url_resolved; } a.volume = (old || rise) && secs ? 0 : vol();
    if (old) { if (secs) fadeOut(old, t0, secs); else quiet(old); } else if (audio) quiet(audio);
    audio = a; now = x; why = ""; paused = false; stays = 0; fetch(`${base}/json/url/${encodeURIComponent(x.stationuuid)}`).catch(() => {});   // the click count Radio Browser asks clients for
    a.onerror = () => { if (audio !== a) return; skip.add(x.stationuuid); if (set.radio === "local") now = null; show(); };
    if (ready) { logged(x); if ((old || rise) && secs) fadeIn(a, t0, secs); else a.volume = vol(); return show(); }
    a.play().then(() => { blocked = false; logged(x); if ((old || rise) && secs) fadeIn(a, t0, secs); else a.volume = vol(); show(); }, e => { blocked = e?.name === "NotAllowedError"; show(); });
    show();
  }
  const skip = new Set();                      // stations that would not play, not tried again
  const ahead = new Map();                     // capture name -> its station (a promise), looked up before the move to it
  // variety: a station stays for at most RADIO_STAY captures in a row; the next one is drawn from all the stations near, weighted gently by how much
  // they are listened to, and not one of the last few played (a third of the number near, at most 12)
  let stays = 0;
  const range = () => Math.max(25, Math.min(3000, +set.rrange || RADIO_KM));   // km: the setting Range
  const keeps = c => now && stays < RADIO_STAY - 1 && now.geo_lat != null && !skip.has(now.stationuuid) && km(c.lat, c.lon, now.geo_lat, now.geo_long) <= range();
  const lists = new Map();                     // capture name -> the stations near it (a promise)
  const nearby = c => {
    const r = range(), far = set.srsea === "far" || set.srsea === "ahead", key = `${c.name}@${r}${far ? "+far" : ""}`;   // farther away (up to RADIO_FAR_KM) only when chosen for no station in range
    if (!lists.has(key)) { const p = (async () => { let l = await near(c.lat, c.lon, r); if (far && l.length < 3 && r < RADIO_FAR_KM) l = l.concat(await near(c.lat, c.lon, RADIO_FAR_KM)); return l; })();
      lists.set(key, p); p.catch(() => lists.delete(key)); if (lists.size > 60) lists.delete(lists.keys().next().value); }
    return lists.get(key);
  };
  const pick = l => {
    l = l.filter(x => !skip.has(x.stationuuid)); const lately = new Set(history().slice(0, Math.min(12, Math.floor(l.length / 3))).map(e => e.uuid)); const fresh = l.filter(x => !lately.has(x.stationuuid) && x.stationuuid !== now?.stationuuid), from = fresh.length ? fresh : l.filter(x => x.stationuuid !== now?.stationuuid).length ? l.filter(x => x.stationuuid !== now?.stationuuid) : l;
    if (!from.length) return null; const w = from.map(x => Math.sqrt((+x.clickcount || 0) + 4)); let r = Math.random() * w.reduce((a, b) => a + b, 0);
    for (const [k, x] of from.entries()) if ((r -= w[k]) <= 0) return x; return from.at(-1);
  };
  const aheadKey = c => `${c.name}@${range()}${set.srsea === "far" || set.srsea === "ahead" ? "+far" : ""}`;
  const lookup = c => {                        // the pick for c, the same until it is used (so the station made ready before the move is the one that plays)
    const k = aheadKey(c); if (!ahead.has(k)) { const p = nearby(c).then(pick); ahead.set(k, p); p.catch(() => ahead.delete(k)); if (ahead.size > 40) ahead.delete(ahead.keys().next().value); }
    return ahead.get(k);
  };
  function prepare(c, inSecs = 0) {           // inSecs: in how long the move to c starts (0: not known, e.g. until Next)
    drop(); if (set.radio !== "local" || c?.lat == null || c?.lon == null || keeps(c) || !+set.rfade || blocked) return;
    const mine = pre = { uuid: null, a: null, timer: 0 };
    lookup(c).then(x => { if (pre !== mine || !x || skip.has(x.stationuuid) || x.stationuuid === now?.stationuuid) return; mine.uuid = x.stationuuid;
      mine.timer = setTimeout(() => { if (pre !== mine) return; const a = new Audio(); a.preload = "none"; a.src = x.url_resolved; a.volume = 0; mine.a = a; a.onerror = () => { if (pre === mine) drop(); }; a.play().catch(() => { if (pre === mine) drop(); }); }, Math.max(0, inSecs - 8) * 1000);
    }).catch(() => {});
  }
  async function at(c, move = 0, next = null, inSecs = 0) {   // move: seconds the camera flies to c (the stations cross over during it); next: the capture after c
    if (set.radio !== "local" || c?.lat == null || c?.lon == null) return;
    if (keeps(c)) { stays++; return prepare(next, inSecs); }
    const n = ++seq, t0 = performance.now();
    try {
      const x = await lookup(c); ahead.delete(aheadKey(c)); if (n !== seq || set.radio !== "local") return;
      if (!x) { if (now && set.srsea !== "keep") silence(Math.max(2, +set.rfade || 0)); else if (!now && why !== "none") { why = "none"; show(); } return prepare(next, inSecs); }   // none in range: fade out, or keep the last one
      if (skip.has(x.stationuuid)) return;
      const left = move - (performance.now() - t0) / 1000, secs = !(+set.rfade) ? 0 : move ? Math.max(1, left) : +set.rfade; play(x, secs); prepare(next, inSecs);
    } catch { /* no radio then */ }
  }
  // satellite view: the stations near the point under the satellite (within the range), one staying for `every` seconds (0: until it is out of
  // range); with none in range (the open sea, empty land) the last one fades away, or with sea "keep" plays on until one is in range again
  const cells = new Map(); let since = 0, checked = 0, busy = false;
  const cellOf = (lat, lon) => { const r = range(), la = Math.round(lat / 2) * 2, lo = Math.round(lon / 2) * 2, k = `${la},${lo}@${r}`;   // 2° cells, each asked once
    if (!cells.has(k)) { const p = near(la, lo, r + 170); cells.set(k, p); p.catch(() => cells.delete(k)); if (cells.size > 300) cells.delete(cells.keys().next().value); }
    return cells.get(k); };
  function silence(secs) { seq++; drop(); if (audio) { if (!audio.paused && secs) fadeOut(audio, performance.now(), secs); else quiet(audio); } audio = null; now = null; why = "none"; blocked = false; show(); }
  const farCells = new Map();
  const farOf = (lat, lon) => { const la = Math.round(lat / 10) * 10, lo = Math.round(lon / 10) * 10, k = `${la},${lo}`;   // 10° cells, for the nearest farther away
    if (!farCells.has(k)) { const p = near(la, lo, RADIO_FAR_KM + 800); farCells.set(k, p); p.catch(() => farCells.delete(k)); if (farCells.size > 100) farCells.delete(farCells.keys().next().value); }
    return farCells.get(k); };
  let heldAhead = 0, triedAhead = 0;         // sea "ahead": a station from farther along the orbit, held (heldAhead: up to this far from it, km) until one is in range here or it is passed
  async function ground(lat, lon, every = 0, sea = "fade", ahead = null) {   // ahead: km -> [lon, lat] that far on along the track
    const t = performance.now(); if (set.radio !== "local" || busy || t - checked < 1000 || !Number.isFinite(lat) || !Number.isFinite(lon)) return; checked = t; busy = true;
    try {
      let reach = range(), l = (await cellOf(lat, lon)).filter(x => x.geo_lat != null && km(lat, lon, x.geo_lat, x.geo_long) <= reach);
      if (!l.length && sea === "far" && reach < RADIO_FAR_KM) { reach = RADIO_FAR_KM; l = (await farOf(lat, lon)).filter(x => x.geo_lat != null && km(lat, lon, x.geo_lat, x.geo_long) <= reach); }
      if (set.radio !== "local") return;
      const fade = Math.max(2, +set.rfade || 0);
      if (!l.length && sea === "ahead" && ahead) {
        if (now && heldAhead && now.geo_lat != null && km(lat, lon, now.geo_lat, now.geo_long) <= heldAhead) return; if (performance.now() - triedAhead < 5000) return; triedAhead = performance.now();
        for (let d = 300; d <= 6000; d += 300) {                // the first place on along the orbit with a station in range
          const q = ahead(d); if (!q) break; const r = range(), l2 = (await cellOf(q[1], q[0])).filter(x => x.geo_lat != null && km(q[1], q[0], x.geo_lat, x.geo_long) <= r); if (set.radio !== "local") return;
          if (l2.length) { const x = pick(l2); if (x && x.stationuuid !== now?.stationuuid) { since = performance.now(); seq++; play(x, fade, !now); } const y = x || now; heldAhead = y?.geo_lat != null ? km(lat, lon, y.geo_lat, y.geo_long) + r : 0; return; }
        }
      }
      if (l.length) heldAhead = 0;
      if (!l.length) { if (now && sea !== "keep") silence(fade); else if (!now && why !== "none") { why = "none"; show(); } return; }
      const inRange = now && now.geo_lat != null && !skip.has(now.stationuuid) && km(lat, lon, now.geo_lat, now.geo_long) <= reach;
      if (now && !blocked && (every ? performance.now() - since < every * 1000 : inRange)) return;
      const x = pick(l); since = performance.now(); if (!x || x.stationuuid === now?.stationuuid) return;
      seq++; play(x, fade, !now);
    } catch { /* no radio then */ } finally { busy = false; }
  }
  function stop() { seq++; drop(); for (const f of fading) { clearInterval(f.timer); if (f.old) quiet(f.old); } fading = []; if (audio) quiet(audio); now = null; why = ""; live = false; blocked = false; show(); drawHistory(); }
  const api = {
    onstation: null,             // the gallery puts the station on the map
    session: "off",              // the radio chosen since the page was opened
    use(s2) { set = s2; drawHistory(); if (set.radio === "off") return stop(); live = true; if (audio) audio.volume = vol(); if (set.radio === "one" && set.station) get(`stations/byuuid/${encodeURIComponent(set.station)}`).then(l => { if (set.radio === "one" && l[0] && playable(l[0])) play(l[0]); }).catch(() => {}); else if (set.radio === "local") { now = null; } show(); },
    at, prepare, ground, stop, show, drawHistory, label, search: q => get(`stations/search?name=${encodeURIComponent(q)}&is_https=true&hidebroken=true&order=clickcount&reverse=true&limit=20`).then(l => l.filter(playable)),
    toggle() { if (!audio || !now) return; if (blocked || audio.paused) play(now); else { audio.pause(); paused = true; show(); } },
    volume(v) { set.rvol = v; if (audio && !fading.length) audio.volume = v; },
    clear() { try { localStorage.removeItem("hypso.radioLog"); } catch { /* */ } drawHistory(); },
    info: () => ({ playing: !!audio && !audio.paused, src: audio?.src || "", time: audio?.currentTime || 0, volume: audio?.volume ?? 0, fading: fading.length, out: fading.filter(f => f.old).map(f => +f.old.volume.toFixed(2)), station: now ? label(now) : "" }),   // for tests
  };
  return api;
})();
export let satFlying = () => false;                /* true while a gallery flies in satellite view, which has its own keys */
state.gallery = null;                         // the running show, stopped on leaving
// the gallery of the explorer, on its map or as pictures
export function slideView({ map, overlay, dataset, stage, list: captures, onSlide, product }) {
  const set = { order: "new", view: "globe", speed: 5, move: "1", many: "1", keep: "0", labels: "follow", product: "l1c", angle: "0", look: "north", orbit: "12", zoom: "0", odir: "cw", tilt: "fixed", fade: "0", hop: "2", cap: "full", swing: "14", lines: "all", strack: "history", salt: "540", sinc: "97.5", snode: "23", su: "60", ssun: "noon", snight: "1", ssunsky: "1", satv: "10", srchg: "60", srsea: "fade", rrange: "300", satdir: "ahead", satmost: "10", satgap: "1", ssweep: "1", scraft: "auto", ssize: "m", sreveal: "1", sslow: "800", safter: "3", sskip: "fast", sfin: "normal", sfout: "normal", radio: "off", rvol: 0.6, rfade: "3", nowPlaying: true, radioPin: false, station: null, stationName: "", ...read("gallery", {}) }; set.radio = radio.session; /* the radio is off on each visit until it is chosen in the settings (a click, so the browser lets it play); kept while the page is open */ if (set.v !== 2) { set.labels = "land"; set.v = 2; } if (!GLINES.some(a => a[0] === set.lines)) set.lines = "all"; if (!CAPS.some(a => a[0] === set.cap)) set.cap = "full"; if (!HOPS.some(a => a[0] === set.hop)) set.hop = "2"; if (!FADES.some(a => a[0] === set.fade)) set.fade = "0"; if (!ODIRS.some(a => a[0] === set.odir)) set.odir = "cw"; if (!TILTS.some(a => a[0] === set.tilt)) set.tilt = "fixed"; if (!SWINGS.some(a => a[0] === set.swing)) set.swing = "14"; if (!ORBITS.some(a => a[0] === set.orbit)) set.orbit = "12"; if (!ZOOMS.some(a => a[0] === set.zoom)) set.zoom = "0"; if (!ANGLES.some(a => a[0] === set.angle)) set.angle = "0"; if (!LOOKS.some(a => a[0] === set.look)) set.look = "north"; if (!MANY.some(m => m[0] === set.many)) set.many = "1"; if (!MOVES.some(m => m[0] === set.move)) set.move = "1"; if (!ORDERS.some(o => o[0] === set.order)) set.order = "new"; if (set.view === "flat" || !VIEWS.some(v => v[0] === set.view)) set.view = "globe"; if (!(Number.isFinite(set.speed) && set.speed >= 0 && set.speed <= 3600)) set.speed = 5;   // any whole number of seconds (Custom), 0: until Next
  const opts = (l, now) => l.map(([k, t]) => `<option value="${k}" ${k === now ? "selected" : ""}>${t}</option>`).join(""), has = hasPicture, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (set.look === "sat") set.look = "north";   // the satellite view was a look of the gallery; now a view of its own
  let satMode = false;                         // the satellite view (the same stage, another view)
  function liveLock() {                        // flying with HYPSO now goes in real time: no faster, slower, skipping or rewinding
    const live = satMode && set.strack === "live", why = live ? "Off while flying with HYPSO-2 in real time" : "";
    for (const b of [...["gprev", "grw", "gff", "gnext", "gsatv"].map(id => document.getElementById(id)), ...document.querySelectorAll("[data-fs=gprev], [data-fs=grw], [data-fs=gff], [data-fs=gnext]")]) if (b) { b.disabled = live; b.classList.toggle("livelocked", live); if (live) b.dataset.title ??= b.title, b.title = why; else if (b.dataset.title != null) { b.title = b.dataset.title; delete b.dataset.title; } }
    const g = document.getElementById("glive"); if (g) g.setAttribute("aria-pressed", String(live));
  }
  const keepSet = () => { try { localStorage.setItem("hypso.gallery", JSON.stringify(set)); } catch { /* */ } };
  const src = c => pictureUrl(c, set.product, dataset, set.view !== "swath");
  let on = false, every = [], all = [], list = [], groups = [], at = 0, timer = null, playing = !calm, shown = 0, before = null, moving = false, orbited = false, moved = [];
  const bearingFor = c => set.look === "north" ? 0 : (sunAzimuth(c.ms, c.lat, c.lon) + (set.look === "tosun" ? 0 : 180)) % 360;   // MapLibre's bearing: the way the view faces
  // the camera, when it moves by itself (orbit, or the angle swinging): one loop for the turning, the swinging and the flights between
  // captures, so that the turning never stops or jumps; the flight eases only the place and the zoom, out and in on long ones
  const drv = { on: false, last: 0, bearing: 0, flight: null, hold: null, swing0: 0, sign: 1, stay0: 0, dir: 0 };   // dir: the sweep at this capture, +1 up, -1 down
  const driven = () => onMap() && !calm && !satMode && (set.look === "orbit" || set.tilt !== "fixed");
  const rate = () => set.look === "orbit" && playing ? +set.orbit * drv.sign : 0;   // drv.sign: +1 clockwise, -1 anticlockwise, in between while it turns round
  const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2, turn = (a, b) => ((b - a) % 360 + 540) % 360 - 180;
  function camFrame(now) {
    if (!drv.on) return; const dt = Math.min(.1, (now - drv.last) / 1000); drv.last = now; let center = drv.hold?.center, zoom = drv.hold?.zoom, f = drv.flight;
    if (set.look === "orbit") drv.bearing += rate() * dt;
    if (f) {
      const t = Math.min(1, (now - f.t0) / f.dur), e = ease(t), dl = turn(f.from.center[0], f.to.center[0]);
      center = [f.from.center[0] + dl * e, f.from.center[1] + (f.to.center[1] - f.from.center[1]) * e];
      zoom = t < .5 ? f.from.zoom + (f.mid - f.from.zoom) * ease(t * 2) : f.mid + (f.to.zoom - f.mid) * ease(t * 2 - 1);
      if (set.look !== "orbit") drv.bearing = f.from.bearing + turn(f.from.bearing, f.to.bearing) * e;
      drv.sign = f.fromSign + (f.toSign - f.fromSign) * e;   // alternating: slows, stops and turns the other way during the flight
      if (t >= 1) { drv.flight = null; drv.hold = { center: f.to.center, zoom: f.to.zoom }; drv.stay0 = now; drv.dir = -(drv.dir || -1); f.done(); }
    }
    const base = +set.angle, sweep = () => { const d = drv.dir || 1; if (drv.flight) return base + 12 * d; const p = Math.min(1, (now - drv.stay0) / (1000 * (+set.speed || 30))); return base + 12 * d * (2 * ease(p) - 1); };   // sweep: from one side to the other over the stay, the next capture back again
    const pitch = Math.max(0, Math.min(60, set.tilt === "swing" ? base + 12 * Math.sin((now - drv.swing0) / 1000 * 2 * Math.PI / +set.swing) : set.tilt === "sweep" ? sweep() : base));
    if (center) map.jumpTo({ center, zoom, bearing: drv.bearing, pitch });
    if (!drv.flight && !playing) { drv.on = false; return; }      // paused: the camera stays where it is
    requestAnimationFrame(camFrame);
  }
  const drive = () => { if (drv.on) return; drv.on = true; drv.last = performance.now(); if (!drv.swing0) drv.swing0 = drv.last; if (!drv.stay0) { drv.stay0 = drv.last; drv.dir = drv.dir || 1; } requestAnimationFrame(camFrame); };
  const stopDriving = () => { drv.on = false; drv.flight = null; };
  const peak = (a, b, za, zb) => {             // the zoom at the highest point of a move: set.hop levels out, or high enough to see both
    const d = Math.hypot(turn(a[0], b[0]) * Math.cos(b[1] * Math.PI / 180), b[1] - a[1]), low = Math.min(za, zb), fit = Math.log2(360 / Math.max(d * 2.2, 1e-6));
    return Math.max(1, set.hop === "fit" ? Math.min(low, fit) : Math.max(low - +set.hop, Math.min(low, fit)));
  };
  const onMap = () => set.view === "globe", live = n => on && n === shown && document.body.contains(stage), bar = $(".gbar i", stage);
  function gather() {
    every = captures().filter(c => c.processed && c.hasImages); all = every.filter(c => has(c, set.product));
    $("#product").innerHTML = productOptions(set.product, every);
    $("#gnone").hidden = !!all.length; $(".gcap", stage).hidden = !all.length; if (!all.length) { labelled = []; labels.innerHTML = ""; grid.hidden = true; groups = []; list = []; $("#gcount").textContent = ""; $("#gpic").hidden = true; clearTimeout(timer); overlay.set({ chosen: null }); }
  }
  // always on to the nearest one not shown yet (distance on the sphere; at the same place the next in time)
  function nearest(start) {
    const P = c => { const a = c.lat * Math.PI / 180, o = c.lon * Math.PI / 180; return [Math.cos(a) * Math.cos(o), Math.cos(a) * Math.sin(o), Math.sin(a)]; }, rest = all.filter(c => c !== start && c.lon != null).map(c => [c, P(c)]), out = start ? [start] : [];
    let here = start && start.lon != null ? P(start) : rest[0]?.[1], t = start?.ms ?? 0;
    while (rest.length) { let best = 0, d0 = Infinity; rest.forEach(([c, v], i) => { const d = Math.round(1e6 * (1 - v[0] * here[0] - v[1] * here[1] - v[2] * here[2])) + Math.min(0.99, Math.abs(c.ms - t) / 1e13); if (d < d0) { d0 = d; best = i; } }); const [[c, v]] = rest.splice(best, 1); out.push(c); here = v; t = c.ms; }
    return out;
  }
  const clear = fpClear;
  const apart = (a, b) => { const r = Math.PI / 180, x = Math.sin((b.lat - a.lat) * r / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin((b.lon - a.lon) * r / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(x))); };
  // several at once: each with its nearest ones that are not shown yet, not too far away; or all of about the same place
  function group() {
    if (set.many === "1" || !onMap()) return list.map(c => [c]);
    const left = new Set(list), out = [], far = set.many === "place" ? 60 : GROUP_KM, most = set.many === "place" ? GROUP_MAX : +set.many;
    for (const c of list) { if (!left.has(c)) continue; left.delete(c); if (c.lon == null) { out.push([c]); continue; } const near = []; for (const [d, x] of [...left].filter(x => x.lon != null).map(x => [apart(c, x), x]).filter(x => x[0] < far).sort((a, b) => a[0] - b[0])) { if (near.length >= most - 1) break; if (set.many === "place" || (d >= 60 && clear(c, x) && near.every(y => apart(x, y) >= 60 && clear(x, y)))) near.push(x); } near.forEach(x => left.delete(x)); out.push([c, ...near]); }
    return out;
  }
  const current = () => groups[at]?.[0];
  const arrange = first => {
    const now = first || current(), by = (a, b) => set.order === "new" ? b.ms - a.ms : set.order === "old" ? a.ms - b.ms : place(a).localeCompare(place(b)) || b.ms - a.ms;
    list = set.order === "random" ? shuffled(all) : set.order === "near" ? nearest(all.includes(now) ? now : [...all].sort((a, b) => b.ms - a.ms)[0]) : [...all].sort(by);
    const i = list.indexOf(now); if (set.order === "random" && i > 0) { list.splice(i, 1); list.unshift(now); }
    groups = group(); at = Math.max(0, groups.findIndex(g => g.includes(now)));
  };
  // labels at the sides of the map, with a line to each capture; they follow the map
  const labels = $(".slabels", stage), grid = $(".sgrid", stage); let labelled = [], frame = 0;
  function drawLabels() {
    if (labelled.length < 2 || !onMap() || !on) { labels.innerHTML = ""; return; }
    const W = stage.clientWidth, H = stage.clientHeight, top = 70, bottom = H - 150, w = W < 700 ? 150 : 250, pts = labelled.map(c => ({ c, p: map.project([c.lon, c.lat]) })).sort((a, b) => a.p.x - b.p.x), half = Math.ceil(pts.length / 2);
    const side = (l, left) => l.sort((a, b) => a.p.y - b.p.y).map((q, k) => { const room = (bottom - top) / l.length; return { ...q, x: left ? 14 : W - w - 14, y: Math.max(top, Math.min(bottom - 64, top + room * k + room / 2 - 30)), left }; });
    const spots = [...side(pts.slice(0, half), true), ...side(pts.slice(half), false)];
    labels.innerHTML = `<svg width="${W}" height="${H}" aria-hidden="true">${spots.map(q => `<line x1="${q.left ? q.x + w : q.x}" y1="${q.y + 24}" x2="${q.p.x}" y2="${q.p.y}"/><circle cx="${q.p.x}" cy="${q.p.y}" r="5"/>`).join("")}</svg>${spots.map(q => `<a class="slabel" style="left:${q.x}px;top:${q.y}px;width:${w}px" href="#/captures/${encodeURIComponent(q.c.name)}"><b>${esc(place(q.c))}</b><span>${esc(stamp(q.c).slice(0, 16))}</span></a>`).join("")}`;
  }
  map.on("move", () => { if (on && labelled.length > 1 && !frame) frame = requestAnimationFrame(() => { frame = 0; drawLabels(); }); });   // at most once a frame, and never put off: the map moves every frame while it flies
  function captionMany(g) {
    const days = g.map(c => c.ms).sort((a, b) => a - b), d = t => new Date(t).toISOString().slice(0, 10), names = uniq(g, c => [place(c)]);
    $("#gtitle").innerHTML = `${esc(names.length === 1 ? names[0] : `${g.length} captures`)}<span class="when">${d(days[0]) === d(days.at(-1)) ? d(days[0]) : `${d(days[0])} to ${d(days.at(-1))}`}</span>`; $("#gsub").textContent = names.length === 1 ? `${g.length} captures` : names.join(" | "); $("#gtags").innerHTML = ""; $("#gcount").textContent = set.order === "random" ? "" : `${at + 1} of ${groups.length}`; onSlide(g[0]);
  }
  function caption(c) { $("#gtitle").innerHTML = `<a href="#/captures/${encodeURIComponent(c.name)}">${heading(c)}</a>`; $("#gsub").textContent = [c.name, c.satellite, latlon(c), state.facts[c.name] ? `water ${percent(factOf(c, "clear_water"))}` : ""].filter(Boolean).join(" | "); $("#gtags").innerHTML = tags(c) + variantBadge(c, set.product) + favButton(c); $("#gcount").textContent = set.order === "random" ? "" : `${at + 1} of ${groups.length}`; onSlide(c); }
  const still = () => { clearTimeout(timer); bar.style.transition = "none"; bar.style.width = "0"; };
  /* Satellite view: the camera at the satellite's height (the zoom that height gives, farther when off nadir), looking
     down or leaning ahead or to the side. Two tracks:
     - over each capture: along the capture's own track (the long axis of its outline, southward as HYPSO's daytime
       passes), from before it to after it, at the real ground speed or a multiple; then on to the next capture;
     - custom orbit: a circular orbit from elements set here (height, inclination, longitude of the ascending node, start),
       the Earth turning under it, without end.
     The capture under the centre of the view is lit and captioned as it goes by, and the local radio follows it. */
  const MU = 398600.4418, RE = 6371, OMEGA_E = 7.2921159e-5, D2R = Math.PI / 180, SLEW = 6;   // SLEW: degrees ahead at the start of a scan, back at its end
  const slewKm = () => satKm() * Math.tan(SLEW * D2R);
  // the satellite's clock: custom orbit from when it started (now), a pass at the capture's own time (over its middle)
  let satEpoch = Date.now();
  const satTime = me => me?.live ? me.T0 + me.sim * 1000 : me?.hist ? me.T + me.sim * 1000 : me?.orbit ? satEpoch + me.sim * 1000 : me?.lit?.time && me.p ? Date.parse(me.lit.time) + (trackOf(me.lit)?.alongOf(me.p) || 0) / groundSpeed() * 1000 : Date.now();
  // night side and sun as chosen for the satellite view, at its time; back to the map's own choices when it ends
  function satSky(on) {
    if (on) { map.nightForce = set.snight !== "0"; map.sunForce = set.ssunsky !== "0"; map.nightAt = () => satTime(sat); }
    else { map.nightForce = map.sunForce = undefined; map.nightAt = null; }
    showNight(map);
  }
  // the sun seen from the satellite, in the ground frame (x east, y south, z up) at the point below it; null in the Earth's shadow
  function satSun(me) {
    const sun = sunAt(satTime(me)), a = sun.lat * D2R, b = sun.lon * D2R, v = [Math.cos(a) * Math.cos(b), Math.cos(a) * Math.sin(b), Math.sin(a)], la = me.p[1] * D2R, lo = me.p[0] * D2R;
    const E = -Math.sin(lo) * v[0] + Math.cos(lo) * v[1], N = -Math.sin(la) * Math.cos(lo) * v[0] - Math.sin(la) * Math.sin(lo) * v[1] + Math.cos(la) * v[2], U = Math.cos(la) * Math.cos(lo) * v[0] + Math.cos(la) * Math.sin(lo) * v[1] + Math.sin(la) * v[2];
    return U < 0 && Math.sqrt(1 - U * U) < RE / (RE + satKm()) ? null : [E, -N, U];
  }
  const dayAt = (c, ms) => sunHeight(sunAt(ms), c.lat, c.lon) > 5;   // HYPSO images by day: the sun at least 5° up
  let sat = null;
  const satKm = () => sat?.live && sat.alt ? sat.alt : Math.max(200, Math.min(2000, +set.salt || 540));   // flying with HYPSO now: its real height
  const groundSpeed = () => { const r = RE + satKm(); return Math.sqrt(MU / r) * RE / r; };   // km/s on the ground (about 7.06 at 540 km)
  const tracks = new Map();
  function trackOf(c) { if (!tracks.has(c.name)) tracks.set(c.name, trackOf0(c)); return tracks.get(c.name); }
  function trackOf0(c) {
    const g = state.footprints.get(c.name); if (!g) return null; const ring = (g.type === "MultiPolygon" ? g.coordinates[0] : g.coordinates)[0];
    const lat0 = c.lat ?? ring.reduce((a, p) => a + p[1], 0) / ring.length, lon0 = c.lon ?? ring.reduce((a, p) => a + p[0], 0) / ring.length, kx = 111.32 * Math.cos(lat0 * D2R), ky = 110.57;
    const pts = ring.map(([x, y]) => [turn(lon0, x) * kx, (y - lat0) * ky]), n = pts.length, mx = pts.reduce((a, p) => a + p[0], 0) / n, my = pts.reduce((a, p) => a + p[1], 0) / n;
    let sxx = 0, syy = 0, sxy = 0; for (const [x, y] of pts) { sxx += (x - mx) ** 2; syy += (y - my) ** 2; sxy += (x - mx) * (y - my); }
    const a = 0.5 * Math.atan2(2 * sxy, sxx - syy); let ex = Math.cos(a), ey = Math.sin(a); if (ey > 0) { ex = -ex; ey = -ey; }   /* the long axis, pointing south */
    const along = pts.map(([x, y]) => (x - mx) * ex + (y - my) * ey), half = (Math.max(...along) - Math.min(...along)) / 2 + 250;
    const across = pts.map(([x, y]) => -(x - mx) * ey + (y - my) * ex), a0 = Math.min(...along), a1 = Math.max(...along), c0 = Math.min(...across), c1 = Math.max(...across);
    const at = k => [lon0 + (mx + ex * k) / kx, lat0 + (my + ey * k) / ky], xy = (a, q) => [lon0 + (mx + ex * a - ey * q) / kx, lat0 + (my + ey * a + ex * q) / ky];
    // the line across it at the point's place along it (under the point, or beside it when taken off nadir), and how far to the side the point is
    const aim = ([lon, lat]) => { const x = turn(lon0, lon) * kx - mx, y = (lat - lat0) * ky - my, a = x * ex + y * ey, q = -x * ey + y * ex; return a < a0 || a > a1 ? null : { line: [xy(a, c0), xy(a, c1)], mid: xy(a, (c0 + c1) / 2), side: q < c0 ? c0 - q : q > c1 ? q - c1 : 0 }; };
    const sweep = p => aim(p)?.line || null;
    // the scan, from the satellite at a (along the track, going the way dir), as HYPSO takes it: a slew manoeuvre. It begins slightly before
    // the satellite reaches the start of the capture, looking a little ahead (SLEW°), pitches back as it flies over, and ends slightly after
    // the end, looking a little back; so the scan line goes over the capture somewhat slower than the satellite moves. k: 0 to 1 while scanning
    const scanAt = (a, dir) => { const L = a1 - a0, A = slewKm(), u = dir > 0 ? a - a0 : a1 - a, k = (u + A) / (L + 2 * A); return { k, u, s: (dir > 0 ? a0 : a1) + (dir > 0 ? 1 : -1) * L * Math.max(0, Math.min(1, k)) }; };
    const alongOf = ([lon, lat]) => (turn(lon0, lon) * kx - mx) * ex + ((lat - lat0) * ky - my) * ey, sideOf = ([lon, lat]) => { const q = -(turn(lon0, lon) * kx - mx) * ey + ((lat - lat0) * ky - my) * ex; return q < c0 ? c0 - q : q > c1 ? q - c1 : 0; };
    return { from: at(-half), to: at(half), km: 2 * half, heading: (Math.atan2(ex, ey) / D2R + 360) % 360, sweep, aim, a0, a1, c0, c1, xy, alongOf, sideOf, lineAt: a => [xy(a, c0), xy(a, c1)], midAt: a => xy(a, (c0 + c1) / 2), scanAt };
  }
  // turning the view while flying: drag with the right mouse button (or Ctrl), two fingers, or A D (turn), W S (tilt), C (back)
  const look = { b: 0, p: 0, z: 0, baseB: 0, baseP: 0, baseZ: 0, maxP: null };   // the view as the user set it: turned, tilted, zoomed (from the satellite)
  let satDir = 1;                              // 1: forward; -1: rewinding (backwards along the orbit or the pass)
  const satJump = cam => { look.baseB = cam.bearing; look.baseP = cam.pitch; look.baseZ = cam.zoom; map.jumpTo({ ...cam, bearing: cam.bearing + look.b, pitch: Math.max(0, Math.min(85, cam.pitch + look.p)), zoom: Math.max(0, Math.min(18, cam.zoom + look.z)) }); };
  // satellite view: one finger or the left button turns and tilts the view, the wheel, two fingers and + − zoom from the satellite
  // (done here: the map's own animated zoom and panning would fight the camera that is set every frame)
  const zoomBy = dz => { look.z = Math.max(-8, Math.min(3, look.z + dz)); };
  if (!map.satDrag) {
    map.satDrag = true; let d = null; const pts = new Map(), span = () => { const [a, b] = [...pts.values()]; return Math.hypot(a.x - b.x, a.y - b.y); };
    const box = map.getCanvasContainer();
    box.addEventListener("pointerdown", e => { if (!sat || e.button !== 0 || e.ctrlKey || e.metaKey) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY }); d = pts.size === 1 ? { x: e.clientX, y: e.clientY, id: e.pointerId } : null; if (pts.size === 2) pts.span = span(); });
    window.addEventListener("pointermove", e => {
      if (!sat || !pts.has(e.pointerId)) return; pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (pts.size === 2) { const now = span(); if (pts.span > 20 && now > 20) zoomBy(Math.log2(now / pts.span)); pts.span = now; return; }   // two fingers apart: in
      if (!d || e.pointerId !== d.id) return; look.b -= (e.clientX - d.x) * 0.3; look.p = Math.max(-85, Math.min(85, look.p + (d.y - e.clientY) * 0.25)); d.x = e.clientX; d.y = e.clientY;
    });
    for (const ev of ["pointerup", "pointercancel"]) window.addEventListener(ev, e => { pts.delete(e.pointerId); if (d?.id === e.pointerId || pts.size !== 1) d = null; });
    box.addEventListener("wheel", e => { if (!sat) return; e.preventDefault(); e.stopPropagation(); zoomBy(-e.deltaY * (e.deltaMode === 1 ? 0.05 : 0.002)); }, { passive: false, capture: true });
    map.getContainer().addEventListener("click", e => { const z = sat && e.target.closest(".maplibregl-ctrl-zoom-in, .maplibregl-ctrl-zoom-out"); if (!z) return; e.preventDefault(); e.stopPropagation(); zoomBy(z.matches(".maplibregl-ctrl-zoom-in") ? 0.5 : -0.5); }, true);
  }
  if (!map.satTurn) { map.satTurn = true; const turned = e => { if (!e.originalEvent || !sat) return; look.b = map.getBearing() - look.baseB; look.p = map.getPitch() - look.baseP; }; map.on("rotate", turned); map.on("pitch", turned);
  }
  function satCamera(center, heading) {
    const off = +set.angle, H = map.getContainer().clientHeight || 600;
    const zoom = Math.log2(78271.52 * Math.cos(center[1] * D2R) * (H / 2) / (satKm() / Math.cos(off * D2R) * 1000 * Math.tan(D2R * 36.87 / 2)));
    return { center, zoom: Math.max(1, Math.min(14, zoom)), bearing: ((heading + (set.satdir === "side" ? 90 : 0)) % 360 + 360) % 360, pitch: Math.min(60, off) };
  }
  // pictures in satellite view: full near the centre, fading out toward the edge of the view (ahead: in, behind: out)
  const SATBAND = { sharp: [1.1, 1.35, 250], normal: [0.8, 1.7, 500], soft: [0.45, 2.1, 900], vsoft: [0.15, 2.6, 1500] };   // full within, gone beyond (half-widths), transition ms
  const black = $(".satblack", stage) || document.createElement("div");
  const satHalf = () => satKm() * Math.tan(D2R * 36.87 / 2) / Math.cos((+set.angle || 0) * D2R);   // half the height of the view on the ground, km
  const satFade = (on, orbit) => {
    if (!on) { black.classList.remove("on"); satModel(null); revealOff(); satSky(false); look.b = look.p = look.z = 0; if (look.maxP != null) { map.setMaxPitch(look.maxP); look.maxP = null; if (look.pan) { if (look.pan[0]) map.dragPan.enable(); if (look.pan[1]) map.scrollZoom.enable(); if (look.pan[2]) map.touchZoomRotate.enable(); } } if (map.getSource("satsweep")) map.getSource("satsweep").setData({ type: "FeatureCollection", features: [] }); if (overlay.sat) { overlay.sat = null; overlay.fade = calm ? 0 : +set.fade; overlay.set({}); } return; }
    if (look.maxP == null) { look.maxP = map.getMaxPitch(); map.setMaxPitch(85); look.pan = [map.dragPan.isEnabled(), map.scrollZoom.isEnabled(), map.touchZoomRotate.isEnabled()]; map.dragPan.disable(); map.scrollZoom.disable(); map.touchZoomRotate.disable(); }   // turned up to the horizon; dragging turns the view instead of moving the map
    satSky(true); const fin = SATBAND[set.sfin] || SATBAND.normal, fout = SATBAND[set.sfout] || SATBAND.normal;
    overlay.fade = orbit ? SCAN_FADE : Math.max(fin[2], fout[2]); overlay.satMost = +set.satmost || 10; overlay.satGap = set.satgap !== "0";
    overlay.sat = c => {                       // full within the first distance (in half-widths of the view), nothing beyond the second; ahead and behind apart
      if (c === overlay.chosen && reveal.on) return 0.12;   // revealed by the scan: a ghost of the rest
      if (sat?.orbit) return c === overlay.chosen ? 1 : 0;   // custom orbit: the capture scanned, alone
      if (c.lat == null) return 0; const ctr = map.getCenter(), w = satHalf(), d = apart(c, { lat: ctr.lat, lon: ctr.lng });
      const hd = (sat?.hd ?? map.getBearing()) * D2R, dx = turn(ctr.lng, c.lon) * 111.32 * Math.cos(ctr.lat * D2R), dy = (c.lat - ctr.lat) * 110.57, [a, b] = dx * Math.sin(hd) + dy * Math.cos(hd) >= 0 ? fin : fout;
      const k = Math.max(0, Math.min(1, (b * w - d) / ((b - a) * w))); return c === overlay.chosen && sat?.swept ? Math.max(k, 0.95) : k;
    };
  };
  // the swath line: across the capture shown, under the satellite, while over it (as the push broom sweeps)
  function satSweep(me) {
    drawNight(map);
    const t = me?.lit ? trackOf(me.lit) : null; let aim = me?.orbit ? me.aimNow : null;
    if (me && !me.orbit && !me.live) {        // a pass: looking back to the start of the capture once it is passed, then the scan over it
      me.scanS = null; const S = t && me.p && t.sideOf(me.p) < scanReach(me.p[1]) ? t.scanAt(t.alongOf(me.p), (me.dirA || 1) * satDir) : null;
      if (S && S.k >= -0.12 && S.k <= 1) aim = { line: S.k >= 0 ? t.lineAt(S.s) : null, mid: t.midAt(S.s) };
      if (S && S.k >= 0) me.scanS = S.s;   /* kept whole once scanned */
    }
    satReveal(me);
    const drawn = satModel(me, aim) === "drawn", line = set.ssweep !== "0" && aim?.line && !drawn ? aim.line : null;   // on the map only when the model does not draw it
    if (me) me.swept = set.ssweep !== "0" && !!aim?.line;
    if (!map.getSource("satsweep")) { if (!line) return; map.addSource("satsweep", { type: "geojson", data: { type: "FeatureCollection", features: [] } }); map.addLayer({ id: "satsweep-glow", type: "line", source: "satsweep", paint: { "line-color": "#7fe7ff", "line-width": 10, "line-opacity": 0.35, "line-blur": 6 } }); map.addLayer({ id: "satsweep", type: "line", source: "satsweep", paint: { "line-color": "#e8fbff", "line-width": 2.5 } }); }
    if (me) me.swept = set.ssweep !== "0" && !!aim?.line;   // sweeping: the picture stays bright
    if (!line && !me?.mapLine) return; if (me) me.mapLine = !!line;
    map.getSource("satsweep").setData({ type: "FeatureCollection", features: line ? [{ type: "Feature", properties: {}, geometry: { type: "LineString", coordinates: line } }] : [] });
  }
  // the satellite (HYPSO-2, a 6U cubesat with two solar wings), drawn in 3D over the point below it, turned toward the swath it takes
  const craft = $(".satwrap", stage), beam = $(".satbeam", stage), fov = $(".satwrap .fov", stage);
  const SAT_LIFT = 110;                        // px
  function satModel(me, aim) {
    if (!craft) return; const show = me && me.p && set.scraft !== "0" && sat === me;
    if (show) { const one = set.scraft === "h1" || (set.scraft === "auto" && /1$/.test(me.lit?.satellite || "")); craft.classList.toggle("h1", one); }
    if (!show) { craft.hidden = true; beam.setAttribute("hidden", ""); return; }
    const box = map.getContainer(), W = box.clientWidth, H = box.clientHeight, dark = me.dark;
    // not to scale (34 cm would be far below a pixel): a symbol of the chosen size, smaller as one zooms out (to a small icon), drawn
    // SAT_LIFT above the point below it, or at its true height (540 km on this screen) once that is less
    const mult = { s: 0.5, m: 0.75, l: 1.15 }[set.ssize] || 0.75, zk = mult * Math.max(0.03, Math.min(2.5, 2 ** look.z));   /* far out: down to a speck */
    const trueLift = satKm() * (H / (2 * satHalf())) * 2 ** look.z, lift = Math.min(SAT_LIFT * Math.min(1, zk / 0.75), trueLift);
    const below = dark ? { x: W / 2, y: H / 2 + lift } : map.project(me.p), pt = { x: below.x, y: below.y - lift };   // drawn above the point below it, so that its view to the swath is seen
    if (!(pt.x > -60 && pt.x < W + 60 && pt.y > -60 && pt.y < H + 60)) { craft.hidden = true; beam.setAttribute("hidden", ""); return; }
    const hd = me.hd ?? 0, h = satKm();
    let roll = 0, pitch = 0;
    if (aim) {                                 // how far off nadir it looks: across the track (roll) and along it (pitch)
      const dx = turn(me.p[0], aim.mid[0]) * 111.32 * Math.cos(me.p[1] * D2R), dy = (aim.mid[1] - me.p[1]) * 110.57, r = hd * D2R;
      const along = dx * Math.sin(r) + dy * Math.cos(r), cross = dx * Math.cos(r) - dy * Math.sin(r); roll = Math.atan2(cross, h) / D2R; pitch = Math.atan2(along, h) / D2R;
    }
    me.aimOff = aim ? Math.round(Math.hypot(roll, pitch)) : null;
    // the imager (the end without antennas) points at what it takes: the middle of the swath line, else straight down. Worked out on the
    // ground (x east, y south, z up, km), turned toward it gently, never jumping; then seen through the view as it is turned and tilted
    let ge = 0, gn = 0; if (aim && !dark) { ge = turn(me.p[0], aim.mid[0]) * 111.32 * Math.cos(me.p[1] * D2R); gn = (aim.mid[1] - me.p[1]) * 110.57; }
    // as seen: the model is drawn lift px over the point below it (not at its 540 km), so it is turned toward where the swath looks to be
    // from there, as high as lift is on the ground's scale; it then turns with the scan as one sees it (the info gives the true angle)
    const seen = (() => {                      // the point of the model's ground frame, at the depth of lift, seen where the target is on the screen
      if (dark || !aim) return null; const Pv = Math.min(80, map.getPitch() + 35), V = new DOMMatrix(`translate(${pt.x}px, ${pt.y}px) perspective(700px) scale3d(${zk}, ${zk}, ${zk}) rotateX(${Pv}deg) rotateZ(${-map.getBearing()}deg)`).scale3d(1.3);
      const q = map.project(aim.mid), z = -Math.max(20, lift / (1.3 * zk)), cx = V.m31 * z + V.m41, cy = V.m32 * z + V.m42, cw = V.m34 * z + V.m44;
      const a = V.m11 - q.x * V.m14, b = V.m21 - q.x * V.m24, c = q.x * cw - cx, d = V.m12 - q.y * V.m14, e = V.m22 - q.y * V.m24, f = q.y * cw - cy, det = a * e - b * d;
      return Math.abs(det) < 1e-9 ? null : [(c * e - b * f) / det, (a * f - c * d) / det, z];
    })();
    const kmpx = (() => { if (dark) return 1; const a = map.project(me.p), b = map.project([me.p[0] + 50 / (111.32 * Math.cos(me.p[1] * D2R)), me.p[1]]), d = Math.hypot(b.x - a.x, b.y - a.y); return d > 0.5 ? 50 / d : 1; })();
    let want = seen || [ge, -gn, -Math.max(1, lift * kmpx)], sun = null;
    if (!aim && !dark && (sun = satSun(me))) {   // not imaging, in sunlight: the cells (aft) face the sun, the imager as near straight down as that allows
      const d = [sun[0] * sun[2], sun[1] * sun[2], -1 + sun[2] * sun[2]], dl = Math.hypot(...d); if (dl > 0.2) want = d.map(v => v * h / dl); else sun = null;
    }
    const wl = Math.hypot(...want);
    const now = performance.now(), dt = Math.min(0.2, (now - (me.turnT || now)) / 1000); me.turnT = now;
    if (!me.dir) me.dir = want.map(v => v / wl);
    const tau = Math.max(0.02, 2 / ((+set.satv || 1) * (me.orbit ? me.boost || 1 : 1)));   // it turns in about 2 s of its own time
    if (me.dir) { const k = Math.min(1, dt / tau); me.dir = me.dir.map((v, i) => v + (want[i] / wl - v) * k); const l = Math.hypot(...me.dir); me.dir = me.dir.map(v => v / l); }
    const [nx, ny, nz] = me.dir, th = Math.acos(Math.max(-1, Math.min(1, -nz))) / D2R, ph = Math.atan2(-nx, ny) / D2R;   // (0,0,-1) turned to n: rotateZ(ph) rotateX(th)
    let spinTo = hd;                           // turned about its long axis: its fore side ahead, or its cells to the sun
    if (sun) { const cp = Math.cos(ph * D2R), sp = Math.sin(ph * D2R), ct = Math.cos(th * D2R), st = Math.sin(th * D2R), x = cp * sun[0] + sp * sun[1], y = -sp * sun[0] + cp * sun[1], qy = ct * y + st * sun[2]; spinTo = Math.atan2(-x, qy) / D2R + ph; }
    else if (aim?.line && !dark) {             // imaging: turned (yawed) so that its slit, across it from wing to wing, lies along the swath line
      const [L0, L1] = aim.line, w = [turn(L0[0], L1[0]) * 111.32 * Math.cos(me.p[1] * D2R), -(L1[1] - L0[1]) * 110.57, 0], wd = w[0] * nx + w[1] * ny, x0 = [w[0] - wd * nx, w[1] - wd * ny, -wd * nz];
      const cp = Math.cos(ph * D2R), sp = Math.sin(ph * D2R), ct = Math.cos(th * D2R), st = Math.sin(th * D2R), qx = cp * x0[0] + sp * x0[1], qy = ct * (-sp * x0[0] + cp * x0[1]) + st * x0[2];
      const yaw = Math.atan2(qy, qx) / D2R + ph, off = ((((yaw - hd) % 360) + 540) % 360) - 180; spinTo = Math.abs(off) > 90 ? yaw + 180 : yaw;   // of the two ways, the one nearer ahead
    }
    me.spinHd = me.spinHd == null ? spinTo : me.spinHd + ((((spinTo - me.spinHd) % 360) + 540) % 360 - 180) * Math.min(1, dt / tau);
    const rigid = aim?.line && !dark ? aim.line : null;   // the swath line on the ground, where its view meets it
    const B = map.getBearing(), P = Math.min(80, (dark ? 0 : map.getPitch()) + 35);   // the view: turned by the bearing, tilted (35° more, so that more than its top end shows)
    craft.hidden = false; craft.style.transform = `translate(${pt.x}px, ${pt.y}px) perspective(700px) scale3d(${zk}, ${zk}, ${zk}) rotateX(${P}deg) rotateZ(${-B}deg) rotateZ(${ph}deg) rotateX(${th}deg) rotateZ(${me.spinHd - ph}deg)`;
    const cb = Math.cos(-B * D2R), sb = Math.sin(-B * D2R), x1 = nx * cb - ny * sb, y1 = nx * sb + ny * cb, y2 = y1 * Math.cos(P * D2R) - nz * Math.sin(P * D2R);
    const lens = { x: pt.x + 35 * zk * x1, y: pt.y + 35 * zk * y2 };   // the imager's end (27 px from the middle, scaled 1.3), as seen
    // the view, part of the model: a flat fan out of the imager end along its slit, turning with it, reaching about as far as the ground
    if (fov) {
      fov.hidden = !rigid;
      if (rigid) {                             // in its slit plane, fixed to it: from the imager to the two ends of the swath line, each found where it
        // is seen in that plane (the plane x, z of the model, through its 3D transform: a screen point back to the plane is a 2 by 2 solve)
        const M = new DOMMatrix(craft.style.transform).scale3d(1.3), back = q => {
          const a = M.m11 - q.x * M.m14, b = M.m31 - q.x * M.m34, c = q.x * M.m44 - M.m41, d = M.m12 - q.y * M.m14, e = M.m32 - q.y * M.m34, f = q.y * M.m44 - M.m42, det = a * e - b * d;
          return Math.abs(det) < 1e-9 ? null : [(c * e - b * f) / det, (a * f - c * d) / det];
        };
        const ends = rigid.map(q => back(map.project(q))), ok = ends.every(v => v && -27 - v[1] > 4 && -27 - v[1] < 5000 && Math.abs(v[0]) < 5000);
        if (!ok) fov.hidden = true;
        else {                                 // the element: rotated into the plane, its top middle at the imager; the triangle cut out of it
          const half = Math.max(...ends.map(v => Math.abs(v[0]))) + 2, deep = Math.max(...ends.map(v => -27 - v[1])), pt2 = v => `${(v[0] + half).toFixed(1)}px ${(-27 - v[1]).toFixed(1)}px`;
          fov.style.setProperty("--fw", `${(2 * half).toFixed(1)}px`); fov.style.setProperty("--fl", `${deep.toFixed(1)}px`);
          fov.style.clipPath = `polygon(${half.toFixed(1)}px 0, ${pt2(ends[0])}, ${pt2(ends[1])})`;
        }
      }
    }
    // the swath line, drawn here on the screen with the model and its view in the same frame (a line on the map comes a frame or more late)
    const sw = rigid && set.ssweep !== "0" ? rigid.map(q => map.project(q)) : null;
    beam.toggleAttribute("hidden", !sw);
    if (sw) { const [fan, e1, e2] = beam.children; fan.setAttribute("points", ""); e2.setAttribute("x1", "0"); e2.setAttribute("y1", "0"); e2.setAttribute("x2", "0"); e2.setAttribute("y2", "0"); e1.classList.add("swath"); e1.setAttribute("x1", sw[0].x.toFixed(1)); e1.setAttribute("y1", sw[0].y.toFixed(1)); e1.setAttribute("x2", sw[1].x.toFixed(1)); e1.setAttribute("y2", sw[1].y.toFixed(1)); }
    return sw ? "drawn" : null;
  }
  // the picture revealed by the scan: drawn into a canvas up to the swath line, from the end the scan began at
  const reveal = { on: false, c: null, img: null, canvas: document.createElement("canvas"), off: null };
  function revealOff() {
    if (!reveal.on) return; reveal.on = false; if (!map.getLayer("satreveal")) return;
    map.setPaintProperty("satreveal", "raster-opacity", 0); clearTimeout(reveal.off);
    reveal.off = setTimeout(() => { if (!reveal.on) { reveal.canvas.getContext("2d").clearRect(0, 0, reveal.canvas.width, reveal.canvas.height); map.getSource("satreveal")?.pause?.(); reveal.c = null; } }, SCAN_FADE + 100);
  }
  function satReveal(me) {
    const c = me?.lit, t = c ? trackOf(c) : null;
    if (set.sreveal === "0" || !t || !c.map_corners || !me.p || me.live || (me.orbit && !me.scan)) return revealOff();
    const sg = me.dirA || 1, entry = me.orbit ? me.scan.entry : sg > 0 ? t.a0 : t.a1, a = me.orbit ? me.scan.s : me.scanS;   // up to the scan line; a pass goes along the capture's axis, from its a0 end
    if (reveal.c !== c) {
      reveal.c = c; reveal.img = new Image(); reveal.img.crossOrigin = "anonymous"; reveal.img.src = overlay.urlOf(c);
      const cv = reveal.canvas; cv.getContext("2d").clearRect(0, 0, cv.width, cv.height);
      if (!map.getSource("satreveal")) { cv.width = cv.height = 2; map.addSource("satreveal", { type: "canvas", canvas: cv, coordinates: c.map_corners, animate: true }); map.addLayer({ id: "satreveal", type: "raster", source: "satreveal", paint: { "raster-fade-duration": 0, "raster-opacity": 0, "raster-opacity-transition": { duration: SCAN_FADE, delay: 0 } } }, map.getLayer("satsweep-glow") ? "satsweep-glow" : undefined); }
      else map.getSource("satreveal").setCoordinates(c.map_corners);
    }
    const img = reveal.img; if (!img.complete || !img.naturalWidth) return;
    const cv = reveal.canvas, w = img.naturalWidth, h = img.naturalHeight; if (cv.width !== w || cv.height !== h) { cv.width = w; cv.height = h; }
    if (!reveal.on) { reveal.on = true; clearTimeout(reveal.off); map.getSource("satreveal").play?.(); map.setPaintProperty("satreveal", "raster-opacity", 1); overlay.set({}); }
    // the part already scanned: behind the swath line (perpendicular to the capture's track), as a shape on the ground, put into the
    // picture's pixels as the map lays it: straight in Mercator, in two triangles between its corners (top left, top right, bottom right, bottom left)
    const merc = ([lon, lat]) => [turn(c.map_corners[0][0], lon) * D2R, Math.log(Math.tan(Math.PI / 4 + Math.max(-85, Math.min(85, lat)) * D2R / 2))];
    const [TL, TR, BR, BL] = c.map_corners.map(merc), solve = (o, e1, e2, q) => { const a1 = e1[0] - o[0], b1 = e1[1] - o[1], a2 = e2[0] - o[0], b2 = e2[1] - o[1], d = a1 * b2 - a2 * b1, x = q[0] - o[0], y = q[1] - o[1]; return [(x * b2 - y * a2) / d, (a1 * y - b1 * x) / d]; };
    const pix = g => { const q = merc(g); let [u, v] = solve(TL, TR, BL, q); if (u + v > 1) { const [s1, r1] = solve(BR, BL, TR, q); u = 1 - s1; v = 1 - r1; } return [u * w, v * h]; };
    const exit = me.orbit ? me.scan.exit : sg > 0 ? t.a1 : t.a0, back = entry - Math.sign(exit - entry) * 400, wide = 400, done = a != null && Math.sign(exit - entry) * (a - entry) > 0;
    const g = cv.getContext("2d"); g.clearRect(0, 0, w, h);
    if (done) {
      const corners = [[a, t.c0 - wide], [a, t.c1 + wide], [back, t.c1 + wide], [back, t.c0 - wide]], edge = [];   // each side in small steps: straight on the ground, bent where the triangles meet
      for (let i = 0; i < 4; i++) { const [p, q] = [corners[i], corners[(i + 1) % 4]]; for (let k = 0; k < 24; k++) edge.push(t.xy(p[0] + (q[0] - p[0]) * k / 24, p[1] + (q[1] - p[1]) * k / 24)); }
      g.save(); g.beginPath(); edge.map(pix).forEach(([x, y], i) => i ? g.lineTo(x, y) : g.moveTo(x, y));
      g.closePath(); g.clip(); g.drawImage(img, 0, 0); g.restore();
    }
  }
  function satLine(coords) {
    if (!map.getSource("sattrack")) { map.addSource("sattrack", { type: "geojson", data: { type: "FeatureCollection", features: [] } }); map.addLayer({ id: "sattrack", type: "line", source: "sattrack", paint: { "line-color": "#ffffff", "line-width": 1.5, "line-opacity": 0.7, "line-dasharray": [2, 3] } }); }
    map.getSource("sattrack").setData({ type: "FeatureCollection", features: coords ? [{ type: "Feature", properties: {}, geometry: { type: "MultiLineString", coordinates: coords } }] : [] });
  }
  const satLL = ([lon, lat]) => `${Math.abs(lat).toFixed(1)}°${lat >= 0 ? "N" : "S"} ${Math.abs(((lon + 540) % 360) - 180).toFixed(1)}°${((lon + 540) % 360) - 180 >= 0 ? "E" : "W"}`;
  // the satellite now: where it is, how high and fast, which way; in the corner of Now playing
  function satInfo(me) {
    const box = $("#gsatinfo"); if (!box) return; if (!me) { box.hidden = true; return; }
    const r = RE + satKm(), period = 2 * Math.PI * Math.sqrt(r ** 3 / MU) / 60, hd = ((me.hd % 360) + 360) % 360, off = +set.angle || 0;
    const north = me.orbit ? me.up : hd < 90 || hd > 270, secs = Math.trunc(me.orbit || me.hist || me.live ? me.sim : me.run * +set.satv / 1000), ss = Math.abs(secs), tt = `T${secs < 0 ? "−" : "+"}${ss >= 3600 ? `${Math.floor(ss / 3600)} h ` : ""}${Math.floor(ss / 60) % 60} min${me.boost > 1.5 ? ` ${String(ss % 60).padStart(2, "0")} s` : ""}`;
    const rows = [`${me.live ? `${me.name}, its real orbit from ${new Date(me.T0).toISOString().slice(11, 16)} UTC (elements ${Math.round((me.T0 - Date.parse(me.tle.epoch)) / 36e5)} h old)` : me.orbit ? "Custom orbit" : me.hist ? `${me.lit?.satellite || "HYPSO"} taking this capture (orbit fitted to it)` : "Pass of this capture"} · ${north ? "ascending" : "descending"}`,
      me.live ? `${Math.round(me.alt)} km · ${groundSpeed().toFixed(2)} km/s · real time · heading ${Math.round(hd)}°` : `${satKm()} km · ${groundSpeed().toFixed(2)} km/s${me.boost > 1.5 ? ` (×${Math.round(+set.satv * me.boost)}, skipping ${satDir < 0 ? "back" : "ahead"})` : +set.satv !== 1 || satDir < 0 ? ` (×${satDir < 0 ? "−" : ""}${set.satv})` : ""}${satDir < 0 ? " · rewinding" : ""} · heading ${Math.round(hd)}°`,
      me.orbit || me.hist ? `Inclination ${(me.hist ? ssoInc() : +set.sinc).toFixed(1)}° · period ${period.toFixed(1)} min · ${tt}` : `Period ${period.toFixed(1)} min · ${tt}`,
      `Below: ${satLL(me.p)}${off ? ` · ${off}° off nadir${set.satdir === "side" ? " to the side" : " ahead"}` : " · nadir"}`];
    { const ms = satTime(me), sn = sunAt(ms), up = sunHeight(sn, me.p[1], me.p[0]), lt = (((12 + (((me.p[0] - sn.lon) % 360) + 540) % 360 / 15 - 12) % 24) + 24) % 24;
      rows.push(`${new Date(ms).toISOString().slice(0, 16).replace("T", " ")} UTC · local ${String(Math.floor(lt)).padStart(2, "0")}:${String(Math.floor(lt % 1 * 60)).padStart(2, "0")} · sun ${Math.round(up)}° ${up >= 0 ? "up" : "down"}${me.p && !satSun(me) ? " · in the Earth's shadow" : ""}`); }
    if (me.aimOff != null && me.lit) rows.push(`Imaging ${me.lit.name.split("_")[0]}: ${me.aimOff}° off nadir${me.scan ? me.scan.k < 0 ? " · coming up" : ` · ${Math.round(me.scan.k * 100)}% scanned` : ""}`);
    if (Math.abs(look.b) > 0.5 || Math.abs(look.p) > 0.5 || Math.abs(look.z) > 0.05) rows.push([Math.abs(look.b) > 0.5 || Math.abs(look.p) > 0.5 ? `View turned ${Math.round(((look.b % 360) + 540) % 360 - 180)}°, tilted ${look.p >= 0 ? "+" : ""}${Math.round(look.p)}°` : "", Math.abs(look.z) > 0.05 ? `zoomed ${look.z < 0 ? "out" : "in"} ${(2 ** Math.abs(look.z)).toFixed(1)}×` : ""].filter(Boolean).join(", ") + " (C: back)");
    const note = document.createElement("div"); note.className = "gsatnote"; note.textContent = me.live ? "Its real orbit from the latest elements (a few km off); the craft and the camera are not to scale" : "An animation for illustration only, not an accurate simulation of the satellite or its orbit";
    box.replaceChildren(...rows.map(t => { const d = document.createElement("div"); d.textContent = t; return d; }), note); box.hidden = false;
  }
  // custom orbit: one capture at a time, and only one the satellite scans completely. Taken up just before the satellite reaches it
  // (its picture fades in), the swath sweeps over all of it, then it fades out; only then the next one, which must still be ahead
  const SCAN_FADE = 1200, alongTrack = (a, b) => { const d = (((a - b) % 180) + 180) % 180; return Math.min(d, 180 - d) < 15; };
  // how far to the side a capture may be: 30° off nadir, and less than half the way to the track of the next orbit (that one is for it)
  const scanReach = lat => Math.min(satKm() * Math.tan(30 * D2R), 0.5 * 2 * Math.PI * Math.sqrt((RE + satKm()) ** 3 / MU) * OMEGA_E * RE * Math.cos(lat * D2R));
  function satScan(me, now, p2, speed) {
    const reach = scanReach(me.p[1]); let sc = me.scan;
    if (sc) {
      const t = trackOf(sc.c), S = t.scanAt(t.alongOf(me.p), sc.exit > sc.entry ? 1 : -1), k = S.k;
      if (k >= 1 || (k < 0 && k < (sc.k ?? k) - 0.02) || t.sideOf(me.p) > reach * 1.1) {   /* done, moving away from it, or out of reach */ me.scan = sc = null; me.nextAt = now + SCAN_FADE; me.holdUntil = now + (+set.safter || 0) * 1000; me.lit = null; me.aimNow = null; overlay.set({ chosen: null, group: [], trail: [] }); }
      else { sc.k = k; sc.s = k >= 0 ? S.s : null; me.aimNow = { line: k >= 0 ? t.lineAt(S.s) : null, mid: t.midAt(S.s) }; }
    }
    if (sc || now < (me.nextAt || 0)) return;
    const lead = Math.max(120, speed * (SCAN_FADE + 400) / 1000) + slewKm(); let best = null;   // km before it: room for the fading in and the look ahead   // km before it: room for the fading in
    for (const c of all) {
      if (c.lat == null || Math.abs(c.lat - me.p[1]) > 8 || !dayAt(c, satEpoch + me.sim * 1000)) continue; const t = trackOf(c); if (!t) continue;
      const a = t.alongOf(me.p), da = t.alongOf(p2) - a; if (Math.abs(da) < 1e-6) continue;
      const entry = da > 0 ? t.a0 : t.a1, exit = da > 0 ? t.a1 : t.a0, before = (entry - a) * Math.sign(da), side = t.sideOf(me.p);
      if (before < 0 || before > lead || side > reach || !alongTrack(t.heading, me.hd)) continue;
      const secs = 2 * (exit - a) / da, end = orbitAt(me.sim + secs * satDir); if (!(secs > 0) || t.sideOf(end) > reach) continue;   // in reach to its end too
      if (!best || side < best.side - 20 || (Math.abs(side - best.side) <= 20 && before < best.before)) best = { c, entry, exit, side, before };
    }
    if (!best) return;
    me.scan = { c: best.c, entry: best.entry, exit: best.exit, k: -1 }; me.lit = best.c;
    overlay.set({ chosen: best.c, group: [], trail: [] }); caption(best.c);
  }
  // the point d km on along the track, the way it flies (for the radio ahead): the custom orbit exactly, the others along a great circle
  function satAhead(me, d) {
    if (me.orbit) return orbitAt(me.sim + d / groundSpeed() * satDir);
    if (!me.p || me.hd == null) return null;
    const b = (me.hd + (satDir < 0 ? 180 : 0)) * D2R, dr = d / RE, la = me.p[1] * D2R, lo = me.p[0] * D2R;
    const la2 = Math.asin(Math.sin(la) * Math.cos(dr) + Math.cos(la) * Math.sin(dr) * Math.cos(b)), lo2 = lo + Math.atan2(Math.sin(b) * Math.sin(dr) * Math.cos(la), Math.cos(dr) - Math.sin(la) * Math.sin(la2));
    return [(lo2 / D2R + 540) % 360 - 180, la2 / D2R];
  }
  // what is under the centre: lit, captioned, and the radio near it
  function satLook(me, now, keep) {
    if (now - (me.seen || 0) < 200) return; me.seen = now; satInfo(me);
    const ctr = map.getCenter(), under = me.p || [ctr.lng, ctr.lat]; radio.ground(under[1], under[0], +set.srchg || 0, set.srsea, d => satAhead(me, d));   // the radio of the ground under the satellite
    overlay.set({});                           // the pictures fade with the distance from the centre
    if (me.hist || me.live) return;            // when they were taken: the capture being taken stays lit and captioned; with HYPSO now: satLive lights them
    if (me.orbit) {
      if (me.scan) return;
      $("#gtitle").textContent = `Over ${satLL([ctr.lng, ctr.lat])}`;
      $("#gsub").textContent = "No capture being taken"; $("#gtags").innerHTML = "";
      return;
    }
    const hits = capturesAt(all, ctr), hit = keep && hits.includes(keep) ? keep : hits.includes(me.lit) ? me.lit : hits[0];
    if (hit && hit !== me.lit) { me.lit = hit; me.radioAt = [ctr.lng, ctr.lat]; me.radioT = now; overlay.set({ chosen: hit, group: [], trail: [] }); caption(hit); }
  }
  function satPass(g, n) {
    const c = g[0], t = trackOf(c); if (!t) return groups.length > 1 && advance(1);
    stopDriving(); map.stop(); still(); $("#gpic").hidden = true; stage.classList.remove("picture"); grid.hidden = true; labelled = []; drawLabels();
    satFade(true); const me = sat = { n, lit: c, run: 0, last: 0, sv0: +set.satv || 1 }, v = groundSpeed() * +set.satv, dur = t.km / v * 1000;
    const pos = k => [t.from[0] + turn(t.from[0], t.to[0]) * k, t.from[1] + (t.to[1] - t.from[1]) * k];
    overlay.set({ chosen: c, group: [], trail: [] }); caption(c); satLine([[t.from, t.to]]);
    const startK = satDir < 0 ? 1 : 0, start = satCamera(pos(startK), t.heading), here = map.getCenter(), far = apart({ lat: here.lat, lon: here.lng }, { lat: start.center[1], lon: start.center[0] });
    const glide = set.strack === "glide" && far > 5 && Math.abs(map.getZoom() - satCamera([here.lng, here.lat], 0).zoom) < 0.3,   /* already at the satellite's height */ took = !glide && far > 30 ? 2600 * +set.move : 0;
    // gliding: from here to the start of the track, at the same height; at the ground speed when near, faster when far (at most ~6 s per move setting)
    const from = [here.lng, here.lat], trip = glide ? Math.min(far / v * 1000, Math.max(1500, 6000 * +set.move)) : 0, hd0 = map.getBearing() - (set.satdir === "side" ? 90 : 0);
    const toward = (() => { const a = from, b = start.center, y = Math.sin((b[0] - a[0]) * D2R) * Math.cos(b[1] * D2R), x = Math.cos(a[1] * D2R) * Math.sin(b[1] * D2R) - Math.sin(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.cos((b[0] - a[0]) * D2R); return Math.atan2(y, x) / D2R; })();
    const ease = x => x * x * (3 - 2 * x), turnTo = (a, b, k) => a + ((((b - a) % 360) + 540) % 360 - 180) * k;
    me.hd = hd0; me.tr = 0; me.k = startK;
    const frame = now => {
      if (sat !== me || !live(n)) return; const dt = playing ? (now - me.last) * (+set.satv || 1) / me.sv0 : 0; me.last = now; me.run = me.tr + me.k * dur;
      if (me.tr < trip) {                      // on the way: turn toward the capture, fly, turn onto its track near the end
        me.tr += dt; const k = Math.min(1, me.tr / trip), kk = ease(k); me.p = [from[0] + turn(from[0], start.center[0]) * kk, from[1] + (start.center[1] - from[1]) * kk];
        const want = k < 0.8 ? toward : turnTo(toward, t.heading, (k - 0.8) / 0.2); me.hd = turnTo(me.hd, want, Math.min(1, dt / 400));
        satJump(satCamera(me.p, me.hd)); satSweep(me); bar.style.width = "0"; satLook(me, now, null); requestAnimationFrame(frame); return;
      }
      me.k = Math.max(0, Math.min(1, me.k + satDir * dt / dur)); const k = me.k;
      me.p = pos(k); me.hd = turnTo(me.hd, t.heading, Math.min(1, dt / 300)); satJump(satCamera(me.p, me.hd)); satSweep(me); bar.style.width = `${(k * 100).toFixed(2)}%`; satLook(me, now, c);
      if (satDir > 0 ? k >= 1 : k <= 0) { sat = null; if (playing && groups.length > 1) advance(satDir); return; }
      requestAnimationFrame(frame);
    };
    const begin = () => { if (sat !== me || !live(n)) return; moving = false; me.last = performance.now(); bar.style.transition = "none"; bar.style.width = "0"; requestAnimationFrame(frame); };
    if (took) { moving = true; map.flyTo({ ...start, duration: took, curve: 1.5, minZoom: peak([here.lng, here.lat], start.center, map.getZoom(), start.zoom), essential: true }); let once = false; const end = () => { if (!once) { once = true; begin(); } }; map.once("moveend", end); setTimeout(end, took + 600); }
    else { if (!glide) map.jumpTo(start); begin(); }
  }
  // "When they were taken": each capture at its own time, on an orbit fitted through it: circular, at the height set, sun-synchronous
  // (the inclination for that height), through its middle at its time, going the way its outline lies (south or north). Then on to the
  // next capture in time, after a short fade to black, the clock jumped on
  const SSO_RATE = 2 * Math.PI / (365.2422 * 86400);
  const ssoInc = () => { const a = RE + satKm(), n = Math.sqrt(MU / a ** 3); return Math.acos(Math.max(-1, -SSO_RATE / (1.5 * n * 1.08263e-3 * (6378.137 / a) ** 2))) / D2R; };
  const courseOf = (a, b) => { const y = Math.sin((b[0] - a[0]) * D2R) * Math.cos(b[1] * D2R), x = Math.cos(a[1] * D2R) * Math.sin(b[1] * D2R) - Math.sin(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.cos((b[0] - a[0]) * D2R); return (Math.atan2(y, x) / D2R + 360) % 360; };
  function fitOrbit(c, north) {                // position at s seconds from the capture's time
    const i = ssoInc() * D2R, n = Math.sqrt(MU / (RE + satKm()) ** 3), q = Math.max(-1, Math.min(1, Math.sin(c.lat * D2R) / Math.sin(i))), u0 = north ? Math.asin(q) : Math.PI - Math.asin(q);
    const node0 = c.lon * D2R - Math.atan2(Math.sin(u0) * Math.cos(i), Math.cos(u0));
    return s => { const u = u0 + n * s, node = node0 - (OMEGA_E - SSO_RATE) * s, x = Math.cos(u), y = Math.sin(u) * Math.cos(i), z = Math.sin(u) * Math.sin(i); return [((Math.atan2(y, x) + node) / D2R + 540) % 360 - 180, Math.asin(z) / D2R]; };
  }
  function historyStep(d) {                    // the next capture in time (or the one before), round again at the ends
    const T = Date.parse(groups[at]?.[0]?.time) || 0, when = g => Date.parse(g[0].time) || 0; let best = -1;
    groups.forEach((g, i) => { const x = when(g); if ((d > 0 ? x > T : x < T) && (best < 0 || (d > 0 ? x < when(groups[best]) : x > when(groups[best])))) best = i; });
    if (best < 0) groups.forEach((g, i) => { if (best < 0 || (d > 0 ? when(g) < when(groups[best]) : when(g) > when(groups[best]))) best = i; });
    if (best >= 0) { at = best; show(); }
  }
  function satHistory(g, n) {
    const c = g[0], t = trackOf(c); if (!t || !c.time || c.lat == null) return groups.length > 1 && historyStep(satDir);
    stopDriving(); map.stop(); still(); $("#gpic").hidden = true; stage.classList.remove("picture"); grid.hidden = true; labelled = []; drawLabels();
    satFade(true); const axis = t.heading % 180, fits = [false, true].map(north => fitOrbit(c, north));
    const miss = f => { const d = Math.abs(courseOf(f(0), f(2)) % 180 - axis); return Math.min(d, 180 - d); }, fit = miss(fits[1]) < miss(fits[0]) ? fits[1] : fits[0];
    const vg = groundSpeed(), S = (t.km / 2) / vg, dirA = Math.sign(t.alongOf(fit(5)) - t.alongOf(fit(0))) || 1;
    const me = sat = { n, lit: c, hist: true, T: Date.parse(c.time), sim: satDir < 0 ? S : -S, last: 0, dirA, dark: true };
    const place = () => { me.p = fit(me.sim); me.hd = courseOf(me.p, fit(me.sim + 2)); };
    overlay.set({ chosen: c, group: [], trail: [] }); caption(c); satLine([[-1.5, -1, -0.5, 0, 0.5, 1, 1.5].map(k => fit(k * S))]);
    place(); black.classList.add("on"); map.jumpTo(satCamera(me.p, me.hd)); setTimeout(() => { if (sat === me) { me.dark = false; black.classList.remove("on"); } }, 450);
    const frame = now => {
      if (sat !== me || !live(n)) return; const dt = playing ? (now - me.last) / 1000 * (+set.satv || 1) : 0; me.last = now;
      if (!me.dark) me.sim += dt * satDir; place(); satJump(satCamera(me.p, me.hd)); satSweep(me); satLook(me, now, c);
      bar.style.width = `${((me.sim + S) / (2 * S) * 100).toFixed(2)}%`;
      if (satDir > 0 ? me.sim >= S : me.sim <= -S) { me.dark = true; black.classList.add("on"); setTimeout(() => { if (sat === me) { sat = null; if (playing && groups.length > 1) historyStep(satDir); } }, 350); return; }
      requestAnimationFrame(frame);
    };
    moving = false; me.last = performance.now(); bar.style.transition = "none"; bar.style.width = "0"; requestAnimationFrame(frame);
  }
  function orbitAt(tSec) {                     // circular orbit; the longitude of the ascending node is where it crosses the equator northward at the start
    const noon = set.ssun !== "fixed", r = RE + satKm(), nrate = Math.sqrt(MU / r ** 3), u = ((+set.su || 0) + (noon ? 90 : 0)) * D2R + nrate * tSec, i = (+set.sinc || 0) * D2R;
    const node = noon ? (sunAt(satEpoch + tSec * 1000).lon + 180) * D2R : (+set.snode || 0) * D2R - OMEGA_E * tSec;   // over local noon: the node stays at midnight, the day side going south at noon
    const x = Math.cos(u), y = Math.sin(u) * Math.cos(i), z = Math.sin(u) * Math.sin(i);
    return [((Math.atan2(y, x) + node) / D2R + 540) % 360 - 180, Math.asin(z) / D2R];
  }
  function satOrbit() {
    if (sat?.orbit && sat.on) return;          // flying already: Next and Before do not stop it
    stopDriving(); map.stop(); still(); $("#gpic").hidden = true; stage.classList.remove("picture"); grid.hidden = true; labelled = []; drawLabels();
    satEpoch = Date.now(); satFade(true, true); const me = sat = { orbit: true, on: true, lit: null, sim: 0, last: 0, boost: 1, boostTo: 1 }, f = () => +set.satv || 1;
    // captures near the ground track ahead: as far as the satellite flies in about a second at the speed now, at least 800 km
    const near = all.filter(c => c.lat != null && trackOf(c));
    const startsAt = (t, D) => {               // a capture that would be scanned whole starts just ahead of the point at time t (going the way D): its start, in reach, along the track
      const p = orbitAt(t), q = orbitAt(t + 5 * D), hd = heading(p, q), at = { lat: p[1], lon: p[0] }, reach = scanReach(p[1]);
      for (const c of near) {
        if (Math.abs(c.lat - p[1]) > 9 || !dayAt(c, satEpoch + t * 1000)) continue; const tr = trackOf(c); if (apart(c, at) > reach + tr.km / 2 || tr.sideOf(p) > reach || !alongTrack(tr.heading, hd)) continue;
        const a = tr.alongOf(p), da = tr.alongOf(q) - a, before = ((da > 0 ? tr.a0 : tr.a1) - a) * Math.sign(da); if (!(before >= 0 && before < 160 + slewKm())) continue;
        const secs = 5 * ((da > 0 ? tr.a1 : tr.a0) - a) / da; if (secs > 0 && tr.sideOf(orbitAt(t + secs * D)) <= reach) return true;   /* in reach to its end too, as satScan asks */
      }
      return false;
    };
    const nearAhead = (t0, factor) => {
      const vg = groundSpeed(), span = Math.min(45000, (+set.sslow || 800) + vg * factor * 0.6), step = 100 / vg;   // slowing down takes about 0.25 s at the speed now
      for (let i = 0; i * step <= span / vg; i++) if (startsAt(t0 + satDir * i * step, satDir)) return true;
      return false;
    };
    const nextScan = t0 => { const vg = groundSpeed(), step = 100 / vg, back = Math.max(10, +set.sslow || 800); for (let i = 0; i * step < 86400; i++) { const t = t0 + satDir * i * step; if (startsAt(t, satDir)) return i * step * vg > back ? t - satDir * back / vg : t0; } return null; };   // lit again this far before it   // within a day, the way it flies
    const heading = (a, b) => { const y = Math.sin((b[0] - a[0]) * D2R) * Math.cos(b[1] * D2R), x = Math.cos(a[1] * D2R) * Math.sin(b[1] * D2R) - Math.sin(a[1] * D2R) * Math.cos(b[1] * D2R) * Math.cos((b[0] - a[0]) * D2R); return Math.atan2(y, x) / D2R; };
    const ground = t0 => { const lines = [], period = 2 * Math.PI * Math.sqrt((RE + satKm()) ** 3 / MU); let line = [], prev = null; for (let s = t0 - period / 2; s <= t0 + period; s += 30) { const p = orbitAt(s); if (prev && Math.abs(p[0] - prev[0]) > 180) { lines.push(line); line = []; } line.push(p); prev = p; } lines.push(line); return lines; };
    const cam = t => { const p = orbitAt(t), h = heading(p, orbitAt(t + 5)); return { ...satCamera(p, h), heading: h }; };
    satLine(ground(0)); let drawnAt = 0;
    const frame = now => {
      if (sat !== me || !on || !satMode || set.strack !== "orbit") { me.on = false; black.classList.remove("on"); return; }
      const dt = playing ? (now - me.last) / 1000 : 0; me.last = now;
      // fade to black: a short cut. Dark (0.35 s), the orbit moved on to just before the next capture it scans whole, a moment for the map, light again
      if (set.sskip === "black") {
        if (!me.scan && !me.jump && playing && now - (me.skipT || 0) > 250) { me.skipT = now; if (now >= (me.holdUntil || 0) && !nearAhead(me.sim, 0)) me.jump = { t0: now }; }
        if (me.jump && !me.jump.done && now - me.jump.t0 > 380) { const t = nextScan(me.sim); if (t != null) me.sim = t; me.jump.done = now; satInfo(me); }
        if (me.jump?.done && now - me.jump.done > 450) { me.jump = null; me.skipT = now + 1500; }
      }
      if (set.sskip !== "black" && now - (me.skipT || 0) > 100) { me.skipT = now; const want = me.scan || set.sskip === "fly" || now < (me.holdUntil || 0) || nearAhead(me.sim, f() * me.boost) ? 1 : Math.max(1, (set.sskip === "black" ? 6000 : 400) / f()); me.boostTo = want; }
      me.boost += (me.boostTo - me.boost) * Math.min(1, dt / (me.boostTo > me.boost ? (set.sskip === "black" ? 0.3 : 0.8) : 0.25));   // speeding up gently, slowing down quickly
      if (me.boostTo === 1 && me.boost < 1.05) me.boost = 1;
      me.sim += dt * f() * me.boost * satDir;
      if (set.sskip === "black") me.boost = me.boostTo = 1;
      const dark = !!me.jump && !(me.jump.done && now - me.jump.done > 300); if (dark !== me.dark) { me.dark = dark; black.classList.toggle("on", dark); me.darkT = now; }
      const { heading: hd, ...c } = cam(me.sim), p2 = orbitAt(me.sim + 2 * satDir); me.p = c.center; me.hd = hd; me.up = orbitAt(me.sim + 2)[1] > c.center[1];
      satScan(me, now, p2, groundSpeed() * f() * me.boost); if (me.scan) me.boostTo = 1;   // slowing down for a scan
      if (!(dark && now - me.darkT > 350 && !me.jump?.done)) satJump(c); satSweep(me);   // in the dark: the map is not moved (no tiles loaded on the way)
      if (me.boost > 1.5) { satInfo(me); if (dark) { me.seen = now; } else satLook(me, now); } else satLook(me, now);
      if (Math.abs(me.sim - drawnAt) > 600) { drawnAt = me.sim; satLine(ground(me.sim)); }   // the ground track ahead and behind, every 10 minutes of flight
      requestAnimationFrame(frame);
    };
    const { heading: _h, ...start } = cam(0), here = map.getCenter(), took = calm ? 0 : 2600 * +set.move;
    const begin = () => { if (sat !== me) return; moving = false; me.last = performance.now(); requestAnimationFrame(frame); };
    if (took) { moving = true; map.flyTo({ ...start, duration: took, curve: 1.5, minZoom: peak([here.lng, here.lat], start.center, map.getZoom(), start.zoom), essential: true }); let once = false; const end = () => { if (!once) { once = true; begin(); } }; map.once("moveend", end); setTimeout(end, took + 600); }
    else { map.jumpTo(start); begin(); }
  }
  /* With HYPSO now: the real satellite from where it is now (its TLE, reports/tle.json), at its real height,
     in real time (the speed, skip and rewind buttons off meanwhile); no scan. An earlier capture it passes over (within reach to the side) is lit and captioned while below. */
  function satLive() {
    if (sat?.live && sat.on) return;           // flying already: Next and Before do not stop it
    stopDriving(); map.stop(); still(); $("#gpic").hidden = true; stage.classList.remove("picture"); grid.hidden = true; labelled = []; drawLabels();
    const me = sat = { live: true, on: false, lit: null, sim: 0, last: 0, boost: 1, boostTo: 1, T0: Date.now() };
    tleNow().then(sats => {
      if (sat !== me || !on || !satMode) return; const s = sats.find(x => x.name === "HYPSO-2") || sats[0];
      if (!s) { $("#gtitle").textContent = "No orbit elements"; $("#gsub").textContent = "The satellites' latest TLE is not there (reports/tle.json)"; $("#gtags").innerHTML = ""; return; }
      Object.assign(me, { on: true, name: s.name, tle: s }); satFade(true, true); liveLock();
      const pos = t => s.at(me.T0 + t * 1000), ll = t => pos(t).slice(0, 2);
      const cam = t => { const p = ll(t), hd = courseOf(p, ll(t + 5)); return { ...satCamera(p, hd), heading: hd }; };
      const period = 2 * Math.PI / (+s.line2.slice(52, 63) * 2 * Math.PI / 86400);
      const ground = t0 => { const lines = [[]]; let prev = null; for (let t = t0 - period / 2; t <= t0 + period; t += 30) { const p = ll(t); if (prev && Math.abs(p[0] - prev[0]) > 180) lines.push([]); lines.at(-1).push(p); prev = p; } return lines.filter(l => l.length > 1); };
      const near = all.filter(c => c.lat != null && trackOf(c)), reach = 350; map.satLiveOn = true;   // km to the side
      const below = p => { let best = null; for (const c of near) { if (Math.abs(c.lat - p[1]) > 6) continue; const t = trackOf(c), a = t.alongOf(p), side = t.sideOf(p); if (a < t.a0 - 40 || a > t.a1 + 40 || side > reach) continue; if (!best || side < best.side) best = { c, side }; } return best?.c || null; };
      satLine(ground(0)); let drawnAt = 0;
      const frame = now => {
        if (sat !== me || !on || !satMode || set.strack !== "live") { me.on = false; map.satLiveOn = false; map.satNowDraw?.(); liveLock(); return; }
        const dt = playing ? (now - me.last) / 1000 : 0; me.last = now;
        if (now - (me.skipT || 0) > 250) { me.skipT = now; me.hit = below(ll(me.sim)); }
        if (playing) me.sim = (Date.now() - me.T0) / 1000;   /* real time: paused, it waits; played again, it is where the satellite is then */
        const { heading: hd, ...c } = cam(me.sim); me.p = c.center; me.hd = hd; me.alt = pos(me.sim)[2];
        if (me.hit !== me.lit) { me.lit = me.hit; overlay.set({ chosen: me.lit, group: [], trail: [] }); if (me.lit) caption(me.lit); }
        if (!me.lit) { $("#gtitle").textContent = `${me.name} over ${satLL(me.p)}`; $("#gsub").textContent = "No earlier capture below"; $("#gtags").innerHTML = ""; }
        satJump(c); satSweep(me); satLook(me, now);
        if (Math.abs(me.sim - drawnAt) > 600) { drawnAt = me.sim; satLine(ground(me.sim)); }
        requestAnimationFrame(frame);
      };
      const { heading: _h, ...start } = cam(0), here = map.getCenter(), took = calm ? 0 : 2600 * +set.move;
      const begin = () => { if (sat !== me) return; moving = false; me.last = performance.now(); requestAnimationFrame(frame); };
      if (took) { moving = true; map.flyTo({ ...start, duration: took, curve: 1.5, minZoom: peak([here.lng, here.lat], start.center, map.getZoom(), start.zoom), essential: true }); let once = false; const end = () => { if (!once) { once = true; begin(); } }; map.once("moveend", end); setTimeout(end, took + 600); }
      else { map.jumpTo(start); begin(); }
    });
  }
  function fly(g, n, quick) {                 // flies from capture to capture, and lays its RGB in its place; quick: back to this one (Reset view)
    if (satMode && !calm) return set.strack === "live" ? satLive() : set.strack === "orbit" ? satOrbit() : set.strack === "history" ? satHistory(g, n) : satPass(g, n);
    sat = null; satInfo(null); satFade(false); if (map.getSource("sattrack")) satLine(null); taken(false);
    const c = g[0]; $("#gpic").hidden = true; stage.classList.remove("picture"); map.resize();
    const b = bounds(g); if (b.isEmpty()) return groups.length > 1 && go(1);
    const same = g.length > 1 && g.every(x => apart(x, c) < 60); labelled = same ? [] : g; grid.hidden = !same;   // on top of each other: side by side instead
    const earlier = set.keep === "1" ? [...new Set([overlay.chosen, ...overlay.group, ...overlay.trail])].filter(x => x && !g.includes(x)).slice(0, 40) : [];
    const fade = set.labels === "land"; labels.classList.toggle("away", fade); const arrive = () => requestAnimationFrame(() => requestAnimationFrame(() => labels.classList.remove("away")));   // two frames: the fading in is seen also after a jump
    overlay.set({ chosen: c, group: g.slice(1), trail: earlier }); if (g.length > 1) captionMany(g); else caption(c); still(); drawLabels();
    if (same) grid.innerHTML = g.map(x => `<a href="#/captures/${encodeURIComponent(x.name)}"><img alt="" src="${src(x)}"><span>${esc(stamp(x).slice(0, 16))}</span></a>`).join("");
    const wide = g.length > 1 && !grid.hidden ? 50 : g.length > 1 ? Math.min(230, stage.clientWidth / 4) : 50, pad = { top: 60, bottom: 150, left: wide, right: wide }, pitch = +set.angle, bearing = set.look === "orbit" && orbited ? map.getBearing() : bearingFor(c), cam = map.cameraForBounds(b, { padding: pad, maxZoom: 9, bearing }), took = calm ? 0 : quick ?? 2600 * +set.move;
    if (cam) Object.assign(cam, { bearing, pitch, zoom: Math.max(1, cam.zoom - pitch / 60 * 0.4 - +set.zoom) });   // off nadir: a little farther, so the capture stays in view
    if (cam && driven()) {                    // the loop above flies, turns and swings
      const c0 = map.getCenter(), from = { center: [c0.lng, c0.lat], zoom: map.getZoom(), bearing: map.getBearing() }, to = { center: [cam.center.lng ?? cam.center[0], cam.center.lat ?? cam.center[1]], zoom: cam.zoom, bearing };
      drv.bearing = from.bearing; orbited = set.look === "orbit";
      const mid = peak(from.center, to.center, from.zoom, to.zoom);
      const started = !!drv.hold, fromSign = started ? drv.sign : set.odir === "ccw" ? -1 : 1, toSign = set.odir === "alt" ? (started ? -Math.sign(fromSign || 1) : 1) : set.odir === "ccw" ? -1 : 1;
      if (!drv.on) drv.sign = fromSign;
      map.stop(); moving = !!took; drv.flight = { from, to, mid, fromSign, toSign, t0: performance.now(), dur: Math.max(1, took), done: () => { moving = false; arrive(); if (live(n)) run(); } }; drive();
    } else { stopDriving();
      if (took && cam) { moving = true; const c0 = map.getCenter(), c1 = cam.center; map.flyTo({ ...cam, duration: took, curve: 1.5, minZoom: peak([c0.lng, c0.lat], [c1.lng ?? c1[0], c1.lat ?? c1[1]], map.getZoom(), cam.zoom), essential: true }); let once = false; const end = () => { if (!once) { once = true; moving = false; arrive(); if (live(n)) run(); } }; map.once("moveend", end); setTimeout(end, took + 600); } else { if (cam) map.jumpTo(cam); else map.fitBounds(b, { padding: pad, maxZoom: 9, animate: false }); arrive(); run(); }
    }
  }
  // the radio: the station of capture c, and the next capture's made ready (it starts silently before the move to it)
  // the station on the map: a radio icon at its place, with its name
  let radioNow = null, radioPin = null;
  function pinStation(x) {
    radioNow = x; const ok = on && set.radioPin && onMap() && x && Number.isFinite(+x.geo_lat) && Number.isFinite(+x.geo_long) && (+x.geo_lat || +x.geo_long);
    if (!ok) { radioPin?.remove(); radioPin = null; return; }
    if (!radioPin) { const el = document.createElement("div"); el.className = "radiopin"; el.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 9h14a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-8a2 2 0 0 1 2-2zm2-1 10-4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="8.5" cy="15" r="2.5" fill="currentColor"/><path d="M14 13h4M14 17h4" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg><span></span>`; radioPin = new maplibregl.Marker({ element: el, anchor: "bottom", opacity: "1", opacityWhenCovered: "0" });   /* hidden on the far side of the globe */ }
    const el = radioPin.getElement(); el.querySelector("span").textContent = x.name.trim(); el.title = `Radio: ${radio.label(x)}`; el.setAttribute("aria-label", el.title);
    radioPin.setLngLat([+x.geo_long, +x.geo_lat]).addTo(map);
  }
  radio.onstation = pinStation;
  const radioAt = (c, move) => { const flight = onMap() && !calm ? 2.6 * +set.move : 0; radio.at(c, move, groups[(at + 1) % groups.length]?.[0], +set.speed > 0 ? move + +set.speed + flight : 0); };
  function show() {
    const g = groups[at], n = ++shown; if (!g) return; const c = g[0]; if (!(onMap() && satMode)) radioAt(c, onMap() && !calm ? 2.6 * +set.move : 0); for (const x of groups[(at + 1) % groups.length]) new Image().src = src(x);
    if (onMap()) return fly(g, n);
    grid.hidden = true; labelled = []; drawLabels();
    still(); const img = new Image(); stage.classList.add("picture");
    img.onload = () => { if (!live(n)) return; const p = $("#gpic"); p.hidden = false; p.src = img.src; p.alt = `RGB of ${c.name}`; p.classList.remove("in"); void p.offsetWidth; p.classList.add("in"); caption(c); run(); };
    img.onerror = () => { if (live(n) && groups.length > 1) go(1); }; img.src = src(c);
  }
  satFlying = () => on && onMap() && satMode && !calm;
  function go(d) { if (onMap() && satMode && !calm) return satSpeed(d); advance(d); }   // satellite view: Before and Next are slower and faster
  function satWay(d) {                       // ◀◀ and ▶▶: which way it flies
    satDir = d; for (const [id, on] of [["grw", d < 0], ["gff", d > 0]]) $("#" + id).setAttribute("aria-pressed", String(on));
    if (sat) { if (!playing) play(true); satInfo(sat); }
  }
  $("#grw").onclick = () => satWay(-1); $("#gff").onclick = () => satWay(1);
  function satReal() { set.satv = "10"; satDir = 1; $("#gsatv").value = "10"; for (const [id, v] of [["grw", "false"], ["gff", "true"]]) $("#" + id)?.setAttribute("aria-pressed", v); }   // satellite view starts at 10 times the real speed, forward
  function satSpeed(d) {
    const i = SATV.findIndex(([k]) => k === set.satv), j = Math.max(0, Math.min(SATV.length - 1, (i < 0 ? 1 : i) + d)); if (j === i) return;
    set.satv = SATV[j][0]; keepSet(); $("#gsatv").value = set.satv; if (sat) satInfo(sat);
  }
  function advance(d) { if (!groups.length) return; const was = at; at = (at + d + groups.length) % groups.length; if (d > 0 && at < was && set.order === "random") { const last = groups[was][0]; list = shuffled(all); groups = group(); at = groups[0].includes(last) && groups.length > 1 ? 1 : 0; } show(); }
  function run() { if (sat) return; still(); if (!playing || !on || groups.length < 2 || !(+set.speed > 0)) return;   // 0: until Next
    void bar.offsetWidth; bar.style.transition = `width ${set.speed}s linear`; bar.style.width = "100%"; timer = setTimeout(() => on && document.body.contains(stage) && go(1), set.speed * 1000); }
  function play(v) { playing = v; if (v && driven() && on) drive(); const b = $("#gplay"); b.textContent = v ? "❚❚" : "▶"; b.title = v ? "Pause (space)" : "Play (space)"; b.setAttribute("aria-label", v ? "Pause" : "Play"); if (!(v && moving)) run(); }
  const again = () => { const now = current(); overlay.reset(); gather(); arrange(all.includes(now) ? now : null); show(); };
  $("#gorder").innerHTML = opts(ORDERS, set.order); $("#gview").innerHTML = opts(VIEWS, set.view); $("#gspeed").innerHTML = opts(SPEEDS, SPEEDS.some(([k]) => k === set.speed) ? set.speed : "custom"); $("#gcustomrow").hidden = SPEEDS.some(([k]) => k === set.speed); $("#gcustom").value = set.speed || 30; $("#gmove").innerHTML = opts(MOVES, set.move); $("#gkeep").innerHTML = opts(KEEPS, set.keep); $("#glabels").innerHTML = opts(LABELS, set.labels);
  $("#gkeep").onchange = e => { set.keep = e.target.value; keepSet(); e.target.blur(); if (set.keep !== "1") overlay.set({ trail: [] }); }; $("#glabels").onchange = e => { set.labels = e.target.value; keepSet(); e.target.blur(); };
  const applyLines = () => { overlay.noLines = on && set.lines === "none"; setOutlines(map, { hide: set.lines !== "all", line: 0.35 }); showColours(map); overlay.draw(); };
  $("#glines").innerHTML = opts(GLINES, set.lines); $("#glines").onchange = e => { set.lines = e.target.value; keepSet(); e.target.blur(); applyLines(); };
  $("#gmany").innerHTML = opts(MANY, set.many); $("#gmany").onchange = e => { set.many = e.target.value; keepSet(); e.target.blur(); arrange(); show(); };
  $("#gangle").innerHTML = opts(ANGLES, set.angle); $("#glook").innerHTML = opts(LOOKS, set.look); $("#gorbit").innerHTML = opts(ORBITS, set.orbit); $("#gzoom").innerHTML = opts(ZOOMS, set.zoom); $("#godir").innerHTML = opts(ODIRS, set.odir); $("#gfade").innerHTML = opts(FADES, set.fade); const capShow = () => { const g = $(".gcap"); if (g) { g.classList.toggle("capshort", set.cap === "short"); g.classList.toggle("capoff", set.cap === "off"); } }; $("#gcapset").innerHTML = opts(CAPS, set.cap); capShow(); $("#gcapset").onchange = e => { set.cap = e.target.value; keepSet(); e.target.blur(); capShow(); }; $("#ghop").innerHTML = opts(HOPS, set.hop); $("#ghop").onchange = e => { set.hop = e.target.value; keepSet(); e.target.blur(); }; $("#gfade").onchange = e => { set.fade = e.target.value; keepSet(); e.target.blur(); overlay.fade = calm ? 0 : +set.fade; }; $("#gtilt").innerHTML = opts(TILTS, set.tilt);
  $("#godir").onchange = e => { set.odir = e.target.value; keepSet(); e.target.blur(); }; $("#gswing").innerHTML = opts(SWINGS, set.swing); $("#gswing").onchange = e => { set.swing = e.target.value; keepSet(); e.target.blur(); }; $("#gtilt").onchange = e => { setTimeout(orbitRow); set.tilt = e.target.value; keepSet(); e.target.blur(); if (driven() && playing) { if (!drv.hold) { const c0 = map.getCenter(); drv.hold = { center: [c0.lng, c0.lat], zoom: map.getZoom() }; drv.bearing = map.getBearing(); } drive(); } else stopDriving(); };
  const orbitRow = () => {
    const sv = onMap() && satMode;   // satellite view: − slower, ◀◀ rewind, ▶▶ forward, + faster
    { const x = $("#gsrchgrow"), y = $("#gsrchgcrow"); if (x) x.hidden = set.radio !== "local" || !satMode; if (y) y.hidden = !x || x.hidden || $("#gsrchg").value !== "custom"; }   // changing the station on a clock: satellite view only
    for (const id of ["grw", "gff"]) { const f = stage.closest(".explorer, body").querySelector(`[data-fs=${id}]`); $("#" + id).hidden = !sv; if (f) f.hidden = !sv; }
    for (const [id, a, b, sa, sb] of [["gprev", "Slower", "Before", "−", "|◀"], ["gnext", "Faster", "Next", "+", "▶|"]]) {
      const t = sv ? a : b, x = $("#" + id), k = id === "gprev" ? "←" : "→", f = stage.closest(".explorer, body").querySelector(`[data-fs=${id}]`);
      for (const e of [x, f]) if (e) { e.textContent = sv ? sa : sb; e.setAttribute("aria-label", t); } if (x) x.title = `${t} (${k})`;
    } stage.closest(".explorer, body").querySelectorAll(".satrow").forEach(r => { r.hidden = !onMap() || !satMode; }); stage.closest(".explorer, body").querySelectorAll(".satorb").forEach(r => { r.hidden = !onMap() || !satMode || set.strack !== "orbit"; }); $("#gorbit").closest("label").hidden = $("#godir").closest("label").hidden = !onMap() || set.look !== "orbit"; if (set.orbit === "0") $("#godir").closest("label").hidden = true; $("#gswing").closest("label").hidden = !onMap() || set.tilt !== "swing"; $("#gtilt").closest("label").hidden = $("#ghop").closest("label").hidden = $("#gfade").closest("label").hidden = !onMap();
    if (satMode) {                             // the satellite view: only its own settings (and the pictures, captions and outlines)
      for (const id of ["gorder", "gmany", "gspeed", "gmove", "gzoom", "glook", "gorbit", "godir", "gswing", "gtilt", "ghop", "gcustomrow"]) { const r = $("#" + id)?.closest("label, .vrow") || $("#" + id); if (r) r.hidden = true; }
    } else for (const id of ["gorder", "gmany", "gspeed", "gmove", "gzoom", "glook"]) { const r = $("#" + id)?.closest("label"); if (r) r.hidden = false; }
    const more = stage.closest(".explorer, body").querySelector(".gmore"); if (more) more.hidden = satMode;
    const cam = stage.closest(".explorer, body").querySelector('[data-fold="gset-camera"] > summary'); if (cam) cam.textContent = satMode ? "Satellite" : "Camera"; gtab(); };
  $("#gorbit").onchange = e => { setTimeout(orbitRow); set.orbit = e.target.value; keepSet(); e.target.blur(); }; $("#gzoom").onchange = e => { set.zoom = e.target.value; keepSet(); e.target.blur(); if (onMap()) show(); };
  $("#gangle").onchange = e => { set.angle = e.target.value; keepSet(); e.target.blur(); if (onMap()) show(); }; $("#gsatv").innerHTML = opts(SATV, set.satv); $("#gsatdir").innerHTML = opts(SATDIR, set.satdir); $("#gstrack").innerHTML = opts(STRACKS, set.strack);
  const satAgain = () => { keepSet(); orbitRow(); sat = null; liveLock(); if (onMap() && satMode) show(); };
  let liveT = null; const liveBox = () => { clearInterval(liveT); const box = $("#gsatlive"); if (!box) return; box.hidden = true; if (set.snow !== "1") return;
    tleNow().then(sats => { const s = sats[0]; if (!s || set.snow !== "1") return; const fill = () => { if (!document.body.contains(box)) return clearInterval(liveT); box.hidden = !on; if (on) box.innerHTML = `<div><b>${esc(s.name)} now</b></div>${satRows(s).map(r => `<div>${esc(r)}</div>`).join("")}`; }; liveT = setInterval(fill, 1000); fill(); }); };
  addEventListener("hypso-satfly", function fl() { if (!document.body.contains(stage)) return removeEventListener("hypso-satfly", fl); set.strack = "live"; $("#gstrack").value = "live"; if (satMode) satAgain(); else { keepSet(); sat = null; } });
  $("#glive").onclick = () => { satFly(); if (!satMode) document.querySelector('[data-view="sat"]')?.click(); };
  $("#gsnow").value = set.snow || "0"; $("#gsnow").onchange = e => { set.snow = e.target.value; keepSet(); e.target.blur(); liveBox(); }; liveBox();
  $("#gsatmost").innerHTML = opts(SATMOST, set.satmost); $("#gsatgap").innerHTML = opts(SATGAP, set.satgap); $("#gsfin").innerHTML = opts(SATFADES, set.sfin); $("#gsfout").innerHTML = opts(SATFADES, set.sfout); $("#gsskip").innerHTML = opts(SATSKIP, set.sskip); $("#gssweep").value = set.ssweep; $("#gscraft").value = set.scraft; $("#gssize").value = set.ssize; $("#gsreveal").value = set.sreveal; $("#gsnight").value = set.snight; $("#gssunsky").value = set.ssunsky; $("#gssun").value = set.ssun; $("#gsnode").disabled = set.ssun !== "fixed"; $("#gsslow").value = set.sslow; $("#gsafter").value = set.safter;
  for (const [id, k] of [["gsatmost", "satmost"], ["gsatgap", "satgap"], ["gsfin", "sfin"], ["gssweep", "ssweep"], ["gscraft", "scraft"], ["gssize", "ssize"], ["gsreveal", "sreveal"], ["gsslow", "sslow"], ["gsafter", "safter"], ["gsfout", "sfout"], ["gsskip", "sskip"]]) $("#" + id).onchange = e => { set[k] = e.target.value; keepSet(); e.target.blur(); if (overlay.sat) { satFade(true, !!sat?.orbit); overlay.set({}); } };
  $("#gsatv").onchange = e => { set.satv = e.target.value; keepSet(); e.target.blur(); }; $("#gsatdir").onchange = e => { set.satdir = e.target.value; e.target.blur(); satAgain(); }; $("#gstrack").onchange = e => { set.strack = e.target.value; e.target.blur(); satAgain(); };
  $("#gssun").onchange = e => { set.ssun = e.target.value; $("#gsnode").disabled = set.ssun !== "fixed"; keepSet(); e.target.blur(); satAgain(); };
  for (const [id, k] of [["gsnight", "snight"], ["gssunsky", "ssunsky"]]) $("#" + id).onchange = e => { set[k] = e.target.value; keepSet(); e.target.blur(); if (overlay.sat) satSky(true); };
  for (const [id, k] of [["gsalt", "salt"], ["gsinc", "sinc"], ["gsnode", "snode"], ["gsu", "su"]]) { const i = $("#" + id); i.value = set[k]; i.onchange = () => { const v = +i.value; if (!Number.isFinite(v) || v < +i.min || v > +i.max) { i.value = set[k]; return; } set[k] = String(v); satAgain(); }; }
  $("#glook").onchange = e => { set.look = e.target.value; satReal(); orbited = false; keepSet(); e.target.blur(); orbitRow(); if (onMap()) show(); };
  // the settings in the left side bar: a section without any setting for this view is hidden
  function gtab() { for (const x of document.querySelectorAll(".gsethere")) { const d = x.closest("details"); if (d) d.hidden = !x.querySelector(".vrow:not([hidden])"); } }
  const moves = () => { for (const id of ["#gmove", "#gmany", "#gkeep", "#glabels", "#glines"]) $(id).closest("label").hidden = !onMap(); $("#gangle").closest("label").hidden = $("#glook").closest("label").hidden = $("#gzoom").closest("label").hidden = !onMap(); orbitRow(); if (!onMap()) { groups = list.map(c => [c]); } }; moves(); $("#gmove").onchange = e => { set.move = e.target.value; keepSet(); e.target.blur(); };
  $("#gprev").onclick = () => go(-1); $("#gnext").onclick = () => go(1); $("#gplay").onclick = () => play(!playing);
  $("#gorder").onchange = e => { set.order = e.target.value; keepSet(); e.target.blur(); arrange(); show(); }; $("#gview").onchange = e => { const now = current(); set.view = e.target.value; keepSet(); e.target.blur(); overlay.reset(); moves(); pinStation(radioNow); gtab(read("gtab", "show")); arrange(now); show(); }; $("#gspeed").onchange = e => { const v = e.target.value, custom = v === "custom"; $("#gcustomrow").hidden = !custom; set.speed = custom ? Math.max(1, Math.min(3600, +$("#gcustom").value || 30)) : +v; keepSet(); e.target.blur(); run(); if (custom) $("#gcustom").focus(); };
  { const rs = $("#gradioset"), q = $("#gstationq"), pick = $("#gstation"), vol = $("#gvol"); let wait = 0;
    const rows = () => { $("#gstationrow").hidden = set.radio !== "one"; $("#gstationpick").hidden = set.radio !== "one" || !pick.options.length; for (const r of ["#gvolrow", "#grfaderow", "#gnowrow", "#gpinrow", "#ghistrow"]) $(r).hidden = set.radio === "off"; $("#grfaderow").hidden ||= set.radio !== "local"; $("#grrangerow").hidden = set.radio !== "local"; $("#gsrchgrow").hidden = set.radio !== "local" || !satMode; $("#gsrchgcrow").hidden = $("#gsrchgrow").hidden || $("#gsrchg").value !== "custom"; $("#gsrsearow").hidden = set.radio !== "local"; };
    rs.value = set.radio; vol.value = set.rvol; $("#grfade").value = String(set.rfade); $("#gnowp").checked = set.nowPlaying !== false; $("#gpin").checked = !!set.radioPin; $("#gpin").onchange = e => { set.radioPin = e.target.checked; keepSet(); pinStation(radioNow); };
    $("#grrange").value = set.rrange; $("#grrange").onchange = e => { set.rrange = e.target.value; keepSet(); };   /* the next change of station uses it */ $("#gsrsea").value = set.srsea;
    const chg = $("#gsrchg"), chgc = $("#gsrchgc"), chgRow = () => { const preset = [...chg.options].some(o => o.value === String(set.srchg)); chg.value = preset ? String(set.srchg) : "custom"; $("#gsrchgcrow").hidden = $("#gsrchgrow").hidden || preset; chgc.value = preset ? (+set.srchg || 60) : set.srchg; };
    chgRow(); chg.onchange = () => { if (chg.value === "custom") { $("#gsrchgcrow").hidden = false; chgc.value = +set.srchg || 60; chgc.focus(); return; } set.srchg = chg.value; keepSet(); chgRow(); };   /* Custom: any whole number of seconds */
    chgc.onchange = () => { const v = Math.round(+chgc.value); if (!(v >= 5 && v <= 3600)) { chgc.value = +set.srchg || 60; return; } set.srchg = String(v); keepSet(); chgRow(); }; $("#gsrsea").onchange = e => { set.srsea = e.target.value; keepSet(); }; $("#grfade").onchange = e => { set.rfade = e.target.value; keepSet(); }; $("#gnowp").onchange = e => { set.nowPlaying = e.target.checked; keepSet(); radio.show(); }; $("#ghistclear").onclick = () => { if (confirm("Clear the history of radio stations in this browser?")) radio.clear(); };
    $("#ghist").onclick = e => { const b = e.target.closest("[data-replay]"); if (!b) return; set.radio = radio.session = rs.value = "one"; set.station = b.dataset.replay; set.stationName = b.dataset.name; pick.innerHTML = `<option value="${esc(set.station)}">${esc(set.stationName)}</option>`; keepSet(); rows(); radio.use(set); }; radio.drawHistory(); if (set.station) pick.innerHTML = `<option value="${esc(set.station)}">${esc(set.stationName || "chosen station")}</option>`; rows();
    rs.onchange = () => { set.radio = radio.session = rs.value; keepSet(); rows(); radio.use(set); if (on && set.radio === "local" && current() && !satMode) radioAt(current(), 0); };
    q.oninput = () => { clearTimeout(wait); const t = q.value.trim(); if (t.length < 2) return; wait = setTimeout(() => radio.search(t).then(l => { pick.innerHTML = `<option value="">${l.length ? `${l.length} found: choose one` : "none found"}</option>` + l.map(x => `<option value="${esc(x.stationuuid)}">${esc(radio.label(x))}</option>`).join(""); rows(); }).catch(() => { pick.innerHTML = `<option value="">Radio Browser did not answer</option>`; rows(); }), 400); };
    pick.onchange = () => { if (!pick.value) return; set.station = pick.value; set.stationName = pick.selectedOptions[0].textContent; keepSet(); radio.use(set); };
    vol.oninput = () => { set.rvol = +vol.value; radio.volume(set.rvol); keepSet(); };
    stage.prepend($("#gradio")); $("#gradio .roff").onclick = () => { rs.value = "off"; rs.onchange(); }; $("#gradio .rpause").onclick = () => radio.toggle();   /* the radio bar: across the top of the map or picture */ $("#gradio .rname").onclick = e => { if (!e.currentTarget.getAttribute("href")) { e.preventDefault(); radio.toggle(); } }; }
  $("#gcustom").onchange = e => { set.speed = Math.max(1, Math.min(3600, Math.round(+e.target.value) || 30)); e.target.value = set.speed; keepSet(); if (SPEEDS.some(([k]) => k === set.speed)) { $("#gspeed").value = String(set.speed); $("#gcustomrow").hidden = true; } run(); };
  // looking around (drag, wheel, touch, turning or tilting by hand) takes the camera until the next move; the show goes on
  const grab = () => { if (!on || sat) return;   /* satellite view: wheel, drag and touch adjust the view, it flies on */ const f = drv.flight; stopDriving(); if (f) f.done(); taken(true); };
  // Reset view: back to the capture's own view (or the group's), and the orbit, swing or sweep go on; shown once the camera is taken
  function taken(v) { for (const b of [$("#greset"), stage.closest(".explorer, body").querySelector("[data-fs=greset]")]) if (b) b.hidden = !v; }
  const resetView = () => { const g = groups[at]; if (!on || !g || !onMap() || satMode) return; fly(g, ++shown, 1200); };
  $("#greset").onclick = resetView;
  for (const e of ["wheel", "dragstart", "touchstart"]) map.on(e, grab);
  for (const e of ["rotatestart", "pitchstart"]) map.on(e, ev => { if (ev.originalEvent) grab(); });
  const keys = e => { if (!on || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName) || $("#basket")?.open) return; if (e.key === "ArrowRight") go(1); else if (e.key === "ArrowLeft") go(-1); else if (e.key === " " && e.target.tagName !== "BUTTON") { e.preventDefault(); play(!playing); } else if (e.key === "f" && !e.ctrlKey && !e.metaKey) $("#full").click(); else if (e.key.toLowerCase() === "c" && !e.ctrlKey && !e.metaKey && !sat && !$("#greset").hidden) resetView();
    else if (sat && !e.ctrlKey && !e.metaKey && "adwsc-=+".includes(e.key.toLowerCase()) && e.key.length === 1) { const k = e.key.toLowerCase(); if (k === "-") zoomBy(-0.5); else if (k === "=" || k === "+") zoomBy(0.5); else if (k === "c") look.b = look.p = look.z = 0; else if (k === "a") look.b -= 15; else if (k === "d") look.b += 15; else if (k === "w") look.p = Math.min(85, look.p + 10); else look.p = Math.max(-85, look.p - 10); } };
  const hide = () => { if (document.hidden) clearTimeout(timer); else if (on && !moving) run(); };
  let x0 = null; const slide = $(".slide", stage); slide.onpointerdown = e => { x0 = e.clientX; }; slide.onpointerup = e => { if (!onMap() && x0 != null && Math.abs(e.clientX - x0) > 60) go(e.clientX < x0 ? 1 : -1); x0 = null; };
  { const gone = () => { if (!document.body.contains(stage)) { radio.stop(); if (on) try { leave(); } catch { /* the map is gone with the page */ } window.removeEventListener("hashchange", check); } };   /* another page: the radio (and the show) stop */
    const check = () => [0, 400, 1500].forEach(ms => setTimeout(gone, ms)); window.addEventListener("hashchange", check); }
  function leave() {
    if (!on) return; on = false; shown++; sat = null; satInfo(null); satFade(false); if (map.getSource("sattrack")) satLine(null); still(); radio.stop(); pinStation(null); window.removeEventListener("keydown", keys); document.removeEventListener("visibilitychange", hide); state.gallery = null; stage.classList.remove("picture"); labelled = []; labels.innerHTML = ""; grid.hidden = true;
    overlay.fade = 0; overlay.noLines = false; showColours(map); for (const [x, parent, next] of moved) { x.classList.remove("undertr"); parent.insertBefore(x, next); } moved = []; map.stop(); stopDriving(); taken(false); drv.hold = null; orbited = false; if (map.getPitch() || map.getBearing()) map.easeTo({ pitch: 0, bearing: 0, duration: 500 }); map.keyboard.enable(); overlay.reset(); overlay.trail = []; labels.classList.remove("away"); overlay.set(before); product(productNow()); $("#opacity").disabled = overlay.mode === "outline";
  }
  return {
    use(k) { if (!on) return; set.product = k; overlay.picture = src; overlay.has = null; again(); },
    enter(first, sv) { satMode = !!sv; liveLock(); orbitRow(); on = true; satReal(); radio.use(set); { const box = map.getContainer(), tr = $(".maplibregl-ctrl-top-right", box); moved = [$(".maplibregl-ctrl-attrib", box), $(".where-mouse", box)].filter(Boolean).map(x => [x, x.parentNode, x.nextSibling]); if (tr) moved.forEach(([x]) => { x.classList.add("undertr"); tr.appendChild(x); }); } set.product = productNow(); before = { mode: overlay.mode, group: [] }; overlay.reset(); Object.assign(overlay, { mode: "one", picture: src, peek: null, fade: calm ? 0 : +set.fade }); $("#opacity").disabled = false; map.keyboard.disable(); window.addEventListener("keydown", keys); document.addEventListener("visibilitychange", hide); state.gallery = { pause() { if (playing) play(false); }, stop() { on = false; shown++; clearTimeout(timer); window.removeEventListener("keydown", keys); document.removeEventListener("visibilitychange", hide); } }; gather(); arrange(first); applyLines(); play(playing); show(); },
    leave, refresh() { if (!on) return; const now = groups[at], key = now?.map(c => c.name).join(); gather(); arrange(); if (groups[at]?.map(c => c.name).join() !== key) show(); else if (now) $("#gcount").textContent = set.order === "random" ? "" : `${at + 1} of ${groups.length}`; },
    jump(c) { const i = groups.findIndex(g => g.includes(c)); if (i >= 0) { at = i; show(); } },
  };
}
