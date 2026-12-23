import { strict as assert } from 'node:assert';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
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

// F275 (58i rehearsal, Jet's A): the project's MIRAI is the one on the integration branch (its
// commit, never the work tree, which may be on a ticket branch), and a different build of the same
// version is behind too: the rehearsal's session ran a 09:37 build of 0.5.1 for hours after a refresh.
function repo(server, integration, ticket) {
  const base = mkdtempSync(join(tmpdir(), 'mirai-behind-git-'));
  const trust = join(base, 'trust');
  const checkout = join(base, 'checkout');
  lock(join(trust, 'tree'), ...server);
  mkdirSync(checkout, { recursive: true });
  const git = (...a) => execFileSync('git', a, { cwd: checkout, env: { PATH: process.env.PATH, HOME: base, GIT_CONFIG_NOSYSTEM: '1', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@x', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@x' } });
  git('init', '-q', '-b', 'main');
  lock(checkout, ...integration);
  git('add', '-A');
  git('commit', '-qm', 'install');
  if (ticket) {
    git('checkout', '-q', '-b', 'feature/T-1');
    lock(checkout, ...ticket);
    git('commit', '-qam', 'old lock on a ticket branch');
  }
  return { trust_dir: trust, checkout };
}

test('F275: a different build of the same version on the integration branch is behind', () => {
  const p = repo(['0.5.1', 'old'], ['0.5.1', 'new']);
  const b = sessionBehind(p, { branch: 'main' });
  assert.equal(b?.registered, '0.5.1');
  assert.equal(b?.project, '0.5.1');
  assert.match(b?.why ?? '', /another build/);
});

test('F275: the integration branch decides, not the work tree on a ticket branch', () => {
  // The server matches the integration branch; the work tree is on a ticket branch cut before it.
  assert.equal(sessionBehind(repo(['0.5.1', 'new'], ['0.5.1', 'new'], ['0.5.1', 'old']), { branch: 'main' }), null);
  // The server is older than the integration branch, whatever the ticket branch carries.
  assert.ok(sessionBehind(repo(['0.5.1', 'old'], ['0.5.1', 'new'], ['0.5.1', 'old']), { branch: 'main' }));
});
