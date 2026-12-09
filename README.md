# dsh-echarts-stats

<p align="center">
  <a href="https://github.com/TOSKA1226/dsh-echarts-stats/releases/tag/v1.0.0"><img alt="release" src="https://img.shields.io/badge/release-v1.0.0-2f6fed"></a>
  <img alt="license" src="https://img.shields.io/badge/license-MIT-2ea44f">
  <img alt="offline" src="https://img.shields.io/badge/offline-100%25-8957e5">
  <img alt="contributors" src="https://img.shields.io/badge/contributors-TOSKA1226%20%C3%97%20DeepSeek-ff8a3d">
</p>

把 **ECharts 报表库** 装进 dsh（DeepSeek Harness）：dsh 启动时自动拉起本地报表服务，侧边栏多一个入口；agent 每画一张图、做一张表，都自动归档进库里，按类型分类、可溯源、可重渲染。

全程离线，不依赖任何云端渲染、不需要 API Key。

---

## 它解决什么问题

大模型画图有三个老毛病：

1. **配置写错** —— ECharts option 字段多、版本间有差异，模型凭记忆写经常渲染不出来。
2. **产物丢失** —— 画完一张 PNG 塞进对话，下次要改配色、换数据，全部从头再来。
3. **散落各处** —— 同一份项目数据，图在聊天记录里、表在 Excel 里、截图在桌面，没人知道哪张是最新的。

这个项目对应三条：

1. 内置 **455 个官方示例的离线索引**，按主题检索 → 直接渲染，改数据就行，不靠模型背 API。
2. **渲染即归档**：每条产物都存 `option.json` + `data.csv` + `chart.svg/png`，以后改配置重渲染，不用重画。
3. **本地报表库**（`127.0.0.1:7788`）：左侧栏按 9 类图 + 4 类表分组，卡片列表，点进详情看大图、元信息、option 源码、下载。

---

## 功能

### 出图

| 能力 | 说明 |
|---|---|
| 选型引擎 | `choose.mjs` 读 CSV 或数据描述，判断数据形状 → 推荐图族 → 判断该不该上 3D → 给出反模式提醒 |
| 2D 图表 | 折线/柱状/饼图/散点/漏斗/树图/桑基/雷达/地图/热力/日历/组合等 |
| 表格 | CSV → 带样式的 HTML 表格 + CSV 副本，自动归入明细/汇总/交叉/排行四类 |
| 无障碍花纹 | `--decal` 给系列叠加纹理，色盲友好 |
| 深色出图 | `--theme dark` |

### 三维

| 系列 | 状态 | 备注 |
|---|---|---|
| `bar3D` / `line3D` / `scatter3D` / `lines3D` | ✅ | `puppeteer-core` 驱动本机 Chrome 跑 WebGL |
| `map3D` | ✅ | 内置 china / world geojson，自动注册 |
| `globe` | ✅ | 内置地球贴图；`lines3D` 可做航线 |
| `surface`（曲面） | ✅ | 自写 Canvas 2D 管线（投影 + 画家算法 + Lambert 着色），不依赖 echarts-gl |
| `mapbox` / `mapbox3D` | ❌ | 需要 accessToken，用 `map3D` 替代 |

### 报表库网页

- 左侧栏分类导航 + 搜索，右侧卡片网格（标准/紧凑两档）
- 详情页三态：**静态图 / 交互图 / 3D 视图**
  - 2D：悬停看数值、点图例筛选、dataZoom 拖拽缩放
  - 3D：拖拽旋转、滚轮缩放、右键平移
  - 曲面：拖拽旋转、滚轮缩放、双击复位
- 深色模式（跟随系统 / 手动切换 / `?theme=dark` 强制）
- 每条记录可下 SVG、PNG、CSV，查看 option 源码

---

## 截图

| 报表库列表 | 2D 交互 |
|---|---|
| ![library](docs/library.png) | ![2d](docs/interactive.png) |

| 三维地图 | 曲面 |
|---|---|
| ![map3d](docs/map3d.png) | ![surface](docs/surface.png) |

---

## 目录结构

```
dsh-echarts-stats/
├── plugin/                  dsh 插件（Host + Client）
│   ├── index.js             拉起/回收报表服务，探测端口，--watch-stdin
│   ├── client.js            注册侧栏图标 + 主面板 iframe
│   ├── cordis.patch.yml     插件配置（port / libraryRoot / autoStart）
│   └── locale/ docs/ icon.svg
└── skill/                   skill 本体
    ├── SKILL.md             agent 操作手册
    ├── scripts/
    │   ├── choose.mjs       选型引擎
    │   ├── render.mjs       2D 出图 + 表格 + 归档
    │   ├── render-gl.mjs    3D（Chrome + WebGL）
    │   ├── render-surface.mjs 曲面（Canvas 2D）
    │   └── server.mjs       报表库服务
    ├── web/                 前端（含 vendor/ 里的 echarts 本地副本）
    └── reference/
        ├── examples/        455 个官方示例源码
        ├── examples.index.json
        ├── map/             中国 / 世界 geojson
        ├── asset/           地球贴图
        ├── presets/         3D 配置模板
        └── chart-chooser.md 完整选型决策表
```

---

## 安装

### 前置

- Node.js ≥ 20（开发环境 24.15）
- 需要 3D 出图的话：本机 Chrome / Edge（`CHROME_PATH` 可指定路径）
- dsh 0.71+（只想当命令行工具用，可以不装 dsh）

### 1. 放置 skill

```bash
git clone https://github.com/TOSKA1226/dsh-echarts-stats.git
cd dsh-echarts-stats/skill
npm install           # 只装 echarts + @resvg/resvg-js，约 87 MB
```

然后把 `skill/` 整个目录放到 dsh 的 skill 目录：

```bash
# Windows
xcopy /E /I skill "%USERPROFILE%\.dsh\skills\echarts-stats"
# macOS / Linux
cp -R skill ~/.dsh/skills/echarts-stats
```

### 2. 装插件（可选，装了才有侧栏入口和自动启停）

```bash
cd ../plugin
# 让 dsh 识别为本地插件（具体命令随 dsh 版本，见 docs/DETAIL.md）
```

或者不用插件，直接手动起服务：

```bash
cd ~/.dsh/skills/echarts-stats
node scripts/server.mjs --port 7788
# 浏览器打开 http://127.0.0.1:7788
```

---

## 用法

```bash
cd ~/.dsh/skills/echarts-stats

# 0) 先选型
node scripts/choose.mjs --csv data.csv

# 1) 从官方示例起步（推荐）
node scripts/render.mjs --example bar-simple --title "各渠道订单量" --category compare

# 2) 自己的 option
node scripts/render.mjs --option opt.json --title "月度营收" --tags 营收,月度

# 3) 表格
node scripts/render.mjs --table data.csv --title "明细" --category t-detail

# 4) 三维
node scripts/render-gl.mjs --option opt3d.json --title "三维柱"

# 5) 曲面
node scripts/render-surface.mjs --csv grid.csv --title "温度场"

# 维护
node scripts/render.mjs --list      # 列出库内容
node scripts/render.mjs --reindex   # 重建索引
```

**默认行为：画出来就归档。** 要临时看、不入库，加 `--no-register`。

### 常用参数

| 参数 | 说明 |
|---|---|
| `--width / --height` | 画布尺寸，默认 1200×600 |
| `--scale 2` | PNG 放大倍数 |
| `--theme dark` | 深色底 |
| `--decal` | 无障碍花纹 |
| `--out path` | 额外导出一份到指定路径（不影响入库） |
| `--no-register` | 不入库 |

---

## 原理

```
dsh 启动
  └─ 插件 index.js
       ├─ 探测 7788 是否已被占用 → 复用
       └─ 没有 → spawn(process.execPath, ['server.mjs','--port','7788','--watch-stdin'])

agent 出图
  └─ node scripts/render*.mjs
       ├─ 生成 svg / png / table.html / surface.json
       ├─ 写 library/items/<id>/meta.json
       └─ 更新 library/index.json

浏览器
  └─ 侧栏入口 → iframe → http://127.0.0.1:7788
       └─ 读 /api/index → 渲染卡片 → 详情页按类型选渲染器
```

- 2D 走服务端 SSR（`echarts` + `resvg`），无浏览器依赖
- 3D 走本机 Chrome 的 WebGL，截图落盘
- 曲面走自写 Canvas 管线，纯 JS
- 网页端 2D 交互用 `web/vendor/echarts.min.js`，3D 交互用 `echarts5 + echarts-gl`

---

## 已知限制

- 3D 只能出 PNG，WebGL / Canvas 出不了矢量
- `surface` 用的是自写渲染器，不是 echarts-gl 原生系列（后者在 2.0.9 下会崩）
- `map3D` 的 `visualMap` 在 echarts-gl 2.0.9 下不联动，只能用整体系列色 + `regions[].height` 表达数值
- `bar3D` / `scatter3D` 挂 `coordinateSystem:'globe'` 会飘在球外（上游 bug），球面叠加请用 `lines3D`
- 表格详情页目前是静态 HTML，没有列排序 / 筛选
- 中文字体用系统字体，跨机器可能缺字

更细的坑与排障见仓库内 `plugin/docs/DETAIL.md` 与 `skill/SKILL.md`。

---

## 许可

MIT。内置的 ECharts 示例源码来自 [apache/echarts-examples](https://github.com/apache/echarts-examples)（Apache-2.0），地图 geojson 与地球贴图版权归各自来源。

---

## 贡献者

| 贡献者 | 分工 |
|---|---|
| [TOSKA1226](https://github.com/TOSKA1226) | 需求定义、数据设计、产品判断、验收与发布 |
| **DeepSeek** | 代码实现：选型引擎、渲染管线（2D SSR / 3D WebGL / 曲面 Canvas）、报表库前端与服务、插件与文档 |

这个仓库的代码主体由 AI 协作完成——需求、取舍、验收由人把关，实现由模型落地，出问题一条条改到能跑为止。


---

## 产物与清理

渲染默认**不往仓库目录写任何东西**：

| 操作 | 写到哪里 | 需不需要清理 |
|---|---|---|
| `render.mjs --out x.png` | 你指定的路径 | 不需要 |
| `render-gl.mjs`（无 `--out`） | `%TEMP%\echarts-gl-preview.png` | 系统自己会清 |
| `render-surface.mjs`（无 `--out`） | `%TEMP%\echarts-surface-preview.png` | 系统自己会清 |
| 带 `--register` | `library/items/<id>/` 四到六个文件 | 是产物，别删 |
| 3D 渲染的临时 HTML | `%TEMP%\.echarts-gl-<pid>-<ts>.html`，渲染完即删 | 不需要 |
| Chrome 临时 profile | `%TEMP%`，puppeteer 关闭时删除 | 不需要 |

单条目典型体积：

```
chart.png     PNG，2× 实像素，普通图 130–260 KB，3D 图 600 KB–1 MB
chart.svg     SVG，2D 图才有，20–40 KB
option.json   完整配置，1–5 KB
meta.json     元信息，<1 KB
table.html    HTML 表格（仅表格条目）
data.csv      数据副本（仅表格条目）
```

清理历史报表：

```bash
# 删单条
rm -rf library/items/<id>
node scripts/render.mjs --reindex

# 清空整个库
rm -rf library/items/*
node scripts/render.mjs --reindex
```

报表库服务启动时会比对磁盘与 `index.json`，手动删掉的条目自动从索引里摘除，不会出现点不开的幽灵卡片。
