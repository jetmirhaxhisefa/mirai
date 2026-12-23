// finish.mjs <work> [--dry-run] [--keep]
//
// The rehearsal's end (57-54, F189; Jet 2026-12-19: probe homes cleaned at every unit end):
//   1. R7's untoken.mjs: the probe's Claude token copy deleted, its gh logged out (its own config);
//   2. the result files copied to ~/.mirai-probe-results/u58i/<stamp>/ (home.mjs finish), first;
//   3. the home deleted when checks.json says pass; kept (its path printed) when it doesn't, or
//      with --keep.
// Nothing on GitHub is touched: r58i/integration, r58i-epic/SAMPLE-E60 and the epic's pull request
// stay for Jet to look at (README, "After the rehearsal").
// --dry-run: prints what would be copied, deleted and kept; changes nothing (without <work>: the steps).
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { KIND, WT } from './config.mjs';

export const RESULT_FILES = ['results/seed.json', 'results/setup.json', 'results/run.json', 'results/run-lines.txt', 'results/checks.json', 'log/session.txt', 'log/commands.tsv', 'r7.json'];

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const { probeHomes } = await import('../rehearsal-r7/token.mjs');
  const { finish, RESULTS, realHome } = await import('../home.mjs');
  const given = args.filter((a) => !a.startsWith('--'));
  if (!given.length && args.includes('--dry-run')) {
    console.log(`finish (dry run, no home given): 1. untoken.mjs <work>  2. copy ${RESULT_FILES.join(', ')} to ${join(realHome(), RESULTS, KIND, '<stamp>')}/  3. delete the home if results/checks.json says pass, else keep it and print its path`);
    process.exit(0);
  }
  const [work] = probeHomes(given.slice(0, 1));
  const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
  if (meta.kind !== KIND) throw new Error(`${work} isn't a 58i home (kind ${meta.kind})`);
  const checks = existsSync(join(work, 'results', 'checks.json')) ? JSON.parse(readFileSync(join(work, 'results', 'checks.json'), 'utf8')) : null;
  const ok = checks?.pass === true && !args.includes('--keep');
  const present = RESULT_FILES.filter((f) => existsSync(join(work, f)));
  if (args.includes('--dry-run')) {
    console.log(`finish (dry run; nothing changes): ${work}`);
    console.log(`  1. node ${join(WT, 'test', 'probes', 'rehearsal-r7', 'untoken.mjs')} ${work}`);
    console.log(`  2. copy to ${join(realHome(), RESULTS, KIND, '<stamp>')}/: ${present.join(', ') || 'none yet'}${present.length < RESULT_FILES.length ? ` (missing: ${RESULT_FILES.filter((f) => !present.includes(f)).join(', ')})` : ''}`);
    console.log(`  3. ${ok ? 'delete the home (checks.json: pass)' : `keep the home (${checks ? 'checks.json: FAIL' : 'no checks.json'}${args.includes('--keep') ? ', --keep' : ''})`}`);
  } else {
    const u = spawnSync(process.execPath, [join(WT, 'test', 'probes', 'rehearsal-r7', 'untoken.mjs'), work], { stdio: 'inherit' });
    if (u.status !== 0) throw new Error('untoken.mjs failed: nothing copied or deleted');
    const r = finish(work, { ok, results: present, kind: KIND, base: realHome() });
    console.log(`results: ${r.results ?? 'none'}; home ${r.kept ? `kept: ${work}` : 'deleted'}`);
  }
}
