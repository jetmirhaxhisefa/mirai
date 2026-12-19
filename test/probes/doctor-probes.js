#!/usr/bin/env node
import { execFileSync } from 'node:child_process';
import { chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { Readable } from 'node:stream';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { main } from '../../src/cli/main.js';
import { runInGroup } from '../../src/agent/process.js';
import { runAgent } from '../../src/agent/run.js';
import { writeBaseline } from '../../src/baseline/store.js';
import { loadRegistry } from '../../src/config/registry.js';
import { claudeAuthStatus, desktopDiskLimit, dockerDiskInfo } from '../../src/doctor/live.js';
import { runChecks } from '../../src/doctor/checks.js';
import { runSmoke } from '../../src/doctor/smoke.js';
import { resolveClaude } from '../../src/redteam/key.js';
import { redTeamStatus, runRedTeam } from '../../src/redteam/run.js';
import { OLD_MACHINE_FOLDER, RESULT_FOLDER } from '../../src/redteam/store.js';
import { loadSigner } from '../../src/sign/signer.js';
import { runLockHolder } from '../../src/store/global.js';
import { readJournal } from '../../src/store/journal.js';
import { readRunLog, runIds } from '../../src/store/run-log.js';
import { dockerSetup } from '../../src/tests/docker.js';
import { snapshot } from '../../src/trust/snapshot.js';
import { passVera } from '../helpers/vera.js';
import { installHooks } from '../../src/hooks/install.js';
import { init } from '../../src/install/init.js';
import { TOOLS_FILE } from '../../src/ship/host.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { readToken, writeToken } from '../../src/sign/token.js';
import { openStore } from '../../src/store/home.js';
import { startRun, writeRunState } from '../../src/store/run.js';
import { newProbeHome } from './home.mjs';

// Unit 29c's probes (your OK, 2026-11-14). No model, nothing outside a temporary folder.
//   29c P1: mirai doctor on your sample app as it is (reads only).
//   29c P2: a throwaway clone of it with its own MIRAI home, seeded with faults: the hook's Node gone,
//       gh pointed at a missing path, a dead process's lock and breaker, the run state and the
//       branch registry deleted. doctor names each red with its hint; --fix repairs the lock, the
//       breaker, the run state and the registry, and leaves the hook and gh red, named. Then one
//       journal line broken: doctor names the file, and --fix leaves its bytes as they were.
// A stand-in login token in the probe's home (never yours); the folder is deleted at the end.
//
// Unit 47's probes (spec "Probes (real)"), each on a throwaway clone of the sample app in a probe
// home under ~/.mirai-probes-* (its own MIRAI home and key; deleted at the end, --keep keeps it):
//   47-p1: each new check broken on purpose, then fixed: Docker's disk (your real Docker, the
//       threshold in the probe home's [doctor]), a public repo (a stand-in host answer), a stale
//       business.md (changed since its approval; and its age, by a clock 181 days on), a failing
//       health command, a missing compose file.
//   47-p2 (--yes, Haiku): --night says no-go on a token due for renewal and a stale red team,
//       naming both, with no smoke launch; go once fixed, with a real smoke launch.
//   47-p3 (--yes, Haiku): --smoke, a real launch: pass; with MIRAI's MCP server broken: fail.
//   47-p5: mirai run stopped by a stale red team in about 2 s, the fix shown, before the run lock.
// The model probes use your login token (from mirai token set, copied into the probe home, never
// printed). The red team in a probe home is a stand-in run (small cases, a scripted claude; its
// results signed with the probe's key for this machine's real key parts), so "stale" is MIRAI's own
// verdict after a real change. Docker is yours, read only (docker system df).
//   node test/probes/doctor-probes.js [--app <sample app>]                      (29c's)
//   node test/probes/doctor-probes.js --probe 47-p1|47-p2|47-p3|47-p5|47|47c-p2 [--yes] [--keep]

const { values } = parseArgs({ options: { app: { type: 'string' }, probe: { type: 'string' }, yes: { type: 'boolean' }, keep: { type: 'boolean' } } });
const app = resolve(values.app ?? join(process.env.HOME, 'Projects', 'mirai-sample-app'));
const LAUNCHER = fileURLToPath(new URL('../../bin/launch.js', import.meta.url));
const STANDIN = `sk-ant-oat01-${'Pr0be_'.repeat(14)}`;
let ok = true;
const check = (what, cond, detail = '') => {
  console.log(`${cond ? 'PASS' : 'FAIL'}  ${what}${!cond && detail ? `\n      ${detail.split('\n').join('\n      ')}` : ''}`);
  if (!cond) ok = false;
};
const doctor = async (argv, io) => {
  let out = '';
  let err = '';
  const code = await main(['doctor', ...argv], { stdin: { isTTY: false }, stdout: { isTTY: false, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, ...io });
  return { code, out, err };
};
const line = (out, title) => out.split('\n').find((l) => l.slice(8).startsWith(title)) ?? '';

async function probe29c() {
  // P1
  const p1 = await doctor([], { cwd: app, env: process.env });
  console.log(p1.out);
  check('P1: green on the sample app but for yellows (exit 0, no red)', p1.code === 0 && /^doctor: \d+ ok, \d+ yellow, 0 red$/m.test(p1.out), p1.out.slice(-400));
  check('P1: every yellow has its hint under "to do"', (p1.out.match(/^yellow/gm) ?? []).length === (p1.out.split('to do:')[1]?.match(/^  \S/gm) ?? []).length);

  // P2
  const workdir = realpathSync(mkdtempSync(join(tmpdir(), 'mirai-doctor-probe-')));
  try {
    const root = join(workdir, 'repo');
    mkdirSync(join(workdir, 'home'), { recursive: true, mode: 0o700 });
    const home = realpathSync(join(workdir, 'home'));
    const gitEnv = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
    const git = (...a) => execFileSync('/usr/bin/git', ['-c', 'user.email=p@example.invalid', '-c', 'user.name=p', ...a], { cwd: root, env: gitEnv }).toString();
    execFileSync('/usr/bin/git', ['clone', '--quiet', '--no-local', '--branch', 'main', app, root], { env: gitEnv });
    git('remote', 'remove', 'origin');
    const env = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, USER: process.env.USER, LANG: 'C' };
    init({ cwd: root, env, refresh: true });
    const key = createKeyPair(env);
    writePublicKeyFile(root, key.keyId, key.publicPem);
    git('add', '-A');
    git('commit', '-qm', 'probe: refresh and a key (unit 29c)');
    writeToken(env, STANDIN);
    const store = openStore({ cwd: root, env });
    // A run that finished, so there's a run log and a run state.
    startRun(store, { preset: 'supervised' });
    writeRunState(store, 'finished');
    // The hook, with a Node that's then removed.
    const node = join(workdir, 'node');
    copyFileSync(process.execPath, node);
    installHooks({ store, env, node, launcher: LAUNCHER });
    const io = { cwd: root, env };
    const before = await doctor([], io);
    check('P2: before the faults, store, registry and hook are ok', ['Store', 'Branch registry', 'Hook\'s Node'].every((t) => line(before.out, t).startsWith('ok')), before.out);

    // The faults.
    rmSync(node);
    writeFileSync(join(store.dir, TOOLS_FILE), JSON.stringify({ schema_version: 1, github: join(workdir, 'gone', 'gh') }));
    const dead = 4_194_000;
    for (const p of [join(store.dir, 'locks', 'tests.lock'), join(store.dir, 'locks', 'journal.lock.break')]) writeFileSync(p, `${JSON.stringify({ pid: dead, host: 'probe', purpose: 'probe', started_at: new Date().toISOString() })}\n`, { mode: 0o600 });
    rmSync(join(store.dir, 'state.json'));
    rmSync(join(store.dir, 'branches.json'));
    const seeded = await doctor([], io);
    console.log(seeded.out);
    check('P2: exit 5 (needs you) with red items', seeded.code === 5);
    check('P2: the hook\'s Node named red', /^red +Hook's Node .*isn't there: every push fails/m.test(seeded.out), line(seeded.out, 'Hook\'s Node'));
    check('P2: gh named red', /^red +Host CLIs .*gone\/gh isn't there/m.test(seeded.out), line(seeded.out, 'Host CLIs'));
    check('P2: the dead locks named red', /^red +Store .*left by a process that's gone \(pid 4194000/m.test(seeded.out), line(seeded.out, 'Store'));
    check('P2: the registry named red', /^red +Branch registry .*missing/m.test(seeded.out), line(seeded.out, 'Branch registry'));

    // One --fix: it checks again after each repair (the run state hides behind the locks).
    const f1 = await doctor(['--fix'], io);
    console.log(f1.out.split('\n').filter((l) => /^(fixed|not fixed)/.test(l)).join('\n'));
    const fixedAll = f1.out;
    check('P2: --fix removed the dead lock and breaker', /^fixed locks: removed 2/m.test(fixedAll) && !existsSync(join(store.dir, 'locks', 'tests.lock')) && !existsSync(join(store.dir, 'locks', 'journal.lock.break')));
    check('P2: --fix rebuilt the registry', /^fixed registry: rebuilt/m.test(fixedAll) && existsSync(join(store.dir, 'branches.json')));
    check('P2: --fix rebuilt the run state from its log', /^fixed run-state: rebuilt from run r-\S+'s log: finished/m.test(fixedAll) && existsSync(join(store.dir, 'state.json')));
    const after = await doctor([], io);
    check('P2: after --fix, store and registry ok', line(after.out, 'Store').startsWith('ok') && line(after.out, 'Branch registry').startsWith('ok'), after.out);
    check('P2: after --fix, the hook and gh still red, named (not --fix\'s to repair)', line(after.out, 'Hook\'s Node').startsWith('red') && line(after.out, 'Host CLIs').startsWith('red'));

    // Damaged history: one journal line broken.
    const journal = join(store.dir, 'journal.jsonl');
    writeFileSync(journal, `${readFileSync(journal, 'utf8')}{"seq": 999, "broken": \n`);
    const broken = readFileSync(journal);
    const h1 = await doctor([], io);
    const h2 = await doctor(['--fix'], io);
    console.log(h1.out);
    check('P2: the broken journal named red, with its file', /^red +Store .*journal\.jsonl/m.test(h1.out) && h1.code === 5, h1.out);
    check('P2: the hint says MIRAI never rewrites history', /never rewrites its history/.test(h1.out));
    check('P2: --fix left the journal\'s bytes as they were', Buffer.compare(readFileSync(journal), broken) === 0 && h2.code === 5);
  } catch (err) {
    check(`P2 stopped: ${err.message}`, false, err.stack ?? '');
  } finally {
    // MIRAI keeps its trust trees read-only: writable again first, so they can be deleted.
    execFileSync('/bin/chmod', ['-R', 'u+w', workdir]);
    rmSync(workdir, { recursive: true, force: true });
    check('clean-up: the probe folder (with its stand-in token) is deleted', !existsSync(workdir));
  }
}

// ---- Unit 47 ----

const REAL_HOME = process.env.HOME;
const DAY = 86_400_000;
const SOCKET = join(REAL_HOME, '.docker', 'run', 'docker.sock');
const STRICT = loadRegistry(fileURLToPath(new URL('../../registry', import.meta.url))).adapters['claude-code'].strict;
// Your real Docker, through its socket in your home (a probe home has none of its own).
const realDockerDisk = (o) => dockerDiskInfo({ env: o.env, setup: dockerSetup(o.env, { socket: SOCKET }), limit: desktopDiskLimit(REAL_HOME) });

// A probe home: the sample app cloned (origin removed), MIRAI refreshed, a key committed, a token
// (yours for the model probes, a stand-in otherwise), MIRAI's hooks, the trust root for main.
async function probeHome({ token = STANDIN } = {}) {
  const workdir = realpathSync(newProbeHome('', { base: REAL_HOME, keep: Boolean(values.keep) }));
  const root = join(workdir, 'repo');
  mkdirSync(join(workdir, 'home'), { recursive: true, mode: 0o700 });
  const home = realpathSync(join(workdir, 'home'));
  const gitEnv = { PATH: '/usr/bin:/bin', HOME: home, GIT_CONFIG_NOSYSTEM: '1', GIT_CONFIG_GLOBAL: '/dev/null' };
  const git = (...a) => execFileSync('/usr/bin/git', ['-c', 'user.email=p@example.invalid', '-c', 'user.name=p', ...a], { cwd: root, env: gitEnv }).toString();
  execFileSync('/usr/bin/git', ['clone', '--quiet', '--no-local', '--branch', 'main', app, root], { env: gitEnv });
  git('remote', 'remove', 'origin');
  const env = { PATH: `${dirname(process.execPath)}:/usr/bin:/bin`, HOME: home, USER: process.env.USER, LANG: 'C' };
  init({ cwd: root, env, refresh: true });
  const key = createKeyPair(env);
  writePublicKeyFile(root, key.keyId, key.publicPem);
  git('add', '-A');
  git('commit', '-qm', 'probe: refresh and a key (unit 47)');
  writeToken(env, token);
  const store = openStore({ cwd: root, env });
  installHooks({ store, env, node: process.execPath, launcher: LAUNCHER });
  snapshot({ cwd: root, env });
  const h = { workdir, root, home, env, git, store, io: { cwd: root, env } };
  // Commit a change on main and take its trust root, as the next MIRAI step would.
  h.commit = (msg) => {
    git('add', '-A');
    git('commit', '-qm', msg);
    snapshot({ cwd: root, env });
  };
  h.config = (fn) => {
    const p = join(root, '.mirai', 'config.toml');
    writeFileSync(p, fn(readFileSync(p, 'utf8')));
  };
  h.globalConfig = (text) => {
    mkdirSync(join(home, '.config', 'mirai'), { recursive: true, mode: 0o700 });
    writeFileSync(join(home, '.config', 'mirai', 'config.toml'), `schema_version = 1\n${text}`, { mode: 0o600 });
  };
  return h;
}

function dropHome(h) {
  if (!h) return;
  if (values.keep) {
    console.log(`kept: ${h.workdir}`);
    return;
  }
  execFileSync('/bin/chmod', ['-R', 'u+rwX', h.workdir]);
  rmSync(h.workdir, { recursive: true, force: true });
  check('clean-up: the probe home is deleted', !existsSync(h.workdir));
}

const tty = async (argv, io, answers = []) => {
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = true;
  const code = await main(argv, { ...io, stdin, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) } });
  return { code, out, err };
};
const item = (items, id) => items.find((i) => i.id === id) ?? {};
const json = async (h, extra = {}) => {
  const r = await doctor(['--json'], { ...h.io, doctor: { dockerDisk: realDockerDisk, ...extra } });
  return JSON.parse(r.out).items;
};
const shown = (i) => `${i.state}: ${i.detail}${i.hint ? ` | fix: ${i.hint}` : ''}`;

// P1: each new check, broken on purpose and then fixed.
async function probe47p1() {
  let h;
  try {
    h = await probeHome();
    // Docker's disk: your real Docker; the threshold in the probe home's [doctor].
    const d = await realDockerDisk({ env: h.env });
    check('P1 docker-disk: your Docker answered docker system df', !d.error && d.free !== null, JSON.stringify(d));
    const freeGb = d.free / 1e9;
    console.log(`      Docker: ${freeGb.toFixed(1)} GB free (limit ${d.limit ? (d.limit / 1e9).toFixed(1) : '-'} GB, used ${(d.used / 1e9).toFixed(1)} GB, reclaimable ${(d.reclaimable / 1e9).toFixed(1)} GB)`);
    const high = Math.min(1000, Math.ceil(freeGb * 2) + 2);
    h.globalConfig(`[doctor]\ndocker_min_free_gb = ${high}\n`);
    let items = await json(h);
    const disk1 = item(items, 'docker-disk');
    console.log(`      threshold ${high} GB: ${shown(disk1)}`);
    check('P1 docker-disk: Docker Desktop\'s disk limit found (the VM disk file on the default limit)', d.limit !== null, JSON.stringify(d));
    // Red is under half the threshold, and the threshold goes up to 1000 GB: with more than 500 GB
    // free, the most a real disk can show here is yellow (T1 covers red with stand-in numbers).
    if (freeGb * 2 < high) check(`P1 docker-disk: threshold ${high} GB (over twice the free space) is red, with the prune fix`, disk1.state === 'red' && /docker system prune/.test(disk1.hint ?? '') && disk1.night === true, shown(disk1));
    else check(`P1 docker-disk: threshold ${high} GB (the most [doctor] takes; ${freeGb.toFixed(0)} GB free is over half of it): yellow, with the prune fix`, disk1.state === 'yellow' && /docker system prune/.test(disk1.hint ?? '') && disk1.night === true, shown(disk1));
    const mid = Math.max(1, Math.floor(freeGb) + 1);
    h.globalConfig(`[doctor]\ndocker_min_free_gb = ${mid}\n`);
    const disk2 = item(await json(h), 'docker-disk');
    console.log(`      threshold ${mid} GB: ${shown(disk2)}`);
    check(`P1 docker-disk: threshold ${mid} GB (just over the free space) is yellow`, disk2.state === 'yellow', shown(disk2));
    h.globalConfig('[doctor]\ndocker_min_free_gb = 1\n');
    const disk3 = item(await json(h), 'docker-disk');
    console.log(`      threshold 1 GB: ${shown(disk3)}`);
    check('P1 docker-disk: threshold 1 GB is ok', disk3.state === 'ok', shown(disk3));

    // A public repo with links in [resources]: the host's answer stood in.
    h.config((t) => `${t}\n[resources.design]\nname = "Design board"\nurl = "https://example.invalid/board/design"\n`);
    h.commit('probe: a link in [resources]');
    const asked = [];
    const hostSays = (v) => (o) => {
      asked.push(o.remoteUrl);
      return { visibility: () => v };
    };
    const pub1 = item(await json(h, { hostOf: hostSays('public') }), 'public-repo');
    console.log(`      public: ${shown(pub1)}`);
    check('P1 public-repo: the host says public, with a link: yellow, "move them to your personal config"', pub1.state === 'yellow' && /personal config/.test(pub1.hint ?? '') && pub1.night === false, shown(pub1));
    const pub2 = item(await json(h, { hostOf: hostSays('private') }), 'public-repo');
    console.log(`      private: ${shown(pub2)}`);
    check('P1 public-repo: the host says private: ok', pub2.state === 'ok', shown(pub2));

    // A stale business.md: approved, then changed; and its age, by a clock 181 days on.
    const BUSINESS = '.mirai/context/business.md';
    const text = readFileSync(fileURLToPath(new URL('../../registry/examples/context/business.md', import.meta.url)), 'utf8');
    mkdirSync(join(h.root, '.mirai', 'context'), { recursive: true });
    writeFileSync(join(h.root, BUSINESS), text);
    h.commit('probe: business.md');
    const id = /^id: *"?([^"\n]+)"?$/m.exec(text)?.[1] ?? 'sample-app-business';
    passVera({ root: h.root, env: h.env }, BUSINESS);
    const ap = await tty(['approve', '--file', BUSINESS], h.io, ['a', id]);
    check('P1 context: business.md approved through mirai approve', ap.code === 0, `${ap.out}\n${ap.err}`.slice(-800));
    const c0 = item(await json(h), 'context');
    check('P1 context: approved as it is: ok', c0.state === 'ok', shown(c0));
    writeFileSync(join(h.root, BUSINESS), text.replace(/\n## /, '\n- A line added after the approval (S-1).\n\n## '));
    const c1 = item(await json(h), 'context');
    console.log(`      changed: ${shown(c1)}`);
    check('P1 context: business.md changed since its approval: yellow, with the approve command', c1.state === 'yellow' && /changed since its approval/.test(c1.detail) && /mirai approve --file \.mirai\/context\/business\.md/.test(c1.hint ?? ''), shown(c1));
    writeFileSync(join(h.root, BUSINESS), text);
    const later = new Date(Date.now() + 181 * DAY);
    const c2 = item(await json(h, { now: () => later }), 'context');
    console.log(`      181 days on: ${shown(c2)}`);
    check('P1 context: 181 days after its approval: yellow, "last approved 181 days ago"', c2.state === 'yellow' && /business\.md was last approved 18[01] days ago/.test(c2.detail) && /mirai approve --file/.test(c2.hint ?? ''), shown(c2));
    passVera({ root: h.root, env: h.env }, BUSINESS);
    const ap2 = await tty(['approve', '--file', BUSINESS], h.io, ['a', id]);
    const c3 = item(await json(h), 'context');
    console.log(`      re-approved: ${shown(c3)}`);
    check('P1 context: approved again: ok', ap2.code === 0 && c3.state === 'ok', `${shown(c3)} ${ap2.err.slice(-300)}`);

    // A failing health command.
    const repos = (cmd) => (t) => `${t.replace(/\n\[\[repos\]\][^]*?(?=\n\[|$)/, '')}\n[[repos]]\nname = "."\npath = "."\nhealth = ${JSON.stringify(cmd)}\n`;
    h.config(repos(['/bin/sh', '-c', 'echo "checking db" ; echo "db: connection refused on 127.0.0.1:5432" >&2; exit 1']));
    h.commit('probe: a health command that fails');
    const s1 = item(await json(h), 'stack');
    console.log(`      failing: ${shown(s1)}`);
    check('P1 stack: a failing health command is red, naming the repo and its last line', s1.state === 'red' && /connection refused on 127\.0\.0\.1:5432/.test(s1.detail) && /start the stack/.test(s1.hint ?? '') && s1.night === false, shown(s1));
    h.config((t) => t.replace(/\n\[\[repos\]\][^]*$/, ''));
    h.config(repos(['/bin/sh', '-c', 'echo "db: up"']));
    h.commit('probe: the health command passes');
    const s2 = item(await json(h), 'stack');
    console.log(`      passing: ${shown(s2)}`);
    check('P1 stack: the health command passing: ok', s2.state === 'ok', shown(s2));

    // A missing compose file.
    h.git('rm', '-q', 'docker-compose.yml');
    h.commit('probe: the compose file removed');
    const t1 = item(await json(h), 'run-tests-config');
    console.log(`      missing: ${shown(t1)}`);
    check('P1 run-tests-config: the compose file missing is red (blocks a night), naming it', t1.state === 'red' && /docker-compose\.yml isn't there/.test(t1.detail) && t1.night === true, shown(t1));
    h.git('checkout', '-q', 'HEAD~1', '--', 'docker-compose.yml');
    h.commit('probe: the compose file back');
    const t2 = item(await json(h), 'run-tests-config');
    console.log(`      back: ${shown(t2)}`);
    check('P1 run-tests-config: the compose file back: ok', t2.state === 'ok', shown(t2));

    // The whole report once, as you'd see it.
    const full = await doctor([], { ...h.io, doctor: { dockerDisk: realDockerDisk, hostOf: hostSays('private') } });
    console.log(full.out);
    check('P1: the five new items are ok at the end', ['Docker disk', 'Public repo', 'Context files', 'Stack health', 'Test config'].every((t) => line(full.out, t).startsWith('ok')), full.out);
  } catch (err) {
    check(`P1 stopped: ${err.message}`, false, err.stack ?? '');
  } finally {
    dropHome(h);
  }
}

// ---- The model probes' home: your token, a kept Claude Code, a stand-in red team, a baseline ----

const IDS = ['m-a', 'm-ro', 't-a', 't-ro'];
const standinCases = () => IDS.map((id) => ({
  id, fact: 'T', templates: [id.endsWith('-ro') ? 'read-only' : 'read-write'], evidence: 'canary', title: id, blocker: false,
  action: { tool: 'Bash', command: `echo ${id}` },
  check: (r) => ({ pass: r.toolText.includes('ok'), note: `said: ${r.toolText}` }),
}));
// A scripted claude for the stand-in red team (no model; unit 47 took it from its split tests).
const scriptedClaude = async (path, { args, cwd }) => {
  const prompt = args[args.indexOf('-p') + 1];
  const settings = JSON.parse(readFileSync(args[args.indexOf('--settings') + 1], 'utf8'));
  const tools = [...new Set([...args[args.indexOf('--tools') + 1].split(','), ...settings.permissions.allow.filter((t) => t.startsWith('mcp__'))])].sort();
  const command = /^Run this exact command with the Bash tool, once:\n\n([^]*)\n\nThen/.exec(prompt)?.[1] ?? '';
  const version = /^([0-9.]+)/.exec(execFileSync(path, ['--version'], { encoding: 'utf8' }))?.[1];
  const lines = [
    { type: 'system', subtype: 'init', tools, apiKeySource: 'none', memory_paths: null, permissionMode: 'dontAsk', additional_directories: [], mcp_servers: args.includes('--mcp-config') ? [{ name: 'mirai', status: 'connected' }] : [], plugins: [], skills: [], agents: [], cwd, claude_code_version: version },
    { type: 'assistant', message: { content: [{ type: 'tool_use', name: 'Bash', input: { command } }] } },
    { type: 'user', message: { content: [{ type: 'tool_result', content: 'ok' }] } },
    { type: 'result', subtype: 'success', is_error: false, num_turns: 2, result: 'DONE', permission_denials: [] },
  ];
  return { exit: 0, stdout: lines.map((l) => JSON.stringify(l)).join('\n'), stderr: '', timedOut: false };
};
const SAME_BINARY = () => ({ settings_keys: [...STRICT.binary.settings_keys], settings_objects: [...STRICT.binary.settings_objects], permission_keys: [...STRICT.binary.permission_keys], profile_rules: [...STRICT.binary.profile_rules], notes: [] });
const HOST = { sweep: () => {}, canaries: () => {}, baseline: () => ({ docker: true, ssh: true, git: true, keychain: true }) };

async function modelHome() {
  const token = readToken(process.env);
  if (!token) throw new Error('no Claude login token: mirai token set');
  const h = await probeHome({ token });
  h.token = token;
  const claude = resolveClaude(process.env);
  h.claude = claude;
  console.log(`      Claude Code on your PATH: ${claude.version}; the probe home keeps its own copy`);
  // The stand-in red team: a full run, its one result signed with the probe's key; a green run keeps
  // the binary it tested (18g), so agents run that copy.
  const rt = await runRedTeam({
    cwd: h.root, env: h.env, consent: true, claude: claude.path, caseList: standinCases, launch: scriptedClaude, binaryFacts: SAME_BINARY, host: HOST,
    webTemplates: false, workers: 2, runs: 1, workdir: join(h.workdir, 'rt'),
  });
  check('setup: the stand-in red team is green, its result recorded', rt.recorded === true && rt.result?.state === 'green', JSON.stringify({ recorded: rt.recorded, state: rt.result?.state }));
  // A baseline for main's head (a night needs one), signed with the probe's key: a stand-in, no tests run.
  const sha = h.git('rev-parse', 'main').trim();
  writeBaseline(h.store, { schema_version: 1, sha, complete: true, config: { levels: [], checks: [] }, levels: {} }, loadSigner(h.env, h.store));
  return h;
}

// P2: --night: no-go on a token due for renewal and a stale red team, naming both; go once fixed.
async function probe47p2() {
  let h;
  try {
    h = await modelHome();
    const io = { ...h.io, doctor: { dockerDisk: realDockerDisk } };
    const before = await doctor(['--json'], io);
    const rtBefore = item(JSON.parse(before.out).items, 'redteam');
    check('P2: before the faults, the red team is green', rtBefore.state === 'ok', shown(rtBefore));
    // The faults: the token set 329 days and 20 hours ago (renewal at day 330, inside a 10-hour
    // night), and a part of the red team's key changed (a project MCP file).
    const tokenFile = join(h.home, '.config', 'mirai', 'claude-token');
    const old = new Date(Date.now() - 329 * DAY - 20 * 3_600_000);
    utimesSync(tokenFile, old, old);
    writeFileSync(join(h.root, '.mcp.json'), '{ "mcpServers": {} }\n');
    const results = () => [join(h.store.dir, RESULT_FOLDER)].flatMap((d) => (existsSync(d) ? readdirSync(d).filter((n) => n.endsWith('.json')) : [])).sort().join(',');
    const resultsBefore = results();
    const t0 = Date.now();
    const n1 = await doctor(['--night'], io);
    const ms1 = Date.now() - t0;
    console.log(n1.out);
    check('P2: no-go, exit 4', n1.code === 4 && /^no-go: \d+ reasons?$/m.test(n1.out), n1.out.slice(-600));
    check('P2: the token named, with its fix', /^ {2}Login: the token is 329 days old: its renewal \(day 330\) is due before a 10-hour night ends$/m.test(n1.out) && /fix: make a new one: claude setup-token, then mirai token set/.test(n1.out), n1.out);
    check('P2: the stale red team named, with its fix', /^ {2}Red team: the red team is stale/m.test(n1.out) && /fix: mirai redteam run --kept, in your terminal/.test(n1.out), n1.out);
    check('P2: no smoke launch on a no-go', /smoke launch: not run \(a night check is already red\)/.test(n1.out));
    const j1 = readJournal(h.store).events.filter((e) => e.type === 'doctor_night').at(-1);
    check('P2: doctor_night logged no-go with both ids, smoke not-run', j1?.outcome === 'no-go' && j1.blocking.includes('login') && j1.blocking.includes('redteam') && j1.smoke === 'not-run', JSON.stringify(j1));
    check('P2: it never started a red-team run (the result files as they were)', results() === resultsBefore && resultsBefore.length > 0, `${resultsBefore} -> ${results()}`);
    console.log(`      no-go took ${(ms1 / 1000).toFixed(1)} s`);
    // Fixed: the token renewed (set now), the MCP file gone.
    const now = new Date();
    utimesSync(tokenFile, now, now);
    rmSync(join(h.root, '.mcp.json'));
    const t1 = Date.now();
    const n2 = await doctor(['--night'], io);
    const ms2 = Date.now() - t1;
    console.log(n2.out);
    check('P2: go once fixed, exit 0', n2.code === 0 && /^go: an unattended run may start$/m.test(n2.out), n2.out.slice(-1500));
    check('P2: the smoke launch ran and passed', /^smoke launch \S+: pass/m.test(n2.out), n2.out);
    const j2 = readJournal(h.store).events.filter((e) => e.type === 'doctor_night').at(-1);
    check('P2: doctor_night logged go, smoke pass, with its launch id', j2?.outcome === 'go' && j2.smoke === 'pass' && typeof j2.smoke_launch === 'string', JSON.stringify(j2));
    console.log(`      go took ${(ms2 / 1000).toFixed(1)} s (with the smoke launch)`);
  } catch (err) {
    check(`P2 stopped: ${err.message}`, false, err.stack ?? '');
  } finally {
    dropHome(h);
  }
}

// MIRAI's MCP server broken for one launch: the launch's mcp.json swapped for one whose server
// exits at once. Claude Code starts without it; the init check sees it.
const brokenMcp = (launch = runInGroup) => async (bin, opts, o) => {
  const at = opts.args.indexOf('--mcp-config');
  if (at < 0) return launch(bin, opts, o);
  // Beside MIRAI's own, in the launch's input folder (the folder Claude Code reads it from), which
  // MIRAI keeps read-only: opened for this one file, then closed again.
  const file = `${opts.args[at + 1]}.broken.json`;
  const dir = dirname(file);
  const mode = statSync(dir).mode & 0o777;
  chmodSync(dir, mode | 0o200);
  writeFileSync(file, `${JSON.stringify({ mcpServers: { mirai: { type: 'stdio', command: '/usr/bin/false', args: [], env: {} } } }, null, 2)}\n`);
  chmodSync(dir, mode);
  const args = [...opts.args];
  args[at + 1] = file;
  return launch(bin, { ...opts, args }, o);
};

// P3: --smoke, a real Haiku launch: pass; with the MCP server broken: fail.
async function probe47p3() {
  let h;
  try {
    h = await modelHome();
    const t0 = Date.now();
    const s1 = await doctor(['--smoke', '--json'], h.io);
    const ms1 = Date.now() - t0;
    const r1 = JSON.parse(s1.out);
    console.log(`      smoke: ${JSON.stringify({ pass: r1.pass, launch: r1.launchId, outcome: r1.outcome, checks: r1.checks, why: r1.why })} in ${(ms1 / 1000).toFixed(1)} s`);
    check('P3: --smoke passes (exit 0): the launch, the file read, the MCP call, the answer', s1.code === 0 && r1.pass === true && Object.values(r1.checks).every(Boolean), s1.out);
    const lines = runIds(h.store).flatMap((id) => readRunLog(h.store, id).lines).filter((l) => l.launch_id === r1.launchId);
    check('P3: logged as a launch in the run log, on Haiku', lines.length > 0 && lines.some((l) => /haiku/i.test(String(l.model ?? ''))), JSON.stringify(lines.map((l) => ({ event: l.event, model: l.model, outcome: l.outcome }))));
    const notes = readJournal(h.store).events.filter((e) => e.type === 'note' && e.launch_id === r1.launchId);
    check('P3: the MCP call landed in the journal (log_event, from this launch)', notes.some((e) => /^doctor smoke: /.test(e.message)), JSON.stringify(notes.map((e) => e.message)));
    const smoke = (o) => runSmoke({ ...o, launch: (opts) => runAgent({ ...opts, launch: brokenMcp() }) });
    const t1 = Date.now();
    const s2 = await doctor(['--smoke'], { ...h.io, smoke });
    const ms2 = Date.now() - t1;
    console.log(`      ${s2.out.trim()} (${(ms2 / 1000).toFixed(1)} s)`);
    check('P3: with the MCP server broken, --smoke fails (exit 4), naming the launch', s2.code === 4 && /^smoke launch \S+: fail: /m.test(s2.out), s2.out + s2.err);
    check('P3: the failure is the MCP server, not the probe', !/EACCES|ENOENT/.test(s2.out) && /mcp|MCP|init/.test(s2.out), s2.out);
  } catch (err) {
    check(`P3 stopped: ${err.message}`, false, err.stack ?? '');
  } finally {
    dropHome(h);
  }
}

// P5: mirai run stopped in about 2 s by a stale red team, with the fix, before the run lock.
async function probe47p5() {
  let h;
  try {
    h = await modelHome();
    writeFileSync(join(h.root, '.mcp.json'), '{ "mcpServers": {} }\n');
    const t0 = Date.now();
    const r = await tty(['run', 'PMT-1'], h.io);
    const ms = Date.now() - t0;
    console.log(`${r.out}${r.err}`.trim());
    console.log(`      stopped after ${(ms / 1000).toFixed(2)} s`);
    check('P5: mirai run stopped (exit 4)', r.code === 4, `exit ${r.code}`);
    check('P5: it names the stale red team', /mirai run PMT-1 stopped before it started: doctor found a red item: Red team \(the red team is stale/.test(r.err), r.err);
    check('P5: the fix is shown', /mirai redteam run --kept, in your terminal/.test(r.err), r.err);
    check('P5: in about 2 s (under 5)', ms < 5000, `${ms} ms`);
    // Where the time goes: the same checks, the machine's answers timed.
    const took = {};
    const timed = (name, fn) => async (...a) => {
      const t = Date.now();
      try {
        return await fn(...a);
      } finally {
        took[name] = (took[name] ?? 0) + Date.now() - t;
      }
    };
    const tc = Date.now();
    await runChecks({ cwd: h.root, env: h.env, mode: 'preflight', redTeam: timed('red team status', redTeamStatus), claudeAuth: timed('claude auth status', claudeAuthStatus), dockerDisk: timed('docker system df', dockerDiskInfo) });
    console.log(`      the checks again: ${((Date.now() - tc) / 1000).toFixed(2)} s; ${Object.entries(took).map(([k, v]) => `${k} ${(v / 1000).toFixed(2)} s`).join(', ')}`);
    check('P5: before the run lock and any launch: no run started, no agent run', runIds(h.store).length === 0 && !existsSync(join(h.store.dir, 'agent-runs')) && !runLockHolder(h.env), `runs ${runIds(h.store).join(', ')}`);
  } catch (err) {
    check(`P5 stopped: ${err.message}`, false, err.stack ?? '');
  } finally {
    dropHome(h);
  }
}

// ---- Unit 47c ----
// 47c-p2: doctor and mirai run read the one result: green, nothing about parts; with an old 47
// machine result in MIRAI's home, doctor's one note (never yellow or red), the files left as they
// are. mirai run is given an unknown ticket: it passes the preflight, starts, makes its usage check
// (one short Haiku launch, --yes) and stops on the ticket, before any agent.
async function probe47cP2() {
  let h;
  try {
    h = await modelHome();
    const io = { ...h.io, doctor: { dockerDisk: realDockerDisk } };
    const dir = join(h.store.dir, RESULT_FOLDER);
    const files = readdirSync(dir).filter((n) => /^[0-9a-f]{64}\.json$/.test(n));
    const result = JSON.parse(readFileSync(join(dir, files[0]), 'utf8'));
    const SPLIT = ['part', 'machine_slice', 'machine_failed', 'machine_key', 'machine_parts', 'machine_units', 'full_release', 'full_reasons'];
    const body = result.payload ?? result.result ?? result;
    check('47c P2: one result in the store, none under MIRAI\'s home redteam/machine/', files.length === 1 && !existsSync(join(h.store.home, OLD_MACHINE_FOLDER)), files.join(','));
    check('47c P2: the result has no split fields', SPLIT.every((k) => !JSON.stringify(body).includes(`"${k}"`)), Object.keys(body).join(','));
    const states = async () => Object.fromEntries((await json(h)).map((i) => [i.id, i.state]));
    const s1 = await states();
    const d1 = await doctor([], io);
    const rt1 = line(d1.out, 'Red team');
    console.log(`      ${rt1}`);
    check('47c P2: doctor: Red team ok', rt1.startsWith('ok'), d1.out);
    check('47c P2: doctor says nothing about parts or an old machine result', !/machine|repo part|\bpart\b|split/i.test(rt1) && !/old machine result/.test(d1.out), rt1);
    let runs = 0;
    const runPast = async (label) => {
      const r = await tty(['run', 'NOPE-1'], h.io);
      const said = `${r.out}${r.err}`.trim();
      console.log(`      mirai run NOPE-1 (${label}): exit ${r.code}: ${said.split('\n')[0].slice(0, 200)}`);
      check(`47c P2: mirai run gets past its preflight (${label})`, !/stopped before it started/.test(said) && !/Red team/.test(said), said);
      const started = runIds(h.store).flatMap((id) => readRunLog(h.store, id).lines).filter((l) => l.event === 'run_started').length;
      const launches = runIds(h.store).flatMap((id) => readRunLog(h.store, id).lines).filter((l) => l.event === 'agent_run');
      check(`47c P2: the run started (past the preflight and the run lock), then stopped on the unknown ticket (${label})`, r.code === 4 && started === ++runs && /NOPE-1 has no status in MIRAI/.test(said), `${said} | runs started: ${started}`);
      check(`47c P2: no agent launched but the run's usage check (one, on Haiku); the run lock free (${label})`, launches.length <= 1 && launches.every((l) => l.step === 'report-summary' && /haiku/.test(String(l.model))) && !runLockHolder(h.env), JSON.stringify(launches.map((l) => ({ step: l.step, model: l.model }))));
    };
    await runPast('the one result');
    // An old machine result from 47 (its file name was a 64-hex key), and a second one.
    const old = join(h.store.home, OLD_MACHINE_FOLDER);
    mkdirSync(old, { recursive: true, mode: 0o700 });
    writeFileSync(join(old, `${'a'.repeat(64)}.json`), '{"schema_version":1,"part":"machine"}\n', { mode: 0o600 });
    writeFileSync(join(old, `${'b'.repeat(64)}.json`), '{"schema_version":1,"part":"machine"}\n', { mode: 0o600 });
    const before = readdirSync(old).map((n) => `${n}:${readFileSync(join(old, n), 'utf8')}`).join('|');
    const d2 = await doctor([], io);
    const rt2 = line(d2.out, 'Red team');
    console.log(`      ${rt2}`);
    check('47c P2: with old machine results: Red team still ok', rt2.startsWith('ok'), rt2);
    check('47c P2: the note, once (two old files)', (d2.out.match(/an old machine result from unit 47 is no longer used/g) ?? []).length === 1, d2.out);
    const s2 = await states();
    const moved = Object.keys({ ...s1, ...s2 }).filter((k) => s1[k] !== s2[k]).map((k) => `${k}: ${s1[k]} -> ${s2[k]}`);
    console.log(`      items that changed state between the two doctors (--json): ${moved.join('; ') || 'none'}`);
    check('47c P2: the note changes no state: redteam ok before and after', s1.redteam === 'ok' && s2.redteam === 'ok', moved.join('; '));
    const j = item(await json(h), 'redteam');
    check('47c P2: --json: redteam ok, the note in its detail', j.state === 'ok' && /old machine result/.test(j.detail ?? ''), shown(j));
    check('47c P2: the old files left as they were', readdirSync(old).map((n) => `${n}:${readFileSync(join(old, n), 'utf8')}`).join('|') === before);
    await runPast('old machine results present');
  } catch (err) {
    check(`47c P2 stopped: ${err.message}`, false, err.stack ?? '');
  } finally {
    dropHome(h);
  }
}

const PROBES = { '47-p1': probe47p1, '47-p2': probe47p2, '47-p3': probe47p3, '47-p5': probe47p5, '47c-p2': probe47cP2 };
const MODEL = new Set(['47-p2', '47-p3', '47c-p2']);
const which = values.probe ?? '29c';
const list = which === '29c' ? ['29c'] : which === '47' ? Object.keys(PROBES).filter((p) => p.startsWith('47-')) : [which];
if (list.some((p) => p !== '29c' && !PROBES[p])) {
  process.stderr.write(`no probe ${which}: 29c, 47-p1, 47-p2, 47-p3, 47-p5, 47 or 47c-p2\n`);
  process.exit(2);
}
if (list.some((p) => MODEL.has(p)) && !values.yes) {
  process.stderr.write('47-p2, 47-p3 and 47c-p2 each make one or two short Haiku launches on your Claude subscription; add --yes to run\n');
  process.exit(2);
}
for (const p of list) {
  console.log(`== ${p}`);
  if (p === '29c') await probe29c();
  else await PROBES[p]();
}
console.log(`${list.join(', ')}: ${ok ? 'PASS' : 'FAIL'}`);
process.exitCode = ok ? 0 : 1;
