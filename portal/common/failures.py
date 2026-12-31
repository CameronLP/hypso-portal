"""Why a capture's processing failed, in plain words.

hypso-workflow writes each step's outcome to the capture's ``state.json`` in the library (``{"l2a.polymer": {"status":
"failed", "error": "ACRunError: ..."}}``). ``of_capture`` reads it and gives, per failed step, what the step is, the
reason as a person can read it, whether trying again can help (True: yes, False: no, None: not known), and the raw error
(for admins). The known failures are in ``RULES``, found by looking at the library's failures (2026-12-08); an unknown one
gets the tool's name and the error's first line. A step that failed only because an earlier one did (no L1C to make the
pictures from) is left out when that earlier step is listed.
"""
from __future__ import annotations

import json
import re
from datetime import datetime, timezone
from pathlib import Path

TOOLS = {"polymer": "POLYMER", "acolite": "ACOLITE", "ocsmart": "OC-SMART", "dps": "DPS", "machi": "MACHI", "srem": "SREM", "toybox": "Toybox"}
LOG_TAIL = 200_000                                   # bytes of the end of capture.log read, for errors the step did not keep
SUN_LIMIT = 70                                       # solar zenith (degrees) above which the water methods find no pixel
GEOREF_DAYS = 30                                     # a capture older than this without indirect georeferencing on the server is not expected to get it
TAKEN = re.compile(r"_(\d{4}-\d\d-\d\dT\d\d-\d\d-\d\d)Z$")      # the time a capture was taken, at the end of its name


def step_name(step: str) -> str:
    """'l2a.polymer.unmasked' -> 'POLYMER (unmasked)'."""
    parts = step.split(".")
    if parts[0] == "fetch":
        return "Fetching the L1A"
    if parts[0] == "l1c":
        return "L1C (calibration and georeferencing)" + (f", {parts[1]}" if len(parts) > 1 else "")
    if parts[0] in ("l2a", "l2b") and len(parts) > 1:
        return TOOLS.get(parts[1], parts[1]) + (f" ({parts[2]})" if len(parts) > 2 else "") + (" L2B" if parts[0] == "l2b" else "")
    return {"images": "Pictures", "record": "Record", "mask": "Masks"}.get(parts[0], step)


def _tool(step: str) -> str:
    parts = step.split(".")
    return TOOLS.get(parts[1], parts[1]) if len(parts) > 1 and parts[0] in ("l2a", "l2b") else ""


def _first(error: str) -> str:
    line = next((x for x in error.splitlines() if x.strip()), "")
    return line[:300]


def age_days(name: str, now: datetime | None = None) -> float | None:
    """Days since the capture was taken, from its name (None when the name has no time)."""
    m = TAKEN.search(name)
    if not m:
        return None
    taken = datetime.strptime(m.group(1), "%Y-%m-%dT%H-%M-%S").replace(tzinfo=timezone.utc)
    return ((now or datetime.now(timezone.utc)) - taken).total_seconds() / 86400


def explain(step: str, error: str, sza: float | None = None, satellite: str = "", log: str = "", age: float | None = None) -> dict:
    """{step, name, reason, again, raw} of one failed step. age: days since the capture was taken."""
    e, tool = error or "", _tool(step)
    out = {"step": step, "name": step_name(step), "raw": _first(e)}

    def say(reason: str, again: bool | None, short: str) -> dict:
        return {**out, "reason": reason, "again": again, "short": short}
    if re.search(r"No space left on device|Errno 28", e):
        return say("The disk was full.", True, "disk full")
    if re.search(r"MemoryError|Cannot allocate memory|exit -9\b|Killed", e):
        return say("The machine ran out of memory.", True, "out of memory")
    if step == "fetch":
        if "no L1A on the server" in e:
            return say("The capture server has no L1A of this capture (yet). It can come later; the capture may also never have been converted.", True, "no L1A on the capture server")
        return say("The capture server could not be reached or did not answer.", True, "capture server not reachable")
    if "no coordinates" in e and ("georeferencing failed" in e or "no indirect georeferencing" in e):
        why = ("No position for the pixels: the capture server has no indirect georeferencing for it, and "
               + ("the satellite's attitude data point off the Earth." if "off the Earth" in e else "the satellite's position and attitude data were not enough for the direct one."))
        if age is not None and age <= GEOREF_DAYS:
            return say(why + " For a recent capture it may still come: a retry helps once the server has it.", True, "no position (no indirect georeferencing)")
        return say(why + (f" The capture is {age:.0f} days old and the server still has none," if age is not None else "")
                   + " so a retry helps only if it is added later.", None, "no position (no indirect georeferencing)")
    node = re.search(r"Could not find node at (metadata/\w+)", e)
    if node:
        return say(f"The L1A file from the capture server lacks part of its metadata ({node.group(1)}), so it could not be read: a retry helps only if the server makes the file again.",
                   None, "incomplete L1A")
    if "wavelengths" in e and ("rad_matrix" in e or "spec_coeffs" in e):
        return say(f"The {satellite + ' ' if satellite else ''}L1A file is in an old format (rad_matrix and spec_coeffs, no wavelengths) that the processing "
                   "could not read then. hypso-package reads it since 2026-12-11 (PR #110), so a retry should work.", True, "old L1A format")
    if step.split(".")[0] in ("images", "record") and "no L1C" in e:
        return {**say("No L1C was made, so this could not be done.", None, "no L1C"), "follows": True}
    if tool and satellite == "HYPSO-1":
        return say(f"{tool} is not set up for HYPSO-1 yet: its atmospheric correction is only developed for HYPSO-2.", False, "not for HYPSO-1 yet")
    if tool == "OC-SMART" and re.search(r"FileNotFoundError.*/anc/\S*\.nc", e + log):
        return say("OC-SMART could not download its weather and ozone data (ancillary) from NASA's ocean data server (NASA OBPG) at that moment. "
                   "The data exist, so trying again should work.", True, "weather data download failed")
    if tool == "OC-SMART" and ("cos_solar_zenith.size" in e + log or "no structured error" in e):
        if sza is not None and sza > SUN_LIMIT:
            return say(f"The sun was too low (solar zenith {sza:.0f}°): OC-SMART needs it under about {SUN_LIMIT}°, so no pixel was left.", False, "sun too low")
        return say("OC-SMART found no pixel it could use: all were masked (cloud, land, saturated or outside its limits).", False, "no usable pixel")
    if tool == "ACOLITE" and re.search(r"ACOLITE \*_L2W\.nc .* found 0", e):
        low = f" The sun was also low (solar zenith {sza:.0f}°)." if sza is not None and sza > SUN_LIMIT else ""
        return say("ACOLITE made no water product: no clear water pixel was left (everything masked as cloud or land)." + low, False, "no clear water")
    if "no valid product was found for" in e:
        return say(f"{tool or 'The method'} found no weather data (ancillary) for the capture's date yet. It usually comes within days to a few weeks: try again later.", True, "no weather data yet")
    if "Timeout on Lockfile" in e:
        return say("Another processing held a shared file too long (the machine was busy).", True, "busy machine")
    if "out of bounds for the coordinate axis" in e:
        return say(f"{tool or 'The method'} met a value outside its tables (an extreme angle or position).", False, "value outside its tables")
    if re.search(r"Errno 2|FileNotFoundError", e) and "input" in e:
        return say("An input file was missing.", None, "input missing")
    return say(f"{tool or step_name(step)} stopped with an error.", None, "error")


def _satellite(folder: Path, record: dict) -> str:
    sat = str((record.get("properties") or {}).get("platform") or "")
    if sat:
        return sat
    if next(folder.glob("HYPSO1_*"), None):
        return "HYPSO-1"
    if next(folder.glob("HYPSO2_*"), None):
        return "HYPSO-2"
    for path in folder.glob("input/*-l1a.nc"):                # nothing made from it yet: the L1A's own instrument attribute
        try:
            import netCDF4
            with netCDF4.Dataset(path) as nc:
                found = re.search(r"HYPSO-[12]", str(getattr(nc, "instrument", "")))
        except (ImportError, OSError, RuntimeError):
            continue
        if found:
            return found.group(0)
    return ""


def of_capture(folder: Path) -> list[dict]:
    """The failed steps of a capture in the library, explained (empty when none failed)."""
    folder = Path(folder)
    try:
        steps = json.loads((folder / "state.json").read_text())
    except (OSError, ValueError):
        return []
    failed = [(k, v) for k, v in steps.items() if isinstance(v, dict) and v.get("status") == "failed"]
    if not failed:
        return []
    try:
        record = json.loads((folder / "capture.json").read_text())
    except (OSError, ValueError):
        record = {}
    sza = (record.get("properties") or {}).get("hypso:solar_zenith")
    if sza is None:
        sza = _sza_from_log(folder)
    log = ""
    if any("no structured error" in str(v.get("error")) for _, v in failed):
        try:
            with open(folder / "capture.log", "rb") as f:
                f.seek(0, 2)
                f.seek(max(0, f.tell() - LOG_TAIL))
                log = f.read().decode("utf-8", "replace")
        except OSError:
            pass
    satellite, age = _satellite(folder, record), age_days(folder.name)
    out = [explain(k, str(v.get("error") or ""), sza, satellite, log, age) for k, v in failed]
    if any(x["step"].startswith(("l1c", "fetch")) for x in out):
        out = [x for x in out if not x.get("follows")]
    return out


def _sza_from_log(folder: Path) -> float | None:
    """The solar zenith of the meta file the capture was fetched with, when there is no record yet."""
    for p in folder.glob("input/*-meta.json"):
        try:
            return float(json.loads(p.read_text())["solar_zenith_angle"])
        except (OSError, ValueError, KeyError, TypeError):
            pass
    return None


def summary(failures: dict[str, list[dict]]) -> str:
    """One line for a request's note: the reasons and how many captures each, the most first."""
    count: dict[str, int] = {}
    for steps in failures.values():
        for key in {f"{x['name']}: {x['short']}" for x in steps}:
            count[key] = count.get(key, 0) + 1
    return "; ".join(f"{k} ({n})" for k, n in sorted(count.items(), key=lambda kv: -kv[1]))
