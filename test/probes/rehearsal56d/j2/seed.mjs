// seed.mjs <work> <scenario> [--home b]: the scenario's epics and tickets (tickets.mjs), written by
// hand, committed and pushed to the stand-in host, each approved with `mirai approve` in a pty
// (Vera's pass stood in).
import { execFileSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCENARIOS, epicDoc, storyDoc } from './tickets.mjs';
const WT = new URL('../../../..', import.meta.url).pathname.replace(/\/$/, '');
const [work, scenario, ...rest] = process.argv.slice(2);
const side = rest.includes('--home') ? join(work, rest[rest.indexOf('--home') + 1]) : work;
const s = SCENARIOS[scenario];
if (!s) throw new Error(`no scenario ${scenario}`);
const env = JSON.parse(readFileSync(join(side, 'env.json'), 'utf8'));
process.env.TMPDIR = env.TMPDIR;
const root = join(side, 'repo');
const gitEnv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' };
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: gitEnv }).toString();
const dir = join(root, 'docs', 'mirai', 'r55');
mkdirSync(join(dir, 'tickets'), { recursive: true });
for (const [id, title] of Object.entries(s.epics)) writeFileSync(join(dir, `epic-${id}.md`), epicDoc(id, title));
for (const [id, title, what, o] of s.tickets) writeFileSync(join(dir, 'tickets', `${id}.md`), storyDoc(id, title, what, o));
git('add', '-A');
git('commit', '-qm', `rehearsal (56d J2, ${scenario}): ${Object.keys(s.epics).join(', ')} and ${s.tickets.map((t) => t[0]).join(', ')}, written by hand`);
// R4: the other laptop may have pushed since (its seed, its key claim): on top of the host's main.
git('fetch', '-q', join(work, 'host.git'), 'main:refs/remotes/origin/main');
git('rebase', '-q', 'refs/remotes/origin/main');
git('push', '-q', join(work, 'host.git'), 'HEAD:main');
git('update-ref', 'refs/remotes/origin/main', 'HEAD');
// Vera's pass stands in (as unit 53's vera-ticket.mjs); the approval is the real command, in a pty.
const { passVera } = await import('../../../helpers/vera.js');
const { spawnSync } = await import('node:child_process');
for (const [id, , , o] of s.tickets) {
  const file = `docs/mirai/r55/tickets/${id}.md`;
  // Unit 42: a lone ticket's approval needs Vera's result (an epic's tickets don't, as in unit 53).
  if (!o.epic) passVera({ root, env }, file);
  const r = spawnSync('python3', [join(new URL('.', import.meta.url).pathname, 'run.py'), side, `approve-${id}`, '--answer', '\\[a/e/r\\] ?$=>a', '--answer', `type ${id} to confirm: ?$=>${id}`, '--', 'approve', id, '--file', file], { encoding: 'utf8', env: { ...process.env, TAILN: '2' } });
  if (!/exit 0,/.test(r.stdout)) throw new Error(`approve ${id}: ${r.stdout.slice(-600)}`);
}
console.log(`seeded ${scenario}: ${s.tickets.map((t) => t[0]).join(', ')}, approved`);
