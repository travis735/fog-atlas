"""Airports the atlas keeps under their original id while an outside source
files them under another. The table is app/src/renamed_ids.json (one file for
the pipeline, the forecast scripts and the app).

Palm Beach: the atlas, its page, its fog history and the NBM forecast use
KPBI; FAA NASR and CIFP, NOAA AWC METARs/TAFs and IEM now use KDJT / DJT.
Until 2026-12-01 nothing translated: KPBI was missing from the CHASE board,
its ILS/LPV read "assumed / no", it had no live report or TAF, the forecast
verification record logged no truth for it, and its fog history file ends
2025-12-31 (IEM answers only for DJT; the quarterly fetch logged "up to date
(0 new)"). fetch_iem.py now asks for DJT, but the history stays short until
the next quarterly refresh runs: the page's "Data through" date is the
atlas-wide one, not Palm Beach's.

Translate at the join with the outside source and nowhere earlier: look an
outside table up by the outside id (CIFP by KDJT, ILS Master by KDJT) and use
the atlas id only for atlas membership and output keys.
"""
import json
from pathlib import Path

TABLE = Path(__file__).resolve().parent.parent / "app" / "src" / "renamed_ids.json"


def load(path: Path = TABLE) -> dict:
    """{atlas id: {icao, faa, iem, name, seen}}"""
    return json.loads(Path(path).read_text())["airports"]


RENAMED = load()
ATLAS_BY_ICAO = {r["icao"]: atlas for atlas, r in RENAMED.items()}


def atlas_id(outside_icao: str | None) -> str | None:
    """The atlas id for an ICAO id from NASR, CIFP or AWC (KDJT -> KPBI); others unchanged."""
    return ATLAS_BY_ICAO.get(outside_icao, outside_icao) if outside_icao else outside_icao


def outside_icao(atlas: str) -> str:
    """The ICAO id NASR, CIFP and AWC use for an atlas airport (KPBI -> KDJT); others unchanged."""
    r = RENAMED.get(atlas)
    return r["icao"] if r else atlas


def iem_id(atlas: str, default: str) -> str:
    """The IEM ASOS station for an atlas airport (KPBI -> DJT), else the default."""
    r = RENAMED.get(atlas)
    return r["iem"] if r else default
