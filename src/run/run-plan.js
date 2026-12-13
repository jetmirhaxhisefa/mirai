import { runChecks } from '../doctor/checks.js';
import { epicHost, ticketBranchOf } from '../epic/branch.js';
import { usageCheck } from '../loop/ledger.js';
import { plain } from '../status/text.js';
import { ticketBranches } from '../store/branches.js';
import { remoteHeads } from '../store/git.js';
import { planApproval, readPlan, alwaysWaitContext } from '../agent/plan.js';
import { alwaysWait } from '../agent/always-wait.js';
import { whoAllowed } from './autonomy.js';
import { readyOrder } from './queue-pick.js';
import { machineKeyProblem, planQueue } from './unattended.js';
import { machineReady } from '../sign/signer.js';
import { reasonWords } from './queue-words.js';

// Unit 55 (55-7): `mirai run --plan [<NAME> …] [--all]`: what a run with the same names would do, and
// nothing more. No write to the store or the host, no launch: the preflight's items are runChecks in
// night mode itself (not doctorNight, which would launch and write a `doctor_night` line); its host
// reads (the merge gate's facts, the merge method) and the one `git ls-remote` are read-only.

const host1 = ({ store, env, config, hostOf }) => {
  const h = epicHost({ store, env, config, ...(hostOf ? { hostOf } : {}) });
  if (!h) return null;
  try {
    return remoteHeads(store.checkout, h.pushUrl, store.gitEnv, { helper: h.helper ?? null, ca: h.ca ?? null });
  } catch {
    return null;
  }
};

// One ticket's plan gate, as far as it is known.
export function gateWords({ store, ticket, keys, trust, autonomy, risk = null }) {
  const text = readPlan(store, ticket);
  if (text === null) {
    if (risk === 'high') return 'plan not made yet: waits for you: high risk';
    return autonomy.on ? 'plan not made yet: automatic unless the always-wait list finds something' : 'plan not made yet: waits for you (supervised)';
  }
  const a = planApproval(store, ticket, keys, { trust });
  if (a.ok) return a.auto ? 'plan approved automatically' : 'plan approved by you';
  const waits = alwaysWait(text, alwaysWaitContext({ store, ticket, keys, trust }));
  if (waits.length) return `waits for you: ${waits.map((w) => w.why).join('; ').slice(0, 300)}`;
  return autonomy.on ? 'automatic' : 'waits for you (supervised)';
}

export async function runPlanText({ store, cwd, env, names = [], all = false, checks = runChecks, checkOptions = {}, hostOf = null, usage = usageCheck }) {
  const plan = planQueue({ store, cwd, env, names, all });
  const { world } = plan;
  const out = [];
  out.push(`mirai run ${all ? '--all' : names.join(' ')}: what it would do (nothing starts)`);
  const order = readyOrder({ store, world });
  const firstReady = order[0]?.value.id ?? null;
  const heads = world.trust ? host1({ store, env, config: world.config, hostOf }) : null;
  const pattern = world.config?.git?.branch_pattern ?? 'feature/{ticket}-{slug}';
  out.push('', 'tickets:');
  const shown = plan.scope.filter((t) => !['done', 'dropped'].includes(t.state));
  if (!shown.length) out.push('  none open');
  for (const t of shown) {
    const waitsOn = [];
    for (const a of t.after) {
      const s = world.states.get(a);
      if (s !== 'done') waitsOn.push(`after ${plain(a)} (${s ?? 'unknown'})`);
    }
    if (heads && t.state === 'ready-for-dev' && !ticketBranches(store, t.ticket).length) {
      for (const name of heads.keys()) if (ticketBranchOf(pattern, t.ticket, name)) waitsOn.push(`another machine has ${plain(name)} on the host: skipped while it is there`);
    }
    if (t.flow === 'epic' && t.state === 'ready-for-dev' && !order.some((x) => x.value.id === t.ticket) && !waitsOn.length) waitsOn.push('a sibling in flight (one ticket of an epic at a time)');
    const gate = t.state === 'draft' ? 'not approved yet' : gateWords({ store, ticket: t.ticket, keys: world.keys, trust: world.trust, autonomy: plan.autonomy, risk: world.files.get(t.ticket)?.value?.risk ?? null });
    const step = t.stop ? `stops: ${t.stop.kind}` : t.step ? `next: ${t.step}` : null;
    out.push(`  ${t.ticket === firstReady ? '→ ' : ''}${plain(t.ticket)} (${t.flow}${t.epic ? ` ${plain(t.epic)}` : ''}, ${t.state}${step ? `, ${step}` : ''}): ${gate}${waitsOn.length ? `; waits on ${waitsOn.join(', ')}` : ''}`);
  }
  if (plan.unapproved.length) out.push('', `tickets you haven't approved yet: ${plan.unapproved.join(', ')}: approve them now or the run skips them`);
  // Autonomy, and who allowed it (55-54).
  const who = plan.autonomy.allowed ? whoAllowed(store) : null;
  out.push('', `autonomy: ${plan.autonomy.on ? 'on' : 'off'}: ${plan.autonomy.why}${who ? ` (autonomous_allowed set by ${plain(who.author)} in ${who.commit.slice(0, 12)}, ${who.date})` : ''}`);
  // The preflight as doctor --night sees it, without the smoke launch.
  let items = [];
  try {
    items = await checks({ cwd, env, mode: 'night', ...(world.config?.run?.max_hours ? { horizonHours: world.config.run.max_hours } : {}), ...checkOptions });
  } catch (err) {
    items = [{ id: 'doctor', title: 'Doctor', night: true, state: 'red', detail: String(err.message).slice(0, 200) }];
  }
  // 55-6, 55-45: the machine key, checked by the start before doctor --night.
  const mk = machineKeyProblem({ plan, machine: machineReady(env, store) });
  if (mk) items = [{ id: 'machine-key', title: 'Machine key', night: true, state: 'red', detail: mk.why, hint: mk.hint }, ...items];
  out.push('', 'the start\'s checks (doctor --night, without the smoke launch):');
  for (const i of items.filter((x) => x.night)) {
    const note = i.id === 'merge-method' && !plan.epic && i.state === 'red' ? ' (a note here: this queue has no epic ticket)' : '';
    out.push(`  ${i.state === 'ok' ? 'ok' : i.state === 'red' ? 'RED' : i.state}: ${i.title}: ${plain(i.detail ?? '').slice(0, 200)}${i.state === 'red' && i.hint ? ` (fix: ${plain(i.hint)})` : ''}${note}`);
  }
  const red = items.filter((x) => x.night && x.state === 'red' && !(x.id === 'merge-method' && !plan.epic));
  if (red.length) out.push(`  → mirai run would refuse to start: ${red.map((x) => x.title).join(', ')}`);
  // The stop rules with today's numbers.
  const u = usage({ env, unattended: true });
  const n = u.numbers ?? {};
  const room = Number.isFinite(n.used) && Number.isFinite(n.reserve) && n.next > 0 ? Math.max(0, Math.floor((100 - n.used - n.reserve) / n.next)) : null;
  out.push('', 'it stops when:');
  out.push(`  nothing is ready (${reasonWords('nothing-ready')})`);
  out.push(`  usage: ${Number.isFinite(n.used) ? `${n.used}% used, reserve ${n.reserve}%${room !== null ? `: about ${room} ticket${room === 1 ? '' : 's'} at the ${n.next}% estimate` : ''}` : (u.why ?? 'no reading yet: the run reads it first')}`);
  out.push(`  the environment breaker trips (loop.breaker faults in a row)`);
  out.push(`  ${world.config?.run?.max_hours ? `run.max_hours: ${world.config.run.max_hours} h from its start` : 'run.max_hours: not set (no time limit)'}`);
  out.push('', `Next: mirai run ${all ? '--all' : names.join(' ')}`);
  return { text: `${out.join('\n')}\n`, plan, refuse: red.length > 0 };
}
