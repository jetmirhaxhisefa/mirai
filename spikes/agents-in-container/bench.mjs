// What the container costs, against the host, on a clone of a real repo: node bench.mjs <repo> [rounds]
// - a launch: the same Claude Code version, MIRAI's own launch arguments, a stand-in model that answers
//   "ok" at once; the time to the first event and to the end (host: process group, Seatbelt or bwrap);
// - files: git status, a ripgrep over the tree, node reading every test file; on the host, in the
//   container's volume, and in the container over a mounted host folder (Docker Desktop's file sharing).
import { execFileSync, spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { existsSync, realpathSync } from 'node:fs';
import { homedir, loadavg } from 'node:os';
import { join } from 'node:path';
import { runInGroup } from '../../src/agent/process.js';
import { containerClaude, runInContainer } from '../../src/launch/container.js';
import { finishLaunch, prepareLaunch } from '../../src/launch/strict.js';
import { snapshot, trustedStrict } from '../../src/trust/snapshot.js';
import { fixture, IMAGE, scripted } from './lib.mjs';

const repo = realpathSync(process.argv[2]);
const rounds = Number(process.argv[3] ?? 5);
const mid = (xs) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const show = (xs) => `${mid(xs)} ms (${Math.min(...xs)}-${Math.max(...xs)})`;
const f = fixture({ compose: false });
// The real repo's tracked files, committed in the fixture under real/.
execFileSync('/bin/mkdir', [join(f.root, 'real')]);
execFileSync('/bin/sh', ['-c', `git -C "${repo}" archive HEAD | tar -x -C "${join(f.root, 'real')}"`]);
execFileSync('/bin/rm', ['-rf', join(f.root, 'real', '.mirai')]);
f.git('add', '-A', '-f');
f.git('commit', '-qm', 'a real tree');
f.git('gc', '-q'); // packed, as a clone is
const count = f.git('ls-files').split('\n').length;
console.log(`${count} files, ${execFileSync('/usr/bin/du', ['-sh', join(f.root, '.git')]).toString().split('\t')[0].trim()} of git; load ${loadavg()[0].toFixed(1)}`);
const image = containerClaude({ ...f.env, MIRAI_SPIKE_CONTAINER: IMAGE });
const trust = snapshot({ cwd: f.root, env: f.env });
const hostClaude = join(homedir(), '.local', 'share', 'claude', 'versions', image.version);
const FILES = `cd "${f.root}"; git status --short >/dev/null; t() { n=$(node -e 'console.log(Date.now())'); eval "$2"; echo "T $1 $(( $(node -e 'console.log(Date.now())') - n ))"; }
t node ':'
t status 'git status --short >/dev/null'
t rg 'rg -l --no-messages "assert|expect" . >/dev/null'
t read 'node -e "const fs=require(\\"fs\\"),p=require(\\"path\\");let n=0;const w=d=>{for(const e of fs.readdirSync(d,{withFileTypes:true})){if(e.name===\\".git\\")continue;const f=p.join(d,e.name);if(e.isDirectory())w(f);else if(/test/i.test(f)){fs.readFileSync(f);n++}}};w(\\".\\")"'`;
const parse = (out) => Object.fromEntries(out.split('\n').filter((l) => l.startsWith('T ')).map((l) => [l.split(' ')[1], Number(l.split(' ')[2])]));
const table = {};
const others = new Set(); // requests without a body, which only the host's setup made
const add = (where, o) => { for (const [k, v] of Object.entries(o)) ((table[where] ??= {})[k] ??= []).push(v); };
try {
  const server = createServer((req, res) => {
    const parts = [];
    req.on('data', (x) => parts.push(x));
    req.on('end', () => (!parts.length ? (others.add(`${req.method} ${req.url}`), res.writeHead(200), res.end()) : scripted(['ok'])({ path: req.url, headers: req.headers, body: Buffer.concat(parts) }, { head: (s, h) => res.writeHead(s, h), data: (x) => res.write(x), end: () => res.end() })));
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const one = async (where) => {
    const t0 = Date.now();
    const plan = prepareLaunch({ trust, template: trustedStrict(trust, 'read-write'), checkout: f.root, env: f.env });
    const prep = Date.now() - t0;
    let first = null;
    const args = ['-p', '--model', 'claude-sonnet-5-5', ...plan.args, '--', 'go'];
    const o = { timeoutMs: 120_000, onLine: () => { first ??= Date.now() - t0 - prep; } };
    const r = where === 'host'
      ? await runInGroup(hostClaude, { args, env: { ...plan.env, DISABLE_AUTOUPDATER: '1', ANTHROPIC_BASE_URL: `http://127.0.0.1:${server.address().port}` }, cwd: plan.cwd, fdToken: plan.fds[3] }, { ...o, killRoots: [plan.scratchDir], reportRoots: [plan.cwd] })
      : await runInContainer(image.real, { args, env: plan.env, cwd: plan.cwd, fdToken: plan.fds[3] }, { ...o, plan, hostEnv: f.env, upstream: scripted(['ok']) });
    add(`launch, ${where}`, { 'first event': first, end: Date.now() - t0 - prep, ...(r.container ? { pack: r.container.timing.pack, seed: r.container.timing.seed } : {}) });
    if (r.exit !== 0) console.log(where, 'exit', r.exit, r.stderr.slice(0, 300), r.stdout.slice(-300));
    finishLaunch(plan);
  };
  const box = async (weaken) => {
    const plan = prepareLaunch({ trust, template: trustedStrict(trust, 'read-write'), checkout: f.root, env: f.env });
    const r = await runInContainer(image.real, { args: [], env: plan.env, cwd: plan.cwd, fdToken: plan.fds[3] }, { plan, hostEnv: f.env, timeoutMs: 120_000, weaken, upstream: scripted(['ok']), command: ['/bin/sh', '-c', FILES] });
    finishLaunch(plan);
    return parse(r.stdout);
  };
  for (let i = 0; i < rounds; i++) {
    if (existsSync(hostClaude)) await one('host');
    await one('container');
    add('files, host', parse(spawnSync('/bin/sh', ['-c', FILES], { encoding: 'utf8', env: process.env }).stdout));
    add('files, container volume', await box({}));
    if (process.platform === 'darwin') add('files, container over a mounted folder', await box({ bindWork: true }));
  }
  server.close();
  for (const [k, v] of Object.entries(table)) console.log(k.padEnd(40), Object.entries(v).map(([n, xs]) => `${n} ${show(xs)}`).join(' | '));
  if (others.size) console.log('other requests on the host:', [...others].join(', '));
  console.log(`load at the end ${loadavg()[0].toFixed(1)}`);
} finally {
  f.remove();
}
