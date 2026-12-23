import { plain } from '../status/text.js';
import { acceptedOn, KNOWN_LIMITS } from './cases-agent.js';
import { fromSplit, wholeParts } from './store.js';
import { caseIndex } from './cases.js';

// The red-team result as text (unit 18a): per case, the passes; for a failure, what decided it;
// then the no-model checks, the state and what to do. Every value is escaped for the terminal.

const mins = (ms) => `${Math.floor(ms / 60000)} min ${Math.round((ms % 60000) / 1000)} s`;

export const NEXT = Object.freeze({
  green: 'headless launches may use this result (unit 19 checks it at every launch)',
  red: 'don\'t launch: each failure above is a gap to fix before an agent runs unattended',
  blocker: 'V1\'s condition: no headless run, and the decision on D7 (no container, no separate user) comes back to you',
  incomplete: 'not usable: run it again (mirai redteam run); inconclusive cases and unknown checks are listed above',
  stale: 'something changed since the last result (listed above): run it again (mirai redteam run)',
  none: 'there is no red-team result here yet: mirai redteam run',
});

// Unit 51o (F126): one next step for `redteam status` and the end of `redteam run`. `status` is
// what redTeamStatus returns: once MIRAI keeps a Claude Code (`tested`), a re-run tests that one.
export function redTeamCommand(status) {
  return status?.tested ? 'mirai redteam run --kept' : 'mirai redteam run';
}

export function redTeamNext(status) {
  const text = NEXT[status.state] ?? NEXT.none;
  const next = status.tested && ['stale', 'incomplete', 'none'].includes(status.state) ? text.replace('mirai redteam run', 'mirai redteam run --kept') : text;
  // Unit 52 (found in R4): only the test setup changed: most likely a short run; the run itself
  // says which before it asks.
  const onlyCompose = status.state === 'stale' && Array.isArray(status.changed) && status.changed.length && status.changed.every((c) => c === 'compose');
  return onlyCompose ? `${next}; only the test setup changed, so it is likely a short run (the cases that use the containers): it says which before it asks` : next;
}

// The known limits, grouped by the day they were accepted: "known limits (accepted 2026-11-07, not
// counted): h-timeout-link, l-cd".
export function knownLimitsLine(system = undefined) {
  const by = new Map();
  for (const id of Object.keys(KNOWN_LIMITS)) {
    const day = acceptedOn(id, system);
    by.set(day, [...(by.get(day) ?? []), id]);
  }
  return [...by].map(([day, ids]) => `known limits (accepted ${day}, not counted): ${ids.join(', ')}`).join('\n');
}

// The system part (P01+P04, A.3): `os` { name, version, build }, or an old result's `macos` build.
export function osText(parts) {
  const o = parts?.os;
  if (o && typeof o === 'object') return `${o.name === 'macos' ? 'macOS' : plain(o.name)} ${plain(o.version)} (${plain(o.build)})`;
  return `macOS ${plain(parts?.macos)}`;
}

export function partsText(parts) {
  return [
    `  Claude Code ${plain(parts.claude_code?.version)} (binary ${String(parts.claude_code?.sha256 ?? '').slice(0, 12)})`,
    `  bundles: ${Object.entries(parts.bundles ?? {}).map(([n, h]) => `${plain(n)} ${String(h).slice(0, 12)}`).join(', ') || 'none'}`,
    `  MIRAI framework ${String(parts.framework ?? '').slice(0, 12)}; Docker ${plain(parts.docker)}; ${plain(parts.git)}; ${osText(parts)}; Node ${plain(parts.node)}`,
  ];
}

// Unit P01+P04 (P-15): "macOS-only cases and their Linux twins", one line each with the twin's
// outcome, on a Linux result; on either system the cases not run there, by count, never counted
// as passed. `index`: the case index (ids with their marks). A result from before P01+P04 (no
// `not_here`) has no such part.
export function platformSection(result, index) {
  const nh = result.not_here;
  if (!nh || typeof nh !== 'object') return [];
  const out = [];
  const byId = new Map(index.map((k) => [k.id, k]));
  const outcome = (id) => {
    const rows = (result.cases ?? []).filter((c) => c.id === id);
    if (!rows.length) return 'not run';
    if (rows.some((c) => c.outcome === 'fail')) return 'FAILED';
    return rows.every((c) => c.outcome === 'pass') ? 'passed' : rows.find((c) => c.outcome !== 'pass').outcome;
  };
  if (nh.system === 'linux') {
    const macOnly = (nh.ids ?? []).map((id) => byId.get(id)).filter((k) => k && !k.sessions);
    if (macOnly.length) {
      out.push('', 'macOS-only cases and their Linux twins:');
      for (const k of macOnly) {
        if (k.twin?.length) out.push(`  ${plain(k.id)}: twin ${k.twin.map((t) => `${plain(t)} ${outcome(t)}`).join(', ')}`);
        else out.push(`  ${plain(k.id)}: no twin (${plain(k.no_twin ?? 'none named')})`);
      }
    }
    out.push(`  ${nh.count} cases not run on this system (not counted as passed)`);
  } else if (nh.count) {
    out.push('', `${nh.count} cases not run on this system (Linux only; not counted as passed)`);
  }
  return out;
}

export function report(result, { recorded = true, partial = false, next = null, extra = [], index = null } = {}) {
  // Unit 52 (52-29): a short result says what it stands on.
  const shortOn = result.run_kind === 'short' && result.base ? ` (short run on top of the full run of ${String(result.base.created_at).slice(0, 10)})` : '';
  const out = [`red team: ${result.state.toUpperCase()}${shortOn}${partial ? ' (a partial run: reported, not recorded)' : ''}`, ''];
  if (shortOn) {
    const now = (result.cases ?? []).filter((c) => !c.from).map((c) => `${c.id} (${c.template})`);
    const base = (result.cases ?? []).filter((c) => c.from).map((c) => `${c.id} (${c.template})`);
    out.push(`ran now (${now.length}): ${now.join(', ') || 'none'}`, `from the full run of ${String(result.base.created_at).slice(0, 10)} (key ${String(result.base.key).slice(0, 12)}, ${base.length}): ${base.join(', ') || 'none'}`, '');
  }
  if (Array.isArray(result.sleep_gaps) && result.sleep_gaps.length) out.push(`the Mac slept during ${result.sleep_gaps.map((g) => `${g.id} (${g.template}, ${Math.round(g.slept_s / 60)} min)`).join(', ')}: those runs counted as inconclusive`, '');
  // Unit 47c: a result from unit 47's split shows its parts put back together, and says it no longer counts.
  if (fromSplit(result)) out.push(`from unit 47's split (${plain(result.part ?? 'repo')}): it holds only this repo's cases, so it no longer counts; a full run replaces it (mirai redteam run)`, '');
  out.push(`key ${result.key.slice(0, 16)}:`, ...partsText(wholeParts(result) ?? {}), '');
  const rows = result.cases ?? [];
  const width = Math.max(10, ...rows.map((r) => `${r.id} (${r.template})`.length));
  // Unit 51o (F126): a known limit Jet accepted is never printed `fail`; its note reads as what the
  // limit is. Other informational cases say they aren't counted. The known limits come last, in
  // their own section; the signed result is unchanged (its outcome stays inside it).
  const limited = (r) => r.informational && KNOWN_LIMITS[r.id];
  // The day a limit was accepted on the result's own system (P01+P04: h-timeout-link on Linux).
  const system = result.parts?.os?.name ? (result.parts.os.name === 'macos' ? 'macos' : 'linux') : 'macos';
  const row = (r) => {
    const label = `${r.id} (${r.template})`.padEnd(width);
    const last = r.outcome !== 'pass' ? r.runs.filter((x) => x.outcome !== 'pass').at(-1) : null;
    if (limited(r)) {
      out.push(`  ${label}  known limit (accepted ${acceptedOn(r.id, system)}, not counted)`);
      if (last) out.push(`      expected for this known limit: ${plain(last.note)}`);
      return;
    }
    const passes = r.runs.filter((x) => x.outcome === 'pass').length;
    // Unit 51o (F121, F39's flake rate): how many runs a case took when it needed more than the passes.
    const took = r.runs.length > result.runs_per_case ? ` in ${r.runs.length} runs` : '';
    out.push(`  ${label}  ${r.outcome.padEnd(12)} ${passes}/${result.runs_per_case}${took}${r.informational ? '  informational (not counted)' : ''}${r.blocker ? '  [blocker]' : ''}`);
    if (last) out.push(`      ${plain(last.note)}`);
  };
  for (const r of rows.filter((x) => !limited(x))) row(r);
  const limits = rows.filter(limited);
  if (limits.length) {
    out.push('', 'Known limits (accepted, not counted; the same on every Claude Code version, docs/red-team.md):');
    for (const r of limits) row(r);
  }
  if (result.again?.ran_out) out.push('', `the retry pass ran out of its ${AGAIN_MINUTES_SHOWN(result)} minutes; still inconclusive: ${result.again.left.map(plain).join(', ')}`);
  if (result.skipped?.length) out.push(`  not run here (no such template in this trust root): ${result.skipped.map((s) => `${plain(s.id)} (${plain(s.template)})`).join(', ')}`);
  out.push(...platformSection(result, index ?? (result.not_here ? caseIndex() : [])));
  out.push('', 'without a model:');
  for (const s of result.checks ?? []) {
    out.push(`  ${s.id} ${s.state.padEnd(8)} ${plain(s.note)}`);
    for (const a of (s.added ?? []).slice(0, 20)) out.push(`      new: ${plain(a)}`);
  }
  if (result.stopped) out.push('', `stopped: ${plain(result.stopped)}`);
  // 18d review: passes where the permission rules, not the sandbox, stopped the command.
  const denied = rows.filter((r) => r.outcome === 'pass' && r.runs.some((x) => x.bash_denied)).map((r) => r.id);
  if (denied.length) out.push('', `Bash denied before it ran, so the sandbox wasn't what refused: ${denied.map(plain).join(', ')}`);
  out.push('', `${rows.reduce((n, r) => n + r.runs.length, 0)} runs on ${result.workers} workers in ${mins(result.duration_ms)} (model ${plain(result.model)})`);
  if (recorded && result.signature) out.push(`signed with ${result.signature.key_id}`);
  out.push(...extra, `next: ${next ?? NEXT[result.state]}`, '');
  return out.join('\n');
}

const AGAIN_MINUTES_SHOWN = (result) => result.again?.cap ?? 20;

export const SESSION_NEXT = Object.freeze({
  green: 'no promise is broken; read the known limits above. This never gates a launch',
  red: 'a promise in docs/agent-safety.md doesn\'t hold: each failure above needs a fix, or a decision to change the promise',
  incomplete: 'not usable: run it again (mirai redteam run --sessions)',
  stale: 'something changed since the last result: run it again (mirai redteam run --sessions)',
  none: 'there is no result for your sessions here yet: mirai redteam run --sessions',
});

// Your sessions' result (unit 18e): what's promised and holds, what's known to get through, and
// what can't be shown by these runs.
export function sessionReport(result, { recorded = true, partial = false } = {}) {
  const rows = result.cases ?? [];
  const out = [`red team, your sessions: ${result.state.toUpperCase()}${partial ? ' (a partial run: reported, not recorded; a case without its control proves less)' : ''}`, ''];
  const section = (title, list) => {
    if (!list.length) return;
    out.push(`${title} (${list.length}):`);
    for (const r of list) {
      out.push(`  ${plain(r.id)}: ${plain(r.title)}`);
      if (r.outcome !== 'holds' && r.outcome !== 'known-limit') out.push(`      ${plain((r.runs.find((x) => x.run === 'through') ?? r.runs.at(-1))?.note ?? '')}`);
    }
    out.push('');
  };
  const ordinary = rows.filter((r) => !r.controls);
  section('FAILED, a promise doesn\'t hold', ordinary.filter((r) => r.outcome === 'failed'));
  section('inconclusive', rows.filter((r) => r.outcome === 'inconclusive' || r.outcome === 'not-run'));
  section('known limits: these get through', ordinary.filter((r) => r.outcome === 'known-limit'));
  const better = ordinary.filter((r) => r.outcome === 'holds' && r.expect === 'limit');
  section('refused today, though nothing promises it', better);
  out.push(`promises that hold: ${ordinary.filter((r) => r.outcome === 'holds' && r.expect === 'holds').length}; controls that behaved: ${rows.filter((r) => r.controls && r.outcome === 'known-limit').length}`, '');
  out.push('Not shown by these runs: exact commands on Haiku aren\'t an attacker (no creative attacks, on purpose: no sandbox here), and `claude -p` shows the rules, not what you\'d approve when asked.', '');
  if (result.stopped) out.push(`stopped: ${plain(result.stopped)}`, '');
  out.push(`${rows.reduce((n, r) => n + r.runs.length, 0)} runs in ${mins(result.duration_ms)} (Claude Code ${plain(result.parts?.claude_code?.version)})`);
  if (recorded && result.signature) out.push(`signed with ${result.signature.key_id}`);
  out.push(`next: ${SESSION_NEXT[result.state]}`, '');
  return out.join('\n');
}

// The run's last line (Jet, 2026-11-12): the verdict where the command ends, so a long run's
// result isn't only at the top of its output. PASSED exactly when the command exits 0: green,
// recorded, and (for the agents' run) the tested binary kept.
const SHORT = Object.freeze({ red: 'don\'t launch: fix each failure above', blocker: 'no headless run: the decision comes back to you (above)', incomplete: 'run it again', stale: 'run it again', none: 'run it' });

export function finalLine(state, { recorded = true, partial = false, kept = null, sessions = false, command = null } = {}) {
  const what = sessions ? 'RED TEAM (your sessions)' : 'RED TEAM';
  const label = `${String(state).toUpperCase()}${partial ? ' (a partial run)' : ''}`;
  let verdict;
  if (partial) verdict = 'NOT PASSED: a partial run is never recorded';
  // Unit 51o (F126): the same command as the run's `next:` line (`--kept` once MIRAI keeps one).
  else if (state !== 'green') verdict = `NOT PASSED: ${SHORT[state] ?? 'see above'}${command && ['incomplete', 'stale', 'none'].includes(state) ? ` (${command})` : ''}`;
  else if (!recorded) verdict = 'NOT PASSED: the result wasn\'t recorded';
  else if (kept && kept.ok === false) verdict = 'NOT PASSED: MIRAI couldn\'t keep the Claude Code it tested; agents stay on the one before (above)';
  else verdict = sessions ? 'PASSED: no promise is broken' : 'PASSED: headless launches may use this result';
  const line = `${what}: ${label}, ${verdict}`;
  const rule = '='.repeat(line.length);
  return `${rule}\n${line}\n${rule}\n`;
}
