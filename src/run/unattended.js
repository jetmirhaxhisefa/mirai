import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { doctorNight } from '../doctor/night.js';
import { machineReady } from '../sign/signer.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { autonomyOf } from './autonomy.js';
import { queueScope, queueSource, readQueueWorld, resolveNames, unapprovedOf, UNAPPROVED_WORDS } from './queue-pick.js';

// Unit 55: a queue run's start (55-6, 55-9, 55-45, 55-46, 55-49). Everything here runs before the run
// lock: a refusal leaves nothing behind (no run state, no launch, no store write).

const fail = (message, code, hint, extra = {}) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, hint, ...extra });

const OPEN = new Set(['done', 'dropped']);

// Whether the queue may take an epic ticket (only epic tickets land; 55-6, 55-46).
export const mayTakeEpic = (scope) => scope.some((t) => t.flow === 'epic' && !OPEN.has(t.state) && t.state !== 'draft');

// The queue's plan: the items resolved, its scope, the unapproved tickets, autonomy.
export function planQueue({ store, cwd, env, names = [], all = false, world = null }) {
  const w = world ?? readQueueWorld({ store, cwd, env });
  const items = all ? null : resolveNames({ store, names, world: w });
  const scope = queueScope({ store, world: w, items });
  let autonomy;
  try {
    autonomy = autonomyOf({ store, env, keys: w.keys ?? undefined });
  } catch (err) {
    autonomy = { on: false, missing: 'opt-in', why: `autonomy can't be read (${err.message})` };
  }
  return { world: w, items, scope, unapproved: unapprovedOf(scope), autonomy, epic: mayTakeEpic(scope) };
}

// 55-6, 55-45: what the machine key must do for this queue and can't (no key here, or not on the
// integration branch): { why, hint } or null. The start refuses on it; `mirai run --plan` shows it.
export function machineKeyProblem({ plan, machine }) {
  if (machine) return null;
  if (plan.epic) return { why: 'the queue may take epic tickets, and landing them needs the machine key, which isn\'t ready here', hint: 'mirai key new --machine, then mirai key publish (it proposes the key to the integration branch for review)' };
  // 55-45: with autonomy on, only the machine key signs an automatic approval.
  if (plan.autonomy.on) return { why: 'autonomy is on, and an automatic plan approval is signed with the machine key only, which isn\'t ready here', hint: 'mirai key new --machine, then mirai key publish (it proposes the key for review)' };
  return null;
}

// The start's checks for `driveQueue({ check })`. `night`: doctorNight (tests give a stand-in);
// returns the notes the run prints first.
export function queueStartCheck({ plan, night = doctorNight, nightOptions = {}, ready = machineReady }) {
  return async ({ store, cwd, env, beforeSmoke = null }) => {
    const notes = [];
    if (plan.unapproved.length) notes.push(UNAPPROVED_WORDS(plan.unapproved));
    notes.push(plan.autonomy.on ? 'autonomy: on: plans the always-wait list doesn\'t hold are approved automatically, recorded under your key' : `autonomy: off (${plan.autonomy.why}): every plan waits for you`);
    // 55-6, 53-16: every epic ticket the queue may take lands, signed with the machine key only.
    const m = machineKeyProblem({ plan, machine: ready(env, store) });
    if (m) throw fail(m.why, 'needs-machine-key', m.hint);
    // 55-9, 55-46, 55-49: doctor --night once, with the run's horizon; the merge method blocks only
    // a queue that may take an epic ticket.
    // Unit 58j: the baseline is recorded there (driveQueue); one that can't be used is a refusal too.
    const smokeNext = async () => {
      const bad = await beforeSmoke();
      if (bad) throw fail(`the unattended run didn't start: ${bad.why}`, 'unattended-preflight', bad.next);
    };
    let maxHours = null;
    try {
      maxHours = trustedConfig(snapshot({ cwd, env })).run?.max_hours ?? null;
    } catch {
      maxHours = null;
    }
    const d = await night({ cwd, env, horizonHours: maxHours, notBlocking: plan.epic ? [] : ['merge-method'], ...(beforeSmoke ? { beforeSmoke: smokeNext } : {}), ...nightOptions });
    for (const n of d.notes ?? []) notes.push(`${n.title}: ${n.detail} (only epic tickets land; this queue has none)`);
    if (d.outcome !== 'go') {
      const lines = d.blocking.map((b) => `${b.title}: ${b.detail}${b.hint ? ` (fix: ${b.hint})` : ''}`);
      throw fail(`the unattended run didn't start: ${lines.join('; ')}`, 'unattended-preflight', d.blocking[0]?.hint ?? 'mirai doctor --unattended', { items: d.blocking });
    }
    return notes;
  };
}

// The source for driveQueue's `next`.
export const sourceOf = ({ store, cwd, env, plan }) => queueSource({ store, cwd, env, items: plan.items });
