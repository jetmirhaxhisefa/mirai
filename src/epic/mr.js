import { decisionLines } from '../agent/decisions.js';
import { testReplacedWords, testsReplaced as testsReplaced0 } from '../agent/replace-tests.js';
import { autoApprovalOf } from '../run/autonomy.js';
import { hostWords, wordsOfHost } from '../ship/words.js';
import { checkProofs } from '../proofs/check.js';
import { deriveTicketState } from '../status/derive.js';
import { blobAt, changedNames, commitOf } from '../store/git.js';
import { appendEvent, ticketFacts } from '../store/journal.js';
import { readTicketStatus } from '../store/tickets.js';
import { protectionRules } from '../trust/protected.js';
import { trustedRegistry } from '../trust/snapshot.js';
import { matches } from '../util/glob.js';
import { epicTickets, epicTitle } from './flow.js';
import { reviewsOf } from '../agent/review.js';
import { reviewerName } from '../review/whole-change.js';

// Unit 53 (53-29; Jet's decision 2): your gate is one MR per epic, from the epic branch to the
// integration branch. MIRAI opens it after the first land and updates it after each land, sync and
// fix: one row per ticket (its MR, the landed head, the three proofs checked at that head, QA's
// criteria, whether you reviewed it, its fix rounds), the protected paths the tickets changed (with
// their approved plans: 53-9), the sync merges, and the tickets not landed. A draft until every
// ticket is integrated or dropped (Q-1 A), then ready. It never merges anything: `mirai merge
// <EPIC>` with your typed key does (53-30).

const plain = (s) => String(s ?? '').replace(/[\u0000-\u001f\u007f|<>`]/g, ' ').trim();

// The epic MR's facts from the journal: { number, url, head } of the latest one MIRAI opened.
export function epicMrFacts(events, epic) {
  const e = [...events].reverse().find((x) => x.type === 'mr_opened' && x.item === epic && x.ticket === undefined);
  return e ? { number: e.number ?? null, url: e.url ?? null, head: e.head, draft: e.draft === true } : null;
}

// Each ticket of the epic as the MR and review-mr show it.
export function epicRows({ store, trust, config, keys, epic, events }) {
  const rows = [];
  const rules = protectionRules(trustedRegistry(trust), config);
  const guarded = rules.rules.filter((r) => r.class !== 'auto-run');
  for (const t of epicTickets({ store, trust, config, epic })) {
    const facts = ticketFacts(events, t.key);
    let state = 'draft';
    try {
      state = deriveTicketState(readTicketStatus(store, t.key)?.status ?? null, facts).state;
    } catch {
      state = 'unknown';
    }
    const lands = events.filter((e) => e.type === 'landed' && e.ticket === t.key && e.epic === epic);
    const last = lands.at(-1) ?? null;
    const row = { key: t.key, title: t.title, state, url: facts.url ?? null, head: last?.head ?? null, parent: last?.parent ?? null, fixRounds: Math.max(0, lands.length - 1), reviewed: events.some((e) => e.type === 'ticket_reviewed' && e.ticket === t.key && (!last || e.head === last.head)), landedAt: last?.ts ?? null, planAuto: Boolean(autoApprovalOf(events, t.key)), keyId: last?.signature?.key_id ?? null, mergeSha: facts.mergeSha ?? null, proofs: null, qa: null, protectedPaths: [] };
    if (last && commitOf(store.checkout, last.head, store.gitEnv)) {
      try {
        const p = checkProofs({ root: store.checkout, env: store.gitEnv, ticket: t.key, commit: last.head, integration: trust.baseSha, codePaths: config.gate?.code_paths, keys, repoId: store.repoId, rules: rules.rules, docsRoot: config.docs?.root });
        row.proofs = p.outcome;
        const qaPath = p.matched.qa?.path;
        if (qaPath) {
          const c = JSON.parse(blobAt(store.checkout, last.head, qaPath, store.gitEnv, { maxBytes: 256 * 1024 }).toString('utf8')).criteria ?? null;
          if (c) row.qa = c;
        }
      } catch {
        row.proofs = row.proofs ?? 'unreadable';
      }
      row.protectedPaths = (changedNames(store.checkout, last.parent, last.head, store.gitEnv) ?? []).filter((n) => guarded.some((r) => r.paths.some((g) => matches(g, n))));
    }
    // Unit 55 (55-31): the changed files Rex didn't read in the ticket's last review.
    try {
      const rec = reviewsOf(store, t.key).at(-1)?.record ?? null;
      row.unread = Array.isArray(rec?.unread) ? rec.unread.filter((x) => typeof x === 'string') : [];
    } catch {
      row.unread = [];
    }
    rows.push(row);
  }
  return rows;
}

const FINISHED = new Set(['integrated', 'done', 'dropped']);
export const allLanded = (rows) => rows.length > 0 && rows.every((r) => FINISHED.has(r.state));

// The epic MR's title, body and draft flag.
export function epicMrText({ store, trust, config, keys, epic, events, words = hostWords(config.git?.host ?? null) }) {
  const rows = epicRows({ store, trust, config, keys, epic, events });
  const landed = rows.filter((r) => r.state === 'integrated' || r.state === 'done');
  const name = epicTitle({ store, trust, config, epic });
  const title = `${epic}: ${plain(name ?? 'epic')} (${landed.length} of ${rows.length} tickets)`;
  const qa = (c) => (c ? `${c.pass ?? 0} pass, ${c.fail ?? 0} fail, ${c.inconclusive ?? 0} inconclusive` : '-');
  const lines = [
    `MIRAI landed each ticket below into this epic branch once its checks, review and QA passed at its head. This ${words.short} to ${trust.branch} is yours: \`mirai review-mr ${epic}\`, then merge it with your typed key.`,
    '',
    `| Ticket | Title | ${words.short} | Landed head | Proofs at that head | QA criteria | You reviewed it | Fix rounds |`,
    '|---|---|---|---|---|---|---|---|',
    ...landed.map((r) => `| ${r.key}${r.planAuto ? ' (plan: auto)' : ''} | ${plain(r.title)} | ${r.url ? `[${words.short}](${r.url})` : '-'} | \`${String(r.head).slice(0, 7)}\` | ${r.proofs === 'pass' ? 'review, gate, QA: verified' : plain(r.proofs ?? '-')} | ${qa(r.qa)} | ${r.reviewed ? 'yes' : 'not yet'} | ${r.fixRounds} |`),
    '',
    // Unit 55 (55-21): a plan MIRAI approved under its developer's standing opt-in: no one read it.
    ...(landed.some((r) => r.planAuto) ? ['', `Plans marked auto were approved automatically under their developer's standing opt-in (mirai autonomous): no one read them before the build. \`mirai review-mr <ticket>\` names whose.`] : []),
    '',
    '### Protected paths changed',
    '',
    ...(landed.some((r) => r.protectedPaths.length) ? landed.filter((r) => r.protectedPaths.length).map((r) => `- ${r.key}: ${r.protectedPaths.map((p) => `\`${plain(p)}\``).join(', ')} (declared in its approved plan)`) : ['None.']),
    // Unit 55 (55-31, F102): changed files the review didn't read whole.
    ...(landed.some((r) => r.unread?.length) ? ['', `### ${reviewerName()} didn't read`, '', ...landed.filter((r) => r.unread?.length).map((r) => `- ${r.key}: ${reviewerName()} didn't read: ${r.unread.slice(0, 8).map((p) => `\`${plain(p)}\``).join(', ')}${r.unread.length > 8 ? ', …' : ''}`)] : []),
    // Unit 56c (56c-5): red tests the developer reported wrong and MIRAI re-planned, by ticket.
    ...(landed.some((r) => testsReplaced0(events, r.key).length) ? ['', '### Tests replaced', '', ...landed.flatMap((r) => testsReplaced0(events, r.key).map((t) => `- ${plain(testReplacedWords(r.key, t.files, t.reason))}`))] : []),
    // Unit 58i (58i-7): the choices the agents made inside their tickets.
    ...(decisionLines(store, landed.map((r) => r.key)).length ? ['', '### Decisions the agents made', '', ...decisionLines(store, landed.map((r) => r.key)).slice(0, 60).map((d) => `- ${plain(d)}`)] : []),
    '',
    '### Sync merges',
    '',
    ...(events.some((e) => e.type === 'epic_synced' && e.epic === epic) ? events.filter((e) => e.type === 'epic_synced' && e.epic === epic).map((e) => `- \`${e.merge_sha.slice(0, 7)}\`: ${trust.branch} at \`${e.integration_sha.slice(0, 7)}\` merged in${e.clean === false ? ' (a conflict, resolved and proven)' : ''}`) : ['None.']),
    '',
    '### Not landed yet',
    '',
    ...(rows.filter((r) => !landed.includes(r)).length ? rows.filter((r) => !landed.includes(r)).map((r) => `- ${r.key} (${plain(r.title)}): ${r.state}`) : ['None: every ticket is landed or dropped.']),
  ];
  return { title, body: `${lines.join('\n')}\n`, draft: !allLanded(rows), rows };
}

// Opens the epic MR, or updates it (title, body, draft → ready). Returns { outcome: 'opened' |
// 'updated' | 'unchanged', number, url, draft }.
export function ensureEpicMr({ store, trust, config, keys, epic, branch, host, events }) {
  const text = epicMrText({ store, trust, config, keys, epic, events, words: wordsOfHost(host) });
  const tip = commitOf(store.checkout, `refs/heads/${branch}`, store.gitEnv) ?? commitOf(store.checkout, `refs/remotes/origin/${branch}`, store.gitEnv);
  const mr = host.findMr(branch);
  if (!mr || mr.state !== 'open') {
    const made = host.openMr({ base: trust.branch, head: branch, title: text.title, body: text.body, draft: text.draft });
    appendEvent(store, { type: 'mr_opened', by: 'script', item: epic, head: tip, target: trust.branch, number: made.number, url: made.url, draft: text.draft });
    return { outcome: 'opened', number: made.number, url: made.url, draft: text.draft };
  }
  const same = (a, b) => String(a ?? '').replace(/\r\n/g, '\n').trim() === String(b ?? '').replace(/\r\n/g, '\n').trim();
  const edited = !same(mr.body, text.body) || !same(String(mr.title ?? '').replace(/^Draft:\s*/i, ''), text.title);
  if (edited) host.updateMr(mr.number, { title: text.title, body: text.body });
  // GitLab keeps the draft in the title: set again after any update.
  if (edited || mr.draft !== text.draft) host.setDraft(mr.number, text.draft);
  if (edited || mr.head !== tip) appendEvent(store, { type: 'mr_opened', by: 'script', item: epic, head: tip, target: trust.branch, number: mr.number, url: mr.url, draft: text.draft });
  return { outcome: edited ? 'updated' : 'unchanged', number: mr.number, url: mr.url, draft: text.draft };
}

// 53-26: the ticket's latest land, as review-mr shows it: { epic, branch, head, keyId, ts, mergeSha }.
export function landedInfo(events, ticket) {
  const l = [...events].reverse().find((e) => e.type === 'landed' && e.ticket === ticket);
  if (!l) return null;
  const m = [...events].reverse().find((e) => e.type === 'mr_merged' && e.ticket === ticket && e.target === 'epic' && e.head === l.head);
  return { epic: l.epic, head: l.head, keyId: l.signature?.key_id ?? null, ts: l.ts, mergeSha: m?.merge_sha ?? null, mr: l.mr };
}
