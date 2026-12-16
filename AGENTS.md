# FNote 项目约定

## 构建与部署：一律本地构建

- 修改完成后**在本地完成构建与部署**。不要为了构建或部署去 `git push` 触发 GitHub Actions；CI 只能作为可选的云端校验/兜底，不是交付通道。未经用户明确准许，不 `git push`、不 `git tag`、不发布。
- 本机构建环境已就绪：Node.js（要求 ≥22.12）、Rust `stable-x86_64-pc-windows-msvc`、Visual Studio Build Tools（含 MSVC C++ 链接器与 Windows SDK）、WebView2 Runtime。
- 默认 shell 的 PATH 里可能没有 `link.exe`。在仓库根目录用 PowerShell 构建前，先通过 `vswhere` 找到最新的 MSVC x64 链接器目录并加入 PATH（完整命令见 README「本地构建」）：

```powershell
npm run tauri build -- --no-bundle
```

- 产物：`src-tauri/target/release/fnote.exe`。
- 部署目标、部署目录与数据保护约定见仓库根目录的 `AGENTS.local.md`（本机私有文件，不入库）。
- 部署后验证：新进程窗口标题为 `FNote` 且响应正常；WebView2 数据目录应为 `%LOCALAPPDATA%\fnote\EBWebView`。

## 标识

- 应用标识统一为 `fnote`（Tauri `identifier = "fnote"`、`authors = ["fnote"]`），任何文件中都不要写回旧标识或旧账号/个人名称。

## 安全与隐私

- 不把个人邮箱、账号、绝对路径等身份或机器信息写入会被跟踪/分享的文件；机器专属约定只放在 `AGENTS.local.md`。
- 不提交密钥、令牌、密码、真实笔记内容或其它用户数据；`temp/`、`dist/`、`node_modules/`、`src-tauri/target/` 不入库。
- 修改 Tauri 配置时保持最小权限：不得随意扩大 `capabilities/` 权限、放宽生产 CSP 或开启 `devtools`。
