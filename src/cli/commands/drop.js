import { EXIT } from '../exit-codes.js';
import { releaseInstalls } from '../../agent/install.js';
import { UsageError } from '../errors.js';
import { checkTicketArg, confirmByTyping, ticketNow } from '../human-move.js';
import { createPrompter, requireTty } from '../tty.js';
import { TICKET } from '../../status/machines.js';
import { move } from '../../status/move.js';
import { openStore } from '../../store/home.js';
import { writeTicketStatus } from '../../store/tickets.js';
import { decisionSigner } from '../../sign/signer.js';
import { branchKeys } from '../../sign/keys.js';
import { openStoppedRun } from '../../run/drive.js';
import { resumeRun } from '../../store/run.js';

// mirai drop <ticket> [--note <text>] (unit 06; D-17). In a real terminal only. A signed move to
// `dropped`, from the states where unit 04 allows it: draft, ready-for-dev, built; and since unit
// 51i, in-progress and blocked. A stopped run of the ticket is given up with it.
export default {
  name: 'drop',
  summary: 'Drop a ticket, signed, in a real terminal',
  usage: 'mirai drop <ticket> [--note <text>]',
  positionals: { min: 1, max: 1 },
  options: {
    note: { type: 'string', description: 'why, in one line' },
  },
  async run(args, io) {
    const [ticket] = args.positionals;
    const { note } = args.values;
    checkTicketArg(ticket);
    if (note !== undefined && !/^[^\u0000-\u001f\u007f]{1,500}$/.test(note)) throw new UsageError('--note is one line of up to 500 characters', 'see: mirai drop --help');
    requireTty(io, 'mirai drop');
    const store = openStore({ cwd: io.cwd, env: io.env });
    const current = ticketNow(store, ticket, branchKeys(store.checkout, store.branch, store.gitEnv));
    move(TICKET, current.state, 'dropped', { by: 'human', item: ticket, note }); // exit 4 when not allowed

    io.stdout.write(`ticket: ${ticket} (${current.state})\n`);
    const prompter = createPrompter(io);
    try {
      const signer = await decisionSigner(io, store, { prompter, ticket, confirm: confirmByTyping });
      const seq = writeTicketStatus(store, { ticket, state: 'dropped', written_by: 'human', ...(note ? { note } : {}) }, { expectSeq: current.seq, signer });
      io.stdout.write(`dropped: ${ticket} (signed with ${signer.keyId}, seq ${seq})\n`);
      // Unit 51i (F100): its stopped run would block every other run.
      const open = openStoppedRun(store);
      if (open?.ticket === ticket) {
        resumeRun(store, { runId: open.run_id, via: 'terminal', signer, abandon: true });
        io.stdout.write(`given up: ${ticket}'s stopped run ${open.run_id}, so another ticket's run can start\n`);
      }
      if (current.state === 'in-progress' || current.state === 'blocked') io.stdout.write(`its branch stays; delete it yourself if you don't need it\n`);
      // Unit 30b: its per-ticket images go with it.
      const released = await releaseInstalls({ store, env: io.env, readKeys: () => branchKeys(store.checkout, store.branch, store.gitEnv) }).catch(() => []);
      if (released.includes(ticket)) io.stdout.write(`removed ${ticket}'s own images (its installed packages)\n`);
      return EXIT.OK;
    } finally {
      prompter.close();
    }
  },
};
