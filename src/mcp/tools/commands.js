import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';

import { createRequest, readStatus, REQUEST_ID, writeStatus } from '../../agent/requests.js';
import { escapeInvisible } from '../../status/text.js';
import { startOf, workerGone } from './agents.js';
import { trustedConfig } from '../../trust/snapshot.js';

// `/mirai <command>` in your own Claude Code session (unit 21f): the commands that aren't gates run
// from the session as they do in your terminal, through this server and the detached worker
// (19c's), never by the session calling `mirai` itself (R3-C3). No allow rule is added: Claude
// Code asks you each time, as for start_agent, so a file that talks the session's model into a call
// shows you the prompt. The gates (approve, discard, unpark, your key and token) need your key and
// your typed confirmation: here they answer with the terminal command, and run nothing.

const TICKET = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
// Unit 58h (58h-5; F242): a run's id, for report (as `mirai report <run id>` takes it).
const RUN_ID = /^r-\d{8}-\d{6}-[0-9a-f]{4}$/;
const NAME = /^[a-z0-9][a-z0-9_-]{0,63}$/;
const CODE = /^[0-9a-f]{16}$/;
// An initiative: a folder under the docs root (unit 38).
const INITIATIVE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
// A Markdown file's path in the repo, relative to its top: no leading / or -, no .., no spaces
// or control characters (the worker passes it to `mirai` as one argument). No leading "." either,
// except the context files in .mirai/context/ (unit 40: the verifier checks three of them).
const FILE = /^(?![-/])(?!\.(?!mirai\/context\/))(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._@+/-]{1,300}\.md$/;
// Unit 39: an item's path in the repo (relative, no ".."), with an optional "#part" (a hook in a
// settings file, a server in .mcp.json), as the ledger names it.
const ITEM = /^(?![-/])(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._@+/-]{1,300}(?:#[A-Za-z0-9._-]{1,100})?$/;
// One line of your words (a summary, where an item goes): no line breaks or control characters.
const LINE = /^[^\u0000-\u001f\u007f]{1,300}$/;
const WORD = /^[A-Za-z0-9][A-Za-z0-9._|*()-]{0,99}$/;
// Unit 45b: a step, a tier or a model id, as a launch takes one (src/agent/run.js).
const MODEL_WORD = /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/;
const STAGE = /^(scan|migrate|context|connect|verify-app|finish)$/;
// Unit 55: a queue's names, epics and tickets, space-separated (up to 20).
const NAMES = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}(?: [A-Za-z0-9][A-Za-z0-9._-]{0,63}){0,19}$/;
// The arguments a command may take besides those it needs (unit 39's optional ones).
const OPTIONAL = Object.freeze(['as', 'role', 'event', 'matcher', 'server', 'service', 'place', 'summary', 'note', 'n', 'drop', 'answer', 'slug', 'supersedes', 'adr', 'question', 'pick', 'reason', 'hard', 'login', 'no_app', 'qa_commands', 'e2e_paths', 'by', 'doc', 'since', 'tools', 'control', 'size', 'set', 'replan']);
// Each command: the arguments it takes, and its argv for `mirai`. `quick`: answered at once (the
// tool waits for its worker, a few seconds); else it runs on and `mirai_status` follows it.
export const COMMANDS = Object.freeze({
  status: { quick: true, argv: () => ['status'] },
  // Unit 46: the inbox's list (the batch and the walk-through need your terminal).
  inbox: { quick: true, argv: () => ['inbox'] },
  lint: { quick: true, argv: () => ['lint'] },
  test: { needs: ['level'], argv: (a) => ['test', a.level] },
  baseline: { argv: () => ['baseline'] },
  'baseline show': { quick: true, argv: () => ['baseline', 'show'] },
  'redteam status': { quick: true, argv: () => ['redteam', 'status'] },
  'redteam show': { quick: true, argv: () => ['redteam', 'show'] },
  'branch verify': { quick: true, needs: ['ticket'], argv: (a) => ['branch', 'verify', a.ticket] },
  'sandbox show': { quick: true, argv: () => ['sandbox', 'show'] },
  version: { quick: true, argv: () => ['version'] },
  // Unit 57 (57-52, F182): --all, every command (56d-11's terminal flag).
  help: { quick: true, flags: ['all'], argv: (a) => ['help', ...(a.all ? ['--all'] : [])] },
  plan: { needs: ['ticket'], tty: true, argv: (a) => ['plan', a.ticket] },
  build: { needs: ['ticket'], flags: ['recheck'], tty: true, argv: (a) => ['build', a.ticket, ...(a.recheck ? ['--recheck'] : [])] },
  fix: { needs: ['ticket'], tty: true, argv: (a) => ['fix', a.ticket] },
  // Unit 24a: Rex's review, a step like fix (21f's rule: what isn't a gate runs from your session).
  review: { needs: ['ticket'], tty: true, argv: (a) => ['review', a.ticket] },
  // Unit 28 (Jet's standing rule: every command runs from the session unless it's a gate): the run;
  // its resume; a ticket's page; and ship, which signs nothing. Unit 29b/53 (C11, 55-41): with the
  // machine key here, the run signs MIRAI's records with it, as in your terminal, and reaches the
  // land; without it, it stops before the proofs (your key signs those, in your terminal).
  // Unit 55 (55-41): one ticket, or a queue: `names` (epics and tickets, space-separated) or `all`.
  // Unit 58i (58i-8, F241 A): the run's mode, `autonomous` or `supervised` (an epic runs autonomous
  // when your licence allows it; --all needs autonomous).
  run: { takes: ['ticket', 'names'], flags: ['all', 'autonomous', 'supervised'], tty: true, run: true, argv: (a) => ['run', ...(a.ticket ? [a.ticket] : []), ...(a.names ? a.names.split(' ') : []), ...(a.all ? ['--all'] : []), ...(a.autonomous ? ['--autonomous'] : []), ...(a.supervised ? ['--supervised'] : [])] },
  // Unit 55 (55-7): what a run would do, read-only.
  'run plan': { quick: true, takes: ['ticket', 'names'], flags: ['all'], argv: (a) => ['run', '--plan', ...(a.ticket ? [a.ticket] : []), ...(a.names ? a.names.split(' ') : []), ...(a.all ? ['--all'] : [])] },
  // Unit 55 (55-12): your autonomy's state, and turning it off (no key: it only takes autonomy away).
  autonomous: { quick: true, argv: () => ['autonomous'] },
  'autonomous off': { quick: true, takes: ['ticket'], argv: (a) => ['autonomous', 'off', ...(a.ticket ? [a.ticket] : [])] },
  // Unit 51o (F127): `over_reserve`, only after a reserve stop and the person's yes in this session
  // (the /mirai command file asks); the CLI refuses it from anywhere else.
  resume: { flags: ['abandon', 'over_reserve'], tty: true, run: true, argv: (a) => ['resume', ...(a.abandon ? ['--abandon'] : []), ...(a.over_reserve ? ['--over-reserve'] : [])] },
  // Unit 58i (58i-14, Jet's A): a parked ticket's retry, no key, once per cause and MIRAI build (3 at most); the next, and
  // --accept, --drop, --replan, stay the unpark gate's (your key, in your terminal).
  // Unit 58j (T5, F280): this repo's run stops after its step, or at once (`now`); no key, as Ctrl-C.
  stop: { quick: true, flags: ['now'], argv: (a) => ['stop', ...(a.now ? ['--now'] : [])] },
  // `replan`: another plan, with the session's one line on why (a value of its flag, so it can't be one).
  retry: { quick: true, needs: ['ticket'], opts: ['replan'], argv: (a) => ['retry', a.ticket, ...(a.replan ? [`--replan=${a.replan}`] : [])] },
  show: { quick: true, needs: ['ticket'], flags: ['full', 'json', 'docs'], argv: (a) => ['show', a.ticket, ...(a.full ? ['--full'] : []), ...(a.json ? ['--json'] : []), ...(a.docs ? ['--docs'] : [])] },
  // Unit 37: a type's template as the project's approved overlays render it (read-only). The
  // overlay list is `show` with ticket "overlays", as `show context` is.
  'show template': { quick: true, needs: ['type'], argv: (a) => ['show', 'template', a.type] },
  'show checklist': { quick: true, needs: ['type'], argv: (a) => ['show', 'checklist', a.type] },
  ship: { needs: ['ticket'], argv: (a) => ['ship', a.ticket] },
  // Read-only, or a draft for you to review (unit 28, the standing rule).
  // Unit 29c (decision 3): doctor and its safe repairs, from your session too.
  // Unit 47 (Scope 8): --night (may a night start? go or no-go) and --smoke (one tiny real launch,
  // about 30 s: past the quick wait, it runs on and mirai_status follows it).
  doctor: { quick: true, flags: ['fix', 'json', 'night', 'smoke'], argv: (a) => ['doctor', ...(a.fix ? ['--fix'] : []), ...(a.night ? ['--night'] : []), ...(a.smoke ? ['--smoke'] : []), ...(a.json ? ['--json'] : [])] },
  // Unit 29d: a ticket's MR on one screen (read-only here; the merge is a gate).
  'review-mr': { quick: true, needs: ['ticket'], flags: ['diff', 'json'], argv: (a) => ['review-mr', a.ticket, ...(a.diff ? ['--diff'] : []), ...(a.json ? ['--json'] : [])] },
  // Unit 29a: the last run's report, or the M1 rate (read-only; it saves a report not saved yet).
  // Unit 50: --qa, every QA run per ticket type (read-only).
  // Unit 58h (58h-5; F242): an earlier run's report, by its id (docs/report.md).
  report: { quick: true, takes: ['run_id'], flags: ['json', 'm1', 'qa'], argv: (a) => ['report', ...(a.run_id ? [a.run_id] : []), ...(a.json ? ['--json'] : []), ...(a.m1 ? ['--m1'] : []), ...(a.qa ? ['--qa'] : [])] },
  // Unit 56 (56-9): the metrics (read-only), and an escape: a bug found after a ticket passed (not a
  // gate: it records what you found, D-34). The page's link comes with /mirai report; no browser is
  // opened from the session.
  // Unit 56d (56d-5): --judged [--json | --md], the judged run (read-only).
  // Unit 57 (57-15): --cost-review [--set <marks file>], the cost review (read-only: it writes its
  // document to the store's private reports/ folder and prints the path).
  metrics: { quick: true, flags: ['json', 'm1', 'qa', 'week', 'all', 'judged', 'md', 'cost_review'], opts: ['since', 'tools', 'set'], argv: (a) => ['metrics', ...(a.week ? ['--week'] : []), ...(a.all ? ['--all'] : []), ...(a.since ? ['--since', a.since] : []), ...(a.json ? ['--json'] : []), ...(a.m1 ? ['--m1'] : []), ...(a.qa ? ['--qa'] : []), ...(a.tools ? ['--tools', a.tools] : []), ...(a.judged ? ['--judged'] : []), ...(a.md ? ['--md'] : []), ...(a.cost_review ? ['--cost-review'] : []), ...(a.set ? ['--set', a.set] : [])] },
  escape: { quick: true, takes: ['ticket'], flags: ['list'], opts: ['by', 'doc', 'note'], argv: (a) => ['escape', ...(a.ticket ? [a.ticket] : []), ...(a.list ? ['--list'] : []), ...(a.by ? ['--by', a.by] : []), ...(a.doc ? ['--doc', a.doc] : []), ...(a.note ? ['--note', a.note] : [])] },
  // Unit 56d (56d-1, 56d-4; K16): a judged mark, a skip before the start, an intervention, a control's
  // start (not gates: they sign nothing). Your minutes are yours to type: `judge --time` is a gate here
  // (it answers with the terminal command), and a control's --done refuses here, naming it.
  judge: {
    quick: true,
    takes: ['ticket', 'type'],
    flags: ['docs', 'skip', 'start', 'done'],
    opts: ['note', 'reason', 'control', 'size'],
    argv: (a) => (a.control
      ? ['judge', '--control', a.control, ...(a.start ? ['--start'] : []), ...(a.done ? ['--done'] : []), ...(a.size ? ['--size', a.size] : []), ...(a.type ? ['--type', a.type] : [])]
      : a.note ? ['judge', '--note', a.ticket, '--', a.note]
        : a.skip ? ['judge', '--skip', a.ticket, '--', a.reason]
          : ['judge', a.ticket, ...(a.docs ? ['--docs'] : [])]),
  },
  // Unit 45b: which model runs each step, and a change of one (it writes the project config or your
  // personal file and renders; it never commits). Not a gate: the change is a normal committed one.
  models: { quick: true, flags: ['json'], argv: (a) => ['models', ...(a.json ? ['--json'] : [])] },
  'models set': { quick: true, needs: ['target', 'value'], flags: ['mine', 'check'], argv: (a) => ['models', 'set', a.target, a.value, ...(a.mine ? ['--mine'] : []), ...(a.check ? ['--check'] : [])] },
  // Unit 61: the ADRs, their index, a new one from the template (it writes the repo's ADR folder
  // only), and the ones in force with their triggers. Approving one and marking one deprecated are
  // signed in your terminal (gates).
  adr: { quick: true, flags: ['json'], argv: (a) => ['adr', ...(a.json ? ['--json'] : [])] },
  'adr index': { quick: true, argv: () => ['adr', 'index'] },
  'adr new': { quick: true, takes: ['initiative'], opts: ['slug', 'supersedes'], argv: (a) => ['adr', 'new', a.slug, ...(a.initiative ? ['--initiative', a.initiative] : []), ...(a.supersedes ? ['--supersedes', a.supersedes] : [])] },
  'adr review': { quick: true, opts: ['adr'], argv: (a) => ['adr', 'review', ...(a.adr ? [a.adr] : []), '--list'] },
  // Unit 55 (55-23, 55-41): one "MIRAI: test" to each notification channel you set; it signs nothing.
  'notify test': { quick: true, argv: () => ['notify', 'test'] },
  'config check': { quick: true, argv: () => ['config', 'check'] },
  'config show': { quick: true, argv: () => ['config', 'show'] },
  protected: { quick: true, argv: () => ['protected'] },
  'trust check': { quick: true, argv: () => ['trust', 'check'] },
  // Unit 33: an epic's generated sections, from its ticket files; it writes the repo's docs only.
  'epic render': { quick: true, needs: ['file'], argv: (a) => ['epic', 'render', a.file] },
  // Unit 53 (53-23): the epic branch takes the integration branch's new commits (a clean merge only).
  'epic sync': { needs: ['ticket'], argv: (a) => ['epic', 'sync', a.ticket] },
  // Unit 34: the reader test of a document's summary; one short model run, recorded in the store.
  'reader-test': { needs: ['file'], argv: (a) => ['reader-test', a.file] },
  // Unit 40: the verifier's check of one document, an agent launch like review (21f's rule: what
  // isn't a gate runs from your session). It signs nothing and changes no file.
  verify: { needs: ['file'], tty: true, argv: (a) => ['verify', a.file] },
  // Unit 41 (Jet's re-check answers, 2026-11-23): Nora's run, which the session starts when the
  // interview is confirmed. Several agent launches and Vera's checks in one run, so the run's time
  // limit; it signs nothing (her documents still wait for your approval). Your requirements list,
  // numbered in place.
  write: { needs: ['initiative'], tty: true, run: true, argv: (a) => ['write', a.initiative] },
  requirements: { quick: true, needs: ['initiative'], argv: (a) => ['requirements', a.initiative] },
  // Unit 42 (Jet's re-check answers Q1–Q3 "A", 2026-11-24): the ticket planner's run, as Nora's:
  // several agent launches and Vera's checks in one run, so the run's time limit; it signs nothing
  // (the set still waits for your approval). With `one`, the one ticket /mirai ticket's short
  // interview asks for (the command file's step 0, then this).
  tickets: { needs: ['initiative'], flags: ['one'], tty: true, run: true, argv: (a) => ['tickets', a.initiative, ...(a.one ? ['--one'] : [])] },
  // Unit 64 (Scope 7): the architect's run, from your session (not a gate: it signs nothing).
  design: { needs: ['initiative'], opts: ['change'], tty: true, run: true, argv: (a) => ['design', a.initiative, ...(a.change ? ['--change', a.change] : [])] },
  // Unit 65b: the design explore step, from your session.
  'design explore': { quick: true, needs: ['initiative'], argv: (a) => ['design', a.initiative, '--explore'] },
  'design approve-questions': { quick: true, needs: ['initiative'], argv: (a) => ['design', a.initiative, '--approve-questions'] },
  'design research': { needs: ['initiative'], tty: true, run: true, argv: (a) => ['design', a.initiative, '--research'] },
  'design skip-research': { needs: ['initiative'], tty: true, run: true, argv: (a) => ['design', a.initiative, '--no-explore'] },
  'design decide': { quick: true, needs: ['initiative'], opts: ['question', 'pick', 'reason', 'hard'], argv: (a) => ['design', a.initiative, '--decide', a.question, '--pick', a.pick, ...(a.reason ? ['--reason', a.reason] : []), ...(a.hard ? ['--hard', a.hard] : [])] },
  // Unit 58j: the finished design's decisions, and the epic's, taken in your session: unsigned drafts, which
  // your approval shows and signs.
  'design decisions': { quick: true, needs: ['initiative'], argv: (a) => ['design', a.initiative, '--decisions'] },
  'tickets decisions': { quick: true, needs: ['initiative'], argv: (a) => ['tickets', a.initiative, '--decisions'] },
  'tickets decide': { quick: true, needs: ['initiative'], opts: ['question', 'pick'], argv: (a) => ['tickets', a.initiative, '--decide', a.question, '--pick', a.pick] },
  // Unit 42b: an investigation's run (not a gate: it signs nothing); --decide shows the finding and the
  // choices (1–3 are signed, in your terminal); --talk is choice 4's brief; --talk-log puts its log in
  // the ticket's Notes.
  investigate: { needs: ['ticket'], tty: true, run: true, argv: (a) => ['investigate', a.ticket] },
  'investigate decide': { quick: true, needs: ['ticket'], argv: (a) => ['investigate', a.ticket, '--decide'] },
  'investigate talk': { quick: true, needs: ['ticket'], argv: (a) => ['investigate', a.ticket, '--talk'] },
  'investigate talk-log': { quick: true, needs: ['ticket', 'file'], argv: (a) => ['investigate', a.ticket, '--talk-log', a.file] },
  // Jet's answer 3 (2026-11-24): a lone ticket fixed from the verifier's findings on it (/mirai ticket fix <KEY>).
  // With `answer` (Jet's answer to question 4): your answer to an open point in its Notes, one line.
  'ticket fix': { needs: ['ticket'], opts: ['answer'], tty: true, run: true, argv: (a) => ['tickets', 'fix', a.ticket, ...(a.answer ? ['--answer', a.answer] : [])] },
  // Unit 43: the chain for an initiative (its documents) or a ticket (its ACs to passing tests in the
  // gate's signed results); read-only, no model. `ticket` carries either name.
  trace: { quick: true, needs: ['ticket'], argv: (a) => ['trace', a.ticket] },
  detect: { argv: () => ['detect'] },
  // Unit 38: the docs merge request. Neither decides anything new: publish pushes the documents
  // as they are, and merge needs your signed approvals, not a typed key.
  // Unit 51j: or a lone ticket's key (`ticket`): its own docs merge request.
  'docs publish': { takes: ['initiative', 'ticket'], argv: (a) => ['docs', 'publish', a.initiative ?? a.ticket] },
  'docs merge': { takes: ['initiative', 'ticket'], argv: (a) => ['docs', 'merge', a.initiative ?? a.ticket] },
  // Unit 39: the guided setup's record (/mirai setup alone loads the mirai-setup skill, which calls
  // these), and mirai custom add. None is a gate: stage commits and approvals stay yours.
  setup: { quick: true, argv: () => ['setup', 'status'] },
  'setup status': { quick: true, argv: () => ['setup', 'status'] },
  'setup scan': { quick: true, argv: () => ['setup', 'scan'] },
  'setup decide': { quick: true, needs: ['path'], opts: ['place', 'drop', 'summary', 'note'], argv: (a) => ['setup', 'decide', a.path, ...(a.place ? ['--keep', a.place] : []), ...(a.drop ? ['--drop'] : []), ...(a.summary ? ['--summary', a.summary] : []), ...(a.note ? ['--note', a.note] : [])] },
  'setup review': { quick: true, argv: () => ['setup', 'review'] },
  'setup defer': { quick: true, needs: ['path'], argv: (a) => ['setup', 'defer', a.path] },
  'setup checklist': { opts: ['n'], argv: (a) => ['setup', 'checklist', ...(a.n ? ['--done', String(a.n)] : [])] },
  'setup start': { quick: true, needs: ['stage'], argv: (a) => ['setup', 'start', a.stage] },
  'setup done': { quick: true, needs: ['stage'], argv: (a) => ['setup', 'done', a.stage] },
  // Unit 49: setup's verify-app step and its refresh (the inbox's FYI names it): the map's script, the
  // read-only agent's draft, the skill rendered. Not a gate: you approve the map in your terminal.
  // `login` (stub or none) with `note`: your answer when it found no test user.
  // Unit 50: `no_app` (a project with no app: no map, [qa] app = false) and `qa_commands` (the
  // proposed QA commands you keep, or none); neither launches anything.
  // Unit 51: `e2e_paths` writes [testing] e2e_paths from the E2E level's test folder.
  'setup verify-app': { tty: true, opts: ['login', 'note', 'no_app', 'qa_commands', 'e2e_paths'], argv: (a) => ['setup', 'verify-app', ...(a.login ? ['--login', a.login] : []), ...(a.note ? ['--note', a.note] : []), ...(a.no_app ? ['--no-app'] : []), ...(a.qa_commands ? ['--qa-commands', a.qa_commands] : []), ...(a.e2e_paths ? ['--e2e-paths'] : [])] },
  'custom add': {
    quick: true, needs: ['path'], opts: ['as', 'role', 'event', 'matcher', 'server', 'service'],
    argv: (a) => ['custom', 'add', a.path, ...['as', 'role', 'server', 'service', 'matcher'].flatMap((k) => (a[k] ? [`--${k}`, a[k]] : [])), ...(a.event ? ['--hook', a.event] : [])],
  },
});

// Jet's standing rule (2026-11-12): every command also runs from your session, unless it's a gate
// (above) or here, with the reason. A test holds every command of the CLI to one of the three.
export const NOT_FROM_SESSION = Object.freeze({
  agent: 'its session form is the start_agent tool (19c)',
  hook: 'git runs it, never you or a session',
  log: 'its session form is the log_event tool, which marks a note, or your feedback on a ticket (29a), as the session\'s (15b)',
  session: 'its session form is the session_start and session_end tools (19c)',
  init: 'a session\'s copy of MIRAI can\'t bring a newer one, and it rewrites files in your work tree (21f)',
  render: 'it rewrites files in your work tree (21f)',
  'trust snapshot': 'MIRAI builds the trust root itself before every step',
  // Unit 54: the CI job runs it on the host; review-mr and merge run the same check here.
  'ci verify': 'the CI job runs it (mirai-verify) with the commits the host gives it; review-mr and merge run the same check before every merge',
  'ci tests': 'the optional test job runs it on the host',
});

// Unit 39 (P1's F7): a terminal step from a session registered in another Claude Code config
// carries that config, so what it touches (doctor's check, a session-server install) is the
// session's. A word a shell would split is quoted.
export function withConfig(policy, command) {
  const dir = policy?.claude_config;
  if (typeof dir !== 'string' || !dir || typeof command !== 'string') return command;
  const q = /^[A-Za-z0-9_./~@%+=:,-]+$/.test(dir) ? dir : `'${dir.replaceAll("'", "'\\''")}'`;
  return `CLAUDE_CONFIG_DIR=${q} ${command}`;
}

// The gates: never run here. Each answers with the command to type in your terminal.
export const GATES = Object.freeze({
  // Unit 51f (F33): never inside a Claude Code session, whose temp folder, PATH and SSH agent the
  // cases would see (false failures on the pilot).
  'redteam run': (a) => `mirai redteam run${a.kept ? ' --kept' : ''}   (in a terminal outside Claude Code, such as the Terminal app)`,
  approve: (a) => `mirai approve ${a.ticket ?? '<ticket>'} --file <the ticket's path>`,
  'approve --plan': (a) => `mirai approve ${a.ticket ?? '<ticket>'} --plan`,
  drop: (a) => `mirai drop ${a.ticket ?? '<ticket>'}`,
  discard: (a) => `mirai discard ${a.ticket ?? '<ticket>'}`,
  // Unit 24a: a dispute is settled either way, both signed, in your terminal.
  unpark: (a) => `mirai unpark ${a.ticket ?? '<ticket>'}   (the park interview, then re-plan, retry or drop; while a keyless move is free: /mirai retry ${a.ticket ?? '<ticket>'}, or with --replan "<why>"); or mirai unpark ${a.ticket ?? '<ticket>'} --retry   (or --replan, --drop; for a disputed finding you accept: mirai unpark ${a.ticket ?? '<ticket>'} --accept <finding-id>; for a package install you accept: mirai unpark ${a.ticket ?? '<ticket>'} --accept-deps)`,
  'redteam accept-blocker': () => 'mirai redteam accept-blocker <id> --note <why>',
  key: () => 'mirai key new',
  token: () => 'mirai token set',
  'session-server': () => 'mirai session-server install   (or remove)',
  // Unit 28 (decision 2): proofs are signed with your key, from your terminal only until row 29b.
  'gate record': (a) => `mirai gate record ${a.ticket ?? '<ticket>'}`,
  // Unit 29d (D-34): your merge is the gate; from your terminal only, the ticket key typed.
  merge: (a) => `mirai merge ${a.ticket ?? '<ticket>'}   (or mirai review-mr ${a.ticket ?? '<ticket>'} there, and answer m)`,
  // Unit 46: sending a built MR back is signed (your move, a granted round), so it's a gate too.
  'send-back': (a) => `mirai send-back ${a.ticket ?? '<ticket>'}   (or mirai review-mr ${a.ticket ?? '<ticket>'} there, and answer s)`,
  // Unit 46 (Scope 9): giving a branch to you and taking it back are signed, the ticket key typed.
  handover: (a) => `mirai handover ${a.ticket ?? '<ticket>'}`,
  handback: (a) => `mirai handback ${a.ticket ?? '<ticket>'} --kai   (or --rex-only, when you did all of it)`,
  // Unit 53 (53-33, 53-24): a restart and an accepted epic sync are signed, your key typed.
  restart: (a) => `mirai restart ${a.ticket ?? '<ticket>'}   (or --replan)`,
  'epic sync --accept': (a) => `mirai epic sync ${a.ticket ?? '<EPIC>'} --accept`,
  // Unit 54: what signs a decision with your key or merges MIRAI's own MRs, in your terminal.
  'ci setup': () => 'mirai ci setup   (or --tests: the optional test job too)',
  'key publish': () => 'mirai key publish',
  'key revoke': () => 'mirai key revoke <key-id> --reason retired|lost',
  'epic reattest': (a) => `mirai epic reattest ${a.ticket ?? '<EPIC>'}`,
  'review-mr --key': () => 'mirai review-mr --key <number>   (or --update, --ci for MIRAI\'s other own changes)',
  // Unit 55 (55-12): your standing opt-in is a decision, signed with your key, typed.
  'autonomous on': () => 'mirai autonomous on',
  // Unit 56d (A.2): your minutes are your own number; the session's model must not type it.
  'judge --time': (a) => `mirai judge --time ${a.ticket ?? '<ticket>'}`,
});

const refuse = (code, message) => ({ body: { outcome: 'refused', code, message }, isError: true });
const storeOf = (policy) => ({ dir: policy.store.dir, repoId: policy.store.repo_id });

// The arguments, checked: { command, ticket?, level?, recheck?, kept? } → { args } or { refused }.
export function checkCommand(args) {
  const command = args?.command;
  if (typeof command !== 'string' || (!Object.hasOwn(COMMANDS, command) && !Object.hasOwn(GATES, command))) return { refused: `command must be one of: ${[...Object.keys(COMMANDS), ...Object.keys(GATES)].join(', ')}` };
  const spec = COMMANDS[command] ?? { needs: [], flags: [] };
  const out = { command };
  // Unit 58h (58h-5; F242): a run id given as the ticket (the session's slip on the pilot) is the run id.
  if (command === 'report' && typeof args.ticket === 'string' && RUN_ID.test(args.ticket) && args.run_id === undefined) {
    const { ticket, ...rest } = args;
    args = { ...rest, run_id: ticket };
  }
  for (const k of Object.keys(args)) {
    if (k === 'command') continue;
    if (!['ticket', 'run_id', 'level', 'file', 'type', 'initiative', 'recheck', 'kept', 'confirm', 'abandon', 'over_reserve', 'full', 'json', 'docs', 'm1', 'qa', 'fix', 'diff', 'one', 'path', 'stage', 'target', 'value', 'mine', 'check', 'names', 'all', 'week', 'list', 'judged', 'md', 'skip', 'start', 'done', 'cost_review', 'now', ...OPTIONAL].includes(k)) return { refused: `${k} isn't an argument here` };
  }
  // Unit 45b: a step or a tier, and a tier or a model id.
  for (const k of ['target', 'value']) {
    if (args[k] === undefined) continue;
    if (typeof args[k] !== 'string' || !MODEL_WORD.test(args[k])) return { refused: `${k} must be a step, a tier or a model id` };
    out[k] = args[k];
  }
  // Unit 39's arguments.
  if (args.path !== undefined) {
    if (typeof args.path !== 'string' || !ITEM.test(args.path)) return { refused: 'path must be an item\'s path in the repo, relative to its top, such as .claude/skills/deploy or .claude/settings.json#hooks.PostToolUse.0' };
    out.path = args.path;
  }
  if (args.stage !== undefined) {
    if (typeof args.stage !== 'string' || !STAGE.test(args.stage)) return { refused: 'stage is one of scan, migrate, context, connect, verify-app, finish' };
    out.stage = args.stage;
  }
  for (const k of OPTIONAL) {
    if (args[k] === undefined) continue;
    if (!(spec.opts ?? []).includes(k)) return { refused: `${command} doesn't take ${k}` };
    if (k === 'drop') {
      if (typeof args.drop !== 'boolean') return { refused: 'drop is true or false' };
      if (args.drop) out.drop = true;
    } else if (k === 'login') {
      // Unit 49: your answer when setup found no test user.
      if (!['stub', 'none'].includes(args.login)) return { refused: 'login is stub or none' };
      out.login = args.login;
    } else if (k === 'no_app') {
      // Unit 50: setup verify-app --no-app (Decision 5).
      if (typeof args.no_app !== 'boolean') return { refused: 'no_app is true or false' };
      if (args.no_app) out.no_app = true;
    } else if (k === 'e2e_paths') {
      // Unit 51: setup verify-app --e2e-paths (Decision 2).
      if (typeof args.e2e_paths !== 'boolean') return { refused: 'e2e_paths is true or false' };
      if (args.e2e_paths) out.e2e_paths = true;
    } else if (k === 'qa_commands') {
      // Unit 50: the proposed QA commands you keep, by name (comma-separated), or none.
      if (typeof args.qa_commands !== 'string' || !/^(?:none|[a-z][a-z0-9-]{0,63}(?:,[a-z][a-z0-9-]{0,63}){0,19})$/.test(args.qa_commands)) return { refused: 'qa_commands is the proposed commands\' names, comma-separated, or none' };
      out.qa_commands = args.qa_commands;
    } else if (k === 'by') {
      // Unit 56 (56-21): who found the escape.
      if (!['qa', 'you', 'production'].includes(args.by)) return { refused: 'by is qa, you or production' };
      out.by = args.by;
    } else if (k === 'since') {
      if (typeof args.since !== 'string' || !/^\d{4}-\d\d-\d\d$/.test(args.since)) return { refused: 'since is a date, YYYY-MM-DD' };
      out.since = args.since;
    } else if (k === 'set') {
      // Unit 57 (57-15): the cost review's marks file, a .toml path (absolute, or from the project's top).
      if (typeof args.set !== 'string' || !/^(?:\/|~\/)?(?:[A-Za-z0-9._-]+\/){0,20}[A-Za-z0-9._-]+\.toml$/.test(args.set) || args.set.split('/').includes('..')) return { refused: 'set is the marks file\'s path, a .toml file' };
      out.set = args.set;
    } else if (k === 'n') {
      if (!Number.isInteger(args.n) || args.n < 1 || args.n > 50) return { refused: 'n is a checklist line\'s number' };
      out.n = args.n;
    } else if (typeof args[k] !== 'string' || !((k === 'place' || k === 'summary' || k === 'note' || k === 'answer' || k === 'reason' || k === 'replan') ? LINE : WORD).test(args[k])) return { refused: `${k} isn't a value MIRAI takes here` };
    else out[k] = args[k];
  }
  // Unit 33: a document's path in the repo (`epic render`), relative, a Markdown file.
  if (args.file !== undefined) {
    if (typeof args.file !== 'string' || !FILE.test(args.file)) return { refused: 'file must be a Markdown file\'s path in the repo, relative to its top, such as docs/mirai/due-dates/epic-due-dates.md' };
    out.file = args.file;
  }
  if (args.ticket !== undefined) {
    if (typeof args.ticket !== 'string' || !TICKET.test(args.ticket)) return { refused: 'ticket must be a ticket key' };
    out.ticket = args.ticket;
  }
  if (args.run_id !== undefined) {
    if (typeof args.run_id !== 'string' || !RUN_ID.test(args.run_id)) return { refused: 'run_id must be a run\'s id, such as r-20261114-124456-5474 (mirai status names the last one)' };
    out.run_id = args.run_id;
  }
  if (args.names !== undefined) {
    if (typeof args.names !== 'string' || !NAMES.test(args.names)) return { refused: 'names must be epic and ticket keys, space-separated, such as "SAMPLE-E1 SAMPLE-95"' };
    out.names = args.names;
  }
  if (args.level !== undefined) {
    if (typeof args.level !== 'string' || !NAME.test(args.level)) return { refused: 'level must be a test level or check name' };
    out.level = args.level;
  }
  if (args.type !== undefined) {
    if (typeof args.type !== 'string' || !NAME.test(args.type)) return { refused: 'type must be a document type\'s name, such as prd' };
    out.type = args.type;
  }
  if (args.initiative !== undefined) {
    if (typeof args.initiative !== 'string' || !INITIATIVE.test(args.initiative) || args.initiative === 'tickets') return { refused: 'initiative must be an initiative\'s folder name under the docs root, such as due-dates' };
    out.initiative = args.initiative;
  }
  for (const flag of ['recheck', 'kept', 'abandon', 'over_reserve', 'full', 'json', 'docs', 'm1', 'qa', 'fix', 'diff', 'one', 'mine', 'check', 'all', 'week', 'list', 'judged', 'md', 'skip', 'start', 'done', 'cost_review', 'now']) {
    if (args[flag] === undefined) continue;
    if (typeof args[flag] !== 'boolean') return { refused: `${flag} is true or false` };
    if (!(spec.flags ?? []).includes(flag)) return { refused: `${command} doesn't take ${flag}` };
    if (args[flag]) out[flag] = true;
  }
  if (!Object.hasOwn(GATES, command)) {
    for (const need of spec.needs ?? []) if (out[need] === undefined) return { refused: `${command} needs ${need}` };
    // Unit 55: run names one ticket, a queue (names) or all, exactly one of them.
    if (command === 'run' && [out.ticket, out.names, out.all].filter((x) => x !== undefined).length !== 1) return { refused: 'run needs ticket (one ticket), names (epics and tickets, space-separated) or all, one of them' };
    if (command === 'run plan' && out.all && (out.ticket || out.names)) return { refused: 'run plan takes names or all, not both' };
    for (const k of ['ticket', 'run_id', 'level', 'file', 'type', 'initiative', 'path', 'stage', 'target', 'value', 'names']) if (out[k] !== undefined && ![...(spec.needs ?? []), ...(spec.takes ?? [])].includes(k)) return { refused: `${command} doesn't take ${k}` };
    // Unit 51j: docs publish and docs merge name an initiative or a lone ticket, one of them.
    if ((command === 'docs publish' || command === 'docs merge') && (out.initiative === undefined) === (out.ticket === undefined)) return { refused: `${command} needs initiative (an initiative's folder) or ticket (a lone ticket's key), one of them` };
    // Unit 56d: judge is a mark (ticket), a skip (ticket, reason), a note (ticket, note) or a control
    // (control, start or done), exactly one of them.
    if (command === 'judge') {
      const shape = out.control !== undefined ? 'control' : out.note !== undefined ? 'note' : out.skip ? 'skip' : 'mark';
      if (shape === 'control' && (out.ticket !== undefined || out.note !== undefined || out.skip || out.docs || out.reason !== undefined || Boolean(out.start) === Boolean(out.done))) return { refused: 'judge with control takes start or done (and with start: size, type), nothing else' };
      if (shape !== 'control' && (out.start || out.done || out.size !== undefined || out.type !== undefined)) return { refused: 'start, done, size and type go with control' };
      if (shape !== 'control' && out.ticket === undefined) return { refused: 'judge needs ticket' };
      if (shape === 'note' && (out.skip || out.docs || out.reason !== undefined)) return { refused: 'judge with note takes ticket and note only' };
      if (shape === 'skip' && (out.reason === undefined || out.docs)) return { refused: 'judge with skip needs ticket and reason (one line), nothing else' };
      if (shape === 'mark' && out.reason !== undefined) return { refused: 'reason goes with skip' };
    }
    // Unit 61: adr new needs its slug.
    if (command === 'adr new' && out.slug === undefined) return { refused: 'adr new needs slug' };
    if (command === 'design decide' && (out.question === undefined || out.pick === undefined || (/^Q-/.test(out.question) && out.hard === undefined))) return { refused: 'design decide needs question (Q-n, or Decision-n or an ADR\'s id for a finished design), pick, and for a Q-n hard (yes or no)' };
    if (command === 'tickets decide' && (out.question === undefined || out.pick === undefined)) return { refused: 'tickets decide needs question (Q-n) and pick (the option\'s number, or recommended)' };
  }
  return { args: out };
}

export const miraiCommand = Object.freeze({
  name: 'mirai_command',
  description: 'Run one MIRAI command in this project, as `mirai <command>` in your terminal would (status, run, resume, show, plan, build, fix, review, ship, baseline, lint, test, redteam status, …). Approvals and your key and token are never run here: the answer is the terminal command to type. A long command runs on: follow it with mirai_status.',
  exclusive: false,
  contexts: Object.freeze(['interactive']),
  enabled: (policy) => Boolean(policy.tools.mirai_command),
  schema: () => ({
    type: 'object',
    properties: {
      command: { type: 'string', enum: [...Object.keys(COMMANDS), ...Object.keys(GATES)] },
      ticket: { type: 'string', pattern: TICKET.source, description: 'the ticket key, for plan, build, fix, review, run, show, ship, branch verify and the gates' },
      run_id: { type: 'string', pattern: RUN_ID.source, description: 'with report: an earlier run\'s id (r-YYYYMMDD-HHMMSS-xxxx), for its report; without it, the last run\'s (unit 58h)' },
      level: { type: 'string', pattern: NAME.source, description: 'the test level or check, for test' },
      names: { type: 'string', pattern: NAMES.source, description: 'with run or run plan: a queue of epics and tickets, space-separated, run in that order (unit 55)' },
      all: { type: 'boolean', description: 'with run or run plan: every ready ticket of the project (unit 55); with help: every command (unit 57)' },
      type: { type: 'string', pattern: NAME.source, description: 'a document type, for show template and show checklist (unit 37); with judge control start: story, bug or ui (unit 56d)' },
      initiative: { type: 'string', pattern: INITIATIVE.source, description: 'an initiative (its folder under the docs root), for docs publish and docs merge (unit 38), write and requirements (unit 41), tickets (unit 42), design (unit 64)' },
      file: { type: 'string', pattern: FILE.source, description: 'a document\'s path in the repo: the epic file for epic render (unit 33), the document for reader-test (unit 34) and verify (unit 40)' },
      recheck: { type: 'boolean', description: 'with build: MIRAI\'s checks again, no agent' },
      kept: { type: 'boolean', description: 'with redteam run: the command to type tests the Claude Code agents run now' },
      abandon: { type: 'boolean', description: 'with resume: give the stopped run up instead' },
      now: { type: 'boolean', description: 'with stop: end the agent that is working too, not only the run after its step' },
      autonomous: { type: 'boolean', description: 'with run: this run approves plans the always-wait list doesn\'t hold (needs the licence: mirai autonomous on and autonomous_allowed); --all needs it (unit 58i)' },
      supervised: { type: 'boolean', description: 'with run: every plan of this run waits for you, also for an epic (unit 58i)' },
      over_reserve: { type: 'boolean', description: 'with resume, only after a stop on the usage reserve and the person\'s yes to the question the /mirai command gives: the stopped run\'s ticket goes past the reserve (night_max and week_max still apply). Give no ticket: resume takes none' },
      full: { type: 'boolean', description: 'with show: every finding\'s text, the plan, the parking note whole' },
      json: { type: 'boolean', description: 'with show or report: as JSON' },
      docs: { type: 'boolean', description: 'with show: the initiative\'s documents (docs/mirai/<name>/), when the name is also a ticket (unit 32)' },
      m1: { type: 'boolean', description: 'with report: the M1 acceptance rate over every ticket merged or closed on the host' },
      qa: { type: 'boolean', description: 'with report: every QA run so far, per ticket type (unit 50)' },
      diff: { type: 'boolean', description: 'with review-mr: the whole diff of the code' },
      week: { type: 'boolean', description: 'with metrics: this week only (the usage window, else the last 168 hours) (unit 56)' },
      list: { type: 'boolean', description: 'with escape: every escape recorded (unit 56)' },
      judged: { type: 'boolean', description: 'with metrics: the judged run, per ticket pass or fail with the reason, the totals against the marks (unit 56d)' },
      md: { type: 'boolean', description: 'with metrics judged: Markdown with keys, numbers and codes only (unit 56d)' },
      skip: { type: 'boolean', description: 'with judge: skip a judged ticket before it starts, with reason (unit 56d)' },
      start: { type: 'boolean', description: 'with judge control: the control task starts now (unit 56d)' },
      done: { type: 'boolean', description: 'with judge control: done; your minutes are asked in your terminal (unit 56d)' },
      control: { type: 'string', pattern: '^[a-z0-9][a-z0-9_-]{0,63}$', description: 'with judge: a control task (a plain Claude Code task) by its name (unit 56d)' },
      size: { type: 'string', enum: ['S', 'M', 'L'], description: 'with judge control start: its size (unit 56d)' },
      since: { type: 'string', pattern: '^\\d{4}-\\d\\d-\\d\\d$', description: 'with metrics: from this date (YYYY-MM-DD) (unit 56)' },
      cost_review: { type: 'boolean', description: 'with metrics: the cost review of the judged tickets, written to the store\'s reports/ folder (unit 57)' },
      set: { type: 'string', pattern: '^(?:/|~/)?(?:[A-Za-z0-9._-]+/){0,20}[A-Za-z0-9._-]+\\.toml$', description: 'with metrics cost_review: the marks file (measurement-set.toml) (unit 57)' },
      tools: { type: 'string', pattern: WORD.source, description: 'with metrics: a launch id or a ticket key: its agent tool calls in order (unit 56)' },
      by: { type: 'string', enum: ['qa', 'you', 'production'], description: 'with escape: who found the bug after the ticket passed (unit 56)' },
      doc: { type: 'string', pattern: NAME.source, description: 'with escape: the document type at fault, such as prd (unit 56)' },
      one: { type: 'boolean', description: 'with tickets: the one lone ticket the folder\'s short interview asks for (unit 42)' },
      target: { type: 'string', pattern: MODEL_WORD.source, description: 'with models set: a step (verify) or a tier (standard) (unit 45b)' },
      value: { type: 'string', pattern: MODEL_WORD.source, description: 'with models set: the step\'s tier (deep) or the tier\'s model (claude-sonnet-5-5)' },
      mine: { type: 'boolean', description: 'with models set: your personal file, for your own launches' },
      check: { type: 'boolean', description: 'with models set: prove a model MIRAI doesn\'t know with one tiny real call' },
      fix: { type: 'boolean', description: 'with doctor: repair what\'s safe (a dead process\'s locks, the run state, the branch registry)' },
      night: { type: 'boolean', description: 'with doctor: may a night start? the night checks, then one smoke launch; go or no-go with the reasons (unit 47)' },
      smoke: { type: 'boolean', description: 'with doctor: one tiny real launch (Haiku, about 30 s) that checks the launch, one MCP call and one file read (unit 47)' },
      path: { type: 'string', pattern: ITEM.source, description: 'an item\'s path in the repo, for custom add, setup decide and setup defer (unit 39)' },
      stage: { type: 'string', enum: ['scan', 'migrate', 'context', 'connect', 'verify-app', 'finish'], description: 'a setup stage, for setup start and setup done' },
      no_app: { type: 'boolean', description: 'with setup verify-app: this project has no app to start (unit 50): records [qa] app = false, no map' },
      qa_commands: { type: 'string', description: 'with setup verify-app: the proposed QA commands you keep, by name, comma-separated, or none (unit 50)' },
      e2e_paths: { type: 'boolean', description: 'with setup verify-app: write [testing] e2e_paths from the E2E level\'s test folder, so only QA writes the E2E tests (unit 51)' },
      login: { type: 'string', enum: ['stub', 'none'], description: 'with setup verify-app: how a test logs in when it found no test user (unit 49): stub (with note: how) or none' },
      as: { type: 'string', pattern: WORD.source, description: 'with custom add: an agent\'s MIRAI agent (mirai-developer, mirai-reviewer, mirai-verifier, mirai-product-manager, mirai-ticket-planner) or skill; a hook\'s form: interactive, check or both' },
      role: { type: 'string', pattern: WORD.source, description: 'with custom add: an agent overlay\'s role' },
      event: { type: 'string', pattern: WORD.source, description: 'with custom add: a hook\'s event, such as PostToolUse' },
      matcher: { type: 'string', pattern: WORD.source, description: 'with custom add: the tools a hook matches, such as Edit|Write' },
      server: { type: 'string', pattern: WORD.source, description: 'with custom add of .mcp.json: the server' },
      service: { type: 'string', pattern: WORD.source, description: 'with custom add of a hook kept as a check: its compose service' },
      place: { type: 'string', description: 'with setup decide: the repo path a kept item is at now (the path custom add printed, or the item\'s own path where it may stay)' },
      note: { type: 'string', description: 'with escape: one plain line, kept in the journal only (unit 56); with judge: an author intervention on a judged ticket, one line (unit 56d); with setup decide: one line on what became of it, such as "used as a source for conventions-app.md" with drop; with setup verify-app --login stub: how a test logs in through the stub' },
      drop: { type: 'boolean', description: 'with setup decide: the item is dropped' },
      summary: { type: 'string', description: 'with setup decide: what the item does, from the research (one line)' },
      slug: { type: 'string', pattern: WORD.source, description: 'with adr new: the new ADR\'s file name after its number, such as reminder-queue (unit 61)' },
      supersedes: { type: 'string', pattern: WORD.source, description: 'with adr new: the accepted ADR it replaces, such as ADR-0003' },
      adr: { type: 'string', pattern: WORD.source, description: 'with adr review: one ADR\'s id; without it, every ADR in force' },
      answer: { type: 'string', pattern: LINE.source, description: 'with ticket fix: your answer to an open point in the ticket\'s Notes, in your words (one line, unit 42)' },
      change: { type: 'string', pattern: LINE.source, description: 'with design: a change to the approved design, in your words (one line, unit 65)' },
      question: { type: 'string', pattern: WORD.source, description: 'with design decide: the question, Q-n (unit 65b), or a finished design\'s Decision-n or ADR id (unit 58j); with tickets decide: Q-n' },
      pick: { type: 'string', pattern: WORD.source, description: 'with design decide: the option\'s letter, or arlo for his call; for an ADR yes or no; with tickets decide: the option\'s number. recommended: only when the person leaves a Decision-n, an ADR or a ticket decision to you; it is shown to them so' },
      reason: { type: 'string', pattern: LINE.source, description: 'with design decide: the owner\'s reason, in their words (one line; needed when an ADR is rejected); with judge skip: why the ticket is skipped (unit 56d)' },
      replan: { type: 'string', pattern: LINE.source, description: 'with retry: plan the parked ticket again instead, with one line on why another plan can work (a hint for the planner; it can\'t change the ticket or a gate)' },
      hard: { type: 'string', pattern: WORD.source, description: 'with design decide: yes or no, whether it is hard to reverse' },
      n: { type: 'integer', description: 'with setup checklist: a line you mark done' },
    },
    required: ['command'],
    additionalProperties: false,
  }),
  check: checkCommand,
  async run(args, ctx) {
    const { policy } = ctx;
    if (Object.hasOwn(GATES, args.command)) {
      return { body: { outcome: 'yours', command: args.command, run_in_your_terminal: withConfig(policy, GATES[args.command](args)), why: 'it needs your key and your typed confirmation, in a terminal: the model in this session can\'t give either' }, isError: false };
    }
    // Unit 51i (pilot F92): the commands run from the framework copy this server was registered
    // with; after an update that copy is old, so a command would run old code without a word.
    let branch = null;
    try {
      branch = trustedConfig(ctx.trust).git?.integration_branch ?? null;
    } catch {
      branch = null;
    }
    const behind = (ctx.deps?.sessionBehind ?? sessionBehind)(policy, { branch });
    if (behind) {
      return { body: { outcome: 'refused', code: 'session-behind', why: `${behind.why ?? `this session's MIRAI server runs MIRAI ${behind.registered}, the project has ${behind.project}`}: its commands would run the old code`, steps: [`1. in your terminal, in ${policy.checkout}: ${withConfig(policy, 'mirai session-server install')}`, '2. close this Claude Code session and start a new one (a session reads its server when it starts)', '3. run the command again'], run_in_your_terminal: withConfig(policy, 'mirai session-server install') }, isError: true };
    }
    const worker = join(policy.trust_dir, 'tree', '.mirai', 'framework', 'bin', 'agent-worker.js');
    if (!existsSync(worker)) return refuse('no-worker', 'this trust root\'s MIRAI has no worker');
    const claude = policy.tools.start_agent?.claude ?? '';
    let node;
    try {
      node = realpathSync(process.execPath);
    } catch {
      return refuse('no-node', 'node isn\'t where it was when the server started');
    }
    const store = storeOf(policy);
    const { id, token } = createRequest(store, { kind: 'command', ...args });
    const child = (ctx.deps.spawn ?? spawn)('/usr/bin/env', ['-i', `HOME=${policy.home}`, 'PATH=/usr/bin:/bin', ...(policy.claude_config ? [`CLAUDE_CONFIG_DIR=${policy.claude_config}`] : []), node, worker, policy.checkout, id, claude], { detached: true, stdio: ['pipe', 'ignore', 'ignore'], cwd: policy.checkout });
    child.on?.('error', (err) => writeStatus(store, id, { state: 'done', outcome: 'refused', why: `the worker didn't start: ${err.message}` }));
    // Only while it's still queued: a fast worker may already be running it (21f review).
    if (child.pid && ['queued', undefined].includes(readStatus(store, id)?.state)) writeStatus(store, id, { state: 'queued', pid: child.pid, started: startOf(child.pid) });
    child.stdin.on('error', () => {});
    child.stdin.end(`${token}\n`);
    child.unref();
    // A quick command's answer comes back at once (a few seconds at most).
    if (COMMANDS[args.command].quick) {
      const wait = ctx.deps.quickWaitMs ?? 20_000;
      const until = Date.now() + wait;
      while (Date.now() < until) {
        const s = readStatus(store, id);
        if (s?.state === 'done') return { body: shownStatus(s), isError: false };
        await new Promise((done) => setTimeout(done, 200));
      }
    }
    return { body: { request: id, state: 'running', command: args.command, next: 'call mirai_status with this request id now, and again after each answer until state is done or lost (the call waits for news itself)' }, isError: false };
  },
});

// A status for the session: strings stripped of invisible characters; the progress lines are 21e's
// filtered ones, and the output is MIRAI's own text for the command.
// Unit 51o (F128): the exit code stays in the status file for the logs, never in what the session
// gets: the state is in words (`outcome`, `result`, `report`).
const shown = (v) => (typeof v === 'string' ? escapeInvisible(v) : Array.isArray(v) ? v.map(shown) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, shown(x)])) : v);
function shownStatus(s) {
  return Object.fromEntries(Object.entries(s).filter(([k]) => k !== 'exit_code').map(([k, v]) => [k, shown(v)]));
}

// How long one mirai_status call waits for news, and how often it looks. Under Claude Code's own
// time limit for a tool call.
export const STATUS_WAIT_MS = 45_000;
const STATUS_POLL_MS = 500;

export const miraiStatus = Object.freeze({
  name: 'mirai_status',
  description: 'Where a command started by mirai_command stands: running (with its newest progress lines) or done (its state in words: outcome done, waiting, stopped or failed; result; and report, the end to show in the /mirai command\'s shape; its full output only if the person asks). While it runs, the call waits up to 45 seconds for something new, so call it again at once; never ask the person whether to keep checking.',
  exclusive: false,
  contexts: Object.freeze(['interactive']),
  enabled: (policy) => Boolean(policy.tools.mirai_status),
  schema: () => ({ type: 'object', properties: { request: { type: 'string', pattern: REQUEST_ID.source } }, required: ['request'], additionalProperties: false }),
  check(args) {
    return typeof args.request === 'string' && REQUEST_ID.test(args.request) ? { args: { request: args.request } } : { refused: 'request must be a request id from mirai_command' };
  },
  async run({ request }, ctx) {
    const read = () => {
      const s = readStatus(storeOf(ctx.policy), request);
      // Unit 51o: a lost command's end is reported in the same shape as any other.
      return s && ['queued', 'running'].includes(s.state) && workerGone(s) ? { ...s, state: 'lost', why: 'its worker is gone', outcome: 'failed', result: 'failed: its worker is gone', report: { state: 'failed: its worker is gone', happened: 'its worker is gone: the command stopped without an end', running: 'nothing', you: [], next: '' } } : s;
    };
    let s = read();
    if (!s) return refuse('unknown-request', `no request ${request} here`);
    // Unit 51f (F57): the call itself waits for news, so the session never has to pace its checks
    // (it can't sleep) or ask you whether to keep checking.
    const seen = JSON.stringify([s.state, s.lines ?? []]);
    const until = Date.now() + (ctx.deps.statusWaitMs ?? STATUS_WAIT_MS);
    while (['queued', 'running'].includes(s.state) && JSON.stringify([s.state, s.lines ?? []]) === seen && Date.now() < until && !ctx.closing?.aborted) {
      await new Promise((done) => setTimeout(done, STATUS_POLL_MS));
      s = read() ?? s;
    }
    const running = ['queued', 'running'].includes(s.state);
    return { body: { ...shownStatus(s), ...(running ? { next: 'still running, nothing for the person to do: call mirai_status again now with this request id (the call waits for news itself)' } : {}) }, isError: false };
  },
});

// Unit 51i (F92): { registered, project } versions when the framework this server was registered
// from is older than the checkout's (`.mirai/mirai.lock`'s framework hash), else null. A lock MIRAI can't
// read on either side says nothing: the command runs as before.
export function sessionBehind(policy, { branch = null, gitShow = defaultGitShow } = {}) {
  const parse = (text) => {
    try {
      const lock = JSON.parse(text);
      return typeof lock.framework_sha256 === 'string' ? { sha: lock.framework_sha256, version: String(lock.mirai_version ?? '?') } : null;
    } catch {
      return null;
    }
  };
  const read = (root) => {
    try {
      return parse(readFileSync(join(root, '.mirai', 'mirai.lock'), 'utf8'));
    } catch {
      return null;
    }
  };
  const mine = read(join(policy.trust_dir, 'tree'));
  // F275 (58i rehearsal, Jet's A): the project's MIRAI is the one installed on the integration
  // branch (its commit's lock, never the work tree, which may be on a ticket branch cut before an
  // update). Without the branch, or when git can't say, the work tree's lock as before (51i).
  const onBranch = branch ? gitShow(policy.checkout, `refs/heads/${branch}:.mirai/mirai.lock`) : null;
  const project = onBranch !== null ? parse(onBranch) : read(policy.checkout);
  if (!mine || !project || mine.sha === project.sha) return null;
  const parts = (v) => (/^\d+\.\d+\.\d+/.exec(v)?.[0] ?? '').split('.').map(Number);
  const [a, b] = [parts(mine.version), parts(project.version)];
  if (a.length !== 3 || b.length !== 3) return null;
  const older = a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
  if (older < 0) return { registered: mine.version, project: project.version };
  // The same version, another build (a branch build, a refresh between releases): only the
  // integration branch's lock can say it is the installed one; a work tree's older lock can't.
  if (older === 0 && onBranch !== null) return { registered: mine.version, project: project.version, why: `this session's MIRAI server runs another build of MIRAI ${mine.version} (framework ${mine.sha.slice(0, 12)}) than the one installed on ${branch} (${project.sha.slice(0, 12)})` };
  return null;
}

function defaultGitShow(cwd, spec) {
  try {
    return execFileSync('/usr/bin/git', ['show', spec], { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], env: { PATH: '/usr/bin:/bin', GIT_CONFIG_NOSYSTEM: '1' } });
  } catch {
    return null;
  }
}
