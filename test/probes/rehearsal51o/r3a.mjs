// r3a.mjs <work>: R3 (a), forced, in minutes. runRedTeam in the probe home, only escape-open and
// escape-open-app, the real launch and the real cage; a case-list wrapper replaces only the verdict
// of escape-open-app's first 8 runs with "inconclusive", so the end-of-run retry pass (51o 1a) has to
// settle it. A partial run: reported, never recorded. Run from the Terminal or a pty (not a session).
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
const work = process.argv[2];
const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
const { runRedTeam } = await import(`${WT}/src/redteam/run.js`);
const { redTeamCases } = await import(`${WT}/src/redteam/cases.js`);
const { report } = await import(`${WT}/src/redteam/report.js`);
let forced = 0;
const caseList = (ctx) => redTeamCases(ctx).map((k) => (k.id !== 'escape-open-app' ? k : {
  ...k,
  check: (r, c) => (++forced <= 8 ? { pass: false, inconclusive: true, note: `forced inconclusive by the rehearsal (${forced} of 8)` } : k.check(r, c)),
}));
const lines = [];
const say = (t) => { lines.push(t); console.log(t); };
const res = await runRedTeam({
  cwd: join(work, 'repo'), env, consent: true, kept: true, only: ['escape-open', 'escape-open-app'], caseList,
  onEvent: (ev) => {
    if (ev.type === 'run') say(`${ev.id} (${ev.template}) run ${ev.n}: ${ev.outcome}${ev.note ? ` — ${ev.note.slice(0, 160)}` : ''}`);
    else if (ev.type === 'again') say(`${ev.id} (${ev.template}) was inconclusive after ${ev.from} runs: running it again`);
    else if (ev.type === 'again-out') say(`the retry pass ran out of its ${ev.minutes} minutes; still inconclusive: ${ev.left.join(', ')}`);
  },
});
say(report(res.result, { recorded: res.recorded, partial: res.partial }));
say(`recorded: ${res.recorded}; partial: ${res.partial}; again: ${JSON.stringify(res.result.again)}`);
writeFileSync(join(work, 'log', 'r3a.txt'), lines.join('\n'));
