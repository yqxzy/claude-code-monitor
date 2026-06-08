# Claude Code Monitor

一个 macOS 菜单栏应用，实时监控你在各个 IDEA（或任意终端）里运行的 [Claude Code](https://docs.anthropic.com/en/docs/claude-code) 会话状态。当某个任务从「运行中」变为「完成」或「等待确认」时弹出系统通知，点击通知或弹窗条目可尝试跳转回对应的 IDEA 项目窗口。

> macOS only。基于 Electron。

## 功能

- 菜单栏常驻，实时显示运行中 / 等待确认 / 空闲的会话数量；
- 任务从 `busy → idle` 时发送系统通知，提示任务完成；
- 会话进入 `waiting`（等待用户确认）时优先提醒；
- 点击菜单栏图标弹出会话列表，展示每个会话的项目名、状态、运行时长；
- 点击任意会话（或通知）尝试聚焦到对应的 IDEA 项目窗口。

## 原理

Claude Code 会在 `~/.claude/sessions/<pid>.json` 写入每个会话的实时状态（`status: busy/idle/waiting`、`cwd`、`name` 等）。本应用每 1.5 秒轮询这些文件，比对状态变化并更新菜单栏与通知。

## 安装与启动

需要 [Node.js](https://nodejs.org/)（建议 18+）。

```bash
git clone https://github.com/yqxzy/claude-code-monitor.git
cd claude-code-monitor
npm install
npm start
```

启动后应用常驻菜单栏，不占用 Dock。右键菜单栏图标可退出。

## 打包成 .app（可选）

```bash
npm run build   # 输出未压缩 .app 到 release/
# 或
npm run dist    # 完整打包
```

## 窗口跳转与系统权限

「点击会话跳转回对应 IDEA 窗口」依赖一个用 AppleScript 编译的辅助程序 `helper/FocusIdea.app`，它通过 macOS 的辅助功能（Accessibility）与自动化（Automation）能力聚焦目标窗口。

该辅助程序为编译产物，未纳入版本库。首次使用前请在仓库根目录执行：

```bash
osacompile -o helper/FocusIdea.app helper/focus-idea.applescript
```

随后在「系统设置 → 隐私与安全性」中，为 `FocusIdea`（以及承载它的应用）授予：

- 辅助功能（Accessibility）
- 自动化（Automation，允许控制 System Events / IntelliJ IDEA）

### 已知限制

- 仅支持 macOS。
- 当多个项目共用同一个 IDEA 窗口、以「标签页」形式存在时，macOS 的窗口聚焦 API 无法在窗口内部切换标签页，因此可能只能聚焦到该窗口而无法精确切到目标项目标签。若需要精确切换，建议安装 IDEA 自带的 `idea` 命令行启动器（`Tools → Create Command-line Launcher`），由 IDE 原生处理项目/标签切换。
- 在未签名 / adhoc 签名情况下，自动化授权弹窗可能不稳定，必要时用 `tccutil reset` 后重试。

## 开机自启（可选）

用 `launchd` 注册。将下面的 plist 存为 `~/Library/LaunchAgents/io.github.yqxzy.claude-code-monitor.plist`，把路径替换为你的实际克隆目录，然后 `launchctl load` 它：

```xml
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key>
  <string>io.github.yqxzy.claude-code-monitor</string>
  <key>ProgramArguments</key>
  <array>
    <string>/ABSOLUTE/PATH/TO/claude-code-monitor/node_modules/.bin/electron</string>
    <string>/ABSOLUTE/PATH/TO/claude-code-monitor</string>
    <string>--no-sandbox</string>
  </array>
  <key>RunAtLoad</key>
  <true/>
  <key>KeepAlive</key>
  <true/>
</dict>
</plist>
```

## 文件说明

- `main.js` — 主进程：轮询 session、状态检测、通知、托盘、IDEA 跳转
- `popup.html` — 菜单栏弹窗 UI（会话列表）
- `helper/focus-idea.applescript` — 窗口聚焦辅助脚本源码（编译为 `FocusIdea.app`）
- `package.json` — 依赖、启动脚本与打包配置

## 自定义

- 轮询间隔：改 `main.js` 顶部的 `POLL_INTERVAL`（毫秒）
- 跳转的 IDE：改 `focusIdeaProject()` 里的应用名（可换成 VS Code、Cursor 等）
- 通知文案：改 `sendNotification()`

## License

[MIT](LICENSE) © yqxzy
