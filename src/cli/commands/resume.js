import { setAsideCommand } from '../../store/run.js';
import { EXIT } from '../exit-codes.js';
import { MiraiError } from '../errors.js';
import { progressPrinter } from '../progress.js';
import { viaOf } from '../tty.js';
import { plain } from '../../status/text.js';
import { driveTicket } from '../../run/drive.js';
import { requireHooks } from '../../hooks/install.js';
import { decisionSigner } from '../../sign/signer.js';
import { createPrompter } from '../tty.js';
import { runLockHolder } from '../../store/global.js';
import { openStore } from '../../store/home.js';
import { giveUpRun, readHeartbeat, readRunState, resumeRun, writeRunState } from '../../store/run.js';
import { readTicketStatus } from '../../store/tickets.js';
import { eventPrinter, finishRun, runQueueCommand, sayCaughtUp, withSignals } from './run.js';
import { agentNamer } from '../../agent/names.js';
import { lastRunEnd, unknownTicketError } from '../../run/drive.js';
import { latestWeekly } from '../../loop/ledger.js';
import { writeGrant } from '../../loop/over-reserve.js';
import { withSeq } from '../../store/journal.js';

// Unit 51o (F127): going past the usage reserve is a yes in your Claude Code session, never a
// terminal command or a script; in a terminal you change the setting yourself.
export const OVER_RESERVE_REFUSED = 'going past the reserve is a yes in your Claude Code session; here, change usage.reserve in ~/.config/mirai/config.toml';

// mirai resume [--abandon] (unit 28, decision 6; design/01 §14): your last run, continued. It says
// what was in progress, what's parked and what waits for you; a crashed run is taken over; then
// the same ticket goes on from where it is. Round counters and budgets are never reset. Your move
// (stopped → running) is signed from your terminal; from your session, the store confirms the
// request (21f). `--abandon` gives the run up, so `mirai run` of another ticket can start.

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};

export default {
  name: 'resume',
  summary: 'Continue your last run from where it stopped (or give it up: --abandon)',
  usage: 'mirai resume [--abandon | --over-reserve]',
  positionals: { min: 0, max: 0 },
  options: {
    abandon: { type: 'boolean', description: 'give the stopped run up: nothing runs, and mirai run of another ticket may start' },
    'over-reserve': { type: 'boolean', description: 'from your Claude Code session only, after your yes: the ticket goes past the usage reserve' },
  },
  async run(args, io) {
    const overReserve = args.values['over-reserve'] === true;
    let via;
    if (overReserve) {
      if (args.values.abandon) throw Object.assign(new MiraiError('--over-reserve and --abandon don\'t go together', EXIT.USAGE), { code: 'usage' });
      try {
        via = viaOf(io, 'mirai resume', 'resume');
      } catch {
        via = null;
      }
      if (via !== 'session') throw Object.assign(new MiraiError(OVER_RESERVE_REFUSED, EXIT.NEEDS_HUMAN), { code: 'over-reserve-not-session', hint: 'change usage.reserve in ~/.config/mirai/config.toml, then: mirai resume' });
    } else via = viaOf(io, 'mirai resume', 'resume');
    const store = openStore({ cwd: io.cwd, env: io.env });
    let s = readRunState(store);
    if (!s) throw Object.assign(new MiraiError('there\'s no run to resume', EXIT.BLOCKED), { code: 'no-run', hint: 'start one: mirai run <ticket>' });
    // Unit 56c (56c-11, F176): a run set aside by a later one is continued by `mirai run <its ticket>`.
    const aside = s.set_aside ? `; ${s.set_aside.ticket ?? 'a ticket'}'s run (${s.set_aside.run_id}) was set aside and still waits: ${setAsideCommand(s.set_aside)} continues it` : '';
    if (s.state === 'finished') throw Object.assign(new MiraiError(`the last run (${s.run_id}) finished; there's nothing to resume${aside}`, EXIT.BLOCKED), { code: 'finished', hint: s.set_aside ? setAsideCommand(s.set_aside) : 'start one: mirai run <ticket>' });
    if (s.abandoned) throw Object.assign(new MiraiError(`the last run (${s.run_id}) was given up`, EXIT.BLOCKED), { code: 'abandoned', hint: 'start one: mirai run <ticket>' });

    // A live run is never taken over: its lock holder is still there.
    const holder = runLockHolder(io.env);
    if (holder && holder.run_id === s.run_id && alive(holder.pid) && holder.pid !== process.pid) throw Object.assign(new MiraiError(`run ${s.run_id} is still going (pid ${holder.pid})`, EXIT.BLOCKED), { code: 'run-active', hint: 'mirai status shows it; mirai stop stops it' });
    // A paused or waiting run whose process is gone (a restart while it waited) is stopped first.
    if (['paused', 'waiting'].includes(s.state)) s = writeRunState(store, 'stopped', { ticket: s.ticket });
    if (!args.values.abandon) sayCaughtUp(io, store);
    // Unit 55 (55-8): a stopped queue run continues the same queue (its names or --all), re-picking
    // from the start of the list, with the breaker at 0.
    if (s.queue && !overReserve && !args.values.abandon) {
      if (s.state === 'running') s = writeRunState(store, 'stopped', s.ticket ? { ticket: s.ticket } : {});
      io.stdout.write(`last run: ${s.run_id}, ${s.state} (a queue: mirai run ${s.queue.all ? '--all' : s.queue.names.join(' ')})\n`);
      let qsigner = null;
      if (via === 'terminal') {
        const p = createPrompter(io);
        try {
          qsigner = await decisionSigner(io, store, { prompter: p, ticket: s.ticket ?? 'the queue', confirm: async () => {} });
        } finally {
          p.close();
        }
      }
      const qrequest = via === 'session' ? io.env.MIRAI_SESSION_REQUEST : null;
      requireHooks({ store, env: io.env });
      const move = (st) => resumeRun(st, { runId: s.run_id, via, request: qrequest, signer: qsigner });
      return await runQueueCommand(io, { names: s.queue.names ?? [], all: s.queue.all === true, via, store, resume: { runId: s.run_id, move }, queue: s.queue });
    }
    const ticket = s.ticket;
    if (!ticket) throw Object.assign(new MiraiError(`run ${s.run_id} has no ticket on record`, EXIT.BLOCKED), { code: 'no-ticket', hint: 'start one: mirai run <ticket>' });
    // What's where, before anything moves.
    const t = readTicketStatus(store, ticket)?.status ?? null;
    // Unit 52 (F131): a run whose ticket MIRAI has no status for is never resumed: it's given up
    // (nothing else moves) and the key is refused, before any lock or signature.
    if (!t && !args.values.abandon) {
      if (s.state === 'stopped') giveUpRun(store, s.run_id);
      const e = unknownTicketError(store, ticket);
      throw Object.assign(e, { hint: `${e.hint}; run ${s.run_id} was given up: start one with mirai run <ticket>` });
    }
    const beat = readHeartbeat(store);
    io.stdout.write(`last run: ${s.run_id}, ${s.state}${s.state === 'running' ? ' (its process is gone: it crashed)' : ''}\n`);
    io.stdout.write(`  in progress: ${ticket}${s.step ? `, ${s.step}` : ''}${beat?.progress ? ` (last: ${plain(beat.progress)})` : ''}\n`);
    io.stdout.write(`  ${ticket} is ${t?.state ?? 'unknown'}${t?.state === 'blocked' ? `, parked: ${plain(t.park_reason ?? '')}${t.note ? `: ${plain(t.note)}` : ''}` : ''}\n`);
    // Unit 29b: your resume is a decision: your passphrase from the terminal (none for a plain key).
    let signer = null;
    if (via === 'terminal') {
      const p = createPrompter(io);
      try {
        signer = await decisionSigner(io, store, { prompter: p, ticket, confirm: async () => {} });
      } finally {
        p.close();
      }
    }
    const request = via === 'session' ? io.env.MIRAI_SESSION_REQUEST : null;
    if (overReserve) {
      const end = lastRunEnd(store, s.run_id);
      if (end?.stop_code !== 'usage-reserve') throw Object.assign(new MiraiError(`nothing stopped on the reserve: run ${s.run_id} didn't stop on usage.reserve`, EXIT.BLOCKED), { code: 'not-reserve-stop', hint: 'mirai resume' });
      const n = end.usage ?? {};
      const numbers = { used: n.used, left: Number.isFinite(n.used) ? 100 - n.used : undefined, reserve: n.reserve, next: n.next, night: n.night, week: n.week, night_max: n.night_max, week_max: n.week_max };
      const known = Object.fromEntries(Object.entries(numbers).filter(([, v]) => Number.isFinite(v)));
      writeGrant(store, ticket, { numbers: known, request, resetsAt: latestWeekly(io.env)?.resets_at ?? null, now: io.now ? io.now() : new Date() });
      withSeq(store, ({ take, runLine }) => runLine(s.run_id, take(), { item: ticket, event: 'over_reserve', ticket, ...known, request }));
      io.stdout.write(`going past the reserve for ${ticket} (${known.left ?? '?'}% left, reserve ${known.reserve ?? '?'}%): your yes in the session (request ${request}). It lasts for ${ticket} until it is done or dropped, or the weekly reset; night_max and week_max still apply\n`);
    }
    if (args.values.abandon) {
      if (s.state !== 'stopped') throw Object.assign(new MiraiError(`run ${s.run_id} is ${s.state}: run mirai resume to take it over first`, EXIT.BLOCKED), { code: 'not-stopped' });
      resumeRun(store, { runId: s.run_id, via, request, signer, abandon: true });
      io.stdout.write(`\ngiven up: run ${s.run_id}. ${ticket} is ${t?.state ?? 'unknown'}, as it was; mirai run <ticket> starts a new run\n`);
      return EXIT.OK;
    }
    requireHooks({ store, env: io.env });
    return await withSignals(async (abort, hard) => {
      const progress = progressPrinter(io, io.progressTiming ?? {});
      try {
        const launchOptions = { who: agentNamer(), signal: abort.signal, hardSignal: hard.signal, onProgress: progress.onProgress, onCheck: progress.onCheck, ...(io.claude ? { claude: io.claude } : {}), ...(io.redTeamStatus ? { status: io.redTeamStatus } : {}), ...(io.hostOf ? { hostOf: io.hostOf } : {}) };
        const move = (st) => resumeRun(st, { runId: s.run_id, via, request, signer });
        const r = await driveTicket({ cwd: io.cwd, env: io.env, ticket, via, resume: { runId: s.run_id, move }, launchOptions, onEvent: eventPrinter(io), ...(io.runSteps ? { steps: io.runSteps } : {}), ...(io.caffeinate ? { caffeinate: io.caffeinate } : {}), ...(io.sleep ? { sleep: io.sleep } : {}), ...(io.now ? { now: io.now } : {}), ...(io.preflight !== undefined ? { preflight: io.preflight } : {}), ...(io.recheck ? { recheck: io.recheck } : {}), ...(io.power ? { power: io.power } : {}), ...(io.wake ? { wake: io.wake } : {}) });
        return finishRun(io, r, ticket, { store, via });
      } finally {
        progress.stop();
      }
    });
  },
};
