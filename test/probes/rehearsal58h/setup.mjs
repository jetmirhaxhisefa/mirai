// setup.mjs <work> [--dry-run] [--redo <step>]
//
// The probe home's setup, after seed, publish, Jet's gh login and Jet's token copy; before run.mjs.
// Each step as the developer does it in a terminal (R7's term.py, R7's answers), in this order:
//   verify-app      `mirai setup verify-app`: the feature map QA needs (ONE REAL LAUNCH)
//   approve-map     `mirai approve --file .mirai/context/feature-map.md`
//   commit-map      the approved map committed and pushed (R7's commitpush.mjs)
//   approve-high    `mirai approve SAMPLE-581 --file docs/mirai/team-roles/tickets/SAMPLE-581.md`
//   approve-forced  `mirai approve SAMPLE-582 --file …/SAMPLE-582.md`
//   forced-edit     SAMPLE-582's file edited on the integration branch after its approval, committed
//                   and pushed (docs.mjs forcedEdit): its plan step is then refused before any launch
//   baseline        `mirai baseline` at the integration branch's last commit (the test containers;
//                   no agent), last, so no later commit makes it stale
//   session-server  `mirai session-server install` for the probe's own Claude Code config
// Done steps are recorded in <work>/results/setup.json and skipped when run again (--redo <step>
// runs one again). A failing step stops the script with its log's tail.
//
// --dry-run (with or without <work>): prints the steps and their exact commands, checks the forced
// edit applies to the seeded ticket, and with <work> the home's state (seeded, published, token,
// gh); runs nothing.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { FORCED, HIGH, INITIATIVE, KIND, WT } from './config.mjs';
import { forcedEdit, ticketDoc } from './docs.mjs';

const R7 = join(WT, 'test', 'probes', 'rehearsal-r7');
const ticketPath = (id) => `docs/mirai/${INITIATIVE}/tickets/${id}.md`;

// The steps, in order: { name, what, argv?, answers?, env?, script? } (pure).
export function setupSteps(work) {
  return [
    { name: 'verify-app', what: 'the feature map (one real launch)', argv: ['setup', 'verify-app'], answers: 'none' },
    { name: 'approve-map', what: 'your approval of the feature map', argv: ['approve', '--file', '.mirai/context/feature-map.md'], answers: 'approve' },
    { name: 'commit-map', what: 'the approved map committed and pushed', script: [join(R7, 'commitpush.mjs'), work, 'setup: the feature map, approved'] },
    { name: 'approve-high', what: `your approval of ${HIGH}`, argv: ['approve', HIGH, '--file', ticketPath(HIGH)], answers: 'approve' },
    { name: 'approve-forced', what: `your approval of ${FORCED}`, argv: ['approve', FORCED, '--file', ticketPath(FORCED)], answers: 'approve' },
    { name: 'forced-edit', what: `${FORCED} edited after its approval, committed and pushed`, edit: true, script: [join(R7, 'commitpush.mjs'), work, `rehearsal (58h): ${FORCED} edited after its approval (forces its refused stop)`] },
    { name: 'baseline', what: 'the test baseline at the integration branch\'s last commit (no agent)', argv: ['baseline'], answers: 'confirm' },
    { name: 'session-server', what: 'MIRAI\'s server in the probe\'s Claude Code config', argv: ['session-server', 'install'], answers: 'none', env: { CLAUDE_CONFIG_DIR: join(work, 'claude-config') } },
  ];
}

// The term.py command line a step runs (for the dry run and the README), with R7's answers.
export async function commandOf(work, step) {
  if (step.script) return `${step.edit ? `(the edit to ${ticketPath(FORCED)}, then) ` : ''}node ${step.script.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`;
  const { ANSWERS } = await import(join(R7, 'lib.mjs'));
  const flags = [...Object.entries(step.env ?? {}).flatMap(([k, v]) => ['--env', `${k}=${v}`]), ...ANSWERS[step.answers].flat()];
  return `python3 ${join(R7, 'term.py')} ${work} setup-${step.name} ${flags.map((f) => (/[\s\\[\]()?$*|]/.test(f) ? `'${f}'` : f)).join(' ')} -- ${step.argv.join(' ')}`.replace(/ {2,}/g, ' ');
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry-run');
  const given = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--redo');
  const { probeHomes } = await import(join(R7, 'token.mjs'));
  const work = given ? probeHomes([given])[0] : dry ? '<work>' : null;
  if (!work) throw new Error('usage: setup.mjs <work> [--dry-run] [--redo <step>]');
  const steps = setupSteps(work);
  if (dry) {
    forcedEdit(ticketDoc(FORCED));
    console.log(`setup (dry run; nothing runs). The forced edit applies to the seeded ${FORCED}: ok.`);
    if (work !== '<work>') {
      const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
      const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
      const { tokenPath } = await import(`${WT}/src/sign/token.js`);
      const done = existsSync(join(work, 'results', 'setup.json')) ? JSON.parse(readFileSync(join(work, 'results', 'setup.json'), 'utf8')).steps : {};
      console.log(`home: kind ${meta.kind}${meta.kind === KIND ? '' : ' (NOT a 58h home)'}; seeded ${existsSync(join(work, 'repo', ticketPath(HIGH)))}; published ${typeof meta.published === 'string'}; token copy ${existsSync(tokenPath(env))}; gh ${existsSync(join(env.HOME, '.config', 'gh', 'hosts.yml'))}; done: ${Object.keys(done).filter((k) => done[k].code === 0).join(', ') || 'none'}`);
    }
    for (const [i, s] of steps.entries()) console.log(`${i + 1}. ${s.name}: ${s.what}\n   ${await commandOf(work, s)}`);
  } else {
    const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
    if (meta.kind !== KIND) throw new Error(`${work} isn't a 58h home (kind ${meta.kind})`);
    if (typeof meta.published !== 'string') throw new Error('publish.mjs first (Jet)');
    const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
    const { tokenPath } = await import(`${WT}/src/sign/token.js`);
    if (!existsSync(tokenPath(env))) throw new Error(`no token copy in ${work}: Jet runs token.mjs first`);
    if (!existsSync(join(env.HOME, '.config', 'gh', 'hosts.yml'))) throw new Error(`gh isn't logged in for ${work}: Jet runs ghlogin.mjs first`);
    const { pty } = await import(join(R7, 'lib.mjs'));
    const { applyForcedEdit } = await import('./seed.mjs');
    mkdirSync(join(work, 'results'), { recursive: true });
    const recPath = join(work, 'results', 'setup.json');
    const rec = existsSync(recPath) ? JSON.parse(readFileSync(recPath, 'utf8')) : { steps: {} };
    const redo = args.includes('--redo') ? args[args.indexOf('--redo') + 1] : null;
    for (const s of steps) {
      if (rec.steps[s.name]?.code === 0 && s.name !== redo) {
        console.log(`${s.name}: done already`);
        continue;
      }
      const at = new Date().toISOString();
      let r;
      if (s.script) {
        if (s.edit) applyForcedEdit(join(work, 'repo'));
        const out = spawnSync(process.execPath, s.script, { encoding: 'utf8', env: process.env });
        r = { code: out.status ?? -1, text: `${out.stdout ?? ''}${out.stderr ?? ''}` };
      } else r = pty(work, `setup-${s.name}`, s.argv, { answers: s.answers, env: s.env ?? {} });
      rec.steps[s.name] = { code: r.code, at, tail: r.text.split('\n').filter(Boolean).slice(-4) };
      writeFileSync(recPath, `${JSON.stringify(rec, null, 2)}\n`);
      console.log(`${s.name}: exit ${r.code}`);
      if (r.code !== 0) {
        console.log(r.text.split('\n').slice(-30).join('\n'));
        process.exitCode = 1;
        break;
      }
    }
  }
}
