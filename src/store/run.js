import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { StoreError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { RUN } from '../status/machines.js';
import { move } from '../status/move.js';
import { atomicWrite, readPrivateFile } from './files.js';
import { buildRunLine, readRunLog, RUN_ID } from './run-log.js';
import { withSeq } from './journal.js';

// Run state and heartbeat (unit 05b). `state.json` holds the current run's state (unit 04's run
// machine); every change takes a `seq` and writes a `run_state` line with the same number to
// the run log. `heartbeat.json` is written by the running orchestrator so a dead run shows.
//
// Write order: the run-log line first, then state.json. The log is the history and stays a
// superset: after a crash between the two, state.json is one move behind, and
// `runStateMatchesLog` sees it, so `mirai resume` (unit 28) and `doctor` (unit 29) can rebuild
// the state from the log. (Ticket status is the other way round, because there the status
// file is the one home and the journal event records it.)
//
// A run begins with global.js `beginRun`, which takes the global run lock and then calls
// `startRun` with the same id.

export const RUN_STATE_SCHEMA_VERSION = 1;
export const HEARTBEAT_STALE_MS = 5 * 60 * 1000;
const STEP = /^[a-z0-9][a-z0-9-]{0,63}$/;
// A progress line: printable, no control characters, capped.
const PROGRESS = /^[^\x00-\x1f\x7f]{1,300}$/;
const TICKET = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const ISO = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/;
// A heartbeat from more than a minute in the future (a clock jump) is treated as stale.
const FUTURE_TOLERANCE_MS = 60 * 1000;

const statePath = (store) => join(store.dir, 'state.json');
const heartbeatPath = (store) => join(store.dir, 'heartbeat.json');
// Unit 58i (58i-9, A.1): a run you start asks the waiting run to step aside, through this file.
const stepAsidePath = (store) => join(store.dir, 'step-aside.json');
const stopPath = (store) => join(store.dir, 'run-stop.json');
const iso = (d) => d.toISOString();

// A new run id: r-YYYYMMDD-HHMMSS-<4 hex>, in UTC, so ids sort by start time.
export function newRunId(now = new Date()) {
  const t = iso(now).replace(/[-:]/g, '').replace('T', '-').slice(0, 15);
  return `r-${t}-${randomBytes(2).toString('hex')}`;
}

function bad(file, why) {
  return new StoreError(`${file}: ${why}`, { path: file, code: 'corrupt', hint: 'run: mirai doctor --fix (it rebuilds the run state from the run log)' });
}

// The current run's state, or null when there has been no run.
export function readRunState(store) {
  const file = statePath(store);
  const text = readPrivateFile(file, { maxBytes: 16 * 1024, optional: true });
  if (text === null) return null;
  let s;
  try {
    s = JSON.parse(text);
  } catch {
    throw bad(file, 'is not readable');
  }
  if (s?.schema_version > RUN_STATE_SCHEMA_VERSION) {
    throw new StoreError(`${file}: written by a newer MIRAI`, { path: file, code: 'version', hint: 'update MIRAI before using this store' });
  }
  const ok = s !== null && typeof s === 'object' && s.schema_version === RUN_STATE_SCHEMA_VERSION
    && RUN_ID.test(s.run_id) && RUN.states.includes(s.state) && ISO.test(s.started_at) && Number.isSafeInteger(s.seq)
    && (s.ticket === undefined || TICKET.test(s.ticket)) && (s.step === undefined || STEP.test(s.step))
    // Unit 55 (55-37): `deadline` (started_at + run.max_hours, ISO). A state written before 55 may
    // still carry `stop_by`: read, and treated as no deadline.
    && (s.stop_by === undefined || ISO.test(s.stop_by))
    && (s.deadline === undefined || ISO.test(s.deadline))
    && (s.queue === undefined || queueOk(s.queue))
    // Unit 56c (56c-11): the stopped run this run set aside, and on that run, which run did.
    && (s.set_aside === undefined || setAsideOk(s.set_aside))
    && (s.set_aside_by === undefined || RUN_ID.test(s.set_aside_by));
  if (!ok) throw bad(file, 'is not a valid run state');
  return Object.freeze(s);
}

function setAsideOk(a) {
  return a !== null && typeof a === 'object' && !Array.isArray(a) && RUN_ID.test(a.run_id) && (a.ticket === undefined || TICKET.test(a.ticket))
    && (a.names === undefined || (Array.isArray(a.names) && a.names.length <= 100 && a.names.every((n) => typeof n === 'string' && TICKET.test(n)))) && (a.all === undefined || a.all === true);
}

// Unit 56c (56c-11): the command that continues a set-aside run: `mirai run <its ticket>`, or
// `mirai run <its names>` (`mirai run --all`) for a queue run.
export const setAsideCommand = (a) => (a?.names?.length ? `mirai run ${a.names.join(' ')}` : a?.all ? 'mirai run --all --autonomous' : `mirai run ${a?.ticket ?? '<ticket>'}`);

// Unit 55 (55-8): a queue run's names (or `--all`), so `mirai resume` continues the same queue.
function queueOk(q) {
  return q !== null && typeof q === 'object' && !Array.isArray(q) && (q.all === true || (Array.isArray(q.names) && q.names.length > 0 && q.names.length <= 100 && q.names.every((n) => typeof n === 'string' && TICKET.test(n))));
}

// The run's deadline in ms, or null (unit 55, 55-37: run.max_hours from the run's start).
export function runDeadline(store) {
  try {
    const s = readRunState(store);
    return s?.deadline ? Date.parse(s.deadline) : null;
  } catch {
    return null;
  }
}

// A new deadline for the current run (mirai resume: run.max_hours counted again from the resume).
export function setRunDeadline(store, deadline) {
  if (deadline !== null && !ISO.test(deadline)) throw new TypeError('deadline is a UTC time');
  return withSeq(store, () => {
    const current = readRunState(store);
    if (current === null) return null;
    const { deadline: _d, ...rest } = current;
    const next = { ...rest, ...(deadline ? { deadline } : {}) };
    writeState(store, next);
    return Object.freeze(next);
  });
}

// started_at + max_hours as an ISO time, or undefined without max_hours.
export const deadlineFrom = (start, maxHours) => (Number.isFinite(maxHours) && maxHours > 0 ? new Date(start.getTime() + maxHours * 3_600_000).toISOString() : undefined);

function writeState(store, state) {
  atomicWrite(statePath(store), `${JSON.stringify(state, null, 2)}\n`);
}

// Starts a run: `running`, with a `run_started` line. `plan` comes from your global config
// (D-57), `unknown` when it isn't set. Refused while the last run isn't finished or stopped.
// Starting over a `stopped` run gives that run up: it can no longer be resumed.
// Unit 56c (56c-11, F176; Jet's Q-2 = A): `setAside`, the run id of another ticket's stopped run
// this run starts over. That run is set aside, never resumed: `set_aside_by` is written on it first,
// then the new state keeps `set_aside: { run_id, ticket, names? }` (the one slot holds the new run),
// and the `run_started` line carries `set_aside`. Its ticket keeps its state: `mirai run <it>`
// (or `mirai run <its names>` for a queue run) goes on from there.
// `keepSetAside`: the set-aside record of the run before, carried on (a run of yet another ticket,
// or the next run of the ticket that set it aside), until that ticket's own run starts.
export function startRun(store, { runId = newRunId(), preset, plan = 'unknown', deadline, queue, setAside, keepSetAside, now = () => new Date() }) {
  if (deadline !== undefined && !ISO.test(deadline)) throw new TypeError('deadline is a UTC time');
  if (queue !== undefined && !queueOk(queue)) throw new TypeError('not a queue');
  if (setAside !== undefined && !RUN_ID.test(setAside)) throw new TypeError('setAside is a run id');
  if (keepSetAside !== undefined && keepSetAside !== null && !setAsideOk(keepSetAside)) throw new TypeError('keepSetAside is a set-aside record');
  buildRunLine(runId, 1, { item: 'run', event: 'run_started', preset, plan }); // checked before a number is taken
  return withSeq(store, ({ take, runLine }) => {
    const current = readRunState(store);
    if (current && !['finished', 'stopped'].includes(current.state)) {
      throw new StoreError(`run ${current.run_id} is still ${current.state}`, {
        code: 'run-active',
        exitCode: EXIT.BLOCKED,
        hint: 'if it crashed, mirai resume checks its heartbeat and takes it over (unit 28)',
      });
    }
    const aside = setAside && current?.run_id === setAside && current.state === 'stopped' && current.abandoned !== true
      ? { run_id: current.run_id, ...(current.ticket ? { ticket: current.ticket } : {}), ...(current.queue?.names ? { names: current.queue.names } : current.queue?.all ? { all: true } : {}) }
      : null;
    if (aside) writeState(store, { ...current, abandoned: true, set_aside_by: runId });
    const line = { item: 'run', event: 'run_started', preset, plan, ...(aside ? { set_aside: aside.run_id } : {}) };
    buildRunLine(runId, 1, line);
    const seq = take();
    runLine(runId, seq, line);
    const state = { schema_version: RUN_STATE_SCHEMA_VERSION, run_id: runId, state: RUN.initial, started_at: iso(now()), seq, ...(preset ? { preset } : {}), ...(deadline ? { deadline } : {}), ...(queue ? { queue } : {}), ...(aside ? { set_aside: aside } : keepSetAside ? { set_aside: keepSetAside } : {}) };
    writeState(store, state);
    return Object.freeze(state);
  });
}

// Moves the current run to `to` through unit 04's run machine, with a `run_state` line carrying
// the same seq. `by: 'human'` (`mirai resume`) waits for signatures (unit 06).
// The ticket and step carry over unless given (or cleared with `clear: true`), so a pause
// resumes that exact step (D-18).
export function writeRunState(store, to, { by = 'script', ticket, step, clear = false } = {}) {
  if (by === 'human') {
    throw new StoreError('a human run move needs a signature, which unit 06 adds', { code: 'unsigned', exitCode: EXIT.BLOCKED });
  }
  if (ticket !== undefined && !TICKET.test(ticket)) throw new TypeError('not a ticket key');
  if (step !== undefined && !STEP.test(step)) throw new TypeError('not a step name');
  return withSeq(store, ({ take, runLine }) => {
    const current = readRunState(store);
    if (current === null) throw new StoreError('there is no run to move', { code: 'no-run', exitCode: EXIT.BLOCKED });
    move(RUN, current.state, to, { by, item: current.run_id });
    const line = { item: ticket ?? 'run', event: 'run_state', from: current.state, to };
    buildRunLine(current.run_id, 1, line); // checked before a number is taken
    const seq = take();
    runLine(current.run_id, seq, line);
    const { ticket: oldTicket, step: oldStep, ...rest } = current;
    const keep = clear ? {} : { ...(oldTicket ? { ticket: oldTicket } : {}), ...(oldStep ? { step: oldStep } : {}) };
    const next = { ...rest, ...keep, state: to, seq, ...(ticket ? { ticket } : {}), ...(step ? { step } : {}) };
    writeState(store, next);
    return Object.freeze(next);
  });
}

// Your move on a stopped run (unit 28, decision 6), in one step under the journal lock: the
// `run_resumed` event (signed from your terminal with `signer`; from your session MIRAI's line with
// the `request` the store confirmed), then the human stopped → running move with the same seq order.
// `abandon`: the run stays stopped and is given up: `mirai run` no longer waits for it.
export function resumeRun(store, { runId, via, request = null, signer = null, abandon = false }) {
  if (via === 'terminal' && !signer) throw new StoreError('a resume from your terminal is signed with your key', { code: 'unsigned', exitCode: EXIT.BLOCKED });
  return withSeq(store, ({ take, event, runLine }) => {
    const current = readRunState(store);
    if (current === null || current.run_id !== runId) throw new StoreError(`run ${runId} isn't the last run`, { code: 'no-run', exitCode: EXIT.BLOCKED });
    if (current.state !== 'stopped') throw new StoreError(`run ${runId} is ${current.state}, not stopped`, { code: 'not-resumable', exitCode: EXIT.BLOCKED });
    const n = take();
    event(n, { type: 'run_resumed', by: via === 'terminal' ? 'human' : 'script', item: current.ticket ?? 'run', run_id: runId, via, ...(request ? { request } : {}), ...(abandon ? { abandon: true } : {}) }, via === 'terminal' ? { signer } : {});
    if (abandon) {
      const next = { ...current, abandoned: true };
      writeState(store, next);
      return Object.freeze(next);
    }
    move(RUN, 'stopped', 'running', { by: 'human', item: runId });
    const line = { item: current.ticket ?? 'run', event: 'run_state', from: 'stopped', to: 'running' };
    const seq = take();
    runLine(runId, seq, line);
    const { abandoned: _a, ...rest } = current;
    const next = { ...rest, state: 'running', seq };
    writeState(store, next);
    return Object.freeze(next);
  });
}

// Unit 52 (F131): a stopped run whose ticket has no status in MIRAI (a mistyped key, or a run an
// older MIRAI left) is given up by MIRAI itself, as `resume --abandon` would: `abandoned: true`.
// Nothing else moves (no signed event: there is no decision of yours to record). Returns the new
// state, or null when the current run isn't that stopped run.
export function giveUpRun(store, runId) {
  return withSeq(store, () => {
    const current = readRunState(store);
    if (current === null || current.run_id !== runId || current.state !== 'stopped' || current.abandoned === true) return null;
    const next = { ...current, abandoned: true };
    writeState(store, next);
    return Object.freeze(next);
  });
}

// Records where the running run is (its ticket and step) without a state move: the run machine
// has no running → running move, and resume (unit 28) reads the position from state.json.
export function recordProgress(store, { ticket, step }) {
  if (ticket !== undefined && !TICKET.test(ticket)) throw new TypeError('not a ticket key');
  if (step !== undefined && !STEP.test(step)) throw new TypeError('not a step name');
  return withSeq(store, () => {
    const current = readRunState(store);
    if (current === null || !['running', 'paused'].includes(current.state)) {
      throw new StoreError('there is no running run to record progress for', { code: 'no-run', exitCode: EXIT.BLOCKED });
    }
    const { ticket: _t, step: _s, ...rest } = current;
    const next = { ...rest, ...(ticket ? { ticket } : {}), ...(step ? { step } : {}) };
    writeState(store, next);
    return Object.freeze(next);
  });
}

// The orchestrator's heartbeat: atomic, no seq (it orders nothing).
// `progress` (unit 21e): the running launch's last progress line, a short plain string that
// `mirai status` shows; only ever built from src/agent/progress.js's filtered fields.
export function writeHeartbeat(store, { runId, ticket, step, progress, now = () => new Date() }) {
  if (!RUN_ID.test(runId)) throw new TypeError('not a run id');
  if (ticket !== undefined && !TICKET.test(ticket)) throw new TypeError('not a ticket key');
  if (step !== undefined && !STEP.test(step)) throw new TypeError('not a step name');
  if (progress !== undefined && !PROGRESS.test(progress)) throw new TypeError('not a progress line');
  const beat = { schema_version: RUN_STATE_SCHEMA_VERSION, run_id: runId, pid: process.pid, ts: iso(now()), ...(ticket ? { ticket } : {}), ...(step ? { step } : {}), ...(progress ? { progress } : {}) };
  atomicWrite(heartbeatPath(store), `${JSON.stringify(beat)}\n`);
  return beat;
}

// Unit 58i (58i-9): the request of run `by` to the waiting (58j: or paused) run: step aside. It checks
// it every 30 s (takeStepAside), ends `waiting` with its queue kept, and logs `run_set_aside`.
export function requestStepAside(store, by) {
  if (!RUN_ID.test(by ?? '')) throw new TypeError('not a run id');
  atomicWrite(stepAsidePath(store), `${JSON.stringify({ by })}\n`);
}

// The request's run id, taken (the file removed), or null. A malformed file is removed and null.
export function takeStepAside(store) {
  const file = stepAsidePath(store);
  if (!existsSync(file)) return null;
  let by = null;
  try {
    by = JSON.parse(readFileSync(file, 'utf8'))?.by ?? null;
  } catch {
    by = null;
  }
  rmSync(file, { force: true });
  return RUN_ID.test(by ?? '') ? by : null;
}

// Unit 58j (T5): `mirai stop`'s request to the run that is going (src/run/step-aside.js reads it), and its
// taking: true once for that run. Another run's request is an old one: removed.
export function requestStop(store, runId) {
  if (!RUN_ID.test(runId ?? '')) throw new TypeError('not a run id');
  atomicWrite(stopPath(store), `${JSON.stringify({ run_id: runId })}\n`);
}
export function takeStop(store, runId) {
  const file = stopPath(store);
  if (!existsSync(file)) return false;
  let asked = null;
  try {
    asked = JSON.parse(readFileSync(file, 'utf8'))?.run_id ?? null;
  } catch {
    asked = null;
  }
  rmSync(file, { force: true });
  return asked === runId;
}

// Whether state.json agrees with the run log: its seq is the seq of the log's last
// run_started / run_state line, and its state is where that line leads. False after a crash
// between the two writes; resume (unit 28) and doctor (unit 29) rebuild it from the log.
export function runStateMatchesLog(store) {
  const state = readRunState(store);
  if (state === null) return true;
  const moves = readRunLog(store, state.run_id).lines.filter((l) => l.event === 'run_started' || l.event === 'run_state');
  const last = moves[moves.length - 1];
  if (!last) return false;
  const leadsTo = last.event === 'run_started' ? RUN.initial : last.to;
  return last.seq === state.seq && leadsTo === state.state;
}

// The heartbeat with its age: `{ ...beat, ageMs, stale }`, or null when there is none. A
// heartbeat dated more than a minute ahead is stale too (`future: true`): a clock jump must not
// make a dead run look alive forever.
export function readHeartbeat(store, { now = () => new Date() } = {}) {
  const file = heartbeatPath(store);
  const text = readPrivateFile(file, { maxBytes: 4096, optional: true });
  if (text === null) return null;
  let b;
  try {
    b = JSON.parse(text);
  } catch {
    throw bad(file, 'is not readable');
  }
  const ok = b && RUN_ID.test(b.run_id) && Number.isSafeInteger(b.pid) && ISO.test(b.ts)
    && (b.ticket === undefined || TICKET.test(b.ticket)) && (b.step === undefined || STEP.test(b.step)) && (b.progress === undefined || PROGRESS.test(b.progress));
  if (!ok) throw bad(file, 'is not a valid heartbeat');
  const ageMs = now().getTime() - Date.parse(b.ts);
  const future = ageMs < -FUTURE_TOLERANCE_MS;
  return Object.freeze({ ...b, ageMs, future, stale: future || ageMs > HEARTBEAT_STALE_MS });
}
