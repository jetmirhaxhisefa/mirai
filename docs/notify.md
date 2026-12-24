# Notifications

When you walk away from an unattended run, MIRAI tells you when it needs you: one notification
when the run ends (for any reason) and one each time a ticket waits for a person (a plan or QA
approval, a step that needs you, a park). A ticket that was only skipped (another laptop holds
it) sends nothing: there is nothing for you to do.

Notifications are sent by MIRAI itself, never by an agent, and a notification that can't be sent
never stops a run.

## What a notification says

One line, built from a fixed template with ticket and epic keys, counts and fixed words only.
It never carries code, file paths, branch names, merge request titles, an agent's words or a
secret. Examples:

```
MIRAI: run ended: nothing ready. 3 landed, SAMPLE-94 waits for your plan approval
MIRAI: SAMPLE-94 waits for your plan approval (high risk)
MIRAI: SAMPLE-91 waits for you: mirai-verify is red
MIRAI: run stopped: red team stale. mirai redteam run --kept, then mirai resume
MIRAI: run paused: Docker is down, resumes when Docker answers again
MIRAI: run paused: the red team is stale, resumes on mirai resume
MIRAI: parked: SAMPLE-72, inputs too large, 5 tickets wait on it
MIRAI: SAMPLE-94 waits for your plan approval (high risk); 2 plans wait for your approval
```

Two kinds come from unit 58i. **Paused**: the run paused for a run-wide cause; it says the cause in
fixed words and how it resumes (by itself when the cause clears, or on `mirai resume`). **Parked**:
a ticket parked in a queue run; it says the ticket, the reason in fixed words and how many tickets
wait on it (its `after:` chain).

A key that doesn't look like a ticket key is shown as "a ticket". A land that waits for you says
its condition in fixed words (`mirai-verify is red`, `CI failed`, `CI still running`, `the host
doesn't allow merge commits`, or `the land was refused`); the details are in `mirai show <ticket>`.

## The channels

Both are set in your global file, `~/.config/mirai/config.toml` (see [config.md](config.md),
`[notify]`). A project file can't set them.

```toml
[notify]
desktop = true                         # the default
phone = "https://ntfy.sh/<your-topic>" # optional; off when unset
```

### Desktop (`notify.desktop`, on by default)

- **macOS:** Notification Center, through `osascript`. The text is passed in two environment
  variables and read by a fixed script, so nothing in it can run as a command. A click does
  nothing, so when a run's report page exists the line ends `(mirai report --open)`.
- **terminal-notifier (optional, macOS):** when `terminal-notifier` is on your PATH, MIRAI uses it
  instead, and a click opens the run's report page (`reports/<run-id>.html`, saved just before the
  notification: the report so far for a wait, the whole report at the run's end; unit 56). MIRAI never installs it; `mirai doctor` says
  whether it's there. To add it: `brew install terminal-notifier`.
- **Ubuntu** (`notify-send`) and **Windows through WSL** (a PowerShell toast) are built and tested,
  and run live when MIRAI supports those systems (post-MVP).

### Phone (`notify.phone`, off by default)

Any `https://` link that takes a plain-text POST, in [ntfy](https://ntfy.sh)'s form: install the
ntfy app, subscribe to a topic name only you know, and set `phone = "https://ntfy.sh/<topic>"`.
MIRAI posts the same one line and nothing else (no headers carrying data, no attachments), with a
10-second limit. Anyone who knows the topic name can read it, which is why it lives in your
personal file only. An `http://` link is refused.

## Check that they reach you

```
mirai notify test
```

You should see `desktop: sent` (and `phone: sent` when a phone link is set), and the notification
"MIRAI: test" on your screen and phone. A channel that fails says why, for example
`desktop: not sent (osascript exited 1)`. From your Claude Code session: `/mirai notify test`.

## What's logged

Each try is a `notified` line in the journal (the event, the channel, whether it went out, the
ticket when there is one); a failure adds a `notify_failed` line with the channel and one line of
why (never a link). The text itself isn't kept.
