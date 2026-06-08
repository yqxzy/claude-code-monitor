const { app, BrowserWindow, Tray, Menu, nativeImage, shell, Notification, ipcMain } = require('electron');
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu');
const path = require('path');
const fs = require('fs');
const os = require('os');

const SESSIONS_DIR = path.join(os.homedir(), '.claude', 'sessions');
const POLL_INTERVAL = 1500; // ms

let tray = null;
let win = null;
let prevStates = {}; // pid -> status
let sessions = [];

// ─── 读取所有 session ───────────────────────────────────────────────────────
function readSessions() {
  if (!fs.existsSync(SESSIONS_DIR)) return [];
  const files = fs.readdirSync(SESSIONS_DIR).filter(f => f.endsWith('.json'));
  return files.map(f => {
    try {
      const raw = fs.readFileSync(path.join(SESSIONS_DIR, f), 'utf8');
      return JSON.parse(raw);
    } catch { return null; }
  }).filter(Boolean);
}

// ─── 从 cwd 提取项目名 ────────────────────────────────────────────────────
function projectName(cwd) {
  return path.basename(cwd || 'unknown');
}

// ─── 状态 emoji ──────────────────────────────────────────────────────────
function statusIcon(status) {
  return status === 'busy' ? '⚡' : '✅';
}

// ─── 更新托盘图标标题 ─────────────────────────────────────────────────────
function updateTrayTitle() {
  if (!tray) return;
  const busyCount = sessions.filter(s => s.status === 'busy').length;
  const waitingCount = sessions.filter(s => s.status === 'waiting').length;
  const total = sessions.length;
  if (total === 0) {
    tray.setTitle(' C');
    tray.setToolTip('Claude Monitor — 无活跃会话');
  } else if (waitingCount > 0) {
    // 等待用户确认优先级最高
    tray.setTitle(` ⏳${waitingCount}`);
    tray.setToolTip(`Claude Monitor — ${waitingCount} 个会话等待你确认`);
  } else if (busyCount > 0) {
    tray.setTitle(` ⚡${busyCount}`);
    tray.setToolTip(`Claude Monitor — ${busyCount}/${total} 个任务运行中`);
  } else {
    tray.setTitle(` ✓${total}`);
    tray.setToolTip(`Claude Monitor — 全部空闲 (${total} 个会话)`);
  }
}

// ─── 跳转到 IDEA 项目 ─────────────────────────────────────────────────────
// 已确认应用名为 "IntelliJ IDEA"（bundleID com.jetbrains.intellij）
const IDEA_APP_NAME = 'IntelliJ IDEA';
const JUMP_LOG = path.join(os.homedir(), '.claude', 'claude-monitor-jump.log');

function jumpLog(msg) {
  try {
    fs.appendFileSync(JUMP_LOG, `[${new Date().toISOString()}] ${msg}\n`);
  } catch {}
}

// helper app 的定位：开发态在 helper/FocusIdea.app；打包后在 Resources 下（asarUnpack）。
function resolveHelperApp() {
  const candidates = [
    path.join(process.resourcesPath || '', 'helper', 'FocusIdea.app'),
    path.join(__dirname, 'helper', 'FocusIdea.app'),
  ];
  for (const c of candidates) {
    try { if (c && fs.existsSync(c)) return c; } catch {}
  }
  return null;
}

const FOCUS_TARGET_FILE = path.join(os.homedir(), '.claude', 'claude-monitor-focus-target');
const FOCUS_RESULT_FILE = path.join(os.homedir(), '.claude', 'claude-monitor-focus-result');

function focusIdeaProject(cwd) {
  const { exec } = require('child_process');
  const projName = path.basename(cwd || '');
  if (!projName) return;

  // 根治方案：不再 fork 匿名 osascript（adhoc 签名下拿不到辅助功能授权 → -25211）。
  // 改用独立的 FocusIdea.app：它有固定 bundle id，可在「辅助功能」里单独、稳定授权。
  // 协议：写 target 文件 → open 调起 helper → helper 执行 AXRaise 并写 result 文件 → 这里读 result。
  const helperApp = resolveHelperApp();
  if (!helperApp) {
    jumpLog(`未找到 FocusIdea.app，回退仅激活 IDEA。`);
    exec(`open -a "${IDEA_APP_NAME}"`, () => {});
    return;
  }

  try {
    fs.mkdirSync(path.dirname(FOCUS_TARGET_FILE), { recursive: true });
    fs.writeFileSync(FOCUS_TARGET_FILE, projName, 'utf8');
    try { fs.unlinkSync(FOCUS_RESULT_FILE); } catch {}
  } catch (e) {
    jumpLog(`写 target 文件失败: ${e.message}`);
  }

  // -g 后台调起（不抢焦点由 helper 自行决定）；helper 是 LSUIElement，不会显示在 Dock。
  exec(`open -g "${helperApp}"`, (err) => {
    if (err) jumpLog(`调起 helper 失败: ${err.message}`);
  });

  // 轮询读取 result（helper 异步执行），最多等 ~3s。
  let waited = 0;
  const timer = setInterval(() => {
    waited += 150;
    let res = null;
    try { res = fs.readFileSync(FOCUS_RESULT_FILE, 'utf8').trim(); } catch {}
    if (res || waited >= 3000) {
      clearInterval(timer);
      handleFocusResult(res, projName, cwd, exec);
    }
  }, 150);
}

function handleFocusResult(res, projName, cwd, exec) {
  const [tag, titles] = (res || '').split('::');
  jumpLog(`focus "${projName}" → tag=${tag || '(timeout/none)'} titles=[${titles || ''}]`);

  if (tag === 'focused') {
    return; // ✅ 已聚焦原窗口（不新开）
  }

  if (tag === 'no-app') {
    // IDEA 没运行：首次打开项目是合理的
    jumpLog(`IDEA 未运行，打开项目: ${cwd}`);
    exec(`open -na "${IDEA_APP_NAME}" --args "${cwd}"`, () => {});
    return;
  }

  if (tag === 'no-window') {
    // IDEA 在运行但标题没匹配到项目名：绝不用 open <path>（会新开）。仅激活 IDEA。
    jumpLog(`未匹配到 "${projName}" 的窗口（见上方 titles），仅激活 IDEA，不新开。`);
    exec(`open -a "${IDEA_APP_NAME}"`, () => {});
    return;
  }

  // no-target / timeout / helper 未授权：仅激活，不新开。
  jumpLog(`helper 无有效结果（可能 FocusIdea 未在「辅助功能」中授权）。仅激活 IDEA。`);
  exec(`open -a "${IDEA_APP_NAME}"`, () => {});
}

// ─── 发送系统通知 ─────────────────────────────────────────────────────────
function sendNotification(session) {
  const name = session.name || projectName(session.cwd);
  const proj = projectName(session.cwd);
  const label = `${proj}${name && name !== proj ? ' · ' + name : ''}`;
  const notif = new Notification({
    title: `✅ Claude 任务完成`,
    body: `${label} 已完成，点击跳转`,
    silent: false,
  });
  notif.on('click', () => focusIdeaProject(session.cwd));
  notif.show();
}

// ─── 发送"需要确认"通知 ─────────────────────────────────────────────────────
function sendWaitingNotification(session) {
  const name = session.name || projectName(session.cwd);
  const proj = projectName(session.cwd);
  const label = `${proj}${name && name !== proj ? ' · ' + name : ''}`;
  const reason = session.waitingFor || '需要你的输入';
  const notif = new Notification({
    title: `⏳ Claude 等待确认`,
    body: `${label} ${reason}，点击跳转处理`,
    silent: false,
  });
  notif.on('click', () => focusIdeaProject(session.cwd));
  notif.show();
}

// ─── 轮询检测状态变化 ─────────────────────────────────────────────────────
function poll() {
  const current = readSessions();
  sessions = current;

  // 检测状态变化
  current.forEach(s => {
    const prev = prevStates[s.pid];
    // busy → idle：任务完成
    if (prev === 'busy' && s.status === 'idle') {
      sendNotification(s);
    }
    // 任意状态 → waiting：需要用户确认（busy/idle 转入 waiting 都提醒）
    if (prev && prev !== 'waiting' && s.status === 'waiting') {
      sendWaitingNotification(s);
    }
    prevStates[s.pid] = s.status;
  });

  // 清理已消失的 session
  const currentPids = new Set(current.map(s => s.pid));
  Object.keys(prevStates).forEach(pid => {
    if (!currentPids.has(Number(pid))) delete prevStates[pid];
  });

  updateTrayTitle();

  // 通知渲染进程更新
  if (win && !win.isDestroyed()) {
    win.webContents.send('sessions-update', current);
  }
}

// ─── 创建弹出窗口 ─────────────────────────────────────────────────────────
function createWindow() {
  win = new BrowserWindow({
    width: 360,
    height: 480,
    show: false,
    frame: false,
    resizable: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    transparent: false,
    backgroundColor: '#1e1e2e',
    webPreferences: {
      nodeIntegration: true,
      contextIsolation: false,
    },
  });
  win.loadFile(path.join(__dirname, 'popup.html'));
  win.on('blur', () => win.hide());
}

// ─── 切换弹窗显示 ─────────────────────────────────────────────────────────
function toggleWindow() {
  if (!win) return;
  if (win.isVisible()) {
    win.hide();
  } else {
    const trayBounds = tray.getBounds();
    const winBounds = win.getBounds();
    const x = Math.round(trayBounds.x + trayBounds.width / 2 - winBounds.width / 2);
    const y = Math.round(trayBounds.y + trayBounds.height + 4);
    win.setPosition(x, y);
    win.show();
    win.focus();
    win.webContents.send('sessions-update', sessions);
  }
}

// ─── App 启动 ─────────────────────────────────────────────────────────────
app.whenReady().then(() => {
  app.dock?.hide(); // macOS: 不在 Dock 显示

  // 创建托盘图标（用 PNG 文件，支持 asar 打包后路径）
  let iconPath = path.join(__dirname, 'tray-icon.png');
  // 打包后 asarUnpack 的文件在 app.asar.unpacked 目录下
  if (iconPath.includes('app.asar')) {
    iconPath = iconPath.replace('app.asar', 'app.asar.unpacked');
  }
  const icon = nativeImage.createFromPath(iconPath);
  icon.setTemplateImage(false); // 彩色图标，不作为 template
  tray = new Tray(icon.resize({ width: 16, height: 16 }));
  tray.setTitle('…');
  tray.setToolTip('Claude Monitor');
  tray.on('click', toggleWindow);
  tray.on('right-click', () => {
    const menu = Menu.buildFromTemplate([
      { label: 'Claude Monitor', enabled: false },
      { type: 'separator' },
      { label: '退出', click: () => app.quit() },
    ]);
    tray.popUpContextMenu(menu);
  });

  createWindow();

  // 初始化 prevStates
  readSessions().forEach(s => { prevStates[s.pid] = s.status; });

  // 开始轮询
  poll();
  setInterval(poll, POLL_INTERVAL);
});

// ─── IPC: 跳转到项目 ─────────────────────────────────────────────────────
ipcMain.on('focus-project', (_, cwd) => {
  focusIdeaProject(cwd);
  win?.hide();
});

ipcMain.on('open-session', (_, sessionId) => {
  // 用 claude 命令恢复会话（可选）
  shell.openExternal(`claude://session/${sessionId}`).catch(() => {});
});

ipcMain.on('request-refresh', () => {
  poll();
});

// ─── 生成托盘图标 DataURL ─────────────────────────────────────────────────
function createTrayIconDataURL() {
  // 16x16 纯色 Claude 风格图标（SVG → DataURL）
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="16" height="16" viewBox="0 0 16 16">
    <circle cx="8" cy="8" r="7" fill="#CC785C"/>
    <text x="8" y="12" text-anchor="middle" font-size="10" font-weight="bold" fill="white" font-family="Arial">C</text>
  </svg>`;
  const b64 = Buffer.from(svg).toString('base64');
  return `data:image/svg+xml;base64,${b64}`;
}

app.on('window-all-closed', (e) => e.preventDefault());
