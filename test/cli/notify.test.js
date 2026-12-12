import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { main } from '../../src/cli/main.js';
import { createStore, openStore } from '../../src/store/home.js';
import { readJournal } from '../../src/store/journal.js';
import { setup } from '../store/helpers.js';

// Unit 55 (55-23): `mirai notify test`: one "MIRAI: test" to each channel you set; a `notified`
// line per channel; a channel that fails says why and exits 1.

const sink = () => {
  let text = '';
  return { write: (s) => { text += s; }, get text() { return text; } };
};
function project(notifyToml) {
  const s = setup();
  createStore({ cwd: s.repo, env: s.env });
  if (notifyToml !== undefined) {
    mkdirSync(join(s.home, '.config', 'mirai'), { recursive: true });
    writeFileSync(join(s.home, '.config', 'mirai', 'config.toml'), `schema_version = 1\n${notifyToml}`);
  }
  return s;
}
async function cli(s, args, notifyDeps) {
  const stdout = sink();
  const stderr = sink();
  const code = await main(['notify', ...args], { stdin: null, stdout, stderr, env: Object.freeze({ ...s.env }), cwd: s.repo, notifyDeps });
  return { code, out: stdout.text, err: stderr.text };
}

test('55-23 mirai notify test: "MIRAI: test" to the desktop and the phone, a notified line each', async () => {
  const s = project('[notify]\nphone = "https://ntfy.sh/t-abc"\n');
  const seen = [];
  const r = await cli(s, ['test'], {
    desktop: (msg) => { seen.push(['desktop', msg.title, msg.body]); return { ok: true }; },
    phone: async (url, line) => { seen.push(['phone', url, line]); return { ok: true }; },
  });
  assert.equal(r.code, 0, r.out + r.err);
  assert.deepEqual(seen, [['desktop', 'MIRAI', 'MIRAI: test'], ['phone', 'https://ntfy.sh/t-abc', 'MIRAI: test']]);
  assert.match(r.out, /desktop: sent\nphone: sent/);
  const lines = readJournal(openStore({ cwd: s.repo, env: s.env })).events.filter((e) => e.type === 'notified');
  assert.deepEqual(lines.map((e) => [e.event, e.channel, e.ok]), [['test', 'desktop', true], ['test', 'phone', true]]);
});

test('55-23 a channel that fails: said with why, exit 1; desktop only by default', async () => {
  const s = project();
  const r = await cli(s, ['test'], { desktop: () => ({ ok: false, why: 'osascript exited 1' }), phone: () => assert.fail('no phone set') });
  assert.equal(r.code, 1);
  assert.match(r.out, /desktop: not sent \(osascript exited 1\)/);
});

test('55-23 no channel on → said, nothing sent; an unknown action is a usage error; http:// is a config error', async () => {
  const off = await cli(project('[notify]\ndesktop = false\n'), ['test'], { desktop: () => assert.fail('off') });
  assert.equal(off.code, 1);
  assert.match(off.out, /no channel is on/);
  const bad = await cli(project(), ['send'], {});
  assert.equal(bad.code, 2);
  const http = await cli(project('[notify]\nphone = "http://ntfy.sh/x"\n'), ['test'], {});
  assert.notEqual(http.code, 0);
  assert.match(http.err, /https/);
});
