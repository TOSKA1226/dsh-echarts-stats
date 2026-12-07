#!/usr/bin/env node
/**
 * 本地报表库服务：左侧栏分类 + 卡片列表 + 详情页
 *   node server.mjs [--port 7788] [--host 127.0.0.1]
 * 打开 http://127.0.0.1:7788
 */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const WEB = path.join(ROOT, 'web');
const LIB = path.join(ROOT, 'library');

const argv = process.argv.slice(2);
const arg = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const PORT = Number(arg('port', 7788));
const HOST = arg('host', '127.0.0.1');


/* 索引自愈：磁盘上已删除的条目从 index.json 里摘掉，避免前端出现点不开的幽灵卡片 */
function setupIndex() {
  const idxPath = path.join(LIB, 'index.json');
  let idx = { items: [] };
  try { idx = JSON.parse(fs.readFileSync(idxPath, 'utf8')); } catch (e) { return idx; }
  if (!Array.isArray(idx.items)) idx.items = [];
  const alive = idx.items.filter((it) => {
    try { return fs.existsSync(path.join(LIB, 'items', it.id, 'meta.json')); } catch (e) { return false; }
  });
  if (alive.length !== idx.items.length) {
    idx.items = alive;
    try { fs.writeFileSync(idxPath, JSON.stringify(idx, null, 1)); } catch (e) { /* 只读时忽略 */ }
  }
  return idx;
}

const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.json': 'application/json; charset=utf-8',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml',
  '.csv': 'text/csv; charset=utf-8', '.woff2': 'font/woff2', '.ico': 'image/x-icon',
};

function send(res, code, body, type) {
  res.writeHead(code, { 'content-type': type || 'text/plain; charset=utf-8', 'cache-control': 'no-store' });
  res.end(body);
}
function safeJoin(base, rel) {
  const p = path.resolve(base, '.' + path.posix.normalize('/' + rel));
  return p.startsWith(base) ? p : null;
}

const server = http.createServer((req, res) => {
  const url = new URL(req.url, 'http://x');
  let p = decodeURIComponent(url.pathname);

  if (p === '/api/index') {
    try { return send(res, 200, JSON.stringify(setupIndex()), MIME['.json']); }
    catch { return send(res, 200, '{"items":[]}', MIME['.json']); }
  }
  if (p.startsWith('/api/item/')) {
    const id = p.slice('/api/item/'.length);
    const f = safeJoin(path.join(LIB, 'items'), id + '/meta.json');
    if (!f || !fs.existsSync(f)) return send(res, 404, '{"error":"not found"}', MIME['.json']);
    return send(res, 200, fs.readFileSync(f), MIME['.json']);
  }
  if (p.startsWith('/api/reindex')) {
    return send(res, 200, '{"ok":true}', MIME['.json']);
  }

  if (p.startsWith('/reference/')) {
    const f = safeJoin(path.join(ROOT, 'reference'), p.slice('/reference/'.length));
    if (!f || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 404, 'not found');
    return send(res, 200, fs.readFileSync(f), MIME[path.extname(f).toLowerCase()] || 'application/octet-stream');
  }

  if (p.startsWith('/library/')) {
    const f = safeJoin(LIB, p.slice('/library/'.length));
    if (!f || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 404, 'not found');
    return send(res, 200, fs.readFileSync(f), MIME[path.extname(f).toLowerCase()] || 'application/octet-stream');
  }

  if (p === '/') p = '/index.html';
  const f = safeJoin(WEB, p);
  if (!f || !fs.existsSync(f) || fs.statSync(f).isDirectory()) return send(res, 404, 'not found');
  return send(res, 200, fs.readFileSync(f), MIME[path.extname(f).toLowerCase()] || 'application/octet-stream');
});

server.listen(PORT, HOST, () => {
  console.log(`报表库: http://${HOST}:${PORT}   库目录: ${LIB}`);
});

// Parent-hosted mode: the owning process (dsh) holds our stdin open.
// EOF means it died or asked us to stop, so we never leak an orphan server.
if (argv.includes('--watch-stdin')) {
  process.stdin.resume();
  const bye = () => { try { server.close(); } catch {} process.exit(0); };
  process.stdin.on('end', bye);
  process.stdin.on('close', bye);
  process.stdin.on('error', bye);
  process.on('SIGTERM', bye);
  process.on('SIGINT', bye);
}
