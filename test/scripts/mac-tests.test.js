import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

import { macTests, reaches } from '../../scripts/mac-tests.mjs';

// Put together here, or this file would count as one of them.
const MARK = ['needs', 'Test'].join('');

test('58j: the Mac-only test files are found by their mark, and the code each one reaches by its imports', () => {
  const root = mkdtempSync(join(tmpdir(), 'mirai-mac-'));
  try {
    const put = (p, text) => {
      mkdirSync(join(root, p, '..'), { recursive: true });
      writeFileSync(join(root, p), text);
    };
    put('test/a.test.js', `import { x } from '../src/x.js';\nconst t = ${MARK}('macos', 'why');\n`);
    put('test/b.test.js', `import { x } from '../src/x.js';\nconst t = ${MARK}('docker', 'why');\n`);
    put('test/sub/c.test.js', `const { y } = await import('../../src/y.js');\nconst t = ${MARK}('cage', 'why');\n`);
    put('src/x.js', "export { z } from './deep/z.js';\n");
    put('src/y.js', "import './x.js';\n");
    put('src/deep/z.js', "import { x } from '../x.js';\nexport const z = 1;\n");
    assert.deepEqual(macTests(root), ['test/a.test.js', 'test/sub/c.test.js']);
    assert.deepEqual([...reaches(root, 'test/sub/c.test.js')].sort(), ['src/deep/z.js', 'src/x.js', 'src/y.js', 'test/sub/c.test.js']);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  const here = resolve(import.meta.dirname, '../..');
  assert.ok(macTests(here).includes('test/agent/review.test.js'));
  assert.ok(reaches(here, 'test/agent/review.test.js').has('src/agent/run.js'));
});
