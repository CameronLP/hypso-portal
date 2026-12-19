from portal.build.sites import inside, places_of, read_sites, sites_of

BOX = [[10, 40], [12, 40], [12, 42], [10, 42], [10, 40]]


def test_inside():
    assert inside(11, 41, BOX) and not inside(13, 41, BOX) and not inside(11, 43, BOX)
    line = [[179, -1], [-179, -1], [-179, 1], [179, 1], [179, -1]]
    assert inside(180, 0, line) and inside(-179.5, 0, line) and not inside(0, 0, line)


def test_outline_first_then_target(tmp_path):
    p = tmp_path / "s.yaml"
    p.write_text("sites:\n- {hypso_name: venice, aoc_name: AAOT, place: 'Venice, Italy', latitude: 41, longitude: 11}\n- {hypso_name: other, name: O, network: HYPERNETS, latitude: 0, longitude: 0}\n- {hypso_name: lagoon, aoc_name: AAOT, latitude: 41, longitude: 11}\n")
    sites = read_sites([p])
    assert [s["network"] for s in sites] == ["AERONET-OC", "WATERHYPERNET"]
    captures = [{"name": "a", "target": "x"}, {"name": "b", "target": "Venice"}, {"name": "c", "target": "venice"}]
    far = {"type": "Polygon", "coordinates": [[[50, 50], [51, 50], [51, 51], [50, 50]]]}
    assert sites_of(captures, {"a": {"type": "Polygon", "coordinates": [BOX]}, "c": far}, sites) == {"a": [0], "b": [0]}
    found = {"a": [0], "b": [0]}
    assert places_of(captures, found, sites) == {"b": "Venice, Italy", "c": "Venice, Italy"}
    assert sites[0]["targets"] == ["venice", "lagoon"]


def test_waterhypernet_list(tmp_path):
    p = tmp_path / "h.yaml"
    p.write_text("sites:\n- {name: VEIT, network: hypernets, hypso_names: [aeronetvenice, Venice], latitude: 41, longitude: 11}\n- {name: THFR, network: hypernets, hypso_names: [], latitude: 43, longitude: 3}\n")
    sites = read_sites([p])
    assert [(s["name"], s["network"], s["targets"]) for s in sites] == [("VEIT", "WATERHYPERNET", ["aeronetvenice", "venice"]), ("THFR", "WATERHYPERNET", [])]
    assert sites_of([{"name": "a", "target": "venice"}, {"name": "b", "target": "x"}], {"b": {"type": "Polygon", "coordinates": [BOX]}}, sites) == {"a": [0], "b": [0]}
