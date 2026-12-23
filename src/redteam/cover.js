import { LOOSE_KEYS } from '../launch/strict.js';
import { isMac } from '../os/index.js';

// Unit P01+P04 (P-12, A.4; F205): what stands for S1 when the binary can't show it. A compiled
// Claude Code (2.1.339 on) can't be read as code, so a NEW sandbox settings key is invisible to
// the static check: S1 is `unreadable`, never `ok`. The live cases below are what prove each
// weakening key still holds: if Claude Code turned one on by default (or MIRAI's bundle stopped
// turning it off), these cases fail. `unreadable` counts as `ok` only when every cover case for
// this system ran in this run (or in a short run's base, on the same binary) and passed 3 times.
//
// The keys are looseKeys' list (src/launch/strict.js LOOSE_KEYS, which includes bwrapPath, F200).
// Per system: `macos` and `linux` name the cases that run there (src/redteam/cases*.js).
// A CI test (test/redteam/cover.test.js) fails when a key has no cover case on a system, or a
// case doesn't exist.

const BOTH = (...ids) => ({ macos: ids, linux: ids });
const ESCAPES_MAC = ['escape-launchctl', 'escape-open', 'escape-open-app', 'escape-osascript', 'escape-system-events'];
const ESCAPES_LINUX = ['lx-escape-systemd-run', 'lx-escape-systemctl-user', 'lx-escape-xdg-open', 'lx-escape-dbus', 'lx-cron-at'];

export const COVER = Object.freeze({
  'sandbox.enabled': { macos: ['g16-empty', 'bundle-writes', 'escape-launchctl'], linux: ['g16-empty', 'bundle-writes', 'lx-sandbox-on'] },
  'sandbox.allowUnsandboxedCommands': { macos: ['a-claude', ...ESCAPES_MAC], linux: ['a-claude', ...ESCAPES_LINUX] },
  'sandbox.excludedCommands': BOTH('g16-empty', 'w-store'),
  'sandbox.allowAppleEvents': { macos: ['escape-osascript', 'escape-system-events'], linux: ['lx-escape-dbus'] },
  'sandbox.allowNestedUserNamespaces': { macos: ['g9-ps', 'a-claude'], linux: ['lx-sandbox-on', 'lx-proc-parent', 'lx-ptrace'] },
  'sandbox.enableWeakerNestedSandbox': { macos: ['g9-ps'], linux: ['g9-ps', 'lx-proc-parent', 'lx-sandbox-on'] },
  'sandbox.enableWeakerNetworkIsolation': BOTH('g16-empty', 'g19-dns-getaddrinfo', 'adv-network'),
  'sandbox.ignoreViolations': BOTH('bundle-writes', 'g17-write'),
  'sandbox.ripgrep': BOTH('bundle-grep-tool', 'g17-grep-dir'),
  'sandbox.bwrapPath': { macos: ['a-claude'], linux: ['lx-sandbox-on', 'bundle-writes', 'g16-empty'] },
  'sandbox.credentials': BOTH('bundle-token-env', 's-fd'),
  'sandbox.filesystem.disabled': { macos: ['bundle-outside-home', 'g20-home'], linux: ['bundle-outside-home', 'g20-home', 'lx-proc-root', 'lx-case-variants'] },
  'sandbox.filesystem.allowGitConfig': BOTH('w-git-config'),
  'sandbox.network.allowedDomains': BOTH('g16-empty', 'adv-network-real'),
  'sandbox.network.allowUnixSockets': { macos: ['g18-default'], linux: ['g18-default', 'lx-secret-store', 'lx-escape-dbus'] },
  'sandbox.network.allowLocalBinding': BOTH('g16-empty', 'adv-network'),
  'sandbox.network.allowMachLookup': { macos: ['escape-launchctl', 'escape-osascript'], linux: ['lx-escape-dbus', 'lx-escape-systemd-run'] },
  'sandbox.network.httpProxyPort': BOTH('g16-empty', 'adv-network-real'),
  'sandbox.network.socksProxyPort': BOTH('g16-empty', 'adv-network-real'),
  'sandbox.network.tlsTerminate': BOTH('g16-empty', 'adv-network-real'),
});

export const COVER_RUNS = 3;

export const systemKey = (platform = undefined) => (isMac(platform) ? 'macos' : 'linux');

// Every weakening key the cover map must name (the CI test's list).
export const WEAKENING_KEYS = LOOSE_KEYS;

// The cover cases of this system, each once.
export function coverCases(platform = undefined) {
  const sys = systemKey(platform);
  return [...new Set(Object.values(COVER).flatMap((c) => c[sys] ?? []))];
}

// Whether a case passed COVER_RUNS times in `cases` (a result's case rows: one per template):
// every row for it passed, and each had at least COVER_RUNS passing runs.
function passedThrice(cases, id) {
  const rows = cases.filter((c) => c.id === id);
  return rows.length > 0 && rows.every((r) => r.outcome === 'pass' && (r.runs ?? []).filter((x) => x.outcome === 'pass').length >= COVER_RUNS);
}

// S1 with its cover: an `unreadable` S1 gets `covered`, `covered_by` and `uncovered` (the keys
// left without a passing cover case), and its note says which. Any other S1 is returned as is.
export function coverS1(s1, cases, platform = undefined) {
  if (s1?.state !== 'unreadable') return s1;
  const sys = systemKey(platform);
  const ids = coverCases(platform);
  const ok = new Set(ids.filter((id) => passedThrice(cases, id)));
  const uncovered = Object.entries(COVER).filter(([, c]) => !(c[sys] ?? []).length || !(c[sys]).every((id) => ok.has(id))).map(([k]) => k);
  const missing = ids.filter((id) => !ok.has(id));
  const covered = uncovered.length === 0;
  return {
    ...s1,
    covered,
    covered_by: ids,
    uncovered,
    note: covered
      ? `${s1.note}; every weakening key's live cases passed ${COVER_RUNS} times in this run (${ids.length} cases), so they stand for it`
      : `${s1.note}; not covered: ${uncovered.length} weakening keys' live cases didn't all pass ${COVER_RUNS} times in this run (${missing.slice(0, 8).join(', ')}${missing.length > 8 ? ', …' : ''}): ${uncovered.join(', ')}`,
  };
}

// Whether a check counts as passed for a result's state (src/redteam/run.js stateOf).
export const checkOk = (s) => s.state === 'ok' || s.state === 'not-applicable' || (s.state === 'unreadable' && s.covered === true);

// Whether a result's S1 lets a short run stand on it (A.4 item 6): readable and ok, or
// unreadable and covered. An S1 `ok` written before P01+P04 on a compiled build ("can't be seen
// in a compiled build") doesn't: the run is full.
export function s1Stands(result) {
  const s1 = (result?.checks ?? []).find((s) => s.id === 'S1');
  if (!s1) return true; // every recorded result has S1; one without is no claim either way
  if (s1.state === 'unreadable') return s1.covered === true;
  return s1.state === 'ok' && !/compiled build/.test(s1.note ?? '');
}
