import { existsSync, readFileSync } from 'node:fs';

import { EXIT } from '../exit-codes.js';
import { MiraiError, UsageError } from '../errors.js';
import { checkTicketArg, confirmByTyping, ticketNow } from '../human-move.js';
import { createPrompter, requireTty } from '../tty.js';
import { grantRounds, readLoop, ROUND_DEFAULTS } from '../../loop/guard.js';
import { plain } from '../../status/text.js';
import { openStore } from '../../store/home.js';
import { appendEvent, readJournal } from '../../store/journal.js';
import { readTicketStatus, signHumanMove } from '../../store/tickets.js';
import { setAsideBuild } from '../../run/set-aside.js';
import { FINISHED_BUILD } from '../../run/rebase.js';
import { buildRecordPath } from '../../agent/build.js';
import { decisionSigner } from '../../sign/signer.js';
import { branchKeys } from '../../sign/keys.js';
import { acceptDispute, openDisputes, readDisputes, upholdDisputes } from '../../agent/review.js';
import { qaParked } from '../../agent/qa.js';
import { e2eParked } from '../../agent/e2e.js';
import { readPending, writeAccepted } from '../../agent/install.js';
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
// - Retry on a loop-guard park (cap, repeat, no-progress, budget) grants rounds (grantRounds, its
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
    const replansUsed = Math.max(current.status?.replans ?? 0, loop.replans_used ?? 0);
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
      else to = retryTarget(store, ticket, parkReason, { items, answered });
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
      const seq = signHumanMove(store, signer, { ticket, state: to, note, ...replansField }, { expectSeq: current.seq, move: { choice: statusChoice, note } });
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
      // F286: a retry of a blocked build builds again from the plan, on a clean branch from the
      // latest base (the shared helper; the wake and the session retry do the same).
      const aside = choice === 'retry' && to === 'in-progress' ? setAsideBuild(store, ticket, { word: 'retry', onlyBlocked: true }) : null;
      if (aside?.kept) io.stdout.write(`its blocked build set aside (kept as ${aside.kept}); the next build starts from the latest base\n`);
      if (to === 'dropped') io.stdout.write(`dropped: ${ticket} (signed with ${signer.keyId}, seq ${seq})\n`);
      else io.stdout.write(`unparked: ${ticket} is ${to} again (${statusChoice}; signed with ${signer.keyId}, seq ${seq})${grant !== null ? `; ${grant} round${grant === 1 ? '' : 's'} granted` : ''}${to === 'ready-for-dev' ? `; next: mirai plan ${ticket}` : ''}\n`);
      return EXIT.OK;
    } finally {
      prompter.close();
    }
  },
};

// The park reasons a queue run gives a ticket refused for itself or stopped in a way MIRAI doesn't know.
const QUEUE_PARKS = Object.freeze(['refused', 'unknown']);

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

// The stop a queue park's note names (`<code>: <step> of <T>: …`, after the park's own sentence,
// src/loop/park.js), or null. F303: read anywhere in the note, not only at its start.
export function parkStep(store, ticket) {
  const note = readTicketStatus(store, ticket)?.status?.note ?? '';
  if (typeof note !== 'string') return null;
  const m = new RegExp(`(?:^|[.;]\\s+)([a-z][a-z0-9-]*): ([a-z][a-z0-9-]*) of ${ticket.replace(/[^A-Za-z0-9-]/g, '')}:`, 'i').exec(note);
  return m ? { code: m[1].toLowerCase(), step: m[2].toLowerCase() } : null;
}

// F292: the park's note names a stop of the plan step (`plan-<outcome>: plan of <T>: …`, the
// queue's parking note for drive's stop code).
export function planStepPark(store, ticket) {
  const s = parkStep(store, ticket);
  return s !== null && s.step === 'plan' && s.code.startsWith('plan-');
}

// F303: the steps after the hand-over, which run from in-review.
const AFTER_HANDOVER = Object.freeze(['review', 'e2e', 'qa', 'proofs', 'ship', 'land', 'rebase']);
// A queue park of a step after the hand-over, with the build handed over: its retry runs that step
// again. So does the park such a retry left before this rule (in-progress, a finished green hand-over
// read back as "build-handed-over"): the code was handed over, so review, QA and the proofs judge it.
function handedStepPark(store, ticket, parkReason) {
  let last = null;
  try {
    last = JSON.parse(readFileSync(buildRecordPath(store, ticket), 'utf8'));
  } catch {
    return false;
  }
  if (!FINISHED_BUILD.includes(last?.outcome)) return false;
  if (parkReason === 'needs-you') {
    const note = readTicketStatus(store, ticket)?.status?.note ?? '';
    return last.handover?.status === 'done' && typeof note === 'string' && /(?:^|[.;]\s+)build-handed-over: /.test(note);
  }
  if (!QUEUE_PARKS.includes(parkReason)) return false;
  const s = parkStep(store, ticket);
  return s !== null && AFTER_HANDOVER.includes(s.step);
}

// Where a retry takes a parked ticket (the keyed --retry and, unit 58i-14, the session's retry).
export function retryTarget(store, ticket, parkReason, { items = [], answered = [] } = {}) {
  if (PLAN_PARKS.includes(parkReason)) return 'ready-for-dev';
  // F292: the plan on file is one you rejected (no approval of its text since), or the park came
  // from the plan step: back to ready-for-dev for the plan, never in-progress, where the gate
  // would ask you to approve the very plan you sent back.
  if (planRejectedNow(store, ticket) || planStepPark(store, ticket)) return 'ready-for-dev';
  // Unit 58i (58i-4, 58i-5): a queue run parked it (refused or unknown) before its plan was written:
  // back to ready-for-dev, for its plan (no re-plan is counted). Other parks keep their targets.
  if (QUEUE_PARKS.includes(parkReason) && !existsSync(planPath(store, ticket))) return 'ready-for-dev';
  // Unit 50: a QA park of reviewed code (qa-blocked, the app down, Ivy's bad verdict): back to
  // in-review, where QA runs again; no round is used.
  if (qaParked(store, ticket, parkReason)) return 'in-review';
  // Unit 51: the same for a park of Ivy's E2E step at the handed code (no E2E level, the app down,
  // her bad result): back to in-review, where the step runs again.
  if (e2eParked(store, ticket, parkReason)) return 'in-review';
  // F303: a queue park after the hand-over (the ship step's unknown stop): back to in-review.
  if (handedStepPark(store, ticket, parkReason)) return 'in-review';
  return noneStand(items, answered) ? 'in-review' : 'in-progress';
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
