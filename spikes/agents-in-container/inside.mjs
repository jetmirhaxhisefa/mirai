// The one program MIRAI adds to the agent image. Everything between the container and the host goes
// over its stdin and stdout, one JSON frame a line: the container has no network and no host folder.
//   run   (the container's main process) starts Claude Code, and relays: its output; its API requests
//         (127.0.0.1:8377 -> frames -> MIRAI's relay on the host, which passes on only your own login's); MIRAI's
//         MCP server (a local socket -> frames -> the real server on the host); and the changed files.
//   mcp   what Claude Code starts as MIRAI's MCP server: stdio <-> that socket.
// Nothing here is trusted by the host: Bash in the container runs as the same user and could imitate it.
// The login token comes in the start frame, never on a command line, in the environment or in a file.
import { spawn, execFile, execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import net from 'node:net';
import { lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createInterface } from 'node:readline';

export const PORT = 8377;
const SOCK = '/tmp/.mirai-mcp.sock';
const b64 = (b) => Buffer.from(b).toString('base64');
const un = (s) => Buffer.from(s ?? '', 'base64');

if (process.argv[2] === 'mcp') {
  const s = net.connect(SOCK);
  process.stdin.pipe(s);
  s.pipe(process.stdout);
  s.on('close', () => process.exit(0));
  s.on('error', () => process.exit(1));
} else if (process.argv[2] === 'run') run();
else process.exit(64);

function run() {
  const send = (f) => process.stdout.write(`${JSON.stringify(f)}\n`);
  let next = 0;
  let start = null;
  let ending = false;
  let indexed = false;
  const requests = new Map();
  const mcps = new Map();

  const http = createServer((req, res) => {
    const id = ++next;
    requests.set(id, res);
    send({ t: 'req', id, method: req.method, path: req.url, headers: req.headers });
    req.on('data', (d) => send({ t: 'reqd', id, d: b64(d) }));
    req.on('end', () => send({ t: 'reqe', id }));
    res.on('close', () => {
      if (requests.delete(id)) send({ t: 'reqx', id });
    });
  });
  const mcp = net.createServer((s) => {
    const id = ++next;
    mcps.set(id, s);
    send({ t: 'mo', id });
    s.on('data', (d) => send({ t: 'md', id, d: b64(d) }));
    s.on('error', () => {});
    s.on('close', () => {
      if (mcps.delete(id)) send({ t: 'mc', id });
    });
  });

  // The changed files against the commit the work tree was seeded from: a private index, so the
  // agent's own staging doesn't matter. Ignored files don't come out.
  const git = (args) => new Promise((done, fail) => {
    execFile('/usr/bin/git', ['-C', start.checkout, '-c', 'core.hooksPath=/dev/null', '-c', 'core.fsmonitor=false', ...args], { encoding: 'buffer', maxBuffer: 256 * 1024 * 1024, env: { PATH: '/usr/bin:/bin', HOME: '/tmp/home', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null', GIT_INDEX_FILE: '/tmp/.mirai-export-index' } }, (err, out) => (err ? fail(err) : done(out)));
  });
  const file = (id, path, abs) => {
    const info = lstatSync(abs, { throwIfNoEntry: false });
    if (!info) return send({ t: 'file', id, path, del: true });
    if (info.isSymbolicLink()) return send({ t: 'file', id, path, link: readlinkSync(abs) });
    if (!info.isFile()) return send({ t: 'file', id, path, odd: true });
    return send({ t: 'file', id, path, exec: (info.mode & 0o100) !== 0, d: b64(readFileSync(abs)) });
  };
  const doExport = async (id) => {
    try {
      if (!indexed) await git(['read-tree', start.base]);
      indexed = true;
      await git(['update-index', '-q', '--refresh']).catch(() => {}); // exits 1 when something changed
      // Listed, never `git add`: one odd name (a .GIT folder) makes add refuse everything.
      const out = await git(['ls-files', '-z', '-m', '-d', '-o', '--exclude-standard']);
      for (const p of new Set(out.toString('utf8').split('\0').filter(Boolean))) {
        const abs = join(start.checkout, p);
        // A .env file MIRAI left out isn't one the agent deleted.
        if (!start.left.includes(p) || lstatSync(abs, { throwIfNoEntry: false })) file(id, p, abs);
      }
      send({ t: 'exported', id });
    } catch (err) {
      send({ t: 'exported', id, error: String(err.message).slice(0, 500) });
    }
  };
  // The launch's own folders that MIRAI reads after the run (the session, an investigation's finding).
  const folder = (kind, dir) => {
    const walk = (rel) => {
      for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
        const r = rel ? `${rel}/${e.name}` : e.name;
        if (e.isDirectory()) walk(r);
        else if (e.isFile()) send({ t: 'out-file', kind, path: r, d: b64(readFileSync(join(dir, r))) });
      }
    };
    try {
      walk('');
    } catch {
      // nothing there
    }
  };
  const finish = async (exit) => {
    if (ending) return;
    ending = true;
    // Every other process in the container goes before the last export: nothing changes after it.
    if (!start?.keepProcesses) {
      try {
        process.kill(-1, 'SIGKILL');
      } catch {
        // none left
      }
      await new Promise((r) => setTimeout(r, 50));
    }
    if (start) {
      await doExport(0);
      folder('config', join(start.configDir, 'projects'));
      folder('scratch', start.scratchDir);
    }
    send({ t: 'exit', ...exit });
    if (start?.linger) return;
    process.stdout.write('', () => process.exit(0));
  };

  createInterface({ input: process.stdin, crlfDelay: Infinity }).on('line', (line) => {
    const f = JSON.parse(line);
    if (f.t === 'start') {
      start = f;
      mkdirSync('/tmp/home', { recursive: true });
      for (const x of f.files ?? []) {
        mkdirSync(dirname(x.path), { recursive: true });
        writeFileSync(x.path, un(x.d), { mode: 0o600 });
      }
      // The work tree, from the objects MIRAI sent: the index is fresh, so git status is quick.
      const g = (...a) => execFileSync('/usr/bin/git', ['-C', f.checkout, ...a], { env: { PATH: '/usr/bin:/bin', HOME: '/tmp/home', GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' }, stdio: ['ignore', 'ignore', 'inherit'] });
      if (!f.bound) {
        g('read-tree', f.base);
        g('checkout-index', '-a', '-f', '-u');
        for (const p of f.left) rmSync(join(f.checkout, p), { force: true });
      }
      http.listen(PORT, '127.0.0.1', () => mcp.listen(SOCK, () => {
        const child = spawn(f.command, f.args, { cwd: f.cwd, env: f.env, detached: true, stdio: ['ignore', 'pipe', 'pipe', 'pipe'] });
        child.stdio[3].on('error', () => {});
        child.stdio[3].end(f.token);
        start.token = null;
        child.stdout.on('data', (d) => send({ t: 'out', d: b64(d) }));
        child.stderr.on('data', (d) => send({ t: 'err', d: b64(d) }));
        child.on('error', (err) => finish({ code: -1, error: err.message }));
        child.on('exit', () => send({ t: 'ended' }));
        child.on('exit', (code, sig) => setTimeout(() => finish({ code, sig }), 200));
        send({ t: 'started' });
      }));
    } else if (f.t === 'res') requests.get(f.id)?.writeHead(f.status, f.headers);
    else if (f.t === 'resd') requests.get(f.id)?.write(un(f.d));
    else if (f.t === 'rese') {
      const r = requests.get(f.id);
      requests.delete(f.id);
      r?.end();
    } else if (f.t === 'md') mcps.get(f.id)?.write(un(f.d));
    else if (f.t === 'mc') {
      const s = mcps.get(f.id);
      mcps.delete(f.id);
      s?.end();
    } else if (f.t === 'export') doExport(f.id);
    else if (f.t === 'stop') finish({ code: null, sig: 'stopped' });
  }).on('close', () => start?.linger || process.exit(0)); // the host has gone: so does the container
  rmSync(SOCK, { force: true });
}
