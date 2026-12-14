import { readRunLog, runIds } from '../store/run-log.js';

// Unit 56 (56-15, row 56 from 19c): which run a journal line belongs to. Journal lines carry no run
// id, so they are matched to runs by when they were written. The store's one counter (`seq`, shared
// by the journal and every run log, journal.js `withSeq`) is that order: no clock is read, and two
// lines written in the same second still sort. A run's window runs from its first line to its last
// (`session_started` to `session_ended` for a session run; `run_started` to `run_finished` for a
// queue or ticket run); a session still open has no end yet.
//
// A line belongs to:
//   1. a session run for the same item (the session's item is the line's `item` or `ticket`);
//   2. else a run (not a session) whose log names that item, open around the line;
//   3. else a session run with no item (`item: 'run'`), open around the line (mine);
//   4. else no run (`null`): work outside any run, `mirai approve` from your terminal, say.
// When two runs of one kind fit, the one that started last wins (the innermost window).

// Every run log's lines, each with its `run` id. A log MIRAI can't read is left out (the metrics
// say what they rest on; a broken log is `mirai doctor`'s).
export function readRunLines(store) {
  const out = [];
  for (const id of runIds(store)) {
    let lines;
    try {
      lines = readRunLog(store, id).lines;
    } catch {
      continue;
    }
    for (const l of lines) out.push({ ...l, run: id });
  }
  return out;
}

// The runs in a set of run-log lines: [{ run_id, kind: 'session' | 'run', item, skill, from_seq,
// to_seq (null while open), items: [..] }], oldest first.
export function runsFrom(runLines) {
  const by = new Map();
  for (const l of runLines) {
    const id = l.run ?? l.run_id;
    if (!by.has(id)) by.set(id, []);
    by.get(id).push(l);
  }
  const runs = [];
  for (const [id, lines] of by) {
    lines.sort((a, b) => a.seq - b.seq);
    const start = lines.find((l) => l.event === 'session_started');
    const session = Boolean(start);
    const ended = session ? lines.some((l) => l.event === 'session_ended') : lines.some((l) => l.event === 'run_finished');
    const item = session && start.item && start.item !== 'run' ? start.item : null;
    const items = [...new Set(lines.map((l) => l.item).filter((x) => x && x !== 'run'))];
    runs.push({ run_id: id, kind: session ? 'session' : 'run', item, ...(session ? { skill: start.skill } : {}), from_seq: lines[0].seq, to_seq: ended ? lines.at(-1).seq : null, items });
  }
  return runs.sort((a, b) => a.from_seq - b.from_seq);
}

const inside = (run, seq) => seq >= run.from_seq && (run.to_seq === null || seq <= run.to_seq);
const latest = (list) => list.reduce((best, r) => (!best || r.from_seq > best.from_seq ? r : best), null);

// The run one journal line belongs to (the rules above), or null.
export function runOfLine(line, runs) {
  const seq = line?.seq;
  if (!Number.isInteger(seq)) return null;
  const item = line.item ?? line.ticket ?? null;
  const open = runs.filter((r) => inside(r, seq));
  const session = item ? latest(open.filter((r) => r.kind === 'session' && r.item === item)) : null;
  if (session) return session.run_id;
  const run = item ? latest(open.filter((r) => r.kind === 'run' && r.items.includes(item))) : null;
  if (run) return run.run_id;
  const bare = latest(open.filter((r) => r.kind === 'session' && r.item === null));
  return bare ? bare.run_id : null;
}

// Every journal line to its run: a Map from the line's seq to a run id, or null.
export function assignToRuns(events, runs) {
  const out = new Map();
  for (const e of events) if (Number.isInteger(e?.seq)) out.set(e.seq, runOfLine(e, runs));
  return out;
}
