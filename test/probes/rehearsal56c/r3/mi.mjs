// `mirai …` with the git host's push URL as the bare repo (gh is the fake on PATH) and, when
// <work>/standin.json exists, unit 55's stand-in launches (steps.mjs) for the tickets it doesn't mark real.
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
const WT = new URL('../../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = dirname(process.env.HOME);
// Laptop B (<work>/b) shares laptop A's stand-in host.
const hostGit = existsSync(join(work, 'host.git')) ? join(work, 'host.git') : join(dirname(work), 'host.git');
const { main } = await import(`${WT}/src/cli/main.js`);
const { hostFor } = await import(`${WT}/src/ship/host.js`);
const hostOf = (a) => {
  const h = hostFor({ ...a, remoteUrl: 'https://github.com/acme/app.git' });
  return Object.defineProperties({ ...h, pushUrl: hostGit }, { ca: { get: () => h.ca } });
};
const env = Object.freeze({ ...process.env });
const { standInSteps } = await import(new URL('./steps.mjs', import.meta.url).href);
const runSteps = await standInSteps(work);
const io = { stdin: process.stdin, stdout: process.stdout, stderr: process.stderr, env, cwd: process.cwd(), hostOf, ...(runSteps ? { runSteps } : {}), ...(process.env.R56_DRY === '1' ? { preflight: null, doctorNight: async () => ({ outcome: 'go', notes: [] }), usage: () => ({ go: true, numbers: {} }) } : {}) };
// R56_DRY=1: the harness's own dry run (a dummy token, no start checks), never a rehearsal step.
// R56_SHIFT_HOURS=<h>: the run's clock moved by h hours (R1's other half of the day, 55-40).
const shift = Number(process.env.R56_SHIFT_HOURS ?? 0);
if (shift) io.now = () => new Date(Date.now() + shift * 3600_000);
process.exitCode = await main(process.argv.slice(2), io);
process.stdin.pause();
