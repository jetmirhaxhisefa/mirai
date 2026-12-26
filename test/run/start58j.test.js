import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { alwaysWait, missingQaCommands, sensitivePath } from '../../src/agent/always-wait.js';
import { migrationProblem } from '../../src/agent/migrations.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { main } from '../../src/cli/main.js';
import { latestOptIn } from '../../src/run/autonomy.js';
import { startCovers, startFor, startOffer } from '../../src/run/start-signature.js';
import { branchKeys } from '../../src/sign/keys.js';
import { contentHash } from '../../src/sign/sign.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { bkt60, ticketPathOf } from '../helpers/bkt60.js';

// Unit 58j (T2): the start signature: what it covers, and one case per limit that keeps waiting.

const doc = (key, { risk = 'normal', likely = ['app/Policies/TeamPolicy.php', 'database/migrations/'], tests = [] } = {}) => `---\nid: ${key}\ntype: story\nepic: BKT-60\nrisk: ${risk}\nfiles_likely: [${likely.join(', ')}]\n${tests.length ? `tests_change: ${JSON.stringify(tests)}\n` : ''}---\n# ${key}: a slice\n\n## Acceptance criteria\n\n- AC-${key}.1: the slice works\n`;
const KEYS = ['BKT-62', 'BKT-64', 'BKT-68'];
async function signed({ tests = [], reasons = ['sensitive-path', 'test-change', 'dependency'], packages = ['npm:left-pad@1.3.0'] } = {}) {
  const f = await bkt60({ keys: KEYS, extraFiles: { 'app/Policies/TeamPolicy.php': '<?php\n', 'database/migrations/2020_01_01_teams.php': '<?php\n', 'tests/OldTest.php': '<?php\n', 'tests/OtherTest.php': '<?php\n' } });
  for (const k of KEYS) writeFileSync(join(f.root, ticketPathOf(k)), doc(k, { tests, risk: k === 'BKT-68' ? 'high' : 'normal' }));
  f.git('add', '-A');
  f.git('commit', '-qm', 'the tickets as signed');
  const signer = { ...f.signer, keys: branchKeys(f.store.checkout, f.store.branch, f.store.gitEnv) };
  const tickets = KEYS.map((ticket) => ({ ticket, content_hash: contentHash(readFileSync(join(f.root, ticketPathOf(ticket)))) }));
  appendEvent(f.store, { type: 'autonomy_set', by: 'human', on: true, repo_id: f.store.repoId, key_id: signer.keyId, epic: 'BKT-60', tickets, reasons, packages }, { signer });
  const planned = f.git('rev-parse', 'HEAD').toString().trim();
  const start = (ticket = 'BKT-62') => startFor({ store: f.store, keys: signer.keys, events: readJournal(f.store).events, ticket, plannedOn: planned });
  return { ...f, signer, start };
}
const path = (p, change = 'change') => ({ code: 'sensitive-path', items: [{ path: p, change }] });

test('58j-T2: sensitive paths: a file the ticket names exactly; under a folder only a new file; nothing else', async () => {
  const f = await signed();
  const s = f.start();
  assert.equal(startCovers(s, path('app/Policies/TeamPolicy.php')), true);
  assert.equal(startCovers(s, path('database/migrations/2026_12_24_roles.php', 'add')), true);
  assert.equal(startCovers(s, path('database/migrations/2020_01_01_teams.php')), false, 'a folder never covers a file that is changed');
  assert.equal(startCovers(s, path('database/migrations/2020_01_01_teams.php', 'add')), false, 'nor one that was there, whatever the plan calls it');
  assert.equal(startCovers(s, path('app/Policies/UserPolicy.php', 'add')), false, 'not named');
  assert.equal(startCovers(s, { code: 'sensitive-path', items: [...path('app/Policies/TeamPolicy.php').items, ...path('config/auth.php').items] }), false, 'all of them, or none');
  assert.equal(startCovers(s, { code: 'sensitive-path' }), false, 'a reason that names no file (a built migration)');
});

test('58j-T2: packages: exactly the name and version listed; a changed test: only one that a landed normal-risk ticket of this epic added', async () => {
  const f = await signed();
  assert.equal(startCovers(f.start(), { code: 'dependency', items: ['npm:left-pad@1.3.0'] }), true);
  for (const p of ['npm:left-pad@1.3.1', 'npm:right-pad@1.3.0']) assert.equal(startCovers(f.start(), { code: 'dependency', items: ['npm:left-pad@1.3.0', p] }), false, p);
  // Two landed tickets add a test each: a normal one, and a high-risk one.
  for (const [ticket, file] of [['BKT-64', 'tests/New64Test.php'], ['BKT-68', 'tests/New68Test.php']]) {
    f.git('switch', '-qc', `t-${ticket}`);
    mkdirSync(dirname(join(f.root, file)), { recursive: true });
    writeFileSync(join(f.root, file), '<?php\n');
    f.git('add', '-A');
    f.git('commit', '-qm', `${ticket}'s test`);
    f.git('switch', '-q', f.store.branch);
    f.git('merge', '-q', '--no-ff', '-m', `land ${ticket}`, `t-${ticket}`);
    appendEvent(f.store, { type: 'mr_merged', by: 'script', ticket, target: 'epic', epic: 'BKT-60', merge_sha: f.git('rev-parse', 'HEAD').toString().trim() });
  }
  const covers = (...items) => startCovers(f.start(), { code: 'test-change', items });
  assert.equal(covers('tests/New64Test.php'), true);
  assert.equal(covers('tests/New68Test.php'), false, 'a high-risk ticket\'s test');
  assert.equal(covers('tests/New64Test.php', 'tests/OldTest.php'), false, 'a test from before the epic');
});

const lander = (f) => (ticket, file, target = 'epic', trailer = 'Mirai-Ticket') => {
  f.git('switch', '-qC', `t-${ticket}`);
  mkdirSync(dirname(join(f.root, file)), { recursive: true });
  writeFileSync(join(f.root, file), `<?php // ${ticket}\n`);
  f.git('add', '-A');
  f.git('commit', '-qm', `${ticket}'s test\n\n${trailer}: ${ticket}`);
  f.git('switch', '-q', f.store.branch);
  f.git('merge', '-q', '--no-ff', '-m', `land ${ticket}`, `t-${ticket}`);
  const merge_sha = f.git('rev-parse', 'HEAD').toString().trim();
  if (target) appendEvent(f.store, { type: 'mr_merged', by: 'script', ticket, target, ...(target === 'epic' ? { epic: 'BKT-60' } : {}), merge_sha });
};
test('58j-T2 (F326): an older test the ticket names is covered, exactly that file, until a high-risk ticket of the epic changes it', async () => {
  const f = await signed({ tests: ['tests/OldTest.php: admins get a new permission', 'tests/OtherTest.php: a new column'] });
  const covers = (...items) => startCovers(f.start(), { code: 'test-change', items });
  assert.equal(covers('tests/OldTest.php'), true);
  assert.equal(covers('tests/OldTest.php', 'tests/Third.php'), false, 'one that isn\'t named');
  assert.equal(covers('tests/Old'), false);
  assert.equal(f.start('BKT-68'), null, 'a high-risk ticket\'s own list gives nothing');
  const land = lander(f);
  land('BKT-64', 'tests/OtherTest.php');
  assert.equal(covers('tests/OtherTest.php'), true, 'a normal-risk ticket changed it');
  land('BKT-64', 'tests/New64Test.php');
  assert.equal(covers('tests/New64Test.php'), true);
  land('BKT-68', 'tests/OldTest.php');
  assert.equal(covers('tests/OldTest.php'), false, 'locked by the high-risk ticket');
  assert.equal(covers('tests/OtherTest.php'), true);
  land('BKT-68', 'tests/New64Test.php');
  assert.equal(covers('tests/New64Test.php'), false, 'added by a normal ticket, then changed by the high-risk one');
  appendEvent(f.store, { type: 'mr_merged', by: 'script', ticket: 'BKT-68', target: 'epic', epic: 'BKT-60', merge_sha: 'a'.repeat(40) });
  assert.equal(covers('tests/OtherTest.php'), false, 'a high-risk merge that can\'t be read');
});

test('58j-T2 (F326): what a high-risk ticket touched stays locked when its risk is lowered later, when it was merged into the integration branch, and when its merge isn\'t in this journal', async () => {
  const setup = async () => {
    const f = await signed({ tests: ['tests/OldTest.php: w', 'tests/OtherTest.php: w'] });
    return { f, land: lander(f), covers: (p) => startCovers(f.start(), { code: 'test-change', items: [p] }) };
  };
  const a = await setup();
  a.land('BKT-68', 'tests/OldTest.php');
  const p = join(a.f.root, ticketPathOf('BKT-68'));
  writeFileSync(p, readFileSync(p, 'utf8').replace('risk: high', 'risk: normal'));
  a.f.git('commit', '-qam', 'the risk lowered after the land');
  assert.deepEqual(['tests/OldTest.php', 'tests/OtherTest.php'].map(a.covers), [false, true], 'edited since you signed');
  const b = await setup();
  b.land('BKT-68', 'tests/OldTest.php', 'integration');
  assert.deepEqual(['tests/OldTest.php', 'tests/OtherTest.php'].map(b.covers), [false, true], 'no epic branch');
  const c = await setup();
  c.land('BKT-68', 'tests/OldTest.php', null);
  assert.deepEqual(['tests/OldTest.php', 'tests/OtherTest.php'].map(c.covers), [false, false], 'landed by another machine');
  // Landed, sent back, landed again on another machine, landed here once more: the middle one counts.
  const d = await setup();
  d.land('BKT-68', 'tests/First68Test.php');
  assert.equal(d.covers('tests/OtherTest.php'), true);
  d.land('BKT-68', 'tests/OtherTest.php', null);
  assert.equal(d.covers('tests/OtherTest.php'), false);
  d.land('BKT-68', 'tests/Third68Test.php');
  assert.equal(d.covers('tests/OtherTest.php'), false);
  // The project's own trailer name.
  const e = await setup();
  const cfg = join(e.f.root, '.mirai/config.toml');
  writeFileSync(cfg, readFileSync(cfg, 'utf8').replace(/^\[git\]$/m, '[git]\ntrailer = "Ticket"'));
  e.f.git('commit', '-qam', 'the trailer');
  assert.match(readFileSync(cfg, 'utf8'), /trailer = "Ticket"/);
  assert.equal(e.covers('tests/OldTest.php'), true);
  e.land('BKT-68', 'tests/OldTest.php', null, 'Ticket');
  assert.equal(e.covers('tests/OldTest.php'), false);
  // Rebased onto the branch: the journal's commit is only the last of them.
  const g = await setup();
  g.land('BKT-68', 'tests/OldTest.php', null, 'X');
  g.f.git('commit', '-q', '--allow-empty', '-m', 'the last of two rebased commits');
  appendEvent(g.f.store, { type: 'mr_merged', by: 'script', ticket: 'BKT-68', target: 'integration', merge_sha: g.f.git('rev-parse', 'HEAD').toString().trim() });
  assert.equal(g.covers('tests/OldTest.php'), false);
});

test('58j-T2 (F326): before you sign, the screen names each older test with its ticket and reason; a high-risk ticket\'s are not offered', () => {
  const lines = startOffer([
    { id: 'X-1', risk: 'normal', files_likely: ['app/Policies/A.php', 'app/B.php'], tests_change: ['tests/RolesTest.php: admins may see the log: a new permission'] },
    { id: 'X-2', risk: 'high', files_likely: ['app/Policies/C.php'], tests_change: ['tests/HighTest.php: w'] },
  ], sensitivePath);
  assert.ok(lines.includes('      X-1 changes tests/RolesTest.php: admins may see the log: a new permission'), lines.join('\n'));
  assert.ok(lines.includes('      X-1: app/Policies/A.php'));
  assert.doesNotMatch(lines.join('\n'), /X-2|HighTest|B\.php/);
  assert.equal(startOffer([{ id: 'X-1', risk: 'normal' }], sensitivePath).filter((l) => l.endsWith('(none here)')).length, 2);
});

test('58j-T2: it ends: a high-risk ticket never has it, an edited ticket loses it, withdrawing and merging end it; the standing opt-in is another line', async () => {
  const f = await signed();
  assert.equal(f.start('BKT-68'), null, 'high risk');
  assert.ok(f.start('BKT-64'));
  assert.equal(latestOptIn(readJournal(f.store).events), null, 'a start signature is never the standing opt-in');
  writeFileSync(join(f.root, ticketPathOf('BKT-64')), doc('BKT-64', { likely: ['app/Policies/TeamPolicy.php', 'app/Policies/UserPolicy.php'] }));
  f.git('commit', '-qam', 'one more file');
  assert.equal(f.start('BKT-64'), null, 'edited after the signature');
  assert.ok(f.start('BKT-62'), 'the others keep it');
  let out = '';
  const io = { ...f.io, stdin: { isTTY: true }, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (out += s) } };
  assert.equal(await main(['autonomous', 'off', 'BKT-60'], io), EXIT.OK, out);
  assert.equal(f.start('BKT-62'), null, 'withdrawn');
  const g = await signed();
  appendEvent(g.store, { type: 'epic_merged', by: 'script', epic: 'BKT-60' });
  assert.equal(g.start('BKT-62'), null, 'merged');
});

test('58j-T2: a forged start line (no key of yours) gives nothing', async () => {
  const f = await signed();
  assert.throws(() => appendEvent(f.store, { type: 'autonomy_set', by: 'script', on: true, repo_id: f.store.repoId, epic: 'BKT-60', tickets: [{ ticket: 'BKT-62', content_hash: `sha256:${'a'.repeat(64)}` }], reasons: ['sensitive-path'] }), /signed with your key/);
});

test('58j-T2: in the always-wait list the covered reasons go, a dependency\'s high risk with it, and every other stays', () => {
  const plan = `---\nid: X-1-plan\ntype: plan\nticket: X-1\nrisk: high\ntdd: first\n---\n# Plan\n\n## Code map\n\n| Path | Symbols | Change |\n|---|---|---|\n| \`app/Policies/TeamPolicy.php\` | \`view\` | change |\n\n## Declared changes\n\n| Kind | Item | Why |\n|---|---|---|\n| dependency | npm:left-pad@1.3.0 | w |\n`;
  const start = { reasons: ['sensitive-path', 'dependency'], packages: ['npm:left-pad@1.3.0'], likely: ['app/Policies/TeamPolicy.php'], tests: () => new Set(), existed: () => true };
  const codes = (ctx) => alwaysWait(plan, ctx).map((w) => w.code);
  const before = codes({});
  for (const c of ['high-risk', 'dependency', 'sensitive-path']) assert.ok(before.includes(c), c);
  const after = codes({ start });
  assert.deepEqual(before.filter((c) => !after.includes(c)).sort(), ['dependency', 'high-risk', 'sensitive-path']);
  assert.ok(codes({ start: { ...start, packages: [] } }).includes('high-risk'), 'the package isn\'t listed');
  assert.ok(codes({ start, migration: 'db/migrations/1.sql:3: drop …' }).includes('sensitive-path'), 'a built migration that needs your eyes');
});

test('58j-T2: a built migration: one that only adds goes on; one that drops, renames, rewrites or can\'t be read waits; down() is exempt', () => {
  const php = (up, down = 'Schema::dropIfExists(\'roles\');') => `<?php\nreturn new class extends Migration {\n    public function up(): void\n    {\n        ${up}\n    }\n\n    public function down(): void\n    {\n        if (true) { ${down} }\n    }\n};\n`;
  const p = 'database/migrations/2026_12_24_roles.php';
  for (const ok of ['Schema::create(\'roles\', function (Blueprint $t) { $t->id(); $t->softDeletes(); $t->foreignId(\'team_id\')->constrained()->cascadeOnDelete(); });', '// drop() is in a comment\n        Schema::table(\'teams\', fn ($t) => $t->string(\'slug\')->nullable()->onDelete(\'set null\'));']) assert.equal(migrationProblem(p, php(ok)), null, ok);
  for (const bad of ['Schema::drop(\'teams\');', '$t->dropColumn(\'slug\');', '$t->renameColumn(\'a\', \'b\');', '$t->string(\'slug\', 500)->change();', 'DB::table(\'teams\')->update([\'a\' => 1]);', 'Team::query()->delete();', 'DB::statement(\'ALTER TABLE teams ADD x int\');']) assert.match(migrationProblem(p, php(bad)) ?? '', /^database\/migrations\/2026_12_24_roles\.php:5: /, bad);
  const sql = 'db/migrations/0003.sql';
  assert.equal(migrationProblem(sql, 'CREATE TABLE roles (id int, team int REFERENCES teams ON DELETE CASCADE); -- drop nothing\n'), null);
  for (const bad of ['DROP TABLE teams;', 'UPDATE teams SET a = 1;', 'alter table teams alter column a type text;', 'ALTER TABLE t RENAME TO u;', 'TRUNCATE teams;']) assert.ok(migrationProblem(sql, bad), bad);
  assert.match(migrationProblem('db/migrations/0004.py', 'x'), /can't read/);
});

test('58j-T2 (F300): a criterion proven by a test, or by a command that exists, needs no other QA command', () => {
  const plan = '## QA needs\n\n| AC | Needs | A command like |\n|---|---|---|\n| AC-X-1.1 | rows | `seed-rows` |\n| AC-X-1.2 | rows | `seed-rows` |\n| AC-X-1.3 | rows | `seed-rows` |\n';
  const evidence = { 'AC-X-1.1': { kind: 'test', name: 'unit:ATest' }, 'AC-X-1.2': { kind: 'command', name: 'counts' }, 'AC-X-1.3': { kind: 'screen' } };
  assert.deepEqual(missingQaCommands(plan, ['counts'], evidence).map((m) => m.ac), ['AC-X-1.3']);
  assert.equal(missingQaCommands(plan, ['counts']).length, 3);
});
