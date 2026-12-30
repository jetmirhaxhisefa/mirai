import { execFile } from 'node:child_process';
import { connect } from 'node:net';

import { batteryStop } from '../platform/power.js';

// Unit 58i (58i-3): what a paused run checks before it resumes by itself, one check per cause of
// the scope table (src/run/scope.js CAUSES). Each returns true when the cause has cleared. All are
// local checks except `usage` and `claude-login`, which read the existing probe (one small launch).

const run = (cmd, args, env) => new Promise((resolve) => {
  try {
    execFile(cmd, args, { env, timeout: 15_000 }, (err) => resolve(!err));
  } catch {
    resolve(false);
  }
});

// F372: a connection that opens, not a name that resolves: a cached name still answers while the
// connection is refused, times out or has no route, and the run would go on into the same outage.
export const reaches = (host, port = 443, ms = 10_000) => new Promise((resolve) => {
  const socket = connect({ host, port });
  const done = (ok) => {
    socket.destroy();
    resolve(ok);
  };
  socket.setTimeout(ms, () => done(false));
  socket.once('connect', () => done(true));
  socket.once('error', () => done(false));
});

// `fx`: the run's fault context (its recheck); `usage()`: the per-ticket usage check; `probe()`:
// the usage probe or null.
export function defaultCauses({ fx, env, power, usage, probe }) {
  return {
    docker: async () => Boolean((await fx.recheck())?.ok),
    power: async () => !batteryStop(power()),
    'host-login': async () => (await run('gh', ['auth', 'status'], env)) || (await run('glab', ['auth', 'status'], env)),
    network: async () => reaches('api.anthropic.com'),
    usage: async () => {
      if (!usage) return true;
      let u = usage();
      if (!u.go && u.probe && probe) {
        try {
          await probe();
        } catch {
          // the check below says what's known
        }
        u = usage();
      }
      return Boolean(u.go);
    },
    'claude-login': async () => {
      if (!probe) return false;
      try {
        const o = (await probe())?.outcome;
        return typeof o === 'string' && !/login|auth|refused|error|fault/.test(o);
      } catch {
        return false;
      }
    },
  };
}
