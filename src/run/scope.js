import { ConfigError, StoreError } from '../cli/errors.js';
import { TrustError } from '../trust/verify.js';
import { envFault } from './faults.js';

// Unit 58i (58i-1, 58i-2): one closed scope table for every way a queue run can stop. design/22
// found the cause of BKT-60's short runs: stops were listed state by state, and one that wasn't on
// the list ended the whole run. Here each stop is classified once, by scope:
//
// - `run`: a machine problem (Docker, the battery, a login, the network, your usage). The run
//   pauses, no ticket parks, the ticket keeps its step. `resumes: 'auto'` ones are checked and
//   resumed by MIRAI; `manual` ones (MIRAI can't see their fix) say the command and wait for
//   `mirai resume` or `/mirai run <epic>`.
// - `ticket`: that ticket's own problem. It waits at a gate, waits for you, is skipped for now, or
//   parks with its own code; its `after:` chain waits and the rest go on.
// - `end`: your limits (run.max_hours, Ctrl-C): the run ends, resumable.
// - `unknown`: anything not in this table, and an unexpected error in a ticket's step. The queue parks
//   the ticket and tries one ticket outside its chain (src/run/queue.js); scripts decide, never an agent.
//
// The fix rule (56d-13) holds here too: a new stop is a row in this table plus a test.

export const SCOPES = Object.freeze(['run', 'ticket', 'end', 'unknown']);
export const ROUTES = Object.freeze(['pause', 'gate', 'wait', 'skip', 'park', 'parked', 'end', 'unknown']);

// What MIRAI checks while a run is paused, each in words: "resumes when <words>".
export const CAUSES = Object.freeze({
  docker: 'Docker answers again',
  power: 'the Mac is plugged in',
  'host-login': 'the host\'s login works (gh auth status)',
  network: 'the network answers',
  usage: 'your usage resets',
  'claude-login': 'Claude\'s login works again',
});

const run = (cause, words, extra = {}) => ({ scope: 'run', route: 'pause', resumes: 'auto', cause, words, ...extra });
const manual = (command, words) => ({ scope: 'run', route: 'pause', resumes: 'manual', command, words });
const ticket = (route, words, extra = {}) => ({ scope: 'ticket', route, words, ...extra });
const end = (words) => ({ scope: 'end', route: 'end', words });

// The run-wide codes (A.1). The last ones resume on a command: MIRAI can't see their fix.
export const RUN_CODES = Object.freeze({
  'docker-down': run('docker', 'Docker doesn\'t answer'),
  sleep: run('docker', 'the Mac slept and Docker didn\'t come back'),
  'no-image': run('docker', 'a service\'s image isn\'t on this Mac'),
  'disk-full': run('docker', 'Docker\'s or the Mac\'s disk is full'),
  // At a preflight on the integration branch; inside a ticket's step it is the ticket's (below).
  'stack-down': run('docker', 'the app\'s containers won\'t start on the integration branch'),
  api: run('network', 'Claude\'s API kept failing'),
  // F372: comes back as often as the internet goes; the ticket's only when the network answers (src/run/queue.js).
  offline: run('network', 'no internet: Claude\'s API can\'t be reached'),
  'host-transient': run('network', 'the host can\'t be reached or keeps failing'),
  login: run('claude-login', 'the login token was refused'),
  'gh-auth': run('host-login', 'the GitHub login doesn\'t work'),
  'glab-auth': run('host-login', 'the GitLab login doesn\'t work'),
  power: run('power', 'the battery is low'),
  'redteam-stale': manual('mirai redteam run --kept, then mirai resume', 'the red team is stale'),
  'redteam-blocker-seen': manual('mirai redteam run --kept, then mirai resume', 'the red team saw a blocker'),
  'tested-claude-changed': manual('mirai redteam run --kept, then mirai resume', 'Claude Code changed since the red team'),
  'baseline-grew': manual('mirai baseline --force, then mirai resume', 'the integration branch\'s baseline grew'),
  'needs-machine-key': manual('mirai key new --machine, mirai key publish, then mirai resume', 'the machine key isn\'t ready here'),
  // The checkout itself: every ticket would meet it.
  'dirty-tree': manual('commit or stash the changes (or mirai discard <ticket>), then mirai resume', 'the work tree has uncommitted changes'),
  'wrong-branch': manual('git switch <the integration branch>, then mirai resume', 'the checkout is on another branch'),
  launch: manual('mirai doctor, then mirai resume', 'Claude Code didn\'t start as MIRAI launched it'),
  machine: manual('mirai doctor, then mirai resume', 'MIRAI couldn\'t check the machine'),
});

// The ticket codes (A.1): gates, waits, parks and skips; each is that ticket's own.
export const TICKET_CODES = Object.freeze({
  'plan-waits': ticket('gate', 'its plan waits for your approval'),
  // Unit 55: started elsewhere, or held by another laptop: asked again later in the run.
  'epic-busy': ticket('skip', 'its epic is busy on another machine'),
  'epic-blocked': ticket('skip', 'its epic is blocked'),
  // 58j (S3): the drive reads the ticket again, so this never ends a step's ticket.
  'replan-limit': ticket('park', 'MIRAI\'s two new plans for it are used'),
  'taken-back': ticket('skip', 'you decided about it while a step ran'),
  'ticket-busy': ticket('skip', 'it is in progress on another machine'),
  'landed-elsewhere': ticket('skip', 'it was built on another machine'),
  'merge-method': ticket('skip', 'the host doesn\'t allow merge commits'),
  // 58i-13: a ticket edited after its approval (the set's or its own) waits for its own approval.
  'ticket-changed': ticket('wait', 'it changed after your approval: it waits for its own approval'),
  'no-ticket-approval': ticket('wait', 'it has no approval of yours'),
  'plan-not-approved': ticket('wait', 'its plan isn\'t approved'),
  // F295: the land's plan gate. A rejection that came after the ticket's last step: asked again,
  // and the next pick acts on it (the old work set aside, the re-plan). A record naming no plan: yours.
  'plan-rejected': ticket('skip', 'your plan rejection came after its last step: the next pick acts on it'),
  'no-build-record': ticket('park', 'its build record names no plan it was built from', { park: 'needs-you' }),
  'lone-docs-waiting': ticket('wait', 'its docs change waits on the host to merge'),
  'not-ready': ticket('wait', 'it isn\'t ready for a plan'),
  'not-runnable': ticket('skip', 'it isn\'t runnable in its state'),
  'unknown-ticket': ticket('skip', 'MIRAI has no status for it'),
  // Parks: the ticket's own change or inputs.
  'review-protected': ticket('park', 'its change touches a protected path'),
  'inputs-too-large': ticket('park', 'its required inputs are larger than a launch takes'),
  'inputs-over-budget': ticket('park', 'its launch folder was over the input cap'),
  'bad-inputs': ticket('park', 'its launch inputs were refused'),
  'docs-too-large': ticket('park', 'its documents are more than MIRAI reads'),
  'rebase-conflict': ticket('park', 'its branch no longer rebases cleanly'),
  'remote-moved': ticket('park', 'someone else pushed to its branch'),
  'qa-login': ticket('park', 'QA couldn\'t log in to the app'),
  // Inside a ticket's step: its own change may have broken the stack (A.1).
  'stack-down-step': ticket('park', 'the app\'s containers won\'t start with its change', { park: 'environment' }),
  'product-question': ticket('park', 'it has a product question for you', { park: 'product-question' }),
  // Unit 58i (58i-19, F282): an epic ticket's step that stopped for you parks it (the epic goes on);
  // a ticket that needs an unlanded ticket of its epic parks until that one lands.
  'after-missing': ticket('park', 'it needs a ticket of its epic that hasn\'t landed', { park: 'after-missing' }),
  'needs-cycle': ticket('park', 'it and another ticket of its epic need each other', { park: 'needs-you' }),
  'needs-again': ticket('park', 'it stopped again for the ticket it woke for', { park: 'needs-you' }),
  'needs-foreign': ticket('park', 'it needs a ticket outside its epic', { park: 'needs-you' }),
  'needs-unknown': ticket('park', 'it needs a ticket MIRAI doesn\'t know', { park: 'needs-you' }),
  'needs-landed': ticket('park', 'it stopped for a ticket that already landed', { park: 'needs-you' }),
});

// Your limits: the run ends, resumable.
export const END_CODES = Object.freeze({
  'max-hours': end('the run reached run.max_hours'),
  interrupted: end('stopped by you'),
  'git-interrupted': end('stopped by you during a git call'),
  killed: end('the step was stopped'),
  'run-going': end('another run is going'),
  'not-resumable': end('the run can\'t be resumed'),
  // Unit 58i: a pause that ran out (no code of its own), and a waiting run that ended (58i-9).
  'paused-out': end('the run was paused past run.idle_hours'),
  waiting: end('nothing was ready for run.idle_hours, or another run set this one aside; the queue is kept'),
});

// The reasoned families of src/run/exits.js's NOT_A_STOP, each with its scope (58i-1: every code
// the run path throws has one). Matched after the exact codes above.
export const FAMILIES = Object.freeze([
  { name: 'wrong-form', test: /^(bad|malformed)(-|$)|^(syntax|type|range|unclosed|order|loose|duplicate|duplicate-ticket|not-utf8|case-clash|journey-numbering|block-too-large|too-large|too-many|too-many-findings|too-many-ignored|verify-too-large|git-output-too-large|base-too-large|copy-too-large|copy-type|copy-list|copy-link|copy-hardlink|link-in-folder|symlink|lock-symlink|package-symlink|base-symlink|hidden-files|git-file|not-file|not-folder|base-not-file|required|missing|malformed-diff)$/, entry: ticket('park', 'a value, argument or file of this ticket is in the wrong form') },
  { name: 'store-unreadable', test: /^(corrupt|corrupt-line|counter-behind|unreadable|unreadable-ignored|stale-write|status-mismatch|trust-tampered|trust-record|unsigned|unverifiable|revoked|key-revoked|identity-changed|lock-format|lock-invalid|lock-newer|hooks-record|round-replayed|request-used|grant-used)$|-unreadable$|-invalid$/, entry: manual('mirai doctor, then mirai resume', 'a store or record can\'t be read or doesn\'t verify') },
  { name: 'document-not-given', test: /-not-approved$|-not-required$|^(input-not-approved|not-approved-kind|accept-unsigned|interview-open|proposal-open|questions-lint|questions-not-approved|prd-behind-answer|business-change-stale|docs-gaps|docs-changed-there|docs-in-code-mr|docs-loop-unreadable|lone-ticket-interview|set-not-whole|decisions-open|decisions-not-written|answers-pending|already-approved|ticket-of-epic|cites-code|adr-folder|adr-not-proposed|author-reviews|investigation-not-yet|reader-not-started|human-only|needs-terminal|cancelled|preflight|verify|verify-again|verify-first|already-passed|already-reviewed|nothing-to-decide|nothing-to-fix|nothing-to-prove|nothing-to-publish|nothing-to-review|drop-blocked)$/, entry: ticket('wait', 'a document or decision of yours for this ticket isn\'t given yet') },
  { name: 'not-set-up', test: /^(no|not)-|^(unknown|needs)-|^(git-old|glab-old|claude-not-native|tls-off|verify-off|commit-format-unset|personal-models|ticket-not-found|local-store|two-homes|integration-branch|registry|remotes|repo-config|repo-lfs|repo-nested|repo-shape|shallow|sparse-checkout|inside-work-tree|wrong-host|host-unsupported|credential|installed|install-failed|image-build|compose-config|compose-refused|dockerfile-scripts|stray-framework|old-framework-copy|framework-changed|base-framework-changed|renamed-role|agent-read-only|agent-role|reader-tools|key-exists|key-kind|key-locked|key-mismatch|weak-passphrase|revoke-reason|version|downgrade|manifest-choice|quick-track|code-paths-hide|docs-root-backtick|overlay-widened|settings-changed)$/, entry: manual('mirai doctor (it names the setup command), then mirai resume', 'something MIRAI needs isn\'t set up') },
  { name: 'git-host', test: /^git-|^(fetch-failed|fetch-first|push-refused|remote-failed|host-failed|ref-moved|branch-mismatch|branch-handed-over|branch-not-mirai|epic-branch|epic-branch-not-mirai|epic-diverged|epic-not-pushed|on-epic-branch|base-moved|base-blob|base-not-pushed|build-moved|tree-changed|changed-after-commit|changed-before-commit|repo-changed|plan-changed|frozen-changed|config-mismatch|conflict|dirty|gate-branch|gate-dirty|holder-failed|cleanup-failed|inspect|inspect-mismatch|stale-bundle|test-busy|trust-busy|baseline-busy|locked|exists|registered|ignored|ignored-pending|qa-command-fixed|review-stale|claude-failed|claude-gap|trace-fail|proofs|ci-failed|ci-pending|mr-base-mismatch|mr-checking|mr-closed|mr-head-moved|mr-locked|mr-merged|mr-not-mergeable|not-a-dispute|not-a-sync|not-blocked|not-docs-only|not-e2e|not-e2e-ready|not-epic|not-fixable|not-lone|not-ours|not-qa-ready|not-questions|not-reviewable|not-reviewed|not-the-reviewer|not-ticket-interview|overlay-invalid|overlay-not-approved)$/, entry: ticket('park', 'a git or host operation for this ticket failed') },
]);

const UNKNOWN_WORDS = 'a stop MIRAI doesn\'t know';
const PLAIN = /^[a-z][a-z0-9-]{0,63}$/;

// The code a stop is classified by.
export function codeOf(stop) {
  if (!stop) return null;
  if (stop.kind === 'parked') return stop.park_reason ?? (typeof stop.code === 'string' ? stop.code : 'no-reason');
  if ((stop.kind === 'breaker' || stop.kind === 'fault') && typeof stop.fault_code === 'string') return stop.fault_code;
  if (typeof stop.code === 'string' && stop.code) return stop.code;
  return null;
}

const routed = (code, entry, rule) => ({ code, known: true, rule, ...entry });

// A stop → { scope, route, code, known, rule, words, resumes?, cause?, command?, park? }.
// `rule` names the row that fired ("run: docker-down", "family: git-host", "unknown").
export function routeOf(stop) {
  const code = codeOf(stop);
  const kind = stop?.kind ?? null;
  if (kind === 'gate-plan' || kind === 'gate-qa' || kind === 'gate-proofs') return routed(code ?? kind, ticket('gate', kind === 'gate-plan' ? 'its plan waits for your approval' : kind === 'gate-qa' ? 'its QA pass waits for your approval' : 'its proofs are signed in your terminal'), `ticket: ${kind}`);
  if (kind === 'parked') return routed(code, ticket('parked', `it is parked (${code ?? 'no reason'})`), `ticket: parked (${code ?? 'no-reason'})`);
  if (kind === 'needs-you') return routed(code ?? 'needs-you', ticket('wait', 'a step of it stopped for you'), `ticket: needs-you${code ? ` (${code})` : ''}`);
  if (kind === 'max-hours' || code === 'max-hours') return routed('max-hours', END_CODES['max-hours'], 'end: max-hours');
  if (kind === 'interrupted') return routed(code ?? 'interrupted', END_CODES.interrupted, 'end: interrupted');
  if (kind === 'limit' || /^usage-[a-z_-]+$/.test(String(code ?? ''))) return routed(code ?? 'usage-limit', run('usage', 'a usage limit'), `run: ${code ?? 'usage-limit'}`);
  if (kind === 'power') return routed('power', RUN_CODES.power, 'run: power');
  if (kind === 'redteam-stale') return routed('redteam-stale', RUN_CODES['redteam-stale'], 'run: redteam-stale');
  if (kind === 'baseline') return routed(code ?? 'baseline', manual('mirai baseline, then mirai resume', 'the integration branch\'s baseline can\'t be used'), 'run: baseline');
  if ((kind === 'breaker' || kind === 'fault') && code === 'stack-down' && stop.where && stop.where !== 'preflight') return routed('stack-down', TICKET_CODES['stack-down-step'], 'ticket: stack-down inside a step');
  if (code && Object.hasOwn(RUN_CODES, code)) return routed(code, RUN_CODES[code], `run: ${code}`);
  if (code && Object.hasOwn(END_CODES, code)) return routed(code, END_CODES[code], `end: ${code}`);
  if (code && Object.hasOwn(TICKET_CODES, code)) return routed(code, TICKET_CODES[code], `ticket: ${code}`);
  // Unit 58i: a run's own end once paused or waiting past run.idle_hours. A pause that ran out keeps
  // its cause's code (matched above); the same unknown stop twice stays unknown.
  if ((kind === 'paused-out' && !code) || kind === 'waiting') return routed(code ?? kind, END_CODES[kind], `end: ${kind}`);
  // An unexpected throw: the unknown rule's own case, with its words (`wholeRun` below: the ones that stop the run).
  if (kind === 'error') return { scope: 'unknown', route: 'unknown', code: code && PLAIN.test(code) ? code : 'unexpected-error', known: false, rule: 'unknown: error', words: 'an unexpected error' };
  if (kind === 'refused' && code) {
    const fam = FAMILIES.find((x) => x.test.test(code));
    if (fam) return routed(code, fam.entry, `family: ${fam.name}`);
  }
  return { scope: 'unknown', route: 'unknown', code: code && PLAIN.test(code) ? code : 'unknown', known: false, rule: 'unknown', words: UNKNOWN_WORDS };
}

// The errors that stop the whole run at once, wherever they were thrown: the config, the store and its
// journal, trust, the keys and the disk. Going on with one of them broken could do harm. A StoreError
// that names no file is git's or an argument's, and a ConfigError about a document (`.md`) is its
// frontmatter's: both that ticket's own. Your Ctrl-C during a git call ends the run too.
const MACHINE_ERRNO = /^(ENOSPC|EDQUOT|EIO|EROFS|EMFILE|ENFILE|ENOMEM|EACCES|EPERM)$/;
// A lock another MIRAI holds passes by itself: never the run's end.
export function wholeRun(err) {
  if (['locked', 'trust-busy'].includes(err?.code)) return false;
  if (err instanceof TrustError || (err instanceof StoreError && (err.path || err.code === 'bad-key'))) return true;
  if (err instanceof ConfigError) return !/\.md$/.test(err.source ?? '');
  return MACHINE_ERRNO.test(err?.code ?? '') || envFault(err) !== null || ['run', 'end'].includes(routeOf({ kind: 'refused', code: err?.code }).scope);
}

// How a stop resumes: `auto: <cause>` or `manual: <command>`, or null for a ticket's own stop.
export function resumesOf(route) {
  if (route.scope === 'run') return route.resumes === 'auto' ? `auto: ${CAUSES[route.cause] ?? route.cause}` : `manual: ${route.command}`;
  if (route.scope === 'end') return 'manual: mirai resume';
  if (route.scope === 'unknown') return 'manual: mirai resume';
  return null;
}

// Unit 58i (58i-1): one stop record for every stop. The session's run end, `mirai report` and the
// notification print from it. A stop with no reason (no `why` of its own and no words in the
// table) is refused: every stop says reason, rule and next step.
export function stopRecord({ stop, ticket: key = null, step = null, tried = [] }) {
  if (!stop || typeof stop !== 'object') throw new TypeError('a stop record needs a stop');
  const r = routeOf(stop);
  const reason = oneLine(stop.why) || (r.known ? r.words : '');
  if (!reason) throw new TypeError(`the stop ${r.code} has no reason`);
  const next = oneLine(stop.next) || (r.command ?? null) || (r.scope === 'ticket' && key ? `mirai show ${key}` : 'mirai resume');
  return {
    ticket: key ?? stop.ticket ?? null,
    step: step ?? stop.step ?? null,
    code: r.code,
    scope: r.scope === 'end' ? 'run' : r.scope === 'unknown' ? 'ticket' : r.scope,
    known: r.known,
    route: r.route,
    reason,
    rule: r.rule,
    tried: Array.isArray(tried) ? tried.slice(0, 10) : [],
    next,
    resumes: resumesOf(r),
  };
}

const oneLine = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f‪-‮⁦-⁩]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, 500);
