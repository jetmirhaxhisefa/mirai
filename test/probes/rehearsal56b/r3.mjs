// R3 (F160), unit 56b: r3.mjs <work>. On the stand-in host, in SAMPLE-106's shape: a lone ticket
// built and shipped (its PR open, its branch on the host), then a line merged on main where the
// ticket's line is; you send it back (`mirai send-back`, your signed move to in-progress), and the
// run rebases it first, with a conflict. Pass: the conflict attempt leaves the
// host's ticket branch unchanged, with no <<<<<<< anywhere on the host; a stand-in Kai that resolves it
// leads to the checks, review and QA, then exactly one push of the resolved head. A second ticket
// whose stand-in Kai gives up parks rebase-conflict, and the host is unchanged.
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { APPROVE, WT, check, probe } from './lib.mjs';
const p = probe(process.argv[2]);
const results = [];
const DRY = { R56_DRY: '1' };
const C = 'backend/app/Http/Controllers/TaskController.php';
const { marker } = await import('./tickets.mjs');
const { openStore } = await import(`${WT}/src/store/home.js`);
const { readTicketStatus } = await import(`${WT}/src/store/tickets.js`);
// Every update of a host branch, kept (a bare repo keeps no reflog by default).
p.host('config', 'core.logAllRefUpdates', 'always');
// A commit whose controller has a conflict marker (the sample app's own files have none).
const marked = (sha) => /^(<<<<<<<|>>>>>>>) /m.test(p.host('show', `${sha}:${C}`));
// Every sha a host ticket branch has pointed at (its reflog) with a marker: the tips the host showed.
const markedTips = (...branches) => branches.flatMap((b) => updates(b)).filter(marked).length;
// The commits in a branch's history past main with a marker (what a PR's commit list shows).
const markedHistory = (branch) => p.host('rev-list', `refs/heads/main..refs/heads/${branch}`).split('\n').filter(Boolean).filter(marked);
const updates = (branch) => { try { return p.host('reflog', 'show', '--format=%H', `refs/heads/${branch}`).split('\n').filter(Boolean); } catch { return []; } };

p.seed('r3');
for (const t of ['SAMPLE-144', 'SAMPLE-145']) {
  p.mirai(`r3-plan-${t}`, ['run', t], [], DRY);
  const a = p.mirai(`r3-approve-${t}`, ['approve', t, '--plan'], APPROVE(t), DRY);
  check(results, `${t}'s plan approved`, a.code === 0);
  const s = p.mirai(`r3-ship-${t}`, ['run', t], [], DRY);
  check(results, `${t} built and its PR opened`, /PR https:\/\/github\.com\/acme\/app\/pull\/\d+/.test(s.text), s.tail.slice(-200));
}
const branchOf = (t) => p.git('for-each-ref', '--format=%(refname:short)', `refs/heads/feature/${t}-*`).split('\n')[0];
const b144 = branchOf('SAMPLE-144');
const b145 = branchOf('SAMPLE-145');
const before144 = p.host('rev-parse', `refs/heads/${b144}`);
const before145 = p.host('rev-parse', `refs/heads/${b145}`);
check(results, 'both branches are on the host', Boolean(before144 && before145), `${b144} ${before144.slice(0, 7)}, ${b145} ${before145.slice(0, 7)}`);

// Main moves: a line where both tickets' lines are (the end of the controller), merged by hand.
p.git('switch', '-q', 'main');
writeFileSync(join(p.root, C), `${p.git('show', `main:${C}`)}\n// r56b: a line merged on main meanwhile\n`);
p.git('commit', '-qam', 'R3: a line on main where the tickets add theirs');
p.git('push', '-q', p.bare, 'HEAD:main');
p.git('update-ref', 'refs/remotes/origin/main', 'HEAD');
// Its baseline, as you'd record it (mirai baseline) with the stand-in levels.
const { standInSteps } = await import('./steps.mjs');
const base = await (await standInSteps(p.work)).recordBaseline({ cwd: p.root, env: p.env });
check(results, 'main\'s new commit has its baseline', Boolean(base?.baseline), String(base?.baseline?.commit ?? '').slice(0, 7));

// SAMPLE-144: the stand-in Kai resolves it (main's controller, then its own line; no marker).
// Its fix answer replies "fixed" to every finding id in the findings.json it is given.
const replyAll = (t, status, extra) => `d=; prev=; for a in "$@"; do [ "$prev" = "--add-dir" ] && d=$a; prev=$a; done
r=$(grep -oE '"id": ?"[A-Z]+-?[0-9]+"' "$d/findings.json" | sed -E 's/.*"([^"]+)"$/\\1/' | sort -u | while read i; do printf '{"id":"%s","outcome":"fixed"},' "$i"; done)
printf '%s\\n' '{"type":"result","subtype":"success","is_error":false,"num_turns":3,"usage":{"input_tokens":5,"output_tokens":6},"result":"done","structured_output":{"status":"${status}",${extra}"tests_run":["unit: pass"],"checks_run":[],"replies":['"\${r%,}"']}}' > "$F/${t}.fix.json"
`;
p.answer('SAMPLE-144.fix.sh', `git show main:${C} > ${C} && printf '%s\\n' '${marker('SAMPLE-144')}' >> ${C}\n${replyAll('SAMPLE-144', 'done', '"summary":"Kept the line on main and added the ticket line after it.",')}`);
const SEND = (t) => ['finding 1: ?$=>Keep the line main has now next to this one', 'file \\(optional.*$=>', 'finding 2: ?$=>', 'note \\(one line.*$=>R3: main moved; send it back', `type ${t} to confirm: ?$=>${t}`];
const n0 = updates(b144).length;
const r = p.mirai('r3-sendback-144', ['send-back', 'SAMPLE-144'], SEND('SAMPLE-144'), DRY);
const steps = r.text.split('\n').filter((l) => /^\[run\] [a-z-]+…$/.test(l)).map((l) => l.slice(6, -1));
check(results, 'SAMPLE-144: rebase, then fix, checks, review, QA, proofs, ship', ['rebase', 'fix', 'review', 'qa', 'proofs', 'ship'].every((s) => steps.includes(s)), steps.join(', '));
check(results, 'SAMPLE-144: the attempt was a conflict', /doesn't apply cleanly on the latest base: one attempt/.test(r.text));
const after144 = p.host('rev-parse', `refs/heads/${b144}`);
const local144 = p.git('rev-parse', b144);
const n1 = updates(b144).length;
check(results, 'SAMPLE-144: exactly one push since the rebase, of the resolved head', n1 - n0 === 1 && after144 === local144, `host updates ${n0} → ${n1}; host ${after144.slice(0, 7)}, local ${local144.slice(0, 7)}`);
check(results, 'SAMPLE-144: the host\'s branch never pointed at a commit with markers', markedTips(b144) === 0, `${updates(b144).length} tips`);
const hist = markedHistory(b144);
console.log(`INFO  SAMPLE-144: commits with markers in the pushed history past main: ${hist.length} (${hist.map((x) => x.slice(0, 7)).join(', ')}): 53-21's attempt commit, an ancestor of the resolved head (F169)`);
check(results, 'SAMPLE-144: the resolved head has no marker', !/<<<<<<<|>>>>>>>/.test(p.git('show', `${local144}:${C}`)));

// SAMPLE-145: the stand-in Kai gives up; the attempt parks, the host unchanged.
p.answer('SAMPLE-145.fix.json', p.result({ status: 'blocked', summary: 'The two lines can\'t both stay.', blocked_reason: 'the conflict needs a decision' }));
const m0 = updates(b145).length;
const r2 = p.mirai('r3-sendback-145', ['send-back', 'SAMPLE-145'], SEND('SAMPLE-145'), DRY);
const st = readTicketStatus(openStore({ cwd: p.root, env: p.env }), 'SAMPLE-145')?.status;
check(results, 'SAMPLE-145: parked rebase-conflict', st?.state === 'blocked' && st?.park_reason === 'rebase-conflict', `${st?.state} ${st?.park_reason}; ${r2.tail.split('\n').filter((l) => /parked|\[run\]/.test(l)).slice(0, 5).join(' / ')}`);
check(results, 'SAMPLE-145: the host is unchanged', p.host('rev-parse', `refs/heads/${b145}`) === before145 && updates(b145).length === m0, `${m0} → ${updates(b145).length}`);
check(results, 'after both: no host branch ever pointed at a commit with markers', markedTips(b144, b145) === 0);
writeFileSync(join(p.work, 'r3-results.json'), `${JSON.stringify(results, null, 2)}\n`);
console.log(`R3: ${results.every((x) => x.ok) ? 'PASS' : 'FAIL'} (${results.filter((x) => x.ok).length}/${results.length})`);
