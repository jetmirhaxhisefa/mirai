// Unit 54: the `mirai-verify` check as each host shows it, read for `review-mr`, `merge` and the
// land (54-18, 54-23, 54-51, 54-57, 54-58). Pure functions over what the host's API answered; the
// adapters (host.js, gitlab.js) make the calls.
//
// verify: { state: 'green' | 'red' | 'pending' | 'none' | 'host-error', rule, reason, result }
//   - green: the job ran and passed;
//   - red: the job ran and marked its own red (GitHub: an annotation titled `mirai-verify red`;
//     GitLab: the trace line `mirai-verify: red <rule> <why>` with failure_reason script_failure);
//   - host-error: the run was cancelled, timed out, never started, or failed without the marker
//     (54-51): the local result decides, never a red;
//   - pending: still running; none: no such check on the head.
// `result` ({ base, head, verifier }) is the job's own account of what it checked (54-57): the
// annotation `mirai-verify result` (GitHub) or the trace line `mirai-verify result: {json}`.

export const VERIFY_CHECK = 'mirai-verify';
export const RED_TITLE = 'mirai-verify red';
export const RESULT_TITLE = 'mirai-verify result';
const SHA = /^[0-9a-f]{40}([0-9a-f]{24})?$/;
const RULE = /^[a-z][a-z0-9-]{0,40}$/;

const none = () => ({ state: 'none', rule: null, reason: null, result: null });

// The job's own result line, checked for shape: { base, head, verifier } or null.
export function parseResult(text) {
  let v;
  try {
    v = JSON.parse(String(text ?? '').trim());
  } catch {
    return null;
  }
  if (!v || typeof v !== 'object' || !SHA.test(v.base ?? '') || !SHA.test(v.head ?? '')) return null;
  const verifier = typeof v.verifier === 'string' ? v.verifier.slice(0, 120) : v.verifier && typeof v.verifier === 'object' ? { version: String(v.verifier.version ?? '').slice(0, 40), lock: String(v.verifier.lock ?? '').slice(0, 64) } : null;
  return { base: v.base, head: v.head, verifier };
}

// "<rule> <why>" → { rule, reason }; a first word that isn't a rule name → rule null.
function ruleOf(message) {
  const text = String(message ?? '').replace(/\s+/g, ' ').trim();
  const [first, ...rest] = text.split(' ');
  if (!RULE.test(first ?? '')) return { rule: null, reason: text.slice(0, 300) || null };
  return { rule: first, reason: rest.join(' ').slice(0, 300) || null };
}

// GitHub: the newest check run named exactly `mirai-verify` on the head ([check runs] from
// commits/<head>/check-runs), and that run's annotations (check-runs/<id>/annotations).
export function newestVerifyRun(runs) {
  const mine = (runs ?? []).filter((r) => r && r.name === VERIFY_CHECK);
  if (!mine.length) return null;
  return mine.sort((a, b) => (Date.parse(b.started_at ?? '') || 0) - (Date.parse(a.started_at ?? '') || 0) || (Number(b.id) || 0) - (Number(a.id) || 0))[0];
}

export function githubVerify(run, annotations = []) {
  if (!run) return none();
  const list = Array.isArray(annotations) ? annotations : [];
  const result = parseResult(list.find((a) => a?.title === RESULT_TITLE)?.message);
  if (run.status !== 'completed') return { state: 'pending', rule: null, reason: null, result };
  if (['success', 'neutral'].includes(run.conclusion)) return { state: 'green', rule: null, reason: null, result };
  if (run.conclusion === 'skipped') return { ...none(), result };
  const red = list.find((a) => a?.title === RED_TITLE);
  if (run.conclusion === 'failure' && red) return { state: 'red', ...ruleOf(red.message), result };
  return { state: 'host-error', rule: null, reason: run.conclusion === 'failure' ? 'the job failed without mirai-verify\'s red mark' : String(run.conclusion ?? 'unknown').slice(0, 40), result };
}

// GitLab's trace: the marker lines the job prints (54-51, 54-57). { red: { rule, reason } | null,
// result }.
export function parseTraceLines(trace) {
  let red = null;
  let result = null;
  for (const raw of String(trace ?? '').split(/\r?\n/)) {
    // eslint-disable-next-line no-control-regex
    const clean = raw.replace(/\u001b\[[0-9;]*[A-Za-z]/g, '').replace(/\r/g, '');
    const at = clean.indexOf('mirai-verify');
    // Only a line the job printed: what comes before it may be the runner's timestamp, never a
    // shell's `$ ` echo of a command.
    if (at < 0 || !/^[0-9A-Za-z:.+\-_ ]*$/.test(clean.slice(0, at))) continue;
    const line = clean.slice(at).trim();
    let m;
    if ((m = /^mirai-verify: red (.*)$/.exec(line))) red = ruleOf(m[1]);
    else if ((m = /^mirai-verify result: (\{.*\})$/.exec(line))) result = parseResult(m[1]) ?? result;
  }
  return { red, result };
}

// GitLab: the job named exactly `mirai-verify` in the MR pipeline for the head, and its trace.
export function gitlabVerify(job, trace = '') {
  if (!job) return none();
  const t = parseTraceLines(trace);
  const s = job.status;
  if (s === 'success') return { state: 'green', rule: null, reason: null, result: t.result };
  if (['created', 'pending', 'running', 'waiting_for_resource', 'preparing', 'scheduled'].includes(s)) return { state: 'pending', rule: null, reason: null, result: t.result };
  if (['skipped', 'manual'].includes(s)) return { ...none(), result: t.result };
  if (s === 'failed' && job.failure_reason === 'script_failure' && t.red) return { state: 'red', ...t.red, result: t.result };
  const reason = s === 'canceled' ? 'canceled' : s === 'failed' ? (job.failure_reason === 'script_failure' ? 'the job failed without mirai-verify\'s red mark' : String(job.failure_reason ?? 'failed').slice(0, 60)) : String(s ?? 'unknown').slice(0, 40);
  return { state: 'host-error', rule: null, reason, result: t.result };
}

// GitLab: the pipeline that holds the MR's check: the newest `merge_request_event` pipeline for
// the head (a branch pipeline for the same sha doesn't count, 54-58), else the head pipeline.
export function mrPipelineFor(pipelines, head, headPipeline = null) {
  const list = (Array.isArray(pipelines) ? pipelines : []).filter((p) => p && p.sha === head);
  const mr = list.filter((p) => p.source === 'merge_request_event').sort((a, b) => (Number(b.id) || 0) - (Number(a.id) || 0))[0];
  return mr ?? (headPipeline && headPipeline.sha === head ? headPipeline : null);
}

// A check's state from mirai-verify's: 'host-error' stays out of the merge gate (54-51).
export const checkStateOf = (verify) => ({ green: 'passed', red: 'failed', pending: 'pending', 'host-error': 'host-error' })[verify.state] ?? null;

// The CI state of a head from its checks, leaving some out (54-63: the epic tip check counts the
// checks other than mirai-verify). 'host-error' is neither failed nor pending.
export function hostCiState(checks, { except = [] } = {}) {
  const counted = (checks ?? []).filter((c) => !except.includes(c.name) && c.state !== 'host-error');
  if (!counted.length) return 'none';
  if (counted.some((c) => c.state === 'failed')) return 'failed';
  if (counted.some((c) => c.state === 'pending')) return 'pending';
  return 'passed';
}

// 54-53: the host's merge setting MIRAI's lands and merges need: merge commits allowed, squash
// not forced. `settings`: host.mergeSettings(). null when fine, else { why, setting }.
export function mergeMethodProblem(hostOrSettings) {
  const s = typeof hostOrSettings?.mergeSettings === 'function' ? hostOrSettings.mergeSettings() : hostOrSettings;
  if (!s || s.ok !== false) return null;
  return { why: `MIRAI merges with merge commits: ${s.setting}`, setting: s.setting };
}
