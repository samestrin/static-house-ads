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

- See every card with its status: `live`, `scheduled` (before `start_at`) or `expired` (at or after `end_at`).
- Add, copy and delete cards. Delete asks for a second click.
- Edit every field in the [card reference](cards.md). Dates are entered in your local time and saved in UTC.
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
