import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { saveJson, saveText } from '../../src/files.js';
import { HEADERS, parse, readBody, readPage, Refusal } from '../../src/server.js';
import { isValid, TOKENS } from './tokens.js';

const here = new URL('.', import.meta.url).pathname;
const PANEL_FILES = new Set(['/panel.js', '/panel.css', '/tokens.js']);
const LINE = /^(\s*--([a-z-]+): )([^;]+)(;.*)$/gm;
const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);

export function readTokens(css) {
  return new Map([...css.matchAll(LINE)].map(([, , name, value]) => [name, value]));
}

// Puts new values into tokens.css and leaves everything else in it as it was.
export function writeTokens(css, values) {
  return css.replace(LINE, (line, before, name, value, rest) => (Object.hasOwn(values, name) ? before + values[name] + rest : line));
}

function checkValues(values) {
  if (!isObject(values)) throw new Refusal(400, 'Not valid');
  for (const [name, value] of Object.entries(values)) {
    const token = TOKENS.find(one => one.name === name);
    if (!token || !isValid(token, value)) throw new Refusal(400, `Not valid: ${name}`);
  }
  return values;
}

// Versions can be older than the settings. Whatever the panel no longer offers is left out.
function knownValues(values) {
  if (!isObject(values)) return {};
  return Object.fromEntries(Object.entries(values).filter(([name, value]) => {
    const token = TOKENS.find(one => one.name === name);
    return token && isValid(token, value);
  }));
}

function checkVersions(list) {
  if (!Array.isArray(list) || list.length > 50) throw new Refusal(400, 'Not valid');
  return list.map(one => {
    const name = typeof one?.name === 'string' ? one.name.trim() : '';
    if (!name || name.length > 40) throw new Refusal(400, 'Names need 1 to 40 characters');
    return { name, values: checkValues(one.values) };
  });
}

// The real page, with the control panel added, showing the running program's data. Only this can
// write tokens.css, and it isn't part of what gets published.
export function createTuner({ webDir, versionsFile, programPort }) {
  const tokensFile = join(webDir, 'tokens.css');
  const json = value => ({ type: 'application/json; charset=utf-8', body: JSON.stringify(value) });

  // Data comes from the program that's already running, and changes to groups go back to it.
  function pass(request, body) {
    const host = `localhost:${programPort}`;
    const writes = request.method !== 'GET';
    return new Promise((resolve, reject) => {
      const ask = http.request({
        host: '127.0.0.1', port: programPort, method: request.method, path: request.url,
        headers: { Host: host, ...(writes && { Origin: `http://${host}`, 'Content-Length': Buffer.byteLength(body) }) },
      }, response => {
        const chunks = [];
        response.on('data', chunk => chunks.push(chunk));
        response.on('end', () => resolve({ code: response.statusCode, type: response.headers['content-type'], body: Buffer.concat(chunks) }));
      });
      ask.on('error', () => reject(new Refusal(502, 'Claude Usage is not running. Start it with claude-usage start')));
      ask.end(writes ? body : undefined);
    });
  }

  const routes = {
    'GET /tune/state': async () => {
      let versions = [];
      try {
        const kept = JSON.parse(await readFile(versionsFile, 'utf8'));
        versions = checkVersions(kept.map(({ name, values }) => ({ name, values: knownValues(values) })));
      } catch { /* none saved yet */ }
      return json({ values: Object.fromEntries(readTokens(await readFile(tokensFile, 'utf8'))), versions });
    },
    'PUT /tune/save': async body => {
      const values = checkValues(parse(body));
      await saveText(tokensFile, writeTokens(await readFile(tokensFile, 'utf8'), values));
      return json({ ok: true });
    },
    'PUT /tune/versions': async body => {
      await saveJson(versionsFile, checkVersions(parse(body)));
      return json({ ok: true });
    },
  };

  async function answer(request) {
    const { port } = server.address();
    const hosts = [`localhost:${port}`, `127.0.0.1:${port}`];
    if (!hosts.includes(request.headers.host)) throw new Refusal(403, 'Refused');
    let body = '';
    if (request.method !== 'GET') {
      if (!hosts.some(host => request.headers.origin === `http://${host}`)) throw new Refusal(403, 'Refused');
      body = await readBody(request);
    }
    const path = request.url.split('?')[0];
    const route = routes[`${request.method} ${path}`];
    if (route) return route(body);
    if (path.startsWith('/api/')) return pass(request, body);
    if (request.method !== 'GET') throw new Refusal(404, 'Not found');
    if (path.startsWith('/tune/')) {
      const name = path.slice('/tune'.length);
      if (!PANEL_FILES.has(name)) throw new Refusal(404, 'Not found');
      return readPage(here, name);
    }
    const page = await readPage(webDir, path);
    if (path !== '/') return page;
    return { ...page, body: page.body.toString().replace('</head>', '  <script type="module" src="/tune/panel.js"></script>\n</head>') };
  }

  const server = http.createServer(async (request, response) => {
    let result;
    try {
      result = await answer(request);
    } catch (error) {
      const known = error instanceof Refusal;
      if (!known) console.error(error);
      result = { ...json({ error: known ? error.message : 'Failed' }), code: known ? error.code : 500 };
      request.resume();
    }
    response.writeHead(result.code ?? 200, { ...HEADERS, 'Content-Type': result.type });
    response.end(result.body);
  });
  return server;
}

if (process.argv[1] === new URL(import.meta.url).pathname) {
  const root = new URL('../../', import.meta.url).pathname;
  readFileSync(join(root, 'web', 'tokens.css')); // say so now if this isn't the project folder
  const port = Number(process.env.TUNE_PORT) || 4142;
  const server = createTuner({ webDir: join(root, 'web'), versionsFile: join(root, 'tools', 'tune', 'versions.json'), programPort: Number(process.env.USAGE_PORT) || 4141 });
  server.on('error', error => {
    console.error(error.code === 'EADDRINUSE' ? `Already open at http://localhost:${port}` : error.message);
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', () => console.log(`Open http://localhost:${port}\nPress Ctrl-C here to close it.`));
}
