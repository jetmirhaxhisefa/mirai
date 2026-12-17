// R2 (B2), unit 56b: r2.mjs <work>. A two-ticket queue (SAMPLE-142, -143), unattended, stand-in
// launches. Three injected faults (steps.mjs, inject.json) stop the run in turn:
//   1. a broken .mirai/config.toml committed to main between two steps of a ticket (drive.js's
//      next-step read);
//   2. an untracked file in the way of the ticket's branch (drive.js's branch switch);
//   3. a step that returns nothing: a throw outside the named sites, caught by the queue's net.
// Pass, each time: run state stopped; run_finished.stop_reason error with error_where; report_saved
// before notified; the notification reads "run stopped: an unexpected error"; nothing secret in the
// run log. Then, after the fix, `mirai resume` continues the same ticket.
import { existsSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APPROVE, WT, check, probe } from './lib.mjs';
const p = probe(process.argv[2]);
const results = [];
const { openStore } = await import(`${WT}/src/store/home.js`);
const { readRunLog, runIds } = await import(`${WT}/src/store/run-log.js`);
const { readRunState } = await import(`${WT}/src/store/run.js`);
const { readJournal } = await import(`${WT}/src/store/journal.js`);
const { readTicketStatus } = await import(`${WT}/src/store/tickets.js`);
const store = () => openStore({ cwd: p.root, env: p.env });
const DRY = { R56_DRY: '1' };
const notes = () => (existsSync(join(p.work, 'notify.log')) ? readFileSync(join(p.work, 'notify.log'), 'utf8').split('\n').filter(Boolean) : []);

p.seed('r2');
const r0 = p.mirai('r2-plans', ['run', 'SAMPLE-142', 'SAMPLE-143'], [], DRY);
check(results, 'both plans wait at their gates', /SAMPLE-142/.test(r0.text) && /SAMPLE-143/.test(r0.text), `exit ${r0.code}`);
for (const t of ['SAMPLE-142', 'SAMPLE-143']) {
  const a = p.mirai(`r2-approve-${t}`, ['approve', t, '--plan'], APPROVE(t), DRY);
  check(results, `${t}'s plan approved`, a.code === 0, a.tail.slice(-200));
}

// The faults in turn: each one's run is the resume after the one before (its injection armed first).
function stopped(label, r, where) {
  const s = store();
  const runId = runIds(s).sort().at(-1);
  const lines = readRunLog(s, runId).lines;
  const fin = lines.filter((l) => l.event === 'run_finished').at(-1);
  const saved = lines.filter((l) => l.event === 'report_saved').at(-1);
  const notified = readJournal(s).events.filter((e) => e.type === 'notified' && e.event === 'run-ended').at(-1);
  const raw = JSON.stringify(lines);
  check(results, `${label}: the injected fault happened`, !existsSync(join(p.work, 'inject.json')));
  check(results, `${label}: run state stopped`, readRunState(s)?.state === 'stopped', readRunState(s)?.state);
  check(results, `${label}: run_finished stop_reason error, error_where ${where}`, fin?.stop_reason === 'error' && fin?.stop_code === 'unexpected-error' && fin?.error_where === where, JSON.stringify({ stop_reason: fin?.stop_reason, stop_code: fin?.stop_code, error_where: fin?.error_where, error_code: fin?.error_code }));
  check(results, `${label}: report_saved before notified`, saved && notified && saved.seq < notified.seq, `report_saved seq ${saved?.seq}, notified seq ${notified?.seq}`);
  const line = notes().at(-1) ?? '';
  check(results, `${label}: the notification reads "run stopped: an unexpected error"`, /run stopped: an unexpected error/.test(line), line.split('\t').filter((x) => /MIRAI/.test(x)).join(' '));
  check(results, `${label}: nothing secret in the run log`, !/sk-ant|\/Users\/|not toml|expected a key|untracked working tree|overwritten/.test(raw));
  check(results, `${label}: the terminal said the error`, /an unexpected error \(/.test(r.text));
}
const arm = (inject) => writeFileSync(join(p.work, 'inject.json'), JSON.stringify(inject));
const resumed = (label, r, ticket, step) => check(results, `${label}: mirai resume continued ${ticket} at ${step}`, new RegExp(`\\[run\\] ${step}…`).test(r.text) && r.text.includes(ticket), r.tail.split('\n').filter((l) => /\[run\]/.test(l)).slice(0, 4).join(' / '));

arm({ after: 'runBuild', ticket: 'SAMPLE-142', fault: 'break-config' });
const run1 = p.mirai('r2-fault1-config', ['run', 'SAMPLE-142', 'SAMPLE-143'], [], DRY);
stopped('1 config', run1, 'next-step');
p.git('switch', '-q', 'main');
p.git('revert', '--no-edit', 'HEAD');
p.git('push', '-q', '--no-verify', p.bare, 'HEAD:main');
p.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
check(results, '1 config: fixed on main (the broken commit reverted)', !p.git('show', 'main:.mirai/config.toml').includes('[[[ not toml'));
arm({ after: 'runReview', ticket: 'SAMPLE-142', fault: 'block-branch' });
const run2 = p.mirai('r2-fault2-branch', ['resume'], [], DRY);
resumed('1 config', run2, 'SAMPLE-142', 'review');
stopped('2 branch', run2, 'branch-switch');
rmSync(join(p.root, 'backend/tests/Feature/R55Sample142Test.php'));
arm({ after: 'runReview', ticket: 'SAMPLE-143', fault: 'null-result' });
const run3 = p.mirai('r2-fault3-net', ['resume'], [], DRY);
resumed('2 branch', run3, 'SAMPLE-142', 'qa');
stopped('3 net', run3, 'queue');
const run4 = p.mirai('r2-resume', ['resume'], [], DRY);
resumed('3 net', run4, 'SAMPLE-143', 'qa'); // its review record was saved before the step's null result
check(results, 'the queue ends: both tickets have their PRs', /SAMPLE-143/.test(run4.text) && readRunState(store())?.state === 'finished', `${readRunState(store())?.state}; ${run4.tail.slice(-300)}`);
writeFileSync(join(p.work, 'r2-results.json'), `${JSON.stringify(results, null, 2)}\n`);
console.log(`R2: ${results.every((r) => r.ok) ? 'PASS' : 'FAIL'} (${results.filter((r) => r.ok).length}/${results.length})`);
