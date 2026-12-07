# Roadmap / TODO

## ★ Chase readiness for 2026-12-08 — the five-item plan (status 2026-12-01 19:40Z)
From the readiness review of 2026-11-24 (notes/chase-readiness-2026-11-24.md).

**Resume here:** nothing is in flight; everything approved is live (see
"Released 2026-12-01 (afternoon)" below: the security sweep fixes, DEPLOY
bases that must be EFVS test points and the CSP restructure, 0891fbcc, then
the CSP enforced, 10a9020e; before them Palm Beach's 2026 history,
dd2c50e8, and Palm Beach filed as KDJT, 6f011e33; before them where the Canadian runway data comes
from, 74f246ac; the CHASE footnote, 5c8a3f85, and
DEPLOY's own retry of the chase airport list and the phone layout,
74f3ab74). Next is the owner's pick from "Owner decisions open". One pass
on the real phone is still owed before 12-08 (see "Not yet seen on the
real phone" under "Still open"). Added 2026-12-07: the monthly FAA fetch
fix, c152c4ef, is pushed and has NOT yet run in CI (see "Released
2026-12-07").

1. **DEPLOY day-level chance recalibrated — LIVE (ae4df0b4, reworked in
   a081c75f).** Day-level chance goes through hindcast-fitted maps
   (`forecast/fit_daycal.py` → `forecast/out/daycal.json`, version 3), keyed by
   cycle-hour bucket and area. Peak hourly chance and expected hours sit beside
   the verdict. Pooled check at 50%+ (shown / observed): 09Z 0.619 / 0.556
   (n 252), 12Z 0.638 / 0.581, 15Z 0.631 / 0.588, 18Z 0.644 / 0.575, 21Z
   0.647 / 0.605; evening cycles 03Z 0.704 / 0.617, 06Z 0.722 / 0.647.
2. **CHASE refuses a bad live feed — LIVE (ae4df0b4).** `app/src/feed.ts`
   reads the feed by column name and refuses an HTTP error, a layout change, a
   short or stale file, missing visibilities, or a stall of the chase
   airports' own reports. Banner "LIVE FEED DOWN. THIS BOARD IS NOT CURRENT."
   with the real observation age; retry every 60 s.
3. **Hourly planner, dated days, plan age, verification status — LIVE
   (a081c75f, 2026-11-25 16:06Z).**
   - `forecast.yml` rebuilds the planner payload on every hourly tick, reads
     it back from KV and logs each build to R2 (`deploylogs/`). A failed
     build still uploads the issuance, still bakes when owed, and ends red.
   - Days are labelled from a service day (UTC date of build time minus
     10 h); the labels flip at 10:00Z. `meta.format` is 2.
   - The screen prints when the plan was built, from which cycle, and its
     age; amber and red states as it ages.
   - Day 2 has no day-level chance from any cycle hour November to February
     (it failed its check); it shows expected hours, peak hour and window.
   - A chance a cycle cannot make is carried by date from a payload under
     24 h old and is marked carried.
   - **Central Valley** fields use their own area map, which stops at
     22–23%. Under a peak hour of 25%+ the one-day panel says NO VERDICT.
     Central Valley days with a peak hour at 50%+ fogged 39% of the time
     (n 56). **West Coast** keeps the pooled number with its record (from
     00Z–06Z cycles it ran 23–27 points high at 50%+).
   - WHEELS UP prints the chance of the hour the launch reaches, not the
     forecast's peak.
4. **Replay Nov 3–24 and fix the bar check before Dec 1 — NOT STARTED** (not
   yet asked for). Barcheck needs R2 pagination and a memory fix first.
5. **LED approach lights — LIVE (a081c75f). Phone alerts — BUILT, OFF.**
   - `pipeline/build_chase.py` reads the FAA CSV tables by header name and
     writes an `led` block to chase.json: cycle 2026-10-29, 47 airports,
     54 runway ends (35 airports / 42 ends on the chase board; 3 ends are
     LED + IR; hand-curated rows live in `pipeline/data/led_ir_curated.csv`). The monthly
     reference run picks up new installs. Its first run on the new builder
     (e17f0dc2, 2026-12-04) built from the 10/29 cycle again, because the
     FAA's API still labelled it current: fixed in c152c4ef (see "Released
     2026-12-07").
   - LED tick in the top bar: rings, board tags, show all / avoid / only.
   - Phone alerts: code is in `cron/` (five-minute trigger, Pushover). **The
     Worker has NOT been redeployed**: production still runs the previous
     Worker code. **Owner's decision 2026-11-28: no paid push service, so
     alerts stay off.** They would come with the iPhone app, or by a
     no-cost channel if asked for. What switching on would take, for the
     record: Pushover account, `cd cron && npx
     wrangler@4.167.0 deploy` (between hh:52 and hh:08), `wrangler secret put
     PUSHOVER_TOKEN` and `PUSHOVER_USER`, write the board with
     `cron/make_board.mjs`. See `cron/README.md`. A Worker rollback is a
     deploy of the old `cron/` directory, not `wrangler rollback` (that
     leaves the new trigger on old code).

Checked before release by five independent reviewers, a fixer and a verifier
(2026-11-25): four issues found and closed (a day map that had lost an area
loaded cleanly; `main()` and `gefs_live()` had no test; WHEELS UP printed a
peak that could be behind the clock; a Central Valley base could read SCRAP
beside a 56% peak hour). 167 Python and 128 node tests pass.

Checked on the live site after release (2026-11-25 16Z–18Z): three hourly
plans matched an independent recomputation at all 937 airports; a rebuild
from the released commit reproduced the live plan exactly; a real browser
compared 18,495 values on the DEPLOY screens with the API responses and found
no mismatch; the hourly rebuilds and the watchdog (22 ok lines) ran green.
Not yet seen live: the 10:00Z day flip and a carried chance.

**Released 2026-12-07 — the monthly FAA fetch takes the cycle in effect**
(owner's go 2026-12-07, "Yes, fix it", then "yes, commit and push it";
c152c4ef; pushed, **not yet run in CI**):
- What was wrong: `pipeline/fetch_nasr.py` took whatever the FAA's APRA API
  labels "current". Read on 2026-12-07, APRA still said 10/29 for NASR and
  for CIFP, eleven days into the 11/26 cycle (faa.gov listed 11/26 as
  current and 12/24 as preview). The December reference run (e17f0dc2,
  2026-12-04) built chase.json from 10/29 again.
- Now: it asks APRA for "current" and "next" and takes the newest edition in
  effect by date (0901Z on its date). It fails, before any download, when
  that edition is 28 or more days old, when nothing listed is in effect, or
  when NASR and CIFP are different cycles. A red reference job can now mean
  "APRA is behind, run it again later"; the old code passed on an old cycle.
- Checked: 18 tests in `test_fetch_nasr.py` (7 new; the new date tests fail
  with the date rule taken out). A live run on 2026-12-07 took 11/26 for
  both products, with tables dated 2026-11-26 and an LED list identical to
  the committed one (47 airports, 54 ends).
- Not done: no reference run was started. The next scheduled one is
  2027-01-03 and should take the 12/24 cycle, whose remarks add five LED
  ends (KMIA 26L, KHSV 18L, KOKC 17R, KSRC 01, KWDG 35; read from the posted
  12/24 zip on 2026-12-07). `gh workflow run reference.yml` would fetch
  11/26 now: same LED list; its other NASR/CIFP differences were not looked
  at.

**Released 2026-12-01 (afternoon) — security sweep, DEPLOY bases, CSP**
(owner's go: "go ahead with the backfill now. then the sweep", "fix the
code items from the sweep", "go ahead with the CSP restructure too",
"enforce the CSP once the console is clean", and the KDLS report):
- Palm Beach history backfill, dd2c50e8 (deployed run 46718375234): IEM DJT
  2026-01-01..2026-11-15 16:53 (7,625 hourly reports, cut at the window's
  own end so nothing else moved); KPBI coverage 91.9% -> 99.9%, causes FG
  77%. Every other airport byte-identical. classified.parquet re-uploaded
  to R2 (283,116,545 bytes, size verified by the CF API listing).
- The sweep (7 read-only auditors, each finding refuted or confirmed): no
  advisory against anything shipped or installed in CI (npm audit + OSV 0
  for app/ 115 packages and wrangler 4.167.0's 133; CI pip pins 0); no
  credential anywhere in the public history (33,301 blobs). Confirmed and
  fixed in code, 0891fbcc: data text escaped at every HTML sink (app and
  bake); _fog.js visibility guard; /api/metar hours 1..6 and sorted ids;
  wrangler from a hash-checked lockfile (ci/) with a --version proof in the
  install step; workflow input/secret via env; HSTS includeSubDomains;
  .gitignore for the private exports. Local venv: pip 26.3, Pillow 13.0.0,
  pypdf 7.2.0.
- DEPLOY bases (owner: KDLS has no approach lights and was the #1 base): a
  base must pass the same saved CHASE filters as its fields. Live check:
  8 bases on the 1-day window, none without approach lights or off
  chase.json; KDLS nowhere. The pilot's own CHASE base is unchanged.
- CSP: no inline script but the hashed pages.dev redirect line; airport
  data in a JSON block; scorecard and 404 scripts in /fog/_scorecard.js and
  /fog/_404.js; script URLs fingerprinted (?v=). Ran report-only live after
  0891fbcc: no violation on the map app (DEPLOY, CHASE, NOW, a panel), an
  airport page, a city page, /fog/, the hub, lists, efvs, scorecard, about,
  methodology, 404s (a deliberate inline script WAS reported, so the console
  shows them). Enforced, 10a9020e.
- Checks: every new test fails on the old code; 24 test files + tsc pass;
  an adversarial release review (4 distinct findings confirmed: script
  cache-busting, the install-step binary proof, two escaping gaps; all
  fixed before release). First hourly run on the locked wrangler: green.

**Released 2026-12-01 — Palm Beach: the FAA and NOAA now file it as KDJT**
(owner's go 2026-12-01, "go ahead with the Palm Beach fix"; 6f011e33,
deployed by run 46696823128 at 17:07Z):
- What was wrong: the atlas knows Palm Beach as KPBI; FAA NASR (from the
  2026-07-09 cycle at the latest), CIFP (by 2026-08), the ILS Master (from
  the 2026-11-03 refresh), NOAA AWC METARs/TAFs and IEM file it as KDJT /
  DJT, and nothing translated. KPBI was never on the CHASE board or in
  DEPLOY; its page said "CAT I ILS · assumed / no ILS on record" with
  1,600 m floors; it had no live report anywhere (NOW layer, airport panel,
  /api/metar?ids=KPBI empty) and no TAF on its page; the verification log
  held no truth for it; the history fetch asked IEM for PBI and logged "up
  to date (0 new)". The only US atlas airport whose code changed (all 901
  swept against NASR and the live METAR cache).
- The fix: one table, `app/src/renamed_ids.json`, read by
  `pipeline/renamed.py`, copied in `app/src/renamed.ts`, the watchdog
  (FEED_ID) and `cron/src/fog.js` (AWC_ID), each copy pinned by a test. Ids
  are translated only on the wire; CIFP and the ILS Master are looked up by
  KDJT. KDJT and DJT find KPBI in both search boxes ("KPBI (KDJT)"),
  #KDJT opens it, /fog/kdjt and /fog/djt redirect, the page says "Filed as
  KDJT (FAA identifier DJT) …", data.json and /fog/index.json carry
  `filedAs`. The NBM still says KPBI (KDJT from it is accepted too).
- Checks before release: every new alias test fails on the old code
  (mutant runs; two pass-through guards pin unchanged behaviour by design);
  all 24 test files pass; tsc clean; four adversarial reviewers, 10 findings
  confirmed (one reported twice), all fixed or written down here. chase.json
  regenerated: KPBI added, nothing else (byte-identical to a rebuild);
  airports.json regenerated: KPBI only (ILS yes, LPV yes, 732 m, faa-nasr),
  all 3,497 detail files identical.
- Live checks: chase.json 938 / 901 US with KPBI's 6 ends; airports.json
  KPBI as above; /api/metar?ids=KPBI 5 reports labelled KPBI (rawOb "METAR
  KDJT …"); the four kdjt/djt paths 301 to /fog/kpbi/; /fog/kpbi/ shows the
  Filed-as line, the runway table and the TAF sentence, no "no ILS"; the
  airport panel reads "KPBI · RIGHT NOW · … normal ops"; the live feed read
  by the deployed feed.ts has KPBI (913 of 938 chase airports with a
  report); the run's R2 truth log has KPBI (16:39Z), the 15:25 one had not.
- KPBI's 2026 history: backfilled the same afternoon (dd2c50e8, see the
  block above). Its verification record starts from zero on 2026-12-01.

**Released 2026-11-30 — where the Canadian runway data comes from**
(owner's go 2026-11-30, "go ahead with the three wording fixes too"):
**LIVE (74f246ac, deployed 19:22:41Z by run 46493028096; checked on the
live site).**
- Before: every airport page with a runway table said "From FAA NASR /
  curated AIP Canada research", US or Canadian; chase.json `meta.source`
  said "Canada curated from AIP Canada/CFS"; the About page (README.md)
  said the chase filters come "from FAA NASR" and never named the Canadian
  fields.
- Three checker rounds then found the Canadian wording itself overclaimed,
  including the words released the day before (5c8a3f85: "hand-picked",
  "from CFS/CAP chart research") and two of my own drafts ("curated by
  hand", "checked by verifier agents"). What the record shows (July 2026
  session defb2cf2, research run wf_29c531b5-f09, 0a447d68, c44a4dbd;
  each point re-read from the primary record):
  - Chosen by a rule, not one by one: Travis asked for "along the border
    including nova scotia and … high-ish fog"; the 40 foggiest Canadian
    atlas fields with a reliable record south of 50°N, east of 67°W or at
    150+ fog h/yr were taken (July atlas); CYUX, CYPX, CYQK dropped with
    every end low. CYSP, CYLT, CYOA are out for low coverage.
  - Researched by AI agents, mainly from CFS pages (FltPlan mirror), NAV
    CANADA's LPV map (`approaches-with-lpv-minima.pdf`) and ILS
    flight-inspection list; no Canada Air Pilot approach chart was read
    (login-gated), so which end has LPV is mostly inferred: 70 ends carry
    LPV, 54 of them with LPV setting the 250 ft tier; end-specific evidence
    for at most 4.
  - Verifiers checked every CAT II/III, ALSF and RVR claim (40 ends, all
    with a verdict) and a few airports in full; 17 of the 37 airports have
    no verdict at all (CYAZ CYBK CYBX CYEN CYGQ CYGV CYNA CYPD CYPQ CYQA
    CYQI CYQZ CYRT CYRV CYXR CYXZ CYZS). Five ends researched "low" were
    kept as "med" after a verifier corrected them (CYQY 06/18/24/36, CYSB
    22).
  - All 111 lengths are OurAirports' (`ca_chase_runways.json`).
- Now, one set of facts on every surface: US airport pages "From FAA NASR
  (approach lights, length, RVR, ILS category) and FAA CIFP (LPV)"; the 37
  Canadian pages: chosen by fog hours, researched by AI agents mainly from
  the CFS and NAV CANADA's LPV map and ILS list, LPV end mostly inferred,
  lengths from OurAirports, low-confidence ends left out ("may not list
  every runway end"), not authoritative (no checking claim: most had
  none). `build_chase.SOURCE` = chase.json `meta.source` (the committed
  file's one string set by hand to it; the 12-03 refresh writes the same).
  README/About (selection rule stated; verifier scope stated), METHODOLOGY
  (full rule, verifier scope, the 17), the board note, the methodology
  panel and the curated badge's tooltip.
- Checks before release: every test file (build_pages 39/39 incl. the note
  on all 937 chase airports; build_chase incl. "the builder writes SOURCE";
  test_start's note case); each new test fails on its mutant (old wording,
  US/CA note swapped, "by hand" back, "every runway", a literal in meta,
  the old board note and methodology text); tsc; regenerating chase.json
  from the local 10-29 cycle gave the hand-set file byte for byte; scratch
  build in Chromium and Firefox at 1280 and 375 px: the note, the
  missing-list note, the methodology paragraph and 9 of 9 curated badges
  near CYHZ exact, self-recovery at 60 s, 0 page errors, no overflow.
- Live check (19:23–19:33Z): script `index-DIdCdwuD.js`, css and map
  worker byte-identical to a scratch build of 74f246ac; the live
  chase.json byte-identical to the commit (and to a fresh build from the
  10-29 cycle). Chromium and Firefox at 1280x800 and 375x812: loaded note
  and missing-list note exact in all four, none of the old words in the
  panel; self-recovery at 60 s; methodology paragraph exact in all four;
  10 of 10 curated badges on a CYHZ board carry the new tooltip; the
  /methodology/ and /about/ bullets, the CYHZ and KSFO runway notes and
  chase.json `meta.source` new; 0 page errors in 13 loads; no overflow at
  375 px. curl sweep: all 37 Canadian airport pages carry the Canadian
  note and 60 of 60 sampled US pages the US note, none with an old phrase.
  The 19:25Z hourly tick (run 46494983680) ran green on 74f246ac.

**Released 2026-11-29, later — the CHASE footnote** (owner's go
2026-11-29, "go ahead with the CHASE footnote fix"): **LIVE (5c8a3f85,
deployed 21:20:58Z by run 46310919672; checked on the live site).**
- Before: with `/data/chase.json` failed, the note under the board read
  "Infrastructure: FAA NASR + CIFP LPV; … US airports only — curated
  Canadian fields arrive in a later build." (no date), under the banner
  saying the list did not load; the list holds 37 curated Canadian fields.
  Now `chaseNote()` (main.ts): no list → "Minima heights are tier proxies,
  not chart DAs." only; a list → source, NASR date (no gap when there is
  none) and the Canadian sentence when the list holds a curated end
  (`meta.ca` > 0 or any `cur` end), else "This list has US airports only."
- The same false claim, fixed with it: the methodology panel's CHASE
  paragraph ("cover US airports only for now") and METHODOLOGY.md (the
  public /methodology/ page: "US airports only; a curated Canadian tier is
  planned").
- The truth checker found the old Canadian wording ("curated from AIP
  Canada/CFS research") too broad: the 111 Canadian runway lengths are
  OurAirports' (0a447d68; all 111 match `ca_chase_runways.json`), the
  research (c44a4dbd) covered lights, RVR and approach type from CFS / CAP
  charts, and the set is hand-picked: 37 of the atlas's 178 Canadian
  airports (border belt, Maritimes, the foggiest; CYYZ, CYVR, CYUL are not
  on it). The note, the methodology panel, the "curated" badge's tooltip
  and METHODOLOGY.md now say so. (Corrected 2026-11-30, see above: not
  hand-picked but chosen by a fog-hours rule; no CAP approach chart was
  read; AI agents did the research.)
- Checks before release: 31 test cases (the new one fails on e72d5f9c;
  five mutants each fail it, including the two that had passed the first
  version of the case: the date gap and a methodology line reworded to
  "US airports only."); tsc; three checkers (code, truth, rendered in Chromium and
  Firefox at 1280x800 and 375x812: missing-list note exact, self-recovery
  at 60 s with no tap, methodology paragraph, 0 page errors, no overflow).
- Live check (21:23–21:29Z): index.html, script `index-Aorg5UAG.js`, css
  and map worker byte-identical to a scratch build of 5c8a3f85. Chromium
  and Firefox at 1280x800 and 375x812: the loaded note and the
  missing-list note exact in all four; nothing in the missing-list panel
  says "US airports only", "later build" or "FAA NASR"; with the block
  lifted the note filled by itself at 60 s (no reload, no tap); the
  methodology panel's paragraph exact in all four; all 8 "curated" badges
  on a CYHZ board carry the new tooltip; the public /methodology/ bullet
  has the new words and none of the old; 0 page errors in 10 loads; no
  overflow at 375 px. The 21:25Z hourly tick ran green on 5c8a3f85.

**Released 2026-11-29** (owner's go 2026-11-28, "go on 1 and 2"; both in
74f3ab74, deployed 15:54Z by run 46280262275):
- **DEPLOY asks for the list of chase airports again by itself — LIVE.**
  Before: one failed request for `/data/chase.json` left an open planner at
  "BEST BASES 0 … Open DEPLOY again to retry" for as long as the pilot
  waited. Now an open planner asks again with each 30 s tick and at once
  when the link comes back (`online`, which also asks again for a failed
  plan), one request at a time, and draws its bases with no tap whoever
  brings the list (its tick, CHASE or the LED tick); an open CHASE board's
  settings are redrawn the same way. Nothing is asked for while the planner
  is closed. Words: chase.json is "the list of chase airports" (CHASE
  board: "CHASE AIRPORT LIST DID NOT LOAD. THERE IS NO BOARD."); "the
  airport list" is only `/data/airports.json`. The planner's line: "The
  list of chase airports did not load, so no base can be ranked. This page
  keeps trying by itself. Reload the page if this stays." (no interval: a
  request that hangs ends only at its 45 s limit, so new tries come 60 s
  apart). The board's line under its title no longer says "0 US airports
  … chase.json failed to load". The redraw does not move the map (a
  redraw the pilot did not ask for never does; see Owner decisions).
- **The page fits a phone — LIVE.** Before: 482–518 px wide on a 320–430 px
  screen, the search box off the right edge, the bottom bar's readout cut,
  "methodology & caveats" on the map's attribution, and on a phone DEPLOY
  and a CHASE base left the map on the world ("Map cannot fit within
  canvas"). Now (style.css phone blocks; `fitPadding()` in main.ts): the
  page is exactly the screen's width upright and on its side; the search
  box has its own row upright (beside the brand on its side), 16 px type
  so iOS does not zoom; results in two lines; the bottom bar in two rows
  40 px above the bottom (one row on its side); the methodology link clear
  of the attribution; an open panel covers the screen (also on its side,
  where it was 440 px beside the map), its × stays at the top while it
  scrolls and the next panel opens at its top; DEPLOY and a CHASE base fit
  the map between the top and bottom bars. The height clauses need a touch
  screen, so a desktop window of any size is unchanged.
- Checked before release: 21 test files (4 new cases in test_start.mjs, 30
  in all), tsc; three independent verifiers, a repair round for 8 findings
  (among them: short desktop windows were getting the phone layout; "every
  30 seconds" was false for a hanging request; the × scrolled away), and a
  recheck: desktop 41,976 boxes in Chromium and Firefox at 12 sizes,
  0 differences; phones 99 of 99 states the screen's width; healthy loads
  the same as a2b93a73 except the intended phone fit. The exact bundle in
  iOS Safari (simulator, iOS 27.2): page fits upright and on its side, no
  zoom on the search box, sticky ×, and DEPLOY with chase.json dropped
  filled its bases 30.8 s later with no tap.
- Live check (2026-11-29 15:56Z–16:36Z): the live script, stylesheet,
  worker and index.html are byte-identical to a build of 74f3ab74; none of
  the old lines are in the live script. 18 + 25 loads in Chromium and
  Firefox: one dropped chase.json → bases with no tap 30.2 s after the
  first request (desk, phone, Firefox); a hanging one → the line at 45 s,
  tries 75 s and 135 s, one at a time; 12 s offline → bases 0.14–0.19 s
  after the link came back; planner closed → no more requests; CHASE board
  settings redrawn 0.01 s after the LED tick brought the list. Phones: 120
  of 120 states the screen's width at 9 sizes, the × on top after 37 of 37
  real touch swipes and closing the panel 37 of 37 times, DEPLOY fitted at
  every size. Desktop with a mouse, live against a2b93a73 at 9 sizes
  (including 1280x480 and 1920x450): 14,265 boxes, 0 differences (Firefox
  3,170, 0). The 16:25Z hourly tick ran green on 74f3ab74.

**Released 2026-11-28** (four fixes, each built, checked at least two
independent ways before release, and checked again on the live site):
- **The planner, the board and airport pages no longer wait on the
  background map, and no panel is drawn from an airport list that is not in
  — LIVE (a2b93a73, 22:34Z).**
  - Before: the airport list, every map layer and the address route sat
    inside the map's `load` event, which needs the basemap (another
    company's server). With that host not answering, `#deploy`, `#chase`,
    `#rankings` and airport links opened nothing and said nothing (the list
    was never asked for in 33 of 33 such scenarios). DEPLOY or CHASE tapped
    before the list was in printed "no CHASE base set", "BEST BASES 0" and
    "No expected fog within range of any base" with a base saved and bases
    in fog (a false line in 36 of 66 failure scenarios; with tiles held
    30 s, for 30 s).
  - Now: the list is read on its own at page start (`app/src/airports.ts`),
    one request at a time. A failed read has a reason and is tried again
    after 5, 15 and 30 s, then every minute, and at once when a panel is
    asked for, the link comes back, the page is looked at again or the
    search box is entered. The limit is 45 s of silence, not the size of
    the download.
  - Rankings, CHASE, DEPLOY and an airport page asked for before the list
    is in open under their own title with "Loading the airport list…", or
    "The airport list did not load (reason). Still trying: this opens by
    itself when the list is in.", or, while the next read is on its way,
    "Loading the airport list… (the last try failed: reason). This opens by
    itself when the list is in." They fill by themselves. The search box
    and the NOW chip say the same instead of "no match" and "0 below CAT I".
  - The app's layers go on the map when the basemap's style is in, not at
    `load`. A style that fails, or has not answered in 20 s, is replaced by
    a plain dark background with the line "map background did not load ·
    reload to try again"; the airports, rings and markers are drawn on it.
  - If the map's own worker script does not load (measured: a 20 s loss of
    signal early in the load left the map empty for the visit), the line is
    "map did not load · still trying" and the workers are started again
    after 5, 15 and 30 s, then every minute; the line comes down when they
    answer.
  - Timers that fire late because the phone put the tab away start their
    wait again (without this, a tab away for 60 s during the load made the
    page download the list twice and give up the basemap).
  - `app/test/test_start.mjs` is new (22 cases); 21 test files in all.
  - Checked before release: a 565-scenario failure matrix gave 0 false
    lines and 0 page errors (138 of them run again on the final build,
    the same); a healthy load against the old build was the
    same in 81 of 81 states (panel text, layers and their order, requests;
    two parallel requests can swap places) and no panel is later (`#deploy`
    0.28 → 0.21 s on a fast link, 11.4 → 8.3 s on a slowed one). The exact
    build was opened in iOS Safari (simulator, iOS 27.2) before release.
- **NEXT 48 H list follows the clock; one forecast request at a time — LIVE
  (d38c58aa, 02:05Z).** Each line names its day, prints the chance of the
  window it shows, and drops hours that have ended. `plan.ts singleFlight`
  allows one `/api/forecast` request in flight, with a 60 s limit. Before
  this the live page could start a new request on every 30 s tick while one
  hung (55 requests in a 30-minute hang).
- **Public pages no longer quote a terminal forecast that has ended — LIVE
  (b70d8dfb, 04:44Z).** `taf_summary()` takes the build time. A TAF whose
  stretch (validity end, or issue + 30 h) is over is not quoted on the
  airport page, the city page, the hub or data.json; inside a running TAF a
  group that is over no longer sets the verdict, the lowest visibility or
  the start time; a fog group already running reads "already under way at
  page build (...)"; the stamp carries its date ("TAF issued 17:00Z 15
  Nov"). First bake: 320 of 2,637 TAFs had ended and were not quoted. The
  hub went from 160 TAF rows (10 issued more than 30 h before, the oldest
  on 27 October) to 144 (oldest 16.6 h). `forecast/test_build_pages.py` is
  new (35 tests).
- **The launch plan's 40% bar reads only hours the launch can still reach
  — LIVE (861a0258, 04:44Z).** `plan.ts launchWindow()` is the one rule for
  WHEELS UP, the verdict's launch note and every base row: only hours with
  a number, inside forecast hour 30, that the lead time can still make
  decide the peak, the window bar and the ranking. A base with nothing at
  40% in reach reads "no launch time yet". **Two things changed in what a
  row means:** "leave by" is now the latest departure that still arrives at
  an hour of 40% or more (it was the window's last hour; some rows read one
  hour earlier), and "too late for X" is said only while X still has such
  an hour ahead of the clock. `test_plan.mjs` has 47 tests.

Live check of the two later fixes (2026-11-28 04:47Z–06:16Z): the live
bundle is byte-identical to a build of 861a0258. DEPLOY panel in a real
browser: 1,719 states over two forecast issues, 1,243 WHEELS UP boxes and
7,795 named rows, none under 40%; an independent recomputation agreed with
every box (1,719 of 1,719) and every row (13,340 of 13,340). Public pages:
0 of 42 ended-TAF pages quote a TAF; 144 of 144 hub rows under 30 h old and
matching an independent reading of the raw TAF; 84 of 84 valid-TAF pages
give the right verdict (one page, OTBH, prints a wrong mist visibility
because AWC's decoder lost a group; see below). Hourly ticks and the
watchdog ran green after the release.

Live check of the basemap repair (2026-11-28 22:36Z–23:40Z): the live
script, stylesheet and worker are byte-identical to a build of a2b93a73.
36 loads of the live site in Chromium and Firefox, a base saved: a healthy
`#deploy` shows the waiting line and then the planner at 2.6 s / 1.7 s,
the list asked once per load, no map line. With the real basemap host
blocked the planner filled at 1.0 to 1.3 s, with the airports on the plain
background and the line (before the release nothing opened). With the
style never answering: planner at 1.0 s, plain background and line at
20.6 s. List held 8 s: the waiting line under the right title, in the
search box and on the NOW chip, then the saved base in the panel. List
answering 503 twice: the words above, retried 5.0 s and 15.0 s later,
never two requests at once, planner open by itself at 23.5 s. Worker
script cut once: the line at 1.6 s, the script asked again at 7.1 s, the
line down at 7.3 s and the dots drawn by 7.5 s. None of the old false lines at any
sample; 0 page errors; nothing reported under the report-only policy. iOS
Safari (simulator) opened the live `#deploy` and the map. The 22:50Z
watchdog and the 23:25Z tick ran green on a2b93a73.

Still open, known:
- Left as low by the CHASE footnote checkers (2026-11-29; all older than
  that fix, none built):
  - (Fixed 2026-11-30 in 74f246ac: the airport pages' "From FAA NASR /
    curated AIP Canada research", README's "from FAA NASR", and
    chase.json `meta.source`.)
  - With a panel open, the "methodology & caveats" link sits under it
    (z-index 5 under 10): close the panel first.
  - A failed chase.json load is asked for twice ~340 ms apart (the LED
    tick's shared request, then the board's read straight after).
  - chase.json carries no confidence per Canadian end; the badge cannot
    show high or medium (the words say "high- and medium-confidence ends
    only", which is what the build keeps).
  - Firefox (headless) at 375 px: the full-screen panel looks
    see-through (top bar and timeline show behind its text; Chromium is
    opaque; maybe headless rendering of backdrop-filter), and the cruise
    speed box's spinner covers its last digit ("25" of 250).
- Found by the 2026-11-30 source-wording checkers (older than that fix,
  none built; public-page wording is the owner's go):
  - Every airport page's footer ends "Sources: … · FAA NASR."
    (`build_pages.py` ~997), the 37 Canadian pages too (where FAA NASR
    supplies nothing and NAV CANADA research and OurAirports go unnamed)
    and every non-US page.
  - US pages credit LPV to "FAA NASR" in the Approaches fact and the
    capability sentence ("… LPV · FAA NASR"; 546 chase pages); LPV comes
    from CIFP (`data/us_lpv.csv`), and the new runway note says so. The
    label belongs after the ILS category only.
  - README/About: "3,394 airports" (3,497), "https://fog-atlas.pages.dev"
    (fogatlas.org), "(2016–2025)"; "CAT II/III capability: FAA CIFP for US
    airports" (it is the NASR ILS table); the "METHODOLOGY.md" link is
    relative and 404s on /about/ (should go to /methodology/).
  - KPBI not on the board: FIXED 6f011e33 (see "Released 2026-12-01").
  - 19 curated Canadian pages say "Approaches: CAT I ILS · assumed" while
    their runway table lists no ILS on any end.
  - The 17 Canadian airports with no verifier verdict, and the LPV ends
    whose end is inferred (54 ends where LPV sets the 250 ft tier), are
    shown like any other curated end; a verify pass, or showing an
    inferred LPV as airport-level, would make the board say less.
- Left as low by the 74f3ab74 checkers:
  - When the list of chase airports arrives late, the planner draws its
    bases but does not move the map to them (on a phone, × then shows the
    world view; tapping DEPLOY again fits). By design; see Owner decisions.
  - A chase.json request that hangs: new tries come 60 s apart (45 s limit
    + 30 s tick). The planner's line names no interval, so it is true.
  - The CHASE board's base-search box takes focus whenever the board's
    settings are redrawn (older behaviour). The list now arriving through
    the LED tick can trigger that redraw: on a phone with no base set, the
    keyboard may come up when the list arrives.
  - The LED tick saved on, with chase.json failing at start, is unticked by
    the failure; when the list later arrives the chip goes away but the
    tick stays off for that visit (the saved choice is kept). Older.
  - Phone on its side at 568x320 (first-generation iPhone SE): the search
    placeholder ends "search airport – ICAO, name,…"; at about 568x270
    (its page with Safari's bars) with all three chips up, the third chip
    lies on the bottom bar (it was worse before).
  - The built CSS writes the media queries in range form `(width<=640px)`,
    as the existing block already was: Safari before 16.4 (iOS 15 or
    older) ignores them and gets the old layout. A Vite build-target
    setting would change that.
  - Test gaps: of 30 broken copies 5 pass `test_start.mjs`; 2 are
    equivalent, 3 show only in a browser (the × back to absolute,
    `fitPadding()` always the desktop padding, the scroll reset after
    hiding); the browser runs covered the first two.
  - `/assets/maplibre-gl-worker-*.mjs` is served `max-age=0,
    must-revalidate` (the .js and .css 14400): a 304 round trip each load.
    An `/assets/*` cache rule in `_headers` would end it. Older.
- Basemap repair, left as low by its checkers:
  - After the map's line has come down inside a retry wait, a new worker
    failure in the same wait is not said until that wait ends: an empty
    map with no line for at most the rest of 5 to 60 s. It needs three
    faults in a row and restarts by itself.
  - Things taken off the map, or ticked, in the one frame in which
    MapLibre rebuilds its style (after a worker restart or a restored
    WebGL context) are lost until the next action of that kind: closing a
    board or planner, the marker of a closed airport page, NOW unticked,
    the ILS, LPV and LED ticks. What is put ON the map in that frame is
    now drawn. Same before the release.
  - The basemap is asked for once. After a failed style request (a short
    loss of signal is enough) or 20 s of silence it is not tried again in
    that visit; the line says to reload. Tiles that fail after the style
    is in are not said and not asked for again (seen on the live site
    2026-11-29: the link cut while the first five tiles were on their way
    left a map with no land for the visit, the planner and fog dots on
    black, no line).
  - Workers that report an error while only slow keep "map did not load ·
    still trying" up until the page's wait ends.
  - With the airport list failing and no panel open, nothing on screen
    says so. An address shaped like an airport code that is no airport's
    (`#ZZZZ`) opens a waiting panel that then shuts without a word.
  - DEPLOY and CHASE ask for their own files only after the airport list
    is in (5 to 10 s later than needed on a slow link; still earlier than
    before the release).
  - While the phone is offline each timed retry flips the waiting line to
    its "Loading…" words for 1 to 2 ms.
  - Test gaps: three broken copies that change behaviour pass
    `test_start.mjs` (workers the page started thrown away by MapLibre's
    own check; a set asked for after a rebuild drain drawn over a newer
    one). The real code passes the reviewer's own cases for all three.
- **Not yet seen on the real phone.** Safari's engine was run only in the
  simulator (healthy load, planner, board, map; the phone layout, the
  sticky ×, no focus zoom, DEPLOY's own retry). Worth one pass before
  12-08: open `fogatlas.org/#deploy` on weak data; switch away for a
  minute during the load and come back; once with airplane mode on for
  20 s just after the page appears; turn the phone on its side; type in
  the search box (the page must not zoom). Safari starts several map
  workers where the test browsers start one; the restart was measured
  only there.
- After one stalled or failed forecast request, the hourly section reads
  "Hourly forecast unavailable" until the 15-minute retry (a base-row click
  asks at once). Remedy idea: hand back the held copy when a refetch fails.
- At 17–30 kbit/s the plan refresh is cut off by its own 30 s limit, and
  `/data/persistence.json` (300 KB) holds the NEXT 48 H list back.
- Launch plan, all true by the rule but worth knowing:
  - The bold WHEELS UP time is for the first reachable hour of the window;
    the 40% can be met only by the later "peak" (221 of 1,239 boxes had a
    first-hour chance under 40; 4 of 585 under default filters).
  - It names the highest reachable chance, not the soonest launch.
  - "In the next 30 h" means forecast hour 30 of the cycle, 27 to 28.5 h
    from the clock in normal running.
  - It reads the first 12 fields in reach of a base; most bases have more.
  - A "too late for X" row can stay up to 15 minutes after it stops being
    true (it carries no expiry time), and names its last departure by
    weekday only, even when that was a day ago.
  - A tab opened before a release keeps the old rule until reloaded (no
    version check).
- Public pages, all older than the fixes:
  - **The TAF sentence's "through <time>" is the end of the forecast, and
    reads as the end of the fog.** KSAC: "dense fog from about Friday 11 pm
    through Saturday 4 pm" where the TAF clears it at 11 am. In 23 of 36
    fog sentences sampled the fog ends 3 h or more before that time.
  - **"Dense fog" is said for any visibility under 1 mile.** 25 of 144 hub
    rows rest on thunderstorm, snow, rain, haze or smoke groups with no FG
    or BR.
  - AWC's decoder sometimes loses a TAF group (3 of 5,335 records: OTBH,
    ENCN, MDBH) and the page follows the decode. A count of change groups
    in the raw text against the decoded groups flags exactly those three.
  - **The hub's "fog at the latest observation" has no age limit** (UHMD
    listed from a report 23 h 41 min old, time shown without a date).
    Airport pages show the last observation however old (HDAM: 18 days)
    under "updates live".
  - The public forecast sentence, the hub's peak column and the live line
    can name a peak hour already past at the build (CYHZ: "85% around 12
    am" at a 12:41 am build; 81% at 1 am was the next hour ahead).
  - Hub TAF rows print "TAF issued HH:MMZ" with no date; the "possible"
    list is cut at 80 rows, alphabetically by country, with no note.
  - A city page whose station's TAF was dropped still says the station has
    "its official terminal forecast".
  - A quoted TAF stands until the next daily bake; most reach their own
    end before then (the sentence does carry its issue date and end time).
  - METHODOLOGY.md line 121 and the hub summary still say "in the next ~30
    h"; the rule is now what is left of the TAF at the build.
  - VIDP's page gives two different fog seasons. `_headers` sends a
    Permissions-Policy feature Chromium does not know (`browsing-topics`;
    a console warning only).
- Test gaps the reviewers left as low: four broken copies of the launch
  code pass all 47 plan tests (for example taking the launch hour from the
  window's first hour, not the first hour in reach) and five of the TAF
  code pass all 35 page tests (for example a group starting exactly at the
  30 h horizon); a header comment in `test_plan.mjs` is out of date.
- The cron Worker does not retry a failed trigger: the 15:50Z watchdog run on
  2026-11-25 never started, during a GitHub Actions incident.
- The 7- and 14-day word can read SCRAP at a Central Valley base, because
  those day chances stop at 23%. Owner's call (below).
- A comment in `app/src/main.ts` (deployPick) still says Mountain West has
  its own map; it is on the pooled map.
- `forecast.yml`: the planner's "fetch the live payload" step has a 4-minute
  timeout and no `continue-on-error`; a hung KV read fails that tick and skips
  its planner build and bake gate until the next tick.
- No workflow runs the 21 test files; they protect a release only when run
  by hand. The watchdog never loads `/` or anything under `/assets/`, so a
  green watchdog says nothing about the app's script.
- A hand edit of `daycal.json` that changes (rather than removes) a value
  still loads.
- An airport page shows nothing where its "RIGHT NOW" line goes while
  `/api/metar` is slow (seen once, 3.5 s).
- The airport list reaches a browser as brotli, 985 KB on the wire; gzip
  of the same file is 798 KB. Nothing in the app chooses. The file carries
  a 12 x 24 grid for each of 3,497 airports that no panel needs to open.
- Each page loads two analytics beacons: the hand-written tag in
  `app/index.html` and one Cloudflare's edge adds (page views may count
  twice). Owner's choice which to keep.
- From the item 1–2 review: fitted-tier days 6–8 at 50%+ verified 32–38%
  and still count toward the multi-day GO; 14-day "CHASEABLE HRS" sums
  over every field in reach.
- `refresh_cat_nasr` must move to the FAA CSV tables before 2027-03-03.

Owner decisions open:
- Palm Beach (6f011e33): the page line "Filed as KDJT (FAA identifier DJT):
  the FAA and NOAA now file this airport under that identifier, and its TAF
  and METAR are quoted as filed" and the search label "KPBI (KDJT)": keep or
  reword. The display name stays "Palm Beach International Airport"
  (OurAirports); the FAA's name is a search synonym only. The JSON-LD still
  says icaoCode KPBI.
- Palm Beach 28R has a CAT I LOC/GS ILS the board does not credit (the
  ILS_FULL_CODES rule, now 70 ends): the board shows 28R as LPV only.
- 74f246ac's words: the site now says on its pages that **AI agents**
  researched the Canadian runway data (METHODOLOGY already said
  "agent-researched" for the international CAT I floors), that the LPV end
  is mostly inferred, and (METHODOLOGY) that 17 of the 37 airports had
  nothing re-checked. Keep, or reword.
- 74f3ab74's choices, each to accept or change: the planner's line "This
  page keeps trying by itself" (no interval named); when the list arrives
  late the planner does not move the map to its bases (one line to frame
  them when they first appear); on a phone on its side an open panel
  covers the whole screen (it was 440 px beside the map, with the top
  bar squeezed and the bottom bar half off screen); the methodology link
  sits in the bottom bar upright and at the bottom left on its side.
- The basemap repair's words and numbers, each to accept or change: the
  five new lines quoted under "Released 2026-11-28"; 20 s before a silent
  basemap is given up, and no second try of it in a visit; a map script
  that is gone for good is asked for once a minute and its line never says
  "reload".
- Accept or reverse the new meaning of "leave by" (latest departure that
  still reaches an hour at 40% or more). Reversing is a two-line change;
  the row would then drop its launch before its own printed time.
- Public-page wording and rules, each a go or no-go: name the fog's own
  end in the TAF sentence; say "dense fog" only for FG or BR groups; do
  not quote a TAF whose decode lost a group; an age limit (2 to 3 h) on
  the hub's "fog at the latest observation"; count only hours ahead of the
  build in the public forecast's peak; the date on hub TAF rows.
- Hand back the held forecast when a refetch stalls, so the hourly section
  does not go blank for 15 minutes.
- KMCC, KBAB and KSUU are filed as West Coast, so they show an uncapped day
  chance (KMCC 49%) beside capped Central Valley neighbours 7–9 nm away
  (KMHR 23%). The 2023–25 record does not support moving KMCC or KBAB; KSUU
  leans the other way. A move is a refit with `fit_daycal.py`, not a hand
  edit.
- Where the GO and MARGINAL bars sit (still 50% / 25%).
- What a Central Valley day should read when the capped day chance (22–23%)
  sits under a high peak hour: NO VERDICT today on the one-day view, SCRAP
  possible on the 7- and 14-day views.
- Evening cycles (03Z, 06Z) judged "from the build on" miss by about 10
  points; under that rule they would stop publishing a day-level chance.
- Mountain West is back on the pooled map under a rule added after the fact
  (an area map only where the pooled map failed and ran high).
- LOC/GS counted as an ILS on the CHASE board (69 ends, 13 airports).
- Curating KSNS 31, KTOP 13 and KOPF 9L as LED.
- Day 2 from 18–20Z cycles, March to October.
- Whether the public bar should count distinct fog hours.

## ★ 2026-11-24 audit — three silent outages found and fixed; what is still open
Travis plans live chase use from ~2026-12-08. An audit that day found three
things broken for three weeks with every workflow green:

1. **Forecast empty since 2026-11-03 18Z.** NOAA dropped the version token
   from the NBM station header (`NBM V5.0 NBH GUIDANCE` → `NBM  NBH GUIDANCE`);
   `parse_nbm.py` required it, matched 0 stations, and the engine published
   `{"airports": {}}` for 21 days: /api/forecast empty, 0 public forecasts
   baked, DEPLOY on climatology×CPC only, ~65 empty issuance logs. A local
   fix written 11-15 was never committed. FIXED 7bea01d4: tolerant header
   regex (also `build_truth.py`), the engine raises before writing/uploading
   when under half the stations parse (KV keeps the last good issuance),
   `build_deploy.py` annotates a thin NBE parse, watchdog checks 2/7/8 assert
   CONTENTS (≥600 airports in the issuance; ≥half the planner's airports on
   the calibrated tier day 1 and a forecast tier day 5; sampled public pages
   carry a calibrated forecast), `test_parse_nbm.py`.
2. **CHASE runway data garbage since 2026-11-03.** The 2026-10-29 NASR cycle
   widened APT.txt's pavement-classification field 11→16 chars, shifting every
   runway-end field 5 columns; `build_chase.py` read the old columns and the
   monthly CI refresh committed + deployed ends named "HIG"/"0R", ALS "TMRN",
   97% of ends in the no-approach tier. FIXED 3c940ef2: offsets are read from
   `Layout_Data/apt_rf.txt` (ships in the zip), and the build exits without
   writing when <90% of ends have a plausible identifier, >70% are tier 400
   or <15% match an ILS; chase.json rebuilt from the 10-29 cycle (937
   airports); `test_build_chase.py`.
3. **Coverage >100% on 1,864 airports since 2026-11-03**, because the CI
   re-export had the August parquet but no `out/window.json`. FIXED 3c940ef2
   with the quarterly METAR refresh (window through 2026-11-15, gates passed,
   parquet 283,086,159 bytes re-uploaded to R2) and `export_aggregates.py`
   inheriting the committed window.

Hardening shipped the same day: `npm audit fix` (0 advisories; Vite 8.3.8,
build + map verified in a browser), every workflow `pip install` pinned via
`.github/pip-constraints.txt`, wrangler pinned to 4.167.0, third-party text
(TAF/METAR/NWS) stripped of markup where it enters the bake
(`clean_upstream`), JSON-LD through `ld_json` (`</` guard), `app/public/_headers`
(HSTS, X-Frame-Options, Permissions-Policy, a REPORT-ONLY CSP).

**The rule this incident adds:** a producer that parses someone else's feed
fails when it extracts ~nothing and never overwrites the last good artifact;
every freshness check has a volume check beside it; parsers of third-party
formats read the layout the publisher ships instead of hard-coding it.

**Hourly is hourly again — DONE 2026-11-24 (7f884b95, 6360a925).** GitHub
was shedding the `25 * * * *` cron down to 3 runs/day (median gap 7.8 h). The
clock is now `cron/` → Cloudflare Worker `fogatlas-cron` (Cron Triggers
`25 * * * *` and `40 10 * * *`, no HTTP surface), which POSTs a
workflow_dispatch for `forecast.yml` with `force_bake=false`; its secret
`GH_PAT` is Travis's fine-grained token (Actions read/write, this repo only).
First tick 18:25:07Z → HTTP 204 → run started 2 s later → 17Z cycle live at
18:25:59Z. `force_bake` exists because that first tick also ran the full page
bake: a dispatch without the input still means "a person wants a redeploy".
Watchdog check 2 is now 4 h (one missed tick tolerated, two alarm). The
GitHub cron stays as a fallback. If the token is revoked or expires, ticks
log HTTP 401 in Workers Logs and the watchdog raises the issue; replace it
with `cd cron && npx wrangler@4.167.0 secret put GH_PAT`.

**Still open**
- The watchdog itself still runs on GitHub's shed cron (twice a day, hours
  late). The Worker could dispatch it too.
- **Verification hole 2026-11-03 → 11-24** (no forecasts logged; the Dec 1
  bar check will be thin). NOAA archives the bulletins, so the frozen
  calibration could be replayed over them. That is a replay, not live
  issuance: Travis decides whether it counts toward the bar.
- **Dec 3 reference run** is the first scheduled one with the new chase
  reader and gate; it will also meet the 2026-11-26 NASR cycle. Check it.
- **Travis, Cloudflare dashboard:** minimum TLS 1.2 (is 1.0), HSTS, DNSSEC,
  SPF `v=spf1 -all` + DMARC `p=reject` (the domain is spoofable today), one
  rate-limiting rule on `/api/*` (Functions share the Free plan's 100k
  requests/day), confirm the CI API token has no near expiry.
- **Travis, GitHub:** enable Dependabot alerts (Settings → Code security).
- **Security sweep 2026-12-01: DONE** (see "Released 2026-12-01
  (afternoon)"). Still open, owner-only (dashboard/account), all low:
  - the Cloudflare items just above (TLS 1.0 still accepted on www, no
    DNSSEC, no SPF/DMARC so the domain is spoofable, no /api/* rate rule);
  - the rate rule would not cover fog-atlas.pages.dev, which serves the
    same Functions on the same 100k/day quota: an account-level Bulk
    Redirect pages.dev -> fogatlas.org closes it (old <hash>.fog-atlas.
    pages.dev deployments stay reachable; deleting them is optional);
  - GitHub: Dependabot alerts + security updates and CodeQL default setup
    (covers Actions) are all off;
  - the business email is in the author line of 145 public commits:
    GitHub Settings -> Emails -> keep private + block pushes that expose it,
    then a noreply user.email in this repo (do not rewrite history);
  - zone HSTS then preload, once includeSubDomains has run cleanly.
- CSP: ENFORCED 10a9020e. After any change to scripts, map styles or a
  third-party host, check the console: a violation now BLOCKS.
- The CSP still reports nowhere (no report-to): violations are seen only in
  a visitor's console. A reporting endpoint would need a Pages Function.
- analyze_pilot.py picks "the last report in the hour" with no tie-break,
  and the raw archive has same-time duplicates (KPRX 6,035): every full
  re-analysis re-rolls ~120 of 259.7M hourly rows at ~18 stations. Add a
  tie-break (e.g. ORDER BY ts_utc DESC, vsby, ...) before the 2027-02-15
  quarterly refresh; that refresh will move those rows once.
- Actions still on Node-20-era majors (checkout@v4, setup-python@v5,
  cache@v4): a deprecation warning today, forced onto Node 24 and working.
- Pages deploy uploads 17,087 files; the Free plan cap is 20,000.
- PRs #3 (pytest suite + tests.yml) and #4 (README) from 2026-11-03 are
  unmerged; #3's parser fixtures predate the header change.
- bar_status.json still lists 235 public airports; 414 pass (ritual not run
  since 2026-08-16).

## ★ ROADMAP: iPhone app for fog chase + deployment (Travis, 2026-11-24)
Not started; queued behind the December chase-readiness work on the website.
A native iPhone app carrying the two tools Travis flies with:
- **CHASE** — the live board (in fog now / likely soon / quiet) around a base,
  with the same feed-health banner and real observation age as the site.
- **DEPLOY** — the tomorrow / 7-day / 14-day verdict, peak hourly chance,
  expected fog hours and wheels-up time, plus the LED approach-light marking.

Why native rather than the website on a phone: alerts that arrive with the app
closed and the phone locked (a browser tab cannot do that), the last good
board kept on the phone with its age shown when there is no signal on the
ramp, and a home-screen / Lock Screen view of tomorrow's verdict.

Ground rules to carry into the build:
- The app shows the SAME numbers as the site. It reads the site's endpoints
  (`/api/now`, `/api/deploy`, `/api/forecast`, `data/chase.json`) and never
  re-derives a probability on the phone.
- The same refusals apply: a dead, changed or stale observation feed is shown
  as such, never as "nothing in fog".
- The server-side fog check built for phone alerts (cron Worker) is the piece
  the app's own push notifications would take over.

Decisions for Travis before it starts: personal tool on TestFlight only, or a
public App Store listing; iPhone only, or iPad too (EFB use); which Apple
developer account it ships under.

## 0. CHASE Canada tier — DONE 2026-07-20 (shipped with CHASE V2)
Shipped same day as the rest of CHASE V2: Sonnet fleet researched the CAP/CFS
charts (147 claims confirmed, 8 refuted-and-corrected, 15 low-confidence ends
dropped), all five C060 probes passed with per-end precision. `chase.json`
carries 810 US + 37 CA airports (111 curated Canadian runway ends, `cur:1`
badges in the panel). Original design note kept below for the record.

Curated Canadian airports for the fog-chase board — border belt + Maritimes +
every high-fog Canadian field already in our rankings (CYQI 555 h/yr, CYYT 516,
CYHZ 395, CYHM, CYXU, CYQG…). Nav Canada publishes no NASR equivalent, so a
batched agent fleet (cheap model, AIP-curation recipe: per-claim sources,
planted probes, owner audit) researches per-runway ALS type, RVR sensors, and
ILS category from CAP charts / CFS. Output: `pipeline/data/ca_chase_curated.csv`
→ merged into `chase.json` with `curated` confidence badges in the panel.
NASR APT/CIFP re-download (`fetch_nasr.py`) now rides in the monthly
reference refresh CI (item 1, done).

## 0.5 DEPLOY "tomorrow" window (Travis, 2026-08-14) — DONE 2026-08-14
Add a **tomorrow** option beside "next 7 days / next 14 days" in the deploy
planner — a 1-day window that makes the panel a pure night-before board:
verdict + WHEELS UP + per-field peeks for the next ~30 h only. Completes the
funnel's full cycle (14d -> 7d -> tomorrow -> wheels-up).

## 1. Monthly reference-data refresh — DONE 2026-08-14 (GitHub Actions, no Mac)
`.github/workflows/reference.yml` runs monthly (3rd, 07:40Z) + on dispatch:
`fetch_nasr.py` (current-cycle NASR + CIFP; re-extracts when the zip is newer)
→ `refresh_reference.py` (ILS Master scraped from the aeronav reports page,
EGNOS xlsx scraped from the ESSP map page, CIFP LPV, NASR categories — rebuilds
the four reference CSVs only on content change) → `build_chase.py` → when the
minima/category CSVs changed, re-exports atlas aggregates against
`fogatlas-forecast/reference/classified.parquet` in R2 (re-upload that object
after any METAR refresh) → commits + `wrangler pages deploy`. Parsers were
validated by regenerating the committed CSVs to within verified real-world
cycle drift. Gotchas encoded in the scripts: COPTER ILS rows excluded from
CAT I floors; cat_curated universe = airports_full.csv US rows (AK/HI carry
NASR categories despite having no METAR archive); APRA needs Accept: json.

## 2. Quarterly METAR refresh — MACHINERY DONE 2026-08-15; needs a schedule
Incremental-append shipped in `fetch_iem.py` (per-station since-last-day fetch,
overlap-dropping append, full-fetch fallback, same-start batching; blacklist
only on full fetches). Window is dynamic end-to-end: analyze emits
`out/window.json`, export uses real window-hours for coverage, the app binds
the tagline/notes to it. First refresh ran 2026-08-15: data through
2026-08-15, +103 airports (see below). The refresh recipe (Mac, ~4h fetch +
~1h rebuild, all resumable):
  pipeline: fetch_iem --list airports_full.csv --batch 10 --pause 10 (then --sky)
  → analyze_pilot → analyze_persistence → export_aggregates (all --list
  airports_full.csv) → build_chase → copy airports/detail/persistence to
  app/public/data → forecast: build_truth (stations.json + climo) →
  build_pages → vite build + pages deploy → commit → re-upload
  pipeline/out/classified.parquet to R2 reference/ (reference CI contract).
SCHEDULED 2026-08-15: task `fogatlas-quarterly-metar-refresh` runs the recipe
on the 15th of Feb/May/Aug/Nov at 9am (quarter-anchored to the 2026-08-15
refresh; runs on next app launch if the Mac was closed), with plausibility
gates that hold the deploy on anomalies. CI-ification would need the 24 GB
raw archive synced to R2 — possible, not obviously worth it.

## 3. SEO / distribution — audit 2026-09-11, phase 3 shipped 2026-09-12
History: baked static answers + city pages + season sections (2026-08-15/16),
crawler-visible root identity (08-17), pages.dev JS hop (08-18), self-healing
bake gate + IndexNow (08-29 — IndexNow has returned HTTP 200 daily since).

**Audit verdict (six-lens, adversarially verified, 2026-09-11):** the site was
technically sound but invisible and unmeasured — a 52-day-old domain with
6,777 templated pages, one confirmed indexed page, zero inbound links, no
analytics on any baked page, a site-wide soft-404 (every unknown path served
the map shell with HTTP 200), a receipts page 28 days stale and contradicting
the cohort count, 65% of airport pages answering "will it be foggy tomorrow?"
with "No fog forecast feed exists", and GitHub's 60-day idle rule set to
disable every cron ~2026-10-28. Refuted along the way: "run the bar-check so
Central Valley airports carry percentages by tule season" — under the
pre-registered live bar (>=10 fog event-hours since 2026-07-21) they cannot
graduate before the Dec 1 ritual, whatever we do.

**Shipped 2026-09-12 (all in build_pages.py + workflows, riding the daily bake):**
- analytics beacon on every baked page; real `404.html` + `_redirects` (IATA
  → ICAO for covered airports, city aliases delhi/sydney/melbourne/bangalore…,
  lower-casing + full IATA map inline in the 404 page); `www` → apex 301 via a
  zone Redirect Rule (pages.dev stays canonical + JS hop — Pages can't host-match)
- every non-public page now leads with a climatology-first answer plus the
  airport's OWN terminal forecast (AWC TAF, attributed, fog/mist parsed, ~30 h
  horizon) and an age-stamped latest observation; public pages get a
  verification receipt line; "through Friday" now means the 36-h horizon end
- airport pages: ICAO/IATA in title/H1/JSON-LD, approach-capability + cause +
  EFVS + reliability facts as prose and FAQ, monthly hours table, tule-fog
  block (Central Valley), marine-layer honesty block + FAQ (SFO/OAK/SJC + SF
  city), breadcrumbs + hub/home links + nearby airports, og:image/twitter
  cards, snippet fixes (word-boundary truncation, capitalisation, "most of
  the year" seasons); city pages same chrome, Bangalore/Bengaluru merged,
  "Will it be foggy in Delhi tomorrow?" title alias
- new pages: /about/, /methodology/ (from README/METHODOLOGY.md), regions
  /fog/region/central-valley/ (tule fog) and /fog/region/north-india/,
  /fog/foggiest-airports/, /fog/foggiest-us-airports/ (quality-gated),
  /fog/cat-iii-airports/, /fog/cat-ii-airports/, /fog/efvs/; scorecard page
  rendered server-side from /api/scorecard (status line, pass table, stale
  warning) — no more hard-coded "shadow mode"
- machine layer: /fog/index.json + /fog/city/index.json, llms.txt to spec
  (absolute links, Optional section, "unverified p must not be quoted"),
  data.json schemaVersion/refreshCadence/validThrough/thresholdDefinition/
  currentObservation/capability/nearby, current robots tokens
- crawl: sitemap index (priority child = public cohort + their cities +
  demand cities + lists/docs; then airports; then cities) with honest lastmod;
  IndexNow submits only today's changed URLs and reports its real status
  (step fails the run AFTER the KV upload)
- pipeline health: watchdog.yml (twice daily: bake fresh, issuance <12 h,
  scorecard <40 d and refreshed monthly, every public airport has a receipt,
  key file, real 404, priority sitemap, about page, beacon → opens/updates a
  `watchdog` issue); barcheck.yml (1st of month: sync R2 logs → score →
  KV `scorecard` verified → commit shadow_report.json — the monthly ritual
  now only READS that file, no wrangler, no sandbox prompt); reference.yml
  timeout 45 → 120 min (09-03 run was killed at 45m17s); bake prints a
  page-uniqueness metric to the step summary

**Search Console read (2026-09-16) + response:** 6,584 indexed / 903 not on a
57-day-old domain — indexation is solved (the Oct 15 sitemap checkpoint is
retired). 3-month performance: 66 clicks, all long-tail place queries on
city/airport pages (CYTZ, Prince Rupert, Auckland, Prague…); Google tested
the site on the bare head terms "fog forecast" (3,633 imp, pos 6.0) and "fog
forecast tomorrow" (2,604 imp, pos 7.1) Sep 4–9 at 0.06% CTR and pulled
back. Shipped: /fog/forecast/ "Where will it be foggy tomorrow?" — the
location-less answer (verified ≥50% list, TAF dense-fog list by country,
fog-at-latest-observation list; daily; linked from every page). Decisions
taken: option C wording (keep guidance + TAF), CC BY 4.0 (in every data.json,
Dataset node, About, llms.txt), contact hello@fogatlas.org (published once
Email Routing is live — the zone token cannot create routing rules,
destination addresses or Email Sending: dashboard or token scope).
Cloudflare AI-bot policy confirmed Allow/Allow/Allow.

**Search Console read (2026-09-26):** 106 clicks / 11.9K imp over 3 months
(66 / 9.6K on 09-16 → ~4 clicks/day since, ~2% CTR on the long-tail place
queries that make up 5/6 of the new impressions); 6,680 indexed / 866 not.
Corrections + findings: the head-term audition never hit the homepage (8 imp
in the 09-16 export vs 7,244 on city pages, 2,682 on airport pages) — Google
LOCALISES "fog forecast" to the searcher's nearest city/airport page, which
is why the zero-click impressions came from IN/MX/EC/CO. The 467 "Alternate
page with proper canonical" are pre-09-12 URL shapes (unknown paths served
the map shell whose canonical is the homepage; www served duplicates) —
benign, shrinking on recrawl; 197+197 "currently not indexed" ≈ 5%, normal.
Named place queries sit at pos 7–10 (SF 7.6, Auckland 7.8, Casablanca 7.7,
Hamilton 8.7, Delhi 10.0) — only links move that. Bug found + fixed: the
SFO/OAK/SJC airport and SF/Oakland/San Jose city pages opened their meta
description, FAQ answer and OG text with the marine-layer caveat, so the
snippet for "fog forecast san francisco" (393 imp, 0 clicks) was a truncated
disclaimer — now forecast first, caveat second (38fa5e41, live-verified).
Bing Webmaster import done 2026-09-26; its home page immediately flagged
our IndexNow use as "batch mode" (one ~6,400-URL POST per day) — Bing's
guidance: don't re-submit the sitemap daily, IndexNow is for priority pages
at the moment they change — so ping_indexnow.py now submits only the
priority child's changed URLs (~540); long-tail pages ride the sitemap.
Sitemap submitted in Bing 2026-09-27; check Bing → IndexNow (warning
cleared?) + AI Performance after ~48 h.

**KPDX incident → NWS point forecast as a third attributed source (2026-09-27,
built by a 3-implementer workflow + a 31-agent adversarial review):** on 09-26
KPDX had 1/4–1/2 SM FG 14:31–15:53Z; the NWS Portland public forecast said
"Patchy fog before 8am", the NWS TAF said P6SM, NBM guidance and our
calibrated model gave 3–4% (R2 logs run_20260926T0142/0751/1313); the page
said "No fog signal in NWS guidance" — true of the National Blend, but it
reads as "NWS says no fog", and Google paired that stale snippet with the
live NWS one. Shipped: (A) wording names the product and threshold ("No
dense-fog signal (visibility under a mile) in NWS model guidance…"; bare
"NWS guidance" is gone everywhere); (B) forecast/nws.py + committed
forecast/nws_points.json (901 US airports → api.weather.gov gridpoints,
121 offices; needs User-Agent AND Accept-Encoding: gzip or the edge drops
the connection) fetch every US airport's NWS public point forecast per bake
(4 workers, 300 s budget, last-good nws_cache.json < 30 h in its own
actions/cache key, empty-200 treated as failure so it never poisons the
cache, ::warning:: when < half fetched); nws_summary quotes fog mentions
verbatim with resolved period labels ("Tonight" → "Friday night"), earliest
first + a later more-severe upgrade, verdict dense > widespread > areas >
patchy > fog (freezing/ice fog handled); shadow pages lead with "The NWS
Portland, OR forecast (issued 8:41 pm Friday) calls for patchy fog before
8am Saturday.", public pages append "also calls for…" or a stamped,
kind-aware Note that explains why NWS "fog" can differ from the vis<1-mile
percentage (green badge dropped when NWS says dense fog); "does not mention
fog through …" is stamped with the issue time; extra FAQ; data.json
forecast.nws + guidanceSource; hub section "Fog in the NWS public forecast"
(table capped 120, data.json full, availability flag when the layer is
absent); sentence-aware meta descriptions (snippet(): whole sentences ≤150,
tail only if it fits 158, "St. Louis" safe); daily nws_mentions.json → R2
nws/ (future "does 'patchy fog' become dense fog?" scorecard line);
watchdog check 6 asserts /fog/kpdx/data.json forecast.nws is present and
< 40 h old. forecast/test_nws.py 15/15. Non-US pages unchanged.

**"fog forecast" query cross-tab (GSC screenshots, 2026-09-27, 3 months):**
487 pages and 92 countries received impressions for the bare query, and
Google served the RIGHT local city page almost everywhere — Lisbon 221 imp
(Portugal 241), Guayaquil 219 (Ecuador 264), Bengaluru 150 + Chennai 113 +
Ahmedabad 77 + Mumbai 54 (India 551), Singapore 143 (=143), Balkanabat 121,
Minsk 105 (Belarus 124), Mexico City 93 (Mexico 224), Tivat 93, Vilnius 67
(Lithuania 130), Casablanca 67 (Morocco 79), Tbilisi 65, Yerevan 55, Sarajevo
54, Dublin 53, Ho Chi Minh City 52; US 534 imp spread thin across many pages.
Clicks: 2 (Auckland, from 4 imp) — every other row is 0. Reading: the
localisation is correct, the /fog/forecast/ hub is NOT what Google shows for
the head term (not in the top 20 pages), and the zero-click outcome is the
honest off-season snippet ("no fog" / climatology + TAF) doing its job —
these are non-US pages with no NWS point forecast, so the NWS build does not
change them. What would: fog season, position (links), and eventually the
Hindi/Spanish/Portuguese variants (India 551, Ecuador/Mexico/Colombia/Chile
~640, Portugal/Brazil 341 impressions on English pages). Still wanted from GSC: Performance → filter Query = "fog
forecast" → Pages + Countries tabs (which local pages Google auditioned, and
whether /fog/forecast/ has a row yet); the "Crawled – currently not indexed"
list; the new "generative AI features" report.

**Travis-only, time-critical:**
- BEFORE 2026-09-15: Cloudflare dashboard → fogatlas.org → Security →
  Settings → AI bot policy: allow Search + Agent (+ Training if you want
  CCBot). Cloudflare blocks AI crawlers by default on zones onboarded after
  July 2025 and changes defaults again on Sep 15; edge probes cannot see
  verified-bot blocks. Common Crawl has zero captures of fogatlas.org.
- DONE 2026-09-26: Bing Webmaster Tools import. Next Bing read (mid-Oct):
  IndexNow Insights + AI Performance — the only view of what Bing did with
  the daily submissions.
- Search Console, next pull: Performance → filter Query "fog forecast" →
  Pages + Countries (export both); Page indexing → "Crawled – currently not
  indexed" (export); the "generative AI features" report. Paste to Claude.
  Optional: service account → GSC_SA_KEY secret.
- Keep one real commit landing every <8 weeks (GitHub disables schedules in
  public repos after 60 idle days; barcheck.yml's monthly bot commit may or
  may not count). Optional: healthchecks.io ping after the deploy step.
- Decide: notes/decision-shadow-page-wording.md (A raw-NBM attributed / B
  hindcast admission / C keep guidance), a data license (CC BY 4.0
  suggested), a contact email for About / Organization JSON-LD.
- Send: notes/distribution-drafts-2026-09.md — two SF emails now, OPSGROUP
  mid-Oct, one Show HN late Oct, press after; never PPRuNe; Reddit only
  after reading each sub's rules yourself. Wayback "Save Page Now" on the
  four hub pages (zero captures exist).

**Later (gated on the GSC/Bing reads):** single-station city↔airport
canonical decision (96% of city pages restate one airport page); country /
US-state sub-hubs; per-page og:image cards (needs a rasterizer in CI); c8
phase 2 regions (Punjab, UAE, UK, Auckland, Melbourne, Atlantic Canada) +
/fog/season-2026/ story page; Hindi variant for ~40 IN/PK stations (only if
the English India pages index); weekly GSC/Bing API pull + urlInspection
census; Oct 15 checkpoint — if priority-sitemap indexation <30%, drop the
2,282 uncovered long-tail airports from the sitemap rather than add pages.

## Smaller candidates
- International LTS CAT I research pass: which runways have CHARTED LTS CAT I
  (EASA SA CAT I analog) minima — currently the HUD tier gets no credit abroad;
  agents would read eAIP IAC charts for LTS CAT I minima boxes (start with the
  top-40 already-researched airports)
- Next ~100 international airports' per-runway CAT I floors (agent pass #2;
  Vágar + Nalchik retry with better sources — skipped at low confidence)
- ~~Alaska + Hawaii absent from the METAR archive~~ — DONE 2026-08-15. Root
  cause: IEM serves AK/HI/territory stations under 4-letter ICAO, not the FAA
  local code; the wrong id blacklisted all 112 (incl. San Juan + Guam) on day
  one. Fixed in build_airport_list (local-code only for K-prefixed icaos),
  unblacklisted, full histories fetched. Atlas now 3,497 airports; Shemya
  PASY 375 h/yr (top-30 globally), St Paul 160, Barrow 198; Honolulu/San Juan
  ≈ 0 (clean negative controls). 90 new US chase fields; 102 new stations
  enrolled in shadow forecasts (NBM covers them).
- Route/mission view (origin–destination fog risk) from the original design
- Print-friendly briefing mode
