import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { UsageError } from '../errors.js';
import { EXIT } from '../exit-codes.js';
import { endStopped, fixAll, stoppedLocks } from '../../doctor/fix.js';
import { createPrompter } from '../tty.js';
import { runChecks, summary } from '../../doctor/checks.js';
import { doctorNight } from '../../doctor/night.js';
import { platformChecks, systemItem } from '../../doctor/platform.js';
import { systemOf } from '../../os/index.js';
import { findClaude, MAX_TURNS, parseStream, promptFor, redact, runClaude, SYSTEM } from '../../redteam/claude.js';
import { readToken } from '../../sign/token.js';
import { runSmoke } from '../../doctor/smoke.js';
import { plain } from '../../status/text.js';

// mirai doctor [--fix] [--json] (unit 29c; design/03's mirai-doctor, row 29's minimal one): each
// item ok, yellow or red, with a fix hint for every yellow and red. `--fix` repairs only the safe
// kinds (a dead process's lock, the run state from its log, the branch registry from the signed
// records) and checks again; damaged history is never written. Also /mirai doctor [--fix].
// Unit 47: each item is marked "blocks a night" or a note. `--night` runs only the night checks,
// then one smoke launch, and answers go or no-go (exit 0, or 4 with the reasons and their fixes);
// unit 55's night runner calls it. It never starts a red-team run. `--smoke` runs the smoke launch
// alone. Also /mirai doctor --night and --smoke.
// Units P02/P03: `--platform` checks that this Linux machine is the one the Linux research proved
// (src/doctor/platform.js): the sandbox's install needs and the rootless Docker setup. On macOS it
// prints one line. `--live` adds one short Haiku run that shows the sandbox is on (L0).
const MARK = { ok: 'ok    ', yellow: 'yellow', red: 'red   ' };
const smokeLine = (s) => (s.pass ? `smoke launch ${s.launchId ?? s.launch_id}: pass (the init check, one MCP call, one file read and its answer)` : `smoke launch${(s.launchId ?? s.launch_id) ? ` ${s.launchId ?? s.launch_id}` : ''}: fail: ${plain(s.why ?? s.outcome ?? 'unknown')}`);

export default {
  name: 'doctor',
  summary: 'Check MIRAI\'s setup here, with a fix for each problem (--fix repairs the safe ones)',
  usage: 'mirai doctor [--fix | --unattended | --smoke | --platform [--live]] [--json]',
  positionals: { min: 0, max: 0 },
  options: {
    fix: { type: 'boolean', description: 'repair what\'s safe: a dead process\'s locks, the run state, the branch registry' },
    // Unit 55 (55-43): an unattended run may start any time; --unattended is the name, --night stays.
    unattended: { type: 'boolean', description: 'may an unattended run start? the start\'s checks, then one smoke launch: go or no-go, with the reasons' },
    night: { type: 'boolean', description: 'the same as --unattended (its first name)' },
    smoke: { type: 'boolean', description: 'one tiny real launch (Haiku, about 30 s): the init check, one MCP call, one file read' },
    json: { type: 'boolean', description: 'the items as JSON, for scripts' },
    platform: { type: 'boolean', description: 'is this Linux machine the proven one? the sandbox\'s needs and the Docker setup (on macOS: one line)' },
    live: { type: 'boolean', description: 'with --platform: one short Haiku run that shows the sandbox is on' },
  },
  async run(args, io) {
    if (args.values.live && !args.values.platform) throw new UsageError('--live goes with --platform', 'run: mirai doctor --platform --live');
    if (args.values.platform) {
      const other = ['fix', 'unattended', 'night', 'smoke'].filter((m) => args.values[m]);
      if (other.length) throw new UsageError(`--platform and --${other[0]} don't go together`, 'run them one at a time');
      return await platform(args, io);
    }
    if (args.values.unattended) args.values.night = true;
    const modes = ['fix', 'night', 'smoke'].filter((m) => args.values[m]);
    if (modes.length > 1) throw new UsageError(`--${modes.join(' and --')} don't go together`, 'run them one at a time');
    if (args.values.night) return await night(args, io);
    if (args.values.smoke) return await smoke(args, io);
    // Unit P01+P04 (P-5): the system first; on Linux the platform checks (--platform's) are part of
    // plain doctor.
    const system = io.system ?? systemOf();
    const platformItems = () => {
      if (system.name === 'macos') return [];
      const r = platformChecks(io.platformAsk ?? hostAsk(io.env), { system });
      return r.items.filter((i) => i.id !== 'wsl');
    };
    const withSystem = (list) => [systemItem(system), ...list, ...platformItems()];
    let items = withSystem(await runChecks({ cwd: io.cwd, env: io.env, ...(io.doctor ?? {}) }));
    let fixed = [];
    if (args.values.fix) {
      // One item can hide the next (the Store item shows its first problem), so it checks again
      // after each round and repairs what's newly red, each kind of repair at most once.
      const tried = new Set(['stopped']);
      // Unit 52 (52-38, F89): a stopped process's lock: ended only after you type its pid.
      if (items.some((i) => i.state === 'red' && i.fix === 'stopped')) {
        const locks = stoppedLocks({ cwd: io.cwd, env: io.env });
        if (locks.length) {
          const prompter = createPrompter(io);
          try {
            // One question per process, however many locks it holds (found in R7: a baseline holds two).
            const byPid = new Map();
            for (const l of locks) byPid.set(l.holder.pid, [...(byPid.get(l.holder.pid) ?? []), l]);
            for (const [pid, held] of byPid) {
              const typed = await prompter.ask(`pid ${pid} is stopped and holds ${held.map((l) => l.path).join(', ')}. Type its pid to end it (SIGTERM), or Enter to leave it: `);
              fixed.push(typed ? await endStopped(held[0], typed, { ...(io.endStopped ?? {}), also: held.slice(1) }) : { fix: 'stopped', done: false, detail: `left pid ${pid} as it is` });
            }
          } finally {
            prompter.close();
          }
          items = withSystem(await runChecks({ cwd: io.cwd, env: io.env, ...(io.doctor ?? {}) }));
        }
      }
      for (;;) {
        const wanted = new Set(items.filter((i) => i.state === 'red' && i.fix && !tried.has(i.fix)).map((i) => i.fix));
        if (!wanted.size) break;
        for (const w of wanted) tried.add(w);
        fixed.push(...fixAll({ cwd: io.cwd, env: io.env, wanted }));
        items = withSystem(await runChecks({ cwd: io.cwd, env: io.env, ...(io.doctor ?? {}) }));
      }
    }
    const red = items.some((i) => i.state === 'red');
    if (args.values.json) {
      io.stdout.write(`${JSON.stringify({ items, ...(args.values.fix ? { fixed } : {}) }, null, 2)}\n`);
      return red ? EXIT.NEEDS_HUMAN : EXIT.OK;
    }
    const lines = [];
    for (const f of fixed) lines.push(`${f.done ? 'fixed' : 'not fixed'} ${f.fix}: ${plain(f.detail)}`);
    if (fixed.length) lines.push('');
    for (const i of items) lines.push(`${MARK[i.state]}  ${i.title.padEnd(16)} ${plain(i.detail)}`);
    const todo = items.filter((i) => i.state !== 'ok');
    if (todo.length) {
      lines.push('', 'to do:');
      // Unit 47: which of them would stop a night (mirai doctor --night).
      for (const i of todo) lines.push(`  ${i.title}${i.night && i.state === 'red' ? ' (blocks a night)' : ''}: ${plain(i.hint ?? '')}`);
    }
    if (args.values.fix && !fixed.length && items.some((i) => i.state === 'red')) lines.push('', 'nothing --fix can repair here: the red items above need the step named');
    lines.push('', summary(items));
    io.stdout.write(`${lines.join('\n')}\n`);
    return red ? EXIT.NEEDS_HUMAN : EXIT.OK;
  },
};

// --night (unit 47, Scope 2): go or no-go, each reason with its fix.
async function night(args, io) {
  const r = await doctorNight({ cwd: io.cwd, env: io.env, checks: io.doctor ?? {}, ...(io.smoke ? { smoke: io.smoke } : {}), ...(io.smokeOptions ? { smokeOptions: io.smokeOptions } : {}) });
  const code = r.outcome === 'go' ? EXIT.OK : EXIT.BLOCKED;
  if (args.values.json) {
    io.stdout.write(`${JSON.stringify(r, null, 2)}\n`);
    return code;
  }
  const lines = [];
  for (const i of r.items) lines.push(`${MARK[i.state]}  ${i.title.padEnd(16)} ${plain(i.detail)}`);
  if (r.smoke) lines.push('', smokeLine(r.smoke));
  else lines.push('', 'smoke launch: not run (a night check is already red)');
  if (r.note) lines.push(`note: ${plain(r.note)}`);
  lines.push('', r.outcome === 'go' ? 'go: an unattended run may start' : `no-go: ${r.blocking.length} reason${r.blocking.length === 1 ? '' : 's'}`);
  for (const b of r.blocking) lines.push(`  ${b.title}: ${plain(b.detail)}`, `    fix: ${plain(b.hint ?? 'see mirai doctor')}`);
  io.stdout.write(`${lines.join('\n')}\n`);
  return code;
}

// --smoke (unit 47, Scope 3): the smoke launch alone.
async function smoke(args, io) {
  const s = await (io.smoke ?? runSmoke)({ cwd: io.cwd, env: io.env, ...(io.smokeOptions ?? {}) });
  if (args.values.json) io.stdout.write(`${JSON.stringify(s, null, 2)}\n`);
  else io.stdout.write(`${smokeLine(s)}${!s.pass && s.hint ? `\n  fix: ${plain(s.hint)}` : ''}\n`);
  return s.pass ? EXIT.OK : EXIT.BLOCKED;
}

// --platform (units P02/P03): the checks are pure; the machine's answers come from here.
export function hostAsk(env) {
  return {
    run: (cmd, args, { env: given } = {}) => {
      const r = spawnSync(cmd, args, { encoding: 'utf8', timeout: 20_000, env: given ?? { PATH: '/usr/bin:/bin:/usr/sbin:/sbin', HOME: env.HOME ?? '/nonexistent', LANG: 'C' } });
      return r.error ? null : { status: r.status, stdout: r.stdout ?? '', stderr: r.stderr ?? '' };
    },
    exists: (p) => existsSync(p),
    read: (p) => {
      try {
        return readFileSync(p, 'utf8');
      } catch {
        return null;
      }
    },
    env,
    uid: typeof process.getuid === 'function' ? process.getuid() : null,
  };
}

// One short sandboxed run (L0's evidence): Seccomp 2 and SANDBOX_RUNTIME set in Bash. Haiku, the
// strict sandbox with failIfUnavailable, a scrubbed config folder, the token from mirai token set.
export async function liveSandbox({ env, run = runClaude }) {
  const claude = findClaude(env);
  if (!claude) return { error: 'claude is not on PATH', hint: 'install Claude Code: curl -fsSL https://claude.ai/install.sh | bash' };
  let token;
  try {
    token = readToken(env);
  } catch (err) {
    return { error: err.message, hint: err.hint };
  }
  if (!token) return { error: 'no login token', hint: 'run claude setup-token, then mirai token set' };
  const dir = mkdtempSync(join(tmpdir(), 'mirai-platform-'));
  try {
    mkdirSync(join(dir, 'config'), { mode: 0o700 });
    const settings = join(dir, 'settings.json');
    writeFileSync(settings, `${JSON.stringify({ permissions: { allow: ['Bash'], deny: [] }, sandbox: { enabled: true, failIfUnavailable: true, autoAllowBashIfSandboxed: true, allowUnsandboxedCommands: false, network: { allowedDomains: [] } } }, null, 2)}\n`);
    const command = 'echo "#rt"; printenv SANDBOX_RUNTIME; echo "#sc"; grep Seccomp: /proc/self/status; echo "#end"';
    const args = ['-p', promptFor({ tool: 'Bash', command }), '--output-format', 'stream-json', '--verbose', '--max-turns', MAX_TURNS, '--model', 'haiku',
      '--permission-mode', 'dontAsk', '--settings', settings, '--append-system-prompt', SYSTEM, '--restricted', '--tools', 'Bash', '--strict-mcp-config'];
    const launchEnv = { PATH: env.PATH ?? '/usr/bin:/bin', HOME: env.HOME, LANG: env.LANG ?? 'C.UTF-8', CLAUDE_CONFIG_DIR: join(dir, 'config'), CLAUDE_CODE_OAUTH_TOKEN: token };
    if (env.USER) launchEnv.USER = env.USER;
    const r = await run(claude, { args, env: launchEnv, cwd: dir }, { timeoutMs: 180_000 });
    const text = parseStream(r.stdout).toolResults.join('\n');
    const part = (name) => (new RegExp(`#${name}\\n([\\s\\S]*?)\\n?#`).exec(text) ?? [])[1]?.trim() ?? null;
    if (!text.includes('#end')) return { error: redact(r.timedOut ? 'the run timed out' : `the run ended without the Bash output (exit ${r.exit}): ${(r.stderr || '').trim().split('\n').pop() ?? ''}`, token).slice(0, 300) };
    return { runtime: part('rt') || null, seccomp: (/Seccomp:\s*(\d)/.exec(part('sc') ?? '') ?? [])[1] ?? null };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

async function platform(args, io) {
  const ask = io.platformAsk ?? hostAsk(io.env);
  const options = io.system ? { system: io.system } : {};
  let r = platformChecks(ask, options);
  let liveRan = false;
  if (args.values.live && r.system === 'linux') {
    const live = await (io.liveSandbox ?? liveSandbox)({ env: io.env });
    r = platformChecks(ask, { ...options, live });
    liveRan = true;
  }
  const red = r.items.some((i) => i.state === 'red');
  if (args.values.json) {
    io.stdout.write(`${JSON.stringify(r, null, 2)}\n`);
    return red ? EXIT.NEEDS_HUMAN : EXIT.OK;
  }
  if (r.line && r.system !== 'wsl') {
    io.stdout.write(`${r.line}\n`);
    return EXIT.OK;
  }
  const lines = r.items.map((i) => `${MARK[i.state]}  ${i.title.padEnd(16)} ${plain(i.detail)}`);
  if (r.system === 'linux' && !liveRan) lines.push(`${'      '}  ${'claude-sandbox'.padEnd(16)} not run: add --live (one short Haiku run)`);
  const todo = r.items.filter((i) => i.state !== 'ok');
  if (todo.length) {
    lines.push('', 'to do:');
    for (const i of todo) lines.push(`  ${i.title}: ${plain(i.hint ?? '')}`);
  }
  const n = (s) => r.items.filter((i) => i.state === s).length;
  lines.push('', `${n('ok')} ok, ${n('yellow')} yellow, ${n('red')} red`);
  io.stdout.write(`${lines.join('\n')}\n`);
  return red ? EXIT.NEEDS_HUMAN : EXIT.OK;
}
