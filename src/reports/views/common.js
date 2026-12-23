// Unit 56 (56-6): what both views say about each item, in one place, so the terminal text and the
// page can't disagree: the same sections in the same order, each item's one line, its detail lines,
// the stop's words and the one Next line. Pure: takes the model only, reads nothing else.

// Controls and invisible characters out of anything shown (the model holds fixed words already).
export const clean = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f​-‏‪-‮⁦-⁩]/g, ' ');

const VERIFY = Object.freeze({ green: 'mirai-verify green', red: 'mirai-verify red', pending: 'mirai-verify running', none: 'no mirai-verify yet', 'host-error': 'mirai-verify can\'t be read' });

// An item's one line: its words, then (for Ready) the title, its checks, the automatic approvals
// and the files Rex didn't read; "(from before this run)" for an earlier wait (F146).
export function itemLine(item) {
  const parts = [clean(item.words)];
  if (item.title) parts.push(clean(item.title));
  if (item.verify !== undefined) parts.push(VERIFY[item.verify] ?? 'mirai-verify not checked');
  if (item.plan_auto?.length) parts.push(`plan approved automatically: ${item.plan_auto.map(clean).join(', ')}`);
  if (item.unread?.count) parts.push(`${item.unread.count} changed file${item.unread.count === 1 ? '' : 's'} ${clean(item.unread.by ?? 'the reviewer')} didn't read: ${item.unread.files.map(clean).join(', ')}${item.unread.count > item.unread.files.length ? ', …' : ''}`);
  return `${parts.join(' · ')}${item.earlier ? ' (from before this run)' : ''}`;
}

// The sections in order (56-2): [{ id, title, items }].
export function sections(model) {
  return [
    { id: 'needs-you', title: 'Needs you', items: model.needs_you },
    { id: 'ready', title: 'Ready to merge', items: model.ready },
    { id: 'rest', title: 'The rest', items: model.rest.tickets },
  ];
}

export const nextLine = (model) => `Next: ${clean(model.next.line)}`;

// The rest section's facts besides its tickets, each one line (the same in both views).
export function restLines(model) {
  const r = model.rest;
  const out = [];
  // Unit 58h (58h-4; F242): a refused stop's why and the rule that refused it, then its way forward.
  if (r.stop.why) {
    out.push(`${clean(r.stop.words)}: ${clean(r.stop.why)}${r.stop.code ? ` (the rule: ${clean(r.stop.code)})` : ''}`);
    if (r.stop.step) out.push(`  what to do: ${clean(r.stop.step)}`);
  } else out.push(`${clean(r.stop.words)}${r.stop.step ? `: ${clean(r.stop.step)}` : ''}`);
  out.push(`preset ${model.run.preset === 'autonomous' ? 'autonomous (yours; the project allows it)' : 'supervised'}${model.run.auto_approved ? `; ${model.run.auto_approved} plan${model.run.auto_approved === 1 ? '' : 's'} approved automatically` : ''}`);
  if (r.setting) out.push(`the host's setting: ${clean(r.setting)}`);
  if (r.costliest.length) out.push(`costliest steps: ${r.costliest.map((s) => `${clean(s.key)} ${clean(s.step)} (${s.turns} turns, ${s.tokens} tokens, ${s.minutes} min)`).join('; ')}`);
  if (r.usage.length) out.push(`usage: ${r.usage.map((u) => `${clean(u.key)} ${u.turns} turns, ${u.minutes} min, ${u.limit_share === null ? 'share incomplete' : `${u.limit_share}% of the week`}`).join('; ')}`);
  for (const j of r.judgement) out.push(`judgement model: ${clean(j.step)}${j.ticket ? ` (${clean(j.ticket)})` : ''}: ${clean(j.model ?? 'unknown')} on the ${clean(j.tier ?? '?')} tier${j.escalated_from ? `, escalated from ${clean(j.escalated_from)}` : j.flag ? ', outside the tier\'s usual family' : ''}`);
  if (r.template_gaps.length) out.push(`template gaps: ${r.template_gaps.map((g) => `${clean(g.template)} / ${clean(g.section)}: ${g.count}`).join('; ')} (mirai log)`);
  out.push(`red team: ${clean(r.red_team.state)}${r.red_team.claude_code ? ` (Claude Code ${clean(r.red_team.claude_code)})` : ''}`);
  if (r.merge_gate) out.push(`merge gate at the run's preflight: ${clean(r.merge_gate)}`);
  for (const n of r.notes) out.push(`note: ${clean(n)}`);
  return out;
}

// The team section's lines (56-31..56-34).
export function teamLines(model) {
  const t = model.team;
  if (!t) return [];
  const out = [];
  if (t.state === 'unreadable') out.push(`team: the host can't be read (${clean(t.why ?? 'unknown')})`);
  for (const e of t.epics_touching ?? []) out.push(`${clean(e.epic)} (${clean(e.owner ?? 'another developer')}) touches ${e.files_count} of your files: ${(e.files ?? []).map(clean).join(', ')}${e.files_count > (e.files ?? []).length ? ', …' : ''}`);
  for (const r of t.reviews ?? []) out.push(`${model.words.short} ${Number.isInteger(r.number) ? `${model.words.sign ?? ''}${r.number}` : ''} waits for your review: ${clean(r.title ?? '')}`.replace(/\s+:/, ':'));
  const n = (k, one, many = `${one}s`) => `${k ?? 0} ${(k ?? 0) === 1 ? one : many}`;
  const mr = model.words.short;
  if (t.totals) out.push(`team this week: ${n(t.totals.mrs_merged, mr)} merged via MIRAI, ${n(t.totals.tickets_landed, 'ticket')} landed, ${t.totals.tickets_merged ?? 0} merged, ${n(t.totals.epics_merged, 'epic')} merged`);
  for (const p of t.per_person ?? []) out.push(`  ${clean(p.owner)}: ${n(p.mrs_merged, mr)} merged, ${n(p.tickets_landed, 'ticket')} landed`);
  return out;
}
