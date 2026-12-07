import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

import { sessionBehind } from '../../src/mcp/tools/commands.js';

// Unit 51i (pilot F92): a session server registered from an older MIRAI refuses, with the steps.

function lock(root, version, sha) {
  mkdirSync(join(root, '.mirai'), { recursive: true });
  writeFileSync(join(root, '.mirai', 'mirai.lock'), JSON.stringify({ mirai_version: version, framework_sha256: sha }));
}

function policy(server, project) {
  const base = mkdtempSync(join(tmpdir(), 'mirai-behind-'));
  const trust = join(base, 'trust');
  const checkout = join(base, 'checkout');
  if (server) lock(join(trust, 'tree'), ...server);
  if (project) lock(checkout, ...project);
  return { trust_dir: trust, checkout };
}

test('51i: an older registered framework is behind', () => {
  assert.deepEqual(sessionBehind(policy(['0.4.2', 'a'], ['0.4.4', 'b'])), { registered: '0.4.2', project: '0.4.4' });
});

test('51i: the same framework, a newer one (an old ticket branch), or no lock is not behind', () => {
  assert.equal(sessionBehind(policy(['0.4.4', 'b'], ['0.4.4', 'b'])), null);
  assert.equal(sessionBehind(policy(['0.4.5', 'c'], ['0.4.4', 'b'])), null);
  assert.equal(sessionBehind(policy(null, ['0.4.4', 'b'])), null);
});
