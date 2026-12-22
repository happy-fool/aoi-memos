# Aoi Memos (Windows)

轻量、原生的 Windows 桌面端 **Memos** 客户端，基于 **Tauri 2 + Rust + React + TypeScript** 构建，支持多服务器连接、本地离线空间、系统托盘、全局快捷键与 **GitHub Releases 自动更新**。

## 主要特性

- **多版本 Memos 自动适配**：通过 Rust 原生 HTTP 桥接（无 CORS 限制，支持自签名 HTTPS），自动识别：
  - Memos v26+ (`/api`)
  - Memos v0.22 – v0.31 (`/api/v1`)
  - 旧版 Memos (`/api/v1/memo`)
- **内置本地离线空间**：无需配置服务器即可立即记录，数据安全保存于本地 AppData。
- **高效记录体验**：
  - Markdown 实时渲染、点击任务复选框直接切换完成状态并同步
  - 编辑器支持 `Ctrl + V` 直接粘贴剪贴板截图、拖拽上传图片与文件
  - `Ctrl + Enter` 快速发布，`Ctrl + K` 快速搜索
  - 侧边栏 15 周活跃热力图、标签云筛选、置顶与归档箱
- **Windows 原生体验**：
  - 系统托盘常驻、关闭最小化到托盘、单实例防重复打开
  - 全局快捷键 (`Alt + Shift + M`) 随时呼出并聚焦输入框
  - 可选开机静默自启动，浅色 / 深色 / 跟随系统主题
- **提供安装版 + 免安装便携版 (Portable)**：
  - **安装版 (`*-setup.exe`)**：基于 Tauri Updater + Minisign 签名校验，通过 GitHub Releases `latest.json` 一键检测、下载并重启更新。
  - **便携版 (`*-portable.zip`)**：解压即用，凭同目录 `portable.flag` 自动启用便携模式，所有配置、本地笔记与 WebView2 缓存均保存在同目录 `.\data\` 下（零 C 盘残留），同样支持在客户端内一键自动下载替换主程序并保留全部数据！

## 本地构建（使用 `D:\code\BuildTools` 工具链）

```powershell
# 一键构建带签名的 Windows NSIS 安装包
.\scripts\build-windows.ps1

# 一键构建并直接发布到 GitHub Releases（含 latest.json）
.\scripts\release-github.ps1 -Notes "本次更新说明"
```

## 自动发版流程 (GitHub Actions)

1. 更新 `package.json`、`src-tauri/tauri.conf.json` 与 `src-tauri/Cargo.toml` 中的版本号。
2. 提交代码并推送版本标签：
   ```bash
   git tag v0.1.1
   git push origin main --tags
   ```
3. GitHub Actions（`.github/workflows/release.yml`）将自动在 `windows-latest` 上编译、签名并发布包含 `latest.json` 的 GitHub Release，所有已安装的 Windows 客户端将在下次检查更新时自动获取新版本。
