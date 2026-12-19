// seed.mjs <work>: J1's starting point, after prep (`rehearsal-r7/prep.mjs --kind u56d`) and before
// publish. The pinned sample app carries old MIRAI documents, never approved in this store: the
// due-dates initiative (docs/mirai/due-dates: three waits in `mirai inbox`, which "approve them all"
// would approve) and the lone tickets SAMPLE-1…60 (docs/mirai/tickets: `mirai status` offers
// "Next ticket: SAMPLE-1 … mirai approve SAMPLE-1", which a no-context developer may follow). So
// docs/mirai is removed from the probe's integration branch in one commit, as a team's repo with no
// old tickets. J1's keys then start at SAMPLE-1: docs branches docs/ticket-sample-1…3 and ticket
// branches r56d-feature/…, none of them on GitHub (R7 left docs/ticket-sample-64/65 and feature/…).
// No launch, no token.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { probeHomes } from '../rehearsal-r7/token.mjs';

const [work] = probeHomes(process.argv.slice(2, 3));
const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
// Unit 57: R2's home (kind u57) starts from the same point.
if (!['u56d', 'u57'].includes(meta.kind)) throw new Error(`${work} isn't a 56d or 57 R2 home`);
if (meta.published) throw new Error(`${work} is published already: seed before publish`);
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const root = join(work, 'repo');
const git = (...a) => execFileSync('/usr/bin/git', a, { cwd: root, env: { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' } }).toString().trim();
if (git('rev-parse', '--abbrev-ref', 'HEAD') !== meta.branch) throw new Error(`the probe repo isn't on ${meta.branch}`);
if (existsSync(join(root, 'docs', 'mirai'))) {
  git('rm', '-rq', 'docs/mirai');
  git('commit', '-qm', 'rehearsal prep (56d J1): the old MIRAI documents removed (the inbox and status hold only J1\'s tickets)');
}
console.log(`${work}: ${git('log', '--oneline', '-1')}`);
