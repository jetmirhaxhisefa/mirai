import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

import { finish, kindOf, probeHome, RESULTS } from './home.mjs';

// Unit 57 (57-54, F189): probe homes deleted on pass, their results kept; kept on failure. Runs on
// Ubuntu (a temporary base, no real home touched).

const base = () => realpathSync(mkdtempSync(join(tmpdir(), 'u57-home-')));
const HOME_MJS = fileURLToPath(new URL('./home.mjs', import.meta.url));

test('57-54: finish on pass copies the named results out first, then deletes the home (read-only parts too)', () => {
  const b = base();
  const home = probeHome('u57-r1', { base: b, span: true });
  assert.match(home, /\/\.mirai-probes-u57-r1-[A-Za-z0-9]{6}$/);
  assert.equal(kindOf(home), 'u57-r1');
  writeFileSync(join(home, 'results.json'), '{"ok":true}\n');
  mkdirSync(join(home, 'trust', 'x'), { recursive: true });
  writeFileSync(join(home, 'trust', 'x', 'f'), 'x');
  chmodSync(join(home, 'trust', 'x', 'f'), 0o400);
  chmodSync(join(home, 'trust', 'x'), 0o500);
  const r = finish(home, { ok: true, results: ['results.json'], stamp: 's1', say: () => {} });
  assert.equal(r.kept, false);
  assert.equal(existsSync(home), false, 'the home is gone');
  assert.equal(r.results, join(b, RESULTS, 'u57-r1', 's1'));
  assert.equal(readFileSync(join(r.results, 'results.json'), 'utf8'), '{"ok":true}\n', 'its result kept, outside the home');
});

test('57-54: finish on failure keeps the home and prints its path; the results are still copied', () => {
  const b = base();
  const home = probeHome('u57-r4', { base: b, span: true });
  writeFileSync(join(home, 'r.json'), '{}');
  const said = [];
  const r = finish(home, { ok: false, results: ['r.json'], stamp: 's2', say: (l) => said.push(l) });
  assert.equal(r.kept, true);
  assert.ok(existsSync(home));
  assert.ok(existsSync(join(b, RESULTS, 'u57-r4', 's2', 'r.json')));
  assert.deepEqual(said, [`probe home kept (a step failed): ${home}`]);
});

test('57-54: a one-script home is finished at exit: code 0 deletes it, any other code keeps it', () => {
  for (const [code, kept] of [[0, false], [3, true]]) {
    const b = base();
    const script = join(b, 'probe.mjs');
    writeFileSync(script, `import { writeFileSync } from 'node:fs';\nimport { join } from 'node:path';\nimport { probeHome } from ${JSON.stringify(HOME_MJS)};\nconst h = probeHome('u57-x', { base: ${JSON.stringify(b)}, results: ['out.json'] });\nwriteFileSync(join(h, 'out.json'), '1');\nconsole.log(h);\nprocess.exitCode = ${code};\n`);
    const r = spawnSync(process.execPath, [script], { encoding: 'utf8' });
    const home = r.stdout.trim();
    assert.equal(existsSync(home), kept, `exit ${code}`);
    if (kept) assert.match(r.stderr, /probe home kept \(a step failed\)/);
    const res = join(b, RESULTS, 'u57-x');
    assert.equal(readdirSync(res).length, 1, 'the result copied either way');
  }
});

test('57-54: finish refuses a folder that isn\'t a probe home', () => {
  const b = base();
  assert.throws(() => finish(join(b), { ok: true, say: () => {} }), /isn't a probe home/);
});

test('57-54: no file under test/ makes a ~/.mirai-probes- home without the helper (a source scan)', () => {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const offenders = [];
  const walk = (dir) => {
    for (const n of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, n.name);
      if (n.isDirectory()) {
        if (n.name !== 'node_modules' && n.name !== '__pycache__' && n.name !== 'vendor') walk(p);
        continue;
      }
      if (!/\.(m?js|sh|py)$/.test(n.name) || p === HOME_MJS || p === fileURLToPath(import.meta.url)) continue;
      const text = readFileSync(p, 'utf8');
      text.split('\n').forEach((line, i) => {
        if (/mkdtemp(Sync)?\(|mktemp\b|mkdir\s+-p/.test(line) && /mirai-probes|HOME_PREFIX/.test(line)) offenders.push(`${relative(root, p)}:${i + 1}`);
      });
    }
  };
  walk(root);
  assert.deepEqual(offenders, []);
});
