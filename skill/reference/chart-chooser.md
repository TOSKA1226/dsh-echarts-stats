# 图表选型决策表

出图前先跑一遍 `node scripts/choose.mjs --csv data.csv`（或 `--describe` 描述数据），它会给出推荐 id 与反模式警告。这份表是它背后的规则，也用于人工复核。

## 一、先看数据形状

| 数据形状 | 判据 | 首选 | 备选 | 别用 |
|---|---|---|---|---|
| 时间 × 单指标 | 一个日期列 + 一个数值列 | `line-smooth` | `area-basic`、数据点多于 300 用 `calendar-horizontal` | 饼图 |
| 时间 × 多指标 | 日期列 + ≥2 个数值列 | `line-multi`（多条折线） | 量纲差异大用双轴 `line-bar`；占比变化用 `area-stack` | 堆叠柱（离散时点才用） |
| 时间 × 类目 × 数值 | 日期 + 类目 + 数值 | `themeRiver` | 类目少时多条折线 | 三维（三个里有两个是分类，浪费深度轴） |
| 单类目 × 单指标 | 类目 ≤ 6 | `pie-simple` | `bar-simple` | 超过 7 个扇区的饼图 |
| 单类目 × 单指标（排行） | 类目 7–30，需要比大小 | 横向条形 `bar-y-category` | `treemap-simple`（层级占比） | 饼图、玫瑰图 |
| 单类目 × 多指标 | 类目 + ≥2 数值列 | `bar-grouped` | 量纲差大 → `line-bar` 双轴 | 堆叠（总量有意义才堆叠） |
| 两类目 × 一数值 | 两个分类列 + 一个数值 | `heatmap-cartesian` | 类目都 ≤ 30 且想做成立体 → `bar3D` | 分组柱超过 3 组 |
| 两数值 | 两个连续数值，无类目 | `scatter-simple` | 带气泡大小 → `bubble-gradient` | 折线（顺序无意义） |
| 三数值及以上 | ≥3 个连续数值列 | `scatter3D` / `bar3D` | 降维到两维 + 颜色映射 `scatter-simple` | 2D 里塞第三个维度靠颜色（色盲不友好） |
| 层级/流向 | 有 source/target 或父子关系 | `sankey-simple` | 关系网 `graph-simple`、和弦 `chord-simple` | 饼图套娃 |
| 地理 | 有经纬度或省市区名 | `geo-lines` / `map-scatter` | 需要底图时先确认 `reference/map/` 有对应 geojson | 用坐标硬凑柱状图 |
| 金融 OHLC | 有开高低收四列 | `candlestick-simple` | — | 折线 |
| 转化/流失 | 有阶段与人数 | `funnel-customize` | `sankey-simple` | 饼图 |
| 多维对比（3–8 维） | 多个指标衡量同一批对象 | `radar` | 表格 + 迷你条形 | 雷达超过 8 轴 |

## 二、什么时候才上 3D

3D 只在**深度轴承载真实数值**时成立。三条同时满足才推荐：

1. 有 **≥3 个连续维度**（或两个类目 + 一个数值构成的矩阵），第 3 维不是颜色装饰；
2. 数据量能让立体结构看出来：矩阵 ≤ 30×30，点云 30–5000 点；
3. 读者有交互能力（网页 / 可旋转），静态打印的 3D 柱会互相遮挡。

否则宁可 2D + 颜色/大小映射。`choose.mjs` 会把这条写进 `avoid`。

| 场景 | 3D 合适吗 | 原因 |
|---|---|---|
| 时段 × 星期 × 打卡次数 | ✅ `bar3D` | 两个类目构成平面，高度是第三维，立体后一眼看出双峰 |
| 三维空间中的点（x/y/z 都是测量值） | ✅ `scatter3D` | 深度就是数据 |
| 两个数值 + 一个分类 | ❌ | 分类用颜色/分面即可，深度轴浪费 |
| 单指标排行 | ❌ | 纯装饰，阅读成本上升 |
| 曲面 z=f(x,y) | ✅ | `render-surface.mjs`（Canvas 自绘），详情页可拖拽旋转；echarts-gl 的 `surface` 系列本身仍会崩，不要用 |
| 地球/航线 | ✅ | `globe` 已内置 `reference/asset/earth.jpg`，`shading:'color'`；要精确航线点仍建议 `geo-lines` 平面版 |

## 三、反模式（看到就换）

- 饼图扇区 > 7：改用条形排行，人眼比较角度远不如比较长度。
- 双 Y 轴：只在两个指标量纲差 10 倍以上、且读者知道看哪根轴时用；否则拆成两张图。
- 堆叠柱表示"趋势"：堆叠后中间系列基线在动，读者读不出趋势，改用多条折线。
- 3D 饼图 / 3D 环形：深度不承载数据，纯装饰，且遮挡标签。
- 用颜色区分 > 8 个类别：改用分面或直接上表格；必须用时开 `--decal` 加纹理。
- 雷达图轴数 > 8 或各轴量纲不同：先归一化，否则形状由量纲决定，没有信息量。
- 折线连分类数据：x 轴无序时折线暗示了不存在的连续性。

## 四、配色与可读性

- 系列 ≤ 5 用默认色板；> 5 优先换图形（分面/小倍数），而不是加颜色。
- 需要色盲友好：出图加 `--decal`，网页里点花纹按钮。
- 数值标签：柱子 < 12 根时直接标在柱上；折线只在端点或极值标。
- 时间轴刻度：超过 30 个点必须配 `dataZoom`，否则刻度糊成一片。

## 五、命令速查

```bash
# 让脚本自己判断
node scripts/choose.mjs --csv data.csv
node scripts/choose.mjs --describe '{"rows":400,"measures":3,"categories":0}'
node scripts/choose.mjs --csv data.csv --json      # 机读

# 按推荐出图（2D）——默认自动进报表库
node scripts/render.mjs --example bar-y-category --option my.json --title "…"

# 按推荐出图（3D，走本机 Chrome + WebGL）——同样自动入库
node scripts/render-gl.mjs --example gl--bar3d-punch-card --title "…"

# 只临时看一眼，不留档（例外情况）
node scripts/render.mjs --example bar-y-category --no-register --out /tmp/x.png
```

## 六、已知限制

| 项 | 状态 |
|---|---|
| `bar3D` / `scatter3D` / `lines3D` / `map3D` | ✅ 可渲染、可入库、网页里可拖拽 |
| `map3D`（内置 china/world geojson） | ✅ 离线可用；`registerMap` 由 render-gl.mjs 自动注入；但 `visualMap` 着色与 `regions[].itemStyle.color` 在 gl 2.0.9 下不生效，只能整体系列色 + `regions[].height` 抬升 |
| `surface` 系列（echarts-gl） | ❌ 初始化崩 `CHANGABLE_METHODS`，5.0.2–5.6.0 全部复现；替代品 `render-surface.mjs` 已可用且可交互 |
| `globe` | ✅ 内置 `reference/asset/earth.jpg`；必须 `shading:'color'`；叠加用 `lines3D`（航线定位正确），`bar3D`/`scatter3D` 挂 globe 会飘在球外 |
| `mapbox` / `mapbox3D` | ❌ 需 accessToken，离线不可用，用 `map3D` 替代 |
| 3D 出图依赖 | 需本机 Chrome（puppeteer-core 调用），没有 Chrome 时降级为 2D |
| 3D 静态图 | 只有 PNG，没有 SVG（WebGL 画不出矢量） |

## 三维能力实际状态（2026-12 实测）

| 系列 | 可用 | 出图命令 | 备注 |
|---|---|---|---|
| `bar3D` | ✅ | `render-gl.mjs` | 最稳，矩阵类数据首选 |
| `scatter3D` | ✅ | `render-gl.mjs` | 官方示例要外部数据，自己组 `data` 即可（4000 点流畅） |
| `line3D` | ✅ | `render-gl.mjs` | 正交投影，适合轨迹 |
| `map3D` | ✅ | `render-gl.mjs` | 内置 china/world；只能统一色 + 区域抬高 |
| `globe` | ✅ | `render-gl.mjs` | 内置地球贴图；`shading:'color'`；叠加物定位不准 |
| `surface` | ✅ | `render-surface.mjs` | 走 Canvas 管线，不是 echarts |
| `mapbox` | ❌ | — | 需 token，不做 |

判断该不该上 3D 的门槛不变：深度轴要有真实数值、数据量撑得住、读者能交互。达不到就用 2D。
