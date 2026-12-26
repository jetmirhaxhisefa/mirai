import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { isHanded } from '../agent/qa-records.js';
import { atomicWrite, ensurePrivateDir } from '../store/files.js';
import { commitOf } from '../store/git.js';
import { AUTHOR, COMMENT_ID } from '../ship/host.js';

// Send back (unit 46, Scope 4; Jet's decision 5): the findings a built ticket's MR went back with,
// kept in the store as `tickets/<KEY>/sent-back-<n>.json`, one per send-back. A finding has a
// `source`, whose words it is:
// - `owner`: yours, typed in your terminal (what's wrong; file and line optional);
// - `host`: a comment someone left on the MR, which you ticked: `author` is the commenter, `comment`
//   the host's id of it; the text is theirs, never signed as yours (your signature says you picked it);
// - `reviewer`: a finding of the reviewer's you agreed with (unit 48: `unnecessary`, `test-scope`),
//   keeping its id and `kind`.
// The fix round reads the latest record when it was made at the branch's head (fixFrom, src/agent/fix.js).

export const SOURCES = Object.freeze(['owner', 'host', 'reviewer']);
export const MAX_FINDINGS = 30;
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const KIND = /^[a-z0-9][a-z0-9-]{0,63}$/;
const ONE_LINE = /^[^\n\r]{1,500}$/;
const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, ...(hint ? { hint } : {}) });

const recordName = (n) => `sent-back-${n}.json`;
export const sentBackRef = (ticket, n) => `tickets/${ticket}/${recordName(n)}`;
export const sentBackPath = (store, ticket, n) => join(store.dir, sentBackRef(ticket, n));

// The ticket's send-backs in order: [{ n, record }]. A file MIRAI can't read is refused.
export function sentBacksOf(store, ticket) {
  let names;
  try {
    names = readdirSync(join(store.dir, 'tickets', ticket));
  } catch (err) {
    if (err.code === 'ENOENT') return [];
    throw err;
  }
  const out = [];
  for (const name of names) {
    const m = /^sent-back-([1-9][0-9]{0,3})\.json$/.exec(name);
    if (!m) continue;
    try {
      out.push({ n: Number(m[1]), record: JSON.parse(readFileSync(join(store.dir, 'tickets', ticket, name), 'utf8')) });
    } catch {
      throw fail(`${ticket}'s send-back ${name} can't be read`, 'sent-back-unreadable', 'look at it in the store');
    }
  }
  return out.sort((a, b) => a.n - b.n);
}

export function writeSentBack(store, ticket, n, record) {
  ensurePrivateDir(join(store.dir, 'tickets'));
  ensurePrivateDir(join(store.dir, 'tickets', ticket));
  atomicWrite(sentBackPath(store, ticket, n), `${JSON.stringify(record, null, 2)}\n`);
}

// The findings as given (yours, the ticked host comments, the reviewer's from unit 48) checked and
// numbered: yours Y-1, Y-2, …; host comments H-1, …; the reviewer's keep their ids. Each one comes
// out in the shape a fix round from a review sends (id, category, file, line, claim), plus its
// `source` (and `author`, `comment`, `kind`).
export function normalizeFindings(given) {
  if (!Array.isArray(given) || given.length === 0) throw fail('nothing to send back: no finding', 'no-findings', 'write at least one finding, or tick a comment');
  if (given.length > MAX_FINDINGS) throw fail(`at most ${MAX_FINDINGS} findings in one send-back`, 'too-many-findings');
  let y = 0;
  let h = 0;
  const out = [];
  for (const g of given) {
    const source = g?.source ?? 'owner';
    if (!SOURCES.includes(source)) throw new TypeError(`a finding's source is one of ${SOURCES.join(', ')}`);
    const file = g.file === undefined || g.file === null || g.file === '' ? null : String(g.file);
    if (file !== null && (file.length > 512 || file.startsWith('/') || /(?:^|\/)\.\.(?:\/|$)/.test(file) || /[\u0000-\u001f\u007f]/.test(file))) throw fail(`a finding's file isn't a path in the repo: ${JSON.stringify(file.slice(0, 80))}`, 'bad-finding');
    const line = g.line === undefined || g.line === null || g.line === '' ? null : Number(g.line);
    if (line !== null && (!Number.isSafeInteger(line) || line < 1)) throw fail('a finding\'s line is a whole number from 1', 'bad-finding');
    const where = { ...(file !== null ? { file } : {}), ...(line !== null ? { line } : {}) };
    if (source === 'owner') {
      const claim = String(g.claim ?? '').trim();
      if (!ONE_LINE.test(claim)) throw fail('your finding is one line of 1 to 500 characters', 'bad-finding');
      out.push({ id: `Y-${++y}`, source, category: 'owner', ...where, claim });
    } else if (source === 'host') {
      if (!COMMENT_ID.test(g.comment ?? '')) throw fail('a host comment needs its id from the host', 'bad-finding');
      const author = typeof g.author === 'string' && AUTHOR.test(g.author) ? g.author : 'unknown';
      const claim = String(g.claim ?? '').slice(0, 4000);
      if (!/\S/.test(claim)) throw fail(`the host comment ${g.comment} is empty`, 'bad-finding');
      out.push({ id: `H-${++h}`, source, category: 'host-comment', author, comment: g.comment, ...where, claim });
    } else {
      if (!ID.test(g.id ?? '')) throw fail('a reviewer finding keeps its id', 'bad-finding');
      if (g.kind !== undefined && !KIND.test(g.kind)) throw fail(`${g.id}'s kind isn't a lower-case name`, 'bad-finding');
      const claim = String(g.claim ?? '').trim().slice(0, 4000);
      if (!claim) throw fail(`${g.id} has no claim`, 'bad-finding');
      out.push({ id: g.id, source, category: KIND.test(g.category ?? '') ? g.category : 'reviewer', ...(g.kind ? { kind: g.kind } : {}), ...where, ...(g.symbol ? { symbol: String(g.symbol).slice(0, 200) } : {}), claim });
    }
  }
  const ids = out.map((x) => x.id);
  const dup = ids.find((id, i) => ids.indexOf(id) !== i);
  if (dup) throw fail(`the finding id ${dup} is there twice`, 'bad-finding');
  const comments = out.filter((x) => x.comment).map((x) => x.comment);
  const twice = comments.find((c, i) => comments.indexOf(c) !== i);
  if (twice) throw fail(`the host comment ${twice} is ticked twice`, 'bad-finding');
  return out;
}

// Where a fix round from a send-back starts (fixFrom's last choice), or null: the latest send-back,
// when it was made at the ticket's branch head as it still is, and the last step is the one it
// was made after. In the shape fixFrom returns for a review (`review`, `findings`), with `upheld`
// (your findings can't be disputed: you decided) and `sent_back`.
export function sentBackStart(store, ticket, last) {
  if (last?.outcome !== 'handed-over' || typeof last.branch !== 'string') return null;
  const head = commitOf(store.checkout, `refs/heads/${last.branch}`, store.gitEnv);
  if (!head) return null;
  const s = sentBacksOf(store, ticket).at(-1);
  if (!s || (s.record.commit !== head && !isHanded(last, s.record.commit)) || s.record.branch !== last.branch || (s.record.launch ?? null) !== (last.launch ?? null) || !Array.isArray(s.record.findings) || !s.record.findings.length) return null;
  return { commit: head, branch: last.branch, plan_sha256: last.plan_sha256 ?? null, launch: last.launch ?? null, tests: null, review: `sent-back-${s.n}`, findings: s.record.findings, upheld: true, sent_back: s.n, ...(s.record.conflict === true ? { conflict: true, onto: s.record.onto ?? null } : {}) };
}
