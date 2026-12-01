// HYPSO captures: home, explorer (map, globe, filters), datasets, one capture, order. No framework.
const $ = (sel, el = document) => el.querySelector(sel);
const page = $("#page");
const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const size = b => b == null ? "" : b > 1e9 ? (b / 1e9).toFixed(2) + " GB" : b > 1e6 ? (b / 1e6).toFixed(0) + " MB" : (b / 1e3).toFixed(0) + " kB";
const day = t => (t || "").slice(0, 10);
const when = t => (t || "").replace("T", " ").replace("Z", " UTC");
const METHODS = { ocsmart: "OC-SMART", machi: "MACHI", dps: "DPS", polymer: "POLYMER", acolite: "ACOLITE" };
const state = { captures: [], datasets: [], byName: new Map(), footprints: new Map(), land: null, built: "" };
let maps = [];

// ---------------------------------------------------------------- data
async function load() {
  const [c, d, f, w] = await Promise.all(["catalog/captures.json", "catalog/datasets.json", "catalog/footprints.json", "vendor/world-110m.json"]
    .map(u => fetch(u).then(r => { if (!r.ok) throw Error(`${u}: ${r.status}`); return r.json(); })));
  Object.assign(state, { captures: c.captures, datasets: d.datasets, built: c.built });
  for (const x of state.captures) {
    x.ms = Date.parse(x.time);
    x.files = x.products.filter(p => p.role === "data" || p.role === "source");
    x.levels = new Set(x.files.map(p => p.level));
    x.methods = new Set(x.files.map(p => p.method).filter(Boolean));
    x.matchups = x.datasets.reduce((n, m) => n + m.matchups, 0);
    x.hasImages = x.products.some(p => p.file === "images/thumb.webp");
    state.byName.set(x.name, x);
  }
  for (const x of f.features) state.footprints.set(x.id, x.geometry);
  state.land = unwrapped(topojson.feature(w, w.objects.land || w.objects.countries));
}
// rings across the date line (Fiji, Chukotka) as continuous longitudes, else they are drawn around the whole globe
function unwrapped(fc) {
  const ring = r => { let shift = 0; const out = r.map((p, i) => { if (i) { const d = p[0] - r[i - 1][0]; if (d > 180) shift -= 360; else if (d < -180) shift += 360; } return [p[0] + shift, p[1]]; }); return shift ? r : out; };
  const walk = c => typeof c[0][0] === "number" ? ring(c) : c.map(walk), one = f => ({ ...f, geometry: { ...f.geometry, coordinates: walk(f.geometry.coordinates) } });
  return fc.type === "FeatureCollection" ? { ...fc, features: fc.features.map(one) } : one(fc);
}
// the files a page shows: those of one dataset's folder, or of the first that holds the capture
function holder(c, dataset) { return c.datasets.find(d => d.dataset === dataset) || c.datasets[0]; }
function filesOf(c, dataset) { const h = holder(c, dataset); return c.files.filter(p => p.folder === h.folder); }
function url(c, file, dataset) { return `files/${[holder(c, dataset).dataset, c.name, ...file.split("/")].map(encodeURIComponent).join("/")}`; }
function thumb(c) { return c.hasImages ? `<img loading="lazy" alt="" src="${url(c, "images/thumb.webp")}">` : (c.processed ? "no image" : "not processed"); }

// ---------------------------------------------------------------- order (kept in this browser)
const basket = { items: new Set(read("basket", [])), kinds: new Set(read("kinds", ["L1C", "L2A RRS ocsmart"])) };
function read(key, other) { try { return JSON.parse(localStorage.getItem("hypso." + key)) ?? other; } catch { return other; } }
function keep() { try { localStorage.setItem("hypso.basket", JSON.stringify([...basket.items])); localStorage.setItem("hypso.kinds", JSON.stringify([...basket.kinds])); } catch { /* private window */ } $("#basket-count").textContent = basket.items.size; }
const kind = p => [p.level, p.grp, p.method, p.label].filter(Boolean).join(" ");
function toggleBasket(names, on) { for (const n of names) on ? basket.items.add(n) : basket.items.delete(n); keep(); }
function showBasket() {
  const box = $("#basket"), caps = [...basket.items].map(n => state.byName.get(n)).filter(Boolean);
  const kinds = [...new Set(caps.flatMap(c => filesOf(c).map(kind)))].sort();
  const chosen = caps.flatMap(c => filesOf(c).filter(p => basket.kinds.has(kind(p))).map(p => [c, p]));
  const total = chosen.reduce((n, [, p]) => n + p.size, 0), base = new URL(".", location.href.split("#")[0]).href;
  const lines = ["#!/bin/sh", `# ${chosen.length} files, ${size(total)}. An interrupted download goes on when this is run again.`, "set -e",
    ...chosen.map(([c, p]) => `curl -fL -C - --create-dirs -o '${c.name}/${p.file.split("/").pop()}' '${base}${url(c, p.file)}'`),
    "cat > SHA256SUMS <<'EOF'", ...chosen.filter(([, p]) => p.sha256).map(([c, p]) => `${p.sha256}  ${c.name}/${p.file.split("/").pop()}`), "EOF", "sha256sum -c SHA256SUMS"].join("\n") + "\n";
  box.innerHTML = `<div class="row"><h2>Order</h2><button id="close">Close</button></div>
    ${caps.length ? "" : "<p class='mute'>Nothing chosen yet. Add captures in the explorer.</p>"}
    <p>${caps.length} captures: ${caps.map(c => `<a href="#/captures/${esc(c.name)}">${esc(c.name)}</a> <button data-drop="${esc(c.name)}" aria-label="Remove ${esc(c.name)}">×</button>`).join(" ")}</p>
    <h3>Which files</h3><div class="cards" style="grid-template-columns:repeat(auto-fill,minmax(190px,1fr));gap:.2rem;margin:0">${kinds.map(k => `<label><input type="checkbox" data-kind="${esc(k)}" ${basket.kinds.has(k) ? "checked" : ""}> ${esc(k)}</label>`).join("")}</div>
    <p><b>${chosen.length} files, ${size(total)}</b></p>
    <div class="row"><button class="primary" id="script" ${chosen.length ? "" : "disabled"}>Download script (curl)</button><button id="list" ${chosen.length ? "" : "disabled"}>File list</button><button id="empty">Empty the order</button></div>
    <pre>${esc(lines.split("\n").slice(0, 8).join("\n"))}${lines.split("\n").length > 8 ? "\n…" : ""}</pre>`;
  $("#close", box).onclick = () => box.close();
  $("#empty", box).onclick = () => { basket.items.clear(); keep(); showBasket(); };
  $("#script", box).onclick = () => saveText("hypso_order.sh", lines);
  $("#list", box).onclick = () => saveText("hypso_order.txt", chosen.map(([c, p]) => base + url(c, p.file)).join("\n") + "\n");
  box.querySelectorAll("[data-kind]").forEach(i => i.onchange = () => { i.checked ? basket.kinds.add(i.dataset.kind) : basket.kinds.delete(i.dataset.kind); keep(); showBasket(); });
  box.querySelectorAll("[data-drop]").forEach(b => b.onclick = () => { toggleBasket([b.dataset.drop], false); showBasket(); });
  if (!box.open) box.showModal();
}
function saveText(name, text) { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1e4); }

// ---------------------------------------------------------------- map and globe
const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const COLORS = {
  satellite: ["match", ["get", "satellite"], "HYPSO-1", "#d9822b", "HYPSO-2", "#b83280", "#777"],
  cloud: ["case", ["==", ["get", "cloud"], null], "#777", ["interpolate", ["linear"], ["get", "cloud"], 0, "#1f7a4d", 0.5, "#d9a62b", 1, "#9aa5b1"]],
  date: ["interpolate", ["linear"], ["get", "ms"], Date.UTC(2022, 0), "#2b3f8c", Date.UTC(2026, 11), "#f0b429"],
  matchups: ["case", [">", ["get", "matchups"], 0], "#b83280", "#777"],
};
function makeMap(el, { globe = read("globe", true), colour = "satellite" } = {}) {
  const map = new maplibregl.Map({
    container: el, attributionControl: { compact: true }, maxZoom: 14, center: [10, 35], zoom: 1.4, canvasContextAttributes: { preserveDrawingBuffer: true },
    style: { version: 8, projection: { type: globe ? "globe" : "mercator" }, sources: {
        land: { type: "geojson", data: state.land, attribution: "Natural Earth" },
        osm: { type: "raster", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], tileSize: 256, maxzoom: 18, attribution: "© OpenStreetMap contributors" },
        fp: { type: "geojson", data: empty(), promoteId: "name" }, pt: { type: "geojson", data: empty(), cluster: true, clusterRadius: 34, clusterMaxZoom: 5 }, one: { type: "geojson", data: empty() } },
      layers: [{ id: "sea", type: "background", paint: { "background-color": css("--sea") } },
        { id: "land", type: "fill", source: "land", paint: { "fill-color": css("--land"), "fill-outline-color": css("--line") } },
        { id: "osm", type: "raster", source: "osm", layout: { visibility: "none" } },
        { id: "fp-fill", type: "fill", source: "fp", minzoom: 2.5, paint: { "fill-color": COLORS[colour], "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.5, 0.18] } },
        { id: "fp-line", type: "line", source: "fp", minzoom: 2.5, paint: { "line-color": COLORS[colour], "line-width": 1.2 } },
        { id: "cluster", type: "circle", source: "pt", maxzoom: 6, filter: ["has", "point_count"], paint: { "circle-color": "#0b6e8f", "circle-opacity": 0.85, "circle-radius": ["step", ["get", "point_count"], 11, 10, 15, 50, 20] } },
        { id: "point", type: "circle", source: "pt", maxzoom: 6, filter: ["!", ["has", "point_count"]], paint: { "circle-color": COLORS[colour], "circle-radius": 4.5, "circle-stroke-color": "#fff", "circle-stroke-width": 1 } },
        { id: "one-line", type: "line", source: "one", paint: { "line-color": "#ffd23f", "line-width": 3 } }] } });
  map.addControl(new maplibregl.NavigationControl(), "top-right");
  maps.push(map);
  return map;
}
const empty = () => ({ type: "FeatureCollection", features: [] });
const ready = map => map.isStyleLoaded() ? Promise.resolve() : new Promise(r => map.once("load", r));
function setGlobe(map, on) { map.setProjection({ type: on ? "globe" : "mercator" }); try { localStorage.setItem("hypso.globe", JSON.stringify(on)); } catch { /* */ } }
function setColour(map, key) { for (const [l, p] of [["fp-fill", "fill-color"], ["fp-line", "line-color"], ["point", "circle-color"]]) map.setPaintProperty(l, p, COLORS[key]); }
const props = c => ({ name: c.name, satellite: c.satellite, cloud: c.cloud, ms: c.ms, matchups: c.matchups });
function showOn(map, list) {
  map.getSource("fp").setData({ type: "FeatureCollection", features: list.filter(c => state.footprints.has(c.name)).map(c => ({ type: "Feature", properties: props(c), geometry: state.footprints.get(c.name) })) });
  map.getSource("pt").setData({ type: "FeatureCollection", features: list.filter(c => c.lon != null).map(c => ({ type: "Feature", properties: props(c), geometry: { type: "Point", coordinates: [c.lon, c.lat] } })) });
}
function bounds(list) {
  const b = new maplibregl.LngLatBounds();
  const walk = x => typeof x[0] === "number" ? b.extend(x) : x.forEach(walk);
  list.forEach(c => state.footprints.has(c.name) ? walk(state.footprints.get(c.name).coordinates) : c.lon != null && b.extend([c.lon, c.lat]));
  return b;
}
function drape(map, c, dataset) {   // the capture's reprojected RGB in its true place, on map or globe
  if (map.getLayer("rgb")) { map.removeLayer("rgb"); map.removeSource("rgb"); }
  map.getSource("one").setData(c && state.footprints.has(c.name) ? { type: "Feature", properties: {}, geometry: state.footprints.get(c.name) } : empty());
  if (!c || !c.map_corners || !c.hasImages) return;
  map.addSource("rgb", { type: "image", url: new URL(url(c, "images/map.webp", dataset), location.href.split("#")[0]).href, coordinates: c.map_corners });
  map.addLayer({ id: "rgb", type: "raster", source: "rgb", paint: { "raster-fade-duration": 0 } }, "one-line");
}

// ---------------------------------------------------------------- filters: in the address, so a search can be shared
const FILTERS = ["q", "sat", "dataset", "from", "to", "cloud", "level", "method", "georef", "processed", "matchup", "bbox"];
function matches(c, f) {
  if (f.q && !f.q.toLowerCase().split(/\s+/).every(w => (c.name + " " + c.target + " " + (c.satellite || "")).toLowerCase().includes(w))) return false;
  if (f.sat && c.satellite !== f.sat) return false;
  if (f.dataset && !c.datasets.some(d => d.dataset === f.dataset)) return false;
  if (f.from && day(c.time) < f.from) return false;
  if (f.to && day(c.time) > f.to) return false;
  if (f.cloud && !(c.cloud != null && c.cloud * 100 <= +f.cloud)) return false;
  if (f.level && !c.levels.has(f.level)) return false;
  if (f.method && !c.methods.has(f.method)) return false;
  if (f.georef && c.georeferencing !== f.georef) return false;
  if (f.processed && !c.processed) return false;
  if (f.matchup && !(f.dataset ? c.datasets.some(d => d.dataset === f.dataset && d.matchups) : c.matchups)) return false;
  if (f.bbox) {
    const [w, s, e, n] = f.bbox.split(",").map(Number);
    if (c.lon == null || c.lat < s || c.lat > n || !(w <= e ? c.lon >= w && c.lon <= e : c.lon >= w || c.lon <= e)) return false;
  }
  return true;
}
const uniq = (list, get) => [...new Set(list.flatMap(get))].filter(Boolean).sort();
const options = (values, now, names = {}) => `<option value="">any</option>` + values.map(v => `<option value="${esc(v)}" ${v === now ? "selected" : ""}>${esc(names[v] || v)}</option>`).join("");

async function explorer(f, fixed) {
  if (fixed) f.dataset = fixed;
  const D = fixed && state.datasets.find(d => d.name === fixed);
  const all = state.captures, years = all.map(c => c.ms).filter(Number.isFinite), lo = Math.min(...years), hi = Math.max(...years);
  page.innerHTML = `<div class="explorer">
    <form class="filters" aria-label="Filters"><div class="row"><b>${D ? esc(D.title) : "All captures"}</b><button type="button" id="clear">Clear</button></div>
      ${D ? `<p class="mute">${esc(D.description)} Processing profile: ${esc(D.profile || "none")}. <a href="#/captures">All captures</a></p>` : ""}
      <label for="q">Place, target or name</label><input id="q" name="q" value="${esc(f.q)}" placeholder="venice 2025-03">
      ${D ? "" : `<label for="dataset">Dataset</label><select id="dataset" name="dataset">${options(state.datasets.map(d => d.name), f.dataset, Object.fromEntries(state.datasets.map(d => [d.name, d.title])))}</select>`}
      <label for="sat">Satellite</label><select id="sat" name="sat">${options(uniq(all, c => [c.satellite]), f.sat)}</select>
      <label>Dates</label><div class="two"><input type="date" name="from" aria-label="From" value="${esc(f.from)}"><input type="date" name="to" aria-label="To" value="${esc(f.to)}"></div>
      <label for="cloud">Cloud at most (%)</label><input id="cloud" name="cloud" type="number" min="0" max="100" value="${esc(f.cloud)}">
      <label for="level">Level</label><select id="level" name="level">${options(uniq(all, c => [...c.levels]), f.level)}</select>
      <label for="method">Atmospheric correction</label><select id="method" name="method">${options(uniq(all, c => [...c.methods]), f.method, METHODS)}</select>
      <label for="georef">Georeferencing</label><select id="georef" name="georef">${options(uniq(all, c => [c.georeferencing]), f.georef)}</select>
      <label class="check"><input type="checkbox" name="processed" value="1" ${f.processed ? "checked" : ""}> processed only</label>
      <label class="check"><input type="checkbox" name="matchup" value="1" ${f.matchup ? "checked" : ""}> with a matchup</label>
      <p class="mute" id="boxnote"></p></form>
    <div class="mapbox"><div class="map"></div><div class="mapbar"><button type="button" id="globe"></button><button type="button" id="osm">Street map</button><button type="button" id="box">Use this view as area</button>
      <select id="colour" aria-label="Colour by"><option value="satellite">colour: satellite</option><option value="date">date</option><option value="cloud">cloud</option><option value="matchups">matchups</option></select></div>
      <div class="time"><button type="button" id="play" aria-label="Play">▶</button><input type="range" id="slider" min="0" max="1000" value="1000" aria-label="Until"><span id="until"></span></div></div>
    <section class="results" aria-label="Results"><div class="row"><b id="count"></b><button type="button" id="add"></button></div><div id="detail"></div><div class="thumbs" id="list"></div></section></div>`;
  const map = makeMap($(".map")); await ready(map);
  if (!document.body.contains(map.getContainer())) return;
  let chosen = null, shown = [], until = hi, timer = null;
  const form = $(".filters");
  const current = () => { const o = {}; for (const [k, v] of new FormData(form)) if (v) o[k] = v; if (f.bbox) o.bbox = f.bbox; return o; };
  function update(fit) {
    Object.keys(f).forEach(k => k !== "bbox" && delete f[k]); Object.assign(f, current()); if (fixed) f.dataset = fixed;
    const found = all.filter(c => matches(c, f)); shown = found.filter(c => c.ms <= until);
    const keepKeys = FILTERS.filter(k => f[k] && !(fixed && k === "dataset"));
    history.replaceState(null, "", `#/${fixed ? "datasets/" + encodeURIComponent(fixed) : "captures"}${keepKeys.length ? "?" + new URLSearchParams(keepKeys.map(k => [k, f[k]])) : ""}`);
    showOn(map, shown);
    $("#count").textContent = `${shown.length} of ${fixed ? all.filter(c => c.datasets.some(d => d.dataset === fixed)).length : all.length} captures`;
    $("#until").textContent = until >= hi ? "all dates" : "until " + new Date(until).toISOString().slice(0, 10);
    $("#boxnote").innerHTML = f.bbox ? `Area: ${esc(f.bbox.split(",").map(v => (+v).toFixed(1)).join(", "))} <button type="button" id="nobox">remove</button>` : "";
    if (f.bbox) $("#nobox").onclick = () => { delete f.bbox; update(); };
    const add = $("#add"), usable = shown.filter(c => c.processed), allIn = usable.length && usable.every(c => basket.items.has(c.name));
    add.textContent = allIn ? "Remove all from order" : `Add all ${usable.length} to order`; add.disabled = !usable.length;
    add.onclick = () => { toggleBasket(usable.map(c => c.name), !allIn); update(); };
    const list = $("#list"); list.innerHTML = shown.slice(0, 300).map(c => `<button type="button" class="thumb ${chosen === c ? "on" : ""}" data-n="${esc(c.name)}"><div class="pic">${thumb(c)}</div><span>${esc(c.target)}<br>${esc(day(c.time))} ${basket.items.has(c.name) ? "· in order" : ""}</span></button>`).join("") + (shown.length > 300 ? `<p class="mute">and ${shown.length - 300} more: narrow the search</p>` : "");
    list.querySelectorAll("[data-n]").forEach(b => { const c = state.byName.get(b.dataset.n); b.onclick = () => choose(c, true); b.onmouseenter = () => hover(c.name, true); b.onmouseleave = () => hover(c.name, false); });
    if (fit && shown.length) { const b = bounds(shown); if (!b.isEmpty()) map.fitBounds(b, { padding: 60, maxZoom: 6, animate: false }); }
  }
  function hover(name, on) { map.setFeatureState({ source: "fp", id: name }, { hover: on }); }
  function choose(c, fly) {
    chosen = c; drape(map, c, fixed);
    $("#detail").innerHTML = c ? panel(c, fixed) : "";
    if (c) { wirePanel($("#detail"), c, () => update()); $("#detail").scrollIntoView({ block: "nearest" }); if (fly) { const b = bounds([c]); if (!b.isEmpty()) map.fitBounds(b, { padding: 70, maxZoom: 8 }); } }
    document.querySelectorAll(".thumb").forEach(b => b.classList.toggle("on", c && b.dataset.n === c.name));
  }
  form.oninput = () => update(); form.onsubmit = e => { e.preventDefault(); update(true); };
  $("#clear").onclick = () => { delete f.bbox; form.querySelectorAll("input,select").forEach(i => i.type === "checkbox" ? i.checked = false : i.value = ""); update(true); };
  let globe = read("globe", true); const gb = $("#globe");
  const label = () => { gb.textContent = globe ? "Flat map" : "3D globe"; }; label();
  gb.onclick = () => { globe = !globe; setGlobe(map, globe); label(); };
  $("#osm").onclick = e => { const on = map.getLayoutProperty("osm", "visibility") === "none"; map.setLayoutProperty("osm", "visibility", on ? "visible" : "none"); e.target.classList.toggle("on", on); };
  $("#colour").onchange = e => setColour(map, e.target.value);
  $("#box").onclick = () => { const b = map.getBounds(); f.bbox = [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()].map(v => v.toFixed(3)).join(","); update(); };
  $("#slider").oninput = e => { until = e.target.value >= 1000 ? hi : lo + (hi - lo) * e.target.value / 1000; update(); };
  $("#play").onclick = e => {
    if (timer) { clearInterval(timer); timer = null; e.target.textContent = "▶"; return; }
    const s = $("#slider"); if (+s.value >= 1000) s.value = 0; e.target.textContent = "❚❚";
    timer = setInterval(() => { if (!document.body.contains(s)) return clearInterval(timer); s.value = +s.value + 10; s.oninput({ target: s }); if (+s.value >= 1000) { clearInterval(timer); timer = null; e.target.textContent = "▶"; } }, 120);
  };
  const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false });
  for (const layer of ["fp-fill", "point"]) {
    map.on("click", layer, e => choose(state.byName.get(e.features[0].properties.name), false));
    map.on("mousemove", layer, e => { const c = state.byName.get(e.features[0].properties.name); map.getCanvas().style.cursor = "pointer"; popup.setLngLat(e.lngLat).setHTML(`<b>${esc(c.target)}</b><br>${esc(when(c.time))}${c.hasImages ? `<br><img alt="" width="120" src="${url(c, "images/thumb.webp")}">` : ""}`).addTo(map); });
    map.on("mouseleave", layer, () => { map.getCanvas().style.cursor = ""; popup.remove(); });
  }
  map.on("click", "cluster", async e => { const c = e.features[0]; map.easeTo({ center: c.geometry.coordinates, zoom: await map.getSource("pt").getClusterExpansionZoom(c.properties.cluster_id) + 0.5 }); });
  update(true);
}

// ---------------------------------------------------------------- one capture
function facts(c) {
  const pct = v => v == null ? "unknown" : (100 * v).toFixed(0) + "%";
  return `<table><tr><th>Time</th><td>${esc(when(c.time))}</td></tr><tr><th>Satellite</th><td>${esc(c.satellite || "unknown")}</td></tr><tr><th>Target</th><td>${esc(c.target)}</td></tr>
    ${c.processed ? `<tr><th>Centre</th><td>${c.lat}, ${c.lon}</td></tr><tr><th>Georeferencing</th><td>${esc(c.georeferencing)}${c.georeferencing === "direct" ? " (can be km off)" : ""}</td></tr>
    <tr><th>Sun, sensor zenith</th><td>${c.solar_zenith?.toFixed(0)}°, ${c.sensor_zenith?.toFixed(0)}°</td></tr><tr><th>Cloud, land, saturated</th><td>${pct(c.cloud)}, ${pct(c.land)}, ${pct(c.saturated)}</td></tr>` : `<tr><th>Processing</th><td>not processed</td></tr>`}
    <tr><th>Datasets</th><td>${c.datasets.map(d => `<a href="#/datasets/${encodeURIComponent(d.dataset)}">${esc(d.dataset)}</a>${d.matchups ? ` <span class="tag">${d.matchups} matchup${d.matchups > 1 ? "s" : ""}</span>` : ""}`).join(", ")}</td></tr></table>`;
}
function fileTable(c, dataset) {
  return `<table><thead><tr><th>File</th><th>Release</th><th></th></tr></thead>${filesOf(c, dataset).sort((a, b) => a.file < b.file ? -1 : 1).map(p => `<tr><td><a href="${url(c, p.file, dataset)}" download>${esc(kind(p) || p.file)}</a></td><td>${esc(p.release_label || "")}</td><td class="n">${size(p.size)}</td></tr>`).join("")}</table>`;
}
const orderButton = c => c.processed ? `<button type="button" class="primary" data-order>${basket.items.has(c.name) ? "Remove from order" : "Add to order"}</button>` : "";
function panel(c, dataset) {
  const link = `#/${dataset ? "datasets/" + encodeURIComponent(dataset) + "/" : ""}captures/${encodeURIComponent(c.name)}`;
  return `<div class="panel card"><div class="row"><b>${esc(c.name)}</b>${orderButton(c)}</div>${c.hasImages ? `<figure class="pics"><img alt="RGB of ${esc(c.name)}, north up" src="${url(c, "images/map.webp", dataset)}"><figcaption>TOA reflectance RGB, reprojected, north up</figcaption></figure>` : ""}${facts(c)}<p><a href="${link}">Open this capture</a></p></div>`;
}
function wirePanel(el, c, done) { const b = $("[data-order]", el); if (b) b.onclick = () => { toggleBasket([c.name], !basket.items.has(c.name)); b.textContent = basket.items.has(c.name) ? "Remove from order" : "Add to order"; done && done(); }; }
async function capturePage(name, dataset) {
  const c = state.byName.get(name); if (!c) return notFound();
  if (dataset && !c.datasets.some(d => d.dataset === dataset)) return notFound();
  const list = state.captures.filter(x => !dataset || x.datasets.some(d => d.dataset === dataset)), i = list.indexOf(c);
  const to = x => x ? `#/${dataset ? "datasets/" + encodeURIComponent(dataset) + "/" : ""}captures/${encodeURIComponent(x.name)}` : "";
  page.innerHTML = `<div class="capture"><div><div class="row"><h2>${esc(c.name)}</h2>${orderButton(c)}</div>
    <div class="row"><span>${dataset ? `in <a href="#/datasets/${encodeURIComponent(dataset)}">${esc(dataset)}</a>` : `<a href="#/captures">All captures</a>`}</span><span>${list[i - 1] ? `<a href="${to(list[i - 1])}">newer</a>` : ""} ${list[i + 1] ? `<a href="${to(list[i + 1])}">older</a>` : ""}</span></div>
    <div class="mapbox"><div class="map"></div><div class="mapbar"><button type="button" id="globe"></button><button type="button" id="osm">Street map</button><button type="button" id="rgb" class="on">RGB</button></div></div>
    ${c.hasImages ? `<figure style="margin-top:1rem"><img alt="Swath as recorded" style="max-width:100%" src="${url(c, "images/rgb.webp", dataset)}"><figcaption>The swath as recorded (no map projection: no coordinates can be read from it)</figcaption></figure>` : ""}</div>
    <div><h3>About</h3>${facts(c)}${c.datasets.length > 1 && !dataset ? `<p class="mute">Files below are those of dataset ${esc(holder(c).dataset)}; open the capture in another dataset for its files.</p>` : ""}<h3>Files</h3>${c.processed ? fileTable(c, dataset) : "<p class='mute'>Not processed.</p>"}</div></div>`;
  wirePanel(page, c);
  if (c.lon == null) { $(".mapbox").hidden = true; return; }
  const map = makeMap($(".map")); await ready(map); if (!document.body.contains(map.getContainer())) return;
  drape(map, c, dataset); const b = bounds([c]); if (!b.isEmpty()) map.fitBounds(b, { padding: 50, maxZoom: 9, animate: false });
  let globe = read("globe", true); const gb = $("#globe"), label = () => { gb.textContent = globe ? "Flat map" : "3D globe"; }; label();
  gb.onclick = () => { globe = !globe; setGlobe(map, globe); label(); };
  $("#osm").onclick = e => { const on = map.getLayoutProperty("osm", "visibility") === "none"; map.setLayoutProperty("osm", "visibility", on ? "visible" : "none"); e.target.classList.toggle("on", on); };
  $("#rgb").onclick = e => { if (!map.getLayer("rgb")) return; const on = map.getLayoutProperty("rgb", "visibility") === "none"; map.setLayoutProperty("rgb", "visibility", on ? "visible" : "none"); e.target.classList.toggle("on", on); };
}

// ---------------------------------------------------------------- home and datasets
const datasetCard = d => `<div class="card"><h3><a href="#/datasets/${encodeURIComponent(d.name)}">${esc(d.title)}</a></h3><p>${esc(d.description)}</p><p class="mute">${d.captures} captures${d.first ? `, ${day(d.first)} to ${day(d.last)}` : ""}${d.matchups ? `, ${d.matchups} matchups` : ""}</p></div>`;
function home() {
  const processed = state.captures.filter(c => c.processed), newest = processed.slice(0, 12);
  page.innerHTML = `<div class="home"><h1>HYPSO hyperspectral captures</h1><p class="mute">${state.captures.length} captures, ${processed.length} processed, ${state.datasets.length} datasets. Updated ${esc(when(state.built))}.</p>
    <form class="search"><input name="q" aria-label="Search" placeholder="Place, target, capture name or date"><button class="primary">Search</button></form>
    <div class="entries"><a class="entry" href="#/captures"><b>Explore all captures</b>Map, globe, filters and download</a><a class="entry" href="#/datasets"><b>Datasets</b>Captures grouped for a purpose, with their results</a></div>
    <h2>Datasets</h2><div class="cards">${state.datasets.map(datasetCard).join("")}</div>
    <h2>Newest captures</h2><div class="thumbs">${newest.map(c => `<a class="thumb" href="#/captures/${encodeURIComponent(c.name)}"><div class="pic">${thumb(c)}</div><span>${esc(c.target)}<br>${esc(day(c.time))}</span></a>`).join("")}</div></div>`;
  $(".search").onsubmit = e => { e.preventDefault(); location.hash = "#/captures?" + new URLSearchParams({ q: new FormData(e.target).get("q") }); };
}
const datasetsPage = () => { page.innerHTML = `<div class="home"><h1>Datasets</h1><div class="cards">${state.datasets.map(datasetCard).join("")}</div><p><a href="#/captures">All captures, whatever the dataset</a></p></div>`; };
const notFound = () => { page.innerHTML = `<div class="home"><h1>Not found</h1><p>This capture or dataset is not in the catalog. <a href="#/">Home</a></p></div>`; };

function route() {
  maps.forEach(m => m.remove()); maps = [];
  const [path, query] = (location.hash.slice(1) || "/").split("?"), p = path.split("/").filter(Boolean).map(decodeURIComponent), f = Object.fromEntries(new URLSearchParams(query));
  page.scrollTop = 0;
  if (!p.length) home();
  else if (p[0] === "captures" && p.length === 1) explorer(f);
  else if (p[0] === "captures") capturePage(p[1]);
  else if (p[0] === "datasets" && p.length === 1) datasetsPage();
  else if (p[0] === "datasets" && state.datasets.some(d => d.name === p[1])) p[2] === "captures" ? capturePage(p[3], p[1]) : explorer(f, p[1]);
  else notFound();
}
function fail(e) { const box = $("#error"); box.textContent = e.message || e; box.hidden = false; }
window.addEventListener("unhandledrejection", e => fail(e.reason)); window.addEventListener("error", e => fail(e.error || e.message));
$("#basket-button").onclick = showBasket; window.addEventListener("hashchange", () => { const d = $("#basket"); if (d.open) d.close(); route(); });
load().then(() => { keep(); route(); }).catch(fail);
