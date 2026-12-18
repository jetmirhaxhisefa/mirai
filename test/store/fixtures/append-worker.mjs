// Test-only worker for T5: appends `count` note events to the store of `cwd` (unit 05a).
// Unit 56d (F187): with a `go` path, it says it's ready (<go>.<name>.ready) and waits for <go>
// before its first append, so all the writers start together (on a fast runner a writer could
// finish before the next one started, and the overlap check failed 1 run in 3).
import { existsSync, writeFileSync } from 'node:fs';
import { openStore } from '../../../src/store/home.js';
import { appendEvent } from '../../../src/store/journal.js';

const [cwd, home, name, count, go] = process.argv.slice(2);
const store = openStore({ cwd, env: { HOME: home, PATH: process.env.PATH } });
if (go) {
  writeFileSync(`${go}.${name}.ready`, '');
  const nap = new Int32Array(new SharedArrayBuffer(4));
  for (let waited = 0; !existsSync(go) && waited < 30_000; waited += 5) Atomics.wait(nap, 0, 0, 5);
}
for (let i = 0; i < Number(count); i += 1) {
  appendEvent(store, { type: 'note', by: 'script', message: `${name}:${i}` });
}
