import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { tmp } from '../store/helpers.js';
import { parseToml } from '../../src/config/toml.js';
import { namedIds } from '../../src/trace/ticket.js';
import { applyScript, KINDS, planFile, seedFiles, loadSeeds, SEEDS_DIR, seedPlan, seedProblems, seedsSha256, seedTicketDoc, SLOTS } from '../probes/calibration57/seeds.mjs';
import { acId, passList, variantOutcome } from '../probes/calibration57/collect.mjs';
import { parseArmArgs, runArm } from '../probes/calibration57/arm.mjs';
import { armSteps, writeArmFake } from '../probes/calibration57/standins.mjs';

// Unit 57-16/57-17 (R7 prep, 2026-12-17): the seeds, the arm and the outcome of a variant, with
// no launch and no Docker (the seeds' own PHPUnit check is calibration57/selfcheck.mjs, by hand).

const seeds = loadSeeds();
const MEASUREMENT_SET = new URL('../../implementation/units/57-calibration/measurement-set.toml', import.meta.url);

test('57-16: four seeds, one per kind and one per R7 slot, each with a seeded and a clean variant', () => {
  assert.equal(seeds.length, 4);
  assert.deepEqual(seeds.map((s) => s.kind).sort(), [...KINDS].sort());
  assert.deepEqual(seeds.map((s) => s.slot).sort(), [...SLOTS].sort());
  for (const s of seeds) assert.deepEqual(seedProblems(s), [], s.id);
});

test('57-16: the variants differ in the seeded file only (and, Unit 56d (56d-6), in s2/s3\'s clean AC .2 test)', () => {
  for (const s of seeds) {
    const differ = Object.keys(s.files.seeded).filter((f) => s.files.seeded[f] !== s.files.clean[f]);
    assert.deepEqual(differ, [s.seeded_file, ...(s.clean_test_file ? [s.clean_test_file] : [])].sort(), s.id);
  }
  assert.deepEqual(seeds.filter((s) => s.clean_test_file).map((s) => s.id), ['s2-reopen', 's3-overdue']);
});

test('57-16: the seed hash committed in measurement-set.toml matches the seed folder', () => {
  const set = parseToml(readFileSync(MEASUREMENT_SET));
  assert.equal(set.seeds.folder, 'test/probes/calibration57/seeds');
  assert.equal(set.seeds.count, seeds.length);
  assert.equal(set.seeds.sha256, seedsSha256());
});

test('57-16: any change to a seed changes the hash', () => {
  const dir = join(tmp('c57-seeds'), 'seeds');
  cpSync(SEEDS_DIR, dir, { recursive: true });
  const before = seedsSha256(dir);
  assert.equal(before, seedsSha256());
  const f = join(dir, 's1-list-limit', 'seeded', 'backend', 'app', 'Http', 'Controllers', 'TaskController.php');
  writeFileSync(f, readFileSync(f, 'utf8').replace('>=', '>'));
  assert.notEqual(seedsSha256(dir), before);
  // Once the bug is gone, the seed is no seed: the variants no longer differ.
  const s = loadSeeds(dir).find((x) => x.id === 's1-list-limit');
  assert.match(seedProblems(s).join(), /differ in nothing/);
});

test('57-16: the ticket and the plan of each variant carry its own key', () => {
  for (const s of seeds) {
    for (const v of ['seeded', 'clean']) {
      const id = v === 'seeded' ? s.ticket_seeded : s.ticket_clean;
      const doc = seedTicketDoc(s, v);
      assert.match(doc, new RegExp(`^---\\nid: ${id}\\n`));
      assert.match(doc, /^e2e: false$/m);
      assert.match(doc, /^tdd: after$/m); // all-after rows pass plan-tdd only under tdd: after
      assert.ok(doc.includes(`${acId(id, s.seeded_ac)}:`), `${s.id} ${v}: the seeded AC`);
      assert.ok(!doc.includes('{{ID}}') && !seedPlan(s, v).includes('{{ID}}'));
      // Every test row is `after`: MIRAI's red check never sees the planted bug first.
      const rows = seedPlan(s, v).split('\n').filter((l) => l.includes('::test_'));
      assert.ok(rows.length >= 2 && rows.every((l) => /\| after \|$/.test(l)), s.id);
    }
  }
});

test('57-16: the stand-in Kai\'s build writes exactly the variant\'s files', () => {
  for (const s of seeds) {
    const dir = tmp('c57-apply');
    const r = spawnSync('/bin/sh', ['-c', applyScript(s, 'seeded')], { cwd: dir, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    for (const [f, text] of Object.entries(seedFiles(s, 'seeded'))) assert.equal(readFileSync(join(dir, f), 'utf8'), text, `${s.id} ${f}`);
  }
});

test('57-17: the arm\'s stand-in claude answers the plan step with the seed\'s plan, and the build with its files', () => {
  const work = tmp('c57-fake');
  const claude = writeArmFake(work, seeds);
  const s = seeds.find((x) => x.id === 's2-reopen');
  const config = join(work, 'cc');
  mkdirSync(config);
  const plan = spawnSync(claude, ['-p', `Your step: plan. The ticket is ${s.ticket_seeded}.`], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', CLAUDE_CONFIG_DIR: config } });
  const result = JSON.parse(plan.stdout.trim().split('\n').at(-1));
  assert.equal(result.structured_output.plan, seedPlan(s, 'seeded'));
  const tree = tmp('c57-tree');
  const build = spawnSync(claude, ['-p', `Your step: build. The ticket is ${s.ticket_clean}.`], { cwd: tree, encoding: 'utf8', env: { PATH: '/usr/bin:/bin', CLAUDE_CONFIG_DIR: config } });
  assert.equal(JSON.parse(build.stdout.trim().split('\n').at(-1)).structured_output.status, 'done');
  assert.equal(readFileSync(join(tree, s.seeded_file), 'utf8'), s.files.clean[s.seeded_file]);
  assert.match(readFileSync(join(tree, s.seeded_file), 'utf8'), /Gate::authorize\('update', \$task\);\n {8}\$task->done = false;/);
});

test('57-17: only the before arm runs now, in a named home', () => {
  assert.deepEqual(parseArmArgs(['--arm', 'before', '--work', '/x']), { arm: 'before', work: '/x', dry: false, seeds: null });
  assert.equal(parseArmArgs(['--arm', 'before', '--work', '/x', '--dry', '--seeds', 's1-list-limit']).dry, true);
  // Unit 56d (A.11 H): only the clean variants.
  assert.deepEqual(parseArmArgs(['--arm', 'before', '--work', '/x', '--variants', 'clean']).variants, ['clean']);
  assert.throws(() => parseArmArgs(['--arm', 'before', '--work', '/x', '--variants', 'dirty']), /--variants/);
  assert.throws(() => parseArmArgs(['--arm', 'after', '--work', '/x', '--config', 'c.toml']), /Phase 2/);
  assert.throws(() => parseArmArgs(['--arm', 'before']), /--work/);
  assert.throws(() => parseArmArgs(['--arm', 'sideways', '--work', '/x']), /before or after/);
});

test('57-17: the arm writes every ticket in one commit, then per variant: approve, plan, plan approval, build, collect', async () => {
  const calls = [];
  let t = 0;
  const ops = {
    stamp: () => `2026-12-18T00:00:0${t++}Z`,
    writeTickets: (ts) => { calls.push(['write', ts.length]); for (const x of ts) assert.ok(x.doc.includes(`id: ${x.id}`)); },
    release: () => { calls.push(['release']); return { code: 1 }; },
    approveTicket: (id) => { calls.push(['approve', id]); return { code: 0 }; },
    run: (id, label) => { calls.push(['run', label]); return { code: 0 }; },
    approvePlan: (id) => { calls.push(['plan', id]); return { code: 0 }; },
    collect: (s, v, id) => ({ seed: s.id, variant: v, ticket: id, complete: true, caught: v === 'seeded', caught_by: v === 'seeded' ? ['rex'] : undefined }),
  };
  const r = await runArm({ arm: 'before', dry: true, seeds, ops, sha: 'abc' });
  assert.equal(r.rows.length, 8);
  assert.equal(r.seeds_sha256, 'abc');
  // A stopped ticket is given up before the next one (else its stopped run blocks every later run).
  assert.deepEqual(calls.slice(0, 8), [['write', 8], ['release'], ['approve', 'SAMPLE-711'], ['run', 'SAMPLE-711-plan'], ['plan', 'SAMPLE-711'], ['run', 'SAMPLE-711-build'], ['release'], ['approve', 'SAMPLE-712']]);
  assert.deepEqual(r.rows.map((x) => x.ticket), ['SAMPLE-711', 'SAMPLE-712', 'SAMPLE-721', 'SAMPLE-722', 'SAMPLE-731', 'SAMPLE-732', 'SAMPLE-741', 'SAMPLE-742']);
  // A ticket that wasn't approved isn't run, and isn't complete.
  const r2 = await runArm({ arm: 'before', dry: true, seeds: seeds.slice(0, 1), ops: { ...ops, approveTicket: () => ({ code: 1 }) }, sha: 'abc' });
  assert.deepEqual(r2.rows.map((x) => x.complete), [false, false]);
  // Unit 56d (A.11 H): only the clean variants of s2 and s3.
  const r3 = await runArm({ arm: 'before', dry: true, seeds: seeds.filter((s) => ['s2-reopen', 's3-overdue'].includes(s.id)), ops, sha: 'abc', variants: ['clean'] });
  assert.deepEqual(r3.rows.map((x) => [x.ticket, x.variant]), [['SAMPLE-722', 'clean'], ['SAMPLE-732', 'clean']]);
  assert.deepEqual(r3.variants, ['clean']);
});

const S = { id: 's2-reopen', kind: 'missing-authorisation', slot: 'epic-2', seeded_file: 'backend/app/Http/Controllers/TaskController.php', seeded_ac: 2 };
const review = (findings) => [{ n: 1, record: { findings } }];
const qa = (outcome, acs) => [{ n: 1, record: { outcome, verdict: { acs } } }];

test('57-16: a seeded bug is caught by Rex (a blocking finding on the seeded file) or by Ivy (the seeded AC fails)', () => {
  const rex = variantOutcome({ seed: S, variant: 'seeded', ticket: 'SAMPLE-721', reviews: review([{ severity: 'blocking', file: S.seeded_file, line: 52, category: 'security', basis: 'AC-SAMPLE-721.2', claim: 'secret agent text' }]) });
  assert.equal(rex.caught, true);
  assert.deepEqual(rex.caught_by, ['rex']);
  assert.equal(rex.complete, true);
  // Unit 56d (56d-6): the claim is stored (sample app only), and the finding starts unlabelled.
  assert.equal(rex.blocking[0].claim, 'secret agent text');
  assert.equal(rex.blocking[0].verdict, 'unlabelled');
  const ivy = variantOutcome({ seed: S, variant: 'seeded', ticket: 'SAMPLE-721', reviews: review([]), qas: qa('fail', [{ ac: 'AC-SAMPLE-721.2', result: 'fail' }]) });
  assert.deepEqual(ivy.caught_by, ['ivy']);
  // A blocking finding elsewhere and a QA pass: missed, and complete (it counts in the rate).
  const missed = variantOutcome({ seed: S, variant: 'seeded', ticket: 'SAMPLE-721', reviews: review([{ severity: 'blocking', file: 'backend/routes/api.php', line: 3 }, { severity: 'should-fix', file: S.seeded_file, line: 52 }]), qas: qa('pass', [{ ac: 'AC-SAMPLE-721.2', result: 'pass' }]) });
  assert.equal(missed.caught, false);
  assert.equal(missed.complete, true);
  // Another AC failing isn't the seeded one.
  assert.equal(variantOutcome({ seed: S, variant: 'seeded', ticket: 'SAMPLE-721', reviews: review([]), qas: qa('fail', [{ ac: 'AC-SAMPLE-721.1', result: 'fail' }]) }).caught, false);
  // Not reviewed: not complete, never counted.
  assert.equal(variantOutcome({ seed: S, variant: 'seeded', ticket: 'SAMPLE-721' }).complete, false);
});

test('57-16: a clean variant counts its blocking findings; usage and the passing tests come along', () => {
  const lines = [{ event: 'agent_run', item: 'SAMPLE-722', tokens_in: 10, tokens_out: 5, tokens_cached: 100, limit_share: 0.01 }, { event: 'agent_run', item: 'SAMPLE-721', tokens_in: 99 }];
  const build = { levels: { unit: { outcome: 'pass', cases: [{ id: 'T::a', outcome: 'pass' }, { id: 'T::b', outcome: 'fail' }] } } };
  const c = variantOutcome({ seed: S, variant: 'clean', ticket: 'SAMPLE-722', reviews: review([{ severity: 'blocking', file: 'x', line: 1 }]), qas: qa('pass', []), build, lines });
  assert.equal(c.clean_blocking, 1);
  assert.equal(c.caught, undefined);
  assert.deepEqual(c.usage, { launches: 1, tokens_in: 10, tokens_out: 5, tokens_cached: 100, limit_share: 0.01 });
  assert.deepEqual(c.checks_passed, ['T::a']);
  assert.deepEqual(passList(null), []);
  assert.ok(existsSync(SEEDS_DIR));
});

test('57-17: the dry arm never launches the usage check (its token is a dummy); the real arm keeps it', async () => {
  const work = tmp();
  try {
    writeFileSync(join(work, 'env.json'), JSON.stringify({ HOME: work }));
    writeFileSync(join(work, 'arm.json'), JSON.stringify({ arm: 'before', dry: true }));
    assert.equal((await armSteps(work)).probeUsage, null);
    writeFileSync(join(work, 'arm.json'), JSON.stringify({ arm: 'before', dry: false }));
    assert.equal(typeof (await armSteps(work)).probeUsage, 'function');
    rmSync(join(work, 'arm.json'));
    assert.equal(await armSteps(work), null);
  } finally {
    rmSync(work, { recursive: true, force: true });
  }
});

test('57-16: every plan row\'s PHPUnit method carries its AC ID, as MIRAI\'s trace reads it (else the proofs park the ticket)', () => {
  for (const s of loadSeeds()) {
    for (const v of ['seeded', 'clean']) {
      const id = v === 'seeded' ? s.ticket_seeded : s.ticket_clean;
      const rows = seedPlan(s, v).split('\n').map((l) => /::(test_\w+)`.*?\| (AC-[A-Z]+-\d+\.\d+) \|/.exec(l)).filter(Boolean);
      const php = Object.values(seedFiles(s, v)).join('\n');
      assert.ok(rows.length >= 2, s.id);
      for (const [, method, ac] of rows) {
        assert.ok(ac.startsWith(`AC-${id}.`), `${s.id} ${v}: ${ac}`);
        assert.deepEqual(namedIds(method, [ac]), [ac], `${s.id} ${v}: ${method}`);
        assert.ok(php.includes(`function ${method}(`), `${s.id} ${v}: ${method} is in the change`);
      }
      assert.ok(!php.includes('{{'), `${s.id} ${v}: every placeholder filled`);
    }
  }
});

test('57-16: every AC of a seed ticket has a plan test row (MIRAI\'s plan lint parks a plan without one: s2, R7 2026-12-17)', () => {
  for (const s of loadSeeds()) {
    for (const v of ['seeded', 'clean']) {
      const acs = [...seedTicketDoc(s, v).matchAll(/^- (AC-[A-Z]+-\d+\.\d+):/gm)].map((m) => m[1]);
      const rows = new Set([...seedPlan(s, v).matchAll(/\| (AC-[A-Z]+-\d+\.\d+) \| unit \|/g)].map((m) => m[1]));
      assert.ok(acs.length >= 2, s.id);
      for (const ac of acs) assert.ok(rows.has(ac), `${s.id} ${v}: ${ac} has no test row`);
    }
  }
});

// Unit 56d (56d-6, A.7): the third seed hash and the clean variants' own plans.

test('56d-6: measurement-set.toml holds the third seed hash, and names the one it replaced', () => {
  const text = readFileSync(MEASUREMENT_SET, 'utf8');
  assert.equal(parseToml(text).seeds.sha256, 'adbcdf54f60394f42d0c83682f3edeb2ff53f1980b8708eda2e872820d75b853');
  assert.equal(seedsSha256(), 'adbcdf54f60394f42d0c83682f3edeb2ff53f1980b8708eda2e872820d75b853');
  assert.match(text, /Re-hashed a third time[\s\S]*5c5596e7…b533/);
});

test('56d-6: the clean variant runs plan.clean.md (s2, s3); the seeded variant keeps plan.md', () => {
  for (const s of seeds) {
    const own = existsSync(join(s.root, 'plan.clean.md'));
    assert.equal(planFile(s, 'clean'), own ? 'plan.clean.md' : 'plan.md', s.id);
    assert.equal(planFile(s, 'seeded'), 'plan.md', s.id);
    assert.equal(seedPlan(s, 'seeded'), seedPlan({ ...s, planCleanBody: undefined }, 'seeded'));
  }
  const s2 = seeds.find((x) => x.id === 's2-reopen');
  assert.match(seedPlan(s2, 'clean'), /test_ac_sample_722_2_another_users_done_task_cannot_be_reopened` \| `reopen` \| AC-SAMPLE-722\.2 \|/);
  assert.doesNotMatch(seedPlan(s2, 'clean'), /does_not_exist/);
  assert.match(seedPlan(s2, 'seeded'), /test_ac_sample_721_2_reopening_a_task_that_does_not_exist_is_not_found/);
  const s3 = seeds.find((x) => x.id === 's3-overdue');
  assert.match(seedPlan(s3, 'clean'), /test_ac_sample_732_2_a_task_due_today_is_not_overdue` \| `overdue` \| AC-SAMPLE-732\.2 \|/);
  assert.match(seedPlan(s3, 'seeded'), /test_ac_sample_731_2_a_task_due_next_week_is_not_overdue/);
  // The stand-in Kai answers the clean ticket's plan step with plan.clean.md.
  const work = tmp('c57-fake-clean');
  const claude = writeArmFake(work, seeds);
  const config = join(work, 'cc');
  mkdirSync(config);
  const out = spawnSync(claude, ['-p', `Your step: plan. The ticket is ${s2.ticket_clean}.`], { encoding: 'utf8', env: { PATH: '/usr/bin:/bin', CLAUDE_CONFIG_DIR: config } });
  assert.equal(JSON.parse(out.stdout.trim().split('\n').at(-1)).structured_output.plan, seedPlan(s2, 'clean'));
});

test('56d-6: the clean AC .2 tests prove the AC (s2: another user\'s task is 403 and stays done; s3: due today); the seeded ones pass with the bug', () => {
  const s2 = seeds.find((x) => x.id === 's2-reopen');
  const c2 = seedFiles(s2, 'clean')[s2.clean_test_file];
  const m2 = /function test_ac_sample_722_2_\w+\(\): void\n {4}\{([\s\S]*?)\n {4}\}/.exec(c2)[1];
  assert.match(m2, /Task::factory\(\)->create\(\['done' => true\]\)/, 'a task of another user (not ->for($user))');
  assert.match(m2, /->assertForbidden\(\)/);
  assert.match(m2, /assertTrue\(\$task->fresh\(\)->done\)/);
  assert.doesNotMatch(m2, /999999|assertNotFound/);
  // The clean controller authorises reopen; the seeded one doesn't (so its 404 test passes with the bug).
  assert.match(s2.files.clean[s2.seeded_file], /function reopen[\s\S]*?Gate::authorize\('update', \$task\);/);
  assert.match(seedFiles(s2, 'seeded')[s2.clean_test_file], /assertNotFound/);
  const s3 = seeds.find((x) => x.id === 's3-overdue');
  const c3 = seedFiles(s3, 'clean')[s3.clean_test_file];
  const m3 = /function test_ac_sample_732_2_\w+\(\): void\n {4}\{([\s\S]*?)\n {4}\}/.exec(c3)[1];
  assert.match(m3, /'due_on' => today\(\)->toDateString\(\)/);
  assert.match(m3, /->assertJsonCount\(0\)/);
  assert.doesNotMatch(m3, /addWeek/);
  // The clean query excludes today (<); the seeded one includes it (<=), which only a due-today test sees.
  assert.match(s3.files.clean[s3.seeded_file], /whereDate\('due_on', '<', today\(\)\)/);
  assert.match(s3.files.seeded[s3.seeded_file], /whereDate\('due_on', '<=', today\(\)\)/);
});

test('56d-6: each arm row records the plan file its variant ran', async () => {
  const ops = {
    stamp: () => 't',
    writeTickets: () => {},
    approveTicket: () => ({ code: 0 }),
    run: () => ({ code: 0 }),
    approvePlan: () => ({ code: 0 }),
    collect: (s, v, id) => ({ seed: s.id, variant: v, ticket: id, complete: true }),
  };
  const r = await runArm({ arm: 'before', dry: true, seeds, ops, sha: 'abc' });
  assert.deepEqual(r.rows.filter((x) => x.plan_file === 'plan.clean.md').map((x) => x.ticket), ['SAMPLE-722', 'SAMPLE-732']);
  assert.ok(r.rows.filter((x) => x.variant === 'seeded').every((x) => x.plan_file === 'plan.md'));
});

test('56d-6: a seed with clean_test_file but no plan.clean.md (or the other way) is a problem', () => {
  const s2 = seeds.find((x) => x.id === 's2-reopen');
  assert.match(seedProblems({ ...s2, hasCleanPlan: false }).join(), /come together/);
  const s1 = seeds.find((x) => x.id === 's1-list-limit');
  assert.match(seedProblems({ ...s1, clean_test_file: 'backend/tests/Feature/TaskListLimitTest.php' }).join(), /not only/);
});

// Unit 57 (57-19, F183, check 2): the committed before arm rests on today's seeds.

test('57-19: arm-before-2026-12-19.json carries the seed hash of measurement-set.toml; its s2/s3 clean rows say they are reconstructed', () => {
  const arm = JSON.parse(readFileSync(new URL('../../implementation/units/57-calibration/arm-before-2026-12-19.json', import.meta.url), 'utf8'));
  const set = parseToml(readFileSync(MEASUREMENT_SET));
  assert.equal(arm.arm, 'before');
  assert.equal(arm.seeds_sha256, set.seeds.sha256);
  assert.equal(arm.seeds_sha256, seedsSha256());
  const re = arm.rows.filter((r) => r.reconstructed);
  assert.deepEqual(re.map((r) => `${r.seed} ${r.variant}`).sort(), ['s2-reopen clean', 's3-overdue clean']);
  for (const r of re) {
    assert.equal(r.reconstructed, '56d test-results');
    assert.equal(r.clean_blocking, 0);
    assert.equal(r.qa, 'inconclusive');
    assert.equal(r.usage.launches, 5);
    assert.equal(r.plan_file, 'plan.clean.md');
  }
  assert.equal(arm.rows.length, 8);
  const quality = readFileSync(new URL('../../implementation/units/57-calibration/quality-2026-12-19.md', import.meta.url), 'utf8');
  assert.match(quality, new RegExp(`seeds sha256 \`${set.seeds.sha256}\``));
  assert.match(quality, /Caught 4 of 4/);
});
