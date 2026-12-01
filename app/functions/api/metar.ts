// Same-origin proxy for NOAA AWC current METARs (AWC sends no CORS headers,
// so the browser can't fetch them directly). Cached at the edge for 2 min.
//
// ids is one ICAO id or a comma list. Until 2026-11-24 this accepted exactly
// one id, while the CHASE board's history warm-start (main.ts warmChaseHist)
// had been sending up to 150 since 2026-07-10: every one of those calls got
// 400 "bad id", the caller swallowed it, and the nowcast ran without its
// trend inputs. The dev proxy forwarded anything, so it worked on a laptop.
//
// MAX_IDS: AWC answers at most 400 METARs per request, newest first, and drops
// the rest silently (measured 2026-11-24: 150 ids x 3 h came back as exactly
// 400 entries, 130 stations short of history; 50 ids x 3 h came back as 176
// to 188, complete). Callers that need history chunk their requests
// (METAR_CHUNK in app/src/feed.ts, which must not exceed this).
//
// Renamed airports (2026-12-01): Palm Beach is KPBI everywhere on this site
// (its page, chase.json, saved bases, #KPBI) and KDJT at AWC, which answers
// nothing for KPBI. Every caller comes through here (the airport panel, the
// CHASE warm-start, the baked /fog/ page script, the data.json link, AI
// readers), so the id is translated here and nowhere else: KPBI goes upstream
// as KDJT, and the reports come back with icaoId KPBI, the id that was asked
// for (asked for under both ids, each report comes back once under each).
// rawOb is left as AWC wrote it ("METAR KDJT ..."): that is the report.
// The table is app/src/renamed_ids.json (copy: app/src/renamed.ts). A request
// naming no renamed airport is passed through exactly as before.
import { outsideIcao } from "../../src/renamed.ts";

const MAX_IDS = 50;
const ICAO = /^[A-Z0-9]{4}$/;

const refuse = (status: number, why: string) =>
  new Response(why, { status, headers: { "content-type": "text/plain; charset=utf-8", "cache-control": "no-store" } });

export const onRequestGet: PagesFunction = async ({ request }) => {
  const url = new URL(request.url);
  const ids = (url.searchParams.get("ids") ?? "").split(",");
  if (!ids.every((id) => ICAO.test(id))) return refuse(400, "bad id");
  // outside id -> the atlas id the caller asked for (Palm Beach: KDJT -> KPBI)
  const asked = new Map<string, string>();
  for (const id of ids) if (outsideIcao(id) !== id) asked.set(outsideIcao(id), id);
  const named = new Set(ids);
  // KPBI and KDJT in one list are one station upstream; the cap counts what goes upstream.
  // Sorted (2026-12-01 sweep): the 2-minute edge cache below is keyed on the
  // upstream URL, so ids=KSFO,KOAK and ids=KOAK,KSFO were two cache entries and
  // two requests to AWC for the same reports. Every caller finds a report by
  // its icaoId, never by its place in the list (main.ts filters and keys by
  // icaoId, the /fog/ page script asks for one id, the watchdog takes a set).
  const wire = [...new Set(ids.map(outsideIcao))].sort();
  if (wire.length > MAX_IDS) return refuse(400, `too many ids (max ${MAX_IDS})`);
  // hours of history (for the nowcast model's trend features), 1 to 6. Until
  // the 2026-12-01 sweep only the top was capped: hours=-5 went to AWC as
  // hours=-5. 0 and anything that is not a number were already 1.
  const hours = Math.max(1, Math.min(parseInt(url.searchParams.get("hours") ?? "1", 10) || 1, 6));
  let upstream: Response;
  try {
    upstream = await fetch(
      `https://aviationweather.gov/api/data/metar?ids=${wire.join(",")}&hours=${hours}&format=json`,
      { cf: { cacheTtl: 120, cacheEverything: true } } as RequestInit,
    );
  } catch {
    return refuse(502, "upstream unavailable: the request to aviationweather.gov failed");
  }
  const headers = {
    "content-type": "application/json",
    // an upstream error must not sit in the browser cache for two minutes
    "cache-control": upstream.ok ? "public, max-age=120" : "no-store",
  };
  // Nothing renamed asked for, an error status, or 204 (no report in those
  // hours): the upstream answer goes out as it came, as before 2026-12-01.
  if (!asked.size || !upstream.ok || upstream.status === 204) {
    return new Response(upstream.body, { status: upstream.status, headers });
  }
  let text: string;
  try {
    text = await upstream.text();
  } catch {
    return refuse(502, "upstream unavailable: the request to aviationweather.gov failed");
  }
  let body = text;
  try {
    const arr = JSON.parse(text);
    if (Array.isArray(arr)) {
      const out: unknown[] = [];
      for (const o of arr) {
        const atlas = o && typeof o === "object" ? asked.get(o.icaoId) : undefined;
        if (!atlas) { out.push(o); continue; }
        // ids=KDJT,KPBI: KDJT was asked for by its own id too, and keeps its report
        if (named.has(o.icaoId)) out.push({ ...o });
        o.icaoId = atlas;
        out.push(o);
      }
      body = JSON.stringify(out);
    }
  } catch { /* not JSON: passed on as it came */ }
  return new Response(body === "" ? null : body, { status: upstream.status, headers });
};
