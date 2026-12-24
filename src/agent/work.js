import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { TICKET } from '../status/machines.js';
import { move } from '../status/move.js';
import { attemptOf } from '../store/attempt.js';
import { commitOf } from '../store/git.js';
import { readTicketStatus, writeTicketStatus } from '../store/tickets.js';
import { planApproval, ticketRecord } from './plan.js';

const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, hint });

// Unit 58j (S3): what a step's launches and its result are for: this attempt of the ticket, in the
// state the step began in, on the plan it read (still the approved one) and the commit it judges.
// Nothing missing or unreadable ever passes: no status, no approval or another plan is `taken-back`; a
// record that can't be read throws. `plan`: the approved text, or null for the step that writes it.
//   still({ base }): the launch's last check (launchInRun runs it, before every launch of the step);
//     throws `base-moved`, `taken-back` (a decision of yours meanwhile) or `build-moved`.
//   mine(): whether the ticket is still in this attempt and state (what a result may be applied to).
//   handOn(to): MIRAI's own move once the step is done; false when the ticket isn't the step's any more.
export function workOn({ store, ticket, keys, trust, state, plan }) {
  if (typeof state !== 'string' || (plan !== null && typeof plan !== 'string')) throw fail(`${ticket}'s status or plan can't be read, so nothing starts on it`, 'taken-back', `mirai show ${ticket}`);
  const attempt = attemptOf(store, ticket);
  const now = () => readTicketStatus(store, ticket)?.status ?? null;
  const mine = () => now()?.state === state && attemptOf(store, ticket) === attempt;
  let head = null;
  const work = {
    // The commit the step judges, for a step that changes no code between its launches.
    at: (commit) => {
      head = commit;
      return work;
    },
    mine,
    takenBack: () => {
      const a = plan === null ? { ok: true, text: null } : planApproval(store, ticket, keys);
      if (mine() && a.ok && a.text === plan) return null;
      const st = now()?.state ?? 'no status';
      if (st === 'ready-for-dev' && ticketRecord(store, ticket, keys).rejectedLast) return `you rejected ${ticket}'s plan while it was being worked on: no further launch; the work is set aside and the re-plan reads your note`;
      return `${ticket} isn't what this step started from any more (${st}${a.ok ? '' : `; ${a.reason}`}): no further launch`;
    },
    still: ({ base }) => {
      if (base !== trust.baseSha) throw fail(`the integration branch moved (${trust.baseSha.slice(0, 12)} → ${base.slice(0, 12)}) since this launch's inputs were read`, 'base-moved', 'run it again');
      const gone = work.takenBack();
      if (gone) throw fail(gone, 'taken-back', `mirai show ${ticket}`);
      if (head !== null && commitOf(store.checkout, 'HEAD', store.gitEnv) !== head) throw fail(`the branch isn't at the commit this step judges (${head.slice(0, 12)}) any more`, 'build-moved');
    },
    handOn: (to) => {
      const { state: at, seq } = now() ?? {};
      if (at !== state || attemptOf(store, ticket) !== attempt) return false;
      move(TICKET, state, to, { by: 'script', item: ticket });
      writeTicketStatus(store, { ticket, state: to }, { expectSeq: seq });
      return true;
    },
  };
  return work;
}
