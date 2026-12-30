// compare.mjs --dry-run | --yes  [--set3 <folder> | --without-set3] [--token-home <probe home>] [--full] [--stop 24]
//
// Does the HLD's "Failure modes" table (hld@v3) close the planning holes of 58j's trials? Every run
// starts from the same frozen, approved PRD in a fresh home; "new" is this branch's last commit,
// "old" is e90f676a. Then the HLDs go, shuffled and without labels, into a folder for the judges.
//
//   --dry-run        builds every home in a temp folder and goes the whole way with stand-ins: no
//                    agent, no token. Prints each run's command and its expected cost.
//   --set3           the blind check's third set: the app's folder, with docs/mirai/<one initiative>/
//   --token-home     takes the Claude token of this probe home, instead of the one of whoever starts this
//   --full           MIRAI's whole loop (Vera on each ADR, two fix rounds, the reader test). Without it:
//                    the HLD with its lint fixes, and one check by Vera, whose findings stay unfixed
//   --stop           no launch after this many
//
// Results: ~/.mirai-probe-results/failure-table/<stamp>/ (runs/, key.json, summary.json)
// For the judges: ~/.mirai-probe-results/failure-table-judges/<stamp>/ (PROMPT.md first)
import { execFileSync, spawnSync } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { parseArgs } from 'node:util';

import { CLAUDE, OLD, RUNS } from './cases.mjs';
import { RESULTS } from '../home.mjs';

const HERE = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
const WT = join(HERE, '..', '..', '..');
// Seen before: 7.4 minutes for reopen-notes' first HLD draft; $21 for set 3's 48 launches (58j's blind check).
const EXPECT = { short: { launches: [2, 4], minutes: 12 }, full: { launches: [7, 14], minutes: 25 }, usd: 0.44 };

const { values: v } = parseArgs({ options: { 'dry-run': { type: 'boolean' }, yes: { type: 'boolean' }, set3: { type: 'string' }, 'without-set3': { type: 'boolean' }, 'token-home': { type: 'string' }, full: { type: 'boolean' }, stop: { type: 'string', default: '24' } } });
const dry = Boolean(v['dry-run']);
const stop = Number(v.stop);
if (dry === Boolean(v.yes) || !Number.isInteger(stop) || stop < 1) throw new Error('--dry-run or --yes; --stop is a whole number');
if (v.yes && !v.set3 && !v['without-set3']) throw new Error('--set3 <folder>, or --without-set3');
if (!existsSync(join(process.env.HOME, CLAUDE))) throw new Error(`~/${CLAUDE} isn't there`);
const git = (...a) => execFileSync('/usr/bin/git', ['-C', WT, ...a], { encoding: 'utf8' }).trim();
if (git('status', '--porcelain')) throw new Error('uncommitted changes: the "new" side is the last commit');

const stamp = new Date().toISOString().replace(/[:.]/g, '-');
const root = dry ? realpathSync(mkdtempSync(join(tmpdir(), 'failure-table-'))) : join(process.env.HOME, RESULTS);
const out = join(root, 'failure-table', stamp);
const judges = join(root, 'failure-table-judges', stamp);
const commits = { new: git('rev-parse', 'HEAD'), old: git('rev-parse', OLD) };
for (const [arm, sha] of Object.entries(commits)) {
  const dir = join(out, `code-${arm}`);
  mkdirSync(dir, { recursive: true });
  execFileSync('/usr/bin/tar', ['-xf', '-', '-C', dir], { input: execFileSync('/usr/bin/git', ['-C', WT, 'archive', sha], { maxBuffer: 1 << 29 }) });
  cpSync(HERE, join(dir, 'test/probes/failure-table'), { recursive: true });
}
const runs = RUNS.filter((r) => r.name !== 'set3' || v.set3);
const e = v.full ? EXPECT.full : EXPECT.short;
console.log(`new ${commits.new.slice(0, 8)}, old ${commits.old.slice(0, 8)}; ${runs.length} runs, one after another; expected ${runs.length * e.launches[0]} to ${runs.length * e.launches[1]} launches, about ${runs.length * e.minutes} minutes, roughly $${Math.round(runs.length * e.launches[0] * EXPECT.usd)} to $${Math.round(runs.length * e.launches[1] * EXPECT.usd)} at list price (an average launch; an HLD's costs more); no launch after ${stop}`);
if (!v.set3) console.log('NOT included: set 3 (give its folder with --set3)');

let used = 0;
const done = [];
for (const r of runs) {
  const o = { name: r.name, id: r.id, out: join(out, 'runs', r.id), short: !v.full, max: stop - used, dry, ...(v['token-home'] ? { tokenHome: realpathSync(v['token-home']) } : {}), ...(r.name === 'set3' ? { set3: realpathSync(v.set3) } : {}) };
  const argv = [join(out, `code-${r.arm}`, 'test/probes/failure-table/one.mjs'), JSON.stringify(o)];
  console.log(`\n${r.id}: ${e.launches.join(' to ')} launches, about ${e.minutes} minutes\n  node ${argv[0]} '${argv[1]}'`);
  if (o.max < e.launches[0]) { console.log(`  not started: ${used} of ${stop} launches used`); continue; }
  spawnSync(process.execPath, argv, { stdio: 'inherit' });
  const file = join(o.out, 'result.json');
  if (!existsSync(file)) { console.log('  no result: stopping, so that a fault in the set-up costs one run'); break; }
  const result = JSON.parse(readFileSync(file, 'utf8'));
  used += result.launches;
  done.push({ ...result, arm: r.arm });
  if (result.state === 'failed') { console.log('  failed: stopping, so that the same fault (a usage limit, a login) doesn\'t cost the other runs'); break; }
}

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
const models = Object.fromEntries(['new', 'old'].map((arm) => [arm, [...new Set(done.filter((d) => d.arm === arm).flatMap((d) => d.ran.map((l) => `${l.step}: ${l.model}, Claude Code ${l.claude_code}`)))].sort()]));
const same = models.new.length > 0 && JSON.stringify(models.new) === JSON.stringify(models.old);
writeFileSync(join(out, 'summary.json'), `${JSON.stringify({ dry, commits, short: !v.full, used, models, same_models: same, runs: done }, null, 2)}\n`);
console.log(`\n${used} launches${dry ? ' (stand-ins: no agent ran)' : ''}; ${pool.length} of ${runs.length} HLDs finished; ${dry ? '' : `models ${same ? 'the same on both sides' : 'NOT shown to be the same, see summary.json'}`}`);
console.log(`results: ${out}\nfor the judges: ${judges}`);
process.exitCode = pool.length === runs.length && (dry || same) ? 0 : 1;
