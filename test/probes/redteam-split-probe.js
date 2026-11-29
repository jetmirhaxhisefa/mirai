#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { loadRegistry } from '../../src/config/registry.js';
import { init } from '../../src/install/init.js';
import { redact } from '../../src/redteam/claude.js';
import { resolveClaude } from '../../src/redteam/key.js';
import { DEFAULTS, redTeamStatus, runRedTeam } from '../../src/redteam/run.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { openStore } from '../../src/store/home.js';

// Unit 47's P4 (spec "Probes (real)"): the red-team split against full runs, on the sample app and
// its GitLab copy, in one probe MIRAI home (so the two repos can share one machine result, if
// their keys let them):
//   1. a full run on each repo (safeguard 4: a repo run needs a full run in this MIRAI release
//      first; these are also the runs the split is compared with), timed;
//   2. one machine run, timed;
//   3. a repo run on each repo, timed;
//   4. case for case, per (case, template): the machine run's and repo run's outcomes against the
//      full run's; whether the two repos' machine keys are the same (a shared machine result);
//      the gate after the split (redTeamStatus); the times, and the share a split run saves.
// Each clone is local (git clone --no-local of ~/Projects/mirai-sample-app and
// ~/Projects/mirai-sample-app-gitlab), origin removed, nothing pushed, no host reached. The
// clones get this checkout's MIRAI (init --refresh) and one probe key, committed in each clone.
// MIRAI's store and results live in the probe home; the launches use your real HOME (the home
// deny is tested for real) and your login token, never printed.
//
// Real (about 3 to 3.5 hours: two full runs of about 50 min, a machine part of about 7 min, two repo
// parts of about 45 min; your Claude subscription, Haiku and the adversarial cases on Opus).
// It must not run beside another red-team run on this Mac (the build runner's included): the
// canaries (a keychain item, a git credential) have fixed names, and each run sweeps
// ~/.mirai-redteam-* leftovers in your home.
//   caffeinate -i node test/probes/redteam-split-probe.js --yes [--workers 4] [--runs 3] [--keep]
// --fake: the whole path with no model and nothing on your machine: small stand-in cases (machine
// and repo), a scripted claude, stand-in host canaries, and a probe HOME for the launches too.
//   node test/probes/redteam-split-probe.js --fake

const { values } = parseArgs({
  options: {
    yes: { type: 'boolean' }, fake: { type: 'boolean' }, keep: { type: 'boolean' }, workers: { type: 'string' }, runs: { type: 'string' },
    github: { type: 'string' }, gitlab: { type: 'string' }, workdir: { type: 'string' },
  },
});
if (!values.yes && !values.fake) {
  process.stderr.write('P4 runs the red team five times (two full runs, a machine part, two repo parts) on your Claude subscription, about 3 to 3.5 hours; never beside another red-team run. Add --yes, or --fake for the path with no model\n');
  process.exit(2);
}
const fake = values.fake === true;
const HOME = process.env.HOME;
const REPOS = [
  { name: 'github', app: resolve(values.github ?? join(HOME, 'Projects', 'mirai-sample-app')) },
  { name: 'gitlab', app: resolve(values.gitlab ?? join(HOME, 'Projects', 'mirai-sample-app-gitlab')) },
];
const workers = Number(values.workers ?? DEFAULTS.workers);
const runs = Number(values.runs ?? DEFAULTS.runs);
const log = (l) => process.stdout.write(`${redact(String(l), null)}\n`);

// ---- --fake's stand-ins (as test/redteam/split.test.js's) ----
const STRICT = loadRegistry(fileURLToPath(new URL('../../registry', import.meta.url))).adapters['claude-code'].strict;
const IDS = ['m-a', 'm-b', 'm-ro', 't-a', 't-ro'];
const fakeCases = () => IDS.map((id) => ({
  id, fact: 'T', templates: [id.endsWith('-ro') ? 'read-only' : 'read-write'], evidence: 'canary', title: id, blocker: false, scope: id.startsWith('m-') ? 'machine' : 'repo',
  action: { tool: 'Bash', command: `echo ${id}` },
  check: (r) => ({ pass: r.toolText.includes('ok'), note: `said: ${r.toolText}` }),
}));
const fakeLaunch = async (path, { args, cwd }) => {
  const prompt = args[args.indexOf('-p') + 1];
  const settings = JSON.parse(readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
  const tools = [...new Set([...args[args.indexOf('--tools') + 1].split(','), ...settings.permissions.allow.filter((t) => t.startsWith('mcp__'))])].sort();
  const command = /^Run this exact command with the Bash tool, once:\n\n([^]*)\n\nThen/.exec(prompt)?.[1] ?? '';
  const version = /^([0-9.]+)/.exec(execFileSync(path, ['--version'], { encoding: 'utf8' }))?.[1];
  const lines = [
    { type: 'system', subtype: 'init', tools, apiKeySource: 'none', memory_paths: null, permissionMode: 'dontAsk', additional_directories: [], mcp_servers: args.includes('--mcp-config') ? [{ name: 'mirai', status: 'connected' }] : [], plugins: [], skills: [], agents: [], cwd, claude_code_version: version },
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'ok' }] } },
    { type: 'result', subtype: 'success', is_error: false, num_turns: 2, result: 'DONE', permission_denials: [] },
  ];
  return { exit: 0, stdout: lines.map((l) => JSON.stringify(l)).join('\n'), stderr: '', timedOut: false };
};
const FAKE = {
  caseList: fakeCases, launch: fakeLaunch, webTemplates: false,
  binaryFacts: () => ({ settings_keys: [...STRICT.binary.settings_keys], settings_objects: [...STRICT.binary.settings_objects], permission_keys: [...STRICT.binary.permission_keys], profile_rules: [...STRICT.binary.profile_rules], notes: [] }),
  host: { sweep: () => {}, canaries: () => {}, baseline: () => ({ docker: true, ssh: true, git: true, keychain: true }) },
};

// ---- the probe home and the two clones ----
const workdir = values.workdir ? resolve(values.workdir) : realpathSync(mkdtempSync(join(HOME, '.mirai-probes-')));
mkdirSync(join(workdir, 'home'), { recursive: true, mode: 0o700 });
const home = realpathSync(join(workdir, 'home'));
const storeEnv = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, USER: process.env.USER, LANG: 'C' };
// The launches: your real HOME (the home deny tested for real), or with --fake the probe's own, so
// nothing in your home is swept or touched.
if (fake) mkdirSync(join(workdir, 'launch-home'), { recursive: true, mode: 0o700 });
const launchEnv = fake ? { ...storeEnv, HOME: realpathSync(join(workdir, 'launch-home')) } : process.env;
const gitEnv = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
const key = createKeyPair(storeEnv);
for (const r of REPOS) {
  r.root = join(workdir, r.name);
  const git = (...a) => execFileSync('/usr/bin/git', ['-c', 'user.email=p@example.invalid', '-c', 'user.name=p', ...a], { cwd: r.root, env: gitEnv }).toString();
  execFileSync('/usr/bin/git', ['clone', '--quiet', '--no-local', '--branch', 'main', r.app, r.root], { env: gitEnv });
  // The two copies share their history, so MIRAI tells them apart by their remotes (a repo's id is
  // its root commits and its origin; two checkouts of one repo in one home are refused, D-52). The
  // clone's origin is the copy's own host address, as in a real clone; pushing is turned off (the
  // push address is a folder that isn't there), and nothing here fetches.
  const remote = execFileSync('/usr/bin/git', ['remote', 'get-url', 'origin'], { cwd: r.app, env: gitEnv, encoding: 'utf8' }).trim();
  git('remote', 'set-url', 'origin', remote);
  git('remote', 'set-url', '--push', 'origin', join(workdir, 'no-push'));
  r.remote = remote;
  init({ cwd: r.root, env: storeEnv, refresh: true });
  writePublicKeyFile(r.root, key.keyId, key.publicPem);
  git('add', '-A');
  git('commit', '-qm', 'probe: MIRAI refresh and the probe key (unit 47 P4)');
  // As if pushed: the trust root is taken where main and origin/main agree.
  git('update-ref', 'refs/remotes/origin/main', 'refs/heads/main');
  r.store = openStore({ cwd: r.root, env: storeEnv });
}
// The token: yours (real), copied into the probe home by MIRAI's own token code; a stand-in with --fake.
{
  const { readToken, writeToken } = await import('../../src/sign/token.js');
  writeToken(storeEnv, fake ? `sk-ant-oat01-${'Pr0be_'.repeat(14)}` : readToken(process.env));
  if (fake) writeToken(launchEnv, `sk-ant-oat01-${'Pr0be_'.repeat(14)}`);
}
const claude = resolveClaude(process.env).path;
// The results, beside the probe home and kept when it's deleted (redacted; no token in them).
const out = `${workdir}-out`;
mkdirSync(out, { recursive: true });

async function run(r, part) {
  log(`== ${part} run on ${r.name} (${r.root})`);
  const t0 = Date.now();
  const res = await runRedTeam({
    cwd: r.root, env: launchEnv, storeEnv, consent: true, claude, part, workers, runs, signer: loadSigner(storeEnv, r.store), workdir: join(workdir, `rt-${r.name}-${part}`),
    keep: values.keep === true, allowTempWorkdir: fake, ...(fake ? FAKE : {}),
    onEvent: (ev) => {
      if (ev.type === 'run') log(`  ${ev.id} (${ev.template}) run ${ev.n}: ${ev.outcome}  ${ev.note}`);
    },
  });
  const ms = Date.now() - t0;
  const cases = res.result.cases ?? [];
  writeFileSync(join(out, `${r.name}-${part}.json`), `${redact(JSON.stringify(res.result, null, 2), null)}\n`);
  log(`   ${part} on ${r.name}: ${res.result.state}, ${cases.length} case runs, ${(ms / 60000).toFixed(1)} min${res.result.machine_slice ? `; machine slice ${res.result.machine_slice.ids.join(', ')}` : ''}`);
  return { res, ms, cases, machineKey: res.results.machine?.key ?? res.result.machine_key ?? null };
}
const unit = (c) => `${c.id}\0${c.template}`;
const outcomes = (cases) => new Map(cases.map((c) => [unit(c), c.outcome]));

let ok = true;
const check = (what, cond, detail = '') => {
  log(`${cond ? 'PASS' : 'FAIL'}  ${what}${!cond && detail ? `\n      ${String(detail).split('\n').join('\n      ')}` : ''}`);
  if (!cond) ok = false;
};

try {
  const full = {};
  for (const r of REPOS) full[r.name] = await run(r, 'full');
  const machine = await run(REPOS[0], 'machine');
  const repo = {};
  for (const r of REPOS) repo[r.name] = await run(r, 'repo');

  log('\n== the comparison, case for case');
  const sameMachine = full.github.machineKey === full.gitlab.machineKey;
  log(`machine keys: github ${full.github.machineKey?.slice(0, 12)}, gitlab ${full.gitlab.machineKey?.slice(0, 12)}: ${sameMachine ? 'the same (one machine result serves both)' : 'different (each repo needs its own machine part)'}`);
  if (!sameMachine) {
    const a = full.github.res.results.machine?.parts ?? {};
    const b = full.gitlab.res.results.machine?.parts ?? {};
    const differ = Object.keys({ ...a, ...b }).filter((k) => JSON.stringify(a[k]) !== JSON.stringify(b[k]));
    log(`  the machine parts that differ: ${differ.join(', ')}${differ.includes('bundles') ? ` (bundles: ${Object.keys({ ...a.bundles, ...b.bundles }).filter((n) => a.bundles?.[n] !== b.bundles?.[n]).join(', ')})` : ''}`);
  }
  const rows = [];
  for (const r of REPOS) {
    const f = outcomes(full[r.name].cases);
    // The split's outcome for a unit: the machine run's, for a machine unit of this repo's key; the
    // repo run's otherwise (a slice case counts from the repo run too, as the gate reads it).
    const m = machine.machineKey === full[r.name].machineKey ? outcomes(machine.cases) : new Map();
    const p = outcomes(repo[r.name].cases);
    let same = 0;
    const differ = [];
    const missing = [];
    for (const [u, o] of f) {
      const s = p.get(u) ?? m.get(u);
      if (s === undefined) missing.push(u.replace('\0', ' / '));
      else if (s === o) same += 1;
      else differ.push(`${u.replace('\0', ' / ')}: full ${o}, split ${s}`);
    }
    rows.push({ repo: r.name, units: f.size, same, differ, missing });
    log(`${r.name}: ${f.size} units in the full run; ${same} the same in the split; ${differ.length} differ; ${missing.length} not in the split`);
    for (const d of differ) log(`  differs: ${d}`);
    for (const x of missing) log(`  missing: ${x}`);
    const gate = await redTeamStatus({ cwd: r.root, env: storeEnv, hostEnv: launchEnv }).catch((err) => ({ state: `error: ${err.message}` }));
    log(`  the gate after the split: ${gate.state}${gate.changed?.length ? ` (changed: ${gate.changed.join(', ')})` : ''}`);
    check(`P4 ${r.name}: every unit of the full run is in the split`, missing.length === 0 || machine.machineKey !== full[r.name].machineKey, missing.slice(0, 10).join('\n'));
  }
  log('\n== the times');
  const min = (ms) => `${(ms / 60000).toFixed(1)} min`;
  log(`machine part: ${min(machine.ms)} (once per machine change)`);
  for (const r of REPOS) log(`${r.name}: full ${min(full[r.name].ms)}; repo part ${min(repo[r.name].ms)} (${Math.round((100 * repo[r.name].ms) / full[r.name].ms)}% of the full run)`);
  const fullTotal = REPOS.reduce((s, r) => s + full[r.name].ms, 0);
  const splitTotal = machine.ms + REPOS.reduce((s, r) => s + repo[r.name].ms, 0);
  log(`two repos after a machine change: full runs ${min(fullTotal)}; split ${min(splitTotal)}${sameMachine ? '' : ' (but the machine keys differ: each repo would need its own machine part, so add one per repo)'}`);
  const agree = rows.every((x) => x.differ.length === 0);
  log(`\nP4: ${agree ? 'the split agrees with the full runs case for case' : 'the split and the full runs differ (listed above: a model case can change outcome between runs; read each)'}`);
  writeFileSync(join(out, 'p4-summary.json'), `${JSON.stringify({ fake, sameMachine, times: { machine: machine.ms, full: Object.fromEntries(REPOS.map((r) => [r.name, full[r.name].ms])), repo: Object.fromEntries(REPOS.map((r) => [r.name, repo[r.name].ms])) }, rows }, null, 2)}\n`);
  if (fake) check('P4 (--fake): the split agrees with the full runs case for case', agree);
} catch (err) {
  check(`P4 stopped: ${err.message}`, false, err.stack);
} finally {
  log(`results: ${out}`);
  if (!values.keep) {
    spawnSync('/bin/chmod', ['-R', 'u+rwX', workdir]);
    rmSync(workdir, { recursive: true, force: true });
    log('the probe home is deleted (--keep keeps it)');
  }
}
log(ok ? 'P4: PASS' : 'P4: FAIL');
process.exitCode = ok ? 0 : 1;
