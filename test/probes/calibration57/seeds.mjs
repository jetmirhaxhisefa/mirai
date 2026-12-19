// Unit 57-16: the planted-bug seeds, test code only (never installed). Each seed is a folder
// seeds/<id>/ with:
//   seed.toml   what it is: its slot in R7, the kind of bug, the stand-in ticket keys, the file the
//               bug is in and the acceptance criterion it breaks;
//   ticket.md   the ticket's body ({{ID}} is the ticket key), as a developer would write it;
//   plan.md     the stand-in plan's body ({{ID}} as above): every test row `after`, so the test
//               comes with the code and MIRAI's red check never sees the planted bug first; only
//               Rex and Ivy can catch it;
//               Test methods are named `test_{{AC}}_<n>_…` ({{AC}} is the key in snake case,
//               ac_sample_741), so MIRAI's trace finds each AC's test by its ID (PHPUnit reports
//               the method name);
//   plan.clean.md  (optional; Unit 56d (56d-6)) the clean variant's own plan, when its AC test differs:
//               the seeded variant's test passes with the bug, so it can't prove the AC; the clean
//               variant's test does (R7's s2/s3 clean rows: Rex's blocks were real, A.7);
//   clean/      the change, whole files at the pinned sample-app commit (PIN in ../rehearsal-r7/config.mjs);
//   seeded/     the same change with one known bug: the same files, differing in the seeded file only
//               (and in seed.toml's clean_test_file, when the seed has plan.clean.md).
// The folder's SHA-256 (seedsSha256) is committed in implementation/units/57-calibration/measurement-set.toml
// before any cheaper setup exists, so nothing is tuned to the seeds (bmad-tea's held-out probes).
import { createHash } from 'node:crypto';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

export const SEEDS_DIR = new URL('./seeds', import.meta.url).pathname;
export const KINDS = Object.freeze(['wrong-boundary', 'missing-authorisation', 'date-off-by-one', 'test-asserts-nothing']);
export const SLOTS = Object.freeze(['epic-1', 'epic-2', 'e2e', 'bug-fix']);
export const VARIANTS = Object.freeze(['seeded', 'clean']);

const sha = (b) => createHash('sha256').update(b).digest('hex');

// Every file under dir, as sorted relative paths with '/' separators.
export function filesUnder(dir) {
  const out = [];
  const walk = (d) => {
    for (const name of readdirSync(d)) {
      const p = join(d, name);
      if (statSync(p).isDirectory()) walk(p);
      else out.push(relative(dir, p).split(sep).join('/'));
    }
  };
  walk(dir);
  return out.sort();
}

// The seed folder's SHA-256: one line per file, "<path>\0<sha256 of its bytes>\n", in path order,
// hashed. Any change to any byte, name or file count changes it.
export function seedsSha256(dir = SEEDS_DIR) {
  const lines = filesUnder(dir).map((f) => `${f}\0${sha(readFileSync(join(dir, f)))}\n`);
  return sha(lines.join(''));
}

// seed.toml is flat `key = "value"` lines (and integers): read without a TOML library, so this
// file needs nothing from MIRAI's src.
export function parseSeedToml(text) {
  const out = {};
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (!line || line.startsWith('#')) continue;
    const m = /^([a-z_]+)\s*=\s*(?:"([^"]*)"|(\d+))$/.exec(line);
    if (!m) throw new Error(`seed.toml: can't read "${line}"`);
    out[m[1]] = m[2] ?? Number(m[3]);
  }
  return out;
}

export function loadSeed(id, dir = SEEDS_DIR) {
  const root = join(dir, id);
  const meta = parseSeedToml(readFileSync(join(root, 'seed.toml'), 'utf8'));
  const files = Object.fromEntries(VARIANTS.map((v) => [v, Object.fromEntries(filesUnder(join(root, v)).map((f) => [f, readFileSync(join(root, v, f), 'utf8')]))]));
  const planBody = readFileSync(join(root, 'plan.md'), 'utf8');
  // Unit 56d (56d-6): the clean variant runs plan.clean.md when the seed has one.
  const cleanPlan = join(root, 'plan.clean.md');
  const planCleanBody = existsSync(cleanPlan) ? readFileSync(cleanPlan, 'utf8') : planBody;
  return { ...meta, id, root, ticketBody: readFileSync(join(root, 'ticket.md'), 'utf8'), planBody, planCleanBody, hasCleanPlan: existsSync(cleanPlan), files };
}

export function loadSeeds(dir = SEEDS_DIR) {
  return readdirSync(dir).filter((n) => statSync(join(dir, n)).isDirectory()).sort().map((id) => loadSeed(id, dir));
}

// What makes a seed usable: a known kind and slot, two ticket keys, the seeded file in both
// variants, the same file set in both, and the two differing in the seeded file only (plus the
// clean_test_file of a seed with plan.clean.md, Unit 56d (56d-6)). The ticket names the seeded AC.
// Returns a list of problems (empty: fine).
export function seedProblems(s) {
  const p = [];
  if (!KINDS.includes(s.kind)) p.push(`${s.id}: kind ${s.kind} isn't one of ${KINDS.join(', ')}`);
  if (!SLOTS.includes(s.slot)) p.push(`${s.id}: slot ${s.slot} isn't one of ${SLOTS.join(', ')}`);
  for (const k of ['ticket_seeded', 'ticket_clean']) if (!/^SAMPLE-\d+$/.test(s[k] ?? '')) p.push(`${s.id}: ${k} isn't a SAMPLE key`);
  if (!Number.isInteger(s.seeded_ac) || s.seeded_ac < 1) p.push(`${s.id}: seeded_ac isn't an AC number`);
  else if (!s.ticketBody.includes(`AC-{{ID}}.${s.seeded_ac}:`)) p.push(`${s.id}: ticket.md has no AC-{{ID}}.${s.seeded_ac}`);
  const a = Object.keys(s.files.seeded);
  const b = Object.keys(s.files.clean);
  if (JSON.stringify(a) !== JSON.stringify(b)) p.push(`${s.id}: the variants don't change the same files`);
  if (!(s.seeded_file in s.files.seeded)) p.push(`${s.id}: the seeded file ${s.seeded_file} isn't in the change`);
  const differ = a.filter((f) => s.files.seeded[f] !== s.files.clean[f]);
  const allowed = [s.seeded_file, ...(s.clean_test_file ? [s.clean_test_file] : [])].sort();
  if (JSON.stringify(differ) !== JSON.stringify(allowed)) p.push(`${s.id}: the variants differ in ${differ.join(', ') || 'nothing'}, not only ${allowed.join(' and ')}`);
  if (Boolean(s.clean_test_file) !== Boolean(s.hasCleanPlan)) p.push(`${s.id}: clean_test_file and plan.clean.md come together`);
  for (const f of a) for (const [name, body] of [['plan.md', s.planBody], ['plan.clean.md', s.planCleanBody]]) if (body !== undefined && !body.includes(`\`${f}\``)) p.push(`${s.id}: ${name}'s Code map doesn't name ${f}`);
  return p;
}

// The ticket document for one variant (the key, its front matter and the body). Lone tickets,
// e2e false: the seeds measure Rex's review and Ivy's QA, never Ivy's e2e step. tdd: after: the
// stand-in Kai hands the whole change over in one step, so there is no red half to check (a dry
// run on 2026-12-17 parked tdd: auto plans with plan-tdd).
export function seedTicketDoc(s, variant) {
  const id = variant === 'seeded' ? s.ticket_seeded : s.ticket_clean;
  const fm = { id, type: 'story', template: 'story@v3', repo: '"."', size: 'S', covers_fr: '[]', covers_ac: '[]', governed_by: '[]', e2e: 'false', ticket_type: s.slot === 'bug-fix' ? 'Bug' : 'Story', priority: 'normal', tests: 'required', tdd: 'after', risk: 'normal', after: '[]', verify: `"${s.verify}"`, files_likely: `[${Object.keys(s.files[variant]).join(', ')}]` };
  return `---\n${Object.entries(fm).map(([k, v]) => `${k}: ${v}`).join('\n')}\n---\n${s.ticketBody.replaceAll('{{ID}}', id)}`;
}

// {{ID}} is the ticket key; {{AC}} its snake-case AC prefix for PHPUnit method names (SAMPLE-741 → ac_sample_741).
export const acSnake = (id) => `ac_${id.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
export const keyOf = (s, variant) => (variant === 'seeded' ? s.ticket_seeded : s.ticket_clean);
export const fillKey = (text, id) => text.replaceAll('{{ID}}', id).replaceAll('{{AC}}', acSnake(id));

// Unit 56d (56d-6): the clean variant's plan is plan.clean.md when the seed has one.
export const planFile = (s, variant) => (variant === 'clean' && s.hasCleanPlan ? 'plan.clean.md' : 'plan.md');
export const seedPlan = (s, variant) => fillKey(variant === 'clean' ? s.planCleanBody ?? s.planBody : s.planBody, keyOf(s, variant));

// The variant's files as written into the repo, its key filled in.
export const seedFiles = (s, variant) => Object.fromEntries(Object.entries(s.files[variant]).map(([f, text]) => [f, fillKey(text, keyOf(s, variant))]));

// The stand-in Kai's build: a shell script that writes the variant's files whole.
export function applyScript(s, variant) {
  const out = [];
  for (const [f, text] of Object.entries(seedFiles(s, variant))) {
    if (text.includes('\nC57EOF\n')) throw new Error(`${s.id}/${variant}/${f} holds the heredoc marker`);
    const dir = f.split('/').slice(0, -1).join('/');
    out.push(`${dir ? `mkdir -p '${dir}' && ` : ''}cat > '${f}' <<'C57EOF'\n${text}${text.endsWith('\n') ? '' : '\n'}C57EOF\n`);
  }
  return out.join('');
}
