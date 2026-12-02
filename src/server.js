/**
 * Avelin dashboard server — zero dependencies.
 * Serves public/ and the latest agent report at /api/latest.
 * Run the agent first (npm run agent) so data/latest.json exists.
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadDotEnv } from './agent.js';

loadDotEnv();
const ROOT = path.dirname(fileURLToPath(import.meta.url)) + '/..';
const PUBLIC = path.join(ROOT, 'public');
const LATEST = path.join(ROOT, 'data', 'latest.json');
const PORT = +(process.env.PORT || 4173);

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json', '.png': 'image/png', '.svg': 'image/svg+xml' };

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname === '/api/latest') {
    if (!fs.existsSync(LATEST)) {
      res.writeHead(200, { 'content-type': 'application/json' });
      return res.end(JSON.stringify({ empty: true, message: 'No report yet — run `npm run agent` first.' }));
    }
    res.writeHead(200, { 'content-type': 'application/json' });
    return res.end(fs.readFileSync(LATEST));
  }
  const rel = url.pathname === '/' ? 'index.html' : url.pathname.slice(1);
  const file = path.join(PUBLIC, rel);
  if (!file.startsWith(PUBLIC) || !fs.existsSync(file)) {
    res.writeHead(404, { 'content-type': 'text/plain' });
    return res.end('not found');
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] ?? 'application/octet-stream' });
  res.end(fs.readFileSync(file));
});

server.listen(PORT, () => console.log(`[avelin] dashboard at http://localhost:${PORT} — Data by CoinGecko API`));
