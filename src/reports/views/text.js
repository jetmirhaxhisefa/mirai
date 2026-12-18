import { clean, itemLine, nextLine, restLines, sections, teamLines } from './common.js';

// Unit 56 (56-6, 56-8): the report's text view, for the terminal and the session. Pure: the model
// in, the text out. `short`: the first screen only (stdout is a terminal): the header, Needs you and
// Ready, then "the rest: mirai report" when the whole view passes 40 lines (mine).

export const FIRST_SCREEN = 40;

export function renderText(model, { short = false } = {}) {
  const out = [...model.header.lines.map(clean)];
  if (model.partial) out.push('the run is still going: this is the report so far');
  const body = [];
  for (const s of sections(model)) {
    const lines = [];
    for (const item of s.items) {
      lines.push(`  ${itemLine(item)}`);
      if (item.mr_shown) lines.push(`    ${clean(item.mr_shown)}${item.links?.diff ? ` (diff: ${clean(item.links.diff)})` : ''}`);
      if (item.links?.plan) lines.push(`    the plan: ${clean(item.links.plan)}`);
      if (item.command) lines.push(`    ${clean(item.command)}`);
    }
    if (s.id === 'rest') for (const l of restLines(model)) lines.push(`  ${l}`);
    if (!lines.length) lines.push(s.id === 'needs-you' ? '  nothing' : s.id === 'ready' ? '  nothing ready to merge' : '  nothing else');
    body.push({ id: s.id, lines: ['', s.title, ...lines] });
  }
  const team = teamLines(model);
  if (team.length) body.push({ id: 'team', lines: ['', 'Team', ...team.map((l) => `  ${l}`)] });
  const all = [...out, ...body.flatMap((b) => b.lines), '', nextLine(model)];
  if (short && all.length > FIRST_SCREEN) {
    const first = [...out, ...body.filter((b) => b.id === 'needs-you' || b.id === 'ready').flatMap((b) => b.lines), '', 'the rest: mirai report', '', nextLine(model)];
    return `${first.join('\n')}\n`;
  }
  return `${all.join('\n')}\n`;
}
