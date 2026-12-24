// verify-results.mjs <work> [file…]: checks every identifier in the rehearsal's result files against
// its source, and recomputes the counts from the store (coordinator, 2026-12-24: nothing copied from
// a message). Default files: the unit's test-results.md, the probe's results/plan-reads.md, and the
// rehearsal's rows of the pilot findings. Read-only: git, the probe store, `gh pr view`.
//   commit hashes (7–40 hex)  → a commit in the MIRAI checkout or the sample app's clone (probe repo)
//   run ids r-YYYYMMDD-HHMMSS-xxxx → a run log in the probe store
//   request ids q-…            → a request record in the probe store, or the session's log
//   seq N (and N–M)            → a journal or run-log line with that seq
//   PR #N                      → a pull request of the sample app (gh)
// Then the counts: landed tickets, agent launches, human decisions per ticket, from the store.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const WT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const work = process.argv[2];
if (!work) throw new Error('usage: verify-results.mjs <work> [file…]');
const storeRoot = join(work, 'home', 'Library', 'Application Support', 'mirai');
const repoDir = readdirSync(storeRoot).find((d) => d.startsWith('mirai-sample-app-'));
const store = join(storeRoot, repoDir, 'store');
const probeRepo = join(work, 'repo');
const files = process.argv.length > 3 ? process.argv.slice(3) : [
  join(WT, 'implementation', 'units', '58i-autonomy', 'test-results.md'),
  join(work, 'results', 'plan-reads.md'),
  join(WT, 'implementation', 'units', '30-pilot', 'findings.md'),
];

const git = (cwd, args) => spawnSync('/usr/bin/git', args, { cwd, encoding: 'utf8' });
const isCommit = (h) => [WT, probeRepo].some((cwd) => git(cwd, ['cat-file', '-e', `${h}^{commit}`]).status === 0);

// Every seq in the journal and the run logs.
const seqs = new Set();
const lines = (f) => readFileSync(f, 'utf8').split('\n').filter(Boolean).map((l) => { try { return JSON.parse(l); } catch { return null; } }).filter(Boolean);
const journal = lines(join(store, 'journal.jsonl'));
for (const e of journal) seqs.add(e.seq);
const runIds = readdirSync(join(store, 'runs')).filter((f) => f.endsWith('.jsonl')).map((f) => f.slice(0, -6));
const runLines = runIds.flatMap((id) => lines(join(store, 'runs', `${id}.jsonl`)));
for (const e of runLines) seqs.add(e.seq);
const requests = new Set(existsSync(join(store, 'agent-requests')) ? readdirSync(join(store, 'agent-requests')).map((f) => f.replace(/\.[a-z]+$/, '')) : []);
// Request records are pruned; the session's own log (the harness's) keeps every request id it saw.
for (const f of existsSync(join(work, 'log')) ? readdirSync(join(work, 'log')).filter((n) => n.endsWith('.txt')) : []) {
  for (const m of readFileSync(join(work, 'log', f), 'utf8').matchAll(/\bq-\d{14}-[0-9a-f]{8}\b/g)) requests.add(m[0]);
}

const prCache = new Map();
const prExists = (n) => {
  if (!prCache.has(n)) prCache.set(n, spawnSync('gh', ['pr', 'view', String(n), '-R', 'jetmirhaxhisefa/mirai-sample-app', '--json', 'number'], { encoding: 'utf8' }).status === 0);
  return prCache.get(n);
};

let bad = 0;
for (const file of files) {
  if (!existsSync(file)) { console.log(`MISSING FILE ${file}`); bad++; continue; }
  let text = readFileSync(file, 'utf8');
  // Only the rehearsal's rows of the findings file (F270 on).
  if (file.endsWith('findings.md')) text = text.split('\n').filter((l) => { const m = /^\| F(\d+) \|/.exec(l); return m && Number(m[1]) >= 270; }).join('\n');
  const problems = [];
  const checked = { commits: 0, runs: 0, requests: 0, seqs: 0, prs: 0 };
  // Commit hashes: 7–40 hex with a digit and a letter, not part of a longer hex run (sha256 values), not a launch id.
  for (const m of text.matchAll(/(?<![0-9a-f\-:])([0-9a-f]{7,40})(?![0-9a-f])/g)) {
    const h = m[1];
    if (!/[a-f]/.test(h) || !/[0-9]/.test(h)) continue;
    checked.commits++;
    if (!isCommit(h)) problems.push(`commit ${h}: not found`);
  }
  for (const m of text.matchAll(/\br-\d{8}-\d{6}-[0-9a-f]{4}\b/g)) { checked.runs++; if (!runIds.includes(m[0])) problems.push(`run ${m[0]}: no run log`); }
  for (const m of text.matchAll(/\bq-\d{14}-[0-9a-f]{8}\b/g)) { checked.requests++; if (!requests.has(m[0])) problems.push(`request ${m[0]}: no record`); }
  for (const m of text.matchAll(/\bseqs? (\d{1,5})(?:\s*[–-]\s*(\d{1,5}))?/g)) {
    for (const n of [m[1], m[2]].filter(Boolean).map(Number)) { checked.seqs++; if (!seqs.has(n)) problems.push(`seq ${n}: not in the journal or a run log`); }
  }
  for (const m of text.matchAll(/\bPR #(\d+)/g)) { checked.prs++; if (!prExists(Number(m[1]))) problems.push(`PR #${m[1]}: not a sample-app PR`); }
  // No code linter exists in this repo (no `lint` script; CI has none), so a claim that a lint
  // passed, other than MIRAI's own plan or ticket lint, is wrong.
  for (const m of text.matchAll(/\b(?<!(?:plan|ticket|context|interview|testability|docs) )lint(?:s|ed)? (?:passed|passes|green|ok|clean)\b|[+,] ?lint\b(?! (?:problem|error|rule|check))/gi)) problems.push(`a lint claim "${m[0]}": no lint exists in this repo`);
  bad += problems.length;
  console.log(`${file.replace(`${WT}/`, '')}: ${JSON.stringify(checked)}, ${problems.length ? `${problems.length} problem(s)` : 'all found'}`);
  for (const p of [...new Set(problems)]) console.log(`  ${p}`);
}

// The counts, from the store.
const landed = journal.filter((e) => e.type === 'landed').map((e) => e.ticket);
const launches = runLines.filter((e) => e.event === 'agent_run').length;
const human = journal.filter((e) => e.by === 'human' && ['park_ruling', 'approval'].includes(e.type));
const perTicket = {};
for (const e of human) {
  const t = e.ticket ?? e.item;
  const k = e.type === 'approval' ? `${e.kind}-${e.decision}` : `ruling-${e.park_reason}-${e.choice}`;
  (perTicket[t] ??= {})[k] = ((perTicket[t] ??= {})[k] ?? 0) + 1;
}
console.log(`\ncounts from the store (${new Date().toISOString()}):`);
console.log(`  landed: ${landed.length} (${[...new Set(landed)].join(', ')})`);
console.log(`  agent launches (agent_run lines): ${launches}; runs: ${runIds.length}`);
console.log('  your decisions per ticket (park rulings; plan approvals and rejections; ticket approvals excluded):');
for (const [t, ks] of Object.entries(perTicket).sort()) {
  const shown = Object.entries(ks).filter(([k]) => !k.startsWith('ticket-') && !k.startsWith('context-'));
  if (shown.length) console.log(`    ${t}: ${shown.map(([k, n]) => `${k} ×${n}`).join(', ')}`);
}
console.log(bad ? `\n${bad} identifier problem(s)` : '\nevery identifier found');
process.exitCode = bad ? 1 : 0;
