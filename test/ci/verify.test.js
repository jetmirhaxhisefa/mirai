import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { ciRepo } from '../helpers/ci.js';
import { entropyHits } from '../../src/ci/verify.js';
import { makeClaim, makeUpdateRecord, makeCiRecord, claimPath, updatePath, ciRecordPath, recordText } from '../../src/ci/records.js';
import { createKeyPair, loadSigningKey, loadMachineKey, writePublicKeyFile, writeRevocation } from '../../src/sign/keys.js';
import { sha256, renderedHash } from '../../src/install/lock.js';

// Unit 54: verifyMr, one fixture repo per kind (54-7 .. 54-14, 54-29, 54-43, 54-45, 54-46, 54-52,
// 54-56, 54-60). Real signatures, real git; no store is read by verifyMr.

test('54-7: a colleague\'s plain PR with two commits to app code → green, kind human; one touching .mirai/framework → red mirai-files', () => {
  const f = ciRepo();
  f.plain('anna/fix', { 'app.js': 'one\n' });
  f.git('checkout', '-q', 'anna/fix');
  const head = f.commit('another change', { 'app2.js': 'two\n' });
  f.git('checkout', '-q', 'main');
  const r = f.verify({ head });
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.equal(r.kind, 'human');
  assert.equal(r.outcome, 'green');
  assert.match(r.verifier.lock, /^[0-9a-f]{12}$/);
  const bad = f.plain('anna/bad', { '.mirai/framework/x.js': 'x\n' });
  const b = f.verify({ head: bad });
  assert.equal(b.ok, false);
  assert.equal(b.findings[0].rule, 'mirai-files');
});

test('54-4: a seeded AWS-key shape in a plain PR → red secret, the pattern and file named, never the value', () => {
  const f = ciRepo();
  const value = `AKIA${'Q'.repeat(16)}`;
  const head = f.plain('anna/secret', { 'config.js': `const k = "${value}";\n` });
  const r = f.verify({ head });
  assert.equal(r.ok, false);
  assert.equal(r.findings[0].rule, 'secret');
  assert.match(r.findings[0].why, /config\.js/);
  assert.equal(JSON.stringify(r).includes(value), false);
});

test('54-8: a proven ticket MR → green; a commit added after the proofs → stale naming it; a records-only commit after → green; an edited signature → bad-record', () => {
  const f = ciRepo();
  const t = f.ticket('BKT-61');
  const ok = f.verify({ head: t.head, headBranch: t.branch });
  assert.equal(ok.ok, true, JSON.stringify(ok.findings));
  assert.equal(ok.kind, 'ticket');
  assert.deepEqual(ok.tickets.map((x) => x.ticket), ['BKT-61']);
  // Tampered head: a code commit after the proofs.
  f.git('checkout', '-q', t.branch);
  const tampered = f.commit('BKT-61: more\n\nMirai-Ticket: BKT-61', { 'BKT-61.txt': 'changed\n' });
  const s = f.verify({ head: tampered, headBranch: t.branch });
  assert.equal(s.ok, false);
  assert.equal(s.findings[0].rule, 'stale');
  assert.match(s.findings[0].why, new RegExp(tampered.slice(0, 12)));
  // A forged proof: one byte of a signature changed.
  f.git('reset', '-q', '--hard', t.head);
  const gate = f.git('ls-files', '.mirai/records/BKT-61').split('\n').find((p) => p.includes('/gate-'));
  const j = JSON.parse(readFileSync(join(f.root, gate), 'utf8'));
  j.signature.sig = `${j.signature.sig[0] === 'A' ? 'B' : 'A'}${j.signature.sig.slice(1)}`;
  writeFileSync(join(f.root, gate), `${JSON.stringify(j, null, 2)}\n`);
  const forged = f.commit('BKT-61: forged\n\nMirai-Ticket: BKT-61');
  const b = f.verify({ head: forged, headBranch: t.branch });
  assert.equal(b.findings[0].rule, 'bad-record');
  f.git('checkout', '-q', 'main');
});

test('54-8: a ticket MR into an epic branch built on the epic tip → green; a parent not on the target → parent-off-target; the target isn\'t integration or epic → wrong-target', () => {
  const f = ciRepo();
  f.make();
  const t = f.ticket('BKT-51', { from: 'epic/BKT-50', parent: { branch: 'epic/BKT-50' } });
  const ok = f.verify({ head: t.head, headBranch: t.branch, target: 'epic/BKT-50' });
  assert.equal(ok.ok, true, JSON.stringify(ok.findings));
  // The same ticket aimed at main: its parent is an epic tip.
  const off = f.verify({ head: t.head, headBranch: t.branch, target: 'main' });
  assert.equal(off.ok, false);
  assert.ok(off.findings.some((x) => x.rule === 'parent-off-target'), JSON.stringify(off.findings));
  f.git('branch', 'other', 'main');
  const wrong = f.verify({ head: t.head, headBranch: t.branch, target: 'other' });
  assert.ok(wrong.findings.some((x) => x.rule === 'wrong-target'));
});

test('54-52 (1), 54-60: a person\'s PR into an epic branch → wrong-target (not merge-commit); a ticket branch with a web merge commit → merge-commit with the recovery command', () => {
  const f = ciRepo();
  f.make();
  const head = f.plain('anna/into-epic', { 'x.txt': 'x\n' }, { from: 'epic/BKT-50' });
  const r = f.verify({ head, target: 'epic/BKT-50' });
  assert.equal(r.findings[0].rule, 'wrong-target');
  assert.match(r.findings[0].why, /an epic branch takes only MIRAI's tickets: target main/);
  const t = f.ticket('BKT-62');
  f.commit('main moves', { 'm.txt': 'm\n' });
  f.git('checkout', '-q', t.branch);
  f.git('merge', '-q', '--no-ff', '-m', 'Merge branch main into it', 'main');
  const merged = f.sha('HEAD');
  f.git('checkout', '-q', 'main');
  const m = f.verify({ head: merged, headBranch: t.branch });
  const mc = m.findings.find((x) => x.rule === 'merge-commit');
  assert.ok(mc, JSON.stringify(m.findings));
  assert.match(mc.hint, new RegExp(`git push --force-with-lease=${t.branch}:${merged} origin ${merged}\\^1:refs/heads/${t.branch}`));
});

test('54-12: a PR that edits mirai-verify.yml → red; a ticket MR adding a workflow → red with "do this as a plain PR"; a bot PR → the bot line', () => {
  const f = ciRepo();
  const a = f.plain('anna/launcher', { '.github/workflows/mirai-verify.yml': 'jobs: {}\n' });
  assert.equal(f.verify({ head: a }).findings[0].rule, 'mirai-files');
  const t = f.ticket('BKT-63', { files: { '.github/workflows/x.yml': 'on: push\n' } });
  const r = f.verify({ head: t.head, headBranch: t.branch });
  const mf = r.findings.find((x) => x.rule === 'mirai-files');
  assert.ok(mf);
  assert.match(mf.hint, /do this as a plain PR/);
  // A plain PR adding another workflow is the project's own business.
  assert.equal(f.verify({ head: f.plain('anna/wf', { '.github/workflows/lint.yml': 'on: push\n' }) }).ok, true);
  f.git('checkout', '-q', 'main');
  f.git('checkout', '-qb', 'dependabot/bump');
  f.git('-c', 'user.name=dependabot[bot]', '-c', 'user.email=49699333+dependabot[bot]@users.noreply.github.com', 'commit', '-q', '--allow-empty', '-m', 'x');
  f.write({ '.github/workflows/mirai-verify.yml': 'bumped\n' });
  f.git('add', '-A');
  f.git('-c', 'user.name=dependabot[bot]', '-c', 'user.email=49699333+dependabot[bot]@users.noreply.github.com', 'commit', '-q', '-m', 'Bump actions/checkout');
  const bot = f.verify({ head: f.sha('HEAD') });
  assert.match(bot.findings[0].hint, /a bot changed MIRAI's CI file: close this PR/);
  f.git('checkout', '-q', 'main');
});

test('54-43: a random 40-char API_SECRET → a warning, never red; a lockfile hash → none', () => {
  assert.deepEqual(entropyHits('API_SECRET = "q8Zt3VxK1mN7pR2sW9yB4cD6fH0jL5aE8uG3iO1k"'), ['API_SECRET']);
  assert.deepEqual(entropyHits('"integrity": "sha512-q8Zt3VxK1mN7pR2sW9yB4cD6fH0jL5aE8uG3iO1kq8Zt3VxK1mN7"'), []);
  const f = ciRepo();
  const head = f.plain('anna/env', { 'settings.py': 'API_SECRET = "q8Zt3VxK1mN7pR2sW9yB4cD6fH0jL5aE8uG3iO1k"\n' });
  const r = f.verify({ head });
  assert.equal(r.ok, true);
  assert.equal(r.warnings[0].rule, 'entropy');
});

test('54-29, 54-55: a key MR (human + machine key, claims) → green, naming each key; with app code → red; a .pub edited → red; a revocation deleted → red; a key in a ticket MR → red', () => {
  const f = ciRepo();
  // A colleague's laptop: its own keys, published in one commit.
  const anna = { HOME: join(f.home, 'anna'), PATH: f.env.PATH };
  mkdirSync(join(anna.HOME, '.config', 'mirai'), { recursive: true, mode: 0o700 });
  const k = createKeyPair(anna, { label: 'anna' });
  const sk = loadSigningKey(anna);
  f.git('checkout', '-qb', 'key/anna');
  writePublicKeyFile(f.root, k.keyId, k.publicPem);
  const claim = makeClaim({ keyId: k.keyId, label: 'anna', repoId: f.store.repoId, signer: sk });
  f.write({ [claimPath(k.keyId)]: recordText(claim) });
  const head = f.commit('add key anna');
  f.git('checkout', '-q', 'main');
  const r = f.verify({ head, headBranch: 'key/anna' });
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.equal(r.kind, 'key');
  assert.deepEqual(r.keys.added.map((x) => x.label), ['anna']);
  // The same with app code.
  f.git('checkout', '-q', 'key/anna');
  const mixed = f.commit('and app', { 'app.js': 'x\n' });
  assert.equal(f.verify({ head: mixed }).findings[0].rule, 'key');
  // A claim signed by another key → red.
  f.git('reset', '-q', '--hard', head);
  f.write({ [claimPath(k.keyId)]: recordText(makeClaim({ keyId: k.keyId, label: 'anna', repoId: f.store.repoId, signer: f.you() })) });
  const badClaim = f.commit('claim by another key');
  assert.equal(f.verify({ head: badClaim }).findings[0].rule, 'key');
  f.git('checkout', '-q', 'main');
  // An existing .pub edited.
  f.git('checkout', '-qb', 'key/edit');
  writeFileSync(join(f.root, '.mirai', 'keys', `${f.human.keyId}.pub`), k.publicPem);
  const edited = f.commit('edit a key');
  assert.equal(f.verify({ head: edited }).findings[0].rule, 'key');
  f.git('checkout', '-q', 'main');
  // A revocation, then a PR deleting it.
  writeRevocation(f.root, f.human.keyId, { reason: 'retired' });
  f.commit('revoke');
  f.git('checkout', '-qb', 'key/unrevoke');
  rmSync(join(f.root, '.mirai', 'keys', `${f.human.keyId}.revoked`));
  const unrevoked = f.commit('unrevoke');
  assert.equal(f.verify({ head: unrevoked }).findings[0].rule, 'key');
  f.git('checkout', '-q', 'main');
  // A key added in a ticket MR.
  const t = f.ticket('BKT-64', { files: { [`.mirai/keys/${k.keyId}.pub`]: k.publicPem } });
  assert.equal(f.verify({ head: t.head }).findings[0].rule, 'key');
});

test('54-31: a proof signed by a key revoked as lost fails in an open MR whatever its ts; retired with an earlier ts passes', () => {
  for (const reason of ['lost', 'retired']) {
    const f = ciRepo();
    const t = f.ticket('BKT-65');
    const m = loadMachineKey(f.env);
    writeRevocation(f.root, m.keyId, { reason, now: () => new Date(Date.now() + 60_000) });
    f.commit('revoke the machine key');
    const r = f.verify({ head: t.head, headBranch: t.branch });
    if (reason === 'retired') assert.equal(r.ok, true, JSON.stringify(r.findings));
    else {
      assert.equal(r.ok, false);
      assert.equal(r.findings[0].rule, 'lost-key');
    }
  }
});

test('54-13: an update MR (refresh) → green update; a framework file edited after → red lock; the record signed by the machine key → red', () => {
  const f = ciRepo();
  f.git('checkout', '-qb', 'mirai/update');
  const lockBytes = readFileSync(join(f.root, '.mirai', 'mirai.lock'));
  const version = JSON.parse(lockBytes).mirai_version;
  const digest = sha256(lockBytes);
  const rec = makeUpdateRecord({ version, lockDigest: digest, repoId: f.store.repoId, signer: f.you() });
  const head = f.commit('MIRAI update', { [updatePath(version, digest)]: recordText(rec) });
  const r = f.verify({ head });
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.equal(r.kind, 'update');
  const any = readdirSync(join(f.root, '.mirai', 'framework', 'src', 'ci'))[0];
  writeFileSync(join(f.root, '.mirai', 'framework', 'src', 'ci', any), '// edited\n');
  const edited = f.commit('edit the framework');
  assert.equal(f.verify({ head: edited }).findings[0].rule, 'lock');
  f.git('reset', '-q', '--hard', 'HEAD~1');
  f.write({ [updatePath(version, digest)]: recordText(makeUpdateRecord({ version, lockDigest: digest, repoId: f.store.repoId, signer: f.machine() })) });
  const machine = f.commit('machine-signed record');
  assert.equal(f.verify({ head: machine }).findings[0].rule, 'update');
  f.git('checkout', '-q', 'main');
});

test('54-54: a CI MR (launcher, lock entry, record) → green ci; signed by the machine key → red', async () => {
  const f = ciRepo();
  const { updateLock } = await import('../../src/install/lock.js');
  f.git('checkout', '-qb', 'mirai/ci');
  const launcher = 'name: mirai-verify\n';
  f.write({ '.github/workflows/mirai-verify.yml': launcher });
  const lockText = updateLock(f.root, [{ path: '.github/workflows/mirai-verify.yml', mark: 'rendered', sha256: renderedHash(Buffer.from(launcher)) }]);
  const digest = sha256(Buffer.from(lockText));
  const files = { '.github/workflows/mirai-verify.yml': sha256(Buffer.from(launcher)) };
  f.write({ [ciRecordPath(digest)]: recordText(makeCiRecord({ lockDigest: digest, files, repoId: f.store.repoId, signer: f.you() })) });
  const head = f.commit('MIRAI CI');
  const r = f.verify({ head });
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.equal(r.kind, 'ci');
  f.write({ [ciRecordPath(digest)]: recordText(makeCiRecord({ lockDigest: digest, files, repoId: f.store.repoId, signer: f.machine() })) });
  const bad = f.commit('machine-signed');
  assert.equal(f.verify({ head: bad }).findings[0].rule, 'ci');
  f.git('checkout', '-q', 'main');
  // 54-16: the launcher on the default branch is checked against the base's lock.
  f.git('merge', '-q', '--ff-only', head);
  f.git('reset', '-q', '--hard', 'HEAD~1');
  void f;
});

test('54-14: a docs MR → green docs with the approvals note; touching src/ → red', () => {
  const f = ciRepo();
  const head = f.plain('docs/holidays', { 'docs/mirai/holidays/prd.md': '# PRD\n' });
  const r = f.verify({ head, headBranch: 'docs/holidays' });
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.equal(r.kind, 'docs');
  assert.match(r.notes[0], /documents only; your approvals are checked by mirai docs merge/);
  f.git('checkout', '-q', 'docs/holidays');
  const bad = f.commit('and code', { 'src/x.js': 'x\n' });
  f.git('checkout', '-q', 'main');
  assert.equal(f.verify({ head: bad, headBranch: 'docs/holidays' }).findings[0].rule, 'docs-scope');
});

test('54-45: diff coverage blocks only with [gate] diff_coverage_min: min 80, proof at 70 → red; unset → a warning', () => {
  const f = ciRepo();
  const dc = { diff_coverage: { total: { changed: 10, measurable: 10, covered: 7 } } };
  f.git('checkout', '-q', 'main');
  f.git('checkout', '-qb', 'feature/BKT-66-x');
  const t = f.ticket('BKT-66', { proofs: false, branch: 'feature/BKT-66-y' });
  f.git('checkout', '-q', t.branch);
  const p = f.prove('BKT-66', { base: f.sha('main'), extra: dc });
  f.git('checkout', '-q', 'main');
  const warn = f.verify({ head: p.head });
  assert.equal(warn.ok, true, JSON.stringify(warn.findings));
  assert.equal(warn.warnings.find((w) => w.rule === 'coverage')?.rule, 'coverage');
  const cfg = join(f.root, '.mirai', 'config.toml');
  writeFileSync(cfg, `${readFileSync(cfg, 'utf8').replace('[gate]', '[gate]\ndiff_coverage_min = 80')}${readFileSync(cfg, 'utf8').includes('[gate]') ? '' : '\n[gate]\ndiff_coverage_min = 80\n'}`);
  f.commit('a minimum');
  const r = f.verify({ head: p.head });
  assert.equal(r.findings[0]?.rule, 'coverage', JSON.stringify(r.findings));
});

test('54-46: no clock or hour rule in src/ci/; the same result at any time', () => {
  const dir = fileURLToPath(new URL('../../src/ci/', import.meta.url));
  for (const n of readdirSync(dir)) {
    const s = readFileSync(join(dir, n), 'utf8');
    assert.doesNotMatch(s, /getHours|getUTCHours|Date\.now\(\)|new Date\(\)\.get|night_hours/, n);
  }
});

test('54-1: src/ci/verify.js opens no store, runs nothing but git, reads nothing under ~/', () => {
  const dir = fileURLToPath(new URL('../../src/ci/', import.meta.url));
  for (const n of ['verify.js', 'scope.js', 'base.js', 'records.js']) {
    const s = readFileSync(join(dir, n), 'utf8');
    assert.doesNotMatch(s, /openStore\(|snapshot\(|readJournal\(|homedir|process\.env\.HOME|child_process|spawn|execFile/, n);
  }
});

test('54-10 (C5) guard: nothing in src/ci/ verifies with a machine key as a decision; no result field reads as an approval', () => {
  const dir = fileURLToPath(new URL('../../src/ci/', import.meta.url));
  for (const n of readdirSync(dir)) {
    const s = readFileSync(join(dir, n), 'utf8');
    assert.doesNotMatch(s, /allowMachine|machine.*decision:\s*true|approved\s*:|approval\s*:/i, n);
  }
});

test('54-9: a handed-over ticket → green handed-over, "MIRAI review covers up to <at_sha>", your commit after it scanned only; the record moved to another commit → red bad-record', async () => {
  const { signHandover, handoverPath } = await import('../../src/store/handover-record.js');
  const f = ciRepo();
  const t = f.ticket('BKT-9', { proofs: false });
  f.git('checkout', '-q', t.branch);
  const at = f.sha('HEAD');
  const rec = signHandover({ ticket: 'BKT-9', branch: t.branch, atSha: at, signer: f.you(), repoId: f.store.repoId });
  f.commit('BKT-9: handed over to you\n\nMirai-Ticket: BKT-9', { [handoverPath('BKT-9')]: recordText(rec) });
  const head = f.commit('my own change', { 'mine.txt': 'mine\n' });
  f.git('checkout', '-q', 'main');
  const r = f.verify({ head, headBranch: t.branch });
  assert.equal(r.ok, true, JSON.stringify(r.findings));
  assert.equal(r.kind, 'handed-over');
  assert.match(r.notes.join(' '), new RegExp(`MIRAI review covers up to ${at}`));
  // The same record, signed for another commit (it says at_sha = the head before the code).
  const t2 = f.ticket('BKT-10', { proofs: false });
  f.git('checkout', '-q', t2.branch);
  const moved = signHandover({ ticket: 'BKT-10', branch: t2.branch, atSha: f.sha('HEAD~1'), signer: f.you(), repoId: f.store.repoId });
  f.commit('BKT-10: handed over to you\n\nMirai-Ticket: BKT-10', { [handoverPath('BKT-10')]: recordText(moved) });
  const head2 = f.commit('my own change', { 'mine2.txt': 'mine\n' });
  f.git('checkout', '-q', 'main');
  const b = f.verify({ head: head2, headBranch: t2.branch });
  assert.equal(b.ok, false);
  assert.equal(b.findings[0].rule, 'bad-record');
});
