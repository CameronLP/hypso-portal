"""Interactive Plotly.js chart generators for HTML reports (no external deps)."""

import json
import numpy as np


def _to_json(arr):
    """Safely convert numpy array to Python list for JSON."""
    if hasattr(arr, 'tolist'):
        arr = arr.tolist()
    return [float(x) if not np.isnan(x) else None for x in arr]


def spectrum_chart(wavelengths, traces, title="Spectrum", x_label="Wavelength (nm)", y_label="Reflectance", height=420):
    """Generate an interactive spectrum chart as HTML/JS snippet.
    
    traces: list of {"name": str, "y": array, "color": str, "width": float}
    """
    wl_json = _to_json(wavelengths)
    
    data_js = []
    for tr in traces:
        y_json = _to_json(tr["y"])
        color = tr.get("color", "#4fc3f7")
        width = tr.get("width", 1.5)
        data_js.append({
            "x": wl_json,
            "y": y_json,
            "mode": "lines",
            "name": tr["name"],
            "line": {"color": color, "width": width},
            "hovertemplate": "%{x:.1f} nm<br>%{y:.5f}<extra>" + tr["name"] + "</extra>"
        })
    
    layout = {
        "paper_bgcolor": "#1e1e1e",
        "plot_bgcolor": "#1e1e1e",
        "font": {"color": "#cccccc"},
        "xaxis": {"title": x_label, "gridcolor": "#333", "zerolinecolor": "#444"},
        "yaxis": {"title": y_label, "gridcolor": "#333", "zerolinecolor": "#444"},
        "hovermode": "x unified",
        "legend": {"orientation": "h", "y": -0.22, "x": 0.5, "xanchor": "center"},
        "margin": {"l": 60, "r": 20, "t": 30, "b": 75},
        "height": height,
    }
    
    config = {"responsive": True, "displayModeBar": True, "displaylogo": False, "modeBar": {"orientation": "v"}}
    
    div_id = f"chart_{abs(hash(title)) % 100000}"
    
    return f"""<div id="{div_id}" style="width:100%;max-width:100%;"></div>
<script>
(function(){{
var data = {json.dumps(data_js)};
var layout = {json.dumps(layout)};
var config = {json.dumps(config)};
Plotly.newPlot('{div_id}', data, layout, config);
}})();
</script>"""


def scatter_chart(x, y, names, title="Scatter Plot", x_label="X", y_label="Y", height=500, log_axes=False):
    """Interactive scatter plot with hover labels."""
    x_json = _to_json(x)
    y_json = _to_json(y)
    
    data_js = [{
        "x": x_json,
        "y": y_json,
        "mode": "markers",
        "type": "scatter",
        "marker": {"size": 3, "opacity": 0.4, "color": "#4fc3f7"},
        "text": names if names else None,
        "hovertemplate": f"{x_label}: %{{x:.3f}}<br>{y_label}: %{{y:.3f}}<extra></extra>"
    }]
    
    layout = {
        "paper_bgcolor": "#1e1e1e",
        "plot_bgcolor": "#1e1e1e",
        "font": {"color": "#cccccc"},
        "xaxis": {"title": x_label, "gridcolor": "#333", "type": "log" if log_axes else "linear"},
        "yaxis": {"title": y_label, "gridcolor": "#333", "type": "log" if log_axes else "linear"},
        "hovermode": "closest",
        "margin": {"l": 70, "r": 20, "t": 30, "b": 60},
        "height": height,
    }
    
    config = {"responsive": True, "displayModeBar": True, "displaylogo": False, "modeBar": {"orientation": "v"}}
    div_id = f"chart_{abs(hash(title)) % 100000}"
    
    return f"""<div id="{div_id}" style="width:100%;max-width:100%;"></div>
<script>
(function(){{
var data = {json.dumps(data_js)};
var layout = {json.dumps(layout)};
var config = {json.dumps(config)};
Plotly.newPlot('{div_id}', data, layout, config);
}})();
</script>"""


def histogram_chart(values, title="Distribution", x_label="Value", y_label="Count", bins=50, height=350):
    """Interactive histogram."""
    v_json = _to_json(values)
    
    data_js = [{
        "x": v_json,
        "type": "histogram",
        "nbinsx": bins,
        "marker": {"color": "#4fc3f7", "line": {"color": "#1e1e1e", "width": 1}},
        "hovertemplate": "%{x:.3f}<br>Count: %{y}<extra></extra>"
    }]
    
    layout = {
        "paper_bgcolor": "#1e1e1e",
        "plot_bgcolor": "#1e1e1e",
        "font": {"color": "#cccccc"},
        "xaxis": {"title": x_label, "gridcolor": "#333"},
        "yaxis": {"title": y_label, "gridcolor": "#333"},
        "margin": {"l": 60, "r": 20, "t": 30, "b": 50},
        "height": height,
        "bargap": 0.05,
    }
    
    config = {"responsive": True, "displayModeBar": False, "displaylogo": False}
    div_id = f"chart_{abs(hash(title)) % 100000}"
    
    return f"""<div id="{div_id}" style="width:100%;max-width:100%;"></div>
<script>
(function(){{
var data = {json.dumps(data_js)};
var layout = {json.dumps(layout)};
var config = {json.dumps(config)};
Plotly.newPlot('{div_id}', data, layout, config);
}})();
</script>"""


def ac_comparison_chart(wavelengths, ac_traces, title="Atmospheric Correction Comparison", height=500):
    """Compare mean spectra from multiple AC processors.
    
    ac_traces: list of {"name": "OC-SMART", "y": array, "color": str}
    """
    wl_json = _to_json(wavelengths)
    
    data_js = []
    colors = ["#ff6b6b", "#4fc3f7", "#50fa7b", "#ff9f43", "#bd93f9"]
    for i, tr in enumerate(ac_traces):
        y_json = _to_json(tr["y"])
        color = tr.get("color", colors[i % len(colors)])
        data_js.append({
            "x": wl_json,
            "y": y_json,
            "mode": "lines",
            "name": tr["name"],
            "line": {"color": color, "width": 1.5},
            "hovertemplate": "%{x:.1f} nm<br>%{y:.5f}<extra>" + tr["name"] + "</extra>"
        })
    
    layout = {
        "paper_bgcolor": "#1e1e1e",
        "plot_bgcolor": "#1e1e1e",
        "font": {"color": "#cccccc"},
        "xaxis": {"title": "Wavelength (nm)", "gridcolor": "#333"},
        "yaxis": {"title": "Rrs (sr⁻¹)", "gridcolor": "#333"},
        "hovermode": "x unified",
        "legend": {"orientation": "h", "y": -0.22, "x": 0.5, "xanchor": "center"},
        "margin": {"l": 60, "r": 20, "t": 30, "b": 75},
        "height": height,
    }
    
    config = {"responsive": True, "displayModeBar": True, "displaylogo": False, "modeBar": {"orientation": "v"}}
    div_id = f"chart_{abs(hash(title)) % 100000}"
    
    return f"""<div id="{div_id}" style="width:100%;max-width:100%;"></div>
<script>
(function(){{
var data = {json.dumps(data_js)};
var layout = {json.dumps(layout)};
var config = {json.dumps(config)};
Plotly.newPlot('{div_id}', data, layout, config);
}})();
</script>"""
