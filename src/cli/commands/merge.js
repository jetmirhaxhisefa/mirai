import { EXIT } from '../exit-codes.js';
import { MiraiError } from '../errors.js';
import { epicMergeChecks, epicPacketText, isEpicKey, mergeEpic } from '../../epic/merge.js';
import { openStore } from '../../store/home.js';
import { checkTicketArg, confirmByTyping } from '../human-move.js';
import { createPrompter, requireTty } from '../tty.js';
import { mergeChecks, mergeTicket } from '../../review/merge.js';
import { decisionSigner } from '../../sign/signer.js';
import { plain } from '../../status/text.js';
import { hostWords, longRef, wordsOfHost } from '../../ship/words.js';

// mirai merge <ticket> (unit 29d; D-34: your merge is the gate): the ticket's MR merged from MIRAI,
// with a merge commit pinned to the head you reviewed. Yours only: a real terminal and the ticket
// key typed, never from a session (/mirai merge answers with this command). `mirai review-mr`
// shows the packet first and ends with the same decision.
// Unit 48 (Jet's K-1): `onSigner(signer)`, called once your key is confirmed, before the merge (the
// review screen signs your marks with it).
export async function mergeDecided(ticket, io, { now = () => new Date(), checks = null, prompter = null, onSigner = null } = {}) {
  const c = checks ?? mergeChecks({ cwd: io.cwd, env: io.env, ticket, ...(io.hostOf ? { hostOf: io.hostOf } : {}) });
  const w = c.words ?? hostWords(null);
  io.stdout.write(`merge ${ticket}'s ${longRef(w, c.facts.number)} at ${c.head.slice(0, 7)} into ${c.integration}, with a merge commit, signed with your key\n`);
  const p = prompter ?? createPrompter(io);
  const asked = now().getTime();
  let signer;
  try {
    signer = await decisionSigner(io, c.store, { prompter: p, ticket, confirm: confirmByTyping });
    if (onSigner) {
      try {
        onSigner(signer);
      } catch (err) {
        io.stdout.write(`note: ${plain(String(err.message ?? err)).slice(0, 300)}\n`);
      }
    }
  } finally {
    if (!prompter) p.close();
  }
  const r = mergeTicket({ cwd: io.cwd, env: io.env, ticket, signer, answeredAfterS: (now().getTime() - asked) / 1000, checks: c, ...(io.hostOf ? { hostOf: io.hostOf } : {}) });
  io.stdout.write(`merged: ${ticket}'s ${w.long}${r.mr.url ? ` ${plain(r.mr.url)}` : ''} as ${r.mergeSha.slice(0, 7)} (your merge, signed); ${ticket} is done\n`);
  for (const n of r.notes) io.stdout.write(`note: ${plain(n)}\n`);
  return EXIT.OK;
}

// Unit 53 (53-30): `mirai merge <EPIC>`, and review-mr's [m]erge on an epic. The packet first; any
// refusal stops before your key is asked; the tickets you haven't reviewed are typed as a count.
export async function mergeEpicDecided(epic, io, { now = () => new Date(), checks = null, prompter = null } = {}) {
  const c = checks ?? epicMergeChecks({ cwd: io.cwd, env: io.env, epic, ...(io.hostOf ? { hostOf: io.hostOf } : {}) });
  if (!checks) io.stdout.write(epicPacketText(c));
  if (c.problems.length) {
    const err = new MiraiError(`${epic} can't be merged: ${c.problems[0].why}`, EXIT.BLOCKED);
    err.code = c.problems[0].code;
    err.hint = c.problems[0].code === 'sync-pending' ? `mirai review-mr ${epic} (it syncs first)` : `mirai review-mr ${epic}`;
    throw err;
  }
  const p = prompter ?? createPrompter(io);
  const asked = now().getTime();
  let signer;
  let typed = null;
  try {
    if (c.unreviewed.length) typed = (await p.ask(`${c.unreviewed.length} ticket(s) you haven't reviewed (${c.unreviewed.join(', ')}): type their number to merge them anyway: `)).trim();
    io.stdout.write(`merge ${epic}'s epic ${wordsOfHost(c.host).long} at ${c.tip.slice(0, 7)} into ${c.trust.branch}, with a merge commit, signed with your key\n`);
    signer = await decisionSigner(io, c.store, { prompter: p, ticket: epic, confirm: confirmByTyping });
  } finally {
    if (!prompter) p.close();
  }
  const r = mergeEpic({ checks: c, signer, typedCount: typed, answeredAfterS: (now().getTime() - asked) / 1000 });
  io.stdout.write(`merged: ${epic} into ${c.trust.branch} as ${r.mergeSha.slice(0, 7)} (your merge, signed); ${r.tickets.join(', ')} done\n`);
  for (const n of r.notes) io.stdout.write(`note: ${plain(n)}\n`);
  return EXIT.OK;
}

export default {
  name: 'merge',
  summary: `Merge a ticket's ${hostWords(null).long} from MIRAI, pinned to the head you reviewed (yours: a real terminal)`,
  usage: 'mirai merge <ticket>',
  positionals: { min: 1, max: 1 },
  options: {},
  async run(args, io) {
    const [ticket] = args.positionals;
    checkTicketArg(ticket);
    requireTty(io, 'mirai merge');
    // Unit 53 (53-30): an epic merges as one MR, yours only.
    if (isEpicKey(openStore({ cwd: io.cwd, env: io.env }), ticket)) return mergeEpicDecided(ticket, io);
    return mergeDecided(ticket, io);
  },
};
