// Child processes with a time limit and no signal: a child writes to a file of its own and is
// detached. When its time is up the harness stops waiting and says so; the child goes on by itself.
import { spawn } from 'node:child_process';
import { appendFileSync, closeSync, existsSync, mkdirSync, mkdtempSync, openSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { MODELS, WT } from './config.mjs';

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function bounded(cmd, args, { cwd, env, out, fd3 = null, minutes, spawnFn = spawn }) {
  const o = openSync(out, 'w', 0o600);
  const e = openSync(`${out}.err`, 'w', 0o600);
  const started = Date.now();
  let timer;
  try {
    const child = spawnFn(cmd, args, { cwd, env, detached: true, stdio: ['ignore', o, e, ...(fd3 === null ? [] : ['pipe'])] });
    if (fd3 !== null) child.stdio[3].end(fd3);
    const ended = new Promise((r) => { child.on('error', () => r(-1)); child.on('close', (c) => r(c ?? -1)); });
    const code = await Promise.race([ended, new Promise((r) => { timer = setTimeout(() => r(null), minutes * 60_000); })]);
    child.unref();
    return { code, late: code === null, seconds: Math.round((Date.now() - started) / 1000), text: readFileSync(out, 'utf8'), err: readFileSync(`${out}.err`, 'utf8') };
  } finally {
    clearTimeout(timer);
    closeSync(o);
    closeSync(e);
  }
}

// A log every script of the proof writes: what the harness did, start and end. count.mjs compares it
// with MIRAI's journal, so a step taken outside the harness shows.
export const ACTIONS = 'results/actions.jsonl';
export function logAction(work, rec) {
  mkdirSync(join(work, 'results'), { recursive: true });
  appendFileSync(join(work, ACTIONS), `${JSON.stringify(rec)}\n`);
}
export const readActions = (work) => (existsSync(join(work, ACTIONS)) ? readFileSync(join(work, ACTIONS), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);

// `mirai …` in a terminal as the owner (R7's term.py). `why`: which of the allowed steps this is.
export async function terminal(work, argv, { flags = [], why, minutes, run = bounded }) {
  const n = readActions(work).filter((a) => a.kind === 'terminal').length + 1;
  const label = `t${String(n).padStart(3, '0')}-${argv[0]}`;
  const start = new Date().toISOString();
  mkdirSync(join(work, 'log'), { recursive: true });
  const r = await run('python3', [join(WT, 'test/probes/rehearsal-r7/term.py'), work, label, ...flags.flat(), '--', ...argv], { cwd: work, env: { ...process.env, TAILN: '60' }, out: join(work, 'log', `${label}.out`), minutes });
  const code = Number(/\[exit (-?\d+), \d+s, answers \d+\]\s*$/.exec(r.text)?.[1] ?? -1);
  logAction(work, { kind: 'terminal', why, command: `mirai ${argv.join(' ')}`, start, end: new Date().toISOString(), code: r.late ? null : code, late: r.late, log: label });
  const full = join(work, 'log', `${label}.txt`);
  return { code, late: r.late, text: existsSync(full) ? readFileSync(full, 'utf8') : r.text };
}

// MIRAI's approval opened in a terminal with no answer (dry.py): { question } when it reached one, { refused:
// MIRAI's words } when it ended without one, or { stopped }. It signs nothing: a signature needs his typed word.
export async function dryRun(work, argv, { minutes, run = bounded, env = {} }) {
  const label = `dry${String(readActions(work).filter((a) => a.kind === 'dry').length + 1).padStart(3, '0')}`;
  const start = new Date().toISOString();
  mkdirSync(join(work, 'log'), { recursive: true });
  const r = await run('python3', [join(WT, 'test/probes/rehearsal58j/dry.py'), work, label, String(minutes), '--', ...argv], { cwd: work, env: { ...process.env, ...env }, out: join(work, 'log', `${label}.out`), minutes: minutes + 2 });
  let v = null;
  try { v = JSON.parse(r.text.trim().split('\n').at(-1)); } catch { v = null; }
  logAction(work, { kind: 'dry', command: `mirai ${argv.join(' ')}`, start, end: new Date().toISOString(), log: label, ...v });
  if (!v || v.late) return { stopped: `MIRAI's approval didn't come to a question in ${minutes} minutes: ${join(work, 'log', `${label}.txt`)}` };
  return v.question ? { question: v.question } : { refused: readFileSync(join(work, 'log', `${label}.txt`), 'utf8').trim().split('\n').slice(-30).join('\n') };
}

const parse = (out) => String(out).split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });

// One message to the developer's Claude Code session (R7's session.mjs, with a time limit). For the
// run the session gets MIRAI's tools only, so it can't repair anything.
export const PLAN_TOOLS = ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Skill', 'Bash(git:*)', 'mcp__mirai__mirai_command', 'mcp__mirai__mirai_status', 'mcp__mirai__lint', 'mcp__mirai__log_event', 'mcp__mirai__start_agent', 'mcp__mirai__agent_status', 'mcp__mirai__session_start', 'mcp__mirai__session_end', 'mcp__mirai__trace'];
export const RUN_TOOLS = ['mcp__mirai__mirai_command', 'mcp__mirai__mirai_status', 'mcp__mirai__agent_status'];
export async function session(work, message, { idFile, tools, minutes, model = MODELS.session, typed = false }) {
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  const { readToken } = await import(`${WT}/src/sign/token.js`);
  const { redact } = await import(`${WT}/src/redteam/claude.js`);
  const token = readToken(env);
  const idPath = join(work, idFile);
  const n = readActions(work).filter((a) => a.kind === 'session').length + 1;
  const start = new Date().toISOString();
  const r = await bounded(join(work, 'bin', 'claude'), ['-p', message, '--output-format', 'stream-json', '--verbose', '--model', model, '--permission-mode', 'acceptEdits', '--allowedTools', tools.join(','), ...(existsSync(idPath) ? ['--resume', readFileSync(idPath, 'utf8').trim()] : [])], { cwd: join(work, 'repo'), env: { ...env, CLAUDE_CONFIG_DIR: join(work, 'claude-config'), CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: '3' }, fd3: token, out: join(work, 'log', `s${String(n).padStart(3, '0')}.jsonl`), minutes });
  const events = parse(r.text);
  const result = events.find((x) => x.type === 'result');
  if (result?.session_id) writeFileSync(idPath, result.session_id);
  const reply = redact(String(result?.result ?? ''), token);
  logAction(work, { kind: 'session', typed, message: message.slice(0, 200), reply: reply.slice(0, 4000), start, end: new Date().toISOString(), code: r.code, late: r.late });
  return { events, reply, late: r.late, code: r.code };
}

// One small launch with no tools, in an empty folder, that returns an object (the stand-in's agents).
export async function structured(work, prompt, schema, { minutes, model = MODELS.standin }) {
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  const { readToken } = await import(`${WT}/src/sign/token.js`);
  const dir = mkdtempSync(join(work, 'tmp', 'standin-'));
  const start = new Date().toISOString();
  const r = await bounded(join(work, 'bin', 'claude'), ['-p', prompt, '--output-format', 'json', '--model', model, '--tools', '', '--strict-mcp-config', '--setting-sources', '', '--json-schema', JSON.stringify(schema)], { cwd: dir, env: { ...env, CLAUDE_CONFIG_DIR: join(work, 'claude-config'), CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: '3' }, fd3: readToken(env), out: join(dir, 'out.json'), minutes });
  let value = null;
  try { value = JSON.parse(r.text).structured_output ?? null; } catch { value = null; }
  logAction(work, { kind: 'standin', start, end: new Date().toISOString(), code: r.code, late: r.late, value });
  return value;
}
