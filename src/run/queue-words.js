import { hostWords } from '../ship/words.js';
import { plain } from '../status/text.js';

// Unit 55 (55-42): the end words of a queue run, carrying this run's facts in the shape 56's text
// view will use: what needs you (one line and its command each), what is ready to merge, the rest,
// the stop reason and the effective preset, and one `Next:` line. MIRAI's own words only.

const REASON_WORDS = Object.freeze({
  'nothing-ready': 'nothing ready',
  'max-hours': 'run.max_hours reached',
  'redteam-stale': 'the red team is stale',
  breaker: 'the environment breaker tripped',
  interrupted: 'stopped by you',
  limit: 'a usage limit',
  refused: 'a start refused',
  fault: 'an environment fault',
  power: 'battery',
});
export const reasonWords = (r) => REASON_WORDS[r] ?? (String(r).startsWith('usage-') ? `the usage cap ${String(r).slice(6).replace(/-/g, '_')}` : String(r));

const LAND_WORDS = Object.freeze({ 'mirai-verify': 'mirai-verify is red', 'ci-failed': 'CI failed', 'ci-pending': 'CI still running', 'merge-method': 'the host doesn\'t allow merge commits', refused: 'the land was refused' });

// One waiting ticket: its line and the command that prints its block.
export function waitLine(w) {
  const t = plain(w.ticket);
  if (w.kind === 'gate-plan') return { line: `${t} waits for your plan approval${w.why ? `: ${plain(w.why).replace(/^plan of [^:]+: waiting: ?/, '').slice(0, 200)}` : ''}`, command: `mirai approve ${t} --plan` };
  if (w.kind === 'gate-qa') return { line: `${t} waits for your QA approval`, command: `mirai approve ${t} --qa` };
  if (w.kind === 'parked') return { line: `${t} is parked${w.why ? `: ${plain(w.why).slice(0, 200)}` : ''}`, command: `mirai show ${t}` };
  if (w.condition) return { line: `${t} waits for you: ${LAND_WORDS[w.condition] ?? LAND_WORDS.refused}`, command: w.condition === 'merge-method' ? `mirai run ${t}` : `mirai show ${t}` };
  return { line: `${t} waits for you${w.why ? `: ${plain(w.why).slice(0, 200)}` : ''}`, command: `mirai show ${t}` };
}

// The end words. `r`: driveQueue's result; `setting`: 55-47's merge setting words, when known;
// `words`: the host's words (src/ship/words.js); `epicOf`: { ticket: epic } for the queue's scope.
// `earlier`: tickets in the queue's scope that waited for you before this run and still do
// ([{ ticket, kind, why?, condition? }], 55-42; R2/R1 2026-12-13): named under "needs you" too, so a
// run that found nothing to do never ends without saying what waits.
export function queueEndWords(r, { setting = null, words = hostWords(null), epicOf = {}, earlier = [] } = {}) {
  const out = [''];
  for (const n of r.notes ?? []) out.push(`note: ${plain(n)}`);
  const results = Object.entries(r.tickets ?? {});
  const landed = results.filter(([, x]) => x.state === 'finished' && x.landed).map(([k]) => k);
  const mrs = results.filter(([, x]) => x.state === 'finished' && !x.landed).map(([k, x]) => `${k}${x.mr ? ` (${plain(x.mr)})` : ''}`);
  out.push('', `run ${r.runId}: ${r.outcome === 'finished' ? 'ended' : 'stopped'}: ${reasonWords(r.stopReason)}; preset ${r.preset === 'autonomous' ? 'autonomous (yours; the project allows it)' : 'supervised'}${r.autoApproved ? `; ${r.autoApproved} plan${r.autoApproved === 1 ? '' : 's'} approved automatically` : ''}`);
  const here = new Set((r.waits ?? []).map((w) => w.ticket));
  const waits = [...(r.waits ?? []).map(waitLine), ...earlier.filter((w) => !here.has(w.ticket)).map((w) => { const l = waitLine(w); return { ...l, line: `${l.line} (from before this run)` }; })];
  if (waits.length) {
    out.push('', 'needs you:');
    for (const w of waits) out.push(`  ${w.line}`, `    ${w.command}`);
  }
  if (r.stop && !['gate-plan', 'gate-qa', 'parked', 'needs-you'].includes(r.stop.kind)) out.push('', `stopped: ${plain(r.stop.why ?? '').slice(0, 300)}`, `  ${plain(r.stop.next ?? 'mirai resume')}`);
  if (setting) out.push(`  the host's setting: ${plain(setting)}`);
  // The epics the landed tickets are in, each with its command (one epic: named in Next too).
  const epics = [...new Set(landed.map((t) => epicOf[t]).filter((e) => typeof e === 'string'))];
  const reviewEpics = epics.length ? `${epics.map((e) => `mirai review-mr ${plain(e)}`).join(', ')})` : 'mirai review-mr <epic>)';
  if (landed.length || mrs.length) {
    out.push('', 'ready:');
    if (landed.length) out.push(`  landed in their epic branch: ${landed.join(', ')} (the epic's ${words.long} is yours: ${reviewEpics}`);
    if (mrs.length) out.push(`  ${words.long} open: ${mrs.join(', ')} (yours to merge: mirai review-mr <ticket>)`);
  }
  const skipped = r.skipped ?? [];
  if (skipped.length) {
    out.push('', 'the rest:');
    for (const s of skipped) out.push(`  ${plain(s.ticket)} skipped: ${plain(s.why ?? s.code).slice(0, 200)}`);
  }
  const next = waits[0]?.command ?? (r.stop?.next && /mirai /.test(r.stop.next) ? /mirai [^;,()]+/.exec(r.stop.next)[0].trim() : null) ?? (landed.length ? `mirai review-mr ${epics.length === 1 ? plain(epics[0]) : '<epic>'}` : 'mirai status');
  out.push('', `Next: ${next}`);
  return `${out.join('\n')}\n`;
}
