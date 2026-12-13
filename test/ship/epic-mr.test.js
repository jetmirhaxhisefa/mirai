import { test } from 'node:test';
import assert from 'node:assert/strict';

import { ensureEpicMr, epicMrFacts } from '../../src/epic/mr.js';
import { appendEvent, readJournal } from '../../src/store/journal.js';
import { snapshot, trustedConfig } from '../../src/trust/snapshot.js';
import { epicDocs, epicRepo } from '../helpers/epic.js';

// Unit 53 (53-29): the epic MR, opened after the first land, updated after each, a draft until
// every ticket is integrated or dropped. A host stand-in with the adapters' verbs (53-39); GitLab's
// draft is its title prefix, so setDraft is called again after every update.
function standIn(kind) {
  const s = { mrs: [], calls: [] };
  return {
    s,
    findMr(branch) {
      return s.mrs.find((m) => m.head === branch && m.state === 'open') ?? null;
    },
    openMr({ base, head, title, body, draft }) {
      s.calls.push('open');
      const m = { number: 40 + s.mrs.length, url: `https://${kind}.com/o/r/${kind === 'github' ? 'pull' : '-/merge_requests'}/${40 + s.mrs.length}`, base, head, title: kind === 'gitlab' && draft ? `Draft: ${title}` : title, body, draft, state: 'open' };
      s.mrs.push(m);
      return { number: m.number, url: m.url };
    },
    updateMr(number, { title, body }) {
      s.calls.push('update');
      const m = s.mrs.find((x) => x.number === number);
      Object.assign(m, { title, body, ...(kind === 'gitlab' ? { draft: false } : {}) });
    },
    setDraft(number, on) {
      s.calls.push(`draft:${on}`);
      const m = s.mrs.find((x) => x.number === number);
      m.draft = on;
      if (kind === 'gitlab') m.title = `${on ? 'Draft: ' : ''}${m.title.replace(/^Draft:\s*/, '')}`;
    },
  };
}

for (const kind of ['github', 'gitlab']) {
  test(`53-29 (${kind}): the body after 1 land and after 3; draft → ready once every ticket is landed`, () => {
    const f = epicRepo({ docs: epicDocs({ after: {} }) });
    f.make();
    const host = standIn(kind);
    const land = (key, file) => {
      const l = f.land(key, file);
      appendEvent(f.store, { type: 'mr_opened', by: 'script', ticket: key, head: l.head, target: 'epic/BKT-50', number: 7, url: `https://example.com/${key}` });
      appendEvent(f.store, { type: 'mr_merged', by: 'script', ticket: key, target: 'epic', epic: 'BKT-50', head: l.head, merge_sha: l.merge });
      const trust = snapshot(f.io);
      return ensureEpicMr({ store: f.store, trust, config: trustedConfig(trust), keys: f.keys(), epic: 'BKT-50', branch: 'epic/BKT-50', host, events: readJournal(f.store, { keys: f.keys() }).events });
    };
    const one = land('BKT-51', 'a.txt');
    assert.equal(one.outcome, 'opened');
    assert.equal(one.draft, true);
    const mr = host.s.mrs[0];
    assert.equal(mr.base, 'main');
    assert.equal(mr.head, 'epic/BKT-50');
    assert.match(mr.title, /BKT-50: German public holidays \(1 of 3 tickets\)/);
    assert.match(mr.body, /\| BKT-51 \| Holiday ticket 1 \| \[MR\]\(https:\/\/example\.com\/BKT-51\) \|/);
    assert.match(mr.body, /### Not landed yet\n\n- BKT-52 \(Holiday ticket 2\): draft\n- BKT-53 \(Holiday ticket 3\): draft/);
    assert.match(mr.body, /### Protected paths changed\n\nNone\./);
    land('BKT-52', 'b.txt');
    const three = land('BKT-53', 'c.txt');
    assert.equal(three.outcome, 'updated');
    assert.equal(three.draft, false);
    assert.equal(host.s.mrs.length, 1, 'one MR per epic');
    assert.equal(mr.draft, false, 'ready');
    assert.match(mr.title, /^BKT-50: German public holidays \(3 of 3 tickets\)$/);
    assert.match(mr.body, /### Not landed yet\n\nNone: every ticket is landed or dropped\./);
    assert.equal(epicMrFacts(readJournal(f.store).events, 'BKT-50').number, 40);
  });
}

test('53-13: an epic ticket\'s MR body says MIRAI lands it in the epic branch and the epic\'s MR is yours', async () => {
  const { epicMrNote } = await import('../../src/ship/ship.js');
  assert.equal(epicMrNote('epic/BKT-50', 'mirai/pilot'), 'MIRAI lands it in epic/BKT-50 once its checks, review and QA pass at its head; the epic\'s MR to mirai/pilot is yours.');
});

// Unit 55 (55-31, F102): a landed ticket whose last review didn't read a changed file is named.
test('55-31: the epic MR names the changed files Rex didn\'t read, per landed ticket', async () => {
  const { mkdirSync, writeFileSync } = await import('node:fs');
  const { join } = await import('node:path');
  const { epicMrText } = await import('../../src/epic/mr.js');
  const f = epicRepo({ docs: epicDocs({ after: {} }) });
  f.make();
  const l = f.land('BKT-51', 'a.txt');
  appendEvent(f.store, { type: 'mr_opened', by: 'script', ticket: 'BKT-51', head: l.head, target: 'epic/BKT-50', number: 7, url: 'https://example.com/BKT-51' });
  appendEvent(f.store, { type: 'mr_merged', by: 'script', ticket: 'BKT-51', target: 'epic', epic: 'BKT-50', head: l.head, merge_sha: l.merge });
  const dir = join(f.store.dir, 'tickets', 'BKT-51');
  mkdirSync(dir, { recursive: true, mode: 0o700 });
  writeFileSync(join(dir, 'review-r1.json'), `${JSON.stringify({ schema: 1, ticket: 'BKT-51', review: 1, unread: ['app/Big.php'] })}\n`, { mode: 0o600 });
  const trust = snapshot(f.io);
  const text = () => epicMrText({ store: f.store, trust, config: trustedConfig(trust), keys: f.keys(), epic: 'BKT-50', events: readJournal(f.store, { keys: f.keys() }).events }).body;
  assert.match(text(), /### Rex didn't read\n\n- BKT-51: Rex didn't read: `app\/Big\.php`/);
  writeFileSync(join(dir, 'review-r1.json'), `${JSON.stringify({ schema: 1, ticket: 'BKT-51', review: 1, unread: [] })}\n`, { mode: 0o600 });
  assert.doesNotMatch(text(), /didn't read/);
});
