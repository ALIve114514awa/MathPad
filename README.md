# Math Pad

Math Pad 是面向课堂的数学演示工作台。点击屏幕边缘的悬浮球即可打开工作台，向学生展示函数图像和变化过程，一起观察交点、极值等曲线特性。也可以演示导数、点与连线，并查看数列的计算过程。

当前版本 **0.5.2**，适用于 **Windows 10 / 11 x64**，包括运行 Windows 10 的希沃大屏。

## 安装与启动

1. 从 [GitHub Releases](https://github.com/ALIve114514awa/MathPad/releases/latest) 下载 `MathPad-Setup-0.5.2-x64.exe`，双击运行。向导默认安装到当前用户目录，可选创建桌面快捷方式。
2. 在开始菜单打开 **Math Pad**。首次启动会在屏幕左侧显示悬浮球，点击它即可进入工作台。关闭窗口默认收起到托盘。
3. 更新前，在托盘图标上右键选择「完全退出 Math Pad」，然后运行新版安装包。要卸载，请在 Windows「设置 → 应用」中找到 Math Pad。

安装包未签名。可在 PowerShell 中运行 `Get-FileHash .\MathPad-Setup-0.5.2-x64.exe`，与发布页上的 SHA-256 核对。

## 版本与分支

`release` 汇总两个开发分支的已提交改动，发布标签指向对应的构建版本。

| 分支 | 维护范围 |
| --- | --- |
| `main` | 仅做算法适配和显示适配，包括计算与推导、公式排版、坐标标注，以及不同窗口尺寸和系统缩放比例下的显示修复。 |
| [`codex/material-workbench`](https://github.com/ALIve114514awa/MathPad/tree/codex/material-workbench) | 重构工作台前端，包括导航、面板布局、控件、主题和交互动效。沿用主分支的数学算法与推导。 |

各分支都使用普通窗口，保留悬浮球、原生标题栏、任务栏最小化与恢复、托盘操作。具体分工见[开发与打包](docs/DEVELOPMENT.md#分支分工)。

## 便携版直接运行

1. 双击根目录的 **[MathPad.exe](MathPad.exe)**。首次启动会校验并还原引擎。复制程序时，请把 `MathPad.exe`、`portable-manifest.json` 和完整的 `runtime/` 放在同一个可写目录中。
2. 默认启动后，点击屏幕左侧的蓝色悬浮球或托盘图标，打开 Material 工作台。窗口可手动缩放和最小化。
3. 点击「添加函数」输入公式或坐标，也可以直接点击曲线示例。手写识别由 WIRIS 在线演示提供，笔画会发送给 WIRIS。键盘输入、绘图和计算均可离线使用。
4. 关闭窗口默认将程序收起到托盘并保留本次图形。右键托盘选择「完全退出 Math Pad」可结束后台进程。

「函数」「导数」「数列」「设置」位于左侧导航栏，窄窗口下移到顶部。函数和导数共用坐标系。设置修改后即时生效并保存在本机。

设置分为「外观」「窗口与悬浮球」「公式输入」「布局与绘图」「导数教学」「曲线分析」。用方向键切换分类，按 Home 或 End 跳到第一项或最后一项。

在「设置 → 外观」中可选跟随系统、浅色或深色，搭配六种主题色及三档字号。主题色只影响工作台，坐标纸和曲线保持原色。「重置外观」只恢复主题、配色和字号，保留其他设置。

## 功能

- 点击曲线旁的眼睛切换显隐，在「…」菜单中编辑或删除。选一条曲线可分析特性，选两条可求交点。点击结果下的「查看推导」展开步骤。
- 「按特性绘图」可用半径、顶点、周期等条件生成并预览方程。输入 `(1/2, sqrt(2))` 或在坐标系中单击即可放点，选点后可画线段、直线和圆弧。
- Python 模式直接使用 `x**2`、`sin(x)`、`log(x, 2)`、`lambda x: ...` 与 `==` 二次方程；输入框下方提供完整语法表和可填入的示例，本地解析，无需安装 Python。
- 曲线分析、数列和 1 至 4 阶符号求导使用精确式，保留分式、根式和原式定义域。可在「设置 → 布局与绘图」切换「显示精确刻度」。
- 原函数、导函数、切线和割线在左侧函数列表分组，拖动取点或播放 h → 0 时同步更新直线方程。可在「设置 → 导数教学」选择是否同时在导数表单下显示这组公式。
- 左右边栏可分别调整宽度。「清空全部」重置绘图对象、分析、教学动画和输入。

[功能、示例与支持范围](docs/FEATURES.md) · [Python 输入语法](docs/PYTHON_INPUT.md) · [环境要求、离线边界与自检](docs/COMPATIBILITY.md) · [开发和打包](docs/DEVELOPMENT.md)

![导数输入、坐标系与演示边栏](docs/screenshots/derivative-sidebars.png)

## 仓库结构

```text
MathPad.exe                 Windows 根目录启动入口
portable-manifest.json      运行文件及 SHA-256 清单
runtime/                    唯一的当前运行版，含压缩引擎与第三方许可
src/                        Electron 主进程、悬浮球和界面源码
assets/                     应用图标
vendor/geogebra/             固定版本的官方离线绘图资源与校验清单
native/                     C# 启动器源码
scripts/                    构建、自检和集成测试
test/                       单元测试
docs/                       功能、开发、兼容性、许可和截图
.github/workflows/          干净 Windows 环境的自动验证
```

旧运行目录、构建产物、测试日志、引擎缓存和 `node_modules/` 均不上传。旧运行文件只在本机 `out/` 中保留备份。

## 校验与许可

无 Node.js 的电脑也可用 `MathPad.exe --verify` 检查清单文件；退出码 0 为通过，1 为缺失、损坏或清单无效，不会打开应用。详细命令见[兼容性说明](docs/COMPATIBILITY.md)。

本项目按个人与课堂**非商业教学原型**提供。GeoGebra 官方组件仍按其非商业条款使用；MathType Hand 的生产部署需要有效授权。当前启动器未作发行者代码签名；Windows 设备的应用控制策略仍可能影响运行。原创代码尚未选择开源许可证，仓库公开不等于所有组件都可自由商用。

[第三方声明](THIRD_PARTY_NOTICES.md) · [随包许可原文](docs/licenses/README.md) · [GeoGebra 官方许可](https://www.geogebra.org/license) · [MathType Hand 要求](https://docs.wiris.com/en_US/mathtype-html-generic-integration/embed-mathtype-hand-in-a-web-page)

Made with GeoGebra® · https://www.geogebra.org/
