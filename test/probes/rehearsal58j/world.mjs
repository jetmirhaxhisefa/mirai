// What the harness reads: MIRAI's store of the probe home, never written. And the stop file.
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { WT, sha256 } from './config.mjs';

const stopPath = (work) => join(work, 'log', 'proof.stop');
export const stopAsked = (work) => (existsSync(stopPath(work)) ? `stop file: ${readFileSync(stopPath(work), 'utf8').split('\n')[0].trim() || 'no reason given'}` : null);
export const clearStop = (work) => rmSync(stopPath(work), { force: true });

export async function storeOf(work) {
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  const { openStore } = await import(`${WT}/src/store/home.js`);
  return { env, store: openStore({ cwd: join(work, 'repo'), env }) };
}
export async function requestState(work, id) {
  const { readStatus } = await import(`${WT}/src/agent/requests.js`);
  try { return readStatus((await storeOf(work)).store, id); } catch { return null; }
}
export async function runningRequest(work) {
  const { store } = await storeOf(work);
  const dir = join(store.dir, 'agent-requests');
  const ids = existsSync(dir) ? [...new Set(readdirSync(dir).map((n) => /^(q-\d{14}-[0-9a-f]{8})\./.exec(n)?.[1]).filter(Boolean))].sort() : [];
  for (const id of ids.reverse()) { const s = await requestState(work, id); if (s && !['done', 'lost'].includes(s.state)) return id; }
  return null;
}

// Why MIRAI holds a plan, in its own words (the run's lines): { ticket: [reason, …] }, the latest first.
export function waitReasons(lines) {
  const out = {};
  for (const l of lines) {
    const block = /^\s*([A-Z][A-Z0-9]*-\d+) \(risk \w+\): (.+?)(?:; declares .*)?$/.exec(l.replace(/^\[run\]\s*/, ''));
    const alone = /([A-Z][A-Z0-9]*-\d+)[^:]*waits for your plan approval: (.+)$/.exec(l);
    if (block) out[block[1]] = block[2].split(/, (?=(?:a|an|high|it|its|auth|new|protected|install|no|nothing|changes|departs|checkpoint)\b)/).map((x) => x.trim());
    else if (alone) out[alone[1]] = alone[2].split('; ').map((x) => x.trim());
  }
  return out;
}
export const onlyQuestion = (reasons) => Boolean(reasons?.length) && reasons.every((r) => /open product question/.test(r));

// What the count needs besides the logs: each ticket's risk, a plan's raise included, and the epic
// branch's commits MIRAI can't account for.
export async function epicFacts(work, epic) {
  const { env, store } = await storeOf(work);
  const { snapshot, trustedConfig } = await import(`${WT}/src/trust/snapshot.js`);
  const { branchKeys } = await import(`${WT}/src/sign/keys.js`);
  const { readJournal } = await import(`${WT}/src/store/journal.js`);
  const { epicSet, foreignCommits } = await import(`${WT}/src/metrics/touches.js`);
  const trust = snapshot({ cwd: join(work, 'repo'), env });
  const at = { store, trust, config: trustedConfig(trust), epic };
  return { risks: new Map(epicSet(at).map((t) => [t.id, t.risk])), foreign: foreignCommits({ ...at, events: readJournal(store).events, keys: branchKeys(store.checkout, store.branch, store.gitEnv) }) };
}

export async function readWorld(work, freeze, requestId) {
  const { env, store } = await storeOf(work);
  const { readJournal } = await import(`${WT}/src/store/journal.js`);
  const { readRunLog, runIds } = await import(`${WT}/src/store/run-log.js`);
  const { readTicketStatus } = await import(`${WT}/src/store/tickets.js`);
  const { planApproval, planPath } = await import(`${WT}/src/agent/plan.js`);
  const { readPlanDecisions } = await import(`${WT}/src/agent/decisions.js`);
  const { branchKeys } = await import(`${WT}/src/sign/keys.js`);
  const { readRunState } = await import(`${WT}/src/store/run.js`);
  const events = readJournal(store).events;
  const lines = runIds(store).flatMap((id) => readRunLog(store, id).lines);
  const req = requestId ? await requestState(work, requestId) : null;
  const keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  const reasons = waitReasons(req?.lines ?? []);
  const landed = new Set(events.filter((e) => e.type === 'landed').map((e) => e.ticket));
  const plans = []; const parks = [];
  for (const t of freeze.tickets) {
    const s = readTicketStatus(store, t.id)?.status ?? null;
    if (s?.state === 'blocked') parks.push({ ticket: t.id, reason: s.park_reason ?? null, seq: s.seq, note: s.note ?? '' });
    if (s?.state !== 'in-progress' || !existsSync(planPath(store, t.id)) || planApproval(store, t.id, keys).ok) continue;
    const text = readFileSync(planPath(store, t.id), 'utf8');
    plans.push({ ticket: t.id, risk: /^risk: high$/m.test(text) ? 'high' : t.risk, id: sha256(text).slice(0, 16), text, reasons: reasons[t.id] ?? [], questions: (readPlanDecisions(store, t.id)?.questions ?? []).map((q) => q.question) });
  }
  const run = readRunState(store);
  const pause = lines.filter((l) => l.event === 'run_paused').at(-1);
  return {
    plans, parks, landed, runState: run?.state ?? null, request: req ? { state: req.state, outcome: req.outcome ?? null } : null,
    selfPause: run?.state === 'paused' && pause?.resumes === 'auto',
    progress: `${events.length} ${lines.length} ${(req?.lines ?? []).filter((l) => !/still (working|preparing)/.test(l)).join('\n')}`, // the text: MIRAI keeps only the newest 40 lines
    share: lines.filter((l) => l.event === 'agent_run').reduce((n, l) => n + (Number(l.limit_share) || 0), 0),
    claude: [...new Set(lines.filter((l) => l.event === 'agent_run' && l.claude_code).map((l) => l.claude_code))], env,
  };
}
