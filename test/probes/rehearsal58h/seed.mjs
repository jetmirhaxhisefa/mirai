// seed.mjs <work> | --dry-run [--keep]
//
// The Thudos-sized epic (docs.mjs) on the probe's integration branch, after prep (`prep.mjs`) and
// before publish. One commit: the pinned sample app's old docs/mirai removed (56d's seed: its old
// tickets would wait in the inbox), then 29 documents in docs/mirai/team-roles with the epic and its
// two tickets, 12 accepted ADRs in docs/decisions, 5 more conventions files in .mirai/context.
// No launch, no token. Then the input preview: MIRAI's own fitter (planInputs, the review's fit,
// each lens's folder) on the probe's integration commit, no agent: what each of HIGH's launches
// would get, and what it would leave out by name. Written to <work>/results/inputs-preview.json.
//
// --dry-run: the same seed in a scratch clone of the local sample app (~/Projects/mirai-sample-app
// at the pin, MIRAI from this checkout, a scratch HOME under the system temp folder; never a probe
// home), both tickets approved there with `mirai approve` in-process, then FORCED edited as setup.mjs
// edits it, and the same preview. It proves the documents lint and approve, and prints each lens's
// file count. The scratch folder is deleted at the end (--keep keeps it).
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync, chmodSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { Readable } from 'node:stream';
import { EPIC, FORCED, FORCED_CODE, HIGH, INITIATIVE, KIND, OLD_COUNT, SIZE, U58H_BRANCH, U58H_BRANCHES, WT } from './config.mjs';
import { forcedEdit, seedFiles, shape } from './docs.mjs';

const REAL = process.env.HOME;
const LOCAL_SAMPLE = join(REAL, 'Projects', 'mirai-sample-app');

// The seed on a checkout (the probe's repo, or the dry run's scratch clone): the files written and
// committed on the integration branch. `git` runs git in the repo. Returns the commit's one line.
export function applySeed(root, git) {
  if (existsSync(join(root, 'docs', 'mirai'))) git('rm', '-rq', 'docs/mirai');
  const files = seedFiles();
  for (const [p, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), text);
  }
  git('add', '-A');
  const s = shape(files);
  // --no-verify: the ADRs are written accepted, as a project's own earlier decisions; MIRAI's
  // pre-commit lets only MIRAI write an ADR's status (at your signature), so this one harness commit
  // skips it. The pre-push (the secret scan, on the integration branch) still runs at publish.
  git('commit', '-q', '--no-verify', '-m', `rehearsal prep (58h): a Thudos-sized epic, ${EPIC} (${s.documents} documents in docs/mirai/${INITIATIVE}, ${s.adrs} accepted ADRs, ${s.conventions_added} more conventions files; synthetic content); the old MIRAI documents removed`);
  return git('log', '--oneline', '-1').trim();
}

// FORCED edited on the integration branch after its approval (setup.mjs; the dry run here).
export function applyForcedEdit(root) {
  const path = join(root, 'docs', 'mirai', INITIATIVE, 'tickets', `${FORCED}.md`);
  writeFileSync(path, forcedEdit(readFileSync(path, 'utf8')));
  return `docs/mirai/${INITIATIVE}/tickets/${FORCED}.md`;
}

// The input preview, with MIRAI's own code at the integration commit: HIGH's plan launch, its
// review folder (the approved plan stood in by registry/examples/plan.md, the change by a 6-file
// stand-in diff) and each lens's folder. No agent, no tokens. Returns { plan, review, lenses, ok }.
export async function preview({ cwd, env }) {
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const { snapshot, trustedConfig } = await import(`${WT}/src/trust/snapshot.js`);
  const { effectiveRegistry } = await import(`${WT}/src/trust/overlays.js`);
  const { templateTextOf } = await import(`${WT}/src/config/overlays.js`);
  const { planInputs } = await import(`${WT}/src/agent/inputs.js`);
  const { fitInputs, RANK } = await import(`${WT}/src/agent/fit.js`);
  const { INPUT_LIMITS } = await import(`${WT}/src/launch/strict.js`);
  const { PLAN_MAX_BYTES } = await import(`${WT}/src/agent/plan.js`);
  const { LENSES, lensInputs, lensesFor } = await import(`${WT}/src/review/lenses.js`);
  const store = openStore({ cwd, env });
  const trust = snapshot({ cwd, env });
  const config = trustedConfig(trust);
  const registry = effectiveRegistry(trust, store);
  const common = { root: store.checkout, env: store.gitEnv, commit: trust.baseSha, ticketId: HIGH, config, store, registry };
  const sum = (fit) => ({ files: Object.keys(fit.inputs).length, kib: Math.round(Object.values(fit.inputs).reduce((s, t) => s + Buffer.byteLength(t), 0) / 1024), left_out: (fit.index?.left_out ?? []).map((x) => `${x.name ?? x.id ?? x.path}${process.env.PREVIEW_WHY ? ` (${x.why})` : ''}`), names: Object.keys(fit.inputs) });
  // The plan launch (plan.js: the budget less the fix launch's room).
  const plan = planInputs({ ...common, template: templateTextOf(registry, registry.documentTypes.plan), limits: { bytes: INPUT_LIMITS.bytes - PLAN_MAX_BYTES } });
  // The review (review.js: a quarter of the budget for the ticket's documents, then one fit of them,
  // the review's own files and the whole change).
  const planText = readFileSync(join(WT, 'registry', 'examples', 'plan.md'), 'utf8').replace('risk: normal', 'risk: high');
  const given = planInputs({ ...common, plan: planText, limits: { bytes: Math.floor(INPUT_LIMITS.bytes / 4) }, adrContext: true });
  const changed = ['backend/app/Http/Controllers/TaskController.php', 'backend/routes/api.php', 'backend/app/Models/Task.php', 'backend/tests/Feature/TaskReopenTest.php', 'backend/app/Policies/TaskPolicy.php', 'backend/tests/Feature/TaskPolicyTest.php'];
  const diffText = changed.map((p) => `diff --git a/${p} b/${p}\n--- a/${p}\n+++ b/${p}\n@@ -1,3 +1,9 @@\n+// a stand-in change for the preview\n`).join('');
  const base = (given.index?.files ?? []).filter((e) => typeof given.inputs?.[e.name] === 'string').map((e) => ({ ...e, text: given.inputs[e.name], rank: given.ranks[e.name] }));
  const own = [{ name: 'review.diff', text: diffText, required: true }, { name: 'review-files.json', text: `${JSON.stringify({ files: changed.map((path) => ({ path, status: 'M' })) }, null, 2)}\n`, required: true }];
  const whole = [...changed.map((p, i) => ({ name: `changed-${String(i + 1).padStart(2, '0')}.txt`, path: p, text: `<?php\n// ${p}: the file whole, as the review gets it\n${'// a line of code\n'.repeat(120)}`, rank: RANK.changed })), { name: 'related-tests.json', text: '{"related_tests":[{"path":"backend/tests/Feature/TaskApiTest.php","file":"related-01.txt"}]}\n', rank: RANK.related }, { name: 'related-01.txt', text: `<?php\n${'// an existing test\n'.repeat(200)}`, rank: RANK.related }];
  const { files: _f, left_out: lo, ...rest } = given.index ?? {};
  const review = fitInputs([...base, ...own, ...whole], { index: { ...rest, left_out: lo ?? [] } });
  const names = lensesFor({ adrs: given.ticket.fm.governed_by ?? [] });
  const lenses = Object.fromEntries(names.map((n) => {
    const inputs = lensInputs(n, review.inputs, { plan: planText, ranks: given.ranks });
    const idx = JSON.parse(inputs['index.json']);
    return [n, { files: Object.keys(inputs).length, kib: Math.round(Object.values(inputs).reduce((s, t) => s + Buffer.byteLength(t), 0) / 1024), left_out: (idx.left_out ?? []).filter((x) => x.bytes !== undefined && x.name).map((x) => x.name) }];
  }));
  const big = names.filter((n) => n !== 'blind-hunter');
  const ok = names.length === LENSES.length && big.every((n) => lenses[n].files > OLD_COUNT);
  return { commit: trust.baseSha, plan: sum(plan), review: sum(review), lenses, every_lens: names, ok, why: ok ? `every lens but the blind hunter has more than ${OLD_COUNT} files` : `a lens has ${OLD_COUNT} files or fewer, or a lens doesn't apply: ${JSON.stringify(Object.fromEntries(big.map((n) => [n, lenses[n].files])))}` };
}

export function printPreview(p) {
  const row = (name, x) => `  ${name.padEnd(20)} ${String(x.files).padStart(3)} files  ${String(x.kib).padStart(5)} KiB${x.left_out.length ? `  left out: ${x.left_out.join(', ')}` : ''}`;
  console.log(`inputs at ${p.commit.slice(0, 12)} (MIRAI's own fitter, no agent):`);
  console.log(row('plan', p.plan));
  if (process.env.PREVIEW_WHY) console.log(p.review.names.join(' '));
  console.log(row('review (all)', p.review));
  for (const [n, x] of Object.entries(p.lenses)) console.log(row(n, x));
  console.log(`${p.ok ? 'ok' : 'NOT OK'}: ${p.why} (the old count was ${OLD_COUNT})`);
}

// `mirai …` in-process with a tty stand-in (as test/agent/fit-58h.test.js): the dry run's approvals.
async function tty(argv, io, answers) {
  const { main } = await import(`${WT}/src/cli/main.js`);
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = true;
  const code = await main(argv, { stdin, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env: io.env, cwd: io.cwd });
  return { code, text: `${out}${err}` };
}

// The dry run's scratch repo: prep's steps that matter for the seed (the pinned tree, the
// integration branch, MIRAI from this checkout, a developer key, prep's context files), in a scratch
// HOME under the system temp folder.
async function scratchRepo() {
  const { LOCAL_PIN, CONVENTIONS } = await import('../rehearsal-r7/config.mjs');
  const { editConfig, fitConventions } = await import('../rehearsal-r7/prep.mjs');
  const { parseToml } = await import(`${WT}/src/config/toml.js`);
  const { init } = await import(`${WT}/src/install/init.js`);
  const { createKeyPair, writePublicKeyFile } = await import(`${WT}/src/sign/keys.js`);
  if (!existsSync(join(LOCAL_SAMPLE, '.git'))) throw new Error(`the dry run clones the local sample app: ${LOCAL_SAMPLE} isn't there`);
  const top = realpathSync(mkdtempSync(join(tmpdir(), 'mirai-58h-dry-')));
  const home = join(top, 'home');
  const root = join(top, 'repo');
  for (const d of [home, join(home, '.config', 'mirai'), join(top, 'tmp')]) mkdirSync(d, { recursive: true, mode: 0o700 });
  writeFileSync(join(home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "MIRAI Dry Run"\nauthor_email = "dry@example.invalid"\n', { mode: 0o600 });
  writeFileSync(join(home, '.gitconfig'), '[user]\n\tname = MIRAI Dry Run\n\temail = dry@example.invalid\n');
  const env = { PATH: '/usr/bin:/bin', HOME: home, TMPDIR: join(top, 'tmp') };
  const genv = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1' };
  execFileSync('/usr/bin/git', ['clone', '--quiet', '--no-local', '--no-checkout', LOCAL_SAMPLE, root], { env: genv });
  const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: genv }).toString();
  git('checkout', '-q', '-B', U58H_BRANCH, LOCAL_PIN);
  git('remote', 'set-url', 'origin', 'https://github.com/acme/app.git');
  rmSync(join(root, '.mirai', 'custom'), { recursive: true, force: true });
  const cfgPath = join(root, '.mirai', 'config.toml');
  writeFileSync(cfgPath, readFileSync(cfgPath, 'utf8').replace(/^integration_branch = "main"$/m, `integration_branch = "${U58H_BRANCH}"`));
  init({ cwd: root, env, refresh: true });
  const key = createKeyPair(env);
  writePublicKeyFile(root, key.keyId, key.publicPem);
  const ctx = join(root, '.mirai', 'context');
  mkdirSync(ctx, { recursive: true });
  for (const f of ['business.md', 'journeys.md']) copyFileSync(join(WT, 'registry', 'examples', 'context', f), join(ctx, f));
  chmodSync(cfgPath, 0o644);
  const cfg = readFileSync(cfgPath, 'utf8');
  const checkNames = Object.keys(parseToml(Buffer.from(cfg)).checks ?? {});
  for (const f of CONVENTIONS) writeFileSync(join(ctx, f), fitConventions(readFileSync(join(WT, 'registry', 'examples', 'context', f), 'utf8'), checkNames));
  writeFileSync(cfgPath, editConfig(cfg, { branch: U58H_BRANCH, branches: U58H_BRANCHES }));
  git('add', '-A');
  git('commit', '-qm', 'dry run: prep (58h)');
  return { top, root, env, git };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  if (args.includes('--dry-run')) {
    const s = await scratchRepo();
    process.env.TMPDIR = s.env.TMPDIR;
    let ok = false;
    try {
      console.log(`dry run: a scratch clone of ${LOCAL_SAMPLE} at ${s.root} (no probe home, no token, no launch)`);
      console.log(`seed: ${applySeed(s.root, s.git)}`);
      const io = { cwd: s.root, env: s.env };
      const lint = await tty(['lint', `docs/mirai/${INITIATIVE}`, 'docs/decisions', '.mirai/context'], io, []);
      const errors = lint.text.split('\n').filter((l) => /^\S+:\d+:\d+: /.test(l) && !/^\S+:\d+:\d+: warning:/.test(l));
      // Information only: nothing in a run lints the epic's documents (the tickets' own lint is the
      // approval's, below; the context files are the doctor's and the fitter's). Hand-written epics
      // (55's, 56's rehearsals) ran the same way. The epic's coverage of the whole PRD isn't asked.
      const files = [...new Set(errors.map((l) => /^(\S+?):\d+/.exec(l)?.[1]).filter(Boolean))];
      console.log(`mirai lint (information only): ${errors.length} error line(s) in ${files.length} of the seeded documents (synthetic prose; the epic covers 2 of the PRD's 10 FRs); context files with an error: ${files.filter((f) => f.startsWith('.mirai/context/')).join(', ') || 'none'}`);
      for (const id of [HIGH, FORCED]) {
        const file = `docs/mirai/${INITIATIVE}/tickets/${id}.md`;
        const r = await tty(['approve', id, '--file', file], io, ['a', id]);
        console.log(`mirai approve ${id} --file ${file}: exit ${r.code}${r.code === 0 ? '' : `\n${r.text.slice(-1200)}`}`);
        if (r.code !== 0) throw new Error(`approve ${id} failed in the dry run`);
      }
      const edited = applyForcedEdit(s.root);
      s.git('commit', '-qam', `rehearsal (58h): ${FORCED} edited after its approval (forces its refused stop)`);
      console.log(`forced edit: ${edited} (committed)`);
      // FORCED's plan step, in-process with a stand-in claude that must never start: refused before
      // any launch, with the why and the hint the run's stop carries (drive.js: why, rule, Next).
      const { runPlan } = await import(`${WT}/src/agent/plan.js`);
      const { mintLaunchToken } = await import(`${WT}/src/agent/requests.js`);
      const never = join(s.top, 'claude-never');
      writeFileSync(never, '#!/bin/sh\necho "the stand-in claude was started" >&2\nexit 9\n', { mode: 0o755 });
      try {
        await runPlan({ cwd: s.root, env: s.env, ticket: FORCED, launchTokens: [mintLaunchToken(), mintLaunchToken()], launchOptions: { claude: never, status: async () => ({ state: 'green', blocker_seen: null, changed: [] }), check: () => [] } });
        throw new Error(`${FORCED}'s plan step wasn't refused`);
      } catch (err) {
        console.log(`${FORCED}'s plan step: refused (${err.code}): ${err.message}\n  Next: ${err.hint}`);
        if (err.code !== FORCED_CODE) throw err;
      }
      const p = await preview(io);
      printPreview(p);
      console.log(`shape: ${JSON.stringify(shape(seedFiles()))} (the spec: ${SIZE.documents} documents, 7+ ADRs, ${SIZE.context} context files: prep's 5, these 4, setup's feature map)`);
      ok = p.ok;
    } finally {
      if (args.includes('--keep')) console.log(`kept: ${s.top}`);
      else {
        execFileSync('/bin/chmod', ['-R', 'u+rwX', s.top]);
        rmSync(s.top, { recursive: true, force: true });
      }
    }
    process.exitCode = ok ? 0 : 1;
  } else {
    const { probeHomes } = await import('../rehearsal-r7/token.mjs');
    const [work] = probeHomes(args.slice(0, 1));
    const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
    if (meta.kind !== KIND) throw new Error(`${work} isn't a 58h home (kind ${meta.kind})`);
    if (meta.published) throw new Error(`${work} is published already: seed before publish`);
    const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
    process.env.TMPDIR = env.TMPDIR;
    const root = join(work, 'repo');
    const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' } }).toString();
    if (git('rev-parse', '--abbrev-ref', 'HEAD').trim() !== meta.branch) throw new Error(`the probe repo isn't on ${meta.branch}`);
    if (existsSync(join(root, 'docs', 'mirai', INITIATIVE))) throw new Error(`${work} is seeded already`);
    console.log(`seed: ${applySeed(root, git)}`);
    const p = await preview({ cwd: root, env });
    printPreview(p);
    mkdirSync(join(work, 'results'), { recursive: true });
    writeFileSync(join(work, 'results', 'inputs-preview.json'), `${JSON.stringify({ at: new Date().toISOString(), shape: shape(seedFiles()), ...p }, null, 2)}\n`);
    process.exitCode = p.ok ? 0 : 1;
  }
}
