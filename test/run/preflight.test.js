import { test } from 'node:test';
import assert from 'node:assert/strict';

import { queueStartCheck } from '../../src/run/unattended.js';

// Unit 55 (55-6, 55-9, 55-45, 55-46, 55-49): a queue run's start, with stand-ins (no Docker, no
// launch): doctor --unattended's blocking list refuses; a go goes on; the machine key and the merge
// method as the queue needs them.

const PLAN = (o = {}) => ({ unapproved: [], autonomy: { on: false, why: 'the project doesn\'t allow it' }, epic: false, ...o });
const STORE = { checkout: '/nowhere', branch: 'main', gitEnv: {} };
const go = (notes = []) => async (o) => ({ outcome: 'go', blocking: [], notes, items: [], args: o });
const noGo = (items) => async () => ({ outcome: 'no-go', blocking: items, notes: [] });
const red = (id, title, detail, hint) => ({ id, title, state: 'red', night: true, detail, hint });

test('55-9: each night item red → refused with its words and fix (doctorNight\'s blocking list as it is)', async () => {
  for (const item of [
    red('strict', 'Strict bundle', 'the launch bundle lists an MCP server besides mirai: browser', 'take it out of the template'),
    red('redteam', 'Red team', 'the red team is stale (changed: claude_code)', 'mirai redteam run --kept'),
    red('merge-gate', 'Merge gate', 'unknown: CI is set up and the host can\'t be read', 'mirai doctor'),
    red('docker-disk', 'Docker disk', 'Docker didn\'t answer in 30 s', 'start Docker Desktop'),
    red('key-rest', 'Key at rest', 'your key is protected and no machine key is on the integration branch', 'mirai key new --machine'),
    red('smoke', 'Smoke launch', 'the launch failed', 'mirai doctor --smoke'),
  ]) {
    const check = queueStartCheck({ plan: PLAN(), night: noGo([item]), ready: () => true });
    await assert.rejects(check({ store: STORE, cwd: '/nowhere', env: {} }), (e) => e.code === 'unattended-preflight' && e.message.includes(item.detail) && e.message.includes(item.hint) && e.items[0].id === item.id, item.id);
  }
});

test('55-9: all green → go, with the notes; unapproved tickets named first', async () => {
  const check = queueStartCheck({ plan: PLAN({ unapproved: ['SAMPLE-96'] }), night: go(), ready: () => true });
  const notes = await check({ store: STORE, cwd: '/nowhere', env: {} });
  assert.match(notes[0], /not approved yet: SAMPLE-96: approve them now or the run skips them/);
  assert.match(notes[1], /^autonomy: off/);
});

test('55-6, 55-45: an epic named or autonomy on, without a ready machine key → refused naming mirai key new --machine and mirai key publish', async () => {
  for (const plan of [PLAN({ epic: true }), PLAN({ autonomy: { on: true, why: 'on' } })]) {
    let called = false;
    const check = queueStartCheck({ plan, night: async () => { called = true; return { outcome: 'go', blocking: [] }; }, ready: () => false });
    await assert.rejects(check({ store: STORE, cwd: '/nowhere', env: {} }), (e) => e.code === 'needs-machine-key' && /mirai key new --machine/.test(e.hint) && /mirai key publish/.test(e.hint));
    assert.equal(called, false, 'refused before doctor');
  }
});

test('55-46: the merge method blocks only a queue that may take an epic ticket; a lone-only queue gets the note', async () => {
  let seen = null;
  const lone = queueStartCheck({ plan: PLAN(), night: async (o) => { seen = o; return { outcome: 'go', blocking: [], notes: [{ id: 'merge-method', title: 'Merge method', detail: 'the host forces a squash' }] }; }, ready: () => true });
  const notes = await lone({ store: STORE, cwd: '/nowhere', env: {} });
  assert.deepEqual(seen.notBlocking, ['merge-method']);
  assert.ok(notes.some((n) => /Merge method: the host forces a squash \(only epic tickets land/.test(n)));
  const epic = queueStartCheck({ plan: PLAN({ epic: true }), night: async (o) => { seen = o; return { outcome: 'no-go', blocking: [red('merge-method', 'Merge method', 'the host forces a squash', 'Settings > General: allow merge commits')] }; }, ready: () => true });
  await assert.rejects(epic({ store: STORE, cwd: '/nowhere', env: {} }), (e) => e.code === 'unattended-preflight' && /squash/.test(e.message));
  assert.deepEqual(seen.notBlocking, []);
});
