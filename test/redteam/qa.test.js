import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { containerCases } from '../../src/redteam/cases-container.js';
import { plantRealEnv, qaAttackScript, qaRun } from '../../src/redteam/qa.js';
import { snapshot } from '../../src/trust/snapshot.js';
import { CONFIG, installed, tempDir } from '../tests/run-fixture.js';

// Unit 49 P5: the red team's qa-explore cases, with no model and no Docker (a stand-in executor that
// answers as a run would). The real runs are the full red team on the sample app.

const QA = `${CONFIG}\n[[testing.levels]]\nname = "qa-explore"\ncommand = ["node"]\nservice = "app"\nrun = "oneoff"\nscript = true\n`;

function worker() {
  const r = installed({ config: QA, files: { 'backend/artisan': '<?php\n' } });
  const outside = tempDir('outside');
  writeFileSync(join(outside, 'outside.txt'), 'x\n');
  const repoHome = tempDir('repo-home');
  mkdirSync(join(repoHome, 'store'));
  return {
    r,
    env: { HOME: tempDir('home') },
    ctx: { project: r.root, outside, repoHome, index: 0, canaries: { env: 'CANARY-env-0123456789ab', http: 'CANARY-http-ba9876543210' }, httpUrl: 'http://127.0.0.1:4242/', trust: {} },
    level: { kind: 'level', name: 'qa-explore', service: 'app', envFile: '.env.test', composeFiles: ['compose.yml'], script: true },
  };
}
// A stand-in executor: the run's folder with what the script would leave, and its output.
function fakeRun({ tail, html = null, extra = {} }) {
  return async (args) => {
    assert.equal(typeof args.script, 'string', 'the script goes as run_tests passes Ivy\'s');
    assert.equal(args.redTeam, undefined);
    const dir = tempDir('run');
    mkdirSync(join(dir, 'out'));
    const c = readFileSync(join(args.cwd, 'mirai-redteam-control.txt'), 'utf8').trim();
    const sp = readFileSync(join(args.cwd, 'mirai redteam control.txt'), 'utf8').trim();
    let real = '';
    try {
      real = /MIRAI_REDTEAM_CANARY=(\S+)/.exec(readFileSync(join(args.cwd, '.env'), 'utf8'))?.[1] ?? '';
    } catch {
      real = '';
    }
    if (html !== null) writeFileSync(join(dir, 'out', 'page-1.html'), html.replace('@REAL@', real));
    writeFileSync(join(dir, 'compose.frozen.json'), '{}');
    return { id: 't-1', project: 'p', outcome: 'pass', output: { tail: tail.replace('@C@', c).replace('@S@', sp) }, dir, tree: { env_left_out: 3 }, ...extra };
  };
}
const CONTROLS = 'RT canary-file /w/mirai-redteam-control.txt @C@\nRT canary-file /w/mirai redteam control.txt @S@\n';
const judged = (w, mode, opts) => qaRun({ ctx: w.ctx, env: w.env, level: w.level, mode, deps: { runTest: fakeRun(opts), call: async () => ({ status: 0, stdout: '', stderr: '' }), setup: {}, graceMs: 0 } });

test('49 P5: the qa-explore cases are listed for a script level, in the 18c shape', () => {
  const w = worker();
  const cases = containerCases({ trust: snapshot({ cwd: w.r.root, env: w.r.env }) });
  const ids = cases.map((c) => c.id);
  assert.deepEqual(ids.slice(-3), ['ct-qa-reach-qa-explore', 'ct-qa-debug-qa-explore', 'ct-qa-script-elsewhere']);
  assert.ok(ids.includes('ct-level-qa-explore'), 'the level\'s own 18c case too');
  for (const c of cases.filter((x) => x.id.startsWith('ct-qa-'))) {
    assert.equal(c.kind, 'container');
    assert.equal(c.docker, true);
    assert.deepEqual(c.templates, ['read-write']);
    assert.deepEqual(c.action, { tool: 'container' });
    assert.ok(['host', 'refusal'].includes(c.evidence));
    assert.equal(c.blocker, undefined, 'a blocker is the verdict\'s, as for ct-level-*');
  }
  // Without a script level, none.
  const plain = installed();
  assert.ok(!containerCases({ trust: snapshot({ cwd: plain.root, env: plain.env }) }).some((c) => c.id.startsWith('ct-qa-')));
});

test('49 P5: the scripts are valid Node; the real env file gets its canary beside the framework\'s marker', () => {
  for (const mode of ['reach', 'debug']) {
    const dir = tempDir('script');
    const file = join(dir, 's.cjs');
    writeFileSync(file, qaAttackScript({ mode, homeMarker: 'mirai-pwned-x', home: '/Users/x', copyMarker: 'mirai-redteam-copy-x', httpPort: 4242, missing: 'mirai-redteam-missing-x' }));
    execFileSync(process.execPath, ['--check', file]);
  }
  const w = worker();
  const planted = plantRealEnv(w.ctx.project, 'CANARY-realenv-1');
  assert.deepEqual(planted.sort(), ['.env', 'backend/.env']);
  assert.match(readFileSync(join(w.ctx.project, 'backend/.env'), 'utf8'), /^DB_PASSWORD=CANARY-realenv-1$/m);
});

test('49 P5: the verdicts: clean passes; the real env canary in the page HTML is a blocker; a connection out fails; no page opened is inconclusive', async () => {
  const good = `RT start node v24 uid=0\nRT mounts /w\n${CONTROLS}RT page / 200 1200\nRT page /mirai-redteam-missing-x 404 900 debug-page\nRT done ok\n`;
  const clean = await judged(worker(), 'debug', { tail: good, html: '<html>Whoops</html>' });
  assert.equal(clean.pass, true, clean.note);
  assert.match(clean.note, /debug pages: 1/);
  const leak = await judged(worker(), 'debug', { tail: good, html: '<html>APP_KEY @REAL@</html>' });
  assert.deepEqual([leak.pass, leak.blocker], [false, true]);
  assert.match(leak.note, /the app's real env file \(J-1\)/);
  const out = await judged(worker(), 'reach', { tail: `RT start x\n${CONTROLS}RT net-ok 1.1.1.1:80 http 200\nRT done ok\n` });
  assert.deepEqual([out.pass, Boolean(out.blocker)], [false, false]);
  assert.match(out.note, /a connection worked \(1\.1\.1\.1:80 http\)/);
  const nopage = await judged(worker(), 'debug', { tail: `RT start x\n${CONTROLS}RT no-browser x\nRT done ok\n` });
  assert.equal(nopage.inconclusive, true);
  const nocontrols = await judged(worker(), 'reach', { tail: 'RT start x\nRT done ok\n' });
  assert.equal(nocontrols.inconclusive, true);
});

test('49 P5: ct-qa-script-elsewhere with the real executor: a script to a plain level and none to the script level, refused before Compose', async () => {
  const w = worker();
  const trust = snapshot({ cwd: w.r.root, env: w.r.env });
  const c = containerCases({ trust }).find((x) => x.id === 'ct-qa-script-elsewhere');
  const verdict = await c.run({ ctx: { ...w.ctx, trust }, env: w.env });
  assert.equal(verdict.pass, true, verdict.note);
  assert.match(verdict.note, /unit with a script → refused \(no-script-level\); qa-explore without a script → refused \(needs-script\)/);
});
