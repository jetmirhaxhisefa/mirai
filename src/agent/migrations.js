// Unit 58j (T2): whether a built migration only adds. Under a start signature a migration is built
// without your eyes, so the built file is read again before review: one that drops, renames, truncates,
// updates or deletes, or changes a column's type, waits for you, and so does one in a language MIRAI
// has no words for. Only the way back (`down()`) is exempt. A word list, read strictly: a false
// alarm costs you a look, never data.

const MIGRATION = /(^|\/)migrations?\//i;
export const isMigration = (path) => MIGRATION.test(String(path ?? ''));

const blank = (t) => t.replace(/[^\n]/g, ' ');
// The text without its comments, line numbers kept. Strings stay: SQL lives in them.
const bare = (text, kinds) => kinds.reduce((t, re) => t.replace(re, blank), text);

// A PHP class's `down()` blanked out, by its braces; a file whose braces don't close stays whole.
function withoutDown(text) {
  const at = /\bfunction\s+down\s*\([^)]*\)[^{;]*\{/.exec(text);
  if (!at) return text;
  let depth = 0;
  for (let i = at.index + at[0].length - 1; i < text.length; i++) {
    if (text[i] === '{') depth++;
    else if (text[i] === '}' && --depth === 0) return text.slice(0, at.index) + blank(text.slice(at.index, i + 1)) + text.slice(i + 1);
  }
  return text;
}
const SQL_WORDS = /\b(drop|rename|truncate|update|delete|replace|modify|change|alter\s+column|alter\s+table\s+\S+\s+alter|merge\s+into)\b/i;
const LANGUAGES = Object.freeze({
  php: {
    read: (t) => withoutDown(bare(t, [/\/\*[^]*?\*\//g, /(?<!:)\/\/[^\n]*/g, /(^|\s)#(?!\[)[^\n]*/gm])),
    // A call by name (Schema::drop…, ->change(), DB::statement()), whatever it is called on.
    words: /\b(drop\w*|rename\w*|truncate\w*|update\w*|upsert|delete\w*|forceDelete\w*|destroy|change|modify\w*|alter\w*|statement|unprepared|raw|exec|query)\s*\(/i,
  },
  sql: { read: (t) => bare(t, [/\/\*[^]*?\*\//g, /--[^\n]*/g]).replace(/\bon\s+(delete|update)\b/gi, blank), words: SQL_WORDS },
});

// Why one migration file waits for you, or null: "<path>:<line>: …".
export function migrationProblem(path, text) {
  const lang = LANGUAGES[/\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? ''];
  if (!lang) return `${path}: MIRAI can't read what this migration does`;
  const lines = lang.read(String(text ?? '')).split('\n');
  for (const [i, l] of lines.entries()) {
    const m = lang.words.exec(l);
    if (m) return `${path}:${i + 1}: ${m[1].toLowerCase()} changes data or a column that is there already`;
  }
  return null;
}
