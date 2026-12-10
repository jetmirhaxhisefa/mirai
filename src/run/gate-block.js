import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { codeMap } from '../review/packet.js';
import { plain } from '../status/text.js';
import { RED_LOCK_NOTE, noTestRows, redLocked, rowCounts, testRows } from '../agent/tdd.js';
import { readFrontmatter } from '../lint/frontmatter.js';
import { reviewNotes } from '../agent/review-notes.js';
import { isTestPath, qaCommandName, tableIn } from '../lint/checks.js';
import { scanMarkdown } from '../lint/markdown.js';
import { branchKeys } from '../sign/keys.js';
import { readJournal } from '../store/journal.js';

// Unit 51i (pilot F95, Jet 2026-12-06: "explain properly, step by step what to do, what to read,
// how to approve or not … and list the commands to write in terminal very separately and clear").
// One fixed block for a gate stop: what it is, what to read (a link that opens with a click, F84),
// what to check (from the plan itself), the rule, each command on its own line with the line you
// should see, and what comes next. No model: every line comes from the files.

// Unit 51n (pilot F117): the clause the Next line adds at a plan that fails the lint.
export const REJECT_ONLY_HOW = 'answer r: the plan fails the lint, so it can only be rejected';

const link = (path) => {
  try {
    return pathToFileURL(path).href;
  } catch {
    return path;
  }
};

// The plan's `tests` field is `required` (the default when it can't be read).
const testsRequired = (planText) => {
  try {
    return (readFrontmatter(planText ?? '')?.value?.tests ?? 'required') === 'required';
  } catch {
    return true;
  }
};

// What to check in a plan, from its Test list and Code map. Lines, plain.
// Unit 52 (52-31, F64): the plan's QA needs rows: { ac, needs, command, name }; none for "none".
export function qaNeeds(planText) {
  let body = String(planText ?? '');
  try {
    const fm = readFrontmatter(body);
    if (fm) body = fm.body;
  } catch {
    // the text as it is
  }
  const t = tableIn({ scan: scanMarkdown(body) }, 'QA needs');
  return (t?.rows ?? []).map((r) => ({ ac: String(r.cells.ac ?? '').replace(/`/g, '').trim(), needs: String(r.cells.needs ?? '').trim(), command: String(r.cells['a command like'] ?? '').trim() }))
    .filter((r) => r.ac && r.ac.toLowerCase() !== 'none').map((r) => ({ ...r, name: qaCommandName(r.command) }));
}

// `qaCommands`: the names of the integration branch's qa_command levels (null: not known, so no
// QA needs line is said).
export function planChecks(planText, { qaCommands = null } = {}) {
  const rows = testRows(planText ?? '');
  const map = codeMap(planText ?? '');
  const c = rowCounts(rows);
  const acs = [...new Set(rows.flatMap((r) => r.acs))];
  const out = [];
  out.push(`- Tests: ${rows.length} row(s): ${c.red} red (written first, must fail before the code), ${c.characterization} characterization, ${c.after} after${c.e2e ? `, ${c.e2e} e2e (Ivy's)` : ''}${c.no_test ? `, ${c.no_test} no-test` : ''}. Each acceptance criterion should have one: ${acs.length ? acs.join(', ') : 'none named'}.`);
  // Unit 51n (pilot F119): each no-test row, so you sign its reason knowingly (G1: such a plan is yours).
  const none = noTestRows(rows);
  for (const n of none) out.push(`- No test for ${n.acs.join(', ') || 'an unnamed AC'}: ${n.reason || 'no reason given'}. Approve only if it is a fact the review or the build checks (the diff, a search), not behaviour.`);
  if (rows.length && none.length === rows.length && testsRequired(planText)) out.push('- Watch: no AC has a test: check that none is behaviour.');
  const testOnly = rows.length > 0 && map.filter((m) => m.change !== 'read').every((m) => isTestPath(m.path));
  if (rows.length > none.length && !testOnly && c.red === 0 && c.characterization === 0) out.push('- No red test: nothing will be seen failing before the code. If the behaviour already exists, the ticket only adds tests that lock it in (pilot F104); say so, or ask for a red test.');
  const files = map.filter((m) => m.change !== 'read');
  // Unit 51k (pilot F110): a plan that changes no production code.
  if (testOnly) out.push('- Test-only: it changes no production code, so nothing can be red; the proof is the tests passing, the ticket\'s verify and the review. Check that each changed older test still tests what it did.');
  if (files.length) out.push(`- Files it may change (${files.length}): ${files.slice(0, 12).map((m) => `${m.path} (${m.change})`).join(', ')}${files.length > 12 ? ', …' : ''}. Anything outside these stops the build.`);
  // Pilot F99: red tests in a file the code step must also edit run into the red lock.
  const redFiles = new Set(rows.filter((r) => r.kind === 'red' && r.path).map((r) => r.path));
  const both = map.filter((m) => m.change === 'change' && redFiles.has(m.path)).map((m) => m.path);
  if (both.length) out.push(`- Watch: red tests go into ${both.join(', ')}, which already exists. After the red step its lines are locked: if the code step has to edit anything in it (a stub, older tests), the build stops. Reject if so; the reject suggests the note.`);
  if (/departure/i.test(planText ?? '')) out.push('- It names a departure from the technical note: read why, you sign a reason to accept it.');
  // Unit 52 (52-31): each QA need, said at the gate: a command that doesn't exist yet is a warning.
  if (Array.isArray(qaCommands)) {
    for (const q of qaNeeds(planText)) {
      if (!q.name) continue;
      if (qaCommands.includes(q.name)) out.push(`- QA checks ${q.ac} with \`${q.name}\``);
      else out.push(`- ${q.ac} needs a QA command like \`${q.name}\` (${q.needs || 'a state the app can\'t make'}). It doesn't exist yet: add it before the build (.mirai/config.toml, [[testing.levels]] with qa_command = true), commit it on the integration branch, then mirai redteam run (a short run, about 12 minutes). Otherwise QA parks it after the build.`);
    }
  }
  return out;
}

// The block for a plan waiting at its gate. `then`: the command that goes on after it.
// `note`: your last note on this ticket's plans (a rejection's or an unpark's reason), or null.
// Unit 51n (pilot F117): `lintProblems`, how many lint problems the plan has (0: none): such a plan
// can only be rejected, so step 2 says so.
export function planGateBlock({ ticket, planPath, planText, checkout = null, note = null, lintProblems = 0, qaCommands = null }) {
  return [
    `What this is: ${ticket}'s plan, written by the developer agent, waits for your approval. Nothing is built until you approve it.`,
    '',
    `Read: ${planPath ? link(planPath) : `mirai show ${ticket} --full`}`,
    '',
    // Unit 51k (pilot F111): the note this plan was asked to follow, so you can see whether it does.
    ...(note ? [`Your note for this plan: "${plain(note)}". Check that the plan follows it.`, ''] : []),
    'Check:',
    ...planChecks(planText, { qaCommands }).map(plain),
    '',
    'Approve if the tests cover every criterion, the files are the ones you expect, and nothing surprises you. Otherwise reject it, with one line saying what to change: the next plan reads it.',
    '',
    'In your terminal (it needs your key):',
    `  1.  cd ${checkout ?? '<this project>'}`,
    `  2.  mirai approve ${ticket} --plan`,
    lintProblems ? `      answer r (this plan fails the lint: ${lintProblems} problem(s); a is refused) and give your line` : '      answer a to approve, or r to reject and give your line',
    `      you should see: approved: ${ticket}'s plan (signed …)   or   recorded: ${ticket}'s plan rejected …`,
    '',
    // Unit 51o (F128): the run's Next line ends with what comes after ("…; then in your session:
    // /mirai run <T>"), so the block no longer says it too.
    'After your approval, the run builds the tests first, then the code, then the review and QA, and stops again only if it needs you.',
  ];
}

// The block for a QA pass waiting at its gate (gates.qa = "human").
export function qaGateBlock({ ticket, checkout = null }) {
  return [
    `What this is: ${ticket}'s QA passed; you asked to approve QA passes yourself (gates.qa = "human").`,
    '',
    `Read: mirai show ${ticket} --full   (each criterion with its evidence and screenshots)`,
    '',
    'Approve if every criterion was checked in the running app and the evidence shows it. Otherwise reject: the run stops there, and you send it back or drop it.',
    '',
    'In your terminal (it needs your key):',
    `  1.  cd ${checkout ?? '<this project>'}`,
    `  2.  mirai approve ${ticket} --qa`,
    '      answer a or r',
  ];
}

// The block for a run's stop at a gate, or '' (unit 51i). `store`: the open store.
// Your last signed note on a ticket's plans (unit 51k), or null.
export function lastPlanNote(store, ticket) {
  try {
    const { events } = readJournal(store, { keys: branchKeys(store.checkout, store.branch, store.gitEnv) });
    return reviewNotes(events, ticket).at(-1)?.text ?? null;
  } catch {
    return null;
  }
}

export function gateBlockFor(stop, ticket, { store, readText, note = undefined, lintProblems = () => 0, qaCommands = null }) {
  if (stop?.kind === 'gate-plan') {
    const path = `${store.dir}/tickets/${ticket}/plan.md`;
    return `\n${planGateBlock({ ticket, planPath: path, planText: readText(path), checkout: store.checkout, note: note === undefined ? lastPlanNote(store, ticket) : note, lintProblems: lintProblems(), qaCommands }).join('\n')}\n`;
  }
  if (stop?.kind === 'gate-qa') return `\n${qaGateBlock({ ticket, checkout: store.checkout }).join('\n')}\n`;
  return '';
}

// Unit 51k (pilot F110): the note a plan rejection should carry, or null: after a build stopped by the
// red lock (also once discarded), or for a plan whose red tests go into a file it also changes.
export function suggestedPlanNote(store, ticket, planText) {
  let last = null;
  try {
    last = JSON.parse(readFileSync(join(store.dir, 'tickets', ticket, 'build.json'), 'utf8'));
  } catch {
    last = null;
  }
  if (last && ['needs-you', 'discarded'].includes(last.outcome) && redLocked(last.floor)) return RED_LOCK_NOTE;
  if (planChecks(planText ?? '').some((l) => l.startsWith('- Watch: red tests go into'))) return RED_LOCK_NOTE;
  return null;
}
