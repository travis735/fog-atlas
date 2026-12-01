// What the security sweep of 2026-12-01 changed in CI and around it, held in
// place. No dependencies (git must be on the PATH):
//   node ci/test_ci.mjs
//
// - wrangler is installed from ci/package-lock.json, without install scripts,
//   and every call in the workflows runs that copy. Each call was
//   `npx --yes wrangler@4.167.0` (barcheck.yml: a global npm install): the
//   exact wrangler, but its dependency tree resolved fresh from npm on every
//   hourly run, in steps that hold CLOUDFLARE_API_TOKEN. The install step
//   then runs the locked wrangler and esbuild with --version, so a platform
//   binary npm skipped without an error fails that step (later on
//   2026-12-01), not every wrangler call after it.
// - No run: block pastes an input, an event field or a secret into its own
//   text: forecast.yml did, with inputs.force_bake and with the token itself
//   in its "gate on secret" test. They go through env, as reference.yml
//   already handed over allow_led_removals.
// - HSTS covers every subdomain (and stays off the preload list).
// - The report-only CSP's script-src has no 'unsafe-inline' (CSP restructure,
//   later the same day): app/index.html's one inline script, the pages.dev
//   redirect line, is allowed by its sha256 and nothing else inline is. The
//   baked pages are held to the same policy by forecast/test_build_pages.py.
// - The private files that sit in the repository folder are ignored, and no
//   tracked file becomes ignored.
// - The cron Worker's GH_PAT message names the same pinned wrangler.
//
// Every case read the files as they were before the fix and failed. Point it
// at another copy of the repository (workflows, .gitignore, app/public/_headers,
// app/index.html, cron/src with app/src/feed.ts, ci/) to see that:
//   CI_TEST_ROOT=/path/to/old/copy node ci/test_ci.mjs
// The tracked-file list and the expected wrangler version always come from
// this checkout.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE_REPO = fileURLToPath(new URL("../", import.meta.url));
const ROOT = process.env.CI_TEST_ROOT ? process.env.CI_TEST_ROOT.replace(/\/?$/, "/") : HERE_REPO;
const read = (path) => readFileSync(join(ROOT, path), "utf8");
const json = (path) => JSON.parse(read(path));
const WORKFLOWS = ["forecast", "reference", "barcheck", "watchdog"];
// the workflows that hold CLOUDFLARE_API_TOKEN and run wrangler
const WRANGLER_WORKFLOWS = ["forecast", "reference", "barcheck"];
// the one way a workflow may name wrangler: the locked copy, by an absolute
// path, because some steps `cd app` before they deploy
const LOCKED = "$GITHUB_WORKSPACE/ci/node_modules/.bin/wrangler";
const INSTALL = /^npm ci --prefix ci --ignore-scripts( |$)/;
// what each install step must run after npm ci, chained with && on the same
// line (2026-12-01): npm skips an optional platform package that fails to
// download and exits 0, and wrangler then fails at load in every later step
// (it requires workerd's binary when it starts); esbuild's binary is checked
// on its own. These make the install step itself fail.
const PROOF = [`"${LOCKED}" --version`, `"$GITHUB_WORKSPACE/ci/node_modules/.bin/esbuild" --version`];
const isInstall = (s) => s.run !== null && INSTALL.test(s.run.trim());
// the version this checkout pins, which every other mention must match
const PINNED = JSON.parse(readFileSync(new URL("./package.json", import.meta.url), "utf8")).dependencies.wrangler;

// ---- a reader for the part of the workflow YAML these checks need ----
// Jobs, their steps in order, and each step's name, if: and run: text. Not a
// YAML parser: it knows the layout these four files use (two-space jobs,
// "- " step items, "run: |" blocks or one-line runs) and the count of run:
// keys it found is compared with a plain count of the file, so a layout it
// does not know fails the test instead of passing it with nothing read.
function indentOf(line) {
  return line.length - line.trimStart().length;
}
function parseWorkflow(text) {
  const lines = text.split("\n");
  const jobs = {};
  let job = null, stepIndent = null, step = null;
  const startJobs = lines.findIndex((l) => /^jobs:\s*$/.test(l));
  assert.ok(startJobs >= 0, "no top-level jobs: key");
  for (let i = startJobs + 1; i < lines.length; i++) {
    const l = lines[i];
    if (!l.trim() || l.trim().startsWith("#")) continue;
    if (indentOf(l) === 0) break;   // the next top-level key
    let m;
    if ((m = /^ {2}([A-Za-z0-9_-]+):\s*$/.exec(l))) {
      job = m[1];
      jobs[job] = [];
      stepIndent = null;
      step = null;
      continue;
    }
    if (!job) continue;
    if (/^\s*steps:\s*$/.test(l)) {
      stepIndent = "pending";
      continue;
    }
    if (stepIndent === "pending" && /^\s*- /.test(l)) stepIndent = indentOf(l);
    if (typeof stepIndent !== "number") continue;
    if (indentOf(l) < stepIndent) {
      stepIndent = null;
      step = null;
      continue;
    }
    if (indentOf(l) === stepIndent && /^\s*- /.test(l)) {
      step = { name: null, if: null, run: null, line: i + 1 };
      jobs[job].push(step);
    }
    if (!step) continue;
    const key = l.slice(stepIndent + 2);   // the step's own keys sit two past the "- "
    if (indentOf(l) !== stepIndent + 2 && !(indentOf(l) === stepIndent && l.trimStart().startsWith("- "))) continue;
    if ((m = /^(name|if|run):\s?(.*)$/.exec(key))) {
      const [, k, v] = m;
      if (k !== "run" || !/^[|>][-+]?\s*$/.test(v)) {
        step[k] = v.trim();
        continue;
      }
      const body = [];
      let j = i + 1;
      for (; j < lines.length; j++) {
        if (lines[j].trim() && indentOf(lines[j]) <= stepIndent + 2) break;
        body.push(lines[j]);
      }
      const cut = Math.min(...body.filter((b) => b.trim()).map(indentOf));
      step.run = body.map((b) => b.slice(cut)).join("\n").replace(/\s+$/, "");
      i = j - 1;
    }
  }
  return jobs;
}
const workflow = (w) => read(`.github/workflows/${w}.yml`);
const runSteps = (jobs) => Object.values(jobs).flat().filter((s) => s.run !== null);

const tests = {
  "the workflow reader finds every run: block of the four workflows"() {
    for (const w of WORKFLOWS) {
      const text = workflow(w);
      // deeper than a job's key: forecast.yml's one job is itself named "run"
      const plain = text.split("\n").filter((l) => /^\s*(- )?run:/.test(l) && indentOf(l) > 2).length;
      const found = runSteps(parseWorkflow(text)).length;
      assert.ok(plain > 0, `${w}.yml: no run: key at all`);
      assert.equal(found, plain, `${w}.yml: the reader found ${found} run: blocks, the file has ${plain}`);
    }
  },

  "ci/package.json pins wrangler exactly, as a dependency, with no scripts"() {
    const pkg = json("ci/package.json");
    assert.equal(pkg.private, true, "private: true, so it can never be published");
    assert.deepEqual(Object.keys(pkg.dependencies ?? {}), ["wrangler"], "wrangler and nothing else");
    assert.match(pkg.dependencies.wrangler, /^\d+\.\d+\.\d+$/, "an exact version, no range");
    // devDependencies are skipped under NODE_ENV=production; this must always install
    assert.equal(pkg.devDependencies, undefined);
    assert.equal(pkg.scripts, undefined, "no scripts: nothing runs at install time");
  },

  "ci/package-lock.json matches it, and every package in it is pinned by hash from the npm registry"() {
    const pkg = json("ci/package.json");
    const lock = json("ci/package-lock.json");
    assert.ok(lock.lockfileVersion >= 3, `lockfileVersion ${lock.lockfileVersion}`);
    assert.deepEqual(lock.packages[""].dependencies, pkg.dependencies, "the lockfile's root asks for what package.json asks for");
    assert.equal(lock.packages["node_modules/wrangler"]?.version, pkg.dependencies.wrangler);
    const entries = Object.entries(lock.packages).filter(([k]) => k !== "");
    assert.ok(entries.length > 20, `only ${entries.length} packages: wrangler's tree is not in it`);
    for (const [k, v] of entries) {
      assert.ok(String(v.resolved).startsWith("https://registry.npmjs.org/"), `${k} resolves to ${v.resolved}`);
      assert.match(String(v.integrity), /^sha512-/, `${k} has no sha512 integrity`);
    }
    // the runner is ubuntu x64; with no install scripts, these must come from the lock
    for (const bin of ["@esbuild/linux-x64", "@cloudflare/workerd-linux-64"]) {
      assert.ok(lock.packages[`node_modules/${bin}`], `${bin} is not in the lock`);
    }
  },

  "every wrangler the workflows run is the locked one"() {
    let calls = 0;
    for (const w of WORKFLOWS) {
      workflow(w).split("\n").forEach((l, i) => {
        const t = l.trim();
        if (t.startsWith("#") || /^(- )?name:/.test(t)) return;   // prose, not commands
        for (const tok of t.match(/[^\s'"]*wrangler[^\s'"]*/g) ?? []) {
          assert.equal(tok, LOCKED, `${w}.yml line ${i + 1} runs ${tok}: ${t.slice(0, 100)}`);
          calls++;
        }
      });
    }
    for (const w of WRANGLER_WORKFLOWS) {
      assert.ok(workflow(w).includes(LOCKED), `${w}.yml never runs the locked wrangler`);
    }
    assert.ok(calls >= 15, `${calls} wrangler calls found; the three workflows had 15 on 2026-12-01`);
  },

  "each job installs the lock, without install scripts, before its first wrangler call"() {
    for (const w of WRANGLER_WORKFLOWS) {
      let users = 0;
      for (const [job, steps] of Object.entries(parseWorkflow(workflow(w)))) {
        // the install step's own `wrangler --version` is not a use of it
        const first = steps.findIndex((s) => s.run?.includes(LOCKED) && !isInstall(s));
        if (first < 0) continue;
        users++;
        const inst = steps.findIndex(isInstall);
        assert.ok(inst >= 0, `${w}.yml job ${job}: no step runs \`npm ci --prefix ci --ignore-scripts\``);
        assert.ok(inst < first, `${w}.yml job ${job}: the install (step ${inst + 1}) comes after the first wrangler call (step ${first + 1})`);
        // a gate on the install no stricter than the steps that need it
        if (steps[inst].if) assert.equal(steps[inst].if, steps[first].if, `${w}.yml job ${job}: the install's if: differs from its first user's`);
      }
      assert.ok(users > 0, `${w}.yml: no job runs the locked wrangler`);
    }
  },

  "each install step fails unless the locked wrangler and esbuild run"() {
    let found = 0;
    for (const w of WRANGLER_WORKFLOWS) {
      let here = 0;
      for (const [job, steps] of Object.entries(parseWorkflow(workflow(w)))) {
        for (const s of steps.filter(isInstall)) {
          here++;
          const run = s.run.trim();
          // one line: every part is joined by &&, so any one failing fails the step
          assert.ok(!run.includes("\n"), `${w}.yml job ${job}: the install step is more than one line: ${run}`);
          const [install, ...rest] = run.split(" && ");
          // nothing in the npm ci part may end or soften the chain (; || | &)
          assert.match(install, /^npm ci --prefix ci --ignore-scripts( --[a-z-]+)*$/, `${w}.yml job ${job}: ${install}`);
          assert.deepEqual(rest, PROOF, `${w}.yml job ${job}: after npm ci the step must run ${PROOF.join(" && ")}; it runs: ${run}`);
        }
      }
      assert.ok(here > 0, `${w}.yml: no install step`);
      found += here;
    }
    assert.ok(found >= WRANGLER_WORKFLOWS.length, `${found} install steps`);
  },

  "no run: block has an input, an event field or a secret pasted into its text"() {
    // A ${{ }} inside run: is spliced into the script before bash reads it, so
    // a value with a quote in it becomes code. The step outcome is one of four
    // words GitHub writes; anything else goes through env.
    const allowed = /^steps\.[A-Za-z0-9_-]+\.(outcome|conclusion)$/;
    const bad = [];
    for (const w of WORKFLOWS) {
      for (const s of runSteps(parseWorkflow(workflow(w)))) {
        for (const [, expr] of s.run.matchAll(/\$\{\{([^}]*)\}\}/g)) {
          if (!allowed.test(expr.trim())) bad.push(`${w}.yml step at line ${s.line} (${s.name}): \${{${expr}}}`);
        }
      }
    }
    assert.deepEqual(bad, []);
  },

  "forecast.yml's two gates read their values from env"() {
    const steps = runSteps(parseWorkflow(workflow("forecast")));
    const text = workflow("forecast");
    const gate = steps.find((s) => s.name === "gate on secret");
    assert.ok(gate, "no 'gate on secret' step");
    assert.match(gate.run, /\[ "\$HAS_TOKEN" != "true" \]/);
    assert.ok(text.includes("HAS_TOKEN: ${{ secrets.CLOUDFLARE_API_TOKEN != '' }}"), "HAS_TOKEN is not the secret's presence");
    const bake = steps.find((s) => (s.name ?? "").startsWith("bake gate"));
    assert.ok(bake, "no bake gate step");
    assert.match(bake.run, /\[ "\$GITHUB_EVENT_NAME" = "workflow_dispatch" \] && \[ "\$FORCE_BAKE" != "false" \]/);
    assert.ok(text.includes("FORCE_BAKE: ${{ inputs.force_bake }}"), "FORCE_BAKE is not the input");
  },

  "HSTS covers every subdomain and is not on the preload list"() {
    const lines = read("app/public/_headers").split("\n");
    const all = lines.findIndex((l) => l.trim() === "/*");
    assert.ok(all >= 0, "no /* block");
    const hsts = lines.slice(all + 1).find((l) => /^\s+Strict-Transport-Security:/i.test(l));
    assert.ok(hsts, "no Strict-Transport-Security header under /*");
    const parts = hsts.split(":").slice(1).join(":").split(";").map((p) => p.trim().toLowerCase());
    assert.deepEqual(parts, ["max-age=31536000", "includesubdomains"], `got: ${hsts.trim()}`);
  },

  "the CSP allows no inline script but app/index.html's redirect line, by its hash"() {
    const lines = read("app/public/_headers").split("\n");
    const all = lines.findIndex((l) => l.trim() === "/*");
    const found = lines.slice(all + 1).filter((l) => /^\s+Content-Security-Policy(-Report-Only)?\s*:/i.test(l));
    assert.equal(found.length, 1, `one CSP header under /*, found ${found.length}`);
    const [name, ...rest] = found[0].trim().split(":");
    // still report-only: enforcing is a separate step, taken after the live console is seen clean
    assert.equal(name, "Content-Security-Policy-Report-Only");
    const policy = Object.fromEntries(rest.join(":").split(";").map((d) => d.trim().split(/\s+/)).filter((t) => t[0]).map(([k, ...v]) => [k.toLowerCase(), v]));
    const src = policy["script-src"] ?? [];
    for (const bad of ["'unsafe-inline'", "'unsafe-eval'", "'unsafe-hashes'", "*", "https:", "data:"]) {
      assert.ok(!src.includes(bad), `script-src lists ${bad}: ${src.join(" ")}`);
    }
    assert.ok(!policy["script-src-elem"] && !policy["script-src-attr"], "nothing narrower overrides script-src");
    // the inline scripts in app/index.html that would run (data blocks never do)
    const html = read("app/index.html");
    const inline = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)]
      .filter(([, attrs]) => !/\bsrc\s*=/i.test(attrs) && !/\btype\s*=\s*["']?application\/(ld\+)?json/i.test(attrs))
      .map(([, , text]) => text);
    assert.equal(inline.length, 1, `app/index.html runs ${inline.length} inline scripts; the redirect line is the one allowed`);
    assert.match(inline[0], /^location\.hostname\.endsWith\("\.pages\.dev"\)&&location\.replace\("https:\/\/fogatlas\.org"/);
    const hash = `'sha256-${createHash("sha256").update(inline[0], "utf8").digest("base64")}'`;
    const hashes = src.filter((s) => s.startsWith("'sha"));
    assert.deepEqual(hashes, [hash], "script-src lists the hash of the redirect line's exact bytes, and no other");
    assert.deepEqual(src.filter((s) => !s.startsWith("'sha")).sort(), ["'self'", "https://static.cloudflareinsights.com"]);
  },

  ".gitignore keeps the private local files out and lets every tracked file in"() {
    const dir = mkdtempSync(join(tmpdir(), "ci-gitignore-"));
    try {
      // a scratch repository holding only the .gitignore under test; the
      // machine's own ignore files (global, system, ~/.config/git/ignore)
      // are shut out, or they could pass a .gitignore that lacks a line
      const none = join(dir, "no-excludes");
      writeFileSync(none, "");
      const env = { ...process.env, GIT_CONFIG_GLOBAL: "/dev/null", GIT_CONFIG_NOSYSTEM: "1" };
      const git = (args, input) => spawnSync("git", ["-c", `core.excludesFile=${none}`, ...args], { cwd: dir, input, env, encoding: "utf8" });
      assert.equal(git(["init", "-q", "repo"]).status, 0, "git init failed");
      writeFileSync(join(dir, "repo", ".gitignore"), read(".gitignore"));
      const ignored = (paths) => {
        const r = spawnSync("git", ["-c", `core.excludesFile=${none}`, "check-ignore", "--no-index", "--stdin"],
          { cwd: join(dir, "repo"), input: paths.join("\n") + "\n", env, encoding: "utf8" });
        assert.ok(r.status === 0 || r.status === 1, `git check-ignore failed: ${r.stderr}`);   // 1 = none matched
        return new Set(r.stdout.split("\n").filter(Boolean));
      };
      // what sat untracked in the folder on 2026-12-01, and the secrets' other names
      const privateFiles = [
        "Performance Reports/2026-11 search console.pdf", "Indexing/notes.md", "Social Media/post drafts.txt",
        "approaches-with-lpv-minima.pdf",
        "pipeline/fetch_metar_2026-11.log", "pipeline/fetch_sky_2026-11.log", "pipeline/rebuild_2026-11.log",
        "pipeline/rebuild_2027-01.log",
        ".env", ".env.local", ".env.production", "app/.env.local", ".dev.vars", "cron/.dev.vars", "app/.dev.vars.production",
      ];
      const got = ignored(privateFiles);
      assert.deepEqual(privateFiles.filter((p) => !got.has(p)), [], "private files .gitignore lets through");
      // every file this checkout tracks, plus the ones this fix adds; only the
      // one tracked file that was already ignored may match (climo.parquet,
      // force-added on purpose)
      const ls = spawnSync("git", ["-C", HERE_REPO, "ls-files"], { encoding: "utf8" });
      assert.equal(ls.status, 0, "git ls-files failed");
      const tracked = [...ls.stdout.split("\n").filter(Boolean), "ci/package.json", "ci/package-lock.json", "ci/test_ci.mjs"];
      assert.ok(tracked.length > 50, `${tracked.length} tracked files`);
      const hit = [...ignored(tracked)].filter((p) => p !== "forecast/out/climo.parquet");
      assert.deepEqual(hit, [], "tracked files the new .gitignore would hide");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  },

  async "the cron Worker's GH_PAT message names the pinned wrangler"() {
    const src = pathToFileURL(join(ROOT, "cron/src/index.js"));
    assert.ok(existsSync(src), `no ${src.pathname}`);
    const { dispatch } = await import(src);
    const quiet = [console.log, console.error];
    console.log = console.error = () => {};
    try {
      await assert.rejects(dispatch({ GH_REPO: "example/repo", GH_REF: "main" }, "25 * * * *"),
        (e) => {
          assert.match(e.message, /GH_PAT secret is not set/);
          assert.ok(e.message.includes(`\`npx wrangler@${PINNED} secret put GH_PAT\``), `message: ${e.message}`);
          return true;
        });
    } finally {
      [console.log, console.error] = quiet;
    }
  },
};

let failed = 0;
for (const [name, fn] of Object.entries(tests)) {
  try {
    await fn();
    console.log("ok  ", name);
  } catch (e) {
    failed++;
    console.log("FAIL", name, "-", String(e.message).split("\n").slice(0, 8).join("\n     "));
  }
}
console.log(failed ? `FAILED ${failed} of ${Object.keys(tests).length}` : `passed ${Object.keys(tests).length}`);
process.exit(failed ? 1 : 0);
