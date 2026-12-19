# Remote access to the Ubuntu laptop: the prompts for both machines

Jet's Ubuntu machine is a **laptop** with no fixed IP address. These prompts set it up so Jet's Mac can
reach it over SSH from any network, and so it stays awake for long runs, even with the lid closed.

- **How the Mac finds it:** both machines join Jet's own private Tailscale network (Jet's choice,
  2026-12-19). Tailscale gives the laptop a fixed name (for example `jet-ubuntu.tail1234.ts.net`) that
  keeps working when its Wi-Fi address changes. No router setup, and no port open to the internet.
- **How the Mac logs in:** with an SSH key, and only through Tailscale. Passwords are switched on
  for one step (to copy the key), then switched off.
- **Staying awake:** sleep is switched off system-wide while the laptop is used as the remote box
  (closing the lid no longer suspends it). The undo command is in part 1, step 7.

Order: **part 1** on the Ubuntu laptop, **part 2** on the Mac, **part 3** back on the laptop (or
over SSH). Each part is a prompt for a Claude Code session. Jet pastes everything between the two
lines of a part.

---

## Part 1: the Ubuntu laptop (Jet at its keyboard, in his admin Claude Code session)

You are preparing Jet's Ubuntu 24.04 **laptop** so his Mac can reach it over SSH from any network,
through Tailscale, and so it never sleeps while it's in use as a remote machine. Jet is at this
laptop's keyboard, logged in as his own admin user.

**Rules:**
1. **sudo is Jet's.** You can't type a password. Put every command that needs `sudo` in its own
   block. Jet runs it with the `!` prefix in this session. Then he says "done", and you check the
   result with a command that doesn't need sudo.
2. **No secrets in the output.** Never print private keys (`/etc/ssh/ssh_host_*_key`,
   `~/.ssh/id_*` without `.pub`), tokens, or `.env` files. Public keys and fingerprints are fine.
3. **Change only what these steps name.** Don't touch the `miraiprobe` user, Docker, `~/src`,
   Claude Code's login or MIRAI's files. If a step fails in a way not covered here, stop and tell
   Jet. Don't improvise a system fix.
4. One step at a time: show the check, say ok or what's wrong, then go on.

**1. Facts (read-only)**
```bash
whoami; hostname; lsb_release -ds; systemctl is-active ssh 2>/dev/null; command -v tailscale tmux ufw; systemctl is-enabled sleep.target 2>/dev/null
```
Note the user name and the host name. They go into the report.

**2. SSH server and tmux** (sudo, Jet runs it)
```bash
sudo apt-get update && sudo apt-get install -y openssh-server tmux
```
Check: `systemctl is-active ssh` prints `active`.

tmux keeps a session running on the laptop when the SSH connection drops. Long runs go inside it.

**3. Tailscale** (sudo, Jet runs it). This is Tailscale's official installer for Ubuntu.
```bash
curl -fsSL https://tailscale.com/install.sh | sh
```
Then:
```bash
sudo tailscale up
```
It prints a login link. Jet opens it, logs in to his Tailscale account (or creates one), and
approves this device. Check (no sudo): `tailscale status` lists this laptop, and
`tailscale status --json | python3 -c 'import json,sys; print(json.load(sys.stdin)["Self"]["DNSName"])'`
prints its Tailscale name. Note that name.

Tell Jet: in the Tailscale admin page (https://login.tailscale.com/admin/machines), open this
laptop's menu and choose **Disable key expiry**. Otherwise the laptop drops off the network after
180 days.

**4. Firewall: SSH only through Tailscale** (sudo, Jet runs it)
```bash
sudo ufw allow in on tailscale0 to any port 22 proto tcp && sudo ufw default deny incoming && sudo ufw default allow outgoing && sudo ufw --force enable
```
Check: `sudo ufw status verbose` (Jet runs it) shows `22/tcp on tailscale0 ALLOW IN`, and
`Default: deny (incoming), allow (outgoing)`.

**5. SSH settings, phase 1: password on for one step** (sudo, Jet runs it). Replace `<user>` with the
user name from step 1.
```bash
printf 'PermitRootLogin no\nPasswordAuthentication yes\nPubkeyAuthentication yes\nAllowUsers <user>\n' | sudo tee /etc/ssh/sshd_config.d/10-remote.conf && sudo sshd -t && sudo systemctl restart ssh
```
Check: `systemctl is-active ssh` prints `active`.

**6. The host key fingerprint** (read-only). Jet compares it on the Mac at first connect.
```bash
ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub
```

**7. Never sleep** (sudo, Jet runs it). Closing the lid or leaving the laptop idle no longer suspends it.
```bash
sudo systemctl mask sleep.target suspend.target hibernate.target hybrid-sleep.target && sudo mkdir -p /etc/systemd/logind.conf.d && printf '[Login]\nHandleLidSwitch=ignore\nHandleLidSwitchExternalPower=ignore\nHandleLidSwitchDocked=ignore\nIdleAction=ignore\n' | sudo tee /etc/systemd/logind.conf.d/10-awake.conf && sudo systemctl kill -s HUP systemd-logind
```
Check: `systemctl is-enabled sleep.target suspend.target` prints `masked` twice.

Tell Jet: the laptop now stays on until he shuts it down, also on battery and with the lid
closed. Keep it plugged in and don't pack it in a bag while it's on. To undo:
```bash
sudo systemctl unmask sleep.target suspend.target hibernate.target hybrid-sleep.target && sudo rm /etc/systemd/logind.conf.d/10-awake.conf && sudo systemctl kill -s HUP systemd-logind
```

If GNOME still blanks the screen, that's fine. A blank screen isn't sleep.

**8. Report to Jet**, in this form, so he can paste it into part 2 on the Mac:
```
Ubuntu user:        <user>
Tailscale name:     <name from step 3, without the trailing dot>
Host key (ed25519): <the SHA256:... part from step 6>
Sleep:              masked
```

---

## Part 2: the Mac (any Claude Code session on the Mac)

Jet pastes part 1's report after this prompt.

You are setting up Jet's Mac to reach his Ubuntu laptop over SSH through Tailscale, using part 1's
report below. **Rules:** don't print private keys, and never read anything under `~/.ssh/` except
`*.pub` and `~/.ssh/config`. Commands that ask for a password or passphrase go in their own
blocks, and Jet runs them with the `!` prefix. Back up `~/.ssh/config` before you change it, and only
ever add to it. Never remove or edit an existing entry. One step at a time.

**1. Tailscale on the Mac.** Check `ls /Applications | grep -i tailscale`. If it's missing, tell
Jet: install it from https://tailscale.com/download/mac, open it, and log in with the **same**
Tailscale account as on the laptop. This Mac is Jet's work computer. If his company restricts VPN
apps, he should check before installing. Check: `/Applications/Tailscale.app/Contents/MacOS/Tailscale status`
lists the Ubuntu laptop.

**2. Reach it.** `ping -c 2 <Tailscale name>` gets replies.

**3. A key just for this laptop.** Check `test -f ~/.ssh/ubuntu_laptop_ed25519.pub && echo present`.
If it's missing, Jet runs this, and picks a passphrase when asked (the macOS keychain remembers it):
```bash
ssh-keygen -t ed25519 -f ~/.ssh/ubuntu_laptop_ed25519 -C mac-to-ubuntu-laptop
```

**4. The `ubuntu-laptop` alias.** Check that `grep -n '^Host ubuntu-laptop' ~/.ssh/config` prints
nothing. If it already exists, stop and ask Jet. Then:
```bash
touch ~/.ssh/config && cp ~/.ssh/config ~/.ssh/config.bak-$(date +%Y%m%d%H%M) && printf '\nHost ubuntu-laptop\n  HostName <Tailscale name>\n  User <Ubuntu user>\n  IdentityFile ~/.ssh/ubuntu_laptop_ed25519\n  IdentitiesOnly yes\n  UseKeychain yes\n  AddKeysToAgent yes\n  ServerAliveInterval 30\n  ServerAliveCountMax 4\n' >> ~/.ssh/config && chmod 600 ~/.ssh/config
```

**5. Copy the key** (Jet runs it, and types the Ubuntu user's password once). At the first connect,
SSH shows the host key fingerprint. Jet types `yes` only if it matches the report's `SHA256:...`.
```bash
ssh-copy-id -i ~/.ssh/ubuntu_laptop_ed25519.pub ubuntu-laptop
```

**6. The key works:**
```bash
ssh -o BatchMode=yes ubuntu-laptop 'whoami; hostname; systemctl is-enabled sleep.target'
```
You see the Ubuntu user, the host name and `masked`. If it asks for a password or fails, stop and
tell Jet. Don't go to part 3, because part 3 would lock him out.

---

## Part 3: passwords off (on the laptop, or over SSH from the Mac)

Only after part 2's step 6 worked. Jet runs it, either at the laptop or after `ssh ubuntu-laptop`.
Replace `<user>` with the Ubuntu user.
```bash
printf 'PermitRootLogin no\nPasswordAuthentication no\nKbdInteractiveAuthentication no\nPubkeyAuthentication yes\nAllowUsers <user>\n' | sudo tee /etc/ssh/sshd_config.d/10-remote.conf && sudo sshd -t && sudo systemctl restart ssh
```
Check from the Mac:
- `ssh -o BatchMode=yes ubuntu-laptop whoami` still works.
- `ssh -o PubkeyAuthentication=no -o PreferredAuthentications=password ubuntu-laptop` is refused
  (`Permission denied (publickey)`).

## Daily use from the Mac

```bash
ssh ubuntu-laptop
```
Then start or reattach the long-running session:
```bash
tmux new -A -s mirai
```
In tmux, window 1 is the admin Claude Code session, which runs the sudo steps. For window 2,
press `Ctrl-b c`, then `sudo machinectl shell miraiprobe@`, then `cd ~/src/mirai && claude` for
the research run. If the connection drops, `ssh ubuntu-laptop` and `tmux new -A -s mirai` bring you
back to the same windows, and the runs kept going.
