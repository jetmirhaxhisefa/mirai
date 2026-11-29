import { randomBytes } from 'node:crypto';

import { mintLaunchToken } from '../agent/requests.js';
import { runAgent } from '../agent/run.js';
import { openStore } from '../store/home.js';
import { readJournal } from '../store/journal.js';

// `mirai doctor --smoke` (unit 47, Scope 3; Jet's decision 3): one tiny real launch through the
// real launcher, so a night finds a broken launch before its first ticket, not at it. Built on the
// usage probe's one-turn launch (src/run/drive.js, probeUsage): the verifier role (read-only, with
// MIRAI's MCP server), the report-summary step's light tier (Haiku), a fixed question that needs one
// file read and one MCP call. It passes only when all three hold:
//   - the launch ended ok: every check before it (the red team, the trust root, a clean tree) and
//     the init check of what Claude Code started (its model, tools, MCP server, settings);
//   - the MCP call landed: the journal has the agent's note from this launch, with the word;
//   - the answer is right: the word, which only the file holds (a fresh one each time).
// Logged as a launch like any other (its run-log line), under a run of its own.

export const SMOKE_FILE = 'smoke.txt';
export const SMOKE_PREFIX = 'doctor smoke:';
const MAX_TURNS = 6;

export const smokePrompt = () => [
  'This is MIRAI\'s smoke check: three steps, nothing else.',
  `1. The input folder holds ${SMOKE_FILE}; read it with the Read tool. It holds one word.`,
  `2. Call mcp__mirai__log_event with type "note" and the message "${SMOKE_PREFIX} " followed by that word.`,
  '3. Reply with only that word.',
].join('\n');

// The agent's notes from one launch, from the journal: the MCP server writes them (log_event).
export function launchNotes({ cwd, env, launchId }) {
  const store = openStore({ cwd, env });
  return readJournal(store).events.filter((e) => e.type === 'note' && e.by === 'agent' && e.launch_id === launchId).map((e) => e.message);
}

// { pass, launchId, outcome, why, checks: { launch, read, mcp, answer } }. `launch` is runAgent,
// `notes` launchNotes, `launchOptions` the stand-ins tests give a launch (claude, status, check).
export async function runSmoke({ cwd, env, launch = runAgent, notes = launchNotes, launchOptions = {}, word = `w${randomBytes(5).toString('hex')}` }) {
  let r;
  try {
    r = await launch({
      cwd, env, launchToken: mintLaunchToken(), role: 'verifier', step: 'report-summary', item: 'run', maxTurns: MAX_TURNS,
      prompt: smokePrompt(), inputs: { [SMOKE_FILE]: `${word}\n` },
      ...(launchOptions.claude ? { claude: launchOptions.claude } : {}), ...(launchOptions.status ? { status: launchOptions.status } : {}), ...(launchOptions.check ? { check: launchOptions.check } : {}),
    });
  } catch (err) {
    // Refused before it started: what refused it is the finding.
    return { pass: false, launchId: null, outcome: 'refused', why: String(err.message ?? err).slice(0, 400), hint: err.hint ?? null, checks: { launch: false, read: false, mcp: false, answer: false } };
  }
  const calls = new Map((r.line?.tool_calls ?? []).map((c) => [c.tool, c.n]));
  let landed = [];
  try {
    landed = notes({ cwd, env, launchId: r.launchId });
  } catch {
    landed = [];
  }
  const checks = {
    launch: r.outcome === 'ok',
    read: (calls.get('Read') ?? 0) > 0,
    mcp: (calls.get('mcp__mirai__log_event') ?? 0) > 0 && landed.some((m) => typeof m === 'string' && m.includes(word)),
    answer: typeof r.text === 'string' && r.text.length <= 200 && r.text.includes(word),
  };
  const failed = Object.entries(checks).filter(([, v]) => !v).map(([k]) => k);
  const what = { launch: `the launch ended ${r.outcome}${r.why ? `: ${r.why}` : ''}`, read: `it didn't read ${SMOKE_FILE}`, mcp: 'the MCP call (log_event) didn\'t land in the journal', answer: 'its answer wasn\'t the word in the file' };
  return { pass: failed.length === 0, launchId: r.launchId ?? null, outcome: r.outcome, why: failed.length ? failed.map((k) => what[k]).join('; ').slice(0, 600) : null, checks };
}
