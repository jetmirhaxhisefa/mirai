import { execFile } from 'node:child_process';
import { lookup } from 'node:dns/promises';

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

const withTimeout = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(() => r(false), ms).unref?.())]);

// `fx`: the run's fault context (its recheck); `usage()`: the per-ticket usage check; `probe()`:
// the usage probe or null.
export function defaultCauses({ fx, env, power, usage, probe }) {
  return {
    docker: async () => Boolean((await fx.recheck())?.ok),
    power: async () => !batteryStop(power()),
    'host-login': async () => (await run('gh', ['auth', 'status'], env)) || (await run('glab', ['auth', 'status'], env)),
    network: async () => withTimeout(lookup('api.anthropic.com').then(() => true, () => false), 10_000),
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
