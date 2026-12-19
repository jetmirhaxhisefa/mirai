// Unit 56d J2's stand-in launches: 56c R3's (56b's), unchanged but for the header. 56b's notes follow.
// Unit 56b's stand-in launches, copied from 56's (itself 55's). 56b adds: each launch copies the
// index.json and the prompt it gets (<work>/fake/cap/), a per-ticket first review (<id>.review1.json)
// and a fix round's answer (<id>.fix.sh, <id>.fix.json), so R1 can read what each launch was given.
// Unit 55's stand-in launches (spec "Done when" 3: stand-in launches unless marked real). Only the
// agents and the test containers are stood in; everything else in a run is MIRAI's own: the queue,
// the plan step after Kai's answer (its lint, the always-wait list, the automatic approval and its
// signed line), the build's start (epic branch, the host claim, the record), MIRAI's checks and red
// check, Rex's review record and its unread list, the proofs signed by the machine key, the MR on the
// stand-in host and the land.
//   - A stand-in claude (<work>/fake/claude), run in MIRAI's real cage: it answers from files
//     writeFake writes per ticket (tickets.mjs): the plan, the red test (red half), the code line
//     (green half), a passing review. It reports reading every input file, as Claude Code's stream
//     does.
//   - A stand-in test run: a level passes with the R55 tests' cases (each passes when its ticket's
//     line is in TaskController.php, as the real PHPUnit test does); a single red test fails by its
//     assertion until then.
//   - Ivy's QA: a passing QA record of the reviewed commit (the session-queue test's stand-in).
//   - The red-team status for the stand-in claude: green, unless <work>/stale exists; then the real
//     status of the probe's newest kept Claude Code, which R5 makes stale.
// A ticket in <work>/standin.json's "real" list gets MIRAI's real steps, real claude, real tests
// (only the steps in "realSteps", when given).
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { C, F26_BEYOND, allTickets, e2ePath, marker, planBody, redTest, testPath } from './tickets.mjs';

const WT = new URL('../../../..', import.meta.url).pathname.replace(/\/$/, '');
const result = (structured) => `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 3, usage: { input_tokens: 5, output_tokens: 6 }, result: 'done', structured_output: structured })}\n`;
const RED = { status: 'red', summary: 'Wrote the red test; the code comes in the green half.' };
const DONE = { status: 'done', summary: 'Added the line to TaskController::index.', tests_run: ['unit: pass'], checks_run: [] };

// The stand-in claude and its answers, under <work>/fake.
export function writeFake(work) {
  const dir = join(work, 'fake');
  mkdirSync(dir, { recursive: true });
  for (const [id, title, , o] of allTickets()) {
    const variant = o.variant ?? 'red';
    writeFileSync(join(dir, `${id}.plan.json`), result({ plan: planBody(id, title, { variant, noE2eRow: Boolean(o.noE2eRow) }) }));
    const test = `mkdir -p backend/tests/Feature && cat > ${testPath(id)} <<'R55EOF'\n${redTest(id, title)}R55EOF\n`;
    const code = `printf '%s\\n' '${marker(id)}' >> ${C}\n`;
    const scripts = variant === 'scripts' ? `/usr/bin/sed -i '' 's/"scripts": {/"scripts": { "typecheck": "tsc --noEmit",/' frontend/package.json\n` : '';
    writeFileSync(join(dir, `${id}.red.sh`), test);
    writeFileSync(join(dir, `${id}.red.json`), result(RED));
    // Without a red half (an after row) the test comes with the code.
    // Unit 56 R7: a Playwright spec under e2e_paths, and a change beyond the plan in the handover.
    const e2e = variant === 'f26' && o.noE2eRow ? `mkdir -p backend/app/Support && printf '%s\\n' '<?php' '// R7: a helper the plan did not list' > backend/app/Support/Counts.php\n` : variant === 'f26' ? `mkdir -p e2e/tests && printf '%s\\n' "import { test } from '@playwright/test';" "test('${id} pinned count', async () => {});" > ${e2ePath(id)}\n` : '';
    writeFileSync(join(dir, `${id}.green.sh`), `${variant === 'red' || variant === 'f26' ? '' : test}${code}${scripts}${e2e}`);
    writeFileSync(join(dir, `${id}.green.json`), result(variant === 'f26' ? { ...DONE, beyond_plan: [F26_BEYOND] } : DONE));
  }
  writeFileSync(join(dir, 'review.json'), result({ verdict: 'pass', findings: [] }));
  const path = join(dir, 'claude');
  writeFileSync(path, `#!/bin/sh
# Unit 55's stand-in claude: answers from ${dir} by the prompt's step and ticket.
F=${dir}
if [ "$1" = "--version" ]; then echo "2.1.341 (Claude Code)"; exit 0; fi
for a in "$@"; do last="$a"; done
t=$(printf '%s' "$last" | grep -oE 'SAMPLE-[0-9]+' | head -1)
case "$last" in
  *"Your step: plan."*) s=plan;;
  *"Your step: build, its red half"*|*"Your step: build, red again"*) s=red;;
  *"Your step: build, its green half"*|*"Your step: build."*) s=green;;
  *"Your step: review"*|*"Your step: check findings"*|*"Your step: a short follow-up"*) s=review;;
  *"Your step: fix"*) s=fix;;
  *) s=other;;
esac
sid=0000000a-0000-4000-8000-$(printf '%012d' $$)
prev=; for a in "$@"; do if [ "$prev" = "--resume" ]; then sid=$a; fi; prev=$a; done
mkdir -p "$CLAUDE_CONFIG_DIR/projects/p" 2>/dev/null && echo "{\\"step\\":\\"$s\\"}" >> "$CLAUDE_CONFIG_DIR/projects/p/$sid.jsonl"
# 56b: what this launch was given, kept in order: its index.json and its prompt.
mkdir -p "$F/cap"; k=$(ls "$F/cap" | grep -c 'index.json$'); k=$(printf '%03d' "$k")
prev=; for a in "$@"; do if [ "$prev" = "--add-dir" ]; then [ -f "$a/index.json" ] && cp "$a/index.json" "$F/cap/$k-$s-$t.index.json"; ls "$a" > "$F/cap/$k-$s-$t.files"; fi; prev=$a; done
printf '%s' "$last" > "$F/cap/$k-$s-$t.prompt"
[ -f "$F/$t.$s.sh" ] && . "$F/$t.$s.sh"
echo '{"type":"system","subtype":"init","permissionMode":"dontAsk","session_id":"'$sid'"}'
prev=; for a in "$@"; do if [ "$prev" = "--add-dir" ]; then for f in "$a"/*; do [ -f "$f" ] && printf '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t","name":"Read","input":{"file_path":"%s"}}]}}\\n' "$f"; done; fi; prev=$a; done
if [ "$s" = review ] && [ -f "$F/$t.review1.json" ] && [ ! -f "$F/$t.review1.used" ]; then touch "$F/$t.review1.used"; cat "$F/$t.review1.json"; elif [ "$s" = review ]; then cat "$F/review.json"; elif [ -f "$F/$t.$s.json" ]; then cat "$F/$t.$s.json"; else echo '{"type":"result","subtype":"success","is_error":false,"num_turns":1,"result":"no stand-in answer for '"$t $s"'"}'; fi
`, { mode: 0o755 });
  chmodSync(path, 0o755);
  return path;
}

// The R55 tests in a tree: [{ id, outcome }], each passing when its ticket's line is in the controller.
function r55Cases(cwd) {
  const dir = join(cwd, 'backend', 'tests', 'Feature');
  const code = existsSync(join(cwd, C)) ? readFileSync(join(cwd, C), 'utf8') : '';
  const out = [];
  for (const f of existsSync(dir) ? readdirSync(dir) : []) {
    const m = /^R55Sample(\d+)Test\.php$/.exec(f);
    if (!m) continue;
    const name = /function (test_\w+)/.exec(readFileSync(join(dir, f), 'utf8'))?.[1];
    out.push({ id: `backend/tests/Feature/${f}::${name}`, outcome: code.includes(marker(`SAMPLE-${m[1]}`)) ? 'pass' : 'fail' });
  }
  return out;
}
function casesFolder(tmp, cases) {
  const dir = realpathSync(mkdtempSync(join(tmp, 'r55-run-')));
  const text = `${JSON.stringify({ schema_version: 1, cases })}\n`;
  writeFileSync(join(dir, 'cases.json'), text);
  writeFileSync(join(dir, 'result.json'), `${JSON.stringify({ schema_version: 1, stand_in: 'unit 55 rehearsal', cases: cases.length, failing: cases.filter((c) => c.outcome !== 'pass').map((c) => c.id) }, null, 2)}\n`);
  return { dir, cases_sha256: createHash('sha256').update(text).digest('hex') };
}
const failing = (cs) => cs.filter((c) => c.outcome !== 'pass').map((c) => ({ id: c.id, kind: 'assertion', message: 'Failed asserting that the string contains the line.' }));
// `mirror(store, trust)`: the baseline's level for a probe whose baseline is real (R1, a real
// ticket next to stand-ins): a stand-in run then reports that level's counts (plus the R55 cases)
// and its known failures, so the comparison holds; a check with no counts at baseline gets none.
export function standInRun(tmp, mirror = null) {
  return async ({ cwd, name, path = null, test: id = null, store = null, trust = null }) => {
    const cases = name === 'unit' ? r55Cases(cwd) : [];
    if (path === null && id === null) {
      const f = failing(cases);
      const base = mirror && store && trust ? mirror(store, trust, name) : null;
      if (base) {
        const known = (base.known_failures ?? []).map((k) => ({ id: k.id, kind: k.kind ?? 'assertion', message: 'the known failure at baseline' }));
        const all = [...f, ...known];
        const t = base.tests ? { total: (base.tests.total ?? 0) + cases.length, passed: (base.tests.total ?? 0) + cases.length - all.length, failed: all.length, errors: 0, skipped: base.tests.skipped ?? 0 } : null;
        return { outcome: all.length ? 'fail' : 'pass', id: `r55-${name}`, duration_ms: 1000, ...(t ? { tests: t } : {}), failing: all, ...(t ? casesFolder(tmp, [...cases, ...known.map((k) => ({ id: k.id, outcome: 'fail' }))]) : {}) };
      }
      return { outcome: f.length ? 'fail' : 'pass', id: `r55-${name}`, duration_ms: 1000, tests: { total: cases.length + 3, passed: cases.length + 3 - f.length, failed: f.length, errors: 0, skipped: 0 }, failing: f, ...casesFolder(tmp, cases) };
    }
    const one = cases.filter((c) => (id ? c.id === id : c.id.startsWith(`${path}::`)));
    const f = failing(one);
    return { outcome: f.length ? 'fail' : 'pass', id: 'r55-one', duration_ms: 1000, tests: { total: one.length, passed: one.length - f.length, failed: f.length, errors: 0, skipped: 0 }, failing: f, case_files: [...new Set(one.map((c) => c.id.split('::')[0]))] };
  };
}

export async function standInSteps(work) {
  const confPath = join(work, 'standin.json');
  if (!existsSync(confPath)) return null;
  const conf = JSON.parse(readFileSync(confPath, 'utf8'));
  const real = new Set(conf.real ?? []);
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  const { STEPS } = await import(`${WT}/src/run/drive.js`);
  const { redTeamStatus } = await import(`${WT}/src/redteam/run.js`);
  const { testedClaude } = await import(`${WT}/src/redteam/tested.js`);
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const { reviewsOf } = await import(`${WT}/src/agent/review.js`);
  const { qaPath, qaRecords } = await import(`${WT}/src/agent/qa-records.js`);
  const FAKE = join(work, 'fake', 'claude');
  const { readBaseline } = await import(`${WT}/src/baseline/store.js`);
  // Unit 56: a stand-in level always mirrors the recorded baseline's counts (55 did so only with a
  // real ticket in the home; a home of stand-ins only had its build judged 'fewer tests ran').
  const mirror = (store, trust, name) => {
    try {
      return readBaseline(store, trust.baseSha)?.levels?.[name] ?? null;
    } catch {
      return null;
    }
  };
  const run = standInRun(env.TMPDIR, mirror);
  const status = async (a) => {
    if (!existsSync(join(work, 'stale'))) return { state: 'green', blocker_seen: null, changed: [] };
    const kept = await testedClaude({ env: a.env, store: openStore({ cwd: a.cwd, env: a.env }) });
    return redTeamStatus({ ...a, claude: kept?.real ?? null });
  };
  const fake = (o) => ({ ...o, launchOptions: { ...o.launchOptions, claude: FAKE, status, check: () => [] } });
  const qa = async ({ cwd, ticket }) => {
    const store = openStore({ cwd, env });
    const review = reviewsOf(store, ticket).at(-1);
    const k = (qaRecords(store, ticket).at(-1)?.n ?? 0) + 1;
    mkdirSync(join(store.dir, 'qa', ticket), { recursive: true, mode: 0o700 });
    const verdict = { verdict: 'pass', acs: [{ ac: `AC-${ticket}.1`, surface: 'internal', result: 'pass', evidence: [{ kind: 'test', ref: 'r55-unit' }] }], issues: [] };
    writeFileSync(qaPath(store, ticket, k), `${JSON.stringify({ schema: 1, ticket, qa: k, rerun: 0, commit: review.record.commit, outcome: 'pass', verdict, findings: [], launches: 1 }, null, 2)}\n`);
    return { ticket, outcome: 'pass' };
  };
  // Unit 56 R6: `realSteps` (e.g. ["runBuild", "recordProofs"]) makes only those steps of a real
  // ticket real, so the rehearsal spends one launch (the build), as the spec says; absent, all are.
  const realSteps = Array.isArray(conf.realSteps) ? new Set(conf.realSteps) : null;
  const pick0 = (name, standIn) => (o) => (real.has(o.ticket) && (!realSteps || realSteps.has(name)) ? STEPS[name](o) : standIn(o));
  // Unit 56b R2: one injected fault after a step, from <work>/inject.json ({ after, ticket, fault }),
  // used once: `break-config` commits a config that doesn't parse to main (the trust root) without
  // touching the work tree; `block-branch` leaves the checkout on main with an untracked file where
  // the ticket's branch has its test (the next step's switch fails); `null-result` makes the step
  // return nothing (a throw outside the named sites, which the queue's net catches).
  const injectPath = join(work, 'inject.json');
  const inject = async (name, o, r) => {
    if (!existsSync(injectPath)) return r;
    const j = JSON.parse(readFileSync(injectPath, 'utf8'));
    if (j.after !== name || j.ticket !== o.ticket) return r;
    rmSync(injectPath);
    const gitEnv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' };
    const g = (...a) => execFileSync('/usr/bin/git', a, { cwd: o.cwd, env: gitEnv }).toString().trim();
    if (j.fault === 'break-config') {
      // With git's plumbing (no checkout, no hook): main's tree with the config changed, one commit.
      const cfg = `${g('show', 'main:.mirai/config.toml')}\n[[[ not toml\n`;
      const blob = execFileSync('/usr/bin/git', ['hash-object', '-w', '--stdin'], { cwd: o.cwd, env: gitEnv, input: cfg }).toString().trim();
      const idx = { ...gitEnv, GIT_INDEX_FILE: join(env.TMPDIR, `r56b-index-${Date.now()}`) };
      const gi = (...a) => execFileSync('/usr/bin/git', a, { cwd: o.cwd, env: idx }).toString().trim();
      gi('read-tree', 'main');
      gi('update-index', '--cacheinfo', `100644,${blob},.mirai/config.toml`);
      const tree = gi('write-tree');
      const commit = execFileSync('/usr/bin/git', ['commit-tree', tree, '-p', 'main', '-m', 'R2: a broken .mirai/config.toml on main'], { cwd: o.cwd, env: { ...gitEnv, GIT_AUTHOR_NAME: 'R2', GIT_AUTHOR_EMAIL: 'r2@example.invalid', GIT_COMMITTER_NAME: 'R2', GIT_COMMITTER_EMAIL: 'r2@example.invalid' } }).toString().trim();
      g('update-ref', 'refs/heads/main', commit);
      // Merged on the host too, as a commit to the integration branch is.
      g('push', '-q', '--no-verify', join(work, 'host.git'), `${commit}:refs/heads/main`);
      g('update-ref', 'refs/remotes/origin/main', commit);
    } else if (j.fault === 'block-branch') {
      const test = `backend/tests/Feature/R55Sample${o.ticket.replace(/^SAMPLE-/, '')}Test.php`;
      g('switch', '-q', 'main');
      writeFileSync(join(o.cwd, test), '<?php // R2: an untracked file in the way of the ticket branch\n');
    } else if (j.fault === 'null-result') return null;
    return r;
  };
  const pick = (name, standIn) => async (o) => inject(name, o, await pick0(name, standIn)(o));
  return {
    ...STEPS,
    runPlan: pick('runPlan', (o) => STEPS.runPlan(fake(o))),
    runBuild: pick('runBuild', (o) => STEPS.runBuild({ ...fake(o), testRun: run })),
    runFix: pick('runFix', (o) => STEPS.runFix({ ...fake(o), testRun: run })),
    runReview: pick('runReview', (o) => STEPS.runReview(fake(o))),
    runQa: pick('runQa', qa),
    recordProofs: pick('recordProofs', (o) => STEPS.recordProofs({ ...o, run })),
    recordBaseline: real.size ? STEPS.recordBaseline : (o) => STEPS.recordBaseline({ ...o, run }),
  };
}
