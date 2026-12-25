import { readdirSync, readFileSync, lstatSync, realpathSync } from 'node:fs';
import { join, isAbsolute, sep } from 'node:path';

import { ConfigError } from '../cli/errors.js';
import { STEPS } from './defaults.js';
import { readConfigFile } from './load.js';
import { validate } from './schema.js';
import { deepFreeze } from '../util/freeze.js';
import { readFrontmatter } from '../lint/frontmatter.js';
import { globProblem } from '../util/glob.js';

// The registry core (unit 03b, D-37): agents and document types as checked data. Long text
// (prompts, templates, checklists) lives in .md files next to the definitions, referenced by a
// relative path that must stay inside the registry folder.

const NAME = /^[a-z][a-z0-9-]*$/;
const mdPath = { type: 'string', pattern: /\.md$/, patternHint: 'a relative path to a .md file' };
// One line of at most 1,024 characters: the portable limit for a skill's description
// (research/08 §5.1), used for agents too.
// Printable characters only (no C0/C1 controls, line or paragraph separators, or a byte-order
// mark), so every YAML reader, MIRAI's own included, reads the rendered frontmatter the same.
const description = (max) => ({ type: 'string', pattern: new RegExp(`^(?=[^]{1,${max}}$)[^\\x00-\\x1f\\x7f-\\x9f\\u2028\\u2029\\ufeff]+$`), patternHint: `one line of at most ${max} printable characters` });
const DESCRIPTION = description(1024);
// An agent's description gets MIRAI's launcher note added when it's rendered (unit 11), so it
// stays within 1,024 with the note.
const AGENT_DESCRIPTION = description(950);
// Tool names as Claude Code spells them (Read, Grep, Edit, Bash, mcp__<server>__<tool>): the
// shared vocabulary of agent definitions; other tools' renderers translate them (unit 11).
const WRITE_TOOLS = Object.freeze(['Write', 'Edit', 'MultiEdit', 'NotebookEdit', 'Bash']);
// Tools no launch ever gets (unit 13b's floor; src/launch/strict.js adds the profile's own): data,
// an overlay included (unit 37), can't give an agent one of them.
export const FLOOR_DENY_TOOLS = Object.freeze(['WebFetch', 'WebSearch', 'Task', 'Agent']);
const NAME_LIST = { type: 'array', items: { type: 'string', pattern: /^[A-Za-z][A-Za-z0-9._-]{0,80}$/, patternHint: 'a name such as "dataviz"' } };
const TOOL_LIST = { type: 'array', minItems: 1, items: { type: 'string', pattern: /^[A-Za-z][A-Za-z0-9_-]*$/, patternHint: 'a tool name such as "Read"' } };
const RELATIVE = { type: 'string', pattern: /^(?!\/)(?!.*(^|\/)\.{1,2}(\/|$))[A-Za-z0-9._@/-]+$/, patternHint: 'a relative path inside the repo, without "." or ".." parts' };

const AGENT = {
  type: 'table',
  fields: {
    kind: { type: 'enum', values: ['agent'] },
    schema_version: { type: 'integer', min: 1, max: 1 },
    name: { type: 'string', pattern: /^mirai-[a-z0-9-]+$/, patternHint: 'for example "mirai-developer"' },
    // A role's name (unit 21a): what its runs may change and its step, which picks the tier.
    role: { type: 'string', pattern: NAME, patternHint: 'for example "developer"' },
    // The agent's persona (unit 38b): the name MIRAI's output gives it, "Kai (mirai-developer)" the
    // first time, then "Kai" (src/agent/names.js). Every agent of MIRAI's has one (a test checks);
    // the schema leaves it optional so a framework copy from before 38b still loads and is named as
    // such. An overlay can't set it.
    persona: { type: 'string', pattern: /^[A-Z][a-z]{1,19}$/, patternHint: 'one capitalised word of 2 to 20 letters' },
    // What the agent is for, in one line: tools list agents by it (unit 11).
    description: AGENT_DESCRIPTION,
    read_only: { type: 'boolean' },
    prompt: mdPath,
    may_write: {
      type: 'table',
      fields: {
        paths: {
          type: 'array',
          items: { type: 'string', pattern: /^(?!\/)(?!.*(^|\/)\.\.(\/|$))[^\\\s]+$/, patternHint: 'a relative glob inside the repo, without ".."' },
        },
      },
    },
    tools: { type: 'table', fields: { allowed: { type: 'array', items: { type: 'string', pattern: /^[A-Za-z][A-Za-z0-9_-]*$/ } } }, required: ['allowed'] },
    // Unit 64 (decision 3): the one agent that may read the web, through WebFetch only and only from
    // the fixed list of package and documentation sites ([design] fetch_domains adds a project's own
    // docs). Its launches run under a template of its own (agent-<name>-read-write) whose floor keeps
    // WebSearch, Task and Agent denied and the shell's network empty. Only the architect has it.
    // Unit 65b: `search-results`, the design research run's (mirai-design-research): web search, and a
    // fetch only of a URL its own searches returned, under the `research` template.
    web: { type: 'table', fields: { fetch: { type: 'enum', values: ['fixed-list', 'search-results'] } }, required: ['fetch'] },
    // Unit 42b: `investigation`, the investigation's code launch (mirai-investigation): your code read
    // only, run_tests, finding.md its one output, no shell and no web, under the `investigation`
    // template. Only that agent has it.
    // Unit 50: `qa`, the QA agent (mirai-qa, Ivy): read only, run_tests with her levels and the named
    // QA commands, Write in her scratch folder, no shell, no web, under `agent-mirai-qa-read-only`.
    // Unit 51: `qa-e2e`, Ivy's E2E step (mirai-qa-e2e): black-box reads, Write and Edit under the
    // project's e2e_paths only, run_tests with the E2E and script levels, no shell, no web, under
    // `agent-mirai-qa-e2e-read-only`.
    cage: { type: 'enum', values: ['investigation', 'qa', 'qa-e2e'] },
  },
  required: ['kind', 'schema_version', 'name', 'role', 'description', 'read_only', 'prompt', 'tools'],
  check(value, path, report) {
    if (value.web?.fetch === 'fixed-list' && (value.name !== 'mirai-architect' || value.read_only === true)) report('web', 'only the architect (mirai-architect, read-write) reads the web from the fixed list', undefined, 'web');
    if (value.web?.fetch === 'search-results' && value.name !== 'mirai-design-research') report('web', 'only the design research run (mirai-design-research) searches the web', undefined, 'web');
    if (value.cage === 'investigation' && (value.name !== 'mirai-investigation' || value.read_only !== true || value.web !== undefined)) report('cage', 'only the investigation run (mirai-investigation, read-only, no web) runs in the investigation cage', undefined, 'cage');
    if (value.cage === 'qa' && (value.name !== 'mirai-qa' || value.read_only !== true || value.web !== undefined)) report('cage', 'only the QA agent (mirai-qa, read-only, no web) runs in the QA cage', undefined, 'cage');
    if (value.cage === 'qa-e2e' && (value.name !== 'mirai-qa-e2e' || value.role !== 'qa' || value.read_only !== true || value.web !== undefined)) report('cage', 'only Ivy\'s E2E step (mirai-qa-e2e, role qa, read-only, no web) runs in the E2E cage', undefined, 'cage');
    if (value.read_only === true && (value.may_write?.paths?.length ?? 0) > 0) {
      report('may_write.paths', 'a read-only agent can\'t have may_write.paths', undefined, 'read-only');
    }
    // A rendered agent file without a tools line gets every tool in Claude Code, so the list is
    // required and never empty; a read-only agent gets no tool that writes.
    const allowed = value.tools?.allowed;
    if (Array.isArray(allowed) && allowed.length === 0) report('tools.allowed', 'tools.allowed must list at least one tool (an empty list means every tool to Claude Code)', undefined, 'tools');
    if (value.read_only === true && Array.isArray(allowed)) {
      const writing = allowed.filter((t) => WRITE_TOOLS.includes(t));
      if (writing.length) report('tools.allowed', `a read-only agent can't have ${writing.join(', ')}`, undefined, 'read-only');
    }
  },
};

// A tool profile (unit 11, R-M16): where a tool reads instructions, skills and agents, in your
// work tree (interactive) and in a headless run's plugin folder. `later` names the files the
// adapter will own once their units exist, so nothing else claims them meanwhile.
const ADAPTER = {
  type: 'table',
  fields: {
    kind: { type: 'enum', values: ['adapter'] },
    schema_version: { type: 'integer', min: 1, max: 1 },
    name: { type: 'string', pattern: NAME, patternHint: 'for example "claude-code"' },
    instructions: {
      type: 'table',
      fields: {
        file: RELATIVE,
        import: { type: 'string', pattern: /^@[A-Za-z0-9._/-]+$/, patternHint: 'an import line such as "@AGENTS.md"' },
      },
      required: ['file', 'import'],
    },
    // `commands` (unit 21f): where `/mirai` goes in your sessions; optional, interactive only.
    interactive: { type: 'table', fields: { skills: RELATIVE, agents: RELATIVE, commands: RELATIVE }, required: ['skills', 'agents'] },
    headless: { type: 'table', fields: { skills: RELATIVE, agents: RELATIVE }, required: ['skills', 'agents'] },
    later: { type: 'table', fields: { settings: RELATIVE, mcp: RELATIVE } },
    // The strict bundle's rules as data (unit 13b; research/10). The safe sandbox values and the
    // path rules are code (src/launch/strict.js), so data can add denies but never loosen them.
    strict: {
      type: 'table',
      fields: {
        read_write_tools: TOOL_LIST,
        read_only_tools: TOOL_LIST,
        deny_commands: { type: 'array', minItems: 1, items: { type: 'string', pattern: /^[a-z][a-z0-9 ._-]{0,40}$/, patternHint: 'a command and its first words, such as "git push"' } },
        deny_tools: TOOL_LIST,
        deny_env: { type: 'array', minItems: 1, items: { type: 'string', pattern: /^[A-Z_][A-Z0-9_]{0,63}$/, patternHint: 'an environment variable name' } },
        builtin_version: { type: 'string', pattern: /^\d+\.\d+\.\d+$/, patternHint: 'a Claude Code version such as "2.1.310"' },
        builtin_plugins: NAME_LIST,
        builtin_skills: NAME_LIST,
        builtin_agents: NAME_LIST,
        // Bundled skills MIRAI turns off with Claude Code's skillOverrides (2.1.330's ship-local and
        // steward, 2.1.331's claude-approvals; Jet's "A"). Never in builtin_skills, so a run that still loads one is red.
        builtin_skills_off: NAME_LIST,
        // What the binary allows, as seen on `seen_on` (unit 18a): the red-team run reads both from
        // the installed binary and refuses anything new.
        binary: {
          type: 'table',
          fields: {
            seen_on: { type: 'string', pattern: /^\d+\.\d+\.\d+$/, patternHint: 'a Claude Code version such as "2.1.314"' },
            settings_keys: { type: 'array', minItems: 1, items: { type: 'string', pattern: /^[A-Za-z_$][\w$]{0,80}$/, patternHint: 'a settings key such as "allowedDomains"' } },
            profile_rules: { type: 'array', minItems: 1, items: { type: 'string', pattern: /^\([^\n]{0,400}$/, patternHint: 'one sandbox profile line, starting with "("' } },
            // Unit 18b: each settings object's own keys (space-separated), and the permission keys.
            settings_objects: { type: 'array', minItems: 1, items: { type: 'string', pattern: /^[A-Za-z_$][\w$-]{0,80}( [A-Za-z_$][\w$-]{0,80}){0,80}$/, patternHint: 'an object\'s keys, separated by spaces' } },
            permission_keys: { type: 'array', minItems: 1, items: { type: 'string', pattern: /^[A-Za-z_$][\w$]{0,80}$/, patternHint: 'a settings key such as "deny"' } },
            // Unit 51l (F114): the sandbox profile's terms found anywhere in the binary (an allowed or
            // denied operation, a filter with one plain argument), as seen on `terms_seen_on`; read
            // the same way from a compiled build, where the lists above can only be looked for.
            profile_terms: { type: 'array', minItems: 1, items: { type: 'string', pattern: /^\((allow|deny) [a-z][a-z0-9*-]{1,60}$|^\([a-z][a-z -]{1,40} [^\n]{1,210}\)$/, patternHint: 'an operation such as "(allow file-read*" or a filter such as "(literal \"/dev/null\")"' } },
            terms_seen_on: { type: 'string', pattern: /^\d+\.\d+\.\d+$/, patternHint: 'a Claude Code version such as "2.1.339"' },
          },
          required: ['seen_on', 'settings_keys', 'profile_rules', 'settings_objects', 'permission_keys'],
        },
      },
      required: ['read_write_tools', 'read_only_tools', 'deny_commands', 'deny_tools', 'deny_env', 'builtin_version', 'builtin_plugins', 'builtin_skills', 'builtin_agents'],
      check(value, path, report) {
        const writing = (value.read_only_tools ?? []).filter((t) => WRITE_TOOLS.includes(t));
        if (writing.length) report(`${path}.read_only_tools`, `read_only_tools can't include ${writing.join(', ')}`, undefined, 'read-only');
        const both = (value.builtin_skills_off ?? []).filter((s) => (value.builtin_skills ?? []).includes(s));
        if (both.length) report(`${path}.builtin_skills_off`, `a skill MIRAI turns off can't also be one a run may load (${both.join(', ')} is in builtin_skills too)`, undefined, 'skills-off');
      },
    },
  },
  required: ['kind', 'schema_version', 'name', 'instructions', 'interactive', 'headless'],
  check(value, path, report) {
    // A profile can't point a tool's files at MIRAI's own or git's.
    const reserved = (p) => typeof p === 'string' && (/^(?:\.mirai|\.git)(?:\/|$)/.test(p) || p === 'AGENTS.md');
    for (const key of ['instructions.file', 'interactive.skills', 'interactive.agents', 'interactive.commands']) {
      const [a, b] = key.split('.');
      if (reserved(value[a]?.[b])) report(key, `${key} can't be AGENTS.md or a path under .mirai/ or .git/`, undefined, 'reserved');
    }
  },
};

// Protected-path rules (unit 12, D-15): which changed paths force high risk (`protected`) or
// also park in both presets because they run by themselves (`auto-run`). Patterns follow
// src/util/glob.js; a `!` pattern isn't allowed here, so a rule can only add paths.
export const PATH_CLASSES = Object.freeze(['protected', 'auto-run']);
export const PATH_PATTERN = {
  type: 'string',
  pattern: /^(?!!)(?!.*(^|\/)\.\.(\/|$))[^\s]{1,200}$/,
  patternHint: 'a path pattern such as ".github/workflows/**", without "!", ".." or spaces',
  check(value, path, report) {
    const problem = typeof value === 'string' ? globProblem(value) : null;
    if (problem) report(path, `${path} ${problem}`, undefined, 'pattern');
  },
};
const GLOB = PATH_PATTERN;
const PROTECTED_PATHS = {
  type: 'table',
  fields: {
    kind: { type: 'enum', values: ['protected-paths'] },
    schema_version: { type: 'integer', min: 1, max: 1 },
    name: { type: 'string', pattern: NAME, patternHint: 'for example "core" or "node"' },
    // `core`: always on. `pack`: an ecosystem's rules, on when a project lists it in [gate] packs.
    scope: { type: 'enum', values: ['core', 'pack'] },
    rules: {
      type: 'array',
      minItems: 1,
      uniqueBy: 'name',
      items: {
        type: 'table',
        fields: {
          name: { type: 'string', pattern: NAME, patternHint: 'for example "ci"' },
          class: { type: 'enum', values: PATH_CLASSES },
          paths: { type: 'array', minItems: 1, items: GLOB },
        },
        required: ['name', 'class', 'paths'],
      },
    },
    // Install scripts a package manager runs by itself: a change to `field`'s `keys` in a file
    // named `file` (any depth) is auto-run. The same check for every ecosystem, as data.
    scripts: {
      type: 'array',
      items: {
        type: 'table',
        fields: {
          file: { type: 'string', pattern: /^[A-Za-z0-9._-]{1,64}\.json$/, patternHint: 'a JSON file name such as "package.json"' },
          field: { type: 'string', pattern: /^[A-Za-z0-9_-]{1,64}$/, patternHint: 'a top-level key such as "scripts"' },
          keys: { type: 'array', minItems: 1, items: { type: 'string', pattern: /^[A-Za-z0-9:_-]{1,64}$/, patternHint: 'a script name' } },
        },
        required: ['file', 'field', 'keys'],
      },
    },
  },
  required: ['kind', 'schema_version', 'name', 'scope', 'rules'],
};

// The frontmatter fields every document type shares (03 "Templates"); a type's own fields
// can't reuse these names (unit 07b).
export const SHARED_FIELDS = Object.freeze(['id', 'type', 'template', 'status', 'version', 'derived_from', 'upstream', 'downstream', 'owner', 'created', 'updated']);
export const FIELD_TYPES = Object.freeze(['string', 'integer', 'boolean', 'date', 'list', 'enum']);
// Checks written in code that a type switches on by name, `lint_checks = ["ticket"]` (unit 08a;
// src/lint/checks.js). Unit 37's overlays may add lint checks, never remove them.
// Unit 31: `summary` (the summary for approval, PM-03), `writing` (the writing rules, research/13)
// and `brief`. Unit 32: `prd`. Unit 33: `epic` (with the ticket graph lint). Unit 35: `interview`.
// Unit 36: the five context files (src/lint/context.js).
export const BUILT_IN_CHECKS = Object.freeze(['ticket', 'plan', 'summary', 'writing', 'brief', 'prd', 'epic', 'interview', 'business', 'journeys', 'feature-map', 'project', 'conventions', 'requirements', 'business-change', 'id-stability', 'adr', 'tech-note', 'hld', 'lld', 'research-questions', 'research', 'design-decisions']);
// In an ID pattern, `{id}` stands for the document's own id (unit 08a), so a ticket's own
// `AC-<id>.n` never clashes with a PRD's `AC-FR-n.m` mentioned in it.
export const OWN_ID = '{id}';
// The summary for approval's section (unit 31, PM-03), and its five parts (### headings).
export const SUMMARY_SECTION = 'Summary for approval';
export const SUMMARY_PARTS = Object.freeze(['The ask', 'Why', 'What changes', 'Decisions for you', 'Not in this']);
// What MIRAI's machinery reads in a document (unit 37, decision 5): each protected section or
// field names its readers, so a refusal can say what would break. `lint`: the type's own lint
// checks; the others are named for their command or step.
// Unit 42: `run-pick`, the run's pick of the next ready ticket (src/tickets/pick.js).
// Unit 45: `tickets`, the ticket planner's run (src/tess/run.js: your notes as her input).
export const READERS = Object.freeze(['approval', 'reader-test', 'trace', 'epic-coverage', 'graph-lint', 'gate', 'lint', 'epic-render', 'run-pick', 'tickets', 'design', 'design-research', 'verify', 'investigation']);
// The sections and parts (### headings) each built-in check reads by name (unit 37, Scope 1).
// A type whose lint_checks read one of its own sections must list it in protected_sections, so
// no overlay can drop what a check depends on. `*required*`: every required section (the
// business check reads each one's bullets).
export const CHECK_READS = Object.freeze({
  // Unit 42: the testability lint reads each acceptance criterion (src/lint/testable.js).
  ticket: ['Acceptance criteria'],
  plan: ['Code map', 'Test list', 'Declared changes'],
  summary: [SUMMARY_SECTION, ...SUMMARY_PARTS],
  writing: [],
  brief: ['Success', 'Business requirements', 'Appetite and track', 'Open questions'],
  prd: ['Functional requirements', 'Glossary', 'Assumptions', 'Decisions for you', 'Capabilities', 'Triggers and states', 'Failures', 'Unchanged behaviour', 'Terms', 'ID prefixes'],
  epic: ['Release', 'Not in this epic', 'Tickets', 'Dependencies', 'Coverage', 'Design decisions', 'Decisions for you', 'New critical journeys'],
  interview: ['Questions', 'Restatement'],
  business: ['Sources', '*required*'],
  journeys: ['Journeys', 'Sources'],
  'feature-map': ['Screens'],
  project: ['Layout', 'Stack', 'Commands', 'Test levels', 'Instructions'],
  conventions: ['Rules'],
  // Unit 43 (Scope 8, the 37 re-check): the ID-stability lint reads the sections that define IDs.
  'id-stability': ['Functional requirements', 'Non-functional requirements', 'Acceptance criteria'],
  // Unit 61: the ADR's Y-statement, options, consequences and Confirmation.
  adr: ['Summary', 'Options considered', 'Consequences', 'Confirmation'],
  // Unit 62b: the technical note's components, data changes, decisions and coverage.
  'tech-note': ['Components touched', 'Data changes', 'Decisions', 'Coverage'],
  // Unit 62: the HLD's goals, context, current state, building blocks, flows, decisions and trace.
  // Unit 63: the LLD's names, contracts, schema changes, failures and test map.
  lld: ['Names', 'Contracts', 'Schema changes', 'Failures', 'Test map', 'Open questions'],
  hld: ['Goals and quality goals', 'Context and scope', 'Current state', 'Building blocks', 'Key flows', 'Decisions', 'Trace table', 'Decisions for you'],
});
// The parts (### headings, not sections) a check reads: they may be protected too.
const CHECK_PARTS = Object.freeze([...SUMMARY_PARTS, 'Capabilities', 'Triggers and states', 'Failures', 'Unchanged behaviour', 'Terms', 'ID prefixes']);
const SAMPLE_ID = 'PMT-12';
// Escapes the characters that mean something in a pattern (only those: with the u flag,
// escaping anything else is an error).
export const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// A pattern in a definition must compile (with the u flag), and must not match the empty
// string. The lint anchors it, so it can't match half a word.
function compiles(value, path, report) {
  if (value.includes(OWN_ID)) return report(path, `${path} can't use {id}`, '{id} is only for the patterns in [[ids]]', 'pattern');
  return compilesWith(value, path, report);
}
function compilesWith(value, path, report) {
  let re;
  try {
    re = new RegExp(`^(?:${value})$`, 'u');
  } catch {
    return report(path, `${path} is not a valid regular expression`, undefined, 'pattern');
  }
  if (re.test('')) report(path, `${path} matches an empty string`, undefined, 'pattern');
  return undefined;
}
const regex = { type: 'string', pattern: /\S/, check: compiles };
// An ID pattern may use {id}; it's checked with a sample id in its place.
const idRegex = { type: 'string', pattern: /\S/, check: (value, path, report) => compilesWith(value.split(OWN_ID).join(escapeRegex(SAMPLE_ID)), path, report) };
const sectionName = { type: 'string', pattern: /^\S(?:.*\S)?$/, patternHint: 'a heading text, without leading or trailing spaces' };
const sectionList = { type: 'array', items: sectionName };

const FIELD = {
  type: 'table',
  fields: {
    type: { type: 'enum', values: FIELD_TYPES },
    values: { type: 'array', items: { type: 'string', pattern: /\S/ }, minItems: 1 },
    pattern: regex,
    required: { type: 'boolean' },
  },
  required: ['type'],
  check(field, path, report) {
    if (field.type === 'enum' && field.values === undefined) report(`${path}.values`, `${path}.values is required for an enum`, undefined, 'required');
    if (field.values !== undefined && field.type !== 'enum' && field.type !== 'list') report(`${path}.values`, `${path}.values is only for enum and list fields`, undefined, 'invalid');
    if (field.pattern !== undefined && field.type !== 'string' && field.type !== 'list') report(`${path}.pattern`, `${path}.pattern is only for string and list fields`, undefined, 'invalid');
  },
};

const ID_KIND = {
  type: 'table',
  fields: {
    prefix: { type: 'string', pattern: /^[A-Z][A-Z0-9]{0,15}$/, patternHint: 'capital letters and digits, for example "FR"' },
    pattern: idRegex,
    defined_by: { type: 'enum', values: ['heading', 'bullet', 'table'] },
    parent: { type: 'string' },
    required: { type: 'boolean' },
    // Definitions count only in this section (a ticket's own ACs in "Acceptance criteria").
    section: sectionName,
    // IDs the upstream document defines (unit 32: a PRD and its brief). `cite`: defined there
    // only, mentioned here (BR, SM). `continue`: both define them, this document's numbers
    // carry on after the upstream's highest (NG, R, Q), so one ID means one thing in both.
    upstream: { type: 'enum', values: ['cite', 'continue'] },
  },
  required: ['prefix', 'pattern', 'defined_by'],
};

const DOCUMENT_TYPE = {
  type: 'table',
  fields: {
    kind: { type: 'enum', values: ['document-type'] },
    schema_version: { type: 'integer', min: 1, max: 1 },
    name: { type: 'string', pattern: NAME, patternHint: 'for example "prd"' },
    template: mdPath,
    template_version: { type: 'integer', min: 1 },
    checklist: mdPath,
    required_sections: { type: 'array', items: sectionName, minItems: 1 },
    optional_sections: sectionList,
    section_order: sectionList,
    // Sections that may stay empty, such as a plan's logs, filled later (unit 08b).
    may_be_empty: sectionList,
    // Unit 44: optional sections a document may leave out entirely, with no "Not applicable" line
    // (an interview's Intake and Assumptions, only there when the request has them).
    may_be_absent: sectionList,
    // Sections inside the frozen block, in order, between the frozen markers (unit 08b).
    frozen_sections: sectionList,
    status: { type: 'enum', values: ['required', 'forbidden'] },
    // The summary for approval's word budget (unit 31; research/13 §9a), for a type that lists
    // the `summary` check.
    summary_words: { type: 'integer', min: 50, max: 2000 },
    // Where the summary's budget starts to warn, when it isn't at 80% (unit 33: an epic warns at
    // 300 of 400 words).
    summary_warn_words: { type: 'integer', min: 50, max: 2000 },
    // Variants of one type (unit 32: a PRD's lite and full), chosen by the frontmatter's
    // `variant` field: each with the word cap for the whole document and the optional sections
    // it requires.
    variants: {
      type: 'table',
      map: {
        type: 'table',
        fields: {
          document_words: { type: 'integer', min: 500, max: 10000 },
          // The variant's own summary budget, when it differs from the type's summary_words
          // (unit 32: a full PRD's summary is 1,000 words; Jet, 2026-11-20).
          summary_words: { type: 'integer', min: 50, max: 2000 },
          required_sections: sectionList,
        },
        required: ['document_words'],
      },
      keyPattern: /^[a-z][a-z0-9-]*$/,
      keyHint: 'a variant name such as "lite"',
    },
    // The lines between the title and the summary that link the documents this one comes from
    // (unit 32: "Brief: [title](brief.md)"; unit 33 widened it to a list, for an epic's "PRD:" and
    // "Design:" lines), in order. A link with a `type` is the upstream document, read for its IDs
    // (one per type); one without is only checked to resolve. `many`: the line may hold several
    // links, comma-separated. `required` (default true): the line must be there.
    upstream_link: {
      type: 'array',
      items: {
        type: 'table',
        fields: {
          label: { type: 'string', pattern: /^[A-Z][A-Za-z ]{0,30}$/, patternHint: 'a word such as "Brief"' },
          type: { type: 'string', pattern: NAME },
          many: { type: 'boolean' },
          required: { type: 'boolean' },
        },
        required: ['label'],
      },
      uniqueBy: 'label',
      check(value, path, report) {
        if (value.filter((l) => l?.type !== undefined).length > 1) report(path, `${path} names more than one upstream type`, 'one link line is the upstream document; the others have no type', 'duplicate');
      },
    },
    // H3 parts the template fixes word for word (unit 32: the PRD glossary's ID prefixes): the
    // document keeps them as they are, and they aren't leftover text or counted as words.
    fixed_parts: sectionList,
    // Sections left out of a variant's word cap (unit 32, Jet's decision 2026-11-20), and out of
    // the whole document's cap (unit 36: business.md's Sources table).
    uncounted_sections: sectionList,
    // The whole document's word cap and where it starts to warn, for a type with no variants
    // (unit 36, Jet's decision 3: business.md fails past 1,000 words and warns past 800). A
    // project moves them with [docs.limits] <type>_words and <type>_warn_words.
    document_words: { type: 'integer', min: 100, max: 10000 },
    document_warn_words: { type: 'integer', min: 100, max: 10000 },
    versioned: { type: 'boolean' },
    id_pattern: regex,
    frontmatter: {
      type: 'table',
      fields: { fields: { type: 'table', map: FIELD, keyPattern: /^[a-z][a-z0-9_]*$/, keyHint: 'a frontmatter key: a–z, 0–9 and _' } },
    },
    ids: { type: 'array', items: ID_KIND, uniqueBy: 'prefix' },
    // Unit 37 (Scope 1): what MIRAI's machinery reads, which no overlay may drop. A section (or a
    // ### part a check reads) and a field (a frontmatter key, or a link line's label), each with
    // its readers.
    protected_sections: {
      type: 'array',
      uniqueBy: 'name',
      items: { type: 'table', fields: { name: sectionName, read_by: { type: 'array', minItems: 1, items: { type: 'enum', values: READERS } } }, required: ['name', 'read_by'] },
    },
    protected_fields: {
      type: 'array',
      items: {
        type: 'table',
        fields: {
          name: { type: 'string', pattern: /^[a-z][a-z0-9_]*$/, patternHint: 'a frontmatter key such as "track"' },
          link: { type: 'string', pattern: /^[A-Z][A-Za-z ]{0,30}$/, patternHint: 'a link line\'s label such as "Brief"' },
          read_by: { type: 'array', minItems: 1, items: { type: 'enum', values: READERS } },
        },
        required: ['read_by'],
        check(value, path, report) {
          if ((value.name === undefined) === (value.link === undefined)) report(path, `${path} names either a field (name) or a link line (link)`, undefined, 'invalid');
        },
      },
    },
    // Unit 40 (decision 6): Vera checks this type before you approve it. Its checklist must mark
    // her lines `- [vera] …` (VERA_LINE); one with none fails here, when the registry loads.
    verifier: { type: 'boolean' },
    lint_checks: {
      type: 'array',
      items: { type: 'enum', values: BUILT_IN_CHECKS },
      check(value, path, report) {
        if (new Set(value).size !== value.length) report(path, `${path} names a check twice`, undefined, 'duplicate');
      },
    },
    states: {
      type: 'table',
      fields: {
        names: { type: 'array', items: { type: 'string', pattern: NAME }, minItems: 1 },
        initial: { type: 'string' },
        transitions: {
          type: 'array',
          items: {
            type: 'table',
            fields: { from: { type: 'string' }, to: { type: 'string' }, human_only: { type: 'boolean' } },
            required: ['from', 'to'],
          },
        },
      },
      required: ['names', 'initial', 'transitions'],
      check: checkStateMachine,
    },
  },
  required: ['kind', 'schema_version', 'name', 'template', 'checklist', 'required_sections'],
  check: checkDocumentType,
};

// Rules across keys (unit 07b): states go with status, sections are named once and ordered
// completely, a type's own fields don't reuse shared names, and a dependent ID kind names an
// existing parent and captures its ID.
function checkDocumentType(def, path, report) {
  const status = def.status ?? 'required';
  if (status === 'required' && def.states === undefined) report('states', 'states is required', 'add [states], or status = "forbidden" for tickets (status lives in the store)', 'required');
  if (status === 'forbidden' && def.states !== undefined) report('states', 'states is only for types with status = "required"', undefined, 'invalid');

  const required = Array.isArray(def.required_sections) ? def.required_sections : [];
  const optional = Array.isArray(def.optional_sections) ? def.optional_sections : [];
  const all = [...required, ...optional];
  // Unit 31 (PM-03): a type with the summary check opens with the summary for approval, and has
  // its word budget; a type without it has no budget.
  const checks = Array.isArray(def.lint_checks) ? def.lint_checks : [];
  if (checks.includes('summary')) {
    const order = Array.isArray(def.section_order) ? def.section_order : all;
    if (!required.includes(SUMMARY_SECTION) || order[0] !== SUMMARY_SECTION) report('required_sections', `a type with the summary check needs "${SUMMARY_SECTION}" as its first, required section`, `add "${SUMMARY_SECTION}" first to required_sections (and section_order)`, 'summary');
    if (def.summary_words === undefined) report('summary_words', 'a type with the summary check needs summary_words, the summary\'s word budget', 'for example summary_words = 400', 'required');
    if (!checks.includes('writing')) report('lint_checks', 'a type with the summary check needs the writing check too', 'add "writing" to lint_checks', 'summary');
  } else if (def.summary_words !== undefined) {
    report('summary_words', 'summary_words is only for a type with the summary check', undefined, 'invalid');
  }
  if (def.summary_warn_words !== undefined && !checks.includes('summary')) report('summary_warn_words', 'summary_warn_words is only for a type with the summary check', undefined, 'invalid');
  // Unit 36: a whole-document cap is for a type with no variants (a variant has its own), and it
  // warns before it fails.
  if (def.document_words !== undefined && def.variants !== undefined) report('document_words', 'document_words is for a type with no variants; each variant has its own', undefined, 'invalid');
  if (def.document_warn_words !== undefined && def.document_words === undefined) report('document_warn_words', 'document_warn_words needs document_words', undefined, 'required');
  else if (Number.isInteger(def.document_warn_words) && Number.isInteger(def.document_words) && def.document_warn_words >= def.document_words) report('document_warn_words', 'document_warn_words must be below document_words', undefined, 'range');
  const seen = new Set();
  all.forEach((name, i) => {
    const where = i < required.length ? `required_sections[${i}]` : `optional_sections[${i - required.length}]`;
    if (seen.has(name)) report(where, `${where} repeats a section name`, undefined, 'duplicate');
    seen.add(name);
  });
  if (Array.isArray(def.section_order)) {
    def.section_order.forEach((name, i) => {
      if (!seen.has(name)) report(`section_order[${i}]`, `section_order[${i}] is not one of the listed sections`, 'use a name from required_sections or optional_sections', 'unknown-section');
    });
    const listed = new Set(def.section_order);
    if (listed.size !== def.section_order.length) report('section_order', 'section_order names a section twice', undefined, 'duplicate');
    for (const name of seen) {
      if (!listed.has(name)) report('section_order', 'section_order leaves out a listed section', 'name every required and optional section once', 'range');
    }
  }

  // Unit 32: a variant requires only listed optional sections, and needs the `variant` field.
  for (const [name, v] of Object.entries(def.variants ?? {})) {
    (Array.isArray(v?.required_sections) ? v.required_sections : []).forEach((sec, i) => {
      if (!optional.includes(sec)) report(`variants.${name}.required_sections[${i}]`, `variants.${name}.required_sections[${i}] is not one of the optional sections`, 'a variant can only require an optional section', 'unknown-section');
    });
  }
  if (def.variants !== undefined) {
    const field = def.frontmatter?.fields?.variant;
    const names = Object.keys(def.variants);
    if (field?.type !== 'enum' || !field.required || (field.values ?? []).join('\n') !== names.join('\n')) report('variants', 'a type with variants needs a required enum field "variant" listing them, in order', `add [frontmatter.fields.variant] with values = ${JSON.stringify(names)} and required = true`, 'required');
  }

  for (const key of ['may_be_empty', 'may_be_absent', 'frozen_sections', 'uncounted_sections']) {
    (Array.isArray(def[key]) ? def[key] : []).forEach((name, i) => {
      if (!seen.has(name)) report(`${key}[${i}]`, `${key}[${i}] is not one of the listed sections`, undefined, 'unknown-section');
    });
  }
  if (Array.isArray(def.frozen_sections) && def.frozen_sections.length > 0) {
    // The frozen sections are one run at the start of the order.
    const order = Array.isArray(def.section_order) ? def.section_order : all;
    if (def.frozen_sections.some((name, i) => order[i] !== name)) report('frozen_sections', 'frozen_sections must be the first sections, in order', undefined, 'range');
  }

  for (const key of Object.keys(def.frontmatter?.fields ?? {})) {
    if (SHARED_FIELDS.includes(key)) report(`frontmatter.fields.${key}`, `frontmatter.fields.${key} is a shared field`, `the shared fields are: ${SHARED_FIELDS.join(', ')}`, 'duplicate');
  }

  checkProtected(def, report, seen, required, checks);

  const kinds = Array.isArray(def.ids) ? def.ids : [];
  const prefixes = new Set(kinds.map((k) => k?.prefix));
  kinds.forEach((kind, i) => {
    if (typeof kind?.section === 'string' && !seen.has(kind.section)) {
      report(`ids[${i}].section`, `ids[${i}].section is not one of the listed sections`, undefined, 'unknown-section');
    }
    if (typeof kind?.pattern !== 'string') return;
    let groups = 0;
    try {
      groups = new RegExp(`(?:${kind.pattern.split(OWN_ID).join(escapeRegex(SAMPLE_ID))})|`, 'u').exec('').length - 1;
    } catch {
      return; // reported by the pattern check
    }
    if (kind.parent === undefined) {
      if (groups > 0) report(`ids[${i}].pattern`, `ids[${i}].pattern has a capture group but no parent`, 'use (?:…) for grouping', 'pattern');
    } else {
      if (kind.parent === kind.prefix || !prefixes.has(kind.parent)) report(`ids[${i}].parent`, `ids[${i}].parent is not another ID kind's prefix`, undefined, 'unknown-id');
      if (groups !== 1) report(`ids[${i}].pattern`, `ids[${i}].pattern needs exactly one capture group: the parent ID`, 'for example "AC-(FR-[0-9]+)\\.[0-9]+"', 'pattern');
    }
  });
}

// Unit 37 (Scope 1): the protected parts name what the type has, and every section MIRAI's
// machinery reads by name is among them: the sections and parts its lint checks read, its frozen
// sections (the plan gate's approval hash), and the sections its IDs are defined in (trace).
export function protectedNeeds(def) {
  const required = Array.isArray(def.required_sections) ? def.required_sections : [];
  const listed = new Set([...required, ...(Array.isArray(def.optional_sections) ? def.optional_sections : [])]);
  const checks = Array.isArray(def.lint_checks) ? def.lint_checks : [];
  const needs = new Map();
  const need = (name, why) => {
    if (!needs.has(name)) needs.set(name, new Set());
    needs.get(name).add(why);
  };
  for (const check of checks) {
    for (const name of CHECK_READS[check] ?? []) {
      if (name === '*required*') required.forEach((r) => need(r, `the ${check} check`));
      else if (listed.has(name) || CHECK_PARTS.includes(name)) need(name, `the ${check} check`);
    }
  }
  for (const name of Array.isArray(def.frozen_sections) ? def.frozen_sections : []) if (listed.has(name)) need(name, 'the plan gate (frozen)');
  for (const kind of Array.isArray(def.ids) ? def.ids : []) if (typeof kind?.section === 'string' && listed.has(kind.section)) need(kind.section, `its ${kind.prefix} IDs`);
  return needs;
}

function checkProtected(def, report, listed, required, checks) {
  const sections = Array.isArray(def.protected_sections) ? def.protected_sections : [];
  const parts = new Set([...(checks.includes('summary') ? SUMMARY_PARTS : []), ...(Array.isArray(def.fixed_parts) ? def.fixed_parts : []), ...checks.flatMap((c) => (CHECK_READS[c] ?? []).filter((n) => CHECK_PARTS.includes(n)))]);
  sections.forEach((s, i) => {
    if (typeof s?.name === 'string' && !listed.has(s.name) && !parts.has(s.name)) report(`protected_sections[${i}].name`, `protected_sections[${i}].name is not one of the type's sections, or a part its checks read`, undefined, 'unknown-section');
  });
  const names = new Set(sections.map((s) => s?.name));
  for (const [name, why] of protectedNeeds(def)) {
    if (!names.has(name)) report('protected_sections', `"${name}" is read by ${[...why].join(' and ')}, so it must be in protected_sections`, `add [[protected_sections]] name = "${name}" with what reads it`, 'unprotected');
  }
  const fields = new Set([...SHARED_FIELDS, ...Object.keys(def.frontmatter?.fields ?? {})]);
  const labels = new Set((Array.isArray(def.upstream_link) ? def.upstream_link : []).map((l) => l?.label));
  (Array.isArray(def.protected_fields) ? def.protected_fields : []).forEach((f, i) => {
    if (typeof f?.name === 'string' && !fields.has(f.name)) report(`protected_fields[${i}].name`, `protected_fields[${i}].name is not one of the type's frontmatter fields`, undefined, 'unknown-field');
    if (typeof f?.link === 'string' && !labels.has(f.link)) report(`protected_fields[${i}].link`, `protected_fields[${i}].link is not one of the type's link lines (upstream_link)`, undefined, 'unknown-field');
  });
}

// A document type's definition checked as the registry checks one (unit 37: a type with an
// overlay applied): the problems, [{ path, reason, code }].
export function checkDocumentTypeDef(value) {
  return validate(value, DOCUMENT_TYPE, () => ({ source: 'overlay', line: 1, column: 1 }));
}

function checkStateMachine(states, path, report) {
  if (!Array.isArray(states.names) || !Array.isArray(states.transitions)) return;
  const known = new Set(states.names);
  if (!known.has(states.initial)) report(`${path}.initial`, `${path}.initial is not one of ${path}.names`, undefined, 'state-machine');
  const next = new Map(states.names.map((n) => [n, []]));
  states.transitions.forEach((t, i) => {
    for (const end of ['from', 'to']) {
      if (typeof t?.[end] === 'string' && !known.has(t[end])) report(`${path}.transitions[${i}].${end}`, `${path}.transitions[${i}].${end} is not one of ${path}.names`, undefined, 'state-machine');
    }
    if (known.has(t?.from) && known.has(t?.to)) next.get(t.from).push(t.to);
  });
  if (!known.has(states.initial)) return;
  const seen = new Set([states.initial]);
  const queue = [states.initial];
  while (queue.length) for (const n of next.get(queue.shift())) if (!seen.has(n)) { seen.add(n); queue.push(n); }
  states.names.forEach((name, i) => {
    if (!seen.has(name)) report(`${path}.names[${i}]`, `${path}.names[${i}] can't be reached from ${path}.initial`, undefined, 'state-machine');
  });
}

// Secret shapes (unit 13c): what the hook refuses in content an agent writes. Each is a regex
// with a fixed prefix; it must compile, and stays short with no back-references, so data can't
// make the hook slow or loose.
const SECRETS = {
  type: 'table',
  fields: {
    kind: { type: 'enum', values: ['secrets'] },
    schema_version: { type: 'integer', min: 1, max: 1 },
    name: { type: 'string', pattern: NAME, patternHint: 'for example "core"' },
    patterns: {
      type: 'array',
      minItems: 1,
      uniqueBy: 'name',
      items: {
        type: 'table',
        fields: {
          name: { type: 'string', pattern: NAME, patternHint: 'for example "github-token"' },
          regex: {
            type: 'string',
            pattern: /^[^\n]{4,200}$/,
            patternHint: 'one line of at most 200 characters',
            check(value, path, report) {
              if (typeof value !== 'string') return;
              if (/\\[1-9]|\\k</.test(value)) report(path, `${path} can't use back-references`, undefined, 'pattern');
              try {
                new RegExp(value, 'u');
              } catch {
                report(path, `${path} isn't a valid regular expression`, undefined, 'pattern');
              }
            },
          },
        },
        required: ['name', 'regex'],
      },
    },
  },
  required: ['kind', 'schema_version', 'name', 'patterns'],
};

// Test adapters (unit 16a; D-48 item 5): how one test runner writes a JUnit report, runs one
// file or one test, and names its cases, as data. A level opts in with `adapter = "<name>"`;
// a project adds its own in .mirai/custom/test-adapters/ (read from the trust root). Each
// argument template is one argv element, never a shell line; a placeholder fills part of it:
//   {report}       the report file in the run's output folder (the service's path)
//   {path}         the file, as the service's absolute path (src/tests/paths.js)
//   {path:regex}   the same, every regex character escaped
//   {name}         the test's name, its parts joined by `select.join`
//   {name:regex}   the same, every regex character escaped
//   {coverage}     the coverage file, in the output folder's coverage/ (unit 16b)
//   {coverage_dir} that folder, for runners that name the file themselves
// A value can't start an argument: {path} and {report} are absolute paths, and an argument
// can't start with {name}, so nothing a caller gives becomes an option.
export const TEST_PLACEHOLDERS = Object.freeze({
  report: ['report'],
  coverage: ['coverage', 'coverage_dir'],
  file: ['path', 'path:regex'],
  test: ['path', 'path:regex', 'name', 'name:regex'],
});
const templateList = (allowed) => ({
  type: 'array',
  items: {
    type: 'string',
    pattern: /^[^\0\n]{1,300}$/,
    patternHint: 'one argument of at most 300 characters',
    check(value, path, report) {
      if (typeof value !== 'string') return;
      for (const m of value.matchAll(/\{([^{}]*)\}/g)) {
        if (!allowed.includes(m[1])) report(path, `${path} has the placeholder {${showName(m[1])}}; this list takes ${allowed.map((a) => `{${a}}`).join(', ')}`, undefined, 'placeholder');
      }
      if (/[{}]/.test(value.replace(/\{[^{}]*\}/g, ''))) report(path, `${path} has a "{" or "}" that isn't a placeholder`, undefined, 'placeholder');
      if (/^\{name(?::regex)?\}/.test(value)) report(path, `${path} starts with {name}: a test's name could then start an option`, 'put the option before it as its own argument, or text before it', 'placeholder');
    },
  },
});
const showName = (n) => (/^[a-z:]{1,20}$/.test(n) ? n : '…');
const REGEX_LIST = {
  type: 'array',
  items: {
    type: 'string',
    pattern: /^[^\n]{1,200}$/,
    patternHint: 'one line of at most 200 characters',
    check(value, path, report) {
      if (typeof value !== 'string') return;
      if (/\\[1-9]|\\k</.test(value)) report(path, `${path} can't use back-references`, undefined, 'pattern');
      try {
        new RegExp(value, 'u');
      } catch {
        report(path, `${path} isn't a valid regular expression`, undefined, 'pattern');
      }
    },
  },
};
// Setup detection's data (unit 17a; src/detect/). File names are plain names, matched against a
// path's last part at any depth; a manifest is a JSON file read beside its marker; a command is
// argv, never a shell line.
const FILE_NAME = { type: 'string', pattern: /^[A-Za-z0-9_.][A-Za-z0-9_.+-]{0,99}$/, patternHint: 'a file name such as "package.json"' };
const JSON_NAME = { type: 'string', pattern: /^[A-Za-z0-9_.-]{1,64}\.json$/, patternHint: 'a JSON file name such as "package.json"' };
const JSON_KEY = { type: 'string', pattern: /^[A-Za-z0-9_@/:.-]{1,100}$/, patternHint: 'a key such as "scripts" or "devDependencies"' };
const ARGV = { type: 'array', minItems: 1, items: { type: 'string', pattern: /^[^\0\n]{1,300}$/, patternHint: 'one argument of at most 300 characters' } };
// A command template may name {script} (the script's name from the manifest's own list in the
// data, never from the repo).
const argvWith = (allowed) => ({
  ...ARGV,
  items: {
    ...ARGV.items,
    check(value, path, report) {
      if (typeof value !== 'string') return;
      for (const m of value.matchAll(/\{([^{}]*)\}/g)) {
        if (!allowed.includes(m[1])) report(path, `${path} has the placeholder {${showName(m[1])}}; ${allowed.length ? `this list takes ${allowed.map((a) => `{${a}}`).join(', ')}` : 'this list takes none'}`, undefined, 'placeholder');
      }
    },
  },
});
// A dependency check: `name` listed as a key of one of `fields` in the JSON file `file`.
const PACKAGE = {
  type: 'table',
  fields: { file: JSON_NAME, fields: { type: 'array', minItems: 1, items: JSON_KEY }, name: JSON_KEY },
  required: ['file', 'fields', 'name'],
};
const SEPARATOR = { type: 'string', pattern: /^[^\0\n]{1,8}$/, patternHint: 'at most 8 characters, such as " > "' };
const TEST_ADAPTER = {
  type: 'table',
  fields: {
    kind: { type: 'enum', values: ['test-adapter'] },
    schema_version: { type: 'integer', min: 1, max: 1 },
    name: { type: 'string', pattern: NAME, patternHint: 'for example "phpunit"' },
    description: DESCRIPTION,
    report: {
      type: 'table',
      fields: {
        format: { type: 'enum', values: ['junit'] },
        // The arguments, or environment variables, that make the runner write it to {report}.
        args: templateList(TEST_PLACEHOLDERS.report),
        env: { type: 'table', map: templateList(TEST_PLACEHOLDERS.report).items, keyPattern: /^[A-Z_][A-Z0-9_]{0,63}$/, keyHint: 'an environment variable name' },
        // Which attribute of a <testcase> holds its file: `file`, or `classname` for runners
        // that put the file there. A relative one is from the service's working folder, or the
        // level's report_root.
        file: { type: 'enum', values: ['file', 'classname'] },
        // How the report joins a nested test's titles (describe blocks), if it does.
        separator: SEPARATOR,
        // What follows a test's name in the names of its variants, which a test ID by that name
        // also covers (PHPUnit's data sets: "test_x with data set …").
        variant: { type: 'string', pattern: /^[^\0\n]{1,40}$/, patternHint: 'at most 40 characters, such as " with data set "' },
      },
      required: ['format', 'file'],
      check(value, path, report) {
        if (!value.args?.length && !Object.keys(value.env ?? {}).length) report(path, `${path} needs args or env that ask the runner for the report`, undefined, 'required');
      },
    },
    select: {
      type: 'table',
      fields: {
        file: { ...templateList(TEST_PLACEHOLDERS.file), minItems: 1 },
        test: { ...templateList(TEST_PLACEHOLDERS.test), minItems: 1 },
        // How the runner's name filter joins a nested test's titles.
        join: SEPARATOR,
      },
      required: ['file', 'test'],
      check(value, path, report) {
        for (const key of ['file', 'test']) {
          const all = (value[key] ?? []).join('\n');
          if (!/\{path(?::regex)?\}/.test(all)) report(`${path}.${key}`, `${path}.${key} must name the file ({path} or {path:regex})`, undefined, 'placeholder');
        }
        if (!/\{name(?::regex)?\}/.test((value.test ?? []).join('\n'))) report(`${path}.test`, `${path}.test must name the test ({name} or {name:regex})`, undefined, 'placeholder');
      },
    },
    // How the runner writes line coverage (unit 16b): asked for only on a run with coverage.
    coverage: {
      type: 'table',
      fields: {
        format: { type: 'enum', values: ['lcov', 'cobertura'] },
        args: templateList(TEST_PLACEHOLDERS.coverage),
        env: { type: 'table', map: templateList(TEST_PLACEHOLDERS.coverage).items, keyPattern: /^[A-Z_][A-Z0-9_]{0,63}$/, keyHint: 'an environment variable name' },
        // The file's name in the coverage folder ({coverage} is that folder and this name).
        file: { type: 'string', pattern: /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}$/, patternHint: 'a file name such as "lcov.info"' },
      },
      required: ['format', 'file'],
      check(value, path, report) {
        if (!value.args?.length && !Object.keys(value.env ?? {}).length) report(path, `${path} needs args or env that ask the runner for coverage`, undefined, 'required');
      },
    },
    // How setup detection finds the runner (unit 17a): its config files (`markers`), an optional
    // dependency the manifest beside a marker must list, the first command whose conditions hold
    // (`if_file`: a file beside the marker; `if_script`: a script of the manifest containing a
    // word), the level name to suggest, report_root candidates (beside the marker), and where the
    // config names its suites (facts only: unit 17a's probe D1 found a path replaces a suite).
    detect: {
      type: 'table',
      fields: {
        markers: { type: 'array', minItems: 1, items: FILE_NAME },
        package: PACKAGE,
        commands: {
          type: 'array',
          minItems: 1,
          items: {
            type: 'table',
            fields: {
              command: argvWith([]),
              if_file: FILE_NAME,
              if_script: {
                type: 'table',
                fields: { file: JSON_NAME, field: JSON_KEY, name: JSON_KEY, contains: { type: 'string', pattern: /^[^\0\n]{1,64}$/, patternHint: 'a word such as "vitest"' } },
                required: ['file', 'field', 'name', 'contains'],
              },
            },
            required: ['command'],
          },
        },
        level: { type: 'string', pattern: NAME, patternHint: 'a level name such as "unit"' },
        report_root: { type: 'array', items: { type: 'string', pattern: /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}(?:\/[A-Za-z0-9_][A-Za-z0-9_.-]{0,63}){0,3}$/, patternHint: 'a folder beside the marker, such as "tests"' } },
        suites: {
          type: 'table',
          fields: { element: { type: 'string', pattern: /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/, patternHint: 'an XML element name' }, attribute: { type: 'string', pattern: /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/, patternHint: 'an XML attribute name' } },
          required: ['element', 'attribute'],
        },
      },
      required: ['markers', 'commands', 'level'],
    },
    classify: {
      type: 'table',
      fields: {
        // A <failure> or <error> whose type matches one of these is an assertion; any other
        // <error> is an error. Without the list, a <failure> is an assertion and an <error> an
        // error.
        assertion_types: REGEX_LIST,
        // Or whose message's first line matches one of these (matchers that throw a plain Error).
        assertion_messages: REGEX_LIST,
        // A run that ended with one of these exit codes, or whose output matches one of these,
        // couldn't load or compile the tests: a failing run of kind "load", report or not.
        load_exit_codes: { type: 'array', items: { type: 'integer', min: 1, max: 255 } },
        load_output: REGEX_LIST,
        // A failure's first line that only repeats the test's own name, skipped for the message.
        message_skip: REGEX_LIST,
        // A case named after its own file is the file's failure to load (a runner that reports a
        // file it couldn't import as one case).
        file_cases_are_load: { type: 'boolean' },
        // A new line in a test file matching one of these skips or focuses a test (unit 23's floor
        // guard): never a way to a pass.
        skip_markers: REGEX_LIST,
      },
    },
  },
  required: ['kind', 'schema_version', 'name', 'description', 'report', 'select'],
};

// Setup detection's stacks (unit 17a).
const STACK = {
  type: 'table',
  fields: {
    kind: { type: 'enum', values: ['stack'] },
    schema_version: { type: 'integer', min: 1, max: 1 },
    name: { type: 'string', pattern: NAME, patternHint: 'for example "node"' },
    description: DESCRIPTION,
    // Files whose presence in a folder marks the stack there.
    markers: { type: 'array', minItems: 1, items: FILE_NAME },
    // The protected-paths pack it suggests for [gate] packs (unit 12).
    pack: { type: 'string', pattern: NAME, patternHint: 'a pack name such as "node"' },
    // Named checks, from a manifest beside a marker: each script of `names` that `field` of
    // `file` lists becomes a check named after it, running `command` ({script} is its name); or,
    // with `package`, one check `name` when the manifest lists that dependency.
    checks: {
      type: 'array',
      items: {
        type: 'table',
        fields: {
          file: JSON_NAME,
          field: JSON_KEY,
          names: { type: 'array', minItems: 1, items: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9:_.-]{0,63}$/, patternHint: 'a script name such as "lint"' } },
          package: PACKAGE,
          name: { type: 'string', pattern: NAME, patternHint: 'a check name such as "format"' },
          command: argvWith(['script']),
        },
        required: ['command'],
        check(value, path, report) {
          const scripts = value.field !== undefined || value.names !== undefined || value.file !== undefined;
          const pkg = value.package !== undefined || value.name !== undefined;
          if (scripts === pkg) report(path, `${path} takes either file, field and names (scripts), or package and name (a dependency)`, undefined, 'invalid');
          else if (scripts && (value.file === undefined || value.field === undefined || value.names === undefined)) report(path, `${path} needs file, field and names`, undefined, 'required');
          else if (pkg && (value.package === undefined || value.name === undefined)) report(path, `${path} needs package and name`, undefined, 'required');
          const uses = (value.command ?? []).some((a) => typeof a === 'string' && a.includes('{script}'));
          if (scripts && !uses) report(`${path}.command`, `${path}.command must name the script ({script})`, undefined, 'placeholder');
          if (pkg && uses) report(`${path}.command`, `${path}.command can't use {script} for a dependency`, undefined, 'placeholder');
        },
      },
    },
    // How a command runs one of a manifest's scripts (unit 36): `command` with {script} where the
    // script's name goes, so the project lint can check that `field` of `file` lists it (`npm
    // run nope` fails). `names` limits a form to those scripts (npm's own `npm test`).
    scripts: {
      type: 'array',
      items: {
        type: 'table',
        fields: {
          file: JSON_NAME,
          field: JSON_KEY,
          command: argvWith(['script']),
          names: { type: 'array', minItems: 1, items: { type: 'string', pattern: /^[A-Za-z0-9][A-Za-z0-9:_.-]{0,63}$/, patternHint: 'a script name such as "test"' } },
        },
        required: ['file', 'field', 'command'],
        check(value, path, report) {
          const at = (value.command ?? []).findIndex((a) => a === '{script}');
          if (at < 1) report(`${path}.command`, `${path}.command must have {script} as a whole argument, after the runner`, 'for example ["npm", "run", "{script}"]', 'placeholder');
        },
      },
    },
    // Where a stack's dependencies are declared (unit 21b; R3-C2): a JSON manifest, the keys whose
    // objects name one dependency each, and the ecosystem a plan declares them under
    // (`<ecosystem>:<name>`). `locks`: the lock files a change to them is named beside.
    dependencies: {
      type: 'array',
      items: {
        type: 'table',
        fields: {
          file: JSON_NAME,
          fields: { type: 'array', minItems: 1, items: JSON_KEY },
          ecosystem: { type: 'string', pattern: /^[a-z][a-z0-9-]{0,31}$/, patternHint: 'an ecosystem such as "npm"' },
          locks: { type: 'array', items: FILE_NAME },
          // Keys that change where dependencies come from (overrides, repositories): any change is
          // a dependency change (21b review).
          sources: { type: 'array', items: JSON_KEY },
          // How MIRAI installs an approved dependency (unit 30b): `command` runs in a scratch folder
          // holding only `file` and `lock`, `package` is one argument per approved row ({name},
          // {version}), `lock_format` how MIRAI reads the lock, `registry` where every resolved
          // package must come from, `image_install` the patterns a Dockerfile's install line must
          // match (scripts off).
          install: {
            type: 'table',
            fields: {
              command: { type: 'array', minItems: 1, items: { type: 'string', pattern: /^[^\0\n{}]{1,200}$/, patternHint: 'one argument, no { }' } },
              package: { type: 'string', pattern: /^(?=.*\{name\})(?=.*\{version\})[^\0\n\s]{1,64}$/, patternHint: 'a form such as "{name}@{version}"' },
              // A dev dependency (Kind dev-dependency): the extra arguments, and the key it lands in.
              dev: { type: 'array', items: { type: 'string', pattern: /^--[a-z][a-z-]{0,40}$/, patternHint: 'a flag such as "--save-dev"' } },
              dev_field: JSON_KEY,
              lock: FILE_NAME,
              lock_format: { type: 'enum', values: ['npm', 'composer'] },
              registry: { type: 'string', pattern: /^https:\/\/[a-z0-9.-]+\/[^\s]*$/, patternHint: 'an https address such as "https://registry.npmjs.org/"' },
              image_install: { type: 'array', minItems: 1, items: { type: 'string', pattern: /^[^\0\n]{1,200}$/, patternHint: 'a pattern' } },
            },
            required: ['command', 'package', 'dev', 'dev_field', 'lock', 'lock_format', 'registry', 'image_install'],
          },
        },
        required: ['file', 'fields', 'ecosystem'],
      },
    },
    // Files that hold a commit-message rule (for G8), with an optional word the file must contain.
    commit_rules: {
      type: 'array',
      items: { type: 'table', fields: { file: FILE_NAME, contains: { type: 'string', pattern: /^[^\0\n]{1,64}$/, patternHint: 'a word such as "commit-msg"' } }, required: ['file'] },
    },
  },
  required: ['kind', 'schema_version', 'name', 'description', 'markers'],
};

// What setup detection lists and flags in agent-instruction files (unit 17a; P2): file names at
// any depth, folders at any depth, and patterns of shell, network and install commands.
const INSTRUCTION_FLAGS = {
  type: 'table',
  fields: {
    kind: { type: 'enum', values: ['instruction-flags'] },
    schema_version: { type: 'integer', min: 1, max: 1 },
    name: { type: 'string', pattern: NAME, patternHint: 'for example "core"' },
    files: { type: 'array', minItems: 1, items: { type: 'string', pattern: /^(?!\/)(?!.*\/\/)[A-Za-z0-9_.][A-Za-z0-9_./-]{0,99}$/, patternHint: 'a file name or a path ending such as ".github/copilot-instructions.md"' } },
    folders: { type: 'array', items: { type: 'string', pattern: /^(?!\/)(?!.*\/\/)[A-Za-z0-9_.][A-Za-z0-9_./-]{0,99}[^/]$/, patternHint: 'a folder name or path such as ".cursor/rules", without a trailing "/"' } },
    patterns: {
      type: 'array',
      minItems: 1,
      uniqueBy: 'name',
      items: {
        type: 'table',
        fields: {
          name: { type: 'string', pattern: NAME, patternHint: 'for example "pipe-to-shell"' },
          kind: { type: 'enum', values: ['shell', 'network', 'install'] },
          regex: SECRETS.fields.patterns.items.fields.regex,
          // Also matched on Markdown's prose lines, not only its code: for patterns that are
          // never ordinary prose (a pipe into a shell).
          prose: { type: 'boolean' },
        },
        required: ['name', 'kind', 'regex'],
      },
    },
    // The file endings read as Markdown.
    markdown: { type: 'array', items: { type: 'string', pattern: /^\.[A-Za-z0-9]{1,16}$/, patternHint: 'a file ending such as ".md"' } },
    // In JSON: the keys whose value is a command (with the args keys beside it, as one line), keys
    // whose strings are each read as a command (an allow list), and keys whose value is always
    // flagged (a helper the tool runs, a URL it connects to).
    json_command: { type: 'array', items: JSON_KEY },
    json_args: { type: 'array', items: JSON_KEY },
    json_scan: { type: 'array', items: JSON_KEY },
    json_always: {
      type: 'array',
      uniqueBy: 'key',
      items: { type: 'table', fields: { key: JSON_KEY, kind: { type: 'enum', values: ['shell', 'network', 'install'] } }, required: ['key', 'kind'] },
    },
  },
  required: ['kind', 'schema_version', 'name', 'files', 'patterns'],
};

// Roles (unit 19b): what a run may change, and the step it is. An agent definition names one
// (unit 21). A project adds its own in .mirai/custom/roles/, read from the trust root.
const ROLE = {
  type: 'table',
  fields: {
    kind: { type: 'enum', values: ['role'] },
    schema_version: { type: 'integer', min: 1, max: 1 },
    name: { type: 'string', pattern: NAME, patternHint: 'for example "reviewer"' },
    description: AGENT_DESCRIPTION,
    mode: { type: 'enum', values: ['read-write', 'read-only'] },
    step: { type: 'enum', values: STEPS },
    may_write: {
      type: 'table',
      fields: {
        paths: { type: 'array', items: { type: 'string', pattern: /^(?!\/)(?!.*(^|\/)\.\.(\/|$))[^\\\s]+$/, patternHint: 'a relative glob inside the repo, without ".."' } },
        // Ignored files it may change, such as a build folder: none by default (unit 19b).
        ignored: { type: 'array', items: { type: 'string', pattern: /^(?!\/)(?!.*(^|\/)\.\.(\/|$))[^\\\s]+$/, patternHint: 'a relative glob inside the repo, without ".."' } },
      },
      required: ['paths'],
    },
  },
  required: ['kind', 'schema_version', 'name', 'description', 'mode', 'step', 'may_write'],
  check(value, path, report) {
    if (value.mode === 'read-only' && ((value.may_write?.paths?.length ?? 0) > 0 || (value.may_write?.ignored?.length ?? 0) > 0)) report('may_write', 'a read-only role can\'t write anything', undefined, 'read-only');
    for (const key of ['paths', 'ignored']) {
      for (const [i, g] of (value.may_write?.[key] ?? []).entries()) {
        const bad = globProblem(g.startsWith('!') ? g.slice(1) : g);
        if (bad) report(`may_write.${key}[${i}]`, `may_write.${key}[${i}]: ${bad}`, undefined, 'glob');
      }
    }
  },
};

const KINDS = [
  { folder: 'agents', kind: 'agent', bucket: 'agents', schema: AGENT, refs: ['prompt'] },
  { folder: 'document-types', kind: 'document-type', bucket: 'documentTypes', schema: DOCUMENT_TYPE, refs: ['template', 'checklist'] },
  { folder: 'adapters', kind: 'adapter', bucket: 'adapters', schema: ADAPTER, refs: [] },
  { folder: 'protected-paths', kind: 'protected-paths', bucket: 'protectedPaths', schema: PROTECTED_PATHS, refs: [] },
  { folder: 'secrets', kind: 'secrets', bucket: 'secrets', schema: SECRETS, refs: [] },
  { folder: 'test-adapters', kind: 'test-adapter', bucket: 'testAdapters', schema: TEST_ADAPTER, refs: [] },
  { folder: 'stacks', kind: 'stack', bucket: 'stacks', schema: STACK, refs: [] },
  { folder: 'instruction-flags', kind: 'instruction-flags', bucket: 'instructionFlags', schema: INSTRUCTION_FLAGS, refs: [] },
  { folder: 'roles', kind: 'role', bucket: 'roles', schema: ROLE, refs: [] },
];

// Loads and checks every definition under `dir`. Returns frozen `{ dir, agents, documentTypes,
// adapters, protectedPaths, secrets, testAdapters, stacks, instructionFlags, skills }` keyed by name, plus `agentFiles`
// and `adapterFiles` (each definition's file, relative to `dir`), or throws one ConfigError
// listing every problem. `dir` lets the lint read a type's template (unit 08a).
export function loadRegistry(dir) {
  const problems = [];
  const out = { dir, agents: {}, documentTypes: {}, adapters: {}, protectedPaths: {}, secrets: {}, testAdapters: {}, stacks: {}, instructionFlags: {}, roles: {}, skills: {}, agentFiles: {}, adapterFiles: {} };
  for (const spec of KINDS) {
    for (const { name, value, source } of loadFolder(dir, spec, problems, out[spec.bucket])) {
      out[spec.bucket][name] = value;
      if (spec.kind === 'agent') out.agentFiles[name] = source;
      if (spec.kind === 'adapter') out.adapterFiles[name] = source;
    }
  }
  loadSkills(dir, out.skills, problems);
  problems.push(...agentRoleProblems(out));
  if (problems.length > 0) {
    const n = problems.length;
    throw new ConfigError(`${n} problem${n === 1 ? '' : 's'} in the registry`, { errors: problems });
  }
  return deepFreeze(out);
}

// Agents name roles (unit 21a): the role must exist, and an agent may only narrow it, never widen
// it: a read-only role's agent is read-only (and a read-only agent runs only read-only roles,
// checked at the launch); its own may_write is refused until a launch applies it; its tools are
// its mode's, as the tool profile lists them (the launch passes its own, D-37).
function agentRoleProblems(out) {
  const problems = [];
  const profile = Object.values(out.adapters).find((a) => a.strict)?.strict ?? null;
  for (const [name, def] of Object.entries(out.agents)) {
    const source = out.agentFiles[name];
    const problem = (path, reason) => problems.push({ code: 'role', source, line: 1, column: 1, path, reason });
    const role = Object.hasOwn(out.roles, def.role) ? out.roles[def.role] : null;
    if (!role) {
      problem('role', `role names a role that doesn't exist (roles: ${Object.keys(out.roles).sort().join(', ') || 'none'})`);
      continue;
    }
    if (role.mode === 'read-only' && def.read_only !== true) problem('read_only', `the ${role.name} role is read-only, so its agent must be too`);
    // An agent's own may_write isn't applied at a launch yet (the scope check takes the role's), so
    // it's refused rather than trusted: narrow with a role of its own (21a review).
    if ((def.may_write?.paths?.length ?? 0) > 0) problem('may_write.paths', `an agent's own may_write isn't applied yet; give it a narrower role instead of narrowing the ${role.name} role here`);
    if (profile) {
      const mode = def.read_only === true ? profile.read_only_tools : profile.read_write_tools;
      const same = def.tools.allowed.length === mode.length && mode.every((t) => def.tools.allowed.includes(t));
      if (!same) problem('tools.allowed', `tools.allowed must be the ${def.read_only === true ? 'read-only' : 'read-write'} template's tools (${mode.join(', ')})`);
    }
  }
  return problems;
}

// One kind's definitions in `dir`/<folder>: [{ name, value, source }], each checked; problems
// are added to `problems`. A name already in `taken` is a duplicate.
function loadFolder(dir, { folder, kind, schema, refs }, problems, taken = {}) {
  const found = [];
  const sub = join(dir, folder);
  let info;
  try {
    info = lstatSync(sub);
  } catch (err) {
    if (err.code !== 'ENOENT') throw err;
  }
  if (!info) return found;
  if (!info.isDirectory()) {
    problems.push({ code: info.isSymbolicLink() ? 'symlink' : 'not-folder', source: folder, line: 1, column: 1, reason: `${folder} must be a real folder inside the registry` });
    return found;
  }
  const names = new Set(Object.keys(taken));
  for (const f of readdirSync(sub).filter((n) => n.endsWith('.toml')).sort()) {
    const source = `${folder}/${f}`;
    let file;
    try {
      file = readConfigFile(join(dir, folder, f), { trust: 'definition', source, within: dir });
    } catch (err) {
      if (!(err instanceof ConfigError)) throw err;
      problems.push(...err.errors.map((e) => ({ ...e, source })));
      continue;
    }
    const locate = (path) => {
      for (let p = path; ; p = p.slice(0, Math.max(p.lastIndexOf('.'), p.lastIndexOf('['), 0))) {
        const at = file.positions.get(p);
        if (at) return { source, ...at };
        if (p === '') return { source, line: 1, column: 1 };
      }
    };
    const issues = validate(file.value, schema, locate);
    for (const ref of refs) {
      const target = file.value[ref];
      if (typeof target !== 'string') continue;
      const reason = badReference(dir, target);
      if (reason) issues.push({ code: 'reference', ...locate(ref), path: ref, reason: `${ref} ${reason}`, hint: 'a relative path to a .md file inside the registry folder' });
    }
    // Unit 40 (Scope 3, T7): a Vera-checked type's checklist marks the lines that are hers.
    // An epic is read by the plain reader, not by its checklist (58j).
    if (kind === 'document-type' && file.value.verifier === true && file.value.name !== 'epic' && typeof file.value.checklist === 'string' && !issues.some((i) => i.path === 'checklist')) {
      if (!VERA_LINE.test(readFileSync(join(dir, file.value.checklist), 'utf8'))) issues.push({ code: 'no-vera-items', ...locate('checklist'), path: 'checklist', reason: `checklist ${file.value.checklist} has no [vera] line, and the verifier checks this type (verifier = true)`, hint: 'mark the judgement lines the verifier owns as "- [vera] <question>"' });
    }
    const name = file.value.name;
    if (typeof name === 'string' && names.has(name)) {
      issues.push({ code: 'duplicate', ...locate('name'), path: 'name', reason: `name is already used by another ${kind} definition` });
    }
    problems.push(...issues);
    if (issues.length === 0) {
      names.add(name);
      found.push({ name, value: file.value, source });
    }
  }
  return found;
}

// A project's own test adapters (unit 16a): `<dir>/test-adapters/*.toml` (dir is the trust
// root's .mirai/custom), checked as the registry's are, and refused when a name is one of
// `core`'s: a project adds runners, it doesn't change MIRAI's. Throws one ConfigError.
export const loadCustomTestAdapters = (dir, core = {}) => loadCustom(dir, 'test-adapter', core);

// A project's own stacks (unit 17a): `<dir>/stacks/*.toml`, as its test adapters are.
export const loadCustomStacks = (dir, core = {}) => loadCustom(dir, 'stack', core);

// A project's own roles (unit 19b): `<dir>/roles/*.toml`, as its stacks are.
export const loadCustomRoles = (dir, core = {}) => loadCustom(dir, 'role', core);

// Roles MIRAI renamed (unit 38b): the old name is refused wherever a role is named (an agent
// overlay, `mirai agent run --role`, the broker's start_agent, a project role's own name), never
// mapped, so it can't come back meaning something else.
export const RENAMED_ROLES = Object.freeze({ author: 'developer' });
export function renamedRoleMessage(name) {
  if (typeof name !== 'string' || !Object.hasOwn(RENAMED_ROLES, name)) return null;
  return `the role "${name}" is now "${RENAMED_ROLES[name]}" (MIRAI 38b): write role = "${RENAMED_ROLES[name]}"`;
}
// A framework copy from before 38b: its registry still has a renamed role and not the new one.
export function staleRoleCopy(roles) {
  return Object.entries(RENAMED_ROLES).find(([old, now]) => Object.hasOwn(roles, old) && !Object.hasOwn(roles, now)) ?? null;
}

function loadCustom(dir, kind, core) {
  const problems = [];
  const spec = KINDS.find((k) => k.kind === kind);
  const out = {};
  for (const { name, value, source } of loadFolder(dir, spec, problems, core)) {
    const renamed = kind === 'role' ? renamedRoleMessage(name) : null;
    if (renamed) { problems.push({ code: 'renamed-role', source, line: 1, column: 1, reason: renamed }); continue; }
    out[name] = value;
  }
  if (problems.length > 0) {
    const n = problems.length;
    throw new ConfigError(`${n} problem${n === 1 ? '' : 's'} in the project's ${spec.folder.replace('-', ' ')} (.mirai/custom/${spec.folder}/)`, { errors: problems });
  }
  return deepFreeze(out);
}

// Skills (unit 11): `skills/<name>/SKILL.md` plus any other files in that folder, in the Agent
// Skills format every tool reads. The portable rules (research/08 §5.1): the name is
// `mirai-…`, lowercase with hyphens, at most 64 characters, and matches its folder; the
// frontmatter holds only `name` and `description`; the file has at most 500 lines. Every file
// in the folder must be a regular file: the bundle copies them as they are.
export const SKILL_LIMITS = Object.freeze({ lines: 500, files: 64, bytes: 256 * 1024 });
const SKILL_NAME = /^mirai-[a-z0-9]+(?:-[a-z0-9]+)*$/;
const SKILL_FILE = /^[A-Za-z0-9_-][A-Za-z0-9._-]*(?:\/[A-Za-z0-9_-][A-Za-z0-9._-]*)*$/;

function loadSkills(dir, skills, problems) {
  const sub = join(dir, 'skills');
  let info;
  try {
    info = lstatSync(sub);
  } catch (err) {
    if (err.code === 'ENOENT') return;
    throw err;
  }
  const problem = (source, reason, code, at = { line: 1, column: 1 }) => problems.push({ code, source, ...at, reason });
  if (!info.isDirectory()) return problem('skills', 'skills must be a real folder inside the registry', info.isSymbolicLink() ? 'symlink' : 'not-folder');
  for (const name of readdirSync(sub).sort()) {
    const source = `skills/${name}`;
    const folder = lstatSync(join(sub, name));
    if (!folder.isDirectory()) { problem(source, `${source} must be a real folder`, folder.isSymbolicLink() ? 'symlink' : 'not-folder'); continue; }
    if (!SKILL_NAME.test(name) || name.length > 64) { problem(source, `${source}: a skill's name is "mirai-" plus lowercase words joined by "-", at most 64 characters`, 'name'); continue; }
    const files = [];
    let bytes = 0;
    let bad = false;
    const walk = (rel) => {
      for (const e of readdirSync(join(sub, name, rel)).sort()) {
        // Hidden files (.DS_Store and the like) are never part of a skill.
        if (e.startsWith('.')) continue;
        const r = rel ? `${rel}/${e}` : e;
        // Every path goes into the lock and the bundle's hash lines, so it must be plain.
        if (!SKILL_FILE.test(r)) { problem(`${source}/${r}`, `${source}/${r}: a file name in a skill uses only letters, digits, ".", "_" and "-"`, 'name'); bad = true; continue; }
        const st = lstatSync(join(sub, name, r));
        if (st.isDirectory()) walk(r);
        else if (st.isFile()) { files.push(r); bytes += st.size; }
        else { problem(`${source}/${r}`, `${source}/${r} is not a regular file`, st.isSymbolicLink() ? 'symlink' : 'not-file'); bad = true; }
      }
    };
    walk('');
    if (files.length > SKILL_LIMITS.files || bytes > SKILL_LIMITS.bytes) { problem(source, `${source} is too large (at most ${SKILL_LIMITS.files} files and ${SKILL_LIMITS.bytes} bytes)`, 'too-large'); bad = true; }
    if (!files.includes('SKILL.md')) { problem(source, `${source} has no SKILL.md`, 'required'); continue; }
    const md = `${source}/SKILL.md`;
    let fm;
    try {
      fm = readFrontmatter(readFileSync(join(sub, name, 'SKILL.md')), { source: md, positions: true });
    } catch (err) {
      if (!(err instanceof ConfigError)) throw err;
      problems.push(...err.errors.map((e) => ({ ...e, source: md })));
      continue;
    }
    if (fm === null) { problem(md, `${md} has no frontmatter (name and description)`, 'required'); continue; }
    const found = validate(fm.value, SKILL, (path) => ({ source: md, ...(fm.positions.get(path) ?? { line: 1, column: 1 }) }));
    if (typeof fm.value.name === 'string' && fm.value.name !== name) found.push({ code: 'name', source: md, ...(fm.positions.get('name') ?? { line: 1, column: 1 }), path: 'name', reason: `name "${fm.value.name}" doesn't match its folder "${name}"` });
    // A final line break ends the last line; it doesn't start another.
    const lines = fm.body.replace(/\r?\n$/, '').split('\n').length + fm.bodyLine - 1;
    if (lines > SKILL_LIMITS.lines) found.push({ code: 'too-large', source: md, line: SKILL_LIMITS.lines + 1, column: 1, reason: `${md} has ${lines} lines; at most ${SKILL_LIMITS.lines}` });
    problems.push(...found);
    if (found.length === 0 && !bad) skills[name] = { name, description: fm.value.description, folder: source, files };
  }
}

const SKILL = {
  type: 'table',
  fields: { name: { type: 'string' }, description: DESCRIPTION },
  required: ['name', 'description'],
};

// Why a referenced .md path is not acceptable, or null.
// A checklist line Vera owns (unit 40, Scope 3): a list item that starts with `[vera]`.
export const VERA_LINE = /^[ \t]*[-*][ \t]+\[vera\][ \t]+\S/m;

function badReference(dir, target) {
  if (isAbsolute(target) || target.includes('\\') || target.split('/').includes('..')) return 'must stay inside the registry folder';
  let info;
  try {
    info = lstatSync(join(dir, target));
  } catch {
    return 'points to a file that does not exist';
  }
  if (info.isSymbolicLink()) return 'is a symbolic link';
  if (!info.isFile()) return 'is not a file';
  // A symlinked folder on the way could still lead outside.
  const root = realpathSync(dir);
  if (!realpathSync(join(dir, target)).startsWith(root + sep)) return 'must stay inside the registry folder';
  return null;
}
