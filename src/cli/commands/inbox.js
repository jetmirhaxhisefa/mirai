import { EXIT } from '../exit-codes.js';
import { MiraiError } from '../errors.js';
import { createPrompter } from '../tty.js';
import { collectInbox } from '../../inbox/collect.js';
import { escapeInvisible, plain } from '../../status/text.js';
import { openStore } from '../../store/home.js';
import { checkEvent, withSeq } from '../../store/journal.js';
import { decisionSigner } from '../../sign/signer.js';
import { planForApproval, recordPlanAccepted } from './approve.js';

// mirai inbox [--json] (unit 46, Scope 7; Jet's decisions 3 "C" and 8 "B"): what waits on you, on
// one screen: "needs a decision" and "FYI". In a real terminal it then works through them:
// 1. the plans that pass their lint (and depart from no technical note), together: one typed
//    answer approves them all, your key unlocked once, one signed approval per plan;
// 2. everything else, one item at a time, each opening its own command in place (the park's
//    interview, the MR review, a document's approval, an investigation's choice); "l" leaves an
//    item for later, "q" stops, and whatever is left stays in the inbox.
// From your session, piped, or with --json: the list only, each line with its command (signing
// needs your terminal).
export default {
  name: 'inbox',
  summary: 'What waits on you, on one screen; in a terminal, approve the ready plans together, then go through the rest',
  usage: 'mirai inbox [--json]',
  positionals: { min: 0, max: 0 },
  options: {
    json: { type: 'boolean', description: 'the list as JSON (no decisions)' },
  },
  async run(args, io) {
    const box = await collectInbox({ cwd: io.cwd, env: io.env, ...(io.redTeamStatus ? { redTeam: io.redTeamStatus } : {}), ...(io.hostOf ? { hostOf: io.hostOf } : {}) });
    if (args.values.json) {
      io.stdout.write(`${escapeInvisible(JSON.stringify({ needs: box.needs.map(withCommand), fyi: box.fyi }, null, 2))}\n`);
      return EXIT.OK;
    }
    io.stdout.write(listText(box));
    const terminal = io.stdin?.isTTY === true && io.stdout?.isTTY === true;
    if (!terminal || box.needs.length === 0) return EXIT.OK;

    const prompter = createPrompter(io);
    try {
      const done = await batchPlans(io, prompter, box.needs.filter((n) => n.kind === 'plan'));
      const rest = box.needs.filter((n) => !done.has(n.item) || n.kind !== 'plan');
      return await walk(io, prompter, rest);
    } finally {
      prompter.close();
    }
  },
};

const command = (n) => `mirai ${n.argv.join(' ')}`;
const withCommand = (n) => ({ ...n, command: command(n) });

// The two sections, each item with its command.
export function listText({ needs, fyi }) {
  const out = [`needs a decision (${needs.length}):`];
  if (!needs.length) out.push('  nothing: you are up to date');
  needs.forEach((n, i) => out.push(`  ${String(i + 1).padStart(2)}. ${n.kind.padEnd(13)} ${plain(n.item)}: ${plain(n.text)}`, ...(n.details ?? []).map((d) => `      - ${plain(d)}`), `      ${plain(command(n))}`));
  out.push('', `FYI (${fyi.length}):`);
  if (!fyi.length) out.push('  nothing');
  for (const f of fyi) out.push(`  - ${f.kind.padEnd(13)} ${plain(f.item)}: ${plain(f.text)}${f.by ? ` (from ${plain(f.by)})` : ''}`);
  return `${out.join('\n')}\n\n`;
}

// The ready plans together. A plan that fails its lint, departs from the technical note (it needs
// your reason), or is already approved isn't in the batch: the walk-through opens it alone.
// Returns the tickets approved.
async function batchPlans(io, prompter, plans) {
  const done = new Set();
  if (!plans.length) return done;
  const store = openStore({ cwd: io.cwd, env: io.env });
  const ready = [];
  for (const p of plans) {
    try {
      const c = planForApproval(store, p.item, io, { quiet: true });
      if (!c.unapprovable && !c.already && c.flags.length === 0) ready.push({ ticket: p.item, ...c });
    } catch {
      // the walk-through opens it, and says why
    }
  }
  if (!ready.length) return done;
  io.stdout.write(`plans ready to approve together (${ready.length}): each passes its lint and follows its technical note\n`);
  ready.forEach((r, i) => io.stdout.write(`  ${i + 1}. ${plain(r.ticket)}: ${r.declared.length} declared change${r.declared.length === 1 ? '' : 's'}; why you: ${plain(r.gate.why.join('; ') || 'the gate')}\n     read it: mirai show ${plain(r.ticket)}\n`));
  const asked = Date.now();
  const a = (await prompter.ask('approve them all? [y = all / numbers to leave out, e.g. "2 3" / n = none] ')).trim().toLowerCase();
  if (a === 'n' || a === '') return done;
  let chosen = ready;
  if (a !== 'y') {
    const out = new Set(a.split(/[\s,]+/).map(Number));
    if ([...out].some((n) => !Number.isInteger(n) || n < 1 || n > ready.length)) throw new MiraiError(`"${a.slice(0, 20)}" isn't y, n or plan numbers; nothing was written`, EXIT.USAGE);
    chosen = ready.filter((_, i) => !out.has(i + 1));
  }
  if (!chosen.length) return done;
  const n = chosen.length;
  const signer = await decisionSigner(io, store, {
    prompter, ticket: `${n} plan${n === 1 ? '' : 's'}`,
    confirm: async (p) => {
      if ((await p.ask(`type ${n} to approve ${n === 1 ? 'it' : `all ${n}`}: `)) !== String(n)) throw new MiraiError('not confirmed: cancelled, nothing was written', EXIT.FAILURE);
    },
  });
  const answeredAfter = Math.round((Date.now() - asked) / 100) / 10;
  for (const r of chosen) {
    try {
      const seq = recordPlanAccepted(store, r.ticket, { current: r.current, text: r.text, hash: r.hash, signer, answeredAfter });
      done.add(r.ticket);
      io.stdout.write(`approved: ${plain(r.ticket)}'s plan (signed with ${signer.keyId}, seq ${seq})\n`);
    } catch (err) {
      io.stdout.write(`not approved: ${plain(r.ticket)}: ${plain(err.message)}\n`);
    }
  }
  if (done.size) {
    const event = checkEvent({ type: 'inbox_batch', by: 'human', plans: [...done], count: done.size });
    withSeq(store, (ctx) => ctx.event(ctx.take(), event, { signer }));
  }
  return done;
}

// Everything else, one at a time, each opening its command with your answers going to it.
async function walk(io, prompter, items) {
  const { main } = await import('../main.js');
  let left = items.length;
  for (const [i, n] of items.entries()) {
    io.stdout.write(`\n[${i + 1}/${items.length}] ${n.kind} ${plain(n.item)}: ${plain(n.text)}\n`);
    // Unit 58j: a check or a decision before an approval is your session's; nothing of it starts here.
    if (n.session) {
      io.stdout.write(`in your Claude session: /${plain(command(n))}\n`);
      continue;
    }
    const a = (await prompter.ask(`open it (${plain(command(n))})? [Enter = open / l = later / q = stop] `)).trim().toLowerCase();
    if (a === 'q') break;
    if (a === 'l') continue;
    if (a !== '') throw new MiraiError(`"${a.slice(0, 10)}" isn't Enter, l or q`, EXIT.USAGE);
    const code = await main(n.argv, { ...io, prompter });
    if (code === EXIT.OK) left -= 1;
  }
  io.stdout.write(`\n${left ? `${left} item${left === 1 ? '' : 's'} left: mirai inbox shows ${left === 1 ? 'it' : 'them'} again` : 'nothing left'}\n`);
  return left ? EXIT.NEEDS_HUMAN : EXIT.OK;
}
