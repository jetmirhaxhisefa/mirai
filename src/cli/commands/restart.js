import { EXIT } from '../exit-codes.js';
import { checkTicketArg, confirmByTyping } from '../human-move.js';
import { createPrompter, requireTty } from '../tty.js';
import { restartCheck, restartTicket } from '../../run/restart.js';
import { decisionSigner } from '../../sign/signer.js';
import { plain } from '../../status/text.js';

// mirai restart <ticket> [--replan] (unit 53, 53-33): a ticket in-progress, blocked or built (MR
// open, not landed) starts again from a clean branch; the old one is kept locally as
// <branch>-restart-<n>. Yours: a real terminal and your typed key.
export default {
  name: 'restart',
  summary: 'Start a ticket again from a clean branch (the old one kept); --replan writes the plan again (yours: a real terminal)',
  usage: 'mirai restart <ticket> [--replan] [--note <text>]',
  positionals: { min: 1, max: 1 },
  options: {
    replan: { type: 'boolean', description: 'the plan goes back too (the ticket\'s one re-plan)' },
    note: { type: 'string', description: 'why, in one line' },
  },
  async run(args, io) {
    const [ticket] = args.positionals;
    checkTicketArg(ticket);
    requireTty(io, 'mirai restart');
    const replan = args.values.replan === true;
    const c = restartCheck({ cwd: io.cwd, env: io.env, ticket, replan });
    io.stdout.write(`restart ${ticket} (${c.state}) from a clean branch: ${c.branch} is kept as ${c.branch}-restart-<n>${c.facts.mr === 'open' ? `, its MR #${c.facts.number} closed` : ''}${replan ? ', and the plan written again' : ', the plan as approved'}\n`);
    const prompter = createPrompter(io);
    let signer;
    try {
      signer = await decisionSigner(io, c.store, { prompter, ticket, confirm: confirmByTyping });
    } finally {
      prompter.close();
    }
    const r = restartTicket({ cwd: io.cwd, env: io.env, ticket, replan, note: args.values.note, signer, ...(io.hostOf ? { hostOf: io.hostOf } : {}) });
    io.stdout.write(`${ticket}: restarted; the old branch is ${r.kept}; ${r.made ? `the new ${r.branch} starts at ${r.made.codeBase.slice(0, 7)}` : 'the plan is written again first'}; next: mirai run ${ticket}\n`);
    for (const n of r.notes) io.stdout.write(`note: ${plain(n)}\n`);
    return EXIT.OK;
  },
};
