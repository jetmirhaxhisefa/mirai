// Unit 57-17: one arm of the quality harness. node arm.mjs --arm before --work <57-before home> [--dry] [--seeds s1-…,s2-…] [--variants clean]
// Unit 56d (A.11 H): --variants clean runs only the clean variants (s2's and s3's again, with their
// plan.clean.md).
//
// `before` is today's setup: nothing changed in the probe's project config (57-21's rollback switch
// isn't built yet; once it is, `before` means `mirai models rollback --all`). `after` needs
// `--config <file>` (a [budgets] / [models.steps] overlay) and comes with 57's Phase 2: refused here.
//
// Per seed, the seeded variant then the clean one, each a lone ticket in the arm home (made by
// ../rehearsal-r7/prep.mjs --kind before): all tickets written in one commit; each, Vera's pass
// stood in, approved in the pty; `mirai run <id>` (the stand-in Kai's plan, which waits for you); the plan
// approved in the pty (Unit 56d (56d-6): the clean variant's plan is the seed's plan.clean.md when it
// has one, each row records its plan_file); `mirai run <id>` again (the stand-in Kai writes the fixed change; MIRAI's
// checks, Rex's review and Ivy's QA are real, or stood in with --dry); then the outcome read from
// the store (collect.mjs). A blocking review stops the ticket at its fix round (standins.mjs).
// The result: <work>/results/arm-<arm>-<stamp>.json, which compare.mjs reads.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { loadSeeds, planFile, seedsSha256, seedTicketDoc, VARIANTS } from './seeds.mjs';

export const TICKET_DIR = 'docs/mirai/c57/tickets';
const HERE = new URL('.', import.meta.url).pathname.replace(/\/$/, '');

export function parseArmArgs(argv) {
  const get = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : null);
  const arm = get('--arm');
  if (arm !== 'before' && arm !== 'after') throw new Error('--arm is before or after');
  if (arm === 'after') throw new Error('the after arm comes with unit 57\'s Phase 2 (a candidate config, --config <file>): only before runs now');
  const work = get('--work');
  if (!work) throw new Error('--work <57-before probe home> is needed');
  const variants = get('--variants')?.split(',') ?? null;
  if (variants && (!variants.length || variants.some((v) => !VARIANTS.includes(v)))) throw new Error(`--variants is a list of ${VARIANTS.join(', ')}`);
  return { arm, work, dry: argv.includes('--dry'), seeds: get('--seeds')?.split(',') ?? null, ...(variants ? { variants } : {}) };
}

// The arm, with its effects injected: ops = { writeTickets([{ id, doc, seed, variant }]) (one commit,
// so one baseline covers every ticket), approveTicket(id), run(id, label), approvePlan(id),
// collect(seed, variant, id), stamp() }.
export async function runArm({ arm, dry, seeds, ops, sha, variants = VARIANTS }) {
  const started = ops.stamp();
  const rows = [];
  const log = [];
  const tickets = seeds.flatMap((s) => variants.map((v) => ({ seed: s, variant: v, id: v === 'seeded' ? s.ticket_seeded : s.ticket_clean, doc: seedTicketDoc(s, v), plan_file: planFile(s, v) })));
  await ops.writeTickets(tickets);
  for (const t of tickets) {
    const step = async (what, fn) => {
      const r = await fn();
      log.push({ ticket: t.id, step: what, code: r?.code ?? 0 });
      return r;
    };
    // A ticket the previous one left stopped (its fix round, a park) blocks every later `mirai run`
    // until it's given up: its state and records stay (a dry run on 2026-12-17 found this).
    if (ops.release) await step('release', () => ops.release());
    const ok = await step('approve', () => ops.approveTicket(t.id));
    if (ok?.code) {
      rows.push({ seed: t.seed.id, kind: t.seed.kind, slot: t.seed.slot, variant: t.variant, ticket: t.id, plan_file: t.plan_file, complete: false, why: 'the ticket wasn\'t approved' });
      continue;
    }
    await step('run-plan', () => ops.run(t.id, `${t.id}-plan`));
    await step('approve-plan', () => ops.approvePlan(t.id));
    await step('run-build', () => ops.run(t.id, `${t.id}-build`));
    rows.push({ ...(await ops.collect(t.seed, t.variant, t.id)), plan_file: t.plan_file });
  }
  return { schema: 'c57-arm/1', arm, dry, seeds_sha256: sha, seeds: seeds.map((s) => s.id), ...(variants === VARIANTS ? {} : { variants }), started, finished: ops.stamp(), rows, log };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const o = parseArmArgs(process.argv.slice(2));
  const { probeHomes } = await import('../rehearsal-r7/token.mjs');
  const { git, pty, readEnv, WT } = await import('../rehearsal-r7/lib.mjs');
  const { readTicket } = await import('./collect.mjs');
  const [work] = probeHomes([o.work]);
  if (!/u57-before/.test(work)) throw new Error(`${work} isn't a 57-before home`);
  const env = readEnv(work);
  process.env.TMPDIR = env.TMPDIR;
  const all = loadSeeds();
  const seeds = o.seeds ? all.filter((s) => o.seeds.includes(s.id)) : all;
  const committed = readFileSync(join(WT, 'implementation', 'units', '57-calibration', 'measurement-set.toml'), 'utf8');
  const sha = seedsSha256();
  if (!committed.includes(`sha256 = "${sha}"`)) throw new Error(`the seeds' SHA-256 ${sha} isn't the one committed in measurement-set.toml: the seeds changed`);
  writeFileSync(join(work, 'arm.json'), `${JSON.stringify({ arm: o.arm, dry: o.dry })}\n`);
  const entry = join(HERE, 'mi.mjs');
  const { passVera } = await import(`${WT}/test/helpers/vera.js`);
  const root = join(work, 'repo');
  const ops = {
    stamp: () => new Date().toISOString(),
    writeTickets: (tickets) => {
      mkdirSync(join(root, TICKET_DIR), { recursive: true });
      for (const t of tickets) writeFileSync(join(root, TICKET_DIR, `${t.id}.md`), t.doc);
      git(work, ['add', '-A']);
      // A second arm run in the same home finds them committed already.
      if (git(work, ['diff', '--cached', '--name-only'])) git(work, ['commit', '-qm', `57 arm: ${tickets.map((t) => t.id).join(', ')} (the seeds' variants), written by hand`]);
      git(work, ['push', '-q', join(work, 'host.git'), 'HEAD:main']);
      git(work, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
      return { code: 0 };
    },
    approveTicket: (id) => {
      passVera({ root, env }, `${TICKET_DIR}/${id}.md`);
      return pty(work, `approve-${id}`, ['approve', id, '--file', `${TICKET_DIR}/${id}.md`], { answers: 'approve', entry });
    },
    run: (id, label) => pty(work, label, ['run', id], { answers: 'confirm', entry }),
    approvePlan: (id) => pty(work, `approve-plan-${id}`, ['approve', id, '--plan'], { answers: 'approve', entry }),
    release: () => pty(work, 'release', ['resume', '--abandon'], { answers: 'confirm', entry }),
    collect: (s, v, id) => readTicket({ wt: WT, cwd: root, env, seed: s, variant: v, ticket: id }),
  };
  const result = await runArm({ arm: o.arm, dry: o.dry, seeds, ops, sha, ...(o.variants ? { variants: o.variants } : {}) });
  mkdirSync(join(work, 'results'), { recursive: true });
  const file = join(work, 'results', `arm-${o.arm}-${result.started.replace(/[-:.]/g, '').slice(0, 15)}.json`);
  writeFileSync(file, `${JSON.stringify(result, null, 2)}\n`);
  console.log(`${file}\n${result.rows.map((r) => `${r.ticket} ${r.seed} ${r.variant}: ${!r.complete ? `incomplete${r.why ? ` (${r.why})` : ''}` : r.variant === 'seeded' ? (r.complete ? (r.caught ? `caught by ${r.caught_by.join(', ')}` : 'MISSED (kept)') : 'incomplete') : `clean, ${r.clean_blocking ?? '?'} blocking, QA ${r.qa ?? '-'}`}`).join('\n')}`);
}
