import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { NEVER_BLOCKING } from './findings.js';
import { compileSchema, parseJsonStrict, isStrictValue } from './schema.js';

// Checking structured output (unit 09a). An agent's final JSON is untrusted (R2-C1): it's parsed
// strictly, validated against its schema in registry/schemas/, then checked for the rules a
// schema can't say (a pass can't carry a blocking finding; ids are unique; a QA pass has
// evidence for every AC that fits its surface). Each check returns { ok: true, value } or { ok: false, problems }.
// The input is the captured text, or a value parseJsonStrict returned; an object from
// JSON.parse is refused, so the strict parse can't be skipped.
// The orchestrator decides from triage (findings.js), never from a verdict's own word.

export const SCHEMA_DIR = fileURLToPath(new URL('../../registry/schemas/', import.meta.url));
export const SCHEMAS = Object.freeze(['review-verdict', 'finding-replies', 'finding-check', 'qa-verdict', 'gate-result', 'verify-findings']);

const STORE_REF = /^(?!\/)(?!(?:.*\/)?\.{1,2}(?:\/|$))[A-Za-z0-9._/-]{1,256}$/;

const compiled = new Map();
export function schemaOf(name) {
  if (!SCHEMAS.includes(name)) throw new TypeError(`unknown schema "${name}"`);
  if (!compiled.has(name)) {
    const schema = JSON.parse(readFileSync(join(SCHEMA_DIR, `${name}.json`), 'utf8'));
    compiled.set(name, compileSchema(schema));
  }
  return compiled.get(name);
}

// Parses (when given text) and validates against a schema; then runs `rules` on a valid value.
function check(name, input, rules) {
  let value = input;
  if (typeof input === 'string') {
    try {
      value = parseJsonStrict(input);
    } catch (err) {
      return { ok: false, problems: [{ path: '/', code: 'json', reason: err.message }] };
    }
  } else if (!isStrictValue(input)) {
    return { ok: false, problems: [{ path: '/', code: 'json', reason: 'pass the captured text, or what parseJsonStrict returned' }] };
  }
  const problems = schemaOf(name)(value);
  if (problems.length === 0 && rules) rules(value, (path, code, reason) => problems.push({ path, code, reason }));
  return problems.length ? { ok: false, problems } : { ok: true, value };
}

function unique(items, key, path, add) {
  const seen = new Set();
  items.forEach((item, i) => {
    if (seen.has(item[key])) add(`${path}/${i}/${key}`, 'duplicate', `${path}/${i}/${key} repeats an earlier one`);
    seen.add(item[key]);
  });
}

// Unit 48: `kind` goes with the categories that are never blocking (findings.js NEVER_BLOCKING),
// always there and one of its category's; a blocking one of them is no reason to refuse a pass
// (triage turns it into should-fix).
export function checkReviewVerdict(input) {
  return check('review-verdict', input, (v, add) => {
    unique(v.findings, 'id', '/findings', add);
    v.findings.forEach((f, i) => {
      const kinds = Object.hasOwn(NEVER_BLOCKING, f.category) ? NEVER_BLOCKING[f.category] : null;
      if (v.verdict === 'pass' && f.severity === 'blocking' && !kinds) add(`/findings/${i}/severity`, 'pass-with-blocking', 'a pass can\'t carry a blocking finding');
      if (f.prior === f.id) add(`/findings/${i}/prior`, 'invalid', 'a finding can\'t carry itself over');
      if (kinds && f.kind === undefined) add(`/findings/${i}/kind`, 'required', `a ${f.category} finding names its kind: ${kinds.join(', ')}`);
      else if (kinds && !kinds.includes(f.kind)) add(`/findings/${i}/kind`, 'wrong-kind', `a ${f.category} finding's kind is one of ${kinds.join(', ')}`);
      else if (!kinds && f.kind !== undefined) add(`/findings/${i}/kind`, 'invalid', 'kind goes with the unnecessary and test-scope categories only');
    });
  });
}

// F356: an agent's text for a one-line field: one line, no invisible characters, cut to `max`.
export const oneLineOf = (s, max) => s.replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029]+/g, ' ').replace(/[\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, '').trim().slice(0, max).replace(/[\ud800-\udbff]$/, '').trim();
// An agent's replies as MIRAI reads them: one long reason, or a reason beside "fixed", never costs the others.
export const tidyReplies = (list) => (Array.isArray(list) ? list : []).map((r) => {
  if (r === null || typeof r !== 'object' || typeof r.reason !== 'string') return r;
  const { reason, ...rest } = r;
  const line = oneLineOf(reason, 300);
  return r.outcome === 'fixed' || !line ? rest : { ...rest, reason: line };
});
// Template gaps an agent reports, the same way.
export const tidyGaps = (v) => (Array.isArray(v?.template_gaps)
  ? { ...v, template_gaps: v.template_gaps.map((g) => (g && typeof g.what === 'string' && typeof g.where === 'string' ? { ...g, what: oneLineOf(g.what, 500), where: oneLineOf(g.where, 200) } : g)) }
  : v);

// `findingIds`: the blocking findings the replies answer, when known.
export function checkReplies(input, { findingIds } = {}) {
  return check('finding-replies', input, (v, add) => {
    unique(v.replies, 'id', '/replies', add);
    v.replies.forEach((r, i) => {
      if (r.outcome === 'disputed' && r.reason === undefined) add(`/replies/${i}/reason`, 'required', 'a dispute needs its one-sentence reason');
      if (r.outcome === 'fixed' && r.reason !== undefined) add(`/replies/${i}/reason`, 'invalid', 'a reason is only for a dispute');
      if (findingIds && !findingIds.includes(r.id)) add(`/replies/${i}/id`, 'unknown-finding', 'the reply is for a finding that wasn\'t raised');
    });
    for (const id of findingIds ?? []) {
      if (!v.replies.some((r) => r.id === id)) add('/replies', 'missing-reply', 'a blocking finding has no reply');
    }
  });
}

// `findingIds`: the blocking findings that were sent for checking, when known.
export function checkFindingCheck(input, { findingIds } = {}) {
  return check('finding-check', input, (v, add) => {
    unique(v.checks, 'id', '/checks', add);
    v.checks.forEach((c, i) => {
      if (findingIds && !findingIds.includes(c.id)) add(`/checks/${i}/id`, 'unknown-finding', 'the check is for a finding that wasn\'t sent');
    });
    for (const id of findingIds ?? []) {
      if (!v.checks.some((c) => c.id === id)) add('/checks', 'missing-check', 'a finding sent for checking has no verdict');
    }
  });
}

// The QA verdict (09a; version 2, unit 50). `acs`: the ticket's ACs, when known; every one must be
// reported. `evidenceRefs`: the references run_tests returned to this launch, when known; evidence
// must be one of them. `evidence`: what each of those references is, when known: { ref: { kinds:
// ['screenshot' | 'output' | 'test'], via: 'script' | 'command' | 'level', outcome } } (src/agent/qa.js
// reads them from the launch's own test runs). `acTexts` ({ ac: text }) and `uiNames` (the feature
// map's routes, screens and data-testids, lower case): J-1's rule, a criterion that names one of
// them is never `internal`.
// The surfaces (Decision 1): a passed `screen` criterion needs a screenshot; an `endpoint` one an
// output of a script run (its HTTP call and the response); an `internal` one a test, or the output
// of a named QA command. A proof from the wrong surface is refused.
export const SURFACES = Object.freeze(['screen', 'endpoint', 'internal']);
export const QA_CAUSES = Object.freeze(['needs-command', 'unclear-ac', 'unreachable-data']);
export function surfaceFits(surface, items, evidence = null) {
  const via = (e) => evidence?.[e.ref]?.via ?? null;
  if (surface === 'screen') return items.some((e) => e.kind === 'screenshot' && (!evidence || via(e) === 'script'));
  if (surface === 'endpoint') return items.some((e) => e.kind === 'output' && (!evidence || via(e) === 'script'));
  return items.some((e) => (e.kind === 'test' && (!evidence || via(e) === 'level')) || (e.kind === 'output' && (!evidence || via(e) === 'command')));
}
// Whether a criterion's text names a route, a screen or a data-testid of the feature map (J-1).
export function namesUi(text, uiNames = []) {
  const t = String(text ?? '').toLowerCase();
  return uiNames.some((n) => {
    const name = String(n).toLowerCase().trim();
    if (name.length < 2) return false;
    if (name.startsWith('/')) {
      // A route: its fixed part, up to its first parameter ({id}, :id).
      const fixed = name.split(/[{:]/)[0].replace(/\/+$/, '');
      return fixed.length > 1 && new RegExp(`(^|[\\s\`'"(])${fixed.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?=$|[\\s/\`'").,?])`).test(t);
    }
    return new RegExp(`(^|[^a-z0-9-])${name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^a-z0-9-])`).test(t);
  });
}
export function checkQaVerdict(input, { acs, evidenceRefs, evidence = null, acTexts = null, uiNames = null } = {}) {
  return check('qa-verdict', input, (v, add) => {
    unique(v.acs, 'ac', '/acs', add);
    unique(v.issues, 'id', '/issues', add);
    const check = (list, path) => list.forEach((e, k) => {
      if (e.kind !== 'test' && !STORE_REF.test(e.ref)) add(`${path}/${k}/ref`, 'pattern', 'a screenshot or output is a store reference');
      if (evidenceRefs && !evidenceRefs.includes(e.ref)) add(`${path}/${k}/ref`, 'unknown-evidence', 'not evidence run_tests returned to this launch');
      else if (evidence && evidence[e.ref] && !evidence[e.ref].kinds.includes(e.kind)) add(`${path}/${k}/kind`, 'wrong-kind', `that run gave ${evidence[e.ref].kinds.join(' or ')}, not ${e.kind}`);
    });
    v.acs.forEach((a, i) => {
      check(a.evidence, `/acs/${i}/evidence`);
      if (a.result === 'pass' && a.evidence.length === 0) add(`/acs/${i}/evidence`, 'no-evidence', 'a passed AC needs evidence');
      else if (a.result === 'pass' && !surfaceFits(a.surface, a.evidence, evidence)) add(`/acs/${i}/evidence`, 'wrong-surface', `a passed ${a.surface} criterion needs ${a.surface === 'screen' ? 'a screenshot of the page' : a.surface === 'endpoint' ? 'the output of a script run that called the endpoint' : 'a test run, or a named QA command\'s output'}`);
      if (a.surface === 'internal' && acTexts && uiNames && namesUi(acTexts[a.ac], uiNames)) add(`/acs/${i}/surface`, 'surface-names-ui', 'the criterion names a route, a screen or a data-testid of the feature map: it is a screen or endpoint criterion, never internal');
      if (a.result === 'inconclusive' && v.verdict !== 'blocked') {
        if (a.cause === undefined) add(`/acs/${i}/cause`, 'required', 'an inconclusive criterion says why: needs-command, unclear-ac or unreachable-data');
        if (a.proposal === undefined) add(`/acs/${i}/proposal`, 'required', 'an inconclusive criterion carries a proposal');
      }
      if (a.result !== 'inconclusive' && (a.cause !== undefined || a.proposal !== undefined)) add(`/acs/${i}/${a.cause !== undefined ? 'cause' : 'proposal'}`, 'invalid', 'a cause and a proposal are only for an inconclusive criterion');
      if (v.verdict === 'pass' && a.result !== 'pass') add(`/acs/${i}/result`, 'pass-with-failure', 'a QA pass needs every AC to pass');
      if (acs && !acs.includes(a.ac)) add(`/acs/${i}/ac`, 'unknown-ac', 'not one of the plan\'s ACs');
    });
    v.issues.forEach((x, i) => {
      check(x.evidence, `/issues/${i}/evidence`);
      if (x.ac !== undefined && !v.acs.some((a) => a.ac === x.ac)) add(`/issues/${i}/ac`, 'unknown-ac', 'the issue names an AC the verdict doesn\'t report');
    });
    for (const ac of acs ?? []) {
      if (!v.acs.some((a) => a.ac === ac)) add('/acs', 'missing-ac', 'one of the plan\'s ACs is not reported');
    }
    const serious = v.issues.some((x) => x.severity === 'critical' || x.severity === 'high');
    const failed = v.acs.some((a) => a.result === 'fail');
    if (v.verdict === 'pass' && serious) add('/issues', 'pass-with-blocking', 'a QA pass can\'t carry a critical or high issue');
    if (v.verdict === 'fail' && !failed && v.issues.length === 0) add('/verdict', 'fail-without-cause', 'a fail needs a failed AC or an issue');
    if (v.verdict === 'inconclusive' && (failed || serious)) add('/verdict', 'inconclusive-with-failure', 'a failed criterion or a critical or high issue makes it a fail');
    if (v.verdict === 'inconclusive' && !v.acs.some((a) => a.result === 'inconclusive')) add('/verdict', 'inconclusive-without-cause', 'an inconclusive verdict needs an inconclusive criterion');
    if (v.verdict === 'blocked' && v.blocked_reason === undefined) add('/blocked_reason', 'required', 'say why testing couldn\'t happen');
    if (v.verdict !== 'blocked' && v.blocked_reason !== undefined) add('/blocked_reason', 'invalid', 'a reason is only for blocked');
  });
}

export function checkGateResult(input) {
  return check('gate-result', input, (v, add) => {
    unique(v.checks, 'name', '/checks', add);
    const known = new Set(v.known_failures);
    v.failures.forEach((f, i) => {
      const c = v.checks.find((x) => x.name === f.check);
      if (!c) add(`/failures/${i}/check`, 'unknown-check', 'the failure names a check that didn\'t run');
      if (f.known !== known.has(f.signature)) add(`/failures/${i}/known`, 'invalid', 'known must say whether the signature is in known_failures');
      if (c && c.result === 'pass' && !f.known) add(`/failures/${i}`, 'pass-with-failure', 'a passed check can\'t have a new failure');
    });
    v.checks.forEach((c, i) => {
      if (c.result === 'fail' && !v.failures.some((f) => f.check === c.name)) add(`/checks/${i}/result`, 'fail-without-cause', 'a failed check lists its failures');
    });
  });
}

// Vera's findings (unit 40, Scope 2; unit 44's decision 3). The rules a schema can't say: ids are
// unique; a decision names its decision_type and a writing finding has none; an invented decision
// is always a must-fix decision; a context finding names what it contradicts (`against`). The
// quotes are checked against the files themselves in src/verify/findings.js.
export function checkVerifyFindings(input) {
  return check('verify-findings', input, (v, add) => {
    unique(v.findings, 'id', '/findings', add);
    v.findings.forEach((f, i) => {
      if (f.kind === 'decision' && f.decision_type === 'none') add(`/findings/${i}/decision_type`, 'required', 'a decision names its decision_type');
      if (f.kind === 'writing' && f.decision_type !== 'none') add(`/findings/${i}/decision_type`, 'invalid', 'a writing finding\'s decision_type is none');
      if (f.decision_type === 'invented' && f.grade !== 'must-fix') add(`/findings/${i}/grade`, 'invented-must-fix', 'an invented decision is always must-fix');
      if (f.layer === 'context' && f.against === undefined) add(`/findings/${i}/against`, 'required', 'a context finding names the context file it contradicts');
      if (f.against !== undefined && f.against.line === undefined && f.against.source === undefined) add(`/findings/${i}/against`, 'required', 'against names a line or a source ID');
    });
  });
}
