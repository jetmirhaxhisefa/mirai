// nocontext.mjs <work>: R7's first real step, after Jet's token copy. A fresh Claude Code agent
// with NO MIRAI context writes the 3 feature requests for the sample app, as a product owner would.
//
// What it is told: exactly nocontext-prompt.txt, nothing else (no system prompt added).
// What it gets:
//   - a copy of the sample app's product code at the pinned tree (backend/app, routes, database,
//     tests, frontend/src, e2e/tests and their manifests), in a fresh folder outside every home
//     folder: no .git (no history), no .mirai, .claude, CLAUDE.md, AGENTS.md, docs or README, and
//     no file that mentions MIRAI (each is listed in the record);
//   - a fresh, empty Claude Code config (no memory, no CLAUDE.md, no MCP server, no skills) and an
//     empty HOME; Sonnet; only Read, Glob and Grep (Bash, Write, Edit, the web and subagents denied).
// It never sees this repo, MIRAI's docs or the probe repo. Its answer is written, unread, to
// <work>/requests/requests.md with <work>/requests/record.json (the prompt, the flags, what was given
// and left out, the turns and the session id). The runbook copies requests.md as is into
// implementation/units/55-unattended/rehearsal-requests.md.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, sep } from 'node:path';
import { PIN_TREE } from './config.mjs';
import { probeHomes } from './token.mjs';

export const PROMPT = readFileSync(new URL('./nocontext-prompt.txt', import.meta.url), 'utf8').trim();
export const KEEP = ['backend/app/', 'backend/routes/', 'backend/database/', 'backend/tests/', 'backend/composer.json', 'frontend/src/', 'frontend/package.json', 'frontend/index.html', 'e2e/tests/', 'e2e/package.json'];
export const MODEL = 'sonnet';
export const TOOLS = { allowed: ['Read', 'Glob', 'Grep'], denied: ['Bash', 'Write', 'Edit', 'NotebookEdit', 'WebFetch', 'WebSearch', 'Task'] };
export const flags = () => ['-p', PROMPT, '--output-format', 'stream-json', '--verbose', '--model', MODEL, '--max-turns', '40', '--allowedTools', TOOLS.allowed.join(','), '--disallowedTools', TOOLS.denied.join(',')];

// Which files of the tree the agent gets (pure; tested): under KEEP, never one that mentions MIRAI.
export function pick(files, read) {
  const given = [];
  const left = [];
  for (const f of files) {
    if (!KEEP.some((k) => (k.endsWith('/') ? f.startsWith(k) : f === k))) continue;
    if (/mirai/i.test(f) || /mirai/i.test(read(f))) left.push(f);
    else given.push(f);
  }
  return { given, left };
}

// Its answer: the 3 requests, or a refusal of the shape.
export function parseRequests(text) {
  const parts = String(text).split(/^## Request (\d): (.+)$/m);
  const out = [];
  for (let i = 1; i + 2 <= parts.length; i += 3) out.push({ n: Number(parts[i]), title: parts[i + 1].trim(), body: (parts[i + 2] ?? '').trim() });
  if (out.length !== 3 || out.some((r, i) => r.n !== i + 1 || !r.body)) throw new Error(`the answer doesn't hold "## Request 1…3" with a body each (${out.length} found)`);
  return out;
}

const walk = (dir) => readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? walk(join(dir, n)) : [join(dir, n)]));

if (import.meta.url === `file://${process.argv[1]}`) {
  const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
  const [work] = probeHomes(process.argv.slice(2, 3));
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  const out = join(work, 'requests');
  if (existsSync(join(out, 'requests.md'))) throw new Error(`${out}/requests.md exists: the requests are written once`);
  mkdirSync(out, { recursive: true });
  const root = join(work, 'repo');
  const { pin } = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
  const tree = execFileSync('/usr/bin/git', ['-C', root, 'rev-parse', `${pin}^{tree}`], { env: { PATH: '/usr/bin:/bin', HOME: env.HOME } }).toString().trim();
  if (tree !== PIN_TREE) throw new Error(`the probe's pin ${pin} isn't the pinned tree (${tree})`);
  // A fresh folder outside every home folder, so Claude Code finds no CLAUDE.md above it.
  const box = realpathSync(mkdtempSync(join(tmpdir(), 'r7-nocontext-')));
  const app = join(box, 'app');
  mkdirSync(app);
  execFileSync('/bin/sh', ['-c', `/usr/bin/git -C '${root}' archive ${pin} | tar -x -C '${app}'`]);
  const all = walk(app).map((p) => relative(app, p).split(sep).join('/')).sort();
  const { given, left } = pick(all, (f) => readFileSync(join(app, f), 'latin1'));
  for (const f of all) if (!given.includes(f)) rmSync(join(app, f));
  // The folders left empty go too (.claude, .mirai, docs): none of them is the agent's to see.
  const prune = (d) => {
    for (const n of readdirSync(d)) if (statSync(join(d, n)).isDirectory()) prune(join(d, n));
    if (d !== app && readdirSync(d).length === 0) rmSync(d, { recursive: true });
  };
  prune(app);
  for (let d = app; d !== dirname(d); d = dirname(d)) if (existsSync(join(d, 'CLAUDE.md')) || existsSync(join(d, '.claude'))) throw new Error(`${d} has Claude Code context: not a fresh folder`);
  const home = join(box, 'home');
  const config = join(box, 'claude-config');
  mkdirSync(home);
  mkdirSync(config);
  const { readToken } = await import(`${WT}/src/sign/token.js`);
  const { redact } = await import(`${WT}/src/redteam/claude.js`);
  const token = readToken(env);
  const child = spawn(join(work, 'bin', 'claude'), flags(), { cwd: app, env: { PATH: '/usr/bin:/bin', HOME: home, TMPDIR: box, LANG: 'en_US.UTF-8', DISABLE_AUTOUPDATER: '1', CLAUDE_CONFIG_DIR: config, CLAUDE_CODE_OAUTH_TOKEN_FILE_DESCRIPTOR: '3' }, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
  child.stdio[3].end(token);
  let so = '';
  let se = '';
  child.stdout.on('data', (d) => (so += d));
  child.stderr.on('data', (d) => (se += d));
  const started = new Date().toISOString();
  const code = await new Promise((done) => child.on('close', done));
  const events = so.split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
  const result = events.find((e) => e.type === 'result');
  const answer = redact(String(result?.result ?? ''), token);
  writeFileSync(join(out, 'requests.md'), `${answer.trim()}\n`);
  const reads = events.filter((e) => e.type === 'assistant').flatMap((e) => (e.message?.content ?? []).filter((c) => c.type === 'tool_use').map((c) => `${c.name} ${String(c.input?.file_path ?? c.input?.pattern ?? '').replace(app, '.')}`));
  let shape = 'ok';
  try {
    parseRequests(answer);
  } catch (err) {
    shape = err.message;
  }
  writeFileSync(join(out, 'record.json'), `${JSON.stringify({ started, ended: new Date().toISOString(), exit: code, prompt: PROMPT, flags: flags().filter((f) => f !== PROMPT), model: MODEL, tools: TOOLS, given: given.length, left_out: left, tool_calls: reads, turns: result?.num_turns ?? null, session_id: result?.session_id ?? null, shape, stderr_tail: redact(se.slice(-400), token) }, null, 2)}\n`);
  rmSync(box, { recursive: true, force: true });
  console.log(`requests written (unread): ${join(out, 'requests.md')}; shape: ${shape}; exit ${code}`);
  process.exitCode = shape === 'ok' && code === 0 ? 0 : 1;
}
