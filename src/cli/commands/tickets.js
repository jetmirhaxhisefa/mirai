import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { EXIT } from '../exit-codes.js';
import { UsageError } from '../errors.js';
import { progressPrinter } from '../progress.js';
import { requireTtyOrSession } from '../tty.js';
import { plain } from '../../status/text.js';
import { mintLaunchToken } from '../../agent/requests.js';
import { agentNamer, fullName } from '../../agent/names.js';
import { requireHooks } from '../../hooks/install.js';
import { documentLine } from '../../store/connectors/links.js';
import { unmergedLinks } from '../../store/connectors/publish.js';
import { openStore } from '../../store/home.js';
import { readJournal } from '../../store/journal.js';
import { VERIFY_AGENT } from '../../verify/gate.js';
import { readerInRun, readerStepLine, runReaderTest } from '../../write/reader.js';
import { choiceRows, decisionLines, decisionsBrief, readSitting, recordChoice, sittingState } from '../../tickets/sitting.js';
import { designChangePending, notesPending, readDoc, runTess, TESS_AGENT } from '../../tess/run.js';
import { epicAt, hasReading, settleEpic, treeSteps } from './epic-decisions.js';
import { createVerifyCommand } from './verify.js';
import { tessStateLines } from '../../tess/state.js';
import { projectOf, readTicketFolder } from '../../lint/lint.js';
import { readApprovedFile } from '../human-move.js';
import { ticketApprovalBlock } from '../../run/gate-block.js';

// mirai tickets <initiative> [--one] (unit 42; Jet's decisions 1–3 and his re-check answers Q1–Q3
// "A", 2026-11-24): the ticket planner cuts the initiative's approved PRD into an epic and its
// tickets (or, with --one, writes the one ticket its short interview asks for), in the background,
// and MIRAI renders the epic and runs the lint and Vera between her launches until the set is
// ready for your approval, or the rounds run out. It signs
// nothing, so it runs from your session too (/mirai tickets <initiative>, and /mirai ticket "<one
// line>" after its short interview). The output ends with her state, as `mirai show <initiative>`
// prints it, and each document's full path and link.

// The run's last line when it isn't done (a done run ends on its approval line). Unit 57 (57-59 (3),
// F190): a done lone ticket used to end on "look at why" too (the else hung off the set's block).
export function tessTail({ state, initiative, one = false }) {
  if (state === 'done') return null;
  return `next: look at why, then start her again: mirai tickets ${plain(initiative)}${one ? ' --one' : ''}`;
}

export function createTicketsCommand({ launch = null, verifyLaunch = null, readerLaunch = null } = {}) {
  return {
    name: 'tickets',
    summary: `Have ${fullName(TESS_AGENT)} cut an approved PRD into an epic and its tickets, write one ticket from its short interview, or fix a lone ticket from the verifier's findings`,
    usage: 'mirai tickets <initiative> [--one] | mirai tickets --decisions <initiative> | mirai tickets <initiative> --decide Q-n --pick <number|recommended> | mirai tickets fix <ticket> [--answer <text>]',
    positionals: { min: 1, max: 2 },
    options: {
      one: { type: 'boolean', description: 'one lone ticket from the folder\'s short interview (for: ticket), with no epic' },
      answer: { type: 'string', description: 'with fix: your answer to an open point in the ticket\'s Notes; she settles that point with it' },
      // Unit 58j: the set's open decisions, taken in your session; drafts until your approval signs them.
      decisions: { type: 'boolean', description: 'the set\'s open decisions and the brief for taking them in your session, one at a time' },
      decide: { type: 'string', description: 'with --pick: record your answer to one decision (Q-n), unsigned, for your approval to show and sign' },
      pick: { type: 'string', description: 'with --decide: the option\'s number, or recommended when you leave it to MIRAI' },
    },
    async run(args, io, { now = () => new Date() } = {}) {
      // Jet's answer 3 (2026-11-24): `mirai tickets fix <KEY>`, an existing lone ticket fixed from
      // the verifier's findings on it.
      const fix = args.positionals.length === 2 ? args.positionals[1] : null;
      if (args.positionals.length === 2 && args.positionals[0] !== 'fix') throw new UsageError(`mirai tickets takes one initiative, or fix and a ticket key`, 'mirai tickets <initiative> [--one], or mirai tickets fix <ticket>');
      if (fix && args.values.one) throw new UsageError('--one is for a ticket asked for by hand, not a fix', `mirai tickets fix ${fix}`);
      if (!fix && args.values.answer !== undefined) throw new UsageError('--answer goes with fix', 'mirai tickets fix <ticket> --answer "<your answer>"');
      const initiative = fix ?? args.positionals[0];
      const one = Boolean(args.values.one) || Boolean(fix);
      const { decisions, decide, pick } = args.values;
      if ((decide === undefined) !== (pick === undefined)) throw new UsageError('--decide Q-n and --pick go together');
      if (decisions || decide !== undefined) {
        if (one || (decisions && decide !== undefined)) throw new UsageError(`--${decisions ? 'decisions' : 'decide'} goes alone`);
        const e = epicAt({ cwd: io.cwd, env: io.env, initiative });
        if (!e) throw new UsageError(`${initiative} has no epic yet, so there is nothing to decide`, `mirai show ${initiative}`);
        if (decisions) io.stdout.write(decisionsBrief(e.at));
        else io.stdout.write(recordChoice({ ...e.at, question: decide, pick, ...treeSteps({ io, ...e, initiative }) }));
        return EXIT.OK;
      }
      requireTtyOrSession(io, `mirai tickets${fix ? ' fix' : ''}`, fix ? 'ticket fix' : 'tickets'); // the session's own name for it (F345)
      requireHooks({ store: openStore({ cwd: io.cwd, env: io.env }), env: io.env });
      // Unit 58j: every decision answered, and not written in or read yet: that is this run's work.
      const settle = async (e) => settleEpic({ ...e, io: { ...io, verifyCommand: io.verifyCommand ?? createVerifyCommand({ launch: verifyLaunch }) }, initiative, project: projectOf(e.config), base: e.conn.base, now, read: true, command: 'tickets' });
      const e = one ? null : epicAt({ cwd: io.cwd, env: io.env, initiative });
      const st = e ? sittingState(e.at) : null;
      if (st?.rec.items.length && !st.rec.back && !st.open.length && st.whole && (!st.rec.answered || !hasReading({ ...e, base: e.conn.base })) && !notesPending({ store: e.store, initiative, notes: existsSync(join(e.conn.dir(initiative), 'ticket-notes.md')) }) && !designChangePending({ store: e.store, initiative })) {
        const sat = await settle(e);
        io.stdout.write(`${decisionLines(choiceRows(sat))}ready for your signature\n`);
        return EXIT.OK;
      }
      const who = agentNamer();
      const abort = new AbortController();
      const hard = new AbortController();
      const onInt = () => (abort.signal.aborted ? hard.abort() : abort.abort());
      const SIGNALS = ['SIGINT', 'SIGTERM', 'SIGHUP'];
      for (const sig of SIGNALS) process.on(sig, onInt);
      let progress = null;
      try {
        progress = progressPrinter(io, io.progressTiming ?? {});
        const launchOptions = { who, signal: abort.signal, hardSignal: hard.signal, onProgress: progress.onProgress, onCheck: progress.onCheck, ...(io.claude ? { claude: io.claude } : {}), ...(io.redTeamStatus ? { status: io.redTeamStatus } : {}) };
        const say = (line) => {
          progress.stop();
          io.stdout.write(`${line}\n`);
        };
        const what = one ? 'the ticket' : 'the set';
        const onStep = (e) => {
          if (e.kind === 'launch') say(`${who(TESS_AGENT)}: ${e.step === 'notes' ? 'change' : e.step} ${what} (round ${e.round}): ${e.outcome === 'ok' ? 'handed over' : e.outcome}`);
          else if (e.kind === 'render') say(`epic render: ${e.problem ? plain(e.problem) : `${e.changed ? 'rendered' : 'already up to date'} from ${e.tickets} ticket${e.tickets === 1 ? '' : 's'}`}`);
          else if (e.kind === 'lint') say(`lint, ${what}: ${e.errors ? `${e.errors} problem${e.errors === 1 ? '' : 's'}` : 'clean'}${e.trace ? `; trace: ${e.trace === 'pass' ? 'every link there' : `${e.missing} missing link${e.missing === 1 ? '' : 's'}`}` : ''}`);
          else if (e.kind === 'grade') say(`${who(VERIFY_AGENT)}, small cases: ${e.small} of ${e.of} confirmed${e.small < e.of ? '; the rest are your decisions' : ''}${e.why ? ` (${plain(e.why)})` : ''}`);
          else if (e.kind === 'verify') say(`${who(VERIFY_AGENT)}, ${what}: round ${e.round}, ${e.must_fix} must-fix${e.reused ? ' (unchanged since that check)' : ''}`);
        };
        const r = await runTess({
          cwd: io.cwd, env: io.env, ...(fix ? { fix, ...(args.values.answer !== undefined ? { answer: args.values.answer } : {}) } : { initiative, one }), nextToken: () => mintLaunchToken(), launchOptions, onStep, now,
          ...(launch ? { launch } : {}), ...(verifyLaunch ? { verifyLaunch } : {}),
        });
        progress.stop();
        const s = r.subject;
        // Unit 58j: with no decision for you, MIRAI's own choices (F362) are written in, and the set is read here, once.
        if (r.state === 'done' && !one && (verifyLaunch || !launch)) {
          const e2 = epicAt({ cwd: io.cwd, env: io.env, initiative });
          const sat = e2 && sittingState(e2.at)?.open.length === 0 ? await settle(e2) : null;
          if (sat?.items.length) say(decisionLines(choiceRows(sat)).trimEnd());
        }
        // Unit 51f (F53): the set's approval needs the reader test of the epic's summary, so it runs
        // here, not as a refusal at your approval. (With a stand-in launcher it needs its own.)
        if (r.state === 'done' && !one && (readerLaunch || !launch)) {
          const epic = readDoc(s, 'epic');
          try {
            if (epic) await readerInRun({ cwd: io.cwd, env: io.env, now, reader: runReaderTest, readerLaunch, readerClaude: io.claude, rounds: { reader: 0 }, onStep: (e) => say(readerStepLine(e, 'the epic')) }, { config: s.config, def: s.registry.documentTypes.epic, value: epic.value, file: epic.abs });
          } catch (err) {
            say(`reader test, the epic: not run (${plain(String(err.message)).slice(0, 200)})`);
          }
        }
        const out = [...(s.notBuilt ? [`inputs: ${s.notBuilt}`] : []), ...tessStateLines(readJournal(s.store).events, initiative, { who })];
        if (r.commits.length) out.push(`committed on your branch: ${r.commits.map((c) => c.slice(0, 12)).join(', ')} (MIRAI's commit${r.commits.length === 1 ? '' : 's'}, you as author)`);
        const line = (abs, bytes) => documentLine({ store: s.store, config: s.config, conn: s.conn, abs, rel: s.conn.relOf(abs) ?? abs, bytes });
        const interview = fix ? s.interview : readDoc(s, 'interview');
        if (interview) out.push(line(interview.abs, interview.bytes));
        let approve = null;
        if (one) {
          if (r.ticket) {
            const bytes = readApprovedFile(s.conn.base, s.conn.base, r.ticket).bytes;
            out.push(line(r.ticket, bytes));
            approve = `mirai approve ${plain(r.ticket.split('/').at(-1).replace(/\.md$/, ''))} --file ${plain(s.conn.relOf(r.ticket) ?? r.ticket)}`;
          }
        } else {
          const epic = readDoc(s, 'epic');
          if (epic) {
            out.push(line(epic.abs, epic.bytes));
            approve = `mirai approve ${plain(String(epic.value.id ?? '<epic-id>'))} --file ${plain(epic.shown)}`;
          }
          let tickets = [];
          try {
            tickets = readTicketFolder(s.dir, { root: s.conn.base }).all;
          } catch {
            tickets = [];
          }
          for (const t of tickets) {
            const abs = `${s.dir}/${t.path}`;
            try {
              out.push(line(abs, readApprovedFile(s.conn.base, s.conn.base, abs).bytes));
            } catch {
              // unreadable: the lint said so
            }
          }
        }
        const toDecide = r.state === 'done' && !one && [readSitting(s.store, initiative)].some((l) => l?.items.length && !l.answered);
        // The set's ends with the "Next:" line (src/cli/next.js).
        if (r.state === 'done' && one) out.push(`next: read it, then approve it on its own: ${approve ?? 'mirai approve <id> --file <path>'}`);
        // F368: other initiatives its documents link to, whose merge the approval waits for.
        if (r.state === 'done' && !one) {
          const waits = unmergedLinks({ store: s.store, config: s.config, conn: s.conn, registry: s.registry, project: projectOf(s.config), folder: s.rel }).flatMap((x) => x.errors.map((p) => p.waits)).filter(Boolean);
          for (const i of new Set(waits)) out.push(`before you approve: merge the documents of ${plain(i)} (/mirai docs merge ${plain(i)})`);
        }
        // Unit 55 (55-27, F95): the set's approval gets the same block as every gate.
        if (r.state === 'done' && !one && !toDecide) {
          try {
            let all = [];
            try {
              all = readTicketFolder(s.dir, { root: s.conn.base }).all;
            } catch {
              all = [];
            }
            const epic = readDoc(s, 'epic');
            const keys = new Set(all.map((t) => t.value?.epic).filter((k) => typeof k === 'string'));
            if (epic?.value?.id) keys.add(String(epic.value.id));
            const epics = [...keys].map((k) => ({ key: k, path: epic && String(epic.value?.id) === k ? epic.abs : null, branches: epic && String(epic.value?.id) === k && epic.value?.branches === 'direct' ? 'direct' : 'epic' }));
            const tickets = all.filter((t) => typeof t.value?.id === 'string').map((t) => ({ key: t.value.id, epic: t.value.epic ?? null, after: Array.isArray(t.value.after) ? t.value.after : [] }));
            out.push('', ...ticketApprovalBlock({ initiative, tickets, epics, folder: s.dir, checkout: s.store.checkout, approve }).map((l) => plain(l)));
          } catch {
            // the next line above says what to do
          }
        }
        const tail = tessTail({ state: r.state, initiative, one });
        if (tail) out.push(tail);
        io.stdout.write(`${out.join('\n')}\n`);
        return r.state === 'done' ? EXIT.OK : EXIT.FAILURE;
      } finally {
        progress?.stop();
        for (const sig of SIGNALS) process.removeListener(sig, onInt);
      }
    },
  };
}

export default createTicketsCommand();
