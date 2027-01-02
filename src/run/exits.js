import { PARK_REASONS } from '../status/machines.js';
import { routeOf } from './scope.js';

// Unit 56d (56d-7, 56d-8): the recovery map. One table names, for every way a run can stop, the
// commands that change state. The stop line prints "yours: <command>". The fix rule (56d-13): a new
// stop is a row here plus a test, never a new branch in drive.js. What MIRAI tries again by itself
// first is a closed list of its own (58j-T1, src/run/again.js).
//
// A row: { match: { kind, code }, commands, scope }. `code` is exact, a step prefix ending in `-*` (a
// step's stop with any outcome), or absent (any stop of that kind). `<T>` is the ticket.
// Borrowed from bmad-loop (~/Projects/mirai-sources/bmad-loop, f580868): no retry into the same wall
// (escalation.py:605); `resolve` = fix, re-arm, resume (cli.py:12077), each exit's shape.

// The commands that only look: a row whose only command is one of these is no exit (56d-8).
export const LOOKS = Object.freeze(['show', 'status', 'log']);

// Unit 58i (58i-1, A.2): each row's scope (src/run/scope.js): run, ticket or end.
const scopeOfMatch = (kind, code) => {
  const c = typeof code === 'string' && code.endsWith('-*') ? `${code.slice(0, -1)}x` : code;
  return routeOf({ kind, ...(c ? { code: c } : {}), ...(kind === 'parked' && c ? { park_reason: c } : {}), ...(['breaker', 'fault'].includes(kind) ? { fault_code: 'docker-down' } : {}) }).scope;
};
const you = (kind, code, commands) => ({ match: { kind, ...(code ? { code } : {}) }, commands, scope: scopeOfMatch(kind, code) });

// Each park reason's exit (unit 30c, F23: no dead ends; unit 46: the loop guard's parks grant rounds).
const PARK_EXITS = Object.freeze({
  disputed: ['mirai unpark <T> --retry', 'mirai unpark <T> --accept <finding-id>'],
  'deps-review': ['mirai unpark <T> --accept-deps'],
  'sign-proofs': ['mirai gate record <T>'],
  'adr-conflict': ['mirai unpark <T> --retry'],
  'bad-plan': ['mirai unpark <T> --retry', 'mirai unpark <T> --replan'],
  'rebase-conflict': ['mirai unpark <T> --retry'],
  // Unit 58i: parks of a queue run.
  refused: ['mirai unpark <T> --retry'],
  unknown: ['mirai unpark <T> --retry'],
  'product-question': ['mirai unpark <T> --retry'],
  'hard-to-undo': ['mirai unpark <T> --retry'],
  // Unit 58i (58i-19, F282): a step of an epic ticket that stopped for you; and a ticket that waits
  // for another ticket of its epic to land (it wakes by itself; the retry builds it now anyway).
  'needs-you': ['mirai unpark <T> --retry'],
  'after-missing': ['mirai unpark <T> --retry'],
});

export const EXITS = Object.freeze([
  // Parks: every reason waits for you.
  ...PARK_REASONS.map((r) => you('parked', r, PARK_EXITS[r] ?? ['mirai unpark <T> --retry', 'mirai unpark <T> --drop'])),
  you('parked', 'no-reason', ['mirai unpark <T> --retry']),
  // Gates: yours.
  you('gate-plan', null, ['mirai approve <T> --plan', 'mirai run <T>']),
  you('gate-qa', null, ['mirai approve <T> --qa', 'mirai run <T>']),
  you('gate-proofs', null, ['mirai gate record <T>', 'mirai run <T>']),
  // A step's stop, any outcome. A build or a fix round is started again by name: `mirai run` would
  // only read the same stop from its record.
  you('needs-you', 'build-*', ['mirai build <T>', 'mirai restart <T>']),
  you('needs-you', 'fix-*', ['mirai fix <T>', 'mirai restart <T>']),
  you('needs-you', 'recheck-*', ['mirai build <T> --recheck', 'mirai restart <T>']),
  you('needs-you', 'plan-*', ['mirai run <T>']),
  you('needs-you', 'review-*', ['mirai run <T>']),
  you('needs-you', 'judge-*', ['mirai run <T>']),
  you('needs-you', 'qa-*', ['mirai run <T>']),
  you('needs-you', 'e2e-*', ['mirai run <T>']),
  you('needs-you', 'proofs-*', ['mirai run <T>']),
  you('needs-you', 'rebase-*', ['mirai run <T>']),
  you('needs-you', 'max-steps', ['mirai run <T>']),
  // The host's side of a step: yours (a merge setting, the host's CI, its login).
  you('needs-you', 'ship-*', ['mirai run <T>']),
  you('needs-you', 'land-*', ['mirai run <T>']),
  // nextStep's own stops (src/run/drive.js).
  you('needs-you', 'no-plan', ['mirai drop <T>']),
  you('needs-you', 'no-branch', ['mirai handover <T>']),
  // F295: a plan changed since the build (not a rejection: that one MIRAI acts on by itself).
  you('needs-you', 'plan-not-approved', ['mirai approve <T> --plan']),
  you('needs-you', 'review-protected', ['mirai handover <T>', 'mirai handback <T> --rex-only --accept-protected <path>']),
  you('needs-you', 'qa-rejected', ['mirai send-back <T>', 'mirai unpark <T> --retry', 'mirai drop <T>']),
  you('needs-you', 'state-*', ['mirai review-mr <T>', 'mirai handback <T> --kai']),
  // Unit 58i (58i-16): a plan whose QA need has no command waits; adding it (committed on the
  // integration branch) lets the run take it, or the next run.
  you('needs-you', 'needs-setup', ['mirai run <T>']),
  // The run's own stops: yours.
  you('interrupted', null, ['mirai resume', 'mirai run <T>']),
  you('limit', null, ['mirai resume']),
  you('max-hours', null, ['mirai resume']),
  you('breaker', null, ['mirai resume']),
  you('fault', null, ['mirai resume']),
  you('power', null, ['mirai resume']),
  you('baseline', null, ['mirai baseline']),
  you('redteam-stale', null, ['mirai redteam run --kept', 'mirai resume']),
  you('error', null, ['mirai resume']),
  // Unit 58i (58i-3, 58i-5, 58i-9): a pause past run.idle_hours (or the same unknown stop twice), and
  // a waiting run that ended at run.idle_hours or was set aside: the queue is kept.
  you('paused-out', null, ['mirai resume']),
  you('waiting', null, ['mirai inbox', 'mirai resume']),
  // Refusals on the run path that stop it, each with its exit (the rest: NOT_A_STOP below).
  you('refused', 'dirty-tree', ['mirai discard <T>']),
  // F295: the land's own plan gate (a rejection: the next run acts on it; a changed plan: approve it
  // again; a record naming no plan: your own hand-over).
  you('refused', 'plan-rejected', ['mirai run <T>']),
  you('refused', 'plan-not-approved', ['mirai approve <T> --plan']),
  you('refused', 'no-build-record', ['mirai handover <T>']),
  you('refused', 'wrong-branch', ['mirai run <T>']),
  you('refused', 'qa-login', ['mirai run <T>']),
  you('refused', 'power', ['mirai resume']),
  you('refused', 'needs-machine-key', ['mirai key new --machine', 'mirai key publish']),
  you('refused', 'unknown-ticket', ['mirai approve <T> --file <path>']),
  you('refused', 'not-runnable', ['mirai approve <T> --file <path>']),
  // F168: someone else pushed to the ticket's branch; MIRAI never overwrites it.
  you('refused', 'remote-moved', ['mirai handover <T>']),
  // 56c-10: the host failed twice with a passing fault; the stop names the hand command.
  you('refused', 'host-transient', ['mirai run <T>']),
  you('refused', 'ticket-busy', ['mirai run <T>']),
  // 56d-11: a lone ticket's docs merge request waits on the host (a required review or check).
  you('refused', 'lone-docs-waiting', ['mirai run <T>']),
  you('refused', 'landed-elsewhere', ['mirai drop <T>']),
  you('refused', 'gh-auth', ['gh auth login', 'mirai run <T>']),
  you('refused', 'glab-auth', ['glab auth login', 'mirai run <T>']),
  you('refused', 'docker-down', ['mirai run <T>']),
  you('refused', 'run-going', ['mirai resume']),
  you('refused', 'not-resumable', ['mirai run <T>']),
  you('refused', 'merge-method', ['mirai doctor', 'mirai run <T>']),
  you('refused', 'epic-busy', ['mirai run <T>']),
  you('refused', 'epic-blocked', ['mirai run <T>']),
  you('refused', 'redteam-blocker-seen', ['mirai redteam run --kept']),
  you('refused', 'tested-claude-changed', ['mirai redteam run --kept']),
  you('refused', 'plan-not-approved', ['mirai approve <T> --plan']),
  you('refused', 'baseline-grew', ['mirai baseline --force']),
  you('refused', 'interrupted', ['mirai resume']),
  you('refused', 'git-interrupted', ['mirai resume']),
  // Unit 58j (T4): MIRAI's two new plans are used; yours are unlimited.
  you('refused', 'replan-limit', ['mirai restart <T> --replan']),
  // Unit 58h (58h-2): the launch's size check, hit: a MIRAI bug (its fitter should have kept the folder
  // under); once fixed, the run goes on from the same step.
  you('refused', 'inputs-over-budget', ['mirai resume']),
]);

// Codes thrown on the run path that are not stops of their own, each family with its reason. A
// refusal in one of these families still stops the run as `refused`, and its line says "yours:"
// with the refusal's own hint, which names the fix where it is.
export const NOT_A_STOP = Object.freeze([
  // F290: running it again never helps; the hint says the integration-branch route and the reset.
  { reason: 'a commit on the epic branch MIRAI can\'t account for (one made or merged by hand): running again won\'t help, and neither will a revert; the refusal\'s hint says how changes come in (the integration branch, then mirai epic sync)', pattern: /^epic-branch-not-mirai$/ },
  { reason: 'a value, argument or file in the wrong form: the refusal names it, and it is fixed where it was written', pattern: /^(bad|malformed)(-|$)|^(syntax|type|range|unclosed|order|loose|duplicate|duplicate-ticket|not-utf8|case-clash|journey-numbering|block-too-large|too-large|too-many|too-many-findings|too-many-ignored|inputs-too-large|docs-too-large|verify-too-large|git-output-too-large|base-too-large|copy-too-large|copy-type|copy-list|copy-link|copy-hardlink|link-in-folder|symlink|lock-symlink|package-symlink|base-symlink|hidden-files|git-file|not-file|not-folder|base-not-file|required|missing|malformed-diff)$/ },
  { reason: 'a store or record that can\'t be read or doesn\'t verify: mirai doctor names the fix', pattern: /^(corrupt|corrupt-line|counter-behind|unreadable|unreadable-ignored|stale-write|status-mismatch|trust-tampered|trust-record|unsigned|unverifiable|revoked|key-revoked|identity-changed|lock-format|lock-invalid|lock-newer|hooks-record|round-replayed|request-used|grant-used)$|-unreadable$|-invalid$/ },
  { reason: 'something not set up yet (a tool, a key, a file, a config): mirai doctor or the hint names the setup command', pattern: /^(no|not)-|^(unknown|needs)-|^(git-old|glab-old|claude-not-native|tls-off|verify-off|commit-format-unset|personal-models|ticket-not-found|local-store|two-homes|integration-branch|registry|remotes|repo-config|repo-lfs|repo-nested|repo-shape|shallow|sparse-checkout|inside-work-tree|wrong-host|host-unsupported|credential|installed|install-failed|image-build|compose-config|compose-refused|dockerfile-scripts|stray-framework|old-framework-copy|framework-changed|base-framework-changed|renamed-role|agent-read-only|agent-role|reader-tools|key-exists|key-kind|key-locked|key-mismatch|weak-passphrase|revoke-reason|version|downgrade|manifest-choice|quick-track|code-paths-hide|docs-root-backtick|overlay-widened|settings-changed|tested-claude-changed)$/ },
  { reason: 'a document or decision of yours not given yet: the refusal names the approve, publish or merge command; on the run path nextStep waits at the gate first', pattern: /-not-approved$|-not-required$|^(input-not-approved|not-approved-kind|accept-unsigned|interview-open|proposal-open|questions-lint|questions-not-approved|prd-behind-answer|business-change-stale|docs-gaps|docs-changed-there|docs-in-code-mr|docs-loop-unreadable|lone-ticket-interview|set-not-whole|decisions-open|decisions-not-written|answers-pending|already-approved|ticket-of-epic|cites-code|adr-folder|adr-not-proposed|author-reviews|investigation-not-yet|reader-not-started|human-only|needs-terminal|cancelled|preflight|verify|verify-again|verify-first|already-passed|already-reviewed|nothing-to-decide|nothing-to-fix|nothing-to-prove|nothing-to-publish|nothing-to-review|drop-blocked)$/ },
  { reason: 'a decision of yours while a step ran (src/agent/work.js): the step ends with nothing written and the ticket is read again; never a stop', pattern: /^taken-back$/ },
  { reason: 'a git or host operation that failed: the refusal says which, and the same MIRAI command runs it again', pattern: /^git-|^(fetch-failed|fetch-first|push-refused|remote-failed|host-failed|ref-moved|branch-mismatch|branch-handed-over|branch-not-mirai|epic-branch|epic-diverged|epic-not-pushed|on-epic-branch|base-moved|base-blob|base-not-pushed|build-moved|tree-changed|changed-after-commit|changed-before-commit|repo-changed|plan-changed|ticket-changed|frozen-changed|config-mismatch|conflict|dirty|gate-branch|gate-dirty|holder-failed|cleanup-failed|inspect|inspect-mismatch|stack-down|stale-bundle|test-busy|trust-busy|baseline-busy|locked|exists|registered|ignored|ignored-pending|qa-command-fixed|review-stale|claude-failed|claude-gap|trace-fail|proofs|ci-failed|ci-pending|mr-base-mismatch|mr-checking|mr-closed|mr-head-moved|mr-locked|mr-merged|mr-not-mergeable|not-a-dispute|not-a-sync|not-blocked|not-docs-only|not-e2e|not-e2e-ready|not-epic|not-fixable|not-lone|not-ours|not-qa-ready|not-questions|not-ready|not-reviewable|not-reviewed|not-the-reviewer|not-ticket-interview|overlay-invalid|overlay-not-approved)$/ },
]);

export function notAStop(code) {
  return NOT_A_STOP.find((f) => f.pattern.test(code)) ?? null;
}

// The code a stop is matched by: its own, a park's reason, or none.
export function stopCode(stop) {
  if (!stop) return null;
  if (typeof stop.code === 'string' && stop.code) return stop.code;
  if (stop.kind === 'parked') return stop.park_reason ?? 'no-reason';
  return null;
}

const codeMatches = (want, code) => (want === undefined ? 'kind' : want === code ? 'exact' : want.endsWith('-*') && typeof code === 'string' && code.startsWith(want.slice(0, -1)) ? 'prefix' : null);

// The row for a stop: an exact code first, then a step prefix, then the kind's own row.
export function exitOf(stop) {
  if (!stop?.kind) return null;
  const code = stopCode(stop);
  let best = null;
  const rank = { exact: 3, prefix: 2, kind: 1 };
  for (const row of EXITS) {
    if (row.match.kind !== stop.kind) continue;
    const m = codeMatches(row.match.code, code);
    if (m && (!best || rank[m] > best.rank)) best = { row, rank: rank[m] };
  }
  return best?.row ?? null;
}

export const fill = (command, ticket) => (ticket ? command.split('<T>').join(ticket) : command);

// The stop's line: "yours: <command>, or <command>". A stop that ends a run is always yours: what
// MIRAI can settle by itself it settles before (src/run/again.js, and a new plan).
export function exitLine(stop, ticket) {
  const row = exitOf(stop);
  if (!row) return stop?.next ? `yours: ${stop.next}` : null;
  // `stop.retry`: the keyless command your session still has (src/run/session-retry.js), so it comes first.
  return `yours: ${[...(stop.retry ? [`/${stop.retry} (no key)`] : []), ...row.commands].map((c) => fill(c, ticket)).join(', or ')}`;
}
