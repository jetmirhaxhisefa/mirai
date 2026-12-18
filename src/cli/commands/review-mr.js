import { EXIT } from '../exit-codes.js';
import { checkTicketArg, confirmByTyping } from '../human-move.js';
import { createPrompter } from '../tty.js';
import { UsageError } from '../errors.js';
import { isNeverBlocking } from '../../findings/findings.js';
import { packetData, packetText, scopedLine } from '../../review/packet.js';
import { IDLE_MINUTES, logMarks, logReviewTime, reviewClock } from '../../review/review-time.js';
import { mergeDecided, mergeEpicDecided } from './merge.js';
import { epicMergeChecks, epicPacketText, isEpicKey } from '../../epic/merge.js';
import { landedInfo } from '../../epic/mr.js';
import { checkEpicTip } from '../../epic/tipcheck.js';
import { registeredEpics } from '../../epic/flow.js';
import { appendEvent, readJournal, ticketFacts } from '../../store/journal.js';
import { sendBackDecided } from './send-back.js';
import { decisionSigner } from '../../sign/signer.js';
import { hostWords, projectWords, shortRef, wordsOfHost } from '../../ship/words.js';
import { plain } from '../../status/text.js';
import { openStore } from '../../store/home.js';
import { snapshot, trustedConfig } from '../../trust/snapshot.js';
import { mergeOwnMr, ownMrChecks } from '../../review/own-mr.js';
import { mergeGateBlock, ownMrGateBlock } from '../../run/gate-block.js';
import { protectionRules } from '../../trust/protected.js';
import { trustedRegistry } from '../../trust/snapshot.js';
import { matches } from '../../util/glob.js';
import { isJudged } from '../../judge/marks.js';
import { touch } from '../../judge/time.js';
import { logVerdicts, unjudgedBlocking, verdictLine } from '../../judge/verdicts.js';

// Unit 55 (55-28): the merge block's facts from the packet, in words.
export function proofsWords(d) {
  if (!d?.proofs) return null;
  if (d.proofs.outcome === 'pass') return `valid at its head ${String(d.head ?? '').slice(0, 7)}`;
  return `${d.proofs.outcome}${d.proofs.why ? ` (${d.proofs.why})` : ''}`;
}
export function verifyWords(v) {
  if (!v) return null;
  return `on the host ${v.host}${v.host_rule ? ` (${v.host_rule})` : ''}, here ${v.local}${v.finding ? ` (${v.finding})` : ''}`;
}
// The protected paths among `paths` (the trust root's rules), or null when they can't be read.
export function protectedAmong(io, paths) {
  try {
    const trust = snapshot({ cwd: io.cwd, env: io.env });
    const { rules } = protectionRules(trustedRegistry(trust), trustedConfig(trust));
    return paths.filter((p) => rules.some((r) => r.paths.some((g) => matches(g, p))));
  } catch {
    return null;
  }
}
const integrationOf = (io, fallback) => {
  try {
    return trustedConfig(snapshot({ cwd: io.cwd, env: io.env })).git?.integration_branch ?? fallback;
  } catch {
    return fallback;
  }
};

// mirai review-mr <ticket> [--diff] [--json] (unit 29d; D-34's update): the ticket's MR on one
// screen (files against the plan's Code map, tests against the baseline, Rex's review and its depth,
// the proofs at the head, CI, whether the host can merge it, the diff). In a real terminal it ends
// with your decision: merge (as mirai merge), send back (as mirai send-back, unit 46), or later. From your session
// (/mirai review-mr) it only shows, and names the terminal command.
//
// Unit 48, in your terminal: Rex's unnecessary-code and test-scope findings (never blocking) come
// first, each marked with one key: a (agree), d (disagree), s (skip), q (quit the screen). When you
// agreed with any, MIRAI offers to send them back (46's send back, as your findings, each keeping
// Rex's id and kind); otherwise your marks are signed and the usual decision follows. The screen is
// timed from opening to your decision or q: a gap over [review] idle_minutes between keys is idle
// and left out; one `review_time` line per session (src/review/review-time.js).
export default {
  name: 'review-mr',
  summary: `Review a ticket's ${hostWords(null).long} here, then merge it, send it back or leave it (in your terminal)`,
  usage: 'mirai review-mr <ticket> [--diff] [--json] | mirai review-mr --key|--update|--ci <mr>',
  positionals: { min: 1, max: 1 },
  options: {
    diff: { type: 'boolean', description: 'the whole diff of the code, after the packet' },
    json: { type: 'boolean', description: 'the packet as JSON, for scripts (no decision)' },
    key: { type: 'boolean', description: 'unit 54: a key change (mirai key publish or revoke), by its number' },
    update: { type: 'boolean', description: 'unit 54: a MIRAI update (mirai init --refresh), by its number' },
    ci: { type: 'boolean', description: 'unit 54: the CI setup (mirai ci setup), by its number' },
  },
  async run(args, io) {
    const now = io.now ?? (() => new Date());
    const opened = now();
    const [ticket] = args.positionals;
    const own = ['key', 'update', 'ci'].filter((k) => args.values[k]);
    if (own.length > 1) throw new UsageError('give one of --key, --update, --ci', 'see: mirai review-mr --help');
    if (own.length) return ownMr(own[0], ticket, io);
    checkTicketArg(ticket);
    // Unit 53 (53-30): an epic's packet: a sync first when the integration branch moved, the chain,
    // each ticket, the ones you haven't reviewed; [m]erge in your terminal.
    if (isEpicKey(openStore({ cwd: io.cwd, env: io.env }), ticket)) {
      let c = epicMergeChecks({ cwd: io.cwd, env: io.env, epic: ticket, sync: true, ...(io.hostOf ? { hostOf: io.hostOf } : {}), ...(io.ciGate ? { gate: io.ciGate } : {}) });
      // 53-23: a tip no ticket's checks ran on (a sync after the last land): the checks, once, now.
      if (c.problems.some((p) => p.code === 'tip-unchecked') && !args.values.json) {
        io.stdout.write(`${c.branch}'s tip ${c.tip.slice(0, 7)} is a sync no ticket's checks ran on: running the checks on it once\n`);
        const t = await checkEpicTip({ cwd: io.cwd, env: io.env, epic: ticket, branch: c.branch, tip: c.tip, ...(io.runTest ? { run: io.runTest } : {}) });
        io.stdout.write(`the checks on ${c.tip.slice(0, 7)}: ${t.verdict}${t.why ? ` (${plain(String(t.why)).slice(0, 300)})` : ''}\n\n`);
        c = epicMergeChecks({ cwd: io.cwd, env: io.env, epic: ticket, ...(io.hostOf ? { hostOf: io.hostOf } : {}) });
      }
      io.stdout.write(epicPacketText(c));
      // Unit 55 (55-28): the merge block, when nothing refuses the merge.
      if (!c.problems.length) io.stdout.write(`\n${mergeGateBlock({ kind: 'epic', short: wordsOfHost(c.host).short, key: ticket, mr: c.mr?.url ? { url: c.mr.url } : null, integration: c.trust.branch, checkout: c.store.checkout, unreviewed: c.unreviewed, unread: c.unread ?? [], autoApprovals: c.autoApprovals ?? [], testsReplaced: c.testsReplaced ?? [] }).map((l) => plain(l)).join('\n')}\n`);
      const terminal = io.stdin?.isTTY === true && io.stdout?.isTTY === true;
      if (!terminal || c.problems.length) {
        if (!c.problems.length) io.stdout.write(`\nto merge it, in your terminal: mirai merge ${ticket}\n`);
        return c.problems.length ? EXIT.BLOCKED : EXIT.OK;
      }
      // Unit 56 (56-12, C5): the epic packet is timed as 48 times a ticket's: one review_time line
      // for the epic when it closes (before the merge runs, so it comes before mr_merged). From the
      // packet on screen: a sync or the tip's checks before it are MIRAI's time, not yours (mine).
      const timed = packetClock(io, { now, opened: now(), ticket, mr: c.mr?.number ?? null, head: c.tip });
      const prompter = createPrompter(io);
      try {
        const key = timed.answered(await prompter.ask('[m]erge  [l]ater: '));
        if (key !== 'm') {
          timed.end('later');
          return EXIT.OK;
        }
        timed.end('merge');
        return await mergeEpicDecided(ticket, io, { checks: c, prompter, now });
      } catch (err) {
        timed.end('quit');
        throw err;
      } finally {
        prompter.close();
      }
    }
    const d = packetData({ cwd: io.cwd, env: io.env, ticket, ...(io.hostOf ? { hostOf: io.hostOf } : {}) });
    const words = d.words ?? projectWords({ cwd: io.cwd, env: io.env, store: openStore({ cwd: io.cwd, env: io.env }) });
    if (!d.mr) throw Object.assign(new UsageError(`${ticket} has no ${words.long} yet`, `mirai run ${ticket}`), { code: 'no-mr' });
    if (args.values.json) {
      const { diff, ...rest } = d;
      io.stdout.write(`${JSON.stringify({ ...rest, diff: diff ? { ...diff, patch: args.values.diff ? diff.patch : undefined } : null }, null, 2)}\n`);
      return EXIT.OK;
    }
    io.stdout.write(packetText(d, { diff: Boolean(args.values.diff), words }));
    // Unit 53 (53-26): a ticket MIRAI landed in its epic branch: the land, then ok / send back / later.
    const store0 = openStore({ cwd: io.cwd, env: io.env });
    const landed = landedInfo(readJournal(store0).events, ticket);
    if (landed && ticketFacts(readJournal(store0).events, ticket).mergedInto === 'epic') {
      const at = new Date(landed.ts);
      const hhmm = `${String(at.getHours()).padStart(2, '0')}:${String(at.getMinutes()).padStart(2, '0')}`;
      const branch = registeredEpics(store0).get(landed.epic)?.branch ?? landed.epic;
      io.stdout.write(`\nlanded in ${branch} by MIRAI at ${hhmm} (machine key ${landed.keyId ?? '?'})${landed.mergeSha ? `, merge ${landed.mergeSha.slice(0, 7)}` : ''}\n`);
      if (io.stdin?.isTTY !== true || io.stdout?.isTTY !== true) {
        io.stdout.write(`\nin your terminal: mirai review-mr ${ticket}, then o (ok) or s (send back as a fix round)\n`);
        return EXIT.OK;
      }
      // Unit 56 (56-12, C5): the landed ticket's review is timed too (its ok is the decision on a
      // merge MIRAI made: logged as `merge`, mine); answered_after_s stays, as the upper bound.
      const timed = packetClock(io, { now, opened, ticket, mr: landed.mr ?? null, head: landed.head });
      const prompter = createPrompter(io);
      try {
        const key = timed.answered(await prompter.ask('[o]k  [s]end back  [l]ater: '));
        timed.end(key === 'o' ? 'merge' : key === 's' ? 'send-back' : 'later');
        if (key === 'o') {
          const signer = await decisionSigner(io, store0, { prompter, ticket, confirm: confirmByTyping });
          appendEvent(store0, { type: 'ticket_reviewed', by: 'human', ticket, head: landed.head, ...(landed.mr ? { mr: landed.mr } : {}), answered_after_s: Math.max(0, Math.round((now().getTime() - opened.getTime()) / 100) / 10) }, { signer });
          io.stdout.write(`${ticket}: reviewed (your signed ok)\n`);
          return EXIT.OK;
        }
        if (key === 's') return await sendBackDecided(ticket, io, { prompter });
        return EXIT.OK;
      } catch (err) {
        timed.end('quit');
        throw err;
      } finally {
        prompter.close();
      }
    }
    const open = (d.host?.state ?? d.mr.state) === 'open';
    const terminal = io.stdin?.isTTY === true && io.stdout?.isTTY === true;
    if (!open) return EXIT.OK;
    // Unit 55 (55-28): the merge block (the facts from the packet above).
    io.stdout.write(`\n${mergeGateBlock({ kind: 'direct', short: words.short, key: ticket, mr: { ref: d.mr.number ? words.ref(d.mr.number) : null, url: d.mr.url ?? null }, integration: integrationOf(io, store0.branch), checkout: store0.checkout, proofs: proofsWords(d), verify: verifyWords(d.verify), unread: d.review?.unread ?? [], autoApprovals: (d.auto_approvals ?? []).map((a) => ({ ticket: a.ticket })), testsReplaced: (d.tests_replaced ?? []).map((t) => ({ ticket, files: t.files, reason: t.reason })), protectedPaths: protectedAmong(io, (d.files ?? []).map((f) => f.path)) }).map((l) => plain(l)).join('\n')}\n`);
    if (!terminal) {
      io.stdout.write(`\nto merge it, in your terminal: mirai merge ${ticket}   (or mirai review-mr ${ticket} there, and answer m; to send it back: mirai send-back ${ticket})\n`);
      return EXIT.OK;
    }
    return await decide(ticket, d, io, { now, opened });
  },
};

// Unit 54 (54-54 (1)): MIRAI's own MRs. The packet anywhere; the merge in your terminal: each added
// key's fingerprint compared (y/n), then the MR number typed.
async function ownMr(kind, arg, io) {
  if (!/^[1-9][0-9]{0,8}$/.test(String(arg))) throw new UsageError(`--${kind} takes a number`, `mirai review-mr --${kind} <number>`);
  const number = Number(arg);
  const c = ownMrChecks({ cwd: io.cwd, env: io.env, number, kind, ...(io.hostOf ? { hostOf: io.hostOf } : {}) });
  io.stdout.write(`${kind} ${shortRef(wordsOfHost(c.host), number)} at ${c.head.slice(0, 7)} into ${c.integration}\n${c.lines.map((l) => `  ${plain(l)}`).join('\n')}\n`);
  // Unit 55 (55-28): the own-MR block.
  io.stdout.write(`\n${ownMrGateBlock({ kind, short: wordsOfHost(c.host).short, number, ref: shortRef(wordsOfHost(c.host), number), integration: c.integration, checkout: c.store.checkout, keys: c.keys, verify: c.decision?.line ?? null }).map((l) => plain(l)).join('\n')}\n`);
  const terminal = io.stdin?.isTTY === true && io.stdout?.isTTY === true;
  if (!terminal) {
    io.stdout.write(`\nto merge it, in your terminal: mirai review-mr --${kind} ${number}\n`);
    return EXIT.OK;
  }
  const prompter = createPrompter(io);
  try {
    for (const k of c.keys) {
      io.stdout.write(`compare this with ${plain(k.label)} by another channel (they run mirai key show): ${k.fingerprint}\n`);
      const yes = (await prompter.ask(`does ${plain(k.label)}'s fingerprint match? [y/n]: `)).trim().toLowerCase();
      if (yes !== 'y') {
        io.stdout.write('not merged: a fingerprint didn\'t match (or wasn\'t compared)\n');
        return EXIT.FAILURE;
      }
    }
    await confirmByTyping(prompter, String(number));
  } finally {
    prompter.close();
  }
  const r = mergeOwnMr(c);
  io.stdout.write(`merged: ${kind} ${shortRef(wordsOfHost(c.host), number)} as ${r.mergeSha.slice(0, 7)}; pull ${c.integration}\n`);
  return EXIT.OK;
}

function idleMinutesOf(io) {
  try {
    return trustedConfig(snapshot({ cwd: io.cwd, env: io.env })).review?.idle_minutes ?? IDLE_MINUTES;
  } catch {
    return IDLE_MINUTES;
  }
}

// Unit 56 (56-12, C5): unit 48's clock for 53's two line-answered screens (the epic packet, a
// landed ticket): each answer is a key (as readKey counts one line per key without a raw
// terminal); `end(ended)` writes the session's review_time line once, never at the decision's cost.
function packetClock(io, { now, opened, ticket, mr, head }) {
  const idleMinutes = idleMinutesOf(io);
  const clock = reviewClock({ now, idleMinutes, start: opened });
  let logged = false;
  return {
    answered(answer) {
      clock.key();
      return String(answer ?? '').trim().toLowerCase();
    },
    end(ended) {
      if (logged || !head) return;
      logged = true;
      try {
        logReviewTime(openStore({ cwd: io.cwd, env: io.env }), { ticket, mr: Number.isInteger(mr) ? mr : null, head, time: clock.stop(), idleMinutes, ended });
      } catch (err) {
        io.stdout.write(`note: the review time couldn't be logged (${plain(String(err.message ?? err)).slice(0, 200)})\n`);
      }
    },
  };
}

// The terminal's part: the marks, the offer, your decision. The session's time is logged at the
// decision, before it runs: a merge ends the session, and its mr_merged line comes after this one.
async function decide(ticket, d, io, { now, opened }) {
  const store = openStore({ cwd: io.cwd, env: io.env });
  const idleMinutes = idleMinutesOf(io);
  const clock = reviewClock({ now, idleMinutes, start: opened });
  let logged = false;
  const end = (ended) => {
    if (logged || !d.head) return;
    logged = true;
    logReviewTime(store, { ticket, mr: d.mr?.number ?? null, head: d.head, time: clock.stop(), idleMinutes, ended });
  };
  // Unit 56d (56d-2): on a judged ticket each key is a touch for MIRAI's estimate.
  const judged = isJudged(readJournal(store).events, ticket);
  if (judged) {
    const key0 = clock.key;
    clock.key = () => {
      key0();
      try {
        touch(store, { tickets: [ticket], command: 'review-mr', at: 'key', now: now() });
      } catch {
        // a lost touch only lowers the estimate
      }
    };
  }
  const p = createPrompter(io);
  const marks = [];
  const verdicts = [];
  let marksSigned = false;
  const kept = (signer, sentBack) => {
    logMarks(store, signer, ticket, marks.map(({ f: _f, ...m }) => ({ ...m, sent_back: sentBack(m) })));
    // Unit 56d (56d-3): your verdicts are signed with the same confirmation as your marks.
    logVerdicts(store, signer, ticket, verdicts);
    marksSigned = true;
  };
  // Jet's K-1: your marks are signed with the decision's own confirmation (the merge's, or the
  // send-back's signed move). Later and q sign nothing else, so they ask for one confirmation for
  // the marks alone; so does a decision abandoned before its signature (K-2). Refused: lost, said.
  const signMarksAlone = async () => {
    if (marksSigned || (!marks.length && !verdicts.length)) return;
    const n = marks.length + verdicts.length;
    io.stdout.write(`\nyour ${n} mark${n === 1 ? '' : 's'} on the reviewer's findings, signed with your key:\n`);
    try {
      kept(await decisionSigner(io, store, { prompter: p, ticket, confirm: confirmByTyping }), () => false);
    } catch (err) {
      io.stdout.write(`note: your marks weren't kept (${plain(String(err.message ?? err)).slice(0, 200)})\n`);
    }
  };
  const later = () => io.stdout.write('left as it is: decide later with mirai review-mr, mirai merge or mirai send-back\n');
  try {
    // Unit 48: the unnecessary-code and test-scope findings not marked yet, one key each.
    const scoped = (d.review?.followups ?? []).filter((f) => isNeverBlocking(f.category) && !f.mark && f.fingerprint && f.kind);
    if (scoped.length) {
      io.stdout.write('\nmark each of the reviewer\'s findings on unnecessary code and test scope: [a]gree  [d]isagree  [s]kip  ([q]uit)\n');
      for (const f of scoped) {
        const k = await p.key(`  ${scopedLine(f)}  `, ['a', 'd', 's', 'q'], { onKey: () => clock.key() });
        if (k === 'q') {
          end('quit');
          await signMarksAlone();
          later();
          return EXIT.OK;
        }
        if (k === 'a' || k === 'd') marks.push({ finding: f.id, fingerprint: f.fingerprint, category: f.category, kind: f.kind, mark: k === 'a' ? 'agree' : 'disagree', review: d.review.n, round: d.review.round ?? d.review.n, f });
      }
    }
    // Unit 56d (56d-3): a judged ticket: every blocking finding of every round, real or false, with
    // no default (only r or f is taken; Ctrl-C stops).
    const blocking = judged ? unjudgedBlocking(store, ticket, readJournal(store).events) : [];
    if (blocking.length) {
      io.stdout.write(`\na judged ticket: mark each of the reviewer's ${blocking.length} blocking finding${blocking.length === 1 ? '' : 's'} (every round): [r]eal  [f]alse\n`);
      for (const f of blocking) {
        const k = await p.key(`  ${verdictLine(f)}  `, ['r', 'f'], { onKey: () => clock.key() });
        verdicts.push({ ...f, verdict: k === 'r' ? 'real' : 'false' });
      }
    }
    const agreed = marks.filter((m) => m.mark === 'agree');
    if (agreed.length) {
      const y = await p.key(`send back with the ${agreed.length} you agreed with? [y/N] `, ['y', 'n', '', '\r', '\n'], { onKey: () => clock.key() });
      if (y === 'y') {
        end('send-back');
        const reviewer = agreed.map(({ f }) => ({ source: 'reviewer', id: f.id, kind: f.kind, category: f.category, ...(f.file ? { file: f.file } : {}), ...(f.line ? { line: f.line } : {}), claim: f.claim }));
        try {
          // Your marks, signed with the send-back's key once it's made: the agreed ones sent back.
          return await sendBackDecided(ticket, io, { prompter: p, reviewer, afterMove: (_moved, signer) => kept(signer, (m) => m.mark === 'agree') });
        } finally {
          if (!marksSigned) io.stdout.write('note: no send-back was made\n');
          await signMarksAlone();
        }
      }
    }
    // Jet's K-3: the decision is one key too (one line per key without a raw terminal).
    const a = await p.key('\nDecide: [m]erge  [s]end back  [l]ater  [q]uit ', ['m', 's', 'l', 'q'], { onKey: () => clock.key() });
    if (a === 'm') {
      end('merge');
      try {
        return await mergeDecided(ticket, io, { prompter: p, onSigner: (signer) => kept(signer, () => false) });
      } finally {
        await signMarksAlone();
      }
    }
    // Unit 46: send back, the same screen as mirai send-back.
    if (a === 's') {
      end('send-back');
      try {
        return await sendBackDecided(ticket, io, { prompter: p, afterMove: (_moved, signer) => kept(signer, () => false) });
      } finally {
        await signMarksAlone();
      }
    }
    end(a === 'q' ? 'quit' : 'later');
    await signMarksAlone();
    later();
    return EXIT.OK;
  } catch (err) {
    // Stopped before a decision (Ctrl-C, the input closed, a confirmation not typed): a quit.
    try {
      end('quit');
    } catch (e) {
      io.stdout.write(`note: the review time couldn't be logged (${plain(String(e.message ?? e)).slice(0, 200)})\n`);
    }
    throw err;
  } finally {
    p.close();
  }
}
