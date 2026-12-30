// Unit 52 (Scope 2a): what an environment fault is, in one place. A fault is something that isn't
// the code's: Docker not answering, the app's containers not starting, an image missing, a full
// disk, Claude's API failing after its backoff, no connection to it, a refused login, Claude Code not starting as MIRAI
// launched it, the machine not checkable, or a sleep Docker didn't come back from. The table below
// is the whole list: anything else (a failing test, a plan or lint problem, an agent's own failure,
// a safety refusal, a loop-guard park, a QA or review verdict, a usage limit, Ctrl-C) is not one.
//
// `envFault(x)` reads any of: a step's result, a launch's result or log line, a test run's result,
// a doctor check item, a recheck's answer; and returns `{ code, why, fix }` or null.

export const FAULT_CODES = Object.freeze(['docker-down', 'stack-down', 'no-image', 'disk-full', 'api', 'offline', 'login', 'launch', 'machine', 'sleep']);

// What happened, in words (the breaker's stop line names it).
export const FAULT_WHAT = Object.freeze({
  'docker-down': 'Docker doesn\'t answer',
  'stack-down': 'the app\'s containers won\'t start',
  'no-image': 'a service\'s image isn\'t on this Mac',
  'disk-full': 'Docker\'s or the Mac\'s disk is full',
  api: 'Claude\'s API kept failing',
  offline: 'no internet: Claude\'s API can\'t be reached',
  login: 'the login token was refused',
  launch: 'Claude Code didn\'t start as MIRAI launched it',
  machine: 'MIRAI couldn\'t check the machine',
  sleep: 'the Mac slept and Docker didn\'t come back',
});

// The fix line for each code, printed as is (`service`, `lines`, `reclaimable` fill it in).
export function faultFix(code, { service = null, lines = null, reclaimable = null } = {}) {
  switch (code) {
    case 'docker-down': return 'start Docker Desktop and wait until it says "Engine running"; then mirai resume';
    case 'stack-down': return `${service ? `${service}${lines ? `: ${lines}` : ''}; ` : ''}docker compose logs ${service ?? '<service>'}; fix it, commit, mirai resume`;
    case 'no-image': return `docker compose build ${service ?? '<service>'} (test runs never build); then mirai resume`;
    case 'disk-full': return `docker system prune${Number.isFinite(reclaimable) && reclaimable > 0 ? ` (about ${Math.round(reclaimable / 1e9)} GB can go)` : ''}, or raise Docker Desktop's disk limit; then mirai resume`;
    case 'api': return 'Claude\'s API is overloaded or down (status.claude.com); mirai resume later';
    case 'offline': return 'check the internet connection; an epic run waits and goes on by itself, any other: mirai resume';
    case 'login': return 'claude setup-token, then mirai token set; then mirai resume';
    case 'launch': return 'mirai doctor; update or reinstall Claude Code if it names it';
    case 'machine': return 'mirai doctor';
    case 'sleep': return 'start Docker Desktop; then mirai resume';
    default: return 'mirai doctor';
  }
}

// Unit 52 (52-36, F12): a stack-down message keeps its cause: the first line (what failed) and
// the last 6 lines (the exited service's log ends with why), 600 characters at most.
export function causeLines(text, { last = 6, max = 600 } = {}) {
  const all = String(text ?? '').split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim());
  if (!all.length) return '';
  const keep = all.length <= last + 1 ? all : [all[0], '…', ...all.slice(-last)];
  const out = keep.join(' / ');
  return out.length <= max ? out : `${keep[0].slice(0, 120)} / …${out.slice(-(max - Math.min(keep[0].length, 120) - 4))}`;
}
// The last lines of a multi-line message, the service log's end (null for one line).
const logEnd = (text, last = 6) => {
  const all = String(text ?? '').split(/\r?\n/).map((l) => l.trimEnd()).filter((l) => l.trim() && !/^--- .* ---$/.test(l.trim()));
  return all.length > 1 ? all.slice(1).slice(-last).join(' / ').slice(-600) : null;
};

// F372: how a launch's `why` starts when Claude Code couldn't connect at all.
export const OFFLINE_WHY = 'no internet: Claude\'s API can\'t be reached';
// F372: git's, gh's and glab's own words for a host they couldn't connect to (nothing was sent).
const NO_CONNECTION = /\berror connecting to \S|could not resolve host|no such host|failed to connect to|couldn't connect to server|network is unreachable|no route to host|\bdial tcp\b/i;
export const noConnection = (text) => NO_CONNECTION.test(String(text ?? ''));

const one = (s, n = 300) => String(s ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const DISK_FULL = /\bENOSPC\b|no space left on device/i;
const make = (code, why, extra = {}) => ({ code, why: one(why) || FAULT_WHAT[code], fix: faultFix(code, extra), ...(extra.service ? { service: extra.service } : {}), ...(extra.level ? { level: extra.level } : {}), ...(extra.lines ? { lines: extra.lines } : {}), ...(Number.isFinite(extra.reclaimable) ? { reclaimable: extra.reclaimable } : {}) });

// A test run's error code (src/tests/run.js) → a fault code, or null.
const TEST_RUN_CODES = Object.freeze({ 'docker-down': 'docker-down', 'no-docker': 'docker-down', 'stack-down': 'stack-down', 'cleanup-failed': 'stack-down', 'no-image': 'no-image' });

// A launch's env-fault → a fault code, from runAgent's `fault_code` (unit 52) or, for older results,
// its words.
function launchCode(x) {
  if (FAULT_CODES.includes(x.fault_code)) return x.fault_code;
  const why = String(x.why ?? '');
  if (/login token was refused/i.test(why)) return 'login';
  if (why.startsWith(OFFLINE_WHY)) return 'offline';
  if (/\bAPI Error\b|overloaded|rate_limit_error|api_error|Connection lost/i.test(why)) return 'api';
  if (/couldn't be checked|ignored files|ps failed|lsof/i.test(why)) return 'machine';
  if (DISK_FULL.test(why)) return 'disk-full';
  return 'launch';
}

export function envFault(x) {
  if (x === null || typeof x !== 'object') return null;
  // Already decided (a build record's `fault`, a recheck's, a step's).
  if (x.fault && typeof x.fault === 'object' && FAULT_CODES.includes(x.fault.code)) return { ...x.fault, why: one(x.fault.why) || FAULT_WHAT[x.fault.code], fix: x.fault.fix ?? faultFix(x.fault.code, x.fault) };
  // A doctor check item.
  if (typeof x.id === 'string' && STATES.has(x.state)) {
    if (x.state !== 'red') return null;
    if (x.id === 'docker-disk') return /didn't answer/i.test(x.detail ?? '') ? make('docker-down', x.detail) : make('disk-full', x.detail, { reclaimable: x.reclaimable ?? null });
    if (x.id === 'docker-running') return make('docker-down', x.detail);
    if (x.id === 'login' || x.id === 'claude-auth') return make('login', x.detail);
    if (x.id === 'test-images') return make('no-image', x.detail, { service: x.service ?? null });
    return null;
  }
  // QA's and E2E's app that won't start, or stopped answering (52-7).
  if ((x.source === 'qa' || x.source === 'e2e') && (x.outcome === 'app-down' || x.outcome === 'blocked')) return make('stack-down', x.why, { service: x.service ?? null, lines: x.lines ?? null });
  // A test run's result (outcome env-fault or refused, with its code).
  if (typeof x.code === 'string' && (x.outcome === 'env-fault' || x.outcome === 'refused' || x instanceof Error)) {
    if (DISK_FULL.test(`${x.message ?? ''} ${x.why ?? ''}`)) return make('disk-full', x.message ?? x.why);
    const code = TEST_RUN_CODES[x.code];
    if (code) return make(code, x.message ?? x.why, { service: x.service ?? serviceIn(x.message ?? x.why ?? ''), lines: x.lines ?? (code === 'stack-down' ? logEnd(x.message ?? x.why) : null), level: x.name ?? x.level ?? null });
    return x.outcome === 'env-fault' && !(x instanceof Error) ? make('stack-down', x.message ?? x.why, { level: x.name ?? null }) : null;
  }
  // A store write that hit a full disk.
  if (x instanceof Error) return DISK_FULL.test(`${x.code ?? ''} ${x.message}`) ? make('disk-full', x.message) : null;
  if (x.outcome !== 'env-fault') return null;
  // A step's result: its own fault, else its last launch's.
  const launch = x.launch ?? x.launches?.at?.(-1) ?? null;
  if (launch && launch.outcome === 'env-fault') return envFault(launch);
  if (x.line?.outcome === 'env-fault' && !x.launch_id && !x.launchId) return envFault({ ...x.line, why: x.why });
  return make(launchCode(x), x.why);
}

const STATES = new Set(['ok', 'yellow', 'red']);
// "app didn't start: …" → app; the service a stack-down message names first.
function serviceIn(text) {
  const m = /^(?:service )?([a-z0-9][a-z0-9_.-]{0,62}) didn't start/i.exec(String(text)) ?? /^--- ([a-z0-9][a-z0-9_.-]{0,62}) ---$/m.exec(String(text)) ?? /\bservice ([a-z0-9][a-z0-9_.-]{0,62})\b/i.exec(String(text));
  return m ? m[1] : null;
}

// Unit 52 (52-8): a step's checks that are unknown only because test runs ended with an environment
// fault (a baseline there, nothing failing, every unknown run faulted): the first such fault, with
// its level; else null.
export function checksFault(t) {
  if (!t || t.verdict !== 'unknown' || t.why) return null;
  const unknown = (t.runs ?? []).filter((r) => r.verdict === 'unknown');
  if (!unknown.length || !unknown.every((r) => r.fault?.code)) return null;
  const f = unknown[0].fault;
  return { code: f.code, why: f.why, level: f.level ?? unknown[0].name, ...(f.service ? { service: f.service } : {}) };
}
