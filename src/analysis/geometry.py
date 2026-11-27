"""3D viewing geometry visualization — satellite, sun, target, Earth."""

import numpy as np
import json


def build_geometry_chart(lat, lon, sat_zenith, sat_azimuth, solar_zenith, solar_azimuth,
                         alt_km=400, Re=6371, title="Viewing Geometry"):
    """Generate an interactive 3D Plotly scene showing Earth, target, satellite, sun.
    
    Returns an HTML/JS snippet that renders the scene inline.
    """
    lat_rad = np.radians(lat)
    lon_rad = np.radians(lon)
    sat_z = np.radians(sat_zenith)
    sat_a = np.radians(sat_azimuth)
    sun_z = np.radians(solar_zenith)
    sun_a = np.radians(solar_azimuth)
    
    # Target ECEF on surface
    tx = Re * np.cos(lat_rad) * np.cos(lon_rad)
    ty = Re * np.cos(lat_rad) * np.sin(lon_rad)
    tz = Re * np.sin(lat_rad)
    target = np.array([tx, ty, tz])
    
    # Local ENU basis at target
    East = np.array([-np.sin(lon_rad), np.cos(lon_rad), 0.0])
    North = np.array([-np.sin(lat_rad)*np.cos(lon_rad), -np.sin(lat_rad)*np.sin(lon_rad), np.cos(lat_rad)])
    Up = np.array([np.cos(lat_rad)*np.cos(lon_rad), np.cos(lat_rad)*np.sin(lon_rad), np.sin(lat_rad)])
    
    # Slant range from target to satellite
    # (Re+alt)^2 = Re^2 + slant^2 + 2*Re*slant*cos(sat_zenith)
    a = 1.0
    b = 2 * Re * np.cos(sat_z)
    c = Re**2 - (Re + alt_km)**2
    slant = (-b + np.sqrt(max(b*b - 4*a*c, 0))) / (2*a)
    
    # Satellite ECEF
    E_comp = np.sin(sat_z) * np.sin(sat_a)
    N_comp = np.sin(sat_z) * np.cos(sat_a)
    U_comp = np.cos(sat_z)
    sat_dir = E_comp * East + N_comp * North + U_comp * Up
    sat = target + slant * sat_dir
    
    # Sun direction (for lighting ray visualization)
    sun_dist = 3 * Re  # arbitrary large distance for viz
    E_sun = np.sin(sun_z) * np.sin(sun_a)
    N_sun = np.sin(sun_z) * np.cos(sun_a)
    U_sun = np.cos(sun_z)
    sun_ray_end = target + sun_dist * (E_sun * East + N_sun * North + U_sun * Up)
    
    # Earth wireframe — latitude circles
    wire_lat = np.arange(-80, 81, 20)
    wire_lon = np.linspace(0, 360, 101)
    wireframe_x, wireframe_y, wireframe_z = [], [], []
    
    for wlat in wire_lat:
        wlat_r = np.radians(wlat)
        circle_x = Re * np.cos(wlat_r) * np.cos(np.radians(wire_lon))
        circle_y = Re * np.cos(wlat_r) * np.sin(np.radians(wire_lon))
        circle_z = Re * np.sin(wlat_r) * np.ones_like(wire_lon)
        wireframe_x.extend(circle_x.tolist() + [None])
        wireframe_y.extend(circle_y.tolist() + [None])
        wireframe_z.extend(circle_z.tolist() + [None])
    
    # Earth wireframe — longitude meridians
    wire_lon_step = np.arange(0, 360, 30)
    wire_lat_pts = np.linspace(-90, 90, 101)
    for wlon in wire_lon_step:
        wlon_r = np.radians(wlon)
        merid_x = Re * np.cos(np.radians(wire_lat_pts)) * np.cos(wlon_r)
        merid_y = Re * np.cos(np.radians(wire_lat_pts)) * np.sin(wlon_r)
        merid_z = Re * np.sin(np.radians(wire_lat_pts))
        wireframe_x.extend(merid_x.tolist() + [None])
        wireframe_y.extend(merid_y.tolist() + [None])
        wireframe_z.extend(merid_z.tolist() + [None])
    
    # Build Plotly traces
    traces = []
    
    # 1. Earth wireframe
    traces.append({
        "type": "scatter3d",
        "mode": "lines",
        "x": wireframe_x,
        "y": wireframe_y,
        "z": wireframe_z,
        "line": {"color": "#2a4d69", "width": 1},
        "name": "Earth",
        "hoverinfo": "skip",
        "showlegend": False,
    })
    
    # 2. Target point
    traces.append({
        "type": "scatter3d",
        "mode": "markers+text",
        "x": [tx],
        "y": [ty],
        "z": [tz],
        "marker": {"size": 6, "color": "#50fa7b", "symbol": "circle"},
        "text": ["Target"],
        "textposition": "top center",
        "textfont": {"color": "#50fa7b", "size": 10},
        "name": "Target",
        "hovertemplate": f"Target<br>Lat: {lat:.2f}°N<br>Lon: {lon:.2f}°E<extra></extra>",
        "showlegend": True,
    })
    
    # 3. Satellite point
    traces.append({
        "type": "scatter3d",
        "mode": "markers+text",
        "x": [sat[0]],
        "y": [sat[1]],
        "z": [sat[2]],
        "marker": {"size": 5, "color": "#4fc3f7", "symbol": "diamond"},
        "text": ["Satellite"],
        "textposition": "top center",
        "textfont": {"color": "#4fc3f7", "size": 10},
        "name": "Satellite",
        "hovertemplate": f"Satellite<br>Alt: ~{alt_km} km<br>Zenith: {sat_zenith:.1f}°<br>Azimuth: {sat_azimuth:.1f}°<extra></extra>",
        "showlegend": True,
    })
    
    # 4. LOS line (target → satellite)
    traces.append({
        "type": "scatter3d",
        "mode": "lines",
        "x": [tx, sat[0]],
        "y": [ty, sat[1]],
        "z": [tz, sat[2]],
        "line": {"color": "#4fc3f7", "width": 3, "dash": "solid"},
        "name": "LOS",
        "hoverinfo": "skip",
        "showlegend": False,
    })
    
    # 5. Sun ray (target → sun direction)
    traces.append({
        "type": "scatter3d",
        "mode": "lines",
        "x": [tx, sun_ray_end[0]],
        "y": [ty, sun_ray_end[1]],
        "z": [tz, sun_ray_end[2]],
        "line": {"color": "#ffdd57", "width": 3},
        "name": "Sun direction",
        "hoverinfo": "skip",
        "showlegend": False,
    })
    
    # 6. Sun arrowhead
    traces.append({
        "type": "scatter3d",
        "mode": "markers",
        "x": [sun_ray_end[0]],
        "y": [sun_ray_end[1]],
        "z": [sun_ray_end[2]],
        "marker": {"size": 8, "color": "#ffdd57", "symbol": "circle"},
        "name": "Sun",
        "hovertemplate": f"Sun<br>Solar zenith: {solar_zenith:.1f}°<br>Solar azimuth: {solar_azimuth:.1f}°<extra></extra>",
        "showlegend": True,
    })
    
    # 7. Nadir line (target → Earth center)
    traces.append({
        "type": "scatter3d",
        "mode": "lines",
        "x": [tx, 0],
        "y": [ty, 0],
        "z": [tz, 0],
        "line": {"color": "#888888", "width": 1, "dash": "dash"},
        "name": "Nadir",
        "hoverinfo": "skip",
        "showlegend": False,
    })
    
    # Center scene on target, with good zoom
    max_range = max(np.linalg.norm(target), np.linalg.norm(sat), sun_dist) * 1.1
    
    layout = {
        "title": {"text": title, "font": {"size": 16, "color": "#eeeeee"}},
        "paper_bgcolor": "#1e1e1e",
        "plot_bgcolor": "#1e1e1e",
        "font": {"color": "#cccccc"},
        "scene": {
            "xaxis": {
                "title": "X (km)", "backgroundcolor": "#1e1e1e", "gridcolor": "#333",
                "showbackground": True, "zerolinecolor": "#444", "range": [-max_range, max_range],
            },
            "yaxis": {
                "title": "Y (km)", "backgroundcolor": "#1e1e1e", "gridcolor": "#333",
                "showbackground": True, "zerolinecolor": "#444", "range": [-max_range, max_range],
            },
            "zaxis": {
                "title": "Z (km)", "backgroundcolor": "#1e1e1e", "gridcolor": "#333",
                "showbackground": True, "zerolinecolor": "#444", "range": [-max_range, max_range],
            },
            "camera": {
                "eye": {"x": 1.5, "y": 1.5, "z": 1.0},
            },
            "aspectmode": "data",
        },
        "legend": {
            "x": 0.02, "y": 0.98, "bgcolor": "rgba(30,30,30,0.8)", "font": {"color": "#cccccc"},
        },
        "margin": {"l": 0, "r": 0, "t": 50, "b": 0},
        "height": 700,
    }
    
    config = {
        "responsive": True,
        "displayModeBar": True,
        "displaylogo": False,
        "modeBarButtonsToRemove": ["toImage"],
    }
    
    div_id = f"geo3d_{abs(hash(title)) % 100000}"
    
    # Summary stats
    summary = {
        "slant_range_km": float(slant),
        "sat_distance_km": float(np.linalg.norm(sat)),
        "target_distance_km": float(np.linalg.norm(target)),
    }
    
    html = f"""<div id="{div_id}" style="width:100%;max-width:100%;"></div>
<script>
(function(){{
var data = {json.dumps(traces)};
var layout = {json.dumps(layout)};
var config = {json.dumps(config)};
Plotly.newPlot('{div_id}', data, layout, config);
}})();
</script>"""
    
    return html, summary
