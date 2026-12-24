import { MiraiError } from '../cli/errors.js';
import { EXIT } from '../cli/exit-codes.js';
import { branchKeys } from '../sign/keys.js';
import { docsRootOf, ticketFiles, ticketStates } from '../tickets/overview.js';
import { IN_FLIGHT, runPick } from '../tickets/pick.js';
import { epicFlowFn } from '../epic/flow.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { knownTicket, nextStep } from './drive.js';

// Unit 55 (55-1..55-3, Q-1 B): what a queue run takes next. `mirai run <NAME> …` takes exactly the
// named items, in the order named (an epic's tickets in the run's pick order); `mirai run --all`
// every ready ticket of the project. Asked again after each ticket ends (an epic's next ticket is
// only ready once the one before landed, C2). Ready = ready-for-dev and free by the pick's rules,
// or a ticket already under way whose next step is MIRAI's (a plan you approved since it waited, a
// build cut short): never a parked ticket, a ticket waiting at a gate without your answer, or one
// that ended in this run without moving on (`exclude`).

const fail = (message, code, hint) => Object.assign(new MiraiError(message, EXIT.BLOCKED), { code, hint });

// What the project looks like now, read once per pick: the ticket files, their states, the
// epics' flows, and the next step of each ticket under way.
export function readQueueWorld({ store, cwd, env }) {
  const files = ticketFiles(store.checkout, docsRootOf(store.checkout));
  const states = ticketStates(store);
  const flowOf = epicFlowFn({ store, cwd, env });
  let trust = null;
  let config = null;
  let keys = null;
  try {
    trust = snapshot({ cwd, env });
    config = trustedConfig(trust);
    keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  } catch {
    trust = null;
  }
  const steps = new Map();
  const stepOf = (key) => {
    if (steps.has(key)) return steps.get(key);
    let n = null;
    try {
      n = trust ? nextStep({ store, ticket: key, trust, config, keys }) : null;
    } catch {
      n = null;
    }
    steps.set(key, n);
    return n;
  };
  return { files, states, flowOf, stepOf, trust, config, keys };
}

// The epics named in the ticket files (lowercase id → id as written).
const epicsIn = (files) => {
  const out = new Map();
  for (const f of files.values()) if (typeof f.value?.epic === 'string') out.set(f.value.epic.toLowerCase(), f.value.epic);
  return out;
};

// Each name → { kind: 'ticket' | 'epic', key }. A name that is neither refuses the whole run before
// anything starts (F131); `unknown` is that name.
export function resolveNames({ store, names, world }) {
  const epics = epicsIn(world.files);
  const out = [];
  for (const n of names) {
    if (world.files.has(n) || knownTicket(store, n)) out.push({ kind: 'ticket', key: n });
    else if (epics.has(n.toLowerCase())) out.push({ kind: 'epic', key: epics.get(n.toLowerCase()) });
    else throw fail(`${n} isn't a ticket or an epic MIRAI knows`, 'unknown-name', 'check the name: mirai status lists the tickets, mirai tickets the epics');
  }
  return out;
}

// The tickets one name covers.
const scopeOf = (item, world) => (item.kind === 'ticket' ? [item.key] : [...world.files.values()].filter((f) => typeof f.value?.epic === 'string' && f.value.epic.toLowerCase() === item.key.toLowerCase()).map((f) => f.value.id));

// Whether a ticket under way waits for nothing but MIRAI: its next step is a step, not a stop.
// Unit 58i (58i-16): a `needs-setup` wait is picked too, so the run records it as its wait (and
// wakes when the QA command lands) instead of skipping the ticket without a word.
// Unit 58i (58i-19 (1), F282): an epic-flow ticket left in progress on a stop for you (a run before
// this rule, a step outside a run) is picked too, so the run parks it and it stops holding the epic.
const epicFlowTicket = (world, key) => {
  const epic = world.files.get(key)?.value?.epic;
  return typeof epic === 'string' && world.flowOf?.(epic) === 'epic';
};
const heldStop = (stop) => stop?.kind === 'needs-you' && stop.code !== 'needs-setup' && !['ship', 'land', 'rebase'].includes(stop.step);
const resumable = (world, key) => IN_FLIGHT.includes(world.states.get(key) ?? '') && (Boolean(world.stepOf(key)?.step) || world.stepOf(key)?.stop?.code === 'needs-setup' || (heldStop(world.stepOf(key)?.stop) && epicFlowTicket(world, key)));

// Q-1 B: a ticket that waits at the plan gate holds nothing. Unit 58i (58i-19 (1), F282): neither
// does one at any gate of yours (plan, QA, proofs), with a branch or not, nor one that waits for you to
// add a QA command (needs-setup): it waits for you, not for MIRAI, and takes in the epic branch before
// its next step (53-22's rebase). An epic ticket's other stops for you park it (src/run/queue.js).
export const holdsFn = (store, world) => (t) => {
  const stop = world.stepOf(t.value.id)?.stop ?? null;
  return !(stop?.code === 'needs-setup' || ['gate-plan', 'gate-qa', 'gate-proofs'].includes(stop?.kind));
};

// Every ticket the pick knows, with its state.
function pickInput(world) {
  const tickets = [...world.files.entries()].map(([key, f]) => ({ value: f.value, state: world.states.get(key) ?? 'draft' }));
  for (const [key, state] of world.states) if (!world.files.has(key) && state === 'ready-for-dev') tickets.push({ value: { id: key }, state });
  return tickets;
}

// The ready tickets, in order: those under way first (finishing beats starting), then the pick.
// Ties of the pick (blocks, priority) go to the epic of the ticket that ended last (`lastEpic`).
export function readyOrder({ store, world, exclude = new Set(), lastEpic = null }) {
  const tickets = pickInput(world);
  const under = tickets.filter((t) => resumable(world, t.value.id)).map((t) => ({ ...t, why: `under way (${world.states.get(t.value.id)}), next: ${world.stepOf(t.value.id).step ?? `waits ${world.stepOf(t.value.id).stop?.code}`}` }));
  const picked = runPick(tickets, { flowOf: world.flowOf, holds: holdsFn(store, world) });
  const rank = (t) => ['high', 'normal', 'low'].indexOf(t.value.priority ?? 'normal');
  if (lastEpic && picked.length > 1) {
    const head = picked[0];
    const tie = picked.filter((t) => t.blocks === head.blocks && rank(t) === rank(head));
    const mine = tie.find((t) => typeof t.value.epic === 'string' && t.value.epic.toLowerCase() === lastEpic.toLowerCase());
    if (mine && mine !== head) picked.splice(picked.indexOf(mine), 1), picked.unshift(mine);
  }
  const why = (t) => [t.blocks ? `blocks ${t.blocks}` : null, t.value.priority === 'high' || t.value.priority === 'low' ? t.value.priority : null, Number.isInteger(t.value.order) ? `order ${t.value.order}` : null].filter(Boolean).join(', ') || 'ready';
  return [...under, ...picked.map((t) => ({ ...t, why: `ready (${why(t)})` }))].filter((t) => !exclude.has(t.value.id));
}

// The source a queue run asks after each ticket: next({ exclude, lastEpic }) → { ticket, why } | null.
// `names`: the resolved items, in order, or null for --all.
export function queueSource({ store, cwd, env, items = null, readWorld = readQueueWorld }) {
  return {
    next({ exclude = new Set(), lastEpic = null } = {}) {
      const world = readWorld({ store, cwd, env });
      const order = readyOrder({ store, world, exclude, lastEpic });
      if (!items) return order.length ? { ticket: order[0].value.id, why: order[0].why, epic: order[0].value.epic ?? null } : null;
      for (const item of items) {
        const scope = new Set(scopeOf(item, world));
        const t = order.find((x) => scope.has(x.value.id));
        if (t) return { ticket: t.value.id, why: t.why, epic: t.value.epic ?? null };
      }
      return null;
    },
  };
}

// 55-7: the tickets a run with these names would cover, for `--plan` and the run's first lines:
// [{ ticket, epic, flow, state, step, stop }] and the unapproved ones (drafts) named.
export function queueScope({ store, world, items = null }) {
  const keys = items ? [...new Set(items.flatMap((i) => scopeOf(i, world)))] : [...world.files.keys(), ...[...world.states.keys()].filter((k) => !world.files.has(k))];
  return keys.map((key) => {
    const f = world.files.get(key);
    const epic = typeof f?.value?.epic === 'string' ? f.value.epic : null;
    const flow = epic ? world.flowOf?.(epic) ?? 'epic' : 'lone';
    const state = world.states.get(key) ?? 'draft';
    const n = state === 'draft' ? null : world.stepOf(key);
    return { ticket: key, epic, flow: flow === 'direct' ? 'direct' : epic ? 'epic' : 'lone', state, step: n?.step ?? null, stop: n?.stop ?? null, after: Array.isArray(f?.value?.after) ? f.value.after : [] };
  });
}

// "tickets you haven't approved yet": drafts in the scope.
export const unapprovedOf = (scope) => scope.filter((t) => t.state === 'draft').map((t) => t.ticket);
export const UNAPPROVED_WORDS = (list) => `not approved yet: ${list.join(', ')}: approve them now or the run skips them`;
