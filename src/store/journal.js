import { join } from 'node:path';

import { StoreError } from '../cli/errors.js';
import { BRANCH } from '../config/config-schema.js';
import { validate } from '../config/schema.js';
import { NEVER_BLOCKING } from '../findings/findings.js';
import { ATTEMPT_CAUSES, TICKET, PARK_REASONS } from '../status/machines.js';
import { TICKET_ID } from '../status/ticket-file.js';
import { appendLine, appendLines, atomicWrite, jsonLine, lastJsonLine, readJsonLines, readPrivateFile, withLock } from './files.js';
import { appendRunLineRaw, newestRunLogSeq } from './run-log.js';
import { branchKeys } from '../sign/keys.js';
import { signObject, verifySigned } from '../sign/sign.js';

// The store journal (unit 05a; D-06): one append-only file of what happened in this repo, and
// one store-wide counter, `seq`, shared with the run logs (05b). Order comes from `seq` only;
// `ts` is for you to read. A number is taken under the journal lock, written to the counter,
// then the event is appended under the same lock, so file order is `seq` order. A crash in
// between leaves a gap, never a duplicate.
//
// Human lines (unit 06; D-17) are signed with your key: the whole line, seq included, so a
// signed line can't be edited or moved. They're verified on write and on every read against the
// public keys on the integration branch.

// Version 2 (unit 06) adds the `approval` event and signed human lines; version 3 (unit 15a)
// adds `by: "agent"` lines, written through MIRAI's MCP server; version 4 (unit 15b) adds
// `by: "session"` lines, from your own Claude Code sessions through the same server; version 5
// (unit 27a) adds `proofs` to `pushed` (MIRAI checked the proofs at that head before pushing it)
// and the MR's `number` and `url` to `mr_opened`; version 6 (unit 29a) adds the MR's final `head`
// and `merge_sha` to `mr_merged` (for M1), and the `feedback` event. Older lines read unchanged.
export const JOURNAL_SCHEMA_VERSION = 6;
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const ITEM = /^[A-Za-z0-9][A-Za-z0-9._/-]{0,127}$/;

const f = {
  ticket: { type: 'string', pattern: TICKET_ID, patternHint: 'a ticket key' },
  state: { type: 'enum', values: TICKET.states.filter((s) => !TICKET.derived.includes(s)) },
  park_reason: { type: 'enum', values: PARK_REASONS },
  branch: { type: 'string', pattern: BRANCH, patternHint: 'a branch name' },
  sha: { type: 'string', pattern: SHA, patternHint: 'a full commit id' },
  target: { type: 'enum', values: ['integration', 'epic'] },
  text: { type: 'string', pattern: /\S/, patternHint: 'some text' },
  path: { type: 'string', pattern: /^\//, patternHint: 'an absolute path' },
  pid: { type: 'integer', min: 1 },
};

// What a push is for (58j, S4; src/store/push.js).
const PUSH_FOR = Object.freeze(['start', 'ship', 'hand-over', 'rebase', 'epic-branch', 'epic-sync', 'epic-accept', 'epic-reattest', 'docs', 'ci-setup']);

// The journal event types, fixed in code (a test pins the list). `privileged` types are
// written only by MIRAI itself; `mirai log` (05b) may write the others.
export const EVENT_TYPES = Object.freeze({
  // `note` is in the line, so a signed move's note is signed too (unit 06).
  status_written: { privileged: true, human: true, fields: { ticket: f.ticket, state: f.state, park_reason: f.park_reason, note: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' } }, required: ['ticket', 'state'] },
  // `for` (58j, S4): the line written before each push, with what it is for (src/store/push.js); one
  // without it is ship's or a hand-over's, once the push is through, with its proofs.
  pushed: { privileged: true, fields: { ticket: f.ticket, branch: f.branch, sha: f.sha, proofs: { type: 'enum', values: ['pass'] }, for: { type: 'enum', values: PUSH_FOR } }, required: ['branch', 'sha'], check(e, report) {
    if (e.ticket === undefined && e.for === undefined) report('ticket', 'a push names its ticket, or what it is for');
  } },
  // Unit 53 (53-29): an epic's MR names the epic in `item` and no ticket (and `draft` while it is one).
  mr_opened: {
    privileged: true,
    fields: { ticket: f.ticket, head: f.sha, target: f.branch, number: { type: 'integer', min: 1 }, url: { type: 'string', pattern: /^https:\/\/[^\s"'<>\\]{1,500}$/, patternHint: 'an https URL' }, draft: { type: 'boolean' } },
    required: ['head', 'target'],
    check(e, report) {
      if ((e.ticket === undefined) === (e.item === undefined)) report('ticket', 'mr_opened names a ticket, or an epic in item (and no ticket)');
    },
  },
  // A merge into feature/<epic> names the epic, so `done` can be derived once the epic merges.
  // Unit 29a: the MR's final head and the commit the host merged it as (merge or squash), when
  // the host names them, so M1 can compare the code you merged with MIRAI's last push.
  // Unit 46 (K-2): `by_hand`: a taken-over ticket's MR you merged yourself on the host, seen by
  // `mirai inbox` or `mirai show` asking the host; still MIRAI's line (what the host said), never
  // yours. The ticket derives `done`, "finished by hand, no MIRAI proofs".
  mr_merged: {
    privileged: true,
    fields: { ticket: f.ticket, target: f.target, epic: f.ticket, head: f.sha, merge_sha: f.sha, by_hand: { type: 'boolean' } },
    required: ['ticket', 'target'],
    check(e, report) {
      if (e.by_hand === false) report('by_hand', 'by_hand is true when given');
      if (e.target === 'epic' && e.epic === undefined) report('epic', 'a merge into an epic branch needs epic');
      // Unit 53 (53-30): the epic merge writes one line per landed ticket, target integration, with its epic.
    },
  },
  // `restart` (58j): closed by MIRAI at your restart, so the ticket's next change request replaces it.
  mr_closed: { privileged: true, fields: { ticket: f.ticket, restart: { type: 'boolean' } }, required: ['ticket'] },
  epic_merged: { privileged: true, fields: { epic: f.ticket }, required: ['epic'] },
  // Unit 53: an epic's branch (`kind: 'epic'`, the epic in `ticket`) with the flow its record fixed.
  branch_registered: { privileged: true, fields: { branch: f.branch, creation_sha: f.sha, ticket: f.ticket, kind: { type: 'enum', values: ['epic'] }, flow: { type: 'enum', values: ['epic', 'direct'] } }, required: ['branch', 'creation_sha', 'ticket'] },
  branch_cleared: { privileged: true, fields: { branch: f.branch, creation_sha: f.sha, ticket: f.ticket }, required: ['branch', 'creation_sha', 'ticket'] },
  checkout_moved: { privileged: true, fields: { from: f.path, to: f.path }, required: ['from', 'to'] },
  lock_broken: { privileged: true, fields: { lock: f.text, pid: f.pid }, required: ['lock', 'pid'] },
  // Your decision on an item, signed (D-34, R-M18): the content hash binds it to the exact file.
  approval: {
    privileged: true,
    human: true,
    fields: {
      item: f.ticket,
      // A plan (unit 21a): `path` is its place in the store, `content_hash` its approvalHash (08b),
      // or, for a rejected plan with no frozen block, the hash of its whole text.
      // `merge` (unit 29d): you merged the ticket's MR from MIRAI; `path` is `mr/<number>` and
      // `content_hash` the code hash at the head you merged.
      // `brief` (unit 31), `prd` (unit 32): a document you approved; `path` is its file in the repo.
      // `epic` (unit 33): a ticket set; `path` and `content_hash` are the epic file's, and `files`
      // lists each of its ticket files with its hash, so one signed line covers every byte you
      // approved, and a later change to any of them needs a new approval. Unit 35: a `brief` line
      // may have `files` too, the interview it links, so a changed interview needs a new approval.
      // Unit 51j: so may a lone ticket's (`ticket`) line: the interview it links, which its docs
      // merge request carries with it.
      // `context` (unit 36): a context file in .mirai/context/ you approved as a whole; `path` is
      // the file, `file_type` its kind (business, journeys, conventions), `item` its id.
      // `overlay` (unit 37): a file in .mirai/custom/ you approved; `path` is its main file,
      // `files` the files it binds (a type overlay's template, an agent's text), and for a
      // replacement template `template_version` and `template_hash`, MIRAI's template then.
      // `business-change` (unit 41): a proposal to change business.md you approved, which MIRAI
      // applied; `files` holds business.md as it became, and the context line beside it, signed in
      // the same step, names the proposal (`proposal`).
      // `tech-note` (unit 62b): a technical note you approved, after its PRD.
      // `adr` (unit 61): an architecture decision record you accepted or rejected; MIRAI wrote the
      // status into the file first, so `content_hash` is of the file with it. A superseding ADR's
      // line lists the old one in `files`, as MIRAI marked it superseded, so one signature covers
      // both.
      // `finding` (unit 42b): an investigation's finding you approved (choice 1, after Vera's check);
      // `path` is the ticket file, `content_hash` its hash with the finding in it.
      // `qa` (unit 50): a QA pass you approved at the `qa` gate (gates.qa = human); `path` is the QA
      // record in the store (qa/<ticket>/r<n>.json), `content_hash` its hash.
      kind: { type: 'enum', values: ['ticket', 'plan', 'merge', 'brief', 'prd', 'epic', 'context', 'overlay', 'business-change', 'adr', 'tech-note', 'hld', 'lld', 'finding', 'qa', 'epic-merge'] },
      proposal: { type: 'string', pattern: /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\u0000-\u001f\u007f\\]{1,512}$/, patternHint: 'a path in the repo or the docs store' },
      template_version: { type: 'integer', min: 1 },
      template_hash: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' },
      // Unit 49: the feature map is approved too.
      file_type: { type: 'enum', values: ['business', 'journeys', 'conventions', 'feature-map'] },
      path: { type: 'string', pattern: /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\u0000-\u001f\u007f\\]{1,512}$/, patternHint: 'a path in the repo (a ticket) or in the store (a plan)' },
      content_hash: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' },
      decision: { type: 'enum', values: ['accepted', 'edited', 'rejected'] },
      reason: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      answered_after_s: { type: 'number', min: 0 },
      files: {
        type: 'array',
        items: {
          type: 'table',
          fields: {
            path: { type: 'string', pattern: /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\u0000-\u001f\u007f\\]{1,512}$/, patternHint: 'a path in the repo' },
            content_hash: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' },
          },
          required: ['path', 'content_hash'],
        },
        uniqueBy: 'path',
      },
      // Unit 34: the reader-test result you saw at approval (its hash in the store's record), on
      // the line of the document whose summary was tested: a brief on full, a PRD, an epic.
      reader_test: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' },
      // Unit 40: the verifier's result you saw at approval (its hash in the store's record), on the
      // line of a document she checks: a brief, a PRD, an epic, a context file you approve.
      verifier: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' },
      // Unit 44 (Scope 8): approved anyway with the verifier's must-fix findings open: each one's
      // fingerprint (its quote and its what), so the signed line names what you approved over.
      vera_open: { type: 'array', items: { type: 'string', pattern: /^fp-[0-9a-f]{16}$/, patternHint: 'fp-<16 hex>' } },
      // Unit 45 (decision 5): a ticket set's release mode, signed with the set: Tess's proposal from
      // the epic, or yours when you switched it (`release_reason`, your one line).
      release_mode: { type: 'enum', values: ['per-ticket', 'together'] },
      release_reason: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      // Unit 45 (decision 4): the tickets you dropped at this screen before signing (each also has
      // its ticket_decision line); the set signed is what was left.
      dropped: { type: 'array', items: f.ticket },
      // Unit 62b (Scope 6): a plan you accepted though it departs from the technical note: the D-n
      // it departs from ("none" when it cites none of them), with your reason in `reason`.
      departures: { type: 'array', items: { type: 'string', pattern: /^(?:D-[0-9]{1,4}|none)$/, patternHint: 'D-n' } },
      // Unit 58i (58i-13, F239): a ticket approved with its epic's set (the epic's id), signed in the
      // same step as the set's line: the ticket is ready-for-dev with no approval of its own.
      set: f.ticket,
    },
    required: ['item', 'kind', 'path', 'content_hash', 'decision', 'answered_after_s'],
    check(e, report) {
      if (e.reason !== undefined && e.decision === 'accepted' && e.departures === undefined) report('reason', 'a reason goes with edited or rejected only');
      if (e.departures !== undefined && (e.kind !== 'plan' || e.decision !== 'accepted' || e.reason === undefined)) report('departures', 'departures go with an accepted plan, with your reason');
      if (e.kind === 'epic' && e.files === undefined) report('files', 'an epic\'s approval lists its ticket files');
      // Unit 51j: a lone ticket's line binds the interview it links.
      if (e.files !== undefined && !['epic', 'brief', 'overlay', 'business-change', 'adr', 'ticket'].includes(e.kind)) report('files', 'files goes with an epic\'s, a brief\'s, an overlay\'s, a business change\'s, a superseding ADR\'s or a lone ticket\'s approval only');
      if (e.set !== undefined && (e.kind !== 'ticket' || e.decision === 'rejected')) report('set', 'set goes with a ticket accepted with its epic\'s set only');
      if (e.proposal !== undefined && e.kind !== 'context') report('proposal', 'proposal goes with a context file\'s approval only');
      if ((e.template_version !== undefined || e.template_hash !== undefined) && e.kind !== 'overlay') report('template_hash', 'template_version and template_hash go with an overlay\'s approval only');
      if (e.reader_test !== undefined && !['brief', 'prd', 'epic', 'hld'].includes(e.kind)) report('reader_test', 'reader_test goes with a document approved from its summary only');
      if ((e.kind === 'context') !== (e.file_type !== undefined)) report('file_type', 'file_type goes with a context file\'s approval, and only there');
      if (e.verifier !== undefined && !['brief', 'prd', 'epic', 'context', 'ticket', 'adr', 'tech-note', 'hld', 'lld', 'finding'].includes(e.kind)) report('verifier', 'verifier goes with a document the verifier checks only');
      if (e.vera_open !== undefined && e.verifier === undefined) report('vera_open', 'vera_open goes with the verifier result it comes from');
      if ((e.release_mode !== undefined || e.dropped !== undefined) && e.kind !== 'epic') report('release_mode', 'release_mode and dropped go with a ticket set\'s approval only');
      if (e.release_reason !== undefined && e.release_mode === undefined) report('release_reason', 'release_reason goes with the release mode it explains');
      if (e.kind === 'adr' && e.decision === 'edited') report('decision', 'an ADR is accepted or rejected');
      if (e.kind === 'adr' && e.decision === 'rejected' && e.reason === undefined) report('reason', 'a rejected ADR keeps your reason, so it isn\'t proposed again');
    },
  },
  // Your move on a stopped run (unit 28, decision 6): `mirai resume` (to running) or `--abandon`.
  // Signed from your terminal; from your session, MIRAI's line with the request the store confirmed.
  run_resumed: {
    privileged: true,
    human: true,
    fields: {
      run_id: { type: 'string', pattern: /^r-\d{8}-\d{6}-[0-9a-f]{4}$/, patternHint: 'a run id' },
      via: { type: 'enum', values: ['terminal', 'session'] },
      request: { type: 'string', pattern: /^q-\d{14}-[0-9a-f]{8}$/, patternHint: 'a request id' },
      abandon: { type: 'boolean' },
    },
    required: ['run_id', 'via'],
    check(e, report) {
      if ((e.via === 'session') !== (e.request !== undefined)) report('request', 'a resume from your session names its request, and only that one');
      if ((e.via === 'terminal') !== (e.by === 'human')) report('by', 'a resume from your terminal is yours, signed; one from your session is MIRAI\'s line');
    },
  },
  // Unit 46 (What's logged, 5): plans you approved together from the inbox, one line per batch
  // beside each plan's own signed approval.
  inbox_batch: { privileged: true, human: true, fields: { plans: { type: 'array', items: f.ticket }, count: { type: 'integer', min: 1 } }, required: ['plans', 'count'], check(e, report) { if (e.plans.length !== e.count) report('count', 'the count is the number of plans'); } },
  // Your words on how the work with an agent went (unit 29a, Jet's decision 3): signed from your
  // terminal (`human`), or your session's line (`session`); never an agent's (not in LOG_TYPES).
  feedback: { privileged: true, human: true, session: true, fields: { ticket: f.ticket, text: { type: 'string', pattern: /^(?=[^]*\S)[^\n\r]{1,2000}$/, patternHint: 'one line, up to 2,000 characters' } }, required: ['ticket', 'text'] },
  // Unit 38: an initiative's docs merge request. `item` is the initiative. `docs_published`: MIRAI
  // committed its folder on `branch`, pushed it at `head` and opened or updated the merge request
  // (`number`, `url`), with each file and its hash; `docs_merged`: MIRAI merged it at `head`, as
  // `merge_sha`, after your signed approvals.
  docs_published: {
    privileged: true,
    fields: {
      branch: f.branch, head: f.sha, number: { type: 'integer', min: 1 }, url: { type: 'string', pattern: /^https:\/\/[^\s"'<>\\]{1,500}$/, patternHint: 'an https URL' },
      files: { type: 'array', items: { type: 'table', fields: { path: { type: 'string', pattern: /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\u0000-\u001f\u007f\\]{1,512}$/, patternHint: 'a path in the repo' }, content_hash: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' } }, required: ['path', 'content_hash'] }, uniqueBy: 'path' },
    },
    required: ['item', 'branch', 'head', 'number', 'files'],
  },
  docs_merged: { privileged: true, fields: { number: { type: 'integer', min: 1 }, head: f.sha, merge_sha: f.sha }, required: ['item', 'number', 'head', 'merge_sha'] },
  // Unit 40 (Scope 8; decision 7): you rejected a document whose verifier result passed. `item` is
  // the document, `kind` its type, `path` its file, `note` the problem you named (your rejection's
  // reason), `verifier` the passed result's hash. MIRAI's line, next to your signed rejection;
  // recorded against the type for the review after the MVP (PM-06).
  verifier_miss: {
    privileged: true,
    fields: {
      kind: { type: 'enum', values: ['brief', 'prd', 'epic', 'business', 'journeys', 'conventions', 'adr', 'tech-note', 'hld', 'lld'] },
      path: { type: 'string', pattern: /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\u0000-\u001f\u007f\\]{1,512}$/, patternHint: 'a path in the repo or the docs store' },
      note: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      verifier: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' },
    },
    required: ['item', 'kind', 'path', 'verifier'],
  },
  // Unit 41 (Scope 7, 8): one of Nora's runs on an initiative (`item`): `running` when it starts,
  // then `done`, `paused` (her question in interview.md: `question_id` and `question`) or `failed`
  // (`why`). The end line carries the record: the document she was on, the rounds each check used,
  // her launches, the template gaps she logged, her tier and model. `mirai show <initiative>` reads
  // the last one; the inbox (46) lists it.
  nora_run: {
    privileged: true,
    fields: {
      run_id: { type: 'string', pattern: /^r-\d{8}-\d{6}-[0-9a-f]{4}$/, patternHint: 'a run id' },
      state: { type: 'enum', values: ['running', 'done', 'paused', 'failed'] },
      document: { type: 'enum', values: ['brief', 'prd'] },
      question_id: { type: 'string', pattern: /^Q-[0-9]{1,4}$/, patternHint: 'Q-n' },
      question: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      why: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      rounds: { type: 'table', fields: { lint: { type: 'integer', min: 0 }, verify: { type: 'integer', min: 0 }, reader: { type: 'integer', min: 0 } }, required: ['lint', 'verify', 'reader'] },
      launches: { type: 'integer', min: 0 },
      template_gaps: { type: 'integer', min: 0 },
      // The documents this run finished, and the interview's answers it started with ("Q-7:<hash>"): a
      // later answer or rejection of yours goes to her next run.
      finished: { type: 'array', items: { type: 'enum', values: ['brief', 'prd'] } },
      answers: { type: 'array', items: { type: 'string', pattern: /^Q-[0-9]+:[0-9a-f]{12}$/, patternHint: 'Q-n:<hash>' } },
      // What a done run left open after the last round, per document (P1's rerun, Jet's "A").
      open: { type: 'array', items: { type: 'table', fields: { document: { type: 'enum', values: ['brief', 'prd'] }, vera: { type: 'integer', min: 1 }, reader: { type: 'boolean' } }, required: ['document'] }, uniqueBy: 'document' },
      tier: { type: 'string', pattern: /^[a-z]{1,20}$/, patternHint: 'a tier' },
      model: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._:@/[\]-]{0,127}$/, patternHint: 'a model id' },
    },
    required: ['item', 'run_id', 'state'],
    check(e, report) {
      if ((e.state === 'paused') !== (e.question_id !== undefined)) report('question_id', 'a paused run names its question, and only a paused one');
      if (e.open !== undefined && e.state !== 'done') report('open', 'only a done run lists what it left open');
      if (e.state === 'running' && (e.rounds !== undefined || e.launches !== undefined)) report('rounds', 'a run that has just started has no record yet');
    },
  },
  // Unit 42 (Scope 9): one of the ticket planner's runs on an initiative (`item`; for a ticket asked
  // for by hand, the folder of its interview): `running`, then `done`, `paused` (set only: her
  // question in interview.md) or `failed`. `mode`: `set` (an epic and its tickets) or `one` (a lone
  // ticket, `ticket` its key). The end line carries the record, as nora_run's.
  tess_run: {
    privileged: true,
    fields: {
      run_id: { type: 'string', pattern: /^r-\d{8}-\d{6}-[0-9a-f]{4}$/, patternHint: 'a run id' },
      state: { type: 'enum', values: ['running', 'done', 'paused', 'failed'] },
      // Unit 42 (Jet's answer 3): `fix`, mirai tickets fix <KEY> on an existing lone ticket.
      mode: { type: 'enum', values: ['set', 'one', 'fix'] },
      ticket: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a ticket key' },
      question_id: { type: 'string', pattern: /^Q-[0-9]{1,4}$/, patternHint: 'Q-n' },
      question: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      why: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      rounds: { type: 'table', fields: { lint: { type: 'integer', min: 0 }, verify: { type: 'integer', min: 0 } }, required: ['lint', 'verify'] },
      launches: { type: 'integer', min: 0 },
      template_gaps: { type: 'integer', min: 0 },
      open: { type: 'table', fields: { vera: { type: 'integer', min: 1 } }, required: ['vera'] },
      tier: { type: 'string', pattern: /^[a-z]{1,20}$/, patternHint: 'a tier' },
      model: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._:@/[\]-]{0,127}$/, patternHint: 'a model id' },
    },
    required: ['item', 'run_id', 'state', 'mode'],
    check(e, report) {
      if ((e.state === 'paused') !== (e.question_id !== undefined)) report('question_id', 'a paused run names its question, and only a paused one');
      if (e.state === 'paused' && e.mode !== 'set') report('state', 'a lone ticket\'s run doesn\'t pause');
      if (e.open !== undefined && e.state !== 'done') report('open', 'only a done run lists what it left open');
      if (e.state === 'running' && (e.rounds !== undefined || e.launches !== undefined)) report('rounds', 'a run that has just started has no record yet');
    },
  },
  // Unit 64 (Scope 2): the architect's run on an initiative, as `tess_run`: one line when it starts,
  // one when it ends with its record. `document`: the one it ended on (hld, lld or tech-note).
  design_run: {
    privileged: true,
    fields: {
      run_id: { type: 'string', pattern: /^r-\d{8}-\d{6}-[0-9a-f]{4}$/, patternHint: 'a run id' },
      state: { type: 'enum', values: ['running', 'done', 'paused', 'failed'] },
      document: { type: 'enum', values: ['hld', 'lld', 'tech-note'] },
      // Unit 65 (decision 1): the early pause on a hard-to-reverse ADR, which your answer settles
      // without the PRD changing.
      hard: { type: 'boolean' },
      // Unit 65 (decision 4): a run with --change names the change.
      change: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      written: { type: 'array', items: { type: 'enum', values: ['hld', 'lld', 'tech-note'] } },
      question_id: { type: 'string', pattern: /^Q-[0-9]{1,4}$/, patternHint: 'Q-n' },
      question: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      why: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      rounds: { type: 'table', fields: { lint: { type: 'integer', min: 0 }, verify: { type: 'integer', min: 0 }, reader: { type: 'integer', min: 0 } }, required: ['lint', 'verify'] },
      launches: { type: 'integer', min: 0 },
      template_gaps: { type: 'integer', min: 0 },
      open: { type: 'table', fields: { vera: { type: 'integer', min: 1 }, reader: { type: 'boolean' } }, required: [] },
      tier: { type: 'string', pattern: /^[a-z]{1,20}$/, patternHint: 'a tier' },
      model: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._:@/[\]-]{0,127}$/, patternHint: 'a model id' },
    },
    required: ['item', 'run_id', 'state'],
    check(e, report) {
      if ((e.state === 'paused') !== (e.question_id !== undefined)) report('question_id', 'a paused run names its question, and only a paused one');
      if (e.open !== undefined && e.state !== 'done') report('open', 'only a done run lists what it left open');
      if (e.state === 'running' && (e.rounds !== undefined || e.launches !== undefined)) report('rounds', 'a run that has just started has no record yet');
    },
  },
  // Unit 65b (decision 1): you approved an initiative's design questions in your session (not a
  // signed gate): `sha` is research-questions.md's sha256 as approved, `questions` how many. The
  // research run takes the file only as approved.
  research_questions: {
    privileged: true,
    fields: {
      sha: { type: 'string', pattern: /^[0-9a-f]{64}$/, patternHint: 'a sha256' },
      questions: { type: 'integer', min: 1, max: 50 },
    },
    required: ['item', 'sha', 'questions'],
  },
  // Unit 65b (decisions 2 and 5): the design research run, as `design_run`: one line when it starts,
  // one when it ends. `questions_sha`: the approved list it answered; `research_sha`: research.md as
  // MIRAI checked it and copied it; the counts of its searches, fetches and suspicious pages.
  // `skipped`: you chose "no open questions" (--no-explore), recorded with no run.
  design_research: {
    privileged: true,
    fields: {
      run_id: { type: 'string', pattern: /^r-\d{8}-\d{6}-[0-9a-f]{4}$/, patternHint: 'a run id' },
      state: { type: 'enum', values: ['running', 'done', 'failed', 'skipped'] },
      questions_sha: { type: 'string', pattern: /^[0-9a-f]{64}$/, patternHint: 'a sha256' },
      research_sha: { type: 'string', pattern: /^[0-9a-f]{64}$/, patternHint: 'a sha256' },
      searches: { type: 'integer', min: 0 },
      fetches: { type: 'integer', min: 0 },
      suspicious: { type: 'integer', min: 0 },
      launches: { type: 'integer', min: 0 },
      why: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      tier: { type: 'string', pattern: /^[a-z]{1,20}$/, patternHint: 'a tier' },
      model: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._:@/[\]-]{0,127}$/, patternHint: 'a model id' },
    },
    required: ['item', 'state'],
    check(e, report) {
      if (e.state !== 'skipped' && e.run_id === undefined) report('run_id', 'a research run names its run');
      if (e.state === 'done' && e.research_sha === undefined) report('research_sha', 'a done research run names the research.md it checked');
      if (e.state === 'skipped' && (e.run_id !== undefined || e.research_sha !== undefined)) report('state', 'a skipped research step has no run');
    },
  },
  // Unit 50 (Decision 6): one QA run, for the evaluation that may later propose a skip switch. MIRAI's
  // line: the ticket's type, the run's number (`round`) and how many runs came before it at earlier
  // code (`rerun`), MIRAI's outcome (`verdict`: pass, fail, inconclusive, blocked; `app-down` when the
  // app didn't start and nothing was launched; `bad-verdict`), per criterion its surface, result,
  // the evidence kinds and (inconclusive) the cause, the issues counted by category and severity,
  // the launch (the run log's agent_run line carries its minutes, turns, tokens and cost) and its
  // run, and for a park its reason.
  qa_run: {
    privileged: true,
    fields: {
      ticket: f.ticket,
      run_id: { type: 'string', pattern: /^r-\d{8}-\d{6}-[0-9a-f]{4}$/, patternHint: 'a run id' },
      round: { type: 'integer', min: 1 },
      rerun: { type: 'integer', min: 0 },
      ticket_type: { type: 'string', pattern: /^[A-Za-z][A-Za-z0-9 ._-]{0,39}$/, patternHint: 'a ticket type' },
      verdict: { type: 'enum', values: ['pass', 'fail', 'inconclusive', 'blocked', 'app-down', 'bad-verdict'] },
      criteria: {
        type: 'array',
        items: {
          type: 'table',
          fields: {
            ac: { type: 'string', pattern: /^AC-[A-Za-z0-9][A-Za-z0-9._-]{0,63}?\.[0-9]+$/, patternHint: 'an AC id' },
            surface: { type: 'enum', values: ['screen', 'endpoint', 'internal'] },
            result: { type: 'enum', values: ['pass', 'fail', 'inconclusive'] },
            evidence_kinds: { type: 'array', items: { type: 'enum', values: ['test', 'screenshot', 'output'] } },
            cause: { type: 'enum', values: ['needs-command', 'unclear-ac', 'unreachable-data'] },
          },
          required: ['ac', 'surface', 'result', 'evidence_kinds'],
        },
      },
      issues: {
        type: 'array',
        items: {
          type: 'table',
          fields: {
            category: { type: 'enum', values: ['visual', 'functional', 'ux', 'content', 'performance', 'console', 'accessibility'] },
            severity: { type: 'enum', values: ['critical', 'high', 'medium', 'low'] },
            count: { type: 'integer', min: 1 },
          },
          required: ['category', 'severity', 'count'],
        },
      },
      launch: { type: 'string', pattern: /^[0-9]{14}-[0-9a-f]{8}$/, patternHint: 'a launch id' },
      launches: { type: 'integer', min: 0 },
      launch_ids: { type: 'array', items: { type: 'string', pattern: /^[0-9]{14}-[0-9a-f]{8}$/, patternHint: 'a launch id' } },
      reason: f.park_reason,
      why: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      // Unit 57 (57-55, F191): an inconclusive run that never opened a screen: MIRAI re-runs QA once
      // (the recovery map's `qa-no-screen-evidence`), so it names no park.
      no_screen_evidence: { type: 'boolean' },
    },
    required: ['ticket', 'round', 'rerun', 'verdict', 'criteria', 'issues', 'launches'],
    check(e, report) {
      // Unit 52 (52-7): blocked and app-down are environment faults, no longer parks; older lines keep
      // their reason `environment`.
      if (['inconclusive', 'bad-verdict'].includes(e.verdict) && e.reason === undefined && !(e.verdict === 'inconclusive' && e.no_screen_evidence === true)) report('reason', 'a QA run that parked names its park reason');
      if (['pass', 'fail'].includes(e.verdict) && e.reason !== undefined) report('reason', 'a QA pass or fail doesn\'t park');
      if (e.launches > 0 && e.launch === undefined) report('launch', 'a QA run with a launch names it');
    },
  },
  // Unit 51 (the spec's "What's logged"): one E2E authoring run of Ivy's, for the evaluation:
  // the ticket's type, the run's number on the ticket (`round`) and how many came before it at
  // earlier code (`rerun`), MIRAI's reading of her result (`result`: written, app-fail,
  // missing-selector, blocked; `no-e2e-level`, `app-down` and `bad-result` when MIRAI stopped it),
  // the journeys, files and tests it named, why it ran (`why`: new, checks-e2e-failed (J-1),
  // review-findings, after-fix), how many of Rex's findings it was sent (`findings_in`) and how many
  // journeys it proposed, the launch, and for a park its reason.
  e2e_run: {
    privileged: true,
    fields: {
      ticket: f.ticket,
      run_id: { type: 'string', pattern: /^r-\d{8}-\d{6}-[0-9a-f]{4}$/, patternHint: 'a run id' },
      round: { type: 'integer', min: 1 },
      rerun: { type: 'integer', min: 0 },
      ticket_type: { type: 'string', pattern: /^[A-Za-z][A-Za-z0-9 ._-]{0,39}$/, patternHint: 'a ticket type' },
      result: { type: 'enum', values: ['written', 'app-fail', 'missing-selector', 'blocked', 'no-e2e-level', 'app-down', 'bad-result', 'scope'] },
      journeys: { type: 'array', items: { type: 'string', pattern: /^J-[0-9]{1,4}$/, patternHint: 'a journey id' } },
      files: { type: 'array', items: { type: 'string', pattern: /^[^\n\r\0]{1,300}$/, patternHint: 'a path' } },
      tests: { type: 'integer', min: 0 },
      // Unit 56c (56c-9): `trace-e2e`, the trace found a Kind e2e row's test missing.
      // Unit 57 (57-50, F180): `plan-changed`, her last test was written for another plan.
      why: { type: 'enum', values: ['new', 'checks-e2e-failed', 'review-findings', 'after-fix', 'trace-e2e', 'plan-changed'] },
      findings_in: { type: 'integer', min: 0 },
      journey_proposals: { type: 'integer', min: 0 },
      launch: { type: 'string', pattern: /^[0-9]{14}-[0-9a-f]{8}$/, patternHint: 'a launch id' },
      launches: { type: 'integer', min: 0 },
      launch_ids: { type: 'array', items: { type: 'string', pattern: /^[0-9]{14}-[0-9a-f]{8}$/, patternHint: 'a launch id' } },
      reason: f.park_reason,
      note: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
    },
    required: ['ticket', 'round', 'rerun', 'result', 'why', 'launches'],
    check(e, report) {
      if (['no-e2e-level', 'bad-result', 'scope'].includes(e.result) && e.reason === undefined) report('reason', 'an E2E run that parked names its park reason');
      if (['written', 'app-fail', 'missing-selector'].includes(e.result) && e.reason !== undefined && e.reason !== 'disputed') report('reason', 'an E2E run that wrote its test, or sent a finding back, parks only on a dispute');
      if (e.launches > 0 && e.launch === undefined) report('launch', 'an E2E run with a launch names it');
    },
  },
  // Unit 42b: an investigation's run, as `design_research`: one line when it starts, one when it ends.
  // `web`: the ticket asked for a web launch (it ran first, seeing only the ticket); `finding_sha`:
  // finding.md as MIRAI linted it and wrote it into the ticket; the web launch's counts.
  investigation: {
    privileged: true,
    fields: {
      run_id: { type: 'string', pattern: /^r-\d{8}-\d{6}-[0-9a-f]{4}$/, patternHint: 'a run id' },
      state: { type: 'enum', values: ['running', 'done', 'failed'] },
      web: { type: 'boolean' },
      finding_sha: { type: 'string', pattern: /^[0-9a-f]{64}$/, patternHint: 'a sha256' },
      // `answer`: the Finding's first sentence, for mirai status and the run's report.
      answer: { type: 'string', pattern: /^[^\n\r]{1,300}$/, patternHint: 'one line' },
      commit: { type: 'string', pattern: /^[0-9a-f]{40}$/, patternHint: 'a commit' },
      searches: { type: 'integer', min: 0 },
      fetches: { type: 'integer', min: 0 },
      launches: { type: 'integer', min: 0 },
      why: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      tier: { type: 'string', pattern: /^[a-z]{1,20}$/, patternHint: 'a tier' },
      model: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._:@/[\]-]{0,127}$/, patternHint: 'a model id' },
    },
    required: ['item', 'run_id', 'state'],
    check(e, report) {
      if (e.state === 'done' && e.finding_sha === undefined) report('finding_sha', 'a done investigation names the finding it wrote');
      if (e.state === 'running' && e.launches !== undefined) report('launches', 'a run that has just started has no record yet');
      if (e.answer !== undefined && e.state !== 'done') report('answer', 'only a done investigation has an answer');
    },
  },
  // Unit 42b (Jet's decision 4): your choice after reading a finding, signed. `document`: Vera checks
  // it and you approve it (an `approval` of kind `finding`); `ticket`: Tess writes one lone ticket of
  // `ticket_type`, `new_ticket` its key once written; `nothing`: closed without a follow-up (the
  // ticket ends dropped); `talk`: a conversation in your session first, its log in the ticket's Notes.
  investigation_choice: {
    privileged: true,
    human: true,
    fields: {
      choice: { type: 'enum', values: ['document', 'ticket', 'nothing', 'talk'] },
      ticket_type: { type: 'string', pattern: /^[A-Za-z][A-Za-z0-9 ._-]{0,39}$/, patternHint: 'a ticket type' },
      new_ticket: { type: 'string', pattern: ITEM, patternHint: 'a ticket key' },
      finding_sha: { type: 'string', pattern: /^[0-9a-f]{64}$/, patternHint: 'a sha256' },
      note: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
    },
    required: ['item', 'choice', 'finding_sha'],
    check(e, report) {
      if (e.ticket_type !== undefined && e.choice !== 'ticket') report('ticket_type', 'only the choice "ticket" names a ticket type');
      if (e.new_ticket !== undefined && e.choice !== 'ticket') report('new_ticket', 'only the choice "ticket" names a new ticket');
    },
  },
  // Unit 44 (Scope 6): a decision a document's check found, sent to you as an interview question
  // (`decision_question`), and your answer to it (`decision_answer`). `item` is the document's id;
  // `version` its version (prd.md is 1, prd.v2.draft.md 2); `question_id` the interview's Q-n;
  // `fingerprint` the finding's (its quote and its what); `round` the check's round. They feed the
  // review's "Decision questions" row (design/13).
  decision_question: {
    privileged: true,
    fields: {
      initiative: { type: 'string', pattern: /^[a-z0-9][a-z0-9._-]{0,63}$/, patternHint: 'an initiative' },
      version: { type: 'integer', min: 1 },
      round: { type: 'integer', min: 0 },
      question_id: { type: 'string', pattern: /^Q-[0-9]{1,4}$/, patternHint: 'Q-n' },
      decision_type: { type: 'enum', values: ['scope', 'audience', 'money-legal', 'data-loss', 'hard-to-change', 'number', 'conflict', 'trade-off', 'unsure', 'other', 'invented', 'reopen'] },
      fingerprint: { type: 'string', pattern: /^fp-[0-9a-f]{16}$/, patternHint: 'fp-<16 hex>' },
      source: { type: 'enum', values: ['verifier', 'mirai', 'rounds-out', 'too-many'] },
      // Unit 58j (T3): what the agent chose by itself; such a line asks you nothing.
      choice: { type: 'string', pattern: /^(?=[^]*\S)[^\n\r]{1,300}$/, patternHint: 'one line, up to 300 characters' },
    },
    required: ['item', 'initiative', 'version', 'question_id', 'decision_type'],
  },
  decision_answer: {
    privileged: true,
    fields: {
      initiative: { type: 'string', pattern: /^[a-z0-9][a-z0-9._-]{0,63}$/, patternHint: 'an initiative' },
      version: { type: 'integer', min: 1 },
      question_id: { type: 'string', pattern: /^Q-[0-9]{1,4}$/, patternHint: 'Q-n' },
      answer_type: { type: 'enum', values: ['answered', 'vera-wrong', 'not-a-decision', 'left-open', 'reopen', 'go-on'] },
      fingerprint: { type: 'string', pattern: /^fp-[0-9a-f]{16}$/, patternHint: 'fp-<16 hex>' },
    },
    required: ['item', 'initiative', 'version', 'question_id', 'answer_type'],
  },
  // Unit 45 (Scope 4; decision 4): your decision on one ticket at a ticket set's approval, other than
  // keeping it: `drop` (MIRAI removed it), or `merge`, `split`, `change` (your note went to
  // ticket-notes.md for the ticket planner's next run). `item` is the initiative, `ticket` the key,
  // `epic` the epic's id, `round` the set's approval round (1 for the first screen). Signed: it is
  // yours. design/13 §2's "Ticket decisions" row is these lines.
  ticket_decision: {
    privileged: true,
    human: true,
    fields: {
      ticket: f.ticket,
      decision: { type: 'enum', values: ['drop', 'merge', 'split', 'change'] },
      reason: { type: 'string', pattern: /^(?=[^]*\S)[^\n\r]{1,500}$/, patternHint: 'one line' },
      epic: f.ticket,
      round: { type: 'integer', min: 1 },
    },
    required: ['item', 'ticket', 'decision', 'reason', 'epic', 'round'],
  },
  // Unit 65 (decision 4): a change to an approved design, once the architect's run is through: the
  // IDs it changed (D-n, LLD items, superseded ADRs) and the tickets citing them, unbuilt (back to the
  // ticket planner, with the change as her notes) and built (flagged for you).
  design_change: {
    privileged: true,
    fields: {
      run_id: { type: 'string', pattern: /^r-\d{8}-\d{6}-[0-9a-f]{4}$/, patternHint: 'a run id' },
      change: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      decisions: { type: 'array', items: { type: 'string', pattern: /^D-[0-9]{1,4}$/, patternHint: 'D-n' } },
      items: { type: 'array', items: { type: 'string', pattern: /^[CS]-[0-9]{1,4}$/, patternHint: 'C-n or S-n' } },
      adrs: { type: 'array', items: { type: 'string', pattern: /^[A-Za-z]{0,8}-?[0-9]{1,6}$/, patternHint: 'an ADR id' } },
      unbuilt: { type: 'array', items: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a ticket key' } },
      built: { type: 'array', items: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a ticket key' } },
    },
    required: ['item', 'run_id', 'change', 'decisions', 'items', 'adrs', 'unbuilt', 'built'],
  },
  // Unit 65 (decision 3): your answer at the design set's sitting. `item` is the initiative, `hld`
  // the HLD's id, `round` the sitting's; `ref` "Decision n" (an answer, with the option the HLD is
  // written for) or an ADR's id (`accept` or `reject` with your reason).
  design_decision: {
    privileged: true,
    human: true,
    fields: {
      hld: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/, patternHint: 'the HLD\'s id' },
      round: { type: 'integer', min: 1 },
      ref: { type: 'string', pattern: /^(?:Decision [0-9]{1,2}|[A-Za-z]{0,8}-?[0-9]{1,6})$/, patternHint: '"Decision n" or an ADR id' },
      decision: { type: 'enum', values: ['answer', 'accept', 'reject'] },
      answer: { type: 'string', pattern: /^[A-E]$/, patternHint: 'a letter' },
      written_for: { type: 'string', pattern: /^[A-E]$/, patternHint: 'a letter' },
      reason: { type: 'string', pattern: /^(?=[^]*\S)[^\n\r]{1,500}$/, patternHint: 'one line' },
    },
    required: ['item', 'hld', 'round', 'ref', 'decision'],
    check(e, report) {
      if (e.decision === 'answer' && (e.answer === undefined || e.written_for === undefined)) report('answer', 'an answer names the letter and the option the HLD is written for');
      if (e.decision === 'reject' && e.reason === undefined) report('reason', 'a rejected ADR has your reason');
    },
  },
  // Unit 61 (Scope 8): your review of an accepted ADR (`mirai adr review`, and the release record,
  // 60/67): `still-true`, or `deprecated` with your reason, which MIRAI wrote into the file first.
  // `item` is the ADR's id, `path` its file, `content_hash` its bytes as reviewed.
  adr_review: {
    privileged: true,
    human: true,
    fields: {
      path: { type: 'string', pattern: /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\u0000-\u001f\u007f\\]{1,512}$/, patternHint: 'a path in the repo' },
      content_hash: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' },
      verdict: { type: 'enum', values: ['still-true', 'deprecated'] },
      reason: { type: 'string', pattern: /^(?=[^]*\S)[^\n\r]{1,500}$/, patternHint: 'one line' },
    },
    required: ['item', 'path', 'content_hash', 'verdict'],
    check(e, report) {
      if (e.verdict === 'deprecated' && e.reason === undefined) report('reason', 'a deprecated ADR keeps your reason');
    },
  },
  // Unit 46 (What's logged 1, 2 and 4): your ruling on a park, one per unpark, signed. `park_seq`
  // is the parked status's seq, `move_seq` your signed move's (the proof a grant of rounds names).
  // `suggestion` is MIRAI's, and `suggestion_taken` whether your choice and rounds were it. For a
  // disputed, cap, repeat or bad-verdict park with a review finding still open (J-3), the dispute
  // cause: `cause_proposed` (the script's pick from the findings' history), `dispute_cause` (what
  // was kept), `cause_confirmed` (you saw it in your terminal; false from the flags), and per open
  // finding its first round, whether its cited lines changed since round 1, your ruling, whether a
  // test could have decided it and the document at fault. `missed_decision`: where a decision you
  // were asked here belonged earlier (a document path, or "plan").
  park_ruling: {
    privileged: true,
    human: true,
    fields: {
      ticket: f.ticket,
      park_seq: { type: 'integer', min: 1 },
      move_seq: { type: 'integer', min: 1 },
      park_reason: f.park_reason,
      choice: { type: 'enum', values: ['replan', 'retry', 'drop', 'accept'] },
      rounds: { type: 'integer', min: 1, max: 10 },
      note: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      suggestion: { type: 'enum', values: ['replan', 'retry', 'drop'] },
      suggested_rounds: { type: 'integer', min: 1, max: 10 },
      suggestion_taken: { type: 'boolean' },
      dispute_cause: { type: 'enum', values: ['reviewer-wrong', 'valid-not-fixed', 'fix-broke-other', 'new-finding-untouched-code', 'spec-unclear', 'scope-or-style', 'other'] },
      cause_proposed: { type: 'enum', values: ['reviewer-wrong', 'valid-not-fixed', 'fix-broke-other', 'new-finding-untouched-code', 'spec-unclear', 'scope-or-style', 'other'] },
      cause_confirmed: { type: 'boolean' },
      findings: {
        type: 'array',
        items: {
          type: 'table',
          fields: {
            id: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a finding id' },
            fingerprint: { type: 'string', pattern: /^[0-9a-f]{64}$/, patternHint: 'a finding fingerprint' },
            first_round: { type: 'integer', min: 1 },
            lines_changed: { type: 'boolean' },
            ruling: { type: 'enum', values: ['answered', 'reviewer-wrong', 'not-a-decision', 'left-open'] },
            test_could_decide: { type: 'boolean' },
            document_at_fault: { type: 'string', pattern: /^(?:none|(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\u0000-\u001f\u007f\\]{1,300})$/, patternHint: 'a document path and section, or none' },
          },
          required: ['id', 'fingerprint', 'first_round', 'ruling'],
        },
        uniqueBy: 'fingerprint',
      },
      missed_decision: { type: 'string', pattern: /^(?:plan|(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\u0000-\u001f\u007f\\]{1,300})$/, patternHint: 'a document path, or plan' },
    },
    required: ['ticket', 'park_seq', 'move_seq', 'park_reason', 'choice', 'suggestion', 'suggestion_taken'],
    check(e, report) {
      if (e.rounds !== undefined && !['retry', 'replan'].includes(e.choice)) report('rounds', 'rounds go with a retry or a re-plan only');
      if ((e.dispute_cause !== undefined) !== (e.cause_proposed !== undefined)) report('dispute_cause', 'a dispute cause comes with the script\'s proposal');
      if (e.dispute_cause !== undefined && !['disputed', 'cap', 'repeat', 'bad-verdict'].includes(e.park_reason)) report('dispute_cause', 'a dispute cause is for a disputed, cap, repeat or bad-verdict park only');
      if (e.findings !== undefined && e.dispute_cause === undefined) report('findings', 'the open findings go with a dispute cause');
    },
  },
  // Unit 46 (What's logged 3): a decision the park interview asked you (`park_question`, MIRAI's
  // line) and your answer to it (`park_answer`, signed: your words become a finding the developer
  // must apply). Keyed by the ticket and the park's seq; `question_id` the interview's Q-n.
  // `rounds_used` the ticket's rounds when asked; `repeat_of` the seq of an earlier question on the
  // same finding (its fingerprint), so repeated questions are counted.
  park_question: {
    privileged: true,
    fields: {
      ticket: f.ticket,
      park_seq: { type: 'integer', min: 1 },
      question_id: { type: 'string', pattern: /^Q-[0-9]{1,4}$/, patternHint: 'Q-n' },
      decision_type: { type: 'enum', values: ['scope', 'audience', 'money-legal', 'data-loss', 'hard-to-change', 'number', 'conflict', 'trade-off', 'unsure', 'other', 'invented'] },
      source: { type: 'enum', values: ['dispute', 'finding', 'plan'] },
      finding: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a finding id' },
      fingerprint: { type: 'string', pattern: /^[0-9a-f]{64}$/, patternHint: 'a finding fingerprint' },
      rounds_used: { type: 'integer', min: 0 },
      repeat_of: { type: 'integer', min: 1 },
    },
    required: ['ticket', 'park_seq', 'question_id', 'decision_type', 'source', 'fingerprint', 'rounds_used'],
  },
  park_answer: {
    privileged: true,
    human: true,
    fields: {
      ticket: f.ticket,
      park_seq: { type: 'integer', min: 1 },
      question_id: { type: 'string', pattern: /^Q-[0-9]{1,4}$/, patternHint: 'Q-n' },
      answer_type: { type: 'enum', values: ['answered', 'reviewer-wrong', 'not-a-decision', 'left-open'] },
      fingerprint: { type: 'string', pattern: /^[0-9a-f]{64}$/, patternHint: 'a finding fingerprint' },
      text: { type: 'string', pattern: /^(?=[^]*\S)[^\n\r]{1,1000}$/, patternHint: 'one line' },
    },
    required: ['ticket', 'park_seq', 'question_id', 'answer_type', 'fingerprint'],
    check(e, report) {
      if ((e.answer_type === 'answered') !== (e.text !== undefined)) report('text', 'your words go with an answer, and only there');
    },
  },
  // Unit 46 (Scope 4; What's logged 5): you sent a built ticket's MR back, signed. `status_seq`: your
  // signed built → in-progress move (the proof of its one granted round); `round`: the send-back's
  // number for this ticket; `findings`: every finding's id; `host_comments`: the host comments you
  // ticked, by their id and author and the finding each became (their text is the commenter's,
  // kept in the store's record, never in your signed line); `reviewer`: the reviewer's findings you
  // agreed with, sent back (unit 48).
  ticket_sent_back: {
    privileged: true,
    human: true,
    fields: {
      ticket: f.ticket,
      status_seq: { type: 'integer', min: 1 },
      round: { type: 'integer', min: 1 },
      findings: { type: 'array', items: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a finding id' } },
      host_comments: {
        type: 'array',
        items: {
          type: 'table',
          fields: {
            id: { type: 'string', pattern: /^(?:rc|ic|note)-[0-9]{1,20}$/, patternHint: 'a host comment id' },
            author: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9_.[\]-]{0,99}$/, patternHint: 'a host login' },
            finding: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a finding id' },
          },
          required: ['id', 'author', 'finding'],
        },
        uniqueBy: 'id',
      },
      reviewer: { type: 'array', items: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a finding id' } },
    },
    required: ['ticket', 'status_seq', 'round', 'findings'],
    check(e, report) {
      if (!e.findings?.length) report('findings', 'a send-back names at least one finding');
      for (const c of e.host_comments ?? []) if (!e.findings?.includes(c.finding)) report('host_comments', 'each ticked comment names the finding it became');
      for (const id of e.reviewer ?? []) if (!e.findings?.includes(id)) report('reviewer', 'each reviewer finding is one of the findings');
    },
  },
  // Unit 46 (What's logged, 5): `mirai handover` gave you the branch: the ticket, its branch, the
  // commit MIRAI's rules stop at (`at_sha`), the handover commit, and the hash of the signed
  // handover.json. `ticket_handed_back`: `mirai handback`: the mode, your range (`handover_sha..
  // head_sha`, `commits` of them), the owner-commits record's commit and hash, the ACs you ticked
  // (`--kai`) and your note, and (K-1) the protected paths your commits change that you signed as
  // yours by name (`accepted_protected`, `--accept-protected`; never there otherwise). Both
  // signed: they are your moves.
  ticket_handed_over: {
    privileged: true,
    human: true,
    fields: { ticket: f.ticket, branch: f.branch, at_sha: f.sha, handover_sha: f.sha, record_hash: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' }, from_state: { type: 'enum', values: ['in-progress', 'in-review', 'blocked', 'built'] } },
    required: ['ticket', 'branch', 'at_sha', 'handover_sha', 'record_hash'],
  },
  ticket_handed_back: {
    privileged: true,
    human: true,
    fields: {
      ticket: f.ticket,
      branch: f.branch,
      mode: { type: 'enum', values: ['kai', 'rex-only'] },
      handover_sha: f.sha,
      head_sha: f.sha,
      record_sha: f.sha,
      commits: { type: 'integer', min: 0 },
      acs: { type: 'array', items: { type: 'string', pattern: /^AC-[A-Za-z0-9][A-Za-z0-9._-]{0,63}?\.[0-9]+$/, patternHint: 'an AC id' } },
      note: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
      accepted_protected: { type: 'array', items: { type: 'string', pattern: /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\u0000-\u001f\u007f\\]{1,512}$/, patternHint: 'a path in the repo' } },
      record_hash: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' },
    },
    required: ['ticket', 'branch', 'mode', 'handover_sha', 'head_sha', 'record_sha', 'commits', 'acs', 'record_hash'],
    check(e, report) {
      if (e.mode === 'rex-only' && e.acs?.length) report('acs', 'ticked ACs go with --kai only');
      if (e.accepted_protected !== undefined) {
        if (!e.accepted_protected.length || e.accepted_protected.length > 100) report('accepted_protected', '1 to 100 paths, when given');
        if (new Set(e.accepted_protected).size !== e.accepted_protected.length) report('accepted_protected', 'each path once');
      }
    },
  },
  // Unit 47 (What's logged): `mirai doctor --night`'s answer, MIRAI's line: `go` or `no-go`, the
  // id of each night check that blocked (`blocking`), and the smoke launch (`smoke`: its outcome,
  // `smoke_launch` its launch id when one ran). Unit 55 reads it for the night's report.
  doctor_night: {
    privileged: true,
    fields: {
      outcome: { type: 'enum', values: ['go', 'no-go'] },
      blocking: { type: 'array', items: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,39}$/, patternHint: 'a doctor check id' } },
      smoke: { type: 'enum', values: ['pass', 'fail', 'not-run'] },
      smoke_launch: { type: 'string', pattern: /^[0-9]{14}-[0-9a-f]{8}$/, patternHint: 'a launch id' },
      // Unit 54 (56 clash C8): the merge gate's state as of this run's check (doctor's merge-gate item).
      merge_gate: { type: 'enum', values: ['enforced', 'advisory', 'not set up', 'waiting for the default branch', 'unknown'] },
    },
    required: ['outcome', 'blocking', 'smoke'],
    check(e, report) {
      if ((e.outcome === 'go') !== (e.blocking.length === 0)) report('blocking', 'a go has no blocking check, and a no-go names at least one');
      if (e.outcome === 'go' && e.smoke !== 'pass') report('smoke', 'a go needs the smoke launch passed');
    },
  },
  // Unit 48 (What's logged 2): your mark on one of the reviewer's `unnecessary` or `test-scope`
  // findings in `mirai review-mr`, signed: the finding's id (`finding`), fingerprint, category and
  // kind, `agree` or `disagree`, the review it's from (`review`) and its round, and `sent_back`: true
  // when it went into the send back you made from the review screen.
  finding_mark: {
    privileged: true,
    human: true,
    fields: {
      ticket: f.ticket,
      finding: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a finding id' },
      fingerprint: { type: 'string', pattern: /^[0-9a-f]{64}$/, patternHint: 'a finding fingerprint' },
      category: { type: 'enum', values: Object.keys(NEVER_BLOCKING) },
      kind: { type: 'enum', values: [...new Set(Object.values(NEVER_BLOCKING).flat())] },
      mark: { type: 'enum', values: ['agree', 'disagree'] },
      review: { type: 'integer', min: 1 },
      round: { type: 'integer', min: 1 },
      sent_back: { type: 'boolean' },
    },
    required: ['ticket', 'finding', 'fingerprint', 'category', 'kind', 'mark', 'review', 'round', 'sent_back'],
    check(e, report) {
      if (!(NEVER_BLOCKING[e.category] ?? []).includes(e.kind)) report('kind', 'the kind is one of its category\'s');
      if (e.sent_back && e.mark !== 'agree') report('sent_back', 'only a finding you agreed with is sent back');
    },
  },
  // Unit 48 (What's logged 3): one review session in `mirai review-mr`, MIRAI's line: the MR's
  // number (when known) and the head you reviewed, the active seconds, the idle seconds left out
  // (gaps over `idle_minutes` between keys), the keys pressed, and how it ended. A ticket's review
  // time is its sessions' sum until it merged; one reviewed before unit 48 has none (incomplete).
  review_time: {
    privileged: true,
    fields: {
      ticket: f.ticket,
      mr: { type: 'integer', min: 1 },
      head: f.sha,
      active_seconds: { type: 'integer', min: 0 },
      idle_seconds: { type: 'integer', min: 0 },
      keys: { type: 'integer', min: 0 },
      idle_minutes: { type: 'integer', min: 1, max: 60 },
      ended: { type: 'enum', values: ['merge', 'send-back', 'later', 'quit'] },
    },
    required: ['ticket', 'head', 'active_seconds', 'idle_seconds', 'keys', 'idle_minutes', 'ended'],
  },
  // Unit 53: MIRAI's own acts, signed with the machine key (`by: 'machine'`, never a decision of
  // yours): a land of a proven ticket into its epic branch (53-15), and an epic sync (53-23).
  // Unit 54 (What's logged; 54-27, 54-51, 54-57): the CI check before a merge: the host's
  // mirai-verify state and the local result, the first red rule, and a host error's reason.
  ci_checked: {
    privileged: true,
    fields: {
      item: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._/-]{0,250}$/, patternHint: 'a ticket, an epic or a branch' },
      mr: { type: 'integer', min: 1 },
      head: f.sha,
      host: { type: 'enum', values: ['green', 'red', 'pending', 'none', 'host-error'] },
      local: { type: 'enum', values: ['green', 'red'] },
      rule: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,39}$/, patternHint: 'a mirai-verify rule' },
      reason: { type: 'string', pattern: /^[^\n\r]{1,200}$/, patternHint: 'one line' },
      // The run log's `verify` line, here (What's logged): the MR's kind and how long the local check took.
      kind: { type: 'enum', values: ['human', 'ticket', 'handed-over', 'epic', 'update', 'ci', 'key', 'docs'] },
      ms: { type: 'integer', min: 0 },
    },
    required: ['item', 'head', 'host', 'local'],
  },
  // Unit 54 (54-44; M9 for 56): a red mirai-verify on a MIRAI-scoped MR's head.
  ci_bypass: {
    privileged: true,
    fields: { ticket: f.ticket, head: f.sha, rule: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,39}$/, patternHint: 'a mirai-verify rule' }, mr: { type: 'integer', min: 1 } },
    required: ['ticket', 'head', 'rule'],
  },
  // Unit 54 (54-55): a key published by `mirai key publish`, one line per key, both sharing the MR.
  key_published: {
    privileged: true,
    fields: { key_id: { type: 'string', pattern: /^k-[0-9a-f]{16}$/, patternHint: 'a key id' }, kind: { type: 'enum', values: ['human', 'machine'] }, mr: { type: 'integer', min: 1 } },
    required: ['key_id', 'kind', 'mr'],
  },
  landed: {
    privileged: true,
    machine: true,
    fields: { ticket: f.ticket, epic: f.ticket, mr: { type: 'integer', min: 1 }, head: f.sha, parent: f.sha, code_hash: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' }, proofs: { type: 'table', fields: { review: f.sha, gate: f.sha, qa: f.sha }, required: ['review', 'gate'] } },
    required: ['ticket', 'epic', 'mr', 'head', 'parent', 'code_hash', 'proofs'],
  },
  epic_synced: {
    privileged: true,
    machine: true,
    fields: { epic: f.ticket, from: f.sha, integration_sha: f.sha, merge_sha: f.sha, clean: { type: 'boolean' }, sync_proof: { type: 'string', pattern: /^\.mirai\/records\/[A-Za-z0-9._-]{1,64}\/sync-[1-9][0-9]{0,4}\/$/, patternHint: 'the sync proof folder' } },
    required: ['epic', 'from', 'integration_sha', 'merge_sha'],
  },
  // 53-23: the checks run once on an epic tip no ticket's checks ran on (a sync after the last land).
  epic_checked: { privileged: true, machine: true, fields: { epic: f.ticket, tip: f.sha, verdict: { type: 'enum', values: ['pass', 'fail', 'unknown'] } }, required: ['epic', 'tip', 'verdict'] },
  epic_branch_made: { privileged: true, fields: { epic: f.ticket, branch: f.branch, base_sha: f.sha, flow: { type: 'enum', values: ['epic', 'direct'] } }, required: ['epic', 'branch', 'base_sha', 'flow'] },
  // 53-20, 53-21: MIRAI's rebase of a ticket onto a moved base, and the one conflict attempt's round.
  rebased: { privileged: true, fields: { ticket: f.ticket, from_parent: f.sha, to_parent: f.sha, old_head: f.sha, new_head: f.sha, clean: { type: 'boolean' }, patch_same: { type: 'boolean' }, pushed: { type: 'boolean' } }, required: ['ticket', 'from_parent', 'to_parent', 'old_head', 'new_head', 'clean', 'patch_same'] },
  // Unit 58i (58i-14): a retry from your session, with no key, once per cause: the park (its status
  // seq, reason and cause), the MIRAI that ran (absent in older lines), the move it made, and the run that stays alive, if one does.
  // Unit 58j (P4): what the fresh agent's check of one plan said: how many faults it has, the ticket
  // it waits for, and why it ran (right after the plan, or because the epic moved under it).
  plan_check: {
    privileged: true,
    fields: {
      ticket: f.ticket, result: { type: 'enum', values: ['pass', 'no', 'needs', 'unusable'] }, round: { type: 'integer', min: 1 }, cause: { type: 'enum', values: ['plan', 'epic-moved'] }, commit: f.sha, plan_sha256: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' },
      faults: { type: 'integer', min: 0 }, needs: f.ticket,
    },
    required: ['ticket', 'result', 'round', 'cause', 'commit', 'plan_sha256', 'faults'],
    check(e, report) {
      if ((e.result === 'needs') !== (e.needs !== undefined)) report('needs', 'the ticket it waits for goes with the result "needs", and only with it');
    },
  },
  // F382: what one fresh agent decided about a finding the developer disputes, in place of your `unpark`:
  // MIRAI's record of an agent's decision, never yours. `owner`: it left it to you.
  dispute_judged: {
    privileged: true,
    fields: {
      ticket: f.ticket,
      finding: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a finding id' },
      fingerprint: { type: 'string', pattern: /^[0-9a-f]{64}$/, patternHint: 'a finding fingerprint' },
      source: { type: 'enum', values: ['review', 'qa', 'e2e'] },
      ruling: { type: 'enum', values: ['stands', 'dropped', 'owner'] },
      decided_by: { type: 'enum', values: ['agent'] },
      launch: { type: 'string', pattern: /^[0-9]{14}-[0-9a-f]{8}$/, patternHint: 'a launch id' },
      why: { type: 'string', pattern: /^[^\n\r]{1,500}$/, patternHint: 'one line' },
    },
    required: ['ticket', 'finding', 'fingerprint', 'source', 'ruling', 'decided_by', 'launch', 'why'],
  },
  // Unit 58j (S3): a ticket's new attempt: why, and the name its old branch is kept under (F309).
  attempt_started: { privileged: true, fields: { ticket: f.ticket, attempt: { type: 'integer', min: 2 }, cause: { type: 'enum', values: ATTEMPT_CAUSES }, kept_as: f.branch }, required: ['ticket', 'attempt', 'cause'] },
  session_retried: { privileged: true, fields: { ticket: f.ticket, park_seq: { type: 'integer', min: 1 }, move_seq: { type: 'integer', min: 1 }, park_reason: f.park_reason, cause: { type: 'string', pattern: /^[A-Za-z0-9_:,.-]{1,200}$/, patternHint: 'a park\'s cause' }, framework: f.sha, run_id: { type: 'string', pattern: /^r-\d{8}-\d{6}-[0-9a-f]{4}$/, patternHint: 'a run id' } }, required: ['ticket', 'park_seq', 'move_seq', 'park_reason'] },
  rebase_grant: { privileged: true, fields: { ticket: f.ticket, round: { type: 'integer', min: 1 } }, required: ['ticket', 'round'] },
  // 53-26: your ok on a landed ticket; 53-33: your restart of a ticket from a clean branch.
  ticket_reviewed: { privileged: true, human: true, fields: { ticket: f.ticket, mr: { type: 'integer', min: 1 }, head: f.sha, answered_after_s: { type: 'number', min: 0 } }, required: ['ticket', 'head'] },
  ticket_restarted: { privileged: true, human: true, fields: { ticket: f.ticket, old_branch: f.branch, new_branch: f.branch, replan: { type: 'boolean' } }, required: ['ticket', 'old_branch', 'new_branch', 'replan'] },
  epic_blocked: { privileged: true, fields: { epic: f.ticket, reason: { type: 'enum', values: ['sync-conflict'] }, sync_branch: f.branch }, required: ['epic', 'reason'] },
  // Unit 53 (54's C4): the accept record committed on the epic branch (record_sha) and its path.
  epic_unblocked: { privileged: true, human: true, fields: { epic: f.ticket, merge_sha: f.sha, record_sha: f.sha, record_path: { type: 'string', pattern: /^\.mirai\/records\/[A-Za-z0-9._-]{1,80}\/accept-[1-9][0-9]{0,5}\.json$/, patternHint: 'an accept record path' } }, required: ['epic', 'merge_sha'] },
  // Unit 55 (55-12): your standing opt-in to automatic plan approval in this project (a decision,
  // signed with your key) or your opt-out (`on: false`; no key needed, so your session may write it).
  autonomy_set: {
    privileged: true,
    human: true,
    session: true,
    fields: { on: { type: 'boolean' }, repo_id: { type: 'string', pattern: /^[A-Za-z0-9._-]{1,128}$/, patternHint: 'a repo id' }, key_id: { type: 'string', pattern: /^k-[0-9a-f]{16}$/, patternHint: 'a key id' },
      // Unit 58j (T2): the start signature: the epic, its tickets as they were, the always-wait reasons it
      // covers and the packages listed. Withdrawn by a line with the epic and on: false.
      epic: f.ticket, tickets: { type: 'array', items: { type: 'table', fields: { ticket: f.ticket, content_hash: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' } }, required: ['ticket', 'content_hash'] }, minItems: 1 },
      reasons: { type: 'array', items: { type: 'enum', values: ['sensitive-path', 'test-change', 'dependency'] }, minItems: 1 },
      packages: { type: 'array', items: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,31}:[^\s@][^\s]{0,200}@[0-9][0-9A-Za-z.+-]{0,60}$/, patternHint: '<ecosystem>:<name>@<version>' } },
    },
    required: ['on', 'repo_id'],
    check(e, report) {
      if (e.on === true && e.epic !== undefined && (e.tickets === undefined || e.reasons === undefined)) report('tickets', 'a start signature names its tickets and the reasons it covers');
      if (e.epic === undefined && (e.tickets !== undefined || e.reasons !== undefined || e.packages !== undefined)) report('epic', 'tickets, reasons and packages go with an epic');
      if (e.on === true && e.by !== 'human') report('on', 'an opt-in is your decision, signed with your key (by human)');
      if (e.on === true && e.key_id === undefined) report('key_id', 'an opt-in names the key that signed it');
    },
  },
  // Unit 56c (56c-5, F171): MIRAI re-planned a ticket because the developer said its locked red test
  // is wrong: the files (repo paths, at most 5), the set-aside branch that keeps the old test, and the
  // developer's reason (one line, no URL). A record, never a decision.
  test_replaced: {
    privileged: true,
    fields: {
      ticket: f.ticket,
      files: { type: 'array', items: { type: 'string', pattern: /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\u0000-\u001f\u007f\\]{1,300}$/, patternHint: 'a repo path' }, minItems: 1 },
      kept_as: f.branch,
      reason: { type: 'string', pattern: /^(?![\s\S]*https?:\/\/)[^\n\r]{1,300}$/, patternHint: 'one line of at most 300 characters, no URL' },
    },
    required: ['ticket', 'files', 'kept_as', 'reason'],
    check(e, report) {
      if (Array.isArray(e.files) && e.files.length > 5) report('files', 'at most 5 files');
    },
  },
  // Unit 55 (55-16): MIRAI applied your opt-in to one plan: a record, signed with the machine key,
  // carrying the opt-in line's seq and hash and the human key it acts for. Never a decision.
  plan_auto_approved: {
    privileged: true,
    machine: true,
    fields: {
      ticket: f.ticket,
      approval_hash: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' },
      on_behalf_of: { type: 'string', pattern: /^k-[0-9a-f]{16}$/, patternHint: 'a key id' },
      opt_in: { type: 'table', fields: { seq: { type: 'integer', min: 1 }, sha256: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' } }, required: ['seq', 'sha256'] },
      rules: { type: 'integer', min: 1 },
      // Unit 58j (T2): the start signature's line, and the reasons to wait that it covered.
      start: { type: 'table', fields: { seq: { type: 'integer', min: 1 }, sha256: { type: 'string', pattern: /^sha256:[0-9a-f]{64}$/, patternHint: 'sha256:<hex>' } }, required: ['seq', 'sha256'] },
      covered: { type: 'array', items: { type: 'enum', values: ['sensitive-path', 'test-change', 'dependency', 'high-risk'] } },
      // Unit 58i (58i-8): the run whose mode made the approval automatic.
      run_id: { type: 'string', pattern: /^r-[0-9]{8}-[0-9]{6}-[a-z0-9]{4}$/, patternHint: 'a run id' },
    },
    required: ['ticket', 'approval_hash', 'on_behalf_of', 'opt_in', 'rules'],
  },
  // Unit 55 (55-22..55-24): a notification MIRAI sent (or tried to) when a run ended or a ticket
  // waits for you: the event, the channel, whether it went out. The text itself isn't kept (it is
  // built from keys, counts and fixed words only). A failure's reason is one line with no URL (the
  // phone channel's URL holds your topic).
  notified: {
    privileged: true,
    fields: { event: { type: 'enum', values: ['run-ended', 'waits', 'test', 'paused', 'parked'] }, channel: { type: 'enum', values: ['desktop', 'phone'] }, ok: { type: 'boolean' }, ticket: f.ticket },
    required: ['event', 'channel', 'ok'],
  },
  notify_failed: {
    privileged: true,
    fields: { channel: { type: 'enum', values: ['desktop', 'phone'] }, why: { type: 'string', pattern: /^(?!.*:\/\/)[^\n\r]{1,200}$/, patternHint: 'one line, no URL' } },
    required: ['channel', 'why'],
  },
  // Unit 56 (56-21, R-M18; M2 and M7's third source): a bug found after the ticket passed review and
  // QA, recorded with `mirai escape`: who found it (`found_by`), the document at fault when you name
  // one (`doc`, a document type from the registry), your one-line `note` (plain, kept here only,
  // never shown in a view) and where it was run from (`source`). MIRAI's line; not a gate (D-34).
  escape: {
    privileged: true,
    fields: {
      ticket: f.ticket,
      found_by: { type: 'enum', values: ['qa', 'you', 'production'] },
      doc: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,39}$/, patternHint: 'a document type' },
      note: { type: 'string', pattern: /^[^\u0000-\u001f\u007f]{1,200}$/, patternHint: 'one line, up to 200 characters' },
      source: { type: 'enum', values: ['terminal', 'session'] },
    },
    required: ['ticket', 'found_by', 'source'],
  },
  // Unit 56d (56d-1..56d-4; What's logged): the judged run, MIRAI's lines. A ticket marked judged
  // before its first plan launch (`mode`: mirai, or docs when run strictly from the docs); a skip,
  // before the start only, with your one-line reason; your hands-on minutes beside MIRAI's estimate
  // (`asked`: at the merge, at the next terminal command after a merge on the host, or at a control's
  // done); the reason for an edit when M1 says edited or handed back (a code and one line); an author
  // intervention (one line); a control task's start and done (a plain Claude Code task, timed).
  judged_marked: {
    privileged: true,
    fields: { ticket: f.ticket, mode: { type: 'enum', values: ['mirai', 'docs'] } },
    required: ['ticket', 'mode'],
  },
  judged_skip: {
    privileged: true,
    fields: { ticket: f.ticket, reason: { type: 'string', pattern: /^[^\u0000-\u001f\u007f]{1,200}$/, patternHint: 'one line, up to 200 characters' } },
    required: ['ticket', 'reason'],
  },
  // A control's minutes (`asked: control`) name the control (`control`) instead of a ticket.
  judged_time: {
    privileged: true,
    fields: { ticket: f.ticket, control: { type: 'string', pattern: /^[a-z0-9][a-z0-9_-]{0,63}$/, patternHint: 'a control task\'s name' }, minutes: { type: 'integer', min: 0, max: 1440 }, estimate: { type: 'integer', min: 0 }, asked: { type: 'enum', values: ['merge', 'next-command', 'control'] } },
    // Unit 57 (57-58, F194): a control with no session or commit found has no estimate ("none found").
    required: ['minutes', 'asked'],
    check(e, report) {
      if (e.estimate === undefined && e.asked !== 'control') report('estimate', 'a ticket\'s minutes carry MIRAI\'s estimate');
      if (e.asked === 'control' ? (e.control === undefined || e.ticket !== undefined) : (e.ticket === undefined || e.control !== undefined)) report('ticket', 'a ticket\'s minutes name the ticket; a control\'s (asked: control) name the control instead');
    },
  },
  judged_edit: {
    privileged: true,
    fields: { ticket: f.ticket, code: { type: 'enum', values: ['wrong-code', 'missing-part', 'tests', 'style', 'conflict', 'other'] }, line: { type: 'string', pattern: /^[^\u0000-\u001f\u007f]{1,200}$/, patternHint: 'one line, up to 200 characters' } },
    required: ['ticket', 'code', 'line'],
  },
  judged_note: {
    privileged: true,
    fields: { ticket: f.ticket, line: { type: 'string', pattern: /^[^\u0000-\u001f\u007f]{1,200}$/, patternHint: 'one line, up to 200 characters' } },
    required: ['ticket', 'line'],
  },
  judged_control: {
    privileged: true,
    fields: {
      name: { type: 'string', pattern: /^[a-z0-9][a-z0-9_-]{0,63}$/, patternHint: 'a control task\'s name' },
      phase: { type: 'enum', values: ['start', 'done'] },
      size: { type: 'enum', values: ['S', 'M', 'L'] },
      // The spec's `type`: named `kind` here, as every line's `type` is its event type.
      kind: { type: 'enum', values: ['story', 'bug', 'ui'] },
      minutes: { type: 'integer', min: 0, max: 1440 },
      estimate: { type: 'integer', min: 0 },
    },
    required: ['name', 'phase'],
    check(e, report) {
      // Unit 57 (57-58, F194): its estimate, unless none was found (no session, no commit).
      if (e.phase === 'done' && e.minutes === undefined) report('minutes', 'a control\'s done carries your minutes');
      if (e.phase === 'start' && (e.minutes !== undefined || e.estimate !== undefined)) report('minutes', 'a control\'s start carries no minutes');
    },
  },
  // Unit 56d (56d-3; What's logged): your verdict on one of Rex's blocking findings in `mirai
  // review-mr` on a judged ticket, signed: the finding's id, fingerprint, the review and round it is
  // from, its category, and `real` or `false`. M5 (56-18) counts a `false` as a false alarm (K7).
  finding_verdict: {
    privileged: true,
    human: true,
    fields: {
      ticket: f.ticket,
      finding: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a finding id' },
      fingerprint: { type: 'string', pattern: /^[0-9a-f]{64}$/, patternHint: 'a finding fingerprint' },
      review: { type: 'integer', min: 1 },
      round: { type: 'integer', min: 1 },
      category: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,39}$/, patternHint: 'a finding category' },
      verdict: { type: 'enum', values: ['real', 'false'] },
    },
    required: ['ticket', 'finding', 'fingerprint', 'review', 'round', 'category', 'verdict'],
    check(e, report) {
      if (e.by !== 'human') report('by', 'a verdict is yours, signed with your key (by human)');
    },
  },
  note: { privileged: false, fields: { message: f.text }, required: ['message'] },
  template_gap: { privileged: false, fields: { template: f.text, section: f.text, message: f.text }, required: ['template', 'section', 'message'] },
});

// The types you (`mirai log`) and agents (`log_event`) may write: an allowlist, so any type
// added later is MIRAI's own until someone decides otherwise (D-17, D-53).
export const LOG_TYPES = Object.freeze(['note', 'template_gap']);
// Your own session may also log your feedback (unit 29a, Jet's decision 3), never an agent run.
export const SESSION_LOG_TYPES = Object.freeze([...LOG_TYPES, 'feedback']);

// A privileged type is written by MIRAI itself (`script`), or, for the types marked `human`, by
// you with a signature. An `unverified` mr_merged must never derive `done` (D-17). `agent` is an
// agent's line through MIRAI's MCP server (`log_event`, unit 15a): non-privileged types only,
// always with the launch it came from. `session` is your own Claude Code session's, through the
// same server (unit 15b), with its registration's id (one per repo; unit 19's session runs add
// their own run ids next to it): your Claude wrote it, not you.
// Unit 53: `machine`, MIRAI's own act signed with the machine key (a land, a sync): never yours.
const BY = ['script', 'unverified', 'human', 'agent', 'session', 'machine'];
const LAUNCH_ID = /^[0-9]{14}-[0-9a-f]{8}$/;
export const REGISTRATION_ID = /^s-[0-9a-f]{12}$/;
const ENVELOPE = ['schema_version', 'seq', 'ts', 'type', 'by', 'item'];
const SIGNATURE = {
  type: 'table',
  fields: {
    alg: { type: 'enum', values: ['ed25519'] },
    key_id: { type: 'string', pattern: /^k-[0-9a-f]{16}$/ },
    ts: { type: 'string', pattern: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/ },
    sig: { type: 'string', pattern: /^[A-Za-z0-9+/]{86}==$/ },
  },
  required: ['alg', 'key_id', 'ts', 'sig'],
};
// Stands in for the signature when an event is checked before it's signed.
const PLACEHOLDER_SIGNATURE = { alg: 'ed25519', key_id: 'k-0000000000000000', ts: '2000-01-01T00:00:00.000Z', sig: `${'A'.repeat(86)}==` };

// What a journal signature is for, and where: a signed line from another repo's journal, or
// another kind of record, doesn't verify here (unit 06).
// Unit 53 (53-15): a machine line verifies only with a committed `.machine.pub` key, not revoked.
function verifyMachine(line, keys, context) {
  const k = keys.get(line.signature?.key_id);
  if (k && k.kind !== 'machine') return { ok: false, reason: `key ${line.signature.key_id} is a person's key; MIRAI's acts are signed with the machine key` };
  return verifySigned(line, keys, { context });
}

export const journalContext = (store) => `mirai/journal/${JOURNAL_SCHEMA_VERSION}:${store.repoId}`;

export const journalLock = (store) => join(store.dir, 'locks', 'journal.lock');
const paths = (store) => ({ counter: join(store.dir, 'seq'), journal: join(store.dir, 'journal.jsonl'), lock: join(store.dir, 'locks', 'journal.lock') });

function eventProblems(event) {
  const spec = EVENT_TYPES[event.type];
  if (!spec) return [`unknown event type ${JSON.stringify(String(event.type)).slice(0, 40)}`];
  if (spec.machine && event.by !== 'machine') return [`${event.type} is MIRAI's own act, signed with the machine key (by must be machine)`];
  if (event.by === 'machine' && !spec.machine) return [`${event.type} is never a machine-signed line`];
  if (spec.privileged && event.by !== 'script' && event.by !== 'machine' && !(event.by === 'human' && spec.human) && !(event.by === 'session' && spec.session)) {
    return [`${event.type} is written only by MIRAI itself${spec.human ? ' or by you, signed' : ''}${spec.session ? ' or by your session' : ''} (by must be script${spec.human ? ' or human' : ''}${spec.session ? ' or session' : ''})`];
  }
  if (!spec.privileged && event.by === 'human') return [`${event.type} is never a signed human line`];
  const signed = event.by === 'human' || event.by === 'machine';
  if (signed !== (event.signature !== undefined)) return [signed ? `a ${event.by} line must be signed` : 'only a human or machine line carries a signature'];
  if ((event.by === 'agent') !== (event.launch_id !== undefined)) return [event.by === 'agent' ? 'an agent line names its launch (launch_id)' : 'only an agent line carries a launch_id'];
  if ((event.by === 'session') !== (event.registration_id !== undefined)) return [event.by === 'session' ? 'a session line names its registration (registration_id)' : 'only a session line carries a registration_id'];
  const node = {
    type: 'table',
    fields: {
      schema_version: { type: 'integer', min: 1, max: JOURNAL_SCHEMA_VERSION },
      seq: { type: 'integer', min: 1 },
      ts: { type: 'string', pattern: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/ },
      type: { type: 'enum', values: Object.keys(EVENT_TYPES) },
      by: { type: 'enum', values: BY },
      item: { type: 'string', pattern: ITEM, patternHint: 'a ticket or document id' },
      signature: SIGNATURE,
      launch_id: { type: 'string', pattern: LAUNCH_ID, patternHint: 'a launch id' },
      registration_id: { type: 'string', pattern: REGISTRATION_ID, patternHint: 'a registration id' },
      ...spec.fields,
    },
    required: [...ENVELOPE.filter((k) => k !== 'item'), ...spec.required],
    check: spec.check ? (value, _path, report) => spec.check(value, (key, reason) => report(key, reason)) : undefined,
  };
  const at = { source: 'journal', line: 1, column: 1 };
  return validate(event, node, () => at).map((p) => p.reason);
}

function readCounter(file) {
  const text = readPrivateFile(file, { maxBytes: 64 });
  if (!/^(0|[1-9]\d{0,15})\n$/.test(text)) {
    throw new StoreError(`${file}: the counter is not readable`, { path: file, code: 'corrupt', hint: 'run: mirai doctor' });
  }
  return Number(text.slice(0, -1));
}

// Runs `fn({ take, event, runLine })` under the journal lock, so several lines can be written
// in one step (unit 05b):
// - `take()` takes the next store-wide number; call it again for more. A number taken and not
//   used stays a gap;
// - `event(seq, { type, by, ...fields })` appends a journal event;
// - `runLine(runId, seq, { item, event, ...fields })` appends a run-log line.
// Each file stays in `seq` order, because everything is written under this one lock. A number
// must have been taken here, used once, and be higher than the last one written to the same
// file; anything else is refused before it's written, because one out-of-order line would make
// the file unreadable (fail closed). Returns fn's result.
// `lock` passes options to the lock (`waitMs`: MIRAI's MCP server waits briefly, unit 15a).
export function withSeq(store, fn, { lock } = {}) {
  const p = paths(store);
  return withLock(p.lock, 'journal', ({ broken }) => {
    let seq = readCounter(p.counter);
    const unused = new Set();
    const lastIn = new Map(); // file key → last number written to it in this step
    const take = () => {
      seq += 1;
      atomicWrite(p.counter, `${seq}\n`);
      unused.add(seq);
      return seq;
    };
    const use = (key, n) => {
      if (!unused.has(n)) throw new TypeError(`seq ${n} was not taken in this step, or is already used`);
      if (n <= (lastIn.get(key) ?? 0)) throw new TypeError(`seq ${n} is not after ${lastIn.get(key)} in the same file`);
      unused.delete(n);
      lastIn.set(key, n);
    };
    // `signer` ({ privateKey, keyId, keys }) is needed for a human line: it's signed here, after
    // its number is taken, and verified against the integration branch's keys before writing.
    // Unit 58j (P2): inside `batch(fn)` every line is signed and checked first, and they are appended
    // in one write, all or none; what `after` is given (a ticket's status file) runs once they are in.
    let held = null;
    const event = (n, ev, { signer } = {}) => {
      use('journal', n);
      const line = rawLine(n, ev, signer, journalContext(store));
      if (held) held.lines.push(line);
      else appendLine(p.journal, line);
    };
    const batch = (work) => {
      held = { lines: [], after: [] };
      try {
        const result = work();
        const { lines, after } = held;
        held = null;
        if (lines.length) appendLines(p.journal, lines);
        for (const f of after) f();
        return result;
      } finally {
        held = null;
      }
    };
    // Whether `f` waits for the batch's lines (true), or is the caller's to run now.
    const later = (f) => Boolean(held?.after.push(f));
    if (broken) event(take(), { type: 'lock_broken', by: 'script', lock: 'journal', pid: broken.pid });
    return fn({
      take,
      event,
      batch,
      later,
      runLine: (runId, n, line) => {
        use(`run:${runId}`, n);
        appendRunLineRaw(store, runId, n, line);
      },
    });
  }, lock);
}

// Checks an event without writing it, including the line's size: `{ type, by, item?,
// ...fields }`. Throws a TypeError (bad fields) or a RangeError (too long). Used before a
// number is taken, so a bad event never uses one up.
export function checkEvent(event) {
  const { schema_version: _v, seq: _s, ts: _t, signature: _g, ...rest } = event;
  const line = { schema_version: JOURNAL_SCHEMA_VERSION, seq: 1, ts: new Date().toISOString(), ...rest, ...(rest.by === 'human' || rest.by === 'machine' ? { signature: PLACEHOLDER_SIGNATURE } : {}) };
  const problems = eventProblems(line);
  if (problems.length > 0) throw new TypeError(`journal event ${event.type}: ${problems.join('; ')}`);
  jsonLine(line);
  return rest;
}

// One event as its signed, checked journal line.
function rawLine(seq, event, signer, context) {
  let line = { schema_version: JOURNAL_SCHEMA_VERSION, seq, ts: new Date().toISOString(), ...event };
  if (line.by === 'human') {
    if (!signer) throw new TypeError(`journal event ${event.type}: a human line needs your signing key`);
    line = signObject(line, signer, { context });
    const v = verifySigned(line, signer.keys, { context, decision: true });
    if (!v.ok) throw new StoreError(`your signature can't be verified: ${v.reason}`, { code: 'unverifiable', hint: 'publish your key: mirai key publish (it proposes the key to the integration branch for review), or pull it' });
  }
  if (line.by === 'machine') {
    if (!signer || signer.kind !== 'machine') throw new TypeError(`journal event ${event.type}: a machine line is signed with the machine key only`);
    line = signObject(line, signer, { context });
    const v = verifyMachine(line, signer.keys, context);
    if (!v.ok) throw new StoreError(`the machine key's signature can't be verified: ${v.reason}`, { code: 'unverifiable', hint: 'publish the machine key: mirai key publish (it proposes the key to the integration branch for review)' });
  }
  const problems = eventProblems(line);
  if (problems.length > 0) throw new TypeError(`journal event ${event.type}: ${problems.join('; ')}`);
  return jsonLine(line);
}

// Appends one event: `{ type, by, item?, ...fields }`. `before(seq)` runs first, under the same
// lock, for a file that must carry the same number (a ticket status file); when it returns
// false, nothing is appended (the number stays a gap). Returns the seq, or null when skipped.
export function appendEvent(store, event, { before, signer, lock } = {}) {
  const rest = checkEvent(event); // before taking a number, so a bad event doesn't use one up
  return withSeq(store, ({ take, event: write }) => {
    const seq = take();
    if (before && before(seq) === false) return null;
    write(seq, rest, { signer });
    return seq;
  }, { lock });
}

// Reads every event, checked. A torn last line is skipped and counted in `torn`. Human lines are
// verified against the integration branch's public keys (read once, only when a human line is
// there); an unsigned, tampered, moved or revoked one fails closed. `keys` may be passed in.
export function readJournal(store, { keys } = {}) {
  const p = paths(store);
  const { entries, torn } = readJsonLines(p.journal, { optional: false });
  let last = 0;
  let known = keys ?? null;
  const events = entries.map(({ line, value }) => {
    if (value.schema_version > JOURNAL_SCHEMA_VERSION) {
      throw new StoreError(`${p.journal}:${line}: written by a newer MIRAI`, { path: p.journal, line, code: 'version', hint: 'update MIRAI before using this store' });
    }
    if (!Object.hasOwn(EVENT_TYPES, value.type)) {
      throw new StoreError(`${p.journal}:${line}: an event type this MIRAI doesn't know`, { path: p.journal, line, code: 'unknown-event', hint: 'a newer MIRAI may have written it: update MIRAI; otherwise run: mirai doctor' });
    }
    const problems = eventProblems(value);
    if (problems.length > 0) {
      throw new StoreError(`${p.journal}:${line}: not a valid event (${problems[0]})`, { path: p.journal, line, code: 'corrupt-line', hint: 'run: mirai doctor' });
    }
    if (value.seq <= last) {
      throw new StoreError(`${p.journal}:${line}: seq ${value.seq} is not after ${last}`, { path: p.journal, line, code: 'order', hint: 'run: mirai doctor' });
    }
    if (value.by === 'machine') {
      known ??= branchKeys(store.checkout, store.branch, store.gitEnv);
      const v = verifyMachine(value, known, `mirai/journal/${value.schema_version}:${store.repoId}`);
      if (!v.ok) throw new StoreError(`${p.journal}:${line}: a machine-signed line doesn't verify (${v.reason})`, { path: p.journal, line, code: 'bad-signature', hint: 'run: mirai doctor' });
    }
    if (value.by === 'human') {
      known ??= branchKeys(store.checkout, store.branch, store.gitEnv);
      // Unit 29b: a human line is one of your decisions: the machine key's signature never counts.
      const v = verifySigned(value, known, { context: `mirai/journal/${value.schema_version}:${store.repoId}`, decision: true });
      if (!v.ok) {
        throw new StoreError(`${p.journal}:${line}: a signed line doesn't verify (${v.reason})`, { path: p.journal, line, code: 'bad-signature', hint: 'run: mirai doctor' });
      }
    }
    last = value.seq;
    return Object.freeze(value);
  });
  return { events, torn };
}

// The counter must be at least the highest seq in the journal; a lower one (a restored or
// edited counter) would hand out numbers twice. The run logs share the counter, so the newest
// run log's last line counts too (unit 05b). Reads only the last lines.
// The lines are read before the counter: an append bumps the counter before it writes its line,
// so a counter read after the lines is never behind them, even while another process appends
// (30c's runner job: read the other way round, an append in between read as counter-behind).
export function checkCounter(store) {
  const p = paths(store);
  const last = lastJsonLine(p.journal);
  const journalSeq = Number.isSafeInteger(last?.seq) ? last.seq : 0;
  const runSeq = newestRunLogSeq(store);
  const counter = readCounter(p.counter);
  const highest = Math.max(journalSeq, runSeq);
  if (counter < highest) {
    const where = runSeq > journalSeq ? 'the newest run log' : 'the journal';
    throw new StoreError(`${p.counter}: the counter (${counter}) is behind ${where} (${highest})`, { path: p.counter, code: 'counter-behind', hint: 'run: mirai doctor' });
  }
  return counter;
}

// Unit 04's facts for one ticket, from the journal (D-06: derived facts are journal
// observations).
// - A merge always wins (terminal), whatever comes after it; a merge into the integration
//   branch wins over one into the epic branch.
// - Otherwise the latest of mr_opened / mr_closed by seq decides open or closed.
// - `pushSeq` is the latest `pushed`. An MR opened without a logged push counts its opening as
//   the push, because opening it shipped that head.
// - `epicMerged`: an `epic_merged` event for the epic the ticket was merged into.
// - `proofsValidAtHead`: the latest push carried `proofs: "pass"` (unit 27a: `mirai ship` checks
//   them at that head before pushing it); an MR without checked proofs isn't built.
// - `url`: the MR's address, from `mr_opened` (unit 27a).
// - `head`: the head MIRAI last shipped (the latest pushed sha or opened head), so unit 25 can
//   hold `built` only while the MR's head equals it (D-06).
// Every commit MIRAI pushed to `ticket`'s `branch`: the `pushed` line of each push (58j, S4). A store
// from before has a line only for ship and hand-over; there a queue rebase's push is F305's
// (53-22: `rebased`, new_head). F308: only a rebase that pushed: a conflict
// attempt never does (`clean: false`), and a clean one only over MIRAI's own push (`pushed: false`
// when it left the host alone, as after `mirai restart`); a line from before F308 has no `pushed`
// and counts, as it did. A set, not the latest: a rebase that didn't push must not hide the push
// the host still has.
export function miraiPushes(events, ticket, branch) {
  const out = new Set();
  for (const x of events) {
    if (x.type === 'pushed' && x.ticket === ticket && x.branch === branch && typeof x.sha === 'string') out.add(x.sha);
    else if (x.type === 'rebased' && x.ticket === ticket && x.clean === true && x.pushed !== false && typeof x.new_head === 'string') out.add(x.new_head);
  }
  return out;
}

export function ticketFacts(events, ticket) {
  return allTicketFacts(events).get(ticket) ?? { mr: 'none' };
}

// The facts of every ticket in one pass over the journal: a Map from ticket to facts.
export function allTicketFacts(events) {
  const seen = new Map();
  const mergedEpics = new Set();
  for (const e of events) {
    if (e.type === 'epic_merged') mergedEpics.add(e.epic);
    if (e.ticket === undefined) continue;
    if (!seen.has(e.ticket)) seen.set(e.ticket, { merged: null, latestMr: null, pushSeq: undefined, openSeq: undefined, closeSeq: undefined, head: undefined, proofs: false, url: undefined, number: undefined, lastPush: undefined });
    const t = seen.get(e.ticket);
    if (e.type === 'mr_merged' && (t.merged === null || e.target === 'integration')) t.merged = e;
    if (e.type === 'mr_opened' || e.type === 'mr_closed') t.latestMr = e;
    if (e.type === 'pushed' && e.for === undefined) [t.pushSeq, t.head, t.proofs, t.lastPush] = [e.seq, e.sha, e.proofs === 'pass', e.sha];
    if (e.type === 'mr_opened') {
      // Unit 53 (53-27): a fix round's MR after a land into the epic branch: the ticket is open again.
      if (t.merged?.target === 'epic') t.merged = null;
      if (e.head !== t.head) t.proofs = false;
      [t.openSeq, t.head] = [e.seq, e.head];
      if (e.url) t.url = e.url;
      if (e.number) t.number = e.number;
    }
    if (e.type === 'mr_closed') t.closeSeq = e.seq;
  }
  const facts = new Map();
  // Unit 42b: an investigation is done when you approved its finding, or the lone ticket written from
  // it (its choice line names that ticket). Approvals carry the ticket in `item`.
  const done = new Set();
  const from = new Map();
  const approvedTickets = new Set();
  for (const e of events) {
    if (e.type === 'approval' && e.kind === 'finding' && e.decision !== 'rejected') done.add(e.item);
    if (e.type === 'approval' && e.kind === 'ticket' && e.decision !== 'rejected') approvedTickets.add(e.item);
    if (e.type === 'investigation_choice' && e.choice === 'ticket' && typeof e.new_ticket === 'string') from.set(e.new_ticket, e.item);
  }
  for (const [made, inv] of from) if (approvedTickets.has(made)) done.add(inv);
  for (const inv of done) if (!seen.has(inv)) facts.set(inv, { mr: 'none', investigationDone: true });
  for (const [ticket, t] of seen) {
    // Unit 29a: what M1 needs: MIRAI's last push, and the MR's final head and merge commit.
    const mrFacts = { ...(t.number ? { number: t.number } : {}), ...(t.url ? { url: t.url } : {}), ...(t.lastPush ? { lastPush: t.lastPush } : {}) };
    if (t.merged) facts.set(ticket, { mr: 'merged', mergedInto: t.merged.target, mergeSeq: t.merged.seq, ...(t.merged.epic ? { epic: t.merged.epic } : {}), epicMerged: t.merged.target === 'epic' && mergedEpics.has(t.merged.epic), ...mrFacts, ...(t.merged.head ? { finalHead: t.merged.head } : {}), ...(t.merged.merge_sha ? { mergeSha: t.merged.merge_sha } : {}) });
    // Unit 27a: MIRAI pushes a head only after its proofs checked (`proofs: "pass"` on the push).
    else if (t.latestMr?.type === 'mr_opened') facts.set(ticket, { mr: 'open', pushSeq: t.pushSeq ?? t.openSeq, head: t.head, proofsValidAtHead: t.proofs, ...mrFacts });
    // Closed by MIRAI at your restart (58j): replaced, so it says nothing about the ticket any more.
    else if (t.latestMr?.type === 'mr_closed' && t.latestMr.restart !== true) facts.set(ticket, { mr: 'closed', closeSeq: t.closeSeq, ...mrFacts });
    else facts.set(ticket, { mr: 'none', ...(t.head ? { head: t.head } : {}), ...(done.has(ticket) ? { investigationDone: true } : {}) });
  }
  return facts;
}

// Every ticket the journal mentions.
export function ticketsInJournal(events) {
  return [...new Set(events.map((e) => e.ticket).filter((t) => t !== undefined))];
}
