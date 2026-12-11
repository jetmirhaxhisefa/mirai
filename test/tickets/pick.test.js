import { test } from 'node:test';
import assert from 'node:assert/strict';

// Unit 53 (53-10): one at a time per epic-flow epic.
test('53-10: siblings A, B (B after A), C: B waits while A is built, goes once A is integrated; C waits while A is in flight, goes while A is parked', async () => {
  const { runPick: pick } = await import('../../src/tickets/pick.js');
  const { isDependencySatisfied } = await import('../../src/status/derive.js');
  const t = (id, state, after = []) => ({ value: { id, epic: 'BKT-50', after }, state });
  const flowOf = () => 'epic';
  const ids = (tickets) => pick(tickets, { flowOf }).map((x) => x.value.id);
  assert.deepEqual(ids([t('A', 'in-review'), t('B', 'ready-for-dev', ['A']), t('C', 'ready-for-dev')]), [], 'A built (in-review, not landed): nobody else');
  assert.deepEqual(ids([t('A', 'integrated'), t('B', 'ready-for-dev', ['A']), t('C', 'ready-for-dev')]).sort(), ['B', 'C'], 'A landed: B (after A) and C are ready');
  assert.deepEqual(ids([t('A', 'in-progress'), t('C', 'ready-for-dev')]), []);
  assert.deepEqual(ids([t('A', 'blocked'), t('C', 'ready-for-dev'), t('B', 'ready-for-dev', ['A'])]), ['C'], 'a parked sibling holds nobody; B, after it, waits');
  // A direct epic keeps the rule before 53: integrated isn't done, nobody waits for a sibling.
  assert.deepEqual(pick([t('A', 'in-progress'), t('C', 'ready-for-dev'), t('B', 'ready-for-dev', ['A'])], { flowOf: () => 'direct' }).map((x) => x.value.id), ['C']);
  // Another epic is never held.
  assert.deepEqual(ids([t('A', 'in-progress'), { value: { id: 'X', epic: 'OTHER-1', after: [] }, state: 'ready-for-dev' }]), ['X']);
  assert.equal(isDependencySatisfied('integrated', { sameEpicBranch: true }), true);
  assert.equal(isDependencySatisfied('integrated'), false);
});
