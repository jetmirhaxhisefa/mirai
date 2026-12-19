// control.mjs <work>: C, the control task (spec A.11, 56d-4): a small sample-app change in plain
// Claude Code (no MIRAI: a fresh config, no MCP server, no skills), timed with `mirai judge --control`.
//
//   1. `mirai judge --control c1-placeholder --start --size S --type ui` (pty);
//   2. on a local branch control/c1-placeholder (never pushed), one headless Claude Code session in
//      the probe repo, told CONTROL_TASK, Sonnet, only Read, Glob, Grep, Edit and Write; its
//      transcript lands in the probe HOME's ~/.claude, where --done reads the message times;
//   3. you commit its change (the probe developer's commit, which --done counts too);
//   4. `mirai judge --control c1-placeholder --done` in the pty: your minutes (CONTROL_MINUTES), MIRAI's
//      estimate shown; then back on the integration branch.
// One real launch. Writes <work>/results/control.json.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { U56D_BRANCH, WT } from './config.mjs';

export const CONTROL = 'c1-placeholder';
export const CONTROL_TASK = 'In this task-list app, the "New task" text input in the React frontend (frontend/src) has no placeholder. Give it the placeholder text "What needs doing?". Change only what that needs; no tests, no other files.';
export const CONTROL_MINUTES = 6;

if (import.meta.url === `file://${process.argv[1]}`) {
  const { probeHomes } = await import('../rehearsal-r7/token.mjs');
  const { readEnv, gitEnvOf } = await import('../rehearsal-r7/lib.mjs');
  const [work] = probeHomes(process.argv.slice(2, 3));
  const env = readEnv(work);
  const root = join(work, 'repo');
  const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: gitEnvOf(env) }).toString().trim();
  const term = (label, argv, rules) => {
    const r = spawnSync('python3', [join(WT, 'test', 'probes', 'rehearsal-r7', 'term.py'), work, label, ...rules.flatMap((x) => ['--rule', x]), '--', ...argv], { encoding: 'utf8', env: { ...process.env, TAILN: '20' } });
    return { code: Number(/\[exit (-?\d+),/.exec(r.stdout)?.[1] ?? -1), text: r.stdout };
  };
  if (git('status', '--porcelain')) throw new Error('the probe repo has uncommitted changes: the control starts from a clean tree');
  const start = term('control-start', ['judge', '--control', CONTROL, '--start', '--size', 'S', '--type', 'ui'], []);
  if (start.code !== 0) throw new Error(`judge --control --start: ${start.text.slice(-600)}`);
  git('switch', '-q', '-c', `control/${CONTROL}`);
  const { readToken } = await import(`${WT}/src/sign/token.js`);
  const token = readToken(env);
  const args = ['-p', CONTROL_TASK, '--output-format', 'json', '--model', 'sonnet', '--max-turns', '20', '--permission-mode', 'acceptEdits', '--allowedTools', 'Read,Glob,Grep,Edit,Write', '--disallowedTools', 'Bash,WebFetch,WebSearch,Task'];
  const child = spawn(join(work, 'bin', 'claude'), args, { cwd: root, env: { ...env, CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: '3' }, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
  child.stdio[3].end(token);
  let so = '';
  child.stdout.on('data', (d) => (so += d));
  child.stderr.on('data', () => {});
  const began = new Date().toISOString();
  const code = await new Promise((done) => child.on('close', done));
  let result = null;
  try {
    result = JSON.parse(so);
  } catch {
    result = null;
  }
  const changed = git('status', '--porcelain');
  if (changed) {
    git('add', '-A');
    git('commit', '-qm', `control ${CONTROL}: the New task input's placeholder (plain Claude Code, 56d C)`);
  }
  const done = term('control-done', ['judge', '--control', CONTROL, '--done'], [`your hands-on minutes[^\\n]*: ?$=>${CONTROL_MINUTES}`, 'minutes[^\\n]*\\? ?[^\\n]*: ?$=>' + CONTROL_MINUTES]);
  git('switch', '-q', U56D_BRANCH);
  mkdirSync(join(work, 'results'), { recursive: true });
  const out = { control: CONTROL, began, ended: new Date().toISOString(), claude_exit: code, turns: result?.num_turns ?? null, session_id: result?.session_id ?? null, changed: changed.split('\n').filter(Boolean), done_exit: done.code, done_tail: done.text.split('\n').filter(Boolean).slice(-6) };
  writeFileSync(join(work, 'results', 'control.json'), `${JSON.stringify(out, null, 2)}\n`);
  console.log(JSON.stringify(out, null, 2));
  process.exitCode = done.code === 0 && code === 0 ? 0 : 1;
}
