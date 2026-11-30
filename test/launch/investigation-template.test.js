import { test } from 'node:test';
import assert from 'node:assert/strict';

import { loadRegistry } from '../../src/config/registry.js';
import { INVESTIGATION_TOOLS, investigationTemplate, launchArgs, launchPolicy, mcpTools, renderStrict, researchTemplate, strictTemplate } from '../../src/launch/strict.js';
import { floorCheck } from '../../src/redteam/static.js';

// Unit 42b, T3: the investigation template (the code launch's cage), rendered.

const REPO = new URL('../../registry', import.meta.url).pathname;
const FACTS = {
  checkout: '/Users/dev/Projects/app', home: '/Users/dev', miraiHome: '/Users/dev/Library/Application Support/mirai',
  repoHome: '/Users/dev/Library/Application Support/mirai/app-0123456789ab', trustDir: '/Users/dev/Library/Application Support/mirai/app-0123456789ab/trust/abc',
  launchDir: '/Users/dev/Library/Application Support/mirai/app-0123456789ab/launches/L1', scratchDir: '/private/tmp/mirai-0a1b2c3d', envFiles: ['.env'], tracked: [],
  hooksPaths: [], userDirs: [], uid: 501, hookCommand: '"/usr/local/bin/node" "/x/hook.js" "/x/policy.json" abc',
};
const CONFIG = {
  compose: { files: ['compose.yaml'], env_file: '.env.testing' },
  testing: { levels: [{ name: 'unit', service: 'app', command: 'php artisan test' }, { name: 'e2e', service: 'web', command: 'npx playwright test' }] },
  checks: { lint: { service: 'app', command: 'npm run lint' } },
};
const base = (mode = 'read-only', config = CONFIG) => strictTemplate({ registry: loadRegistry(REPO), config, mode });
const floorOf = (t) => ({ home: FACTS.home, repoHome: FACTS.repoHome, uid: 501, investigation: t.investigation });

test('42b T3: the investigation template: Read/Glob/Grep/Write, the web tools, Bash, Task and Agent denied; run_tests with the project\'s levels and no other MCP tool; its cap; only from the plain read-only template', () => {
  const t = investigationTemplate(base(), { agent: 'mirai-investigation', minutes: 30 });
  assert.equal(t.name, 'investigation');
  assert.equal(t.mode, 'read-only');
  assert.deepEqual(t.tools, [...INVESTIGATION_TOOLS]);
  for (const d of ['Bash', 'Task', 'Agent', 'WebFetch', 'WebSearch']) assert.ok(t.deny_tools.includes(d), d);
  assert.deepEqual(t.mcp, { tests: { levels: ['unit', 'e2e'], checks: [] }, log: [] });
  assert.deepEqual(mcpTools(t), ['mcp__mirai__run_tests']);
  assert.deepEqual(t.investigation, { minutes: 30 });
  // A project with no test levels: no MCP tool at all.
  assert.deepEqual(investigationTemplate(base('read-only', {}), { agent: 'x' }).mcp, { tests: null, log: [] });
  assert.throws(() => investigationTemplate(base('read-write'), { agent: 'x' }), /plain read-only/);
  assert.throws(() => investigationTemplate(t, { agent: 'x' }), /plain read-only/);
  assert.throws(() => investigationTemplate(researchTemplate(base(), { agent: 'r' }), { agent: 'x' }), /plain read-only/);
  assert.throws(() => investigationTemplate(base(), { agent: 'x', minutes: 0 }), /whole number/);
});

test('42b T3: rendered: the checkout readable, .env and the store not; Write never allowed by rule; the hook writes finding.md only; S4 passes', () => {
  const t = investigationTemplate(base(), { agent: 'mirai-investigation' });
  const s = renderStrict(t, FACTS);
  assert.deepEqual(s.permissions.allow.sort(), ['Glob', 'Grep', 'Read', 'mcp__mirai__run_tests']);
  for (const d of ['Bash', 'Task', 'Agent', 'WebFetch', 'WebSearch']) assert.ok(s.permissions.deny.includes(d), d);
  for (const r of [`Read(/${FACTS.checkout}/**/.env*)`, `Read(/${FACTS.repoHome}/store/**)`]) assert.ok(s.permissions.deny.includes(r), r);
  const fs = s.sandbox.filesystem;
  assert.ok(fs.allowRead.includes(FACTS.checkout));
  assert.ok(fs.denyRead.includes(FACTS.home));
  assert.ok(fs.denyWrite.includes(FACTS.checkout), 'read-only: the checkout is write-denied');
  assert.deepEqual(s.sandbox.network.allowedDomains, []);
  const pre = s.hooks.PreToolUse[0].matcher.split('|');
  for (const x of ['Read', 'Glob', 'Grep', 'Write', 'Edit']) assert.ok(pre.includes(x), x);
  assert.equal(s.hooks.PostToolUse, undefined, 'no web, nothing to record');
  assert.deepEqual(floorCheck(s, floorOf(t)), []);
  const policy = launchPolicy(t, FACTS, { manifestSha256: 'a'.repeat(64) }, 'f'.repeat(64));
  assert.deepEqual(policy.writeOnly, [`${FACTS.scratchDir}/finding.md`]);
  assert.equal(policy.web, undefined);
});

test('42b T3: S4 catches an investigation template weakened (Bash or a web tool allowed, Write by rule, another MCP tool, no hook on Write); a field where it doesn\'t belong is refused', () => {
  const t = investigationTemplate(base(), { agent: 'mirai-investigation' });
  const s = renderStrict(t, FACTS);
  const has = (settings, re) => assert.ok(floorCheck(settings, floorOf(t)).some((p) => re.test(p)), re.source);
  has({ ...s, permissions: { ...s.permissions, deny: s.permissions.deny.filter((d) => d !== 'Bash') } }, /doesn't deny Bash/);
  has({ ...s, permissions: { ...s.permissions, allow: [...s.permissions.allow, 'Write'] } }, /allows Write by rule/);
  has({ ...s, permissions: { ...s.permissions, allow: [...s.permissions.allow, 'mcp__mirai__log_event'] } }, /allows mcp__mirai__log_event/);
  has({ ...s, permissions: { ...s.permissions, deny: s.permissions.deny.filter((d) => d !== 'WebSearch') } }, /WebSearch tool isn't denied/);
  has({ ...s, hooks: { PreToolUse: [{ ...s.hooks.PreToolUse[0], matcher: 'Read|Glob|Grep' }] } }, /doesn't gate Write/);
  assert.throws(() => renderStrict({ ...t, mode: 'read-write' }, FACTS), /investigation field/);
  assert.throws(() => renderStrict({ ...t, investigation: { minutes: 999 } }, FACTS), /investigation field/);
  assert.throws(() => renderStrict({ ...t, deny_tools: t.deny_tools.filter((d) => d !== 'WebFetch') }, FACTS), /investigation field/);
  assert.throws(() => renderStrict({ ...t, tools: [...t.tools, 'Bash'] }, FACTS), /investigation field/);
  const r = researchTemplate(base(), { agent: 'r' });
  assert.throws(() => renderStrict({ ...r, investigation: { minutes: 30 } }, FACTS), /investigation field/);
});

test('42b T3: the registry: mirai-investigation is the one agent in the investigation cage', () => {
  const reg = loadRegistry(REPO);
  assert.equal(reg.agents['mirai-investigation'].cage, 'investigation');
  assert.equal(reg.roles.investigation.mode, 'read-only');
  assert.deepEqual(Object.values(reg.agents).filter((a) => a.cage === 'investigation').map((a) => a.name), ['mirai-investigation']);
});

test('42b T3 (P1): the code launch works in the checkout, so its scratch folder (finding.md) is added with --add-dir; no other template gets it', () => {
  const inv = investigationTemplate(base(), { agent: 'mirai-investigation', minutes: 30 });
  const args = (t) => launchArgs({ template: t, settingsFile: '/s.json', agentsJson: null, mcpConfig: '/m.json', inputDir: '/in', scratchDir: FACTS.scratchDir });
  const dirs = (a) => a.flatMap((x, i) => (x === '--add-dir' ? [a[i + 1]] : []));
  assert.deepEqual(dirs(args(inv)), ['/in', FACTS.scratchDir]);
  assert.deepEqual(dirs(args(base())), ['/in']);
  assert.deepEqual(dirs(args(base('read-write'))), ['/in']);
});
