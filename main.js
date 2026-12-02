const { app, BrowserWindow, ipcMain, dialog, shell, session, desktopCapturer, Tray, Menu, nativeImage } = require('electron');
const path = require('path');
const fs = require('fs');
const fsp = fs.promises;
const { spawn, execFile } = require('child_process');
const { startEmbeddedServer } = require('./core/embeddedServer');

let mainWindow = null;
let tray = null;
let isQuitting = false;
let serverHandle = null;
let cfProcess = null;
let activePublicUrl = null;
let activeTunnelType = null;

// Ignore transient client socket abort errors so video streaming / mobile disconnects never crash the app
process.on('uncaughtException', (err) => {
  const code = err && err.code;
  if (['ECONNABORTED', 'ECONNRESET', 'EPIPE', 'ERR_STREAM_DESTROYED', 'ECANCELED'].includes(code)) {
    console.warn('[OmniChat] Ignored transient socket error:', code);
    return;
  }
  console.error('[OmniChat] Uncaught exception:', err);
});

const settingsPath = path.join(app.getPath('userData'), 'omnichat-settings.json');
function loadSettings() {
  try {
    const s = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
    if (s.autoLaunch === undefined) s.autoLaunch = true;
    return s;
  } catch (_) {
    return {
      port: 3000,
      autoLaunch: true,
      storageDir: path.join(app.getPath('userData'), 'OmniChat_Storage'),
    };
  }
}

function applyAutoLaunch(enabled) {
  if (!app.isPackaged) return;
  try {
    app.setLoginItemSettings({
      openAtLogin: !!enabled,
      path: process.execPath,
      args: ['--hidden'],
    });
  } catch (err) {
    console.warn('[MVT CHAT] Auto-launch error:', err && err.message);
  }
}
function saveSettings(s) {
  fs.mkdirSync(path.dirname(settingsPath), { recursive: true });
  fs.writeFileSync(settingsPath, JSON.stringify(s, null, 2), 'utf8');
}

function ensureWritableStorageDir(preferredDir) {
  const fallbackDir = path.join(app.getPath('userData'), 'OmniChat_Storage');
  const candidates = [preferredDir, fallbackDir].filter(Boolean);
  for (const dir of candidates) {
    try {
      fs.mkdirSync(path.join(dir, 'uploads'), { recursive: true });
      fs.mkdirSync(path.join(dir, 'files'), { recursive: true });
      return dir;
    } catch (_) {}
  }
  return fallbackDir;
}

function guessMime(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const map = {
    '.mp4': 'video/mp4', '.mkv': 'video/x-matroska', '.webm': 'video/webm',
    '.mov': 'video/quicktime', '.avi': 'video/x-msvideo', '.mp3': 'audio/mpeg',
    '.wav': 'audio/wav', '.png': 'image/png', '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp',
    '.pdf': 'application/pdf', '.zip': 'application/zip', '.rar': 'application/vnd.rar',
  };
  return map[ext] || 'application/octet-stream';
}

function runCmd(cmd, args, timeoutMs = 15000) {
  return new Promise((resolve) => {
    execFile(cmd, args, { timeout: timeoutMs, windowsHide: true }, (err, stdout, stderr) => {
      resolve({
        ok: !err,
        code: err ? err.code : 0,
        stdout: (stdout || '').trim(),
        stderr: (stderr || '').trim(),
      });
    });
  });
}

function findBinaryOnWindows(name) {
  const candidates = [];
  if (name === 'tailscale') {
    candidates.push(
      'tailscale',
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'Tailscale', 'tailscale.exe')
    );
  } else if (name === 'cloudflared') {
    candidates.push(
      'cloudflared',
      path.join(process.env.ProgramFiles || 'C:\\Program Files', 'cloudflared', 'cloudflared.exe'),
      path.join(process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)', 'cloudflared', 'cloudflared.exe')
    );
  }
  for (const c of candidates) {
    if (c.includes('\\') && fs.existsSync(c)) return c;
  }
  return name;
}

function emitInstallLog(line) {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('env:install-log', line);
  }
}

async function bootApp() {
  const settings = loadSettings();
  const writableStorageDir = ensureWritableStorageDir(settings.storageDir);
  if (writableStorageDir !== settings.storageDir) {
    settings.storageDir = writableStorageDir;
    try { saveSettings(settings); } catch (_) {}
  }
  serverHandle = await startEmbeddedServer({
    port: settings.port || 3000,
    storageDir: writableStorageDir,
    dataDir: path.join(app.getPath('userData'), 'server-data'),
    rendererDir: path.join(__dirname, 'renderer'),
  });

  const tsBin = findBinaryOnWindows('tailscale');
  const tsStatus = await runCmd(tsBin, ['funnel', 'status'], 4000);
  if (tsStatus.ok) {
    const m = tsStatus.stdout.match(/https:\/\/[a-zA-Z0-9.-]+\.ts\.net/);
    if (m) {
      activePublicUrl = m[0];
      activeTunnelType = 'tailscale';
      serverHandle.setPublicUrl(activePublicUrl);
    }
  }

  session.defaultSession.setPermissionRequestHandler((_wc, permission, callback) => {
    const allowed = ['media', 'mediaKeySystem', 'display-capture', 'notifications', 'clipboard-read'];
    callback(allowed.includes(permission));
  });

  if (typeof session.defaultSession.setDisplayMediaRequestHandler === 'function') {
    session.defaultSession.setDisplayMediaRequestHandler(async (_request, callback) => {
      try {
        const sources = await desktopCapturer.getSources({ types: ['screen', 'window'] });
        callback({ video: sources[0] });
      } catch (_) {
        callback({});
      }
    });
  }

  const startHidden = process.argv.includes('--hidden');
  applyAutoLaunch(settings.autoLaunch !== false);

  mainWindow = new BrowserWindow({
    width: 1280,
    height: 820,
    minWidth: 980,
    minHeight: 640,
    show: !startHidden,
    title: 'MVT CHAT — Nhắn tin E2EE, Gọi Video & Gửi File Không Giới Hạn',
    icon: path.join(__dirname, 'assets', 'icon.png'),
    backgroundColor: '#0b1120',
    autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      backgroundThrottling: false,
    },
  });

  mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));

  // Minimize to System Tray on close so server & notifications stay alive 24/7
  mainWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      mainWindow.hide();
    }
  });

  // Create Windows System Tray icon (use .ico buffer directly so Windows Shell_NotifyIcon never fails inside asar)
  try {
    const icoPath = path.join(__dirname, 'assets', 'icon.ico');
    const pngPath = path.join(__dirname, 'assets', 'icon.png');
    let trayImg = fs.existsSync(icoPath) ? nativeImage.createFromPath(icoPath) : nativeImage.createFromPath(pngPath);
    if (trayImg.isEmpty() && fs.existsSync(pngPath)) {
      trayImg = nativeImage.createFromBuffer(fs.readFileSync(pngPath)).resize({ width: 16, height: 16 });
    }
    if (!trayImg.isEmpty()) {
      tray = new Tray(trayImg);
      tray.setToolTip('MVT CHAT — Đang chạy ngầm (Nhấn để mở)');
      const buildTrayMenu = () => {
        const cur = loadSettings();
        return Menu.buildFromTemplate([
          {
            label: 'Mở MVT CHAT',
            click: () => {
              if (mainWindow) {
                mainWindow.show();
                mainWindow.focus();
              }
            },
          },
          {
            label: 'Tự mở cùng Windows',
            type: 'checkbox',
            checked: cur.autoLaunch !== false,
            click: (menuItem) => {
              const next = loadSettings();
              next.autoLaunch = !!menuItem.checked;
              try { saveSettings(next); } catch (_) {}
              applyAutoLaunch(next.autoLaunch);
            },
          },
          { type: 'separator' },
          {
            label: 'Thoát hẳn MVT CHAT',
            click: () => {
              isQuitting = true;
              app.quit();
            },
          },
        ]);
      };
      tray.setContextMenu(buildTrayMenu());
      tray.on('click', () => {
        if (mainWindow) {
          if (mainWindow.isVisible()) {
            mainWindow.focus();
          } else {
            mainWindow.show();
            mainWindow.focus();
          }
        }
      });
    }
  } catch (err) {
    console.warn('[MVT CHAT] Tray init skipped:', err && err.message);
  }
}

const gotTheLock = app.requestSingleInstanceLock();
if (!gotTheLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (!mainWindow.isVisible()) mainWindow.show();
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
      mainWindow.setAlwaysOnTop(true);
      mainWindow.setAlwaysOnTop(false);
    }
  });

  app.whenReady().then(() =>
    bootApp().catch((err) => {
      console.error('[OmniChat] Boot error:', err);
      dialog.showErrorBox('MVT CHAT — Lỗi khởi động', err && err.stack ? err.stack : String(err));
      app.quit();
    })
  );
}

app.on('before-quit', () => {
  isQuitting = true;
  if (cfProcess) {
    try { cfProcess.kill(); } catch (_) {}
    cfProcess = null;
  }
  if (serverHandle && !serverHandle.reusedExisting) {
    try { serverHandle.close(); } catch (_) {}
  }
});

app.on('window-all-closed', () => {
  if (isQuitting && process.platform !== 'darwin') app.quit();
});

// ============================================================
// Auto-Check & Auto-Install Dependencies (winget) inside GUI
// ============================================================

ipcMain.handle('env:check', async () => {
  const tsBin = findBinaryOnWindows('tailscale');
  const cfBin = findBinaryOnWindows('cloudflared');
  const [tsRes, cfRes, wingetRes] = await Promise.all([
    runCmd(tsBin, ['version'], 4000),
    runCmd(cfBin, ['--version'], 4000),
    runCmd('winget', ['--version'], 4000),
  ]);
  return {
    nodeVersion: process.versions.node,
    electronVersion: process.versions.electron,
    hasWinget: wingetRes.ok,
    tailscaleInstalled: tsRes.ok,
    tailscaleVersion: tsRes.ok ? tsRes.stdout.split('\n')[0] : null,
    cloudflaredInstalled: cfRes.ok,
    cloudflaredVersion: cfRes.ok ? cfRes.stdout.split('\n')[0] : null,
  };
});

ipcMain.handle('env:install-tool', async (_event, toolName) => {
  const pkgMap = {
    tailscale: { id: 'Tailscale.Tailscale', label: 'Tailscale (Link cố định 0đ)' },
    cloudflared: { id: 'Cloudflare.cloudflared', label: 'Cloudflare Tunnel (Link nhanh 0đ)' },
  };
  const target = pkgMap[toolName];
  if (!target) return { ok: false, message: 'Công cụ không hợp lệ' };

  emitInstallLog(`⏳ Đang tự động tải và cài đặt ${target.label} qua Windows Package Manager (winget)...`);

  return new Promise((resolve) => {
    let child;
    try {
      child = spawn(
        'winget',
        [
          'install',
          '--id', target.id,
          '-e',
          '--accept-source-agreements',
          '--accept-package-agreements',
        ],
        { windowsHide: true }
      );
    } catch (err) {
      return resolve({ ok: false, message: 'Không chạy được winget: ' + err.message });
    }

    child.stdout.on('data', (d) => {
      const lines = d.toString('utf8').split(/\r?\n/).filter((l) => l.trim());
      for (const l of lines) emitInstallLog(l);
    });
    child.stderr.on('data', (d) => {
      const lines = d.toString('utf8').split(/\r?\n/).filter((l) => l.trim());
      for (const l of lines) emitInstallLog(l);
    });
    child.on('error', (err) => {
      resolve({ ok: false, message: 'Lỗi winget: ' + err.message });
    });
    child.on('close', (code) => {
      if (code === 0) {
        emitInstallLog(`✅ Đã cài đặt xong ${target.label}!`);
        resolve({ ok: true, message: `Đã cài đặt thành công ${target.label}!` });
      } else {
        emitInstallLog(`⚠️ Quá trình cài đặt kết thúc với mã ${code}.`);
        resolve({
          ok: false,
          message: `Cài tự động chưa hoàn tất (mã ${code}). Có thể cần bấm "Yes" trên hộp thoại UAC Windows hoặc cài thủ công.`,
        });
      }
    });
  });
});

// ============================================================
// Built-in Host & 1-Click Internet Sharing IPC
// ============================================================

ipcMain.handle('host:get-info', async () => {
  const settings = loadSettings();
  return {
    localUrl: serverHandle ? serverHandle.localUrl : 'http://localhost:3000',
    lanUrls: serverHandle ? serverHandle.lanUrls : [],
    storageDir: settings.storageDir,
    publicUrl: activePublicUrl,
    tunnelType: activeTunnelType,
    reusedExisting: serverHandle ? serverHandle.reusedExisting : false,
  };
});

ipcMain.handle('host:pick-storage-dir', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Chọn thư mục / ổ đĩa NAS lưu trữ tệp của máy chủ',
    properties: ['openDirectory', 'createDirectory'],
  });
  if (res.canceled || !res.filePaths[0]) return null;
  const settings = loadSettings();
  settings.storageDir = res.filePaths[0];
  saveSettings(settings);
  return { storageDir: settings.storageDir, needsRestart: true };
});

ipcMain.handle('tunnel:start-tailscale', async () => {
  const port = serverHandle ? serverHandle.port : 3000;
  const tsBin = findBinaryOnWindows('tailscale');
  const check = await runCmd(tsBin, ['version'], 4000);
  if (!check.ok) {
    return {
      ok: false,
      needInstall: true,
      tool: 'tailscale',
      message: 'Máy chưa cài Tailscale. Bấm "Tự tải & cài Tailscale" ngay bên trên!',
    };
  }

  const res = await runCmd(tsBin, ['funnel', '--bg', String(port)], 15000);
  const combined = `${res.stdout}\n${res.stderr}`;

  const enableMatch = combined.match(/https:\/\/login\.tailscale\.com\/f\/[^\s]+/);
  if (enableMatch) {
    shell.openExternal(enableMatch[0]);
    return {
      ok: false,
      enableUrl: enableMatch[0],
      message: 'Trình duyệt đã mở trang bật Funnel. Bấm "Enable" trên trình duyệt rồi bấm lại nút này!',
    };
  }

  const status = await runCmd(tsBin, ['funnel', 'status'], 6000);
  const urlMatch = `${combined}\n${status.stdout}`.match(/https:\/\/[a-zA-Z0-9.-]+\.ts\.net/);
  if (urlMatch) {
    activePublicUrl = urlMatch[0];
    activeTunnelType = 'tailscale';
    if (serverHandle) serverHandle.setPublicUrl(activePublicUrl);
    return { ok: true, publicUrl: activePublicUrl, tunnelType: 'tailscale' };
  }

  return {
    ok: false,
    message: combined || 'Hãy đảm bảo bạn đã đăng nhập Tailscale và bật MagicDNS + HTTPS trong mục DNS.',
  };
});

ipcMain.handle('tunnel:start-cloudflare', async () => {
  const port = serverHandle ? serverHandle.port : 3000;
  const cfBin = findBinaryOnWindows('cloudflared');
  if (cfProcess) {
    try { cfProcess.kill(); } catch (_) {}
    cfProcess = null;
  }

  return new Promise((resolve) => {
    let resolved = false;
    const done = (payload) => {
      if (resolved) return;
      resolved = true;
      resolve(payload);
    };

    try {
      cfProcess = spawn(cfBin, ['tunnel', '--url', `http://localhost:${port}`], { windowsHide: true });
    } catch (_) {
      return done({ ok: false, needInstall: true, tool: 'cloudflared', message: 'Chưa cài cloudflared.' });
    }

    const timer = setTimeout(() => {
      done({ ok: false, message: 'Quá thời gian tạo link Cloudflare Tunnel. Hãy thử lại.' });
    }, 20000);

    const onChunk = (chunk) => {
      const m = chunk.toString('utf8').match(/https:\/\/[a-zA-Z0-9-]+\.trycloudflare\.com/);
      if (m) {
        clearTimeout(timer);
        activePublicUrl = m[0];
        activeTunnelType = 'cloudflare';
        if (serverHandle) serverHandle.setPublicUrl(activePublicUrl);
        done({ ok: true, publicUrl: activePublicUrl, tunnelType: 'cloudflare' });
      }
    };

    cfProcess.stdout.on('data', onChunk);
    cfProcess.stderr.on('data', onChunk);
    cfProcess.on('error', () => {
      clearTimeout(timer);
      cfProcess = null;
      done({
        ok: false,
        needInstall: true,
        tool: 'cloudflared',
        message: 'Máy chưa cài cloudflared. Bấm "Tự tải & cài Cloudflare" ngay bên trên!',
      });
    });
  });
});

ipcMain.handle('tunnel:stop', async () => {
  if (activeTunnelType === 'tailscale') {
    await runCmd(findBinaryOnWindows('tailscale'), ['funnel', 'off'], 6000);
  }
  if (cfProcess) {
    try { cfProcess.kill(); } catch (_) {}
    cfProcess = null;
  }
  activePublicUrl = null;
  activeTunnelType = null;
  if (serverHandle) serverHandle.setPublicUrl(null);
  return { ok: true };
});

ipcMain.handle('shell:open-external', async (_e, url) => {
  await shell.openExternal(url);
  return true;
});

ipcMain.handle('host:delete-user', async (_e, targetUserId) => {
  if (!serverHandle || typeof serverHandle.deleteUser !== 'function') {
    return { ok: false, error: 'Máy chủ nội bộ chưa chạy trên máy này' };
  }
  return serverHandle.deleteUser(targetUserId);
});

ipcMain.handle('app:load-remote', async (_e, targetUrl) => {
  const clean = String(targetUrl || '').trim();
  if (!/^https?:\/\//i.test(clean)) return { ok: false, error: 'URL không hợp lệ' };
  if (mainWindow && !mainWindow.isDestroyed()) {
    await mainWindow.loadURL(clean);
  }
  return { ok: true };
});

ipcMain.handle('app:load-local', async () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    await mainWindow.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  }
  return { ok: true };
});

// ============================================================
// Native Streaming File I/O IPC (handles 10GB-100GB+ files with minimal RAM)
// ============================================================

ipcMain.handle('dialog:pick-files', async () => {
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Chọn video hoặc tệp cần gửi (Không giới hạn dung lượng)',
    properties: ['openFile', 'multiSelections'],
  });
  if (res.canceled) return [];
  const files = [];
  for (const filePath of res.filePaths) {
    const stat = await fsp.stat(filePath);
    files.push({
      path: filePath,
      name: path.basename(filePath),
      size: stat.size,
      mimeType: guessMime(filePath),
      lastModified: stat.mtimeMs,
    });
  }
  return files;
});

ipcMain.handle('fs:read-chunk', async (_event, { filePath, offset, length }) => {
  const fh = await fsp.open(filePath, 'r');
  try {
    const buf = Buffer.allocUnsafe(length);
    const { bytesRead } = await fh.read(buf, 0, length, offset);
    return buf.subarray(0, bytesRead);
  } finally {
    await fh.close();
  }
});

ipcMain.handle('fs:prepare-download', async (_event, { fileName }) => {
  const downloadsDir = path.join(app.getPath('downloads'), 'OmniChat');
  await fsp.mkdir(downloadsDir, { recursive: true });
  const safeName = path.basename(fileName).replace(/[<>:"/\\|?*\x00-\x1F]/g, '_');
  const finalPath = path.join(downloadsDir, safeName);
  const partPath = finalPath + '.part';
  let existingSize = 0;
  try {
    existingSize = (await fsp.stat(partPath)).size;
  } catch (_) {
    const fh = await fsp.open(partPath, 'w');
    await fh.close();
  }
  return { finalPath, partPath, existingSize };
});

ipcMain.handle('fs:write-chunk', async (_event, { partPath, offset, data }) => {
  const buf = Buffer.from(data);
  const fh = await fsp.open(partPath, 'r+');
  try {
    await fh.write(buf, 0, buf.length, offset);
  } finally {
    await fh.close();
  }
  return { written: buf.length };
});

ipcMain.handle('fs:finalize-download', async (_event, { partPath, finalPath }) => {
  let target = finalPath;
  if (fs.existsSync(target)) {
    const parsed = path.parse(finalPath);
    target = path.join(parsed.dir, `${parsed.name}_${Date.now()}${parsed.ext}`);
  }
  await fsp.rename(partPath, target);
  return { finalPath: target };
});

ipcMain.handle('shell:open-path', async (_e, filePath) => shell.openPath(filePath));
ipcMain.handle('shell:show-in-folder', async (_e, filePath) => {
  shell.showItemInFolder(filePath);
  return true;
});
