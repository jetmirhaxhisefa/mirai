// Unit 57-18: the verdict. node compare.mjs <before.json> [<after.json> …] [--strict] [--out <file>]
//
// With only <before>: the baseline (R7's before arm, today's setup): the catch rate "caught X of Y",
// each missed seed named and KEPT (Jet, 2026-12-17: a seed today's setup misses is the result we
// need, never "a bad seed: replaced"), the clean variants' blocking findings, rounds and usage.
//
// With one or more <after> (Q-10 B: one before, two afters): per seed, five criteria, each after
// against before. "No worse" = all five, on every seed, for every after.
//   1. the same tests pass (by id), when both arms recorded them;
//   2. QA passes on the clean variant (when it passed before);
//   3. seeded bugs: every seed `before` caught is caught (default), or with --strict every seed is
//      caught (57-18 as written; with misses kept, a seed `before` missed then fails every after);
//   4. no new false alarm on the clean variant beyond before's count (Unit 56d (56d-6): only a
//      blocking finding labelled `false` is a false alarm; a `real` one is a weak clean variant);
//   5. review rounds after ≤ rounds before (seeded and clean).
// Writes implementation/units/57-calibration/quality-<date>.md unless --out names another file.
//
// Unit 56d (56d-6): every blocking finding needs a verdict (real | false). --labels <file> (an
// implementation/units/57-calibration/labels-<date>.json) applies verdicts by seed, variant, file,
// line, category and basis; a file with a blocking finding still unlabelled (or with no verdict, as
// the arm files before 56d) is refused.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

// Unit 56d (56d-6): the labels, the refusal and the false-alarm count.
const sameFinding = (a, b) => a.file === b.file && a.line === b.line && a.category === b.category && JSON.stringify(a.basis ?? null) === JSON.stringify(b.basis ?? null);

// The arm with each matching label's verdict (and its claim when the arm has none) applied.
export function applyLabels(arm, labels) {
  const rows = arm.rows.map((r) => ({
    ...r,
    blocking: r.blocking?.map((f) => {
      const l = (labels.rows ?? []).find((x) => x.seed === r.seed && x.variant === r.variant && sameFinding(x.finding, f));
      return l ? { ...f, verdict: l.verdict, claim: f.claim ?? l.claim ?? null } : f;
    }),
  }));
  return { ...arm, rows };
}

// The blocking findings with no real | false verdict, as "<seed> <variant> <file>:<line>".
export function unlabelled(arm) {
  return arm.rows.flatMap((r) => (r.blocking ?? []).filter((f) => f.verdict !== 'real' && f.verdict !== 'false').map((f) => `${r.seed} ${r.variant} ${f.file}:${f.line}`));
}

export function assertLabelled(arm, name = 'the arm') {
  const u = unlabelled(arm);
  if (u.length) throw new Error(`${name} has ${u.length} unlabelled blocking finding(s): ${u.join(', ')}. Label each real or false (--labels <labels-<date>.json>)`);
  return arm;
}

// A row's false alarms: its blocking findings labelled `false`, never a `real` one.
export const falseAlarms = (r) => (r?.blocking ?? []).filter((f) => f.verdict === 'false').length;

const pct = (a, b) => (b ? `${Math.round((100 * a) / b)}%` : 'n/a');
const bySeed = (arm, variant) => Object.fromEntries(arm.rows.filter((r) => r.variant === variant).map((r) => [r.seed, r]));
const sumUsage = (arm) => arm.rows.reduce((a, r) => ({ launches: a.launches + (r.usage?.launches ?? 0), limit_share: a.limit_share + (r.usage?.limit_share ?? 0), weighted: a.weighted + (r.usage ? r.usage.tokens_in + r.usage.tokens_out + 0.1 * r.usage.tokens_cached : 0) }), { launches: 0, limit_share: 0, weighted: 0 });

// The catch rate of one arm: { caught, total, missed: [{ seed, kind }], incomplete: [seed] }.
export function catchRate(arm) {
  const seeded = arm.rows.filter((r) => r.variant === 'seeded');
  const done = seeded.filter((r) => r.complete);
  return {
    caught: done.filter((r) => r.caught).length,
    total: done.length,
    missed: done.filter((r) => !r.caught).map((r) => ({ seed: r.seed, kind: r.kind })),
    incomplete: seeded.filter((r) => !r.complete).map((r) => r.seed),
  };
}

// One after against before: { noWorse, worse: [text], perSeed: { seed: [text] } }.
export function verdict(before, after, { strict = false } = {}) {
  const worse = [];
  const bS = bySeed(before, 'seeded');
  const aS = bySeed(after, 'seeded');
  const bC = bySeed(before, 'clean');
  const aC = bySeed(after, 'clean');
  for (const seed of Object.keys({ ...bS, ...bC }).sort()) {
    const say = (what) => worse.push(`${seed}: ${what}`);
    const b = bC[seed];
    const a = aC[seed];
    if (!aS[seed] || !a) {
      say('not run in the after arm');
      continue;
    }
    if (b?.checks_passed && a.checks_passed && JSON.stringify(b.checks_passed) !== JSON.stringify(a.checks_passed)) say('worse: a different set of tests passes on the clean variant');
    if (b?.qa === 'pass' && a.qa !== 'pass') say(`worse: QA ${a.qa ?? 'didn\'t run'} on the clean variant`);
    const ticket = aS[seed].ticket;
    if (strict ? !aS[seed].caught : bS[seed]?.caught && !aS[seed].caught) say(`worse: seeded bug in ${ticket} not caught`);
    if (falseAlarms(a) > falseAlarms(b)) say(`worse: ${falseAlarms(a) - falseAlarms(b)} new false alarm(s) on the clean variant`);
    for (const [x, y, v] of [[bS[seed], aS[seed], 'seeded'], [b, a, 'clean']]) if (x && y && y.review_rounds > x.review_rounds) say(`worse: ${y.review_rounds - x.review_rounds} more review round(s) on the ${v} variant`);
  }
  return { noWorse: worse.length === 0, worse };
}

export function renderBaseline(before, { date }) {
  const c = catchRate(before);
  const u = sumUsage(before);
  const lines = [
    `# Unit 57: quality, ${date}`,
    '',
    `The before arm (today's setup), seeds sha256 \`${before.seeds_sha256}\`, arm run ${before.started} to ${before.finished}.`,
    '',
    `**Caught ${c.caught} of ${c.total}** seeded bugs (${pct(c.caught, c.total)}).${c.missed.length ? ` Missed and kept: ${c.missed.map((m) => `${m.seed} (${m.kind})`).join(', ')}.` : ''}${c.incomplete.length ? ` Not complete (not counted): ${c.incomplete.join(', ')}.` : ''}`,
    '',
    '| Seed | Kind | Seeded: caught by | Seeded: rounds | Clean: blocking | Clean: false alarms | Clean: QA | Clean: rounds |',
    '|---|---|---|---|---|---|---|---|',
  ];
  const s = bySeed(before, 'seeded');
  const k = bySeed(before, 'clean');
  for (const seed of Object.keys({ ...s, ...k }).sort()) {
    const a = s[seed];
    const b = k[seed];
    lines.push(`| ${seed} | ${a?.kind ?? b?.kind} | ${a ? (a.complete ? (a.caught ? a.caught_by.join(', ') : '**missed**') : 'incomplete') : 'not run'} | ${a?.review_rounds ?? ''} | ${b?.clean_blocking ?? ''} | ${b ? falseAlarms(b) : ''} | ${b?.qa ?? ''} | ${b?.review_rounds ?? ''} |`);
  }
  lines.push('', `Usage: ${u.launches} launches, limit share ${Math.round(u.limit_share * 10) / 10}% of a week (MIRAI's limit_share is in percent; 0 for a launch the probe couldn't measure), weighted tokens ${Math.round(u.weighted)} (input + output + 0.1 × cached).`, '');
  return lines.join('\n');
}

export function renderVerdicts(before, afters, { date, strict = false }) {
  const out = [renderBaseline(before, { date })];
  let all = true;
  afters.forEach((after, i) => {
    const v = verdict(before, after, { strict });
    all &&= v.noWorse;
    const c = catchRate(after);
    out.push(`## After ${i + 1}: ${v.noWorse ? 'no worse' : 'worse'}`, '', `Caught ${c.caught} of ${c.total}. Usage: ${sumUsage(after).launches} launches, limit share ${Math.round(sumUsage(after).limit_share * 10) / 10}% of a week.`, '', ...(v.worse.length ? v.worse.map((w) => `- ${w}`) : ['- every seed: the five criteria hold']), '');
  });
  if (afters.length) out.push(`**Verdict: ${all ? 'no worse' : 'worse'}** (${afters.length} after run${afters.length > 1 ? 's' : ''}${strict ? ', strict' : ''}).`, '');
  return { text: out.join('\n'), noWorse: all };
}

// The CLI's arguments (pure; tested): the arm files are every argument that isn't a flag or --out's
// value. (R7, 2026-12-17: with no --out, the first file was dropped.)
export function parseCompareArgs(args) {
  const strict = args.includes('--strict');
  const outAt = args.indexOf('--out');
  const labelsAt = args.indexOf('--labels');
  const files = args.filter((a, i) => !a.startsWith('--') && (outAt === -1 || i !== outAt + 1) && (labelsAt === -1 || i !== labelsAt + 1));
  return { strict, outAt, out: outAt >= 0 ? args[outAt + 1] : null, labels: labelsAt >= 0 ? args[labelsAt + 1] : null, files };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const { strict, outAt, files, labels } = parseCompareArgs(args);
  if (!files.length) throw new Error('usage: compare.mjs <before.json> [<after.json> …] [--strict] [--labels <labels.json>] [--out <file>]');
  const lab = labels ? JSON.parse(readFileSync(labels, 'utf8')) : { rows: [] };
  const [before, ...afters] = files.map((f) => assertLabelled(applyLabels(JSON.parse(readFileSync(f, 'utf8')), lab), f));
  if (before.arm !== 'before') throw new Error(`${files[0]} isn't a before arm`);
  for (const a of afters) if (a.seeds_sha256 !== before.seeds_sha256) throw new Error('the arms ran on different seeds');
  const date = new Date().toISOString().slice(0, 10);
  const { text, noWorse } = renderVerdicts(before, afters, { date, strict });
  const out = outAt >= 0 ? args[outAt + 1] : join(new URL('../../..', import.meta.url).pathname, 'implementation', 'units', '57-calibration', `quality-${date}.md`);
  writeFileSync(out, text);
  console.log(text);
  console.log(`written: ${out}`);
  process.exitCode = afters.length && !noWorse ? 1 : 0;
}
