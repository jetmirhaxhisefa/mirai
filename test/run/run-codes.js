import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

// Unit 56d (56d-8): the error codes thrown on the run path, read from the source: every file the
// run imports (drive.js and queue.js, their whole import closure), and in each one the codes its
// refusals carry (`fail(…, 'code')`, `refuse(…)`, `hostError(…)`, `{ code: '…' }` beside an
// Error, `err.code = '…'`). A static read, so a new refusal anywhere on the path shows up here.

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const ROOTS = ['src/run/drive.js', 'src/run/queue.js'];

export function runPathFiles(roots = ROOTS) {
  const seen = new Set();
  const queue = roots.map((r) => join(ROOT, r));
  while (queue.length) {
    const f = queue.pop();
    if (seen.has(f) || !existsSync(f)) continue;
    seen.add(f);
    const text = readFileSync(f, 'utf8');
    for (const m of text.matchAll(/(?:import|export)[^'";]*?from\s+'(\.[^']+)'/g)) queue.push(resolve(dirname(f), m[1]));
    for (const m of text.matchAll(/import\(\s*'(\.[^']+)'\s*\)/g)) queue.push(resolve(dirname(f), m[1]));
  }
  return [...seen].sort();
}

const CODE = "'([a-z][a-z0-9-]{1,63})'";
const PATTERNS = [
  new RegExp(`\\b(?:fail|refuse|hostError)\\([^\\n]*?,\\s*${CODE}`, 'g'),
  new RegExp(`(?:Error|Object\\.assign)\\([^\\n]*?\\bcode:\\s*${CODE}`, 'g'),
  new RegExp(`\\.code\\s*=\\s*${CODE}`, 'g'),
];

// code → [files]
export function runPathCodes(files = runPathFiles()) {
  const codes = new Map();
  for (const f of files) {
    const text = readFileSync(f, 'utf8');
    for (const re of PATTERNS) {
      for (const m of text.matchAll(re)) {
        const list = codes.get(m[1]) ?? [];
        const rel = relative(ROOT, f);
        if (!list.includes(rel)) list.push(rel);
        codes.set(m[1], list);
      }
    }
  }
  return codes;
}

// A function's body, by brace depth from its first `{` after the parameter list.
export function functionBody(source, name) {
  const at = source.indexOf(`export function ${name}(`);
  if (at < 0) return null;
  const open = source.indexOf('{', source.indexOf(')', at));
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === '{') depth++;
    else if (source[i] === '}') {
      depth--;
      if (depth === 0) return source.slice(open, i + 1);
    }
  }
  return null;
}
export const ifCount = (body) => (body.match(/\bif\s*\(/g) ?? []).length;
