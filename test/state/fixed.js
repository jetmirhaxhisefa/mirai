import { readFileSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { checkoutAt } from './old-faults.js';
import { runSeeds } from './run.js';

// Unit 58j (S1): each fault the random sequences found and 58j fixed, as its shortest sequence, answer by
// answer, so a later change of the generator can't lose it. fixed.json holds, per fault: `shows` (the
// rule it broke), `before` (a commit that still had it), the seed and the answers.
//   node test/state/fixed.js            today's code: none of them breaks a rule
//   node test/state/fixed.js --before   each one still breaks its rule on its `before`, with today's harness
export const FIXED = Object.freeze(JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), 'fixed.json'), 'utf8')));
const list = (of) => of.map(({ seed, only }) => ({ seed, only }));
// The same seed may be there twice: results are matched by their answers too.
const mine = (f, results) => results.find((r) => r.seed === f.seed && JSON.stringify(r.only ?? r.picked) === JSON.stringify(f.only)) ?? results.find((r) => r.seed === f.seed);

export async function replay({ run = runSeeds, of = FIXED, jobs = 4 } = {}) {
  const results = await run(list(of), { jobs, shrink: false });
  return of.map((f) => ({ ...f, broken: mine(f, results)?.broken ?? null, trace: mine(f, results)?.trace ?? [] }));
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  let bad = 0;
  if (process.argv.includes('--before')) {
    for (const before of new Set(FIXED.map((f) => f.before))) {
      const dir = checkoutAt(before);
      try {
        const { runSeeds: run } = await import(`file://${join(dir, 'test/state/run.js')}`);
        for (const f of await replay({ run, of: FIXED.filter((x) => x.before === before) })) {
          const same = f.broken?.id === f.shows;
          if (!same) bad += 1;
          process.stdout.write(`${same ? 'shows it' : 'NOT SHOWN'}: ${f.fault} (seed ${f.seed}, ${f.only.length} answers)${same ? '' : `: ${f.broken?.id ?? 'no rule broken'}`}\n`);
        }
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    }
  } else {
    for (const f of await replay()) {
      if (f.broken) bad += 1;
      process.stdout.write(`${f.broken ? 'BROKEN' : 'fine'}: ${f.fault} (seed ${f.seed})${f.broken ? `: ${f.broken.id}\n${f.trace.map((l) => `    ${l}`).join('\n')}` : ''}\n`);
    }
  }
  process.exitCode = bad ? 1 : 0;
}
