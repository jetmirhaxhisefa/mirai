import { EXIT } from '../exit-codes.js';
import { UsageError } from '../errors.js';
import { checkTicketArg, confirmByTyping } from '../human-move.js';
import { progressPrinter } from '../progress.js';
import { createPrompter, requireTty } from '../tty.js';
import { eventPrinter, exitOf, runSummary, withSignals } from './run.js';
import { agentNamer, fullName } from '../../agent/names.js';
import { requireHooks } from '../../hooks/install.js';
import { normalizeFindings, MAX_FINDINGS } from '../../sendback/record.js';
import { openComments, sendBack, sendBackCheck } from '../../sendback/send-back.js';
import { decisionSigner } from '../../sign/signer.js';
import { hostWords, projectWords } from '../../ship/words.js';
import { plain, shown } from '../../status/text.js';
import { openStore } from '../../store/home.js';

// mirai send-back <ticket> (unit 46, Scope 4; Jet's decision 5): a built ticket's MR goes back to the
// developer agent, in your terminal. You write your findings one at a time (what's wrong; file and
// line optional; an empty line ends); then MIRAI lists the MR's open comments from the host, each
// shown safely with its author and line, and you tick the ones that become findings: they stay the
// commenter's words, marked "from the host", never yours (you sign that you picked them). Your note,
// the ticket's key typed back, your key: one signed move, one round granted; then the fix round,
// the reviewer again, the push and the MR updated. `mirai review-mr`'s `s` is the same screen.

const where = (x) => (x.file ? ` ${shown(x.file)}${x.line ? `:${x.line}` : ''}` : '');

// Your findings, one at a time: [{ source: 'owner', claim, file?, line? }].
async function askFindings(io, p) {
  io.stdout.write('\nyour findings, one at a time (what\'s wrong; an empty line ends):\n');
  const out = [];
  while (out.length < MAX_FINDINGS) {
    const claim = await p.ask(`finding ${out.length + 1}: `);
    if (!claim) break;
    if (claim.length > 500) throw new UsageError('a finding is one line of at most 500 characters; nothing was written');
    const file = await p.ask('  file (optional, Enter to skip): ');
    let line = '';
    if (file) {
      line = await p.ask('  line (optional): ');
      if (line && !/^[1-9][0-9]{0,8}$/.test(line)) throw new UsageError('a line is a whole number from 1; nothing was written');
    }
    out.push({ source: 'owner', claim, ...(file ? { file } : {}), ...(line ? { line: Number(line) } : {}) });
  }
  return out;
}

// The host's open comments, shown (someone else's text: through shown(), author and line), and the
// ones you tick: [{ source: 'host', comment, author, claim, file?, line? }]. Unticked ones go nowhere.
async function askComments(io, p, comments, words) {
  if (!comments.length) {
    io.stdout.write(`\nthe ${words.long} has no open comments on the host\n`);
    return [];
  }
  io.stdout.write(`\nthe ${words.long}'s open comments (someone else's words; a ticked one goes to the fix as theirs, marked from the host):\n`);
  comments.forEach((c, i) => io.stdout.write(`  [${i + 1}] ${shown(c.author)}${where(c)}: ${shown(c.body)}\n`));
  const a = await p.ask('tick the ones that become findings (numbers, like 1,3; Enter for none): ');
  if (!a) return [];
  const picks = a.split(',').map((s) => s.trim()).filter(Boolean);
  if (!picks.every((s) => /^[1-9][0-9]{0,3}$/.test(s) && Number(s) <= comments.length)) throw new UsageError(`tick numbers from 1 to ${comments.length}, comma-separated; nothing was written`);
  return [...new Set(picks.map(Number))].sort((x, y) => x - y).map((n) => comments[n - 1]).map((c) => ({ source: 'host', comment: c.id, author: c.author, claim: c.body, ...(c.file ? { file: c.file } : {}), ...(c.line ? { line: c.line } : {}) }));
}

// The send-back screen, from `mirai send-back` and `mirai review-mr` (answer s). `prompter`: the
// caller's, so one stdin is read once. Unit 48: `reviewer`, the reviewer's findings you agreed with
// in `mirai review-mr` (`{ source: 'reviewer', id, kind, category, file?, line?, claim }`), sent back
// with yours; `afterMove(moved, signer)`, called once the signed move is made, before the run.
// Returns the exit code.
export async function sendBackDecided(ticket, io, { prompter = null, hostOf = io.hostOf ?? null, now = () => new Date(), reviewer = [], afterMove = null } = {}) {
  // Refused before anything is asked when it can't be sent back.
  sendBackCheck({ cwd: io.cwd, env: io.env, ticket });
  const store = openStore({ cwd: io.cwd, env: io.env });
  const words = projectWords({ cwd: io.cwd, env: io.env, store });
  const who = agentNamer();
  const p = prompter ?? createPrompter(io);
  try {
    if (reviewer.length) io.stdout.write(`\nwith the reviewer's ${reviewer.length} finding${reviewer.length === 1 ? '' : 's'} you agreed with (sent back as yours, each keeping its id and kind)\n`);
    const mine = await askFindings(io, p);
    let comments = [];
    try {
      comments = openComments({ cwd: io.cwd, env: io.env, ticket, ...(hostOf ? { hostOf } : {}) }).comments;
    } catch (err) {
      io.stdout.write(`\nnote: the host's comments couldn't be read (${plain(String(err.message ?? err)).slice(0, 300)}); going on with yours\n`);
    }
    const ticked = await askComments(io, p, comments, words);
    const given = [...reviewer, ...mine, ...ticked];
    if (!given.length) {
      io.stdout.write('nothing to send back: no finding written and no comment ticked; nothing was written\n');
      return EXIT.OK;
    }
    const preview = normalizeFindings(given);
    io.stdout.write(`\nsending ${ticket} back with ${preview.length} finding(s):\n`);
    const from = (x) => (x.source === 'host' ? `(from the host, ${shown(x.author)}'s words; picked by you)` : x.source === 'reviewer' ? `(the reviewer's ${plain(x.category)}, ${plain(x.kind ?? 'no kind')}; you agreed)` : '(yours)');
    for (const x of preview) io.stdout.write(`  ${x.id} ${from(x)}${where(x)}: ${x.source === 'host' ? shown(x.claim) : plain(x.claim)}\n`);
    io.stdout.write(`then: in-progress with one fix round granted; ${who('mirai-developer')} fixes them, ${who('mirai-reviewer')} reviews again, MIRAI pushes and updates the ${words.long}\n`);
    const note = await p.ask('note (one line, required: why it goes back): ');
    if (!/\S/.test(note)) throw new UsageError('a note is required: your signed reason why it goes back; nothing was written', 'run it again and write one line');
    if (note.length > 500) throw new UsageError('the note is one line of at most 500 characters; nothing was written');
    // MIRAI's pre-push hook must be on before agents start (unit 26a).
    requireHooks({ store, env: io.env });
    const signer = await decisionSigner(io, store, { prompter: p, ticket, confirm: confirmByTyping });
    return await withSignals(async (abort, hard) => {
      const progress = progressPrinter(io, io.progressTiming ?? {});
      try {
        const launchOptions = { who: agentNamer(), signal: abort.signal, hardSignal: hard.signal, onProgress: progress.onProgress, onCheck: progress.onCheck, ...(io.claude ? { claude: io.claude } : {}), ...(io.redTeamStatus ? { status: io.redTeamStatus } : {}), ...(hostOf ? { hostOf } : {}) };
        const r = await sendBack({ cwd: io.cwd, env: io.env, ticket, findings: given, note, signer, now, launchOptions, ...(afterMove ? { afterMove } : {}), ...(io.drive ? { drive: io.drive } : {}), ...(io.runSteps ? { steps: io.runSteps } : {}), ...(io.caffeinate ? { caffeinate: io.caffeinate } : {}), ...(io.stderr ? { onEvent: eventPrinter(io) } : {}), ...(io.preflight !== undefined ? { preflight: io.preflight } : {}) });
        progress.stop();
        io.stdout.write(`sent back: ${ticket} is in-progress with one round granted (signed with ${signer.keyId}, seq ${r.seq}; findings ${r.findings.map((x) => x.id).join(', ')})\n`);
        if (r.afterMoveError) io.stdout.write(`note: ${plain(String(r.afterMoveError.message ?? r.afterMoveError)).slice(0, 300)}\n`);
        if (r.error) {
          io.stdout.write(`the run didn't start: ${plain(String(r.error.message ?? r.error))}\n  next: ${plain(r.error.hint ?? `mirai run ${ticket}`)}\n`);
          return r.error.exitCode ?? EXIT.BLOCKED;
        }
        io.stdout.write(runSummary(r.run, ticket, words));
        return exitOf(r.run);
      } finally {
        progress.stop();
      }
    });
  } finally {
    if (!prompter) p.close();
  }
}

export default {
  name: 'send-back',
  summary: `Send a built ticket's ${hostWords(null).long} back to ${fullName('mirai-developer')} with your findings and the host's comments you tick, signed`,
  usage: 'mirai send-back <ticket>',
  positionals: { min: 1, max: 1 },
  options: {},
  async run(args, io) {
    const [ticket] = args.positionals;
    checkTicketArg(ticket);
    requireTty(io, 'mirai send-back');
    return await sendBackDecided(ticket, io);
  },
};
