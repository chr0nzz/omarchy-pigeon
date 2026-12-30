# Pigeon

A [ntfy](https://ntfy.sh) inbox for the [Omarchy](https://omarchy.org) bar. Pigeon keeps a live
subscription open to ntfy.sh or your own server and turns every message into an Omarchy toast
and an entry in a themed popup inbox.

![Pigeon panel](preview.png)

## Features

- Live JSON stream per subscription with automatic reconnect, keepalive watchdog, and catch-up after sleep
- Anonymous, access token, or username and password auth
- Bar pill with unread count that follows the theme, works in any section and on vertical bars
- Native Omarchy toasts with the message's emoji tag, ntfy priority mapped to urgency, and a click that opens the link or the panel
- Messages that arrive together become one toast. Opening the panel, marking read, deleting, or clearing dismisses the matching toasts, and a grouped toast closes once all of its messages are read or deleted
- Inbox panel with topic tabs, search, unread dots, expand in place, image preview, `view` and `http` actions, open link, copy, delete, mark read or unread, mark all read, clear, mute, reconnect, and full keyboard navigation
- Compose box with a topic picker, title, and priority
- Optional chime with each toast
- IPC for scripts through `omarchy-shell`
- Inbox and read state survive shell restarts, and each server and login keeps its own inbox
- Optional read sync: marking messages read clears them on the ntfy server, so other ntfy clients show them read. Clears and deletes from other clients are always applied here

## Requirements

Omarchy 4 shell, `curl`, `jq`, `wl-copy`, `python3` with `python-gobject` for toasts, and `pw-play` or `aplay` for the chime. All of them ship with Omarchy.

## Install

```bash
omarchy plugin add https://github.com/chr0nzz/omarchy-pigeon.git --enable
omarchy bar set xyzlab.pigeon server https://ntfy.example.com
omarchy bar set xyzlab.pigeon topics alerts,home
```

The widget lands in the right section. Move it anywhere:

```bash
omarchy bar move xyzlab.pigeon --section center
omarchy bar move xyzlab.pigeon --section left --index 2
```

Pigeon has no default topic. Pick a name that is hard to guess, an unprotected topic is a public address.

## Uninstall

```bash
omarchy plugin remove xyzlab.pigeon
rm -r ~/.local/state/omarchy/pigeon ~/.cache/omarchy/pigeon
```

The first line removes the widget and its settings from `shell.json`. The second removes the saved inbox, hidden inboxes and image previews.

## Settings

Press `s` or the gear in the panel to open the settings editor. Enter saves, Esc cancels, Tab moves
between fields. It writes to the widget entry in `~/.config/omarchy/shell.json`, the same values
`omarchy bar set` edits. Changes apply live.

| Key | Default | Meaning |
| --- | --- | --- |
| `server` | `https://ntfy.sh` | Base URL of the ntfy server, reverse proxy prefixes are fine |
| `topics` | `""` | Comma separated topic names |
| `auth` | `none` | `none`, `token`, or `basic` |
| `token` | `""` | Access token for `auth = token` |
| `username` / `password` | `""` | Credentials for `auth = basic` |
| `authServer` | `""` | Server the credentials belong to. They are only sent when its scheme, host and port match `server`. Saving in settings fills it in |
| `toasts` | `true` | Show desktop toasts for new messages |
| `sound` | `false` | Play a short chime with each toast |
| `toastMinPriority` | `2` | Lowest ntfy priority (1 to 5) that produces a toast |
| `backfill` | `all` | History to load for a new topic: `all`, `12h`, `3d`, or `none` |
| `maxMessages` | `200` | Messages kept in the inbox |
| `allowHttpActions` | `false` | Let publisher defined `http` actions run |
| `syncRead` | `false` | Clear messages on the server when you mark them read. Needs write access to the topic and ntfy 2.16 or newer |
| `showCount` | `true` | Show the unread count next to the glyph |
| `showZero` | `false` | Show the count even when it is zero |
| `glyph` | `""` | Replace the pigeon with your own glyph |

Token auth on a self-hosted server:

```bash
omarchy bar set xyzlab.pigeon server https://ntfy.example.com
omarchy bar set xyzlab.pigeon topics alerts,backups,home
```

Then press `s` in the panel, pick Access token, paste the token, and press Enter.

Enter tokens and passwords only in the settings editor, never with `omarchy bar set` or in the server URL. `omarchy bar set` takes the value as an argument, so it ends up in your shell history and in the process list. If you set one that way before, revoke the token or change the password on the server, then enter the new one in settings. Settings refuses a server URL with credentials in it and asks you to move them to Authentication, which keeps the inbox.

Auth and topic errors (401, 403, 404) show in the panel header and retry once a minute.

Logins need an `https` server. Pigeon never sends a token or password over plain `http`, except to `localhost`, `127.0.0.0/8` or `[::1]` on this machine, and settings refuses to save a login for a plain `http` server. A login saved for one by an older version stops connecting and its inbox is hidden. Save the same login for the `https` address of that server and the inbox comes back.

Changing the server in settings asks for the token or password again. When `authServer` is empty or points at another server, Pigeon sends no credentials and the panel says why. Credentials saved by older versions have no `authServer`: open settings and save once to confirm them.

Each server and login has its own inbox. Changing the server, the token, or the basic auth username hides the current inbox and shows the one for the new login, or loads its history from the server. Switching back brings the hidden inbox back. Pigeon keeps the last 3 hidden inboxes. Removing a topic hides its messages, up to `maxMessages` of them, and adding it back shows them again. `omarchy-shell pigeon forgetHidden` deletes every hidden inbox and the messages of removed topics. Clearing the credentials or the server hides the inbox and dismisses its toasts until they are set again. Changing the server or any credential, or removing the widget, drops read sync clears that have not been sent yet.

An inbox saved by Pigeon 0.1.9 or older has no record of its server and login. It stays hidden, and the panel offers Restore or Discard. Restore it only if it came from the server and login now in settings: it brings back read state, deleted messages and messages the server no longer holds.

Read sync errors show in the panel header too. A 403 stops read sync for that topic, a 401 or 404 stops it for the server, until settings change. Each clear counts as a published message against the server's rate limit and daily quota, so marking a large inbox read can hit a 429 on ntfy.sh.

## Usage

Bar pill: left click opens the inbox, right click marks everything read, middle click toggles mute.

| Key | Action |
| --- | --- |
| `j` / `k`, arrows | Move the cursor |
| `h` / `l` | Switch topic tab |
| Enter, `e` | Expand or collapse, marks the message read |
| `o` | Open the message's click link |
| `a` | Open the attachment |
| `1` `2` `3` | Run the matching ntfy action |
| `y` | Copy the message |
| `d`, `x`, Delete | Delete the message |
| `D` | Clear the inbox or the current topic tab, with confirmation |
| `u` | Mark all read in the current tab |
| `m` | Mute or unmute toasts |
| `s` | Open the settings editor |
| `r` | Reload the backfill window from the server |
| `c` | Compose. Enter sends, Esc closes |
| `/` | Search. Enter returns to the list, Esc clears |
| `g` / `G` | First / last message |
| Tab / Shift-Tab | Switch to the neighbouring bar panel |
| Esc | Close |

Global shortcut, add to `~/.config/hypr/bindings.lua`:

```lua
o.bind("SUPER + N", "Pigeon inbox", "omarchy-shell shell toggle xyzlab.pigeon '{}'")
```

## IPC

```bash
omarchy-shell pigeon status
omarchy-shell pigeon publish alerts "Title" "Message"
omarchy-shell pigeon markAllRead
omarchy-shell pigeon clear
omarchy-shell pigeon forgetHidden
omarchy-shell pigeon mute 3600
omarchy-shell pigeon unmute
omarchy-shell pigeon reconnect
omarchy-shell pigeon reload
omarchy-shell shell toggle xyzlab.pigeon '{}'
```

| Command | Effect |
| --- | --- |
| `status` | JSON with state, server without credentials, unread and urgent counts, topics, hidden inboxes, last error, read sync error |
| `publish <topic> <title> <message>` | Publish through the configured server |
| `mute <seconds>` | Mute toasts, `-1` mutes until `unmute` |
| `reload` | Re-fetch the backfill window from the server |
| `forgetHidden` | Delete hidden inboxes of other logins, the older version's inbox, and messages of removed topics |
| `shell toggle` | Open or close the panel |

Messages you publish from Pigeon show up already read and never toast.

## Limits

Anything past a limit is cut, an oversized stream line is dropped.

| Item | Limit |
| --- | --- |
| Stream line | 64 KiB, a line with no end within 1 MiB reconnects |
| Title | 256 characters |
| Message | 8 KiB |
| Link, icon, attachment, and action URLs | 2048 characters |
| Tags | 16, 64 characters each |
| Actions | 3, label 64 characters, body 4 KiB |
| Action headers | 16, key 128, value 1024 characters, names limited to token characters, values to printable ASCII |
| Action method | Letters only, up to 16 |
| Publish and action responses | 1 MiB |
| Image preview | 10 MiB download, decoded at up to 1200 px a side, 16 kept on disk |

## State

| Path | Content |
| --- | --- |
| `~/.config/omarchy/shell.json` | Settings, including credentials |
| `~/.local/state/omarchy/pigeon/state.json` | Inbox, read state, per-topic cursors, deleted ids. Readable only by you |
| `~/.cache/omarchy/pigeon/previews/` | Downloaded image previews, emptied when Pigeon starts and when the server or login changes. Readable only by you |

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md) for setup, layout, tests, and style.
Report vulnerabilities as described in [SECURITY.md](SECURITY.md).

## Community

Questions, ideas, or want to show off your setup? Join the [xyzlab.dev Discord](https://discord.gg/eUb9CyuqHC).

## License

[MIT](LICENSE)
