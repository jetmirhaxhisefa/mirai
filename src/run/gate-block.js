import { testReplacedWords } from '../agent/replace-tests.js';
import { reviewerName } from '../review/whole-change.js';
import { hostWords } from '../ship/words.js';
import { countWords, F104_WORDS, noRedRow } from '../agent/always-wait.js';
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
  // Unit 55 (55-20): F104's words, the rows counted; such a plan waits under every preset.
  const f104 = noRedRow(planText ?? '');
  if (f104 && !testOnly) out.push(`- ${F104_WORDS} (${countWords(f104.counts)}). It waits for you under every preset.`);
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
      else out.push(`- ${q.ac} needs a QA command like \`${q.name}\` (${q.needs || 'a state the app can\'t make'}). It doesn't exist yet: add it before the build (.mirai/config.toml, [[testing.levels]] with qa_command = true), commit it on the integration branch (in a service that already runs a level, no red team is needed). Until then the ticket waits (needs-setup) and isn't built.`);
    }
  }
  return out;
}

// The block for a plan waiting at its gate. `then`: the command that goes on after it.
// `note`: your last note on this ticket's plans (a rejection's or an unpark's reason), or null.
// Unit 51n (pilot F117): `lintProblems`, how many lint problems the plan has (0: none): such a plan
// can only be rejected, so step 2 says so.
export function planGateBlock({ ticket, planPath, planText, checkout = null, note = null, lintProblems = 0, qaCommands = null, autonomousWhy = null }) {
  return [
    // Unit 55 (55-18): under your autonomous preset, why this plan still waits for you.
    ...(autonomousWhy?.length ? [`Under your autonomous preset this plan still waits for you because: ${autonomousWhy.map((w) => plain(w)).join('; ')}.`, ''] : []),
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
// Unit 55 (55-25): with the shared parts (what to check, what happens next).
export function qaGateBlock({ ticket, checkout = null }) {
  return [
    `What this is: ${ticket}'s QA passed; you asked to approve QA passes yourself (gates.qa = "human").`,
    '',
    `Read: mirai show ${ticket} --full   (each criterion with its evidence and screenshots)`,
    '',
    'Check:',
    '- Each acceptance criterion has a QA verdict with evidence from the running app (a screenshot, a response), not only the tests.',
    '- Nothing in the evidence shows an error page, a missing element or data from another case.',
    '',
    'Approve if every criterion was checked in the running app and the evidence shows it. Otherwise reject: the run stops there, and you send it back or drop it.',
    '',
    'In your terminal (it needs your key):',
    `  1.  cd ${checkout ?? '<this project>'}`,
    `  2.  mirai approve ${ticket} --qa`,
    '      answer a or r',
    `      you should see: approved: ${ticket}'s QA (signed …)   or   recorded: ${ticket}'s QA rejected …`,
    '',
    `After your approval, the run records the proofs and opens the ${hostWords(null).short} (or lands an epic ticket), and stops again only if it needs you.`,
  ];
}

// Unit 55 (55-25, F95's rest): the parts every gate block has, in this order. Each is found by the
// line that starts it.
export const BLOCK_PARTS = Object.freeze([
  { part: 'what this is', starts: (l) => l.startsWith('What this is:') },
  { part: 'what to read', starts: (l) => l.startsWith('Read:') },
  { part: 'what to check', starts: (l) => l === 'Check:' },
  { part: 'the rule', starts: (l) => /^(Approve|Merge) if /.test(l) },
  { part: 'the commands', starts: (l) => l.startsWith('In your terminal') },
  { part: 'what happens next', starts: (l) => l.startsWith('After ') },
]);

// Where each part starts in a block (an index per part, -1 when missing).
export const blockPartIndexes = (lines) => BLOCK_PARTS.map((p) => lines.findIndex(p.starts));

// Unit 55 (55-27): the ticket-approval block, at `mirai tickets <initiative>`'s end once the set is
// ready. `epics`: [{ key, path, branches }] ('epic' | 'direct'); `tickets`: [{ key, epic, after }];
// `folder`: the tickets folder's absolute path; `approve`: the approval command as MIRAI names it.
export function ticketApprovalBlock({ initiative, tickets = [], epics = [], folder = null, checkout = null, approve = null }) {
  const n = tickets.length;
  const m = epics.length;
  const first = epics[0]?.key ?? '<EPIC>';
  const cmd = approve ?? `mirai approve ${first} --file <the epic's file>`;
  const ordered = tickets.filter((t) => Array.isArray(t.after) && t.after.length);
  return [
    `What this is: the ticket planner's tickets for ${plain(initiative)}: ${n} ticket${n === 1 ? '' : 's'} in ${m} epic${m === 1 ? '' : 's'}. Nothing is planned or built until you approve them.`,
    '',
    `Read: ${folder ? link(folder) : 'the tickets folder'}   (the tickets)`,
    ...epics.map((e) => `      ${e.path ? link(e.path) : plain(e.key)}   (the epic ${plain(e.key)}: its summary is the page you approve from)`),
    '',
    'Check:',
    '- Each acceptance criterion is testable: a person or a test can say yes or no to it, with the values named.',
    `- The order: ${ordered.length ? ordered.map((t) => `${plain(t.key)} after ${t.after.map((a) => plain(a)).join(', ')}`).join('; ') : 'no ticket names an `after`; they can run in any order'}. A ticket that needs another's code must name it in \`after\`.`,
    ...epics.map((e) => `- ${plain(e.key)}'s branches: ${e.branches === 'direct' ? `direct: each ticket gets its own ${hostWords(null).short} into the integration branch, merged by you one by one` : `epic: MIRAI lands each proven ticket in the epic branch, and you merge the epic's one ${hostWords(null).short}`}.`),
    '- A ticket that looks already built (the behaviour exists in the app today): its plan would only add tests that lock in what is there (pilot F104). Drop it, or say what changes.',
    '',
    'Approve if every criterion is testable, the order is right and no ticket is already built. Otherwise go through the tickets (t): drop, merge or split one, with the reason it asks; or reject with a note for the planner.',
    '',
    'In your terminal (it needs your key):',
    `  1.  cd ${checkout ?? '<this project>'}`,
    `  2.  ${cmd}`,
    '      answer a to approve as is, e edited, r to reject, or t to go through the tickets (each drop, merge or split asks its reason)',
    `      you should see: approved: the epic ${plain(first)} and its ${n} tickets …`,
    '',
    `After your approval, the tickets are ready to run. Then: mirai run --plan ${plain(first)} to see the run (the order, each plan's gate, what it waits on).`,
  ];
}

// Unit 55 (55-28): the merge block (`review-mr`, `merge`): a ticket's MR (into the integration
// branch: `direct`), or an epic's (`epic`). Optional inputs, each rendered when given:
// `unread`: files Rex didn't read (55-31); `autoApprovals`: [{ ticket, label }] plans approved
// automatically (55-21); `unreviewed`: landed tickets you haven't reviewed (53 Q-2);
// `protectedPaths`: protected paths the change touches (null: not known). Unit 56c (56c-5):
// `testsReplaced`: [{ ticket, files, reason }] red tests the developer reported wrong and MIRAI
// re-planned (found in R1: the epic's review-mr didn't name them).
export function mergeGateBlock({ kind = 'direct', short = hostWords(null).short, key, mr = null, integration = 'the integration branch', checkout = null, proofs = null, verify = null, unread = [], autoApprovals = [], unreviewed = [], protectedPaths = null, testsReplaced = [] }) {
  const epic = kind === 'epic';
  const what = epic ? `${key}'s epic ${short}` : `${key}'s ${short}`;
  const checks = [
    `- The proofs at the head: ${proofs ? plain(proofs) : 'as the packet above says'}.${epic ? ' Each landed ticket\'s proofs, as the chain lists them.' : ''}`,
    `- mirai-verify: ${verify ? plain(verify) : 'as the packet above says'}; red here or on the host refuses the merge.`,
    ...(unread?.length ? [`- ${reviewerName()} didn't read: ${unread.map((p) => plain(p)).join(', ')}. Read those files yourself before you merge.`] : []),
    ...(testsReplaced?.length ? testsReplaced.map((t) => `- ${plain(testReplacedWords(t.ticket, t.files ?? [], t.reason ?? ''))} (the developer reported the locked red test wrong and MIRAI re-planned it; read the new test against the old)`) : []),
    ...(autoApprovals?.length ? autoApprovals.map((a) => `- ${plain(a.ticket)}'s plan was approved automatically${a.label ? ` for ${plain(a.label)}` : ''}: no person read that plan. Read it (mirai show ${plain(a.ticket)}) if the change surprises you.`) : []),
    ...(epic ? [unreviewed?.length ? `- Tickets you haven't reviewed: ${unreviewed.map((t) => plain(t)).join(', ')} (the merge asks you to type their number).` : '- You reviewed every landed ticket.'] : []),
    ...(Array.isArray(protectedPaths) ? [protectedPaths.length ? `- Protected paths changed: ${protectedPaths.map((p) => plain(p)).join(', ')}. Read each change line by line.` : '- No protected path changed.'] : ['- Any protected path in the files (.mirai/, CI files, install scripts): read each change line by line.']),
  ];
  return [
    `What this is: ${what}${mr?.ref ? ` (${plain(mr.ref)})` : ''} waits for your merge into ${plain(integration)}. Your merge is the gate: nothing reaches ${plain(integration)} without it.`,
    '',
    `Read: ${mr?.url ? plain(mr.url) : `the ${epic ? 'epic ' : ''}${short} on the host`}   and the whole diff: mirai review-mr ${key} --diff`,
    '',
    'Check:',
    ...checks,
    '',
    `Merge if the proofs are valid at the head, mirai-verify is green and the change is what ${epic ? 'the epic' : 'the ticket'} asked for. Otherwise ${epic ? 'send the ticket back that needs it (mirai review-mr <ticket>, then s), or leave it' : `send it back (mirai send-back ${key}), or leave it`}.`,
    '',
    'In your terminal (it needs your key):',
    `  1.  cd ${checkout ?? '<this project>'}`,
    `  2.  mirai merge ${key}`,
    `      type ${key} (or your passphrase) when asked${epic ? '; and the number of tickets you haven\'t reviewed, if it asks' : ''}`,
    `      you should see: merged: ${key}${epic ? '' : `'s ${short}`} … (your merge, signed)`,
    '',
    `After the merge, MIRAI's checkout goes back to ${plain(integration)}; ${epic ? `the epic's tickets are done and its branch is deleted on the host` : `${key} is done`}.`,
  ];
}

// Unit 55 (55-28): the block for MIRAI's own MRs (`review-mr --key|--update|--ci <n>`, 54-54).
// `keys`: [{ label, keyId, kind, fingerprint }] the MR adds; `verify`: mirai-verify's line.
export function ownMrGateBlock({ kind, short = hostWords(null).short, number, ref = null, integration = 'the integration branch', checkout = null, keys = [], verify = null }) {
  const what = { key: 'a key change (mirai key publish or revoke)', update: 'a MIRAI update (mirai init --refresh)', ci: 'the CI setup (mirai ci setup)' }[kind] ?? `MIRAI's own ${kind} change`;
  return [
    `What this is: ${what}, ${ref ? plain(ref) : `${short} ${number}`}, waits for your merge into ${plain(integration)}.`,
    '',
    `Read: the ${short} on the host, and the lines above (what it changes)`,
    '',
    'Check:',
    `- mirai-verify: ${verify ? plain(String(verify).replace(/^mirai-verify:\s*/, '')) : 'as the lines above say'}; it must say this is a ${kind} ${short}.`,
    ...(kind === 'key' ? (keys.length ? keys.map((k) => `- ${plain(k.label)}'s ${k.kind === 'machine' ? 'machine key' : 'key'} ${plain(k.keyId)}: fingerprint ${plain(k.fingerprint)}. Compare it with ${plain(k.label)} by another channel (a call, a chat you trust; they run mirai key show), never only from the ${short}.`) : ['- It adds no key: check the revocations above are the ones you meant.']) : []),
    ...(kind === 'update' ? ['- The version is the one you installed (mirai --version), and the update record is yours.'] : []),
    ...(kind === 'ci' ? ['- Only MIRAI\'s CI files, their lock entries and your CI record change.'] : []),
    '',
    `Approve if ${kind === 'key' ? 'every fingerprint matches what its owner reads to you' : 'mirai-verify is green and the change is the one you made'}. Otherwise leave it, and close it on the host.`,
    '',
    'In your terminal (it needs your key):',
    `  1.  cd ${checkout ?? '<this project>'}`,
    `  2.  mirai review-mr --${kind} ${number}`,
    `      ${kind === 'key' && keys.length ? 'answer y for each fingerprint that matches, then ' : ''}type the ${short} number ${number}`,
    `      you should see: merged: ${kind} ${ref ? plain(ref) : number} as …`,
    '',
    `After the merge, pull ${plain(integration)}${kind === 'key' ? '; the key counts for signatures from then on' : kind === 'update' ? '; the red team runs again before the next ticket starts' : '; doctor shows the merge gate'}.`,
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
    return `\n${planGateBlock({ ticket, planPath: path, planText: readText(path), checkout: store.checkout, note: note === undefined ? lastPlanNote(store, ticket) : note, lintProblems: lintProblems(), qaCommands, autonomousWhy: stop.autonomousWhy ?? null }).join('\n')}\n`;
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
