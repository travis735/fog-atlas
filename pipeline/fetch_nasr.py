#!/usr/bin/env python3
"""Fetch FAA NASR 28-day subscriber file + CIFP for the cycle in effect, via
the APRA API.

Which cycle: the newest one whose effective date has passed, out of the two
APRA lists ("current" and "next"). APRA's "current" label cannot be trusted
by itself: on 2026-12-07 it still said 10/29 for NASR and for CIFP, eleven
days after the 11/26 cycle took effect (the FAA's own subscription page said
11/26), and the December reference run (e17f0dc2, 2026-12-04) had rebuilt
chase.json from the 10/29 cycle eight days into 11/26. A fetch that cannot
reach the cycle in effect stops instead.

Downloads into data/nasr/ the subscriber zip and the CIFP zip, and extracts
what the pipeline reads:

  CSV/APT_*.csv, CSV/ILS_*.csv   the NASR CSV tables, from the zip inside the
                                 zip (CSV_Data/<DD_Mon_YYYY>_CSV.zip) —
                                 build_chase.py's source
  APT.txt, ILS.txt, Layout_Data/ the legacy fixed-width files, for as long as
                                 the FAA ships them — refresh_reference.py
                                 still reads them, and build_chase.py falls
                                 back to them for a zip without CSV tables
  FAACIFP18                      CIFP approach records (LPV lines of minima)

Idempotent — skips downloads already present, and re-extracts a member only
when its zip is newer than the extract.

FAA WAF rejects curl/urllib default user agents; send a browser-ish UA.
"""
import csv
import io
import json
import re
import sys
import urllib.request
import zipfile
from datetime import datetime, timedelta, timezone
from pathlib import Path

HERE = Path(__file__).parent
NASR_DIR = HERE / "data" / "nasr"
UA = {"User-Agent": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)"}

# {} is the edition asked for: "current" or "next"
APRA_NASR = "https://external-api.faa.gov/apra/nfdc/nasr/chart?edition={}"
APRA_CIFP = "https://external-api.faa.gov/apra/cifp/chart?edition={}"
# NASR and CIFP both follow the 28-day AIRAC cycle; a cycle takes effect at
# 0901Z on its date
CYCLE = timedelta(days=28)
EFFECTIVE_AT = (9, 1)

# The FAA stops publishing the fixed-width .txt subscriber files: the README
# in the 2026-11-26 zip says "TXT NASR Subscriber files will no longer be
# available beginning January 21, 2027", and that since the 2026-09-03 cycle
# new kinds of data go only into the CSV tables. So the CSV tables are the
# source and the .txt members are extracted only while a zip still has them.
CSV_INNER_RE = re.compile(r"^CSV_Data/[^/]+_CSV\.zip$")
CSV_TABLES = ("APT_BASE.csv", "APT_RWY.csv", "APT_RWY_END.csv", "APT_RMK.csv",
              "ILS_BASE.csv", "ILS_GS.csv", "ILS_DME.csv", "ILS_MKR.csv", "ILS_RMK.csv")
# the FAA's own column lists for those tables: build_chase.py quotes them when
# a column it needs is missing. Documentation, so their absence is not fatal.
CSV_DOCS = ("APT_CSV_DATA_STRUCTURE.csv", "ILS_CSV_DATA_STRUCTURE.csv")
TXT_MEMBERS = ("APT.txt", "ILS.txt", "Layout_Data/apt_rf.txt", "Layout_Data/ils_rf.txt")


def get(url: str, accept: str | None = None) -> bytes:
    headers = {**UA, **({"Accept": accept} if accept else {})}
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=600) as resp:
        return resp.read()


def download(url: str, dest: Path) -> None:
    if dest.exists() and dest.stat().st_size > 0:
        print(f"  {dest.name} already present, skipping")
        return
    print(f"  {url} -> {dest.name}")
    dest.write_bytes(get(url))


def _fresh(target: Path, zpath: Path) -> bool:
    # re-extract when the zip is newer than the extract — a new cycle's zip
    # (dated filename) must refresh the fixed-name members it contains
    return target.exists() and target.stat().st_mtime >= zpath.stat().st_mtime


def extract(zpath: Path, members: tuple) -> None:
    with zipfile.ZipFile(zpath) as z:
        for name in members:
            if _fresh(NASR_DIR / name, zpath):
                continue
            z.extract(name, NASR_DIR)
            print(f"  extracted {name}")


def _drop_stale(paths: list, why: str) -> None:
    # A fixed-name extract left over from an OLDER cycle would be read as the
    # current one: the file name carries no date. Remove it so the reader
    # fails on a missing file instead of quietly using last cycle's data.
    for p in paths:
        if p.exists():
            p.unlink()
            print(f"  removed {p.relative_to(NASR_DIR)} ({why})")


def extract_legacy_txt(zpath: Path) -> bool:
    """APT.txt / ILS.txt / layouts, when the zip still has them."""
    with zipfile.ZipFile(zpath) as z:
        names = set(z.namelist())
    have = tuple(n for n in TXT_MEMBERS if n in names)
    gone = [n for n in TXT_MEMBERS if n not in names]
    if gone:
        print(f"  {zpath.name} has no {', '.join(gone)} — the FAA has stopped the legacy .txt files")
        _drop_stale([NASR_DIR / n for n in gone], "from an older cycle")
    extract(zpath, have)
    return "APT.txt" in have and "ILS.txt" in have


def extract_csv(zpath: Path) -> str | None:
    """The CSV tables out of the zip inside the zip, into data/nasr/CSV/.
    Returns the cycle date they carry (YYYY-MM-DD), or None when this zip has
    no CSV tables at all."""
    dest = NASR_DIR / "CSV"
    with zipfile.ZipFile(zpath) as z:
        inner = [n for n in z.namelist() if CSV_INNER_RE.match(n)]
        if not inner:
            print(f"  {zpath.name} has no CSV_Data/*_CSV.zip")
            _drop_stale([dest / n for n in CSV_TABLES + CSV_DOCS], "from another cycle")
            return None
        if len(inner) > 1:
            sys.exit(f"fetch_nasr: {zpath.name} holds {len(inner)} CSV zips ({', '.join(inner)}) — "
                     "which one is the cycle is not ours to guess")
        if not all(_fresh(dest / n, zpath) for n in CSV_TABLES):
            with zipfile.ZipFile(io.BytesIO(z.read(inner[0]))) as zz:
                names = set(zz.namelist())
                missing = [n for n in CSV_TABLES if n not in names]
                if missing:
                    sys.exit(f"fetch_nasr: {inner[0]} in {zpath.name} has no {', '.join(missing)} — "
                             "the FAA renamed or dropped a CSV table build_chase.py reads")
                dest.mkdir(parents=True, exist_ok=True)
                for name in CSV_TABLES + tuple(n for n in CSV_DOCS if n in names):
                    if _fresh(dest / name, zpath):
                        continue
                    zz.extract(name, dest)
                    print(f"  extracted CSV/{name} (from {inner[0]})")
    # Every table must carry ONE effective date: members are refreshed one by
    # one on file times, so a half-finished earlier run could leave two cycles
    # side by side under the same fixed names.
    dates = {}
    for name in CSV_TABLES:
        with open(dest / name, encoding="latin-1", newline="") as f:
            row = next(csv.DictReader(f), None)
        dates[name] = (row or {}).get("EFF_DATE", "")
    if len(set(dates.values())) != 1 or not re.fullmatch(r"\d{4}/\d{2}/\d{2}", next(iter(dates.values()))):
        sys.exit(f"fetch_nasr: the CSV tables do not share one EFF_DATE: {dates} — "
                 f"delete {dest} and run again")
    return next(iter(dates.values())).replace("/", "-")


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


def apra_editions(api: str, what: str) -> list:
    """What APRA lists for one product: [(effective, url, label)], label being
    "current" or "next". An edition APRA cannot give is said and left out, and
    edition_in_effect() decides whether what is left will do."""
    found = []
    for label in ("current", "next"):
        try:
            # APRA serves XML unless JSON is requested explicitly (default changed 2026-08)
            ed = json.loads(get(api.format(label), accept="application/json"))["edition"][0]
            # APRA says MM/DD/YYYY
            mm, dd, yyyy = re.fullmatch(r"(\d{2})/(\d{2})/(\d{4})", ed["editionDate"]).groups()
            effective = datetime(int(yyyy), int(mm), int(dd), *EFFECTIVE_AT, tzinfo=timezone.utc)
            found.append((effective, ed["product"]["url"], label))
        except Exception as e:  # noqa: BLE001 — network, JSON and shape errors alike
            print(f"  APRA gave no usable '{label}' {what} edition: {e!r}"[:300])
    return found


def edition_in_effect(api: str, what: str, now: datetime) -> tuple:
    """(cycle date, url) of the newest edition APRA lists that has taken
    effect. Stops when that edition has itself been replaced: cycles are 28
    days apart, so one that took effect 28 or more days ago is not the cycle
    in effect, whatever APRA calls it."""
    live = [e for e in apra_editions(api, what) if e[0] <= now]
    if not live:
        sys.exit(f"fetch_nasr: APRA lists no {what} edition that has taken effect by {now:%Y-%m-%d %H:%MZ}")
    effective, url, label = max(live)
    if now >= effective + CYCLE:
        behind = (now - effective) // CYCLE
        sys.exit(f"fetch_nasr: the newest {what} edition APRA lists is {effective:%Y-%m-%d} (its '{label}'), "
                 f"but the {effective + behind * CYCLE:%Y-%m-%d} cycle is in effect — APRA is behind; "
                 "run again later rather than rebuild an old cycle")
    if label != "current":
        print(f"  APRA still calls an older {what} cycle current; taking its '{label}' edition, "
              f"in effect since {effective:%Y-%m-%d}")
    return effective.date(), url


def main() -> None:
    NASR_DIR.mkdir(parents=True, exist_ok=True)

    now = utcnow()
    nasr_date, nasr_url = edition_in_effect(APRA_NASR, "NASR", now)
    cifp_date, cifp_url = edition_in_effect(APRA_CIFP, "CIFP", now)
    print(f"NASR edition {nasr_date}, CIFP edition {cifp_date}")
    if nasr_date != cifp_date:
        # the LPV lines of one cycle joined to the runway ends of another
        # would look fine and be wrong
        sys.exit(f"fetch_nasr: NASR is at cycle {nasr_date} and CIFP at {cifp_date} — "
                 "the two must be the same cycle; run again when APRA lists both")

    nasr_zip = NASR_DIR / Path(nasr_url).name
    download(nasr_url, nasr_zip)
    cycle = extract_csv(nasr_zip)
    has_txt = extract_legacy_txt(nasr_zip)
    if cycle is None and not has_txt:
        sys.exit(f"fetch_nasr: {nasr_zip.name} has neither the CSV tables nor APT.txt/ILS.txt — "
                 "nothing for build_chase.py to read")
    if cycle is not None:
        # A zip whose tables are for another cycle than the one asked for is
        # the wrong file, however fresh it looks.
        if cycle != f"{nasr_date}":
            sys.exit(f"fetch_nasr: APRA lists {nasr_zip.name} as the {nasr_date} cycle but its CSV tables "
                     f"are for {cycle}")
        print(f"  CSV tables: cycle {cycle}")

    cifp_zip = NASR_DIR / Path(cifp_url).name  # dated name — new cycle, new file
    download(cifp_url, cifp_zip)
    extract(cifp_zip, ("FAACIFP18",))

    print("done")


if __name__ == "__main__":
    main()
