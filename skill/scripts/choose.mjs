#!/usr/bin/env node
/**
 * 报表选型引擎（chart chooser）
 * 输入数据（CSV/JSON/手写画像）→ 推断数据形状 → 打分推荐图族 + 给出可直接执行的命令
 * 含 3D 判定：什么时候该上三维、什么时候三维纯属添乱
 *
 * 用法：
 *   node scripts/choose.mjs --csv data.csv --title "月度营收"
 *   node scripts/choose.mjs --json data.json
 *   node scripts/choose.mjs --describe '{"rows":120,"time":1,"measures":3,"categories":0}'
 *   node scripts/choose.mjs --csv data.csv --json          # 机器可读
 *   node scripts/choose.mjs --csv data.csv --want flow     # 指定倾向，看该族需要什么数据
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const IDX = JSON.parse(fs.readFileSync(path.join(ROOT, 'reference', 'examples.index.json'), 'utf8'));
const EX = IDX.examples;

const argv = process.argv.slice(2);
const has = (k) => argv.includes('--' + k);
const val = (k, d) => { const i = argv.indexOf('--' + k); return i >= 0 ? argv[i + 1] : d; };

/* ----------------------------- 读入 ----------------------------- */
function parseCSV(txt) {
  txt = txt.replace(/^\uFEFF/, '');
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < txt.length; i++) {
    const c = txt[i];
    if (q) {
      if (c === '"') { if (txt[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += c;
    } else if (c === '"') q = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n') { row.push(cell); rows.push(row); row = []; cell = ''; }
    else if (c !== '\r') cell += c;
  }
  if (cell !== '' || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v !== ''));
}

function loadTable() {
  const csv = val('csv');
  const json = val('json');
  if (csv) {
    const rows = parseCSV(fs.readFileSync(csv, 'utf8'));
    const head = rows.shift().map((h) => h.trim());
    return { cols: head, rows: rows.map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? '').trim()]))), source: csv };
  }
  if (json) {
    let d = JSON.parse(fs.readFileSync(json, 'utf8'));
    if (d && !Array.isArray(d)) d = d.data || d.rows || d.items || [];
    const cols = [...new Set(d.flatMap((o) => Object.keys(o)))];
    return { cols, rows: d, source: json };
  }
  return null;
}

/* ----------------------------- 画像 ----------------------------- */
const NUM = (v) => v !== '' && v != null && !isNaN(Number(String(v).replace(/[,%¥$€\s]/g, '')));
const DATE = (v) => /^\d{4}[-/年]\d{1,2}([-/月]\d{1,2}日?)?/.test(String(v)) || /^\d{4}-\d{2}-\d{2}T/.test(String(v));
const OHLC = /open|high|low|close|开|高|低|收/i;

function profileTable(t) {
  const n = t.rows.length;
  const cols = t.cols.map((name) => {
    const vals = t.rows.map((r) => r[name]).filter((v) => v !== '' && v != null);
    const uniq = new Set(vals).size;
    const numRatio = vals.length ? vals.filter(NUM).length / vals.length : 0;
    const dateRatio = vals.length ? vals.filter(DATE).length / vals.length : 0;
    let type = 'category';
    if (numRatio >= 0.95 && uniq > Math.max(6, n * 0.25)) type = 'measure';
    else if (numRatio >= 0.95 && uniq <= Math.max(6, n * 0.25)) type = 'measure-lowcard';
    if (dateRatio >= 0.9) type = 'time';
    if (/^(lat|纬度)$/i.test(name)) type = 'lat';
    if (/^(lon|lng|long|经度)$/i.test(name)) type = 'lon';
    // 序号/排名不参与图族选择
    if (/^(排名|序号|rank|index|no\.?|id|#)$/i.test(name.trim())) type = 'index';
    // 派生的比例列（占比、率、同比）不单独当指标，避免把一张表误判成多维
    if (/%|percent|占比|比例|同比|环比|.率$|rate$/i.test(name) && type === 'measure') type = 'derived';
    // 纯编号（全数字串 / UUID / 下划线哈希）才算 ID，人名、目录名、城市名等高基数列仍是类目
    const numericish = vals.length ? vals.filter((v) => /^\d+$|^[0-9a-f]{8}-|^\d{10,}$/i.test(v)).length / vals.length : 0;
    const isId = type === 'category' && uniq === n && numericish > 0.8;
    return { name, type, uniq, isId, highCard: type === 'category' && uniq > 20, min: vals.length ? Math.min(...vals.filter(NUM).map(Number)) : null, max: vals.length ? Math.max(...vals.filter(NUM).map(Number)) : null };
  });

  const timeCols = cols.filter((c) => c.type === 'time');
  const measures = cols.filter((c) => c.type === 'measure' || c.type === 'measure-lowcard');
  const cats = cols.filter((c) => c.type === 'category' && !c.isId && c.uniq <= Math.max(40, n * 0.6));
  const lat = cols.find((c) => c.type === 'lat'), lon = cols.find((c) => c.type === 'lon');
  const ohlc = cols.filter((c) => OHLC.test(c.name) && c.type === 'measure');

  return { n, cols, time: timeCols, measures, cats, lat, lon, ohlc, hasGeo: !!(lat && lon) };
}

/* ------------------------- 图族选择（核心规则） ------------------------- */
function decide(p) {
  const n = p.n, m = p.measures.length, c = p.cats.length;
  const recs = [];
  const avoid = [];
  let shape = 'generic', needs3D = false, why3D = '', fallback2D = '';

  const catCard = p.cats.map((x) => x.uniq).sort((a, b) => b - a);

  if (p.hasGeo) {
    shape = 'geo';
    recs.push({ cat: 'geo', ex: pick('geo-lines'), why: '数据里有经纬度列，落在地图上比任何坐标轴都直观', cmd: true });
    if (m >= 2) recs.push({ cat: 'geo', ex: pick('scatter-map'), why: '经纬度 + 数值可以用气泡大小编码第二维' });
  } else if (p.ohlc.length >= 4) {
    shape = 'ohlc';
    recs.push({ cat: 'distribution', ex: pick('candlestick-simple'), why: '开高低收齐全，K 线是唯一正解' });
  } else if (p.time.length && m >= 1) {
    const days = p.time[0].uniq;
    if (days >= 300 && c === 0) {
      shape = 'calendar';
      recs.push({ cat: 'heat', ex: pick('calendar-horizontal'), why: `时间跨度 ${days} 个时间点，日历热力图能一眼看出年度节奏`, cmd: true });
      recs.push({ cat: 'trend', ex: pick('line-smooth'), why: '主子序列仍建议配一张折线做趋势判断' });
    } else if (m === 1 && c === 0) {
      shape = 'time-series';
      recs.push({ cat: 'trend', ex: pick('line-smooth'), why: '单一指标随时间变化，折线最忠于数据', cmd: true });
      if (n >= 24) recs.push({ cat: 'trend', ex: pick('area-basic'), why: '点数多时可以加面积，强调累积量级' });
    } else if (m >= 2) {
      shape = 'multi-series';
      recs.push({ cat: 'trend', ex: pick('line-stack'), why: `${m} 个指标同一时间轴，堆叠能同时读到总量与构成`, cmd: true });
      recs.push({ cat: 'trend', ex: pick('line-multiple-x-axis'), why: '量纲差异大（如营收 vs 率）时用双轴而不是堆叠' });
    }
    if (c >= 1 && m >= 1 && n >= 60) recs.push({ cat: 'heat', ex: pick('themeRiver-basic'), why: '时间 × 类目 × 数值三维，主题河流能同时表达三种信息' });
  } else if (c === 2 && m === 1) {
    shape = c2ok(catCard) ? 'matrix' : 'matrix-dense';
    if (c2ok(catCard)) {
      recs.push({ cat: 'heat', ex: pick('heatmap-cartesian'), why: '两个类目 + 一个数值，热力矩阵比分组柱更容易扫出高低', cmd: true });
      needs3D = true;
      why3D = `矩阵只有 ${catCard.join('×')} 格，柱体不会互相遮挡，3D 能直接读出高度差`;
      fallback2D = 'heatmap-cartesian';
      recs.push({ cat: '3d', ex: pickGL('bar3D'), why: why3D, cmd: 'gl' });
    } else {
      recs.push({ cat: 'heat', ex: pick('heatmap-large'), why: '矩阵过密，用热力而不是柱体' });
    }
  } else if (c === 1 && m >= 2) {
    shape = 'combo';
    recs.push({ cat: 'combo', ex: pick('line-bar'), why: '一个类目 + 多个量纲不同的指标，柱线组合比分两张图更省版面', cmd: true });
  } else if (c === 1 && m === 1) {
    const k = catCard[0] || n;
    if (k <= 6) {
      shape = 'part-whole';
      recs.push({ cat: 'share', ex: pick('pie-simple'), why: `只有 ${k} 个分类，占比关系一眼可读`, cmd: true });
      recs.push({ cat: 'share', ex: pick('pie-doughnut'), why: '环形中心可以放总量，版面更干净' });
    } else if (k <= 20) {
      shape = 'category-compare';
      recs.push({ cat: 'compare', ex: pick('bar-background'), why: `${k} 个分类横向比较，柱状是最公平的编码`, cmd: true });
      recs.push({ cat: 'compare', ex: pick('bar-simple'), why: '分类名较长时用横向条形，标签不挤' });
    } else {
      shape = 'rank';
      recs.push({ cat: 'compare', ex: pick('bar-y-category'), why: `${k} 个分类太多，横向条形 + 降序排行最易读`, cmd: true });
      recs.push({ cat: 'share', ex: pick('treemap-simple'), why: '想同时看占比与层级时换树图，面积编码比长度更省空间' });
    }
  } else if (c === 0 && m === 2) {
    shape = 'correlation';
    recs.push({ cat: 'distribution', ex: pick('scatter-simple'), why: '两个连续量找相关关系，散点 + 趋势线是标准做法', cmd: true });
    if (n > 500) recs.push({ cat: 'distribution', ex: pick('scatter-large'), why: '点数上千时开 large 模式，否则卡顿' });
  } else if (c === 0 && m >= 3) {
    shape = '3d-cloud';
    needs3D = true;
    why3D = `${m} 个连续数值维、${n} 个观测，二维平面塞不下第三个维度`;
    fallback2D = 'scatter-simple（只取两维）+ 用颜色编码第三维';
    const glBar = pickGL('bar3D');
    if (glBar) recs.push({ cat: '3d', ex: glBar, why: why3D + '；三维散点暂无离线可用示例，可先把两维分箱成矩阵再用 3D 柱', cmd: 'gl' });
    recs.push({ cat: 'distribution', ex: pick('scatter-simple'), why: '只需看两两关系时，散点矩阵比 3D 更精确' });
  } else {
    shape = 'generic';
    recs.push({ cat: 'compare', ex: pick('bar-simple'), why: '没识别出明确形状，柱状是兜底最稳的选择', cmd: true });
  }

  /* 关系 / 层级：按列名嗅探 */
  const names = p.cols.map((x) => x.name.toLowerCase()).join(',');
  if (/source|target|from|to|节点|起点|终点/.test(names)) {
    shape = 'flow';
    recs.unshift({ cat: 'relation', ex: pick('sankey-simple'), why: '检测到来源/去向列，桑基图表达流量与分流最直接', cmd: true });
    recs.push({ cat: 'relation', ex: pick('graph-force'), why: '没有明确方向只有连接关系时用关系图' });
  }
  if (/parent|child|层级|上级|下级|path/.test(names)) {
    recs.unshift({ cat: 'relation', ex: pick('treemap-simple'), why: '检测到父子/路径列，树图或旭日图能表达层级占比', cmd: true });
  }
  if (m >= 3 && m <= 8 && c >= 1 && n <= 30) {
    recs.push({ cat: 'combo', ex: pick('radar'), why: `${n} 个对象 × ${m} 个指标，雷达图适合做能力画像而不是排名` });
  }

  /* 3D 的刹车条件 */
  if (needs3D && n > 5000) { needs3D = false; why3D += '；但点/柱超过 5000，WebGL 也吃力，建议先聚合'; }
  if (!needs3D && m === 1) { avoid.push({ why: '只有一个数值维度时用 3D 是纯装饰：透视会让人误判高度，读数还不如 2D' }); }
  if (p.cats.length && catCard[0] > 50) avoid.push({ why: `类目多达 ${catCard[0]} 个，3D 柱体会互相遮挡，先聚合或改用热力/树图` });

  /* 通用反模式 */
  if (catCard[0] > 8) avoid.push({ why: `饼图扇区别超过 7 个（当前 ${catCard[0]} 个），人眼角度判别力很差，换条形或树图` });
  if (c === 1 && catCard[0] > 30 && m === 1) avoid.push({ why: '三十多个分类塞进一张柱状图，标签一定重叠，排序 + 只留 Top 15 或换横向条形' });
  if (p.time.length && n > 2000) avoid.push({ why: '时间点过密，折线会糊成色块，先按周/月聚合或开 dataZoom' });

  /* 去重 + 截断 */
  const seen = new Set();
  const out = [];
  for (const r of recs) {
    const k = r.cat + ':' + (r.ex ? r.ex.id : '');
    if (seen.has(k) || !r.ex) continue;
    seen.add(k); out.push(r);
  }

  return { shape, needs3D, why3D, fallback2D, recs: out.slice(0, 4), avoid: uniqBy(avoid, 'why') };
}

const c2ok = (cards) => cards.length === 2 && cards[0] <= 30 && cards[1] <= 30;
const uniqBy = (a, k) => a.filter((x, i) => a.findIndex((y) => y[k] === x[k]) === i);

/* ------------------------- 示例匹配 ------------------------- */
function pick(id) {
  const hit = EX.find((e) => e.id === id);
  if (hit) return hit;
  return EX.find((e) => e.id.startsWith(id)) || EX.filter((e) => !e.gl && !e.map)[0];
}
// 只收录「内联数据 + 不依赖外部贴图」的 3D 示例：其余在 render-gl 里跑不起来
// （$.get / ROOT_PATH / surface 系列都会失败，见 reference/chart-chooser.md 六）
const GL_PREFER = {
  bar3D: ['gl--bar3d-punch-card', 'gl--transparent-bar3d'],
  scatter3D: [],
  surface: [],
  lines3D: ['gl--line3d-orthographic'],
};
const GL_BAD = /mapbox|noise|voxel|music|myth|sushuang|leather|mollusc|breather|rose/i;
function pickGL(kind) {
  const prefer = GL_PREFER[kind] || [];
  if (!prefer.length) return null;
  for (const id of prefer) { const hit = EX.find((e) => e.id === id); if (hit) return hit; }
  const k = kind.toLowerCase();
  const cands = EX.filter((e) => e.gl && e.seriesTypes.some((s) => s.toLowerCase() === k) && !GL_BAD.test(e.id));
  cands.sort((a, b) => (a.id.toLowerCase().includes(k) ? 0 : 1) - (b.id.toLowerCase().includes(k) ? 0 : 1) || a.seriesTypes.length - b.seriesTypes.length);
  return cands[0] || EX.find((e) => e.gl) || EX[0];
}

/* ------------------------- 输出 ------------------------- */
function render(res, p, title) {
  const lines = [];
  const L = (s = '') => lines.push(s);
  const shapeCN = {
    geo: '地理分布', ohlc: 'K 线/金融', calendar: '年度节奏', 'time-series': '单指标时序', 'multi-series': '多指标时序',
    matrix: '二维矩阵', 'matrix-dense': '高密度矩阵', combo: '量纲组合', 'part-whole': '部分与整体',
    'category-compare': '分类对比', rank: '排行', correlation: '相关关系', '3d-cloud': '三维点云', flow: '流向', generic: '通用',
  }[res.shape] || res.shape;

  L(`数据：${p.n} 行 · ${p.cols.length} 列（数值 ${p.measures.length} · 类目 ${p.cats.length} · 时间 ${p.time.length}${p.hasGeo ? ' · 经纬度' : ''}）`);
  L(`形状：${shapeCN}`);
  L(`3D：${res.needs3D ? '建议使用' : '不建议'}${res.why3D ? ' — ' + res.why3D : ''}`);
  if (res.needs3D && res.fallback2D) L(`2D 备选：${res.fallback2D}`);
  L('');
  res.recs.forEach((r, i) => {
    const isGL = r.cmd === 'gl';
    L(`${i + 1}. [${r.cat}${isGL ? '/3D' : ''}] ${r.ex.titleCN}  (${r.ex.id})`);
    L(`   为什么：${r.why}`);
    if (r.cmd) {
      const t = (title || r.ex.titleCN).replace(/"/g, '');
      L(`   命令： node scripts/${isGL ? 'render-gl.mjs' : 'render.mjs'} --example ${r.ex.id} --register --title "${t}" --category ${r.cat}`);
    }
    L('');
  });
  if (res.avoid.length) {
    L('反模式提醒：');
    res.avoid.forEach((a) => L(`  · ${a.why}`));
    L('');
  }
  L('提示：3D 图只能走 render-gl.mjs（headless Chrome 截 Canvas），SSR 出 SVG 不支持 WebGL。');
  return lines.join('\n');
}

/* ------------------------- main ------------------------- */
const t = loadTable();
const desc = val('describe');
const want = val('want');
let p, res;

if (t) {
  p = profileTable(t);
  res = decide(p);
} else if (desc) {
  const d = JSON.parse(desc);
  p = {
    n: d.rows || 100,
    cols: [],
    time: Array(d.time || 0).fill({ uniq: d.points || 12 }),
    measures: Array(d.measures || 1).fill({}),
    cats: Array(d.categories || 0).fill({ uniq: d.card || 5 }),
    lat: d.geo ? { name: 'lat' } : null,
    lon: d.geo ? { name: 'lon' } : null,
    ohlc: [],
    hasGeo: !!d.geo,
  };
  p.hasGeo = !!(p.lat && p.lon);
  res = decide(p);
} else {
  console.log('用法: node scripts/choose.mjs --csv data.csv [--title 标题] [--json]');
  console.log('      node scripts/choose.mjs --describe \'{"rows":120,"time":1,"measures":1,"categories":0}\'');
  process.exit(1);
}

if (want) {
  const hit = res.recs.find((r) => r.cat === want);
  res.recs = hit ? [hit] : res.recs;
}

if (has('json')) {
  console.log(JSON.stringify({
    shape: res.shape, needs3D: res.needs3D, why3D: res.why3D, fallback2D: res.fallback2D,
    profile: { rows: p.n, measures: p.measures.length, categories: p.cats.map((c) => ({ name: c.name, uniq: c.uniq })), time: p.time.map((c) => ({ name: c.name, uniq: c.uniq })) },
    recommend: res.recs.map((r) => ({ category: r.cat, example: r.ex.id, title: r.ex.titleCN, why: r.why, renderer: r.cmd === 'gl' ? 'render-gl' : 'render', argv: r.cmd ? ['--example', r.ex.id, '--register', '--title', r.ex.titleCN, '--category', r.cat] : null })),
    avoid: res.avoid,
  }, null, 2));
} else {
  console.log(render(res, p, val('title')));
}
