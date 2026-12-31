import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

// Unit 58j (S1): is the sequence test strong enough? It runs on MIRAI as it was just before each of
// eleven known faults was fixed. A fault counts as found when a sequence fails there the way that
// fault shows itself (`shows`), fails the same way when it is played again, and doesn't on the commit
// that fixed it. Other failures of the old code are passed over. The old code is taken from git
// into a temporary folder; this checkout isn't touched.
//   node test/state/old-faults.js                 all of them
//   node test/state/old-faults.js F286 F303       some
//   --seeds 200 (how many to try for each), --jobs 4

// The first commit of each fix that changed src/.
export const FAULTS = Object.freeze({
  F274: { fix: '73a1bd24', shows: '^(same-stop|old-result): after (retry|session): build-blocked' },
  F284: { fix: '86242dfe', shows: '^old-result: after a new plan: build-' },
  F286: { fix: 'f46c6fc6', shows: '^old-result: after its wake: ' },
  F288: { fix: 'f46c6fc6', shows: '^forgotten: .*in-progress, its next step is build' },
  F292: { fix: 'f683cc53', shows: '^old-result: a plan you rejected waits' },
  F295: { fix: '485b2197', shows: '^(decision: .* launched while its plan is rejected|lands: .*its plan is rejected)' },
  F302: { fix: '75da4bd6', shows: '^(same-stop|old-result): after (retry|session): build-red-confirmed' },
  F303: { fix: '8b2d4594', shows: '^(same-stop|old-result): after (retry|session): build-handed-over' },
  F305: { fix: '4b3cab59', shows: '^not-ours: (ship refused: remote-moved|parked as remote-moved)' },
  F308: { fix: '1a464db8', shows: '^not-ours: (ship refused: remote-moved|parked as remote-moved)' },
  F310: { fix: 'ab897ded', shows: '^lost: the ticket a fix said' },
});
const ROOT = dirname(dirname(dirname(fileURLToPath(import.meta.url))));

export function checkoutAt(commit) {
  const dir = realpathSync(mkdtempSync(join(tmpdir(), 'mirai-58j-old-')));
  const tar = execFileSync('git', ['-C', ROOT, 'archive', '--format=tar', commit], { maxBuffer: 1024 * 1024 * 1024 });
  execFileSync('tar', ['-x', '-C', dir], { input: tar });
  // Today's harness on the old code.
  for (const p of ['test/state', 'test/helpers', 'test/tests/run-fixture.js', 'test/proofs/fixture.js']) {
    mkdirSync(dirname(join(dir, p)), { recursive: true });
    cpSync(join(ROOT, p), join(dir, p), { recursive: true });
  }
  // fast.js reads it: only here may a swap marked `old` find nothing to replace.
  writeFileSync(join(dir, 'test/state/old-checkout'), `${commit}\n`);
  return dir;
}

export async function findFault(name, { seeds = 200, jobs = 4, say = () => {} } = {}) {
  const { fix, shows: target } = FAULTS[name];
  const [before, after] = [checkoutAt(`${fix}^`), checkoutAt(fix)];
  try {
    const old = await import(`file://${join(before, 'test/state/run.js')}`);
    const now = await import(`file://${join(after, 'test/state/run.js')}`);
    const tried = new Set();
    let ran = 0;
    for (let from = 1; from <= seeds; from += 25) {
      const list = Array.from({ length: Math.min(25, seeds - from + 1) }, (_, i) => ({ seed: from + i, target }));
      const broken = (await old.runSeeds(list, { jobs })).filter((r) => r.broken && r.broken.rule !== 'harness');
      ran += list.length;
      const fresh = [];
      for (const r of broken) {
        if (tried.has(`${r.broken.id} ${JSON.stringify(r.picked)}`)) continue;
        tried.add(`${r.broken.id} ${JSON.stringify(r.picked)}`);
        fresh.push(r);
      }
      if (!fresh.length) continue;
      const replay = fresh.map((r) => ({ seed: r.seed, only: r.picked, target }));
      const twice = await old.runSeeds(replay, { jobs, shrink: false });
      const again = await now.runSeeds(replay, { jobs, shrink: false });
      for (const r of fresh) {
        const x = again.find((y) => y.seed === r.seed);
        if (x && !x.broken && twice.find((y) => y.seed === r.seed)?.broken?.id === r.broken.id) {
          say(`${name}: found after ${ran} sequences (seed ${r.seed}): ${r.broken.id}\n  ${JSON.stringify(r.picked)}`);
          return { name, found: true, ran, id: r.broken.id, seed: r.seed, picked: r.picked };
        }
      }
    }
    say(`${name}: not found in ${ran} sequences${tried.size ? `; on both commits, or not twice: ${[...new Set([...tried].map((t) => t.split(' [')[0]))].join(' | ')}` : ''}`);
    return { name, found: false, ran };
  } finally {
    for (const d of [before, after]) rmSync(d, { recursive: true, force: true });
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const args = process.argv.slice(2);
  const opt = (k, d) => (args.includes(k) ? Number(args[args.indexOf(k) + 1]) : d);
  const names = args.filter((a) => Object.hasOwn(FAULTS, a));
  const out = [];
  for (const n of names.length ? names : Object.keys(FAULTS)) out.push(await findFault(n, { seeds: opt('--seeds', 200), jobs: opt('--jobs', 4), say: (l) => process.stdout.write(`${l}\n`) }));
  process.stdout.write(`\nfound ${out.filter((x) => x.found).length} of ${out.length}: ${out.map((x) => `${x.name} ${x.found ? `yes (${x.ran})` : 'no'}`).join(', ')}\n`);
  process.exit(0);
}
