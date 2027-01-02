import { createHash } from 'node:crypto';
import { join } from 'node:path';

import * as fast from './fast.js';
import { AFTER, ALL, command, EPIC, EXIT, LONE, parseWork, planPath, PLANNED_ERROR, TICKETS, workFile, world } from './world.js';

// Unit 58j (S1): one sequence. A seeded generator answers at named points ("launch:build:SEQ-2:1",
// "wait:3:SEQ-4"): what the agent does, what you do, where the process dies. A point's name doesn't
// depend on the other points' answers, so a failing sequence is made shorter by putting answers back
// to the plain one, one after another (shrink.js), and replayed from the list of the rest (`only`).
// The answers stop being random after a while: from then on you and the agents are helpful, and the
// epic has to finish.

const { approvalHash } = await import('../../src/lint/frozen.js');
const { contentHash } = await import('../../src/sign/sign.js');
const { branchKeys } = await import('../../src/sign/keys.js');
const { snapshot, trustedConfig } = await import('../../src/trust/snapshot.js');
const { nextStep } = await import('../../src/run/drive.js');
const { readJournal, ticketFacts } = await import('../../src/store/journal.js');
const { readRunState } = await import('../../src/store/run.js');
const { readRunLog } = await import('../../src/store/run-log.js');
const { readTicketStatus } = await import('../../src/store/tickets.js');

const chance = (seed, point) => createHash('sha256').update(`${seed}\0${point}`).digest().readUInt32BE() / 2 ** 32;

// What an agent's launch can come back with, by weight.
const OUTCOMES = {
  plan: { 'same-plan': 4, 'bad-plan': 2, timeout: 2, refused: 1, 'refused-unknown': 1, 'usage-limit': 1, fault: 1, nothing: 1, throws: 1 },
  check: { no: 5, needs: 3, unsure: 2, unread: 1, timeout: 1, 'usage-limit': 1, fault: 1, nothing: 1 },
  red: { blocked: 2, needs: 3, timeout: 2, refused: 2, 'red-team-stale': 1, 'usage-limit': 1, fault: 1, nothing: 1, throws: 1 },
  build: { blocked: 4, needs: 5, 'tests-fail': 4, 'same-tests-fail': 2, timeout: 2, refused: 2, 'refused-unknown': 1, 'red-team-stale': 1, 'usage-limit': 1, fault: 1, nothing: 1, throws: 1 },
  fix: { blocked: 3, needs: 3, 'tests-fail': 3, 'same-tests-fail': 3, dispute: 2, 'not-in-plan': 2, timeout: 2, refused: 1, 'usage-limit': 1, fault: 1, nothing: 1, throws: 1 },
  judge: { stands: 5, owner: 3, unread: 2, timeout: 1, 'usage-limit': 1, fault: 1, nothing: 1, throws: 1 },
  review: { changes: 6, 'bad-verdict': 2, timeout: 2, refused: 1, 'refused-unknown': 1, 'usage-limit': 1, fault: 1, throws: 1 },
  qa: { changes: 5, unclear: 3, 'bad-verdict': 2, timeout: 1, 'usage-limit': 1, fault: 1, throws: 1 },
};
// `flaky`: until you act (MIRAI's own second try fails too, F312); `flaky-once`: the second try passes.
const GATE = { flaky: 4, 'flaky-once': 2, docker: 1 };
const HOST = { open: { hiccup: 1 }, merge: { hiccup: 1, lost: 1 }, ci: { failed: 1, pending: 2 } };
const DURING = { reject: 4, 'reject-other': 2, 'approve-other': 3, drop: 1, 'main-moves': 3, 'main-conflicts': 2, 'main-commit': 2, stop: 2, 'stop-command': 2, die: 2 };
const AT_PARK = { session: 5, replan: 2, restart: 3, drop: 1, later: 3 };
const AT_PLAN = { reject: 4, later: 4, drop: 1, restart: 1 };
const NUDGE = { restart: 2, reject: 3, 'main-moves': 3, 'main-conflicts': 2, drop: 1 };
// The codes of a step's own outcome, as a stop carries them.
const STEP_CODE = /^(plan|build|recheck|fix|review|judge|qa|proofs|rebase)-(.+)$/;
// The step a launch belongs to.
const STEP_OF = { plan: 'plan', check: 'plan', red: 'build', build: 'build', fix: 'fix', review: 'review', judge: 'judge', qa: 'qa' };
// Nobody but this MIRAI works here: it must never take its own work for someone else's.
// The causes MIRAI tries once more by itself (the closed list of src/run/again.js that this world plays).
const PASSING = new Set(['base-moved', 'no-baseline', 'agent-failed', 'bad-verdict', 'host-transient', 'ci-pending', 'gate-failed']);
// The causes of a new attempt that is a new plan of MIRAI's own (T4).
const MIRAIS_PLANS = new Set(['same-problem', 'red-test-wrong', 'missing-in-plan', 'qa-unreachable', 'old-test-changes', 'blocked-by-plan', 'rounds-used', 'no-rebase', 'epic-moved', 'session-replan']);
// (`build-moved`: a ticket's branch isn't where MIRAI left it. Only MIRAI moves those branches here.)
const NOT_OURS = new Set(['build-moved', 'ticket-busy', 'epic-busy', 'landed-elsewhere', 'remote-moved', 'epic-branch-not-mirai', 'branch-not-mirai', 'epic-diverged', 'base-not-pushed', 'push-refused', 'mr-head-moved', 'branch-handed-over']);

export async function play({ seed, only = null, rate = null, maxLaunches = 60, rounds = 40, log = null, target = null } = {}) {
  const heat = rate ?? [0.06, 0.12, 0.22][Math.floor(chance(seed, 'heat') * 3)];
  const picked = []; // the points that weren't answered plainly, in order
  const trace = [];
  const counts = {};
  const say = (line) => {
    trace.push(line);
    log?.(line);
  };
  let calm = false;
  const nth = (name) => (counts[name] = (counts[name] ?? 0) + 1);
  const pick = (point, options, plain, scale = 1) => {
    if (only) return only.get(point) ?? plain;
    if (calm || chance(seed, `?${point}`) >= heat * scale) return plain;
    const all = Object.entries(options);
    let at = chance(seed, `=${point}`) * all.reduce((s, [, n]) => s + n, 0);
    const choice = (all.find(([, n]) => (at -= n) < 0) ?? all[0])[0];
    picked.push([point, choice]);
    return choice;
  };

  // ---- What really happened, as the harness saw it ----------------------------------------
  const truth = new Map(ALL.map((t) => [t, { launches: [], asked: null, since: new Set(), from: null, dropped: false, fixes: 0, refused: new Map(), alone: 0, plans: 0, merged: false }]));
  let broken = null;
  let w = null;
  const breaks = (rule, detail, records = {}) => {
    if (broken) return;
    // `target`: only this kind of failure counts (old-faults.js, where the code has others too).
    if (target && !new RegExp(target).test(`${rule}: ${detail}`)) return;
    broken = { rule, detail, id: `${rule}: ${detail}`, records };
    say(`BROKEN ${broken.id}`);
    process.emit('SIGINT');
  };
  const git = (...a) => fast.outside(() => w.f.git(...a));
  const journal = () => readJournal(w.store).events;
  const statusOf = (t) => {
    try {
      return readTicketStatus(w.store, t)?.status ?? null;
    } catch {
      return null;
    }
  };
  // Your last word on the plan (or MIRAI's under your opt-in): { decision, hash }.
  const decided = (t) => {
    let last = null;
    for (const e of journal()) {
      if (e.type === 'approval' && e.kind === 'plan' && e.item === t) last = { decision: e.decision === 'rejected' ? 'rejected' : 'accepted', hash: e.content_hash, seq: e.seq };
      if (e.type === 'plan_auto_approved' && e.ticket === t) last = { decision: 'accepted', hash: e.approval_hash, seq: e.seq };
    }
    return last;
  };
  // main and the epic branch conflict: MIRAI says to merge them by hand, then to accept it.
  const epicStuck = () => journal().filter((e) => ['epic_blocked', 'epic_unblocked'].includes(e.type) && e.epic === EPIC).at(-1)?.type === 'epic_blocked';
  const planNow = (t) => {
    try {
      return fast.raw.readFileSync(planPath(w.store, t), 'utf8');
    } catch {
      return null;
    }
  };
  const record = (t) => {
    try {
      const { outcome, why, plan_sha256: plan, launch, branch, at, step, attempt, head, commit, fix_from: from } = JSON.parse(fast.raw.readFileSync(join(w.store.dir, 'tickets', t, 'build.json'), 'utf8'));
      const tip = git('log', '--format=%h %s', '-6', branch).split('\n');
      return { outcome, why, plan, launch, branch, at, step, attempt, head, commit, from: from?.commit ?? null, tip };
    } catch {
      return null;
    }
  };
  const attemptNow = (t) => statusOf(t)?.attempt ?? 1;
  // Your last word on a ticket (its seq), as src/run/again.js reads it.
  const yours = (t) => journal().filter((e) => (e.by === 'human' || e.type === 'session_retried') && (e.ticket === t || e.item === t)).at(-1)?.seq ?? 0;
  const records = (t) => ({ status: statusOf(t), decision: decided(t), build: record(t), launches: truth.get(t).launches.slice(-5) });
  const ticketOfBranch = (b) => ALL.find((t) => String(b).includes(`/${t}-`)) ?? null;
  const planHolds = (t, planSha) => {
    const d = decided(t);
    const text = planNow(t);
    if (!d) return 'no decision on its plan';
    if (d.decision === 'rejected') return 'its plan is rejected';
    if (text === null || approvalHash(text) !== d.hash) return 'its plan isn\'t the approved one';
    if (contentHash(Buffer.from(text)) !== planSha) return 'it was built from another plan';
    return null;
  };

  // Rule 3 and more: what goes to the host as finished, or into the epic.
  const goesOut = (t, head, what) => {
    const me = truth.get(t);
    const work = parseWork(w.hostFile(head, workFile(t)));
    if (me.dropped) return breaks('lands', `${what}: a dropped ticket`, records(t));
    if (!work) return breaks('lands', `${what}: none of its work in it`, records(t));
    if (work.state !== 'done') return breaks('lands', `${what}: unfinished work`, { ...records(t), work });
    if (work.tests !== 'pass') return breaks('lands', `${what}: work whose tests fail`, { ...records(t), work });
    const bad = planHolds(t, work.plan);
    if (bad) return breaks('lands', `${what}: ${bad}`, { ...records(t), work });
    if (/^<<<<<<<|^>>>>>>>/m.test(w.hostFile(head, 'src/shared.txt') ?? '')) return breaks('lands', `${what}: conflict markers`, records(t));
    const made = contentHash(Buffer.from(w.hostFile(head, workFile(t))));
    for (const kind of ['review', 'qa']) {
      const l = me.launches.filter((x) => x.kind === kind && x.verdict).at(-1);
      if (!l || l.verdict !== 'pass' || l.work !== made) return breaks('lands', `${what}: no ${kind} pass of this work`, { ...records(t), made });
    }
    return null;
  };

  // From here on a stop of a step is current only when that step has run again.
  const anew = (me, why) => Object.assign(me, { since: new Set(), sinceAt: me.launches.length, from: why });
  // The played world itself failed again (the host, a refused launch, a test gate) for the ticket a step is
  // working on: the only thing that makes the same stop a new one with no launch between, and only the stop
  // that failure makes (`codes`).
  let at = null;
  const planned = new Set();
  const worldFailed = (t, codes) => {
    const a = truth.get(t)?.asked;
    if (a) a.world = [...(a.world ?? []), ...codes];
  };
  const FAILS = {
    flaky: ['proofs-gate-failed'], 'flaky-once': ['proofs-gate-failed'], docker: ['docker-down'], refused: ['inputs-over-budget'], 'red-team-stale': ['redteam-stale'],
    hiccup: ['host-transient'], lost: ['host-transient'], failed: ['land-needs-you'], pending: ['land-needs-you', 'ci-pending'],
  };
  // Whether a review or a QA launched since then left its record: its stop is current even if the process
  // died before the step returned.
  const recorded = (t, step) => {
    const me = truth.get(t);
    const ids = new Set(me.launches.slice(me.sinceAt ?? 0).filter((l) => l.kind === step).map((l) => l.launchId));
    const dir = step === 'qa' ? join(w.store.dir, 'qa', t) : join(w.store.dir, 'tickets', t);
    try {
      return fast.raw.readdirSync(dir).filter((n) => (step === 'qa' ? /^r\d+\.json$/ : /^review-r\d+\.json$/).test(n)).some((n) => ids.has(JSON.parse(fast.raw.readFileSync(join(dir, n), 'utf8')).launch));
    } catch {
      return false;
    }
  };
  // Rule 6: MIRAI's own launches for one attempt with nothing of yours between (the spec's A.1): three
  // planner launches, two readings of each of two plans, the red half (3) and the build, two fix rounds (the
  // tickets are normal risk), a review after each hand-over and two QA answers for it, and once more for each
  // of the seven kinds. A
  // conflict's round is one fix, one review and two QA answers more. What the world cut (a usage limit, a
  // launch that never began) isn't a try.
  const TRIES = 3 + 4 + 3 + 1 + 2 + 3 + 6 + 7;
  const CONFLICT = 4;
  const NEW_PLANS = 2;
  const NEW_PLAN_FOR = new Set(['cap', 'no-progress', 'rebase-conflict']);
  const newPlans = (t) => journal().filter((x) => x.type === 'attempt_started' && x.ticket === t && MIRAIS_PLANS.has(x.cause)).length;

  // How often a step of this attempt failed for a passing cause since your last word, as src/run/again.js
  // counts it (`used`).
  const passed = (me, t, step, cause) => {
    const key = `${step} ${cause} ${attemptNow(t)} ${yours(t)}`;
    me.refused.set(key, (me.refused.get(key) ?? 0) + 1);
    return { step, cause, n: me.refused.get(key) };
  };

  const saw = (e) => {
    const me = e.ticket ? truth.get(e.ticket) : null;
    if (e.type === 'launch') {
      me.launches.push(e);
      me.told = false;
      me.alone += 1;
      if (e.kind === 'plan' && e.outcome === 'ok') Object.assign(me, { plans: me.plans + 1, fixes: 0 });
      say(`  launch ${e.kind} ${e.ticket}: ${e.choice}`);
      // Rule 1: something new happened. The step a passing problem stopped is being tried again.
      me.asked = null;
      if (STEP_OF[e.kind] === me.failed?.step) me.failed = null;
      me.needs = e.needs ? { by: e.kind, ticket: e.needs } : null;
      if (me.droppedBefore) breaks('decision', `${e.kind} launched for a dropped ticket`, records(e.ticket));
      const tries = `${attemptNow(e.ticket)} ${yours(e.ticket)}`;
      if (me.tries?.key !== tries) me.tries = { key: tries, n: 0, conflicts: 0 };
      if (!['usage-limit', 'fault'].includes(e.choice)) me.tries.n += 1;
      if (me.tries.n > TRIES + CONFLICT * me.tries.conflicts) breaks('endless', `${e.ticket === LONE ? 'a lone ticket' : 'a ticket'} had more launches in one attempt than A.1 allows, with nothing asked of you`, records(e.ticket));
      const plans = newPlans(e.ticket);
      if (plans > NEW_PLANS) breaks('endless', `${plans} new plans by MIRAI`, records(e.ticket));
      if ((e.kind === 'review' || e.kind === 'qa') && e.state !== undefined) {
        const last = me.launches.filter((x) => ['build', 'fix'].includes(x.kind) && x.outcome === 'ok').at(-1);
        if (e.state !== 'done') breaks('old-result', `${e.kind} of unfinished work`, records(e.ticket));
        else if (last?.state !== 'done') breaks('old-result', `${e.kind} after a ${last?.kind} that ended ${last?.choice}`, records(e.ticket));
        if (e.markers) breaks('old-result', `${e.kind} of conflict markers`, records(e.ticket));
      }
      return;
    }
    if (e.type === 'step') {
      me.now = e.step;
      at = e.ticket;
      return;
    }
    if (e.type === 'step-done') {
      say(`  ${e.step} ${e.ticket}: ${e.outcome}`);
      const cause = [e.outcome, e.cause].find((x) => PASSING.has(x));
      me.failed = cause ? passed(me, e.ticket, e.step, cause) : null;
      if (e.step === 'rebase' && e.outcome === 'attempted' && me.tries) me.tries.conflicts += 1;
      if (e.step === 'plan' && ['waiting', 'auto-approved'].includes(e.outcome)) anew(me, 'a new plan');
      else me.since.add(e.step);
      return;
    }
    if (e.type === 'step-refused') {
      say(`  ${e.step} ${e.ticket} refused: ${e.code}: ${e.why}`);
      if (e.code === 'harness-crash') return;
      me.since.add(e.step);
      if (run.twice && e.code === 'epic-branch-not-mirai') return breaks('known', 'F315: two merges of main by hand before the accept', { ...records(e.ticket), why: e.why });
      if (NOT_OURS.has(e.code)) breaks('not-ours', `${e.step} refused: ${e.code}`, { ...records(e.ticket), why: e.why });
      // As src/run/again.js counts: per step, cause and attempt, and from your last word on.
      me.failed = PASSING.has(e.code) ? passed(me, e.ticket, e.step, e.code) : null;
      if (e.code === null && e.why.includes(PLANNED_ERROR)) planned.add(e.ticket);
      else if (e.code === null) breaks('threw', `${e.step}: ${e.why.replace(/[0-9a-f]{7,}|SEQ-\d|t-\d+-\S+/g, '…').slice(0, 90)}`, records(e.ticket));
      return;
    }
    if (e.type === 'mr-opened') {
      const t = ticketOfBranch(e.branch);
      say(`  opened a change request for ${t ?? e.branch}`);
      if (t) goesOut(t, e.head, 'shipped');
      return;
    }
    if (e.type === 'merging') goesOut(ticketOfBranch(e.branch), e.head, 'landed');
    if (e.type === 'merged') {
      const t = ticketOfBranch(e.branch);
      say(`  merged ${t}`);
      if (t) truth.get(t).merged = true;
    }
  };

  // ---- You ---------------------------------------------------------------------------------
  const run = { startedAt: 0, extra: null, naps: 0, since: 0, waited: 0, preflights: 0 };
  // A command of yours; the process may die in the middle of it (crash at a named point).
  const you = async (argv, answers = [], { tty = true, about = null } = {}) => {
    const line = `mirai ${argv.join(' ')}${answers[0] === 'r' ? ' (rejected)' : ''}`;
    fast.advance(20_000);
    const n = nth('you');
    const dies = pick(`die:you:${n}`, Object.fromEntries(Array.from({ length: 16 }, (_, i) => [String(i + 1), 1])), null, 0.6);
    // A command in its own terminal is its own process: its death isn't the run's.
    let died = false;
    let at = null;
    const r = await fast.another(async () => {
      if (dies) fast.crashIn(Number(dies));
      const x = await command(w.io, argv, { answers, tty, extra: { hostOf: () => w.host } });
      [died, at] = [fast.isDead(), fast.diedAt()];
      fast.disarm();
      return x;
    });
    say(`you: ${line} → ${died ? `died (${at})` : r.code}${r.code && !died ? ` ${r.err.split('\n')[0].slice(0, 160)}` : ''}`);
    run.since = run.naps;
    const me = about ? truth.get(about) : null;
    if (me && r.code === EXIT.OK && !died) me.alone = 0;
    // The way on MIRAI names for a lock two crashes left behind.
    if (!died && /run: mirai doctor --fix|\(run: mirai doctor --fix\)|left behind by a crash/.test(r.err) && argv[0] !== 'doctor') {
      await you(['doctor', '--fix'], [], { tty });
      return await you(argv, answers, { tty, about });
    }
    return { ...r, died, ok: r.code === EXIT.OK && !died };
  };
  const retried = (t, how) => {
    const s = statusOf(t);
    truth.get(t).asked = { how, before: truth.get(t).stop ?? null, reason: s?.park_reason ?? null, seq: s?.seq ?? 0 };
    if (how !== 'approve') anew(truth.get(t), how);
  };
  const acts = {
    approve: async (t) => {
      const r = await you(['approve', t, '--plan'], ['a', t], { about: t });
      if (r.ok) retried(t, 'approve');
      return r;
    },
    reject: async (t) => {
      const r = await you(['approve', t, '--plan'], ['r', 'use the other table', t], { about: t });
      if (r.ok && decided(t)?.decision !== 'rejected') breaks('decision', 'a rejection wasn\'t kept', records(t));
      return r;
    },
    retry: async (t) => {
      truth.get(t).stop ??= stopOf(t);
      const r = await you(['unpark', t, '--retry', '--note', 'try it again'], [t], { about: t });
      if (r.ok) retried(t, 'retry');
      return r;
    },
    session: async (t) => {
      const r = await you(['retry', t], [], { tty: false, about: t });
      if (r.ok) retried(t, 'session');
      return r;
    },
    replan: (t) => you(['unpark', t, '--replan', '--note', 'plan it again'], [t], { about: t }),
    restart: async (t) => {
      const r = await you(['restart', t, '--note', 'from the start'], [t], { about: t });
      if (r.ok) retried(t, 'restart');
      return r;
    },
    drop: async (t) => {
      const r = await you(statusOf(t)?.state === 'blocked' ? ['unpark', t, '--drop', '--note', 'not needed'] : ['drop', t, '--note', 'not needed'], [t, 'y'], { about: t });
      if (r.ok) truth.get(t).dropped = true;
      return r;
    },
    // mirai stop from another terminal: the step ends, nothing after it starts (58j, T5).
    'stop-command': async () => {
      const r = await you(['stop']);
      if (!r.ok && !r.died) breaks('dead-end', 'a run that mirai stop doesn\'t stop', { said: r.err.slice(0, 400) });
      return r;
    },
    'main-moves': async () => {
      w.moveMain({ n: nth('main') });
      say('someone pushes to main');
      return { ok: true };
    },
    // A commit of yours on main while the run works, pushed: your own clone has it at once (F301).
    'main-commit': async () => {
      w.moveMain({ n: nth('main') });
      git('fetch', '-q', '--update-head-ok', w.bare, '+refs/heads/main:refs/heads/main', '+refs/heads/main:refs/remotes/origin/main');
      say('you: a commit on main, pushed');
      return { ok: true };
    },
    'main-conflicts': async () => {
      w.moveMain({ n: nth('main'), conflict: true });
      say('someone pushes to main, in the file the tickets share');
      return { ok: true };
    },
  };

  // A step cut short leaves its files in your checkout, and the run says so: throw them away with
  // MIRAI's own command, or by hand where it says "commit or stash".
  const tidy = async () => {
    if (!git('status', '--porcelain', '-uall')) return false;
    const t = ALL.find((x) => git('symbolic-ref', '--short', 'HEAD').includes(`/${x}-`)) ?? null;
    if (t) {
      const r = await you(['discard', t], [t, t]);
      if (r.ok && !git('status', '--porcelain', '-uall')) return true;
    }
    say('you: git reset --hard, git clean');
    git('reset', '-q', '--hard');
    git('clean', '-qfd');
    return true;
  };

  // The next step MIRAI itself reads for a ticket.
  const next = (t) => {
    try {
      const trust = snapshot({ ...w.io, forPush: true });
      return nextStep({ store: w.store, ticket: t, trust, config: trustedConfig(trust), keys: branchKeys(w.store.checkout, w.store.branch, w.store.gitEnv) });
    } catch (err) {
      return { threw: err.code ?? err.message };
    }
  };
  const seqNow = () => Number(fast.raw.readFileSync(join(w.store.dir, 'seq'), 'utf8'));
  const facts = (t) => ticketFacts(journal(), t);
  const finished = (t) => {
    const s = statusOf(t)?.state;
    if (s === 'dropped' || s === 'done') return true;
    if (t === LONE) return next(t).done !== undefined || next(t).merged !== undefined;
    const f = facts(t);
    return f.mr === 'merged' && !(statusOf(t)?.seq > (f.mergeSeq ?? 0));
  };
  // Whether a ticket still waits for another one to land first.
  const behind = (t) => (AFTER[t] ?? []).some((d) => !facts(d).mergedInto);

  const needsOf = (t) => {
    try {
      return JSON.parse(fast.raw.readFileSync(join(w.store.dir, 'tickets', t, 'needs.json'), 'utf8')).needs;
    } catch {
      return null;
    }
  };
  // What stopped a ticket: the code MIRAI gave it.
  const stopOf = (t) => {
    const s = statusOf(t);
    if (s?.state !== 'blocked') return null;
    let line = null;
    for (const f of fast.raw.readdirSync(join(w.store.dir, 'runs'))) {
      for (const l of readRunLog(w.store, f.replace(/\.jsonl$/, '')).lines) if (l.event === 'queue_park' && l.ticket === t && l.seq > (line?.seq ?? 0)) line = l;
    }
    // Which ticket it waits for is part of that reason: another one is another stop.
    const needs = s.park_reason === 'after-missing' ? needsOf(t) : null;
    return line && line.seq > s.seq ? { code: line.code, reason: s.park_reason, needs, seq: s.seq } : { needs, code: /(?:^|\. )([a-z][a-z0-9]*(?:-[a-z0-9]+)+): /.exec(s.note ?? '')?.[1] ?? s.park_reason, reason: s.park_reason, seq: s.seq };
  };

  // After every step and every action: what must hold whatever happened.
  const check = (where) => {
    if (broken || fast.isDead()) return;
    let events;
    try {
      events = journal();
    } catch (err) {
      if (fast.isDead()) return undefined; // the planned crash came in this very read
      return breaks('unreadable', `the journal after ${where}: ${err.code ?? err.message}`);
    }
    for (const t of ALL) {
      const me = truth.get(t);
      let s;
      try {
        s = readTicketStatus(w.store, t, { events })?.status ?? null;
      } catch (err) {
        // Two crashes in a row, the second while a dead lock was being broken: the next command says
        // mirai doctor --fix, and you run it (below).
        if (err.code === 'stale-breaker') return null;
        if (fast.isDead()) return undefined; // the planned crash came in this very read
        return breaks('unreadable', `a ticket's status: ${err.code ?? err.message}`, { ticket: t, why: err.message });
      }
      if (me.dropped && s?.state !== 'dropped') return breaks('decision', 'a dropped ticket came back', records(t));
      if (s && s.state !== 'blocked' && me.wasFor === 'after-missing') anew(me, 'its wake');
      me.wasFor = s?.state === 'blocked' ? s.park_reason : null;
      if (s?.state === 'blocked' && s.seq > (me.parkSeen ?? 0)) {
        me.parkSeen = s.seq;
        const stop = stopOf(t);
        me.stop = stop;
        say(`  ${t} is parked: ${stop.reason} (${stop.code})`);
        // An error parks its ticket and the run goes on (F351): one no sequence planned is MIRAI's.
        if (stop.code === 'unexpected-error' && !planned.delete(t)) return breaks('threw', `parked: ${/an unexpected error[^;]*/.exec(statusOf(t).note ?? '')?.[0]}`, records(t));
        judge(t, stop);
      }
    }
    return null;
  };
  // Rules 1, 2 and 6 on a stop.
  const judge = (t, stop) => {
    const me = truth.get(t);
    const code = String(stop.code ?? stop.reason);
    if (run.twice && code === 'epic-branch-not-mirai') return breaks('known', 'F315: two merges of main by hand before the accept', records(t));
    if (NOT_OURS.has(code)) return breaks('not-ours', `parked as ${code}`, records(t));
    // A park whose line the crash cut says only that it is yours (stopOf reads the note first), and a plan
    // that waits is no stop of a step.
    if (['needs-you', 'plan-waits'].includes(code)) return null;
    const asked = me.asked;
    const m = STEP_CODE.exec(code);
    // F310: an agent said which ticket it needs, and the stop doesn't.
    if (me.needs && TICKETS.includes(t) && /^(build|fix)-blocked$/.test(code)) return breaks('lost', `the ticket a ${me.needs.by} said it needs: parked as ${code}`, records(t));
    // F286: "again" is only true of a launch after the wake.
    const step = code === 'needs-again' ? 'build' : m?.[1] === 'recheck' ? 'build' : m?.[1];
    // A conflict's one attempt can fail at any step of it.
    const ran = (x) => me.since.has(x) || (['review', 'qa'].includes(x) && recorded(t, x));
    const by = code === 'rebase-conflict' ? ['rebase', 'fix', 'review', 'qa', 'proofs'] : [step];
    if (step && me.from && !by.some(ran) && !(step === 'build' && me.since.has('fix')) && !(code === 'needs-again' && me.since.has('plan'))) return breaks('old-result', `after ${me.from}: ${code}, with no ${step}`, records(t));
    if (asked) {
      me.asked = null;
      if (asked.before && asked.before.code === code && (asked.before.needs ?? null) === (stop.needs ?? null) && !asked.world?.includes(code)) return breaks('same-stop', `after ${asked.how}: ${code}, with no launch`, records(t));
    }
    // F301, F291, T1: it passes by itself, and you are asked before MIRAI tried once more (whatever the park
    // is called).
    if (me.failed?.n === 1 && statusOf(t)?.state !== 'dropped') return breaks('passing', `${me.failed.cause} parked the ticket at once`, records(t));
    // F306: out of rounds without one round on this plan.
    if (stop.reason === 'cap' && me.fixes === 0) return breaks('no-tries', 'a new plan had no fix round', records(t));
    return null;
  };

  const hasBranch = (t) => git('for-each-ref', '--format=%(refname:short)', 'refs/heads/feature/').split('\n').some((b) => b.startsWith(`feature/${t}-`) && !/-attempt-\d+$/.test(b));
  // Rule 4: nothing is left that MIRAI could do, and each ticket left says what it waits for.
  const quiet = (where) => {
    if (broken) return;
    const stuck = epicStuck();
    for (const t of ALL) {
      if (finished(t) || (t === LONE && !names.includes(LONE))) continue;
      const s = statusOf(t);
      if (!s) continue;
      // While main and the epic conflict, a ticket of the epic with no branch yet waits for you to merge them.
      if (stuck && TICKETS.includes(t) && !hasBranch(t)) continue;
      // It stopped for you, and you were told.
      if (truth.get(t).told) continue;
      if (s.state === 'ready-for-dev') {
        if (behind(t)) continue;
        const held = TICKETS.includes(t) && TICKETS.some((x) => x !== t && !finished(x) && ['in-progress', 'in-review'].includes(statusOf(x)?.state) && next(x).stop?.kind !== 'gate-plan');
        breaks(held ? 'blocked-by-another' : 'forgotten', `${where}: ${held ? 'a ticket that could start is held by a stopped one' : 'a ready ticket isn\'t started'}`, { ticket: t, all: Object.fromEntries(ALL.map((x) => [x, [statusOf(x)?.state, statusOf(x)?.park_reason, next(x).stop?.code ?? next(x).step]])) });
        return;
      }
      const n = next(t);
      if (n.threw) return void breaks('no-next-step', `${where}: ${n.threw}`, records(t));
      if (n.step) return void breaks('forgotten', `${where}: ${s.state}, its next step is ${n.step}, and nothing runs it`, { ticket: t, ...records(t) });
      if (n.stop?.code === 'after-missing') {
        const needs = JSON.parse(fast.raw.readFileSync(join(w.store.dir, 'tickets', t, 'needs.json'), 'utf8')).needs;
        if (facts(needs).mr === 'merged') return void breaks('forgotten', `${where}: it waits for a ticket that has landed`, records(t));
      }
      if (!n.stop?.next) return void breaks('no-next-step', `${where}: a stop that names no way on (${n.stop?.code})`, records(t));
    }
  };

  // What you do about each ticket that waits for you. Returns whether you did anything.
  const settle = async (where) => {
    let did = false;
    if (epicStuck()) {
      const merged = w.mergeMain(`epic/${EPIC}`);
      if (merged) say(`you: main merged into epic/${EPIC} by hand, and pushed`);
      // F315: main moved on after your first merge, whose accept had died, and you merged it again.
      if (merged === 'again') run.twice = true;
      const r = await you(['epic', 'sync', EPIC, '--accept'], [EPIC]);
      if (r.died) return true;
      if (!r.ok) breaks('dead-end', 'an epic blocked by main that your merge doesn\'t free', { said: r.err.slice(0, 400) });
      did = true;
    }
    for (const t of ALL) {
      if (broken) return did;
      if (finished(t)) continue;
      const s = statusOf(t);
      // Not readable now (two crashes in a row): the next command says what to do.
      if (!s) continue;
      // Its `after` will never land: so neither will it.
      if ((AFTER[t] ?? []).some((d) => truth.get(d).dropped)) {
        await acts.drop(t);
        did = true;
        continue;
      }
      const n = s.state === 'blocked' ? { stop: { kind: 'parked' } } : next(t);
      if (n.threw || !n.stop) continue;
      const k = nth(`stop:${t}`);
      if (n.stop.kind === 'parked') {
        if (s.park_reason === 'after-missing') {
          const needs = JSON.parse(fast.raw.readFileSync(join(w.store.dir, 'tickets', t, 'needs.json'), 'utf8')).needs;
          const dead = ['dropped', 'blocked'].includes(statusOf(needs)?.state);
          if (!dead && pick(`park:${t}:${k}`, { retry: 3, restart: 1 }, 'leave') === 'leave') continue;
        }
        const how = pick(`park:${t}:${k}`, AT_PARK, 'retry', 2.5);
        if (how === 'later') continue;
        let r = await acts[how](t);
        did = true;
        if (r.died || broken) continue;
        // The way on MIRAI names, then the others: one of them has to be taken.
        for (const other of ['retry', 'session', 'restart', 'replan']) {
          if (r.ok || other === how) continue;
          r = await acts[other](t);
          if (r.died) break;
        }
        if (!r.ok && !r.died) breaks('dead-end', `a park (${s.park_reason}) that no retry, restart or new plan moves on`, records(t));
      } else if (n.stop.kind === 'gate-plan') {
        // F292: the plan you sent back, asked again. (Not by a run that refused to start: it read nothing.)
        const d = decided(t);
        if (d?.decision === 'rejected' && d.seq < run.startedAt && !/ is still (running|waiting|paused)|doctor found a red item/.test(run.said ?? '') && approvalHash(planNow(t) ?? '') === d.hash) {
          breaks('old-result', 'a plan you rejected waits for your approval', records(t));
          if (broken) return did;
        }
        const how = pick(`plan:${t}:${k}`, AT_PLAN, 'approve', 2);
        if (how === 'later') continue;
        let r = await acts[how](t);
        did = true;
        // A crash before the park of a plan that failed its lint, or its check twice: it waits, and MIRAI
        // says to reject it.
        if (!r.ok && !r.died && /answer r to reject it/.test(r.err)) r = await acts.reject(t);
        if (!r.ok && !r.died && how === 'approve') breaks('dead-end', 'a waiting plan that can\'t be approved', { ...records(t), said: r.err.slice(0, 400) });
      } else if (n.stop.code === 'plan-not-approved') {
        await acts.approve(t);
        did = true;
      } else if (n.stop.kind === 'needs-you' && where !== 'wait') {
        // A ticket that stopped for you without a park (a lone one): from a clean branch again.
        const r = await acts.restart(t);
        did = true;
        if (!r.ok && !r.died) breaks('dead-end', `a stop (${n.stop.code}) that mirai restart doesn't move on`, { ...records(t), said: r.err.slice(0, 300) });
      }
      check(`your answer on ${t}`);
    }
    const n = nth(where);
    const t = ALL[Math.floor(chance(seed, `who:${where}:${n}`) * ALL.length)];
    const extra = pick(`nudge:${where}:${n}:${t}`, NUDGE, null);
    if (extra && !finished(t)) {
      await acts[extra](t);
      did = true;
      check('your own idea');
    }
    return did;
  };

  // ---- The run -----------------------------------------------------------------------------
  const flakyAt = new Map();
  const asked = async ({ kind, ticket }) => {
    // A drop while the agent works is yours to make; one before it started must have stopped it.
    if (ticket) truth.get(ticket).droppedBefore = truth.get(ticket).dropped;
    if (kind === 'gate') {
      const since = `${attemptNow(ticket)} ${yours(ticket)}`;
      const still = flakyAt.get(ticket) === since;
      flakyAt.delete(ticket);
      const said = still ? 'flaky' : pick(`gate:${ticket}:${nth(`gate:${ticket}`)}`, GATE, 'ok', 1.5);
      if (said === 'flaky' && !still) flakyAt.set(ticket, since);
      if (said !== 'ok') worldFailed(ticket, FAILS[said]);
      return { choice: said };
    }
    const n = nth(`${kind}:${ticket}`);
    const point = `${kind}:${ticket}:${n}`;
    if (Object.values(counts).length && [...truth.values()].reduce((s, x) => s + x.launches.length, 0) >= maxLaunches) calm = true;
    check(`${kind} of ${ticket}`);
    const plan = planNow(ticket);
    if (!['plan', 'check'].includes(kind) && !broken) {
      const bad = plan === null ? 'no plan' : planHolds(ticket, contentHash(Buffer.from(plan)));
      if (bad) breaks('decision', `${kind} launched while ${bad}`, records(ticket));
    }
    // Counted when it starts, as MIRAI counts it: one cut by a crash is a round too.
    if (kind === 'fix') truth.get(ticket).fixes += 1;
    const choice = pick(`launch:${point}`, OUTCOMES[kind], 'ok', 1.6);
    if (choice === 'refused-unknown') worldFailed(ticket, [`odd-${kind}`]);
    else if (choice === 'throws') worldFailed(ticket, ['unexpected-error']);
    else if (['refused', 'red-team-stale'].includes(choice)) worldFailed(ticket, FAILS[choice]);
    const other = ALL[Math.floor(chance(seed, `other:${point}`) * ALL.length)];
    const during = pick(`during:${point}`, DURING, null, 0.8);
    if (during) {
      if (during === 'stop') {
        say('you: Ctrl-C');
        process.emit('SIGINT');
      } else if (during === 'die') fast.crashIn(1);
      else if (during === 'approve-other') {
        const t = ALL.find((x) => x !== ticket && statusOf(x)?.state === 'in-progress' && next(x).stop?.kind === 'gate-plan');
        if (t) await acts.approve(t);
      } else if (during === 'reject-other') {
        if (other !== ticket && statusOf(other)?.state === 'in-progress') await acts.reject(other);
      } else await acts[during](ticket);
    }
    const dies = pick(`die:${point}`, Object.fromEntries(Array.from({ length: 30 }, (_, i) => [String(i + 1), 1])), null, 0.5);
    if (dies) fast.crashIn(Number(dies));
    const needs = TICKETS.filter((t) => t !== ticket && !(AFTER[t] ?? []).includes(ticket) && !(AFTER[ticket] ?? []).includes(t));
    return { choice, shared: chance(seed, `shared:${ticket}`) < 0.5, needs: ticket === LONE ? 'SEQ-2' : needs[Math.floor(chance(seed, `needs:${point}`) * needs.length)] };
  };
  asked.host = (what) => {
    const said = pick(`host:${what}:${nth(`host:${what}`)}`, HOST[what], 'ok', 0.7);
    if (said !== 'ok') worldFailed(at, FAILS[said]);
    return said;
  };
  const sleep = async (ms) => {
    fast.advance(ms);
    run.naps += 1;
    await new Promise((r) => setImmediate(r));
    if (fast.isDead()) throw new fast.Crash();
    if (broken) return;
    if (run.naps > 4000) breaks('endless', 'a wait that never ends');
    let state = null;
    try {
      state = readRunState(w.store)?.state;
    } catch {
      return;
    }
    if (state !== 'waiting') return;
    run.waited += 1;
    // You look a minute after it started to wait, and again while there is something to do.
    if (run.naps - run.since < 3) return;
    check('a wait');
    quiet('while it waits');
    if (broken) return;
    const did = await settle('wait');
    run.since = run.naps;
    if (!did) {
      say('you: Ctrl-C (nothing to do for you now)');
      process.emit('SIGINT');
    }
  };

  const names = [];
  const first = pick('start', { epic: 1, lone: 1, supervised: 2, 'lone-first': 1 }, 'both', 4);
  w = await world({ asked, saw });
  fast.setClock(Date.parse('2026-12-24T08:00:00Z'));
  names.push(...(first === 'epic' ? [EPIC] : first === 'lone' ? [LONE] : first === 'lone-first' ? [LONE, EPIC] : [EPIC, LONE]));
  const flags = first === 'supervised' ? ['--supervised'] : [];
  const extra = () => ({
    runSteps: w.steps, hostOf: () => w.host, claude: w.claude, redTeamStatus: async () => ({ state: 'green', blocker_seen: null, changed: [] }), doctorNight: async () => ({ outcome: 'go', notes: [] }),
    preflight: async () => {
      check('a pick');
      const n = nth('preflight');
      if (pick(`docker:${n}`, { down: 1 }, null, 0.3)) throw Object.assign(new Error('doctor found a red item: Docker'), { exitCode: 4, items: [{ id: 'docker-disk', title: 'Docker', state: 'red', night: true, detail: 'Docker didn\'t answer in 30 s' }] });
    },
    usage: () => ({ go: true }), notify: (e) => {
      if (e.event === 'waits' && truth.has(e.ticket)) truth.get(e.ticket).told = true;
    }, caffeinate: () => ({ stop() {}, note: null }), power: () => ({ source: 'ac', percent: 100 }), wake: () => null, recheck: async () => ({ ok: true, line: 'Docker answers' }), sleep, reportTeam: null,
  });
  let how = 'run';
  let stuck = 0;
  let r = null;
  let round = 0;
  for (; round < rounds && !broken; round++) {
    if (round >= rounds - 18) calm = true;
    if ((names.includes(EPIC) ? ALL : [LONE]).every((t) => finished(t) || (t === LONE && !names.includes(LONE)))) break;
    const argv = how === 'resume' ? ['resume'] : ['run', ...names, ...flags];
    fast.advance(60_000);
    run.naps = 0;
    run.since = 0;
    const before = [...truth.values()].reduce((s, x) => s + x.launches.length, 0);
    say(`you: mirai ${argv.join(' ')}`);
    const startedAt = seqNow();
    run.startedAt = startedAt;
    r = await command(w.io, argv, { extra: extra() });
    run.said = r.err;
    const died = fast.isDead();
    const at = fast.diedAt();
    fast.disarm();
    if (died) {
      say(`the process died (${at})`);
      fast.revive();
    }
    if (broken) break;
    const after = [...truth.values()].reduce((s, x) => s + x.launches.length, 0);
    const state = (() => {
      try {
        return readRunState(w.store);
      } catch (err) {
        breaks('unreadable', `the run state: ${err.code ?? err.message}`);
        return null;
      }
    })();
    const line = r.err.split('\n').filter((l) => l.startsWith('mirai:')).at(-1) ?? '';
    say(`the run ended: ${died ? 'died' : r.code}${line ? ` ${line.slice(0, 200)}` : ''}${/stopped: (.*)/.exec(r.out)?.[1] ? ` (${/stopped: (.*)/.exec(r.out)[1].slice(0, 160)})` : ''}`);
    if (!died) check('a run');
    if (broken) break;
    const end = (() => {
      try {
        return readRunLog(w.store, state?.run_id).lines.filter((l) => l.event === 'run_finished' && l.seq > startedAt).at(-1) ?? null;
      } catch {
        return null;
      }
    })();
    // F313: a run that began and ended says so, whatever stopped it.
    if (!died && !end) {
      // Begun: started or resumed. The end a new command writes for a dead run before it is itself refused isn't one.
      const began = (() => {
        try {
          return readRunLog(w.store, state?.run_id).lines.some((l) => (l.event === 'run_started' || (l.event === 'run_state' && l.to === 'running')) && l.seq > startedAt);
        } catch {
          return false;
        }
      })();
      if (began) breaks('forgotten', 'a run ended without its run_finished line', { state, said: r.err.slice(-400) });
    }
    // T4: a new plan by MIRAI answers these parks, while one of its two is left. (Right after a crash nobody
    // has been asked yet: the resume takes it.)
    if (!died && end && git('status', '--porcelain') === '') {
      const t = ALL.find((x) => statusOf(x)?.state === 'blocked' && NEW_PLAN_FOR.has(statusOf(x).park_reason) && newPlans(x) < NEW_PLANS);
      if (t) breaks('asked-early', `${statusOf(t).park_reason}, with ${newPlans(t)} of ${NEW_PLANS} new plans used`, records(t));
    }
    // A planned error (its ticket parked, or the only one of the run) isn't MIRAI's; the same twice pauses the run.
    const meant = end?.stop_reason === 'paused-out' || (names.length === 1 && planned.has(names[0]));
    if (end?.stop_reason === 'error' || (end?.stop_code === 'unexpected-error' && !meant)) breaks('threw', `the run: ${end.error_code ?? 'an error without a code'} at ${end.error_where ?? '?'}`, { said: /an unexpected error.*/.exec(r.err)?.[0]?.slice(0, 400) });
    if (!died && r.code !== EXIT.INTERRUPTED && end && ['nothing-ready', undefined].includes(end.stop_reason) && state?.state === 'finished' && names.includes(EPIC)) quiet('when the run ended');
    if (!died && end?.stop_reason === 'nothing-ready' && epicStuck() && r.code === EXIT.OK) breaks('forgotten', 'the epic waits for your merge, and the run ended as if nothing did', { said: r.out.slice(-600) });
    if (!died && end && names.length === 1 && end.stop_code) {
      const t = names[0];
      if (t === LONE) {
        judge(t, { code: end.stop_code, reason: statusOf(t)?.park_reason ?? null });
        truth.get(t).stop = { code: end.stop_code };
      }
    }
    if (broken) break;
    if (/left behind by a crash/.test(r.err)) await you(['doctor', '--fix']);
    const did = (await tidy()) || (await settle('between'));
    // The way on MIRAI gives; then the other one. One of them has to start.
    // A run that ends because it waits for you did start; and a machine that isn't ready (Docker) is said,
    // with its fix: neither is a dead end.
    const started = after > before || died || did || r.code === EXIT.NEEDS_HUMAN || /\[run\]|doctor found a red item/.test(r.err);
    stuck = started ? 0 : stuck + 1;
    if (stuck >= 4) breaks('dead-end', `neither mirai run nor mirai resume starts: ${line.replace(/r-\d{8}-\d{6}-[0-9a-f]{4}/g, '<run>').replace(/pid \d+/g, 'pid').slice(7, 150)}`, { state, said: r.err.slice(-600) });
    const now = readRunState(w.store);
    const plainly = now?.state === 'stopped' || died ? 'resume' : 'run';
    how = stuck % 2 ? (how === 'run' ? 'resume' : 'run') : pick(`again:${round}`, { run: 1, resume: 1 }, plainly, 2);
  }
  if (!broken && !(names.includes(EPIC) ? ALL : [LONE]).every((t) => finished(t) || (t === LONE && !names.includes(LONE)))) {
    breaks('never-ends', `after ${rounds} rounds, the last with everyone helpful`, { ...Object.fromEntries(ALL.filter((x) => !finished(x)).map((x) => [x, records(x)])), all: Object.fromEntries(ALL.map((x) => [x, [statusOf(x)?.state, statusOf(x)?.park_reason, truth.get(x).stop?.code, next(x).stop?.code ?? next(x).step]])) });
  }
  process.removeAllListeners('SIGINT');
  return { seed, heat, broken, picked, trace, launches: [...truth.values()].reduce((s, x) => s + x.launches.length, 0), rounds: round };
}
