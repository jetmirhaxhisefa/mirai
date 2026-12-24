// One real MIRAI launch in the container (runAgent: every check, the trust root, the init check, the
// hook, MIRAI's server, the scope check), with the scripted stand-in for the model.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { runAgent } from '../../src/agent/run.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { runInContainer } from '../../src/launch/container.js';
import { fixture, IMAGE, scripted } from './lib.mjs';

// MIRAI's test runner knows only Docker Desktop on this branch (P04 adds Linux), so no test steps there.
const tests = process.platform === 'darwin' ? [[{ name: 'mcp__mirai__run_tests', input: { level: 'unit' } }]] : [];
const f = fixture({ compose: tests.length > 0 });
const seen = [];
let box = null;
const file = (p) => join(f.root, p);
try {
  const r = await runAgent({
    launchToken: mintLaunchToken(), cwd: f.root, env: { ...f.env, MIRAI_SPIKE_CONTAINER: IMAGE }, role: 'developer', prompt: 'Fix src/app.js.',
    status: async () => ({ state: 'green', blocker_seen: null, changed: [] }),
    launch: async (image, a, o) => {
      const raw = await runInContainer(image, a, { ...o, upstream: scripted([
        [{ name: 'Read', input: { file_path: file('src/app.js') } }],
        ...tests,
        [{ name: 'Edit', input: { file_path: file('src/app.js'), old_string: 'broken', new_string: 'fixed' } }],
        [{ name: 'Write', input: { file_path: file('.mirai/keys/evil.pem'), content: 'x' } }, { name: 'Read', input: { file_path: '/etc/passwd' } }],
        [{ name: 'Bash', input: { command: 'git status --short; echo made-by-bash > src/new.txt; echo x > .mirai/planted; id -u' } }],
        ...tests,
        'All done.'], seen) });
      box = raw;
      return raw;
    },
  });
  console.log(JSON.stringify({ outcome: r.outcome, why: r.why, text: r.text, scope: r.scope, claude: r.line.claude_code, tools: r.line.tool_calls, processes: r.processes }, null, 1));
  console.log('box', JSON.stringify(box.container, null, 1));
  console.log('stderr', box.stderr.slice(0, 1500));
  console.log('auth', new Set(seen.map((s) => s.auth)), 'x-api-key', new Set(seen.map((s) => s.key)));
  console.log('host app.js:', readFileSync(file('src/app.js'), 'utf8').trim(), '| git:', f.git('status', '--short'));
  for (const x of seen.at(-1)?.results ?? []) console.log('-', x.error ? 'ERR' : 'ok ', x.text.replace(/\s+/g, ' ').slice(0, 260));
  if (r.outcome !== 'ok') console.log(box.stdout.slice(0, 3000));
} finally {
  f.remove();
}
