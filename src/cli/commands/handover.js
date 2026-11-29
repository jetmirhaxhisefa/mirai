import { EXIT } from '../exit-codes.js';
import { MiraiError, UsageError } from '../errors.js';
import { checkTicketArg, confirmByTyping, ticketNow } from '../human-move.js';
import { createPrompter, requireTty } from '../tty.js';
import { branchOfTicket, buildRunning, onTicketBranch, pushHandover, unregister, writeHandover } from '../../handover/handover.js';
import { branchKeys } from '../../sign/keys.js';
import { decisionSigner } from '../../sign/signer.js';
import { TAKE_OVER_FROM } from '../../status/machines.js';
import { plain } from '../../status/text.js';
import { handoverAt, ownerCommitsPath } from '../../store/handover-record.js';
import { openStore } from '../../store/home.js';
import { appendEvent, readJournal } from '../../store/journal.js';
import { lsTree } from '../../store/git.js';
import { signHumanMove } from '../../store/tickets.js';
import { snapshot, trustedConfig } from '../../trust/snapshot.js';

// mirai handover <ticket> (unit 46, Scope 5; Jet's decision 6, J-1; D-50): MIRAI gives you the
// ticket's branch to finish by hand. In your terminal, the ticket's key typed back:
//   1. from in-progress (no build running), in-review, blocked or built; the checkout on the
//      ticket's MIRAI branch, clean;
//   2. a signed `.mirai/records/<ticket>/handover.json` (ticket, branch, at_sha: the branch's head,
//      your key, the time), committed by MIRAI as the branch's last MIRAI commit, and pushed
//      through the push check (when the repo has a host);
//   3. the branch leaves the registry, and the ticket goes to `taken-over` (signed), out of MIRAI's
//      queue; the journal's `ticket_handed_over` line, signed.
// From then on your commits need no trailer (the pre-push hook and CI check only the secret scan
// beyond at_sha). Merged on the host, the ticket shows done, "finished by hand, no MIRAI proofs";
// or take it back with mirai handback. A handover stopped after its commit goes on from there
// when you run it again.

export default {
  name: 'handover',
  summary: 'Give a ticket\'s branch to you to finish by hand, signed',
  usage: 'mirai handover <ticket>',
  positionals: { min: 1, max: 1 },
  options: {},
  async run(args, io) {
    const [ticket] = args.positionals;
    checkTicketArg(ticket);
    requireTty(io, 'mirai handover');
    const store = openStore({ cwd: io.cwd, env: io.env });
    const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
    const current = ticketNow(store, ticket, keys);
    if (!TAKE_OVER_FROM.includes(current.state)) throw Object.assign(new MiraiError(`${ticket} is ${current.state}: a handover starts from ${TAKE_OVER_FROM.join(', ')}`, EXIT.BLOCKED), { code: 'not-handable' });
    if (current.state === 'in-progress' && buildRunning(store, io.env, ticket)) throw Object.assign(new MiraiError(`a run of ${ticket} is going right now`, EXIT.BLOCKED), { code: 'run-active', hint: 'let it finish, or stop it (Ctrl-C in its terminal), then hand it over' });
    const branch = branchOfTicket(store, ticket);
    if (!branch) throw Object.assign(new MiraiError(`${ticket} has no branch MIRAI made`, EXIT.BLOCKED), { code: 'no-branch', hint: 'nothing to hand over: work on it by hand from the integration branch, or drop it' });
    const on = onTicketBranch({ store, ticket, branch, keys });
    if ((lsTree(store.checkout, on.head, ownerCommitsPath(ticket), store.gitEnv) ?? []).length) throw Object.assign(new MiraiError(`${branch} was handed over and taken back once already`, EXIT.BLOCKED), { code: 'handed-back-once', hint: 'a second handover of the same branch isn\'t built yet: finish it through MIRAI, or start the ticket again' });
    const there = handoverAt({ root: store.checkout, env: store.gitEnv, ticket, head: on.head, keys, repoId: store.repoId, branch });
    const at = there?.ok ? there.record.at_sha : on.head;
    io.stdout.write(`ticket: ${ticket} (${current.state})\nbranch: ${branch}\nMIRAI's rules stop at: ${at.slice(0, 12)}${there?.ok ? ' (the handover is committed already; going on from there)' : ''}\n`);
    io.stdout.write(`then: a signed handover record committed on ${branch} and pushed; the branch leaves MIRAI's registry; ${ticket} is taken-over, out of MIRAI's queue.\n  your commits after it need no trailer (only the secret scan). Merge it on the host when it's done, or take it back: mirai handback ${ticket} --kai | --rex-only\n`);
    const prompter = createPrompter(io);
    try {
      const note = await prompter.ask('note (one line, optional): ');
      if (note.length > 500) throw new UsageError('the note is one line of at most 500 characters; nothing was written');
      const signer = await decisionSigner(io, store, { prompter, ticket, confirm: confirmByTyping });
      const trust = snapshot({ cwd: io.cwd, env: io.env });
      const config = trustedConfig(trust);
      const hand = writeHandover({ store, env: io.env, config, keys, ticket, branch, head: on.head, signer });
      const { events } = readJournal(store, { keys });
      const pushed = pushHandover({ cwd: io.cwd, env: io.env, store, config, ticket, branch, head: hand.sha, events, hostOf: io.hostOf ?? null });
      unregister(store, branch, on.creationSha);
      const seq = signHumanMove(store, signer, { ticket, state: 'taken-over', ...(note ? { note } : {}), ...(current.status?.replans !== undefined ? { replans: current.status.replans } : {}) }, { expectSeq: current.seq });
      appendEvent(store, { type: 'ticket_handed_over', by: 'human', ticket, branch, at_sha: hand.record.at_sha, handover_sha: hand.sha, record_hash: hand.hash, from_state: current.state }, { signer });
      io.stdout.write(`handed over: ${ticket} is taken-over (signed with ${signer.keyId}, seq ${seq}); ${branch} is yours beyond ${hand.record.at_sha.slice(0, 12)}\n`);
      io.stdout.write(pushed.pushed ? `pushed: ${branch} at ${hand.sha.slice(0, 12)}\n` : `not pushed: ${plain(pushed.why)}${pushed.why === 'the repo has no origin remote' ? `; push it yourself: git push origin ${branch}` : ''}\n`);
      return EXIT.OK;
    } finally {
      prompter.close();
    }
  },
};
