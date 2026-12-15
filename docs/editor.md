# Editor

A local web page for editing `cards.json` with a form instead of by hand.

```sh
npm run admin
```

This starts a small server at `http://127.0.0.1:4400/` and opens it in your browser. Press Ctrl+C in the terminal to stop it.

| Flag | Default | Meaning |
|---|---|---|
| `--manifest <file>` | `cards.json` | The manifest to edit, relative to the working directory. A missing file starts empty. |
| `--port <n>` | `4400` | The port to listen on. |
| `--no-open` | off | Do not open a browser. |

Pass flags after `--`, for example `npm run admin -- --port 4500`.

## What you can do

- See the board: one lane per slot, with a tile for each card in that slot. A card in two slots shows in both lanes.
- Read each card's share at a glance. A tile's width is the card's share of its slot today, worked out with the same flight-date and tier rules the live script uses. Only cards in the lowest tier present get a share. Cards in a higher tier sit behind a "fallback" mark and show only when no lower-tier card can. Scheduled and expired cards get no share. A card limited to some sites or tags is marked "limited", because its share is only true on pages where it is allowed. Hover a tile for the details.
- See each card's status by color: coral for `live`, blue for `scheduled` (before `start_at`), grey for `expired` (at or after `end_at`). Sponsored cards are striped, and a badge counts a card's problems.
- Add, copy and delete cards. Delete asks for a second click.
- Edit every field in the [card reference](cards.md), in four groups: where it shows, when it runs, priority, and what it says.
- Turn slots on and off with one click, or type a new slot. Sites and tags are chips: type and press Enter or a comma, paste a list, or remove one with its × button.
- Read when a card runs in one plain sentence under the dates, in your time zone with the zone named, for example "Runs Dec 31, 2026, 4:00 PM PST to Jan 31, 2027, 4:00 PM PST - scheduled". Dates are entered in your local time and saved in UTC, so this sentence is the place to catch a wrong day or zone.
- Watch a live preview, rendered by the same code the sites use. Local `assets/` images show in it.
- See every error as you type. They come from the same checker as `npm run build`, and Save stays off until there are none.

Save writes the manifest and nothing else. To publish, commit and push it, and your host rebuilds.

## What it writes

- Only the fields you fill in. Empty fields are left out, so the build's defaults apply.
- Fields you did not touch stay exactly as they were, spaces included. Text you change is trimmed.
- Two-space JSON with a trailing newline. A card you edit is written in the field order of the card reference. Cards you do not edit keep their field order.
- The whole file in one step: it writes a temporary file and renames it, so a crash cannot leave half a file. If `cards.json` is a symlink, the link stays and its target gets the new content. The file keeps its permissions.

The server checks the manifest again before it writes, and refuses a bad one without changing the file.

If the file changed on disk after the editor loaded it (a hand edit, a `git pull`, or a second editor tab), Save is refused and nothing is written. Reload the page to load the new file; edits not yet saved are lost, so copy anything you need first.

## Safety

The editor is for your own machine. It is never built into `dist/` and never deployed.

- It listens on `127.0.0.1` only, so other machines cannot reach it.
- It refuses requests whose `Host` header is not `127.0.0.1` or `localhost` on its port. This blocks DNS rebinding, a trick that lets a web page reach local servers.
- It refuses saves that do not come from its own page, and saves that are not JSON. Bodies over 1 MB are refused, and the server stops reading them.
- It serves only its own files, the two shared browser modules, the checker, and images under `assets/`. Paths that leave `assets/` are refused, including symlinks inside `assets/` that point outside it.
- Images are served with a sandbox policy, so an SVG cannot run script on the editor's address.
- There is no login. Anyone who can run programs as you on your machine can already edit the file.
