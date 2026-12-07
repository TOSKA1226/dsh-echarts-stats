# v1.0.0 — 把 ECharts 报表库装进 dsh

首个可用版本。核心目标：让 AI 画图这件事从「生成一张 PNG 就结束」变成「图是可复用的资产」。

## 亮点

### 1. 455 个官方示例，离线可检索
`reference/examples/` 内置了 ECharts 官方全部示例源码与索引（id / 标题 / 分类 / 标签 / 是否依赖外部数据）。出图时按主题挑一个跑通过的模板改数据，而不是让模型凭记忆写 option —— 这是渲染失败率最大的一项改进。

### 2. 渲染即归档
任何图表/表格落盘都会写进 `library/items/<id>/`：

```
meta.json     元信息（分类、维度、系列、尺寸、脚注）
option.json   完整配置，改配色/换数据可重渲染
data.csv      数据副本
chart.svg     SVG（2D）
chart.png     PNG（2x 实像素）
surface.json  曲面网格（仅曲面）
```

`library/index.json` 是派生索引，`--reindex` 可随时重建。

### 3. 本地报表库网页
`127.0.0.1:7788`，左侧栏按 9 类图 + 4 类表分组，支持搜索、标准/紧凑两档布局、深色模式（跟随系统 / 手动切换 / `?theme=dark`）。

详情页三态：

| 类型 | 载体 | 交互 |
|---|---|---|
| 2D 图表 | 内嵌 echarts | 悬停数值、点图例筛选、dataZoom |
| GL 三维 | `gl.html`（echarts5 + echarts-gl） | 拖拽旋转、滚轮缩放、右键平移 |
| 曲面 | `surface.html`（Canvas 2D） | 拖拽旋转、滚轮缩放、双击复位 |

每条记录可下 SVG / PNG / CSV，可查看 option 源码。

### 4. 选型引擎
`choose.mjs` 读 CSV 或数据描述，判断数据形状 → 推荐图族 → 判断该不该上 3D → 输出反模式提醒。先选型再出图，避免「一有数据就上饼图」。

### 5. 三维覆盖到 echarts-gl 的坑之外

| 系列 | 方式 |
|---|---|
| `bar3D` / `scatter3D` / `line3D` / `lines3D` | puppeteer-core 驱动本机 Chrome 跑 WebGL |
| `map3D` | 内置 china / world geojson，自动 `registerMap` |
| `globe` | 内置地球贴图；`lines3D` 可做航线 |
| `surface` | **自写 Canvas 2D 管线**（echarts-gl 2.0.9 的 surface 会崩，改用投影 + 画家算法 + Lambert 着色复刻） |
| `mapbox` / `mapbox3D` | 不支持，需要 accessToken，用 `map3D` 替代 |

### 6. dsh 插件
插件负责两件事：dsh 启动时拉起报表服务（已占用端口则复用），退出时回收（子进程监听 stdin，宿主消失即自退）；侧栏注册「报表库」图标，主区 iframe 加载，跟随 dsh 主题。

## 安装

```bash
git clone https://github.com/TOSKA1226/dsh-echarts-stats.git
cd dsh-echarts-stats/skill
npm install
cp -R . ~/.dsh/skills/echarts-stats     # 或 xcopy 到 %USERPROFILE%\.dsh\skills\echarts-stats
node scripts/server.mjs --port 7788
```

## 快速开始

```bash
node scripts/choose.mjs --csv data.csv
node scripts/render.mjs --example bar-simple --title "各渠道订单量" --category compare
node scripts/render.mjs --table data.csv --title "明细" --category t-detail
node scripts/render-gl.mjs --option opt3d.json --title "三维柱"
node scripts/render-surface.mjs --csv grid.csv --title "温度场"
```

## 已知限制

- 三维只能出 PNG（WebGL / Canvas 出不了矢量）
- `map3D` 的 `visualMap` 在 echarts-gl 2.0.9 下不联动，只能用整体系列色 + `regions[].height`
- `bar3D` / `scatter3D` 挂 `coordinateSystem:'globe'` 会飘在球外（上游 bug），球面叠加请用 `lines3D`
- 表格详情页是静态 HTML，暂无列排序 / 筛选
- 中文字体用系统字体，跨机器可能缺字
- 三维出图依赖本机 Chrome（`CHROME_PATH` 可指定）

## 依赖与致谢

- [Apache ECharts](https://echarts.apache.org/) — 6.1.0（服务端 SSR）/ 5.5.1 + echarts-gl 2.0.9（浏览器 3D）
- [@resvg/resvg-js](https://github.com/thx/resvg-js) — SVG 转 PNG
- [puppeteer-core](https://github.com/puppeteer/puppeteer) — 驱动本机 Chrome
- 示例源码来自 [apache/echarts-examples](https://github.com/apache/echarts-examples)（Apache-2.0）
- 地球贴图来自 [three.js](https://github.com/mrdoob/three.js) examples/textures

## 全离线

运行时不访问任何网络服务：示例、地图、贴图、依赖全在本地。唯一外部依赖是本机 Chrome 可执行文件（不是网络请求）。
