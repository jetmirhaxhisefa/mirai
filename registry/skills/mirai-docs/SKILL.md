---
name: mirai-docs
description: "How MIRAI documents work in this repo: where the templates are, how to write a story or bug ticket, and how it gets checked. Use it when you write or change a ticket or any other document under the MIRAI docs folder."
---

# Writing MIRAI documents

This repo keeps its MIRAI documents (tickets now; PRDs and designs later) as Markdown files
under the docs folder that `AGENTS.md` names. MIRAI checks each one against its document type.

## Before you write

- **In a developer's Claude session, never write interview or ticket files by hand**: `/mirai
  ticket "<one line>"` writes them (its interview, then Tess's ticket, checked by Vera), and
  `/mirai docs publish <KEY>` takes them to the host. Never commit or push them yourself.
- Find the template for the type: the one you're given, or `mirai show template <type>` (`story`,
  `bug`). It's the project's: a project may rename or add sections. A filled example is in
  `.mirai/framework/registry/examples/<type>.md`.
- Read the type's checklist, the one you're given, or `mirai show checklist <type>`. It's what a
  reviewer checks the document against.

## Writing it

1. Copy the template to `<docs folder>/<initiative>/tickets/<id>.md`. The file name is the
   ticket's `id`.
2. **The `id` is the tracker key the owner gives you.** Don't invent one. `repo` must name a
   `[[repos]]` entry in `.mirai/config.toml`. Keep `template:` as the template has it.
3. Keep every `##` heading of the template, in its order. Write the real text in place of the
   template's lines: `mirai lint` flags any line, the example `id` and the `verify` sentence left
   word for word. The `<!-- … -->` guidance can simply be deleted.
4. An optional section that doesn't apply keeps one line: `Not applicable — <the reason>`. The
   required sections (Description, Acceptance criteria) always get real content.
5. Give each acceptance criterion its own id, `AC-<ticket id>.<n>`, in the "Acceptance criteria"
   section, with Given / When / Then. **An AC is behaviour** someone can observe in the running
   system or its tests. A rule about which files change ("only `X` changes"), a source search
   ("no `now()` call is left") or a manual run is not an AC: write it in Boundaries, one line each,
   as `Limit: …`.
6. **There is no status field.** MIRAI keeps each ticket's status in its store, outside the
   repo. Don't add `status:` or write "approved" anywhere: only the owner approves, in a real
   terminal.

## What you write, and what you don't

You write a document (a ticket by hand, when the owner asks). **Never a ticket's plan, tests or
code**: those are the agents' work, started by a MIRAI command (`/mirai run <KEY>`): Kai, the
developer agent, writes the plan, the tests and the code; Rex reviews; Ivy runs QA. A plan you think
is wrong is rejected with a note, in the owner's terminal (`mirai approve <KEY> --plan`, answer r).

## Checking it

- **You don't run `mirai`.** Ask the owner to run `mirai lint <file>` in their terminal, and fix
  what it reports.
- **Don't edit** `.mirai/`, `AGENTS.md` or `CLAUDE.md`. If the template seems wrong, say so
  instead of working around it.
