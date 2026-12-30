import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

import { loadRegistry } from '../../src/config/registry.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { lintText } from '../../src/lint/lint.js';
import { epicBranchName, ticketPatternMatches } from '../../src/epic/flow.js';

// Unit 53 (53-5): the epic's `branches` flow, its decision item, and a started epic's fixed flow.
const REGISTRY = loadRegistry(REGISTRY_DIR);
const read = (rel) => readFileSync(join(REGISTRY_DIR, rel), 'utf8');
const EPIC = read('examples/epic.md');
const PRD = read('examples/prd.md');
const TICKETS = Object.fromEntries(readdirSync(join(REGISTRY_DIR, 'examples', 'tickets')).sort().map((f) => [`tickets/${f}`, read(`examples/tickets/${f}`)]));
const lint = (text, o = {}) => lintText(text, { source: 'docs/mirai/due-dates/epic-due-dates.md', registry: REGISTRY, project: { repos: ['.'] }, linked: { 'prd.md': PRD }, tickets: TICKETS, ...o }).filter((p) => p.severity === 'error');
const codes = (ps) => ps.map((p) => `${p.code}: ${p.reason}`);
const swap = (text, from, to) => {
  assert.ok(text.includes(from), `no ${JSON.stringify(from)}`);
  return text.replace(from, to);
};
const direct = swap(EPIC, 'branches: epic\n', 'branches: direct\n');
const decided = (text) => swap(text, '### Decisions for you\n\n', '### Decisions for you\n\n1. Branches direct: the reviewers merge each ticket MR themselves (the epic branch is the default).\n');

test('53-5: the default is the epic branch; the example lints clean with it, and without the field', () => {
  assert.deepEqual(codes(lint(EPIC)), []);
  assert.deepEqual(codes(lint(swap(EPIC, 'branches: epic\n', ''))), []);
  assert.match(read('templates/epic.md'), /^branches: epic$/m, 'the template names the field');
  assert.match(read('templates/epic.md'), /branches: direct/);
  assert.match(read('templates/epic-checklist.md'), /branches: direct/);
  assert.equal(REGISTRY.documentTypes.epic.template_version, 4);
});

test('53-5: direct needs an item under "Decisions for you"; with together it is an error; a bad value is refused', () => {
  assert.ok(codes(lint(direct)).some((c) => /^epic-decision: branches: direct, but "Decisions for you" doesn't ask you/.test(c)), codes(lint(direct)).join('\n'));
  assert.deepEqual(codes(lint(decided(direct))), []);
  const together = swap(decided(direct), 'release: per-ticket\n', 'release: together\n');
  assert.ok(codes(lint(together)).some((c) => /^epic-branches: release: together goes live from the epic branch/.test(c)), codes(lint(together)).join('\n'));
  assert.ok(lint(swap(EPIC, 'branches: epic\n', 'branches: sideways\n')).some((p) => p.code === 'enum'));
});

test('F359: a direct item that cites no request, or names no wait, is a warning; with both, or on the epic branch, nothing', () => {
  const warned = (line, epic = direct) => lintText(swap(epic, '### Decisions for you\n\n', `### Decisions for you\n\n${line}\n`), { source: 'e.md', registry: REGISTRY, project: { repos: ['.'] }, linked: { 'prd.md': PRD }, tickets: TICKETS }).filter((p) => p.code === 'epic-decision').map((p) => `${p.severity}: ${p.reason}`);
  const want = [/^warning: the item on branches: direct doesn't say where you asked for it, or that a run waits for you$/];
  for (const line of ['1. Branches direct: six merges of yours.', '1. Branches direct (Q-4): six merges of yours.', '1. Branches direct: an unattended run stops at each ticket until you merge it.', '1. Branches direct: six merges of yours.\n2. SAMPLE-51 (Q-4): it waits for the queue.']) {
    const got = warned(line);
    assert.equal(got.length, 1, line);
    assert.match(got[0], want[0]);
  }
  assert.deepEqual(warned('1. Branches direct (Q-4): an unattended run stops at each ticket until you merge it.'), []);
  assert.deepEqual(warned('1. Branches direct, "I merge each one myself": an unattended run waits at each ticket for your merge.'), []);
  assert.deepEqual(warned('1. Branches direct, each ticket its own merge.\n   - Asked for in Q-4.\n   - An unattended run stops at each ticket until you merge it.'), [], 'the item with its sub-bullets');
  assert.deepEqual(warned('1. Not direct: the default.', EPIC), []);
});

test('53-5: once the epic\'s branch record fixed the flow, a changed field is an error naming the branch', () => {
  const epicFlow = (id) => (id === 'SAMPLE-50' ? { flow: 'epic', branch: 'epic/SAMPLE-50' } : null);
  const ps = codes(lint(decided(direct), { epicFlow }));
  assert.ok(ps.some((c) => /^epic-branches: the epic's flow is epic, fixed by epic\/SAMPLE-50's record when its first ticket started; the file now says direct/.test(c)), ps.join('\n'));
  assert.deepEqual(codes(lint(EPIC, { epicFlow })), []);
});

test('53-6: the epic branch name: {epic} required, never the integration branch, never a ticket branch', () => {
  const config = (p, t = 'feature/{ticket}-{slug}') => ({ git: { integration_branch: 'main', epic_branch_pattern: p, branch_pattern: t } });
  assert.equal(epicBranchName({ git: { integration_branch: 'main' } }, 'BKT-50'), 'epic/BKT-50');
  assert.throws(() => epicBranchName(config('epics/all'), 'BKT-50'), (e) => e.code === 'bad-branch' && /\{epic\}/.test(e.message));
  assert.throws(() => epicBranchName(config('{epic}'), 'main'), (e) => /names the integration branch/.test(e.message));
  assert.throws(() => epicBranchName(config('feature/{epic}-x'), 'BKT-50'), (e) => /could also be a ticket's branch/.test(e.message));
  assert.equal(ticketPatternMatches('feature/{ticket}-{slug}', 'epic/BKT-50'), false);
});
