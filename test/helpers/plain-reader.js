import { mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tempDir } from '../tests/run-fixture.js';

// Unit 58j: stand-ins for the plain reader. They answer as real agents do: a line that is missing or a
// range, a file by its path in the project or its last part, markdown around a quote, "Don't build".

// What a reader that read everything opened: each input file, and one file of the code.
export const openedAll = (o, root, code = 'README.md') => [...Object.keys(o.inputs).filter((n) => n !== 'index.json').map((n) => `/launches/l/input/${n}`), join(root, code)];
export const point = (o = {}) => ({ file: 'tickets/SAMPLE-52.md', quote: '**A due date in the past is refused**', problem: 'Nothing says what happens to a date that is already in the past.', consequence: 'The builder picks one, and old tasks may turn red overnight.', certainty: 'Sure', ...o });

// A stand-in `claude` for real launches: each run opens what it was given, then answers with the next of
// `answers`. `code`: a file of the project it opens too; `skip`: an input it leaves unread.
export function readingClaude(answers, { code, skip = 'nothing' }) {
  const dir = realpathSync(tempDir('reader'));
  mkdirSync(join(dir, 'seen'));
  answers.forEach((a, i) => writeFileSync(join(dir, `r${i}.json`), `${JSON.stringify({ type: 'result', subtype: 'success', is_error: false, num_turns: 9, usage: { input_tokens: 5, output_tokens: 6 }, result: 'done', structured_output: a })}\n`));
  writeFileSync(join(dir, 'n'), '0');
  const path = join(dir, 'claude');
  writeFileSync(path, `#!/bin/sh
if [ "$1" = "--version" ]; then echo "2.1.316 (Claude Code)"; exit 0; fi
n=$(cat ${dir}/n); echo $((n+1)) > ${dir}/n
for a in "$@"; do printf '%s\\n' "$a"; [ "$prev" = --add-dir ] && in="$a"; prev="$a"; done > ${dir}/seen/args$n
cat "$PWD/.git/HEAD" > ${dir}/seen/head$n
echo '{"type":"system","subtype":"init","permissionMode":"dontAsk"}'
i=0
for f in "$in"/*.md "$PWD/${code}"; do
  case "$f" in */${skip}) continue;; esac
  i=$((i+1)); printf '{"type":"assistant","message":{"content":[{"type":"tool_use","id":"t%s","name":"Read","input":{"file_path":"%s"}}]}}\\n' "$i" "$f"
done
cat ${dir}/r$n.json
`, { mode: 0o755 });
  return { path, dir };
}
