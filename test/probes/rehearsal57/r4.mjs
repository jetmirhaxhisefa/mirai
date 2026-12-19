// Unit 57's rehearsal R4 (spec A.4, F189), 0 real launches: after R1 and R3 passed, their homes are
// gone and their results are in ~/.mirai-probe-results/<kind>/; a forced failing step keeps its home
// and prints its path (that home is then removed here, as the step is a forced one).
//   node test/probes/rehearsal57/r4.mjs
import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, readdirSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { PREFIX, RESULTS, realHome } from '../home.mjs';

const HOME = realHome();
const results = [];
const check = (name, ok, detail = '') => {
  results.push({ name, ok: Boolean(ok), detail: String(detail).slice(0, 600) });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? `: ${String(detail).slice(0, 300)}` : ''}`);
};
const homes = (kind) => readdirSync(HOME).filter((n) => n.startsWith(`${PREFIX}${kind}-`) && /^[A-Za-z0-9]{6}$/.test(n.slice(`${PREFIX}${kind}-`.length)));
for (const [kind, files] of [['u57-r1', ['r1-results.json']], ['u57-r1c', ['j2-results-SAMPLE-190.json']], ['u57-r3', ['r3-results.json', 'cost-review-seeded.md']]]) {
  check(`${kind}: no home left`, homes(kind).length === 0, homes(kind).join(', '));
  const dir = join(HOME, RESULTS, kind);
  const stamps = existsSync(dir) ? readdirSync(dir).sort() : [];
  const last = stamps.at(-1);
  check(`${kind}: its results kept in ~/${RESULTS}/${kind}/`, last && files.every((f) => existsSync(join(dir, last, f))), last ? `${last}: ${readdirSync(join(dir, last)).join(', ')}` : 'none');
}
// A forced failing step: a one-script home whose script exits 1.
const scratch = mkdtempSync(join(tmpdir(), 'u57-r4-'));
const script = join(scratch, 'fail.mjs');
writeFileSync(script, `import { probeHome } from ${JSON.stringify(new URL('../home.mjs', import.meta.url).pathname)};\nconst h = probeHome('u57-r4', { results: ['x.json'] });\nconsole.log(h);\nprocess.exitCode = 1;\n`);
const r = spawnSync(process.execPath, [script], { encoding: 'utf8' });
const kept = r.stdout.trim();
check('a forced failing step keeps its home and prints its path', kept && existsSync(kept) && r.stderr.includes(`probe home kept (a step failed): ${kept}`), r.stderr.trim());
if (kept && existsSync(kept) && kept.startsWith(join(HOME, `${PREFIX}u57-r4-`))) {
  chmodSync(kept, 0o700);
  rmSync(kept, { recursive: true, force: true });
}
rmSync(scratch, { recursive: true, force: true });
const pass = results.every((x) => x.ok);
console.log(`R4: ${pass ? 'pass' : 'FAIL'} (${results.filter((x) => x.ok).length}/${results.length})`);
process.exitCode = pass ? 0 : 1;
