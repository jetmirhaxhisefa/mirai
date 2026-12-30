// The Claude token's copy in a temporary home (setupHome writes it) goes on every exit: success, failure,
// pause, signal. A SIGKILL leaves no time for that, so compare.mjs drops it again when a run has ended.
import { rmSync } from 'node:fs';
import { basename, join } from 'node:path';

import { tokenPath } from '../../../src/sign/token.js';
import { PREFIX } from '../home.mjs';

export function dropToken(workdir) {
  if (!basename(workdir).startsWith(PREFIX)) throw new Error(`${workdir} isn't a probe home: nothing deleted`);
  rmSync(tokenPath({ HOME: join(workdir, 'home') }), { force: true });
}

// `stop`: called on a signal, to end the agent that is running; then up to `waitMs` to write what there is.
export function guardToken(workdir, { stop = () => {}, waitMs = 10_000 } = {}) {
  process.on('exit', () => dropToken(workdir));
  for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, () => {
    dropToken(workdir);
    stop();
    setTimeout(() => process.exit(1), waitMs);
  });
}
