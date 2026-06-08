// 用 Electron 把 SVG 渲染成多尺寸 PNG（绕开系统沙盒限制）
const { app, BrowserWindow } = require('electron');
app.commandLine.appendSwitch('no-sandbox');
app.commandLine.appendSwitch('disable-gpu');
const fs = require('fs');
const path = require('path');

const OUT = path.join(__dirname, 'icon.iconset');
if (!fs.existsSync(OUT)) fs.mkdirSync(OUT, { recursive: true });

// macOS iconset 需要的尺寸
const sizes = [
  { px: 16, name: 'icon_16x16.png' },
  { px: 32, name: 'icon_16x16@2x.png' },
  { px: 32, name: 'icon_32x32.png' },
  { px: 64, name: 'icon_32x32@2x.png' },
  { px: 128, name: 'icon_128x128.png' },
  { px: 256, name: 'icon_128x128@2x.png' },
  { px: 256, name: 'icon_256x256.png' },
  { px: 512, name: 'icon_256x256@2x.png' },
  { px: 512, name: 'icon_512x512.png' },
  { px: 1024, name: 'icon_512x512@2x.png' },
];

async function render(px) {
  const win = new BrowserWindow({
    width: px,
    height: px,
    show: false,
    frame: false,
    transparent: true,
    webPreferences: { offscreen: true },
  });
  // 加载本地 SVG 文件
  await win.loadFile(path.join(__dirname, 'icon.svg'));
  await new Promise(r => setTimeout(r, 400));
  // 设置 CSS 缩放到目标尺寸
  await win.webContents.executeJavaScript(`
    document.documentElement.style.cssText = 'margin:0;padding:0;overflow:hidden;width:${px}px;height:${px}px';
    document.body.style.cssText = 'margin:0;padding:0';
    document.querySelector('svg').setAttribute('width','${px}');
    document.querySelector('svg').setAttribute('height','${px}');
  `);
  await new Promise(r => setTimeout(r, 200));
  const img = await win.webContents.capturePage();
  win.destroy();
  return img.toPNG();
}

app.whenReady().then(async () => {
  const cache = {};
  for (const { px, name } of sizes) {
    if (!cache[px]) {
      try {
        cache[px] = await render(px);
      } catch (e) {
        console.error('Failed', name, e.message);
        continue;
      }
    }
    fs.writeFileSync(path.join(OUT, name), cache[px]);
    console.log('  ✓', name, `(${px}px)`);
  }
  // 输出主 PNG
  if (cache[1024]) {
    fs.writeFileSync(path.join(__dirname, 'icon-1024.png'), cache[1024]);
  }
  console.log('DONE - now run: iconutil -c icns build/icon.iconset -o build/icon.icns');
  app.quit();
});
