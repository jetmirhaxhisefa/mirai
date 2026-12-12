// approve.mjs <work> <scenario> [--home b]: each of the scenario's tickets approved with `mirai
// approve <id> --file <path>` in a pty (answers a, then the id), Vera's pass stood in. seed.mjs does
// the same right after writing them.
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { SCENARIOS } from './tickets.mjs';
const [work, scenario, ...rest] = process.argv.slice(2);
const side = rest.includes('--home') ? join(work, rest[rest.indexOf('--home') + 1]) : work;
const env = JSON.parse(readFileSync(join(side, 'env.json'), 'utf8'));
process.env.TMPDIR = env.TMPDIR;
const root = join(side, 'repo');
const { passVera } = await import('../../helpers/vera.js');
for (const [id, , , o] of SCENARIOS[scenario].tickets) {
  const file = `docs/mirai/r55/tickets/${id}.md`;
  // Unit 42: a lone ticket's approval needs Vera's result (an epic's tickets don't, as in unit 53).
  if (!o.epic) passVera({ root, env }, file);
  const r = spawnSync('python3', [join(new URL('.', import.meta.url).pathname, 'run.py'), side, `approve-${id}`, '--answer', '\\[a/e/r\\] ?$=>a', '--answer', `type ${id} to confirm: ?$=>${id}`, '--', 'approve', id, '--file', file], { encoding: 'utf8', env: { ...process.env, TAILN: '2' } });
  if (!/exit 0,/.test(r.stdout)) throw new Error(`approve ${id}: ${r.stdout.slice(-600)}`);
  console.log(`approved ${id}`);
}
