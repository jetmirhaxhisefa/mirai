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
import { mergeGateBlock } from '../../run/gate-block.js';
import { judgedMergeQuestions } from '../../judge/merge-questions.js';

// mirai merge <ticket> (unit 29d; D-34: your merge is the gate): the ticket's MR merged from MIRAI,
// with a merge commit pinned to the head you reviewed. Yours only: a real terminal and the ticket
// key typed, never from a session (/mirai merge answers with this command). `mirai review-mr`
// shows the packet first and ends with the same decision.
// Unit 48 (Jet's K-1): `onSigner(signer)`, called once your key is confirmed, before the merge (the
// review screen signs your marks with it).
export async function mergeDecided(ticket, io, { now = () => new Date(), checks = null, prompter = null, onSigner = null, block = false } = {}) {
  const c = checks ?? mergeChecks({ cwd: io.cwd, env: io.env, ticket, ...(io.hostOf ? { hostOf: io.hostOf } : {}) });
  const w = c.words ?? hostWords(null);
  // Unit 55 (55-28): `mirai merge <ticket>` alone shows the merge block first (review-mr shows it with its packet).
  if (block) io.stdout.write(`${mergeGateBlock({ kind: 'direct', short: w.short, key: ticket, mr: { ref: c.facts?.number ? w.ref(c.facts.number) : null, url: c.facts?.url ?? null }, integration: c.integration, checkout: c.store?.checkout ?? null, proofs: c.head ? `valid at its head ${c.head.slice(0, 7)} (checked just now)` : null, verify: c.ci?.line ?? null, unread: c.unread ?? [], autoApprovals: c.autoApprovals ?? [] }).map((l) => plain(l)).join('\n')}\n\n`);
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
    const r = mergeTicket({ cwd: io.cwd, env: io.env, ticket, signer, answeredAfterS: (now().getTime() - asked) / 1000, checks: c, ...(io.hostOf ? { hostOf: io.hostOf } : {}) });
    io.stdout.write(`merged: ${ticket}'s ${w.long}${r.mr.url ? ` ${plain(r.mr.url)}` : ''} as ${r.mergeSha.slice(0, 7)} (your merge, signed); ${ticket} is done\n`);
    for (const n of r.notes) io.stdout.write(`note: ${plain(n)}\n`);
    // Unit 56d (56d-2, 56d-3): a judged ticket's minutes (and an edit's reason), after the merge.
    await judgedQuestions(io, c.store, p, [ticket]);
    return EXIT.OK;
  } finally {
    if (!prompter) p.close();
  }
}

// Unit 56d: the judged questions after a merge MIRAI made. Ctrl-C there leaves the merge made and the
// minutes owed: they are asked at your next MIRAI command (src/judge/gate.js).
async function judgedQuestions(io, store, p, tickets) {
  try {
    await judgedMergeQuestions({ store: store ?? openStore({ cwd: io.cwd, env: io.env }), io, prompter: p, tickets });
  } catch (err) {
    if (err?.exitCode !== EXIT.INTERRUPTED) throw err;
    io.stdout.write(`\nstopped: the merge is made; your minutes are asked at your next MIRAI command (or now: mirai judge --time ${tickets[0]})\n`);
  }
}

// Unit 53 (53-30): `mirai merge <EPIC>`, and review-mr's [m]erge on an epic. The packet first; any
// refusal stops before your key is asked; the tickets you haven't reviewed are typed as a count.
export async function mergeEpicDecided(epic, io, { now = () => new Date(), checks = null, prompter = null } = {}) {
  const c = checks ?? epicMergeChecks({ cwd: io.cwd, env: io.env, epic, ...(io.hostOf ? { hostOf: io.hostOf } : {}) });
  if (!checks) io.stdout.write(epicPacketText(c));
  // Unit 55 (55-28): the merge block after the packet (review-mr prints it there itself).
  if (!checks && !c.problems.length) io.stdout.write(`\n${mergeGateBlock({ kind: 'epic', short: wordsOfHost(c.host).short, key: epic, mr: c.mr?.url ? { url: c.mr.url } : null, integration: c.trust.branch, checkout: c.store.checkout, unreviewed: c.unreviewed, unread: c.unread ?? [], autoApprovals: c.autoApprovals ?? [], testsReplaced: c.testsReplaced ?? [] }).map((l) => plain(l)).join('\n')}\n\n`);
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
    const r = mergeEpic({ checks: c, signer, typedCount: typed, answeredAfterS: (now().getTime() - asked) / 1000 });
    io.stdout.write(`merged: ${epic} into ${c.trust.branch} as ${r.mergeSha.slice(0, 7)} (your merge, signed); ${r.tickets.join(', ')} done\n`);
    for (const n of r.notes) io.stdout.write(`note: ${plain(n)}\n`);
    // Unit 56d (A.2): an epic asks your minutes per judged ticket, each with its own estimate.
    await judgedQuestions(io, c.store, p, r.tickets);
    return EXIT.OK;
  } finally {
    if (!prompter) p.close();
  }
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
    return mergeDecided(ticket, io, { block: true });
  },
};
