import { readdirSync } from 'node:fs';
import { join } from 'node:path';

import { StoreError } from '../cli/errors.js';
import { PLAN } from '../config/config-schema.js';
import { PRESETS, STEPS } from '../config/defaults.js';
import { validate } from '../config/schema.js';
import { NEVER_BLOCKING } from '../findings/findings.js';
import { RUN } from '../status/machines.js';
import { FAULT_CODES } from '../run/faults.js';
import { appendLine, checkPrivateDir, ensurePrivateDir, jsonLine, lastJsonLine, readJsonLines, readPrivateFile } from './files.js';

// The run log (unit 05b; 03 "Run log"): one file per run, `store/runs/<run-id>.jsonl`, written
// only by the orchestrator. Every line carries `{ schema_version, run_id, seq, ts, item, by,
// event }`, with `seq` from the store-wide counter (journal.js `withSeq`), and the metric fields
// from day one. It lives only in the store and is never committed (U3, Q9).
// This file imports nothing from the journal, so the journal can write run lines in one step.

export const RUN_LOG_SCHEMA_VERSION = 3;
export const RUN_ID = /^r-\d{8}-\d{6}-[0-9a-f]{4}$/;
const ITEM = /^[A-Za-z0-9][A-Za-z0-9._/@-]{0,127}$/;
const HEX64 = /^[0-9a-f]{64}$/;

const count = { type: 'integer', min: 0 };
const FINDING_FILE = { type: 'string', pattern: /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[^\u0000-\u001f\u007f\\]{1,512}$/, patternHint: 'a relative path in the repo, without ..' };
const text = { type: 'string', pattern: /\S/, patternHint: 'some text' };
const name = { type: 'string', pattern: /^[a-z0-9][a-z0-9-]{0,63}$/, patternHint: 'a lower-case name' };
// Percent of the weekly usage limit (D-57).
const share = { type: 'number', min: 0, max: 100 };
// Unit 51o: a usage percentage (MIRAI's own may pass 100 on a bad reading; never negative).
const pct = { type: 'number', min: -100, max: 1000 };
const USAGE_NUMBERS = { type: 'table', fields: { used: pct, night: pct, week: pct, next: pct, night_max: pct, week_max: pct, reserve: pct }, required: [] };
// A file inside the store: relative, no `..`, no backslashes.
const storeRef = {
  type: 'string',
  pattern: /^(?!\/)(?!.*(?:^|\/)\.\.(?:\/|$))[A-Za-z0-9._/-]{1,256}$/,
  patternHint: 'a path inside the store, such as "tickets/T-12/review-r1.md"',
};

// Unit 56 (56-25): an agent_tools target: describeTool's plain path (its head, cut with "…"), "a
// file", or a level or check name.
const CALL_TARGET = { type: 'string', pattern: /^(?:a file|[A-Za-z0-9._@+/-]{1,200}…?)$/, patternHint: 'a project path, "a file" or a level' };
const TICKET_KEY = { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a ticket key' };
const LAUNCH_ID = { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a launch id' };

// The run-log event types, fixed in code (a test pins the list).
export const RUN_EVENTS = Object.freeze({
  // Unit 56c (56c-11, F176): `set_aside`, the stopped run of another ticket this run set aside.
  run_started: { preset: { type: 'enum', values: Object.keys(PRESETS) }, plan: { type: 'string', pattern: PLAN, patternHint: 'a plan name such as "max-20x"' }, set_aside: { type: 'string', pattern: RUN_ID, patternHint: 'a run id' } },
  run_state: { from: { type: 'enum', values: RUN.states }, to: { type: 'enum', values: RUN.states } },
  // One agent launch, written when it ends (its numbers are end-of-launch numbers).
  agent_run: {
    launch_id: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a launch id' },
    // Unit 58h (What's logged): the input files the fitter left out of the launch (src/agent/fit.js).
    // Unit 58i (58i-6): the launch's docs/ folder.
    docs_files: { type: 'integer', min: 0, max: 2000 },
    docs_bytes: { type: 'integer', min: 0 },
    inputs_left_out: { type: 'array', items: { type: 'table', fields: { name: { type: 'string', pattern: /^[a-z0-9][a-z0-9._-]{0,63}$/, patternHint: 'an input file name' }, why: { type: 'enum', values: ['over the input cap'] }, bytes: { type: 'integer', min: 0 } }, required: ['name', 'why', 'bytes'] } },
    // Unit 28: the launch's tool calls as a summary, each tool and how often.
    tool_calls: { type: 'array', items: { type: 'table', fields: { tool: { type: 'string', pattern: /^[A-Za-z][A-Za-z0-9_]{0,63}$/, patternHint: 'a tool name' }, n: { type: 'integer', min: 1 } }, required: ['tool', 'n'] }, uniqueBy: 'tool' },
    step: { type: 'enum', values: STEPS },
    role: name,
    round: count,
    // The verifier rung (D-14), for verifier launches.
    rung: { type: 'integer', min: 1, max: 3 },
    tier: { type: 'enum', values: ['light', 'standard', 'deep'] },
    // Any model may be on any tier (D-58), so it isn't checked against a list.
    model: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._:@/-]{0,127}$/, patternHint: 'a model id' },
    tokens_in: count,
    tokens_out: count,
    turns: count,
    minutes: { type: 'number', min: 0 },
    // Measured from the launch, entered by hand from /status (D-38), or unknown (then absent).
    limit_share: share,
    limit_share_source: { type: 'enum', values: ['measured', 'manual', 'unknown'] },
    // The dollar estimate (03 "Agent launcher"): optional, because a subscription run may not
    // report one.
    cost_usd: { type: 'number', min: 0 },
    verdict: { type: 'enum', values: ['pass', 'fail', 'blocked', 'needs-human', 'error'] },
    // Why this tier, the model the run reported, and what it changed outside its role (unit 19b).
    tier_reason: { type: 'string', pattern: /^[^\u0000-\u001f\u007f]{1,300}$/, patternHint: 'one line' },
    model_used: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._:@/\[\]-]{0,127}$/, patternHint: 'a model id' },
    scope_violations: count,
    // A usage limit that stopped the run (unit 20): its window and when it resets, for unit 28.
    limit_window: { type: 'string', pattern: /^[a-z_]{1,32}$/, patternHint: 'a usage window' },
    resets_at: { type: 'string', pattern: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/, patternHint: 'a UTC time' },
    // Cached input, apart from tokens_in (unit 19b).
    tokens_cached: count,
    // The agent definition the launch ran (unit 21a), when it had one.
    agent: { type: 'string', pattern: /^mirai-[a-z0-9-]{1,64}$/, patternHint: 'an agent name' },
    // How it ended (unit 19a): an outcome says more than the verdict, and what outlived it.
    outcome: { type: 'enum', values: ['ok', 'agent-failed', 'refused', 'env-fault', 'usage-limit', 'killed'] },
    survivors: count,
    unproven: count,
    // What ran (unit 19a; 13b's note): the launch's hashes and the token's fingerprint, never the token.
    settings_sha256: { type: 'string', pattern: /^[0-9a-f]{64}$/, patternHint: 'a sha256' },
    canonical_sha256: { type: 'string', pattern: /^[0-9a-f]{64}$/, patternHint: 'a sha256' },
    token_fingerprint: { type: 'string', pattern: /^[0-9a-f]{12}$/, patternHint: 'a token fingerprint' },
    // Unit 18h: the Claude Code version the launch ran (the kept copy).
    claude_code: { type: 'string', pattern: /^[0-9A-Za-z.+-]{1,40}$/, patternHint: 'a Claude Code version' },
    // Unit 51n (F120): that binary's sha256, and the version of an old per-ticket pin this launch removed.
    claude_sha256: { type: 'string', pattern: /^[0-9a-f]{64}$/, patternHint: 'a sha256' },
    old_pin: { type: 'string', pattern: /^[0-9A-Za-z.+-]{1,40}$/, patternHint: 'a Claude Code version' },
    // Unit 51o (F127): this step went on past the usage reserve, on your yes in your session.
    over_reserve: { type: 'boolean' },
  },
  checks: {
    // The setting (auto/on/off) and what it resolved to for this ticket (D-23).
    tdd: { type: 'enum', values: ['auto', 'first', 'after'] },
    tdd_applied: { type: 'enum', values: ['first', 'after'] },
    tests_policy: { type: 'enum', values: ['required', 'optional'] },
    tests: { type: 'table', fields: { passed: count, failed: count, skipped: count }, required: ['passed', 'failed', 'skipped'] },
    named: {
      type: 'array',
      // `unknown` (unit 21b): a run that can't be judged against the baseline (none, an environment fault).
      items: { type: 'table', fields: { name, result: { type: 'enum', values: ['pass', 'fail', 'skip', 'unknown'] } }, required: ['name', 'result'] },
      uniqueBy: 'name',
    },
  },
  // The structured part of a review finding, kept (D-46); its text is a store file (Q9).
  finding: {
    id: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a finding id' },
    round: count,
    severity: { type: 'enum', values: ['blocking', 'should-fix', 'nit'] },
    category: name,
    // Downgraded from blocking because it couldn't be resolved against its basis (L1).
    downgraded: { type: 'boolean' },
    line: { type: 'integer', min: 1 },
    // What the finding rests on (the spec, an AC, a rule): part of its fingerprint (L4).
    basis_ref: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._/#:@-]{0,255}$/, patternHint: 'a reference such as "AC-12.3" or "docs/prd.md#scope"' },
    // Unit 48: `null` for an `unnecessary` or `test-scope` finding that names no file (logged anyway).
    file: { type: 'choice', pick: (v) => (v === null ? { type: 'enum', values: [null] } : FINDING_FILE) },
    // Unit 48: the kind of an `unnecessary` or `test-scope` finding (and only theirs).
    kind: { type: 'enum', values: [...new Set(Object.values(NEVER_BLOCKING).flat())] },
    symbol: text,
    fingerprint: { type: 'string', pattern: HEX64, patternHint: 'a SHA-256 in hex' },
    // Bulky text lives in a store file; the line only points at it (Q9).
    text_ref: { type: 'table', fields: { ref: storeRef, sha256: { type: 'string', pattern: HEX64 } }, required: ['ref', 'sha256'] },
  },
  // What became of a finding, later in the ticket.
  finding_outcome: {
    id: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/, patternHint: 'a finding id' },
    // `false`: the high-risk check found the finding wrong (24b; M5, reviewer precision).
    outcome: { type: 'enum', values: ['fixed', 'disputed', 'false'] },
  },
  template_gap: { template: text, section: text, message: text },
  // Unit 23's red check, after Kai's red handover: each red or characterization row's verdict
  // (its message stays in the build record).
  red_check: {
    round: count,
    verdict: { type: 'enum', values: ['ok', 'fail', 'unknown'] },
    rows: {
      type: 'array',
      items: { type: 'table', fields: { test: text, kind: { type: 'enum', values: ['red', 'characterization'] }, verdict: { type: 'enum', values: ['ok', 'passes', 'wrong-reason', 'fails', 'unknown'] } }, required: ['test', 'kind', 'verdict'] },
    },
  },
  // Unit 51f: a fix round changed a test file locked by the red check, because a finding named it.
  test_unlock: {
    round: count,
    source: { type: 'enum', values: ['review', 'qa', 'e2e', 'sent-back'] },
    files: { type: 'array', items: text },
    findings: { type: 'array', items: text },
  },
  // Your authoring session's run id (unit 19c): its start, with the skill, and its end.
  session_started: { skill: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,63}$/, patternHint: 'a skill name' } },
  session_ended: { note: { type: 'string', pattern: /^[^\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]{1,500}$/, patternHint: 'one line' } },
  // The run's whole share. (The usage ledger holds the same total as deltas: global.js.)
  run_finished: {
    tickets_done: count, tickets_parked: count, limit_share: share,
    // Unit 51o (F127): the stop's code (such as usage-reserve), and a usage stop's numbers, so a
    // later resume knows the run stopped on the reserve.
    stop_code: { type: 'string', pattern: /^[a-z][a-z0-9_-]{0,63}$/, patternHint: 'a stop code' },
    usage: USAGE_NUMBERS,
    // Unit 52: the fault a breaker or fault stop named, and a multi-ticket run's untouched tickets.
    fault_code: { type: 'enum', values: FAULT_CODES },
    untouched: { type: 'array', items: TICKET_KEY },
    // Unit 55 (55-5): why a queue run ended, and its counts.
    stop_reason: { type: 'string', pattern: /^(nothing-ready|usage-[a-z-]{1,20}|breaker|max-hours|redteam-stale|interrupted|limit|refused|fault|power|error|waiting|paused-out)$/, patternHint: 'a stop reason' },
    auto_approved: count, waits: count, skipped: count,
    // Unit 56b (B2): an unexpected throw's own code (a plain word only) and where it happened. Never
    // its message, its stack or a path.
    error_code: { type: 'string', pattern: /^[a-z][a-z0-9_-]{0,63}$/, patternHint: 'an error code' },
    error_where: { type: 'enum', values: ['next-step', 'step', 'branch-switch', 'queue'] },
    // Unit 58h (58h-4; F242): a refused stop's why and its way forward, one line each (the rule's
    // code is stop_code). MIRAI's own words, never an agent's.
    stop_why: { type: 'string', pattern: /^[^\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]{1,500}$/, patternHint: 'one line' },
    stop_next: { type: 'string', pattern: /^[^\u0000-\u001f\u007f-\u009f\u202a-\u202e\u2066-\u2069]{1,300}$/, patternHint: 'one line' },
    // Unit 58i (58i-1): the stop's scope and the rule of the scope table that routed it.
    stop_scope: { type: 'enum', values: ['run', 'ticket', 'end', 'unknown'] },
    stop_rule: { type: 'string', pattern: /^[a-z]{1,10}(: [a-z0-9_ ()-]{1,80})?$/, patternHint: 'scope: code' },
  },
  // Unit 58i (58i-3): a run-wide pause (the ticket keeps its step): its code, scope, how it resumes
  // (auto: MIRAI checks the cause; manual: a command), and the cause in MIRAI's own words.
  run_paused: {
    code: { type: 'string', pattern: /^[a-z][a-z0-9_-]{0,63}$/, patternHint: 'a stop code' },
    scope: { type: 'enum', values: ['run', 'unknown'] },
    resumes: { type: 'enum', values: ['auto', 'manual'] },
    cause: { type: 'string', pattern: /^[a-zA-Z0-9 ',.()/:-]{1,200}$/, patternHint: 'MIRAI\'s words' },
  },
  // ... and its end: who resumed it (mirai: the cause cleared) and how long it was paused.
  run_resumed: { who: { type: 'enum', values: ['mirai'] }, minutes: count },
  // Unit 58i (58i-9): nothing ready, only waits left (how many, of them plans); and a ticket that
  // woke the run (`woke_by`: your approval or an unpark; `by` is every line's writer, script).
  queue_waiting: { waits: count, plans: count },
  queue_woke: { ticket: TICKET_KEY, woke_by: { type: 'enum', values: ['approval', 'unpark', 'setup', 'dependency'] }, needs: TICKET_KEY },
  // Unit 58i (58i-19, F282): a ticket parked `after-missing` whose named ticket is parked, dropped or
  // set aside, or in a cycle: said once, never waited on silently.
  queue_needs_held: { ticket: TICKET_KEY, needs: TICKET_KEY, why: { type: 'string', pattern: /^[^\u0000-\u001f\u007f]{1,200}$/, patternHint: 'one line' } },
  // Unit 58i (58i-5): the one ticket tried after an unknown stop, and whether it met the same stop.
  unknown_probe: { parked: TICKET_KEY, tried: TICKET_KEY, result: { type: 'enum', values: ['same', 'other'] } },
  // Unit 58i (58i-9, F176): a waiting run set aside by a run you started (its id).
  run_set_aside: { set_aside_by: { type: 'string', pattern: /^r-[0-9]{8}-[0-9]{6}-[a-z0-9]{4}$/, patternHint: 'a run id' } },
  // Unit 58i (58i-4, 58i-5): a ticket the queue run parked: the reason, the original code, its scope,
  // and whether the scope table knew the code.
  queue_park: {
    ticket: TICKET_KEY,
    reason: { type: 'enum', values: ['refused', 'unknown', 'product-question', 'hard-to-undo', 'environment', 'needs-you', 'after-missing'] },
    // 58i-19: the ticket an `after-missing` park waits for.
    needs: TICKET_KEY,
    code: { type: 'string', pattern: /^[a-z][a-z0-9_-]{0,63}$/, patternHint: 'a stop code' },
    scope: { type: 'enum', values: ['ticket', 'unknown'] },
    known: { type: 'enum', values: ['known', 'unknown'] },
  },
  // Unit 55: a queue run's start (its names or --all, the effective preset), each pick and each skip.
  queue_started: { names: { type: 'array', items: TICKET_KEY }, all: { type: 'boolean' }, preset: { type: 'enum', values: Object.keys(PRESETS) }, autonomy: { type: 'string', pattern: /^(on|off: [a-z-]{1,20})$/, patternHint: 'on, or off: <the missing condition>' } },
  queue_pick: { ticket: TICKET_KEY, why: { type: 'string', pattern: /^[^\u0000-\u001f\u007f]{1,200}$/, patternHint: 'one line' } },
  queue_skip: { ticket: TICKET_KEY, code: { type: 'enum', values: ['epic-busy', 'epic-blocked', 'ticket-busy', 'landed-elsewhere', 'merge-method'] } },
  // Unit 51o (F127): your yes in your session to go past the usage reserve for one ticket.
  over_reserve: {
    ticket: { type: 'string', pattern: /^[A-Z][A-Z0-9]{0,9}-\d+$/, patternHint: 'a ticket key' },
    used: pct, left: pct, reserve: pct, next: pct, night: pct, week: pct, night_max: pct, week_max: pct,
    request: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/, patternHint: 'a session request id' },
  },
  // Unit 52: an environment fault (src/run/faults.js), counted by the breaker: where it was seen and
  // how many in a row.
  env_fault: {
    ticket: TICKET_KEY,
    step: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,63}$/, patternHint: 'a step name' },
    code: { type: 'enum', values: FAULT_CODES },
    count: { type: 'integer', min: 1 },
    why: { type: 'string', pattern: /^[^\u0000-\u001f\u007f]{1,300}$/, patternHint: 'one line' },
    where: { type: 'enum', values: ['preflight', 'recheck', 'step', 'test-run', 'wake'] },
    launch_id: LAUNCH_ID,
  },
  // Unit 52: a launch that ended on Claude's API, tried again after a wait.
  api_retry: {
    ticket: TICKET_KEY,
    step: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,63}$/, patternHint: 'a step name' },
    attempt: { type: 'integer', min: 1, max: 3 },
    wait_s: { type: 'integer', min: 0 },
    status: { type: 'integer', min: 100, max: 599 },
    launch_id: LAUNCH_ID,
  },
  // Unit 52: a launch cut short by a fault after the agent worked: its changes saved as a patch.
  // Unit 56c (56c-6): `cause`, env-fault or blocked (a step that ended blocked keeps its work the same way).
  cut_short: { ticket: TICKET_KEY, launch_id: LAUNCH_ID, patch: storeRef, files: count, refunded: { type: 'boolean' }, cause: { type: 'enum', values: ['env-fault', 'blocked', 'needs-you', 'parked', 'left-by-step'] } },
  // Unit 56c (56c-10, F175): one host call retried after a passing fault (no URL, no host text).
  host_retry: { what: { type: 'enum', values: ['mr-create', 'mr-update', 'mr-find', 'api-read'] }, status: { type: 'enum', values: ['5xx', 'graphql'] }, ok: { type: 'boolean' } },
  // Unit 52: the Mac slept during a step.
  wake_gap: { step: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,63}$/, patternHint: 'a step name' }, slept_s: count, recheck: { type: 'enum', values: ['ok', 'failed'] } },
  // Unit 52: the power source at the start, and again on a battery stop.
  power: { source: { type: 'enum', values: ['ac', 'battery', 'unknown'] }, percent: { type: 'integer', min: 0, max: 100 } },
  // Unit 53: a land step's outcome (the failed condition when refused), and a wait for CI at land.
  land: { ticket: TICKET_KEY, outcome: { type: 'enum', values: ['landed', 'refused', 'rebased', 'attempt', 'parked', 'waiting'] }, condition: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,63}$/, patternHint: 'a condition name' } },
  ci_wait: { ticket: TICKET_KEY, waited_s: count, state: { type: 'enum', values: ['passed', 'failed', 'pending', 'none'] } },
  // Unit 56 (56-25): each tool call of one launch, in order: the tool and describeTool's target (a
  // project-relative path, "a file", a level or check name, or null), a subagent's with `sub`.
  // Never a command, a pattern, file content, a URL or the agent's text. Kept with the run log, never
  // pruned with the raw streams (56-27).
  agent_tools: {
    launch_id: LAUNCH_ID,
    calls: {
      type: 'array',
      items: {
        type: 'table',
        fields: {
          i: { type: 'integer', min: 1 },
          tool: { type: 'string', pattern: /^[A-Za-z][A-Za-z0-9_]{0,63}$/, patternHint: 'a tool name' },
          target: { type: 'choice', pick: (v) => (v === null ? { type: 'enum', values: [null] } : CALL_TARGET) },
          sub: { type: 'enum', values: [true] },
        },
        required: ['i', 'tool', 'target'],
      },
    },
    truncated: { type: 'enum', values: [true] },
  },
  // Unit 56: the end-of-run report saved (the run it's for, whether the run was still going, the
  // file names it wrote, names only), or not saved (why, one line).
  report_saved: {
    run: { type: 'string', pattern: RUN_ID, patternHint: 'a run id' },
    partial: { type: 'boolean' },
    files: { type: 'array', items: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/, patternHint: 'a file name' } },
  },
  report_failed: { why: { type: 'string', pattern: /^[^\u0000-\u001f\u007f]{1,200}$/, patternHint: 'one line' } },
  // Unit 56d (56d-10): the shadow phase machine's disagreement with nextStep after a step: the
  // phases the table allowed (`|`-joined, or `refused`), nextStep's, the step and its outcome, and
  // the finding of a known difference. No message text.
  phase_disagree: {
    ticket: TICKET_KEY,
    expected: { type: 'string', pattern: /^[a-z|-]{1,120}$/, patternHint: 'phases joined by |' },
    derived: { type: 'string', pattern: /^[a-z-]{1,20}$/, patternHint: 'a phase' },
    step: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,63}$/, patternHint: 'a step name' },
    outcome: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,39}$/, patternHint: 'an outcome word' },
    known: { type: 'string', pattern: /^(F\d{1,4}|stand-in)$/, patternHint: 'a finding id' },
  },
  // Unit 58j (T5): `mirai stop` asked this run to stop after its step, or at once.
  run_stop_asked: { now: { type: 'boolean' } },
  // Unit 58j (T1): a step stopped for a passing cause and runs once more.
  step_again: { ticket: TICKET_KEY, step: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,63}$/, patternHint: 'a step name' }, cause: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,63}$/, patternHint: 'a cause of src/run/again.js' }, tests: { type: 'array', items: text } },
  // F312: the gate failed on these tests and passed at its second try, on the same head.
  gate_flaky: { ticket: TICKET_KEY, tests: { type: 'array', items: text } },
  // Read in old logs only (56d-9's ladder, gone in 58j): the phase a repeated stop
  // stopped at, the stop's code, the level run, and where it goes.
  stop_escalated: {
    ticket: TICKET_KEY,
    phase: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,63}$/, patternHint: 'a phase or stop kind' },
    code: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,63}$/, patternHint: 'a stop code' },
    level: { type: 'enum', values: ['fresh', 'clean-rebuild', 'replan-clean', 'park'] },
    to: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,63}$/, patternHint: 'a phase' },
  },
});
const OPTIONAL = {
  finding: ['symbol', 'line', 'basis_ref', 'downgraded', 'kind'],
  session_ended: ['note'],
  // What tdd resolved to (unit 23): first when a red check confirmed the plan's red rows.
  checks: ['tdd_applied'],
  run_finished: ['stop_code', 'usage', 'fault_code', 'untouched', 'stop_reason', 'auto_approved', 'waits', 'skipped', 'error_code', 'error_where', 'stop_why', 'stop_next', 'stop_scope', 'stop_rule'],
  run_paused: ['cause'],
  queue_started: ['names', 'all', 'autonomy'],
  // Unit 58i (58i-19): the ticket an `after-missing` park waits for, or the one whose landing woke it.
  queue_park: ['needs'],
  queue_woke: ['needs'],
  env_fault: ['ticket', 'step', 'launch_id'],
  api_retry: ['launch_id', 'status'],
  power: ['percent'],
  cut_short: ['cause'],
  run_started: ['set_aside'],
  land: ['condition'],
  step_again: ['tests'],
  phase_disagree: ['known'],
  agent_tools: ['truncated'],
  over_reserve: ['used', 'left', 'reserve', 'next', 'night', 'week', 'night_max', 'week_max'],
  agent_run: ['docs_files', 'docs_bytes', 'inputs_left_out', 'over_reserve', 'tool_calls', 'rung', 'cost_usd', 'limit_share', 'tier_reason', 'model_used', 'scope_violations', 'tokens_cached', 'agent', 'limit_window', 'resets_at', 'outcome', 'survivors', 'unproven', 'settings_sha256', 'canonical_sha256', 'token_fingerprint', 'claude_code', 'claude_sha256', 'old_pin'],
};
// Rules across fields, per event.
const CHECKS = {
  // Unit 48: kind and a null file go with the categories that are never blocking only.
  finding(line, report) {
    const kinds = Object.hasOwn(NEVER_BLOCKING, line.category) ? NEVER_BLOCKING[line.category] : null;
    if (kinds && line.kind !== undefined && !kinds.includes(line.kind)) report('kind', `a ${line.category} finding's kind is one of ${kinds.join(', ')}`);
    if (!kinds && line.kind !== undefined) report('kind', 'kind goes with the unnecessary and test-scope categories only');
    if (!kinds && line.file === null) report('file', 'only an unnecessary or test-scope finding is logged without a file');
  },
  agent_run(line, report) {
    const unknown = line.limit_share_source === 'unknown';
    if (unknown && line.limit_share !== undefined) report('limit_share', 'limit_share is left out when its source is unknown');
    if (!unknown && line.limit_share === undefined) report('limit_share', 'limit_share is required unless its source is unknown');
  },
};

export function runLogPath(store, runId) {
  if (typeof runId !== 'string' || !RUN_ID.test(runId)) throw new TypeError('not a run id');
  return join(store.dir, 'runs', `${runId}.jsonl`);
}

function lineProblems(line) {
  const fields = RUN_EVENTS[line.event];
  if (!fields) return [`unknown run-log event ${JSON.stringify(String(line.event)).slice(0, 40)}`];
  const node = {
    type: 'table',
    fields: {
      schema_version: { type: 'integer', min: 1, max: RUN_LOG_SCHEMA_VERSION },
      run_id: { type: 'string', pattern: RUN_ID },
      seq: { type: 'integer', min: 1 },
      ts: { type: 'string', pattern: /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{3})?Z$/ },
      item: { type: 'string', pattern: ITEM, patternHint: 'a ticket, a document or "run"' },
      by: { type: 'enum', values: ['script'] },
      event: { type: 'enum', values: Object.keys(RUN_EVENTS) },
      ...fields,
    },
    required: ['schema_version', 'run_id', 'seq', 'ts', 'item', 'by', 'event',
      ...Object.keys(fields).filter((k) => !(OPTIONAL[line.event] ?? []).includes(k))],
    check: CHECKS[line.event] ? (value, _path, report) => CHECKS[line.event](value, (key, reason) => report(key, reason)) : undefined,
  };
  const at = { source: 'run log', line: 1, column: 1 };
  return validate(line, node, () => at).map((p) => p.reason);
}

// Builds and checks a line, without writing it: `{ item, event, ...fields }`. Throws a
// TypeError naming the problems (a RangeError when too long). Callers check a line with it
// before taking its number, so a bad line never uses one up.
export function buildRunLine(runId, seq, line) {
  const { schema_version: _v, run_id: _r, seq: _s, ts: _t, by: _b, ...rest } = line;
  const full = { schema_version: RUN_LOG_SCHEMA_VERSION, run_id: runId, seq, ts: new Date().toISOString(), by: 'script', ...rest };
  const problems = lineProblems(full);
  if (problems.length > 0) throw new TypeError(`run-log line ${String(line.event)}: ${problems.join('; ')}`);
  return jsonLine(full); // also checks the 16 KB line and 4096-character string limits
}

// Appends a checked line. The caller holds the journal lock (journal.js `withSeq`).
export function appendRunLineRaw(store, runId, seq, line) {
  const text = buildRunLine(runId, seq, line);
  ensurePrivateDir(join(store.dir, 'runs'));
  appendLine(runLogPath(store, runId), text);
}

// Reads a run log, checked. A torn last line is skipped and counted; a broken or out-of-order
// line in the middle fails closed.
export function readRunLog(store, runId) {
  const path = runLogPath(store, runId);
  const { entries, torn } = readJsonLines(path, { optional: true });
  let last = 0;
  const lines = entries.map(({ line, value }) => {
    if (value.schema_version > RUN_LOG_SCHEMA_VERSION) {
      throw new StoreError(`${path}:${line}: written by a newer MIRAI`, { path, line, code: 'version', hint: 'update MIRAI before using this store' });
    }
    const problems = lineProblems(value);
    if (problems.length > 0 || value.run_id !== runId) {
      throw new StoreError(`${path}:${line}: not a valid run-log line (${problems[0] ?? 'another run\'s id'})`, { path, line, code: 'corrupt-line', hint: 'run: mirai doctor' });
    }
    if (value.seq <= last) {
      throw new StoreError(`${path}:${line}: seq ${value.seq} is not after ${last}`, { path, line, code: 'order', hint: 'run: mirai doctor' });
    }
    last = value.seq;
    return Object.freeze(value);
  });
  return { lines, torn };
}

// The run ids that have a log, sorted (ids start with their UTC time, so last is newest).
export function runIds(store) {
  const dir = join(store.dir, 'runs');
  if (!checkPrivateDir(dir)) return [];
  return readdirSync(dir).filter((f) => f.endsWith('.jsonl')).map((f) => f.slice(0, -6)).filter((id) => RUN_ID.test(id)).sort();
}

// The highest seq at the end of the newest run logs: the run named in state.json, and the one
// whose id sorts last (in case state.json is gone). For the counter check (05a review note).
export function newestRunLogSeq(store) {
  const ids = new Set();
  const sorted = runIds(store);
  if (sorted.length > 0) ids.add(sorted[sorted.length - 1]);
  const state = readPrivateFile(join(store.dir, 'state.json'), { maxBytes: 16 * 1024, optional: true });
  if (state !== null) {
    try {
      const id = JSON.parse(state).run_id;
      if (typeof id === 'string' && RUN_ID.test(id) && sorted.includes(id)) ids.add(id);
    } catch {
      // a broken state.json is reported by readRunState; here it only can't name a run
    }
  }
  let highest = 0;
  for (const id of ids) {
    const last = lastJsonLine(runLogPath(store, id));
    if (Number.isSafeInteger(last?.seq) && last.seq > highest) highest = last.seq;
  }
  return highest;
}
