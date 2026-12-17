// R7's shared helpers: the probe's env, git, `mirai` in a pty or not, and the developer loop's
// rules for the terminal steps a session names. Child processes go through `deps.spawnSync`, so the
// unit tests run every helper with a fake and nothing real starts.
import { spawnSync as realSpawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const HERE = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
export const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');

export const readEnv = (work) => JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
export const gitEnvOf = (env) => ({ PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' });

// A push to the real sample app over SSH, as the probe's developer: the probe's env (its HOME, so
// MIRAI's pre-push hook checks the probe's store, never Jet's: D-52 refused Jet's HOME on
// 2026-12-17) with the caller's SSH agent for the key. Main is never pushed.
export function sshPushEnv(env, outer = process.env) {
  return { ...env, ...(outer.SSH_AUTH_SOCK ? { SSH_AUTH_SOCK: outer.SSH_AUTH_SOCK } : {}), GIT_CONFIG_NOSYSTEM: '1' };
}
export function sshPush(work, ref, { url, branch }) {
  if (!branch || branch === 'main') throw new Error('never main');
  const env = readEnv(work);
  const r = realSpawnSync('/usr/bin/git', ['-C', join(work, 'repo'), 'push', '-q', url, `${ref}:refs/heads/${branch}`], { env: sshPushEnv(env), stdio: 'inherit' });
  if (r.status !== 0) throw new Error(`git push to ${branch} failed (${r.status})`);
}

export function git(work, args, deps = {}) {
  const env = readEnv(work);
  const r = (deps.spawnSync ?? realSpawnSync)('/usr/bin/git', args, { cwd: join(work, 'repo'), env: gitEnvOf(env), encoding: 'utf8' });
  if (r.status !== 0) throw new Error(`git ${args.join(' ')}: ${String(r.stderr).trim().slice(0, 400)}`);
  return String(r.stdout).trim();
}

// The answers a terminal step gets (term.py --rule/--key). Approvals: accepted as is; a typed
// confirmation: the word it asks for; an optional reason: none; "start Tess/Arlo now": yes.
export const ANSWERS = Object.freeze({
  approve: [
    ['--rule', '\\[a/e/r(/t)?\\] ?$=>a'],
    ['--rule', 'approved / rejected\\? \\[a/r\\] ?$=>a'],
    ['--rule', 'reason \\(optional, one line\\): ?$=>'],
    ['--rule', 'type (\\S+) to confirm: ?$=>\\1'],
    ['--rule', 'now\\? \\[y/N\\] ?$=>y'],
    ['--rule', 'now\\? \\[Y/n\\] ?$=>y'],
  ],
  confirm: [['--rule', 'type (\\S+) to confirm: ?$=>\\1']],
  merge: [
    ['--rule', 'type (\\S+) to confirm: ?$=>\\1'],
    ['--rule', '(\\d+) ticket\\(s\\) you haven\'t reviewed[^\\n]*type their number to merge them anyway: ?$=>\\1'],
  ],
  none: [],
});

// What the developer loop may run in the terminal for the session, and how it answers. Anything
// else stops the loop and waits for Jet (it is a real decision: drop, discard, unpark, a key …).
const ALLOWED = [
  { re: /^approve\s/, answers: 'approve' },
  { re: /^autonomous on$/, answers: 'confirm' },
  { re: /^merge\s+[A-Z][A-Z0-9]{0,9}-(E?\d+)$/, answers: 'merge' },
  { re: /^baseline(\s+--force)?$/, answers: 'confirm' },
  { re: /^session-server install$/, answers: 'none', env: 'claude-config' },
  { re: /^(run|resume)(\s|$)/, answers: 'confirm' },
];

// "mirai approve SAMPLE-1 --file docs/x.md   (in a terminal …)" → ['approve', 'SAMPLE-1', '--file', 'docs/x.md'],
// or { refused } with the reason. A leading `CLAUDE_CONFIG_DIR=… ` is the session's own config (dropped:
// the loop passes it), placeholders (<…>) and shell syntax refuse.
export function terminalStep(text) {
  let cmd = String(text ?? '').split(/\s{3,}\(/)[0].trim();
  cmd = cmd.replace(/^CLAUDE_CONFIG_DIR=\S+\s+/, '');
  if (!cmd.startsWith('mirai ')) return { refused: `not a mirai command: ${cmd.slice(0, 120)}` };
  const rest = cmd.slice(6).trim();
  if (/[<>|;&$`'"\\]/.test(rest)) return { refused: `needs Jet (a placeholder or shell syntax): ${cmd.slice(0, 160)}` };
  const rule = ALLOWED.find((a) => a.re.test(rest));
  if (!rule) return { refused: `needs Jet (not on R7's allowed list): ${cmd.slice(0, 160)}` };
  return { argv: rest.split(/\s+/), answers: rule.answers, env: rule.env ?? null };
}

// The `run_in_your_terminal` lines in a session's stream-json events: MIRAI's own answers to a
// /mirai command that needs your terminal (src/mcp/tools/commands.js GATES), in order, deduped.
export function terminalSteps(events) {
  const out = [];
  for (const e of events) {
    if (e?.type !== 'user') continue;
    for (const c of e.message?.content ?? []) {
      if (c?.type !== 'tool_result') continue;
      const texts = typeof c.content === 'string' ? [c.content] : (c.content ?? []).filter((x) => x?.type === 'text').map((x) => x.text);
      for (const t of texts) {
        let body;
        try {
          body = JSON.parse(t);
        } catch {
          continue;
        }
        const add = (v) => typeof v === 'string' && !out.includes(v) && out.push(v);
        add(body?.run_in_your_terminal);
        for (const s of Array.isArray(body?.steps) ? body.steps : []) {
          const m = /^\d+\.\s+in your terminal, in \S+:\s+(.*)$/.exec(String(s));
          if (m) add(m[1]);
        }
      }
    }
  }
  return out;
}

// Session request ids (q-…) the session was told are running: the loop waits for them.
export function runningRequests(events) {
  const ids = new Set();
  for (const e of events) {
    if (e?.type !== 'user') continue;
    for (const c of e.message?.content ?? []) {
      if (c?.type !== 'tool_result') continue;
      const texts = typeof c.content === 'string' ? [c.content] : (c.content ?? []).filter((x) => x?.type === 'text').map((x) => x.text);
      for (const t of texts) for (const m of String(t).matchAll(/"request":\s*"(q-\d{14}-[0-9a-f]{8})"/g)) ids.add(m[1]);
    }
  }
  return [...ids];
}

// `mirai …` in a pty (term.py): { code, text }. `answers` names an ANSWERS set.
export function pty(work, label, argv, { answers = 'none', env = {}, entry = null } = {}, deps = {}) {
  const flags = [...(entry ? ['--entry', entry] : []), ...Object.entries(env).flatMap(([k, v]) => ['--env', `${k}=${v}`]), ...ANSWERS[answers].flat()];
  const r = (deps.spawnSync ?? realSpawnSync)('python3', [join(HERE, 'term.py'), work, label, ...flags, '--', ...argv], { encoding: 'utf8', env: { ...process.env, TAILN: '60' }, maxBuffer: 64 * 1024 * 1024 });
  const m = /\[exit (-?\d+), \d+s, answers \d+\]\s*$/.exec(String(r.stdout ?? ''));
  return { code: m ? Number(m[1]) : -1, text: String(r.stdout ?? '') };
}

// `mirai …` with stdin closed (not a terminal): what a script or the session sees. { code, text }.
export function miraiPlain(work, argv, { entry = null } = {}, deps = {}) {
  const env = readEnv(work);
  const r = (deps.spawnSync ?? realSpawnSync)(join(work, 'bin', 'node'), [entry ?? join(WT, 'bin', 'launch.js'), ...argv], { cwd: join(work, 'repo'), env, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024 });
  return { code: r.status ?? -1, text: `${r.stdout ?? ''}${r.stderr ?? ''}` };
}
