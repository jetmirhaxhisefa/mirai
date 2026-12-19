import { readFileSync } from 'node:fs';

import { parseToml } from '../config/toml.js';

// Unit 57 (57-11): the cost review's marks file (`implementation/units/57-calibration/
// measurement-set.toml` in MIRAI's repo, never in a project). The set's tickets are the store's
// judged tickets (56d-1), not a hand list: a judged ticket with no mark counts. The file keeps the
// quality harness's seeds (57-16), and one `[[marks]]` row per ticket it says something about:
//   key              the ticket key
//   counted          "yes" | "no"
//   excluded_because { code, findings }: a reason code and the finding ids (required when not counted)
//   calibration      "small" | "medium" | "epic-unattended" (Q-12: the 5 calibration tickets' rows)
//   concurrent_use   "none" | "p02-p03" | "another-session" | "unknown" (C17)
//   source           "thudos" | "sample-app" (the column it goes in; [set] source is the default)
// Keys, codes, finding ids and hashes only: a free-text field, or any field not named here, is
// refused. A mark never changes a judged result (56d-1: a stop is a fail): it only takes a ticket out
// of the cost numbers (K2-7).

export const EXCLUSION_CODES = Object.freeze(['mirai-fault', 'concurrent-use', 'not-comparable', 'harness']);
export const CALIBRATION = Object.freeze(['small', 'medium', 'epic-unattended']);
export const CONCURRENT = Object.freeze(['none', 'p02-p03', 'another-session', 'unknown']);
export const SOURCES = Object.freeze(['thudos', 'sample-app']);
const KEY = /^[A-Z][A-Z0-9]{0,9}-[0-9]{1,6}$/;
const FINDING = /^F[0-9]{1,4}$/;
const MARK_FIELDS = new Set(['key', 'counted', 'excluded_because', 'calibration', 'concurrent_use', 'source']);
const TOP = new Set(['schema_version', 'seeds', 'set', 'marks']);

export class SetError extends Error {
  constructor(problems) {
    super(`the marks file isn't valid: ${problems.slice(0, 5).join('; ')}${problems.length > 5 ? `; and ${problems.length - 5} more` : ''}`);
    this.problems = problems;
    this.code = 'bad-set';
  }
}

// The parsed and checked set: { source, seeds, marks: Map key → mark } or a SetError.
export function checkSet(value) {
  const problems = [];
  if (value === null || typeof value !== 'object') throw new SetError(['not a table']);
  for (const k of Object.keys(value)) if (!TOP.has(k)) problems.push(`${k}: not a field of the marks file`);
  if (value.schema_version !== 1) problems.push('schema_version: must be 1');
  const set = value.set ?? {};
  if (typeof set !== 'object' || Array.isArray(set)) problems.push('set: must be a table');
  for (const k of Object.keys(set)) if (k !== 'source') problems.push(`set.${k}: not a field`);
  const source = set.source ?? 'thudos';
  if (!SOURCES.includes(source)) problems.push(`set.source: one of ${SOURCES.join(', ')}`);
  const marks = new Map();
  const rows = value.marks ?? [];
  if (!Array.isArray(rows)) problems.push('marks: must be [[marks]] rows');
  for (const [i, m] of (Array.isArray(rows) ? rows : []).entries()) {
    const at = `marks[${i}]`;
    if (m === null || typeof m !== 'object' || Array.isArray(m)) {
      problems.push(`${at}: must be a table`);
      continue;
    }
    for (const k of Object.keys(m)) if (!MARK_FIELDS.has(k)) problems.push(`${at}.${k}: not a field (keys, codes and finding ids only)`);
    if (typeof m.key !== 'string' || !KEY.test(m.key)) problems.push(`${at}.key: a ticket key`);
    else if (marks.has(m.key)) problems.push(`${at}.key: ${m.key} is marked twice`);
    if (!['yes', 'no'].includes(m.counted)) problems.push(`${at}.counted: "yes" or "no"`);
    const ex = m.excluded_because;
    if (m.counted === 'no' && ex === undefined) problems.push(`${at}.excluded_because: a ticket not counted names its reason (a code and finding ids)`);
    if (m.counted === 'yes' && ex !== undefined) problems.push(`${at}.excluded_because: only for a ticket not counted`);
    if (ex !== undefined) {
      if (ex === null || typeof ex !== 'object' || Array.isArray(ex)) problems.push(`${at}.excluded_because: { code, findings }`);
      else {
        for (const k of Object.keys(ex)) if (!['code', 'findings'].includes(k)) problems.push(`${at}.excluded_because.${k}: not a field`);
        if (!EXCLUSION_CODES.includes(ex.code)) problems.push(`${at}.excluded_because.code: one of ${EXCLUSION_CODES.join(', ')}`);
        if (!Array.isArray(ex.findings) || !ex.findings.length || !ex.findings.every((f) => typeof f === 'string' && FINDING.test(f))) problems.push(`${at}.excluded_because.findings: finding ids, such as ["F99"]`);
      }
    }
    if (m.calibration !== undefined && !CALIBRATION.includes(m.calibration)) problems.push(`${at}.calibration: one of ${CALIBRATION.join(', ')}`);
    if (m.concurrent_use !== undefined && !CONCURRENT.includes(m.concurrent_use)) problems.push(`${at}.concurrent_use: one of ${CONCURRENT.join(', ')}`);
    if (m.source !== undefined && !SOURCES.includes(m.source)) problems.push(`${at}.source: one of ${SOURCES.join(', ')}`);
    if (typeof m.key === 'string') marks.set(m.key, { key: m.key, counted: m.counted === 'yes', excluded_because: ex ?? null, calibration: m.calibration ?? null, concurrent_use: m.concurrent_use ?? null, source: m.source ?? source });
  }
  if (problems.length) throw new SetError(problems);
  return { source, seeds: value.seeds ?? null, marks };
}

export function readSet(path) {
  return checkSet(parseToml(readFileSync(path, 'utf8'), { source: path }));
}

// The empty set (no marks file): every judged ticket counts.
export const EMPTY_SET = Object.freeze({ source: 'thudos', seeds: null, marks: new Map() });
