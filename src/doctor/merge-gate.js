// Unit 54 (54-21, 54-24 to 54-26, 54-38, 54-49, 54-51, 54-58, 54-59 (c); D-15): doctor's merge
// gate, per host, for the integration branch. Pure: the host's read-only facts (host.gateFacts),
// the local facts (the CI files on the integration branch, `[ci] host_checks`) and the journal's
// `ci_checked` lines come in; the item goes out. No clock but the 7-day window of 54-51, measured
// from `now`; no time of day anywhere.
//
// States: `enforced` (the host requires mirai-verify before a merge), `advisory` (CI runs; the plan
// can't require it, or it isn't required), `not set up`, `waiting for the default branch` (the
// launcher is on the integration branch, not on the default branch yet), `unknown` (the host can't
// be read). Every state ends with FINAL. MIRAI never needs a paid plan.

import { hostWords } from '../ship/words.js';

export const FINAL = 'your merge (mirai review-mr) is the final gate';
export const GATE_STATES = Object.freeze(['enforced', 'advisory', 'not set up', 'waiting for the default branch', 'unknown']);
export const LAUNCHER = '.github/workflows/mirai-verify.yml';
export const GITLAB_JOB = '.mirai/ci/gitlab-verify.yml';
const HOST_ERROR_WINDOW_MS = 7 * 86_400_000;

// The checkout ref the launcher names (`ref: <branch>` under actions/checkout), or null.
export function launcherRef(text) {
  const m = /^\s*ref:\s*['"]?([A-Za-z0-9._/-]+)['"]?\s*$/m.exec(String(text ?? ''));
  return m ? m[1] : null;
}

// Whether the GitHub rules or the classic protection require a check named mirai-verify.
export function requiresVerify(rules, protection) {
  const named = (x) => x === 'mirai-verify';
  if (rules?.status === 200 && Array.isArray(rules.body)) {
    for (const r of rules.body) {
      if (r?.type !== 'required_status_checks') continue;
      const list = r.parameters?.required_status_checks ?? [];
      if (list.some((c) => named(c?.context))) return true;
    }
  }
  if (protection?.status === 200) {
    const rsc = protection.body?.required_status_checks;
    if ((rsc?.contexts ?? []).some(named) || (rsc?.checks ?? []).some((c) => named(c?.context))) return true;
  }
  return false;
}

const UPGRADE = /upgrade to github pro|make this repository public|upgrade/i;

// GitLab: does `.gitlab-ci.yml` include MIRAI's job (54-58's one line)?
export const includesVerify = (text) => /^\s*-\s*(?:local:\s*)?['"]?\/?\.mirai\/ci\/gitlab-verify\.yml['"]?\s*$/m.test(String(text ?? '')) || /^\s*include:\s*['"]?\/?\.mirai\/ci\/gitlab-verify\.yml/m.test(String(text ?? ''));

// GitLab (54-58): top-level `workflow: rules` that never allow merge_request_event (the job never
// runs), and whether branch + MR pipelines both run (no workflow rules at all).
export function workflowRulesProblem(text) {
  const t = String(text ?? '');
  const m = /^workflow:\s*\n((?:[ \t]+.*\n?|\s*\n)*)/m.exec(t);
  if (!m) return { never: false, duplicates: true };
  const block = m[1];
  if (!/rules:/.test(block)) return { never: false, duplicates: true };
  return { never: !/merge_request_event/.test(block), duplicates: false };
}

// 54-51: host errors in the last 7 days, from the journal's ci_checked lines.
export function hostErrors(events, now) {
  const since = now - HOST_ERROR_WINDOW_MS;
  const list = (events ?? []).filter((e) => e?.type === 'ci_checked' && e.host === 'host-error' && Date.parse(e.ts ?? '') >= since);
  return { count: list.length, reason: list.at(-1)?.reason ?? list.at(-1)?.rule ?? null };
}

const item = (state, color, detail, hint, extra = {}) => ({ gate: state, color, detail: `${state}${detail ? `: ${detail}` : ''}; ${FINAL}`, hint, ...extra });

// The merge-gate item. `mode`: full | preflight | night. `facts`: host.gateFacts() or null
// (preflight, or an Error when the host couldn't be read). `local`: { launcher, gitlabJob } (the
// files' text on the integration branch, or null). Returns { gate, color: ok|yellow|red, detail,
// hint, advisory?, notes: [] }.
export function mergeGate({ mode = 'full', hostName, integration, config = {}, facts = null, local = {}, events = [], now = Date.now() }) {
  const notes = [];
  const errors = hostErrors(events, now);
  if (errors.count >= 3) notes.push(`mirai-verify couldn't run on the host ${errors.count} times in 7 days${errors.reason ? ` (last: ${errors.reason})` : ''}: each time your local check decided${/minute/i.test(errors.reason ?? '') ? '' : '; on a free plan, look at the Actions minutes'}`);
  const W = hostWords(hostName);
  const setUpHere = config.ci?.host_checks === true || Boolean(hostName === 'gitlab' ? local.gitlabJob : local.launcher);
  const finish = (r) => {
    const n = [...notes, ...(r.notes ?? [])];
    const color = n.length && r.color === 'ok' ? 'yellow' : r.color;
    const all = [...n, ...(r.info ?? [])];
    return { ...r, color, notes: n, detail: all.length ? `${r.detail}; ${all.join('; ')}` : r.detail };
  };
  if (!setUpHere && (facts === null || mode === 'preflight')) return finish(item('not set up', 'yellow', 'no mirai-verify job on the integration branch', `mirai ci setup, in your terminal: it opens a ${W.long} with the job`, { advisory: true }));
  if (mode === 'preflight') {
    // No host call before a run (the 2-second check): local facts only, never red.
    if (!setUpHere) return finish(item('not set up', 'yellow', 'no mirai-verify job on the integration branch', `mirai ci setup, in your terminal: it opens a ${W.long} with the job`, { advisory: true }));
    return finish(item('unknown', 'yellow', 'set up on the integration branch; the host isn\'t read before a run', 'mirai doctor reads the host', { advisory: true }));
  }
  if (facts === null || facts instanceof Error) {
    const why = facts instanceof Error ? String(facts.message).slice(0, 200) : 'no host';
    return finish(item('unknown', mode === 'night' ? 'red' : 'yellow', `the host can't be read (${why})`, 'check the host and your login (gh auth status / glab auth status), then mirai doctor again'));
  }
  return finish(hostName === 'gitlab' ? gitlabGate({ integration, facts, local, setUpHere }) : githubGate({ integration, facts, local, setUpHere }));
}

function githubGate({ integration, facts, local, setUpHere }) {
  const W = hostWords('github');
  const notes = [];
  const info = [];
  const def = facts.defaultBranch;
  if (facts.visibility === 'public') notes.push('a public repo: GitHub blocks pull_request_target there by default (since 2026-12-02); allow it in Settings → Actions → General (the Actions event policy), or mirai-verify never runs');
  if (facts.mergeQueue) notes.push('mirai-verify doesn\'t run for merge_group (pull_request_target has no such event): don\'t make it required in the queue');
  if (facts.runMinutes?.length) {
    const avg = facts.runMinutes.reduce((a, b) => a + b, 0) / facts.runMinutes.length;
    info.push(`about ${Math.max(1, Math.round(avg))} runner minute${Math.round(avg) > 1 ? 's' : ''} per ${W.short} push, from your last ${facts.runMinutes.length} runs${facts.visibility === 'public' ? '' : ' (private repos on free plans have a monthly minutes limit)'}`);
  }
  if (!facts.launcher) {
    if (local.launcher && def && def !== integration) return { ...item('waiting for the default branch', 'yellow', `the launcher is on ${integration}, not on ${def} yet (GitHub runs pull_request_target only from the default branch)`, `it reaches ${def} with the merge into it; then set [git] integration_branch = "${def}" and run mirai ci setup again`, { advisory: true }), notes, info };
    return { ...item('not set up', 'yellow', `no ${LAUNCHER} on ${def ?? 'the default branch'}`, setUpHere ? `merge mirai ci setup's ${W.long}, and put the launcher on ${def ?? 'the default branch'}` : 'mirai ci setup, in your terminal', { advisory: true }), notes, info };
  }
  const ref = launcherRef(facts.launcher);
  let refProblem = null;
  if (ref && ref !== integration) refProblem = `the launcher on ${def} checks out ${ref}, not the integration branch ${integration}: run mirai ci setup`;
  const color = refProblem ? 'yellow' : 'ok';
  const extra = refProblem ? [refProblem] : [];
  if (requiresVerify(facts.rules, facts.protection)) return { ...item('enforced', color, 'the host requires mirai-verify (a same-repo PR could still fake a check by adding a workflow; mirai review-mr re-checks before it merges)', refProblem ? 'mirai ci setup' : undefined), notes: [...extra, ...notes], info };
  const p = facts.protection;
  if (p?.status === 403 && UPGRADE.test(p.text ?? '')) return { ...item('advisory', color, 'GitHub Free can\'t require checks on a private repo; MIRAI doesn\'t need it', refProblem ? 'mirai ci setup' : undefined), notes: [...extra, ...notes], info };
  return { ...item('advisory', color, `to require it, add a branch ruleset on ${integration} with the required status check mirai-verify`, refProblem ? 'mirai ci setup' : `Settings → Rules → Rulesets: target ${integration}, "Require status checks to pass": mirai-verify`), notes: [...extra, ...notes], info };
}

function gitlabGate({ integration, facts, local, setUpHere }) {
  const W = hostWords('gitlab');
  const notes = [];
  for (const v of facts.variables ?? []) if (!v.protected) notes.push(`an ${W.short} pipeline can read ${v.key}: mark it protected`);
  if (facts.variables === null) notes.push('the CI/CD variables weren\'t read (it needs a maintainer): check that each is protected');
  if (facts.jobTokenPush === true) notes.push('CI_JOB_TOKEN may push to the repository: turn off Settings → CI/CD → Job token permissions → "Allow Git push requests to the repository"');
  const s = facts.settings ?? {};
  const external = typeof s.ci_config_path === 'string' && s.ci_config_path.includes('@');
  const inRepo = includesVerify(facts.ciFile) || Boolean(facts.verifyFile && !facts.ciFile);
  if (facts.ciFile) {
    const w = workflowRulesProblem(facts.ciFile);
    if (w.never) notes.push('the workflow: rules in .gitlab-ci.yml don\'t allow merge_request_event: the job never runs');
    else if (w.duplicates && inRepo) notes.push(`branch and ${W.long} pipelines both run for a push to an ${W.short} branch (workflow: rules would keep one)`);
  }
  if (!external && !inRepo && !local.gitlabJob && !setUpHere) return { ...item('not set up', 'yellow', 'no mirai-verify job in the project\'s pipeline', 'mirai ci setup, in your terminal', { advisory: true }), notes };
  if (!external && !inRepo) return { ...item('not set up', 'yellow', `the job isn't in the host's ${integration} .gitlab-ci.yml yet`, `merge mirai ci setup's ${W.long}`, { advisory: true }), notes };
  if (external) {
    if (!s.only_allow_merge_if_pipeline_succeeds) return { ...item('advisory', 'ok', 'the pipeline lives in another project, but a failed pipeline doesn\'t block the merge', 'Settings → Merge requests → "Pipelines must succeed": on'), notes };
    if (s.allow_merge_on_skipped_pipeline) return { ...item('advisory', 'ok', 'a skipped pipeline counts as passed', 'Settings → Merge requests → "Skipped pipelines are considered successful": off'), notes };
    return { ...item('enforced', 'ok', `the pipeline is ${s.ci_config_path} (an ${W.short} can't change it) and must succeed`), notes };
  }
  return { ...item('advisory', 'ok', `the job is in the repo, so an ${W.short} can edit its own pipeline; for a real gate on GitLab Free, keep it in a second project`, 'Settings → CI/CD → General pipelines → CI/CD configuration file: gitlab-verify.yml@<group>/mirai-ci, and "Pipelines must succeed" on (docs/ci.md)'), notes };
}
