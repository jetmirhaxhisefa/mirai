// run.mjs <work> [--attach]
//   After start.mjs: types `/mirai run <EPIC>` once, then watches. It may only sign or refuse a
//   high-risk plan it has read (one refusal per ticket), and answer a question that reached the owner
//   from the sheet. Everything else is written down and left alone: the ticket then doesn't land.
//   --attach: a harness started again on a run that goes on. It types nothing.
// It ends by itself: the run ended, the stop file (<work>/log/proof.stop), 30 minutes without
// progress, or the time limit. It never sends a signal; a run that goes on is left to MIRAI.
// Results: <work>/results/run.json, run-lines.txt, actions.jsonl. Then: count.mjs.
import { spawnSync } from 'node:child_process';
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { HERE, LIMITS, RUN_BRIEF, WT, mode, needed, openHome, ownerHashes } from './config.mjs';
import { runningRequests } from '../rehearsal-r7/lib.mjs';
import { answer, readPlan, sheet } from './standin.mjs';
import { RUN_TOOLS, session, sleep, structured, terminal } from './proc.mjs';
import { busy, machine, record } from './machine.mjs';
import { clearStop, onlyQuestion, readWorld, requestState, runningRequest, stopAsked } from './world.mjs';

const MIN = 60_000;
const MIRAI_PARTS = ['bin', 'src', 'registry', 'package.json'];
const git = (a) => spawnSync('/usr/bin/git', a, { cwd: WT, encoding: 'utf8' }).stdout.trim();
// One look (pure): from what MIRAI's store shows to what the owner may do now. `st`: the loop's memory.
export function look(w, st, { now = Date.now(), total }) {
  const s = { ...st, seen: { ...(st.seen ?? {}) }, refusals: { ...(st.refusals ?? {}) } };
  const actions = [];
  const once = (key, a) => { if (!s.seen[key]) { s.seen[key] = true; actions.push(a); } };
  for (const p of w.plans) {
    const key = `${p.ticket}:${p.id}`;
    if (p.risk === 'high') once(key, { kind: 'read-plan', ticket: p.ticket });
    else if (p.questions.length && onlyQuestion(p.reasons)) once(key, { kind: 'answer-plan', ticket: p.ticket });
    else once(key, { kind: 'left', ticket: p.ticket, why: `a normal-risk plan waits: ${p.reasons.join('; ') || 'MIRAI gives no reason'}` });
  }
  for (const p of w.parks) {
    const key = `${p.ticket}:park:${p.seq}`;
    if (p.reason === 'product-question') once(key, { kind: 'answer-park', ticket: p.ticket });
    else once(key, { kind: 'left', ticket: p.ticket, why: `parked: ${p.reason}` });
  }
  if (w.progress !== s.progress) { s.progress = w.progress; s.movedAt = now; }
  s.startedAt ??= now;
  s.movedAt ??= now;
  const quiet = now - s.movedAt;
  let end = null;
  if (w.request && ['done', 'lost'].includes(w.request.state)) end = `MIRAI's run ended: ${w.request.outcome ?? w.request.state}`;
  else if (now - s.startedAt > LIMITS.runHours * 60 * MIN) end = `the watch's limit of ${LIMITS.runHours} hours`;
  else if (quiet > (w.selfPause ? LIMITS.pauseHours * 60 : LIMITS.stallMinutes) * MIN) end = `no progress for ${Math.round(quiet / MIN)} minutes (the run is ${w.runState ?? 'not there'})`;
  if (!end && w.share > LIMITS.weekShare) end = `it has used ${Math.round(w.share)}% of the week (the limit is ${LIMITS.weekShare}%)`;
  const stuck = new Set([...w.parks.map((p) => p.ticket), ...w.plans.filter((p) => p.risk !== 'high' && !onlyQuestion(p.reasons)).map((p) => p.ticket)]);
  // A.5: three tickets that can't land without a manual step end the proof. The run is left to the owner.
  if (!end && mode().endWhenLost && stuck.size > total - needed(total)) end = `the bar can't be met without a manual step: ${[...stuck].join(', ')}`;
  return { actions: end ? actions.filter((a) => a.kind === 'left') : actions, st: s, end };
}

const signFlags = (ok, note = '') => [['--rule', `approved / rejected\\? \\[a/r\\] ?$=>${ok ? 'a' : 'r'}`], ['--rule', `reason \\(optional, one line\\): ?$=>${ok ? '' : note}`], ['--rule', 'type (\\S+) to confirm: ?$=>\\1']];

// What one action does, its effects injected. Returns the record kept in run.json.
export async function act(a, { plan, park, ticket, st, launch, term }) {
  const rec = { ...a, at: new Date().toISOString() };
  if (a.kind === 'left') return rec;
  if (a.kind === 'read-plan') {
    const r = await readPlan({ ticket, plan: plan.text }, { launch });
    const asked = plan.questions.length ? await answer(`The plan asks the owner, and names its own proposal:\n${plan.questions.join('\n')}`, { launch }) : null;
    if (r.refused || asked?.refused) return { ...rec, left: `not signed: the reader's answer was refused (${r.refused ?? asked.refused})` };
    if (r.decision === 'reject' && st.refusals[a.ticket]) return { ...rec, left: 'not signed: refused once already, a second refusal would be a manual step', read: r.read };
    if (r.decision === 'reject') st.refusals[a.ticket] = 1;
    const out = await term(['approve', a.ticket, '--plan'], signFlags(r.decision === 'approve', r.note), 'high-risk-plan');
    return { ...rec, decision: r.decision, note: r.note, read: r.read, question: asked ? { asked: plan.questions, used: asked.used, uncovered: asked.uncovered } : null, code: out.code };
  }
  // A question: the owner's own words go back. The plan is refused with them only when the sheet covers
  // the question; what it doesn't cover is MIRAI's to decide, so the plan goes on as proposed.
  const asked = a.kind === 'answer-plan' ? plan.questions.join('\n') : park.note;
  const r = await answer(asked, { launch });
  if (r.refused || r.kind !== 'question') return { ...rec, left: `not answered: ${r.refused ?? r.kind}` };
  const covered = r.used.length > 0;
  const words = r.reply.replace(/\s+/g, ' ').replace(/\\/g, '/').slice(0, 480);
  if (a.kind === 'answer-plan' && covered && st.refusals[a.ticket]) return { ...rec, left: 'the same plan asks again after an answer' };
  if (a.kind === 'answer-plan' && covered) st.refusals[a.ticket] = 1;
  const out = a.kind === 'answer-plan'
    ? await term(['approve', a.ticket, '--plan'], signFlags(!covered, words), 'question')
    : await term(['unpark', a.ticket, '--retry', '--note', words], [['--rule', 'type (\\S+) to confirm: ?$=>\\1']], 'question');
  return { ...rec, asked, used: r.used, uncovered: r.uncovered, reply: words, code: out.code };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const attach = args.includes('--attach');
  const { work } = openHome(args);
  const freeze = JSON.parse(readFileSync(join(work, 'results', 'freeze.json'), 'utf8'));
  ownerHashes();
  const ready = existsSync(join(work, 'results', 'start.json')) ? JSON.parse(readFileSync(join(work, 'results', 'start.json'), 'utf8')) : null;
  if (!attach && !ready?.ok) throw new Error(`not ready for the run: node ${join(HERE, 'start.mjs')} ${work}`);
  // A commit that touches only the harness or its notes doesn't change the MIRAI the home was made with.
  if (git(['diff', '--name-only', freeze.mirai, '--', ...MIRAI_PARTS]) || git(['status', '--porcelain', '--', ...MIRAI_PARTS])) throw new Error(`MIRAI isn't the frozen one (${freeze.mirai})`);
  const path = join(work, 'results', 'run.json');
  const res = existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : { typed: null, request: null, attached: [], actions: [], st: {}, ended: null };
  if (res.typed && !attach) throw new Error('the run was typed once already: --attach');
  if (!res.typed && attach) throw new Error('there is no run to attach to');
  // Nothing else heavy on this Mac from the last approval to the end. An attached harness only writes it down.
  const now = machine(work);
  record(work, now);
  if (!attach && busy(now).length) throw new Error(`not started: ${busy(now).join('; ')}`);
  clearStop(work);
  const save = () => writeFileSync(path, `${JSON.stringify(res, null, 2)}\n`);
  const launch = (p, s) => structured(work, p, s, { minutes: LIMITS.standinMinutes });
  const term = (argv, flags, why) => terminal(work, argv, { flags, why, minutes: LIMITS.terminalMinutes });
  if (attach) {
    res.attached.push({ at: new Date().toISOString(), after: res.ended });
    res.ended = null;
    // The clocks start again with the new harness, not at the last one's last move.
    res.st = { ...res.st, startedAt: Date.now(), movedAt: Date.now() };
    res.request = (await runningRequest(work)) ?? res.request;
  } else {
    await session(work, RUN_BRIEF, { idFile: 'session-run', tools: RUN_TOOLS, minutes: LIMITS.turnMinutes });
    res.typed = { command: `/mirai run ${freeze.epic}`, at: new Date().toISOString() };
    save(); // before it is typed: a harness that dies here never types it twice
    const r = await session(work, res.typed.command, { idFile: 'session-run', tools: RUN_TOOLS, minutes: LIMITS.turnMinutes, typed: true });
    res.reply = r.reply.slice(0, 4000);
    res.request = runningRequests(r.events)[0] ?? (await runningRequest(work));
  }
  save();
  if (!res.request) { res.ended = 'the command started no run'; save(); throw new Error(`${res.ended}: ${res.reply ?? ''}`); }
  const kept = new Set();
  let failed = 0;
  let measured = 0;
  while (!res.ended) {
    if (stopAsked(work)) { res.ended = stopAsked(work); break; }
    if (Date.now() - measured >= MIN) { measured = Date.now(); record(work, machine(work)); }
    try {
      for (const l of (await requestState(work, res.request))?.lines ?? []) if (!kept.has(l)) { kept.add(l); appendFileSync(join(work, 'results', 'run-lines.txt'), `${new Date().toISOString()} ${l}\n`); }
      const w = await readWorld(work, freeze, res.request);
      const r = look(w, res.st, { total: freeze.tickets.length });
      res.st = r.st;
      res.landed = [...w.landed];
      res.claude = w.claude;
      for (const a of r.actions) {
        const t = freeze.tickets.find((x) => x.id === a.ticket);
        const ticket = t ? readFileSync(join(work, 'repo', dirname(freeze.epic_path), 'tickets', `${t.id}.md`), 'utf8') : '';
        try {
          res.actions.push(await act(a, { plan: w.plans.find((p) => p.ticket === a.ticket), park: w.parks.find((p) => p.ticket === a.ticket), ticket, st: res.st, launch, term }));
        } catch (err) {
          res.actions.push({ ...a, at: new Date().toISOString(), left: `the harness failed: ${err.message}` });
        }
        const x = res.actions.at(-1);
        console.log(`${x.at.slice(11, 19)} ${x.ticket ?? ''} ${x.kind}: ${x.decision ?? x.left ?? x.why ?? `answered from ${x.used?.join(', ') || 'none (you decide)'}`}`);
        save();
      }
      res.ended = r.end;
      failed = 0;
    } catch (err) {
      // A read that fails while MIRAI writes is tried again; it ends the harness only when it stays.
      failed += 1;
      console.log(`${new Date().toISOString().slice(11, 19)} read failed (${failed}): ${err.message}`);
      if (failed >= 30) res.ended = `the store couldn't be read 30 times: ${err.message}`;
    }
    save();
    if (!res.ended) await sleep(LIMITS.pollSeconds * 1000);
  }
  save();
  console.log(`the harness ends: ${res.ended}; ${res.landed?.length ?? 0} of ${freeze.tickets.length} landed. Next: node ${join(HERE, 'count.mjs')} ${work}`);
}
