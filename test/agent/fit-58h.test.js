import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Readable } from 'node:stream';
import { existsSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { runBuild } from '../../src/agent/build.js';
import { runFix } from '../../src/agent/fix.js';
import { runPlan } from '../../src/agent/plan.js';
import { mintLaunchToken } from '../../src/agent/requests.js';
import { reviewPath, runReview } from '../../src/agent/review.js';
import { writeBaseline } from '../../src/baseline/store.js';
import { main } from '../../src/cli/main.js';
import { EXIT } from '../../src/cli/exit-codes.js';
import { REGISTRY_DIR } from '../../src/cli/commands/lint.js';
import { createKeyPair, writePublicKeyFile } from '../../src/sign/keys.js';
import { loadSigner } from '../../src/sign/signer.js';
import { writeToken } from '../../src/sign/token.js';
import { openStore } from '../../src/store/home.js';
import { snapshot } from '../../src/trust/snapshot.js';
import { installed, tempDir } from '../tests/run-fixture.js';
import { needsTest } from '../helpers/needs.js';
import { veraBefore } from '../helpers/vera.js';

// Unit 58h (58h-7; F242, F231): BKT-61's review stopped at its second lens, refused while its launch
// was prepared, because the review added its own files on top of a ticket's documents that were
// already fitted to the launch's 32-file cap. This is the reproduction, at twice Thudos's size: 60
// documents, 14 ADRs, 20 context files and a change of 50 files. Every step's launches (plan, build,
// each review lens and the check, the fix round, review round 2) are prepared for real, with a
// stand-in claude: no agent, no tokens. On main before 58h, the edge-cases lens is refused.

const launchTest = needsTest('macos', 'an agent launch: its scratch folder is macOS\'s /private/tmp (src/launch/strict.js; P01)');

const TOKEN = `sk-ant-oat01-${'Ag3_-k'.repeat(16)}`;
const INIT = '{"type":"system","subtype":"init","permissionMode":"dontAsk"}';
const green = async () => ({ state: 'green', blocker_seen: null, changed: [] });
const PLAN = readFileSync(join(REGISTRY_DIR, 'examples', 'plan.md'), 'utf8').replace(/\| (characterization|red) \|$/gm, '| after: not what this test is about |').replace('risk: normal', 'risk: high');
const CONFIG = '\n[[testing.levels]]\nname = "unit"\ncommand = ["run-tests"]\nservice = "app"\n\n[[testing.levels]]\nname = "feature"\ncommand = ["run-tests"]\nservice = "app"\n\n[compose]\nfiles = ["compose.yml"]\nenv_file = ".env.test"\n';
const PASSED = { state: 'pass', known_failures: [], tests: { total: 3, skipped: 0 } };
const passing = async ({ name }) => ({ outcome: 'pass', id: `t-${name}`, tests: { total: 3, passed: 3, failed: 0, errors: 0, skipped: 0 } });
const doc = (fm, body) => `---\n${Object.entries(fm).map(([k, v]) => `${k}: ${Array.isArray(v) ? `[${v.join(', ')}]` : v}`).join('\n')}\n---\n${body}`;
const pad = (n, w = 2) => String(n).padStart(w, '0');
const filler = (what, kib) => `${`${what}: a line of text that stands for the real content of a large project's file.\n`.repeat(Math.ceil((kib * 1024) / 80))}`;

// Twice Thudos's size (BKT-61: 29 documents + 7 ADRs + 10 context files, 25 changed files).
export const SIZE = Object.freeze({ documents: 60, adrs: 14, context: 20, changed: 50 });

// Unit 58i (58i-6): six ADRs of 700 KiB, so the fitter leaves some out (each then named by its docs/ path).
const LARGE_ADRS = 6;
const ADR_EXAMPLE = readFileSync(join(REGISTRY_DIR, 'examples', 'adr.md'), 'utf8');
const adr = (n) => ADR_EXAMPLE.replace('id: ADR-0001', `id: ADR-${pad(n, 4)}`).replace('status: proposed', 'status: accepted').replace('components: [reminders]', `components: [part${n}]`).replace('initiative: due-dates', 'initiative: roles').replace('# Send due-date reminders from a queue worker', `# Decision ${n}\n\n${filler(`ADR ${n}`, n <= LARGE_ADRS ? 700 : 6)}`);
const CONVENTIONS = readFileSync(join(REGISTRY_DIR, 'examples', 'context', 'conventions-backend.md'), 'utf8');
const conventions = (service) => CONVENTIONS.replace(/service: backend/, `service: ${service}`).replace(/id: sample-app-conventions-backend/, `id: sample-app-conventions-${service}`).replace('# Conventions: backend', `# Conventions: ${service}`);
const ADRS = Array.from({ length: SIZE.adrs }, (_, i) => `ADR-${pad(i + 1, 4)}`);
const ticketDoc = doc({ id: 'PMT-31', type: 'story', template: 'story@v1', repo: '"."', risk: 'high', size: 'M', verify: '"Rename a team on staging."', tdd: 'auto', governed_by: ADRS },
  '# Renaming a team hides its members\n\n## Acceptance criteria\n\n- AC-PMT-31.1: the members stay after a rename\n- AC-PMT-31.2: the old slug redirects\n');

export function thudosSizedFiles() {
  const files = { 'docs/mirai/tickets/PMT-31.md': ticketDoc, 'package.json': '{\n  "name": "app",\n  "dependencies": { "express": "^4" }\n}\n', 'app/Team.php': '<?php\n// one\n// two\n', 'tests/Unit/.gitkeep': '', 'tests/Feature/.gitkeep': '' };
  for (let i = 1; i <= SIZE.documents; i++) files[`docs/mirai/roles/ref-${pad(i)}.md`] = doc({ id: `ROLES-REF-${pad(i)}`, type: 'research', template: 'research@v1' }, `# Reference ${i}\n\n${filler(`document ${i}`, 8)}`);
  for (let i = 1; i <= SIZE.adrs; i++) files[`docs/decisions/ADR-${pad(i, 4)}-decision-${i}.md`] = adr(i);
  for (let i = 1; i <= SIZE.context; i++) files[`.mirai/context/conventions-svc${pad(i)}.md`] = conventions(`svc${pad(i)}`);
  return files;
}

// The build's change: 50 files, 10 of them tests (each changed source file has its test).
export const CHANGE = String.raw`printf "// renamed\n" >> app/Team.php
mkdir -p app/Roles tests/Unit
for i in $(seq -w 1 ${SIZE.changed - 11}); do { printf '<?php\n// role part %s\n' "$i"; head -c 3000 /dev/zero | tr '\0' x; echo; } > app/Roles/Part$i.php; done
for i in $(seq -w 1 10); do printf '<?php\n// a test of Part%s\n' "$i" > tests/Unit/Part"$i"Test.php; done`;

async function tty(argv, { cwd, env }, answers) {
  veraBefore(argv, { cwd, env });
  let out = '';
  let err = '';
  const stdin = Readable.from([`${answers.join('\n')}\n`]);
  stdin.isTTY = true;
  const code = await main(argv, { stdin, stdout: { isTTY: true, write: (s) => (out += s) }, stderr: { write: (s) => (err += s) }, env, cwd });
  return { code, out, err };
}

// A stand-in claude (as review.test.js's): each launch answers with the next of `results`; it keeps
// each launch's arguments, its input folder's file names and its index.json.
function claudeWith(results, before = []) {
  const dir = realpathSync(tempDir('claude'));
  results.forEach((r, i) => {
    writeFileSync(join(dir, `r${i}.json`), `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 3, usage: { input_tokens: 5, output_tokens: 6 }, result: 'done', structured_output: r })}\n`);
    writeFileSync(join(dir, `b${i}.sh`), `${before[i] ?? ':'}\n`);
  });
  writeFileSync(join(dir, 'n'), '0');
  const path = join(dir, 'claude');
  writeFileSync(path, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "2.1.316 (Claude Code)"; exit 0; fi
n=$(cat ${dir}/n); echo $((n+1)) > ${dir}/n
for a in "$@"; do printf '%s\\n' "$a"; done > ${dir}/args$n
inputs=$(sed -n '/^--add-dir$/{n;p;}' ${dir}/args$n)
ls "$inputs" > ${dir}/$n-names
for f in index.json findings.json findings-to-check.json; do [ -f "$inputs/$f" ] && cp "$inputs/$f" ${dir}/$n-$f; done
[ -d "$inputs/docs" ] && (cd "$inputs/docs" && find . -type f | sort | while read -r p; do printf '%s %s %s\\n' "$(git hash-object "$p")" "$(stat -f %Lp "$p")" "\${p#./}"; done) > ${dir}/$n-docs
[ -d "$inputs/docs" ] && (touch "$inputs/docs/new.md" 2>/dev/null && echo yes || echo no) > ${dir}/$n-docs-write
. ${dir}/b$n.sh
echo '${INIT}'
for f in "$inputs"/*; do [ -f "$f" ] && printf '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t","name":"Read","input":{"file_path":"%s"}}]}}\\n' "$f"; done
cat ${dir}/r$n.json
`, { mode: 0o755 });
  const read = (name) => (existsSync(join(dir, name)) ? readFileSync(join(dir, name), 'utf8') : null);
  const docs = (n) => (read(`${n}-docs`) ?? '').split('\n').filter(Boolean).map((l) => {
    const [sha, mode, ...p] = l.split(' ');
    return { sha, mode, path: p.join(' ') };
  });
  return { docs, docsWritable: (n) => (read(`${n}-docs-write`) ?? '').trim(), path, args: (n) => readFileSync(join(dir, `args${n}`), 'utf8').split('\n'), names: (n) => (read(`${n}-names`) ?? '').split('\n').filter(Boolean), input: (n, name) => read(`${n}-${name}`), launches: () => Number(readFileSync(join(dir, 'n'), 'utf8')) };
}
const watch = (claude) => ({ claude: claude.path, status: green, check: () => [] });

const clean = { verdict: 'pass', findings: [] };
const ADDED = 4;
const finding = { id: 'E1', severity: 'blocking', category: 'correctness', file: 'app/Team.php', line: ADDED, symbol: 'rename', basis: { kind: 'ac', ref: 'AC-PMT-31.1' }, claim: 'The rename drops the members.' };
const LENSES = ['blind-hunter', 'edge-cases', 'verification-gap', 'intent-alignment', 'security', 'architecture'];

launchTest('58h-7: a Thudos-sized ticket (x2) goes plan → build → every review lens and the check → fix → review round 2 with no launch refused', { timeout: 600_000 }, async () => {
  const f = installed({ config: CONFIG, files: thudosSizedFiles() });
  const key = createKeyPair(f.env);
  writePublicKeyFile(f.root, key.keyId, key.publicPem);
  writeToken(f.env, TOKEN);
  writeFileSync(join(f.home, '.config', 'mirai', 'config.toml'), 'schema_version = 1\n[git]\nauthor_name = "Test Author"\nauthor_email = "author@example.com"\n', { mode: 0o600 });
  f.git('add', '-A');
  f.git('commit', '-qm', 'key');
  const io = { cwd: f.root, env: f.env };
  const approved = await tty(['approve', 'PMT-31', '--file', 'docs/mirai/tickets/PMT-31.md'], io, ['a', 'PMT-31']);
  assert.equal(approved.code, EXIT.OK, approved.err + approved.out);

  // Plan: the ticket's 14 ADRs, 20 conventions files and the index compete for one launch.
  const planClaude = claudeWith([{ plan: PLAN }]);
  const p = await runPlan({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchTokens: [mintLaunchToken(), mintLaunchToken()], launchOptions: watch(planClaude) });
  assert.equal(p.outcome, 'waiting', JSON.stringify(p.problems ?? p.why));
  assert.equal((await tty(['approve', 'PMT-31', '--plan'], io, ['a', 'PMT-31'])).code, EXIT.OK);
  const store = openStore(io);
  writeBaseline(store, { schema_version: 1, sha: snapshot(io).baseSha, levels: { unit: PASSED, feature: PASSED } }, loadSigner(f.env, store));

  // Build (launch 0): 50 changed files. Review round 1 (launches 1–6: every lens; 7: the check).
  // Fix (launch 8). Review round 2 (launch 9: one combined pass with the delta and the old finding).
  const lensResults = LENSES.map((l) => (l === 'edge-cases' ? { verdict: 'changes', findings: [finding] } : clean));
  const results = [
    { status: 'done', summary: 'Changed 50 files.', tests_run: ['unit: pass'], checks_run: [] },
    ...lensResults,
    { checks: [{ id: 'F1', verdict: 'high' }] },
    { status: 'done', summary: 'Fixed what Rex found.', replies: [{ id: 'F1', outcome: 'fixed' }] },
    clean,
  ];
  const before = [CHANGE, ...LENSES.map(() => ':'), ':', 'printf "// members kept\\n" >> app/Team.php', ':'];
  const claude = claudeWith(results, before);
  const b = await runBuild({ cwd: f.root, env: f.env, ticket: 'PMT-31', launchToken: mintLaunchToken(), launchOptions: watch(claude), testRun: passing });
  assert.equal(b.outcome, 'handed-over', b.why);

  let r;
  try {
    r = await runReview({ cwd: f.root, env: f.env, ticket: 'PMT-31', nextToken: () => mintLaunchToken(), launchOptions: watch(claude) });
  } catch (err) {
    // BKT-61's stop: the lens after the last one that launched was refused while it was prepared.
    const lens = LENSES[claude.launches() - 1] ?? 'the check';
    assert.fail(`the review's ${lens} launch was refused (${err.code}): ${err.message}; the lens before it got ${claude.names(claude.launches() - 1).length} input files`);
  }
  const rec = JSON.parse(readFileSync(reviewPath(store, 'PMT-31', 1), 'utf8'));
  const refused = Object.entries(rec.passes ?? {}).filter(([, x]) => x.state !== 'returned').map(([name, x]) => `${name}: ${x.why}`);
  assert.deepEqual(refused, [], 'every lens launched (BKT-61: the edge-cases lens was refused)');
  assert.equal(r.outcome, 'changes', `${r.outcome}: ${r.why}`);
  assert.deepEqual(Object.keys(rec.passes), LENSES);
  // Each lens got its own folder: the blind hunter the diff only; every other lens fitted for itself.
  assert.deepEqual(claude.names(1).sort(), ['index.json', 'review-files.json', 'review.diff']);
  for (let n = 2; n <= LENSES.length; n++) {
    const names = claude.names(n);
    for (const must of ['review.diff', 'review-files.json', 'plan.md', 'ticket.md', 'index.json']) assert.ok(names.includes(must), `${LENSES[n - 1]} has ${must}`);
    const index = JSON.parse(claude.input(n, 'index.json'));
    assert.deepEqual(index.files.map((x) => x.name).sort(), names.filter((x) => x !== 'index.json' && x !== 'docs').sort(), `${LENSES[n - 1]}'s index.json names exactly its files`);
  }
  // The check, the fix round and round 2 launched too.
  assert.deepEqual(JSON.parse(claude.input(7, 'findings-to-check.json')).findings.map((x) => x.id), ['F1']);
  const fx = await runFix({ cwd: f.root, env: f.env, ticket: 'PMT-31', nextToken: () => mintLaunchToken(), launchOptions: watch(claude), testRun: passing });
  assert.equal(fx.outcome, 'handed-over', JSON.stringify(fx.rounds ?? fx.why));
  assert.deepEqual(JSON.parse(claude.input(8, 'findings.json')).findings.map((x) => x.id), ['F1']);
  const r2 = await runReview({ cwd: f.root, env: f.env, ticket: 'PMT-31', nextToken: () => mintLaunchToken(), launchOptions: watch(claude) });
  assert.equal(r2.outcome, 'pass', `${r2.outcome}: ${r2.why}`);
  assert.ok(claude.names(9).includes('delta.diff') && claude.names(9).includes('prior-findings.json'));
  assert.equal(claude.launches(), 10);

  // Unit 58i (58i-6): every launch has docs/, the approved commit's documents byte-equal (by their
  // git blob ids), read-only; every left-out file of every step and lens is there, by its docs/ path.
  const commit = snapshot(io).baseSha;
  const tree = new Map(f.git('ls-tree', '-r', commit).trim().split('\n').map((l) => { const [meta, path] = l.split('\t'); return [path, meta.split(' ')[2]]; }));
  let pointed = 0;
  for (const [stub, blind] of [[planClaude, -1], [claude, 1]]) for (const n of [...Array(stub.launches()).keys()]) {
    const docs = stub.docs(n);
    // The blind hunter sees the diff only, on purpose: no docs/ either.
    if (n === blind) {
      assert.deepEqual(docs, [], 'the blind hunter has no docs/');
      continue;
    }
    assert.ok(docs.length >= 46, `launch ${n} has the commit's documents in docs/ (${docs.length})`);
    for (const d of docs) {
      assert.equal(d.sha, tree.get(d.path), `launch ${n}: docs/${d.path} is byte-equal to the commit`);
      assert.equal(d.mode, '400', `launch ${n}: docs/${d.path} is read-only`);
    }
    assert.equal(stub.docsWritable(n), 'no', `launch ${n}: docs/ takes no new file`);
    const index = stub.input(n, 'index.json');
    const left = index ? JSON.parse(index).left_out ?? [] : [];
    const paths = new Set(docs.map((d) => d.path));
    for (const x of left.filter((e) => typeof e.path === 'string' && tree.has(e.path) && /^(docs|\.mirai\/context)\//.test(e.path))) {
      assert.ok(paths.has(x.path), `launch ${n}: the left-out ${x.path} is in docs/`);
      assert.equal(x.docs_path, `docs/${x.path}`);
      assert.match(x.why, /read it at docs\//);
      assert.doesNotMatch(x.why, /in the checkout/);
      pointed++;
    }
  }
  assert.ok(pointed > 0, 'the fixture leaves files out (twice Thudos size), each named by its docs/ path');
});
