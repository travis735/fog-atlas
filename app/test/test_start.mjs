// Offline test for the page's start: the airport list (app/src/airports.ts) and
// how main.ts opens its panels and draws on the map when the list and the map
// arrive on their own, in either order, or not at all. No dependencies; Node
// strips the types itself (22.18+; CI pins 24.22.1):
//   node app/test/test_start.mjs
//
// Why it exists (2026-11-28): the airport list, every map layer, the LED tick
// and the address route (#deploy, #chase, #rankings, #ICAO) all sat inside
// map.on("load") in main.ts. MapLibre fires "load" only when the basemap's
// style, sources, tiles in view and sprite have loaded or failed, and the
// basemap is another company's server. Measured on the live site that day:
// with that host not answering, fogatlas.org/#deploy opened nothing and said
// nothing, for ever; DEPLOY tapped before the list was in printed "no CHASE
// base set", "BEST BASES 0" and "No expected fog within range of any base"
// under a healthy plan header, with a base saved and eight bases in fog.
//
// The second half runs main.ts ITSELF, whole, on a page made of stand-ins: a
// map that takes sources and layers only once its style is in (as MapLibre
// 6.16.0 does: before that addSource, addLayer, setFilter and the rest throw
// "Style is not done loading."), a fetch whose answers the test hands out, and
// timers that run only when the test runs them (one set with no wait runs by
// itself, a turn later). What is asserted is what the page put on screen and
// asked for, not the shape of its source.
//
// START_MAIN=<path> swaps the main.ts under test (its ./feed.ts, ./plan.ts,
// ./led.ts, ./airports.ts and ./style.css are taken from the same folder). It is how the
// cases were shown to FAIL on the sources as they were at c1a5288f (and the
// last eight, DEPLOY, CHASE, the list of chase airports and the phone
// layout, at a2b93a73; the DEPLOY base case, 2026-12-01, on that day's main.ts
// without the base rule in deployRank).
// START_MODULE=<path> swaps the airports.ts the first half tests.
import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { stripTypeScriptTypes } from "node:module";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";

const MAIN_PATH = process.env.START_MAIN ? path.resolve(process.env.START_MAIN) : fileURLToPath(new URL("../src/main.ts", import.meta.url));
const MAIN = readFileSync(MAIN_PATH, "utf8");
const MODULE_PATH = process.env.START_MODULE ? path.resolve(process.env.START_MODULE) : path.join(path.dirname(MAIN_PATH), "airports.ts");
// a main.ts from before this file has no airports.ts beside it: the first half then has nothing to test, and says so
const lib = existsSync(MODULE_PATH) ? await import(pathToFileURL(MODULE_PATH).href) : null;

const NOW_DEFAULT = Date.parse("2026-11-28T05:56:00Z");
const settle = async (n = 30) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- the airport list as the page reads it ----------
const grid = () => Array.from({ length: 12 }, () => Array.from({ length: 24 }, (_, h) => (h < 8 ? 6 : 1)));
const airport = (icao, name, lat, lon) => ({
  icao, name, muni: `${name} City`, st: "OR", lat, lon, country: "US", tz: "America/Los_Angeles",
  catIls: "CATI", catConfidence: "faa-nasr", coveragePct: 99, reliability: "ok", ils: "yes", lpv: "yes",
  floors: { cat1: 805, cat2: 805, cat3: 805 }, efvsOppByEquip: { cat1: 40, cat2: 40, cat3: 40 },
  efvsHoursPerYear: 300, belowHoursPerYear: 20, causes: { FG: 80, CEIL: 20 }, grid: grid(),
});
const AIRPORTS = {
  generated: "2026-11-15", window: { start: "2016-01-01", through: "2026-11-15", hours: 95322 },
  airports: [airport("KAAA", "Alpha Field", 44.0, -121.0), airport("KBBB", "Bravo Field", 44.6, -121.6), airport("KCCC", "Charlie Field", 43.2, -122.4)],
};
const END = (e) => ({ e, len: 8000, als: "MALSR", rvr: null, ils: "I", lpv: 1, tier: 200 });
const CHASE = { meta: { us: 3, ca: 0, nasr_file: "28DaySubscription_Effective_2026-10-29.zip" }, airports: { KAAA: [END("16")], KBBB: [END("34")], KCCC: [END("05")] } };
const TIERS = ["cal", "cal", "fit", "fit", "fit", "fit", "fit", "fit", "climo", "climo", "climo", "climo", "climo", "climo"];
const DEPLOY = {
  meta: { generated: "2026-11-28T04:39:57Z", cycle: "2026-11-28T03:00:00Z", day1: "2026-11-28" },
  airports: { KBBB: { eh: TIERS.map(() => 4), tiers: TIERS }, KCCC: { eh: TIERS.map(() => 2), tiers: TIERS } },
};
const DETAIL = { coveragePct: 99, efvsGrid: grid(), belowGrid: grid() };

// ---------- stand-ins for the page ----------
// (&#39; since 2026-12-01: escHtml escapes ' too, and a browser shows it as ')
const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
const plain = (html) => unesc(String(html).replace(/<[^>]+>/g, " ")).replace(/\s+/g, " ").trim();

// An element: what main.ts sets on it is kept, and a child asked for by #id is
// found when the HTML it was given has that id (so `querySelector("#x")!` works
// as on the page). Class and compound selectors find nothing: no row handler
// is wired, and the tests read the HTML itself.
class El {
  constructor(id, page) {
    this.id = id; this.page = page; this._html = ""; this._text = null; this.kids = new Map();
    this.hidden = false; this.value = ""; this.checked = false; this.disabled = false; this.title = "";
    this.style = {}; this.dataset = {}; this.listeners = {}; this.scrollTop = 0; this.offsetHeight = 0; this.className = "";
    const set = new Set();
    this.classList = { add: (c) => set.add(c), remove: (c) => set.delete(c), contains: (c) => set.has(c), toggle: (c, on) => ((on ?? !set.has(c)) ? set.add(c) : set.delete(c)) };
  }
  get innerHTML() { return this._html; }
  set innerHTML(v) { this._html = String(v); this._text = null; this.kids.clear(); if (this.page) this.page.htmlSets[this.id] = (this.page.htmlSets[this.id] ?? 0) + 1; this.page?.drew(this); }
  get textContent() { return this._text ?? plain(this._html); }
  set textContent(v) { this._text = String(v); this._html = ""; this.kids.clear(); this.page?.drew(this); }
  querySelector(sel) {
    // a bare class: found when the HTML has an element of that class (enough for "is that line on screen?")
    const cls = /^\.([\w-]+)$/.exec(sel);
    if (cls) return new RegExp(`class="([^"]* )?${cls[1]}( [^"]*)?"`).test(this._html) ? new El("", this.page) : null;
    const m = /^#([\w-]+)$/.exec(sel);
    if (!m) return null;
    const id = m[1];
    const tag = new RegExp(`<[^>]*\\bid="${id}"[^>]*>([^<]*)`).exec(this._html);
    if (!tag) { for (const k of this.kids.values()) { const r = k.querySelector(sel); if (r) return r; } return null; }
    if (!this.kids.has(id)) {
      const k = new El(id, this.page);
      k.parent = this;
      for (const a of tag[0].matchAll(/data-([\w-]+)="([^"]*)"/g)) k.dataset[a[1]] = unesc(a[2]);
      k._text = unesc(tag[1]);
      this.kids.set(id, k);
    }
    return this.kids.get(id);
  }
  querySelectorAll() { return []; }
  addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
  // a handler that throws, or whose promise rejects, is a page error, as in a browser
  fire(type, ev = {}) {
    for (const fn of this.listeners[type] ?? []) {
      const oops = (e) => { this.page?.pageErrors.push(String(e?.message ?? e)); };
      try { Promise.resolve(fn({ target: this, preventDefault() {}, stopPropagation() {}, ...ev })).catch(oops); } catch (e) { oops(e); }
    }
  }
  setAttribute() {} removeAttribute() {} appendChild() {} replaceChildren() {} focus() {} blur() {} remove() {} after() {}
  closest() { return null; }
  // everything this element shows: its own HTML, and what was since written into a child found in it
  shown() { return [this._text ?? plain(this._html), ...[...this.kids.values()].filter((k) => k._html || k.kids.size).map((k) => k.shown())].join(" ¦ "); }
}

// The map: sources and layers are refused until the style is in, as MapLibre
// 6.16.0 refuses them (style.ts _checkLoaded). styleIn() is its "style.load";
// allLoaded() is its "load", which the real map fires only once every tile in
// view has loaded or failed; fail() is its "error" event.
class FakeMap {
  constructor(page) { this.page = page; this.ready = false; this.sources = new Map(); this.order = []; this.filters = {}; this.on_ = {}; this.layerOn = []; this.calls = []; this.threw = []; }
  on(type, a, b) { if (b) this.layerOn.push({ type, layer: a, fn: b }); else (this.on_[type] ??= []).push(a); return this; }
  once(type, fn) { return this.on(type, fn); }
  fire(type, ev = {}) { for (const fn of [...(this.on_[type] ?? [])]) fn({ type, ...ev }); }
  styleIn(layers = ["background", "water"]) { this.ready = true; this.order = [...layers]; this.sources = new Map(); this.fire("styledata"); this.fire("style.load"); }
  allLoaded() { this.fire("load"); }
  fail(error = new Error("Failed to fetch (0): https://basemaps.example/style.json")) { this.fire("error", { error }); }
  need(what) { if (!this.ready) { this.threw.push(what); throw new Error("Style is not done loading."); } }
  getCanvas() { return this.canvas ??= new El("canvas"); }
  getLayer(id) { return this.order.includes(id) ? { id } : undefined; }
  getSource(id) { return this.sources.get(id); }
  getLayersOrder() { return [...this.order]; }
  addSource(id, spec) { this.need(`addSource ${id}`); this.sources.set(id, { data: spec.data, setData(d) { this.data = d; } }); return this; }
  addLayer(l) { this.need(`addLayer ${l.id}`); this.order.push(l.id); (this.specs ??= {})[l.id] = l; this.fire("styledata"); return this; }
  moveLayer(id) { this.need(`moveLayer ${id}`); this.order = [...this.order.filter((x) => x !== id), id]; return this; }
  setFilter(id, f) { this.need(`setFilter ${id}`); this.filters[id] = f; return this; }
  setPaintProperty(id) { this.need(`setPaintProperty ${id}`); return this; }
  setLayoutProperty(id, k, v) { this.need(`setLayoutProperty ${id}`); (this.layout ??= {})[id] = v; return this; }
  setStyle(style, opts) { this.calls.push({ what: "setStyle", style, opts }); this.ready = false; this.order = []; return this; }
  // MapLibre rebuilding the style it has (after its workers were started again and after a restored WebGL context:
  // ui/map.ts _handleWorkersRestarted, setStyle(snapshot, {diff: false})). From that call to its next frame the map
  // holds no layer and takes none. The function handed back is that frame: the same sources and layers are in
  // again, and "style.load" fires.
  rebuild() {
    const kept = { order: this.order, sources: this.sources };
    this.ready = false; this.order = []; this.sources = new Map();
    return () => { this.ready = true; this.order = kept.order; this.sources = kept.sources; this.fire("styledata"); this.fire("style.load"); };
  }
  queryRenderedFeatures() { return []; }
  flyTo() { this.calls.push({ what: "flyTo" }); return this; }
  fitBounds() { this.calls.push({ what: "fitBounds" }); return this; }
  isMoving() { return false; }
  getCenter() { return { lng: 0, lat: 0 }; }
  getZoom() { return 1.6; }
  project() { return { x: 0, y: 0 }; }
  // the app's own layers, in order (the basemap's are whatever the style brought)
  mine() { return this.order.filter((id) => id !== "background" && id !== "water"); }
  features(id) { return this.sources.get(id)?.data?.features?.length ?? null; }
}

const json = (body, status = 200) => ({ status, body: typeof body === "string" ? body : JSON.stringify(body) });

// One page load of the main.ts under test.
//   o.hash     the address ("#deploy")
//   o.base     the saved CHASE base (default KAAA; null = none)
//   o.list     how /data/airports.json is answered: "hold" (the test answers it, page.answerList) or "ok"
//   o.now      the page's clock (default 2026-11-28T05:56Z); o.airports: the list "ok" answers with
//   o.prefs    more saved CHASE settings ({ led: "avoid" }), over the base, speed and max ETE above
async function startPage(o = {}) {
  const NOW = o.now ?? NOW_DEFAULT;
  // htmlSets: how many times each element was given new HTML (a panel drawn again, not an age moved in place)
  // popups: every HTML a map popup was given (the dots' hover tooltip, the LED ring's popup), in order
  const page = { drawn: [], errors: [], pageErrors: [], asked: [], timers: [], held: [], htmlSets: {}, popups: [] };
  // every text an element was given, in order: "every text the panel ever showed"
  page.drew = (el) => { let top = el; while (top.parent) top = top.parent; page.drawn.push({ id: top.id, text: top.shown() }); };
  const els = new Map();
  const $ = (sel) => {
    if (sel === "#flash" && !els.has(sel)) return null;   // made on first use (main.ts flash)
    if (!els.has(sel)) els.set(sel, new El(sel.replace(/^#/, ""), page));
    return els.get(sel);
  };
  $("#panel").hidden = true;
  $("#search-results").hidden = true;
  for (const id of ["#now-chip", "#led-chip", "#map-chip"]) $(id).hidden = true;
  const body = new El("body", page);
  body.appendChild = (el) => { if (el.id) els.set(`#${el.id}`, el); };
  const docOn = {};
  const document = {
    querySelector: (sel) => (/^#[\w-]+( \w+)?$/.test(sel) ? $(sel) : null),
    querySelectorAll: () => [],
    createElement: () => new El("", page),
    addEventListener: (t, fn) => { (docOn[t] ??= []).push(fn); },
    body, hidden: false, visibilityState: "visible", activeElement: null,
  };
  const store = new Map(o.base === null ? [] : [["fa-chase", JSON.stringify({ base: o.base ?? "KAAA", baseSetAt: NOW - 2 * 3600e3, speed: 150, maxEteH: 2, ...(o.prefs ?? {}) })]]);
  if (o.led) store.set("fa-led", "1");
  const storage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => void store.set(k, String(v)), removeItem: (k) => void store.delete(k) };
  const location = { hash: o.hash ?? "", pathname: "/", reload() {} };
  const history = { replaceState: (_s, _t, url) => { location.hash = String(url).startsWith("#") ? String(url) : ""; } };
  const winOn = {};
  const window = { addEventListener: (t, fn) => { (winOn[t] ??= []).push(fn); }, focus() {} };

  // timers run only when the test runs them; one with no wait runs by itself on the next turn, after everything
  // already under way (every promise that has its answer), as in a browser
  let tid = 0;
  const setTimeout_ = (fn, ms) => {
    const t = { id: ++tid, fn, ms, cleared: false, ran: false, interval: false };
    page.timers.push(t);
    if (!ms) setImmediate(() => { if (t.cleared || t.ran) return; t.ran = true; try { t.fn(); } catch (e) { page.pageErrors.push(String(e?.message ?? e)); } });
    return tid;
  };
  const clearTimeout_ = (id) => { const t = page.timers.find((x) => x.id === id); if (t) t.cleared = true; };
  const setInterval_ = (fn, ms) => { page.timers.push({ id: ++tid, fn, ms, cleared: false, ran: false, interval: true }); return tid; };
  page.waiting = (ms) => page.timers.filter((t) => !t.interval && !t.cleared && !t.ran && (ms == null || t.ms === ms));
  page.runTimer = async (ms) => { const t = page.waiting(ms)[0]; assert.ok(t, `nothing on the page is set to happen in ${ms / 1000} s`); t.ran = true; t.fn(); await settle(); };
  // what is set to repeat every `ms` (setInterval), and running it once, as a browser does when that time has passed
  page.repeating = (ms) => page.timers.filter((t) => t.interval && !t.cleared && t.ms === ms);
  page.runEvery = async (ms) => {
    for (const t of page.repeating(ms)) { try { t.fn(); } catch (e) { page.pageErrors.push(String(e?.message ?? e)); } }
    await settle();
  };

  // the network: every request is noted; the airport list is answered by the test when o.list is "hold"
  const answers = {
    "/data/chase.json": () => json(CHASE), "/api/deploy": () => json(DEPLOY), "/api/forecast": () => json({ error: "none here" }, 503),
    "/api/now": () => json("down for the test", 503), "/data/model_y2.json": () => json({ intercept: 0, coef: {} }),
    "/data/persistence.json": () => json({}), "/data/bts_validation.json": () => json({}, 404), "/api/metar": () => json([]),
    "/data/detail/KBBB.json": () => json(DETAIL),
    ...(o.answers ?? {}),
  };
  const respond = (a) => {
    if (a.network) throw new TypeError("Failed to fetch");
    return { ok: a.status >= 200 && a.status < 300, status: a.status, headers: { get: () => null }, body: null,
      text: async () => a.body, json: async () => JSON.parse(a.body) };
  };
  const fetch = (url, init) => {
    const p = String(url).split("?")[0];
    page.asked.push(p);
    // a page that asks for one file without end (a retry that calls itself) is a failure of the case, not a hung test
    if (page.count(p) > 200) { if (page.count(p) === 201) page.pageErrors.push(`${p} asked for more than 200 times`); return new Promise(() => {}); }
    if (p === "/data/airports.json" && (o.list ?? "hold") === "hold") return new Promise((resolve, reject) => page.held.push({ resolve, reject }));
    // (an answer may be a promise: one that never settles is a request that is never answered)
    const a = p === "/data/airports.json" ? json(o.airports ?? AIRPORTS) : answers[p]?.() ?? json("not found", 404);
    // { hang: true }: never answered, and ended only by the page's own limit (its AbortController), as in a browser
    if (a?.hang) {
      return new Promise((_resolve, reject) => {
        const s = init?.signal, end = () => reject(Object.assign(new Error("The operation was aborted."), { name: "AbortError" }));
        if (s?.aborted) end(); else s?.addEventListener("abort", end);
      });
    }
    return Promise.resolve(a).then(respond);
  };
  // the oldest request for the list still waiting gets its answer
  page.answerList = async (a = json(AIRPORTS)) => {
    const h = page.held.shift();
    assert.ok(h, "the page has not asked for the airport list (no request for it is waiting)");
    try { h.resolve(respond(a)); } catch (e) { h.reject(e); }
    await settle();
  };
  page.listAsked = () => page.asked.filter((p) => p === "/data/airports.json").length;
  page.count = (p) => page.asked.filter((x) => x === p).length;

  class Popup { setLngLat() { return this; } setHTML(h) { page.popups.push(String(h)); return this; } addTo() { return this; } remove() { return this; } getElement() { return null; } }
  class LngLatBounds { extend() { return this; } }
  let map = null;
  // MapLibre's shared dispatcher, as far as main.ts uses it (util/global_dispatcher.ts and util/worker_pool.ts in
  // 6.16.0). Its "error" is a worker that did not start. ping() is false only on silence (a short one gives up, a
  // long one waits), and a ping still waiting when its workers are replaced comes back true ("an error is still
  // an answer"). ensureWorkers() pings, and replaces workers that do not answer: main.ts calls it, and MapLibre
  // calls it itself each time the page is looked at again (watchWorkers; here the test does, in its place).
  // "workerscreate" fires each time a set of workers is made: the first of the visit, and every set that replaces
  // one. A set is made before its script has loaded: new workers are silent until the test says their script is in
  // (loaded()) or that it failed (fail()). A stand-in whose new workers answered at once passed a main.ts whose
  // wait for them had been cut to MapLibre's 500 ms; in a browser that copy leaves the map's line up for good
  // whenever the script takes longer than that.
  const workers = {
    on_: {}, alive: true, starts: 0, pings: 0, waiting: [], lateCreate: false,
    on(type, fn) { (this.on_[type] ??= []).push(fn); return this; },
    fire(type, ev = {}) { for (const fn of [...(this.on_[type] ?? [])]) fn({ type, ...ev }); },
    ping(ms) { this.pings++; return this.alive ? Promise.resolve(true) : ms == null || ms <= 1000 ? Promise.resolve(false) : new Promise((res) => this.waiting.push(res)); },
    async ensureWorkers() {
      if (this.alive) return;
      this.starts++;
      for (const res of this.waiting.splice(0)) res(true);
      // In 6.16.0 the new set is announced a few promise turns after the old one is thrown away, which is before
      // a ping that waited on the old one is heard from. `lateCreate`: the other order (still the same turn).
      if (this.lateCreate) for (let i = 0; i < 25; i++) await null;
      this.fire("workerscreate");
    },
    // the script of the workers now running is in: they answer, also the pings that waited for them
    loaded() { this.alive = true; for (const res of this.waiting.splice(0)) res(true); },
    // the script of the workers now running did not load: they say so, and are silent from then on
    fail() { this.alive = false; this.fire("error", { error: new Error(WORKER_ERR) }); },
  };
  const maplibregl = { Map: class { constructor() { map = new FakeMap(page); return map; } }, Popup, LngLatBounds, setWorkerUrl() {}, getGlobalDispatcher: () => workers };
  const plot = () => new El("plot", page);
  const Plot = { plot, cell: plot, tip: plot, pointer: plot, pointerX: plot, areaY: plot, lineY: plot };
  // the page's clock stands still unless a test moves it (page.nowMs): timers run only when the test runs them
  page.nowMs = NOW;
  class FixedDate extends Date { constructor(...a) { if (a.length) super(...a); else super(page.nowMs); } static now() { return page.nowMs; } }
  const console_ = { ...console, error: (...a) => { page.errors.push(a.map((x) => (x instanceof Error ? x.message : String(x))).join(" ")); } };

  // main.ts itself: its imports are handed in (the modules beside it), the rest runs as written
  const bind = { maplibregl, maplibreWorkerUrl: "worker.mjs", Plot };
  const dir = path.dirname(MAIN_PATH);
  for (const m of MAIN.matchAll(/^import\s*\{([^}]*)\}\s*from\s*"(\.\/[^"]+)";/gm)) {
    const mod = await import(pathToFileURL(path.join(dir, m[2])).href);
    for (const raw of m[1].split(",").map((s) => s.trim()).filter(Boolean)) if (!raw.startsWith("type ")) bind[raw] = mod[raw];
  }
  const code = stripTypeScriptTypes(MAIN.replace(/^import\s[^;]*;\s*$/gm, ""));
  const env = { ...bind, document, window, location, history, localStorage: storage, sessionStorage: storage, fetch,
    setTimeout: setTimeout_, clearTimeout: clearTimeout_, setInterval: setInterval_, clearInterval: clearTimeout_, Date: FixedDate, console: console_ };
  try {
    new Function(...Object.keys(env), code)(...Object.values(env));
  } catch (e) {
    throw new Error(`main.ts did not run on the stand-in page: ${e.stack}`);
  }
  // the first workers of the visit are made once the page's own script has run (MapLibre makes them from the map's
  // constructor, a few promise turns on), and their script loads unless the test says otherwise
  workers.fire("workerscreate");
  await settle();
  page.map = map; page.$ = $; page.api = window.__fogatlas; page.location = location; page.docOn = docOn;
  page.workers = workers; page.document = document;
  // the browser comes online ("online" on the window); the page is hidden or looked at again ("visibilitychange")
  page.fireWin = async (type) => { for (const fn of [...(winOn[type] ?? [])]) fn({ type }); await settle(); };
  page.fireDoc = async (type) => { for (const fn of [...(docOn[type] ?? [])]) fn({ type }); await settle(); };
  page.panel = () => ($("#panel").hidden ? "(hidden)" : $("#panel-content").shown());
  // every text the panel was given while it was (or was about to be) on screen
  page.panelTexts = () => page.drawn.filter((d) => d.id === "panel-content").map((d) => d.text);
  page.tap = async (sel) => { $(sel).fire("click"); await settle(); };
  page.type = async (text) => { $("#search-input").value = text; $("#search-input").fire("input"); await settle(); };
  page.tick = async (sel, on = true) => { $(sel).checked = on; $(sel).fire("change"); await settle(); };
  return page;
}

// Lines that are false whenever a CHASE base is saved and the list holds airports.
const FALSE_LINES = [
  /no CHASE base set/, /BEST BASES\s*0\b/, /No expected fog within range of any base/,
  /Set a base airport to build the chase board/, /set base airport…/, /no airports pass the filters within range/i,
  /·\s*0 airports analyzed/,
];
function noFalseLine(page, when) {
  for (const t of page.panelTexts()) for (const re of FALSE_LINES) assert.doesNotMatch(t, re, `${when}: the panel showed a line drawn from an empty airport list`);
  for (const d of page.drawn.filter((x) => x.id === "now-chip")) assert.doesNotMatch(d.text, /^0 below CAT I/, `${when}: the NOW chip counted an empty airport list`);
  assert.deepEqual(page.pageErrors, [], `${when}: something the pilot did threw`);
}
// what MapLibre 6.16.0 says when a worker's script did not load (util/actor.ts createActors)
const WORKER_ERR = "Worker failed to load. Check that the worker URL is correct.";
// the layers the page adds, in the order it has always added them (main.ts as it was at c1a5288f)
const DOTS =["fogheat", "presence", "glow", "core", "sheen", "glow2", "core2", "sheen2", "glow3", "core3", "sheen3"];
const PLANNER = ["deploy-eh", "deploy-base", "deploy-ring"];
const BOARD = ["chase-ring", "chase-live-glow", "chase-live-core", "chase-base"];

// ---------- a response whose body arrives in pieces, for readList ----------
const enc = new TextEncoder();
// pieces: strings sent `gapMs` apart; `hangAfter`: after that many pieces nothing more comes and it never ends
function streamed(pieces, { gapMs = 0, hangAfter = null, status = 200 } = {}) {
  return (_url, init) => new Promise((resolve) => {
    let i = 0;
    const body = { getReader: () => ({ read: () => new Promise((res, rej) => {
      init.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")));
      if (hangAfter != null && i >= hangAfter) return;                   // silence
      if (i >= pieces.length) return res({ done: true });
      setTimeout(() => res({ done: false, value: enc.encode(pieces[i++]) }), gapMs);
    }) }) };
    resolve({ ok: status >= 200 && status < 300, status, body, text: async () => pieces.join("") });
  });
}

// a read that has not ended in `ms` is the failure these tests are about, not a hung test
const ended = (p, ms, what) => Promise.race([p, sleep(ms).then(() => { throw new Error(`the read did not end: ${what}`); })]);

const tests = {
  // ===== app/src/airports.ts =====
  async "readList: the list, or one named reason; it never throws and never hands back an empty list"() {
    assert.ok(lib, "there is no airports.ts beside this main.ts: the list is read with no status check, no time limit and no reason");
    const { readList } = lib;
    const text = JSON.stringify(AIRPORTS);
    const whole = await readList(streamed([text.slice(0, 500), text.slice(500, 3000), text.slice(3000)]), "/data/airports.json");
    assert.equal(whole.ok, true);
    assert.equal(whole.data.airports.length, 3);
    assert.equal(whole.data.window.through, "2026-11-15");
    // a body cut inside a multi-byte character ("…" is three bytes) is put back together
    const odd = JSON.stringify({ airports: [{ icao: "KAAA", name: "Alpha… Field" }] });
    const bytes = enc.encode(odd), cutAt = bytes.indexOf(0xe2) + 1;
    const split = (_u, init) => streamed(["x"])(_u, init).then((r) => {
      const parts = [bytes.subarray(0, cutAt), bytes.subarray(cutAt)]; let i = 0;
      return { ...r, body: { getReader: () => ({ read: async () => (i < 2 ? { done: false, value: parts[i++] } : { done: true }) }) } };
    });
    assert.equal((await readList(split, "/x")).data.airports[0].name, "Alpha… Field");
    // a fetch with no stream to read (an old browser) still gives the list
    assert.equal((await readList(async () => ({ ok: true, status: 200, body: null, text: async () => text }), "/x")).ok, true);

    // (a reader that throws is shown as what it threw, so the case reads as a wrong answer)
    const read = (f) => readList(f, "/x").catch((e) => ({ threw: String(e.message).slice(0, 60) }));
    assert.deepEqual(await read(streamed(["Service Unavailable"], { status: 503 })), { ok: false, why: "HTTP 503" });
    assert.deepEqual(await read(streamed(['{"airports": [ {"icao": "KA'])), { ok: false, why: "the answer could not be read" });
    assert.deepEqual(await read(streamed(["<!doctype html><title>502</title>"])), { ok: false, why: "the answer could not be read" });
    assert.deepEqual(await read(streamed(['{"generated":"x","airports":[]}'])), { ok: false, why: "the list held no airports" });
    assert.deepEqual(await read(streamed(['{"error":"no such file"}'])), { ok: false, why: "the answer was not an airport list" });
    assert.deepEqual(await read(streamed(["[1,2,3]"])), { ok: false, why: "the answer was not an airport list" });
    assert.deepEqual(await read(streamed(["null"])), { ok: false, why: "the answer was not an airport list" });
    assert.deepEqual(await read(async () => { throw new TypeError("Failed to fetch"); }), { ok: false, why: "no connection" });
  },

  async "readList: silence ends a read, a slow download that is still arriving does not"() {
    assert.ok(lib, "there is no airports.ts beside this main.ts: a list that stops arriving is waited for without end");
    const { readList, LIST_SILENT_MS } = lib;
    assert.equal(LIST_SILENT_MS, 45_000, "the silence limit on the page (the words on screen say it: \"nothing arrived for 45 seconds\")");
    const text = JSON.stringify(AIRPORTS);
    const pieces = Array.from({ length: 12 }, (_, i) => text.slice(Math.floor((i * text.length) / 12), Math.floor(((i + 1) * text.length) / 12)));
    // 12 pieces 25 ms apart take 300 ms in all, five times the 60 ms limit: it is not silence, so it is not a failure
    const t0 = Date.now();
    const slow = await readList(streamed(pieces, { gapMs: 25 }), "/x", 60);
    assert.equal(slow.ok, true, `a download still arriving was given up on: ${slow.why}`);
    assert.ok(Date.now() - t0 >= 250, "the slow body was not really slow");
    // the server answers, sends two pieces and goes silent: a failed read with a reason, and the request is dropped
    let aborted = false;
    const hung = (u, init) => { init.signal.addEventListener("abort", () => { aborted = true; }); return streamed(pieces, { hangAfter: 2 })(u, init); };
    const t1 = Date.now();
    assert.deepEqual(await ended(readList(hung, "/x", 80), 3000, "the server sent two pieces and went silent"), { ok: false, why: "nothing arrived for 0 seconds" });
    assert.ok(Date.now() - t1 < 1000, "the read did not end at the silence limit");
    assert.equal(aborted, true, "the silent request was left open");
    // no answer at all
    const never = (_u, init) => new Promise((_res, rej) => init.signal.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError"))));
    assert.deepEqual(await ended(readList(never, "/x", 50), 3000, "the server never answered"), { ok: false, why: "nothing arrived for 0 seconds" });
    // the words carry the limit in seconds
    assert.equal((await ended(readList(never, "/x", 1000), 4000, "the server never answered")).why, "nothing arrived for 1 seconds");
    // A page that was put away (a phone suspends the tab) wakes with the limit's timer overdue, before what
    // arrived meanwhile has been read. That is not silence. Here the clock jumps 10 s while 60 ms pass, and
    // the answer comes at 100 ms: it is read, not given up on at 60 ms.
    const realNow = Date.now;
    try {
      let jump = 0;
      Date.now = () => realNow() + jump;
      const answersAt100 = () => new Promise((res) => setTimeout(() => res({ ok: true, status: 200, body: null, text: async () => text }), 100));
      const woke = readList(answersAt100, "/x", 60);
      jump = 10_000;
      const got = await ended(woke, 3000, "the answer came after the page woke");
      assert.equal(got.ok, true, `a page that slept through the limit gave up the moment it woke: ${got.why}`);
      // the limit still holds from the waking on: a server that stays silent is given up on one limit later
      jump = 0;
      const t2 = realNow();
      const still = readList(never, "/x", 60);
      jump = 10_000;
      assert.deepEqual(await ended(still, 3000, "the server never answered, and the page slept"), { ok: false, why: "nothing arrived for 0 seconds" });
      assert.ok(realNow() - t2 >= 110 && realNow() - t2 < 1500, `given up ${realNow() - t2} ms after the read began: one limit (60 ms) after the waking was expected`);
    } finally { Date.now = realNow; }
  },

  "the retry delays are bounded both ways, and the waiting words are plain"() {
    assert.ok(lib, "there is no airports.ts beside this main.ts: a failed list is never asked for again");
    const { listRetryMs, listWaitWords, listProblem, LIST_RETRY_MAX_MS, BASEMAP_WAIT_MS } = lib;
    assert.deepEqual([1, 2, 3, 4, 5, 50].map(listRetryMs), [5_000, 15_000, 30_000, 60_000, 60_000, 60_000]);
    for (const n of [0, -1, NaN, 0.5, 1e9]) assert.ok(listRetryMs(n) >= 5_000 && listRetryMs(n) <= LIST_RETRY_MAX_MS, `no tight loop and no endless wait at ${n}`);
    assert.equal(listWaitWords(null, true, true), "Loading the airport list…");
    assert.equal(listWaitWords(undefined, false, true), "Loading the airport list…");
    assert.equal(listWaitWords({ why: "HTTP 503" }, true, false), "The airport list did not load (HTTP 503). Still trying: this opens by itself when the list is in.");
    assert.equal(listWaitWords({ why: "no connection" }, false, false), "The airport list did not load (no connection). Still trying.");
    // a read on its way after a failed one is a load in progress, and says so; "did not load. Still trying" stood
    // over a read that was arriving for 41 s and read as stuck
    assert.equal(listWaitWords({ why: "no connection" }, false, true), "Loading the airport list… (the last try failed: no connection)");
    assert.equal(listWaitWords({ why: "HTTP 503" }, true, true), "Loading the airport list… (the last try failed: HTTP 503). This opens by itself when the list is in.");
    assert.equal(listProblem(AIRPORTS), null);
    assert.equal(listProblem({ airports: {} }), "the answer was not an airport list");
    assert.equal(BASEMAP_WAIT_MS, 20_000, "how long the basemap's style gets before a plain background takes its place");
  },

  // ===== main.ts on the stand-in page =====
  async "#deploy with a map that never answers: the list is asked for at start, and the planner opens from it"() {
    const page = await startPage({ hash: "#deploy" });
    // nothing has come from the map: no style, no "load", no error
    assert.equal(page.listAsked(), 1, "the airport list was not asked for at start: it still waits for the map");
    assert.match(page.panel(), /Deploy planner/);
    assert.match(page.panel(), /Loading the airport list…/);
    noFalseLine(page, "while the list is on its way");
    await page.answerList();
    assert.equal(page.listAsked(), 1, "the list was asked for twice");
    assert.match(page.panel(), /BEST BASES\s*[1-9]/, "the planner did not open by itself when the list arrived");
    assert.match(page.panel(), /deploy-by times from your base KAAA/);
    assert.doesNotMatch(page.panel(), /Loading/);
    noFalseLine(page, "#deploy, the map silent");
    assert.equal(page.location.hash, "#deploy");
    assert.deepEqual([page.count("/data/chase.json"), page.count("/api/deploy")], [1, 1], "a request was made twice, or not at all");
    assert.deepEqual(page.map.threw, [], "the map was handed something before its style was in");
    assert.deepEqual(page.errors, []);
  },

  async "DEPLOY tapped before the list is in: no line from an empty list, and it fills by itself"() {
    const page = await startPage();
    await page.tap("#deploy-btn");
    noFalseLine(page, "DEPLOY tapped at once");
    assert.match(page.panel(), /Deploy planner/, "nothing on screen answers the tap");
    assert.match(page.panel(), /Loading the airport list…/);
    assert.equal(page.document.body.classList.contains("panel-open"), true, "the page was not told a panel is open while it waits (the top bar stays where the panel covers it)");
    // tapped again and again: still one request for the list
    await page.tap("#deploy-btn"); await page.tap("#deploy-btn");
    assert.equal(page.listAsked(), 1, "one request at a time");
    await page.answerList();
    assert.match(page.panel(), /BEST BASES\s*[1-9]/, "no second tap should be needed");
    assert.match(page.panel(), /deploy-by times from your base KAAA/);
    noFalseLine(page, "DEPLOY tapped before the list");
    // with no base saved the same line is TRUE, and is still said
    const none = await startPage({ base: null, list: "ok" });
    await none.tap("#deploy-btn");
    assert.match(none.panel(), /no CHASE base set/);
    // one line that fails to update when the list arrives does not keep the planner from opening
    const odd = await startPage();
    await odd.tap("#deploy-btn");
    odd.$("#search-results").hidden = false;
    odd.$("#search-results").querySelector = () => { throw new Error("the search box broke"); };
    await odd.answerList();
    assert.match(odd.panel(), /BEST BASES\s*[1-9]/, "a line that failed to update kept the planner from opening");
    assert.equal(odd.errors.length, 1, "the failure is not on the console");
  },

  async "CHASE tapped before the list is in: the saved base is never shown as an empty field"() {
    const page = await startPage();
    await page.tap("#chase-btn");
    noFalseLine(page, "CHASE tapped at once");
    for (const t of page.drawn.filter((d) => d.id === "panel-content")) assert.doesNotMatch(t.text, /BASE \w{4}/, "a base chip before the list");
    assert.doesNotMatch(page.$("#panel-content").innerHTML, /chase-base-input/, "the empty base field, with KAAA saved");
    assert.match(page.panel(), /Fog chase/);
    assert.match(page.panel(), /Loading the airport list…/);
    await page.answerList();
    assert.match(page.panel(), /BASE KAAA/, "the board did not open by itself when the list arrived");
    assert.doesNotMatch(page.$("#panel-content").innerHTML, /chase-base-input/);
    noFalseLine(page, "CHASE tapped before the list");
    assert.equal(page.location.hash, "#chase");
    // DEPLOY asked for first and CHASE after it, both before the list: the last one asked for owns the panel
    const two = await startPage();
    await two.tap("#deploy-btn"); await two.tap("#chase-btn");
    await two.answerList();
    assert.match(two.panel(), /Fog chase/);
    assert.doesNotMatch(two.panel(), /Deploy planner/);
    // closed while it waited: nothing opens when the list arrives
    const shut = await startPage();
    await shut.tap("#chase-btn"); await shut.tap("#close");
    await shut.answerList();
    assert.equal(shut.panel(), "(hidden)", "a panel the pilot closed came back by itself");
  },

  async "rankings, an airport address and the search box wait for the list too"() {
    const rank = await startPage({ hash: "#rankings" });
    for (const t of rank.panelTexts()) assert.doesNotMatch(t, /\d+ airports analyzed/, "a count before the list is in");
    assert.match(rank.panel(), /Where EFVS buys the most .*Loading the airport list…/);
    await rank.answerList();
    assert.match(rank.panel(), /· 3 airports analyzed/);
    assert.equal(rank.$("#brand p").textContent, "where the sky closes · 2016–2026 METAR climatology", "the title line was not given the years the list carries");
    noFalseLine(rank, "#rankings");

    const air = await startPage({ hash: "#kbbb" });
    assert.equal(air.listAsked(), 1, "an airport address still waits for the map");
    assert.match(air.panel(), /KBBB .*Loading the airport list…/);
    await air.answerList();
    assert.match(air.panel(), /KBBB .*Bravo Field/, "the airport did not open by itself");
    assert.equal(air.count("/data/detail/KBBB.json"), 1);
    // an address that names no airport: nothing stays on screen saying it is loading
    const none = await startPage({ hash: "#ZZZZ" });
    assert.match(none.panel(), /Loading the airport list…/);
    await none.answerList();
    assert.equal(none.panel(), "(hidden)", "a line that says it is loading, for an airport that does not exist");
    // an address that cannot be an airport's (not three or four letters or digits) waits with nothing on screen,
    // whatever the list does, and opens nothing: "NONSENSE / Loading the airport list…" was a panel that then shut
    const junk = await startPage({ hash: "#nonsense" });
    assert.equal(junk.listAsked(), 1);
    assert.equal(junk.panel(), "(hidden)", "a waiting panel under an address that is no airport's");
    await junk.answerList(json("Service Unavailable", 503));
    assert.deepEqual(junk.panelTexts(), [], "the panel was written to for an address that is no airport's");
    await junk.runTimer(5_000);
    await junk.answerList();
    assert.equal(junk.panel(), "(hidden)");
    assert.deepEqual(junk.pageErrors, []);
    // an airport whose page data will not load: the same, and the reason is said
    const bad = await startPage({ hash: "#KCCC" });
    await bad.answerList();
    assert.equal(bad.panel(), "(hidden)");
    assert.match(bad.$("#flash")?.textContent ?? "", /KCCC could not be opened/);
    // methodology needs no list and no map
    const meth = await startPage({ hash: "#methodology" });
    assert.match(meth.panel(), /Methodology/, "methodology still waits for the map");
    // ... and it names the archive's years only once the list that carries them is in
    assert.match(meth.panel(), /Routine hourly METARs \(Iowa/, "methodology named the archive's years before the list was in");
    await meth.answerList();
    assert.equal(meth.$("#panel-content").querySelector("#method-span")?.textContent, "2016–2026", "methodology did not name the list's years when it arrived");

    const search = await startPage();
    await search.type("brav");
    assert.equal(search.$("#search-results").hidden, false, "typing before the list is in shows nothing: it reads as no match");
    assert.match(search.$("#search-results").textContent, /^Loading the airport list…$/);
    assert.doesNotMatch(search.$("#search-results").innerHTML, /search-row/, "a line that Enter could pick");
    await search.answerList();
    assert.match(search.$("#search-results").innerHTML, /class="search-row[^"]*" data-icao="KBBB"/, "the search did not run again by itself");
  },

  async "a list that will not load: said where it is needed, one request at a time, tried again, and the panel opens when it comes"() {
    const page = await startPage({ hash: "#deploy" });
    assert.equal(page.listAsked(), 1, "the airport list was not asked for at start: it still waits for the map");
    await page.answerList(json("Service Unavailable", 503));
    assert.match(page.panel(), /Deploy planner .*The airport list did not load \(HTTP 503\)\. Still trying: this opens by itself when the list is in\./);
    noFalseLine(page, "the list answered 503");
    assert.equal(page.listAsked(), 1, "asked again at once: a tight loop");
    assert.equal(page.waiting(5_000).length, 1, "no second try is waiting");
    // the search box and the NOW chip say the same
    await page.type("alph");
    assert.match(page.$("#search-results").textContent, /The airport list did not load \(HTTP 503\)\. Still trying\./);
    // 5 s on: asked again, by itself. This time the body is cut short.
    await page.runTimer(5_000);
    assert.equal(page.listAsked(), 2);
    assert.equal(page.held.length, 1);
    await page.answerList(json('{"airports": [ {"icao": "KAA'));
    assert.match(page.panel(), /did not load \(the answer could not be read\)/);
    assert.match(page.$("#search-results").textContent, /the answer could not be read/);
    assert.equal(page.waiting(15_000).length, 1, "the second wait is 15 s");
    // a tap while the retry waits asks now, and the waiting try is dropped: never two at once
    await page.tap("#deploy-btn");
    assert.equal(page.listAsked(), 3, "a panel asked for did not start a new try");
    assert.equal(page.waiting(15_000).length, 0, "the waiting try was left to fire as well");
    await page.tap("#deploy-btn"); await page.tap("#chase-btn"); await page.tap("#deploy-btn");
    assert.equal(page.listAsked(), 3, "a tap started a second request beside the one on its way");
    await page.answerList(json({ generated: "x", airports: [] }));
    assert.match(page.panel(), /did not load \(the list held no airports\)/);
    // a try the pilot started does not lengthen the waits of the page's own tries: still the second step
    assert.equal(page.waiting(15_000).length, 1, "a tap on a failing list moved the page's next try further off");
    assert.equal(page.waiting(30_000).length, 0);
    await page.runTimer(15_000);
    assert.equal(page.listAsked(), 4);
    await page.answerList({ network: true });
    assert.match(page.panel(), /did not load \(no connection\)/);
    assert.equal(page.waiting(30_000).length, 1, "the third wait is 30 s");
    await page.runTimer(30_000);
    assert.equal(page.listAsked(), 5);
    await page.answerList(json("Bad Gateway", 502));
    assert.match(page.panel(), /did not load \(HTTP 502\)/);
    assert.equal(page.waiting(60_000).length, 1, "from the fourth failed try of its own on, once a minute");
    noFalseLine(page, "five failed reads");
    // it comes back: the panel that waited opens by itself, and the search runs again
    await page.runTimer(60_000);
    await page.answerList();
    assert.match(page.panel(), /BEST BASES\s*[1-9]/);
    assert.match(page.$("#search-results").innerHTML, /data-icao="KAAA"/);
    assert.equal(page.listAsked(), 6);
    assert.equal(page.waiting(5_000).length + page.waiting(15_000).length + page.waiting(30_000).length + page.waiting(60_000).length, 0, "a retry is still waiting after the list is in");
    noFalseLine(page, "the list recovered");
    assert.deepEqual(page.errors, []);
  },

  async "the map takes the airports at its style, not at its last tile; in either order; in the old layer order"() {
    // the style first, then the list; no tile has arrived and "load" has not fired
    const a = await startPage({ hash: "#deploy" });
    a.map.styleIn();
    assert.deepEqual(a.map.mine(), [], "layers before the list is in");
    assert.equal(a.listAsked(), 1, "the airport list was not asked for: it waits for the map's last tile");
    await a.answerList();
    assert.deepEqual(a.map.mine(), [...DOTS, ...PLANNER], "the airports did not go on the map at its style (it still waits for every tile)");
    assert.equal(a.map.features("airports"), 3);
    assert.ok(a.map.features("deploy-src") >= 2, "the planner's dots are not on the map");
    assert.deepEqual(a.map.order.slice(0, 2), ["background", "water"], "the app's layers are not above the basemap's");
    // the list first, then the style: the panel is up, and what it wanted on the map arrives with the style
    const b = await startPage({ hash: "#deploy" });
    await b.answerList();
    assert.match(b.panel(), /BEST BASES\s*[1-9]/, "the planner waits for the map");
    assert.deepEqual(b.map.threw, [], "the map was handed something before its style was in");
    b.map.styleIn();
    await settle();
    assert.deepEqual(b.map.mine(), [...DOTS, ...PLANNER], "a planner opened before the map was ready lost its dots");
    assert.ok(b.map.features("deploy-src") >= 2);
    // "load" firing afterwards (the tiles came in) adds nothing twice
    b.map.allLoaded(); a.map.allLoaded();
    await settle();
    assert.deepEqual(b.map.mine(), [...DOTS, ...PLANNER]);
    assert.deepEqual(a.map.mine(), [...DOTS, ...PLANNER]);
    assert.deepEqual([a.listAsked(), b.listAsked(), a.count("/data/chase.json"), b.count("/data/chase.json")], [1, 1, 1, 1], "a request made twice");
    // the board the same way
    const c = await startPage({ hash: "#chase" });
    await c.answerList();
    assert.match(c.panel(), /BASE KAAA/);
    c.map.styleIn();
    await settle();
    assert.deepEqual(c.map.mine(), [...DOTS, ...BOARD], "a board opened before the map was ready lost its ring and markers");
    assert.equal(c.map.features("chase-src"), 2, "the base and its range ring");
    assert.deepEqual([a.errors, b.errors, c.errors], [[], [], []]);
  },

  async "what is asked of the map before it is ready is not lost and does not throw"() {
    const page = await startPage();
    // before the style: the ILS tick, NOW, a search pick that opens an airport
    await page.tick("#ils-only");
    await page.tick("#now-mode");
    page.api.setMonths([5]);   // June, on the scrubber
    assert.deepEqual(page.map.threw, [], "a tick before the style was in handed the map a layer it could not take");
    assert.deepEqual(page.pageErrors, [], "a tick before the style was in threw");
    await page.answerList();
    await page.type("brav");
    page.$("#search-results").fire("click", { target: { closest: () => ({ dataset: { icao: "KBBB" } }) } });
    await settle();
    assert.match(page.panel(), /KBBB .*Bravo Field/);
    assert.deepEqual(page.map.threw, [], "the airport page asked the map for its marker before the style was in");
    assert.deepEqual(page.map.mine(), []);
    page.map.styleIn();
    await settle();
    assert.deepEqual(page.map.mine(), [...DOTS, "now-glow", "now-core", "sel-ring", "sel-dot"]);
    assert.equal(page.map.features("selsrc"), 1, "the marker of the open airport");
    assert.match(JSON.stringify(page.map.filters.glow), /"ils"/, "an ILS tick made before the map was ready was dropped");
    // the fog field is drawn for the month on the scrubber now (June at 06:00 is hour 5 * 24 + 6 of the grid)
    assert.match(JSON.stringify(page.map.specs.fogheat.paint["heatmap-weight"]), /\["at",126,\["get","g"\]\]/, "a month moved before the map was ready was dropped");
    assert.deepEqual([page.errors, page.pageErrors], [[], []]);
    // a planner opened and closed again before the style came leaves nothing of itself on the map
    const shut = await startPage({ list: "ok" });
    await shut.tap("#deploy-btn");
    assert.match(shut.panel(), /BEST BASES\s*[1-9]/);
    await shut.tap("#close");
    shut.map.styleIn();
    await settle();
    assert.deepEqual(shut.map.mine(), DOTS, "a planner that was closed drew on the map");
    // ... and so does a board
    const shutB = await startPage({ list: "ok" });
    await shutB.tap("#chase-btn");
    assert.match(shutB.panel(), /BASE KAAA/);
    await shutB.tap("#close");
    shutB.map.styleIn();
    await settle();
    assert.deepEqual(shutB.map.mine(), DOTS, "a board that was closed drew on the map");
    // ILS ticked and a board opened, both before the map is ready: the map shows the board's set, not every ILS airport
    const both = await startPage({ list: "ok" });
    await both.tick("#ils-only");
    await both.tap("#chase-btn");
    both.map.styleIn();
    await settle();
    assert.match(JSON.stringify(both.map.filters.glow), /\["in",\["get","icao"\]/, "the ILS tick was put on after the board's own filter and wiped it");
    assert.deepEqual([both.errors, both.pageErrors], [[], []]);
  },

  async "overlays asked for before the map is ready go on it in the order they were asked for"() {
    // the planner by its address, then NOW by hand: the live-fog dots lie over the planner's, as on a map that was ready
    const a = await startPage({ hash: "#deploy", list: "ok" });
    assert.match(a.panel(), /BEST BASES\s*[1-9]/, "the planner waits for the map");
    await a.tick("#now-mode");
    assert.deepEqual([a.map.threw, a.pageErrors], [[], []], "the NOW tick threw before the map's style was in");
    a.map.styleIn();
    await settle();
    assert.deepEqual(a.map.mine(), [...DOTS, ...PLANNER, "now-glow", "now-core"], "the live-fog dots were put under the planner's, which was asked for first");
    // NOW first, then the board: the other way round
    const b = await startPage({ list: "ok" });
    await b.tick("#now-mode");
    await b.tap("#chase-btn");
    b.map.styleIn();
    await settle();
    assert.deepEqual(b.map.mine(), [...DOTS, "now-glow", "now-core", ...BOARD]);
    // the board, NOW, then an airport page over the board: three kinds, in that order
    const c = await startPage({ hash: "#chase", list: "ok" });
    await c.tick("#now-mode");
    await c.type("brav");
    c.$("#search-results").fire("click", { target: { closest: () => ({ dataset: { icao: "KBBB" } }) } });
    await settle();
    assert.match(c.panel(), /KBBB .*Bravo Field/);
    c.map.styleIn();
    await settle();
    assert.deepEqual(c.map.mine(), [...DOTS, "now-glow", "now-core", "sel-ring", "sel-dot"], "a board that an airport page replaced drew on the map, or the order is not the order asked");
    assert.deepEqual([a.errors, b.errors, c.errors], [[], [], []]);
  },

  async "NOW ticked before the list is in: the chip says what it waits for, then counts the list's airports"() {
    // the live file as it was on 2026-11-24 at 22:24Z (test_feed.mjs reads the same one); KSMP was at 1/4 mile in it
    const CSV = gunzipSync(readFileSync(new URL("./fixtures/metars.cache-2026-11-24T2224Z.csv.gz", import.meta.url))).toString("utf8");
    const at = Date.parse("2026-11-24T22:26:00Z");
    const withKsmp = { ...AIRPORTS, airports: [...AIRPORTS.airports, airport("KSMP", "Stampede Pass", 47.28, -121.34)] };
    const answers = { "/api/now": () => json(CSV), "/data/chase.json": () => json("not found", 404) };
    // the basemap's style is in, its tiles are not, and the airport list is still on its way
    const page = await startPage({ now: at, answers });
    page.map.styleIn();
    await page.tick("#now-mode");
    assert.equal(page.count("/api/now"), 1, "the tick did not read the feed");
    for (const d of page.drawn.filter((x) => x.id === "now-chip")) assert.doesNotMatch(d.text, /\d+ below CAT I/, "a count before the list is in: it counts an empty list");
    assert.equal(page.$("#now-chip").textContent, "Loading the airport list…");
    assert.equal(page.$("#now-chip").hidden, false);
    // while it carries those words the chip may wrap (style.css #now-chip.wait): four of the six reasons a list can fail for ran past the edge of a phone
    assert.equal(page.$("#now-chip").classList.contains("wait"), true, "the chip is not marked as one that may wrap while it says why the list is not in");
    await page.answerList(json(withKsmp));
    assert.match(page.$("#now-chip").textContent, /^1 below CAT I · read /, "the read was not painted when the list arrived");
    assert.equal(page.$("#now-chip").classList.contains("wait"), false, "the count is one line, as it was");
    assert.equal(page.count("/api/now"), 1, "the feed was read a second time for it");
    assert.deepEqual(page.map.mine(), [...DOTS, "now-glow", "now-core"]);
    assert.equal(page.map.features("nowsrc"), 1, "KSMP is not on the map");
    // the other order: the list is in, the map's style is not
    const b = await startPage({ now: at, answers, list: "ok", airports: withKsmp });
    await b.tick("#now-mode");
    assert.deepEqual([b.map.threw, b.pageErrors], [[], []], "the NOW tick threw before the map's style was in");
    assert.match(b.$("#now-chip").textContent, /^1 below CAT I · read /);
    b.map.styleIn();
    await settle();
    assert.deepEqual(b.map.mine(), [...DOTS, "now-glow", "now-core"]);
    assert.equal(b.map.features("nowsrc"), 1, "a NOW layer ticked before the map was ready never showed its field");
    assert.equal(b.count("/api/now"), 1);
    // a list that fails says so on the chip too, and still no count
    const c = await startPage({ now: at, answers });
    await c.tick("#now-mode");
    await c.answerList(json("gone", 500));
    assert.equal(c.$("#now-chip").textContent, "The airport list did not load (HTTP 500). Still trying.");
  },

  async "the basemap fails or never answers: the tools work, a plain background takes its place, and one line says so"() {
    const page = await startPage({ hash: "#deploy" });
    assert.ok((page.map.on_.error ?? []).length >= 1, "nothing listens for the map's errors: a basemap that fails is never noticed");
    page.map.fail();
    await page.answerList();
    assert.match(page.panel(), /BEST BASES\s*[1-9]/);
    const set = page.map.calls.filter((c) => c.what === "setStyle");
    assert.equal(set.length, 1, "no plain background was put in the basemap's place");
    assert.deepEqual(set[0].style.layers.map((l) => l.type), ["background"]);
    assert.deepEqual(set[0].style.sources, {});
    assert.equal(set[0].opts?.diff, false);
    assert.equal(page.$("#map-chip").hidden, false);
    assert.match(page.$("#map-chip").textContent, /^map background did not load/);
    // the plain style is in: the airports and the planner's dots are drawn on it
    page.map.styleIn(["background"]);
    await settle();
    assert.deepEqual(page.map.mine(), [...DOTS, ...PLANNER]);
    // a later error (a tile, a glyph) is not the basemap failing again
    page.map.fail(new Error("tile 3/1/2 failed"));
    assert.equal(page.map.calls.filter((c) => c.what === "setStyle").length, 1);
    assert.equal(page.errors.length, 2, "the map's errors still reach the console, as they did with no listener");

    // a style that never answers gets 20 s, once
    const hang = await startPage({ hash: "#chase", list: "ok" });
    assert.match(hang.panel(), /BASE KAAA/, "the board waits for the map");
    assert.equal(hang.$("#map-chip").hidden, true);
    await hang.runTimer(lib?.BASEMAP_WAIT_MS ?? 20_000);
    assert.equal(hang.map.calls.filter((c) => c.what === "setStyle").length, 1);
    assert.equal(hang.$("#map-chip").hidden, false);
    hang.map.styleIn(["background"]);
    await settle();
    assert.deepEqual(hang.map.mine(), [...DOTS, ...BOARD]);
    // a style that is in before the 20 s: the limit running out changes nothing, and nothing is said
    const fine = await startPage({ list: "ok" });
    fine.map.styleIn();
    await settle();
    await fine.runTimer(lib?.BASEMAP_WAIT_MS ?? 20_000);
    assert.equal(fine.map.calls.filter((c) => c.what === "setStyle").length, 0, "a healthy basemap was replaced");
    assert.equal(fine.$("#map-chip").hidden, true);
    // an error after a healthy style is in is not a failed basemap
    fine.map.fail(new Error("tile failed"));
    assert.equal(fine.map.calls.filter((c) => c.what === "setStyle").length, 0);
    assert.equal(fine.$("#map-chip").hidden, true);

    // A phone that put the tab away for a minute early in the load: the page wakes with the 20 s timer overdue,
    // before a style that arrived meanwhile has been read. The wait starts again, and that style is used.
    const WAIT = lib?.BASEMAP_WAIT_MS ?? 20_000;
    const away = await startPage({ hash: "#deploy", list: "ok" });
    away.nowMs += 60_000;
    await away.runTimer(WAIT);
    assert.equal(away.map.calls.filter((c) => c.what === "setStyle").length, 0, "a page that was put away gave the basemap up the moment it woke");
    assert.equal(away.$("#map-chip").hidden, true, "a line about the background on a page that had only been put away");
    assert.equal(away.waiting(WAIT).length, 1, "the wait did not start again");
    away.map.styleIn();
    await settle();
    await away.runTimer(WAIT);
    assert.equal(away.map.calls.filter((c) => c.what === "setStyle").length, 0);
    assert.deepEqual(away.map.mine(), [...DOTS, ...PLANNER]);
    // ... and a style that has still not come one whole wait after waking is given up, as before
    const gone = await startPage({ list: "ok" });
    gone.nowMs += 60_000;
    await gone.runTimer(WAIT);
    await gone.runTimer(WAIT);
    assert.equal(gone.map.calls.filter((c) => c.what === "setStyle").length, 1, "after waking the basemap is waited for without end");
    assert.equal(gone.$("#map-chip").hidden, false);
  },

  async "the basemap line says only what is true: nothing about airports while none is on the map"() {
    // the style request fails while the airport list is still on its way (on weak data the usual order: the list is 1 MB)
    const BASEMAP_LINE = "map background did not load · reload to try again";
    const page = await startPage({ hash: "#chase" });
    page.map.fail();
    await settle();
    const chip = page.$("#map-chip");
    assert.equal(chip.hidden, false, "nothing on screen says the map background did not load");
    assert.deepEqual(page.map.mine(), [], "no airport is on the map: the list is not in");
    assert.equal(chip.textContent, BASEMAP_LINE, "the line says more than is true with no airport on the map (it said \"airports are drawn without it\")");
    assert.doesNotMatch(chip.title, /\bare drawn\b/, "the hover text says the airports are drawn; none is");
    // the list fails: the same line stands beside "The airport list did not load"
    await page.answerList(json("Service Unavailable", 503));
    assert.match(page.panel(), /Fog chase .*The airport list did not load \(HTTP 503\)/);
    assert.equal(chip.textContent, BASEMAP_LINE);
    // the plain style and the list are in: the airports are drawn, and the line still says no more than it did
    page.map.styleIn(["background"]);
    await page.runTimer(5_000);
    await page.answerList();
    assert.deepEqual(page.map.mine(), [...DOTS, ...BOARD]);
    assert.equal(chip.textContent, BASEMAP_LINE);
    for (const d of page.drawn.filter((x) => x.id === "map-chip")) assert.doesNotMatch(d.text, /drawn|airports/i, "at some moment the line spoke of the airports");
    // how to get the background back is in the words on screen (a phone shows no hover text)
    assert.match(chip.textContent, /reload/);
    // the plain background cannot be put in its place: still one line and nothing false, and the tools work
    const blank = await startPage({ hash: "#deploy", list: "ok" });
    blank.map.setStyle = () => { throw new Error("the style could not be set"); };
    blank.map.fail();
    await settle();
    assert.equal(blank.$("#map-chip").hidden, false);
    assert.equal(blank.$("#map-chip").textContent, BASEMAP_LINE);
    assert.match(blank.panel(), /BEST BASES\s*[1-9]/);
    assert.deepEqual(blank.pageErrors, []);
  },

  async "the map's worker script does not load: one line says so, it is started again after 5, 15, 30 s, and the line goes when it answers"() {
    const page = await startPage({ hash: "#deploy", list: "ok" });
    page.map.styleIn();
    await settle();
    const W = page.workers, chip = page.$("#map-chip");
    const styles = (p) => p.map.calls.filter((c) => c.what === "setStyle").length;
    assert.ok((W.on_.error ?? []).length >= 1, "nothing listens for the map's workers: one whose script was cut off leaves the map empty for the whole visit, with nothing said");
    // the script was cut off (a loss of signal while it was on its way): MapLibre says so on its dispatcher, and through the map as well
    W.fail();
    page.map.fail(new Error(WORKER_ERR));
    await settle();
    assert.equal(chip.hidden, false, "nothing on screen says the map did not load");
    assert.equal(chip.textContent, "map did not load · still trying");
    assert.equal(W.starts, 0, "started again at once: a tight loop");
    assert.equal(page.waiting(5_000).length, 1, "no new start is waiting");
    assert.equal(styles(page), 0, "the worker's failure was taken for the basemap's: a good background was thrown away");
    // more workers reporting the same failed start (Safari runs up to three) do not start more waits
    W.fail(); W.fail();
    await settle();
    assert.equal(page.waiting(5_000).length, 1, "one new start at a time");
    assert.equal(page.waiting(15_000).length, 0);
    // 5 s on: started again, and this script does not load either
    await page.runTimer(5_000);
    assert.equal(W.starts, 1, "the workers were not started again");
    assert.equal(chip.hidden, false, "the line came down when new workers were made: their script was not in yet");
    W.fail();
    await settle();
    assert.equal(chip.hidden, false);
    assert.equal(page.waiting(15_000).length, 1, "the second wait is 15 s");
    assert.equal(W.starts, 1);
    // 15 s on: started again, and it fails again. The ping left waiting on the workers before these comes back
    // when they are replaced: it is not these workers answering, and the line stays.
    await page.runTimer(15_000);
    assert.equal(W.starts, 2);
    assert.equal(chip.hidden, false, "a ping left over from workers since replaced took the line down");
    W.fail();
    await settle();
    assert.equal(page.waiting(30_000).length, 1, "the third wait is 30 s");
    // 30 s on: started a third time, and this script loads. The line is up while it is on its way and comes
    // down when the workers answer.
    await page.runTimer(30_000);
    assert.equal(W.starts, 3);
    assert.equal(chip.hidden, false, "the line came down before the new workers had answered");
    W.loaded();
    await settle();
    assert.equal(chip.hidden, true, "the line stayed up after the workers answered");
    assert.equal(page.waiting(5_000).length + page.waiting(15_000).length + page.waiting(30_000).length + page.waiting(60_000).length, 0, "a new start is still waiting with the workers running");
    assert.match(page.panel(), /BEST BASES\s*[1-9]/, "the tools do not need the map's worker");
    assert.equal(styles(page), 0);
    assert.deepEqual(page.pageErrors, []);

    // an "error" from workers that answer is not a failed start: nothing is said and nothing is started again
    const runs = await startPage({ list: "ok" });
    runs.map.styleIn();
    for (const fn of runs.workers.on_.error ?? []) fn({ type: "error", error: new Error("something threw inside a running worker") });
    await settle();
    assert.equal(runs.$("#map-chip").hidden, true, "workers that answer were said not to have loaded");
    assert.equal(runs.waiting(5_000).length, 0);
    assert.equal(runs.workers.starts, 0);

    // the worker fails before the basemap's style is in: the basemap is not given up for it; when the style
    // then fails too there is still one line, the larger loss, and the other is said once the workers answer
    const both = await startPage({ list: "ok" });
    both.workers.fail();
    both.map.fail(new Error(WORKER_ERR));
    await settle();
    assert.equal(styles(both), 0, "the worker's failure was taken for the basemap's before the style was in");
    assert.equal(both.$("#map-chip").textContent, "map did not load · still trying");
    both.map.fail();
    assert.equal(styles(both), 1);
    assert.equal(both.$("#map-chip").textContent, "map did not load · still trying");
    await both.runTimer(5_000);
    assert.equal(both.workers.starts, 1);
    assert.equal(both.$("#map-chip").textContent, "map did not load · still trying");
    both.workers.loaded();
    await settle();
    assert.equal(both.$("#map-chip").hidden, false);
    assert.equal(both.$("#map-chip").textContent, "map background did not load · reload to try again");

    // The airport list and the panel that waits for it first (the pilot needs them more, and they share the
    // link), and not while the page is hidden (the map takes its style back on a frame, and a hidden page
    // draws none).
    let planArrives;
    const held = await startPage({ hash: "#deploy", answers: { "/api/deploy": () => new Promise((res) => { planArrives = () => res(json(DEPLOY)); }) } });
    held.map.styleIn();
    held.workers.fail();
    await settle();
    await held.runTimer(5_000);
    assert.equal(held.workers.starts, 0, "the workers were started again while the airport list was still on its way");
    await held.answerList();
    assert.doesNotMatch(held.panel(), /BEST BASES/);
    assert.equal(held.workers.starts, 0, "the workers were started again while the planner the list was for was still on its way");
    held.document.hidden = true;   // the page is put away before the plan arrives
    planArrives();
    await settle();
    assert.match(held.panel(), /BEST BASES\s*[1-9]/);
    assert.equal(held.workers.starts, 0, "the workers were started again while the page was hidden");
    held.document.hidden = false;
    await held.fireDoc("visibilitychange");
    assert.equal(held.workers.starts, 1);
    held.workers.loaded();
    await settle();
    assert.equal(held.$("#map-chip").hidden, true);

    // After a restart MapLibre rebuilds its style, and until its next frame the map takes nothing ("Style is
    // not done loading."). A list that arrives in that gap is drawn when the style is back.
    const gap = await startPage({ hash: "#deploy" });
    gap.map.styleIn();
    gap.map.ready = false; gap.map.order = [];
    await gap.answerList();
    assert.match(gap.panel(), /BEST BASES\s*[1-9]/, "the planner did not open because the map could not take the airports");
    gap.map.styleIn();
    await settle();
    assert.deepEqual(gap.map.mine(), [...DOTS, ...PLANNER], "the airports were never drawn after the map rebuilt its style");
    assert.equal(gap.map.features("airports"), 3);
  },

  async "new workers are waited for as long as their script takes: the line is up meanwhile and comes down when they answer"() {
    // The stand-in's new workers used to answer the moment they were made, so a main.ts whose wait for them was
    // cut to MapLibre's own 500 ms passed every case here. In a browser that copy leaves the line up for good
    // whenever the worker script takes over half a second, and 154 KB on weak data always does.
    const page = await startPage({ hash: "#deploy", list: "ok" });
    page.map.styleIn();
    await settle();
    const W = page.workers, chip = page.$("#map-chip");
    W.fail();
    await settle();
    assert.equal(chip.textContent, "map did not load · still trying");
    await page.runTimer(5_000);
    assert.equal(W.starts, 1);
    // new workers are made, and their script is on its way: nothing has answered
    await settle(); await settle();
    assert.equal(chip.hidden, false, "the line came down before the new workers had answered");
    assert.ok(W.waiting.length >= 1, "nothing waits for the new workers' answer: the page gave up on them at once (a ping with MapLibre's own limit ends after 500 ms)");
    W.loaded();
    await settle();
    assert.equal(chip.hidden, true, "the workers answered and the line still says the map did not load");
    assert.equal(W.starts, 1, "workers that answer were started again");
    assert.equal(page.waiting(5_000).length + page.waiting(15_000).length + page.waiting(30_000).length + page.waiting(60_000).length, 0, "a new start is still waiting with the workers running");
    assert.deepEqual([page.errors.length, page.pageErrors], [1, []], "only the worker's own failure is on the console");

    // Workers that were only slow (one reported an error and none answered within the 500 ms the page gives them
    // then): nobody replaces them. At the end of the wait they answer, nothing is started, and the line comes down.
    const slow = await startPage({ hash: "#deploy", list: "ok" });
    slow.map.styleIn();
    await settle();
    slow.workers.fail();
    await settle();
    assert.equal(slow.$("#map-chip").hidden, false);
    slow.workers.loaded();
    await settle();
    await slow.runTimer(5_000);
    assert.equal(slow.workers.starts, 0, "workers that answer were started again");
    assert.equal(slow.$("#map-chip").hidden, true, "the workers answer at the end of the wait and the line still says the map did not load");
  },

  async "workers started again from outside the page's own wait: the line comes down when they answer, not before, and not when they are thrown away"() {
    // Measured 2026-11-28: the worker script cut twice and the page in its 15 s wait; the pilot looks away and
    // back at 8 s, MapLibre's own check (watchWorkers) replaces the silent workers at once and the map draws at
    // 8.7 s. "map did not load · still trying" stood over that map until 21.5 s, when the page's wait ran out.
    const start = async (lateCreate = false) => {
      const page = await startPage({ hash: "#deploy", list: "ok" });
      page.map.styleIn();
      await settle();
      page.workers.lateCreate = lateCreate;
      page.workers.fail();
      await settle();
      await page.runTimer(5_000);   // the page's own first new start
      page.workers.fail();          // that script was cut as well
      await settle();
      assert.equal(page.workers.starts, 1);
      assert.equal(page.waiting(15_000).length, 1, "the page is not in its 15 s wait");
      assert.equal(page.$("#map-chip").textContent, "map did not load · still trying");
      return page;
    };
    const lines = (p) => p.drawn.filter((d) => d.id === "map-chip").map((d) => d.text).filter((t, i, a) => t !== a[i - 1]);
    const page = await start();
    const W = page.workers, chip = page.$("#map-chip");
    await W.ensureWorkers();        // the page is looked at again: MapLibre replaces the workers itself
    await settle();
    assert.equal(W.starts, 2);
    assert.equal(chip.hidden, false, "the line came down when the new workers were made: their script was not in yet");
    W.loaded();                     // their script is in: they answer, and the map draws
    await settle();
    assert.equal(chip.hidden, true, "the workers answer and the map is drawn, and the line still says \"map did not load · still trying\"");
    // the page's own wait runs out: the workers answer, so nothing is started and nothing is written on the line
    const written = page.drawn.filter((d) => d.id === "map-chip").length;
    await page.runTimer(15_000);
    assert.equal(W.starts, 2, "workers that answer were started again");
    assert.equal(chip.hidden, true);
    assert.equal(page.drawn.filter((d) => d.id === "map-chip").length, written, "the line was written again with nothing to say");
    assert.deepEqual(lines(page), ["map did not load · still trying", ""], "the line went up or down more than once");
    assert.equal(page.waiting(5_000).length + page.waiting(15_000).length + page.waiting(30_000).length + page.waiting(60_000).length, 0, "a new start is still waiting with the workers running");

    // The workers MapLibre started fail too. The page is still in its wait, so their "error" starts no second
    // wait. When the page's own start throws them away, the ping that waited on them comes back true ("an error
    // is still an answer"): nothing has answered, and the line stays until the workers made last have.
    for (const late of [false, true]) {
      const b = await start(late);
      await b.workers.ensureWorkers();
      await settle();
      b.workers.fail();
      await settle();
      assert.equal(b.waiting(5_000).length + b.waiting(30_000).length, 0, "a second wait was started beside the one that is running");
      await b.runTimer(15_000);
      assert.equal(b.workers.starts, 3);
      assert.deepEqual(lines(b), ["map did not load · still trying"], `workers thrown away unanswered took the line down${late ? " (the new workers were announced after the old ping came back)" : ""}`);
      // looked away and back twice more while that script is on its way: each set is thrown away unanswered
      b.workers.fail();
      await settle();
      await b.workers.ensureWorkers(); await settle();
      await b.workers.ensureWorkers(); await settle();
      assert.equal(b.workers.starts, 5);
      assert.deepEqual(lines(b), ["map did not load · still trying"], "workers thrown away unanswered took the line down");
      b.workers.loaded();
      await settle();
      assert.equal(b.$("#map-chip").hidden, true, "the line stayed up after the workers made last had answered");
      assert.deepEqual(b.pageErrors, []);
    }

    // No line is up (a healthy visit; a phone killed the workers while the page was put away, and MapLibre
    // replaces them): nothing is asked of the new workers and nothing is said.
    const fine = await startPage({ hash: "#deploy", list: "ok" });
    fine.map.styleIn();
    await settle();
    assert.equal(fine.workers.pings, 0, "a healthy load pinged the workers");
    fine.workers.alive = false;
    await fine.workers.ensureWorkers();
    await settle();
    assert.equal(fine.workers.starts, 1);
    fine.workers.loaded();
    await settle();
    assert.equal(fine.workers.pings, 0, "new workers were pinged with no line up");
    assert.deepEqual(lines(fine), [], "something was written on the map's line with nothing wrong");
    assert.deepEqual([page.pageErrors, fine.pageErrors, fine.errors], [[], [], []]);
  },

  async "what is asked of the map in the frame in which it rebuilds its style is drawn when the style is back"() {
    // Measured 2026-11-28 with the board open: the style rebuilt the way MapLibre rebuilds it after its workers
    // were started again, and a filter changed in that same frame. The map kept the old set until the panel's
    // next redraw (38 airports in the dots' filter; the same change with no rebuild gave 39).
    const page = await startPage({ hash: "#chase", list: "ok" });
    page.map.styleIn();
    await settle();
    assert.deepEqual(page.map.mine(), [...DOTS, ...BOARD]);
    assert.match(JSON.stringify(page.map.filters.glow), /"KBBB"/, "the board's airports are not in the dots' filter");
    const handlers = page.map.layerOn.length;
    const back = page.map.rebuild();
    page.api.chasePrefs.minLen = 9000;   // no runway in the list is that long: the board's set is now the base alone
    await page.api.openChase();
    await settle();
    assert.deepEqual(page.map.threw, [], "the map was handed something while it held no style");
    assert.match(JSON.stringify(page.map.filters.glow), /"KBBB"/);
    back();
    await settle();
    assert.doesNotMatch(JSON.stringify(page.map.filters.glow), /"KBBB"/, "the map kept the set it had before the rebuild: what was asked in that frame was never drawn");
    assert.match(JSON.stringify(page.map.filters.glow), /"KAAA"/);
    assert.deepEqual(page.map.mine(), [...DOTS, ...BOARD], "a layer was added a second time");
    assert.equal(page.map.layerOn.length, handlers, "a click or hover handler went on a second time");
    assert.deepEqual([page.errors, page.pageErrors], [[], []]);

    // The other three kinds, each asked for in such a frame: the planner, the NOW dots and the marker of an
    // airport page. All are on the map when the style is back, in the order they were asked for.
    const b = await startPage({ list: "ok" });
    b.map.styleIn();
    await settle();
    const backB = b.map.rebuild();
    await b.tap("#deploy-btn");
    await b.tick("#now-mode");
    assert.match(b.panel(), /BEST BASES\s*[1-9]/, "the planner waits for the map");
    assert.deepEqual([b.map.threw, b.pageErrors], [[], []], "the map was handed something while it held no style");
    backB();
    await settle();
    assert.deepEqual(b.map.mine(), [...DOTS, ...PLANNER, "now-glow", "now-core"], "a planner and a NOW tick asked for while the map rebuilt its style were never drawn");
    assert.ok(b.map.features("deploy-src") >= 2);
    const c = await startPage({ list: "ok" });
    c.map.styleIn();
    await settle();
    const backC = c.map.rebuild();
    await c.type("brav");
    c.$("#search-results").fire("click", { target: { closest: () => ({ dataset: { icao: "KBBB" } }) } });
    await settle();
    assert.match(c.panel(), /KBBB .*Bravo Field/);
    backC();
    await settle();
    assert.deepEqual(c.map.mine(), [...DOTS, "sel-ring", "sel-dot"], "the marker of an airport opened while the map rebuilt its style was never drawn");
    assert.equal(c.map.features("selsrc"), 1);

    // One that fails to draw does not keep the next off the map, and is on the console.
    const d = await startPage({ list: "ok" });
    d.map.styleIn();
    await settle();
    const backD = d.map.rebuild();
    await d.tap("#deploy-btn");
    await d.tick("#now-mode");
    const addSource = d.map.addSource.bind(d.map);
    d.map.addSource = (id, spec) => { if (id.startsWith("deploy")) throw new Error("the map refused the planner's dots"); return addSource(id, spec); };
    backD();
    await settle();
    assert.deepEqual(d.map.mine(), [...DOTS, "now-glow", "now-core"], "the planner failed to draw and took the NOW dots with it");
    assert.equal(d.errors.length, 1, "the failure is not on the console");
    assert.deepEqual(d.pageErrors, []);

    // The workers are started again a second time before the first rebuild has drawn: the style comes back
    // and is rebuilt again at once, so the map still holds no layer. What waits is kept for the frame after.
    const e = await startPage({ list: "ok" });
    e.map.styleIn();
    await settle();
    const backE = e.map.rebuild();
    await e.tap("#chase-btn");
    assert.match(e.panel(), /BASE KAAA/);
    e.map.fire("style.load");   // ... and no layer is in
    await settle();
    assert.deepEqual([e.map.threw, e.pageErrors], [[], []]);
    backE();
    await settle();
    assert.deepEqual(e.map.mine(), [...DOTS, ...BOARD], "a board asked for across two rebuilds in a row was never drawn");
    assert.equal(e.map.features("chase-src"), 2);
    assert.deepEqual([b.errors, c.errors, e.errors, c.pageErrors], [[], [], [], []]);
  },

  async "the words about the airport list follow its state in the waiting panel, the search box and the NOW chip"() {
    // Measured 2026-11-28 on a slow link that dropped once: "The airport list did not load (no connection). Still
    // trying: this opens by itself when the list is in." stood for 66 s, the last 41 s of them while the next
    // read was arriving. Nothing in it was untrue, and it read as stuck.
    const CSV = gunzipSync(readFileSync(new URL("./fixtures/metars.cache-2026-11-24T2224Z.csv.gz", import.meta.url))).toString("utf8");
    const withKsmp = { ...AIRPORTS, airports: [...AIRPORTS.airports, airport("KSMP", "Stampede Pass", 47.28, -121.34)] };
    const page = await startPage({ hash: "#rankings", now: Date.parse("2026-11-24T22:26:00Z"), answers: { "/api/now": () => json(CSV), "/data/chase.json": () => json("not found", 404) } });
    page.map.styleIn();
    await page.type("brav");
    await page.tick("#now-mode");
    const OPENS = " This opens by itself when the list is in.";
    // the three places, and whether a request for the list is on its way
    const said = () => ({
      panel: page.$("#panel-content").querySelector("#list-wait")?.textContent ?? null,
      search: page.$("#search-results").hidden ? null : page.$("#search-results").textContent,
      chip: page.$("#now-chip").hidden ? null : page.$("#now-chip").textContent,
      reading: page.held.length,
    });
    const all = (panel, other, reading) => ({ panel, search: other, chip: other, reading });
    // 1. the first read is on its way
    assert.deepEqual(said(), all("Loading the airport list…", "Loading the airport list…", 1));
    // 2. it failed: the page waits 5 s to ask again, and says so
    await page.answerList(json("Service Unavailable", 503));
    assert.deepEqual(said(), all("The airport list did not load (HTTP 503). Still trying: this opens by itself when the list is in.", "The airport list did not load (HTTP 503). Still trying.", 0));
    assert.equal(page.waiting(5_000).length, 1);
    // 3. the next read is on its way: a load in progress, with what the last try came to
    await page.runTimer(5_000);
    assert.deepEqual(said(), all(`Loading the airport list… (the last try failed: HTTP 503).${OPENS}`, "Loading the airport list… (the last try failed: HTTP 503)", 1),
      "a read is arriving and the lines still say the list did not load");
    assert.equal(page.$("#now-chip").classList.contains("wait"), true, "the chip is not marked as one that may wrap while it carries those words");
    assert.match(page.$("#panel-content").innerHTML, /id="list-wait"[^>]*color:#ffb347/, "the line lost its colour: the last try failed, and the list is still not in");
    // a panel asked for while that read is on its way waits under the same words
    await page.tap("#deploy-btn");
    assert.equal(page.listAsked(), 2, "a second request beside the one on its way");
    assert.match(page.panel(), /^Deploy planner Loading the airport list… \(the last try failed: HTTP 503\)\. This opens by itself when the list is in\.$/);
    // 4. that read fails too: back to the other words, with the new reason
    await page.answerList({ network: true });
    assert.deepEqual(said(), all("The airport list did not load (no connection). Still trying: this opens by itself when the list is in.", "The airport list did not load (no connection). Still trying.", 0),
      "a read that failed is still said to be on its way");
    // 5. a read the pilot starts (a tap; the link coming back does the same) changes the words at once
    await page.tap("#rankings-btn");
    assert.deepEqual(said(), all(`Loading the airport list… (the last try failed: no connection).${OPENS}`, "Loading the airport list… (the last try failed: no connection)", 1));
    await page.answerList(json('{"airports": [ {"icao": "KAA'));
    assert.deepEqual(said(), all("The airport list did not load (the answer could not be read). Still trying: this opens by itself when the list is in.", "The airport list did not load (the answer could not be read). Still trying.", 0));
    await page.fireWin("online");
    assert.deepEqual(said(), all(`Loading the airport list… (the last try failed: the answer could not be read).${OPENS}`, "Loading the airport list… (the last try failed: the answer could not be read)", 1));
    // 6. the list is in: the panel opens, the search runs, the chip counts
    await page.answerList(json(withKsmp));
    assert.match(page.panel(), /· 4 airports analyzed/);
    assert.equal(said().panel, null, "a waiting line is still up with the list in");
    assert.match(page.$("#search-results").innerHTML, /class="search-row[^"]*" data-icao="KBBB"/);
    assert.match(page.$("#now-chip").textContent, /^1 below CAT I · read /);
    assert.equal(page.$("#now-chip").classList.contains("wait"), false);
    // four reads in all (the first, the page's own second try, the tap's, the link's): saying so asked for nothing
    assert.equal(page.listAsked(), 4);
    noFalseLine(page, "a list that failed three times");
    assert.deepEqual([page.errors, page.pageErrors], [[], []]);

    // One line that fails to update when a new read starts does not throw into the tap that asked for it, and
    // the read goes on: the planner opens when the list comes.
    const odd = await startPage();
    await odd.tap("#deploy-btn");
    await odd.answerList(json("Service Unavailable", 503));
    odd.$("#search-results").hidden = false;
    odd.$("#search-results").querySelector = () => { throw new Error("the search box broke"); };
    await odd.tap("#deploy-btn");
    assert.equal(odd.listAsked(), 2, "the tap did not start a new read");
    assert.deepEqual(odd.pageErrors, [], "a line that failed to update threw into the tap that asked for the list");
    assert.equal(odd.errors.length, 1, "the failure is not on the console");
    assert.match(odd.panel(), /^Deploy planner Loading the airport list… \(the last try failed: HTTP 503\)/);
    await odd.answerList();
    assert.match(odd.panel(), /BEST BASES\s*[1-9]/, "a line that failed to update kept the planner from opening");
  },

  async "an airport page that does not load takes down the waiting line it replaced; a board on screen stays; a failed read does not write over another panel"() {
    // DEPLOY waits for the list; the list arrives and the plan is still on its way; an airport is picked and its page data fails
    const pick = async (p, icao) => { p.$("#search-results").fire("click", { target: { closest: () => ({ dataset: { icao } }) } }); await settle(); };
    const page = await startPage({ answers: { "/api/deploy": () => new Promise(() => {}) } });
    await page.tap("#deploy-btn");
    await page.answerList();
    assert.match(page.panel(), /Deploy planner/);
    // the list is in: what is awaited now is the planner's own data, and the line says so
    assert.equal(page.$("#panel-content").querySelector("#list-wait")?.textContent, "Loading…", "the line still says it waits for the airport list, which is in");
    // an address that names no airport takes nothing over, and leaves the planner's line alone
    page.api.openAirport("ZZZZ");
    await settle();
    assert.match(page.panel(), /Deploy planner/, "the planner's waiting line was taken down for an airport that does not exist");
    await pick(page, "KCCC");   // no page data for KCCC here: 404
    assert.match(page.$("#flash")?.textContent ?? "", /KCCC could not be opened/);
    assert.equal(page.panel(), "(hidden)", "\"Deploy planner / Loading…\" stays up with nothing loading: the planner gave up when the airport was asked for");
    // a board on screen is not a waiting line: it stays, as the flash says
    const board = await startPage({ hash: "#chase", list: "ok" });
    assert.match(board.panel(), /BASE KAAA/);
    await pick(board, "KCCC");
    assert.match(board.$("#flash")?.textContent ?? "", /KCCC could not be opened.*What was on screen is still running/);
    assert.match(board.panel(), /BASE KAAA/, "the board on screen went when an airport page did not load");
    // Methodology opened over a panel that waits for the list: a read that then fails does not draw the waiting panel over it
    const meth = await startPage();
    await meth.tap("#deploy-btn");
    meth.api.openMethodology();
    await meth.answerList(json("Service Unavailable", 503));
    assert.match(meth.panel(), /^Methodology/, "a failed read drew the waiting panel over the panel opened since");
    await meth.runTimer(5_000);
    await meth.answerList();
    assert.match(meth.panel(), /^Methodology/, "the planner opened over the panel opened since");
    assert.deepEqual([page.pageErrors, board.pageErrors, meth.pageErrors], [[], [], []]);
  },

  async "a failed list is asked for again at once when the link is back, the page is looked at again or the search box is entered"() {
    const page = await startPage({ hash: "#chase" });
    await page.answerList(json("Service Unavailable", 503));
    assert.equal(page.waiting(5_000).length, 1);
    await page.fireWin("online");
    assert.equal(page.listAsked(), 2, "the link came back and the list was not asked for (the page's own next try can be a minute off)");
    assert.equal(page.waiting(5_000).length, 0, "the waiting try was left to fire as well");
    // all three at once while that request is on its way: still one request
    await page.fireWin("online"); await page.fireDoc("visibilitychange"); page.$("#search-input").fire("focus");
    await settle();
    assert.equal(page.listAsked(), 2, "one request at a time");
    await page.answerList({ network: true });
    assert.match(page.panel(), /did not load \(no connection\)/);
    assert.equal(page.waiting(5_000).length, 1, "a try the link started moved the page's own next try further off");
    page.$("#search-input").fire("focus");
    await settle();
    assert.equal(page.listAsked(), 3, "the search box was entered and the list was not asked for");
    await page.answerList(json("Service Unavailable", 503));
    // hidden: nothing; looked at again: asked for
    page.document.hidden = true;
    await page.fireDoc("visibilitychange");
    assert.equal(page.listAsked(), 3, "asked for as the page was hidden");
    page.document.hidden = false;
    await page.fireDoc("visibilitychange");
    assert.equal(page.listAsked(), 4, "the page was looked at again and the list was not asked for");
    await page.answerList();
    assert.match(page.panel(), /BASE KAAA/);
    noFalseLine(page, "a list that failed three times");
    // with the list in, or with a first read still on its way, none of them asks for anything
    await page.fireWin("online"); await page.fireDoc("visibilitychange"); page.$("#search-input").fire("focus");
    await settle();
    assert.equal(page.listAsked(), 4, "the list was asked for again after it was in");
    const fresh = await startPage();
    await fresh.fireWin("online"); await fresh.fireDoc("visibilitychange"); fresh.$("#search-input").fire("focus");
    await settle();
    assert.equal(fresh.listAsked(), 1, "a second request beside the first read");
    assert.deepEqual([page.pageErrors, fresh.pageErrors], [[], []]);
  },

  async "a healthy load: the same layers in the same order, each file asked for once"() {
    for (const [hash, extra, title] of [["#deploy", PLANNER, /BEST BASES\s*[1-9]/], ["#chase", BOARD, /BASE KAAA/], ["", [], null]]) {
      const page = await startPage({ hash, list: "ok" });
      page.map.styleIn();
      await settle();
      page.map.allLoaded();
      await settle();
      assert.deepEqual(page.map.mine(), [...DOTS, ...extra], `layers at ${hash || "no address"}`);
      if (title) assert.match(page.panel(), title); else assert.equal(page.panel(), "(hidden)");
      assert.equal(page.listAsked(), 1);
      assert.equal(page.count("/data/chase.json"), 1, "chase.json (the LED tick and the panel share one request)");
      assert.equal(page.$("#map-chip").hidden, true, "a line about the map background on a healthy load");
      noFalseLine(page, `a healthy load at ${hash || "no address"}`);
      assert.deepEqual(page.map.threw, []);
      assert.deepEqual(page.errors, []);
      // "style.load" comes again when MapLibre rebuilds the style it has (a restored WebGL context): nothing is added twice
      const handlers = page.map.layerOn.length;
      page.map.fire("style.load");
      await settle();
      assert.deepEqual(page.map.mine(), [...DOTS, ...extra], "the layers were added a second time");
      assert.equal(page.map.layerOn.length, handlers, "the dots' click and hover handlers went on a second time");
    }
    // the LED tick saved on: its rings go on once the dots are there, above everything
    const led = await startPage({ hash: "#deploy", list: "ok", led: true,
      answers: { "/data/chase.json": () => json({ ...CHASE, led: { cycle: "2026-10-29", airports: [{ id: "KBBB", name: "BRAVO", st: "OR", lat: 44.6, lon: -121.6, ends: [{ e: "34", als: "MALSR" }] }] } }) } });
    led.map.styleIn();
    await settle();
    assert.deepEqual(led.map.mine().slice(-2), ["led-ring-case", "led-ring"], "the LED rings (tick saved on) are not on the map at its style, above the planner's dots");
    assert.deepEqual(led.map.mine().slice(0, DOTS.length), DOTS);
    assert.deepEqual(led.errors, []);
  },

  // ===== DEPLOY and the list of chase airports (/data/chase.json) =====
  // Found by the live check of a2b93a73 (2026-11-28): one failed request for
  // chase.json left an open planner at "BEST BASES 0 … Open DEPLOY again to
  // retry" for as long as the pilot waited. Its plan was asked for again, the
  // list never; on a phone the open panel covers the DEPLOY button.
  async "DEPLOY with the list of chase airports failed: the planner asks again at its tick and shows its bases with no tap"() {
    for (const [kind, bad] of [["HTTP 503", json("Service Unavailable", 503)], ["no connection", { network: true }], ["a body with no airports", json({ meta: {}, airports: {} })]]) {
      let n = 0;
      // the map's style first and then the list, as in a browser: the LED tick's start and the planner then
      // share the one request (asked for twice, the second one would come back and hide the failure)
      const page = await startPage({ hash: "#deploy", answers: { "/data/chase.json": () => (++n === 1 ? bad : json(CHASE)) } });
      page.map.styleIn();
      await settle();
      await page.answerList();
      const c0 = page.count("/data/chase.json");
      assert.ok(c0 >= 1, `${kind}: the list of chase airports was not asked for`);
      assert.match(page.panel(), /Deploy planner .*BEST BASES\s*0\b/, `${kind}: the planner is not on screen`);
      const stuck = page.panel(); // its words are held to the line's promise below, after what the page did
      assert.equal(page.map.features("deploy-src"), 0);
      // nothing more until the tick the line quotes
      await settle();
      assert.equal(page.count("/data/chase.json"), c0, `${kind}: asked for again before the tick`);
      const drawn = page.htmlSets["panel-content"];
      const moves = () => page.map.calls.filter((c) => c.what === "fitBounds" || c.what === "flyTo").length;
      const moved = moves();
      await page.runEvery(30_000);
      assert.equal(page.count("/data/chase.json"), c0 + 1, `${kind}: the planner's 30 s tick did not ask for the list of chase airports again`);
      assert.match(page.panel(), /BEST BASES\s*[1-9]/, `${kind}: the list came and the planner did not show its bases by itself`);
      assert.match(page.panel(), /deploy-by times from your base KAAA/);
      assert.doesNotMatch(page.panel(), /did not load|keeps trying/);
      assert.ok(page.map.features("deploy-src") > 0, `${kind}: the bases are not on the map`);
      assert.equal(page.htmlSets["panel-content"], drawn + 1, `${kind}: the planner was drawn ${page.htmlSets["panel-content"] - drawn} times when the list came`);
      // a redraw the pilot did not ask for leaves the map where it is, as when a plan that failed comes in
      assert.equal(moves(), moved, `${kind}: the map was moved under the pilot when the list came`);
      assert.equal(page.location.hash, "#deploy");
      // with the list in, the tick asks for nothing and draws nothing
      for (let i = 0; i < 3; i++) await page.runEvery(30_000);
      assert.equal(page.count("/data/chase.json"), c0 + 1, `${kind}: asked for again after it was in`);
      assert.equal(page.htmlSets["panel-content"], drawn + 1, `${kind}: drawn again by a tick with nothing new`);
      // what the planner said while it waited: what is missing, and the tick it was kept to above
      assert.match(stuck, new RegExp(DEPLOY_NO_CHASE_LIST.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")), `${kind}: the planner does not say what is missing and what it does about it`);
      assert.deepEqual([page.pageErrors, page.errors], [[], []]);
    }
    // a cruise speed half typed when the list comes is not thrown away (as with any redraw the pilot did not ask
    // for); the next tick draws the bases
    let t = 0;
    const typing = await startPage({ hash: "#deploy", list: "ok", answers: { "/data/chase.json": () => (++t === 1 ? json("Service Unavailable", 503) : json(CHASE)) } });
    const t0 = typing.count("/data/chase.json");
    typing.document.activeElement = Object.assign(new El("deploy-speed"), { value: "2" });
    await typing.runEvery(30_000);
    assert.equal(typing.count("/data/chase.json"), t0 + 1);
    assert.match(typing.panel(), /BEST BASES\s*0\b/, "the planner was drawn again under a half-typed cruise speed");
    typing.document.activeElement = null;
    await typing.runEvery(30_000);
    assert.match(typing.panel(), /BEST BASES\s*[1-9]/, "the tick after the typing did not draw the bases");
    assert.equal(typing.count("/data/chase.json"), t0 + 1);
    assert.deepEqual([typing.pageErrors, typing.errors], [[], []]);
  },

  async "the planner's retry of the list of chase airports: one request at a time, shared with CHASE, and nothing while the list is in or the planner is closed"() {
    // a healthy load: ticks, the link coming back and the page looked at again ask for nothing and draw nothing
    const ok = await startPage({ hash: "#deploy", list: "ok" });
    ok.map.styleIn();
    await settle();
    const okDrawn = ok.htmlSets["panel-content"];
    for (let i = 0; i < 3; i++) await ok.runEvery(30_000);
    await ok.fireWin("online"); await ok.fireDoc("visibilitychange");
    assert.deepEqual([ok.count("/data/chase.json"), ok.count("/api/deploy")], [1, 1], "a healthy planner asked for a file again");
    assert.equal(ok.htmlSets["panel-content"], okDrawn, "a healthy planner was drawn again");

    // a list that keeps failing: one request per tick, never two at once
    const down = await startPage({ hash: "#deploy", list: "ok", answers: { "/data/chase.json": () => json("Service Unavailable", 503) } });
    const d0 = down.count("/data/chase.json");
    for (let i = 1; i <= 5; i++) {
      await down.runEvery(30_000);
      assert.equal(down.count("/data/chase.json"), d0 + i, `tick ${i}: not one request`);
    }
    assert.match(down.panel(), /The list of chase airports did not load/);

    // closed: the planner's tick is gone, and nothing it set up asks for the list
    await down.tap("#close");
    assert.equal(down.panel(), "(hidden)");
    for (let i = 0; i < 3; i++) await down.runEvery(30_000);
    await down.fireWin("online"); await down.fireDoc("visibilitychange");
    assert.equal(down.count("/data/chase.json"), d0 + 5, "the list was asked for with the planner closed");

    // a request on its way: the tick, the link coming back and the page looked at again do not make a second one
    let k = 0, release = null;
    const slow = await startPage({ hash: "#deploy", list: "ok", answers: { "/data/chase.json": () => (++k === 1 ? json("Service Unavailable", 503) : new Promise((r) => { release = r; })) } });
    const s0 = slow.count("/data/chase.json");
    await slow.runEvery(30_000);
    assert.equal(slow.count("/data/chase.json"), s0 + 1);
    await slow.runEvery(30_000); await slow.fireWin("online"); await slow.fireDoc("visibilitychange"); await slow.runEvery(30_000);
    assert.equal(slow.count("/data/chase.json"), s0 + 1, "a second request beside the one on its way");
    release(json(CHASE));
    await settle();
    assert.match(slow.panel(), /BEST BASES\s*[1-9]/, "the answer that was on its way did not draw the bases");

    // the planner's tick asks, CHASE is tapped while that request is on its way: the board's reads share it
    let j = 0, give = null;
    const tochase = await startPage({ hash: "#deploy", list: "ok", answers: { "/data/chase.json": () => (++j === 1 ? json("Service Unavailable", 503) : new Promise((r) => { give = r; })) } });
    const t0 = tochase.count("/data/chase.json");
    await tochase.runEvery(30_000);
    assert.equal(tochase.count("/data/chase.json"), t0 + 1);
    await tochase.tap("#chase-btn");
    await tochase.runEvery(30_000); await tochase.fireWin("online");
    assert.equal(tochase.count("/data/chase.json"), t0 + 1, "the board made a second request beside the planner's");
    give(json(CHASE));
    await settle();
    assert.match(tochase.panel(), /^Fog chase launch board for EFVS testing — 3 US airports/, "the board did not open with the list");
    assert.doesNotMatch(tochase.panel(), /Deploy planner/);

    // the other way round: the board opened on a failed request and its first read asked again; DEPLOY is
    // tapped while that request is on its way
    let m = 0, out = null;
    const both = await startPage({ hash: "#chase", list: "ok", answers: { "/data/chase.json": () => (++m === 1 ? json("Service Unavailable", 503) : new Promise((r) => { out = r; })) } });
    assert.match(both.panel(), /CHASE AIRPORT LIST DID NOT LOAD/);
    const b0 = both.count("/data/chase.json");
    assert.ok(out, "the board's read has not asked for the list again");
    await both.tap("#deploy-btn");
    await both.runEvery(30_000); await both.fireWin("online"); await both.fireDoc("visibilitychange");
    assert.equal(both.count("/data/chase.json"), b0, "the planner made a second request beside the board's");
    out(json(CHASE));
    await settle();
    assert.match(both.panel(), /Deploy planner .*BEST BASES\s*[1-9]/, "the planner did not open with its bases");
    for (const p of [down, slow, tochase, both]) assert.deepEqual([p.pageErrors, p.errors], [[], []]);
  },

  async "the note under the CHASE board names no source and no country while the list of chase airports is missing"() {
    // Found on the live site 2026-11-29: with /data/chase.json failed the note read "Infrastructure: FAA NASR + CIFP
    // LPV; minima heights are tier proxies, not chart DAs. US airports only — curated Canadian fields arrive in a
    // later build." (no date) under the banner saying the list did not load, while the list held 37 Canadian fields.
    const note = (p) => /ETE is great-circle still-air[^¦]*/.exec(p.panel())?.[0].trim();
    const ETE = "ETE is great-circle still-air — no winds, no climb/descent.";
    const SRC = "Infrastructure: FAA NASR 2026-10-29 + CIFP LPV; minima heights are tier proxies, not chart DAs.";
    // 2026-11-30: not "hand-picked … from CFS/CAP chart research" — the airports were chosen by a fog-hours rule and
    // AI agents did the research without the approach charts (the LPV end is mostly inferred)
    const CA = "Canadian fields are a curated set chosen by fog hours: lights, RVR and approach type researched by AI agents, mainly from the Canada Flight Supplement and NAV CANADA's LPV map and ILS list (which end has LPV is mostly inferred); runway lengths from OurAirports — not authoritative data.";
    const US = "This list has US airports only.";
    // a list with one curated Canadian field (the build's meta.ca counts them)
    const WITH_CA = { ...CHASE, meta: { ...CHASE.meta, ca: 1 }, airports: { ...CHASE.airports, CYXX: [{ ...END("07"), cur: 1 }] } };
    let m = 0, out = null;
    const page = await startPage({ hash: "#chase", list: "ok", answers: { "/data/chase.json": () => (++m === 1 ? json("Service Unavailable", 503) : new Promise((r) => { out = r; })) } });
    assert.match(page.panel(), /CHASE AIRPORT LIST DID NOT LOAD/);
    assert.equal(note(page), `${ETE} Minima heights are tier proxies, not chart DAs.`);
    assert.doesNotMatch(page.panel(), /US airports only|later build|Canadian|FAA NASR/);
    // the list arrives: the note names its source, its date and the Canadian tier
    assert.ok(out, "the board's read has not asked for the list again");
    out(json(WITH_CA));
    await settle();
    assert.equal(note(page), `${ETE} ${SRC} ${CA}`);
    // a list with no Canadian field says so
    const us = await startPage({ hash: "#chase", list: "ok" });
    assert.equal(note(us), `${ETE} ${SRC} ${US}`);
    // the Canadian sentence follows what the list holds: curated ends with no count in meta, or a count of "0"
    const ends = await startPage({ hash: "#chase", list: "ok", answers: { "/data/chase.json": () => json({ ...WITH_CA, meta: { nasr_file: CHASE.meta.nasr_file } }) } });
    assert.equal(note(ends), `${ETE} ${SRC} ${CA}`);
    const zero = await startPage({ hash: "#chase", list: "ok", answers: { "/data/chase.json": () => json({ ...CHASE, meta: { ...CHASE.meta, ca: "0" } }) } });
    assert.equal(note(zero), `${ETE} ${SRC} ${US}`);
    // a NASR file that names no date (or is not text) prints no date and no gap where it was (the raw HTML: on
    // screen and in plain() two spaces read as one)
    for (const nasr_file of ["unknown", 20261029]) {
      const undated = await startPage({ hash: "#chase", list: "ok", answers: { "/data/chase.json": () => json({ ...CHASE, meta: { ...CHASE.meta, nasr_file } }) } });
      assert.equal(note(undated), `${ETE} Infrastructure: FAA NASR + CIFP LPV; minima heights are tier proxies, not chart DAs. ${US}`, `nasr_file ${nasr_file}`);
      assert.doesNotMatch(undated.$("#panel-content").innerHTML, /NASR\s{2,}\+/, `nasr_file ${nasr_file}: a gap where the date was`);
      assert.deepEqual([undated.pageErrors, undated.errors], [[], []]);
    }
    // the methodology panel's CHASE paragraph said the tiers "cover US airports only for now"; the Canadian set was
    // chosen by fog hours, researched by AI agents, and its runway lengths are OurAirports'
    await page.tap("#close"); await page.tap("#methodology");
    const chase = /Fog chase \(CHASE\)(.*?)LED approach lights \(LED\)/.exec(page.panel())?.[1] ?? "";
    assert.match(chase, /from FAA NASR \+ CIFP for US airports; for a set of Canadian fields chosen by fog hours, from curated research by AI agents \(mainly from the Canada Flight Supplement .*which runway end has LPV is mostly inferred.* runway lengths from OurAirports .* Other Canadian airports are not on the board\./);
    assert.doesNotMatch(chase, /US airports only|for now|hand-picked|CAP chart/);
    for (const p of [page, us, ends, zero]) assert.deepEqual([p.pageErrors, p.errors], [[], []]);
  },

  async "the link is back: an open planner asks at once for the plan and the list of chase airports it is missing"() {
    // both failed with the link down: the plan's own next try is a minute off, the list's the next tick
    let c = 0, d = 0;
    const page = await startPage({ hash: "#deploy", list: "ok", answers: {
      "/data/chase.json": () => (++c === 1 ? { network: true } : json(CHASE)),
      "/api/deploy": () => (++d === 1 ? { network: true } : json(DEPLOY)),
    } });
    assert.match(page.panel(), /The plan did not load \(no connection\)/);
    const [c0, d0] = [page.count("/data/chase.json"), page.count("/api/deploy")];
    await page.fireWin("online");
    assert.deepEqual([page.count("/data/chase.json"), page.count("/api/deploy")], [c0 + 1, d0 + 1], "the link came back and the planner did not ask for what it was missing");
    assert.match(page.panel(), /BEST BASES\s*[1-9]/, "the planner did not show its bases when the link was back");
    assert.doesNotMatch(page.panel(), /did not load/);
    // again, with nothing missing: nothing is asked for
    await page.fireWin("online");
    assert.deepEqual([page.count("/data/chase.json"), page.count("/api/deploy")], [c0 + 1, d0 + 1]);
    // only the list missing: the plan on hand is not asked for again
    let e = 0;
    const list = await startPage({ hash: "#deploy", list: "ok", answers: { "/data/chase.json": () => (++e === 1 ? { network: true } : json(CHASE)) } });
    const l0 = list.count("/data/chase.json");
    await list.fireWin("online");
    assert.deepEqual([list.count("/data/chase.json"), list.count("/api/deploy")], [l0 + 1, 1]);
    assert.match(list.panel(), /BEST BASES\s*[1-9]/);
    for (const p of [page, list]) assert.deepEqual([p.pageErrors, p.errors], [[], []]);
  },

  async "the list of chase airports has one name on screen, never \"the airport list\" (that is airports.json)"() {
    const fail = { "/data/chase.json": () => json("Service Unavailable", 503) };
    // what the panel and the chips were given once airports.json is in: "the airport list" may no longer be said
    // about anything (but its own waiting line, as the answer comes in, before the panel is drawn)
    const after = (page, from) => page.drawn.slice(from)
      .filter((x) => ["panel-content", "led-chip", "now-chip", "map-chip", "search-results"].includes(x.id) && x.text !== "Deploy planner Loading the airport list…" && x.text !== "Fog chase Loading the airport list…")
      .map((x) => x.text);
    const dep = await startPage({ hash: "#deploy", led: true, answers: fail });
    dep.map.styleIn();
    const dFrom = dep.drawn.length;
    await dep.answerList();
    assert.match(dep.panel(), new RegExp(DEPLOY_NO_CHASE_LIST.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.match(dep.$("#panel-content").innerHTML, /<label title="The list of chase airports did not load\.">LED lights <select id="deploy-led" disabled>/);
    assert.equal(dep.$("#led-chip").textContent, "The list of chase airports did not load, so LED approach lights cannot be shown. Tick LED to try again.");
    assert.equal(dep.$("#led-chip").hidden, false);
    const board = await startPage({ hash: "#chase", answers: fail });
    const bFrom = board.drawn.length;
    await board.answerList();
    assert.match(board.panel(), /^Fog chase launch board for EFVS testing — the list of chase airports did not load /, "the line under the board's title");
    assert.match(board.panel(), /CHASE AIRPORT LIST DID NOT LOAD\. THERE IS NO BOARD\. The list of chase airports did not load, so the board cannot say which fields are in fog\. Trying again every 60 seconds\. Reload the page if this stays\./);
    assert.match(board.$("#panel-content").innerHTML, /<label title="The list of chase airports did not load\.">LED lights/);
    for (const [p, from] of [[dep, dFrom], [board, bFrom]]) {
      const said = [...after(p, from), p.$("#panel-content").innerHTML, p.$("#led-chip").textContent].join(" ¦ ");
      assert.doesNotMatch(said, /(?<!chase )airport list/i, "\"the airport list\" said about the list of chase airports");
      assert.doesNotMatch(said, /chase\.json|\b0 US airports/, "a file name, or a count of airports that were never read");
    }
    // the words of a healthy board are as they were
    const ok = await startPage({ hash: "#chase", list: "ok" });
    assert.match(ok.panel(), /^Fog chase launch board for EFVS testing — 3 US airports \(FAA NASR\) /);
    for (const p of [dep, board, ok]) assert.deepEqual(p.pageErrors, []);
  },

  // Found by the check of the DEPLOY repair (2026-11-28): with every request for chase.json held unanswered, the
  // planner said "Trying again every 30 seconds" and new tries came 60 s apart (a request ends only at the page's
  // 45 s limit, and the tick that comes while it is on its way asks for nothing).
  async "the list of chase airports never answered: one request at a time, and the planner's line names no interval its tick does not keep"() {
    let n = 0;
    const page = await startPage({ hash: "#deploy", list: "ok", answers: { "/data/chase.json": () => (++n <= 2 ? { hang: true } : json(CHASE)) } });
    // the first open waits for the list; the page's own limit ends the request
    assert.equal(page.count("/data/chase.json"), 1);
    assert.doesNotMatch(page.panel(), /BEST BASES/);
    await page.runTimer(45_000);
    assert.match(page.panel(), /Deploy planner .*BEST BASES\s*0\b/, "the planner did not open when the request was ended");
    const line = page.panel();
    // a tick with nothing on its way asks again; that request hangs too
    await page.runEvery(30_000);
    assert.equal(page.count("/data/chase.json"), 2, "the tick did not ask again");
    // the next tick, 30 s on: the request is still on its way (its limit is 45 s), and no second one is made
    await page.runEvery(30_000);
    assert.equal(page.count("/data/chase.json"), 2, "a second request beside the one on its way");
    // so the line on screen meanwhile may not say a try comes every 30 seconds
    assert.doesNotMatch(line, /every \d+ seconds/, "the line promises a cadence the tick did not keep");
    assert.match(line, new RegExp(DEPLOY_NO_CHASE_LIST.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
    assert.equal(page.panel(), line);
    // the limit ends it, the tick after asks again, and the list comes
    await page.runTimer(45_000);
    await page.runEvery(30_000);
    assert.equal(page.count("/data/chase.json"), 3);
    assert.match(page.panel(), /BEST BASES\s*[1-9]/, "the planner did not show its bases when the list came");
    assert.deepEqual([page.pageErrors, page.errors], [[], []]);
  },

  // Found the same day: the list came by another request (the LED tick), the board filled in at its next read, and
  // the settings above it still said "the list of chase airports did not load", with the LED choice disabled, until
  // the pilot changed a setting. The board redrew its settings only when its own request brought the list.
  async "CHASE open without the list of chase airports: the list brought by the LED tick redraws the board's settings at once"() {
    let n = 0;
    const page = await startPage({ hash: "#chase", list: "ok", answers: { "/data/chase.json": () => (++n <= 2 ? json("Service Unavailable", 503) : json(CHASE)) } });
    // the board opened on the failed request; its first read asked again, and that failed too
    assert.equal(page.count("/data/chase.json"), 2);
    assert.match(page.panel(), /^Fog chase launch board for EFVS testing — the list of chase airports did not load .*CHASE AIRPORT LIST DID NOT LOAD/);
    assert.match(page.$("#panel-content").innerHTML, /<label title="The list of chase airports did not load\.">LED lights <select id="chase-led" disabled>/);
    const drawn = page.htmlSets["panel-content"];
    // the pilot ticks LED: its request brings the list
    await page.tick("#led-show");
    assert.equal(page.count("/data/chase.json"), 3);
    assert.match(page.panel(), /^Fog chase launch board for EFVS testing — 3 US airports \(FAA NASR\) /, "the line under the title still says the list did not load");
    assert.doesNotMatch(page.panel(), /did not load|DID NOT LOAD/);
    // (this list has no LED block: the choice is now disabled for that reason, and says so)
    assert.match(page.$("#panel-content").innerHTML, /<label title="This build has no LED approach-light data\.">LED lights <select id="chase-led" disabled>/, "the LED choice still says the list did not load");
    assert.equal(page.htmlSets["panel-content"], drawn + 1, "the settings were not drawn once when the list came");
    // the board's own next read: the list is in, nothing more is asked for, and the settings are not drawn again
    await page.runTimer(60_000);
    assert.equal(page.count("/data/chase.json"), 3);
    assert.equal(page.htmlSets["panel-content"], drawn + 1);
    // the board's own request bringing the list still draws the settings once, as before
    let m = 0;
    const own = await startPage({ hash: "#chase", list: "ok", answers: { "/data/chase.json": () => (++m <= 2 ? json("Service Unavailable", 503) : json(CHASE)) } });
    const ownDrawn = own.htmlSets["panel-content"];
    await own.runTimer(60_000);
    assert.equal(own.count("/data/chase.json"), 3);
    assert.match(own.panel(), /^Fog chase launch board for EFVS testing — 3 US airports \(FAA NASR\) /);
    assert.equal(own.htmlSets["panel-content"], ownDrawn + 1, `the settings were drawn ${own.htmlSets["panel-content"] - ownDrawn} times when the board's own read brought the list`);
    for (const p of [page, own]) assert.deepEqual([p.pageErrors, p.errors], [[], []]);
  },

  // Palm Beach, 2026-12-01: KPBI on this site, and KDJT (FAA id DJT, "PRESIDENT DONALD J TRUMP INTL") in FAA NASR
  // and CIFP and in the METARs and TAFs a pilot reads today (app/src/renamed_ids.json). Typing KDJT in either search found
  // nothing, and fogatlas.org/#KDJT opened nothing.
  async "Palm Beach: KDJT, DJT and the FAA name find KPBI in the search box and the base picker; #KDJT and #DJT open KPBI"() {
    // KXYZ has more fog hours and "DJT" in its name: an exact match of Palm Beach's other id still comes first
    const xyz = { ...airport("KXYZ", "Djt Memorial", 27.0, -80.5), efvsHoursPerYear: 900 };
    const airports = { ...AIRPORTS, airports: [...AIRPORTS.airports, airport("KPBI", "Palm Beach International Airport", 26.68, -80.1), xyz] };
    const answers = { "/data/detail/KPBI.json": () => json(DETAIL) };
    const page = await startPage({ list: "ok", airports, answers });
    const rows = () => [...page.$("#search-results").innerHTML.matchAll(/data-icao="(\w+)">\s*<b>([^<]*)<\/b>/g)].map((m) => [m[1], m[2]]);
    for (const typed of ["KDJT", "kdjt", "djt", "trump", "president donald"]) {
      await page.type(typed);
      assert.equal(page.$("#search-results").hidden, false, typed);
      assert.deepEqual(rows()[0], ["KPBI", "KPBI (KDJT)"], `${typed}: ${JSON.stringify(rows())}`);
    }
    await page.type("djt");
    assert.deepEqual(rows(), [["KPBI", "KPBI (KDJT)"], ["KXYZ", "KXYZ"]], "an exact match of the other id does not rank like an exact ICAO match");
    // found by its own id or name: no note
    for (const typed of ["kpbi", "palm beach"]) {
      await page.type(typed);
      assert.deepEqual(rows(), [["KPBI", "KPBI"]], typed);
    }
    // a tap on the row opens the atlas airport
    await page.type("kdjt");
    page.$("#search-results").fire("click", { target: { closest: () => ({ dataset: { icao: "KPBI" } }) } });
    await settle();
    assert.match(page.panel(), /KPBI .*Palm Beach International Airport/);
    assert.equal(page.location.hash, "#KPBI");

    // the CHASE base picker (no base saved): same rows; the row's data-icao is what is saved
    const board = await startPage({ base: null, list: "ok", airports, answers });
    await board.tap("#chase-btn");
    const content = board.$("#panel-content");
    const input = content.querySelector("#chase-base-input");
    assert.ok(input, "no base field on the board");
    for (const typed of ["KDJT", "djt", "trump"]) {
      input.value = typed;
      input.fire("input");
      await settle();
      const res = content.querySelector("#chase-base-results");
      assert.equal(res.hidden, false, typed);
      assert.match(res.innerHTML, /^\s*<div class="search-row" data-icao="KPBI"><b>KPBI \(KDJT\)<\/b>/, `${typed}: ${res.innerHTML}`);
    }

    // the address, in any case: the airport opens under its atlas id, and the address says so
    for (const hash of ["#KDJT", "#djt"]) {
      const air = await startPage({ hash, list: "ok", airports, answers });
      assert.match(air.panel(), /KPBI .*Palm Beach International Airport/, hash);
      assert.equal(air.location.hash, "#KPBI", hash);
      assert.deepEqual([air.count("/data/detail/KPBI.json"), air.count("/data/detail/KDJT.json"), air.count("/data/detail/DJT.json")], [1, 0, 0], hash);
      assert.deepEqual([air.pageErrors, air.errors], [[], []], hash);
    }
    // before the list is in, the waiting panel already names the atlas id
    const early = await startPage({ hash: "#KDJT", airports, answers });
    assert.match(early.panel(), /KPBI .*Loading the airport list…/);
    await early.answerList(json(airports));
    assert.match(early.panel(), /KPBI .*Palm Beach International Airport/);
    for (const p of [page, board, early]) assert.deepEqual([p.pageErrors, p.errors], [[], []]);
  },

  // On a phone the × now stays on screen while the panel scrolls (style.css). A board closed 500 px down left the
  // planner opened after it 500 px down (measured in Chromium at 375x812, 2026-11-28).
  async "the × closes the panel at its top: the next panel opens at its top"() {
    const page = await startPage({ hash: "#chase", list: "ok" });
    assert.match(page.panel(), /^Fog chase/);
    page.$("#panel").scrollTop = 503;
    await page.tap("#close");
    assert.equal(page.panel(), "(hidden)");
    assert.equal(page.$("#panel").scrollTop, 0, "the panel kept its scroll position when it was closed");
    await page.tap("#deploy-btn");
    assert.match(page.panel(), /^Deploy planner/);
    assert.equal(page.$("#panel").scrollTop, 0);
    assert.deepEqual([page.pageErrors, page.errors], [[], []]);
  },

  // Found by the check of the phone layout (2026-11-28): "(max-height: 500px)" alone gave a desktop window 500 px
  // tall or less (measured at 1024x500 to 1920x450) the phone layout and the planner over the whole window, and a
  // 320 px wide phone whose page is 460 px tall the bottom bar of a phone on its side, 394 px wide. The media
  // queries of style.css (beside main.ts) are read here and asked of screens as a browser asks them.
  async "the phone layout's media queries: no desktop window changes however short; every screen up to 640 px wide gets one bottom bar"() {
    const css = readFileSync(path.join(path.dirname(MAIN_PATH), "style.css"), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
    const blocks = [...css.matchAll(/@media([^{]+)\{((?:[^{}]*\{[^{}]*\})*)\s*\}/g)].map((m) => ({ q: m[1].trim().replace(/\s+/g, " "), body: m[2] }));
    // a query asked of a screen { w, h, pointer }: clauses joined by commas, terms by "and"
    const matches = (q, s) => q.split(",").some((cl) => cl.split(/\band\b/).every((t) => {
      const m = /\(\s*([\w-]+)\s*:\s*([\w.]+)\s*\)/.exec(t);
      assert.ok(m, `a term this test cannot read: "${t}" in "${q}"`);
      const [, f, v] = m, n = parseFloat(v);
      if (f === "max-width") return s.w <= n;
      if (f === "min-width") return s.w >= n;
      if (f === "max-height") return s.h <= n;
      if (f === "min-height") return s.h >= n;
      if (f === "orientation") return (s.h >= s.w ? "portrait" : "landscape") === v;
      if (f === "pointer") return s.pointer === v;
      throw new Error(`a media feature this test cannot ask: ${f} in "${q}"`);
    }));
    const find = (re, what) => { const b = blocks.filter((x) => re.test(x.body)); assert.equal(b.length, 1, `${b.length} blocks for ${what}`); return b[0].q; };
    const A = find(/#panel\s*\{\s*width:\s*100%/, "the panel over the whole screen");
    const P = find(/#readout\s*\{[^}]*margin-right:\s*136px/, "the bottom bar in two rows");
    const L = find(/#scrub\s*\{[^}]*width:\s*max-content/, "the bottom bar in one row");
    // the view of a plan or a reach is fitted for the same screens (fitPadding)
    const fit = [...MAIN.matchAll(/matchMedia\("([^"]+)"\)/g)].map((m) => m[1]);
    assert.deepEqual(fit, [A], "fitPadding and style.css ask different queries");
    // the queries style.css had before the phone layout; any other block is the phone layout's
    const before = new Set(["(max-width: 640px)", "(max-width: 1450px)"]);
    const added = blocks.filter((b) => !before.has(b.q));
    assert.ok(added.length >= 3);
    const mouse = [];
    for (const w of [641, 768, 800, 1024, 1280, 1366, 1440, 1920, 2560]) for (const h of [200, 300, 400, 450, 480, 500, 501, 600, 768, 1080]) {
      for (const b of added) if (matches(b.q, { w, h, pointer: "fine" })) mouse.push(`${w}x${h}: ${b.q}`);
    }
    assert.deepEqual(mouse, [], "a desktop window with a mouse gets a phone rule");
    // up to 640 px wide: one bottom bar, the one in two rows or the one in one row, never both and never neither
    const bars = [];
    for (let w = 320; w <= 640; w += 8) for (const ww of [w, 567, 568]) for (let h = 250; h <= 1000; h += 25) for (const pointer of ["coarse", "fine"]) {
      const s = { w: ww, h, pointer };
      if (matches(P, s) === matches(L, s)) bars.push(`${ww}x${h} ${pointer}: ${matches(P, s) ? "both" : "neither"}`);
    }
    assert.deepEqual(bars.slice(0, 5), [], "a narrow screen without exactly one bottom bar");
    // the phones: upright, the bar in two rows (also the short page Safari leaves a 320 pt wide iPhone); on its side, in one row
    for (const [w, h] of [[320, 460], [320, 568], [360, 500], [375, 553], [375, 812], [390, 664], [402, 874], [430, 932]]) {
      const s = { w, h, pointer: "coarse" };
      assert.deepEqual([matches(A, s), matches(P, s), matches(L, s)], [true, true, false], `${w}x${h} upright`);
    }
    for (const [w, h] of [[568, 270], [568, 320], [667, 375], [812, 325], [844, 390], [932, 430]]) {
      const s = { w, h, pointer: "coarse" };
      assert.deepEqual([matches(A, s), matches(P, s), matches(L, s)], [true, false, true], `${w}x${h} on its side`);
    }
  },

  // ===== strings from the data are shown as text (sweep finding, 2026-12-01) =====
  // Airport names and places come from OurAirports, which anyone can edit, and
  // went into innerHTML and the map's tooltip as they came: a name such as
  // "<img src=x onerror=alert(1)>" would have been an element with a script on
  // the live site. Shown to FAIL on main.ts as it was at 83804183 (START_MAIN).
  "escHtml: & < > \" and ' are escaped, and a plain name comes out as it went in"() {
    const at = MAIN.indexOf("const escHtml = (s: string) =>");
    assert.ok(at >= 0, "escHtml not found in main.ts");
    const escHtml = new Function(`${stripTypeScriptTypes(MAIN.slice(at, MAIN.indexOf("\n\n", at)))}\nreturn escHtml;`)();
    assert.equal(escHtml(EVIL), "&lt;img src=x onerror=alert(1)&gt;");
    assert.equal(escHtml(`a"b'c&d`), "a&quot;b&#39;c&amp;d", "' is not escaped: a name with one would end an attribute in single quotes");
    for (const s of ["Alpha Field", "KPBI (KDJT)", "Arcata, CA", "São Paulo–Guarulhos", "fog / mist", "29 Oct 2026"]) assert.equal(escHtml(s), s);
    // a field missing from a file reads as it did before it was escaped, and does not throw
    assert.equal(escHtml(undefined), "undefined");
  },

  async "a name, a place or a country that is markup is shown as text: the map's tooltip, the search box, the rankings, the airport page"() {
    // the tooltip over a dot
    const page = await startPage({ list: "ok", airports: EVIL_LIST, answers: EVIL_ANSWERS });
    page.map.styleIn();
    await settle();
    const hover = page.map.layerOn.find((h) => h.type === "mousemove" && h.layer === "core");
    assert.ok(hover, "no hover handler on the dots");
    const feats = page.map.sources.get("airports").data.features;
    for (const id of ["KEVL", "KOHR", EVIL_ID, "KBBB"]) hover.fn({ features: [feats.find((f) => f.properties.icao === id)], lngLat: { lng: 0, lat: 0 } });
    const [tipEvil, tipOhare, tipId, tipPlain] = page.popups.slice(-4);
    asText(tipEvil, [`KEVL ${EVIL}`], "the tooltip");
    asText(tipOhare, ["KOHR O'Hare International"], "the tooltip");
    asText(tipId, [`${EVIL_ID} Q Field`], "the tooltip");
    assert.match(tipPlain, /^<b>KBBB<\/b> Bravo Field<br>/, "a plain name is not drawn as it was");

    // the search box: the id, the name and the country (an unknown country code is printed as it is)
    await page.type("img");
    asText(page.$("#search-results").innerHTML, [`KEVL ${EVIL}`, '"><img src=c> ·', `${EVIL_ID} Q Field`], "the search box");
    assert.match(page.$("#search-results").innerHTML, /data-icao="KEVL"/);
    await page.type("o'hare");
    asText(page.$("#search-results").innerHTML, ["KOHR O'Hare International"], "the search box");
    await page.type("brav");
    assert.match(page.$("#search-results").innerHTML, /data-icao="KBBB">\s*<b>KBBB<\/b><span>Bravo Field<\/span>/, "a plain name is not drawn as it was");

    // the rankings: a name over 26 characters is cut, then escaped; the country also in the hover text
    const rank = await startPage({ hash: "#rankings", list: "ok", airports: EVIL_LIST, answers: EVIL_ANSWERS });
    asText(htmlOf(rank.$("#panel-content")), [`KEVL ${EVIL.slice(0, 25)}… "><img src=c>`, "KOHR O'Hare International US", `${EVIL_ID} Q Field US`], "the rankings");
    assert.match(rank.$("#panel-content").innerHTML, /title="&quot;&gt;&lt;img src=c&gt;"/, "the country in the hover text");

    // the airport page: name, country, a capability word and a cause this page has no words for, and the
    // forecast's cycle words in the 48 h strip
    const strip = { fhrs: EVIL_FHRS, p: EVIL_FHRS.map(() => [70, 40, 20]), liv: EVIL_FHRS.map(() => 30) };
    const fc = { meta: { cycle: "2026-<img src=cy>" }, airports: { KEVL: strip, [EVIL_ID]: strip } };
    const air = await startPage({ hash: "#KEVL", list: "ok", airports: EVIL_LIST, answers: { ...EVIL_ANSWERS, "/api/forecast": () => json(fc) } });
    asText(htmlOf(air.$("#panel-content")), [`KEVL ${EVIL} · "><img src=c>`, "<img src=conf>", "Hours are local (America/Los_Angeles)", "cycle <img srcz"], "the airport page");
    asText(air.$("#causes").innerHTML, ["<img src=cause>", "fog / mist"], "the causes");
    // an id that is markup, in the heading and in the link to its forecast page
    await air.api.openAirport(EVIL_ID);
    await settle();
    asText(htmlOf(air.$("#panel-content")), [`${EVIL_ID} Q Field · United States`], "the airport page");
    assert.match(air.$("#panel-content").kids.get("fcast")?.innerHTML ?? "", /href="\/fog\/x&quot;&gt;&lt;img src=id&gt;\/"/, "the forecast page link");
    const ohare = await startPage({ hash: "#KOHR", list: "ok", airports: EVIL_LIST, answers: EVIL_ANSWERS });
    asText(htmlOf(ohare.$("#panel-content")), ["KOHR O'Hare International · United States"], "the airport page");
    // methodology: the years of the cancellation data (bts_validation.json)
    const meth = await startPage({ hash: "#methodology", list: "ok", airports: EVIL_LIST, answers: { ...EVIL_ANSWERS, "/data/bts_validation.json": () => json(BTS) } });
    asText(htmlOf(meth.$("#panel-content")), [`on-time data (${EVIL}, 3 departures)`], "methodology");
    for (const p of [page, rank, air, ohare, meth]) assert.deepEqual([p.pageErrors, p.errors], [[], []]);
  },

  async "a name, a place or a runway word that is markup is shown as text: the CHASE board, its base and base picker, the DEPLOY rows, verdict and next 48 h"() {
    // CHASE from KAAA: KEVL's row with its runway end's words (chase.json), KOHR's, and the row of an id that is markup
    const chase = await startPage({ hash: "#chase", list: "ok", airports: EVIL_LIST, answers: EVIL_ANSWERS });
    asText(htmlOf(chase.$("#panel-content")), [`KEVL ${EVIL.slice(0, 19)}…`, `${EVIL} · MALSR · CAT ${EVIL}`, `RVR ${EVIL}`, "KOHR O'Hare International", `${EVIL_ID} Q Field`], "the CHASE board");
    assert.match(htmlOf(chase.$("#panel-content")), /<tr data-icao="X&quot;&gt;&lt;img src=id&gt;">/);
    // with the OTHER chip on, KCCC shows its end with a light system this page has no name for
    chase.api.chasePrefs.als = [...chase.api.chasePrefs.als, "OTHER"];
    await chase.api.openChase();
    await settle();
    asText(htmlOf(chase.$("#panel-content")), [`23 · ${EVIL} · CAT I`], "the CHASE board");
    // the base's name in the chip's hover text: an attribute, so " and ' end it
    const fromEvil = await startPage({ hash: "#chase", list: "ok", base: "KEVL", airports: EVIL_LIST, answers: EVIL_ANSWERS });
    assert.doesNotMatch(fromEvil.$("#panel-content").innerHTML, /<img/i, "the base chip");
    assert.match(fromEvil.$("#panel-content").innerHTML, /<span class="base-chip" title="&lt;img src=x onerror=alert\(1\)&gt;">BASE KEVL</);
    const fromOhare = await startPage({ hash: "#chase", list: "ok", base: "KOHR", airports: EVIL_LIST, answers: EVIL_ANSWERS });
    assert.match(fromOhare.$("#panel-content").innerHTML, /<span class="base-chip" title="O&#39;Hare International">BASE KOHR</);
    // a base whose id is markup, and the line that asks whether an old one is still the base
    const fromId = await startPage({ hash: "#chase", list: "ok", base: EVIL_ID, airports: EVIL_LIST, answers: EVIL_ANSWERS });
    asText(htmlOf(fromId.$("#panel-content")), [`BASE ${EVIL_ID}`], "the base chip");
    fromId.api.chasePrefs.baseSetAt = NOW_DEFAULT - 30 * 86400e3;
    await fromId.api.openChase();
    await settle();
    asText(htmlOf(fromId.$("#panel-content")), [`BASE ${EVIL_ID}`, `✓ still ${EVIL_ID}`], "the base chip");
    // the base picker
    const pick = await startPage({ hash: "#chase", list: "ok", base: null, airports: EVIL_LIST, answers: EVIL_ANSWERS });
    const input = pick.$("#panel-content").querySelector("#chase-base-input");
    assert.ok(input, "no base field on the board");
    input.value = "img";
    input.fire("input");
    await settle();
    asText(pick.$("#panel-content").querySelector("#chase-base-results").innerHTML, [`KEVL ${EVIL}`, `${EVIL_ID} Q Field`], "the base picker");

    // DEPLOY from KAAA: KEVL is the top base (first in the list, every base scores the same) and the verdict's
    const plan = await startPage({ hash: "#deploy", list: "ok", airports: EVIL_LIST, answers: EVIL_ANSWERS });
    plan.map.styleIn();
    await settle();
    assert.match(plan.$("#panel-content").innerHTML, /<tr data-icao="KEVL"/);
    asText(htmlOf(plan.$("#panel-content")), [`KEVL ${EVIL.slice(0, 17)}… · ${EVIL}, OR`, "KOHR O'Hare Internatio… · O'Fallon, OR", `in reach of KEVL (${EVIL}, OR)`,
      `${EVIL_ID} Q Field · O'Neill, NE`, `go to: ${EVIL_ID} in`, `hourly forecast check: ${EVIL_ID} passed`], "the DEPLOY rows and verdict");
    // a click on KEVL's dot selects it: WHEELS UP (to the id that is markup: its fog is the highest in reach) and the
    // next 48 h at its fields
    const select = async (icao, lon, lat) => {
      plan.map.queryRenderedFeatures = (_box, o) => (o?.layers?.[0] === "deploy-base" ? [{ geometry: { coordinates: [lon, lat] }, properties: { icao } }] : []);
      plan.map.fire("click", { point: { x: 0, y: 0 } });
      await settle();
    };
    await select("KEVL", -121.2, 44.2);
    asText(htmlOf(plan.$("#panel-content")), ["NEXT 48 H FROM KEVL", `→ ${EVIL_ID} (O'Neill, NE)`, `KEVL 0:00 out ${EVIL.slice(0, 15)}… · ${EVIL}, OR`,
      `Q Field · O'Neill, NE`], "WHEELS UP and NEXT 48 H");
    assert.match(htmlOf(plan.$("#panel-content")), /<tr data-icao="X&quot;&gt;&lt;img src=id&gt;" class="fpeek">/);
    await select(EVIL_ID, -121.0, 40.5);
    asText(htmlOf(plan.$("#panel-content")), [`NEXT 48 H FROM ${EVIL_ID}`], "NEXT 48 H");
    // the same base under each other answer the hourly forecast can give, the id with no place this time
    const noPlace = { ...EVIL_LIST, airports: EVIL_LIST.airports.map((a) => (a.icao === EVIL_ID ? { ...a, muni: undefined } : a)) };
    const hourly = (cycle, p) => () => json({ meta: { cycle }, airports: { [EVIL_ID]: { fhrs: EVIL_FHRS, p: EVIL_FHRS.map((h) => [p(h), 0, 0]) } } });
    for (const [what, forecast, shown] of [
      ["no forecast", () => json({ error: "none here" }, 503), [`NEXT 48 H FROM ${EVIL_ID}`, "Hourly forecast unavailable"]],
      ["fog from 12Z", hourly("2026-11-28T03:00:00Z", (h) => (h > 8 ? 90 : 0)), [`→ ${EVIL_ID} (0:00 out)`, `The time is ${EVIL_ID}'s, the base you launch from. It gets you to ${EVIL_ID} for`]],
      ["no fog", hourly("2026-11-28T03:00:00Z", () => 0), [`No launch window in the next 30 h from ${EVIL_ID}:`]],
      ["a forecast two days old", hourly("2026-11-26T03:00:00Z", () => 90), [`No launch time from ${EVIL_ID}:`]],
    ]) {
      const p = await startPage({ hash: "#deploy", list: "ok", airports: noPlace, answers: { ...EVIL_ANSWERS, "/api/forecast": forecast } });
      p.map.styleIn();
      await settle();
      p.map.queryRenderedFeatures = (_box, o) => (o?.layers?.[0] === "deploy-base" ? [{ geometry: { coordinates: [-121.0, 40.5] }, properties: { icao: EVIL_ID } }] : []);
      p.map.fire("click", { point: { x: 0, y: 0 } });
      await settle();
      asText(htmlOf(p.$("#panel-content")), shown, `NEXT 48 H, ${what}`);
      assert.deepEqual([p.pageErrors, p.errors], [[], []], what);
    }
    // DEPLOY from a base whose id is markup: the line under the settings, also when it asks whether it is still the base
    const plan2 = await startPage({ hash: "#deploy", list: "ok", base: EVIL_ID, airports: EVIL_LIST, answers: EVIL_ANSWERS });
    asText(htmlOf(plan2.$("#panel-content")), [`deploy-by times from your base ${EVIL_ID}`], "the DEPLOY base line");
    plan2.api.chasePrefs.baseSetAt = NOW_DEFAULT - 30 * 86400e3;
    await plan2.tap("#deploy-btn");
    asText(htmlOf(plan2.$("#panel-content")), [`deploy-by times from your base ${EVIL_ID}`, `✓ still ${EVIL_ID}`], "the DEPLOY base line");
    for (const p of [chase, fromEvil, fromOhare, fromId, pick, plan, plan2]) assert.deepEqual([p.pageErrors, p.errors], [[], []]);
  },

  // The LED ring's popup escaped the FAA's names and remark words (NASR data)
  // before the sweep: held here, so it stays that way. The LED note on a DEPLOY
  // row put the runway end in raw.
  async "the LED ring's popup and the LED note on a DEPLOY row show the FAA's names, runway ends and remark words as text"() {
    const led = { cycle: "2026-10-29", airports: [
      { id: "KEVL", name: "EVIL FIELD", st: "OR", lat: 44.2, lon: -121.2, atlas: 1, nonstd: 1, rmk: EVIL, ends: [{ e: EVIL, als: EVIL }] },
      { id: "KLED", name: EVIL, st: "<b>", lat: 45.0, lon: -122.0, nonstd: 1, rmk: "PILOTS' REMARK", ends: [{ e: "16", als: "MALSR" }] },
    ] };
    // KEVL's one runway end is named by the LED remark, and so is the one of the id that is markup
    const chase = { ...EVIL_CHASE, airports: { ...EVIL_CHASE.airports, KEVL: [{ ...EVIL_CHASE.airports.KEVL[0], led: 1 }],
      [EVIL_ID]: [{ ...EVIL_CHASE.airports[EVIL_ID][0], led: 1 }] }, led };
    const answers = { ...EVIL_ANSWERS, "/data/chase.json": () => json(chase) };
    const page = await startPage({ list: "ok", led: true, airports: EVIL_LIST, answers });
    page.map.styleIn();
    await settle();
    for (const id of ["KEVL", "KLED"]) {
      page.map.queryRenderedFeatures = () => [{ geometry: { coordinates: [0, 0] }, properties: { id } }];
      page.map.fire("click", { point: { x: 0, y: 0 } });
    }
    assert.equal(page.popups.length, 2, "the LED popup did not open");
    const [atlas, other] = page.popups;
    asText(atlas, [`KEVL ${EVIL} · ${EVIL}, OR`, `RWY ${EVIL} · ${EVIL}`, `It reads: "${EVIL}"`], "the LED popup");
    asText(other, [`KLED ${EVIL}, <b>`, `It reads: "PILOTS' REMARK"`], "the LED popup");
    // DEPLOY names KEVL's runway end and its LED tag on the rows that reach it
    const plan = await startPage({ hash: "#deploy", list: "ok", led: true, airports: EVIL_LIST, answers });
    asText(htmlOf(plan.$("#panel-content")), [`KEVL RWY ${EVIL} LED`, `${EVIL_ID} RWY 09 LED`], "the LED note on a DEPLOY row");
    for (const p of [page, plan]) assert.deepEqual([p.pageErrors, p.errors], [[], []]);
  },

  // ===== DEPLOY offers only EFVS test points as bases =====

  // Owner report, 2026-12-01, with a screenshot of DEPLOY: BEST BASES #1 was
  // KDLS (Columbia Gorge Regional, The Dalles; its four runway ends in
  // chase.json have no approach lights) and the verdict read "Best field in
  // reach of KDLS". It "shouldn't be offered as possible deploy or chase
  // options as it's not a test point for EFVS". The targets were held to the
  // saved CHASE filters; the bases were every atlas airport. Here two fog
  // fields lie 340 nm apart (the reach is 300 nm), KDLS 173 nm from each, and
  // KQAL, with approach lights, 30 nm north of KDLS and 181 nm from each. A 6 h
  // fog window makes the longer flights cost hours, so KDLS is the best base by
  // hours, and KQAL, within 80 nm of it, was not listed at all. The saved CHASE
  // base is KDLS: that one is the pilot's own, and stays.
  async "DEPLOY offers no base that is not an EFVS test point: no approach lights, not on chase.json, or off the saved filters"() {
    // KQAL before KDLS in the list: on equal hours KQAL would rank first, so KDLS leads the control on hours alone
    const GORGE = { ...AIRPORTS, airports: [airport("KTGA", "Tango A Field", 45.0, -124.0), airport("KQAL", "Quebec Field", 46.1, -120.0),
      airport("KDLS", "Columbia Gorge Regional", 45.6, -120.0), airport("KTGB", "Tango B Field", 45.0, -116.0)] };
    const fog = { eh: TIERS.map(() => 4), win: TIERS.map(() => 6), p: TIERS.map(() => 0.6), tiers: TIERS };
    const plan = { ...DEPLOY, airports: { KTGA: fog, KTGB: fog } };
    const chase = (dls, extra = {}) => ({ ...CHASE, ...extra, airports: { KTGA: [END("10")], KTGB: [END("28")], KQAL: [END("34")], ...(dls ? { KDLS: dls } : {}) } });
    const answers = (c) => ({ "/data/chase.json": () => json(c), "/api/deploy": () => json(plan) });
    const open = async (c, prefs) => {
      const page = await startPage({ hash: "#deploy", list: "ok", base: "KDLS", prefs, airports: GORGE, answers: answers(c) });
      page.map.styleIn();
      await settle();
      const html = page.$("#panel-content").innerHTML;
      const from = html.indexOf('id="deploy-verdict"');
      return {
        page, html,
        rows: [...html.matchAll(/<tr data-icao="([^"]*)"/g)].map((m) => m[1]),
        n: /BEST BASES<\/b><span class="n">(\d+)</.exec(html)?.[1],
        dots: (page.map.getSource("deploy-src")?.data?.features ?? []).filter((f) => f.properties.kind === "b").map((f) => f.properties.icao),
        verdict: from < 0 ? "" : plain(html.slice(from, html.indexOf('class="chase-setup"', from))),
      };
    };
    // the control: with approach lights KDLS is a test point, and the best base by hours
    const lit = await open(chase([END("31")]));
    assert.deepEqual([lit.rows, lit.dots], [["KDLS", "KTGA", "KTGB"], ["KDLS", "KTGA", "KTGB"]], "the case does not make KDLS the best base by hours");
    assert.match(lit.verdict, /in reach of KDLS \(Columbia Gorge Regional City, OR\)/, "the control's verdict does not name its top base");
    const LED = { cycle: "2026-10-29", airports: [{ id: "KDLS", name: "COLUMBIA GORGE RGNL", st: "OR", lat: 45.6, lon: -120.0, atlas: 1, board: 1, ends: [{ e: "31", als: "MALSR", board: 1 }] }] };
    for (const [what, c, prefs] of [
      ["four runway ends, no approach lights (KDLS as chase.json has it)", chase(["13", "31", "07", "25"].map((e) => ({ ...END(e), als: null })))],
      ["not on chase.json", chase(null)],
      ["approach lights on a runway under the saved 5000 ft", chase([{ ...END("31"), len: 4000 }])],
      ["approach lights on an LED end only, under \"avoid LED ends\"", chase([{ ...END("31"), led: 1 }], { led: LED }), { led: "avoid" }],
    ]) {
      const p = await open(c, prefs);
      assert.deepEqual([p.rows, p.n], [["KQAL", "KTGA", "KTGB"], "3"], `${what}: BEST BASES offers a field that is not a test point`);
      assert.deepEqual(p.dots, ["KQAL", "KTGA", "KTGB"], `${what}: an orange base dot on a field that is not a test point`);
      assert.match(p.verdict, /in reach of KQAL \(Quebec Field City, OR\)/, `${what}: the verdict does not name the best test point: ${p.verdict.slice(0, 300)}`);
      assert.doesNotMatch(p.verdict, /KDLS/, `${what}: the verdict names KDLS`);
      // the saved base is the pilot's own: it stays, and the departure lines are from it
      assert.match(plain(p.html), /deploy-by times from your base KDLS/, `${what}: the saved base was dropped`);
      assert.deepEqual([p.page.pageErrors, p.page.errors], [[], []], what);
    }
    // CHASE from the same saved base: the board is built from it, and offers its test points
    const board = await startPage({ hash: "#chase", list: "ok", base: "KDLS", airports: GORGE, answers: answers(chase(null)) });
    const html = htmlOf(board.$("#panel-content"));
    assert.match(html, />BASE KDLS</, "the saved base is not on the CHASE board");
    assert.ok(html.includes('<tr data-icao="KQAL"'), "the CHASE board from KDLS does not list KQAL");
    assert.deepEqual([board.pageErrors, board.errors], [[], []]);
  },
};

// ---------- strings from the data that are markup (sweep finding, 2026-12-01) ----------
const EVIL = "<img src=x onerror=alert(1)>";
// name and place markup; a country code that is no country's (it is printed as it is); a capability word and a
// cause this page has no words for
const EVIL_AIRPORT = { ...airport("KEVL", EVIL, 44.2, -121.2), muni: EVIL, country: '"><img src=c>',
  catConfidence: "<img src=conf>", causes: { FG: 80, "<img src=cause>": 20 } };
const OHARE = { ...airport("KOHR", "O'Hare International", 42.0, -121.0), muni: "O'Fallon" };
// an id that is markup, far enough from the others (over 80 nm) to be a DEPLOY base of its own
const EVIL_ID = 'X"><img src=id>';
const EVIL_ID_AIRPORT = { ...airport(EVIL_ID, "Q Field", 40.5, -121.0), muni: "O'Neill", st: "NE" };
const EVIL_LIST = { ...AIRPORTS, airports: [EVIL_AIRPORT, OHARE, EVIL_ID_AIRPORT, ...AIRPORTS.airports] };
// KEVL's runway end: its id, ILS category and RVR words are chase.json's; KCCC has a second end with a light
// system this page has no name for (on the board with the OTHER chip on)
const EVIL_CHASE = { ...CHASE, airports: { ...CHASE.airports, KEVL: [{ ...END(EVIL), ils: EVIL, rvr: EVIL }], KOHR: [END("04L")],
  [EVIL_ID]: [END("09")], KCCC: [...CHASE.airports.KCCC, { ...END("23"), als: EVIL, tier: 100 }] } };
const EVIL_FHRS = Array.from({ length: 48 }, (_, i) => i + 1);
const EVIL_ANSWERS = {
  "/data/chase.json": () => json(EVIL_CHASE),
  "/data/detail/KEVL.json": () => json(DETAIL), "/data/detail/KOHR.json": () => json(DETAIL), [`/data/detail/${EVIL_ID}.json`]: () => json(DETAIL),
  // KEVL and the id that is markup are DEPLOY fields as well as bases (the latter with the most hours and a
  // verdict on its hourly forecast), and KBBB has day chances, so the verdict is drawn
  "/api/deploy": () => json({ ...DEPLOY, airports: { ...DEPLOY.airports, KBBB: { ...DEPLOY.airports.KBBB, p: TIERS.map(() => 0.6) },
    KEVL: { eh: TIERS.map(() => 3), tiers: TIERS }, [EVIL_ID]: { eh: TIERS.map(() => 5), tiers: TIERS, bar: "pass" } } }),
  // fog in every hour of the hourly forecast at KEVL, and more at the id that is markup: WHEELS UP and NEXT 48 H name them
  "/api/forecast": () => json({ meta: { cycle: "2026-11-28T03:00:00Z", generated: "2026-11-28T04:30:00Z" }, airports: {
    KEVL: { fhrs: EVIL_FHRS, p: EVIL_FHRS.map(() => [70, 40, 20]), liv: EVIL_FHRS.map(() => 30) },
    [EVIL_ID]: { fhrs: EVIL_FHRS, p: EVIL_FHRS.map(() => [90, 60, 30]), liv: EVIL_FHRS.map(() => 30) } } }),
};
// bts_validation.json with years that are markup
const BTS = { window: EVIL, bands: { efvs: { flights: 1, wxCancelPct: 2 }, normal: { flights: 2, wxCancelPct: 1 } }, multiplier_efvs: 2, multiplier_below: 1 };
// the HTML an element holds, and what was written into the children found in it
const htmlOf = (el) => [el.innerHTML, ...[...el.kids.values()].map(htmlOf)].join("\n");
// no element was made from the data, and each string is on screen as text
function asText(html, shown, where) {
  assert.doesNotMatch(html, /<img/i, `${where}: a string from the data became an element`);
  const text = plain(html);
  for (const s of shown) assert.ok(text.includes(s), `${where}: "${s}" is not shown as text in: ${text.slice(0, 500)}`);
}

// the planner's line while the list of chase airports is missing. Its promise is the tick (PLAN_TICK_MS, 30 s),
// which asks only when no request is on its way: it names no number of seconds (a request that hangs to the
// page's 45 s limit puts the next one two ticks on)
const DEPLOY_NO_CHASE_LIST = "The list of chase airports did not load, so no base can be ranked. This page keeps trying by itself. Reload the page if this stays.";

// A promise on the page that rejects with nothing to catch it (a panel that
// threw while it opened by itself) is that test's failure, not a crash of this file.
const unhandled = [];
process.on("unhandledRejection", (e) => { unhandled.push(String(e?.message ?? e)); });

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try {
    unhandled.length = 0;
    await fn();
    await settle();
    assert.deepEqual(unhandled, [], "something on the page threw with nothing to catch it");
    console.log("ok  ", name);
  } catch (e) {
    failed++;
    console.log("FAIL", name, "-", String(e.message).split("\n").slice(0, 6).join("\n       "));
  }
}
await sleep(0);
console.log(failed ? "FAILED" : "passed");
process.exit(failed ? 1 : 0);
