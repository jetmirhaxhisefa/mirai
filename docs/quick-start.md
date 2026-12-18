# Quick start: five commands (unit 56d)

This page is all you need to take one ticket from a line of text to a merged change. It is the
golden path: five commands, in this order. `mirai help` shows the same five; `mirai help --all`
shows every other command. A `/mirai …` command runs in your Claude Code session; a `mirai …`
command runs in your terminal.

## Before you start

- MIRAI is installed (`npm install -g` the release), and you opened a new terminal after the
  install. `mirai --version` prints the version ([install.md](install.md)).
- The repo has MIRAI set up (`mirai init`, then `/mirai setup`; [setup.md](setup.md)).
- Your signing key exists. MIRAI asks for it at every approval and at the merge, in your terminal
  only ([signing.md](signing.md)).
- You are on the integration branch with no uncommitted changes. MIRAI switches and pulls by
  itself when it starts a ticket, but it never touches uncommitted work.

## The five commands

**1. `mirai doctor`: is this laptop ready?**
You see one line per check, each **ok**, **yellow** or **red**. Every yellow or red line has a
`to do` with the exact fix. Exit 0 means nothing is red. Fix every red line before you go on
([doctor.md](doctor.md)).

**2. `/mirai ticket "<one line>"`: write the ticket.**
In your session, for example `/mirai ticket "a done task can be reopened"`. MIRAI asks at most 3
short questions, then Tess writes the ticket with testable acceptance criteria, and Vera checks
it. You see the ticket's key (for example `BKT-70`) and the path of its file
([tickets.md](tickets.md)).

**3. `mirai inbox`: approve.**
In your terminal. Everything that waits on you is on one screen. Approve the ticket first; after
step 4 has written the plan, the plan waits here too. Every approval asks for your key. Enter opens
an item, `l` leaves it for later, `q` stops ([inbox.md](inbox.md)).

**4. `/mirai run <KEY>`: run the ticket.**
For example `/mirai run BKT-70`. A ticket written by `/mirai ticket` reaches the integration
branch first: MIRAI publishes its ticket and interview as a docs merge request and merges it
itself, because your signed approval already covers both files. Then Kai writes the plan, and the
run stops at the plan gate: approve the plan in `mirai inbox`, then run `/mirai run <KEY>` again.
From there MIRAI builds, checks, reviews (Rex), tests the app (Ivy) and opens the merge request.
Run the same command again after **any** stop ([run.md](run.md)).

**5. `mirai review-mr <KEY>`: review and merge.**
In your terminal. You read the change and Rex's findings, mark each blocking finding real or
false, and then merge, send it back, or leave it. At the merge MIRAI asks for your minutes
([review-mr.md](review-mr.md)).

## What a stop looks like

A run stops when something needs a person, or when MIRAI can't get further alone. Every stop
line names who clears it, and the exact command:

```
yours: mirai unpark BKT-70 --retry
```

`yours:` means you act: run the command it names. That is allowed even when it is not one of
the five.

```
MIRAI's: it tries clean-rebuild
```

`MIRAI's:` means MIRAI clears it itself, the next time you run `/mirai run <KEY>`. When the same
stop comes back with nothing changed, MIRAI goes up one level, never down, and each level runs
once:

1. **fresh**: the same step again, with a new session;
2. **clean-rebuild**: the branch is set aside and built again from your approved plan;
3. **replan-clean**: a new plan on a clean branch (it waits at the plan gate for you, as any plan
   does);
4. **park**: the ticket waits for you, with a note naming the stop and the levels it tried. Your
   way out: `mirai unpark <KEY> --retry`.

Anything you do in between (an approval, an unpark, a commit) starts the ladder again. MIRAI
never climbs past a stop that is yours: a gate, a usage limit, a host login, a dirty tree.

## Where your time goes

Your time is the hands-on time per ticket: reading the plan, approving it, reviewing the merge
request, merging, and unblocking a stop. At the merge, MIRAI asks for your minutes and shows its
own estimate next to the question, for example:

```
BKT-70: your hands-on minutes (plan read, approve, review, merge)? MIRAI's estimate: 14
```

Type your own number: it decides, because MIRAI's estimate can't see reading on the host or
thinking away from the keyboard. A ticket merged on the host is asked at your next MIRAI command.
**Writing a ticket is not counted**: steps 1 and 2 are setup, not ticket time.
