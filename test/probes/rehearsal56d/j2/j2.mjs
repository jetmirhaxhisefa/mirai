// J2 (unit 56d, spec A.11): j2.mjs <work> [<ticket>]. The forced escalation, stand-ins only (prep.mjs
// here: a stand-in claude, a fake `gh` over a bare repo, a dummy token): no Claude usage.
//
// A stand-in Kai blocks SAMPLE-D's (SAMPLE-190's) build the same way, run after run. Supervised, you
// (the pty) run `mirai run SAMPLE-190` after every stop and approve the plan only when the run waits
// at gate-plan, as the stop line says; nothing else. The first try (2026-12-18) showed a level that
// changes the branch head (the clean rebuild commits the red test again) makes the next stop a first
// sighting: the ladder goes on at the next `mirai run`, so the number of runs isn't fixed.
// Pass: the levels logged as stop_escalated, in order: fresh, clean-rebuild, replan-clean, park; the
// re-plan waits at gate-plan; the park is reason repeat with its note and "yours: mirai unpark …";
// after `mirai unpark --retry` (your line) the ladder starts again; and (J3) no unexplained
// phase_disagree line. Writes <work>/j2-results.json.
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WT, check, probe } from './lib.mjs';

const T = process.argv[3] ?? 'SAMPLE-190';
const p = probe(process.argv[2]);
const results = [];
const DRY = { R56_DRY: '1' };
const { openStore } = await import(`${WT}/src/store/home.js`);
const { readTicketStatus } = await import(`${WT}/src/store/tickets.js`);
const store = () => openStore({ cwd: p.root, env: p.env });
const status = () => readTicketStatus(store(), T)?.status ?? null;
const runLines = () => {
  const dir = join(store().dir, 'runs');
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort().flatMap((f) => readFileSync(join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))) : [];
};
const levels = () => runLines().filter((l) => l.event === 'stop_escalated' && l.ticket === T).sort((a, b) => String(a.ts).localeCompare(String(b.ts))).map((l) => l.level);
const disagreements = () => runLines().filter((l) => l.event === 'phase_disagree');
const run = (label) => p.mirai(label, ['run', T], [], DRY);
const approvePlan = (label) => p.mirai(label, ['approve', T, '--plan'], ['\\[[a-zA-Z/]+\\] ?$=>a', `type ${T} to confirm: ?$=>${T}`], DRY);
const tail = (r, n = 6) => r.tail.split('\n').filter(Boolean).slice(-n).join(' / ');
const waitsAtPlan = (r) => new RegExp(`Next: in your terminal: mirai approve ${T} --plan`).test(r.text);

if (!status()) p.seed('j2');
// The same wall, every time: the green half says blocked and changes nothing.
p.answer(`${T}.green.sh`, '');
p.answer(`${T}.green.json`, p.result({ status: 'blocked', summary: `stand-in: ${T} stops at the same wall`, blocked_reason: 'stand-in (56d J2): the same wall', blocked_kind: 'other' }));

const runs = [];
let replanGate = false;
let firstStop = null;
for (let i = 1; i <= 14; i++) {
  const r = run(`j2-run-${i}`);
  const at = { run: i, code: r.code, levels: levels(), state: status()?.state ?? null, park: status()?.park_reason ?? null, line: (/^\s*(MIRAI's: .*|yours: .*)$/m.exec(r.text) ?? [])[1] ?? null, gate: waitsAtPlan(r) };
  runs.push(at);
  console.log(`run ${i}: exit ${r.code}; levels ${at.levels.join(', ') || '-'}; ${at.gate ? 'waits at gate-plan' : at.line ?? tail(r, 3)}`);
  if (!Number.isInteger(r.code) || r.code === 1) check(results, `run ${i}: mirai run exits with its stop's code`, false, tail(r));
  if (firstStop === null && /build-blocked|blocked/.test(r.text) && at.line) firstStop = at;
  if (at.park === 'repeat') break;
  if (at.gate) {
    if (at.levels.at(-1) === 'replan-clean') replanGate = true;
    check(results, `run ${i}: the plan approved in the pty (it waited at gate-plan)`, approvePlan(`j2-approve-${i}`).code === 0);
  }
}
check(results, 'J2: every mirai run exited with a whole exit code (not 1, "returned no exit code")', runs.every((r) => Number.isInteger(r.code) && r.code !== 1), runs.map((r) => r.code).join(' '));
check(results, 'J2: the first blocked build is a stop whose line names the fresh try, no level yet', firstStop && /MIRAI's: it tries a fresh try/.test(firstStop.line) && firstStop.levels.length === 0, JSON.stringify(firstStop));
check(results, 'J2: the levels in order: fresh, clean-rebuild, replan-clean, park (each a stop_escalated line)', JSON.stringify(levels()) === JSON.stringify(['fresh', 'clean-rebuild', 'replan-clean', 'park']), levels().join(', '));
check(results, 'J2: the re-plan waited at gate-plan (supervised)', replanGate);
check(results, 'J2: the ticket\'s one re-plan is used', status()?.replans === 1, JSON.stringify(status()));
check(results, 'J2: parked, reason repeat', status()?.park_reason === 'repeat' && status()?.state === 'blocked', JSON.stringify(status()));
check(results, 'J2: the park\'s line names the unpark', /^yours: mirai unpark \S+ --retry/.test(runs.at(-1)?.line ?? ''), runs.at(-1)?.line ?? '');
check(results, 'J2: the park\'s note names the stop and the levels tried', /build-blocked; tried: fresh, clean-rebuild, replan-clean/.test(status()?.note ?? ''), status()?.note ?? '');

const u = p.mirai('j2-unpark', ['unpark', T, '--retry', '--note', '56d J2: the ladder starts again'], [`type ${T} to confirm: ?$=>${T}`, '\\[y/N\\] ?$=>y'], DRY);
check(results, 'mirai unpark --retry', u.code === 0, tail(u));
const before = levels().length;
let after = null;
for (let i = 1; i <= 3 && !after; i++) {
  const r = run(`j2-after-unpark-${i}`);
  if (waitsAtPlan(r)) approvePlan(`j2-after-unpark-approve-${i}`);
  else after = r;
}
check(results, 'J2: after your unpark the ladder starts again (a stop naming the fresh try, no new level)', after && /MIRAI's: it tries a fresh try/.test(after.text) && levels().length === before, `${after ? tail(after) : 'no stop'}; levels ${levels().join(', ')}`);

// A known difference carries `known` (its KNOWN_DIFFERENCES row's finding); any other is unexplained.
const unexplained = disagreements().filter((d) => !d.known);
check(results, 'J3 (J2\'s part): no unexplained phase_disagree line', unexplained.length === 0, `${disagreements().length} in all; unexplained: ${JSON.stringify(unexplained).slice(0, 600)}`);

const out = { at: new Date().toISOString(), ticket: T, runs, levels: levels(), phase_disagree: disagreements(), results, pass: results.every((r) => r.ok) };
writeFileSync(join(p.work, `j2-results-${T}.json`), `${JSON.stringify(out, null, 2)}\n`);
console.log(`J2: ${out.pass ? 'pass' : 'FAIL'} (${results.filter((r) => r.ok).length}/${results.length})`);
process.exitCode = out.pass ? 0 : 1;
