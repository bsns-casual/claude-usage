# Control panel

Adjust how Claude Usage looks, on the real page with your own data.

```bash
node ~/Developer/Usage/tools/tune/server.js
```

Then open <http://localhost:4142>. Claude Usage has to be running, since the data comes from it.

- **Save as default** writes your choices to `web/tokens.css`. They reach the installed app with the next release.
- **Keep** stores a named version in `versions.json`, here in this folder.
- Unsaved changes stay in the browser until you save or reset them.

It's only for this project folder. The public copy leaves out `tools/`.

To add a setting: name it in `web/tokens.css`, use it in `web/style.css`, and list it in `tokens.js`. A test
fails if any of the three is missing.
