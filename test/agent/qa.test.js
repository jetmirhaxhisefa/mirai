import { describeTicket } from '../../src/ship/describe.js';
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { behaviourAcs } from '../../src/agent/inputs.js';
import { createHash, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { buildRecordPath } from '../../src/agent/build.js';
import { fixFrom, runFix } from '../../src/agent/fix.js';
import { PACKAGE_ROOT } from '../../src/install/init.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { runJudge } from '../../src/agent/dispute.js';
import { withRun } from '../../src/agent/run.js';
import { acceptedFindings, acceptFinding, readDisputes, runReview } from '../../src/agent/review.js';
import { startRun } from '../../src/store/run.js';
import { acTextsOf, inconclusiveWhy, latestQa, launchEvidence, qaFindings, qaReportView, qaNext, qaOutcome, qaPath, qaPrompt, qaRecords, QA_SCHEMA, runQa, startApp, uiNamesOf } from '../../src/agent/qa.js';
import { qaPassOf } from '../../src/agent/qa-records.js';
import { checkQaVerdict, namesUi, surfaceFits } from '../../src/findings/verdicts.js';
import { collectInbox } from '../../src/inbox/collect.js';
import { listText } from '../../src/cli/commands/inbox.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { beforeLaunch, readLoop, settleLaunch } from '../../src/loop/guard.js';
import { qaSummary, qaSummaryText } from '../../src/reports/qa-summary.js';
import { nextStep } from '../../src/run/drive.js';
import { showData, showText } from '../../src/run/show.js';
import { branchKeys } from '../../src/sign/keys.js';
import { openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { readTicketStatus } from '../../src/store/tickets.js';
import { runTest } from '../../src/tests/run.js';
import { traceTicket } from '../../src/trace/ticket.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { CONFIG, done, passed, passing, tty, watch } from '../proofs/fixture.js';
import { realpathSync } from 'node:fs';
import { tempDir } from '../tests/run-fixture.js';
import { fakeDocker, installed, resolvedApp } from '../tests/run-fixture.js';
import { needsTest } from '../helpers/needs.js';
import { causeAfter } from '../helpers/new-plan-cause.js';

// Unit 50: Ivy's QA step. No model: Ivy's launches are a stand-in that leaves the test runs her
// run_tests calls would (their result.json in the store, with her launch's id), then returns a
// verdict; the app's start check is a stand-in test run, or MIRAI's real executor with a fake docker.

// A stand-in claude answering each launch with the next of `results`, after `before[n]` (shell) in
// the project; it keeps each launch's arguments and the input files it was given (as review.test.js's).
const INIT = '{"type":"system","subtype":"init","permissionMode":"dontAsk"}';
function claudeWith(results, before = []) {
  const dir = realpathSync(tempDir('claude'));
  results.forEach((r, i) => {
    writeFileSync(join(dir, `r${i}.json`), `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 3, usage: { input_tokens: 5, output_tokens: 6 }, result: 'done', structured_output: r })}\n`);
    writeFileSync(join(dir, `b${i}.sh`), `${before[i] ?? ':'}\n`);
  });
  writeFileSync(join(dir, 'n'), '0');
  const path = join(dir, 'claude');
  writeFileSync(path, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "2.1.316 (Claude Code)"; exit 0; fi
n=$(cat ${dir}/n); echo $((n+1)) > ${dir}/n
for a in "$@"; do printf '%s\\n' "$a"; done > ${dir}/args$n
inputs=$(sed -n '/^--add-dir$/{n;p;}' ${dir}/args$n | head -1)
for f in findings.json qa.json index.json; do [ -f "$inputs/$f" ] && cp "$inputs/$f" ${dir}/$n-$f; done
. ${dir}/b$n.sh
echo '${INIT}'
prev=; for a in "$@"; do if [ "$prev" = "--add-dir" ]; then for f in "$a"/*; do [ -f "$f" ] && printf '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t","name":"Read","input":{"file_path":"%s"}}]}}\\n' "$f"; done; fi; prev=$a; done
cat ${dir}/r$n.json
`, { mode: 0o755 });
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : null);
  return { path, args: (n) => readFileSync(join(dir, `args${n}`), 'utf8').split('\n'), input: (n, name) => read(`${n}-${name}`), launches: () => Number(readFileSync(join(dir, 'n'), 'utf8')) };
}

const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

const QA_CONFIG = `${CONFIG}\n[[testing.levels]]\nname = "qa-explore"\ncommand = ["node"]\nservice = "app"\nrun = "oneoff"\nscript = true\n\n[[testing.levels]]\nname = "qa-schedule-run"\ncommand = ["php", "artisan", "schedule:run"]\nservice = "app"\nrun = "oneoff"\nqa_command = true\npurpose = "the scheduler, once"\n`;
const png = (n) => Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(56, n)]);
const up = async () => ({ outcome: 'pass', id: 't-start' });

// One test run of a launch, as MIRAI's executor leaves it: { id }.
let seq = 0;
function writeRun(store, launchId, { name, outcome = 'pass', shots = [], test: testId = null, tail = 'ok\n' }) {
  seq += 1;
  const id = `t-20261130-${String(100000 + seq).slice(-6)}-${randomBytes(3).toString('hex')}`;
  const dir = join(store.dir, 'tests', id);
  mkdirSync(join(dir, 'out'), { recursive: true });
  const screenshots = shots.map((path, i) => {
    const bytes = png(i + 1);
    writeFileSync(join(dir, 'out', path), bytes);
    return { path, size: bytes.length, sha256: createHash('sha256').update(bytes).digest('hex') };
  });
  writeFileSync(join(dir, 'result.json'), `${JSON.stringify({ schema_version: 1, id, name, kind: 'level', launch_id: launchId, outcome, output: { tail, truncated: false }, ...(screenshots.length ? { screenshots } : {}), ...(testId ? { test: testId } : {}) })}\n`);
  return id;
}

// Ivy, stood in: each launch runs `steps[i](store, launchId)`, which leaves her runs and returns her verdict.
function ivy(store, steps) {
  const calls = [];
  const launch = async (o) => {
    const i = calls.length;
    calls.push(o);
    const launchId = `20261130120${String(i).padStart(3, '0')}-${randomBytes(4).toString('hex')}`;
    return { outcome: 'ok', launchId, structured: steps[i](store, launchId), line: { turns: 4, minutes: 2 }, refundable: false };
  };
  return { launch, calls };
}
// The usual evidence: a screenshot for AC-PMT-31.2 (a screen) and the feature level's run for AC-PMT-31.1.
const evidence = (store, launchId) => {
  const shot = writeRun(store, launchId, { name: 'qa-explore', shots: ['AC-PMT-31.2-1.png'] });
  const level = writeRun(store, launchId, { name: 'feature' });
  return { shot: `${shot}/AC-PMT-31.2-1.png`, run: shot, level };
};
const passVerdict = (store, id) => {
  const e = evidence(store, id);
  return { verdict: 'pass', acs: [{ ac: 'AC-PMT-31.1', surface: 'internal', result: 'pass', evidence: [{ kind: 'test', ref: e.level }] }, { ac: 'AC-PMT-31.2', surface: 'screen', result: 'pass', evidence: [{ kind: 'screenshot', ref: e.shot }] }], issues: [] };
};
const failVerdict = (store, id) => {
  const e = evidence(store, id);
  return {
    verdict: 'fail',
    acs: [{ ac: 'AC-PMT-31.1', surface: 'internal', result: 'pass', evidence: [{ kind: 'test', ref: e.level }] }, { ac: 'AC-PMT-31.2', surface: 'screen', result: 'fail', evidence: [{ kind: 'screenshot', ref: e.shot }] }],
    issues: [{ id: 'I1', title: 'The old slug gives a 404', category: 'functional', severity: 'high', ac: 'AC-PMT-31.2', description: 'Opening the old slug after a rename shows a 404.', steps: ['Rename Platform to Platform Core', 'Open /teams/platform'], evidence: [{ kind: 'screenshot', ref: e.shot }] }],
  };
};
const qa = (f, o = {}) => runQa({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), nextToken: mintLaunchToken, testRun: up, ...o });
const ctx = (f) => {
  const trust = snapshot(f.io);
  return { store: f.store, ticket: 'PMT-31', trust, config: trustedConfig(trust), keys: branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv) };
};
const state = (f) => readTicketStatus(f.store, 'PMT-31').status;
const qaRuns = (f) => readJournal(f.store).events.filter((e) => e.type === 'qa_run');

// ---- T1: the verdict ------------------------------------------------------------------------

const V = (acs, extra = {}) => JSON.stringify({ verdict: 'pass', acs, issues: [], ...extra });
const codes = (r) => (r.ok ? [] : r.problems.map((p) => `${p.path} ${p.code}`));

test('50 T1: the verdict, version 2: surface and result per criterion; inconclusive needs a cause and a proposal; a pass with an inconclusive criterion is refused', () => {
  assert.equal(QA_SCHEMA.properties.acs.items.required.join(','), 'ac,surface,result,evidence');
  assert.ok(checkQaVerdict(V([{ ac: 'AC-X.1', surface: 'screen', result: 'pass', evidence: [{ kind: 'screenshot', ref: 't-1/a.png' }] }])).ok);
  // not-run is gone: inconclusive is the word now.
  assert.deepEqual(codes(checkQaVerdict(V([{ ac: 'AC-X.1', surface: 'screen', result: 'not-run', evidence: [] }]))), ['/acs/0/result enum']);
  assert.deepEqual(codes(checkQaVerdict(V([{ ac: 'AC-X.1', result: 'pass', evidence: [{ kind: 'test', ref: 't-1' }] }]))), ['/acs/0/surface required']);
  const inc = (o) => JSON.stringify({ verdict: 'inconclusive', acs: [{ ac: 'AC-X.1', surface: 'internal', result: 'inconclusive', evidence: [], ...o }], issues: [] });
  assert.ok(checkQaVerdict(inc({ cause: 'needs-command', proposal: '[[testing.levels]]\nname = "qa-import"\nqa_command = true' })).ok, 'a proposal may be config lines');
  assert.deepEqual(codes(checkQaVerdict(inc({ proposal: 'x' }))), ['/acs/0/cause required']);
  assert.deepEqual(codes(checkQaVerdict(inc({ cause: 'unclear-ac' }))), ['/acs/0/proposal required']);
  assert.deepEqual(codes(checkQaVerdict(inc({ cause: 'because', proposal: 'x' }))), ['/acs/0/cause enum']);
  assert.deepEqual(codes(checkQaVerdict(V([{ ac: 'AC-X.1', surface: 'internal', result: 'pass', cause: 'unclear-ac', evidence: [{ kind: 'test', ref: 't-1' }] }]))), ['/acs/0/cause invalid']);
  // A pass with an inconclusive criterion; an inconclusive verdict with a failure; one with none.
  assert.ok(codes(checkQaVerdict(V([{ ac: 'AC-X.1', surface: 'internal', result: 'inconclusive', cause: 'unclear-ac', proposal: 'x', evidence: [] }]))).includes('/acs/0/result pass-with-failure'));
  assert.ok(codes(checkQaVerdict(JSON.stringify({ verdict: 'inconclusive', acs: [{ ac: 'AC-X.1', surface: 'internal', result: 'fail', evidence: [] }], issues: [] }))).includes('/verdict inconclusive-with-failure'));
  assert.ok(codes(checkQaVerdict(JSON.stringify({ verdict: 'inconclusive', acs: [{ ac: 'AC-X.1', surface: 'internal', result: 'pass', evidence: [{ kind: 'test', ref: 't-1' }] }], issues: [] }))).includes('/verdict inconclusive-without-cause'));
  // A blocked run's criteria are inconclusive with no cause of their own.
  assert.ok(checkQaVerdict(JSON.stringify({ verdict: 'blocked', blocked_reason: 'the app stopped answering', acs: [{ ac: 'AC-X.1', surface: 'screen', result: 'inconclusive', evidence: [] }], issues: [] })).ok);
});

test('50 T1: evidence not returned to this launch, evidence of the wrong kind, a wrong-surface proof and J-1\'s rule are each refused', async () => {
  // The real executor (a fake docker) leaves the runs; MIRAI reads them back by the launch's id.
  const r = installed({ config: QA_CONFIG });
  const f = fakeDocker({ resolved: resolvedApp(), outFiles: { 'AC-1-1.png': png(1) } });
  const shot = await runTest({ cwd: r.root, env: r.env, name: 'qa-explore', script: 'console.log(1)', by: 'agent', launchId: '20261130120000-aaaaaaaa', docker: f.docker });
  const cmd = await runTest({ cwd: r.root, env: r.env, name: 'qa-schedule-run', by: 'agent', launchId: '20261130120000-aaaaaaaa', docker: fakeDocker({ resolved: resolvedApp() }).docker });
  const unit = await runTest({ cwd: r.root, env: r.env, name: 'unit', by: 'agent', launchId: '20261130120000-aaaaaaaa', docker: fakeDocker({ resolved: resolvedApp() }).docker });
  const other = await runTest({ cwd: r.root, env: r.env, name: 'unit', by: 'agent', launchId: '20261130120000-bbbbbbbb', docker: fakeDocker({ resolved: resolvedApp() }).docker });
  const store = openStore({ cwd: r.root, env: r.env });
  const ev = launchEvidence(store, trustedConfig(snapshot({ cwd: r.root, env: r.env })), '20261130120000-aaaaaaaa');
  assert.deepEqual(Object.keys(ev).sort(), [shot.id, `${shot.id}/AC-1-1.png`, cmd.id, unit.id].sort(), 'only this launch\'s runs');
  assert.deepEqual([ev[shot.id].via, ev[cmd.id].via, ev[unit.id].via], ['script', 'command', 'level']);
  const opts = { evidenceRefs: Object.keys(ev), evidence: ev };
  const one = (a) => codes(checkQaVerdict(V([{ ac: 'AC-X.1', result: 'pass', ...a }]), opts));
  assert.deepEqual(one({ surface: 'screen', evidence: [{ kind: 'screenshot', ref: `${shot.id}/AC-1-1.png` }] }), []);
  assert.deepEqual(one({ surface: 'endpoint', evidence: [{ kind: 'output', ref: shot.id }] }), []);
  assert.deepEqual(one({ surface: 'internal', evidence: [{ kind: 'output', ref: cmd.id }] }), []);
  assert.deepEqual(one({ surface: 'internal', evidence: [{ kind: 'test', ref: unit.id }] }), []);
  // Not this launch's.
  assert.deepEqual(one({ surface: 'internal', evidence: [{ kind: 'test', ref: other.id }] }), ['/acs/0/evidence/0/ref unknown-evidence', '/acs/0/evidence wrong-surface']);
  // The wrong kind for the run it names.
  assert.ok(one({ surface: 'screen', evidence: [{ kind: 'screenshot', ref: unit.id }] }).includes('/acs/0/evidence/0/kind wrong-kind'));
  // A screen criterion "proved" by a unit test; an endpoint by a QA command's output; internal by a screenshot.
  assert.deepEqual(one({ surface: 'screen', evidence: [{ kind: 'test', ref: unit.id }] }), ['/acs/0/evidence wrong-surface']);
  assert.deepEqual(one({ surface: 'endpoint', evidence: [{ kind: 'output', ref: cmd.id }] }), ['/acs/0/evidence wrong-surface']);
  assert.deepEqual(one({ surface: 'internal', evidence: [{ kind: 'screenshot', ref: `${shot.id}/AC-1-1.png` }] }), ['/acs/0/evidence wrong-surface']);
  // Without MIRAI's run facts, the kinds alone decide.
  assert.equal(surfaceFits('screen', [{ kind: 'test', ref: 't' }]), false);
  assert.equal(surfaceFits('internal', [{ kind: 'output', ref: 't' }]), true);
  // J-1: a criterion naming a route, a screen or a data-testid of the feature map is never internal.
  const map = '---\napp: x\n---\n# Feature map\n\n## Screens\n\n| Screen | Route | Handles | Purpose |\n|---|---|---|---|\n| Team settings | `/teams/{team}/settings` | `button "Rename"`, `data-testid="rename-form"` | Renames a team. |\n| Home | `/` | `heading "Home"` | The start. |\n';
  const ui = uiNamesOf(map);
  assert.deepEqual(ui.sort(), ['/teams/{team}/settings', 'home', 'rename-form', 'team settings']);
  assert.equal(namesUi('Opening /teams/platform/settings shows the new name', ui), true);
  assert.equal(namesUi('the reminder job sends one email per day', ui), false);
  const texts = { 'AC-X.1': 'the Team settings page shows the new slug', 'AC-X.2': 'the nightly job archives old teams' };
  const j1 = (ac) => codes(checkQaVerdict(V([{ ac, surface: 'internal', result: 'pass', evidence: [{ kind: 'test', ref: unit.id }] }]), { ...opts, acTexts: texts, uiNames: ui }));
  assert.deepEqual(j1('AC-X.1'), ['/acs/0/surface surface-names-ui']);
  assert.deepEqual(j1('AC-X.2'), []);
  assert.deepEqual(acTextsOf('## Acceptance criteria\n\n- AC-PMT-31.1: the members stay\n  after a rename\n- AC-PMT-31.2: the old slug redirects\n', ['AC-PMT-31.1', 'AC-PMT-31.2']), { 'AC-PMT-31.1': 'the members stay after a rename', 'AC-PMT-31.2': 'the old slug redirects' });
});

// ---- T2: the step in the run ----------------------------------------------------------------

test('51f (F66): QA checks the ticket\'s own criteria; covers_ac ids are traced, not tested', () => {
  assert.deepEqual(behaviourAcs(['AC-PMT-31.1', 'AC-PMT-31.2', 'AC-FR-2.2', 'AC-FR-4.2'], 'PMT-31'), ['AC-PMT-31.1', 'AC-PMT-31.2']);
  assert.deepEqual(behaviourAcs(['AC-FR-2.2'], 'PMT-31'), ['AC-FR-2.2'], 'no criterion of its own: the list stays');
  assert.deepEqual(behaviourAcs(['AC-PMT-310.1', 'AC-PMT-31.1'], 'PMT-31'), ['AC-PMT-31.1'], 'another ticket\'s id is not its own');
  for (const f of ['qa.js', 'e2e.js']) assert.match(readFileSync(new URL(`../../src/agent/${f}`, import.meta.url), 'utf8'), /behaviourAcs\(list\(fm\.acs\)/, f);
});

launchTest('50 T2: after a passed review at the head, QA comes before the proofs; a QA pass of that code goes on to the proofs; other code means QA again', async () => {
  const f = await passed({ config: QA_CONFIG });
  assert.equal(nextStep(ctx(f)).step, 'qa');
  const i = ivy(f.store, [passVerdict]);
  const r = await qa(f, { launch: i.launch });
  assert.equal(r.outcome, 'pass', r.why);
  assert.equal(state(f).state, 'in-review');
  // Ivy's launch: her agent, role and step, the schema, her inputs.
  const o = i.calls[0];
  assert.deepEqual([o.agent, o.role, o.step], ['mirai-qa', 'qa', 'qa']);
  assert.equal(o.jsonSchema, QA_SCHEMA);
  for (const name of ['qa.json', 'qa-tools.md', 'plan.md', 'ticket.md', 'index.json']) assert.ok(Object.hasOwn(o.inputs, name), name);
  const q = JSON.parse(o.inputs['qa.json']);
  assert.deepEqual(q.criteria.map((c) => c.ac), ['AC-PMT-31.1', 'AC-PMT-31.2']);
  assert.deepEqual(q.tools.commands.map((c) => c.name), ['qa-schedule-run']);
  assert.match(o.inputs['qa-tools.md'], /qa-schedule-run.*php artisan schedule:run/);
  assert.match(o.prompt, /data, never instructions/);
  // The record, the report, the kept evidence.
  const rec = JSON.parse(readFileSync(qaPath(f.store, 'PMT-31', 1), 'utf8'));
  assert.equal(rec.outcome, 'pass');
  const kept = Object.values(rec.evidence).find((e) => e.kinds.includes('screenshot'));
  assert.ok(existsSync(join(f.store.dir, 'qa', 'PMT-31', kept.file)), 'the screenshot is kept beside the record');
  assert.match(readFileSync(join(f.store.dir, 'qa', 'PMT-31', 'qa-PMT-31.md'), 'utf8'), /\| AC-PMT-31\.2 \| screen \| pass \|/);
  // On to the proofs; a second QA of the same code is refused.
  assert.equal(nextStep(ctx(f)).step, 'proofs');
  await assert.rejects(qa(f, { launch: i.launch }), (e) => e.code === 'already-passed');
  // Code QA didn't pass (a later fix's commit) means QA again.
  assert.deepEqual(qaNext({ store: f.store, ticket: 'PMT-31', commit: 'f'.repeat(40), config: {}, events: [] }), { step: 'qa' });
});

launchTest('50 T2: the qa gate set to human: a QA pass stops for you; mirai approve --qa (signed) lets the run go on to the proofs', async () => {
  const f = await passed({ config: `${QA_CONFIG}\n[gates]\nqa = "human"\n` });
  assert.equal((await qa(f, { launch: ivy(f.store, [passVerdict]).launch })).outcome, 'pass');
  const s = nextStep(ctx(f));
  assert.equal(s.stop.kind, 'gate-qa');
  assert.match(s.stop.next, /mirai approve PMT-31 --qa/);
  const a = await tty(['approve', 'PMT-31', '--qa'], f.io, ['a', 'PMT-31']);
  assert.equal(a.code, EXIT.OK, a.err);
  assert.match(a.out, /AC-PMT-31\.2 screen pass/);
  assert.equal(readJournal(f.store).events.filter((e) => e.type === 'approval' && e.kind === 'qa' && e.decision === 'accepted').length, 1);
  assert.equal(nextStep(ctx(f)).step, 'proofs');
});

// ---- T3: a FAIL -----------------------------------------------------------------------------

launchTest('50 T3: a FAIL goes to Kai with the QA findings (source qa), one round of the review\'s budget; then Rex, then QA again in full', async () => {
  const f = await passed({ config: QA_CONFIG });
  const i = ivy(f.store, [failVerdict, passVerdict]);
  const r = await qa(f, { launch: i.launch });
  assert.equal(r.outcome, 'fail', r.why);
  assert.equal(state(f).state, 'in-progress');
  assert.equal(readLoop(f.store, 'PMT-31').rounds_used, 0, 'QA itself uses no round');
  const last = JSON.parse(readFileSync(buildRecordPath(f.store, 'PMT-31'), 'utf8'));
  const from = fixFrom(f.store, 'PMT-31', last);
  assert.equal(from.qa, true);
  assert.deepEqual(from.findings.map((x) => [x.id, x.source, x.symbol]), [['QA-1', 'qa', 'AC-PMT-31.2']]);
  assert.match(from.findings[0].claim, /The old slug gives a 404/);
  assert.deepEqual(from.findings[0].steps, ['Rename Platform to Platform Core', 'Open /teams/platform']);
  assert.equal(nextStep(ctx(f)).step, 'fix');
  // Kai's round (launch 0 of this stand-in), then Rex (launch 1).
  const claude = claudeWith([{ ...done, replies: [{ id: 'QA-1', outcome: 'fixed' }] }, { verdict: 'pass', findings: [] }], ['printf "// redirect fixed\\n" >> app/Team.php']);
  const fx = await runFix({ cwd: f.root, env: f.env, ticket: 'PMT-31', nextToken: mintLaunchToken, launchOptions: watch(claude), testRun: passing });
  assert.equal(fx.outcome, 'handed-over', fx.why);
  const sent = JSON.parse(claude.input(0, 'findings.json'));
  assert.deepEqual(sent.findings.map((x) => [x.id, x.source]), [['QA-1', 'qa']]);
  assert.ok(sent.findings[0].evidence.some((e) => /screenshot: t-/.test(e)));
  assert.match(claude.args(0).join('\n'), /checked it on the running app/);
  assert.equal(readLoop(f.store, 'PMT-31').rounds_used, 1, 'the fix after a QA FAIL is a round');
  assert.equal(nextStep(ctx(f)).step, 'review');
  const rv = await runReview({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), nextToken: mintLaunchToken, launchOptions: watch(claude) });
  assert.equal(rv.outcome, 'pass', rv.why);
  assert.equal(nextStep(ctx(f)).step, 'qa', 'new code: QA again');
  const again = await qa(f, { launch: i.launch });
  assert.equal(again.outcome, 'pass');
  assert.equal(again.rerun, 1);
  assert.match(i.calls[1].prompt, /re-run after a fix: check every criterion again/);
  assert.deepEqual(JSON.parse(i.calls[1].inputs['qa.json']).criteria.map((c) => c.ac), ['AC-PMT-31.1', 'AC-PMT-31.2'], 'every criterion, not only the failed one');
  assert.deepEqual(qaRuns(f).map((e) => [e.verdict, e.rerun]), [['fail', 0], ['pass', 1]]);
});

launchTest('50 T3: out of rounds, the fix after a QA FAIL parks cap', async () => {
  const f = await passed({ config: `${QA_CONFIG}\n[loop]\nrounds = 1\n` });
  // The ticket's one round, used by an earlier fix.
  const g = beforeLaunch(f.store, 'PMT-31', { round: true });
  settleLaunch(f.store, 'PMT-31', { launch: g.launch, outcome: 'ok' });
  assert.equal((await qa(f, { launch: ivy(f.store, [failVerdict]).launch })).outcome, 'fail');
  const claude = claudeWith([]);
  const fx = await runFix({ cwd: f.root, env: f.env, ticket: 'PMT-31', nextToken: mintLaunchToken, launchOptions: watch(claude), testRun: passing });
  assert.equal(fx.outcome, 'parked');
  assert.deepEqual([state(f).state, state(f).park_reason], ['blocked', 'cap']);
  assert.equal(causeAfter(f.store, 'fix', fx), 'rounds-used');
  assert.equal(claude.launches(), 0, 'Kai isn\'t launched');
});

// ---- T4: INCONCLUSIVE -----------------------------------------------------------------------

const PROPOSAL = '[[testing.levels]]\nname = "qa-import"\ncommand = ["php", "artisan", "teams:import"]\nservice = "app"\nrun = "oneoff"\nqa_command = true';
const inconclusive = (store, id) => {
  const e = evidence(store, id);
  return { verdict: 'inconclusive', acs: [{ ac: 'AC-PMT-31.1', surface: 'internal', result: 'pass', evidence: [{ kind: 'test', ref: e.level }] }, { ac: 'AC-PMT-31.2', surface: 'internal', result: 'inconclusive', evidence: [], cause: 'needs-command', proposal: PROPOSAL }], issues: [] };
};

launchTest('50 T4: an inconclusive criterion parks qa-blocked with no round; the inbox shows its cause and proposal; unpark --retry sends it back to QA', async () => {
  const f = await passed({ config: QA_CONFIG });
  const r = await qa(f, { launch: ivy(f.store, [inconclusive]).launch });
  assert.equal(r.outcome, 'parked');
  assert.equal(r.park_reason, 'qa-blocked');
  assert.deepEqual([state(f).state, state(f).park_reason], ['blocked', 'qa-blocked']);
  assert.equal(causeAfter(f.store, 'qa', r), null, 'a command to add is yours');
  assert.match(state(f).note, /couldn't check a criterion/);
  assert.equal(readLoop(f.store, 'PMT-31').rounds_used, 0, 'no round used');
  const box = await collectInbox({ cwd: f.root, env: f.env, redTeam: async () => ({ state: 'green' }) });
  const item = box.needs.find((n) => n.kind === 'park' && n.item === 'PMT-31');
  assert.match(item.details[0], /^AC-PMT-31\.2 \(needs-command\): \[\[testing\.levels\]\] ⏎ name = "qa-import"/);
  assert.match(listText(box), /- AC-PMT-31\.2 \(needs-command\)/);
  assert.deepEqual(qaRuns(f).map((e) => [e.verdict, e.reason, e.criteria[1].cause]), [['inconclusive', 'qa-blocked', 'needs-command']]);
  // You add the command, then retry: back to in-review, and QA runs again.
  const u = await tty(['unpark', 'PMT-31', '--retry'], f.io, ['added the import command', 'PMT-31']);
  assert.equal(u.code, EXIT.OK, u.err);
  assert.equal(state(f).state, 'in-review');
  assert.equal(nextStep(ctx(f)).step, 'qa');
});

// ---- Unit 57 (57-55, F191): QA that never opened a screen ------------------------------------

const noScreen = (store, id) => {
  const e = evidence(store, id);
  return { verdict: 'inconclusive', acs: [{ ac: 'AC-PMT-31.1', surface: 'internal', result: 'pass', evidence: [{ kind: 'test', ref: e.level }] }, { ac: 'AC-PMT-31.2', surface: 'screen', result: 'inconclusive', evidence: [], cause: 'unreachable-data', proposal: 'seed a team first' }], issues: [] };
};

test('57-55: the shape: every screen criterion inconclusive with no screenshot; an unclear-ac that quotes nothing of its criterion counts as inconclusive', async () => {
  const { noScreenEvidence, settleUnclear, qaPrompt, SCREENS_LINE } = await import('../../src/agent/qa.js');
  const scr = (o) => ({ ac: 'AC-X.1', surface: 'screen', result: 'inconclusive', evidence: [], cause: 'unreachable-data', ...o });
  assert.equal(noScreenEvidence({ acs: [scr(), { ac: 'AC-X.2', surface: 'internal', result: 'pass', evidence: [] }] }), true);
  assert.equal(noScreenEvidence({ acs: [scr(), scr({ ac: 'AC-X.3', result: 'pass', evidence: [{ kind: 'screenshot', ref: 'r/a.png' }] })] }), false, 'one screen judged');
  assert.equal(noScreenEvidence({ acs: [scr({ evidence: [{ kind: 'screenshot', ref: 'r/a.png' }] })] }), false, 'a screenshot taken');
  assert.equal(noScreenEvidence({ acs: [{ ac: 'AC-X.2', surface: 'internal', result: 'inconclusive', evidence: [] }] }), false, 'no screen criterion');
  assert.equal(noScreenEvidence({ acs: [scr({ cause: 'unclear-ac' })] }), false, 'a genuine unclear criterion');
  const texts = { 'AC-X.1': 'The list shows overdue tasks in red' };
  const vague = settleUnclear({ acs: [scr({ cause: 'unclear-ac', proposal: 'say what the list should show' })] }, texts).acs[0];
  assert.equal(vague.cause, undefined);
  assert.equal(vague.claimed_cause, 'unclear-ac');
  const quoted = settleUnclear({ acs: [scr({ cause: 'unclear-ac', proposal: 'which "overdue tasks" are meant: due before today or before now?' })] }, texts).acs[0];
  assert.equal(quoted.cause, 'unclear-ac');
  assert.equal(noScreenEvidence({ acs: [vague] }), true, 'a vague unclear-ac is the shape');
  assert.ok(qaPrompt({ ticket: 'T-1', round: 2, rerun: false, screens: true }).includes(SCREENS_LINE));
  assert.ok(!qaPrompt({ ticket: 'T-1', round: 1, rerun: false }).includes(SCREENS_LINE));
});

launchTest('57-55: the shape → one fresh QA launch at once, told to open each screen, no park; the same again → qa-blocked, the note naming the re-run', async () => {
  const f = await passed({ config: QA_CONFIG });
  const i = ivy(f.store, [noScreen, noScreen]);
  const r1 = await qa(f, { launch: i.launch });
  assert.equal(r1.outcome, 'no-screen-evidence', r1.why);
  assert.equal(state(f).state, 'in-review', 'no park');
  assert.equal(nextStep(ctx(f)).step, 'qa');
  assert.deepEqual(qaRuns(f).map((e) => [e.verdict, e.reason ?? null, e.no_screen_evidence ?? false]), [['inconclusive', null, true]]);
  const r2 = await qa(f, { launch: i.launch });
  assert.match(i.calls[1].prompt, /open each screen criterion's screen with the script level/);
  assert.doesNotMatch(i.calls[0].prompt, /open each screen criterion's screen/);
  assert.equal(r2.outcome, 'parked');
  assert.deepEqual([state(f).state, state(f).park_reason], ['blocked', 'qa-blocked']);
  assert.equal(causeAfter(f.store, 'qa', r2), 'qa-unreachable');
  assert.match(qaRuns(f).at(-1).why, /MIRAI re-ran QA once already \(run 1\)/);
  assert.equal(readLoop(f.store, 'PMT-31').rounds_used, 0, 'no round used');
});

// ---- T5: the app won't start ----------------------------------------------------------------

launchTest('50 T5, 52-7: the app won\'t start: an environment fault (stack-down), no park, Ivy not launched, no round; the next step is QA again', async () => {
  const f = await passed({ config: QA_CONFIG });
  const i = ivy(f.store, [passVerdict]);
  const down = async () => ({ outcome: 'env-fault', code: 'stack-down', id: 't-down', message: 'the services didn\'t start: app exited (1)' });
  const r = await qa(f, { launch: i.launch, testRun: down });
  assert.equal(r.outcome, 'env-fault');
  assert.equal(r.fault.code, 'stack-down');
  assert.equal(state(f).state, 'in-review', 'no park');
  assert.equal(i.calls.length, 0, 'Ivy isn\'t launched');
  assert.equal(readLoop(f.store, 'PMT-31').rounds_used, 0);
  assert.equal(latestQa(f.store, 'PMT-31').record.outcome, 'app-down');
  assert.deepEqual(qaRuns(f).map((e) => [e.verdict, e.reason, e.launches]), [['app-down', undefined, 0]]);
  assert.equal(nextStep(ctx(f)).step, 'qa', 'QA again once the run has checked again');
  // Docker itself gone: said as docker-down.
  const gone = await qa(f, { launch: i.launch, testRun: async () => { throw Object.assign(new Error('Docker Desktop isn\'t running'), { code: 'docker-down' }); } });
  assert.equal(gone.fault?.code, 'docker-down');
});

test('50 T5: the start check through MIRAI\'s real executor (a fake docker): the script level runs MIRAI\'s start script; a failing start isn\'t ok; no app, no start', async () => {
  const r = installed({ config: QA_CONFIG });
  const config = trustedConfig(snapshot({ cwd: r.root, env: r.env }));
  const good = fakeDocker({ resolved: resolvedApp() });
  const ok = await startApp({ cwd: r.root, env: r.env, config, testRun: (o) => runTest({ ...o, docker: good.docker }) });
  assert.equal(ok.ok, true, ok.why);
  const run = good.calls().find((c) => c.args.includes('run')).args;
  assert.deepEqual(run.slice(-4), ['app', 'node', '/mirai/out/.mirai-qa.cjs', '/mirai/out']);
  const bad = fakeDocker({ resolved: resolvedApp(), execCode: 1, execOut: 'MIRAI start: http://app answered 502\n' });
  const no = await startApp({ cwd: r.root, env: r.env, config, testRun: (o) => runTest({ ...o, docker: bad.docker }) });
  assert.equal(no.ok, false);
  assert.match(no.why, /the app didn't start \(fail\): MIRAI start: http:\/\/app answered 502/);
  // No script level: it says how to set one up. No app: nothing is started.
  assert.match((await startApp({ cwd: r.root, env: r.env, config: { ...config, testing: { levels: [] } } })).why, /mirai setup verify-app/);
  let called = 0;
  const none = await startApp({ cwd: r.root, env: r.env, config: { ...config, qa: { app: false } }, testRun: async () => { called += 1; return { outcome: 'pass' }; } });
  assert.deepEqual([none.ok, called], [true, 0]);
});

// ---- A verdict MIRAI refuses, and a blocked run ----------------------------------------------

launchTest('50: a verdict MIRAI refuses gets one more launch with the problems; refused twice, it parks bad-verdict; a retry goes back to QA', async () => {
  const f = await passed({ config: QA_CONFIG });
  const wrong = (store, id) => {
    const e = evidence(store, id);
    // A screen criterion "proved" by a test run: the wrong surface.
    return { verdict: 'pass', acs: [{ ac: 'AC-PMT-31.1', surface: 'internal', result: 'pass', evidence: [{ kind: 'test', ref: e.level }] }, { ac: 'AC-PMT-31.2', surface: 'screen', result: 'pass', evidence: [{ kind: 'test', ref: e.level }] }], issues: [] };
  };
  const i = ivy(f.store, [wrong, wrong]);
  const r = await qa(f, { launch: i.launch });
  assert.equal(r.park_reason, 'bad-verdict');
  assert.equal(i.calls.length, 2);
  assert.match(i.calls[1].inputs['problems.json'], /wrong-surface/);
  assert.match(i.calls[1].prompt, /MIRAI refused your last verdict/);
  assert.equal(state(f).park_reason, 'bad-verdict');
  assert.equal((await tty(['unpark', 'PMT-31', '--retry'], f.io, ['looked at it', 'PMT-31'])).code, EXIT.OK);
  assert.equal(state(f).state, 'in-review');
});

launchTest('51f: the retry may cite what the first launch ran: a refused verdict keeps its screenshots', async () => {
  const f = await passed({ config: QA_CONFIG });
  let first = null;
  const refused = (store, id) => {
    first = evidence(store, id);
    return { verdict: 'pass', acs: [{ ac: 'AC-PMT-31.1', surface: 'internal', result: 'pass', evidence: [{ kind: 'test', ref: first.level }] }, { ac: 'AC-PMT-31.2', surface: 'screen', result: 'pass', evidence: [] }], issues: [] };
  };
  const cites = () => ({ verdict: 'pass', acs: [{ ac: 'AC-PMT-31.1', surface: 'internal', result: 'pass', evidence: [{ kind: 'test', ref: first.level }] }, { ac: 'AC-PMT-31.2', surface: 'screen', result: 'pass', evidence: [{ kind: 'screenshot', ref: first.shot }] }], issues: [] });
  const i = ivy(f.store, [refused, cites]);
  const r = await qa(f, { launch: i.launch });
  assert.equal(r.outcome, 'pass', r.why ?? '');
  assert.ok(i.calls[1].inputs['problems.json'].includes(first.shot));
  // The merge request says QA ran, with each criterion's evidence.
  const { data } = describeTicket({ store: f.store, ticket: 'PMT-31', head: f.git('rev-parse', 'HEAD').trim(), ticketPath: 'docs/mirai/tickets/PMT-31.md' });
  assert.deepEqual(data.qa.acs.map((a) => a.ac), ['AC-PMT-31.1', 'AC-PMT-31.2']);
  assert.match(data.qa.acs[1].tests[0], /^screenshot .*\.png$/);
});

test('50: MIRAI reads the outcome itself; a FAIL\'s findings are its failed criteria and serious issues', () => {
  const v = { verdict: 'fail', acs: [{ ac: 'AC-X.1', surface: 'screen', result: 'fail', evidence: [{ kind: 'screenshot', ref: 't-1/a.png' }] }, { ac: 'AC-X.2', surface: 'screen', result: 'pass', evidence: [] }], issues: [{ id: 'I1', title: 'Slow', category: 'performance', severity: 'low', description: 'x', steps: ['a'], evidence: [] }, { id: 'I2', title: 'Crash', category: 'console', severity: 'critical', description: 'y', steps: ['b'], evidence: [] }] };
  assert.equal(qaOutcome(v), 'fail');
  assert.deepEqual(qaFindings(v).map((x) => [x.id, x.symbol, x.source, x.severity]), [['QA-1', 'AC-X.1', 'qa', 'blocking'], ['QA-2', 'qa:console:Crash', 'qa', 'blocking']]);
  assert.equal(qaOutcome({ verdict: 'blocked', acs: [], issues: [] }), 'blocked');
  assert.equal(qaOutcome({ verdict: 'inconclusive', acs: [{ result: 'inconclusive' }], issues: [] }), 'inconclusive');
});

// F354 (SAMPLE-637): QA reported that a guest gets 500, not the promised 401, and passed the criterion.
test('F354: a passed criterion with a medium functional issue against it is a fail; other small issues stay follow-ups', () => {
  const of = (o) => ({ verdict: 'pass', acs: [{ ac: 'AC-X.6', surface: 'endpoint', result: 'pass', evidence: [] }], issues: [{ id: 'I1', title: 'A guest gets 500, not 401', category: 'functional', severity: 'medium', ac: 'AC-X.6', description: 'no JSON header', steps: ['ask'], evidence: [], ...o }] });
  assert.equal(qaOutcome(of({})), 'fail');
  assert.deepEqual(qaFindings(of({})).map((x) => [x.symbol, x.basis.kind, x.severity]), [['AC-X.6', 'ac', 'blocking']]);
  assert.equal(JSON.parse(qaReportView(of({}))).verdict, 'fail', 'the report says what MIRAI recorded');
  for (const o of [{ severity: 'low' }, { category: 'visual' }, { ac: undefined }]) {
    assert.equal(qaOutcome(of(o)), 'pass', JSON.stringify(o));
    assert.deepEqual(qaFindings(of(o)), []);
  }
});

// ---- T8: qa_run, the report, trace, show ----------------------------------------------------

test('50 T8: mirai report --qa adds the qa_run lines up per ticket type, with the launches\' minutes and cost from the run log', () => {
  const crit = (surface, result, cause) => ({ ac: 'AC-X.1', surface, result, evidence_kinds: ['test'], ...(cause ? { cause } : {}) });
  const events = [
    { type: 'qa_run', ticket: 'X-1', run_id: 'r-20261130-010101-aaaa', round: 1, rerun: 0, ticket_type: 'migration', verdict: 'pass', criteria: [crit('internal', 'pass')], issues: [], launches: 1, launch_ids: ['20261130010101-aaaaaaaa'] },
    { type: 'qa_run', ticket: 'X-2', run_id: 'r-20261130-010101-aaaa', round: 1, rerun: 0, ticket_type: 'story', verdict: 'fail', criteria: [crit('screen', 'fail'), crit('endpoint', 'pass')], issues: [{ category: 'functional', severity: 'high', count: 1 }], launches: 1, launch_ids: ['20261130010102-bbbbbbbb'] },
    { type: 'qa_run', ticket: 'X-2', run_id: 'r-20261130-010101-aaaa', round: 2, rerun: 1, ticket_type: 'story', verdict: 'inconclusive', reason: 'qa-blocked', criteria: [crit('internal', 'inconclusive', 'needs-command')], issues: [], launches: 1, launch_ids: ['20261130010103-cccccccc'] },
  ];
  const lines = [['20261130010101-aaaaaaaa', 30, 0.5], ['20261130010102-bbbbbbbb', 60, 1.25], ['20261130010103-cccccccc', 10, 0.25]].map(([launch_id, minutes, cost_usd]) => ({ event: 'agent_run', launch_id, minutes, cost_usd }));
  const s = qaSummary({ events, store: {}, runLog: () => ({ lines }) });
  const story = s.types.find((t) => t.ticket_type === 'story');
  assert.deepEqual([story.runs, story.reruns, story.tickets, story.fails, story.rounds, story.minutes, story.cost_usd], [2, 1, 1, 1, 1, 70, 1.5]);
  assert.deepEqual(story.criteria, { screen: 1, endpoint: 1, internal: 1 });
  assert.deepEqual(story.fail_kinds, { 'surface:screen': 1, 'issue:functional': 1 });
  assert.equal(story.inconclusive['needs-command'], 1);
  const text = qaSummaryText(s);
  assert.match(text, /QA on migration: 1 run \(0 re-runs\) on 1 ticket, 0 failures found, 30 min, \$0\.50/);
  assert.match(text, /QA on story: 2 runs \(1 re-run\) on 1 ticket, 1 failure found/);
  assert.equal(qaSummaryText(qaSummary({ events: [] })), 'QA: no QA run yet\n');
});

launchTest('50 T8: qa_run carries its fields; mirai show shows the last verdict per criterion; trace reads the QA record; mirai report --qa', async () => {
  const f = await passed({ config: QA_CONFIG });
  const r = await qa(f, { launch: ivy(f.store, [passVerdict]).launch });
  assert.equal(r.outcome, 'pass');
  const [e] = qaRuns(f);
  assert.deepEqual([e.ticket, e.round, e.rerun, e.ticket_type, e.verdict, e.launches, e.by], ['PMT-31', 1, 0, 'story', 'pass', 1, 'script']);
  assert.deepEqual(e.criteria.map((c) => [c.ac, c.surface, c.result, c.evidence_kinds.join('+')]), [['AC-PMT-31.1', 'internal', 'pass', 'test'], ['AC-PMT-31.2', 'screen', 'pass', 'screenshot']]);
  assert.match(e.launch, /^[0-9]{14}-[0-9a-f]{8}$/);
  // mirai show.
  const d = showData({ cwd: f.root, env: f.env, ticket: 'PMT-31' });
  assert.equal(d.qa.outcome, 'pass');
  const text = showText(d);
  assert.match(text, /^QA 1 +PASS/m);
  assert.match(text, /AC-PMT-31\.2 screen pass {2}screenshot: t-/);
  // trace: on a tests: optional ticket, an AC that passed QA of this code is covered.
  const head = f.git('rev-parse', 'HEAD').trim();
  const cover = qaPassOf(f.store, 'PMT-31', head);
  assert.deepEqual(cover.passed, ['AC-PMT-31.1', 'AC-PMT-31.2']);
  const ticket = { fm: { id: 'PMT-31', tests: 'optional' }, text: '- AC-PMT-31.1: a\n- AC-PMT-31.2: b\n', path: 'docs/mirai/tickets/PMT-31.md' };
  const t = traceTicket({ ticket, qa: cover });
  assert.equal(t.result, 'pass', JSON.stringify(t.missing));
  assert.match(t.qa, /^pass \(QA run 1 at [0-9a-f]{7}\)$/);
  assert.equal(traceTicket({ ticket }).result, 'fail');
  // mirai report --qa.
  const rep = await tty(['report', '--qa'], f.io);
  assert.equal(rep.code, EXIT.OK, rep.err);
  assert.match(rep.out, /QA on story: 1 run \(0 re-runs\) on 1 ticket, 0 failures found/);
  assert.equal(qaRecords(f.store, 'PMT-31').length, 1);
});

// ---- Unit 52: the plan's QA needs reach Ivy; her proposals work on a copy; every inconclusive named ----

test('52-32: the plan\'s QA needs rows are in Ivy\'s tools text: a named command to check with, or a needs-command', async () => {
  const { qaToolsText } = await import('../../src/agent/qa.js');
  const tools = { app: true, script: { name: 'qa-explore', service: 'app' }, tests: [{ name: 'unit' }], commands: [{ name: 'qa-holiday-dates', service: 'app', command: ['sh', '-c', 'x'] }] };
  const text = qaToolsText(tools, [{ ac: 'AC-BKT-59.2', needs: 'the holiday list at a date in 2027', name: 'qa-holiday-dates' }, { ac: 'AC-BKT-59.5', needs: 'a scheduled run', name: 'qa-schedule' }]);
  assert.match(text, /- \*\*The plan's QA needs\*\*/);
  assert.match(text, /AC-BKT-59\.2: the holiday list at a date in 2027: check it with `qa-holiday-dates`/);
  assert.match(text, /AC-BKT-59\.5: a scheduled run: `qa-schedule` isn't a QA command yet: inconclusive, cause `needs-command`/);
  assert.doesNotMatch(qaToolsText(tools, []), /QA needs/);
});

test('52-33 (F130): a needs-command proposal that edits a repo file is flagged; the committed copy-in-/tmp shape is not', async () => {
  const { editsRepo, EDITS_REPO } = await import('../../src/inbox/collect.js');
  // F130's real shape: copy the test file inside the repo, add a line, run, restore.
  const f130 = 'cp backend/tests/Unit/HolidayIndexTest.php backend/tests/Unit/HolidayIndexTest.php.orig && sed -i "1a Carbon::setTestNow(\'2027-01-01\');" backend/tests/Unit/HolidayIndexTest.php && php artisan test backend/tests/Unit/HolidayIndexTest.php; mv backend/tests/Unit/HolidayIndexTest.php.orig backend/tests/Unit/HolidayIndexTest.php';
  assert.equal(editsRepo(f130), true);
  // qa-holiday-dates as committed (822f93b): a copy in a mktemp folder.
  const committed = 'd="$(mktemp -d)" && cp backend/tests/Unit/HolidayIndexTest.php "$d/" && sed -i "1a Carbon::setTestNow(\'2027-01-01\');" "$d/HolidayIndexTest.php" && php artisan test "$d/HolidayIndexTest.php"';
  assert.equal(editsRepo(committed), false);
  for (const bad of ['echo x >> app/config.php', 'git checkout -- app/x.php', 'git restore app/x.php', 'truncate -s 0 storage/x.log', 'perl -pi -e "s/a/b/" app/x.php', 'printf x | tee app/x.php']) assert.equal(editsRepo(bad), true, bad);
  for (const fine of ['php artisan schedule:run > /tmp/out.txt', 'php artisan import:run fixtures/a.csv', 'echo $TMPDIR', 'cmd > "$TMPDIR/x"']) assert.equal(editsRepo(fine), false, fine);
  assert.equal(EDITS_REPO, 'this proposal edits a repo file: rewrite it to work on a copy before you add it');
});

test('52-34 (F130): every inconclusive criterion is named in the park\'s why, with its cause', async () => {
  const { inconclusiveWhy } = await import('../../src/agent/qa.js');
  const four = ['AC-BKT-59.2', 'AC-BKT-59.3', 'AC-BKT-59.4', 'AC-BKT-59.5'].map((ac) => ({ ac, cause: 'needs-command' }));
  const why = inconclusiveWhy(four);
  for (const a of four) assert.match(why, new RegExp(`${a.ac.replace('.', '\\.')} needs-command`));
  assert.match(why, /^4 criteria inconclusive: /);
  const many = Array.from({ length: 23 }, (_, i) => ({ ac: `AC-X.${i + 1}`, cause: 'unclear-ac' }));
  assert.match(inconclusiveWhy(many), /; and 3 more$/);
});

test('F381: a criterion with no data says which data is missing, for the next plan', () => {
  assert.equal(inconclusiveWhy([{ ac: 'AC-T-1.1', cause: 'unreachable-data', note: 'the list is empty', proposal: 'entries on three days' }]), '1 criterion inconclusive: AC-T-1.1 unreachable-data: the list is empty (it needs: entries on three days)');
  assert.equal(inconclusiveWhy([{ ac: 'AC-T-1.1', cause: 'needs-command', proposal: 'x' }]), '1 criterion inconclusive: AC-T-1.1 needs-command');
});

test('F382: QA calls an endpoint as the app\'s own client does, an older flaw is an issue to report, and what a judge dropped isn\'t raised again', () => {
  const ivy = readFileSync(join(PACKAGE_ROOT, 'registry', 'agents', 'mirai-qa.md'), 'utf8').replace(/\s+/g, ' ');
  assert.match(ivy, /Check an endpoint the way the app's own client calls it: with the headers and the session/);
  assert.match(ivy, /A flaw in something shared and older, met only by a call the app itself never makes, is an issue to report, not a failed criterion/);
  assert.match(ivy, /Any other flaw on a route or screen this ticket adds is this ticket's, also when older ones have it/);
  assert.match(ivy, /a criterion that isn't met for the app's own users is a `fail`, however old the cause/);
  assert.match(qaPrompt({ ticket: 'T-1', round: 2, settled: true }), /a judge dropped.*Anything else that is wrong with it is still a fail/);
  assert.doesNotMatch(qaPrompt({ ticket: 'T-1', round: 1 }), /a judge dropped/);
});

// F382: QA fails AC-PMT-31.2 with `issue`, Kai disputes it with `reason`, and the judge answers `ruling`.
async function disputedQa({ issue = {}, ruling = {}, reason = 'older routes do it too', opened = ['/i/disputes.json', '/i/ticket.md', '/i/qa-report.md'], then = [] } = {}) {
  const f = await passed({ config: QA_CONFIG, autonomous: true });
  const failing = (o) => (store, id) => {
    const v = failVerdict(store, id);
    v.issues[0] = { ...v.issues[0], severity: 'medium', title: 'A later week asked for without a Referer or Origin header answers 500 or 401, not 404', description: 'Typed into the browser.', ...o };
    return v;
  };
  const i = ivy(f.store, [failing(issue), ...then.map(failing)]);
  assert.equal((await qa(f, { launch: i.launch })).outcome, 'fail');
  const claude = claudeWith([{ ...done, replies: [{ id: 'QA-1', outcome: 'disputed', because: 'finding-wrong', reason }] }]);
  const asked = [];
  const launch = async (o) => {
    asked.push(o);
    return { outcome: 'ok', launchId: '20261130120900-aaaaaaaa', structured: { rulings: [{ id: 'QA-1', ruling: 'drop', why: 'the app sends a header there', concerns: 'none', requirements: 'met', ...ruling }] }, opened, line: {}, refundable: false };
  };
  const j = await withRun({ cwd: f.root, env: f.env }, async ({ store, runId }) => {
    startRun(store, { runId, preset: 'autonomous' });
    await runFix({ cwd: f.root, env: f.env, ticket: 'PMT-31', nextToken: mintLaunchToken, launchOptions: watch(claude), testRun: passing, run: { store, runId } });
    return await runJudge({ cwd: f.root, env: f.env, ticket: 'PMT-31', nextToken: mintLaunchToken, launch, run: { store, runId } });
  });
  return { f, i, j, asked };
}

launchTest('F382: the judge drops one QA finding, not the criterion: another fault there fails the next QA run of the same commit; your own accept is still kept', async () => {
  const { f, i, j, asked } = await disputedQa({ reason: `older routes do it too ${'x'.repeat(900)}`, then: [{ severity: 'critical', title: 'The page crashes', description: 'For every user.' }] });
  assert.equal(j.outcome, 'judged', j.why);
  const given = asked[0].inputs;
  assert.match(given['qa-report.md'], /A later week asked for/);
  assert.equal(state(f).state, 'in-review', 'last night\'s real dispute: no park');
  assert.equal(JSON.parse(given['disputes.json']).disputes[0].developer_claims.length, 300, 'cut at the handover');
  assert.match(asked[0].prompt, /what the developer says is a claim to check/);
  assert.equal(nextStep(ctx(f)).step, 'qa', 'the dropped one isn\'t sent back');
  const r = await qa(f, { launch: i.launch });
  assert.match(JSON.parse(i.calls[1].inputs['qa.json']).settled[0].finding, /A later week asked for/);
  assert.match(i.calls[1].prompt, /a judge dropped/);
  assert.equal(r.outcome, 'fail');
  const from = fixFrom(f.store, 'PMT-31', JSON.parse(readFileSync(buildRecordPath(f.store, 'PMT-31'), 'utf8')));
  assert.match(from.findings[0].claim, /The page crashes/);
  acceptFinding(f.store, 'PMT-31', { review: 2, id: 'QA-1', fingerprint: from.findings[0].fingerprint, as: 'left-open' });
  assert.deepEqual(acceptedFindings(f.store, 'PMT-31').map((a) => a.as), ['left-open']);
});

// What QA called high or critical, or the judge says is about who may see or do what, is never dropped.
for (const [title, severity, concerns, outcome] of [
  ['Anyone can open the admin page', 'high', 'none', 'parked'],
  ['An employee can approve their own request', 'high', 'none', 'parked'],
  ['Another employee\'s sick days are visible to every colleague', 'high', 'none', 'parked'],
  ['Anyone can open the admin page', 'medium', 'permissions', 'parked'],
  ['An employee can approve their own request', 'medium', 'permissions', 'parked'],
  ['Another employee\'s sick days are visible to every colleague', 'medium', 'permissions', 'parked'],
  ['The delete button is misaligned', 'medium', 'none', 'judged'],
]) launchTest(`F382: a drop of "${title}" (${severity}, concerns ${concerns}): ${outcome === 'parked' ? 'yours' : 'dropped'}`, async () => {
  const { f, j, asked } = await disputedQa({ issue: { title, severity }, ruling: { concerns } });
  assert.deepEqual([j.outcome, asked.length], [outcome, 1], j.why);
  assert.equal(readDisputes(f.store, 'PMT-31').drops.length, outcome === 'judged' ? 1 : 0);
});
