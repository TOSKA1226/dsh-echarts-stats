/* 报表库前端 —— 左栏分类 / 卡片列表 / 详情 */
const GROUPS = [
  {
    kind: 'chart', label: '图表',
    cats: [['trend', '趋势'], ['compare', '对比'], ['share', '占比'], ['distribution', '分布'],
           ['relation', '关系'], ['geo', '地理'], ['heat', '热力/时序'], ['combo', '组合'], ['3d', '三维'], ['config', '配置']]
  },
  {
    kind: 'table', label: '表格',
    cats: [['t-detail', '明细表'], ['t-summary', '汇总表'], ['t-cross', '交叉表'], ['t-rank', '排行表']]
  }
];
const CAT_CN = {
  trend: '趋势', compare: '对比', share: '占比', distribution: '分布', relation: '关系',
  geo: '地理', heat: '热力/时序', combo: '组合', '3d': '三维', config: '配置',
  't-detail': '明细表', 't-summary': '汇总表', 't-cross': '交叉表', 't-rank': '排行表'
};
const CAT_DESC = {
  trend: '随时间变化的走势、累积与同比', compare: '多主体在同一维度上的高低对比',
  share: '构成占比、层级下钻与漏斗转化', distribution: '数值分布、离群点与量价关系',
  relation: '实体之间的连接、流向与层级', geo: '地域分布、迁徙与空间聚合',
  heat: '密度、时段分布与指标仪表', combo: '多图叠加、雷达与自定义系列',
  '3d': '三维柱、曲面、空间散点与飞线（WebGL 渲染）',
  config: '坐标轴 / 图例 / 交互等配置示例',
  't-detail': '原始明细，逐行记录', 't-summary': '按维度聚合后的汇总',
  't-cross': '双维度交叉透视', 't-rank': '按指标排序的榜单'
};

const state = { items: [], route: { view: 'list', cat: null, kind: null, q: '', id: null }, view: 'grid', open: { chart: true, table: true } };
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const pad = n => String(n).padStart(2, '0');

/* ---------------- 主题 ---------------- */
const THEME_KEY = 'el-theme';
const ICO_MOON = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>';
const ICO_SUN = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4.2"/><path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.1 5.1l1.6 1.6M17.3 17.3l1.6 1.6M18.9 5.1l-1.6 1.6M6.7 17.3l-1.6 1.6"/></svg>';
const ICO_DECAL = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" aria-hidden="true"><rect x="3.5" y="3.5" width="17" height="17" rx="3"/><path d="M7 17 17 7M10.5 20.5 20.5 10.5M3.5 13.5 13.5 3.5"/></svg>';

function curTheme() {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light';
}
function setTheme(t) {
  document.documentElement.dataset.theme = t;
  document.documentElement.dataset.themeSource = 'manual';
  try { localStorage.setItem(THEME_KEY, t); } catch (e) { }
  syncThemeBtns();
}
function syncThemeBtns() {
  const dark = curTheme() === 'dark';
  document.querySelectorAll('[data-theme-toggle]').forEach(b => {
    b.innerHTML = dark ? ICO_SUN : ICO_MOON;
    b.setAttribute('aria-pressed', dark ? 'true' : 'false');
    b.setAttribute('aria-label', dark ? '浅色模式（当前深色）' : '深色模式（当前浅色）');
    b.title = dark ? '切到浅色模式' : '切到深色模式';
  });
}
function themeBtnHTML() {
  return `<button class="icon-btn" data-theme-toggle type="button" aria-pressed="false" aria-label="切换深色模式" title="切到深色模式"></button>`;
}
function bindChrome() {
  document.querySelectorAll('[data-theme-toggle]').forEach(b => {
    if (b.dataset.bound) return;
    b.dataset.bound = '1';
    b.onclick = () => setTheme(curTheme() === 'dark' ? 'light' : 'dark');
  });
  syncThemeBtns();
}

function fmtDate(iso) {
  const d = new Date(iso); if (isNaN(d)) return '';
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
function relTime(iso) {
  const t = new Date(iso).getTime(); if (!t) return '';
  const s = (Date.now() - t) / 1000;
  if (s < 60) return '刚刚';
  if (s < 3600) return `${Math.floor(s / 60)} 分钟前`;
  if (s < 86400) return `${Math.floor(s / 3600)} 小时前`;
  if (s < 86400 * 30) return `${Math.floor(s / 86400)} 天前`;
  return fmtDate(iso).slice(0, 10);
}
function toast(msg) {
  const el = $('#toast'); el.textContent = msg; el.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => el.classList.remove('show'), 1800);
}

/* ---------------- sidebar ---------------- */
function renderNav() {
  const it = state.items;
  const countOf = f => it.filter(f).length;
  const total = it.length;
  const r = state.route;
  const isList = r.view === 'list';
  const active = (kind, cat) => isList && r.kind === kind && (cat ? r.cat === cat : !r.cat) ? 'active' : '';

  let html = `<div class="nav-item ${isList && !r.kind && !r.q ? 'active' : ''}" data-nav="#/" tabindex="0" role="link">
      <span class="dot" style="background:#4c6ef5"></span>全部归档<span class="cnt">${total}</span></div>`;

  for (const g of GROUPS) {
    const gCount = countOf(x => x.kind === g.kind);
    const collapsed = !state.open[g.kind];
    html += `<div class="nav-item ${active(g.kind, null)}" data-nav="#/k/${g.kind}" tabindex="0" role="link">
      <span class="dot" style="background:${g.kind === 'chart' ? '#7048e8' : '#64748b'}"></span>${g.label}
      <span class="cnt">${gCount}</span></div>`;
    if (!collapsed) {
      for (const [c, label] of g.cats) {
        const n = countOf(x => x.kind === g.kind && x.category === c);
        if (!n && !['trend', 'compare', 't-detail'].includes(c)) continue;
        html += `<div class="nav-item ${active(g.kind, c)}" data-nav="#/k/${g.kind}/${c}" style="padding-left:26px" tabindex="0" role="link">
          <span class="dot" style="background:${dotColor(c)};opacity:.75"></span>${label}
          <span class="cnt">${n}</span></div>`;
      }
    }
  }
  html += `<div class="nav-sep"></div>
    <div class="nav-item ${r.view === 'recent' ? 'active' : ''}" data-nav="#/recent" tabindex="0" role="link">
      <span class="dot" style="background:#12b886"></span>最近 7 天
      <span class="cnt">${countOf(x => Date.now() - new Date(x.createdAt).getTime() < 7 * 864e5)}</span></div>`;
  if (r.q) html += `<div class="nav-item active" data-nav="#/q/${encodeURIComponent(r.q)}">
      <span class="dot" style="background:#fab005"></span>搜索：${esc(r.q)}<span class="cnt">${filtered().length}</span></div>`;

  $('#nav').innerHTML = html;
  $('#stat-total').textContent = total;
  document.querySelectorAll('[data-nav]').forEach(el => {
    el.onclick = () => { location.hash = el.dataset.nav; };
    el.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); location.hash = el.dataset.nav; }
    };
  });
}
function dotColor(c) {
  return ({ trend: '#4c6ef5', compare: '#12b886', share: '#fab005', distribution: '#f06595', relation: '#7048e8',
    geo: '#22b8cf', heat: '#fd7e14', combo: '#868e96', config: '#adb5bd',
    't-detail': '#64748b', 't-summary': '#64748b', 't-cross': '#64748b', 't-rank': '#64748b' })[c] || '#c8ced9';
}

/* ---------------- list ---------------- */
function filtered() {
  const r = state.route;
  let out = state.items;
  if (r.kind) out = out.filter(x => x.kind === r.kind);
  if (r.cat) out = out.filter(x => x.category === r.cat);
  if (r.view === 'recent') out = out.filter(x => Date.now() - new Date(x.createdAt).getTime() < 7 * 864e5);
  if (r.q) {
    const q = r.q.toLowerCase();
    out = out.filter(x => [x.title, x.subtitle, x.categoryCN, x.category, x.subtype, (x.tags || []).join(' ')]
      .join(' ').toLowerCase().includes(q));
  }
  return out.slice().sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

function titleOf() {
  const r = state.route;
  if (r.view === 'recent') return ['最近 7 天', '按归档时间倒序'];
  if (r.q) return [`搜索 “${r.q}”`, `${filtered().length} 条匹配`];
  if (r.kind && r.cat) return [CAT_CN[r.cat] || r.cat, CAT_DESC[r.cat] || ''];
  if (r.kind === 'chart') return ['全部图表', '趋势 / 对比 / 占比 / 分布 / 关系 / 地理 / 热力 / 组合 / 三维'];
  if (r.kind === 'table') return ['全部表格', '明细 / 汇总 / 交叉 / 排行'];
  return ['全部归档', '每次生成的报表与图表都会自动进入这里'];
}

function cardHTML(it) {
  const thumb = it.kind === 'chart' && it.files?.png
    ? `<img loading="lazy" src="/library/${it.files.png}" alt="">`
    : (it.preview ? `<table class="mini">${it.preview.columns.slice(0,3).map(c=>`<th>${esc(c)}</th>`).join('')}${it.preview.rows.map(r=>`<tr>${r.slice(0,3).map(c=>`<td>${esc(c)}</td>`).join('')}</tr>`).join('')}</table>` : `<div class="ph"><i></i><i></i><i></i><i></i></div>`);
  const type = it.kind === 'chart' ? (it.subtype || 'chart') : 'table';
  return `<article class="card" data-id="${it.id}" tabindex="0" role="link" aria-label="${esc(it.title)}">
    <div class="thumb${it.kind === 'table' ? ' is-table' : ''}">${thumb}<span class="badge-type">${esc(type)}</span></div>
    <div class="body">
      <h3 title="${esc(it.title)}">${esc(it.title)}</h3>
      <div class="meta">
        <span class="chip ${it.category}"><span class="dot"></span>${esc(it.categoryCN || it.category)}</span>
        <span>${it.kind === 'chart' ? (it.dataRows ? it.dataRows + ' 点' : '') : (it.rows || 0) + ' 行'}</span>
        <span class="sp">${relTime(it.createdAt)}</span>
      </div>
    </div></article>`;
}

function renderList() {
  const [t, sub] = titleOf();
  const list = filtered();
  $('#main').innerHTML = `
  <div class="topbar">
    <div class="titles">
      <h2>${esc(t)}<span class="chip combo" style="font-size:11px">${list.length}</span></h2>
      <div class="sub">${esc(sub)}</div>
    </div>
    <div class="right">
      <div class="seg" role="group" aria-label="卡片密度">
        <button data-view="grid" class="${state.view === 'grid' ? 'on' : ''}" aria-pressed="${state.view === 'grid'}">标准</button>
        <button data-view="compact" class="${state.view === 'compact' ? 'on' : ''}" aria-pressed="${state.view === 'compact'}">紧凑</button>
      </div>
      ${themeBtnHTML()}
    </div>
  </div>
  <div class="content">
    ${list.length ? `<div class="grid ${state.view === 'compact' ? 'compact' : ''}">${list.map(cardHTML).join('')}</div>`
      : `<div class="empty"><div class="ring"></div>
         <p>这个分类还没有内容</p>
         <p>用 <code>node scripts/render.mjs --option opt.json --register --title "标题"</code> 归档第一张图</p>
         <p>或 <code>--table data.csv --register --title "标题"</code> 归档表格</p></div>`}
  </div>`;
  document.querySelectorAll('[data-view]').forEach(b => b.onclick = () => { state.view = b.dataset.view; renderList(); });
  document.querySelectorAll('.card').forEach(c => {
    c.onclick = () => { location.hash = '#/item/' + c.dataset.id; };
    c.onkeydown = e => {
      if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); location.hash = '#/item/' + c.dataset.id; }
    };
  });
  bindChrome();
}

/* ---------------- detail ---------------- */
async function renderDetail(id) {
  let meta;
  try { meta = await (await fetch('/api/item/' + id)).json(); }
  catch { $('#main').innerHTML = `<div class="empty"><p>读取条目失败</p></div>`; return; }
  if (meta.error) { location.hash = '#/'; return; }

  const f = meta.files || {};
  const isTable = meta.kind === 'table';
  let extra = '';

  if (isTable) {
    const h = Math.min(900, Math.max(260, 156 + meta.rows * 39));
    extra = `<iframe src="/library/${f.table}" title="表格预览" loading="lazy" style="height:${h}px"></iframe>
             <div class="zoom">表内可滚动 · ${meta.rows} 行 × ${meta.cols} 列</div>`;
  } else {
    extra = `<div class="stagebar">
        <div class="seg" role="group" aria-label="渲染模式"><button data-mode="static" class="on" aria-pressed="true">静态图</button><button data-mode="live" aria-pressed="false">${(meta.seriesTypes || []).some((t) => /3D$|GL$|^surface$/i.test(String(t))) || meta.gl ? '3D 视图' : '交互图'}</button></div>
        <span class="sep" aria-hidden="true"></span>
        <button class="icon-btn" data-decal type="button" ${meta.renderer === 'canvas-surface' ? 'hidden' : ''} aria-pressed="false" aria-label="无障碍花纹：给系列加纹理，色盲也能区分" title="无障碍花纹（色盲友好）">${ICO_DECAL}</button>
        <span class="hint">${(meta.seriesTypes || []).some((t) => /3D$|GL$|^surface$/i.test(String(t))) || meta.gl ? '拖拽旋转 · 滚轮缩放 · 右键平移' : '悬停看数值 · 点图例筛选 · 拖拽缩放 · 花纹=色盲友好'}</span>
      </div>`;
      extra += `<img class="still" src="/library/${f.png}" alt="${esc(meta.title)}">
      <div class="live" hidden></div>
      <div class="zoom">${meta.width}×${meta.height} @${meta.scale}x · ${(f.png || '')}</div>`;
  }

  let optBlock = '';
  if (!isTable && f.option) {
    try {
      const opt = await (await fetch('/library/' + f.option)).text();
      optBlock = `<div class="panel"><h4>图表配置 option</h4><pre class="opt">${esc(opt)}</pre></div>`;
    } catch { }
  }

  const acts = [];
  if (isTable) {
    acts.push(`<a class="btn" href="/library/${f.csv}" download>下载 CSV</a>`);
    acts.push(`<a class="btn primary" href="/library/${f.table}" target="_blank">打开表格</a>`);
  } else {
    if (f.svg) acts.push(`<a class="btn" href="/library/${f.svg}" download>下载 SVG</a>`);
    acts.push(`<a class="btn primary" href="/library/${f.png}" download>下载 PNG</a>`);
  }

  $('#main').innerHTML = `
  <div class="topbar" style="padding-bottom:6px">
    <div class="titles"><div class="sub" style="font-size:12px">${isTable ? '表格' : '图表'} / ${esc(meta.categoryCN)} / ${esc(meta.subtype || '')}</div></div>
    <div class="right">${themeBtnHTML()}<a class="btn ghost" href="#/">← 返回列表</a></div>
  </div>
  <div class="detail">
    <div class="detail-head">
      <div>
        <h2>${esc(meta.title)}</h2>
        <div class="sub">
          <span class="chip ${meta.category}"><span class="dot"></span>${esc(meta.categoryCN)}</span>
          ${meta.subtype ? `<span>类型 ${esc(meta.subtype)}</span>` : ''}
          <span>归档 ${fmtDate(meta.createdAt)}</span>
          ${meta.example ? `<span>示例源 ${esc(meta.example)}</span>` : ''}
        </div>
      </div>
      <div class="acts">${acts.join('')}</div>
    </div>
    <div class="detail-body">
      <div>
        <div class="stage">${extra}</div>
      </div>
      <div>
        <div class="panel">
          <h4>元信息</h4>
          <dl class="kv">
            <dt>分类</dt><dd>${esc(meta.categoryCN)} <span style="color:#97a0ad">(${esc(meta.category)})</span></dd>
            <dt>类型</dt><dd>${esc(meta.subtype || '—')}</dd>
            ${isTable
              ? `<dt>规模</dt><dd>${meta.rows} 行 × ${meta.cols} 列</dd>`
              : `<dt>画布</dt><dd>${meta.width}×${meta.height}（@${meta.scale}x）</dd>
                 <dt>数据点</dt><dd>${meta.dataRows || 0}</dd>
                 <dt>系列</dt><dd>${esc((meta.seriesNames || []).length ? meta.seriesNames.join('、') : (meta.seriesTypes || []).map(t => t + ' × ' + (meta.seriesCount || 1)).join('、') || '—')}</dd>`}
            <dt>ID</dt><dd style="font:11.5px var(--mono);color:#5a6372">${esc(meta.id)}</dd>
          </dl>
          ${meta.subtitle ? `<div style="font-size:12.5px;color:#5a6372;margin:-4px 0 14px">${esc(meta.subtitle)}</div>` : ''}
        </div>
        ${(meta.tags && meta.tags.length) ? `<div class="panel"><h4>标签</h4><div class="tags">${meta.tags.filter(Boolean).map(t => `<span class="chip">${esc(t)}</span>`).join('')}</div></div>` : ''}
        ${optBlock}
      </div>
    </div>
  </div>`;
  window.scrollTo(0, 0);
  if (!isTable) wireStage(meta);
  bindChrome();
}
/* ---------------- router ---------------- */
function route() {
  const h = decodeURIComponent(location.hash.replace(/^#/, '')) || '/';
  const parts = h.split('/').filter(Boolean);
  const r = state.route = { view: 'list', cat: null, kind: null, q: '', id: null };
  if (parts[0] === 'k') { r.kind = parts[1] || null; r.cat = parts[2] || null; }
  else if (parts[0] === 'recent') r.view = 'recent';
  else if (parts[0] === 'q') { r.q = parts.slice(1).join('/'); }
  else if (parts[0] === 'item') { r.view = 'detail'; r.id = parts[1]; }
  renderNav();
  if (r.view === 'detail') renderDetail(r.id); else renderList();
}

/* ---------------- boot ---------------- */
async function boot() {
  try {
    const idx = await (await fetch('/api/index')).json();
    state.items = idx.items || [];
  } catch { state.items = []; }
  renderNav();
  route();
  $('#q').addEventListener('input', e => {
    const v = e.target.value.trim();
    if (v) location.hash = '#/q/' + encodeURIComponent(v);
    else location.hash = '#/';
  });
  document.addEventListener('keydown', e => {
    if (e.key === '/' && document.activeElement !== $('#q')) { e.preventDefault(); $('#q').focus(); }
    if (e.key === 'Escape' && document.activeElement === $('#q')) { $('#q').value = ''; location.hash = '#/'; $('#q').blur(); }
  });
  $('#libpath').textContent = 'library/ · ' + (state.items[0]?.id ? '最新 ' + relTime(state.items[0].createdAt) : '空库');
}
window.addEventListener('hashchange', route);
boot();

/* ---------------- 交互渲染 ---------------- */
let ecLoading = null;
let glLoading = null;
function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = () => res();
    s.onerror = () => rej(new Error(src + ' 加载失败'));
    document.head.appendChild(s);
  });
}
function loadECharts() {
  if (window.echarts) return Promise.resolve();
  if (!ecLoading) ecLoading = loadScript('/vendor/echarts.min.js');
  return ecLoading;
}
const GL_TYPES = /3D$|GL$|^surface$/;
function loadGL() {
  if (window.echarts && window.echarts.graphicGL) return Promise.resolve();
  if (!glLoading) glLoading = loadECharts().then(() => loadScript('/vendor/echarts-gl.min.js'));
  return glLoading;
}

function wireStage(meta) {
  const stage = document.querySelector('.stage');
  if (!stage) return;
  const still = stage.querySelector('img.still');
  const live = stage.querySelector('.live');
  const btns = [...stage.querySelectorAll('[data-mode]')];
  const decalBtn = stage.querySelector('[data-decal]');
  let chart = null;
  let ro = null;
  let decalOn = new URLSearchParams(location.search).get('decal') === '1';

  const applyDecal = () => {
    if (!chart) return;
    chart.setOption({ aria: { enabled: decalOn, decal: { show: decalOn } } });
    if (decalBtn) {
      decalBtn.setAttribute('aria-pressed', decalOn ? 'true' : 'false');
      decalBtn.title = decalOn ? '关闭无障碍花纹' : '无障碍花纹（色盲友好）';
    }
  };

  const showStatic = () => {
    if (chart) { chart.dispose(); chart = null; }
    if (ro) { ro.disconnect(); ro = null; }
    live.innerHTML = '';
    live.hidden = true; still.hidden = false;
    if (decalBtn && !isGL) decalBtn.hidden = false;
  };

  const isGL = !!meta.gl || (meta.seriesTypes || []).some((t) => GL_TYPES.test(String(t)));

  const showGL = () => {
    if (chart) { chart.dispose(); chart = null; }
    if (ro) { ro.disconnect(); ro = null; }
    still.hidden = true; live.hidden = false;
    const ratio = (meta.height || 700) / (meta.width || 1200);
    live.style.height = Math.min(820, Math.max(320, Math.round(live.clientWidth * ratio))) + 'px';
    const theme = document.documentElement.dataset.theme === 'dark' ? '&theme=dark' : '';
    const viewer = meta.renderer === 'canvas-surface' ? '/surface.html' : '/gl.html';
    live.innerHTML = `<iframe src="${viewer}?id=${encodeURIComponent(meta.id)}${theme}" style="width:100%;height:100%;border:0;border-radius:8px;background:#fff" title="3D 视图"></iframe>`;
    if (decalBtn) decalBtn.hidden = true;
  };

  const showLive = async () => {
    if (isGL) return showGL();
    still.hidden = true; live.hidden = false;
    const ratio = (meta.height || 600) / (meta.width || 1200);
    live.style.height = Math.min(820, Math.max(260, Math.round(live.clientWidth * ratio))) + 'px';
    try {
      const needGL = false;
      await loadECharts();
      if (needGL) await loadGL();
      const opt = JSON.parse(await (await fetch('/library/' + meta.files.option)).text());
      opt.animation = true;
      if (!opt.tooltip) {
        const ax = Array.isArray(opt.xAxis) ? opt.xAxis[0] : opt.xAxis;
        opt.tooltip = (ax && ax.type === 'category')
          ? { trigger: 'axis', axisPointer: { type: 'shadow' }, confine: true }
          : { trigger: 'item', confine: true };
      } else if (opt.tooltip.confine === undefined) {
        opt.tooltip.confine = true;
      }
      if (chart) { chart.dispose(); chart = null; }
      live.innerHTML = '';
      chart = echarts.init(live, null, { renderer: 'canvas' });
      chart.setOption(opt, true);
      chart.resize();
      if (ro) ro.disconnect();
      ro = new ResizeObserver(() => chart && chart.resize());
      ro.observe(live);
      applyDecal();
      const q = new URLSearchParams(location.search);
      if (q.get('tip')) {
        chart.on('finished', () => {
          try { chart.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: 3 }); } catch (e) { }
        });
        setTimeout(() => {
          try { chart.dispatchAction({ type: 'showTip', seriesIndex: 0, dataIndex: 3 }); } catch (e) { }
        }, 900);
      }
    } catch (e) {
      live.innerHTML = '<div class="empty"><p>交互渲染失败：' + esc(e.message) + '</p></div>';
    }
  };

  btns.forEach(b => b.onclick = () => {
    btns.forEach(x => {
      x.classList.toggle('on', x === b);
      x.setAttribute('aria-pressed', x === b ? 'true' : 'false');
    });
    if (b.dataset.mode === 'live') showLive(); else showStatic();
  });

  if (decalBtn) {
    decalBtn.onclick = async () => {
      decalOn = !decalOn;
      if (!chart) {
        btns.forEach(x => {
          x.classList.toggle('on', x.dataset.mode === 'live');
          x.setAttribute('aria-pressed', x.dataset.mode === 'live' ? 'true' : 'false');
        });
        await showLive();
      }
      applyDecal();
      toast(decalOn ? '已开启无障碍花纹' : '已关闭无障碍花纹');
    };
  }

  if (new URLSearchParams(location.search).get('live')) {
    btns.forEach(x => x.classList.toggle('on', x.dataset.mode === 'live'));
    showLive();
  }
}
