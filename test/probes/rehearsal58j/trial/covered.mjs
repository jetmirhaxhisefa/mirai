// covered.mjs <work>: which parts of the harness a home really ran, from what it left behind. The trial
// is done when every line says yes, or somebody has decided that a "no" is fine.
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { openHome } from '../config.mjs';
import { readActions } from '../proc.mjs';

export function covered({ actions = [], plan = null, sitting = null, run = null, load = 0, suite = null, quality = null, verdict = null, choices = null, setup = null, packets = false }) {
  const term = (f) => actions.some((a) => a.kind === 'terminal' && f(a));
  const did = (f) => (run?.actions ?? []).some(f);
  return {
    'setup, with a real red team': Boolean(setup?.['redteam-status']),
    'the planning session': actions.some((a) => a.kind === 'session'),
    'a question answered from the sheet': Boolean(plan?.questions?.some((q) => q.used?.length)),
    'a question the sheet does not cover': Boolean(plan?.questions?.some((q) => q.uncovered > 0)),
    'a document signed for the owner': Boolean(plan?.signatures?.some((s) => s.approved)),
    'a document refused with the owner\'s words': Boolean(plan?.signatures?.some((s) => !s.approved)),
    'the baseline before the sitting': term((a) => a.command === 'mirai baseline' && a.code === 0),
    'Jet\'s sitting, with his minutes': Boolean(sitting?.sittings?.some((s) => s.code === 0 && s.minutes)),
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
  const c = covered({ actions: readActions(work), plan: read('plan.json'), sitting: read('sitting.json'), run: read('run.json'), load: readLoad(work).length, suite: read('suite.json'), quality: read('quality.json'), verdict: read('verdict.json'), choices: read('choices.json'), setup: read('setup.json'), packets: existsSync(join(work, 'results', 'quality')) && readdirSync(join(work, 'results', 'quality')).length > 1 });
  for (const [k, v] of Object.entries(c)) console.log(`${v ? 'yes' : 'NO '} ${k}`);
}
