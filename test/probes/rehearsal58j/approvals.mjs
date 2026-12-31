// Jet's three approvals of an epic (24 December 2026): the brief and the PRD; the design (HLD, LLD, ADRs);
// the tickets with the start. He signs them himself, in his Terminal, with one command each time
// (jet.mjs). This file holds what the harness prepares for him and what it writes down: the page he reads,
// the command MIRAI asked for, and his minutes. Pure, but for the record's file.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

export const STAGES = Object.freeze({
  1: { name: 'the brief and the PRD', minutes: '10 to 15', read: 'Is this what you asked for? Is something missing, or in it that you never asked for? Who may do what?' },
  2: { name: 'the design: HLD, LLD and ADRs', minutes: '5 to 10', read: 'Read "Decisions for you" and each ADR. The rest is there to look things up.' },
  3: { name: 'the tickets and the start', minutes: '10 to 15', read: 'Read the high-risk tickets whole, and the titles of the others. Then the decisions MIRAI asks.' },
});
// Which of the three a document belongs to: null for one that isn't an epic's.
export function stageOf(path) {
  const n = basename(String(path));
  if (/^(brief|prd|business-change)\.md$/.test(n)) return 1;
  if (/^(hld|lld|tech-note)\.md$/.test(n) || /(^|\/)adrs?\//i.test(path) || /^adr-/i.test(n)) return 2;
  if (/^epic-.*\.md$/.test(n)) return 3;
  return null;
}

// What MIRAI's own screen will ask him at each stage, so nothing there surprises him.
const ASKS = {
  1: ['"accepted as is / edited / rejected?": `a` signs, `r` sends it back with one line.', '"type … to confirm": type the word it shows.', '"Next: the design questions … [y/N]" or "Start … now? [y/N]": press Enter. The planning goes on by itself.'],
  2: ['Each "Decision for you": a letter, or Enter for the one the design is written for.', 'Each ADR: Enter accepts it.', '"accepted as is / edited / rejected?": `a` signs.', '"type … to confirm": type the word it shows.', '"Start … now? [y/N]": press Enter.'],
  3: ['Decisions, if there are any: a number, Enter for the recommended one, or `all`. After them a fresh agent reads the set once more, up to half an hour. You may leave; that time isn\'t counted as yours.', '"accepted as is / edited / rejected, or go through the tickets …": `a` signs.', '"sign it with the set? [y/N]": `y`. This is the start: MIRAI then goes on with the normal-risk tickets without asking you.', '"packages to allow": press Enter.', '"type … to confirm": type the word it shows.'],
};
export function approvalPage({ stage, command, documents, contradictions = [], extra = [] }) {
  const s = STAGES[stage];
  return [
    `# Approval ${stage} of 3: ${s.name}`, '', `About ${s.minutes} minutes (a guess; your time is measured, so say at the end if you broke off).`, '',
    '## 1. Read', '', s.read, '', ...documents.map((d) => `- ${d.path} (${d.words} words)`), '', ...extra,
    '## 2. What the harness noticed', '', ...(contradictions.length ? ['It may contradict your answers here. Look at these first:', ...contradictions.map((c) => `- ${c}`)] : ['Nothing in it contradicts your answer sheet.']), '',
    `## 3. MIRAI's screen (\`${command}\`)`, '', ...ASKS[stage].map((a) => `- ${a}`), '',
  ].join('\n');
}

const file = (work) => join(work, 'results', 'approvals.json');
export const readApprovals = (work) => (existsSync(file(work)) ? JSON.parse(readFileSync(file(work), 'utf8')) : { waiting: null, done: [] });
export function writeApprovals(work, a) {
  mkdirSync(join(work, 'results'), { recursive: true });
  writeFileSync(file(work), `${JSON.stringify(a, null, 2)}\n`);
}
// His screens per approval, and his minutes in all: { screens: { 1: n, … }, total, minutes, more }. `more`:
// screens beyond the three (a refusal, or MIRAI asking for two documents one after the other).
export function ownerTime({ done }) {
  const screens = { 1: 0, 2: 0, 3: 0 };
  for (const d of done) screens[d.stage] += 1;
  return { screens, total: done.length, more: Object.values(screens).reduce((n, x) => n + Math.max(0, x - 1), 0), minutes: Math.round(done.reduce((n, d) => n + (Number(d.minutes?.own) || 0), 0) * 10) / 10 };
}
export const ownerTimeText = (t) => `Jet's approvals: ${t.total} screen(s) for the three approvals (${[1, 2, 3].map((n) => `${STAGES[n].name}: ${t.screens[n]}`).join('; ')}), ${t.minutes} minutes${t.more ? `; ${t.more} more than three` : ''}`;
