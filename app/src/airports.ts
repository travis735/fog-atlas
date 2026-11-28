// The airport list (/data/airports.json): one read that ends, a failure that
// has a name, and the words a panel shows while the list is not in.
//
// Why this file exists (2026-11-28): main.ts fetched the list inside the map's
// "load" handler, with no status check and no catch. MapLibre fires "load"
// only when the basemap's style, its sources, every tile in view and its
// sprite have loaded or failed, and the basemap is another company's server.
// With that host not answering, fogatlas.org/#deploy opened nothing and said
// nothing, for ever; and DEPLOY or CHASE tapped before the list was in drew
// from an EMPTY list: "no CHASE base set", "BEST BASES 0", "No expected fog
// within range of any base", with a base saved and eight bases in fog.
//
// Rules:
//   - the list is read on its own, never behind the map
//   - a read ends: an error status, a body that will not parse, a list with no
//     airports, a dropped connection and a server gone silent are each a
//     failed read with a reason, never an empty list
//   - silence fails a read, size does not: the file is about 1 MB on the wire
//     and on a weak link it can take minutes while it is still arriving
//   - nothing is drawn from a list that is not in (main.ts needList)
//
// No DOM, and the fetch is the caller's (the clock is read only to tell a
// timer that was held up, firedLate). Only erasable TypeScript, so
// `node app/test/test_start.mjs` imports it as is.

export const LIST_SILENT_MS = 45_000;   // nothing arriving for this long is a failed read (the live feed's own limit)
// after the 1st, 2nd and 3rd failed read in a row; then LIST_RETRY_MAX_MS
export const LIST_RETRY_MS: readonly number[] = [5_000, 15_000, 30_000];
export const LIST_RETRY_MAX_MS = 60_000;
export const BASEMAP_WAIT_MS = 20_000;  // the basemap style gets this long before a plain background takes its place

// A phone that puts the tab away stops the page. When the page wakes, a timer
// that fell due meanwhile fires before anything that arrived meanwhile has
// been read. Measured 2026-11-28, the tab away for 60 s early in the load: the
// whole list had arrived in 23 s, and the page said "nothing arrived for 45
// seconds" and downloaded it again; the basemap's style had been answered,
// and the plain background took its place for the visit. A timer that fires
// this much late was held up, and its wait starts again.
export const WAKE_LATE_MS = 2_000;
/** A timer set at `setAt` for `ms` has fired at `now`: was it held up (the page was not running)? */
export const firedLate = (setAt: number, ms: number, now: number) => now - setAt > ms + WAKE_LATE_MS;

/** How long to wait after the n-th failed read in a row (n from 1). Never under 5 s, never over a minute. */
export const listRetryMs = (failures: number) =>
  LIST_RETRY_MS[Math.max(1, Math.floor(failures) || 1) - 1] ?? LIST_RETRY_MAX_MS;

/** Why a parsed body is not an airport list, or null when it is one. */
export function listProblem(j: unknown): string | null {
  if (j == null || typeof j !== "object" || Array.isArray(j)) return "the answer was not an airport list";
  const a = (j as { airports?: unknown }).airports;
  if (!Array.isArray(a)) return "the answer was not an airport list";
  return a.length ? null : "the list held no airports";
}

export type ListRead<T> = { ok: true; data: T } | { ok: false; why: string };

// what readList needs of a fetch and of its answer (the browser's own, or a test's)
interface ListBody { getReader(): { read(): Promise<{ done: boolean; value?: Uint8Array }> } }
interface ListAnswer { ok: boolean; status: number; body?: ListBody | null; text(): Promise<string> }
export type ListFetch = (url: string, init: { signal: AbortSignal }) => Promise<ListAnswer>;

/**
 * One read of the list. It never throws and it always ends: with the parsed
 * list, or with why there is none. The time limit is on SILENCE (no answer,
 * or no further piece of the body, for `silentMs`), so a slow download that
 * is still arriving is left to finish.
 */
export async function readList<T>(fetchFn: ListFetch, url: string, silentMs: number = LIST_SILENT_MS): Promise<ListRead<T>> {
  const ctl = new AbortController();
  let silent = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let giveUp!: () => void;
  // loses every race below until the silence limit runs out; then it ends whichever wait is on
  const gaveUp = new Promise<never>((_, reject) => {
    giveUp = () => { silent = true; ctl.abort(); reject(new Error("silent")); };
  });
  gaveUp.catch(() => {});
  const alive = () => {
    clearTimeout(timer);
    const setAt = Date.now();
    // held up (the page was put away): not silence, what arrived meanwhile is read first
    timer = setTimeout(() => (firedLate(setAt, silentMs, Date.now()) ? alive() : giveUp()), silentMs);
  };
  alive();
  try {
    const r = await Promise.race([fetchFn(url, { signal: ctl.signal }), gaveUp]);
    if (!r.ok) return { ok: false, why: `HTTP ${r.status}` };
    alive();
    let text = "";
    const reader = r.body?.getReader();
    if (!reader) text = await Promise.race([r.text(), gaveUp]);
    else {
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await Promise.race([reader.read(), gaveUp]);
        if (done) break;
        alive();
        text += dec.decode(value, { stream: true });
      }
      text += dec.decode();
    }
    let j: unknown;
    try { j = JSON.parse(text); } catch { return { ok: false, why: "the answer could not be read" }; }
    const why = listProblem(j);
    return why ? { ok: false, why } : { ok: true, data: j as T };
  } catch {
    return { ok: false, why: silent ? `nothing arrived for ${Math.round(silentMs / 1000)} seconds` : "no connection" };
  } finally {
    clearTimeout(timer);
  }
}

/**
 * The line shown where something waits for the list. `fail` is the last read
 * when it failed (null: the first read is still on its way). `opens`: the line
 * stands in a panel that will open by itself once the list is in. `reading`: a
 * read is on its way now.
 *
 * After a failed read the next one is a load in progress, and is worded as
 * one. Measured 2026-11-28 on a slow link that dropped once: "The airport list
 * did not load (no connection). Still trying" stood for 66 s, the last 41 s of
 * them over a read that was arriving. Nothing in it was untrue, and it read as
 * stuck. "Still trying" is said only while the page waits to ask again.
 */
export function listWaitWords(fail: { why: string } | null | undefined, opens: boolean, reading: boolean): string {
  if (!fail) return "Loading the airport list…";
  if (reading) return `Loading the airport list… (the last try failed: ${fail.why})${opens ? ". This opens by itself when the list is in." : ""}`;
  return `The airport list did not load (${fail.why}). Still trying${opens ? ": this opens by itself when the list is in" : ""}.`;
}
