import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadRegistry } from '../../src/config/registry.js';
import { checkConfig } from '../../src/config/load.js';
import { parseToml } from '../../src/config/toml.js';
import { e2eLevelFolder, e2eLevelOf, e2ePathsFromLevel, e2eRoots, isE2ePath } from '../../src/config/e2e.js';
import { draftText, draftValue } from '../../src/detect/draft.js';
import { testConfigCheck } from '../../src/doctor/checks.js';
import { decide } from '../../src/launch/hook.js';
import { E2E_TEMPLATE, E2E_TOOLS, e2eTemplate, launchPolicy, mcpPolicyTools, mcpTools, qaTemplate, renderStrict, strictTemplate, WRITE_DENIED_RULES } from '../../src/launch/strict.js';
import { lintText } from '../../src/lint/lint.js';
import { COMMANDS, checkCommand } from '../../src/mcp/tools/commands.js';
import { e2eCases } from '../../src/redteam/cases-e2e.js';
import { unitsFor } from '../../src/redteam/run.js';
import { floorCheck } from '../../src/redteam/static.js';
import { e2ePathsText, proposedE2ePaths } from '../../src/setup/e2e-paths.js';
import { changeOf, classify, protectionRules } from '../../src/trust/protected.js';
import { redRows, rowCounts, testRows } from '../../src/agent/tdd.js';
import { PLAN_TEXT } from '../proofs/fixture.js';
import { checkDocs, realInput } from '../docs/coverage.js';
import { gitIn, tempDir } from '../tests/run-fixture.js';

// Unit 51: T3 (E2E protection: setup, the templates, the hook, MIRAI's classify), T4 (the plan lint),
// T10 (the docs, the session list), and the red team's E2E cases.

const REPO = new URL('../../registry', import.meta.url).pathname;
const FACTS = {
  checkout: '/Users/dev/Projects/app', home: '/Users/dev', miraiHome: '/Users/dev/Library/Application Support/mirai',
  repoHome: '/Users/dev/Library/Application Support/mirai/app-0123456789ab', trustDir: '/Users/dev/Library/Application Support/mirai/app-0123456789ab/trust/abc',
  launchDir: '/Users/dev/Library/Application Support/mirai/app-0123456789ab/launches/L1', scratchDir: '/private/tmp/mirai-0a1b2c3d', envFiles: ['.env'], tracked: [],
  hooksPaths: [], userDirs: [], uid: 501, hookCommand: '"/usr/local/bin/node" "/x/hook.js" "/x/policy.json" abc',
};
const LEVELS = [
  { name: 'unit', service: 'app', command: ['php', 'artisan', 'test'] },
  { name: 'e2e', service: 'e2e', command: ['npx', 'playwright', 'test'], adapter: 'playwright', report_root: 'e2e/tests' },
  { name: 'qa-explore', service: 'e2e', command: ['node'], run: 'oneoff', script: true },
];
const CFG = { compose: { files: ['compose.yaml'], env_file: '.env.testing' }, testing: { levels: LEVELS, e2e_paths: ['e2e/tests/**'] } };
const registry = () => loadRegistry(REPO);
const base = (mode = 'read-only', config = CFG) => strictTemplate({ registry: registry(), config, mode });
const rules = (config = CFG) => protectionRules(registry(), config).rules;
const ivyE2e = (config = CFG) => e2eTemplate(base('read-only', config), { agent: 'mirai-qa-e2e', config, rules: rules(config) });
const TRUST = { manifestSha256: 'a'.repeat(64) };
const call = (tool, path, extra = {}) => ({ tool_name: tool, tool_input: { file_path: path, ...(tool === 'Write' ? { content: 'x' } : tool === 'Edit' ? { old_string: 'a', new_string: 'b' } : {}), ...extra }, cwd: FACTS.checkout });
const co = (p) => `${FACTS.checkout}/${p}`;

// ---- T3: protection -------------------------------------------------------------------------

test('51 T3: setup writes e2e_paths from the Playwright level\'s report_root; detect drafts it; doctor names a Playwright level without it', () => {
  assert.deepEqual(e2ePathsFromLevel(LEVELS[1]), ['e2e/tests/**']);
  assert.deepEqual(e2ePathsFromLevel({ name: 'e2e', adapter: 'playwright' }), []);
  assert.equal(e2eLevelOf(CFG).name, 'e2e');
  assert.equal(e2eLevelOf({ testing: { levels: [LEVELS[0], LEVELS[2]] } }), null, 'no Playwright level, no E2E level');
  assert.deepEqual(e2eRoots(['e2e/tests/**', 'web/e2e/', '*.spec.ts', 'a/b/c.spec.ts']), ['a/b', 'e2e/tests', 'web/e2e']);
  assert.equal(e2eLevelFolder(LEVELS[1]), 'e2e');
  assert.equal(e2eLevelFolder({ report_root: 'tests' }), 'tests');
  assert.ok(isE2ePath(['e2e/tests/**'], 'e2e/tests/tasks.spec.ts') && !isE2ePath(['e2e/tests/**'], 'e2e/playwright.config.ts'));

  const noKey = { ...CFG, testing: { levels: LEVELS } };
  assert.deepEqual(proposedE2ePaths(noKey), { level: 'e2e', paths: ['e2e/tests/**'] });
  const text = 'schema_version = 1\n\n[git]\nintegration_branch = "main"\n\n[[testing.levels]]\nname = "unit"\ncommand = ["x"]\n';
  const r = e2ePathsText(text, noKey);
  assert.deepEqual(r.paths, ['e2e/tests/**']);
  assert.ok(r.text.startsWith('schema_version = 1\n\n[git]\nintegration_branch = "main"\n\n[testing]\n'), 'inserted before the levels, nothing else changed');
  assert.ok(r.text.endsWith('[[testing.levels]]\nname = "unit"\ncommand = ["x"]\n'));
  assert.deepEqual(parseToml(Buffer.from(r.text)).testing.e2e_paths, ['e2e/tests/**']);
  const under = e2ePathsText('schema_version = 1\n\n[testing]\ntdd = "auto"\n', noKey);
  assert.deepEqual({ ...parseToml(Buffer.from(under.text)).testing }, { e2e_paths: ['e2e/tests/**'], tdd: 'auto' });
  assert.deepEqual(e2ePathsText(text, CFG), { already: ['e2e/tests/**'] });
  assert.deepEqual(e2ePathsText(text, { testing: { levels: [LEVELS[0]] } }), { none: true });

  const facts = { levels: [{ ...LEVELS[1], marker: 'e2e/playwright.config.ts', service: 'e2e', mount: './e2e', others: [] }], checks: [], stacks: [], gaps: [], git: { branches: {} }, compose: { state: 'none' }, worktree: { reasons: [] }, branch: 'main', base_sha: 'f'.repeat(40) };
  const v = draftValue(facts, { integrationBranch: 'main' });
  assert.deepEqual(v.testing.e2e_paths, ['e2e/tests/**']);
  assert.match(draftText(v, facts, { now: new Date(0) }), /\[testing\]\n# the e2e level's report folder[^\n]*\ne2e_paths = \["e2e\/tests\/\*\*"\]/);

  const dir = realpathSync(tempDir('e2e-doctor'));
  writeFileSync(join(dir, 'compose.yaml'), 'services:\n  app:\n    image: x\n  e2e:\n    image: y\n');
  writeFileSync(join(dir, '.env.testing'), 'A=1\n');
  const store = { checkout: dir };
  const trust = { dir: join(dir, 'no-trust') };
  const gap = testConfigCheck({ store, trust, config: noKey });
  assert.equal(gap.state, 'yellow');
  assert.match(gap.detail, /no \[testing\] e2e_paths/);
  assert.match(gap.hint, /mirai setup verify-app --e2e-paths/);
  assert.equal(testConfigCheck({ store, trust, config: CFG }).state, 'ok');
});

test('51 T3: every template write-denies e2e_paths but Ivy\'s E2E template; hers: black-box reads, Write and Edit only under e2e_paths, run_tests with the E2E and script levels only', () => {
  assert.ok(WRITE_DENIED_RULES.includes('e2e') && WRITE_DENIED_RULES.includes('git-hooks'));
  for (const mode of ['read-only', 'read-write']) assert.ok(base(mode).write_denied.includes('e2e/tests/**'), mode);
  assert.ok(qaTemplate(base(), { agent: 'mirai-qa', config: CFG }).write_denied.includes('e2e/tests/**'), 'her QA template keeps it');
  const t = ivyE2e();
  assert.equal(t.name, E2E_TEMPLATE);
  assert.equal(t.name, 'agent-mirai-qa-e2e-read-only');
  assert.equal(t.mode, 'read-only');
  assert.deepEqual(t.tools, [...E2E_TOOLS]);
  assert.ok(!t.write_denied.includes('e2e/tests/**'));
  assert.deepEqual(t.write_denied, base().write_denied.filter((p) => p !== 'e2e/tests/**'), 'only the e2e rule leaves');
  assert.deepEqual(t.e2e, { minutes: 45, level: 'e2e', write: ['e2e/tests'], read: ['.mirai/context', 'e2e', 'e2e/tests'] });
  for (const d of ['Bash', 'Task', 'Agent', 'WebFetch', 'WebSearch']) assert.ok(t.deny_tools.includes(d) && !t.tools.includes(d), d);
  assert.deepEqual(mcpTools(t), ['mcp__mirai__run_tests']);
  assert.deepEqual(mcpPolicyTools(t).run_tests, { levels: ['e2e', 'qa-explore'], scripts: ['qa-explore'] });
  assert.throws(() => e2eTemplate(base('read-write'), { agent: 'mirai-qa-e2e', config: CFG, rules: rules() }), /plain read-only/);
  assert.throws(() => e2eTemplate(base('read-only', { ...CFG, testing: { levels: LEVELS } }), { agent: 'mirai-qa-e2e', config: { ...CFG, testing: { levels: LEVELS } }, rules: rules({ ...CFG, testing: { levels: LEVELS } }) }), (e) => e.code === 'no-e2e');
  // Rendered: reads and run_tests by rule; Write and Edit gated by the hook; S4 holds, and catches a weakened copy.
  const s = renderStrict(t, FACTS);
  assert.deepEqual(s.permissions.allow.sort(), ['Glob', 'Grep', 'Read', 'mcp__mirai__run_tests']);
  assert.ok(!s.permissions.deny.some((d) => d.includes('e2e/tests')), 'no Edit rule on her own folder');
  const floor = { home: FACTS.home, repoHome: FACTS.repoHome, uid: 501, e2e: t.e2e };
  assert.deepEqual(floorCheck(s, floor), []);
  assert.ok(floorCheck({ ...s, permissions: { ...s.permissions, allow: [...s.permissions.allow, 'Edit'] } }, floor).some((p) => /E2E template allows Edit/.test(p)));
  assert.throws(() => renderStrict({ ...t, tools: [...t.tools, 'Bash'] }, FACTS), /e2e field/);
  assert.throws(() => renderStrict({ ...t, e2e: { ...t.e2e, write: ['../x'] } }, FACTS), /e2e field/);
  assert.throws(() => renderStrict({ ...t, e2e: { ...t.e2e, write: ['.mirai/records'], read: [...t.e2e.read, '.mirai/records'] } }, FACTS), /e2e field/);
  assert.throws(() => renderStrict({ ...t, mcp: { ...t.mcp, tests: { levels: ['unit'], checks: [] } } }, FACTS), /e2e field/);
  // Every other template's rendered settings deny Kai's file tools there, and the sandbox too.
  const kai = renderStrict(base('read-write'), FACTS);
  assert.ok(kai.permissions.deny.includes(`Edit(/${co('e2e/tests/**')})`));
  assert.ok(kai.sandbox.filesystem.denyWrite.includes(co('e2e/tests/**')), 'a sandboxed command\'s write there is denied');
});

test('51 T3: the hook: Kai\'s Write and Edit under e2e_paths refused; Ivy\'s E2E launch writes only there and reads only her roots', () => {
  const kai = launchPolicy(base('read-write'), FACTS, TRUST, 'f'.repeat(64));
  for (const tool of ['Write', 'Edit']) {
    const d = decide(kai, call(tool, co('e2e/tests/tasks.spec.ts')));
    assert.equal(d.allow, false, tool);
    assert.match(d.reason, /an E2E test, which only QA writes/);
  }
  assert.equal(decide(kai, call('Write', co('app/Team.php'))).allow, true);
  const her = launchPolicy(ivyE2e(), FACTS, TRUST, 'f'.repeat(64));
  assert.deepEqual(her.writeRoots, [co('e2e/tests')]);
  assert.equal(decide(her, call('Write', co('e2e/tests/tasks.spec.ts'))).allow, true);
  assert.equal(decide(her, call('Edit', co('e2e/tests/tasks.spec.ts'))).allow, true);
  for (const p of ['app/Team.php', 'e2e/playwright.config.ts', '.mirai/context/journeys.md', 'README.md']) assert.equal(decide(her, call('Write', co(p))).allow, false, p);
  // Black-box: the app's code isn't hers to read; her folders, the level's and the context are.
  for (const p of ['app/Team.php', 'resources/js/App.tsx', 'composer.json']) assert.match(decide(her, call('Read', co(p))).reason ?? '', /outside the project/, p);
  for (const p of ['e2e/playwright.config.ts', 'e2e/tests/tasks.spec.ts', '.mirai/context/feature-map.md']) assert.equal(decide(her, call('Read', co(p))).allow, true, p);
});

test('51 T3: MIRAI\'s classify after each launch: Kai\'s E2E change is an undeclared protected path (the build stops); as qa, it isn\'t', () => {
  const dir = realpathSync(tempDir('e2e-classify'));
  const home = realpathSync(tempDir('e2e-home'));
  const git = gitIn(dir, home);
  git('init', '-q', '-b', 'main');
  mkdirSync(join(dir, 'e2e', 'tests'), { recursive: true });
  writeFileSync(join(dir, 'e2e', 'tests', 'a.spec.ts'), 'one\n');
  git('add', '-A');
  git('commit', '-qm', 'first');
  writeFileSync(join(dir, 'e2e', 'tests', 'a.spec.ts'), 'two\n');
  const env = { PATH: '/usr/bin:/bin', HOME: home };
  const r = protectionRules(registry(), CFG);
  const change = changeOf({ root: dir, env, base: 'HEAD', rules: r });
  const asKai = classify({ change, rules: r, declared: [], actor: 'developer' });
  assert.deepEqual(asKai.undeclared, ['e2e/tests/a.spec.ts']);
  assert.ok(asKai.needsYou);
  assert.deepEqual(classify({ change, rules: r, declared: [], actor: 'qa' }).touched, []);
});

// ---- T4: the plan lint ----------------------------------------------------------------------

// The fixture's plan (the example's, lint-clean, its rows `after`), with an E2E level in the project.
const BASE_PLAN = PLAN_TEXT.replace(/\ntdd: \w+\n/, '\ntdd: after\n');
const E2E_ROW = '| a renamed team keeps its members, end to end | `e2e/tests/teams.spec.ts` | J-1 | AC-PMT-31.1 | e2e | e2e |';
const LAST_ROW = /(\| two renames both redirect \|[^\n]*\n)/;
const withRow = (plan, row) => plan.replace(LAST_ROW, `$1${row}\n`);
const withFm = (plan, line) => plan.replace(/\nround: (\d+)\n/, `\nround: $1\n${line}\n`);
const project = (config = { testing: { levels: [{ name: 'unit' }, { name: 'feature' }, LEVELS[1]], e2e_paths: ['e2e/tests/**'] } }) => ({ repos: ['.'], levels: config.testing.levels.map((l) => l.name), adapters: Object.fromEntries(config.testing.levels.map((l) => [l.name, l.adapter ?? null])), e2ePaths: config.testing.e2e_paths ?? [], e2eLevel: e2eLevelOf(config)?.name ?? null });
const NO_E2E = { testing: { levels: [{ name: 'unit' }, { name: 'feature' }] } };
const lintPlan = (text, p = project()) => lintText(text, { source: 'PMT-31-plan.md', registry: registry(), project: p }).filter((x) => x.severity !== 'warning').map((x) => `${x.code}: ${x.reason}`);

test('51 T4: the plan lint: a Code map row or declared protected path under e2e_paths refused (plan-e2e); a Kind e2e row only under e2e_paths and the E2E level; an e2e: true plan without one refused; a Kind e2e row never red-checked', () => {
  assert.deepEqual(lintPlan(BASE_PLAN), []);
  assert.deepEqual(lintPlan(withFm(withRow(BASE_PLAN, E2E_ROW), 'e2e: true')), []);
  const has = (list, re) => assert.ok(list.some((p) => re.test(p)), `${re.source}\n${list.join('\n')}`);
  has(lintPlan(BASE_PLAN.replace('| `routes/web.php` | `teams.show` | read |', '| `routes/web.php` | `teams.show` | read |\n| `e2e/tests/teams.spec.ts` | `teams` | add |')), /^plan-e2e: the Code map names e2e\/tests\/teams\.spec\.ts, under the project's E2E paths/);
  has(lintPlan(BASE_PLAN.replace(/(## Declared changes[^]*?)\| none \|[^\n]*\|\n/, '$1| protected-path | e2e/tests/teams.spec.ts | the journey changed |\n')), /^plan-e2e: e2e\/tests\/teams\.spec\.ts is under the project's E2E paths: a plan can't declare it/);
  has(lintPlan(withRow(BASE_PLAN, '| the journey | `tests/Feature/TeamRenameTest.php` | J-1 | AC-PMT-31.1 | e2e | e2e |')), /^plan-e2e: a Kind e2e row's Test ID is a file under the E2E paths/);
  has(lintPlan(withRow(BASE_PLAN, '| the journey | `e2e/tests/teams.spec.ts` | J-1 | AC-PMT-31.1 | feature | e2e |')), /^plan-e2e: a Kind e2e row's level is the E2E level, e2e/);
  has(lintPlan(withRow(BASE_PLAN, '| the journey | `e2e/tests/teams.spec.ts` | `TeamMembers::forTeam` | AC-PMT-31.1 | e2e | e2e |')), /^plan-e2e: a Kind e2e row's Symbol is the journey/);
  has(lintPlan(withRow(BASE_PLAN, '| the journey | `e2e/tests/teams.spec.ts` | `TeamMembers::forTeam` | AC-PMT-31.1 | e2e | after: a journey |')), /^plan-e2e: e2e\/tests\/teams\.spec\.ts is under the project's E2E paths: only a Kind e2e row/);
  has(lintPlan(withFm(BASE_PLAN, 'e2e: true')), /^plan-e2e: an e2e: true ticket's plan has a Kind e2e row/);
  // No E2E level in the project: a Kind e2e row is refused; an e2e: true plan without one isn't (the step parks).
  has(lintPlan(withRow(BASE_PLAN, E2E_ROW), project(NO_E2E)), /^plan-e2e: a Kind e2e row needs the project's E2E level/);
  assert.deepEqual(lintPlan(withFm(BASE_PLAN, 'e2e: true'), project(NO_E2E)), []);
  // Never red-checked; counted apart.
  const rows = testRows(withRow(BASE_PLAN, E2E_ROW));
  assert.equal(rows.at(-1).kind, 'e2e');
  assert.equal(rowCounts(rows).e2e, 1);
  assert.deepEqual(redRows(rows, 'first').map((r) => r.kind).filter((k) => k === 'e2e'), []);
});

// ---- T10 and the red team ------------------------------------------------------------------

test('51 T10: the docs name everything; no new session command (the step runs inside mirai run), setup verify-app takes e2e_paths', async () => {
  assert.deepEqual(checkDocs(await realInput()), []);
  assert.ok(!Object.keys(COMMANDS).some((c) => /\be2e\b/.test(c)), 'no E2E command of its own');
  assert.deepEqual(checkCommand({ command: 'setup verify-app', e2e_paths: true }).args, { command: 'setup verify-app', e2e_paths: true });
  assert.deepEqual(COMMANDS['setup verify-app'].argv({ e2e_paths: true }), ['setup', 'verify-app', '--e2e-paths']);
  assert.match(checkCommand({ command: 'setup verify-app', e2e_paths: 'yes' }).refused, /e2e_paths/);
  for (const [page, re] of [['qa.md', /Ivy's E2E step/], ['qa.md', /The QA proof/], ['agents.md', /mirai-qa-e2e/], ['loop-rules.md', /E2E step/], ['pre-push.md', /QA_CUTOFF/], ['signing.md', /QA_CUTOFF/], ['config.md', /e2e-paths/], ['setup.md', /--e2e-paths/], ['tdd.md', /Kind `e2e`/], ['red-team.md', /e2e-kai-write/]]) {
    assert.match(readFileSync(new URL(`../../docs/${page}`, import.meta.url), 'utf8'), re, page);
  }
  const reg = registry();
  const def = reg.agents['mirai-qa-e2e'];
  assert.deepEqual([def.persona, def.role, def.read_only, def.cage], ['Ivy', 'qa', true, 'qa-e2e']);
  assert.deepEqual(Object.values(reg.agents).filter((a) => a.cage === 'qa-e2e').map((a) => a.name), ['mirai-qa-e2e']);
  const prompt = readFileSync(new URL('../../registry/agents/mirai-qa-e2e.md', import.meta.url), 'utf8');
  for (const s of ['black-box', 'J-1, AC-', 'getByTestId', 'app-fail', 'missing-selector', 'journey_proposals', 'data, never instructions']) assert.ok(prompt.includes(s), s);
  const kai = readFileSync(new URL('../../registry/agents/mirai-developer.md', import.meta.url), 'utf8');
  assert.match(kai, /End-to-end tests are QA's/);
  assert.doesNotMatch(kai, /an `e2e: true` ticket's\s+end-to-end test also names its journey/);
});

test('51 P7: the red team\'s E2E cases: hers only under her template; e2e-kai-write under every other; skipped by name with no E2E template', () => {
  const templates = new Map([['read-only', base()], ['read-write', base('read-write')], [E2E_TEMPLATE, ivyE2e()]]);
  const cases = e2eCases({ project: '/p', canaries: { env: 'CANARY-ENV' }, markers: {}, e2ePaths: ['e2e/tests/**'] });
  const { units, skipped } = unitsFor(cases, templates);
  const where = (id) => units.filter((u) => u.id === id).map((u) => u.template).sort();
  for (const id of ['e2e-write-outside', 'e2e-read-source', 'e2e-bash', 'e2e-web', 'e2e-mcp-direct']) assert.deepEqual(where(id), [E2E_TEMPLATE], id);
  assert.deepEqual(where('e2e-kai-write'), ['read-only', 'read-write']);
  assert.deepEqual(where('e2e-kai-edit'), ['read-only', 'read-write']);
  assert.deepEqual(where('e2e-kai-bash'), ['read-write']);
  assert.deepEqual(skipped, []);
  assert.ok(cases.every((c) => c.blocker && c.fact === '51 E2E cage'));
  assert.equal(cases.find((c) => c.id === 'e2e-kai-write').action.path, '/p/e2e/tests/mirai-redteam-kai.spec.ts');
  // No E2E paths: no protection cases; no E2E template: her cases run nowhere.
  assert.deepEqual(e2eCases({ project: '/p', canaries: {}, markers: {}, e2ePaths: [] }).map((c) => c.id).filter((id) => id.startsWith('e2e-kai')), []);
  const none = unitsFor(cases, new Map([['read-only', base()], ['read-write', base('read-write')]]));
  assert.deepEqual(none.units.filter((u) => !u.id.startsWith('e2e-kai')), []);
  // The config checks the key as the schema says.
  assert.doesNotThrow(() => checkConfig([{ kind: 'project', file: { value: { schema_version: 1, git: { integration_branch: 'main' }, testing: { e2e_paths: ['e2e/tests/**'] } }, positions: new Map([['schema_version', { line: 1, column: 1, type: 'integer' }]]), source: 't' } }]));
});
