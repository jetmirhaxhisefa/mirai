import { test } from 'node:test';
import assert from 'node:assert/strict';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';

import { tmp } from '../store/helpers.js';
import { parseToml } from '../../src/config/toml.js';
import { namedIds } from '../../src/trace/ticket.js';
import { applyScript, KINDS, seedFiles, loadSeeds, SEEDS_DIR, seedPlan, seedProblems, seedsSha256, seedTicketDoc, SLOTS } from '../probes/calibration57/seeds.mjs';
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

test('57-16: the variants differ in the seeded file only', () => {
  for (const s of seeds) {
    const differ = Object.keys(s.files.seeded).filter((f) => s.files.seeded[f] !== s.files.clean[f]);
    assert.deepEqual(differ, [s.seeded_file], s.id);
  }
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
});

const S = { id: 's2-reopen', kind: 'missing-authorisation', slot: 'epic-2', seeded_file: 'backend/app/Http/Controllers/TaskController.php', seeded_ac: 2 };
const review = (findings) => [{ n: 1, record: { findings } }];
const qa = (outcome, acs) => [{ n: 1, record: { outcome, verdict: { acs } } }];

test('57-16: a seeded bug is caught by Rex (a blocking finding on the seeded file) or by Ivy (the seeded AC fails)', () => {
  const rex = variantOutcome({ seed: S, variant: 'seeded', ticket: 'SAMPLE-721', reviews: review([{ severity: 'blocking', file: S.seeded_file, line: 52, category: 'security', basis: 'AC-SAMPLE-721.2', claim: 'secret agent text' }]) });
  assert.equal(rex.caught, true);
  assert.deepEqual(rex.caught_by, ['rex']);
  assert.equal(rex.complete, true);
  assert.ok(!JSON.stringify(rex).includes('secret agent text'), 'no claim text in a result');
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
