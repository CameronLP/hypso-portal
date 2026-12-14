"""Pins and regions of interest (TODO 48, 49): points and areas (rectangles, polygons) that a signed-in person keeps in their account.

One list for both: a place is a GeoJSON Point or a Polygon (one ring, no holes), with a name, a colour and a note. Each can be
watched: when the catalog gets a capture whose footprint covers it (a point inside, an area overlapping), the person gets a
message in their inbox. Who has no account keeps markers in the browser only (the site does that).

The captures a place was told about are kept with it, so a capture is told once, also when it comes into the catalog after
newer ones; a new place, or one moved, knows the captures there at that moment and is told only of later ones.

A place can be locked: its shape and place are then not changed (dragging a pin, editing corners) until it is unlocked;
name, colour, note and watching still can be.

Coordinates are longitude, latitude in degrees, as GeoJSON. Areas across the antimeridian are not supported (refused).
"""
from __future__ import annotations

import json
import re

from portal.web.accounts import AccountError

SCHEMA = """
CREATE TABLE IF NOT EXISTS own_places (id INTEGER PRIMARY KEY, user INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL, shape TEXT NOT NULL, geometry TEXT NOT NULL, colour TEXT NOT NULL DEFAULT '#e4572e', note TEXT NOT NULL DEFAULT '',
    watch INTEGER NOT NULL DEFAULT 0, told TEXT NOT NULL DEFAULT '[]', created REAL NOT NULL, changed REAL NOT NULL);
CREATE INDEX IF NOT EXISTS own_places_user ON own_places (user);
"""
SHAPES = ("point", "box", "polygon")
MOST = 200                  # places per person
MOST_POINTS = 1000          # corners of one area
COLOUR = re.compile(r"#[0-9a-fA-F]{6}")


# ---- geometry (plain lon/lat; enough for footprints of some hundred km)
def _inside(ring, x: float, y: float) -> bool:
    hit = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:] + ring[:1]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit


def _cross(a, b, c, d) -> bool:
    o = lambda p, q, r: (q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0])  # noqa: E731
    return o(a, b, c) * o(a, b, d) < 0 and o(c, d, a) * o(c, d, b) < 0


def _rings(geometry: dict) -> list:
    """The outer rings of a Polygon or MultiPolygon, without the repeated last point."""
    polys = geometry["coordinates"] if geometry["type"] == "MultiPolygon" else [geometry["coordinates"]]
    return [[tuple(p[:2]) for p in poly[0][:-1] if p] for poly in polys if poly and poly[0]]


def covers(footprint: dict, geometry: dict) -> bool:
    """Whether a capture's footprint (Polygon or MultiPolygon) covers a point, or overlaps an area."""
    if not footprint or footprint.get("type") not in ("Polygon", "MultiPolygon"):
        return False
    rings = _rings(footprint)
    if geometry["type"] == "Point":
        x, y = geometry["coordinates"][:2]
        return any(_inside(r, x, y) for r in rings)
    area = _rings(geometry)[0]
    for r in rings:
        if any(_inside(r, *p) for p in area) or any(_inside(area, *p) for p in r):
            return True
        edges = list(zip(r, r[1:] + r[:1]))
        if any(_cross(a, b, c, d) for c, d in zip(area, area[1:] + area[:1]) for a, b in edges):
            return True
    return False


def clean_geometry(shape: str, geometry) -> dict:
    if shape not in SHAPES:
        raise AccountError("shape: point, box or polygon")
    if not isinstance(geometry, dict):
        raise AccountError("geometry: GeoJSON")
    number = lambda v: isinstance(v, (int, float)) and not isinstance(v, bool) and v == v  # noqa: E731

    def point(p):
        if not isinstance(p, list) or len(p) < 2 or not number(p[0]) or not number(p[1]) or not -180 <= p[0] <= 180 or not -90 <= p[1] <= 90:
            raise AccountError("coordinates: longitude -180 to 180, latitude -90 to 90")
        return [round(float(p[0]), 6), round(float(p[1]), 6)]

    if shape == "point":
        if geometry.get("type") != "Point":
            raise AccountError("a point is a GeoJSON Point")
        return {"type": "Point", "coordinates": point(geometry.get("coordinates"))}
    c = geometry.get("coordinates")
    if geometry.get("type") != "Polygon" or not isinstance(c, list) or len(c) != 1 or not isinstance(c[0], list):
        raise AccountError("an area is a GeoJSON Polygon with one ring")
    ring = [point(p) for p in c[0]]
    if ring and ring[0] != ring[-1]:
        ring.append(ring[0])
    if not 4 <= len(ring) <= MOST_POINTS + 1:
        raise AccountError(f"an area has 3 to {MOST_POINTS} corners")
    xs = [p[0] for p in ring]
    if max(xs) - min(xs) > 180:
        raise AccountError("areas across the antimeridian (180°) are not supported: make two")
    return {"type": "Polygon", "coordinates": [ring]}


class OwnPlaces:
    def __init__(self, accounts):
        self.accounts, self.clock = accounts, accounts.clock
        with accounts._db() as db:
            db.executescript(SCHEMA)
            if "locked" not in {r[1] for r in db.execute("PRAGMA table_info(own_places)")}:      # added 2026-12-09
                db.execute("ALTER TABLE own_places ADD COLUMN locked INTEGER NOT NULL DEFAULT 0")

    @staticmethod
    def _row(r) -> dict:
        return {"id": r["id"], "name": r["name"], "shape": r["shape"], "geometry": json.loads(r["geometry"]), "colour": r["colour"],
                "note": r["note"], "watch": bool(r["watch"]), "locked": bool(r["locked"]), "created": r["created"], "changed": r["changed"]}

    def list(self, user: dict) -> list[dict]:
        with self.accounts._db() as db:
            return [self._row(r) for r in db.execute("SELECT * FROM own_places WHERE user = ? ORDER BY lower(name), id", (user["id"],))]

    @staticmethod
    def _texts(data: dict, now: dict | None = None) -> dict:
        now = now or {}
        out = {}
        for key, most in (("name", 80), ("note", 1000)):
            if key in data:
                if not isinstance(data[key], str):
                    raise AccountError(f"{key}: text")
                out[key] = data[key].strip()[:most]
        if "name" in out and not out["name"]:
            raise AccountError("a place needs a name")
        if "colour" in data:
            if not isinstance(data["colour"], str) or not COLOUR.fullmatch(data["colour"]):
                raise AccountError("colour: #rrggbb")
            out["colour"] = data["colour"].lower()
        if "watch" in data:
            out["watch"] = int(bool(data["watch"]))
        if "locked" in data:
            out["locked"] = int(bool(data["locked"]))
        if "geometry" in data or "shape" in data:
            out["shape"] = data.get("shape", now.get("shape"))
            out["geometry"] = json.dumps(clean_geometry(out["shape"], data.get("geometry", now.get("geometry"))))
        return out

    def add(self, user: dict, data: dict, known=None) -> int:
        """known: {capture: footprint} of the catalog now; the place is told only of captures not among these."""
        return self.add_many(user, [data], known)[0]

    def add_many(self, user: dict, items, known=None) -> list[int]:
        if not isinstance(items, list) or not items:
            raise AccountError("no places")
        rows = []
        for data in items:
            if not isinstance(data, dict):
                raise AccountError("a place is an object")
            t = self._texts({"name": data.get("name") or "", "note": data.get("note") or "", "colour": data.get("colour") or "#e4572e",
                             "watch": data.get("watch", False), "shape": data.get("shape"), "geometry": data.get("geometry")})
            rows.append(t)
        with self.accounts._db() as db:
            have = db.execute("SELECT count(*) FROM own_places WHERE user = ?", (user["id"],)).fetchone()[0]
            if have + len(rows) > MOST:
                raise AccountError(f"at most {MOST} places")
            ids = []
            for t in rows:
                told = json.dumps(self._covering(json.loads(t["geometry"]), known))
                ids.append(db.execute("INSERT INTO own_places (user, name, shape, geometry, colour, note, watch, told, created, changed) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
                                      (user["id"], t["name"], t["shape"], t["geometry"], t["colour"], t["note"], t["watch"], told, self.clock(), self.clock())).lastrowid)
        return ids

    def _mine(self, db, user: dict, place) -> dict:
        row = db.execute("SELECT * FROM own_places WHERE id = ? AND user = ?", (place, user["id"])).fetchone() if isinstance(place, int) and not isinstance(place, bool) else None
        if row is None:
            raise AccountError("no such place")
        return self._row(row)

    def change(self, user: dict, data: dict, known=None) -> None:
        with self.accounts._db() as db:
            now = self._mine(db, user, data.get("id"))
            t = self._texts({k: v for k, v in data.items() if k != "id"}, now)
            if not t:
                return
            if "geometry" in t and t.get("locked", now["locked"]) and json.loads(t["geometry"]) != now["geometry"]:
                raise AccountError(f"{now['name']} is locked: unlock it to move it")
            if "geometry" in t:                 # moved: told of what is there now, so not of old captures
                t["told"] = json.dumps(self._covering(json.loads(t["geometry"]), known))
            db.execute(f"UPDATE own_places SET {', '.join(f'{k} = ?' for k in t)}, changed = ? WHERE id = ?", (*t.values(), self.clock(), now["id"]))

    def delete(self, user: dict, place) -> None:
        with self.accounts._db() as db:
            self._mine(db, user, place)
            db.execute("DELETE FROM own_places WHERE id = ?", (place,))

    @staticmethod
    def _covering(geometry: dict, known) -> list[str]:
        return sorted(name for name, fp in (known or {}).items() if covers(fp, geometry))

    # ---- watching
    def watch(self, footprints: dict, hidden_for) -> int:
        """Tell the people of watched places about captures there that are new to the place. footprints: {capture:
        footprint}; hidden_for(user dict) -> captures that person does not see. Returns the number of messages."""
        sent = 0
        with self.accounts._db() as db:
            rows = db.execute("SELECT p.id, p.user, p.name, p.geometry, p.told, u.name AS who, u.role FROM own_places p JOIN users u ON u.id = p.user "
                              "WHERE p.watch = 1 AND u.enabled = 1").fetchall()
        hidden = {}
        for r in rows:
            if r["user"] not in hidden:
                hidden[r["user"]] = hidden_for({"id": r["user"], "name": r["who"], "role": r["role"]})
            told = set(json.loads(r["told"]))
            geometry = json.loads(r["geometry"])
            new = sorted(n for n, fp in footprints.items() if n not in told and n not in hidden[r["user"]] and covers(fp, geometry))
            if not new:
                continue
            what = "pin" if geometry["type"] == "Point" else "region"
            text = f"New capture over your {what} {r['name']}: {new[0]}" if len(new) == 1 else f"{len(new)} new captures over your {what} {r['name']}"
            link = f"#/captures/{new[0]}" if len(new) == 1 else f"#/captures?mine={r['id']}"
            with self.accounts._db() as db:
                self.accounts._tell(db, [r["user"]], text, link, "places")
                db.execute("UPDATE own_places SET told = ? WHERE id = ?", (json.dumps(sorted(told | set(new))), r["id"]))
            sent += 1
        return sent
