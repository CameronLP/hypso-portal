"""Fetch and cache TLE (Two-Line Element) data from space-track.org."""

import os
import re
from datetime import datetime, timedelta, timezone
from pathlib import Path

try:
    import requests
except ImportError:
    requests = None

# TLE cache directory (shared across captures)
TLE_CACHE_DIR = Path.home() / ".cache" / "hypso2-analysis" / "tle"


def _get_credentials():
    """Return (identity, password) from env vars or None."""
    identity = os.environ.get("SPACETRACK_IDENTITY") or os.environ.get("SPACETRACK_USER")
    password = os.environ.get("SPACETRACK_PASSWORD") or os.environ.get("SPACETRACK_PASS")
    if identity and password:
        return identity, password
    return None


def _parse_timestamp(ts):
    """Parse various timestamp formats to a UTC datetime."""
    if isinstance(ts, datetime):
        if ts.tzinfo is None:
            return ts.replace(tzinfo=timezone.utc)
        return ts.astimezone(timezone.utc)
    if isinstance(ts, (int, float)):
        return datetime.fromtimestamp(ts, tz=timezone.utc)
    if isinstance(ts, str):
        # Try common formats
        for fmt in ("%Y-%m-%d %H:%M:%S", "%Y-%m-%dT%H:%M:%S", "%Y-%m-%dT%H:%M:%SZ"):
            try:
                # Handle timezone offset
                ts_clean = ts.split("+")[0].split("Z")[0].strip()
                dt = datetime.strptime(ts_clean, fmt)
                return dt.replace(tzinfo=timezone.utc)
            except ValueError:
                continue
    return None


def fetch_tle(catalog_id, timestamp, cache_dir=None):
    """Fetch TLE from space-track.org for a given catalog ID and timestamp.

    Parameters
    ----------
    catalog_id : int or str
        NORAD catalog ID (e.g. 60531).
    timestamp : float, int, or str
        Target epoch (Unix timestamp or ISO string).
    cache_dir : Path, optional
        Directory to cache TLE files. Defaults to ~/.cache/hypso2-analysis/tle.

    Returns
    -------
    dict or None
        {"tle": "line1\nline2", "epoch": "...", "source": "space-track.org"}
        None if unavailable or unauthenticated.
    """
    if requests is None:
        print("  [TLE] requests library not available")
        return None

    target_dt = _parse_timestamp(timestamp)
    if target_dt is None:
        print(f"  [TLE] Could not parse timestamp: {timestamp}")
        return None

    cache_dir = Path(cache_dir) if cache_dir else TLE_CACHE_DIR
    cache_dir.mkdir(parents=True, exist_ok=True)

    # Cache filename: catid_YYYYMMDD.tle
    cache_file = cache_dir / f"{catalog_id}_{target_dt.strftime('%Y%m%d')}.tle"
    if cache_file.exists():
        tle_text = cache_file.read_text().strip()
        if tle_text:
            print(f"  [TLE] Using cached: {cache_file.name}")
            return {"tle": tle_text, "epoch": target_dt.isoformat(), "source": "cache"}

    # Try sources in order: space-track.org (if creds), then Celestrak
    creds = _get_credentials()
    best_tle = None
    source = None

    if creds:
        best_tle = _fetch_space_track(catalog_id, target_dt, cache_file, creds)
        if best_tle:
            source = "space-track.org"

    if not best_tle:
        if not creds:
            print("  [TLE] No space-track credentials available — falling back to Celestrak (latest TLE only)")
        else:
            print("  [TLE] space-track.org query failed — falling back to Celestrak")
        best_tle = _fetch_celestrak(catalog_id, target_dt, cache_file)
        if best_tle:
            source = "celestrak.org (fallback)"
            # Warn if TLE epoch is far from capture time
            tle_epoch = _tle_epoch_to_datetime(best_tle.splitlines()[0])
            if tle_epoch:
                delta_days = abs((target_dt - tle_epoch).total_seconds()) / 86400
                if delta_days > 14:
                    print(f"  [TLE] Warning: TLE epoch is {delta_days:.1f} days from capture. Propagation accuracy may be limited.")

    if best_tle:
        print(f"  [TLE] Fetched and cached from {source}: {cache_file.name}")
        return {"tle": best_tle, "epoch": target_dt.isoformat(), "source": source}

    print("  [TLE] No TLE data available from any source")
    return None


def _fetch_space_track(catalog_id, target_dt, cache_file, creds):
    """Fetch TLE from space-track.org. Returns TLE string or None."""
    base_url = "https://www.space-track.org"
    session = requests.Session()
    try:
        login_resp = session.post(
            f"{base_url}/ajaxauth/login",
            data={"identity": creds[0], "password": creds[1]},
            timeout=30,
        )
        if login_resp.status_code != 200 or "astra" not in login_resp.text.lower():
            print(f"  [TLE] space-track.org login failed (status {login_resp.status_code})")
            return None
    except Exception as e:
        print(f"  [TLE] space-track.org login error: {e}")
        return None

    start = (target_dt - timedelta(days=3)).strftime("%Y-%m-%d")
    end = (target_dt + timedelta(days=3)).strftime("%Y-%m-%d")
    query = (
        f"/basicspacedata/query/class/tle/"
        f"NORAD_CAT_ID/{catalog_id}/"
        f"EPOCH/{start}--{end}/"
        "orderby/EPOCH%20desc/"
        "limit/5/"
        "format/tle"
    )

    try:
        resp = session.get(f"{base_url}{query}", timeout=30)
        if resp.status_code != 200:
            print(f"  [TLE] space-track query failed (status {resp.status_code})")
            return None

        tle_data = resp.text.strip()
        if not tle_data or "No TLE found" in tle_data:
            print("  [TLE] space-track: no TLE data returned")
            return None

        result = _parse_tle_response(tle_data, cache_file, target_dt)
        if result:
            print("  [TLE] space-track.org historical TLE found")
        return result
    except Exception as e:
        print(f"  [TLE] space-track fetch error: {e}")
        return None
    finally:
        try:
            session.post(f"{base_url}/ajaxauth/logout", timeout=10)
        except Exception:
            pass


def _fetch_celestrak(catalog_id, target_dt, cache_file):
    """Fetch TLE from Celestrak closest to target epoch (no auth required).

    Searches +/- 14 days around target_dt and returns the TLE with the
    epoch closest to the capture time.
    """
    start = (target_dt - timedelta(days=14)).strftime("%Y-%m-%d")
    end = (target_dt + timedelta(days=14)).strftime("%Y-%m-%d")
    url = (
        f"https://celestrak.org/NORAD/elements/gp.php"
        f"?CATNR={catalog_id}"
        f"&EPOCH={start}--{end}"
        f"&FORMAT=TLE"
    )
    try:
        resp = requests.get(url, timeout=30)
        if resp.status_code != 200:
            print(f"  [TLE] Celestrak query failed (status {resp.status_code})")
            return None

        tle_data = resp.text.strip()
        if not tle_data or "No TLE found" in tle_data:
            print("  [TLE] Celestrak: no TLE data returned for date range")
            return None

        return _parse_tle_response(tle_data, cache_file, target_dt)
    except Exception as e:
        print(f"  [TLE] Celestrak fetch error: {e}")
        return None


def _tle_epoch_to_datetime(line1):
    """Parse TLE epoch (year + day-of-year) to UTC datetime."""
    try:
        year = int(line1[18:20])
        doy = float(line1[20:32])
        if year < 57:
            year += 2000
        else:
            year += 1900
        from datetime import datetime, timedelta, timezone
        base = datetime(year, 1, 1, 0, 0, 0, tzinfo=timezone.utc)
        return base + timedelta(days=doy - 1)
    except Exception:
        return None


def _parse_tle_response(tle_data, cache_file, target_dt=None):
    """Parse TLE text response and write to cache. Returns best TLE string."""
    lines = [l.strip() for l in tle_data.splitlines() if l.strip()]
    tles = []
    i = 0
    while i < len(lines):
        if lines[i].startswith("1 ") and i + 1 < len(lines) and lines[i + 1].startswith("2 "):
            tles.append(f"{lines[i]}\n{lines[i + 1]}")
            i += 2
        else:
            i += 1

    if not tles:
        tles = ["\n".join(lines)]

    if target_dt and len(tles) > 1:
        # Pick TLE with epoch closest to target
        best_tle = None
        best_delta = None
        for tle in tles:
            line1 = tle.splitlines()[0]
            epoch = _tle_epoch_to_datetime(line1)
            if epoch:
                delta = abs((epoch - target_dt).total_seconds())
                if best_delta is None or delta < best_delta:
                    best_delta = delta
                    best_tle = tle
        if best_tle:
            tle_epoch = _tle_epoch_to_datetime(best_tle.splitlines()[0])
            print(f"  [TLE] Selected epoch {tle_epoch.strftime('%Y-%m-%d %H:%M UTC')} (Δ{best_delta/3600:.1f}h from capture)")
            cache_file.write_text(best_tle)
            return best_tle

    best_tle = tles[0]
    cache_file.write_text(best_tle)
    return best_tle


def format_tle_for_display(tle_dict):
    """Format TLE dict for HTML display."""
    if not tle_dict:
        return "No TLE data available."
    tle_lines = tle_dict["tle"].splitlines()
    formatted = "\n".join(tle_lines)
    return formatted
