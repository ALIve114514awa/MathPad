# 开发与打包

## 分支分工

两个分支以 `1c58cc8` 的窗口版工作台为共同起点。主分支仅做算法适配和显示适配。按修改目的选择分支，同一个界面文件中的改动也可能分属两个分支。

| 分支 | 工作范围 | 示例 |
| --- | --- | --- |
| `main` | 算法适配 | 修正表达式解析、因式分解、定义域校验、回代和教材推导。 |
| `main` | 显示适配，保持现有操作流程 | 修正根式或分数裁切、坐标标注错位、高 DPI 下的控件重叠。 |
| `codex/material-workbench` | 工作台前端重构 | 重排导航和面板、改造公式输入交互、调整控件样式、主题和动效。 |

例如，推导少了一步回代，或已有的回代公式在窄窗口中显示不全，都在 `main` 修复。将整段推导改成逐步展开的交互，则在 `codex/material-workbench` 开发。

涉及两类改动时，先在 `main` 单独提交算法或显示修复，再将所需修复同步到前端分支。前端重构单独提交，避免随修复一起合入 `main`。两个分支都保留现有 Electron 宿主、悬浮球和窗口行为，包括任务栏最小化与恢复、关闭收起到托盘。工作台始终按普通窗口设计。

## 双工作树开发

使用 `git worktree list` 查看分支与目录的对应关系。日常开发时可以同时打开两个目录，在前端工作树修改界面，在 `main` 工作树修复算法与显示问题。两个工作树共享提交历史和分支引用，各自拥有独立的工作文件和暂存区。

在准备提交的目录执行 `git status -sb` 核对分支，再暂存并提交本次修改。提交只推进当前分支。前端需要主分支的修复时，在前端目录用 `git cherry-pick <提交哈希>` 引入选定的提交。两边的依赖安装和便携版构建也在各自目录内执行。

## 开发与验证

在 Windows x64 上使用 Node.js 24 和 npm。依赖固定在 `package-lock.json`，使用 `npm ci` 安装。仅根目录便携启动器的构建需要系统 .NET Framework x64 C# 编译器；普通用户不需要编译器。

```powershell
npm ci
npm test
npm run verify:geogebra
npm run verify:licenses
npm start
```

图形界面集成检查会创建独立临时配置，不使用真实用户的公式或窗口：

```powershell
npm run test:app
npm run test:edit
npm run test:python
npm run test:construction
npm run test:settings
npm run test:polish
npm run test:tray
npm run test:floating
```

`scripts/lib/smoke.cjs` 集中提供集成测试的等待、日志、离线窗口配置和应用入口加载。各测试保留自己的场景和断言；动画检查在测试窗口中关闭后台节流，避免窗口被编辑器或 CI 桌面遮挡时误报超时。

冷启动较慢的机器可用 `MATHPAD_TEST_TIMEOUT_MS` 延长离线、曲线编辑、Python、画点连线及设置检查的整套时限。

`test:portable` 的全新运行副本位于忽略目录 `out/portable-test-*/`，成功后会在确认应用退出和目录边界后删除；失败时保留副本供排查。

`test:app` 阻断 HTTP / HTTPS，验证本地绘图、曲线分析、数列和导数。设置 `MATHPAD_TEST_MISSING_GEOGEBRA=1` 可验证缺失本地绘图脚本的提示与重试。`test:construction` 覆盖画板离线输入、MathML 坐标、特性表单和拖动控制点。`MATHPAD_TEST_APP_ROOT` 可指向 `runtime/resources/app.asar`，检查打包后的应用。

`test:settings` 在隔离配置中测试旧偏好迁移、实时更新、保存失败回退、重启恢复和默认设置。原生焦点场景在交互桌面运行。

更新本地入口前，完全退出已运行的 Math Pad：

```powershell
npm run portable:local
npm run verify:portable
npm run test:launcher
npm run test:portable
```

`portable:local` 在 `out/` 内生成并校验新运行文件，再将根目录入口和唯一的 `runtime/` 一起更新；替换前的运行文件保留在忽略目录 `out/portable-build-*/previous/`，失败时回退。引擎拆为两个小于 100 MiB 的普通 Git 文件，完整仓库下载不依赖 Git LFS。已还原的 `MathPadHost.exe`、引擎缓存、旧版本、测试产物和 `node_modules/` 不提交。

应用归档只包含 `src/`、`assets/`、`vendor/`、包元数据以及实际使用的 KaTeX / Nerdamer 浏览器文件。依赖中的 Node 入口、命令行工具、类型声明、源码、仓库配置和开发文档不装入运行归档；第三方许可仍随 `runtime/resources/` 一起提供。

`npm run make` 才会生成常规 ZIP，`npm run portable` 会同时生成 ZIP 和根目录便携版。只更新源码、运行文件或上传仓库时不要运行这两个命令。若提前下载了官方 Electron ZIP，可用 `MATHPAD_ELECTRON_ZIP_DIR` 指定其所在目录；默认安装和构建不需要这项设置。

## Windows 安装包

在 `release` 工作树中使用 Node.js 24 和 [Inno Setup 7](https://jrsoftware.org/inno-setup/downloads)，确保 `ISCC.exe` 在 PATH 中，并保留编译器自带的简体中文语言文件。

```powershell
npm.cmd ci
npm.cmd test
npm.cmd run installer
Get-FileHash .\out\installer\MathPad-Setup-*-x64.exe
```

该命令先用 Electron Forge 从源码生成 Windows x64 应用，再用 `scripts/installer.iss` 将应用目录及随包许可压缩为单个安装文件。版本来自 `package.json`。安装到当前用户目录后，快捷方式直接启动安装目录的 `MathPad.exe`。此命令不会更新根目录的便携版。发布前核对安装、启动、卸载和 SHA-256，标签指向已验证的 `release` 提交。

## 离线资源与持续集成

`vendor/geogebra/` 包含固定版本官方资源、来源、SHA-256 清单和许可。构建前逐个校验资源，缺失时中止。如需重新导入，先下载 `vendor/geogebra/manifest.json` 记录的官方 ZIP，再运行 `./scripts/import-geogebra.ps1 -Archive <ZIP路径>`。脚本只接受清单中固定 SHA-256 的版本。

GitHub Actions 在 Windows Server 2022 / 2025 的干净环境安装依赖，执行单元测试、离线集成、许可、运行文件及迁移测试。原生焦点检查仅在本机交互桌面执行；完整性检查和实际入口启动检查继续在 CI 执行。工作流不发布或更新 ZIP。
