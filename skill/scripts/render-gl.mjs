#!/usr/bin/env node
/**
 * 3D / WebGL 渲染通道：echarts-gl 的图不能 SSR 出 SVG，只能跑真浏览器截 Canvas。
 * 用本机 Chrome + puppeteer-core，headless 里开 SwiftShader 跑 WebGL。
 *
 * 用法：
 *   node scripts/render-gl.mjs --example gl--bar3d-dataset --out chart.png
 *   node scripts/render-gl.mjs --option opt.json --width 1200 --height 700 --register --title "三维柱"
 *   node scripts/render-gl.mjs --example gl--simple-surface --scale 2
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ITEMS = path.join(ROOT, 'library', 'items');
const IDX = JSON.parse(fs.readFileSync(path.join(ROOT, 'reference', 'examples.index.json'), 'utf8'));

const argv = process.argv.slice(2);
const has = (k) => argv.includes('--' + k);
const val = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };

const CHROME = val('chrome', process.env.CHROME_PATH ||
  'C:/Program Files/Google/Chrome/Application/chrome.exe');
const W = Number(val('width', 1200));
const H = Number(val('height', 700));
const SCALE = Number(val('scale', 2));
const CAT_CN = { '3d': '三维', geo: '地理', combo: '组合', compare: '对比', trend: '趋势', share: '占比', distribution: '分布', heat: '热力/时序', relation: '关系' };

/* ---------------- option 载入（与 render.mjs 同源策略） ---------------- */
function stripTs(src) {
  let code = transformSync(src, { loader: 'ts', target: 'es2020', format: 'cjs' }).code;
  code = code.replace(/^.*const echarts\s*=.*$/gm, '');
  code = code.replace(/require\(\s*["']echarts["']\s*\)/g, 'echarts');
  code = code.replace(/^\s*exports\.[A-Za-z0-9_$]+\s*=.*$/gm, '');
  code = code.replace(/module\.exports\s*=.*;/g, '');
  return code;
}
function evalOption(src) {
  const optFile = path.join(ROOT, 'reference', 'examples', src.rel || '');
  const code = stripTs(fs.readFileSync(optFile, 'utf8'));
  const ctx = { echarts: {}, option: null, console: { log() {}, warn() {}, error() {} }, Math, Date, JSON, parseFloat, parseInt, isNaN, Array, Object, String, Number };
  const fn = new Function('echarts', 'with (this) { ' + code + '\nreturn this.option; }');
  const out = fn.call(ctx, {});
  if (!out) throw new Error('脚本未产出 option');
  return out;
}
function loadOption() {
  if (has('example')) {
    const e = IDX.examples.find((x) => x.id === val('example'));
    if (!e) throw new Error('Error: 未找到示例');
    return { option: evalOption(e), example: e.id, title: e.titleCN };
  }
  const f = val('option');
  if (!f) throw new Error('需要 --example 或 --option');
  return { option: JSON.parse(fs.readFileSync(f, 'utf8')), example: null, title: '' };
}

/* ---------------- 渲染 ---------------- */
const vendorUri = (f) => 'file:///' + path.join(ROOT, 'web', 'vendor', f).replace(/\\/g, '/');
// echarts-gl 2.0.9 只兼容 echarts 5（在 6 上注册 surface/GL 系列会崩），3D 通道单独用 5.5.1

function toAssetUri(p) {
  if (typeof p !== 'string' || !/\.(jpe?g|png|hdr|webp|bmp)$/i.test(p)) return p;
  if (/^(https?|file|data):/i.test(p)) return p;
  const abs = path.isAbsolute(p) ? p : path.join(ROOT, p);
  return 'file:///' + abs.replace(/\\/g, '/');
}

function resolveAssets(option) {
  const KEYS = new Set(['baseTexture', 'environment', 'heightTexture', 'texture', 'normalTexture', 'specularTexture', 'displacementTexture']);
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) return o.forEach(walk);
    for (const k of Object.keys(o)) {
      if (KEYS.has(k) && typeof o[k] === 'string') o[k] = toAssetUri(o[k]);
      else if (o[k] && typeof o[k] === 'object') walk(o[k]);
    }
  };
  walk(option);
  return option;
}

function mapScripts(option) {
  const names = new Set();
  const walk = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) return o.forEach(walk);
    if (typeof o.map === 'string') names.add(o.map);
    for (const k of Object.keys(o)) if (o[k] && typeof o[k] === 'object') walk(o[k]);
  };
  walk(option);
  let out = '';
  for (const n of names) {
    const f = path.join(ROOT, 'reference', 'map', n + '.json');
    if (!fs.existsSync(f)) { console.warn(`[warn] 缺少地图数据 ${n}`); continue; }
    const geo = fs.readFileSync(f, 'utf8').replace(/</g, '\\u003c');
    out += `<script>echarts.registerMap(${JSON.stringify(n)}, ${geo});</script>`;
  }
  return out;
}

function buildHtml(option, w, h) {
  resolveAssets(option);
  const json = JSON.stringify(option).replace(/</g, '\\u003c');
  const maps = mapScripts(option);
  return `<!doctype html><html><head><meta charset="utf-8">
<style>html,body{margin:0;padding:0;background:#fff;overflow:hidden}#c{width:${w}px;height:${h}px}</style>
<script src="${vendorUri('echarts5.min.js')}"></script>
<script src="${vendorUri('echarts-gl.min.js')}"></script>
</head><body><div id="c"></div>${maps}<script>
window.__ready = false; window.__err = null;
try {
  var chart = echarts.init(document.getElementById('c'), null, { renderer: 'canvas', width: ${w}, height: ${h} });
  chart.setOption(${json}, true);
  chart.on('finished', function () { window.__ready = true; });
  setTimeout(function () { window.__ready = true; }, 6000);
} catch (e) { window.__err = String((e && e.stack) || e); window.__ready = true; }
</script></body></html>`;
}

async function shoot(html, out) {
  const tmp = path.join(os.tmpdir(), `.echarts-gl-${process.pid}-${Date.now()}.html`);
  fs.writeFileSync(tmp, html, 'utf8');
  const browser = await puppeteer.launch({
    executablePath: CHROME,
    headless: true,
    args: ['--enable-unsafe-swiftshader', '--use-angle=swiftshader', '--allow-file-access-from-files', '--no-sandbox', '--hide-scrollbars', '--disable-lcd-text'],
    defaultViewport: { width: W, height: H, deviceScaleFactor: SCALE },
  });
  try {
    const page = await browser.newPage();
    const logs = [];
    page.on('console', (m) => logs.push(m.text()));
    page.on('pageerror', (e) => logs.push('pageerror: ' + e.message));
    await page.goto('file:///' + tmp.replace(/\\/g, '/'), { waitUntil: 'load', timeout: 30000 });
    try { await page.waitForFunction('window.__ready === true', { timeout: 25000 }); } catch { }
    const err = await page.evaluate('window.__err');
    if (err) throw new Error(err);
    await new Promise((r) => setTimeout(r, 800));
    await page.screenshot({ path: out, type: 'png' });
    const blank = await page.evaluate(`(() => {
      const c = document.querySelector('#c canvas');
      if (!c) return 'no-canvas';
      const g = c.getContext('webgl') || c.getContext('webgl2');
      return g ? 'webgl-ok' : 'no-webgl';
    })()`);
    return { logs, blank };
  } finally {
    await browser.close();
    try { fs.unlinkSync(tmp); } catch { }
  }
}

/* ---------------- 入库 ---------------- */
function register(out, option, meta) {
  const id = 'g-' + new Date().toISOString().replace(/[-:T.Z]/g, '').slice(0, 14) + '-' + Math.random().toString(16).slice(2, 6);
  const dir = path.join(ITEMS, id);
  fs.mkdirSync(dir, { recursive: true });
  const png = path.join(dir, 'chart.png');
  fs.copyFileSync(out, png);
  // 落盘用相对路径：file:///C:/... 换机器就废，浏览器也不允许 http 页面加载 file:// 资源
  const portable = JSON.parse(JSON.stringify(option), (k, v) =>
    typeof v === 'string' && v.startsWith('file:///') && v.includes('/reference/')
      ? v.slice(v.indexOf('reference/'))
      : v);
  fs.writeFileSync(path.join(dir, 'option.json'), JSON.stringify(portable, null, 1));
  const series = Array.isArray(option.series) ? option.series : [option.series].filter(Boolean);
  const cat = meta.category || '3d';
  const m = {
    id, kind: 'chart', title: meta.title, subtitle: meta.subtitle || '',
    category: cat, categoryCN: CAT_CN[cat] || cat,
    subtype: series.map((s) => s.type || '').filter(Boolean).join('+') || 'gl',
    createdAt: new Date().toISOString(),
    tags: meta.tags || [], width: W, height: H, scale: SCALE, decal: false,
    seriesTypes: series.map((s) => s.type).filter(Boolean),
    seriesNames: series.map((s) => s.name).filter(Boolean),
    dataRows: 0, seriesCount: series.length,
    example: meta.example || null, gl: true,
    thumb: `items/${id}/chart.png`,
    files: { png: `items/${id}/chart.png`, svg: null, option: `items/${id}/option.json` },
  };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(m, null, 1));
  // 同步进 library/index.json（render.mjs --reindex 的逻辑，这里只做插入）
  try {
    const idxFile = path.join(ROOT, 'library', 'index.json');
    const idx = fs.existsSync(idxFile) ? JSON.parse(fs.readFileSync(idxFile, 'utf8')) : { items: [] };
    idx.items = [m, ...(idx.items || []).filter((x) => x.id !== id)];
    fs.writeFileSync(idxFile, JSON.stringify(idx, null, 1));
  } catch (e) { console.warn('索引写入失败: ' + e.message); }
  return m;
}

/* ---------------- main ---------------- */
const { option, example, title } = loadOption();
const out = val('out', path.join(os.tmpdir(), 'echarts-gl-preview.png'));
const html = buildHtml(option, W, H);
const { logs, blank } = await shoot(html, out);
const kb = (fs.statSync(out).size / 1024).toFixed(0);
console.log(`已输出 ${out} ${W}x${H} @${SCALE}x (${kb} KB) [${blank}]`);
if (logs.length) console.log('日志: ' + logs.slice(0, 4).join(' | '));
if (!has('no-register')) {   // 默认入库，可用 --no-register 关掉
  const m = register(out, option, {
    title: val('title', title || example || '三维图'),
    category: val('category', '3d'),
    tags: (val('tags', '') || '').split(',').filter(Boolean),
    example,
  });
  console.log(`已入库图表 ${m.id} [${m.category}] ${m.title} → library/items/${m.id}/`);
}
