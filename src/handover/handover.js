import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { commitStep } from '../agent/commit.js';
import { buildRecordPath, keepBuild, testsAfter } from '../agent/build.js';
import { documentsAt, ticketAcs } from '../agent/inputs.js';
import { prePushCheck } from '../hooks/pre-push.js';
import { scanPush } from '../hooks/secrets.js';
import { hostFor } from '../ship/host.js';
import { readToken } from '../sign/token.js';
import { plain } from '../status/text.js';
import { verifyBranchAt } from '../store/branch-record.js';
import { clearBranch, lookupBranch, registerBranch, ticketBranches } from '../store/branches.js';
import { changedNames, commitOf, fetchBranch, isAncestor, pushBranch, remotes, workTreeChanges } from '../store/git.js';
import { runLockHolder } from '../store/global.js';
import { handoverAt, handoverPath, ownerCommitsAt, ownerCommitsPath, ownerRange, recordText, signHandover, signOwnerCommits } from '../store/handover-record.js';
import { appendEvent } from '../store/journal.js';
import { readRunState } from '../store/run.js';
import { gateCheck } from '../tests/gate.js';
import { runTest } from '../tests/run.js';
import { changeOf, classify, protectionRules } from '../trust/protected.js';
import { trustedConfig, trustedRegistry } from '../trust/snapshot.js';

// Handover and taking it back (unit 46, Scope 5 and 6; Jet's decisions 6 and 7; D-50). The
// commands (src/cli/commands/handover.js, handback.js) ask you and sign; this file holds the steps.

const refuse = (message, code, hint, exitCode = EXIT.BLOCKED) => Object.assign(new MiraiError(message, exitCode), { code, ...(hint ? { hint } : {}) });

// The ticket's branch: the one its last build named, else the newest registered one.
export function branchOfTicket(store, ticket) {
  try {
    const last = JSON.parse(readFileSync(buildRecordPath(store, ticket), 'utf8'));
    if (typeof last?.branch === 'string') return last.branch;
  } catch {
    // no build yet
  }
  return ticketBranches(store, ticket).at(-1) ?? null;
}

// Whether a run of this ticket is going right now (its lock holder alive).
export function buildRunning(store, env, ticket) {
  const s = readRunState(store);
  if (!s || s.ticket !== ticket || !['running', 'paused'].includes(s.state)) return false;
  const holder = runLockHolder(env);
  return Boolean(holder?.alive && holder.run_id === s.run_id);
}

// The checkout on the ticket's MIRAI branch, clean, its branch record verified: { head, record }.
export function onTicketBranch({ store, ticket, branch, keys }) {
  try {
    gateCheck(store.checkout, branch, store.gitEnv);
  } catch (err) {
    throw refuse(`${err.message}`, 'wrong-branch', err.code === 'gate-branch' ? `git switch ${branch}` : err.hint);
  }
  const v = verifyBranchAt({ root: store.checkout, env: store.gitEnv, branch, keys, repoId: store.repoId });
  if (!v.ok || v.record.ticket !== ticket) throw refuse(`${branch} isn't ${ticket}'s MIRAI branch: ${v.ok ? `its record is for ${v.record.ticket}` : v.reason}`, 'branch-not-mirai');
  return { head: commitOf(store.checkout, 'HEAD', store.gitEnv), record: v.record, creationSha: v.creationSha };
}

// A record file written into the clean checkout and committed by MIRAI alone (its trailer, its
// committer): what's committed is exactly that file.
export function commitRecord({ store, env, config, ticket, path, record, what, body }) {
  const abs = join(store.checkout, path);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, recordText(record), { flag: 'wx', mode: 0o644 });
  return commitStep({
    store, env, config, ticket, what, body,
    before: () => {
      const changes = workTreeChanges(store.checkout, store.gitEnv);
      if (changes.length !== 1 || changes[0] !== `? ${path}`) throw refuse('something besides the record changed in the work tree', 'dirty', 'look for a process still working in the project; nothing was committed');
    },
  });
}

// The handover record, signed and committed on the branch (once: a record already there, valid,
// is kept, so a handover stopped after its commit goes on from there). Returns handoverAt's result.
export function writeHandover({ store, env, config, keys, ticket, branch, head, signer, now = () => new Date() }) {
  const there = handoverAt({ root: store.checkout, env: store.gitEnv, ticket, head, keys, repoId: store.repoId, branch });
  if (there && !there.ok) throw refuse(`${branch} has a handover record that isn't valid: ${there.reason}`, 'bad-record', `look at ${handoverPath(ticket)}`);
  if (!there) {
    const record = signHandover({ ticket, branch, atSha: head, signer, repoId: store.repoId, now });
    commitRecord({ store, env, config, ticket, path: handoverPath(ticket), record, what: 'handed over to you', body: `MIRAI's rules stop at ${head.slice(0, 12)}; what you add after this commit is yours (D-50).` });
  }
  const at = handoverAt({ root: store.checkout, env: store.gitEnv, ticket, head: commitOf(store.checkout, 'HEAD', store.gitEnv), keys, repoId: store.repoId, branch });
  if (!at?.ok) throw refuse(`the handover record MIRAI just committed doesn't verify: ${at?.reason ?? 'missing'}`, 'bad-record');
  return at;
}

// The host, when the project has one (an `origin` remote, or a stand-in in tests): null otherwise.
function hostOfProject({ store, env, config, hostOf }) {
  const remoteUrl = remotes(store.checkout, store.gitEnv).get('origin') ?? null;
  if (!remoteUrl && !hostOf) return null;
  const host = (hostOf ?? hostFor)({ config, remoteUrl, store, env, root: store.checkout });
  host.checkAuth();
  return host;
}

// Pushes the handover commit (Scope 5: CI sees it too), through the push check as ship does; never
// over a commit MIRAI didn't push. Returns { pushed, why }.
export function pushHandover({ cwd, env, store, config, ticket, branch, head, events, hostOf = null }) {
  const host = hostOfProject({ store, env, config, hostOf });
  if (!host) return { pushed: false, why: 'the repo has no origin remote' };
  const remoteSha = host.branchTip(branch);
  if (remoteSha === head) return { pushed: false, why: 'the host has it already' };
  const zero = '0'.repeat(40);
  const check = prePushCheck({ cwd, env, remote: 'origin', updates: [{ localRef: `refs/heads/${branch}`, localSha: head, remoteRef: `refs/heads/${branch}`, remoteSha: remoteSha ?? zero }], checkHooks: false });
  const ref = check.refs[0];
  if (!check.ok) throw refuse(`the push check refused ${branch}: ${ref?.outcome} (${ref?.why ?? ''})`, ref?.outcome ?? 'push-check', ref?.hint);
  let lease = null;
  if (remoteSha) {
    const forward = commitOf(store.checkout, remoteSha, store.gitEnv) && isAncestor(store.checkout, remoteSha, head, store.gitEnv);
    const lastPushed = [...events].reverse().find((e) => e.type === 'pushed' && e.ticket === ticket && e.branch === branch)?.sha ?? null;
    if (!forward) {
      if (remoteSha !== lastPushed) throw refuse(`${branch} on the host is at ${remoteSha.slice(0, 12)}, a commit MIRAI didn't push`, 'remote-moved', 'look at the branch on the host; MIRAI never overwrites it');
      lease = remoteSha;
    }
  }
  const p = pushBranch(store.checkout, host.pushUrl, branch, head, store.gitEnv, { helper: host.helper, lease, ca: host.ca ?? null });
  if (!p.ok) throw refuse(`the push of ${branch} was refused: ${p.why}`, 'push-refused', 'look at the branch on the host, then run mirai handover again: it goes on from the commit');
  appendEvent(store, { type: 'pushed', by: 'script', ticket, branch, sha: head });
  return { pushed: true };
}

// The branch leaves the registry (Scope 5), when it's there.
export function unregister(store, branch, creationSha) {
  if (lookupBranch(store, branch).some((e) => e.creation_sha === creationSha)) clearBranch(store, { branch, creation_sha: creationSha });
}

// The latest signed `ticket_handed_over` line of the ticket, or null.
export const lastHandover = (events, ticket) => [...events].reverse().find((e) => e.type === 'ticket_handed_over' && e.ticket === ticket && e.by === 'human') ?? null;

// Handback, step 1: the branch as the host has it (Scope 6: MIRAI fetches it). Your local branch
// must hold everything there; otherwise you pull first.
export function fetchOwnerBranch({ store, env, config, branch, head, hostOf = null }) {
  const host = hostOfProject({ store, env, config, hostOf });
  if (!host) return { fetched: false };
  const remote = fetchBranch(store.checkout, host.pushUrl, branch, store.gitEnv, { helper: host.helper, ca: host.ca ?? null });
  if (remote && remote !== head && !isAncestor(store.checkout, remote, head, store.gitEnv)) throw refuse(`${branch} on the host has commits this checkout doesn't (${remote.slice(0, 12)})`, 'fetch-first', `bring them in: git merge --ff-only origin/${branch}, then run it again`);
  return { fetched: true, remote };
}

// Handback, step 2: your range since the handover commit, checked before anything is signed.
// Returns { commits: [{ sha, subject }] } (oldest first).
export function ownerCommitsOf({ store, handover, head }) {
  const range = ownerRange({ root: store.checkout, env: store.gitEnv, from: handover.sha, to: head });
  if (range.problem) throw refuse(`your commits since the handover can't be taken back: ${range.problem}`, 'owner-range');
  const touched = changedNames(store.checkout, handover.sha, head, store.gitEnv) ?? [];
  const own = touched.filter((p) => /^\.mirai\/(records|keys)(\/|$)/.test(p));
  if (own.length) throw refuse(`your commits change MIRAI's records or keys (${own.slice(0, 5).join(', ')})`, 'owner-records', 'take those changes out of your commits: only MIRAI writes .mirai/records, and keys are added on the integration branch');
  return { commits: range.commits.map((c) => ({ sha: c.sha, subject: String(c.message).split('\n')[0] })) };
}

// The ticket's ACs, from its file on the integration branch: [AC id] (Decision 7).
export function acsOfTicket({ store, trust, config, ticket }) {
  const docs = documentsAt(store.checkout, trust.baseSha, config.docs?.root ?? 'docs/mirai', store.gitEnv);
  const doc = docs.find((d) => d.fm && String(d.fm.id) === ticket);
  return doc ? ticketAcs({ fm: doc.fm, text: doc.text }) : [];
}

// Handback, step 3: your range through the gate at once (Scope 6): the secret scan, protected paths,
// the test levels against the baseline. Any of them stops the handback, with nothing written.
// Returns { tests } (testsAfter's result).
export async function gateOwnerRange({ cwd, env, store, trust, keys, handover, head, base, testRun = runTest, onCheck = null }) {
  const config = trustedConfig(trust);
  const registry = trustedRegistry(trust);
  const patterns = Object.values(registry.secrets ?? {}).flatMap((d) => d.patterns.map((p) => ({ name: p.name, regex: p.regex })));
  const scan = scanPush({ root: store.checkout, env: store.gitEnv, head, exclude: [handover.sha], patterns, token: readToken(env) });
  if (scan.tooLarge) throw refuse('your commits add more than the secret scan reads (64 MB)', 'too-large-to-scan', 'take the large files out of your commits');
  if (scan.findings.length) {
    const f = scan.findings[0];
    throw refuse(`a secret (${f.pattern}) in ${f.file === null ? `the message of ${f.commit.slice(0, 12)}` : `${f.file} in ${f.commit.slice(0, 12)}`}${scan.findings.length > 1 ? `, and ${scan.findings.length - 1} more` : ''}`, 'secret', 'take it out of every commit (it stays in the history otherwise), and replace it if it was real; then run it again');
  }
  const rules = protectionRules(registry, config);
  const change = changeOf({ root: store.checkout, env: store.gitEnv, base: handover.sha, head, rules });
  const paths = classify({ change, rules, declared: [], actor: null });
  if (paths.touched.length) {
    throw refuse(`your commits change protected paths (${paths.touched.slice(0, 10).map((t) => t.path).join(', ')}): MIRAI's gate would park the ticket for scope`, 'scope', 'take those changes out of your commits, or finish the ticket by hand and merge it on the host');
  }
  const tests = await testsAfter({ cwd, env, store, trust, config, keys, base, run: testRun, onCheck });
  if (tests.verdict !== 'pass') {
    const why = tests.verdict === 'fail' ? tests.runs.filter((x) => x.verdict === 'fail').map((x) => `${x.name}: ${x.why ?? 'new failures'}`).join('; ') : (tests.why ?? tests.runs.filter((x) => x.verdict === 'unknown').map((x) => `${x.name}: ${x.why}`).join('; '));
    throw refuse(`the tests at your head aren't green against the baseline (${tests.verdict}): ${plain(String(why)).slice(0, 500)}`, `tests-${tests.verdict}`, 'fix them on the branch, commit, and run it again');
  }
  return { tests };
}

// Handback, step 4: the signed owner-commits record, committed by MIRAI, the branch registered
// again. Returns ownerCommitsAt's result.
export function writeOwnerCommits({ store, env, config, keys, ticket, branch, handover, head, commits, mode, signer, creationSha, baseSha, now = () => new Date() }) {
  const record = signOwnerCommits({ ticket, branch, atSha: handover.record.at_sha, handoverSha: handover.sha, headSha: head, commits, mode, signer, repoId: store.repoId, now });
  commitRecord({ store, env, config, ticket, path: ownerCommitsPath(ticket), record, what: 'your commits, taken back', body: `Your ${commits.length} commit(s) since the handover, signed as yours (${handover.sha.slice(0, 12)}..${head.slice(0, 12)}); MIRAI's rules apply again after this commit (D-50).` });
  const tip = commitOf(store.checkout, 'HEAD', store.gitEnv);
  const hand = handoverAt({ root: store.checkout, env: store.gitEnv, ticket, head: tip, keys, repoId: store.repoId, branch });
  const own = ownerCommitsAt({ root: store.checkout, env: store.gitEnv, ticket, head: tip, keys, repoId: store.repoId, handover: hand, branch });
  if (!own?.ok) throw refuse(`the owner-commits record MIRAI just committed doesn't verify: ${own?.reason ?? 'missing'}`, 'bad-record');
  if (!lookupBranch(store, branch).some((e) => e.creation_sha === creationSha)) registerBranch(store, { branch, creation_sha: creationSha, ticket, base_sha: baseSha });
  return own;
}

// `--rex-only`: the reviewer reviews the branch as it is now, so the last green step is the record's
// commit (review.js reads build.json).
export function markForReview({ store, ticket, branch, commit, baseSha, creationSha, now = () => new Date() }) {
  let last = {};
  try {
    last = JSON.parse(readFileSync(buildRecordPath(store, ticket), 'utf8'));
  } catch {
    last = {};
  }
  keepBuild(store, ticket, { ...last, branch, base: last.base ?? baseSha, creation_sha: last.creation_sha ?? creationSha, outcome: 'handed-over', why: null, commit, head: commit, step_base: commit, by_owner: true, at: now().toISOString() });
}
