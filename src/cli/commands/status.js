import { autonomyOf, presetWords } from '../../run/autonomy.js';
import { epicFlowFn } from '../../epic/flow.js';
import { lstatSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { EXIT } from '../exit-codes.js';
import { StatusError, StoreError, UsageError } from '../errors.js';
import { deriveTicketState } from '../../status/derive.js';
import { wordsFor } from '../../ship/words.js';
import { remotes } from '../../store/git.js';
import { escapeInvisible, plain, shown } from '../../status/text.js';
import { TICKET_ID } from '../../status/ticket-file.js';
import { openStore } from '../../store/home.js';
import { allTicketFacts, readJournal, ticketsInJournal } from '../../store/journal.js';
import { checkStatusAgainstJournal, readTicketStatus, ticketsInStore } from '../../store/tickets.js';
import { loadSigningKey } from '../../sign/keys.js';
import { readHeartbeat, readRunState } from '../../store/run.js';
import { MIRAI_COMMAND } from '../../adapters/claude-code.js';
import { runLockHolder } from '../../store/global.js';
import { sessionSettingsWarnings } from '../../store/session-settings.js';
import { hooksState } from '../../hooks/install.js';
import { gapNote } from '../../redteam/move.js';
import { waitingInvestigations } from '../../investigate/summary.js';
import { planApproval, readPlan } from '../../agent/plan.js';
import { branchKeys } from '../../sign/keys.js';
import { docsRootOf, groupTickets, NO_INITIATIVE, nextTicket, ticketFiles } from '../../tickets/overview.js';
import { stoppedRunView } from '../../run/drive.js';
import { ticketNext } from '../next.js';

// mirai status [<ticket>] [--json] (unit 05a, moved from unit 04). Reads the ticket status
// files and the journal from the store, and shows each ticket's effective state: derived from
// the journal's facts where they decide it, written otherwise. It changes nothing, except
// recording a moved checkout when opening the store notices one.
export default {
  name: 'status',
  summary: 'Show the state of every ticket, or of one',
  usage: 'mirai status [<ticket>] [--initiatives] [--json]',
  positionals: { min: 0, max: 1 },
  options: {
    json: { type: 'boolean', description: 'print the result as JSON' },
    initiatives: { type: 'boolean', description: 'only the initiatives, each with how many of its tickets are done (unit 51i)' },
  },
  run(args, io) {
    const [only] = args.positionals;
    if (only !== undefined && !TICKET_ID.test(only)) {
      throw new UsageError(`${shown(only)} is not a ticket key`, 'a ticket key looks like "PROJ-123"');
    }
    const store = openStore({ cwd: io.cwd, env: io.env });
    const { events, torn } = readJournal(store);
    // The host's word (unit 38b) from the remote alone: status stays fast and never needs the trust root.
    const words = wordsFor({ remoteUrl: remotes(store.checkout, store.gitEnv).get('origin') ?? null });
    const known = [...new Set([...ticketsInStore(store), ...ticketsInJournal(events)])].sort();
    if (only !== undefined && !known.includes(only)) {
      throw new UsageError(`no ticket ${shown(only)} in this repo's store`, 'see all tickets: mirai status');
    }
    const ids = only !== undefined ? [only] : known;
    const facts = allTicketFacts(events);
    const mine = myKeyId(io.env);

    const rows = ids.map((ticket) => {
      const read = readTicketStatus(store, ticket);
      const status = read?.status ?? null;
      // The status is checked against the journal's latest line for it (unit 06); a signed line
      // was verified by readJournal.
      let line = null;
      let mismatch = null;
      try {
        line = status ? checkStatusAgainstJournal(status, events) : null;
      } catch (err) {
        if (!(err instanceof StoreError)) throw err;
        mismatch = `${err.message.replace(/^ticket \S+: /, '')} (run: mirai doctor)`;
      }
      const signedBy = status?.written_by === 'human' && line ? line.signature.key_id : null;
      const base = { ticket, written: status?.state ?? null, seq: status?.seq ?? null, park_reason: status?.park_reason ?? null, note: status?.note ?? null, migrated_from: read?.migratedFrom ?? null, signed_by: signedBy, signed_by_you: signedBy !== null && signedBy === mine };
      if (mismatch) return { ...base, state: null, source: null, why: null, error: mismatch };
      try {
        const fact = facts.get(ticket) ?? { mr: 'none' };
        // Unit 53 (53-30, found in rehearsal R5): an epic whose MR you merged is done.
        const epicMerged = events.findLast((e) => e.type === 'epic_merged' && e.epic === ticket);
        if (epicMerged) return { ...base, state: 'done', source: 'derived', why: `its epic ${words.long} merged into the integration branch`, mr_url: null, error: null };
        const { state, source, why } = deriveTicketState(status, fact, words);
        // Unit 27a: the MR's address, as `mirai ship` recorded it.
        return { ...base, state, source, why: status === null && source === 'written' ? 'no status file yet' : why, mr_url: fact.url ?? null, error: null };
      } catch (err) {
        if (!(err instanceof StatusError)) throw err;
        return { ...base, state: null, source: null, why: null, error: err.message };
      }
    });
    const failed = rows.some((r) => r.error !== null);
    const run = runInfo(store);
    const lock = lockInfo(store, runLockHolder(io.env));
    // Unit 42b: investigations whose finding waits for your choice (until the inbox, unit 46).
    const waiting = waitingInvestigations(rows, events);

    // Unit 51i: the tickets grouped by initiative, and the one next ticket.
    const overview = only === undefined ? overviewOf({ store, io, rows }) : null;
    if (args.values.initiatives && only !== undefined) throw new UsageError('--initiatives lists every initiative, not one ticket', 'mirai status --initiatives');

    if (args.values.json) {
      const initiativeOf = new Map((overview?.groups ?? []).flatMap((g) => g.tickets.map((k) => [k, g.initiative])));
      const out = { repo_id: store.repoId, torn_lines: torn, run, global_lock: lock, session_settings: sessionSettingsWarnings(store), tickets: rows.map((r) => ({ ...r, ...(overview ? { initiative: initiativeOf.get(r.ticket) ?? null } : {}) })), waiting_for_your_choice: waiting, ...(overview ? { initiatives: overview.groups.map(({ initiative, done, total }) => ({ initiative, done, total })), next_ticket: overview.next } : {}) };
      if (only !== undefined) out.events = events.filter((e) => e.ticket === only);
      io.stdout.write(`${escapeInvisible(JSON.stringify(out, null, 2))}\n`);
      return failed ? EXIT.BLOCKED : EXIT.OK;
    }

    io.stdout.write(`repo: ${store.repoId}\n`);
    // MIRAI's pre-push hook (unit 26a): off or changed, MIRAI starts no agents.
    let hook;
    try {
      hook = hooksState({ store, env: io.env });
    } catch (err) {
      hook = { state: 'changed', why: err.message };
    }
    io.stdout.write(`hook: ${hook.state}${hook.state === 'ok' ? '' : ` (${plain(hook.why).slice(0, 200)}; run: mirai init --refresh)`}\n`);
    io.stdout.write(`${runLine(run)}\n`);
    io.stdout.write(`global lock: ${lockLine(lock)}\n`);
    // Unit 55 (55-14): your effective preset (autonomy is personal; the project allows it).
    try {
      io.stdout.write(`preset: ${presetWords(autonomyOf({ store, env: io.env }))}\n`);
    } catch {
      // a status detail
    }
    for (const w of sessionSettingsWarnings(store)) io.stdout.write(`warning: ${plain(w)}\n`);
    // Unit 18h: a newer Claude Code agents haven't moved to.
    const gap = gapNote(store);
    if (gap) io.stdout.write(`warning: ${plain(gap.line)} (next: ${plain(gap.next ?? 'mirai redteam run')})\n`);
    const cmd = commandFileWarning(store);
    if (cmd) io.stdout.write(`warning: ${plain(cmd)}\n`);
    if (torn > 0) io.stdout.write('warning: the journal ends with a half-written line (a crash); it was skipped\n');
    if (rows.length === 0) io.stdout.write('\nno tickets yet\n');
    else io.stdout.write('\n');
    const width = Math.max(...rows.map((r) => shown(r.ticket).length), 0);
    // Grouped only when some ticket belongs to an initiative: a project without any looks as before.
    if (overview && rows.length && overview.groups.some((g) => g.initiative !== NO_INITIATIVE)) {
      const byKey = new Map(rows.map((r) => [r.ticket, r]));
      for (const g of overview.groups) {
        io.stdout.write(`${plain(g.initiative)}  (${g.done} of ${g.total} done)\n`);
        if (!args.values.initiatives) for (const k of g.tickets) io.stdout.write(`  ${line(byKey.get(k), width)}\n`);
      }
    } else {
      for (const r of rows) io.stdout.write(`${line(r, width)}\n`);
    }
    if (waiting.length) {
      io.stdout.write('\ninvestigations waiting for your choice:\n');
      for (const w of waiting) io.stdout.write(`  ${shown(w.ticket).padEnd(width)}  ${w.answer ? plain(w.answer) : 'its finding is in the ticket'}\n  ${' '.repeat(width)}  choose: ${plain(w.command)}\n`);
    }
    // Unit 46: what waits on you among the tickets (the inbox lists them, and documents and the red
    // team too; this count reads nothing more than status does).
    if (only === undefined) {
      const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
      const plans = rows.filter((r) => r.state === 'in-progress' && readPlan(store, r.ticket) !== null && !planApproval(store, r.ticket, keys).ok).length;
      const need = rows.filter((r) => r.state === 'blocked' || r.state === 'built').length + plans + waiting.length;
      if (need) io.stdout.write(`\ninbox: ${need} ticket${need === 1 ? '' : 's'} need${need === 1 ? 's' : ''} you (mirai inbox goes through them)\n`);
    }
    if (overview?.stoppedNote) io.stdout.write(`\n${plain(overview.stoppedNote)}\n`);
    if (overview) io.stdout.write(overview.next ? `\nNext ticket: ${shown(overview.next.ticket)} (${plain(overview.next.why)}): ${plain(overview.next.command)}\n` : '\nNext ticket: none (every known ticket is done, dropped or waiting)\n');
    if (only !== undefined) {
      const mine = events.filter((e) => e.ticket === only);
      io.stdout.write(mine.length === 0 ? '\nno journal events\n' : '\n');
      for (const e of mine) io.stdout.write(`${eventLine(e)}\n`);
    }
    return failed ? EXIT.BLOCKED : EXIT.OK;
  },
};

// The groups and the next ticket, from the checkout's ticket files and the rows' states; never fatal.
function overviewOf({ store, io, rows }) {
  try {
    const files = ticketFiles(store.checkout, docsRootOf(store.checkout));
    const states = new Map(rows.filter((r) => r.state).map((r) => [r.ticket, r.state]));
    const groups = groupTickets(rows.map((r) => r.ticket), files, states);
    const stopped = stoppedRunView(store, { cwd: io.cwd, env: io.env });
    const next = nextTicket({ files, states, stopped, nextFor: (k) => ticketNext({ cwd: io.cwd, env: io.env, ticket: k })?.command ?? null, flowOf: epicFlowFn({ store, cwd: io.cwd, env: io.env }) });
    return { groups, next, stoppedNote: stopped?.view === 'gives-up' ? `a stopped run of ${stopped.ticket} (no such ticket): the next mirai run gives it up` : null };
  } catch {
    return null;
  }
}

function line(r, width) {
  const id = shown(r.ticket).padEnd(width);
  if (r.error) return `${id}  error: ${r.error}`;
  const state = `${r.state}${r.source === 'written' && r.park_reason ? ` (${r.park_reason})` : ''}`;
  const detail = r.source === 'derived' ? r.why : r.seq !== null ? `seq ${r.seq}` : r.why;
  const parts = [id, state.padEnd(22), r.source.padEnd(8), detail];
  if (r.source === 'written' && r.signed_by) parts.push(r.signed_by_you ? `by you (signed, ${r.signed_by})` : `signed by ${r.signed_by}`);
  if (r.source === 'written' && r.note) parts.push(shown(r.note));
  if (r.migrated_from !== null) parts.push(`(written by an older MIRAI, schema ${r.migrated_from})`);
  if (r.mr_url) parts.push(plain(r.mr_url));
  return parts.join('  ');
}

const FIELDS = ['state', 'park_reason', 'branch', 'sha', 'head', 'target', 'proofs', 'number', 'url'];

function eventLine(e) {
  const fields = FIELDS.filter((k) => e[k] !== undefined).map((k) => `${k}=${shown(e[k])}`);
  return [`seq ${e.seq}`, e.ts, e.type, ...fields].join('  ');
}

// The current run, its heartbeat (only when it belongs to this run), or null (unit 05b).
// The ticket and step come from the heartbeat when it belongs to this run (it's updated as the
// run goes), else from state.json. A damaged heartbeat is shown, not fatal: status is where
// you look when something is wrong.
// `/mirai` in your sessions (unit 21f review): a branch can change .claude/commands/mirai.md, and
// your session loads it as soon as it's checked out. Said when it isn't MIRAI's.
function commandFileWarning(store) {
  const path = join(store.checkout, '.claude', 'commands', 'mirai.md');
  try {
    // Never through a link, and never a big read (21f re-review).
    const st = lstatSync(path);
    if (!st.isFile()) return '.claude/commands/mirai.md isn\'t a plain file (a link?): /mirai may do something else; look at it, then: mirai render';
    if (st.size > 16 * 1024) return '.claude/commands/mirai.md isn\'t the one this MIRAI renders; look at it, then: mirai render';
    const text = readFileSync(path, 'utf8').replace(/^\uFEFF/, '').replace(/\r\n/g, '\n');
    return text === MIRAI_COMMAND ? null : '.claude/commands/mirai.md isn\'t the one this MIRAI renders (an edit, a branch, or another MIRAI\'s version): /mirai may do something else; look at it, then: mirai render';
  } catch {
    return null;
  }
}

function runInfo(store) {
  const state = readRunState(store);
  if (state === null) return null;
  let beat = null;
  let unreadable = false;
  try {
    beat = readHeartbeat(store);
  } catch (err) {
    if (!(err instanceof StoreError)) throw err;
    unreadable = true;
  }
  const live = ['running', 'paused'].includes(state.state);
  const mine = beat && beat.run_id === state.run_id && live ? beat : null;
  const heartbeat = unreadable ? { unreadable: true } : mine ? { age_ms: mine.ageMs, stale: mine.stale, future: mine.future } : null;
  return { run_id: state.run_id, state: state.state, ticket: mine?.ticket ?? state.ticket ?? null, step: mine?.step ?? state.step ?? null, heartbeat, progress: mine?.progress ?? null };
}

function lockInfo(store, holder) {
  if (holder === null) return { held: false };
  if (holder.unreadable) return { held: true, unreadable: true };
  return { held: true, repo_id: holder.repo_id ?? null, run_id: holder.run_id ?? null, pid: holder.pid, alive: holder.alive, this_repo: holder.repo_id === store.repoId };
}

const age = (ms) => (ms < 90_000 ? `${Math.max(0, Math.round(ms / 1000))} s` : `${Math.round(ms / 60_000)} min`);

function runLine(run) {
  if (run === null) return 'run: none';
  const parts = [`run: ${run.run_id}`, run.state];
  if (run.ticket) parts.push(`ticket ${run.ticket}${run.step ? ` (${run.step})` : ''}`);
  // The running step's last progress line (unit 21e), from the heartbeat.
  if (run.progress) parts.push(`— ${plain(run.progress)}`);
  if (run.heartbeat?.unreadable) {
    parts.push('heartbeat unreadable (run: mirai doctor)');
  } else if (run.heartbeat?.future) {
    parts.push('heartbeat dated in the future (a clock change?) — the run may have died (mirai resume checks it)');
  } else if (run.heartbeat) {
    parts.push(run.heartbeat.stale
      ? `heartbeat ${age(run.heartbeat.age_ms)} ago — the run may have died (mirai resume checks it)`
      : `heartbeat ${age(run.heartbeat.age_ms)} ago`);
  } else if (['running', 'paused'].includes(run.state)) {
    parts.push('no heartbeat — the run may have died (mirai resume checks it)');
  }
  return parts.join('  ');
}

function lockLine(lock) {
  if (!lock.held) return 'free';
  if (lock.unreadable) return 'unreadable (run: mirai doctor)';
  const who = lock.this_repo ? 'this repo' : shown(lock.repo_id ?? 'another repo');
  const detail = `run ${shown(lock.run_id ?? '?')}, pid ${lock.pid}`;
  return lock.alive ? `held by ${who} (${detail})` : `left by a dead run of ${who} (${detail}); the next run breaks it`;
}

// This machine's key id, to say "by you" only for your own signatures; null without a key.
function myKeyId(env) {
  try {
    return loadSigningKey(env).keyId;
  } catch {
    return null;
  }
}
