import { readFileSync } from 'node:fs';

// A small text file's content, or null (unit 51i: the plan for the gate block).
export function readTextOrNull(path, maxBytes = 1024 * 1024) {
  try {
    const b = readFileSync(path);
    return b.length > maxBytes ? null : b.toString('utf8');
  } catch {
    return null;
  }
}
