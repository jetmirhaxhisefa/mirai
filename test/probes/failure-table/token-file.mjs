// The Claude token's copy in a temporary home (setupHome writes it) goes on every exit: success, failure,
// pause, signal. A SIGKILL leaves no time for that, so compare.mjs drops it again when a run has ended.
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import { tokenPath } from '../../../src/sign/token.js';
import { finish, PREFIX } from '../home.mjs';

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

// When compare.mjs and a run are both killed with -9, nobody drops the token: the next start (and --clean)
// removes every home of this comparison whose process is gone, and no other home.
const OURS = `${PREFIX}failure-table-`;
export const holdHome = (workdir) => writeFileSync(join(workdir, 'pid'), String(process.pid));
function inUse(home) {
  const file = join(home, 'pid');
  if (!existsSync(file)) return Date.now() - statSync(home).mtimeMs < 60_000; // just made
  try {
    return execFileSync('/bin/ps', ['-o', 'command=', '-p', String(Number(readFileSync(file, 'utf8')))], { encoding: 'utf8' }).includes('one.mjs');
  } catch {
    return false; // no such process
  }
}
export function cleanHomes(base) {
  const homes = readdirSync(base).filter((n) => n.startsWith(OURS)).map((n) => join(base, n));
  const kept = homes.filter(inUse);
  const removed = homes.filter((h) => !kept.includes(h));
  for (const h of removed) {
    dropToken(h);
    finish(h, { ok: true });
  }
  return { removed, kept };
}
