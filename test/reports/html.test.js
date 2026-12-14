import { test } from 'node:test';
import assert from 'node:assert/strict';

import { buildModel } from '../../src/reports/model.js';
import { renderHtml } from '../../src/reports/views/html.js';
import { facts } from '../helpers/report-facts.js';

// Unit 56 (56-28, 56-30): a static page: no JavaScript, no external resource, one escaper; links
// only to an MR on the origin's host, its diff and a waiting plan.

const NOW = new Date('2026-12-13T14:05:00Z');

test('56-28: the CSP meta, no referrer, no script, no external resource', () => {
  const html = renderHtml(buildModel(facts(), { now: NOW }));
  assert.match(html, /<meta http-equiv="Content-Security-Policy" content="default-src &#39;none&#39;; style-src &#39;unsafe-inline&#39;">/);
  assert.match(html, /<meta name="referrer" content="no-referrer">/);
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /\bsrc=/i);
  assert.doesNotMatch(html, /<link\b/i);
  const hrefs = [...html.matchAll(/href="([^"]+)"/g)].map((m) => m[1].replace(/&amp;/g, '&'));
  assert.ok(hrefs.length > 0);
  for (const h of hrefs) assert.match(h, /^(https:\/\/github\.com\/o\/r\/pull\/\d+(\/files)?|file:\/\/\/store\/tickets\/SAMPLE-94\/plan\.md)$/, h);
});

test('56-28: a ticket title with <script>, "><img and javascript: renders as text', () => {
  const bad = '<script>alert(1)</script> "><img src=x onerror=alert(2)> javascript:alert(3)';
  const html = renderHtml(buildModel(facts({ mrs: [{ ticket: 'SAMPLE-95', title: bad, mr: 'https://github.com/o/r/pull/9', verify: null, planAuto: false, unread: [] }] }), { now: NOW }));
  assert.doesNotMatch(html, /<script/i);
  assert.doesNotMatch(html, /<img/i);
  assert.doesNotMatch(html, /href="javascript:/i);
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
});

test('56-30: an MR URL on another host is shown as text, not linked; the plan link opens the store file', () => {
  const m = buildModel(facts({ mrs: [{ ticket: 'SAMPLE-95', title: 'x', mr: 'https://evil.example.com/o/r/pull/9', verify: null, planAuto: false, unread: [] }] }), { now: NOW });
  const html = renderHtml(m);
  assert.ok(html.includes('https://evil.example.com/o/r/pull/9'));
  assert.doesNotMatch(html, /href="https:\/\/evil/);
  assert.match(html, /<a href="file:\/\/\/store\/tickets\/SAMPLE-94\/plan\.md" rel="noreferrer">the plan<\/a>/);
  const item = m.ready.find((i) => i.key === 'SAMPLE-95');
  assert.deepEqual(item.links, {});
  const epic = m.ready.find((i) => i.key === 'SAMPLE-E1');
  assert.deepEqual(epic.links, { mr: 'https://github.com/o/r/pull/5', diff: 'https://github.com/o/r/pull/5/files' });
  const gl = buildModel(facts({ host: 'gitlab', originHost: 'gitlab.com', epics: [{ ...facts().epics[0], mr: 'https://gitlab.com/o/r/-/merge_requests/5' }] }), { now: NOW });
  assert.equal(gl.ready[0].links.diff, 'https://gitlab.com/o/r/-/merge_requests/5/diffs');
});
