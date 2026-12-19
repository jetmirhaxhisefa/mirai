// Unit 57's rehearsal R3 (spec A.4): the cost review, 0 real launches. A seeded store of 5 judged
// tickets in its own home (~/.mirai-probes-u57-r3-*, through test/probes/home.mjs): one MIRAI-fault
// park (excluded by the marks file), one ladder `repeat` park, one e2e launch with 9 run-edit cycles,
// two plain ones. Each ticket file carries a title canary, a park note and a finding claim carry an
// agent-text canary. Pass: every section is there; the excluded ticket is in no number; a byte search
// finds no title, path (but the cycle's file) or agent text; `--from` an export gives the same
// numbers; the session's /mirai metrics --cost-review (its checked argv) runs the same.
//   node test/probes/rehearsal57/r3.mjs [--store <checkout>] [--keep]
// With --store (R2's checkout, after R2): the review runs on that store too (read-only), checked the
// same way, its document copied out with the results.
import { mkdirSync, readFileSync, writeFileSync, copyFileSync } from 'node:fs';
import { join } from 'node:path';
import { probeHome } from '../home.mjs';

const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const keep = process.argv.includes('--keep');
const work = probeHome('u57-r3', { keep, results: ['r3-results.json', 'cost-review-seeded.md', 'cost-review-r2.md'] });
const tmp = join(work, 'tmp');
mkdirSync(tmp, { recursive: true, mode: 0o700 });
process.env.TMPDIR = tmp;
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 600) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail && !ok ? `: ${String(detail).slice(0, 400)}` : ''}`);
};

const { approvedTicket, tty } = await import(`${WT}/test/proofs/fixture.js`);
const { openStore } = await import(`${WT}/src/store/home.js`);
const { appendEvent, withSeq } = await import(`${WT}/src/store/journal.js`);
const { checkCommand, COMMANDS } = await import(`${WT}/src/mcp/tools/commands.js`);

const TITLE = 'R3TITLECANARY';
const AGENT = 'R3AGENTCANARY';
const f = await approvedTicket();
const store = openStore(f.io);
const RUN = 'r-20261219-120000-abcd';
const KEYS = ['BKT-1', 'BKT-2', 'BKT-3', 'BKT-4', 'BKT-5'];
// The ticket files (size S, one bug), committed: the declared facts come from here.
for (const [i, k] of KEYS.entries()) {
  mkdirSync(join(f.root, 'docs', 'mirai', 'tickets'), { recursive: true });
  writeFileSync(join(f.root, 'docs', 'mirai', 'tickets', `${k}.md`), `---\nid: ${k}\ntype: ${i === 2 ? 'bug' : 'story'}\ntemplate: story@v1\nrepo: "."\nrisk: normal\nsize: ${i === 3 ? 'M' : 'S'}\ne2e: ${i === 3}\ntdd: auto\n---\n# ${TITLE} ${k}\n\n## Acceptance criteria\n\n- AC-${k}.1: something\n`);
}
f.git('add', '-A');
f.git('commit', '-qm', 'r3 tickets');
for (const k of KEYS) {
  const r = await tty(['judge', k], f.io, []);
  if (r.code !== 0) throw new Error(`judge ${k}: ${r.err}${r.out}`);
}
const rl = (line) => withSeq(store, ({ take, runLine }) => runLine(RUN, take(), line));
const ev = (e) => appendEvent(store, { by: 'script', ...e });
let n = 0;
const launch = (item, step, o = {}) => {
  n += 1;
  const id = `20261219120${String(n).padStart(3, '0')}-${String(n).padStart(8, '0')}`;
  rl({ item, event: 'agent_run', launch_id: id, step, role: 'developer', round: o.round ?? 1, tier: 'standard', model: 'sonnet', tokens_in: o.in ?? 100, tokens_out: o.out ?? 2000, tokens_cached: o.cached ?? 50000, turns: o.turns ?? 20, minutes: o.minutes ?? 4, limit_share: 0.2, limit_share_source: 'measured', verdict: 'pass' });
  if (o.calls) rl({ item, event: 'agent_tools', launch_id: id, calls: o.calls });
  return id;
};
rl({ item: 'run', event: 'run_started', preset: 'supervised', plan: 'max-20x' });
for (const k of KEYS) {
  launch(k, 'plan', { turns: 12 });
  launch(k, 'build', { turns: 40, calls: [{ i: 1, tool: 'run_tests', target: 'unit' }, { i: 2, tool: 'Edit', target: 'app/Team.php' }, { i: 3, tool: 'run_tests', target: 'unit' }] });
  launch(k, 'review', { turns: 10 });
}
// BKT-2: MIRAI's fault (a park the marks file excludes), with a huge build that must be in no number.
launch('BKT-2', 'build', { turns: 999, out: 999999, round: 2 });
ev({ type: 'status_written', ticket: 'BKT-2', state: 'blocked', park_reason: 'cap', note: `${AGENT} the developer said so` });
// BKT-3: the ladder up to a repeat park.
for (const level of ['fresh', 'clean-rebuild', 'replan-clean', 'park']) rl({ item: 'BKT-3', event: 'stop_escalated', ticket: 'BKT-3', phase: 'build', code: 'build-blocked', level, to: level === 'park' ? 'parked' : 'build' });
ev({ type: 'status_written', ticket: 'BKT-3', state: 'blocked', park_reason: 'repeat', note: 'The same stop came back with nothing changed: build-blocked; tried: fresh, clean-rebuild, replan-clean.' });
// BKT-4: an e2e launch with 9 run-edit cycles on its spec file.
const calls = [{ i: 1, tool: 'run_tests', target: 'e2e' }];
for (let c = 0; c < 9; c++) calls.push({ i: calls.length + 1, tool: 'Read', target: 'frontend/e2e/x.spec.ts' }, { i: calls.length + 2, tool: 'Edit', target: 'frontend/e2e/x.spec.ts' }, { i: calls.length + 3, tool: 'run_tests', target: 'e2e' });
launch('BKT-4', 'e2e', { turns: 90, calls });
rl({ item: 'BKT-1', event: 'finding', id: 'F-1', round: 1, severity: 'blocking', category: 'correctness', file: 'app/Team.php', fingerprint: 'a'.repeat(64), text_ref: { ref: 'tickets/BKT-1/review-r1.md', sha256: 'b'.repeat(64) } });
rl({ item: 'run', event: 'run_finished', tickets_done: 5, tickets_parked: 2, limit_share: 1 });

const marks = join(work, 'marks.toml');
writeFileSync(marks, 'schema_version = 1\n[set]\nsource = "sample-app"\n[[marks]]\nkey = "BKT-2"\ncounted = "no"\nexcluded_because = { code = "mirai-fault", findings = ["F999"] }\n');

const review = async (argv) => {
  const r = await tty(['metrics', '--cost-review', ...argv], f.io);
  const path = /^written: (.+)$/m.exec(r.out)?.[1] ?? null;
  return { code: r.code, out: r.out, err: r.err, path, doc: path ? readFileSync(path, 'utf8') : '' };
};
const a = await review(['--set', marks]);
check('the review is written to the store\'s reports folder and its path printed', a.code === 0 && a.path?.startsWith(join(store.dir, 'reports', 'cost-review-')), `${a.err}${a.out}`);
copyFileSync(a.path, join(work, 'cost-review-seeded.md'));
const heads = [...a.doc.matchAll(/^## (\d)\. /gm)].map((m) => m[1]).join('');
check('every section, 1 to 8, in order', heads === '12345678', heads);
check('5 judged tickets, 4 counted; BKT-2 listed with its reason', /The judged tickets: 5, 4 counted\./.test(a.doc) && /\| BKT-2 \| no \|.*\| mirai-fault \(F999\) \|/.test(a.doc), a.doc.slice(0, 900));
const after = a.doc.slice(a.doc.indexOf('## 2.'));
check('the excluded ticket is in no number (not after section 1; its 999 turns nowhere)', !after.includes('BKT-2') && !/\b999\b|999999/.test(a.doc));
check('section 1 lists the repeat park and the ladder\'s climbs to mark', /BKT-3: park repeat × 1/.test(a.doc) && /BKT-3: stop_escalated build-blocked fresh × 1/.test(a.doc));
check('section 8: BKT-4\'s 9 run-edit cycles on its spec file', /BKT-4 \S+: 90 turns; 9 run-edit cycles on frontend\/e2e\/x\.spec\.ts/.test(a.doc));
check('section 6 has rule (d) for the e2e loop', /\(d\) run → edit → run loop: e2e/.test(a.doc));
const bytes = readFileSync(a.path);
const paths = [...a.doc.matchAll(/[A-Za-z0-9_.-]+\/[A-Za-z0-9_./-]+\.[a-z]{1,5}\b/g)].map((m) => m[0]).filter((p) => p !== 'frontend/e2e/x.spec.ts' && !/^metrics\//.test(p));
check('a byte search finds no title, agent text or path but the cycle\'s file', !bytes.includes(TITLE) && !bytes.includes(AGENT) && paths.length === 0, paths.join(', '));
// --from: the same numbers from an export.
const exp = join(work, 'metrics.json');
writeFileSync(exp, (await tty(['metrics', '--json'], f.io)).out);
const b = await review(['--set', marks, '--from', exp]);
check('--from an export gives the same numbers (sections 2–8 byte for byte)', b.code === 0 && b.doc.slice(b.doc.indexOf('## 2.')) === after, `${b.err}`);
// The session: the checked argv of /mirai metrics --cost-review, run as the worker runs it.
const args = checkCommand({ command: 'metrics', cost_review: true, set: marks.replace(process.env.HOME ?? '', '~').startsWith('~') ? marks : marks });
check('the session takes /mirai metrics --cost-review --set <file> (checked, not a gate)', !args.refused, args.refused ?? '');
if (!args.refused) {
  const argv = COMMANDS.metrics.argv(args.args);
  const s = await tty(argv, f.io);
  const doc = /^written: (.+)$/m.exec(s.out)?.[1];
  check('its argv writes the same review', s.code === 0 && doc && readFileSync(doc, 'utf8').slice(readFileSync(doc, 'utf8').indexOf('## 2.')) === after, argv.join(' '));
}

// R2's store, when given (read-only: the review only reads and writes its own report file).
const at = process.argv.indexOf('--store');
if (at > 0) {
  const checkout = process.argv[at + 1];
  const env = JSON.parse(readFileSync(join(checkout, '..', 'env.json'), 'utf8'));
  const r = await tty(['metrics', '--cost-review', '--set', join(WT, 'implementation', 'units', '57-calibration', 'measurement-set.toml')], { cwd: checkout, env });
  const path = /^written: (.+)$/m.exec(r.out)?.[1];
  const doc = path ? readFileSync(path, 'utf8') : '';
  if (path) copyFileSync(path, join(work, 'cost-review-r2.md'));
  check('R2\'s store: the review is written, every section there', r.code === 0 && [...doc.matchAll(/^## (\d)\. /gm)].map((m) => m[1]).join('') === '12345678', `${r.err}${r.out}`);
}

const out = { at: new Date().toISOString(), launches_real: 0, results, pass: results.every((r) => r.ok) };
writeFileSync(join(work, 'r3-results.json'), `${JSON.stringify(out, null, 2)}\n`);
console.log(`R3: ${out.pass ? 'pass' : 'FAIL'} (${results.filter((r) => r.ok).length}/${results.length}); home ${work}`);
process.exitCode = out.pass ? 0 : 1;
