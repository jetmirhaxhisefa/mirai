import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { mintLaunchToken } from '../../src/agent/requests.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { frameworkDefaults } from '../../src/config/defaults.js';
import { writeToken } from '../../src/sign/token.js';
import { verifierLines } from '../../src/verify/gate.js';
import { notRead, pointsOf, SET_QUESTION, setInputs, setReading } from '../../src/verify/reader.js';
import { runVerify, verifySubject } from '../../src/verify/run.js';
import { epicRepo } from '../helpers/epic.js';
import { needsTest } from '../helpers/needs.js';
import { point, readingClaude } from '../helpers/plain-reader.js';

// Unit 58j: the plain reader of a ticket set. What the first version refused was the form of right answers,
// and the stand-ins were too tidy to show it; these answer as agents do.

const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');
const read = (n) => readFileSync(join(REGISTRY_DIR, 'examples', n), 'utf8');
const D = 'docs/mirai/due-dates';
const DOCS = {
  ...Object.fromEntries(['prd', 'brief', 'interview', 'tech-note'].map((n) => [`${D}/${n}.md`, read(`${n}.md`)])), [`${D}/epic-due-dates.md`]: read('epic.md'),
  ...Object.fromEntries(readdirSync(join(REGISTRY_DIR, 'examples', 'tickets')).map((f) => [`${D}/tickets/${f}`, read(`tickets/${f}`)])),
  'app/Http/Controllers/TaskController.php': '<?php\nclass TaskController {\n  // no due date yet\n}\n',
};
const repo = () => {
  const f = epicRepo({ docs: DOCS });
  return { ...f, epic: join(f.root, D, 'epic-due-dates.md') };
};

test('58j: a point counts however it is written; only a quote that isn\'t in its file drops it, and never the others', () => {
  const f = repo();
  const { textOf } = setInputs(verifySubject({ cwd: f.root, env: f.env, file: f.epic }));
  const ok = (o) => pointsOf({ points: [point(o)] }, textOf).points.length;
  for (const o of [{}, { line: 21 }, { line: '21-24' }, { line: 'around line 21' }, { file: 'SAMPLE-52.md' }, { file: `${D}/tickets/SAMPLE-52.md` }, { file: './ticket-sample-52.md' }, { file: 'tickets/SAMPLE-52.md:21' }, { file: '`tickets/SAMPLE-52.md`' }, { quote: 'A due date\n  in the past is "refused"' }, { file: 'app/Http/Controllers/TaskController.php', quote: '// no due date yet' }, { consequence: undefined, certainty: undefined }]) assert.equal(ok(o), 1, JSON.stringify(o));
  for (const o of [{ quote: 'A due date in the future is refused' }, { file: 'tickets/SAMPLE-99.md' }, { file: '../../etc/passwd', quote: 'root' }, { quote: '' }]) assert.equal(ok(o), 0, JSON.stringify(o));
  const mixed = pointsOf({ points: [point(), point({ quote: 'invented' }), 'not a point', point({ file: 'prd.md', quote: 'FR-6' })] }, textOf);
  assert.deepEqual([mixed.points.length, mixed.dropped.length], [2, 1]);
  assert.equal(mixed.points[0].line, read('tickets/SAMPLE-52.md').split('\n').findIndex((l) => l.startsWith('# A due date')) + 1, 'the line MIRAI found');
  for (const none of [null, {}, { points: 'none' }]) assert.equal(pointsOf(none, textOf), null);
  assert.deepEqual(pointsOf({ points: [] }, textOf), { points: [], dropped: [] });
});

test('58j: whether it read: the tickets, the epic, the PRD, the design, the brief and some code, in the input folder or the project; what it said doesn\'t matter', () => {
  const needed = [{ name: 'prd.md', path: `${D}/prd.md` }, { name: 'epic.md', path: `${D}/epic-due-dates.md` }];
  const code = (n) => n.startsWith('app/');
  const missing = (opened) => notRead({ opened, root: '/p', needed, code });
  assert.deepEqual(missing(['/l/input/prd.md', '/l/input/epic.md', '/p/app/x.php']), []);
  assert.deepEqual(missing([`/p/${D}/prd.md`, `${D}/epic-due-dates.md`, 'app/x.php']), []);
  assert.deepEqual(missing(['/l/input/prd.md', '/p/app/x.php']), ['epic.md']);
  assert.deepEqual(missing(['/l/input/prd.md', '/l/input/epic.md']), ['any of the code']);
  // An ADR, the interview or a context file may stay closed; the PRD, the design (on the standard track the
  // technical note is all of it), the brief, the epic and every ticket may not.
  const f = epicRepo({ docs: { ...DOCS, [`${D}/hld.md`]: read('hld.md'), [`${D}/lld.md`]: read('lld.md'), 'docs/decisions/ADR-0001-reminder-queue.md': read('adr.md'), '.mirai/context/business.md': read('context/business.md') } });
  const subject = verifySubject({ cwd: f.root, env: f.env, file: join(f.root, D, 'epic-due-dates.md') });
  const { inputs } = setInputs(subject);
  const closed = (...names) => setReading(subject).read({ structured: { points: [] }, opened: [...Object.keys(inputs).filter((n) => !names.includes(n)).map((n) => `/l/input/${n}`), join(f.root, 'app/Http/Controllers/TaskController.php')] });
  const free = ['adr-0001.md', 'context-business.md', 'interview.md'];
  for (const n of free) assert.ok(inputs[n], `${n} is given`);
  assert.deepEqual(closed(...free), { findings: [], dropped: [] });
  for (const n of ['prd.md', 'hld.md', 'lld.md', 'tech-note.md', 'brief.md', 'epic.md', 'ticket-sample-57.md']) assert.equal(closed(n).problem, `it didn't open ${n}`);
  // A new project has no code yet: nothing to open, so nothing is missing.
  const codeOf = (docs) => setInputs(verifySubject({ ...(({ root, env }) => ({ cwd: root, env, file: join(root, D, 'epic-due-dates.md') }))(epicRepo({ docs })) })).code;
  assert.equal(codeOf(Object.fromEntries(Object.entries(DOCS).filter(([p]) => !p.startsWith('app/')))), null);
  assert.equal(codeOf(DOCS)('app/Http/Controllers/TaskController.php'), true);
  assert.equal(codeOf(DOCS)('.mirai/framework/bin/mirai.js'), false, 'the tool isn\'t the app');
});

launchTest('58j: a set through MIRAI\'s real launcher: the question word for word, every document in the input folder, a neutral agent; one that skipped the PRD is replaced; no point found is a result', async () => {
  const f = repo();
  writeToken(f.env, `sk-ant-oat01-${'Ag3_-k'.repeat(16)}`);
  const go = (claude, o = {}) => runVerify({ cwd: f.root, env: f.env, file: f.epic, launchToken: mintLaunchToken(), nextToken: () => mintLaunchToken(), launchOptions: { claude: claude.path, status: async () => ({ state: 'green', blocker_seen: null, changed: [] }), check: () => [] }, ...o });
  const code = 'app/Http/Controllers/TaskController.php';
  const lazy = readingClaude([{ points: [] }, { points: [] }], { code, skip: 'prd.md' });
  const r0 = await go(lazy);
  assert.deepEqual([r0.outcome, r0.entry], ['unreadable', null]);
  assert.match(r0.why, /it didn't open prd\.md/);
  assert.equal(readFileSync(join(lazy.dir, 'n'), 'utf8').trim(), '2');
  const claude = readingClaude([{ points: [point(), point({ certainty: 'possible' })] }], { code });
  const r = await go(claude);
  assert.equal(r.outcome, 'checked', r.why);
  assert.deepEqual([r.entry.must_fix, r.entry.suggestions, r.entry.reader], [1, 1, true]);
  const args = readFileSync(join(claude.dir, 'seen', 'args0'), 'utf8');
  assert.match(args, /^mirai-reader$/m);
  assert.match(args, new RegExp(`^${frameworkDefaults().models.deep}$`, 'm'), 'the read-epic step, deep');
  assert.doesNotMatch(args, /You are Vera|\[vera\]/);
  assert.ok(args.includes(SET_QUESTION), 'the question reaches the agent word for word');
  const lines = (e) => verifierLines({ state: 'pass', entry: e }).join('\n');
  assert.match(lines(r.entry), /2 points, 1 of them sure[^]*in the product: The builder picks one/);
  assert.match(lines({ ...r.entry, findings: [], must_fix: 0 }), /read by a fresh agent, no point found/);
});
