// The owner's decisions on the finished design and on the ticket set. MIRAI takes them in the session,
// before the approval; in the proof they are Jet's. The open ones are read from MIRAI's own records, put to
// him by jet.mjs, and his words go into the session. The stand-in never answers one. This file: reading
// where they stand, understanding what he typed, and what the session is told. Nothing here writes MIRAI's store.
import { existsSync, readdirSync } from 'node:fs';
import { join, posix } from 'node:path';
import { WT, sha256 } from './config.mjs';
import { storeOf } from './world.mjs';

// Each initiative's list: [{ kind: 'design'|'tickets', stage, initiative, due, next, read, items, failed? }]. `due`:
// MIRAI names the decisions as its next step (a check that is still missing comes first, since it may change
// the text and void the answers). An item: { id, question, options: [{ key, text, lines? }], recommended,
// writtenFor, path, hash (of the text it answers), same (of the question itself), now: { pick, left } | null }.
// `lines`: what an option on the tickets takes out (-) and writes (+). `failed`: why MIRAI couldn't write his last answers in.
export async function readDecisions(work) {
  const { env, store } = await storeOf(work);
  return decisionsIn({ cwd: join(work, 'repo'), env, store });
}
export async function decisionsIn({ cwd, env, store }) {
  const { designAnswers } = await import(`${WT}/src/design/answers.js`);
  const { epicAt } = await import(`${WT}/src/cli/commands/epic-decisions.js`);
  const { choiceRows, sittingState } = await import(`${WT}/src/tickets/sitting.js`);
  const { initiativePosition } = await import(`${WT}/src/documents/position.js`);
  const base = join(cwd, 'docs', 'mirai');
  const out = [];
  for (const d of existsSync(base) ? readdirSync(base, { withFileTypes: true }) : []) {
    if (!d.isDirectory() || d.name.startsWith('.')) continue; // Claude Code leaves an empty .claude there
    const initiative = d.name;
    const next = initiativePosition({ cwd, env, initiative })?.next ?? null;
    const due = (kind) => new RegExp(`^mirai ${kind} --decisions `).test(next ?? '');
    const item = (o) => ({ ...o, same: sha256(JSON.stringify([o.question, o.options])) });
    const set = designAnswers({ cwd, env, initiative, store });
    if (set && !set.approved && !set.state.pending && set.questions.length) {
      out.push({ kind: 'design', stage: 2, initiative, due: due('design'), next, read: [set.hld.path], items: set.state.rows.map(({ q, a }) => item({
        id: q.id, question: q.question, options: Object.entries(q.options).map(([key, text]) => ({ key, text })), recommended: q.recommended, writtenFor: q.writtenFor, path: q.path, hash: q.hash, now: a ? { pick: a.pick, left: a.left } : null,
      })) });
    }
    const epic = existsSync(join(base, initiative, 'tickets')) ? epicAt({ cwd, env, initiative }) : null;
    let s = null;
    try {
      s = epic && sittingState(epic.at);
    } catch (err) {
      // MIRAI was stopped while it wrote his decisions in: its own commands tell the session what to put back.
      if (err.code !== 'set-not-whole') throw err;
    }
    if (s?.rec.items.length) {
      const by = s.rec.answered ? Object.fromEntries(Object.entries(s.rec.answered.choices).map(([k, pick]) => [k, { pick, left: (s.rec.answered.left ?? []).includes(k) }])) : s.drafts;
      const hash = sha256(JSON.stringify(s.texts));
      out.push({ kind: 'tickets', stage: 3, initiative, due: due('tickets'), next, read: [epic.path], failed: s.rec.failed ?? null, items: s.rec.items.map((i) => item({
        id: i.id, question: i.question, options: i.options.map((o, k) => ({ key: String(k + 1), text: o.label, lines: choiceRows({ items: [i], choices: { [i.id]: k + 1 } })[0].lines })), recommended: String(i.recommended), writtenFor: null, path: epic.path, hash, now: by[i.id] ? { pick: String(by[i.id].pick), left: Boolean(by[i.id].left) } : null,
      })) });
    }
  }
  return out;
}

// What he typed for one item: { words, expect } (`expect`: the option it must be recorded as; null for his own
// words), or { ask } when something is missing. Enter takes `enter`: the recommendation, or what he said before.
export function understand(item, typed, { enter = item.recommended, reason = '' } = {}) {
  const t = String(typed).replace(/\s+/g, ' ').trim();
  const yesNo = item.options.some((o) => o.key === 'yes');
  const key = t === '' ? enter : yesNo && /^[yn]$/i.test(t) ? { y: 'yes', n: 'no' }[t.toLowerCase()] : t;
  const o = item.options.find((x) => x.key.toLowerCase() === key.replace(/[.)]$/, '').toLowerCase());
  if (!o) return t.length > 600 ? { ask: 'That is longer than 600 characters. Shorter, please: ' } : { words: t, expect: null };
  if (yesNo && o.key === 'no' && !reason) return { ask: 'Why not? One line, it goes to the architect: ', reason: true };
  return { words: o.key, expect: o.key, ...(reason ? { reason } : {}) };
}

export function sessionMessage(kind, initiative, list) {
  return [
    `The owner has answered these decisions himself. Record each one through MIRAI (${kind} decide, ${initiative}), exactly as he said it: an option as that option, never as "recommended". Only when his own words leave the choice to you is it "recommended".`, '',
    ...list.map(({ item, said }) => `- ${item.id} (${item.question}): "${said.words}"${said.expect ? ` = ${item.options.find((o) => o.key === said.expect).text}` : ''}${said.reason ? `. His reason: "${said.reason}"` : ''}${said.wrong ? ` (you recorded ${said.wrong}, which isn't what he said: record it again)` : ''}`), '',
    ...(list.some(({ said }) => said.failed && !said.expect) ? ['MIRAI couldn\'t write an earlier answer in. If his words ask for other options, don\'t record that one: MIRAI\'s next tickets run has the ticket planner change them. Start it.'] : []),
    'If his own words fit none of the options, don\'t record that one: say in one line what is unclear, and end your turn. Otherwise take the step that MIRAI names next.',
  ].join('\n');
}

const mentions = (reply, id) => new RegExp(`\\b${id.replace(/[-\s]/g, '[- ]?')}\\b`, 'i').test(reply);

// One look at the decisions, between two messages of the session: null (nothing to do), { message } for the
// session, or { stopped, next? }. `res.said` keeps his answers. `change`: he pressed `s` on this stage's
// approval, so he is asked again about each. `visit({ list, items, note })` puts items to him and returns
// { answers: { id: { words, expect, reason? } } } or { stopped }. `fits(initiative)`: why the ticket set can't be his to decide yet.
export async function decisionStep({ states, res, visit, reply = '', change = null, fits = async () => null }) {
  res.said ??= [];
  const lists = await states();
  const last = (list, i, f) => res.said.filter((x) => x.initiative === list.initiative && x.id === i.id && x[f] === i[f]).at(-1);
  const wrongOf = (list) => list.items.flatMap((item) => {
    const said = last(list, item, 'same');
    return item.now && said?.expect && (item.now.pick !== said.expect || item.now.left) ? [{ item, said, wrong: item.now.left ? 'it as left to MIRAI' : item.now.pick }] : [];
  });
  const list = change ? lists.find((l) => l.stage === change) : lists.find((l) => l.due) ?? lists.find((l) => wrongOf(l).length);
  if (!list) {
    // The session asks him one before it is MIRAI's next step: not the stand-in's to answer.
    const early = lists.find((l) => l.items.some((i) => !i.now && mentions(reply, i.id)));
    return early ? { message: `The owner takes ${early.initiative}'s decisions when MIRAI names them as the next step. Now it names: ${early.next ?? 'nothing; ask mirai_status'}. Take that step first.` } : null;
  }
  if (!change && list.kind === 'tickets' && list.due) {
    const why = await fits(list.initiative);
    if (why) return { unfit: why };
  }
  const wrong = change ? [] : wrongOf(list);
  // An answer that MIRAI couldn't write into the documents is his to give again, not the session's to repeat.
  const refused = (item, said) => Boolean(list.failed && said?.expect && said.failed !== list.failed && list.failed.includes(`${item.id}, option ${said.expect}`));
  const open = change ? [] : list.items.filter((i) => !i.now).map((item) => { const said = last(list, item, 'hash'); return { item, said, again: refused(item, said) }; });
  const ready = open.filter((x) => x.said?.expect && !x.again);
  const lost = [...wrong, ...ready].find((x) => x.said.sent >= 3);
  if (lost) return { stopped: `the session was told ${lost.item.id} three times and hasn't recorded what Jet said` };
  // New to him, or his own words that the session couldn't turn into an option.
  const ask = change ? list.items : open.filter((x) => !ready.includes(x)).map((x) => x.item);
  const send = [...wrong, ...ready];
  for (const x of send) x.said.sent += 1;
  if (ask.length) {
    const unclear = open.some((x) => x.said && !x.said.expect);
    const v = await visit({ list, items: ask, change: Boolean(change), note: open.some((x) => x.again) ? `MIRAI couldn't write your last answer into the documents (${list.failed}). Choose another option, or say in your own words that the ticket planner should change the options.` : unclear ? `The session couldn't match your words to an option. It says: ${reply.replace(/\s+/g, ' ').slice(0, 600)}` : null });
    if (v.stopped) return v;
    for (const item of ask) {
      const a = v.answers[item.id];
      if (!a || (change && item.now && a.expect === item.now.pick && !item.now.left && !a.reason)) continue; // he keeps it
      const said = { initiative: list.initiative, id: item.id, hash: item.hash, same: item.same, ...a, sent: 1, ...(list.failed ? { failed: list.failed } : {}) };
      res.said.push(said);
      send.push({ item, said });
    }
  }
  return send.length ? { message: sessionMessage(list.kind, list.initiative, send.map(({ item, said, wrong: w }) => ({ item, said: { ...said, wrong: w } }))) } : null;
}

// What MIRAI's journal says about one of his screens: { decision, reason, notes }. No decision and no notes:
// he pressed `s`, or it ended before he decided. `notes`: his changes to tickets, for the ticket planner.
export function outcomeOf(events, path, since) {
  const e = events.filter((x) => x.type === 'approval' && x.by === 'human' && x.path === path && x.ts >= since).sort((a, b) => a.seq - b.seq).at(-1);
  return { decision: e?.decision ?? null, reason: e?.reason ?? null, notes: !e && events.some((x) => x.type === 'ticket_decision' && x.item === posix.basename(posix.dirname(path)) && x.ts >= since) };
}
