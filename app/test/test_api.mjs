// Offline test for the two Pages Functions the live board depends on. No
// dependencies; fetch is replaced with a scripted fake, nothing touches AWC:
//   node app/test/test_api.mjs
//
// Why it exists: /api/metar accepted exactly one id while the CHASE board had
// been sending up to 150 since 2026-07-10 (every call answered 400 and was
// swallowed), and a thrown upstream fetch in /api/now escaped as an unhandled
// exception instead of the 502 the board knows how to show.
import assert from "node:assert/strict";
import { gzipSync } from "node:zlib";
import { onRequestGet as now } from "../functions/api/now.ts";
// METAR_MODULE=<path> swaps the /api/metar under test: how the Palm Beach
// cases, and the 2026-12-01 sweep's hours and id-order cases, were shown to
// FAIL on metar.ts as it was before each fix
const { onRequestGet: metar } = await import(process.env.METAR_MODULE ?? "../functions/api/metar.ts");

const realFetch = globalThis.fetch;
let calls = [];
function upstream(reply) {
  calls = [];
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    if (reply instanceof Error) throw reply;
    return reply();
  };
}
const get = (path) => ({ request: new Request(`https://fogatlas.org${path}`) });
const CSV = "raw_text,station_id\n\"METAR KSFO 242156Z 07004KT 10SM\",KSFO\n";

const tests = {
  async "/api/now: a thrown upstream fetch is a 502 that is never cached"() {
    upstream(new TypeError("fetch failed"));
    const r = await now(get("/api/now"));
    assert.equal(r.status, 502);
    assert.equal(r.headers.get("cache-control"), "no-store");
    assert.match(await r.text(), /^upstream unavailable/);
  },
  async "/api/now: an upstream error status is a 502 that is never cached"() {
    for (const status of [403, 500, 503, 504]) {
      upstream(() => new Response("<html>error</html>", { status }));
      const r = await now(get("/api/now"));
      assert.equal(r.status, 502, String(status));
      assert.equal(r.headers.get("cache-control"), "no-store");
      assert.match(await r.text(), new RegExp(`^upstream unavailable: .*HTTP ${status}`));
    }
  },
  async "/api/now: success is the decompressed CSV, cacheable for 180 s as before"() {
    upstream(() => new Response(gzipSync(CSV), { status: 200, headers: { "content-type": "application/gzip" } }));
    const r = await now(get("/api/now"));
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "public, max-age=180");
    // text/plain so the edge compresses it: Cloudflare's list of compressible
    // types has text/plain and application/json but not text/csv, and the
    // feed went out uncompressed (985 KB a read) until 2026-11-25
    assert.equal(r.headers.get("content-type"), "text/plain; charset=utf-8");
    assert.equal(await r.text(), CSV);
    assert.equal(calls[0].url, "https://aviationweather.gov/data/cache/metars.cache.csv.gz");
    assert.deepEqual(calls[0].init.cf, { cacheTtl: 180, cacheEverything: true });
    // a runtime that already decoded the gzip is passed through untouched
    upstream(() => new Response(CSV, { status: 200, headers: { "content-encoding": "gzip" } }));
    assert.equal(await (await now(get("/api/now"))).text(), CSV);
  },
  async "/api/metar: one id still works, exactly as before"() {
    upstream(() => new Response('[{"icaoId":"KSFO"}]', { status: 200 }));
    const r = await metar(get("/api/metar?ids=KSFO"));
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "public, max-age=120");
    assert.equal(r.headers.get("content-type"), "application/json");
    assert.deepEqual(await r.json(), [{ icaoId: "KSFO" }]);
    assert.equal(calls[0].url, "https://aviationweather.gov/api/data/metar?ids=KSFO&hours=1&format=json");
  },
  async "/api/metar: a comma list is accepted (the board's warm-start form)"() {
    upstream(() => new Response("[]", { status: 200 }));
    assert.equal((await metar(get("/api/metar?ids=KSFO,KOAK&hours=3"))).status, 200);
    // the upstream list is sorted (2026-12-01): one edge-cache entry per set of ids
    assert.equal(calls[0].url, "https://aviationweather.gov/api/data/metar?ids=KOAK,KSFO&hours=3&format=json");
    // %2C is the same list
    assert.equal((await metar(get("/api/metar?ids=KSMF%2CKSCK&hours=3"))).status, 200);
    assert.equal(calls.at(-1).url, "https://aviationweather.gov/api/data/metar?ids=KSCK,KSMF&hours=3&format=json");
    // 50 ids pass, hours are capped at 6
    const fifty = Array.from({ length: 50 }, (_, i) => `K${String(i).padStart(3, "0")}`).join(",");
    assert.equal((await metar(get(`/api/metar?ids=${fifty}&hours=99`))).status, 200);
    assert.ok(calls.at(-1).url.endsWith("&hours=6&format=json"));
  },
  async "/api/metar: anything that is not a list of ICAO ids is refused before any upstream request"() {
    upstream(() => new Response("[]", { status: 200 }));
    const fiftyOne = Array.from({ length: 51 }, (_, i) => `K${String(i).padStart(3, "0")}`).join(",");
    for (const q of ["", "?ids=", "?ids=ksfo", "?ids=KSFO,", "?ids=,KSFO", "?ids=KSFO,,KOAK", "?ids=KSFO,KOA", "?ids=KSFO;KOAK",
      "?ids=KSFO%20KOAK", "?ids=KSFO,KOAK%26format=raw", "?ids=KSFO,../x", `?ids=${fiftyOne}`]) {
      const r = await metar(get(`/api/metar${q}`));
      assert.equal(r.status, 400, q);
      assert.equal(r.headers.get("cache-control"), "no-store", q);
    }
    assert.equal(calls.length, 0, "a refused request must not reach AWC");
    assert.equal(await (await metar(get(`/api/metar?ids=${fiftyOne}`))).text(), "too many ids (max 50)");
  },
  async "/api/metar: upstream failures are passed on uncached"() {
    upstream(() => new Response("upstream timeout", { status: 504 }));
    let r = await metar(get("/api/metar?ids=KSFO,KOAK"));
    assert.equal(r.status, 504);
    assert.equal(r.headers.get("cache-control"), "no-store");
    upstream(new TypeError("fetch failed"));
    r = await metar(get("/api/metar?ids=KSFO,KOAK"));
    assert.equal(r.status, 502);
    assert.equal(r.headers.get("cache-control"), "no-store");
  },
  // 2026-12-01 sweep: only the top of hours was capped, so hours=-5 went to AWC
  // as hours=-5
  async "/api/metar: hours go upstream as 1 to 6, whatever the caller sent"() {
    upstream(() => new Response("[]", { status: 200 }));
    const sent = (q) => metar(get(`/api/metar?ids=KSFO${q}`)).then(() => new URL(calls.at(-1).url).searchParams.get("hours"));
    for (const [q, want] of [["&hours=-5", "1"], ["&hours=0", "1"], ["&hours=-0", "1"], ["&hours=99", "6"], ["&hours=7", "6"],
      ["", "1"], ["&hours=", "1"], ["&hours=abc", "1"],
      // what the callers send today, unchanged
      ["&hours=1", "1"], ["&hours=3", "3"], ["&hours=6", "6"]]) {
      assert.equal(await sent(q), want, `hours from "${q}"`);
    }
  },
  // 2026-12-01 sweep: the edge cache is keyed on the upstream URL, and that URL
  // kept the caller's order, so the same airports asked in another order were
  // another cache entry and another request to AWC
  async "/api/metar: the same airports in any order (or named twice) are one upstream URL"() {
    upstream(() => new Response("[]", { status: 200 }));
    const url = (ids) => metar(get(`/api/metar?ids=${ids}&hours=3`)).then(() => calls.at(-1).url);
    const want = "https://aviationweather.gov/api/data/metar?ids=KOAK,KSFO,KSMF&hours=3&format=json";
    for (const ids of ["KSFO,KOAK,KSMF", "KSMF,KSFO,KOAK", "KOAK,KSMF,KSFO", "KSMF%2CKOAK%2CKSFO", "KSFO,KOAK,KSMF,KSFO"]) {
      assert.equal(await url(ids), want, ids);
    }
    // Palm Beach sorts by the id that goes upstream (KDJT), whichever id was asked
    for (const ids of ["KSFO,KPBI", "KPBI,KSFO", "KDJT,KSFO", "KSFO,KDJT,KPBI"]) {
      assert.equal(await url(ids), "https://aviationweather.gov/api/data/metar?ids=KDJT,KSFO&hours=3&format=json", ids);
    }
  },
  async "/api/metar: sorting the upstream list does not move a report away from the id it answers"() {
    // AWC's answer goes back in AWC's order; callers find reports by icaoId
    const reply = [{ icaoId: "KSFO", rawOb: "METAR KSFO" }, { icaoId: "KDJT", rawOb: "METAR KDJT" }, { icaoId: "KOAK", rawOb: "METAR KOAK" }];
    upstream(() => new Response(JSON.stringify(reply), { status: 200 }));
    const got = await (await metar(get("/api/metar?ids=KSFO,KPBI,KOAK&hours=3"))).json();
    assert.deepEqual(got, [{ icaoId: "KSFO", rawOb: "METAR KSFO" }, { icaoId: "KPBI", rawOb: "METAR KDJT" }, { icaoId: "KOAK", rawOb: "METAR KOAK" }]);
  },

  // Palm Beach, 2026-12-01: KPBI on this site, KDJT at AWC, which answers
  // nothing for KPBI (app/src/renamed_ids.json). Every caller of /api/metar
  // (the airport panel, the CHASE warm-start, the /fog/ page script, AI
  // readers) asks for KPBI and filters or keys the answer by icaoId.
  async "/api/metar: KPBI goes upstream as KDJT and comes back as KPBI, with the report text as AWC wrote it"() {
    const RAW = "METAR KDJT 242153Z 05008KT 10SM SCT031 BKN110 26/19 A2998 RMK AO2 SLP151 T02560189 $";
    const reply = [{ icaoId: "KDJT", obsTime: 1795643580, visib: "10+", rawOb: RAW, name: "West Palm Beach/Palm Beach Intl, FL, US" },
      { icaoId: "KDJT", obsTime: 1795640000, visib: 9, rawOb: RAW.replace("242153Z", "242053Z") }];
    upstream(() => new Response(JSON.stringify(reply), { status: 200 }));
    const r = await metar(get("/api/metar?ids=KPBI&hours=3"));
    assert.equal(calls[0].url, "https://aviationweather.gov/api/data/metar?ids=KDJT&hours=3&format=json");
    assert.equal(r.status, 200);
    assert.equal(r.headers.get("cache-control"), "public, max-age=120");
    assert.equal(r.headers.get("content-type"), "application/json");
    const got = await r.json();
    assert.deepEqual(got.map((o) => o.icaoId), ["KPBI", "KPBI"]);
    assert.equal(got[0].rawOb, RAW, "the report itself is not rewritten");
    assert.deepEqual(got.map(({ icaoId, ...o }) => o), reply.map(({ icaoId, ...o }) => o), "only icaoId changes");
    // what main.ts's airport panel keeps: o.icaoId === "KPBI"
    assert.equal(got.filter((o) => o?.icaoId === "KPBI").length, 2);
  },
  async "/api/metar: KPBI in a list with other airports; KPBI and KDJT together are one upstream id"() {
    upstream(() => new Response(JSON.stringify([{ icaoId: "KSFO", rawOb: "METAR KSFO" }, { icaoId: "KDJT", rawOb: "METAR KDJT" }]), { status: 200 }));
    const r = await metar(get("/api/metar?ids=KSFO,KPBI&hours=3"));
    assert.equal(calls[0].url, "https://aviationweather.gov/api/data/metar?ids=KDJT,KSFO&hours=3&format=json");
    assert.deepEqual(await r.json(), [{ icaoId: "KSFO", rawOb: "METAR KSFO" }, { icaoId: "KPBI", rawOb: "METAR KDJT" }]);
    upstream(() => new Response(JSON.stringify([{ icaoId: "KDJT", rawOb: "METAR KDJT" }, { icaoId: "KSFO", rawOb: "METAR KSFO" }]), { status: 200 }));
    const both = await metar(get("/api/metar?ids=KPBI,KDJT,KSFO"));
    assert.equal(calls[0].url, "https://aviationweather.gov/api/data/metar?ids=KDJT,KSFO&hours=1&format=json");
    // asked for under both ids, the one report answers each id asked (a caller
    // filtering by icaoId finds it under KDJT and under KPBI)
    assert.deepEqual(await both.json(), [{ icaoId: "KDJT", rawOb: "METAR KDJT" }, { icaoId: "KPBI", rawOb: "METAR KDJT" },
      { icaoId: "KSFO", rawOb: "METAR KSFO" }]);
    // the cap counts the ids that go upstream: 49 others + KPBI + KDJT is 50 there
    const others = (n) => Array.from({ length: n }, (_, i) => `K${String(i).padStart(3, "0")}`);
    upstream(() => new Response("[]", { status: 200 }));
    assert.equal((await metar(get(`/api/metar?ids=${[...others(49), "KPBI", "KDJT"].join(",")}`))).status, 200);
    assert.equal(new URL(calls[0].url).searchParams.get("ids").split(",").length, 50);
    const over = await metar(get(`/api/metar?ids=${[...others(50), "KPBI"].join(",")}`));
    assert.equal(over.status, 400);
    assert.equal(await over.text(), "too many ids (max 50)");
    assert.equal(calls.length, 1, "a refused request must not reach AWC");
  },
  async "/api/metar: for KPBI, no report (204), an upstream error and a body that is not JSON pass on as they came"() {
    upstream(() => new Response(null, { status: 204 }));
    let r = await metar(get("/api/metar?ids=KPBI&hours=3"));
    assert.equal(r.status, 204);
    assert.equal(await r.text(), "");
    for (const status of [500, 504]) {
      upstream(() => new Response("upstream timeout", { status }));
      r = await metar(get("/api/metar?ids=KPBI"));
      assert.equal(r.status, status);
      assert.equal(r.headers.get("cache-control"), "no-store");
      assert.equal(await r.text(), "upstream timeout");
    }
    upstream(() => new Response("<html>maintenance</html>", { status: 200 }));
    r = await metar(get("/api/metar?ids=KPBI"));
    assert.deepEqual([r.status, await r.text()], [200, "<html>maintenance</html>"]);
    upstream(new TypeError("fetch failed"));
    r = await metar(get("/api/metar?ids=KPBI"));
    assert.deepEqual([r.status, r.headers.get("cache-control")], [502, "no-store"]);
  },
  async "/api/metar: a request with no renamed airport in it is passed through byte for byte"() {
    // KDJT asked for by its own id is not rewritten: the caller asked for KDJT
    const body = '[ {"icaoId": "KDJT",  "rawOb": "METAR KDJT"} ]\n';
    upstream(() => new Response(body, { status: 200 }));
    let r = await metar(get("/api/metar?ids=KDJT"));
    assert.equal(calls[0].url, "https://aviationweather.gov/api/data/metar?ids=KDJT&hours=1&format=json");
    assert.equal(await r.text(), body);
    upstream(() => new Response(body.replaceAll("KDJT", "KSFO"), { status: 200 }));
    r = await metar(get("/api/metar?ids=KSFO,KOAK"));
    assert.equal(await r.text(), body.replaceAll("KDJT", "KSFO"));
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
globalThis.fetch = realFetch;
console.log(failed ? "FAILED" : "passed");
process.exit(failed ? 1 : 0);
