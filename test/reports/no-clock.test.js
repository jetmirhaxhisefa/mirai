import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Unit 56 (56-41, Jet): no clock decides anything in the report, the metrics and their commands: no
// getHours (or getDay) in a condition, no hour literal compared with a time. Times shown in words stay.

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const files = (dir) => (existsSync(dir) ? readdirSync(dir).flatMap((n) => (statSync(join(dir, n)).isDirectory() ? files(join(dir, n)) : n.endsWith('.js') ? [join(dir, n)] : [])) : []);

test('56-41: no getHours/getDay in a condition in src/reports, src/metrics and the three commands', () => {
  const list = [...files(join(ROOT, 'src/reports')), ...files(join(ROOT, 'src/metrics')), ...['report', 'metrics', 'escape'].map((c) => join(ROOT, `src/cli/commands/${c}.js`)).filter(existsSync)];
  assert.ok(list.length >= 8);
  for (const f of list) {
    const src = readFileSync(f, 'utf8');
    for (const line of src.split('\n')) {
      if (!/get(UTC)?(Hours|Day)\(/.test(line)) continue;
      assert.doesNotMatch(line, /\b(if|while)\s*\(.*get(UTC)?(Hours|Day)\(|get(UTC)?(Hours|Day)\(\)\s*(<|>|<=|>=|===|!==|==)|\?.*get(UTC)?(Hours|Day)\(\)\s*[<>]/, `${f}: ${line.trim()}`);
    }
  }
});
