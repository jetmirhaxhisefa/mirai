import { rmSync } from 'node:fs';
import { join } from 'node:path';

import { hostFor } from '../ship/host.js';
import { remotes } from '../store/git.js';
import { atomicWrite, ensurePrivateDir, readPrivateFile } from '../store/files.js';
import { allTicketFacts, appendEvent } from '../store/journal.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { judgedNow } from './marks.js';

// Unit 56d (56d-2; A.2): which judged tickets still owe your minutes. A ticket merged into the
// integration branch (by `mirai merge`, review-mr's merge, an epic's merge, or a merge on the host
// MIRAI recorded) with no `judged_time` line yet. A merge on the host is found from the facts MIRAI
// has, plus one host read for the open judged MRs (one list of the MRs merged since the oldest of
// them opened), cached 5 minutes, with a 10 s timeout. A failed read means "not asked yet", never
// a block. A merge it finds is recorded as MIRAI's `mr_merged` line, as review-mr does when the host
// says merged (and, for an epic's MR, as the epic merge does: each landed ticket, then `epic_merged`).

export const HOST_CACHE_MS = 5 * 60_000;
export const HOST_TIMEOUT_MS = 10_000;

const timed = (events, ticket) => events.some((e) => e.type === 'judged_time' && e.ticket === ticket);

// Judged tickets merged into the integration branch with no minutes yet, in key order.
export function owedTimes(events) {
  const facts = allTicketFacts(events);
  return [...judgedNow(events).keys()].filter((t) => {
    const f = facts.get(t);
    return f?.mr === 'merged' && f.mergedInto === 'integration' && !timed(events, t);
  }).sort();
}

// The open MRs a judged ticket waits on: a ticket's own MR, or its epic's MR once it landed there.
// [{ number, ticket } | { number, epic, tickets }].
export function judgedOpenMrs(events) {
  const judged = judgedNow(events);
  const facts = allTicketFacts(events);
  const out = [];
  for (const t of judged.keys()) {
    const f = facts.get(t);
    if (f?.mr === 'open' && Number.isInteger(f.number) && !timed(events, t)) out.push({ number: f.number, ticket: t, since: openedAt(events, (e) => e.ticket === t) });
  }
  const merged = new Set(events.filter((e) => e.type === 'epic_merged').map((e) => e.epic));
  const epicMrs = new Map();
  for (const e of events) if (e.type === 'mr_opened' && e.ticket === undefined && typeof e.item === 'string' && Number.isInteger(e.number)) epicMrs.set(e.item, e);
  for (const [epic, mr] of epicMrs) {
    if (merged.has(epic)) continue;
    const landed = [...new Set(events.filter((e) => e.type === 'landed' && e.epic === epic).map((e) => e.ticket))];
    if (!landed.some((t) => judged.has(t) && !timed(events, t))) continue;
    out.push({ number: mr.number, epic, tickets: landed, since: mr.ts ?? null });
  }
  return out;
}
const openedAt = (events, match) => events.filter((e) => e.type === 'mr_opened' && match(e)).at(-1)?.ts ?? null;

const cachePath = (store) => join(store.dir, 'judged', 'host.json');

// The numbers among `numbers` the host says were merged into `integration`: from the cache when it
// is under 5 minutes old and asked about the same MRs, else one host read. Null when it failed.
export function hostMergedNumbers({ store, io, numbers, since, integration, now = Date.now() }) {
  const want = [...new Set(numbers)].sort((a, b) => a - b);
  try {
    const c = JSON.parse(readPrivateFile(cachePath(store), { optional: true }) ?? 'null');
    if (c && now - c.at >= 0 && now - c.at < HOST_CACHE_MS && JSON.stringify(c.numbers) === JSON.stringify(want)) return { merged: c.merged, cached: true };
  } catch {
    // read again
  }
  let list;
  try {
    const trust = snapshot({ cwd: io.cwd, env: io.env });
    const config = trustedConfig(trust);
    const host = (io.hostOf ?? hostFor)({ config, remoteUrl: remotes(store.checkout, store.gitEnv).get('origin') ?? null, store, env: io.env, root: store.checkout });
    list = host.mergedMrs({ since, timeout: HOST_TIMEOUT_MS });
  } catch {
    return null;
  }
  const merged = (Array.isArray(list) ? list : []).filter((m) => want.includes(m.number) && (!m.base || m.base === integration)).map((m) => ({ number: m.number, mergeSha: /^[0-9a-f]{40}$/.test(m.mergeSha ?? '') ? m.mergeSha : null }));
  try {
    ensurePrivateDir(join(store.dir, 'judged'));
    atomicWrite(cachePath(store), `${JSON.stringify({ at: now, numbers: want, merged })}\n`);
  } catch {
    // no cache: read again next time
  }
  return { merged, cached: false };
}

// Unit 57 (F196): forgets the cached host read. Called where MIRAI tells you to merge on the host
// next (the edited-head refusal), so the next command reads the host again instead of a read made
// before your merge (up to HOST_CACHE_MS old). Never fails.
export function forgetHostMerges(store) {
  try {
    rmSync(cachePath(store), { force: true });
  } catch {
    // read again after HOST_CACHE_MS
  }
}

// Finds the merges on the host and records them. Returns the tickets recorded (a failed read: []).
export function seeJudgedHostMerges({ store, io, events, now = Date.now() }) {
  const open = judgedOpenMrs(events);
  if (!open.length) return [];
  let integration = store.branch;
  try {
    integration = trustedConfig(snapshot({ cwd: io.cwd, env: io.env })).git?.integration_branch ?? store.branch;
  } catch {
    // the store's branch
  }
  const since = open.map((o) => o.since).filter(Boolean).sort()[0] ?? null;
  const r = hostMergedNumbers({ store, io, numbers: open.map((o) => o.number), since, integration, now });
  if (!r) return [];
  const recorded = [];
  const latest = allTicketFacts(events);
  for (const m of r.merged) {
    for (const o of open.filter((x) => x.number === m.number)) {
      if (o.ticket) {
        if (latest.get(o.ticket)?.mr === 'merged') continue;
        appendEvent(store, { type: 'mr_merged', by: 'script', ticket: o.ticket, target: 'integration', ...(m.mergeSha ? { merge_sha: m.mergeSha } : {}) });
        recorded.push(o.ticket);
      } else {
        if (events.some((e) => e.type === 'epic_merged' && e.epic === o.epic)) continue;
        for (const t of o.tickets) {
          const land = events.filter((e) => e.type === 'landed' && e.ticket === t && e.epic === o.epic).at(-1);
          appendEvent(store, { type: 'mr_merged', by: 'script', ticket: t, target: 'integration', epic: o.epic, ...(land?.head ? { head: land.head } : {}), ...(m.mergeSha ? { merge_sha: m.mergeSha } : {}) });
          recorded.push(t);
        }
        appendEvent(store, { type: 'epic_merged', by: 'script', epic: o.epic });
      }
    }
  }
  return recorded;
}
