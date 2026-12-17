# Claude Usage

A page on your own Mac that shows how full each 5-hour Claude cycle got, day by day.

A small background program asks Claude Code for your real percentage every 10 minutes and writes it
down. It uses no tokens. It keeps going when the browser and the Claude app are closed.

Not made by or connected to Anthropic.

## What you need

- A Mac with [Homebrew](https://brew.sh)
- [Claude Code](https://claude.com/claude-code), installed for the command line
- A Claude Pro, Max or Ultra plan

## Set up

In Terminal:

1. Install it.

   ```bash
   brew install bsns-casual/tap/claude-usage
   ```

2. Sign in to Claude Code. This opens your browser.

   ```bash
   claude auth login
   ```

3. Start it. From now on it also starts by itself when you log in.

   ```bash
   claude-usage start
   ```

4. Open <http://localhost:4141> and bookmark it.

Homebrew asks you to trust the formula, and then to confirm the install. Answer `y` to both.

macOS may say that a background item was added. It's called **Claude Usage**, and it's listed in
System Settings > General > Login Items & Extensions.

Your biggest projects start with a color each, and everything else is gray. To change that, use **Projects** on the page.

## Reading the page

- **Cycles:** one column per day, with each 5-hour cycle stacked from the bottom. The glow shows roughly how full it got
  and what on. ✕ means you hit the limit.
- **Point at a cycle** and its day sharpens into blocks, one for each project, sized by its part of the limit. The numbers
  appear beside the names under the chart. **Click it** to zoom in.
- **Hours:** the same cycles by time of day. Each block is 15 minutes.
- **Weeks:** how full each weekly limit got.
- **Compare with:** once you add someone's file, this switch on Cycles slides them in beside you. You're on the left
  in your own colors, they're on the right in lime.

A day runs from 6am to 6am, so a late night stays with the day it began.

**Recorded** percentages come from Claude. **Estimated** ones are worked out from Claude Code's logs,
for cycles before recording began or while the Mac was off. Chat on claude.ai isn't in those logs, so
an estimate can be well off. After five good recorded cycles, the estimates correct themselves.

On a day with recordings, a faded cycle is an estimate: recording missed it.

The top right says when the last reading was taken. If it turns red, it says what went wrong.

## In the terminal

```bash
claude-usage show
```

This prints the current cycle, the week and the last seven days. `claude-usage watch` shows the same, stays
open and keeps itself up to date. Press `q` to close it.

## Sharing

**Share yours** shows you the whole file before saving it. It holds your plan, the date recording began, and
the percentage of each cycle per day. It has no names, projects, times, token counts or file paths.
Nothing is uploaded. You send the file yourself.

**Add comparison** takes the same kind of file from someone else. Only you can see it.

## Your data

Everything is in `~/Library/Application Support/Usage/`. It holds percentages, times, token counts and
project folder names. It never holds prompts, replies, file paths or sign-in details.

## Update it

```bash
brew upgrade claude-usage
```

It switches to the new version by itself within a couple of minutes.

## Stop it

```bash
claude-usage stop
```

This keeps your data.

## Remove it

1. Stop it and delete everything it saved. It asks first, because your history can't be recovered.

   ```bash
   claude-usage uninstall
   ```

2. Remove the program.

   ```bash
   brew uninstall claude-usage
   ```

Nothing else is left on your Mac. Claude Code and its own logs aren't touched.

## If something is off

- **"Signed out"?** Run `claude auth login` again.
- **The page doesn't open?** Run `claude-usage start` again. Details are in `usage.log`, in the data folder.

## For developers

Plain Node, with no packages and no build step. `npm test` runs the tests. To run it from a copy of the
code, use `node bin/usage.js start`.

`claude-usage idle-check` looks for three readings in a row with nothing used, to confirm that taking a
reading doesn't start a cycle.

Licensed under GPL-3.0-or-later.
