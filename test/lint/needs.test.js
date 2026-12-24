import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { sharedFileProblems } from '../../src/agent/shared-files.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { loadRegistry } from '../../src/config/registry.js';
import { lintText, parseDocument } from '../../src/lint/lint.js';
import { citations, holdsName, needsProblems } from '../../src/lint/needs.js';
import { graphProblems } from '../../src/lint/graph.js';
import { incrementalInputs } from '../../src/verify/run.js';
import { EXAMPLE_CODE } from '../helpers/docs-fixtures.js';
import { gitIn, tempDir } from '../tests/run-fixture.js';

// Unit 58j (58j-P1): tickets say what they need and who makes it; the documents above them ask for
// what a ticket has to cite. An invoices set, so the rules aren't only the rehearsal's cases.

const registry = loadRegistry(REGISTRY_DIR);
const codes = (ps) => ps.map((p) => p.code);

const HEAD = '| AC | Way in | Calls | Data | Permission | Made by |\n|---|---|---|---|---|---|\n';
const story = (id, { after = [], files = [], fr = 'FR-1', needs = null, acs, notes = 'Nothing more.', template = 'story@v5', adr = [] }) => `---
id: ${id}
type: story
template: ${template}
repo: "."
risk: normal
size: M
order: 1
verify: "A clerk opens the page and sees it."
covers_fr: [${fr}]
covers_ac: []
governed_by: [${adr.join(', ')}]
after: [${after.join(', ')}]
epic: INV-1
files_likely: [${files.join(', ')}]
---
# ${id}: a slice of the invoices work

## Description

A clerk works with invoices, end to end, on this slice of the feature.

## Acceptance criteria

${acs}
${needs === null ? '' : `\n## Needs\n\n${HEAD}${needs}\n`}
## Boundaries

Not applicable — nothing nearby changes.

## References

Not applicable — the PRD says it all.

## Notes

${notes}
`;
const ac = (id, given, when, then, evidence = 'screen') => `- AC-${id}: A named behaviour\n  - Given ${given}\n  - When ${when}\n  - Then ${then}\n  - Evidence: ${evidence}`;

const LIST = { acs: `${ac('INV-2.1', 'a clerk', 'they open "Invoices" in the main menu', 'the "Invoices" page lists every invoice, each with a link "Open"')}\n${ac('INV-2.2', 'a fresh test database', 'the seeders run', 'the invoice "INV-100" exists, and the clerk role holds `invoices.read`', 'test feature:InvoiceSeedTest')}`,
  needs: '| AC-INV-2.1 | "Invoices" in the main menu | `GET /api/invoices` | invoice "INV-100" | `invoices.read` | way in: `src/menu.js` › "Invoices"; calls: `src/routes.js` › "/api/invoices"; data: AC-INV-2.2; permission: AC-INV-2.2 |' };
const SEND = { after: ['INV-2'], fr: 'FR-2', acs: ac('INV-3.1', 'the invoice "INV-100"', 'the clerk chooses "Send" and `POST /api/invoices/{invoice}/send` answers', 'the invoice shows "Sent"'),
  needs: '| AC-INV-3.1 | link "Open" on the list | `POST /api/invoices/{id}/send` | invoice "INV-100" | `invoices.read` | way in: AC-INV-2.1; calls: AC-INV-3.1; data: AC-INV-2.2; permission: AC-INV-2.2 |' };
const PRD = parseDocument('---\nid: p\ntype: prd\n---\n# P\n\n## Who may do what\n\n| Action | Who may | Others get |\n|---|---|---|\n| See invoices (FR-1) | everyone | the same |\n| Send an invoice (FR-2) | a clerk | a refusal |\n', 'prd.md');
const CODE = { 'src/menu.js': 'items = ["Invoices"]', 'src/routes.js': 'get("/api/invoices", list)' };
const repo = { text: (p) => CODE[p] ?? null, exists: (p) => (Object.hasOwn(CODE, p) ? 'file' : null) };
const setOf = (specs) => Object.entries(specs).map(([id, s]) => {
  const doc = parseDocument(story(id, s), `tickets/${id}.md`);
  return { path: `tickets/${id}.md`, value: doc.value, doc };
});
const problems = (specs, o = {}) => {
  const all = setOf(specs);
  return needsProblems({ tickets: all, all, prd: PRD, repo, ...o });
};
const own = (id, s) => lintText(story(id, s), { source: `tickets/${id}.md`, registry }).filter((p) => p.severity === 'error');

test('58j-P1: a true set passes, in each ticket and as a set', () => {
  assert.deepEqual(own('INV-2', LIST), []);
  assert.deepEqual(own('INV-3', SEND), []);
  assert.deepEqual(problems({ 'INV-2': LIST, 'INV-3': SEND }), []);
});

test('58j-P1 rule 1: a row per screen and endpoint criterion, no empty, filler, long or unnamed cell, a screen has a way in; v4 stays valid', () => {
  assert.deepEqual(codes(own('INV-2', { ...LIST, needs: null })), ['ticket-needs']);
  assert.deepEqual(own('INV-2', { ...LIST, needs: null, template: 'story@v4' }), []);
  const bad = (from, to) => own('INV-2', { ...LIST, needs: LIST.needs.replace(from, to) }).map((p) => p.reason).join('\n');
  assert.match(bad('"Invoices" in the main menu |', '|'), /"way in" is empty/);
  for (const filler of ['n/a', 'existing', 'as needed', 'see above', 'TBD']) assert.match(bad('invoice "INV-100"', filler), /names nothing/, filler);
  assert.match(bad('invoice "INV-100"', `"INV-100" ${'and more '.repeat(8)}`), /at most 15/);
  assert.match(bad('invoice "INV-100"', 'some invoice'), /puts no name in quotes/);
  assert.match(bad('"Invoices" in the main menu', 'none'), /nobody gets there/);
  assert.match(bad('permission: AC-INV-2.2', 'permission: the seeders'), /neither a criterion nor a file/);
  assert.match(bad('; permission: AC-INV-2.2', ''), /who makes its permission/);
  assert.match(bad('AC-INV-2.1 |', 'AC-INV-2.9 |'), /has no row in Needs/);
  // A ticket whose criteria are all internal needs no table.
  assert.deepEqual(own('INV-4', { acs: ac('INV-4.1', 'a sent invoice', 'the job runs', 'one line is written', 'test unit:JobTest') }), []);
});

test('58j-P1 rule 2: a well-formed "made by" that isn\'t true is refused: only its Given has the name, another route or method, a file without it', () => {
  const send = (from, to) => problems({ 'INV-2': LIST, 'INV-3': { ...SEND, needs: SEND.needs.replace(from, to) } }).map((p) => `${p.code} ${p.reason}`).join('\n');
  // The ticket's own criterion starts from the invoice; it doesn't make it.
  assert.match(send('data: AC-INV-2.2', 'data: AC-INV-3.1'), /graph-needs-cite .*"INV-100" \(its data\) isn't what AC-INV-3\.1 delivers/);
  assert.match(send('way in: AC-INV-2.1', 'way in: AC-INV-2.2'), /"Open" \(its way in\)/);
  assert.match(send('`POST /api/invoices/{id}/send`', '`GET /api/invoices/{id}/send`'), /its calls/);
  assert.match(send('`POST /api/invoices/{id}/send`', '`POST /api/invoices`'), /its calls/);
  assert.match(send('data: AC-INV-2.2', 'data: AC-INV-9.1'), /which no ticket has/);
  const list = (from, to) => problems({ 'INV-2': { ...LIST, needs: LIST.needs.replace(from, to) } }).map((p) => p.reason).join('\n');
  assert.match(list('`src/menu.js` › "Invoices"', '`src/menu.js` › "Invoice list"'), /doesn't contain "Invoice list"/);
  assert.match(list('`src/menu.js` › "Invoices"', '`src/nav.js` › "Invoices"'), /isn't in the project/);
  // A file that really holds a name, but not this one.
  assert.match(list('`src/menu.js` › "Invoices"', '`src/routes.js` › "list"'), /"Invoices" \(its way in\)/);
});

test('58j-P1 rule 3: a limited requirement names its permission; a ticket with an open one too isn\'t flagged for it', () => {
  const none = SEND.needs.replace('`invoices.read`', 'none').replace('; permission: AC-INV-2.2', '');
  assert.deepEqual(codes(problems({ 'INV-2': LIST, 'INV-3': { ...SEND, needs: none } })), ['graph-needs-permission']);
  assert.deepEqual(problems({ 'INV-2': { ...LIST, needs: LIST.needs.replace('`invoices.read`', 'none').replace('; permission: AC-INV-2.2', '') } }), [], 'FR-1 is for everyone');
});

test('58j-P1 rules 2 and 4: whoever makes what a ticket needs is in its after; when that closes a cycle, it is a question for Vera, not an error', () => {
  assert.ok(codes(problems({ 'INV-2': LIST, 'INV-3': { ...SEND, after: [] } })).every((c) => c === 'graph-needs-after'));
  const mailer = { files: ['src/InvoiceMailer.js'], acs: ac('INV-5.1', 'a sent invoice', 'the job runs', 'one mail goes out', 'test unit:MailTest') };
  const named = { ...SEND, notes: 'It hands the mail to InvoiceMailer.' };
  assert.deepEqual(codes(problems({ 'INV-2': LIST, 'INV-3': named, 'INV-5': mailer })), ['graph-needs-after']);
  assert.deepEqual(problems({ 'INV-2': LIST, 'INV-3': { ...named, after: ['INV-2', 'INV-5'] }, 'INV-5': mailer }), []);
  const cycle = problems({ 'INV-2': LIST, 'INV-3': named, 'INV-5': { ...mailer, after: ['INV-3'] } });
  assert.deepEqual(cycle.map((p) => [p.code, p.severity]), [['graph-question', 'warning']]);
  // In the code already: nobody has to make it.
  assert.deepEqual(problems({ 'INV-2': LIST, 'INV-3': named, 'INV-5': mailer }, { repo: { ...repo, exists: () => 'file' } }), []);
});

test('58j-P1 rule 5: one file, no order: an error, unless both only add their own lines; the build holds them to it', () => {
  const two = (a, b) => {
    const all = setOf({ 'INV-2': { ...LIST, files: ['src/routes.js'], ...a }, 'INV-3': { ...SEND, after: [], files: ['src/routes.js'], ...b } });
    return graphProblems({ epicId: 'INV-1', track: 'standard', tickets: all.map((t) => ({ ...t, ownAcs: 1 })), all, items: null }).filter((p) => p.code === 'graph-files').map((p) => p.severity);
  };
  const note = { notes: 'Shared file: src/routes.js: only adds its own lines' };
  assert.deepEqual(two({}, {}), ['error']);
  assert.deepEqual(two({ template: 'story@v4' }, {}), ['warning']);
  assert.deepEqual(two(note, {}), ['error'], 'one ticket alone can\'t promise it');
  assert.deepEqual(two(note, note), []);

  const root = tempDir('shared');
  const git = gitIn(root, root);
  git('init', '-q', '-b', 'main');
  mkdirSync(dirname(join(root, 'src/routes.js')), { recursive: true });
  writeFileSync(join(root, 'src/routes.js'), 'one\ntwo\n');
  git('add', '-A');
  git('commit', '-qm', 'base');
  const base = git('rev-parse', 'HEAD');
  const env = { PATH: '/usr/bin:/bin', HOME: root };
  const check = () => sharedFileProblems({ root, env, base, ticketText: story('INV-2', { ...LIST, ...note }) });
  writeFileSync(join(root, 'src/routes.js'), 'one\nmine\ntwo\n');
  assert.deepEqual(check(), []);
  writeFileSync(join(root, 'src/routes.js'), 'one\ntwo, changed\n');
  assert.deepEqual(check().map((p) => [p.path, p.removed]), [['src/routes.js', 1]]);
  assert.deepEqual(sharedFileProblems({ root, env, base, ticketText: story('INV-2', LIST) }), []);
});

test('58j-P1 rule 6: an open point left in a ticket', () => {
  assert.deepEqual(codes(problems({ 'INV-2': { ...LIST, notes: 'Open: may a clerk send twice?' } })), ['graph-open']);
  assert.deepEqual(codes(problems({ 'INV-2': { ...LIST, notes: 'A clerk may send (open) Q-3.' } })), ['graph-open']);
});

test('58j-P1: names and citations as people write them', () => {
  assert.ok(holdsName('when they call `POST /api/teams/:team/roles`', 'POST /api/teams/{id}/roles'));
  assert.ok(!holdsName('GET /api/teams/{id}/roles', '/api/teams'));
  assert.ok(!holdsName('holds tasks.update.all', 'tasks.update'));
  assert.deepEqual(citations('way in: AC-A-1.2; `db/Seeder.php` › "Demo team"; the owner'), [{ part: 'way in', ac: 'AC-A-1.2' }, { part: null, path: 'db/Seeder.php', name: 'Demo team' }, { part: null, bad: 'the owner' }]);
});

test('58j-P1: 58i\'s rehearsal set, on the new template: the gaps its lint passed are named', async () => {
  const { seedFiles, ticketDoc } = await import('../probes/rehearsal58i/docs.mjs');
  const { TICKETS } = await import('../probes/rehearsal58i/tickets.mjs');
  const titles = {};
  for (const [p, t] of Object.entries(seedFiles())) if (/decisions\//.test(p)) titles[/ADR-\d{4}/.exec(t)?.[0]] = /^# (.+)$/m.exec(t)?.[1] ?? '';
  const all = TICKETS.map(([k]) => {
    const doc = parseDocument(ticketDoc(k).replace(/^template: .*$/m, 'template: story@v5'), `tickets/${k}.md`);
    return { path: `tickets/${k}.md`, value: doc.value, doc, ownAcs: 1 };
  });
  const set = needsProblems({ tickets: all, all, repo: { text: () => null, exists: () => null }, adrTitle: (a) => titles[a] });
  const said = (code) => set.filter((p) => p.code === code).map((p) => p.reason).join('\n');
  for (const k of ['606', '608', '610', '615']) assert.match(said('graph-needs-after'), new RegExp(`SAMPLE-${k} names PermissionService, which SAMPLE-603`), k);
  assert.match(said('graph-question'), /SAMPLE-601 names PermissionService/);
  assert.match(said('graph-open'), /SAMPLE-614/);
  const files = graphProblems({ epicId: all[0].value.epic, track: 'standard', tickets: all, all, items: null }).filter((p) => p.code === 'graph-files');
  assert.ok(files.some((p) => p.severity === 'error' && /SAMPLE-605, SAMPLE-613 all list .*RolesScreen/.test(p.reason)));
  const rowless = all.filter((t) => lintText(t.doc.text, { source: t.path, registry }).some((p) => p.code === 'ticket-needs')).map((t) => t.value.id);
  for (const k of ['605', '607', '609', '611', '613', '615', '618', '619']) assert.ok(rowless.includes(`SAMPLE-${k}`), k);
});

test('58j-P1: the PRD, HLD, LLD and note ask for it from their new version on, and older ones stay valid', () => {
  const read = (n) => readFileSync(join(REGISTRY_DIR, 'examples', `${n}.md`), 'utf8');
  const errors = (text) => lintText(text, { registry }).filter((p) => p.severity === 'error').map((p) => p.code);
  const drop = (text, name) => text.replace(new RegExp(`\\n## ${name}\\n[^]*?(?=\\n## )`), '');
  for (const [doc, section, code] of [['prd', 'Who may do what', 'prd-who'], ['hld', 'Screens', 'hld-screens'], ['tech-note', 'Screens', 'tech-note-screens']]) {
    const text = read(doc);
    assert.deepEqual(errors(text), [], doc);
    assert.deepEqual(errors(drop(text, section)), [code], doc);
    assert.deepEqual(errors(drop(text, section).replace(`${doc}@v2`, `${doc}@v1`)), [], `${doc}@v1`);
  }
  for (const doc of ['story', 'bug']) assert.deepEqual(errors(read(doc)), [], doc);
  // A project's own templates, approved before this: the section isn't in them, so nothing asks for it.
  const theirs = { ...registry, documentTypes: Object.fromEntries(Object.entries(registry.documentTypes).map(([n, d]) => [n, { ...d, optional_sections: (d.optional_sections ?? []).filter((x) => !['Needs', 'Screens'].includes(x)), required_sections: d.required_sections.filter((x) => x !== 'Who may do what') }])) };
  for (const [doc, section] of [['prd', 'Who may do what'], ['hld', 'Screens'], ['tech-note', 'Screens'], ['story', 'Needs'], ['bug', 'Needs']]) assert.deepEqual(lintText(drop(read(doc), section), { registry: theirs }).filter((p) => p.severity === 'error'), [], `${doc}, their template`);
  const prd = read('prd');
  assert.deepEqual(errors(prd.replace(/^\| See the team's overdue.*\n/m, '')), ['prd-who']);
  assert.deepEqual(errors(prd.replace(/^- First due date.*\n/m, '')), ['prd-who']);
  assert.deepEqual(errors(read('hld').replace('| exists today |\n', '| tbd |\n')), ['hld-data']);
  assert.deepEqual(errors(read('lld')), []);
  assert.deepEqual(errors(read('lld').replace('| the team lead | none |', '| `tasks.lead` | none |')), ['lld-who']);
});

test('58j-P1: Vera\'s second round has a diff of every file that changed, a new false Needs row in a ticket included', () => {
  const before = { 'ticket-inv-3.md': story('INV-3', SEND), 'ticket-inv-2.md': story('INV-2', LIST), 'upstream-hld.md': 'a\nb\n', 'checklist.md': 'x' };
  const now = { ...before, 'ticket-inv-3.md': story('INV-3', { ...SEND, needs: SEND.needs.replace('data: AC-INV-2.2', 'data: AC-INV-3.1') }), 'upstream-hld.md': 'a\nc\n', 'checklist.md': 'y' };
  const i = incrementalInputs({ text: 'epic\n', files: before, entry: { round: 1, findings: [] } }, 'epic\n', Object.fromEntries(Object.entries(now).map(([n, text]) => [n, { text }])));
  assert.match(i.diff, /=== ticket-inv-3\.md\n- .*data: AC-INV-2\.2.*\n\+ .*data: AC-INV-3\.1/);
  assert.match(i.diff, /=== upstream-hld\.md\n- 2: b\n\+ 2: c/);
  assert.doesNotMatch(i.diff, /ticket-inv-2|checklist/);
});

test('58j-P1: the example set agents copy from has true Needs rows, on the newest template', () => {
  const read = (n) => readFileSync(join(REGISTRY_DIR, 'examples', n), 'utf8');
  const tickets = Object.fromEntries(readdirSync(join(REGISTRY_DIR, 'examples', 'tickets')).map((f) => [`tickets/${f}`, read(`tickets/${f}`)]));
  const root = tempDir('example');
  for (const [p, body] of Object.entries(EXAMPLE_CODE)) {
    mkdirSync(dirname(join(root, p)), { recursive: true });
    writeFileSync(join(root, p), body);
  }
  for (const [source, text] of Object.entries(tickets)) assert.deepEqual(lintText(text, { source, registry }), [], source);
  const set = (o = {}) => lintText(read('epic.md'), { registry, linked: { 'prd.md': read('prd.md'), 'brief.md': read('brief.md') }, tickets, repo: root, ...o });
  assert.deepEqual(set(), []);
  writeFileSync(join(root, 'app/Policies/TaskPolicy.php'), '<?php');
  assert.ok(set().some((p) => p.code === 'graph-needs-cite' && /TaskPolicy\.php doesn't contain "lead"/.test(p.reason)));
});
