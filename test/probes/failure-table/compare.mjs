// compare.mjs --dry-run | --yes | --clean  [--only <names> [--in <results folder>]] [--token-home <probe home>]
//             [--stop 70] [--minutes 150] [--at-once 3]
//
// Does the HLD's "Failure modes" table (hld@v3) close the planning holes of 58j's trials? Every run
// starts from the same frozen, approved PRD in a fresh home; "new" is this branch's last commit,
// "old" is e90f676a. Then the HLDs go, shuffled and without labels, into a folder for the judges.
// The runs and how far each goes: cases.mjs.
//
//   --dry-run        builds every home in a temp folder and goes the whole way with stand-ins: no
//                    agent, no token. Prints each run's command and its expected cost.
//   --only           repeats these runs (names with commas between) in an earlier start's results folder, with
//                    that start's code, and keeps its other runs; the launches of both count together.
//                    --in: which folder; without it the newest
//   --clean          removes the temporary homes of this comparison whose process is gone, and ends (every
//                    start does the same first)
//   --token-home     takes the Claude token of this probe home, instead of the one of whoever starts this
//   --stop           no launch after this many, all runs and every kind (reader tests too) together
//   --minutes        after this long nothing starts, and what still runs is ended
//   --at-once        runs at the same time, 1 to 3: each has its own home, store and locks; no fixed port
//
// A login, usage-limit or set-up fault stops the runs that wait; one run's own failure doesn't.
//
// Results: ~/.mirai-probe-results/failure-table/<stamp>/ (progress.log, runs/, key-<n>.json, summary.json)
// For the judges: ~/.mirai-probe-results/failure-table-judges/<stamp>-<n>/ (PROMPT.md first): the first
// drafts, before Vera. <n> goes up with every start in the same results folder
import { execFileSync, spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

import { CLAUDE, OLD, RUNS } from './cases.mjs';
import { realHome, RESULTS } from '../home.mjs';
import { cleanHomes, dropToken } from './token-file.mjs';

const HERE = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const WT = join(HERE, '..', '..', '..');
// Seen before: 7.4 minutes for reopen-notes' first HLD draft; 5 to 8 launches of the architect, 8 to 11 of
// Vera, 1 to 3 of Tess in a whole planning run; $21 for set 3's 48 launches (58j's blind check).
const EXPECT = { short: { launches: [2, 4], minutes: 12 }, full: { launches: [7, 14], minutes: 30 }, tickets: { launches: [14, 26], minutes: 60 }, usd: 0.44 };

const { values: v } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, yes: { type: 'boolean' }, clean: { type: 'boolean' }, only: { type: 'string' }, in: { type: 'string' }, 'token-home': { type: 'string' }, stop: { type: 'string', default: '70' }, minutes: { type: 'string', default: '150' }, 'at-once': { type: 'string', default: '3' } } });
const dry = Boolean(v['dry-run']);
const [stop, minutes, atOnce] = [v.stop, v.minutes, v['at-once']].map(Number);
for (const base of new Set([realHome(), realpathSync(tmpdir())])) {
  const { removed, kept } = cleanHomes(base);
  for (const h of removed) console.log(`removed: ${h}`);
  for (const h of kept) console.log(`in use, left: ${h}`);
}
if (v.clean) process.exit(0);
if (dry === Boolean(v.yes)) throw new Error('--dry-run, --yes or --clean');
if (![stop, minutes, atOnce].every((n) => Number.isInteger(n) && n > 0) || atOnce > 3) throw new Error('--stop and --minutes are whole numbers, --at-once is 1 to 3');
if (!existsSync(join(process.env.HOME, CLAUDE))) throw new Error(`~/${CLAUDE} isn't there`);
const git = (...a) => execFileSync('/usr/bin/git', ['-C', WT, ...a], { encoding: 'utf8' }).trim();
if (git('status', '--porcelain')) throw new Error('uncommitted changes: the "new" side is the last commit');

const newest = () => {
  const all = join(process.env.HOME, RESULTS, 'failure-table');
  const names = existsSync(all) ? readdirSync(all).filter((n) => existsSync(join(all, n, 'commits.json'))).sort() : [];
  if (!names.length) throw new Error('--only: no earlier start; name its folder with --in');
  return join(all, names.at(-1));
};
if (v.in && !v.only) throw new Error('--in goes with --only');
if (v.only && dry && !v.in) throw new Error('--dry-run --only needs --in');
const root = dry ? realpathSync(mkdtempSync(join(tmpdir(), 'failure-table-'))) : join(process.env.HOME, RESULTS);
const out = v.only ? realpathSync(v.in ?? newest()) : join(root, 'failure-table', new Date().toISOString().replace(/[:.]/g, '-'));
const stamp = basename(out);
const tally = join(out, 'launches'); // one file per launch, the count every run shares
mkdirSync(tally, { recursive: true });
const progress = join(out, 'progress.log');
const say = (l) => { console.log(l); appendFileSync(progress, `${l}\n`); };
const commits = v.only ? JSON.parse(readFileSync(join(out, 'commits.json'), 'utf8')) : { dry, new: git('rev-parse', 'HEAD'), old: git('rev-parse', OLD) };
if (commits.dry !== dry) throw new Error(`${out} is ${commits.dry ? 'a dry run' : 'a real run'}`);
for (const arm of ['new', 'old']) {
  const dir = join(out, `code-${arm}`);
  if (!existsSync(dir)) {
    mkdirSync(dir, { recursive: true });
    execFileSync('/usr/bin/tar', ['-xf', '-', '-C', dir], { input: execFileSync('/usr/bin/git', ['-C', WT, 'archive', commits[arm]], { maxBuffer: 1 << 29 }) });
  }
  cpSync(HERE, join(dir, 'test/probes/failure-table'), { recursive: true });
}
if (!v.only) writeFileSync(join(out, 'commits.json'), `${JSON.stringify(commits, null, 2)}\n`);
const resultOf = (id) => { const f = join(out, 'runs', id, 'result.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; };
const names = v.only ? v.only.split(',').map((n) => n.trim()).filter(Boolean) : RUNS.map((r) => r.id);
for (const n of names) {
  if (!RUNS.some((r) => r.id === n)) throw new Error(`no run ${n}; one of: ${RUNS.map((r) => r.id).join(', ')}`);
  if (resultOf(n)?.complete) throw new Error(`${n} is finished: it is kept`);
}
const TODO = RUNS.filter((r) => names.includes(r.id));
const sum = (f) => TODO.reduce((n, r) => n + f(EXPECT[r.mode]), 0);
const [low, high] = [0, 1].map((i) => sum((e) => e.launches[i]));
const wall = Math.max(Math.ceil(sum((e) => e.minutes) / atOnce), ...TODO.map((r) => EXPECT[r.mode].minutes));
say(`new ${commits.new.slice(0, 8)}, old ${commits.old.slice(0, 8)}; ${TODO.length} runs, ${atOnce} at a time; expected ${low} to ${high} launches, about ${wall} minutes, roughly $${Math.round(low * EXPECT.usd)} to $${Math.round(high * EXPECT.usd)} at list price (an average launch; an HLD's costs more); no launch after ${stop}, nothing after ${minutes} minutes`);
say(`progress: ${progress}`);

const deadline = Date.now() + minutes * 60_000;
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
  const dir = join(out, 'runs', r.id);
  for (let n = 1; existsSync(dir); n += 1) if (!existsSync(`${dir}.failed-${n}`)) renameSync(dir, `${dir}.failed-${n}`);
  const o = { name: r.name, id: r.id, out: dir, mode: r.mode, tally, stop, deadline, dry, ...(v['token-home'] ? { tokenHome: realpathSync(v['token-home']) } : {}) };
  mkdirSync(o.out, { recursive: true });
  const argv = [join(out, `code-${r.arm}`, 'test/probes/failure-table/one.mjs'), JSON.stringify(o)];
  const e = EXPECT[r.mode];
  say(`\n${r.id}: ${e.launches.join(' to ')} launches, about ${e.minutes} minutes\n  node ${argv[0]} '${argv[1]}'`);
  await new Promise((ok) => {
    const p = spawn(process.execPath, argv, { stdio: ['ignore', 'pipe', 'pipe'] });
    for (const s of ['stdout', 'stderr']) p[s].on('data', (d) => { process[s].write(d); appendFileSync(progress, d); });
    children.add(p);
    p.on('close', () => { children.delete(p); ok(); });
  });
  const home = join(o.out, 'home.txt');
  if (existsSync(home)) dropToken(readFileSync(home, 'utf8'));
  // Only what would cost the other runs too stops them: no result at all is a fault of the set-up.
  const result = resultOf(r.id);
  if (!result) halt ??= `${r.id} ended without a result: its set-up`;
  else if (result.fault && !result.complete) halt ??= `${r.id}: ${result.fault}`;
}
const waiting = [...TODO];
await Promise.all(Array.from({ length: atOnce }, async () => {
  while (waiting.length && !halt) await one(waiting.shift());
}));
if (waiting.length) say(`\nnot started (${halt}): ${waiting.map((r) => r.id).join(', ')}`);
const used = readdirSync(tally).length;
const done = RUNS.map((r) => ({ ...resultOf(r.id), arm: r.arm, id: r.id })).filter((d) => d.ran);

// ---- for the judges ---------------------------------------------------------------------------
// The template's version would name the side, so it goes. What the table itself gives away stays.
// A run that ended on a fault is repeated; one that ended for a reason in its text is judged on its draft.
const faulty = (d) => Boolean(d.fault) && !d.complete;
const pool = done.filter((d) => d.first_draft && !faulty(d));
for (let i = pool.length - 1; i > 0; i -= 1) { const j = randomInt(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
const key = {};
let turn = 1;
while (existsSync(join(out, `key-${turn}.json`))) turn += 1;
const judges = join(dirname(dirname(out)), 'failure-table-judges', `${stamp}-${turn}`);
mkdirSync(judges, { recursive: true });
pool.forEach((d, i) => {
  const letter = String.fromCharCode(65 + i);
  key[letter] = d.id;
  const from = join(out, 'runs', d.id, 'first-draft');
  const to = join(judges, letter);
  mkdirSync(join(to, 'decisions'), { recursive: true });
  writeFileSync(join(to, 'hld.md'), readFileSync(join(from, 'hld.md'), 'utf8').replace(/^template: hld@v\d+$/m, 'template: hld'));
  for (const n of readdirSync(join(from, 'decisions'))) cpSync(join(from, 'decisions', n), join(to, 'decisions', n));
  cpSync(join(out, 'runs', d.id, 'prd.md'), join(to, 'prd.md'));
});
cpSync(join(HERE, 'judge.md'), join(judges, 'PROMPT.md'));
writeFileSync(join(out, `key-${turn}.json`), `${JSON.stringify(key, null, 2)}\n`);
// The same models: for every step that ran on both sides, the architect's and Vera's among them.
const models = {};
for (const d of done) for (const l of d.ran) ((models[l.step] ??= { new: [], old: [] })[d.arm]).push(`${l.model}, Claude Code ${l.claude_code}`);
for (const m of Object.values(models)) for (const arm of ['new', 'old']) m[arm] = [...new Set(m[arm])].sort();
const both = Object.values(models).filter((m) => m.new.length && m.old.length);
const same = both.length >= 2 && both.every((m) => JSON.stringify(m.new) === JSON.stringify(m.old));
writeFileSync(join(out, 'summary.json'), `${JSON.stringify({ dry, commits, used, stopped: halt, models, same_models: same, runs: done }, null, 2)}\n`);
say(`\n${used} launches${dry ? ' (stand-ins: no agent ran)' : ''}; ${pool.length} of ${RUNS.length} first drafts for the judges, ${done.filter((d) => d.complete).length} runs complete; ${dry ? '' : `models ${same ? 'the same on both sides' : 'NOT shown to be the same, see summary.json'}`}`);
say(`results: ${out}\nfor the judges: ${judges}`);
const own = done.filter((d) => !d.complete && !faulty(d));
if (own.length) say(`ended for a reason of their own (read it before repeating one): ${own.map((d) => `${d.id} (${d.tickets?.why ?? d.why ?? d.state})`).join('; ')}`);
const again = RUNS.filter((r) => { const d = done.find((x) => x.id === r.id); return !d || faulty(d); }).map((r) => r.id);
if (again.length) say(`to repeat: node ${join(HERE, 'compare.mjs')} ${dry ? '--dry-run' : '--yes'} --only ${again.join(',')} --in ${out}`);
process.exitCode = !again.length && !own.length && (dry || same) ? 0 : 1;
