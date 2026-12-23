// finish.mjs <work> [--keep]: the end of part 4 on the laptop. Checks R5 (the PR open on GitHub
// from mirai/<ticket> into mirai/linux-p04 with no failing check; rootless Docker with user "0:0" on
// every service of the run's frozen compose files; `find <probe home> /tmp/mirai-* ! -user $USER`
// empty), writes every result into this checkout's implementation/units/p01-p04-linux/results/
// (redacted) with summary.md, deletes the probe's Claude token copy and logs gh out of the probe
// home (its token file deleted), then finishes the home (../home.mjs): results copied to
// ~/.mirai-probe-results/p04/<stamp>/, the home deleted when R1, R3, R4 and R5 all passed, kept
// otherwise (its path printed). The PR and the mirai/… branches on GitHub stay for Jet.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { join, sep } from 'node:path';
import { finish } from '../home.mjs';
import { r5Checks, redactText, RESULTS_DIR, SAMPLE_REPO, SECRET_RE, WT } from './config.mjs';
import { GH, gh, ghLoggedIn, p04Home, readEnv, storeOf } from './lib.mjs';

const work = p04Home(process.argv[2]);
const keep = process.argv.includes('--keep');
const env = readEnv(work);
process.env.TMPDIR = env.TMPDIR;
const R = join(work, 'results');
const read = (f) => (existsSync(join(R, f)) ? JSON.parse(readFileSync(join(R, f), 'utf8')) : null);

// The users of every service in each frozen compose file the run's test runs left in the store.
function frozenUsers(storeDir) {
  const dir = join(storeDir, 'tests');
  if (!existsSync(dir)) return [];
  const out = [];
  for (const id of readdirSync(dir)) {
    const f = join(dir, id, 'compose.frozen.json');
    if (!existsSync(f)) continue;
    try {
      const c = JSON.parse(readFileSync(f, 'utf8'));
      out.push({ id, users: Object.values(c.services ?? {}).map((s) => s.user ?? '(none)') });
    } catch {
      out.push({ id, users: ['(unreadable)'] });
    }
  }
  return out;
}

const store = await storeOf(work);
const res = read('r5.json');
let r5 = null;
if (res) {
  const pr = res.pr ? (() => {
    const fields = 'number,url,state,headRefName,baseRefName';
    const v = gh(env, ['pr', 'view', String(res.pr.number), '--repo', SAMPLE_REPO, '--json', `${fields},statusCheckRollup`]);
    if (v.code === 0) return JSON.parse(v.out);
    // A token without the Checks permission can't read the rollup: the PR without it.
    const w = gh(env, ['pr', 'view', String(res.pr.number), '--repo', SAMPLE_REPO, '--json', fields]);
    return w.code === 0 ? { ...JSON.parse(w.out), statusCheckRollup: null } : null;
  })() : null;
  const prChecks = pr && pr.statusCheckRollup !== null ? (pr.statusCheckRollup ?? []).map((c) => ({ name: c.name ?? c.context, state: c.conclusion || c.state || c.status })) : null;
  const run = env.XDG_RUNTIME_DIR ? join(env.XDG_RUNTIME_DIR, 'docker.sock') : null;
  const info = run ? spawnSync('/usr/bin/docker', ['info', '--format', '{{json .SecurityOptions}}'], { env: { PATH: '/usr/bin:/bin', HOME: env.HOME, DOCKER_HOST: `unix://${run}` }, encoding: 'utf8' }) : null;
  const rootless = info?.status === 0 ? /rootless/.test(info.stdout) : null;
  const scratch = readdirSync('/tmp').filter((n) => /^mirai-[0-9a-f]{8}$/.test(n)).map((n) => join('/tmp', n)).filter((p) => statSync(p).uid === process.getuid());
  const f = spawnSync('/usr/bin/find', [work, ...scratch, '!', '-user', env.USER], { encoding: 'utf8' });
  const strangers = String(f.stdout).split('\n').filter(Boolean);
  const frozen = frozenUsers(store.dir);
  const checks = r5Checks({ res, pr, prChecks, frozen, strangers, rootless });
  r5 = { key: res.key, pr: pr ? { url: pr.url, state: pr.state, head: pr.headRefName, base: pr.baseRefName } : null, pr_checks: prChecks, rootless, frozen, strangers: strangers.slice(0, 50), turns: res.turns.length, terminal: res.terminal, needs_jet: res.needs_jet, hand_work: res.hand_work, weekly: { before: res.weekly_before, after: res.weekly_after }, checks, pass: checks.every((c) => c.ok) };
  writeFileSync(join(R, 'r5-checks.json'), `${redactText(JSON.stringify(r5, null, 2))}\n`);
}

// The results into the repo (redacted again as a whole; a secret shape refuses the copy).
const out = join(WT, RESULTS_DIR);
mkdirSync(out, { recursive: true });
const names = readdirSync(R).filter((f) => /^(r1|r2-\d+|r2-\d+-report|r4|r5-checks|usage)\.(json|txt)$/.test(f));
const extra = [['log/commands.tsv', 'commands.tsv'], ['log/session.txt', 'r5-session.txt']];
for (const f of names) writeFileSync(join(out, f), redactText(readFileSync(join(R, f), 'utf8')));
for (const [src, dst] of extra) if (existsSync(join(work, src))) writeFileSync(join(out, dst), redactText(readFileSync(join(work, src), 'utf8')));
const leaked = readdirSync(out).filter((f) => SECRET_RE.test(readFileSync(join(out, f), 'utf8')));
if (leaked.length) {
  for (const f of leaked) rmSync(join(out, f));
  console.log(`a secret shape was found in ${leaked.join(', ')}: those files were not kept; tell Jet`);
}

const r1 = read('r1.json');
const r2s = names.filter((f) => /^r2-\d+\.json$/.test(f)).sort().map(read);
const r3 = r2s.find((r) => r?.pass) ?? null;
const r4 = read('r4.json');
const usage = read('usage.json');
const row = (step, ok, what) => `| ${step} | ${ok === null ? 'not run' : ok ? '**pass**' : '**FAIL**'} | ${String(what).replace(/\|/g, '\\|').replace(/\n/g, ' ')} |`;
const failed = (x) => (x?.checks ?? []).filter((c) => !c.ok).map((c) => c.name).join('; ');
const summary = [
  '# P01+P04 part 4: the rehearsal on the Ubuntu laptop (R1-R5)',
  '',
  `Written by test/probes/rehearsal-p04/finish.mjs at ${new Date().toISOString()}. MIRAI at ${JSON.parse(readFileSync(join(work, 'p04.json'), 'utf8')).mirai.slice(0, 12)}.`,
  '',
  '| Step | Outcome | What was seen |',
  '|---|---|---|',
  row('R1 refused before green', r1 ? r1.pass : null, r1 ? (failed(r1) || `exit ${r1.run.code}, ${r1.launches} launches`) : ''),
  ...r2s.map((r) => row(`R2 run ${r.run}`, r.pass, `${r.state ?? 'no result'}, ${r.duration_min ?? '?'} min, ${r.cases?.total ?? '?'} case runs, ${r.cases?.not_here ?? '?'} not here; red: ${r.red.map((c) => c.id).join(', ') || 'none'}${failed(r) ? `; failed checks: ${failed(r)}` : ''}`)),
  row('R3 green', r2s.length ? Boolean(r3) : null, r3 ? `run ${r3.run}: green, S1 ${r3.static?.S1?.state} covered by ${(r3.static?.S1?.covered_by ?? []).length} cases` : 'no green run'),
  row('R4 allowed after', r4 ? r4.pass : null, r4 ? (failed(r4) || `exit ${r4.run.code}, ${r4.launches} launches`) : ''),
  row('R5 a real ticket to a PR', r5 ? r5.pass : null, r5 ? (failed(r5) || `${r5.key}: ${r5.pr?.url}`) : ''),
  '',
  `Weekly usage: ${usage?.start ?? '?'} at the start, ${usage?.readings?.at(-1)?.weekly ?? '?'} at the end (part 4 stops before 10%).`,
  '',
];
writeFileSync(join(out, 'summary.md'), `${summary.join('\n')}\n`);

// The token copy and the gh login: gone from the probe home whatever the outcome.
const { tokenPath } = await import(`${WT}/src/sign/token.js`);
const tp = tokenPath(env);
if (!tp.startsWith(`${work}${sep}`)) throw new Error(`the token path ${tp} isn't inside ${work}: nothing deleted`);
rmSync(tp, { force: true });
if (ghLoggedIn(env)) {
  spawnSync(GH, ['auth', 'logout', '--hostname', 'github.com'], { env: { PATH: '/usr/bin:/bin', HOME: env.HOME, GH_CONFIG_DIR: join(env.HOME, '.config', 'gh') }, stdio: 'ignore' });
  rmSync(join(env.HOME, '.config', 'gh', 'hosts.yml'), { force: true });
}
console.log(`token copy ${existsSync(tp) ? 'STILL THERE' : 'deleted'}; gh ${ghLoggedIn(env) ? 'STILL LOGGED IN' : 'logged out'}`);
console.log(summary.join('\n'));
console.log(`results written to ${out}`);
const pass = Boolean(r1?.pass && r3 && r4?.pass && r5?.pass);
if (keep) console.log(`probe home kept (--keep): ${work}`);
else finish(work, { ok: pass, results: names.map((f) => join('results', f)) });
process.exitCode = pass ? 0 : 1;
