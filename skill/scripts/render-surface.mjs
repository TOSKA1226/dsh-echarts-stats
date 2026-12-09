#!/usr/bin/env node
/**
 * render-surface.mjs — 三维曲面出图（替代 echarts-gl 的 surface 系列）
 *
 * echarts-gl 2.0.9 的 surface 在所有 echarts 5.x 上初始化崩溃（CHANGABLE_METHODS），
 * 这里用 Canvas 2D 自己算投影 + 画家算法 + Lambert 光照，零第三方依赖。
 *
 * 用法：
 *   node scripts/render-surface.mjs                                  # 内置 demo 曲面
 *   node scripts/render-surface.mjs --csv grid.csv --alpha 32 --beta 40
 *   node scripts/render-surface.mjs --csv grid.csv --no-register --out z.png
 *
 * CSV 格式：x,y,z 三列；按行顺序填网格（nx × ny），也接受带表头的文件。
 */
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import puppeteer from 'puppeteer-core';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ITEMS = path.join(ROOT, 'library', 'items');

const args = process.argv.slice(2);
const val = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 && args[i + 1] && !args[i + 1].startsWith('--') ? args[i + 1] : d; };
const has = (k) => args.includes('--' + k);

const chrome = val('chrome', process.env.CHROME_PATH ||
  ['C:/Program Files/Google/Chrome/Application/chrome.exe',
   'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe'].find((p) => fs.existsSync(p)));

const W = parseInt(val('width', '1200'), 10);
const H = parseInt(val('height', '700'), 10);
const SCALE = parseFloat(val('scale', '2'));
const ALPHA = parseFloat(val('alpha', '34'));     // 仰角
const BETA = parseFloat(val('beta', '38'));       // 方位角
const TITLE = val('title', '三维曲面');
const SUB = val('subtitle', '');
const OUT = val('out', '');
const REGISTER = !has('no-register') && !has('inspect');
const CATEGORY = val('category', '3d');
const TAGS = val('tags', '三维,曲面,surface');
const NAME = val('name', '');

/* ---------- 数据 ---------- */
function demoGrid(n = 56) {
  const g = [];
  for (let i = 0; i < n; i++) {
    const row = [];
    for (let j = 0; j < n; j++) {
      const x = -3 + (6 * i) / (n - 1);
      const y = -3 + (6 * j) / (n - 1);
      const r = Math.hypot(x, y);
      const z = Math.sin(r * 2.2) * Math.exp(-r * 0.42) * 1.5;
      row.push([x, y, z]);
    }
    g.push(row);
  }
  return { grid: g, nx: n, ny: n, unit: '' };
}

function csvGrid(file) {
  const raw = fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  const rows = raw.split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
    .map((l) => l.split(',').map((s) => s.trim()))
    .filter((c) => !/^[a-zA-Z]/.test(c[0]));
  const pts = rows.map((c) => c.map(Number)).filter((c) => c.length >= 3 && c.slice(0, 3).every((n) => Number.isFinite(n)));
  if (!pts.length) throw new Error('CSV 里没有可用的 x,y,z 数值行');
  // 按唯一 x 值排序，推断网格尺寸
  const xs = [...new Set(pts.map((p) => p[0]))].sort((a, b) => a - b);
  const ys = [...new Set(pts.map((p) => p[1]))].sort((a, b) => a - b);
  const nx = xs.length, ny = ys.length;
  if (nx * ny !== pts.length) {
    // 不规则数据：退化为散点网格（按顺序切块）
    const side = Math.round(Math.sqrt(pts.length));
    const grid = [];
    for (let i = 0; i < side; i++) grid.push(pts.slice(i * side, i * side + side));
    return { grid, nx: side, ny: side, unit: '', irregular: true };
  }
  const map = new Map(pts.map((p) => [p[0] + ',' + p[1], p[2]]));
  const grid = xs.map((x) => ys.map((y) => [x, y, map.get(x + ',' + y) ?? 0]));
  const flat = grid.flat();
  const zs = flat.map((p) => p[2]);
  return { grid, nx: ny, ny: nx, unit: '', zmin: Math.min(...zs), zmax: Math.max(...zs) };
}

/* ---------- 页面内渲染 ---------- */
function pageScript(payload) {
  return `(() => {
  const P = ${JSON.stringify(payload)};
  const W = P.W, H = P.H;
  const cv = document.getElementById('c');
  const dpr = P.dpr;
  cv.width = W * dpr; cv.height = H * dpr;
  const ctx = cv.getContext('2d');
  ctx.scale(dpr, dpr);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, W, H);

  const grid = P.grid, nx = grid.length, ny = grid[0].length;
  // 归一化到 [-1,1]
  let xmin=1e9,xmax=-1e9,ymin=1e9,ymax=-1e9,zmin=1e9,zmax=-1e9;
  for (const row of grid) for (const p of row) {
    xmin=Math.min(xmin,p[0]); xmax=Math.max(xmax,p[0]);
    ymin=Math.min(ymin,p[1]); ymax=Math.max(ymax,p[1]);
    zmin=Math.min(zmin,p[2]); zmax=Math.max(zmax,p[2]);
  }
  const span = Math.max(xmax-xmin, ymax-ymin, 1e-9);
  const zspan = Math.max(zmax-zmin, 1e-9);
  const nrm = (p) => [
    (p[0]-(xmin+xmax)/2)/span*2,
    (p[1]-(ymin+ymax)/2)/span*2,
    (p[2]-(zmin+zmax)/2)/zspan*0.9
  ];
  const V = grid.map(r => r.map(nrm));

  const dist = 4.2;
  const a = P.alpha*Math.PI/180, b = P.beta*Math.PI/180;
  const ca=Math.cos(a), sa=Math.sin(a), cb=Math.cos(b), sb=Math.sin(b);
  const scale = Math.min(W, H) * 0.30 * dist;
  const cx = W/2, cy = H/2 + (P.title ? 26 : 8);

  function proj(p) {
    const x1 = p[0]*cb - p[1]*sb;
    const y1 = p[0]*sb + p[1]*cb;
    const z1 = p[2];
    const y2 = y1*ca - z1*sa;
    const z2 = y1*sa + z1*ca;
    const zc = dist - z2;
    const f = scale/Math.max(zc, 0.2);
    return [cx + x1*f, cy - y2*f, zc];
  }

  // 色带：低→高 蓝青黄红
  const STOPS = [[0.0,[49,84,150]],[0.28,[86,160,214]],[0.5,[168,214,232]],[0.72,[246,206,120]],[1.0,[214,96,66]]];
  function ramp(t) {
    t = Math.max(0, Math.min(1, t));
    for (let i=0;i<STOPS.length-1;i++) {
      const [t0,c0]=STOPS[i], [t1,c1]=STOPS[i+1];
      if (t>=t0 && t<=t1) {
        const k=(t-t0)/(t1-t0||1);
        return c0.map((v,j)=>Math.round(v+(c1[j]-v)*k));
      }
    }
    return STOPS[STOPS.length-1][1];
  }

  // 收集四边形
  const faces = [];
  const light = [0.45, 0.32, 0.83]; // 归一化光照方向
  for (let i=0;i<nx-1;i++) for (let j=0;j<ny-1;j++) {
    const p00=V[i][j], p10=V[i+1][j], p11=V[i+1][j+1], p01=V[i][j+1];
    const A=proj(p00), B=proj(p10), C=proj(p11), D=proj(p01);
    // 法线（世界坐标）
    const u=[p10[0]-p00[0],p10[1]-p00[1],p10[2]-p00[2]];
    const v=[p01[0]-p00[0],p01[1]-p00[1],p01[2]-p00[2]];
    let n=[u[1]*v[2]-u[2]*v[1], u[2]*v[0]-u[0]*v[2], u[0]*v[1]-u[1]*v[0]];
    const nl=Math.hypot(n[0],n[1],n[2])||1; n=n.map(t=>t/nl);
    if (n[2]<0) n=n.map(t=>-t);
    const lam = Math.max(0.18, n[0]*light[0]+n[1]*light[1]+n[2]*light[2]);
    const zt = ((p00[2]+p10[2]+p11[2]+p01[2])/4 + 0.45) / 0.9;
    const base = ramp(zt);
    const col = base.map(c=>Math.round(Math.min(255, c*(0.62+0.46*lam))));
    const depth = (A[2]+C[2])/2;
    faces.push({ pts:[A,B,C,D], depth, col });
  }
  faces.sort((p,q)=>q.depth-p.depth);

  for (const f of faces) {
    ctx.beginPath();
    f.pts.forEach((p,k)=> k? ctx.lineTo(p[0],p[1]) : ctx.moveTo(p[0],p[1]));
    ctx.closePath();
    ctx.fillStyle='rgb('+f.col.join(',')+')';
    ctx.fill();
    ctx.strokeStyle='rgba(255,255,255,0.10)';
    ctx.lineWidth=0.4;
    ctx.stroke();
  }

  // 坐标轴
  ctx.lineWidth=1;
  ctx.strokeStyle='rgba(90,105,125,0.55)';
  ctx.fillStyle='#5a697d';
  ctx.font='11px "Segoe UI",system-ui,sans-serif';
  const AX = 1.18;
  const axes = [
    { p:[[-AX,-AX,-1],[-AX,-AX,0]] },
    { p:[[-AX,-AX,0],[AX,-AX,0]] },
    { p:[[-AX,-AX,0],[-AX,AX,0]] },
  ];
  for (const ax of axes) {
    const a0=proj(ax.p[0]), a1=proj(ax.p[1]);
    ctx.beginPath(); ctx.moveTo(a0[0],a0[1]); ctx.lineTo(a1[0],a1[1]); ctx.stroke();
  }
  // 轴标签（只保留 XYZ，去掉易重叠的刻度数字）
  ctx.fillStyle='#7a8699';
  ctx.font='11px "Segoe UI",system-ui,sans-serif';
  const axX = proj(nrm([xmax,ymin,zmin])), axY = proj(nrm([xmin,ymax,zmin])), axZ = proj(nrm([xmin,ymin,zmax]));
  ctx.fillText('X', axX[0]+10, axX[1]+14);
  ctx.fillText('Y', axY[0]-4, axY[1]-10);
  ctx.fillText('Z', axZ[0]-14, axZ[1]-6);

  // 标题
  if (P.title) {
    ctx.textAlign='center';
    ctx.fillStyle='#1f2733';
    ctx.font='600 17px "Segoe UI",system-ui,"Microsoft YaHei",sans-serif';
    ctx.fillText(P.title, W/2, 34);
    if (P.subtitle) {
      ctx.fillStyle='#7a8699';
      ctx.font='11px "Segoe UI",system-ui,"Microsoft YaHei",sans-serif';
      ctx.fillText(P.subtitle, W/2, 54);
    }
    ctx.textAlign='left';
  }

  const fmt = (v) => Math.abs(v) >= 1000 ? (v / 1000).toFixed(1) + 'k' : (Math.abs(v) >= 10 ? v.toFixed(0) : v.toFixed(1));

  // 色带图例
  const lx = W-58, ly0 = H*0.62, ly1 = H*0.90;
  for (let i=0;i<=40;i++) {
    const t=i/40, c=ramp(1-t);
    ctx.fillStyle='rgb('+c.join(',')+')';
    ctx.fillRect(lx, ly0+(ly1-ly0)*t, 14, (ly1-ly0)/40+1);
  }
  ctx.strokeStyle='rgba(120,135,155,0.5)'; ctx.strokeRect(lx, ly0, 14, ly1-ly0);
  ctx.fillStyle='#7a8699'; ctx.font='10px "Segoe UI",system-ui,sans-serif';
  ctx.fillText(fmt(zmax), lx-16, ly0+4);
  ctx.fillText(fmt(zmin), lx-16, ly1);

  return cv.toDataURL('image/png');
})()`;
}

function buildHtml() {
  return `<!doctype html><html><head><meta charset="utf-8">
<style>html,body{margin:0;background:#fff}canvas{display:block}</style>
</head><body><canvas id="c"></canvas></body></html>`;
}

/* ---------- 归档 ---------- */
function register(pngPath, data, w, h) {
  const now = new Date();
  const stamp = now.toISOString().replace(/[-:T]/g, '').slice(0, 14);
  const id = 'g-' + stamp + '-' + Math.random().toString(16).slice(2, 6);
  const dir = path.join(ITEMS, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.copyFileSync(pngPath, path.join(dir, 'chart.png'));
  fs.writeFileSync(path.join(dir, 'surface.json'), JSON.stringify({
    grid: data.grid, alpha: ALPHA, beta: BETA,
    title: NAME || TITLE, subtitle: SUB || 'Canvas 曲面管线',
    width: w, height: h,
  }));
  const meta = {
    id, kind: 'chart', title: NAME || TITLE, subtitle: SUB || 'Canvas 曲面管线',
    category: CATEGORY, categoryCN: '三维', subtype: 'surface',
    createdAt: now.toISOString(), tags: TAGS.split(',').map((s) => s.trim()).filter(Boolean),
    seriesTypes: ['surface'], gl: true, decal: false,
    width: w, height: h, scale: SCALE,
    files: { png: `items/${id}/chart.png`, surface: `items/${id}/surface.json` },
    renderer: 'canvas-surface',
    axes: { alpha: ALPHA, beta: BETA, points: data.nx * data.ny },
  };
  fs.writeFileSync(path.join(dir, 'meta.json'), JSON.stringify(meta, null, 2));
  const idxPath = path.join(ROOT, 'library', 'index.json');
  const idx = fs.existsSync(idxPath) ? JSON.parse(fs.readFileSync(idxPath, 'utf8')) : { items: [] };
  idx.items.unshift(meta);
  fs.writeFileSync(idxPath, JSON.stringify(idx, null, 2));
  return { id, dir };
}

/* ---------- main ---------- */
async function main() {
  if (!chrome) throw new Error('找不到 Chrome/Edge，用 --chrome 指定路径');
  const data = val('csv') ? csvGrid(val('csv')) : demoGrid(parseInt(val('n', '56'), 10));

  const payload = {
    W, H, dpr: SCALE, alpha: ALPHA, beta: BETA, title: TITLE, subtitle: SUB,
    grid: data.grid,
  };

  const browser = await puppeteer.launch({
    executablePath: chrome, headless: 'new',
    args: ['--no-sandbox', '--allow-file-access-from-files', '--disable-gpu-sandbox'],
  });
  const page = await browser.newPage();
  await page.setViewport({ width: W, height: H, deviceScaleFactor: 1 });
  await page.setContent(buildHtml(), { waitUntil: 'load' });
  const dataUrl = await page.evaluate(pageScript(payload));
  await browser.close();

  const out = OUT || path.join(os.tmpdir(), 'echarts-surface-preview.png');
  fs.writeFileSync(out, Buffer.from(dataUrl.split(',')[1], 'base64'));
  const kb = (fs.statSync(out).size / 1024).toFixed(0);
  console.log(`已输出 ${out} ${W}x${H} @${SCALE}x (${kb} KB) [canvas-surface]`);

  if (REGISTER) {
    const r = register(out, data, W, H);
    console.log(`已入库图表 ${r.id} [${CATEGORY}] ${NAME || TITLE} → library/items/${r.id}/`);
  }
}

main().catch((e) => { console.error('渲染失败:', e.message); process.exit(1); });
