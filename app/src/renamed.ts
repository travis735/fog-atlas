// Airports the atlas keeps under their original id while an outside source
// files them under another (see renamed_ids.json, the source of truth; this
// is a copy that app/test/test_renamed.mjs pins to it field by field).
//
// Palm Beach: the atlas, its page /fog/kpbi/, its fog history and the NBM
// forecast use KPBI; FAA NASR, CIFP and NOAA AWC METARs/TAFs now use KDJT.
// Until 2026-12-01 nothing translated, so KPBI had no live report anywhere
// on the site and was missing from the CHASE board.
//
// Translate only on the wire: ids leave for an outside source as `icao`, and
// come back to the atlas id at once. Everything inside the app (chase.json
// keys, the live map, saved bases, #hash links) stays the atlas id.
//
// Plain erasable TypeScript with named exports only: node imports this file
// directly in the tests, and test_start.mjs rebinds named imports of main.ts.

export interface Renamed { icao: string; faa: string; iem: string; name: string }

export const RENAMED: Readonly<Record<string, Renamed>> = {
  KPBI: { icao: "KDJT", faa: "DJT", iem: "DJT", name: "PRESIDENT DONALD J TRUMP INTL" },
};

const ATLAS_BY_ICAO = new Map(Object.entries(RENAMED).map(([atlas, r]) => [r.icao, atlas]));

/** The id an outside source (AWC METAR/TAF, FAA) uses for an atlas airport. */
export const outsideIcao = (atlasId: string): string => RENAMED[atlasId]?.icao ?? atlasId;

/** The atlas id for an id that came back from an outside source. */
export const atlasIdOf = (outsideId: string): string => ATLAS_BY_ICAO.get(outsideId) ?? outsideId;

/** Other ids and names a person may type for an atlas airport (lower case). */
export const searchAliases = (atlasId: string): string[] => {
  const r = RENAMED[atlasId];
  return r ? [r.icao, r.faa, r.name].map((s) => s.toLowerCase()) : [];
};

/** The atlas id a typed or linked id stands for (KDJT or DJT -> KPBI), or null. */
export const atlasIdForTyped = (typed: string): string | null => {
  const t = typed.trim().toUpperCase();
  for (const [atlas, r] of Object.entries(RENAMED)) if (t === r.icao || t === r.faa) return atlas;
  return null;
};
