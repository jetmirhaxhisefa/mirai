import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { EXIT } from '../exit-codes.js';
import { MiraiError } from '../errors.js';
import { checkTicketArg, confirmByTyping } from '../human-move.js';
import { createPrompter, viaOf } from '../tty.js';
import { setKey } from '../../config/edit.js';
import { plain } from '../../status/text.js';
import { openStore } from '../../store/home.js';
import { appendEvent, readJournal } from '../../store/journal.js';
import { startLineOf } from '../../run/start-signature.js';
import { decisionSigner } from '../../sign/signer.js';
import { autonomyOf, projectAutonomy, whoAllowed } from '../../run/autonomy.js';
import { snapshot, trustedConfig } from '../../trust/snapshot.js';

// mirai autonomous [on | off] (unit 55, 55-12; Jet, Q-4 B): your standing opt-in to automatic plan
// approval in this project, a personal setting the project allows.
// - `on`: your terminal, your typed key, as an approval: `[autonomy] on = true` in your global config
//   (the file's other lines kept) and a signed `autonomy_set` line (a decision). Refused when the
//   project doesn't allow it (autonomous_allowed). From your session it answers with the terminal
//   command (a gate, D-34) and writes nothing.
// - `off`: clears both; no key (it only takes autonomy away); works from your session too.
// - `off <EPIC>` (58j, T2): withdraws that epic's start signature (src/run/start-signature.js); no key.
// - no argument: the state and why, and who allowed it (55-54).

const CONFIRM = 'autonomous';

const globalFile = (env) => join(env.HOME, '.config', 'mirai', 'config.toml');

// The global config with `[autonomy] on` set (true) or removed (null), other lines kept.
export function writePersonalAutonomy(env, value) {
  const file = globalFile(env);
  let text = '';
  try {
    text = readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  let { text: next, changed } = setKey(text, { table: 'autonomy', key: 'on', value, source: '~/.config/mirai/config.toml' });
  // Off: a table left with nothing in it goes too (the file reads as before `on`).
  if (value === null) next = next.replace(/\n*^\[autonomy\][ \t]*\n(?:[ \t]*\n)*(?=\[|$(?![\s\S]))/m, '\n');
  if (!changed && value === null) return false;
  mkdirSync(join(env.HOME, '.config', 'mirai'), { recursive: true, mode: 0o700 });
  writeFileSync(file, next, { mode: 0o600 });
  return true;
}

// The `tdd: after` note (55-20): such a project gets no automatic approvals.
function tddNote(io) {
  try {
    return trustedConfig(snapshot({ cwd: io.cwd, env: io.env })).testing?.tdd === 'after' ? 'note: this project sets testing.tdd = "after", so its plans have no red row and always wait for you (F104): autonomy approves nothing here' : null;
  } catch {
    return null;
  }
}

// The start signatures that still count: the latest of each epic, on, its epic not merged.
function liveStarts(store) {
  const { events } = readJournal(store);
  const epics = [...new Set(events.filter((e) => e.type === 'autonomy_set' && e.epic !== undefined).map((e) => e.epic))];
  return epics.map((x) => startLineOf(events, x)).filter((l) => l.on === true && !events.some((e) => e.type === 'epic_merged' && e.epic === l.epic));
}

function status(io, store) {
  const a = autonomyOf({ store, env: io.env });
  io.stdout.write(`autonomy: ${a.on ? 'on' : 'off'}: ${a.why}\n`);
  const who = a.allowed || projectAutonomy(store).allowed ? whoAllowed(store) : null;
  if (who) io.stdout.write(`  the project allows it: autonomous_allowed set by ${plain(who.author)} in ${who.commit.slice(0, 12)} (${who.date})\n`);
  if (a.optIn) io.stdout.write(`  your opt-in: key ${a.optIn.keyId}, ${String(a.optIn.ts).slice(0, 10)} (journal line ${a.optIn.seq})\n`);
  for (const l of liveStarts(store)) io.stdout.write(`  start signature: ${plain(l.epic)}, ${l.tickets.length} ticket(s), covers ${l.reasons.join(', ')} (journal line ${l.seq}; it ends at the epic's merge, or: mirai autonomous off ${plain(l.epic)})\n`);
  const n = tddNote(io);
  if (n) io.stdout.write(`${n}\n`);
  io.stdout.write(`Next: ${a.on ? 'mirai run --plan <epic> shows what a run would approve; mirai autonomous off turns it off' : a.missing === 'project' ? 'set autonomous_allowed = true in .mirai/config.toml on the integration branch (a protected path), then mirai autonomous on' : 'mirai autonomous on (your terminal)'}\n`);
  return EXIT.OK;
}

export default {
  name: 'autonomous',
  summary: 'Your standing opt-in to automatic plan approval here (on, off, or the state)',
  usage: 'mirai autonomous [on | off [EPIC]]',
  positionals: { min: 0, max: 2 },
  options: {},
  async run(args, io) {
    const [what, epic] = args.positionals;
    if (epic !== undefined && what !== 'off') throw Object.assign(new MiraiError('an epic goes with off: it ends that epic\'s start signature', EXIT.USAGE), { code: 'usage' });
    if (epic !== undefined) checkTicketArg(epic);
    if (what !== undefined && !['on', 'off'].includes(what)) throw Object.assign(new MiraiError(`mirai autonomous takes on or off, not "${plain(what).slice(0, 20)}"`, EXIT.USAGE), { code: 'usage' });
    const store = openStore({ cwd: io.cwd, env: io.env });
    if (what === undefined) return status(io, store);
    const via = viaOf(io, `mirai autonomous ${what}`, `autonomous ${what}`);
    // Unit 58j (T2): the start signature of one epic, withdrawn (no key: it only takes autonomy away).
    if (what === 'off' && epic !== undefined) {
      const line = startLineOf(readJournal(store).events, epic);
      if (line?.on !== true) throw Object.assign(new MiraiError(`${epic} has no start signature here`, EXIT.BLOCKED), { code: 'no-start', hint: 'mirai autonomous' });
      appendEvent(store, { type: 'autonomy_set', by: 'script', on: false, repo_id: store.repoId, epic: line.epic });
      io.stdout.write(`${line.epic}: your start signature is withdrawn; its plans wait for you as before, those MIRAI approved and hasn't built yet too\n`);
      return EXIT.OK;
    }
    if (what === 'off') {
      const wrote = writePersonalAutonomy(io.env, null);
      appendEvent(store, { type: 'autonomy_set', by: 'script', on: false, repo_id: store.repoId });
      io.stdout.write(`autonomy: off${wrote ? ' ([autonomy] on removed from ~/.config/mirai/config.toml)' : ''}; every plan waits for you from now on, those MIRAI approved and hasn't built yet too\n`);
      return EXIT.OK;
    }
    // `on` is a gate: your terminal only.
    if (via === 'session') {
      io.stdout.write('turning autonomy on is your decision, signed with your key: in your terminal, run:\n  mirai autonomous on\nnothing was written\n');
      return EXIT.NEEDS_HUMAN;
    }
    const p = projectAutonomy(store);
    if (!p.allowed) throw Object.assign(new MiraiError('this project doesn\'t allow autonomy', EXIT.BLOCKED), { code: 'not-allowed', hint: 'autonomous_allowed = true in .mirai/config.toml, committed on the integration branch (a protected path)' });
    if (p.gatesHuman) throw Object.assign(new MiraiError('this project sets gates.plan = "human", which turns automatic plan approval off', EXIT.BLOCKED), { code: 'not-allowed', hint: 'take gates.plan out of .mirai/config.toml on the integration branch' });
    io.stdout.write('autonomy on: from now on, a plan the always-wait list doesn\'t hold is approved automatically, by MIRAI\'s machine key, recorded under your key. High risk, protected paths, new dependencies, changed tests, install scripts, no red row, a tech-note departure and a re-plan after your rejection still wait for you.\n');
    const n = tddNote(io);
    if (n) io.stdout.write(`${n}\n`);
    const prompter = createPrompter(io);
    try {
      const signer = await decisionSigner(io, store, { prompter, ticket: CONFIRM, confirm: confirmByTyping });
      writePersonalAutonomy(io.env, true);
      const seq = appendEvent(store, { type: 'autonomy_set', by: 'human', on: true, repo_id: store.repoId, key_id: signer.keyId }, { signer });
      io.stdout.write(`autonomy: on (signed with ${signer.keyId}, journal line ${seq}); [autonomy] on = true in ~/.config/mirai/config.toml\n`);
      const a = autonomyOf({ store, env: io.env });
      if (!a.on) io.stdout.write(`note: it isn't on yet: ${a.why}\n`);
      io.stdout.write('Next: mirai run --plan <epic>, then mirai run <epic>\n');
      return EXIT.OK;
    } finally {
      prompter.close();
    }
  },
};
