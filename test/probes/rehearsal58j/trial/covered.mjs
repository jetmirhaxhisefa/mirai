// covered.mjs <work>: which parts of the harness a home really ran, from what it left behind. The trial
// is done when every line says yes, or somebody has decided that a "no" is fine.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { openHome } from '../config.mjs';
import { STAGES } from '../approvals.mjs';
import { readActions } from '../proc.mjs';

export function covered({ actions = [], plan = null, approvals = null, start = null, run = null, load = 0, suite = null, quality = null, verdict = null, choices = null, setup = null, packets = false }) {
  const term = (f) => actions.some((a) => a.kind === 'terminal' && f(a));
  const did = (f) => (run?.actions ?? []).some(f);
  return {
    'the setup': Boolean(setup?.['redteam-status']),
    'the planning session': actions.some((a) => a.kind === 'session'),
    'a question answered from the sheet': Boolean(plan?.questions?.some((q) => q.used?.length)),
    'a question the sheet does not cover': Boolean(plan?.questions?.some((q) => q.uncovered > 0)),
    ...Object.fromEntries([1, 2, 3].map((n) => [`Jet's approval ${n}, with his minutes: ${STAGES[n].name}`, Boolean(approvals?.done?.some((d) => d.stage === n && d.kind !== 'decisions' && d.decision !== null && d.code === 0 && d.minutes))])),
    'Jet\'s decisions, recorded by the session': Boolean(plan?.said?.length && approvals?.done?.some((d) => d.kind === 'decisions')),
    'the whole set on the integration branch by MIRAI alone': Boolean(start?.set?.ok),
    'journeys.md made by the last approval, and merged by MIRAI': Boolean(start?.set?.ok && start?.context?.includes('.mirai/context/journeys.md')),
    'one /mirai run from a session': Boolean(run?.typed && run?.request),
    'a high-risk plan read and signed': did((a) => a.kind === 'read-plan' && a.decision === 'approve' && a.code === 0),
    'a high-risk plan refused': did((a) => a.kind === 'read-plan' && a.decision === 'reject' && a.code === 0),
    'a question answered during the run': did((a) => ['answer-plan', 'answer-park'].includes(a.kind) && a.code === 0),
    'the stop file, then a new harness attached': Boolean(run?.attached?.some((a) => /^stop file/.test(a.after ?? ''))),
    'the load written down': load > 1,
    'the suite and the named tests': Boolean(suite),
    'the readers\' packets': packets,
    'the readers\' verdicts and the end check': Boolean(quality?.end && Object.keys(quality.tickets).length),
    'the verdict on all six bars': Boolean(verdict && [1, 2, 3, 4, 5, 6].every((k) => verdict.bars[k])),
    'Jet\'s look at the choices': Boolean(choices?.length),
    'the merge': term((a) => a.why === 'merge' && a.code === 0),
  };
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const { work } = openHome(process.argv.slice(2));
  const read = (n) => (existsSync(join(work, 'results', n)) ? JSON.parse(readFileSync(join(work, 'results', n), 'utf8')) : null);
  const { readLoad } = await import('../machine.mjs');
  const c = covered({ actions: readActions(work), plan: read('plan.json'), approvals: read('approvals.json'), start: read('start.json'), run: read('run.json'), load: readLoad(work).length, suite: read('suite.json'), quality: read('quality.json'), verdict: read('verdict.json'), choices: read('choices.json'), setup: read('setup.json'), packets: existsSync(join(work, 'results', 'quality')) && readdirSync(join(work, 'results', 'quality')).length > 1 });
  for (const [k, v] of Object.entries(c)) console.log(`${v ? 'yes' : 'NO '} ${k}`);
}
