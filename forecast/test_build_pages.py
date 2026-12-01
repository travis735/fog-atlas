#!/usr/bin/env python3
"""Tests for the terminal-forecast (TAF) layer of forecast/build_pages.py —
plain asserts, no test framework needed.

    PYTHONDONTWRITEBYTECODE=1 python3 forecast/test_build_pages.py      # from the repo root

Every function named test_* runs; the script prints ok / FAIL per test and
exits non-zero if any failed.

What is guarded: a page must not print a terminal forecast as current when
it had ended before the page was built (VABP's page said "dense fog
Thursday" on 2026-11-25 from a TAF issued on the 18th), nor a fog group
inside a still-running forecast that was already over at the build.

The records are real ones from aviationweather.gov in the shape the bake's
awc_batch returns (seven of 2026-11-15, one of 2026-11-28), cut down to the
fields the code reads, plus two built by hand where a round local time makes
the sentence easy to check.
Airports come from the committed atlas (app/public/data/airports.json), the
same file main() falls back to. No network; the one test that writes a file
writes it under a temp directory, never under forecast/out.

Also guarded since the security sweep of 2026-12-01: an OurAirports name or
city with markup in it stays text on every baked page (section C), and the
live script _fog.js only ever writes a number for the visibility (section D;
that test runs the script under node when node is installed, in a temp
directory, and checks only the template when it is not).

And since the CSP restructure of 2026-12-01 (section E): the policy in
app/public/_headers allows no inline script but the pages.dev redirect line,
by its hash; every kind of baked page, and app/index.html, runs nothing that
policy would block; the scripts the pages load are files the bake writes; and
those scripts get their data from JSON blocks (run under node when installed).

Later the same day: a page asks for each script by a fingerprint of its text
(?v=, section F) and _fog.js still draws a page baked before the data block;
and the country code, the runway table's words, an unlabelled cause code and
an unlabelled capability source stay text too (end of section C).
"""
import base64
import hashlib
import inspect
import io
import json
import re
import shutil
import subprocess
import sys
import tempfile
import traceback
from contextlib import contextmanager, redirect_stdout
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from zoneinfo import ZoneInfo

sys.path.insert(0, str(Path(__file__).parent))
import build_pages as bp  # noqa: E402

UTC = timezone.utc
LONDON = ZoneInfo("Europe/London")  # GMT in November: local time == UTC


def Z(day, hour, minute=0, month=11):
    """A UTC time in 2026 (November unless said)."""
    return datetime(2026, month, day, hour, minute, tzinfo=UTC)


# ------------------------------------------------- real records (2026-11-15)

# TAF VABP 151700Z 1518/1603 … TEMPO 1523/1603 1200 BR FU HZ
#   base 15 18:00Z-21:00Z 3000 m · BECMG 21:00Z (complete 23:00Z) 2500 m · TEMPO 15 23:00Z-16 03:00Z 1200 m (0.75 mi)
VABP = json.loads("""{"icaoId": "VABP", "issueTime": "2026-11-15T17:00:00.000Z", "validTimeFrom": 1794765600, "validTimeTo": 1794798000, "rawTAF": "TAF VABP 151700Z 1518/1603 VRB05KT 3000 BR FU HZ NSC BECMG 1521/1523 2500 BR FU HZ TEMPO 1523/1603 1200 BR FU HZ", "mostRecent": 1, "fcsts": [{"timeFrom": 1794765600, "timeTo": 1794776400, "timeBec": null, "fcstChange": null, "probability": null, "visib": 1.86, "wxString": "BR FU HZ"}, {"timeFrom": 1794776400, "timeTo": 1794798000, "timeBec": 1794783600, "fcstChange": "BECMG", "probability": null, "visib": 1.55, "wxString": "BR FU HZ"}, {"timeFrom": 1794783600, "timeTo": 1794798000, "timeBec": null, "fcstChange": "TEMPO", "probability": null, "visib": 0.75, "wxString": "BR FU HZ"}]}""")

# TAF CYXJ 151840Z 1519/1607 … 1/4SM FZFG … FM152100 3/4SM BR … FM160000 P6SM … PROB30 1604/1607 1/2SM FZFG
#   base 15 19:00Z-21:00Z 1/4 mi FZFG · FM 21:00Z-16 00:00Z 3/4 mi BR · clear from 16 00:00Z · PROB30 16 04:00Z-07:00Z 1/2 mi FZFG
CYXJ = json.loads("""{"icaoId": "CYXJ", "issueTime": "2026-11-15T18:40:00.000Z", "validTimeFrom": 1794769200, "validTimeTo": 1794812400, "rawTAF": "TAF CYXJ 151840Z 1519/1607 11005KT 1/4SM FZFG VV002 TEMPO 1519/1521 1SM BR SCT002 FM152100 15005KT 3/4SM BR FEW002 TEMPO 1521/1524 6SM BR FM160000 16005KT P6SM SKC FM160400 18010KT P6SM SCT050 PROB30 1604/1607 1/2SM FZFG RMK NXT FCST BY 160100Z", "mostRecent": 1, "fcsts": [{"timeFrom": 1794769200, "timeTo": 1794776400, "timeBec": null, "fcstChange": null, "probability": null, "visib": 0.25, "wxString": "FZFG"}, {"timeFrom": 1794769200, "timeTo": 1794776400, "timeBec": null, "fcstChange": "TEMPO", "probability": null, "visib": 1, "wxString": "BR"}, {"timeFrom": 1794776400, "timeTo": 1794787200, "timeBec": null, "fcstChange": "FM", "probability": null, "visib": 0.75, "wxString": "BR"}, {"timeFrom": 1794776400, "timeTo": 1794787200, "timeBec": null, "fcstChange": "TEMPO", "probability": null, "visib": 6, "wxString": "BR"}, {"timeFrom": 1794787200, "timeTo": 1794801600, "timeBec": null, "fcstChange": "FM", "probability": null, "visib": "6+", "wxString": null}, {"timeFrom": 1794801600, "timeTo": 1794812400, "timeBec": null, "fcstChange": "FM", "probability": null, "visib": "6+", "wxString": null}, {"timeFrom": 1794801600, "timeTo": 1794812400, "timeBec": null, "fcstChange": "PROB", "probability": 30, "visib": 0.5, "wxString": "FZFG"}]}""")

# TAF VTCN 151700Z 1518/1618 … BECMG 1521/1523 0800 FG BECMG 1601/1603 9999 NSW …
#   fog group 15 21:00Z -> 16 01:00Z as AWC times it; the clearing BECMG starts 16 01:00Z and is complete 16 03:00Z
VTCN = json.loads("""{"icaoId": "VTCN", "issueTime": "2026-11-15T17:00:00.000Z", "validTimeFrom": 1794765600, "validTimeTo": 1794852000, "rawTAF": "TAF VTCN 151700Z 1518/1618 03005KT 9999 SCT030 BECMG 1521/1523 00000KT 0800 FG BECMG 1601/1603 01005KT 9999 NSW BECMG 1606/1608 16005KT", "mostRecent": 1, "fcsts": [{"timeFrom": 1794765600, "timeTo": 1794776400, "timeBec": null, "fcstChange": null, "probability": null, "visib": "6+", "wxString": null}, {"timeFrom": 1794776400, "timeTo": 1794790800, "timeBec": 1794783600, "fcstChange": "BECMG", "probability": null, "visib": 0.5, "wxString": "FG"}, {"timeFrom": 1794790800, "timeTo": 1794808800, "timeBec": 1794798000, "fcstChange": "BECMG", "probability": null, "visib": "6+", "wxString": "NSW"}, {"timeFrom": 1794808800, "timeTo": 1794852000, "timeBec": 1794816000, "fcstChange": "BECMG", "probability": null, "visib": "6+", "wxString": "NSW"}]}""")

# TAF AMD CYCG 151453Z 1515/1524 … PROB30 1515/1518 1/2SM FG … FM151800 P6SM … TEMPO 1518/1524 3SM -SHRA BR
#   the only fog group (PROB30, 1/2 mi FG) ran 15 15:00Z-18:00Z; the TAF itself runs to 16 00:00Z
CYCG = json.loads("""{"icaoId": "CYCG", "issueTime": "2026-11-15T14:53:00.000Z", "validTimeFrom": 1794754800, "validTimeTo": 1794787200, "rawTAF": "TAF AMD CYCG 151453Z 1515/1524 VRB03KT 6SM BR OVC040 TEMPO 1515/1518 2SM -RA BR SCT002 OVC030 PROB30 1515/1518 1/2SM FG VV002 FM151800 18006KT P6SM BKN040 TEMPO 1518/1524 3SM -SHRA BR BKN020 RMK NXT FCST BY 152000Z", "mostRecent": 1, "fcsts": [{"timeFrom": 1794754800, "timeTo": 1794765600, "timeBec": null, "fcstChange": null, "probability": null, "visib": 6, "wxString": "BR"}, {"timeFrom": 1794754800, "timeTo": 1794765600, "timeBec": null, "fcstChange": "TEMPO", "probability": null, "visib": 2, "wxString": "-RA BR"}, {"timeFrom": 1794754800, "timeTo": 1794765600, "timeBec": null, "fcstChange": "PROB", "probability": 30, "visib": 0.5, "wxString": "FG"}, {"timeFrom": 1794765600, "timeTo": 1794787200, "timeBec": null, "fcstChange": "FM", "probability": null, "visib": "6+", "wxString": null}, {"timeFrom": 1794765600, "timeTo": 1794787200, "timeBec": null, "fcstChange": "TEMPO", "probability": null, "visib": 3, "wxString": "-SHRA BR"}]}""")

# TAF VERK 150200Z 1503/1512 … 1000 MIFG … — valid to 15 12:00Z, AWC still served it at 19:14Z
VERK = json.loads("""{"icaoId": "VERK", "issueTime": "2026-11-15T02:00:00.000Z", "validTimeFrom": 1794711600, "validTimeTo": 1794744000, "rawTAF": "TAF VERK 150200Z 1503/1512 00000KT 1000 MIFG NSC BECMG 1505/1507 34003KT 2500 HZ FEW020", "mostRecent": 1, "fcsts": [{"timeFrom": 1794711600, "timeTo": 1794718800, "timeBec": null, "fcstChange": null, "probability": null, "visib": 0.62, "wxString": "MIFG"}, {"timeFrom": 1794718800, "timeTo": 1794744000, "timeBec": 1794726000, "fcstChange": "BECMG", "probability": null, "visib": 1.55, "wxString": "HZ"}]}""")

# TAF FZIC 270500Z 2706/2812 … FM280000 0800 FG … — issued 27 OCTOBER, valid to 28 Oct 12:00Z;
# AWC was still serving it as the station's latest TAF on 15 November (and on 28 November)
FZIC = json.loads("""{"icaoId": "FZIC", "issueTime": "2026-10-27T05:00:00.000Z", "validTimeFrom": 1793080800, "validTimeTo": 1793188800, "rawTAF": "TAF FZIC 270500Z 2706/2812 27010KT 7000 SCT010 FEW016CB TEMPO 2707/2710 3000 TSRA BECMG 2710/2712 6000 NSW BKN016 BECMG 2715/2717 NSC FM280000 00000KT 0800 FG BKN002 FM280700 27008KT 7000 NSW SCT014", "mostRecent": 1, "fcsts": [{"timeFrom": 1793080800, "timeTo": 1793095200, "timeBec": null, "fcstChange": null, "probability": null, "visib": 4.35, "wxString": null}, {"timeFrom": 1793084400, "timeTo": 1793095200, "timeBec": null, "fcstChange": "TEMPO", "probability": null, "visib": 1.86, "wxString": "TSRA"}, {"timeFrom": 1793095200, "timeTo": 1793113200, "timeBec": 1793102400, "fcstChange": "BECMG", "probability": null, "visib": 3.73, "wxString": "NSW"}, {"timeFrom": 1793113200, "timeTo": 1793145600, "timeBec": 1793120400, "fcstChange": "BECMG", "probability": null, "visib": 3.73, "wxString": "NSW"}, {"timeFrom": 1793145600, "timeTo": 1793170800, "timeBec": null, "fcstChange": "FM", "probability": null, "visib": 0.5, "wxString": "FG"}, {"timeFrom": 1793170800, "timeTo": 1793188800, "timeBec": null, "fcstChange": "FM", "probability": null, "visib": 4.35, "wxString": "NSW"}]}""")

# TAF EIKN 272300Z 2800/2824 … 1500 BR … BECMG 2800/2802 9999 NSW … PROB30 TEMPO 2809/2811 0800 RADZ FG …
#   fetched 2026-11-28 02:26Z. The opening line (0.93 mi) is replaced by a BECMG that starts with the validity
#   and is complete at 28 02:00Z — yet AWC gives that opening line timeTo = the end of the TAF
EIKN = json.loads("""{"icaoId": "EIKN", "issueTime": "2026-11-27T23:00:00.000Z", "validTimeFrom": 1795824000, "validTimeTo": 1795910400, "rawTAF": "TAF EIKN 272300Z 2800/2824 14012KT 1500 BR BKN002 BECMG 2800/2802 9999 NSW SCT006 TEMPO 2802/2810 15015G27KT TEMPO 2807/2811 4000 -RA BKN006 PROB40 TEMPO 2808/2811 2000 RA BKN002 BECMG 2809/2811 23008KT PROB30 TEMPO 2809/2811 0800 RADZ FG BKN001 BECMG 2816/2818 19010KT", "mostRecent": 1, "fcsts": [{"timeFrom": 1795824000, "timeTo": 1795910400, "timeBec": null, "fcstChange": null, "probability": null, "visib": 0.93, "wxString": "BR"}, {"timeFrom": 1795824000, "timeTo": 1795856400, "timeBec": 1795831200, "fcstChange": "BECMG", "probability": null, "visib": "6+", "wxString": "NSW"}, {"timeFrom": 1795831200, "timeTo": 1795860000, "timeBec": null, "fcstChange": "TEMPO", "probability": null, "visib": "", "wxString": null}, {"timeFrom": 1795849200, "timeTo": 1795863600, "timeBec": null, "fcstChange": "TEMPO", "probability": null, "visib": 2.49, "wxString": "-RA"}, {"timeFrom": 1795852800, "timeTo": 1795863600, "timeBec": null, "fcstChange": "TEMPO", "probability": 40, "visib": 1.24, "wxString": "RA"}, {"timeFrom": 1795856400, "timeTo": 1795881600, "timeBec": 1795863600, "fcstChange": "BECMG", "probability": null, "visib": "6+", "wxString": "NSW"}, {"timeFrom": 1795856400, "timeTo": 1795863600, "timeBec": null, "fcstChange": "TEMPO", "probability": 30, "visib": 0.5, "wxString": "RA DZ FG"}, {"timeFrom": 1795881600, "timeTo": 1795910400, "timeBec": 1795888800, "fcstChange": "BECMG", "probability": null, "visib": "6+", "wxString": "NSW"}]}""")
DUBLIN = ZoneInfo("Europe/Dublin")  # GMT in November

# TAF MDBH 151600Z COR 1518/1618 … 9999 … PROB40 1520/1602 7000 TSRA … BECMG 1600/1602 00000KT
#   AWC decoded two of the three groups: the final BECMG (a wind change) is missing, and the opening line is given
#   timeTo 16 00:00Z — where that lost BECMG starts, 18 h before the TAF ends (16 18:00Z)
MDBH = json.loads("""{"icaoId": "MDBH", "issueTime": "2026-11-15T16:00:00.000Z", "validTimeFrom": 1794765600, "validTimeTo": 1794852000, "rawTAF": "TAF MDBH 151600Z COR 1518/1618 13012KT 9999 FEW020CB BKN022 SCT100 PROB40 1520/1602 7000 TSRA FEW014CB BKN015 BKN070 BECMG 1600/1602 00000KT", "mostRecent": 1, "fcsts": [{"timeFrom": 1794765600, "timeTo": 1794787200, "timeBec": null, "fcstChange": null, "probability": null, "visib": "6+", "wxString": null}, {"timeFrom": 1794772800, "timeTo": 1794794400, "timeBec": null, "fcstChange": "PROB", "probability": 40, "visib": 4.35, "wxString": "TSRA"}]}""")
SANTO_DOMINGO = ZoneInfo("America/Santo_Domingo")  # UTC-4 all year

# what the code returned for these records before it knew the build time
# (commit d38c58aa) — the wording a still-ahead forecast must keep, apart
# from the date now carried by the issue stamp
BEFORE = {
    "VABP": {"issued": "2026-11-15T17:00Z", "validTo": "2026-11-16T03:00Z", "horizonEnd": "2026-11-16T03:00Z",
             "verdict": "possible dense fog", "minVisMi": 0.75,
             "sentence": "The airport's own terminal forecast (TAF issued 17:00Z) carries a temporary/probability group "
                         "with dense fog around Monday 4 am through Monday 8 am.",
             "raw": VABP["rawTAF"]},
    "VTCN": {"issued": "2026-11-15T17:00Z", "validTo": "2026-11-16T18:00Z", "horizonEnd": "2026-11-16T18:00Z",
             "verdict": "dense fog", "minVisMi": 0.5,
             "sentence": "The airport's own terminal forecast (TAF issued 17:00Z) calls for dense fog (visibility under "
                         "1 mile) from about Monday 4 am through Tuesday 1 am.",
             "raw": VTCN["rawTAF"]},
}
TZ = {"VABP": ZoneInfo("Asia/Kolkata"), "VTCN": ZoneInfo("Asia/Bangkok"), "CYXJ": ZoneInfo("America/Dawson_Creek"),
      "CYCG": ZoneInfo("America/Vancouver"), "VERK": ZoneInfo("Asia/Kolkata"), "FZIC": ZoneInfo("Africa/Lubumbashi")}
SAVED = Z(15, 19, 14)  # when the bake that saved these records ran


# ------------------------------------------------------ records built by hand

def group(t0, t1, visib="6+", wx=None, change=None, prob=None, bec=None):
    return {"timeFrom": int(t0.timestamp()), "timeTo": int(t1.timestamp()), "timeBec": int(bec.timestamp()) if bec else None,
            "fcstChange": change, "probability": prob, "visib": visib, "wxString": wx}


def taf(issued, valid_from, valid_to, groups, icao="EGNH"):
    return {"icaoId": icao, "issueTime": issued.strftime("%Y-%m-%dT%H:%M:%S.000Z"),
            "validTimeFrom": int(valid_from.timestamp()), "validTimeTo": int(valid_to.timestamp()),
            "rawTAF": f"TAF {icao} {issued:%d%H%M}Z {valid_from:%d%H}/{valid_to:%d%H} HANDBUILT", "mostRecent": 1, "fcsts": groups}


def morning_fog():
    """Issued Thursday 19 Nov 04:40Z, valid Thursday 05:00Z to Friday 05:00Z.
    The only dense-fog group runs Thursday 05:00-09:00; clear from 09:00."""
    return taf(Z(19, 4, 40), Z(19, 5), Z(20, 5),
               [group(Z(19, 5), Z(19, 9), 0.25, "FG"),
                group(Z(19, 9), Z(20, 5), "6+", None, "FM")])


def passing_fog():
    """Same validity, clear throughout, with a TEMPO (Thursday 06:00-10:00,
    0.19 mi FG) and a PROB30 (Friday 01:00-04:00, 0.5 mi FG)."""
    return taf(Z(19, 4, 40), Z(19, 5), Z(20, 5),
               [group(Z(19, 5), Z(20, 5), "6+"),
                group(Z(19, 6), Z(19, 10), 0.19, "FG", "TEMPO"),
                group(Z(20, 1), Z(20, 4), 0.5, "FG", "PROB", 30)])


def mdbh_with(visib, wx):
    """The real MDBH record exactly as AWC decoded it — opening line cut off
    18 h before the TAF ends — with other weather on that opening line."""
    rec = json.loads(json.dumps(MDBH))
    rec["fcsts"][0].update(visib=visib, wxString=wx)
    return rec


# ------------------------------------------------------------------ helpers

_ATLAS = {}


def airport(icao, **over):
    """A real atlas airport, read the way main() reads the atlas. Should a
    station leave the atlas one day, any other airport's record stands in
    under its code: these tests are about the TAF line, not the climatology."""
    if not _ATLAS:
        doc = bp.read_json(bp.PIPE_OUT / "app" / "airports.json", bp.APP_DATA / "airports.json")
        _ATLAS["window"] = doc.get("window", {"start": "2016-01-01", "through": "2025-12-31"})
        _ATLAS["by"] = {a["icao"]: a for a in doc["airports"]}
    base = _ATLAS["by"].get(icao) or next(iter(_ATLAS["by"].values()))
    return {**base, "icao": icao, "_covered": False, **over}


def bake(icao, rec, now, **over):
    """The airport page and its data.json as main() bakes them for a station
    with no Fog Atlas forecast: page(…, covered=False, fc=None, taf=rec)."""
    a = airport(icao, **over)
    return bp.page(a, None, False, {}, None, _ATLAS["window"], {}, now, taf=rec)


def bake_city(icao, rec, now, **over):
    a = airport(icao, **over)
    city = (a.get("muni") or "Testville", f"{a['country']}-XX", a["country"], "testville")
    return bp.city_page(city, [a], a, None, _ATLAS["window"], {}, {}, now, taf=rec)


def undated(sentence):
    """The sentence with the date taken off its issue stamp."""
    return re.sub(r"(TAF issued \d\d:\d\dZ) \d{1,2} [A-Z][a-z]{2}\)", r"\1)", sentence)


@contextmanager
def temp_constant(name, value):
    old = getattr(bp, name)
    setattr(bp, name, value)
    try:
        yield
    finally:
        setattr(bp, name, old)


TAF_PHRASE = "terminal forecast (TAF"  # opens the TAF sentence wherever it is printed


# --------------------------------------------- A1: an ended TAF says nothing

def test_ended_taf_gets_no_summary():
    # FZIC: issued 27 October, the "latest TAF" AWC returned on 15 November
    assert bp.taf_summary(FZIC, TZ["FZIC"], SAVED) is None
    # VERK: ended seven hours before the bake that fetched it
    assert bp.taf_summary(VERK, TZ["VERK"], SAVED) is None
    # VABP ten days on — the case found on the live site
    assert bp.taf_summary(VABP, TZ["VABP"], SAVED + timedelta(days=10)) is None


def test_live_taf_is_kept():
    s = bp.taf_summary(VABP, TZ["VABP"], SAVED)
    assert s and s["verdict"] == "possible dense fog" and s["minVisMi"] == 0.75
    assert s["issued"] == "2026-11-15T17:00Z" and s["validTo"] == "2026-11-16T03:00Z" == s["horizonEnd"]
    assert s["raw"] == VABP["rawTAF"]


def test_build_time_is_required():
    """No caller can ask for a summary without saying when the page is built."""
    p = inspect.signature(bp.taf_summary).parameters
    assert list(p)[:3] == ["rec", "tz", "now_utc"] and p["now_utc"].default is inspect.Parameter.empty


def test_boundary_validity_ends_exactly_at_the_build():
    end = datetime.fromtimestamp(VABP["validTimeTo"], tz=UTC)  # 16 Nov 03:00Z
    assert bp.taf_summary(VABP, TZ["VABP"], end) is None, "validTimeTo == build time is ended"
    assert bp.taf_summary(VABP, TZ["VABP"], end + timedelta(seconds=1)) is None
    assert bp.taf_summary(VABP, TZ["VABP"], end - timedelta(seconds=1))["verdict"] == "possible dense fog"


def test_no_usable_valid_time_to_is_judged_by_issue_plus_30h():
    issued = Z(15, 17)
    bad_values = [None, 0, -5, "1794798000", "2026-11-16T03:00:00Z", True, [], {}, float("nan"), float("inf"), 1e300]
    recs = [{k: v for k, v in VABP.items() if k != "validTimeTo"}] + [{**VABP, "validTimeTo": v} for v in bad_values]
    for rec in recs:
        shown = repr(rec.get("validTimeTo", "<missing>"))
        s = bp.taf_summary(rec, TZ["VABP"], issued + timedelta(hours=29, minutes=59))
        assert s is not None, f"validTimeTo {shown}: still inside issue + 30 h"
        assert s["validTo"] == s["horizonEnd"] == "2026-11-16T23:00Z", shown
        assert bp.taf_summary(rec, TZ["VABP"], issued + timedelta(hours=30)) is None, f"validTimeTo {shown}: issue + 30 h reached"
        assert bp.taf_summary(rec, TZ["VABP"], issued + timedelta(days=10)) is None, shown


def test_a_far_future_valid_time_to_cannot_keep_a_taf_alive():
    """A validity end a year out (a typo upstream) is capped by issue + 30 h."""
    rec = {**VABP, "validTimeTo": VABP["validTimeTo"] + 365 * 86400}
    assert bp.taf_summary(rec, TZ["VABP"], Z(15, 17) + timedelta(hours=29)) is not None
    assert bp.taf_summary(rec, TZ["VABP"], Z(15, 17) + timedelta(hours=30)) is None
    assert bp.taf_summary(rec, TZ["VABP"], Z(25, 10)) is None


def test_window_closed_before_validity_end_says_nothing():
    """FZIC is valid 31 h after issue, and the page speaks for 30 h ("through
    …" names that hour). In the last hour the sentence would end in the past."""
    assert bp.taf_summary(FZIC, TZ["FZIC"], Z(28, 10, 59, month=10)) is not None
    assert bp.taf_summary(FZIC, TZ["FZIC"], Z(28, 11, 0, month=10)) is None   # issue + 30 h; validity runs to 12:00Z
    assert bp.taf_summary(FZIC, TZ["FZIC"], Z(28, 11, 30, month=10)) is None


def test_unreadable_record_never_reaches_a_page_and_never_raises():
    now = SAVED
    for rec in (None, {}, {**VABP, "fcsts": []}, {**VABP, "issueTime": None}, {**VABP, "issueTime": ""},
                {**VABP, "issueTime": "not a time"}, {**VABP, "issueTime": 1794762000},
                {k: v for k, v in VABP.items() if k != "issueTime"}):
        assert bp.taf_summary(rec, UTC, now) is None
    # an issue time with no zone is UTC (AWC's times are); with no validity end it must still compare
    naive = {**VABP, "issueTime": "2026-11-15T17:00:00", "validTimeTo": None}
    assert bp.taf_summary(naive, TZ["VABP"], now)["issued"] == "2026-11-15T17:00Z"
    assert bp.taf_summary(naive, TZ["VABP"], now + timedelta(days=3)) is None


def test_taf_expired_is_the_same_rule_the_summary_applies():
    """main() drops with taf_expired(); taf_summary() refuses on its own.
    For every record that can be read the two must agree at every moment."""
    recs = {"VABP": VABP, "CYXJ": CYXJ, "VTCN": VTCN, "CYCG": CYCG, "VERK": VERK, "FZIC": FZIC}
    recs["no validTimeTo"] = {**VABP, "validTimeTo": None}
    recs["validTimeTo a year out"] = {**VABP, "validTimeTo": VABP["validTimeTo"] + 365 * 86400}
    n = 0
    for name, rec in recs.items():
        issued, valid_to, end = bp.taf_window(rec)
        assert end == min(valid_to, issued + timedelta(hours=30)), name
        for t in (issued, end - timedelta(seconds=1), end, end + timedelta(seconds=1), valid_to, SAVED,
                  SAVED + timedelta(hours=6), SAVED + timedelta(days=10)):
            gone = bp.taf_summary(rec, TZ.get(name, UTC), t) is None
            assert bp.taf_expired(rec, t) == gone == (end <= t), (name, t)
            n += 1
    assert n == 64
    # a record that cannot be read is not "ended"; it has no summary either way
    for rec in (None, {}, {**VABP, "fcsts": []}, {**VABP, "issueTime": "not a time"}):
        assert bp.taf_window(rec) is None and bp.taf_expired(rec, SAVED) is False
        assert bp.taf_summary(rec, UTC, SAVED) is None


def test_drop_expired_tafs_keeps_only_live_ones_and_logs_the_count():
    tafs = {"FZIC": FZIC, "VERK": VERK, "VABP": VABP, "CYXJ": CYXJ}
    before = json.dumps(tafs, sort_keys=True)
    out = io.StringIO()
    with redirect_stdout(out):
        live = bp.drop_expired_tafs(tafs, SAVED)
    assert sorted(live) == ["CYXJ", "VABP"]
    assert live["VABP"] is VABP, "live records pass through untouched"
    assert json.dumps(tafs, sort_keys=True) == before and len(tafs) == 4, "the caller's dict is not edited"
    assert "2 of 4" in out.getvalue(), out.getvalue()
    quiet = io.StringIO()
    with redirect_stdout(quiet):
        assert bp.drop_expired_tafs({"VABP": VABP}, SAVED) == {"VABP": VABP}
        assert bp.drop_expired_tafs({}, SAVED) == {}
    assert quiet.getvalue() == "", "nothing dropped, nothing logged"


def test_main_drops_ended_tafs_after_the_cache_is_saved():
    """main() cannot be run here (network, 7,000 pages); its wiring is read."""
    src = inspect.getsource(bp.main)
    merge = src.index("tafs, obs = awc_with_last_good(tafs, obs, now_utc)")
    drop = src.index("tafs = drop_expired_tafs(tafs, now_utc)")
    first_use = min(src.index("clean_upstream(tafs)"), src.index("tafs.get("))
    assert merge < drop < first_use, "ended TAFs go after the cache is saved and before anything reads tafs"
    assert src.count("awc_with_last_good(") == 1 and "taf=tafs.get(icao)" in src and "taf=tafs.get(prim)" in src


def test_cache_is_still_written_and_may_hold_an_ended_taf():
    with tempfile.TemporaryDirectory() as tmp:
        cache = Path(tmp) / "out" / "awc_cache.json"
        with temp_constant("AWC_CACHE", cache), redirect_stdout(io.StringIO()):
            # first bake: the fresh pass carries one ended TAF and one live one
            tafs, obs = bp.awc_with_last_good({"FZIC": FZIC, "VABP": VABP}, {}, SAVED)
            assert cache.exists(), "the cache is written, as before"
            saved = json.loads(cache.read_text())
            assert saved["saved"] == "2026-11-15T19:14Z" and sorted(saved["taf"]) == ["FZIC", "VABP"], \
                "the ended record stays in the cache"
            assert sorted(bp.drop_expired_tafs(tafs, SAVED)) == ["VABP"], "…and does not go on to a page"
            assert sorted(json.loads(cache.read_text())["taf"]) == ["FZIC", "VABP"], "dropping does not rewrite the cache"
            # next bake, AWC down: VABP is young enough for the cache rule
            # (issued 11 h ago) but its validity ended an hour ago
            later = Z(16, 4)
            tafs2, _ = bp.awc_with_last_good({}, {}, later)
            assert sorted(tafs2) == ["VABP"], "reused from the cache by issue age (FZIC is too old even for that)"
            assert bp.drop_expired_tafs(tafs2, later) == {}, "a reused record past its validity is not quoted"
            assert json.loads(cache.read_text())["saved"] == "2026-11-16T04:00Z"


# ------------------------------------- A1 on the outputs: page, city, hub

def test_page_with_an_ended_taf_prints_none_of_it():
    """VERK at the bake that fetched it: valid to 12:00Z, built 19:14Z. The
    old page led with "Dense fog in the airport's own forecast"."""
    html, data = bake("VERK", VERK, SAVED)
    blob = json.dumps(data)
    assert TAF_PHRASE not in html and TAF_PHRASE not in blob, "no TAF sentence in the page, its meta, JSON-LD or data.json"
    assert VERK["rawTAF"] not in html and VERK["rawTAF"] not in blob
    assert "taf" not in data["forecast"]
    assert "Dense fog in the airport's own forecast" not in html and "<b>Climatology answer</b>" in html
    assert "calls for dense fog" not in html and "calls for dense fog" not in blob
    # main()'s sitemap freshness and its "with TAF" count both read this
    assert not bool(data["forecast"].get("taf"))
    # FZIC, 19 days on
    html, data = bake("FZIC", FZIC, SAVED)
    assert TAF_PHRASE not in html and "taf" not in data["forecast"] and FZIC["rawTAF"] not in json.dumps(data)


def test_page_with_a_live_taf_still_prints_it():
    html, data = bake("VABP", VABP, SAVED)
    assert TAF_PHRASE in html and data["forecast"]["taf"]["verdict"] == "possible dense fog"
    assert data["forecast"]["taf"]["raw"] == VABP["rawTAF"]
    assert "carries a temporary/probability group with dense fog around Monday 4 am through Monday 8 am." in data["forecast"]["wording"]
    assert "sentence" not in data["forecast"]["taf"]


def test_city_page_with_an_ended_taf_prints_none_of_it():
    html, data = bake_city("VERK", VERK, SAVED)
    blob = json.dumps(data)
    assert TAF_PHRASE not in html and TAF_PHRASE not in blob and VERK["rawTAF"] not in blob
    assert "taf" not in data["forecast"] and "calls for dense fog" not in html
    html, data = bake_city("VABP", VABP, SAVED)
    assert TAF_PHRASE in html and data["forecast"]["taf"]["verdict"] == "possible dense fog"


def test_hub_lists_only_tafs_that_still_speak():
    """Five stations as the bake of 2026-11-15 19:14Z had them. FZIC and VERK
    had ended; CYCG's only fog group was over; CYXJ and VABP still call fog."""
    entries = []
    for icao, rec in (("FZIC", FZIC), ("VERK", VERK), ("CYCG", CYCG), ("CYXJ", CYXJ), ("VABP", VABP)):
        a = airport(icao)
        _, data = bake(icao, rec, SAVED)
        entries.append({"icao": icao, "name": a["name"], "country": a["country"], "place": a.get("muni"),
                        "fc": data["forecast"], "obs": data.get("currentObservation")})
    html, data = bp.forecast_hub(entries, SAVED)
    assert [(r["icao"], r["verdict"]) for r in data["tafDenseFog"]] == [("CYXJ", "dense fog"), ("VABP", "possible dense fog")]
    assert all(datetime.fromisoformat(r["tafIssued"].replace("Z", "+00:00")) > SAVED - timedelta(hours=30)
               for r in data["tafDenseFog"])
    assert "1 more airports' own terminal forecasts call for dense fog" in data["summary"]
    for gone in ("fzic", "verk", "cycg"):
        assert f'href="/fog/{gone}/"' not in html, f"{gone} is not a hub row"
    assert 'href="/fog/cyxj/"' in html and 'href="/fog/vabp/"' in html
    assert html.count("TAF issued") == 2


# ------------------- A2: inside a live TAF, a group that is over is not news

def test_page_built_in_the_evening_does_not_announce_the_morning_fog():
    """Built Thursday 20:00 local; the only dense-fog group ran 05:00-09:00."""
    html, data = bake("EGNH", morning_fog(), Z(19, 20), tz="Europe/London")
    assert "from about Thursday 5 am" not in html
    assert "calls for dense fog" not in html and "Dense fog in the airport's own forecast" not in html
    t = data["forecast"]["taf"]
    assert t["verdict"] == "no fog" and t["minVisMi"] is None
    assert "does not forecast dense fog through Friday 5 am." in data["forecast"]["wording"]
    # the hub would not list it either
    assert t["verdict"] not in ("dense fog", "possible dense fog")


def test_group_still_ahead_keeps_the_old_wording():
    s = bp.taf_summary(morning_fog(), LONDON, Z(19, 4, 50))
    assert s["verdict"] == "dense fog" and s["minVisMi"] == 0.25
    assert undated(s["sentence"]) == ("The airport's own terminal forecast (TAF issued 04:40Z) calls for dense fog "
                                      "(visibility under 1 mile) from about Thursday 5 am through Friday 5 am.")


def test_real_records_all_ahead_match_the_code_as_it_was():
    """Built after issue and before the first group starts, nothing in the
    record is past: every field is what the old code returned, and the
    sentence differs only by the date on the stamp."""
    for icao in ("VABP", "VTCN"):
        rec = {"VABP": VABP, "VTCN": VTCN}[icao]
        s = bp.taf_summary(rec, TZ[icao], Z(15, 17, 30))
        assert {**s, "sentence": undated(s["sentence"])} == BEFORE[icao], icao


def test_group_under_way_is_said_as_under_way():
    s = bp.taf_summary(morning_fog(), LONDON, Z(19, 7))
    assert s["verdict"] == "dense fog" and s["minVisMi"] == 0.25
    assert s["sentence"] == ("The airport's own terminal forecast (TAF issued 04:40Z 19 Nov) calls for dense fog "
                             "(visibility under 1 mile) in a period already under way at page build (Thursday 7 am), "
                             "through Friday 5 am.")
    assert "from about" not in s["sentence"]
    # a group that starts exactly at the build is under way, not "from about" now
    assert "already under way at page build (Thursday 5 am)," in bp.taf_summary(morning_fog(), LONDON, Z(19, 5))["sentence"]
    # real record: CYXJ's 1/4 mi FZFG began 14 minutes before the bake (12:14 pm local)
    s = bp.taf_summary(CYXJ, TZ["CYXJ"], SAVED)
    assert s["verdict"] == "dense fog" and "from about Sunday 12 pm" not in s["sentence"]
    assert "in a period already under way at page build (Sunday 12 pm), through Monday 12 am." in s["sentence"]


def test_group_ends_exactly_at_the_build():
    rec = morning_fog()
    assert bp.taf_summary(rec, LONDON, Z(19, 8, 59))["verdict"] == "dense fog"
    s = bp.taf_summary(rec, LONDON, Z(19, 9))   # timeTo == build time: over
    assert s["verdict"] == "no fog" and s["minVisMi"] is None
    assert undated(s["sentence"]) == ("The airport's own terminal forecast (TAF issued 04:40Z) does not forecast dense "
                                      "fog through Friday 5 am.")


def test_tempo_and_prob_groups_follow_the_clock_too():
    rec = passing_fog()
    def at(*t):
        return bp.taf_summary(rec, LONDON, Z(*t))
    s = at(19, 5, 10)   # both ahead: the old wording
    assert s["verdict"] == "possible dense fog" and s["minVisMi"] == 0.19
    assert undated(s["sentence"]) == ("The airport's own terminal forecast (TAF issued 04:40Z) carries a temporary/probability "
                                      "group with dense fog around Thursday 6 am through Friday 5 am.")
    s = at(19, 8)       # TEMPO running
    assert s["verdict"] == "possible dense fog" and "around Thursday 6 am" not in s["sentence"]
    assert s["sentence"].endswith("carries a temporary/probability group with dense fog already under way at page build "
                                  "(Thursday 8 am), through Friday 5 am.")
    s = at(19, 10)      # TEMPO over (ends exactly now); the PROB30 is what is left
    assert s["verdict"] == "possible dense fog" and s["minVisMi"] == 0.5
    assert s["sentence"].endswith("with dense fog around Friday 1 am through Friday 5 am.")
    s = at(20, 2)       # PROB30 running
    assert "already under way at page build (Friday 2 am)," in s["sentence"]
    s = at(20, 4)       # both over, an hour of validity left
    assert s["verdict"] == "no fog" and s["minVisMi"] is None
    # a PROB40 TEMPO as AWC decodes it (fcstChange TEMPO + probability) is the same kind of group
    rec2 = taf(Z(19, 4, 40), Z(19, 5), Z(20, 5), [group(Z(19, 5), Z(20, 5), "6+"),
                                                group(Z(19, 6), Z(19, 10), 0.3, "FG", "TEMPO", 40)])
    assert bp.taf_summary(rec2, LONDON, Z(19, 5, 30))["verdict"] == "possible dense fog"
    assert bp.taf_summary(rec2, LONDON, Z(19, 10))["verdict"] == "no fog"


def test_real_record_whose_only_fog_group_was_over():
    """CYCG, built 19:14Z: the PROB30 1/2SM FG ran 15:00-18:00Z. The old page
    still said "…dense fog around Sunday 8 am", over an hour after it ended."""
    s = bp.taf_summary(CYCG, TZ["CYCG"], SAVED)
    assert s["verdict"] == "mist or haze" and s["minVisMi"] == 3.0   # what is left: TEMPO 3SM -SHRA BR
    assert "dense fog around" not in s["sentence"] and "Sunday 8 am" not in s["sentence"]
    assert "visibility down to about 4,800 m" in s["sentence"]
    html, data = bake("CYCG", CYCG, SAVED)
    assert "dense fog around" not in html and data["forecast"]["taf"]["verdict"] == "mist or haze"


def test_later_fog_group_gives_the_start_time_once_the_first_is_over():
    """CYXJ: 1/4 mi fog to 21:00Z, 3/4 mi to 00:00Z, clear, then PROB30 fog at 04:00Z."""
    s = bp.taf_summary(CYXJ, TZ["CYXJ"], Z(15, 21, 30))   # first group over, the 3/4 mi group running
    assert s["verdict"] == "dense fog" and s["minVisMi"] == 0.5 and "already under way at page build (Sunday 2 pm)," in s["sentence"]
    s = bp.taf_summary(CYXJ, TZ["CYXJ"], Z(16, 0, 14))    # both over: only the PROB30 is ahead
    assert s["verdict"] == "possible dense fog" and s["minVisMi"] == 0.5
    assert s["sentence"].endswith("with dense fog around Sunday 9 pm through Monday 12 am.")
    assert "Sunday 12 pm" not in s["sentence"]


def test_fog_being_replaced_by_becmg_counts_until_the_change_is_complete():
    """VTCN: AWC ends the fog group at 16 01:00Z, where "BECMG 1601/1603 9999
    NSW" starts — but until 03:00Z the TAF still allows the fog."""
    def at(*t):
        return bp.taf_summary(VTCN, TZ["VTCN"], Z(*t))
    assert "from about Monday 4 am" in at(15, 19, 14)["sentence"]          # ahead
    assert "already under way at page build (Monday 7 am)," in at(16, 0, 30)["sentence"]
    s = at(16, 1, 30)   # inside the clearing transition
    assert s["verdict"] == "dense fog" and s["minVisMi"] == 0.5 and "already under way at page build (Monday 8 am)," in s["sentence"]
    assert at(16, 2, 59)["verdict"] == "dense fog"
    s = at(16, 3, 0)    # transition complete
    assert s["verdict"] == "no fog" and s["minVisMi"] is None and "dense fog (visibility" not in s["sentence"]


def test_tempo_fog_is_not_stretched_by_a_becmg_that_starts_when_it_ends():
    rec = taf(Z(19, 4, 40), Z(19, 5), Z(20, 5),
              [group(Z(19, 5), Z(19, 9), "6+"),
               group(Z(19, 6), Z(19, 9), 0.25, "FG", "TEMPO"),
               group(Z(19, 9), Z(20, 5), "6+", "NSW", "BECMG", bec=Z(19, 11))])
    assert bp.taf_summary(rec, LONDON, Z(19, 8, 59))["verdict"] == "possible dense fog"
    assert bp.taf_summary(rec, LONDON, Z(19, 9))["verdict"] == "no fog"


def test_lowest_visibility_and_mist_come_from_what_is_left():
    rec = taf(Z(19, 4, 40), Z(19, 5), Z(20, 5),
              [group(Z(19, 5), Z(19, 9), 1.5, "BR"),            # mist, over at 09:00
               group(Z(19, 9), Z(19, 15), 4.0, "HZ", "FM"),      # haze
               group(Z(19, 15), Z(20, 5), "6+", None, "FM")])
    s = bp.taf_summary(rec, LONDON, Z(19, 4, 50))
    assert s["verdict"] == "mist or haze" and s["minVisMi"] == 1.5 and "about 2,400 m" in s["sentence"]
    s = bp.taf_summary(rec, LONDON, Z(19, 10))
    assert s["verdict"] == "mist or haze" and s["minVisMi"] == 4.0 and "about 6,400 m" in s["sentence"]
    s = bp.taf_summary(rec, LONDON, Z(19, 16))
    assert s["verdict"] == "no fog" and s["minVisMi"] is None


def test_opening_line_replaced_at_once_is_over_when_the_change_is_complete():
    """EIKN, 2026-11-28: "1500 BR … BECMG 2800/2802 9999 NSW". AWC leaves the
    opening line (0.93 mi) running to the end of the TAF; the TAF itself has
    it gone by 02:00Z. What is left after that is the PROB30 fog at 09:00Z."""
    def at(*t):
        return bp.taf_summary(EIKN, DUBLIN, Z(*t))
    assert EIKN["fcsts"][0]["timeTo"] == EIKN["validTimeTo"], "the record as AWC sent it: opening line 'runs' all day"
    s = at(27, 23, 30)   # before validity: the old wording
    assert s["verdict"] == "dense fog" and undated(s["sentence"]).endswith(
        "calls for dense fog (visibility under 1 mile) from about Saturday 12 am through Sunday 12 am.")
    assert "in a period already under way at page build (Saturday 1 am)," in at(28, 1, 59)["sentence"]
    s = at(28, 2)        # BECMG complete: the opening line is over
    assert s["verdict"] == "possible dense fog" and s["minVisMi"] == 0.5
    assert s["sentence"].endswith("carries a temporary/probability group with dense fog around Saturday 9 am through Sunday 12 am.")
    s = at(28, 12)       # the PROB30 is over too
    assert s["verdict"] == "no fog" and s["minVisMi"] is None and "dense fog (visibility" not in s["sentence"]


def test_last_prevailing_group_holds_to_the_end_of_the_taf():
    """MDBH, 2026-11-15. AWC lost the TAF's final group ("BECMG 1600/1602
    00000KT", a wind change) and ends the opening line where that group
    began: 16 00:00Z, 18 h before the TAF does. The opening line's visibility
    is still the forecast for those 18 h; counting it as over made the page
    say "does not forecast dense fog" from a verdict built on no group."""
    assert len(MDBH["fcsts"]) == 2 and MDBH["fcsts"][0]["timeTo"] == MDBH["validTimeTo"] - 18 * 3600, \
        "the record as AWC sent it: the last prevailing group 'ends' 18 h early"
    # the same decoded shape with fog on the opening line (0300 FG)
    fog = mdbh_with(0.19, "FG")
    assert "from about Sunday 2 pm through Monday 2 pm." in bp.taf_summary(fog, SANTO_DOMINGO, Z(15, 17))["sentence"]  # ahead
    for t in (Z(15, 23, 59), Z(16, 0), Z(16, 2), Z(16, 7, 14), Z(16, 17, 59)):   # before AWC's cut, at it, after it
        s = bp.taf_summary(fog, SANTO_DOMINGO, t)
        assert s["verdict"] == "dense fog" and s["minVisMi"] == 0.19, t
        assert "does not forecast dense fog" not in s["sentence"] and "already under way at page build (" in s["sentence"], t
    assert bp.taf_summary(fog, SANTO_DOMINGO, Z(16, 7, 14))["sentence"] == (
        "The airport's own terminal forecast (TAF issued 16:00Z 15 Nov) calls for dense fog (visibility under 1 mile) "
        "in a period already under way at page build (Monday 3 am), through Monday 2 pm.")
    assert bp.taf_summary(fog, SANTO_DOMINGO, Z(16, 18)) is None   # the TAF itself has ended
    # no validTimeTo in the record: the end the page uses in its place (issue + 30 h) is what the line holds to
    for bad in (None, 0, "1794852000"):
        s = bp.taf_summary({**fog, "validTimeTo": bad}, SANTO_DOMINGO, Z(16, 7, 14))
        assert s["verdict"] == "dense fog" and s["validTo"] == s["horizonEnd"] == "2026-11-16T22:00Z", repr(bad)
        assert bp.taf_summary({**fog, "validTimeTo": bad}, SANTO_DOMINGO, Z(16, 21, 59))["verdict"] == "dense fog", repr(bad)
        assert bp.taf_summary({**fog, "validTimeTo": bad}, SANTO_DOMINGO, Z(16, 22)) is None, repr(bad)
    # mist on the opening line (3000 BR) holds the same way, and stays the lowest visibility
    s = bp.taf_summary(mdbh_with(1.86, "BR"), SANTO_DOMINGO, Z(16, 7, 14))
    assert s["verdict"] == "mist or haze" and s["minVisMi"] == 1.86 and "about 3,000 m" in s["sentence"]
    # the record as issued (9999): no fog, before AWC's cut and after it
    for t, low in ((SAVED, 4.35), (Z(16, 7, 14), None)):   # the PROB40's 7000 m counts until it is over (16 02:00Z)
        s = bp.taf_summary(MDBH, SANTO_DOMINGO, t)
        assert s["verdict"] == "no fog" and s["minVisMi"] == low, t
        assert undated(s["sentence"]) == ("The airport's own terminal forecast (TAF issued 16:00Z) does not forecast "
                                          "dense fog through Monday 2 pm.")


def test_page_and_hub_keep_the_fog_of_a_last_group_awc_cut_short():
    """Built 16 Nov 07:14Z, seven hours after AWC's end for the opening line."""
    now, fog = Z(16, 7, 14), mdbh_with(0.19, "FG")
    html, data = bake("MDBH", fog, now, tz="America/Santo_Domingo")
    t = data["forecast"]["taf"]
    assert t["verdict"] == "dense fog" and t["minVisMi"] == 0.19 and t["validTo"] == "2026-11-16T18:00Z"
    assert "Dense fog in the airport's own forecast" in html and "does not forecast dense fog" not in html
    assert "in a period already under way at page build (Monday 3 am), through Monday 2 pm." in data["forecast"]["wording"]
    chtml, cdata = bake_city("MDBH", fog, now, tz="America/Santo_Domingo")
    assert cdata["forecast"]["taf"]["verdict"] == "dense fog" and "does not forecast dense fog" not in chtml
    a = airport("MDBH")
    hub_html, hub = bp.forecast_hub([{"icao": "MDBH", "name": a["name"], "country": a["country"], "place": a.get("muni"),
                                      "fc": data["forecast"], "obs": data.get("currentObservation")}], now)
    assert [(r["icao"], r["verdict"]) for r in hub["tafDenseFog"]] == [("MDBH", "dense fog")]
    assert 'href="/fog/mdbh/"' in hub_html


def test_a_garbled_line_after_the_last_change_does_not_take_its_place():
    """VILK, 2026-11-28: a mistyped final group ("BECMG 2904/906 …") comes back
    from AWC as a line with no change word spanning the whole TAF, listed
    after the real last change. That change is still the forecast's last
    word: cut short, it holds to the end of the TAF all the same."""
    rec = taf(Z(19, 4, 40), Z(19, 5), Z(20, 5),
              [group(Z(19, 5), Z(19, 9), "6+"),
               group(Z(19, 9), Z(19, 12), 0.25, "FG", "FM"),   # the last change, stopped at 12:00
               group(Z(19, 5), Z(20, 5), "", None)])           # the garbled line
    s = bp.taf_summary(rec, LONDON, Z(19, 20))
    assert s["verdict"] == "dense fog" and "already under way at page build (Thursday 8 pm)," in s["sentence"]
    assert bp.taf_summary(rec, LONDON, Z(20, 4, 59))["verdict"] == "dense fog"


def test_when_each_group_stops_applying():
    def ends(fcsts, valid_to=None):
        return [e and e.strftime("%d %H:%M") for e in bp.taf_group_ends(fcsts, valid_to)]

    def valid_to(rec):
        return datetime.fromtimestamp(rec["validTimeTo"], tz=UTC)
    # --- with no end of the TAF given, the groups' own times decide
    # VTCN: base until its BECMG is complete (23:00, AWC says 21:00); fog until the clearing one is (03:00, AWC 01:00)
    assert ends(VTCN["fcsts"]) == ["15 23:00", "16 03:00", "16 08:00", "16 18:00"]
    # EIKN: opening line 02:00 (AWC: end of TAF); TEMPO/PROB groups keep their own end
    assert ends(EIKN["fcsts"]) == ["28 02:00", "28 11:00", "28 10:00", "28 11:00", "28 11:00", "28 18:00", "28 11:00", "29 00:00"]
    # CYXJ: FM changes take over at once; a TEMPO is not stretched by the FM after it
    assert ends(CYXJ["fcsts"]) == ["15 21:00", "15 21:00", "16 00:00", "16 00:00", "16 04:00", "16 07:00", "16 07:00"]
    # a change group dated BEFORE the group it follows in the list (a typo upstream, seen in DNMM
    # 2026-11-15) cannot end that group: AWC's own end stands
    odd = [group(Z(19, 5), Z(19, 12), 0.25, "FG"),
           group(Z(18, 20), Z(19, 5), "6+", "NSW", "BECMG", bec=Z(18, 22))]
    assert ends(odd) == ["19 12:00", "19 05:00"]
    # a second line with no change word (AWC's decoding of a garbled TEMPO, seen in DNGO) ends nothing
    garbled = [group(Z(19, 5), Z(20, 5), 0.25, "FG"), group(Z(19, 5), Z(20, 5), "", None)]
    assert ends(garbled) == ["20 05:00", "20 05:00"]
    # a BECMG whose "complete" time is before its start (DNJO, "BECMG 0719/0712"): its start decides
    back = [group(Z(19, 5), Z(19, 9), 0.25, "FG"), group(Z(19, 9), Z(20, 5), "6+", "NSW", "BECMG", bec=Z(19, 2))]
    assert ends(back) == ["19 09:00", "20 05:00"]
    assert bp.taf_group_ends([], None) == [] == bp.taf_group_ends([], Z(20, 5))
    # --- with the TAF's own end: the last prevailing group holds to it
    # MDBH: AWC stops the opening line at 16 00:00Z, where a BECMG it then lost begins; the TAF runs to 16 18:00Z
    assert ends(MDBH["fcsts"]) == ["16 00:00", "16 02:00"]                     # AWC's own times
    assert ends(MDBH["fcsts"], valid_to(MDBH)) == ["16 18:00", "16 02:00"]     # the PROB40 keeps its own end
    # a record AWC decoded in full: the TAF's end moves nothing
    for rec in (VABP, CYXJ, VTCN, CYCG, VERK, FZIC, EIKN):
        assert ends(rec["fcsts"], valid_to(rec)) == ends(rec["fcsts"]), rec["icaoId"]
    # only the LAST prevailing group is held: one with an FM after it ends at the FM, a TEMPO/PROB at its own end
    assert ends(morning_fog()["fcsts"], Z(21, 5)) == ["19 09:00", "21 05:00"]
    assert ends(passing_fog()["fcsts"], Z(21, 5)) == ["21 05:00", "19 10:00", "20 04:00"]
    # a last group with no usable end of its own gets the TAF's; one AWC ends after the TAF is left alone
    assert ends([{**group(Z(19, 5), Z(19, 9), 0.25, "FG"), "timeTo": None}], Z(20, 5)) == ["20 05:00"]
    assert ends(morning_fog()["fcsts"], Z(19, 12)) == ["19 09:00", "20 05:00"]
    # every line with no FM/BECMG after it is held: a garbled line listed last does not shield the real last change
    cut = [group(Z(19, 5), Z(19, 9), "6+"), group(Z(19, 9), Z(19, 12), 0.25, "FG", "FM"), group(Z(19, 5), Z(20, 5), "", None)]
    assert ends(cut, Z(20, 5)) == ["19 09:00", "20 05:00", "20 05:00"]


def test_group_with_no_usable_end_time():
    """Not seen from AWC (0 of 8,550 groups on 2026-11-15). Nothing raises;
    a group that cannot be shown to be over still counts, as it did before."""
    for bad in (None, "0900", [], 0):
        # a TEMPO with no end: kept
        rec = passing_fog()
        rec["fcsts"][1]["timeTo"] = bad
        s = bp.taf_summary(rec, LONDON, Z(19, 20))
        assert s["verdict"] == "possible dense fog" and "already under way at page build (Thursday 8 pm)," in s["sentence"], repr(bad)
        # the last prevailing line with no end: kept
        rec = taf(Z(19, 4, 40), Z(19, 5), Z(20, 5), [group(Z(19, 5), Z(20, 5), 0.25, "FG")])
        rec["fcsts"][0]["timeTo"] = bad
        assert bp.taf_summary(rec, LONDON, Z(19, 20))["verdict"] == "dense fog", repr(bad)
        del rec["fcsts"][0]["timeTo"]
        assert bp.taf_summary(rec, LONDON, Z(19, 20))["verdict"] == "dense fog"
        # a prevailing line with no end but an FM after it: the FM ends it
        rec = morning_fog()
        rec["fcsts"][0]["timeTo"] = bad
        assert bp.taf_summary(rec, LONDON, Z(19, 8))["verdict"] == "dense fog", repr(bad)
        assert bp.taf_summary(rec, LONDON, Z(19, 20))["verdict"] == "no fog", repr(bad)


def test_group_that_has_not_begun_is_never_over():
    """A nonsense end time on a group still ahead (AWC decoded HKJK's "TEMPO
    0813/0817" a week early, 2026-11-15) must not remove the group."""
    rec = passing_fog()
    rec["fcsts"][2]["timeTo"] = int(Z(12, 4).timestamp())   # PROB30 Friday 01:00, "ending" a week before
    s = bp.taf_summary(rec, LONDON, Z(19, 12))
    assert s["verdict"] == "possible dense fog" and s["sentence"].endswith("around Friday 1 am through Friday 5 am.")


# ------------------------------------------------------- A3: the issue stamp

def test_issue_stamp_carries_its_date():
    """An airport page shows no build time, and the page is read for a day
    after the bake: "issued 17:00Z" alone would read as today's."""
    s = bp.taf_summary(VABP, TZ["VABP"], SAVED)
    assert s["sentence"].startswith("The airport's own terminal forecast (TAF issued 17:00Z 15 Nov) ")
    assert undated(s["sentence"]) == BEFORE["VABP"]["sentence"], "nothing else in the sentence moved"
    html, data = bake("VABP", VABP, SAVED)
    assert "(TAF issued 17:00Z 15 Nov)" in html and "(TAF issued 17:00Z 15 Nov)" in data["forecast"]["wording"]
    assert "(TAF issued 17:00Z)" not in html
    assert bp.taf_summary(morning_fog(), LONDON, Z(19, 4, 50))["sentence"].startswith(
        "The airport's own terminal forecast (TAF issued 04:40Z 19 Nov) ")


# ---------------------------------- B: where the runway table says it came from
# Until 2026-11-30 every airport page with a runway table said "From FAA NASR /
# curated AIP Canada research": US pages named a Canadian source, and Canadian
# pages did not say who researched them, from what, that their runway lengths
# come from OurAirports, or that the Canadian fields are a selected set.

BUILT = datetime(2026, 11, 30, 12, 0, tzinfo=UTC)
US_ENDS = [{"e": "28R", "len": 11870, "als": "ALSF2", "rvr": "T", "ils": "IIIB", "lpv": 1, "tier": 50},
           {"e": "10L", "len": 11870, "als": None, "rvr": None, "ils": None, "lpv": 0, "tier": 400}]
CA_ENDS = [{"e": "23", "len": 10500, "als": "ALSF2", "rvr": "Y", "ils": "II", "lpv": 1, "tier": 100, "cur": 1},
           {"e": "05", "len": 10500, "als": None, "rvr": None, "ils": None, "lpv": 0, "tier": 400, "cur": 1}]
US_NOTE = "From FAA NASR (approach lights, length, RVR, ILS category) and FAA CIFP (LPV)."
# What the record shows (checked 2026-11-30): the airports were chosen by a fog-hours
# rule (0a447d68), not one by one; an AI agent fleet did the research, mainly from
# CFS pages and NAV CANADA's LPV map and ILS list (c44a4dbd); verifier agents
# re-checked only the CAT II/III, ALSF and RVR claims and a few airports, so 17 of
# the 37 pages have nothing re-checked and the note names no checking; no CAP
# approach chart was read, so the LPV end is mostly inferred. Not "by hand", not
# "hand-picked", not "from CAP charts", not "checked by verifier agents".
CA_NOTE = ("This airport is one of a set of Canadian fields chosen by fog hours, with curated data: approach lights, "
           "RVR and approach type were researched by AI agents, mainly from the Canada Flight Supplement and NAV "
           "CANADA's LPV map and ILS list. Which runway end has an LPV approach is mostly inferred, not read from the "
           "approach chart. Runway lengths come from OurAirports. Runway ends rated low-confidence are left out, so "
           "this table may not list every runway end. Not authoritative data.")
REST = " Approach-light class and minima tier drive how low an approach can be flown"


def runway_note(icao, ends):
    """The page as main() bakes it for these runway ends, and the note under its runway table (None: no table)."""
    html, _ = bp.page(airport(icao), ends, False, {}, None, _ATLAS["window"], {}, BUILT)
    m = re.search(r"<h2>Runway infrastructure</h2>.*?<p class=\"note\">(.*?)</p>", html, re.S)
    return html, (m.group(1) if m else None)


def test_runway_note_on_a_us_page_names_the_faa_and_no_canadian_source():
    html, note = runway_note("KSFO", US_ENDS)
    assert note.startswith(US_NOTE + REST), note
    for words in ("Canad", "AIP", "OurAirports", "curated", "agents"):
        assert words not in note, words
    assert "AIP Canada research" not in html


def test_runway_note_on_a_canadian_page_says_what_the_curated_set_is():
    html, note = runway_note("CYHZ", CA_ENDS)
    assert note.startswith(CA_NOTE + REST), note
    assert "FAA" not in note
    assert "AIP Canada research" not in html
    for claim in ("by hand", "hand-picked", "Canada Air Pilot charts", "checked by verifier"):
        assert claim not in html, claim


def test_no_runway_ends_means_no_runway_table_and_no_note():
    for ends in (None, []):
        html, note = runway_note("EGLL", ends)
        assert note is None and "Runway infrastructure" not in html


def test_every_chase_airport_gets_the_note_its_own_ends_call_for():
    """Every airport in the committed chase.json, baked with its own ends the way
    main() does: the 37 curated Canadian fields say so, no US field names Canada."""
    doc = bp.read_json(bp.APP_DATA / "chase.json")
    n_ca = 0
    for icao, ends in doc["airports"].items():
        _, note = runway_note(icao, ends)
        if all(e.get("cur") for e in ends):
            n_ca += 1
            assert note.startswith(CA_NOTE + REST), (icao, note)
        else:
            assert not any(e.get("cur") for e in ends), f"{icao} mixes curated and FAA ends"
            assert note.startswith(US_NOTE + REST), (icao, note)
    assert n_ca == doc["meta"]["ca"] > 0, (n_ca, doc["meta"])


# ------------------------------- Palm Beach: KPBI in the atlas, KDJT outside

# AWC files Palm Beach as KDJT only (the FAA renamed the field in 2026; asked
# for KPBI it answers nothing), so until 2026-12-01 /fog/kpbi/ had no TAF and
# no report. The table is app/src/renamed_ids.json. These records are cut-down
# stand-ins in AWC's shape, served by a stub, never fetched.
KDJT_METAR = {"icaoId": "KDJT", "obsTime": int(Z(24, 21, 53).timestamp()),
              "rawOb": "METAR KDJT 242153Z 05008KT 10SM SCT031 BKN110 26/19 A2998 RMK AO2 SLP151 T02560189 $"}
KSFO_METAR = {"icaoId": "KSFO", "obsTime": int(Z(24, 21, 56).timestamp()),
              "rawOb": "METAR KSFO 242156Z 07004KT 10SM SCT033 BKN200 14/10 A3009 RMK AO2 SLP188 T01440100"}


@contextmanager
def awc_answers(records):
    """bp's urlopen answers every request with these records; the URLs asked are collected."""
    asked = []

    def urlopen(req, timeout=0):
        asked.append(req.full_url)
        return io.BytesIO(json.dumps(records).encode())
    old = bp.urllib.request.urlopen
    bp.urllib.request.urlopen = urlopen
    try:
        with redirect_stdout(io.StringIO()):
            yield asked
    finally:
        bp.urllib.request.urlopen = old


def test_awc_is_asked_for_kdjt_and_the_answer_is_filed_under_kpbi():
    with awc_answers([KDJT_METAR, KSFO_METAR]) as asked:
        obs = bp.awc_batch("metar", ["KSFO", "KPBI"])
    assert asked == [f"{bp.AWC}/metar?ids=KDJT,KSFO&format=json"], asked
    assert sorted(obs) == ["KPBI", "KSFO"], sorted(obs)
    assert obs["KPBI"] == KDJT_METAR, "the record itself is AWC's, unchanged"
    # TAFs: the same, and mostRecent still picks between KDJT's records
    old_taf = dict(taf(Z(19, 4, 40), Z(19, 5), Z(20, 5), [], icao="KDJT"), mostRecent=0)
    new_taf = dict(taf(Z(19, 10, 40), Z(19, 12), Z(20, 12), [], icao="KDJT"), mostRecent=1)
    with awc_answers([old_taf, new_taf]) as asked:
        tafs = bp.awc_batch("taf", ["KPBI"])
    assert asked == [f"{bp.AWC}/taf?ids=KDJT&format=json"] and list(tafs) == ["KPBI"], (asked, tafs)
    assert tafs["KPBI"] == new_taf


def test_the_last_good_cache_is_keyed_by_the_atlas_id():
    with tempfile.TemporaryDirectory() as tmp:
        cache = Path(tmp) / "out" / "awc_cache.json"
        with awc_answers([KDJT_METAR]):
            obs = bp.awc_batch("metar", ["KPBI"])
        with temp_constant("AWC_CACHE", cache), redirect_stdout(io.StringIO()):
            bp.awc_with_last_good({}, obs, Z(24, 22, 24))
            assert list(json.loads(cache.read_text())["metar"]) == ["KPBI"]
            _, again = bp.awc_with_last_good({}, {}, Z(24, 23, 24))   # AWC down an hour later
        assert list(again) == ["KPBI"], again


def _redirects(iata, covered, atlas, by_size=None):
    """write_404_and_redirects into a temp directory: (_redirects lines, 404.html)."""
    with tempfile.TemporaryDirectory() as tmp, temp_constant("APP_PUB", Path(tmp)), redirect_stdout(io.StringIO()):
        bp.write_404_and_redirects(iata, covered, atlas, set(), by_size=by_size)
        return (Path(tmp) / "_redirects").read_text().splitlines(), (Path(tmp) / "404.html").read_text()


RENAMED_LINES = ["/fog/kdjt /fog/kpbi/ 301", "/fog/kdjt/ /fog/kpbi/ 301",
                 "/fog/djt /fog/kpbi/ 301", "/fog/djt/ /fog/kpbi/ 301"]


def test_kdjt_and_djt_redirect_to_the_palm_beach_page_first_in_the_file():
    lines, page = _redirects({"KPBI": "PBI", "KSFO": "SFO"}, {"KPBI", "KSFO"}, {"KPBI", "KSFO"})
    assert lines[:4] == RENAMED_LINES, lines
    assert "/fog/pbi /fog/kpbi/ 301" in lines and "/fog/sfo /fog/ksfo/ 301" in lines
    # the map is 404.html's fog-404 data block and the match is /fog/_404.js (CSP restructure 2026-12-01)
    M = json.loads(data_block(page, "fog-404"))["airports"]
    assert M["djt"] == M["kdjt"] == M["pbi"] == "kpbi", M
    assert "{3,4}" in bp.NOT_FOUND_JS, "the 404 page's match must take kdjt's four characters"
    # a full file is cut at the cap from the END: Palm Beach's lines stay
    many = {f"K{n:03d}": f"Q{n:02d}" for n in range(1000)}
    lines, _ = _redirects(dict(many, KPBI="PBI"), set(many) | {"KPBI"}, set(many) | {"KPBI"},
                          by_size={i: "large" for i in many})
    assert len(lines) == 1990 and lines[:4] == RENAMED_LINES, (len(lines), lines[:4])
    # no Palm Beach page, no redirect to one
    lines, page = _redirects({"KSFO": "SFO"}, {"KSFO"}, {"KSFO"})
    assert not any("kpbi" in ln for ln in lines) and '"djt"' not in page, lines


# ------------------------- C: OurAirports names stay text (security sweep 2026-12-01)
# Airport names, municipalities and IATA codes come from the OurAirports dump
# and went into the baked HTML as spelled there (clean_upstream covers the
# TAF/METAR/NWS feeds only). A page now parses into the same elements whatever
# the name; data.json, index.json and the JSON-LD keep the raw text.

EVIL = '<script>x</script> & "Q"'
EVIL_H = "&lt;script&gt;x&lt;/script&gt; &amp; &quot;Q&quot;"
LD = re.compile(r'<script type="application/ld\+json">(.*?)</script>', re.S)


class Parsed(HTMLParser):
    """What an HTML parser makes of a page: the element sequence, each
    element's attributes, the text of <script> elements and the other text.
    Python's parser treats <title> as text-only, as browsers do."""

    def __init__(self, page):
        super().__init__(convert_charrefs=True)
        self.tags, self.attrs, self.scripts, self.text, self._script = [], [], [], [], False
        self.feed(page)
        self.close()

    def handle_starttag(self, tag, attrs):
        self.tags.append(tag)
        self.attrs.append((tag, dict(attrs)))
        self._script = tag == "script"

    def handle_endtag(self, tag):
        self.tags.append("/" + tag)
        self._script = False

    def handle_data(self, data):
        (self.scripts if self._script else self.text).append(data)


def outside_ld(page):
    """The page with its JSON-LD blocks taken out (they hold the raw name)."""
    return LD.sub("", page)


def assert_name_is_text(evil_html, plain_html, *raw):
    """evil_html is the same page as plain_html with names swapped for markup."""
    ev, pl = Parsed(evil_html), Parsed(plain_html)
    assert ev.tags == pl.tags, "the name added or removed elements"
    assert "x" not in ev.scripts and len(ev.scripts) == len(pl.scripts)
    rest = outside_ld(evil_html)
    assert "<script>x" not in rest and "</script> &" not in rest and '"Q"' not in rest, \
        "outside the JSON-LD the raw name appears nowhere, attributes included"
    text = "".join(ev.text)
    for r in raw:
        assert r in text, f"{r!r} reads back as itself"
    for block in LD.findall(evil_html):
        json.loads(block)   # the JSON-LD still parses


def test_esc_touches_only_the_four_characters():
    assert bp.esc(EVIL) == EVIL_H
    for plain in ("San Francisco International Airport", "St. John's International Airport", "Val-d'Or",
                  "Zürich — Flughafen", "Sydney (Mascot)", ""):
        assert bp.esc(plain) == plain, plain


def test_an_airport_name_with_markup_stays_text_on_its_page():
    plain_grid = airport("KSFO")["grid"]
    grids = {"as recorded": plain_grid, "no season (name in the season line)": [[0.0] * 24 for _ in range(12)],
             "year-round (name in the season lead)": [[5.0] * 24 for _ in range(12)]}
    for label, grid in grids.items():
        pages = {}
        for name, iata, muni in ((EVIL, "<i>", EVIL), ("Plain Field", "SFO", "Plain Town")):
            a = airport("KSFO", name=name, grid=grid)
            near = [(airport("KOAK", name=name), 9)]
            pages[name] = bp.page(a, None, False, {}, None, _ATLAS["window"], {}, BUILT, iata=iata,
                                  city_link=(muni, f"{bp.SITE}/fog/city/x/"), nearby=near)
        (html, data), (plain_html, _) = pages[EVIL], pages["Plain Field"]
        assert_name_is_text(html, plain_html, EVIL, f"KSFO / <i> fog forecast — will it be foggy at {EVIL} tomorrow?")
        assert f"<h1><b>KSFO / &lt;i&gt;</b> — {EVIL_H}</h1>" in html, label
        assert f"{EVIL_H} city page" in html and f"KOAK {EVIL_H}</a>" in html, label
        if "year-round" in label:
            assert f"Fog occurs <b>year-round</b> at {EVIL_H}, peaking" in html
        if "no season" in label:
            assert f'<div class="blk">{EVIL_H} has no real fog season' in html
        # the machine layers keep the raw text
        assert data["name"] == EVIL and data["nearby"][0]["name"] == EVIL, label
        assert data["capability"]["summary"].startswith(EVIL + " has "), label
        if label != "as recorded":
            assert EVIL in data["climatology"]["season"]["summary"], label
        ld = json.loads(LD.findall(html)[0])["@graph"]
        assert ld[0]["@type"] == "Airport" and ld[0]["name"] == EVIL and ld[0]["iataCode"] == "<i>"
        assert ld[1]["breadcrumb"]["itemListElement"][-1]["name"] == "KSFO / <i>"
        og = next(at for t, at in Parsed(html).attrs if t == "meta" and at.get("property") == "og:title")
        assert og["content"] == f"KSFO / <i> fog forecast — {EVIL}".replace('"', "'"), og


def test_a_city_name_with_markup_stays_text_on_its_page():
    """KSFO is a marine-layer station: the city name is also in that sentence."""
    pages = {}
    for muni, name in ((EVIL, EVIL), ("Plain Town", "Plain Field")):
        a = airport("KSFO", name=name, grid=[[5.0] * 24 for _ in range(12)])
        pages[muni] = bp.city_page((muni, "US-CA", "US", "testville"), [a], a, None, _ATLAS["window"], {}, {}, BUILT)
    (html, data), (plain_html, _) = pages[EVIL], pages["Plain Town"]
    disp = f"{EVIL}, CA"
    assert_name_is_text(html, plain_html, disp, f"{EVIL}'s famous \"fog\"", f"Measured at {EVIL} (KSFO).")
    # the attribute an unescaped '"' ended: its value reads back whole
    alt = next(at for t, at in Parsed(html).attrs if t == "link" and at.get("rel") == "alternate")
    assert alt["title"] == f"{disp} fog data (JSON)", alt
    assert f"<h1>Fog in <b>{EVIL_H}, CA</b></h1>" in html and f"<h2>When {EVIL_H} fogs in</h2>" in html
    assert f'<nav class="crumb"><a href="{bp.SITE}/">Fog Atlas</a> › <a href="{bp.SITE}/fog/city/">Cities</a> › {EVIL_H}, CA</nav>' in html
    assert data["city"] == EVIL and data["stations"][0]["name"] == EVIL
    ld = json.loads(LD.findall(html)[0])["@graph"]
    assert ld[0]["name"] == EVIL and ld[1]["breadcrumb"]["itemListElement"][-1]["name"] == disp
    assert ld[2]["mainEntity"][0]["name"] == f"Will it be foggy in {EVIL} tomorrow?"


def test_list_and_hub_pages_keep_names_as_text():
    def lists(name):   # two regions, the rankings, CAT III, CAT II and EFVS: every list page has a row
        atlas = [airport("KFAT", name=name), airport("KBFL", name=name), airport("KSMF", name=name, catIls="CATII"),
                 airport("VIDP", name=name)]
        return {url: (h, d) for url, h, d in bp.bake_lists(atlas, {a["icao"]: a for a in atlas}, None, BUILT)}
    evil, plain = lists(EVIL), lists("Plain Field")
    assert set(evil) == set(plain) and len(evil) == 7
    seen = 0
    for url, (h, d) in evil.items():
        assert_name_is_text(h, plain[url][0])
        rows = d.get("stations") or d.get("airports")
        if rows:
            seen += 1
            assert all(r["name"] == EVIL for r in rows), url
            assert f"<td>{EVIL_H}</td>" in h, url
    assert seen == 7, seen

    def hub(name, place):
        a = airport("KSFO")
        e = {"icao": "KSFO", "name": name, "country": a["country"], "place": place,
             "fc": {"taf": {"verdict": "dense fog", "issued": "2026-11-30T06:00Z"}},
             "obs": {"fog": True, "visibilityMi": 0.25, "time": "2026-11-30T11:00Z"}}
        return bp.forecast_hub([e], BUILT)
    (h, d), (ph, _) = hub(EVIL, EVIL), hub("Plain Field", "Plain Town")
    assert_name_is_text(h, ph)
    assert h.count(f'</a> {EVIL_H} <span class="tag">{EVIL_H}</span>') == 2   # TAF table and observation table
    assert d["tafDenseFog"][0]["name"] == d["tafDenseFog"][0]["place"] == EVIL
    assert d["fogAtLatestObservation"][0]["name"] == EVIL


def test_the_city_index_escapes_its_names():
    """main() bakes /fog/city/ and cannot run here (network, 7,000 pages); its row template is read."""
    src = inspect.getsource(bp.main)
    assert '{esc(m)} <span class="tag">{esc(r)}</span></a>' in src
    assert '"city": key[0], "region": key[1]' in src, "index.json keeps the raw city and region"


def test_a_name_cannot_take_over_its_json_ld_block():
    """'<!--' then '<script' inside a script element stops the real '</script>'
    from ending it. ld_json escapes the '<!--'; a JSON parser reads it back."""
    name = "<!--<script>"
    html, data = bp.page(airport("KSFO", name=name), None, False, {}, None, _ATLAS["window"], {}, BUILT)
    block = LD.findall(html)[0]
    assert "<!--" not in block and "<script" in block
    assert json.loads(block)["@graph"][0]["name"] == name == data["name"]
    assert bp.ld_json({"a": "x<!--y"}) == '{"a":"x\\u003c!--y"}'


def test_plain_names_render_byte_identically():
    """With esc() swapped for the identity, a name with none of & < > " bakes
    the same bytes: the escaping adds nothing to an ordinary page."""
    def everything():
        out = []
        for name, muni in (("San Francisco International Airport", "San Francisco"),
                           ("St. John's International Airport", "St. John's")):
            a = airport("KSFO", name=name)
            out.append(bp.page(a, None, False, {}, None, _ATLAS["window"], {}, BUILT, iata="SFO",
                               city_link=(muni, "u"), nearby=[(airport("KOAK", name=name), 9)]))
            out.append(bp.city_page((muni, "US-CA", "US", "s"), [a], a, None, _ATLAS["window"], {}, {}, BUILT))
            atlas = [airport("KFAT", name=name), airport("KBFL", name=name)]
            out.append(bp.bake_lists(atlas, {x["icao"]: x for x in atlas}, None, BUILT))
            out.append(bp.forecast_hub([{"icao": "KSFO", "name": name, "country": "US", "place": muni,
                                         "fc": {"taf": {"verdict": "dense fog", "issued": "2026-11-30T06:00Z"}},
                                         "obs": None}], BUILT))
        return json.dumps(out)
    with temp_constant("esc", str):
        unescaped = everything()
    assert everything() == unescaped


# The country code (OurAirports), the runway end's words (chase.json), a cause
# code with no label and a capability source tag with no label (the atlas)
# reached the HTML raw too, until 2026-12-01. main.ts escaped them in the map's
# panel; the baked pages now do the same, and keep them raw in data.json.

def test_a_country_code_with_markup_stays_text_on_list_and_hub_pages():
    def lists(country):   # "ZZ" for the plain twin: foggiest-us-airports is empty for both
        atlas = [airport("KFAT", country=country), airport("KBFL", country=country),
                 airport("KSMF", country=country, catIls="CATII"), airport("VIDP", country=country)]
        return {url: (h, d) for url, h, d in bp.bake_lists(atlas, {a["icao"]: a for a in atlas}, None, BUILT)}
    evil, plain = lists(EVIL), lists("ZZ")
    assert set(evil) == set(plain) and len(evil) == 7
    seen = 0
    for url, (h, d) in evil.items():
        assert_name_is_text(h, plain[url][0])
        rows = d.get("airports") or []
        if rows:
            seen += 1
            assert f"<td>{EVIL_H}</td>" in h, url
            assert all(r["country"] == EVIL for r in rows), url   # data.json keeps the raw code
    assert seen >= 4, seen   # the rankings, CAT III, CAT II and EFVS pages

    def hub(country):   # one airport in every table the hub has: likely, TAF, NWS, observation; one more in "some chance"
        nws = {"verdict": "patchy fog", "office": "MTR", "officeName": "San Francisco, CA", "issued": "2026-11-30T09:00Z",
               "issuedShort": "1 am Mon", "mentions": [{"kind": "patchy fog", "phrase": "Patchy fog before 8am",
                                                        "period": "Tonight", "periodLabel": "Monday night"}]}
        e1 = {"icao": "KSFO", "name": "Plain Field", "country": country, "place": "Plain Town",
              "fc": {"public": True, "peakPct": 60, "peakAtLocal": "2026-12-01T06:00:00-08:00",
                     "taf": {"verdict": "dense fog", "issued": "2026-11-30T06:00Z"}, "nws": nws},
              "obs": {"fog": True, "visibilityMi": 0.25, "time": "2026-11-30T11:00Z"}}
        e2 = {"icao": "KOAK", "name": "Plain Field", "country": country, "place": None,
              "fc": {"public": True, "peakPct": 30, "peakAtLocal": "2026-12-01T07:00:00-08:00"}, "obs": None}
        return bp.forecast_hub([e1, e2], BUILT)
    (h, d), (ph, _) = hub(EVIL), hub("ZZ")
    assert_name_is_text(h, ph, EVIL)
    assert h.count(f"<td>{EVIL_H}</td>") == 5, h.count(f"<td>{EVIL_H}</td>")
    for key in ("likely", "someChance", "tafDenseFog", "nwsForecastFog", "fogAtLatestObservation"):
        assert d[key][0]["country"] == EVIL, key


EVIL_LOWER_H = bp.esc(EVIL.lower())   # cause_text() names an unlabelled cause code in lower case


def test_runway_ends_causes_and_capability_tags_stay_text():
    def bake_with(word, ends_word):
        a = airport("KSFO", causes={word: 60.0, "FG": 30.0}, catConfidence=word, catIls=word, ils="yes", lpv="no")
        ends = [{"e": ends_word, "als": ends_word, "ils": ends_word, "lpv": 0, "len": 11870, "rvr": "Y"},
                {"e": "10R", "als": None, "ils": None, "lpv": 1, "len": 10602, "rvr": None}]
        return bp.page(a, ends, False, {}, None, _ATLAS["window"], {}, BUILT)
    (html, data), (plain_html, _) = bake_with(EVIL, EVIL), bake_with("QQ", "28R")
    assert_name_is_text(html, plain_html, EVIL)
    # the runway table, as main.ts's chaseRowBadges writes the same three words
    assert f"<tr><td><b>{EVIL_H}</b></td><td>{EVIL_H}</td><td>CAT {EVIL_H}</td><td>11,870 ft</td><td>RVR</td></tr>" in html
    assert "<tr><td><b>10R</b></td><td>—</td><td>LPV</td><td>10,602 ft</td><td>—</td></tr>" in html
    # the unlabelled cause, in the facts box and in the "when it fogs in" line
    assert f'<dd data-fact="causes">{EVIL_LOWER_H} 60%, fog 30%</dd>' in html
    assert f"— {EVIL_LOWER_H} 60%, fog 30%. The strip above" in html
    # the unlabelled source tag in the facts box, and tag and category in the capability sentence
    assert f'<dd data-fact="capability">CAT I ILS · {EVIL_H}</dd>' in html
    assert f'<div class="blk">{bp.esc(airport("KSFO")["name"])} has {EVIL_H} ILS approaches ({EVIL_H}); without' in html
    # data.json and the JSON-LD keep the raw text
    assert data["capability"]["source"] == data["capability"]["ilsCategory"] == EVIL
    assert EVIL in data["climatology"]["causes"]
    assert data["capability"]["summary"].endswith(f"has {EVIL} ILS approaches ({EVIL}); without CAT II/III, every sub-CAT-I "
                                                  "hour is a diversion for a conventionally equipped aircraft."), data["capability"]["summary"]
    faq = json.loads(LD.findall(html)[0])["@graph"][2]["mainEntity"]
    assert any(q["acceptedAnswer"]["text"] == data["capability"]["summary"] for q in faq)


def test_every_runway_end_cause_and_source_tag_on_file_renders_byte_identically():
    """With esc() swapped for the identity, every chase.json airport bakes the
    same bytes with its own runway ends, causes and capability record; and no
    value in chase.json or the atlas has one of & < > " for esc() to touch.
    The name is held plain: a few real names carry '&' or '"' ("Bill & Hillary
    Clinton National Airport/Adams Field") and are escaped on purpose."""
    doc = bp.read_json(bp.APP_DATA / "chase.json")["airports"]

    def bake_all():
        return [bp.page(airport(icao, name="Plain Field"), ends, False, {}, None, _ATLAS["window"], {}, BUILT)[0]
                for icao, ends in doc.items()]
    with temp_constant("esc", str):
        unescaped = bake_all()
    assert bake_all() == unescaped
    words = {str(e.get(k)) for ends in doc.values() for e in ends for k in ("e", "als", "ils") if e.get(k)}
    words |= {bp.ALS_LABEL.get(e["als"], e["als"]) for ends in doc.values() for e in ends if e.get("als")}
    airports = _ATLAS["by"].values()
    words |= {k.lower() for a in airports for k in (a.get("causes") or {})}
    words |= {str(a[k]) for a in airports for k in ("catConfidence", "catIls", "country") if a.get(k)}
    assert len(words) > 20, sorted(words)
    assert [w for w in words if bp.esc(w) != w] == [], "values esc() changes"


# ------------------ D: the live script's visibility is a number (sweep 2026-12-01)
# _fog.js writes AWC's visib (through /api/metar) into innerHTML. Only a
# finite number may pass; the wording for real values is what it was.

# The page's data reaches _fog.js as the text of its fog-data JSON block
# (since 2026-12-01; window.__FOG before): the stub document hands the script
# that text, as a browser's textContent would. data null: the page has no
# fog-data block (getElementById answers null, as a browser does), and
# legacy, when given, is the window.__FOG an older page set.
FOG_JS_RUN = r"""
const fs = require("fs");
const [src, cases, data, legacy] = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
(async () => {
  const out = [];
  for (const ob of cases) {
    const urls = [];
    const el = data === null ? {} : { "fog-data": { textContent: data } };
    const get = (id) => (id === "fog-data" ? el[id] || null : (el[id] = el[id] || { hidden: true, innerHTML: "", textContent: "" }));
    globalThis.window = legacy ? { __FOG: legacy } : {};
    globalThis.document = { getElementById: get };
    globalThis.fetch = async (url) => {
      urls.push(String(url));
      return { json: async () => (String(url).startsWith("/api/metar") ? [ob] : {}) };
    };
    (0, eval)(src);
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
    out.push({ verdict: get("verdict").innerHTML, strip: get("strip").innerHTML, ctx: get("ctx").textContent, urls });
  }
  process.stdout.write(JSON.stringify(out));
})();
"""

STUB_FOG_DATA = json.dumps({"icao": "KSFO", "clim": [[0] * 24 for _ in range(12)], "climLabel": "vis < 1 mile",
                            "covered": False, "tz": "UTC"})


def run_node(runner, payload):
    """Run a stub-DOM runner under node on a JSON payload (None: no node here)."""
    node = shutil.which("node")
    if not node:
        return None
    with tempfile.TemporaryDirectory() as tmp:
        (Path(tmp) / "in.json").write_text(json.dumps(payload))
        (Path(tmp) / "run.cjs").write_text(runner)
        r = subprocess.run([node, str(Path(tmp) / "run.cjs"), str(Path(tmp) / "in.json")],
                           capture_output=True, text=True, timeout=60)
    assert r.returncode == 0, r.stderr
    return json.loads(r.stdout)


def run_fog_js(src, observations, data=STUB_FOG_DATA, full=False, legacy=None):
    """The verdict line _fog.js writes for each /api/metar record (None: no node
    here); full=True: what it wrote to #verdict, #strip and #ctx and what it fetched."""
    got = run_node(FOG_JS_RUN, [src, observations, data, legacy])
    if got is None or full:
        return got
    return [o["verdict"] for o in got]


def test_live_visibility_is_a_number_or_unknown():
    assert "Number.isFinite(v)" in bp.FOG_JS, "the guard is in the template _fog.js is written from"
    raw = "METAR KSFO 301156Z 00000KT"
    no_fog = '<span class="ok">No fog right now</span> — visibility {} at KSFO (301156Z).'
    cases = [  # (visib, the line) — the first seven read as they did before 2026-12-01
        (10, no_fog.format("10 mi")), ("10+", no_fog.format("10 mi")), ("6+", no_fog.format("6 mi")),
        (1, no_fog.format("1 mi")), (0.25, "<b>Fog now</b> — visibility 0.25 miles at KSFO (301156Z)."),
        (None, no_fog.format("unknown")), ("<img src=x onerror=alert(1)>", no_fog.format("10 mi")),
        (["<img src=x onerror=alert(1)>"], no_fog.format("unknown")),   # was "<img src=x onerror=alert(1)> mi"
        ({"a": "<b>x</b>"}, no_fog.format("unknown")), (True, no_fog.format("unknown")),
        ("Infinity", no_fog.format("unknown")),
    ]
    got = run_fog_js(bp.FOG_JS, [{"visib": v, "rawOb": raw} for v, _ in cases] + [{"rawOb": raw}])
    if got is None:
        print("     (node not found: the template check ran, the script did not)")
        return
    for (v, want), line in zip(cases, got):
        assert line == want, (v, line)
        assert "<img" not in line and "object" not in line, (v, line)
    assert got[-1] == no_fog.format("unknown"), "no visib field at all"


# --------------------- E: no inline script but the hashed redirect (CSP, 2026-12-01)
# The Content-Security-Policy(-Report-Only) in app/public/_headers dropped
# 'unsafe-inline' from script-src. What ran inline before: the pages.dev
# redirect line (every page, now allowed by its sha256), window.__FOG on each
# airport page (now a fog-data JSON block read by /fog/_fog.js), the
# scorecard's refresh (now /fog/_scorecard.js) and the 404 page's alias hop
# (now a fog-404 JSON block read by /fog/_404.js). Data blocks never execute,
# so script-src does not govern them.

HEADERS = bp.APP_PUB / "_headers"
APP_INDEX = bp.HERE.parent / "app" / "index.html"
DATA_TYPES = {"application/json", "application/ld+json"}
BEACON_HOST = "https://static.cloudflareinsights.com"
# everything in the policy but script-src, as it was before the restructure
POLICY_REST = {
    "default-src": ["'self'"],
    "style-src": ["'self'", "'unsafe-inline'"],
    "img-src": ["'self'", "data:", "blob:", "https://basemaps.cartocdn.com", "https://*.basemaps.cartocdn.com"],
    "font-src": ["'self'", "data:"],
    "connect-src": ["'self'", "https://basemaps.cartocdn.com", "https://*.basemaps.cartocdn.com",
                    "https://cloudflareinsights.com", "https://static.cloudflareinsights.com"],
    "worker-src": ["'self'", "blob:"], "child-src": ["'self'", "blob:"],
    "frame-ancestors": ["'self'"], "base-uri": ["'self'"], "form-action": ["'self'"], "object-src": ["'none'"],
}


def csp():
    """The CSP line under /* in app/public/_headers: (header name, {directive: [sources]})."""
    lines = HEADERS.read_text().split("\n")
    start = next(i for i, ln in enumerate(lines) if ln.strip() == "/*")
    found = [ln.strip() for ln in lines[start + 1:] if re.match(r"\s+Content-Security-Policy(-Report-Only)?\s*:", ln, re.I)]
    assert len(found) == 1, f"one CSP header under /*, found {found}"
    name, _, value = found[0].partition(":")
    pol = {}
    for part in value.split(";"):
        toks = part.split()
        if toks:
            assert toks[0].lower() not in pol, f"{toks[0]} twice"
            pol[toks[0].lower()] = toks[1:]
    return name.strip(), pol


def sha256_source(text):
    """The CSP hash source for an inline script: sha256 of its exact UTF-8 text."""
    return "'sha256-" + base64.b64encode(hashlib.sha256(text.encode("utf-8")).digest()).decode() + "'"


def redirect_text():
    m = re.fullmatch(r"<script>(.*)</script>", bp.REDIRECT, re.S)
    assert m, bp.REDIRECT
    return m.group(1)


class Scripts(HTMLParser):
    """Each <script> element of a page as (attributes, text); the text is the
    raw content between the tags, which is what a browser hashes."""

    def __init__(self, page):
        super().__init__(convert_charrefs=False)
        self.found, self._cur = [], None
        self.feed(page)
        self.close()

    def handle_starttag(self, tag, attrs):
        if tag == "script":
            self._cur = (dict(attrs), [])

    def handle_endtag(self, tag):
        if tag == "script" and self._cur is not None:
            self.found.append((self._cur[0], "".join(self._cur[1])))
            self._cur = None

    def handle_data(self, data):
        if self._cur is not None:
            self._cur[1].append(data)


def data_block(page, block_id):
    """The text of the page's <script type="application/json" id=block_id>."""
    hits = [t for a, t in Scripts(page).found if a.get("id") == block_id]
    assert len(hits) == 1, f"{len(hits)} #{block_id} blocks"
    attrs = next(a for a, _ in Scripts(page).found if a.get("id") == block_id)
    assert attrs.get("type") == "application/json" and "src" not in attrs, attrs
    return hits[0]


def blocked(page, script_src):
    """What script-src would block on this page: each <script> with a src
    outside 'self' and the listed hosts, and each inline script that is not a
    data block and whose sha256 is not listed. Any type but the two JSON ones
    counts as script, the cautious reading."""
    out = []
    for attrs, text in Scripts(page).found:
        src = attrs.get("src")
        if src is not None:
            same_origin = src.startswith("/") and not src.startswith("//")
            host = re.match(r"(https://[^/]+)/", src)
            if not ((same_origin and "'self'" in script_src) or (host and host.group(1) in script_src)):
                out.append(("file", src))
        elif (attrs.get("type") or "").strip().lower() not in DATA_TYPES:
            if sha256_source(text) not in script_src:
                out.append(("inline", text.strip()[:70]))
    return out


def every_page_kind():
    """One of each page the bake writes, plus app/index.html: {label: html}."""
    pages = {}
    a = airport("KSFO")
    pages["airport (climatology only)"] = bp.page(a, None, False, {}, None, _ATLAS["window"], {}, BUILT)[0]
    r10 = {"KSFO": {(m, h): 0.05 for m in range(1, 13) for h in range(24)}}
    pages["airport (in verification)"] = bp.page({**a, "_covered": True}, None, True, r10, None, _ATLAS["window"], {}, BUILT,
                                                 iata="SFO", taf=morning_fog())[0]
    pages["city"] = bp.city_page(("San Francisco", "US-CA", "US", "san-francisco-ca"), [a], a, None, _ATLAS["window"], {}, {}, BUILT)[0]
    pages["hub /fog/forecast/"] = bp.forecast_hub([{"icao": "KSFO", "name": a["name"], "country": "US", "place": "San Francisco",
                                                    "fc": {"taf": {"verdict": "dense fog", "issued": "2026-11-30T06:00Z"}},
                                                    "obs": {"fog": True, "visibilityMi": 0.25, "time": "2026-11-30T11:00Z"}}], BUILT)[0]
    atlas = [airport("KFAT"), airport("KBFL"), airport("KSMF", catIls="CATII"), airport("VIDP")]
    for url, h, _ in bp.bake_lists(atlas, {x["icao"]: x for x in atlas}, None, BUILT):
        pages[f"list {url[len(bp.SITE):]}"] = h
    pages["index /fog/ (shell)"] = bp.shell(f"{bp.SITE}/fog/", "Airport fog forecasts", "d", [("Fog Atlas", f"{bp.SITE}/"), ("Airports", None)],
                                            "<h1>Airport fog forecasts</h1>", now_utc=BUILT)
    readme = bp.HERE.parent / "README.md"
    if readme.exists():
        pages["about (doc page)"] = bp.doc_page("about", "About Fog Atlas — t", readme, "d", BUILT)
    report = bp.HERE / "out" / "shadow_report.json"
    if report.exists():
        pages["scorecard"] = bp.scorecard_page(json.loads(report.read_text()), {"meta": {"publicAirports": ["KSFO"]}}, BUILT)
    pages["scorecard (none at build)"] = bp.scorecard_page(None, None, BUILT)
    pages["404"] = _redirects({"KSFO": "SFO", "KPBI": "PBI"}, {"KSFO"}, {"KSFO", "KPBI"})[1]
    pages["app/index.html"] = APP_INDEX.read_text()
    return pages


def test_the_csp_lists_no_unsafe_inline_and_the_redirect_hash():
    name, pol = csp()
    # report-only until the lead has seen the live console clean; this is the policy enforcing would apply
    assert name == "Content-Security-Policy-Report-Only", name
    src = pol["script-src"]
    for bad in ("'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'", "'wasm-unsafe-eval'", "*", "https:", "data:", "blob:"):
        assert bad not in src, f"script-src lists {bad}: {src}"
    hashes = [s for s in src if s.startswith("'sha")]
    assert set(src) - set(hashes) == {"'self'", BEACON_HOST}, src
    assert hashes == [sha256_source(redirect_text())], (hashes, sha256_source(redirect_text()))
    # nothing narrower overrides script-src for elements or attributes
    assert "script-src-elem" not in pol and "script-src-attr" not in pol, sorted(pol)
    rest = {k: v for k, v in pol.items() if k != "script-src"}
    assert rest == POLICY_REST, "the rest of the policy is as it was"


def test_the_redirect_line_is_the_same_bytes_in_the_bake_and_the_app():
    """A one-character edit to either copy, or to the hash, fails here."""
    inline = [t for a, t in Scripts(APP_INDEX.read_text()).found
              if "src" not in a and (a.get("type") or "").lower() not in DATA_TYPES]
    assert inline == [redirect_text()], inline
    assert APP_INDEX.read_text().count(bp.REDIRECT) == 1
    assert sha256_source(redirect_text()) in csp()[1]["script-src"]
    # and the hash really is of those bytes: one character off is another hash
    assert sha256_source(redirect_text().replace("fogatlas.org", "fogatlas.orq")) not in csp()[1]["script-src"]


def test_no_page_runs_a_script_the_policy_would_block():
    src = csp()[1]["script-src"]
    pages = every_page_kind()
    assert len(pages) >= 14, sorted(pages)
    for label, html in pages.items():
        assert blocked(html, src) == [], (label, blocked(html, src))
        if label != "404":   # 404.html is noindex and served at the address asked for; it never carried the hop
            assert html.count(bp.REDIRECT) == 1, label
            assert re.search(r"<head>\s*(<!--.*?-->\s*)?" + re.escape(bp.REDIRECT), html, re.S), \
                f"{label}: the redirect is the first thing in <head>, before anything paints"
    # every executable script element is the redirect line or a file; the rest is data
    for label, html in pages.items():
        for attrs, text in Scripts(html).found:
            kind = (attrs.get("type") or "").lower()
            assert "src" in attrs or kind in DATA_TYPES or text == redirect_text(), (label, attrs, text[:60])
            assert not ("src" in attrs and text.strip()), (label, attrs)


def test_every_script_file_a_page_loads_is_one_the_bake_writes():
    # the path, without the ?v= fingerprint (that has its own test below)
    loaded = {a["src"].split("?")[0] for html in every_page_kind().values() for a, _ in Scripts(html).found
              if a.get("src", "").startswith("/fog/")}
    assert loaded == {"/fog/_fog.js", "/fog/_scorecard.js", "/fog/_404.js"}, loaded
    with tempfile.TemporaryDirectory() as tmp, temp_constant("FOG", Path(tmp) / "fog"):
        bp.write_scripts()
        written = {f"/fog/{p.name}": p.read_text(encoding="utf-8") for p in (Path(tmp) / "fog").iterdir()}
    assert set(written) == loaded, sorted(written)
    assert written["/fog/_fog.js"] == bp.FOG_JS and written["/fog/_404.js"] == bp.NOT_FOUND_JS
    assert "write_scripts()" in inspect.getsource(bp.main), "main() writes them on every bake"
    # none of them may lean on a page global the inline scripts used to set,
    # but _fog.js, which reads window.__FOG only on a page with no fog-data
    # block: a page baked before 2026-12-01 still asks for this file
    for path, js in written.items():
        if path == "/fog/_fog.js":
            assert js.count("window.__FOG") == 1 and 'el ? JSON.parse(el.textContent) : window.__FOG' in js, path
        else:
            assert "window.__FOG" not in js, path


def test_every_json_data_block_goes_through_ld_json():
    """A data block is still a script element: '</script' or '<!--' in a value
    would end it early. Every one the templates write is escaped by ld_json."""
    src = Path(bp.__file__).read_text()
    sinks = re.findall(r'<script type="application/json"[^>]*>\{(.*?)\}</script>', src)
    assert len(sinks) == 2, sinks   # an airport page's fog-data, the 404 page's fog-404
    assert all(s.startswith("ld_json(") for s in sinks), sinks


def test_an_iata_code_with_markup_cannot_end_the_404_data_block():
    """IATA codes are OurAirports text; they are the keys of the 404 page's map."""
    evil = "</script><script>x()</script><!--"
    _, page = _redirects({"KSFO": evil, "KOAK": "OAK"}, set(), {"KSFO", "KOAK"})
    _, plain = _redirects({"KSFO": "SFO", "KOAK": "OAK"}, set(), {"KSFO", "KOAK"})
    assert Parsed(page).tags == Parsed(plain).tags
    assert len(Scripts(page).found) == len(Scripts(plain).found)
    assert json.loads(data_block(page, "fog-404"))["airports"][evil.lower()] == "ksfo"


def test_fog_js_draws_the_page_from_its_data_block():
    """The data block a baked page carries is what /fog/_fog.js reads: the
    climatology strip, the month line and the live fetches all come from it."""
    a = airport("KSFO")
    r10 = {"KSFO": {(m, h): (0.12 if h == 6 else 0.0) for m in range(1, 13) for h in range(24)}}
    for covered, r, label in ((False, {}, "below CAT I (~½ mi / 200 ft)"), (True, r10, "vis < 1 mile")):
        html, _ = bp.page({**a, "_covered": covered}, None, covered, r, None, _ATLAS["window"], {}, BUILT)
        block = data_block(html, "fog-data")
        data = json.loads(block)
        assert data == {"icao": "KSFO", "clim": data["clim"], "climLabel": label, "covered": covered, "tz": a["tz"]}, data
        assert len(data["clim"]) == 12 and all(len(row) == 24 for row in data["clim"])
        if covered:
            assert data["clim"][0][6] == 12.0 and data["clim"][0][5] == 0.0
        got = run_fog_js(bp.FOG_JS, [{"visib": 10, "rawOb": "METAR KSFO 301156Z"}], data=block, full=True)
        if got is None:
            print("     (node not found: the data block was checked, the script did not run)")
            return
        (o,) = got
        assert o["strip"].count("<rect ") == 24, o["strip"][:200]
        assert f"typical hours with {label} (local time)" in o["strip"], o["strip"][-200:]
        assert o["ctx"].endswith(f"of {label} conditions here."), o["ctx"]
        assert o["urls"][0] == "/api/metar?ids=KSFO&hours=3", o["urls"]
        assert ("/api/forecast" in o["urls"]) is covered, o["urls"]
        assert o["verdict"] == '<span class="ok">No fog right now</span> — visibility 10 mi at KSFO (301156Z).', o["verdict"]


# ---- F: a page asks for its scripts by their content (2026-12-01)
# The page contract changed (window.__FOG -> the fog-data block) while
# /fog/_fog.js kept its address. A browser keeps the script for hours and
# revalidates the HTML, so a returning visitor ran the old _fog.js against
# the new page and it threw. Each page now names each script by a fingerprint
# of its text, and _fog.js still reads a page baked before the change.

FINGERPRINT = re.compile(r"/fog/(_[a-z0-9]+\.js)\?v=([0-9a-f]{10})")


def test_each_script_is_loaded_by_an_address_that_changes_with_its_text():
    with tempfile.TemporaryDirectory() as tmp:
        bp.write_scripts(Path(tmp))
        written = {p.name: p.read_bytes() for p in Path(tmp).iterdir()}
    srcs = {a["src"] for html in every_page_kind().values() for a, _ in Scripts(html).found
            if a.get("src", "").startswith("/fog/")}
    assert {s.split("?")[0] for s in srcs} == {"/fog/_fog.js", "/fog/_scorecard.js", "/fog/_404.js"}, srcs
    assert len(srcs) == 3, f"every page asks for a script by the same address: {sorted(srcs)}"
    for src in srcs:
        m = FINGERPRINT.fullmatch(src)
        assert m, f"{src}: no ?v= fingerprint"
        # the first ten hex digits of the sha256 of the bytes the bake writes
        assert m.group(2) == hashlib.sha256(written[m.group(1)]).hexdigest()[:10], (src, m.group(1))

    # one character of _fog.js moves every airport page to a new address
    a = airport("KSFO")

    def fog_src():
        html = bp.page(a, None, False, {}, None, _ATLAS["window"], {}, BUILT)[0]
        (src,) = [at["src"] for at, _ in Scripts(html).found if at.get("src", "").startswith("/fog/_fog.js")]
        return src
    before = fog_src()
    edited = bp.FOG_JS.replace("11 pm", "11 pn", 1)
    assert len(edited) == len(bp.FOG_JS) and sum(x != y for x, y in zip(edited, bp.FOG_JS)) == 1
    with temp_constant("SCRIPTS", {**bp.SCRIPTS, "_fog.js": edited}):
        after = fog_src()
        with tempfile.TemporaryDirectory() as tmp:
            bp.write_scripts(Path(tmp))
            new_bytes = (Path(tmp) / "_fog.js").read_bytes()
    assert after != before, after
    assert after == "/fog/_fog.js?v=" + hashlib.sha256(new_bytes).hexdigest()[:10], after
    assert fog_src() == before, "the same text, the same address: a bake that changes nothing moves no cache"


def test_fog_js_still_draws_a_page_baked_before_the_data_block():
    """A page baked before 2026-12-01 sets window.__FOG inline, has no fog-data
    block, and asks for /fog/_fog.js at its fixed address, which now serves
    this file: the strip and the live line come out as from the data block."""
    legacy = json.loads(STUB_FOG_DATA)
    legacy.update(climLabel="vis < 1 mile", clim=[[12.0 if h == 6 else 0.0 for h in range(24)] for _ in range(12)])
    ob = [{"visib": 10, "rawOb": "METAR KSFO 301156Z"}]
    got = run_fog_js(bp.FOG_JS, ob, data=None, full=True, legacy=legacy)
    if got is None:
        print("     (node not found: the old-page fallback did not run)")
        return
    (old,) = got
    (new,) = run_fog_js(bp.FOG_JS, ob, data=json.dumps(legacy), full=True)
    assert old == new, (old, new)
    assert old["strip"].count("<rect ") == 24 and old["ctx"].endswith("of vis < 1 mile conditions here."), old
    assert old["urls"] == ["/api/metar?ids=KSFO&hours=3"], old["urls"]
    assert old["verdict"] == '<span class="ok">No fog right now</span> — visibility 10 mi at KSFO (301156Z).', old
    # a page with neither: nothing drawn, nothing fetched, and no error (run_node fails on one)
    (none,) = run_fog_js(bp.FOG_JS, ob, data=None, full=True)
    assert none == {"verdict": "", "strip": "", "ctx": "", "urls": []}, none


NOT_FOUND_RUN = r"""
const fs = require("fs");
const [src, data, paths] = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
const out = [];
for (const href of paths) {
  const u = new URL(href, "https://fogatlas.org");
  let went = null;
  globalThis.location = { pathname: u.pathname, search: u.search, hash: u.hash, replace: (to) => { went = to; } };
  globalThis.document = { getElementById: (id) => (id === "fog-404" ? { textContent: data } : null) };
  (0, eval)(src);
  out.push(went);
}
process.stdout.write(JSON.stringify(out));
"""


def test_the_404_script_sends_each_alias_where_the_inline_one_did():
    _, page = _redirects({"KSFO": "SFO", "KPBI": "PBI", "EGLL": "LHR"}, {"KSFO"}, {"KSFO", "KPBI", "EGLL"})
    cases = [
        ("/fog/KSFO/", "/fog/ksfo/"), ("/fog/Ksfo/?x=1#h", "/fog/ksfo/?x=1#h"),   # case first, as before
        ("/fog/sfo", "/fog/ksfo/"), ("/fog/sfo/", "/fog/ksfo/"), ("/fog/lhr/", "/fog/egll/"),
        ("/fog/djt/", "/fog/kpbi/"), ("/fog/kdjt", "/fog/kpbi/"),
        ("/fog/city/delhi/", "/fog/city/new-delhi/"), ("/fog/city/bombay", "/fog/city/mumbai/"),
        ("/fog/zzz/", None), ("/fog/city/nowhere/", None), ("/elsewhere/", None), ("/fog/ksfo/extra/", None),
        # an inherited key is not an alias: this one used to "redirect" to a function's source text
        ("/fog/city/constructor/", None), ("/fog/city/constructor", None),
    ]
    got = run_node(NOT_FOUND_RUN, [bp.NOT_FOUND_JS, data_block(page, "fog-404"), [p for p, _ in cases]])
    if got is None:
        print("     (node not found: the 404 script did not run)")
        return
    for (path, want), went in zip(cases, got):
        assert went == want, (path, went, want)


SCORECARD_RUN = r"""
const fs = require("fs");
const [src, cases] = JSON.parse(fs.readFileSync(process.argv[2], "utf8"));
(async () => {
  const out = [];
  for (const [built, live] of cases) {
    const box = { dataset: built === null ? {} : { built }, innerHTML: "baked" };
    globalThis.document = { getElementById: (id) => (id === "sc-status" ? box : null) };
    globalThis.fetch = async () => { if (live === "down") throw new Error("offline"); return { json: async () => live }; };
    (0, eval)(src);
    for (let i = 0; i < 3; i++) await new Promise((r) => setTimeout(r, 0));
    out.push(box.innerHTML);
  }
  process.stdout.write(JSON.stringify(out));
})();
"""


def test_the_scorecard_script_reads_the_bake_date_from_the_page():
    report = {"generated": "2026-11-01T17:57:06+00:00", "runs": 9000,
              "bar": {"pass": [{"icao": "KSFO", "n": 4000, "events_v10": 30, "skill_v10": 12.5, "skill_sub": 4.0}],
                      "fail": [], "insufficient_n": 7},
              "thresholds": {"v10": {"n": 4000, "brier_model": 0.01, "brier_clim": 0.02, "skill_pct": 50.0}}}
    html = bp.scorecard_page(report, {"meta": {"publicAirports": ["KSFO"]}}, BUILT)
    status = next(at for t, at in Parsed(html).attrs if t == "div" and at.get("id") == "sc-status")
    assert status["data-built"] == "2026-11-01", status
    none = next(at for t, at in Parsed(bp.scorecard_page(None, None, BUILT)).attrs if t == "div" and at.get("id") == "sc-status")
    assert none["data-built"] == "", none
    newer = dict(report, generated="2026-12-01T00:00:00+00:00", runs=9500)
    cases = [("2026-11-01", newer), ("2026-11-01", report), ("2026-12-01", newer), ("", report),
             ("2026-11-01", dict(newer, bar={"pass": []})), ("2026-11-01", "down")]
    got = run_node(SCORECARD_RUN, [bp.SCORECARD_JS, cases])
    if got is None:
        print("     (node not found: the scorecard script did not run)")
        return
    live = "<b>Scored through {}</b> (live) · {} hourly issuances · <b>1 airports</b> pass the bar."
    assert got == [live.format("2026-12-01", 9500), "baked", "baked", live.format("2026-11-01", 9000), "baked", "baked"], got


# ------------------------------------------------------------------ runner

def main() -> int:
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith("test_") and callable(f)]
    failed = 0
    for name, fn in tests:
        try:
            fn()
            print(f"ok   {name}")
        except Exception:
            failed += 1
            print(f"FAIL {name}")
            traceback.print_exc()
    print(f"{len(tests) - failed}/{len(tests)} passed")
    return 1 if failed else 0


def test_a_renamed_airport_says_what_the_faa_and_noaa_file_it_as():
    """Palm Beach: KPBI here, KDJT in its TAF and METAR text. The page, its
    data.json and its /fog/index.json row name both; no other airport changes."""
    html, data = bp.page(airport("KPBI"), None, False, {}, None, _ATLAS["window"], {}, BUILT)
    assert '<dt>Filed as</dt><dd data-fact="filedAs">KDJT (FAA identifier DJT): the FAA and NOAA now file this airport ' \
           'under that identifier, and its TAF and METAR are quoted as filed</dd>' in html, html[:400]
    assert data["icao"] == "KPBI" and data["filedAs"] == {"icao": "KDJT", "faa": "DJT"}
    assert bp.filed_as("KPBI") == {"filedAs": {"icao": "KDJT", "faa": "DJT"}}
    html, data = bp.page(airport("KSFO"), None, False, {}, None, _ATLAS["window"], {}, BUILT)
    assert "Filed as" not in html and "filedAs" not in data and bp.filed_as("KSFO") == {}
    src = Path(bp.__file__).read_text()
    assert src.count("**filed_as(icao)") == 2, "data.json and the /fog/index.json row both carry filedAs"


if __name__ == "__main__":
    sys.exit(main())
