import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { publishKeys, revokeByMr } from '../../src/sign/publish.js';
import { createKeyPair, createMachineKey, loadSigningKey, writeRevocation } from '../../src/sign/keys.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { ciRepo } from '../helpers/ci.js';

// Unit 54 (54-55, 54-32, 54-31): `mirai key publish` puts the human key, its claim and the machine
// key with its claim in one commit and one key MR (never a direct push), logs `key_published` per
// key; the MR verifies green as kind `key`. `mirai key revoke --reason` opens its key MR too.

function repo() {
  const f = ciRepo();
  const bare = join(mkdtempSync(join(tmpdir(), 'mirai-host54k-')), 'app.git');
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', '-b', 'main', bare]);
  f.git('push', '-q', bare, 'main');
  const tip = (b) => {
    try {
      return execFileSync('/usr/bin/git', ['--git-dir', bare, 'rev-parse', '--verify', '-q', `refs/heads/${b}`]).toString().trim();
    } catch {
      return null;
    }
  };
  const opened = [];
  const host = { name: 'github', pushUrl: bare, helper: null, ca: null, checkAuth() {}, branchTip: tip, findMr: () => null, openMr: (o) => { opened.push(o); return { number: 30 + opened.length, url: `https://host/mr/${30 + opened.length}`, state: 'open' }; } };
  const fetch = (b) => f.git('fetch', '-q', bare, `${b}:${b}`);
  return { f, bare, tip, opened, host, fetch };
}

test('54-55, 54-32: a new laptop: the human key, its claim, the machine key, its claim, in one commit and one MR; key_published per key sharing the MR; the MR is green kind key, "adds key anna, machine key anna-machine"', async () => {
  const s = repo();
  // This laptop's own keys, not yet listed.
  createKeyPair(s.f.env, { label: 'anna', replace: true });
  createMachineKey(s.f.env, { replace: true });
  const before = s.tip('main');
  const r = await publishKeys({ cwd: s.f.root, env: s.f.env, label: 'anna', hostOf: () => s.host, loadHuman: async () => loadSigningKey(s.f.env) });
  assert.equal(r.outcome, 'opened');
  assert.deepEqual(r.keys.map((k) => [k.kind, k.label]), [['human', 'anna'], ['machine', 'anna-machine']]);
  assert.equal(s.tip('main'), before, 'never a direct push');
  s.fetch(r.branch);
  assert.equal(s.f.git('rev-list', '--count', `main..${r.branch}`), '1', 'one commit');
  const names = s.f.git('show', '--name-only', '--format=', r.branch).split('\n').sort();
  assert.deepEqual(names, [`.mirai/keys/${r.keys[0].keyId}.claim.json`, `.mirai/keys/${r.keys[0].keyId}.pub`, `.mirai/keys/${r.keys[1].keyId}.claim.json`, `.mirai/keys/${r.keys[1].keyId}.machine.pub`].sort());
  const lines = readJournal(openStore({ cwd: s.f.root, env: s.f.env })).events.filter((e) => e.type === 'key_published');
  assert.deepEqual(lines.map((e) => [e.key_id, e.kind, e.mr]), [[r.keys[0].keyId, 'human', 31], [r.keys[1].keyId, 'machine', 31]]);
  const v = s.f.verify({ head: s.f.sha(r.branch), headBranch: r.branch });
  assert.equal(v.kind, 'key');
  assert.equal(v.ok, true, JSON.stringify(v.findings));
  assert.deepEqual(v.keys.added.map((k) => `${k.kind === 'machine' ? 'machine key' : 'key'} ${k.label}`), ['key anna', 'machine key anna-machine']);
  // Published already: nothing to do.
  s.f.git('merge', '-q', '--ff-only', r.branch);
  s.f.git('push', '-q', s.bare, 'main');
  const again = await publishKeys({ cwd: s.f.root, env: s.f.env, hostOf: () => s.host, loadHuman: async () => loadSigningKey(s.f.env) });
  assert.equal(again.outcome, 'listed');
});

test('54-31: mirai key revoke needs retired or lost; it opens a key MR with the revocation alone, which verifies green with its reason', async () => {
  const s = repo();
  assert.throws(() => writeRevocation(s.f.root, s.f.human.keyId, {}), /needs its reason/);
  assert.throws(() => revokeByMr({ cwd: s.f.root, env: s.f.env, keyId: s.f.human.keyId, reason: 'stolen', hostOf: () => s.host }), /retired or lost/);
  const r = revokeByMr({ cwd: s.f.root, env: s.f.env, keyId: s.f.human.keyId, reason: 'lost', note: 'laptop gone', hostOf: () => s.host });
  s.fetch(r.branch);
  const body = JSON.parse(s.f.git('show', `${r.branch}:.mirai/keys/${s.f.human.keyId}.revoked`));
  assert.equal(body.reason, 'lost');
  assert.equal(body.note, 'laptop gone');
  const v = s.f.verify({ head: s.f.sha(r.branch), headBranch: r.branch });
  assert.equal(v.kind, 'key');
  assert.equal(v.ok, true, JSON.stringify(v.findings));
  assert.deepEqual(v.keys.revoked, [{ keyId: s.f.human.keyId, reason: 'lost' }]);
  assert.throws(() => revokeByMr({ cwd: s.f.root, env: s.f.env, keyId: 'k-0000000000000000', reason: 'retired', hostOf: () => s.host }), /isn't on main/);
});
