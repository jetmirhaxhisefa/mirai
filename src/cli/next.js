import { readBuild } from '../store/attempt.js';
import { epicFlowFn } from '../epic/flow.js';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

import { readFrontmatter } from '../lint/frontmatter.js';
import { lintPlan, planApproval, planPath, readPlan } from '../agent/plan.js';
import { approvalHash } from '../lint/frozen.js';
import { trustedOverlays } from '../trust/overlays.js';
import { REJECT_ONLY_HOW } from '../run/gate-block.js';
import { redLocked } from '../agent/tdd.js';
import { initiativeOfPath, initiativePosition, positionLines } from '../documents/position.js';
import { COMMANDS as SESSION, GATES } from '../mcp/tools/commands.js';
import { branchKeys } from '../sign/keys.js';
import { contentHash } from '../sign/sign.js';
import { symbolicBranch, workTreeChanges } from '../store/git.js';
import { openStore } from '../store/home.js';
import { readTicketStatus } from '../store/tickets.js';
import { readJournal } from '../store/journal.js';
import { loneLanding } from '../store/connectors/lone.js';
import { snapshot, trustedConfig } from '../trust/snapshot.js';
import { nextStep, stoppedRunView } from '../run/drive.js';
import { parkWay } from '../run/session-retry.js';
import { docsRootOf, nextTicket, ticketFiles, ticketStates } from '../tickets/overview.js';

// Unit 51f (pilot findings F57, F58, F59): every command and refusal that stops ends with one
// "Next:" line naming the exact command, in both forms where both exist. The command comes from the
// ticket's state or from the refusal's own hint, never from a guess.

const KEY = /^[A-Z][A-Z0-9]{0,9}-\d+$/;
// The commands whose whole point is one ticket: they end with Next: from its state.
const TICKET_COMMANDS = new Set(['plan', 'build', 'fix', 'review', 'run', 'resume', 'ship', 'gate', 'approve', 'unpark', 'discard', 'show', 'merge', 'trace']);
const WORD = /^(?:--[a-z][a-z-]*|[A-Z][A-Z0-9]*-\d+|<[a-z-]+>|[A-Za-z0-9._@/-]*[./-][A-Za-z0-9._@/-]*[A-Za-z0-9]|scan|decide|review|defer|checklist|start|done|verify-app|status|run|show|set|new|migrate|context|connect|finish|record|verify|stub|none|publish|merge)$/;

// The first `mirai …` command a line of text names, cut at the first word that isn't part of it.
export function commandIn(text) {
  const at = /\bmirai ([a-z][a-z-]*)/.exec(String(text ?? ''));
  if (!at) return null;
  const words = String(text).slice(at.index).split(/\s+/);
  const out = ['mirai', at[1]];
  const first = words[1];
  if (/[^a-z-]/.test(first)) return out.join(' ');
  for (const w of words.slice(2)) {
    const bare = w.replace(/[;,:)(.'"`]+$/, '');
    if (!bare || !WORD.test(bare)) break;
    out.push(bare);
    if (bare !== w) break;
  }
  return out.join(' ');
}

// Both forms of a command, or the terminal's alone and why.
export function forms(command) {
  const argv = command.split(' ').slice(1);
  const two = argv.slice(0, 2).join(' ');
  const gate = (argv[0] === 'approve' && argv.includes('--plan') ? 'approve --plan' : null) ?? [two, argv[0]].find((k) => Object.hasOwn(GATES, k));
  if (gate === 'redteam run') return `in your terminal, outside Claude Code: ${command}`;
  if (gate) return `in your terminal: ${command} (it needs your key, so never from the session)`;
  if ([two, argv[0]].some((k) => Object.hasOwn(SESSION, k))) return `in your session: /${command} · in your terminal: ${command}`;
  return `in your terminal: ${command}`;
}

// Unit 51n (pilot F117): `how`, one short clause shown after the command (such as "answer r: …").
export const nextLine = (command, then = null, how = null) => `Next: ${forms(command)}${how ? `; ${how}` : ''}${then ? `; then ${forms(then)}` : ''}\n`;

// The next command for a ticket, from its state: { command, then? } or null.
export function ticketNext({ cwd, env, ticket }) {
  try {
    const store = openStore({ cwd, env });
    const status = readTicketStatus(store, ticket)?.status ?? null;
    if (!status) return null;
    if (status.state === 'blocked') {
      // While the session's keyless retry is free, it is the next command; else your key's.
      const way = parkWay(store, ticket, status);
      const how = way.missing ? { how: `first ${way.missing}` } : {};
      if (way.retry || (way.missing && !way.no)) return { command: `mirai retry ${ticket}`, ...how, then: `mirai run ${ticket}` };
      const flag = status.park_reason === 'deps-review' ? ' --accept-deps' : status.park_reason === 'bad-plan' || status.park_reason === 'disputed' ? ' --retry' : '';
      return { command: `mirai unpark ${ticket}${flag}`, ...how, then: `mirai run ${ticket}` };
    }
    const trust = snapshot({ cwd, env });
    const config = trustedConfig(trust);
    // Unit 51j (F98, F113): a lone ticket whose file isn't on the integration branch yet gets there
    // through its own docs merge request first; a run before that only refuses.
    if (status.state === 'ready-for-dev') {
      const landing = loneLanding({ store, events: readJournal(store).events, ticket, docsRoot: config.docs?.root ?? 'docs/mirai', integration: config.git?.integration_branch ?? store.branch });
      // Unit 57 (57-59, F190; F181's other place): since 56d-11 the run lands the lone ticket's docs
      // itself, so its Next is the run.
      if (landing) return { command: `mirai run ${ticket}` };
    }
    const n = nextStep({ store, ticket, trust, config, keys: branchKeys(store.checkout, store.branch, store.gitEnv) });
    // Unit 51i (F81): a merged ticket is done; what comes next is the next ticket's step.
    if (n.merged) {
      const after = projectNext({ store, cwd, env, skip: ticket });
      return after ? { command: after.command.split(' (')[0] } : null;
    }
    if (n.done) return { command: `mirai review-mr ${ticket}` };
    // Unit 51k (pilot F109): a build stopped by the red lock, then discarded, would stop the same way
    // on the same plan: while the plan is the one that build used, the way is a re-plan.
    if (n.step && status.state === 'in-progress' && discardedRedLock(store, ticket)) return { command: `mirai approve ${ticket} --plan` };
    if (n.step) return { command: `mirai run ${ticket}` };
    if (n.stop.kind === 'gate-plan') return { command: `mirai approve ${ticket} --plan`, ...(planLintCount({ store, trust, config, ticket }) ? { how: REJECT_ONLY_HOW } : {}), then: `mirai run ${ticket}` };
    if (n.stop.kind === 'gate-qa') return { command: `mirai approve ${ticket} --qa`, then: `mirai run ${ticket}` };
    // A step that stopped for you: throw away what it left uncommitted, else build again.
    if (status.state === 'in-progress') {
      const last = readBuild(store, ticket);
      const branch = last?.branch ?? null;
      const dirty = Boolean(branch && symbolicBranch(store.checkout, 'HEAD', store.gitEnv) === branch && workTreeChanges(store.checkout, store.gitEnv).length);
      // Unit 51i (F99, F100): stopped by the red lock, the same plan stops the same way: re-plan.
      if (last?.outcome === 'needs-you' && redLocked(last.floor)) return dirty ? { command: `mirai discard ${ticket}`, then: `mirai approve ${ticket} --plan` } : { command: `mirai approve ${ticket} --plan` };
      if (dirty) return { command: `mirai discard ${ticket}`, then: `mirai run ${ticket}` };
      return { command: `mirai build ${ticket}`, then: `mirai run ${ticket}` };
    }
    return { command: commandIn(n.stop.next) ?? `mirai show ${ticket}` };
  } catch {
    return null;
  }
}

// Unit 51n (pilot F117): how many lint problems the stored plan at the plan gate has (1 for a plan with
// no frozen block), when it isn't already approved: then only the reject moves it on. 0 otherwise.
// The same lint as mirai approve --plan. `trust`, `config`: the caller's, else read here.
export function planLintCount({ cwd, env, store = null, trust = null, config = null, ticket }) {
  try {
    store ??= openStore({ cwd, env });
    const text = readPlan(store, ticket);
    if (text === null || planApproval(store, ticket).ok) return 0;
    trust ??= snapshot({ cwd, env });
    config ??= trustedConfig(trust);
    const n = lintPlan(text, { registry: trustedOverlays(trust, store).registry, config, ticket }).filter((p) => p.severity === 'error').length;
    return n || (approvalHash(text) === null ? 1 : 0);
  } catch {
    return 0;
  }
}

// Unit 51k (pilot F109): the ticket's last build stopped at the red lock and was discarded, and its
// approved plan is still the one that build used.
export function discardedRedLock(store, ticket) {
  try {
    const last = readBuild(store, ticket);
    if (last?.outcome !== 'discarded' || !redLocked(last.floor)) return false;
    const plan = readFileSync(planPath(store, ticket));
    return !last.plan_sha256 || last.plan_sha256 === contentHash(plan);
  } catch {
    return false;
  }
}

// The project's next ticket (unit 51i), or null; `skip`: a ticket not to name (the one just done).
export function projectNext({ store, cwd, env, skip = null }) {
  try {
    const states = ticketStates(store);
    if (skip) states.set(skip, 'done');
    return nextTicket({ files: ticketFiles(store.checkout, docsRootOf(store.checkout)), states, stopped: stoppedRunView(store, { cwd, env }), nextFor: (k) => (k === skip ? null : ticketNext({ cwd, env, ticket: k })?.command ?? null), flowOf: epicFlowFn({ store, cwd, env }) });
  } catch {
    return null;
  }
}

// The Next line for a run's stop (mirai run, mirai resume).
export function runNext({ cwd, env, ticket, result }) {
  if (result.outcome === 'finished' && result.merged) {
    const after = (() => {
      try {
        return projectNext({ store: openStore({ cwd, env }), cwd, env, skip: ticket });
      } catch {
        return null;
      }
    })();
    return after ? nextLine(after.command.split(' (')[0]) : '';
  }
  if (result.outcome === 'finished') return nextLine(`mirai review-mr ${ticket}`);
  const stop = result.stop ?? {};
  // Unit 51o (F127): a reserve stop never says a bare mirai resume, which only stops again.
  if (stop.kind === 'limit' && stop.code === 'usage-reserve') return reserveNextLine(ticket);
  if (['limit', 'interrupted', 'breaker', 'fault', 'power'].includes(stop.kind)) return nextLine('mirai resume');
  if (stop.kind === 'gate-proofs') return nextLine(`mirai gate record ${ticket}`, `mirai run ${ticket}`);
  if (['refused', 'baseline'].includes(stop.kind)) {
    const c = commandIn(stop.next);
    if (c) return nextLine(c);
  }
  const t = ticketNext({ cwd, env, ticket });
  return nextLine(t?.command ?? commandIn(stop.next) ?? `mirai show ${ticket}`, t?.then ?? null, t?.how ?? null);
}

export const reserveNextLine = (ticket) => `Next: in your session, say yes when asked to go past the reserve for ${ticket}; or change usage.reserve in ~/.config/mirai/config.toml, then mirai resume\n`;

const ticketOf = (argv) => argv.slice(1).find((a) => KEY.test(a)) ?? null;

// The initiative a document command is about, or null (a ticket's command, or a flag that makes it
// another step).
function initiativeArg(argv, io) {
  const [name, first] = argv;
  if (argv.includes('--json') || argv.includes('--help')) return null;
  if (name === 'approve') {
    const at = argv.indexOf('--file');
    return at < 0 ? null : adrInitiative(argv[at + 1], io) ?? initiativeOfPath(argv[at + 1]);
  }
  // Unit 58j: a decision recorded or listed is followed by what is next.
  const decided = argv[argv.indexOf('--decide') + 1];
  if (['tickets', 'design'].includes(name) && argv.includes('--decide') && !/^Q-/.test(name === 'design' ? decided : '')) return first;
  if (['write', 'tickets', 'design'].includes(name)) return first && !first.startsWith('-') && first !== 'fix' && !argv.includes('--one') && (argv.length === 2 || (name === 'design' && ['--change', '--no-explore'].includes(argv[2]))) ? first : null;
  if (name === 'show') return argv.length === 2 && !KEY.test(first) ? first : null;
  return null;
}

// An ADR lives in the project's own ADR folder: its `initiative` field names the initiative.
function adrInitiative(path, io) {
  try {
    const v = readFrontmatter(readFileSync(resolve(io.cwd, path)))?.value;
    return v?.type === 'adr' && typeof v.initiative === 'string' ? v.initiative : null;
  } catch {
    return null;
  }
}

// After an approval in your terminal: the next step is your session's, on a line of its own; the
// terminal's form comes second. A gate's command is the terminal's alone, as everywhere.
const afterApproval = (command) => (forms(command).startsWith('in your session: ')
  ? `Next: in your Claude session: /${command}\n(or in a terminal: ${command})\n`
  : nextLine(command));

// Unit 51f (F45, F46, F48): a document command ends with where you are and the one next command.
export function documentNext({ argv, io }) {
  const initiative = initiativeArg(argv, io);
  if (!initiative) return null;
  try {
    const p = initiativePosition({ cwd: io.cwd, env: io.env, initiative });
    if (!p) return null;
    return `${positionLines(p).join('\n')}\n${p.next ? (argv[0] === 'approve' ? afterApproval : nextLine)(p.next) : ''}`;
  } catch {
    return null;
  }
}

// After a command returns: a ticket's command ends with its Next line, a document's with its place.
export function afterCommand({ argv, io }) {
  const [name] = argv;
  const doc = documentNext({ argv, io });
  if (doc) return doc;
  // Unit 51j: a lone ticket's approval and its docs merge request end with the ticket's next step.
  const loneDocs = (name === 'approve' && argv.includes('--file') && ticketOf(argv)) || (name === 'docs' && KEY.test(argv[2] ?? ''));
  if (!loneDocs && (!TICKET_COMMANDS.has(name) || name === 'run' || name === 'resume' || argv.includes('--json') || argv.includes('--file'))) return null;
  if (argv.includes('--json')) return null;
  const ticket = name === 'docs' ? argv[2] : ticketOf(argv);
  if (!ticket) return null;
  const t = ticketNext({ cwd: io.cwd, env: io.env, ticket });
  return t ? nextLine(t.command, t.then ?? null, t.how ?? null) : null;
}

// After a refusal that stops: the error's own next command, else its hint's, else the ticket's.
export function afterRefusal({ argv, io, err }) {
  const named = err.next ?? commandIn(err.hint);
  if (named) return nextLine(named, null, err.next ? err.nextHow ?? null : null);
  // Unit 51j: a lone ticket's docs command, refused, ends with the ticket's step too.
  const ticket = TICKET_COMMANDS.has(argv[0]) ? ticketOf(argv) : argv[0] === 'docs' && KEY.test(argv[2] ?? '') ? argv[2] : null;
  const t = ticket ? ticketNext({ cwd: io.cwd, env: io.env, ticket }) : null;
  if (t) return nextLine(t.command, t.then ?? null, t.how ?? null);
  return null;
}
