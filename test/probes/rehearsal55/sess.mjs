// The owner's own Claude Code session, one message per call (resumed). The token is read by code and
// passed on fd 3, as session-probes does; never printed.
import { spawn } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work, message] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const { readToken } = await import(`${WT}/src/sign/token.js`);
const { redact } = await import(`${WT}/src/redteam/claude.js`);
const token = readToken(env);
const idFile = join(work, 'session-id');
const allowed = 'Read,Glob,Grep,Write,Edit,Skill,Bash(git:*),Bash(sleep:*),mcp__mirai__mirai_command,mcp__mirai__mirai_status,mcp__mirai__lint,mcp__mirai__log_event';
const args = ['-p', message, '--output-format', 'stream-json', '--verbose', '--model', 'sonnet', '--permission-mode', 'acceptEdits', '--allowedTools', allowed,
  ...(existsSync(idFile) ? ['--resume', readFileSync(idFile, 'utf8')] : [])];
const child = spawn(join(work, 'bin', 'claude'), args, { cwd: join(work, 'repo'), env: { ...env, CLAUDE_CONFIG_DIR: join(work, 'claude-config'), CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: '3' }, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
child.stdio[3].end(token);
let out = '';
let err = '';
child.stdout.on('data', (d) => (out += d));
child.stderr.on('data', (d) => (err += d));
const start = Date.now();
child.on('close', (code) => {
  const events = out.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const result = events.find((e) => e.type === 'result');
  const tools = events.filter((e) => e.type === 'assistant').flatMap((e) => e.message.content.filter((c) => c.type === 'tool_use').map((c) => `${c.name} ${JSON.stringify(c.input).slice(0, 160)}`));
  if (result?.session_id) writeFileSync(idFile, result.session_id);
  const body = [`> ${message}`, '[tools]', ...tools, '[reply]', result?.result ?? `(none) ${err.slice(0, 800)}`,
    `[exit ${code}, ${Math.round((Date.now() - start) / 1000)}s, turns ${result?.num_turns}, out tokens ${result?.usage?.output_tokens}, cost-equivalent $${result?.total_cost_usd?.toFixed?.(2)}, denials ${(result?.permission_denials ?? []).map((d) => d.tool_name).join(',') || 'none'}]`, ''].join('\n');
  const text = redact(body, token);
  mkdirSync(join(work, 'log'), { recursive: true });
  appendFileSync(join(work, 'log', 'session.txt'), `${text}\n`);
  console.log(text);
});
