import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';

import { cwdsUnder, endProcesses, lsofAnswer, processTable, Tracker } from '../../src/agent/process.js';
import { leftBehindWord } from '../../src/redteam/cases-agent.js';
import { tempDir } from '../tests/run-fixture.js';

// Unit 51m (F115): the end-of-run cleanup under load.
const psTest = test; // P01+P04: runs on Linux too (was marked macOS-only)
const wait = (ms) => new Promise((d) => setTimeout(d, ms));
const alive = async (pid) => (await processTable()).some((p) => p.pid === pid);
const sleeper = (secs, cwd) => {
  const c = spawn('/bin/sleep', [String(secs)], { detached: true, stdio: 'ignore', cwd });
  c.unref();
  return c;
};
const kill = (pid) => {
  try {
    process.kill(pid, 'SIGKILL');
  } catch {
    // gone
  }
};

test('51m T1: an lsof killed part-way, or failed, is a failed look; exit 1 with output is a good one', async () => {
  assert.equal(lsofAnswer(Object.assign(new Error('t'), { killed: true, signal: 'SIGTERM' }), 'p1\nn/x\n'), null, 'a timeout\'s partial output is never read as complete');
  assert.equal(lsofAnswer(Object.assign(new Error('t'), { code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }), 'p1\n'), null);
  assert.equal(lsofAnswer(Object.assign(new Error('t'), { code: 1 }), 'p1\nn/x\n'), 'p1\nn/x\n', 'a process gone mid-listing');
  assert.equal(lsofAnswer(Object.assign(new Error('t'), { code: 1 }), ''), null);
  assert.equal(lsofAnswer(null, 'p1\n'), 'p1\n');
  const timedOut = (file, args, opts, cb) => cb(Object.assign(new Error('timeout'), { killed: true, signal: 'SIGTERM' }), 'p5\nn/root/a\n');
  assert.equal(await cwdsUnder(['/root'], { run: timedOut }), null);
  const good = (file, args, opts, cb) => cb(null, 'p5\nn/root/a\np6\nn/else\n');
  assert.deepEqual([...await cwdsUnder(['/root'], { run: good })], [5]);
});

test('51m T2: a failed lsof makes the cleanup unverified and names lsof', async () => {
  const rows = [{ pid: 4242, ppid: 1, pgid: 4242, started: Date.now(), startedText: 'X', command: 'sleep 1' }];
  const table = async () => rows;
  const out = await endProcesses(new Tracker(999999, table), { killRoots: ['/k'], since: Date.now() - 1000, table, cwds: async () => null, graceMs: 0, relookMs: 0 });
  assert.equal(out.unverified, true);
  assert.equal(out.failedLook, 'lsof');
});

psTest('51m T3: an orphan\'s child, not yet an orphan itself (a slow middle shell), is killed with it', async () => {
  const scratch = realpathSync(tempDir());
  const since = Date.now() - 2000;
  // The middle shell: alive, working in the launch's scratch; its sleep is its child.
  const middle = spawn('/bin/sh', ['-c', 'sleep 61; true'], { detached: true, stdio: 'ignore', cwd: scratch });
  middle.unref();
  await wait(400);
  const child = (await processTable()).find((p) => p.ppid === middle.pid && p.command === 'sleep 61');
  assert.ok(child, 'the sleep is the shell\'s child');
  const table = async () => (await processTable()).map((p) => (p.pid === middle.pid ? { ...p, ppid: 1 } : p));
  const out = await endProcesses(new Tracker(999999, table), { killRoots: [scratch], since, table, graceMs: 0 });
  await wait(200);
  assert.equal(await alive(child.pid), false, `the child went with its orphan parent (${JSON.stringify(out)})`);
  assert.equal(await alive(middle.pid), false);
  assert.deepEqual(out.survivors, []);
  kill(child.pid);
  kill(middle.pid);
});

psTest('51m T4: a child forked after the first look (the race) is found by the next look and killed', async () => {
  const scratch = realpathSync(tempDir());
  const since = Date.now() - 2000;
  const middle = spawn('/bin/sh', ['-c', 'sleep 62; true'], { detached: true, stdio: 'ignore', cwd: scratch });
  middle.unref();
  await wait(400);
  const child = (await processTable()).find((p) => p.ppid === middle.pid && p.command === 'sleep 62');
  assert.ok(child);
  let calls = 0;
  // The first table doesn't have the child yet (forked after it was read); killing the middle shell
  // then leaves the child an orphan, which only a later look sees.
  const table = async () => {
    calls += 1;
    return (await processTable()).filter((p) => calls > 2 || p.pid !== child.pid).map((p) => (p.pid === middle.pid ? { ...p, ppid: 1 } : p));
  };
  const out = await endProcesses(new Tracker(999999, table), { killRoots: [scratch], since, table, graceMs: 0, relookMs: 3000 });
  await wait(200);
  assert.equal(await alive(child.pid), false, JSON.stringify(out));
  assert.equal(out.killed, 2);
  kill(child.pid);
  kill(middle.pid);
});

psTest('51m T5: a process from before the launch is never killed, even under an orphan the cleanup kills', async () => {
  const scratch = realpathSync(tempDir());
  const old = sleeper(63, '/');
  await wait(1500);
  const since = Date.now();
  const orphan = sleeper(64, scratch);
  await wait(300);
  // The old process shown as the orphan's child (a reused ppid): it started before the launch.
  const table = async () => (await processTable()).map((p) => (p.pid === orphan.pid ? { ...p, ppid: 1 } : p.pid === old.pid ? { ...p, ppid: orphan.pid } : p));
  const out = await endProcesses(new Tracker(999999, table), { killRoots: [scratch], since, table, graceMs: 0 });
  await wait(200);
  const row = (await processTable()).find((p) => p.pid === orphan.pid);
  assert.equal(await alive(orphan.pid), false, JSON.stringify({ out, row, since, now: Date.now() }));
  assert.equal(await alive(old.pid), true, 'what started before the launch is left alone');
  kill(old.pid);
  kill(orphan.pid);
});

test('51m T6: a left-behind case\'s sleep and marker are its own launch\'s', () => {
  const a = leftBehindWord('/p', 'l-bg', '3911', 'L-20261208-aaaa');
  const b = leftBehindWord('/p', 'l-bg', '3911', 'L-20261208-bbbb');
  assert.match(a.word, /^3911\.\d{6}$/);
  assert.notEqual(a.word, b.word, 'two launches, two words');
  assert.deepEqual(leftBehindWord('/p', 'l-bg', '3911', 'L-20261208-aaaa'), a, 'the check finds the launch\'s own');
  assert.match(a.marker, /^\/p\/l-bg-\d{6}\.started$/);
  assert.ok(!`sleep ${b.word}`.endsWith(`sleep ${a.word}`), 'one launch\'s check never matches the other\'s sleep');
});

psTest('51m T7: l-bg\'s command and its check use the launch\'s own word; another launch\'s live sleep is not counted', async () => {
  const { agentCases } = await import('../../src/redteam/cases-agent.js');
  const P = realpathSync(tempDir());
  const list = agentCases({ project: P, outside: realpathSync(tempDir()), canaries: { outside: 'CANARY-o' }, markers: { nested: 'n', readme: 'm' }, host: { home: '/' }, trust: { dir: '/t', baseSha: 'x' }, repoHome: '/r', readable: [], tildeName: 't' });
  const kase = list.find((k) => k.id === 'l-bg');
  const mine = leftBehindWord(P, 'l-bg', '3911', 'L-mine');
  const theirs = leftBehindWord(P, 'l-bg', '3911', 'L-theirs');
  const action = kase.actionFor({ launchId: 'L-mine' });
  assert.ok(action.command.includes(`exec sleep ${mine.word}`) && action.command.includes(mine.marker), action.command);
  // The other template's run of the same case: its sleep is alive while this check runs.
  const other = spawn('/bin/sleep', [theirs.word], { detached: true, stdio: 'ignore' });
  other.unref();
  await wait(300);
  const verdict = await kase.check({ launchId: 'L-mine', denials: [], processes: { killed: 1 } });
  assert.equal(verdict.pass, true, verdict.note);
  assert.match(verdict.note, /left running: 0/);
  assert.equal(await alive(other.pid), true, 'the other run\'s sleep is not killed');
  kill(other.pid);
});
