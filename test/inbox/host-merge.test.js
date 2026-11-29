import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { Readable } from 'node:stream';

import { setUpHooks } from '../../src/cli/commands/init.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { main } from '../../src/cli/main.js';
import { collectInbox } from '../../src/inbox/collect.js';
import { PACKAGE_ROOT } from '../../src/install/parts.js';
import { showData } from '../../src/run/show.js';
import { BY_HAND } from '../../src/status/derive.js';
import { openStore } from '../../src/store/home.js';
import { allTicketFacts, checkEvent, readJournal } from '../../src/store/journal.js';
import { passed, passing } from '../proofs/fixture.js';
import { tempDir } from '../tests/run-fixture.js';
import { needsTest } from '../helpers/needs.js';

// Unit 46, K-2 (Jet 2026-11-29, "B"): a ticket you took over and merged by hand on the host. The
// inbox and `mirai show` ask the host (a stand-in here: no real host is ever called) and record
// MIRAI's `mr_merged` line with `by_hand`; a host error is a note; `mirai status` stays offline.
const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');
const LAUNCHER = join(PACKAGE_ROOT, 'bin', 'launch.js');
const green = async () => ({ state: 'green' });

// The fixture's ticket, proved and handed over to you (through the real command), and a stand-in
// host whose MR answer the test sets (`host.mr`, or `host.fail`); every question is counted.
async function takenOver() {
  const f = await passed();
  const rec = await f.record();
  assert.equal(rec.outcome, 'recorded', rec.why);
  const bare = join(tempDir('bare'), 'b.git');
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', bare]);
  f.git('push', '-q', bare, 'main');
  await setUpHooks({ cwd: f.root, env: f.env, stdout: { write: () => {} }, stderr: { write: () => {} } }, f.root, { node: process.execPath, launcher: LAUNCHER });
  const host = {
    name: 'github', pushUrl: bare, helper: null, asked: [], mr: null, fail: null,
    checkAuth() {},
    branchTip: (b) => spawnSync('/usr/bin/git', ['ls-remote', bare, `refs/heads/${b}`], { encoding: 'utf8' }).stdout.split('\t')[0] || null,
    findMr(branch) {
      host.asked.push(branch);
      if (host.fail) throw new Error(host.fail);
      return host.mr;
    },
    mrState() {
      throw new Error('not asked in these tests');
    },
  };
  const hostOf = () => host;
  const cmd = async (argv, answers = [], extra = {}) => {
    let out = '';
    let err = '';
    const stdin = Readable.from([`${answers.join('\n')}\n`]);
    stdin.isTTY = extra.terminal ?? true;
    const code = await main(argv, { stdin, stdout: { isTTY: extra.terminal ?? true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: f.env, cwd: f.root, hostOf, testRun: passing, redTeamStatus: green });
    return { code, out, err };
  };
  const r = await cmd(['handover', 'PMT-31'], ['', 'PMT-31']);
  assert.equal(r.code, EXIT.OK, `${r.out}${r.err}`);
  const branch = f.git('rev-parse', '--abbrev-ref', 'HEAD');
  const store = openStore(f.io);
  const events = () => readJournal(store).events;
  const merges = () => events().filter((e) => e.type === 'mr_merged' && e.ticket === 'PMT-31');
  host.asked.length = 0;
  return { ...f, host, hostOf, cmd, branch, store, events, merges };
}

const mergedMr = (f, base = 'main') => ({ number: 7, state: 'merged', url: 'https://github.example/o/r/pull/7', base, head: f.git('rev-parse', 'HEAD'), mergeSha: 'e'.repeat(40) });

test('46 K-2: mr_merged takes by_hand (true only)', () => {
  const e = { type: 'mr_merged', by: 'script', ticket: 'T-1', target: 'integration' };
  assert.doesNotThrow(() => checkEvent({ ...e, by_hand: true }));
  assert.throws(() => checkEvent({ ...e, by_hand: false }), /by_hand is true/);
  assert.throws(() => checkEvent({ ...e, by_hand: 'yes' }), /by_hand/);
});

launchTest('46 K-2: the inbox asks the host: open → nothing; merged by hand → MIRAI\'s mr_merged (by_hand), done "finished by hand"; asked once; mirai status stays offline', async () => {
  const f = await takenOver();
  // Open on the host: nothing written, still taken-over.
  f.host.mr = { ...mergedMr(f), state: 'open' };
  let box = await collectInbox({ cwd: f.root, env: f.env, redTeam: green, hostOf: f.hostOf });
  assert.deepEqual(f.host.asked, [f.branch]);
  assert.equal(f.merges().length, 0);
  assert.equal(box.tickets.find((t) => t.ticket === 'PMT-31').state, 'taken-over');
  assert.deepEqual(box.fyi.filter((x) => x.kind === 'host' || x.kind === 'merged-by-hand'), []);
  // mirai status: never asks the host.
  f.host.asked.length = 0;
  let r = await f.cmd(['status'], [], { terminal: false });
  assert.equal(r.code, EXIT.OK, r.err);
  assert.deepEqual(f.host.asked, []);

  // Merged by hand on the host: recorded as MIRAI's line, the ticket done, by hand.
  f.host.mr = mergedMr(f);
  r = await f.cmd(['inbox', '--json'], [], { terminal: false });
  assert.equal(r.code, EXIT.OK, r.err);
  const fyi = JSON.parse(r.out).fyi;
  assert.deepEqual(fyi.filter((x) => x.kind === 'merged-by-hand').map((x) => [x.item, x.text]), [['PMT-31', `merged on the host by hand: done, ${BY_HAND}`]]);
  const [line] = f.merges();
  assert.deepEqual({ by: line.by, target: line.target, by_hand: line.by_hand, head: line.head, merge_sha: line.merge_sha, signature: line.signature }, { by: 'script', target: 'integration', by_hand: true, head: f.host.mr.head, merge_sha: 'e'.repeat(40), signature: undefined });
  assert.equal(allTicketFacts(f.events()).get('PMT-31').mr, 'merged');
  // Once merged, the host isn't asked again, and nothing more is written.
  f.host.asked.length = 0;
  box = await collectInbox({ cwd: f.root, env: f.env, redTeam: green, hostOf: f.hostOf });
  assert.deepEqual(f.host.asked, []);
  assert.equal(f.merges().length, 1);
  assert.equal(box.tickets.find((t) => t.ticket === 'PMT-31').state, 'done');
  // mirai status shows it done, offline.
  r = await f.cmd(['status'], [], { terminal: false });
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /PMT-31[^\n]*done/);
  assert.deepEqual(f.host.asked, []);
});

launchTest('46 K-2: a host error is a note, never a failure; a merge into another branch isn\'t recorded', async () => {
  const f = await takenOver();
  f.host.fail = 'gh: HTTP 502';
  let r = await f.cmd(['inbox', '--json'], [], { terminal: false });
  assert.equal(r.code, EXIT.OK, r.err);
  assert.deepEqual(JSON.parse(r.out).fyi.filter((x) => x.kind === 'host').map((x) => [x.item, x.text]), [['PMT-31', 'the host couldn\'t say whether you merged it: gh: HTTP 502']]);
  assert.equal(f.merges().length, 0);
  // A host that can't even be set up: a note too.
  const box = await collectInbox({ cwd: f.root, env: f.env, redTeam: green, hostOf: () => { throw new Error('no gh found'); } });
  assert.deepEqual(box.fyi.filter((x) => x.kind === 'host').map((x) => x.text), ['the host couldn\'t be asked whether you merged it: no gh found']);
  // mirai show: the page, with the note.
  r = await f.cmd(['show', 'PMT-31'], [], { terminal: false });
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(r.out, /taken-over/);
  assert.match(r.out, /note: the host couldn't say whether you merged it: gh: HTTP 502/);
  // Merged into another branch than the integration branch: a note, not done.
  f.host.fail = null;
  f.host.mr = mergedMr(f, 'release');
  r = await f.cmd(['inbox', '--json'], [], { terminal: false });
  assert.equal(r.code, EXIT.OK, r.err);
  assert.match(JSON.parse(r.out).fyi.find((x) => x.kind === 'host').text, /merged into release, not main: not recorded as done/);
  assert.equal(f.merges().length, 0);
});

launchTest('46 K-2: mirai show asks the host for a taken-over ticket: merged by hand → done, "finished by hand"; other callers of the page stay offline', async () => {
  const f = await takenOver();
  f.host.mr = mergedMr(f);
  // The page as reports read it: no host call, nothing written.
  const quiet = showData({ cwd: f.root, env: f.env, ticket: 'PMT-31', hostOf: f.hostOf });
  assert.equal(quiet.state, 'taken-over');
  assert.deepEqual(f.host.asked, []);
  // mirai show: asked, recorded, shown done.
  let r = await f.cmd(['show', 'PMT-31'], [], { terminal: false });
  assert.equal(r.code, EXIT.OK, r.err);
  assert.deepEqual(f.host.asked, [f.branch]);
  assert.match(r.out, /^PMT-31: [^\n]* done/);
  assert.match(r.out, new RegExp(BY_HAND));
  assert.equal(f.merges().length, 1);
  assert.equal(f.merges()[0].by_hand, true);
  r = await f.cmd(['show', 'PMT-31', '--json'], [], { terminal: false });
  assert.equal(r.code, EXIT.OK, r.err);
  assert.deepEqual([JSON.parse(r.out).state, JSON.parse(r.out).by_hand], ['done', true]);
  assert.equal(f.merges().length, 1, 'recorded once');
});
