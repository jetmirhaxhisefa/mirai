// setup.mjs <work> [--dry-run] [--redo <step>[,<step>…]] [--refresh]
//
// The probe home's setup, after seed, publish, Jet's gh login and Jet's token copy; before run.mjs.
// Each step as the developer does it in a terminal (R7's term.py, R7's answers), in this order:
//   verify-app       `mirai setup verify-app`: the feature map QA needs (ONE REAL LAUNCH)
//   approve-map      `mirai approve --file .mirai/context/feature-map.md`
//   commit-map       the approved map committed and pushed (R7's commitpush.mjs)
//   autonomous       `mirai autonomous on`: your licence (an epic run is autonomous with it, 58i-8)
//   approve-tickets  `mirai approve SAMPLE-6nn --file …` for the 19 tickets of the epic (58h's way;
//                    the set approval, 58i-13, needs the brief, the PRD and Vera first: its own tests
//                    cover it)
//   verify-lone      `mirai verify docs/mirai/tickets/SAMPLE-620.md`: Vera's check a lone ticket needs
//                    before its approval (ONE REAL LAUNCH)
//   approve-lone     `mirai approve SAMPLE-620 --file docs/mirai/tickets/SAMPLE-620.md`
//   baseline         `mirai baseline` at the integration branch's last commit (no agent), last
//   session-server   `mirai session-server install` for the probe's own Claude Code config
//   redteam-status   `mirai redteam status`: the stand-in green holds for the seeded key
// Done steps are recorded in <work>/results/setup.json and skipped when run again (--redo <step>
// runs one again; a comma list runs several). A failing step stops the script with its log's tail.
//
// --refresh: MIRAI moved in this checkout. Refreshes the probe as a developer does (R7's refresh.mjs:
// `mirai init --refresh`, its commits), rewrites the stand-in green result for the new framework key
// (rehearsal56/green.mjs), then redoes every step `mirai init --refresh` lists after the commit:
// baseline and session-server (F275: the session's server is registered against one trust commit;
// skipping it left the session, and every run it started, on the old MIRAI), then redteam-status.
//
// --dry-run (with or without <work>): prints the steps and their exact commands, and with <work> the
// home's state (seeded, published, token, gh); runs nothing.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { INITIATIVE, KIND, LONE, TICKETS, WT } from './config.mjs';

const R7 = join(WT, 'test', 'probes', 'rehearsal-r7');
const ticketPath = (id) => `docs/mirai/${INITIATIVE}/tickets/${id}.md`;
const lonePath = `docs/mirai/tickets/${LONE}.md`;

export function setupSteps(work) {
  return [
    { name: 'verify-app', what: 'the feature map (one real launch)', argv: ['setup', 'verify-app'], answers: 'none' },
    { name: 'approve-map', what: 'your approval of the feature map', argv: ['approve', '--file', '.mirai/context/feature-map.md'], answers: 'approve' },
    { name: 'commit-map', what: 'the approved map committed and pushed', script: [join(R7, 'commitpush.mjs'), work, 'setup: the feature map, approved'] },
    { name: 'autonomous', what: 'your licence for autonomous epic runs', argv: ['autonomous', 'on'], answers: 'approve' },
    ...TICKETS.map(([id]) => ({ name: `approve-${id}`, group: 'approve-tickets', what: `your approval of ${id}`, argv: ['approve', id, '--file', ticketPath(id)], answers: 'approve' })),
    { name: 'verify-lone', what: `Vera's check of ${LONE} (one real launch)`, argv: ['verify', lonePath], answers: 'none' },
    { name: 'approve-lone', what: `your approval of ${LONE}`, argv: ['approve', LONE, '--file', lonePath], answers: 'approve' },
    { name: 'baseline', what: 'the test baseline at the integration branch\'s last commit (no agent)', argv: ['baseline'], answers: 'confirm' },
    { name: 'session-server', what: 'MIRAI\'s server in the probe\'s Claude Code config', argv: ['session-server', 'install'], answers: 'none', env: { CLAUDE_CONFIG_DIR: join(work, 'claude-config') } },
    { name: 'redteam-status', what: 'the red team\'s status for the seeded key (no red team runs)', argv: ['redteam', 'status'], answers: 'none' },
  ];
}

export async function commandOf(work, step) {
  if (step.script) return `node ${step.script.map((a) => (/\s/.test(a) ? JSON.stringify(a) : a)).join(' ')}`;
  const { ANSWERS } = await import(join(R7, 'lib.mjs'));
  const flags = [...Object.entries(step.env ?? {}).flatMap(([k, v]) => ['--env', `${k}=${v}`]), ...ANSWERS[step.answers].flat()];
  return `python3 ${join(R7, 'term.py')} ${work} setup-${step.name} ${flags.map((f) => (/[\s\\[\]()?$*|]/.test(f) ? `'${f}'` : f)).join(' ')} -- ${step.argv.join(' ')}`.replace(/ {2,}/g, ' ');
}

export const SETUP_DONE = (steps) => setupSteps('<work>').map((s) => s.name).filter((n) => steps[n]?.code !== 0);

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const dry = args.includes('--dry-run');
  const given = args.find((a) => !a.startsWith('--') && args[args.indexOf(a) - 1] !== '--redo');
  const { probeHomes } = await import(join(R7, 'token.mjs'));
  const work = given ? probeHomes([given])[0] : dry ? '<work>' : null;
  if (!work) throw new Error('usage: setup.mjs <work> [--dry-run] [--redo <step>[,<step>…]] [--refresh]');
  const steps = setupSteps(work);
  if (dry) {
    console.log('setup (dry run; nothing runs).');
    if (work !== '<work>') {
      const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
      const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
      const { tokenPath } = await import(`${WT}/src/sign/token.js`);
      const done = existsSync(join(work, 'results', 'setup.json')) ? JSON.parse(readFileSync(join(work, 'results', 'setup.json'), 'utf8')).steps : {};
      console.log(`home: kind ${meta.kind}${meta.kind === KIND ? '' : ' (NOT a 58i home)'}; seeded ${existsSync(join(work, 'repo', ticketPath(TICKETS[0][0])))}; published ${typeof meta.published === 'string'}; token copy ${existsSync(tokenPath(env))}; gh ${existsSync(join(env.HOME, '.config', 'gh', 'hosts.yml'))}; done: ${Object.keys(done).filter((k) => done[k].code === 0).join(', ') || 'none'}`);
    }
    let shown = null;
    for (const [i, s] of steps.entries()) {
      if (s.group && shown === s.group) continue;
      if (s.group) {
        shown = s.group;
        console.log(`${i + 1}. ${s.group}: your approval of each of the ${TICKETS.length} tickets, one terminal step each\n   ${(await commandOf(work, s)).replace(TICKETS[0][0], '<SAMPLE-6nn>').replace(TICKETS[0][0], '<SAMPLE-6nn>')}`);
        continue;
      }
      console.log(`${i + 1}. ${s.name}: ${s.what}\n   ${await commandOf(work, s)}`);
    }
  } else {
    const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
    if (meta.kind !== KIND) throw new Error(`${work} isn't a 58i home (kind ${meta.kind})`);
    if (typeof meta.published !== 'string') throw new Error('publish.mjs first (Jet)');
    const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
    const { tokenPath } = await import(`${WT}/src/sign/token.js`);
    if (!existsSync(tokenPath(env))) throw new Error(`no token copy in ${work}: Jet runs token.mjs first`);
    if (!existsSync(join(env.HOME, '.config', 'gh', 'hosts.yml'))) throw new Error(`gh isn't logged in for ${work}: Jet runs ghlogin.mjs first`);
    const { pty } = await import(join(R7, 'lib.mjs'));
    mkdirSync(join(work, 'results'), { recursive: true });
    const recPath = join(work, 'results', 'setup.json');
    const rec = existsSync(recPath) ? JSON.parse(readFileSync(recPath, 'utf8')) : { steps: {} };
    const redo = new Set(args.includes('--redo') ? args[args.indexOf('--redo') + 1].split(',') : []);
    if (args.includes('--refresh')) {
      const { refreshHome } = await import(join(R7, 'refresh.mjs'));
      refreshHome(work);
      const g = spawnSync(process.execPath, [join(WT, 'test', 'probes', 'rehearsal56', 'green.mjs'), work, meta.claude], { encoding: 'utf8', env: process.env });
      console.log(`refresh: done; green.mjs exit ${g.status}`);
      if (g.status !== 0) throw new Error(`green.mjs: ${`${g.stdout}${g.stderr}`.slice(-800)}`);
      for (const n of ['baseline', 'session-server', 'redteam-status']) redo.add(n);
    }
    for (const s of steps) {
      if (rec.steps[s.name]?.code === 0 && !redo.has(s.name)) {
        console.log(`${s.name}: done already`);
        continue;
      }
      const at = new Date().toISOString();
      let r;
      if (s.script) {
        const out = spawnSync(process.execPath, s.script, { encoding: 'utf8', env: process.env });
        r = { code: out.status ?? -1, text: `${out.stdout ?? ''}${out.stderr ?? ''}` };
      } else r = pty(work, `setup-${s.name}`, s.argv, { answers: s.answers, env: s.env ?? {} });
      // `mirai redteam status` must say green for the seeded key; its exit alone doesn't say it.
      if (s.name === 'redteam-status' && r.code === 0 && !/\bgreen\b/i.test(r.text)) r = { ...r, code: 1 };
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
