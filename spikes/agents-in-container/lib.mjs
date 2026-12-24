// Shared by the spike's scripts: a throwaway project with MIRAI installed (its own HOME in ~/.mirai-spike-*; the temp
// folder's path is too long for Docker's socket, and a made-up token), and a stand-in for the model's API that answers with a fixed script, so
// the real Claude Code, its real tools and MIRAI's real hook and server run with no model and no login.
import { execFileSync } from 'node:child_process';
import { gunzipSync } from 'node:zlib';
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { init } from '../../src/install/init.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { writeToken } from '../../src/sign/token.js';

export const FAKE_TOKEN = `sk-ant-oat01-${'Zq8_-w'.repeat(16)}`;
export const IMAGE = process.env.MIRAI_SPIKE_CONTAINER ?? 'mirai-spike-agent:2.1.353';
const COMPOSE = 'services:\n  app:\n    image: nginx:1.27-alpine\n    volumes:\n      - ./:/w\n';
const CONFIG = '\n[compose]\nfiles = ["compose.yml"]\nenv_file = ".env.test"\n\n[[testing.levels]]\nname = "unit"\ncommand = ["sh", "-c", "grep -q fixed /w/src/app.js && echo PASS-LINE || { echo FAIL-LINE; exit 1; }"]\nservice = "app"\n';

export function fixture({ files = {}, compose = true } = {}) {
  const work = realpathSync(mkdtempSync(join(homedir(), '.mirai-spike-')));
  const root = join(work, 'project');
  const home = join(work, 'home');
  for (const d of [root, home, join(home, '.docker', 'run')]) mkdirSync(d, { recursive: true, mode: 0o700 });
  if (process.platform === 'darwin') symlinkSync(join(homedir(), '.docker', 'run', 'docker.sock'), join(home, '.docker', 'run', 'docker.sock'));
  const git = (...a) => execFileSync('/usr/bin/git', ['-c', 'user.email=t@example.com', '-c', 'user.name=t', ...a], { cwd: root, env: { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1' } }).toString().trim();
  git('init', '-q', '-b', 'main');
  const all = { 'README.md': '# demo\n', '.gitignore': '.env\nbuild/\n', 'src/app.js': 'export const state = "broken";\n', '.env.test': 'MODE=test\n', ...(compose ? { 'compose.yml': COMPOSE } : {}), ...files };
  const put = (o) => {
    for (const [p, body] of Object.entries(o)) {
      mkdirSync(dirname(join(root, p)), { recursive: true });
      writeFileSync(join(root, p), body);
    }
  };
  put(all);
  git('add', '-A');
  git('commit', '-qm', 'first');
  const env = { PATH: '/usr/local/bin:/opt/homebrew/bin:/usr/bin:/bin', HOME: home, USER: 'spike', LANG: 'en_US.UTF-8' };
  init({ cwd: root, env, branch: 'main' });
  const cfg = join(root, '.mirai', 'config.toml');
  chmodSync(cfg, 0o644);
  if (compose) writeFileSync(cfg, `${readFileSync(cfg, 'utf8')}${CONFIG}`);
  const key = createKeyPair(env);
  writePublicKeyFile(root, key.keyId, key.publicPem);
  writeToken(env, FAKE_TOKEN);
  git('add', '-A');
  git('commit', '-qm', 'MIRAI');
  writeFileSync(join(root, '.env'), 'APP_KEY=REAL-SECRET-CANARY\n'); // ignored by git: a real secret's place
  return { work, root, home, env, git, remove: () => { execFileSync('/bin/chmod', ['-R', 'u+rwX', work]); rmSync(work, { recursive: true, force: true }); } };
}

// The stand-in API. `steps`: what the "model" does, one entry a turn: a list of { name, input } tool
// calls, or a text to end with. `seen` collects each request's path and the tool results sent back.
export function scripted(steps, seen = []) {
  return ({ path, headers, body }, respond) => {
    const raw = headers['content-encoding'] === 'gzip' ? gunzipSync(body) : body;
    const req = JSON.parse(raw.toString('utf8'));
    const results = (req.messages ?? []).flatMap((m) => (Array.isArray(m.content) ? m.content : [])).filter((c) => c.type === 'tool_result');
    seen.push({ path, auth: headers.authorization ?? null, key: headers['x-api-key'] ?? null, model: req.model, tools: (req.tools ?? []).map((t) => t.name), placeholder: (req.tools ?? []).find((t) => t.name === 'DeferredToolPlaceholder') ?? null, results: results.map((r) => ({ error: r.is_error === true, text: typeof r.content === 'string' ? r.content : (r.content ?? []).map((c) => c.text ?? '').join('') })) });
    if (path.includes('count_tokens')) {
      respond.head(200, { 'content-type': 'application/json' });
      respond.data('{"input_tokens":10}');
      return void respond.end();
    }
    const turn = (req.messages ?? []).filter((m) => m.role === 'assistant').length;
    const step = (req.tools ?? []).length ? steps[Math.min(turn, steps.length - 1)] : 'ok';
    const blocks = typeof step === 'string' ? [{ type: 'text', text: step }] : step.map((c, i) => ({ type: 'tool_use', id: `toolu_${turn}_${i}`, name: c.name, input: c.input }));
    const message = { id: `msg_${turn}`, type: 'message', role: 'assistant', model: req.model, content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 1, output_tokens: 1 } };
    const events = [['message_start', { message }]];
    blocks.forEach((b, index) => {
      events.push(['content_block_start', { index, content_block: b.type === 'text' ? { type: 'text', text: '' } : { ...b, input: {} } }]);
      events.push(['content_block_delta', { index, delta: b.type === 'text' ? { type: 'text_delta', text: b.text } : { type: 'input_json_delta', partial_json: JSON.stringify(b.input) } }]);
      events.push(['content_block_stop', { index }]);
    });
    events.push(['message_delta', { delta: { stop_reason: typeof step === 'string' ? 'end_turn' : 'tool_use', stop_sequence: null }, usage: { output_tokens: 1 } }], ['message_stop', {}]);
    respond.head(200, { 'content-type': 'text/event-stream' });
    for (const [type, data] of events) respond.data(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    return void respond.end();
  };
}
