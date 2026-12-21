import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { knownFailures, readBaseline, baselinePath } from '../baseline/store.js';
import { buildRecordPath, checkJudgeable, testsAfter } from '../agent/build.js';
import { checksFault } from '../run/faults.js';
import { commitStep } from '../agent/commit.js';
import { reviewsOf } from '../agent/review.js';
import { parkTicket } from '../loop/park.js';
import { frameworkHash } from '../redteam/key.js';
import { RUNNING_VERSION } from '../install/lock.js';
import { loadRecordSigner } from '../sign/signer.js';
import { contentHash } from '../sign/sign.js';
import { ticketStart, verifyBranchAt } from '../store/branch-record.js';
import { readPrivateFile } from '../store/files.js';
import { isBinary } from '../review/diff.js';
import { blobAt, changedLines, commitOf, ignoredNames, lsTree, mergeBase, workTreeChanges } from '../store/git.js';
import { openStore } from '../store/home.js';
import { readRunLog, runIds } from '../store/run-log.js';
import { readTicketStatus } from '../store/tickets.js';
import { gateCheck } from '../tests/gate.js';
import { findAdapter, trustedAdapters } from '../tests/adapters.js';
import { combinedCoverage, gateChanges } from '../tests/diff-coverage.js';
import { findTarget, runTest } from '../tests/run.js';
import { protectionRules } from '../trust/protected.js';
import { snapshot, trustedConfig, trustedRegistry } from '../trust/snapshot.js';
import { codeHash, codePathsHide } from './hash.js';
import { PROOF_NAME, PROOF_SCHEMA, QA_CUTOFF, RECORDS_DIR, proofPath, proofText, requiredProofs, signProof } from './records.js';
import { qaPassOf, qaPath } from '../agent/qa-records.js';
import { qaApproval } from '../agent/qa.js';
import { readJournal } from '../store/journal.js';
import { fullName } from '../agent/names.js';
import { sendBack, traceAtGate } from '../trace/gate.js';
import { proofTrace } from '../trace/ticket.js';
import { recordAdrTests } from '../adr/evidence.js';
import { gateCases } from '../trace/ticket.js';

// `mirai gate record <ticket>` (unit 25a; D-16, AR3-15; Jet's decisions 2–7): at ship, MIRAI mints
// the ticket's proofs for its branch's HEAD, in one go:
//   1. your terminal only (decision 7: unattended it parks, `sign-proofs`); HEAD on the ticket's
//      branch, with its branch record (22); a clean tree;
//   2. the code hash at HEAD, from the merge-base with the integration branch (decision 4);
//   3. Rex's latest review passed and is complete, and its commit has the same code hash (a clean
//      rebase keeps it; any code change since → `review-stale`);
//   4. the merge-base's baseline, signed and complete for every level (decision 3);
//   5. every named check and test level run now, at HEAD, signed (decision 5), each judged against
//      that baseline with docs/test-baseline.md's rule;
//   6. the `review` and `gate` proofs written and committed on the branch (decision 6).
// Unit 26b: the test levels whose adapter has coverage run with it, and the gate proof carries
// the diff coverage from the merge-base to HEAD over every level (`diff_coverage`): a warning,
// never a reason to refuse (Milestone A).
// Unit 43 (Scope 4): after every check and level passed, `mirai trace <ticket>` runs on this gate's
// own results, before any proof is minted. A pass is written into both proofs (`trace`), signed with
// the rest; a fail mints nothing and sends the ticket back to Kai's fix loop with one must-fix per
// missing link (src/trace/gate.js), counted by the loop guard.
// The work tree and the ignored files must be what they were from step 1 to the signature (R3-M8).

const fail = (message, code, exitCode = EXIT.BLOCKED, hint) => Object.assign(new MiraiError(message, exitCode), { code, ...(hint ? { hint } : {}) });
const sha256 = (text) => createHash('sha256').update(text).digest('hex');

// What `git status --porcelain=v2 --ignored` would show, as a hash: changed, new and ignored files.
const treeState = (store) => sha256(JSON.stringify([workTreeChanges(store.checkout, store.gitEnv), ignoredNames(store.checkout, store.gitEnv)]));

// The launches' model, tier and verifier rung, from the run logs (newest first): { id: facts }.
function launchFacts(store, ids) {
  const want = new Set(ids.filter(Boolean));
  const out = {};
  for (const run of runIds(store).slice().reverse()) {
    if (Object.keys(out).length === want.size) break;
    let lines;
    try {
      ({ lines } = readRunLog(store, run));
    } catch {
      continue;
    }
    for (const l of lines) {
      if (l.event === 'agent_run' && want.has(l.launch_id) && !out[l.launch_id]) out[l.launch_id] = { model: l.model_used ?? l.model ?? null, tier: l.tier ?? null, rung: l.rung ?? null };
    }
  }
  return out;
}

// The rounds already used for `kind` in the ticket's folder at HEAD (any hash).
function usedRounds(store, ticket, kind, fixRound = null) {
  const entries = lsTree(store.checkout, 'HEAD', `${RECORDS_DIR}/${ticket}/${fixRound ? `${fixRound}/` : ''}`, store.gitEnv) ?? [];
  return entries.map((e) => PROOF_NAME.exec(e.path.split('/').pop())).filter((m) => m && m[1] === kind).map((m) => Number(m[2]));
}

// The build record's test-first facts for a proof (unit 23): null for a build from before it.
export function tddEvidence(last) {
  if (!last?.tdd) return null;
  const red = last.red ?? null;
  return {
    rows: last.tdd.rows ?? null,
    red: red ? { commit: red.commit ?? null, rounds: red.rounds ?? 0, rows: (red.rows ?? []).map((r) => ({ test: r.id, kind: r.kind, verdict: r.verdict, message: r.message ?? null })) } : null,
  };
}

// The Claude Code each step of the ticket ran on, for its evidence (unit 51n, F120: no per-ticket pin):
// from its agent_run lines in the run logs, [{ version, sha256, steps: [...] }], one entry per binary
// in the order first used, each step named once; null when no launch is on record. A log that can't
// be read is passed over.
export function claudeOf(store, ticket) {
  const out = [];
  // In the store-wide order (seq): run ids name the second only, so two runs started in one second
  // sort by their random part (F236).
  const all = [];
  for (const id of runIds(store)) {
    try {
      all.push(...readRunLog(store, id).lines);
    } catch {
      continue;
    }
  }
  all.sort((x, y) => x.seq - y.seq);
  {
    for (const l of all) {
      if (l.event !== 'agent_run' || l.item !== ticket || (l.claude_code === undefined && l.claude_sha256 === undefined)) continue;
      const version = l.claude_code ?? null;
      const sha256 = l.claude_sha256 ?? null;
      let entry = out.find((e) => (sha256 && e.sha256 ? e.sha256 === sha256 : e.version === version));
      if (!entry) {
        entry = { version, sha256, steps: [] };
        out.push(entry);
      }
      if (entry.sha256 === null && sha256) entry.sha256 = sha256;
      const step = typeof l.step === 'string' ? l.step : 'agent';
      if (!entry.steps.includes(step)) entry.steps.push(step);
    }
  }
  return out.length ? out : null;
}

// The Claude Code line of a ticket's evidence: "2.1.337 (plan), 2.1.339 (build, review, fix)", or one
// version alone; an older proof's object form ({ version, sha256 }, 18h's pin) reads as its version.
export function claudeLine(c) {
  if (!c) return null;
  if (!Array.isArray(c)) return typeof c === 'object' ? String(c.version ?? 'unknown version') : null;
  if (c.length === 1) return String(c[0].version ?? 'unknown version');
  return c.map((e) => `${e.version ?? 'unknown version'} (${e.steps.join(', ')})`).join(', ');
}

// Unit 51: `qaCutoff` is for the tests only (QA_CUTOFF, src/proofs/records.js, is the one in force).
export async function recordProofs({ cwd, env, ticket, unattended = false, run = runTest, signal = null, onCheck = null, now = () => new Date(), qaCutoff = QA_CUTOFF }) {
  const store = openStore({ cwd, env });
  const status = readTicketStatus(store, ticket)?.status ?? null;
  if (!status) throw fail(`${ticket} has no status in MIRAI`, 'unknown-ticket', EXIT.USAGE);
  if (status.state !== 'in-review') throw fail(`${ticket} is ${status.state}, not in-review: its proofs are minted after ${fullName('mirai-reviewer')}'s review passes`, 'not-reviewed', EXIT.BLOCKED, `mirai review ${ticket}`);
  // Decision 7: signed from your terminal only until row 29b's machine key.
  if (unattended) {
    parkTicket(store, ticket, { reason: 'sign-proofs' });
    return { ticket, outcome: 'parked', why: 'proofs are signed from your terminal only' };
  }
  let last;
  try {
    last = JSON.parse(readFileSync(buildRecordPath(store, ticket), 'utf8'));
  } catch {
    last = null;
  }
  const branch = last?.branch;
  if (typeof branch !== 'string') throw fail(`${ticket} has no branch MIRAI built`, 'no-branch', EXIT.BLOCKED, `mirai build ${ticket}`);
  let gate;
  try {
    gate = gateCheck(store.checkout, branch, store.gitEnv);
  } catch (err) {
    throw fail(err.message, err.code === 'gate-branch' ? 'wrong-branch' : 'dirty', EXIT.BLOCKED, err.hint);
  }
  const head = gate.head;
  const before = treeState(store);
  // Unit 29b: a record: the machine key once it's set up, else your key.
  const signer = loadRecordSigner(env, store);
  const { keys } = signer;
  const mine = verifyBranchAt({ root: store.checkout, env: store.gitEnv, branch, keys, repoId: store.repoId });
  if (!mine.ok || mine.record.ticket !== ticket) throw fail(`${branch} isn't ${ticket}'s MIRAI branch: ${mine.ok ? `its record is for ${mine.record.ticket}` : mine.reason}`, 'wrong-branch');

  const trust = snapshot({ cwd, env, now });
  const config = trustedConfig(trust);
  const codePaths = config.gate?.code_paths;
  const hidden = codePathsHide(codePaths, protectionRules(trustedRegistry(trust), config).rules, config.docs?.root);
  if (hidden.length) throw fail(`gate.code_paths leaves protected paths out of the proof hash (${hidden.slice(0, 3).map((h) => h.path).join(', ')})`, 'code-paths-hide', EXIT.CONFIG, 'only .mirai/** and the docs root may be excluded: fix [gate] code_paths on the integration branch');
  // Unit 53 (53-12): the ticket's own changes start at its record's parent (the epic tip).
  const start = ticketStart({ root: store.checkout, env: store.gitEnv, ticket, head, keys, repoId: store.repoId, integration: trust.baseSha });
  const base = start.base;
  if (!base) throw fail(`${branch} shares no history with ${store.branch}`, 'no-base');
  const code = codeHash({ root: store.checkout, env: store.gitEnv, base, head, codePaths });
  if (!code.files.length) throw fail(`${branch} changes nothing in the code paths since ${store.branch}`, 'nothing-to-prove');

  // 3. The review: the latest is a complete pass, for the same code.
  const reviews = reviewsOf(store, ticket);
  const review = reviews.at(-1) ?? null;
  if (!review || review.record.outcome !== 'pass' || review.record.complete !== true) {
    throw fail(`${ticket}'s latest review ${review ? `(${review.n}) is ${review.record.incomplete ? 'incomplete' : review.record.outcome}` : 'is missing'}: a proof needs ${fullName('mirai-reviewer')}'s pass`, 'no-review', EXIT.BLOCKED, `mirai review ${ticket}`);
  }
  const reviewed = commitOf(store.checkout, review.record.commit, store.gitEnv);
  const reviewBase = reviewed ? ticketStart({ root: store.checkout, env: store.gitEnv, ticket, head: reviewed, keys, repoId: store.repoId, integration: trust.baseSha }).base : null;
  const reviewedHash = reviewBase ? codeHash({ root: store.checkout, env: store.gitEnv, base: reviewBase, head: reviewed, codePaths }).hash : null;
  if (reviewedHash !== code.hash) throw fail(`the code changed since ${fullName('mirai-reviewer')} reviewed it (review ${review.n} at ${String(review.record.commit).slice(0, 12)})`, 'review-stale', EXIT.BLOCKED, `mirai review ${ticket}`);

  // 3b. Unit 51 (Decisions 3, 4): QA's pass of the reviewed code, for the `qa` proof: the latest QA run
  // passed (a FAIL whose findings you all accepted counts, 50's note 11) exactly the reviewed commit,
  // and with the `qa` gate human, your approval line names it. A branch created on or after
  // QA_CUTOFF needs it; one before gets the qa proof only when there is such a pass.
  const qa = qaPassOf(store, ticket, head);
  let qaOk = Boolean(qa && qa.commit === review.record.commit);
  let qaWhy = qa ? (qaOk ? null : `QA passed ${String(qa.commit).slice(0, 12)}, not the reviewed ${String(review.record.commit).slice(0, 12)}`) : 'no QA pass of the reviewed code';
  if (qaOk && (config.gates?.qa ?? 'auto') === 'human') {
    const a = qaApproval(readJournal(store, { keys }).events, store, ticket, { n: qa.n });
    if (!a || a.decision === 'rejected') {
      qaOk = false;
      qaWhy = a ? 'you rejected its QA pass' : 'its QA pass waits for your approval (mirai approve <ticket> --qa)';
    }
  }
  const needsQa = requiredProofs(mine.record.created_at, qaCutoff, now).includes('qa');
  if (needsQa && !qaOk) throw fail(`${ticket}'s qa proof can't be minted: ${qaWhy}`, 'no-qa', EXIT.BLOCKED, `QA checks the reviewed code first: mirai run ${ticket}`);

  // 4. The merge-base's baseline (decision 3). Unit 53 (53-12, found in rehearsal R2a): on an epic
  // branch the ticket's base is its parent (an epic tip, which has no baseline of its own); the
  // baseline stays the integration commit under it.
  const bBase = baselineBase({ root: store.checkout, env: store.gitEnv, start, integration: trust.baseSha });
  try {
    checkJudgeable({ store, config, keys, base: bBase, branch: store.branch, integration: trust.baseSha });
  } catch (err) {
    throw fail(err.message, 'no-baseline', EXIT.BLOCKED, err.hint);
  }
  const baseline = readBaseline(store, bBase, { keys });
  const baselineDigest = contentHash(readPrivateFile(baselinePath(store, bBase), { maxBytes: 64 * 1024 * 1024 }));

  // 5. Every check and level, now, signed (decision 5).
  const results = new Map();
  // Unit 26b: the levels whose adapter has coverage run with it, as the baseline's do.
  const adapters = trustedAdapters(trust);
  const levelNames = new Set((config.testing?.levels ?? []).map((l) => l.name));
  const measures = (name) => {
    if (!levelNames.has(name)) return false;
    const target = findTarget(config, name);
    return Boolean(target.adapter && findAdapter(adapters, target.adapter)?.coverage);
  };
  const signedRun = async (o) => {
    const r = await run({ ...o, ...(measures(o.name) ? { coverage: true } : {}), by: 'you', gate: { branch, head, signer } });
    results.set(o.name, r);
    return r;
  };
  const tests = await testsAfter({ cwd, env, store, trust, config, keys, base: bBase, run: signedRun, signal, onCheck });
  if (treeState(store) !== before || commitOf(store.checkout, 'HEAD', store.gitEnv) !== head) throw fail('the work tree changed while the gate ran', 'dirty', EXIT.BLOCKED, 'look for a process still working in the project, then run it again');
  if (tests.verdict === 'fail') return { ticket, outcome: 'gate-failed', why: tests.runs.filter((x) => x.verdict === 'fail').map((x) => `${x.name}: ${x.why}${x.fresh?.length ? ` (${x.fresh.slice(0, 5).join(', ')})` : ''}`).join('; '), tests, hash: code.hash };
  // Unit 52 (52-8): can't tell only because a test run hit an environment fault: said, so the run
  // tries the proofs again after its wait and recheck.
  const cut = checksFault(tests);
  if (tests.verdict !== 'pass') return { ticket, outcome: 'cant-tell', ...(cut ? { fault: cut } : {}), why: [tests.why, ...tests.runs.filter((x) => x.verdict === 'unknown').map((x) => `${x.name}: ${x.why}`)].filter(Boolean).join('; '), tests, hash: code.hash };

  // Unit 43 (Scope 4): trace, on this run's signed results only (never the work tree).
  const traced = traceAtGate({ store, trust, config, keys, ticket, results: tests.runs.filter((x) => results.has(x.name)).map((x) => ({ ...results.get(x.name), level: x.name })) });
  if (traced.result !== 'pass') {
    if (traced.result === 'n/a') throw fail(`${ticket}: ${traced.why}`, 'no-code-scope', EXIT.BLOCKED);
    const back = sendBack({ store, ticket, traced, head, config, now });
    return { ticket, outcome: back.next === 'park' ? 'parked' : 'trace-failed', why: back.why, trace: traced, next: back.next, tests, hash: code.hash };
  }

  // Unit 61 (Scope 4): the tests that name an ADR, for trace's Confirmation links.
  try {
    recordAdrTests(store, ticket, head, gateCases(tests.runs.filter((x) => results.has(x.name)).map((x) => ({ ...results.get(x.name), level: x.name }))).cases);
  } catch {
    // trace shows the Confirmation as not yet seen; the gate itself passed
  }

  // Unit 26b: diff coverage over every level, from the merge-base (decisions 1–4).
  const diffCoverage = diffCoverageOf({ store, config, baseline, results, measures, base, head, codePaths });

  // 6. The proofs.
  const common = { schema: PROOF_SCHEMA, ticket, code_hash: code.hash, base_sha: base, head_sha: head, trust_root_hash: trust.manifestSha256, framework_version: RUNNING_VERSION, framework_hash: frameworkHash(trust, { all: true }), trace: proofTrace(traced), outcome: 'pass', minted_at: now().toISOString() };
  const passes = review.record.passes ?? {};
  const launchIds = [...Object.values(passes).map((p) => p?.launch), review.record.check?.launch].filter(Boolean);
  const facts = launchFacts(store, launchIds);
  const reviewProof = {
    ...common,
    kind: 'review',
    round: review.record.round ?? review.n,
    review: { n: review.n, commit: review.record.commit, code_hash: reviewedHash, risk: review.record.risk, depth: review.record.depth ?? 'normal' },
    passes: Object.fromEntries(Object.entries(passes).map(([name, p]) => [name, { state: p?.state ?? null, launch: p?.launch ?? null }])),
    ...(review.record.check ? { check: { state: review.record.check.state ?? null, launch: review.record.check.launch ?? null } } : {}),
    launches: launchIds.map((id) => ({ id, ...(facts[id] ?? { model: null, tier: null, rung: null }) })),
  };
  const gateProof = {
    ...common,
    kind: 'gate',
    round: Math.max(0, ...usedRounds(store, ticket, 'gate', start.round)) + 1,
    levels: tests.runs.map((x) => {
      const r = results.get(x.name);
      const { dir: _dir, ...stored } = r ?? {};
      return {
        name: x.name,
        outcome: x.outcome,
        verdict: x.verdict,
        tests: x.tests ?? null,
        result_id: r?.id ?? null,
        result_digest: r ? contentHash(Buffer.from(`${JSON.stringify(stored, null, 2)}\n`)) : null,
        ...(x.outcome === 'fail' ? { known: (knownFailures(baseline, x.name) ?? []).map(({ id, scope, kind }) => ({ id: id ?? null, scope, kind: kind ?? null })) } : {}),
      };
    }),
    baseline: {
      sha: bBase,
      digest: baselineDigest,
      known_failures: Object.fromEntries(tests.runs.map((x) => [x.name, (knownFailures(baseline, x.name) ?? []).map(({ id, scope, kind }) => ({ id: id ?? null, scope, kind: kind ?? null }))])),
    },
    diff_coverage: diffCoverage,
    // Unit 23: test-first, as MIRAI saw it: the plan's rows by kind, and the red check's evidence
    // (each row's verdict and assertion message, the red commit) when the build had one.
    tdd: tddEvidence(last),
    // Unit 51n (F120): the Claude Code of each step, [{ version, sha256, steps }] (18h's proofs: one
    // object, its pin), or null for a ticket from before.
    claude_code: claudeOf(store, ticket),
  };
  // Unit 51 (Scope 7): the qa proof: the QA run (its number, commit and record's hash), the criteria by
  // result, and Ivy's launches with their model and tier.
  let qaProof = null;
  if (qaOk) {
    const q = JSON.parse(readFileSync(qaPath(store, ticket, qa.n), 'utf8'));
    const acs = q.verdict?.acs ?? [];
    const by = (r) => acs.filter((a) => a.result === r).map((a) => a.ac);
    const qaLaunches = [q.launch].filter(Boolean);
    const qf = launchFacts(store, qaLaunches);
    qaProof = {
      ...common,
      kind: 'qa',
      round: qa.n,
      qa: { n: qa.n, commit: qa.commit, record_sha256: contentHash(readFileSync(qaPath(store, ticket, qa.n))), outcome: q.outcome, ...(Array.isArray(q.accepted) && q.accepted.length ? { accepted: q.accepted } : {}), app: q.app !== false },
      criteria: { pass: by('pass'), fail: by('fail'), inconclusive: by('inconclusive') },
      launches: qaLaunches.map((id) => ({ id, ...(qf[id] ?? { model: null, tier: null, rung: null }) })),
    };
  }
  const written = [];
  const files = [];
  for (const proof of [reviewProof, gateProof, ...(qaProof ? [qaProof] : [])]) {
    const path = proofPath(ticket, { kind: proof.kind, round: proof.round, codeHash: proof.code_hash }, start.round);
    // Immutable: a review proof for this round and hash already there is kept as it is.
    if ((lsTree(store.checkout, 'HEAD', path, store.gitEnv) ?? []).some((e) => e.path === path)) continue;
    const signed = signProof(proof, signer, { repoId: store.repoId, now });
    files.push({ path, text: proofText(signed) });
    written.push(path);
  }
  // Written only now, into a tree that is still what it was, then committed alone (decision 6).
  if (treeState(store) !== before || commitOf(store.checkout, 'HEAD', store.gitEnv) !== head) throw fail('the work tree changed before the proofs were written', 'dirty', EXIT.BLOCKED, 'look for a process still working in the project, then run it again');
  for (const f of files) writeProofFile(store.checkout, f);
  const sha = commitStep({
    store, env, config, ticket, what: 'proofs',
    body: `Review ${review.n}${qaProof ? `, QA run ${qaProof.round}` : ''} and gate attempt ${gateProof.round} for code ${code.hash.slice(7, 19)}.`,
    before: () => {
      const changes = workTreeChanges(store.checkout, store.gitEnv);
      const expected = new Set(written.map((p) => `? ${p}`));
      if (changes.length !== expected.size || changes.some((c) => !expected.has(c))) throw fail('something besides the proofs changed in the work tree', 'dirty', EXIT.BLOCKED, 'look for a process still working in the project; nothing was committed');
    },
  });
  return { ticket, outcome: 'recorded', hash: code.hash, files: code.files, commit: sha, written, review: review.n, gate: gateProof.round, ...(qaProof ? { qa: qaProof.round } : {}), tests, base, diffCoverage, trace: traced };
}

// The gate proof's `diff_coverage` (unit 26b). Each test level: its coverage from this run (null
// when it gave none), and its scope: the integration branch's `coverage_paths`, or else the files
// its baseline measured. A level whose adapter has no coverage measures nothing; a
// `coverage_paths` on it is named in `ignored`.
export function diffCoverageOf({ store, config, baseline, results, measures, base, head, codePaths }) {
  const levels = [];
  const facts = {};
  const ignored = [];
  for (const l of config.testing?.levels ?? []) {
    if (!measures(l.name)) {
      if (l.coverage_paths) ignored.push(l.name);
      continue;
    }
    const r = results.get(l.name);
    let coverage = null;
    if (r?.coverage?.state === 'ok' && r.dir) {
      try {
        coverage = JSON.parse(readFileSync(join(r.dir, 'coverage.json'), 'utf8'));
      } catch {
        coverage = null;
      }
    }
    const measured = baseline?.levels?.[l.name]?.measured ?? null;
    const scope = l.coverage_paths ? { kind: 'coverage_paths', paths: l.coverage_paths } : measured ? { kind: 'baseline', files: measured.files } : null;
    levels.push({ name: l.name, coverage, scope });
    facts[l.name] = {
      coverage: coverage ? 'ok' : (r?.coverage?.state ?? 'none'),
      coverage_sha256: r?.coverage?.sha256 ?? null,
      scope: scope?.kind ?? null,
      ...(scope?.kind === 'coverage_paths' ? { coverage_paths: l.coverage_paths } : {}),
      measured_sha256: measured?.sha256 ?? null,
    };
  }
  const changes = gateChanges({ root: store.checkout, env: store.gitEnv, base, head, changedLines, blobAt, isBinary });
  const c = combinedCoverage(changes, levels, { codePaths });
  return { base_sha: base, head_sha: head, renames: 'exact', ...c, levels: facts, ...(ignored.length ? { ignored } : {}) };
}

// A proof file in the checkout: its folder made, the file created new (never overwritten).
function writeProofFile(checkout, { path, text }) {
  const abs = join(checkout, path);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, text, { flag: 'wx', mode: 0o644 });
}

// Unit 53 (53-12): the commit whose baseline judges a ticket: its base when it starts from the
// integration branch; for a ticket started on an epic tip (its record names a parent), the newest
// integration commit under that parent (main as the epic last synced it).
export function baselineBase({ root, env, start, integration }) {
  if (!start?.parent) return start.base;
  return mergeBase(root, integration, start.base, env) ?? start.base;
}
