# Claude Usage — notes for Claude

Records how full each 5-hour Claude cycle gets and shows it on a page at localhost:4141 and in the terminal.
Released through Homebrew: `brew install bsns-casual/tap/claude-usage`. The product plan, the design and why things
are the way they are: `../brain/projects/claude-usage/`.

## Easy to break

- **This repository is public.** No real project names, people, paths or usage numbers in code, tests or commits.
  `test/private-names.test.js` fails if a file names one of your own projects. Tests use made-up ones (garden, notes).
- **The shared file is percentages only:** the plan, when recording began, and each cycle's percentage per day.
  No project names, times or token counts (`src/share.js`).
- **A reading costs nothing and doesn't start a cycle.** It runs `claude -p "/usage"` and saves no session.
  Checked on 2026-12-17 with `claude-usage idle-check`.
- **Temporary limit offers are a dated list in `web/promos.js`.** Claude Code's report doesn't mention them. When a new
  one is announced, add its dates there, or its cycles will skew the estimates.
- **After an early reset, a cycle or week holds everything used, and can pass 100%.** `since` is only what came after
  the reset, which is what Claude itself shows (`splitAtResets` in `src/readings.js`).
- **No packages, no build step.** Node 22 or later, plain HTML, CSS and JavaScript.
- **Group colors can be retired, never removed.** Saved groups with a color that isn't accepted make the app drop
  every group and start over. Retired colors stay in `RETIRED_COLORS` in `web/colors.js`.
- **Every adjustable style is a token in `web/tokens.css`,** and the control panel offers each one. Its test fails
  if one is missing.
- Write anything Rob reads in plain words. He's a designer and doesn't read code.

## Working on it

- `npm test` runs everything.
- The control panel: `node tools/tune/server.js`, then localhost:4142. It shows this folder's page with the running
  app's data, and saves styles to `web/tokens.css`. Kept versions are in `tools/tune/versions.json`, never committed.
- To record with this folder's code instead of Homebrew's: `claude-usage stop`, then `node bin/usage.js start`.
  `claude-usage start` switches back.

## Releasing

1. `npm test`. Raise `version` in `package.json`. Commit and push to `main`.
2. `git archive --prefix=claude-usage-X.Y.Z/ HEAD | gzip -n > claude-usage-X.Y.Z.tar.gz`. It leaves out what
   `.gitattributes` marks. `gh release create vX.Y.Z` with that file attached. Notes: a short list in plain words,
   and a link to the changes, `https://github.com/bsns-casual/claude-usage/compare/vA.B.C...vX.Y.Z`.
3. In `bsns-casual/homebrew-tap`, set `url` and `sha256` in `Formula/claude-usage.rb`. The digest is on the release:
   `gh release view vX.Y.Z --repo bsns-casual/claude-usage --json assets`.
4. `brew upgrade claude-usage`. The running app restarts into the new version by itself. Check the page.

| Version | Date | |
|---|---|---|
| 1.0.0 | 2026-12-17 | First release |
| 1.1.0 | 2026-12-17 | `show` and `watch` in the terminal |
| 1.2.0 | 2026-12-17 | Soft cycles that sharpen on hover, legend numbers, zoom, twelve colors, automatic groups. Not checked in Safari |
| 1.3.0 | 2026-12-21 | Marks days with 2x limits and keeps them out of estimates, and recognizes an early reset. Reset tried with made-up readings only |
| 1.3.1 | 2026-12-21 | The page opens on 7 days |

## Shared context

@../brain/status/mike.md
@../brain/status/rob.md
