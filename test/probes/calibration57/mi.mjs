// `mirai …` in a unit 57 arm home (as rehearsal56/mi.mjs): the stand-in host's push URL is the bare
// repo (gh is the fake on PATH), and, when <work>/arm.json exists, the arm's stand-in Kai
// (standins.mjs). The home's own env only (run through ../rehearsal-r7/term.py or lib.mjs).
import { dirname, join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = dirname(process.env.HOME);
const { main } = await import(`${WT}/src/cli/main.js`);
const { hostFor } = await import(`${WT}/src/ship/host.js`);
const hostOf = (a) => {
  const h = hostFor({ ...a, remoteUrl: 'https://github.com/acme/app.git' });
  return Object.defineProperties({ ...h, pushUrl: join(work, 'host.git') }, { ca: { get: () => h.ca } });
};
const { armSteps } = await import(new URL('./standins.mjs', import.meta.url).href);
const runSteps = await armSteps(work);
// The dry arm (arm.json dry: true, 57-17's dry run, a dummy token): no start checks and no usage
// probe, as rehearsal56's R56_DRY. A real arm run never has it.
const { existsSync, readFileSync } = await import('node:fs');
const dry = existsSync(join(work, 'arm.json')) && JSON.parse(readFileSync(join(work, 'arm.json'), 'utf8')).dry === true;
const io = { stdin: process.stdin, stdout: process.stdout, stderr: process.stderr, env: Object.freeze({ ...process.env }), cwd: process.cwd(), hostOf, ...(runSteps ? { runSteps } : {}), ...(dry ? { preflight: null, doctorNight: async () => ({ outcome: 'go', notes: [] }), usage: () => ({ go: true, numbers: {} }) } : {}) };
process.exitCode = await main(process.argv.slice(2), io);
process.stdin.pause();
