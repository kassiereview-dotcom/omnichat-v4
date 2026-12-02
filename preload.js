const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('omniNative', {
  isElectron: true,
  // Auto-Installer & Environment Check
  checkEnvironment: () => ipcRenderer.invoke('env:check'),
  installTool: (toolName) => ipcRenderer.invoke('env:install-tool', toolName),
  onInstallLog: (cb) => ipcRenderer.on('env:install-log', (_e, line) => cb(line)),

  // Host & 1-Click Internet Tunnel
  getHostInfo: () => ipcRenderer.invoke('host:get-info'),
  pickStorageDir: () => ipcRenderer.invoke('host:pick-storage-dir'),
  deleteUser: (userId) => ipcRenderer.invoke('host:delete-user', userId),
  startTailscaleFunnel: () => ipcRenderer.invoke('tunnel:start-tailscale'),
  startCloudflareTunnel: () => ipcRenderer.invoke('tunnel:start-cloudflare'),
  stopTunnel: () => ipcRenderer.invoke('tunnel:stop'),
  openExternal: (url) => ipcRenderer.invoke('shell:open-external', url),
  openRemoteInApp: (url) => ipcRenderer.invoke('app:load-remote', url),
  backToLocalApp: () => ipcRenderer.invoke('app:load-local'),

  // Unlimited Streaming Disk I/O
  pickFiles: () => ipcRenderer.invoke('dialog:pick-files'),
  readChunk: (filePath, offset, length) => ipcRenderer.invoke('fs:read-chunk', { filePath, offset, length }),
  prepareDownload: (fileName) => ipcRenderer.invoke('fs:prepare-download', { fileName }),
  writeChunk: (partPath, offset, uint8Array) => ipcRenderer.invoke('fs:write-chunk', { partPath, offset, data: uint8Array }),
  finalizeDownload: (partPath, finalPath) => ipcRenderer.invoke('fs:finalize-download', { partPath, finalPath }),
  openPath: (filePath) => ipcRenderer.invoke('shell:open-path', filePath),
  showInFolder: (filePath) => ipcRenderer.invoke('shell:show-in-folder', filePath),
});
