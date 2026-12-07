#!/usr/bin/env node
/**
 * echarts-stats 渲染 + 入库器
 *
 * 出图:
 *   node render.mjs --option opt.json --out chart.png
 *   node render.mjs --example bar--simple --out chart.svg
 * 出表:
 *   node render.mjs --table data.csv --out table.html
 * 入库（图表 / 表格统一）:
 *   ... --register --title "2026 Q4 各省销量占比" [--category share] [--tags 销售,季度]
 * 其它:
 *   node render.mjs --list            列出库内条目
 *   node render.mjs --reindex         扫描 library/items/* 重建 index.json
 *   node render.mjs --inspect <id>    打印某条 meta
 */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import * as echarts from 'echarts';
import { Resvg } from '@resvg/resvg-js';
import { transformSync } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIB = path.join(ROOT, 'library');
const ITEMS = path.join(LIB, 'items');
const INDEX = path.join(LIB, 'index.json');

const CAT_CN = {
  trend: '趋势', compare: '对比', share: '占比', distribution: '分布',
  relation: '关系', geo: '地理', heat: '热力/时序', combo: '组合', config: '配置', '3d': '三维',
  't-detail': '明细表', 't-summary': '汇总表', 't-cross': '交叉表', 't-rank': '排行表',
};
const TYPE2CAT = {
  line: 'trend', lines: 'trend',
  bar: 'compare', pictorialBar: 'compare', boxplot: 'compare',
  pie: 'share', funnel: 'share', treemap: 'share', sunburst: 'share',
  scatter: 'distribution', effectScatter: 'distribution', candlestick: 'distribution',
  graph: 'relation', sankey: 'relation', tree: 'relation',
  map: 'geo', geo: 'geo',
  heatmap: 'heat', calendar: 'heat', themeRiver: 'heat', gauge: 'heat',
  radar: 'combo', parallel: 'combo', matrix: 'combo', custom: 'combo',
  bar3D: '3d', scatter3D: '3d', surface: '3d', lines3D: '3d', map3D: '3d',
  scatterGL: '3d', linesGL: '3d', graphGL: '3d', flowGL: '3d', barGL: '3d',
};

/* ---------------- args ---------------- */
const argv = process.argv.slice(2);
const has = f => argv.includes('--' + f);
const arg = (f, d) => { const i = argv.indexOf('--' + f); return i >= 0 ? argv[i + 1] : d; };

/* ---------------- library ---------------- */
function loadIndex() {
  try { return JSON.parse(fs.readFileSync(INDEX, 'utf8')); } catch { return { items: [] }; }
}
function saveIndex(idx) {
  idx.items.sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
  fs.mkdirSync(LIB, { recursive: true });
  fs.writeFileSync(INDEX, JSON.stringify(idx, null, 1));
}
function reindex() {
  fs.mkdirSync(ITEMS, { recursive: true });
  const items = [];
  for (const d of fs.readdirSync(ITEMS)) {
    const mf = path.join(ITEMS, d, 'meta.json');
    if (!fs.existsSync(mf)) continue;
    try { items.push(JSON.parse(fs.readFileSync(mf, 'utf8'))); } catch { }
  }
  saveIndex({ items });
  console.log(`reindex: ${items.length} 条`);
}

/* ---------------- option 载入 ---------------- */
function stripTs(src) {
  // 官方示例为 TypeScript：用 esbuild 擦除类型注解 / 泛型 / 断言
  const js = transformSync(src, { loader: 'ts', target: 'es2020', format: 'cjs' }).code;
  return js
    .replace(/^\s*(?:const|var|let)\s+echarts\s*=[^\n]*\n/gm, '')
    .replace(/require\(["']echarts["']\)/g, 'echarts')
    .replace(/\bexports\.[\w]+\s*=[^\n]*\n?/g, '')
    .replace(/module\.exports[^\n]*\n?/g, '');
}
function evalOption(src) {
  const ctx = { echarts, console, Math, Date, JSON, Number, String, Array, Object, parseInt, parseFloat, isNaN, undefined };
  vm.createContext(ctx);
  vm.runInContext(stripTs(src), ctx, { timeout: 8000, filename: 'example.ts' });
  if (!ctx.option) throw new Error('脚本未产出 option 变量');
  return ctx.option;
}

/* 地图：geo/series 里 map 名若内置未注册则从 reference/map 注册 */
const MAP_CACHE = new Set();
function ensureMaps(option) {
  const names = new Set();
  const walk = o => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) return o.forEach(walk);
    if (typeof o.map === 'string') names.add(o.map);
    for (const k of Object.keys(o)) if (o[k] && typeof o[k] === 'object') walk(o[k]);
  };
  walk(option);
  for (const n of names) {
    if (MAP_CACHE.has(n) || echarts.getMap(n)) { MAP_CACHE.add(n); continue; }
    const f = path.join(ROOT, 'reference', 'map', n + '.json');
    if (!fs.existsSync(f)) { console.warn(`[warn] 缺少地图数据 ${n}（reference/map/${n}.json）`); continue; }
    echarts.registerMap(n, JSON.parse(fs.readFileSync(f, 'utf8')));
    MAP_CACHE.add(n);
  }
}

/* 保留函数（formatter 等），只剥 DOM 节点 */
function cloneKeepFns(v, depth = 0) {
  if (depth > 12) return undefined;
  if (v == null || typeof v !== 'object') {
    return typeof v === 'function' ? v : v;
  }
  if (Array.isArray(v)) return v.map(x => cloneKeepFns(x, depth + 1));
  const out = {};
  for (const k of Object.keys(v)) {
    const x = v[k];
    if (typeof x === 'function') { out[k] = x; continue; }
    if (x && typeof x === 'object' && (x.nodeType || x === globalThis)) continue;
    const c = cloneKeepFns(x, depth + 1);
    if (c !== undefined) out[k] = c;
  }
  return out;
}
function resolveOption() {
  if (has('example')) {
    const key = arg('example');
    const idx = JSON.parse(fs.readFileSync(path.join(ROOT, 'reference', 'examples.index.json'), 'utf8'));
    const hit = idx.examples.find(e => e.id === key || e.rel === key || e.id.startsWith(key) || e.title === key);
    if (!hit) throw new Error('未找到示例: ' + key);
    const src = fs.readFileSync(path.join(ROOT, hit.file.replace(/^reference\//, 'reference/')), 'utf8');
    return { option: evalOption(src), meta: hit };
  }
  if (has('option')) {
    const raw = fs.readFileSync(path.resolve(arg('option')), 'utf8');
    const t = raw.trim();
    if (t.startsWith('{')) return { option: JSON.parse(t), meta: null };
    return { option: evalOption(t), meta: null };
  }
  throw new Error('需要 --option 或 --example');
}

/* ---------------- 渲染 ---------------- */
function normalize(option, theme, decal) {
  const o = cloneKeepFns(option) || {};
  o.animation = false;
  if (decal) o.aria = { enabled: true, decal: { show: true }, ...(o.aria || {}) };
  if (!o.color) o.color = ['#4C6EF5', '#12B886', '#FAB005', '#F06595', '#7048E8', '#22B8CF', '#FD7E14', '#868E96'];
  if (theme !== 'dark') {
    o.backgroundColor = o.backgroundColor || '#ffffff';
    o.textStyle = { fontFamily: 'Microsoft YaHei, PingFang SC, Helvetica Neue, Arial, sans-serif', ...(o.textStyle || {}) };
  }
  return o;
}
function render(option, { width, height, theme, scale }) {
  const chart = echarts.init(null, theme === 'dark' ? 'dark' : null, {
    renderer: 'svg', ssr: true, width, height,
  });
  ensureMaps(option);
  chart.setOption(option, { notMerge: true });
  const svg = chart.renderToSVGString();
  chart.dispose();
  const png = new Resvg(svg, {
    fitTo: { mode: 'zoom', value: scale },
    background: theme === 'dark' ? '#101113' : '#ffffff',
    font: { loadSystemFonts: true, defaultFontFamily: 'Microsoft YaHei' },
  }).render().asPng();
  return { svg: Buffer.from(svg), png: Buffer.from(png) };
}

/* ---------------- 表格 ---------------- */
function parseCSV(text) {
  const rows = []; let row = [], cur = '', q = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (q) {
      if (c === '"' && text[i + 1] === '"') { cur += '"'; i++; }
      else if (c === '"') q = false;
      else cur += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cur); cur = ''; }
    else if (c === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; }
    else if (c === '\r') { }
    else cur += c;
  }
  if (cur !== '' || row.length) { row.push(cur); rows.push(row); }
  return rows.filter(r => r.length && !(r.length === 1 && r[0] === ''));
}
function loadTable(file) {
  const p = path.resolve(file);
  const raw = fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, '');
  if (/\.json$/i.test(p)) {
    const j = JSON.parse(raw);
    if (Array.isArray(j)) {
      const cols = Object.keys(j[0] || {});
      return { head: cols, rows: j.map(o => cols.map(c => o[c])) };
    }
    return { head: j.head || Object.keys(j), rows: j.rows || [] };
  }
  const rows = parseCSV(raw);
  return { head: rows[0], rows: rows.slice(1) };
}
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const isNum = v => v !== '' && v != null && !isNaN(Number(String(v).replace(/,/g, '')));

function tableHTML({ head, rows }, title, subtitle) {
  const align = head.map((_, i) => rows.slice(0, 50).filter(r => isNum(r[i])).length > rows.slice(0, 50).length * 0.6 ? 'num' : 'txt');
  const body = rows.map((r, ri) => `<tr class="${ri % 2 ? 'alt' : ''}">` +
    head.map((_, i) => `<td class="${align[i]}">${esc(r[i])}</td>`).join('') + '</tr>').join('\n');
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<style>
 *{box-sizing:border-box}
 body{margin:0;padding:28px 32px;background:#fff;font:14px/1.55 "Microsoft YaHei","PingFang SC",system-ui,sans-serif;color:#1f2933}
 h1{font-size:19px;margin:0 0 4px;font-weight:650}
 .sub{color:#8b95a1;font-size:12.5px;margin-bottom:18px}
 table{border-collapse:separate;border-spacing:0;width:100%;font-size:13px}
 thead th{position:sticky;top:0;background:#f3f5f8;color:#4b5563;font-weight:600;text-align:left;
   padding:9px 12px;border-bottom:1px solid #dde2e9;white-space:nowrap}
 tbody td{padding:8px 12px;border-bottom:1px solid #eef1f5;white-space:nowrap}
 tbody tr.alt{background:#fafbfc}
 tbody tr:hover{background:#eef4ff}
 td.num{text-align:right;font-variant-numeric:tabular-nums}
</style></head><body>
<h1>${esc(title)}</h1><div class="sub">${esc(subtitle || '')} · ${rows.length} 行 × ${head.length} 列</div>
<table><thead><tr>${head.map(h => `<th>${esc(h)}</th>`).join('')}</tr></thead>
<tbody>${body}</tbody></table></body></html>`;
}

/* ---------------- 入库 ---------------- */
function slug(t) {
  return (t || 'report').toLowerCase().replace(/[^\w\u4e00-\u9fa5]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'report';
}
function newId(prefix) {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${prefix}-${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}-${crypto.randomBytes(2).toString('hex')}`;
}

/* ---------------- main ---------------- */
const mode = has('list') ? 'list' : has('reindex') ? 'reindex' : has('inspect') ? 'inspect'
  : has('table') ? 'table' : 'chart';

if (mode === 'list') {
  const idx = loadIndex();
  console.log(`${idx.items.length} 条`);
  for (const it of idx.items.slice(0, 50)) console.log(`${it.id}  [${it.kind}/${it.category}] ${it.title}`);
  process.exit(0);
}
if (mode === 'reindex') { reindex(); process.exit(0); }
if (mode === 'inspect') {
  const id = arg('inspect');
  const f = path.join(ITEMS, id, 'meta.json');
  console.log(fs.readFileSync(f, 'utf8'));
  process.exit(0);
}

const width = Number(arg('width', 1200));
const height = Number(arg('height', 600));
const scale = Number(arg('scale', 2));
const theme = arg('theme', 'light');
const title = arg('title', '');
const subtitle = arg('subtitle', '');
const tags = (arg('tags', '') || '').split(/[,，]/).filter(Boolean);
// 默认入库：用户约定「画出来的图/表一律进报表库」，只有显式 --no-register 才落到外部文件
const register = !has('no-register');
const outArg = arg('out', '');
const nowIso = new Date().toISOString();

if (mode === 'table') {
  const t = loadTable(arg('table'));
  const cat = arg('category', 't-detail');
  const html = tableHTML(t, title || path.basename(arg('table')), subtitle);
  if (outArg) {
    fs.writeFileSync(path.resolve(outArg), html);
    console.log('表格副本已写入', outArg, `${t.rows.length} 行`);
    if (!register) process.exit(0);
  }
  const id = newId('t');
  const dir = path.join(ITEMS, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'table.html'), html);
  // 同步导出一份 CSV 规范副本
  const csv = [t.head, ...t.rows].map(r => r.map(c => /[",\n]/.test(String(c)) ? `"${String(c).replace(/"/g, '""')}"` : String(c)).join(',')).join('\n');
  fs.writeFileSync(path.join(dir, 'data.csv'), '\ufeff' + csv, 'utf8');
  const meta = {
    id, kind: 'table', title: title || path.basename(arg('table')),
    subtitle, category: cat, categoryCN: CAT_CN[cat] || cat, subtype: cat,
    createdAt: nowIso, tags, rows: t.rows.length, cols: t.head.length,
    columns: t.head, thumb: '',
  preview: { columns: t.head.slice(0, 4), rows: t.rows.slice(0, 3).map(r => r.map(v => String(v ?? '').slice(0, 12))) },
  files: { table: `items/${id}/table.html`, csv: `items/${id}/data.csv` },
  };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
  const idx = loadIndex();
  idx.items = idx.items.filter(x => x.id !== id).concat(meta);
  saveIndex(idx);
  console.log(`已入库表格 ${id} → library/items/${id}/table.html`);
  process.exit(0);
}

// ---- chart ----
const { option: rawOpt, meta: exMeta } = resolveOption();
const opt = normalize(rawOpt, theme);
const series = [].concat(opt.series || []);
const types = [...new Set(series.map(s => s && s.type).filter(Boolean))];
let cat = arg('category', '');
if (!cat) cat = TYPE2CAT[types[0]] || (exMeta && exMeta.category) || 'combo';

if (has('decal')) opt.aria = { enabled: true, decal: { show: true }, ...(opt.aria || {}) };
const { svg, png } = render(opt, { width, height, theme, scale });

if (outArg) {
  fs.writeFileSync(path.resolve(outArg), /\.svg$/i.test(outArg) ? svg : png);
  console.log('副本已写入', outArg, `${width}x${height}${/\.png$/i.test(outArg) ? ` @${scale}x` : ''}`);
}
if (!register) {
  if (!outArg) {
    const out = 'chart.png';
    fs.writeFileSync(path.resolve(out), png);
    console.log('已输出', out, `${width}x${height} @${scale}x`);
  }
  process.exit(0);
}

const id = newId('c');
const dir = path.join(ITEMS, id);
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, 'chart.svg'), svg);
fs.writeFileSync(path.join(dir, 'chart.png'), png);
fs.writeFileSync(path.join(dir, 'option.json'), JSON.stringify(opt, null, 1));
const dataRows = series.reduce((a, s) => Math.max(a, Array.isArray(s.data) ? s.data.length : 0), 0);
const seriesNames = series.map(s => s.name).filter(Boolean);
const meta = {
  id, kind: 'chart',
  title: title || (exMeta && (exMeta.titleCN || exMeta.title)) || '未命名图表',
  subtitle: subtitle || (exMeta ? `示例 ${exMeta.id}` : ''),
  category: cat, categoryCN: CAT_CN[cat] || cat, subtype: types.join('+') || 'custom',
  createdAt: nowIso, tags, width, height, scale,
  decal: has('decal'),
  seriesTypes: types, seriesNames, dataRows, seriesCount: series.length,
  example: exMeta ? exMeta.id : null,
  thumb: `items/${id}/chart.png`,
  files: { png: `items/${id}/chart.png`, svg: `items/${id}/chart.svg`, option: `items/${id}/option.json` },
};
fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 1));
const idx = loadIndex();
idx.items = idx.items.filter(x => x.id !== id).concat(meta);
saveIndex(idx);
console.log(`已入库图表 ${id} [${cat}] ${meta.title} → library/items/${id}/`);
