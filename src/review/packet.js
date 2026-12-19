import { autoApprovalOf, autoApprovalWords } from '../run/autonomy.js';
import { countWords, F104_WORDS, noRedRow } from '../agent/always-wait.js';
import { readFileSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

import { buildRecordPath } from '../agent/build.js';
import { planPath } from '../agent/plan.js';
import { readUnlocks } from '../agent/unlock.js';
import { testReplacedWords, testsReplacedOf } from '../agent/replace-tests.js';
import { reviewsOf } from '../agent/review.js';
import { readBaseline } from '../baseline/store.js';
import { e2eCommitted, E2E_FILE, filesAgainstPlan } from './code-map.js';
import { e2ePathsOf } from '../config/e2e.js';
import { codeFiles } from '../proofs/hash.js';
import { claudeLine, claudeOf, tddEvidence } from '../proofs/record.js';
import { notTestedOf } from '../ship/describe.js';
import { declaredChanges } from '../agent/plan.js';
import { checkProofs } from '../proofs/check.js';
import { localVerify } from '../ci/gate.js';
import { hostFor } from '../ship/host.js';
import { hostWords, wordsFor, wordsOfHost } from '../ship/words.js';
import { fullName } from '../agent/names.js';
import { REVIEW_AGENT } from '../agent/run.js';
import { branchKeys } from '../sign/keys.js';
import { commitOf, isAncestor, mergeBase, remotes, reviewPatch } from '../store/git.js';
import { readPrivateFile } from '../store/files.js';
import { openStore } from '../store/home.js';
import { readJournal, ticketFacts } from '../store/journal.js';
import { findingFingerprint, isNeverBlocking } from '../findings/findings.js';
import { readRunLog, runIds } from '../store/run-log.js';
import { plain } from '../status/text.js';
import { unreadLine } from './whole-change.js';
import { protectionRules } from '../trust/protected.js';
import { snapshot, trustedConfig, trustedRegistry } from '../trust/snapshot.js';

// `mirai review-mr <ticket>` (unit 29d; D-34's update, 2026-11-14): one ticket's MR on one screen,
// so you can decide without the host's page: the files against the plan's Code map, the tests
// against the baseline, Rex's review and how deep it went, the proofs at the MR's head, the host's
// CI and whether it can merge, the diff. Reads only (the host is asked, nothing is written).

const readJson = (path) => {
  try {
    return JSON.parse(readFileSync(path, 'utf8'));
  } catch {
    return null;
  }
};

// The plan's Code map: moved to ./code-map.js (unit 56, 56-36), kept here for its importers.
export { codeMap } from './code-map.js';

// What a launch did, from its run-log line and, while kept (the last 50), its stream: the model,
// minutes, tool counts and the files it read (paths only, never their contents).
export function launchDepth(store, launchId) {
  let line = null;
  for (const id of [...runIds(store)].reverse()) {
    try {
      line = readRunLog(store, id).lines.find((l) => l.event === 'agent_run' && l.launch_id === launchId) ?? null;
    } catch {
      line = null;
    }
    if (line) break;
  }
  const read = [];
  let searches = 0;
  const text = readPrivateFile(join(store.dir, 'agent-runs', `${launchId}.jsonl`), { optional: true, maxBytes: 32 * 1024 * 1024 });
  if (text !== null) {
    for (const raw of String(text).split('\n')) {
      let e;
      try {
        e = JSON.parse(raw);
      } catch {
        continue;
      }
      if (e?.type !== 'assistant') continue;
      for (const c of e.message?.content ?? []) {
        if (c?.type !== 'tool_use') continue;
        if (c.name === 'Read' && typeof c.input?.file_path === 'string') {
          const p = c.input.file_path;
          const inRepo = relative(store.checkout, p);
          const name = !inRepo.startsWith('..') && !inRepo.startsWith(sep) ? inRepo : /\/input\/(?:files\/)?(.+)$/.exec(p)?.[1] ? `input: ${/\/input\/(?:files\/)?(.+)$/.exec(p)[1]}` : 'a file outside the project';
          if (!read.includes(name)) read.push(name);
        }
        if (c.name === 'Grep' || c.name === 'Glob') searches++;
      }
    }
  }
  return {
    ...(line ? { model: line.model_used ?? line.model ?? null, minutes: line.minutes ?? null, turns: line.turns ?? null, tools: line.tool_calls ?? [] } : {}),
    kept: text !== null,
    read,
    searches,
  };
}

// The packet's data. `host` (optional): the host object, else hostFor. `withHost: false` skips it.
export function packetData({ cwd, env, ticket, host = null, hostOf = hostFor, withHost = true }) {
  const store = openStore({ cwd, env });
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const trust = snapshot({ cwd, env });
  const config = trustedConfig(trust);
  const codePaths = config.gate?.code_paths ?? ['**'];
  const { events } = readJournal(store, { keys });
  const facts = ticketFacts(events, ticket);
  const build = readJson(buildRecordPath(store, ticket));
  const branch = build?.branch ?? null;
  const planText = (() => {
    try {
      return readFileSync(planPath(store, ticket), 'utf8');
    } catch {
      return null;
    }
  })();
  const out = { ticket, branch, mr: facts.mr === 'none' ? null : { state: facts.mr, number: facts.number ?? null, url: facts.url ?? null }, pushed: facts.lastPush ?? facts.head ?? null };

  // The host: the MR's state, head, CI and whether it can merge.
  let live = null;
  let hostError = null;
  // The host's word (unit 38b): from the host when it was asked, else from the config and remote.
  let words = wordsFor({ config, remoteUrl: remotes(store.checkout, store.gitEnv).get('origin') ?? null });
  if (withHost && out.mr?.number) {
    try {
      const h = host ?? hostOf({ config, remoteUrl: remotes(store.checkout, store.gitEnv).get('origin') ?? null, store, env, root: store.checkout });
      words = wordsOfHost(h);
      h.checkAuth();
      live = h.mrState(out.mr.number);
    } catch (err) {
      hostError = String(err.message ?? err).slice(0, 300);
    }
  }
  out.host = live ? { state: live.state, head: live.head, mergeable: live.mergeable, why: live.why ?? null, ci: live.ci } : null;
  if (hostError) out.host_error = hostError;
  const head = live?.head ?? out.pushed;
  out.head = head;
  out.head_is_mirais = Boolean(head && out.pushed && head === out.pushed);
  // Unit 54 (54-27): mirai-verify on the host and here, on the head, from the integration commit.
  out.verify = null;
  if (live && head && commitOf(store.checkout, head, store.gitEnv)) {
    try {
      const integration = config.git?.integration_branch ?? store.branch;
      const l = localVerify({ root: store.checkout, env: store.gitEnv, repoId: store.repoId, base: trust.baseSha, target: { branch: integration, sha: trust.baseSha }, head, headBranch: branch });
      out.verify = { host: live.verify?.state ?? 'none', host_rule: live.verify?.rule ?? null, local: l.ok ? 'green' : 'red', finding: l.findings[0] ? `${l.findings[0].rule}: ${l.findings[0].why}` : null };
    } catch (err) {
      out.verify = { host: live.verify?.state ?? 'none', host_rule: live.verify?.rule ?? null, local: 'error', finding: String(err.message ?? err).slice(0, 200) };
    }
  }

  // The files against the Code map, and the diff's size.
  out.files = [];
  out.diff = null;
  if (head && commitOf(store.checkout, head, store.gitEnv)) {
    // Merged, main holds the code: then the base its build started from.
    const mb = mergeBase(store.checkout, head, trust.baseSha, store.gitEnv);
    const base = (mb && mb !== head ? mb : null) ?? build?.base ?? null;
    if (base) {
      // Unit 56 (56-36, 56-37): one function for this flag and the MR's "Beyond the plan"; Ivy's
      // e2e files on a ticket with an e2e row are hers, not outside the plan.
      out.files = filesAgainstPlan({ files: codeFiles(store.checkout, base, head, codePaths, store.gitEnv), planText, e2ePaths: e2ePathsOf(config), e2eFiles: e2eCommitted(store, ticket, head) });
      // The diff over the code files only (MIRAI's records and docs left out, as in Files).
      const code = new Set(out.files.map((f) => f.path));
      const patch = reviewPatch(store.checkout, base, head, store.gitEnv).toString('utf8').split(/(?=^diff --git )/m)
        .filter((sec) => { const m = /^diff --git a\/(.+?) b\//.exec(sec); return m && code.has(m[1]); }).join('');
      let add = 0;
      let del = 0;
      for (const l of patch.split('\n')) {
        if (l.startsWith('+') && !l.startsWith('+++')) add++;
        if (l.startsWith('-') && !l.startsWith('---')) del++;
      }
      out.diff = { base, add, del, files: (patch.match(/^diff --git /gm) ?? []).length, patch };
    }
    // The proofs, as the push check and CI check them.
    // A merged head is on main already: its proofs did their job (checked at the push).
    const p = d_merged(live, facts) ? { outcome: 'merged' } : checkProofs({ root: store.checkout, env: store.gitEnv, ticket, commit: head, integration: trust.baseSha, codePaths, keys, repoId: store.repoId, rules: protectionRules(trustedRegistry(trust), config).rules, docsRoot: config.docs?.root });
    // Unit 51: which proofs are missing (qa among them, for a branch after QA_CUTOFF).
    out.proofs = { outcome: p.outcome, ...(p.why ? { why: String(p.why).slice(0, 200) } : {}), ...(p.missing?.includes('qa') ? { missing: [...p.missing] } : {}) };
  } else out.proofs = { outcome: head ? 'not-in-clone' : 'no-head' };

  // The tests, against the baseline.
  out.tests = (build?.tests?.runs ?? []).map((t) => ({ name: t.name, verdict: t.verdict }));
  // Unit 23: test-first as MIRAI saw it, and the existing tests the plan declared it changes.
  out.tdd = tddEvidence(build);
  // Unit 51f: tests locked by the red check that a fix round changed.
  out.test_unlocks = readUnlocks(store, ticket);
  // Unit 56c (56c-5, F171): locked red tests MIRAI's re-plan replaced.
  out.tests_replaced = testsReplacedOf(store, ticket);
  // Unit 51n (F120): the Claude Code each step ran on.
  out.claude_code = claudeOf(store, ticket);
  try {
    out.test_changes = declaredChanges(readFileSync(planPath(store, ticket), 'utf8')).filter((r) => r.kind === 'test-change').map((r) => ({ path: r.item, why: r.why }));
  } catch {
    out.test_changes = [];
  }
  // Unit 51n (F119, G2): each AC the plan leaves without a test, with its reason (design/01: "the
  // reviewer sees that reason"); the merge shows what the plan gate showed.
  try {
    out.not_tested = notTestedOf(readFileSync(planPath(store, ticket), 'utf8'));
  } catch {
    out.not_tested = [];
  }
  let known = [];
  try {
    const b = build?.base ? readBaseline(store, build.base, { keys }) : null;
    for (const [level, v] of Object.entries(b?.levels ?? {})) for (const k of v.known_failures ?? []) known.push({ level, id: k.id, state: k.state });
  } catch {
    known = [];
  }
  out.known_failures = known;

  // Rex's last review of this head (or the last one), and how deep it went.
  const reviews = reviewsOf(store, ticket);
  const last = reviews.at(-1)?.record ?? null;
  const n = reviews.at(-1)?.n ?? null;
  // Unit 48: your marks on this review's unnecessary and test-scope findings, from the journal.
  const marks = new Map(events.filter((e) => e.type === 'finding_mark' && e.ticket === ticket && e.review === n).map((e) => [e.finding, e]));
  out.review = last ? {
    n, round: last.round ?? n, outcome: last.outcome ?? null, commit: last.commit ?? null,
    blocking: (last.findings ?? []).filter((f) => f.severity === 'blocking').length,
    // Unit 48: each follow-up as a structured finding (it was only its claim): a follow-up is a
    // finding's id (or an object).
    followups: (last.followups ?? []).map((f) => {
      const id = typeof f === 'string' ? f : f.id;
      const x = { ...((last.findings ?? []).find((y) => y.id === id) ?? {}), ...(typeof f === 'object' ? f : {}) };
      const claim = String(x.claim ?? id ?? '').slice(0, 200);
      if (!claim) return null;
      const mark = marks.get(id);
      return {
        id: String(id), fingerprint: x.fingerprint ?? (x.claim ? findingFingerprint(x) : null), category: x.category ?? null,
        ...(isNeverBlocking(x.category) ? { kind: x.kind ?? null } : {}),
        file: typeof x.file === 'string' ? x.file : null, line: Number.isInteger(x.line) ? x.line : null, claim,
        ...(mark ? { mark: mark.mark, sent_back: mark.sent_back } : {}),
      };
    }).filter(Boolean),
    depth: last.launch ? launchDepth(store, last.launch) : null,
    // Unit 55 (55-29, 55-31): the changed files not given whole, and the ones Rex didn't read.
    unread: Array.isArray(last.unread) ? last.unread : null,
    not_given: Array.isArray(last.not_given) ? last.not_given.map((x) => x?.path).filter((x) => typeof x === 'string') : [],
    related_tests: Array.isArray(last.related_tests) ? last.related_tests.length : 0,
  } : null;
  // Code changed after the review? The proofs commit after it changes no code.
  if (out.review?.commit && head && out.review.commit !== head && commitOf(store.checkout, out.review.commit, store.gitEnv) && commitOf(store.checkout, head, store.gitEnv)) {
    out.review.code_after = isAncestor(store.checkout, out.review.commit, head, store.gitEnv) ? codeFiles(store.checkout, out.review.commit, head, codePaths, store.gitEnv) : null;
  }
  // Unit 55 (55-21): an automatic plan approval; (55-20, F104) a plan with no red row.
  const auto = autoApprovalOf(events, ticket);
  out.auto_approvals = auto ? [{ ticket, words: autoApprovalWords(auto) }] : [];
  const f104 = planText ? noRedRow(planText) : null;
  out.no_red = f104 ? { words: F104_WORDS, counts: countWords(f104.counts) } : null;
  // Not part of the JSON: the text's words.
  Object.defineProperty(out, 'words', { value: words, enumerable: false });
  return out;
}

// One unnecessary or test-scope finding on one line: its id, kind, file and line, claim, your mark.
export const scopedLine = (f) => `${plain(f.id)} ${plain(f.kind ?? 'no kind')}  ${f.file ? `${plain(f.file)}${f.line ? `:${f.line}` : ''}` : 'no file'}  ${plain(f.claim)}${f.mark ? `  [you: ${f.mark}${f.sent_back ? ', sent back' : ''}]` : ''}`;

const d_merged = (live, facts) => (live?.state ?? facts.mr) === 'merged';
const word = (n, one, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

// The packet as text. `diff`: the whole diff after it.
export function packetText(d, { diff = false, words = d.words ?? hostWords(null) } = {}) {
  const out = [];
  const mr = d.mr ? `${words.short} ${d.mr.number ? `${words.ref(d.mr.number)} ` : ''}${d.host?.state ?? d.mr.state}` : `no ${words.short} yet`;
  const proofs = d.proofs.outcome === 'pass' ? `proofs valid at its head ${d.head?.slice(0, 7)}` : d.proofs.outcome === 'merged' ? `merged at ${d.head?.slice(0, 7)}` : `proofs ${d.proofs.outcome}${d.proofs.why ? ` (${plain(d.proofs.why)})` : ''}${d.proofs.missing?.includes('qa') ? `: no ${d.proofs.missing.join(' or ')} proof (QA: mirai run ${d.ticket ?? '<ticket>'})` : ''}`;
  const ci = d.host ? `CI: ${d.host.ci.state === 'none' ? 'none (local-only)' : d.host.ci.state}${d.host.ci.checks?.length && d.host.ci.state !== 'passed' ? ` (${d.host.ci.checks.filter((c) => c.state !== 'passed').map((c) => plain(c.name)).join(', ')})` : ''}` : `CI: unknown${d.host_error ? ` (${plain(d.host_error)})` : ''}`;
  out.push(`${d.ticket} · ${mr} · ${proofs} · ${ci}`);
  if (d.mr?.url) out.push(`  ${plain(d.mr.url)}`);
  if (d.verify) {
    const h = d.verify.host === 'none' ? 'not set up (your local result decides)' : d.verify.host === 'red' ? `red: ${plain(d.verify.host_rule ?? 'a finding')}` : d.verify.host === 'host-error' ? 'couldn\'t run on the host (your local result decides)' : d.verify.host;
    out.push(`  mirai-verify: ${h} · here: ${d.verify.local}${d.verify.finding ? `: ${plain(d.verify.finding)}` : ''}`);
  }
  // Unit 57 (57-57, F193): the line names both ways on.
  if (d.host && !d.head_is_mirais) out.push(`  the ${words.long}'s head ${d.head?.slice(0, 7)} isn't what MIRAI pushed (${d.pushed?.slice(0, 7) ?? 'nothing'}): someone pushed after MIRAI. Two ways on: merge it on the host as an edited ticket (your next MIRAI command asks why), or mirai send-back ${d.ticket ?? '<ticket>'}`);
  const row = (k, v) => out.push(`${k.padEnd(11)}${v}`);
  const flagged = d.files.filter((f) => f.flag);
  row('Files', `${word(d.files.length, 'code file')} changed${d.files.length ? (flagged.length ? `, ${flagged.length} outside the plan:` : ', all in the plan\'s Code map') : ''}`);
  for (const f of d.files) out.push(`  ${plain(f.path)}${f.change ? `: ${plain(f.change)}` : ''}${f.by === 'e2e' ? `: ${E2E_FILE}` : ''}${f.flag ? `  ← ${f.flag}` : ''}`);
  const known = d.known_failures.length ? ` · the baseline knows ${d.known_failures.map((k) => `${plain(k.id.split('::').at(-1))} (${k.state})`).join(', ')}` : '';
  row('Tests', d.tests.length ? `${d.tests.map((t) => `${plain(t.name)} ${t.verdict}`).join(', ')}${known}` : 'no build record');
  if (d.tdd) {
    const c = d.tdd.rows ?? {};
    const red = d.tdd.red;
    row('Test-first', `${c.red ?? 0} red, ${c.characterization ?? 0} characterization, ${c.after ?? 0} after${c.no_test ? `, ${c.no_test} no-test` : ''} · ${red ? `red confirmed at ${String(red.commit ?? '').slice(0, 7)}${red.rounds ? ` after ${word(red.rounds, 'red round')}` : ''}` : 'no red check (no red rows)'}`);
    for (const r of red?.rows ?? []) out.push(`  ${plain(r.test)}: ${r.kind === 'red' ? `failed first${r.message ? `: ${plain(r.message).slice(0, 160)}` : ''}` : 'passed on today\'s code'}`);
  }
  for (const r of d.tests_replaced ?? []) out.push(`  ${plain(testReplacedWords(d.ticket, r.files, r.reason))} (the old test is on ${plain(r.kept_as ?? 'the set-aside branch')})`);
  for (const u of d.test_unlocks ?? []) {
    out.push(`  CHANGED A LOCKED TEST: ${plain(u.path)} in fix round ${u.round} (${plain(u.commit.slice(0, 7))}; mirai review-mr ${d.ticket} --diff shows it)`);
    for (const f of u.findings ?? []) out.push(`    because of ${plain(f.id)}: ${plain(f.claim)}`);
  }
  if (d.claude_code) out.push(`Claude Code: ${plain(claudeLine(d.claude_code))}`);
  for (const t of d.test_changes ?? []) out.push(`  changes an existing test (declared): ${plain(t.path)}: ${plain(t.why)} (mirai review-mr ${d.ticket} --diff shows it)`);
  // Unit 55 (55-20, 55-21): said near the tests, so a person merging sees them.
  for (const a of d.auto_approvals ?? []) out.push(`Plan: ${plain(a.words)}`);
  if (d.no_red) out.push(`Test-first: ${plain(d.no_red.words)} (${plain(d.no_red.counts)})`);
  if (d.not_tested?.length) {
    out.push('Not proved by a test (the plan\'s no-test rows, approved at the plan gate; the review checked each reason against the diff):');
    for (const n of d.not_tested) out.push(`  ${plain(n.ac)}: ${plain(n.reason)}`);
  }
  if (d.review) {
    const dp = d.review.depth;
    const depth = dp ? [dp.model ? `by ${plain(dp.model)}` : null, dp.minutes != null ? `${dp.minutes} min` : null, dp.kept ? `read ${word(dp.read.length, 'file')}${dp.read.length ? ` (${dp.read.slice(0, 6).map(plain).join(', ')}${dp.read.length > 6 ? ', …' : ''})` : ''}, ${word(dp.searches, 'search', 'searches')}` : 'what it read is no longer kept'].filter(Boolean).join(', ') : '';
    const onlyInputs = dp?.kept && dp.read.length && dp.read.every((r) => r.startsWith('input: '));
    const scoped = d.review.followups.filter((f) => isNeverBlocking(f.category));
    const others = d.review.followups.filter((f) => !isNeverBlocking(f.category));
    row(`Review ${d.review.n}`, `${String(d.review.outcome ?? 'incomplete').toUpperCase()}${depth ? `, ${depth}` : ''} · ${word(d.review.blocking, 'blocking finding')}, ${word(others.length, 'follow-up')}${scoped.length ? `, ${scoped.length} on unnecessary code or test scope` : ''}${d.review.code_after === null ? ` · reviewed ${d.review.commit.slice(0, 7)}, which isn't in the head's history` : d.review.code_after?.length ? ` · code changed after the review (${d.review.code_after.slice(0, 3).map(plain).join(', ')})` : ''}`);
    if (onlyInputs) out.push(`  ${fullName(REVIEW_AGENT)} read only its input (the diff and the plan), no file of the project`);
    // Unit 55 (55-31, F102): never a stop by itself; said so the merge is yours with it in view.
    const unread = unreadLine(d.review);
    if (unread) out.push(`  ${unread} (a follow-up asked once; read them before you merge)`);
    for (const f of others) out.push(`  follow-up: ${plain(f.claim)}`);
    // Unit 48: Rex's unnecessary code and test scope, each its own block: never blocking, yours to judge.
    for (const [category, title] of [['unnecessary', 'Unnecessary code'], ['test-scope', 'Test scope']]) {
      const list = scoped.filter((f) => f.category === category);
      if (!list.length) continue;
      out.push(`${title} (the reviewer's, never blocking: yours to judge)`);
      for (const f of list) out.push(`  ${scopedLine(f)}`);
    }
  } else row('Review', 'none yet');
  const merge = !d.host ? 'unknown (the host wasn\'t asked)' : d.host.state !== 'open' ? `the ${words.long} is ${d.host.state}` : d.host.mergeable === true ? 'the host can merge it' : d.host.mergeable === null ? 'the host is still working it out' : `the host can't merge it${d.host.why ? `: ${d.host.why}` : ''}`;
  row('Merge', `${merge}${d.host?.state === 'open' ? ` · M1 if you merge now: ${d.head_is_mirais ? 'as is' : 'edited, unless only docs changed'}` : ''}`);
  if (d.diff) row('Diff', `+${d.diff.add} −${d.diff.del} in ${word(d.diff.files, 'file')}${diff ? '' : ` (mirai review-mr ${d.ticket} --diff for all of it)`}`);
  if (diff && d.diff) out.push('', ...d.diff.patch.split('\n').map((l) => plain(l)));
  return `${out.join('\n')}\n`;
}
