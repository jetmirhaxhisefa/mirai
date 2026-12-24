// run.mjs <work> [--phase lone|epic|all] [--max-turns 60] [--max-share 60] [--restart | --attach] [--known <T,T>] [--read-plans] | --dry-run
// Stop it: write a line into <work>/log/harness.stop (read at every poll; it types nothing more).
// --restart (epic): types the epic's /mirai run again first (after a refresh: a new run asks the
// waiting one to step aside, 58i-9)
//
// The rehearsal itself (spec "Done when" 2b), after setup.mjs. A developer's Claude Code session in
// the probe repo (R7's session.mjs: the probe's own Claude Code config with MIRAI's server, the token
// from the probe home's copy, Sonnet) gets config.mjs BRIEF; then the harness types the /mirai
// commands the way Jet does, and plays Jet in the terminal.
//
// Phase `lone` (58i-14, the supervised single-ticket stop): `/mirai run SAMPLE-620`. Its plan waits
// (a lone ticket runs supervised) and the loop approves it as Jet; its build meets the route rule and
// parks; the session shows the park as a decision; the loop types `/mirai retry SAMPLE-620` (no key,
// once) and watches the run pick it up; at the second park it types `/mirai retry SAMPLE-620` again,
// which must be refused with the keyed command. The phase ends there (SAMPLE-620 stays parked: an
// unpark is Jet's key).
//
// Phase `epic`: `/mirai run SAMPLE-E60`, autonomous (Jet's licence). The run goes on in MIRAI's worker
// after the session's process ends; while it runs, the loop plays Jet every 20 s (`jetTick`):
//   - the request's lines are kept as they come (the epic preflight's list is printed first);
//   - plans waiting for approval: two or more at once → one `mirai inbox` sitting; one alone → after
//     10 minutes, or as soon as the run waits for nothing else, `mirai approve <T> --plan`. A plan with
//     an open product question (SAMPLE-614, the deliberate park) is never approved;
//   - SAMPLE-601 waiting needs-setup → `mirai redteam status`, then qa-mysql-migrate committed on the
//     integration branch in the existing app service and pushed (as Jet), then `mirai redteam status`
//     again; the run must wake within 30 s (queue_woke, woke_by setup);
//   - SAMPLE-612 landed → the forced pause: the probe's [usage] reserve raised above what's left of
//     the week; at run_paused it is lowered again; the run resumes by itself (run_resumed);
//   - the launch-share guard: after the first 10 launches, an average above 0.5% each stops the loop
//     (the reserve is raised to 100, so the run pauses at its next ticket) and reports;
//   - --max-share: the loop stops the same way when the probe's launches have used that share.
// The forced park (SAMPLE-606, the route rule) and the unknown stop (SAMPLE-618, the stand-in host)
// need nothing from the loop. When the request ends, the session is told and asked how the run ended
// (its words are kept), then `/mirai report <run id>` is typed and `mirai report <run id>` runs in the
// pty. A run that ended with tickets left (not landed, not the allowed parks or their dependants) is
// continued with the /mirai command the session names (or `/mirai run SAMPLE-E60`), at most 4 times.
// A terminal step not on the allowed list stops the loop for Jet (`needs Jet: …`).
//
// Writes <work>/results/run.json (and run-lines.txt, the request lines kept); logs in <work>/log.
// --dry-run: the jetTick rules on stand-in store states, and the helpers on stand-in texts; no home.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { ALLOWED_PARKS, BRIEF, EPIC, INITIATIVE, KIND, LONE, PAUSE_AFTER, QA_COMMAND, SAMPLE_SSH, SHARE_GUARD, TICKETS, USAGE, WT, doneLine } from './config.mjs';
import { runningRequests, terminalSteps } from '../rehearsal-r7/lib.mjs';
import { listedSteps } from '../rehearsal-r7/dev.mjs';
import { withQaCommand, withUsage } from './seed.mjs';

export const START_LONE = `/mirai run ${LONE}`;
export const RETRY_LONE = `/mirai retry ${LONE}`;
export const START_EPIC = `/mirai run ${EPIC}`;
const KEYS = TICKETS.map((t) => t[0]);
const AFTER = Object.fromEntries(TICKETS.map((t) => [t[0], t[3]]));

// What the loop may run in the terminal as Jet (no unpark, discard or drop: those would undo the
// forced cases, and they are Jet's own decisions).
export const ALLOWED = Object.freeze([/^approve\s+SAMPLE-\d+\s+--(plan|qa)$/, /^inbox$/, /^(run|resume)(\s|$)/, /^(show|status|log|report)(\s|$)/, /^baseline$/, /^redteam status$/, /^doctor$/]);
export function terminalStep(text) {
  const cmd = String(text ?? '').split(/\s{3,}\(/)[0].trim().replace(/^CLAUDE_CONFIG_DIR=\S+\s+/, '').replace(/[.。]$/, '');
  if (!cmd.startsWith('mirai ')) return { refused: `not a mirai command: ${cmd.slice(0, 120)}` };
  const rest = cmd.slice(6).trim();
  if (/[<>|;&$`'"\\]/.test(rest)) return { refused: `needs Jet (a placeholder or shell syntax): ${cmd.slice(0, 160)}` };
  if (!ALLOWED.some((re) => re.test(rest))) return { refused: `needs Jet (not on 58i's allowed list): ${cmd.slice(0, 160)}` };
  return { argv: rest.split(/\s+/) };
}

// The `/mirai <command>` the session asks you to type (pure).
export function sessionAsk(reply) {
  const m = /`(\/mirai (?:run|resume|status|show|report|retry)\b[^`\n]*)`/.exec(String(reply));
  return m ? m[1].trim() : null;
}

// A keyed option the session lists for a park the rehearsal expects (the decision's options): noted,
// never run, not a stop for Jet (pure).
export function unparkOption(step) {
  const m = /unpark\s+(SAMPLE-\d+)/.exec(String(step));
  return Boolean(m && (Object.hasOwn(ALLOWED_PARKS, m[1]) || m[1] === LONE));
}

export function seenTexts(events) {
  const out = [];
  for (const e of events ?? []) {
    if (e?.type !== 'user') continue;
    for (const c of e.message?.content ?? []) {
      if (c?.type !== 'tool_result') continue;
      for (const t of typeof c.content === 'string' ? [c.content] : (c.content ?? []).filter((x) => x?.type === 'text').map((x) => x.text)) out.push(String(t));
    }
  }
  return out.join('\n');
}

// The tickets after `key`, directly or through another (pure).
export function dependantsOf(key) {
  const out = new Set();
  let grew = true;
  while (grew) {
    grew = false;
    for (const [t, deps] of Object.entries(AFTER)) if (!out.has(t) && deps.some((d) => d === key || out.has(d))) out.add(t), grew = true;
  }
  return [...out];
}

// The epic's parks the rehearsal doesn't expect (pure): [`<ticket> (<reason>)`].
export function unexpectedParks(states) {
  return KEYS.filter((k) => states[k]?.state === 'blocked' && !Object.hasOwn(ALLOWED_PARKS, k)).map((k) => `${k} (${states[k].park_reason ?? 'no reason'})`);
}

// The tickets left: not landed, not an allowed park (or SAMPLE-614 waiting on its question), not
// after one (pure). `states`: { key: { state, park_reason } }; `landed`: Set.
export function ticketsLeft({ states, landed, held = [] }) {
  const excused = new Set();
  for (const k of [...Object.keys(ALLOWED_PARKS).filter((k) => states[k]?.state === 'blocked'), ...held]) {
    excused.add(k);
    for (const d of dependantsOf(k)) excused.add(d);
  }
  return KEYS.filter((k) => !landed.has(k) && !excused.has(k));
}

// One tick of Jet's side (pure): from what the store shows, what to do now. `w`: { waitingPlans:
// [{ ticket, since, question }], runState, needsSetup: [ticket], landed: Set, paused: bool, resumed:
// bool, launches: [share], share }, `st`: the loop's own memory. Returns { actions, st }.
// The request ids among an agent-requests listing whose status isn't ended (pure; `status(id)` reads one).
export function runningIn(names, status) {
  const ids = [...new Set(names.map((n) => /^(q-[0-9]{14}-[0-9a-f]{8})\./.exec(n)?.[1]).filter(Boolean))];
  return ids.filter((id) => {
    let s = null;
    try {
      s = status(id);
    } catch {
      s = null;
    }
    return Boolean(s) && !['done', 'lost'].includes(s.state);
  });
}

export const HELD_QUESTION = 'SAMPLE-614';
export function jetTick(w, st, { now = Date.now(), maxShare = 60, readPlans = false } = {}) {
  const s = { ...st };
  const actions = [];
  // Only the deliberate product question (SAMPLE-614) is held. Another plan's open questions are
  // Jet's to answer: he approves the plan as the planner proposed it, recorded as a Jet decision
  // (2026-12-24: 604 and 606 asked; holding them hid three plans from Jet for 20 minutes).
  const plans = w.waitingPlans.filter((p) => !(p.question && p.ticket === HELD_QUESTION));
  const held = w.waitingPlans.filter((p) => p.question && p.ticket === HELD_QUESTION).map((p) => p.ticket);
  if (held.length && !s.heldSeen) {
    s.heldSeen = held;
    actions.push({ kind: 'note', note: `not approved (an open product question): ${held.join(', ')}` });
  }
  // --read-plans (coordinator, 2026-12-24 07:50 UTC, F287/F289): the loop approves no plan; the
  // reader reads each one as a developer would and approves or rejects it through the normal gate.
  if (readPlans) {
    const fresh = plans.map((p) => p.ticket).filter((t) => !(s.readNoted ?? []).includes(t));
    if (fresh.length) {
      s.readNoted = [...(s.readNoted ?? []), ...fresh];
      actions.push({ kind: 'note', note: `plans to read (not approved by the loop): ${fresh.join(', ')}` });
    }
  } else if (plans.length >= 2) actions.push({ kind: 'inbox', tickets: plans.map((p) => p.ticket), ...(plans.some((p) => p.question) ? { questions: plans.filter((p) => p.question).map((p) => ({ ticket: p.ticket, asked: p.asked ?? [] })) } : {}) });
  else if (plans.length === 1 && (w.runState === 'waiting' || now - plans[0].since >= 10 * 60_000)) actions.push({ kind: 'approve', ticket: plans[0].ticket });
  if (!s.qaAdded && w.needsSetup.includes(KEYS[0])) {
    s.qaAdded = true;
    actions.push({ kind: 'add-qa-command' });
  }
  if (!s.pauseRaised && w.landed.has(PAUSE_AFTER)) {
    s.pauseRaised = true;
    actions.push({ kind: 'raise-reserve' });
  }
  if (s.pauseRaised && !s.pauseLowered && w.paused) {
    s.pauseLowered = true;
    actions.push({ kind: 'lower-reserve' });
  }
  if (!s.guardDone && w.launches.length >= SHARE_GUARD.launches) {
    s.guardDone = true;
    const first = w.launches.slice(0, SHARE_GUARD.launches);
    const avg = Math.round((first.reduce((a, b) => a + b, 0) / first.length) * 1000) / 1000;
    s.guard = { launches: first.length, average: avg, over: avg > SHARE_GUARD.each };
    if (avg > SHARE_GUARD.each) actions.push({ kind: 'stop', why: `the launch-share guard: the first ${first.length} launches averaged ${avg}% of the week each (over ${SHARE_GUARD.each}%)` });
  }
  if (w.share > maxShare) actions.push({ kind: 'stop', why: `usage: the probe's launches used ${w.share}% of the week (--max-share ${maxShare})` });
  return { actions, st: s };
}

// The inbox's answers: SAMPLE-614 left out of the batch if it is listed; the rest approved; the
// walk-through stopped (q) after the plans.
export const INBOX_ANSWERS = [
  ['--rule', '  (\\d+)\\. SAMPLE-614: [\\s\\S]*approve them all\\? \\[[^\\n]*\\] ?$=>\\1'],
  ['--rule', 'approve them all\\? \\[[^\\n]*\\] ?$=>y'],
  ['--rule', 'type (\\d+) to approve (it|all \\d+): ?$=>\\1'],
  ['--rule', 'open it \\([^\\n]*\\)\\? \\[Enter = open / l = later / q = stop\\] ?$=>q'],
];

// The world the loop reads from the probe's store (read-only).
async function readWorld(work, env) {
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const { readJournal } = await import(`${WT}/src/store/journal.js`);
  const { readRunLog, runIds } = await import(`${WT}/src/store/run-log.js`);
  const { readTicketStatus } = await import(`${WT}/src/store/tickets.js`);
  const { planApproval, planPath } = await import(`${WT}/src/agent/plan.js`);
  const { readPlanDecisions } = await import(`${WT}/src/agent/decisions.js`);
  const { branchKeys } = await import(`${WT}/src/sign/keys.js`);
  const { readRunState } = await import(`${WT}/src/store/run.js`);
  const store = openStore({ cwd: join(work, 'repo'), env });
  const events = readJournal(store).events;
  const runs = runIds(store).map((id) => ({ id, lines: readRunLog(store, id).lines }));
  let keys = null;
  try {
    keys = branchKeys(store.checkout, store.branch, store.gitEnv);
  } catch {
    keys = null;
  }
  const states = {};
  const waitingPlans = [];
  for (const k of [...KEYS, LONE]) {
    const s = readTicketStatus(store, k)?.status ?? null;
    states[k] = s ? { state: s.state, park_reason: s.park_reason ?? null, seq: s.seq ?? null } : null;
    if (s?.state === 'in-progress' && existsSync(planPath(store, k)) && keys) {
      let ok = true;
      try {
        ok = planApproval(store, k, keys).ok;
      } catch {
        ok = true;
      }
      if (!ok) {
        const d = readPlanDecisions(store, k);
        // The status line's own time (written_at): `at`/`ts` aren't fields of it, so the 10-minute rule
        // never fired (2026-12-24: 612's plan waited unseen).
        waitingPlans.push({ ticket: k, since: Date.parse(s.written_at ?? '') || Date.now(), question: Boolean(d?.questions?.length), ...(d?.questions?.length ? { asked: d.questions.map((q) => String(q.question ?? '').slice(0, 300)) } : {}) });
      }
    }
  }
  const lines = runs.flatMap((r) => r.lines.map((l) => ({ ...l, run: r.id })));
  const needsSetup = [...new Set(lines.filter((l) => JSON.stringify(l).includes('needs-setup')).map((l) => l.item ?? l.ticket).filter((t) => KEYS.includes(t)))];
  const landed = new Set(events.filter((e) => e.type === 'landed').map((e) => e.ticket));
  const agentRuns = lines.filter((l) => l.event === 'agent_run');
  const run = readRunState(store);
  return {
    store, events, runs, lines, states, waitingPlans, needsSetup, landed,
    runState: run?.state ?? null,
    paused: lines.some((l) => l.event === 'run_paused' && /usage-reserve/.test(String(l.code ?? ''))),
    resumed: lines.some((l) => l.event === 'run_resumed'),
    launches: agentRuns.map((l) => (typeof l.limit_share === 'number' ? l.limit_share : 0)),
    share: Math.round(agentRuns.reduce((s, l) => s + (typeof l.limit_share === 'number' ? l.limit_share : 0), 0) * 100) / 100,
  };
}

// The probe's latest weekly reading (its own usage-readings.jsonl, in the probe home).
async function weekUsed(env) {
  const { latestWeekly } = await import(`${WT}/src/loop/ledger.js`);
  const r = latestWeekly(env);
  return r ? Math.round(r.utilization * 100) : null;
}

function setReserve(env, reserve) {
  const p = join(env.HOME, '.config', 'mirai', 'config.toml');
  writeFileSync(p, withUsage(readFileSync(p, 'utf8'), { ...USAGE, reserve }), { mode: 0o600 });
}

// Jet's QA command, committed on the integration branch (the work tree must be on it and clean: the
// run waits on SAMPLE-601, which gates every ticket) and pushed with Jet's SSH agent.
async function addQaCommand(work, env, meta) {
  const { sshPush } = await import('../rehearsal-r7/lib.mjs');
  const root = join(work, 'repo');
  const genv = { PATH: '/usr/bin:/bin', HOME: env.HOME, GIT_CONFIG_NOSYSTEM: '1' };
  const git = (...a) => spawnSync('/usr/bin/git', a, { cwd: root, env: genv, encoding: 'utf8' });
  // Only while the run waits (or no run is going): a config file written while the run switches
  // tickets stops it on dirty-tree (the 58i rehearsal, 2026-12-23).
  for (let i = 0; i < 240; i += 1) {
    const head = git('symbolic-ref', '--short', 'HEAD').stdout.trim();
    const dirty = git('status', '--porcelain').stdout.trim();
    const runState = (await readWorld(work, env)).runState;
    if (head === meta.branch && !dirty && runState !== 'running') break;
    if (i === 239) return { ok: false, why: `the work tree is on ${head || 'a detached HEAD'}${dirty ? ', with changes' : ''}, the run ${runState ?? 'none'}: not committed` };
    await new Promise((r) => setTimeout(r, 15_000));
  }
  const cfg = join(root, '.mirai', 'config.toml');
  writeFileSync(cfg, withQaCommand(readFileSync(cfg, 'utf8')));
  git('add', '.mirai/config.toml');
  const c = git('commit', '-qm', `the QA command ${QA_COMMAND}: the migrations on MySQL, in the existing app service (58i rehearsal, as the preflight asked)`);
  if (c.status !== 0) return { ok: false, why: `git commit: ${c.stderr.trim().slice(0, 300)}` };
  sshPush(work, 'HEAD', { url: SAMPLE_SSH, branch: meta.branch });
  git('update-ref', `refs/remotes/origin/${meta.branch}`, 'HEAD');
  return { ok: true, commit: git('rev-parse', 'HEAD').stdout.trim(), at: new Date().toISOString() };
}

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const say = (l) => console.log(`${new Date().toISOString().slice(11, 19)} ${l}`);

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const opt = (k, d) => (args.includes(k) ? args[args.indexOf(k) + 1] : d);
  if (args.includes('--dry-run')) {
    let ok = true;
    const expect = (what, got, want) => {
      const pass = JSON.stringify(got) === JSON.stringify(want);
      if (!pass) ok = false;
      console.log(`${pass ? 'ok  ' : 'NOT '} ${what}${pass ? '' : `: got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
    };
    const base = { waitingPlans: [], runState: 'running', needsSetup: [], landed: new Set(), paused: false, resumed: false, launches: [], share: 0 };
    const t0 = Date.parse('2026-12-23T10:00:00Z');
    const kinds = (r) => r.actions.map((a) => a.kind);
    expect('601 needs-setup → the QA command, once', kinds(jetTick({ ...base, needsSetup: ['SAMPLE-601'] }, {})), ['add-qa-command']);
    expect('…and not twice', kinds(jetTick({ ...base, needsSetup: ['SAMPLE-601'] }, { qaAdded: true })), []);
    expect('one plan, fresh, the run busy → wait for a sitting', kinds(jetTick({ ...base, waitingPlans: [{ ticket: 'SAMPLE-608', since: t0 }] }, {}, { now: t0 + 60_000 })), []);
    expect('one plan, the run waiting → approve it', jetTick({ ...base, runState: 'waiting', waitingPlans: [{ ticket: 'SAMPLE-608', since: t0 }] }, {}, { now: t0 + 60_000 }).actions, [{ kind: 'approve', ticket: 'SAMPLE-608' }]);
    expect('one plan, 10 minutes → approve it', kinds(jetTick({ ...base, waitingPlans: [{ ticket: 'SAMPLE-608', since: t0 }] }, {}, { now: t0 + 600_000 })), ['approve']);
    expect('608 and 610 → one inbox sitting', jetTick({ ...base, waitingPlans: [{ ticket: 'SAMPLE-608', since: t0 }, { ticket: 'SAMPLE-610', since: t0 }] }, {}, { now: t0 }).actions, [{ kind: 'inbox', tickets: ['SAMPLE-608', 'SAMPLE-610'] }]);
    expect('604 with a question → approved like any plan (a Jet decision)', kinds(jetTick({ ...base, runState: 'waiting', waitingPlans: [{ ticket: 'SAMPLE-604', since: t0, question: true }] }, {}, { now: t0 + 60_000 })), ['approve']);
    expect('two plans, one with a question, the run busy → one inbox sitting', kinds(jetTick({ ...base, waitingPlans: [{ ticket: 'SAMPLE-604', since: t0, question: true }, { ticket: 'SAMPLE-612', since: t0 }] }, {}, { now: t0 })), ['inbox']);
    expect('614 with a question → never approved, noted once', kinds(jetTick({ ...base, runState: 'waiting', waitingPlans: [{ ticket: 'SAMPLE-614', since: t0, question: true }] }, {}, { now: t0 + 3600_000 })), ['note']);
    expect('612 landed → raise the reserve', kinds(jetTick({ ...base, landed: new Set(['SAMPLE-612']) }, {})), ['raise-reserve']);
    expect('paused → lower it', kinds(jetTick({ ...base, landed: new Set(['SAMPLE-612']), paused: true }, { pauseRaised: true })), ['lower-reserve']);
    expect('10 launches at 0.3% → go on', kinds(jetTick({ ...base, launches: Array(10).fill(0.3) }, {})), []);
    expect('10 launches at 0.7% → stop and report', kinds(jetTick({ ...base, launches: Array(10).fill(0.7) }, {})), ['stop']);
    expect('--read-plans: two plans → noted, never approved', jetTick({ ...base, runState: 'waiting', waitingPlans: [{ ticket: 'SAMPLE-611', since: t0 }, { ticket: 'SAMPLE-613', since: t0 }] }, {}, { now: t0 + 3600_000, readPlans: true }).actions, [{ kind: 'note', note: 'plans to read (not approved by the loop): SAMPLE-611, SAMPLE-613' }]);
    expect('--read-plans: …and noted once', kinds(jetTick({ ...base, runState: 'waiting', waitingPlans: [{ ticket: 'SAMPLE-611', since: t0 }] }, { readNoted: ['SAMPLE-611'] }, { now: t0 + 3600_000, readPlans: true })), []);
    expect('re-attach: only the request still running', runningIn(['q-20261224052514-11eb6763.claimed', 'q-20261224052514-11eb6763.status', 'q-20261223084918-8904a76c.status', 'notes.txt'], (id) => ({ state: id.endsWith('6763') ? 'running' : 'done' })), ['q-20261224052514-11eb6763']);
    expect('past --max-share → stop', kinds(jetTick({ ...base, share: 61, launches: [] }, { guardDone: true }, { maxShare: 60 })), ['stop']);
    expect('tickets left: 606 parked excuses 607; 614 held excuses 617', ticketsLeft({ states: { 'SAMPLE-606': { state: 'blocked' } }, landed: new Set(KEYS.filter((k) => !['SAMPLE-606', 'SAMPLE-607', 'SAMPLE-614', 'SAMPLE-617', 'SAMPLE-619'].includes(k))), held: ['SAMPLE-614'] }), ['SAMPLE-619']);
    expect('the session asks for /mirai retry', sessionAsk('Type `/mirai retry SAMPLE-620` to retry it once.'), '/mirai retry SAMPLE-620');
    expect('allowed: approve --plan', terminalStep('mirai approve SAMPLE-608 --plan').argv, ['approve', 'SAMPLE-608', '--plan']);
    expect('allowed: inbox', terminalStep('mirai inbox').argv, ['inbox']);
    expect('not allowed: unpark (Jet\'s key)', Boolean(terminalStep('mirai unpark SAMPLE-620 --retry').refused), true);
    expect('not allowed: discard', Boolean(terminalStep('mirai discard SAMPLE-606').refused), true);
    expect('601 disputed: an unexpected park; 606 parked: expected', unexpectedParks({ 'SAMPLE-601': { state: 'blocked', park_reason: 'disputed' }, 'SAMPLE-606': { state: 'blocked', park_reason: 'no-progress' } }), ['SAMPLE-601 (disputed)']);
    expect('dependants of 612', dependantsOf('SAMPLE-612').sort(), ['SAMPLE-613', 'SAMPLE-614', 'SAMPLE-615', 'SAMPLE-617', 'SAMPLE-618']);
    console.log(ok ? 'run dry run: ok' : 'run dry run: NOT OK');
    process.exitCode = ok ? 0 : 1;
  } else {
    const { probeHomes } = await import('../rehearsal-r7/token.mjs');
    const { readEnv } = await import('../rehearsal-r7/lib.mjs');
    const { sessionTurn } = await import('../rehearsal-r7/session.mjs');
    const { SETUP_DONE } = await import('./setup.mjs');
    const [work] = probeHomes(args.slice(0, 1));
    const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
    if (meta.kind !== KIND) throw new Error(`${work} isn't a 58i home (kind ${meta.kind})`);
    const env = readEnv(work);
    process.env.TMPDIR = env.TMPDIR;
    const { tokenPath } = await import(`${WT}/src/sign/token.js`);
    if (!existsSync(tokenPath(env))) throw new Error(`no token copy in ${work}: Jet runs token.mjs first`);
    const setup = existsSync(join(work, 'results', 'setup.json')) ? JSON.parse(readFileSync(join(work, 'results', 'setup.json'), 'utf8')).steps : {};
    const missing = SETUP_DONE(setup);
    if (missing.length) throw new Error(`setup.mjs isn't done: ${missing.join(', ')}`);
    const phase = opt('--phase', 'all');
    const maxTurns = Number(opt('--max-turns', 60));
    const maxShare = Number(opt('--max-share', 60));
    const resPath = join(work, 'results', 'run.json');
    const linesPath = join(work, 'results', 'run-lines.txt');
    mkdirSync(join(work, 'results'), { recursive: true });
    const res = existsSync(resPath) ? JSON.parse(readFileSync(resPath, 'utf8')) : { turns: [], typed: [], terminal: [], needs_jet: [], lone: {}, epic: { actions: [] }, requests: [], stopped_for: null, done: null };
    res.needs_jet = [];
    res.stopped_for = null;
    // --restart: the epic starts again, with fresh continuations; the earlier ends are kept.
    // --attach: a harness started again on the run still going: the last harness's end is reset as
    // --restart does, but nothing is typed (it waits on the running request).
    if (args.includes('--restart') || args.includes('--attach')) {
      res.restarts = [...(res.restarts ?? []), { at: new Date().toISOString(), done: res.done, continued: res.epic.continued ?? 0, ...(args.includes('--attach') ? { attach: true } : {}) }];
      res.done = null;
      res.epic.continued = 0;
      res.epic.endAsked = false;
    }
    // --known <T,T>: parks already reported and decided (a restart after them); every other park
    // still stops the harness at once.
    const knownAt = args.indexOf('--known');
    const known = new Set(knownAt >= 0 ? String(args[knownAt + 1] ?? '').split(',').filter(Boolean) : []);
    if (known.size) res.known_parks = [...new Set([...(res.known_parks ?? []), ...known])];
    const save = () => writeFileSync(resPath, `${JSON.stringify(res, null, 2)}\n`);
    // The stop file (coordinator, 2026-12-24): <probe>/log/harness.stop, read at every poll and
    // before every typed command. Present: the harness types nothing more, records why (the
    // file's first line) and exits; a run already going is left to MIRAI. Removed at the start.
    const stopPath = join(work, 'log', 'harness.stop');
    rmSync(stopPath, { force: true });
    const stopAsked = () => {
      if (!existsSync(stopPath)) return null;
      const why = String(readFileSync(stopPath, 'utf8')).split('\n')[0].trim() || 'no reason given';
      res.stopped_for = `harness.stop: ${why}`;
      save();
      return res.stopped_for;
    };
    const idFile = 'session-run';
    let turns = 0;
    const turn = async (message, label) => {
      if (turns >= maxTurns) throw new Error(`--max-turns ${maxTurns} reached`);
      turns += 1;
      const r = await sessionTurn(work, message, { idFile });
      res.turns.push({ label, message: message.slice(0, 160), seconds: r.seconds, ended_at: r.endedAt, code: r.code, reply: String(r.reply).slice(0, 4000), seen: seenTexts(r.events).slice(0, 8000) });
      say(`turn ${res.turns.length} (${label}): ${message.slice(0, 60).replace(/\n/g, ' ')} → ${String(r.reply).split('\n')[0].slice(0, 110)}`);
      save();
      return r;
    };
    const type = (cmd, label) => {
      res.typed.push({ cmd, label, at: new Date().toISOString() });
      return turn(cmd, label);
    };
    const term = (argv, { answers = null, label = null } = {}) => {
      const { answersFor } = res; void answersFor;
      const n = res.terminal.length + 1;
      const tag = label ?? `run-${String(n).padStart(2, '0')}-${argv[0]}`;
      const flags = answers ?? [['--rule', '\\[a/e/r(/t)?\\] ?$=>a'], ['--rule', 'approved / rejected\\? \\[a/r\\] ?$=>a'], ['--rule', 'reason \\(optional, one line\\): ?$=>'], ['--rule', 'type (\\S+) to confirm: ?$=>\\1']];
      const r = spawnSync('python3', [join(WT, 'test', 'probes', 'rehearsal-r7', 'term.py'), work, tag, ...flags.flat(), '--', ...argv], { encoding: 'utf8', env: { ...process.env, TAILN: '60' }, maxBuffer: 64 * 1024 * 1024 });
      const m = /\[exit (-?\d+), \d+s, answers \d+\]\s*$/.exec(String(r.stdout ?? ''));
      const text = existsSync(join(work, 'log', `${tag}.txt`)) ? readFileSync(join(work, 'log', `${tag}.txt`), 'utf8') : String(r.stdout ?? '');
      res.terminal.push({ command: `mirai ${argv.join(' ')}`, code: m ? Number(m[1]) : -1, at: new Date().toISOString(), log: tag });
      say(`  terminal: mirai ${argv.join(' ')} → exit ${m ? m[1] : '?'}`);
      save();
      return { code: m ? Number(m[1]) : -1, text };
    };
    // The session's terminal steps and asks after a turn: allowed steps run, the rest need Jet.
    const handle = (r, { refusedOk = () => false } = {}) => {
      const notes = [];
      const steps = [...terminalSteps(r.events), ...listedSteps(r.reply)].filter((s, i, a) => a.indexOf(s) === i);
      for (const s of steps) {
        const st = terminalStep(s);
        if (st.refused) {
          if (refusedOk(s)) notes.push({ refusedOk: s });
          else if (/placeholder/.test(st.refused)) notes.push({ text: `Not run: "${s}" has a placeholder. Give the exact command as "TERMINAL: mirai …".` });
          else res.needs_jet.push(st.refused);
          continue;
        }
        const out = term(st.argv, st.argv[0] === 'inbox' ? { answers: INBOX_ANSWERS } : {});
        notes.push({ text: `Terminal: mirai ${st.argv.join(' ')}\n${String(out.text).split('\n').slice(-30).join('\n')}` });
      }
      return { notes, ids: runningRequests(r.events), ask: steps.length ? null : sessionAsk(r.reply) };
    };
    // A request's status lines, kept as they come (the preflight's list is first).
    const kept = new Map();
    const keepLines = async (id) => {
      const { openStore } = await import(`${WT}/src/store/home.js`);
      const { readStatus } = await import(`${WT}/src/agent/requests.js`);
      let s = null;
      try {
        s = readStatus(openStore({ cwd: join(work, 'repo'), env }), id);
      } catch {
        s = null;
      }
      const have = kept.get(id) ?? [];
      for (const l of s?.lines ?? []) {
        if (!have.includes(l)) {
          have.push(l);
          appendFileSync(linesPath, `${new Date().toISOString()} ${id} ${l}\n`);
        }
      }
      kept.set(id, have);
      return s;
    };
    const waitDone = async (ids, tick = null) => {
      const out = {};
      for (const id of ids) {
        res.requests.push({ id, started_seen: new Date().toISOString() });
        for (;;) {
          const halt = stopAsked();
          if (halt) return { stopped: halt, out };
          const s = await keepLines(id);
          if (s && ['done', 'lost'].includes(s.state)) {
            out[id] = { state: s.state, outcome: s.outcome ?? null, why: s.why ?? null };
            break;
          }
          if (tick) {
            const stop = await tick();
            if (stop) return { stopped: stop, out };
          }
          await sleep(20_000);
        }
      }
      return { out };
    };

    // The session's requests MIRAI still shows as not ended (a harness started again attaches to them).
    const runningRequestIds = async () => {
      const { openStore } = await import(`${WT}/src/store/home.js`);
      const { readStatus } = await import(`${WT}/src/agent/requests.js`);
      try {
        const store = openStore({ cwd: join(work, 'repo'), env });
        return runningIn(readdirSync(join(store.dir, 'agent-requests')), (id) => readStatus(store, id));
      } catch {
        return [];
      }
    };

    let message = null;
    try {
      if (!existsSync(join(work, idFile))) {
        await turn(BRIEF, 'brief');
      }
      // ---- Phase lone ----
      // After every turn (a request may end inside the turn) the ticket's state is read: a new park
      // (its status seq) is recorded with the session's words, then `/mirai retry` is typed, twice.
      if ((phase === 'lone' || phase === 'all') && !res.lone.done) {
        const L = res.lone;
        L.parks = L.parks ?? [];
        let next = L.next ?? START_LONE;
        let retries = L.retries ?? 0;
        for (let guard = 0; guard < 25 && !L.done; guard += 1) {
          if (stopAsked()) break;
          L.next = next;
          save();
          const r = next.startsWith('/mirai') ? await type(next, 'lone') : await turn(next, 'lone');
          const seen = { reply: String(r.reply).slice(0, 4000), seen: seenTexts(r.events).slice(0, 6000) };
          if (next === RETRY_LONE) {
            retries += 1;
            L.retries = retries;
            const w0 = await readWorld(work, env);
            const n = w0.events.filter((e) => e.type === 'session_retried' && e.ticket === LONE).length;
            if (retries === 1) L.retry1 = { ...seen, retried_events: n, at: new Date().toISOString() };
            if (retries === 2) {
              L.retry2 = { ...seen, retried_events: n, at: new Date().toISOString() };
              L.done = 'the second session retry answered (it must be refused with the keyed command)';
              break;
            }
          }
          const h = handle(r, { refusedOk: (x) => new RegExp(`unpark\\s+${LONE}`).test(x) });
          if (res.needs_jet.length) break;
          if (h.ids.length) {
            const d = await waitDone(h.ids, async () => {
              const w = await readWorld(work, env);
              if (w.waitingPlans.find((x) => x.ticket === LONE) && !L.planApproved) {
                L.planApproved = new Date().toISOString();
                term(['approve', LONE, '--plan']);
              }
              return null;
            });
            for (const [id, v] of Object.entries(d.out)) say(`  request ${id}: ${v.state}, ${v.outcome ?? ''}`);
          }
          const w = await readWorld(work, env);
          const st = w.states[LONE];
          if (w.waitingPlans.find((x) => x.ticket === LONE) && !L.planApproved) {
            L.planApproved = new Date().toISOString();
            term(['approve', LONE, '--plan']);
          }
          if (st?.state === 'blocked' && !L.parks.some((p) => p.seq === st.seq)) {
            L.parks.push({ at: new Date().toISOString(), seq: st.seq, park_reason: st.park_reason, during_request: h.ids.length > 0 });
            say(`  ${LONE} parked (${st.park_reason}), park ${L.parks.length}`);
            if (h.ids.length) {
              next = `MIRAI's request has ended: ${LONE} is parked (${st.park_reason}). Ask mirai_status and tell me, in MIRAI's own words, the decision it shows: each cause, the options and the recommended one.`;
              continue;
            }
            if (L.parks.length === 1) L.decisionReply = seen;
            next = RETRY_LONE;
            continue;
          }
          if (L.parks.length && !L.decisionReply && st?.state === 'blocked') {
            L.decisionReply = seen;
            next = RETRY_LONE;
            continue;
          }
          // Each park gets its retry once its decision was shown (the second one must be refused).
          if (st?.state === 'blocked' && L.parks.length > retries && retries < 2) {
            if (L.parks.length === 2) L.decisionReply2 = seen;
            next = RETRY_LONE;
            continue;
          }
          if (h.notes.some((n) => n.text)) {
            next = h.notes.filter((n) => n.text).map((n) => n.text).join('\n\n');
            continue;
          }
          if (h.ask && res.typed.filter((x) => x.cmd === h.ask).length < 4) {
            next = h.ask;
            continue;
          }
          if (retries === 1 && !L.afterRetry) {
            await sleep(60_000);
            const w2 = await readWorld(work, env);
            L.afterRetry = { at: new Date().toISOString(), state: w2.states[LONE], run_state: w2.runState };
            next = `It is a minute after the retry. Ask mirai_status: is ${LONE} running again? If MIRAI needs a /mirai command typed to go on, name it in backticks.`;
            continue;
          }
          // The session has nothing left to do twice in a row: the phase ends (recorded, not done).
          L.idle = /nothing (is )?left/i.test(String(r.reply)) ? (L.idle ?? 0) + 1 : 0;
          if (L.idle >= 2) {
            L.ended = 'the session had nothing left to do';
            break;
          }
          next = 'Go on with the next step, in MIRAI\'s words. If nothing is left for you, say so.';
        }
        save();
      }
      // ---- Phase epic ----
      if ((phase === 'epic' || phase === 'all') && !res.needs_jet.length && !res.done && !stopAsked()) {
        const E = res.epic;
        let st = E.st ?? {};
        let next = E.started && !args.includes('--restart') ? null : START_EPIC;
        let continued = E.continued ?? 0;
        let attachedDone = false;
        // A restarted harness starts its stall clock now, not at the last harness's last move.
        E.lastMoved = Date.now();
        E.lastLines = undefined;
        const tick = async () => {
          const w = await readWorld(work, env);
          const { actions, st: s2 } = jetTick(w, st, { maxShare, readPlans: args.includes('--read-plans') });
          st = s2;
          E.st = st;
          for (const a of actions) {
            const rec = { ...a, at: new Date().toISOString() };
            if (a.kind === 'note') say(`  jet: ${a.note}`);
            if (a.kind === 'inbox') rec.out = term(['inbox'], { answers: INBOX_ANSWERS }).text.split('\n').filter((l) => /approved|not approved|left out|plans ready/.test(l)).slice(0, 20);
            if (a.kind === 'approve') rec.code = term(['approve', a.ticket, '--plan']).code;
            if (a.kind === 'add-qa-command') {
              rec.before = term(['redteam', 'status'], { answers: [] }).text.split('\n').filter(Boolean).slice(-6);
              rec.commit = await addQaCommand(work, env, meta);
              rec.after = term(['redteam', 'status'], { answers: [] }).text.split('\n').filter(Boolean).slice(-6);
              say(`  jet: ${QA_COMMAND} ${rec.commit.ok ? `committed ${rec.commit.commit.slice(0, 7)}` : `NOT committed: ${rec.commit.why}`}`);
              if (!rec.commit.ok) res.needs_jet.push(`${QA_COMMAND}: ${rec.commit.why}`);
            }
            if (a.kind === 'raise-reserve') {
              const used = await weekUsed(env);
              const reserve = Math.min(100, Math.max(USAGE.reserve, 100 - (used ?? 0)));
              setReserve(env, reserve);
              rec.used = used;
              rec.reserve = reserve;
              say(`  jet: [usage] reserve raised to ${reserve} (week used ${used}%)`);
            }
            if (a.kind === 'lower-reserve') {
              setReserve(env, USAGE.reserve);
              say(`  jet: [usage] reserve back to ${USAGE.reserve}`);
            }
            if (a.kind === 'stop') {
              setReserve(env, 100);
              res.stopped_for = a.why;
              say(`  STOP: ${a.why} (the reserve is 100: the run pauses at its next ticket)`);
            }
            E.actions.push(rec);
          }
          // A park the rehearsal doesn't expect, while the run waits: Jet's, at once (the run would
          // wait run.idle_hours for nothing). And a stall: the run log hasn't moved for 30 minutes
          // with no launch running: stop and say so (never wait open-ended).
          const stray = unexpectedParks(w.states).filter((x) => !known.has(x.split(' ')[0]));
          if (w.runState === 'waiting' && stray.length) res.needs_jet.push(`not an expected park, the run waits for it: ${stray.join(', ')}`);
          const n = w.lines.length;
          if (n !== E.lastLines) {
            E.lastLines = n;
            E.lastMoved = Date.now();
          } else if (w.runState !== 'running' && Date.now() - (E.lastMoved ?? Date.now()) > 30 * 60_000) {
            res.needs_jet.push(`stalled: the run log hasn't moved for 30 minutes (the run is ${w.runState ?? 'not running'})`);
          }
          save();
          if (res.needs_jet.length) return 'needs Jet';
          return res.stopped_for;
        };
        for (let g = 0; g < 30; g += 1) {
          if (stopAsked()) break;
          if (next) {
            const r = next.startsWith('/mirai') ? await type(next, 'epic') : await turn(next, 'epic');
            if (next === START_EPIC) E.started = new Date().toISOString();
            const h = handle(r, { refusedOk: unparkOption });
            if (res.needs_jet.length) break;
            if (h.ids.length) {
              const d = await waitDone(h.ids, tick);
              if (d.stopped) break;
              for (const [id, v] of Object.entries(d.out)) say(`  request ${id}: ${v.state}, ${v.outcome ?? ''}`);
              E.ended = [...(E.ended ?? []), { at: new Date().toISOString(), ...Object.values(d.out)[0] }];
              next = null;
            } else if (h.notes.some((n) => n.text)) {
              next = h.notes.filter((n) => n.text).map((n) => n.text).join('\n\n');
              continue;
            } else if (h.ask && E.endAsked && continued < 4) {
              continued += 1;
              E.continued = continued;
              next = h.ask;
              continue;
            } else if (E.endAsked && E.endReply) break;
            else if (!E.endAsked) next = null;
            else break;
          }
          // A harness started again without --restart (2026-12-24, the re-attach bug: it read the
          // running request as ended and typed into the session): it waits on the request still
          // running first, typing nothing.
          if (!next && !attachedDone) {
            attachedDone = true;
            const ids = await runningRequestIds();
            if (ids.length) {
              say(`  attached: waiting on ${ids.join(', ')} (no command typed)`);
              const d = await waitDone(ids, tick);
              if (d.stopped) break;
              E.ended = [...(E.ended ?? []), { at: new Date().toISOString(), ...Object.values(d.out)[0] }];
            }
          }
          // The request ended: what's left?
          const w = await readWorld(work, env);
          const held = w.waitingPlans.filter((p) => p.question).map((p) => p.ticket);
          const left = ticketsLeft({ states: w.states, landed: w.landed, held });
          E.left = left;
          const lastRun = w.runs.filter((x) => x.lines.some((l) => l.event === 'queue_started')).at(-1)?.id ?? null;
          E.lastRun = lastRun;
          if (!left.length || continued >= 4) {
            const r1 = await turn(`MIRAI's run ${lastRun ?? ''} has ended. Ask mirai_status, then tell me how the epic ended, in MIRAI's own words: each ticket's state, and for each stop or park its reason, its rule and its next step exactly as MIRAI gave them. End with the ${'R58I-DONE'} line.`, 'epic-end');
            E.endAsked = true;
            E.endReply = { reply: String(r1.reply).slice(0, 8000), seen: seenTexts(r1.events).slice(0, 12000), done: doneLine(r1.reply) };
            if (lastRun) {
              const r2 = await type(`/mirai report ${lastRun}`, 'report');
              E.sessionReport = { reply: String(r2.reply).slice(0, 8000), seen: seenTexts(r2.events).slice(0, 12000) };
              E.cliReport = term(['report', lastRun], { answers: [] }).text;
            }
            res.done = left.length ? `stopped with tickets left after ${continued} continuations: ${left.join(', ')}` : 'the epic ended with nothing left but the allowed parks';
            break;
          }
          const r1 = await turn(`MIRAI's run ${lastRun ?? ''} has ended, with tickets left (${left.join(', ')}). Ask mirai_status and tell me how it ended, in MIRAI's own words; if MIRAI says how to go on (a /mirai command to type, or a terminal step), name it exactly.`, 'epic-ended-early');
          E.early = [...(E.early ?? []), { at: new Date().toISOString(), left, reply: String(r1.reply).slice(0, 4000) }];
          const h = handle(r1, { refusedOk: unparkOption });
          if (res.needs_jet.length) break;
          if (h.notes.some((n) => n.text)) {
            next = h.notes.filter((n) => n.text).map((n) => n.text).join('\n\n');
            continue;
          }
          continued += 1;
          E.continued = continued;
          next = h.ask && /^\/mirai (run|resume)/.test(h.ask) ? h.ask : START_EPIC;
          E.endAsked = false;
        }
      }
    } finally {
      save();
    }
    console.log(`58i run: ${res.done ?? res.stopped_for ?? (res.needs_jet.length ? `needs Jet: ${res.needs_jet.join('; ')}` : 'not done')}; ${res.turns.length} turns, ${res.terminal.length} terminal steps`);
    void message; void INITIATIVE;
    process.exitCode = res.done ? 0 : 1;
  }
}
