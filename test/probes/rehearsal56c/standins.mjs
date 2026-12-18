// standins.mjs <work> R1|R2: puts 56c's mixed `claude` in a probe home: the launches config.mjs
// STANDINS names are stand-ins (a shell line, then a fixed structured output); every other launch
// execs the real Claude Code (the version prep linked, moved to bin/claude-real). The token goes to
// the real one untouched (fd 3); a stand-in never reads it. Counts live in <work>/standin/.
import { existsSync, lstatSync, mkdirSync, readlinkSync, renameSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { isProbeHome, STANDINS, WRONG_RED_TEST } from './config.mjs';

const result = (structured) => `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 2, usage: { input_tokens: 5, output_tokens: 6 }, result: 'done (56c stand-in)', structured_output: structured })}\n`;

// The wrapper's text (pure; tested): it reads the prompt (the last argument), finds the ticket and
// the step, counts the launch, and runs the stand-in for that count, else the real claude.
export function wrapperText(dir, real) {
  return `#!/bin/sh
# Unit 56c's rehearsal: stand-ins from ${dir}, else the real Claude Code.
F=${dir}
if [ "$1" = "--version" ]; then exec "${real}" "$@"; fi
for a in "$@"; do last="$a"; done
t=$(printf '%s' "$last" | grep -oE 'for ticket SAMPLE-[0-9]+' | head -1 | grep -oE 'SAMPLE-[0-9]+')
[ -n "$t" ] || t=$(printf '%s' "$last" | grep -oE 'SAMPLE-[0-9]+' | head -1)
case "$last" in
  *"Your step: build, its red half"*|*"Your step: build, red again"*) s=red;;
  *"Your step: build, its green half"*) s=green;;
  *"Your step: build."*) s=build;;
  *"Your step: plan"*) s=plan;;
  *"Your step: fix"*"the ticket's owner sent it back"*) s=sendback;;
  *"Your step: fix"*) s=fix;;
  *"Your step: e2e"*) s=e2e;;
  *"Your step: review"*|*"Your step: check findings"*|*"Your step: a short follow-up"*) s=review;;
  *"Your step: QA"*) s=qa;;
  *) s=other;;
esac
c="$F/count.$t.$s"; n=$(( $(cat "$c" 2>/dev/null || echo 0) + 1 )); echo $n > "$c"
if [ -n "$t" ] && [ -f "$F/$t.$s.$n.json" ]; then
  echo "$(date -u +%FT%TZ) stand-in $t $s $n" >> "$F/log"
  [ -f "$F/$t.$s.$n.sh" ] && . "$F/$t.$s.$n.sh"
  sid=0000056c-0000-4000-8000-$(printf '%012d' $$)
  mkdir -p "$CLAUDE_CONFIG_DIR/projects/p" 2>/dev/null && echo "{\\"step\\":\\"$s\\"}" >> "$CLAUDE_CONFIG_DIR/projects/p/$sid.jsonl"
  echo '{"type":"system","subtype":"init","permissionMode":"dontAsk","session_id":"'$sid'"}'
  cat "$F/$t.$s.$n.json"
  exit 0
fi
# After the real launch: the real Claude Code runs this launch, then a shell line changes its work.
if [ -n "$t" ] && [ -f "$F/$t.$s.$n.after.sh" ]; then
  echo "$(date -u +%FT%TZ) real+after $t $s $n" >> "$F/log"
  "${real}" "$@"; rc=$?
  . "$F/$t.$s.$n.after.sh" >> "$F/log" 2>&1
  exit $rc
fi
echo "$(date -u +%FT%TZ) real $t $s $n" >> "$F/log"
exec "${real}" "$@"
`;
}

export function installStandins(work, scenario, real = null) {
  if (!isProbeHome(work)) throw new Error(`${work} isn't a 56c probe home`);
  const rules = STANDINS[scenario];
  if (!rules) throw new Error(`no scenario ${scenario}`);
  const bin = join(work, 'bin');
  const dir = join(work, 'standin');
  mkdirSync(dir, { recursive: true });
  // `real`: the binary a real launch runs (R1/R2: the red-team-tested copy MIRAI kept); else the
  // Claude Code prep linked as bin/claude, kept beside as bin/claude-real.
  if (!real) {
    real = join(bin, 'claude-real');
    if (!existsSync(real)) {
      if (!lstatSync(join(bin, 'claude')).isSymbolicLink()) throw new Error('bin/claude isn\'t prep\'s link to Claude Code');
      symlinkSync(readlinkSync(join(bin, 'claude')), real);
      renameSync(join(bin, 'claude'), join(dir, 'claude.prep-link'));
    }
  } else if (existsSync(join(bin, 'claude')) && lstatSync(join(bin, 'claude')).isSymbolicLink()) renameSync(join(bin, 'claude'), join(dir, 'claude.prep-link'));
  for (const r of rules) {
    if (r.after) {
      writeFileSync(join(dir, 'wrong-test.tpl'), WRONG_RED_TEST.text('__APP__'));
      writeFileSync(join(dir, `${r.ticket}.${r.step}.${r.nth}.after.sh`), `R56C_TPL='${join(dir, 'wrong-test.tpl')}'\nexport R56C_TPL\n${r.after}\n`);
      continue;
    }
    writeFileSync(join(dir, `${r.ticket}.${r.step}.${r.nth}.json`), result(r.out));
    writeFileSync(join(dir, `${r.ticket}.${r.step}.${r.nth}.sh`), `${r.sh}\n`);
  }
  writeFileSync(join(bin, 'claude'), wrapperText(dir, real), { mode: 0o755 });
  return rules.map((r) => `${r.ticket} ${r.step} #${r.nth}${r.after ? ' (real, then changed)' : ''}`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const [work, scenario, real] = process.argv.slice(2);
  console.log(installStandins(work, scenario, real ?? null).join('\n'));
}
