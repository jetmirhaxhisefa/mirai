import { reviewsOf } from '../agent/review.js';
import { findingFingerprint } from '../findings/findings.js';
import { plain } from '../status/text.js';
import { appendEvent } from '../store/journal.js';

// Unit 56d (56d-3): your verdicts on Rex's blocking findings, in `mirai review-mr` on a judged
// ticket: every blocking finding of every round (each review's record in the store), asked `r`eal or
// `f`alse with no default, each answer a signed `finding_verdict` line. M5 (56-18) counts a false one
// as a false alarm (K7). A finding already given a verdict (that review, that finding) isn't asked again.

const CATEGORY = /^[a-z][a-z0-9-]{0,39}$/;
const ID = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;

// Every blocking finding of every review: [{ review, round, id, fingerprint, category, file, line, claim }].
export function blockingFindings(store, ticket) {
  const out = [];
  for (const { n, record } of reviewsOf(store, ticket)) {
    for (const f of record?.findings ?? []) {
      if (f?.severity !== 'blocking' || !ID.test(String(f.id ?? ''))) continue;
      const fingerprint = /^[0-9a-f]{64}$/.test(f.fingerprint ?? '') ? f.fingerprint : findingFingerprint(f);
      out.push({ review: n, round: Number.isInteger(record.round) && record.round > 0 ? record.round : n, id: String(f.id), fingerprint, category: CATEGORY.test(f.category ?? '') ? f.category : 'other', file: typeof f.file === 'string' ? f.file : null, line: Number.isInteger(f.line) ? f.line : null, claim: String(f.claim ?? '') });
    }
  }
  return out;
}

// The ones with no verdict yet.
export function unjudgedBlocking(store, ticket, events) {
  const given = new Set(events.filter((e) => e.type === 'finding_verdict' && e.ticket === ticket).map((e) => `${e.review}:${e.finding}`));
  return blockingFindings(store, ticket).filter((f) => !given.has(`${f.review}:${f.id}`));
}

// The line shown for one finding.
export const verdictLine = (f) => `R${f.review} ${plain(f.id)} ${plain(f.category)}  ${f.file ? `${plain(f.file)}${f.line ? `:${f.line}` : ''}` : 'no file'}  ${plain(f.claim).slice(0, 200)}`;

// Signed with the decision's own key (as unit 48's marks). Returns their seqs.
export function logVerdicts(store, signer, ticket, verdicts) {
  return verdicts.map((v) => appendEvent(store, { type: 'finding_verdict', by: 'human', ticket, finding: v.id, fingerprint: v.fingerprint, review: v.review, round: v.round, category: v.category, verdict: v.verdict }, { signer }));
}
