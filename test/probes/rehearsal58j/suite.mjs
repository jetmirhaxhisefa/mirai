// suite.mjs <work>
//   Bar 3's part for a script: the whole suite and every named test, on the epic's last commit, through
//   MIRAI's own test runner in the project's containers. After the run has ended, on a quiet machine.
//   - every check and test level, judged against the baseline MIRAI recorded before the sitting: a failure
//     the app had before the epic doesn't count, any other does;
//   - each test a landed ticket's Evidence line names, and each QA command one names: found, run, passed.
//   A result that tells nothing (Docker, a timeout) is asked for once more, then it stays open, and open
//   isn't a pass. A test that failed isn't run again: on a quiet machine a failure is one.
//   Writes results/suite.json with the commit it holds for. The probe's checkout goes back where it was.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { WT, openHome } from './config.mjs';
import { epicTip } from './shape.mjs';

// The whole judgement, its effects injected. `run(opts)`: MIRAI's runTest. `prove(evidence)`: MIRAI's
// proveInternal. `evidence`: [{ ticket, ac, kind, name }] of the landed tickets.
export async function suiteOf({ names, known, evidence, run, prove, compare, say = () => {} }) {
  const once = async (opts) => { try { return await run(opts); } catch (err) { return err.result ?? { outcome: 'error', code: err.code ?? 'error', why: err.message }; } };
  const levels = {};
  for (const name of names) {
    let r = await once({ name });
    let v = compare(r, known(name));
    if (v.verdict === 'unknown' && r.outcome !== 'fail') { r = await once({ name }); v = compare(r, known(name)); }
    levels[name] = { verdict: v.verdict, fresh: v.fresh, why: v.why ?? null, run: r.id ?? null };
    say(`${name}: ${v.verdict}${v.why ? ` (${v.why})` : ''}`);
  }
  // Each named test and command once, however many criteria name it.
  const named = {};
  for (const e of evidence.filter((x) => x.kind === 'test')) {
    for (const test of e.name.split(',').map((x) => x.trim())) {
      const key = `test ${test}`;
      if (!named[key]) {
        const ask = async () => (await prove({ x: { kind: 'test', name: test } })).x?.[0] ?? { outcome: 'error', why: 'no test level to run it in' };
        let r = await ask();
        if (r.outcome === 'error' && !/no test file|names \d+ files/.test(r.why ?? '')) r = await ask();
        named[key] = { outcome: r.outcome, why: r.why ?? null, run: r.run ?? null, for: [] };
        say(`${key}: ${r.outcome}${r.why ? ` (${r.why})` : ''}`);
      }
      named[key].for.push(e.ac);
    }
  }
  for (const e of evidence.filter((x) => x.kind === 'command')) {
    for (const name of e.name.split(',').map((x) => x.trim())) {
      const key = `command ${name}`;
      if (!named[key]) {
        let r = await once({ name });
        if (!['pass', 'fail'].includes(r.outcome)) r = await once({ name });
        named[key] = { outcome: ['pass', 'fail'].includes(r.outcome) ? r.outcome : 'error', why: r.why ?? r.code ?? null, run: r.id ?? null, for: [] };
        say(`${key}: ${named[key].outcome}`);
      }
      named[key].for.push(e.ac);
    }
  }
  const missing = (n) => /no test file|names \d+ files/.test(n.why ?? '');
  const wrong = [
    ...Object.entries(levels).filter(([, l]) => l.verdict === 'fail').map(([n, l]) => `${n}: ${l.fresh.join(', ')}`),
    ...Object.entries(named).filter(([, n]) => n.outcome === 'fail' || missing(n)).map(([k, n]) => `${k} (${n.for.join(', ')}): ${n.why ?? 'failed'}`),
  ];
  const open = [
    ...Object.entries(levels).filter(([, l]) => l.verdict === 'unknown').map(([n, l]) => `${n}: ${l.why}`),
    ...Object.entries(named).filter(([, n]) => n.outcome === 'error' && !missing(n)).map(([k, n]) => `${k}: ${n.why ?? 'no result'}`),
  ];
  return { pass: names.length > 0 && !wrong.length && !open.length, levels, named, wrong, open };
}

// Runs `fn` with the probe's checkout on `commit`, and puts it back, whatever happens.
export async function onCommit(git, commit, fn) {
  if (git('status', '--porcelain')) throw new Error('the probe\'s checkout has changes: nothing run');
  const branch = git('rev-parse', '--abbrev-ref', 'HEAD');
  const back = branch === 'HEAD' ? ['--detach', git('rev-parse', 'HEAD')] : [branch];
  git('switch', '-q', '--detach', commit);
  try { return await fn(); } finally { git('switch', '-q', ...back); }
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const { work } = openHome(process.argv.slice(2));
  const { busy, machine } = await import('./machine.mjs');
  const { runningRequest, storeOf } = await import('./world.mjs');
  const { readLogs } = await import('./count.mjs');
  const { snapshot, trustedConfig } = await import(`${WT}/src/trust/snapshot.js`);
  const { branchKeys } = await import(`${WT}/src/sign/keys.js`);
  const { knownFailures, readBaseline } = await import(`${WT}/src/baseline/store.js`);
  const { againstBaseline } = await import(`${WT}/src/baseline/compare.js`);
  const { runTest } = await import(`${WT}/src/tests/run.js`);
  const { proveInternal } = await import(`${WT}/src/agent/qa.js`);
  const { acEvidence } = await import(`${WT}/src/tickets/evidence.js`);
  const freeze = JSON.parse(readFileSync(join(work, 'results', 'freeze.json'), 'utf8'));
  if (await runningRequest(work)) throw new Error('MIRAI\'s run is still going');
  const b = busy(machine(work));
  if (b.length) throw new Error(`something else heavy runs on this Mac: ${b.join('; ')}`);
  const root = join(work, 'repo');
  const { env, store } = await storeOf(work);
  const git = (...a) => { const r = spawnSync('/usr/bin/git', a, { cwd: root, env: store.gitEnv, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }); if (r.status !== 0) throw new Error(`git ${a.join(' ')}: ${r.stderr}`); return r.stdout.trim(); };
  const { journal } = readLogs(store.dir);
  const tip = epicTip(journal, freeze.epic);
  if (!tip) throw new Error('nothing landed');
  const landed = [...new Set(journal.filter((e) => e.type === 'landed' && freeze.tickets.some((t) => t.id === e.ticket)).map((e) => e.ticket))];
  const evidence = landed.flatMap((ticket) => Object.entries(acEvidence(git('show', `${tip}:${join(freeze.epic_path, '..', 'tickets', `${ticket}.md`)}`))).map(([ac, e]) => ({ ticket, ac, ...e })));
  const trust = snapshot({ cwd: root, env });
  const config = trustedConfig(trust);
  const baseline = readBaseline(store, trust.baseSha, { keys: branchKeys(store.checkout, store.branch, store.gitEnv) });
  if (!baseline?.complete) throw new Error(`no complete baseline for ${trust.baseSha.slice(0, 12)}: node plan.mjs records it before the sitting`);
  const all = config.testing?.levels ?? [];
  const plain = all.filter((l) => l.script !== true && l.qa_command !== true);
  const run = (o) => runTest({ cwd: root, env, trust, by: 'mirai', ...o });
  const r = await onCommit(git, tip, () => suiteOf({
    names: [...Object.keys(config.checks ?? {}), ...plain.map((l) => l.name)], known: (n) => knownFailures(baseline, n), evidence, run,
    prove: (e) => proveInternal({ cwd: root, env, evidence: e, levels: all, testRun: run }), compare: againstBaseline, say: (l) => console.log(`${new Date().toISOString().slice(11, 19)} ${l}`),
  }));
  writeFileSync(join(work, 'results', 'suite.json'), `${JSON.stringify({ tip, at: new Date().toISOString(), tickets: landed, ...r }, null, 2)}\n`);
  for (const w of r.wrong) console.log(`WRONG ${w}`);
  for (const o of r.open) console.log(`open  ${o}`);
  console.log(`suite on ${tip.slice(0, 12)}: ${r.pass ? 'PASS' : 'FAIL'}; ${Object.keys(r.levels).length} levels and checks, ${Object.keys(r.named).length} named tests and commands`);
  process.exitCode = r.pass ? 0 : 1;
}
