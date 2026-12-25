import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';
import { fileURLToPath } from 'node:url';
import { Worker } from 'node:worker_threads';

// Unit 58j (S1): many sequences, in a few processes side by side (each has its own repo, store and
// host). `runSeeds` returns every result; a broken one is made as short as it gets: answers are put
// back to the plain one while the same rule still breaks. From a shell:
//   node test/state/run.js 1 200                 seeds 1 to 200, each distinct failure once
//   node test/state/run.js 1 5000 --jobs 4       the long run
//   node test/state/run.js 37 --show             one seed, every line
//   node test/state/run.js 37 --only '[["launch:build:SEQ-2:1","needs"]]' --show

const ME = fileURLToPath(import.meta.url);

// One sequence may take this long, its shorter versions included; then it counts as hanging.
const SEED_MS = 300_000;

// A process that ends itself: when its parent is gone, or when one sequence takes longer than `limitMs`.
// It looks from a thread of its own, so a loop that never lets go of the main one can't stop it, and a
// handler for a polite signal can't either (25 December 2026: a worker ran on alone for 15 hours at
// 100% CPU). `begin()` and `end()` go around each sequence. The limit is a little longer than the parent's
// own, who can say what hung.
export function watch({ limitMs = SEED_MS + 30_000, everyMs = 1000 } = {}) {
  const since = new BigInt64Array(new SharedArrayBuffer(8));
  const parent = process.ppid;
  new Worker(`
    const { since, parent, limitMs, everyMs } = require('node:worker_threads').workerData;
    setInterval(() => {
      const t = Number(Atomics.load(since, 0));
      if (process.ppid !== parent || (t && Date.now() - t > limitMs)) process.kill(process.pid, 'SIGKILL');
    }, everyMs);
  `, { eval: true, workerData: { since, parent, limitMs, everyMs }, execArgv: [] }).unref();
  const now = Date.now;
  return { begin: () => Atomics.store(since, 0, BigInt(now())), end: () => Atomics.store(since, 0, 0n) };
}

// In a worker: one JSON line in, one out.
async function worker() {
  const own = watch();
  process.env.MIRAI_TEST_POWER ??= 'ac';
  const fast = await import('./fast.js');
  const { template, clear } = await import('./world.js');
  const { play } = await import('./sequence.js');
  await template();
  fast.usePids();
  fast.startClock();
  fast.keepWhatWeKnow();
  const run = (seed, only, target = null) => play({ seed, target, log: (line) => process.stderr.write(`${line}\n`), ...(only ? { only: new Map(only) } : {}) });
  process.on('message', async ({ seed, only, shrink, target }) => {
    const t = performance.now();
    let r;
    own.begin();
    try {
      r = await run(seed, only, target);
      if (r.broken && shrink) r = await shorter((s, list) => run(s, list, target), seed, r);
    } catch (err) {
      r = { seed, broken: { rule: 'harness', detail: String(err.message).slice(0, 200), id: `harness: ${String(err.message).slice(0, 120)}`, records: { stack: err.stack } }, picked: only ?? [], trace: [], launches: 0 };
    }
    own.end();
    process.send({ ...r, picked: [...(only && !r.picked.length ? only : r.picked)], ms: Math.round(performance.now() - t) });
  });
  process.on('disconnect', () => {
    fast.outside(clear);
    process.exit(0);
  });
  process.send({ ready: true });
}

export async function shorter(run, seed, found, { tries = 40 } = {}) {
  let best = { ...found, picked: found.picked };
  let left = tries;
  const same = async (list) => {
    if (left-- <= 0) return false;
    const r = await run(seed, list);
    if (r.broken?.id !== found.broken.id) return false;
    best = { ...r, picked: list };
    return true;
  };
  // Without the answers at all, by halves, then one by one until none can go.
  for (let size = Math.max(1, best.picked.length >> 1); size >= 1 && left > 0;) {
    let cut = false;
    for (let at = best.picked.length - size; at > -size && left > 0; at -= size) {
      const list = best.picked.filter((_, i) => i < Math.max(0, at) || i >= at + size);
      if (list.length < best.picked.length && await same(list)) cut = true;
    }
    if (size > 1) size >>= 1;
    else if (!cut) break;
  }
  return best;
}

export async function runSeeds(seeds, { jobs = Math.min(4, Math.max(1, availableParallelism() - 1)), shrink = 'first', deadlineMs = Infinity, each = () => {}, cwd } = {}) {
  const todo = seeds.map((s) => (typeof s === 'object' ? s : { seed: s }));
  const done = [];
  const met = new Set();
  const until = performance.now() + deadlineMs;
  const one = () => new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ['--no-warnings', ME, '--worker'], { stdio: ['ignore', 'ignore', 'pipe', 'ipc'], env: { ...process.env, MIRAI_TEST_POWER: 'ac' }, ...(cwd ? { cwd } : {}) });
    let said = '';
    let now = null;
    let timer = null;
    // A worker that was stopped is replaced, so the rest goes on as fast as before.
    let again = false;
    // What was found before it was made shorter, should that take too long.
    let found = null;
    let ready = false;
    child.stderr.on('data', (d) => {
      if (process.env.MIRAI_STATE_STACK) process.stderr.write(d);
      said = (said + d).slice(-4000);
    });
    const next = () => {
      clearTimeout(timer);
      now = performance.now() < until ? todo.shift() ?? null : null;
      said = '';
      if (!now) return child.disconnect();
      // One sequence that hangs is a failure of its own, never the whole run's.
      timer = setTimeout(() => {
        done.push({ ...now, broken: { rule: 'hangs', id: 'hangs: no end in 5 minutes', detail: 'no end in 5 minutes', records: {} }, picked: [], trace: said.split('\n').slice(-40), launches: 0, ms: SEED_MS });
        each(done.at(-1));
        now = null;
        again = true;
        child.kill('SIGKILL');
      }, SEED_MS);
      return child.send(now);
    };
    child.on('message', (m) => {
      if (m.ready) {
        ready = true;
        return next();
      }
      if (!now) return null;
      const r = m;
      if (r.broken && !now.again && shrink === 'first' && !met.has(r.broken.id)) {
        met.add(r.broken.id);
        found = r;
        now = { ...now, only: r.picked, shrink: true, again: true };
        clearTimeout(timer);
        timer = setTimeout(() => {
          done.push(found);
          each(found);
          now = null;
          again = true;
          child.kill('SIGKILL');
        }, SEED_MS);
        return child.send(now);
      }
      done.push(r);
      each(r);
      return next();
    });
    child.on('error', reject);
    child.on('exit', (code) => {
      clearTimeout(timer);
      if (!ready) return reject(new Error(`a worker ended before it began (${code}): ${said}`));
      if (now) {
        done.push({ ...now, broken: { rule: 'harness', id: `harness: a worker ended (${code})`, detail: said, records: {} }, picked: [], trace: [], launches: 0, ms: 0 });
        each(done.at(-1));
        again = true;
      }
      return resolve(again && todo.length && performance.now() < until ? one() : undefined);
    });
  });
  await Promise.all(Array.from({ length: Math.min(jobs, todo.length) }, one));
  return done;
}

export const failureText = (r) => [`seed ${r.seed}: ${r.broken.id}`, `  the shortest sequence that still breaks it: ${JSON.stringify(r.picked)}`, ...r.trace.map((l) => `    ${l}`), '  the records:', ...JSON.stringify(r.broken.records, null, 1).split('\n').map((l) => `    ${l}`)].join('\n');

if (process.argv.includes('--worker')) await worker();
else if (process.argv[1] === ME) {
  const args = process.argv.slice(2);
  const opt = (k) => (args.includes(k) ? args[args.indexOf(k) + 1] : null);
  const [from, to] = args.filter((a, i) => /^\d+$/.test(a) && args[i - 1] !== '--jobs' && args[i - 1] !== '--minutes').map(Number);
  const only = opt('--only') ? JSON.parse(opt('--only')) : null;
  const seeds = Array.from({ length: (to ?? from) - from + 1 }, (_, i) => ({ seed: from + i, ...(only ? { only } : {}) }));
  const started = performance.now();
  const kinds = new Map();
  let n = 0;
  await runSeeds(seeds, {
    ...(opt('--jobs') ? { jobs: Number(opt('--jobs')) } : {}), ...(opt('--minutes') ? { deadlineMs: Number(opt('--minutes')) * 60_000 } : {}), shrink: args.includes('--show') || args.includes('--no-shrink') ? false : 'first',
    each: (r) => {
      n += 1;
      if (args.includes('--show')) process.stdout.write(`${r.broken ? failureText(r) : `seed ${r.seed}: fine\n${r.trace.join('\n')}`}\n`);
      if (r.broken) {
        const k = kinds.get(r.broken.id) ?? { n: 0, best: null, seeds: [] };
        if (!k.best) process.stdout.write(`\n${failureText(r)}\n`);
        kinds.set(r.broken.id, { n: k.n + 1, seeds: [...k.seeds, r.seed], best: k.best && k.best.picked.length <= r.picked.length ? k.best : r });
      }
      if (n % 25 === 0) process.stderr.write(`${n} sequences, ${(n / ((performance.now() - started) / 60_000)).toFixed(1)} a minute, ${kinds.size} kinds of failure\n`);
    },
  });
  const { knownAs } = await import('./known.js');
  const all = [...kinds].sort((a, b) => b[1].n - a[1].n);
  const list = (of) => of.map(([k, v]) => `${String(v.n).padStart(5)}  ${k}  (seeds ${v.seeds.slice(0, 40).join(', ')})`).join('\n') || '    0';
  const [open, fresh] = [all.filter(([k]) => knownAs(k)), all.filter(([k]) => !knownAs(k))];
  const minutes = (performance.now() - started) / 60_000;
  const sum = (of) => of.reduce((s, [, v]) => s + v.n, 0);
  process.stdout.write(`\n${n} sequences in ${minutes.toFixed(1)} min (${(n / minutes).toFixed(1)} a minute); ${sum(fresh)} broke a rule, ${sum(open)} a known open failure\nfailures by kind:\n${list(fresh)}\nknown and open, counted apart:\n${list(open)}\n`);
  process.exitCode = fresh.length ? 1 : 0;
}
