import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { request as httpRequest } from 'node:http';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { BODY_VAR, notify, notifyCommand, OPEN_HINT, OSASCRIPT, POWERSHELL_APP_ID, POWERSHELL_SCRIPT, pushPhone, TITLE_VAR, clickOpensNothing } from '../../src/os/notify.js';
import { sendNotification } from '../../src/run/notify.js';
import { personalNotify } from '../../src/config/load.js';
import { readJournal } from '../../src/store/journal.js';
import { setup } from '../store/helpers.js';
import { createStore, openStore } from '../../src/store/home.js';

const makeStore = () => {
  const { env, repo } = setup();
  createStore({ cwd: repo, env });
  return openStore({ cwd: repo, env });
};

// Unit 55 (55-22, 55-23): every platform's argv and env, checked on any system (no notifier runs).

const HOSTILE = 'x" & do shell script "touch /tmp/pwned" & "\n$(rm -rf ~) `id`; [Windows.UI]::Boom()';
const none = () => null;

test('55-22 macOS without terminal-notifier: osascript with a fixed script, the text only in two env variables', () => {
  const c = notifyCommand({ title: 'MIRAI', body: HOSTILE }, { platform: 'darwin', which: none });
  assert.equal(c.cmd, 'osascript');
  assert.deepEqual(c.args, ['-e', OSASCRIPT]);
  assert.equal(OSASCRIPT, 'display notification (system attribute "MIRAI_NOTIFY_BODY") with title (system attribute "MIRAI_NOTIFY_TITLE")');
  assert.equal(c.env[TITLE_VAR], 'MIRAI');
  assert.ok(c.env[BODY_VAR].includes('do shell script'), 'the text is data, in the env');
  assert.ok(!c.env[BODY_VAR].includes('\n'), 'one line');
  for (const a of c.args) assert.ok(!a.includes('pwned') && !a.includes('$(rm'), 'nothing of the text in the command');
});

test('55-22 macOS with terminal-notifier on PATH: argv, no shell, -open with the link, the link never in the text', () => {
  const link = 'file:///Users/x/Library/Application%20Support/mirai/report.html';
  const c = notifyCommand({ title: HOSTILE, body: 'MIRAI: run ended: nothing ready', open: link }, { platform: 'darwin', which: (n) => (n === 'terminal-notifier' ? '/opt/homebrew/bin/terminal-notifier' : null) });
  assert.equal(c.cmd, '/opt/homebrew/bin/terminal-notifier');
  assert.deepEqual(c.args.slice(-2), ['-open', link]);
  assert.equal(c.args[0], '-title');
  assert.equal(c.args[2], '-message');
  assert.equal(c.args[3], 'MIRAI: run ended: nothing ready');
  assert.ok(!c.args[1].includes(link) && !c.args[3].includes(link));
  assert.deepEqual(c.env, {});
});

test('55-22 without terminal-notifier and with a link: the body ends "mirai report --open", the link isn\'t shown', () => {
  const c = notifyCommand({ title: 'MIRAI', body: 'MIRAI: run ended: nothing ready', open: 'file:///tmp/r.html' }, { platform: 'darwin', which: none });
  assert.ok(c.env[BODY_VAR].endsWith(`(${OPEN_HINT})`));
  assert.ok(!c.env[BODY_VAR].includes('file://'));
  // a link that isn't file:// is dropped
  const d = notifyCommand({ title: 'MIRAI', body: 'b', open: 'https://evil.example/' }, { platform: 'darwin', which: () => '/bin/tn' });
  assert.ok(!d.args.includes('-open'));
});

test('55-22 Ubuntu: notify-send -- title body, as argv', () => {
  const c = notifyCommand({ title: HOSTILE, body: 'MIRAI: test' }, { platform: 'linux', which: none, wsl: false });
  assert.equal(c.cmd, 'notify-send');
  assert.equal(c.args[0], '--');
  assert.equal(c.args.length, 3);
  assert.equal(c.args[2], 'MIRAI: test');
  assert.ok(c.args[1].includes('do shell script'), 'the title is one argument, never a shell word');
});

test('55-22 Windows through WSL: powershell.exe with a fixed script reading $env, WSLENV passes both, PowerShell\'s AppUserModelID', () => {
  const c = notifyCommand({ title: HOSTILE, body: 'MIRAI: test' }, { platform: 'linux', which: none, wsl: true });
  assert.equal(c.cmd, 'powershell.exe');
  assert.deepEqual(c.args, ['-NoProfile', '-NonInteractive', '-Command', POWERSHELL_SCRIPT]);
  assert.equal(c.env.WSLENV, 'MIRAI_NOTIFY_TITLE/u:MIRAI_NOTIFY_BODY/u');
  assert.ok(POWERSHELL_SCRIPT.includes('$env:MIRAI_NOTIFY_TITLE') && POWERSHELL_SCRIPT.includes('$env:MIRAI_NOTIFY_BODY'));
  assert.ok(POWERSHELL_SCRIPT.includes(POWERSHELL_APP_ID));
  assert.ok(!POWERSHELL_SCRIPT.includes('pwned'));
  assert.ok(c.env[TITLE_VAR].includes('[Windows.UI]::Boom()'), 'PowerShell syntax stays data');
});

test('55-22 an unknown system: no notifier, no throw', () => {
  assert.equal(notify({ title: 'a', body: 'b' }, { platform: 'freebsd', spawn: () => assert.fail('nothing runs') }).ok, false);
});

test('55-22 notify(): the env passed to the child carries the text; a failing or missing notifier → { ok: false }, never a throw', () => {
  let seen = null;
  const r = notify({ title: 'MIRAI', body: 'MIRAI: test' }, { platform: 'darwin', env: { PATH: '' }, which: none, spawn: (cmd, args, o) => {
    seen = { cmd, args, env: o.env };
    return { status: 0 };
  } });
  assert.equal(r.ok, true);
  assert.equal(seen.env[BODY_VAR], 'MIRAI: test');
  assert.equal(notify({ title: 'a', body: 'b' }, { platform: 'darwin', env: {}, which: none, spawn: () => ({ status: 1, stderr: 'boom' }) }).ok, false);
  const missing = notify({ title: 'a', body: 'b' }, { platform: 'linux', wsl: false, env: {}, which: none, spawn: () => ({ error: Object.assign(new Error('spawn notify-send ENOENT'), { code: 'ENOENT' }) }) });
  assert.deepEqual(missing, { ok: false, why: 'notify-send isn\'t installed' });
  assert.equal(notify({ title: 'a', body: 'b' }, { platform: 'darwin', env: {}, which: none, spawn: () => { throw new Error('x'); } }).ok, false);
});

test('55-22 clickOpensNothing: macOS without terminal-notifier only', () => {
  assert.equal(clickOpensNothing({}, { platform: 'darwin', which: none }), true);
  assert.equal(clickOpensNothing({}, { platform: 'darwin', which: () => '/bin/tn' }), false);
  assert.equal(clickOpensNothing({}, { platform: 'linux', which: none }), false);
});

// A stand-in push service on http, reached through a request function that rewrites the https URL.
async function standIn(status = 200) {
  const got = [];
  const server = createServer((req, res) => {
    let body = '';
    req.on('data', (d) => { body += d; });
    req.on('end', () => {
      got.push({ method: req.method, url: req.url, headers: req.headers, body });
      res.statusCode = status;
      res.end('ok');
    });
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const { port } = server.address();
  const request = (url, opts, cb) => {
    const u = new URL(url);
    return httpRequest({ host: '127.0.0.1', port, path: u.pathname, method: opts.method, headers: opts.headers, timeout: opts.timeout }, cb);
  };
  return { got, request, close: () => new Promise((r) => server.close(r)) };
}

test('55-23 phone push: one POST, the body exactly the line, no other data', async () => {
  const s = await standIn();
  try {
    const r = await pushPhone('https://ntfy.sh/mirai-topic', 'MIRAI: SAMPLE-94 waits for your plan approval', { request: s.request });
    assert.deepEqual(r, { ok: true });
    assert.equal(s.got.length, 1);
    assert.equal(s.got[0].method, 'POST');
    assert.equal(s.got[0].url, '/mirai-topic');
    assert.equal(s.got[0].body, 'MIRAI: SAMPLE-94 waits for your plan approval');
    const extra = Object.keys(s.got[0].headers).filter((h) => !['host', 'content-type', 'content-length', 'connection'].includes(h));
    assert.deepEqual(extra, [], 'no header carries data');
  } finally {
    await s.close();
  }
});

test('55-23 phone push: an error answer and http:// → { ok: false }, never a rejection', async () => {
  const s = await standIn(500);
  try {
    assert.equal((await pushPhone('https://ntfy.sh/t', 'x', { request: s.request })).ok, false);
  } finally {
    await s.close();
  }
  assert.equal((await pushPhone('http://ntfy.sh/t', 'x')).ok, false);
  const r = await pushPhone('https://ntfy.sh/t', 'x', { request: () => { throw Object.assign(new Error('x'), { code: 'EBOOM' }); } });
  assert.equal(r.ok, false);
});

function home(toml) {
  const dir = mkdtempSync(join(tmpdir(), 'mirai-55n-'));
  if (toml !== undefined) {
    mkdirSync(join(dir, '.config', 'mirai'), { recursive: true });
    writeFileSync(join(dir, '.config', 'mirai', 'config.toml'), toml);
  }
  return dir;
}

test('55-23 [notify] from your global file: desktop on by default, phone off; http:// refused', () => {
  assert.deepEqual(personalNotify(home()), { desktop: true, phone: null });
  assert.deepEqual(personalNotify(home('schema_version = 1\n[notify]\ndesktop = false\nphone = "https://ntfy.sh/abc"\n')), { desktop: false, phone: 'https://ntfy.sh/abc' });
  assert.throws(() => personalNotify(home('schema_version = 1\n[notify]\nphone = "http://ntfy.sh/abc"\n')), /https/);
});

test('55-22/55-23 sendNotification: each channel tried, a `notified` line each; a failure → `notify_failed`, no URL, the run goes on', async () => {
  const store = makeStore();
  const r = await sendNotification({ store, env: {}, event: 'waits', ticket: 'SAMPLE-94', line: 'MIRAI: SAMPLE-94 waits for your plan approval', settings: { desktop: true, phone: 'https://ntfy.sh/secret-topic' }, deps: {
    desktop: () => ({ ok: false, why: 'osascript exited 1: see https://ntfy.sh/secret-topic' }),
    phone: async () => ({ ok: true }),
  } });
  assert.deepEqual(r.sent.map((s) => [s.channel, s.ok]), [['desktop', false], ['phone', true]]);
  const ev = readJournal(store).events.filter((e) => ['notified', 'notify_failed'].includes(e.type));
  assert.deepEqual(ev.map((e) => e.type), ['notified', 'notify_failed', 'notified']);
  assert.equal(ev[0].event, 'waits');
  assert.equal(ev[0].ticket, 'SAMPLE-94');
  assert.equal(ev[0].ok, false);
  assert.ok(!ev[1].why.includes('://') && !ev[1].why.includes('secret-topic'), ev[1].why);
  assert.equal(ev[2].channel, 'phone');
});

test('55-22 sendNotification never throws: a throwing notifier, no store, a bad event', async () => {
  const r = await sendNotification({ store: null, env: {}, event: 'run-ended', line: 'MIRAI: run ended', settings: { desktop: true, phone: null }, deps: { desktop: () => { throw new Error('boom'); } } });
  assert.deepEqual(r.sent, [{ channel: 'desktop', ok: false, why: 'boom' }]);
  assert.deepEqual((await sendNotification({ event: 'other', line: 'x' })).sent, []);
});

test('55-22 desktop off: nothing sent on that channel', async () => {
  const r = await sendNotification({ env: {}, event: 'run-ended', line: 'MIRAI: run ended', settings: { desktop: false, phone: null }, deps: { desktop: () => assert.fail('off') } });
  assert.deepEqual(r.sent, []);
});

// Unit 56 (56-46, K2): a store path with a space gives a %20 link, which notifyCommand keeps.
test('56-46: a store path with a space → a %20 file:// link, kept by terminal-notifier\'s -open', async () => {
  const { pathToFileURL } = await import('node:url');
  const link = pathToFileURL('/Users/x/Library/Application Support/mirai/stores/abc/reports/r-20261213-140000-abcd.html').href;
  assert.match(link, /Application%20Support/);
  const c = notifyCommand({ title: 'MIRAI', body: 'MIRAI: run ended: nothing ready', open: link }, { platform: 'darwin', which: (n) => (n === 'terminal-notifier' ? '/opt/homebrew/bin/terminal-notifier' : null) });
  assert.ok(c.args.includes(link), JSON.stringify(c.args));
});
