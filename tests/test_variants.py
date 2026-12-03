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
