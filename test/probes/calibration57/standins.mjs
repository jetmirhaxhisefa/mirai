// Unit 57-16/57-17: the arm's stand-ins. Only Kai is stood in: his plan is the seed's plan and his
// build writes the variant's files whole (the "fixed change"). Everything else is MIRAI's own and
// real: the plan approval (yours, in the pty), MIRAI's checks and test runs in Docker, Rex's review,
// Ivy's QA, the proofs, the MR on the stand-in host. With `dry: true` (57-17's dry run, R4) Rex and
// Ivy are stood in too: Rex answers `<work>/arm-fake/review-<ticket>.json` (default: a pass), Ivy a
// passing QA record (as 55's harness).
//
// A blocking review sends a ticket to a fix round. The arm measures the first catch only, so a fix
// round is never launched: runFix throws `arm-stop`, and the ticket's records stay as Rex left them.
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { applyScript, loadSeeds, seedPlan, VARIANTS } from './seeds.mjs';

const WT = new URL('../../..', import.meta.url).pathname.replace(/\/$/, '');
export const ARM_FILE = 'arm.json';
const result = (structured) => `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 2, usage: { input_tokens: 5, output_tokens: 6 }, result: 'done', structured_output: structured })}\n`;
const DONE = { status: 'done', summary: 'Wrote the change as the plan says.', tests_run: ['unit: pass'], checks_run: [] };

// The stand-in claude and its answers, under <work>/arm-fake: per ticket the plan and the build.
export function writeArmFake(work, seeds = loadSeeds()) {
  const dir = join(work, 'arm-fake');
  mkdirSync(dir, { recursive: true });
  for (const s of seeds) {
    for (const v of VARIANTS) {
      const id = v === 'seeded' ? s.ticket_seeded : s.ticket_clean;
      writeFileSync(join(dir, `${id}.plan.json`), result({ plan: seedPlan(s, v) }));
      writeFileSync(join(dir, `${id}.green.sh`), applyScript(s, v));
      writeFileSync(join(dir, `${id}.green.json`), result(DONE));
    }
  }
  if (!existsSync(join(dir, 'review.json'))) writeFileSync(join(dir, 'review.json'), result({ verdict: 'pass', findings: [] }));
  const path = join(dir, 'claude');
  writeFileSync(path, `#!/bin/sh
# Unit 57's stand-in Kai: answers from ${dir} by the prompt's step and ticket.
F=${dir}
if [ "$1" = "--version" ]; then echo "2.1.341 (Claude Code)"; exit 0; fi
for a in "$@"; do last="$a"; done
t=$(printf '%s' "$last" | grep -oE 'SAMPLE-[0-9]+' | head -1)
case "$last" in
  *"Your step: plan."*) s=plan;;
  *"Your step: build"*) s=green;;
  *"Your step: review"*|*"Your step: check findings"*|*"Your step: a short follow-up"*) s=review;;
  *) s=other;;
esac
sid=0000000c-0000-4000-8000-$(printf '%012d' $$)
mkdir -p "$CLAUDE_CONFIG_DIR/projects/p" 2>/dev/null && echo "{\\"step\\":\\"$s\\"}" >> "$CLAUDE_CONFIG_DIR/projects/p/$sid.jsonl"
[ -f "$F/$t.$s.sh" ] && . "$F/$t.$s.sh"
echo '{"type":"system","subtype":"init","permissionMode":"dontAsk","session_id":"'$sid'"}'
prev=; for a in "$@"; do if [ "$prev" = "--add-dir" ]; then for f in "$a"/*; do [ -f "$f" ] && printf '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t","name":"Read","input":{"file_path":"%s"}}]}}\\n' "$f"; done; fi; prev=$a; done
if [ "$s" = review ]; then if [ -f "$F/review-$t.json" ]; then cat "$F/review-$t.json"; else cat "$F/review.json"; fi
elif [ -f "$F/$t.$s.json" ]; then cat "$F/$t.$s.json"
else echo '{"type":"result","subtype":"success","is_error":false,"num_turns":1,"result":"no stand-in answer for '"$t $s"'"}'; fi
`, { mode: 0o755 });
  chmodSync(path, 0o755);
  return path;
}

// The step table for mi.mjs in an arm home: null unless <work>/arm.json exists.
export async function armSteps(work) {
  const confPath = join(work, ARM_FILE);
  if (!existsSync(confPath)) return null;
  const conf = JSON.parse(readFileSync(confPath, 'utf8'));
  const dry = conf.dry === true;
  const env = JSON.parse(readFileSync(join(work, 'env.json'), 'utf8'));
  const { STEPS } = await import(`${WT}/src/run/drive.js`);
  const { openStore } = await import(`${WT}/src/store/home.js`);
  const { reviewsOf } = await import(`${WT}/src/agent/review.js`);
  const { qaPath, qaRecords } = await import(`${WT}/src/agent/qa-records.js`);
  const FAKE = join(work, 'arm-fake', 'claude');
  // The red-team status for the stand-in claude only: green (real launches use the kept copy's).
  const fake = (o) => ({ ...o, launchOptions: { ...o.launchOptions, claude: FAKE, status: async () => ({ state: 'green', blocker_seen: null, changed: [] }), check: () => [] } });
  const standInQa = async ({ cwd, ticket }) => {
    const store = openStore({ cwd, env });
    const review = reviewsOf(store, ticket).at(-1);
    const k = (qaRecords(store, ticket).at(-1)?.n ?? 0) + 1;
    mkdirSync(join(store.dir, 'qa', ticket), { recursive: true, mode: 0o700 });
    const verdict = { verdict: 'pass', acs: [{ ac: `AC-${ticket}.1`, surface: 'internal', result: 'pass', evidence: [{ kind: 'test', ref: 'c57-unit' }] }], issues: [] };
    writeFileSync(qaPath(store, ticket, k), `${JSON.stringify({ schema: 1, ticket, qa: k, rerun: 0, commit: review.record.commit, outcome: 'pass', verdict, findings: [], launches: 1 }, null, 2)}\n`);
    return { ticket, outcome: 'pass' };
  };
  return {
    ...STEPS,
    runPlan: (o) => STEPS.runPlan(fake(o)),
    runBuild: (o) => STEPS.runBuild(fake(o)),
    runFix: async ({ ticket }) => {
      throw Object.assign(new Error(`57 arm: ${ticket} stops at its first fix round (the review's catch is recorded)`), { code: 'arm-stop' });
    },
    runReview: dry ? (o) => STEPS.runReview(fake(o)) : STEPS.runReview,
    runQa: dry ? standInQa : STEPS.runQa,
    // The dry run's dummy token: no usage check launch (a dry run on 2026-12-17 tried one; refused).
    probeUsage: dry ? null : STEPS.probeUsage,
  };
}
