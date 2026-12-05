#!/usr/bin/env node
/**
 * Zero-dependency static file server for local development.
 *
 * Usage: node scripts/serve.mjs   (or: npm start)
 * Env:   PORT (default 8080), HOST (default 127.0.0.1; use 0.0.0.0 to test on a phone on your LAN)
 */
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const PORT = Number(process.env.PORT) || 8080;
const HOST = process.env.HOST || '127.0.0.1';

const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.md': 'text/markdown; charset=utf-8',
};

function send(res, status, body) {
  res.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(body);
}

const server = createServer(async (req, res) => {
  try {
    const { pathname } = new URL(req.url || '/', 'http://localhost');
    const decoded = decodeURIComponent(pathname);

    let file = resolve(ROOT, `.${decoded}`);
    if (file !== ROOT && !file.startsWith(ROOT + sep)) return send(res, 403, 'Forbidden');

    // Never serve dotfiles or dot-folders (.git, .claude, .env). Checked on the
    // resolved path so encoded separators (e.g. %5c on Windows) cannot bypass it.
    if (relative(ROOT, file).split(/[\\/]/).some((part) => part.startsWith('.'))) {
      return send(res, 403, 'Forbidden');
    }

    let info = await stat(file).catch(() => null);
    if (info && info.isDirectory()) {
      file = join(file, 'index.html');
      info = await stat(file).catch(() => null);
    }
    if (!info || !info.isFile()) return send(res, 404, 'Not found');

    const body = await readFile(file);
    res.writeHead(200, {
      'Content-Type': TYPES[extname(file).toLowerCase()] || 'application/octet-stream',
      'Cache-Control': 'no-store',
    });
    res.end(body);
  } catch {
    send(res, 500, 'Server error');
  }
});

server.listen(PORT, HOST, () => {
  const shown = HOST === '0.0.0.0' ? 'localhost' : HOST;
  console.log(`Serving ${ROOT}\n  http://${shown}:${PORT}/\n  http://${shown}:${PORT}/?portal=mock&debug`);
});
