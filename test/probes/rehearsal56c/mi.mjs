// `mirai …` for 56c's R1 and R2 (term.py --entry): MIRAI's own main with its own steps, every launch
// through the probe's mixed `claude` (standins.mjs: the listed stand-ins, else the red-team-tested
// Claude Code MIRAI kept). The red team's gate still judges the kept binary (its real status), and
// MIRAI's init check still holds for every real launch; a stand-in's init (its session id starts
// 0000056c) skips it. The host is the real GitHub sample app (no stand-in host).
import { dirname, join } from 'node:path';

const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = dirname(process.env.HOME);
const { main } = await import(`${WT}/src/cli/main.js`);
const { STEPS } = await import(`${WT}/src/run/drive.js`);
const { redTeamStatus } = await import(`${WT}/src/redteam/run.js`);
const { testedClaude } = await import(`${WT}/src/redteam/tested.js`);
const { openStore } = await import(`${WT}/src/store/home.js`);
const { checkInit } = await import(`${WT}/src/launch/strict.js`);

export const isStandinInit = (init) => String(init?.session_id ?? '').startsWith('0000056c');
const env = Object.freeze({ ...process.env });
const WRAP = join(work, 'bin', 'claude');
const status = async (a) => {
  const kept = await testedClaude({ env: a.env, store: openStore({ cwd: a.cwd, env: a.env }) });
  return redTeamStatus({ ...a, claude: kept?.real ?? null });
};
const check = (init, expected, o) => (isStandinInit(init) ? [] : checkInit(init, expected, o));
const mixed = (o) => ({ ...o, launchOptions: { ...o.launchOptions, claude: WRAP, status, check } });
const runSteps = Object.fromEntries(Object.entries(STEPS).map(([name, fn]) => [name, (o) => fn(mixed(o))]));
const io = { stdin: process.stdin, stdout: process.stdout, stderr: process.stderr, env, cwd: process.cwd(), runSteps };
process.exitCode = await main(process.argv.slice(2), io);
process.stdin.pause();
