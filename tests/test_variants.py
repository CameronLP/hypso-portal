from portal.build.variants import preferred


def test_plain_results_before_variants():
    p = [("a.L1C.nc", "L1C", None, None, None), ("a.L1C.v31v2spec.nc", "L1C", None, None, "v31v2spec"),
         ("a.L2A.RRS.ocsmart.nc", "L2A", "RRS", "ocsmart", None), ("a.L2A.RRS.ocsmart.unmasked.nc", "L2A", "RRS", "ocsmart", "unmasked"),
         ("a.L2A.RRS.polymer.unmasked.nc", "L2A", "RRS", "polymer", "unmasked"), ("a.L2A.RRS.polymer.v30-unmasked.nc", "L2A", "RRS", "polymer", "v30-unmasked"),
         ("a.L2B.BGC.ocsmart.unmasked.nc", "L2B", "BGC", "ocsmart", "unmasked")]
    assert [x[0] for x in preferred(p)] == ["a.L1C.nc", "a.L1C.v31v2spec.nc", "a.L2A.RRS.ocsmart.nc", "a.L2A.RRS.polymer.unmasked.nc",
                                          "a.L2B.BGC.ocsmart.unmasked.nc"]


def test_variants_are_recorded():
    from portal.build.variants import variants
    p = [("a.L2A.RRS.ocsmart.nc", "L2A", "RRS", "ocsmart", None), ("a.L2A.RRS.ocsmart.unmasked.nc", "L2A", "RRS", "ocsmart", "unmasked"),
         ("a.L2A.RRS.polymer.unmasked.nc", "L2A", "RRS", "polymer", "unmasked")]
    assert variants(p) == {("L2A", "RRS", "polymer"): "unmasked"}


def test_main_l1c_without_a_plain_one(tmp_path):
    """A capture processed with a georeferencing label only (.L1C.direct): its pictures are placed with that L1C."""
    import json

    from portal.build.variants import main_l1c
    products = [("H.L1C.v31v2spec-direct.nc", "L1C", None, None, "v31v2spec-direct"), ("H.L1C.direct.nc", "L1C", None, None, "direct"),
                ("H.L2A.RRS.ocsmart.direct.nc", "L2A", "RRS", "ocsmart", "direct")]
    assert main_l1c(tmp_path, products) == "H.L1C.direct.nc"
    assert main_l1c(tmp_path, [*products, ("H.L1C.nc", "L1C", None, None, "")]) == "H.L1C.nc"
    (tmp_path / "images").mkdir()
    (tmp_path / "images/images.json").write_text(json.dumps({"source": {"l1c": "H.L1C.v31v2spec-direct.nc"}}))
    assert main_l1c(tmp_path, products) == "H.L1C.v31v2spec-direct.nc"
    assert main_l1c(tmp_path, products[2:]) is None


def test_georeferencing_versions(tmp_path):
    """TODO 164: the main products, and the other kind's with their own L1C apart, labels without the georeferencing."""
    from portal.build.variants import georef_of, versions
    assert georef_of("v31v2spec-direct") == ("v31v2spec", "direct") and georef_of("direct") == ("", "direct")
    assert georef_of("unmasked") == ("unmasked", "") and georef_of(None) == ("", "")
    p = [("a.L1A.nc", "L1A", None, None, None), ("a.L1C.nc", "L1C", None, None, None), ("a.L1C.direct.nc", "L1C", None, None, "direct"),
         ("a.L1C.v31v2spec-direct.nc", "L1C", None, None, "v31v2spec-direct"), ("a.L2A.RRS.ocsmart.nc", "L2A", "RRS", "ocsmart", None),
         ("a.L2A.RRS.ocsmart.direct.nc", "L2A", "RRS", "ocsmart", "direct")]
    v = versions(tmp_path, p)
    assert sorted(v) == ["", "direct"] and v["direct"][0] == tmp_path / "images" / "direct"
    assert [x[0] for x in v[""][1]] == ["a.L1A.nc", "a.L1C.nc", "a.L2A.RRS.ocsmart.nc"]
    assert [(x[0], x[4]) for x in v["direct"][1]] == [("a.L1C.direct.nc", None), ("a.L1C.v31v2spec-direct.nc", "v31v2spec"),
                                                      ("a.L2A.RRS.ocsmart.direct.nc", None)]
    only = versions(tmp_path, [x for x in p if x[4] or x[1] == "L1A"])             # processed Direct only: one version
    assert list(only) == [""] and [x[0] for x in only[""][1]][:2] == ["a.L1A.nc", "a.L1C.direct.nc"]
