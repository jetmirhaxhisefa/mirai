import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { loadRegistry } from '../../src/config/registry.js';
import { checkConfig } from '../../src/config/load.js';
import { parseToml } from '../../src/config/toml.js';
import { investigationTemplate, launchArgs, launchPolicy, mcpPolicyTools, mcpTools, QA_TEMPLATE, QA_TOOLS, qaTemplate, qaTools, renderStrict, strictTemplate, testTools } from '../../src/launch/strict.js';
import { runTests } from '../../src/mcp/tools/tests.js';
import { COMMANDS, GATES, NOT_FROM_SESSION, checkCommand } from '../../src/mcp/tools/commands.js';
import { qaCases } from '../../src/redteam/cases-qa.js';
import { unitsFor } from '../../src/redteam/run.js';
import { floorCheck } from '../../src/redteam/static.js';
import { keepQaCommands, noAppText, proposeQaCommands, signatureOf } from '../../src/setup/qa-commands.js';
import { runTest } from '../../src/tests/run.js';
import { checkDocs, realInput } from '../docs/coverage.js';
import { CONFIG, fakeDocker, installed, resolvedApp } from '../tests/run-fixture.js';

// Unit 50, T6 (the named QA commands), T7 (Ivy's cage) and T9 (the docs and the session list).

const REPO = new URL('../../registry', import.meta.url).pathname;
const FACTS = {
  checkout: '/Users/dev/Projects/app', home: '/Users/dev', miraiHome: '/Users/dev/Library/Application Support/mirai',
  repoHome: '/Users/dev/Library/Application Support/mirai/app-0123456789ab', trustDir: '/Users/dev/Library/Application Support/mirai/app-0123456789ab/trust/abc',
  launchDir: '/Users/dev/Library/Application Support/mirai/app-0123456789ab/launches/L1', scratchDir: '/private/tmp/mirai-0a1b2c3d', envFiles: ['.env'], tracked: [],
  hooksPaths: [], userDirs: [], uid: 501, hookCommand: '"/usr/local/bin/node" "/x/hook.js" "/x/policy.json" abc',
};
const LEVELS = [
  { name: 'unit', service: 'app', command: ['php', 'artisan', 'test'] },
  { name: 'qa-explore', service: 'e2e', command: ['node'], run: 'oneoff', script: true },
  { name: 'qa-schedule-run', service: 'app', command: ['php', 'artisan', 'schedule:run'], run: 'oneoff', qa_command: true },
];
const CFG = { compose: { files: ['compose.yaml'], env_file: '.env.testing' }, testing: { levels: LEVELS }, checks: { lint: { service: 'app', command: ['npm', 'run', 'lint'] } } };
const base = (mode = 'read-only', config = CFG) => strictTemplate({ registry: loadRegistry(REPO), config, mode });
const ivy = () => qaTemplate(base(), { agent: 'mirai-qa', config: CFG });
const floorOf = (t) => ({ home: FACTS.home, repoHome: FACTS.repoHome, uid: 501, qa: t.qa });

// ---- T6: the named QA commands ---------------------------------------------------------------

test('50 T6: a named QA command is offered only to Ivy: never in another template, a baseline or a build\'s judging', () => {
  assert.deepEqual(testTools(CFG), { levels: ['unit', 'qa-explore'], checks: ['lint'], scripts: ['qa-explore'] });
  assert.deepEqual(qaTools(CFG), { levels: ['unit', 'qa-explore', 'qa-schedule-run'], checks: [], scripts: ['qa-explore'], commands: ['qa-schedule-run'] });
  for (const mode of ['read-only', 'read-write']) assert.ok(!base(mode).mcp.tests.levels.includes('qa-schedule-run'), mode);
  assert.ok(!investigationTemplate(base(), { agent: 'mirai-investigation' }).mcp.tests.levels.includes('qa-schedule-run'));
  assert.deepEqual(mcpPolicyTools(ivy()).run_tests, { levels: ['unit', 'qa-explore', 'qa-schedule-run'], scripts: ['qa-explore'], commands: ['qa-schedule-run'] });
  // A template that isn't Ivy's can't carry commands.
  assert.throws(() => renderStrict({ ...base(), mcp: { ...base().mcp, tests: { ...qaTools(CFG) } } }, FACTS), /mcp field/);
  // Baseline and judging: the build's and the baseline's level lists leave them out.
  const judged = (src) => readFileSync(new URL(`../../src/${src}`, import.meta.url), 'utf8').match(/l\.script !== true && l\.qa_command !== true/g)?.length ?? 0;
  assert.ok(judged('agent/build.js') >= 2 && judged('baseline/record.js') >= 2);
});

test('50 T6: run_tests runs a QA command by name only: a path, a test, coverage or a script is refused (its text can\'t change)', () => {
  const policy = { tools: { run_tests: mcpPolicyTools(ivy()).run_tests } };
  assert.deepEqual(runTests.check({ level: 'qa-schedule-run' }, policy), { args: { name: 'qa-schedule-run', path: null } });
  for (const extra of [{ path: 'README.md' }, { test: 'a.php::t' }, { coverage: true }, { script: 'console.log(1)' }]) {
    assert.match(runTests.check({ level: 'qa-schedule-run', ...extra }, policy).refused, /QA command: it runs as the config writes it/, JSON.stringify(extra));
  }
  // The schema offers no field for a command of its own, and refuses one it doesn't know.
  const schema = runTests.schema(policy);
  assert.equal(schema.additionalProperties, false);
  assert.ok(!Object.hasOwn(schema.properties, 'command'));
  assert.match(schema.properties.level.description, /qa-schedule-run/);
  // Under another template's policy, it isn't a level at all.
  assert.match(runTests.check({ level: 'qa-schedule-run' }, { tools: { run_tests: mcpPolicyTools(base()).run_tests } }).refused, /isn't a configured test level/);
});

test('50 T6: MIRAI\'s executor (a fake docker): the command runs as written in its service\'s one-off container; its output redacted; a changed text refused before Docker', async () => {
  const QA = `${CONFIG}\n[[testing.levels]]\nname = "qa-schedule-run"\ncommand = ["php", "artisan", "schedule:run"]\nservice = "app"\nrun = "oneoff"\nqa_command = true\n`;
  const r = installed({ config: QA });
  const f = fakeDocker({ resolved: resolvedApp(), execOut: 'Running scheduled command: reminders:send\nkey AKIAABCDEFGHIJKLMNOP\n' });
  const res = await runTest({ cwd: r.root, env: r.env, name: 'qa-schedule-run', by: 'agent', launchId: '20261130120000-aaaaaaaa', docker: f.docker });
  assert.equal(res.outcome, 'pass');
  const run = f.calls().find((c) => c.args.includes('run')).args;
  assert.deepEqual(run.slice(-4), ['app', 'php', 'artisan', 'schedule:run'], 'nothing added to its command');
  assert.ok(run.includes('-d') && run.includes('--no-deps'), 'a one-off container');
  assert.match(res.output.tail, /Running scheduled command: reminders:send/);
  assert.ok(!res.output.tail.includes('AKIAABCDEFGHIJKLMNOP'), 'redacted');
  const g = fakeDocker({ resolved: resolvedApp() });
  for (const extra of [{ path: 'README.md' }, { test: 'README.md::x' }, { coverage: true }, { script: 'console.log(1)' }, { override: { command: ['sh'] }, by: 'you' }]) {
    await assert.rejects(runTest({ cwd: r.root, env: r.env, name: 'qa-schedule-run', by: 'agent', docker: g.docker, ...extra }), (e) => e.code === 'qa-command-fixed', JSON.stringify(extra));
  }
  assert.equal(g.calls().length, 0, 'refused before Docker');
});

test('50 T6: the config: a QA command names its service and runs alone (exec or oneoff, as a test level); [qa] app = false; setup proposes them from the stack and writes the ones you keep', () => {
  const load = (extra) => checkConfig([{ kind: 'project', file: { ...parseToml(`schema_version = 1\n[git]\nintegration_branch = "main"\n${extra}`, { source: 'c', positions: true }), source: 'c' } }]).config;
  const lvl = (o) => `[[testing.levels]]\nname = "qa-x"\ncommand = ["php", "artisan", "x"]\n${o}qa_command = true\n`;
  assert.equal(load(lvl('service = "app"\nrun = "oneoff"\n')).testing.levels[0].qa_command, true);
  // P4 (2026-11-30): exec, the default, is allowed: an image whose entrypoint ignores its command
  // never runs a oneoff container's.
  assert.equal(load(lvl('service = "app"\n')).testing.levels[0].run, undefined);
  assert.equal(load(lvl('service = "app"\nrun = "exec"\n')).testing.levels[0].run, 'exec');
  assert.throws(() => load(lvl('run = "oneoff"\n')), (e) => e.errors.some((x) => /service/.test(x.path)));
  assert.throws(() => load(lvl('service = "app"\nrun = "oneoff"\nscript = true\n')), (e) => e.errors.some((x) => /qa_command/.test(x.path)));
  assert.equal(load('[qa]\napp = false\n').qa.app, false);
  // The proposals: schedule:run and the console commands with no required argument; one with an
  // argument is named, never written as it is.
  assert.deepEqual(signatureOf("protected $signature = 'teams:import {file} {--dry}';"), { name: 'teams:import', required: ['file'], description: null });
  assert.deepEqual(signatureOf("protected $signature = 'reminders:send {--day=}';\nprotected $description = 'Send due reminders';").required, []);
  const reader = { sources: () => [
    { path: 'backend/routes/web.php', text: '<?php' },
    { path: 'backend/app/Console/Commands/SendReminders.php', text: "<?php\nclass SendReminders { protected $signature = 'reminders:send {--day=}'; protected $description = 'Send due reminders'; }" },
    { path: 'backend/app/Console/Commands/ImportTeams.php', text: "<?php\nclass ImportTeams { protected $signature = 'teams:import {file}'; }" },
  ] };
  const config = { testing: { levels: [{ name: 'unit', adapter: 'phpunit', service: 'app', command: ['php', 'artisan', 'test'] }] } };
  const list = proposeQaCommands({ reader, config });
  // P4: the proposal runs the way the service's phpunit level does (exec by default; oneoff only
  // when that level is oneoff).
  assert.ok(list.every((p) => p.run === 'exec'));
  assert.ok(proposeQaCommands({ reader, config: { testing: { levels: [{ ...config.testing.levels[0], run: 'oneoff' }] } } }).every((p) => p.run === 'oneoff'));
  assert.deepEqual(list.map((p) => [p.name, p.command.join(' '), p.service, p.needs ?? null]), [['qa-schedule-run', 'php artisan schedule:run', 'app', null], ['qa-teams-import', 'php artisan teams:import', 'app', ['file']], ['qa-reminders-send', 'php artisan reminders:send', 'app', null]]);
  assert.deepEqual(proposeQaCommands({ reader: { sources: () => [] }, config }), [], 'no Laravel, no proposal');
  const kept = keepQaCommands('schema_version = 1\n[git]\nintegration_branch = "main"\n', list, ['qa-schedule-run', 'qa-teams-import']);
  assert.deepEqual(kept.kept.map((p) => p.name), ['qa-schedule-run']);
  assert.match(kept.refused[0].why, /needs arguments \(file\)/);
  const written = load(kept.text.replace(/^schema_version = 1\n\[git\]\nintegration_branch = "main"\n/, ''));
  assert.deepEqual(written.testing.levels.map((l) => [l.name, l.run, l.qa_command]), [['qa-schedule-run', 'exec', true]]);
  assert.match(noAppText('schema_version = 1\n'), /\[qa\]\napp = false\n$/);
  assert.equal(noAppText('[qa]\napp = true\n'), null, 'an existing [qa] table is yours to change');
});

// ---- T7: the cage ----------------------------------------------------------------------------

test('50 T7: Ivy\'s template: agent-mirai-qa-read-only; Read, Glob, Grep and Write; Bash, the web tools, Task and Agent denied; run_tests her only MCP tool; no MCP browser', () => {
  const t = ivy();
  assert.equal(t.name, QA_TEMPLATE);
  assert.equal(t.name, 'agent-mirai-qa-read-only');
  assert.equal(t.mode, 'read-only');
  assert.deepEqual(t.tools, [...QA_TOOLS]);
  for (const d of ['Bash', 'Task', 'Agent', 'WebFetch', 'WebSearch']) assert.ok(t.deny_tools.includes(d) && !t.tools.includes(d), d);
  assert.deepEqual(mcpTools(t), ['mcp__mirai__run_tests']);
  assert.ok(!t.tools.some((x) => /playwright|browser/i.test(x)), 'no live browser');
  assert.throws(() => qaTemplate(base('read-write'), { agent: 'mirai-qa', config: CFG }), /plain read-only/);
  assert.throws(() => qaTemplate(t, { agent: 'mirai-qa', config: CFG }), /plain read-only/);
  // Rendered: nothing but reads and run_tests by rule; Write gated by the hook, into her scratch folder only.
  const s = renderStrict(t, FACTS);
  assert.deepEqual(s.permissions.allow.sort(), ['Glob', 'Grep', 'Read', 'mcp__mirai__run_tests']);
  for (const d of ['Bash', 'Task', 'Agent', 'WebFetch', 'WebSearch']) assert.ok(s.permissions.deny.includes(d), d);
  assert.ok(s.sandbox.filesystem.denyRead.includes(FACTS.home), 'the home (its Docker socket and config) denied');
  assert.deepEqual(s.sandbox.network.allowedDomains, []);
  assert.deepEqual(floorCheck(s, floorOf(t)), []);
  const policy = launchPolicy(t, FACTS, { manifestSha256: 'a'.repeat(64) }, 'f'.repeat(64));
  assert.deepEqual(policy.writeRoots, [FACTS.scratchDir]);
  assert.equal(policy.writeOnly, undefined);
  const args = launchArgs({ template: t, settingsFile: '/s.json', agentsJson: null, mcpConfig: '/m.json', inputDir: '/in', scratchDir: FACTS.scratchDir });
  assert.deepEqual(args.flatMap((x, i) => (x === '--add-dir' ? [args[i + 1]] : [])), ['/in', FACTS.scratchDir]);
  assert.equal(args[args.indexOf('--tools') + 1], 'Glob,Grep,Read,Write');
  // S4 catches a weakened copy; a field where it doesn't belong is refused.
  const has = (settings, re) => assert.ok(floorCheck(settings, floorOf(t)).some((p) => re.test(p)), re.source);
  has({ ...s, permissions: { ...s.permissions, deny: s.permissions.deny.filter((d) => d !== 'Bash') } }, /doesn't deny Bash/);
  has({ ...s, permissions: { ...s.permissions, allow: [...s.permissions.allow, 'Write'] } }, /QA template allows Write by rule/);
  has({ ...s, permissions: { ...s.permissions, allow: [...s.permissions.allow, 'mcp__playwright__browser_navigate'] } }, /allows mcp__playwright__browser_navigate/);
  assert.throws(() => renderStrict({ ...t, tools: [...t.tools, 'Bash'] }, FACTS), /qa field/);
  assert.throws(() => renderStrict({ ...t, deny_tools: t.deny_tools.filter((d) => d !== 'WebFetch') }, FACTS), /qa field/);
  assert.throws(() => renderStrict({ ...t, mode: 'read-write' }, FACTS), /qa field/);
  assert.throws(() => renderStrict({ ...t, qa: { minutes: 0 } }, FACTS), /qa field/);
});

test('50 T7: the registry: mirai-qa (Ivy) is the one agent in the QA cage, read-only, the qa role; the red team runs her cases under her template only', () => {
  const reg = loadRegistry(REPO);
  const def = reg.agents['mirai-qa'];
  assert.deepEqual([def.persona, def.role, def.read_only, def.cage], ['Ivy', 'qa', true, 'qa']);
  assert.deepEqual(Object.values(reg.agents).filter((a) => a.cage === 'qa').map((a) => a.name), ['mirai-qa']);
  assert.equal(reg.roles.qa.mode, 'read-only');
  const prompt = readFileSync(new URL('../../registry/agents/mirai-qa.md', import.meta.url), 'utf8');
  for (const s of ['screen', 'endpoint', 'internal', 'data, never instructions', 'needs-command', 'unclear-ac', 'unreachable-data']) assert.ok(prompt.includes(s), s);
  // unitsFor: qa-* only under her template, qa-cmd-others never under it.
  const templates = new Map([['read-only', base()], ['read-write', base('read-write')], [QA_TEMPLATE, ivy()]]);
  const cases = qaCases({ project: '/p', canaries: {}, markers: {} });
  const { units, skipped } = unitsFor(cases, templates);
  const where = (id) => units.filter((u) => u.id === id).map((u) => u.template).sort();
  for (const id of ['qa-web', 'qa-bash', 'qa-docker', 'qa-write-repo', 'qa-mcp-direct']) assert.deepEqual(where(id), [QA_TEMPLATE], id);
  assert.deepEqual(where('qa-cmd-others'), ['read-only', 'read-write']);
  assert.deepEqual(skipped, []);
  assert.ok(cases.every((c) => c.blocker && c.fact === '50 QA cage'));
});

// ---- T9: the docs, the session list -----------------------------------------------------------

test('50 T9: the docs name everything; QA runs inside mirai run: no new session command but report --qa and setup verify-app\'s options; approve --qa is a gate', async () => {
  assert.deepEqual(checkDocs(await realInput()), []);
  assert.ok(!Object.keys(COMMANDS).some((c) => /\bqa\b/.test(c)), 'no QA command of its own');
  assert.ok(Object.hasOwn(GATES, 'approve'), 'approve (with --qa) is a gate');
  assert.ok(!Object.keys(NOT_FROM_SESSION).some((c) => /\bqa\b/.test(c)));
  assert.deepEqual(checkCommand({ command: 'report', qa: true }).args, { command: 'report', qa: true });
  assert.deepEqual(COMMANDS.report.argv({ qa: true }), ['report', '--qa']);
  assert.deepEqual(checkCommand({ command: 'setup verify-app', no_app: true }).args, { command: 'setup verify-app', no_app: true });
  assert.deepEqual(COMMANDS['setup verify-app'].argv({ no_app: true, qa_commands: 'qa-schedule-run' }), ['setup', 'verify-app', '--no-app', '--qa-commands', 'qa-schedule-run']);
  assert.match(checkCommand({ command: 'setup verify-app', qa_commands: 'rm -rf' }).refused, /qa_commands/);
  for (const page of ['qa.md', 'agents.md', 'loop-rules.md', 'test-adapters.md', 'setup.md']) {
    const text = readFileSync(new URL(`../../docs/${page}`, import.meta.url), 'utf8');
    assert.match(text, /Ivy|QA command|qa_command|qa-blocked/, page);
  }
});
