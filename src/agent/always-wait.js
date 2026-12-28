import { posix } from 'node:path';

import { readFrontmatter } from '../lint/frontmatter.js';
import { scanMarkdown } from '../lint/markdown.js';
import { qaCommandName, tableIn } from '../lint/checks.js';
import { DEPENDENCY_KINDS } from './dependency-rows.js';
import { planTechNote } from './tech-note.js';
import { startCovers } from '../run/start-signature.js';
import { noTestRows, rowCounts, testRows } from './tdd.js';

// The always-wait list (unit 55, 55-17; Jet, Q-1 C): a plan waits for its developer whatever the
// preset when any rule here finds something. One function, versioned (`ALWAYS_WAIT_RULES`), used by
// the plan gate (gateFor), the automatic approval's verifier (autoApprovalOk) and `mirai run --plan`.
// Every reason is MIRAI's own words; no model writes any of them.

// Bumped whenever a rule is added or changed: an automatic approval records the version it passed.
// Unit 58i (58i-7, F241): 2, with sensitive paths, `checkpoint: plan` and an open product question.
// Unit 58j (T2): 3, with the start signature's limits and QA needs proven by a test.
// 4, with the session's new plan over one you approved.
export const ALWAYS_WAIT_RULES = 4;

// The Declared changes rows: [{ kind, item, why }].
function declared(text) {
  let fm = null;
  try {
    fm = readFrontmatter(text);
  } catch {
    fm = null;
  }
  const body = fm ? fm.body : text;
  const scan = scanMarkdown(body, { firstLine: fm?.bodyLine ?? 1 });
  const rows = (name) => tableIn({ scan }, name)?.rows ?? [];
  return {
    fm: fm?.value ?? null,
    declared: rows('Declared changes').map((r) => ({ kind: String(r.cells.kind ?? '').trim().toLowerCase(), item: String(r.cells.item ?? '').trim() })),
    codeMap: rows('Code map').map((r) => ({ path: String(r.cells.path ?? '').replace(/`/g, '').trim().replace(/^\.\//, ''), symbols: String(r.cells.symbols ?? r.cells.symbol ?? '').replace(/`/g, '').trim(), change: String(r.cells.change ?? '').trim().toLowerCase() })),
  };
}

// The manifest fields that are dependencies, not install scripts: a Code map row naming only these
// is the dependency rule's (a declared dependency), not F14's.
const DEPENDENCY_FIELDS = new Set(['dependencies', 'devdependencies', 'peerdependencies', 'optionaldependencies', 'require', 'require-dev']);

// F14 (55-19): the Code map rows that change a manifest's install scripts, or another always-stop
// key, for the install-script rules (`protectionRules().scripts`: [{ name, file, field, keys }]).
// A `change` row to such a manifest with no Symbol counts too (nothing says what changes in it).
export function installScriptRows(text, scripts = []) {
  const out = [];
  for (const row of declared(text).codeMap) {
    const base = posix.basename(row.path).toLowerCase();
    const rule = scripts.find((c) => String(c.file).toLowerCase() === base);
    if (!rule || row.change === 'read') continue;
    const words = row.symbols.split(/[^A-Za-z0-9_-]+/).filter(Boolean).map((w) => w.toLowerCase());
    const stops = new Set([String(rule.field).toLowerCase(), ...rule.keys.map((k) => String(k).toLowerCase())].filter((k) => !DEPENDENCY_FIELDS.has(k)));
    if ((!words.length && row.change === 'change') || words.some((w) => stops.has(w))) out.push({ path: row.path, file: rule.file });
  }
  return out;
}

// The hand step F14 names (21b's stop at build time would otherwise be the first anyone hears of it).
export const installScriptStep = (integration = 'the integration branch') => `the build stops for you at this change (21b). Add the scripts yourself on ${integration} first, then reject for a re-plan; or approve, and answer the build's stop`;

// F104 (55-20): the plan has no `red` row (every test row after, characterization or e2e, or tdd: after).
export function noRedRow(text) {
  const rows = testRows(text).filter((r) => r.kind !== null);
  let tdd = null;
  try {
    tdd = readFrontmatter(text)?.value.tdd ?? null;
  } catch {
    tdd = null;
  }
  if (tdd === 'after') return { counts: rowCounts(testRows(text)) };
  if (!rows.length) return null;
  return rows.some((r) => r.kind === 'red') ? null : { counts: rowCounts(testRows(text)) };
}

export const F104_WORDS = 'nothing in this plan is seen failing first: its tests lock in behaviour that may already exist (F104); check that the ticket isn\'t already built';

// The counts in words: "3 after, 1 characterization".
export const countWords = (c) => ['red', 'after', 'characterization', 'e2e', 'no_test'].filter((k) => c?.[k]).map((k) => `${c[k]} ${k.replace('_', '-')}`).join(', ') || 'no test rows';

// Unit 58i (58i-16): the plan's QA needs rows whose command isn't one of `qaCommands`:
// [{ ac, needs, name }]. A row `none` needs nothing.
// Unit 58j (T2, F300): a criterion the ticket proves with a test, or with a command that exists, needs no
// other (`evidence`: the ticket's { ac: { kind, name } }).
export function missingQaCommands(text, qaCommands = [], evidence = {}) {
  const proven = (ac) => {
    const e = evidence?.[ac];
    return e?.kind === 'test' || (e?.kind === 'command' && e.name.split(',').every((n) => qaCommands.includes(n)));
  };
  let body = String(text ?? '');
  try {
    const fm = readFrontmatter(body);
    if (fm) body = fm.body;
  } catch {
    // the text as it is
  }
  const t = tableIn({ scan: scanMarkdown(body) }, 'QA needs');
  return (t?.rows ?? []).map((r) => ({ ac: String(r.cells.ac ?? '').replace(/`/g, '').trim(), needs: String(r.cells.needs ?? '').trim(), name: qaCommandName(String(r.cells['a command like'] ?? '').trim()) }))
    .filter((r) => r.ac && r.ac.toLowerCase() !== 'none' && r.name && !qaCommands.includes(r.name) && !proven(r.ac));
}

// Unit 58i (58i-7): a path whose change is hard to undo or touches who may do what: auth,
// permissions, migrations, secrets (by its folder or file name).
const SENSITIVE = /(^|\/)(auth|authn|authz|authentication|authorization|login|sessions?|permissions?|acl|rbac|roles?|policies|policy|migrations?|migrate|secrets?|credentials?|\.env)([./_-]|$)/i;
export const sensitivePath = (path) => SENSITIVE.test(String(path ?? ''));

// The reasons a plan waits for you whatever the preset: [{ code, why }], empty when none holds.
// `ctx`: { flags (tech-note departures, from techNoteFlags; without them, the plan's own "Departs
// from" lines count), scripts (protectionRules().scripts), rejected (you rejected an earlier plan of
// this ticket), integration (the branch's name, for F14's words) }.
export function alwaysWait(text, ctx = {}) {
  const out = [];
  const d = declared(text);
  if (d.fm?.risk === 'high') out.push({ code: 'high-risk', why: 'a high-risk ticket' });
  if (d.declared.some((r) => r.kind === 'protected-path')) out.push({ code: 'protected-path', why: 'it declares protected paths' });
  const deps = d.declared.filter((r) => DEPENDENCY_KINDS.includes(r.kind));
  if (deps.length) out.push({ code: 'dependency', why: `it declares new dependencies (${deps.map((r) => r.item).join(', ').slice(0, 300)}), which MIRAI installs once you approve`, items: deps.map((r) => r.item) });
  if (d.declared.some((r) => r.kind === 'test-change')) out.push({ code: 'test-change', why: 'it changes existing tests', items: d.declared.filter((r) => r.kind === 'test-change').map((r) => r.item.replace(/`/g, '').split('::')[0].replace(/^\.\//, '').trim()) });
  const flags = Array.isArray(ctx.flags) ? ctx.flags : (planTechNote(text)?.departs ?? []).map((x) => ({ d: x.d }));
  if (flags.length) out.push({ code: 'tech-note', why: `it departs from the technical note (${flags.map((f) => f.d ?? 'no D-n cited').join(', ')})` });
  const noTest = noTestRows(testRows(text));
  if (noTest.length) out.push({ code: 'no-test', why: `it leaves ${noTest.map((n) => n.acs.join(', ') || 'an unnamed AC').join(', ')} without a test (${noTest.map((n) => n.reason || 'no reason given').join('; ').slice(0, 300)})` });
  const scripts = installScriptRows(text, ctx.scripts ?? []);
  if (scripts.length) out.push({ code: 'install-scripts', why: `it changes install scripts (${[...new Set(scripts.map((s) => s.path))].join(', ').slice(0, 200)}): ${installScriptStep(ctx.integration)}` });
  const red = noRedRow(text);
  if (red) out.push({ code: 'no-red', why: `${F104_WORDS} (${countWords(red.counts)})` });
  if (ctx.rejected) out.push({ code: 'replan', why: 'it is a re-plan after your rejection (you asked to see this ticket\'s plan)' });
  if (ctx.sessionOverYours) out.push({ code: 'session-replan', why: 'you approved a plan of this ticket, and an unsigned request from the session asked for this new one' });
  // Unit 58i (58i-7, F241): auth, permission, migration and secret paths the plan changes; the
  // ticket's own `checkpoint: plan`; and a product question the plan leaves open.
  const rows = d.codeMap.filter((r) => r.change !== 'read' && sensitivePath(r.path));
  const sensitive = [...new Set(rows.map((r) => r.path))];
  if (sensitive.length) out.push({ code: 'sensitive-path', why: `it changes auth, permission, migration or secret paths (${sensitive.join(', ').slice(0, 200)})`, items: rows.map(({ path, change }) => ({ path, change })) });
  // Unit 58j (T2): the migration as it was built, read again before review.
  if (ctx.migration) out.push({ code: 'sensitive-path', why: `its migration needs your eyes: ${ctx.migration}` });
  if (ctx.checkpoint === 'plan') out.push({ code: 'checkpoint', why: 'the ticket asks to see its plan (checkpoint: plan)' });
  if (Number.isInteger(ctx.questions) && ctx.questions > 0) out.push({ code: 'product-question', why: `an open product question (${ctx.questions}): only you can answer it` });
  // Unit 58i (58i-16, Jet's A): a QA need whose command doesn't exist stops the plan (it was a
  // warning; the build then ran an hour and parked at QA). `ctx.qaCommands`: the integration
  // branch's qa_command levels (unknown: no rule).
  if (Array.isArray(ctx.qaCommands)) {
    const missing = missingQaCommands(text, ctx.qaCommands, ctx.evidence);
    if (missing.length) out.push({ code: 'qa-command-missing', why: `its QA needs name commands that don't exist yet (${[...new Set(missing.map((m) => m.name))].join(', ').slice(0, 200)}): add them to .mirai/config.toml, or answer the QA needs row with none` });
  }
  if (!ctx.start) return out;
  // Unit 58j (T2): what the start signature covers doesn't wait. A dependency makes any plan high risk
  // (21a), so that reason goes with it; a high-risk ticket has no start signature at all.
  const left = out.filter((w) => !startCovers(ctx.start, w));
  return deps.length && !left.some((w) => w.code === 'dependency') ? left.filter((w) => w.code !== 'high-risk') : left;
}
