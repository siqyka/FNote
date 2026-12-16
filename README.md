# FNote

一个常驻托盘的 Windows 便签应用：按 `Alt + Space` 呼出窗口——不可见时显示、被遮挡时置前、在最前面时隐藏，内容自动保存在本机。

基于 [Tauri 2](https://tauri.app/) + React + TypeScript 构建，发布体积约几 MB，依赖系统自带的 WebView2。

## 下载

[前往 GitHub Releases 下载最新版本（Windows x64）](https://github.com/siqyka/FNote/releases/latest)

- `fnote.exe`：便携版（需要 WebView2 Runtime，Windows 11 自带）
- `FNote_0.1.0_x64-setup.exe`：NSIS 安装包

## 功能

- **全局热键**：默认 `Alt + Space`：窗口在托盘时显示；窗口当前在最前面时隐藏；窗口被其它窗口挡住时置前。可在窗口右上角的「设置」里录制新的组合键，配置保存在 `config.json`
- **托盘图标**：左键单击切换显示，右键菜单支持新建笔记、显示 / 隐藏、退出
- **单实例**：重复启动只会唤出已有窗口
- **笔记**：新建、编辑、删除（带二次确认）、置顶、实时搜索、全部 / 置顶筛选
- **侧栏两种模式**（设置里切换，记录在 `config.json`）：
  - 列表模式：左侧显示笔记卡片，标题最多 10 字、摘要只显示第一行且最多 15 字（超出用 `...`），卡片右下角显示所属分类
  - 分类模式：以「分类 → 笔记」树形展示；右键文件（复制 / 剪切 / 删除 / 复制路径）、右键分类（新建笔记 / 重命名 / 粘贴 / 删除）、右键空白处（新建笔记 / 新建分类）；按住分类可调整分类顺序，按住笔记可调整同一分类内顺序或拖到其它分类
  - 置顶：置顶的笔记除了留在原分类，还会同时出现在分类树最顶部的「置顶」分类里；只有存在置顶笔记时该分类才显示，且不允许新建或重命名为「置顶」
- **自动保存**：笔记正文保存为独立的 TXT 文件（`notes\<标题>__<短ID>.txt`），只在该笔记正文变化时重写，标题修改后同步改名；标题、置顶、分类、顺序、时间等元数据写入 `notes.json`。两者都采用临时文件 + 原子替换；笔记正文只保留当前版本（不生成 `.bak`），`notes.json` 覆盖已有文件时会保留上一版 `notes.json.bak`（首次保存没有旧文件，不生成备份）
- **窗口**：无边框圆角、普通层级（不置顶）、不占任务栏；`Esc` 隐藏（有搜索词时先清空搜索，再按一次隐藏）
- **窗口可调整大小**：拖动窗口边缘或四角即可缩放（最小 680 × 440），尺寸变化后自动记忆（写入 `config.json` 的 `window_width` / `window_height`），下次启动恢复
- **右键菜单**：文件树与笔记标题 / 正文输入区使用同一套样式的自绘菜单；文本菜单布局为「撤销 | 复制 / 剪切 / 粘贴 | 全选」，文件树的删除项位于最底部并用分隔线隔离；删除笔记时弹出居中的确认弹窗；其它区域不弹出右键菜单
- **设置弹窗**：点击窗口右上角设置按钮打开，点击面板外部或按 `Esc` 关闭；可修改全局热键、更改数据存放位置
- **快捷键**：`Ctrl + N` 新建笔记，`Ctrl + F` 聚焦搜索
- 浅色主题，浅紫 / 浅蓝渐变背景 + 卡片式布局，控件风格参考 [FlClash](https://github.com/concord-net/FlClash)

## 数据位置

默认：`%APPDATA%\fnote\notes.json`

覆盖旧的 `notes.json` 时会先生成 `notes.json.bak` 作为上一版备份（首次保存时没有旧文件，不生成备份）。

笔记正文：`notes\<标题>__<短ID>.txt`（UTF-8 纯文本，可直接用其它编辑器打开 / 修改，重启 FNote 后读取；只保留当前版本，不生成 `.bak`）。标题部分会做 Windows 文件名安全处理：`< > : " / \ | ? *` 与控制字符替换为 `_`，去掉首尾空白与尾部点号，最多 60 个字符，空标题用「无标题」；标题修改后会同步重命名文件。`短ID` 由笔记 ID 派生，所以同名笔记（无论是否在同一分类）也不会互相覆盖。旧版本把正文写在 `notes.json` 里或命名为 `notes\<id>.txt`，首次启动新版本时会自动迁移到新文件名，无需手动处理。

热键配置：`%APPDATA%\fnote\config.json`

分类数据：`%APPDATA%\fnote\categories.json`（覆盖旧文件时保留 `categories.json.bak`）。笔记分类与手动顺序保存在 `notes.json` 的 `category_id`、`order` 字段里。

WebView2 的浏览器缓存、本地存储等运行数据位于 `%LOCALAPPDATA%\fnote`，由 Tauri 应用标识 `fnote` 决定；它不属于笔记数据，也不会同步到其它设备。

可以在右上角「设置 → 数据存放位置 → 更改…」中选择其它文件夹。切换时：

- 目标文件夹里还没有笔记文件时，会把当前笔记复制过去，之后读写都指向新位置；复制并切换成功后，旧位置里的 FNote 数据（`notes.json`、`categories.json` 及其备份、`notes` 文件夹）会被清理，`config.json` 与其它无关文件保留；
- 目标文件夹里已有 `notes.json` 时，直接切换到那份数据（不覆盖），并在设置里给出提示；此时旧文件夹里的数据没有被迁移，因此保持原样、不会被清理；
- 选择「恢复默认位置」会把当前笔记复制回 `%APPDATA%\fnote` 并切回默认位置；若默认位置已有笔记文件会被覆盖，原自定义位置的数据在复制成功后会被清理。

`config.json` 固定在默认位置，其中的 `data_dir` 记录自定义的数据目录。

## 开发

本地开发需要 Node.js（22.12 或更高版本）、Rust 工具链（`stable-x86_64-pc-windows-msvc`）以及 Visual Studio Build Tools 的 C++ 桌面开发工作负载。

```bash
npm install
npm run tauri dev
```

只预览前端界面（Tauri API 退化为 localStorage）：

```bash
npm run dev
```

## 构建

### 本地构建（Windows，默认方式）

本仓库的构建与部署**一律使用本地构建**，不要靠 `git push` 触发 GitHub Actions 来构建或部署。前置条件：

- Node.js 22.12 或更高版本
- Rust 工具链 `stable-x86_64-pc-windows-msvc`（`rustup default stable-msvc` 或 `rustup target add x86_64-pc-windows-msvc`）
- Visual Studio Build Tools，勾选「使用 C++ 的桌面开发」工作负载（提供 MSVC 链接器与 Windows SDK）
- WebView2 Runtime（Windows 11 自带；Windows 10 可从微软官网安装）

`link.exe` 默认可能不在 PATH 中。在仓库根目录用 PowerShell 执行（`vswhere` 随 Visual Studio Installer 安装；若已安装 `link.exe` 可跳过前两行）：

```powershell
$vswhere = "${env:ProgramFiles(x86)}\Microsoft Visual Studio\Installer\vswhere.exe"
$vsPath = & $vswhere -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath
$msvc = Get-ChildItem (Join-Path $vsPath "VC\Tools\MSVC") -Directory | Sort-Object Name | Select-Object -Last 1
$env:PATH = "$($msvc.FullName)\bin\Hostx64\x64;$env:PATH"
npm run tauri build -- --no-bundle
```

构建产物为 `src-tauri/target/release/fnote.exe`（便携版）。部署时把它复制到本机约定的部署目录，只覆盖其中的 `fnote.exe`。具体部署路径与目录内其它文件的保护要求属于本机私有约定，记录在未入库的 `AGENTS.local.md`；不要把个人路径、账号或笔记数据写进仓库文件或分享构建目录。

需要 NSIS 安装包时去掉 `-- --no-bundle`，额外产物：

- `src-tauri/target/release/bundle/nsis/FNote_0.1.0_x64-setup.exe`：NSIS 安装包

### 云端构建（GitHub Actions，仅作备选校验）

推送到 `main` 后 GitHub Actions 仍会在 `windows-latest` 上自动构建，但它只是可选的云端校验/兜底，不是交付方式。构建完成后可在仓库的 **Actions → 最新一次 build → Artifacts → FNote-windows-x64** 下载：

- `fnote.exe`：便携版（目标机器需有 WebView2，Windows 11 自带）
- `FNote_0.1.0_x64-setup.exe`：NSIS 安装包

> 如果 GitHub 页面直接触发下载时提示被拦截，可在仓库根目录改用 GitHub CLI 下载最新构建产物：`gh run download`

只想本地调试运行而不打包时用 `npm run tauri dev`（见上文「开发」）。
