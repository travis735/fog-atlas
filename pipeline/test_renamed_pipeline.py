#!/usr/bin/env python3
"""Palm Beach in the pipeline: the atlas says KPBI, the outside sources KDJT / DJT.

Run: .venv/bin/python pipeline/test_renamed_pipeline.py   (also collected by pytest)
The refresh_reference and export_aggregates tests need what reference.yml
installs (xlrd, openpyxl, duckdb); the repo's .venv has them.

From the 2026-07-09 NASR cycle on the FAA files Palm Beach as KDJT (ARPT_ID
DJT); CIFP and the ILS Master followed, and IEM serves its reports only as
station DJT (PBI returns nothing). The atlas, its page, its fog history and the
NBM forecast keep KPBI. Nothing translated until 2026-12-01: KPBI was missing
from the CHASE board, the August reference refresh dropped its NASR category
and its LPV, the November one its CAT I floor, and the 2026-11 METAR fetch
called its file, which ends 2025-12-31, "up to date (0 new)".

The fix (pipeline/renamed.py, table app/src/renamed_ids.json): look an outside
table up by the outside id, and use the atlas id for atlas membership and for
every key written. One test per place that translates; each fails with that
place's translation taken out.

Fixtures: test_nasr_fixture.py's real 2026-10-29 rows, with Miami Exec (KTMB)
filed under KDJT, as the FAA files Palm Beach; for CIFP, KTMB's real LPV
records of FAACIFP18 (2026-10-29) under the same id. No network: the IEM
fetch runs against a stand-in that, like IEM since the rename, has DJT and no PBI.
"""
import contextlib
import csv
import io
import json
import sys
import tempfile
import urllib.parse
from datetime import date, datetime, timedelta
from pathlib import Path
from unittest import mock

sys.path.insert(0, str(Path(__file__).parent))
import build_chase as bc  # noqa: E402
import renamed  # noqa: E402
from test_nasr_csv import TMB, _quiet, _rewrite, _small_build_allowed, fixture  # noqa: E402

# KTMB's LPV records in FAACIFP18 (2026-10-29), filed under KDJT
CIFP_KDJT = [
    "SUSAP KDJTK7FR09L  R      020HASDUK7PC2WALPV       ALNAV/VNAV ALNAV                                                   JS   318101310",
    "SUSAP KDJTK7FR09R  R      020LAYDNK7PC2WALPV       ALNAV/VNAV ALNAV                                                   JS   318261310",
    "SUSAP KDJTK7FR27L  R      020ZAGUNK7PC2WALPV       ALNAV/VNAV ALNAV                                                   JS   318351310",
    "SUSAP KDJTK7FR27R  R      020FITOLK7PC2WALPV       ALNAV/VNAV ALNAV                                                   JS   318451310",
    "SUSAP KDJTK7PR09L  RW09L002E      +00024+00024LPV       99415                                                              318590911",
    "SUSAP KDJTK7PR09R  RW09R002E      +00030+00030LPV       72900                                                              318611212",
    "SUSAP KDJTK7PR27L  RW27L002E      +00024+00024LPV       56400                                                              318630804",
    "SUSAP KDJTK7PR27R  RW27R002E      +00024+00024LPV       93615                                                              318650911",
]

LIST_HEAD = "icao,iem_id,name,muni,st,lat,lon,tz,country,cat_ils,cat_ils_confidence,size\n"
# airports_full.csv's own rows (OurAirports 2026-06: Palm Beach is still KPBI / PBI there)
LIST_KPBI = "KPBI,PBI,Palm Beach International Airport,West Palm Beach,FL,26.6832,-80.0956,America/New_York,US,CATI,faa-nasr,large\n"
LIST_KSFO = "KSFO,SFO,San Francisco International Airport,San Francisco,CA,37.619,-122.375,America/Los_Angeles,US,CATIII,faa-nasr,large\n"
LIST_KOAK = "KOAK,OAK,Metropolitan Oakland International Airport,Oakland,CA,37.7213,-122.221,America/Los_Angeles,US,CATIII,faa-nasr,large\n"


def test_the_table_these_tests_assume():
    assert renamed.atlas_id("KDJT") == "KPBI" and renamed.atlas_id("KTMB") == "KTMB"
    assert renamed.outside_icao("KPBI") == "KDJT" and renamed.outside_icao("KSFO") == "KSFO"
    assert renamed.iem_id("KPBI", "PBI") == "DJT" and renamed.iem_id("KSFO", "SFO") == "SFO"


# ---- build_chase.py: the NASR -> atlas join and the LED list ----------------

def _kdjt_in_apt_base(d: Path):
    def edit(h, rows):
        for r in rows:
            if r[h.index("ARPT_ID")] == "TMB":
                r[h.index("ICAO_ID")] = "KDJT"
        return h, rows
    _rewrite(d / "CSV" / "APT_BASE.csv", edit)


@contextlib.contextmanager
def _atlas(ids):
    """build_chase reads the atlas from OUT/airports.json: one of our own, with KPBI and no KDJT or KTMB."""
    keep = bc.OUT
    with tempfile.TemporaryDirectory() as t:
        bc.OUT = Path(t)
        (bc.OUT / "airports.json").write_text(json.dumps({"airports": [{"icao": i, "country": "US"} for i in ids]}))
        try:
            yield
        finally:
            bc.OUT = keep


def test_build_chase_puts_palm_beach_on_the_board_as_kpbi_with_the_lpv_cifp_files_under_kdjt():
    """The lead's join (2026-12-01): membership and key by the atlas id, CIFP
    by the FAA's. Without the first KPBI is not on the board at all (it was
    not, 2026-07 to 2026-12); CIFP looked up by KPBI finds no LPV and four
    ends fall to the no-approach tier."""
    with fixture(txt=False) as d:
        _kdjt_in_apt_base(d)
        (d / "FAACIFP18").write_text("\n".join(CIFP_KDJT) + "\n", encoding="latin-1")
        out = d / "out"
        out.mkdir()
        base = d / "baseline.json"
        base.write_text(json.dumps({"meta": {}, "airports": {}, "led": {
            "cycle": "2026-10-01", "n_airports": 2, "n_ends": 2, "review": [],
            "airports": [{"id": "KPBI", "ends": [{"e": "09R"}]}, {"id": "KPOB", "ends": [{"e": "23"}]}]}}))
        with _atlas(["KPBI", "KPOB", "KILN"]), _small_build_allowed():
            try:
                _quiet(bc.main, ["--nasr", str(d), "--out", str(out), "--baseline", str(base)])
            except SystemExit as e:
                raise AssertionError(f"build refused: {e.code}") from None
        j = json.loads((out / "chase.json").read_text())
    assert "KDJT" not in j["airports"] and "KTMB" not in j["airports"], list(j["airports"])
    us = sorted(k for k, ends in j["airports"].items() if not any(e.get("cur") for e in ends))   # not the curated Canadians
    assert us == ["KILN", "KPBI", "KPOB"] and j["meta"]["us"] == 3, (us, j["meta"])
    got = {e["e"]: (e["ils"], e["lpv"], e["tier"]) for e in j["airports"]["KPBI"]}
    assert got == {"09L": (None, 1, 250), "27R": (None, 1, 250), "09R": ("I", 1, 200), "27L": (None, 1, 250),
                   "13": (None, 0, 400), "31": (None, 0, 400)}, got
    # the LED remark ("LED ALS IN USE RWY 9R") lands on the KPBI row and its board end
    led = {a["id"]: a for a in j["led"]["airports"]}
    assert "KDJT" not in led and (led["KPBI"]["atlas"], led["KPBI"]["board"]) == (1, 1), led
    assert [x for x in j["airports"]["KPBI"] if x.get("led")] == \
        [{"e": "09R", "len": 6000, "als": "MALSR", "rvr": None, "ils": "I", "lpv": 1, "tier": 200, "led": 1}]
    assert j["led"]["n_airports_atlas"] == 2


def test_led_block_keys_a_kdjt_remark_and_a_curated_row_by_the_atlas_id():
    """led_block straight, with the board built by the atlas id: the remark row
    is KPBI and in the atlas; a curated infrared row for KPBI that no remark
    backs this cycle finds its approach lights through by_icao (by KDJT it
    finds none and says als None)."""
    with fixture(txt=False) as d:
        _kdjt_in_apt_base(d)
        nasr = bc.read_nasr_csv(d / "CSV")
    assert nasr["site_icao"][TMB] == "KDJT"
    found, review, _ = bc.led_census(nasr)
    board = {"KPBI": [{"e": "09R", "len": 6000, "als": "MALSR", "rvr": None, "ils": "I", "lpv": 1, "tier": 200}]}
    led = bc.led_block(nasr, {TMB: found[TMB]}, [], board, {"KPBI"}, {})
    (row,) = led["airports"]
    assert (row["id"], row["atlas"], row["board"]) == ("KPBI", 1, 1), row
    assert board["KPBI"][0].get("led") == 1, board
    # a curated row, no remark this cycle (the KMEM 18L case)
    board = {"KPBI": [{"e": "09R", "len": 6000, "als": "MALSR", "rvr": None, "ils": "I", "lpv": 1, "tier": 200}]}
    ir = {("KPBI", "09R"): {"asof": "2025-01-14", "source": "made up for this test", "url": ""}}
    led = bc.led_block(nasr, {}, [], board, {"KPBI"}, ir)
    assert led["ir_unused"] == [{"id": "KPBI", "e": "09R", "asof": "2025-01-14", "source": "made up for this test",
                                 "als": "MALSR", "board": 1}], led["ir_unused"]
    assert board["KPBI"][0].get("led_was") == 1


# ---- refresh_reference.py: NASR categories -> cat_curated.csv ---------------

def _kdjt_in_apt_txt(d: Path):
    p = d / "APT.txt"
    lines = p.read_text(encoding="latin-1").split("\n")
    i = next(i for i, x in enumerate(lines) if x.startswith("APT03325.1"))
    assert lines[i][1210:1217] == "KTMB   ", lines[i][1210:1217]       # ICAO IDENTIFIER, apt_rf.txt 2026-10-29
    lines[i] = lines[i][:1210] + "KDJT   " + lines[i][1217:]
    p.write_text("\n".join(lines), encoding="latin-1")


def test_refresh_reference_writes_the_nasr_category_under_the_atlas_id():
    """ILS.txt's KTMB-as-KDJT record (09R, CAT I) becomes a KPBI faa-nasr row:
    build_airport_list.py merges cat_curated.csv by atlas id. Dropped instead
    (KDJT is not on the fetch list), KPBI read "CATI, assumed" and "ILS no"
    from the 2026-08-15 refresh on."""
    import refresh_reference as rr
    with fixture() as d, tempfile.TemporaryDirectory() as h:
        _kdjt_in_apt_txt(d)
        here = Path(h)
        (here / "airports_full.csv").write_text(
            LIST_HEAD + LIST_KPBI
            + "KPOB,POB,Pope Field,Fayetteville,NC,35.1709,-79.0145,America/New_York,US,CATI,faa-nasr,medium\n"
            + "KILN,ILN,Wilmington Air Park,Wilmington,OH,39.4279,-83.7921,America/New_York,US,CATIII,faa-nasr,medium\n"
            + "BIKF,BIKF,Keflavik International Airport,Reykjavik,,63.985,-22.6056,Atlantic/Reykjavik,IS,CATII,faa-c060,large\n")
        (here / "cat_curated.csv").write_bytes(b"icao,cat_ils,cat_ils_confidence\r\nBIKF,CATII,faa-c060\r\n")
        keep = rr.HERE, rr.NASR
        rr.HERE, rr.NASR = here, d
        try:
            said = rr.refresh_cat_nasr()
        finally:
            rr.HERE, rr.NASR = keep
        rows = list(csv.reader(open(here / "cat_curated.csv", newline="")))
    assert "UPDATED (4 rows)" in said, said
    assert rows == [["icao", "cat_ils", "cat_ils_confidence"], ["BIKF", "CATII", "faa-c060"],
                    ["KILN", "CATIII", "faa-nasr"], ["KPBI", "CATI", "faa-nasr"], ["KPOB", "CATI", "faa-nasr"]], rows


# ---- export_aggregates.py: ILS Master floors and CIFP LPV by the FAA's id ---

def _export(levels: str, lpv: str) -> dict:
    """export_aggregates.main on a two-airport list and a few classified hours;
    returns {icao: airports.json record} and the detail files written."""
    import duckdb
    import export_aggregates as ea
    with tempfile.TemporaryDirectory() as h:
        here = Path(h)
        (here / "data").mkdir()
        (here / "out").mkdir()
        (here / "list.csv").write_text(LIST_HEAD + LIST_KPBI + LIST_KSFO)
        (here / "data" / "us_ils_levels.csv").write_text("icao,cat1_m,sacat1_m,cat2_m,cat3_m\n" + levels)
        (here / "data" / "us_lpv.csv").write_text("icao\n" + lpv)
        (here / "out" / "window.json").write_text(json.dumps({"start": "2016-01-01", "through": "2026-11-15", "hours": 40}))
        rows = []
        for icao in ("KPBI", "KSFO"):
            rows += [f"('{icao}', 1, {hr}, false, 5, 'normal', 'none')" for hr in range(20)]
            rows += [f"('{icao}', 1, 6, false, 3, 'efvs', 'FG')", f"('{icao}', 2, 7, false, 2, 'efvs', 'FG')"]
        con = duckdb.connect()
        con.execute(f"COPY (SELECT * FROM (VALUES {', '.join(rows)}) t(icao, mon, hr, vzero, vbin, band, cause)) "
                    f"TO '{here / 'out' / 'classified.parquet'}' (FORMAT PARQUET)")
        con.close()
        keep = ea.HERE, ea.OUT, ea.APP, sys.argv
        ea.HERE, ea.OUT, ea.APP = here, here / "out", here / "out" / "app"
        sys.argv = ["export_aggregates.py", "--list", "list.csv"]
        try:
            _quiet(ea.main)
        finally:
            ea.HERE, ea.OUT, ea.APP, sys.argv = keep
        index = json.loads((here / "out" / "app" / "airports.json").read_text())["airports"]
        details = sorted(p.name for p in (here / "out" / "app" / "detail").iterdir())
    return {a["icao"]: a for a in index}, details


def test_export_gives_kpbi_the_ils_master_floors_and_lpv_filed_under_kdjt():
    """us_ils_levels.csv and us_lpv.csv stay faithful to the FAA (KDJT). By
    KPBI the export found neither: "LPV no" and a 1,600 m floor instead of
    732 m, live until 2026-12-01."""
    got, details = _export("KDJT,732,,,\nKSFO,549,427,366,183\n", "KDJT\nKSFO\n")
    assert sorted(got) == ["KPBI", "KSFO"] and details == ["KPBI.json", "KSFO.json"], (sorted(got), details)
    pbi = got["KPBI"]
    assert pbi["floors"] == {"cat1": 732, "hud": 732, "cat2": 732, "cat3": 732} and pbi["floorM"] == 732, pbi["floors"]
    assert pbi["lpv"] == "yes", pbi["lpv"]
    assert got["KSFO"]["floors"] == {"cat1": 549, "hud": 427, "cat2": 366, "cat3": 183} and got["KSFO"]["lpv"] == "yes"


def test_export_gives_kpbi_the_lpv_floor_when_the_ils_master_does_not_list_it():
    """The other US branch of floors_for: no ILS Master row, an LPV in CIFP
    (by KDJT) is an 800 m floor, not 1,600 m."""
    got, _ = _export("KSFO,549,427,366,183\n", "KDJT\n")
    assert got["KPBI"]["floors"] == {"cat1": 800, "hud": 800, "cat2": 800, "cat3": 800}, got["KPBI"]["floors"]
    assert got["KPBI"]["lpv"] == "yes" and got["KSFO"]["lpv"] == "no"


# ---- fetch_iem.py: station DJT on the wire, raw/KPBI.csv on disk ------------

def _fetch_iem():
    argv = sys.argv
    sys.argv = ["fetch_iem.py"]           # it reads its flags at import
    try:
        import fetch_iem
    finally:
        sys.argv = argv
    return fetch_iem


class _IEM:
    """Stands in for IEM's asos.py: answers for the stations in `serve` and
    with nothing (a header and no rows) for any other, as IEM does for PBI."""
    def __init__(self, serve: dict):
        self.serve, self.asked = serve, []

    def __call__(self, url, timeout=None):
        stations = urllib.parse.parse_qs(urllib.parse.urlparse(url).query)["station"]
        self.asked.append(stations)
        lines = ["station,valid,tmpf,dwpf,sknt,vsby,wxcodes"]
        for s in stations:
            lines += [f"{s},{v},70.00,60.00,5.00,10.00," for v in self.serve.get(s, [])]
        return io.BytesIO(("\n".join(lines) + "\n").encode())


def _hours(first: datetime, n: int) -> list[str]:
    return [(first + timedelta(hours=i)).strftime("%Y-%m-%d %H:%M") for i in range(n)]


def _history(station: str, last: datetime, n: int = 3000) -> str:
    """A raw file whose last row is `last` (over the 100,000 bytes that make a fetch incremental)."""
    rows = _hours(last - timedelta(hours=n - 1), n)
    return "station,valid,tmpf,dwpf,sknt,vsby,wxcodes\n" + "".join(f"{station},{v},70.00,60.00,5.00,10.00,\n" for v in rows)


def _run_fetch(here: Path, listed: str, serve: dict):
    fi = _fetch_iem()
    iem = _IEM(serve)
    keep = fi.HERE, fi.RAW, fi.MISSING, fi.args, fi.PAUSE_BETWEEN
    (here / "list.csv").write_text(LIST_HEAD + listed)
    fi.HERE, fi.RAW, fi.MISSING = here, here / "raw", here / "raw" / "_missing.txt"
    fi.args, fi.PAUSE_BETWEEN = ["--list", "list.csv"], 0
    buf = io.StringIO()
    try:
        with mock.patch.object(fi.urllib.request, "urlopen", iem), mock.patch.object(fi.time, "sleep", lambda s: None), \
                contextlib.redirect_stdout(buf):
            fi.main()
    finally:
        fi.HERE, fi.RAW, fi.MISSING, fi.args, fi.PAUSE_BETWEEN = keep
    return iem.asked, buf.getvalue()


def test_fetch_iem_asks_for_djt_and_writes_raw_kpbi():
    """A full fetch: asked for PBI, IEM answers with nothing and KPBI is
    written to _missing.txt for good; asked for DJT, it is raw/KPBI.csv."""
    with tempfile.TemporaryDirectory() as h:
        here = Path(h)
        rows = _hours(datetime(2016, 1, 1, 0, 53), 1200)
        asked, said = _run_fetch(here, LIST_KPBI + LIST_KSFO, {"DJT": rows, "SFO": rows})
        raw = here / "raw"
        assert asked == [["DJT", "SFO"]], asked
        assert "KPBI: 1200 rows (full)" in said, said
        body = (raw / "KPBI.csv").read_text().splitlines()
        assert len(body) == 1201 and body[1].startswith("DJT,2016-01-01 00:53,"), body[:2]
        assert not (raw / "KDJT.csv").exists() and not (raw / "DJT.csv").exists()
        assert not (raw / "_missing.txt").exists() or "KPBI" not in (raw / "_missing.txt").read_text()


def test_fetch_iem_appends_djt_rows_to_kpbi_and_warns_on_a_stale_zero():
    """Incremental: Palm Beach's file ends 2025-12-31 (the real one does).
    Asked for DJT, the new rows are appended to raw/KPBI.csv. A station IEM
    answers with nothing while its file ends months before the window is the
    renamed-station signature: a WARNING naming it, not "up to date (0 new)"
    (what the 2026-11 fetch said for KPBI). A quiet week is still up to date."""
    with tempfile.TemporaryDirectory() as h:
        here = Path(h)
        raw = here / "raw"
        raw.mkdir()
        end_2025 = datetime(2025, 12, 31, 23, 53)
        recent = datetime.combine(date.today() - timedelta(days=10), datetime.min.time()).replace(hour=11, minute=53)
        (raw / "KPBI.csv").write_text(_history("PBI", end_2025))
        (raw / "KSFO.csv").write_text(_history("SFO", end_2025))
        (raw / "KOAK.csv").write_text(_history("OAK", recent))
        before = (raw / "KPBI.csv").read_text()
        new = _hours(datetime(2026, 1, 1, 0, 53), 48)
        asked, said = _run_fetch(here, LIST_KPBI + LIST_KSFO + LIST_KOAK,
                                 {"DJT": ["2025-12-31 22:53", "2025-12-31 23:53"] + new})
        assert sorted(s for a in asked for s in a) == ["DJT", "OAK", "SFO"], asked
        after = (raw / "KPBI.csv").read_text()
        assert after.startswith(before) and after[len(before):].splitlines() == \
            [f"DJT,{v},70.00,60.00,5.00,10.00," for v in new], after[len(before):][:200]
        assert "KPBI: +48 rows (since 2025-12-31 23:53)" in said, said
        # the stale zero
        assert "KSFO: up to date" not in said, said
        warn = next((x for x in said.splitlines() if "KSFO" in x), "")
        assert "WARNING" in warn and "IEM station SFO" in warn and "2025-12-31 23:53" in warn, warn
        assert "renamed at IEM" in warn and "renamed_ids.json" in warn, warn
        # a quiet station ten days behind is still just up to date
        assert "KOAK: up to date (0 new)" in said and "WARNING" not in next(x for x in said.splitlines() if "KOAK" in x)
        assert "All stations fetched." in said


if __name__ == "__main__":
    fails = 0
    for name, fn in sorted(globals().items()):
        if name.startswith("test_") and callable(fn):
            try:
                fn(); print("ok  ", name)
            except Exception as e:  # noqa: BLE001
                fails += 1; print("FAIL", name, "-", repr(e)[:300])
    print("FAILED" if fails else "passed")
    sys.exit(1 if fails else 0)
