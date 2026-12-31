// The 58j proof (design/23, step 4): what every script here shares. Nothing here runs anything.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

import { SAMPLE_SSH, U58J_BRANCH, U58T_BRANCH } from '../rehearsal-r7/config.mjs';
import { probeHomes } from '../rehearsal-r7/token.mjs';

export { SAMPLE_SSH };
export const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
export const HERE = new URL('.', import.meta.url).pathname.replace(/\/$/, '');
// The Claude Code the pilot's agents run (58j spec A.5): checked in every launch line.
export const CLAUDE = '2.1.339';
// Full names: this Claude Code's own `sonnet` and `opus` still mean the 5.5 models.
export const MODELS = Object.freeze({ session: 'claude-sonnet-5-6', standin: 'claude-opus-5-6', reader: 'claude-opus-5-6', agents: ['claude-haiku-5-5', 'claude-sonnet-5-6', 'claude-opus-5-6'] });

// The bar and the shape: 58j spec A.5, with the coordinator's answers of 2026-12-24 (18 to 20 tickets,
// 3 to 5 high-risk; at most 2 missing, whatever the number; the documents' size is only reported).
export const BAR = Object.freeze({ missing: 2, questions: 1, gaps: 5, sittingItems: 10 });
export const needed = (n) => n - mode().missing;
// Bar 5's limit: 5 in the proof (18 to 20 tickets); in a smaller trial its share of 19, rounded down.
export const gapLimit = (n) => (mode().name === 'trial' ? Math.floor((BAR.gaps * n) / 19) : BAR.gaps);

// The two ways to run this folder. `proof`: the contract. `trial`: a small, open idea (trial/) through
// the same scripts with real agents, to find what breaks before the proof. It proves nothing about
// MIRAI: its set may have 2 to 8 tickets (6 until its own planning made 8 on 2026-12-25; cutting the scope would have cost Jet two approvals again), and it goes on when a ticket is stuck. A home's kind says
// which one it is, so a trial can't be taken for the proof.
export const MODES = Object.freeze({
  u58j: { name: 'proof', kind: 'u58j', branch: U58J_BRANCH, refs: 'r58j', missing: 2, endWhenLost: true, secret: true, realRedteam: true, shape: { tickets: [18, 20], high: [3, 5], first: 1, chain: 4, screens: 6, endpoints: 6, database: 2 } },
  u58t: { name: 'trial', kind: 'u58t', branch: U58T_BRANCH, refs: 'r58w', missing: 0, endWhenLost: false, secret: false, realRedteam: false, shape: { tickets: [2, 8], high: [0, 6], first: null, chain: 1, screens: 1, endpoints: 0, database: 0 } },
});
let current = MODES.u58j;
export const mode = () => current;
export function useMode(kind) {
  if (!MODES[kind]) throw new Error(`${kind} is neither the proof (u58j) nor its trial (u58t)`);
  current = MODES[kind];
  return current;
}
// A script's home, from its first argument: checked, its mode set, its temp folder in use.
export function openHome(args) {
  const [work] = probeHomes(args.slice(0, 1));
  const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
  useMode(meta.kind);
  process.env.TMPDIR = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8')).TMPDIR;
  return { work, meta };
}

export const LIMITS = Object.freeze({
  pollSeconds: 20,
  stallMinutes: 30, // no progress: the harness stops itself
  pauseHours: 6, // a pause MIRAI says it ends itself (usage, Docker) isn't a stall until then
  weekShare: 30, // percent of the week's usage (A.5)
  runHours: 30, // the whole watch
  turnMinutes: 45, // one session message
  terminalMinutes: 20, // one terminal command that starts no agent
  agentTerminalMinutes: 180, // one that does (an approval that starts Nora, Arlo or Tess)
  planningHours: 12, // without Jet's waits
  approvalHours: 14, // how long the planning waits for one approval of Jet's
  planningTurns: 90,
  idleTurns: 4,
  jetWaitMinutes: 5, // how long his command waits for the next visit before it lets him go
  dryMinutes: 10, // the approval opened with no answer: how long it may take to its first question
  standinMinutes: 10,
});

// The owner's side of the proof: the idea, his answer sheet, the scope steps, the end check, and the
// words that name the subject. They stay outside the repo until the run starts, so nobody who builds
// MIRAI reads them; owner.sha256 holds their checksums, so nobody changes them unnoticed.
export const OWNER_FILES = Object.freeze(['idea.md', 'answers.md', 'scope-steps.md', 'end-check.md', 'subject.txt']);
export const ownerDir = () => process.env.MIRAI_PROOF_OWNER ?? (mode().secret ? join(homedir(), '.mirai-58j-owner') : join(HERE, 'trial'));
export const ownerFile = (name, dir = ownerDir()) => readFileSync(join(dir, name), 'utf8');
export const sha256 = (b) => createHash('sha256').update(b).digest('hex');
export const parseSums = (text) => Object.fromEntries(text.split('\n').filter(Boolean).map((l) => l.split(/\s+/).reverse()));
// The checksums, checked: throws when a file changed since they were written down.
export function ownerHashes({ dir = ownerDir(), sums = mode().secret ? parseSums(readFileSync(join(HERE, 'owner.sha256'), 'utf8')) : null } = {}) {
  const now = Object.fromEntries(OWNER_FILES.map((f) => [f, sha256(ownerFile(f, dir))]));
  const changed = OWNER_FILES.filter((f) => sums && now[f] !== sums[f]);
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
- The decisions on the finished design and on the ticket set are the owner's alone. When MIRAI names them as the next step, open them and end your turn: I bring you his answers to all of them in one message. Record each one as he said it. Never record one that he didn't give.
- The owner signs in his own terminal. When MIRAI refuses to open an approval, I bring you what it said: take the step it names.
- The owner wants the full track, with a proper design.
- When the epic and its tickets wait for the owner's signature, with his decisions written in and read, stop. End with one line: "${DONE}: <the epic's key>". Don't start a run.

The owner's idea, in his words:

`;

export const RUN_BRIEF = `The epic is approved. When I type a /mirai command, pass it to MIRAI and tell me in one line what it answered. Do nothing else: no edits, no other command.`;
