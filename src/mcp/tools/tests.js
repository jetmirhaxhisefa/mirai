import { checkPathForm, checkTestId, PATH_MAX, TEST_ID_MAX } from '../args.js';
import { runTest, screenshotBytes, SCRIPT_MAX_BYTES } from '../../tests/run.js';

// run_tests(level, path? or test?) and run_check(name) (unit 14d): 14c's executor, as the agent's run
// (`by: "agent"`) or your session's (`by: "session"`, unit 15b), never signed. In an agent run,
// D-54's .git hash is checked before the call, once the run's turn comes (before the executor's
// first git call on the checkout) and after; a change stops the server. Unit 16a: one test by its
// ID (`test`), for a level with a test adapter, and the report's counts and failing tests.

export const INLINE_TAIL_BYTES = 32 * 1024;
// The failing tests take at most this much of the reply; the output's tail gets what's left of
// INLINE_TAIL_BYTES, so the whole reply stays within Claude Code's limit for an MCP result.
export const INLINE_FAILING_BYTES = 16 * 1024;
// And at most this many of them.
export const INLINE_FAILING = 50;

// What an agent sees of a result: no store paths (agents can't read the store anyway).
export function inlineResult(r) {
  const failing = [];
  let used = 0;
  for (const f of (r.failing ?? []).slice(0, INLINE_FAILING)) {
    const size = Buffer.byteLength(JSON.stringify(f, null, 2));
    if (used + size > INLINE_FAILING_BYTES) break;
    used += size;
    failing.push(f);
  }
  // Measured as the server sends it (JSON, where a quote or a control character takes more than
  // one byte), not as raw text.
  const tailMax = INLINE_TAIL_BYTES - used;
  const encoded = (t) => Buffer.byteLength(JSON.stringify(t));
  let tailText = r.output?.tail ?? '';
  const cut = encoded(tailText) > tailMax;
  while (encoded(tailText) > tailMax) tailText = Buffer.from(tailText).subarray(Math.max(1, encoded(tailText) - tailMax)).toString('utf8');
  return {
    id: r.id,
    outcome: r.outcome,
    ...(r.code ? { code: r.code } : {}),
    ...(r.message ? { message: r.message } : {}),
    exit_code: r.exit_code ?? null,
    duration_s: Math.round((r.duration_ms ?? 0) / 1000),
    [r.kind === 'check' ? 'check' : 'level']: r.name,
    path: r.path ?? null,
    ...(r.test ? { test: r.test } : {}),
    ...(r.coverage ? { coverage: Object.fromEntries(Object.entries(r.coverage).filter(([k]) => ['state', 'problem', 'files', 'lines', 'covered', 'unmapped'].includes(k))) } : {}),
    ...(r.report ? { report: r.report, ...(r.report_problem ? { report_problem: r.report_problem } : {}), tests: r.tests, failing, failing_total: r.failing_total ?? 0 } : {}),
    output_tail: tailText,
    output_truncated: cut || Boolean(r.output?.truncated),
    out_files: r.out_files ?? [],
    isolated_binds: r.isolated_binds ?? [],
    tree_hash: r.tree?.hash ?? null,
    // Unit 49: a script level's screenshots, by name and size; each also comes as image content.
    ...(r.screenshots ? { screenshots: r.screenshots.map((x) => ({ path: x.path, size: x.size })) } : {}),
    ...(r.screenshots_left_out?.length ? { screenshots_left_out: r.screenshots_left_out } : {}),
  };
}

// A script level's screenshots as MCP image content (unit 49; D-48): read again from the run's
// output folder (never through a link), each checked against the hash the run recorded.
export function screenshotImages(r) {
  if (!r?.dir || !Array.isArray(r.screenshots)) return [];
  const out = [];
  for (const shot of r.screenshots) {
    const bytes = screenshotBytes(r.dir, shot);
    if (bytes) out.push({ type: 'image', data: bytes.toString('base64'), mimeType: 'image/png' });
  }
  return out;
}

async function execute({ name, path, test = null, coverage = false, script = null }, ctx) {
  const { policy, sameRepo, stop, clean, signal, note } = ctx;
  if (!sameRepo()) return stop('the repo\'s .git changed since the launch');
  let started = true;
  try {
    let r;
    try {
      r = await (ctx.deps.runTest ?? runTest)({
        cwd: policy.checkout, env: ctx.env, name, path, test, coverage, ...(script !== null ? { script } : {}), trust: ctx.trust, by: policy.kind === 'headless' ? 'agent' : 'session', signal, launchId: policy.launch_id ?? null,
        onWait: () => note(`waiting for another test run, then ${name}`),
        // The run's turn: .git is checked again before the executor's first git call.
        onTurn: () => {
          note(`running ${name}`);
          if (!sameRepo()) throw Object.assign(new Error('the repo\'s .git changed while the run waited'), { code: 'repo-changed' });
        },
        ...(policy.docker_socket ? { docker: { socket: policy.docker_socket } } : {}),
      });
    } catch (err) {
      if (!err.result) throw err;
      r = err.result;
    }
    if (!sameRepo()) return stop('the repo\'s .git changed during a test run');
    started = false;
    const out = inlineResult(r);
    const images = screenshotImages(r);
    return { body: { ...out, ...(out.message ? { message: clean(out.message) } : {}) }, isError: !['pass', 'fail'].includes(r.outcome), ...(images.length ? { images } : {}) };
  } catch (err) {
    if (err.code === 'repo-changed') return stop(err.message);
    // The after check holds for every way a run ends.
    if (started && !sameRepo()) return stop('the repo\'s .git changed during a test run');
    const outcome = ['unknown-test', 'bad-path', 'no-adapter', 'unknown-adapter', 'bad-adapter', 'no-coverage', 'no-script-level', 'needs-script', 'bad-script', 'qa-command-fixed'].includes(err.code) ? 'refused' : 'env-fault';
    return { body: { outcome, code: err.code ?? 'error', message: clean(err.message), ...(err.hint ? { hint: clean(err.hint) } : {}) }, isError: true };
  }
}

const named = (value, list, what) => (typeof value === 'string' && list.includes(value)
  ? null
  : `${JSON.stringify(value)} isn't a configured ${what}; configured: ${list.join(', ') || 'none'}`);

export const runTests = Object.freeze({
  name: 'run_tests',
  description: 'Run one of the project\'s test levels in its own containers (a copy of the project, no network out), optionally for one file or folder, or one test by its ID (<file>::<test name>, on levels with a test adapter). A script level (qa-explore) takes `script` instead: a throwaway script, as text, that the level runs with the output folder as its argument; its out/*.png screenshots come back as images. Returns the outcome, exit code and the end of the output, and on levels with a test adapter the test counts and the failing tests (ID, kind: assertion, error, not-found or load, and the first line of the message).',
  exclusive: true,
  contexts: Object.freeze(['headless', 'interactive']),
  enabled: (policy) => Boolean(policy.tools.run_tests),
  schema: (policy) => ({
    type: 'object',
    properties: {
      level: { type: 'string', enum: [...policy.tools.run_tests.levels], description: policy.tools.run_tests.commands?.length ? `the test level, or a named QA command (${policy.tools.run_tests.commands.join(', ')}: run by its name alone, as the config writes it)` : 'the test level' },
      path: { type: 'string', maxLength: PATH_MAX, pattern: '^[A-Za-z0-9_][A-Za-z0-9_./@-]*$', description: 'optional: one file or folder, relative to the project\'s top' },
      coverage: { type: 'boolean', description: 'optional: line coverage too (slower; levels whose adapter measures it). The reply has the summary' },
      test: { type: 'string', maxLength: TEST_ID_MAX, description: 'optional, instead of path: one test, as <file>::<test name> with the file relative to the project\'s top and the name as the failing list shows it' },
      ...(policy.tools.run_tests.scripts?.length ? { script: { type: 'string', maxLength: SCRIPT_MAX_BYTES, description: `only for ${policy.tools.run_tests.scripts.join(', ')} (and required there): the script's text, for the level's interpreter (the verify-<app> skill says which), at most 64 KB. It gets the output folder as its first argument (also MIRAI_OUT); save screenshots there as <name>.png` } } : {}),
    },
    required: ['level'],
    additionalProperties: false,
  }),
  check(args, policy) {
    const bad = named(args.level, policy.tools.run_tests.levels, 'test level');
    if (bad) return { refused: bad };
    if (args.path !== undefined && args.test !== undefined) return { refused: 'give path or test, not both' };
    if (args.coverage !== undefined && typeof args.coverage !== 'boolean') return { refused: 'coverage must be true or false' };
    const coverage = args.coverage === true ? { coverage: true } : {};
    // Unit 50: a named QA command (offered to the QA agent only) runs as it's written in the config:
    // by its name alone. Its text can't be changed, so nothing is added to it.
    const commands = policy.tools.run_tests.commands ?? [];
    if (commands.includes(args.level)) {
      const extra = ['path', 'test', 'coverage', 'script'].filter((k) => args[k] !== undefined);
      if (extra.length) return { refused: `${args.level} is a QA command: it runs as the config writes it, by its name alone (no ${extra.join(', ')})` };
      return { args: { name: args.level, path: null } };
    }
    // Unit 49: the script's form here; whether the level takes one is the trust root's config's
    // word, checked by the executor before anything runs.
    const scripts = policy.tools.run_tests.scripts ?? [];
    if (scripts.includes(args.level) && args.script === undefined) return { refused: `${args.level} runs a script you pass: give its text as script` };
    if (args.script !== undefined) {
      if (!scripts.includes(args.level)) return { refused: `${args.level} takes no script: only ${scripts.join(', ') || 'a script level'} does` };
      if (typeof args.script !== 'string' || args.script.trim() === '') return { refused: 'script must be the script\'s text' };
      if (Buffer.byteLength(args.script) > SCRIPT_MAX_BYTES) return { refused: `the script is over ${SCRIPT_MAX_BYTES} bytes` };
      if (args.script.includes('\0')) return { refused: 'the script has a NUL character' };
      if (args.path !== undefined || args.test !== undefined || args.coverage !== undefined) return { refused: 'a script runs alone: no path, test or coverage with it' };
      return { args: { name: args.level, path: null, script: args.script } };
    }
    if (args.test !== undefined) {
      try {
        checkTestId(args.test);
      } catch (err) {
        return { refused: err.message };
      }
      return { args: { name: args.level, path: null, test: args.test, ...coverage } };
    }
    if (args.path === undefined) return { args: { name: args.level, path: null, ...coverage } };
    if (typeof args.path !== 'string') return { refused: 'path must be a string' };
    try {
      return { args: { name: args.level, path: checkPathForm(args.path), ...coverage } };
    } catch (err) {
      return { refused: err.message };
    }
  },
  run: execute,
});

export const runCheck = Object.freeze({
  name: 'run_check',
  description: 'Run one of the project\'s named checks (such as lint) in its own containers, on a copy of the project. Returns the outcome, exit code and the end of the output.',
  exclusive: true,
  contexts: Object.freeze(['headless', 'interactive']),
  enabled: (policy) => Boolean(policy.tools.run_check),
  schema: (policy) => ({
    type: 'object',
    properties: { name: { type: 'string', enum: [...policy.tools.run_check.checks], description: 'the check' } },
    required: ['name'],
    additionalProperties: false,
  }),
  check(args, policy) {
    const bad = named(args.name, policy.tools.run_check.checks, 'check');
    return bad ? { refused: bad } : { args: { name: args.name, path: null } };
  },
  run: execute,
});
