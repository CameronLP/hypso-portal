// HYPSO Data Portal, maps.js: the maps (MapLibre): base maps, extras (grid, terrain, labels), the satellite's position, night and stars, pins and regions.
import { $, api, esc, heading, read, state, tilePicture, url } from "./core.js";
import { degrees } from "./explore.js";
import { TB } from "./tables.js";
import { keyHelp } from "../app.js";

// ---------------------------------------------------------------- pointing at a tile shows its picture large; can be turned off
const zooms = () => read("zoom", true);
export const zoomButton = () => `<button type="button" class="zoombtn ${zooms() ? "on" : ""}" data-zoom aria-pressed="${zooms()}" title="Enlarge pictures when pointing at them" aria-label="Enlarge pictures when pointing at them"><svg class="icon" viewBox="0 0 24 24" aria-hidden="true"><circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5M10.5 7.5v6M7.5 10.5h6"/></svg></button>`;
let zoomBox = null, zoomAt = null, zoomTimer;
function zoomOff() { clearTimeout(zoomTimer); zoomAt = null; if (zoomBox) zoomBox.remove(); zoomBox = null; }
document.addEventListener("pointerover", e => {
  const pic = e.target.closest?.(".thumb, .figures figure, .previews a"); if (pic === zoomAt) return; zoomOff();
  if (!pic || e.pointerType !== "mouse" || !zooms()) return;
  const figure = pic.matches(".thumb") ? null : pic.querySelector("img"), c = figure ? null : state.byName.get(pic.dataset.n || decodeURIComponent((pic.getAttribute("href") || "").split("/captures/")[1] || "")); if (!figure && (!c || !c.hasImages)) return;
  zoomAt = pic;
  zoomTimer = setTimeout(() => {
    const img = new Image(); img.alt = "";
    img.onload = () => {
      if (zoomAt !== pic || !document.body.contains(pic)) return;
      const r = pic.getBoundingClientRect(), W = innerWidth, H = innerHeight, gap = 12, side = Math.max(r.left, W - r.right) - 2 * gap, k = Math.min((figure ? 0.86 : 0.68) * H / img.naturalHeight, Math.min(side, figure ? 900 : 560) / img.naturalWidth, figure ? 1.5 : 3); if (side < 160) return;
      const w = img.naturalWidth * k, h = img.naturalHeight * k, box = document.createElement("div"); box.className = "zoomed"; box.innerHTML = `<div class="cap">${figure ? esc(figure.alt || pic.textContent) : heading(c)}</div>`; img.style.width = w + "px"; img.style.height = h + "px"; box.prepend(img); (document.fullscreenElement || document.body).appendChild(box); zoomBox = box;
      const b = box.getBoundingClientRect(), right = W - r.right > r.left; box.style.left = (right ? r.right + gap : r.left - gap - b.width) + "px"; box.style.top = Math.max(8, Math.min(H - b.height - 8, r.top + r.height / 2 - b.height / 2)) + "px";
    };
    img.src = figure ? figure.src : tilePicture(c) || url(c, "images/map.webp");
  }, 300);
});
for (const type of ["scroll", "pointerdown", "wheel"]) document.addEventListener(type, zoomOff, { capture: true, passive: true });
document.addEventListener("pointerleave", zoomOff);
window.addEventListener("hashchange", zoomOff);
document.addEventListener("click", e => { if (e.target.closest("[data-keys]")) keyHelp(); });
document.addEventListener("click", e => {
  if (!e.target.closest("[data-zoom]")) return; const on = !zooms(); try { localStorage.setItem("hypso.zoom", JSON.stringify(on)); } catch { /* */ }
  document.querySelectorAll("[data-zoom]").forEach(b => { b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); });
});

// ---------------------------------------------------------------- map and globe
export const css = v => getComputedStyle(document.documentElement).getPropertyValue(v).trim();
const COLORS = {
  satellite: ["match", ["get", "satellite"], "HYPSO-1", "#e0751a", "HYPSO-2", "#6d4bd1", "#777"],
  cloud: ["case", ["==", ["get", "cloud"], null], "#777", ["interpolate", ["linear"], ["get", "cloud"], 0, "#1f7a4d", 0.5, "#d9a62b", 1, "#9aa5b1"]],
  date: ["interpolate", ["linear"], ["get", "ms"], Date.UTC(2022, 0), "#2b3f8c", Date.UTC(2026, 11), "#f0b429"],
  matchups: ["case", [">", ["get", "matchups"], 0], "#b83280", "#777"],
};
const ON_DARK = ["match", ["get", "satellite"], "HYPSO-1", "#ffb066", "HYPSO-2", "#b9a3ff", "#ccc"];   // the satellites' colours on dark maps
// base maps: "plain" comes with the portal; the others are tiles that the browser loads from elsewhere, so only when chosen
const DEM_TILES = "https://elevation-tiles-prod.s3.amazonaws.com/terrarium/{z}/{x}/{y}.png", DEM_CREDIT = '<a href="https://registry.opendata.aws/terrain-tiles/">Terrain: AWS Terrain Tiles</a> (SRTM, GMTED2010, ETOPO1)';
const BASES = {
  plain: { title: "Plain map" },
  osm: { title: "Street map (OSM)", tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"], maxzoom: 18, by: "© OpenStreetMap contributors" },
  topo: { title: "Topographic (OpenTopoMap)", tiles: ["a", "b", "c"].map(k => `https://${k}.tile.opentopomap.org/{z}/{x}/{y}.png`), maxzoom: 16, by: "© OpenStreetMap contributors, SRTM; style © OpenTopoMap (CC-BY-SA)" },
  blue: { title: "Blue Marble (NASA)", tiles: ["https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/BlueMarble_ShadedRelief_Bathymetry/default/GoogleMapsCompatible_Level8/{z}/{y}/{x}.jpeg"], maxzoom: 8, by: "NASA GIBS, Blue Marble" },
};
// the street map has no dark version: in dark mode it is inverted (with the hues kept); the topographic map and the satellite picture stay
const isDark = () => document.documentElement.dataset.theme === "dark";
export function darkBase(map) {
  if (!map.getLayer("base")) return; const on = isDark() && !["blue", "topo"].includes(map.baseKey), put = (k, v) => map.setPaintProperty("base", "raster-" + k, v);
  put("brightness-min", on ? 0.92 : 0); put("brightness-max", on ? 0.06 : 1); put("hue-rotate", on ? 180 : 0); put("saturation", on ? -0.35 : 0); put("contrast", on ? -0.08 : 0);
}
function setBase(map, key) {
  if (!BASES[key]) key = "plain";
  if (map.getLayer("base")) map.removeLayer("base"); if (map.getSource("base")) map.removeSource("base");
  map.baseKey = key; const b = BASES[key];
  if (b.tiles) { map.addSource("base", { type: "raster", tiles: b.tiles, tileSize: 256, maxzoom: b.maxzoom, attribution: b.by }); map.addLayer({ id: "base", type: "raster", source: "base" }, map.getLayer("night") ? "night" : "fp-fill"); darkBase(map); }
  showColours(map);   // below everything else
  if (map.nightCanvas && nightOn(map)) showNight(map);   // the city lights: with Blue Marble only
  map.polarCtl?.refresh();
}
const baseStart = () => BASES[read("base", "plain")] ? read("base", "plain") : "plain";
export const baseControl = () => `<select id="base" aria-label="Base map">${Object.entries(BASES).map(([k, b]) => `<option value="${k}" ${k === baseStart() ? "selected" : ""}>${b.title}</option>`).join("")}</select>`;
function chooseBase(map, key) { setBase(map, key); try { localStorage.setItem("hypso.base", JSON.stringify(key)); } catch { /* */ } for (const s of document.querySelectorAll("select#base")) s.value = key; }
export function wireBase(map) { setBase(map, baseStart()); const s = $("#base"); if (s) s.onchange = e => chooseBase(map, e.target.value); baseButton(map); }   // without the View menu (the Validation page): the button on the map only
// the base maps also from a button on the map itself (under the zoom buttons), as on most map sites; the same choice as View, Map
function baseButton(map) {
  if (map.baseBox || $(".topbar .tlayers")) return;   /* Explore: in the Layers menu instead (its top bar) */
  const box = map.baseBox = document.createElement("div"); box.className = "maplibregl-ctrl maplibregl-ctrl-group basectl";
  box.innerHTML = `<button type="button" title="Base map; 2D map or 3D globe" aria-label="Base map; 2D map or 3D globe" aria-haspopup="true" aria-expanded="false"><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 6.5 9 4l6 2.5L21 4v13.5L15 20l-6-2.5L3 20z"/><path d="M9 4v13.5M15 6.5V20"/></svg></button><div class="basepick" role="menu" hidden></div>`;
  const btn = box.firstChild, list = box.lastChild;
  const close = () => { list.hidden = true; btn.setAttribute("aria-expanded", "false"); };
  btn.onclick = e => { e.stopPropagation(); if (!list.hidden) return close(); list.innerHTML = `<b>Base map</b>` + Object.entries(BASES).map(([k, b]) => `<button type="button" role="menuitemradio" aria-checked="${k === map.baseKey}" data-k="${k}">${esc(b.title)}</button>`).join("") + `<b>Shape</b>` + [["0", "2D map"], ["1", "3D globe"]].map(([g, w]) => `<button type="button" role="menuitemradio" aria-checked="${String(!!map.isGlobe === (g === "1"))}" data-g="${g}">${w}</button>`).join(""); list.hidden = false; btn.setAttribute("aria-expanded", "true"); };
  list.onclick = e => { e.stopPropagation(); const k = e.target.closest("[data-k]")?.dataset.k, g = e.target.closest("[data-g]")?.dataset.g; if (k) { chooseBase(map, k); close(); } else if (g) { setGlobe(map, g === "1"); close(); } };
  map.getContainer().addEventListener("pointerdown", e => { if (!box.contains(e.target)) close(); });
  box.addEventListener("keydown", e => { if (e.key === "Escape" && !list.hidden) { e.stopPropagation(); e.closedSomething = true; close(); btn.focus(); } });
  map.addControl({ onAdd: () => box, onRemove: () => box.remove() }, "top-right");
}
export function makeMap(el, { globe = read("globe", true), colour = "satellite", day = false } = {}) {   // day: never the night side or the sun (the home page, a capture's own map)
  const map = new maplibregl.Map({
    container: el, attributionControl: { compact: true }, maxZoom: 14, center: [10, 35], zoom: 1.4, canvasContextAttributes: { preserveDrawingBuffer: true },
    style: { version: 8, projection: { type: globe ? "globe" : "mercator" }, sources: {
        land: { type: "geojson", data: state.land, attribution: "Natural Earth, place names © OpenStreetMap contributors" },
        fp: { type: "geojson", data: empty(), promoteId: "name" }, pt: { type: "geojson", data: empty(), cluster: true, clusterRadius: 34, clusterMaxZoom: 4 }, heat: { type: "geojson", data: empty() }, one: { type: "geojson", data: empty() }, peek: { type: "geojson", data: empty() }, mine: { type: "geojson", data: empty() }, sites: { type: "geojson", data: { type: "FeatureCollection", features: state.sites.map(s => ({ type: "Feature", properties: { name: s.name.replace(/_/g, " "), network: s.network }, geometry: { type: "Point", coordinates: [s.lon, s.lat] } })) } } },
      layers: [{ id: "sea", type: "background", paint: { "background-color": css("--sea") } },
        { id: "land", type: "fill", source: "land", paint: { "fill-color": css("--land"), "fill-outline-color": css("--line") } },
        { id: "fp-fill", type: "fill", source: "fp", minzoom: 2.5, paint: { "fill-color": COLORS[colour], "fill-opacity": ["case", ["boolean", ["feature-state", "hover"], false], 0.5, 0.18] } },
        { id: "fp-line", type: "line", source: "fp", minzoom: 2.5, paint: { "line-color": COLORS[colour], "line-width": 1.2 } },
        { id: "heat", type: "heatmap", source: "heat", maxzoom: 10, layout: { visibility: "none" }, paint: { "heatmap-weight": 1, "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 0, 0.12, 4, 0.3, 9, 1.2], "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 0, 22, 3, 34, 6, 45, 9, 60], "heatmap-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.75, 10, 0],
          "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"], 0, "rgba(68,1,84,0)", 0.12, "rgba(68,1,84,0.55)", 0.3, "rgb(59,82,139)", 0.55, "rgb(33,145,140)", 0.8, "rgb(94,201,98)", 1, "rgb(253,231,37)"] } },   /* viridis */
        { id: "cluster", type: "circle", source: "pt", maxzoom: 5, filter: ["has", "point_count"], paint: { "circle-color": "#0b6e8f", "circle-opacity": 0.85, "circle-radius": ["step", ["get", "point_count"], 11, 10, 15, 50, 20] } },
        { id: "point", type: "circle", source: "pt", maxzoom: 5, filter: ["!", ["has", "point_count"]], paint: { "circle-color": COLORS[colour], "circle-radius": 4.5, "circle-stroke-color": "#fff", "circle-stroke-width": 1 } },
        { id: "cluster-count", type: "symbol", source: "pt", maxzoom: 5, filter: ["has", "point_count"], layout: { "text-field": ["to-string", ["get", "point_count"]], "text-font": ["Open Sans Bold"], "text-size": 12, "text-allow-overlap": true, "text-ignore-placement": true }, paint: { "text-color": "#fff" } },
        { id: "one-halo", type: "line", source: "one", paint: { "line-color": "#15222e", "line-width": 5.5, "line-opacity": 0.55 } },
        { id: "one-line", type: "line", source: "one", paint: { "line-color": "#ffb300", "line-width": 3 } },
        { id: "peek-halo", type: "line", source: "peek", paint: { "line-color": "#15222e", "line-width": 6, "line-opacity": 0.6 } },
        { id: "peek-line", type: "line", source: "peek", paint: { "line-color": "#00e5ff", "line-width": 3 } },
        { id: "mine-fill", type: "fill", source: "mine", paint: { "fill-color": ["get", "colour"], "fill-opacity": 0.12 } },
        { id: "mine-line", type: "line", source: "mine", paint: { "line-color": ["get", "colour"], "line-width": 2.2, "line-dasharray": [3, 1.5] } },
        { id: "mine-name", type: "symbol", source: "mine", minzoom: 3, layout: { "text-field": ["get", "name"], "text-font": ["Open Sans Bold"], "text-size": 12 }, paint: { "text-color": ["get", "colour"], "text-halo-color": "#fff", "text-halo-width": 1.4 } },
        { id: "sites", type: "circle", source: "sites", minzoom: 4, paint: { "circle-color": "#fff", "circle-radius": 4, "circle-stroke-color": ["match", ["get", "network"], "WATERHYPERNET", "#1f5fa8", "#d11149"], "circle-stroke-width": 2.5 } }] } });
  map.addControl(new maplibregl.NavigationControl(), "top-right");
  padControl(map);
  // the coordinates under the mouse
  // and the scale of distances (MapLibre's, which follows zoom and latitude), in the same corner
  const where = document.createElement("div"); where.className = "where-mouse"; el.appendChild(where); const xy = document.createElement("span"); xy.className = "xy"; xy.hidden = true;
  const scale = new maplibregl.ScaleControl({ maxWidth: 110, unit: "metric" }); map.addControl(scale, "bottom-left"); const bar = scale._container; if (bar) where.appendChild(bar); where.appendChild(xy);
  map.showScale = () => { if (bar) bar.hidden = !extras().scale; where.hidden = (!bar || bar.hidden) && xy.hidden; }; map.showScale();
  map.on("mousemove", e => { const { lng, lat } = e.lngLat.wrap(); xy.hidden = !extras().coords || !isFinite(lat); if (!xy.hidden) { const h = map.getTerrain?.() ? map.queryTerrainElevation?.(e.lngLat) : null; xy.textContent = `${degrees(lat, "N", "S")}, ${degrees(lng, "E", "W")}${h != null && isFinite(h) ? `, ${Math.round(h / (map.getTerrain().exaggeration || 1))} m` : ""}`; } map.showScale(); }); map.on("mouseout", () => { xy.hidden = true; map.showScale(); });
  const fold = () => el.querySelector(".maplibregl-ctrl-attrib")?.classList.remove("maplibregl-compact-show"); map.once("load", () => setTimeout(fold, 30)); map.once("idle", fold);   // the credits: a click on the dot
  const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 8 });
  map.on("mouseenter", "sites", e => tip.setLngLat(e.features[0].geometry.coordinates).setHTML(`<b>${esc(e.features[0].properties.network)}</b><br>${esc(e.features[0].properties.name)}`).addTo(map));
  map.on("mouseleave", "sites", () => tip.remove());
  map.isGlobe = globe; state.maps.push(map); ready(map).then(() => state.maps.includes(map) && addExtras(map));
  map.dayOnly = day; return map;
}
// latitude and longitude lines, and names (Natural Earth, from the portal itself): options of every map
// the Show menu keeps its choices for maps, and apart for the gallery (which starts with those of the maps)
export const EXTRAS = { key: "extras", hidden: "outlinesHidden" };
/* touch: the browser also sends mouse-over to what is under the finger when a tap ends (e.g. a tile that slid there as the
   drawer opened); pointing previews are for a mouse only, so they are ignored just after a touch */
let touchedAt = 0;
addEventListener("pointerdown", e => { if (e.pointerType && e.pointerType !== "mouse") touchedAt = Date.now(); }, true);
addEventListener("touchstart", () => { touchedAt = Date.now(); }, { capture: true, passive: true });
export const noHover = matchMedia("(hover: none)"), byTouch = () => noHover.matches || Date.now() - touchedAt < 1000;   /* phones and tablets: never */
export const kept = () => { const x = read(EXTRAS.key, null) ?? read("extras", {}); if (x.chosenColour === "#ffd23f") delete x.chosenColour; if (x.rgbFocus) { x.focus ??= "pictures"; delete x.rgbFocus; } return x; };   // the old usual colour
export const EXTRA_DEFAULTS = { nearOnly: false, nearKm: 500, pins: "off", dense: "fade", grid: false, labels: false, sites: true, density: "normal", dots: true, counts: true, heat: false, heatOpacity: 1, marksAway: true, sideAuto: true, tickTint: true, tickLine: true, tickColour: "#38bdf8", outlineOpacity: 1, rgbMost: 40, focus: "off", noOverlap: false, gridText: true, space: true, night: false, sun: false, coords: true, pad: true, scale: true, me: false, chosen: true, openOnly: true, pointed: true, pointedColour: "#00e5ff", dotColour: "#0b6e8f", outlineColour: null, chosenColour: "#ffb300", shade: true, shadeColour: null, shadeStrength: 0.7, pointTip: false, air: 0.5 };
export const extras = () => ({ ...EXTRA_DEFAULTS, ...kept() });
let names = null;                              // loaded when first wanted
const GRID_STEPS = [[2, 30], [3.2, 15], [4.4, 10], [5.4, 5], [6.6, 2], [7.8, 1], [9, 0.5], [10, 0.2], [99, 0.1]];
const GRID_SIZES = GRID_STEPS.map(g => g[1]), DENSITIES = [["sparse", "Sparse"], ["normal", "Normal"], ["dense", "Dense"], ["very", "Very dense"], ...GRID_SIZES.map(v => [String(v), `Every ${v}°`])];
function gridStep(map) {                     // by zoom and density, or fixed; never more than about 60 lines across the view
  const z = map.getZoom(), d = extras().density, b = map.getBounds(), k = { sparse: -1, normal: 0, dense: 1, very: 2 }[d], at = GRID_STEPS.findIndex(g => z < g[0]);
  const want = k == null ? +d || 10 : GRID_SIZES[Math.max(0, Math.min(GRID_SIZES.length - 1, at + k))], least = Math.min(180, Math.max(b.getEast() - b.getWest(), b.getNorth() - b.getSouth())) / 60;
  return Math.max(want, Math.min(...GRID_SIZES.filter(v => v >= least)));
}
function gridLines(map) {
  const step = gridStep(map), all = step >= 5, b = map.getBounds(), down = v => Math.floor(v / step) * step, up = v => Math.ceil(v / step) * step, f = v => +v.toFixed(1);
  let w = -180, e = 180, so = -90 + step, n = 90 - step; if (!all) { const cx = map.getCenter().lng, half = Math.min(60, Math.max(b.getEast() - cx, cx - b.getWest()) + step); w = down(cx - half); e = up(cx + half); so = Math.max(-85, down(b.getSouth() - step)); n = Math.min(85, up(b.getNorth() + step)); }
  const fine = Math.min(step, 2), out = [], line = (coords, label) => out.push({ type: "Feature", properties: { label }, geometry: { type: "LineString", coordinates: coords } }), run = (a, z) => { const r = []; for (let v = a; v < z - 1e-9; v += fine) r.push(v); r.push(z); return r; };
  for (let x = w; x < e + (all ? -1e-9 : 1e-9); x += step) { const k = ((f(x) + 540) % 360) - 180, v = Math.abs(f(k)); line(run(all ? -85 : so, all ? 85 : n).map(y => [x, y]), v === 0 || v === 180 ? `${v}°` : `${v}° ${k < 0 ? "W" : "E"}`); }
  for (let y = so; y <= n + 1e-9; y += step) { const v = Math.abs(f(y)); line(run(w, e).map(x => [x, y]), v ? `${v}° ${y < 0 ? "S" : "N"}` : "0°"); }
  return { type: "FeatureCollection", features: out };
}
function addExtras(map) {
  if (map.getSource("grid")) return;
  map.addSource("grid", { type: "geojson", data: empty() }); map.addSource("names", { type: "geojson", data: empty(), attribution: "Names: Natural Earth" });
  const font = ["Open Sans Regular"], text = { "text-color": "#1b2a36", "text-halo-color": "#ffffffd9", "text-halo-width": 1.6 }, zoom = ["zoom"];
  map.addLayer({ id: "grid", type: "line", source: "grid", paint: { "line-color": "#4b6373", "line-opacity": 0.55, "line-width": 0.8 } });
  map.addLayer({ id: "grid-text", type: "symbol", source: "grid", layout: { "symbol-placement": "line", "symbol-spacing": 320, "text-field": ["get", "label"], "text-font": font, "text-size": 11, "text-max-angle": 60 }, paint: text });
  const layer = (id, kind, min, max, filter, layout, paint = {}) => map.addLayer({ id, type: "symbol", source: "names", minzoom: min, maxzoom: max, filter: ["all", ["==", ["get", "kind"], kind], ...filter], layout: { "text-field": ["get", "name"], "text-font": font, "symbol-sort-key": ["get", "rank"], "text-max-width": 8, "text-padding": 4, ...layout }, paint: { ...text, ...paint } });
  layer("name-sea", "s", 0, 9, [["<=", ["get", "rank"], ["step", zoom, 1, 3, 3, 4.5, 5, 6, 9]]], { "text-size": 12, "text-letter-spacing": 0.08 }, { "text-color": "#2c6a8c" });
  layer("name-country", "c", 1, 7, [["<=", ["get", "rank"], ["+", zoom, 1.5]]], { "text-size": ["interpolate", ["linear"], zoom, 1, 10, 5, 14], "text-transform": "uppercase", "text-letter-spacing": 0.05 });
  layer("name-place", "p", 3.5, 24, [["<=", ["get", "rank"], ["step", zoom, 1, 4.5, 2, 5.2, 3, 6, 4, 7, 10]]], { "text-size": 12, "text-anchor": "left", "text-offset": [0.5, 0] });
  map.addLayer({ id: "place-dot", type: "circle", source: "names", minzoom: 3.5, filter: ["all", ["==", ["get", "kind"], "p"], ["<=", ["get", "rank"], ["step", zoom, 1, 4.5, 2, 5.2, 3, 6, 4, 7, 10]]], paint: { "circle-radius": 2.2, "circle-color": "#1b2a36", "circle-stroke-color": "#fff", "circle-stroke-width": 1 } }, "name-sea");
  map.on("moveend", () => extras().grid && map.getSource("grid").setData(gridLines(map)));
  /* the height of the ground (and the sea floor): AWS Terrain Tiles (Terrarium), from SRTM, GMTED2010 and ETOPO1; asked for only when on.
     Two sources, as MapLibre advises: one for the terrain, one for the hillshade. TODO (TODO.md): our own tiles from Copernicus GLO-30 */
  const dem = { type: "raster-dem", tiles: [DEM_TILES], tileSize: 256, maxzoom: 15, encoding: "terrarium", attribution: DEM_CREDIT };
  map.addSource("dem", dem); map.addSource("dem-shade", { ...dem });
  map.addLayer({ id: "hillshade", type: "hillshade", source: "dem-shade", layout: { visibility: "none" }, paint: { "hillshade-exaggeration": 0.45, "hillshade-shadow-color": "#0b1620", "hillshade-highlight-color": "#ffffff" } }, map.getLayer("fp-fill") ? "fp-fill" : undefined);
  showExtras(map); showColours(map); showSpace(map); showMe(map); showNight(map);
}
/* the height of the ground: one choice for every map and view (hypso.terrain), not per view as the rest of View: Heights
   (none, or where the heights come from), then hillshade and 3D terrain, which need heights. Before 2026-12-06 kept in hypso.extras */
const DEM_SOURCES = [["none", "None"], ["aws", "AWS Terrain Tiles (SRTM, GMTED2010, ETOPO1)"], ["copernicus", "Copernicus GLO-30 (not yet available)", true]];
function terrainSet() {
  const t = read("terrain", null); if (t) return { dem: "none", hillshade: true, terrain: false, relief: 1.5, ...t };
  const old = read("extras", {}); return { dem: old.terrain || old.hillshade ? "aws" : "none", hillshade: old.hillshade ?? true, terrain: !!old.terrain, relief: old.relief || 1.5 };
}
const terrainNow = () => { const t = terrainSet(), on = DEM_SOURCES.some(([k, , off]) => k === t.dem && k !== "none" && !off); return { shade: on && !!t.hillshade, d3: on && !!t.terrain, relief: +t.relief || 1.5 }; };
function terrainControls() {                    // every Terrain menu on the page shows the same
  const t = terrainSet(), on = t.dem !== "none";
  document.querySelectorAll(".terrainset").forEach(box => {
    $("[data-demsource]", box).value = t.dem;
    box.querySelectorAll("[data-terrain]").forEach(i => { i.checked = !!t[i.dataset.terrain]; i.disabled = !on; i.closest("label").classList.toggle("off", !on); i.closest("label").title = on ? i.dataset.tip : "Choose where the heights come from first"; });
    const rel = $("[data-relief]", box); rel.value = t.relief; $("[data-reliefv]", box).textContent = t.relief; rel.closest("label").hidden = !(on && t.terrain);
  });
}
function wireTerrain(d) {
  const box = $(".terrainset", d); if (!box) return;
  const put = v => { try { localStorage.setItem("hypso.terrain", JSON.stringify({ ...terrainSet(), ...v })); } catch { /* */ } terrainControls(); state.maps.forEach(showExtras); };
  $("[data-demsource]", box).onchange = e => put({ dem: e.target.value });
  box.querySelectorAll("[data-terrain]").forEach(i => i.onchange = () => put({ [i.dataset.terrain]: i.checked }));
  $("[data-relief]", box).oninput = e => put({ relief: +e.target.value });
  terrainControls();
}
export async function showExtras(map) {
  map.showScale?.(); const x = extras(); if (!map.getSource("grid")) return;
  const tn = terrainNow(); if (map.getLayer("hillshade")) map.setLayoutProperty("hillshade", "visibility", tn.shade ? "visible" : "none");
  if (map.getSource("dem")) { const want = tn.d3 ? { source: "dem", exaggeration: tn.relief } : null, now = map.getTerrain?.(); if (!want !== !now || (want && now.exaggeration !== want.exaggeration)) map.setTerrain(want); }
  for (const [l, v] of [["grid", x.grid], ["grid-text", x.grid && x.gridText]]) map.setLayoutProperty(l, "visibility", v ? "visible" : "none"); if (x.grid) map.getSource("grid").setData(gridLines(map));
  for (const l of ["name-sea", "name-country", "name-place", "place-dot"]) map.setLayoutProperty(l, "visibility", x.labels ? "visible" : "none");
  if (x.labels) { names ||= fetch("vendor/labels.json").then(r => r.json()).then(l => ({ type: "FeatureCollection", features: l.map(([kind, name, lon, lat, rank]) => ({ type: "Feature", properties: { kind, name, rank }, geometry: { type: "Point", coordinates: [lon, lat] } })) })).catch(() => { names = null; return empty(); }); const data = await names; if (state.maps.includes(map)) map.getSource("names").setData(data); }
}
export const empty = () => ({ type: "FeatureCollection", features: [] });
export const ready = map => map.isStyleLoaded() ? Promise.resolve() : new Promise(r => map.once("load", r));
function project(map, globe) { if (!globe) map.polarCtl?.off(); map.setProjection({ type: globe ? "globe" : "mercator" }); map.isGlobe = globe; showSpace(map); }
function setGlobe(map, on) { project(map, on); try { localStorage.setItem("hypso.globe", JSON.stringify(on)); } catch { /* */ } dispatchEvent(new Event("hypso-globe")); }
// the same button on every map: globe or flat, kept for all
// the view options on a map can be folded; kept for all maps
// controls above, the map below; "Wide" gives it the whole width (kept for both pages)
// the bar above a map (all maps but Explore's): Map, Captures, Tools and Places, as the folds of Explore's View and Places tabs
const barMenu = (title, body) => `<details class="barmenu"><summary>${title}</summary><div>${body}</div></details>`;
export const mapBox = (player, more, inner) => { const x = showParts(...more); return `<div class="lbar">${player}<span class="grow"></span><button type="button" class="widen"></button><div class="showmenu barmenus">${barMenu("Map", `<label class="vrow"><span>Base map</span>${baseControl()}</label><div class="vrow"><span>Shape</span><button type="button" id="lglobe"></button></div>${x.map}`)}${barMenu("Terrain", x.terrain)}${barMenu("Captures", x.captures)}${barMenu("Tools", x.tools + x.reset)}</div>${GOTO}<span class="lselects">${inner.selects}</span></div><div class="lmap"><div class="map"></div><div class="maplegend" hidden></div>${inner.over || ""}</div>` };
// arrow buttons on the map, under the zoom: move (held: on and on), turn and tilt; folded to one button (remembered), or
// hidden altogether in Show ("arrow buttons on the map"); not in satellite view, where the satellite moves the camera
// Layers (the map in Explore): whole groups hidden and shown at once, H for the captures. What is drawn within a group stays
// as set under View; a hidden group comes back as it was. The first four are held here: every change of a layer's visibility
// goes through a gate that keeps a hidden group hidden; the others are View's own switches (the same setting, both places).
const LAYERS = [["captures", "Captures", "outlines, shading, dots, numbers, pins, heatmap, dense areas", ["fp-fill", "fp-line", "cluster", "point", "cluster-count", "heat", "pins"], "nocaptures"],
  ["pictures", "Pictures", "the RGB pictures on the map", [], "nopictures"], ["selected", "Selected", "the outlines of the selected captures", ["tick-fill", "tick-line", "tick-pt"], "noselected"],
  ["mine", "My places", "your own pins and areas", ["mine-fill", "mine-line", "mine-name"], "nomine"], ["sites", "Calibration sites", "AERONET-OC (red) and WATERHYPERNET (blue) sites", ["sites"], "nosites"], ["satnow", "HYPSO now", "where the satellites are, with their track 50 min back and ahead", ["satnow-past", "satnow-next", "satnow-dot", "satnow-name", "satnow-3d", "satnow-hit"], "nosatnow"]];
// set elsewhere: in the Layers menu only a shortcut to their home (one place per setting), saying whether they are on
const VIEW_LAYERS = [["tip", "Name and picture", "Look › Captures", "view", '[data-show="pointTip"]', () => !!extras().pointTip], ["labels", "Place names", "Look › Map", "view", '[data-show="labels"]', () => !!extras().labels],
  ["grid", "Grid", "Look › Map", "view", '[data-show="grid"]', () => !!extras().grid], ["night", "Night side", "Look › Map", "view", '[data-show="night"]', () => !!extras().night],
  ["satnow", "HYPSO now", "Tools", "mosaic", "[data-satnowon]", () => !layersOff().has("satnow")], ["targets", "Capture targets", "Places", "places", '[data-tg="on"]', () => !!read("targetsOn", false)]];
export const layersOff = () => new Set(read("layersOff", [])), capsOff = () => layersOff().has("captures");
function orbitOf(s) {                          // where a satellite is at a time (ms), from its TLE: SGP4's secular J2/J4 terms and the drag of line 1; a few km off
  const f = (l, a, b) => +s[l].slice(a, b), D = Math.PI / 180, J2 = 1.082616e-3, J4 = -1.65597e-6, XKE = 60 / Math.sqrt(6378.135 ** 3 / 398600.8), RE = 6378.135;
  const yy = f("line1", 18, 20), t0 = Date.UTC(yy < 57 ? 2000 + yy : 1900 + yy, 0, 1) + (f("line1", 20, 32) - 1) * 864e5, ndot = +s.line1.slice(33, 43);
  const i = f("line2", 8, 16) * D, O0 = f("line2", 17, 25) * D, e = +("." + s.line2.slice(26, 33).trim()), w0 = f("line2", 34, 42) * D, M0 = f("line2", 43, 51) * D, n0 = f("line2", 52, 63) * 2 * Math.PI / 1440;
  const c = Math.cos(i), c2 = c * c, b2 = 1 - e * e, b = Math.sqrt(b2), a1 = (XKE / n0) ** (2 / 3), d1 = 0.75 * J2 * (3 * c2 - 1) / (b * b2 * a1 * a1), a0 = a1 * (1 - d1 / 3 - d1 * d1 - 134 / 81 * d1 ** 3), d0 = 0.75 * J2 * (3 * c2 - 1) / (b * b2 * a0 * a0);
  const n = n0 / (1 + d0), a = a0 / (1 - d0), pin = 1 / (a * a * b2 * b2), t1 = 1.5 * J2 * pin * n, t2 = 0.5 * t1 * J2 * pin, t3 = -0.46875 * J4 * pin * pin * n;
  const Md = n + 0.5 * t1 * b * (3 * c2 - 1) + 0.0625 * t2 * b * (13 - 78 * c2 + 137 * c2 * c2), wd = -0.5 * t1 * (1 - 5 * c2) + 0.0625 * t2 * (7 - 114 * c2 + 395 * c2 * c2) + t3 * (3 - 36 * c2 + 49 * c2 * c2), Od = (-t1 + (0.5 * t2 * (4 - 19 * c2) + 2 * t3 * (3 - 7 * c2))) * c;
  return ms => {
    const m = (ms - t0) / 6e4, M = M0 + Md * m + 2 * Math.PI * ndot * (m / 1440) ** 2, w = w0 + wd * m, O = O0 + Od * m; let E = M;
    for (let k = 0; k < 8; k++) E -= (E - e * Math.sin(E) - M) / (1 - e * Math.cos(E));
    const r = a * (1 - e * Math.cos(E)) * RE, v = 2 * Math.atan2(Math.sqrt(1 + e) * Math.sin(E / 2), Math.sqrt(1 - e) * Math.cos(E / 2)), u = w + v;
    const x = r * (Math.cos(O) * Math.cos(u) - Math.sin(O) * Math.sin(u) * c), y = r * (Math.sin(O) * Math.cos(u) + Math.cos(O) * Math.sin(u) * c), z = r * Math.sin(u) * Math.sin(i);
    const T = (ms / 864e5 + 2440587.5 - 2451545) / 36525, g = ((67310.54841 + (876600 * 3600 + 8640184.812866) * T + 0.093104 * T * T) % 86400) / 240;
    const lon = ((Math.atan2(y, x) / D - g) % 360 + 540) % 360 - 180, gc = Math.asin(z / r), lat = Math.atan(Math.tan(gc) / (1 - 1 / 298.257) ** 2) / D;
    return [lon, lat, r - RE * (1 - Math.sin(gc) ** 2 / 298.257)];
  };
}
export const CRAFT = `<div class="craft"><i class="f top"><b></b><b></b></i><i class="f bottom"><b></b></i><i class="f fore"></i><i class="f aft"></i><i class="f right"></i><i class="f left"></i><i class="wing r"><i class="cells"></i><i class="back"></i></i><i class="wing l"><i class="cells"></i><i class="back"></i></i><i class="ant a1"></i><i class="ant a2"></i><i class="ant a3"></i><i class="ant a4"></i><i class="fov" hidden></i></div>`;   // HYPSO as drawn in the Satellite view (and over the map in Explore)
function satState(s, ms = Date.now()) {         // where it is, how high and fast, which way, in sunlight or not, the local time below
  const [lon, lat, alt] = s.at(ms), [lon2, lat2] = s.at(ms + 1000), D = Math.PI / 180, R = 6371, dl = (lon2 - lon) * D;
  const hd = (Math.atan2(Math.sin(dl) * Math.cos(lat2 * D), Math.cos(lat * D) * Math.sin(lat2 * D) - Math.sin(lat * D) * Math.cos(lat2 * D) * Math.cos(dl)) / D + 360) % 360;
  const ground = 2 * R * Math.asin(Math.sqrt(Math.sin((lat2 - lat) * D / 2) ** 2 + Math.cos(lat * D) * Math.cos(lat2 * D) * Math.sin(dl / 2) ** 2)), period = 1440 / +s.line2.slice(52, 63), orbital = 2 * Math.PI * (6378.137 + alt) / (period * 60);
  const sun = sunAt(ms), U = Math.sin(lat * D) * Math.sin(sun.lat * D) + Math.cos(lat * D) * Math.cos(sun.lat * D) * Math.cos((lon - sun.lon) * D);
  return { lon, lat, alt, hd, ground, orbital, period, up: lat2 > lat, lit: !(U < 0 && Math.sqrt(1 - U * U) < R / (R + alt)), sunUp: sunHeight(sun, lat, lon), lt: ((12 + (lon - sun.lon) / 15) % 24 + 24) % 24, age: (ms - Date.parse(s.epoch)) / 36e5 };
}
export const hhmm = h => `${String(Math.floor(h)).padStart(2, "0")}:${String(Math.floor(h % 1 * 60)).padStart(2, "0")}`;
export const satRows = (s, ms = Date.now()) => { const x = satState(s, ms); return [`${degrees(x.lat, "N", "S")}, ${degrees(x.lon, "E", "W")}`, `${Math.round(x.alt)} km up · ${x.orbital.toFixed(2)} km/s (${x.ground.toFixed(2)} over the ground)`,
  `${x.up ? "Ascending (northward)" : "Descending (southward)"} · heading ${Math.round(x.hd)}° · one orbit ${x.period.toFixed(1)} min`, `${x.lit ? "In sunlight" : "In the Earth's shadow"} · below: ${hhmm(x.lt)} local solar time, sun ${Math.abs(Math.round(x.sunUp))}° ${x.sunUp >= 0 ? "up" : "down"}`, `Orbit elements ${Math.round(x.age)} h old (CelesTrak); a few km off`]; };
let tleLoad = null;
export const tleNow = () => (tleLoad ||= fetch("reports/tle.json").then(r => r.ok ? r.json() : null).catch(() => null).then(x => (x?.satellites || []).filter(s => Date.now() - Date.parse(s.epoch) < 30 * 864e5).map(s => ({ ...s, at: orbitOf(s) })))).then(l => { setTimeout(() => { tleLoad = null; }, 36e5); return l; });
export const satFly = () => { try { localStorage.setItem("hypso.gallery", JSON.stringify({ ...read("gallery", {}), strack: "live" })); } catch { /* */ } dispatchEvent(new Event("hypso-satfly")); };   /* a gallery already open takes it too */   // the Satellite view, flying with HYPSO-2 now
export const satNowSet = () => ({ look: "3d", span: 50, side: "both", stalk: true, dot: true, model: "hypso", ground: true, orbit: true, colour: "#f472b6", craft: "#ffffff", ...read("satnow", {}) });   // the View tab's HYPSO now: 3d, 2d or track (only the ground track); minutes of track each way (0 none) and which way; in 3D the line down, the dot below and the shape
/* a map nobody sees: the tab in the background, or covered (the table over the explorer's map); its timers then skip their redraws */
function unseen(map) {
  if (document.hidden) return true; const r = map.getContainer().getBoundingClientRect(); if (!r.width || !r.height) return true;
  const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return !!top && !map.getContainer().contains(top) && !!top.closest(".tableview");
}
export function satNow(map) {                       // where the HYPSO satellites are now, and their track 50 minutes back and ahead (reports/tle.json, from CelesTrak)
  tleNow().then(sats => {
    if (!sats.length || !map.style) return; let at0 = Date.now(), pinned = null;
    map.addSource("satnow", { type: "geojson", data: empty() });
    map.addLayer({ id: "satnow-past", type: "line", source: "satnow", filter: ["==", ["get", "part"], "past"], paint: { "line-color": "#f472b6", "line-width": 1.6, "line-opacity": 0.55 } });
    map.addLayer({ id: "satnow-next", type: "line", source: "satnow", filter: ["==", ["get", "part"], "next"], paint: { "line-color": "#f472b6", "line-width": 1.6, "line-opacity": 0.8, "line-dasharray": [2, 2] } });
    map.addLayer({ id: "satnow-dot", type: "circle", source: "satnow", filter: ["==", ["get", "part"], "now"], paint: { "circle-color": "#f472b6", "circle-radius": 7, "circle-stroke-color": "#fff", "circle-stroke-width": 2 } });
    map.addLayer({ id: "satnow-hit", type: "line", source: "satnow", filter: ["in", ["get", "part"], ["literal", ["past", "next"]]], paint: { "line-color": "#000", "line-width": 14, "line-opacity": 0 } });   /* wide and unseen: for the mouse */
    map.addSource("satnow3d", { type: "geojson", data: empty() });   /* in 3D: a stalk up to the satellite at its height, and its orbit there as a ribbon (seen once the map is tilted) */
    map.addLayer({ id: "satnow-3d", type: "fill-extrusion", source: "satnow3d", paint: { "fill-extrusion-color": ["get", "colour"], "fill-extrusion-base": ["get", "base"], "fill-extrusion-height": ["get", "top"], "fill-extrusion-opacity": 0.85 } });
    map.addLayer({ id: "satnow-name", type: "symbol", source: "satnow", filter: ["==", ["get", "part"], "name"], layout: { "text-field": ["concat", ["get", "name"], " · ", ["to-string", ["get", "alt"]], " km"], "text-font": ["Open Sans Bold"], "text-size": 12, "text-offset": [0, -1.4], "text-allow-overlap": true }, paint: { "text-color": "#fff", "text-halo-color": "#831843", "text-halo-width": 1.6 } });
    const track = (s, a, b) => { const lines = [[]]; let last = null; for (let m = a; m <= b; m += 0.5) { const [lon, lat] = s.at(Date.now() + m * 6e4); if (last != null && Math.abs(lon - last) > 180) lines.push([]); lines[lines.length - 1].push([lon, lat]); last = lon; } return lines.filter(l => l.length > 1); };
    const inSat = () => !!map.getContainer().closest("[data-sat]"), flying = () => inSat() && map.satLiveOn;   /* the Satellite view draws its own craft */
    const gone = () => !map.style || !document.body.contains(map.getContainer()), draw = () => { if (gone()) return clearInterval(tick); if (document.hidden || !map.getSource("satnow")) return;
      map.getSource("satnow").setData({ type: "FeatureCollection", features: sats.flatMap(s => { const [lon, lat, alt] = s.at(Date.now()), { look, span, side, dot, ground } = satNowSet(), up = look === "3d" && map.getPitch() > 8, pt = { type: "Point", coordinates: [lon, lat] };
        return [...look === "track" || flying() ? [] : [{ type: "Feature", properties: { part: "name", name: s.name, alt: Math.round(alt) }, geometry: pt }, ...up && !dot ? [] : [{ type: "Feature", properties: { part: "now", name: s.name, alt: Math.round(alt) }, geometry: pt }]], ...span && ground && side !== "next" ? [{ type: "Feature", properties: { part: "past" }, geometry: { type: "MultiLineString", coordinates: track(s, -span, 0) } }] : [], ...span && ground && side !== "past" ? [{ type: "Feature", properties: { part: "next" }, geometry: { type: "MultiLineString", coordinates: track(s, 0, span) } }] : []]; }) }); };
    const box = (lon, lat, km) => { const dy = km / 110.57, dx = Math.min(km / (111.32 * Math.max(0.05, Math.cos(lat * Math.PI / 180))), 179.9 - Math.abs(lon)); lat = Math.max(-89.5 + dy, Math.min(89.5 - dy, lat)); return [[[lon - dx, lat - dy], [lon + dx, lat - dy], [lon + dx, lat + dy], [lon - dx, lat + dy], [lon - dx, lat - dy]]]; };
    /* shapes on the ground's scale (km east and north of the point, turned to the heading h), raised between two heights (km) */
    const at = (lon, lat, e, n, h = 0) => { const c = Math.cos(h), sn = Math.sin(h), E = e * c + n * sn, N = -e * sn + n * c; return [lon + E / (111.32 * Math.max(0.05, Math.cos(lat * Math.PI / 180))), Math.max(-89.9, Math.min(89.9, lat + N / 110.57))]; };
    const ring = (lon, lat, r, k = 24, turn0 = 0) => { const pts = []; for (let j = 0; j <= k; j++) { const a = (j % k) / k * 2 * Math.PI + turn0 * Math.PI / 180; pts.push(at(lon, lat, r * Math.cos(a), r * Math.sin(a))); } return [pts]; };
    const rect = (lon, lat, e0, e1, n0, n1, h) => [[[e0, n0], [e1, n0], [e1, n1], [e0, n1], [e0, n0]].map(([e, n]) => at(lon, lat, e, n, h))];
    const prism = (lon, lat, b, t, coordinates, colour) => ({ type: "Feature", properties: { colour, base: b * 1000, top: t * 1000 }, geometry: { type: "Polygon", coordinates } });
    const shape = (m, lon, lat, alt, h, col) => Math.abs(lon) > 179 || m === "hypso" || m === "point" ? [] : m === "box" ? [prism(lon, lat, alt - 12, alt + 12, rect(lon, lat, -14, 14, -14, 14, h), col)]
      : m === "ball" ? [-3, -2, -1, 0, 1, 2, 3].map(k => prism(lon, lat, alt + k * 4 - 2, alt + k * 4 + 2, ring(lon, lat, 15 * Math.sqrt(Math.max(0.05, 1 - (k / 3.6) ** 2))), col))
      : [prism(lon, lat, alt - 8, alt + 8, rect(lon, lat, -7, 7, -9, 9, h), col), prism(lon, lat, alt - 1.2, alt + 1.2, rect(lon, lat, 8, 46, -7, 7, h), "#eab308"), prism(lon, lat, alt - 1.2, alt + 1.2, rect(lon, lat, -46, -8, -7, 7, h), "#eab308")];   /* HYPSO: a body and its two solar panels across the track */
    const darker = c => { const n = parseInt(c.slice(1), 16); return "#" + [16, 8, 0].map(k => Math.round(((n >> k) & 255) * 0.62).toString(16).padStart(2, "0")).join(""); };
    const paint = () => { const { colour, craft } = satNowSet(); for (const id of ["satnow-past", "satnow-next"]) map.setPaintProperty(id, "line-color", colour); map.setPaintProperty("satnow-dot", "circle-color", colour); map.setPaintProperty("satnow-dot", "circle-stroke-color", craft); map.setPaintProperty("satnow-name", "text-halo-color", darker(darker(colour))); };
    const ribbon = (s, a, b, colour) => { const out = []; let q = s.at(Date.now() + a * 6e4); for (let m = a + 0.5; m <= b; m += 0.5) { const r = s.at(Date.now() + m * 6e4); if (Math.abs(r[0] - q[0]) < 180 && Math.abs(r[0]) < 179.5 && Math.abs(q[0]) < 179.5) { const k = 4 / 111.32, dx = r[0] - q[0], dy = r[1] - q[1], l = Math.hypot(dx, dy) || 1, nx = -dy / l * k, ny = dx / l * k; out.push({ type: "Feature", properties: { colour, base: (q[2] - 1.5) * 1000, top: (q[2] + 1.5) * 1000 }, geometry: { type: "Polygon", coordinates: [[[q[0] + nx, q[1] + ny], [r[0] + nx, r[1] + ny], [r[0] - nx, r[1] - ny], [q[0] - nx, q[1] - ny], [q[0] + nx, q[1] + ny]]] } }); } q = r; } return out; };
    const draw3d = () => { if (gone()) return; const { look, span } = satNowSet(), src3 = map.getSource("satnow3d"); if (!src3) return; if (look !== "3d" || map.getPitch() <= 8 || inSat()) return src3.setData(empty());   /* flat seen from above: the 2D marks say it all */
      src3.setData({ type: "FeatureCollection", features: sats.flatMap(s => { const [lon, lat, alt] = s.at(at0), [lon2, lat2] = s.at(at0 + 5000), { stalk, model, side, orbit, colour, craft } = satNowSet(), dim = darker(colour); return [...stalk ? [prism(lon, lat, 0, alt - 12, ring(lon, lat, 2.5, 4, 45), colour)] : [], ...shape(model, lon, lat, alt, Math.atan2((lon2 - lon) * Math.cos(lat * Math.PI / 180), lat2 - lat), craft), ...span && orbit && side !== "next" ? ribbon(s, -span, 0, dim) : [], ...span && orbit && side !== "past" ? ribbon(s, 0, span, colour) : []]; }) }); };
    const tip = new maplibregl.Popup({ closeButton: false, closeOnClick: false, offset: 12 }), pin = new maplibregl.Popup({ closeOnClick: false, offset: 12, maxWidth: "340px" });
    const info = (s, short) => { const { span } = satNowSet(); return `<b>${esc(s.name)} now</b><br>${satRows(s).map(esc).join("<br>")}${short ? `<br><span class="mute small">Click: keep this open. ${span ? `Line: the last ${span} min, dashes: the next ${span}.` : ""}</span>` : ""}`; };
    const pinAt = () => { if (!pinned) return; const [lon, lat] = pinned.at(Date.now()); pin.setLngLat([lon, lat]).setHTML(info(pinned) + `<div class="row"><button type="button" class="small" data-satgo>Go there</button><button type="button" class="small" data-satfly>Fly with it</button><a class="button small" href="#/hypso/${encodeURIComponent(pinned.name)}">Orbit and TLE</a></div>`); if (!pin.isOpen()) pin.addTo(map);
      const el = pin.getElement(); $("[data-satgo]", el).onclick = () => map.easeTo({ center: pinned.at(Date.now()).slice(0, 2), duration: 800 }); $("[data-satfly]", el).onclick = () => { satFly(); location.hash = "#/satellite"; }; };
    pin.on("close", () => { pinned = null; });
    map.on("mouseenter", ["satnow-dot", "satnow-name"], e => { const f = e.features[0], s = sats.find(x => x.name === f.properties.name); map.getCanvas().style.cursor = "pointer"; const [lon, lat] = f.geometry.coordinates;
      tip.setLngLat([lon, lat]).setHTML(info(s, true)).addTo(map); });
    map.on("mouseleave", ["satnow-dot", "satnow-name"], () => { tip.remove(); map.getCanvas().style.cursor = ""; });
    map.on("mousemove", "satnow-hit", e => {      /* on the track: when the satellite is (or was) over that point */
      if (map.queryRenderedFeatures(e.point, { layers: ["satnow-dot", "satnow-name"] }).length) return; const { span, side } = satNowSet(), m0 = side === "next" ? 0 : -span, m1 = side === "past" ? 0 : span, t0 = Date.now();
      let best = null; for (const s of sats) for (let m = m0; m <= m1; m += 0.1) { const [lon, lat] = s.at(t0 + m * 6e4); if (map.transform?.isLocationOccluded?.(new maplibregl.LngLat(lon, lat))) continue; const q = map.project([lon, lat]), d = Math.hypot(q.x - e.point.x, q.y - e.point.y); if (!best || d < best.d) best = { d, m, s, lon, lat }; }
      if (!best || best.d > 20) return tip.remove(); const when = new Date(t0 + best.m * 6e4), mins = Math.round(Math.abs(best.m)), ago = mins < 1 ? "now" : best.m < 0 ? `${mins} min ago` : `in ${mins} min`;
      map.getCanvas().style.cursor = "crosshair"; tip.setLngLat([best.lon, best.lat]).setHTML(`<b>${esc(best.s.name)} here ${ago}</b><br>${when.toISOString().slice(11, 19)} UTC · ${degrees(best.lat, "N", "S")}, ${degrees(best.lon, "E", "W")}`).addTo(map); });
    map.on("mouseleave", "satnow-hit", () => { tip.remove(); map.getCanvas().style.cursor = ""; });
    map.on("click", ["satnow-dot", "satnow-name"], e => { pinned = sats.find(x => x.name === e.features[0].properties.name); tip.remove(); pinAt(); });
    /* the satellite as a model or a point at its height, over the map: placed by the map's own projection each frame */
    const float = document.createElement("div"); float.className = "satnowfloat"; float.innerHTML = `<div class="satwrap nowcraft" title="">${CRAFT}</div><i class="nowpoint"></i>`; map.getContainer().appendChild(float);
    const wrap = $(".nowcraft", float), point = $(".nowpoint", float);
    const place = () => {
      const { look, model, colour, craft } = satNowSet(), s = sats[0], [lon, lat, alt] = s.at(at0), tr = map.transform, show = look === "3d" && (model === "hypso" || model === "point") && map.getPitch() > 8 && !inSat() && !layersOff().has("satnow") && tr.getMatrixForModel && !tr.isLocationOccluded?.(new maplibregl.LngLat(lon, lat));
      wrap.hidden = point.hidden = true; if (!show) return;
      const M = tr.getMatrixForModel([lon, lat], alt * 1000), P = tr.getProjectionDataForCustomLayer(true).mainMatrix, c = [0, 1, 2, 3].map(i => P[i] * M[12] + P[4 + i] * M[13] + P[8 + i] * M[14] + P[12 + i] * M[15]);
      if (!(c[3] > 0)) return; const cv = map.getCanvas(), x = (c[0] / c[3] + 1) / 2 * cv.clientWidth, y = (1 - c[1] / c[3]) / 2 * cv.clientHeight; float.dataset.x = x; float.dataset.y = y;
      if (model === "point") { point.hidden = false; point.style.transform = `translate(${x}px, ${y}px)`; point.style.background = craft; point.style.borderColor = colour; return; }
      const zk = Math.max(0.12, Math.min(0.7, 0.18 * 2 ** ((map.getZoom() - 3) / 1.6))), hd = satState(s, at0).hd;
      wrap.hidden = false; wrap.style.transform = `translate(${x}px, ${y}px) perspective(700px) scale3d(${zk}, ${zk}, ${zk}) rotateX(${Math.min(80, map.getPitch())}deg) rotateZ(${-map.getBearing()}deg) rotateZ(${hd}deg)`;
    };
    map.on("render", place);
    const fromFloat = () => { const s = sats[0], [lon, lat] = s.at(at0), g = map.project([lon, lat]); tip.setOffset([0, Math.min(-12, +float.dataset.y - g.y - 14)]); return [lon, lat]; };
    for (const x of [wrap, point]) { x.onmouseenter = () => { if (!pinned) tip.setLngLat(fromFloat()).setHTML(info(sats[0], true)).addTo(map); }; x.onmouseleave = () => { tip.remove(); tip.setOffset(12); }; x.onclick = () => { pinned = sats[0]; tip.remove(); tip.setOffset(12); pinAt(); }; }
    /* started only now that all is set up */
    let tick = 0; tick = setInterval(() => { if (unseen(map)) return; at0 = Date.now(); draw(); draw3d(); if (pinned && pin.isOpen()) pinAt(); place(); }, 2000);
    map.on("pitchend", () => { draw(); draw3d(); }); paint(); draw(); draw3d(); map.satNowDraw = () => { paint(); draw(); draw3d(); place(); };
    if (read("satnowFocus", false)) { try { localStorage.removeItem("hypso.satnowFocus"); } catch { /* */ } map.flyTo({ center: sats[0].at(Date.now()).slice(0, 2), zoom: 3, duration: 1500 }); pinned = sats[0]; setTimeout(pinAt, 1600); }
    map.layersNow?.();
  });
}
/* the table over the map: the map not drawn at all (its box display:none, so no frames, also not the first ones), its
   camera kept for when it is back: fits asked meanwhile are done then, the view's bounds are the last ones seen */
export function mapAway(map, away = false) {
  const el = map.getContainer(), fit = map.fitBounds.bind(map), bounds = map.getBounds.bind(map);
  let pending = null, last = null;
  el.style.display = away ? "none" : "";
  map.fitBounds = (b, o, e) => { if (!away) return fit(b, o, e); pending = [b, { ...o, animate: false, duration: 0 }, e]; return map; };
  map.getBounds = () => away ? last || new maplibregl.LngLatBounds([-180, -85], [180, 85]) : bounds();
  map.isAway = () => away;
  map.away = on => { if (on === away) return; if (on) { last = bounds(); away = true; el.style.display = "none"; return; }
    away = false; el.style.display = ""; map.resize(); if (pending) { const p = pending; pending = null; fit(...p); } map.triggerRepaint(); };
}
export function layerGate(map) {
  const group = id => id.startsWith("rgb ") ? "pictures" : LAYERS.find(l => l[3].includes(id))?.[0], wanted = new Map(), set = map.setLayoutProperty.bind(map), add = map.addLayer.bind(map);
  map.setLayoutProperty = (id, k, v, o) => { if (k !== "visibility") return set(id, k, v, o); const g = group(id); if (!g) return set(id, k, v, o); wanted.set(id, v); return set(id, k, layersOff().has(g) ? "none" : v, o); };
  map.addLayer = (layer, before) => { const r = add(layer, before), g = group(layer.id); if (g && layersOff().has(g)) { wanted.set(layer.id, layer.layout?.visibility ?? "visible"); set(layer.id, "visibility", "none"); } return r; };
  map.layersNow = () => { const off = layersOff(); for (const l of map.getStyle().layers) { const g = group(l.id); if (!g) continue; if (!wanted.has(l.id)) wanted.set(l.id, map.getLayoutProperty(l.id, "visibility") ?? "visible"); set(l.id, "visibility", off.has(g) ? "none" : wanted.get(l.id)); }
    const box = map.getContainer().closest(".mapbox") || map.getContainer(); for (const l of LAYERS) box.classList.toggle(l[4], off.has(l[0])); map.layersButton?.(); };
}
export function layerControl(map, changed) {           // the Layers button in the top bar, its panel under it
  const box = $(".topbar .tlayers"); if (!box) return;
  box.innerHTML = `<button type="button" class="sidebtn eyebtn" aria-pressed="false"></button><button type="button" class="sidebtn layerbtn" aria-expanded="false" aria-label="Layers">${TB.layers}<span class="tl">Layers</span><i class="layerdot" hidden></i></button><div class="layerpanel" hidden role="group" aria-label="Layers"><b>Layers</b><div class="layerrows"></div><p class="mute small">How each is drawn: Look, in the left side bar.</p></div>`;
  const btn = $(".layerbtn", box), panel = $(".layerpanel", box), view = k => $(`#viewpane [data-show="${k}"]`);
  const row = (k, t, note, on, own) => `<label class="layerrow${on ? "" : " off"}"><input type="checkbox" data-layer="${k}" data-own="${own ? 1 : ""}" ${on ? "checked" : ""}><span><b>${esc(t)}</b>${note ? `<span class="mute small"> ${esc(note)}</span>` : ""}</span></label>`;
  const link = l => `<button type="button" class="layerrow layerlink" data-goto="${l[3]}" data-sel='${l[4]}'><span><b>${esc(l[1])}</b><span class="mute small"> ${esc(l[2])}</span></span><span class="mute small">${l[5]() ? "on" : "off"} ›</span></button>`;
  const PANE = { view: "#viewpane", mosaic: "#mosaicpane", places: "#placespane" };
  /* the base map and the shape first: the same choices as Look, Map (Base map, Shape), kept in step both ways */
  const copy = (id, k, t) => { const src = $(id); return src ? `<label class="vrow"><span>${t}</span><select data-mirror="${id}" aria-label="${t}">${src.innerHTML}</select></label>` : ""; };
  const fill = () => { const off = layersOff(), links = map.goSetting ? VIEW_LAYERS.filter(l => document.querySelector(`${PANE[l[3]] || "#viewpane"} ${l[4]}`)) : [];
    const base = copy("#base", "base", "Base map") + copy("#shapesel", "shape", "Shape");
    $(".layerrows", panel).innerHTML = (base ? `<div class="layerbase"><p class="vsubhead">Base map</p>${base}</div><p class="vsubhead">On the map</p>` : "") + LAYERS.filter(l => !links.some(x => x[0] === l[0])).map(l => row(l[0], l[1], l[2], !off.has(l[0]), true)).join("") + (links.length ? `<p class="vsubhead">Set elsewhere</p>${links.map(link).join("")}` : "");
    panel.querySelectorAll("[data-mirror]").forEach(m => { m.value = $(m.dataset.mirror).value; }); };
  const eye = $(".eyebtn", box), PEEK = ["captures", "pictures", "selected"], hiddenAll = () => { const off = layersOff(); return PEEK.every(k => off.has(k)); };
  /* the eye: all that comes from the captures (outlines, dots, pictures, the selected) hidden at once, to see the map under them; again: all shown */
  map.toggleShown = () => { const off = layersOff(), show = hiddenAll(); for (const k of PEEK) show ? off.delete(k) : off.add(k); try { localStorage.setItem("hypso.layersOff", JSON.stringify([...off])); } catch { /* */ } map.layersNow(); changed?.("captures"); };
  eye.onclick = () => map.toggleShown();
  map.layersButton = () => { const h = hiddenAll(); eye.innerHTML = h ? TB.eyeoff : TB.eye; eye.setAttribute("aria-pressed", String(h)); eye.setAttribute("aria-label", h ? "Show the captures" : "Hide the captures"); eye.title = h ? "Captures hidden: show them again (H)" : "Hide the captures, their pictures and the selection, to see the map under them (H)"; eye.classList.toggle("on", h);
    const n = layersOff().size; $(".layerdot", box).hidden = !n; btn.title = `Layers: show or hide what is on the map (the eye or H: all the captures)${n ? `; ${n} hidden` : ""}`; if (!panel.hidden) fill(); };
  map.toggleLayer = (k, on) => { const off = layersOff(); on ?? (on = off.has(k)); on ? off.delete(k) : off.add(k); try { localStorage.setItem("hypso.layersOff", JSON.stringify([...off])); } catch { /* */ } map.layersNow(); changed?.(k); map.satNowFill?.(); };
  const place = () => { const r = btn.getBoundingClientRect(), w = Math.min(300, innerWidth - 16); Object.assign(panel.style, { width: w + "px", left: Math.max(8, Math.min(r.left, innerWidth - w - 8)) + "px", top: r.bottom + 6 + "px", maxHeight: Math.max(160, innerHeight - r.bottom - 16) + "px" }); };
  addEventListener("resize", () => { if (!panel.hidden) place(); });
  btn.onclick = () => { panel.hidden = !panel.hidden; if (!panel.hidden) place(); btn.setAttribute("aria-expanded", String(!panel.hidden)); if (!panel.hidden) fill(); };
  panel.onclick = e => { const b = e.target.closest("[data-goto]"); if (!b) return; panel.hidden = true; btn.setAttribute("aria-expanded", "false"); map.goSetting?.(b.dataset.goto, b.dataset.sel); };
  panel.onchange = e => { const mr = e.target.closest("[data-mirror]"); if (mr) { const src = $(mr.dataset.mirror); src.value = mr.value; src.dispatchEvent(new Event("change", { bubbles: true })); setTimeout(fill, 50); return; }
    const i = e.target.closest("[data-layer]"); if (!i) return; if (i.dataset.own) map.toggleLayer(i.dataset.layer, i.checked); else { const v = view(i.dataset.layer); if (v) { v.checked = i.checked; v.dispatchEvent(new Event("change", { bubbles: true })); } } fill(); };
  document.addEventListener("click", function out(e) { if (!document.body.contains(box)) return document.removeEventListener("click", out); if (e.isTrusted && !panel.hidden && !box.contains(e.target)) {   /* isTrusted: not a click made by the code (Shape clicks the globe button) */ panel.hidden = true; btn.setAttribute("aria-expanded", "false"); } });
  map.baseBox?.remove(); map.baseBox = null;   /* the button on the map is not needed beside the Layers menu */
  map.layersNow();
}
function padControl(map) {
  const pad = document.createElement("div"); pad.className = "maplibregl-ctrl maplibregl-ctrl-group padctl";
  const B = (k, t, sym) => `<button type="button" data-pad="${k}" title="${t}" aria-label="${t}">${sym}</button>`;
  pad.innerHTML = B("open", "Arrow buttons: move, turn and tilt the map", "✥") + `<div class="padgrid" role="group" aria-label="Arrow buttons">${B("rl", "Turn left", "⟲")}${B("u", "Move up (hold to go on)", "↑")}${B("rr", "Turn right", "⟳")}${B("l", "Move left (hold to go on)", "←")}${B("close", "Fold the arrow buttons", "✕")}${B("r", "Move right (hold to go on)", "→")}${B("tu", "Tilt up", "⤒")}${B("d", "Move down (hold to go on)", "↓")}${B("td", "Tilt down", "⤓")}</div>`;
  map.addControl({ onAdd: () => pad, onRemove: () => pad.remove() }, "top-right");
  const open = on => { pad.classList.toggle("open", on); try { localStorage.setItem("hypso.padOpen", JSON.stringify(on)); } catch { /* */ } };
  pad.classList.toggle("open", read("padOpen", false)); map.showPad = () => { pad.hidden = !extras().pad; }; map.showPad();
  const PAN = { u: [0, -1], d: [0, 1], l: [-1, 0], r: [1, 0] };
  const once = k => {                          // a click: one step, eased
    if (PAN[k]) { const w = map.getContainer().clientWidth / 4, h = map.getContainer().clientHeight / 4; return map.panBy([PAN[k][0] * w, PAN[k][1] * h], { duration: 300 }); }
    if (k === "rl" || k === "rr") return map.easeTo({ bearing: map.getBearing() + (k === "rl" ? -20 : 20), duration: 300 });
    if (k === "tu" || k === "td") return map.easeTo({ pitch: Math.max(0, Math.min(map.getMaxPitch(), map.getPitch() + (k === "tu" ? 12 : -12))), duration: 300 });
  };
  const go = (k, dt) => {                      // held: on and on, dt ms since the last frame
    if (PAN[k]) map.panBy([PAN[k][0] * dt * 0.7, PAN[k][1] * dt * 0.7], { duration: 0 });
    else if (k === "rl" || k === "rr") map.setBearing(map.getBearing() + (k === "rl" ? -1 : 1) * dt * 0.08);
    else map.setPitch(Math.max(0, Math.min(map.getMaxPitch(), map.getPitch() + (k === "tu" ? 1 : -1) * dt * 0.05)));
  };
  pad.addEventListener("click", e => { const b = e.target.closest("[data-pad]"); if (!b) return; const k = b.dataset.pad; if (k === "open" || k === "close") { open(k === "open"); pad.querySelector(k === "open" ? "[data-pad=close]" : "[data-pad=open]")?.focus(); return; } if (e.detail === 0) once(k); });   // the keyboard (Enter, Space): one step
  pad.addEventListener("pointerdown", e => {
    const b = e.target.closest("[data-pad]"); if (!b || e.button > 0) return; const k = b.dataset.pad; if (k === "open" || k === "close") return;
    e.preventDefault(); state.gallery?.pause?.(); map.stop(); let raf = 0, last = 0;
    const loop = t => { go(k, Math.min(50, t - last)); last = t; raf = requestAnimationFrame(loop); };
    const hold = setTimeout(() => { last = performance.now(); raf = requestAnimationFrame(loop); }, 300);   // held past 0.3 s: on and on; else one step
    const stop = () => { clearTimeout(hold); if (raf) cancelAnimationFrame(raf); else once(k); window.removeEventListener("pointerup", stop); window.removeEventListener("pointercancel", stop); };
    window.addEventListener("pointerup", stop); window.addEventListener("pointercancel", stop);
  });
}
// a button on the map (top left: the small maps hide the top right) that brings the capture back after panning or zooming away; it stands out
// while the capture is out of sight
export function centreButton(map, b, where = "top-left") {   // b: the bounds, or a function that gives them (the front page: the capture shown now)
  const get = typeof b === "function" ? b : () => b;
  const box = document.createElement("div"); box.className = "maplibregl-ctrl maplibregl-ctrl-group centrectl";
  box.innerHTML = `<button type="button" title="Centre on the capture" aria-label="Centre on the capture"><svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="12" r="3.2"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4"/><circle cx="12" cy="12" r="7.5"/></svg></button>`;
  box.firstChild.onclick = () => { const x = get(); if (x) map.fitBounds(x, { padding: 50, maxZoom: 9, duration: 800 }); };
  map.addControl({ onAdd: () => box, onRemove: () => box.remove() }, where);
  const away = () => { const x = get(); if (x) box.classList.toggle("lost", !map.getBounds().contains(x.getCenter())); };
  map.on("moveend", away); away();
}
export function wireWide(holder, map, refit) {
  const b = $(".widen", holder), put = on => { holder.classList.toggle("widemap", on); b.textContent = on ? "Narrow" : "Wide"; b.title = on ? "Back to its usual width" : "Give the map the whole width"; b.setAttribute("aria-pressed", String(on)); };
  put(read("wideMap", false)); b.onclick = () => { const on = !holder.classList.contains("widemap"); try { localStorage.setItem("hypso.wideMap", JSON.stringify(on)); } catch { /* */ } put(on); requestAnimationFrame(() => { map().resize(); refit(); }); };
}
const FOLD = `<button type="button" id="viewfold" aria-expanded="true"></button>`;
// the side bars' tabs: a symbol and a word; where the side bar is narrow only the symbol (the word stays as its title)
const TAB_ICONS = { tools: '<path d="M14.5 5.5a4 4 0 0 0-5 5L4 16l4 4 5.5-5.5a4 4 0 0 0 5-5l-2.5 2.5-3-1-1-3z"/>', mosaic: '<rect x="3.5" y="5" width="10" height="8" rx="1"/><rect x="10.5" y="10" width="10" height="9" rx="1"/>', sel: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M8 12.5l3 3 5-6"/>', gset: '<path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/>', filters: '<path d="M4 5h16l-6 7.5V18l-4 2v-7.5z"/>', view: '<path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>', sites: '<path d="M12 21s-6.5-5.6-6.5-11a6.5 6.5 0 0 1 13 0c0 5.4-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
  many: '<path d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z"/>', radio: '<rect x="3" y="9" width="18" height="11" rx="2"/><circle cx="8" cy="14.5" r="2.5"/><path d="M14 13h4M14 16h4M6 9l11-5"/>', one: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.6v.2"/>', dataset: '<ellipse cx="12" cy="6" rx="7" ry="2.6"/><path d="M5 6v12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6V6M5 12c0 1.4 3.1 2.6 7 2.6s7-1.2 7-2.6"/>' };
export const tabButton = (id, key, word) => `<button type="button" role="tab" id="${id}" title="${word}" aria-label="${word}"><svg class="icon tabicon" viewBox="0 0 24 24" aria-hidden="true">${TAB_ICONS[key]}</svg><span class="tl">${word}</span><span class="tn"></span></button>`;
// full screen: corners out to go in, corners in to come back
export const FS_IN = `<svg class="icon fsicon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/></svg>`, FS_OUT = `<svg class="icon fsicon" viewBox="0 0 24 24" aria-hidden="true"><path d="M9 4v5H4M20 9h-5V4M15 20v-5h5M4 15h5v5"/></svg>`;
export const fsButton = (b, on) => { b.innerHTML = on ? FS_OUT : FS_IN; b.title = on ? "Leave full screen (Esc)" : "Full screen"; b.setAttribute("aria-label", b.title); };
function wireFold(bar) {
  const b = $("#viewfold", bar), set = on => { bar.classList.toggle("folded", on); b.textContent = on ? "View »" : "«"; b.title = on ? "Show the view options" : "Hide the view options"; b.setAttribute("aria-label", b.title); b.setAttribute("aria-expanded", String(!on)); try { localStorage.setItem("hypso.viewFold", JSON.stringify(on)); } catch { /* */ } };
  b.onclick = () => set(!bar.classList.contains("folded")); set(read("viewFold", false));
}
export function wireGlobe(button, map) {        // the Shape button of the bar; the on-map menu (baseButton) does the same
  const on = () => map()?.isGlobe ?? read("globe", true), label = () => { if (!document.body.contains(button)) return removeEventListener("hypso-globe", label); button.textContent = on() ? "2D map" : "3D globe"; button.title = on() ? "Show as a flat (2D) map" : "Show as a globe (3D)"; };
  label(); button.onclick = () => setGlobe(map(), !on()); addEventListener("hypso-globe", label);
}
// space behind the globe: a sky of stars, fixed around the planet (always the same ones), drawn each time through the map's camera, and
// a thin atmosphere. Each star is a direction (x toward 0°N 0°E, y toward 0°N 90°E, z toward the north pole)
let STARS = null;
function starList() {
  if (STARS) return STARS; let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647; STARS = [];
  for (let i = 0; i < 2600; i++) {
    const z = 2 * rnd() - 1, t = 2 * Math.PI * rnd(), q = Math.sqrt(1 - z * z), b = rnd();
    STARS.push({ v: [q * Math.cos(t), q * Math.sin(t), z], r: b > 0.985 ? 1.6 : b > 0.85 ? 1.05 : 0.65, a: 0.25 + 0.75 * rnd() * (b > 0.85 ? 1 : 0.8), c: ["#ffffff", "#cfe0ff", "#fff1d6"][Math.floor(rnd() * 3)] });
  }
  return STARS;
}
// the sun: the point where it stands overhead at a time (ms), by a short formula (good to about a tenth of a degree), and its height over a place
export function sunAt(ms) {
  const r = Math.PI / 180, n = (ms - 946728000000) / 864e5, L = 280.46 + 0.9856474 * n, g = (357.528 + 0.9856003 * n) * r, lam = (L + 1.915 * Math.sin(g) + 0.02 * Math.sin(2 * g)) * r, eps = (23.439 - 4e-7 * n) * r;
  const ra = Math.atan2(Math.cos(eps) * Math.sin(lam), Math.cos(lam)) / r, dec = Math.asin(Math.sin(eps) * Math.sin(lam)) / r, gmst = 280.46061837 + 360.98564736629 * n;
  return { lat: dec, lon: (((ra - gmst) % 360) + 540) % 360 - 180 };
}
export const sunHeight = (sun, lat, lon) => { const r = Math.PI / 180; return Math.asin(Math.sin(lat * r) * Math.sin(sun.lat * r) + Math.cos(lat * r) * Math.cos(sun.lat * r) * Math.cos((lon - sun.lon) * r)) / r; };
// night: the side of the planet away from the sun, darker through twilight (the sun 0° to 12° below the horizon), drawn into a small canvas
// over the whole world (in Mercator rows), at the time the map shows: now, or the satellite's time in the gallery's satellite view (map.nightAt)
const nightOn = map => !map.dayOnly && !!(map.nightForce ?? extras().night), sunOn = map => !map.dayOnly && !!(map.sunForce ?? extras().sun);   /* the gallery's satellite view has its own choices */
const NIGHT_EDGE = 85.0511, NIGHT_PX = 2048;
// city lights at night: NASA's Black Marble (VIIRS, 2016) from GIBS, 64 tiles of the whole world, the lights alone kept (their glow as
// transparency, the dark land around them left out); loaded once, when the night side is first shown over Blue Marble (the only base map they go with)
let LIGHTS = null;
function nightLights() {
  if (LIGHTS) return LIGHTS.p; const cv = Object.assign(document.createElement("canvas"), { width: NIGHT_PX, height: NIGHT_PX }), g = cv.getContext("2d", { willReadFrequently: true }), z = 3, n = 2 ** z, px = NIGHT_PX / n;
  const one = (x, y) => new Promise(ok => { const i = new Image(); i.crossOrigin = "anonymous"; i.onload = () => { g.drawImage(i, x * px, y * px, px, px); ok(); }; i.onerror = () => ok(); i.src = `https://gibs.earthdata.nasa.gov/wmts/epsg3857/best/VIIRS_Black_Marble/default/2016-01-01/GoogleMapsCompatible_Level8/${z}/${y}/${x}.png`; });
  const all = []; for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) all.push(one(x, y));
  LIGHTS = { cv: null, p: Promise.all(all).then(() => {
    const img = g.getImageData(0, 0, NIGHT_PX, NIGHT_PX), d = img.data;
    for (let o = 0; o < d.length; o += 4) { const m = Math.max(d[o], d[o + 1], d[o + 2]), a = Math.max(0, Math.min(1, (m - 38) / 130)); d[o] = 255; d[o + 1] = 222; d[o + 2] = 165; d[o + 3] = Math.round(255 * a ** 0.8); }
    g.putImageData(img, 0, 0); LIGHTS.cv = cv;
  }) };
  return LIGHTS.p;
}
export function showNight(map) {
  if (!map.getLayer("fp-fill")) return; const on = nightOn(map);
  clearInterval(map.nightTimer); map.nightTimer = nightOn(map) || sunOn(map) ? setInterval(() => { if (!unseen(map)) drawNight(map); }, 30000) : null;   // on with the time
  if (!on) { if (map.getLayer("night")) map.setLayoutProperty("night", "visibility", "none"); starsFor(map); return; }
  map.nightCanvas ||= Object.assign(document.createElement("canvas"), { width: NIGHT_PX, height: NIGHT_PX }); map.nightKey = null;
  if (map.baseKey === "blue") nightLights().then(() => state.maps.includes(map) && drawNight(map, true));   // the city lights (Black Marble): only over Blue Marble
  if (!map.getSource("night")) {
    map.addSource("night", { type: "canvas", canvas: map.nightCanvas, coordinates: [[-180, NIGHT_EDGE], [180, NIGHT_EDGE], [180, -NIGHT_EDGE], [-180, -NIGHT_EDGE]], animate: false });
    map.addLayer({ id: "night", type: "raster", source: "night", paint: { "raster-fade-duration": 0, "raster-resampling": "linear" } }, "fp-fill");
  }
  map.setLayoutProperty("night", "visibility", "visible"); drawNight(map, true);
}
export function drawNight(map, now) {
  if (!nightOn(map) || !map.nightCanvas) return starsFor(map); const ms = (map.nightAt || Date.now)(), key = Math.round(ms / 60000), t = performance.now();
  if (!now && (key === map.nightKey || t - (map.nightDrawn || 0) < 400)) return; map.nightKey = key; map.nightDrawn = t;
  // worked out on a small grid (darkness, and where the lights show: the sun more than about 3° down), then laid smoothly over the whole canvas
  map.nightDark ||= Object.assign(document.createElement("canvas"), { width: 360, height: 200 }); map.nightMask ||= Object.assign(document.createElement("canvas"), { width: 360, height: 200 });
  map.nightTmp ||= Object.assign(document.createElement("canvas"), { width: NIGHT_PX, height: NIGHT_PX });
  const cv = map.nightDark, W = cv.width, H = cv.height, g = cv.getContext("2d"), img = g.createImageData(W, H), d = img.data, mk = new ImageData(W, H), md = mk.data, sun = sunAt(ms), r = Math.PI / 180;
  const sd = Math.sin(sun.lat * r), cd = Math.cos(sun.lat * r), ym = Math.log(Math.tan(Math.PI / 4 + NIGHT_EDGE * r / 2)), cosl = [];
  for (let i = 0; i < W; i++) cosl.push(Math.cos((-180 + (i + 0.5) / W * 360 - sun.lon) * r));
  for (let j = 0; j < H; j++) {
    const lat = 2 * Math.atan(Math.exp(ym - (j + 0.5) / H * 2 * ym)) - Math.PI / 2, a = Math.sin(lat) * sd, b = Math.cos(lat) * cd;
    for (let i = 0; i < W; i++) {
      const h = Math.asin(Math.max(-1, Math.min(1, a + b * cosl[i]))) / r, k = h >= 0.5 ? 0 : h <= -12 ? 1 : (0.5 - h) / 12.5, o = 4 * (j * W + i);
      d[o] = 3; d[o + 1] = 8; d[o + 2] = 26; d[o + 3] = Math.round(255 * 0.8 * k * k * (3 - 2 * k));
      md[o + 3] = Math.round(255 * Math.max(0, Math.min(1, (-1 - h) / 5)));
    }
  }
  g.putImageData(img, 0, 0); map.nightMask.getContext("2d").putImageData(mk, 0, 0);
  const out = map.nightCanvas.getContext("2d"), N = NIGHT_PX; out.clearRect(0, 0, N, N); out.imageSmoothingEnabled = true; out.drawImage(cv, 0, 0, N, N);
  if (LIGHTS?.cv && map.baseKey === "blue") { const tg = map.nightTmp.getContext("2d"); tg.globalCompositeOperation = "copy"; tg.drawImage(LIGHTS.cv, 0, 0); tg.globalCompositeOperation = "destination-in"; tg.drawImage(map.nightMask, 0, 0, N, N); tg.globalCompositeOperation = "source-over"; out.drawImage(map.nightTmp, 0, 0); }
  const src = map.getSource("night"); if (src?.play) { src.play(); map.triggerRepaint(); requestAnimationFrame(() => requestAnimationFrame(() => src.pause())); }
  starsFor(map);
}
// one's own position: off at first; the browser asks, and it stays in the browser
export function showMe(map, ask) {
  const on = extras().me && navigator.geolocation && window.isSecureContext; if (!on) { if (map.me) { map.removeControl(map.me); map.me = null; } return; }
  if (!map.me) { map.me = new maplibregl.GeolocateControl({ positionOptions: { enableHighAccuracy: true }, trackUserLocation: true, showAccuracyCircle: true, fitBoundsOptions: { maxZoom: 7 } }); map.addControl(map.me, "top-right"); if (ask) setTimeout(() => map.me && map.me.trigger(), 400); }
}
export function showSpace(map) {
  const on = !!map.isGlobe && extras().space, el = map.getContainer(); el.classList.toggle("space", on);
  let sky = el.querySelector(":scope > .starsky"); if (on && !sky) { sky = document.createElement("canvas"); sky.className = "starsky"; sky.setAttribute("aria-hidden", "true"); el.prepend(sky); }
  if (sky) sky.hidden = !on;
  map.spaceOn = on; map.skyKey = null; airFor(map); starsFor(map);
  if (!map.airWired) { map.airWired = true; let f = 0; map.on("move", () => { if (map.spaceOn && !f) f = requestAnimationFrame(() => { f = 0; airFor(map); starsFor(map); }); }); }
}
function starsFor(map) {
  const sky = map.spaceOn && map.getContainer().querySelector(":scope > .starsky"); if (!sky) return;
  const box = map.getContainer(), W = box.clientWidth, H = box.clientHeight, dpr = window.devicePixelRatio || 1;
  if (sky.width !== Math.round(W * dpr) || sky.height !== Math.round(H * dpr)) { sky.width = Math.round(W * dpr); sky.height = Math.round(H * dpr); }
  const g = sky.getContext("2d"); g.setTransform(dpr, 0, 0, dpr, 0, 0); g.fillStyle = "#04070f"; g.fillRect(0, 0, W, H);
  // the camera, as the map has it: it looks at the centre, tilted from straight down by the pitch, toward the bearing; the screen's up
  // and right follow. In the planet's frame: up, east and north at the centre
  const r = Math.PI / 180, c = map.getCenter(), la = c.lat * r, lo = c.lng * r, b = map.getBearing() * r, pt = map.getPitch() * r;
  const up = [Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la)], east = [-Math.sin(lo), Math.cos(lo), 0], north = [-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la)];
  const mix = (a, ka, bb, kb) => [a[0] * ka + bb[0] * kb, a[1] * ka + bb[1] * kb, a[2] * ka + bb[2] * kb];
  const ahead = mix(north, Math.cos(b), east, Math.sin(b)), right = mix(east, Math.cos(b), north, -Math.sin(b));
  const fwd = mix(up, -Math.cos(pt), ahead, Math.sin(pt)), top = mix(up, Math.sin(pt), ahead, Math.cos(pt));
  const pad = map.getPadding(), cx = (W + (pad.left || 0) - (pad.right || 0)) / 2, cy = (H + (pad.top || 0) - (pad.bottom || 0)) / 2;
  const F = (H / 2) / Math.tan((map.getVerticalFieldOfView?.() ?? 36.87) * r / 2), dot = (a, v) => a[0] * v[0] + a[1] * v[1] + a[2] * v[2];
  for (const st of starList()) {
    const d = dot(fwd, st.v); if (d <= 0.05) continue;
    const x = cx + dot(right, st.v) / d * F, y = cy - dot(top, st.v) / d * F; if (x < -2 || y < -2 || x > W + 2 || y > H + 2) continue;
    g.globalAlpha = st.a; g.fillStyle = st.c; g.fillRect(x - st.r / 2, y - st.r / 2, st.r, st.r);
  }
  g.globalAlpha = 1;
  if (sunOn(map)) {                            // the sun, where it is in the sky (hidden behind the planet when it is behind it)
    const s = sunAt((map.nightAt || Date.now)()), v = [Math.cos(s.lat * r) * Math.cos(s.lon * r), Math.cos(s.lat * r) * Math.sin(s.lon * r), Math.sin(s.lat * r)], d = dot(fwd, v);
    if (d > 0.05) {
      const x = cx + dot(right, v) / d * F, y = cy - dot(top, v) / d * F, R = Math.max(10, 0.0093 * F) * 5;
      if (x > -R && y > -R && x < W + R && y < H + R) {
        const glow = g.createRadialGradient(x, y, 0, x, y, R); glow.addColorStop(0, "rgba(255,255,245,1)"); glow.addColorStop(0.12, "rgba(255,247,210,0.95)"); glow.addColorStop(0.3, "rgba(255,214,120,0.35)"); glow.addColorStop(1, "rgba(255,190,90,0)");
        g.fillStyle = glow; g.fillRect(x - R, y - R, 2 * R, 2 * R);
      }
    }
  }
}
// the air over the globe: thin from far out; looking sideways (pitched) toward the limb, more haze there and a sky above it
function airFor(map) {
  const z = map.getZoom(), p = map.getPitch(), far = (z <= 4 ? 0.7 - 0.05 * z : Math.max(0, 0.5 - (z - 4) * 0.25)) * Math.min(1.4, (extras().air ?? 0.5) / 0.5), side = Math.min(1, Math.max(0, (p - 15) / 45)) * (extras().air ?? 0.5);   // air: the strength chosen in View (1 was the first, too strong)
  const atm = Math.round(Math.min(1, Math.max(far, 0.85 * side)) * 0.6 * 20) / 20, key = map.spaceOn ? `${atm}|${Math.round(side * 10)}` : "off"; if (key === map.skyKey) return; map.skyKey = key;
  try { map.setSky(map.spaceOn ? { "sky-color": "#04070f", "horizon-color": "#7da3cf", "fog-color": "#8fb2da", "sky-horizon-blend": Math.min(1, 0.5 + 0.4 * side), "horizon-fog-blend": Math.min(1, 0.3 + 0.6 * side), "fog-ground-blend": Math.max(0, 1 - 0.6 * side), "atmosphere-blend": atm } : { "atmosphere-blend": 0 }); } catch { /* */ }
}
export function setColour(map, key) { if (key) map.colourBy = key; showColours(map); }
export function showColours(map) {                   // outlines by satellite, date ... or in a colour of one's own; the chosen capture's outline
  if (!map.getLayer("fp-line")) return; const x = extras(), by = map.colourBy || "satellite", c = x.outlineColour || (by === "satellite" && (map.baseKey === "blue" || isDark()) ? ON_DARK : COLORS[by]);
  for (const [l, p] of [["fp-fill", "fill-color"], ["fp-line", "line-color"], ["point", "circle-color"]]) map.setPaintProperty(l, p, l === "fp-fill" ? x.shadeColour || c : c); map.setPaintProperty("one-line", "line-color", x.chosenColour); if (map.getLayer("tick-line")) for (const [l, p] of [["tick-fill", "fill-color"], ["tick-line", "line-color"], ["tick-pt", "circle-color"]]) map.setPaintProperty(l, p, x.tickColour || "#38bdf8"); map.setPaintProperty("one-line", "line-opacity", x.chosen ? 1 : 0); map.setPaintProperty("one-halo", "line-opacity", x.chosen ? 0.55 : 0); map.setPaintProperty("peek-line", "line-color", x.pointedColour); map.setPaintProperty("peek-line", "line-opacity", x.pointed ? 1 : 0); map.setPaintProperty("peek-halo", "line-opacity", x.pointed ? 0.6 : 0);
}
const props = c => ({ name: c.name, satellite: c.satellite, cloud: c.cloud, ms: c.ms, matchups: c.matchups });
// captures of about the same place: their outlines lie on each other
export function groupsOf(list) {
  const groups = [];
  for (const c of list) { if (c.lon == null) continue; const k = Math.cos(c.lat * Math.PI / 180), g = groups.find(x => Math.abs(x.lat - c.lat) < 0.7 && Math.abs(((x.lon - c.lon + 540) % 360) - 180) * k < 0.7); if (g) g.list.push(c); else groups.push({ lon: c.lon, lat: c.lat, list: [c] }); }
  return groups;
}
// Dense areas (View, Dense areas): with many captures over each other, outlines and shading add up to one solid colour. At
// every stop of the map, how many captures lie over each part of the view is counted (their outlines drawn into a small canvas,
// each adding one). Fade: each capture gets a share of a fixed amount of ink, by how many lie over it. Off: as before (fainter
// by how many are near, fixed). Counted in map coordinates: the same on the globe, tilted and turned maps.
export function denseView(map) {
  const count = document.createElement("canvas"), cx = count.getContext("2d", { willReadFrequently: true });
  let list = [], timer = 0, set = new Set();
  const clear = () => { for (const n of set) map.removeFeatureState({ source: "fp", id: n }, "dfill"), map.removeFeatureState({ source: "fp", id: n }, "dline"); set = new Set(); };
  function run() {
    timer = 0; if (!map.style || !map.getSource("fp")) return;
    if (extras().dense === "off" || map.getZoom() < 2.5 || outlinesHidden() || extras().pins === "always") return clear();   // pins only: no outlines to thin out
    const W = map.getContainer().clientWidth, H = map.getContainer().clientHeight; if (!W || !H) return;
    // in map coordinates (Web Mercator), not on the screen: the view and a margin around it
    const bb = map.getBounds(); let lw = bb.getWest(), le = bb.getEast(); if (le - lw >= 360) { lw = -180; le = 180; } const cLon = (lw + le) / 2;
    const MX = l => (l + 180) / 360, MY = la => { const t = Math.max(-85, Math.min(85, la)) * Math.PI / 180; return (1 - Math.log(Math.tan(Math.PI / 4 + t / 2)) / Math.PI) / 2; };
    const ix0 = MX(lw), ix1 = MX(le), iy0 = MY(bb.getNorth()), iy1 = MY(bb.getSouth()), dx = ix1 - ix0, dy = Math.max(1e-9, iy1 - iy0);
    const gx0 = ix0 - dx * 0.25, gx1 = ix1 + dx * 0.25, gy0 = Math.max(MY(85), iy0 - dy * 0.25), gy1 = Math.min(MY(-85), iy1 + dy * 0.25);
    let k = W / 4 / dx; const most2 = 6e5; if ((gx1 - gx0) * (gy1 - gy0) * k * k > most2) k = Math.sqrt(most2 / ((gx1 - gx0) * (gy1 - gy0)));   // about four screen pixels a cell: only counts are needed
    const w = Math.max(1, Math.ceil((gx1 - gx0) * k)), h = Math.max(1, Math.ceil((gy1 - gy0) * k)), vis = [];
    for (const c of list) {
      const g = state.footprints.get(c.name); if (!g) continue; let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9;
      const polys = (g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]).map(p => { let prev = cLon; return p[0].map(([lon, lat]) => { lon += 360 * Math.round((prev - lon) / 360); prev = lon; const q = { x: (MX(lon) - gx0) * k, y: (MY(lat) - gy0) * k }; x0 = Math.min(x0, q.x); x1 = Math.max(x1, q.x); y0 = Math.min(y0, q.y); y1 = Math.max(y1, q.y); return q; }); });
      if (x1 < 0 || x0 > w || y1 < 0 || y0 > h) continue; vis.push([c, polys]);
    }
    count.width = w; count.height = h; const sum = new Uint16Array(w * h);           // each outline adds one; a channel holds 255, so in batches
    for (let b = 0; b < vis.length; b += 250) {
      cx.globalCompositeOperation = "source-over"; cx.clearRect(0, 0, w, h); cx.globalCompositeOperation = "lighter"; cx.fillStyle = "rgb(1,0,0)";
      for (const [, polys] of vis.slice(b, b + 250)) { cx.beginPath(); for (const r of polys) r.forEach((q, i) => i ? cx.lineTo(q.x, q.y) : cx.moveTo(q.x, q.y)); cx.fill(); }
      const d = cx.getImageData(0, 0, w, h).data; for (let i = 0; i < sum.length; i++) sum[i] += d[i * 4];
    }
    const at = (x, y) => sum[Math.max(0, Math.min(h - 1, Math.round(y))) * w + Math.max(0, Math.min(w - 1, Math.round(x)))], now = new Set();
    for (const [c, polys] of vis) {
      const r = polys[0], cx0 = r.reduce((s, q) => s + q.x, 0) / r.length, cy0 = r.reduce((s, q) => s + q.y, 0) / r.length;   // how many lie over it: the most at its middle and halfway to its corners
      let d = at(cx0, cy0); for (const q of r) d = Math.max(d, at((cx0 + q.x) / 2, (cy0 + q.y) / 2)); d = Math.max(1, d);
      map.setFeatureState({ source: "fp", id: c.name }, { dfill: 1 - 0.6 ** (1 / d), dline: Math.max(0.05, Math.min(1, 2.2 / d ** 0.75)) }); now.add(c.name);
    }
    for (const n of set) if (!now.has(n)) { map.removeFeatureState({ source: "fp", id: n }, "dfill"); map.removeFeatureState({ source: "fp", id: n }, "dline"); } set = now;
  }
  const soon = (ms = 150) => { clearTimeout(timer); timer = setTimeout(run, ms); };
  map.on("moveend", () => soon(60)); map.on("resize", () => soon());
  map.dense = { set(l) { list = l; soon(0); }, soon };
  return map.dense;
}
// The outlines: fainter where many overlap, the others dimmed when a place is open (only), or hidden except for the capture
// chosen or pointed at, whose own lines are always drawn. Hidden is transparent, so captures can still be pointed at and clicked.
// the two outline switches (View, Captures style; the Mosaic tab shows the same): while a mosaic is on (Explore's map) they
// have its own values, both off at first; turned off, the usual ones are back as they were
const inMosaic = () => !!state.mosaicOn && EXTRAS.key === "extras";
const keepOutline = (k, v) => { try { localStorage.setItem("hypso." + k, JSON.stringify(v)); } catch { /* */ } };
export const outlinesHidden = () => inMosaic() ? read("mosaicOutlinesHidden", true) : read(EXTRAS.hidden, null) ?? read("outlinesHidden", false);
export const setOutlinesHidden = h => keepOutline(inMosaic() ? "mosaicOutlinesHidden" : EXTRAS.hidden, h);
export const tickLineOn = () => inMosaic() ? read("mosaicTickLine", false) : extras().tickLine !== false;
export const setTickLine = on => inMosaic() ? keepOutline("mosaicTickLine", on) : keepOutline(EXTRAS.key, { ...extras(), tickLine: on });
export function syncOutlineBoxes() {        // every copy of the two switches shows the values in force
  document.querySelectorAll('[data-show="outlines"], [data-mpline="outlines"]').forEach(i => { i.checked = !outlinesHidden(); });
  document.querySelectorAll('[data-show="tickLine"], [data-mpline="tickLine"]').forEach(i => { i.checked = tickLineOn(); });
  document.querySelectorAll(".vmosaicnote").forEach(n => { n.hidden = !inMosaic(); });
}
export function setOutlines(map, opts = {}) {      // rest: how much of the others (those not in only) is left
  map.outlineOpts = opts; const { hide = outlinesHidden(), only = null, line = 1, rest = 1 } = opts; map.dense?.soon();
  const lack = v => map.lackNames?.length ? ["*", ["case", ["in", ["get", "name"], ["literal", map.lackNames]], 0.25, 1], v] : v;   // captures without a picture of the chosen product, greyed out
  const inside = (yes, no) => only ? ["case", ["in", ["get", "name"], ["literal", only]], yes, no * rest] : yes, hover = v => ["case", ["boolean", ["feature-state", "hover"], false], 0.5, v];
  const { shade, shadeStrength: k } = extras(), fk = v => ["*", ["coalesce", ["feature-state", "fk"], 1], v];   // fk: fewer and fainter toward the sides
  map.setPaintProperty("fp-fill", "fill-opacity", hide || !shade ? 0 : fk(lack(hover(inside(["min", 0.9, ["*", k, ["coalesce", ["feature-state", "dfill"], ["get", "fill"], 0.18]]], 0.02)))));   // dfill, dline: dense areas (denseView)
  const op = Math.max(0, Math.min(1, extras().outlineOpacity ?? 1));   // the slider in Captures
  map.setPaintProperty("fp-line", "line-opacity", hide ? 0 : fk(lack(inside(["*", line * op, ["coalesce", ["feature-state", "dline"], ["get", "line"], 1]], 0.06 * op))));
  const hop = Math.max(0.05, Math.min(1, extras().heatOpacity ?? 1));   // the heatmap's own slider
  map.heatOp = hide || !op ? hop : ["interpolate", ["linear"], ["zoom"], 2.5, hop, 4, 0]; if (map.getLayer("heat")) map.setPaintProperty("heat", "heatmap-opacity", map.heatOp);   // the outlines take over from the heatmap when zooming in (they start at 2.5)
}
// the menu of what a map shows; the choices hold for all maps and are kept in this browser
export const showSites = map => map && map.getLayer("sites") && map.setLayoutProperty("sites", "visibility", extras().sites ? "visible" : "none");   // not the explorer, which has its Sites menu
export const SITES_TOO = `<label class="check"><input type="checkbox" data-show="sites"> Cal/val sites</label>`;
export const colourBox = (key, what) => `<input type="color" data-colour="${key}" aria-label="${what}" title="${what}"><button type="button" class="colreset" data-colourreset="${key}" title="Back to the usual colour" aria-label="Back to the usual colour">↺</button>`;
// how captures show when zoomed out: one choice for the three switches dots, counts (their numbers) and heat
export const MARK_PARTS = [["dots", "Dots"], ["counts", "Numbers"], ["heat", "Heatmap"]];   // how the captures show when zoomed out: any combination
const SHADE = `<label class="vrow pinsrow" title="Outlines: the area each capture covers (numbers when zoomed out). Pins: one pin at each capture's middle, all of them, never counted together."><span>Drawn as</span><select data-pins aria-label="Captures drawn as"><option value="off">Outlines</option><option value="far">Pins when zoomed out</option><option value="always">Pins</option></select></label><label class="vrow dense" title="Where many captures lie over each other. Fade: every outline and shading fainter by how many lie over it."><span>Dense areas</span><select data-dense aria-label="Dense areas"><option value="fade">Fade</option><option value="off">As they are</option></select></label><label class="check"><input type="checkbox" data-show="shade"> Shaded area ${colourBox("shadeColour", "Colour of the shaded area")}</label><label class="vrow sub strength"><span>Strength</span><input type="range" data-strength min="0.2" max="4" step="0.1" aria-label="Strength of the shading"></label>`;
const OWN = { tickColour: "#38bdf8", pointedColour: "#00e5ff", dotColour: "#0b6e8f", outlineColour: null, shadeColour: null, chosenColour: "#ffb300" };   // the usual colours
/* the height of the ground (View, Terrain): its own section, both off unless chosen; Copernicus GLO-30 self-hosted is to come (TODO 119) */
const TERRAIN = `<div class="terrainset"><label class="vrow" title="Where the heights come from; None: no hillshade and no 3D terrain (nothing is loaded)"><span>Heights</span><select data-demsource aria-label="Terrain source">${DEM_SOURCES.map(([k, t, off]) => `<option value="${k}" ${off ? "disabled" : ""}>${t}</option>`).join("")}</select></label>`
  + `<label class="check sub"><input type="checkbox" data-terrain="hillshade" data-tip="Shading from the height of the ground and sea floor"> Hillshade</label><label class="check sub"><input type="checkbox" data-terrain="terrain" data-tip="The ground in 3D, seen once the map is tilted; the captures lie on it"> Terrain in 3D</label><label class="vrow sub reliefrow"><span>Relief ×<span data-reliefv></span></span><input type="range" data-relief min="1" max="5" step="0.5" aria-label="How much the terrain is raised"></label>`
  + `<p class="mute small gpunote">⚠ GPU intensive, 3D terrain especially. The heights load from AWS while either is on.</p></div>`;
// the rows of the map settings, by part: Explore lays out its Look tab from them, the other maps' menus from showParts.
// One kind of row for each kind of setting: on/off a switch (label.check), a choice or a number a field (label.vrow: its name
// over the control), a colour the swatch beside its switch; sub-rows (.sub) under the row they belong to
const subhead = (t, tip) => `<p class="vsubhead" title="${tip}">${t}</p>`;
export const showBits = (sites = false) => ({
  opened: `<label class="check"><input type="checkbox" data-show="chosen"> Outline ${colourBox("chosenColour", "Colour of the opened capture's outline")}</label>`,
  selected: `<label class="check"><input type="checkbox" data-show="tickLine"> Outline ${colourBox("tickColour", "Colour of the selected captures")}</label><label class="check" title="A light fill in their colour; never while a mosaic is on"><input type="checkbox" data-show="tickTint"> Shaded area</label>`,
  pointed: `<label class="check"><input type="checkbox" data-show="pointed"> Outline ${colourBox("pointedColour", "Colour of the outline when pointing")}</label><label class="check"><input type="checkbox" data-show="pointTip"> Name and picture</label>`,
  others: `<label class="check" title="Fewer captures at once: only those whose middle lies within a circle around the middle of the map (a ring shows it); the opened and selected ones always. The lists and counts are not changed."><input type="checkbox" data-show="nearOnly"> Only near the middle of the map</label><label class="vrow sub"><span class="rvname">Circle radius <b class="rv" data-nearkmv></b></span><input type="range" data-nearkm min="0" max="1000" step="1" aria-label="Radius of the circle"></label><label class="check"><input type="checkbox" data-show="outlines"> Outline ${colourBox("outlineColour", "Colour of the outlines")}</label><label class="vrow sub"><span>Opacity</span><input type="range" data-lineop min="0.05" max="1" step="0.05" aria-label="Opacity of the outlines"></label>`,
  shade: SHADE,
  get map() { return this.lines + this.globe; },
  lines: `<label class="check"><input type="checkbox" data-show="grid"> Latitude and longitude</label><label class="vrow sub"><span>Line spacing</span><select data-density aria-label="Distance of the latitude and longitude lines">${DENSITIES.map(([k, t]) => `<option value="${k}">${t}</option>`).join("")}</select></label><label class="check sub"><input type="checkbox" data-show="gridText"> Numbers on the lines</label><label class="check"><input type="checkbox" data-show="labels"> Names of places</label>${sites ? SITES_TOO : ""}<label class="check" title="City lights with Blue Marble"><input type="checkbox" data-show="night"> Night side</label>`,
  globe: `<label class="check"><input type="checkbox" data-show="space"> Space behind the globe</label><label class="check"><input type="checkbox" data-show="sun"> Sun behind the globe</label><label class="vrow airrow" title="How much haze and glow toward the horizon when the view is tilted (0: none)"><span>Air at the limb</span><input type="range" data-air min="0" max="1.5" step="0.05" aria-label="Strength of the air toward the limb"></label>`,
  tools: `<label class="check"><input type="checkbox" data-show="scale"> Distance scale</label><label class="check"><input type="checkbox" data-show="coords"> Coordinates under the mouse</label><label class="check"><input type="checkbox" data-show="pad"> Arrow buttons</label>${navigator.geolocation && window.isSecureContext ? `<label class="check" title="The browser asks you; your position stays in your browser"><input type="checkbox" data-show="me"> My location</label>` : ""}<button type="button" class="wide keys" data-keys>Keyboard shortcuts (?)</button>`,
  terrain: TERRAIN,
  reset: `<button type="button" class="wide" data-showreset title="The usual choices of all of these">Reset all to the usual</button>`,
});
export const showParts = (more = "", outlines = true) => { const sites = more.includes(SITES_TOO), rest = more.replace(SITES_TOO, "").replace("<!--selected-->", "").replace("<!--shade-->", ""), b = showBits(sites);
  return { terrain: b.terrain, reset: b.reset, map: b.map, tools: b.tools,
    captures: subhead("Opened", "The capture whose Details are open (clicked)") + b.opened + subhead("Pointed at", "The capture under the mouse") + b.pointed + (outlines ? subhead("Other captures", "All the others on the map") + b.others + (more.includes("<!--shade-->") ? b.shade : "") : "") + (rest.trim() ? subhead("Zoomed out", "How the captures show when the map is zoomed out") + rest : "") }; };
export { subhead };
export const fillColours = d => d.querySelectorAll("[data-colour]").forEach(i => { const v = extras()[i.dataset.colour]; i.value = v || "#6d4bd1"; $(`[data-colourreset=${i.dataset.colour}]`, d).hidden = v === OWN[i.dataset.colour]; });
// coordinates to go to, the poles, and places of one's own (points, rectangles, polygons): on all maps; kept in the account
// when signed in (and watched there), else in this browser
export const GOTO_FORM = `<form class="row nowrap"><input name="where" placeholder="63.42, 10.39" aria-label="Latitude and longitude" autocomplete="off"><button class="primary">Go</button></form><p class="problem small" role="alert"></p><div class="row" style="justify-content:start"><button type="button" data-mark>Add a pin there</button><button type="button" data-pole="n" title="The globe turned to the North Pole">North pole</button><button type="button" data-pole="s" title="The globe turned to the South Pole">South pole</button></div><p class="mute small">Latitude, longitude: 63.42 10.39, 63.42N 10.39E or 63°25'N 10°23'E. A right click on the map offers to set a pin there.</p>`, PINS = `<div class="minelist" data-kind="pins"></div>`, ROIS = `<div class="minelist" data-kind="rois"></div>`;
const GOTO = `<details class="gotomenu"><summary>Places</summary><div><h3 class="pinshead">Go to</h3>${GOTO_FORM}<h3 class="pinshead">Pins</h3>${PINS}<h3 class="pinshead">Regions of interest</h3>${ROIS}</div></details>`;
function parseCoords(text) {                   // [lat, lon] or null
  const t = text.trim().toUpperCase().replace(/[,;]/g, " ").replace(/−/g, "-"), part = /([-+]?\d+(?:\.\d+)?)\s*°?\s*(?:(\d+(?:\.\d+)?)\s*['′’]\s*)?(?:(\d+(?:\.\d+)?)\s*(?:"|″|''|”)\s*)?([NSEWØV])?/g, found = [...t.matchAll(part)].filter(m => m[0].trim());
  if (found.length !== 2) return null; const one = m => ({ v: (Math.abs(+m[1]) + (+m[2] || 0) / 60 + (+m[3] || 0) / 3600) * (m[1].startsWith("-") ? -1 : 1) * (/[SWV]/.test(m[4] || "") ? -1 : 1), h: m[4] || "" });
  let [a, b] = found.map(one); if (/[EWØV]/.test(a.h) || /[NS]/.test(b.h)) [a, b] = [b, a]; if ((a.h && !/[NS]/.test(a.h)) || (b.h && !/[EWØV]/.test(b.h))) return null;
  return Math.abs(a.v) <= 90 && Math.abs(b.v) <= 360 ? [a.v, ((b.v + 540) % 360) - 180] : null;
}
export const MINE_COLOUR = "#e4572e", LOCAL_MOST = 50, MINE_FIND = 10, SHAPE_WORDS = { point: "Pin", box: "Rectangle", polygon: "Polygon" };
export const isPin = p => p.geometry.type === "Point", newName = shape => shape === "point" ? `Pin ${mine.list.filter(isPin).length + 1}` : `Region ${mine.list.filter(p => !isPin(p)).length + 1}`;
export const mine = { list: [], who: undefined, open: new Set(), after: null };
export const inAccount = () => !!state.user && !state.demo;
function localPlaces() {                      // the old markers (hypso.marks) become points the first time
  let l = read("mine", null);
  if (!Array.isArray(l)) { const old = read("marks", []); l = (Array.isArray(old) ? old : []).filter(m => isFinite(m.lat) && isFinite(m.lon)).map((m, i) => ({ name: m.label || `Marker ${i + 1}`, shape: "point", geometry: { type: "Point", coordinates: [m.lon, m.lat] } })); }
  return l.filter(p => p && p.geometry && SHAPE_WORDS[p.shape]).slice(0, LOCAL_MOST).map((p, i) => ({ colour: MINE_COLOUR, note: "", ...p, id: "b" + i, local: true, watch: false }));
}
const keepLocal = l => { try { localStorage.setItem("hypso.mine", JSON.stringify(l.slice(0, LOCAL_MOST).map(({ id, local, watch, ...p }) => p))); } catch { /* */ } };
const byName = (a, b) => String(a.name).localeCompare(String(b.name), undefined, { numeric: true, sensitivity: "base" });
export async function loadMine(force) {
  const who = inAccount() ? state.user.name : null; if (!force && mine.who === who) return mine.list;
  mine.list = (who ? (await api("places").catch(() => ({ places: [] }))).places : localPlaces()).sort(byName); mine.who = who; return mine.list;   // by name, so every list and menu of them is too
}
export const mineOf = id => mine.list.find(p => String(p.id) === String(id));
export async function mineDo(action, data) {          // add (one, or {places: [...]}), change ({id, ...}), delete ({id})
  let out = {};
  if (inAccount()) out = await api("places/" + action, data);
  else {
    let l = localPlaces();
    if (action === "add") { const items = data.places || [data]; if (l.length + items.length > LOCAL_MOST) throw Error(`At most ${LOCAL_MOST} pins in this browser; signed in, up to 200 are kept in your account.`); out.id = data.places ? items.map((_, i) => "b" + (l.length + i)) : "b" + l.length; l = [...l, ...items.map(x => ({ colour: MINE_COLOUR, note: "", ...x }))]; }
    else if (action === "change") l = l.map(p => p.id === data.id ? { ...p, ...data, id: p.id } : p);
    else l = l.filter(p => p.id !== data.id);
    keepLocal(l);
  }
  await loadMine(true); redrawMine(); return out;
}
const redrawMine = () => { state.maps.forEach(drawMine); document.querySelectorAll(".minelist").forEach(b => b.redraw && b.redraw()); if (mine.after) mine.after(); dispatchEvent(new Event("hypso-places")); };
// geometry: a footprint covers a point, or overlaps an area (as the server's watch does)
export const ringsOf = g => (g.type === "MultiPolygon" ? g.coordinates : [g.coordinates]).map(p => p[0].slice(0, -1));
export function inRing(ring, x, y) { let odd = false; for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) { const [xi, yi] = ring[i], [xj, yj] = ring[j]; if ((yi > y) !== (yj > y) && x < (xj - xi) * (y - yi) / (yj - yi) + xi) odd = !odd; } return odd; }
function crosses(a, b, c, d) { const o = (p, q, r) => (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]); return o(a, b, c) * o(a, b, d) < 0 && o(c, d, a) * o(c, d, b) < 0; }
export function covers(fp, g) {
  if (!fp || !g) return false; const rings = ringsOf(fp);
  if (g.type === "Point") return rings.some(r => inRing(r, ...g.coordinates));
  const area = g.coordinates[0].slice(0, -1), edges = r => r.map((p, i) => [p, r[(i + 1) % r.length]]);
  return rings.some(r => area.some(p => inRing(r, ...p)) || r.some(p => inRing(area, ...p)) || edges(r).some(([a, b]) => edges(area).some(([c, d]) => crosses(a, b, c, d))));
}
export function distanceKm(q, g) {                    // from [lon, lat] to a pin, or to the edge of a region; flat near q, enough for some hundred km
  const k = Math.cos(q[1] * Math.PI / 180), xy = r => [(((r[0] - q[0] + 540) % 360) - 180) * 111.32 * k, (r[1] - q[1]) * 110.57];
  if (g.type === "Point") return Math.hypot(...xy(g.coordinates));
  const r = g.coordinates[0].map(xy); let best = Infinity;
  for (let i = 0; i + 1 < r.length; i++) { const [a, b] = [r[i], r[i + 1]], dx = b[0] - a[0], dy = b[1] - a[1], t = Math.max(0, Math.min(1, -(a[0] * dx + a[1] * dy) / (dx * dx + dy * dy || 1))); best = Math.min(best, Math.hypot(a[0] + t * dx, a[1] + t * dy)); }
  return best;
}
export const overPlace = (p, list = state.captures) => list.filter(c => covers(state.footprints.get(c.name), p.geometry));
export const placeCentre = p => { if (p.geometry.type === "Point") return p.geometry.coordinates; const r = p.geometry.coordinates[0].slice(0, -1); return [r.reduce((s, q) => s + q[0], 0) / r.length, r.reduce((s, q) => s + q[1], 0) / r.length]; };
export const placeBounds = p => { const b = new maplibregl.LngLatBounds(); (p.geometry.type === "Point" ? [p.geometry.coordinates] : p.geometry.coordinates[0]).forEach(q => b.extend(q)); return b; };
export function placeWhere(p) {
  if (p.geometry.type === "Point") { const [x, y] = p.geometry.coordinates; return `${degrees(y, "N", "S")}, ${degrees(x, "E", "W")}`; }
  const r = p.geometry.coordinates[0].slice(0, -1), y0 = Math.min(...r.map(q => q[1])), y1 = Math.max(...r.map(q => q[1])), x0 = Math.min(...r.map(q => q[0])), x1 = Math.max(...r.map(q => q[0]));
  const k = 111.32, km = Math.abs(r.reduce((s, q, i) => { const n = r[(i + 1) % r.length]; return s + (q[0] * n[1] - n[0] * q[1]); }, 0) / 2) * k * k * Math.cos((y0 + y1) / 2 * Math.PI / 180);
  return `${r.length} corners, ${degrees(y0, "N", "S")} to ${degrees(y1, "N", "S")}, ${degrees(x0, "E", "W")} to ${degrees(x1, "E", "W")}, about ${km < 10 ? km.toFixed(1) : Math.round(km).toLocaleString("en")} km²`;
}
// a place's second line in the lists: where a pin is; a region's kind and size
export const placeShort = p => { if (isPin(p)) { const [x, y] = p.geometry.coordinates; return `${Math.abs(y).toFixed(2)}°\u00a0${y < 0 ? "S" : "N"}, ${Math.abs(x).toFixed(2)}°\u00a0${x < 0 ? "W" : "E"}`; } const m = placeWhere(p).match(/about ([\d.,]+) km²/); return `${SHAPE_WORDS[p.shape]}${m ? `, about ${m[1]} km²` : ""}`; };
// captures over it (all captures, as the cal/val sites' counts), kept until its shape or the captures change
const COUNTS = new Map();
export const placeCount = p => { if (!state.footprints?.size || !state.captures?.length) return 0; const k = `${p.id}|${state.captures.length}|${JSON.stringify(p.geometry)}`; if (!COUNTS.has(k)) COUNTS.set(k, overPlace(p).length); return COUNTS.get(k); };
// on the map as it is (any part of it, for a region)
const placeIn = (p, b) => { if (isPin(p)) return b.contains(p.geometry.coordinates); const r = placeBounds(p); return !(r.getWest() > b.getEast() || r.getEast() < b.getWest() || r.getSouth() > b.getNorth() || r.getNorth() < b.getSouth()); };
const boxRing = (a, b) => [[a[0], a[1]], [b[0], a[1]], [b[0], b[1]], [a[0], b[1]], [a[0], a[1]]];
const rounded = q => [+(+q[0]).toFixed(5), +(+q[1]).toFixed(5)];
// GeoJSON in and out
export function placesFromGeoJSON(data) {
  const feats = data.type === "FeatureCollection" ? data.features : data.type === "Feature" ? [data] : [{ type: "Feature", properties: {}, geometry: data }], out = [];
  for (const f of feats || []) {
    const g = f && f.geometry, pr = (f && f.properties) || {}, colour = [pr.colour, pr.color, pr["marker-color"], pr.stroke].find(v => /^#[0-9a-f]{6}$/i.test(v || "")) || MINE_COLOUR;
    const base = { name: String(pr.name || pr.title || pr.Name || `Imported ${out.length + 1}`).slice(0, 80), note: String(pr.note || pr.description || "").slice(0, 1000), colour, watch: !!pr.watch };
    if (!g) continue;
    if (g.type === "Point") out.push({ ...base, shape: "point", geometry: { type: "Point", coordinates: rounded(g.coordinates) } });
    for (const poly of g.type === "Polygon" ? [g.coordinates] : g.type === "MultiPolygon" ? g.coordinates : []) {
      const ring = poly[0].map(rounded), xs = new Set(ring.map(q => q[0])), ys = new Set(ring.map(q => q[1]));
      out.push({ ...base, shape: pr.shape === "box" || (ring.length === 5 && xs.size === 2 && ys.size === 2) ? "box" : "polygon", geometry: { type: "Polygon", coordinates: [ring] } });
    }
  }
  return out;
}
export const placesToGeoJSON = list => JSON.stringify({ type: "FeatureCollection", features: list.map(p => ({ type: "Feature", properties: { name: p.name, shape: p.shape, colour: p.colour, note: p.note, watch: !!p.watch }, geometry: p.geometry })) }, null, 1);
// on a map: points as markers (dragged to move them), areas as a layer; the editor of corners and the drawing of new places
// Undo (Ctrl+Z, ⌘Z): while corners are edited or a shape is drawn, the last step there; otherwise the last move of a pin or
// area (a drag, or saved corners), put back where it was. Kept for this page only. A locked place is not moved.
const moves = [], MOST_MOVES = 50;
const noteMove = p => { moves.push({ id: p.id, shape: p.shape, geometry: p.geometry, name: p.name }); if (moves.length > MOST_MOVES) moves.shift(); };
function sayOnMaps(text) {                             // a short line at the foot of the maps (not over an editor's bar)
  for (const map of state.maps) { if (map.editing || map.placing) continue; const bar = mineBar(map, `<span>${esc(text)}</span>`); bar.classList.add("say"); clearTimeout(bar.gone); bar.gone = setTimeout(() => bar.isConnected && bar.classList.contains("say") && bar.remove(), 2600); }
}
let undoWired = false;
function wireUndo() {
  if (undoWired) return; undoWired = true;
  document.addEventListener("keydown", async e => {
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || e.key.toLowerCase() !== "z" || /^(INPUT|TEXTAREA|SELECT)$/.test(e.target.tagName) || e.target.isContentEditable) return;
    const busy = state.maps.find(m => m.undoStep && document.body.contains(m.getContainer()));
    if (busy) { e.preventDefault(); busy.undoStep(); return; }
    const last = moves.pop(); if (!last) return; e.preventDefault();
    const p = mineOf(last.id); if (!p) return sayOnMaps(`${last.name}: deleted, nothing to undo`);
    if (p.locked) { moves.push(last); return sayOnMaps(`${p.name} is locked: unlock it to move it back`); }
    try { await mineDo("change", { id: p.id, shape: last.shape, geometry: last.geometry }); sayOnMaps(`${p.name}: moved back (Ctrl+Z)`); } catch (x) { sayOnMaps(x.message); }
  });
}
// a lock: not moved by dragging or editing corners until unlocked; the same box everywhere a place is edited
export const lockBox = p => `<label class="check" title="A locked ${isPin(p) ? "pin is not dragged" : "region's corners are not edited"} by mistake"><input type="checkbox" name="locked" ${p.locked ? "checked" : ""}> Locked: not moved</label>`;
export function wireLock(f, p) { if (f.locked) f.locked.onchange = () => mineDo("change", { id: p.id, locked: f.locked.checked }).catch(x => { f.locked.checked = !f.locked.checked; const w = f.querySelector(".problem"); if (w) w.textContent = x.message; }); }
function pinPopup(p) {                          // a pin's popup on the map: change its name and colour, or delete it, there
  const el = document.createElement("form"); el.className = "pinpop";
  el.innerHTML = `<input name="name" maxlength="80" required value="${esc(p.name)}" aria-label="Name"><div class="row"><input type="color" name="colour" value="${esc(p.colour || MINE_COLOUR)}" aria-label="Colour"><button class="primary small">Save</button><button type="button" class="small" data-del>Delete</button></div><p class="mute small">${placeWhere(p)}${p.note ? `<br>${esc(p.note)}` : ""}</p>${lockBox(p)}<a href="#/captures?mine=${encodeURIComponent(p.id)}">Captures here</a> <span class="mute small">${p.locked ? "Locked: unlock it to drag it." : "Drag the pin to move it; Ctrl+Z puts it back."}</span><p class="problem small" role="alert"></p>`;
  wireLock(el, p);
  el.onsubmit = e => { e.preventDefault(); mineDo("change", { id: p.id, name: el.elements.name.value, colour: el.elements.colour.value }).catch(x => { $(".problem", el).textContent = x.message; }); };
  $("[data-del]", el).onclick = () => mineDo("delete", { id: p.id }).catch(x => { $(".problem", el).textContent = x.message; });
  el.addEventListener("click", e => e.stopPropagation()); el.addEventListener("keydown", e => e.stopPropagation()); return el;
}
function drawMine(map) {
  (map.marks || []).forEach(m => m.remove());
  map.marks = mine.list.filter(p => p.geometry.type === "Point" && p.id !== map.editing?.id).map(p => {
    const m = new maplibregl.Marker({ color: p.colour || MINE_COLOUR, draggable: !p.locked, className: "minemarker" + (p.locked ? " locked" : "") }).setLngLat(p.geometry.coordinates).setPopup(new maplibregl.Popup({ offset: 28, maxWidth: "260px" }).setDOMContent(pinPopup(p))).addTo(map);
    let dragged = false; m.on("dragstart", () => { dragged = true; });
    m.on("dragend", () => { setTimeout(() => { dragged = false; }, 0); const q = m.getLngLat().wrap(); noteMove(p); wireUndo(); mineDo("change", { id: p.id, shape: "point", geometry: { type: "Point", coordinates: rounded([q.lng, q.lat]) } }).catch(e => alert(e.message)); });
    m.getElement().addEventListener("click", e => { e.stopPropagation(); if (!dragged) m.togglePopup(); }); m.getElement().title = p.name + (p.locked ? " (locked)" : ""); return m;
  });
  const areas = mine.list.filter(p => p.geometry.type === "Polygon").map(p => ({ type: "Feature", properties: { id: String(p.id), name: p.name, colour: p.colour || MINE_COLOUR }, geometry: map.editing?.id === p.id ? map.editing.geometry : p.geometry }));
  if (map.editing && map.editing.id == null) areas.push({ type: "Feature", properties: { id: "", name: "", colour: MINE_COLOUR }, geometry: map.editing.geometry });
  const src = map.getSource && map.getSource("mine"); if (src) src.setData({ type: "FeatureCollection", features: areas });
}
export function mineBar(map, html) {
  let bar = map.getContainer().querySelector(".minebar"); if (!html) { bar?.remove(); return null; }
  if (!bar) { bar = document.createElement("div"); bar.className = "minebar"; map.getContainer().appendChild(bar); }
  bar.className = "minebar"; bar.innerHTML = html; return bar;
}
function stopEditing(map) {
  (map.handles || []).forEach(h => h.remove()); map.handles = []; map.editing = null; map.placing = false; map.undoStep = null; map.getCanvas().style.cursor = "";
  if (map.drawOff) { map.drawOff(); map.drawOff = null; } mineBar(map, ""); map.doubleClickZoom.enable(); drawMine(map);
}
export function editCorners(map, p) {                 // drag the corners; the small ones between add a corner; a right click on a corner takes it away
  if (p.locked) { sayOnMaps(`${p.name} is locked: unlock it to edit its corners`); return; }
  stopEditing(map); const ring = p.geometry.coordinates[0].slice(0, -1).map(q => [...q]), box = p.shape === "box", past = [];
  const before = () => { past.push(ring.map(q => [...q])); if (past.length > 100) past.shift(); };
  map.editing = { id: p.id, geometry: p.geometry }; wireUndo();
  map.undoStep = () => { const r = past.pop(); if (!r) return; ring.splice(0, ring.length, ...r); show(); handles(); };
  const show = () => { map.editing.geometry = { type: "Polygon", coordinates: [[...ring, ring[0]]] }; drawMine(map); };
  const handles = () => {
    (map.handles || []).forEach(h => h.remove()); map.handles = [];
    ring.forEach((q, i) => {
      const el = document.createElement("div"); el.className = "vtx"; el.title = box ? "Drag" : "Drag; a right click takes this corner away";
      const h = new maplibregl.Marker({ element: el, draggable: true }).setLngLat(q).addTo(map);
      h.on("dragstart", before); h.on("drag", () => { const l = h.getLngLat(); if (box) { const o = ring[(i + 2) % 4]; ring.splice(0, 4, ...boxRing([o[0], o[1]], [l.lng, l.lat]).slice(0, 4)); map.handles.forEach((x, j) => j < 4 && j !== i && x.setLngLat(ring[j])); } else ring[i] = [l.lng, l.lat]; show(); });
      h.on("dragend", handles);
      el.addEventListener("contextmenu", e => { e.preventDefault(); e.stopPropagation(); if (!box && ring.length > 3) { before(); ring.splice(i, 1); show(); handles(); } });
      el.addEventListener("click", e => e.stopPropagation()); map.handles.push(h);
    });
    if (!box) ring.forEach((q, i) => {
      const n = ring[(i + 1) % ring.length], el = document.createElement("div"); el.className = "vtx mid"; el.title = "Click or drag: a corner here";
      const h = new maplibregl.Marker({ element: el, draggable: true }).setLngLat([(q[0] + n[0]) / 2, (q[1] + n[1]) / 2]).addTo(map);
      const add = () => { const l = h.getLngLat(); before(); ring.splice(i + 1, 0, [l.lng, l.lat]); show(); handles(); };
      h.on("dragend", add); el.addEventListener("click", e => { e.stopPropagation(); add(); }); map.handles.push(h);
    });
  };
  const bar = mineBar(map, `<b>${esc(p.name)}</b> <span class="mute small">${box ? "drag the corners" : "drag the corners; the small dots add one; a right click on a corner takes it away"}; Ctrl+Z takes a step back</span><button type="button" class="primary" data-ok>Save</button><button type="button" data-no>Cancel</button><p class="problem small" role="alert"></p>`);
  $("[data-no]", bar).onclick = () => stopEditing(map);
  $("[data-ok]", bar).onclick = async () => { try { const was = mineOf(p.id) || p; await mineDo("change", { id: p.id, shape: p.shape, geometry: { type: "Polygon", coordinates: [[...ring, ring[0]].map(rounded)] } }); if (past.length) noteMove(was); stopEditing(map); } catch (e) { $(".problem", bar).textContent = e.message; } };
  show(); handles(); map.fitBounds(placeBounds(p), { padding: 80, maxZoom: 10 });
}
export function drawNew(map, shape) {                  // a click: a point; two clicks: a rectangle; clicks, then a double click or Enter: a polygon
  stopEditing(map); map.placing = true; map.getCanvas().style.cursor = "crosshair"; map.doubleClickZoom.disable();
  const pts = [], say = { point: "Click where it is.", box: "Click one corner, then the opposite one.", polygon: "Click the corners; a double click, Enter or a click on the first corner ends it. Backspace takes the last one back." }[shape];
  const bar = mineBar(map, `<b>New ${SHAPE_WORDS[shape].toLowerCase()}</b> <span class="mute small">${say} Esc stops.</span>${shape === "polygon" ? `<button type="button" class="primary" data-ok>Finish</button>` : ""}<button type="button" data-no>Cancel</button><p class="problem small" role="alert"></p>`);
  const draft = (to) => { map.editing = { id: null, geometry: null }; const l = to ? [...pts, to] : pts; if (shape === "box" && l.length === 2) map.editing.geometry = { type: "Polygon", coordinates: [boxRing(l[0], l[1])] }; else if (l.length >= 2) map.editing.geometry = { type: "Polygon", coordinates: [[...l, l[0]]] }; else map.editing = null; drawMine(map); };
  const finish = async () => {
    const name = newName(shape);
    const g = shape === "point" ? { type: "Point", coordinates: rounded(pts[0]) } : { type: "Polygon", coordinates: [(shape === "box" ? boxRing(pts[0], pts[1]) : [...pts, pts[0]]).map(rounded)] };
    try { const out = await mineDo("add", { name, shape, geometry: g }); stopEditing(map); document.querySelectorAll(".minelist").forEach(b => b.open && b.open(out.id)); } catch (e) { $(".problem", bar).textContent = e.message; }
  };
  const lng = e => { const q = e.lngLat.wrap(); return [q.lng, q.lat]; };
  const click = e => {
    const q = lng(e); if (shape === "polygon" && pts.length >= 3) { const a = map.project(pts[0]); if (Math.hypot(a.x - e.point.x, a.y - e.point.y) < 10) return finish(); }
    pts.push(q); if (shape === "point" || (shape === "box" && pts.length === 2)) return finish(); draft();
  };
  const move = e => { if (pts.length) draft(lng(e)); };
  const dbl = e => { e.preventDefault(); if (shape === "polygon") { pts.pop(); if (pts.length >= 3) finish(); } };
  const key = e => { if (e.key === "Escape") stopEditing(map); else if (e.key === "Enter" && shape === "polygon" && pts.length >= 3) finish(); else if (e.key === "Backspace" && pts.length && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); pts.pop(); draft(); } };
  wireUndo(); map.undoStep = () => { if (pts.length) { pts.pop(); draft(); } };
  map.on("click", click); map.on("mousemove", move); map.on("dblclick", dbl); document.addEventListener("keydown", key);
  map.drawOff = () => { map.off("click", click); map.off("mousemove", move); map.off("dblclick", dbl); document.removeEventListener("keydown", key); };
  $("[data-no]", bar).onclick = () => stopEditing(map); if ($("[data-ok]", bar)) $("[data-ok]", bar).onclick = () => pts.length >= 3 ? finish() : ($(".problem", bar).textContent = "At least 3 corners.");
}
function toPole(map, north) { polarView(map).on(north); }   // the poles: the polar view
// Polar view (Shape: North or South polar): the globe straight down over a pole, the pole in the middle. MapLibre keeps the
// centre within ±85.05°, so the centre stays there with north up: the pole is straight above it (below, in the south), and
// padding moves the view so the pole is in the middle; a change of the centre's longitude turns the map about the pole. A
// drag turns it, the wheel and the zoom buttons zoom about the pole. It is for the polar overview: zoomed in until the pole
// would need more padding than the map has, or any other move (opening a capture, Go to, the arrow keys), it gives way to
// the usual globe as it is.
const POLE_LAT = 85.051129, ZOOM_ONLY = new Set(["zoom", "duration", "easing", "animate", "essential", "around", "offset"]), NO_PAD = { top: 0, bottom: 0, left: 0, right: 0 };
export function polarView(map) {
  if (map.polarCtl) return map.polarCtl;
  let side = 0, drag = null; const cam = {};
  for (const n of ["flyTo", "easeTo", "jumpTo"]) { const f = cam[n] = map[n].bind(map);
    map[n] = (o = {}, ...r) => { if (side) { if (o.zoom != null && Object.keys(o).every(k => ZOOM_ONLY.has(k))) { const { around, offset, ...z } = o; return f(z, ...r); } off(); } return f(o, ...r); }; }
  const box = map.getCanvasContainer(), selecting = () => map.getContainer().classList.contains("selecting");
  const gap = () => Math.abs(map.project([0, side * 90]).y - map.project(map.getCenter()).y);   // pole to centre, in pixels (the same with any padding)
  // the tiles end at 85.05°: past it the globe shows the background (the sea's colour). Fine over the Arctic Ocean; over
  // Antarctica a disc of the base map's land colour covers it (its radius: the pole's gap to the centre)
  const cap = document.createElement("div"); cap.className = "polecap"; cap.hidden = true; box.insertBefore(cap, map.getCanvas().nextSibling);
  const capColour = () => map.baseKey === "osm" ? (isDark() ? "#272c31" : "#f2f2f2") : map.baseKey && map.baseKey !== "plain" ? "#eef2f5" : getComputedStyle(document.documentElement).getPropertyValue("--land").trim() || "#eef2f5";
  const capAt = g => { cap.hidden = side >= 0; if (cap.hidden) return; const d = g + 8, p = map.project([0, -90]); Object.assign(cap.style, { left: `${p.x - d}px`, top: `${p.y - d}px`, width: `${2 * d}px`, height: `${2 * d}px`, background: capColour() }); };
  const pad = () => { if (!side) return; const d = gap(); if (2 * d > 0.85 * map.getContainer().clientHeight) return off();
    map.transform.setPadding(side > 0 ? { ...NO_PAD, top: 2 * d } : { ...NO_PAD, bottom: 2 * d }); map.triggerRepaint(); capAt(d); };
  addEventListener("resize", () => pad());
  const angle = e => { const r = map.getContainer().getBoundingClientRect(), p = map.project([0, side * 90]); return Math.atan2(e.clientY - r.top - p.y, e.clientX - r.left - p.x); };
  box.addEventListener("pointerdown", e => { if (!side || e.button !== 0 || !e.isPrimary || e.shiftKey || selecting() || map.placing) return; drag = { a: angle(e), lon: map.getCenter().lng, x: e.clientX, y: e.clientY, on: false, id: e.pointerId }; });
  addEventListener("pointermove", e => { if (!drag || e.pointerId !== drag.id) return; if (!drag.on && Math.hypot(e.clientX - drag.x, e.clientY - drag.y) < 4) return; drag.on = true;
    let d = angle(e) - drag.a; d = Math.atan2(Math.sin(d), Math.cos(d)); cam.jumpTo({ center: [drag.lon + side * d * 180 / Math.PI, side * POLE_LAT], bearing: 0, pitch: 0 }); pad(); });
  addEventListener("pointerup", e => { if (drag && e.pointerId === drag.id) drag = null; }); addEventListener("pointercancel", () => { drag = null; });
  map.on("zoom", pad);
  const keep = v => { try { localStorage.setItem("hypso.polar", JSON.stringify(v)); } catch { /* */ } };
  function on(north) {
    if (!map.isGlobe) { const b = document.querySelector("#globe, #lglobe"); if (b) b.click(); else setGlobe(map, true); }
    const was = side; side = north ? 1 : -1; map.dragPan.disable(); map.dragRotate.disable(); map.touchPitch.disable(); map.keyboard.disable();
    map.scrollZoom.disable(); map.scrollZoom.enable({ around: "center" }); map.touchZoomRotate.disable(); map.touchZoomRotate.enable({ around: "center" }); map.touchZoomRotate.disableRotation();
    map.transform.setPadding(NO_PAD); cam.jumpTo({ center: [was ? map.getCenter().lng : 0, side * POLE_LAT], bearing: 0, pitch: 0 });
    const h = map.getContainer().clientHeight, d = gap(); if (d > 0) cam.jumpTo({ zoom: Math.max(map.getMinZoom(), map.getZoom() + Math.log2(0.09 * h / d)) });   // down to some 60° in view
    pad(); map.getContainer().classList.add("polar"); keep(north ? "n" : "s"); dispatchEvent(new Event("hypso-globe"));
  }
  function off() {
    if (!side) return; side = 0; drag = null; cap.hidden = true; map.transform.setPadding(NO_PAD); map.triggerRepaint();
    if (!selecting()) map.dragPan.enable(); map.dragRotate.enable(); map.touchPitch.enable(); map.keyboard.enable();
    map.scrollZoom.disable(); map.scrollZoom.enable(); map.touchZoomRotate.disable(); map.touchZoomRotate.enable();
    map.getContainer().classList.remove("polar"); keep(""); dispatchEvent(new Event("hypso-globe"));
  }
  return map.polarCtl = { on, off, side: () => side, refresh: pad };   // refresh: after a change of theme or base map (the disc's colour)
}
// the list of one's places (Places tab of Explore, Go to of the other maps)
function wireMineList(box, map) {               // each pin or region a fold: what it is, change it, go there
  const fly = p => { if (isPin(p)) map.flyTo({ center: p.geometry.coordinates, zoom: Math.max(6, Math.min(9, map.getZoom())) }); else map.fitBounds(placeBounds(p), { padding: 60, maxZoom: 10 }); };
  const pins = box.dataset.kind !== "rois", word = pins ? "pin" : "region";
  box.redraw = () => {
    const l = mine.list.filter(p => isPin(p) === pins), local = inAccount() && pins ? localPlaces() : [];
    box.innerHTML = `<div class="row minetools" role="group" aria-label="New ${word}">${pins ? `<button type="button" data-new="point" title="A pin: then click on the map (or a right click on the map: Add a pin here)">+ Pin</button>` : `<button type="button" data-new="box" title="A rectangle: then click two opposite corners">▭ Rectangle</button><button type="button" data-new="polygon" title="A polygon: then click its corners">⬠ Polygon</button>`}</div>${local.length ? `<p class="small">${local.length} pin${local.length > 1 ? "s" : ""} or region${local.length > 1 ? "s" : ""} kept in this browser only. <button type="button" class="small" data-move>Move to your account</button></p>` : ""}${l.length ? `<div class="vgroup placegroup"><p class="vsubhead" title="A click on a ${word} goes there; the number is the captures whose footprint covers it">Go to a ${word}</p>` : ""}${l.length > 1 ? `<label class="check" title="Only the ${word}s on the map as it is now; the list follows the map"><input type="checkbox" class="mineview" ${read("mineInView", false) ? "checked" : ""}> In view only</label>` : ""}${l.length > MINE_FIND ? `<input type="search" class="minefind" placeholder="Find a ${word}" aria-label="Find a ${word} by name or note">` : ""}${l.length > 1 ? `<p class="mute small minenone" hidden>No ${word} ${l.length > MINE_FIND ? "matches that here" : "in view"}.</p>` : ""}
      <div class="minefolds">${l.map(p => `<details class="minefold" data-id="${esc(String(p.id))}" ${mine.open.has(String(p.id)) ? "open" : ""}><summary class="placerow" title="Go there"><span class="sw" style="background:${esc(p.colour || MINE_COLOUR)}"></span><span class="pname"><b class="nm">${esc(p.name)}</b><small class="mute">${esc(placeShort(p))}${p.watch ? ' <span title="Watched: a message when a new capture covers it">🔔</span>' : ""}${p.locked ? ' <span title="Locked: not moved">🔒</span>' : ""}</small></span>${(n => n ? `<button type="button" class="small count" data-count title="Captures whose footprint covers it (a click: only those)">${n}</button>` : "")(placeCount(p))}<button type="button" class="small edit" data-edit title="Change it" aria-label="Change ${esc(p.name)}" aria-expanded="${mine.open.has(String(p.id))}">✎</button></summary>
        <form class="mineedit">${isPin(p) ? "" : `<p class="mute small">${placeWhere(p)}</p>`}<label>Name <input name="name" maxlength="80" required value="${esc(p.name)}"></label><label class="vrow"><span>Colour</span><input type="color" name="colour" value="${esc(p.colour || MINE_COLOUR)}"></label><label>Note <textarea name="note" rows="2" maxlength="1000">${esc(p.note || "")}</textarea></label>${inAccount() ? `<label class="check"><input type="checkbox" name="watch" ${p.watch ? "checked" : ""}> Watch: a message when a new capture covers it</label>` : `<p class="mute small">Signed in, a ${word} can be watched: a message when a new capture covers it.</p>`}${lockBox(p)}<div class="minebtns"><button class="primary">Save</button>${isPin(p) ? "" : `<button type="button" data-corners ${p.locked ? 'disabled title="Locked: unlock it to edit its corners"' : 'title="Move its corners on the map"'}>Corners</button>`}<button type="button" data-here title="Only the captures over it, in Explore">Captures</button><button type="button" data-del>Delete</button></div>${isPin(p) && !p.locked ? `<p class="mute small">Drag the pin on the map to move it; Ctrl+Z puts it back.</p>` : ""}<p class="problem small" role="alert"></p></form></details>`).join("")}</div>${l.length ? "</div>" : ""}
      ${l.length ? "" : `<p class="mute small">${pins ? "None yet: + Pin, or a right click on the map, then Add a pin here." : "None yet: draw a rectangle or a polygon, or import GeoJSON under Pins and regions."}</p>`}
      <p class="small"><a href="#/account/places">Pins and regions</a>: all of them, import, export${inAccount() ? ", watching" : `; kept in this browser only${state.user ? "" : " (signed in, in your account, and they can be watched)"}`}.</p>`;
    const q = $(".minefind", box), inView = $(".mineview", box);   // filters: by name or note (with many, kept over redraws) and in view only (kept)
    const run = () => { const w = (q?.value || "").toLowerCase().trim(), b = inView?.checked && map ? map.getBounds() : null; let n = 0;
      box.querySelectorAll("details.minefold").forEach(d => { const p = mineOf(d.dataset.id), hit = !!p && (!w || `${p.name} ${p.note || ""}`.toLowerCase().includes(w)) && (!b || placeIn(p, b)); d.hidden = !hit; n += hit; });
      const none = $(".minenone", box); if (none) none.hidden = n > 0; };
    box.filter = run; if (q) { q.value = box.q || ""; q.oninput = () => { box.q = q.value; run(); }; }
    if (inView) inView.onchange = () => { try { localStorage.setItem("hypso.mineInView", JSON.stringify(inView.checked)); } catch { /* */ } document.querySelectorAll(".minelist, .sitebox").forEach(x => { const c = $(".mineview", x); if (c) c.checked = inView.checked; x.filter?.(); }); };
    if (!box.viewHooked && map) { box.viewHooked = true; map.on("moveend", () => { if (document.body.contains(box)) box.filter?.(); }); }
    run();
    box.querySelectorAll("details.minefold").forEach(d => {
      const p = mineOf(d.dataset.id), f = $("form", d);
      d.ontoggle = () => d.open ? mine.open.add(String(p.id)) : mine.open.delete(String(p.id));
      f.colour.oninput = () => { $(".sw", d).style.background = f.colour.value; };
      f.onsubmit = async e => { e.preventDefault(); try { await mineDo("change", { id: p.id, name: f.name.value, colour: f.colour.value, note: f.note.value, ...(f.watch ? { watch: f.watch.checked } : {}) }); } catch (x) { $(".problem", f).textContent = x.message; } };
      if ($("[data-corners]", f)) $("[data-corners]", f).onclick = () => editCorners(map, p);
      wireLock(f, p);
      $("[data-here]", f).onclick = () => state.usePlace ? state.usePlace(p.id) : (location.hash = "#/captures?mine=" + encodeURIComponent(p.id));
      $("[data-del]", f).onclick = () => { if (confirm(`Delete ${p.name}?`)) mineDo("delete", { id: p.id }).catch(x => { $(".problem", f).textContent = x.message; }); };
      $("summary", d).onclick = e => { e.preventDefault(); if (e.target.closest("[data-edit]")) { d.open = !d.open; $("[data-edit]", d).setAttribute("aria-expanded", d.open); return; } if (e.target.closest("[data-count]")) return $("[data-here]", f).click(); fly(p); };
    });
  };
  box.open = (id, go) => { const p = mineOf(id); if (p && isPin(p) === pins) { mine.open.add(String(id)); box.redraw(); const d = box.querySelector(`details[data-id="${CSS.escape(String(id))}"]`); if (d) d.scrollIntoView({ block: "nearest" }); if (go) fly(p); } };
  box.onclick = async e => {
    const b = e.target.closest("button"); if (!b || b.closest(".minefold")) return; e.stopPropagation();
    if (b.dataset.new) return drawNew(map, b.dataset.new);
    if (b.dataset.move != null) { try { await api("places/add", { places: localPlaces().map(({ id, local, watch, ...p }) => p) }); localStorage.removeItem("hypso.mine"); localStorage.setItem("hypso.marks", "[]"); await loadMine(true); redrawMine(); } catch (x) { alert(x.message); } }
  };
  box.redraw();
}
export function wireGoto(box, map) {
  const d = $(".gotomenu", box) || box, form = $("form", d), bad = $(".problem", d), say = t => { bad.textContent = t; }, fly = (lat, lon) => map.flyTo({ center: [lon, lat], zoom: Math.max(6, Math.min(9, map.getZoom())) });
  const typed = () => { const c = parseCoords(form.elements.where.value); say(c ? "" : "Latitude and longitude, for example 63.42, 10.39"); return c; };
  const mark = (lat, lon) => mineDo("add", { name: newName("point"), shape: "point", geometry: { type: "Point", coordinates: rounded([lon, lat]) } }).then(out => document.querySelectorAll(".minelist").forEach(b => b.open && b.open(out.id))).catch(e => say(e.message));
  form.onsubmit = e => { e.preventDefault(); const c = typed(); if (c) fly(...c); };
  $("[data-mark]", d).onclick = () => { const c = typed(); if (c) { mark(...c); fly(...c); } };
  d.querySelectorAll("[data-pole]").forEach(b => b.onclick = () => toPole(map, b.dataset.pole === "n"));
  map.on("contextmenu", ev => {                // a right click asks first: a pin set by accident was too easy (TODO 57)
    if (map.placing) return; ev.preventDefault(); const p = ev.lngLat.wrap(), el = document.createElement("div"); el.className = "pinask";
    el.innerHTML = `<p class="mute small">${degrees(p.lat, "N", "S")}, ${degrees(p.lng, "E", "W")}</p><button type="button" class="small primary">Add a pin here</button>`;
    const pop = new maplibregl.Popup({ closeButton: true, closeOnClick: true, offset: 6 }).setLngLat(ev.lngLat).setDOMContent(el).addTo(map);
    $("button", el).onclick = e => { e.stopPropagation(); pop.remove(); mark(p.lat, p.lng); }; el.addEventListener("click", e => e.stopPropagation());
  });
  ready(map).then(() => { if (!map.getSource("mine")) return; map.on("mouseenter", "mine-fill", e => { if (!map.placing) map.getCanvas().title = e.features[0].properties.name; }); map.on("mouseleave", "mine-fill", () => { map.getCanvas().title = ""; }); });
  loadMine().then(() => { box.querySelectorAll(".minelist").forEach(l => wireMineList(l, map)); drawMine(map); });
  const out = e => { if (!document.body.contains(d)) return document.removeEventListener("click", out); if (d.matches("details") && d.open && e.target.isConnected && !d.contains(e.target) && !map.placing && !d.closest(".sidepane") && !e.target.closest(".minebar, .vtx")) d.open = false; }; document.addEventListener("click", out);
}
document.addEventListener("click", e => { for (const d of document.querySelectorAll("details.barmenu[open]")) if (!d.contains(e.target)) d.open = false; });
document.addEventListener("toggle", e => { const d = e.target; if (d.matches?.("details.barmenu, .lbar details.gotomenu") && d.open) d.closest(".lbar").querySelectorAll("details.barmenu[open], details.gotomenu[open]").forEach(x => { if (x !== d && !x.contains(d)) x.open = false; }); }, true);   /* a menu inside another (Map options) leaves its parent open */
export function wireShow(box, outlines, sitesOn, dotsOn) {
  const d = $(".viewshow", box) || $(".showmenu", box); if (!d) return; const save = (k, v) => { try { localStorage.setItem("hypso." + k, JSON.stringify(v)); } catch { /* */ } };
  d.querySelectorAll("[data-show]").forEach(i => { const k = i.dataset.show; i.checked = k === "outlines" ? !outlinesHidden() : k === "tickLine" ? tickLineOn() : extras()[k]; i.onchange = () => { if (k === "outlines") { setOutlinesHidden(!i.checked); outlines && outlines(); syncOutlineBoxes(); } else if (k === "tickLine") { setTickLine(i.checked); syncOutlineBoxes(); } else { save(EXTRAS.key, { ...extras(), [k]: i.checked }); state.maps.forEach(showExtras); state.maps.forEach(m => m.showPad?.()); state.maps.forEach(showColours); state.maps.forEach(showSpace); state.maps.forEach(showNight); state.maps.forEach(starsFor); if (k === "me") state.maps.forEach(m => showMe(m, i.checked)); if (k === "sites") showSites(sitesOn()); if (k === "dots" || k === "counts" || k === "heat" || k === "marksAway") dotsOn && dotsOn(); if (k === "noOverlap") state.maps.forEach(m => m.rgb && m.rgb.refocus()); if (k === "shade" || k === "openOnly") outlines && outlines(); } }; });
  const put = (k, v) => { save(EXTRAS.key, { ...extras(), [k]: v }); fillColours(d); k === "dotColour" ? dotsOn && dotsOn() : state.maps.forEach(showColours); };
  d.querySelectorAll("[data-colour]").forEach(i => i.oninput = () => put(i.dataset.colour, i.value)); d.querySelectorAll("[data-colourreset]").forEach(b => b.onclick = e => { e.preventDefault(); put(b.dataset.colourreset, OWN[b.dataset.colourreset]); }); fillColours(d);
  wireTerrain(d);
  const air = $("[data-air]", d); if (air) { air.value = extras().air; air.oninput = () => { save(EXTRAS.key, { ...extras(), air: +air.value }); state.maps.forEach(m => { m.skyKey = null; airFor(m); }); }; }
  const lo = $("[data-lineop]", d); if (lo) { lo.value = extras().outlineOpacity; lo.oninput = () => { save(EXTRAS.key, { ...extras(), outlineOpacity: +lo.value }); outlines && outlines(); }; }
  const mks = d.querySelectorAll("[data-zmark]"); mks.forEach(b => { b.checked = !!extras()[b.dataset.zmark]; b.onchange = () => { save(EXTRAS.key, { ...extras(), [b.dataset.zmark]: b.checked }); { const dc = $("[data-colour=dotColour]", d); if (dc) dc.disabled = !extras().dots; } $(".heatop", d)?.classList.toggle("off", !extras().heat); dotsOn && dotsOn(); }; });
  $(".heatop", d)?.classList.toggle("off", !extras().heat); const ho = $("[data-heatop]", d); if (ho) { ho.value = extras().heatOpacity ?? 1; ho.oninput = () => { save(EXTRAS.key, { ...extras(), heatOpacity: +ho.value }); outlines && outlines(); }; }
  const pn = $("[data-pins]", d); if (pn) { pn.value = extras().pins; pn.onchange = () => { save(EXTRAS.key, { ...extras(), pins: pn.value }); dotsOn && dotsOn(); outlines && outlines(); }; }
  const dn = $("[data-dense]", d); if (dn) { if (extras().dense === "coverage") save(EXTRAS.key, { ...extras(), dense: "fade" }); dn.value = extras().dense;   /* the coverage map is gone: its choosers get Fade */ dn.onchange = () => { save(EXTRAS.key, { ...extras(), dense: dn.value }); state.maps.forEach(m => m.dense?.soon(0)); }; }
  const nk = $("[data-nearkm]", d); if (nk) { const shown = $("[data-nearkmv]", d), say = k => { shown.textContent = `${k.toLocaleString("en")} km`; };   // the slider is logarithmic: 50 to 3,000 km
    const toKm = v => { const k = 50 * 60 ** (v / 1000); return k < 200 ? Math.round(k / 10) * 10 : k < 1000 ? Math.round(k / 25) * 25 : Math.round(k / 100) * 100; }, toV = k => Math.round(1000 * Math.log(k / 50) / Math.log(60));
    nk.value = String(toV(extras().nearKm)); say(extras().nearKm); const sync = () => { nk.disabled = !extras().nearOnly; }; sync(); $("[data-show=nearOnly]", d)?.addEventListener("change", sync);
    nk.oninput = () => { const k = toKm(+nk.value); say(k); save(EXTRAS.key, { ...extras(), nearKm: k }); state.maps.forEach(m => m.nearRing?.()); };   /* the ring at once, the captures when let go */
    nk.onchange = () => state.maps.forEach(m => m.nearRedraw?.()); }
  const st = $("[data-strength]", d); if (st) { st.value = extras().shadeStrength; st.oninput = () => { save(EXTRAS.key, { ...extras(), shadeStrength: +st.value }); outlines(); }; }
  const rs = $("[data-showreset]", d); if (rs) rs.onclick = () => { for (const k of [EXTRAS.key, EXTRAS.hidden]) localStorage.removeItem("hypso." + k); if (EXTRAS.key !== "extras") localStorage.setItem("hypso." + EXTRAS.key, "{}"); wireShow(box, outlines, sitesOn, dotsOn); state.maps.forEach(m => { showExtras(m); showColours(m); showSpace(m); showMe(m, extras().me); }); if (sitesOn) showSites(sitesOn()); dotsOn && dotsOn(); outlines && outlines(); };
  const dens = $("[data-density]", d); dens.value = extras().density; const gt = $("[data-show=gridText]", d); dens.disabled = gt.disabled = !extras().grid; dens.onchange = () => { save(EXTRAS.key, { ...extras(), density: dens.value }); state.maps.forEach(showExtras); };
  $("[data-show=grid]", d).addEventListener("change", e => { dens.disabled = gt.disabled = !e.target.checked; });
  const out = e => { if (!document.body.contains(d)) return document.removeEventListener("click", out); if (d.open && !d.contains(e.target) && !d.closest(".sidepane")) d.open = false; }; document.addEventListener("click", out);
}
export function showOn(map, list) {
  const look = new Map(); for (const g of groupsOf(list)) for (const c of g.list) look.set(c.name, { fill: Math.max(0.012, Math.min(0.18, 1 - 0.6 ** (1 / g.list.length))), line: Math.max(0.2, Math.min(1, 2.5 / Math.sqrt(g.list.length))) });
  map.getSource("fp").setData({ type: "FeatureCollection", features: list.filter(c => state.footprints.has(c.name)).map(c => ({ type: "Feature", properties: { ...props(c), ...look.get(c.name) }, geometry: state.footprints.get(c.name) })) });
  const pts = { type: "FeatureCollection", features: list.filter(c => c.lon != null).map(c => ({ type: "Feature", properties: props(c), geometry: { type: "Point", coordinates: [c.lon, c.lat] } })) };
  map.getSource("pt").setData(pts); map.getSource("heat")?.setData(pts); map.getSource("pins")?.setData(pts);
}
