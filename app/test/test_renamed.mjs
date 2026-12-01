// Offline test for the app's copy of the renamed-airport table
// (app/src/renamed.ts) against the table itself (app/src/renamed_ids.json).
// No dependencies; Node strips the types itself (22.18+; CI pins 24.22.1):
//   node app/test/test_renamed.mjs
//
// Why it exists (2026-12-01): Palm Beach is KPBI in the atlas (its page, fog
// history, climatology, NBM forecast, chase.json) and KDJT at FAA NASR, CIFP
// and NOAA AWC. Nothing translated, so KPBI had no live report anywhere on the
// site and was missing from the CHASE board. The app translates on the wire
// (app/functions/api/metar.ts, app/src/feed.ts) and in the search box and the
// address (app/src/main.ts), all from renamed.ts. A copy that drifts from the
// table, an outside id that is also an atlas id (two airports under one key),
// or a key that is no atlas airport would each break that without a sound.
//
// RENAMED_MODULE=<path> swaps the renamed.ts under test.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const mod = await import(process.env.RENAMED_MODULE ?? "../src/renamed.ts");
const { RENAMED, outsideIcao, atlasIdOf, searchAliases, atlasIdForTyped } = mod;
const repo = (path) => JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), "utf8"));
const TABLE = repo("app/src/renamed_ids.json").airports;
const ATLAS = new Set(repo("app/public/data/airports.json").airports.map((a) => a.icao));
const FIELDS = ["icao", "faa", "iem", "name"];

const tests = {
  "renamed.ts carries the table's airports, field by field"() {
    assert.deepEqual(Object.keys(RENAMED).sort(), Object.keys(TABLE).sort());
    for (const [id, r] of Object.entries(TABLE)) {
      assert.deepEqual(Object.keys(RENAMED[id]).sort(), [...FIELDS].sort(), id);
      for (const f of FIELDS) assert.equal(RENAMED[id][f], r[f], `${id}.${f}`);
    }
    // Palm Beach is in it: the one US airport renamed at the outside sources on 2026-12-01
    assert.deepEqual({ ...RENAMED.KPBI }, { icao: "KDJT", faa: "DJT", iem: "DJT", name: "PRESIDENT DONALD J TRUMP INTL" });
  },

  "every key is an atlas airport and no outside id is one"() {
    assert.ok(ATLAS.size > 3000, `${ATLAS.size} atlas airports`);
    for (const [id, r] of Object.entries(TABLE)) {
      assert.ok(ATLAS.has(id), `${id} is not an airport in app/public/data/airports.json`);
      for (const f of ["icao", "faa", "iem"]) {
        assert.ok(!ATLAS.has(r[f]), `${id}.${f} = ${r[f]} is itself an atlas airport: two airports would share one key`);
        assert.ok(!(r[f] in TABLE), `${id}.${f} = ${r[f]} is also a key of the table`);
      }
    }
    // two atlas airports never map to one outside id
    const icaos = Object.values(TABLE).map((r) => r.icao);
    assert.equal(new Set(icaos).size, icaos.length);
    // chase.json keys its airports by the atlas id: an outside id there is a board row no live report can find
    const chase = repo("app/public/data/chase.json");
    for (const r of Object.values(TABLE)) assert.ok(!(r.icao in chase.airports), `${r.icao} is a key of chase.json`);
  },

  "the helpers translate both ways and leave every other id alone"() {
    assert.equal(outsideIcao("KPBI"), "KDJT");
    assert.equal(atlasIdOf("KDJT"), "KPBI");
    for (const id of ["KSFO", "KDJT", "CYYZ", "PBI", ""]) assert.equal(outsideIcao(id), id, id);
    for (const id of ["KSFO", "KPBI", "DJT", "CYYZ", ""]) assert.equal(atlasIdOf(id), id, id);
    // typed or linked: the ICAO and the FAA id, in any case, with stray spaces
    for (const t of ["KDJT", "kdjt", " DJT ", "djt"]) assert.equal(atlasIdForTyped(t), "KPBI", t);
    for (const t of ["KPBI", "PBI", "KSFO", "", "TRUMP"]) assert.equal(atlasIdForTyped(t), null, t);
    assert.deepEqual(searchAliases("KPBI"), ["kdjt", "djt", "president donald j trump intl"]);
    assert.deepEqual(searchAliases("KSFO"), []);
  },
};

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try {
    await fn();
    console.log("ok  ", name);
  } catch (e) {
    failed++;
    console.log("FAIL", name, "-", String(e.message).split("\n").slice(0, 6).join("\n       "));
  }
}
console.log(failed ? "FAILED" : "passed");
process.exit(failed ? 1 : 0);
