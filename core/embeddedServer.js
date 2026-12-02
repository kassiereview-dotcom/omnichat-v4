/**
 * OmniChat v3.0 Embedded Self-Hosted Server
 * Chạy trực tiếp bên trong ứng dụng Electron (hoặc chạy độc lập bằng `node core/embeddedServer.js`)
 */
const http = require('http');
const https = require('https');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { URL } = require('url');
const { SimpleWSServer } = require('./ws');
const { FileStore } = require('./fileStore');
const { WebPushManager } = require('./webPush');

function getLanUrls(port) {
  const urls = [];
  const ifaces = os.networkInterfaces();
  for (const list of Object.values(ifaces)) {
    for (const iface of list || []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        urls.push(`http://${iface.address}:${port}`);
      }
    }
  }
  return urls;
}

const MIME_MAP = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
};

function startEmbeddedServer(options = {}) {
  const PORT = parseInt(options.port !== undefined ? options.port : (process.env.PORT || 3000), 10);
  const HOST = options.host || process.env.HOST || '0.0.0.0';
  const baseDataDir = options.baseDir || path.resolve(__dirname, '..');
  const STORAGE_DIR = path.resolve(options.storageDir || path.join(baseDataDir, 'storage'));
  const DATA_DIR = path.resolve(options.dataDir || path.join(baseDataDir, 'data'));
  const RENDERER_DIR = path.resolve(options.rendererDir || path.join(__dirname, '../renderer'));
  const chunkSizeMB = options.chunkSizeMB || 4;
  const iceServers = options.iceServers || [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ];

  fs.mkdirSync(DATA_DIR, { recursive: true });
  const fileStore = new FileStore(STORAGE_DIR);
  const webPushMgr = new WebPushManager(DATA_DIR);

  const statePath = path.join(DATA_DIR, 'state.json');
  let state = {
    users: {},
    rooms: {
      room_general: {
        roomId: 'room_general',
        name: 'Phòng Chung (Nhóm)',
        type: 'group',
        members: [],
        createdAt: Date.now(),
      },
    },
    messages: {},
  };

  if (fs.existsSync(statePath)) {
    try {
      state = { ...state, ...JSON.parse(fs.readFileSync(statePath, 'utf8')) };
    } catch (_) {}
  }

  let saveTimer = null;
  function scheduleSaveState() {
    if (saveTimer) return;
    saveTimer = setTimeout(() => {
      saveTimer = null;
      try {
        const tmp = statePath + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
        fs.renameSync(tmp, statePath);
      } catch (_) {}
    }, 300);
  }

  const onlineSockets = new Map();
  const socketToUser = new Map();
  const pendingCalls = new Map(); // targetUserId -> { invite, iceCandidates, expiresAt }
  let currentPublicUrl = options.publicUrl || null;

  function sendToUser(userId, payload) {
    const sockets = onlineSockets.get(userId);
    if (!sockets) return false;
    const text = JSON.stringify(payload);
    let sent = false;
    for (const ws of Array.from(sockets)) {
      if (ws.isOpen) {
        try {
          ws.send(text);
          sent = true;
        } catch (_) {
          try { ws.close(); } catch (__) {}
        }
      }
    }
    return sent;
  }

  function broadcast(payload, excludeWs = null) {
    const text = JSON.stringify(payload);
    for (const sockets of onlineSockets.values()) {
      for (const ws of Array.from(sockets)) {
        if (ws.isOpen && ws !== excludeWs) {
          try {
            ws.send(text);
          } catch (_) {
            try { ws.close(); } catch (__) {}
          }
        }
      }
    }
  }

  function getOnlineUserList() {
    return Object.values(state.users).map((u) => ({
      ...u,
      online: onlineSockets.has(u.userId) && onlineSockets.get(u.userId).size > 0,
      hasPush: (Array.isArray(u.pushSubscriptions) && u.pushSubscriptions.length > 0) || !!u.ntfyTopic,
    }));
  }

  function formatTimeVN(ts = Date.now()) {
    const d = new Date(ts);
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(d.getSeconds()).padStart(2, '0')}`;
  }

  function logNtfyEvent(line) {
    try {
      const logPath = path.join(DATA_DIR, 'ntfy-push.log');
      fs.appendFileSync(logPath, `[${new Date().toISOString()}] ${line}\n`, 'utf8');
    } catch (_) {}
  }

  function sendNtfyPushOnce({ topic, serverUrl = 'https://ntfy.sh', title, message, priority = 4, tags = [], click = 'mvtchat://open' }) {
    return new Promise((resolve) => {
      const cleanTopic = String(topic || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
      if (!cleanTopic) return resolve({ ok: false, error: 'Chưa nhập tên kênh ntfy' });
      const base = String(serverUrl || 'https://ntfy.sh').trim().replace(/\/+$/, '') || 'https://ntfy.sh';
      let parsed;
      try {
        parsed = new URL(base + '/');
      } catch (_) {
        return resolve({ ok: false, error: 'Địa chỉ máy chủ ntfy không hợp lệ' });
      }
      const lib = parsed.protocol === 'http:' ? http : https;
      const body = JSON.stringify({
        topic: cleanTopic,
        title: String(title || 'MVT CHAT'),
        message: String(message || 'Bạn có thông báo mới'),
        priority: Number(priority) || 4,
        tags: Array.isArray(tags) ? tags : [],
        click: click || undefined,
      });
      const req = lib.request(
        parsed,
        {
          method: 'POST',
          timeout: 8000,
          headers: {
            'Content-Type': 'application/json; charset=utf-8',
            'Content-Length': Buffer.byteLength(body),
            'Connection': 'close',
          },
        },
        (res) => {
          let respText = '';
          res.on('data', (c) => { respText += c; });
          res.on('end', () => {
            const ok = res.statusCode >= 200 && res.statusCode < 300;
            resolve({ ok, status: res.statusCode, error: ok ? null : `HTTP ${res.statusCode}: ${respText.slice(0, 120)}` });
          });
        }
      );
      req.on('timeout', () => {
        req.destroy();
        resolve({ ok: false, error: 'Hết thời gian kết nối ntfy (timeout)' });
      });
      req.on('error', (err) => {
        resolve({ ok: false, error: err && err.message ? err.message : 'Lỗi gửi ntfy' });
      });
      req.write(body);
      req.end();
    });
  }

  async function sendNtfyPush(opts) {
    const delays = [0, 800, 2200];
    let lastRes = { ok: false, error: 'Unknown error' };
    for (let i = 0; i < delays.length; i++) {
      if (delays[i] > 0) await new Promise((r) => setTimeout(r, delays[i]));
      lastRes = await sendNtfyPushOnce(opts);
      if (lastRes.ok) {
        logNtfyEvent(`OK topic=${opts.topic} prio=${opts.priority || 4} try=${i + 1} title=${opts.title}`);
        return lastRes;
      }
      logNtfyEvent(`FAIL topic=${opts.topic} try=${i + 1} err=${lastRes.error || lastRes.status}`);
    }
    return lastRes;
  }

  async function notifyUserWebPush(uid, { title, body, tag, urgent = false }) {
    const user = state.users[uid];
    if (!user || !Array.isArray(user.pushSubscriptions) || user.pushSubscriptions.length === 0) return { sent: 0, errors: [] };
    let sent = 0;
    const errors = [];
    const remaining = [];
    for (const sub of user.pushSubscriptions) {
      const r = await webPushMgr.sendToSubscription(sub, { title, body, tag, urgent, url: '/' }, { urgent });
      if (r.ok) {
        sent++;
        remaining.push(sub);
      } else if (r.expired) {
        // drop expired 404/410 subscription
      } else {
        errors.push(r.error || 'Push error');
        remaining.push(sub);
      }
    }
    if (remaining.length !== user.pushSubscriptions.length) {
      user.pushSubscriptions = remaining;
      scheduleSaveState();
    }
    return { sent, errors };
  }

  function notifyRecipientsViaNtfy(recipientIds, senderId, { title, message, priority = 4, tags = [] }) {
    const sentTopics = new Set();
    const stamp = formatTimeVN();
    const urgent = priority >= 5;
    const uniqueUids = new Set();
    for (const uid of recipientIds || []) {
      if (!uid || uid === senderId) continue;
      if (uniqueUids.has(uid)) continue;
      uniqueUids.add(uid);

      const user = state.users[uid];
      if (!user) continue;

      // 1) Official iOS / Web Push (APNs & FCM) — works even when app is swiped closed!
      if (Array.isArray(user.pushSubscriptions) && user.pushSubscriptions.length > 0) {
        notifyUserWebPush(uid, {
          title,
          body: `${message} (${stamp})`,
          tag: `mvt-${urgent ? 'urgent' : 'msg'}-${Date.now()}`,
          urgent,
        }).catch(() => {});
      }

      // 2) Optional ntfy push fallback
      if (!user.ntfyTopic) continue;
      const isOnline = onlineSockets.has(uid) && onlineSockets.get(uid).size > 0;
      const alwaysPush = user.ntfyAlways !== false;
      if (!alwaysPush && isOnline) continue;
      const key = `${user.ntfyServer || 'https://ntfy.sh'}|${user.ntfyTopic}`;
      if (sentTopics.has(key)) continue;
      sentTopics.add(key);
      sendNtfyPush({
        topic: user.ntfyTopic,
        serverUrl: user.ntfyServer || 'https://ntfy.sh',
        title,
        message: `${message} (${stamp})`,
        priority,
        tags,
      }).catch(() => {});
    }
  }

  function readJsonBody(req, maxBytes = 2 * 1024 * 1024) {
    return new Promise((resolve, reject) => {
      let size = 0;
      const chunks = [];
      req.on('data', (c) => {
        size += c.length;
        if (size > maxBytes) {
          reject(new Error('JSON body too large'));
          req.destroy();
          return;
        }
        chunks.push(c);
      });
      req.on('end', () => {
        try {
          const text = Buffer.concat(chunks).toString('utf8');
          resolve(text ? JSON.parse(text) : {});
        } catch (_) {
          reject(new Error('Invalid JSON'));
        }
      });
      req.on('error', reject);
    });
  }

  function sendJson(res, status, data) {
    res.writeHead(status, {
      'Content-Type': 'application/json; charset=utf-8',
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, Range',
    });
    res.end(JSON.stringify(data));
  }

  const httpServer = http.createServer(async (req, res) => {
    if (req.method === 'OPTIONS') {
      res.writeHead(204, {
        'Access-Control-Allow-Origin': '*',
        'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
        'Access-Control-Allow-Headers': 'Content-Type, Range',
      });
      res.end();
      return;
    }

    const parsedUrl = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
    const pathname = parsedUrl.pathname;

    try {
      if (req.method === 'GET' && pathname === '/api/health') {
        return sendJson(res, 200, {
          ok: true,
          version: '3.0.0',
          server: 'OmniChat All-in-One Embedded Server',
          chunkSizeMB,
          iceServers,
          storageDir: STORAGE_DIR,
          onlineUsers: onlineSockets.size,
        });
      }

      if (req.method === 'GET' && pathname === '/api/network-info') {
        const actualPort = httpServer.address() ? httpServer.address().port : PORT;
        return sendJson(res, 200, {
          localUrl: `http://localhost:${actualPort}`,
          lanUrls: getLanUrls(actualPort),
          publicUrl: currentPublicUrl,
          storageDir: STORAGE_DIR,
          port: actualPort,
        });
      }

      if (req.method === 'POST' && pathname === '/api/uploads/init') {
        return sendJson(res, 200, await fileStore.initUpload(await readJsonBody(req)));
      }

      const statusMatch = /^\/api\/uploads\/([^/]+)\/status$/.exec(pathname);
      if (req.method === 'GET' && statusMatch) {
        return sendJson(res, 200, await fileStore.getStatus(statusMatch[1]));
      }

      const chunkMatch = /^\/api\/uploads\/([^/]+)\/chunk\/(\d+)$/.exec(pathname);
      if (req.method === 'PUT' && chunkMatch) {
        return sendJson(res, 200, await fileStore.writeChunk(chunkMatch[1], parseInt(chunkMatch[2], 10), req));
      }

      const completeMatch = /^\/api\/uploads\/([^/]+)\/complete$/.exec(pathname);
      if (req.method === 'POST' && completeMatch) {
        return sendJson(res, 200, await fileStore.completeUpload(completeMatch[1]));
      }

      const fileMetaMatch = /^\/api\/files\/([^/]+)\/meta$/.exec(pathname);
      if (req.method === 'GET' && fileMetaMatch) {
        const rec = fileStore.getFileRecord(fileMetaMatch[1]);
        if (!rec) return sendJson(res, 404, { error: 'File not found' });
        return sendJson(res, 200, rec);
      }

      const fileMatch = /^\/api\/files\/([^/]+)$/.exec(pathname);
      if (req.method === 'GET' && fileMatch) {
        return fileStore.streamFile(fileMatch[1], req, res);
      }

      if (req.method === 'GET' && pathname === '/api/push/vapid-public-key') {
        return sendJson(res, 200, {
          enabled: webPushMgr.enabled,
          publicKey: webPushMgr.getPublicKey(),
        });
      }

      if (req.method === 'POST' && pathname === '/api/push/subscribe') {
        const body = await readJsonBody(req);
        const uid = String(body.userId || '').trim();
        const sub = body.subscription;
        if (!uid || !sub || !sub.endpoint) {
          return sendJson(res, 400, { ok: false, error: 'Thiếu userId hoặc subscription' });
        }
        if (!state.users[uid]) {
          state.users[uid] = { userId: uid, displayName: uid, lastSeen: Date.now() };
        }
        const list = Array.isArray(state.users[uid].pushSubscriptions) ? state.users[uid].pushSubscriptions : [];
        const filtered = list.filter((s) => s && s.endpoint !== sub.endpoint);
        filtered.push(sub);
        state.users[uid].pushSubscriptions = filtered.slice(-5);
        scheduleSaveState();
        return sendJson(res, 200, { ok: true, count: state.users[uid].pushSubscriptions.length });
      }

      if (req.method === 'POST' && pathname === '/api/push/unsubscribe') {
        const body = await readJsonBody(req);
        const uid = String(body.userId || '').trim();
        const endpoint = String(body.endpoint || '').trim();
        if (uid && state.users[uid] && Array.isArray(state.users[uid].pushSubscriptions)) {
          state.users[uid].pushSubscriptions = state.users[uid].pushSubscriptions.filter((s) => s && s.endpoint !== endpoint);
          scheduleSaveState();
        }
        return sendJson(res, 200, { ok: true });
      }

      if (req.method === 'POST' && pathname === '/api/push/test') {
        const body = await readJsonBody(req);
        const uid = String(body.userId || '').trim();
        if (!uid) return sendJson(res, 400, { ok: false, error: 'Thiếu userId' });
        const r = await notifyUserWebPush(uid, {
          title: '🔔 MVT CHAT · Thông báo iOS hoạt động!',
          body: `Bạn sẽ nhận tin nhắn & cảnh báo ngay cả khi vuốt thoát hẳn app (${formatTimeVN()})`,
          tag: 'mvt-test-' + Date.now(),
          urgent: true,
        });
        return sendJson(res, 200, { ok: r.sent > 0, sent: r.sent, errors: r.errors });
      }

      if (req.method === 'GET' && fs.existsSync(RENDERER_DIR)) {
        const rel = pathname === '/' ? '/index.html' : pathname;
        const safeTarget = path.normalize(path.join(RENDERER_DIR, rel));
        if (safeTarget.startsWith(RENDERER_DIR) && fs.existsSync(safeTarget) && fs.statSync(safeTarget).isFile()) {
          const ext = path.extname(safeTarget).toLowerCase();
          const headers = {
            'Content-Type': MIME_MAP[ext] || 'application/octet-stream',
            'Access-Control-Allow-Origin': '*',
          };
          if (rel === '/sw.js') {
            headers['Service-Worker-Allowed'] = '/';
            headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
          } else if (['.html', '.css', '.js', '.json'].includes(ext)) {
            headers['Cache-Control'] = 'no-cache, no-store, must-revalidate';
            headers['Pragma'] = 'no-cache';
          } else {
            headers['Cache-Control'] = 'public, max-age=86400';
          }
          const data = fs.readFileSync(safeTarget);
          headers['Content-Length'] = data.length;
          res.writeHead(200, headers);
          res.end(data);
          return;
        }
      }

      sendJson(res, 404, { error: 'Not found' });
    } catch (err) {
      sendJson(res, 400, { error: err.message, missingChunks: err.missingChunks });
    }
  });

  const wss = new SimpleWSServer(httpServer);

  wss.on('connection', (ws) => {
    ws._missedPongs = 0;
    ws.on('error', () => {});
    ws.on('pong', () => { ws._missedPongs = 0; });
    ws.on('message', (raw) => {
      ws._missedPongs = 0;
      let msg;
      try {
        msg = JSON.parse(typeof raw === 'string' ? raw : raw.toString('utf8'));
      } catch (_) {
        return;
      }

      const { type } = msg;

      if (type === 'auth') {
        const userId = String(msg.userId || '').trim();
        const displayName = String(msg.displayName || userId).trim();
        if (!userId) return;

        socketToUser.set(ws, userId);
        if (!onlineSockets.has(userId)) onlineSockets.set(userId, new Set());
        onlineSockets.get(userId).add(ws);

        const prevUser = state.users[userId] || {};
        state.users[userId] = {
          ...prevUser,
          userId,
          displayName,
          publicKeyJwk: msg.publicKeyJwk || prevUser.publicKeyJwk || null,
          ntfyTopic: msg.ntfyTopic !== undefined ? String(msg.ntfyTopic || '').trim() : (prevUser.ntfyTopic || ''),
          ntfyServer: msg.ntfyServer !== undefined ? String(msg.ntfyServer || 'https://ntfy.sh').trim() : (prevUser.ntfyServer || 'https://ntfy.sh'),
          ntfyAlways: msg.ntfyAlways !== undefined ? !!msg.ntfyAlways : (prevUser.ntfyAlways !== false),
          lastSeen: Date.now(),
        };

        const general = state.rooms.room_general;
        if (general && !general.members.includes(userId)) general.members.push(userId);
        scheduleSaveState();

        ws.send(JSON.stringify({
          type: 'init',
          user: state.users[userId],
          users: getOnlineUserList(),
          rooms: Object.values(state.rooms).filter(
            (r) => r.type === 'group' || (r.members && r.members.includes(userId))
          ),
          iceServers,
          chunkSizeMB,
        }));
        broadcast({ type: 'users-update', users: getOnlineUserList() });

        // Deliver pending call invite if user just woke up from Push notification
        const pending = pendingCalls.get(userId);
        if (pending && Date.now() < pending.expiresAt) {
          pendingCalls.delete(userId);
          setTimeout(() => {
            sendToUser(userId, pending.invite);
            for (const cand of pending.iceCandidates) {
              sendToUser(userId, cand);
            }
          }, 250);
        } else if (pending) {
          pendingCalls.delete(userId);
        }
        return;
      }

      const senderId = socketToUser.get(ws);
      if (!senderId) return;

      if (type === 'create-group') {
        const name = String(msg.name || 'Nhóm mới').trim();
        const members = Array.from(new Set([senderId, ...(Array.isArray(msg.members) ? msg.members : [])]));
        const roomId = 'group_' + crypto.randomBytes(6).toString('hex');
        const room = {
          roomId,
          name,
          type: 'group',
          members,
          createdBy: senderId,
          createdAt: Date.now(),
          encryptedGroupKeys: msg.encryptedGroupKeys || {},
        };
        state.rooms[roomId] = room;
        state.messages[roomId] = [];
        scheduleSaveState();
        for (const m of members) sendToUser(m, { type: 'room-created', room });
        return;
      }

      if (type === 'get-history') {
        const roomId = String(msg.roomId || '');
        ws.send(JSON.stringify({ type: 'history', roomId, messages: (state.messages[roomId] || []).slice(-200) }));
        return;
      }

      if (type === 'ping-check') {
        try { ws.send(JSON.stringify({ type: 'pong-check' })); } catch (_) {}
        return;
      }

      if (type === 'chat-message') {
        const { roomId, targetUserId, ciphertext, iv, kind, attachment, e2ee } = msg;
        if (!roomId) return;
        const record = {
          id: 'msg_' + crypto.randomBytes(8).toString('hex'),
          roomId,
          senderId,
          senderName: (state.users[senderId] && state.users[senderId].displayName) || senderId,
          targetUserId: targetUserId || null,
          ciphertext: ciphertext || null,
          iv: iv || null,
          e2ee: e2ee !== false,
          kind: kind || 'text',
          attachment: attachment || null,
          timestamp: Date.now(),
        };
        if (!state.messages[roomId]) state.messages[roomId] = [];
        state.messages[roomId].push(record);
        if (state.messages[roomId].length > 2000) state.messages[roomId] = state.messages[roomId].slice(-2000);
        scheduleSaveState();

        if (targetUserId) {
          sendToUser(senderId, { type: 'chat-message', message: record });
          if (targetUserId !== senderId) sendToUser(targetUserId, { type: 'chat-message', message: record });
          notifyRecipientsViaNtfy([targetUserId], senderId, {
            title: `💬 ${record.senderName} · MVT CHAT`,
            message: record.kind === 'server-file' && record.attachment
              ? `📎 Đã gửi tệp: ${record.attachment.fileName || 'Tệp mới'}`
              : '🔒 Bạn có tin nhắn mới trong MVT CHAT',
            priority: 4,
            tags: ['speech_balloon'],
          });
        } else {
          const room = state.rooms[roomId];
          const members = (room && room.members && room.members.length > 0)
            ? room.members
            : Object.keys(state.users);
          if (room && room.members && room.members.length > 0) {
            for (const m of room.members) sendToUser(m, { type: 'chat-message', message: record });
          } else {
            broadcast({ type: 'chat-message', message: record });
          }
          notifyRecipientsViaNtfy(members, senderId, {
            title: `💬 ${record.senderName} (${room ? room.name : 'Nhóm'})`,
            message: record.kind === 'server-file' && record.attachment
              ? `📎 Đã gửi tệp: ${record.attachment.fileName || 'Tệp mới'}`
              : '🔒 Có tin nhắn nhóm mới trong MVT CHAT',
            priority: 4,
            tags: ['speech_balloon'],
          });
        }
        return;
      }

      if (type === 'set-ntfy') {
        const cleanTopic = String(msg.topic || '').trim().replace(/[^a-zA-Z0-9_-]/g, '');
        const cleanServer = String(msg.serverUrl || 'https://ntfy.sh').trim().replace(/\/+$/, '') || 'https://ntfy.sh';
        const always = msg.alwaysNotify !== false;
        if (state.users[senderId]) {
          state.users[senderId].ntfyTopic = cleanTopic;
          state.users[senderId].ntfyServer = cleanServer;
          state.users[senderId].ntfyAlways = always;
          scheduleSaveState();
        }
        ws.send(JSON.stringify({
          type: 'ntfy-saved',
          ntfyTopic: cleanTopic,
          ntfyServer: cleanServer,
          ntfyAlways: always,
        }));
        return;
      }

      if (type === 'test-ntfy') {
        const cleanTopic = String(msg.topic || (state.users[senderId] && state.users[senderId].ntfyTopic) || '').trim();
        const cleanServer = String(msg.serverUrl || (state.users[senderId] && state.users[senderId].ntfyServer) || 'https://ntfy.sh').trim();
        sendNtfyPush({
          topic: cleanTopic,
          serverUrl: cleanServer,
          title: '🔔 MVT CHAT · Kết nối ntfy thành công!',
          message: 'iPhone của bạn sẽ nhận được tin nhắn, cuộc gọi & cảnh báo ngay cả khi đã thoát app!',
          priority: 4,
          tags: ['white_check_mark', 'bell'],
        }).then((r) => {
          try {
            ws.send(JSON.stringify({ type: 'ntfy-test-result', ok: r.ok, error: r.error || null }));
          } catch (_) {}
        });
        return;
      }

      if (type === 'delete-message') {
        const roomId = String(msg.roomId || '');
        const messageId = String(msg.messageId || '');
        if (!roomId || !messageId) return;
        const list = state.messages[roomId];
        if (!Array.isArray(list)) return;
        const idx = list.findIndex((m) => m.id === messageId);
        if (idx === -1) return;
        const removed = list.splice(idx, 1)[0];
        if (removed && removed.attachment && removed.attachment.fileId) {
          fileStore.deleteFile(removed.attachment.fileId).catch(() => {});
        }
        scheduleSaveState();

        const payload = { type: 'message-deleted', roomId, messageId, deletedBy: senderId };
        if (removed && removed.targetUserId) {
          sendToUser(removed.senderId, payload);
          if (removed.targetUserId !== removed.senderId) sendToUser(removed.targetUserId, payload);
        } else {
          const room = state.rooms[roomId];
          if (room && room.members && room.members.length > 0) {
            for (const m of room.members) sendToUser(m, payload);
          } else {
            broadcast(payload);
          }
        }
        return;
      }

      if (type === 'nudge-alert') {
        const roomId = String(msg.roomId || '');
        const targetUserId = msg.targetUserId || null;
        const variant = msg.variant === 2 ? 2 : 1;
        const senderName = (state.users[senderId] && state.users[senderId].displayName) || senderId;
        const payload = {
          type: 'nudge-alert',
          roomId,
          variant,
          fromUserId: senderId,
          fromName: senderName,
          timestamp: Date.now(),
        };
        const pushTitle = variant === 2
          ? `⚡ CẢNH BÁO 2 TỪ ${senderName.toUpperCase()}!`
          : `🚨 CẢNH BÁO TỪ ${senderName.toUpperCase()}!`;
        const pushBody = variant === 2
          ? 'Ra xã hội làm ăn bươn chải... Mở MVT CHAT ngay!'
          : 'Có tin nhắn kìa! Bấm vào để mở MVT CHAT ngay!';
        if (targetUserId) {
          sendToUser(senderId, payload);
          if (targetUserId !== senderId) sendToUser(targetUserId, payload);
          notifyRecipientsViaNtfy([targetUserId], senderId, {
            title: pushTitle,
            message: pushBody,
            priority: 5,
            tags: [variant === 2 ? 'zap' : 'rotating_light'],
          });
        } else {
          const room = state.rooms[roomId];
          const members = (room && room.members && room.members.length > 0)
            ? room.members
            : Object.keys(state.users);
          if (room && room.members && room.members.length > 0) {
            for (const m of room.members) sendToUser(m, payload);
          } else {
            broadcast(payload);
          }
          notifyRecipientsViaNtfy(members, senderId, {
            title: pushTitle,
            message: pushBody,
            priority: 5,
            tags: [variant === 2 ? 'zap' : 'rotating_light'],
          });
        }
        return;
      }

      if (
        type === 'signal' ||
        type === 'call-invite' ||
        type === 'call-accept' ||
        type === 'call-reject' ||
        type === 'call-end' ||
        type === 'p2p-offer-meta' ||
        type === 'p2p-accept-meta' ||
        type === 'p2p-reject-meta'
      ) {
        const { targetUserId } = msg;
        if (!targetUserId) return;
        const fromName = (state.users[senderId] && state.users[senderId].displayName) || senderId;
        const fullPayload = {
          ...msg,
          fromUserId: senderId,
          fromName,
        };
        const delivered = sendToUser(targetUserId, fullPayload);
        if (type === 'call-invite') {
          notifyRecipientsViaNtfy([targetUserId], senderId, {
            title: `📞 ${fromName} đang gọi ${msg.withVideo ? 'Video' : 'Thoại'}...`,
            message: 'Bấm vào để mở MVT CHAT nghe máy ngay!',
            priority: 5,
            tags: ['telephone_receiver'],
          });
          if (!delivered) {
            const targetUser = state.users[targetUserId];
            const hasPush = !!(targetUser && ((Array.isArray(targetUser.pushSubscriptions) && targetUser.pushSubscriptions.length > 0) || targetUser.ntfyTopic));
            if (hasPush) {
              pendingCalls.set(targetUserId, {
                invite: fullPayload,
                iceCandidates: [],
                expiresAt: Date.now() + 45000,
              });
            }
            ws.send(JSON.stringify({ type: 'peer-offline', targetUserId, originalType: type, pushSent: hasPush }));
          } else {
            pendingCalls.delete(targetUserId);
          }
        } else if (type === 'signal' && msg.channel === 'call' && !delivered) {
          const p = pendingCalls.get(targetUserId);
          if (p && Date.now() < p.expiresAt) p.iceCandidates.push(fullPayload);
        } else if (type === 'call-end' || type === 'call-accept' || type === 'call-reject') {
          pendingCalls.delete(targetUserId);
          pendingCalls.delete(senderId);
        } else if (!delivered && type === 'p2p-offer-meta') {
          ws.send(JSON.stringify({ type: 'peer-offline', targetUserId, originalType: type }));
        }
      }
    });

    ws.on('close', () => {
      const userId = socketToUser.get(ws);
      socketToUser.delete(ws);
      if (userId && onlineSockets.has(userId)) {
        onlineSockets.get(userId).delete(ws);
        if (onlineSockets.get(userId).size === 0) {
          onlineSockets.delete(userId);
          if (state.users[userId]) {
            state.users[userId].lastSeen = Date.now();
            scheduleSaveState();
          }
        }
        broadcast({ type: 'users-update', users: getOnlineUserList() });
      }
    });
  });

  const pingInterval = setInterval(() => {
    for (const ws of Array.from(wss.clients)) {
      if (!ws.isOpen) continue;
      ws._missedPongs = (ws._missedPongs || 0) + 1;
      if (ws._missedPongs >= 3) {
        try { ws.socket.destroy(); } catch (_) {}
        ws._handleClose();
      } else {
        ws.ping();
      }
    }
  }, 15000);

  httpServer.on('close', () => clearInterval(pingInterval));

  return new Promise((resolve, reject) => {
    httpServer.once('error', (err) => {
      if (err && err.code === 'EADDRINUSE') {
        // Đã có 1 cửa sổ OmniChat khác đang chạy server trên cổng này -> dùng chung server đó
        resolve({
          reusedExisting: true,
          port: PORT,
          localUrl: `http://localhost:${PORT}`,
          lanUrls: getLanUrls(PORT),
          storageDir: STORAGE_DIR,
          setPublicUrl: (u) => { currentPublicUrl = u; },
          close: () => {},
        });
      } else {
        reject(err);
      }
    });

    httpServer.listen(PORT, () => {
      const actualPort = httpServer.address().port;
      resolve({
        reusedExisting: false,
        port: actualPort,
        localUrl: `http://localhost:${actualPort}`,
        lanUrls: getLanUrls(actualPort),
        storageDir: STORAGE_DIR,
        httpServer,
        setPublicUrl: (u) => { currentPublicUrl = u; },
        deleteUser: (targetUserId) => {
          const uid = String(targetUserId || '').trim();
          if (!uid || !state.users[uid]) return { ok: false, error: 'Không tìm thấy người dùng' };
          const sockets = onlineSockets.get(uid);
          if (sockets) {
            for (const ws of Array.from(sockets)) {
              try {
                ws.send(JSON.stringify({ type: 'force-deleted', userId: uid }));
                ws.close();
              } catch (_) {}
            }
            onlineSockets.delete(uid);
          }
          pendingCalls.delete(uid);
          delete state.users[uid];
          for (const room of Object.values(state.rooms)) {
            if (Array.isArray(room.members)) {
              room.members = room.members.filter((m) => m !== uid);
            }
          }
          scheduleSaveState();
          broadcast({ type: 'users-update', users: getOnlineUserList() });
          return { ok: true, userId: uid };
        },
        close: () => {
          clearInterval(pingInterval);
          httpServer.close();
        },
      });
    });
  });
}

if (require.main === module) {
  startEmbeddedServer().then((info) => {
    console.log(`[OmniChat Server] Đang chạy tại ${info.localUrl}`);
  });
}

module.exports = { startEmbeddedServer, getLanUrls };
