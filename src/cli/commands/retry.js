import { EXIT } from '../exit-codes.js';
import { checkTicketArg } from '../human-move.js';
import { sessionRetry } from '../../run/session-retry.js';
import { openStore } from '../../store/home.js';

// Unit 58i (58i-14, Jet's A): `mirai retry <ticket>`, and `/mirai retry <ticket>` in your session: a
// parked ticket back to work with no key, once per cause and MIRAI build, 3 at most between your signed
// moves. With --replan "<why>" the ticket is planned again instead (one of MIRAI's two new plans, and of those 3). The next one,
// --accept, --drop and every approval need your key (mirai unpark in your terminal). A run that is waiting picks the ticket up within 30 s.
export default {
  name: 'retry',
  summary: 'Retry a parked ticket with no key, once per cause (the next needs mirai unpark <ticket> --retry)',
  usage: 'mirai retry <ticket> [--replan "<why>"]',
  positionals: { min: 1, max: 1 },
  options: { replan: { type: 'string', description: 'plan it again instead, with one line on why another plan can work: a hint for the planner, unsigned' } },
  async run(args, io) {
    const ticket = args.positionals[0];
    checkTicketArg(ticket);
    const store = openStore({ cwd: io.cwd, env: io.env });
    const r = sessionRetry(store, ticket, { env: io.env, replan: args.values.replan ?? null });
    if (r.plan) io.stdout.write(`planned again: ${ticket} is ${r.to} (no key; new plan ${r.plan.n} of ${r.plan.of})${r.plan.kept_as ? `; the work before it is kept here as ${r.plan.kept_as}` : ''}\n`);
    else io.stdout.write(`retried: ${ticket} is ${r.to} again (session retry, no key; once for this cause)${r.rounds ? `; ${r.rounds} round${r.rounds === 1 ? '' : 's'} granted` : ''}\n`);
    io.stdout.write(r.run_id ? `the waiting run ${r.run_id} picks it up within 30 seconds\n` : `next: mirai run ${ticket}\n`);
    return EXIT.OK;
  },
};
