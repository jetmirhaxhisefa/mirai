import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

import { tokenPath } from '../../../src/sign/token.js';
import { dropToken } from './token-file.mjs';

// A stand-in file at the token's place: no real token is read.
const MODULE = new URL('./token-file.mjs', import.meta.url).href;
function home(t) {
  const base = realpathSync(mkdtempSync(join(tmpdir(), 'failure-table-token-')));
  t.after(() => rmSync(base, { recursive: true, force: true }));
  const workdir = join(base, '.mirai-probes-failure-table-x');
  const file = tokenPath({ HOME: join(workdir, 'home') });
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, 'stand-in\n');
  return { workdir, file };
}
const run = (workdir, code, signal) => new Promise((done) => {
  const p = spawn(process.execPath, ['--input-type=module', '-e', `import { guardToken } from ${JSON.stringify(MODULE)};\nguardToken(${JSON.stringify(workdir)}, { waitMs: 50 });\n${code}`], { stdio: ['ignore', 'pipe', 'ignore'] });
  if (signal) p.stdout.once('data', () => p.kill(signal));
  p.on('close', (exit) => done(exit));
});

test('the token file goes on every exit: success, failure, a pause, an error, a signal', async (t) => {
  const wait = 'console.log("ready"); setInterval(() => {}, 1000);';
  for (const [name, code, signal, exit] of [['success', '', null, 0], ['failure or pause', 'process.exit(1);', null, 1], ['error', 'throw new Error("x");', null, 1], ...['SIGINT', 'SIGTERM', 'SIGHUP'].map((s) => [s, wait, s, 1])]) {
    const h = home(t);
    assert.equal(await run(h.workdir, code, signal), exit, name);
    assert.equal(existsSync(h.file), false, name);
  }
});

test('after a SIGKILL compare.mjs drops it; a folder that is no probe home is refused', async (t) => {
  const h = home(t);
  await run(h.workdir, 'console.log("ready"); setInterval(() => {}, 1000);', 'SIGKILL');
  assert.equal(existsSync(h.file), true);
  dropToken(h.workdir);
  assert.equal(existsSync(h.file), false);
  assert.throws(() => dropToken(dirname(h.workdir)), /isn't a probe home/);
});
