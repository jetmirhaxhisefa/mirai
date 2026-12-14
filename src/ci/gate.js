import { appendEvent } from '../store/journal.js';
import { commitOf } from '../store/git.js';
import { trustedAt } from './base.js';
import { verifyMr } from './verify.js';
import { wordsOfHost } from '../ship/words.js';

// Unit 54 (54-3, 54-27, 54-44, 54-51, 54-57): the same check `mirai-verify` runs, run locally before
// every merge MIRAI makes or you make through it (review-mr, merge, the land), on the host's head and
// the integration branch's commit, and the decision with the host's own `mirai-verify` state:
//   - local red → refused ("mirai-verify is red here too: …" when the host agrees);
//   - host red (the job's own marker) → refused;
//   - host pending → wait (refused for now, as CI pending is);
//   - host green on another head → refused (the check ran on another head);
//   - host error → "couldn't run on the host (<reason>): your local result decides";
//   - none → "not set up: your local result decides".
// A disagreement (host green, local red) is explained (54-57); "may be faked" only when base, head
// and verifier are all the same.

const verifierText = (v) => (typeof v === 'string' ? v : v ? `${v.version} ${v.lock}` : null);

// The local result: verifyMr from the integration commit `base`, with everything trusted from it.
export function localVerify({ root, env, repoId, base, target, head, headBranch = null, words = undefined }) {
  const trusted = trustedAt({ root, env, base });
  const started = process.hrtime.bigint();
  const r = verifyMr({ root, env, repoId, base, target, head: { sha: head, branch: headBranch }, trusted, ...(words ? { words } : {}) });
  return { ...r, ms: Number((process.hrtime.bigint() - started) / 1_000_000n) };
}

// 54-57: why the host and you differ, in lines.
export function disagreement({ local, hostResult }) {
  if (!hostResult) return ['the host\'s check gave no account of what it checked (no result line): re-run the job'];
  const lines = [];
  if (hostResult.base !== local.base) lines.push(`CI checked base ${hostResult.base.slice(0, 12)}, you checked ${local.base.slice(0, 12)}: re-run the job`);
  if (hostResult.head !== local.head) lines.push(`CI checked head ${hostResult.head.slice(0, 12)}, the head here is ${local.head.slice(0, 12)}: re-run the job`);
  const hv = verifierText(hostResult.verifier);
  const lv = verifierText(local.verifier);
  if (hv && hv !== lv) lines.push(`CI ran MIRAI ${hv}, you run ${lv}`);
  if (local.findings.some((f) => ['lost-key', 'key'].includes(f.rule) || /revoked/.test(f.why))) lines.push('a key was revoked since the job ran');
  if (!lines.length) lines.push('the host\'s check may be faked: it checked the same base and head with the same MIRAI and passed, and the same check here is red');
  return lines;
}

// { ok, hostState, localState, rule, problem: { code, why, hint } | null, notes: [line], line }.
export function ciDecision({ local, hostVerify, head }) {
  const v = hostVerify ?? { state: 'none', rule: null, reason: null, result: null };
  const localState = local.ok ? 'green' : 'red';
  const first = local.findings[0] ?? null;
  const notes = [];
  const hostLine = v.state === 'red' ? `red: ${v.rule ?? 'a finding'}${v.reason ? ` (${v.reason})` : ''}` : v.state === 'host-error' ? `couldn't run on the host (${v.reason ?? 'the run didn\'t finish'})` : v.state === 'none' ? 'not set up' : v.state;
  const line = `mirai-verify: on the host ${hostLine}; here ${localState}${first ? ` (${first.rule}: ${first.why})` : ''}`;
  const out = (problem) => ({ ok: !problem, hostState: v.state, localState, rule: first?.rule ?? (v.state === 'red' ? v.rule : null), reason: v.state === 'host-error' ? v.reason ?? null : null, problem, notes, line });
  if (!local.ok) {
    if (v.state === 'green') return out({ code: 'mirai-verify', why: `mirai-verify is green on the host but red here: ${first.rule}: ${first.why}. ${disagreement({ local, hostResult: v.result }).join('; ')}`, hint: first.hint ?? null });
    return out({ code: 'mirai-verify', why: `mirai-verify is red here${v.state === 'red' ? ' too' : ''}: ${first.rule}: ${first.why}`, hint: first.hint ?? null });
  }
  if (v.state === 'red') return out({ code: 'mirai-verify', why: `mirai-verify is red on the host: ${v.rule ?? 'a finding'}${v.reason ? `: ${v.reason}` : ''} (here it is green: ${disagreement({ local, hostResult: v.result }).filter((l) => !/faked/.test(l)).join('; ') || 're-run the job'})`, hint: 'look at the job on the host, re-run it, then run this again' });
  if (v.state === 'pending') return out({ code: 'ci-pending', why: 'mirai-verify is still running on the host', hint: 'run it again when it\'s done' });
  if (v.state === 'green' && v.result && v.result.head !== head) return out({ code: 'mirai-verify', why: `the host's mirai-verify ran on ${v.result.head.slice(0, 12)}, not on the head ${head.slice(0, 12)}`, hint: 're-run the job on the head' });
  if (v.state === 'host-error') notes.push(`mirai-verify couldn't run on the host (${v.reason ?? 'the run didn\'t finish'}): your local result decides`);
  if (v.state === 'none') notes.push('mirai-verify isn\'t set up on the host (mirai ci setup): your local result decides');
  return out(null);
}

// The journal lines (What's logged): ci_checked always; ci_bypass for a red on a MIRAI-scoped MR (M9).
export function logCi(store, { item, mr = null, head, decision, ticket = null, local = null }) {
  appendEvent(store, { type: 'ci_checked', by: 'script', item, ...(mr ? { mr } : {}), head, ...(local?.kind ? { kind: local.kind } : {}), ...(Number.isInteger(local?.ms) ? { ms: local.ms } : {}), host: decision.hostState, local: decision.localState, ...(decision.rule ? { rule: decision.rule } : {}), ...(decision.reason ? { reason: String(decision.reason).replace(/[\r\n]+/g, ' ').slice(0, 200) } : {}) });
  if (ticket && (decision.hostState === 'red' || decision.localState === 'red') && decision.rule) appendEvent(store, { type: 'ci_bypass', by: 'script', ticket, head, rule: decision.rule, ...(mr ? { mr } : {}) });
}

// The whole gate for one MR: the integration commit as the host has it, the local result, the
// decision, the log lines. Throws nothing itself; returns { decision, local, base }.
export function ciGate({ store, host, integration, live, item, mr, head, headBranch = null, target, ticket = null, fallbackBase = null }) {
  const root = store.checkout;
  const env = store.gitEnv;
  // The host's integration tip; a host stand-in without branchTip: the trusted base.
  const tip = typeof host.branchTip === 'function' ? host.branchTip(integration) : fallbackBase;
  if (!tip || !commitOf(root, tip, env)) return { decision: { ok: false, problem: { code: 'fetch-first', why: `the host's ${integration} has commits this clone doesn't`, hint: `git fetch origin ${integration}, then run it again` }, notes: [], line: '' }, local: null, base: tip };
  const tgt = target ?? { branch: integration, sha: tip };
  const local = localVerify({ root, env, repoId: store.repoId, base: tip, target: tgt, head, headBranch, words: wordsOfHost(host) });
  const decision = ciDecision({ local, hostVerify: live?.verify, head });
  try {
    logCi(store, { item, mr, head, decision, ticket, local });
  } catch {
    // the log is evidence, never the gate
  }
  return { decision, local, base: tip };
}
