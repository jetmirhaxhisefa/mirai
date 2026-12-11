import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { runChecks } from './checks.js';
import { claudeAuthStatus } from './live.js';

// The 2-second check before a run (unit 47, Scope 4; Jet's decision 5): `mirai run` (driveTicket),
// `mirai plan` and `mirai build` run the night checks first, without the smoke launch, as doctor
// reports them; a red stops the command before the run lock, with doctor's fix line. A stale red
// team used to show only when the first launch was refused, minutes in. The checks each launch
// makes (checkRedTeam, the branch checks) stay: this only moves the failure to the start.
//
// The budget: the night checks only (no session, overlay or image scan), the red team's binary
// hash cached (src/redteam/key.js), one Docker call. `checks`: options for runChecks; a launch's
// own red-team stand-in and Claude Code (launchOptions.status, .claude) are used when given, so
// the check judges what the launch will run.

export class PreflightError extends MiraiError {
  constructor(message, { hint, items }) {
    super(message, EXIT.BLOCKED);
    this.name = 'PreflightError';
    this.code = 'preflight';
    this.hint = hint;
    this.items = items;
  }
}

// Returns the night items when none is red; throws PreflightError when one is. `what`: the
// command, for the message ("mirai run PMT-31").
export async function preflight({ cwd, env, what = 'this command', checks = {}, launchOptions = {}, ownRun = null }) {
  const items = await runChecks({
    cwd, env, ...(launchOptions.status ? { redTeam: launchOptions.status } : {}),
    ...(launchOptions.claude ? { claudeAuth: (o) => claudeAuthStatus({ ...o, binary: launchOptions.claude }) } : {}),
    ...checks, mode: 'preflight', ...(ownRun ? { ownRun } : {}),
  });
  const reds = items.filter((i) => i.night && i.state === 'red');
  if (!reds.length) return items;
  const first = reds[0];
  const more = reds.slice(1).map((i) => `${i.title}: ${i.hint ?? 'see mirai doctor'}`);
  throw new PreflightError(`${what} stopped before it started: doctor found ${reds.length === 1 ? 'a red item' : `${reds.length} red items`}: ${reds.map((i) => `${i.title} (${i.detail})`).join('; ').slice(0, 900)}`, {
    hint: `${first.hint ?? 'mirai doctor'}${more.length ? `; then ${more.join('; ')}` : ''}`.slice(0, 900),
    items: reds,
  });
}

// Unit 52 (52-40, F93): the launcher on your PATH and this project's copy at different versions.
// The launcher passes its version and path (MIRAI_LAUNCHER_VERSION, MIRAI_LAUNCHER_PATH, set by
// bin/launch.js). One note, never a stop; none when they match or the launcher isn't known.
const parts = (v) => String(v ?? '').split(/[.+-]/).slice(0, 3).map((n) => Number.parseInt(n, 10) || 0);
export function compareVersions(a, b) {
  const x = parts(a);
  const y = parts(b);
  for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
  return 0;
}
export function versionNote(env, copyVersion) {
  const launcher = env?.MIRAI_LAUNCHER_VERSION;
  if (!launcher || !/^\d+\.\d+\.\d+/.test(launcher) || !copyVersion) return null;
  const c = compareVersions(copyVersion, launcher);
  if (c === 0) return null;
  if (c > 0) return `this terminal runs launcher ${launcher} (${env.MIRAI_LAUNCHER_PATH ?? 'its path not known'}); an update needs a new terminal: close this one, open a new one, then mirai --version`;
  return `this project's copy is ${copyVersion}: refresh it (mirai init --refresh) as the update steps say`;
}
