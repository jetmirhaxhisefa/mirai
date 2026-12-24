import { existsSync, readFileSync } from 'node:fs';

import { readBuild } from '../../store/attempt.js';
import { EXIT } from '../exit-codes.js';
import { MiraiError, UsageError } from '../errors.js';
import { checkTicketArg, confirmByTyping, ticketNow } from '../human-move.js';
import { createPrompter, requireTty } from '../tty.js';
import { grantRounds, readLoop, ROUND_DEFAULTS } from '../../loop/guard.js';
import { RESUME } from '../../status/machines.js';
import { plain } from '../../status/text.js';
import { openStore } from '../../store/home.js';
import { appendEvent, readJournal, withSeq } from '../../store/journal.js';
import { ticketBranches } from '../../store/branches.js';
import { readTicketStatus, signHumanMove, writeTicketStatus } from '../../store/tickets.js';
import { keepPlan, startAttemptIn, clearOldWork } from '../../run/set-aside.js';
import { decisionSigner } from '../../sign/signer.js';
import { branchKeys } from '../../sign/keys.js';
import { acceptDispute, openDisputes, readDisputes, upholdDisputes } from '../../agent/review.js';
import { readPending, writeAccepted } from '../../agent/install.js';
import { CARRIED, fixFrom } from '../../agent/fix.js';
import { recheckable } from '../../run/drive.js';
import { agentNamer } from '../../agent/names.js';
import { planPath, readPlan } from '../../agent/plan.js';
import { readFrontmatter } from '../../lint/frontmatter.js';
import { approvalHash } from '../../lint/frozen.js';
import { sameKey } from '../../lint/checks.js';
import { contentHash } from '../../sign/sign.js';
import { snapshot, trustedConfig } from '../../trust/snapshot.js';
import {
  applyAnswers, askCause, askQuestions, DISPUTE_PARKS, disputeFindings, findingFields, noneStand, openItems, PLAN_PARKS, proposeCause, questionsOf, replanRefused, sortItems, suggest,
} from '../../unpark/interview.js';

// mirai unpark <ticket> (unit 46, decision 2; the minimal one was 2026-11-04): a parked ticket is
// never a dead end. In your terminal it shows the park, asks you what only you can decide (the
// park interview, src/unpark/interview.js), then the choice: re-plan · retry · drop, with MIRAI's
// suggestion from your answers and your one-line note. Everything is signed with your key, the
// ticket's key typed back.
// - Retry on a loop-guard park (cap, repeat, no-progress) grants rounds (grantRounds, its
//   proof the seq of your signed move): 1 when every question got a clear answer, else the
//   ticket's normal rounds; you confirm with Enter or type 1–10.
// - Re-plan for any park, at most once per ticket (the orchestrator's rule, 04): a second one is
//   refused with "drop or retry".
// - Drop: blocked → dropped, your note kept.
// The flags are shortcuts for scripts, with no interview: --retry [--rounds <n>], --replan, --drop,
// --accept <finding-id> (a disputed finding: the reviewer is wrong), --accept-deps (unit 30b), and
// --note. Each unpark writes one signed `park_ruling` line (What's logged 1), with the dispute
// cause for a disputed, cap, repeat or bad-verdict park with a review finding still open (J-3).
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const CHOICE_WORDS = { a: 'replan', replan: 'replan', 're-plan': 'replan', b: 'retry', retry: 'retry', c: 'drop', drop: 'drop' };
const STATUS_CHOICE = { replan: 're-plan', retry: 'retry', drop: 'drop', accept: 'accept' };

const checkNote = (note) => {
  if (!/\S/.test(note)) throw new UsageError('a note is required: your signed reason why the ticket can go on; nothing was written', 'run it again and write one line');
  if (note.length > 500 || /[\r\n]/.test(note)) throw new UsageError('the note is one line of at most 500 characters; nothing was written');
  return note;
};
const parseRounds = (v) => {
  if (!/^(?:[1-9]|10)$/.test(String(v).trim())) throw new UsageError('rounds is a whole number from 1 to 10');
  return Number(String(v).trim());
};

export default {
  name: 'unpark',
  summary: 'Settle a parked ticket: the park interview, then re-plan, retry or drop, signed',
  usage: 'mirai unpark <ticket> [--retry [--rounds <n>] | --replan | --drop | --accept <finding-id>[,<finding-id>…] | --accept-deps] [--note <text>]',
  positionals: { min: 1, max: 1 },
  options: {
    retry: { type: 'boolean', description: 'back to work as it is (a loop-guard park gets rounds granted); for a disputed park, the disputed findings stand' },
    replan: { type: 'boolean', description: 'back to ready-for-dev for a new plan that reads your note; once per ticket' },
    drop: { type: 'boolean', description: 'drop the ticket (blocked → dropped), your note kept' },
    rounds: { type: 'string', description: 'with --retry on a loop-guard park: the rounds to grant, 1 to 10 (default: the ticket\'s normal rounds)' },
    note: { type: 'string', description: 'your one-line note, instead of the prompt' },
    accept: { type: 'string', description: 'for a disputed park: drop these findings (comma-separated ids); any other open dispute stands' },
    'accept-deps': { type: 'boolean', description: 'for a deps-review park (unit 30b): accept exactly the package change MIRAI showed; the next build installs it only if it is identical' },
  },
  async run(args, io) {
    const [ticket] = args.positionals;
    checkTicketArg(ticket);
    const v = args.values;
    const retry = v.retry === true;
    const replan = v.replan === true;
    const drop = v.drop === true;
    const acceptIds = v.accept === undefined ? null : String(v.accept).split(',').map((s) => s.trim()).filter(Boolean);
    const acceptDeps = v['accept-deps'] === true;
    const chosen = [retry, replan, drop, acceptIds !== null, acceptDeps].filter(Boolean).length;
    if (chosen > 1) throw new UsageError('one choice at a time: --retry, --replan, --drop, --accept <finding-id> or --accept-deps');
    const rounds = v.rounds === undefined ? null : parseRounds(v.rounds);
    if (rounds !== null && !retry) throw new UsageError('--rounds goes with --retry (rounds are granted on a retry)', `mirai unpark ${ticket} --retry --rounds ${rounds}`);
    if (chosen === 0 && v.note !== undefined) throw new UsageError('say what to do with the note: --retry, --replan or --drop (or leave the flags out for the interview)');
    const givenNote = v.note === undefined ? null : checkNote(String(v.note));
    if (acceptIds && (acceptIds.length === 0 || !acceptIds.every((id) => ID.test(id)))) throw new UsageError('--accept takes finding ids, comma-separated, as the parking note names them');
    requireTty(io, 'mirai unpark');
    const store = openStore({ cwd: io.cwd, env: io.env });
    const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
    const current = ticketNow(store, ticket, keys);
    if (current.state !== 'blocked') throw new MiraiError(`${ticket} is ${current.state}, not parked`, EXIT.BLOCKED);
    if (acceptDeps) return await acceptInstall(io, store, ticket, current, givenNote);
    const parkReason = current.status?.park_reason ?? null;
    const disputed = parkReason === 'disputed';
    const open = disputed ? openDisputes(readDisputes(store, ticket)) : [];
    if (acceptIds) {
      if (!disputed) throw new MiraiError(`${ticket} isn't parked for a disputed finding (${plain(parkReason ?? '?')}); --accept is only for that`, EXIT.BLOCKED);
      const unknown = acceptIds.filter((id) => !open.some((x) => x.id === id));
      if (unknown.length) throw new MiraiError(`${unknown.join(', ')} ${unknown.length === 1 ? 'isn\'t an open disputed finding' : 'aren\'t open disputed findings'} of ${ticket} (open: ${open.map((x) => x.id).join(', ') || 'none'})`, EXIT.BLOCKED);
    }
    const loop = readLoop(store, ticket);
    const loopPark = loop.parked;
    if (rounds !== null && !loopPark) throw Object.assign(new MiraiError(`${ticket} wasn't parked by the loop guard (${plain(parkReason ?? '?')}): there are no rounds to grant`, EXIT.BLOCKED), { hint: `mirai unpark ${ticket} --retry` });
    const replansUsed = current.status?.replans ?? 0;
    if (replan && replansUsed >= 1) throw replanRefused(ticket);
    const normalRounds = normalRoundsOf(io, store, ticket);
    const { events } = readJournal(store, { keys });
    const who = agentNamer();

    io.stdout.write(`ticket: ${ticket} (parked: ${plain(parkReason ?? '?')})\nwhy:    ${plain(current.status?.note ?? '')}\nrounds: ${loop.rounds_used} used of ${normalRounds + loop.granted}; re-plans ${replansUsed} of 1${loopPark ? `; parked by the loop guard (${plain(loopPark.reason)})` : ''}\n`);
    const items = openItems(store, ticket, { parkReason });
    const prompter = createPrompter(io);
    try {
      const interactive = chosen === 0;
      let answered = [];
      let questions = [];
      if (interactive) {
        const { needs, fix } = sortItems(items);
        if (fix.length) io.stdout.write(`\njust fix it (${who('mirai-developer')}'s, nothing to ask):\n${fix.map((x) => `  - ${plain(x.id)}${x.finding?.claim ? `: ${plain(x.finding.claim)}` : x.message ? `: ${plain(String(x.message).slice(0, 200))}` : ''}`).join('\n')}\n`);
        questions = questionsOf(needs, { ticket, parkSeq: current.seq, events, roundsUsed: loop.rounds_used });
        if (questions.length) io.stdout.write(`\n${questions.length === 1 ? 'one decision needs you' : `${questions.length} decisions need you`}, one at a time:\n`);
        answered = await askQuestions(prompter, io, questions, who);
      } else {
        for (const x of open) io.stdout.write(`  disputed ${plain(x.id)}: ${plain(x.finding?.claim ?? '')} (${plain(x.finding?.file ?? '?')}:${x.finding?.line ?? '?'})\n    ${who('mirai-developer')}: ${plain(x.reason ?? '')}\n`);
      }

      // The dispute cause (J-3): only for these parks, with a review finding still open.
      let cause = null;
      if (DISPUTE_PARKS.includes(parkReason)) {
        let findings = [];
        try {
          findings = disputeFindings(store, ticket, items, answered);
        } catch {
          findings = [];
        }
        if (acceptIds) findings = findings.map((f) => (acceptIds.includes(f.id) ? { ...f, ruling: 'reviewer-wrong' } : f));
        if (findings.length) {
          const proposed = proposeCause(findings, answered);
          cause = interactive ? { proposed, ...(await askCause(prompter, io, findings, proposed)) } : { proposed, cause: proposed, findings, confirmed: false };
        }
      }

      const suggestion = suggest({ parkReason, answered, questions, loopParked: Boolean(loopPark), normalRounds, replansLeft: replansUsed < 1 });
      let choice;
      if (interactive) {
        const shown = `${suggestion.choice === 'replan' ? 're-plan' : suggestion.choice}${suggestion.rounds ? `, ${suggestion.rounds} round${suggestion.rounds === 1 ? '' : 's'}` : ''}`;
        io.stdout.write(`\nwhat now:\n  A: re-plan${replansUsed >= 1 ? ' (used: drop or retry)' : ''}\n  B: retry${loopPark ? ' (rounds granted)' : ''}\n  C: drop\nMIRAI suggests: ${shown}, because ${suggestion.why}\n`);
        const typed = (await prompter.ask('choice (A, B or C): ')).toLowerCase();
        choice = CHOICE_WORDS[typed];
        if (!choice) throw new UsageError('say what to do: A (re-plan), B (retry) or C (drop); nothing was written', `or, from a script: mirai unpark ${ticket} --retry | --replan | --drop`);
        if (choice === 'replan' && replansUsed >= 1) throw replanRefused(ticket);
      } else {
        choice = replan ? 'replan' : drop ? 'drop' : acceptIds ? 'accept' : 'retry';
      }

      // Where it goes. A retry of a plan park is a new plan (30c); a retry whose review items you
      // all dismissed goes back to review; --accept as 24a.
      let to;
      if (choice === 'drop') to = 'dropped';
      else if (choice === 'replan') to = 'ready-for-dev';
      else if (choice === 'accept') to = open.filter((x) => !acceptIds.includes(x.id)).length === 0 ? 'in-review' : 'in-progress';
      else to = retryTarget(store, ticket, { items, answered });
      const statusChoice = to === 'in-review' ? 'accept' : to === 'ready-for-dev' ? 're-plan' : STATUS_CHOICE[choice];

      let grant = null;
      if (loopPark && choice !== 'drop') {
        if (choice === 'replan') grant = normalRounds;
        else if (interactive) {
          const r = await prompter.ask(`rounds to grant (Enter for ${suggestion.rounds ?? normalRounds}, or 1 to 10): `);
          grant = r === '' ? suggestion.rounds ?? normalRounds : parseRounds(r);
        } else grant = rounds ?? normalRounds;
      }

      if (PLAN_PARKS.includes(parkReason) && to === 'ready-for-dev') io.stdout.write(`then: ready-for-dev, for a re-plan that reads your note (mirai plan ${ticket})\n`);
      if (disputed && choice !== 'drop' && choice !== 'replan') {
        const stand = acceptIds ? open.filter((x) => !acceptIds.includes(x.id)) : open;
        io.stdout.write(`${acceptIds ? `dropped: ${acceptIds.join(', ')}\n` : ''}${stand.length && to === 'in-progress' ? `stand (${who('mirai-developer')} fixes them next): ${stand.map((x) => x.id).join(', ')}\n` : ''}then: ${to === 'in-review' ? `in-review, for ${who('mirai-reviewer')}'s next round (mirai review ${ticket})` : `in-progress, for ${who('mirai-developer')} (mirai fix ${ticket})`}\n`);
      }

      const note = givenNote ?? checkNote(await prompter.ask(`note (one line, required: why${choice === 'drop' ? ' it is dropped' : ' it can go on'}${to === 'ready-for-dev' ? `; ${who('mirai-developer')} reads it` : ''}): `));
      let missed = null;
      if (interactive) {
        missed = await prompter.ask('a decision here that should have been asked earlier? (where it belonged: a document path, or plan; Enter for none): ');
        if (missed !== '' && (missed.length > 300 || missed.startsWith('/') || /(?:^|\/)\.\.(?:\/|$)/.test(missed))) throw new UsageError('where it belonged is a document path in the repo, or plan; nothing was written');
        if (missed === '') missed = null;
      }
      const signer = await decisionSigner(io, store, { prompter, ticket, confirm: confirmByTyping });

      // Your signed move first: it is the proof a grant of rounds names.
      const replansField = to === 'ready-for-dev' && choice === 'replan' ? { replans: 1 } : current.status?.replans !== undefined ? { replans: current.status.replans } : {};
      // Unit 58j (S3): with nothing to go on from, or a new plan over old work, the move is a new attempt.
      const status = { ticket, state: to, note, ...replansField, written_by: 'human' };
      const options = { expectSeq: current.seq, signer, move: { choice: statusChoice, note } };
      const anew = startsOver(store, ticket, to, parkReason);
      if (anew && to === 'ready-for-dev') keepPlan(store, ticket, { decision: choice === 'replan' ? 'sent back' : 'retried', by: 'you', note });
      const attempt = anew ? withSeq(store, (ctx) => startAttemptIn(ctx, store, { cause: 'retry', status, options })) : null;
      const seq = attempt?.seq ?? writeTicketStatus(store, status, options);
      // The interview's questions and your signed answers (What's logged 3).
      for (const a of answered) {
        appendEvent(store, { type: 'park_question', by: 'script', ticket, park_seq: current.seq, question_id: a.question_id, decision_type: a.decision_type, source: a.source, ...(a.item.source !== 'plan' ? { finding: a.item.id } : {}), fingerprint: a.item.fingerprint, rounds_used: a.rounds_used, ...(a.repeat_of ? { repeat_of: a.repeat_of } : {}) });
        a.seq = appendEvent(store, { type: 'park_answer', by: 'human', ticket, park_seq: current.seq, question_id: a.question_id, answer_type: a.answer_type, fingerprint: a.item.fingerprint, ...(a.text !== undefined ? { text: a.text } : {}) }, { signer });
      }
      const taken = suggestion.choice === (choice === 'accept' ? 'retry' : choice) && (grant === null || suggestion.rounds === undefined || grant === suggestion.rounds);
      appendEvent(store, {
        type: 'park_ruling', by: 'human', ticket, park_seq: current.seq, move_seq: seq, park_reason: parkReason, choice, ...(grant !== null ? { rounds: grant } : {}), note,
        suggestion: suggestion.choice, ...(suggestion.rounds ? { suggested_rounds: suggestion.rounds } : {}), suggestion_taken: taken,
        ...(cause ? { dispute_cause: cause.cause, cause_proposed: cause.proposed, cause_confirmed: cause.confirmed, findings: findingFields(cause.findings) } : {}),
        ...(missed ? { missed_decision: missed } : {}),
      }, { signer });
      // Then what your answers and choice do: the rulings on the review's findings, and the grant.
      applyAnswers(store, ticket, answered);
      if (disputed && (choice === 'retry' || choice === 'accept')) {
        for (const id of acceptIds ?? []) acceptDispute(store, ticket, id);
        upholdDisputes(store, ticket);
      }
      if (grant !== null) grantRounds(store, ticket, { rounds: grant, note, proof: seq });
      if (attempt) clearOldWork(store, ticket);
      if (attempt?.kept_as) io.stdout.write(`a new attempt (${attempt.attempt}): the old branch is kept as ${attempt.kept_as}; the next build starts from the latest base\n`);
      if (to === 'dropped') io.stdout.write(`dropped: ${ticket} (signed with ${signer.keyId}, seq ${seq})\n`);
      else io.stdout.write(`unparked: ${ticket} is ${to} again (${statusChoice}; signed with ${signer.keyId}, seq ${seq})${grant !== null ? `; ${grant} round${grant === 1 ? '' : 's'} granted` : ''}${to === 'ready-for-dev' ? `; next: mirai plan ${ticket}` : ''}\n`);
      return EXIT.OK;
    } finally {
      prompter.close();
    }
  },
};

// F292: your last decision on the plan's exact text (its approval hash) is a rejection: the
// approval events (yours, accepted or rejected) and MIRAI's automatic approvals count.
export function planRejectedNow(store, ticket, events = null) {
  const text = readPlan(store, ticket);
  if (text === null) return false;
  const hash = approvalHash(text) ?? contentHash(Buffer.from(text));
  let evs = events;
  if (!evs) {
    try {
      evs = readJournal(store, { keys: branchKeys(store.checkout, store.branch, store.gitEnv) }).events;
    } catch {
      return false;
    }
  }
  let last = null;
  for (const e of evs) {
    if (!sameKey(e.item ?? e.ticket, ticket)) continue;
    if (e.type === 'approval' && e.kind === 'plan' && e.content_hash === hash) last = e.decision === 'rejected' ? 'rejected' : 'accepted';
    else if (e.type === 'plan_auto_approved' && e.approval_hash === hash) last = 'accepted';
  }
  return last === 'rejected';
}

// A ticket parked by a MIRAI from before 58j has no stored step: it is read once more from the park's
// reason and note (its stop: `<code>: <step> of <T>: …`). Nothing else reads the note.
const CHECKS = Object.freeze(['review', 'e2e', 'qa', 'proofs', 'ship', 'land', 'rebase']);
function oldParkResume(store, ticket, { park_reason: reason, note = '' }) {
  const step = /(?:^|[.;]\s+)[a-z][a-z0-9-]*: ([a-z][a-z0-9-]*) of [A-Za-z0-9._-]+:/.exec(note ?? '')?.[1] ?? null;
  if (PLAN_PARKS.includes(reason) || step === 'plan' || !existsSync(planPath(store, ticket))) return 'plan';
  const last = readBuild(store, ticket);
  const handed = last?.outcome === 'handed-over' && last.handover?.status !== 'red';
  return handed && (CHECKS.includes(step) || /(?:^|[.;]\s+)build-handed-over: /.test(note ?? '') || ['qa-blocked', 'environment', 'bad-verdict'].includes(reason)) ? 'check' : 'build';
}

// Unit 58j (S3): whether a retry that takes the ticket to `to` starts it over (a new attempt, a clean
// branch): a new plan over work of an old one; or a build with nothing in this attempt to go on from
// (it blocked, timed out, said nothing). A fix round with findings or failing tests, a step cut short
// and a dispute you settled go on where they are.
export function startsOver(store, ticket, to, parkReason) {
  const last = readBuild(store, ticket);
  if (to === RESUME.plan) return last !== null || ticketBranches(store, ticket).length > 0;
  if (to !== RESUME.build || last === null || parkReason === 'disputed') return false;
  return !(CARRIED.includes(last.outcome) || ['restarted', 'red-confirmed'].includes(last.outcome) || recheckable(last) || fixFrom(store, ticket, last));
}

// Where a retry takes a parked ticket (the keyed --retry and, unit 58i-14, the session's retry): the
// step its park stored (58j, S2). Two things of yours come first: a rejection of the plan it has
// (F292: a new plan, never the gate of the one you sent back), and an answer that none of the
// findings stands (back to review).
export function retryTarget(store, ticket, { items = [], answered = [] } = {}) {
  if (planRejectedNow(store, ticket)) return RESUME.plan;
  if (noneStand(items, answered)) return RESUME.check;
  const status = readTicketStatus(store, ticket)?.status ?? {};
  return RESUME[status.resume ?? oldParkResume(store, ticket, status)];
}

// The ticket's normal rounds (loop rules: 2, or 3 for high risk; the trusted config's caps).
export function normalRoundsOf(io, store, ticket) {
  let config = {};
  try {
    config = trustedConfig(snapshot({ cwd: io.cwd, env: io.env }));
  } catch {
    config = {};
  }
  let risk = null;
  try {
    risk = readFrontmatter(readFileSync(planPath(store, ticket), 'utf8'))?.value?.risk ?? null;
  } catch {
    risk = null;
  }
  const normal = config.loop?.rounds ?? ROUND_DEFAULTS.rounds;
  return risk === 'high' ? Math.max(config.loop?.rounds_high_risk ?? ROUND_DEFAULTS.rounds_high_risk, normal) : normal;
}

// Unit 30b (Jet, 2026-11-16): a big or odd install waits for you. You see exactly what would change,
// and your signed acceptance covers exactly that change: the next build installs only if the update
// comes out identical (its hash); anything else parks again.
async function acceptInstall(io, store, ticket, current, givenNote) {
  if (current.status?.park_reason !== 'deps-review') throw new MiraiError(`${ticket} isn't parked for a package install (${plain(current.status?.park_reason ?? '?')}); --accept-deps is only for that`, EXIT.BLOCKED);
  const pending = readPending(store, ticket);
  if (!pending) throw new MiraiError(`${ticket} has no install waiting for you (it may have been cleared); build it again to see it`, EXIT.BLOCKED);
  io.stdout.write(`ticket: ${ticket} (parked: deps-review)\npackages: ${pending.rows.map(plain).join(', ')}\nwhat needs you:\n${pending.problems.map((p) => `  - ${plain(p)}`).join('\n')}\nadded to the locks (${pending.added?.length ?? 0}): ${(pending.added ?? []).slice(0, 40).map(plain).join(', ')}${(pending.added?.length ?? 0) > 40 ? ', …' : ''}\nthen: in-progress; the next build installs exactly this change (mirai build ${ticket})\n`);
  const prompter = createPrompter(io);
  try {
    const note = givenNote ?? await prompter.ask('note (one line, why this change is fine): ');
    if (!/\S/.test(note) || note.length > 500) throw new UsageError('the note is one line of at most 500 characters; nothing was written');
    const signer = await decisionSigner(io, store, { prompter, ticket, confirm: confirmByTyping });
    writeAccepted(store, ticket, pending, signer);
    const seq = signHumanMove(store, signer, { ticket, state: 'in-progress', note, ...(current.status?.replans !== undefined ? { replans: current.status.replans } : {}) }, { expectSeq: current.seq, move: { choice: 'retry', note } });
    appendEvent(store, { type: 'park_ruling', by: 'human', ticket, park_seq: current.seq, move_seq: seq, park_reason: 'deps-review', choice: 'retry', note, suggestion: 'retry', suggestion_taken: true }, { signer });
    io.stdout.write(`unparked: ${ticket} is in-progress again; the package change ${pending.hash.slice(0, 12)} is accepted (signed with ${signer.keyId}, seq ${seq})\n`);
    return EXIT.OK;
  } finally {
    prompter.close();
  }
}
