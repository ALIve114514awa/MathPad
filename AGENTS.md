# Math Pad 开发指引

## 语言偏好

在 Codex CLI 会话中，默认使用简体中文与用户交流，包括进度说明、解释和最终答复。用户明确要求其他语言时遵循用户要求。代码、命令、文件名和必要的原始错误信息保留原文，并在有帮助时用中文解释。

## 分支分工

- `main` 仅做算法适配和显示适配。保留现有界面和操作流程，可修复计算、推导、公式排版、图像标注及窗口缩放下的显示问题。
- `codex/material-workbench` 负责工作台前端重构，包括导航、布局、控件、主题和动效。沿用现有数学计算与推导，保留桌面窗口行为。
- 本机使用两个 Git 工作树并行开发。`MathPad-UI` 对应 `codex/material-workbench`，同级的 `Math pad - main` 对应 `main`。用 `git worktree list` 核对实际路径，在对应目录内修改、验证、暂存和提交。保持两个目录的分支分配。
- 开始修改前核对当前分支。跨分支需求拆分提交，算法和显示修复从 `main` 同步到前端分支，避免把前端重构带入 `main`。具体示例见[分支分工](docs/DEVELOPMENT.md#分支分工)。

## 项目与入口

Math Pad 是面向课堂的数学演示工作台。教师点击屏幕边缘的悬浮球即可打开工作台，向学生演示函数图像、变化过程和曲线特性，讲解导数、点与连线及数列。当前版本使用 Electron，面向 Windows 10 / 11 x64。用户入口是仓库根目录的 `MathPad.exe`，运行时需要同级的 `runtime/` 与 `portable-manifest.json`。

- 工作台始终按普通窗口设计，包括希沃大屏。禁止主动全屏、强制最大化或单独设计全屏大屏模式。保留 Windows 原生标题栏、手动调整窗口大小、任务栏最小化与恢复行为。
- 主窗口生命周期、单实例、托盘和本地资源路由在 `src/main.cjs`。新增本地页面资源时，将对应路径加入这里的资源映射。
- 悬浮球窗口和拖动入口在 `src/floating-window.cjs`，吸附和收起在 `src/floating-dock.cjs`，外观和输入事件在 `src/ui/floating.*`。悬浮球置顶且不抢焦点。默认启动只显示屏幕左边缘的悬浮球，点击球或托盘图标才打开工作台。
- `src/settings.cjs` 负责校验和持久化设置。设置页和托盘的「启用悬浮窗」都使用 `showBall`。设置和悬浮球位置保存在 Electron 用户配置目录，分别使用 `settings.json` 和 `floating-window.json`。
- 设置分类使用 `#settings-nav` 中的标签和对应的 `tabpanel`。外观偏好由 `src/ui/settings-page.mjs` 单独保存在本机工作台的 `localStorage`，避免另一个版本写入设置时覆盖配色和字号。
- 工作台由 `src/ui/renderer.mjs` 协调。`src/ui/curve-analysis.mjs` 是教材推导的计算入口，由计算线程调用。`src/ui/graph.mjs` 负责绘制曲线和标记已得出的结果。公式处理复用 `src/ui/expression.mjs`、`src/ui/mathml.mjs` 和 `src/ui/python-expression.mjs`。Python 模式使用本地表达式解析器，支持直接输入 `sin(x)`、`sqrt(x)`。
- 数列与求导的界面入口在 `src/ui/calculator.mjs`，计算通过 `calculation-worker.js` 调用 `calculations.mjs`。导数教学的图像联动和公式分组分别在 `src/ui/derivative-lesson.mjs` 和 `src/ui/derivative-group.mjs`。

## 精确数学输出

- 程序生成并展示的数学结果一律使用精确式，包括坐标轴数字、点坐标、方程、分析结论和推导过程。能约分就约分，适合因式分解就保留可核验的因式乘积。整数、最简分数、根式和含 π 等常数的表达式均可作为答案。
- 计算按用户输入的十进制原文构造有理数。化简时保留原式的定义域与成立条件。暂时无法化简或验证时，显示所用公式、已知量的代入和待求条件。浮点值仅供内部绘图、拖动和动画使用。图上自由取点的坐标用点的符号表示，直到用户输入精确坐标。

## 开发与验证

- 使用 Node.js 24。PowerShell 中可用 `npm.cmd ci` 安装锁定依赖，`npm.cmd start` 运行源码，`npm.cmd test` 运行单元测试。集成检查的入口列在 [开发与打包](docs/DEVELOPMENT.md)。
- 小改动做一次与修改直接相关的验证即可。按改动风险选择单元测试或定向界面检查，涉及多个模块或交付流程时扩大验证范围。
- 验证启动、设置、托盘或窗口行为时使用独立的临时用户配置。现有集成脚本会建立隔离配置，手动启动可传入 `--user-data-dir=<临时目录>`。
- 绘图、画点和连线、键盘输入、排版和计算都在本地运行。GeoGebra 离线资源与校验清单在 `vendor/geogebra/`。手写使用 WIRIS 在线演示，画板下方始终可以直接输入。

## 便携版与提交

- 需要更新根目录便携版时，先从托盘完全退出占用运行文件的 Math Pad，再在 Windows x64 上运行 `npm.cmd run portable:local`。该命令同时更新根目录启动器、`runtime/` 和校验清单。可用 `npm.cmd run verify:portable` 校验，目标机器也可运行 `MathPad.exe --verify`。
- `portable:local` 用于本地便携版交付。需要发行 ZIP 时按 [开发与打包](docs/DEVELOPMENT.md) 使用对应的打包命令。
- 提交便携版时把配套应用源码、启动器、运行文件和校验清单一起提交。构建和测试临时文件放在忽略目录 `out/` 或系统临时目录。离线资源和随包许可都按 [第三方声明](THIRD_PARTY_NOTICES.md) 随包交付。
