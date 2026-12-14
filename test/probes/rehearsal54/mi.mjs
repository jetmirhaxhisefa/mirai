// `mirai …` with one thing stood in: the git host's push URL is the bare repo (gh is the fake on PATH).
import { dirname, join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = dirname(process.env.HOME);
const { main } = await import(`${WT}/src/cli/main.js`);
const { hostFor } = await import(`${WT}/src/ship/host.js`);
const hostOf = (a) => {
  const h = hostFor({ ...a, remoteUrl: 'https://github.com/acme/app.git' });
  return Object.defineProperties({ ...h, pushUrl: join(work, 'host.git') }, { ca: { get: () => h.ca } });
};
const env = Object.freeze({ ...process.env });
const io = { stdin: process.stdin, stdout: process.stdout, stderr: process.stderr, env, cwd: process.cwd(), hostOf };
process.exitCode = await main(process.argv.slice(2), io);
process.stdin.pause();
