#!/usr/bin/env node
// Unit 56d (56d-10): the shadow phase machine's replay of the run tests. Runs test/run/*.test.js
// with MIRAI_PHASE_REPLAY set, so every compare after a step (src/run/phases.js, shadowStep) is
// written as one JSON line; then keeps each distinct move (the step, its outcome, nextStep's phase)
// with its count in test/run/fixtures/phase-replay.json, with the hash of nextStep and afterStep
// as they were. test/run/phases.test.js checks every move against the table, and refuses a fixture
// older than drive.js's nextStep/afterStep (run this script again then).
//   node scripts/phase-replay.mjs            (under caffeinate -i; two files at a time, alone on the Mac)
import { spawnSync } from 'node:child_process';
import { closeSync, mkdtempSync, openSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { driveHash } from '../test/run/phase-hash.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'mirai-phase-replay-'));
const file = join(dir, 'replay.jsonl');
const files = readdirSync(join(ROOT, 'test', 'run')).filter((f) => f.endsWith('.test.js') && f !== 'phases.test.js').map((f) => join('test', 'run', f));
// Two test files at a time (MIRAI_REPLAY_CONCURRENCY to change it): started all at once, the
// queue runs' 120 s limits were crossed by the load alone (58i, 2026-12-24), and a red run's
// moves may be missing.
const concurrency = Number.parseInt(process.env.MIRAI_REPLAY_CONCURRENCY ?? '2', 10) || 2;
// A limit per test (MIRAI_REPLAY_TEST_TIMEOUT, ms), so a hang is a failure, not a night (F288's loop
// hung the replay for 40 minutes, 2026-12-24); and the output live in a log (MIRAI_REPLAY_LOG, else
// in the temp folder, kept), one TAP line per test as it ends.
const timeout = Number.parseInt(process.env.MIRAI_REPLAY_TEST_TIMEOUT ?? '180000', 10) || 180000;
const log = process.env.MIRAI_REPLAY_LOG ?? join(tmpdir(), `mirai-phase-replay-${process.pid}.log`);
process.stdout.write(`phase replay: ${files.length} files, ${concurrency} at a time, ${timeout / 1000} s per test; live log: ${log}\n`);
const fd = openSync(log, 'a');
const r = spawnSync(process.execPath, ['--test', `--test-concurrency=${concurrency}`, `--test-timeout=${timeout}`, '--test-reporter=tap', ...files], { cwd: ROOT, env: { MIRAI_TEST_POWER: 'ac', ...process.env, MIRAI_PHASE_REPLAY: file }, stdio: ['ignore', fd, fd] });
closeSync(fd);
const failed = readFileSync(log, 'utf8').split('\n').filter((l) => /^\s*not ok /.test(l));
if (failed.length) process.stdout.write(`${failed.slice(0, 20).join('\n')}\n`);
let lines = [];
try {
  lines = readFileSync(file, 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l));
} catch {
  lines = [];
}
rmSync(dir, { recursive: true, force: true });
const moves = new Map();
for (const l of lines) {
  const key = `${l.expectedFrom}|${l.outcome}|${l.derived}`;
  const m = moves.get(key) ?? { from: l.expectedFrom, outcome: l.outcome, derived: l.derived, count: 0 };
  m.count++;
  moves.set(key, m);
}
const out = { schema: 1, source: 'test/run/*.test.js', drive_hash: driveHash(), tests_exit: r.status, compares: lines.length, moves: [...moves.values()].sort((a, b) => `${a.from}${a.outcome}${a.derived}`.localeCompare(`${b.from}${b.outcome}${b.derived}`)) };
// A red run is never recorded: the fixture stays as it was.
if (r.status !== 0) {
  process.stdout.write(`phase replay: run tests exit ${r.status}; the fixture is not written (${lines.length} compares seen)\n`);
  process.exit(1);
}
writeFileSync(join(ROOT, 'test', 'run', 'fixtures', 'phase-replay.json'), `${JSON.stringify(out, null, 2)}\n`);
process.stdout.write(`phase replay: ${lines.length} compares, ${moves.size} distinct moves, run tests exit ${r.status}\n`);
process.exit(r.status === 0 ? 0 : 1);
