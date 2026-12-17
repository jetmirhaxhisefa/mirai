// R1 (B1), unit 56b: r1.mjs <work>. conventions-web.md is merged into main; conventions-api.md is only
// on a feature branch, checked out in the work tree when each run starts. One lone ticket runs plan,
// build, review and one fix round with stand-in launches; each launch's index.json is kept. Pass:
// every launch lists context-conventions-web.md from the integration commit, none has
// conventions-api.md, and each prompt names the file. Then the api branch merges, and the next
// launch (another ticket's plan) gets both.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APPROVE, WT, check, probe } from './lib.mjs';
const p = probe(process.argv[2]);
const results = [];
const conventions = (service) => readFileSync(join(WT, 'registry/examples/context/conventions-backend.md'), 'utf8').replace('service: backend', `service: ${service}`).replace('id: sample-app-conventions-backend', `id: sample-app-conventions-${service}`).replace('# Conventions: backend', `# Conventions: ${service}`);
const T = 'SAMPLE-140';

// The tickets first (the seed commits on main), then the rules.
p.seed('r1');
writeFileSync(join(p.root, '.mirai/context/conventions-web.md'), conventions('web'));
p.git('add', '-A');
p.git('commit', '-qm', 'conventions-web.md, merged');
p.git('push', '-q', p.bare, 'HEAD:main');
p.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
p.git('switch', '-q', '-c', 'feature/api-rules');
writeFileSync(join(p.root, '.mirai/context/conventions-api.md'), conventions('api'));
p.git('add', '-A');
p.git('commit', '-qm', 'conventions-api.md, on a feature branch only');

// Rex's first review: one blocking finding on the ticket's line; Kai's fix round answers it.
const C = 'backend/app/Http/Controllers/TaskController.php';
const line = p.git('show', `main:${C}`).split('\n').length + 1; // the ticket's appended line (git's output is trimmed)
p.answer(`${T}.review1.json`, p.result({ verdict: 'changes', findings: [{ id: 'F1', severity: 'blocking', category: 'correctness', file: C, line, symbol: 'index', basis: { kind: 'ac', ref: `AC-${T}.1` }, claim: 'The count line has no comment saying what it counts.' }] }));
p.answer(`${T}.fix.sh`, `printf '%s\\n' '// r56b: the starred count, as the ticket says' >> ${C}\n`);
p.answer(`${T}.fix.json`, p.result({ status: 'done', summary: 'Said what the line counts.', tests_run: ['unit: pass'], checks_run: [], replies: [{ id: 'F1', outcome: 'fixed' }] }));

const integration0 = p.git('rev-parse', 'main');
const r1 = p.mirai('r1-run-plan', ['run', T], [], { R56_DRY: '1' });
check(results, 'the plan waits at its gate', /approve SAMPLE-140 --plan/.test(r1.text), `exit ${r1.code}`);
const ap = p.mirai('r1-approve-plan', ['approve', T, '--plan'], APPROVE(T), { R56_DRY: '1' });
check(results, 'the plan approved in the pty', ap.code === 0, ap.tail.slice(-300));
p.git('switch', '-q', 'feature/api-rules');
const r2 = p.mirai('r1-run-build', ['run', T], [], { R56_DRY: '1' });
check(results, 'the run reaches its PR', /opened|PR|built/.test(r2.text), r2.tail.slice(-400));

const caps = p.captures().filter((c) => c.ticket === T);
const steps = caps.map((c) => c.step);
check(results, 'launches: plan, build (red, green), review, fix, review', ['plan', 'red', 'green', 'review', 'fix'].every((s) => steps.includes(s)) && steps.filter((s) => s === 'review').length >= 2, steps.join(', '));
for (const c of caps) {
  const row = c.index?.files?.find((f) => f.name === 'context-conventions-web.md');
  check(results, `${c.k} ${c.step}: context-conventions-web.md from the integration commit`, row && row.from === '.mirai/context/conventions-web.md' && c.files.includes('context-conventions-web.md') && c.index.commit === integration0, row ? `${row.from} @ ${String(c.index.commit).slice(0, 7)}` : 'missing');
  check(results, `${c.k} ${c.step}: no conventions-api.md`, !JSON.stringify(c.index).includes('conventions-api') && !c.files.some((f) => f.includes('conventions-api')));
  check(results, `${c.k} ${c.step}: the prompt names the file`, /context-conventions-web\.md is the project's conventions/.test(c.prompt));
}
const review = caps.find((c) => c.step === 'review');
check(results, 'the review prompt: a broken rule is should-fix, category convention', /`should-fix` finding, category `convention`/.test(review?.prompt ?? ''));

// The api rules merge: the next launch (SAMPLE-141's plan) gets both.
p.git('switch', '-q', 'main');
p.git('merge', '-q', '--no-ff', '-m', 'Merge the api rules', 'feature/api-rules');
p.git('push', '-q', p.bare, 'HEAD:main');
p.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
p.seed('r1b');
const r3 = p.mirai('r1-run-plan-141', ['run', 'SAMPLE-141'], [], { R56_DRY: '1' });
const next = p.captures().filter((c) => c.ticket === 'SAMPLE-141');
const names = next[0]?.index?.files?.map((f) => f.name).filter((n) => n.startsWith('context-')) ?? [];
check(results, 'after the merge, the next launch gets both', JSON.stringify(names) === JSON.stringify(['context-conventions-api.md', 'context-conventions-web.md']), `${names.join(', ')} (exit ${r3.code})`);
writeFileSync(join(p.work, 'r1-results.json'), `${JSON.stringify(results, null, 2)}\n`);
console.log(`R1: ${results.every((r) => r.ok) ? 'PASS' : 'FAIL'} (${results.filter((r) => r.ok).length}/${results.length})`);
