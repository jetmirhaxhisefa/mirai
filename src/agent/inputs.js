import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { INPUT_LIMITS } from '../launch/strict.js';
import { fitInputs, RANK } from './fit.js';
import { sameKey } from '../lint/checks.js';
import { readFrontmatter } from '../lint/frontmatter.js';
import { TICKET_ID } from '../status/ticket-file.js';
import { blobAt, catBlobs, lsTree } from '../store/git.js';
import { documentApproval } from '../documents/approval.js';
import { adrSettings, listAdrs, treeReader } from '../adr/adr.js';
import { adrInputs } from '../adr/context.js';
import { readJournal } from '../store/journal.js';
import { loneTicketPath } from '../store/connectors/lone.js';
import { lintText, projectOf } from '../lint/lint.js';
import { CONTEXT_DIR, contextKindOf } from '../lint/context.js';

// The input folder for a ticket's launch (unit 21a; R3-C3, 15a). Everything comes from one commit
// of the integration branch, the trust root's own (D-54), never the work tree: a branch can't plant
// an input, and an edit you haven't merged isn't one. What's given, in order, until the cap:
// the ticket, the plan template, its epic, the ADRs it's governed by, the documents that define
// what it covers (an FR or AC id in their text), the project's conventions (unit 56b: the context
// conventions-<service>.md first, then a root CONTRIBUTING.md or CONVENTIONS.md), and the plans of its
// epic's other tickets, from the store. `index.json` names every file, where it came from and what
// was left out: past the launch's bytes (4 MiB; unit 58h: no file count) a file is left out whole and
// named, lowest priority first (src/agent/fit.js), never cut.

const DOC_MAX = 1024 * 1024;
const SCAN_MAX = 5000;
const SCAN_BYTES = 64 * 1024 * 1024;
// What a ticket's own fields may hold here: anything else is left out, and named (21a review).
const DOC_ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const AC_ID = /^AC-[A-Za-z0-9][A-Za-z0-9._-]{0,63}?\.[0-9]+$/;
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const ids = (v) => (Array.isArray(v) ? v : []).filter((x) => typeof x === 'string');
const TICKET_TYPES = ['story', 'bug'];
const CONVENTIONS = ['CONTRIBUTING.md', 'CONVENTIONS.md'];
// Unit 56b (B1, Q-1 A): every .mirai/context/conventions-<service>.md together takes at most this.
export const CONTEXT_CONVENTIONS_MAX = 128 * 1024;
// The name a context conventions file has in a launch's input folder.
export const CONTEXT_CONVENTIONS_FILE = /^context-conventions-[a-z0-9][a-z0-9-]*\.md$/;

const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, hint });

// An input file's name from a document id: lower-case, the characters 15a allows.
const fileName = (prefix, id) => `${prefix}-${String(id).toLowerCase().replace(/[^a-z0-9._-]/g, '-').slice(0, 50)}.md`;

// The documents under the docs root at `commit`: [{ path, sha, text, fm }] (fm null when it has
// none or it can't be read). Links and large files are left out, as the lint leaves them.
export function documentsAt(root, commit, docsRoot, env) {
  const entries = (lsTree(root, commit, docsRoot, env, { recursive: true, sizes: true }) ?? [])
    .filter((e) => e.type === 'blob' && e.mode !== '120000' && e.path.endsWith('.md') && e.size !== null && e.size <= DOC_MAX);
  const total = entries.reduce((n, e) => n + e.size, 0);
  // Past the scan's budget, refused rather than read in part: a ticket must never go unseen.
  if (entries.length > SCAN_MAX || total > SCAN_BYTES) throw fail(`${docsRoot}/ holds ${entries.length} documents (${Math.round(total / 1024 / 1024)} MiB); MIRAI reads at most ${SCAN_MAX} (${SCAN_BYTES / 1024 / 1024} MiB) to find a ticket's inputs`, 'docs-too-large');
  const blobs = catBlobs(root, entries.map((e) => e.sha), env, { maxBytes: DOC_MAX, maxTotal: total + 1024 });
  return entries.flatMap((e) => {
    const bytes = blobs.get(e.sha);
    if (!bytes) return [];
    const text = bytes.toString('utf8');
    let fm = null;
    try {
      fm = readFrontmatter(text)?.value ?? null;
    } catch {
      fm = null;
    }
    return [{ path: e.path, sha: e.sha, bytes, text, fm }];
  });
}

// The ticket's own ACs (AC-<id>.n, bullets in its body) then its covers_ac: what the plan proves.
export function ticketAcs(ticket) {
  const own = [];
  const id = ticket.fm.id;
  const bullet = new RegExp(`^\\s*[-*]\\s+(AC-${escapeRe(String(id))}\\.[0-9]+)\\b`, 'gim');
  for (const m of ticket.text.matchAll(bullet)) if (AC_ID.test(m[1]) && !own.includes(m[1])) own.push(m[1]);
  // Only well-formed ids: they go into the plan's frontmatter, which your approval covers.
  const covered = ids(ticket.fm.covers_ac).filter((ac) => AC_ID.test(ac) && !own.includes(ac));
  return [...own, ...covered];
}

// Unit 51f (pilot F66): the criteria QA checks on the running app: the ticket's own (AC-<id>.n),
// whose text is in the ticket. Its `covers_ac` (PRD criteria, no text there) are traced, not tested:
// handed to QA as bare ids they came back `unclear-ac` and parked every such ticket. A ticket with
// no criterion of its own keeps the list it has.
export function behaviourAcs(acs, ticketId) {
  const own = acs.filter((ac) => ac.startsWith(`AC-${ticketId}.`));
  return own.length ? own : acs;
}

// { inputs: { name: text }, index, ticket: { id, path, fm, text, bytes }, commit }. `config`: the trust
// root's; `store`: where sibling plans are; `template`: the plan template's text.
// `approved(id)`: whether a sibling's plan carries your approval; only those are given.
// `plan` (unit 21b, the build): the approved plan's verified text. Then the inputs are the plan,
// the sole source of truth (design/01 §7), the ticket and the conventions only.
// Unit 62b (Scope 6): the approved technical note of the ticket's initiative, read at `commit` (the
// integration branch's), approved by your signed line as it is there: { path, text, id } or null.
export function approvedTechNote(o) {
  return approvedDesignDoc({ ...o, type: 'tech-note' });
}

// Unit 63 (Scope 8): the approved LLD of the ticket's initiative, the same way.
export function approvedLld(o) {
  return approvedDesignDoc({ ...o, type: 'lld' });
}

// Unit 62 (Scope 6): the approved HLD of the ticket's initiative, the same way.
export function approvedHld(o) {
  return approvedDesignDoc({ ...o, type: 'hld' });
}

function approvedDesignDoc({ root, env, commit, docsRoot, ticketPath, store, type }) {
  const rel = ticketPath.startsWith(`${docsRoot}/`) ? ticketPath.slice(docsRoot.length + 1).split('/') : [];
  if (!(rel.length > 2 && rel[1] === 'tickets')) return null;
  const path = `${docsRoot}/${rel[0]}/${type}.md`;
  const bytes = blobAt(root, commit, path, env, { maxBytes: DOC_MAX });
  if (!bytes) return null;
  let fm = null;
  try {
    fm = readFrontmatter(bytes)?.value ?? null;
  } catch {
    fm = null;
  }
  if (fm?.type !== type || typeof fm.id !== 'string') return null;
  if (!store || !documentApproval(store, fm.id, bytes).approved) return null;
  return { path, text: bytes.toString('utf8'), id: fm.id };
}

// Unit 51j (F98, F113): a lone ticket gets there through its own docs merge request; any other
// ticket with its initiative's. Unit 57 (57-51, F181): since 56d-11, `mirai run` lands an approved
// lone ticket's docs itself, so the hint names it.
export function noTicketHint(store, ticketId, docsRoot) {
  try {
    if (store && loneTicketPath(readJournal(store).events, ticketId, docsRoot)) return `mirai run ${ticketId} (it lands the approved lone ticket's docs on the integration branch itself, then builds it)`;
  } catch {
    // the generic hint
  }
  return 'merge the approved ticket into the integration branch first (an initiative\'s tickets: mirai docs publish <initiative>, then mirai docs merge <initiative>)';
}

// Unit 56b (B1; Q-1 A, Q-2 B): every .mirai/context/conventions-<service>.md on the integration
// branch's commit, the same commit as the other inputs: { given: [{ name, path, why, text }],
// leftOut: [{ path, why }] }. Being on that commit is what counts: a human merged it there, so no
// approval in this store is asked for. The bytes come from the commit, never the work tree: a file
// only on a feature branch, or only on disk, isn't one. Each one passes the context lint (a pure
// text check, `approving: false`): a file with an error is left out and named with its first
// error; a warning doesn't leave it out. Sorted by name, up to CONTEXT_CONVENTIONS_MAX together;
// past it, a file is left out whole, and named.
export function contextConventionsAt({ root, env, commit, config, registry, max = CONTEXT_CONVENTIONS_MAX }) {
  const given = [];
  const leftOut = [];
  const entries = (lsTree(root, commit, `${CONTEXT_DIR}/`, env, { sizes: true }) ?? [])
    .filter((e) => e.path.startsWith(`${CONTEXT_DIR}/`) && contextKindOf(e.path.slice(CONTEXT_DIR.length + 1))?.type === 'conventions')
    .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  let total = 0;
  const project = projectOf(config);
  for (const e of entries) {
    const base = e.path.slice(CONTEXT_DIR.length + 1);
    if (e.type !== 'blob' || e.mode === '120000') {
      leftOut.push({ path: e.path, why: 'not a regular file' });
      continue;
    }
    if (e.size === null || e.size > DOC_MAX) {
      leftOut.push({ path: e.path, why: `larger than ${DOC_MAX / 1024 / 1024} MiB` });
      continue;
    }
    if (total + e.size > max) {
      leftOut.push({ path: e.path, why: `over the conventions cap (${max / 1024} KiB together)`, bytes: e.size });
      continue;
    }
    const bytes = catBlobs(root, [e.sha], env, { maxBytes: DOC_MAX, maxTotal: DOC_MAX + 1024 }).get(e.sha);
    if (!bytes) {
      leftOut.push({ path: e.path, why: 'it can\'t be read' });
      continue;
    }
    const text = bytes.toString('utf8');
    let fm = null;
    try {
      fm = readFrontmatter(text)?.value ?? null;
    } catch {
      fm = null;
    }
    const errors = lintText(text, { source: e.path, registry, project, approving: false }).filter((p) => p.severity === 'error');
    if (errors.length === 0 && fm?.type !== 'conventions') errors.push({ code: 'type', line: 1, reason: 'its type isn\'t conventions' });
    if (errors.length) {
      const p = errors[0];
      leftOut.push({ path: e.path, why: `it fails the context lint: line ${p.line ?? 1}: ${p.code}: ${String(p.reason ?? '').slice(0, 160)}` });
      continue;
    }
    total += e.size;
    given.push({ name: `context-${base}`, path: e.path, why: 'the project\'s rules, on the integration branch: the developer follows them, the reviewer checks the change against them', text });
  }
  return { given, leftOut };
}

// Unit 56b (B1): the context conventions files a launch's input folder holds, sorted.
export const conventionNames = (inputs) => Object.keys(inputs ?? {}).filter((n) => CONTEXT_CONVENTIONS_FILE.test(n)).sort();

// Unit 56b (B1, 56b-2): the prompt's lines that name them, for the step: [] when there are none.
// A broken rule is never a blocking finding: a convention bullet has no id MIRAI checks.
// A prompt with them appended, from the launch's own input files (a fix round's many prompts, a
// review lens's: the blind hunter's files have none, so its prompt doesn't change).
export const withConventions = (prompt, inputs, step) => [prompt, ...conventionLines(conventionNames(inputs), step)].join('\n');

export function conventionLines(names, step) {
  if (!names.length) return [];
  const list = names.join(', ');
  const head = `${list} ${names.length === 1 ? 'is' : 'are'} the project's conventions, merged into the integration branch: its rules for code. A rule tagged (enforced by <check>) is that named check; a (judgment) rule is yours to keep, with its example.`;
  if (step === 'plan') return [`${head} Plan code that follows every rule. A rule the ticket can't follow: name it in Design notes, with why.`];
  if (step === 'review') return [`${head} Check the change against every rule. A change that breaks one is a \`should-fix\` finding, category \`convention\`, with file and line, its claim quoting the rule; never \`blocking\`, since a rule is no basis.`];
  return [`${head} Follow every rule in the code you write. A rule you couldn't follow: say in your handover's summary which one, and why.`];
}

export function planInputs({ root, env, commit, ticketId, config, store, template = '', limits = INPUT_LIMITS, approved = () => false, plan = null, extra = [], adrContext = plan === null, registry = null }) {
  const docsRoot = config.docs?.root ?? 'docs/mirai';
  const docs = documentsAt(root, commit, docsRoot, env);
  const byId = (id) => docs.filter((d) => d.fm && sameKey(d.fm.id, id));
  const found = byId(ticketId).filter((d) => TICKET_TYPES.includes(d.fm.type));
  // Unit 42b: an investigation has no plan or build; it runs as mirai investigate.
  if (found.length === 0 && byId(ticketId).some((d) => d.fm.type === 'investigation')) throw fail(`${ticketId} is an investigation: research and a written finding, with no code merge, so it has no plan`, 'investigation-not-yet', `run it: mirai investigate ${ticketId} (or mirai run ${ticketId})`);
  if (found.length === 0) throw fail(`there's no ticket ${ticketId} under ${docsRoot}/ on the integration branch (${commit.slice(0, 12)})`, 'no-ticket', noTicketHint(store, ticketId, docsRoot));
  if (found.length > 1) throw fail(`${found.length} documents on the integration branch have the id ${ticketId}: ${found.map((d) => d.path).join(', ')}`, 'duplicate-ticket');
  const ticket = found[0];

  // Candidates in order of need; each { name, path, why, text }. One file per path; two paths
  // whose names clean up the same get a number, never one lost.
  const wanted = [];
  // Unit 58h (58h-1): each with its rank (src/agent/fit.js), for the one fitter.
  const want = (name, path, why, text, rank) => {
    if (wanted.some((w) => w.path === path)) return;
    let n = name;
    for (let i = 2; wanted.some((w) => w.name === n); i++) n = name.replace(/\.md$/, `-${i}.md`);
    wanted.push({ name: n, path, why, text, rank });
  };
  if (plan !== null) want('plan.md', `store: tickets/${ticket.fm.id}/plan.md`, 'the approved plan: the sole source of truth', plan, RANK.required);
  want('ticket.md', ticket.path, 'the ticket', ticket.text, RANK.required);
  if (plan === null) want('plan-template.md', 'MIRAI: templates/plan.md', 'the plan template to fill', template, RANK.required);
  const missing = [];
  const fm = ticket.fm;
  for (const key of ['epic', 'governed_by', 'covers_fr', 'covers_ac']) {
    const v = fm[key];
    const bad = v === undefined ? [] : key === 'epic' ? (typeof v === 'string' && DOC_ID.test(v) ? [] : [v]) : Array.isArray(v) ? v.filter((x) => typeof x !== 'string' || !(key === 'covers_ac' ? AC_ID : DOC_ID).test(x)) : [v];
    for (const b of bad) missing.push({ id: String(b).slice(0, 80), why: `the ticket's ${key} holds something that isn't an id` });
  }
  const epicId = typeof fm.epic === 'string' && DOC_ID.test(fm.epic) ? fm.epic : null;
  const forPlan = plan === null;
  if (forPlan && epicId) {
    const epic = byId(epicId)[0];
    if (epic) want('epic.md', epic.path, `its epic, ${epicId}`, epic.text, RANK.epic);
    else missing.push({ id: epicId, why: 'its epic is not on the integration branch' });
  }
  // Unit 61: the project's ADR folder at the same commit; an accepted ADR there comes with the ADR
  // context below, any other one it names here.
  const adrSet = forPlan || adrContext ? listAdrs(treeReader({ lsTree, catBlobs }, root, commit, env), adrSettings(config)) : [];
  for (const adr of forPlan ? ids(fm.governed_by).filter((x) => DOC_ID.test(x)) : []) {
    const inFolder = adrSet.find((a) => sameKey(a.id, adr));
    if (inFolder?.status === 'accepted' && adrContext) continue;
    const d = byId(adr)[0];
    if (d) want(fileName('adr', adr), d.path, `governed_by ${adr}`, d.text, RANK.adrNamed);
    else if (inFolder) want(fileName('adr', adr), inFolder.path, `governed_by ${adr} (${inFolder.status})`, inFolder.text, RANK.adrNamed);
    else missing.push({ id: adr, why: 'governed_by names a document that is not on the integration branch' });
  }
  // Unit 51f (rehearsal): FR-1 and AC-FR-1.1 are numbered per initiative, so a ticket in an
  // initiative's folder reads them from that folder (its PRD first), never another initiative's.
  const home = ticket.path.startsWith(`${docsRoot}/`) ? ticket.path.slice(docsRoot.length + 1).split('/') : [];
  const folder = home.length > 2 && home[1] === 'tickets' ? `${docsRoot}/${home[0]}/` : null;
  const own = folder ? docs.filter((x) => x.path.startsWith(folder)) : [];
  const rank = (x) => (x.fm?.type === 'prd' ? 0 : x.fm?.type === 'epic' ? 2 : 1);
  const defining = [...own].sort((a, b) => rank(a) - rank(b));
  for (const ref of forPlan ? [...ids(fm.covers_fr).filter((x) => DOC_ID.test(x)), ...ids(fm.covers_ac).filter((x) => AC_ID.test(x))] : []) {
    const word = new RegExp(`(^|[^A-Za-z0-9-])${escapeRe(ref)}($|[^A-Za-z0-9])`);
    const d = (own.some((x) => x.fm?.type === 'prd') ? defining : docs).find((x) => x !== ticket && x.fm && !TICKET_TYPES.includes(x.fm.type) && x.fm.type !== 'plan' && word.test(x.text));
    if (d) want(fileName('doc', d.fm.id ?? d.path), d.path, `defines ${ref}`, d.text, RANK.epic);
    else missing.push({ id: ref, why: 'no document on the integration branch defines it' });
  }
  // Unit 56b (B1): the signed rules setup wrote, .mirai/context/conventions-<service>.md, before the
  // root files, so at the cap they win. Only with `registry` (plan, build, fix, review): the lint
  // needs it.
  if (registry) {
    const c = contextConventionsAt({ root, env, commit, config, registry });
    for (const x of c.given) want(x.name, x.path, x.why, x.text, RANK.context);
    missing.push(...c.leftOut);
  }
  const conventions = lsTree(root, commit, '.', env, { sizes: true }) ?? [];
  for (const name of CONVENTIONS) {
    const e = conventions.find((x) => x.path === name && x.type === 'blob' && x.mode !== '120000' && x.size <= DOC_MAX);
    if (e) {
      const bytes = catBlobs(root, [e.sha], env, { maxBytes: DOC_MAX, maxTotal: DOC_MAX + 1024 }).get(e.sha);
      if (bytes) want(fileName('conventions', name.replace(/\.md$/, '')), name, 'the project\'s conventions', bytes.toString('utf8'), RANK.conventions);
    }
  }
  if (forPlan && epicId) {
    // Only ids that are store folder names (an id comes from a document, not from MIRAI), and only
    // plans you approved: a rejected or parked one is no example.
    const siblings = docs.filter((d) => d !== ticket && d.fm && TICKET_TYPES.includes(d.fm.type) && sameKey(d.fm.epic, epicId) && TICKET_ID.test(d.fm.id ?? '')).map((d) => d.fm.id).sort();
    for (const id of siblings.filter((x) => approved(x))) {
      let text;
      try {
        text = readFileSync(join(store.dir, 'tickets', id, 'plan.md'), 'utf8');
      } catch {
        continue;
      }
      want(fileName('plan', id), `store: tickets/${id}/plan.md`, `the plan of ${id}, in the same epic`, text, RANK.sibling);
    }
  }

  // Unit 61 (decision 5): for the plan and the review, the ADR index and the accepted ADRs that
  // touch the ticket (its initiative, the FRs it covers, governed_by, the components it or its plan
  // names) and the last three, from the same commit. Before the conventions and sibling plans.
  if (adrContext) {
    const adrs = adrSet;
    const rel = ticket.path.startsWith(`${docsRoot}/`) ? ticket.path.slice(docsRoot.length + 1).split('/') : [];
    const initiative = rel.length > 2 && rel[1] === 'tickets' ? rel[0] : null;
    const named = ids(fm.governed_by).map((x) => x.toLowerCase());
    for (const x of adrInputs(adrs, { initiative, ids: ids(fm.covers_fr), governedBy: ids(fm.governed_by), text: `${ticket.text}\n${plan ?? ''}` })) want(x.name, x.from, x.why, x.text, named.some((id) => x.name === `adr-${id.replace(/[^a-z0-9._-]/g, '-')}.md`) ? RANK.adrNamed : RANK.adrOther);
  }
  // Unit 62b: the approved technical note, for the plan (its decisions to cite) and the review (its
  // decisions to check the code against).
  if (adrContext) {
    const note = approvedTechNote({ root, env, commit, docsRoot, ticketPath: ticket.path, store });
    if (note) want('tech-note.md', note.path, `the approved technical note ${note.id}: its Decisions (D-n) hold for this ticket`, note.text, RANK.design);
    // Unit 62: on full, the approved HLD: its components, flows, conventions and Decisions hold.
    const hld = approvedHld({ root, env, commit, docsRoot, ticketPath: ticket.path, store });
    if (hld) want('hld.md', hld.path, `the approved HLD ${hld.id}: its components, flows, conventions table and Decisions (D-n) hold for this ticket`, hld.text, RANK.design);
    // Unit 63: the approved LLD: the exact shapes (C-n contracts, S-n schema changes) the ticket's
    // \`uses\` names are built as it says.
    const lld = approvedLld({ root, env, commit, docsRoot, ticketPath: ticket.path, store });
    if (lld) want('lld.md', lld.path, `the approved LLD ${lld.id}: the names, contracts (C-n), schema changes (S-n) and failures the ticket's uses names hold exactly`, lld.text, RANK.design);
  }
  // Unit 30c: files the caller adds (your review notes, your own work): your words, never left out.
  for (const x of extra) want(x.name, x.from, x.why, x.text, RANK.required);
  // Unit 58h (58h-1): one fit, index.json included: what doesn't fit is left out whole, and named,
  // lowest priority first. There is no file count; the bytes are the step's (`limits.bytes`).
  const fit = fitInputs(wanted.map((w) => ({ name: w.name, from: w.path, why: w.why, text: w.text, rank: w.rank })), { bytes: limits.bytes ?? INPUT_LIMITS.bytes, index: { schema: 'mirai-inputs/1', ticket: ticket.fm.id, commit, left_out: missing } });
  const { inputs, index } = fit;
  const ranks = Object.fromEntries(wanted.map((w) => [w.name, w.rank]));
  return { inputs, index, ranks, ticket: { id: ticket.fm.id, path: ticket.path, fm: ticket.fm, text: ticket.text, bytes: ticket.bytes }, commit };
}
