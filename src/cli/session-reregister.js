import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { openStore } from '../store/home.js';
import { snapshot } from '../trust/snapshot.js';
import { install, policyFiles, sessionServer, status } from '../mcp/session.js';

// F275 (58i rehearsal; Jet's A, 2026-12-23): after `mirai init --refresh` and its commit, your own
// `mirai baseline` brings MIRAI's server for your Claude Code sessions up to date, so there is no
// separate step to forget (the rehearsal's session ran the old MIRAI for hours after a refresh).
// Its limits:
// - only a registration MIRAI made already, in each Claude Code config it was made in (the policy
//   files name them); it never makes a new one (registering is yours: mirai session-server install);
// - only from the integration branch's commit (the trust root), and only once the refresh is
//   committed: a work tree whose lock isn't the commit's changes nothing, and says so;
// - in your terminal only: an agent's run and a session's /mirai baseline (the worker, no terminal)
//   never come here;
// - a failure never changes the baseline's result: it prints the command to run.
// Outside the cage on purpose (src/cli/, not src/mcp/): it runs in your terminal, never beside an
// agent. Returns { done: [config…], skipped, failed } for its tests.

const configArg = (c) => (c ? `CLAUDE_CONFIG_DIR=${c} ` : '');

function gitShow(cwd, spec) {
  try {
    return execFileSync('/usr/bin/git', ['show', spec], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1' } });
  } catch {
    return null;
  }
}

export function reRegisterSessionServer(io, deps = {}) {
  const out = { done: [], skipped: null, failed: null };
  if (io.stdout?.isTTY !== true || io.stdin?.isTTY !== true) return { ...out, skipped: 'not a terminal' };
  let store;
  try {
    store = (deps.openStore ?? openStore)({ cwd: io.cwd, env: io.env });
  } catch {
    return { ...out, skipped: 'no store' };
  }
  const configs = [...new Set((deps.policyFiles ?? policyFiles)(store).map((p) => {
    try {
      return JSON.parse(readFileSync(p.file, 'utf8')).claude_config ?? null;
    } catch {
      return undefined;
    }
  }).filter((c) => c !== undefined))];
  if (!configs.length) return { ...out, skipped: 'never registered' };
  const command = (c) => `${configArg(c)}mirai session-server install`;
  // The refresh must be committed: the work tree's lock is the integration branch commit's.
  const committed = (deps.gitShow ?? gitShow)(store.checkout, `refs/heads/${store.branch}:.mirai/mirai.lock`);
  let worktree = null;
  try {
    worktree = readFileSync(join(store.checkout, '.mirai', 'mirai.lock'), 'utf8');
  } catch {
    worktree = null;
  }
  if (committed === null || worktree === null || committed !== worktree) {
    io.stderr.write(`note: MIRAI's server for your sessions wasn't registered again: the refresh isn't committed on ${store.branch} yet (its .mirai/mirai.lock differs); commit it, then run: mirai baseline (or ${command(configs[0])})\n`);
    return { ...out, skipped: 'not committed' };
  }
  let trust;
  try {
    trust = (deps.snapshot ?? snapshot)({ cwd: io.cwd, env: io.env });
  } catch (err) {
    io.stderr.write(`note: MIRAI's server for your sessions wasn't registered again (${err.message}); run: ${command(configs[0])}\n`);
    return { ...out, failed: err.message };
  }
  const envFor = (c) => {
    const env = { ...io.env };
    if (c) env.CLAUDE_CONFIG_DIR = c;
    else delete env.CLAUDE_CONFIG_DIR;
    return env;
  };
  // Every config's policy after this, so registering one doesn't prune another's.
  let keep = [];
  try {
    keep = configs.map((c) => (deps.sessionServer ?? sessionServer)({ store, trust, env: envFor(c), write: false }).policySha256);
  } catch {
    keep = [];
  }
  for (const c of configs) {
    try {
      const s = (deps.status ?? status)({ store, env: envFor(c), trust, timeout: 15_000 });
      if (s.state !== 'stale') continue; // current, removed by you (missing), not MIRAI's, or no claude
      const r = (deps.install ?? install)({ store, trust, env: envFor(c), timeout: 15_000, keep });
      if (!r.done) throw new Error('claude isn\'t on your PATH');
      out.done.push(c);
    } catch (err) {
      out.failed = err.message;
      io.stderr.write(`note: MIRAI's server for your sessions wasn't registered again (${String(err.message).slice(0, 200)}); run: ${command(c)}\n`);
    }
  }
  if (out.done.length) io.stdout.write(`MIRAI's server for your sessions: registered again from ${store.branch} at ${trust.baseSha.slice(0, 12)} (${out.done.map((c) => c ?? 'the default Claude Code config').join(', ')}); restart your open Claude Code session to use it\n`);
  return out;
}
