# Pano

A live board of all your Claude Code sessions in the Claude desktop app.

If you run many Code sessions at once, it is easy to lose track of which one is waiting for your answer, which one is still working, and which one is waiting on someone else. Pano puts them in one list, grouped by who has the next move, with each session's latest summary. Click a title to jump to that session.

- **Waiting on me**: the session asked you something, or an approval list is still open
- **Interrupted**: the last turn was cut short
- **Working**: a turn is running right now
- **Waiting on others**: the summary says it is with a reviewer, an editor, a colleague
- **Quiet / done**: everything else (hidden by default)

Under each session, a collapsible **Outputs · N** row lists what that session wrote or sent you in the last 3 days, the pages it published and the files linked in its last report, code files last. Click a file to open it, the folder button to show it in Explorer. Scripts and programs are only shown in their folder, never run. Searching also matches file names and opens the matching rows. Outputs of sessions you have since archived sit in their own closed group at the bottom.

It reads the session records the desktop app already keeps on your disk, **read-only**. It calls no model and uses **no tokens**. Nothing leaves your computer.

The interface follows your language: Turkish or English (set `PANO_LANG=tr` or `en` to force one).

## Two ways to use it

### 1. Side pane inside Claude Code (mod)

At the prompt of a Claude Code terminal session:

```
/plugin install pano --marketplace supermrefe/claude-pano
```

Answer `y` to add the marketplace, then pick a scope (user scope is first; press Enter).

From a shell:

```
claude plugin install pano --marketplace supermrefe/claude-pano
```

In the desktop app, where `/plugin` does not run: click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `supermrefe/claude-pano`, then **Add plugin**.

The pane opens at the start of each session and refreshes every 30 seconds. `/pano` opens it again.

### 2. Stand-alone desktop window (Windows)

`app/index.html` is a small page you can install as a Windows app from the Claude desktop app:

1. Clone or download this repository, for example to `%USERPROFILE%\claude-pano`.
2. In the Claude desktop app, ask Claude: *"Publish `claude-pano/app/index.html` as an artifact and let me install it as a Windows app."*
3. Install it, open it and allow the permission it asks for (it runs one local script).
4. If you put the repository somewhere else, click the gear button and give the path to `scripts/pano.mjs`.

**On your phone.** Ask Claude to also declare the `db` and `room` capabilities on the artifact. The window on your computer then keeps a trimmed copy of the board (titles, status lines, file names; no file contents) in the artifact's own database. Open the same artifact link on your phone: the refresh button asks the computer to refresh right away, and tapping a session opens it through Remote Control. No model calls, no tokens. The computer window has to be open (minimized is fine).

Shortcuts: `/` search, `R` refresh, `Esc` clear filters. The counters at the top are filters.

## Requirements

- Claude desktop app with Code sessions
- Node.js 18 or newer on your `PATH`
- Windows (tested). macOS and Linux paths are built in but untested.

## Command line

```
node scripts/pano.mjs          # write the board, print counts
node scripts/pano.mjs --md     # print it as Markdown (paste into a chat)
node scripts/pano.mjs --json   # print it as JSON
```

Files are written to `~/.claude/pano/` (change with `PANO_DIR`). Optional `pano_ayar.json` there: `{ "dil": "tr", "ciktiGun": 3, "yeniSaat": 6 }` sets the language, how many days of outputs to list, and for how many hours a finished session stays under **Just finished** before it goes quiet. Outputs come from the transcripts in `~/.claude/projects/` (change with `PANO_PROJECTS_DIR`), read incrementally. If the app keeps its session records elsewhere, set `PANO_SESSIONS_DIR`.

### Manual tags

Some things the summaries do not say. Put a `pano_etiket.json` in the data folder to pin a session to a group with a note:

```json
{
  "local_xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx": {
    "durum": "baskasinda",
    "not": "sent to the editor on 12 Dec, no reply",
    "tarih": 1797500000000
  }
}
```

`durum` is one of `bende`, `yarim`, `calisiyor`, `baskasinda`, `yeni`, `sessiz` (`arsiv` is set by the script for archived sessions; the `arsivGun` setting, default 7, sets how many days of them are listed). `tarih` is a time in milliseconds; once the session moves after it, the tag drops and the live summary takes over again. `"gizle": true` hides a session.

## Caveat

Pano reads files the desktop app writes for itself. Their format is not documented and may change in an update. If the board goes empty after an update, please open an issue.

## Licence

MIT
