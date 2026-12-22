import { test } from 'node:test';
import assert from 'node:assert/strict';

import { fitInputs, RANK, rankOf, withStepFiles } from '../../src/agent/fit.js';
import { INPUT_LIMITS } from '../../src/launch/strict.js';
import { LENSES, lensInputs } from '../../src/review/lenses.js';
import { checkCommand } from '../../src/mcp/tools/commands.js';
import { refusedFields } from '../../src/run/drive.js';
import { buildModel } from '../../src/reports/model.js';
import { renderText } from '../../src/reports/views/text.js';
import { runStateWords } from '../../src/run/end-report.js';
import { buildRunLine } from '../../src/store/run-log.js';
import { facts } from '../helpers/report-facts.js';

// Unit 58h (58h-1..58h-6): the one input fitter, each lens's own folder, the refused stop's words and
// `mirai report <run id>` from the session. No git, no agent.

const KIB = 1024;
const text = (kib, c = 'x') => c.repeat(kib * KIB);

test('58h-1: the ranks follow A.1: required, named ADRs, design, epic, context, root conventions, other ADRs, sibling plans, related tests, changed files', () => {
  assert.deepEqual(Object.values(RANK), [0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  for (const [name, rank] of [['ticket.md', 0], ['plan.md', 0], ['review.diff', 0], ['findings.json', 0], ['red.json', 0], ['intent.md', 0], ['hld.md', RANK.design], ['lld.md', RANK.design], ['tech-note.md', RANK.design], ['epic.md', RANK.epic], ['doc-prd-1.md', RANK.epic], ['context-conventions-web.md', RANK.context], ['conventions-contributing.md', RANK.conventions], ['adr-index.md', RANK.adrOther], ['adr-adr-0003.md', RANK.adrOther], ['plan-pmt-32.md', RANK.sibling], ['plan-template.md', 0], ['related-01.txt', RANK.related], ['related-tests.json', RANK.related], ['changed-07.txt', RANK.changed]]) assert.equal(rankOf(name), rank, name);
});

test('58h-1, 58h-2: no file count; files leave by rank (the changed files largest first), the required never; index.json names what left', () => {
  // 300 small files: no count stops them.
  const many = Array.from({ length: 300 }, (_, i) => ({ name: `doc-${i}.md`, text: 'd' }));
  const all = fitInputs([{ name: 'ticket.md', text: 't' }, ...many]);
  assert.equal(Object.keys(all.inputs).length, 302);
  assert.deepEqual(all.left_out, []);
  // At a tight budget: the changed files go first, the largest first, then the related ones, then docs.
  const files = [
    { name: 'ticket.md', text: text(10), from: 'docs/t.md' },
    { name: 'review.diff', text: text(10) },
    { name: 'adr-adr-1.md', text: text(5), from: 'docs/decisions/ADR-0001.md', rank: RANK.adrNamed },
    { name: 'epic.md', text: text(5), from: 'docs/epic.md' },
    { name: 'related-01.txt', text: text(5), path: 'tests/a.test.js' },
    { name: 'changed-01.txt', text: text(3), path: 'src/a.js' },
    { name: 'changed-02.txt', text: text(6), path: 'src/b.js' },
  ];
  const fit = fitInputs(files, { bytes: 38 * KIB, index: { schema: 'mirai-inputs/1' } });
  assert.deepEqual(fit.dropped.sort(), ['changed-01.txt', 'changed-02.txt']);
  assert.ok(Object.values(fit.inputs).reduce((s, t) => s + Buffer.byteLength(t), 0) <= 38 * KIB, 'the folder, index.json included, fits');
  const index = JSON.parse(fit.inputs['index.json']);
  assert.deepEqual(index.files.map((x) => x.name), ['ticket.md', 'review.diff', 'adr-adr-1.md', 'epic.md', 'related-01.txt']);
  assert.deepEqual(index.left_out.map((x) => [x.name, x.path]), [['changed-01.txt', 'src/a.js'], ['changed-02.txt', 'src/b.js']]);
  assert.ok(index.left_out.every((x) => /over the input cap/.test(x.why) && x.bytes > 0));
  const tighter = fitInputs(files, { bytes: 27 * KIB, index: {} });
  assert.deepEqual(tighter.dropped.sort(), ['changed-01.txt', 'changed-02.txt', 'epic.md', 'related-01.txt']);
  assert.ok(tighter.inputs['adr-adr-1.md'], 'the named ADR stays longest');
  // Only the larger changed file leaves when that is enough.
  assert.deepEqual(fitInputs(files, { bytes: 41 * KIB, index: {} }).dropped, ['changed-02.txt']);
  // The required files alone past the budget: refused before any launch, by name.
  assert.throws(() => fitInputs(files, { bytes: 15 * KIB }), (e) => e.code === 'inputs-too-large' && /ticket\.md|review\.diff/.test(e.message));
});

test('58h-1: a step\'s own files are added and the whole folder fitted again: never added on top of a fitted one', () => {
  const given = fitInputs([{ name: 'ticket.md', text: text(1) }, { name: 'plan.md', text: text(1) }, { name: 'adr-adr-9.md', text: text(1500), rank: RANK.adrOther }, { name: 'context-conventions-a.md', text: text(100) }], { index: { schema: 'mirai-inputs/1', ticket: 'PMT-31' } });
  const big = text(3000);
  const out = withStepFiles({ ...given, ranks: { 'adr-adr-9.md': RANK.adrOther } }, [{ name: 'findings.json', text: big, why: 'the findings' }]);
  assert.ok(Object.values(out.inputs).reduce((s, t) => s + Buffer.byteLength(t), 0) <= INPUT_LIMITS.bytes);
  assert.ok(out.inputs['findings.json'] && out.inputs['ticket.md'] && out.inputs['plan.md'] && out.inputs['context-conventions-a.md']);
  assert.equal(out.inputs['adr-adr-9.md'], undefined, 'the lowest-ranked document left for the step\'s own file');
  const index = JSON.parse(out.inputs['index.json']);
  assert.equal(index.ticket, 'PMT-31');
  assert.ok(index.files.some((x) => x.name === 'findings.json' && x.from === 'MIRAI'), 'the step\'s own file is in index.json');
  assert.deepEqual(index.left_out.map((x) => x.name), ['adr-adr-9.md']);
});

test('58h-3: each lens gets its own fitted folder: the blind hunter the diff, the others the code and conventions, each with what its focus checks against', () => {
  const plan = 'x\n<!-- frozen:start -->\n## Intent\nKeep members.\n<!-- frozen:end -->\n';
  const all = {
    'review.diff': 'd', 'review-files.json': '{}', 'plan.md': plan, 'ticket.md': 't', 'adr-adr-1.md': 'named', 'adr-adr-2.md': 'other', 'adr-index.md': 'i', 'hld.md': 'h', 'epic.md': 'e',
    'context-conventions-web.md': 'c', 'changed-01.txt': 'code', 'related-01.txt': 'test', 'related-tests.json': '{}',
    'index.json': JSON.stringify({ schema: 'mirai-inputs/1', ticket: 'PMT-31', files: [{ name: 'changed-01.txt', from: 'MIRAI', path: 'src/a.js', why: 'a file this change touches' }], left_out: [{ path: 'docs/big.md', why: 'over the input cap' }] }),
  };
  const ranks = { 'plan.md': 0, 'ticket.md': 0, 'adr-adr-1.md': RANK.adrNamed, 'adr-adr-2.md': RANK.adrOther, 'adr-index.md': RANK.adrOther, 'hld.md': RANK.design, 'epic.md': RANK.epic, 'context-conventions-web.md': RANK.context };
  const of = (name) => lensInputs(name, all, { plan, ranks });
  const names = (name) => Object.keys(of(name)).sort();
  const code = ['changed-01.txt', 'context-conventions-web.md', 'index.json', 'plan.md', 'related-01.txt', 'related-tests.json', 'review-files.json', 'review.diff', 'ticket.md', 'adr-adr-1.md'].sort();
  assert.deepEqual(names('blind-hunter'), ['index.json', 'review-files.json', 'review.diff']);
  assert.deepEqual(names('verification-gap'), code);
  assert.deepEqual(names('edge-cases'), [...code, 'hld.md'].sort());
  assert.deepEqual(names('intent-alignment'), [...code, 'hld.md', 'epic.md', 'intent.md'].sort());
  assert.deepEqual(names('security'), [...code, 'hld.md', 'adr-adr-2.md', 'adr-index.md'].sort());
  assert.deepEqual(names('architecture'), [...code, 'hld.md', 'epic.md', 'adr-adr-2.md', 'adr-index.md'].sort());
  // Each lens's index.json names exactly its files, with where they came from, and what was left out.
  for (const l of LENSES) {
    const got = of(l.name);
    const index = JSON.parse(got['index.json']);
    assert.equal(index.lens, l.name);
    assert.deepEqual(index.files.map((x) => x.name).sort(), Object.keys(got).filter((n) => n !== 'index.json').sort(), l.name);
    assert.deepEqual(index.left_out.map((x) => x.path), ['docs/big.md']);
  }
  assert.equal(JSON.parse(of('edge-cases')['index.json']).files.find((x) => x.name === 'changed-01.txt').path, 'src/a.js');
});

test('58h-4: a refused stop keeps its why and its way forward in the run record, one line each; the run log takes them', () => {
  const stop = { kind: 'refused', why: 'review of BKT-61: a launch\'s input files hold at most 4 MiB\n(MIRAI bug)', next: 'mirai show BKT-61', code: 'inputs-over-budget' };
  const f = refusedFields(stop);
  assert.deepEqual(f, { stop_why: 'review of BKT-61: a launch\'s input files hold at most 4 MiB (MIRAI bug)', stop_next: 'mirai show BKT-61' });
  assert.deepEqual(refusedFields({ kind: 'parked', why: 'x' }), {});
  assert.deepEqual(refusedFields({ kind: 'refused', why: 'w'.repeat(900) }).stop_why.length, 500);
  assert.doesNotThrow(() => buildRunLine('r-20261222-100000-abcd', 1, { item: 'run', event: 'run_finished', tickets_done: 0, tickets_parked: 0, limit_share: 0, stop_code: 'inputs-over-budget', ...f }));
});

test('58h-4, 58h-6: the report says the refusal, its rule and its way forward; that way comes before the inbox\'s documents', () => {
  const run = { ...facts().run, reason: 'refused', stop_why: 'review of BKT-61: the edge-cases launch was refused', stop_code: 'bad-inputs', stop_next: 'mirai show BKT-61', stop_ticket: 'BKT-61' };
  const docs = [1, 2, 3, 4].map((i) => ({ kind: 'document', item: `docs/mirai/roles/doc-${i}.md`, argv: ['approve', '--file', `docs/mirai/roles/doc-${i}.md`] }));
  const m = buildModel(facts({ run, waits: [], inbox: docs }), { now: new Date('2026-12-22T10:00:00Z') });
  assert.equal(m.rest.stop.why, 'review of BKT-61: the edge-cases launch was refused');
  assert.equal(m.rest.stop.code, 'bad-inputs');
  assert.equal(m.next.line, 'mirai show BKT-61', 'the stop\'s own way forward, not the first document');
  assert.equal(m.next.command, 'mirai show BKT-61');
  const t = renderText(m);
  assert.match(t, /run stopped: a step was refused: review of BKT-61: the edge-cases launch was refused \(the rule: bad-inputs\)\n {4}what to do: mirai show BKT-61/);
  assert.match(m.header.lines.at(-1), /stopped: a step was refused: review of BKT-61/);
  assert.match(t, /Next: mirai show BKT-61/);
  // A gate this run reached still comes first.
  const gate = buildModel(facts({ run, waits: [{ ticket: 'SAMPLE-90', kind: 'gate-plan', thisRun: true, age: 1 }], inbox: docs }), { now: new Date('2026-12-22T10:00:00Z') });
  assert.equal(gate.next.line, 'mirai approve SAMPLE-90 --plan');
  // A one-ticket run (no stop_reason): its stop_why makes it a refused stop.
  assert.equal(runStateWords({ outcome: 'stopped', stop: { kind: 'refused', why: 'review of BKT-61: x', code: 'bad-inputs' } }, 'BKT-61').state, 'stopped: review of BKT-61: x (the rule: bad-inputs)');
});

test('58h-5: /mirai report takes a run id, also when the session gives it as the ticket', () => {
  assert.deepEqual(checkCommand({ command: 'report', run_id: 'r-20261221-205724-6cbe' }).args, { command: 'report', run_id: 'r-20261221-205724-6cbe' });
  assert.deepEqual(checkCommand({ command: 'report', ticket: 'r-20261221-205724-6cbe', json: true }).args, { command: 'report', run_id: 'r-20261221-205724-6cbe', json: true });
  assert.match(checkCommand({ command: 'report', run_id: 'BKT-61' }).refused, /run_id must be a run's id/);
  assert.match(checkCommand({ command: 'report', ticket: 'BKT-61' }).refused, /doesn't take ticket/);
  assert.match(checkCommand({ command: 'show', run_id: 'r-20261221-205724-6cbe', ticket: 'BKT-61' }).refused, /doesn't take run_id/);
});

test('58h-1: the last fit before any launch: a folder that fits passes as it is; one that doesn\'t is fitted, its index told what left', async () => {
  const { fitLaunch, leftOutOf } = await import('../../src/agent/fit.js');
  const small = { 'plan.md': 'p', 'index.json': '{"files":["plan.md"]}' };
  assert.equal(fitLaunch(small), small);
  const big = text(1500);
  const folder = { 'tickets.md': big, 'adr-adr-1.md': big, 'adr-adr-2.md': big, 'index.json': JSON.stringify({ schema: 'mirai-inputs/1', files: [{ name: 'tickets.md', why: 'the set' }, 'adr-adr-1.md', 'adr-adr-2.md'] }) };
  const out = fitLaunch(folder);
  assert.ok(Object.values(out).reduce((s, t) => s + Buffer.byteLength(t), 0) <= INPUT_LIMITS.bytes);
  assert.ok(out['tickets.md'], 'a set\'s own file is required');
  const index = JSON.parse(out['index.json']);
  assert.equal(index.schema, 'mirai-inputs/1');
  assert.deepEqual(index.left_out.map((x) => x.name), ['adr-adr-2.md']);
  assert.deepEqual(leftOutOf(out), [{ name: 'adr-adr-2.md', why: 'over the input cap', bytes: big.length }]);
  assert.throws(() => fitLaunch({ 'tickets.md': text(5000) }), (e) => e.code === 'inputs-too-large');
});
