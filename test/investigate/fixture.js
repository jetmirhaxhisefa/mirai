import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { openStore } from '../../src/store/home.js';
import { approvedTicket, tty } from '../proofs/fixture.js';

// Unit 42b: an approved investigation ticket (PMT-40, from the registry's example), ready-for-dev, the
// checkout on a branch of its own (MIRAI commits the finding there).
export const INV = readFileSync(join(REGISTRY_DIR, 'examples', 'investigation.md'), 'utf8').replace(/PMT-14/g, 'PMT-40');

export async function investigationFixture({ web = true } = {}) {
  const text = web ? INV : INV.replace('web: true\n', '');
  const f = await approvedTicket({ extra: { 'docs/mirai/tickets/PMT-40.md': text } });
  const a = await tty(['approve', 'PMT-40', '--file', 'docs/mirai/tickets/PMT-40.md'], f.io, ['a', 'PMT-40']);
  assert.equal(a.code, 0, a.err);
  f.git('switch', '-qc', 'investigate-pmt-40');
  return { ...f, store: openStore(f.io) };
}
