import json
import sqlite3

from portal import places


def test_names():
    assert places.name_of({"address": {"city": "Venice", "state": "Veneto", "country": "Italy"}}) == "Venice, Italy"
    assert places.name_of({"address": {"state": "Maryland", "country": "United States"}}) == "Maryland, United States"


def test_open_water_takes_the_nearest():
    def ask(lat, lon):
        return {"address": {"town": "Coast", "country": "X"}} if lon > 10.2 else None
    assert places.find(0, 10, ask) == "Near Coast, X"
    assert places.find(0, -100, ask) == ""


def test_each_place_is_asked_once(tmp_path):
    db = sqlite3.connect(tmp_path / "catalog.sqlite")
    db.executescript("CREATE TABLE captures (name TEXT, lat REAL, lon REAL); CREATE TABLE dataset_captures (dataset TEXT, capture TEXT, folder TEXT);")
    for name, lat in (("a", 45.001), ("b", 45.002), ("c", None)):
        db.execute("INSERT INTO captures VALUES (?, ?, 12)", (name, lat))
        db.execute("INSERT INTO dataset_captures VALUES ('d', ?, ?)", (name, str(tmp_path / name)))
    db.commit()
    db.close()
    (tmp_path / "c" / "input").mkdir(parents=True)
    (tmp_path / "c" / "input" / "c-meta.json").write_text('{"target_latitude": 50, "target_longitude": 5}')
    calls = []

    def finder(lat, lon):
        calls.append((lat, lon))
        return f"P{lat:.0f}"
    assert places.update(tmp_path, tmp_path / "r", finder) == (2, 0)
    assert places.update(tmp_path, tmp_path / "r", finder) == (0, 0) and len(calls) == 2
    assert json.loads((tmp_path / "r" / "places.json").read_text())["captures"] == {"a": "P45", "b": "P45", "c": "P50"}
