// Unit 58i (58i-15, Jet's A 2026-12-22): every acceptance criterion names its proof, on a line under
// it: `- Evidence: screen | endpoint | test <name> | command <name>`. `test <name>` marks an internal
// criterion, proven by the named test(s) (several: comma-separated; `<level>:<test>` names the
// level); `command <name>` one of the project's named QA commands. The ticket lint requires it from
// story@v4 and bug@v3 (tickets written before keep passing; the epic preflight lists theirs).

export const EVIDENCE_FROM = Object.freeze({ story: 4, bug: 3 });
const AC = /^\s*[-*+][ \t]+(?:\*\*)?(AC-[A-Za-z0-9._-]+\.[0-9]+)(?:\*\*)?\b/;
const LINE = /^\s+[-*+][ \t]+evidence:[ \t]*(.*)$/i;
const NAME = /^[A-Za-z0-9][A-Za-z0-9._:/@-]{0,127}$/;

// One evidence line's words → { kind, name? } or null.
export function parseEvidence(words) {
  const w = String(words ?? '').replace(/`/g, '').trim();
  if (/^(screen|endpoint)$/i.test(w)) return { kind: w.toLowerCase() };
  const m = /^(test|command)\s+(.+)$/i.exec(w);
  if (!m) return null;
  const names = m[2].split(',').map((x) => x.trim()).filter(Boolean);
  if (!names.length || !names.every((n) => NAME.test(n))) return null;
  return { kind: m[1].toLowerCase(), name: names.join(',') };
}

// The criteria under "## Acceptance criteria": [{ ac, line, evidence: string|null, head, body }]:
// `head` the words after its id, `body` the lines under it but its evidence (58j-P1).
export function parseCriteria(text) {
  const lines = String(text ?? '').split('\n');
  const start = lines.findIndex((l) => /^##[ \t]+Acceptance criteria[ \t]*$/i.test(l));
  if (start === -1) return [];
  const out = [];
  for (let i = start + 1; i < lines.length; i++) {
    const l = lines[i];
    if (/^#{1,2}[ \t]/.test(l)) break;
    const m = AC.exec(l);
    if (m) {
      out.push({ ac: m[1], line: i + 1, evidence: null, head: l.slice(m[0].length).replace(/^[:\s]+/, ''), body: [] });
      continue;
    }
    const e = LINE.exec(l);
    if (e && out.length) out.at(-1).evidence = e[1];
    else if (out.length && /^\s+\S/.test(l)) out.at(-1).body.push(l);
  }
  return out;
}

// { ac: { kind, name? } } for each criterion with a valid evidence line.
export function acEvidence(text) {
  const out = {};
  for (const c of parseCriteria(text)) {
    const e = c.evidence === null ? null : parseEvidence(c.evidence);
    if (e) out[c.ac] = e;
  }
  return out;
}

// F270: the QA commands a ticket's criteria name as their evidence (`command <name>`, each name of a
// list): [{ ac, name }]. They are the ticket's QA needs before any plan exists, and stay its needs
// when a plan leaves one out (BKT-61's three migration criteria).
export function evidenceCommands(text) {
  const out = [];
  for (const [ac, e] of Object.entries(acEvidence(text))) {
    if (e.kind === 'command') for (const name of e.name.split(',')) out.push({ ac, name });
  }
  return out;
}

// The criteria with no (valid) evidence: [{ ac, line, words }].
export function missingEvidence(text) {
  return parseCriteria(text).filter((c) => c.evidence === null || !parseEvidence(c.evidence)).map((c) => ({ ac: c.ac, line: c.line, words: c.evidence }));
}

// Whether a ticket's template asks for evidence (story@v4, bug@v3 or later).
export function evidenceRequired(template) {
  const m = /^(story|bug)@v([0-9]+)$/.exec(String(template ?? ''));
  return Boolean(m && Number(m[2]) >= EVIDENCE_FROM[m[1]]);
}

// The lint's problems: [{ code: 'ac-evidence', ac, line, column, reason, hint }].
export function evidenceProblems(text, { template }) {
  if (!evidenceRequired(template)) return [];
  return missingEvidence(text).map((c) => ({
    code: 'ac-evidence', ac: c.ac, line: c.line, column: 1,
    reason: c.words === null ? `${c.ac} names no evidence` : `${c.ac}'s evidence "${String(c.words).slice(0, 60)}" isn't screen, endpoint, test <name> or command <name>`,
    hint: 'add a line under it: - Evidence: screen | endpoint | test <name> | command <name> (an internal criterion is proven by its test)',
  }));
}
