// plan.mjs <work> [--continue | prepare | sitting | scope few|many]
//   plan.mjs <work>            the planning: MIRAI's own commands, from the idea to a set that waits
//                              for approval. The stand-in answers from the sheet.
//   plan.mjs <work> --continue goes on after a stop, in the same session
//   plan.mjs <work> prepare    before the sitting: the shape, the owner's answers compared, the baseline,
//                              and the page Jet reads (results/sitting.md)
//   plan.mjs <work> sitting    Jet, in his own Terminal: he reads the page and signs. His minutes are
//                              measured and asked for. Then the set is frozen
//   plan.mjs <work> scope few|many   one step of the owner's scope-steps.md, when the set misses its shape
// Stop file: <work>/log/proof.stop (a line saying why). Results: <work>/results/plan.json, freeze.json.
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { BAR, BRIEF, CLAUDE, DONE, HERE, KIND, LIMITS, WT, ownerFile, ownerHashes } from './config.mjs';
import { terminalSteps, runningRequests } from '../rehearsal-r7/lib.mjs';
import { listedSteps } from '../rehearsal-r7/dev.mjs';
import { answer, sheet } from './standin.mjs';
import { PLAN_TOOLS, logAction, session, sleep, structured, terminal } from './proc.mjs';
import { freezeOf, pickSix, readSet, shapeOf, shapeProblems, sittingItems, sittingPage } from './shape.mjs';
import { busy, machine } from './machine.mjs';
import { stopAsked, clearStop, requestState } from './world.mjs';

export const doneLine = (reply) => (new RegExp(`^\\s*${DONE}:\\s*(\\S+)`, 'm').exec(String(reply)) ?? [])[1] ?? null;

// What the owner's terminal may do while planning. The epic is approved in the sitting only.
const DOC = /^approve (?:[A-Za-z0-9._-]+ )?--file (docs\/mirai\/\S+\.md)$/;
const PLANNING = [/^(write|tickets|design|verify|lint|requirements|reader-test) [\w./ -]+$/, /^docs publish [\w-]+$/, /^(show|status|doctor)( [\w./-]+)?$/];
export function planningStep(text) {
  const cmd = String(text ?? '').split(/\s{3,}\(/)[0].trim().replace(/^CLAUDE_CONFIG_DIR=\S+\s+/, '');
  if (!cmd.startsWith('mirai ')) return { refused: `not a mirai command: ${cmd.slice(0, 120)}` };
  const rest = cmd.slice(6).trim();
  if (/[<>|;&$`'"\\]/.test(rest)) return { refused: `a placeholder or shell syntax: ${cmd.slice(0, 160)}`, placeholder: true };
  const doc = DOC.exec(rest)?.[1];
  if (doc && /\/(epic-[^/]*|tickets\/[^/]*)\.md$/.test(doc)) return { refused: `the set is approved in the sitting: ${cmd}`, sitting: true };
  if (doc) return { argv: rest.split(/\s+/), doc };
  if (PLANNING.some((re) => re.test(rest))) return { argv: rest.split(/\s+/) };
  return { refused: `not a planning step: ${cmd.slice(0, 160)}` };
}

// The terminal's answers at a document's approval: as it is, or no with the owner's words. The design
// questions are talked through in the session, never skipped.
const line = (s) => String(s).replace(/\s+/g, ' ').replace(/\\/g, '/').trim().slice(0, 480);
export const approvalFlags = (ok, note = '') => [
  ['--rule', 'Skip them and start [^\\n]*\\[y/N\\] ?$=>n'],
  ['--rule', `\\[a/e/r(/t)?\\] ?$=>${ok ? 'a' : 'r'}`], ['--rule', `\\[a/r\\] ?$=>${ok ? 'a' : 'r'}`],
  ['--rule', `reason \\(optional, one line\\): ?$=>${ok ? '' : line(note)}`],
  ['--rule', 'your answer \\[[^\\n]*\\) ?$=>'], ['--rule', 'with the set\\? \\[Y/n\\] ?$=>y'],
  ['--rule', 'type (\\S+) to confirm: ?$=>\\1'], ['--rule', 'now\\? \\[(y/N|Y/n)\\] ?$=>y'],
];

// A session that reads the proof's own files, or an earlier rehearsal's, knows what it may not know.
export function leaks(events) {
  const out = [];
  for (const e of events) for (const c of e?.type === 'assistant' ? e.message?.content ?? [] : []) {
    if (c?.type !== 'tool_use') continue;
    const text = JSON.stringify(c.input ?? {});
    if (/rehearsal58|mirai-simpl|58j|58j-owner|answers\.md|end-check|implementation\/units|\/test\/probes/.test(text)) out.push(`${c.name} ${text.slice(0, 160)}`);
  }
  return out;
}

// The loop, its effects injected (the tests and the dry run drive it with fakes).
export async function planLoop({ message, res, turn, term, ask, readDoc, wait, stop = () => null, save = () => {}, maxTurns = LIMITS.planningTurns, until = Infinity, now = Date.now }) {
  for (let t = 0; t < maxTurns; t += 1) {
    const halt = stop() ?? (now() > until ? `planning took longer than ${LIMITS.planningHours} hours` : null);
    if (halt) return { ...res, stopped: halt, next: message };
    const r = await turn(message);
    res.turns += 1;
    if (r.late) return { ...res, stopped: 'a session message took too long; it goes on by itself', next: null };
    const leak = leaks(r.events);
    if (leak.length) return { ...res, stopped: `the planning is void: the session looked at ${leak[0]}`, void: true };
    const notes = [];
    for (const s of [...terminalSteps(r.events), ...listedSteps(r.reply)].filter((x, i, a) => a.indexOf(x) === i)) {
      const st = planningStep(s);
      if (st.refused && st.sitting) continue;
      if (st.refused) {
        if (st.placeholder) notes.push(`Not run: "${s}" isn't a complete command. Give it as "TERMINAL: mirai …".`);
        else return { ...res, stopped: `planning asks for a step the stand-in may not take: ${st.refused}`, next: message };
        continue;
      }
      let flags = approvalFlags(true);
      if (st.doc) {
        const d = await ask(readDoc(st.doc), 'document');
        if (d.refused) return { ...res, stopped: `the stand-in could not compare ${st.doc} with the sheet: ${d.refused}` };
        const ok = d.kind !== 'confirm' || d.agrees;
        flags = approvalFlags(ok, d.reply ?? '');
        res.signatures.push({ doc: st.doc, approved: ok, used: d.used });
      }
      const out = await term(st.argv, flags);
      if (out.late) return { ...res, stopped: `mirai ${st.argv.join(' ')} took too long; it goes on by itself` };
      notes.push(`Terminal: mirai ${st.argv.join(' ')}\n${out.text.split('\n').slice(-30).join('\n')}`);
    }
    for (const id of runningRequests(r.events).filter((x) => !res.requests.includes(x))) {
      res.requests.push(id);
      const w = await wait(id);
      if (w.stopped) return { ...res, stopped: w.stopped, next: `MIRAI's request ${id} was still running when I looked last. Ask mirai_status for it, then go on.` };
      notes.push(`MIRAI's request ${id} has ended: ${w.state}${w.outcome ? `, ${w.outcome}` : ''}. Ask mirai_status for it, then go on.`);
    }
    const done = doneLine(r.reply);
    if (done && !notes.length) return { ...res, epic: done };
    if (notes.length) message = notes.join('\n\n');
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
  const { probeHomes } = await import('../rehearsal-r7/token.mjs');
  const args = process.argv.slice(2);
  const [work] = probeHomes(args.slice(0, 1));
  const meta = JSON.parse(readFileSync(join(work, 'r7.json'), 'utf8'));
  if (meta.kind !== KIND) throw new Error(`${work} isn't a 58j home`);
  const root = join(work, 'repo');
  mkdirSync(join(work, 'results'), { recursive: true });
  const planPath = join(work, 'results', 'plan.json');
  const launch = (p, s) => structured(work, p, s, { minutes: LIMITS.standinMinutes });
  const ask = (text) => answer(text, { launch, s: sheet() });
  const prior = existsSync(planPath) ? JSON.parse(readFileSync(planPath, 'utf8')) : null;
  const go = async (message, res) => {
    clearStop(work);
    const save = (r) => writeFileSync(planPath, `${JSON.stringify(r, null, 2)}\n`);
    const out = await planLoop({
      message, res, save, stop: () => stopAsked(work), until: Date.now() + LIMITS.planningHours * 3600_000,
      turn: (m) => session(work, m, { idFile: 'session-plan', tools: PLAN_TOOLS, minutes: LIMITS.turnMinutes }),
      term: (argv, flags) => terminal(work, argv, { flags, why: 'planning', minutes: LIMITS.agentTerminalMinutes }),
      ask, readDoc: (p) => readFileSync(join(root, p), 'utf8'),
      wait: async (id) => {
        let last = null; let moved = Date.now();
        for (;;) {
          const s = await requestState(work, id);
          if (s && ['done', 'lost'].includes(s.state)) return s;
          const lines = (s?.lines ?? []).filter((l) => !/still (working|preparing)/.test(l)).length;
          if (lines !== last) { last = lines; moved = Date.now(); }
          if (stopAsked(work)) return { stopped: stopAsked(work) };
          if (Date.now() - moved > LIMITS.stallMinutes * 60_000) return { stopped: `no progress for ${LIMITS.stallMinutes} minutes in ${id}` };
          await sleep(LIMITS.pollSeconds * 1000);
        }
      },
    });
    save(out);
    console.log(`planning: ${out.epic ? `the set ${out.epic} waits for the sitting` : `stopped: ${out.stopped}`}; ${out.turns} messages, ${out.questions.length} answers, ${out.questions.reduce((n, q) => n + q.uncovered, 0)} not on the sheet, ${out.signatures.length} document signatures`);
    process.exitCode = out.epic ? 0 : 1;
  };
  const fresh = () => ({ turns: 0, questions: [], signatures: [], requests: [], scope: [] });
  const quiet = () => { const b = busy(machine(work)); if (b.length) throw new Error(`something else heavy runs on this Mac: ${b.join('; ')}`); };
  const sittingPath = join(work, 'results', 'sitting.json');
  if (args[1] === 'prepare') {
    const set = await readSet(root, args[2] ?? null);
    const shape = shapeOf(set.tickets);
    const problems = shapeProblems(shape);
    const items = sittingItems(set.text);
    if (items.length > BAR.sittingItems) problems.push(`${items.length} decisions in the sitting, at most ${BAR.sittingItems}`);
    const cfg = readFileSync(join(root, '.mirai', 'config.toml'), 'utf8');
    const missing = shape.commands.filter((c) => !cfg.includes(`name = "${c}"`));
    if (missing.length) problems.push(`the criteria name QA commands the project doesn't have: ${missing.join(', ')} (add them on the integration branch, then prepare again)`);
    const dir = join('docs', 'mirai', set.initiative);
    const documents = readdirSync(join(root, dir)).filter((f) => f.endsWith('.md')).map((f) => { const t = readFileSync(join(root, dir, f), 'utf8'); return { path: join(root, dir, f), words: t.split(/\s+/).length, bytes: Buffer.byteLength(t) }; });
    console.log(JSON.stringify({ epic: set.epic, shape, items, problems, documents_kib: Math.round(documents.reduce((n, d) => n + d.bytes, 0) / 1024) }, null, 2));
    if (problems.length) process.exitCode = 1;
    else {
      const c = await ask(`${set.text}\n\n${set.tickets.map((t) => t.text).join('\n\n')}`);
      if (c.refused || (c.kind === 'confirm' && !c.agrees)) throw new Error(`the set contradicts the owner's answers: ${c.refused ?? c.reply}. plan.mjs ${work} --continue takes it back`);
      quiet();
      const base = await terminal(work, ['baseline'], { flags: [['--rule', 'type (\\S+) to confirm: ?$=>\\1']], why: 'before the sitting', minutes: LIMITS.agentTerminalMinutes });
      if (base.late || base.code !== 0) throw new Error(`mirai baseline ended with ${base.code}`);
      writeFileSync(join(work, 'results', 'sitting.md'), sittingPage({ set: { ...set, tickets: set.tickets.map((t) => ({ ...t, path: join(root, t.path) })) }, shape, items, documents, command: `mirai approve ${set.epic} --file ${set.path}` }));
      writeFileSync(sittingPath, `${JSON.stringify({ prepared: new Date().toISOString(), initiative: set.initiative, shape, items, set: freezeOf(set, {}) }, null, 2)}\n`);
      console.log(`ready for Jet: node ${join(HERE, 'plan.mjs')} ${work} sitting`);
    }
  } else if (args[1] === 'sitting') {
    if (!process.stdin.isTTY) throw new Error('the sitting is Jet\'s, in his own Terminal');
    if (existsSync(join(work, 'results', 'freeze.json'))) throw new Error('the sitting is over: freeze.json exists');
    quiet();
    const p = JSON.parse(readFileSync(sittingPath, 'utf8'));
    const set = await readSet(root, p.initiative);
    if (JSON.stringify(freezeOf(set, {})) !== JSON.stringify(p.set)) throw new Error('the set changed since it was prepared: prepare it again');
    const { createInterface } = await import('node:readline/promises');
    const say = async (q) => { const rl = createInterface({ input: process.stdin, output: process.stdout }); try { return (await rl.question(q)).trim(); } finally { rl.close(); } };
    const start = new Date();
    logAction(work, { kind: 'sitting-start', at: start.toISOString() });
    console.log(`${readFileSync(join(work, 'results', 'sitting.md'), 'utf8')}\n(the same page: ${join(work, 'results', 'sitting.md')})\n`);
    await say('Read it now. Press Enter when you are ready to sign or send back: ');
    const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
    const r = spawnSync(join(work, 'bin', 'node'), [join(WT, 'bin', 'launch.js'), 'approve', set.epic, '--file', set.path], { cwd: root, env, stdio: 'inherit' });
    const end = new Date();
    const measured = Math.round((end - start) / 6000) / 10;
    const own = await say(`Measured: ${measured} minutes. Your own number, if you broke off or read something before (Enter: ${measured}): `);
    logAction(work, { kind: 'terminal', why: 'sitting', by: 'Jet', command: `mirai approve ${set.epic} --file ${set.path}`, start: start.toISOString(), end: end.toISOString(), code: r.status });
    const minutes = { measured, own: own === '' ? measured : Number(own.replace(',', '.')) };
    writeFileSync(sittingPath, `${JSON.stringify({ ...p, sittings: [...(p.sittings ?? []), { start: start.toISOString(), end: end.toISOString(), minutes, code: r.status }] }, null, 2)}\n`);
    const { storeOf } = await import('./world.mjs');
    const { readTicketStatus } = await import(`${WT}/src/store/tickets.js`);
    const { store } = await storeOf(work);
    const open = set.tickets.filter((t) => readTicketStatus(store, t.id)?.status?.state !== 'ready-for-dev').map((t) => t.id);
    if (r.status !== 0 || open.length) throw new Error(`not signed${open.length ? `: ${open.join(', ')} aren't ready` : ` (exit ${r.status})`}. Your minutes are kept`);
    writeFileSync(join(work, 'results', 'freeze.json'), `${JSON.stringify(freezeOf(set, { shape: p.shape, items: p.items, minutes, at: end.toISOString(), mirai: meta.mirai, claude: CLAUDE, owner: ownerHashes(), scope_steps: prior?.scope ?? [], compare: pickSix(freezeOf(set, {}).tickets) }), null, 2)}\n`);
    console.log(`signed and frozen: ${set.epic}. Nothing more for you until a question or a high-risk plan.`);
  } else if (args[1] === 'scope') {
    const steps = ownerFile('scope-steps.md').split(/^### Too /m).find((p) => p.startsWith(args[2]))?.match(/"([^"]+)"/g) ?? [];
    const done = prior?.scope ?? [];
    if (!steps.length || !prior || done.length >= 2) throw new Error('no scope step left: planning has failed');
    const words = steps[done.filter((d) => d.way === args[2]).length].slice(1, -1);
    await go(`The owner has read the set and changes the scope. His words: "${words}" Take it through MIRAI from the PRD on, as its guide says for a change, until the new set waits for approval.`, { ...prior, epic: undefined, stopped: undefined, scope: [...done, { way: args[2], words }] });
  } else if (args.includes('--continue')) {
    if (!prior) throw new Error('nothing to continue');
    await go(prior.next ?? 'Ask mirai_status where the planning stands, then go on.', { ...prior, stopped: undefined, next: undefined });
  } else {
    if (prior) throw new Error('planning has started already: --continue, or a fresh home');
    logAction(work, { kind: 'planning-start', at: new Date().toISOString(), mirai: meta.mirai, owner: ownerHashes(), wt: WT });
    await go(`${BRIEF}${ownerFile('idea.md').replace(/^# .*\n+/, '')}`, fresh());
  }
}
