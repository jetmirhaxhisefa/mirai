import { closeSync, fstatSync, openSync, readSync } from 'node:fs';

// What a Claude Code binary allows, read from the binary without running it (unit 18a, probe
// R1): the keys its settings schema takes under `sandbox`, and the rule lines of the base macOS
// sandbox profile it writes for every sandboxed command. A native build carries a readable copy
// of its JavaScript; both are found there by an anchor:
// - the profile: from the array that starts with the string "(version 1)" to the end of the
//   function that holds it; every string in that stretch that starts with "(" (after spaces) is a
//   rule line, including the ones it pushes later or only on a condition (18a review: reading only
//   the array missed about half of them);
// - the settings keys: from the object that starts `{allowedDomains:` (the network settings) to
//   the end of the object that holds `failIfUnavailable:` (the sandbox settings), every object key,
//   quoted or not. Nesting isn't kept: a new key shows as a new name, but a new nested key with a
//   name already listed (`enabled`, `mode`) doesn't.
// - the permission settings keys (unit 18b): the one object that starts `{allow:` and holds `deny:`
//   and `disableBypassPermissionsMode:`;
// - each settings object's own keys (unit 18b): a known name added to another object (a new
//   `enabled` under `network`) changes that object's list, so it shows.
// Each anchor must be found exactly once, or the facts are `null` ("unknown"), never a guess.
// R1 read 2.1.300 to 2.1.314 this way: the same result twice from one binary, and the one change
// in that range (`allowNestedUserNamespaces`, new in 2.1.310) seen.
//
// Unit 51l (pilot F114): from 2.1.339 Claude Code ships its JavaScript compiled to bytecode (the
// main module is marked `// @bun @bytecode` and its source isn't in the file). Its strings are still
// there, packed one after another with nothing between them, so no anchor and no object can be read.
// For such a build (`layout: 'bytecode'`) the reader gives what still holds in both layouts:
// - `absent`: which of the listed keys, object keys and profile-line parts (the adapter data, given
//   as `expect`) aren't anywhere in the file (one gone is `unknown`, as before);
// - `profile_terms`: every sandbox profile operation (`(allow file-read*`, `(deny default`) and
//   every simple filter (`(literal "/dev/null")`, `(global-name "…")`) found anywhere in the file;
//   a new one is red, in both layouts.
// A new settings key can't be told apart in a compiled build: the S1 note says so, and the red
// team's live cases are what show the sandbox still holds.

const CHUNK = 64 << 20;
const PROFILE_ANCHOR = '["(version 1)",';
const KEYS_ANCHOR = '{allowedDomains:';
const KEYS_END = 'failIfUnavailable:';
const PERMISSIONS_ANCHOR = '{allow:';
const PERMISSIONS_HAS = ['deny', 'disableBypassPermissionsMode'];
const WINDOW = 400_000;
const BYTECODE_MARK = '// @bun @bytecode';
const OVERLAP = 1024;
// The sandbox profile's words (unit 51l): an operation an `allow` or `deny` names, and a filter
// with one plain argument. `with message` is left out: its text changes with every build.
const TERM_OP = /\((allow|deny) ([a-z][a-z0-9*-]{1,60})/g;
const TERM_FILTER = /\((literal|subpath|prefix|regex|path-regex|global-name|global-name-prefix|sysctl-name|iokit-registry-entry-class|iokit-user-client-class|local ip|remote ip|socket-domain|socket-protocol|target) ("[^"\n]{0,200}"|#"[^"\n]{0,200}"|[A-Za-z0-9_-]{1,60})\)/g;

function findAll(fd, size, pattern) {
  const pat = Buffer.from(pattern, 'latin1');
  const hits = new Set();
  const buf = Buffer.alloc(CHUNK + pat.length);
  for (let pos = 0; pos < size; pos += CHUNK) {
    const n = readSync(fd, buf, 0, Math.min(CHUNK + pat.length, size - pos), pos);
    const view = buf.subarray(0, n);
    for (let i = view.indexOf(pat); i !== -1; i = view.indexOf(pat, i + 1)) hits.add(pos + i);
  }
  return [...hits];
}

function readAt(fd, at, len) {
  const b = Buffer.alloc(len);
  const n = readSync(fd, b, 0, len, at);
  return b.subarray(0, n).toString('latin1');
}

// The file in overlapping pieces, as text (latin1), for the scans that need no anchor.
function eachPiece(fd, size, fn) {
  const buf = Buffer.alloc(CHUNK + OVERLAP);
  for (let pos = 0; pos < size; pos += CHUNK) {
    const n = readSync(fd, buf, 0, Math.min(CHUNK + OVERLAP, size - pos), pos);
    fn(buf.subarray(0, n));
  }
}

// One profile term, the same in both layouts: a template's `${name}` is `${}`; anything with a
// byte that isn't printable text is no term.
const normTerm = (t) => (/[^\x20-\x7e]/.test(t) ? null : t.replace(/\$\{[^}]*\}/g, '${}'));

// The profile terms in a text (exported for the tests).
export function termsIn(text) {
  const out = new Set();
  for (const re of [TERM_OP, TERM_FILTER]) {
    re.lastIndex = 0;
    for (let m = re.exec(text); m; m = re.exec(text)) {
      const t = normTerm(re === TERM_OP ? `(${m[1]} ${m[2]}` : m[0]);
      if (t) out.add(t);
    }
  }
  return out;
}

// The literal parts of a listed profile line: the text between its `${}`, each at least 2 long.
export const ruleParts = (rule) => rule.split('${}').filter((p) => p.length >= 2);

// Which of `needles` are in no piece of the file. Each is looked for until found.
function absentFrom(fd, size, needles) {
  const left = new Set(needles);
  if (!left.size) return [];
  eachPiece(fd, size, (piece) => {
    for (const n of [...left]) if (piece.includes(Buffer.from(n, 'latin1'))) left.delete(n);
  });
  return needles.filter((n) => left.has(n));
}

// A string-aware scan of minified JavaScript: strings (quoted and template, with `${…}` parts
// skipped), identifiers and punctuation, comments and regex literals skipped. With `stop`, it
// ends where the bracket depth falls below where it started (`tokens.end`).
export function scan(src, { stop = true } = {}) {
  const out = [];
  let depth = 0;
  let i = 0;
  let prev = '(';
  const skipString = (j, q) => {
    j++;
    while (j < src.length && src[j] !== q) j += src[j] === '\\' ? 2 : 1;
    return j + 1;
  };
  while (i < src.length) {
    const c = src[i];
    if (c === '"' || c === "'") {
      let j = i + 1;
      let s = '';
      while (j < src.length && src[j] !== c) {
        if (src[j] === '\\') {
          s += src[j + 1] ?? '';
          j += 2;
        } else s += src[j++];
      }
      out.push({ kind: 'str', text: s });
      i = j + 1;
      prev = 'str';
      continue;
    }
    if (c === '`') {
      let j = i + 1;
      let s = '';
      while (j < src.length && src[j] !== '`') {
        if (src[j] === '\\') {
          s += src[j + 1] ?? '';
          j += 2;
        } else if (src[j] === '$' && src[j + 1] === '{') {
          let d = 1;
          j += 2;
          while (j < src.length && d > 0) {
            if (src[j] === '{') d++;
            else if (src[j] === '}') d--;
            if (src[j] === '"' || src[j] === "'") j = skipString(j, src[j]);
            else j++;
          }
          s += '${}';
        } else s += src[j++];
      }
      out.push({ kind: 'str', text: s });
      i = j + 1;
      prev = 'str';
      continue;
    }
    if (c === '/' && src[i + 1] === '/') {
      while (i < src.length && src[i] !== '\n') i++;
      continue;
    }
    if (c === '/' && src[i + 1] === '*') {
      const e = src.indexOf('*/', i + 2);
      i = e < 0 ? src.length : e + 2;
      continue;
    }
    if (c === '/' && /[(,=:[!&|?{};]/.test(prev)) {
      let j = i + 1;
      let cls = false;
      while (j < src.length && (src[j] !== '/' || cls)) {
        if (src[j] === '\\') j++;
        else if (src[j] === '[') cls = true;
        else if (src[j] === ']') cls = false;
        j++;
      }
      i = j + 1;
      while (/[a-z]/.test(src[i] ?? '')) i++;
      prev = 'regex';
      continue;
    }
    if (/[A-Za-z_$]/.test(c)) {
      let j = i;
      while (j < src.length && /[\w$]/.test(src[j])) j++;
      const word = src.slice(i, j);
      out.push({ kind: 'ident', text: word });
      prev = word === 'return' ? '(' : 'ident';
      i = j;
      continue;
    }
    if (/\s/.test(c)) {
      i++;
      continue;
    }
    if ('{(['.includes(c)) depth++;
    if ('})]'.includes(c)) {
      depth--;
      if (depth < 0 && stop) {
        out.end = i;
        return out;
      }
    }
    out.push({ kind: 'punct', text: c });
    prev = c;
    i++;
  }
  out.end = i;
  return out;
}

// The profile's rule lines from the text that starts at the anchor's "[", to the end of the
// function around it.
export function profileRules(src) {
  const toks = scan(src);
  return [...new Set(toks.filter((t) => t.kind === 'str' && /^\s*\(/.test(t.text)).map((t) => t.text.trim()))].sort();
}

// The settings keys from the text that starts at `{allowedDomains:`; null when the sandbox
// object isn't in it.
export function settingsKeys(src) {
  const f = src.indexOf(KEYS_END);
  if (f < 0) return null;
  const end = f + scan(src.slice(f)).end;
  const toks = scan(src.slice(0, end + 1), { stop: false });
  const keys = new Set();
  for (let k = 1; k < toks.length - 1; k++) {
    if ((toks[k].kind === 'ident' || toks[k].kind === 'str') && toks[k + 1].text === ':' && (toks[k - 1].text === '{' || toks[k - 1].text === ',')) keys.add(toks[k].text);
  }
  return [...keys].sort();
}

// The key list of every object literal in `src` (outside strings), each as one string of its
// sorted keys, sorted. Nested objects are listed on their own.
export function objectsIn(src) {
  const toks = scan(src, { stop: false });
  const frames = [];
  const out = new Set();
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.kind === 'punct' && '{(['.includes(t.text)) frames.push(t.text === '{' ? new Set() : null);
    else if (t.kind === 'punct' && '})]'.includes(t.text)) {
      const f = frames.pop();
      if (f && f.size) out.add([...f].sort().join(' '));
    } else if ((t.kind === 'ident' || t.kind === 'str') && toks[k + 1]?.text === ':' && ['{', ','].includes(toks[k - 1]?.text)) {
      const top = frames.at(-1);
      if (top) top.add(t.text);
    }
  }
  return [...out].sort();
}

// The permission settings object's keys from the text that starts at `{allow:`; null when it
// isn't that object.
export function permissionKeys(src) {
  const toks = scan(src.slice(1));
  const keys = new Set();
  let depth = 0;
  for (let k = 0; k < toks.length; k++) {
    const t = toks[k];
    if (t.kind === 'punct' && '{(['.includes(t.text)) depth++;
    else if (t.kind === 'punct' && '})]'.includes(t.text)) depth--;
    else if (depth === 0 && (t.kind === 'ident' || t.kind === 'str') && toks[k + 1]?.text === ':' && (k === 0 || toks[k - 1]?.text === ',')) keys.add(t.text);
  }
  return PERMISSIONS_HAS.every((h) => keys.has(h)) ? [...keys].sort() : null;
}

// { layout, settings_keys, settings_objects, permission_keys, profile_rules, profile_terms, absent,
// why, notes }: each list sorted, or null when its anchor wasn't found exactly once (the
// permissions: in one form); `why` says, per list, why it's null; `notes` lists each once.
// `expect`: the adapter data (`[strict.binary]`), for `absent`; without it `absent` is null.
export function readBinaryFacts(path, expect = null) {
  const fd = openSync(path, 'r');
  try {
    const size = fstatSync(fd).size;
    const why = {};
    const profileHits = findAll(fd, size, PROFILE_ANCHOR);
    let profile = null;
    if (profileHits.length === 1) profile = profileRules(readAt(fd, profileHits[0], WINDOW));
    else why.profile_rules = `the sandbox profile's anchor was found ${profileHits.length} times, not once`;
    const keyHits = findAll(fd, size, KEYS_ANCHOR).map((at) => ({ at, keys: settingsKeys(readAt(fd, at, WINDOW)) })).filter((h) => h.keys);
    let keys = null;
    let objects = null;
    if (keyHits.length === 1) {
      keys = keyHits[0].keys;
      const src = readAt(fd, keyHits[0].at, WINDOW);
      const f = src.indexOf(KEYS_END);
      objects = objectsIn(src.slice(0, f + scan(src.slice(f)).end + 1));
    } else {
      why.settings_keys = `the settings schema's anchor was found ${keyHits.length} times, not once`;
      why.settings_objects = why.settings_keys;
    }
    // The permissions object is written more than once in the binary, the same each time: its
    // copies must agree on one list, or it's unknown (18b review: not "exactly once" like the rest).
    const permHits = findAll(fd, size, PERMISSIONS_ANCHOR).map((at) => permissionKeys(readAt(fd, at, 20_000))).filter(Boolean);
    const unique = [...new Set(permHits.map((h) => h.join(' ')))];
    let permissions = null;
    if (unique.length === 1) permissions = unique[0].split(' ');
    else why.permission_keys = `the permission settings were found in ${unique.length} different forms, not one`;
    if (profile && profile.length === 0) {
      profile = null;
      why.profile_rules = 'the sandbox profile had no rule lines';
    }
    // Unit 51l: a compiled build has none of the anchors and the bytecode mark.
    const anyAnchor = profileHits.length > 0 || keyHits.length > 0 || permHits.length > 0;
    const layout = !anyAnchor && findAll(fd, size, BYTECODE_MARK).length > 0 ? 'bytecode' : 'source';
    if (layout === 'bytecode') {
      const said = 'this Claude Code ships its code compiled (bytecode): its settings and its sandbox profile are no longer readable as code';
      for (const k of ['settings_keys', 'settings_objects', 'permission_keys', 'profile_rules']) why[k] = said;
    }
    const terms = new Set();
    eachPiece(fd, size, (piece) => {
      for (const t of termsIn(piece.toString('latin1'))) terms.add(t);
    });
    let absent = null;
    if (expect && typeof expect === 'object') {
      const list = (x) => (Array.isArray(x) ? x : []);
      const objectKeys = [...new Set(list(expect.settings_objects).flatMap((o) => o.split(' ')))];
      const parts = [...new Set(list(expect.profile_rules).flatMap(ruleParts))];
      const gone = new Set(absentFrom(fd, size, [...new Set([...list(expect.settings_keys), ...list(expect.permission_keys), ...objectKeys, ...parts])]));
      absent = {
        settings_keys: list(expect.settings_keys).filter((k) => gone.has(k)),
        settings_objects: objectKeys.filter((k) => gone.has(k)),
        permission_keys: list(expect.permission_keys).filter((k) => gone.has(k)),
        profile_rules: list(expect.profile_rules).filter((r) => ruleParts(r).some((p) => gone.has(p))),
      };
    }
    return { layout, settings_keys: keys, settings_objects: objects, permission_keys: permissions, profile_rules: profile, profile_terms: [...terms].sort(), absent, why, notes: [...new Set(Object.values(why))] };
  } finally {
    closeSync(fd);
  }
}
