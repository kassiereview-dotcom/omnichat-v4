/**
 * Tự động kiểm tra và sửa lỗi thiếu file chạy electron.exe trên Windows
 * (Xử lý triệt để lỗi npm mới chặn postinstall hoặc tải từ GitHub bị gián đoạn)
 */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');

const desktopDir = path.resolve(__dirname, '..');
const electronDir = path.join(desktopDir, 'node_modules', 'electron');
const pathTxt = path.join(electronDir, 'path.txt');
const installScript = path.join(electronDir, 'install.js');

function isElectronReady() {
  if (!fs.existsSync(pathTxt)) return false;
  const rel = fs.readFileSync(pathTxt, 'utf8').trim();
  if (!rel) return false;
  const binPath = path.join(electronDir, 'dist', rel);
  return fs.existsSync(binPath);
}

if (isElectronReady()) {
  process.exit(0);
}

console.log('[OmniChat] Phát hiện chưa có file chạy electron.exe, đang tự động tải...');

if (!fs.existsSync(installScript)) {
  console.error('[OmniChat] Không tìm thấy thư mục node_modules/electron. Hãy chạy: npm install');
  process.exit(1);
}

function runInstall(extraEnv = {}) {
  const env = { ...process.env, ...extraEnv };
  delete env.ELECTRON_SKIP_BINARY_DOWNLOAD;
  return spawnSync(process.execPath, [installScript], {
    cwd: electronDir,
    stdio: 'inherit',
    env,
  });
}

// Lần 1: Tải từ nguồn chính thức GitHub
console.log('[OmniChat] Đang tải Electron từ máy chủ chính thức...');
let res = runInstall({ DEBUG: '@electron/get*' });

if (!isElectronReady()) {
  // Lần 2: Tự động chuyển sang mirror nhanh nếu GitHub chậm hoặc bị chặn
  console.log('[OmniChat] Thử tải lại qua máy chủ dự phòng (npmmirror)...');
  res = runInstall({
    ELECTRON_MIRROR: 'https://npmmirror.com/mirrors/electron/',
    ELECTRON_CUSTOM_DIR: '{{ version }}',
    DEBUG: '@electron/get*',
  });
}

if (!isElectronReady()) {
  console.error('\n[OmniChat] Không thể tự động tải file chạy electron.exe.');
  console.error('Nguyên nhân thường gặp: mạng chặn tải file lớn từ GitHub/Mirror hoặc tường lửa.');
  console.error('Giải pháp dự phòng: mở start-server.bat rồi dùng chế độ App Windows (Edge/Chrome) trong start-desktop.bat.');
  process.exit(res && res.status ? res.status : 1);
}

console.log('[OmniChat] Đã cài đặt xong electron.exe!');
process.exit(0);
