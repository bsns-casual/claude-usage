// Dollars per million tokens, from Anthropic's price list, December 2026.
// Used only to weigh one kind of token against another. Not money owed.
// Columns: input, 5-minute cache write, 1-hour cache write, cache read, output.
const PRICES = {
  'claude-opus-5-5': [4, 5, 8, 0.20, 20],
  'claude-opus-5': [5, 6.25, 10, 0.50, 25],
  'claude-opus-4-8': [5, 6.25, 10, 0.50, 25],
  'claude-sonnet-5-5': [2, 2.50, 4, 0.10, 10],
  'claude-sonnet-5': [2, 2.50, 4, 0.20, 10],
  'claude-haiku-5-5': [0.10, 0.125, 0.20, 0.01, 0.50],
  'claude-haiku-4-5': [1, 1.25, 2, 0.10, 5],
  'claude-fable-5-2': [8, 10, 16, 0.20, 40],
  'claude-fable-5': [10, 12.50, 20, 1, 50],
};
const HAIKU_5_5_LONG = [0.50, 0.625, 1, 0.05, 2.50]; // prompts over 100,000 tokens
const NEWEST = {
  opus: 'claude-opus-5-5', sonnet: 'claude-sonnet-5-5', haiku: 'claude-haiku-5-5', fable: 'claude-fable-5-2',
};

export function priceModel(model) {
  const name = String(model).replace(/-\d{8}$/, '');
  if (Object.hasOwn(PRICES, name)) return { key: name, known: true };
  const family = Object.keys(NEWEST).find(word => name.includes(word)) ?? 'opus';
  return { key: NEWEST[family], known: false };
}

export function weigh(message) {
  const { key } = priceModel(message.model);
  const { in: input, cw5, cw1, cr, out } = message;
  const long = key === 'claude-haiku-5-5' && input + cw5 + cw1 + cr > 100000;
  const [pIn, p5, p1, pRead, pOut] = long ? HAIKU_5_5_LONG : PRICES[key];
  return (input * pIn + cw5 * p5 + cw1 * p1 + cr * pRead + out * pOut) / 1e6;
}
