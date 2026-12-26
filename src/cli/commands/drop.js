import { hostWords } from '../../ship/words.js';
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
import { epicHost } from '../../epic/branch.js';
import { appendEvent, readJournal, ticketFacts } from '../../store/journal.js';
import { readRegistry } from '../../store/branches.js';
import { commitOf, fetchBranch, isAncestor } from '../../store/git.js';
import { snapshot, trustedConfig } from '../../trust/snapshot.js';
import { plain } from '../../status/text.js';

// Unit 55 (55-52, F138): the host's MR state first: an MR closed (or merged) on the host is written
// to the journal before the move is checked, so a close only the host knows no longer blocks the
// drop. Null when there's no open MR in the journal or the host can't be read (as before).
function hostClose({ store, env, ticket, hostOf }) {
  const facts = ticketFacts(readJournal(store, { keys: branchKeys(store.checkout, store.branch, store.gitEnv) }).events, ticket);
  if (facts.mr !== 'open' || !facts.number) return { host: null, read: null };
  let host = null;
  try {
    host = epicHost({ store, env, config: trustedConfig(snapshot({ cwd: store.checkout, env })), ...(hostOf ? { hostOf } : {}) });
    if (!host) return { host: null, read: null };
    host.checkAuth?.();
    const live = host.mrState(facts.number);
    if (live.state === 'merged') {
      appendEvent(store, { type: 'mr_merged', by: 'script', ticket, target: 'integration', ...(live.head ? { head: live.head } : {}), ...(live.mergeSha ? { merge_sha: live.mergeSha } : {}) });
      return { host, read: 'merged' };
    }
    if (live.state !== 'open') {
      appendEvent(store, { type: 'mr_closed', by: 'script', ticket });
      return { host, read: 'closed' };
    }
    return { host, read: 'open' };
  } catch {
    return { host, read: null };
  }
}

// Unit 55 (55-52): the ticket's branches on the host that this store made: a registry entry of this
// store whose record commit (creation_sha) the host's branch still carries. Another laptop's branch
// of the same name has another record commit, so it is never offered.
export function ownHostBranches({ store, host, ticket }) {
  if (!host?.branchTip) return [];
  const out = [];
  for (const e of readRegistry(store).filter((x) => x.ticket === ticket && x.kind !== 'epic')) {
    if (out.includes(e.branch)) continue;
    let tip = null;
    try {
      tip = host.branchTip(e.branch);
    } catch {
      tip = null;
    }
    if (!tip) continue;
    if (!commitOf(store.checkout, tip, store.gitEnv) && host.pushUrl) {
      try {
        fetchBranch(store.checkout, host.pushUrl, e.branch, store.gitEnv, { helper: host.helper ?? null, ca: host.ca ?? null });
      } catch {
        // not fetched: not offered
      }
    }
    if (commitOf(store.checkout, tip, store.gitEnv) && (tip === e.creation_sha || isAncestor(store.checkout, e.creation_sha, tip, store.gitEnv))) out.push(e.branch);
  }
  return out;
}

// mirai drop <ticket> [--note <text>] (unit 06; D-17). In a real terminal only. A signed move to
// `dropped`, from the states where unit 04 allows it: draft, ready-for-dev, built; and since unit
// 51i, in-progress. A stopped run of the ticket is given up with it.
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
    const hc = hostClose({ store, env: io.env, ticket, hostOf: io.hostOf ?? null });
    if (hc.read === 'closed') io.stdout.write(`its ${hostWords(null).short} was closed on the host: noted\n`);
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
      // Unit 55 (55-52, F138): its branch on the host, when this store pushed it, is offered for
      // deletion (other laptops would see it in flight); never another laptop's.
      let host = hc.host;
      if (!host) {
        try {
          host = epicHost({ store, env: io.env, config: trustedConfig(snapshot({ cwd: io.cwd, env: io.env })), ...(io.hostOf ? { hostOf: io.hostOf } : {}) });
        } catch {
          host = null;
        }
      }
      let left = false;
      for (const b of ownHostBranches({ store, host, ticket })) {
        const yes = (await prompter.ask(`delete ${plain(b)} on the host too (this machine pushed it; other machines see it as in progress)? [y/N] `)).trim().toLowerCase();
        if (yes === 'y') {
          try {
            host.deleteBranch(b);
            io.stdout.write(`deleted ${plain(b)} on the host\n`);
          } catch (err) {
            io.stdout.write(`note: ${plain(b)} wasn't deleted on the host (${plain(String(err.message)).slice(0, 200)}): git push origin --delete ${plain(b)}\n`);
          }
        } else {
          left = true;
          io.stdout.write(`kept ${plain(b)} on the host\n`);
        }
      }
      if (current.state === 'in-progress' || left) io.stdout.write(`its branch stays; delete it yourself if you don't need it\n`);
      // Unit 30b: its per-ticket images go with it.
      const released = await releaseInstalls({ store, env: io.env, readKeys: () => branchKeys(store.checkout, store.branch, store.gitEnv) }).catch(() => []);
      if (released.includes(ticket)) io.stdout.write(`removed ${ticket}'s own images (its installed packages)\n`);
      return EXIT.OK;
    } finally {
      prompter.close();
    }
  },
};
