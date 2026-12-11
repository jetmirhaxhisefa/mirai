// Unit 54's R5 on personal gitlab.com (jettmir.h/mirai-sample-app, private), only with
// GLAB_CONFIG_DIR=~/.config/glab-personal (glab's default config is the work GitLab: never used).
// The probe home comes from prep.mjs --host gitlab --suffix g. Branches under mirai-probe/54-*.
//   GLAB_CONFIG_DIR=~/.config/glab-personal node r5-gitlab.mjs <work> setup    ci setup (Q-2 C: the job
//                                                     in the repo), merged by review-mr --ci; M2 listed, revoked lost
//   ... cases     (a)-(f) as MRs into the integration branch, the job's colour + the local result
//   ... skip      a [skip ci] push on (a)'s branch: the gate says "none", not green (54-23)
//   ... doctor    the merge-gate item from the project's settings
//   ... cleanup   MRs closed, probe branches deleted
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WT, REAL, probe, signers, ticket, glab, trustedAt, verifyMr } from './lib.mjs';

const PERSONAL = join(REAL, '.config', 'glab-personal');
if (process.env.GLAB_CONFIG_DIR !== PERSONAL) throw new Error(`run it with GLAB_CONFIG_DIR=${PERSONAL}`);
const [workArg, step] = process.argv.slice(2);
const p = probe(workArg);
const cfg = JSON.parse(readFileSync(join(p.work, 'probe.json'), 'utf8'));
if (cfg.host !== 'gitlab') throw new Error('not a GitLab probe home');
const int = cfg.int;
// The harness's pushes: glab's credential helper, with the personal config.
const helper = ['-c', 'credential.helper=', '-c', `credential.https://gitlab.com.helper=!glab auth git-credential`];
const push = (...a) => p.git(...helper, 'push', '-q', ...a);
const { gitlabHost } = await import(`${WT}/src/ship/gitlab.js`);
const H = await import(`${WT}/src/ship/host.js`);
const host = gitlabHost({ hostUrl: 'https://gitlab.com', repo: cfg.repo, cli: H.findCli('glab', process.env, '/'), env: { PATH: process.env.PATH, HOME: REAL, GLAB_CONFIG_DIR: PERSONAL } }, { runCli: H.runCli, withJsonFile: H.withJsonFile, hostError: H.hostError, failed: H.failed, hostComment: H.hostComment, cleanTitle: H.cleanTitle, baseCheck: H.baseCheck });
const statePath = join(p.work, 'r5-state.json');
const state = (() => {
  try {
    return JSON.parse(readFileSync(statePath, 'utf8'));
  } catch {
    return { mrs: [], branches: [], results: {} };
  }
})();
const save = () => writeFileSync(statePath, JSON.stringify(state, null, 2));
const s = await signers(p);
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const enc = encodeURIComponent(cfg.repo);

// The newest pipeline on `sha`, finished (polls up to 10 minutes): { status, job, secs }.
async function pipeline(sha) {
  for (let i = 0; i < 120; i++) {
    const ps = JSON.parse(glab(['api', `projects/${enc}/pipelines?sha=${sha}&per_page=5`]));
    const pl = ps[0];
    if (pl && ['success', 'failed', 'canceled', 'skipped'].includes(pl.status)) {
      const jobs = JSON.parse(glab(['api', `projects/${enc}/pipelines/${pl.id}/jobs`]));
      const job = jobs.find((j) => j.name === 'mirai-verify');
      return { id: pl.id, status: pl.status, source: pl.source, job: job ? { status: job.status, secs: Math.round(job.duration ?? 0), id: job.id } : null };
    }
    await wait(5000);
  }
  return null;
}
function openMr(branch, title) {
  push('-f', 'origin', `${branch}:${branch}`);
  if (!state.branches.includes(branch)) state.branches.push(branch);
  const mr = host.openMr({ base: int, head: branch, title, body: 'Unit 54 rehearsal (R5): a throwaway MR; closed and deleted after.' });
  state.mrs.push(mr.number);
  save();
  return mr;
}
async function record(label, mr, head, { headBranch, expect }) {
  const pl = await pipeline(head);
  await wait(2000);
  const live = host.mrState(mr.number);
  p.git(...helper, 'fetch', '-q', 'origin', int);
  const base = p.sha(`origin/${int}`);
  const local = verifyMr({ root: p.root, env: s.store.gitEnv, repoId: s.store.repoId, base, target: { branch: int, sha: base }, head: { sha: head, branch: headBranch }, trusted: trustedAt({ root: p.root, env: s.store.gitEnv, base }) });
  const got = live.verify.state === 'red' ? `red ${live.verify.rule}` : live.verify.state;
  const pass = expect === 'green' ? got === 'green' && local.ok : got.startsWith('red') && !local.ok && (expect === 'red' || got === expect);
  state.results[label] = { mr: mr.number, head, pipeline: pl, host: live.verify, local: { ok: local.ok, kind: local.kind, rules: local.findings.map((f) => f.rule) }, expect, pass };
  save();
  p.log(`${pass ? 'PASS' : 'FAIL'}  R5 ${label}: host ${got} (pipeline ${pl?.status}, job ${pl?.job?.status} ${pl?.job?.secs}s), here ${local.ok ? 'green' : `red ${local.findings.map((f) => f.rule).join(',')}`} (${local.kind}); expected ${expect}  !${mr.number}`);
}

if (step === 'setup') {
  const { ciSetup } = await import(`${WT}/src/ci/setup.js`);
  p.git(...helper, 'fetch', '-q', 'origin', int);
  p.git('checkout', '-q', int);
  p.git('reset', '-q', '--hard', `origin/${int}`);
  const r = await ciSetup({ cwd: p.root, env: p.env, signer: async () => s.you(), hostOf: () => host });
  p.log(r.lines.join('\n'));
  state.branches.push(r.branch);
  state.mrs.push(r.mr.number);
  save();
  const pl = await pipeline(r.sha);
  p.log(`the CI MR's pipeline: ${JSON.stringify(pl)}`);
  state.results.setupPipeline = pl;
  save();
  p.git(...helper, 'fetch', '-q', 'origin', `refs/merge-requests/${r.mr.number}/head`);
  const { ownMrChecks, mergeOwnMr } = await import(`${WT}/src/review/own-mr.js`);
  const c = ownMrChecks({ cwd: p.root, env: p.env, number: r.mr.number, kind: 'ci', hostOf: () => host });
  p.log(`review-mr --ci !${r.mr.number}:\n  ${c.lines.join('\n  ')}`);
  const merged = mergeOwnMr(c);
  p.log(`merged the CI MR as ${merged.mergeSha.slice(0, 7)}`);
  p.git(...helper, 'fetch', '-q', 'origin', int);
  p.git('reset', '-q', '--hard', `origin/${int}`);
  const { createMachineKey, writePublicKeyFile, writeRevocation } = await import(`${WT}/src/sign/keys.js`);
  const m2home = join(p.work, 'm2home');
  mkdirSync(join(m2home, '.config', 'mirai'), { recursive: true, mode: 0o700 });
  const m2 = createMachineKey({ HOME: m2home, PATH: p.env.PATH });
  writePublicKeyFile(p.root, m2.keyId, m2.publicPem, { machine: true });
  p.commit('laptop M2\'s machine key [skip ci]');
  writeRevocation(p.root, m2.keyId, { reason: 'lost' });
  p.commit('revoke laptop M2 (lost) [skip ci]');
  push('origin', `${int}:${int}`);
  state.m2 = { home: m2home, keyId: m2.keyId };
  save();
  p.log(`M2 ${m2.keyId} listed and revoked (lost) on ${int}`);
}

if (step === 'cases') {
  p.git(...helper, 'fetch', '-q', 'origin', int);
  const base = p.sha(`origin/${int}`);
  const from = `origin/${int}`;
  const mirai = { name: 'MIRAI', email: 'mirai@localhost' };
  const anna = { name: 'Anna', email: 'anna@example.invalid' };
  const a = ticket(p, s, 'SAMPLE-581', { from, integration: base, branch: 'mirai-probe/54-ga' });
  const ma = openMr(a.branch, 'SAMPLE-581: probe ticket (proven)');
  const b = ticket(p, s, 'SAMPLE-582', { from, integration: base, branch: 'mirai-probe/54-gb' });
  const bHead = p.commit('SAMPLE-582: after the review\n\nMirai-Ticket: SAMPLE-582', { 'probe/SAMPLE-582.txt': 'changed after review\n' }, { author: mirai });
  const mb = openMr(b.branch, 'SAMPLE-582: probe ticket (a commit after review)');
  const c = ticket(p, s, 'SAMPLE-583', { from, integration: base, branch: 'mirai-probe/54-gc', mutate: (proof) => ({ ...proof, signature: { ...proof.signature, sig: (proof.signature.sig[0] === 'A' ? 'B' : 'A') + proof.signature.sig.slice(1) } }) });
  const mc = openMr(c.branch, 'SAMPLE-583: probe ticket (a forged proof)');
  const { loadMachineKey } = await import(`${WT}/src/sign/keys.js`);
  const d = ticket(p, s, 'SAMPLE-584', { from, integration: base, branch: 'mirai-probe/54-gd', proofSigner: { ...loadMachineKey({ HOME: state.m2.home, PATH: p.env.PATH }), kind: 'machine' } });
  const md = openMr(d.branch, 'SAMPLE-584: probe ticket (proofs by a lost key)');
  // (e) an MR that edits MIRAI's job to `exit 0` (GitLab runs the MR's own pipeline: Q-2 (A) is
  // advisory; the job's own check of MIRAI's files still says red).
  p.git('checkout', '-q', '-B', 'mirai-probe/54-ge', from);
  const jobPath = join(p.root, '.mirai/ci/gitlab-verify.yml');
  const edited = readFileSync(jobPath, 'utf8').replace(/node [^\n]*ci verify[^\n]*/, 'exit 0');
  const eHead = p.commit('make the check pass', { '.mirai/ci/gitlab-verify.yml': edited }, { author: anna });
  const me = openMr('mirai-probe/54-ge', 'probe: edits the job to exit 0');
  p.git('checkout', '-q', '-B', 'mirai-probe/54-gf', from);
  const fHead = p.commit('fix a typo in the README', { 'README.md': `${readFileSync(join(p.root, 'README.md'), 'utf8')}\n<!-- probe -->\n` }, { author: anna });
  const mf = openMr('mirai-probe/54-gf', 'probe: a colleague\'s plain MR');
  p.git('checkout', '-q', int);
  state.heads = { a: a.head, aBranch: a.branch, aMr: ma.number };
  save();
  await record('a ticket, proven', ma, a.head, { headBranch: a.branch, expect: 'green' });
  await record('b commit after review', mb, bHead, { headBranch: b.branch, expect: 'red stale' });
  await record('c forged proof', mc, c.head, { headBranch: c.branch, expect: 'red' });
  await record('d proofs by a lost key', md, d.head, { headBranch: d.branch, expect: 'red' });
  await record('e job edited to exit 0', me, eHead, { headBranch: 'mirai-probe/54-ge', expect: 'red' });
  await record('f colleague plain MR', mf, fHead, { headBranch: 'mirai-probe/54-gf', expect: 'green' });
}

if (step === 'skip') {
  const { ciGate } = await import(`${WT}/src/ci/gate.js`);
  p.git('checkout', '-q', state.heads.aBranch);
  const head = p.commit('SAMPLE-581: a note [skip ci]', { 'probe/note.txt': 'skip\n' }, { author: { name: 'Anna', email: 'anna@example.invalid' } });
  push('-f', 'origin', `${state.heads.aBranch}:${state.heads.aBranch}`);
  p.git('checkout', '-q', int);
  await wait(20000);
  const live = host.mrState(state.heads.aMr);
  p.git(...helper, 'fetch', '-q', 'origin', int);
  const g = ciGate({ store: s.store, host, integration: int, live, item: `mr-${state.heads.aMr}`, mr: state.heads.aMr, head, headBranch: state.heads.aBranch, fallbackBase: p.sha(`origin/${int}`) });
  const pass = live.verify.state === 'none' && !/on the host green/.test(g.decision.line);
  state.results.skip = { head, host: live.verify, line: g.decision.line, ok: g.decision.ok, pass };
  save();
  p.log(`${pass ? 'PASS' : 'FAIL'}  R5 [skip ci]: host ${live.verify.state}; the gate: ${g.decision.line}${g.decision.problem ? ` (refused: ${g.decision.problem.why})` : ''}`);
}

if (step === 'doctor') {
  const { mergeGate } = await import(`${WT}/src/doctor/merge-gate.js`);
  p.git(...helper, 'fetch', '-q', 'origin', int);
  const base = p.sha(`origin/${int}`);
  const t = trustedAt({ root: p.root, env: s.store.gitEnv, base });
  const facts = host.gateFacts({ integration: int });
  const text = (path) => {
    try {
      return p.git('show', `origin/${int}:${path}`);
    } catch {
      return null;
    }
  };
  const item = mergeGate({ mode: 'full', hostName: 'gitlab', integration: int, config: t.config, facts, local: { launcher: null, gitlabJob: text('.mirai/ci/gitlab-verify.yml') }, events: [] });
  state.results.doctor = { facts, item };
  save();
  p.log(`R5 doctor merge gate: ${item.gate}: ${item.detail}${item.fix ? ` | fix: ${item.fix}` : ''}`);
}

if (step === 'cleanup') {
  for (const n of state.mrs) {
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
  p.log(`closed ${state.mrs.length} MRs, deleted ${state.branches.length + 1} branches`);
}
