import { adrSettings } from '../adr/adr.js';
import { catBlobs, lsTree } from '../store/git.js';
import { leftOutWhy } from './fit.js';

// Unit 58i (58i-6): the launch's read-only docs/ folder (input/files/docs/), the approved commit's
// documents read from git objects, never the work tree: the docs root, the ADR folder and
// .mirai/context. 58h's fitter still picks the core of input/files/; what it leaves out is named
// with its docs/ path. Links, .env* files and files over 1 MiB are never copied; past 2000 files or
// 16 MiB the rest is left out (the left-out words then say the checkout).
export const DOCS_LIMITS = Object.freeze({ files: 2000, bytes: 16 * 1024 * 1024, file: 1024 * 1024 });
const SEGMENT = /^(?!\.{1,2}$)[A-Za-z0-9._@+-][A-Za-z0-9._@+ -]{0,127}$/;
export const docsPathOk = (p) => typeof p === 'string' && p.length <= 512 && p.split('/').every((s) => SEGMENT.test(s) && !/^\.env/i.test(s));

export function docsRoots(config) {
  return [...new Set([String(config?.docs?.root ?? 'docs/mirai').replace(/\/+$/, ''), adrSettings(config).folder, '.mirai/context'])].filter((r) => docsPathOk(r));
}

// [{ path, bytes: Buffer }] at `commit`, sorted by path; and how many were left out for the caps.
export function commitDocs({ root, commit, env, roots, limits = DOCS_LIMITS }) {
  const seen = new Set();
  const entries = [];
  for (const r of roots) {
    for (const e of lsTree(root, commit, r, env, { recursive: true, sizes: true }) ?? []) {
      if (e.type !== 'blob' || e.mode === '120000' || e.size === null || e.size > limits.file || !docsPathOk(e.path) || seen.has(e.path)) continue;
      seen.add(e.path);
      entries.push(e);
    }
  }
  entries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));
  const kept = [];
  let bytes = 0;
  for (const e of entries) {
    if (kept.length >= limits.files || bytes + e.size > limits.bytes) break;
    kept.push(e);
    bytes += e.size;
  }
  const blobs = catBlobs(root, [...new Set(kept.map((e) => e.sha))], env, { maxBytes: limits.file, maxTotal: bytes + 1024 });
  const files = kept.flatMap((e) => (blobs.get(e.sha) ? [{ path: e.path, bytes: blobs.get(e.sha) }] : []));
  return { files, bytes: files.reduce((n, f) => n + f.bytes.length, 0), skipped: entries.length - files.length };
}

// The words for a left-out file that is in docs/.
export const docsWhy = (path) => `over the input cap: left out of this folder whole; read it at docs/${path} beside these files (the approved commit's copy)`;

// The inputs with index.json's left_out pointed at docs/: each entry whose path is in `paths` gets
// its docs_path and the words above; the others keep the fitter's.
export function pointLeftOut(inputs, paths) {
  let idx;
  try {
    idx = JSON.parse(inputs?.['index.json'] ?? 'null');
  } catch {
    return inputs;
  }
  if (!idx || !Array.isArray(idx.left_out) || !idx.left_out.length) return inputs;
  let changed = false;
  idx.left_out = idx.left_out.map((x) => {
    if (!x || typeof x.path !== 'string' || !paths.has(x.path)) return x;
    changed = true;
    return { ...x, why: docsWhy(x.path), docs_path: `docs/${x.path}` };
  });
  return changed ? { ...inputs, 'index.json': `${JSON.stringify(idx, null, 2)}\n` } : inputs;
}

export { leftOutWhy };
