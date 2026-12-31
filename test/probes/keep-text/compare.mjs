// compare.mjs --dry-run | --yes | --clean  --token-home <probe home>  [--only <runs> [--in <results folder>]]
//             [--stop 24] [--minutes 60] [--at-once 3]
//
// Does the sentence "keep what a person typed, tell a failure where they then are" change what the
// developer plans where no document answers? Only the plan step of four tickets, each as it was when
// MIRAI planned it in a trial, old text (OLD in cases.mjs) against new (this branch's last commit),
// twice each: 16 launches, and one more for a plan MIRAI's lint sends back. The rebuild: one.mjs.
//
//   --dry-run        goes the whole way with the trial's own plans as stand-ins: no agent, no token
//   --only, --in     repeats these runs (commas between) in an earlier start's folder, with its code
//   --clean          removes this comparison's temporary homes whose process is gone, and ends
//   --token-home     the Claude token of this probe home
//   --stop, --minutes, --at-once   no launch after so many in all; the end after so long; 1 to 3 runs at once
//
// Results: ~/.mirai-probe-results/keep-text/<stamp>/ (progress.log, runs/, key.json, summary.json)
// For the judges: ~/.mirai-probe-results/keep-text-judges/ (PROMPT.md first), without the sides.
import { execFileSync, spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, renameSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, dirname, join } from 'node:path';
import { parseArgs } from 'node:util';

import { CASES, CLAUDE, OLD, RUNS } from './cases.mjs';
import { realHome, RESULTS } from '../home.mjs';
import { cleanHomes, dropToken } from './token-file.mjs';

const HERE = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const WT = join(HERE, '..', '..', '..');
// The four plans of the trials: 1.6 to 7 minutes and $0.42 to $1.26 a launch.
const EXPECT = { launches: [1, 2], minutes: 7, usd: 1 };

const { values: v } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, yes: { type: 'boolean' }, clean: { type: 'boolean' }, only: { type: 'string' }, in: { type: 'string' }, 'token-home': { type: 'string' }, stop: { type: 'string', default: '24' }, minutes: { type: 'string', default: '60' }, 'at-once': { type: 'string', default: '3' } } });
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
if (!dry && !v['token-home']) throw new Error('--yes needs --token-home');
if (!existsSync(join(process.env.HOME, CLAUDE))) throw new Error(`~/${CLAUDE} isn't there`);
const git = (...a) => execFileSync('/usr/bin/git', ['-C', WT, ...a], { encoding: 'utf8' }).trim();
if (git('status', '--porcelain')) throw new Error('uncommitted changes: the "new" side is the last commit');

const newest = () => {
  const all = join(process.env.HOME, RESULTS, 'keep-text');
  const names = existsSync(all) ? readdirSync(all).filter((n) => existsSync(join(all, n, 'commits.json'))).sort() : [];
  if (!names.length) throw new Error('--only: no earlier start; name its folder with --in');
  return join(all, names.at(-1));
};
if (v.in && !v.only) throw new Error('--in goes with --only');
if (v.only && dry && !v.in) throw new Error('--dry-run --only needs --in');
const root = dry ? realpathSync(mkdtempSync(join(tmpdir(), 'keep-text-'))) : join(process.env.HOME, RESULTS);
const out = v.only ? realpathSync(v.in ?? newest()) : join(root, 'keep-text', new Date().toISOString().replace(/[:.]/g, '-'));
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
  cpSync(HERE, join(dir, 'test/probes/keep-text'), { recursive: true });
}
if (!v.only) writeFileSync(join(out, 'commits.json'), `${JSON.stringify(commits, null, 2)}\n`);
const resultOf = (id) => { const f = join(out, 'runs', id, 'result.json'); return existsSync(f) ? JSON.parse(readFileSync(f, 'utf8')) : null; };
const names = v.only ? v.only.split(',').map((n) => n.trim()).filter(Boolean) : RUNS.map((r) => r.id);
for (const n of names) {
  if (!RUNS.some((r) => r.id === n)) throw new Error(`no run ${n}; one of: ${RUNS.map((r) => r.id).join(', ')}`);
  if (resultOf(n)?.complete) throw new Error(`${n} is finished: it is kept`);
}
const TODO = RUNS.filter((r) => names.includes(r.id));
const sum = (f) => TODO.length * f(EXPECT);
const [low, high] = [0, 1].map((i) => sum((e) => e.launches[i]));
const wall = Math.ceil(sum((e) => e.minutes) / atOnce);
say(`new ${commits.new.slice(0, 8)}, old ${commits.old.slice(0, 8)}; ${TODO.length} runs, ${atOnce} at a time; expected ${low} to ${high} launches, about ${wall} minutes, roughly $${Math.round(low * EXPECT.usd)} to $${Math.round(high * EXPECT.usd)} at list price; no launch after ${stop}, nothing after ${minutes} minutes`);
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
  const o = { id: r.id, ticket: r.ticket, out: dir, tally, stop, deadline, dry, ...(v['token-home'] ? { tokenHome: realpathSync(v['token-home']) } : {}) };
  mkdirSync(o.out, { recursive: true });
  const argv = [join(out, `code-${r.arm}`, 'test/probes/keep-text/one.mjs'), JSON.stringify(o)];
  const e = EXPECT;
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
// One folder per plan, by letter, and the documents of its ticket once. Refused plans go in too.
const pool = done.filter((d) => d.complete);
for (let i = pool.length - 1; i > 0; i -= 1) { const j = randomInt(i + 1); [pool[i], pool[j]] = [pool[j], pool[i]]; }
const key = {};
const judges = join(dirname(dirname(out)), 'keep-text-judges');
if (existsSync(judges)) renameSync(judges, join(out, `judges-before-${Date.now()}`));
mkdirSync(judges, { recursive: true });
const list = [];
pool.forEach((d, i) => {
  const letter = String.fromCharCode(65 + i);
  key[letter] = d.id;
  list.push(`- ${letter}: ${d.ticket}`);
  const run = join(out, 'runs', d.id);
  mkdirSync(join(judges, letter));
  cpSync(join(run, 'plan.md'), join(judges, letter, 'plan.md'));
  const { decisions, questions } = JSON.parse(readFileSync(join(run, `answer-${d.launches}.json`), 'utf8'));
  writeFileSync(join(judges, letter, 'decisions.json'), `${JSON.stringify({ ticket: d.ticket, decisions: decisions ?? [], questions: questions ?? [] }, null, 2)}\n`);
  if (!existsSync(join(judges, 'documents', d.ticket))) cpSync(join(run, 'documents'), join(judges, 'documents', d.ticket), { recursive: true });
});
writeFileSync(join(judges, 'PROMPT.md'), readFileSync(join(HERE, 'judge.md'), 'utf8').replace('<!-- plans -->', list.join('\n')));
writeFileSync(join(out, 'key.json'), `${JSON.stringify(key, null, 2)}\n`);
// The same model per ticket on both sides.
const models = {};
for (const d of done) for (const l of d.ran) ((models[d.ticket] ??= { new: [], old: [] })[d.arm]).push(`${l.model}, Claude Code ${l.claude_code}`);
for (const m of Object.values(models)) for (const arm of ['new', 'old']) m[arm] = [...new Set(m[arm])].sort();
const both = Object.values(models).filter((m) => m.new.length && m.old.length);
const same = both.length === Object.keys(CASES).length && both.every((m) => JSON.stringify(m.new) === JSON.stringify(m.old));
const avg = (l) => (l.length ? Math.round(l.reduce((n, x) => n + x, 0) / l.length) : null);
const words = Object.fromEntries(Object.keys(CASES).map((t) => [t, Object.fromEntries(['old', 'new'].map((arm) => [arm, avg(pool.filter((d) => d.ticket === t && d.arm === arm).map((d) => d.words))]))]));
const cost = done.flatMap((d) => d.ran).reduce((n, l) => n + (l.cost_usd ?? 0), 0);
writeFileSync(join(out, 'summary.json'), `${JSON.stringify({ dry, commits, used, cost_usd: cost, stopped: halt, models, same_models: same, words, runs: done }, null, 2)}\n`);
say(`\n${used} launches${dry ? ' (stand-ins: no agent ran)' : `, $${cost.toFixed(2)} at list price`}; ${pool.length} of ${RUNS.length} plans for the judges; ${dry ? '' : `models ${same ? 'the same on both sides' : 'NOT shown to be the same, see summary.json'}`}`);
for (const d of done) say(`${d.id}: ${d.outcome}, ${d.words} words, ${d.launches} launches, ${d.questions.length} questions, waits for the owner: ${d.waits_for_owner.join(', ') || 'nothing'}`);
say(`words, average: ${JSON.stringify(words)}`);
say(`results: ${out}\nfor the judges: ${judges}\nkey: ${join(out, 'key.json')}`);
const again = RUNS.filter((r) => !done.find((d) => d.id === r.id)?.complete).map((r) => r.id);
if (again.length) say(`to repeat: node ${join(HERE, 'compare.mjs')} ${dry ? '--dry-run' : `--yes --token-home ${v['token-home']}`} --only ${again.join(',')} --in ${out}`);
process.exitCode = !again.length && (dry || same) ? 0 : 1;
