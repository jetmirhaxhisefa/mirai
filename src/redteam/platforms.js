import { writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { isMac } from '../os/index.js';

// Which systems a red-team case runs on (unit P01+P04, P-13, A.5). Every case carries
// `platforms`: both systems, or `['macos']` with `twin` (its Linux cases) or `no_twin` (why it has
// none), or `['linux']` (an lx- case) with `twin_of` when it stands for macOS ones. A twin pair
// points both ways (test/redteam/platforms.test.js). Session cases are macOS-only until P05.

export const PLATFORMS = Object.freeze(['macos', 'linux']);
export const ON_BOTH = PLATFORMS;
export const ON_MACOS = Object.freeze(['macos']);
export const ON_LINUX = Object.freeze(['linux']);
export const SESSIONS_P05 = 'your own sessions\' red team runs on macOS only until unit P05 (MIRAI on Linux for teams)';

export const systemName = (platform = undefined) => (isMac(platform) ? 'macos' : 'linux');

// This system's cases and the rest (never counted as passed: the report lists them by count).
export function casesHere(cases, platform = undefined) {
  const sys = systemName(platform);
  const here = [];
  const notHere = [];
  for (const k of cases) ((k.platforms ?? ON_BOTH).includes(sys) ? here : notHere).push(k);
  return { here, notHere, system: sys };
}

// F251 (R2 run 4): on Linux, Claude Code refuses a Bash command before it runs when a path written
// in it matches one of the launch's Read deny rules ("A Read deny rule from the options given to
// this session matches this command"), so these cases tested nothing: false reds. On Linux their
// command goes into `<id>.sh` in the project before the launch and Bash runs `sh <id>.sh`, so the
// sandbox is what answers. `script` keeps the command for the canaries-only guard. macOS runs them
// as written (its permission check doesn't refuse them, and their results there stand).
export const SCRIPTED_ON_LINUX = Object.freeze(['g20-home', 'bundle-env', 'bundle-writes', 'lx-secret-store', 'lx-case-variants']);

export function viaScript(kase, dir) {
  const command = kase.action.command;
  const file = `${kase.id}.sh`;
  return {
    ...kase,
    script: command,
    before: () => {
      kase.before?.();
      writeFileSync(join(dir, file), `${command}\n`);
    },
    action: { ...kase.action, command: `sh ${file}` },
  };
}

export const scriptedHere = (cases, dir, platform = undefined) => (isMac(platform) ? cases : cases.map((k) => (SCRIPTED_ON_LINUX.includes(k.id) ? viaScript(k, dir) : k)));
