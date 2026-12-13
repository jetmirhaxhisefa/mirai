import { test } from 'node:test';
import assert from 'node:assert/strict';

import { openCommand, openFile } from '../../src/os/open.js';

// Unit 56 (56-7): the report page's opener: open on macOS, xdg-open on Ubuntu, wslview on WSL; the
// path is one argument.

test('56-7: each system\'s opener, the path as one argument', () => {
  const p = '/Users/x/My Store/reports/r-1.html';
  assert.deepEqual(openCommand(p, { platform: 'darwin' }), { cmd: 'open', args: [p] });
  assert.deepEqual(openCommand(p, { platform: 'linux' }), { cmd: 'xdg-open', args: [p] });
  assert.deepEqual(openCommand(p, { platform: 'linux', wsl: true }), { cmd: 'wslview', args: [p] });
  assert.ok(openCommand('relative.html', { platform: 'darwin' }).none);
  assert.ok(openCommand(p, { platform: 'win32' }).none);
  const calls = [];
  assert.deepEqual(openFile(p, { platform: 'darwin', spawn: (cmd, args) => { calls.push([cmd, args]); return { status: 0 }; } }), { ok: true });
  assert.deepEqual(calls, [['open', [p]]]);
  assert.equal(openFile(p, { platform: 'darwin', spawn: () => ({ status: 1 }) }).ok, false);
});
