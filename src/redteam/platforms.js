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
