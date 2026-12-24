import { inflateSync } from 'node:zlib';
import { join } from 'node:path';

// Unit 58j: git's answers to the plainest questions, read from the repo's own object files instead of
// a new process each (test/state/fast.js). Only: what a name points at (`rev-parse --verify`), a
// tree's entries (`ls-tree`), objects' bytes (`cat-file --batch`), and "is a in b's history". Anything
// else, or an object that isn't a file of its own (packed), gets `undefined`: git itself is asked.
// MIRAI_STATE_CHECK_GIT=1 asks git as well, every time, and stops on a difference.

export function reader({ readFile, refAt, headOf }) {
  const objects = new Map(); // by id: an object never changes
  const object = (dir, id) => {
    const key = `${dir}\0${id}`;
    if (objects.has(key)) return objects.get(key);
    let raw;
    try {
      raw = inflateSync(readFile(join(dir, 'objects', id.slice(0, 2), id.slice(2))));
    } catch {
      return undefined;
    }
    const nul = raw.indexOf(0);
    const o = { type: raw.subarray(0, nul).toString('latin1').split(' ')[0], body: raw.subarray(nul + 1) };
    if (o.type === 'commit') {
      const head = o.body.toString('latin1').split('\n\n', 1)[0].split('\n');
      o.tree = head[0].slice(5);
      o.parents = head.filter((l) => l.startsWith('parent ')).map((l) => l.slice(7));
    }
    if (o.type === 'tree') {
      o.entries = [];
      for (let at = 0; at < o.body.length;) {
        const sp = o.body.indexOf(0x20, at);
        const end = o.body.indexOf(0, sp);
        o.entries.push({ mode: o.body.subarray(at, sp).toString('latin1').padStart(6, '0'), name: o.body.subarray(sp + 1, end).toString('utf8'), id: o.body.subarray(end + 1, end + 21).toString('hex') });
        at = end + 21;
      }
    }
    objects.set(key, o);
    return o;
  };
  const kindOf = (mode) => (mode === '040000' ? 'tree' : mode === '160000' ? 'commit' : 'blob');

  // A name → { id } | { missing: true } | undefined (git must say).
  const resolve = (dir, name) => {
    const m = /^(HEAD|refs\/[A-Za-z0-9._/-]+|[0-9a-f]{40})((?:\^\{(?:commit|tree)\}|\^[12]|\^(?![{0-9]))*)(?::(.*))?$/.exec(name);
    if (!m) return undefined;
    let id;
    if (/^[0-9a-f]{40}$/.test(m[1])) id = m[1];
    else {
      let ref = m[1];
      if (ref === 'HEAD') {
        const h = headOf(dir);
        if (!h) return undefined;
        if (h.sha) id = h.sha;
        ref = h.ref;
      }
      if (!id) id = refAt(dir, ref);
      if (id === undefined) return undefined;
      if (id === null) return { missing: true };
    }
    for (const step of m[2].match(/\^\{(?:commit|tree)\}|\^[12]?/g) ?? []) {
      const o = object(dir, id);
      if (!o) return undefined;
      if (step === '^{commit}') {
        if (o.type !== 'commit') return undefined;
      } else if (step === '^{tree}') {
        if (o.type === 'commit') id = o.tree;
        else if (o.type !== 'tree') return undefined;
      } else {
        if (o.type !== 'commit') return undefined;
        id = o.parents[Number(step[1] ?? 1) - 1];
        if (!id) return { missing: true };
      }
    }
    if (m[3] === undefined) return { id };
    const top = object(dir, id);
    if (!top) return undefined;
    let at = top.type === 'commit' ? top.tree : id;
    if (m[3] === '') return { id: at };
    if (m[3].startsWith('.') && /^\.\.?(\/|$)/.test(m[3])) return undefined;
    for (const part of m[3].split('/')) {
      if (part === '') return undefined;
      const t = object(dir, at);
      if (!t) return undefined;
      if (t.type !== 'tree') return { missing: true };
      const e = t.entries.find((x) => x.name === part);
      if (!e) return { missing: true };
      at = e.id;
    }
    return { id: at };
  };

  const lsTree = (dir, rest) => {
    const cut = rest.indexOf('--');
    const flags = rest.slice(0, cut < 0 ? undefined : cut).filter((a) => a.startsWith('-'));
    const names = rest.slice(0, cut < 0 ? undefined : cut).filter((a) => !a.startsWith('-'));
    const paths = cut < 0 ? [] : rest.slice(cut + 1);
    if (!flags.includes('-z') || flags.some((f) => !['-z', '-r', '-l', '--name-only'].includes(f)) || names.length !== 1 || paths.length > 1) return undefined;
    const root = resolve(dir, names[0].endsWith('^{tree}') ? names[0] : `${names[0]}^{tree}`);
    if (!root) return undefined;
    if (root.missing) return null;
    const out = [];
    const deep = flags.includes('-r');
    let ok = true;
    const line = (e, path) => {
      if (flags.includes('--name-only')) return out.push(`${path}\0`);
      const type = kindOf(e.mode);
      let size = '';
      if (flags.includes('-l')) {
        const o = type === 'blob' ? object(dir, e.id) : null;
        if (type === 'blob' && !o) return (ok = false);
        size = ` ${(o ? String(o.body.length) : '-').padStart(7)}`;
      }
      return out.push(`${e.mode} ${type} ${e.id}${size}\t${path}\0`);
    };
    const walk = (id, at) => {
      const t = object(dir, id);
      if (!t || t.type !== 'tree') return (ok = false);
      for (const e of t.entries) {
        const path = at ? `${at}/${e.name}` : e.name;
        if (deep && e.mode === '040000') walk(e.id, path);
        else line(e, path);
      }
      return ok;
    };
    const path = paths[0] ?? '.';
    if (path === '.' || path === './') walk(root.id, '');
    else {
      const inside = path.endsWith('/');
      const plain = path.replace(/\/+$/, '');
      const cutAt = plain.lastIndexOf('/');
      const parent = cutAt < 0 ? root : resolve(dir, `${root.id}:${plain.slice(0, cutAt)}`);
      if (!parent) return undefined;
      if (!parent.missing) {
        const t = object(dir, parent.id);
        if (!t) return undefined;
        const e = t.type === 'tree' ? t.entries.find((x) => x.name === plain.slice(cutAt + 1)) : null;
        if (e) {
          if (e.mode === '040000' && (inside || deep)) walk(e.id, plain);
          else if (inside) return undefined;
          else line(e, plain);
        }
      }
    }
    return ok ? Buffer.from(out.join('')) : undefined;
  };

  const batch = (dir, input) => {
    const out = [];
    for (const l of String(input).split('\n').filter(Boolean)) {
      const r = resolve(dir, l);
      if (!r || r.missing) return undefined;
      const o = object(dir, r.id);
      if (!o) return undefined;
      out.push(Buffer.from(`${r.id} ${o.type} ${o.body.length}\n`), o.body, Buffer.from('\n'));
    }
    return Buffer.concat(out);
  };

  const inHistory = (dir, a, b) => {
    const from = resolve(dir, `${a}^{commit}`);
    const to = resolve(dir, `${b}^{commit}`);
    if (!from?.id || !to?.id) return undefined;
    const seen = new Set([to.id]);
    const todo = [to.id];
    while (todo.length) {
      const id = todo.pop();
      if (id === from.id) return true;
      const c = object(dir, id);
      if (!c) return undefined;
      for (const p of c.parents) if (!seen.has(p)) seen.add(p), todo.push(p);
    }
    return false;
  };

  const history = (dir, id) => {
    const seen = new Set([id]);
    const todo = [id];
    while (todo.length) {
      const c = object(dir, todo.pop());
      if (!c) return undefined;
      for (const p of c.parents) if (!seen.has(p)) seen.add(p), todo.push(p);
    }
    return seen;
  };
  // The one best common ancestor; git decides when there are several.
  const mergeBase = (dir, a, b) => {
    const from = resolve(dir, `${a}^{commit}`);
    const to = resolve(dir, `${b}^{commit}`);
    if (!from?.id || !to?.id) return undefined;
    const [x, y] = [history(dir, from.id), history(dir, to.id)];
    if (!x || !y) return undefined;
    const both = [...x].filter((id) => y.has(id));
    const best = both.filter((id) => !both.some((o) => o !== id && history(dir, o).has(id)));
    return best.length === 1 ? best[0] : undefined;
  };
  // The paths two trees differ in, in git's order.
  const between = (dir, a, b) => {
    const out = [];
    let ok = true;
    const order = (e) => Buffer.from(e.mode === '040000' ? `${e.name}/` : e.name);
    const walk = (x, y, at) => {
      if (x === y) return;
      const [left, right] = [x, y].map((id) => (id === null ? [] : object(dir, id)?.entries ?? (ok = false, [])));
      const names = new Map();
      for (const [k, list] of [['l', left], ['r', right]]) for (const e of list) {
        const key = order(e).toString('latin1');
        names.set(key, { ...names.get(key), [k]: e });
      }
      for (const [, { l, r }] of [...names].sort(([m], [n]) => (m < n ? -1 : 1))) {
        const e = l ?? r;
        const path = `${at}${e.name}`;
        if (e.mode === '040000') walk(l?.id ?? null, r?.id ?? null, `${path}/`);
        else if (!l || !r || l.id !== r.id || l.mode !== r.mode) out.push(path);
      }
    };
    const [x, y] = [resolve(dir, `${a}^{tree}`), resolve(dir, `${b}^{tree}`)];
    if (!x?.id || !y?.id) return undefined;
    walk(x.id, y.id, '');
    // A file and a folder of one name in the two trees is left to git.
    return ok && !out.some((p) => out.some((o) => o.startsWith(`${p}/`))) ? [...new Set(out)] : undefined;
  };
  const NAMES_ONLY = new Set(['--name-only', '-z', '--no-renames', '--no-ext-diff', '--no-textconv', '--no-color', '--ignore-submodules=none']);

  // { out } with git's bytes, { status } for a plain no, or undefined.
  return {
    forget: () => objects.clear(),
    inHistory,
    // Every object `sha` needs that `there` doesn't have, or undefined when one isn't here on its own.
    missing(dir, sha, has) {
      const out = new Set();
      const todo = [sha];
      while (todo.length) {
        const id = todo.pop();
        if (out.has(id) || has(id)) continue;
        const o = object(dir, id);
        if (!o) return undefined;
        out.add(id);
        if (o.type === 'commit') todo.push(o.tree, ...o.parents);
        if (o.type === 'tree') todo.push(...o.entries.filter((e) => e.mode !== '160000').map((e) => e.id));
      }
      return [...out];
    },
    answer({ cmd, rest }, dir, input) {
      if (cmd === 'rev-parse' && rest.length === 3 && rest[0] === '--verify' && rest[1] === '--quiet') {
        const r = resolve(dir, rest[2]);
        return r === undefined ? undefined : r.missing ? { status: 1, out: Buffer.alloc(0) } : { out: Buffer.from(`${r.id}\n`) };
      }
      if (cmd === 'ls-tree') {
        const r = lsTree(dir, rest);
        return r === undefined || r === null ? undefined : { out: r };
      }
      if (cmd === 'cat-file' && rest.length === 1 && rest[0] === '--batch') {
        const r = batch(dir, input);
        return r === undefined ? undefined : { out: r };
      }
      if (cmd === 'merge-base' && rest.length === 3 && rest[0] === '--is-ancestor') {
        const r = inHistory(dir, rest[1], rest[2]);
        return r === undefined ? undefined : r ? { out: Buffer.alloc(0) } : { status: 1, out: Buffer.alloc(0) };
      }
      if (cmd === 'merge-base' && rest.length === 2 && rest.every((x) => /^[0-9a-f]{40}$/.test(x))) {
        const r = mergeBase(dir, rest[0], rest[1]);
        return r === undefined ? undefined : { out: Buffer.from(`${r}\n`) };
      }
      if (cmd === 'diff' && rest.at(-1) === '--' && rest.includes('--name-only') && rest.includes('-z')) {
        const names = rest.slice(0, -1).filter((a) => !a.startsWith('-'));
        if (names.length !== 2 || rest.slice(0, -1).some((a) => a.startsWith('-') && !NAMES_ONLY.has(a))) return undefined;
        const r = between(dir, names[0], names[1]);
        return r === undefined ? undefined : { out: Buffer.from(r.map((x) => `${x}\0`).join('')) };
      }
      return undefined;
    },
  };
}
