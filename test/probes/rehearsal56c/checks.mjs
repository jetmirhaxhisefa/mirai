// checks.mjs <work> R1|R2: 56c's pass conditions (config.mjs PASS), read from a probe home's store
// and repo after run.mjs. Reads only: the journal, the run logs, the build and E2E records, the
// review-mr packet (`mirai review-mr <key> --json`, no terminal). Prints the result.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { miraiPlain, readEnv, WT } from '../rehearsal-r7/lib.mjs';
import { probeHomes } from '../rehearsal-r7/token.mjs';

const readJson = (p) => {
  try {
    return JSON.parse(readFileSync(p, 'utf8'));
  } catch {
    return null;
  }
};

// R1's conditions from the facts (pure; tested). `facts`: { events, lines, packet }.
export function judgeR1({ events, lines, packet }) {
  // The epic ticket whose red test was replaced: SAMPLE-62 in the live run (Kai's own wrong test, R7's
  // shape), else SAMPLE-63 (the harness's injected one).
  const replaced = events.filter((e) => e.type === 'test_replaced' && /^SAMPLE-6[23]$/.test(e.ticket));
  const who = replaced[0]?.ticket ?? 'SAMPLE-62';
  const replan = events.some((e) => e.type === 'status_written' && e.ticket === who && e.state === 'ready-for-dev' && e.seq > (replaced[0]?.seq ?? Infinity) - 5);
  const landed = ['SAMPLE-62', 'SAMPLE-63'].filter((t) => events.some((e) => e.type === 'landed' && e.ticket === t) || events.some((e) => e.type === 'mr_merged' && e.ticket === t && e.target === 'epic'));
  // After the replacement: no discard (the harness's own discard of a step it cut off comes before).
  const discarded = events.some((e) => e.type === 'note' && /discarded the last step/.test(e.message ?? '') && /SAMPLE-6[23]/.test(e.item ?? '') && e.seq > (replaced[0]?.seq ?? Infinity));
  const redRows = lines.filter((l) => l.event === 'red_check' && l.item === who);
  return {
    'F171 wrong test reported and replaced': { pass: replaced.length === 1 && replan, ticket: who, files: replaced[0]?.files ?? [], reason: replaced[0]?.reason ?? null },
    'F171 re-plan, red check, review and QA in the worker; no discard': { pass: redRows.length >= 2 && !discarded, red_checks: redRows.length, discarded },
    'F171 both landed, epic PR ready': { pass: landed.length === 2, landed },
    'F171 review-mr names the replaced test': { pass: new RegExp(`test replaced on ${who}`).test(JSON.stringify(packet ?? '')) },
  };
}

// R2's conditions (pure; tested). `facts`: { build, e2e, events, packet }.
export function judgeR2({ build, e2e, events, packet }) {
  const head = build?.head ?? null;
  // The PR opens only on valid proofs (review, gate and QA at the head): its mr_opened line says both.
  const qaProof = events.some((e) => e.type === 'mr_opened' && e.ticket === 'SAMPLE-64');
  const written = (e2e ?? []).filter((x) => x.result === 'written').at(-1) ?? null;
  return {
    'F174 no-change hand-over records the head': { pass: build?.unchanged === true && Boolean(build?.commit) && build.commit === head, commit: build?.commit ?? null, head },
    'F174 Ivy wrote in the planned file and journey': { pass: Boolean(written) && (written.planned ?? []).length > 0 && !written.planned_file_differs, planned: written?.planned ?? null, files: written?.files ?? null, differs: written?.planned_file_differs ?? null },
    'F174 QA proof minted, PR open': { pass: qaProof },
    // The text packet says "<file>: Ivy's e2e test"; the --json one marks the file `by: e2e`.
    'F164 review-mr lists Ivy\'s e2e test': { pass: /Ivy's e2e test/.test(JSON.stringify(packet ?? '')) || (Array.isArray(packet?.files) && packet.files.some((f) => f?.by === 'e2e')), files: Array.isArray(packet?.files) ? packet.files.filter((f) => f?.by === 'e2e').map((f) => f.path) : null },
  };
}

export async function checkScenario(work, scenario) {
  const env = readEnv(work);
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const { readJournal } = await import(`${WT}/src/store/journal.js`);
  const { readRunLog, runIds } = await import(`${WT}/src/store/run-log.js`);
  const store = openStore({ cwd: join(work, 'repo'), env });
  const events = readJournal(store).events;
  const lines = runIds(store).flatMap((id) => readRunLog(store, id).lines);
  const key = scenario === 'R1' ? 'SAMPLE-61' : 'SAMPLE-64';
  const pk = miraiPlain(work, ['review-mr', key, '--json'], { entry: join(WT, 'test', 'probes', 'rehearsal56c', 'mi.mjs') });
  let packet = null;
  try {
    packet = JSON.parse(pk.text);
  } catch {
    packet = pk.text;
  }
  let checks;
  if (scenario === 'R1') checks = judgeR1({ events, lines, packet });
  else {
    const build = readJson(join(store.dir, 'tickets', 'SAMPLE-64', 'build.json'));
    const dir = join(store.dir, 'e2e', 'SAMPLE-64');
    const e2e = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.json')).sort().map((f) => readJson(join(dir, f))).filter(Boolean) : [];
    checks = judgeR2({ build, e2e, events, packet });
  }
  const launches = lines.filter((l) => l.event === 'agent_run');
  const share = launches.filter((l) => typeof l.limit_share === 'number').reduce((t, l) => t + l.limit_share, 0);
  return { scenario, pass: Object.values(checks).every((c) => c.pass), checks, launches: launches.length, limit_share: Math.round(share * 100) / 100, at: new Date().toISOString() };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [work] = probeHomes(process.argv.slice(2, 3));
  console.log(JSON.stringify(await checkScenario(work, process.argv[3]), null, 2));
}
