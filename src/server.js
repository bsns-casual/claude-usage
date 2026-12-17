import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildData, buildShare, buildStatus } from './data.js';
import { saveGroups } from './groups.js';
import { removeFriend, saveFriend } from './share.js';

const WEB_DIR = fileURLToPath(new URL('../web/', import.meta.url));
const MAX_BODY = 1024 * 1024;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
};
export const HEADERS = {
  'Content-Security-Policy': "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'",
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cross-Origin-Resource-Policy': 'same-origin',
  'Cache-Control': 'no-store',
};

export class Refusal extends Error {
  constructor(code, message) { super(message); this.code = code; }
}

export function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    request.on('data', chunk => {
      size += chunk.length;
      if (size <= MAX_BODY) chunks.push(chunk);
      else reject(new Refusal(413, 'Too large'));
    });
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    request.on('error', reject);
  });
}

export function parse(body) {
  try { return JSON.parse(body); } catch { throw new Refusal(400, 'Not valid'); }
}

function accepted(answer) {
  if (!answer.ok) throw new Refusal(400, answer.error);
  return answer;
}

// Only known file types, only from the web folder.
export async function readPage(webDir, path) {
  let name;
  try { name = decodeURIComponent(path); } catch { throw new Refusal(404, 'Not found'); }
  if (name === '/') name = '/index.html';
  const file = normalize(join(webDir, name));
  const type = TYPES[extname(file)];
  const inside = file.startsWith(normalize(webDir + sep));
  if (!type || !inside || name.includes('\0')) throw new Refusal(404, 'Not found');
  try {
    return { type, body: await readFile(file) };
  } catch {
    throw new Refusal(404, 'Not found');
  }
}

// `importer` is from makeImporter. `getTrouble` says whether readings can't be saved or logs can't be copied.
export function createServer({ dataDir, getAccount, importer, getTrouble = () => ({}), webDir = WEB_DIR }) {
  const routes = {
    'GET /api/status': () => buildStatus({ dataDir, account: getAccount(), trouble: getTrouble() }),
    'GET /api/data': () => buildData({ dataDir, account: getAccount(), importing: importer.busy, trouble: getTrouble() }),
    'POST /api/import-logs': () => importer.run(),
    'PUT /api/groups': async body => accepted(await saveGroups(dataDir, parse(body))),
    'GET /api/export': async () => {
      const share = await buildShare({ dataDir, account: getAccount() });
      if (!share) throw new Refusal(409, 'Plan not known yet');
      return share;
    },
    'PUT /api/friend': async body => accepted(await saveFriend(dataDir, parse(body))),
    'DELETE /api/friend': async () => {
      await removeFriend(dataDir);
      return { ok: true };
    },
  };

  async function answer(request) {
    const { port } = server.address();
    const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
    if (!hosts.includes(request.headers.host)) throw new Refusal(403, 'Refused');
    const path = request.url.split('?')[0];
    const reads = request.method === 'GET';
    let body;
    if (!reads) {
      if (!hosts.some(host => request.headers.origin === `http://${host}`)) throw new Refusal(403, 'Refused');
      body = await readBody(request);
    }
    const route = routes[`${request.method} ${path}`];
    if (route) return { type: 'application/json; charset=utf-8', body: JSON.stringify(await route(body)) };
    if (!reads || path.startsWith('/api/')) throw new Refusal(404, 'Not found');
    return readPage(webDir, path);
  }

  const server = http.createServer(async (request, response) => {
    let code = 200;
    let result;
    try {
      result = await answer(request);
    } catch (error) {
      if (!(error instanceof Refusal)) console.error('Request failed:', error.code ?? error.message); // a message can hold a path
      code = error instanceof Refusal ? error.code : 500;
      const message = error instanceof Refusal ? error.message : 'Failed';
      result = { type: 'application/json; charset=utf-8', body: JSON.stringify({ error: message }) };
      request.resume();
    }
    response.writeHead(code, { ...HEADERS, 'Content-Type': result.type });
    response.end(result.body);
  });
  return server;
}
