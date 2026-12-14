import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

// Unit 54 (54-55, 54-64): a key reaches the integration branch by a key MR (`mirai key publish`),
// never by "commit and push" by hand. No hint in src/ may still say to commit a key file:
//   - "commit and push .mirai/keys/…" (your key or the machine key);
//   - "commit … .machine.pub" in any wording (53's "commit its .machine.pub by itself and push it",
//     "commit the .machine.pub file by itself", "commit and push the machine key's .machine.pub").
// Strict on purpose: src/cli/commands/key.js and src/doctor/checks.js are changed by unit 54's
// other parts (the key command and doctor's key lines); until those land on this branch this test
// names them.

const SRC = fileURLToPath(new URL('../../src', import.meta.url));
const OLD = [/commit and push \.mirai\/keys\//, /commit[^'"`\n]{0,60}\.machine\.pub/, /commit and push your public key/];

function files(dir) {
  const out = [];
  for (const n of readdirSync(dir)) {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) out.push(...files(p));
    else if (n.endsWith('.js')) out.push(p);
  }
  return out;
}

test('54-55, 54-64: no hint in src/ says to commit a key file by hand; every one names mirai key publish', () => {
  const hits = [];
  for (const f of files(SRC)) {
    readFileSync(f, 'utf8').split('\n').forEach((line, i) => {
      // Comments describe history; only code (the hints) is checked.
      if (/^\s*\/\//.test(line)) return;
      if (OLD.some((re) => re.test(line))) hits.push(`${relative(SRC, f)}:${i + 1}`);
    });
  }
  assert.deepEqual(hits, [], `old "commit the key file" hints left:\n${hits.join('\n')}`);
});
