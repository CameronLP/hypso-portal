// HYPSO Data Portal, targets.js: the capture targets of the last days (Explore, Places, Capture targets), worked out from the
// captures on the HYPSO servers (reports/server_places.json, portal.server_places): each capture there has the point it was
// aimed at. A target is a name with its latest point; captures that landed far from it (processed here, centre more than
// OFF_KM away, or an impossible off-nadir angle) are bad pointing and left out when so chosen.
import { $, esc, read, state } from "./core.js";
import { loadServerPlaces } from "./processing.js";
import { ready } from "./maps.js";

const OFF_KM = 100, OFF_NADIR_MAX = 80, DAYS = [90, 180, 365];
const save = (k, v) => { try { localStorage.setItem("hypso." + k, JSON.stringify(v)); } catch { /* */ } };
const km = (a, b) => { const r = Math.PI / 180, h = Math.sin((b[1] - a[1]) * r / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin((b[0] - a[0]) * r / 2) ** 2; return 12742 * Math.asin(Math.min(1, Math.sqrt(h))); };

/* [{name, lon, lat, n, bad, last, sats}] of the targets captured in the last `days` days, newest first */
export function targetsOf(days, dropBad) {
  const since = Date.now() - days * 86400000, by = new Map();
  for (const [sat, list] of Object.entries(state.serverPlaces || {})) for (const [name, [lat, lon, time, fx]] of Object.entries(list)) {
    const t = Date.parse(time); if (!(t >= since) || !Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const key = name.slice(0, name.lastIndexOf("_")) || name, here = state.byName.get(name);
    const bad = (here?.processed && here.lat != null && km([lon, lat], [here.lon, here.lat]) > OFF_KM) || (fx?.off != null && fx.off > OFF_NADIR_MAX);
    const x = by.get(key) || { name: key, n: 0, bad: 0, last: 0, sats: new Set() }; by.set(key, x);
    if (bad) { x.bad++; if (dropBad) continue; }
    x.n++; x.sats.add(sat); if (t > x.last) Object.assign(x, { last: t, lon, lat });
  }
  return [...by.values()].filter(x => x.n).sort((a, b) => b.last - a.last);
}

/* the section's content, the map layer and the list; `go(name)`: only that target's captures in Explore */
export function wireTargets(map, box, go) {
  let on = read("targetsOn", false), days = read("targetsDays", 180), dropBad = read("targetsDropBad", true), list = [], loaded = false;
  if (!DAYS.includes(days)) days = 180;
  box.innerHTML = `<div class="vgroup"><p class="vsubhead" title="Targets captured lately, from the list of captures on the HYPSO servers">Show on the map</p>
    <label class="check"><input type="checkbox" data-tg="on" ${on ? "checked" : ""}> Capture targets</label>
    <label class="vrow" title="Targets with at least one capture in this time"><span>Captured in the last</span><select data-tg="days">${DAYS.map(d => `<option value="${d}" ${d === days ? "selected" : ""}>${d} days</option>`).join("")}</select></label>
    <label class="check" title="Captures processed here whose centre is more than ${OFF_KM} km from the target, or with an off-nadir angle over ${OFF_NADIR_MAX}°, are not counted (a target with only those is not shown)"><input type="checkbox" data-tg="bad" ${dropBad ? "checked" : ""}> Leave out bad pointing</label>
    <p class="mute small" data-tg="note"></p></div>
    <div class="vgroup placegroup"><p class="vsubhead" title="A click on a target goes there; the number is its captures on the servers in that time">Go to a target</p><label class="check" title="Only the targets on the map as it is now; the list follows the map"><input type="checkbox" class="mineview" ${read("mineInView", false) ? "checked" : ""}> In view only</label><input type="search" placeholder="Find a target" aria-label="Find a target"><ul></ul></div>`;
  const ul = $("ul", box), find = $("input[type=search]", box), inView = $(".mineview", box), note = $("[data-tg=note]", box);
  const tip = new maplibregl.Popup({ closeButton: true, offset: 8 });
  const when = t => new Date(t).toISOString().slice(0, 10).replace(/-/g, "\u2011"), sub = x => `${[...x.sats].join(", ")}, last ${when(x.last)}`;
  const tipAt = x => tip.setLngLat([x.lon, x.lat]).setHTML(`<b>${esc(x.name)}</b><br>${x.n} capture${x.n === 1 ? "" : "s"} in ${days} days${x.bad ? `, ${x.bad} off target` : ""}<br>${esc(sub(x))}`).addTo(map);
  const layer = () => { if (!map.style || !map.getSource("targets")) return;   // !map.style: the map was removed (another page) before the list came map.getSource("targets").setData({ type: "FeatureCollection", features: list.map((x, i) => ({ type: "Feature", id: i, properties: { name: x.name }, geometry: { type: "Point", coordinates: [x.lon, x.lat] } })) });
    for (const id of ["targets", "targets-name"]) map.setLayoutProperty(id, "visibility", on ? "visible" : "none"); };
  const fill = () => { const q = find.value.toLowerCase(), vb = inView.checked ? map.getBounds() : null, l = list.filter(x => (!vb || vb.contains([x.lon, x.lat])) && x.name.toLowerCase().includes(q)).sort((a, b) => a.name.localeCompare(b.name, "en", { numeric: true, sensitivity: "base" }));
    ul.innerHTML = l.length ? l.map(x => `<li class="placerow"><span class="sw tdot"></span><button type="button" class="pname" data-jump="${esc(x.name)}"><b>${esc(x.name)}</b><small class="mute">${esc(sub(x))}</small></button><button type="button" class="small count" data-only="${esc(x.name)}" title="Its captures here in Explore (a click: only those)">${x.n}</button></li>`).join("") : `<li class="mute small">${loaded ? "No target in view / matches that." : "Loading the list of captures on the servers…"}</li>`; };
  const redo = () => { list = loaded ? targetsOf(days, dropBad) : []; const bad = list.reduce((s, x) => s + x.bad, 0);
    note.textContent = !loaded ? "" : !Object.keys(state.serverPlaces || {}).length ? "No list of the captures on the servers yet (Management, Jobs: Places of the captures on the HYPSO servers)." : `${list.length} targets${dropBad && bad ? `; ${bad} captures left out as bad pointing` : ""}.`;
    layer(); fill(); };
  const load = () => { if (loaded) return; loadServerPlaces().then(() => { loaded = true; redo(); }); };
  const addLayers = () => {
    if (!map.getSource("targets")) { map.addSource("targets", { type: "geojson", data: { type: "FeatureCollection", features: [] } }); const before = map.getLayer("sites") ? "sites" : undefined;
      map.addLayer({ id: "targets", type: "circle", source: "targets", layout: { visibility: "none" }, paint: { "circle-color": "#fff", "circle-radius": ["interpolate", ["linear"], ["zoom"], 1, 2.5, 6, 5], "circle-stroke-color": "#0f766e", "circle-stroke-width": 2 } }, before);
      map.addLayer({ id: "targets-name", type: "symbol", source: "targets", minzoom: 5, layout: { visibility: "none", "text-field": ["get", "name"], "text-size": 11, "text-offset": [0, 1.1], "text-anchor": "top", "text-font": ["Open Sans Bold"] }, paint: { "text-color": "#0f766e", "text-halo-color": "#fff", "text-halo-width": 1.5 } }, before);
      map.on("click", "targets", e => { const x = list[e.features[0].id]; if (x) tipAt(x); });
      map.on("mouseenter", "targets", () => { map.getCanvas().style.cursor = "pointer"; }); map.on("mouseleave", "targets", () => { map.getCanvas().style.cursor = ""; }); }
    layer(); };
  if (map.getStyle?.()?.layers?.length) addLayers(); else ready(map).then(addLayers);   /* the style is there (Explore's own layers are): at once; isStyleLoaded is false while tiles load */
  box.closest("details")?.addEventListener("toggle", e => { if (e.target.open) load(); });
  if (on || box.closest("details")?.open) load();
  box.addEventListener("change", e => { const k = e.target.dataset.tg;
    if (k === "on") { on = e.target.checked; save("targetsOn", on); if (on) load(); layer(); }
    else if (k === "days") { days = +e.target.value; save("targetsDays", days); redo(); }
    else if (k === "bad") { dropBad = e.target.checked; save("targetsDropBad", dropBad); redo(); } });
  find.oninput = fill; box.filter = fill; map.on("moveend", () => { if (inView.checked && document.body.contains(box)) fill(); });
  box.onclick = e => { const b = e.target.closest("button"); if (!b) return; const x = list.find(v => v.name === (b.dataset.jump || b.dataset.only)); if (!x) return;
    if (b.dataset.jump) { if (!on) { on = true; save("targetsOn", true); $("[data-tg=on]", box).checked = true; layer(); } map.flyTo({ center: [x.lon, x.lat], zoom: Math.max(6.5, map.getZoom()) }); tipAt(x); } else go(x.name); };
  fill();
  return { set: v => { on = v; save("targetsOn", v); $("[data-tg=on]", box).checked = v; if (v) load(); layer(); }, on: () => on };
}
