import { pathToFileURL } from 'node:url';

import { plain } from '../status/text.js';
import { planChecks } from './gate-block.js';
import { youFromNext } from './end-words.js';

export { OUTCOMES, outcomeOf, reportFromOutput, youFromNext } from './end-words.js';

// Unit 51o (F128; parts of F87 and F95): a command's end in words, once. MIRAI writes the report;
// the session renders it (the /mirai command file's step 6), never composes its own summary.
//
// The report: { state, happened, running, read?, check?, you: [{ say, command, expect? }], next }
// - state: the state in words ("waiting for you: approve or reject SAMPLE-8a's plan");
// - outcome: done | waiting | stopped | failed (exit 5 is never failed);
// - happened: one or two lines; running: what still runs ("nothing");
// - read: a link to read; check: MIRAI's check lines; you: each step, its command alone;
// - next: the Next line, word for word.

const link = (path) => {
  try {
    return pathToFileURL(path).href;
  } catch {
    return path;
  }
};

// The state of a run's end, in words: { outcome, state }.
export function runStateWords(r, ticket) {
  if (r.outcome === 'finished') return r.merged ? { outcome: 'done', state: `done: ${ticket} merged` } : { outcome: 'done', state: `done: ${ticket} built${r.mr ? `, ${plain(r.mr)}` : ''}` };
  const stop = r.stop ?? {};
  const why = plain(stop.why ?? 'unknown');
  switch (stop.kind) {
    case 'gate-plan': return { outcome: 'waiting', state: `waiting for you: approve or reject ${ticket}'s plan` };
    case 'gate-qa': return { outcome: 'waiting', state: `waiting for you: approve ${ticket}'s QA` };
    case 'gate-proofs': return { outcome: 'waiting', state: `waiting for you: sign ${ticket}'s proofs` };
    case 'limit': {
      if (stop.code === 'usage-reserve') {
        const u = stop.usage ?? {};
        return { outcome: 'waiting', state: `waiting for you: your yes to go past the usage reserve (${Number.isFinite(u.used) ? 100 - u.used : '?'}% left, reserve ${u.reserve ?? '?'}%)` };
      }
      const until = /resets at ([^)]+)\)/.exec(stop.why ?? '')?.[1];
      return { outcome: 'stopped', state: `stopped: the usage limit${until ? `, until ${plain(until)}` : `: ${why}`}` };
    }
    case 'parked': return { outcome: 'stopped', state: `stopped: ${ticket} parked (${why.replace(new RegExp(`^${ticket} is parked \\(`), '').replace(/\).*$/, '')})` };
    case 'breaker':
    case 'fault': return { outcome: 'stopped', state: `stopped: ${why.replace(/ \(the last:.*$/, '')}` };
    // Unit 52 (52-22): the battery stop says where and the fix.
    case 'power': return { outcome: 'stopped', state: `${why}. ${plain(stop.next ?? 'Plug in, then mirai resume')}` };
    case 'interrupted': return { outcome: 'stopped', state: 'stopped: you stopped it' };
    // Unit 56b (B2): an unexpected throw: stopped, never a wait (its message was said above).
    case 'error': return { outcome: 'stopped', state: 'stopped: an unexpected error' };
    default:
      if (String(stop.code ?? '').startsWith('redteam-')) return { outcome: 'waiting', state: 'waiting for you: a red-team run' };
      // Unit 58h (58h-4; F242): a refused stop names the rule that refused it.
      return { outcome: stop.kind === 'refused' ? 'stopped' : 'waiting', state: `${stop.kind === 'refused' ? 'stopped' : 'waiting for you'}: ${why}${stop.kind === 'refused' && typeof stop.code === 'string' && /^[a-z][a-z0-9_-]{0,63}$/.test(stop.code) ? ` (the rule: ${stop.code})` : ''}` };
  }
}

// A run's end report (mirai run, mirai resume). `next`: the Next line MIRAI printed. `planText`: the
// plan at a plan gate (its check lines); `redTeamMinutes`: your last full red-team run's minutes.
export function runEndReport(r, ticket, { store = null, planText = null, next = '', redTeamMinutes = null, qaCommands = null } = {}) {
  const { outcome, state } = runStateWords(r, ticket);
  // Unit 52 (52-34, F130): a QA park says every inconclusive criterion, so its why is kept.
  const happened = (r.steps ?? []).map((s) => `${s.step}: ${s.outcome}${s.outcome === 'parked' && s.step === 'qa' && s.why ? ` (${s.why})` : ''}`).join('; ') || (r.stop?.why ? plain(r.stop.why) : 'no step ran');
  const report = { outcome, state, happened: plain(happened).slice(0, 1500), running: 'nothing', you: youFromNext(next), next: String(next).trim() };
  const stop = r.stop ?? {};
  if (stop.kind === 'gate-plan') {
    if (store) report.read = link(`${store.dir}/tickets/${ticket}/plan.md`);
    report.check = planChecks(planText ?? '', { qaCommands }).map((l) => plain(l.replace(/^- /, '')));
    report.you = [
      { say: 'in your terminal (it needs your key): answer a to approve, or r to reject and give your line', command: `mirai approve ${ticket} --plan`, expect: `approved: ${ticket}'s plan (signed …)   or   recorded: ${ticket}'s plan rejected …` },
      { say: 'then, in your session', command: `/mirai run ${ticket}` },
    ];
  } else if (stop.kind === 'gate-qa') {
    report.read = `mirai show ${ticket} --full`;
    report.you = [{ say: 'in your terminal (it needs your key): answer a or r', command: `mirai approve ${ticket} --qa` }, { say: 'then, in your session', command: `/mirai run ${ticket}` }];
  } else if (stop.kind === 'gate-proofs') {
    report.you = [{ say: 'in your terminal (it needs your key)', command: `mirai gate record ${ticket}` }, { say: 'then, in your session', command: `/mirai run ${ticket}` }];
  } else if (stop.kind === 'limit' && stop.code === 'usage-reserve') {
    // The session asks the person (the /mirai command file); nothing to type.
    const u = stop.usage ?? {};
    report.you = [];
    report.stop_code = 'usage-reserve';
    report.ticket = ticket;
    report.usage = { left: Number.isFinite(u.used) ? 100 - u.used : null, reserve: u.reserve ?? null, next: u.next ?? null };
  } else if (['breaker', 'fault', 'power'].includes(stop.kind)) {
    // Unit 52 (52-9): the fault's fix, then mirai resume (the same step, the count at 0).
    if (stop.fix ?? stop.next) report.fix = plain(stop.fix ?? stop.next);
    if (Array.isArray(r.untouched) && r.untouched.length) report.untouched = `not started, as they were: ${r.untouched.map(plain).join(', ')}`;
  } else if (String(stop.code ?? '').startsWith('redteam-')) {
    // Unit 51o (F87, the part about stops): the red-team run is yours, in the Terminal app.
    const command = stop.command ?? 'mirai redteam run';
    report.you = [{ say: `in the Terminal app, outside Claude Code; about ${redTeamMinutes ?? 80} minutes; Docker Desktop running and the Mac awake; it is not running unless you start it`, command }];
  }
  return report;
}

