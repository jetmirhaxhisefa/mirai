import { test } from 'node:test';
import assert from 'node:assert/strict';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tmp } from '../store/helpers.js';
import { checkSet, readSet, SetError } from '../../src/metrics/cost-set.js';

// Unit 57 (57-11): the marks file. Keys, codes, finding ids only.

const COMMITTED = new URL('../../implementation/units/57-calibration/measurement-set.toml', import.meta.url).pathname;

test('57-11: the committed marks file reads: thudos by default, BKT-59 not counted (mirai-fault, F99 and F110)', () => {
  const s = readSet(COMMITTED);
  assert.equal(s.source, 'thudos');
  const m = s.marks.get('BKT-59');
  assert.equal(m.counted, false);
  assert.equal(m.excluded_because.code, 'mirai-fault');
  assert.deepEqual([...m.excluded_because.findings], ['F99', 'F110']);
  assert.equal(s.seeds.sha256.length, 64);
});

test('57-11: a ticket not counted with no reason is refused', () => {
  assert.throws(() => checkSet({ schema_version: 1, marks: [{ key: 'BKT-1', counted: 'no' }] }), (e) => e instanceof SetError && e.code === 'bad-set' && /names its reason/.test(e.message));
});

test('57-11: an unknown field, a free-text field or a bad code is refused', () => {
  const bad = [
    { schema_version: 1, marks: [{ key: 'BKT-1', counted: 'yes', note: 'slow day' }] },
    { schema_version: 1, marks: [{ key: 'BKT-1', counted: 'no', excluded_because: { code: 'it was slow', findings: ['F1'] } }] },
    { schema_version: 1, marks: [{ key: 'BKT-1', counted: 'no', excluded_because: { code: 'harness', findings: ['see notes'] } }] },
    { schema_version: 1, marks: [{ key: 'BKT-1', counted: 'yes', excluded_because: { code: 'harness', findings: ['F1'] } }] },
    { schema_version: 1, marks: [{ key: 'my ticket', counted: 'yes' }] },
    { schema_version: 1, marks: [{ key: 'BKT-1', counted: 'yes', calibration: 'tiny' }] },
    { schema_version: 1, tickets: [] },
    { schema_version: 2 },
    { schema_version: 1, set: { source: 'elsewhere' } },
    { schema_version: 1, marks: [{ key: 'BKT-1', counted: 'yes' }, { key: 'BKT-1', counted: 'yes' }] },
  ];
  for (const v of bad) assert.throws(() => checkSet(v), SetError, JSON.stringify(v));
});

test('57-11: calibration, concurrent use and source are kept; the set default goes to rows without one', () => {
  const dir = tmp('c57-set');
  const p = join(dir, 'm.toml');
  writeFileSync(p, 'schema_version = 1\n[set]\nsource = "sample-app"\n[[marks]]\nkey = "SAMPLE-9"\ncounted = "yes"\ncalibration = "epic-unattended"\nconcurrent_use = "none"\n[[marks]]\nkey = "BKT-3"\ncounted = "yes"\nsource = "thudos"\n');
  const s = readSet(p);
  assert.deepEqual({ ...s.marks.get('SAMPLE-9') }, { key: 'SAMPLE-9', counted: true, excluded_because: null, calibration: 'epic-unattended', concurrent_use: 'none', source: 'sample-app' });
  assert.equal(s.marks.get('BKT-3').source, 'thudos');
});
