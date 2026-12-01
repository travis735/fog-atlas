#!/usr/bin/env python3
"""Test for covered_stations() in forecast/build_truth.py, the step that
decides which atlas airports the forecast covers (forecast/stations.json).

Run: python3 forecast/test_build_truth.py   (also collected by pytest)

Why it exists: Palm Beach is KPBI in the atlas and, on 2026-12-01, in the NBM
bulletins too, while the FAA and AWC moved it to KDJT (app/src/renamed_ids.json).
Should the NBM follow, a header reading KDJT must still cover the atlas's
KPBI, not drop it from the forecast. The function is lifted out of
build_truth.py by name with the file's own "from renamed import" line (as
test_awc_truth.py does), so this needs neither duckdb nor pipeline/out.
"""
import ast
import json
import re
import sys
import tempfile
from pathlib import Path

HERE = Path(__file__).parent
sys.path.insert(0, str(HERE.parent / "pipeline"))
SRC = (HERE / "build_truth.py").read_text()
NS = {"re": re, "json": json, "Path": Path}
for node in ast.parse(SRC).body:
    is_func = isinstance(node, ast.FunctionDef) and node.name == "covered_stations"
    is_alias = isinstance(node, ast.ImportFrom) and node.module == "renamed"
    if is_func or is_alias:
        exec(compile(ast.Module(body=[node], type_ignores=[]), "build_truth.py", "exec"), NS)
covered_stations = NS["covered_stations"]

HEAD = " {}   NBM  NBS GUIDANCE    11/24/2026  1300 UTC"
BODY = [" UTC  18 21 00 03", " FHR  05 08 11 14", " VIS 100100100100"]


def _covered(bulletin_ids, atlas_ids):
    """covered_stations() on a bulletin with these station blocks, against an atlas of these airports."""
    with tempfile.TemporaryDirectory() as tmp:
        pipe = Path(tmp)
        (pipe / "out" / "app").mkdir(parents=True)
        (pipe / "out" / "app" / "airports.json").write_text(json.dumps({"airports": [{"icao": i} for i in atlas_ids]}))
        sample = pipe / "nbs_sample.txt"
        sample.write_text("\n".join(line for s in bulletin_ids for line in [HEAD.format(s)] + BODY) + "\n", encoding="latin-1")
        NS["PIPE"] = pipe
        return covered_stations(sample)


def test_palm_beach_is_covered_under_the_atlas_id_whichever_id_the_nbm_uses():
    atlas = ["KPBI", "KSFO", "KOAK"]
    assert _covered(["KSFO", "KPBI"], atlas) == ["KPBI", "KSFO"]          # the NBM today
    assert _covered(["KSFO", "KDJT"], atlas) == ["KPBI", "KSFO"]          # should the NBM follow the FAA
    assert _covered(["KSFO", "KPBI", "KDJT"], atlas) == ["KPBI", "KSFO"]  # both: still one KPBI


if __name__ == "__main__":
    fails = 0
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn(); print("ok  ", name)
            except Exception as e:  # noqa: BLE001
                fails += 1; print("FAIL", name, "-", repr(e))
    print(f"{'FAILED' if fails else 'passed'}")
    sys.exit(1 if fails else 0)
