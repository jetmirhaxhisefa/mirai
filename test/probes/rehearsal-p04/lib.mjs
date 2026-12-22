// P04 rehearsal helpers: the probe's env, gh as the probe's developer, `mirai …` in a pty (R7's
// term.py), the integration branch's push, the store's agent runs and the weekly usage reading.
// Linux paths only (gh and git from /usr/bin); nothing here prints a token.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { INTEGRATION, isP04Home, pushAllowed, redactText, WT } from './config.mjs';

export const GH = '/usr/bin/gh';
export const readEnv = (work) => JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
export const gitEnvOf = (env) => ({ PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' });

// The one probe home an argument names (refuses any other path).
export function p04Home(arg) {
  if (!arg) throw new Error('usage: <script> <probe home> (prep.mjs printed it: ~/.mirai-probes-p04-XXXXXX)');
  const work = realpathSync(arg);
  if (!isP04Home(work)) throw new Error(`${work} isn't a P04 probe home (~/.mirai-probes-p04-XXXXXX): nothing done`);
  return work;
}

export function git(work, args) {
  const env = readEnv(work);
  const r = spawnSync('/usr/bin/git', args, { cwd: join(work, 'repo'), env: gitEnvOf(env), encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${redactText(String(r.stderr).trim()).slice(0, 400)}`);
  return String(r.stdout).trim();
}

// gh as the probe's developer: its own login in the probe home (ghtoken.mjs), never yours.
export function gh(env, args) {
  const r = spawnSync(GH, args, { env: { PATH: '/usr/bin:/bin', HOME: env.HOME, GH_CONFIG_DIR: join(env.HOME, '.config', 'gh'), GH_PROMPT_DISABLED: '1', GH_NO_UPDATE_NOTIFIER: '1', NO_COLOR: '1' }, encoding: 'utf8', timeout: 60_000 });
  return { code: r.status, out: String(r.stdout ?? ''), err: redactText(String(r.stderr ?? '')) };
}
export const ghLoggedIn = (env) => existsSync(join(env.HOME, '.config', 'gh', 'hosts.yml'));

// `mirai …` in a real terminal (rehearsal-r7/term.py) with the probe's env only: { code, text }.
// `flags`: [['--rule', 're=>reply'], …].
export function term(work, label, argv, flags = []) {
  const r = spawnSync('python3', [join(WT, 'test', 'probes', 'rehearsal-r7', 'term.py'), work, label, ...flags.flat(), '--', ...argv], { encoding: 'utf8', env: { ...process.env, TAILN: '60' }, maxBuffer: 64 * 1024 * 1024 });
  const m = /\[exit (-?\d+), \d+s, answers \d+\]\s*$/.exec(String(r.stdout ?? ''));
  const file = join(work, 'log', `${label}.txt`);
  return { code: m ? Number(m[1]) : -1, text: existsSync(file) ? readFileSync(file, 'utf8') : redactText(String(r.stdout ?? '')) };
}

// Pushes the probe repo's HEAD to the integration branch on GitHub over HTTPS, through gh's login
// (gh auth setup-git in the probe's own git config). Fast-forward only, and only mirai/… branches.
export function pushIntegration(work, branch = INTEGRATION) {
  if (!pushAllowed(branch)) throw new Error(`${branch}: only mirai/… branches are pushed from here, never main`);
  const env = readEnv(work);
  const r = spawnSync('/usr/bin/git', ['-C', join(work, 'repo'), 'push', '-q', 'origin', `HEAD:refs/heads/${branch}`], { env: { ...gitEnvOf(env), GH_CONFIG_DIR: join(env.HOME, '.config', 'gh') }, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git push to ${branch} failed: ${redactText(String(r.stderr)).trim().slice(0, 400)}`);
  git(work, ['update-ref', `refs/remotes/origin/${branch}`, 'HEAD']);
}
export const ahead = (work, branch = INTEGRATION) => {
  try {
    return Number(git(work, ['rev-list', '--count', `refs/remotes/origin/${branch}..HEAD`]));
  } catch {
    return null;
  }
};

// The store (through this checkout's MIRAI) and its agent runs (each launch keeps its stream).
export async function storeOf(work) {
  const env = readEnv(work);
  const { openStore } = await import(`${WT}/src/store/home.js`);
  return openStore({ cwd: join(work, 'repo'), env });
}
export function agentRuns(store) {
  const dir = join(store.dir, 'agent-runs');
  return existsSync(dir) ? readdirSync(dir).filter((n) => n.endsWith('.jsonl')).length : 0;
}

// The weekly share now: one tiny Haiku reply with the probe's token copy (fd 3, never printed), its
// rate_limit_event read as P02's harness does. Each reading is kept in <work>/results/usage.json.
export async function readWeekly(work, label) {
  const env = readEnv(work);
  const { readToken } = await import(`${WT}/src/sign/token.js`);
  const { weeklyIn } = await import(`${WT}/test/probes/linux/host.js`);
  const token = readToken(env);
  const cfg = join(work, 'usage-config');
  mkdirSync(cfg, { recursive: true, mode: 0o700 });
  const child = spawn(join(work, 'bin', 'claude'), ['-p', 'Reply with the single word OK.', '--model', 'haiku', '--output-format', 'stream-json', '--verbose', '--max-turns', '1'], {
    cwd: join(work, 'tmp'), env: { ...env, CLAUDE_CONFIG_DIR: cfg, CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: '3' }, stdio: ['ignore', 'pipe', 'pipe', 'pipe'],
  });
  child.stdio[3].end(token);
  let out = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.resume();
  await new Promise((done) => child.on('close', done));
  const weekly = weeklyIn(out);
  const file = join(work, 'results', 'usage.json');
  mkdirSync(join(work, 'results'), { recursive: true });
  const u = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : { start: null, readings: [] };
  if (u.start === null && typeof weekly === 'number') u.start = weekly;
  u.readings.push({ at: new Date().toISOString(), label, weekly });
  writeFileSync(file, `${JSON.stringify(u, null, 2)}\n`);
  return { start: u.start, now: weekly };
}

// The budget gate before a step (config.mjs budgetCheck); exits 3 with the reason when it says stop.
export async function gate(work, step) {
  const { budgetCheck } = await import('./config.mjs');
  const u = await readWeekly(work, `before ${step}`);
  const b = budgetCheck({ start: u.start, now: u.now, step });
  console.log(`usage: ${b.why}`);
  if (!b.ok) {
    console.log(`STOPPED (usage): ${b.why}`);
    process.exit(3);
  }
  return u;
}

export const save = (work, name, value) => {
  mkdirSync(join(work, 'results'), { recursive: true });
  writeFileSync(join(work, 'results', name), `${redactText(JSON.stringify(value, null, 2))}\n`);
};
