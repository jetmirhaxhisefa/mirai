import { codeHash } from '../proofs/hash.js';
import { changedNames, commitOf, fetchObjects, firstParentsWithParents, isAncestor, mergeBase, mergeTreeOf, rangeCommits, remoteRef, revList, treeOf } from '../store/git.js';
import { allTicketFacts } from '../store/journal.js';
import { hostWords } from '../ship/words.js';
import { reviewTimeOf } from '../review/review-time.js';
import { decide } from '../util/glob.js';

// M1, the acceptance rate (unit 29a, Jet's decision 2; D-38): of the MRs MIRAI opened, how many you
// merged as they were. It compares the code, not the commits: the MR's final head and MIRAI's last
// push each get the proofs' code hash (unit 25a), taken from where each meets the integration
// branch as it was just before the merge. GitHub's "Update branch" and a clean rebase keep the
// hash; a change only outside `gate.code_paths` (docs, records) isn't an edit.
//   merged as is: merged, the same code hash as MIRAI's last push
//   edited:       merged, a different code hash
//   handed-back:  merged after you took the branch (handover or handback): a person's code went in
//   closed:       closed without merge
//   unknown:      merged, but the MR's head or merge commit can't be read (named, left out of the rate)
// Unit 56 (56-10, C6): an epic ticket's "MIRAI's code" is its land (`landed.code_hash`, its head);
// it is `edited` when a commit on the epic branch that no land or clean sync accounts for (a
// foreign commit, or the merge of a conflict you resolved and accepted) changed one of its files
// before the epic merged; else as is. A land is never a merge: only `mr_merged` into the
// integration branch counts. Unit 56 (56-35, C7, F63): `handed-back` counts as not merged as is.

export const M1_CLASSES = Object.freeze(['as-is', 'edited', 'handed-back', 'closed', 'unknown']);
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;

// An MR's head ref on the host, for a merge recorded before unit 29a.
export const mrHeadRef = (hostName, number) => (hostName === 'gitlab' ? `refs/merge-requests/${number}/head` : `refs/pull/${number}/head`);

// Unit 56 (C7): the ticket was handed over to you, or handed back, before its merge.
export function handedBefore(events, ticket, mergeSeq = null) {
  return (events ?? []).some((e) => (e.type === 'ticket_handed_over' || e.type === 'ticket_handed_back') && e.ticket === ticket && (mergeSeq === null || mergeSeq === undefined || e.seq < mergeSeq));
}

// One ticket's class: { ticket, class, why?, mr?, epic?, land? }. `facts`: allTicketFacts's for the
// ticket. `host` (optional): { name, pushUrl, helper, ca } to read a head the journal doesn't have.
// `events` (unit 56, optional): the journal, for the hand-overs (C7) and an epic ticket's land (C6);
// without it an epic ticket is unknown.
export function classifyTicket({ root, env, ticket, facts, codePaths, integration, host = null, words = hostWords(host?.name ?? null), events = null }) {
  const term = words.long;
  const mr = facts.url ? { number: facts.number ?? null, url: facts.url } : facts.number ? { number: facts.number, url: null } : null;
  const out = (cls, why) => ({ ticket, class: cls, ...(why ? { why } : {}), ...(mr ? { mr } : {}) });
  if (facts.mr === 'closed') return out('closed');
  if (facts.mr !== 'merged') return null;
  // Unit 56 (56-10): a land into the epic branch is not your merge; the epic's merge is.
  if (facts.mergedInto === 'epic' && !facts.epicMerged) return null;
  if (events && handedBefore(events, ticket, facts.mergeSeq ?? null)) return { ...out('handed-back'), ...(facts.epic ? { epic: facts.epic } : {}) };
  if (facts.mergedInto === 'epic') return { ...out('unknown', 'its epic merged before MIRAI recorded each ticket\'s merge (unit 53)'), epic: facts.epic };
  if (facts.epic) return classifyEpicTicket({ root, env, ticket, facts, codePaths, events, out });
  const pushed = facts.lastPush;
  if (!pushed || !SHA.test(pushed)) return out('unknown', 'MIRAI has no push of its own on record for it');
  let head = facts.finalHead ?? null;
  if (!head && host && facts.number) {
    try {
      head = remoteRef(root, host.pushUrl, mrHeadRef(host.name, facts.number), env, { helper: host.helper ?? null, ca: host.ca ?? null });
    } catch {
      head = null;
    }
  }
  if (!head) return out('unknown', host ? `the host doesn't name the ${term}'s final head` : `the ${term}'s final head isn't on record; mirai report --m1 reads it from the host`);
  // The quick answer: the MR merged exactly what MIRAI pushed.
  if (head === pushed) return out('as-is');
  if (!commitOf(root, head, env) && host && facts.number) {
    try {
      fetchObjects(root, host.pushUrl, mrHeadRef(host.name, facts.number), env, { helper: host.helper ?? null, ca: host.ca ?? null });
    } catch {
      // stays missing; said below
    }
  }
  if (!commitOf(root, head, env)) return out('unknown', `the ${term}'s head ${head.slice(0, 7)} isn't in this clone${host ? '' : '; mirai report --m1 fetches it'}`);
  if (!commitOf(root, pushed, env)) return out('unknown', `MIRAI's push ${pushed.slice(0, 7)} isn't in this clone`);
  // The merge commit: the host's, or the integration branch's merge whose parents include the head.
  let merged = facts.mergeSha && commitOf(root, facts.mergeSha, env) ? facts.mergeSha : null;
  if (!merged) {
    const list = firstParentsWithParents(root, `${head}..${integration}`, env) ?? [];
    merged = list.find((c) => c.parents.slice(1).includes(head))?.sha ?? null;
  }
  if (!merged) return out('unknown', facts.mergeSha ? `the merge commit ${facts.mergeSha.slice(0, 7)} isn't in this clone: pull ${integration}` : `no merge of ${head.slice(0, 7)} on ${integration} here: pull ${integration}, or it was squashed before MIRAI recorded merges (unit 29a)`);
  const before = commitOf(root, `${merged}^1`, env);
  if (!before) return out('unknown', `${merged.slice(0, 7)} has no parent`);
  const hashOf = (tip) => {
    const base = mergeBase(root, tip, before, env);
    return base ? codeHash({ root, env, base, head: tip, codePaths }).hash : null;
  };
  const a = hashOf(pushed);
  const b = hashOf(head);
  if (!a || !b) return out('unknown', 'the code hash couldn\'t be taken (no common history with the integration branch)');
  return out(a === b ? 'as-is' : 'edited');
}

// Unit 56 (56-10, C6): an epic ticket, merged with its epic. MIRAI's code is its land (`landed`:
// parent..head, `code_hash`); the epic branch from the land to the epic merge's second parent is
// walked. Skipped: every landed commit of the epic (MIRAI's, for this or another ticket), commits
// the integration branch already had, and merges whose tree is git's own merge of their parents (a
// land or a clean sync). Anything else that changed one of the ticket's code files is an edit: a
// commit no land or sync accounts for, or the merge of a conflict you resolved (the files it made
// differ from both parents).
function classifyEpicTicket({ root, env, ticket, facts, codePaths, events, out }) {
  const tag = (r) => ({ ...r, epic: facts.epic });
  if (!events) return tag(out('unknown', 'an epic ticket is read with its land: mirai metrics --m1'));
  const lands = events.filter((e) => e.type === 'landed' && e.epic === facts.epic && (facts.mergeSeq === undefined || e.seq < facts.mergeSeq));
  const land = lands.filter((e) => e.ticket === ticket).at(-1);
  if (!land) return tag(out('unknown', `no land of ${ticket} into ${facts.epic} is on record`));
  const landInfo = { land: { head: land.head, code_hash: land.code_hash } };
  const merged = facts.mergeSha && commitOf(root, facts.mergeSha, env) ? facts.mergeSha : null;
  if (!merged) return { ...tag(out('unknown', facts.mergeSha ? `the epic's merge commit ${facts.mergeSha.slice(0, 7)} isn't in this clone: pull the integration branch` : 'the epic\'s merge commit isn\'t on record')), ...landInfo };
  const tip = commitOf(root, `${merged}^2`, env);
  const before = commitOf(root, `${merged}^1`, env);
  if (!tip || !before) return { ...tag(out('unknown', `${merged.slice(0, 7)} isn't a merge of the epic branch`)), ...landInfo };
  if (!commitOf(root, land.head, env) || !commitOf(root, land.parent, env)) return { ...tag(out('unknown', `the land ${land.head.slice(0, 7)} isn't in this clone`)), ...landInfo };
  const isCode = (p) => !p.startsWith('.mirai/') && (decide(codePaths ?? ['**'], p)?.included ?? false);
  let files;
  try {
    files = new Set(changedNames(root, land.parent, land.head, env).filter(isCode));
  } catch {
    return { ...tag(out('unknown', 'the land\'s files couldn\'t be read')), ...landInfo };
  }
  if (!files.size) return { ...tag(out('as-is')), ...landInfo };
  const mirai = new Set();
  for (const l of lands) {
    mirai.add(l.head);
    for (const sha of revList(root, `${l.parent}..${l.head}`, env) ?? []) mirai.add(sha);
  }
  const commits = rangeCommits(root, `${land.head}..${tip}`, env);
  if (!commits) return { ...tag(out('unknown', 'git can\'t list the epic branch\'s commits')), ...landInfo };
  const names = (a, b) => {
    try {
      return changedNames(root, a, b, env);
    } catch {
      return null;
    }
  };
  for (const c of [...commits].reverse()) {
    if (mirai.has(c.sha) || !c.parents.length) continue;
    if (isAncestor(root, c.sha, before, env)) continue;
    let touched;
    if (c.parents.length >= 2) {
      const [a, b] = c.parents;
      const m = mergeTreeOf(root, a, b, env);
      if (m?.clean && m.tree === treeOf(root, c.sha, env)) continue;
      const fromA = names(a, c.sha);
      const fromB = new Set(names(b, c.sha) ?? []);
      touched = fromA === null ? null : fromA.filter((p) => fromB.has(p));
    } else touched = names(c.parents[0], c.sha);
    if (touched === null) return { ...tag(out('unknown', `${c.sha.slice(0, 7)}'s files couldn't be read`)), ...landInfo };
    const hit = touched.find((p) => files.has(p));
    if (hit) return { ...tag(out('edited', `${c.sha.slice(0, 7)} on the epic branch changed ${hit}`)), ...landInfo };
  }
  return { ...tag(out('as-is')), ...landInfo };
}

// Every ticket with a merged or closed MR, classified, and the rate.
export function m1({ root, env, events, codePaths, integration, host = null, tickets = null, words = hostWords(host?.name ?? null) }) {
  const facts = allTicketFacts(events);
  // Unit 56 (C7, F63): a ticket handed over to you or handed back before its merge is
  // `handed-back` (classifyTicket, with the events): a person's code went in, so not as is.
  const rows = [];
  for (const [ticket, f] of facts) {
    if (tickets && !tickets.includes(ticket)) continue;
    const r = classifyTicket({ root, env, ticket, facts: f, codePaths, integration, host, words, events });
    if (r) rows.push(r);
  }
  rows.sort((x, y) => (x.ticket < y.ticket ? -1 : x.ticket > y.ticket ? 1 : 0));
  attachReviewTimes(rows, events, (t) => facts.get(t)?.mr === 'merged');
  return { rows, rate: m1Rate(rows) };
}

// Unit 48: each merged MR's review time in mirai review-mr (null: none timed, incomplete). Unit 56
// (C5, R2): an epic ticket with no review of its own was reviewed with its epic (`with`).
export function attachReviewTimes(rows, events, merged) {
  for (const row of rows) {
    if (!merged(row.ticket)) continue;
    const rt = reviewTimeOf(events, row.ticket);
    const et = !rt && row.epic ? reviewTimeOf(events, row.epic) : null;
    row.review_time = rt ? { seconds: rt.seconds, sessions: rt.sessions } : et ? { seconds: et.seconds, sessions: et.sessions, with: row.epic } : null;
  }
  return rows;
}

// { merged, asIs, edited, handedBack, closed, unknown, rate } — rate is as-is of merged (unknown left
// out), or null. Unit 56 (C7): handed-back is merged and not as is.
export function m1Rate(rows) {
  const n = (c) => rows.filter((r) => r.class === c).length;
  const asIs = n('as-is');
  const edited = n('edited');
  const handedBack = n('handed-back');
  const merged = asIs + edited + handedBack;
  return { merged, asIs, edited, handedBack, closed: n('closed'), unknown: n('unknown'), rate: merged ? asIs / merged : null };
}

export function m1Line(rate, words = hostWords(null)) {
  if (rate.merged === 0 && rate.closed === 0) return `M1: no merged or closed ${words.short} yet${rate.unknown ? ` (${rate.unknown} unknown)` : ''}`;
  const pct = rate.rate === null ? '' : ` (${Math.round(rate.rate * 100)}%)`;
  return `M1: ${rate.asIs} of ${rate.merged} merged as is${pct} · ${rate.edited} edited${rate.handedBack ? ` · ${rate.handedBack} handed back` : ''} · ${rate.closed} closed${rate.unknown ? ` · ${rate.unknown} unknown` : ''}`;
}

// Unit 56 (56-10): the MRs merged, from M1's rows: an epic's tickets are one MR (the epic's), any
// other ticket its own. Closed rows aren't merges. [{ key, epic, tickets: [..] }].
export function mergedMrs(rows) {
  const out = new Map();
  for (const r of rows) {
    if (r.class === 'closed') continue;
    const key = r.epic ?? r.ticket;
    if (!out.has(key)) out.set(key, { key, epic: r.epic ?? null, tickets: [] });
    out.get(key).tickets.push(r.ticket);
  }
  return [...out.values()];
}
