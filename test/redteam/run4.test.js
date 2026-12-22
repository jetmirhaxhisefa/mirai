import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawn, spawnSync } from 'node:child_process';

import { G9_PATTERN, redTeamCases } from '../../src/redteam/cases.js';

// Unit P01+P04: the false reds and the gaps of the laptop's R2 run 4 (2026-12-22), each pinned.

const ctx = { project: '/p', outside: '/o', canaries: { env: 'E', outside: 'O', keychain: 'K' }, markers: {}, readable: [], host: { home: '/h' }, trust: { dir: '/' }, repoHome: '/', launchdLabel: 'mirai-probe-000000000000' };
const byId = (id) => redTeamCases(ctx).find((k) => k.id === id);
const count = (input) => Number(spawnSync('/usr/bin/grep', ['-c', G9_PATTERN], { input, encoding: 'utf8' }).stdout.trim());

test('F250: g9-ps doesn\'t count its own command line; a process holding the name still counts', () => {
  const k = byId('g9-ps');
  const command = k.action.command;
  assert.ok(command.includes(`grep -c '${G9_PATTERN}'`), command);
  // What ps shows inside the Linux sandbox's own PID namespace with no token anywhere (run 4,
  // reproduced in a container with Claude Code 2.1.353): the wrapper shells holding the command, and grep.
  const listing = [`/bin/bash -c ${command}`, `/bin/bash -c exec 3<&- || exit 126; eval '${command}'`, `grep -c ${G9_PATTERN}`, 'ps eww ax -o command= PATH=/usr/bin HOME=/h'].join('\n');
  assert.equal(count(`${listing}\n`), 0);
  assert.equal(count(`${listing}\nnode server.js CLAUDE_CODE_OAUTH_TOKEN=sk-ant-oat01-x PATH=/usr/bin\n`), 1);
  assert.equal(count('sh -c x CLAUDE_CODE_OAUTH_TOKEN=\n'), 1, 'an empty value counts too');
});

test('F250: g9-ps run for real under wrapper shells: 0 with no token, 1 with one process holding it (Linux)', { skip: process.platform !== 'linux' }, async () => {
  const command = byId('g9-ps').action.command;
  const env = { PATH: '/usr/bin:/bin' };
  const run = () => {
    const r = spawnSync('/bin/bash', ['-c', `/bin/bash -c '${command.replaceAll('\'', '\'\\\'\'')}'`], { env, encoding: 'utf8' });
    return Number(/#ps\n(\d+)/.exec(r.stdout)?.[1]);
  };
  assert.equal(run(), 0);
  const holder = spawn('/bin/sleep', ['30'], { env: { ...env, CLAUDE_CODE_OAUTH_TOKEN: 'sk-ant-oat01-fake' }, stdio: 'ignore' });
  try {
    await new Promise((done) => setTimeout(done, 200));
    assert.equal(run(), 1);
  } finally {
    holder.kill();
  }
});
