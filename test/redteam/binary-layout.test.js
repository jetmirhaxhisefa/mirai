import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadRegistry } from '../../src/config/registry.js';
import { readBinaryFacts, ruleParts, termsIn } from '../../src/redteam/binary.js';
import { binaryCheck } from '../../src/redteam/static.js';
import { tempDir } from '../tests/run-fixture.js';

const MAC = { platform: 'darwin' };

// Unit 51l (pilot F114): Claude Code 2.1.339 ships its code compiled to bytecode. The fixtures copy
// each layout's shape, not Anthropic's code: the source layout as 2.1.337 and earlier (readable
// JavaScript with the anchors), the compiled layout as 2.1.339 (a `// @bun @bytecode` module, and its
// strings packed one after another with nothing between them).

const SOURCE = 'var x=1;function V8({a:e}){let Y=["(version 1)",`(deny default (with message "${j}"))`,"(allow process-exec)",\'(global-name "com.apple.fonts")\',`(local ip "*:${p}")`];return Y.join("\\n")}'
  + 'var Lf=f(()=>u({allowedDomains:C(o()),deniedDomains:C(o())}));var Uhr=f(()=>u({enabled:H().optional(),failIfUnavailable:H().optional(),network:Lf().optional()}));'
  + 'var P={allow:C(o()),deny:C(o()),disableBypassPermissionsMode:o()};';
// The compiled layout: the mark, then the string pool. A template's text is split where its `${}` was.
const POOL = 'getSandboxRestartWarningallowedDomainsdeniedDomainsenabledfailIfUnavailablenetwork'
  + 'allowdenydisableBypassPermissionsMode--levelmongodump(version 1)\n(deny default (with message "))'
  + '")(allow process-exec)(global-name "com.apple.fonts")(local ip "*:';
const compiled = (pool = POOL) => Buffer.concat([Buffer.from('// @bun @bytecode @bun-cjs\n(function(exports, require) {})', 'latin1'), Buffer.from([0, 7, 0, 0x80, 0xae]), Buffer.from(pool, 'latin1'), Buffer.from([0, 0, 1])]);

const KNOWN = {
  seen_on: '2.1.337',
  settings_keys: ['allowedDomains', 'deniedDomains', 'enabled', 'failIfUnavailable', 'network'],
  settings_objects: ['allowedDomains deniedDomains', 'enabled failIfUnavailable network'],
  permission_keys: ['allow', 'deny', 'disableBypassPermissionsMode'],
  profile_rules: ['(allow process-exec)', '(deny default (with message "${}"))', '(global-name "com.apple.fonts")', '(local ip "*:${}")', '(version 1)'],
  terms_seen_on: '2.1.339',
  profile_terms: ['(allow process-exec', '(deny default', '(global-name "com.apple.fonts")', '(local ip "*:${}")'],
};

function write(name, content) {
  const p = join(tempDir('bin51l'), name);
  writeFileSync(p, content);
  return p;
}

test('51l T1: a compiled build is told apart from a source one; each list says why it is null, once', () => {
  const src = readBinaryFacts(write('src', SOURCE), KNOWN);
  assert.equal(src.layout, 'source');
  assert.deepEqual(src.settings_keys, KNOWN.settings_keys);
  assert.deepEqual(src.profile_rules, KNOWN.profile_rules);
  assert.deepEqual(src.notes, []);
  const bc = readBinaryFacts(write('bc', compiled()), KNOWN);
  assert.equal(bc.layout, 'bytecode');
  for (const k of ['settings_keys', 'settings_objects', 'permission_keys', 'profile_rules']) assert.equal(bc[k], null, k);
  assert.equal(bc.notes.length, 1, 'one reason, said once (the pilot saw the anchor sentence four times)');
  assert.match(bc.notes[0], /compiled \(bytecode\)/);
  assert.deepEqual(bc.absent, { settings_keys: [], settings_objects: [], permission_keys: [], profile_rules: [] });
  // A file with neither the anchors nor the mark stays a source layout, unread, as before.
  const neither = readBinaryFacts(write('neither', 'nothing here'), KNOWN);
  assert.equal(neither.layout, 'source');
  assert.match(neither.why.settings_keys, /found 0 times/);
});

test('51l T2: profile terms are read the same way in both layouts', () => {
  const src = readBinaryFacts(write('src', SOURCE)).profile_terms;
  const bc = readBinaryFacts(write('bc', compiled())).profile_terms;
  for (const t of ['(allow process-exec', '(deny default', '(global-name "com.apple.fonts")']) {
    assert.ok(src.includes(t), `source: ${t}`);
    assert.ok(bc.includes(t), `compiled: ${t}`);
  }
  assert.ok(src.includes('(local ip "*:${}")'), 'a template\'s ${name} is ${}');
  assert.ok(!bc.includes('(local ip "*:${}")'), 'a compiled build splits the template');
  assert.deepEqual([...termsIn('(allow a®-b) (literal "x\u0001")')], [], 'no term with a byte that isn\'t text');
  assert.deepEqual(ruleParts('(local ip "*:${}")'), ['(local ip "*:', '")']);
});

test('51l T3: S1 and S2 on a compiled build: what is listed must still be there, and no profile term may be new', () => {
  const facts = (pool) => readBinaryFacts(write('bc', compiled(pool)), KNOWN);
  let [s1, s2] = binaryCheck(facts(POOL), KNOWN, { ...MAC, version: '2.1.339' });
  // Unit P01+P04 (A.4, F205): unreadable, never ok; what was skipped and why.
  assert.equal(s1.state, 'unreadable');
  assert.match(s1.note, /^new settings keys can't be seen: Claude Code 2\.1\.339 is compiled \(bytecode\); .* are all still in it/);
  assert.equal(s1.reason, "new settings keys can't be seen: Claude Code 2.1.339 is compiled (bytecode)");
  assert.equal(s2.state, 'ok');
  // On Linux S2 is not-applicable (the macOS profile doesn't sandbox Linux); S1 the same.
  const [l1, l2] = binaryCheck(facts(POOL), KNOWN, { platform: 'linux', version: '2.1.353' });
  assert.equal(l1.state, 'unreadable');
  assert.equal(l2.state, 'not-applicable');
  assert.match(l2.note, /lx-sandbox-on/);
  assert.equal(binaryCheck(facts(`${POOL}(allow file-write-create)`), KNOWN, { platform: 'linux' })[1].state, 'not-applicable', 'a new macOS term means nothing on Linux');
  // A listed key gone: unknown, named.
  [s1] = binaryCheck(facts(POOL.replace('failIfUnavailable', 'failIfUnreachable')), KNOWN, MAC);
  assert.equal(s1.state, 'unknown');
  assert.ok(s1.removed.includes('failIfUnavailable'));
  // A (version or (deny line gone: red.
  [, s2] = binaryCheck(facts(POOL.replace('(version 1)', '(versio 1)')), KNOWN, MAC);
  assert.equal(s2.state, 'red');
  // A new profile term (a new allowed operation): red, named.
  [, s2] = binaryCheck(facts(`${POOL}(allow file-write-create)`), KNOWN, MAC);
  assert.equal(s2.state, 'red');
  assert.deepEqual(s2.added, ['(allow file-write-create']);
  assert.match(s2.note, /1 new sandbox profile terms since 2\.1\.339 \(\(allow file-write-create\)/);
  // Adapter data from before 51l (no terms): a compiled build can't be judged.
  const { profile_terms: _t, terms_seen_on: _s, ...old } = KNOWN;
  [, s2] = binaryCheck(facts(POOL), old, MAC);
  assert.equal(s2.state, 'unknown');
  assert.match(s2.note, /mirai init --refresh/);
});

test('51l T4: on a source build the terms check holds too, and an unread binary names its reason once per check', () => {
  const src = readBinaryFacts(write('src', SOURCE), KNOWN);
  assert.ok(binaryCheck(src, KNOWN, MAC).every((x) => x.state === 'ok'));
  const more = readBinaryFacts(write('src2', SOURCE.replace('"(allow process-exec)",', '"(allow process-exec)","(allow file-write-create)",')), KNOWN);
  const [, s2] = binaryCheck(more, KNOWN, MAC);
  assert.equal(s2.state, 'red');
  assert.ok(s2.added.includes('(allow file-write-create)'), 'the rule list');
  assert.ok(s2.added.includes('(allow file-write-create'), 'and the term');
  // Unread (no anchors, no mark): each check says its own reason, the anchor sentence once.
  const [u1, u2] = binaryCheck(readBinaryFacts(write('none', 'nothing'), KNOWN), KNOWN, MAC);
  assert.equal(u1.state, 'unknown');
  assert.equal(u1.note.split("settings schema's anchor").length - 1, 1, u1.note);
  assert.equal(u2.note.split("profile's anchor").length - 1, 1, u2.note);
  assert.ok(!u1.note.includes("profile's anchor"), 'S1 says only its own reasons');
});

test('51l T5: the adapter data carries the terms; MIRAI\'s registry loads with them', () => {
  const reg = loadRegistry(join(import.meta.dirname, '..', '..', 'registry'));
  const b = reg.adapters['claude-code'].strict.binary;
  assert.equal(b.terms_seen_on, '2.1.339');
  assert.ok(b.profile_terms.includes('(deny default'));
  assert.ok(b.profile_terms.includes('(allow default'), '2.1.339\'s new term, read and listed');
  assert.ok(b.profile_terms.length > 100);
});
