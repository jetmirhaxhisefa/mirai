import { sharedFiles } from '../lint/needs.js';
import { changedLines } from '../store/git.js';

// Unit 58j (58j-P1, rule 5): a ticket that says "Shared file: <path>: only adds its own lines" may
// run beside another that changes the same file, so the build holds it to that. The problems of the
// work tree against `base` (the commit the ticket's own changes start at): [{ path, removed, why }],
// [] when it kept to it.
export function sharedFileProblems({ root, env, base, ticketText }) {
  const shared = new Set(sharedFiles(ticketText));
  if (!shared.size) return [];
  return changedLines(root, base, null, env).files.filter((f) => shared.has(f.path) && f.removed.length).map((f) => ({ path: f.path, removed: f.removed.length, why: `${f.path}: ${f.removed.length} line(s) removed or changed; the ticket says it only adds its own lines there, and another ticket changes the same file` }));
}
