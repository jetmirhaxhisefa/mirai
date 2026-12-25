import { levelImages, missingImagesLine } from './images.js';
import { personalNotify } from '../config/load.js';
import { clickOpensNothing } from '../os/notify.js';
import { closeSync, existsSync, openSync, readdirSync, readFileSync, readSync, statSync } from 'node:fs';
import { loginSetup, missingVariable } from '../setup/login-proof.js';
import { fileURLToPath } from 'node:url';
import { readInstall, ticketImages } from '../agent/install.js';
import { join } from 'node:path';

import { latestOther, readBaseline } from '../baseline/store.js';
import { readHooksRecord, hooksState } from '../hooks/install.js';
import { checkLock, readLock } from '../install/lock.js';
import { agentTemplate, canonicalSha256, MODES } from '../launch/strict.js';
import { reserveHint, usageCaps, usageCheck } from '../loop/ledger.js';
import { claudeConfigDir, otherConfigs, status as sessionStatus } from '../mcp/session.js';
import { redTeamStatus } from '../redteam/run.js';
import { oldMachineResults } from '../redteam/store.js';
import { readTested } from '../redteam/tested.js';
import { gapNote } from '../redteam/move.js';
import { hostFor, TOOLS_FILE } from '../ship/host.js';
import { branchKeys, fingerprintOf, keyIsProtected, loadMachineKey, publicPemOf, readCommittedKeys, integrationRef } from '../sign/keys.js';
import { userSettings } from '../sign/denies.js';
import { holderStatus } from '../sign/unlock.js';
import { RENEW_AFTER_DAYS, readToken, tokenSetAt } from '../sign/token.js';
import { readRegistry } from '../store/branches.js';
import { blobAt, commitOf, isAncestor, keyFileOrigins, remotes } from '../store/git.js';
import { GITLAB_JOB, LAUNCHER, mergeGate } from './merge-gate.js';
import { mergeMethodProblem } from '../ship/verify-check.js';
import { runLockHolder, globalPaths } from '../store/global.js';
import { checkPrivateDir, lockHolder, stoppedWords } from '../store/files.js';
import { openStore } from '../store/home.js';
import { checkCounter, readJournal } from '../store/journal.js';
import { miraiHome } from '../store/mirai-home.js';
import { readRunLog, runIds } from '../store/run-log.js';
import { readRunState, runStateMatchesLog } from '../store/run.js';
import { verifyBranchRecord, epicRecordPath, verifyEpicRecord } from '../store/branch-record.js';
import { openTrustRoot, trustedConfig, trustedRegistry, trustedStrict } from '../trust/snapshot.js';
import { agentModes, trustedOverlays } from '../trust/overlays.js';
import { hasOverlayFiles, STATE_TEXT } from '../config/overlays.js';
import { loadRegistry } from '../config/registry.js';
import { contextApprovals, overlayKeys, projectInputs, renderPlan, REGISTRY_DIR as RENDER_REGISTRY_DIR } from '../install/render.js';
import { contextApproval } from '../cli/commands/approve.js';
import { readApprovedFile } from '../cli/human-move.js';
import { committedNotRendered, itemRoot } from '../setup/pre-commit.js';
import { docsStoreFor } from '../store/connectors/index.js';
import { CONTEXT_DIR, contextKindOf } from '../lint/context.js';
import { COMPOSE_NAMES } from '../detect/compose.js';
import { plain } from '../status/text.js';
import { claudeAuthStatus, composeServices, dockerDiskInfo, doctorSettings, gb, onPath, runHealth } from './live.js';
import { e2eLevelOf } from '../config/e2e.js';
import { E2E_PATHS_COMMAND } from '../setup/e2e-paths.js';

// `mirai doctor`'s checks (unit 29c, Jet's decisions 1–2): each item ok, yellow (works, worth
// knowing) or red (something will fail), with a fix hint for every yellow and red one. `fix`
// names the `--fix` repair that clears it. A check that throws is red with its error's own hint,
// never skipped: an item that can't be checked says so.

export const STATES = Object.freeze(['ok', 'yellow', 'red']);
// Unit 47c: the one note about unit 47's machine results under MIRAI's home.
export const OLD_MACHINE_NOTE = 'an old machine result from unit 47 is no longer used (MIRAI leaves it in its home, redteam/machine/; you may delete it)';

// Unit 55 (55-9): the MCP servers your own Claude Code config names (~/.claude.json and
// ~/.claude/settings.json, user scope), by name only; never read for a launch.
export function userMcpServers(env) {
  const names = new Set();
  for (const f of ['.claude.json', '.claude/settings.json']) {
    try {
      const v = JSON.parse(readFileSync(join(env.HOME, f), 'utf8'));
      for (const n of Object.keys(v?.mcpServers ?? {})) if (/^[A-Za-z0-9._-]{1,64}$/.test(n)) names.add(n);
    } catch {
      // not there, or not readable: nothing named
    }
  }
  return [...names].sort();
}

// Unit 47 (Jet's decisions 1 and 2): one set of checks, two uses. Each check is marked "blocks a
// night" (`night: true`) or a note. The night checks are the safety ones (the strict bundle, the red
// team, the trust root, the hooks, your key and the machine key, the merge gate) and "will the
// night survive" (the login token and `claude auth status`, the week's usage, Docker's free disk,
// the baseline, the test config, no run holding the run lock). `mirai doctor --night` runs only
// these, and so does the 2-second check before a run (preflight.js). Everything else is a note.
// Unit 55 (55-46): `merge-method` too (night and full mode; never preflight, which reads no host).
export const NIGHT_CHECKS = Object.freeze(['login', 'claude-auth', 'strict', 'redteam', 'trust', 'merge-gate', 'merge-method', 'usage', 'run-lock', 'hook', 'key', 'key-rest', 'baseline', 'run-tests-config', 'docker-disk']);
// The modes: `full` (every check, as doctor reports them), `preflight` (the night checks only, as
// doctor reports them: a red stops a daytime run), `night` (the night checks only, held to what an
// unattended night needs: a token due within the night, no machine key, no baseline, Docker not
// answering, a run holding the lock all block; an old usage reading waits for the smoke launch).
export const CHECK_MODES = Object.freeze(['full', 'preflight', 'night']);
const ok = (detail) => ({ state: 'ok', detail });
const yellow = (detail, hint) => ({ state: 'yellow', detail, hint });
// A yellow MIRAI itself expects until a later unit builds the missing part (unit 39, P1's F4): the
// unit is named, so setup's last checklist line and its probe can tell it from a yellow to fix.
const expectedYellow = (detail, hint, unit) => ({ ...yellow(detail, hint), expected_until: unit });
// An advisory yellow (unit 39, P1's F8 and F10; Jet, 2026-11-22): a note that isn't a fault, as
// the design means it (a session server behind still runs the rules it was registered with, 15b;
// a baseline missing at the head is recorded by the next run first, 17b). Its hint says how to
// clear it; setup's last checklist line and finish don't count it.
const advisoryYellow = (detail, hint) => ({ ...yellow(detail, hint), advisory: true });
const red = (detail, hint, fix) => ({ state: 'red', detail, hint, ...(fix ? { fix } : {}) });
const DAY = 86_400_000;

// The CPU a Mach-O file is for (unit 29c: the agents' kept binary), from its header: 'arm64',
// 'x64', 'universal' (a fat file carries several), or null when it isn't one.
export function machoCpu(path) {
  let fd;
  try {
    fd = openSync(path, 'r');
    const b = Buffer.alloc(8);
    if (readSync(fd, b, 0, 8, 0) < 8) return null;
    const magic = b.subarray(0, 4).toString('hex');
    if (magic === 'cafebabe' || magic === 'bebafeca') return 'universal';
    const le = magic === 'cffaedfe';
    if (!le && magic !== 'feedfacf') return null;
    const cpu = le ? b.readUInt32LE(4) : b.readUInt32BE(4);
    return cpu === 0x0100000c ? 'arm64' : cpu === 0x01000007 ? 'x64' : `cpu 0x${cpu.toString(16)}`;
  } catch {
    return null;
  } finally {
    if (fd !== undefined) closeSync(fd);
  }
}

const runnable = (p) => {
  try {
    const s = statSync(p);
    return s.isFile() && (s.mode & 0o111) !== 0;
  } catch {
    return false;
  }
};

// The lock files MIRAI keeps (and their breakers): [{ path, holder }] with each holder's state.
export function lockFiles(store, env) {
  const dirs = [store.dir, join(store.dir, 'locks'), join(store.dir, 'baseline'), globalPaths(env).dir, join(globalPaths(env).dir, 'locks'), miraiHome(env), join(store.repoHome, 'session', 'state')];
  const out = [];
  for (const dir of dirs) {
    let names;
    try {
      if (!checkPrivateDir(dir)) continue;
      names = readdirSync(dir);
    } catch {
      continue;
    }
    for (const n of names) {
      if (!/\.lock(\.break){0,2}$/.test(n) || n === 'mirai.lock') continue;
      const path = join(dir, n);
      let holder;
      try {
        holder = lockHolder(path);
      } catch {
        holder = { unreadable: true, alive: false };
      }
      if (holder) out.push({ path, holder });
    }
  }
  return out;
}

// The branch registry as the journal and the signed branch records say it should be (unit 29c's
// rebuild): each branch registered and not cleared since, its base from its record, verified with
// the integration branch's keys. { entries, skipped: [{ branch, why }] }.
// `current`: the registry's own entries when it's readable: an entry whose record can't be read
// here (its commit isn't in this clone) is kept from it, never dropped (it may be another clone's
// discarded build), and listed as `unchecked`.
export function registryFromRecords(store, { events, keys, current = null }) {
  const active = new Map();
  for (const e of events) {
    if (e.type === 'branch_registered') active.set(`${e.branch}\0${e.creation_sha}`, e);
    if (e.type === 'branch_cleared') active.delete(`${e.branch}\0${e.creation_sha}`);
  }
  const entries = [];
  const skipped = [];
  const unchecked = [];
  for (const e of active.values()) {
    const here = commitOf(store.checkout, e.creation_sha, store.gitEnv);
    if (!here) {
      const kept = current?.find((c) => c.branch === e.branch && c.creation_sha === e.creation_sha);
      if (kept) {
        entries.push({ ...kept });
        unchecked.push({ branch: e.branch, why: 'its record\'s commit isn\'t in this clone' });
      } else skipped.push({ branch: e.branch, why: 'its record\'s commit isn\'t in this clone, and the registry has no entry to keep' });
      continue;
    }
    // Unit 53: an epic's branch, from its epic record.
    if (e.kind === 'epic') {
      const eb = blobAt(store.checkout, e.creation_sha, epicRecordPath(e.ticket), store.gitEnv, { maxBytes: 64 * 1024 });
      const ev = eb ? verifyEpicRecord(eb, { branch: e.branch, keys, repoId: store.repoId }) : { ok: false, reason: 'its commit has no epic record' };
      if (!ev.ok || ev.record.epic !== e.ticket) skipped.push({ branch: e.branch, why: ev.ok ? 'its record is for another epic' : ev.reason });
      else entries.push({ branch: e.branch, creation_sha: e.creation_sha, ticket: e.ticket, base_sha: ev.record.base_sha, seq: e.seq, kind: 'epic', flow: ev.record.flow });
      continue;
    }
    const bytes = blobAt(store.checkout, e.creation_sha, `.mirai/records/${e.ticket}/branch.json`, store.gitEnv, { maxBytes: 64 * 1024 });
    const v = bytes ? verifyBranchRecord(bytes, { branch: e.branch, keys, repoId: store.repoId }) : { ok: false, reason: 'its commit has no branch record' };
    if (!v.ok || v.record.ticket !== e.ticket) {
      skipped.push({ branch: e.branch, why: v.ok ? 'its record is for another ticket' : v.reason });
      continue;
    }
    entries.push({ branch: e.branch, creation_sha: e.creation_sha, ticket: e.ticket, base_sha: v.record.base_sha, seq: e.seq });
  }
  entries.sort((a, b) => a.seq - b.seq);
  return { entries, skipped, unchecked };
}

// The run state as the newest run log says it should be, or null when there's no run log.
export function runStateFromLog(store, runId = null) {
  const ids = runIds(store);
  const id = runId ?? ids.at(-1);
  if (!id || !ids.includes(id)) return null;
  const lines = readRunLog(store, id).lines;
  const moves = lines.filter((l) => l.event === 'run_started' || l.event === 'run_state');
  const started = lines.find((l) => l.event === 'run_started');
  const last = moves.at(-1);
  if (!last || !started) return null;
  return { schema_version: 1, run_id: id, state: last.event === 'run_started' ? 'running' : last.to, started_at: started.ts, seq: last.seq, ...(last.item && last.item !== 'run' ? { ticket: last.item } : {}) };
}

// Every check, in the order doctor prints them: [{ id, title, state, detail, hint?, fix? }].
// Damaged history, as doctor words it: never rewritten by MIRAI; what you can do by hand.
const HISTORY = new Set(['corrupt-line', 'order', 'counter-behind', 'bad-signature', 'unknown-event', 'encoding', 'too-large']);
// Unit 47's P6 (the pilot): a ConfigError listing several problems (the registry's) showed only
// "8 problems in the registry" and a pointer to the docs. Name them: up to five, each with its file,
// line and reason, then how many more; and the fix.
const MAX_LISTED = 5;
const where = (e) => [e.source ?? e.path, e.line].filter((x) => x !== undefined && x !== null && x !== '').join(':');
export const problemsDetail = (err) => {
  const errors = err?.listed && Array.isArray(err.errors) ? err.errors : null;
  if (!errors?.length) return String(err?.message ?? err).slice(0, 400);
  const listed = errors.slice(0, MAX_LISTED).map((e) => `${where(e) ? `${where(e)}: ` : ''}${String(e.reason ?? e.message ?? e.code ?? 'a problem').slice(0, 160)}`);
  const more = errors.length > MAX_LISTED ? `; and ${errors.length - MAX_LISTED} more` : '';
  return `${err.message}: ${listed.join('; ')}${more}`;
};
export const PROBLEMS_HINT = 'each problem is named above (up to five); when they are in MIRAI\'s own files (.mirai/framework), mirai init --refresh gives this repo this MIRAI\'s copy (your files stay yours); then mirai doctor again';

export const historyHint = (err) => (HISTORY.has(err?.code)
  ? `MIRAI never rewrites its history. Keep a copy of ${err.path ?? 'the file'}, then${err.code === 'corrupt-line' ? ' remove the broken line by hand (a crash while writing leaves a torn last line), or' : ''} ask for help with the copy (docs/doctor.md)`
  : err?.hint ?? (err?.code === 'problems' && err?.listed ? PROBLEMS_HINT : 'see docs/doctor.md'));

// `mode` (unit 47): 'full', 'preflight' or 'night' (CHECK_MODES). The machine's own answers are
// passed in, so tests stand them in: `claudeAuth` (claude auth status), `dockerDisk`, `health` (a
// repo's health command), `hostOf` (the host, for the public-repo note), `settings` ([doctor]).
export async function runChecks({ cwd, env, now = () => new Date(), levelImagesOf = levelImages, redTeam = redTeamStatus, session = sessionStatus, images = ticketImages, mode = 'full', claudeAuth = claudeAuthStatus, dockerDisk = dockerDiskInfo, health = runHealth, hostOf = hostFor, settings = null, ownRun = null, horizonHours = null }) {
  if (!CHECK_MODES.includes(mode)) throw new TypeError(`no doctor mode ${mode}`);
  const nightOnly = mode !== 'full';
  const night = mode === 'night';
  // Unit 55 (55-49): a queue run's horizon (run.max_hours) in place of doctor.night_hours: a duration.
  const doctorConf0 = settings ?? doctorSettings(env);
  const doctorConf = Number.isFinite(horizonHours) && horizonHours > 0 ? { ...doctorConf0, night_hours: horizonHours } : doctorConf0;
  let store;
  try {
    store = openStore({ cwd, env });
  } catch (err) {
    // The store can't even be opened (its journal or counter is damaged): that's the finding. Nothing
    // runs without it, so here it blocks a night too.
    return [{ id: 'store', title: 'Store', night: true, ...red(String(err.message ?? err).slice(0, 400), historyHint(err)) }, ...(await loginOnly(env, now, night ? doctorConf.night_hours : null))];
  }
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  let trust = null;
  let trustError = null;
  try {
    trust = openTrustRoot({ cwd, env });
  } catch (err) {
    trustError = err;
  }
  let events = null;
  let journalError = null;
  try {
    events = readJournal(store, { keys }).events;
  } catch (err) {
    journalError = err;
  }
  const items = [];
  const check = async (id, title, fn) => {
    const isNight = NIGHT_CHECKS.includes(id);
    if (nightOnly && !isNight) return;
    let r;
    try {
      r = await fn();
    } catch (err) {
      r = red(problemsDetail(err), historyHint(err));
    }
    items.push({ id, title, night: isNight, ...r });
  };
  // The trust root's config (the integration branch's), for the checks that read the project's
  // settings; null when there's no trust root yet (each such check says so).
  const config = () => {
    if (trustError) throw trustError;
    return trust ? trustedConfig(trust) : null;
  };

  await check('login', 'Login', () => loginCheck(env, now, night ? doctorConf.night_hours : null));
  // Unit 47: the live check of the token, through the Claude Code agents run.
  await check('claude-auth', 'Claude login', () => {
    let binary = null;
    try {
      binary = readTested(store, { keys })?.current?.path ?? null;
    } catch {
      binary = null;
    }
    binary ??= onPath('claude', env);
    const a = claudeAuth({ env, binary });
    if (!a.loggedIn) return red(`claude auth status: not logged in (${a.why ?? 'no answer'}): agents can't sign in`, 'make a new token: claude setup-token, then mirai token set');
    return ok(`claude auth status: logged in${a.method ? ` (${a.method})` : ''}, with the token agents get`);
  });
  await check('strict', 'Strict bundle', () => {
    if (trustError) throw trustError;
    if (!trust) return yellow('no trust root for the integration branch\'s commit yet, so the strict templates aren\'t checked', 'the next MIRAI step builds it (or: mirai trust snapshot)');
    // Unit 55 (55-9 (1)): the resolved launch bundle too: no web or browser tool, no MCP server but
    // MIRAI's. A browser MCP server in your own Claude Code config is named: it is never passed to a
    // launch (--strict-mcp-config), so it is a note, not a red.
    const impure = [];
    for (const m of MODES) {
      const t = trustedStrict(trust, m);
      const web = (t.tools ?? []).filter((x) => /^(WebFetch|WebSearch)$|browser|^mcp__(?!mirai__)/i.test(x));
      if (web.length) impure.push(`${m}: ${web.join(', ')}`);
    }
    if (impure.length) return red(`the strict launch bundle has a web, browser or foreign MCP tool (${impure.join('; ').slice(0, 200)})`, 'mirai init --refresh, then commit it');
    const own = userMcpServers(env);
    const browser = own.filter((n) => /browser|playwright|puppeteer|chrome|selenium/i.test(n));
    const tail = own.length ? `; your Claude Code config has MCP server${own.length === 1 ? '' : 's'} ${own.slice(0, 5).join(', ')}${browser.length ? ` (a browser: ${browser.slice(0, 3).join(', ')})` : ''}, never passed to a launch (MIRAI's launches take only the mirai server)` : '';
    return ok(`the strict templates for ${MODES.join(' and ')} match their hashes; the launch bundle has no MCP server but mirai and no web tool${tail}`);
  });
  let redTeamNow = null;
  const redTeamItem = async () => {
    // Unit 47's P5 (2026-11-29): the trust root doctor already opened (taking it again cost about a
    // second of the 2-second check), and the newer Claude Code on your PATH only in the full report
    // (a note, never a night's reason).
    const s = await redTeam({ cwd, env, installed: !nightOnly, ...(trust ? { trust } : {}) });
    redTeamNow = s;
    const changed = s.state === 'stale' && Array.isArray(s.changed) && s.changed.length ? `: changed: ${s.changed.slice(0, 4).join(', ')}` : '';
    if (s.state !== 'green') return red(`the red team is ${s.state} for the Claude Code agents run${s.state === 'stale' ? ` (MIRAI or this machine changed since the last green run${changed})` : ''}`, 'mirai redteam run --kept, in your terminal');
    const version = s.parts?.claude_code?.version;
    if (s.installed?.version && version && s.installed.version !== version) return yellow(`green for ${version}; Claude Code ${s.installed.version} is installed and not tested yet`, `agents stay on ${version} until a red-team run on ${s.installed.version} is green: mirai redteam status`);
    return ok(`green${s.result?.created_at ? ` (${s.result.created_at.slice(0, 10)})` : ''} for Claude Code ${version ?? 'the agents run'}`);
  };
  await check('redteam', 'Red team', async () => {
    // Unit 47c: the machine results unit 47's split left in MIRAI's home are no longer read; doctor
    // says so once, as a note on this item, whatever its state (never its reason).
    const note = oldMachineResults(store) ? `; note: ${OLD_MACHINE_NOTE}` : '';
    const r = await redTeamItem();
    return note ? { ...r, detail: `${r.detail}${note}` } : r;
  });
  await check('trust', 'Trust root', () => {
    if (trustError) throw trustError;
    const lock = checkLock(store.checkout);
    const off = [...lock.changed.map((p) => `${p} changed`), ...lock.missing.map((p) => `${p} missing`), ...lock.added.map((p) => `${p} added`)];
    if (off.length) return red(`MIRAI's files here don't match mirai.lock: ${off.slice(0, 4).join(', ')}${off.length > 4 ? `, ${off.length - 4} more` : ''}`, 'mirai init --refresh, then commit it (or git checkout -- the files)');
    return trust ? ok(`the trust root for ${trust.baseSha.slice(0, 12)} is unchanged; MIRAI's files match mirai.lock`) : yellow('MIRAI\'s files match mirai.lock; no trust root for the integration branch\'s commit yet', 'the next MIRAI step builds it (or: mirai trust snapshot)');
  });
  await check('registry', 'Branch registry', () => {
    if (journalError) throw journalError;
    let have;
    try {
      have = readRegistry(store);
    } catch (err) {
      return red(err.message, 'mirai doctor --fix rebuilds it from the branch records', 'registry');
    }
    const r = registryFromRecords(store, { events, keys, current: have });
    const key = (e) => `${e.branch}\0${e.creation_sha}`;
    const a = new Set(have.map(key));
    const same = r.entries.length === have.length && r.entries.every((e) => a.has(key(e)));
    if (!same) return red(`the registry lists ${have.length} branch entr${have.length === 1 ? 'y' : 'ies'}, the journal and the signed records ${r.entries.length}${r.skipped.length ? ` (${r.skipped.length} that don't verify: ${r.skipped[0].why})` : ''}`, 'mirai doctor --fix rebuilds it from the branch records', 'registry');
    return ok(`${have.length} MIRAI branch entr${have.length === 1 ? 'y' : 'ies'}, as the journal and the signed records say${r.unchecked.length ? ` (${r.unchecked.length} can't be checked here: its commit isn't in this clone)` : ''}`);
  });
  // Unit 54 (54-24 to 54-26, 54-49, 54-51, 54-58, 54-59): the merge gate per host. The host is read
  // in the full report and the night check; before a run (preflight) only local facts (no network
  // in the 2-second check). Only `unknown` is red, and only for an unattended start.
  let gateHost = null;
  const hostOnce = () => {
    if (gateHost) return gateHost;
    const cfg = config();
    if (!cfg) throw Object.assign(new Error('no trust root yet'), { code: 'no-trust' });
    gateHost = hostOf({ config: cfg, remoteUrl: remotes(store.checkout, store.gitEnv).get('origin') ?? null, store, env, root: store.checkout });
    return gateHost;
  };
  await check('merge-gate', 'Merge gate', () => {
    const cfg = config() ?? {};
    const integration = cfg.git?.integration_branch ?? store.branch;
    const ref = integrationRef(store.checkout, store.branch, store.gitEnv);
    const text = (path) => (ref ? blobAt(store.checkout, ref, path, store.gitEnv, { maxBytes: 256 * 1024 })?.toString('utf8') ?? null : null);
    const local = { launcher: text(LAUNCHER), gitlabJob: text(GITLAB_JOB) };
    let host = null;
    let facts = null;
    // Nothing of MIRAI's CI on the integration branch: `not set up`, with no host call.
    const setUp = cfg.ci?.host_checks === true || Boolean(local.launcher || local.gitlabJob);
    if (mode !== 'preflight' && setUp) {
      try {
        host = hostOnce();
        facts = host.gateFacts({ integration });
      } catch (err) {
        facts = err instanceof Error ? err : new Error(String(err));
      }
    }
    const hostName = host?.name ?? (cfg.git?.host === 'gitlab' ? 'gitlab' : 'github');
    const g = mergeGate({ mode, hostName, integration, config: cfg, facts, local, events: events ?? [], now: now().getTime() });
    const r = g.color === 'ok' ? ok(g.detail) : g.color === 'red' ? red(g.detail, g.hint) : g.advisory ? advisoryYellow(g.detail, g.hint ?? 'mirai ci setup') : yellow(g.detail, g.hint ?? 'see docs/ci.md');
    return { ...r, gate: g.gate };
  });
  // Unit 54 (54-53): MIRAI's lands and merges need merge commits; the host's setting, read-only.
  if (mode === 'full' || mode === 'night') {
    await check('merge-method', 'Merge method', () => {
      let host;
      try {
        host = hostOnce();
        if (typeof host.mergeSettings !== 'function') throw new Error('this host can\'t say');
        const p = mergeMethodProblem(host);
        return p ? red(p.why, `change it on the host: ${p.setting}`) : ok('the host allows merge commits, and doesn\'t force a squash');
      } catch (err) {
        return advisoryYellow(`the host's merge setting couldn't be read (${String(err.message).slice(0, 160)})`, 'mirai review-mr and the land read it again before every merge');
      }
    });
  }
  await check('usage', 'Plan and week', () => {
    const caps = usageCaps(env);
    if (caps.error) return red(`your usage caps can't be read (${caps.error})`, 'fix ~/.config/mirai/config.toml');
    const c = usageCheck({ env, unattended: night, caps, now: now().getTime() });
    // F12 (P3 day): an old or missing reading is advisory: every run reads your usage first (D-18's
    // probe) and checks the caps then, so it isn't a fault to fix before setup can finish.
    if (c.warn) return (c.probe ? advisoryYellow : yellow)(c.warn, 'the next run reads your usage first (a short Haiku launch)');
    // Unit 47: at night an old reading is refreshed by the smoke launch, which reads your usage like
    // any launch; night.js checks again after it (`refresh`).
    if (night && c.probe) return { ...advisoryYellow(`${c.why}: the smoke launch reads it`, 'the smoke launch reads it; if it still can\'t, run any launch in your terminal'), refresh: true };
    const n = c.numbers;
    // Unit 51o (F127, found in rehearsal R2): before a run, the reserve alone is left to the run's own
    // usage check, which knows the ticket: it honours the ticket's grant and stops with usage-reserve
    // and the session's question. Doctor and the night still show it red.
    if (!c.go && c.cap === 'reserve' && mode === 'preflight') return yellow(c.why, reserveHint(n.reserve));
    if (!c.go) return red(c.why, c.cap === 'reserve' ? (night ? `a night never goes past the reserve: lower usage.reserve in ~/.config/mirai/config.toml (now ${n.reserve}%), or wait for the week to reset` : reserveHint(n.reserve)) : 'wait for the week to reset, or raise usage.week_max in ~/.config/mirai/config.toml');
    return ok(`MIRAI ${n.week}% of your week so far (cap ${n.week_max}%), ${n.night}% in the last 12 hours (cap ${n.night_max}%); ${100 - n.used}% of the week left`);
  });
  await check('store', 'Store', () => {
    if (journalError) throw journalError;
    checkCounter(store);
    const ids = runIds(store);
    for (const id of ids) readRunLog(store, id);
    const locks = lockFiles(store, env);
    const dead = locks.filter((l) => !l.holder.unreadable && !l.holder.alive);
    const bad = locks.filter((l) => l.holder.unreadable);
    if (bad.length) return red(`${bad.length} lock file${bad.length === 1 ? '' : 's'} can't be read: ${bad.map((l) => l.path).slice(0, 2).join(', ')}`, `if no MIRAI command is running, remove it: rm '${bad[0].path}'`);
    let state;
    try {
      state = readRunState(store);
    } catch (err) {
      return red(err.message, 'mirai doctor --fix rebuilds it from the run log', 'run-state');
    }
    // Unit 52 (52-38, F89): a lock a stopped process holds (Ctrl-Z): it never ends by itself.
    const stopped = locks.filter((l) => l.holder.alive && l.holder.stopped);
    if (stopped.length) return red(`${stopped.length} lock${stopped.length === 1 ? '' : 's'} ${stopped.map((l) => stoppedWords(l.holder, l.holder)).slice(0, 2).join('; ')}`, 'bring it back with fg in its terminal, or: mirai doctor --fix (it ends the process after you type its pid)', 'stopped');
    if (dead.length) return red(`${dead.length} lock${dead.length === 1 ? '' : 's'} left by a process that's gone (${dead.map((l) => `pid ${l.holder.pid}`).slice(0, 3).join(', ')})`, 'mirai doctor --fix removes them', 'locks');
    if (state === null && ids.length) return red(`the run state is missing; the newest run log is ${ids.at(-1)}`, 'mirai doctor --fix rebuilds it from the run log', 'run-state');
    if (state !== null && !runStateMatchesLog(store)) return red(`the run state (${state.state}) doesn't match run ${state.run_id}'s log`, 'mirai doctor --fix rebuilds it from the run log', 'run-state');
    return ok(`journal, ${ids.length} run log${ids.length === 1 ? '' : 's'}, the counter and the run state read cleanly`);
  });
  // Unit 47: a run holding the run lock (one run at a time across your projects, D-57): worth
  // knowing by day, a stop before a run or a night.
  await check('run-lock', 'Run lock', () => {
    const h = runLockHolder(env);
    if (!h) return ok('no run holds it');
    if (h.unreadable) return red('the run lock can\'t be read', `if no MIRAI command is running, remove it: rm '${globalPaths(env).runLock}'`);
    if (!h.alive) return ok(`left by a run that's gone (pid ${h.pid}); the next run takes it over`);
    // Unit 52 (found in R2): a queue's preflight runs inside its own run, which holds the lock.
    if (ownRun && h.run_id === ownRun) return ok(`this run holds it (run ${ownRun})`);
    const what = `run ${h.run_id ?? '(no id)'} holds it in ${h.repo_id === store.repoId ? 'this repo' : 'another project'} (pid ${h.pid})`;
    // F304: a run of this repo that waits (58i-9) is asked to step aside by the next run, after this
    // check: it is no stop (the lock's own refusal still stops a start if it doesn't yield).
    let waiting = false;
    let st0 = null;
    try {
      const st = h.repo_id === store.repoId ? readRunState(store) : null;
      st0 = st?.state ?? null;
      waiting = ['waiting', 'paused'].includes(st?.state) && st.run_id === h.run_id;
    } catch {
      waiting = false;
    }
    if (waiting) return ok(`${what}: it ${st0 === 'paused' ? 'is paused' : 'waits'}; a new run asks it to step aside (58i-9)`);
    return nightOnly ? red(`${what}: one run at a time (D-57)`, 'wait for it to end (mirai status), or stop it: mirai stop') : yellow(`${what}: a new run waits for it`, 'mirai status shows it; a new run starts once it ends');
  });
  await check('hook', 'Hook\'s Node', () => {
    const record = readHooksRecord(store);
    if (!record) return red('MIRAI\'s hooks aren\'t installed on this machine', 'mirai init --refresh');
    if (!runnable(record.node)) return red(`the pre-push hook runs ${record.node}, which isn't there: every push fails`, 'mirai init --refresh (it records the Node you run now)');
    const s = hooksState({ store, env });
    if (s.state !== 'ok') return red(s.why, 'mirai init --refresh');
    // Unit 39: a folder written before the pre-commit hook was added.
    if (!record.pre_commit) return yellow(`the pre-push hook runs ${record.node}; MIRAI's pre-commit (unit 39) isn't installed yet`, 'mirai init --refresh');
    return ok(`the pre-push and pre-commit hooks run ${record.node}`);
  });
  await check('host-cli', 'Host CLIs', () => {
    let rec = null;
    try {
      rec = JSON.parse(readFileSync(join(store.dir, TOOLS_FILE), 'utf8'));
    } catch {
      rec = null;
    }
    const named = Object.entries(rec ?? {}).filter(([k, v]) => k !== 'schema_version' && typeof v === 'string');
    if (!named.length) return yellow('no gh or glab recorded, so mirai ship can\'t reach the host', 'install gh (or glab), then mirai init --refresh');
    const gone = named.filter(([, p]) => !runnable(p));
    if (gone.length) return red(`${gone.map(([k, p]) => `${k}: ${p}`).join(', ')} isn't there: mirai ship refuses`, 'mirai init --refresh (it records the ones on your PATH)');
    return ok(named.map(([k, p]) => `${k}: ${p}`).join(', '));
  });
  await check('cpu', 'Agents\' binary', () => {
    const t = readTested(store, { keys });
    if (!t) return yellow('no kept Claude Code yet: agents run the one on your PATH', 'a green mirai redteam run keeps the one it tested');
    const path = t.current?.path;
    if (!path || !existsSync(path)) return red('the kept Claude Code is gone', 'mirai redteam run --kept, in your terminal');
    const cpu = machoCpu(path);
    const here = process.arch === 'arm64' ? 'arm64' : process.arch === 'x64' ? 'x64' : process.arch;
    if (cpu === 'universal' || cpu === here) return ok(`Claude Code ${t.current.version ?? ''} for ${cpu === 'universal' ? 'both CPU types' : here}`.replace('  ', ' '));
    if (cpu === 'x64' && here === 'arm64') return yellow(`the kept Claude Code ${t.current.version ?? ''} is an Intel binary: on this Mac agents run it through Rosetta`.replace('  ', ' '), 'agents move to a native one when a red-team run on a newer Claude Code is green (S1/S2 wait for MIRAI to list its new settings)');
    return red(`the kept Claude Code is for ${cpu ?? 'no CPU MIRAI knows'}, and this Mac is ${here}`, 'mirai redteam run, in your terminal, on the Claude Code installed here');
  });
  // Unit 18h: a newer Claude Code agents haven't moved to, and when new tickets stop for it.
  await check('claude-move', 'Claude Code moves', () => {
    const g = gapNote(store);
    if (!g) return ok('agents run the newest Claude Code MIRAI could move to');
    return (g.stopping ? red : yellow)(g.line, g.next ?? 'mirai redteam run, in your terminal');
  });
  await check('key', 'Your key', () => {
    let key;
    try {
      key = publicPemOf(env);
    } catch (err) {
      return red(`no signing key on this machine (${String(err.message).slice(0, 120)})`, 'mirai key new, in your terminal; then mirai key publish (it proposes the key for review)');
    }
    const committed = keys.get(key.keyId);
    if (!committed) return red(`${key.keyId} isn't on ${store.branch}: your approvals and proofs won't verify`, `mirai key publish (it proposes the key to ${store.branch} for review); once it's merged, signatures verify`);
    if (committed.revokedAt !== null) return red(`${key.keyId} is revoked`, 'mirai key new --replace, in your terminal');
    const ref = integrationRef(store.checkout, store.branch, store.gitEnv);
    const problems = readCommittedKeys(store.checkout, ref, store.gitEnv).problems ?? [];
    if (problems.length) return yellow(`${key.keyId} verifies; .mirai/keys has ${problems.length} file${problems.length === 1 ? '' : 's'} that aren't keys: ${problems[0].path} (${problems[0].reason})`, 'remove them from .mirai/keys on the integration branch');
    return ok(`${key.keyId} is on ${store.branch}; signatures verify`);
  });
  // Unit 54 (54-33; Q-1 B): every key on the integration branch, by owner label: human and machine,
  // active and revoked, with its fingerprint and the commit and author that added it (no co-sign:
  // the person who merged the key MR is the gate). A key from before 54 has no claim: "no label".
  if (mode === 'full') {
    await check('keys', 'Team keys', () => {
      const ref = integrationRef(store.checkout, store.branch, store.gitEnv);
      const list = keyList({ root: store.checkout, env: store.gitEnv, ref });
      if (!list.length) return yellow(`no keys on ${store.branch}`, 'mirai key new, then mirai key publish');
      const active = list.filter((k) => !k.revoked);
      const lines = list.map((k) => `${k.label} (${k.kind}${k.revoked ? ', revoked' : ''}) ${k.id} ${k.fingerprint}${k.added ? `, added in ${k.added.sha.slice(0, 12)} by ${k.added.author}` : ''}`);
      return ok(`${active.length} active of ${list.length}: ${lines.join('; ')}`);
    });
  }
  // Unit 29b: your key at rest: protected, unlocked (until when), the machine key, the denies.
  await check('key-rest', 'Key at rest', () => {
    const notes = [];
    const held = holderStatus(env);
    const protectedKey = keyIsProtected(env);
    const m = loadMachineKey(env);
    const mc = m ? keys.get(m.keyId) : null;
    const machineOk = Boolean(mc && mc.kind === 'machine' && mc.revokedAt === null);
    const deniesMissing = userSettings(env).filter((u) => u.missing.length);
    if (!protectedKey) return yellow('your key is a plain file: a session that reads it can sign as you', 'mirai key protect, in your terminal');
    // Unit 47: a night signs MIRAI's records with nobody to type your passphrase: the machine key,
    // or your key unlocked until past the night's end.
    const nightEnd = now().getTime() + doctorConf.night_hours * 3_600_000;
    if (night && (!m || !machineOk) && !(held && new Date(held.until).getTime() >= nightEnd)) return red(`protected, and ${!m ? 'no machine key' : `the machine key ${m.keyId} isn't on ${store.branch}`}: a night's records can't be signed without you`, !m ? 'mirai key new --machine, then mirai key publish' : 'mirai key publish (it proposes the machine key for review)');
    if (!m) notes.push('no machine key: MIRAI\'s records need your passphrase, and a session run stops before the proofs');
    else if (!machineOk) notes.push(`the machine key ${m.keyId} isn't on ${store.branch} yet`);
    if (deniesMissing.length) notes.push(`MIRAI's deny rules are missing in ${deniesMissing.map((u) => u.file).join(', ')}`);
    if (held) return yellow(`protected, but unlocked until ${new Date(held.until).toLocaleString()}: any program running as you can sign with it meanwhile${notes.length ? `; ${notes.join('; ')}` : ''}`, 'mirai key lock, when you\'re done');
    if (notes.length) return yellow(`protected; ${notes.join('; ')}`, !m ? 'mirai key new --machine, then mirai key publish' : !machineOk ? 'mirai key publish (it proposes the machine key for review)' : 'mirai key status (mirai key protect or token set writes them)');
    return ok(`protected with your passphrase; the machine key ${m.keyId} signs MIRAI's records; MIRAI's deny rules are in your Claude settings`);
  });
  await check('session', 'Session server', () => {
    const s = session({ store, env, trust });
    if (s.state === 'current') return ok('registered for the current trust root');
    if (s.state === 'unknown') return yellow('Claude Code didn\'t answer, so MIRAI can\'t tell', 'claude mcp list');
    // P1's F3: the registration is per Claude Code config; say which one was checked.
    const config = env?.CLAUDE_CONFIG_DIR ? `CLAUDE_CONFIG_DIR=${env.CLAUDE_CONFIG_DIR}` : 'the default Claude Code config (~/.claude.json)';
    // F7: another config MIRAI registered this folder in, current there: said, so a stale default
    // doesn't read as your sessions' problem.
    const elsewhere = () => {
      try {
        const found = otherConfigs(store, claudeConfigDir(env)).filter((c) => {
          const e = { ...env };
          if (c) e.CLAUDE_CONFIG_DIR = c;
          else delete e.CLAUDE_CONFIG_DIR;
          return session({ store, env: e, trust }).state === 'current';
        });
        return found.length ? `; current in ${found.map((c) => (c ? `CLAUDE_CONFIG_DIR=${c}` : 'the default config')).join(', ')}` : '';
      } catch {
        return '';
      }
    };
    if (s.state === 'missing') return yellow(`not registered for this project in ${config}${elsewhere()}: /mirai in sessions with this config won't work`, 'mirai session-server install, in your terminal; for sessions with another Claude Code config: CLAUDE_CONFIG_DIR=<its folder> mirai session-server install');
    if (s.state === 'foreign') return red('Claude Code has a server named mirai here that MIRAI didn\'t register', 'claude mcp get mirai; then mirai session-server install');
    // Behind and still starting: the pin (15b, D-53) by design; it runs the rules it was registered with.
    if (s.behind && s.connected !== false) return advisoryYellow(`behind (registered at an older trust root, in ${config}); it still starts and runs the rules it was registered with`, 'to bring it up to date: mirai render, or mirai session-server install, in your terminal');
    return yellow(`behind${s.behind ? ' (an older trust root)' : ''}${s.connected === false ? ', and it doesn\'t start' : ''} (in ${config})${elsewhere()}`, 'mirai session-server install, in your terminal (with the CLAUDE_CONFIG_DIR your sessions use)');
  });
  await check('baseline', 'Baseline', () => {
    const sha = trust?.baseSha ?? commitOf(store.checkout, `refs/heads/${store.branch}`, store.gitEnv);
    if (!sha) return yellow(`${store.branch} has no commit MIRAI can read`, `git switch ${store.branch}`);
    const b = readBaseline(store, sha, { keys });
    if (!b) {
      // F10: one that verifies at an ancestor of the head: the next run records the head's first.
      const prev = latestOther(store, sha);
      if (prev && isAncestor(store.checkout, prev.baseline.sha, sha, store.gitEnv)) return advisoryYellow(`none for ${store.branch} at ${sha.slice(0, 12)} yet (one at ${prev.baseline.sha.slice(0, 12)}, an earlier commit): the next run records it first`, 'to record it now: mirai baseline');
      // Unit 47: a night needs a baseline to start from (decision 2, "the baseline present").
      return (night ? red : yellow)(`none for ${store.branch} at ${sha.slice(0, 12)}${night ? '' : ': the next run records it first'}`, 'to record it now: mirai baseline');
    }
    const item = baselineItem(b, sha);
    // An incomplete one stops a run at its first build (drive.js): at night, before it starts.
    return night && item.state !== 'ok' ? red(item.detail, item.hint) : item;
  });
  // Unit 47: what a test run reads, as the integration branch has it.
  // Unit 51f (F65): a seeded login QA can't use would park every ticket behind it.
  await check('qa-login', 'QA login', () => {
    const s = loginSetup({ root: store.checkout, config: config() });
    if (!s.needed) return ok(`no test login to check (${s.why})`);
    const missing = missingVariable(s);
    return missing ? red(missing, 'then: mirai setup done verify-app (it logs in once)') : ok(`the ${s.service} service has the test password as ${s.passwordVar} (mirai setup done verify-app tries the login)`);
  });
  await check('run-tests-config', 'Test config', async () => {
    const c = testConfigCheck({ store, trust, config: config() });
    if (c.state !== 'ok') return c;
    const notes = [];
    // Unit 52 (52-36, F12): a MySQL health check over the socket passes during its first-start setup.
    const ping = socketPingCheck({ store, trust, config: config() });
    if (ping) notes.push(ping);
    // Unit 52 (52-18, F38): the images of the services each level starts.
    let im = null;
    try {
      im = await levelImagesOf({ trust, config: config(), env });
    } catch (err) {
      im = { error: String(err.message).slice(0, 160) };
    }
    if (im?.missing?.length) notes.push({ detail: missingImagesLine(im.missing), hint: im.missing.map((m) => `docker compose build ${m.service}`).join('; ') });
    if (!notes.length) return c;
    return { ...yellow(`${c.detail}; but ${notes.map((n) => n.detail).join('; ')}`, notes.map((n) => n.hint).join('; then ')), ...(im?.missing?.length ? { missing_images: im.missing } : {}) };
  });
  // Unit 47: each repo's own health command (a note: a stack that's down is worth knowing, and a
  // test run starts its own containers).
  await check('stack', 'Stack health', () => stackCheck({ store, env, config: config(), health }));
  // Unit 30b: per-ticket images whose ticket no longer has an install record (done, dropped, or
  // released while Docker was down).
  await check('ticket-images', 'Ticket images', async () => {
    let found;
    let why = null;
    try {
      found = await images({ store, env });
    } catch (err) {
      found = null;
      why = err;
    }
    // Unit 47's P6: Docker answered the disk check but not this one (busy with a red-team run's
    // containers): say which it was, slow or an error, not only "didn't answer".
    if (found === null && why?.timedOut) return yellow('Docker was too slow to answer (60 s), so the tickets\' own images weren\'t checked', 'run mirai doctor again when Docker is less busy');
    if (found === null && why) return yellow(`Docker didn't answer, so the tickets' own images weren't checked (${String(why.message).slice(0, 160)})`, 'start Docker Desktop');
    if (found === null) return yellow('Docker didn\'t answer, so the tickets\' own images weren\'t checked', 'start Docker Desktop');
    const left = found.filter((i) => !i.ticket || !readInstall(store, i.ticket));
    if (left.length) return yellow(`${left.length} image(s) of tickets that no longer need them: ${left.slice(0, 4).map((i) => i.tag).join(', ')}`, `docker image rm ${left.slice(0, 4).map((i) => i.tag).join(' ')}`);
    return ok(found.length ? `${found.length} ticket image(s), each for a ticket with installed packages` : 'no ticket has its own image');
  });
  // Unit 47: Docker's free disk: a test run that fills it fails partway (`[doctor] docker_min_free_gb`).
  // Unit 52 (52-16): Docker not answering is red before a run too (every run needs it); yellow in doctor.
  await check('docker-disk', 'Docker disk', async () => dockerDiskCheck(await dockerDisk({ env }), { min: doctorConf.docker_min_free_gb, night: nightOnly }));
  await check('word-list', 'Banned words', () => wordListCheck(readFileSync(WORDS_FILE, 'utf8'), now));
  await check('context', 'Context files', () => {
    if (journalError) throw journalError;
    return contextCheck({ store, events, now });
  });
  // Unit 38: the document store and its proof step (setup), as at mirai init.
  await check('docs-store', 'Document store', () => {
    const { conn } = docsStoreFor({ cwd, env, store });
    const r = conn.setup();
    if (!r.ok) return red(r.detail, r.hint ?? 'run: mirai doctor again once it\'s fixed');
    if (!conn.teamCanSee) return ok(`${r.detail}; teammates can't see these documents (they never leave this Mac)`);
    return ok(r.detail);
  });
  // Unit 47 (D-42): links in [resources] on a repo the host says is public.
  await check('public-repo', 'Public repo', () => publicRepoCheck({ store, env, config: config(), hostOf }));
  await check('overlays', 'Overlays', () => {
    if (journalError) throw journalError;
    if (trustError) throw trustError;
    return overlaysCheck({ store, trust, events, redTeam: redTeamNow, env });
  });
  // Unit 39 (Scope 9): what got past the pre-commit hook (git commit --no-verify).
  await check('custom', 'Not rendered by MIRAI', () => customCheck({ store }));
  // Unit 47 (D-52): MIRAI runs on one machine.
  await check('one-machine', 'One machine', () => {
    if (journalError) throw journalError;
    return oneMachineCheck({ events, keys, env });
  });
  // Unit 55 (55-22, 55-23): how a run tells you it ended or a ticket waits. terminal-notifier is
  // optional (a click then opens the run's report); MIRAI never installs it. Never red: a
  // notification that can't be sent never stops a run.
  if (mode === 'full') {
    await check('notify', 'Notifications', () => {
      let s;
      try {
        s = personalNotify(env?.HOME);
      } catch (err) {
        return yellow(`[notify] in your global config: ${err.reason ?? err.message}`, 'fix it in ~/.config/mirai/config.toml; then mirai notify test');
      }
      const parts = [s.desktop ? 'desktop on' : 'desktop off', s.phone ? 'phone push on' : 'no phone push'];
      const click = s.desktop && clickOpensNothing(env ?? {}) ? '; terminal-notifier isn\'t installed (optional: with it, a click opens the run\'s report; brew install terminal-notifier)' : '';
      return ok(`${parts.join(', ')}${click}; try them: mirai notify test`);
    });
  }
  return items;
}

// Unit 47 (Scope 1): what a test run reads, from the trust root's config: the [compose], [testing]
// and [checks] it resolves, the compose files and the env file there, and each level's and check's
// service in a compose file. A missing one fails a test run at its start; here, before the run.
export function testConfigCheck({ store, trust, config }) {
  if (!trust || !config) return yellow('no trust root for the integration branch\'s commit yet, so the test config isn\'t checked', 'the next MIRAI step builds it (or: mirai trust snapshot)');
  const tree = join(trust.dir, 'tree');
  const where = (rel) => (existsSync(join(tree, rel)) ? join(tree, rel) : existsSync(join(store.checkout, rel)) ? join(store.checkout, rel) : null);
  const levels = (config.testing?.levels ?? []).map((l) => ({ kind: 'level', name: l.name, service: l.service ?? null }));
  const checks = Object.entries(config.checks ?? {}).map(([name, c]) => ({ kind: 'check', name, service: Array.isArray(c) ? null : c?.service ?? null }));
  if (!levels.length) return yellow('no test levels in [testing]: MIRAI can\'t run the project\'s tests', 'add [[testing.levels]] to .mirai/config.toml (mirai setup proposes them)');
  const files = config.compose?.files ?? COMPOSE_NAMES.filter((n) => where(n)).slice(0, 1);
  if (!files.length) return red('no compose file: [compose] files is unset and there\'s no compose.yaml or docker-compose.yml', 'set [compose] files in .mirai/config.toml');
  const problems = [];
  const services = new Set();
  for (const f of files) {
    const at = where(f);
    if (!at) {
      problems.push(`${f} isn't there`);
      continue;
    }
    let names = null;
    try {
      names = composeServices(readFileSync(at, 'utf8'));
    } catch {
      names = null;
    }
    if (names === null) problems.push(`${f} has no services MIRAI can read`);
    else for (const n of names) services.add(n);
  }
  if (config.compose?.env_file && !where(config.compose.env_file)) problems.push(`the env file ${config.compose.env_file} isn't there`);
  for (const r of [...levels, ...checks]) {
    if (!r.service) problems.push(`the ${r.kind} ${r.name} names no service (a test run refuses it)`);
    else if (services.size && !services.has(r.service)) problems.push(`the ${r.kind} ${r.name}'s service ${r.service} isn't in ${files.join(', ')}`);
  }
  if (problems.length) return red(`a test run would fail: ${problems.slice(0, 4).join('; ')}${problems.length > 4 ? `; ${problems.length - 4} more` : ''}`, 'fix [compose], [testing] or [checks] in .mirai/config.toml, or the compose file, and commit it to the integration branch');
  // Unit 51 (Decision 2): a Playwright level without [testing] e2e_paths leaves the E2E tests
  // unprotected and an e2e: true ticket with nowhere for QA to write its test.
  const pw = e2eLevelOf(config);
  if (pw && !config.testing?.e2e_paths?.length) return yellow(`the ${pw.name} level (Playwright) has no [testing] e2e_paths: its tests aren't protected as QA's, and an e2e: true ticket parks (qa-blocked, no-e2e-level)`, `${E2E_PATHS_COMMAND}, then commit .mirai/config.toml to the integration branch`);
  return ok(`${levels.length} level${levels.length === 1 ? '' : 's'} and ${checks.length} check${checks.length === 1 ? '' : 's'}, each on a service in ${files.join(', ')}${config.compose?.env_file ? `; ${config.compose.env_file} is there` : ''}`);
}

// Unit 52 (52-36, F12): a MySQL or MariaDB health check that runs `mysqladmin ping` over the socket
// (no -h 127.0.0.1, --protocol=tcp or --host=127.0.0.1) answers during the first-start setup, before
// the app's user exists. Read from the compose files' text. Returns { detail, hint } or null.
export function socketPings(text) {
  const out = [];
  for (const raw of String(text).split('\n')) {
    const line = raw.replace(/["',\[\]]/g, ' ').replace(/\s+/g, ' ');
    if (!/\b(mysqladmin|mariadb-admin)\b.*\bping\b/.test(line)) continue;
    if (/(^| )(-h ?127\.0\.0\.1|--host[= ]127\.0\.0\.1|--protocol[= ]tcp)\b/i.test(line)) continue;
    out.push(raw.trim().slice(0, 160));
  }
  return out;
}
export function socketPingCheck({ store, trust, config }) {
  const tree = trust ? join(trust.dir, 'tree') : null;
  const found = [];
  for (const f of config?.compose?.files ?? []) {
    const at = [tree && join(tree, f), join(store.checkout, f)].find((p) => p && existsSync(p));
    if (!at) continue;
    try {
      found.push(...socketPings(readFileSync(at, 'utf8')));
    } catch {
      // the compose check above says what it can't read
    }
  }
  if (!found.length) return null;
  return { detail: 'the health check pings MySQL\'s socket, which its first-start setup already answers: check over TCP as the app\'s user, as the sample app does', hint: 'mysqladmin ping -h 127.0.0.1 -u "$MYSQL_USER" -p"$MYSQL_PASSWORD" in the db service\'s healthcheck' };
}

// Unit 47 (Scope 1): each [[repos]] entry's `health` command, once, with a 10 s cap. Repos without
// one are skipped.
export function stackCheck({ store, env, config, health = runHealth }) {
  if (!config) return ok('no trust root yet, so no health command was run');
  const repos = (config.repos ?? []).filter((r) => Array.isArray(r.health) && r.health.length);
  if (!repos.length) return ok('no repo has a health command ([[repos]] health)');
  const down = [];
  for (const r of repos) {
    const h = health({ command: r.health, cwd: join(store.checkout, r.path), env });
    if (!h.ok) down.push(`${r.name} (${plain(r.health.join(' ')).slice(0, 80)}): ${plain(h.last ?? '').slice(0, 160)}`);
  }
  if (down.length) return red(`not healthy: ${down.join('; ')}`, 'start the stack (each repo\'s start command), then run mirai doctor again');
  return ok(`${repos.length} repo${repos.length === 1 ? '' : 's'} healthy: ${repos.map((r) => r.name).join(', ')}`);
}

// Unit 47 (Scope 1): Docker's free disk, from dockerDiskInfo: yellow under `min` GB, red under half.
// At night Docker not answering blocks too: every test run needs it.
export function dockerDiskCheck(d, { min = 10, night = false } = {}) {
  const hint = `free some: docker system prune (unused images, containers and build cache${d?.reclaimable ? `; about ${gb(d.reclaimable)} GB can go` : ''}), or raise Docker Desktop's disk limit (Settings, Resources)`;
  if (!d || d.error) return { ...(night ? red : yellow)(`Docker didn't answer, so its free disk wasn't checked${d?.error ? ` (${d.error})` : ''}`, 'start Docker Desktop'), code: 'docker-down' };
  if (d.free === null) return yellow(`Docker uses ${gb(d.used)} GB; its free disk couldn't be told (no Docker Desktop disk limit found)`, 'check it in Docker Desktop (Settings, Resources)');
  const line = `${gb(d.free)} GB free${d.limit ? ` of Docker's ${gb(d.limit)} GB disk` : ''} (${gb(d.used)} GB used${d.reclaimable ? `, ${gb(d.reclaimable)} GB reclaimable` : ''})`;
  if (d.free < (min * 1e9) / 2) return { ...red(`${line}: under half of ${min} GB, so a test run may fail partway`, hint), ...(d.reclaimable ? { reclaimable: d.reclaimable } : {}) };
  if (d.free < min * 1e9) return yellow(`${line}: under ${min} GB`, hint);
  return ok(line);
}

// Unit 47 (Scope 1; D-42): links in [resources] on a public repo are for the world to read. Asks the
// host only when there are links.
export function publicRepoCheck({ store, env, config, hostOf = hostFor }) {
  const links = Object.values(config?.resources ?? {}).filter((r) => typeof r?.url === 'string');
  if (!links.length) return ok('no links in [resources]');
  const n = `${links.length} link${links.length === 1 ? '' : 's'} in [resources]`;
  let v;
  try {
    v = hostOf({ config, remoteUrl: remotes(store.checkout, store.gitEnv).get('origin') ?? null, store, env, root: store.checkout }).visibility();
  } catch (err) {
    return advisoryYellow(`couldn't ask the host whether the repo is public (${String(err.message).slice(0, 160)}), with ${n}`, 'if the repo is public, move the [resources] links to your personal config');
  }
  if (v === 'public') return yellow(`the host says the repo is public, and it has ${n}: anyone can read them`, 'move them to your personal config (~/.config/mirai/config.toml), then remove them from .mirai/config.toml');
  return ok(`the repo is ${v ?? 'not public, as far as the host says'}; ${n}`);
}

// Unit 54 (54-33): the keys at `ref`, each with its label (its claim's, else "no label"), kind,
// revoked or not, fingerprint and the commit that added its .pub: [{ id, label, kind, revoked,
// fingerprint, added: { sha, author, email } | null }].
export function keyList({ root, env, ref }) {
  if (!ref) return [];
  const { keys } = readCommittedKeys(root, ref, env);
  let origins = null;
  try {
    origins = keyFileOrigins(root, ref, env);
  } catch {
    origins = null;
  }
  const out = [];
  for (const [id, k] of keys) {
    let label = 'no label';
    const claim = blobAt(root, ref, `.mirai/keys/${id}.claim.json`, env, { maxBytes: 16 * 1024 });
    if (claim) {
      try {
        const c = JSON.parse(claim.toString('utf8'));
        if (c?.key_id === id && typeof c.label === 'string' && /^[^\u0000-\u001f\u007f]{1,64}$/.test(c.label)) label = plain(c.label);
      } catch {
        label = 'no label';
      }
    }
    const pub = `.mirai/keys/${id}${k.kind === 'machine' ? '.machine' : ''}.pub`;
    out.push({ id, label, kind: k.kind, revoked: k.revokedAt !== null, fingerprint: fingerprintOf(k.publicKey), added: origins?.get(pub) ?? null });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label) || a.id.localeCompare(b.id));
}

// Unit 47 (Scope 1; D-52): the journal holds lines signed with a key that isn't this machine's (a
// copied store, or a second machine) and isn't revoked: MIRAI runs on one machine.
export function oneMachineCheck({ events, keys, env }) {
  const mine = new Set();
  try {
    mine.add(publicPemOf(env).keyId);
  } catch {
    // no key here: every signed line is another's
  }
  try {
    const m = loadMachineKey(env);
    if (m) mine.add(m.keyId);
  } catch {
    // no machine key
  }
  const others = [...new Set(events.map((e) => e.signature?.key_id).filter((k) => typeof k === 'string' && !mine.has(k) && keys.get(k)?.revokedAt === null))];
  if (others.length) return yellow(`MIRAI runs on one machine (D-52), and this store's journal has lines signed with ${others.slice(0, 2).join(', ')}, which isn't a key on this machine`, 'if that machine is gone, revoke its key (mirai key revoke); run MIRAI for this repo on one machine only');
  return ok('one machine: every signed line in the journal is this machine\'s key (or a revoked one)');
}

// Unit 34 (Scope 7): the banned-word list's review. src/lint/words.js opens with a dated line,
// "// Reviewed: YYYY-MM-DD"; past 90 days it's yellow, with what a review is.
// Unit 39 (Jet, 2026-11-23, "A"): an incomplete baseline (a level or check with an environment
// fault, refused, or not run: 17b's `complete: false`) is a yellow to fix, not ok: a run can't
// tell that level's known failures from new ones, so setup isn't done. `mirai baseline` completes
// it (it runs only what's missing). A baseline written before `complete` existed reads as complete.
export function baselineItem(b, sha) {
  if (b.complete !== false) return ok(`recorded for ${sha.slice(0, 12)}`);
  const names = [...(b.config?.checks ?? []), ...(b.config?.levels ?? [])];
  const missed = (names.length ? names : Object.keys(b.levels ?? {}))
    .map((n) => [n, b.levels?.[n]?.state])
    .filter(([, state]) => state !== 'pass' && state !== 'fail')
    .map(([n, state]) => `${n} (${state ?? 'not run'})`);
  return yellow(`recorded for ${sha.slice(0, 12)}, but incomplete: ${missed.length ? missed.join(', ') : 'a level'} wasn't judged, so a run can't tell its old failures from new ones`, 'mirai baseline (it runs only what\'s missing)');
}

export const WORDS_FILE = fileURLToPath(new URL('../lint/words.js', import.meta.url));
export const WORDS_REVIEW_DAYS = 90;
export function wordListCheck(text, now) {
  const m = /^\/\/ Reviewed: ([0-9]{4}-[0-9]{2}-[0-9]{2})$/m.exec(String(text).split('\n').slice(0, 5).join('\n'));
  const at = m ? Date.parse(`${m[1]}T00:00:00Z`) : NaN;
  const hint = `review it: check the lists in ${WORDS_FILE} against the last ${WORDS_REVIEW_DAYS} days' lint warnings and findings, change them, then update the "// Reviewed:" date at its top`;
  if (!Number.isFinite(at)) return yellow('the banned-word list has no review date', hint);
  const days = Math.floor((now().getTime() - at) / DAY);
  if (days > WORDS_REVIEW_DAYS) return yellow(`the banned-word list was last reviewed ${days} days ago (${m[1]}), more than ${WORDS_REVIEW_DAYS}`, hint);
  return ok(`reviewed ${m[1]}, ${days} day${days === 1 ? '' : 's'} ago`);
}

// Unit 36 (Scope 5): the context files you approve. business.md's age since its last approval
// (yellow past BUSINESS_REVIEW_DAYS: the business moves on), and any approved context file that
// changed since its approval or was never approved. `events`: the journal, read and verified.
export const BUSINESS_REVIEW_DAYS = 180;
export function contextCheck({ store, events, now }) {
  let names = [];
  try {
    names = readdirSync(join(store.checkout, CONTEXT_DIR)).sort();
  } catch {
    names = [];
  }
  const approved = names.map((n) => ({ name: n, kind: contextKindOf(n) })).filter((f) => f.kind?.approved);
  if (!approved.length) return ok('no context files to approve yet (setup writes them)');
  const notes = [];
  let hint = null;
  for (const f of approved) {
    const rel = `${CONTEXT_DIR}/${f.name}`;
    let bytes = null;
    try {
      bytes = readApprovedFile(store.checkout, store.checkout, rel).bytes;
    } catch {
      bytes = null;
    }
    const a = contextApproval(store, rel, bytes, events);
    if (a.stale) notes.push(`${f.name} changed since its approval`);
    else if (!a.approved) notes.push(`${f.name} isn't approved`);
    if (!a.approved) hint ??= `read it, then: mirai approve --file ${rel}`;
    if (f.kind.type === 'business' && a.ts) {
      const days = Math.floor((now().getTime() - Date.parse(a.ts)) / DAY);
      if (days > BUSINESS_REVIEW_DAYS) {
        notes.push(`business.md was last approved ${days} days ago (${a.ts.slice(0, 10)}), more than ${BUSINESS_REVIEW_DAYS}`);
        hint ??= `read it against what has changed in the business, update it, then: mirai approve --file ${rel}`;
      }
    }
  }
  if (notes.length) return yellow(notes.join('; '), hint);
  return ok(`${approved.length} approved context file${approved.length === 1 ? '' : 's'}, each as it is now`);
}

// Unit 37 (Scope 6, Scope 3): each agent as launches take it ("MIRAI's", "overlay (approved)",
// "overlay (not approved)", "widened: red team needed"), every overlay that isn't approved as it
// is now, and a replacement template approved against an older MIRAI template version.
// `redTeam`: the red-team status the doctor read (its result's templates say which widened
// agents a run covered).
export function overlaysCheck({ store, trust, events, redTeam = null, registry = null, env = null }) {
  if (!trust) return hasOverlayFiles(store.checkout) ? yellow('no trust root for the integration branch\'s commit yet, so the overlays aren\'t checked', 'the next MIRAI step builds it (or: mirai trust snapshot)') : ok('no overlays: MIRAI\'s agents and templates as they are');
  registry ??= trustedRegistry(trust);
  const r = trustedOverlays(trust, store, { registry, events });
  const notes = [];
  let hint = null;
  const agents = [];
  for (const name of Object.keys(registry.agents).sort()) {
    const o = r.overlays.find((x) => x.kind === 'agent' && x.name === name);
    if (!o) {
      agents.push(`${name} MIRAI's`);
      continue;
    }
    if (o.state !== 'approved' || !o.result) {
      agents.push(`${name} overlay (not approved)`);
      hint ??= o.state === 'invalid' ? 'mirai show overlays lists its problems' : `read it, then: mirai approve --file ${o.path}`;
      continue;
    }
    if (o.result.change === 'widening') {
      const covered = agentModes(o.result.def, registry.roles).every((mode) => {
        const t = agentTemplate(trustedStrict(trust, mode), { agent: name, tools: o.result.def.tools.allowed, overlay: o.result.def.overlay });
        const cov = redTeam?.result?.templates?.[t.name];
        return redTeam?.state === 'green' && cov?.tested === true && cov.bundle === canonicalSha256(t);
      });
      if (!covered) {
        agents.push(`${name} widened: red team needed`);
        hint ??= 'its launches are refused until a red-team run covers it: mirai redteam run, in your terminal';
        continue;
      }
    }
    agents.push(`${name} overlay (approved)`);
  }
  for (const o of r.overlays.filter((x) => x.kind !== 'agent' && x.state !== 'approved')) {
    notes.push(`${o.path} is ${STATE_TEXT[o.state]}`);
    hint ??= o.state === 'invalid' ? 'mirai show overlays lists its problems' : `read it, then: mirai approve --file ${o.path}`;
  }
  // A replacement template: MIRAI's updates don't flow in, so say when MIRAI's moved on.
  for (const o of r.overlays.filter((x) => x.kind === 'document-type' && x.state === 'approved' && x.result?.replace)) {
    const then = o.line?.template_version;
    const current = registry.documentTypes[o.name]?.template_version;
    if (Number.isInteger(then) && Number.isInteger(current) && current > then) {
      notes.push(`MIRAI's ${o.name} template is at version ${current}; your replacement ${o.path} was approved against version ${then}`);
      hint ??= `compare it with MIRAI's, update it, then: mirai approve --file ${o.path}`;
    } else if (typeof o.line?.template_hash === 'string' && o.line.template_hash !== o.result.coreTemplate.hash) {
      // Jet's answer to Q5 ("C", 2026-11-21): a text change under the same version counts too.
      notes.push(`MIRAI's ${o.name} template text changed since your replacement ${o.path} was approved (version ${current ?? 'unknown'} both times)`);
      hint ??= `compare it with MIRAI's, update it, then: mirai approve --file ${o.path}`;
    }
  }
  // Approved but not rendered: your sessions' agent and skill files aren't what mirai render would
  // write from the approved overlays (the coordinator's review, 2026-11-21).
  const stale = env ? unrenderedSessionFiles(store.checkout, env) : [];
  if (stale.length) {
    notes.push(`your sessions' ${stale.length === 1 ? 'file' : 'files'} ${stale.slice(0, 3).join(', ')}${stale.length > 3 ? ` and ${stale.length - 3} more` : ''} ${stale.length === 1 ? 'isn\'t' : 'aren\'t'} what the approved overlays render`);
    hint ??= 'mirai render, then commit the rendered files with the overlay and its record';
  }
  const agentLine = `agents: ${agents.join(', ')}`;
  const warn = notes.length || agents.some((a) => /not approved|red team needed/.test(a));
  return warn ? yellow([agentLine, ...notes].join('; '), hint) : ok(`${agentLine}; ${r.overlays.length} overlay${r.overlays.length === 1 ? '' : 's'}, each approved as it is now`);
}

// Unit 39 (Scope 9, decision 6): files committed under .claude/, .cursor/ or .codex/ that the lock
// doesn't mark rendered: an item added by hand (or before setup), which nothing checked.
export function customCheck({ store }) {
  const left = committedNotRendered({ root: store.checkout, env: store.gitEnv });
  if (!left.length) return ok('everything under .claude/, .cursor/ and .codex/ is rendered by MIRAI');
  const roots = [...new Set(left.map(itemRoot))];
  return yellow(`not rendered by MIRAI: ${left.slice(0, 5).join(', ')}${left.length > 5 ? ` and ${left.length - 5} more` : ''}`, `mirai custom add ${roots[0]}${roots.length > 1 ? ` (and the ${roots.length - 1} other${roots.length === 2 ? '' : 's'}; /mirai setup goes through them all)` : ''}`);
}

// The agent and skill files under your sessions' folders that mirai render would write
// differently now (from the work tree's framework copy, config and approved overlays): their
// paths. Read-only: the render's plan, never applied. A plan that can't be made says nothing here
// (the trust item reports a broken install).
export function unrenderedSessionFiles(root, env) {
  let plan;
  try {
    const lock = readLock(root);
    if (!lock) return [];
    const { configBytes, config, local } = projectInputs(root);
    // Unit 51f (F44): with the context approvals, as mirai render has them: without, the verify skill
    // renders differently and doctor asked for a render that changed nothing.
    plan = renderPlan({ root, registryDir: join(root, RENDER_REGISTRY_DIR), config, configBytes, local, lock, overlays: overlayKeys(root, env), approvals: contextApprovals(root, env) });
  } catch {
    return [];
  }
  const profile = loadRegistry(join(root, RENDER_REGISTRY_DIR)).adapters['claude-code']?.interactive;
  if (!profile) return [];
  const inSessions = (p) => p.startsWith(`${profile.agents}/`) || p.startsWith(`${profile.skills}/`);
  return [...plan.files.filter((f) => f.changed && inSessions(f.path)).map((f) => f.path), ...plan.removed.filter(inSessions)].sort();
}

// `nightHours` (unit 47, `--night`): no expiry date is stored, only when the token was set; a night
// blocks when its renewal (RENEW_AFTER_DAYS) is due before the night ends. `claude auth status` is
// the live check (claude-auth).
function loginCheck(env, now, nightHours = null) {
  const token = readToken(env);
  if (!token) return red('no login token: agents can\'t sign in to Claude', 'mirai token set');
  const at = tokenSetAt(env);
  const days = at ? Math.floor((now() - at) / DAY) : null;
  if (nightHours !== null && at && (now() - at + nightHours * 3_600_000) / DAY >= RENEW_AFTER_DAYS) return red(`the token is ${days} days old: its renewal (day ${RENEW_AFTER_DAYS}) is due before a ${nightHours}-hour night ends`, 'make a new one: claude setup-token, then mirai token set');
  const apiKey = typeof env.ANTHROPIC_API_KEY === 'string' && env.ANTHROPIC_API_KEY !== '';
  if (days !== null && days >= RENEW_AFTER_DAYS) return yellow(`the token is ${days} days old (it lasts a year)`, 'make a new one: claude setup-token, then mirai token set');
  if (apiKey) return yellow('your shell has ANTHROPIC_API_KEY set: agents never get it, but your own Claude Code sessions may use it instead of your subscription', 'unset ANTHROPIC_API_KEY unless you mean it');
  return ok(`subscription token, set ${days === null ? 'on an unknown date' : `${days} day${days === 1 ? '' : 's'} ago`}`);
}

async function loginOnly(env, now, nightHours = null) {
  try {
    return [{ id: 'login', title: 'Login', night: true, ...loginCheck(env, now, nightHours) }];
  } catch (err) {
    return [{ id: 'login', title: 'Login', night: true, ...red(String(err.message).slice(0, 300), err.hint ?? 'mirai token set') }];
  }
}

export const summary = (items) => {
  const n = (s) => items.filter((i) => i.state === s).length;
  return `doctor: ${n('ok')} ok, ${n('yellow')} yellow, ${n('red')} red`;
};
