// Unit 54's R3, two developers, on real GitHub. Probe home A (prep.mjs) is Jet's; this makes probe
// home B (~/.mirai-probes-u54b-*) for Anna: a clone, `mirai init --join`, her key and machine key.
//   node r3-team.mjs <workA> join       B's home, B publishes (one key MR); A merges it (review-mr --key)
//   node r3-team.mjs <workA> handover   a handover signed by B → green; by an unlisted key C → red
//   node r3-team.mjs <workA> revoke     A revokes B's key (retired) by key MR; a handover B signs
//                                       afterwards → red
//   node r3-team.mjs <workA> epic       two machine keys (A's, B's) land one ticket each in one epic
//                                       → the epic PR green
// Every PR and branch goes into r1-state.json, so r1-github.mjs cleanup closes and deletes them.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WT, REAL, probe, signers, ticket, committerOf, trustedAt, verifyMr, openStore } from './lib.mjs';
import { newProbeHome } from '../home.mjs';

const [workArg, step] = process.argv.slice(2);
const A = probe(workArg);
const cfg = JSON.parse(readFileSync(join(A.work, 'probe.json'), 'utf8'));
const int = cfg.int;
const { githubHost, findCli } = await import(`${WT}/src/ship/host.js`);
const host = githubHost({ hostUrl: 'https://github.com', repo: cfg.repo, cli: findCli('gh', process.env, '/'), env: { ...process.env, HOME: REAL } });
const statePath = join(A.work, 'r1-state.json');
const state = JSON.parse(readFileSync(statePath, 'utf8'));
const save = () => writeFileSync(statePath, JSON.stringify(state, null, 2));
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const sA = await signers(A);
const keys = await import(`${WT}/src/sign/keys.js`);
const { signHandover, handoverPath } = await import(`${WT}/src/store/handover-record.js`);
const { recordText } = await import(`${WT}/src/ci/records.js`).catch(() => ({ recordText: (r) => `${JSON.stringify(r, null, 2)}\n` }));
const { ownMrChecks, mergeOwnMr } = await import(`${WT}/src/review/own-mr.js`);

async function verifyRun(sha) {
  for (let i = 0; i < 72; i++) {
    const out = execFileSync('gh', ['api', `repos/${cfg.repo}/commits/${sha}/check-runs?per_page=100`], { encoding: 'utf8' });
    const done = JSON.parse(out).check_runs.find((r) => r.name === 'mirai-verify' && r.status === 'completed');
    if (done) return done;
    await wait(5000);
  }
  return null;
}
function result(label, mr, head, branch, expect) {
  return (async () => {
    const run = await verifyRun(head);
    const live = host.mrState(mr.number);
    A.git('fetch', '-q', 'origin', int, branch);
    const base = A.sha(`origin/${int}`);
    const t = trustedAt({ root: A.root, env: sA.store.gitEnv, base });
    const local = verifyMr({ root: A.root, env: sA.store.gitEnv, repoId: sA.store.repoId, base, target: { branch: int, sha: base }, head: { sha: head, branch }, trusted: t });
    const got = live.verify.state === 'red' ? `red ${live.verify.rule}` : live.verify.state;
    const secs = run ? Math.round((Date.parse(run.completed_at) - Date.parse(run.started_at)) / 1000) : null;
    const pass = expect === 'green' ? got === 'green' && local.ok : got.startsWith('red') && !local.ok;
    state.results[`R3 ${label}`] = { pr: mr.number, head, host: live.verify, secs, local: { ok: local.ok, kind: local.kind, rules: local.findings.map((f) => f.rule), why: local.findings.map((f) => f.why) }, expect, pass };
    save();
    A.log(`${pass ? 'PASS' : 'FAIL'}  R3 ${label}: host ${got} (${secs}s), here ${local.ok ? 'green' : `red ${local.findings.map((f) => `${f.rule}: ${f.why}`).join('; ')}`} (${local.kind}); expected ${expect}  PR #${mr.number}`);
  })();
}
function pushPr(git, branch, title, base = int) {
  git('push', '-q', '-f', 'origin', `${branch}:${branch}`);
  if (!state.branches.includes(branch)) state.branches.push(branch);
  const mr = host.openMr({ base, head: branch, title, body: 'Unit 54 rehearsal (R3): a throwaway PR; closed and deleted after.' });
  state.prs.push(mr.number);
  save();
  return mr;
}
// A's review-mr --key: the checks, each fingerprint shown, then the merge.
async function mergeKeyMr(number, kind = 'key') {
  A.git('fetch', '-q', 'origin', int, `pull/${number}/head`);
  await wait(4000);
  await verifyRun(host.mrState(number).head);
  const c = ownMrChecks({ cwd: A.root, env: A.env, number, kind, hostOf: () => host });
  A.log(`review-mr --${kind} ${number}:\n  ${c.lines.join('\n  ')}`);
  const m = mergeOwnMr(c);
  A.log(`  merged as ${m.mergeSha.slice(0, 7)}`);
  A.git('fetch', '-q', 'origin', int);
  A.git('checkout', '-q', int);
  A.git('reset', '-q', '--hard', `origin/${int}`);
  return c;
}
// A handover branch: MIRAI's record and code, the handover record signed by `signer` at the code
// head, then the owner's own commit.
function handoverBranch(id, signer, owner) {
  A.git('fetch', '-q', 'origin', int);
  const base = A.sha(`origin/${int}`);
  const t = ticket(A, sA, id, { from: `origin/${int}`, integration: base, branch: `mirai-probe/54-${id}`, proofs: false });
  const rec = signHandover({ ticket: id, branch: t.branch, atSha: t.head, signer, repoId: sA.store.repoId });
  A.commit(`${id}: handed over to you\n\nMirai-Ticket: ${id}`, { [handoverPath(id)]: recordText(rec) }, { author: { name: 'MIRAI', email: committerOf(trustedAt({ root: A.root, env: sA.store.gitEnv, base })) } });
  const head = A.commit(`${id}: the owner's change`, { [`probe/${id}-owner.txt`]: 'mine\n' }, { author: owner });
  return { branch: t.branch, head };
}

const anna = { name: 'Anna', email: 'anna@example.invalid' };
const B = state.B ? probe(state.B.work) : null;

if (step === 'join') {
  const work = realpathSync(newProbeHome('u54b', { base: REAL, span: true }));
  const home = join(work, 'home');
  for (const d of [home, join(home, '.config', 'mirai'), join(work, 'log')]) mkdirSync(d, { recursive: true, mode: 0o700 });
  writeFileSync(join(home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Anna Probe"\nauthor_email = "anna@example.invalid"\n', { mode: 0o600 });
  const env = { ...A.env, HOME: home };
  writeFileSync(join(work, 'env.json'), JSON.stringify(env, null, 2));
  writeFileSync(join(work, 'probe.json'), JSON.stringify(cfg, null, 2));
  execFileSync('git', ['clone', '-q', '--branch', int, `git@github.com:${cfg.repo}.git`, join(work, 'repo')], { stdio: 'inherit' });
  const { join: joinStore } = await import(`${WT}/src/install/join.js`);
  const j = joinStore({ cwd: join(work, 'repo'), env, branch: int });
  const b = keys.createKeyPair(env, { label: 'anna' });
  const bm = keys.createMachineKey(env);
  state.B = { work, human: b.keyId, machine: bm.keyId };
  save();
  const Bp = probe(work);
  Bp.log(`B joined (${JSON.stringify(j).slice(0, 160)}); key ${b.keyId}, machine key ${bm.keyId}`);
  const { publishKeys } = await import(`${WT}/src/sign/publish.js`);
  const r = await publishKeys({ cwd: Bp.root, env, loadHuman: async () => keys.loadSigningKey(env), hostOf: () => host });
  Bp.log(r.lines.join('\n'));
  state.branches.push(r.branch);
  state.prs.push(r.mr.number);
  save();
  const run = await verifyRun(r.sha ?? host.mrState(r.mr.number).head);
  A.log(`B's key MR #${r.mr.number}: the host's mirai-verify ${run?.conclusion} (${run ? Math.round((Date.parse(run.completed_at) - Date.parse(run.started_at)) / 1000) : '?'}s)`);
  const c = await mergeKeyMr(r.mr.number);
  const named = c.lines.some((l) => /adds key anna/.test(l));
  state.results['R3 key MR'] = { pr: r.mr.number, host: run?.conclusion, lines: c.lines, named, pass: run?.conclusion === 'success' && named };
  save();
  A.log(`${state.results['R3 key MR'].pass ? 'PASS' : 'FAIL'}  R3 key MR green, naming "adds key anna", merged by A's key`);
}

if (step === 'handover') {
  const bKey = keys.loadSigningKey(B.env);
  const h1 = handoverBranch('SAMPLE-561', bKey, anna);
  const m1 = pushPr(A.git, h1.branch, 'SAMPLE-561: handed over, signed by B');
  // Key C: never listed.
  const cHome = join(A.work, 'c-home');
  mkdirSync(join(cHome, '.config', 'mirai'), { recursive: true, mode: 0o700 });
  keys.createKeyPair({ HOME: cHome, PATH: A.env.PATH }, { label: 'carol' });
  const h2 = handoverBranch('SAMPLE-562', keys.loadSigningKey({ HOME: cHome, PATH: A.env.PATH }), anna);
  const m2 = pushPr(A.git, h2.branch, 'SAMPLE-562: handed over, signed by an unlisted key C');
  A.git('checkout', '-q', int);
  await result('handover signed by B', m1, h1.head, h1.branch, 'green');
  await result('handover signed by unlisted C', m2, h2.head, h2.branch, 'red');
}

if (step === 'revoke') {
  A.git('fetch', '-q', 'origin', int);
  A.git('checkout', '-q', int);
  A.git('reset', '-q', '--hard', `origin/${int}`);
  const { revokeByMr } = await import(`${WT}/src/sign/publish.js`);
  const r = state.revoke ?? revokeByMr({ cwd: A.root, env: A.env, keyId: state.B.human, reason: 'retired', note: 'R3: Anna left the probe', hostOf: () => host });
  if (!state.revoke) {
    A.log(r.lines.join('\n'));
    state.branches.push(r.branch);
    state.prs.push(r.mr.number);
    state.revoke = { branch: r.branch, mr: { number: r.mr.number } };
    save();
  }
  await mergeKeyMr(r.mr.number);
  await wait(1500);
  const h3 = handoverBranch('SAMPLE-563', keys.loadSigningKey(B.env), anna);
  const m3 = pushPr(A.git, h3.branch, 'SAMPLE-563: handed over, signed by B after the revocation');
  A.git('checkout', '-q', int);
  await result('handover by B after revocation', m3, h3.head, h3.branch, 'red');
}

if (step === 'epic') {
  const { ensureEpicBranch } = await import(`${WT}/src/epic/branch.js`);
  const { snapshot, trustedConfig } = await import(`${WT}/src/trust/snapshot.js`);
  A.git('fetch', '-q', 'origin', int);
  A.git('checkout', '-q', int);
  A.git('reset', '-q', '--hard', `origin/${int}`);
  const epic = 'SAMPLE-570';
  const branch = `mirai-probe/54-epic-${epic}`;
  const trust = snapshot({ cwd: A.root, env: A.env });
  ensureEpicBranch({ store: sA.store, env: A.env, trust, config: trustedConfig(trust), keys: keys.branchKeys(sA.store.checkout, sA.store.branch, sA.store.gitEnv), signer: () => sA.machine(), epic, branch, host, unattended: true });
  state.branches.push(branch);
  save();
  const integration = A.sha(`origin/${int}`);
  const bMachine = { ...keys.loadMachineKey(B.env), kind: 'machine' };
  for (const [id, signer] of [['SAMPLE-571', sA.machine()], ['SAMPLE-572', bMachine]]) {
    A.git('fetch', '-q', 'origin', branch);
    const t = ticket(A, sA, id, { from: `origin/${branch}`, integration, branch: `mirai-probe/54-${id}`, parent: branch, proofSigner: signer, recordSigner: signer });
    const mr = pushPr(A.git, t.branch, `${id}: probe ticket by ${signer.keyId}`, branch);
    await wait(3000);
    const { mergeSha } = host.mergeMr(mr.number, { head: t.head, base: branch });
    A.log(`landed ${id} (signed by ${signer.keyId}) as ${mergeSha.slice(0, 7)}`);
  }
  A.git('fetch', '-q', 'origin', branch);
  const head = A.sha(`origin/${branch}`);
  const emr = host.openMr({ base: int, head: branch, title: `${epic}: two laptops' lands`, body: 'Unit 54 rehearsal (R3).' });
  state.prs.push(emr.number);
  save();
  await result('epic with two machine keys', emr, head, branch, 'green');
}
void openStore;
