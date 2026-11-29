import { EXIT } from '../exit-codes.js';
import { MiraiError, UsageError } from '../errors.js';
import { checkTicketArg, confirmByTyping, ticketNow } from '../human-move.js';
import { createPrompter, requireTty } from '../tty.js';
import { acceptedPaths, acsOfTicket, fetchOwnerBranch, gateOwnerRange, lastHandover, markForReview, onTicketBranch, ownerCommitsOf, writeOwnerCommits } from '../../handover/handover.js';
import { agentNamer } from '../../agent/names.js';
import { branchKeys } from '../../sign/keys.js';
import { decisionSigner } from '../../sign/signer.js';
import { plain } from '../../status/text.js';
import { handoverAt, ownerCommitsAt } from '../../store/handover-record.js';
import { openStore } from '../../store/home.js';
import { appendEvent, readJournal } from '../../store/journal.js';
import { signHumanMove } from '../../store/tickets.js';
import { snapshot, trustedConfig } from '../../trust/snapshot.js';

// mirai handback <ticket> --kai | --rex-only (unit 46, Scope 6; Jet's decisions 6 and 7, J-2): you
// take back a ticket you were handed over. In your terminal:
//   1. MIRAI fetches the branch (your local branch must hold what the host has), and shows your
//      commits since the handover commit;
//   2. `--kai`: you tick the ticket's ACs you finished (numbers), and an optional note;
//      `--rex-only`: no ticking;
//   3. your range goes through the gate at once: the secret scan, protected paths, the test levels
//      against the baseline; any of them stops it, with nothing written. A protected path stops it
//      too (the commits and paths named) unless you sign it as yours by name, `--accept-protected
//      <path>` (K-1): only the paths named pass; they are shown before you type the key, and kept
//      in the record and the journal line (`accepted_protected`);
//   4. the ticket's key typed back: a signed `.mirai/records/<ticket>/owner-commits.json` (your
//      range, its commit ids, your key), committed by MIRAI; the branch is registered again. From
//      here on, commits after that record need the trailer again; your signed range doesn't;
//   5. `--kai`: the ticket is in-progress, and the developer's input marks your ACs "done by the
//      owner" (owner-work.md); `--rex-only`: in-review, for the reviewer, then proofs, the MR and
//      mirai merge as any ticket. The journal's `ticket_handed_back` line, signed.
// Not `mirai resume`, which goes on with a stopped run (J-2).

export default {
  name: 'handback',
  summary: 'Take back a ticket you were handed over: --kai (the developer does the rest) or --rex-only',
  usage: 'mirai handback <ticket> --kai | --rex-only [--accept-protected <path>[,<path>…]]',
  positionals: { min: 1, max: 1 },
  options: {
    kai: { type: 'boolean', description: 'you did part of it: the developer does the rest, the reviewer reviews the whole branch' },
    'rex-only': { type: 'boolean', description: 'you did all of it: the reviewer reviews it; then the proofs and mirai merge' },
    'accept-protected': { type: 'string', multiple: true, description: 'a protected path your commits change that you sign as yours (repeatable or comma-separated); every other protected path still refuses' },
  },
  async run(args, io) {
    const [ticket] = args.positionals;
    checkTicketArg(ticket);
    const kai = args.values.kai === true;
    const rexOnly = args.values['rex-only'] === true;
    if (kai === rexOnly) throw new UsageError('say how it comes back: --kai (the developer does the rest) or --rex-only (the reviewer only)');
    const mode = kai ? 'kai' : 'rex-only';
    const acceptProtected = acceptedPaths(args.values['accept-protected']);
    requireTty(io, 'mirai handback');
    const who = agentNamer();
    const store = openStore({ cwd: io.cwd, env: io.env });
    const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
    const current = ticketNow(store, ticket, keys);
    if (current.state !== 'taken-over') throw Object.assign(new MiraiError(`${ticket} is ${current.state}, not taken-over`, EXIT.BLOCKED), { code: 'not-taken-over', hint: `mirai handover ${ticket} gives it to you first` });
    const { events } = readJournal(store, { keys });
    const given = lastHandover(events, ticket);
    if (!given) throw Object.assign(new MiraiError(`${ticket} has no signed handover in the journal`, EXIT.BLOCKED), { code: 'no-handover', hint: 'run: mirai doctor' });
    const branch = given.branch;
    const on = onTicketBranch({ store, ticket, branch, keys });
    const trust = snapshot({ cwd: io.cwd, env: io.env });
    const config = trustedConfig(trust);
    fetchOwnerBranch({ store, env: io.env, config, branch, head: on.head, hostOf: io.hostOf ?? null });
    const hand = handoverAt({ root: store.checkout, env: store.gitEnv, ticket, head: on.head, keys, repoId: store.repoId, branch });
    if (!hand?.ok || hand.sha !== given.handover_sha) throw Object.assign(new MiraiError(`${branch}'s handover record ${hand ? (hand.ok ? 'isn\'t the one the journal names' : `doesn't verify: ${hand.reason}`) : 'is gone'}`, EXIT.BLOCKED), { code: 'bad-record', hint: `look at .mirai/records/${ticket}/ on ${branch}` });
    if (ownerCommitsAt({ root: store.checkout, env: store.gitEnv, ticket, head: on.head, keys, repoId: store.repoId, handover: hand, branch })) throw Object.assign(new MiraiError(`${branch} already has an owner-commits record`, EXIT.BLOCKED), { code: 'handed-back-once', hint: 'a second take-back of the same branch isn\'t built yet' });
    const { commits } = ownerCommitsOf({ store, handover: hand, head: on.head });
    io.stdout.write(`ticket: ${ticket} (taken-over since ${hand.record.handed_at.slice(0, 10)})\nbranch: ${branch}\nyour commits since the handover (${commits.length}):\n`);
    for (const c of commits) io.stdout.write(`  ${c.sha.slice(0, 12)} ${plain(c.subject).slice(0, 120)}\n`);
    const prompter = createPrompter(io);
    try {
      let acs = [];
      if (kai) {
        const all = acsOfTicket({ store, trust, config, ticket });
        io.stdout.write(`the ticket's acceptance criteria:\n${all.map((ac, i) => `  ${i + 1}. ${ac}`).join('\n') || '  (none found in the ticket file)'}\n`);
        const picked = await prompter.ask('the ones you finished (numbers, comma-separated; empty for none): ');
        const nums = picked === '' ? [] : picked.split(',').map((x) => x.trim());
        if (!nums.every((n) => /^[1-9][0-9]{0,3}$/.test(n) && Number(n) <= all.length)) throw new UsageError(`answer with the numbers 1 to ${all.length}, comma-separated; nothing was written`);
        acs = [...new Set(nums.map((n) => all[Number(n) - 1]))];
      }
      const note = await prompter.ask(`note (one line, optional${kai ? `; ${who('mirai-developer')} reads it` : ''}): `);
      if (note.length > 500) throw new UsageError('the note is one line of at most 500 characters; nothing was written');
      io.stdout.write('the gate on your commits: the secret scan, protected paths, the tests against the baseline …\n');
      const { accepted } = await gateOwnerRange({
        cwd: io.cwd, env: io.env, store, trust, keys, handover: hand, head: on.head, base: on.record.base_sha, commits, acceptProtected, ...(io.testRun ? { testRun: io.testRun } : {}),
        onCheck: (c) => {
          if (c?.state && c.state !== 'running') io.stdout.write(`  ${plain(c.name)}: ${plain(String(c.state))}\n`);
        },
      });
      const to = kai ? 'in-progress' : 'in-review';
      const acceptedNames = accepted.map((a) => a.path);
      if (accepted.length) {
        io.stdout.write(`protected paths you sign as yours (--accept-protected): MIRAI's gate doesn't park the ticket for them\n`);
        for (const a of accepted) io.stdout.write(`  ${plain(a.path)}${a.class === 'auto-run' ? ' (runs by itself)' : ''}${a.commits.length ? ` in ${a.commits.join(', ')}` : ''}\n`);
      }
      io.stdout.write(`then: your ${commits.length} commit(s) signed as yours; ${ticket} is ${to}, for ${kai ? `${who('mirai-developer')} (mirai build ${ticket})${acs.length ? `, with ${acs.join(', ')} done by you` : ''}` : `${who('mirai-reviewer')} (mirai review ${ticket})`}\n`);
      const signer = await decisionSigner(io, store, { prompter, ticket, confirm: confirmByTyping });
      const own = writeOwnerCommits({ store, env: io.env, config, keys, ticket, branch, handover: hand, head: on.head, commits: commits.map((c) => c.sha), mode, signer, creationSha: on.creationSha, baseSha: on.record.base_sha, acceptedProtected: acceptedNames });
      if (!kai) markForReview({ store, ticket, branch, commit: own.sha, baseSha: on.record.base_sha, creationSha: on.creationSha });
      const seq = signHumanMove(store, signer, { ticket, state: to, ...(note ? { note } : {}), ...(current.status?.replans !== undefined ? { replans: current.status.replans } : {}) }, { expectSeq: current.seq, move: { choice: mode } });
      appendEvent(store, { type: 'ticket_handed_back', by: 'human', ticket, branch, mode, handover_sha: hand.sha, head_sha: on.head, record_sha: own.sha, commits: commits.length, acs, ...(note ? { note } : {}), ...(acceptedNames.length ? { accepted_protected: acceptedNames } : {}), record_hash: own.hash }, { signer });
      io.stdout.write(`taken back: ${ticket} is ${to} (signed with ${signer.keyId}, seq ${seq}); your range ${hand.sha.slice(0, 12)}..${on.head.slice(0, 12)} is signed in ${own.sha.slice(0, 12)}\nnext: ${kai ? `mirai build ${ticket}` : `mirai review ${ticket}`}\n`);
      return EXIT.OK;
    } finally {
      prompter.close();
    }
  },
};
