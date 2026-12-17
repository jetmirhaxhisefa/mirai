// The developer's Claude Code session in an R7 probe home, one message per call, resumed across
// calls (rehearsal56/sess.mjs, widened): MIRAI's session server for the probe's own config
// (<work>/claude-config), the token from the probe home's copy on fd 3 (never printed), Sonnet.
// Each call ends the session process: a run the session started goes on in MIRAI's worker (F152).
// Returns { events, reply, code, seconds }; appends the turn to <work>/log/session.txt (redacted).
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { readEnv, WT } from './lib.mjs';

export const DEV_TOOLS = ['Read', 'Glob', 'Grep', 'Write', 'Edit', 'Skill', 'Bash(git:*)', 'Bash(sleep:*)',
  'mcp__mirai__mirai_command', 'mcp__mirai__mirai_status', 'mcp__mirai__lint', 'mcp__mirai__log_event', 'mcp__mirai__start_agent', 'mcp__mirai__agent_status',
  'mcp__mirai__session_start', 'mcp__mirai__session_end', 'mcp__mirai__trace'];

export const parseEvents = (out) => String(out).split('\n').flatMap((l) => {
  try {
    return [JSON.parse(l)];
  } catch {
    return [];
  }
});

export async function sessionTurn(work, message, { idFile = 'session-id', model = 'sonnet', spawnFn = spawn } = {}) {
  const env = readEnv(work);
  const { readToken } = await import(`${WT}/src/sign/token.js`);
  const { redact } = await import(`${WT}/src/redteam/claude.js`);
  const token = readToken(env);
  const idPath = join(work, idFile);
  const args = ['-p', message, '--output-format', 'stream-json', '--verbose', '--model', model, '--permission-mode', 'acceptEdits', '--allowedTools', DEV_TOOLS.join(','),
    ...(existsSync(idPath) ? ['--resume', readFileSync(idPath, 'utf8').trim()] : [])];
  const child = spawnFn(join(work, 'bin', 'claude'), args, { cwd: join(work, 'repo'), env: { ...env, CLAUDE_CONFIG_DIR: join(work, 'claude-config'), CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: '3' }, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
  child.stdio[3].end(token);
  let out = '';
  let err = '';
  child.stdout.on('data', (d) => (out += d));
  child.stderr.on('data', (d) => (err += d));
  const start = Date.now();
  const code = await new Promise((done) => child.on('close', done));
  const events = parseEvents(out);
  const result = events.find((e) => e.type === 'result');
  if (result?.session_id) writeFileSync(idPath, result.session_id);
  const tools = events.filter((e) => e.type === 'assistant').flatMap((e) => (e.message?.content ?? []).filter((c) => c.type === 'tool_use').map((c) => `${c.name} ${JSON.stringify(c.input).slice(0, 200)}`));
  const seconds = Math.round((Date.now() - start) / 1000);
  const reply = result?.result ?? `(none) ${err.slice(0, 800)}`;
  const body = [`> ${message}`, '[tools]', ...tools, '[reply]', reply, `[exit ${code}, ${seconds}s, turns ${result?.num_turns}, out tokens ${result?.usage?.output_tokens}, denials ${(result?.permission_denials ?? []).map((d) => d.tool_name).join(',') || 'none'}]`, ''].join('\n');
  mkdirSync(join(work, 'log'), { recursive: true });
  appendFileSync(join(work, 'log', 'session.txt'), `${redact(body, token)}\n`);
  return { events, reply: redact(reply, token), code, seconds, endedAt: new Date().toISOString() };
}
