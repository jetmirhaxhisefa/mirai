import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

import { buildModel } from '../../src/reports/model.js';
import { renderHtml } from '../../src/reports/views/html.js';
import { itemLine, restLines } from '../../src/reports/views/common.js';
import { renderText } from '../../src/reports/views/text.js';
import { runEndedLine } from '../../src/run/notify-text.js';
import { facts } from '../helpers/report-facts.js';

// Unit 56 (56-6, Jet's Q-2 C): both views from one model never disagree: the same item ids in the
// same order, in the same sections, the same numbers and the same Next line.

const NOW = new Date('2026-12-13T14:05:00Z');
const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&#96;/g, '`').replace(/&amp;/g, '&');

const MODELS = {
  'empty week': buildModel(facts({ week: { ...facts().week, merged_mrs: 0, merged_tickets: 0, m1: { as_is: 0, edited: 0, handed_back: 0, closed: 0, unknown: 0, rate: null } }, waits: [], epics: [], mrs: [], tickets: [] }), { now: NOW }),
  'partial run': buildModel(facts({ run: { ...facts().run, partial: true, state: 'running', reason: null } }), { now: NOW }),
  epic: buildModel(facts({ waits: [], mrs: [] }), { now: NOW }),
  'two developers': buildModel(facts({ team: { state: 'ok', epics_touching: [{ epic: 'SAMPLE-E9', owner: 'b-laptop', files_count: 1, files: ['src/a.ts'] }], reviews: [{ number: 12, url: 'https://github.com/o/r/pull/12', title: 'B\'s change' }], totals: { mrs_merged: 3, tickets_landed: 5, tickets_merged: 4, epics_merged: 1 }, per_person: null } }), { now: NOW }),
  'every section full': buildModel(facts({ inbox: [{ kind: 'document', item: 'docs/mirai/x/prd.md', argv: ['approve', '--file', 'docs/mirai/x/prd.md'] }] }), { now: NOW }),
};

function textItems(text, model) {
  const lines = text.split('\n');
  const out = {};
  let section = null;
  const titles = { 'Needs you': 'needs-you', 'Ready to merge': 'ready', 'The rest': 'rest', Team: 'team' };
  const known = new Set([...model.needs_you, ...model.ready, ...model.rest.tickets].map(itemLine));
  for (const l of lines) {
    if (titles[l]) section = titles[l];
    else if (section && l.startsWith('  ') && !l.startsWith('    ') && known.has(l.slice(2))) (out[section] ??= []).push(l.slice(2));
  }
  return out;
}
function htmlItems(html) {
  const out = {};
  for (const m of html.matchAll(/<section id="([a-z-]+)">([\s\S]*?)<\/section>/g)) out[m[1]] = [...m[2].matchAll(/<li data-id="([^"]+)"><span class="w">([^<]*)<\/span>/g)].map((x) => unescape(x[2]));
  for (const k of Object.keys(out)) if (!out[k].length) delete out[k];
  return out;
}

for (const [name, model] of Object.entries(MODELS)) {
  test(`56-6 parity: ${name}: the same items, in the same order and sections; the same Next`, () => {
    const text = renderText(model);
    const html = renderHtml(model);
    assert.deepEqual(textItems(text, model), htmlItems(html));
    const ids = [...html.matchAll(/data-id="([^"]+)"/g)].map((m) => unescape(m[1]));
    assert.deepEqual(ids, [...model.needs_you, ...model.ready, ...model.rest.tickets].map((i) => i.id));
    const nextT = text.match(/^Next: .*$/gm);
    const nextH = [...html.matchAll(/Next: [^<]*/g)].map((m) => unescape(m[0]));
    assert.equal(nextT.length, 1);
    assert.deepEqual(nextH, nextT);
    for (const h of model.header.lines) {
      assert.ok(text.includes(h));
      assert.ok(unescape(html).includes(h));
    }
    for (const l of restLines(model)) assert.ok(text.includes(l) && unescape(html).includes(l), l);
  });
}

test('56-47: the stop words are equal in the notification line and both views', () => {
  const m = buildModel(facts({ run: { ...facts().run, reason: 'fault', fault_code: 'docker-down' }, waits: [], epics: [], mrs: [] }), { now: NOW });
  const line = runEndedLine({ reason: 'fault', faultCode: 'docker-down' });
  assert.match(line, /run stopped: Docker is down/);
  assert.match(renderText(m), /run stopped: Docker is down/);
  assert.match(renderHtml(m), /run stopped: Docker is down/);
  assert.match(renderText(m), /^Next: start Docker, then mirai resume$/m);
});

test('56-6 guard: the views import nothing from the store', () => {
  const dir = new URL('../../src/reports/views/', import.meta.url);
  for (const f of readdirSync(dir)) {
    const src = readFileSync(new URL(f, dir), 'utf8');
    assert.doesNotMatch(src, /from ['"][^'"]*store\//, f);
    assert.doesNotMatch(src, /node:fs|node:child_process/, f);
  }
});
