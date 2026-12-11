import { randomBytes } from 'node:crypto';

import { checkProofs } from '../proofs/check.js';
import { readProof, traceAccepted } from '../proofs/records.js';
import { parseToml } from '../config/toml.js';
import { RUNNING_VERSION, parseLock, renderedHash, sha256 } from '../install/lock.js';
import { checkKeyChange } from '../sign/key-rule.js';
import { strictKeys } from '../sign/keys.js';
import { createPublicKey } from 'node:crypto';
import { keyIdOf } from '../sign/keys.js';
import { ticketStart } from '../store/branch-record.js';
import { blobAt, changedNames, changedStatus, commitOf, isAncestor, lsTree, mergeBase, pushLog, rangeCommits, revList, catBlobs } from '../store/git.js';
import { parseLog, scanPush } from '../hooks/secrets.js';
import { matches } from '../util/glob.js';
import { epicChain, provenWith } from '../epic/chain.js';
import { trustedAt } from './base.js';
import { CI_FILE, CLAIM_FILE, REATTEST_FILE, UPDATE_FILE, verifyCiRecord, verifyClaim, verifyReattestRecord, verifyUpdateRecord } from './records.js';
import { coveragePercent, handOf, judgeMiraiRange, MAX_COMMITS, rangeSigns, scopeOf, trailerValues } from './scope.js';

// Unit 54 (54-1 to 54-14, 54-29 to 54-32, 54-43, 54-45, 54-50, 54-52, 54-56, 54-60): one
// verification of a merge request, for three callers: CI (`mirai ci verify`, from the integration
// branch's framework copy), `review-mr`/`merge` before every merge, and MIRAI's land. Pure: git
// objects only, no store, no network, no private key, no project code run, no clock (54-46: only
// signatures' own `ts` are read). Everything trusted comes from `base`, the integration branch's
// commit (config, registry, protected paths, keys, revocations, lock, code_paths, the trailer, the
// committer, the epic pattern). Nothing in the result is a merge approval (C5): it says what the MR
// is and whether MIRAI's rules hold.
//
// verifyMr({ root, env, repoId, base, target: { branch, sha }, head: { branch?, sha } | sha,
//            trusted?, launcherAt? }) →
//   { ok, kind, outcome: 'green' | 'red', why, hint, tickets, findings: [{ rule, why, hint, commit?, file? }],
//     warnings, keys: { added, revoked }, protected, base, head, target, verifier }
// Kinds: human, ticket, handed-over, epic, update, ci, key, docs.

export const LAUNCHER = '.github/workflows/mirai-verify.yml';
export const TESTS_WORKFLOW = '.github/workflows/mirai-tests.yml';
export const GITLAB_JOB_FILE = '.mirai/ci/gitlab-verify.yml';
export const GITLAB_ROOT = '.gitlab-ci.yml';
export const GITLAB_INCLUDE_LINE = `- local: ${GITLAB_JOB_FILE}`;
// 54-12 / C10: MIRAI's own files, changed only by an update, CI or key MR; the land never lands them.
export const MIRAI_OWN_FILES = Object.freeze(['.mirai/framework/**', '.mirai/mirai.lock', '.mirai/ci/**', LAUNCHER, TESTS_WORKFLOW]);
export const CI_FILES = Object.freeze([LAUNCHER, TESTS_WORKFLOW, '.mirai/ci/**']);
const BOTS = /^(dependabot|renovate)(\[bot\])?$/i;
const EPIC_NAME = '[A-Za-z0-9][A-Za-z0-9._-]{0,63}';

// The epic pattern as a regex with the epic's name captured: "epic/{epic}" → /^epic\/(…)$/.
export function epicRegex(pattern = 'epic/{epic}') {
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
  return new RegExp(`^${String(pattern).split('{epic}').map(esc).join(`(${EPIC_NAME})`)}$`);
}

// 54-43: a high-entropy value assigned to a key/secret/token/password name: Shannon ≥ 4.5 bits per
// character over ≥ 32 characters. A warning, never red.
const ASSIGN = /\b([A-Za-z0-9_.-]*(?:key|secret|token|password)[A-Za-z0-9_]*)["']?\s*[:=]\s*["']?([A-Za-z0-9+/=_.~-]{32,})/i;
export function entropyOf(s) {
  const counts = new Map();
  for (const ch of s) counts.set(ch, (counts.get(ch) ?? 0) + 1);
  let h = 0;
  for (const n of counts.values()) {
    const p = n / s.length;
    h -= p * Math.log2(p);
  }
  return h;
}
export function entropyHits(text) {
  const out = [];
  for (const line of String(text).split('\n')) {
    const m = ASSIGN.exec(line);
    if (m && entropyOf(m[2]) >= 4.5) out.push(m[1]);
  }
  return out;
}

const red = (rule, why, hint, extra = {}) => ({ rule, why, ...(hint ? { hint } : {}), ...extra });

export function verifyMr({ root, env, repoId, base, target, head: headIn, trusted = null, launcherAt = null }) {
  const head = typeof headIn === 'string' ? { sha: headIn, branch: null } : { sha: headIn?.sha, branch: headIn?.branch ?? null };
  const findings = [];
  const warnings = [];
  const out = { ok: false, kind: null, outcome: 'red', why: null, hint: null, tickets: [], findings, warnings, keys: { added: [], revoked: [] }, protected: [], base, head: head.sha, target, verifier: null };
  const finish = () => {
    out.ok = findings.length === 0;
    out.outcome = out.ok ? 'green' : 'red';
    if (!out.ok) {
      out.why = findings[0].why;
      out.hint = findings[0].hint ?? null;
    }
    return out;
  };
  for (const [what, sha] of [['base', base], ['target', target?.sha], ['head', head.sha]]) {
    if (!/^[0-9a-f]{40}([0-9a-f]{24})?$/.test(sha ?? '') || !commitOf(root, sha, env)) {
      findings.push(red('setup', `the ${what} commit ${String(sha).slice(0, 12)} isn't here`, 'fetch it first (the job fetches the integration branch, the target and the head)'));
      return finish();
    }
  }
  const T = trusted ?? trustedAt({ root, env, base });
  out.verifier = { version: RUNNING_VERSION, lock: T.lockDigest.slice(0, 12) };
  const config = T.config;
  const integration = T.integration;
  const epicRe = epicRegex(config.git?.epic_branch_pattern ?? 'epic/{epic}');
  const intoEpic = typeof target.branch === 'string' && epicRe.test(target.branch);
  const intoIntegration = target.branch === integration;
  const committerEmail = typeof config.git?.committer_email === 'string' ? config.git.committer_email : 'mirai@localhost';
  const keys = T.keys;
  const strict = strictKeys(keys);
  const rules = T.rules.rules;

  // 54-16: the launcher on the default branch must be MIRAI's (its hash in the base's lock).
  if (launcherAt) {
    const bytes = blobAt(root, launcherAt, LAUNCHER, env, { maxBytes: 256 * 1024 });
    const listed = T.lock.files.get(LAUNCHER);
    if (!bytes || !listed || renderedHash(bytes) !== listed.sha256) findings.push(red('launcher', `the launcher on the default branch isn't MIRAI's (${!bytes ? 'it has none' : !listed ? `the lock on ${integration} lists none` : 'its bytes differ from the lock'})`, 'run mirai ci setup (and put its launcher on the default branch)'));
  }

  // 54-60: into an epic branch, the commits judged are merge-base(target, head)..head.
  const from = mergeBase(root, intoEpic ? target.sha : base, head.sha, env);
  if (!from) {
    findings.push(red('no-base', `${head.sha.slice(0, 12)} shares no history with ${intoEpic ? target.branch : integration}`, 'branch from the integration branch'));
    return finish();
  }
  // 54-5: the limits, as the hook's.
  const signs = rangeSigns({ root, env, base: from, head: head.sha, trailer: T.trailer, committerEmail });
  if (signs.commits === null) {
    findings.push(red('too-large', `more than ${MAX_COMMITS} commits`, 'split the MR'));
    return finish();
  }
  // 54-4: the secret scan for every MR, with the integration branch's patterns (no login token in CI).
  const scan = scanPush({ root, env, head: head.sha, exclude: [from], patterns: T.patterns, token: null });
  if (scan.tooLarge) {
    findings.push(red('too-large', 'what this MR adds is more than the secret scan reads (64 MB)', 'split the MR'));
    return finish();
  }
  for (const f of scan.findings) findings.push(red('secret', `a secret (${f.pattern}) in ${f.file === null ? `the message of ${f.commit.slice(0, 12)}` : `${f.file} in ${f.commit.slice(0, 12)}`}`, 'take it out of every commit (it stays in the history otherwise), and replace it if it was real', { commit: f.commit, file: f.file }));
  // 54-43: the entropy rule, a warning only.
  try {
    const marker = `MIRAI-CI-${randomBytes(12).toString('hex')}`;
    for (const c of parseLog(pushLog(root, head.sha, [from], env, { marker }).toString('utf8'), marker)) {
      for (const [file, lines] of c.added) for (const name of entropyHits(lines.join('\n'))) warnings.push({ rule: 'entropy', why: `a high-entropy value assigned to ${name.slice(0, 60)} in ${file} (${c.sha.slice(0, 12)})`, file, commit: c.sha });
    }
  } catch {
    // too large: the scan above already said so
  }

  const touched = signs.touched;
  const status = changedStatus(root, from, head.sha, env);
  const isBot = signs.commits.length > 0 && signs.commits.every((c) => BOTS.test(c.authorName) || BOTS.test(String(c.authorEmail).split('@')[0].replace(/^[0-9]+\+/, '')));
  const own = (paths) => paths.filter((p) => MIRAI_OWN_FILES.some((g) => matches(g, p)));
  const gitlabIncludeChanged = () => {
    if (!touched.includes(GITLAB_ROOT)) return false;
    const has = (rev) => {
      const b = blobAt(root, rev, GITLAB_ROOT, env, { maxBytes: 1024 * 1024 });
      const t = b ? b.toString('utf8') : '';
      return { inc: t.split('\n').some((l) => l.trim() === GITLAB_INCLUDE_LINE || l.trim() === `local: ${GITLAB_JOB_FILE}`), job: /^mirai-verify\s*:/m.test(t) };
    };
    const a = has(from);
    const b = has(head.sha);
    return a.inc !== b.inc || a.job !== b.job;
  };
  const miraiFiles = ({ scoped }) => {
    const paths = own(touched);
    if (gitlabIncludeChanged()) paths.push(`${GITLAB_ROOT} (the mirai-verify include or job)`);
    const workflows = scoped ? status.filter((s) => s.path.startsWith('.github/workflows/') && s.status !== 'D' && !paths.includes(s.path)).map((s) => s.path) : [];
    if (!paths.length && !workflows.length) return;
    const all = [...paths, ...workflows];
    const hint = isBot ? 'a bot changed MIRAI\'s CI file: close this PR; MIRAI\'s pins move with mirai init --refresh'
      : workflows.length && !paths.length ? 'do this as a plain PR (a workflow is never part of a MIRAI ticket or epic)'
        : 'MIRAI\'s own files change only through mirai init --refresh, mirai ci setup or a key MR';
    findings.push(red('mirai-files', `it changes MIRAI's own files (${all.slice(0, 4).join(', ')}${all.length > 4 ? `, ${all.length - 4} more` : ''})`, hint, { files: all }));
  };

  // Which kind: keys, an update, a CI change, a docs MR, an epic, a ticket, else a person's PR.
  const keyPaths = touched.filter((p) => p === '.mirai/keys' || p.startsWith('.mirai/keys/'));
  const updateRec = touched.filter((p) => UPDATE_FILE.test(p));
  const ciRec = touched.filter((p) => CI_FILE.test(p));
  const docsMatch = head.branch ? /^docs\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})$/.exec(head.branch) : null;
  const epicRecord = touched.map((p) => new RegExp(`^\\.mirai\\/records\\/(${EPIC_NAME})\\/epic-branch\\.json$`).exec(p)).find(Boolean);
  const headEpic = head.branch ? epicRe.exec(head.branch) : null;

  if (keyPaths.length) {
    out.kind = 'key';
    keyMr({ root, env, repoId, from, head: head.sha, touched, keyPaths, keys, signs, T, findings, out, committerEmail });
    return finish();
  }
  if (updateRec.length) {
    out.kind = 'update';
    updateMr({ root, env, repoId, from, base, head: head.sha, touched, files: updateRec, T, strict, findings, intoIntegration, target });
    return finish();
  }
  if (ciRec.length) {
    out.kind = 'ci';
    ciMr({ root, env, repoId, base, head: head.sha, touched, files: ciRec, T, strict, findings, intoIntegration, target });
    return finish();
  }
  if (docsMatch && intoIntegration && !signs.hasTrailer && !signs.miraiCommitter) {
    out.kind = 'docs';
    const docsRoot = config.docs?.root ?? 'docs/mirai';
    const adr = String(config.adr?.folder ?? 'docs/decisions').replace(/\/+$/, '');
    const outside = touched.filter((p) => !p.startsWith(`${docsRoot}/${docsMatch[1]}/`) && !p.startsWith(`${adr}/`));
    if (outside.length) findings.push(red('docs-scope', `a docs MR that changes more than ${docsRoot}/${docsMatch[1]}/ (${outside.slice(0, 3).join(', ')})`, 'a docs MR holds the initiative\'s documents only'));
    miraiFiles({ scoped: true });
    if (!findings.length) out.notes = ['documents only; your approvals are checked by mirai docs merge'];
    return finish();
  }
  const epicName = headEpic?.[1] ?? epicRecord?.[1] ?? null;
  if (epicName && intoIntegration && (headEpic || (!head.branch && epicRecord))) {
    out.kind = 'epic';
    epicMr({ root, env, repoId, base, head: head.sha, epic: epicName, branch: head.branch ?? (config.git?.epic_branch_pattern ?? 'epic/{epic}').replaceAll('{epic}', epicName), T, keys, strict, rules, config, findings, out, from });
    miraiFiles({ scoped: true });
    return finish();
  }
  const hand = handOf({ root, env, only: signs.only, head: head.sha, keys: strict, repoId, branch: head.branch });
  const handedOver = hand.handover?.ok && hand.owner === null ? hand.handover.record.at_sha : null;
  const scope = scopeOf({ hasTrailer: signs.hasTrailer, hasBranchRecord: signs.hasBranchRecord, miraiCommitter: signs.miraiCommitter, handedOver });
  if (scope.scope === 'untouched') {
    out.kind = 'human';
    // 54-52 (1): an epic branch takes MIRAI's tickets only.
    if (intoEpic) findings.push(red('wrong-target', `an epic branch takes only MIRAI's tickets: target ${integration}`, `retarget it to ${integration}`));
    miraiFiles({ scoped: false });
    return finish();
  }
  out.kind = scope.scope === 'handed-over' ? 'handed-over' : 'ticket';
  if (!intoEpic && !intoIntegration) findings.push(red('wrong-target', `a MIRAI ticket MR into ${String(target.branch).slice(0, 80)}, which is neither ${integration} nor an epic branch`, `retarget it to ${integration} or its epic branch`));
  miraiFiles({ scoped: true });
  // 54-8: an epic ticket (its record names an epic tip) aimed at the integration branch.
  if (intoIntegration && signs.only) {
    const st = ticketStart({ root, env, ticket: signs.only, head: head.sha, keys: strict, repoId, integration: base });
    if (st.parent?.sha && !isAncestor(root, st.parent.sha, base, env)) {
      findings.push(red('parent-off-target', `${signs.only}: its record's parent ${st.parent.sha.slice(0, 12)} is an epic tip, not on ${integration}`, `it lands in its epic: target ${st.parent.branch ?? 'the epic branch'}`));
      return finish();
    }
  }
  let j = judgeMiraiRange({ root, env, base: from, head: head.sha, signs, scope, hand, trailer: T.trailer, keys: strict, repoId, integration: base, config, rules });
  // 54-31: a `lost` key's signature fails in an unmerged MR whatever its ts; say so by name.
  if (j.outcome !== 'pass') {
    const loose = judgeMiraiRange({ root, env, base: from, head: head.sha, signs, scope, hand: handOf({ root, env, only: signs.only, head: head.sha, keys, repoId, branch: head.branch }), trailer: T.trailer, keys, repoId, integration: base, config, rules });
    if (loose.outcome === 'pass') j = { ...loose, outcome: 'lost-key', why: `${loose.ticket ?? signs.only}: a record is signed by a key revoked as lost, so it doesn't count in an open MR`, hint: `prove it again: mirai run ${loose.ticket ?? signs.only}` };
  }
  if (j.ticket) out.tickets.push({ ticket: j.ticket, outcome: j.outcome });
  if (j.outcome === 'pass' && out.kind === 'handed-over') {
    out.notes = [`MIRAI review covers up to ${j.handedOver}`];
    return finish();
  }
  if (j.outcome !== 'pass') {
    if (j.outcome === 'merge-commit') {
      const branch = head.branch ?? '<branch>';
      findings.push(red('merge-commit', j.why, `a host's "Update branch" adds a merge commit: git push --force-with-lease=${branch}:${j.mergeSha} origin ${j.mergeSha}^1:refs/heads/${branch}, then mirai resume ${j.ticket ?? '<ticket>'}`, { commit: j.mergeSha }));
    } else if (j.outcome === 'stale' && j.proofs) {
      const after = commitsAfterProofs({ root, env, proofs: j.proofs, head: head.sha, ticket: j.ticket });
      findings.push(red('stale', `${j.why}${after ? ` (${after.slice(0, 12)} came after the proofs)` : ''}`, j.hint, after ? { commit: after } : {}));
    } else findings.push(red(j.outcome, j.why, j.hint));
    return finish();
  }
  if (j.proofs?.outcome === 'pass') {
    const p = j.proofs;
    const gate = p.matched.gate;
    // C6: the gate ran on code below the head; every commit after it adds the ticket's records only.
    if (!gate.headSha || !commitOf(root, gate.headSha, env) || !isAncestor(root, gate.headSha, head.sha, env)) {
      findings.push(red('stale', `${j.ticket}: the gate proof names a head (${String(gate.headSha).slice(0, 12)}) that isn't under this MR's head`, `review and record them again: mirai run ${j.ticket}`));
    } else {
      for (const c of rangeCommits(root, `${gate.headSha}..${head.sha}`, env, { max: 200 }) ?? []) {
        const names = changedNames(root, c.parents[0], c.sha, env) ?? [];
        if (c.parents.length !== 1 || names.some((n) => !n.startsWith(`.mirai/records/${j.ticket}/`))) {
          findings.push(red('stale', `${j.ticket}: ${c.sha.slice(0, 12)} came after the proofs and changes more than its records`, `review and record them again: mirai run ${j.ticket}`, { commit: c.sha }));
          break;
        }
      }
    }
    // 53-12: the gate's base is the ticket's start.
    if (gate.baseSha && gate.baseSha !== p.base) findings.push(red('stale', `${j.ticket}: the gate proof ran from ${gate.baseSha.slice(0, 12)}, not from the ticket's start ${p.base.slice(0, 12)}`, `mint them again: mirai gate record ${j.ticket}`));
    // 54-8: a ticket built on what is in its target.
    const start = ticketStart({ root, env, ticket: j.ticket, head: head.sha, keys: strict, repoId, integration: base });
    if (intoEpic && (!start.parent?.sha || !isAncestor(root, start.parent.sha, target.sha, env))) findings.push(red('parent-off-target', `${j.ticket}: its record's parent ${String(start.parent?.sha ?? 'none').slice(0, 12)} isn't on ${target.branch}`, `rebase it onto the epic tip: mirai resume ${j.ticket}`));
    // 54-45: diff coverage blocks only where the project sets a minimum.
    const min = config.gate?.diff_coverage_min;
    const pct = coveragePercent(gate.diffCoverage);
    if (Number.isFinite(min) && pct !== null && pct < min) findings.push(red('coverage', `${j.ticket}: the gate proof's diff coverage is ${pct}%, under the project's minimum of ${min}%`, `test the changed lines, then mint the proofs again: mirai run ${j.ticket}`));
    else if (!Number.isFinite(min) && pct !== null && pct < 100) warnings.push({ rule: 'coverage', why: `${j.ticket}: diff coverage ${pct}% (no minimum set: a warning)` });
  }
  return finish();
}

// The first commit after the newest gate proof's head that changes more than the ticket's records.
function commitsAfterProofs({ root, env, proofs, head, ticket }) {
  const gates = proofs.others.filter((o) => o.kind === 'gate' && o.headSha && commitOf(root, o.headSha, env) && isAncestor(root, o.headSha, head, env)).sort((a, b) => b.round - a.round);
  const g = gates[0];
  if (!g) return null;
  for (const c of [...(rangeCommits(root, `${g.headSha}..${head}`, env, { max: 500 }) ?? [])].reverse()) {
    const names = changedNames(root, c.parents[0] ?? g.headSha, c.sha, env) ?? [];
    if (names.some((n) => !n.startsWith(`.mirai/records/${ticket}/`))) return c.sha;
  }
  return null;
}

// 54-29, 54-32, 54-55: a key MR.
function keyMr({ root, env, repoId, from, head, touched, keyPaths, keys, signs, T, findings, out, committerEmail }) {
  const outside = touched.filter((p) => !keyPaths.includes(p));
  if (outside.length) findings.push(red('key', `a key MR that also changes ${outside.slice(0, 3).join(', ')}`, 'a key change is its own MR, changing nothing outside .mirai/keys/'));
  for (const c of signs.commits) {
    const changes = c.parents.length === 1 ? changedStatus(root, c.parents[0], c.sha, env) : [{ path: '(a merge commit)', status: 'M' }];
    const r = checkKeyChange({ changes, hasTrailer: trailerValues(c.message, T.trailer).length > 0, miraiCommitter: c.committerEmail === committerEmail });
    if (!r.ok) {
      findings.push(red('key', `${c.sha.slice(0, 12)}: ${r.reason}`, 'make the key MR with mirai key publish (or mirai key revoke)', { commit: c.sha }));
      return;
    }
  }
  for (const s of changedStatus(root, from, head, env).filter((x) => keyPaths.includes(x.path))) {
    const pub = /^\.mirai\/keys\/(k-[0-9a-f]{16})(\.machine)?\.pub$/.exec(s.path);
    const rev = /^\.mirai\/keys\/(k-[0-9a-f]{16})\.revoked$/.exec(s.path);
    const claim = CLAIM_FILE.exec(s.path);
    if (pub && s.status === 'A') {
      const id = pub[1];
      const kind = pub[2] ? 'machine' : 'human';
      let publicKey = null;
      try {
        publicKey = createPublicKey(blobAt(root, head, s.path, env, { maxBytes: 16 * 1024 }).toString('utf8'));
      } catch {
        publicKey = null;
      }
      if (!publicKey || publicKey.asymmetricKeyType !== 'ed25519' || keyIdOf(publicKey) !== id) {
        findings.push(red('key', `${s.path} isn't an Ed25519 key with that id`, 'publish it with mirai key publish'));
        continue;
      }
      const cb = blobAt(root, head, `.mirai/keys/${id}.claim.json`, env, { maxBytes: 16 * 1024 });
      const v = cb ? verifyClaim(cb, { keyId: id, publicKey, kind, repoId }) : { ok: false, reason: 'no claim beside it' };
      if (!v.ok) {
        findings.push(red('key', `${s.path}: ${v.reason}`, 'publish it with mirai key publish (it writes the claim, signed by the new key)'));
        continue;
      }
      out.keys.added.push({ keyId: id, kind, label: v.record.label });
    } else if (rev && s.status === 'A') {
      let reason = null;
      try {
        const r = JSON.parse(blobAt(root, head, s.path, env, { maxBytes: 16 * 1024 }).toString('utf8'));
        reason = ['retired', 'lost'].includes(r.reason) && typeof r.revoked_at === 'string' ? r.reason : null;
      } catch {
        reason = null;
      }
      if (!reason) findings.push(red('key', `${s.path} names no reason (retired or lost) or no date`, 'revoke with mirai key revoke <id> --reason retired|lost'));
      else if (!keys.has(rev[1]) && !touched.some((p) => p.startsWith(`.mirai/keys/${rev[1]}.`) && p.endsWith('.pub'))) findings.push(red('key', `${s.path} revokes a key that isn't on the integration branch`, 'check the key id: mirai doctor lists the keys'));
      else out.keys.revoked.push({ keyId: rev[1], reason });
    } else if (claim && s.status === 'A') {
      if (!touched.some((p) => new RegExp(`^\\.mirai\\/keys\\/${claim[1]}(\\.machine)?\\.pub$`).test(p))) findings.push(red('key', `${s.path} is a claim without its key`, 'publish the key and its claim together: mirai key publish'));
    } else if (s.status !== 'A') {
      // checkKeyChange per commit already refused edits and deletions; across the MR the same holds.
      findings.push(red('key', `${s.path} is ${s.status === 'D' ? 'deleted' : 'changed'}: keys and revocations are only ever added`, 'revoke it (mirai key revoke) and add a new one'));
    }
  }
}

// 54-13: a MIRAI update MR.
function updateMr({ root, env, repoId, from, base, head, touched, files, T, strict, findings, intoIntegration, target }) {
  if (!intoIntegration) findings.push(red('update', `a MIRAI update MR into ${target.branch}, not ${T.integration}`, `target ${T.integration}`));
  if (files.length !== 1) return void findings.push(red('update', `${files.length} update records in one MR`, 'one refresh, one record'));
  const lockBytes = blobAt(root, head, '.mirai/mirai.lock', env, { maxBytes: 8 * 1024 * 1024 });
  if (!lockBytes) return void findings.push(red('lock', 'the update MR has no .mirai/mirai.lock', 'run mirai init --refresh again'));
  let lock;
  try {
    lock = parseLock(lockBytes.toString('utf8'));
  } catch (err) {
    return void findings.push(red('lock', `the new lock isn't valid (${err.message})`, 'run mirai init --refresh again'));
  }
  const digest = sha256(lockBytes);
  const v = verifyUpdateRecord(blobAt(root, head, files[0], env, { maxBytes: 64 * 1024 }) ?? Buffer.alloc(0), { keys: strict, repoId });
  if (!v.ok) return void findings.push(red('update', `the update record doesn't verify (${v.reason})`, 'run mirai init --refresh in your terminal: it signs the record with your key'));
  const m = UPDATE_FILE.exec(files[0]);
  if (v.record.lock_sha256 !== digest || m[2] !== digest.slice(0, 12) || v.record.version !== lock.miraiVersion || m[1] !== lock.miraiVersion) findings.push(red('lock', 'the update record names another lock or version than the MR has', 'run mirai init --refresh again'));
  if (newerThan(T.lock.miraiVersion, lock.miraiVersion)) findings.push(red('update', `the update goes back from MIRAI ${T.lock.miraiVersion} to ${lock.miraiVersion}`, 'a refresh never goes to an older MIRAI'));
  // Every framework file at the head matches the head's lock, and nothing else is there.
  frameworkMatches({ root, env, rev: head, lock, findings });
  const allowed = (p) => p === '.mirai/mirai.lock' || p === files[0] || p.startsWith('.mirai/framework/') || p === '.mirai/.gitignore' || p === '.mirai/.gitattributes' || (lock.files.has(p) && lock.files.get(p).mark === 'rendered');
  const other = touched.filter((p) => !allowed(p));
  if (other.length) findings.push(red('update', `the update MR also changes ${other.slice(0, 3).join(', ')}`, 'an update MR holds what mirai init --refresh wrote, nothing else'));
  void from; void base;
}

// 54-54: a CI-config MR.
function ciMr({ root, env, repoId, base, head, touched, files, T, strict, findings, intoIntegration, target }) {
  if (!intoIntegration) findings.push(red('ci', `a CI MR into ${target.branch}, not ${T.integration}`, `target ${T.integration}`));
  if (files.length !== 1) return void findings.push(red('ci', `${files.length} CI records in one MR`, 'one setup, one record'));
  const lockBytes = blobAt(root, head, '.mirai/mirai.lock', env, { maxBytes: 8 * 1024 * 1024 });
  let lock = null;
  try {
    lock = lockBytes ? parseLock(lockBytes.toString('utf8')) : null;
  } catch {
    lock = null;
  }
  if (!lock) return void findings.push(red('lock', 'the CI MR\'s lock is missing or invalid', 'run mirai ci setup again'));
  const v = verifyCiRecord(blobAt(root, head, files[0], env, { maxBytes: 64 * 1024 }) ?? Buffer.alloc(0), { keys: strict, repoId });
  if (!v.ok) return void findings.push(red('ci', `the CI record doesn't verify (${v.reason})`, 'run mirai ci setup in your terminal: it signs the record with your key'));
  const digest = sha256(lockBytes);
  if (v.record.lock_sha256 !== digest || CI_FILE.exec(files[0])[1] !== digest.slice(0, 12)) findings.push(red('lock', 'the CI record names another lock than the MR has', 'run mirai ci setup again'));
  for (const [path, hash] of Object.entries(v.record.files)) {
    const b = blobAt(root, head, path, env, { maxBytes: 1024 * 1024 });
    if (!b || sha256(b) !== hash) findings.push(red('ci', `${path} isn't the file the CI record names`, 'run mirai ci setup again'));
  }
  // The lock changes only in the CI files' entries.
  const ciPath = (p) => CI_FILES.some((g) => matches(g, p));
  for (const [p, e] of lock.files) if (!ciPath(p) && JSON.stringify(T.lock.files.get(p) ?? null) !== JSON.stringify(e)) findings.push(red('lock', `the CI MR changes the lock's entry for ${p}`, 'run mirai ci setup again'));
  for (const p of T.lock.files.keys()) if (!ciPath(p) && !lock.files.has(p)) findings.push(red('lock', `the CI MR drops ${p} from the lock`, 'run mirai ci setup again'));
  // `[ci]` in the project config (54-19): only that table may change.
  const onlyCi = () => {
    try {
      const at = (rev) => {
        const v = parseToml((blobAt(root, rev, '.mirai/config.toml', env, { maxBytes: 1024 * 1024 }) ?? Buffer.alloc(0)).toString('utf8'));
        delete v.ci;
        return JSON.stringify(v);
      };
      return at(base) === at(head);
    } catch {
      return false;
    }
  };
  const allowed = (p) => p === '.mirai/mirai.lock' || p === files[0] || ciPath(p) || p === GITLAB_ROOT || (p === '.mirai/config.toml' && onlyCi()) || /^(renovate\.json5?|\.github\/renovate\.json5?|\.renovaterc(\.json)?|\.github\/dependabot\.ya?ml)$/.test(p);
  const other = touched.filter((p) => !allowed(p));
  if (other.length) findings.push(red('ci', `the CI MR also changes ${other.slice(0, 3).join(', ')}`, 'a CI MR holds what mirai ci setup wrote, nothing else'));
}

function frameworkMatches({ root, env, rev, lock, findings }) {
  const entries = (lsTree(root, rev, '.mirai/framework', env, { recursive: true }) ?? []).filter((e) => e.type === 'blob');
  const blobs = catBlobs(root, entries.map((e) => e.sha), env, { maxBytes: 4 * 1024 * 1024, maxTotal: 256 * 1024 * 1024 });
  const bad = [];
  for (const e of entries) {
    const want = lock.files.get(e.path);
    const b = blobs.get(e.sha);
    if (!want || want.mark !== 'framework' || !b || sha256(b) !== want.sha256 || !['100644', '100755'].includes(e.mode)) bad.push(e.path);
  }
  const have = new Set(entries.map((e) => e.path));
  for (const [p, e] of lock.files) if (e.mark === 'framework' && p.startsWith('.mirai/framework/') && !have.has(p)) bad.push(`${p} (missing)`);
  if (bad.length) findings.push(red('lock', `framework files don't match the lock (${bad.slice(0, 3).join(', ')}${bad.length > 3 ? `, ${bad.length - 3} more` : ''})`, 'run mirai init --refresh again; never edit .mirai/framework by hand'));
}

const newerThan = (a, b) => {
  const pa = String(a).split(/[.-]/).map(Number);
  const pb = String(b).split(/[.-]/).map(Number);
  for (let i = 0; i < 3; i++) if ((pa[i] ?? 0) !== (pb[i] ?? 0)) return (pa[i] ?? 0) > (pb[i] ?? 0);
  return false;
};

// 54-10, 54-11, 54-50: an epic MR.
function epicMr({ root, env, repoId, base, head, epic, branch, T, keys, strict, rules, config, findings, out, from }) {
  const proven = provenWith({ root, env, repoId, base, config, keys, rules });
  const chain = epicChain({ root, env, repoId, epic, branch, keys, ref: head, integration: base, events: [], proven });
  // The re-attest records (Q-5 A) account for their own commits.
  const reattests = reattestsAt({ root, env, repoId, epic, head, keys: strict });
  const foreign = chain.foreign.filter((f) => !reattests.commits.has(f.sha));
  for (const f of foreign) {
    const isMerge = (commitOf(root, `${f.sha}^2`, env) ?? null) !== null;
    findings.push(red('foreign', `${f.sha.slice(0, 12)}: ${f.why}`, isMerge
      ? `a merge MIRAI can't account for (an "Update branch" resolved by hand?): git push --force-with-lease=${branch}:${f.sha} origin ${f.sha}^1:refs/heads/${branch}, then mirai epic sync ${epic} (a conflicting sync: resolve it on ${branch} and run mirai epic sync ${epic} --accept)`
      : `take it off ${branch}; changes go through a ticket`, { commit: f.sha }));
  }
  // Each land: its second parent's proofs, with the strict keys (a `lost` key's signature fails, 54-50).
  const lands = [];
  for (const c of rangeCommits(root, `${base}..${head}`, env) ?? []) {
    if (c.parents.length !== 2) continue;
    const [a, b] = c.parents;
    const ticket = ticketOfLand(root, a, b, env);
    if (!ticket || proven(ticket, b) !== a) continue;
    lands.push({ merge: c.sha, ticket, head: b });
    out.tickets.push({ ticket, outcome: 'landed', merge: c.sha });
    const strictProven = provenWith({ root, env, repoId, base, config, keys: strict, rules });
    if (strictProven(ticket, b) === a) continue;
    const re = reattests.lands.get(c.sha);
    if (re && reattestOk({ root, env, repoId, re, ticket, landHead: b, base, config, keys, strict, rules, head })) continue;
    findings.push(red('lost-key', `${ticket}'s land ${c.sha.slice(0, 12)}: its proofs are signed by a key revoked as lost`, `re-check it: mirai epic reattest ${epic} (one gate run per affected ticket, your signed decision)`, { commit: c.sha, ticket }));
  }
  out.lands = lands;
  // 53-9's list: the protected paths the tickets changed, named for your review.
  const changed = changedNames(root, from, head, env) ?? [];
  out.protected = changed.filter((p) => rules.some((r) => (r.paths ?? []).some((g) => matches(g, p))));
  void T;
}

function ticketOfLand(root, from, head, env) {
  const first = (revList(root, `${from}..${head}`, env, { reverse: true, firstParent: true }) ?? [])[0];
  if (!first) return null;
  const names = changedNames(root, from, first, env) ?? [];
  const m = names.length === 1 ? /^\.mirai\/records\/([A-Za-z0-9][A-Za-z0-9._-]{0,63})\/(?:fix-[1-9][0-9]{0,3}\/)?branch\.json$/.exec(names[0]) : null;
  return m ? m[1] : null;
}

// The re-attest records on the epic branch at `head`: { lands: Map(merge sha → land entry + record path), commits: Set }.
export function reattestsAt({ root, env, repoId, epic, head, keys }) {
  const lands = new Map();
  const commits = new Set();
  const re = REATTEST_FILE(epic);
  for (const e of lsTree(root, head, `.mirai/records/${epic}/`, env) ?? []) {
    const m = re.exec(e.path);
    if (!m) continue;
    const v = verifyReattestRecord(blobAt(root, head, e.path, env, { maxBytes: 256 * 1024 }) ?? Buffer.alloc(0), { epic, keys, repoId });
    if (!v.ok) continue;
    for (const l of v.record.lands) lands.set(l.merge_sha, { ...l, n: Number(m[1]), recordPath: e.path });
  }
  // The commits that added re-attest files only (on top of the epic), accounted for by a record that verifies.
  if (lands.size) {
    for (const c of rangeCommits(root, head, env, { max: 2000 }) ?? []) {
      if (c.parents.length !== 1) continue;
      const names = changedNames(root, c.parents[0], c.sha, env) ?? [];
      if (names.length && names.every((n) => n.startsWith(`.mirai/records/${epic}/reattest-`))) commits.add(c.sha);
    }
  }
  return { lands, commits };
}

// A land re-attested (Q-5 A): the fresh gate proof at the epic head verifies with a key that isn't
// lost, is a gate pass for the land's code, and its trace is accepted; the record (your decision)
// names it. The review and QA proofs stand on that decision.
function reattestOk({ root, env, repoId, re, ticket, landHead, base, config, keys, strict, rules, head }) {
  if (re.ticket !== ticket || re.head !== landHead) return false;
  let p;
  try {
    p = checkProofs({ root, env, ticket, commit: landHead, integration: base, codePaths: config.gate?.code_paths, keys, repoId, rules, docsRoot: config.docs?.root });
  } catch {
    return false;
  }
  if (p.outcome !== 'pass' || p.hash !== re.code_hash) return false;
  if (!re.proof.startsWith(`.mirai/records/${re.recordPath.split('/')[2]}/reattest-${re.n}/`)) return false;
  const bytes = blobAt(root, head, re.proof, env, { maxBytes: 256 * 1024 });
  if (!bytes) return false;
  const r = readProof(bytes, { name: re.proof.split('/').pop(), ticket, keys: strict, repoId });
  return Boolean(r.ok && r.proof.kind === 'gate' && r.proof.code_hash === p.hash && traceAccepted(r.proof).ok);
}
