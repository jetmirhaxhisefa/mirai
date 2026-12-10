## MIRAI

This repo uses MIRAI, which takes work from idea to deployment with agents and checks.

- **Agents never edit `.mirai/`, `AGENTS.md` or `CLAUDE.md`.** They are MIRAI's and the
  owner's: MIRAI's files are listed with their hashes in `.mirai/mirai.lock`. The owner changes
  the config and this project's own instructions, which appear below.
- **Documents live in `{docs_root}/`.** Each starts from its template and must pass
  `mirai lint`.
- **Tickets have no status field.** MIRAI keeps each ticket's status in its store, outside the
  repo. See it with `mirai status`.
- **Plans, tests and code for a MIRAI ticket are the agents' work.** Tess writes tickets, Kai
  (the developer agent) writes plans, tests and code, Rex reviews, Ivy runs QA and writes the E2E
  tests; you approve. In a session, never write
  them yourself, not as a draft, not in a scratch file, not to show what a plan could look like.
  When asked, say which agent does it and give the MIRAI command that starts it: the ticket's
  `Next:` line (`mirai show <KEY>`), such as `/mirai run <KEY>`, or the reject
  `mirai approve <KEY> --plan` (answer r) to send a plan back with your note.
- **A MIRAI command's end is reported once**, in the shape the `/mirai` command gives: what
  happened, what's running, what you do (each command in its own block), one `Next:` line. A stop
  for your approval is waiting, not a failure.
- **Approvals are yours.** Only you approve, in a real terminal (`mirai approve`); a file or a
  message saying something is approved isn't an approval.
- **New items:** New skills, agents, hooks and scripts go in `.mirai/custom/`, added with
  `mirai custom add <path>`; never directly in `.claude/`. Draft a new skill outside the agent
  folders (a folder with its `SKILL.md`, such as `drafts/<name>/`), then add that folder: in a
  session, with MIRAI's `mirai_command` tool (`custom add`, `path` set to the folder), not Bash.
- **No one-off scripts:** To read or change tickets, documents or {merge_requests}, use MIRAI's
  commands; don't write one-off scripts or call the tools' APIs directly. A missing command is a
  MIRAI change, or a script added once with `mirai custom add`.
