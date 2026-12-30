// compare.mjs --dry-run | --yes  [--token-home <probe home>] [--stop 70] [--minutes 150] [--at-once 3]
//
// Does the HLD's "Failure modes" table (hld@v3) close the planning holes of 58j's trials? Every run
// starts from the same frozen, approved PRD in a fresh home; "new" is this branch's last commit,
// "old" is e90f676a. Then the HLDs go, shuffled and without labels, into a folder for the judges.
// The runs and how far each goes: cases.mjs.
//
//   --dry-run        builds every home in a temp folder and goes the whole way with stand-ins: no
//                    agent, no token. Prints each run's command and its expected cost.
//   --token-home     takes the Claude token of this probe home, instead of the one of whoever starts this
//   --stop           no launch after this many, all runs and every kind (reader tests too) together
//   --minutes        after this long nothing starts, and what still runs is ended
//   --at-once        runs at the same time, 1 to 3: each has its own home, store and locks; no fixed port
//
// Results: ~/.mirai-probe-results/failure-table/<stamp>/ (runs/, key.json, summary.json)
// For the judges: ~/.mirai-probe-results/failure-table-judges/<stamp>/ (PROMPT.md first)
import { execFileSync, spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { CLAUDE, OLD, RUNS } from './cases.mjs';
import { RESULTS } from '../home.mjs';
import { dropToken } from './token-file.mjs';

const HERE = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const WT = join(HERE, '..', '..', '..');
// Seen before: 7.4 minutes for reopen-notes' first HLD draft; 5 to 8 launches of the architect, 8 to 11 of
// Vera, 1 to 3 of Tess in a whole planning run; $21 for set 3's 48 launches (58j's blind check).
const EXPECT = { short: { launches: [2, 4], minutes: 12 }, full: { launches: [7, 14], minutes: 30 }, tickets: { launches: [14, 26], minutes: 60 }, usd: 0.44 };

const { values: v } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, yes: { type: 'boolean' }, 'token-home': { type: 'string' }, stop: { type: 'string', default: '70' }, minutes: { type: 'string', default: '150' }, 'at-once': { type: 'string', default: '3' } } });
const dry = Boolean(v['dry-run']);
const [stop, minutes, atOnce] = [v.stop, v.minutes, v['at-once']].map(Number);
if (dry === Boolean(v.yes)) throw new Error('--dry-run or --yes');
if (![stop, minutes, atOnce].every((n) => Number.isInteger(n) && n > 0) || atOnce > 3) throw new Error('--stop and --minutes are whole numbers, --at-once is 1 to 3');
if (!existsSync(join(process.env.HOME, CLAUDE))) throw new Error(`~/${CLAUDE} isn't there`);
const git = (...a) => execFileSync('/usr/bin/git', ['-C', WT, ...a], { encoding: 'utf8' }).trim();
if (git('status', '--porcelain')) throw new Error('uncommitted changes: the "new" side is the last commit');

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const root = dry ? realpathSync(mkdtempSync(join(tmpdir(), 'failure-table-'))) : join(process.env.HOME, RESULTS);
const out = join(root, 'failure-table', stamp);
const judges = join(root, 'failure-table-judges', stamp);
const tally = join(out, 'launches'); // one file per launch, the count every run shares
mkdirSync(tally, { recursive: true });
const commits = { new: git('rev-parse', 'HEAD'), old: git('rev-parse', OLD) };
for (const [arm, sha] of Object.entries(commits)) {
  const dir = join(out, `code-${arm}`);
  mkdirSync(dir, { recursive: true });
  execFileSync('/usr/bin/tar', ['-xf', '-', '-C', dir], { input: execFileSync('/usr/bin/git', ['-C', WT, 'archive', sha], { maxBuffer: 1 << 29 }) });
  cpSync(HERE, join(dir, 'test/probes/failure-table'), { recursive: true });
}
const sum = (f) => RUNS.reduce((n, r) => n + f(EXPECT[r.mode]), 0);
const [low, high] = [0, 1].map((i) => sum((e) => e.launches[i]));
const wall = Math.max(Math.ceil(sum((e) => e.minutes) / atOnce), ...RUNS.map((r) => EXPECT[r.mode].minutes));
console.log(`new ${commits.new.slice(0, 8)}, old ${commits.old.slice(0, 8)}; ${RUNS.length} runs, ${atOnce} at a time; expected ${low} to ${high} launches, about ${wall} minutes, roughly $${Math.round(low * EXPECT.usd)} to $${Math.round(high * EXPECT.usd)} at list price (an average launch; an HLD's costs more); no launch after ${stop}, nothing after ${minutes} minutes`);

const deadline = Date.now() + minutes * 60_000;
const done = [];
const children = new Set();
let halt = null;
const end = (why) => {
  halt ??= why;
  for (const p of children) p.kill('SIGTERM');
};
for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => end(s));
// Each run ends its own agent at the deadline; this is for one that hangs.
setTimeout(() => end('time is up'), minutes * 60_000 + 120_000).unref();

async function one(r) {
  const o = { name: r.name, id: r.id, out: join(out, 'runs', r.id), mode: r.mode, tally, stop, deadline, dry, ...(v['token-home'] ? { tokenHome: realpathSync(v['token-home']) } : {}) };
  mkdirSync(o.out, { recursive: true });
  const argv = [join(out, `code-${r.arm}`, 'test/probes/failure-table/one.mjs'), JSON.stringify(o)];
  const e = EXPECT[r.mode];
  console.log(`\n${r.id}: ${e.launches.join(' to ')} launches, about ${e.minutes} minutes\n  node ${argv[0]} '${argv[1]}'`);
  await new Promise((ok) => {
    const p = spawn(process.execPath, argv, { stdio: 'inherit' });
    children.add(p);
    p.on('close', () => { children.delete(p); ok(); });
  });
  const home = join(o.out, 'home.txt');
  if (existsSync(home)) dropToken(readFileSync(home, 'utf8'));
  const file = join(o.out, 'result.json');
  const result = existsSync(file) ? JSON.parse(readFileSync(file, 'utf8')) : null;
  if (result) done.push({ ...result, arm: r.arm });
  // A fault in the set-up, a usage limit or a login would cost the other runs too. A pause wouldn't.
  if (!result || (!result.finished && result.state === 'failed')) halt ??= `${r.id} failed`;
}
const waiting = [...RUNS];
await Promise.all(Array.from({ length: atOnce }, async () => {
  while (waiting.length && !halt) await one(waiting.shift());
}));
if (waiting.length) console.log(`\nnot started (${halt}): ${waiting.map((r) => r.id).join(', ')}`);
const used = readdirSync(tally).length;

// ---- for the judges ---------------------------------------------------------------------------
// The template's version would name the side, so it goes. What the table itself gives away stays.
const pool = done.filter((d) => d.finished);
for (let i = pool.length - 1; i > 0; i -= 1) { const j = randomInt(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
const key = {};
mkdirSync(judges, { recursive: true });
pool.forEach((d, i) => {
  const letter = String.fromCharCode(65 + i);
  key[letter] = d.id;
  const from = join(out, 'runs', d.id);
  const to = join(judges, letter);
  mkdirSync(join(to, 'decisions'), { recursive: true });
  writeFileSync(join(to, 'hld.md'), readFileSync(join(from, 'hld.md'), 'utf8').replace(/^template: hld@v\d+$/m, 'template: hld'));
  for (const n of readdirSync(join(from, 'decisions'))) cpSync(join(from, 'decisions', n), join(to, 'decisions', n));
  cpSync(join(from, 'prd.md'), join(to, 'prd.md'));
});
cpSync(join(HERE, 'judge.md'), join(judges, 'PROMPT.md'));
writeFileSync(join(out, 'key.json'), `${JSON.stringify(key, null, 2)}\n`);
// The same models: for every step that ran on both sides, the architect's and Vera's among them.
const models = {};
for (const d of done) for (const l of d.ran) ((models[l.step] ??= { new: [], old: [] })[d.arm]).push(`${l.model}, Claude Code ${l.claude_code}`);
for (const m of Object.values(models)) for (const arm of ['new', 'old']) m[arm] = [...new Set(m[arm])].sort();
const both = Object.values(models).filter((m) => m.new.length && m.old.length);
const same = both.length >= 2 && both.every((m) => JSON.stringify(m.new) === JSON.stringify(m.old));
writeFileSync(join(out, 'summary.json'), `${JSON.stringify({ dry, commits, used, stopped: halt, models, same_models: same, runs: done }, null, 2)}\n`);
console.log(`\n${used} launches${dry ? ' (stand-ins: no agent ran)' : ''}; ${pool.length} of ${RUNS.length} HLDs finished; ${dry ? '' : `models ${same ? 'the same on both sides' : 'NOT shown to be the same, see summary.json'}`}`);
console.log(`results: ${out}\nfor the judges: ${judges}`);
process.exitCode = pool.length === RUNS.length && (dry || same) ? 0 : 1;
