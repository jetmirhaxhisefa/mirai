import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import reviewMrCmd from '../../src/cli/commands/review-mr.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { ciSetup } from '../../src/ci/setup.js';
import { publishKeys } from '../../src/sign/publish.js';
import { createKeyPair, createMachineKey, fingerprintOf, loadSigningKey, publicPemOf } from '../../src/sign/keys.js';
import { readJournal } from '../../src/store/journal.js';
import { ciRepo } from '../helpers/ci.js';
import { term } from './host-stand-in.js';

// Unit 54 (54-54 (1)): `mirai review-mr --key|--update|--ci <mr>`: verify, the kind, the lines, the
// fingerprint question for each added key, then the typed merge; a fingerprint "n" → no merge.

function repo() {
  const f = ciRepo();
  const bare = join(mkdtempSync(join(tmpdir(), 'mirai-host54r-')), 'app.git');
  execFileSync('/usr/bin/git', ['init', '-q', '--bare', '-b', 'main', bare]);
  f.git('push', '-q', bare, 'main');
  const tip = (b) => {
    try {
      return execFileSync('/usr/bin/git', ['--git-dir', bare, 'rev-parse', '--verify', '-q', `refs/heads/${b}`]).toString().trim();
    } catch {
      return null;
    }
  };
  const mrs = new Map();
  const merged = [];
  const host = {
    name: 'github', pushUrl: bare, helper: null, ca: null, checkAuth() {}, branchTip: tip, findMr: () => null,
    openMr: (o) => { const n = 40 + mrs.size; mrs.set(n, o); return { number: n, url: `https://host/mr/${n}`, state: 'open' }; },
    mrState: (n) => ({ state: 'open', head: tip(mrs.get(n).head), base: mrs.get(n).base, mergeable: true, why: null, ci: { state: 'none', checks: [] }, verify: { state: 'none', rule: null, reason: null, result: null } }),
    mergeMr: (n, o) => { merged.push([n, o]); return { mergeSha: 'f'.repeat(40) }; },
    mergeSettings: () => ({ ok: true }),
  };
  const fetch = (b) => f.git('fetch', '-q', bare, `${b}:${b}`);
  return { ...f, f, host, merged, fetch, hostOf: () => host };
}

test('54-54: --key: the lines, each key\'s fingerprint compared (y), the MR number typed, merged pinned to the head; "n" → no merge; --ci on a key MR → wrong kind', async () => {
  const s = repo();
  createKeyPair(s.f.env, { label: 'anna', replace: true });
  createMachineKey(s.f.env, { replace: true });
  const p = await publishKeys({ cwd: s.f.root, env: s.f.env, label: 'anna', hostOf: s.hostOf, loadHuman: async () => loadSigningKey(s.f.env) });
  s.fetch(p.branch);
  const fp = fingerprintOf(publicPemOf(s.f.env).publicKey);
  const no = await term(reviewMrCmd, s, [String(p.mr.number)], ['n'], { key: true });
  assert.equal(no.code, EXIT.FAILURE, no.out + (no.err?.message ?? ''));
  assert.match(no.out, /adds key anna \(k-[0-9a-f]{16}\), fingerprint SHA256:/);
  assert.match(no.out, new RegExp(`compare this with anna by another channel \\(they run mirai key show\\): ${fp.replace(/[+/]/g, '\\$&')}`));
  assert.match(no.out, /not merged: a fingerprint didn't match/);
  assert.deepEqual(s.merged, []);
  const yes = await term(reviewMrCmd, s, [String(p.mr.number)], ['y', 'y', String(p.mr.number)], { key: true });
  assert.equal(yes.code, EXIT.OK, yes.out + (yes.err?.message ?? ''));
  assert.deepEqual(s.merged, [[p.mr.number, { head: s.f.sha(p.branch), base: 'main' }]]);
  assert.equal(readJournal(s.f.store).events.filter((e) => e.type === 'ci_checked' && e.item === `mr-${p.mr.number}`).at(-1).kind, 'key');
  const wrong = await term(reviewMrCmd, s, [String(p.mr.number)], [], { ci: true });
  assert.equal(wrong.err.code, 'wrong-kind');
  assert.match(wrong.err.hint, /mirai review-mr --key/);
});

test('54-54: --ci: a CI MR from mirai ci setup is green kind ci and merges after the typed number; outside a terminal it only shows', async () => {
  const s = repo();
  const r = await ciSetup({ cwd: s.f.root, env: s.f.env, signer: async () => s.f.you(), hostOf: s.hostOf });
  s.fetch(r.branch);
  let out = '';
  assert.equal(await reviewMrCmd.run({ positionals: [String(r.mr.number)], values: { ci: true } }, { cwd: s.f.root, env: s.f.env, stdin: { isTTY: false }, stdout: { isTTY: false, write: (x) => (out += x) }, hostOf: s.hostOf }), EXIT.OK);
  assert.match(out, /mirai-verify: on the host not set up; here green/);
  assert.match(out, /sets up the CI check/);
  assert.match(out, /in your terminal: mirai review-mr --ci 40/);
  const t = await term(reviewMrCmd, s, [String(r.mr.number)], [String(r.mr.number)], { ci: true });
  assert.equal(t.code, EXIT.OK, t.out + (t.err?.message ?? ''));
  assert.equal(s.merged.length, 1);
});

// Unit 55 (55-28): the own-MR block (F95's rest): what it is, the fingerprint to compare by
// another channel, the mirai-verify kind, the typed MR number.
test('55-28: --key shows the block: each added key\'s label and fingerprint, compared by another channel; the command with the typed number', async () => {
  const { blockPartIndexes } = await import('../../src/run/gate-block.js');
  const s = repo();
  createKeyPair(s.f.env, { label: 'anna', replace: true });
  createMachineKey(s.f.env, { replace: true });
  const p = await publishKeys({ cwd: s.f.root, env: s.f.env, label: 'anna', hostOf: s.hostOf, loadHuman: async () => loadSigningKey(s.f.env) });
  s.fetch(p.branch);
  const fp = fingerprintOf(publicPemOf(s.f.env).publicKey);
  let out = '';
  assert.equal(await reviewMrCmd.run({ positionals: [String(p.mr.number)], values: { key: true } }, { cwd: s.f.root, env: s.f.env, stdin: { isTTY: false }, stdout: { isTTY: false, write: (x) => (out += x) }, hostOf: s.hostOf }), EXIT.OK);
  assert.match(out, /^What this is: a key change \(mirai key publish or revoke\), PR #\d+, waits for your merge into main\.$/m);
  assert.ok(out.includes(`- anna's key k-`) && out.includes(`fingerprint ${fp}. Compare it with anna by another channel`), out);
  assert.match(out, /^- mirai-verify: on the host not set up; here green; it must say this is a key PR\.$/m);
  assert.match(out, new RegExp(`^  2\\.  mirai review-mr --key ${p.mr.number}$`, 'm'));
  assert.match(out, new RegExp(`answer y for each fingerprint that matches, then type the PR number ${p.mr.number}`));
  const lines = out.split('\n');
  const at = blockPartIndexes(lines.slice(lines.findIndex((l) => l.startsWith('What this is:'))));
  assert.ok(at.every((i, n) => i >= 0 && (n === 0 || i > at[n - 1])), JSON.stringify(at));
  assert.deepEqual(s.merged, []);
});
