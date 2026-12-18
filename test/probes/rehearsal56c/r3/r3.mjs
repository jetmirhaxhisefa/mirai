// R3 (unit 56c, spec A.5): r3.mjs <work> [a|c|d|e …]. Stand-ins only (prep.mjs here: a stand-in
// claude, a fake `gh` over a bare repo, a dummy token): no Claude usage. Each case seeds its own lone
// tickets, then drives `mirai` in a pty as a developer would.
//   (a) F172: a blocked green half that changed 2 files and added 1 leaves the tree clean on the
//       integration branch, its work a cut-short patch (cause blocked); the next ticket's run goes on.
//   (b) F173: on that ticket's branch, an untracked docs/mirai/other/interview.md survives
//       `mirai discard`, which lists every file; `--also` removes a named new file.
//   (c) F176: A's run stopped for you; `mirai run B` starts and names A; `mirai resume` names the
//       command; `mirai run A` continues A.
//   (d) F175: one GraphQL fault at `gh pr create` opens the PR after the retry; two give the branch
//       and the exact command; after that command, the next run finds the PR (no second one).
//   (e) F171: supervised, a wrong red test's re-plan waits at gate-plan; a second wrong test parks
//       bad-plan; a first one after your rejection of the plan parks at once.
// Writes <work>/r3-results.json.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APPROVE, WT, check, probe } from './lib.mjs';
import { C, testPath } from './tickets.mjs';

const p = probe(process.argv[2]);
const only = process.argv.slice(3);
const want = (k) => !only.length || only.includes(k);
const results = [];
const DRY = { R56_DRY: '1' };
const { openStore } = await import(`${WT}/src/store/home.js`);
const { readTicketStatus } = await import(`${WT}/src/store/tickets.js`);
const { readJournal } = await import(`${WT}/src/store/journal.js`);
const { readRunState } = await import(`${WT}/src/store/run.js`);
const store = () => openStore({ cwd: p.root, env: p.env });
const status = (t) => readTicketStatus(store(), t)?.status ?? null;
const branchOf = (t) => p.git('for-each-ref', '--format=%(refname:short)', `refs/heads/feature/${t}-*`).split('\n').filter(Boolean).sort().at(0) ?? '';
const onBranch = () => p.git('rev-parse', '--abbrev-ref', 'HEAD');
const porcelain = () => p.git('status', '--porcelain');
const runLines = () => {
  const dir = join(store().dir, 'runs');
  return existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.jsonl')).flatMap((f) => readFileSync(join(dir, f), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l))) : [];
};
const events = () => readJournal(store()).events;
const RUN = ['type (SAMPLE-\\d+) to confirm: ?$=>SAMPLE-1', '\\[y/N\\] ?$=>n'];
const run = (label, args) => p.mirai(label, ['run', ...args], [], DRY);
// The plan gate: approve (a) or reject (r) with a reason, in the pty.
const plan = (t, decision = 'a', reason = '') => p.mirai(`plan-${decision}-${t}-${Date.now()}`, ['approve', t, '--plan'], [`\\[[a-zA-Z/]+\\] ?$=>${decision}`, ...(decision === 'r' ? [`reason \\(optional, one line\\): ?$=>${reason}`] : []), `type ${t} to confirm: ?$=>${t}`], DRY);
const blocked = (t, extra) => p.result({ status: 'blocked', summary: `stand-in: ${t} stops`, blocked_reason: 'stand-in (56c R3)', ...extra });
const wrong = (t, why) => blocked(t, { blocked_kind: 'red-test-wrong', wrong_tests: [{ file: testPath(t), why }] });
const DONE = (t) => p.result({ status: 'done', summary: `Added ${t}'s line.`, tests_run: ['unit: pass'], checks_run: [] });
// Plan approved: the first run stops at gate-plan; approve; then the next run goes on.
const planned = (t) => {
  run(`plan-${t}`, [t]);
  check(results, `${t}'s plan approved`, plan(t).code === 0);
};
void RUN;
// The stand-in answers for every ticket in tickets.mjs (prep wrote them for the tickets it knew).
{
  const { allTickets } = await import('./tickets.mjs');
  const missing = allTickets().filter(([id]) => !existsSync(join(p.work, 'fake', `${id}.plan.json`)));
  if (missing.length) {
    const { writeFake } = await import('./steps.mjs');
    const keep = ['SAMPLE-150', 'SAMPLE-152', 'SAMPLE-156', 'SAMPLE-157'].flatMap((t) => ['green.json', 'green.sh'].map((f) => [`${t}.${f}`, existsSync(join(p.work, 'fake', `${t}.${f}`)) ? readFileSync(join(p.work, 'fake', `${t}.${f}`)) : null]));
    writeFake(p.work);
    for (const [f, b] of keep) if (b) writeFileSync(join(p.work, 'fake', f), b);
    console.log(`INFO  stand-in answers written for ${missing.map(([id]) => id).join(', ')}`);
  }
}

if (want('a')) {
  p.seed('a');
  const t = 'SAMPLE-150';
  planned(t);
  // The green half changes the controller and routes and adds a file, then stops (blocked, other).
  p.answer(`${t}.green.sh`, `printf '%s\\n' '// 56c R3 (a): a line' >> ${C}\nprintf '%s\\n' '// 56c R3 (a): a route' >> backend/routes/api.php\nmkdir -p backend/app/Support && printf '%s\\n' '<?php // 56c R3 (a): new' > backend/app/Support/Flagged.php\n`);
  p.answer(`${t}.green.json`, blocked(t, { blocked_kind: 'other' }));
  const r = run(`a-run-${t}`, [t]);
  const cut = runLines().filter((l) => l.event === 'cut_short' && (l.item === t || l.ticket === t)).at(-1);
  check(results, '(a) F172: the blocked step ended the run (in-progress, for you)', status(t)?.state === 'in-progress', `${status(t)?.state}; ${r.tail.split('\n').slice(-6).join(' / ')}`);
  check(results, '(a) F172: the tree is clean, on the integration branch', porcelain() === '' && onBranch() === 'main', `on ${onBranch()}; ${porcelain() || 'clean'}`);
  check(results, '(a) F172: the work is a cut-short patch, cause blocked', cut?.cause === 'blocked', JSON.stringify(cut ?? null).slice(0, 300));
  const patch = cut?.patch ? join(store().dir, cut.patch) : null;
  if (patch && existsSync(patch)) {
    const text = readFileSync(patch, 'utf8');
    check(results, '(a) F172: the patch holds the 2 changed files and the new one', [C, 'backend/routes/api.php', 'backend/app/Support/Flagged.php'].every((f) => text.includes(f)), patch);
  } else console.log(`INFO  (a) the patch path from the run log: ${cut?.patch ?? '(none)'}; see the run's cut-short dir`);
  // The next ticket's run goes on from that clean tree (the spec's `mirai tickets --one` launches a
  // writer; any next command that needs a clean tree shows the same).
  const n = run('a-next-SAMPLE-151', ['SAMPLE-151']);
  check(results, '(a) F172: the next ticket\'s run goes on (its plan is written)', existsSync(join(store().dir, 'tickets', 'SAMPLE-151', 'plan.md')), n.tail.split('\n').slice(-4).join(' / '));

  // (b) F173: on SAMPLE-150's branch, two new files; discard keeps the one the plan doesn't name
  // and removes the one --also names.
  p.git('switch', '-q', branchOf(t));
  mkdirSync(join(p.root, 'docs', 'mirai', 'other'), { recursive: true });
  writeFileSync(join(p.root, 'docs', 'mirai', 'other', 'interview.md'), '# Another interview, in progress (56c R3 b)\n');
  writeFileSync(join(p.root, 'backend', 'app', 'Stray.php'), '<?php // 56c R3 (b): a stray new file\n');
  writeFileSync(join(p.root, C), `${readFileSync(join(p.root, C), 'utf8')}// 56c R3 (b): uncommitted\n`);
  const d = p.mirai(`b-discard-${t}`, ['discard', t, '--also', 'backend/app/Stray.php'], [`type ${t} to confirm: ?$=>${t}`], DRY);
  check(results, '(b) F173: discard lists every file', /docs\/mirai\/other\/interview\.md/.test(d.text) && /backend\/app\/Stray\.php/.test(d.text) && d.text.includes(C), d.text.split('\n').filter((l) => /kept|removed|goes back|goes:/.test(l)).join(' / '));
  check(results, '(b) F173: the interview survives', existsSync(join(p.root, 'docs', 'mirai', 'other', 'interview.md')));
  check(results, '(b) F173: --also removed the named file; the change went back', !existsSync(join(p.root, 'backend', 'app', 'Stray.php')) && !readFileSync(join(p.root, C), 'utf8').includes('(b): uncommitted') && d.code === 0, `exit ${d.code}`);
  p.git('switch', '-q', 'main');
}

if (want('c')) {
  // A's run stops for you on a blocked build (a stop that isn't a gate: a run waiting at a gate never
  // blocked another, 51k); B's run starts, names A, waits at its plan gate, then runs to its PR; then
  // `mirai resume` names A's command; A goes on: discard its blocked step, `mirai run A` to its PR.
  p.seed('c4');
  const [a, b] = ['SAMPLE-162', 'SAMPLE-163'];
  planned(a);
  p.answer(`${a}.green.json`, blocked(a, { blocked_kind: 'other' }));
  run(`c-run-${a}`, [a]);
  const sa = readRunState(store());
  check(results, `(c) F176: ${a}'s run stopped for you (a blocked build)`, sa?.state === 'stopped' && sa?.ticket === a, `${sa?.state} ${sa?.ticket}`);
  const rb = run(`c-run-${b}`, [b]);
  check(results, `(c) F176: mirai run ${b} starts and names ${a}`, rb.text.includes(`${a}'s run stopped for you and still waits: mirai run ${a}`) && existsSync(join(store().dir, 'tickets', b, 'plan.md')), rb.text.split('\n').filter((l) => l.includes(a)).slice(0, 2).join(' / '));
  check(results, `(c) ${b}'s plan approved`, plan(b).code === 0);
  const rb2 = run(`c-ship-${b}`, [b]);
  check(results, `(c) ${b}'s run ran to its end (PR)`, /PR https:\/\/github\.com\/acme\/app\/pull\/\d+/.test(rb2.text), rb2.tail.split('\n').slice(-3).join(' / '));
  const rs = p.mirai('c-resume', ['resume'], [], DRY);
  check(results, '(c) F176: mirai resume names the command', rs.text.includes(`mirai run ${a}`), rs.text.split('\n').filter((l) => l.includes(a)).slice(0, 2).join(' / '));
  const d = p.mirai(`c-discard-${a}`, ['discard', a], [`type ${a} to confirm: ?$=>${a}`], DRY);
  check(results, `(c) ${a}'s blocked step discarded`, d.code === 0, d.tail.split('\n').slice(-3).join(' / '));
  p.answer(`${a}.green.json`, DONE(a));
  const ra = run(`c-continue-${a}`, [a]);
  check(results, `(c) F176: mirai run ${a} continues it, to its PR`, /PR https:\/\/github\.com\/acme\/app\/pull\/\d+/.test(ra.text), `${status(a)?.state}; ${ra.tail.split('\n').slice(-3).join(' / ')}`);
}

if (want('d')) {
  const [one, two] = ['SAMPLE-154', 'SAMPLE-155'];
  // A second pass (after a harness fix) picks up from SAMPLE-155's stop, its terminal text kept.
  const again2 = existsSync(join(p.work, 'log', `d-run-${two}.txt`));
  if (!again2) {
  p.seed('d');
  planned(one);
  writeFileSync(join(p.work, 'ghfail'), '1\n');
  const r1 = run(`d-run-${one}`, [one]);
  const retries = runLines().filter((l) => l.event === 'host_retry');
  check(results, '(d) F175: one GraphQL fault: the PR opens after the retry', /PR https:\/\/github\.com\/acme\/app\/pull\/\d+/.test(r1.text) && retries.some((l) => l.what === 'mr-create' && l.status === 'graphql' && l.ok === true), `${JSON.stringify(retries)}; ${r1.tail.split('\n').slice(-3).join(' / ')}`);
  planned(two);
  writeFileSync(join(p.work, 'ghfail'), '2\n');
  }
  const r2 = again2 ? { text: readFileSync(join(p.work, 'log', `d-run-${two}.txt`), 'utf8') } : run(`d-run-${two}`, [two]);
  const cmd = /by hand: (gh pr create .+?) \(branch /.exec(r2.text.replace(/\n\s*/g, ' '))?.[1] ?? null;
  check(results, '(d) F175: two faults: the branch and the exact command', Boolean(cmd) && r2.text.includes(branchOf(two)), cmd ?? (r2.tail ?? r2.text).split('\n').slice(-6).join(' / '));
  if (cmd) {
    // The command, as you'd paste it, in the probe's environment (the fake gh on its PATH).
    const { execFileSync } = await import('node:child_process');
    const out = execFileSync('/bin/sh', ['-c', cmd], { cwd: p.root, env: p.env, encoding: 'utf8' });
    console.log(`$ ${cmd}\n${out.trim()}`);
    const again = run(`d-again-${two}`, [two]);
    const opened = events().filter((e) => e.type === 'mr_opened' && e.ticket === two);
    check(results, '(d) F175: after the command, the next run uses that PR (one PR)', opened.length <= 1 && /pull\/\d+/.test(again.text), `${opened.length} mr_opened; ${again.tail.split('\n').slice(-3).join(' / ')}`);
  }
}

if (want('e')) {
  const [t, u] = ['SAMPLE-156', 'SAMPLE-157'];
  // A second pass (after the claim fix found here) picks up after the approved re-plan.
  const resumed = events().some((e) => e.type === 'test_replaced' && e.ticket === t);
  if (!resumed) {
    p.seed('e');
    planned(t);
    p.answer(`${t}.green.json`, wrong(t, 'the test asserts a count the list never carries (stand-in, 56c R3 e)'));
    const r = run(`e-run-${t}`, [t]);
    const rep = events().filter((e) => e.type === 'test_replaced' && e.ticket === t);
    check(results, '(e) F171: the wrong test is replaced (test_replaced, set aside, re-planned)', rep.length === 1 && Boolean(branchOf(t) === '' || p.git('branch', '--list', `feature/${t}-*-replan-1`)), r.tail.split('\n').slice(-3).join(' / '));
    check(results, '(e) F171: supervised, the re-plan waits at gate-plan', /approve SAMPLE-156 --plan/.test(r.text), r.tail.split('\n').slice(-2).join(' / '));
    check(results, '(e) the re-plan approved', plan(t).code === 0);
  }
  p.answer(`${t}.green.json`, wrong(t, 'the test asserts a count the list never carries (stand-in, 56c R3 e)'));
  const second = run(`e-second-${t}-${Date.now()}`, [t]);
  const st = status(t);
  check(results, '(e) F171: a second wrong test parks bad-plan', st?.state === 'blocked' && st?.park_reason === 'bad-plan' && /again/.test(JSON.stringify(st) + second.text), `${st?.state} ${st?.park_reason}; ${second.tail.split('\n').slice(-4).join(' / ')}`);
  if (!resumed) {
    // After your rejection of the first plan, a first wrong test parks at once.
    run(`e-plan-${u}`, [u]);
    check(results, `(e) ${u}'s first plan rejected`, plan(u, 'r', 'Name the count field the way the list does').code === 0);
    run(`e-replan-${u}`, [u]);
    check(results, `(e) ${u}'s re-plan approved`, plan(u).code === 0);
    p.answer(`${u}.green.json`, wrong(u, 'the test asserts a count the list never carries (stand-in, 56c R3 e)'));
    const ru = run(`e-run-${u}`, [u]);
    const su = status(u);
    check(results, '(e) F171: a first wrong test after your rejection parks bad-plan at once', su?.state === 'blocked' && su?.park_reason === 'bad-plan' && !events().some((e) => e.type === 'test_replaced' && e.ticket === u), `${su?.state} ${su?.park_reason}; ${ru.tail.split('\n').slice(-4).join(' / ')}`);
  }
}

const prior = existsSync(join(p.work, 'r3-results.json')) ? JSON.parse(readFileSync(join(p.work, 'r3-results.json'), 'utf8')) : [];
const merged = [...prior.filter((x) => !results.some((y) => y.name === x.name)), ...results];
writeFileSync(join(p.work, 'r3-results.json'), `${JSON.stringify(merged, null, 2)}\n`);
console.log(`R3 ${only.join(',') || 'all'}: ${results.every((x) => x.ok) ? 'PASS' : 'FAIL'} (${results.filter((x) => x.ok).length}/${results.length})`);
