---
name: echarts-stats
description: 本地统计图表与表格工坊。需要出图（柱/折/饼/散点/地图/热力/桑基/雷达/组合等）、需要把数据整理成可读表格、需要导出 PNG/SVG/CSV、或需要翻阅历史报表时使用。内置 ECharts 官方 455 个示例的离线索引（可按主题检索并直接渲染）；`choose.mjs` 会按数据形状自动推荐图族并判断该不该上 3D，`render-gl.mjs` 用本机 Chrome 出三维图。一个命令同时产出 SVG+PNG 或 HTML 表格，并自动归档进左侧栏报表库（http://127.0.0.1:7788）。
---

# echarts-stats · 本地统计图表与表格工坊

## 这是什么

三条能力，共用一套本地运行时（改数据即可重出图，不联网、不上传数据）：

1. **出图**：任意 ECharts option → SVG（矢量，可改字重/颜色）+ PNG（2x，直接贴文档）。
2. **出表**：CSV/JSON → 带斑马纹、数字右对齐、粘性表头的独立 HTML 表格页 + CSV。
3. **归档（默认行为）**：每张图、每张表**画出来就自动进** `library/`，不需要也不会漏掉 `--register`。报表库网页里按「图表/表格 → 细分类型」浏览、搜索、看详情、下载。只有明确不想留档时才加 `--no-register`。

455 个官方示例已离线索引在 `reference/examples.index.json`，支持 `--example <id>` 一键复现，再改 option 变成自己的图。

## 硬规则

1. **画出来就归档**：任何图表/表格，落盘即进 `library/`，默认行为，不需要 `--register`。除非用户明确说"别存/只临时看"，否则不加 `--no-register`。
2. **先选型再出图**：`choose.mjs` 跑一遍，按它给的 id 出图，别凭手感挑类型。
3. **本工作区不另起炉灶**：需要统计图/表时用本 skill，不要再用 matplotlib/Excel 另存一份到别处——那样数据就散在报表库之外了。
4. 出完图回一句"已归档 <id> / 标题"，让用户知道在库里的哪一条。

## 目录

```
<skill 根目录>\
├── SKILL.md
├── package.json                  echarts 6.1.0 / @resvg/resvg-js / esbuild
├── scripts/
│   ├── choose.mjs                选型引擎：数据形状 → 推荐图族 + 是否 3D
│   ├── render.mjs                出图、出表、入库、reindex、list
│   ├── render-gl.mjs             三维图（puppeteer-core + 本机 Chrome/WebGL）
│   ├── server.mjs                报表库服务（127.0.0.1:7788）
│   └── fetch_examples.mjs        重新抓取官方示例（一般不用跑）
├── reference/
│   ├── examples.index.json       455 条示例索引（id/title/titleCN/category/tags）
│   ├── chart-chooser.md          选型决策表：数据形状 → 图族 → 3D 判定 → 反模式
│   ├── examples/                 示例源码（TypeScript，渲染时用 esbuild 擦类型）
│   ├── map/                      china.json / world.json（地图类自动注册）
│   └── samples/                  演示用 CSV
├── library/
│   ├── index.json                全库索引（按归档时间倒序）
│   └── items/<id>/               meta.json / option.json / chart.svg / chart.png | table.html / data.csv
└── web/                          报表库前端（左栏分类 + 卡片 + 详情）
```

## 快速开始

```bash
cd C:/Users/lenovo/.dsh/skills/echarts-stats

# 1) 出图（同时产出 SVG + PNG，不入库）
node scripts/render.mjs --example bar-background --out out/渠道对比.png --title "各渠道订单量"

# 2) 出自己的图（option 写在 JSON 或 JS 里）
node scripts/render.mjs --option my-chart.json --out out/report.png --width 1200 --height 600

# 3) 出表（三行变一张可交付的表）
node scripts/render.mjs --table data.csv --register --title "2026 H2 销售明细" --category t-detail

# 4) 归档并进库（加 --register 才会进 library）
node scripts/render.mjs --example line-smooth --register --title "月度营收走势" --category trend --tags 营收,月度

# 5) 打开报表库
#    服务由 dsh 插件 dsh-echarts-stats 托管：dsh 启动即拉起、退出即关闭
start.cmd                          # 双击：直接开浏览器（复用 dsh 托管的实例）
node scripts/server.mjs            # 仅在 dsh 未运行时手工起一个独立实例
```

## 先选型，再出图

**不要跳过这一步。** 用户说"画个图"时，先让引擎判断数据该配什么图形：

```bash
node scripts/choose.mjs --csv data.csv          # 有数据文件
node scripts/choose.mjs --describe '{"rows":400,"measures":3,"categories":0}'   # 只有描述
node scripts/choose.mjs --csv data.csv --json   # 机读，便于脚本接力
```

输出包含：

| 字段 | 含义 |
|---|---|
| `shape` | 判定出的数据形状（时间序列 / 排行 / 矩阵 / 点云 …） |
| `needs3D` | 是否值得上三维，以及 `why3D` 的理由 |
| `recs` | 按优先级排的示例 id，第一个就是首选 |
| `avoid` | 针对这份数据的反模式提醒（如"饼图扇区超过 7 个"） |

判定规则与反模式清单在 `reference/chart-chooser.md`，要人工复核时读它。

**3D 的硬门槛**：深度轴必须承载真实数值（≥3 个连续维度或"两类目×一数值"的矩阵），且读者能交互。单指标排行、两数值+一分类，一律 2D——3D 只会让标签互相遮挡。`choose.mjs` 会把这条写进 `avoid`。

选定 id 之后：

```bash
# 2D：任意 option → SVG + PNG（默认 1200×600 @2x，自动入库）
node scripts/render.mjs --option my.json --title "标题"

# 2D：从官方示例起步，改 option 覆盖
node scripts/render.mjs --example bar-y-category --option patch.json --title "标题"

# 3D：走本机 Chrome + WebGL，只出 PNG，同样自动入库
node scripts/render-gl.mjs --example gl--bar3d-punch-card --title "标题"

# 例外：只是临时看一眼，不想留档
node scripts/render.mjs --example bar-simple --no-register --out /tmp/x.png
```

3D 的可用性与限制：

| 系列 | 状态 | 说明 |
|---|---|---|
| `bar3D` / `line3D` / `scatter3D` / `lines3D` | ✅ | 需数据内联；官方示例多依赖 `$.get` 外部数据，用 `reference/presets/scatter3d-cloud.json` 自填 `data`。`lines3D` 可挂 `coordinateSystem:'globe'` 画航线 |
| `map3D` | ✅ | 内置 china/world geojson，`render-gl.mjs` 自动 `registerMap`；着色只能整体系列色 + `regions[].height` 抬升（gl 2.0.9 的 visualMap 不联动） |
| `globe` | ✅ | 内置 `reference/asset/earth.jpg`（1920×960）；`shading` 必须设 `'color'`，`lambert` 下严重偏暗。叠加物：`lines3D` 定位正确、可做航线；`bar3D`/`scatter3D` 会整根飘到球外，不要用 |
| `surface` | ✅ | 换管线：`render-surface.mjs` 用 Canvas 2D 自算投影 + 画家算法 + Lambert 着色，零依赖 |
| `mapbox` | ❌ | 需 accessToken，用 `map3D` 替代（已明确不用 token） |

3D 图只有 PNG（WebGL / Canvas 都无法输出矢量）。**所有三维条目在详情页都可以点「3D 视图」交互**：`gl.html` 承接 echarts-gl 系列（bar3D / map3D / globe / scatter3D），`surface.html` 承接 Canvas 曲面，两者都支持拖拽旋转、滚轮缩放、双击复位。直链：`/?live=1#/item/<id>`。

模板：`reference/presets/map3d-china.json`（map3D 骨架，含 `regions` 高度写法）、`reference/presets/scatter3d-cloud.json`（三维点云骨架）。

### globe 出图要点

```jsonc
{ "globe": {
    "baseTexture": "reference/asset/earth.jpg",
    "shading": "color",
    "environment": "#0a1024",
    "atmosphere": { "show": true, "color": "#59a2ff", "glowPower": 2.6, "innerGlowPower": 7 },
    "viewControl": { "distance": 165, "alpha": 16, "beta": 88 }
} }
```

- `shading:'color'` 是关键，`lambert` 下 earth_atmos 贴图暗到看不清大陆
- `beta` 越大越往东：88 ≈ 非洲/欧洲，-25 ≈ 北美，-95 ≈ 太平洋
- 不要设 `heightTexture` + `displacementScale`，会把彩色贴图当高程图，表面全是噪点
- 贴图路径写相对 skill 根目录即可，渲染器自动转 `file://`

### 曲面出图

```bash
node scripts/render-surface.mjs --title "温度场" --alpha 34 --beta 38
node scripts/render-surface.mjs --csv grid.csv --out s.png   # x,y,z 三列
```

产物是 PNG + `surface.json`（完整网格数据），`meta.json` 里 `renderer:"canvas-surface"`。详情页的「3D 视图」会加载 `web/surface.html` 用同一份网格重绘，可鼠标拖拽改 alpha/beta。`surface.json` 是交互的前提，不要手删。

## render.mjs 参数

| 参数 | 说明 |
|---|---|
| `--option <file>` | option 文件；`.json` 按 JSON 解析，其它按 JS/TS 求值（可用函数 formatter） |
| `--example <id>` | 直接复现官方示例；支持 id 前缀或 title 匹配（`--example pie-rose`） |
| `--table <file>` | CSV / JSON → HTML 表格，此时 `--out` 可省 |
| `--out <path>` | 输出文件；扩展名决定格式（`.svg` / `.png` / `.html`） |
| `--width/--height` | 画布尺寸，默认 1200×600 |
| `--scale <n>` | PNG 放大倍数，默认 2（=2400×1200 实像素） |
| `--theme dark` | 暗色主题（PNG/SVG 深色底） |
| `--no-register` | 跳过入库，只把文件写到 `--out`（默认是入库） |
| `--decal` | 无障碍花纹：给系列叠加纹理（柱/饼/面积最明显），色盲友好；同时开启 aria 描述 |
| `--title / --subtitle` | 标题（也写进 meta，报表库卡片显示） |
| `--category <c>` | 归档分类，省略则按 series 类型自动判定 |
| `--tags a,b` | 标签，参与报表库搜索 |
| `--register` | 写入 library 并刷新 index.json |
| `--list` / `--reindex` / `--inspect <file>` | 列出全库 / 重建索引 / 查看某图表实际 option |

退出码非 0 表示渲染失败；脚本不静默吞错，stderr 会指出是 option 还是地图/数据的问题。

## 分类规则（自动）

`--category` 省略时按 option 内容判定，映射到报表库左栏：

| 分类 | code | 判定依据 |
|---|---|---|
| 趋势 | `trend` | line / area 单值序列、时间轴 |
| 对比 | `compare` | bar（非堆叠占比）、多头对比 |
| 占比 | `share` | pie / doughnut / funnel / treemap / sunburst |
| 分布 | `distribution` | scatter / effectScatter / boxplot / candlestick |
| 关系 | `relation` | graph / sankey / tree / chord |
| 地理 | `geo` | map / geo / lines / 散点地图 |
| 热力/时序 | `heat` | heatmap / calendar / themeRiver / gauge |
| 组合 | `combo` | radar / parallel / custom / 多类型混排 |
| 明细/汇总/交叉/排行 | `t-detail` `t-summary` `t-cross` `t-rank` | 表格必须显式指定 |

## 选型速查（先想清楚要讲什么，再选图）

| 你要说明的事 | 用这个 | 示例 id |
|---|---|---|
| 数值随时间怎么变 | 折线 / 堆叠面积 | `line-smooth` `area-stack-gradient` |
| 谁高谁低 | 横向/纵向柱 | `bar-background` `bar-stack` |
| 构成占比 | 饼 / 环 / 漏斗 | `pie-rose` `funnel-customize` |
| 两个指标的关系 | 散点 / 气泡 | `scatter-simple` `bubble-gradient` |
| 流向与转化 | 桑基 / 漏斗 | `sankey-simple` `funnel-customize` |
| 地域分布 | 地图 + 散点/飞线 | `geo-lines` `map-usa` |
| 时段密度 | 热力图 / 日历 | `heatmap-cartesian` `calendar-horizontal` |
| 多维度打分 | 雷达 | `radar` |
| 明细对账 | 表格 `t-detail` | `--table data.csv` |

更多示例：`grep -i "关键词" reference/examples.index.json`，或
`node -e "const i=require('./reference/examples.index.json');i.examples.filter(e=>/pie/.test(e.id)).forEach(e=>console.log(e.id,'|',e.titleCN))"`

## 报表库（左栏入口）

`http://127.0.0.1:7788`

- 左栏：全部归档 / 图表（趋势·对比·占比·分布·关系·地理·热力·组合）/ 表格（明细·汇总·交叉·排行）/ 最近 7 天 / 搜索结果；每项带实时计数，空分类自动隐藏。
- 主区：卡片网格显示缩略图、类型角标、分类徽章、数据点数/行数、相对时间；右上可切「标准 / 紧凑」。
- 详情：`#/item/<id>`，大图或表格 iframe、元信息、标签、option 源码（图表）、下载 SVG/PNG 或 CSV/HTML。
- **深色模式**：右上角按钮切换，首次按系统 `prefers-color-scheme`，之后记忆在 `localStorage['el-theme']`；外链可强制 `?theme=dark` / `?theme=light`（嵌入 iframe 时 dsh 侧栏面板会跟随 dsh 主题）。深色下缩略图与图表区仍保持白底，避免反色破坏坐标轴可读性。
- **无障碍花纹**：交互图工具栏的方块图标（或直链 `?live=1&decal=1`）给系列叠加纹理，色盲友好；出图时加 `--decal` 可把花纹烘进 PNG/SVG。折线类图纹理会弱一些。
- 图表详情有 **静态图 / 交互图** 两个模式：交互图用浏览器里的 echarts 渲染同一份 `option.json`，悬停出数值、点图例筛选系列、`dataZoom` 拖动缩放、brush 刷选都可用；外链 `?live=1` 可直接落到交互模式，`&tip=1` 会自动弹一个 tooltip 示例。
- 快捷键：`/` 聚焦搜索，`Esc` 清空。
- 路由可收藏：`#/k/chart/trend`、`#/k/table/t-detail`、`#/recent`、`#/q/营收`。

## 常见坑

1. **示例源码是 TypeScript**：直接 `vm.run` 会报 `Missing initializer in const declaration`；本 skill 已用 esbuild `loader:'ts'` 擦除，勿改成裸 eval。
2. **函数会被 JSON 抹掉**：`JSON.stringify` 克隆 option 会丢 `formatter` 函数导致 label 显示错乱；`cloneKeepFns()` 已保留函数。
3. **地图必须先 registerMap**：`ensureMaps()` 会扫描 option 中的 `map` 名并从 `reference/map/*.json` 注册；缺文件时只 warn 不崩。
4. **GL 系列不支持 SVG SSR**（globe / bar3D / scatterGL / lines3D），会报 `SVG render mode doesn't support...`；需要三维就换 `renderer:'canvas'` 并用 `chart.getDataURL()`。
5. **中文乱码**：PNG 走 resvg，需 `loadSystemFonts:true` + `fontFamily: 'Microsoft YaHei'`，已内置。
6. **服务端口占用**：`node scripts/server.mjs --port 7799`。

## 与其他 skill 的衔接

- 需要浏览器抓数据 → `agent-browser` / `browser-skill`，拿到 CSV 后回到本 skill 出图。
- 需要写进 Word/PPT/Excel → `office-docx` / `office-pptx` / `office-xlsx`，PNG 直接插入。
- 需要复杂前端页面 → `frontend-design`；报表库本身走静态页，无需构建。
