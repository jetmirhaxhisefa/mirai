import { pathToFileURL } from 'node:url';

import { codeMap } from '../review/packet.js';
import { plain } from '../status/text.js';
import { rowCounts, testRows } from '../agent/tdd.js';

// Unit 51i (pilot F95, Jet 2026-12-06: "explain properly, step by step what to do, what to read,
// how to approve or not … and list the commands to write in terminal very separately and clear").
// One fixed block for a gate stop: what it is, what to read (a link that opens with a click, F84),
// what to check (from the plan itself), the rule, each command on its own line with the line you
// should see, and what comes next. No model: every line comes from the files.

const link = (path) => {
  try {
    return pathToFileURL(path).href;
  } catch {
    return path;
  }
};

// What to check in a plan, from its Test list and Code map. Lines, plain.
export function planChecks(planText) {
  const rows = testRows(planText ?? '');
  const map = codeMap(planText ?? '');
  const c = rowCounts(rows);
  const acs = [...new Set(rows.flatMap((r) => r.acs))];
  const out = [];
  out.push(`- Tests: ${rows.length} row(s): ${c.red} red (written first, must fail before the code), ${c.characterization} characterization, ${c.after} after${c.e2e ? `, ${c.e2e} e2e (Ivy's)` : ''}. Each acceptance criterion should have one: ${acs.length ? acs.join(', ') : 'none named'}.`);
  if (rows.length && c.red === 0 && c.characterization === 0) out.push('- No red test: nothing will be seen failing before the code. If the behaviour already exists, the ticket only adds tests that lock it in (pilot F104); say so, or ask for a red test.');
  const files = map.filter((m) => m.change !== 'read');
  if (files.length) out.push(`- Files it may change (${files.length}): ${files.slice(0, 12).map((m) => `${m.path} (${m.change})`).join(', ')}${files.length > 12 ? ', …' : ''}. Anything outside these stops the build.`);
  // Pilot F99: red tests in a file the code step must also edit run into the red lock.
  const redFiles = new Set(rows.filter((r) => r.kind === 'red' && r.path).map((r) => r.path));
  const both = map.filter((m) => m.change === 'change' && redFiles.has(m.path)).map((m) => m.path);
  if (both.length) out.push(`- Watch: red tests go into ${both.join(', ')}, which already exists. After the red step its lines are locked: if the code step has to edit anything in it (a stub, older tests), the build stops. Reject with "do all edits of that file in the red step; shared helpers in a support file" if so.`);
  if (/departure/i.test(planText ?? '')) out.push('- It names a departure from the technical note: read why, you sign a reason to accept it.');
  return out;
}

// The block for a plan waiting at its gate. `then`: the command that goes on after it.
export function planGateBlock({ ticket, planPath, planText, checkout = null }) {
  return [
    `What this is: ${ticket}'s plan, written by the developer agent, waits for your approval. Nothing is built until you approve it.`,
    '',
    `Read: ${planPath ? link(planPath) : `mirai show ${ticket} --full`}`,
    '',
    'Check:',
    ...planChecks(planText).map(plain),
    '',
    'Approve if the tests cover every criterion, the files are the ones you expect, and nothing surprises you. Otherwise reject it, with one line saying what to change: the next plan reads it.',
    '',
    'In your terminal (it needs your key):',
    `  1.  cd ${checkout ?? '<this project>'}`,
    `  2.  mirai approve ${ticket} --plan`,
    '      answer a to approve, or r to reject and give your line',
    `      you should see: approved: ${ticket}'s plan (signed …)   or   recorded: ${ticket}'s plan rejected …`,
    '',
    `Then, in your session: /mirai run ${ticket}   (or in your terminal: mirai run ${ticket})`,
    'It builds the tests first, then the code, then the review and QA, and stops again only if it needs you.',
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
    '',
    `Then, in your session: /mirai run ${ticket}`,
  ];
}

// The block for a run's stop at a gate, or '' (unit 51i). `store`: the open store.
export function gateBlockFor(stop, ticket, { store, readText }) {
  if (stop?.kind === 'gate-plan') {
    const path = `${store.dir}/tickets/${ticket}/plan.md`;
    return `\n${planGateBlock({ ticket, planPath: path, planText: readText(path), checkout: store.checkout }).join('\n')}\n`;
  }
  if (stop?.kind === 'gate-qa') return `\n${qaGateBlock({ ticket, checkout: store.checkout }).join('\n')}\n`;
  return '';
}
