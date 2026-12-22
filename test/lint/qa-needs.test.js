import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadRegistry } from '../../src/config/registry.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { lintText } from '../../src/lint/lint.js';
import { planChecks, qaNeeds } from '../../src/run/gate-block.js';

// Unit 52 (52-30, 52-31; F64, Jet's decision 6 option A): a QA command a ticket needs is known at
// the plan gate. Kai declares it in plan@v3's "QA needs"; the lint checks the rows; the gate warns.
const REGISTRY = loadRegistry(REGISTRY_DIR);
const PLAN = readFileSync(join(REGISTRY_DIR, 'examples', 'plan.md'), 'utf8');
const PROJECT = { repos: ['.'], levels: ['unit', 'feature'], qaCommands: ['qa-import'] };
const lint = (text) => lintText(text, { source: 'PMT-31-plan.md', registry: REGISTRY, project: PROJECT });
const errors = (text) => lint(text).filter((p) => p.severity !== 'warning');
const section = (text, body) => {
  const start = text.indexOf('## QA needs\n');
  const end = text.indexOf('\n## ', start + 4);
  return `${text.slice(0, start)}## QA needs\n\n${body.trim()}\n${text.slice(end)}`;
};
const HOLIDAY = '| AC-PMT-31.2 | the holiday list at a date in 2027 | `qa-holiday-dates`: copy the test file to $(mktemp -d), set the clock there, run it there |';
const rows = (...r) => `| AC | Needs | A command like |\n|---|---|---|\n${r.join('\n')}`;

test('52-30: a v3 plan without QA needs is refused; "none" passes; a row naming an AC not in acs is refused; a v2 plan passes', () => {
  assert.deepEqual(errors(PLAN), [], 'the example plan (v4, "none") passes');
  const without = PLAN.replace(/## QA needs\n[^]*?(?=\n## Declared changes)/, '');
  assert.ok(errors(without).some((p) => p.code === 'plan-qa-needs'), 'v3 without the section');
  assert.ok(errors(section(PLAN, rows('| AC-PMT-99.1 | a state | `qa-x` |'))).some((p) => p.code === 'plan-qa-needs' && /isn't one of the plan's acs/.test(p.reason)));
  assert.ok(errors(section(PLAN, rows('| none | | |', HOLIDAY))).some((p) => /"none" must be the only row/.test(p.reason)));
  const v2 = without.replace('template: plan@v4', 'template: plan@v2');
  assert.deepEqual(errors(v2), [], 'a plan@v2 plan stays valid without it');
  // A command that doesn't exist yet is a note (a warning), never an error.
  const missing = lint(section(PLAN, rows(HOLIDAY)));
  assert.ok(missing.some((p) => p.code === 'plan-qa-command' && p.severity === 'warning' && /qa-holiday-dates/.test(p.reason)));
  assert.deepEqual(missing.filter((p) => p.severity !== 'warning'), []);
});

test('52-31: the gate warns for a missing command, says "checks with" for an existing one, nothing for none', () => {
  const withRows = section(PLAN, rows(HOLIDAY, '| AC-PMT-31.1 | a team imported from a CSV | `qa-import` |'));
  assert.deepEqual(qaNeeds(withRows).map((q) => [q.ac, q.name]), [['AC-PMT-31.2', 'qa-holiday-dates'], ['AC-PMT-31.1', 'qa-import']]);
  const lines = planChecks(withRows, { qaCommands: ['qa-import'] });
  assert.ok(lines.includes('- AC-PMT-31.2 needs a QA command like `qa-holiday-dates` (the holiday list at a date in 2027). It doesn\'t exist yet: add it before the build (.mirai/config.toml, [[testing.levels]] with qa_command = true), commit it on the integration branch (in a service that already runs a level, no red team is needed). Until then the ticket waits (needs-setup) and isn\'t built.'), lines.join('\n'));
  assert.ok(lines.includes('- QA checks AC-PMT-31.1 with `qa-import`'));
  assert.equal(planChecks(PLAN, { qaCommands: [] }).filter((l) => /QA (checks|command)/.test(l)).length, 0, 'nothing for none');
  assert.equal(planChecks(withRows).filter((l) => /QA (checks|command)/.test(l)).length, 0, 'no config known: nothing said');
});
