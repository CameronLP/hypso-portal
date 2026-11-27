"""Generate explorer.html for Single-Capture Data Explorer.

The explorer is a self-contained interactive page that loads manifest.json
and tiles from relative paths. Works on file:// and http://.
"""

import json
from pathlib import Path

EXPLORER_HTML_TEMPLATE = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>🧪 Data Explorer</title>
<script src="https://cdn.plot.ly/plotly-2.27.0.min.js"></script>
<script>
var EXPLORER_MANIFEST = {{MANIFEST_JSON}};
</script>
<style>
:root {
  --bg: #111; --card: #1a1a1a; --text: #eee; --muted: #888; --accent: #4fc3f7;
  --border: #333; --sidebar-bg: #0a0a0a; --panel-bg: #161616;
}
[data-theme="light"] {
  --bg: #f8f9fa; --card: #ffffff; --text: #212529; --muted: #6c757d; --accent: #0066cc;
  --border: #dee2e6; --sidebar-bg: #e9ecef; --panel-bg: #f1f3f5;
}
body {
  margin:0; padding:0; font-family:system-ui,-apple-system,sans-serif;
  background:var(--bg); color:var(--text); overflow:hidden;
}
#app { display:flex; height:100vh; }
#sidebar {
  width:320px; background:var(--sidebar-bg); border-right:1px solid var(--border);
  display:flex; flex-direction:column; overflow-y:auto;
}
#map-container {
  flex:1; position:relative; background:#000; overflow:hidden;
}
#map-canvas {
  position:absolute; top:0; left:0; cursor:crosshair;
}
#spectrum-panel {
  height:280px; background:var(--panel-bg); border-top:1px solid var(--border);
  position:relative; display:none;
}
#spectrum-panel.visible { display:block; }
.panel-header {
  padding:12px 16px; border-bottom:1px solid var(--border);
  display:flex; justify-content:space-between; align-items:center;
}
.panel-title { font-weight:600; font-size:0.95em; }
.close-btn { cursor:pointer; color:var(--muted); font-size:1.2em; }
.close-btn:hover { color:var(--text); }
.section { padding:12px 16px; border-bottom:1px solid var(--border); }
.section-title { font-size:0.8em; text-transform:uppercase; color:var(--muted); margin-bottom:8px; letter-spacing:0.5px; }
select {
  width:100%; padding:8px 10px; border-radius:6px; border:1px solid var(--border);
  background:var(--card); color:var(--text); font-size:0.9em; margin-bottom:6px;
}
label { display:block; font-size:0.85em; margin-bottom:4px; color:var(--muted); }
.rgb-row { display:flex; gap:8px; }
.rgb-row > div { flex:1; }
#coord-display {
  position:absolute; bottom:10px; left:10px; background:rgba(0,0,0,0.7);
  color:#fff; padding:6px 10px; border-radius:6px; font-size:0.8em;
  pointer-events:none; font-family:monospace;
}
#loading { position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); color:var(--muted); }
#error { position:absolute; top:50%; left:50%; transform:translate(-50%,-50%); color:#ff6b6b; text-align:center; padding:20px; }
.toggles { display:flex; gap:8px; flex-wrap:wrap; }
.toggle-btn {
  padding:6px 12px; border-radius:6px; border:1px solid var(--border);
  background:var(--card); color:var(--text); font-size:0.85em; cursor:pointer;
}
.toggle-btn.active { background:var(--accent); color:#000; }
.toggle-btn:disabled { opacity:0.4; cursor:not-allowed; }
.stats-grid { display:grid; grid-template-columns:1fr 1fr; gap:6px; font-size:0.8em; }
.stat-item { display:flex; justify-content:space-between; }
#spectrum-chart { width:100%; height:220px; }
#spectrum-loading {
  position:absolute; top:50%; left:50%; transform:translate(-50%,-50%);
  color:var(--muted); font-size:0.85em; display:none;
}
</style>
</head>
<body>
<div id="app">
  <div id="sidebar">
    <div class="panel-header">
      <span class="panel-title">🧪 Data Explorer</span>
      <a href="index.html" style="color:var(--muted);text-decoration:none;font-size:0.85em;">← Back</a>
    </div>

    <div class="section">
      <div class="section-title">Product</div>
      <select id="product-select"></select>
    </div>

    <div class="section">
      <div class="section-title">RGB Composite</div>
      <div class="rgb-row">
        <div>
          <label>R band</label>
          <select id="band-r"></select>
        </div>
        <div>
          <label>G band</label>
          <select id="band-g"></select>
        </div>
        <div>
          <label>B band</label>
          <select id="band-b"></select>
        </div>
      </div>
    </div>

    <div class="section">
      <div class="section-title">Overlays</div>
      <div class="toggles">
        <button class="toggle-btn" id="toggle-clouds" disabled>☁️ Clouds</button>
        <button class="toggle-btn" id="toggle-land" disabled>🏝️ Land</button>
        <button class="toggle-btn" id="toggle-shadow" disabled>☂️ Shadow</button>
      </div>
    </div>

    <div class="section">
      <div class="section-title">Capture Info</div>
      <div class="stats-grid" id="capture-info">
        <div class="stat-item"><span>Dimensions:</span><span id="info-dims">-</span></div>
        <div class="stat-item"><span>Zoom levels:</span><span id="info-zoom">-</span></div>
        <div class="stat-item"><span>Bands:</span><span id="info-bands">-</span></div>
      </div>
    </div>

    <div class="section" style="margin-top:auto;">
      <div style="font-size:0.8em;color:var(--muted);line-height:1.5;">
        💡 <strong>Tip:</strong> Click on the map to plot a pixel spectrum.<br>
        🖱️ Drag to pan, scroll to zoom.<br>
        🔗 URL encodes current view.<br>
        📥 For full analysis, download capture granules.
      </div>
    </div>
  </div>

  <div style="flex:1;display:flex;flex-direction:column;">
    <div id="map-container">
      <canvas id="map-canvas"></canvas>
      <div id="coord-display"></div>
      <div id="loading">Loading manifest...</div>
      <div id="error" style="display:none;"></div>
    </div>
    <div id="spectrum-panel">
      <div class="panel-header">
        <span class="panel-title">📈 Pixel Spectrum</span>
        <span class="close-btn" onclick="closeSpectrum()">×</span>
      </div>
      <div id="spectrum-loading">Loading spectra...</div>
      <div id="spectrum-chart"></div>
    </div>
  </div>
</div>

<!-- SVG filters — channel isolation for RGB, tinting for masks -->
<svg width="0" height="0" style="position:absolute;pointer-events:none;">
  <defs>
    <filter id="redOnly" color-interpolation-filters="sRGB">
      <feColorMatrix type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 1 0"/>
    </filter>
    <filter id="greenOnly" color-interpolation-filters="sRGB">
      <feColorMatrix type="matrix" values="0 0 0 0 0  0 1 0 0 0  0 0 0 0 0  0 0 0 1 0"/>
    </filter>
    <filter id="blueOnly" color-interpolation-filters="sRGB">
      <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 1 0 0  0 0 0 1 0"/>
    </filter>
    <filter id="tintCloud" color-interpolation-filters="sRGB">
      <feColorMatrix type="matrix" values="1 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0"/>
    </filter>
    <filter id="tintLand" color-interpolation-filters="sRGB">
      <feColorMatrix type="matrix" values="0.6 0 0 0 0  0.4 0 0 0 0  0.2 0 0 0 0  1 0 0 0 0"/>
    </filter>
    <filter id="tintShadow" color-interpolation-filters="sRGB">
      <feColorMatrix type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1 0 0 0 0"/>
    </filter>
  </defs>
</svg>

<script>
// ─── Tile & config ─────────────────────────────────────────────────────────
const TILE_SIZE = 256;
const MAX_OVERZOOM = 2; // extra zoom levels beyond native resolution

const canvas = document.getElementById('map-canvas');
const ctx = canvas.getContext('2d');
const container = document.getElementById('map-container');
const loading = document.getElementById('loading');
const errorDiv = document.getElementById('error');
const coordDisplay = document.getElementById('coord-display');
const spectrumLoading = document.getElementById('spectrum-loading');

// ─── State ─────────────────────────────────────────────────────────────────
let manifest = null;
let currentProduct = null;
let currentProductKey = null;
let currentBands = {r:0, g:0, b:0};
let currentZoom = 0;       // visible zoom level (may exceed tile zoom)
let tileZoom = 0;          // zoom level of tiles actually used
let overzoom = 1;          // pixel scale factor (1,2,4 when overzoomed)
let viewX = 0, viewY = 0;
let tileCache = new Map();
let spectrumCache = new Map(); // productKey -> Float32Array
let isDragging = false;
let dragStart = null;
let overlays = {clouds:false, land:false, shadow:false};
let maskAvailable = {clouds:false, land:false, shadow:false};
let renderPending = false;

// ─── Helpers ───────────────────────────────────────────────────────────────
function getContainerSize() {
  return {
    w: container.clientWidth || window.innerWidth - 320,
    h: container.clientHeight || window.innerHeight - 280
  };
}

function getImageSize() {
  const maxTileZ = currentProduct.zoom_levels - 1;
  const tz = Math.min(currentZoom, maxTileZ);
  const baseScale = 2 ** (maxTileZ - tz);
  const oz = 2 ** (currentZoom - tz);
  const w = Math.ceil(currentProduct.dimensions.width / baseScale) * oz;
  const h = Math.ceil(currentProduct.dimensions.height / baseScale) * oz;
  return {w, h, baseScale, oz};
}

function clampView() {
  const {w: cw, h: ch} = getContainerSize();
  const {w: imgW, h: imgH} = getImageSize();
  viewX = Math.max(-imgW + 20, Math.min(cw - 20, viewX));
  viewY = Math.max(-imgH + 20, Math.min(ch - 20, viewY));
}

// ─── Init ──────────────────────────────────────────────────────────────────
async function init() {
  try {
    manifest = EXPLORER_MANIFEST;
    if (!manifest || !manifest.products) throw new Error('Invalid manifest');
    if (manifest.masks) {
      maskAvailable.clouds = !!manifest.masks.cloud;
      maskAvailable.land = !!manifest.masks.land;
      maskAvailable.shadow = !!manifest.masks.cloud_shadow;
    }
    if (maskAvailable.clouds) document.getElementById('toggle-clouds').disabled = false;
    if (maskAvailable.land) document.getElementById('toggle-land').disabled = false;
    if (maskAvailable.shadow) document.getElementById('toggle-shadow').disabled = false;
    loading.style.display = 'none';
    populateProductSelect();
    setupInteraction();
    parseHash();
    requestAnimationFrame(() => { centerImage(); render(); });
  } catch(e) {
    loading.style.display = 'none';
    errorDiv.style.display = 'block';
    errorDiv.textContent = 'Error loading explorer: ' + e.message;
  }
}

// ─── Hash state ────────────────────────────────────────────────────────────
function updateHash() {
  if (!currentProduct) return;
  const params = new URLSearchParams();
  params.set('product', currentProductKey);
  params.set('bands', [currentBands.r, currentBands.g, currentBands.b].join(','));
  params.set('zoom', currentZoom);
  params.set('x', Math.round(viewX));
  params.set('y', Math.round(viewY));
  window.location.hash = params.toString();
}

function parseHash() {
  const hash = window.location.hash.slice(1);
  if (!hash) return;
  const params = new URLSearchParams(hash);
  const prodKey = params.get('product');
  if (prodKey && manifest.products[prodKey]) {
    document.getElementById('product-select').value = prodKey;
    loadProduct(prodKey, false);
  }
  const bandsStr = params.get('bands');
  if (bandsStr) {
    const [r, g, b] = bandsStr.split(',').map(Number);
    currentBands = {r, g, b};
    document.getElementById('band-r').value = r;
    document.getElementById('band-g').value = g;
    document.getElementById('band-b').value = b;
  }
  const zoom = parseInt(params.get('zoom'));
  if (!isNaN(zoom)) currentZoom = Math.max(0, Math.min(zoom, currentProduct.zoom_levels - 1 + MAX_OVERZOOM));
  const x = parseInt(params.get('x'));
  const y = parseInt(params.get('y'));
  if (!isNaN(x)) viewX = x;
  if (!isNaN(y)) viewY = y;
}

function populateProductSelect() {
  const sel = document.getElementById('product-select');
  sel.innerHTML = '';
  Object.keys(manifest.products).forEach(key => {
    const p = manifest.products[key];
    const label = p.level + (p.quantity ? ' ' + p.quantity : '') + (p.ac ? ' (' + p.ac + ')' : '');
    const opt = document.createElement('option');
    opt.value = key;
    opt.textContent = label;
    sel.appendChild(opt);
  });
  sel.addEventListener('change', () => loadProduct(sel.value));
  if (sel.options.length > 0) loadProduct(sel.options[0].value, false);
}

function loadProduct(productKey, doRender=true) {
  currentProductKey = productKey;
  currentProduct = manifest.products[productKey];
  currentZoom = currentProduct.zoom_levels - 1;
  viewX = 0; viewY = 0;
  tileCache.clear();
  document.getElementById('info-dims').textContent = currentProduct.dimensions.width + '×' + currentProduct.dimensions.height;
  document.getElementById('info-zoom').textContent = currentProduct.zoom_levels;
  document.getElementById('info-bands').textContent = currentProduct.bands.length;

  ['r','g','b'].forEach(ch => {
    const sel = document.getElementById('band-' + ch);
    sel.innerHTML = '';
    currentProduct.bands.forEach((b, i) => {
      const opt = document.createElement('option');
      opt.value = i;
      opt.textContent = b.wavelength.toFixed(1) + ' nm';
      sel.appendChild(opt);
    });
    const targets = {r:640, g:560, b:480};
    const target = targets[ch];
    let bestIdx = 0, bestDiff = Infinity;
    currentProduct.bands.forEach((b, i) => {
      const diff = Math.abs(b.wavelength - target);
      if (diff < bestDiff) { bestDiff = diff; bestIdx = i; }
    });
    sel.value = bestIdx;
    currentBands[ch] = bestIdx;
    sel.onchange = () => { currentBands[ch] = parseInt(sel.value); updateHash(); render(); };
  });
  if (doRender) { updateHash(); requestAnimationFrame(() => { centerImage(); render(); }); }
}

function centerImage() {
  if (!currentProduct) return;
  const {w: cw, h: ch} = getContainerSize();
  const {w: imgW, h: imgH} = getImageSize();
  if (viewX === 0 && viewY === 0) {
    viewX = Math.round((cw - imgW) / 2);
    viewY = Math.round((ch - imgH) / 2);
  }
  clampView();
}

// ─── Tile loading ──────────────────────────────────────────────────────────
async function getTile(productKey, bandIdx, z, x, y) {
  const key = productKey + '/' + bandIdx + '/' + z + '/' + x + '_' + y;
  if (tileCache.has(key)) return tileCache.get(key);
  const band = currentProduct.bands[bandIdx];
  const url = 'explorer/tiles/' + productKey + '/' + band.id + '/' + z + '/' + x + '_' + y + '.png';
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = () => reject(new Error('Failed to load ' + url));
      img.src = url;
    });
    tileCache.set(key, img);
    return img;
  } catch(e) {
    return null;
  }
}

function getNorm(productKey, bandIdx) {
  if (!currentProduct || !currentProduct.bands[bandIdx]) return null;
  return currentProduct.bands[bandIdx].norm || null;
}

async function getMaskTile(maskName, z, x, y) {
  const key = 'mask/' + maskName + '/' + z + '/' + x + '_' + y;
  if (tileCache.has(key)) return tileCache.get(key);
  const url = 'explorer/tiles/masks/' + maskName + '/' + z + '/' + x + '_' + y + '.png';
  try {
    const img = new Image();
    await new Promise((resolve, reject) => {
      img.onload = resolve;
      img.onerror = reject;
      img.src = url;
    });
    tileCache.set(key, img);
    return img;
  } catch(e) {
    return null;
  }
}

// ─── Rendering ─────────────────────────────────────────────────────────────
async function render() {
  if (!currentProduct) return;
  if (renderPending) return;
  renderPending = true;

  const {w: cw, h: ch} = getContainerSize();
  if (cw <= 0 || ch <= 0) { renderPending = false; return; }
  canvas.width = cw;
  canvas.height = ch;

  ctx.fillStyle = '#000';
  ctx.fillRect(0, 0, cw, ch);

  const prodKey = currentProductKey;
  const maxTileZ = currentProduct.zoom_levels - 1;
  tileZoom = Math.min(currentZoom, maxTileZ);
  overzoom = 2 ** (currentZoom - tileZoom);
  const baseScale = 2 ** (maxTileZ - tileZoom);
  const imgW = Math.ceil(currentProduct.dimensions.width / baseScale) * overzoom;
  const imgH = Math.ceil(currentProduct.dimensions.height / baseScale) * overzoom;
  const tilesX = Math.ceil(currentProduct.dimensions.width / baseScale / TILE_SIZE);
  const tilesY = Math.ceil(currentProduct.dimensions.height / baseScale / TILE_SIZE);

  const tSize = TILE_SIZE * overzoom;
  const startTx = Math.max(0, Math.floor(-viewX / tSize));
  const startTy = Math.max(0, Math.floor(-viewY / tSize));
  const endTx = Math.min(tilesX, Math.ceil((cw - viewX) / tSize));
  const endTy = Math.min(tilesY, Math.ceil((ch - viewY) / tSize));

  if (startTx < endTx && startTy < endTy) {
    // Load all RGB tiles in parallel
    const specs = [];
    for (let ty = startTy; ty < endTy; ty++) {
      for (let tx = startTx; tx < endTx; tx++) {
        specs.push({tx, ty});
      }
    }
    const loaded = await Promise.all(specs.map(async ({tx, ty}) => {
      const [rImg, gImg, bImg] = await Promise.all([
        getTile(prodKey, currentBands.r, tileZoom, tx, ty),
        getTile(prodKey, currentBands.g, tileZoom, tx, ty),
        getTile(prodKey, currentBands.b, tileZoom, tx, ty),
      ]);
      return {tx, ty, rImg, gImg, bImg};
    }));

    for (const {tx, ty, rImg, gImg, bImg} of loaded) {
      if (!rImg || !gImg || !bImg) continue;
      const dx = viewX + tx * tSize;
      const dy = viewY + ty * tSize;
      ctx.filter = 'url(#redOnly)';
      ctx.globalCompositeOperation = 'source-over';
      ctx.drawImage(rImg, dx, dy, tSize, tSize);
      ctx.filter = 'url(#greenOnly)';
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(gImg, dx, dy, tSize, tSize);
      ctx.filter = 'url(#blueOnly)';
      ctx.globalCompositeOperation = 'lighter';
      ctx.drawImage(bImg, dx, dy, tSize, tSize);
    }
  }

  ctx.filter = 'none';
  ctx.globalCompositeOperation = 'source-over';

  // Mask overlays
  const activeMasks = [];
  if (overlays.clouds) activeMasks.push({name:'cloud', filter:'tintCloud'});
  if (overlays.land) activeMasks.push({name:'land', filter:'tintLand'});
  if (overlays.shadow) activeMasks.push({name:'cloud_shadow', filter:'tintShadow'});

  for (const {name, filter} of activeMasks) {
    ctx.globalAlpha = 0.35;
    for (let ty = startTy; ty < endTy; ty++) {
      for (let tx = startTx; tx < endTx; tx++) {
        const maskImg = await getMaskTile(name, tileZoom, tx, ty);
        if (!maskImg) continue;
        const dx = viewX + tx * tSize;
        const dy = viewY + ty * tSize;
        ctx.filter = 'url(#' + filter + ')';
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(maskImg, dx, dy, tSize, tSize);
      }
    }
    ctx.globalAlpha = 1.0;
  }
  ctx.filter = 'none';
  renderPending = false;
}

// ─── Interaction ───────────────────────────────────────────────────────────
function setupInteraction() {
  canvas.addEventListener('mousedown', e => {
    isDragging = true;
    dragStart = {x: e.clientX, y: e.clientY};
  });
  window.addEventListener('mousemove', e => {
    if (!isDragging) { updateHoverCoords(e); return; }
    viewX += e.clientX - dragStart.x;
    viewY += e.clientY - dragStart.y;
    dragStart = {x: e.clientX, y: e.clientY};
    clampView();
    render();
  });
  window.addEventListener('mouseup', () => {
    if (isDragging) { isDragging = false; updateHash(); }
  });

  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const oldZoom = currentZoom;
    const maxZ = currentProduct.zoom_levels - 1 + MAX_OVERZOOM;
    if (e.deltaY < 0 && currentZoom < maxZ) currentZoom++;
    else if (e.deltaY > 0 && currentZoom > 0) currentZoom--;
    if (oldZoom !== currentZoom) {
      const {w: cw, h: ch} = getContainerSize();
      const cx = cw / 2, cy = ch / 2;
      const factor = 2 ** (oldZoom - currentZoom);
      viewX = cx - (cx - viewX) * factor;
      viewY = cy - (cy - viewY) * factor;
      clampView();
      updateHash();
      render();
    }
  }, {passive: false});

  canvas.addEventListener('click', e => {
    if (isDragging) return;
    showSpectrumAt(e.clientX, e.clientY);
  });

  document.getElementById('toggle-clouds').addEventListener('click', function() {
    overlays.clouds = !overlays.clouds; this.classList.toggle('active'); render();
  });
  document.getElementById('toggle-land').addEventListener('click', function() {
    overlays.land = !overlays.land; this.classList.toggle('active'); render();
  });
  document.getElementById('toggle-shadow').addEventListener('click', function() {
    overlays.shadow = !overlays.shadow; this.classList.toggle('active'); render();
  });

  window.addEventListener('resize', () => { clampView(); render(); });
  window.addEventListener('hashchange', () => { parseHash(); centerImage(); render(); });
}

function updateHoverCoords(e) {
  const rect = canvas.getBoundingClientRect();
  const px = e.clientX - rect.left;
  const py = e.clientY - rect.top;
  const maxTileZ = currentProduct.zoom_levels - 1;
  const tz = Math.min(currentZoom, maxTileZ);
  const bs = 2 ** (maxTileZ - tz);
  const oz = 2 ** (currentZoom - tz);
  const dataX = Math.floor((px - viewX) / oz);
  const dataY = Math.floor((py - viewY) / oz);
  if (dataX >= 0 && dataX < currentProduct.dimensions.width &&
      dataY >= 0 && dataY < currentProduct.dimensions.height) {
    coordDisplay.textContent = 'Pixel: ' + dataX + ', ' + dataY + ' | Zoom: ' + currentZoom;
  } else {
    coordDisplay.textContent = '';
  }
}

// ─── Spectrum ──────────────────────────────────────────────────────────────
async function loadSpectrumData(productKey) {
  if (spectrumCache.has(productKey)) return spectrumCache.get(productKey);
  const sp = manifest.products[productKey].spectra;
  if (!sp) return null;
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open('GET', 'explorer/' + sp.file, true);
    xhr.responseType = 'arraybuffer';
    xhr.onload = () => {
      const floats = new Float32Array(xhr.response);
      const data = {floats, step: sp.step, nx: sp.nx, ny: sp.ny};
      spectrumCache.set(productKey, data);
      resolve(data);
    };
    xhr.onerror = () => reject(new Error('Failed to load spectrum data'));
    xhr.send();
  });
}

async function showSpectrumAt(screenX, screenY) {
  const rect = canvas.getBoundingClientRect();
  const px = screenX - rect.left;
  const py = screenY - rect.top;

  const maxTileZ = currentProduct.zoom_levels - 1;
  const tz = Math.min(currentZoom, maxTileZ);
  const bs = 2 ** (maxTileZ - tz);
  const oz = 2 ** (currentZoom - tz);
  const dataX = Math.floor((px - viewX) / oz);
  const dataY = Math.floor((py - viewY) / oz);

  if (dataX < 0 || dataX >= currentProduct.dimensions.width ||
      dataY < 0 || dataY >= currentProduct.dimensions.height) return;

  const panel = document.getElementById('spectrum-panel');
  panel.classList.add('visible');
  spectrumLoading.style.display = 'block';

  try {
    const sp = await loadSpectrumData(currentProductKey);
    if (!sp) {
      spectrumLoading.style.display = 'none';
      Plotly.newPlot('spectrum-chart', [], {
        annotations: [{x:0.5,y:0.5,xref:'paper',yref:'paper',text:'Spectrum data not precomputed',showarrow:false,font:{color:'#ff6b6b'}}],
        paper_bgcolor:'rgba(0,0,0,0)', plot_bgcolor:'rgba(0,0,0,0)', font:{color:'#eee'}
      }, {responsive:true});
      return;
    }
    const sx = Math.min(Math.floor(dataX / sp.step), sp.nx - 1);
    const sy = Math.min(Math.floor(dataY / sp.step), sp.ny - 1);
    const idx = (sy * sp.nx + sx) * currentProduct.bands.length;

    const wavelengths = currentProduct.bands.map(b => b.wavelength);
    const values = [];
    for (let i = 0; i < wavelengths.length; i++) {
      values.push(sp.floats[idx + i]);
    }

    spectrumLoading.style.display = 'none';
    Plotly.newPlot('spectrum-chart', [{
      x: wavelengths, y: values, mode: 'lines',
      line: {color: '#4fc3f7', width: 2},
      name: 'Pixel (' + dataX + ', ' + dataY + ')',
      hovertemplate: '%{x:.1f} nm<br>%{y:.4f}<extra></extra>'
    }], {
      margin: {t:10, r:10, b:40, l:60},
      xaxis: {title: 'Wavelength (nm)', gridcolor: 'rgba(128,128,128,0.2)', tickfont: {size:11}},
      yaxis: {title: 'Value', gridcolor: 'rgba(128,128,128,0.2)', tickfont: {size:11}},
      paper_bgcolor: 'rgba(0,0,0,0)', plot_bgcolor: 'rgba(0,0,0,0)',
      font: {color: '#eee'}, showlegend: false
    }, {responsive: true});
  } catch(e) {
    spectrumLoading.style.display = 'none';
    Plotly.newPlot('spectrum-chart', [], {
      annotations: [{x:0.5,y:0.5,xref:'paper',yref:'paper',text:'Error: ' + e.message,showarrow:false,font:{color:'#ff6b6b'}}],
      paper_bgcolor:'rgba(0,0,0,0)', plot_bgcolor:'rgba(0,0,0,0)', font:{color:'#eee'}
    }, {responsive:true});
  }
}

function closeSpectrum() {
  document.getElementById('spectrum-panel').classList.remove('visible');
}

init();
</script>
</body>
</html>
"""


def generate_explorer_page(outdir):
    """Write explorer.html to the output directory with embedded manifest JSON."""
    outdir = Path(outdir)
    explorer_path = outdir / "explorer.html"
    
    manifest_path = outdir / "explorer" / "manifest.json"
    if manifest_path.exists():
        manifest_data = json.loads(manifest_path.read_text())
        manifest_json = json.dumps(manifest_data)
    else:
        manifest_json = '{}'
    
    html = EXPLORER_HTML_TEMPLATE.replace('{{MANIFEST_JSON}}', manifest_json)
    explorer_path.write_text(html)
    print(f"  Explorer: {explorer_path}")
    return explorer_path
