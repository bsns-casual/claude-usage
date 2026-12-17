const OPEN = '\x1b[?1049h\x1b[?25l'; // a separate screen, so what was there comes back afterwards
const CLOSE = '\x1b[?25h\x1b[?1049l';
const QUIT = new Set(['q', 'Q', '\x03', '\x1b']); // q, Ctrl-C, Escape

// 'full' for 16 million colors, '256' for older terminals, false for none.
export function colorFor(env, { isTTY }) {
  if (!isTTY || env.NO_COLOR || env.TERM === 'dumb') return false;
  return /^(truecolor|24bit)$/.test(env.COLORTERM ?? '') ? 'full' : '256';
}

// Fills the terminal window and keeps it up to date until someone quits.
// `load()` gets fresh data. `draw(data, { width, height })` turns it into text.
export async function watch({ load, draw, input, output, every = 60 * 1000 }) {
  let data = await load(); // before taking over the screen, so a failure reads like any other
  let problem = null;

  const paint = () => {
    const size = { width: output.columns, height: output.rows - 1 }; // the last row is for the hint
    const lines = [...draw(data, size).split('\n'), problem ?? '\x1b[2mq to quit\x1b[22m']; // 2 is faint
    output.write(`\x1b[H${lines.map(line => `${line}\x1b[K`).join('\r\n')}\x1b[J`);
  };
  const update = async () => {
    try {
      data = await load();
      problem = null;
    } catch (error) {
      [problem] = error.message.split('\n');
    }
  };

  output.write(OPEN);
  input.setRawMode(true);
  input.resume();
  paint();
  let open = true;
  await new Promise(finish => {
    const timer = setInterval(async () => {
      await update();
      if (open) paint();
    }, every);
    const onKey = key => { if (QUIT.has(key.toString())) close(); };
    const close = () => {
      open = false;
      clearInterval(timer);
      input.off('data', onKey);
      output.off('resize', paint);
      for (const signal of ['SIGTERM', 'SIGHUP']) process.off(signal, close);
      finish();
    };
    input.on('data', onKey);
    output.on('resize', paint);
    for (const signal of ['SIGTERM', 'SIGHUP']) process.once(signal, close);
  });
  input.setRawMode(false);
  input.pause();
  output.write(CLOSE);
}
