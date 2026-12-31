"""HTML report generator — multi-page with grouped sections, interactive map, and stats."""

import json as _json
import re
import sys
from pathlib import Path
from urllib.request import urlopen, Request
from urllib.parse import urlencode
from reports.figures import get_caption

# Make locally-installed sgp4 available (pip install --target src/lib)
_lib_path = Path(__file__).resolve().parent.parent / "lib"
if _lib_path.exists():
    sys.path.insert(0, str(_lib_path))

# ── Icons per AC processor (extend as needed) ────────────────────────────────

AC_ICONS = {
    "ocsmart": "🌊",
    "machi": "🏖️",
    "polymer": "🔮",
    "acolite": "🛡️",
    "snap": "📡",
}

# ── Shared CSS ──────────────────────────────────────────────────────────────

CSS = """
:root {
  --bg: #f8f9fa; --card: #ffffff; --card-bg: #ffffff; --card-border: #dee2e6;
  --text: #212529; --muted: #495057; --accent: #0066cc;
  --info-bg: #e9ecef; --table-border: #dee2e6; --th-bg: #e9ecef; --caption: #495057;
  --caption-text: #343a40; --lb-bg: rgba(0,0,0,0.85); --figure-border: #dee2e6;
  --grid-border: #ced4da; --section-bg: #f1f3f5; --nav-bg: #e9ecef;
  --sidebar-bg: #e9ecef; --sidebar-width: 240px;
}
[data-theme="dark"] {
  --bg: #111; --card: #1a1a1a; --card-bg: #1a1a1a; --card-border: #2a2a2a;
  --text: #eee; --muted: #aaa; --accent: #4fc3f7;
  --info-bg: #1c1c1c; --table-border: #333; --th-bg: #1c1c1c; --caption: #aaa;
  --caption-text: #bbb; --lb-bg: rgba(0,0,0,0.95); --figure-border: #2a2a2a;
  --grid-border: #333; --section-bg: #161616; --nav-bg: #0d0d0d;
  --sidebar-bg: #0a0a0a;
}
body { font-family: system-ui, -apple-system, sans-serif; background: var(--bg); color: var(--text); margin: 0; padding: 0; line-height: 1.5; }

/* ── Sidebar ─────────────────────────────────────────────────────────────── */
#sidebar {
  position: fixed; top: 0; left: 0; width: var(--sidebar-width); height: 100vh;
  background: var(--sidebar-bg); border-right: 1px solid var(--grid-border);
  overflow-y: auto; z-index: 200; display: flex; flex-direction: column;
  transition: transform 0.25s ease;
}
#sidebar-header {
  padding: 16px; border-bottom: 1px solid var(--grid-border); font-weight: 700;
  font-size: 1.05em; color: var(--accent); display: flex; align-items: center; gap: 8px;
}
#sidebar-header a { color: inherit; text-decoration: none; }
.sidebar-section { border-bottom: 1px solid var(--grid-border); }
.sidebar-section-title {
  padding: 10px 16px; font-weight: 600; font-size: 0.85em; color: var(--muted);
  text-transform: uppercase; letter-spacing: 0.5px; cursor: pointer;
  display: flex; align-items: center; justify-content: space-between;
  user-select: none;
}
.sidebar-section-title:hover { background: rgba(255,255,255,0.03); }
.sidebar-section-title .arrow { font-size: 0.75em; transition: transform 0.2s; }
.sidebar-section.collapsed .arrow { transform: rotate(-90deg); }
.sidebar-section.collapsed .sidebar-links {
  max-height: 0;
  overflow: hidden;
  opacity: 0;
  padding-bottom: 0;
  transition: max-height 0.25s ease, opacity 0.2s ease;
}
.sidebar-links {
  display: flex;
  flex-direction: column;
  padding-bottom: 6px;
  max-height: 1000px;
  overflow: hidden;
  opacity: 1;
  transition: max-height 0.25s ease, opacity 0.2s ease;
}
.sidebar-links a {
  padding: 7px 16px 7px 28px; color: var(--text); text-decoration: none;
  font-size: 0.88em; border-left: 3px solid transparent; transition: all 0.15s;
  display: flex; align-items: center; gap: 8px;
}
.sidebar-links a:hover { background: rgba(255,255,255,0.04); color: var(--accent); }
.sidebar-links a.active { border-left-color: var(--accent); background: rgba(79,195,247,0.06); color: var(--accent); }
.sidebar-links a .emoji { font-size: 1.1em; }
.sidebar-subsection-title {
  padding: 8px 16px 6px 28px;
  font-weight: 600;
  font-size: 0.9em;
  color: var(--text);
  border-left: 3px solid transparent;
  display: flex;
  align-items: center;
  gap: 8px;
  user-select: none;
  cursor: pointer;
  transition: background 0.15s;
}
.sidebar-subsection-title .arrow { margin-left: auto; }
.sidebar-subsection-title:hover { background: rgba(255,255,255,0.04); }
.sidebar-subsection-title .arrow { font-size: 0.7em; transition: transform 0.2s; }
.sidebar-subsection.collapsed .arrow { transform: rotate(-90deg); }
.sidebar-subsection.collapsed .sidebar-subsection-links {
  max-height: 0;
  overflow: hidden;
  opacity: 0;
  padding-bottom: 0;
  transition: max-height 0.25s ease, opacity 0.2s ease;
}
.sidebar-subsection-links {
  display: flex;
  flex-direction: column;
  max-height: 500px;
  overflow: hidden;
  opacity: 1;
  transition: max-height 0.25s ease, opacity 0.2s ease;
}
.sidebar-subsection-title .emoji { font-size: 1.1em; }
.sidebar-subsection-title.disabled {
  color: var(--muted);
  opacity: 0.6;
  cursor: default;
  border-left-color: transparent;
}
.sidebar-subsection-title.disabled:hover { background: transparent; }

/* ── Sidebar product groups (4th nesting level) ──────────────────────────── */
.sidebar-group-title {
  padding: 6px 16px 6px 40px;
  font-weight: 500;
  font-size: 0.85em;
  color: var(--text);
  border-left: 3px solid transparent;
  display: flex;
  align-items: center;
  gap: 6px;
  user-select: none;
  cursor: pointer;
  transition: background 0.15s;
}
.sidebar-group-title .arrow { margin-left: auto; }
.sidebar-group-title:hover { background: rgba(255,255,255,0.04); }
.sidebar-group-title .arrow { font-size: 0.7em; transition: transform 0.2s; }
.sidebar-group.collapsed .arrow { transform: rotate(-90deg); }
.sidebar-group.collapsed .sidebar-group-links {
  max-height: 0;
  overflow: hidden;
  opacity: 0;
  transition: max-height 0.25s ease, opacity 0.2s ease;
}
.sidebar-group-links {
  display: flex;
  flex-direction: column;
  max-height: 300px;
  overflow: hidden;
  opacity: 1;
  transition: max-height 0.25s ease, opacity 0.2s ease;
}
.sidebar-group-links a {
  padding: 5px 16px 5px 52px;
  font-size: 0.85em;
  color: var(--text);
  text-decoration: none;
  border-left: 3px solid transparent;
  display: flex;
  align-items: center;
  gap: 6px;
  transition: all 0.15s;
}
.sidebar-group-links a:hover { background: rgba(255,255,255,0.04); color: var(--accent); }
.sidebar-group-links a.active { border-left-color: var(--accent); background: rgba(79,195,247,0.06); color: var(--accent); }

/* Mobile hamburger */
#menu-toggle {
  display: none; position: fixed; top: 12px; left: 12px; z-index: 300;
  background: var(--card); border: 1px solid var(--grid-border); border-radius: 6px;
  padding: 8px 10px; font-size: 1.3em; cursor: pointer; color: var(--text);
}
#sidebar-overlay {
  display: none; position: fixed; inset: 0; background: rgba(0,0,0,0.5); backdrop-filter: blur(2px); z-index: 150;
}

/* ── Content area ────────────────────────────────────────────────────────── */
#content { margin-left: var(--sidebar-width); min-height: 100vh; }
.container { max-width: 1400px; margin: 0 auto; padding: 20px; }
h1 { color: var(--accent); font-size: 1.5em; margin-top: 0; margin-bottom: 4px; }
.capture-subtitle {
  color: var(--text);
  font-size: 1.15em;
  font-weight: 600;
  margin-top: 0;
  margin-bottom: 16px;
  padding-bottom: 10px;
  border-bottom: 2px solid var(--grid-border);
  display: block;
  letter-spacing: 0.02em;
}
.product-tab-bar { display: flex; gap: 4px; margin: -10px 0 20px; border-bottom: 2px solid var(--grid-border); }
.product-tab { padding: 8px 16px; text-decoration: none; color: var(--muted); font-size: 0.9em; font-weight: 500; border-bottom: 2px solid transparent; margin-bottom: -2px; transition: all 0.15s; }
.product-tab:hover { color: var(--accent); }
.product-tab.active { color: var(--accent); border-bottom-color: var(--accent); }
#qc-section { scroll-margin-top: 20px; }
h2 { color: var(--text); border-bottom: 1px solid var(--table-border); padding-bottom: 6px; font-size: 1.2em; margin-top: 35px; }
h3 { color: var(--accent); margin: 0 0 15px; font-size: 1.1em; border-bottom: 1px solid var(--table-border); padding-bottom: 8px; }
.info { background: var(--info-bg); padding: 15px; border-radius: 8px; margin: 15px 0; border: 1px solid var(--table-border); }
.info p { margin: 5px 0; }

/* ── Sections ────────────────────────────────────────────────────────────── */
section.group { background: var(--section-bg); border: 1px solid var(--figure-border); border-radius: 12px; padding: 20px; margin: 25px 0; }

/* ── Grids ───────────────────────────────────────────────────────────────── */
.group-grid { display: grid; gap: 16px; margin: 15px 0; }
.group-grid.triple { grid-template-columns: repeat(3, 1fr); }
.group-grid.pair { grid-template-columns: repeat(2, 1fr); }
.group-grid.wide { grid-template-columns: 1fr; }
.group-grid.auto { grid-template-columns: repeat(auto-fit, minmax(340px, 1fr)); }

figure { margin: 0; background: #fff; border-radius: 10px; overflow: hidden; cursor: pointer; transition: transform 0.15s, border-color 0.15s; border: 1px solid var(--figure-border); box-shadow: 0 1px 3px rgba(0,0,0,0.06); }
[data-theme="dark"] figure { box-shadow: 0 2px 8px rgba(0,0,0,0.4); }
figure:hover { transform: scale(1.01); border-color: var(--accent); }
figure img { width: 100%; display: block; }
figure figcaption { background: #fff; }
[data-theme="dark"] figure figcaption { background: #fff; color: #444; }
.chart-figure { padding: 8px 8px 24px; cursor: default; }
.chart-figure:hover { transform: none; border-color: var(--figure-border); }
.js-plotly-plot { width: 100% !important; }
.js-plotly-plot .plotly { border-radius: 6px; }
.js-plotly-plot .plotly .modebar { top: 14px !important; left: 10px !important; right: auto !important; }
.js-plotly-plot .plotly .modebar-btn { opacity: 0.7; transition: opacity 0.15s; }
.js-plotly-plot .plotly .modebar-btn:hover { opacity: 1; }
figcaption { padding: 10px; font-size: 0.9em; color: var(--caption); text-align: center; }
figure .caption-text { display: none; padding: 0 15px 15px; font-size: 0.85em; color: var(--caption-text); line-height: 1.5; }
figure.expanded .caption-text { display: block; }
figure.expanded { cursor: default; }
.caption-toggle { color: var(--accent); cursor: pointer; font-size: 0.85em; margin-top: 5px; text-align: center; padding-bottom: 10px; }
.caption-toggle:hover { text-decoration: underline; }

/* ── Download bar ────────────────────────────────────────────────────────── */
.download-bar { display: flex; flex-wrap: wrap; gap: 8px; margin: 10px 0 15px; }
.download-bar .dl-link {
  display: inline-flex; align-items: center; gap: 4px;
  padding: 6px 12px; border-radius: 6px;
  background: var(--card); border: 1px solid var(--table-border);
  color: var(--accent); text-decoration: none; font-size: 0.85em;
  transition: background 0.2s, border-color 0.2s;
}
.download-bar .dl-link:hover {
  background: var(--section-bg); border-color: var(--accent);
}

/* ── Stats panels ────────────────────────────────────────────────────────── */
.stats-panel { background: var(--info-bg); border: 1px solid var(--table-border); border-radius: 8px; padding: 12px 16px; margin-top: 15px; }
.stats-panel h4 { margin: 0 0 10px; color: var(--accent); font-size: 0.95em; }
.stats-panel .conclusion { font-size: 0.9em; color: var(--text); line-height: 1.5; margin: 6px 0; padding-left: 12px; border-left: 3px solid var(--accent); }
.stats-panel .conclusion.warning { border-left-color: #ff9f43; color: #ffcc80; }
.stats-panel .conclusion.good { border-left-color: #50fa7b; }
.stats-panel .conclusion.neutral { border-left-color: #888; }
.stats-panel .stats-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 6px; font-size: 0.85em; color: var(--caption-text); margin-bottom: 10px; }
.stats-panel .stat-item { display: flex; justify-content: space-between; padding: 3px 0; border-bottom: 1px solid var(--table-border); }
.stats-panel .stat-value { font-weight: 600; color: var(--text); }

/* ── Breadcrumbs ─────────────────────────────────────────────────────────── */
.breadcrumbs { font-size: 0.8em; color: var(--muted); margin-bottom: 15px; }
.breadcrumbs a { color: var(--accent); text-decoration: none; }
.breadcrumbs a:hover { text-decoration: underline; }

/* ── Tables ──────────────────────────────────────────────────────────────── */
table { width: 100%; border-collapse: collapse; margin: 15px 0; }
th, td { padding: 8px 12px; text-align: left; border-bottom: 1px solid var(--table-border); }
th { background: var(--th-bg); color: var(--accent); }
table.meta-table { font-size: 0.9em; }
table.meta-table th { font-size: 0.9em; }
table.meta-table td { padding: 6px 12px; }
table.meta-table td:first-child { color: var(--caption); font-size: 0.85em; width: 25%; }
table.meta-table td:last-child { font-weight: 500; }

/* ── Lightbox ────────────────────────────────────────────────────────────── */
#lb { display: none; position: fixed; z-index: 9999; inset: 0; background: var(--lb-bg); justify-content: center; align-items: center; flex-direction: column; }
#lb.active { display: flex; }
#lb img { max-width: 95vw; max-height: 85vh; object-fit: contain; border-radius: 8px; }
#lb .caption { color: var(--text); margin-top: 12px; font-size: 1.1em; max-width: 90vw; text-align: center; line-height: 1.5; }
#lb .close { position: absolute; top: 20px; right: 30px; font-size: 36px; color: var(--text); cursor: pointer; }

/* ── Theme toggle ────────────────────────────────────────────────────────── */
.theme-toggle { background: var(--accent); color: var(--bg); border: none; padding: 10px 18px; border-radius: 50px; font-size: 14px; cursor: pointer; font-weight: 600; box-shadow: 0 2px 8px rgba(0,0,0,0.3); }
.theme-toggle:hover { opacity: 0.9; }

/* ── Accessibility ───────────────────────────────────────────────────────── */
figure:focus, button:focus, .close:focus { outline: 2px solid var(--accent); outline-offset: 2px; }
figure { outline: none; }

/* ── Lightbox nav ────────────────────────────────────────────────────────── */
.lb-nav { position: absolute; top: 50%; transform: translateY(-50%); background: rgba(128,128,128,0.3); border: none; color: var(--text); font-size: 30px; padding: 10px 15px; cursor: pointer; border-radius: 8px; opacity: 0.6; transition: opacity 0.2s; z-index: 10000; }
.lb-nav:hover { opacity: 1; background: rgba(128,128,128,0.5); }
.lb-prev { left: 20px; }
.lb-next { right: 20px; }

/* ── Map ─────────────────────────────────────────────────────────────────── */
#map { height: 300px; width: 100%; border-radius: 10px; margin: 15px 0; border: 1px solid var(--figure-border); }

/* ── Overview dashboard cards ────────────────────────────────────────────── */
.dash-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 16px; margin: 20px 0; }
.dash-card { background: var(--card); border: 1px solid var(--figure-border); border-radius: 10px; padding: 16px; text-decoration: none; color: inherit; transition: transform 0.15s, border-color 0.15s; display: block; }
.dash-card:hover { transform: translateY(-2px); border-color: var(--accent); }
.dash-card h4 { margin: 0 0 6px; color: var(--accent); font-size: 1em; }
.dash-card p { margin: 0; font-size: 0.85em; color: var(--caption); }
.dash-card .emoji { font-size: 1.3em; margin-right: 8px; vertical-align: middle; }

/* ── Overview page enhancements ──────────────────────────────────────────── */
.overview-hero { border-radius: 8px; overflow: hidden; border: 1px solid var(--figure-border); position: relative; }
.overview-hero img { width: 100%; display: block; }
.overview-hero-overlay { padding: 10px 12px; background: var(--card); border-top: 1px solid var(--figure-border); }
.overview-hero-overlay h2 { margin: 0 0 4px; color: var(--text); border: none; padding: 0; font-size: 1.05em; }
.overview-hero-overlay p { margin: 0; font-size: 0.8em; color: var(--caption); }

.overview-top-block { display: grid; grid-template-columns: 1.2fr 1fr; gap: 20px; align-items: start; }
@media (max-width: 900px) { .overview-top-block { grid-template-columns: 1fr; } }
.overview-info-col { display: flex; flex-direction: column; gap: 16px; }

.stat-row { display: grid; grid-template-columns: repeat(3, 1fr); gap: 8px; }
@media (max-width: 900px) { .stat-row { grid-template-columns: repeat(3, 1fr); } }
.stat-card { background: var(--card); border: 1px solid var(--figure-border); border-radius: 10px; padding: 10px 8px; text-align: center; }
.stat-card .stat-value { font-size: 1.6em; font-weight: 700; color: var(--accent); display: block; line-height: 1.2; }
.stat-card .stat-label { font-size: 0.7em; color: var(--caption); margin-top: 2px; text-transform: uppercase; letter-spacing: 0.05em; }

.status-section { margin: 0; }
.status-section h2 { margin-bottom: 10px; font-size: 1.1em; }
.status-grid { display: grid; grid-template-columns: 1fr; gap: 8px; }
.status-card { background: var(--card); border: 1px solid var(--figure-border); border-radius: 10px; padding: 14px; display: flex; align-items: flex-start; gap: 10px; border-left: 4px solid var(--figure-border); }
.status-card.ok { border-left-color: #50fa7b; }
.status-card.warn { border-left-color: #ff9f43; }
.status-card.bad { border-left-color: #ff6b6b; }
.status-icon { font-size: 1.4em; flex-shrink: 0; margin-top: 2px; }
.status-text { font-size: 0.9em; }
.status-text b { display: block; font-size: 1.05em; margin-bottom: 2px; }
.status-text p { margin: 0; color: var(--caption); line-height: 1.4; }

.collapsible { background: var(--card); border: 1px solid var(--figure-border); border-radius: 10px; overflow: hidden; margin: 20px 0; }
.collapsible summary { padding: 14px 18px; cursor: pointer; font-weight: 600; font-size: 1.1em; list-style: none; display: flex; align-items: center; gap: 8px; }
.collapsible summary::-webkit-details-marker { display: none; }
.collapsible summary::before { content: "▸"; font-size: 0.8em; transition: transform 0.2s; display: inline-block; }
.collapsible[open] summary::before { transform: rotate(90deg); }
.collapsible .collapsible-body { padding: 0 18px 18px; }

.quality-meter { height: 8px; background: var(--table-border); border-radius: 4px; overflow: hidden; margin: 8px 0; }
.quality-meter > div { height: 100%; border-radius: 4px; }
.quality-meter .clear { background: #50fa7b; }
.quality-meter .cloud { background: #ff9f43; }
.quality-meter .land { background: #bd93f9; }
.quality-meter .shadow { background: #6272a4; }

/* ── Figure cards (styled <figure> elements) ─────────────────────────────── */
.group-grid { display: grid; gap: 16px; margin: 20px 0; }
.group-grid.wide { grid-template-columns: 1fr; }
.group-grid.pair { grid-template-columns: repeat(2, 1fr); }
.group-grid.triple { grid-template-columns: repeat(3, 1fr); }
.group-grid.auto { grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); }
@media (max-width: 900px) { .group-grid.pair, .group-grid.triple { grid-template-columns: 1fr; } }

figure {
  background: var(--card);
  border: 1px solid var(--figure-border);
  border-radius: 10px;
  overflow: hidden;
  margin: 0;
  transition: transform 0.15s, border-color 0.15s, box-shadow 0.15s;
  box-shadow: 0 1px 3px rgba(0,0,0,0.06);
  display: flex;
  flex-direction: column;
  cursor: zoom-in;
}
figure:hover {
  transform: scale(1.005);
  border-color: var(--accent);
  box-shadow: 0 4px 12px rgba(0,0,0,0.1);
}
figure img {
  width: 100%;
  display: block;
  object-fit: contain;
  background: var(--even-row);
}
figure.chart-figure { cursor: default; }
figure.chart-figure:hover { transform: none; border-color: var(--figure-border); box-shadow: 0 1px 3px rgba(0,0,0,0.06); }
figure figcaption {
  padding: 10px 14px 6px;
  font-weight: 600;
  font-size: 0.9em;
  color: var(--text);
  border-top: 1px solid var(--figure-border);
}
figure .caption-text {
  padding: 0 14px 10px;
  font-size: 0.8em;
  color: var(--caption);
  line-height: 1.4;
  display: none;
}
figure .caption-text.visible { display: block; }
figure .caption-toggle {
  padding: 0 14px 10px;
  font-size: 0.75em;
  color: var(--accent);
  cursor: pointer;
  user-select: none;
}
figure .caption-toggle:hover { text-decoration: underline; }

/* ── Image cards (standalone component) ──────────────────────────────────── */
.image-card-grid { display: grid; gap: 16px; margin: 20px 0; }
.image-card-grid.wide { grid-template-columns: 1fr; }
.image-card-grid.medium { grid-template-columns: repeat(auto-fit, minmax(400px, 1fr)); }
.image-card-grid.small { grid-template-columns: repeat(auto-fit, minmax(260px, 1fr)); }
@media (max-width: 900px) { .image-card-grid.medium { grid-template-columns: 1fr; } }

.image-card {
  background: var(--card);
  border: 1px solid var(--figure-border);
  border-radius: 10px;
  overflow: hidden;
  transition: transform 0.15s, border-color 0.15s, box-shadow 0.15s;
  box-shadow: 0 1px 3px rgba(0,0,0,0.06);
  display: flex;
  flex-direction: column;
}
.image-card:hover {
  transform: scale(1.005);
  border-color: var(--accent);
  box-shadow: 0 4px 12px rgba(0,0,0,0.1);
}
.image-card .card-media {
  position: relative;
  overflow: hidden;
  background: var(--even-row);
  cursor: zoom-in;
}
.image-card .card-media img {
  width: 100%;
  display: block;
  object-fit: cover;
}
.image-card .card-media iframe {
  width: 100%;
  border: none;
  display: block;
  min-height: 320px;
}
.image-card.wide .card-media { aspect-ratio: 16/9; }
.image-card.wide .card-media img { height: 100%; }
.image-card.medium .card-media { aspect-ratio: 4/3; }
.image-card.medium .card-media img { height: 100%; }
.image-card.small .card-media { aspect-ratio: 4/3; }
.image-card.small .card-media img { height: 100%; }
.image-card .card-caption {
  padding: 12px 14px;
  border-top: 1px solid var(--figure-border);
  background: var(--card);
}
.image-card .card-title {
  font-weight: 600;
  font-size: 0.9em;
  color: var(--text);
  margin: 0 0 4px;
  display: flex;
  align-items: center;
  gap: 6px;
}
.image-card .card-desc {
  font-size: 0.8em;
  color: var(--caption);
  margin: 0;
  line-height: 1.4;
}
.image-card .card-badge {
  font-size: 0.6em;
  font-weight: 700;
  padding: 2px 7px;
  border-radius: 4px;
  text-transform: uppercase;
  letter-spacing: 0.05em;
  margin-left: auto;
  flex-shrink: 0;
}
.image-card .card-badge.l1 { background: #e3f2fd; color: #1565c0; }
.image-card .card-badge.l2a { background: #e8f5e9; color: #2e7d32; }
.image-card .card-badge.l2b { background: #fff3e0; color: #ef6c00; }
.image-card .card-badge.legacy { background: #fff8e1; color: #f57f17; }
[data-theme="dark"] .image-card .card-badge.l1 { background: #0d47a1; color: #bbdefb; }
[data-theme="dark"] .image-card .card-badge.l2a { background: #1b5e20; color: #c8e6c9; }
[data-theme="dark"] .image-card .card-badge.l2b { background: #e65100; color: #ffe0b2; }
[data-theme="dark"] .image-card .card-badge.legacy { background: #4a3b00; color: #ffe082; }

/* Legacy preview-grid kept for backward compat */
.preview-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin: 15px 0; }
.preview-item { display: block; background: var(--card); border: 1px solid var(--figure-border); border-radius: 8px; overflow: hidden; text-decoration: none; color: inherit; transition: transform 0.15s, border-color 0.15s; }
.preview-item:hover { transform: scale(1.02); border-color: var(--accent); }
.preview-item img { width: 100%; display: block; aspect-ratio: 4/3; object-fit: cover; }
.preview-item .preview-label { padding: 8px 10px; font-size: 0.8em; color: var(--caption); text-align: center; }

.overview-two-col { display: grid; grid-template-columns: 1fr 1fr; gap: 20px; align-items: start; }
@media (max-width: 900px) { .overview-two-col { grid-template-columns: 1fr; } }
@media (max-width: 900px) {
  .group-grid.triple { grid-template-columns: 1fr; }
  .group-grid.pair { grid-template-columns: 1fr; }
  section.group { padding: 12px; }
}
@media (max-width: 768px) {
  #sidebar { transform: translateX(-100%); }
  #sidebar.open { transform: translateX(0); box-shadow: 4px 0 20px rgba(0,0,0,0.4); }
  #menu-toggle { display: block; }
  #content { margin-left: 0; }
  .container { padding: 20px 16px; padding-top: 50px; }
  .group-grid.auto { grid-template-columns: 1fr; }
  .lb-nav { font-size: 24px; padding: 8px 12px; }
  h1 { font-size: 1.2em; }
}
@media (min-width: 769px) {
  #sidebar-overlay { display: none !important; }
}

/* ── Print ───────────────────────────────────────────────────────────────── */
@media print {
  #sidebar, #menu-toggle, #sidebar-overlay, .theme-toggle, #map {
    display: none !important;
  }
  #content {
    margin-left: 0 !important;
    width: 100% !important;
  }
  .container {
    max-width: 100% !important;
    padding: 10px !important;
  }
  body {
    background: white !important;
    color: black !important;
  }
  section.group {
    background: white !important;
    border-color: #ddd !important;
    break-inside: avoid;
  }
  figure {
    break-inside: avoid;
  }
  .stats-panel {
    background: #f5f5f5 !important;
    border-color: #ddd !important;
  }
  table { font-size: 0.8em; }
  .breadcrumbs { display: none; }
  h1, h2 { color: #333 !important; border-color: #ccc !important; }
}

/* ── Downloads page ──────────────────────────────────────────────────────── */
.dl-section { margin-bottom: 36px; }
.dl-section h2 { margin-bottom: 8px; }
.dl-intro { color: var(--muted); font-size: 0.9em; margin-bottom: 12px; }
.dl-list { border: 1px solid var(--grid-border); border-radius: 10px; overflow: hidden; }
.dl-acc { border-bottom: 1px solid var(--grid-border); }
.dl-acc:last-child { border-bottom: none; }
.dl-acc-placeholder .dl-acc-btn { background: var(--even-row); }
.dl-acc-placeholder .dl-list-title { color: var(--muted); }
.dl-acc-btn { width: 100%; display: flex; align-items: center; gap: 12px; padding: 14px 18px; background: var(--card-bg); border: none; cursor: pointer; font-size: 0.95em; color: var(--text); text-align: left; transition: background 0.15s; }
.dl-acc-btn:hover { background: var(--section-bg); }
.dl-acc-btn.open { background: var(--section-bg); }
.dl-acc-arrow { font-size: 0.8em; color: var(--muted); transition: transform 0.2s; }
.dl-acc-btn.open .dl-acc-arrow { transform: rotate(90deg); }
.dl-badge { font-size: 0.6em; font-weight: 700; padding: 2px 7px; border-radius: 4px; text-transform: uppercase; letter-spacing: 0.05em; flex-shrink: 0; }
.dl-badge.l1 { background: #e3f2fd; color: #1565c0; }
.dl-badge.l2 { background: #e8f5e9; color: #2e7d32; }
.dl-badge.l2b { background: #fff3e0; color: #ef6c00; }
.dl-badge.vector { background: #f3e5f5; color: #7b1fa2; }
.dl-badge.csv { background: #fce4ec; color: #c2185b; }
[data-theme="dark"] .dl-badge.l1 { background: #0d47a1; color: #bbdefb; }
[data-theme="dark"] .dl-badge.l2 { background: #1b5e20; color: #c8e6c9; }
[data-theme="dark"] .dl-badge.l2b { background: #e65100; color: #ffe0b2; }
[data-theme="dark"] .dl-badge.vector { background: #4a148c; color: #e1bee7; }
[data-theme="dark"] .dl-badge.csv { background: #880e4f; color: #f8bbd9; }
.dl-list-title { font-weight: 500; }
.dl-list-ac { font-size: 0.75em; color: var(--muted); background: var(--even-row); padding: 1px 8px; border-radius: 10px; }
.dl-list-size { margin-left: auto; font-size: 0.8em; color: var(--muted); }
.dl-acc-panel { max-height: 0; overflow: hidden; transition: max-height 0.25s ease; background: var(--card-bg); }
.dl-acc-panel.open { max-height: 300px; }
.dl-acc-body { padding: 14px 18px 18px; font-size: 0.9em; color: var(--muted); line-height: 1.5; border-top: 1px dashed var(--grid-border); }
.dl-acc-body p { margin: 0 0 8px; }
.dl-list-vars { font-size: 0.85em; margin-bottom: 12px; }
.dl-list-vars code { background: var(--even-row); padding: 1px 5px; border-radius: 3px; font-size: 0.9em; }
.dl-list-filename { font-size: 0.85em; margin-bottom: 12px; }
.dl-list-filename code { background: var(--even-row); padding: 1px 5px; border-radius: 3px; font-size: 0.9em; word-break: break-all; }
.dl-btn { display: inline-block; padding: 7px 14px; background: var(--accent); color: #fff; text-decoration: none; border-radius: 6px; font-size: 0.85em; font-weight: 500; transition: background 0.15s; }
.dl-btn:hover { background: var(--accent2); }
"""

# ── Shared JS ───────────────────────────────────────────────────────────────

JS = """
var figureList = [];
var currentIndex = 0;
var mapObj = null;

function initMap(lat, lon, footprint) {
  if (mapObj !== null) return;
  var mapEl = document.getElementById('map');
  if (!mapEl) return;
  var isLight = document.documentElement.getAttribute('data-theme') === 'light';
  var waterColor = isLight ? '#aad3df' : '#1a2332';
  var landColor  = isLight ? '#f2efe9' : '#2a3a4a';
  var coastColor = isLight ? '#7ea8b8' : '#4a6c8a';
  
  function buildStyle(geojson) {
    return {
      version: 8,
      sources: {
        coastlines: {
          type: 'geojson',
          data: geojson || { type: 'FeatureCollection', features: [] }
        },
        footprint: {
          type: 'geojson',
          data: { type: 'Feature', geometry: { type: 'Polygon', coordinates: footprint ? [footprint] : [] } }
        }
      },
      layers: [
        { id: 'background', type: 'background', paint: { 'background-color': waterColor } },
        { id: 'land', type: 'fill', source: 'coastlines', paint: { 'fill-color': landColor } },
        { id: 'coast', type: 'line', source: 'coastlines', paint: { 'line-color': coastColor, 'line-width': 1 } },
        { id: 'fp-fill', type: 'fill', source: 'footprint', paint: { 'fill-color': '#4fc3f7', 'fill-opacity': 0.25 } },
        { id: 'fp-line', type: 'line', source: 'footprint', paint: { 'line-color': '#4fc3f7', 'line-width': 2 } }
      ]
    };
  }
  
  function createMap(geojson) {
    try {
      mapObj = new maplibregl.Map({
        container: 'map',
        style: buildStyle(geojson),
        center: [lon, lat],
        zoom: 6,
        attributionControl: false,
        projection: { name: 'mercator' }
      });
      mapObj.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
      
      // 3D toggle button (placeholder for future)
      var globeBtn = document.createElement('button');
      globeBtn.className = 'maplibregl-ctrl-icon maplibregl-ctrl-globe';
      globeBtn.title = '3D globe view — coming soon';
      globeBtn.innerHTML = '🌍';
      globeBtn.style.cssText = 'width:30px;height:30px;font-size:18px;line-height:30px;text-align:center;background:#fff;border:0;border-radius:4px;cursor:pointer;box-shadow:0 0 0 2px rgba(0,0,0,0.1);opacity:0.5;';
      globeBtn.onclick = function() {
        alert('Interactive 3D globe is planned for a future update.');
      };
      var globeCtrl = document.createElement('div');
      globeCtrl.className = 'maplibregl-ctrl maplibregl-ctrl-group';
      globeCtrl.appendChild(globeBtn);
      mapObj.addControl({ onAdd: function() { return globeCtrl; }, onRemove: function() {} }, 'top-right');
      
      mapObj.on('load', function() {
        if (footprint && footprint.length > 2) {
          var lons = footprint.map(function(p){ return p[0]; });
          var lats = footprint.map(function(p){ return p[1]; });
          var bounds = [
            [Math.min.apply(null, lons), Math.min.apply(null, lats)],
            [Math.max.apply(null, lons), Math.max.apply(null, lats)]
          ];
          mapObj.fitBounds(bounds, { padding: 40, duration: 800 });
        }
        new maplibregl.Marker({ color: '#ff6b6b' })
          .setLngLat([lon, lat])
          .setPopup(new maplibregl.Popup().setHTML('<b>HYPSO-2 Capture</b><br>' + lat.toFixed(3) + '°N, ' + lon.toFixed(3) + '°E'))
          .addTo(mapObj);
      });
      
      // Click map to expand into modal
      mapEl.style.cursor = 'zoom-in';
      mapEl.addEventListener('click', function(e) {
        if (e.target.closest('.maplibregl-control-container')) return;
        openMapModal(lat, lon, footprint, geojson);
      });
    } catch(err) {
      console.error('Map init failed:', err);
      showMapFallback('Map library failed to initialize.');
    }
  }
  
  function showMapFallback(msg) {
    var fb = document.createElement('div');
    fb.className = 'map-fallback';
    fb.innerHTML = '<div style="font-size:2em;margin-bottom:10px;">🗺️</div><p><b>' + (msg || 'Map unavailable') + '</b></p>';
    mapEl.appendChild(fb);
  }
  
  var coastGeojson = (typeof window.COAST_GEOJSON !== 'undefined') ? window.COAST_GEOJSON : null;
  createMap(coastGeojson);
}

function openMapModal(lat, lon, footprint, geojson) {
  var existing = document.getElementById('map-modal');
  if (existing) return;
  var isLight = document.documentElement.getAttribute('data-theme') === 'light';
  var waterColor = isLight ? '#aad3df' : '#1a2332';
  var landColor  = isLight ? '#f2efe9' : '#2a3a4a';
  var coastColor = isLight ? '#7ea8b8' : '#4a6c8a';
  
  var modal = document.createElement('div');
  modal.id = 'map-modal';
  modal.style.cssText = 'position:fixed;inset:0;background:rgba(0,0,0,0.85);z-index:10000;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:20px;';
  modal.innerHTML = '<div style="position:absolute;top:15px;right:25px;font-size:28px;color:#fff;cursor:pointer;z-index:10001;">&times;</div>' +
    '<div id="modal-map" style="width:90vw;height:80vh;border-radius:12px;overflow:hidden;"></div>' +
    '<p style="color:#aaa;margin-top:12px;font-size:0.85em;">Drag to pan &bull; Scroll to zoom &bull; Click &times; to close</p>';
  document.body.appendChild(modal);
  
  modal.querySelector('div').onclick = function() { modal.remove(); };
  modal.onclick = function(e) { if (e.target === modal) modal.remove(); };
  
  var modalMap = new maplibregl.Map({
    container: 'modal-map',
    style: {
      version: 8,
      sources: {
        coastlines: { type: 'geojson', data: geojson || { type: 'FeatureCollection', features: [] } },
        footprint: { type: 'geojson', data: { type: 'Feature', geometry: { type: 'Polygon', coordinates: footprint ? [footprint] : [] } } }
      },
      layers: [
        { id: 'bg', type: 'background', paint: { 'background-color': waterColor } },
        { id: 'land', type: 'fill', source: 'coastlines', paint: { 'fill-color': landColor } },
        { id: 'coast', type: 'line', source: 'coastlines', paint: { 'line-color': coastColor, 'line-width': 1 } },
        { id: 'fp-fill', type: 'fill', source: 'footprint', paint: { 'fill-color': '#4fc3f7', 'fill-opacity': 0.25 } },
        { id: 'fp-line', type: 'line', source: 'footprint', paint: { 'line-color': '#4fc3f7', 'line-width': 2 } }
      ]
    },
    center: [lon, lat],
    zoom: 5,
    attributionControl: false,
    projection: { name: 'mercator' }
  });
  
  modalMap.on('load', function() {
    if (footprint && footprint.length > 2) {
      var lons = footprint.map(function(p){ return p[0]; });
      var lats = footprint.map(function(p){ return p[1]; });
      var bounds = [
        [Math.min.apply(null, lons), Math.min.apply(null, lats)],
        [Math.max.apply(null, lons), Math.max.apply(null, lats)]
      ];
      modalMap.fitBounds(bounds, { padding: 60, duration: 0 });
    }
    new maplibregl.Marker({ color: '#ff6b6b' }).setLngLat([lon, lat]).addTo(modalMap);
  });
}

// ── System theme change listener ────────────────────────────────────────────
window.matchMedia('(prefers-color-scheme: light)')
  .addEventListener('change', function(e) {
    var mode = document.documentElement.getAttribute('data-theme-mode') || 'system';
    if (mode === 'system') {
      document.documentElement.setAttribute('data-theme', e.matches ? 'light' : 'dark');
      updateToggleText();
      if (window._updateMapTheme) window._updateMapTheme();
    }
  });

function toggleTheme() {
  var mode = document.documentElement.getAttribute('data-theme-mode') || 'system';
  var next = (mode === 'system') ? 'light' : (mode === 'light') ? 'dark' : 'system';
  applyThemeMode(next);
}

function updateToggleText() {
  var btn = document.getElementById('theme-btn');
  var mode = document.documentElement.getAttribute('data-theme-mode') || 'system';
  if (btn) {
    var label = (mode === 'system') ? 'System' : (mode === 'light') ? 'Light' : 'Dark';
    btn.textContent = 'Theme: ' + label;
    btn.title = 'Current: ' + label + ' — click to cycle';
  }
}

function applyThemeMode(mode) {
  if (!mode) mode = 'system';
  document.documentElement.setAttribute('data-theme-mode', mode);
  var effective = mode;
  if (mode === 'system') {
    var mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
    effective = mq && mq.matches ? 'dark' : 'light';
  }
  document.documentElement.setAttribute('data-theme', effective);
  _saveTheme(mode);
  _injectThemeLinks();
  updateToggleText();
  if (window._updateMapTheme) window._updateMapTheme();
}

function _saveTheme(mode) {
  try { localStorage.setItem('theme-mode', mode); } catch(e) {}
  try { sessionStorage.setItem('theme-mode', mode); } catch(e) {}
  try { window.name = 'theme:' + mode; } catch(e) {}
}
function _loadTheme() {
  try { var v = localStorage.getItem('theme-mode'); if (v) return v; } catch(e) {}
  try { var s = sessionStorage.getItem('theme-mode'); if (s) return s; } catch(e) {}
  try { var n = window.name; if (n && n.indexOf('theme:') === 0) return n.slice(6); } catch(e) {}
  try {
    var match = location.hash.match(/theme=(light|dark|system)/);
    if (match) return match[1];
  } catch(e) {}
  return 'system';
}
function _injectThemeLinks() {
  var mode = document.documentElement.getAttribute('data-theme-mode') || 'system';
  var links = document.querySelectorAll('a[href]');
  links.forEach(function(a) {
    var href = a.getAttribute('href');
    if (!href || href.match(/^https?:|^#|^javascript:|^mailto:|^tel:/)) return;
    if (!href.match(/[.]html?$/i)) return;
    if (href.indexOf('#theme=') !== -1) {
      a.setAttribute('href', href.replace(/#theme=[^#]*/, '#theme=' + mode));
    } else {
      a.setAttribute('href', href + '#theme=' + mode);
    }
  });
}

// Run on DOM ready
document.addEventListener('DOMContentLoaded', function() {
  figureList = Array.from(document.querySelectorAll('.group-grid figure'));
  updateToggleText();
  _injectThemeLinks();
  initSidebar();
  
  var mapDiv = document.getElementById('map');
  if (mapDiv && mapDiv.dataset.lat && mapDiv.dataset.lon) {
    var fp = null;
    try { fp = JSON.parse(mapDiv.dataset.footprint || 'null'); } catch(e){}
    initMap(parseFloat(mapDiv.dataset.lat), parseFloat(mapDiv.dataset.lon), fp);
  }
});

function showLb(src, title, desc) {
  document.getElementById('lb-img').src = src;
  document.getElementById('lb-cap').innerHTML = '<strong>' + title + '</strong><br><span style="font-size:0.9em;color:var(--caption)">' + desc + '</span>';
  document.getElementById('lb').classList.add('active');
  document.getElementById('lb-img').focus();
}
function closeLb() { document.getElementById('lb').classList.remove('active'); }
function openLightbox(card) {
  var img = card.querySelector('img');
  if (!img) return;
  var title = card.querySelector('.card-title') ? card.querySelector('.card-title').textContent.trim() : (img.alt || '');
  var desc = card.querySelector('.card-desc') ? card.querySelector('.card-desc').textContent.trim() : '';
  showLb(img.getAttribute('data-full') || img.src, title, desc);
}
function lbNav(dir) {
  if (!figureList.length) return;
  currentIndex = (currentIndex + dir + figureList.length) % figureList.length;
  var fig = figureList[currentIndex];
  var img = fig.querySelector('img');
  var cap = fig.querySelector('figcaption');
  document.getElementById('lb-img').src = img.getAttribute('data-full') || img.src;
  document.getElementById('lb-cap').innerHTML = '<strong>' + (img.alt || '') + '</strong><br><span style="font-size:0.9em;color:var(--caption)">' + (cap ? cap.textContent : '') + '</span>';
}

// Keyboard navigation for lightbox
document.addEventListener('keydown', function(e) {
  var lb = document.getElementById('lb');
  if (lb && lb.classList.contains('active')) {
    if (e.key === 'Escape') closeLb();
    else if (e.key === 'ArrowLeft') lbNav(-1);
    else if (e.key === 'ArrowRight') lbNav(1);
  }
});

// Touch / swipe support for lightbox
(function() {
  var touchStartX = 0;
  var touchEndX = 0;
  var lb = document.getElementById('lb');
  if (!lb) return;
  lb.addEventListener('touchstart', function(e) {
    touchStartX = e.changedTouches[0].screenX;
  }, {passive: true});
  lb.addEventListener('touchend', function(e) {
    touchEndX = e.changedTouches[0].screenX;
    var diff = touchEndX - touchStartX;
    if (Math.abs(diff) > 50) {
      lbNav(diff > 0 ? -1 : 1);
    }
  }, {passive: true});
})();

// ── Sidebar ─────────────────────────────────────────────────────────────────
function initSidebar() {
  var sidebar   = document.getElementById('sidebar');
  var toggle    = document.getElementById('menu-toggle');
  var overlay   = document.getElementById('sidebar-overlay');
  var navLinks  = sidebar ? sidebar.querySelectorAll('a') : [];
  
  function closeSidebar() {
    if (sidebar) sidebar.classList.remove('open');
    if (overlay) overlay.style.display = 'none';
    document.body.style.overflow = '';
  }
  
  function openSidebar() {
    if (sidebar) sidebar.classList.add('open');
    if (overlay) overlay.style.display = 'block';
    document.body.style.overflow = 'hidden';
  }
  
  if(toggle) toggle.addEventListener('click', function() {
    if (sidebar && sidebar.classList.contains('open')) {
      closeSidebar();
    } else {
      openSidebar();
    }
  });
  
  if(overlay) overlay.addEventListener('click', closeSidebar);
  
  // Close sidebar when clicking any link inside it (mobile)
  var links = sidebar ? sidebar.querySelectorAll('a') : [];
  links.forEach(function(a) {
    a.addEventListener('click', function() {
      if (window.innerWidth <= 768) closeSidebar();
    });
  });
  
  // Collapsible section headers
  var headers = document.querySelectorAll('.sidebar-section-title');
  headers.forEach(function(h) {
    h.addEventListener('click', function() {
      h.parentElement.classList.toggle('collapsed');
    });
  });
  
  // Collapsible subsection headers
  var subHeaders = document.querySelectorAll('.sidebar-subsection-title');
  subHeaders.forEach(function(h) {
    h.addEventListener('click', function(e) {
      e.stopPropagation();
      h.parentElement.classList.toggle('collapsed');
    });
  });
  
  // Collapsible group headers (4th nesting level)
  var groupHeaders = document.querySelectorAll('.sidebar-group-title');
  groupHeaders.forEach(function(h) {
    h.addEventListener('click', function(e) {
      e.stopPropagation();
      h.parentElement.classList.toggle('collapsed');
    });
  });

  // Auto-expand section containing the active page
  var activeLink = sidebar ? sidebar.querySelector('a.active') : null;
  if (activeLink) {
    var section = activeLink.closest('.sidebar-section');
    if (section) section.classList.remove('collapsed');
    var subsection = activeLink.closest('.sidebar-subsection');
    if (subsection) subsection.classList.remove('collapsed');
    var group = activeLink.closest('.sidebar-group');
    if (group) group.classList.remove('collapsed');
  }
  
  // Keyboard: Escape closes sidebar
  document.addEventListener('keydown', function(e) {
    if (e.key === 'Escape' && sidebar && sidebar.classList.contains('open')) {
      closeSidebar();
    }
  });
}
"""



# ── Navigation builder ───────────────────────────────────────────────────────

def _build_sidebar(nav_tree, current_page, base=""):
    """Build sidebar HTML from hierarchical nav tree.
    
    Supports four levels of nesting: section → child-section → product-group → leaf links.
    """
    html = '<aside id="sidebar">\n'
    html += f'<div id="sidebar-header"><a href="{base}index.html">🛰️ HYPSO-2</a></div>\n'
    
    def _is_leaf(item):
        """Return True if item has no nested children (just a href)."""
        return not item.get("children")
    
    for section in nav_tree:
        section_id = section.get("id", "")
        title = section.get("title", "")
        icon = section.get("icon", "")
        children = section.get("children", [])
        collapsed = section.get("collapsed", False)
        
        has_children = len(children) > 0
        cls = "sidebar-section"
        if collapsed:
            cls += " collapsed"
        
        html += f'<div class="{cls}" id="nav-section-{section_id}">\n'
        
        if not has_children:
            # Leaf section (no children) — clickable title
            section_cls = "active" if section_id == current_page else ""
            href = base + section.get("href", f"{section_id}.html")
            html += f'<div class="sidebar-links" style="padding-top:6px;">\n'
            html += f'<a href="{href}" class="{section_cls}" style="padding-left:16px; font-weight:600;"><span class="emoji">{icon}</span>{title}</a>\n'
            html += '</div>\n'
        else:
            # Section with children — check if children are leaves or sub-sections
            all_leaves = all(_is_leaf(c) for c in children)
            
            if all_leaves:
                # Simple expand/collapse section with direct links
                html += f'<div class="sidebar-section-title">{icon} {title}<span class="arrow">▾</span></div>\n'
                html += '<div class="sidebar-links">\n'
                for child in children:
                    child_title = child.get("title", "")
                    child_icon = child.get("icon", "")
                    if child.get("disabled"):
                        html += f'<div class="sidebar-subsection-title disabled"><span class="emoji">{child_icon}</span>{child_title}</div>\n'
                    else:
                        child_href = child.get("href", "#")
                        child_cls = "active" if child.get("id") == current_page else ""
                        html += f'<a href="{base}{child_href}" class="{child_cls}"><span class="emoji">{child_icon}</span>{child_title}</a>\n'
                html += '</div>\n'
            else:
                # Nested sections (e.g., L2 Analysis → MACHI → pages)
                html += f'<div class="sidebar-section-title">{icon} {title}<span class="arrow">▾</span></div>\n'
                html += '<div class="sidebar-links">\n'
                for child in children:
                    child_id = child.get("id", "")
                    child_title = child.get("title", "")
                    child_icon = child.get("icon", "")
                    grand_children = child.get("children", [])
                    
                    if not grand_children:
                        # Leaf child (or disabled placeholder)
                        if child.get("disabled"):
                            html += f'<div class="sidebar-subsection-title disabled"><span class="emoji">{child_icon}</span>{child_title}</div>\n'
                        else:
                            child_href = child.get("href", "#")
                            child_cls = "active" if child_id == current_page else ""
                            html += f'<a href="{base}{child_href}" class="{child_cls}"><span class="emoji">{child_icon}</span>{child_title}</a>\n'
                    else:
                        # Sub-section header (collapsible, e.g. OCSMART / MACHI / Level 1A)
                        is_active_sub = any(
                            gchild.get("id") == current_page or
                            any(ggchild.get("id") == current_page for ggchild in gchild.get("children", []))
                            for gchild in grand_children
                        )
                        sub_cls = "sidebar-subsection"
                        if not is_active_sub:
                            sub_cls += " collapsed"
                        html += f'<div class="{sub_cls}">\n'
                        html += f'<div class="sidebar-subsection-title"><span class="emoji">{child_icon}</span>{child_title}<span class="arrow">▾</span></div>\n'
                        html += '<div class="sidebar-subsection-links">\n'
                        for gchild in grand_children:
                            gchild_children = gchild.get("children", [])
                            if not gchild_children:
                                # Leaf (e.g. L1C Variables, Indices & AOD)
                                ghref = gchild.get("href", "#")
                                gtitle = gchild.get("title", "")
                                gicon = gchild.get("icon", "")
                                gcls = "active" if gchild.get("id") == current_page else ""
                                html += f'<a href="{base}{ghref}" class="{gcls}" style="padding-left:40px;"><span class="emoji">{gicon}</span>{gtitle}</a>\n'
                            else:
                                # Product group (e.g. Level 2A RRS → Variables, Metadata)
                                is_active_group = any(ggchild.get("id") == current_page for ggchild in gchild_children)
                                group_cls = "sidebar-group"
                                if not is_active_group:
                                    group_cls += " collapsed"
                                html += f'<div class="{group_cls}">\n'
                                html += f'<div class="sidebar-group-title">{gchild.get("title", "")}<span class="arrow">▾</span></div>\n'
                                html += '<div class="sidebar-group-links">\n'
                                for ggchild in gchild_children:
                                    gghref = ggchild.get("href", "#")
                                    ggtitle = ggchild.get("title", "")
                                    ggicon = ggchild.get("icon", "")
                                    ggcls = "active" if ggchild.get("id") == current_page else ""
                                    html += f'<a href="{base}{gghref}" class="{ggcls}"><span class="emoji">{ggicon}</span>{ggtitle}</a>\n'
                                html += '</div>\n</div>\n'
                        html += '</div>\n</div>\n'
                
                html += '</div>\n'
        
        html += '</div>\n'
    
    # Theme toggle at bottom of sidebar
    html += '''<div class="sidebar-section" id="nav-section-theme" style="margin-top:auto;border-top:1px solid var(--grid-border);padding:10px 12px;">
<button id="theme-btn" class="theme-toggle" onclick="toggleTheme()" style="position:static;width:100%;margin:0;border-radius:8px;padding:9px 14px;font-size:13px;display:flex;align-items:center;justify-content:center;gap:6px;">☀️ Light</button>
</div>
'''
    
    html += '</aside>\n'
    html += '<button id="menu-toggle">☰</button>\n'
    html += '<div id="sidebar-overlay"></div>\n'
    return html


# ── Page skeleton ───────────────────────────────────────────────────────────

def _page_wrap(body_html, title, page_key, nav_tree, base="", include_map=False, include_plotly=False, granule_name="", timestamp="", breadcrumbs="", coast_geojson=None):
    """Wrap body content in a full HTML page with shared nav/CSS/JS."""
    maplibre_css = (
        '<link href="' + base + 'static/maplibre-gl.css" rel="stylesheet" />\n'
        '<script src="' + base + 'static/maplibre-gl.js"></script>'
        if include_map else ""
    )
    plotly_js = (
        '<script src="https://cdn.plot.ly/plotly-2.27.0.min.js"></script>'
        if include_plotly else ""
    )
    sidebar_html = _build_sidebar(nav_tree, page_key, base)
    
    breadcrumb_html = f'<div class="breadcrumbs">{breadcrumbs}</div>' if breadcrumbs else ""
    
    coast_data_script = ""
    if coast_geojson:
        import json as _json
        coast_data_script = f'<script>window.COAST_GEOJSON = {_json.dumps(coast_geojson)};</script>'
    
    return f"""<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<script>
// Prevent theme flash: set data-theme before page renders
(function(){{
  var mode = 'system';
  try {{ mode = localStorage.getItem('theme-mode'); }} catch(e) {{}}
  if (!mode) {{
    try {{ mode = sessionStorage.getItem('theme-mode'); }} catch(e) {{}}
  }}
  if (!mode) {{
    try {{ var n = window.name; if (n && n.indexOf('theme:') === 0) mode = n.slice(6); }} catch(e) {{}}
  }}
  if (!mode) {{
    try {{
      var match = location.hash.match(/theme=(light|dark|system)/);
      if (match) mode = match[1];
    }} catch(e) {{}}
  }}
  if (!mode) mode = 'system';
  var effective;
  if (mode === 'system') {{
    var mq = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)');
    effective = mq && mq.matches ? 'dark' : 'light';
  }} else {{
    effective = mode;
  }}
  document.documentElement.setAttribute('data-theme', effective);
  document.documentElement.setAttribute('data-theme-mode', mode);
}})();
</script>
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>{title} — HYPSO-2 Report</title>
{maplibre_css}
{plotly_js}
{coast_data_script}
<style>{CSS}</style>
</head>
<body>
<div id="lb" onclick="this.classList.remove('active')">
  <span class="close">&times;</span>
  <button class="lb-nav lb-prev" onclick="event.stopPropagation(); showAtIndex(currentIndex - 1);">&#10094;</button>
  <img id="lb-img" src="" alt="" tabindex="0">
  <button class="lb-nav lb-next" onclick="event.stopPropagation(); showAtIndex(currentIndex + 1);">&#10095;</button>
  <div class="caption" id="lb-cap"></div>
</div>
{sidebar_html}
<div id="content">
<div class="container">
{breadcrumb_html}
{body_html}
<p style="color:var(--muted); font-size:0.85em; margin-top:40px;">Generated by hypso2_analyze.py &nbsp;|&nbsp; {granule_name} &nbsp;|&nbsp; {timestamp} &nbsp;|&nbsp; Webpage code generated with Kimi K2.6</p>
</div>
</div>
<script>{JS}</script>
</body>
</html>
"""


# ── Conclusion builders ─────────────────────────────────────────────────────

def _build_spectral_conclusions(stats, key):
    if key not in stats:
        return []
    s = stats[key]
    dyn_range = s['max'] / (s['min'] + 1e-10)
    cv = s['std'] / (s['mean'] + 1e-10)
    conclusions = []
    conclusions.append(f"<b>Dynamic range:</b> {dyn_range:.1f}× ({s['min']:.4f} → {s['max']:.4f})")
    conclusions.append(f"<b>Scene heterogeneity:</b> CV = {cv:.2f} ({'high' if cv > 0.5 else 'moderate' if cv > 0.3 else 'low'})")
    conclusions.append(f"<b>Mean signal:</b> {s['mean']:.4f} ± {s['std']:.4f}")
    return conclusions


def _build_mask_conclusions(mask_summary):
    conclusions = []
    if not mask_summary:
        return conclusions
    cw = mask_summary.get('clear_water_percent', 0)
    cloud = mask_summary.get('cloud_percent', 0)
    land = mask_summary.get('land_percent', 0)
    shadow = mask_summary.get('saturated_percent', 0)

    if cw > 70:
        conclusions.append(("good", f"<b>Scene quality:</b> Excellent — {cw:.1f}% water pixels (no flags set) available for analysis."))
    elif cw > 40:
        conclusions.append(("good", f"<b>Scene quality:</b> Good — {cw:.1f}% water (no flags set), sufficient for bio-optical algorithms."))
    else:
        conclusions.append(("warning", f"<b>Scene quality:</b> Poor — only {cw:.1f}% water (no flags set). Results should be interpreted with caution."))

    if cloud > 30:
        conclusions.append(("warning", f"<b>WARNING:</b> High cloud coverage ({cloud:.1f}%) severely limits valid water pixels."))
    elif cloud > 15:
        conclusions.append(("neutral", f"<b>Note:</b> Moderate cloud coverage ({cloud:.1f}%) may affect spatial completeness."))
    if shadow > 5:
        conclusions.append(("warning", f"<b>WARNING:</b> Significant cloud shadow ({shadow:.1f}%) may bias reflectance."))
    if land > 10:
        conclusions.append(("neutral", f"<b>Note:</b> Significant land contamination ({land:.1f}%). Land adjacency may affect coastal pixels."))
    return conclusions


def _build_bgc_conclusions(bgc_stats):
    """Build conclusions from nested bgc_stats {ac: {var: stats}}."""
    conclusions = []
    if not bgc_stats:
        return conclusions
    for ac_name, ac_vars in bgc_stats.items():
        for var, s in ac_vars.items():
            mean_val = s.get('mean', 0)
            max_val = s.get('max', 0)
            label = f"{var} ({ac_name.upper()})"
            if 'chlor' in var.lower():
                if mean_val < 0.5:
                    conclusions.append(("neutral", f"<b>{label}:</b> Very low chlorophyll ({mean_val:.2f} mg m⁻³) — oligotrophic conditions."))
                elif mean_val < 2:
                    conclusions.append(("good", f"<b>{label}:</b> Moderate chlorophyll ({mean_val:.2f} mg m⁻³) — mesotrophic conditions."))
                else:
                    conclusions.append(("warning", f"<b>{label}:</b> High chlorophyll ({mean_val:.2f} mg m⁻³) — eutrophic / bloom conditions."))
                if max_val > mean_val * 5:
                    conclusions.append(("neutral", f"<b>{label}:</b> High spatial variability (max = {max_val:.2f} mg m⁻³)."))
            elif 'tsm' in var.lower():
                if mean_val < 1:
                    conclusions.append(("good", f"<b>{label}:</b> Low suspended matter ({mean_val:.2f} g m⁻³) — clear water."))
                elif mean_val < 3:
                    conclusions.append(("neutral", f"<b>{label}:</b> Moderate turbidity ({mean_val:.2f} g m⁻³)."))
                else:
                    conclusions.append(("warning", f"<b>{label}:</b> High turbidity ({mean_val:.2f} g m⁻³) — sediment-rich or resuspension."))
    return conclusions


# ── Stats panel builder ─────────────────────────────────────────────────────

def _build_stats_panel(page_key, stats, bgc_stats, iop_info, mask_summary):
    # Spectral pages (L1C, L2A per AC)
    if page_key.startswith("l1c") or page_key.startswith("l2a_"):
        key = None
        if page_key == "l1c":
            key = "L1C"
        else:
            # page_key like "l2a_rrs_ocsmart" → reconstruct "L2A_RRS_ocsmart"
            parts = page_key.split("_")
            # parts = ['l2a', 'rrs', 'ocsmart']
            if len(parts) >= 3:
                key = f"L2A_{parts[1].upper()}_{parts[2]}"
            else:
                key = page_key.upper()
        conclusions = _build_spectral_conclusions(stats, key)
        if not conclusions:
            return ""
        items = "\n".join([f'<div class="conclusion">{c}</div>' for c in conclusions])
        return f'<div class="stats-panel"><h4>📊 Statistics & Conclusions</h4>{items}</div>'

    if page_key == "masks" and mask_summary:
        conclusions = _build_mask_conclusions(mask_summary)
        grid = f'''<div class="stats-grid">
  <div class="stat-item"><span>Total pixels</span><span class="stat-value">{mask_summary['total_pixels']:,}</span></div>
  <div class="stat-item"><span>Water</span><span class="stat-value">{mask_summary['clear_water_percent']:.1f}%</span></div>
  <div class="stat-item"><span>Cloud</span><span class="stat-value">{mask_summary['cloud_percent']:.1f}%</span></div>
  <div class="stat-item"><span>Saturated</span><span class="stat-value">{mask_summary['saturated_percent']:.1f}%</span></div>
  <div class="stat-item"><span>Land</span><span class="stat-value">{mask_summary['land_percent']:.1f}%</span></div>
  <div class="stat-item"><span>Valid (non-cloud)</span><span class="stat-value">{mask_summary['valid_percent']:.1f}%</span></div>
</div>'''
        items = "\n".join([f'<div class="conclusion {cls}">{msg}</div>' for cls, msg in conclusions])
        return f'<div class="stats-panel"><h4>📊 Pixel Classification Statistics</h4>{grid}{items}</div>'

    if page_key == "bgc" and bgc_stats:
        conclusions = _build_bgc_conclusions(bgc_stats)
        grid_items = []
        for ac_name, ac_vars in bgc_stats.items():
            for var, s in ac_vars.items():
                unit = "mg m⁻³" if 'chlor' in var.lower() else "g m⁻³"
                grid_items.append(f'<div class="stat-item"><span>{var} ({ac_name.upper()}) mean ({unit})</span><span class="stat-value">{s["mean"]:.3f}</span></div>')
        grid = "\n".join(grid_items)
        items = "\n".join([f'<div class="conclusion {cls}">{msg}</div>' for cls, msg in conclusions])
        return f'<div class="stats-panel"><h4>📊 BGC Statistics & Conclusions</h4><div class="stats-grid">{grid}</div>{items}</div>'

    if page_key == "iop" and iop_info:
        items = []
        for ac_name, info in iop_info.items():
            groups = info.get('groups', [])
            bands = info.get('bands', 0)
            items.append(f'<div class="conclusion"><b>{ac_name.upper()} IOP groups:</b> {", ".join(groups)}</div>')
            items.append(f'<div class="conclusion"><b>{ac_name.upper()} wavelengths per group:</b> {bands}</div>')
        items.append('<div class="conclusion">aph shows chlorophyll absorption peaks near 440 and 675 nm; adg decreases exponentially; bbp is relatively flat.</div>')
        return f'<div class="stats-panel"><h4>📊 IOP Statistics</h4>{"".join(items)}</div>'

    if page_key.startswith("indices_"):
        ac_name = page_key.split("_", 1)[1].upper()
        return f'<div class="stats-panel"><h4>📊 Derived Products — {ac_name}</h4>\n<div class="conclusion"><b>NDCI:</b> Chlorophyll proxy (-0.3 to 0.6). Positive values indicate higher chlorophyll.</div>\n<div class="conclusion"><b>FAI:</b> Floating algae proxy (-0.02 to 0.02). Positive values may indicate surface scum or slicks.</div>\n<div class="conclusion"><b>AOD:</b> Aerosol optical depth at 560 nm. Low values (&lt;0.1) indicate clear atmospheric conditions.</div>\n</div>'

    if page_key.startswith("aux_"):
        ac_name = page_key.split("_", 1)[1].upper()
        return f'<div class="stats-panel"><h4>📊 AUX Products — {ac_name}</h4>\n<div class="conclusion"><b>Solar Zenith:</b> Angle between sun and vertical. ~0° = overhead, 90° = horizon.</div>\n<div class="conclusion"><b>Sensor Zenith:</b> Satellite look angle. Lower values (~0-30°) indicate near-nadir viewing.</div>\n<div class="conclusion"><b>Relative Azimuth:</b> Difference between sun and sensor azimuth. ~0° or 180° = principal plane.</div>\n<div class="conclusion"><b>Pixel Flags:</b> Quality and classification flags per pixel.</div>\n</div>'

    if page_key == "comparison":
        return '<div class="stats-panel"><h4>📊 Comparison Notes</h4>\n<div class="conclusion">L2A RRS should be <em>substantially lower</em> than L1C rhot in NIR (~800 nm) if atmospheric correction succeeded. Large positive differences in the difference map indicate incomplete correction.</div>\n</div>'

    return ""


def _build_download_links(page_key, outdir, base=""):
    """Detect CSV data files for a page and return a download bar HTML."""
    csv_map = {
        "l1c": [
            ("spectral_analysis/rhot_spectrum_mean.csv", "📥 Mean Spectrum (CSV)"),
            ("spectral_analysis/rhot_spectrum_std.csv", "📥 Std Dev (CSV)"),
            ("spectral_analysis/rhot_sample.csv", "📥 Sample Pixels (CSV)"),
        ],
        "l2a_rrs": [
            ("spectral_analysis/Rrs_spectrum_mean.csv", "📥 Mean Spectrum (CSV)"),
            ("spectral_analysis/Rrs_spectrum_std.csv", "📥 Std Dev (CSV)"),
            ("spectral_analysis/Rrs_sample.csv", "📥 Sample Pixels (CSV)"),
        ],
        "l2a_rhos": [
            ("spectral_analysis/rhos_spectrum_mean.csv", "📥 Mean Spectrum (CSV)"),
            ("spectral_analysis/rhos_spectrum_std.csv", "📥 Std Dev (CSV)"),
            ("spectral_analysis/rhos_sample.csv", "📥 Sample Pixels (CSV)"),
        ],
        "masks": [
            ("masks/mask_summary.csv", "📥 Mask Summary (CSV)"),
        ],
        "comparison": [
            ("comparison/comparison_spectra.csv", "📥 Comparison Spectra (CSV)"),
        ],
        "bgc": [
            ("bgc_products/bgc_stats.csv", "📥 BGC Stats (CSV)"),
            ("bgc_products/bgc_scatter.csv", "📥 Chl vs TSM (CSV)"),
        ],
        "iop": [
            ("iop_products/ocsmart/adg_spectrum.csv", "📥 ADG Spectrum (CSV)"),
            ("iop_products/ocsmart/apg_spectrum.csv", "📥 APG Spectrum (CSV)"),
            ("iop_products/ocsmart/aph_spectrum.csv", "📥 APH Spectrum (CSV)"),
            ("iop_products/ocsmart/bbp_spectrum.csv", "📥 BBP Spectrum (CSV)"),
            ("iop_products/ocsmart/bp_spectrum.csv", "📥 BP Spectrum (CSV)"),
        ],
        "indices": [
        ],
    }

    # Resolve page key to lookup key
    lookup_key = None
    if page_key == "l1c":
        lookup_key = "l1c"
    elif page_key.startswith("l2a_"):
        parts = page_key.split("_")
        if len(parts) >= 2:
            lookup_key = f"l2a_{parts[1].lower()}"
    elif page_key.startswith(("bgc_", "iop_")):                      # per AC method: bgc_<ac>..., iop_<ac>...
        group, ac = page_key.split("_")[:2]
        lookup_key = f"{group}_{ac}"
        csv_map[lookup_key] = [(p.replace("/ocsmart/", f"/{ac}/") if group == "iop" else p.replace("bgc_products/", f"bgc_products/{ac}/"), label)
                               for p, label in csv_map[group]]
    elif page_key.startswith("comparison_"):
        lookup_key = "comparison"
    elif page_key in csv_map:
        lookup_key = page_key

    if not lookup_key or lookup_key not in csv_map:
        return ""

    links = []
    for rel_path, label in csv_map[lookup_key]:
        full_path = outdir / rel_path
        if full_path.exists():
            href = base + rel_path
            links.append(f'<a href="{href}" download class="dl-link">{label}</a>')

    if not links:
        return ""

    return '<div class="download-bar">' + " ".join(links) + "</div>"


# ── Section builder ──────────────────────────────────────────────────────────

def _build_figures_section(page_key, outdir, figures_list, base=""):
    """Build the figure grid for a product page.

    Returns (html_string, has_charts) where has_charts is True if any
    interactive Plotly charts were embedded.
    """
    if not figures_list:
        return "", False

    existing = [(outdir / f).exists() for f, _ in figures_list]
    if not any(existing):
        return "", False

    # Determine grid class
    layout_types = [layout for (_, layout), ex in zip(figures_list, existing) if ex]
    if "wide" in layout_types and len([l for l in layout_types if l == "wide"]) == len(layout_types):
        grid_class = "wide"
    elif all(l == "pair" for l in layout_types):
        grid_class = "pair"
    elif all(l == "triple" for l in layout_types) and len(layout_types) == 3:
        grid_class = "triple"
    else:
        grid_class = "auto"

    has_charts = False
    figures_html = ""
    for (fname, layout), ex in zip(figures_list, existing):
        if not ex:
            continue
        title, desc = get_caption(fname)
        safe_id = fname.replace(".", "-").replace("/", "-")

        # Check for interactive chart snippet (always at root outdir)
        chart_file = Path(fname).with_suffix("").name + "_chart.html"
        chart_rel = str(Path(fname).parent / chart_file) if str(Path(fname).parent) != "." else chart_file
        chart_path = outdir / chart_rel

        # Path used in HTML attributes (prefix with base for subdirs)
        html_path = base + fname

        if chart_path.exists():
            has_charts = True
            chart_snippet = chart_path.read_text()
            figures_html += f'''<figure id="fig-{safe_id}" class="chart-figure" onclick="toggleCaption(this, event)">
{chart_snippet}
<figcaption>{title}</figcaption>
<div class="caption-text">{desc}</div>
<div class="caption-toggle" onclick="toggleCaption(this.parentElement, event)">ℹ️ About this figure</div>
</figure>
'''
        else:
            figures_html += f'''<figure id="fig-{safe_id}" onclick="toggleCaption(this, event)">
<img src="{html_path}" alt="{title}" loading="lazy">
<figcaption>{title}</figcaption>
<div class="caption-text">{desc}</div>
<div class="caption-toggle" onclick="toggleCaption(this.parentElement, event)">ℹ️ About this figure</div>
</figure>
'''

    return f'<div class="group-grid {grid_class}">\n{figures_html}</div>', has_charts


# ── Page definitions builder ─────────────────────────────────────────────────

def _has_any_figure(outdir, figures_list):
    """Return True if at least one figure file exists."""
    if not figures_list:
        return False
    return any((outdir / f).exists() for f, _ in figures_list)


def _build_page_registry(outdir, stats, bgc_stats, iop_info, ac_registry, ac_comparison=None, explorer=False, products=None):
    """Dynamically build page registry from discovered products and existing files.
    
    NEW: Every product gets TWO pages: Variables (figures + var list) and Metadata (attrs).
    
    Returns (pages_dict, nav_tree) where:
      pages_dict: {page_key: {"title": ..., "figures": [...], "page_type": "variables|metadata", "product_key": ...}}
      nav_tree: list for sidebar builder
    """
    pages = {}
    nav_tree = []
    ac_comparison = ac_comparison or {}
    
    # ── 1. Overview (always present) ────────────────────────────────────────
    nav_tree.append({
        "id": "index",
        "title": "Capture Overview",
        "icon": "📊",
        "href": "index.html",
        "children": [],
    })
    
    def _add_product_pages(base_key, title, product_key, figures, subdir="", stats_key=None):
        """Register Variables + Metadata pages for a single product."""
        var_key = f"{base_key}_variables"
        meta_key = f"{base_key}_metadata"
        
        # Variables page (figures + variable listing)
        pages[var_key] = {
            "title": title,
            "icon": "📊",
            "description": f"{title} — figures and variable listing",
            "figures": figures,
            "stats_key": stats_key,
            "page_type": "variables",
            "product_key": product_key,
            "subdir": subdir,
            "filename": f"{base_key}_variables.html",
        }
        
        # Metadata page (NetCDF global attributes only)
        pages[meta_key] = {
            "title": f"{title} Metadata",
            "icon": "📋",
            "description": f"{title} — NetCDF global attributes",
            "figures": [],
            "stats_key": None,
            "page_type": "metadata",
            "product_key": product_key,
            "subdir": subdir,
            "filename": f"{base_key}_metadata.html",
        }
        
        return var_key, meta_key
    
    # ── 2. Level 1 section (L1A→L1C) ────────────────────────────────────────
    l1_level_children = []
    
    for level in ("L1A", "L1B", "L1C"):
        level_lower = level.lower()
        has_product = products and products.get(level)
        
        if has_product:
            # Determine figures: L1C has figures, L1A/B do not
            figures = []
            if level == "L1C" and "L1C" in stats:
                figures = [
                    ("spectral_analysis/rhot_rgb_natural.png", "auto"),
                    ("spectral_analysis/rhot_rgb_coastal.png", "auto"),
                    ("spectral_analysis/rhot_spectrum_mean.png", "auto"),
                    ("spectral_analysis/rhot_sample.png", "auto"),
                ]
            
            var_key, meta_key = _add_product_pages(
                base_key=level_lower,
                title=f"Level {level[1:]}",
                product_key=level_lower,
                figures=figures,
                stats_key="L1C" if level == "L1C" else None,
            )
            
            level_nav_children = [
                {
                    "id": var_key,
                    "title": "Variables",
                    "icon": "📊",
                    "href": f"{level_lower}_variables.html",
                },
                {
                    "id": meta_key,
                    "title": "Metadata",
                    "icon": "📋",
                    "href": f"{level_lower}_metadata.html",
                },
            ]
            
            l1_level_children.append({
                "id": f"level_{level_lower}",
                "title": f"Level {level[1:]}",
                "icon": "📄" if level != "L1C" else "🛰️",
                "children": level_nav_children,
                "collapsed": True,
            })
        else:
            # Missing product placeholder in sidebar
            l1_level_children.append({
                "id": f"level_{level_lower}_missing",
                "title": f"Level {level[1:]}",
                "icon": "📄" if level != "L1C" else "🛰️",
                "disabled": True,
                "children": [],
                "collapsed": True,
            })
    
    l1_section = None
    if l1_level_children:
        l1_section = {
            "id": "level_1",
            "title": "Level 1",
            "icon": "📡",
            "children": l1_level_children,
            "collapsed": False,
        }
    
    # ── 3. Per-AC sections (under "Level 2") ────────────────────────────────
    discovered_acs = set()
    for lvl in ("L2A", "L2B"):
        if lvl in ac_registry:
            for qty, acs in ac_registry[lvl].items():
                discovered_acs.update(acs.keys())
    
    ac_sections = []
    for ac_name in sorted(discovered_acs):
        ac_lower = ac_name.lower()
        ac_icon = AC_ICONS.get(ac_lower, "🔬")
        ac_product_children = []
        
        # --- L2A spectral quantities ---
        l2a_product_children = []
        if "L2A" in ac_registry:
            for qty in sorted(ac_registry["L2A"].keys()):
                if qty == "AUX":
                    continue
                if ac_name in ac_registry["L2A"][qty]:
                    ac_info = ac_registry["L2A"][qty][ac_name]
                    prefix = ac_info["prefix"]
                    if prefix is None:
                        continue
                    stats_key = ac_info["stats_key"]
                    product_key = f"l2a_{qty.lower()}_{ac_lower}"
                    qty_figures = [
                        (f"spectral_analysis/{prefix}_rgb_natural.png", "auto"),
                        (f"spectral_analysis/{prefix}_rgb_coastal.png", "auto"),
                        (f"spectral_analysis/{prefix}_spectrum_mean.png", "auto"),
                        (f"spectral_analysis/{prefix}_sample.png", "auto"),
                    ]
                    var_key, meta_key = _add_product_pages(
                        base_key=f"l2a_{qty.lower()}_{ac_lower}",
                        title=f"Level 2A {qty}",
                        product_key=product_key,
                        figures=qty_figures,
                        subdir=ac_lower,
                        stats_key=stats_key,
                    )
                    l2a_product_children.append({
                        "id": f"l2a_{qty.lower()}_{ac_lower}_group",
                        "title": f"Level 2A {qty}",
                        "icon": "",
                        "children": [
                            {"id": var_key, "title": "Variables", "icon": "📊", "href": f"{ac_lower}/l2a_{qty.lower()}_{ac_lower}_variables.html"},
                            {"id": meta_key, "title": "Metadata", "icon": "📋", "href": f"{ac_lower}/l2a_{qty.lower()}_{ac_lower}_metadata.html"},
                        ],
                    })
        
        # --- AUX products ---
        aux_product_children = []
        if "L2A" in ac_registry and "AUX" in ac_registry["L2A"] and ac_name in ac_registry["L2A"]["AUX"]:
            product_key = f"aux_{ac_lower}"
            aux_figures = [
                (f"aux_products/{ac_lower}/solar_zenith_map.png", "auto"),
                (f"aux_products/{ac_lower}/sensor_zenith_map.png", "auto"),
                (f"aux_products/{ac_lower}/relative_azimuth_map.png", "auto"),
                (f"aux_products/{ac_lower}/pixel_flags_map.png", "auto"),
            ]
            var_key, meta_key = _add_product_pages(
                base_key=f"aux_{ac_lower}",
                title="Level 2A AUX",
                product_key=product_key,
                figures=aux_figures,
                subdir=ac_lower,
            )
            aux_product_children.append({
                "id": f"aux_{ac_lower}_group",
                "title": "Level 2A AUX",
                "icon": "",
                "children": [
                    {"id": var_key, "title": "Variables", "icon": "📊", "href": f"{ac_lower}/aux_{ac_lower}_variables.html"},
                    {"id": meta_key, "title": "Metadata", "icon": "📋", "href": f"{ac_lower}/aux_{ac_lower}_metadata.html"},
                ],
            })
        
        # --- Indices & AOD (derived, not a product file — keep as single page) ---
        indices_children = []
        if "L2A" in ac_registry and "RRS" in ac_registry["L2A"] and ac_name in ac_registry["L2A"]["RRS"]:
            page_key = f"indices_{ac_lower}"
            indices_figures = [
                (f"indices/{ac_lower}/aod_map.png", "auto"),
                (f"indices/{ac_lower}/aod_spectrum.png", "auto"),
                (f"indices/{ac_lower}/ndci_map.png", "auto"),
                (f"indices/{ac_lower}/fai_map.png", "auto"),
            ]
            if _has_any_figure(outdir, indices_figures):
                pages[page_key] = {
                    "title": "Indices & AOD",
                    "icon": "🔬",
                    "description": f"Spectral indices and aerosol optical depth from {ac_name.upper()}",
                    "figures": indices_figures,
                    "stats_key": "indices",
                    "page_type": "analysis",
                    "product_key": None,
                    "subdir": ac_lower,
                    "filename": "indices.html",
                }
                indices_children.append({
                    "id": page_key,
                    "title": "Indices & AOD",
                    "icon": "🔬",
                    "href": f"{ac_lower}/indices.html",
                })
        
        # --- L2B BGC ---
        bgc_product_children = []
        if "L2B" in ac_registry and "BGC" in ac_registry["L2B"] and ac_name in ac_registry["L2B"]["BGC"]:
            product_key = f"bgc_{ac_lower}"
            bgc_dir = Path(outdir) / "bgc_products" / ac_lower          # every map this method's analysis made
            bgc_figures = [(f"bgc_products/{ac_lower}/{f.name}", "auto") for f in sorted(bgc_dir.glob("*_map.png"))]
            bgc_figures += [(f"bgc_products/{ac_lower}/bgc_scatter.png", "auto")] if (bgc_dir / "bgc_scatter.png").is_file() else []
            var_key, meta_key = _add_product_pages(
                base_key=f"bgc_{ac_lower}",
                title="Level 2B BGC",
                product_key=product_key,
                figures=bgc_figures,
                subdir=ac_lower,
                stats_key="bgc",
            )
            bgc_product_children.append({
                "id": f"bgc_{ac_lower}_group",
                "title": "Level 2B BGC",
                "icon": "",
                "children": [
                    {"id": var_key, "title": "Variables", "icon": "📊", "href": f"{ac_lower}/bgc_{ac_lower}_variables.html"},
                    {"id": meta_key, "title": "Metadata", "icon": "📋", "href": f"{ac_lower}/bgc_{ac_lower}_metadata.html"},
                ],
            })
        
        # --- L2B IOP ---
        iop_product_children = []
        if "L2B" in ac_registry and "IOP" in ac_registry["L2B"] and ac_name in ac_registry["L2B"]["IOP"]:
            product_key = f"iop_{ac_lower}"
            iop_figures = [
                (f"iop_products/{ac_lower}/aph_map.png", "auto"),
                (f"iop_products/{ac_lower}/adg_map.png", "auto"),
                (f"iop_products/{ac_lower}/bbp_map.png", "auto"),
                (f"iop_products/{ac_lower}/aph_spectrum.png", "auto"),
            ]
            var_key, meta_key = _add_product_pages(
                base_key=f"iop_{ac_lower}",
                title="Level 2B IOP",
                product_key=product_key,
                figures=iop_figures,
                subdir=ac_lower,
                stats_key="iop",
            )
            iop_product_children.append({
                "id": f"iop_{ac_lower}_group",
                "title": "Level 2B IOP",
                "icon": "",
                "children": [
                    {"id": var_key, "title": "Variables", "icon": "📊", "href": f"{ac_lower}/iop_{ac_lower}_variables.html"},
                    {"id": meta_key, "title": "Metadata", "icon": "📋", "href": f"{ac_lower}/iop_{ac_lower}_metadata.html"},
                ],
            })
        
        # --- L1C Comparison (derived analysis, not a product — single page) ---
        comp_children = []
        if "L1C" in stats and (l2a_product_children or aux_product_children or bgc_product_children or iop_product_children):
            first_qty = None
            if "L2A" in ac_registry:
                for qty in sorted(ac_registry["L2A"].keys()):
                    if qty != "AUX" and ac_name in ac_registry["L2A"][qty]:
                        first_qty = qty
                        break
            if first_qty:
                page_key = f"comparison_{ac_lower}"
                comp_figures = [
                    (f"comparison/comparison_rgb_l1c_{ac_lower}.png", "auto"),
                    (f"comparison/comparison_rgb_l2a_{ac_lower}.png", "auto"),
                    (f"comparison/comparison_rgb_diff_{ac_lower}.png", "auto"),
                    (f"comparison/comparison_spectra_{ac_lower}.png", "auto"),
                ]
                if _has_any_figure(outdir, comp_figures):
                    pages[page_key] = {
                        "title": "L1C Comparison",
                        "icon": "⚖️",
                        "description": f"Atmospheric correction assessment for {ac_name.upper()}",
                        "figures": comp_figures,
                        "stats_key": None,
                        "page_type": "analysis",
                        "product_key": None,
                        "subdir": ac_lower,
                        "filename": "comparison.html",
                    }
                    comp_children.append({
                        "id": page_key,
                        "title": "L1C Comparison",
                        "icon": "⚖️",
                        "href": f"{ac_lower}/comparison.html",
                    })
        
        ac_children = l2a_product_children + aux_product_children + indices_children + bgc_product_children + iop_product_children + comp_children
        if ac_children:
            ac_sections.append({
                "id": ac_lower,
                "title": ac_name.upper(),
                "icon": ac_icon,
                "children": ac_children,
                "collapsed": False,
            })
    
    l2_section = None
    if ac_sections:
        l2_section = {
            "id": "level_2",
            "title": "Level 2",
            "icon": "🧪",
            "children": ac_sections,
            "collapsed": False,
        }
    
    # ── 3.5 Cross-AC Comparison section ─────────────────────────────────────
    cross_ac_children = []
    for lvl in ("L2A", "L2B"):
        if lvl not in ac_comparison:
            continue
        for qty, comp_dir in ac_comparison[lvl].items():
            page_key = f"cross_ac_{lvl.lower()}_{qty.lower()}"
            comp_rel = comp_dir.relative_to(outdir) if comp_dir.is_absolute() else comp_dir
            comp_figures = []
            for ac in sorted(ac_registry.get(lvl, {}).get(qty, {}).keys()):
                rgb_file = comp_rel / f"{ac}_rgb.png"
                if (outdir / rgb_file).exists():
                    comp_figures.append((str(rgb_file), "auto"))
            spec_file = comp_rel / "comparison_spectra.png"
            if (outdir / spec_file).exists():
                comp_figures.append((str(spec_file), "auto"))
            diff_file = comp_rel / "ac_difference.png"
            if (outdir / diff_file).exists():
                comp_figures.append((str(diff_file), "auto"))
            
            if comp_figures:
                ac_names = list(ac_registry[lvl][qty].keys())
                ac_names_str = " vs ".join(a.upper() for a in ac_names)
                pages[page_key] = {
                    "title": f"{lvl} {qty} Comparison",
                    "icon": "🔀",
                    "description": f"Cross-AC comparison: {ac_names_str}",
                    "figures": comp_figures,
                    "stats_key": None,
                    "page_type": "analysis",
                    "product_key": None,
                    "subdir": "",
                    "filename": f"{page_key}.html",
                }
                cross_ac_children.append({
                    "id": page_key,
                    "title": f"{lvl} {qty} Comparison",
                    "icon": "🔀",
                    "href": f"{page_key}.html",
                })
    
    cross_ac_section = None
    if cross_ac_children:
        cross_ac_section = {
            "id": "cross_ac",
            "title": "Cross-AC Comparison",
            "icon": "🔀",
            "children": cross_ac_children,
            "collapsed": False,
        }
    
    # ── 4. Capture Analysis section ─────────────────────────────────────────
    capture_children = []
    
    # Masks (analysis page, not a product file)
    mask_figures = [
        ("masks/mask_rgb.png", "auto"),
        ("masks/mask_overlay.png", "auto"),
        ("masks/cloud_mask.png", "auto"),
        ("masks/saturated_mask.png", "auto"),
        ("masks/land_mask.png", "auto"),
        ("masks/mask_pie.png", "auto"),
        ("masks/mask_spectra.png", "auto"),
    ]
    # Quality & Masks page — combines pixel mask figures + per-product QC flags
    pages["quality"] = {
        "title": "Quality & Masks",
        "icon": "🎭",
        "description": "Pixel classification maps and per-product quality control flag summaries",
        "figures": mask_figures if _has_any_figure(outdir, mask_figures) else [],
        "stats_key": "mask",
        "page_type": "quality",
        "product_key": None,
        "subdir": "",
        "filename": "quality.html",
    }
    capture_children.append({
        "id": "quality",
        "title": "Quality & Masks",
        "icon": "🎭",
        "href": "quality.html",
    })
    
    # Geometry page (always registered; content built from capture meta)
    pages["geometry"] = {
        "title": "Viewing Geometry",
        "icon": "🌐",
        "description": "Capture viewing geometry and illumination conditions",
        "figures": [],
        "stats_key": None,
        "page_type": "geometry",
        "product_key": None,
        "subdir": "",
        "filename": "geometry.html",
    }
    capture_children.append({"id": "geometry", "title": "Viewing Geometry", "icon": "🌐", "href": "geometry.html"})
    capture_children.append({"id": "provenance", "title": "Processing Provenance", "icon": "📋", "href": "provenance.html"})
    capture_children.append({"id": "metadata", "title": "Capture Metadata", "icon": "📋", "href": "metadata.html"})
    
    capture_section = None
    if capture_children:
        capture_section = {
            "id": "capture",
            "title": "Capture Analysis",
            "icon": "🌍",
            "children": capture_children,
            "collapsed": False,
        }
    
    downloads_section = None
    if products:
        downloads_section = {
            "id": "downloads", "title": "Data Downloads", "icon": "📦",
            "href": "downloads.html", "children": [],
        }
    
    explorer_section = None
    if explorer:
        explorer_section = {
            "id": "explorer", "title": "Data Explorer", "icon": "🧪",
            "href": "explorer.html", "children": [],
        }
    
    info_section = {
        "id": "info", "title": "Information", "icon": "ℹ️",
        "href": "info.html", "children": [],
    }
    
    citation_section = {
        "id": "citation", "title": "Cite", "icon": "📚",
        "href": "citation.html", "children": [],
    }
    
    contact_section = {
        "id": "contact", "title": "Contact", "icon": "📧",
        "href": "contact.html", "children": [],
    }
    
    # Assemble nav_tree: Overview, Downloads, Capture Analysis, Level 1, Level 2, Cross-AC, Explorer, Info, Cite, Contact
    for section in (downloads_section, capture_section, l1_section, l2_section, cross_ac_section, explorer_section, info_section, citation_section, contact_section):
        if section:
            nav_tree.append(section)
    
    return pages, nav_tree


# ── Downloads page builder ──────────────────────────────────────────────────

PRODUCT_INFO = {
    "L1A": {
        "title": "Level-1A (Raw Sensor Counts)",
        "description": "Raw digital numbers from the HYPSO-2 sensor. <strong style='color:var(--accent);'>⚠ Legacy format</strong> — this file was not generated by the current hypso-package pipeline; it is the original raw input provided for this capture.",
        "variables": "dn_[wavelength] — raw sensor counts",
        "level": "L1A",
    },
    "L1B": {
        "title": "Level-1B (Calibrated Radiance)",
        "description": "Radiometrically calibrated radiance, usually georeferenced. Sensor counts converted to physical radiance units using calibration matrices.",
        "variables": "Lt_[wavelength] — top-of-atmosphere radiance",
        "level": "L1B",
    },
    "L1C": {
        "title": "Level-1D (Top-of-Atmosphere Reflectance)",
        "description": "Top-of-atmosphere spectral reflectance from georeferenced radiance. Observed sensor radiance without atmospheric correction. The starting point for all downstream processing.",
        "variables": "rhot_[wavelength] — top-of-atmosphere reflectance",
        "level": "L1C",
    },
    "L2A_RRS": {
        "title": "Level-2A Remote Sensing Reflectance (RRS)",
        "description": "Atmospherically corrected water-leaving remote sensing reflectance. Primary ocean-color product for bio-optical algorithms. Units: sr⁻¹.",
        "variables": "Rrs_[wavelength] — remote sensing reflectance (sr⁻¹)",
        "level": "L2A",
    },
    "L2A_RHOS": {
        "title": "Level-2A Surface Reflectance (RHOS)",
        "description": "Atmospherically corrected surface reflectance. Includes both water and land contributions normalized to a flat surface.",
        "variables": "rhos_[wavelength] — surface reflectance (dimensionless)",
        "level": "L2A",
    },
    "L2A_AUX": {
        "title": "Level-2A Auxiliary Data",
        "description": "Per-pixel geometry and quality flags. Essential for interpreting product quality and reprocessing with different geometry settings.",
        "variables": "solar_zenith, sensor_zenith, relative_azimuth, pixel_flags, solar_azimuth, sensor_azimuth",
        "level": "L2A",
    },
    "L2B_BGC": {
        "title": "Level-2B Bio-Geo-Chemical Products",
        "description": "Derived ocean bio-optical parameters computed from L2A RRS using empirical or semi-analytical algorithms.",
        "variables": "chlor_a_oci, chlor_a_yoc, tsm_yoc — chlorophyll and total suspended matter",
        "level": "L2B",
    },
    "L2B_IOP": {
        "title": "Level-2B Inherent Optical Properties",
        "description": "Water inherent optical properties decomposed from RRS. Describes the optical characteristics of the water itself.",
        "variables": "aph, adg, bbp, apg, bp — absorption and backscattering coefficients",
        "level": "L2B",
    },
    "L2B_LANDVI": {
        "title": "Level-2B Land Vegetation Indices",
        "description": "Vegetation indices from the surface reflectance of a land correction (SREM, Bilal et al. 2019).",
        "variables": "ndvi, evi, savi: blue 450-510 nm, red 640-670 nm, near infrared 775-790 nm",
        "level": "L2B",
    },
}


def _human_size(num_bytes):
    if num_bytes is None:
        return "Unknown"
    for unit in ("B", "KB", "MB", "GB"):
        if abs(num_bytes) < 1024.0:
            return f"{num_bytes:.1f} {unit}"
        num_bytes /= 1024.0
    return f"{num_bytes:.1f} TB"


def _build_downloads_body(products, outdir, base="", granule_name="", tle_path=None):
    """Build the HTML body for the downloads page (accordion list style)."""
    outdir = Path(outdir)
    sections_html = []
    acc_idx = [0]  # mutable counter for unique IDs
    
    def _accordion(badge_class, badge_text, title, ac, desc, variables, download_link, size, filename="", legacy=False):
        i = acc_idx[0]
        acc_idx[0] += 1
        ac_tag = f'<span class="dl-list-ac">{ac}</span>' if ac else ""
        legacy_tag = '<span class="dl-badge legacy">LEGACY</span>' if legacy else ""
        vars_html = f'<div class="dl-list-vars"><b>Variables:</b> <code>{variables}</code></div>' if variables else ""
        fname_html = f'<div class="dl-list-filename"><b>File:</b> <code>{filename}</code></div>' if filename else ""
        return f'''<div class="dl-acc">
    <button class="dl-acc-btn" onclick="this.classList.toggle('open');this.nextElementSibling.classList.toggle('open')">
        <span class="dl-badge {badge_class}">{badge_text}</span>
        <span class="dl-list-title">{title}</span>
        {legacy_tag}
        {ac_tag}
        <span class="dl-list-size">{size}</span>
        <span class="dl-acc-arrow">▸</span>
    </button>
    <div class="dl-acc-panel">
        <div class="dl-acc-body">
            <p>{desc}</p>
            {vars_html}
            {fname_html}
            <a href="{download_link}" download class="dl-btn">⬇ Download</a>
        </div>
    </div>
</div>'''
    
    # ── Section 1: Source Data Products ─────────────────────────────────────
    src_items = []
    
    # L1 products: show all levels, with placeholder for missing ones
    for l1_level in ("L1A", "L1B", "L1C"):
        info = PRODUCT_INFO.get(l1_level, {"title": f"Level-{l1_level}", "description": "", "variables": "", "level": l1_level})
        if products.get(l1_level):
            p = products[l1_level]["path"]
            rel = f"data/{p.name}"
            size = _human_size(p.stat().st_size if p.exists() else None)
            is_legacy = (l1_level == "L1A")
            src_items.append(_accordion("l1", info["level"], info["title"], "", info["description"], info["variables"], rel, size, filename=p.name, legacy=is_legacy))
        else:
            # Placeholder for missing L1 product
            src_items.append(f'''<div class="dl-acc dl-acc-placeholder">
    <button class="dl-acc-btn" disabled style="opacity:0.6;cursor:not-allowed;">
        <span class="dl-badge l1">{l1_level}</span>
        <span class="dl-list-title">{info["title"]}</span>
        <span class="dl-list-size">Not available</span>
    </button>
</div>''')
    
    for qty in ("RRS", "RHOS", "AUX"):
        if qty not in products.get("L2A", {}):
            continue
        for ac_name in sorted(products["L2A"][qty].keys()):
            prod = products["L2A"][qty][ac_name]
            key = f"L2A_{qty}"
            info = PRODUCT_INFO.get(key, {"title": f"L2A {qty}", "description": "", "variables": "", "level": "L2A"})
            p = prod["path"]
            rel = f"data/{p.name}"
            size = _human_size(p.stat().st_size if p.exists() else None)
            src_items.append(_accordion("l2", info["level"], info["title"], ac_name.upper(), info["description"], info["variables"], rel, size, filename=p.name))
    
    for qty in ("BGC", "IOP", "LANDVI"):
        if qty not in products.get("L2B", {}):
            continue
        for ac_name in sorted(products["L2B"][qty].keys()):
            prod = products["L2B"][qty][ac_name]
            key = f"L2B_{qty}"
            info = PRODUCT_INFO.get(key, {"title": f"L2B {qty}", "description": "", "variables": "", "level": "L2B"})
            p = prod["path"]
            rel = f"data/{p.name}"
            size = _human_size(p.stat().st_size if p.exists() else None)
            src_items.append(_accordion("l2b", info["level"], info["title"], ac_name.upper(), info["description"], info["variables"], rel, size, filename=p.name))
    
    if src_items:
        sections_html.append(f'''<div class="dl-section">
    <h2>📦 Source Data Products</h2>
    <p class="dl-intro">NetCDF files produced by the HYPSO-2 processing chain. Click any item to expand details.</p>
    <div class="dl-list">{''.join(src_items)}</div>
</div>''')
    
    # ── Section 2: Footprint Exports ────────────────────────────────────────
    fp_items = []
    safe_name = granule_name.replace(" ", "_").replace("/", "_") if granule_name else "footprint"
    fp_formats = [
        (f"{safe_name}.geojson", "GeoJSON", "Standard web mapping format. Works with most GIS tools and web maps."),
        (f"{safe_name}.shp", "Shapefile", "ESRI shapefile format. Includes .shp, .shx, and .dbf files."),
        (f"{safe_name}.wkt", "WKT", "Well-Known Text. Human-readable geometry string."),
    ]
    for fname, label, desc in fp_formats:
        fpath = outdir / fname
        if fpath.exists():
            size = _human_size(fpath.stat().st_size)
            fp_items.append(_accordion("vector", "VECTOR", label, "", desc, "", fname, size, filename=fname))
    
    if fp_items:
        sections_html.append(f'''<div class="dl-section">
    <h2>🗺️ Footprint Exports</h2>
    <p class="dl-intro">Capture boundary polygon in multiple vector formats for GIS or mapping applications.</p>
    <div class="dl-list">{''.join(fp_items)}</div>
</div>''')
    
    # ── Section 3: Analysis Outputs ─────────────────────────────────────────
    aux_items = []
    masks_csv = outdir / "masks" / "mask_summary.csv"
    if masks_csv.exists():
        size = _human_size(masks_csv.stat().st_size)
        aux_items.append(_accordion("csv", "CSV", "Mask Summary", "", "Pixel counts and percentages per mask type (cloud, land, shadow, valid).", "", "masks/mask_summary.csv", size, filename="mask_summary.csv"))
    
    if aux_items:
        sections_html.append(f'''<div class="dl-section">
    <h2>📊 Analysis Outputs</h2>
    <p class="dl-intro">Tabular data and summaries generated during analysis.</p>
    <div class="dl-list">{''.join(aux_items)}</div>
</div>''')
    
    # ── Section 4: TLE ──────────────────────────────────────────────────────
    if tle_path and Path(tle_path).exists():
        tle_size = _human_size(Path(tle_path).stat().st_size)
        tle_filename = Path(tle_path).name
        sections_html.append(f'''<div class="dl-section">
    <h2>🛰️ Two-Line Element (TLE)</h2>
    <p class="dl-intro">Historical orbital elements from celestrak.org for the capture epoch.</p>
    <div class="dl-list">{_accordion("tle", "TEXT", "TLE", "", "Two-line element set from celestrak.org for the capture time.", "", tle_filename, tle_size)}</div>
</div>''')
    
    if not sections_html:
        return '<div class="stats-panel"><h4>ℹ️ No Products Found</h4><div class="conclusion">No data products were discovered for this capture.</div></div>'
    
    return "\n".join(sections_html)


# ── Metadata helpers ────────────────────────────────────────────────────────

def _format_metadata_value(val):
    """Format a single metadata value for HTML display."""
    val_str = str(val).replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    if isinstance(val, str) and len(val) > 120:
        preview = val_str[:120] + "..."
        return f"""<div style="font-family:monospace;font-size:0.85em;">{preview}</div>
<details style="margin-top:4px;">
<summary style="cursor:pointer;font-size:0.8em;color:var(--accent);">Show full value</summary>
<div style="margin-top:6px;padding:8px;background:var(--code-bg);border-radius:4px;max-height:300px;overflow:auto;">
<pre style="margin:0;font-size:0.8em;white-space:pre-wrap;word-break:break-word;">{val_str}</pre>
</div>
</details>"""
    return val_str


def _build_image_card(src, title, description="", size="medium", badge="", badge_class="", is_iframe=False):
    """Build a single image card for figure galleries.
    
    Parameters
    ----------
    src : str
        Image src path or iframe src path.
    title : str
        Card title (shown in caption).
    description : str
        Optional description line.
    size : str
        "wide", "medium", or "small".
    badge : str
        Optional badge text (e.g. "L2A").
    badge_class : str
        CSS class for badge color (l1, l2a, l2b, legacy).
    is_iframe : bool
        If True, render an <iframe> instead of <img>.
    """
    media = f'<iframe src="{src}" loading="lazy"></iframe>' if is_iframe else f'<img src="{src}" alt="{title}" loading="lazy">'
    badge_html = f'<span class="card-badge {badge_class}">{badge}</span>' if badge else ""
    desc_html = f'<p class="card-desc">{description}</p>' if description else ""
    return f'''<div class="image-card {size}" onclick="openLightbox(this)">
<div class="card-media">{media}</div>
<div class="card-caption">
<p class="card-title">{title}{badge_html}</p>
{desc_html}
</div>
</div>'''

def _build_image_card_grid(cards_html, size="medium"):
    """Wrap a list of image card HTML strings into a grid."""
    if not cards_html:
        return ""
    return f'<div class="image-card-grid {size}">\n{ "".join(cards_html) }</div>\n'

def _build_stat_card(label, value, icon=""):
    """Build a single stat card for the stats row."""
    icon_html = f'<span class="emoji">{icon}</span> ' if icon else ""
    return f'''<div class="stat-card">
<span class="stat-value">{value}</span>
<span class="stat-label">{icon_html}{label}</span>
</div>'''

def _build_stats_row(cards):
    """Build a row of stat cards."""
    if not cards:
        return ""
    return f'<div class="stat-row">\n{ "".join(cards) }</div>\n'

def _build_product_stats_row(page_key, product_metadata, product_key, meta):
    """Build a stats row for a product page from NetCDF metadata or capture meta."""
    attrs = product_metadata.get(product_key, {}) if product_key else {}
    cards = []
    
    # Dimensions — try product metadata first, then capture meta
    dims = attrs.get('dimensions', '')
    lines = attrs.get('lines') or meta.get('lines') or meta.get('lines_raw')
    samples = attrs.get('samples') or meta.get('samples') or meta.get('samples_raw')
    bands = attrs.get('bands') or meta.get('bands') or meta.get('bands_raw')
    
    if lines and samples:
        cards.append(_build_stat_card("Pixels", f"{int(lines):,}×{int(samples):,}", "📐"))
    if bands:
        cards.append(_build_stat_card("Bands", str(int(bands)), "🎨"))
    
    # Wavelength range
    wls = attrs.get('wavelengths', []) or meta.get('wavelengths', [])
    if isinstance(wls, (list, tuple)) and len(wls) >= 2:
        cards.append(_build_stat_card("λ Range", f"{wls[0]:.0f}–{wls[-1]:.0f} nm", "🔬"))
    
    # AC info for L2+
    if page_key.startswith("l2a_") or page_key.startswith("l2b_") or page_key.startswith("bgc_") or page_key.startswith("iop_"):
        ac_name = attrs.get('ac_name', '') or attrs.get('atmospheric_correction', '')
        if not ac_name and product_key:
            parts = product_key.split('_')
            if len(parts) >= 3:
                ac_name = parts[-1].upper()
        if ac_name:
            cards.append(_build_stat_card("AC", ac_name.upper(), "🧪"))
        
        ac_version = ''
        if meta and 'ac_versions' in meta:
            ac_version = meta['ac_versions'].get(ac_name.upper(), '')
        if not ac_version and attrs.get('ac_version'):
            ac_version = attrs['ac_version']
        if ac_version:
            cards.append(_build_stat_card("Version", ac_version, "🔖"))
    
    # Generic capture geometry (available for most products)
    area = meta.get('area')
    if area is not None:
        cards.append(_build_stat_card("Area", f"{area:.1f} km²", "🗺️"))
    
    gsd = meta.get('gsd_along') or meta.get('gsd')
    if gsd is not None:
        cards.append(_build_stat_card("GSD", f"{gsd:.0f} m", "📏"))
    
    sza = meta.get('solar_zenith_angle')
    if sza is not None:
        cards.append(_build_stat_card("S. Zenith", f"{sza:.1f}°", "☀️"))
    
    # File size from capture metadata for L1
    if page_key.startswith("l1"):
        size_mb = meta.get('l1a_size_mb') if page_key == "l1a" else meta.get(f"{page_key}_size_mb", 0)
        if size_mb:
            cards.append(_build_stat_card("Size", f"{size_mb:.1f} MB", "💾"))
    
    return _build_stats_row(cards)


def _resolve_location_name(meta, granule_name="", cache_path=None):
    """Reverse-geocode capture lat/lon to a human-readable location.

    Uses BigDataCloud (primary) and Nominatim (fallback) with local JSON caching.
    Falls back to location_description or granule_name if offline or lookup fails.
    """
    lat = meta.get('target_latitude', meta.get('latitude', 0))
    lon = meta.get('target_longitude', meta.get('longitude', 0))
    raw = meta.get('location_description', granule_name) or granule_name

    # Trivial cases
    if not lat or not lon:
        return _prettify_location(raw)

    # Normalize cache path
    if cache_path is None:
        cache_path = Path.home() / ".cache" / "hypso2_analysis" / "location_cache.json"
    cache_path = Path(cache_path)
    cache_path.parent.mkdir(parents=True, exist_ok=True)

    # Load cache
    cache = {}
    if cache_path.exists():
        try:
            with open(cache_path) as fh:
                cache = _json.load(fh)
        except Exception:
            cache = {}

    cache_key = f"{lat:.5f},{lon:.5f}"
    if cache_key in cache:
        return cache[cache_key]

    result = _prettify_location(raw)

    # Try BigDataCloud reverse geocoding (free, no key)
    try:
        params = {"latitude": lat, "longitude": lon, "localityLanguage": "en"}
        req = Request(
            f"https://api.bigdatacloud.net/data/reverse-geocode-client?{urlencode(params)}",
            headers={"User-Agent": "HYPSO2-Report/1.0"},
        )
        with urlopen(req, timeout=5) as resp:
            data = _json.load(resp)
        locality = data.get("locality", "")
        city = data.get("city", "")
        state = data.get("principalSubdivision", "")
        country = data.get("countryName", "")
        place = locality or city or data.get("subLocality", "")
        parts = [p for p in (place, state, country) if p]
        if parts:
            result = ", ".join(parts)
    except Exception:
        # Fallback to Nominatim
        try:
            params = {"lat": lat, "lon": lon, "format": "json", "zoom": 10, "accept-language": "en"}
            req = Request(
                f"https://nominatim.openstreetmap.org/reverse?{urlencode(params)}",
                headers={"User-Agent": "HYPSO2-Report/1.0 (cameron@hypso.space)"},
            )
            with urlopen(req, timeout=5) as resp:
                data = _json.load(resp)
            addr = data.get("address", {})
            city = addr.get("city") or addr.get("town") or addr.get("village") or addr.get("county", "")
            state = addr.get("state", "")
            country = addr.get("country", "")
            parts = [p for p in (city, state, country) if p]
            if parts:
                result = ", ".join(parts)
        except Exception:
            pass

    # Save to cache
    cache[cache_key] = result
    try:
        with open(cache_path, "w") as fh:
            _json.dump(cache, fh, indent=2)
    except Exception:
        pass

    return result


def _prettify_location(raw):
    """Convert machine names like 'koreanCalValES27' into readable text."""
    if not raw:
        return ""

    # Known HYPSO-2 cal/val site overrides
    known = {
        "koreanCalValES27": "East Sea, South Korea",
    }
    if raw in known:
        return known[raw]

    # Split camelCase / PascalCase into words
    import re
    # Insert space before capital letters (except start)
    s = re.sub(r'(?<!^)(?=[A-Z])', ' ', raw)
    # Remove common suffixes
    s = re.sub(r'\s*Cal\s*Val\s*', ' ', s, flags=re.IGNORECASE).strip()
    s = re.sub(r'\s+', ' ', s)
    return s

def _tle_epoch_to_datetime(line1):
    """Parse TLE epoch (year + day-of-year) to UTC datetime."""
    try:
        year = int(line1[18:20])
        doy = float(line1[20:32])
        from datetime import datetime, timedelta, timezone
        if year < 57:
            year += 2000
        else:
            year += 1900
        base = datetime(year, 1, 1, 0, 0, 0, tzinfo=timezone.utc)
        return base + timedelta(days=doy - 1)
    except Exception:
        return None


def _propagate_tle_to_capture(tle_text, capture_timestamp):
    """Propagate TLE to capture epoch and return lat/lon/alt/velocity.

    Parameters
    ----------
    tle_text : str
        Two-line element set (line1\nline2).
    capture_timestamp : str, int, float, or datetime
        Capture epoch.

    Returns
    -------
    dict or None
        {"lat": ..., "lon": ..., "alt_km": ..., "velocity_km_s": ...}
        None if sgp4 unavailable or propagation fails.
    """
    try:
        from sgp4.api import Satrec, jday
    except ImportError:
        return None

    lines = [l.strip() for l in tle_text.splitlines() if l.strip()]
    if len(lines) < 2:
        return None
    line1, line2 = lines[-2], lines[-1]  # last two lines are the TLE

    try:
        sat = Satrec.twoline2rv(line1, line2)
    except Exception:
        return None

    # Parse capture timestamp to UTC datetime
    dt = None
    if isinstance(capture_timestamp, (int, float)):
        from datetime import datetime, timezone
        dt = datetime.fromtimestamp(capture_timestamp, tz=timezone.utc)
    elif isinstance(capture_timestamp, str):
        from datetime import datetime, timezone
        for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M:%SZ"):
            try:
                ts = capture_timestamp.split("+")[0].split("Z")[0].strip()
                dt = datetime.strptime(ts, fmt).replace(tzinfo=timezone.utc)
                break
            except ValueError:
                continue
    if dt is None:
        return None

    jd, fr = jday(dt.year, dt.month, dt.day, dt.hour, dt.minute, dt.second + dt.microsecond / 1e6)
    e, r, v = sat.sgp4(jd, fr)
    if e != 0:
        return None

    # r = [x, y, z] km in ECI; rotate to ECEF using GMST for correct sub-satellite point
    import math
    x_eci, y_eci, z = r

    # Greenwich Mean Sidereal Time (GMST) in degrees
    # Formula: GMST = 18.697374558 + 24.06570982441908 * (jd - 2451545.0)
    d = jd - 2451545.0 + fr
    gmst = (18.697374558 + 24.06570982441908 * d) * 15.0  # hours -> degrees
    theta = math.radians(gmst % 360.0)

    # Rotate ECI -> ECEF
    x = x_eci * math.cos(theta) + y_eci * math.sin(theta)
    y = -x_eci * math.sin(theta) + y_eci * math.cos(theta)

    r_norm = math.sqrt(x*x + y*y + z*z)
    alt_km = r_norm - 6371.0  # WGS-84 approximate Earth radius
    lat = math.degrees(math.asin(z / r_norm))
    lon = math.degrees(math.atan2(y, x))

    velocity_km_s = math.sqrt(v[0]**2 + v[1]**2 + v[2]**2)

    # TLE epoch as datetime
    tle_epoch = _tle_epoch_to_datetime(line1)
    tle_epoch_str = tle_epoch.strftime("%Y-%m-%d %H:%M:%S UTC") if tle_epoch else "Unknown"

    return {
        "lat": lat,
        "lon": lon,
        "alt_km": alt_km,
        "velocity_km_s": velocity_km_s,
        "epoch_str": dt.strftime("%Y-%m-%d %H:%M:%S UTC"),
        "tle_epoch_str": tle_epoch_str,
        "tle_epoch_dt": tle_epoch,
    }


def _build_metadata_table(attrs):
    """Build a plain HTML table of NetCDF global attributes (no wrapper)."""
    if not attrs:
        return '<p style="color:var(--muted)">No metadata available.</p>'
    
    rows = []
    for key in sorted(attrs.keys()):
        val = attrs[key]
        key_str = key.replace("_", " ").title()
        val_html = _format_metadata_value(val)
        rows.append(f"<tr><td>{key_str}</td><td>{val_html}</td></tr>")
    
    return f"""<table class="meta-table">
<tr><th>Attribute</th><th>Value</th></tr>
{''.join(rows)}
</table>"""


def _build_product_metadata_panel(attrs):
    """Build a collapsible panel showing NetCDF global attributes (for embedding in other pages)."""
    if not attrs:
        return ""
    table_html = _build_metadata_table(attrs)
    return f"""<details class="collapsible">
<summary>📋 Product Metadata</summary>
<div class="collapsible-body">
{table_html}
</div>
</details>"""


def _build_variable_table(var_list):
    """Build an HTML table from a list of NetCDF variable dicts."""
    if not var_list:
        return '<p style="color:var(--muted)">No variable information available.</p>'
    
    rows = []
    for v in var_list:
        shape_str = str(v["shape"]).replace("(", "").replace(")", "").replace(" ", "")
        rows.append(f"""<tr>
<td><code>{v['name']}</code></td>
<td>{shape_str}</td>
<td>{v['dtype']}</td>
<td>{v['units']}</td>
<td>{v['long_name']}</td>
</tr>""")
    
    return f"""<table class="meta-table">
<tr><th>Variable</th><th>Shape</th><th>Type</th><th>Units</th><th>Description</th></tr>
{''.join(rows)}
</table>"""


def _build_capture_metadata_page(meta, granule_name):
    """Build HTML body for the capture metadata page."""
    # Group metadata into categories
    groups = {
        "Capture Identity": [
            "location_description", "granule_name", "timestamp_acquired_string",
            "timestamp_processed", "timestamp_downlinked", "level", "hypso",
        ],
        "Sensor Configuration": [
            "lines", "samples", "samples_raw", "bands", "bands_raw", "binningfactor",
            "framerate", "exposure", "spatial_subsampling", "spectral_subsampling",
            "aoi_offset_x", "aoi_offset_y", "r_band", "g_band", "b_band", "flip_rgb",
        ],
        "Geometry & Viewing": [
            "target_latitude", "target_longitude", "latitude", "longitude",
            "elevation", "off_nadir", "solar_zenith_angle", "solar_azimuth_angle",
            "sat_zenith_angle", "sat_azimuth_angle", "pointing_off_earth",
        ],
        "Quality Flags": [
            "cloud_pixel_count", "cloud_pixels_percentage", "star_tracker_blinded_percentage",
            "overexposed_spectra", "overexposed_spectra_percentage",
            "overexposed_samples", "overexposed_samples_percentage",
        ],
        "Spatial Coverage": [
            "geospatial_lat_min", "geospatial_lat_max", "geospatial_lon_min", "geospatial_lon_max",
            "gsd_along", "gsd_across", "area",
        ],
    }
    
    sections_html = ""
    for group_name, keys in groups.items():
        rows = []
        for key in keys:
            if key == "granule_name":
                val = granule_name
            else:
                val = meta.get(key)
            if val is None:
                continue
            # Format value
            if isinstance(val, float):
                val_str = f"{val:.4f}" if abs(val) < 1000 else f"{val:.1f}"
            else:
                val_str = str(val)
            key_label = key.replace("_", " ").title()
            rows.append(f"<tr><td>{key_label}</td><td>{val_str}</td></tr>")
        
        if rows:
            sections_html += f"""<h2>{group_name}</h2>
<table class="meta-table">
<tr><th>Parameter</th><th>Value</th></tr>
{''.join(rows)}
</table>
"""
    
    # Raw JSON dump
    raw_json = _json.dumps(meta, indent=2, default=str)
    sections_html += f"""<details class="collapsible">
<summary>📄 Raw Metadata (JSON)</summary>
<div class="collapsible-body">
<pre style="font-size:0.8em;overflow-x:auto;">{raw_json}</pre>
</div>
</details>"""
    
    # Add resolved location name banner if available
    resolved_name = _resolve_location_name(meta, granule_name)
    raw_name = meta.get('location_description', '') or granule_name
    if resolved_name and resolved_name != raw_name:
        sections_html = f"""<div style="background:var(--info-bg);border:1px solid var(--table-border);border-radius:8px;padding:12px 16px;margin-bottom:16px;">
<strong>📍 Resolved Location:</strong> {resolved_name}<br>
<span style="color:var(--muted);font-size:0.85em;">Raw name: {raw_name} &nbsp;•&nbsp; Lat {meta.get('target_latitude', meta.get('latitude', '?')):.4f}°, Lon {meta.get('target_longitude', meta.get('longitude', '?')):.4f}°</span>
</div>
""" + sections_html

    return sections_html


def _build_provenance_page(meta, product_metadata, products):
    """Build HTML body for the processing provenance page."""
    # Extract L1C processing history
    l1c_meta = product_metadata.get("l1c", {})
    history = l1c_meta.get("history", "")
    institution = l1c_meta.get("institution", meta.get("institution", "NTNU SmallSat Lab"))
    publisher = l1c_meta.get("publisher_name", "NTNU SmallSat Lab")
    publisher_url = l1c_meta.get("publisher_url", "https://hypso.space")
    date_created = l1c_meta.get("date_created", "N/A")
    
    # ── Processing Timeline: gather timestamped events from all products ────
    timeline_events = []  # list of (timestamp_str, event_description)
    
    # L1C history entries (old format: "YYYY-MM-DDTHH:MM:SSZ: description")
    if history:
        for line in history.strip().split("\n"):
            line = line.strip()
            if not line:
                continue
            if ": " in line:
                ts, desc = line.split(": ", 1)
                timeline_events.append((ts, desc))
            else:
                timeline_events.append(("", line))
    
    # Product creation timestamps from all product files
    product_time_map = {}  # key -> (label, ts)
    ac_version_map = {}    # key -> AC version string (e.g. "ocsmart git:hypso-refactor")
    ac_name_map = {}       # key -> AC processor name (e.g. "ocsmart", "machi")
    
    for pkey, pattrs in (product_metadata or {}).items():
        dc = pattrs.get("date_created") or pattrs.get("timestamp_processed")
        if dc:
            # Build human label from key, e.g. "l2a_rrs_ocsmart" -> "L2A RRS (OCSMART)"
            parts = pkey.split("_")
            if pkey.startswith("l1") and len(parts) == 1:
                label = parts[0].upper()
            elif pkey.startswith("l1"):
                label = parts[0].upper()
            elif len(parts) >= 2:
                lvl = parts[0].upper()
                ac = parts[-1].upper()
                qty = " ".join(parts[1:-1]).upper() if len(parts) > 2 else ""
                label = f"{lvl} {qty} ({ac})".replace("  ", " ").strip()
            else:
                label = pkey.upper()
            product_time_map[pkey] = (label, str(dc))
        
        # Extract AC name from atmospheric_correction attribute
        ac_name = pattrs.get("atmospheric_correction")
        if ac_name:
            ac_name_map[pkey] = ac_name.lower()
        
        # Extract AC version from history lines
        hist = pattrs.get("history", "")
        if hist:
            for line in reversed(hist.strip().split("\n")):
                # Look for patterns like:
                # ", ocsmart git:hypso-refactor"
                # ", machi MACHI ebbc3e72 (vendored)"
                ac_match = re.search(r',\s*(ocsmart\s+[^,]+)$', line)
                if ac_match:
                    ac_version_map[pkey] = ac_match.group(1).strip()
                    break
                ac_match = re.search(r',\s*(machi\s+[^,]+)$', line)
                if ac_match:
                    ac_version_map[pkey] = ac_match.group(1).strip()
                    break
    
    # Build AC-name -> AC-version lookup from L2A products (for L2B inference)
    ac_base_version = {}
    for pkey, ver in ac_version_map.items():
        ac = ac_name_map.get(pkey)
        if ac and pkey.startswith("l2a"):
            ac_base_version[ac] = ver
    
    def _get_ac_version(pkey, ac_name=""):
        """Get AC version for a product, falling back to L2A lookup for L2B."""
        if pkey in ac_version_map:
            return ac_version_map[pkey]
        ac = ac_name or ac_name_map.get(pkey)
        if ac and ac in ac_base_version:
            return ac_base_version[ac]
        return "—"
    
    # Sort by timestamp
    def _sortable_ts(ts_str):
        """Return a rough sortable string for timestamps."""
        return ts_str  # ISO strings sort lexicographically
    
    sorted_events = sorted(timeline_events, key=lambda x: x[0] if x[0] else "")
    sorted_products = sorted(product_time_map.items(), key=lambda x: x[1][1])
    
    # Combine into one timeline HTML
    timeline_rows = ""
    # First show L1C history if any
    for ts, desc in sorted_events:
        ts_display = ts if ts else "—"
        timeline_rows += f"""<tr>
<td style="white-space:nowrap;font-family:monospace;font-size:0.85em;color:var(--muted);">{ts_display}</td>
<td>{desc}</td>
</tr>"""
    
    # Then show product creation timestamps
    for pkey, (label, ts) in sorted_products:
        timeline_rows += f"""<tr>
<td style="white-space:nowrap;font-family:monospace;font-size:0.85em;color:var(--muted);">{ts}</td>
<td>Product created: <strong>{label}</strong></td>
</tr>"""
    
    if timeline_rows:
        timeline_html = f"""<h2>🕐 Processing Timeline</h2>
<table class="meta-table">
<tr><th>Timestamp</th><th>Event</th></tr>
{timeline_rows}
</table>"""
    else:
        timeline_html = "<p style=\"color:var(--muted);\">No processing timeline available.</p>"
    
    # Product hierarchy (table format with dates)
    hierarchy_html = ""
    if products:
        hierarchy_rows = ""
        
        def _find_ts(qty, ac_name, lvl=""):
            """Look up timestamp for a product by trying multiple key patterns."""
            ac_lower = ac_name.lower()
            qty_lower = qty.lower()
            candidates = [
                f"{lvl}{qty_lower}_{ac_lower}",
                f"{lvl}_{qty_lower}_{ac_lower}",
                f"l2a_{qty_lower}_{ac_lower}",
                f"l2b_{qty_lower}_{ac_lower}",
                f"{qty_lower}_{ac_lower}",
            ]
            # Also try matching by label
            label_guess = f"{lvl} {qty} ({ac_name.upper()})".strip().upper()
            label_guess2 = f"{qty} ({ac_name.upper()})".strip().upper()
            for pkey, (label, ts) in product_time_map.items():
                if label.upper() == label_guess or label.upper() == label_guess2:
                    return ts
                if pkey in candidates:
                    return ts
            return "—"
        
        # L1C
        if products.get("L1C"):
            l1c_ts = product_time_map.get("l1c", ("L1C", "—"))[1]
            hierarchy_rows += f'<tr><td>L1C</td><td>Top-of-Atmosphere Reflectance</td><td>—</td><td style="white-space:nowrap;font-family:monospace;font-size:0.85em;">{l1c_ts}</td><td>—</td></tr>\n'
        
        # L2A products
        for qty, ac_dict in products.get("L2A", {}).items():
            for ac_name in ac_dict.keys():
                qty_desc = {
                    "RRS": "Remote Sensing Reflectance",
                    "RHOS": "Surface Reflectance",
                    "AUX": "Auxiliary Data",
                }.get(qty, qty)
                ts = _find_ts(qty, ac_name, "L2A")
                ac_ver = _get_ac_version("", ac_name.lower())
                hierarchy_rows += f'<tr><td>L2A {qty}</td><td>{qty_desc}</td><td>{ac_name.upper()}</td><td style="white-space:nowrap;font-family:monospace;font-size:0.85em;">{ts}</td><td>{ac_ver}</td></tr>\n'
        
        # L2B products
        for qty, ac_dict in products.get("L2B", {}).items():
            for ac_name in ac_dict.keys():
                qty_desc = {
                    "BGC": "Biogeochemical Products",
                    "IOP": "Inherent Optical Properties",
                }.get(qty, qty)
                ts = _find_ts(qty, ac_name, "L2B")
                ac_ver = _get_ac_version("", ac_name.lower())
                hierarchy_rows += f'<tr><td>L2B {qty}</td><td>{qty_desc}</td><td>{ac_name.upper()}</td><td style="white-space:nowrap;font-family:monospace;font-size:0.85em;">{ts}</td><td>{ac_ver}</td></tr>\n'
        
        if hierarchy_rows:
            hierarchy_html = f"""<h2>📦 Product Hierarchy</h2>
<table class="meta-table">
<tr><th>Level</th><th>Description</th><th>Processor</th><th>Created</th><th>AC Version</th></tr>
{hierarchy_rows}
</table>"""
    
    # Analysis pipeline
    analysis_steps = [
        ("Spectral Analysis", "RGB composites, mean spectra, and wavelength profiles"),
        ("Atmospheric Correction Comparison", "L1C vs L2A side-by-side RGB and spectral comparisons"),
        ("Mask Generation", "Cloud, land, shadow, and glint pixel classification"),
        ("Biogeochemical Products", "Chlorophyll, TSM, and derived indices"),
        ("Inherent Optical Properties", "Absorption and backscatter coefficients"),
    ]
    
    analysis_rows = ""
    for step, desc in analysis_steps:
        analysis_rows += f"<tr><td>{step}</td><td>{desc}</td></tr>\n"
    
    analysis_html = f"""<h2>🔬 Analysis Pipeline</h2>
<p>The following processing steps were applied to generate this report:</p>
<table class="meta-table">
<tr><th>Step</th><th>Description</th></tr>
{analysis_rows}
</table>"""
    
    # Software versions
    sw_html = ""
    # Gather version info from all products
    versions_found = {}
    for pkey, pattrs in (product_metadata or {}).items():
        ver = pattrs.get("version")
        if ver:
            label = product_time_map.get(pkey, (pkey.upper(), ""))[0]
            versions_found[label] = ver
    if versions_found or "hypso-package" in (history or ""):
        version_rows = ""
        # L1C / package version from history
        if "hypso-package" in (history or ""):
            m = re.search(r'hypso-package\s+([\w\.\+\-]+)', history)
            if m:
                version_rows += f"<tr><td>hypso-package</td><td>{m.group(1)}</td></tr>\n"
        # Individual product versions
        for label, ver in sorted(versions_found.items()):
            version_rows += f"<tr><td>{label}</td><td>{ver}</td></tr>\n"
        version_rows += "<tr><td>Report Generator</td><td>hypso2-analysis</td></tr>\n"
        sw_html = f"""<h2>⚙️ Software Versions</h2>
<table class="meta-table">
<tr><th>Component</th><th>Version</th></tr>
{version_rows}</table>"""
    
    # Calibration files
    cal_html = ""
    cal_attrs = [
        ("radiometric_file", "Radiometric Calibration"),
        ("spectral_file", "Spectral Calibration"),
        ("smile_file", "Smile Correction"),
        ("destriping_file", "Destriping Matrix"),
        ("band_quantization", "Quantization"),
    ]
    cal_rows = ""
    for attr, label in cal_attrs:
        val = l1c_meta.get(attr)
        if val is not None:
            val_str = str(val) if val != "None" else "Not used"
            cal_rows += f"<tr><td>{label}</td><td>{val_str}</td></tr>\n"
    if cal_rows:
        cal_html = f"""<h2>📐 Calibration</h2>
<table class="meta-table">
<tr><th>Type</th><th>File / Version</th></tr>
{cal_rows}
</table>"""
    
    # Institution info
    inst_html = f"""<h2>🏛️ Data Provider</h2>
<table class="meta-table">
<tr><th>Parameter</th><th>Value</th></tr>
<tr><td>Institution</td><td>{institution}</td></tr>
<tr><td>Publisher</td><td>{publisher}</td></tr>
<tr><td>L1C Product Created</td><td>{date_created}</td></tr>
</table>"""
    
    return f"""{timeline_html}
{hierarchy_html}
{analysis_html}
{sw_html}
{cal_html}
{inst_html}"""


def _build_geometry_page(meta, product_metadata, ac_registry=None, tle_info=None):
    """Build HTML body for the viewing geometry page."""
    cards = []
    sza = meta.get('solar_zenith_angle')
    if sza is not None:
        cards.append(_build_stat_card("Solar Zenith", f"{sza:.1f}°", "☀️"))
    
    # Try to find sensor zenith from L1C or AUX metadata
    vza = meta.get('sensor_zenith_angle') or meta.get('sat_zenith_angle')
    if vza is not None:
        cards.append(_build_stat_card("Sensor Zenith", f"{vza:.1f}°", "🛰️"))
    
    rel_az = meta.get('relative_azimuth_angle')
    if rel_az is not None:
        cards.append(_build_stat_card("Rel. Azimuth", f"{rel_az:.1f}°", "🧭"))
    
    gsd = meta.get('gsd_along')
    if gsd is not None:
        cards.append(_build_stat_card("GSD", f"{gsd:.0f} m", "📏"))
    
    area = meta.get('area')
    if area is not None:
        cards.append(_build_stat_card("Area", f"{area:.1f} km²", "🗺️"))
    
    # TLE-propagated satellite position at capture time
    tle_html = ""
    if tle_info and tle_info.get("tle"):
        tle_lines = [l.strip() for l in tle_info["tle"].splitlines() if l.strip()]
        tle_epoch = None
        if len(tle_lines) >= 1:
            tle_epoch = _tle_epoch_to_datetime(tle_lines[0])
        
        pos = _propagate_tle_to_capture(tle_info["tle"], meta.get("timestamp_acquired") or meta.get("timestamp_acquired_string", ""))
        if pos:
            cards.append(_build_stat_card("Sat Altitude", f"{pos['alt_km']:.1f} km", "🛰️"))
            cards.append(_build_stat_card("Sat Velocity", f"{pos['velocity_km_s']:.2f} km/s", "⚡"))
            
            # Check epoch vs capture time
            capture_ts = meta.get("timestamp_acquired")
            epoch_delta_days = None
            if tle_epoch and capture_ts:
                try:
                    from datetime import datetime, timezone
                    if isinstance(capture_ts, (int, float)):
                        cap_dt = datetime.fromtimestamp(capture_ts, tz=timezone.utc)
                    elif isinstance(capture_ts, str):
                        ts_clean = capture_ts.split("+")[0].split("Z")[0].strip()
                        cap_dt = datetime.fromisoformat(ts_clean).replace(tzinfo=timezone.utc)
                    else:
                        cap_dt = None
                    if cap_dt:
                        epoch_delta_days = abs((cap_dt - tle_epoch).total_seconds()) / 86400
                except Exception:
                    pass
            
            if epoch_delta_days and epoch_delta_days > 14:
                warning_banner = f"""<div style="background:var(--info-bg);border:1px solid var(--table-border);border-radius:8px;padding:12px 16px;margin:16px 0;">
<b>⚠️ Propagation Warning:</b> TLE epoch is <b>{tle_epoch.strftime('%Y-%m-%d')}</b>, which is <b>{epoch_delta_days:.0f} days</b> from the capture time. SGP4 orbital propagation accuracy degrades beyond ~14 days. The position below is from TLE epoch, not capture time.</div>"""
                position_label = "TLE Epoch Position"
            else:
                warning_banner = ""
                position_label = "Satellite Position at Capture"
            
            tle_html = f"""{warning_banner}
<h2>🛰️ {position_label}</h2>
<div style="background:var(--card);border:1px solid var(--figure-border);border-radius:8px;padding:12px 16px;margin:16px 0;">
<table class="meta-table" style="margin:0;">
<tr><th style="width:140px;">Parameter</th><th>Value</th></tr>
<tr><td>Latitude</td><td>{pos['lat']:.4f}°N</td></tr>
<tr><td>Longitude</td><td>{pos['lon']:.4f}°E</td></tr>
<tr><td>Altitude</td><td>{pos['alt_km']:.1f} km</td></tr>
<tr><td>Velocity</td><td>{pos['velocity_km_s']:.2f} km/s</td></tr>
<tr><td>TLE Epoch</td><td>{pos['tle_epoch_str']}</td></tr>
<tr><td>TLE Source</td><td>{tle_info.get('source', 'Unknown').replace('cache', 'Celestrak (cached)')}</td></tr>
</table>
</div>
"""
    
    stats_html = _build_stats_row(cards) if cards else ""
    
    # Build geometry attributes table from capture meta
    geo_attrs = [
        ("Solar Zenith Angle", meta.get('solar_zenith_angle'), "°"),
        ("Solar Azimuth Angle", meta.get('solar_azimuth_angle'), "°"),
        ("Satellite Zenith Angle", meta.get('sat_zenith_angle') or meta.get('sensor_zenith_angle'), "°"),
        ("Satellite Azimuth Angle", meta.get('sat_azimuth_angle') or meta.get('sensor_azimuth_angle'), "°"),
        ("Off-Nadir Angle", meta.get('off_nadir'), "°"),
        ("Pointing Off Earth", meta.get('pointing_off_earth'), ""),
    ]
    
    geo_rows = ""
    for label, val, unit in geo_attrs:
        if val is not None:
            unit_str = f" {unit}" if unit else ""
            geo_rows += f"<tr><td>{label}</td><td>{val}{unit_str}</td></tr>\n"
    
    geo_table = ""
    if geo_rows:
        geo_table = f"""<h2>📐 Capture Geometry</h2>
<table class="meta-table">
<tr><th>Parameter</th><th>Value</th></tr>
{geo_rows}
</table>"""
    
    # Links to per-AC AUX product pages
    aux_links = ""
    if ac_registry and "L2A" in ac_registry and "AUX" in ac_registry.get("L2A", {}):
        aux_links = "<h2>🔗 Per-Pixel Geometry Products</h2>\n<p>Detailed per-pixel geometry and quality flags are available in the AUX product pages:</p>\n<ul>\n"
        for ac_name in ac_registry["L2A"]["AUX"]:
            ac_lower = ac_name.lower()
            aux_links += f'<li><a href="{ac_lower}/aux_{ac_lower}_variables.html">{ac_name.upper()} AUX Variables</a> — solar zenith, sensor zenith, relative azimuth, pixel flags</li>\n'
        aux_links += "</ul>\n"
    
    return f"""{stats_html}
{tle_html}
{geo_table}
{aux_links}"""


def _build_qc_table_for_product(qc_data, product_label):
    """Build HTML table showing QC flag breakdown for a single product."""
    if not qc_data:
        return ""
    parts = [f'<h3>{product_label}</h3>']
    
    pixel_flags = qc_data.get("pixel_flags")
    ocsmart_flags = qc_data.get("ocsmart_l2_flags")
    
    if pixel_flags and pixel_flags.get("counts"):
        parts.append('<h4>🚩 Pixel Flags (bit-mask)</h4>')
        parts.append('<table class="meta-table"><tr><th>Flag</th><th>Mask</th><th>Pixels</th><th>%</th></tr>')
        for meaning, mask, count, pct in pixel_flags["counts"]:
            parts.append(f'<tr><td>{meaning.title()}</td><td>{mask}</td><td>{count:,}</td><td>{pct:.2f}%</td></tr>')
        parts.append(f'<tr><td><b>Total</b></td><td>—</td><td><b>{pixel_flags["total_pixels"]:,}</b></td><td>100%</td></tr>')
        parts.append('</table>')
    
    if ocsmart_flags and ocsmart_flags.get("counts"):
        parts.append('<h4>🔬 OC-SMART L2 Flags</h4>')
        parts.append('<table class="meta-table"><tr><th>Value</th><th>Pixels</th><th>%</th><th>Description</th></tr>')
        for val, count, pct in ocsmart_flags["counts"]:
            desc = "Clear / valid" if val == 0 else "Processing flag"
            parts.append(f'<tr><td>{val}</td><td>{count:,}</td><td>{pct:.2f}%</td><td>{desc}</td></tr>')
        parts.append(f'<tr><td><b>Total</b></td><td><b>{ocsmart_flags["total_pixels"]:,}</b></td><td>100%</td><td>—</td></tr>')
        parts.append('</table>')
    
    if not pixel_flags and not ocsmart_flags:
        parts.append('<p style="color:var(--muted)">No quality control flags available for this product.</p>')
    
    return "\n".join(parts)


def _build_qc_overview_page(qc_flags):
    """Build HTML body for the global Quality Control overview page."""
    sections = []
    
    # Group by product category
    l1_products = [(k, v) for k, v in qc_flags.items() if k in ("l1a", "l1b", "l1c")]
    l2a_products = [(k, v) for k, v in qc_flags.items() if k.startswith("l2a_") or k.startswith("aux_")]
    l2b_products = [(k, v) for k, v in qc_flags.items() if k.startswith("bgc_") or k.startswith("iop_")]
    
    if l1_products:
        sections.append("<h2>📡 Level 1 Products</h2>")
        for key, data in l1_products:
            label = f"Level {key[1].upper()}" if key.startswith("l1") else key
            sections.append(_build_qc_table_for_product(data, label))
    
    if l2a_products:
        sections.append("<h2>🌊 Level 2A Products</h2>")
        for key, data in l2a_products:
            label = key.replace("_", " ").upper()
            sections.append(_build_qc_table_for_product(data, label))
    
    if l2b_products:
        sections.append("<h2>🧪 Level 2B Products</h2>")
        for key, data in l2b_products:
            label = key.replace("_", " ").upper()
            sections.append(_build_qc_table_for_product(data, label))
    
    if not qc_flags:
        sections.append('<p style="color:var(--muted)">No quality control flag data available.</p>')
    
    return "\n".join(sections)


def _build_qc_section_for_product(qc_data, page_key):
    """Build a compact QC section for embedding in a product Variables page."""
    if not qc_data:
        return ""
    html = _build_qc_table_for_product(qc_data, "Quality Control Flags")
    if not html:
        return ""
    return f"""<div style="margin-top:30px;">
{html}
</div>"""


def _build_product_tab_bar(page_key, active_tab):
    """Build a tab bar linking Variables / QC / Metadata for a product page."""
    # Determine base page key (strip _variables or _metadata suffix)
    base = page_key
    if base.endswith("_variables"):
        base = base[:-10]
    elif base.endswith("_metadata"):
        base = base[:-9]
    elif base.endswith("_qc"):
        base = base[:-3]
    
    tabs = [
        ("variables", "📊 Variables", f"{base}_variables.html"),
        ("qc", "🚩 QC", f"{base}_variables.html#qc-section"),  # anchor link
        ("metadata", "📋 Metadata", f"{base}_metadata.html"),
    ]
    
    items = []
    for tab_id, label, href in tabs:
        is_active = " active" if active_tab == tab_id else ""
        items.append(f'<a href="{href}" class="product-tab{is_active}">{label}</a>')
    
    return f"""<div class="product-tab-bar">
{"".join(items)}
</div>"""


def _build_contact_page(meta, product_metadata):
    """Build HTML body for the contact page."""
    l1c_meta = product_metadata.get("l1c", {})
    institution = l1c_meta.get("institution", meta.get("institution", "NTNU SmallSat Lab"))
    publisher = l1c_meta.get("publisher_name", "NTNU SmallSat Lab")
    publisher_url = l1c_meta.get("publisher_url", "https://hypso.space")
    
    granule = meta.get("location_description", "Unknown")
    acquisition = meta.get("timestamp_acquired_string", "Unknown")
    
    return f"""<h2>📬 Data Provider</h2>
<div style="background:var(--card-bg);padding:20px;border-radius:8px;border:1px solid var(--card-border);margin:15px 0;">
<h3 style="margin-top:0;">🏛️ {institution}</h3>
<p><strong>{publisher}</strong><br>
<a href="https://www.ntnu.edu/" target="_blank" rel="noopener">Norwegian University of Science and Technology</a><br>
Trondheim, Norway</p>
<p>🛰️ <a href="https://www.ntnu.edu/smallsat" target="_blank" rel="noopener">NTNU SmallSat Lab</a></p>
<p>🌐 <a href="{publisher_url}" target="_blank" rel="noopener">{publisher_url}</a></p>
</div>

<h2>📧 Contact</h2>
<p>For questions about this specific capture:</p>
<ul>
<li><strong>Capture:</strong> {granule}</li>
<li><strong>Acquired:</strong> {acquisition}</li>
<li><strong>Report generated:</strong> 2026-11-27</li>
</ul>

<p>For general HYPSO-2 data inquiries, mission updates, and collaboration opportunities, please visit the <a href="{publisher_url}" target="_blank" rel="noopener">HYPSO website</a> or contact the <strong>NTNU SmallSat Lab</strong>.</p>

<h2>🔗 Useful Links</h2>
<ul>
<li><a href="https://www.ntnu.edu/" target="_blank" rel="noopener">NTNU — Norwegian University of Science and Technology</a></li>
<li><a href="https://www.ntnu.edu/smallsat" target="_blank" rel="noopener">NTNU SmallSat Lab</a></li>
<li><a href="{publisher_url}" target="_blank" rel="noopener">HYPSO Mission Portal</a></li>
<li><a href="https://github.com/NTNU-SmallSat/hypso-package" target="_blank" rel="noopener">hypso-package — GitHub</a></li>
<li><a href="https://github.com/NTNU-SmallSat" target="_blank" rel="noopener">NTNU SmallSat Lab — GitHub</a></li>
</ul>"""


def _build_info_page(meta, product_metadata, granule_name=""):
    """Build HTML body for the Information / Documentation page."""
    l1c_meta = product_metadata.get("l1c", {})
    publisher_url = l1c_meta.get("publisher_url", "https://hypso.space")
    resolved_name = _resolve_location_name(meta, granule_name)
    raw_name = meta.get('location_description', '') or granule_name
    
    location_banner = ""
    if resolved_name and resolved_name != raw_name:
        location_banner = f"""<div style="background:var(--card);border:1px solid var(--figure-border);border-radius:8px;padding:12px 16px;margin:16px 0;">
<strong>📍 Location:</strong> {resolved_name}<br>
<span style="color:var(--muted);font-size:0.85em;">Raw: {raw_name} &nbsp;•&nbsp; {meta.get('target_latitude', meta.get('latitude', '?')):.4f}°N, {meta.get('target_longitude', meta.get('longitude', '?')):.4f}°E</span>
</div>
"""
    
    return f"""<h2>📖 Documentation</h2>
<p>Resources for understanding and working with HYPSO-2 hyperspectral data products.</p>
{location_banner}
<div style="background:var(--card);border:1px solid var(--figure-border);border-radius:8px;padding:16px;margin:16px 0;">
<h3 style="margin-top:0;">Mission Overview</h3>
<p>HYPSO-2 is a Norwegian SmallSat mission carrying a hyperspectral imager (HSI). The satellite captures 
 spectral imagery at ~120 bands from the visible to near-infrared range, enabling 
 ocean-color, water-quality, and coastal-zone research.</p>
<p><a href="{publisher_url}" target="_blank" rel="noopener">Visit the HYPSO website</a></p>
</div>

<h2>🛰️ Mission Information</h2>
<table class="meta-table">
<tr><th>Parameter</th><th>Value</th></tr>
<tr><td>Mission</td><td>HYPSO-2</td></tr>
<tr><td>Satellite</td><td>HYPSO-2 (Norwegian SmallSat)</td></tr>
<tr><td>Instrument</td><td>HYPSO-2 Hyperspectral Imager (HSI)</td></tr>
<tr><td>Data Policy</td><td>Open access for scientific and educational use</td></tr>
</table>

<h2>📚 Product Levels</h2>
<table class="meta-table">
<tr><th>Level</th><th>Description</th></tr>
<tr><td>L1A</td><td>Raw sensor counts (unprocessed)</td></tr>
<tr><td>L1B</td><td>Radiometrically calibrated radiance</td></tr>
<tr><td>L1C</td><td>Top-of-atmosphere reflectance</td></tr>
<tr><td>L2A</td><td>Atmospherically corrected (RRS/RHOS)</td></tr>
<tr><td>L2B</td><td>Derived bio-optical products (BGC/IOP)</td></tr>
</table>

<h2>🔗 Useful Links</h2>
<ul>
<li><a href="{publisher_url}" target="_blank" rel="noopener">HYPSO Mission Portal</a> — Official mission website</li>
<li><a href="https://github.com/NTNU-SmallSat/hypso-package" target="_blank" rel="noopener">hypso-package on GitHub</a> — Python processing pipeline</li>
<li><a href="https://github.com/NTNU-SmallSat" target="_blank" rel="noopener">NTNU SmallSat Lab GitHub</a> — All repositories</li>
</ul>

<h2>📄 Data Policy</h2>
<p>HYPSO-2 data is provided as open access for scientific and educational use. 
Please cite the mission appropriately in publications.</p>"""


def _build_citation_page(meta, product_metadata, products, granule_name=""):
    """Build HTML body for the Citation / BibTeX page."""
    l1c_meta = product_metadata.get("l1c", {})
    institution = l1c_meta.get("institution", meta.get("institution", "NTNU SmallSat Lab"))
    publisher = l1c_meta.get("publisher_name", "NTNU SmallSat Lab")
    publisher_url = l1c_meta.get("publisher_url", "https://hypso.space")
    doi = l1c_meta.get("doi", "")
    
    acquisition = meta.get("timestamp_acquired_string") or meta.get("timestamp_acquired", "")   # the number is Unix time
    year = month = day = hour = minute = ""
    date_str = ""
    datetime_str = ""
    if acquisition:
        # Parse ISO-like format: "2026-10-09T02:30:54.729982+00:00Z" or "2026-10-09 02:30:54+0000"
        import datetime as _dt
        try:
            # Clean up common suffixes
            acq = str(acquisition).strip()
            if acq.endswith("Z") and "+" in acq:
                # Handle malformed: "+00:00Z" → "+00:00"
                acq = acq[:-1]
            if "+" in acq:
                dt = _dt.datetime.fromisoformat(acq)
            else:
                dt = _dt.datetime.fromisoformat(acq.replace("Z", "+00:00"))
            year = str(dt.year)
            month = f"{dt.month:02d}"
            day = f"{dt.day:02d}"
            hour = f"{dt.hour:02d}"
            minute = f"{dt.minute:02d}"
            date_str = f"{year}-{month}-{day}"
            datetime_str = f"{year}-{month}-{day} {hour}:{minute} UTC"
        except Exception:
            # Fallback: just extract YYYY-MM-DD from start of string
            acq = str(acquisition)
            if len(acq) >= 10:
                year = acq[:4]
                month = acq[5:7]
                day = acq[8:10]
                date_str = f"{year}-{month}-{day}"
                datetime_str = date_str
    
    lat = meta.get("target_latitude", 0)
    lon = meta.get("target_longitude", 0)
    location = meta.get("location_description", granule_name)
    
    # Build product list for extra info
    product_types = []
    if products.get("L1C"):
        product_types.append("L1C")
    for lvl in ("L2A", "L2B"):
        for qty in sorted(products.get(lvl, {}).keys()):
            acs = ", ".join(sorted(products[lvl][qty].keys()))
            product_types.append(f"{lvl} {qty} ({acs})")
    product_str = "; ".join(product_types) if product_types else "HYPSO-2 hyperspectral data"
    
    # BibTeX entry
    bibtex_key = f"hypso2_{granule_name.replace('-', '_')}" if granule_name else "hypso2_data"
    bibtex = f"""@misc{{{bibtex_key},\n  title = {{HYPSO-2 Hyperspectral Data: {location}}},\n  author = {{{institution}}},\n  year = {{{year}}},\n  month = {{{month}}},\n  day = {{{day}}},\n  publisher = {{{publisher}}},\n  url = {{{publisher_url}}},\n  note = {{Capture acquired {datetime_str} at {lat:.3f}°N, {lon:.3f}°E. Products: {product_str}}},\n  howpublished = {{Dataset}}"""
    if doi:
        bibtex += f",\n  doi = {{{doi}}}"
    bibtex += "\n}"
    
    # APA format
    apa = f"{institution} ({year}). HYPSO-2 hyperspectral data: {location} ({datetime_str}). {publisher}."
    if doi:
        apa += f" https://doi.org/{doi}"
    else:
        apa += f" {publisher_url}"
    
    # Chicago format
    chicago = f'{institution}. "HYPSO-2 Hyperspectral Data: {location}." {publisher}, {datetime_str}.'
    if doi:
        chicago += f" https://doi.org/{doi}."
    else:
        chicago += f" {publisher_url}."
    
    # IEEE format
    ieee = f'[{1}] {institution}, "HYPSO-2 hyperspectral data: {location}," {publisher}, {datetime_str}. Available: {publisher_url}{f"/doi/{doi}" if doi else ""}'
    
    # Plain text
    plain = f"HYPSO-2 HSI data, {institution}, {publisher}. Capture {location}, {datetime_str}. Available at {publisher_url}."
    
    def _code_block(label, content):
        escaped = content.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
        return f"""<div style="margin:20px 0;">
<h3>{label}</h3>
<pre style="background:var(--code-bg);padding:16px;border-radius:6px;font-size:0.85em;overflow-x:auto;line-height:1.5;border:1px solid var(--figure-border);cursor:pointer;"
     onclick="navigator.clipboard.writeText(this.textContent);var t=this;t.style.opacity='0.5';setTimeout(function(){{t.style.opacity='1';}},200);">
{escaped}
</pre>
<p style="font-size:0.8em;color:var(--muted);margin-top:4px;">Click to copy to clipboard</p>
</div>"""
    
    return f"""<h2>📚 Citation Formats</h2>
<p>Cite this HYPSO-2 dataset in your publications using one of the formats below.</p>

{_code_block("BibTeX", bibtex)}

<h2 style="margin-top:35px;">📝 Text Citations</h2>

{_code_block("APA 7th", apa)}

{_code_block("Chicago", chicago)}

{_code_block("IEEE", ieee)}

{_code_block("Plain Text", plain)}

<h2 style="margin-top:35px;">📋 Data Acknowledgement</h2>
<p style="background:var(--card);padding:16px;border-radius:8px;border:1px solid var(--figure-border);">
HYPSO-2 data was provided by the {institution} at the Norwegian University of Science and Technology (NTNU).
This research used data from the HYPSO-2 mission, a Norwegian SmallSat programme.
</p>"""


# ── Capture Quality builder ──────────────────────────────────────────────────

def _build_mission_status(meta, mask_summary, ac_registry):
    """Generate verdict cards for capture quality assessment."""
    cards = []
    
    # Water verdict (pixels with no flag set)
    if mask_summary:
        cw = mask_summary['clear_water_percent']
        if cw > 70:
            cards.append(('✅', 'Water', f'{cw:.1f}% water — BGC and IOP products viable', 'ok'))
        elif cw > 30:
            cards.append(('⚠️', 'Water', f'{cw:.1f}% water — reduced coverage for bio-optical products', 'warn'))
        else:
            cards.append(('❌', 'Water', f'{cw:.1f}% water — insufficient for reliable bio-optical retrievals', 'bad'))
    
    # Solar zenith
    sza = meta.get('solar_zenith_angle', 0) or 0
    if sza < 45:
        cards.append(('✅', 'Solar Geometry', f'Zenith {sza:.1f}° — optimal illumination', 'ok'))
    elif sza < 65:
        cards.append(('⚠️', 'Solar Geometry', f'Zenith {sza:.1f}° — marginal, interpret with caution', 'warn'))
    else:
        cards.append(('❌', 'Solar Geometry', f'Zenith {sza:.1f}° — high angle, significant atmospheric effects', 'bad'))
    
    # Cloud cover
    cloud = meta.get('cloud_pixels_percentage', 0) or 0
    if cloud < 10:
        cards.append(('✅', 'Cloud Cover', f'{cloud:.1f}% — mostly clear scene', 'ok'))
    elif cloud < 30:
        cards.append(('⚠️', 'Cloud Cover', f'{cloud:.1f}% — partly cloudy', 'warn'))
    else:
        cards.append(('❌', 'Cloud Cover', f'{cloud:.1f}% — heavily clouded', 'bad'))
    
    # Processors available
    acs = []
    for qty, acs_dict in ac_registry.get('L2A', {}).items():
        for ac in acs_dict:
            label = f"{ac.upper()} ({qty})"
            if label not in acs:
                acs.append(label)
    for qty, acs_dict in ac_registry.get('L2B', {}).items():
        for ac in acs_dict:
            label = f"{ac.upper()} ({qty})"
            if label not in acs:
                acs.append(label)
    if acs:
        cards.append(('📡', 'Processors', f"Atmospheric correction: {', '.join(sorted(set(acs)))}", 'ok'))
    
    if not cards:
        return ""
    
    items = []
    for emoji, title, text, status in cards:
        items.append(f'<div class="status-card {status}"><span class="status-icon">{emoji}</span><div class="status-text"><b>{title}</b><p>{text}</p></div></div>')
    
    return f'<div class="status-section"><h2>🎯 Capture Quality</h2><div class="status-grid">{"".join(items)}</div></div>'


# ── Breadcrumbs builder ─────────────────────────────────────────────────────

def _build_breadcrumbs(page_key, ac_registry, base=""):
    """Build breadcrumb trail for a page."""
    crumbs = [f'<a href="{base}index.html">Capture</a>']
    
    if page_key == "index":
        return " › ".join(crumbs)
    
    # ── Level 1 pages ───────────────────────────────────────────────────────
    if page_key in ("l1a_variables", "l1a_metadata", "l1b_variables", "l1b_metadata",
                    "l1c_variables", "l1c_metadata"):
        level = page_key[2].upper()
        page_type = "Variables" if "_variables" in page_key else "Metadata"
        crumbs.append("Level 1")
        crumbs.append(f"Level 1{level}")
        crumbs.append(page_type)
        return " › ".join(crumbs)
    
    # ── L2 product pages (variables/metadata) ───────────────────────────────
    # Pattern: l2a_rrs_ocsmart_variables, aux_ocsmart_metadata, bgc_ocsmart_variables, etc.
    parts = page_key.split("_")
    suffix = parts[-1] if parts else ""
    is_var_meta = suffix in ("variables", "metadata")
    
    # Only match actual L2 keys (not L1 keys like "l1a_variables")
    if is_var_meta and len(parts) >= 2 and not page_key.startswith("l1"):
        # Determine AC name (last real part before suffix)
        ac_name = parts[-2]
        ac_upper = ac_name.upper()
        
        # Determine product type
        prefix = "_".join(parts[:-2])  # e.g., "l2a_rrs"
        page_type = "Variables" if suffix == "variables" else "Metadata"
        
        crumbs.append("Level 2")
        crumbs.append(ac_upper)
        
        if prefix.startswith("l2a_"):
            qty = prefix.split("_", 1)[1].upper()
            crumbs.append(f"Level 2A {qty}")
        elif prefix == "aux":
            crumbs.append("Level 2A AUX")
        elif prefix == "bgc":
            crumbs.append("Level 2B BGC")
        elif prefix == "iop":
            crumbs.append("Level 2B IOP")
        
        crumbs.append(page_type)
        return " › ".join(crumbs)
    
    # ── Legacy single-page L2 products (indices, comparison, etc.) ──────────
    if page_key.startswith("l2a_") or page_key.startswith("bgc_") or page_key.startswith("iop_") or page_key.startswith("comparison_") or page_key.startswith("indices_") or page_key.startswith("aux_"):
        ac_name = parts[-1] if len(parts) > 1 else ""
        ac_upper = ac_name.upper()
        crumbs.append(ac_upper)
        
        if page_key.startswith("l2a_"):
            qty = parts[1].upper() if len(parts) > 1 else ""
            crumbs.append(f"Level 2A {qty}")
        elif page_key.startswith("bgc_"):
            crumbs.append("Level 2B BGC")
        elif page_key.startswith("iop_"):
            crumbs.append("Level 2B IOP")
        elif page_key.startswith("comparison_"):
            crumbs.append("L1C Comparison")
        elif page_key.startswith("indices_"):
            crumbs.append("Indices & AOD")
        elif page_key.startswith("aux_"):
            crumbs.append("Level 2A AUX")
        
        return " › ".join(crumbs)
    
    # ── Capture Analysis ────────────────────────────────────────────────────
    if page_key == "quality":
        crumbs.append("Capture Analysis")
        crumbs.append("Quality & Masks")
        return " › ".join(crumbs)
    
    if page_key == "downloads":
        crumbs.append("Data Downloads")
        return " › ".join(crumbs)
    
    if page_key == "geometry":
        crumbs.append("Capture Analysis")
        crumbs.append("Viewing Geometry")
        return " › ".join(crumbs)
    
    if page_key == "provenance":
        crumbs.append("Capture Analysis")
        crumbs.append("Processing Provenance")
        return " › ".join(crumbs)
    
    if page_key == "info":
        crumbs.append("Information")
        return " › ".join(crumbs)
    
    if page_key == "metadata":
        crumbs.append("Capture Analysis")
        crumbs.append("Capture Metadata")
        return " › ".join(crumbs)
    
    if page_key == "citation":
        crumbs.append("Cite")
        return " › ".join(crumbs)
    
    if page_key == "contact":
        crumbs.append("Contact")
        return " › ".join(crumbs)
    
    if page_key.startswith("cross_ac_"):
        parts = page_key.split("_")
        if len(parts) >= 4:
            lvl = parts[2].upper()
            qty = parts[3].upper()
            crumbs.append("Cross-AC Comparison")
            crumbs.append(f"{lvl} {qty}")
        else:
            crumbs.append("Cross-AC Comparison")
        return " › ".join(crumbs)
    
    return ""


# ── Main builder ─────────────────────────────────────────────────────────────

def build_html(outdir, meta, stats, bgc_stats, iop_info, mask_summary=None, granule_name="", footprint=None, map_image=None, ac_registry=None, ac_comparison=None, explorer=False, products=None, product_metadata=None, product_variables=None, qc_flags=None, tle_info=None):
    outdir = Path(outdir)
    timestamp = meta.get('timestamp_acquired_string') or meta.get('timestamp', 'Unknown Capture')
    lat = meta.get('target_latitude', 0)
    lon = meta.get('target_longitude', 0)
    product_metadata = product_metadata or {}
    product_variables = product_variables or {}
    qc_flags = qc_flags or {}
    tle_info = tle_info or {}
    
    # Clean up stale HTML files from previous report versions
    stale_files = ["l1a.html", "l1d.html", "l1c.html", "masks.html", "quality_control.html"]
    discovered_acs = set()
    for lvl in ("L2A", "L2B"):
        if lvl in (ac_registry or {}):
            for qty, acs in ac_registry[lvl].items():
                discovered_acs.update(acs.keys())
    for ac_name in discovered_acs:
        ac_lower = ac_name.lower()
        for stale in ["rhos.html", "rrs.html", "aux.html", "bgc.html", "iop.html"]:
            stale_files.append(f"{ac_lower}/{stale}")
    for rel_path in stale_files:
        f = outdir / rel_path
        if f.exists():
            f.unlink()
    
    # Format processed timestamp
    proc_ts = meta.get('timestamp_processed')
    if isinstance(proc_ts, (int, float)) and proc_ts > 1e9:
        from datetime import datetime, timezone
        proc_ts_str = datetime.fromtimestamp(proc_ts, tz=timezone.utc).strftime('%Y-%m-%d %H:%M:%S UTC')
    else:
        proc_ts_str = str(proc_ts) if proc_ts is not None else 'N/A'
    
    # Build dynamic page registry and navigation tree
    pages, nav_tree = _build_page_registry(outdir, stats, bgc_stats, iop_info, ac_registry or {}, ac_comparison, explorer, products)
    
    # ── 1. Build overview / index page ─────────────────────────────────────
    
    # ── Dashboard cards organized by section (mirrors sidebar) ────────────
    dash_sections = []
    
    # L1C
    l1c_cards = ""
    if "l1c" in pages:
        info = pages["l1c"]
        l1c_cards += f'''<a href="l1c.html" class="dash-card">
<span class="emoji">{info["icon"]}</span><span style="font-weight:600;">{info["title"]}</span>
<p>{info["description"]}</p>
</a>
'''
    if l1c_cards:
        dash_sections.append(("🛰️ L1C Analysis", l1c_cards))
    
    # L2 Analysis per AC
    l2_section = next((s for s in nav_tree if s["id"] == "l2_analysis"), None)
    if l2_section:
        for ac_section in l2_section.get("children", []):
            ac_name = ac_section["title"]
            ac_icon = ac_section.get("icon", "🔬")
            ac_cards = ""
            for child in ac_section.get("children", []):
                page = pages.get(child["id"])
                if page:
                    ac_cards += f'''<a href="{child["href"]}" class="dash-card">
<span class="emoji">{page["icon"]}</span><span style="font-weight:600;">{child["title"]}</span>
<p>{page["description"]}</p>
</a>
'''
            if ac_cards:
                dash_sections.append((f"{ac_icon} {ac_name}", ac_cards))
    
    # Cross-AC Comparison
    cross_ac_cards = ""
    cross_ac_section = next((s for s in nav_tree if s["id"] == "cross_ac"), None)
    if cross_ac_section:
        for child in cross_ac_section.get("children", []):
            page = pages.get(child["id"])
            if page:
                cross_ac_cards += f'''<a href="{child["href"]}" class="dash-card">
<span class="emoji">{page["icon"]}</span><span style="font-weight:600;">{child["title"]}</span>
<p>{page["description"]}</p>
</a>
'''
    if cross_ac_cards:
        dash_sections.append(("🔀 Cross-AC Comparison", cross_ac_cards))
    
    # Capture Analysis
    capture_cards = ""
    capture_section = next((s for s in nav_tree if s["id"] == "capture"), None)
    if capture_section:
        for child in capture_section.get("children", []):
            page = pages.get(child["id"])
            if page:
                capture_cards += f'''<a href="{child["href"]}" class="dash-card">
<span class="emoji">{page["icon"]}</span><span style="font-weight:600;">{child["title"]}</span>
<p>{page["description"]}</p>
</a>
'''
    if capture_cards:
        dash_sections.append(("🌍 Capture Analysis", capture_cards))
    
    # Data Explorer
    explorer_cards = ""
    if explorer:
        explorer_cards += '''<a href="explorer.html" class="dash-card">
<span class="emoji">🧪</span><span style="font-weight:600;">Data Explorer</span>
<p>Interactive spatial-spectral workbench</p>
</a>
'''
    if explorer_cards:
        dash_sections.append(("🧪 Data Explorer", explorer_cards))
    
    # Build grouped HTML
    dash_html = ""
    for section_title, cards in dash_sections:
        dash_html += f'''<h3 style="margin-top:30px;margin-bottom:12px;font-size:1em;color:var(--muted);text-transform:uppercase;letter-spacing:0.5px;border-bottom:1px solid var(--table-border);padding-bottom:6px;">{section_title}</h3>
<div class="dash-grid">
{cards}</div>
'''
    
    # Fallback if nothing organized
    if not dash_html:
        dash_html = '<p style="color:var(--muted);padding:20px;">No analysis pages available.</p>'
    
    # ── Find preview images for overview ───────────────────────────────────
    preview_images = []
    # Try L1C natural color first, then L2A products
    for img_path in [
        outdir / "spectral_analysis" / "rhot_rgb_natural.png",
        outdir / "spectral_analysis" / "rhos_rgb_natural.png",
        outdir / "spectral_analysis" / "Rrs_rgb_natural.png",
    ]:
        if img_path.exists():
            preview_images.append(("Natural Color", str(img_path.relative_to(outdir))))
            break  # Just one hero image
    
    # Gallery thumbnails
    gallery_items = []
    gallery_specs = [
        ("spectral_analysis/rhot_rgb_coastal.png", "L1C Coastal"),
        ("spectral_analysis/rhot_rgb_red-edge.png", "L1C Red Edge"),
        ("spectral_analysis/rhot_spectrum_mean.png", "L1C Spectrum"),
        ("masks/mask_rgb.png", "Mask Overview"),
    ]
    for rel_path, label in gallery_specs:
        p = outdir / rel_path
        if p.exists():
            gallery_items.append((rel_path, label))
    
    # Also add L2A gallery items if available
    l2a_gallery = [
        ("spectral_analysis/rhos_rgb_natural.png", "MACHI RHOS"),
        ("spectral_analysis/Rrs_rgb_natural.png", "OC-SMART RRS"),
    ]
    for rel_path, label in l2a_gallery:
        p = outdir / rel_path
        if p.exists():
            gallery_items.append((rel_path, label))
    # Add per-AC comparison diffs if available
    for ac_lower in ("ocsmart", "machi"):
        diff_path = f"comparison/comparison_rgb_diff_{ac_lower}.png"
        p = outdir / diff_path
        if p.exists():
            gallery_items.append((diff_path, f"L1C−L2A Diff ({ac_lower.upper()})"))
    
    # Hero image section
    hero_html = ""
    if preview_images:
        label, src = preview_images[0]
        hero_html = f'''<div class="overview-hero">
<img src="{src}" alt="{label}">
</div>
'''
    
    # Quick stats bar — prefer mask-derived values when available
    if mask_summary:
        cloud_pct = mask_summary.get('cloud_percent', 0)
    else:
        cloud_pct = meta.get('cloud_pixels_percentage', 0) or 0
    lines = meta.get('lines', meta.get('lines_raw', '?'))
    samples = meta.get('samples_raw', meta.get('samples', '?'))
    stats_bar = f'''<div class="stat-row">
<div class="stat-card"><span class="stat-value">{lines}×{samples}</span><div class="stat-label">Pixels</div></div>
<div class="stat-card"><span class="stat-value">{meta.get('bands', meta.get('bands_raw','?'))}</span><div class="stat-label">Bands</div></div>
<div class="stat-card"><span class="stat-value">{meta.get('area',0):.1f}</span><div class="stat-label">km²</div></div>
<div class="stat-card"><span class="stat-value">{meta.get('gsd_along',0):.0f}m</span><div class="stat-label">GSD</div></div>
<div class="stat-card"><span class="stat-value">{cloud_pct:.1f}%</span><div class="stat-label">Cloud</div></div>
<div class="stat-card"><span class="stat-value">{meta.get('solar_zenith_angle',0):.1f}°</span><div class="stat-label">S. Zenith</div></div>
</div>
'''
    
    # Mask summary with quality meter
    mask_section = ""
    if mask_summary:
        cw = mask_summary['clear_water_percent']
        cloud = mask_summary['cloud_percent']
        land = mask_summary['land_percent']
        shadow = mask_summary['saturated_percent']
        quality_label = "Excellent" if cw > 70 else "Good" if cw > 40 else "Poor"
        quality_color = "#50fa7b" if cw > 70 else "#ff9f43" if cw > 40 else "#ff6b6b"
        mask_section = f'''<h2>🎭 Pixel Classification</h2>
<div style="background:var(--card);border:1px solid var(--figure-border);border-radius:10px;padding:16px;">
<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
<span style="font-weight:600;">Scene Quality:</span>
<span style="color:{quality_color};font-weight:700;">{quality_label} — {cw:.1f}% water</span>
</div>
<div class="quality-meter">
<div class="clear" style="width:{cw:.1f}%;"></div>
</div>
<div style="display:flex;gap:16px;margin-top:12px;font-size:0.85em;flex-wrap:wrap;">
<div><span style="color:#50fa7b;">●</span> Water: <b>{cw:.1f}%</b></div>
<div><span style="color:#ff9f43;">●</span> Cloud: <b>{cloud:.1f}%</b></div>
<div><span style="color:#bd93f9;">●</span> Land: <b>{land:.1f}%</b></div>
<div><span style="color:#6272a4;">●</span> Shadow: <b>{shadow:.1f}%</b></div>
</div>
<p style="font-size:0.8em;color:var(--muted);margin-top:10px;margin-bottom:0;">OC-SMART pixel_flags. {mask_summary['clear_water_pixels']:,} clear-water pixels available for bio-optical products. Categories may overlap (e.g. cloud shadow is also classified as cloud), so percentages may sum to &gt;100%.</p>
</div>
'''
    
    # Gallery section
    gallery_html = ""
    if gallery_items:
        gallery_html = "<h2>📷 Analysis Previews</h2>\n<div class=\"preview-grid\">\n"
        for src, label in gallery_items[:6]:  # Limit to 6
            gallery_html += f'''<a href="{src}" class="preview-item" target="_blank">
<img src="{src}" alt="{label}" loading="lazy">
<div class="preview-label">{label}</div>
</a>
'''
        gallery_html += "</div>\n"
    
    # Spectral stats (compact)
    spectral_table = "<h2>📊 Spectral Products</h2>\n<table>\n<tr><th>Product</th><th>Bands</th><th>Shape</th><th>Mean</th><th>Std</th></tr>\n"
    for product, s in stats.items():
        shape_str = f"{s['shape'][0]}×{s['shape'][1]}×{s['shape'][2]}" if 'shape' in s else "N/A"
        spectral_table += f"<tr><td><b>{product}</b></td><td>{s.get('bands','N/A')}</td><td>{shape_str}</td><td>{s.get('mean',0):.4f}</td><td>{s.get('std',0):.4f}</td></tr>\n"
    spectral_table += "</table>\n"
    
    # BGC summary (more compact)
    bgc_table = ""
    if bgc_stats:
        bgc_table = "<h2>🧪 BGC Products</h2>\n<table>\n<tr><th>AC</th><th>Variable</th><th>Min</th><th>Max</th><th>Mean</th></tr>\n"
        for ac_name, ac_vars in bgc_stats.items():
            for var, s in ac_vars.items():
                bgc_table += f"<tr><td>{ac_name.upper()}</td><td>{var}</td><td>{s['min']:.4f}</td><td>{s['max']:.4f}</td><td>{s['mean']:.4f}</td></tr>\n"
        bgc_table += "</table>\n"
    
    map_html = ""
    if footprint:
        safe_name = granule_name.replace(" ", "_").replace("/", "_")
        dl_links = f'''<p style="font-size:0.85em; color:var(--muted); margin-top:8px;">
  <a href="{safe_name}.geojson" download style="color:var(--accent);">⬇️ GeoJSON</a>
  &nbsp;•&nbsp;
  <a href="{safe_name}.wkt" download style="color:var(--accent);">⬇️ WKT</a>
  &nbsp;•&nbsp;
  <a href="{safe_name}.shp" download style="color:var(--accent);">⬇️ Shapefile</a>
</p>'''
        map_html = f'''<div id="map" data-lat="{lat}" data-lon="{lon}" data-footprint='{_json.dumps(footprint)}'>
  <noscript><p style="padding:10px;">Interactive map requires JavaScript.</p></noscript>
</div>
{dl_links}'''
    else:
        map_html = f'''<p style="color:var(--muted);padding:20px;">No footprint data available.</p>'''

    resolved_name = _resolve_location_name(meta, granule_name)
    capture_name = meta.get('location_description', granule_name)
    if resolved_name and resolved_name != capture_name:
        capture_title = f"{resolved_name} | {capture_name}"
    else:
        capture_title = resolved_name or capture_name or "HYPSO-2 Capture"
    mission_status = _build_mission_status(meta, mask_summary, ac_registry or {})
    
    # Capture summary details
    from datetime import datetime, timezone
    acquired_str = meta.get('timestamp_acquired_string', '')
    lat_val = meta.get('target_latitude', meta.get('latitude', 0))
    lon_val = meta.get('target_longitude', meta.get('longitude', 0))
    location_desc = meta.get('location_description', 'Unknown')
    
    # Time difference
    time_ago = ""
    if isinstance(acquired_str, str) and len(acquired_str) > 10:
        try:
            ts_clean = acquired_str.split('+')[0].strip() if '+' in acquired_str else acquired_str.strip()
            acquired_dt = datetime.strptime(ts_clean, '%Y-%m-%d %H:%M:%S')
            acquired_dt = acquired_dt.replace(tzinfo=timezone.utc)
            now = datetime.now(timezone.utc)
            delta = now - acquired_dt
            days = delta.days
            hours = delta.seconds // 3600
            minutes = (delta.seconds % 3600) // 60
            if days > 0:
                time_ago = f"{days} days, {hours}h ago"
            elif hours > 0:
                time_ago = f"{hours}h {minutes}m ago"
            else:
                time_ago = f"{minutes}m ago"
        except Exception:
            time_ago = ""
    
    capture_summary = f"""<div style="background:var(--card);border:1px solid var(--figure-border);border-radius:8px;padding:14px 16px;">
<p style="margin:0 0 10px;font-weight:600;font-size:1.05em;">📋 Capture Summary</p>
<table class="meta-table" style="margin:0;">
<tr><th style="width:120px;">Granule</th><td><code>{granule_name}</code></td></tr>
<tr><th>Location</th><td>{location_desc} ({lat_val:.3f}°N, {lon_val:.3f}°E)</td></tr>
<tr><th>Acquired</th><td>{meta.get('timestamp_acquired_string','N/A')} <span style="color:var(--muted);font-size:0.9em;">({time_ago})</span></td></tr>
<tr><th>Geometry</th><td>{meta.get('samples_raw','?')} × {meta.get('lines','?')} px &nbsp;•&nbsp; {meta.get('bands', meta.get('bands_raw','?'))} bands &nbsp;•&nbsp; {meta.get('area',0):.1f} km²</td></tr>
<tr><th>Processed</th><td>{proc_ts_str}</td></tr>
</table>
</div>"""
    
    top_block = ""
    if hero_html and (stats_bar or mission_status):
        top_block = f'''<div class="overview-top-block">
<div class="overview-info-col">
{capture_summary}
{stats_bar}
{mission_status}
</div>
<div>{hero_html}</div>
</div>'''
    elif hero_html:
        top_block = hero_html
    else:
        top_block = stats_bar + mission_status
    
    # Build title: location name big, capture name as subtitle
    resolved_name = _resolve_location_name(meta, granule_name)
    capture_name = meta.get('location_description', granule_name)
    ts_acquired = meta.get('timestamp_acquired_string', '')
    # Format as "YYYY-MM-DD HH:MM UTC"
    if ts_acquired and len(ts_acquired) >= 19:
        ts_display = ts_acquired[:19].replace('T', ' ') + " UTC"
    else:
        ts_display = ts_acquired[:16] if ts_acquired else ""
    if resolved_name and resolved_name != capture_name:
        title_block = f"""<h1>{resolved_name}</h1>
<p class="capture-subtitle">🛰️ {capture_name} &nbsp;|&nbsp; {ts_display}</p>"""
    else:
        title_block = f"<h1>🛰️ {capture_name}</h1>"

    index_body = f"""{title_block}

{top_block}

<h2>🗺️ Capture Location</h2>
{map_html}

{mask_section}
"""
    
    # Load coastline geojson for inlining in the overview page
    coast_geojson = None
    coast_path = outdir / "world_coastlines.geojson"
    if coast_path.exists():
        with open(coast_path) as fh:
            coast_geojson = _json.load(fh)
    
    with open(outdir / "index.html", "w") as fh:
        fh.write(_page_wrap(index_body, "Overview", "index", nav_tree, "", include_map=True, granule_name=granule_name, timestamp=timestamp, breadcrumbs="Capture", coast_geojson=coast_geojson))
    print(f"  Report: {outdir / 'index.html'}")
    
    # ── 2. Build individual product pages ──────────────────────────────────
    for page_key, info in pages.items():
        page_type = info.get("page_type", "analysis")
        subdir = info.get("subdir", "")
        filename = info.get("filename", f"{page_key}.html")
        product_key = info.get("product_key")
        
        # Determine output path
        if subdir:
            ac_dir = outdir / subdir
            ac_dir.mkdir(exist_ok=True)
            filepath = ac_dir / filename
            base = "../"
        else:
            filepath = outdir / filename
            base = ""
        breadcrumbs = _build_breadcrumbs(page_key, ac_registry, base)
        
        # ── Build page content based on page type ────────────────────────────
        if page_type == "metadata":
            # Metadata page: no figures, full NetCDF global attributes
            product_meta = product_metadata.get(product_key, {})
            meta_html = _build_metadata_table(product_meta) if product_meta else '<p style="color:var(--muted)">No metadata available.</p>'
            tab_bar = _build_product_tab_bar(page_key, "metadata")
            body = f"""<h1>{info['icon']} {info['title']}</h1>
{tab_bar}
<p style="margin-top:-10px;">{info['description']}</p>

{meta_html}
"""
            has_charts = False
            
        elif page_type == "variables":
            # Variables page: stats + figures + variable listing table
            figures_html, has_charts = _build_figures_section(page_key, outdir, info.get("figures", []), base)
            stats_panel_html = _build_stats_panel(page_key, stats, bgc_stats, iop_info, mask_summary)
            dl_html = _build_download_links(page_key, outdir, base)
            product_stats_html = _build_product_stats_row(page_key, product_metadata, product_key, meta)
            
            # Variable listing table
            var_list = product_variables.get(product_key, [])
            var_table = _build_variable_table(var_list)
            
            # QC section
            qc_data = qc_flags.get(product_key, {})
            qc_section = _build_qc_section_for_product(qc_data, page_key)
            tab_bar = _build_product_tab_bar(page_key, "variables")
            
            body_parts = [f"""<h1>{info['icon']} {info['title']}</h1>
{tab_bar}
<p style="margin-top:-10px;">{info['description']}</p>
{dl_html}
"""]
            if product_stats_html:
                body_parts.append(product_stats_html)
            if figures_html:
                body_parts.append(f"""<section class="group">
{figures_html}
{stats_panel_html}
</section>
""")
            body_parts.append(f"""<h2>📋 Variables</h2>
{var_table}
""")
            if qc_section:
                body_parts.append(f"""<div id="qc-section">
<h2>🚩 Quality Control Flags</h2>
{qc_section}
</div>""")
            body = "\n".join(body_parts)
            
        elif page_type == "geometry":
            geo_html = _build_geometry_page(meta, product_metadata, ac_registry, tle_info)
            body = f"""<h1>{info['icon']} {info['title']}</h1>
<p style="margin-top:-10px;">{info['description']}</p>

{geo_html}
"""
            has_charts = False
            
        elif page_type == "quality":
            # Merged Quality & Masks page: mask figures + QC tables
            figures_html, has_charts = _build_figures_section(page_key, outdir, info.get("figures", []), base)
            stats_html = _build_stats_panel(page_key, stats, bgc_stats, iop_info, mask_summary)
            dl_html = _build_download_links(page_key, outdir, base)
            qc_html = _build_qc_overview_page(qc_flags)
            
            body_parts = [f"""<h1>{info['icon']} {info['title']}</h1>
<p style="margin-top:-10px;">{info['description']}</p>
{dl_html}
"""]
            if figures_html:
                body_parts.append(f"""<section class="group">
{figures_html}
{stats_html}
</section>
""")
            body_parts.append(f"""<h2>🔍 Per-Product Quality Control Flags</h2>
{qc_html}
""")
            body = "\n".join(body_parts)
            
        else:
            # Analysis page: existing behavior (masks, indices, comparison, etc.)
            figures_html, has_charts = _build_figures_section(page_key, outdir, info.get("figures", []), base)
            stats_html = _build_stats_panel(page_key, stats, bgc_stats, iop_info, mask_summary)
            dl_html = _build_download_links(page_key, outdir, base)
            
            # Skip analysis pages with no figures
            if not figures_html:
                continue
            
            body = f"""<h1>{info['icon']} {info['title']}</h1>
<p style="margin-top:-10px;">{info['description']}</p>
{dl_html}

<section class="group">
{figures_html}
{stats_html}
</section>
"""
        
        with open(filepath, "w") as fh:
            fh.write(_page_wrap(body, info['title'], page_key, nav_tree, base, include_plotly=has_charts, granule_name=granule_name, timestamp=timestamp, breadcrumbs=breadcrumbs))
        print(f"  Report: {filepath}")
    
    # ── 3. Build downloads page ────────────────────────────────────────────
    if products:
        tle_path = outdir / f"{granule_name}.tle" if tle_info else None
        if tle_path and not tle_path.exists():
            tle_path = None
        downloads_body = _build_downloads_body(products, outdir, base="", granule_name=granule_name, tle_path=tle_path)
        if downloads_body:
            dl_page = f"""<h1>📦 Data Downloads</h1>
<p style="margin-top:-10px;">Source data products, footprint exports, and analysis outputs for this capture.</p>

{downloads_body}
"""
            breadcrumbs = _build_breadcrumbs("downloads", ac_registry, "")
            with open(outdir / "downloads.html", "w") as fh:
                fh.write(_page_wrap(dl_page, "Data Downloads", "downloads", nav_tree, "", granule_name=granule_name, timestamp=timestamp, breadcrumbs=breadcrumbs))
            print(f"  Report: {outdir / 'downloads.html'}")
    
    # ── 4. Build metadata page ─────────────────────────────────────────────
    meta_page_body = _build_capture_metadata_page(meta, granule_name)
    if meta_page_body:
        meta_page = f"""<h1>📋 Capture Metadata</h1>
<p style="margin-top:-10px;">Complete capture metadata and processing parameters.</p>

{meta_page_body}
"""
        breadcrumbs = _build_breadcrumbs("metadata", ac_registry, "")
        with open(outdir / "metadata.html", "w") as fh:
            fh.write(_page_wrap(meta_page, "Capture Metadata", "metadata", nav_tree, "", granule_name=granule_name, timestamp=timestamp, breadcrumbs=breadcrumbs))
        print(f"  Report: {outdir / 'metadata.html'}")
    
    # ── 5. Build provenance page ───────────────────────────────────────────
    prov_body = _build_provenance_page(meta, product_metadata, products)
    if prov_body:
        prov_page = f"""<h1>📋 Processing Provenance</h1>
<p style="margin-top:-10px;">Processing history, product hierarchy, and analysis pipeline for this capture.</p>

{prov_body}
"""
        breadcrumbs = _build_breadcrumbs("provenance", ac_registry, "")
        with open(outdir / "provenance.html", "w") as fh:
            fh.write(_page_wrap(prov_page, "Processing Provenance", "provenance", nav_tree, "", granule_name=granule_name, timestamp=timestamp, breadcrumbs=breadcrumbs))
        print(f"  Report: {outdir / 'provenance.html'}")
    
    # ── 6. Build info page ─────────────────────────────────────────────────
    info_body = _build_info_page(meta, product_metadata, granule_name)
    if info_body:
        info_page = f"""<h1>ℹ️ Information</h1>
<p style="margin-top:-10px;">Documentation and resources for working with HYPSO-2 data.</p>

{info_body}
"""
        breadcrumbs = _build_breadcrumbs("info", ac_registry, "")
        with open(outdir / "info.html", "w") as fh:
            fh.write(_page_wrap(info_page, "Information", "info", nav_tree, "", granule_name=granule_name, timestamp=timestamp, breadcrumbs=breadcrumbs))
        print(f"  Report: {outdir / 'info.html'}")
    
    # ── 7. Build contact page ──────────────────────────────────────────────
    contact_body = _build_contact_page(meta, product_metadata)
    if contact_body:
        contact_page = f"""<h1>📧 Contact</h1>
<p style="margin-top:-10px;">Data provider information and mission details.</p>

{contact_body}
"""
        breadcrumbs = _build_breadcrumbs("contact", ac_registry, "")
        with open(outdir / "contact.html", "w") as fh:
            fh.write(_page_wrap(contact_page, "Contact", "contact", nav_tree, "", granule_name=granule_name, timestamp=timestamp, breadcrumbs=breadcrumbs))
        print(f"  Report: {outdir / 'contact.html'}")
    
    # ── 8. Build citation page ─────────────────────────────────────────────
    cite_body = _build_citation_page(meta, product_metadata, products, granule_name)
    if cite_body:
        cite_page = f"""<h1>📚 Cite This Dataset</h1>
<p style="margin-top:-10px;">BibTeX and formatted citations for this HYPSO-2 capture.</p>

{cite_body}
"""
        breadcrumbs = _build_breadcrumbs("citation", ac_registry, "")
        with open(outdir / "citation.html", "w") as fh:
            fh.write(_page_wrap(cite_page, "Cite This Dataset", "citation", nav_tree, "", granule_name=granule_name, timestamp=timestamp, breadcrumbs=breadcrumbs))
        print(f"  Report: {outdir / 'citation.html'}")
