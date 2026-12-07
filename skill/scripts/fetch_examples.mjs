#!/usr/bin/env node
/**
 * 抓取 apache/echarts-examples (gh-pages) 下 public/examples/ts 的全部示例源码，
 * 解析头部注释元数据，生成 reference/examples.index.json。
 *
 * 用法: node fetch_examples.mjs [--limit N] [--concurrency 10] [--force]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = path.join(ROOT, 'reference', 'examples');
const INDEX = path.join(ROOT, 'reference', 'examples.index.json');
const OWNER = 'apache', REPO = 'echarts-examples', REF = 'gh-pages';
const SRC_PREFIX = 'public/examples/ts/';

const argv = process.argv.slice(2);
const opt = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };
const LIMIT = Number(opt('limit', 0)) || 0;
const CONC = Number(opt('concurrency', 10));
const FORCE = argv.includes('--force');

const CATEGORY_MAP = {
  // 趋势
  line: 'trend', lines: 'trend', graph2: 'trend',
  // 对比
  bar: 'compare', pictorialBar: 'compare', boxplot: 'compare',
  // 占比
  pie: 'share', funnel: 'share', treemap: 'share', sunburst: 'share',
  // 分布
  scatter: 'distribution', effectScatter: 'distribution', histogram: 'distribution', candlestick: 'distribution',
  // 关系
  graph: 'relation', sankey: 'relation', tree: 'relation', chord: 'relation',
  // 地理
  map: 'geo', geo: 'geo', lines3D: 'geo',
  // 热力/时序
  heatmap: 'heat', calendar: 'heat', themeRiver: 'heat', gauge: 'heat',
  // 组合/其它
  dataset: 'combo', matrix: 'combo', parallel: 'combo', radar: 'combo', custom: 'combo',
  // 配置类（非图表类型）
  animation: 'config', axis: 'config', grid: 'config', legend: 'config', tooltip: 'config',
  toolbox: 'config', dataZoom: 'config', brush: 'config', graphic: 'config', rich: 'config',
  polar: 'config', slide: 'config', dark: 'config', thumbnail: 'config', 'doc-example': 'config',
  aria: 'config', visualMap: 'config', title: 'config', series: 'config', style: 'config',
};

const ZH = {
  trend: '趋势', compare: '对比', share: '占比', distribution: '分布',
  relation: '关系', geo: '地理', heat: '热力/时序', combo: '组合', config: '配置',
};

function parseMeta(src) {
  const m = src.match(/^\s*\/\*([\s\S]*?)\*\//);
  const meta = {};
  if (m) {
    for (const line of m[1].split(/\r?\n/)) {
      const kv = line.match(/^\s*([A-Za-z_][\w]*)\s*:\s*(.+?)\s*$/);
      if (kv) meta[kv[1]] = kv[2];
    }
  }
  return meta;
}

function detect(src) {
  const glTypes = /['"](bar3D|line3D|scatter3D|surface|globe|scatterGL|linesGL|graphGL|map3D|geo3D|flowGL)['"]/;
  const mapReg = /registerMap\s*\(|['"]map\s*\/|echarts\/map\/js|geoJSON/i;
  const useAsset = /asset\/|data\/asset|\.json['"]/;
  const useDom = /\b(document|window|getElementById|querySelector|new Image|createElement)\b/;
  const seriesTypes = [...src.matchAll(/type\s*:\s*['"]([a-zA-Z0-9]+)['"]/g)].map(x => x[1]);
  return {
    gl: glTypes.test(src),
    map: mapReg.test(src),
    asset: useAsset.test(src),
    dom: useDom.test(src),
    seriesTypes: [...new Set(seriesTypes)].slice(0, 8),
  };
}

async function getTree() {
  const url = `https://api.github.com/repos/${OWNER}/${REPO}/git/trees/${REF}?recursive=1`;
  for (let i = 0; i < 3; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'echarts-stats-skill', 'accept-encoding': 'gzip' } });
      if (!r.ok) throw new Error('tree http ' + r.status);
      const j = await r.json();
      if (j.truncated) console.warn('warn: tree truncated');
      return j.tree;
    } catch (e) {
      if (i === 2) throw e;
      await new Promise(r => setTimeout(r, 1500 * (i + 1)));
    }
  }
}

async function getRaw(p) {
  const url = `https://raw.githubusercontent.com/${OWNER}/${REPO}/${REF}/${p}`;
  for (let i = 0; i < 4; i++) {
    try {
      const r = await fetch(url, { headers: { 'user-agent': 'echarts-stats-skill' } });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error('http ' + r.status);
      return await r.text();
    } catch (e) {
      if (i === 3) throw e;
      await new Promise(r => setTimeout(r, 800 * (i + 1)));
    }
  }
}

async function pool(items, n, fn) {
  const out = new Array(items.length);
  let i = 0, done = 0;
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, async () => {
    while (i < items.length) {
      const k = i++;
      try { out[k] = await fn(items[k], k); } catch (e) { out[k] = { __error: String(e.message || e) }; }
      if (++done % 50 === 0) process.stdout.write(`  ${done}/${items.length}\n`);
    }
  }));
  return out;
}

const tree = await getTree();
let files = tree
  .filter(t => t.type === 'blob' && t.path.startsWith(SRC_PREFIX) && /\.(ts|js)$/.test(t.path) && !/\.d\.ts$/.test(t.path))
  .map(t => ({ path: t.path, rel: t.path.slice(SRC_PREFIX.length), sha: t.sha, size: t.size }));
files.sort((a, b) => a.rel.localeCompare(b.rel));
if (LIMIT) files = files.slice(0, LIMIT);
console.log(`发现 ${files.length} 个示例文件，开始下载…`);

fs.mkdirSync(OUT_DIR, { recursive: true });

const rows = await pool(files, CONC, async f => {
  const local = path.join(OUT_DIR, f.rel);
  let src;
  if (!FORCE && fs.existsSync(local)) {
    src = fs.readFileSync(local, 'utf8');
  } else {
    src = await getRaw(f.path);
    if (src == null) return { __error: 'missing' };
    fs.mkdirSync(path.dirname(local), { recursive: true });
    fs.writeFileSync(local, src);
  }
  if (src.startsWith('404') || src.includes('<html')) return { __error: 'not-source' };
  const meta = parseMeta(src);
  const det = detect(src);
  const official = (meta.category || '').trim() || f.rel.split('/')[0] || 'misc';
  const cat = CATEGORY_MAP[official] || (det.gl ? 'geo' : 'combo');
  return {
    id: f.rel.replace(/\.(ts|js)$/, '').replace(/\//g, '--'),
    file: 'reference/examples/' + f.rel,
    rel: f.rel,
    sha: f.sha,
    bytes: f.size,
    title: meta.title || f.rel,
    titleCN: meta.titleCN || '',
    officialCategory: official,
    category: cat,
    categoryCN: ZH[cat] || cat,
    difficulty: Number(meta.difficulty || 0),
    gl: det.gl,
    map: det.map,
    asset: det.asset,
    dom: det.dom,
    seriesTypes: det.seriesTypes,
    docExample: f.rel.startsWith('doc-example/'),
  };
});

const ok = rows.filter(r => r && !r.__error);
const bad = rows.map((r, i) => (r && r.__error ? { rel: files[i].rel, error: r.__error } : null)).filter(Boolean);

const index = {
  generatedAt: new Date().toISOString(),
  repo: `${OWNER}/${REPO}@${REF}`,
  treeSha: null,
  echarts: JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8')).dependencies.echarts,
  total: ok.length,
  byCategory: ok.reduce((a, r) => (a[r.category] = (a[r.category] || 0) + 1, a), {}),
  failed: bad,
  examples: ok,
};
fs.writeFileSync(INDEX, JSON.stringify(index, null, 1));
console.log(`\n索引写入 ${INDEX}`);
console.log('成功', ok.length, '失败', bad.length);
console.log('分类:', JSON.stringify(index.byCategory));
if (bad.length) console.log('失败样例:', bad.slice(0, 10));
