// Jet's three approvals of an epic (24 December 2026): the brief and the PRD; the design (HLD, LLD, ADRs);
// the tickets with the start. He signs them himself, in his Terminal, with one command each time
// (jet.mjs). Before the design's and the tickets' signature the same command puts MIRAI's open decisions to
// him (decisions.mjs). This file holds what the harness prepares for him and what it writes down: the page he
// reads, the command MIRAI asked for, and his minutes. And what follows from one of his screens (askApproval).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

export const STAGES = Object.freeze({
  1: { name: 'the brief and the PRD', minutes: '10 to 15', read: 'Is this what you asked for? Is something missing, or in it that you never asked for? Who may do what?' },
  2: { name: 'the design: HLD, LLD and ADRs', minutes: '5 to 10', read: 'Your decisions are taken already. Look at what you haven\'t read yet; the rest is there to look things up.' },
  3: { name: 'the tickets and the start', minutes: '10 to 15', read: 'Read the high-risk tickets whole, and the titles of the others.' },
});
// Which of the three a document belongs to: null for one that isn't an epic's.
export function stageOf(path) {
  const n = basename(String(path));
  if (/^(brief|prd|business-change)\.md$/.test(n)) return 1;
  if (/^(hld|lld|tech-note)\.md$/.test(n) || /(^|\/)adrs?\//i.test(path) || /^adr-/i.test(n)) return 2;
  if (/^epic-.*\.md$/.test(n)) return 3;
  return null;
}

// What MIRAI's own screen will ask him at each stage, so nothing there surprises him. No decision is asked there.
const SHOWN = 'It shows each of your decisions in words. A line with `!` is one that isn\'t the recommendation, or one that you left to MIRAI. Check that each is what you said. Answers you gave before the last change of the text are listed first, with their own title.';
const BACK = '`s` instead: back, to change an answer. Nothing is signed, and this command asks you which one.';
const TYPE = '"type … to confirm": type the word it shows. A typing error is asked again, five times; it never signs.';
const ASKS = {
  1: ['"accepted as is / edited / rejected?": `a` signs, `r` sends it back with one line.', TYPE],
  2: [SHOWN, '"accepted as is / edited / rejected?": `a` signs the design with its ADRs, `r` sends it back with one line.', BACK, TYPE],
  3: [SHOWN, 'Under each decision: the lines it took out (`-`) and wrote (`+`).', '"accepted as is / edited / rejected, or go through the tickets …": `a` signs.', BACK, '"sign it with the set? [y/N]": `y`. This is the start: MIRAI then goes on with the normal-risk tickets without asking you.', '"packages to allow": press Enter.', TYPE],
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

export function decisionsPage({ stage, initiative, read, items, change = false, note = null }) {
  return [
    `# Before approval ${stage} of 3: ${change ? 'change an answer' : `${items.length} decision${items.length === 1 ? '' : 's'} of yours on ${STAGES[stage].name}`}`, '',
    ...(note ? [note, ''] : []), change ? 'Nothing was signed. Press Enter at each answer that stays.' : 'Read this first, then answer below, one at a time:', '', ...read.map((p) => `- ${p}`), '',
    `Your answers go to MIRAI's session (${initiative}). They count only when you sign them on MIRAI's screen.`, '',
  ].join('\n');
}

// One approval, until something follows from it: { approved, reason }, { stopped }, or { message } for the
// session. `dry()` opens MIRAI's approval with no answer first, so he is called only for a screen that opens;
// MIRAI's refusal goes to the session. `visit()` calls him: { decision, reason, notes, code } or { stopped }.
// `decide()`: he pressed `s`; it asks him which answer changes.
export async function askApproval({ doc, res, dry, visit, decide, tries = 5 }) {
  for (let i = 0; i < tries; i += 1) {
    const d = await dry();
    if (d.stopped) return d;
    if (d.refused) {
      const was = res.refused ?? {};
      res.refused = { doc, text: d.refused, times: was.doc === doc && was.text === d.refused ? was.times + 1 : 1 };
      if (res.refused.times >= 3) {
        delete res.refused;
        return { stopped: `MIRAI refused the approval of ${doc} three times with the same words: ${d.refused.split('\n').at(-1).slice(0, 300)}` };
      }
      return { message: `The owner can't sign ${doc} yet. MIRAI refused to open its approval and said:\n${d.refused}\nTake the step it names, from here. (The owner answers his decisions through you.) Then go on until the approval is the next step again.` };
    }
    delete res.refused;
    const v = await visit();
    if (v.stopped) return v;
    if (v.decision) return { approved: v.decision !== 'rejected', reason: v.reason ?? null };
    if (v.notes) return { message: `The owner signed nothing. He left notes on tickets, in ticket-notes.md beside ${doc}. Take them through MIRAI (its tickets command) until the new set waits.` };
    if (v.code !== 0) continue; // broken off, or a typing error: MIRAI signed nothing, so he is asked again
    const c = await decide();
    if (c) return c;
  }
  return { stopped: `Jet's screen for ${doc} ended ${tries} times with no decision: look at why, then --continue asks him again` };
}

// A signature he gave while the planning was stopped is passed on once. Asked for the same document again, MIRAI
// wants a new one, also when its text is the same (F346): he is called.
export function firstTold(res, approval) {
  if (!approval || (res.told ??= []).includes(approval.seq)) return false;
  res.told.push(approval.seq);
  return true;
}

const file = (work) => join(work, 'results', 'approvals.json');
export const readApprovals = (work) => (existsSync(file(work)) ? JSON.parse(readFileSync(file(work), 'utf8')) : { waiting: null, done: [] });
export function writeApprovals(work, a) {
  mkdirSync(join(work, 'results'), { recursive: true });
  writeFileSync(file(work), `${JSON.stringify(a, null, 2)}\n`);
}
// His screens per approval, and his minutes in all: { screens: { 1: n, … }, total, minutes, more, answers }.
// `more`: screens beyond the three (a refusal, or MIRAI asking for two documents one after the other).
// `answers`: his visits for the decisions, which are no approval; their minutes count.
export function ownerTime({ done }) {
  const screens = { 1: 0, 2: 0, 3: 0 };
  const own = done.filter((d) => d.kind !== 'decisions');
  for (const d of own) screens[d.stage] += 1;
  return { screens, total: own.length, answers: done.length - own.length, more: Object.values(screens).reduce((n, x) => n + Math.max(0, x - 1), 0), minutes: Math.round(done.reduce((n, d) => n + (Number(d.minutes?.own) || 0), 0) * 10) / 10 };
}
export const ownerTimeText = (t) => `Jet's approvals: ${t.total} screen(s) for the three approvals (${[1, 2, 3].map((n) => `${STAGES[n].name}: ${t.screens[n]}`).join('; ')})${t.more ? `, ${t.more} more than three` : ''}; ${t.answers} time(s) for decisions; ${t.minutes} minutes in all`;
