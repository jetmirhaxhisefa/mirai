// tools.mjs <work> <launch-id> (R6): the launch's per-call list (`mirai metrics --tools`) against its
// raw stream: every call in order, and no command, pattern, file content or edit text from the stream
// anywhere in the run logs (a byte search). Then `mirai metrics --json` holds every 13 §2 field.
import { execFileSync } from 'node:child_process';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work, launch] = process.argv.slice(2);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
process.env.TMPDIR = env.TMPDIR;
const root = join(work, 'repo');
const { openStore } = await import(`${WT}/src/store/home.js`);
const { TICKET_FIELDS } = await import(`${WT}/src/metrics/metrics.js`);
const store = openStore({ cwd: root, env });
const mir = (args) => execFileSync(join(work, 'bin', 'node'), [join(new URL('.', import.meta.url).pathname, 'mi.mjs'), ...args], { cwd: root, env, encoding: 'utf8' });
const raw = readFileSync(join(store.dir, 'agent-runs', `${launch}.jsonl`), 'utf8').split('\n').flatMap((l) => { try { return [JSON.parse(l)]; } catch { return []; } });
const uses = raw.filter((e) => e.type === 'assistant').flatMap((e) => (Array.isArray(e.message?.content) ? e.message.content : []).filter((c) => c?.type === 'tool_use').map((c) => ({ name: c.name, input: c.input ?? {}, sub: Boolean(e.parent_tool_use_id) })));
const secrets = new Set();
for (const u of uses) for (const k of ['command', 'pattern', 'content', 'new_string', 'old_string', 'prompt', 'url', 'query', 'description']) if (typeof u.input[k] === 'string' && u.input[k].trim().length >= 12) secrets.add(u.input[k].trim().slice(0, 200));
const logs = readdirSync(join(store.dir, 'runs')).filter((f) => f.endsWith('.jsonl')).map((f) => readFileSync(join(store.dir, 'runs', f), 'utf8')).join('\n');
let bad = 0;
const list = mir(['metrics', '--tools', launch]);
console.log(list.split('\n').slice(0, 40).join('\n'));
const line = logs.split('\n').map((l) => { try { return JSON.parse(l); } catch { return null; } }).find((l) => l?.event === 'agent_tools' && l.launch_id === launch);
if (!line) { bad += 1; console.log('FAIL no agent_tools line for the launch'); }
else {
  const names = uses.map((u) => u.name);
  const got = line.calls.map((c) => c.tool);
  const prefixOk = got.every((t, i) => t === names[i] || t === 'other' || (names[i] ?? '').endsWith(`__${t}`));
  console.log(`${prefixOk ? 'ok  ' : 'FAIL'} the calls in order: ${got.length} listed of ${names.length} in the stream${line.truncated ? ' (truncated)' : ''}`);
  if (!prefixOk) bad += 1;
}
for (const s of secrets) if (logs.includes(s) || list.includes(s)) { bad += 1; console.log(`FAIL in the run log or the list: ${JSON.stringify(s.slice(0, 60))}`); }
console.log(`checked ${secrets.size} commands, patterns and texts from the stream: ${bad ? 'some found' : 'none in the run log'}`);
const m = JSON.parse(mir(['metrics', '--json']));
const t = m.tickets?.[0] ?? {};
const missing = TICKET_FIELDS.filter((k) => !(k in t));
console.log(`${missing.length ? 'FAIL' : 'ok  '} metrics/1 per-ticket fields: ${missing.length ? `missing ${missing.join(', ')}` : `all ${TICKET_FIELDS.length}`}`);
if (missing.length) bad += 1;
console.log(bad ? `FAILED (${bad})` : 'ALL PASS');
process.exitCode = bad ? 1 : 0;
