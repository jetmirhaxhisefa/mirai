import { plainQuote } from './research.js';
import { gateUrl } from '../launch/hook.js';

// The investigation's finding and its lint (unit 42b, Scope 4; Jet's decision 3: "only the lint"
// before you see it). The code launch writes finding.md with four sections, in this order:
//
//   ## Looked at    what it read, ran or measured
//   ## Finding      the answer, every paragraph or bullet citing [C-n], [T-n] or [S-n]
//   ## Next steps   what the answer leads to
//   ## Sources      one line per source:
//     - **C-n:** `<path>` lines <a>–<b> — "<a short quote from those lines>"       code
//     - **T-n:** run_tests run `<id>`, level `<level>` — pass|fail                  a test run
//     - **S-n:** web, from research.md: [<title>](<url>) — "<its quote>"           the web
//     - **Start:** <a starting point the planner gave>                             the planner's
//
// With the run's record (`ctx`), each source is checked against what it names: a code quote must be
// in those lines of that file at the run's commit; a test run must be one of this run's, at that
// level, with that result; a web source must be one of research.md's, its quote in what that run's
// fetch returned. A finding with no code, test or web source fails (the roadmap's row 42b).

export const FINDING_SECTIONS = Object.freeze(['Looked at', 'Finding', 'Next steps', 'Sources']);
const CITE = /\[((?:C|T|S)-[0-9]+)\]/g;
const BULLET = /^ {0,3}[-*+][ \t]+/;
const NOT_APPLICABLE = /^not applicable\b/i;
const CODE = /^ {0,3}[-*+][ \t]+\*\*(C-[0-9]+):?\*\*:?[ \t]*`([^`]+)`[ \t]+lines?[ \t]+([0-9]+)(?:[ \t]*[–—-][ \t]*([0-9]+))?[ \t]*[—–-]+[ \t]*["“](.+)["”][ \t]*$/;
const TEST = /^ {0,3}[-*+][ \t]+\*\*(T-[0-9]+):?\*\*:?[ \t]*run_tests run[ \t]+`([^`]+)`,?[ \t]+level[ \t]+`([^`]+)`[ \t]*[—–-]+[ \t]*(pass|fail)\.?[ \t]*$/;
const WEB = /^ {0,3}[-*+][ \t]+\*\*(S-[0-9]+):?\*\*:?[ \t]*web, from research\.md:[ \t]*\[([^\]]+)\]\((\S+?)\)[ \t]*[—–-]+[ \t]*["“](.+)["”][ \t]*$/;
const START = /^ {0,3}[-*+][ \t]+\*\*Start:?\*\*:?[ \t]*\S/;
const MAX_QUOTE = 400;

const clip = (t) => (t.length > 70 ? `${t.slice(0, 67)}…` : t);

// The four sections of a finding: { sections: Map name → { line, lines: [{ n, text }] }, order }.
// `lines` are the section's non-empty lines (code fences and comments kept as text: a finding is
// plain prose and bullets).
export function findingSections(text) {
  const all = String(text ?? '').replace(/\r\n?/g, '\n').split('\n');
  const sections = new Map();
  const order = [];
  let cur = null;
  all.forEach((t, i) => {
    const h = /^##[ \t]+(.+?)[ \t]*#*[ \t]*$/.exec(t);
    if (h && !t.startsWith('###')) {
      cur = { line: i + 1, lines: [] };
      if (!sections.has(h[1])) sections.set(h[1], cur);
      order.push(h[1]);
      return;
    }
    if (cur && t.trim() !== '') cur.lines.push({ n: i + 1, text: t });
  });
  return { sections, order };
}

// The sources a finding defines: { code, test, web, start, problems } (problems: lines that aren't
// one of the four shapes, or a duplicate id).
export function findingSourcesOf(sec) {
  const out = { code: new Map(), test: new Map(), web: new Map(), start: [], problems: [] };
  for (const l of sec?.lines ?? []) {
    if (!BULLET.test(l.text)) continue;
    let m;
    const dup = (id) => (out.code.has(id) || out.test.has(id) || out.web.has(id)) && out.problems.push({ line: l.n, reason: `${id} is defined twice` });
    if ((m = CODE.exec(l.text))) {
      dup(m[1]);
      out.code.set(m[1], { path: m[2], from: Number(m[3]), to: Number(m[4] ?? m[3]), quote: m[5], line: l.n });
    } else if ((m = TEST.exec(l.text))) {
      dup(m[1]);
      out.test.set(m[1], { id: m[2], level: m[3], result: m[4], line: l.n });
    } else if ((m = WEB.exec(l.text))) {
      dup(m[1]);
      out.web.set(m[1], { title: m[2], url: m[3], quote: m[4], line: l.n });
    } else if (START.test(l.text)) {
      out.start.push({ line: l.n, text: l.text });
    } else {
      out.problems.push({ line: l.n, reason: `"${clip(l.text.trim())}" isn't a source line`, hint: 'one of: - **C-n:** `<path>` lines <a>–<b> — "<quote>"; - **T-n:** run_tests run `<id>`, level `<level>` — pass|fail; - **S-n:** web, from research.md: [<title>](<url>) — "<quote>"; - **Start:** <the planner\'s starting point>' });
    }
  }
  return out;
}

// A path as a finding may name it: relative, inside the repo, no "..", no .git, no .env.
const safePath = (p) => typeof p === 'string' && p !== '' && !p.startsWith('/') && !p.includes('\\') && !p.split('/').some((x) => x === '..' || x === '.git' || x === '') && !/(^|\/)\.env/.test(p);

// The lint: [{ line, code, reason, hint? }], errors only (a finding that fails gets one fix round).
// `ctx`:
//   readAt(path) → the file's text at the run's commit, or null (no such file);
//   testRun(id) → { level, outcome, launch } of a run_tests run, or null; `launches`: this run's
//     launch ids (a cited run must be one of them);
//   research: { sources: Map S-n → { url, quote } (research.md's), evidence: [{ url, result }] } or
//     null when the ticket had no web launch.
export function lintFinding(text, ctx = {}) {
  const problems = [];
  const add = (line, code, reason, hint) => problems.push({ line, code, reason, ...(hint ? { hint } : {}) });
  const { sections, order } = findingSections(text);
  for (const name of FINDING_SECTIONS) {
    const sec = sections.get(name);
    if (!sec) add(1, 'finding-section', `the finding has no "## ${name}" section`, `the four sections, in order: ${FINDING_SECTIONS.join(', ')}`);
    else if (!sec.lines.length) add(sec.line, 'finding-section', `"${name}" is empty`, 'say what belongs there, or why there is nothing');
    else if (sec.lines.length === 1 && NOT_APPLICABLE.test(sec.lines[0].text.trim())) add(sec.line, 'finding-section', `"${name}" says "Not applicable"`, 'the investigation run fills every section');
  }
  const known = order.filter((n) => FINDING_SECTIONS.includes(n));
  if (known.join('|') !== FINDING_SECTIONS.filter((n) => sections.has(n)).join('|')) add(1, 'finding-section', `the sections are out of order (${known.join(', ')})`, `in order: ${FINDING_SECTIONS.join(', ')}`);
  for (const n of order) if (!FINDING_SECTIONS.includes(n)) add(sections.get(n)?.line ?? 1, 'finding-section', `"${n}" isn't one of the finding's sections`, `only: ${FINDING_SECTIONS.join(', ')}`);

  const src = findingSourcesOf(sections.get('Sources'));
  for (const p of src.problems) add(p.line, 'finding-source', p.reason, p.hint);
  const defined = new Set([...src.code.keys(), ...src.test.keys(), ...src.web.keys()]);
  if (!defined.size) add(sections.get('Sources')?.line ?? 1, 'finding-no-sources', 'the finding cites no code, test run or web source', 'every claim points at a file\'s lines, a run_tests run, or a web source from research.md');

  // Every paragraph or bullet of "Finding" cites a source the finding defines.
  const finding = sections.get('Finding');
  const cited = new Set();
  if (finding && finding.lines.length && !NOT_APPLICABLE.test(finding.lines[0].text.trim())) {
    // Paragraphs: runs of consecutive non-bullet lines; each bullet (with its continuation) is one.
    const units = [];
    for (const l of finding.lines) {
      const prev = units.at(-1);
      if (BULLET.test(l.text) || !prev || prev.end !== l.n - 1 || prev.bullet && !/^[ \t]+\S/.test(l.text)) units.push({ line: l.n, end: l.n, text: l.text, bullet: BULLET.test(l.text) });
      else Object.assign(prev, { end: l.n, text: `${prev.text} ${l.text}` });
    }
    for (const u of units) {
      const ids = [...u.text.matchAll(CITE)].map((x) => x[1]);
      if (!ids.length) add(u.line, 'finding-cite', `"${clip(u.text.trim())}" cites no source`, 'end each claim with the source it rests on: [C-n], [T-n] or [S-n]');
      for (const id of ids) {
        cited.add(id);
        if (!defined.has(id)) add(u.line, 'finding-cite', `the finding cites ${id}, which Sources doesn't define`, 'define it under Sources, or cite one that is there');
      }
    }
  }
  for (const id of defined) if (!cited.has(id)) add([src.code, src.test, src.web].find((m) => m.has(id)).get(id).line, 'finding-uncited', `${id} is under Sources but "Finding" never cites it`, 'cite it where it supports a claim, or remove it');

  // Code: the quote is in those lines of the file at the run's commit.
  for (const [id, c] of src.code) {
    if (!safePath(c.path)) {
      add(c.line, 'finding-code', `${id}'s path ${clip(c.path)} isn't a file of the project`, 'a path relative to the project\'s top');
      continue;
    }
    if (c.from < 1 || c.to < c.from) add(c.line, 'finding-code', `${id}'s lines ${c.from}–${c.to} aren't a range`, 'lines <first>–<last>');
    if (c.quote.trim().length < 4 || c.quote.length > MAX_QUOTE) add(c.line, 'finding-quote', `${id}'s quote is ${c.quote.length > MAX_QUOTE ? `longer than ${MAX_QUOTE} characters` : 'too short to check'}`, 'a short piece of those lines, word for word');
    if (!ctx.readAt) continue;
    const body = ctx.readAt(c.path);
    if (body === null || body === undefined) {
      add(c.line, 'finding-code', `${id} names ${clip(c.path)}, which isn't in the project at the run's commit`, 'cite a file the run read');
      continue;
    }
    const lines = String(body).replace(/\r\n?/g, '\n').split('\n');
    if (c.to > lines.length) {
      add(c.line, 'finding-code', `${id}'s lines ${c.from}–${c.to} are past the end of ${clip(c.path)} (${lines.length} lines)`, 'cite the lines as the file has them');
      continue;
    }
    if (!plainQuote(lines.slice(c.from - 1, c.to).join('\n')).includes(plainQuote(c.quote))) add(c.line, 'finding-quote', `${id}'s quote isn't in lines ${c.from}–${c.to} of ${clip(c.path)}`, 'copy the quote word for word from those lines, or fix the line range');
  }

  // Test runs: one of this run's, at that level, with that result.
  for (const [id, t] of src.test) {
    if (!ctx.testRun) continue;
    const r = /^t-[0-9]{8}-[0-9]{6}-[0-9a-f]{6}$/.test(t.id) ? ctx.testRun(t.id) : null;
    if (!r) add(t.line, 'finding-test', `${id} names run ${clip(t.id)}, which doesn't exist`, 'the run id run_tests returned');
    else if (ctx.launches && !ctx.launches.includes(r.launch)) add(t.line, 'finding-test', `${id}'s run ${t.id} isn't one of this investigation's`, 'cite a run this investigation made');
    else if (r.level !== t.level) add(t.line, 'finding-test', `${id}'s run ${t.id} ran level ${r.level}, not ${t.level}`, `level \`${r.level}\``);
    else if (r.outcome !== t.result) add(t.line, 'finding-test', `${id}'s run ${t.id} ended ${r.outcome}, not ${t.result}`, `the result as run_tests returned it: ${r.outcome}`);
  }

  // Web: research.md's source, its quote in what that run's fetch returned.
  for (const [id, w] of src.web) {
    const r = ctx.research;
    if (ctx.research === undefined) continue;
    if (!r) {
      add(w.line, 'finding-web', `${id} is a web source, and this investigation had no web launch`, 'cite the code or a test run; the web needs web: true on the ticket');
      continue;
    }
    const url = gateUrl(w.url);
    const theirs = [...r.sources.values()].find((s) => gateUrl(s.url) === url);
    if (!url || !theirs) {
      add(w.line, 'finding-web', `${id}'s URL ${clip(w.url)} isn't one of research.md's sources`, 'cite research.md\'s sources only, with their URLs as written');
      continue;
    }
    const fetched = r.evidence.filter((e) => e.url === url);
    if (!fetched.some((e) => plainQuote(e.result).includes(plainQuote(w.quote)))) add(w.line, 'finding-quote', `${id}'s quote isn't in what the research run's fetch of ${clip(w.url)} returned`, 'keep research.md\'s quote, word for word');
  }
  return problems;
}
