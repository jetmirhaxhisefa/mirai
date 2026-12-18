import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { functionBody, ROOT } from './run-codes.js';

// Unit 56d (56d-10): the hash of drive.js's nextStep and afterStep, so the replay fixture is known
// to be from the code as it is.
export function driveHash() {
  const src = readFileSync(join(ROOT, 'src/run/drive.js'), 'utf8');
  return createHash('sha256').update(`${functionBody(src, 'nextStep')}\n${functionBody(src, 'afterStep')}`).digest('hex');
}
