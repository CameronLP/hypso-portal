import json

from portal.build.positions import check, km


def test_captures_away_from_their_target(tmp_path):
    """TODO 143: a capture far from its target's position in its metadata and from its target's other captures is listed;
    one near either is not (the metadata can be wrong); one without any reference is counted apart."""
    def capture(name, target, lat, lon, meta=None):
        folder = tmp_path / name
        (folder / "input").mkdir(parents=True)
        if meta is not False:
            lat_t, lon_t = meta or ("", "")
            (folder / "input" / f"{name}-meta.json").write_text(json.dumps({"target_latitude": lat_t, "target_longitude": lon_t}))
        return {"name": name, "target": target, "lat": lat, "lon": lon, "satellite": "HYPSO-2", "georeferencing": "direct"}
    caps = [capture("kotor_1", "kotor", 42.4, 18.7, (42.43, 18.70)), capture("kotor_2", "kotor", 42.5, 18.6, (42.43, 18.70)),
            capture("kotor_3", "kotor", 42.3, 18.8), capture("kotor_dump", "kotor", 76.4, -125.5),               # empty target in its metadata
            capture("kotor_badmeta", "kotor", 42.4, 18.7, (10.0, 10.0)),                                       # its metadata is wrong, its peers agree
            capture("lonely", "lonely", 10.0, 10.0, meta=False)]
    out = check(caps, {c["name"]: str(tmp_path / c["name"]) for c in caps})
    assert [a["name"] for a in out["away"]] == ["kotor_dump"] and out["away"][0]["meta_km"] is None and out["away"][0]["peers_km"] > 6000
    assert out["unplaced"] == ["lonely"] and out["checked"] == 6
    assert round(km((0, 179.5), (0, -179.5))) == 111                                                          # across 180°
