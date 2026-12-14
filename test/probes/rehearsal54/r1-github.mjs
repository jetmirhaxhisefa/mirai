// Unit 54's R1/R2/R4 on real GitHub (jetmirhaxhisefa/mirai-sample-app, private). Every branch is
// under mirai-probe/54-*; the launcher goes on main for the rehearsal and is taken off after.
//   node r1-github.mjs <work> setup     mirai ci setup on the probe's integration branch (a real MR),
//                                       merged through review-mr --ci's checks; the launcher put on
//                                       main; a second machine key listed, then revoked as lost
//   node r1-github.mjs <work> cases     R1 (a)-(f): PRs into the integration branch, each run's result
//                                       and time; the local result beside it; R2 on (a) and (b)
//   node r1-github.mjs <work> doctor    R4: doctor's merge-gate item from the host's facts
//   node r1-github.mjs <work> cleanup   PRs closed, probe branches deleted, main's launcher removed
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WT, REAL, probe, signers, ticket, gh, ghJson, trustedAt } from './lib.mjs';

const [workArg, step] = process.argv.slice(2);
const p = probe(workArg);
const cfg = JSON.parse(readFileSync(join(p.work, 'probe.json'), 'utf8'));
const { githubHost, findCli } = await import(`${WT}/src/ship/host.js`);
const host = githubHost({ hostUrl: 'https://github.com', repo: cfg.repo, cli: findCli('gh', process.env, '/'), env: { ...process.env, HOME: REAL } });
const statePath = join(p.work, 'r1-state.json');
const state = (() => {
  try {
    return JSON.parse(readFileSync(statePath, 'utf8'));
  } catch {
    return { prs: [], branches: [], results: {} };
  }
})();
const save = () => writeFileSync(statePath, JSON.stringify(state, null, 2));
const s = await signers(p);
const int = cfg.int;
const wait = (ms) => new Promise((r) => setTimeout(r, ms));

// The newest mirai-verify check run on `sha`, completed (polls up to 6 minutes).
async function verifyRun(sha) {
  for (let i = 0; i < 72; i++) {
    const runs = ghJson(['api', `repos/${cfg.repo}/commits/${sha}/check-runs?per_page=100`]).check_runs.filter((r) => r.name === 'mirai-verify');
    const done = runs.find((r) => r.status === 'completed');
    if (done) return done;
    await wait(5000);
  }
  return null;
}

function pushPr(branch, title, { base = int } = {}) {
  p.git('push', '-q', '-f', 'origin', `${branch}:${branch}`);
  if (!state.branches.includes(branch)) state.branches.push(branch);
  const made = host.openMr({ base, head: branch, title, body: 'Unit 54 rehearsal (R1): a throwaway PR; closed and deleted after.' });
  state.prs.push(made.number);
  save();
  return made;
}

async function record(label, mr, head, { headBranch, expect }) {
  const run = await verifyRun(head);
  const live = host.mrState(mr.number);
  const t = trustedAt({ root: p.root, env: s.store.gitEnv, base: p.sha(`origin/${int}`) });
  const { verifyMr } = await import(`${WT}/src/ci/verify.js`);
  const local = verifyMr({ root: p.root, env: s.store.gitEnv, repoId: s.store.repoId, base: p.sha(`origin/${int}`), target: { branch: int, sha: p.sha(`origin/${int}`) }, head: { sha: head, branch: headBranch }, trusted: t });
  const secs = run ? Math.round((Date.parse(run.completed_at) - Date.parse(run.started_at)) / 1000) : null;
  const r = { pr: mr.number, head, host: live.verify, conclusion: run?.conclusion ?? 'none', secs, local: { ok: local.ok, kind: local.kind, rules: local.findings.map((f) => f.rule) }, expect };
  const got = live.verify.state === 'red' ? `red ${live.verify.rule}` : live.verify.state;
  r.pass = expect === 'green' ? got === 'green' && local.ok : got.startsWith('red') && !local.ok && (expect === 'red' || got === `red ${expect.replace(/^red /, '')}`);
  state.results[label] = r;
  save();
  p.log(`${r.pass ? 'PASS' : 'FAIL'}  ${label}: host ${got} (${r.conclusion}, ${secs}s), here ${local.ok ? 'green' : `red ${r.local.rules.join(',')}`} (${local.kind}); expected ${expect}  PR #${mr.number}`);
  return r;
}

if (step === 'setup') {
  const { ciSetup } = await import(`${WT}/src/ci/setup.js`);
  p.git('fetch', '-q', 'origin', int);
  p.git('checkout', '-q', int);
  p.git('reset', '-q', '--hard', `origin/${int}`);
  let r;
  try {
    r = await ciSetup({ cwd: p.root, env: p.env, signer: async () => s.you(), hostOf: () => host });
    p.log(r.lines.join('\n'));
  } catch (err) {
    // F141: gh's login without the `workflow` scope can't push a workflow file. Logged with its hint;
    // the harness then pushes MIRAI's own commit over SSH and opens the MR the way ciSetup does.
    if (err.code !== 'push-refused' || !err.sha) throw err;
    p.log(`ciSetup: ${err.message}\n  hint: ${err.hint}`);
    p.git('push', '-q', 'origin', `${err.sha}:refs/heads/${err.branch}`);
    const mr = host.openMr({ base: int, head: err.branch, title: 'MIRAI CI check (mirai ci setup)', body: 'MIRAI\'s CI check (unit 54 rehearsal; pushed over SSH, F141).' });
    r = { branch: err.branch, sha: err.sha, mr };
    state.f141 = { why: err.message, hint: err.hint };
    p.log(`pushed ${err.branch} (${err.sha.slice(0, 7)}) over SSH, opened PR #${mr.number}`);
  }
  state.branches.push(r.branch);
  state.prs.push(r.mr.number);
  save();
  p.git('fetch', '-q', 'origin', `${r.branch}:${r.branch}`);
  const { ownMrChecks, mergeOwnMr } = await import(`${WT}/src/review/own-mr.js`);
  await wait(4000);
  const c = ownMrChecks({ cwd: p.root, env: p.env, number: r.mr.number, kind: 'ci', hostOf: () => host });
  p.log(`review-mr --ci ${r.mr.number}:\n  ${c.lines.join('\n  ')}`);
  const merged = mergeOwnMr(c);
  p.log(`merged the CI MR as ${merged.mergeSha.slice(0, 7)}`);
  p.git('fetch', '-q', 'origin', int);
  p.git('reset', '-q', '--hard', `origin/${int}`);
  // The launcher on main (GitHub runs pull_request_target from the default branch), by a plain
  // push over SSH (the contents API needs the same `workflow` scope, F141).
  p.git('fetch', '-q', 'origin', 'main');
  p.git('checkout', '-q', '-B', 'probe-main', 'origin/main');
  p.git('checkout', `origin/${int}`, '--', '.github/workflows/mirai-verify.yml');
  p.git('-c', 'user.name=MIRAI Probe', '-c', 'user.email=probe@example.invalid', 'commit', '-qm', 'unit 54 rehearsal: the launcher on main (removed after)', '--', '.github/workflows/mirai-verify.yml');
  state.mainBefore = p.sha('origin/main');
  p.git('push', '-q', 'origin', 'probe-main:main');
  state.mainLauncher = p.sha('probe-main');
  p.git('checkout', '-q', int);
  save();
  p.log(`the launcher on main at ${state.mainLauncher.slice(0, 7)}`);
  // A second machine key (laptop M2), listed, then revoked as lost (for case d).
  const { createMachineKey, writePublicKeyFile, writeRevocation } = await import(`${WT}/src/sign/keys.js`);
  const m2home = join(p.work, 'm2home');
  mkdirSync(join(m2home, '.config', 'mirai'), { recursive: true, mode: 0o700 });
  const m2 = createMachineKey({ HOME: m2home, PATH: p.env.PATH });
  writePublicKeyFile(p.root, m2.keyId, m2.publicPem, { machine: true });
  p.commit('laptop M2\'s machine key');
  writeRevocation(p.root, m2.keyId, { reason: 'lost', now: () => new Date(Date.now() + 120_000) });
  p.commit('revoke laptop M2 (lost)');
  p.git('push', '-q', 'origin', `${int}:${int}`);
  state.m2 = { home: m2home, keyId: m2.keyId };
  save();
  p.log(`M2 ${m2.keyId} listed and revoked (lost) on ${int}`);
}

if (step === 'cases') {
  p.git('fetch', '-q', 'origin', int);
  const base = p.sha(`origin/${int}`);
  const from = `origin/${int}`;
  // (a) a ticket PR, proven.
  const a = ticket(p, s, 'SAMPLE-541', { from, integration: base, branch: 'mirai-probe/54-a' });
  const ma = pushPr(a.branch, 'SAMPLE-541: probe ticket (proven)');
  // (b) a commit added after review.
  const b = ticket(p, s, 'SAMPLE-542', { from, integration: base, branch: 'mirai-probe/54-b' });
  const bHead = p.commit('SAMPLE-542: after the review\n\nMirai-Ticket: SAMPLE-542', { 'probe/SAMPLE-542.txt': 'changed after review\n' }, { author: { name: 'MIRAI', email: 'mirai@localhost' } });
  const mb = pushPr(b.branch, 'SAMPLE-542: probe ticket (a commit after review)');
  // (c) a forged proof: one character of the gate proof's signature changed.
  const c = ticket(p, s, 'SAMPLE-543', { from, integration: base, branch: 'mirai-probe/54-c', mutate: (proof) => ({ ...proof, signature: { ...proof.signature, sig: (proof.signature.sig[0] === 'A' ? 'B' : 'A') + proof.signature.sig.slice(1) } }) });
  const mc = pushPr(c.branch, 'SAMPLE-543: probe ticket (a forged proof)');
  // (d) proofs signed by M2, revoked as lost.
  const { loadMachineKey } = await import(`${WT}/src/sign/keys.js`);
  const m2 = { ...loadMachineKey({ HOME: state.m2.home, PATH: p.env.PATH }), kind: 'machine' };
  const d = ticket(p, s, 'SAMPLE-544', { from, integration: base, branch: 'mirai-probe/54-d', proofSigner: m2 });
  const md = pushPr(d.branch, 'SAMPLE-544: probe ticket (proofs by a lost key)');
  // (e) a PR that edits the launcher to exit 0.
  p.git('checkout', '-q', '-B', 'mirai-probe/54-e', from);
  const launcherPath = join(p.root, '.github/workflows/mirai-verify.yml');
  const eHead = p.commit('make the check pass', { '.github/workflows/mirai-verify.yml': readFileSync(launcherPath, 'utf8').replace(/node \.mirai\/framework\/bin\/mirai\.js ci verify[^\n]*/, 'exit 0') }, { author: { name: 'Anna', email: 'anna@example.invalid' } });
  const me = pushPr('mirai-probe/54-e', 'probe: edits the launcher to exit 0');
  // (f) a colleague's plain PR: app code only, a plain push.
  p.git('checkout', '-q', '-B', 'mirai-probe/54-f', from);
  const fHead = p.commit('fix a typo in the README', { 'README.md': `${readFileSync(join(p.root, 'README.md'), 'utf8')}\n<!-- probe -->\n` }, { author: { name: 'Anna', email: 'anna@example.invalid' } });
  const mf = pushPr('mirai-probe/54-f', 'probe: a colleague\'s plain PR');
  p.git('checkout', '-q', int);
  await record('a ticket, proven', ma, a.head, { headBranch: a.branch, expect: 'green' });
  await record('b commit after review', mb, bHead, { headBranch: b.branch, expect: 'red stale' });
  await record('c forged proof', mc, c.head, { headBranch: c.branch, expect: 'red' });
  await record('d proofs by a lost key', md, d.head, { headBranch: d.branch, expect: 'red' });
  const re = await record('e launcher edited to exit 0', me, eHead, { headBranch: 'mirai-probe/54-e', expect: 'red mirai-files' });
  // (e): the run used main's launcher, not the PR's.
  const run = ghJson(['api', `repos/${cfg.repo}/commits/${eHead}/check-runs?per_page=100`]).check_runs.find((r) => r.name === 'mirai-verify');
  const wf = run ? ghJson(['api', `repos/${cfg.repo}/actions/jobs/${run.id}`]) : null;
  const runInfo = wf ? ghJson(['api', `repos/${cfg.repo}/actions/runs/${wf.run_id}`]) : null;
  state.results['e launcher edited to exit 0'].workflowSha = runInfo?.head_sha ?? null;
  state.results['e launcher edited to exit 0'].mainSha = ghJson(['api', `repos/${cfg.repo}/git/ref/heads/main`]).object.sha;
  p.log(`  (e) the run's workflow sha ${String(runInfo?.head_sha).slice(0, 7)} (main is ${state.results['e launcher edited to exit 0'].mainSha.slice(0, 7)}); event ${runInfo?.event}`);
  void re;
  await record('f colleague plain PR', mf, fHead, { headBranch: 'mirai-probe/54-f', expect: 'green' });
  // R2: the gate review-mr and merge run, on (b) and (a).
  const { ciGate } = await import(`${WT}/src/ci/gate.js`);
  for (const [label, mr, head, br] of [['b', mb, bHead, b.branch], ['a', ma, a.head, a.branch]]) {
    const g = ciGate({ store: s.store, host, integration: int, live: host.mrState(mr.number), item: `mr-${mr.number}`, mr: mr.number, head, headBranch: br, fallbackBase: base });
    state.results[`R2 ${label}`] = { ok: g.decision.ok, line: g.decision.line, problem: g.decision.problem };
    p.log(`R2 (${label}) PR #${mr.number}: ${g.decision.line}${g.decision.problem ? `\n      refused: ${g.decision.problem.why}` : '\n      the merge may go on'}`);
    if (label === 'a' && g.decision.ok) {
      const { mergeSha } = host.mergeMr(mr.number, { head, base: int });
      state.results['R2 a'].merged = mergeSha;
      p.log(`R2 (a): merged as ${mergeSha.slice(0, 7)} (a merge commit pinned to the head)`);
    }
  }
  save();
}

if (step === 'epic') {
  // (g) A 2-ticket epic: the epic branch made by MIRAI (ensureEpicBranch, signed record, pushed),
  // two tickets landed as 53 lands them (a ticket PR into the epic branch, merged with a merge commit
  // pinned to its head), the epic PR into the integration branch → green; then a hand commit on the
  // epic branch → red foreign.
  const { ensureEpicBranch } = await import(`${WT}/src/epic/branch.js`);
  const { snapshot, trustedConfig } = await import(`${WT}/src/trust/snapshot.js`);
  const { branchKeys } = await import(`${WT}/src/sign/keys.js`);
  p.git('fetch', '-q', 'origin', int);
  p.git('checkout', '-q', int);
  p.git('reset', '-q', '--hard', `origin/${int}`);
  const epic = 'SAMPLE-550';
  const branch = `mirai-probe/54-epic-${epic}`;
  const trust = snapshot({ cwd: p.root, env: p.env });
  const made = ensureEpicBranch({ store: s.store, env: p.env, trust, config: trustedConfig(trust), keys: branchKeys(s.store.checkout, s.store.branch, s.store.gitEnv), signer: () => s.machine(), epic, branch, host, unattended: true });
  state.branches.push(branch);
  save();
  p.log(`epic branch ${branch}: ${JSON.stringify(made).slice(0, 200)}`);
  const integration = p.sha(`origin/${int}`);
  for (const id of ['SAMPLE-551', 'SAMPLE-552']) {
    p.git('fetch', '-q', 'origin', branch);
    const t = ticket(p, s, id, { from: `origin/${branch}`, integration, branch: `mirai-probe/54-${id}`, parent: branch });
    const mr = pushPr(t.branch, `${id}: probe ticket in ${epic}`, { base: branch });
    await wait(3000);
    const { mergeSha } = host.mergeMr(mr.number, { head: t.head, base: branch });
    p.log(`landed ${id} (PR #${mr.number}) as ${mergeSha.slice(0, 7)}`);
  }
  p.git('fetch', '-q', 'origin', branch);
  const epicHead = p.sha(`origin/${branch}`);
  p.git('checkout', '-q', '-B', branch, `origin/${branch}`);
  const emr = host.openMr({ base: int, head: branch, title: `${epic}: probe epic (2 of 2)`, body: 'Unit 54 rehearsal (R1 g).' });
  state.prs.push(emr.number);
  save();
  await record('g epic PR (2 tickets)', emr, epicHead, { headBranch: branch, expect: 'green' });
  const hand = p.commit('a hand commit on the epic branch', { 'probe/hand.txt': 'by hand\n' }, { author: { name: 'Anna', email: 'anna@example.invalid' } });
  p.git('push', '-q', 'origin', `${branch}:${branch}`);
  await record('g epic PR + hand commit', emr, hand, { headBranch: branch, expect: 'red foreign' });
  p.git('checkout', '-q', int);
}

if (step === 'doctor') {
  const { mergeGate } = await import(`${WT}/src/doctor/merge-gate.js`);
  p.git('fetch', '-q', 'origin', int);
  const facts = host.gateFacts({ integration: int });
  const t = trustedAt({ root: p.root, env: s.store.gitEnv, base: p.sha(`origin/${int}`) });
  let item;
  try {
    const text = (path) => { try { return p.git('show', `origin/${int}:${path}`); } catch { return null; } };
    item = mergeGate({ mode: 'full', hostName: 'github', integration: int, config: t.config, facts, local: { launcher: text('.github/workflows/mirai-verify.yml'), gitlabJob: null }, events: [] });
  } catch (err) {
    item = { error: String(err.message ?? err) };
  }
  state.results.R4 = item;
  save();
  p.log(`R4 doctor merge gate: ${JSON.stringify(item).slice(0, 600)}`);
}

if (step === 'cleanup') {
  for (const n of state.prs) {
    try {
      host.closeMr(n);
    } catch {
      // merged or closed
    }
  }
  for (const b of [...state.branches, int]) {
    try {
      host.deleteBranch(b);
    } catch {
      // gone
    }
  }
  if (state.mainLauncher) {
    // The launcher off main again, by a plain commit over SSH.
    p.git('fetch', '-q', 'origin', 'main');
    p.git('checkout', '-q', '-B', 'probe-main', 'origin/main');
    p.git('rm', '-q', '.github/workflows/mirai-verify.yml');
    // P1's temporary workflow goes too.
    try {
      p.git('rm', '-q', '.github/workflows/mirai-p1.yml');
    } catch {
      // gone already
    }
    p.git('-c', 'user.name=MIRAI Probe', '-c', 'user.email=probe@example.invalid', 'commit', '-qm', 'unit 54 rehearsal: the launcher off main again');
    p.git('push', '-q', 'origin', 'probe-main:main');
    p.git('checkout', '-q', int);
    p.log('the launcher removed from main');
  }
  p.log(`closed ${state.prs.length} PRs, deleted ${state.branches.length} branches`);
}
