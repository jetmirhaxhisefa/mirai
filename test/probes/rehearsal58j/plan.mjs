// plan.mjs <work> [--continue | scope few|many]
//   The planning, on the full track, from the owner's idea to a signed set: MIRAI's own commands, in one
//   developer session. The stand-in answers the interview's questions from the sheet. The decisions on the finished design
//   and on the tickets (decisions.mjs), and the three approvals (approvals.mjs), are Jet's: when one waits, this
//   script writes his page, says his command (jet.mjs), and goes on by itself once he is done. An approval is
//   opened without an answer first; what MIRAI refuses goes back to the session, not to Jet.
//   --continue       goes on after a stop, in the same session
//   scope few|many   one step of the owner's scope-steps.md, when the set misses its shape
// Stop file: <work>/log/proof.stop (a line saying why). Results: plan.json, approvals.json, freeze.json.
// Next: start.mjs.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join, posix } from 'node:path';
import { BAR, BRIEF, CLAUDE, DONE, HERE, LIMITS, WT, mode, openHome, ownerFile, ownerHashes } from './config.mjs';
import { terminalSteps, runningRequests } from '../rehearsal-r7/lib.mjs';
import { listedSteps } from '../rehearsal-r7/dev.mjs';
import { STAGES, approvalPage, askApproval, decisionsPage, ownerTime, ownerTimeText, readApprovals, stageOf, writeApprovals, firstTold } from './approvals.mjs';
import { decisionStep, readDecisions } from './decisions.mjs';
import { answer, sheet } from './standin.mjs';
import { PLAN_TOOLS, dryRun, logAction, session, sleep, structured, terminal } from './proc.mjs';
import { freezeOf, pickSix, readSet, shapeOf, shapeProblems, sittingItems, ticketLines } from './shape.mjs';
import { busy, machine } from './machine.mjs';
import { stopAsked, clearStop, requestState, storeOf } from './world.mjs';

export const doneLine = (reply) => (new RegExp(`^\\s*${DONE}:\\s*(\\S+)`, 'm').exec(String(reply)) ?? [])[1] ?? null;

// What the owner's terminal may do while planning. A document's approval is Jet's; the epic's comes when
// the session says that the set is whole.
const DOC = /^approve (?:[A-Za-z0-9._-]+ )?--file (docs\/mirai\/\S+\.md)$/;
const PLANNING = [/^(design|tickets) --decisions [\w-]+$/, /^(write|tickets|design|verify|lint|requirements|reader-test) [\w./ -]+$/, /^docs publish [\w-]+$/, /^(show|status|doctor)( [\w./-]+)?$/];
export function planningStep(text) {
  const cmd = String(text ?? '').split(/\s{3,}\(/)[0].trim().replace(/^CLAUDE_CONFIG_DIR=\S+\s+/, '');
  if (!cmd.startsWith('mirai ')) return { refused: `not a mirai command: ${cmd.slice(0, 120)}` };
  const rest = cmd.slice(6).trim();
  if (/[<>|;&$`'"\\]/.test(rest)) return { refused: `a placeholder or shell syntax: ${cmd.slice(0, 160)}`, placeholder: true };
  const doc = DOC.exec(rest)?.[1];
  if (doc && /\/(epic-[^/]*|tickets\/[^/]*)\.md$/.test(doc)) return { refused: `the set is approved when it is whole: ${cmd}`, later: true };
  if (doc) return { argv: rest.split(/\s+/), doc, stage: stageOf(doc) };
  if (PLANNING.some((re) => re.test(rest))) return { argv: rest.split(/\s+/) };
  return { refused: `not a planning step: ${cmd.slice(0, 160)}` };
}

// A session that reads the proof's own files, or an earlier rehearsal's, knows what it may not know.
const GUIDE = new RegExp(`${WT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}/docs(?=[/\\s"'\\\\;&]|$)`, 'g');
// Anything else in this checkout, whatever its folder is called.
const OWN = new RegExp(`${WT.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![\\w-])`);
// The home's own folder and its branches carry the unit's name too (u58j, r58j): they are the project it works in.
const HOME_NAMES = /mirai-probes-u58[jt]-\w+|\br58[jt](?:-feature|-epic)?\//g;
export function leaks(events) {
  const out = [];
  for (const e of events) for (const c of e?.type === 'assistant' ? e.message?.content ?? [] : []) {
    if (c?.type !== 'tool_use') continue;
    // MIRAI's own guide (docs/) is any session's to read, and here it lies in this checkout, whose name says 58j.
    // Only that folder, and only without a way out of it.
    const whole = JSON.stringify(c.input ?? {});
    const text = (whole.includes('..') ? whole : whole.replace(GUIDE, '<guide>')).replace(HOME_NAMES, '<home>/');
    if (OWN.test(text) || /rehearsal58|mirai-simpl|58j|58j-owner|answers\.md|end-check|implementation\/units|\/test\/probes/.test(text)) out.push(`${c.name} ${text.slice(0, 160)}`);
  }
  return out;
}

// The answers of a step that isn't an approval: a confirmation, and nothing started on the side.
const STEP_FLAGS = [['--rule', 'type (\\S+) to confirm: ?$=>\\1'], ['--rule', '\\[y/N\\] ?$=>n']];

const notFit = (why) => `The set isn't approved. ${why} Take it through MIRAI until the new set waits, then end with the ${DONE} line.`;

const usedTool = (events) => events.some((e) => e?.type === 'assistant' && (e.message?.content ?? []).some((c) => c?.type === 'tool_use'));

// The loop, its effects injected (the tests and the dry run drive it with fakes).
export async function planLoop({ message, res, turn, term, ask, jet, decide = async () => null, wait, stop = () => null, save = () => {}, maxTurns = LIMITS.planningTurns, until = Infinity, now = Date.now }) {
  let idle = 0;
  for (let t = 0; t < maxTurns; t += 1) {
    const halt = stop() ?? (now() > until ? `planning took longer than ${LIMITS.planningHours} hours` : null);
    if (halt) return { ...res, stopped: halt, next: message };
    const r = await turn(message);
    res.turns += 1;
    if (r.late) return { ...res, stopped: 'a session message took too long; it goes on by itself', next: null };
    const leak = leaks(r.events);
    if (leak.length) return { ...res, stopped: `the planning is void: the session looked at ${leak[0]}`, void: true };
    // F361: a session that only repeats what blocks it uses no tool; in good planning never twice in a row.
    idle = usedTool(r.events) ? 0 : idle + 1;
    const notes = [];
    for (const s of [...terminalSteps(r.events), ...listedSteps(r.reply)].filter((x, i, a) => a.indexOf(x) === i)) {
      const st = planningStep(s);
      if (st.refused && st.later) continue;
      if (st.refused) {
        if (st.note) notes.push(st.note);
        else if (st.placeholder) notes.push(`Not run: "${s}" isn't a complete command. Give it as "TERMINAL: mirai …".`);
        else return { ...res, stopped: `planning asks for a step the stand-in may not take: ${st.refused}`, next: message };
        continue;
      }
      if (st.doc) {
        if (!st.stage) return { ...res, stopped: `planning asks for the approval of a document no approval covers: ${st.doc}`, next: message };
        const d = await jet({ stage: st.stage, doc: st.doc, argv: st.argv });
        if (d.stopped) return { ...res, stopped: d.stopped, next: `The owner hasn't decided on ${st.doc} yet. Ask mirai_status where the planning stands, then go on.` };
        if (d.message) { notes.push(d.message); continue; }
        res.signatures.push({ doc: st.doc, stage: st.stage, approved: d.approved });
        notes.push(d.approved ? `The owner has approved ${st.doc} in his terminal. MIRAI hasn't started the next agent: go on with the next step.` : `The owner has refused ${st.doc} in his terminal${d.reason ? `: "${d.reason}"` : ''}. Take it back through MIRAI.`);
        continue;
      }
      const out = await term(st.argv, STEP_FLAGS);
      if (out.late) return { ...res, stopped: `mirai ${st.argv.join(' ')} took too long; it goes on by itself` };
      notes.push(`Terminal: mirai ${st.argv.join(' ')}\n${out.text.split('\n').slice(-30).join('\n')}`);
    }
    for (const id of runningRequests(r.events).filter((x) => !res.requests.includes(x))) {
      res.requests.push(id);
      const w = await wait(id);
      if (w.stopped) return { ...res, stopped: w.stopped, next: `MIRAI's request ${id} was still running when I looked last. Ask mirai_status for it, then go on.` };
      notes.push(`MIRAI's request ${id} has ended: ${w.state}${w.outcome ? `, ${w.outcome}` : ''}. Ask mirai_status for it, then go on.`);
    }
    // The owner's decisions, before anything else the session says: they are never the stand-in's.
    const own = notes.length ? null : await decide(r.reply);
    if (own?.unfit) return { ...res, stopped: own.unfit, next: notFit(own.unfit) };
    if (own?.stopped) return { ...res, stopped: own.stopped, next: 'The owner hasn\'t answered MIRAI\'s open decisions yet. Ask mirai_status where the planning stands, then go on.' };
    if (own?.message) notes.push(own.message);
    const done = doneLine(r.reply);
    if (done && !notes.length) return { ...res, epic: done };
    if (notes.length) { message = notes.join('\n\n'); idle = 0; }
    else if (idle >= LIMITS.idleTurns) return { ...res, stopped: `the planning goes in circles: ${idle} answers without a step. The session says: ${r.reply.slice(0, 600)}`, next: message };
    else {
      const a = await ask(r.reply, 'message');
      if (a.refused) return { ...res, stopped: `the stand-in could not match a question: ${a.refused}`, next: message };
      if (a.kind !== 'nothing') res.questions.push({ asked: r.reply.slice(0, 1200), kind: a.kind, agrees: a.agrees ?? null, used: a.used, uncovered: a.uncovered, reply: a.reply });
      message = a.reply ?? `Go on with the next step. When the set waits for approval, end with the ${DONE} line.`;
    }
    save(res);
  }
  return { ...res, stopped: `${maxTurns} messages without an end` };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2);
  const { work, meta } = openHome(args);
  const root = join(work, 'repo');
  mkdirSync(join(work, 'results'), { recursive: true });
  const at = (n) => join(work, 'results', n);
  const launch = (p, s) => structured(work, p, s, { minutes: LIMITS.standinMinutes });
  const ask = (text) => answer(text, { launch, s: sheet() });
  const prior = existsSync(at('plan.json')) ? JSON.parse(readFileSync(at('plan.json'), 'utf8')) : null;
  const save = (r) => writeFileSync(at('plan.json'), `${JSON.stringify(r, null, 2)}\n`);
  const journal = async () => { const { readJournal } = await import(`${WT}/src/store/journal.js`); return readJournal((await storeOf(work)).store).events; };
  const hashOf = async (path) => { const { contentHash } = await import(`${WT}/src/sign/sign.js`); return contentHash(readFileSync(join(root, path))); };
  const words = (rel) => { const t = readFileSync(join(root, rel), 'utf8'); return { path: join(root, rel), words: t.split(/\s+/).filter(Boolean).length }; };
  const decisionOn = async (path) => (await journal()).filter((e) => e.type === 'approval' && e.by === 'human' && e.path === path).sort((a, b) => a.seq - b.seq).at(-1) ?? null;
  let waited = 0;

  // Jet is called for one visit: his page is written, his command said, then the wait. Returns what he left.
  const callJet = async (visit, page, what) => {
    const a = readApprovals(work);
    const id = `${visit.stage}-${a.done.length + 1}`;
    const path = at(`approval-${id}.md`);
    writeFileSync(path, page);
    writeApprovals(work, { ...a, waiting: { id, page: path, since: new Date().toISOString(), ...visit } });
    console.log(`\n=== JET: ${what}. In his Terminal: node ${join(HERE, 'jet.mjs')} ${mode().name} approve\n`);
    const from = Date.now();
    for (;;) {
      const mine = readApprovals(work).done.find((d) => d.id === id);
      if (mine) { waited += Date.now() - from; return mine; }
      if (stopAsked(work)) return { stopped: stopAsked(work) };
      if (Date.now() - from > LIMITS.approvalHours * 3600_000) return { stopped: `Jet's visit (${what}) waited ${LIMITS.approvalHours} hours` };
      await sleep(3000);
    }
  };
  const decideFor = (res) => (reply, change = null) => decisionStep({
    states: () => readDecisions(work), res, reply, change, fits: async (initiative) => { const p = (await setProblems(res, initiative)).problems; return p.length ? `the set doesn't fit: ${p.join('; ')}` : null; },
    visit: ({ list, items, change: again, note }) => callJet({ kind: 'decisions', stage: list.stage, initiative: list.initiative, items: items.map((i) => ({ ...i, path: list.read.includes(i.path) ? null : join(root, i.path) })), change: again },
      decisionsPage({ stage: list.stage, initiative: list.initiative, read: list.read.map((p) => join(root, p)), items, change: again, note }), again ? `an answer to change before approval ${list.stage}` : `${items.length} decision(s) before approval ${list.stage}`),
  });

  // One approval of Jet's: opened without an answer first, then his page, his command and the wait.
  const jetFor = (res) => async ({ stage, doc, argv, extra = [], text = null }) => {
    const last = await decisionOn(doc);
    if (last && last.decision !== 'rejected' && last.content_hash === await hashOf(doc) && firstTold(res, last)) return { approved: true };
    const dir = posix.dirname(doc);
    const beside = readdirSync(join(root, dir)).filter((f) => f.endsWith('.md') && stageOf(f) === stage).map((f) => posix.join(dir, f));
    if (stage === 1 && doc.endsWith('/prd.md')) {
      const { readFrontmatter } = await import(`${WT}/src/lint/frontmatter.js`);
      const track = readFrontmatter(readFileSync(join(root, doc), 'utf8')).value.track;
      if (track !== 'full') return { stopped: `the PRD is on the ${track} track: the design's approval would never come` };
    }
    let contradictions = null;
    const said = await askApproval({
      doc, res, dry: () => dryRun(work, argv, { minutes: LIMITS.dryMinutes }), decide: () => decideFor(res)('', stage),
      visit: async () => {
        // The stand-in reads it against the sheet first, so that Jet looks at the right places. He decides.
        if (!contradictions) { const c = await ask(text ?? readFileSync(join(root, doc), 'utf8')); contradictions = c.kind === 'confirm' && !c.agrees ? c.reply.split('\n') : []; }
        return callJet({ kind: 'approval', stage, argv, doc }, approvalPage({ stage, command: `mirai ${argv.join(' ')}`, documents: beside.map(words), contradictions, extra }), `approval ${stage} of 3, ${STAGES[stage].name}`);
      },
    });
    if (said.approved) firstTold(res, await decisionOn(doc));
    return said;
  };

  // The set against the shape, before Jet decides anything on it, and again before he signs it.
  const setProblems = async (res, initiative = null) => {
    const set = await readSet(root, initiative);
    const shape = shapeOf(set.tickets);
    const problems = shapeProblems(shape);
    const items = (await readDecisions(work)).find((l) => l.kind === 'tickets' && l.initiative === set.initiative)?.items.length ?? sittingItems(set.text).length;
    if (items > BAR.sittingItems) problems.push(`${items} decisions, at most ${BAR.sittingItems}`);
    const cfg = readFileSync(join(root, '.mirai', 'config.toml'), 'utf8');
    const missing = shape.commands.filter((c) => !cfg.includes(`name = "${c}"`));
    if (missing.length) problems.push(`the criteria name QA commands the project doesn't have: ${missing.join(', ')}`);
    if (res.signatures.every((x) => x.stage !== 2)) problems.push('the design was never approved: this wasn\'t the full track');
    return { set, shape, items, problems };
  };

  // The set is whole: its shape, then Jet's last approval, then the freeze. { stopped }, { message } for the
  // session, or null when it is signed and frozen.
  const lastApproval = async (res) => {
    const { set, shape, items, problems } = await setProblems(res);
    console.log(JSON.stringify({ epic: set.epic, shape, items, problems }, null, 2));
    if (problems.length) return { stopped: `the set doesn't fit: ${problems.join('; ')}`, back: true };
    const b = busy(machine(work));
    if (b.length) return { stopped: `something else heavy runs on this Mac, and from here on nothing may: ${b.join('; ')}` };
    const d = await jetFor(res)({ stage: 3, doc: set.path, argv: ['approve', set.epic, '--file', set.path], extra: ticketLines({ set: { ...set, tickets: set.tickets.map((t) => ({ ...t, path: join(root, t.path) })) }, shape, items }), text: `${set.text}\n\n${set.tickets.map((t) => t.text).join('\n\n')}` });
    if (d.stopped) return { stopped: d.stopped };
    if (d.message) return d;
    if (!d.approved) return { message: notFit(`The owner sent it back${d.reason ? `: "${d.reason}"` : ''}.`) };
    const signed = await readSet(root, set.initiative); // his decisions may have changed lines
    const { readTicketStatus } = await import(`${WT}/src/store/tickets.js`);
    const { store } = await storeOf(work);
    const open = signed.tickets.filter((t) => readTicketStatus(store, t.id)?.status?.state !== 'ready-for-dev').map((t) => t.id);
    if (open.length) return { stopped: `signed, but not ready: ${open.join(', ')}` };
    const started = (await journal()).some((e) => e.type === 'autonomy_set' && e.on && e.epic === signed.epic);
    const f = freezeOf(signed, {});
    writeFileSync(at('freeze.json'), `${JSON.stringify({ ...f, shape: shapeOf(signed.tickets), items, start_signature: started, owner_time: ownerTime(readApprovals(work)), at: new Date().toISOString(), mirai: meta.mirai, claude: CLAUDE, owner: ownerHashes(), mode: mode().name, scope_steps: res.scope, compare: pickSix(f.tickets) }, null, 2)}\n`);
    if (!started) console.log('note: Jet didn\'t sign the start: normal-risk plans with a listed reason will wait, and nobody may answer them');
    return null;
  };

  const go = async (message, res) => {
    clearStop(work);
    const begun = Date.now();
    const loop = (m, r) => planLoop({
      message: m, res: r, save, stop: () => stopAsked(work), until: begun + LIMITS.planningHours * 3600_000, now: () => Date.now() - waited, jet: jetFor(r), decide: decideFor(r), ask,
      turn: (x) => session(work, x, { idFile: 'session-plan', tools: PLAN_TOOLS, minutes: LIMITS.turnMinutes }),
      term: (argv, flags) => terminal(work, argv, { flags, why: 'planning', minutes: LIMITS.agentTerminalMinutes }),
      wait: async (id) => {
        let last = null; let moved = Date.now();
        for (;;) {
          const s = await requestState(work, id);
          if (s && ['done', 'lost'].includes(s.state)) return s;
          const lines = (s?.lines ?? []).filter((l) => !/still (working|preparing)/.test(l)).join('\n'); // the text: MIRAI keeps only the newest 40 lines, so a count stands still
          if (lines !== last) { last = lines; moved = Date.now(); }
          if (stopAsked(work)) return { stopped: stopAsked(work) };
          if (Date.now() - moved > LIMITS.stallMinutes * 60_000) return { stopped: `no progress for ${LIMITS.stallMinutes} minutes in ${id}` };
          await sleep(LIMITS.pollSeconds * 1000);
        }
      },
    });
    let out = res.epic ? res : await loop(message, res);
    save(out);
    while (out.epic) {
      const l = await lastApproval(out);
      // What isn't signed yet (MIRAI refused, he changed an answer or sent it back) goes on in the session, by itself.
      if (l?.message) out = await loop(`${l.message}\nWhen the set waits for the owner's signature again, end with the ${DONE} line.`, { ...out, epic: undefined });
      else if (l) { out = { ...out, stopped: l.stopped, ...(l.back ? { epic: undefined, next: notFit(l.stopped) } : {}) }; save(out); break; }
      else break;
      save(out);
    }
    console.log(`planning: ${out.stopped ? `stopped: ${out.stopped}` : `${out.epic} is signed and frozen. Next: node ${join(HERE, 'start.mjs')} ${work}`}; ${out.turns} messages, ${out.questions.length} answers, ${out.questions.reduce((n, q) => n + q.uncovered, 0)} not on the sheet`);
    console.log(ownerTimeText(ownerTime(readApprovals(work))));
    process.exitCode = out.stopped ? 1 : 0;
  };
  if (existsSync(at('freeze.json'))) throw new Error('the set is signed and frozen: start.mjs is next');
  if (args[1] === 'scope') {
    const steps = ownerFile('scope-steps.md').split(/^### Too /m).find((p) => p.startsWith(args[2]))?.match(/"([^"]+)"/g) ?? [];
    const done = prior?.scope ?? [];
    if (!steps.length || !prior || done.length >= 2) throw new Error('no scope step left: planning has failed');
    const said = steps[done.filter((d) => d.way === args[2]).length]?.slice(1, -1);
    if (!said) throw new Error('no scope step left on that side: planning has failed');
    await go(`The owner has read the set and changes the scope. His words: "${said}" Take it through MIRAI from the PRD on, as its guide says for a change, until the new set waits for approval.`, { ...prior, epic: undefined, stopped: undefined, scope: [...done, { way: args[2], words: said }] });
  } else if (args.includes('--continue')) {
    if (!prior) throw new Error('nothing to continue');
    await go(prior.next ?? 'Ask mirai_status where the planning stands, then go on.', { ...prior, stopped: undefined, next: undefined, void: undefined });
  } else {
    if (prior) throw new Error('planning has started already: --continue, or a fresh home');
    logAction(work, { kind: 'planning-start', at: new Date().toISOString(), mirai: meta.mirai, owner: ownerHashes(), wt: WT });
    await go(`${BRIEF}${ownerFile('idea.md').replace(/^# .*\n+/, '')}`, { turns: 0, questions: [], signatures: [], requests: [], scope: [], said: [] });
  }
}
