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
export async function preflight({ cwd, env, what = 'this command', checks = {}, launchOptions = {} }) {
  const items = await runChecks({
    cwd, env, ...(launchOptions.status ? { redTeam: launchOptions.status } : {}),
    ...(launchOptions.claude ? { claudeAuth: (o) => claudeAuthStatus({ ...o, binary: launchOptions.claude }) } : {}),
    ...checks, mode: 'preflight',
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
