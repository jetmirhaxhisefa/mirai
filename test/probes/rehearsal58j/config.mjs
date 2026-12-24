// The 58j proof (design/23, step 4): what every script here shares. Nothing here runs anything.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export { SAMPLE_SSH, U58J_BRANCH, U58J_BRANCHES } from '../rehearsal-r7/config.mjs';
export const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
export const HERE = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
export const KIND = 'u58j';
// The Claude Code the pilot's agents run (58j spec A.5): checked in every launch line.
export const CLAUDE = '2.1.339';

// The bar and the shape: 58j spec A.5, with the coordinator's answers of 2026-12-24 (18 to 20 tickets,
// 3 to 5 high-risk; at most 2 missing, whatever the number; the documents' size is only reported).
export const BAR = Object.freeze({ missing: 2, questions: 1, gaps: 5, sittingItems: 10 });
export const SHAPE = Object.freeze({ tickets: [18, 20], high: [3, 5], first: 1, chain: 4, screens: 6, endpoints: 6, database: 2 });
export const needed = (n) => n - BAR.missing;

export const LIMITS = Object.freeze({
  pollSeconds: 20,
  stallMinutes: 30, // no progress: the harness stops itself
  pauseHours: 6, // a pause MIRAI says it ends itself (usage, Docker) isn't a stall until then
  weekShare: 30, // percent of the week's usage (A.5)
  runHours: 30, // the whole watch
  turnMinutes: 45, // one session message
  terminalMinutes: 20, // one terminal command that starts no agent
  agentTerminalMinutes: 180, // one that does (an approval that starts Nora, Arlo or Tess)
  planningHours: 12,
  planningTurns: 90,
  standinMinutes: 10,
});

// The owner's side of the proof: the idea, his answer sheet, the scope steps, the end check, and the
// words that name the subject. They stay outside the repo until the run starts, so nobody who builds
// MIRAI reads them; owner.sha256 holds their checksums, so nobody changes them unnoticed.
export const OWNER_FILES = Object.freeze(['idea.md', 'answers.md', 'scope-steps.md', 'end-check.md', 'subject.txt']);
export const ownerDir = () => process.env.MIRAI_PROOF_OWNER ?? join(homedir(), '.mirai-58j-owner');
export const ownerFile = (name, dir = ownerDir()) => readFileSync(join(dir, name), 'utf8');
export const sha256 = (b) => createHash('sha256').update(b).digest('hex');
export const parseSums = (text) => Object.fromEntries(text.split('\n').filter(Boolean).map((l) => l.split(/\s+/).reverse()));
// The checksums, checked: throws when a file changed since they were written down.
export function ownerHashes({ dir = ownerDir(), sums = parseSums(readFileSync(join(HERE, 'owner.sha256'), 'utf8')) } = {}) {
  const now = Object.fromEntries(OWNER_FILES.map((f) => [f, sha256(ownerFile(f, dir))]));
  const changed = OWNER_FILES.filter((f) => now[f] !== sums[f]);
  if (changed.length) throw new Error(`changed since it was written down: ${changed.join(', ')} (${dir})`);
  return now;
}

// What the developer's session is told. No word of a proof, a sheet, or what went wrong before.
export const DONE = 'PLANNING-DONE';
export const BRIEF = `You work on this web app (a Laravel API in backend/, a React frontend in frontend/, browser tests in e2e/) for its product owner, through MIRAI, an agent workflow installed in this repo. Its guide: ${WT}/docs, start with quick-start.md, documents.md, design.md and tickets.md. Read nothing else outside this repo.

Take the owner's idea below to a ticket set that is ready for his approval, with MIRAI's own commands (/mirai-new, then what MIRAI names next). I pass your messages to the owner and bring back his answers.

Rules:
- Ask the owner through MIRAI's interview, one question per message, as its skill says. Never answer for him.
- MIRAI's agents write the documents and the tickets. You write only what MIRAI's skills give to the session (interview.md and the files beside it). Never edit a brief, a PRD, a design, an epic or a ticket.
- A step that needs a terminal: put the exact command on its own line as "TERMINAL: mirai …" and end your turn. The next message says what it printed. Never run one yourself.
- While MIRAI's run goes on, end your turn; you'll be told when it has ended.
- When the epic and its tickets wait for the owner's approval, stop. End with one line: "${DONE}: <the epic's key>". Don't start a run.

The owner's idea, in his words:

`;

export const RUN_BRIEF = `The epic is approved. When I type a /mirai command, pass it to MIRAI and tell me in one line what it answered. Do nothing else: no edits, no other command.`;
