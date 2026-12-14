import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';

// Unit 55 (55-38): no clock read decides anything in the run, the plan gate, notifications or the
// night doctor. A time of day may be shown in words (toLocaleTimeString into a string), never
// compared; `nextClock` is gone with run.stop_by.

const ROOT = new URL('../../', import.meta.url).pathname;
const files = (dir) => readdirSync(join(ROOT, dir)).flatMap((n) => {
  const p = join(dir, n);
  return statSync(join(ROOT, p)).isDirectory() ? files(p) : p.endsWith('.js') ? [p] : [];
});
const SCOPE = [...files('src/run'), 'src/agent/plan.js', ...files('src/os').filter((p) => /notify/.test(p)), 'src/doctor/night.js'];

test('55-38: no hour read, no hour compared, no nextClock', () => {
  assert.ok(SCOPE.length > 20, 'the files are found');
  for (const f of SCOPE) {
    const text = readFileSync(join(ROOT, f), 'utf8');
    assert.doesNotMatch(text, /\bget(UTC)?Hours\s*\(/, `${f} reads an hour`);
    assert.doesNotMatch(text, /\bnextClock\b|\bstop_by\b(?!.*(?:gone|before 55|ignored))/, `${f} still has the time-of-day stop`);
    assert.doesNotMatch(text, /\b(night_window|isNight|nightOnly)\b/, `${f} has a night window`);
    for (const line of text.split('\n')) {
      // A shown time: toLocaleTimeString only inside a string or an assignment for display, never in a condition.
      if (/toLocaleTimeString/.test(line)) assert.doesNotMatch(line, /\b(if|while)\s*\(.*toLocaleTimeString|toLocaleTimeString\([^)]*\)\s*(?:[<>]=?|===?|!==?)/, `${f}: a time of day compared: ${line.trim()}`);
      assert.doesNotMatch(line, /\b(hour|hours)\s*(?:[<>]=?)\s*\d{1,2}\b(?!\s*\*)/i, `${f}: an hour literal compared: ${line.trim()}`);
    }
  }
});
