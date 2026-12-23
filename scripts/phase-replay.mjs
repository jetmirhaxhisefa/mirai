#!/usr/bin/env node
// Unit 56d (56d-10): the shadow phase machine's replay of the run tests. Runs test/run/*.test.js
// with MIRAI_PHASE_REPLAY set, so every compare after a step (src/run/phases.js, shadowStep) is
// written as one JSON line; then keeps each distinct move (the step, its outcome, nextStep's phase)
// with its count in test/run/fixtures/phase-replay.json, with the hash of nextStep and afterStep
// as they were. test/run/phases.test.js checks every move against the table, and refuses a fixture
// older than drive.js's nextStep/afterStep (run this script again then).
//   node scripts/phase-replay.mjs            (about 10 minutes; under caffeinate -i)
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { driveHash } from '../test/run/phase-hash.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const dir = mkdtempSync(join(tmpdir(), 'mirai-phase-replay-'));
const file = join(dir, 'replay.jsonl');
const files = readdirSync(join(ROOT, 'test', 'run')).filter((f) => f.endsWith('.test.js') && f !== 'phases.test.js').map((f) => join('test', 'run', f));
const r = spawnSync(process.execPath, ['--test', ...files], { cwd: ROOT, env: { MIRAI_TEST_POWER: 'ac', ...process.env, MIRAI_PHASE_REPLAY: file }, stdio: ['ignore', 'inherit', 'inherit'] });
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
writeFileSync(join(ROOT, 'test', 'run', 'fixtures', 'phase-replay.json'), `${JSON.stringify(out, null, 2)}\n`);
process.stdout.write(`phase replay: ${lines.length} compares, ${moves.size} distinct moves, run tests exit ${r.status}\n`);
process.exit(r.status === 0 ? 0 : 1);
