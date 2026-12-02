/**
 * OmniChat v4.0 UI Controller (Auto-Setup + Modern Dark/Light UI)
 */
(function () {
  const cryptoMgr = new window.OmniCrypto.E2EEManager();

  // Restore theme preference (default dark)
  const savedTheme = localStorage.getItem('omnichat_theme') || 'dark';
  document.documentElement.setAttribute('data-theme', savedTheme);
  if (window.MVTStudio && window.MVTStudio.appearance) {
    window.MVTStudio.appearance.init();
  }

  // Pick up client handoff params from URL hash when Electron switches to remote origin
  try {
    if (window.location.hash && window.location.hash.includes('mvt_uid=')) {
      const hp = new URLSearchParams(window.location.hash.slice(1));
      const hName = hp.get('mvt_name');
      const hUid = hp.get('mvt_uid');
      if (hName && hUid) {
        localStorage.setItem('omnichat_display_name', hName);
        localStorage.setItem('omnichat_user_id', hUid);
        localStorage.setItem('omnichat_server_url', window.location.origin);
        localStorage.setItem('mvt_auto_login', '1');
      }
      history.replaceState(null, '', window.location.pathname + window.location.search);
    }
  } catch (_) {}

  const defaultOrigin =
    window.location && /^https?:/.test(window.location.protocol)
      ? window.location.origin
      : 'http://localhost:3000';

  const appState = {
    serverUrl: localStorage.getItem('omnichat_server_url') || defaultOrigin,
    userId: localStorage.getItem('omnichat_user_id') || '',
    displayName: localStorage.getItem('omnichat_display_name') || '',
    ws: null,
    iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
    chunkSizeMB: 4,
    users: [],
    rooms: [],
    activeRoom: null,
    messagesByRoom: new Map(),
    transfers: new Map(),
  };

  const loginModal = document.getElementById('loginModal');
  const appShell = document.getElementById('appShell');
  const inputDisplayName = document.getElementById('inputDisplayName');
  const inputUserId = document.getElementById('inputUserId');
  const inputServerUrl = document.getElementById('inputServerUrl');
  const btnConnect = document.getElementById('btnConnect');
  const loginError = document.getElementById('loginError');

  const myAvatar = document.getElementById('myAvatar');
  const sidebarMyName = document.getElementById('sidebarMyName');
  const sidebarServerLabel = document.getElementById('sidebarServerLabel');
  const wsStatusDot = document.getElementById('wsStatusDot');
  const groupList = document.getElementById('groupList');
  const userList = document.getElementById('userList');
  const searchInput = document.getElementById('searchInput');

  const activeAvatar = document.getElementById('activeAvatar');
  const activeRoomTitle = document.getElementById('activeRoomTitle');
  const activeRoomSub = document.getElementById('activeRoomSub');
  const btnVoiceCall = document.getElementById('btnVoiceCall');
  const btnVideoCall = document.getElementById('btnVideoCall');
  const messageList = document.getElementById('messageList');
  const messageInput = document.getElementById('messageInput');
  const btnSend = document.getElementById('btnSend');
  const btnAttachFile = document.getElementById('btnAttachFile');
  const hiddenFileInput = document.getElementById('hiddenFileInput');
  const transferTray = document.getElementById('transferTray');
  const dropOverlay = document.getElementById('dropOverlay');

  const shareHubModal = document.getElementById('shareHubModal');
  const sharePublicUrl = document.getElementById('sharePublicUrl');
  const shareLanList = document.getElementById('shareLanList');
  const shareStorageDir = document.getElementById('shareStorageDir');
  const tunnelStatusMsg = document.getElementById('tunnelStatusMsg');
  const installLogBox = document.getElementById('installLogBox');

  const badgeTailscale = document.getElementById('badgeTailscale');
  const descTailscale = document.getElementById('descTailscale');
  const btnInstallTailscale = document.getElementById('btnInstallTailscale');
  const badgeCloudflare = document.getElementById('badgeCloudflare');
  const descCloudflare = document.getElementById('descCloudflare');
  const btnInstallCloudflare = document.getElementById('btnInstallCloudflare');

  const groupModal = document.getElementById('groupModal');
  const inputGroupName = document.getElementById('inputGroupName');
  const groupMemberCheckboxes = document.getElementById('groupMemberCheckboxes');

  const incomingCallModal = document.getElementById('incomingCallModal');
  const callOverlay = document.getElementById('callOverlay');

  inputDisplayName.value = appState.displayName;
  inputUserId.value = appState.userId;
  inputServerUrl.value = appState.serverUrl;

  if (window.omniNative) {
    if (window.omniNative.getHostInfo) {
      window.omniNative.getHostInfo().then((info) => {
        if (!localStorage.getItem('omnichat_server_url') && info.localUrl) {
          inputServerUrl.value = info.localUrl;
          appState.serverUrl = info.localUrl;
        }
      }).catch(() => {});
    }
    if (window.omniNative.onInstallLog) {
      window.omniNative.onInstallLog((line) => {
        installLogBox.classList.remove('hidden');
        installLogBox.textContent += line + '\n';
        installLogBox.scrollTop = installLogBox.scrollHeight;
      });
    }
  }

  function dmRoomId(a, b) {
    return 'dm_' + [a, b].sort().join('__');
  }
  function initials(name) {
    return (name || '?').trim().slice(0, 2).toUpperCase();
  }
  function findUser(userId) {
    return appState.users.find((u) => u.userId === userId) || null;
  }
  const pendingWsMessages = [];
  function showOsNotification(title, body) {
    try {
      if (!('Notification' in window)) return;
      if (Notification.permission === 'granted') {
        const n = new Notification(title, { body });
        n.onclick = () => { try { window.focus(); } catch (_) {} };
      } else if (Notification.permission === 'default') {
        Notification.requestPermission().catch(() => {});
      }
    } catch (_) {}
  }

  function sendWs(payload) {
    if (appState.ws && appState.ws.readyState === WebSocket.OPEN) {
      appState.ws.send(JSON.stringify(payload));
      return true;
    }
    if (payload && (payload.type === 'chat-message' || payload.type === 'nudge-alert')) {
      pendingWsMessages.push(payload);
      ensureLiveConnection();
      return true;
    }
    return false;
  }
  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;').replace(/</g, '&lt;')
      .replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  const transferMgr = new window.OmniTransfer.TransferManager({
    getServerUrl: () => appState.serverUrl,
    getIceServers: () => appState.iceServers,
    sendSignal: sendWs,
    cryptoManager: cryptoMgr,
    onTransferUpdate: (t) => {
      appState.transfers.set(t.id, { ...t });
      renderTransferTray();
    },
    onP2PFileReceived: ({ fromUserId, fileName, fileSize, mimeType, savedPath, blobUrl }) => {
      const rId = dmRoomId(appState.userId, fromUserId);
      const sender = findUser(fromUserId);
      appendRoomMessage(rId, {
        id: 'p2p_rx_' + Date.now(),
        roomId: rId,
        senderId: fromUserId,
        senderName: (sender && sender.displayName) || fromUserId,
        kind: 'p2p-file',
        plainText: `Đã nhận tệp P2P trực tiếp: ${fileName}`,
        attachment: { fileName, fileSize, mimeType, savedPath, blobUrl, isP2P: true },
        timestamp: Date.now(),
        e2ee: true,
      });
    },
  });

  let isPreviewingIncoming = false;

  const callMgr = new window.OmniCall.CallManager({
    getIceServers: () => appState.iceServers,
    sendSignal: sendWs,
    onCallStateChange: (st) => {
      const audio = window.MVTStudio && window.MVTStudio.audio;
      if (st.status === 'incoming') {
        isPreviewingIncoming = false;
        const avatarEl = document.getElementById('incomingCallAvatar');
        if (avatarEl) avatarEl.textContent = initials(st.peerName || 'MV');
        document.getElementById('incomingCallTitle').textContent = st.peerName || 'Cuộc gọi đến';
        document.getElementById('incomingCallSub').textContent = st.withVideo
          ? 'Cuộc gọi Video HD · MVT CHAT'
          : 'Cuộc gọi Thoại E2EE · MVT CHAT';
        const pill = document.getElementById('incomingRingtonePill');
        if (pill && audio) pill.textContent = '🎵 ' + audio.getRingtoneObj().name;
        incomingCallModal.classList.remove('hidden');
        if (audio) audio.startRingtone();
      } else if (st.status === 'calling') {
        if (audio) {
          audio.stopRingtone();
          if (audio.startRingback) audio.startRingback();
        }
        incomingCallModal.classList.add('hidden');
        document.getElementById('callPeerLabel').textContent = `Đang gọi ${st.peerName}...`;
        callOverlay.classList.remove('hidden');
      } else if (st.status === 'active') {
        if (audio) {
          audio.stopRingtone();
          if (audio.stopRingback) audio.stopRingback();
        }
        incomingCallModal.classList.add('hidden');
        document.getElementById('callPeerLabel').textContent = `Đang trò chuyện với ${st.peerName}`;
        callOverlay.classList.remove('hidden');
      } else {
        if (audio) {
          audio.stopRingtone();
          if (audio.stopRingback) audio.stopRingback();
        }
        incomingCallModal.classList.add('hidden');
        callOverlay.classList.add('hidden');
        document.getElementById('callTimer').textContent = '00:00';
      }
    },
  });

  function normalizeServerUrl(raw) {
    let s = String(raw || '').trim().replace(/\/+$/, '');
    if (!s) return '';
    s = s.replace(/\/api\/health$/i, '').replace(/\/+$/, '');
    if (!/^https?:\/\//i.test(s)) {
      const isLocal = /^(localhost|127\.0\.0\.1|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/i.test(s);
      s = (isLocal ? 'http://' : 'https://') + s;
    }
    return s;
  }

  async function connectToServer() {
    const displayName = inputDisplayName.value.trim();
    const userId = inputUserId.value.trim().replace(/\s+/g, '_');
    const serverUrl = normalizeServerUrl(inputServerUrl.value);
    inputServerUrl.value = serverUrl;

    if (!displayName || !userId || !serverUrl) {
      loginError.textContent = 'Vui lòng nhập đầy đủ Tên hiển thị, Mã tài khoản và Địa chỉ máy chủ.';
      loginError.classList.remove('hidden');
      return;
    }

    loginError.classList.add('hidden');
    btnConnect.disabled = true;
    btnConnect.textContent = 'Đang khởi tạo khóa E2EE & kết nối...';

    try {
      const publicKeyJwk = await cryptoMgr.initIdentity(userId);
      const ctrl = new AbortController();
      const fetchTimer = setTimeout(() => ctrl.abort(), 8000);
      let healthRes;
      try {
        healthRes = await fetch(`${serverUrl}/api/health`, {
          cache: 'no-store',
          signal: ctrl.signal,
        });
      } finally {
        clearTimeout(fetchTimer);
      }
      if (!healthRes.ok) throw new Error(`Máy chủ phản hồi HTTP ${healthRes.status}`);
      const health = await healthRes.json();

      appState.displayName = displayName;
      appState.userId = userId;
      appState.serverUrl = serverUrl;
      appState.iceServers = health.iceServers || appState.iceServers;
      appState.chunkSizeMB = health.chunkSizeMB || 4;

      localStorage.setItem('omnichat_display_name', displayName);
      localStorage.setItem('omnichat_user_id', userId);
      localStorage.setItem('omnichat_server_url', serverUrl);
      localStorage.setItem('mvt_auto_login', '1');

      openWebSocket(publicKeyJwk);
    } catch (err) {
      const msg = err && err.name === 'AbortError'
        ? 'Quá thời gian chờ máy chủ (8 giây). Kiểm tra lại link hoặc mạng.'
        : (err && err.message ? err.message : String(err));
      loginError.textContent = 'Không kết nối được tới máy chủ: ' + msg;
      loginError.classList.remove('hidden');
      btnConnect.disabled = false;
      btnConnect.textContent = 'Vào MVT CHAT ngay';
    }
  }

  let reconnectTimer = null;
  let lastPongAt = Date.now();
  let pongWatchTimer = null;

  function ensureLiveConnection() {
    if (!appState.userId || appShell.classList.contains('hidden')) return;
    if (!appState.ws || appState.ws.readyState === WebSocket.CLOSED || appState.ws.readyState === WebSocket.CLOSING) {
      openWebSocket(cryptoMgr.publicKeyJwk);
      return;
    }
    if (appState.ws.readyState === WebSocket.OPEN) {
      const sentAt = Date.now();
      sendWs({ type: 'ping-check' });
      if (appState.activeRoom) {
        sendWs({ type: 'get-history', roomId: appState.activeRoom.roomId });
      }
      if (pongWatchTimer) clearTimeout(pongWatchTimer);
      pongWatchTimer = setTimeout(() => {
        if (lastPongAt < sentAt && appState.ws) {
          try { appState.ws.close(); } catch (_) {}
          openWebSocket(cryptoMgr.publicKeyJwk);
        }
      }, 2500);
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') ensureLiveConnection();
  });
  window.addEventListener('focus', ensureLiveConnection);
  window.addEventListener('online', ensureLiveConnection);
  setInterval(() => {
    if (document.visibilityState === 'visible') ensureLiveConnection();
  }, 12000);

  function openWebSocket(publicKeyJwk) {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (appState.ws && (appState.ws.readyState === WebSocket.OPEN || appState.ws.readyState === WebSocket.CONNECTING)) {
      try { appState.ws.close(); } catch (_) {}
    }
    const wsUrl = appState.serverUrl.replace(/^http/i, 'ws');
    const ws = new WebSocket(wsUrl);
    appState.ws = ws;

    let handshakeDone = false;
    const isLoggingIn = !loginModal.classList.contains('hidden');
    const wsHandshakeTimer = isLoggingIn
      ? setTimeout(() => {
          if (handshakeDone || appState.ws !== ws) return;
          try { ws.close(); } catch (_) {}
          handleLoginWsFailure('Quá thời gian chờ WebSocket (wss://).');
        }, 6500)
      : null;

    function handleLoginWsFailure(reason) {
      if (handshakeDone) return;
      handshakeDone = true;
      if (wsHandshakeTimer) clearTimeout(wsHandshakeTimer);
      const isRemote = !/^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(appState.serverUrl);
      if (
        isRemote &&
        window.location.protocol === 'file:' &&
        window.omniNative &&
        typeof window.omniNative.openRemoteInApp === 'function'
      ) {
        btnConnect.textContent = 'Đang chuyển sang chế độ kết nối trực tiếp...';
        const target = `${appState.serverUrl}/#mvt_name=${encodeURIComponent(appState.displayName)}&mvt_uid=${encodeURIComponent(appState.userId)}`;
        window.omniNative.openRemoteInApp(target).catch(() => {
          loginError.textContent = reason + ' Không mở được WebSocket.';
          loginError.classList.remove('hidden');
          btnConnect.disabled = false;
          btnConnect.textContent = 'Vào MVT CHAT ngay';
        });
        return;
      }
      loginError.textContent = reason + ' Vui lòng kiểm tra kết nối mạng hoặc link máy chủ.';
      loginError.classList.remove('hidden');
      btnConnect.disabled = false;
      btnConnect.textContent = 'Vào MVT CHAT ngay';
    }

    ws.onerror = () => {
      if (!loginModal.classList.contains('hidden')) {
        handleLoginWsFailure('Lỗi kết nối WebSocket.');
      }
    };

    ws.onopen = () => {
      wsStatusDot.className = 'status-dot online';
      sidebarServerLabel.textContent = 'Đã kết nối · E2EE Bật';
      const savedTopic = localStorage.getItem('mvt_ntfy_topic') || undefined;
      const savedAlways = localStorage.getItem('mvt_ntfy_always');
      sendWs({
        type: 'auth',
        userId: appState.userId,
        displayName: appState.displayName,
        publicKeyJwk,
        ntfyTopic: savedTopic,
        ntfyAlways: savedAlways === null ? undefined : savedAlways !== '0',
      });
    };

    ws.onmessage = async (event) => {
      const msg = JSON.parse(event.data);
      if (msg.type === 'init') {
        handshakeDone = true;
        if (wsHandshakeTimer) clearTimeout(wsHandshakeTimer);
        appState.users = msg.users || [];
        appState.rooms = msg.rooms || [];
        appState.iceServers = msg.iceServers || appState.iceServers;
        appState.chunkSizeMB = msg.chunkSizeMB || 4;
        if (msg.user && msg.user.ntfyTopic) {
          localStorage.setItem('mvt_ntfy_topic', msg.user.ntfyTopic);
          localStorage.setItem('mvt_ntfy_always', msg.user.ntfyAlways === false ? '0' : '1');
        }
        syncNtfyInputsFromStorage();
        for (const room of appState.rooms) await tryUnwrapRoomKey(room);

        myAvatar.textContent = initials(appState.displayName);
        sidebarMyName.textContent = appState.displayName;
        loginModal.classList.add('hidden');
        appShell.classList.remove('hidden');
        renderSidebar();
        if (!appState.activeRoom && appState.rooms.length > 0) {
          selectGroupRoom(appState.rooms[0], false);
        } else if (appState.activeRoom) {
          sendWs({ type: 'get-history', roomId: appState.activeRoom.roomId });
        }
        // Flush any messages queued while reconnecting
        while (pendingWsMessages.length > 0 && appState.ws && appState.ws.readyState === WebSocket.OPEN) {
          appState.ws.send(JSON.stringify(pendingWsMessages.shift()));
        }
        // Ask desktop OS notification permission once logged in & sync PWA Web Push
        try {
          if ('Notification' in window && Notification.permission === 'default' && window.omniNative) {
            Notification.requestPermission().catch(() => {});
          }
        } catch (_) {}
        syncExistingWebPush();
      } else if (msg.type === 'pong-check') {
        lastPongAt = Date.now();
      } else if (msg.type === 'users-update') {
        appState.users = msg.users || [];
        renderSidebar();
      } else if (msg.type === 'room-created') {
        if (!appState.rooms.some((r) => r.roomId === msg.room.roomId)) appState.rooms.push(msg.room);
        await tryUnwrapRoomKey(msg.room);
        renderSidebar();
        if (msg.room.createdBy === appState.userId) selectGroupRoom(msg.room);
      } else if (msg.type === 'history') {
        const decryptedList = [];
        for (const m of msg.messages || []) decryptedList.push(await decryptMessageRecord(m));
        appState.messagesByRoom.set(msg.roomId, decryptedList);
        if (appState.activeRoom && appState.activeRoom.roomId === msg.roomId) renderMessages();
      } else if (msg.type === 'chat-message') {
        const dec = await decryptMessageRecord(msg.message);
        appendRoomMessage(dec.roomId, dec);
        if (dec.senderId !== appState.userId) {
          if (window.MVTStudio && window.MVTStudio.audio) {
            window.MVTStudio.audio.playMessageTone();
          }
          if (document.hidden) {
            showOsNotification(`💬 ${dec.senderName || dec.senderId} · MVT CHAT`, dec.plainText || 'Bạn có tin nhắn / tệp mới');
          }
        }
      } else if (msg.type === 'message-deleted') {
        const list = appState.messagesByRoom.get(msg.roomId);
        if (Array.isArray(list)) {
          const next = list.filter((m) => m.id !== msg.messageId);
          appState.messagesByRoom.set(msg.roomId, next);
          if (appState.activeRoom && appState.activeRoom.roomId === msg.roomId) renderMessages();
        }
      } else if (msg.type === 'nudge-alert') {
        const v = msg.variant === 2 ? 2 : 1;
        triggerIncomingAlertBanner(msg.fromName || msg.fromUserId || 'Ai đó', v);
        if (document.hidden && msg.fromUserId !== appState.userId) {
          showOsNotification(
            v === 2
              ? `⚡ CẢNH BÁO 2 TỪ ${msg.fromName || msg.fromUserId}!`
              : `🚨 CẢNH BÁO TỪ ${msg.fromName || msg.fromUserId}!`,
            v === 2 ? 'Ra xã hội làm ăn bươn chải... Mở MVT CHAT ngay!' : 'Có tin nhắn quan trọng đang chờ bạn!'
          );
        }
      } else if (msg.type === 'ntfy-saved') {
        localStorage.setItem('mvt_ntfy_topic', msg.ntfyTopic || '');
        localStorage.setItem('mvt_ntfy_always', msg.ntfyAlways === false ? '0' : '1');
        showNtfyStatus(
          msg.ntfyTopic
            ? `✅ Đã lưu kênh ntfy: ${msg.ntfyTopic}. Hãy đảm bảo bạn đã Subscribe đúng tên kênh này trong app ntfy trên iPhone!`
            : 'ℹ️ Đã tắt thông báo đẩy ntfy cho tài khoản này.'
        );
      } else if (msg.type === 'ntfy-test-result') {
        showNtfyStatus(
          msg.ok
            ? '✅ Đã bắn thông báo thử thành công! Kiểm tra thông báo trên iPhone (app ntfy) ngay nhé.'
            : `❌ Chưa gửi được thông báo: ${msg.error || 'Kiểm tra mạng Internet hoặc tên kênh ntfy.'}`
        );
      } else if (msg.type === 'signal' && msg.channel === 'p2p-file') {
        const sender = findUser(msg.fromUserId);
        await transferMgr.handleP2PSignal(msg, sender ? sender.publicKeyJwk : null);
      } else if (msg.type === 'signal' && msg.channel === 'call') {
        await callMgr.handleIceCandidate(msg);
      } else if (msg.type === 'call-invite') {
        callMgr.handleIncomingInvite(msg);
      } else if (msg.type === 'call-accept') {
        await callMgr.handleCallAccept(msg);
      } else if (msg.type === 'call-reject') {
        alert('Người nhận đã từ chối cuộc gọi.');
        callMgr.endCall(false);
      } else if (msg.type === 'call-end') {
        callMgr.endCall(false);
      } else if (msg.type === 'force-deleted') {
        localStorage.setItem('mvt_auto_login', '0');
        alert('Tài khoản của bạn đã bị máy chủ gỡ bỏ.');
        if (appState.ws) appState.ws.close();
        appShell.classList.add('hidden');
        loginModal.classList.remove('hidden');
        btnConnect.disabled = false;
        btnConnect.textContent = 'Vào MVT CHAT ngay';
      } else if (msg.type === 'peer-offline') {
        if (msg.originalType === 'call-invite') {
          if (msg.pushSent) {
            const lbl = document.getElementById('callPeerLabel');
            if (lbl) lbl.textContent = '📲 Đã gửi thông báo đánh thức iPhone... Đang chờ mở máy!';
          } else {
            alert('Người nhận đang ngoại tuyến và chưa bật thông báo iOS.');
            callMgr.endCall(false);
          }
        } else {
          alert('Người nhận đang ngoại tuyến. Hãy dùng chế độ "Server (Resume)" để gửi file offline!');
        }
      }
    };

    ws.onclose = () => {
      if (appState.ws !== ws) return;
      if (!loginModal.classList.contains('hidden')) {
        handleLoginWsFailure('WebSocket bị đóng khi đang đăng nhập.');
        return;
      }
      wsStatusDot.className = 'status-dot offline';
      sidebarServerLabel.textContent = 'Mất kết nối · Đang tự động nối lại...';
      if (reconnectTimer) clearTimeout(reconnectTimer);
      reconnectTimer = setTimeout(() => {
        if (appState.userId && !appShell.classList.contains('hidden')) openWebSocket(cryptoMgr.publicKeyJwk);
      }, 2000);
    };
  }

  async function tryUnwrapRoomKey(room) {
    if (!room || room.roomId === 'room_general') return;
    const myWrapped = room.encryptedGroupKeys && room.encryptedGroupKeys[appState.userId];
    if (!myWrapped) return;
    const creator = room.createdBy === appState.userId ? { publicKeyJwk: cryptoMgr.publicKeyJwk } : findUser(room.createdBy);
    if (creator && creator.publicKeyJwk) {
      try {
        await cryptoMgr.unwrapGroupKeyFromPeer(room.roomId, myWrapped, room.createdBy, creator.publicKeyJwk);
      } catch (_) {}
    }
  }

  async function getKeyForRoom(roomId, targetUserId, senderId) {
    if (roomId === 'room_general') return cryptoMgr.getDefaultGeneralRoomKey();
    if (roomId.startsWith('dm_')) {
      const otherId = senderId === appState.userId ? targetUserId : senderId;
      const other = findUser(otherId);
      if (other && other.publicKeyJwk) return cryptoMgr.derivePeerKey(otherId, other.publicKeyJwk);
      return null;
    }
    if (cryptoMgr.groupKeys.has(roomId)) return cryptoMgr.groupKeys.get(roomId);
    const room = appState.rooms.find((r) => r.roomId === roomId);
    if (room) {
      await tryUnwrapRoomKey(room);
      return cryptoMgr.groupKeys.get(roomId) || null;
    }
    return null;
  }

  async function decryptMessageRecord(rec) {
    if (!rec.ciphertext || !rec.iv) return { ...rec, plainText: rec.plainText || '' };
    try {
      const key = await getKeyForRoom(rec.roomId, rec.targetUserId, rec.senderId);
      if (!key) return { ...rec, plainText: '🔒 [Chưa có khóa giải mã]' };
      return { ...rec, plainText: await cryptoMgr.decryptText(rec.ciphertext, rec.iv, key) };
    } catch (_) {
      return { ...rec, plainText: '🔒 [Tin nhắn mã hóa — không giải mã được bằng khóa hiện tại]' };
    }
  }

  function appendRoomMessage(roomId, msg) {
    if (!appState.messagesByRoom.has(roomId)) appState.messagesByRoom.set(roomId, []);
    const list = appState.messagesByRoom.get(roomId);
    if (!list.some((m) => m.id === msg.id)) list.push(msg);
    if (appState.activeRoom && appState.activeRoom.roomId === roomId) renderMessages();
  }

  function renderSidebar() {
    const q = searchInput.value.trim().toLowerCase();
    groupList.innerHTML = '';
    for (const room of appState.rooms) {
      if (q && !room.name.toLowerCase().includes(q)) continue;
      const item = document.createElement('div');
      item.className = 'conv-item' + (appState.activeRoom && appState.activeRoom.roomId === room.roomId ? ' active' : '');
      item.innerHTML = `
        <div class="avatar-circle">#</div>
        <div class="conv-meta">
          <div class="conv-name">${escapeHtml(room.name)}</div>
          <div class="conv-sub">${(room.members || []).length} thành viên · E2EE</div>
        </div>`;
      item.onclick = () => selectGroupRoom(room);
      groupList.appendChild(item);
    }

    const isHostPc = !!(
      window.omniNative &&
      window.omniNative.isElectron &&
      typeof window.omniNative.deleteUser === 'function' &&
      window.location.protocol === 'file:' &&
      /^https?:\/\/(localhost|127\.0\.0\.1)(:|\/|$)/i.test(appState.serverUrl || '')
    );

    userList.innerHTML = '';
    for (const u of appState.users) {
      if (u.userId === appState.userId) continue;
      if (q && !u.displayName.toLowerCase().includes(q) && !u.userId.toLowerCase().includes(q)) continue;
      const rId = dmRoomId(appState.userId, u.userId);
      const item = document.createElement('div');
      item.className = 'conv-item' + (appState.activeRoom && appState.activeRoom.roomId === rId ? ' active' : '');
      item.innerHTML = `
        <div class="avatar-circle">
          ${escapeHtml(initials(u.displayName))}
          <span class="presence-badge ${u.online ? 'online' : ''}"></span>
        </div>
        <div class="conv-meta">
          <div class="conv-name">${escapeHtml(u.displayName)} <span class="muted-id">@${escapeHtml(u.userId)}</span></div>
          <div class="conv-sub">${u.online ? 'Đang hoạt động · P2P & Call' : (u.hasPush ? '🔔 Chờ đánh thức qua Push' : 'Ngoại tuyến (Gửi qua Server)')}</div>
        </div>`;
      if (isHostPc) {
        const delBtn = document.createElement('button');
        delBtn.className = 'conv-del-btn';
        delBtn.title = `Xóa người dùng ${u.userId} khỏi máy chủ`;
        delBtn.textContent = '🗑️';
        delBtn.onclick = async (e) => {
          e.stopPropagation();
          if (!confirm(`Xóa tài khoản "${u.displayName}" (@${u.userId}) khỏi máy chủ PC?`)) return;
          const res = await window.omniNative.deleteUser(u.userId);
          if (res && res.ok) {
            if (appState.activeRoom && appState.activeRoom.peerUserId === u.userId && appState.rooms.length > 0) {
              selectGroupRoom(appState.rooms[0], false);
            }
          } else {
            alert('Không xóa được: ' + ((res && res.error) || 'Lỗi không xác định'));
          }
        };
        item.appendChild(delBtn);
      }
      item.onclick = () => selectDmUser(u);
      userList.appendChild(item);
    }
  }

  function selectGroupRoom(room, openMobile = true) {
    appState.activeRoom = { type: 'group', roomId: room.roomId, name: room.name };
    activeAvatar.textContent = '#';
    activeRoomTitle.textContent = room.name;
    activeRoomSub.textContent = `Nhóm chat E2EE · ${(room.members || []).length} thành viên`;
    btnVoiceCall.disabled = false;
    btnVideoCall.disabled = false;
    if (openMobile) appShell.classList.add('mobile-chat-open');
    renderSidebar();
    sendWs({ type: 'get-history', roomId: room.roomId });
    renderMessages();
  }

  function selectDmUser(user, openMobile = true) {
    const rId = dmRoomId(appState.userId, user.userId);
    appState.activeRoom = { type: 'dm', roomId: rId, name: user.displayName, peerUserId: user.userId };
    activeAvatar.textContent = initials(user.displayName);
    activeRoomTitle.textContent = user.displayName;
    activeRoomSub.textContent = user.online
      ? 'Đang trực tuyến · Hỗ trợ gọi Video & truyền file P2P trực tiếp'
      : 'Ngoại tuyến · Gửi file qua máy chủ riêng để nhận khi online';
    btnVoiceCall.disabled = false;
    btnVideoCall.disabled = false;
    if (openMobile) appShell.classList.add('mobile-chat-open');
    renderSidebar();
    sendWs({ type: 'get-history', roomId: rId });
    renderMessages();
  }

  function renderMessages() {
    if (!appState.activeRoom) return;
    const list = appState.messagesByRoom.get(appState.activeRoom.roomId) || [];
    messageList.innerHTML = '';

    if (list.length === 0) {
      messageList.innerHTML = `
        <div class="empty-state">
          <h3>Bắt đầu trò chuyện được mã hóa đầu cuối</h3>
          <p>Kéo thả video hoặc tệp siêu nặng vào đây để gửi không giới hạn dung lượng.</p>
        </div>`;
      return;
    }

    for (const m of list) {
      const isMe = m.senderId === appState.userId;
      const row = document.createElement('div');
      row.className = 'msg-row ' + (isMe ? 'me' : 'other');
      if (!isMe) {
        const senderEl = document.createElement('div');
        senderEl.className = 'msg-sender';
        senderEl.textContent = m.senderName || m.senderId;
        row.appendChild(senderEl);
      }

      const bubble = document.createElement('div');
      bubble.className = 'msg-bubble';
      if ((m.kind === 'server-file' || m.kind === 'p2p-file') && m.attachment) {
        bubble.appendChild(buildFileCard(m.attachment, m));
      } else {
        bubble.textContent = m.plainText || '';
      }
      row.appendChild(bubble);

      const metaRow = document.createElement('div');
      metaRow.className = 'msg-meta-row';
      const timeEl = document.createElement('div');
      timeEl.className = 'msg-time';
      const d = new Date(m.timestamp || Date.now());
      timeEl.textContent = `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')} · ${m.e2ee ? 'E2EE' : ''}`;
      metaRow.appendChild(timeEl);

      if (m.id) {
        const delBtn = document.createElement('button');
        delBtn.className = 'msg-del-btn';
        delBtn.title = 'Xóa tin nhắn / tệp này';
        delBtn.textContent = '🗑️ Xóa';
        delBtn.onclick = () => requestDeleteMessage(m);
        metaRow.appendChild(delBtn);
      }

      row.appendChild(metaRow);
      messageList.appendChild(row);
    }
    messageList.scrollTop = messageList.scrollHeight;
  }

  function requestDeleteMessage(msgObj) {
    if (!appState.activeRoom || !msgObj) return;
    const isFile = !!(msgObj.attachment && msgObj.attachment.fileName);
    const label = isFile ? `tệp "${msgObj.attachment.fileName}"` : 'tin nhắn này';
    if (!confirm(`Bạn muốn xóa ${label} cho mọi người?`)) return;

    const roomId = appState.activeRoom.roomId;
    if (msgObj.id && !String(msgObj.id).startsWith('p2p_')) {
      sendWs({ type: 'delete-message', roomId, messageId: msgObj.id });
    }
    // Optimistically remove local copy (also removes P2P-only cards)
    const list = appState.messagesByRoom.get(roomId);
    if (Array.isArray(list)) {
      appState.messagesByRoom.set(roomId, list.filter((x) => x.id !== msgObj.id));
      renderMessages();
    }
  }

  function buildFileCard(att, msgObj) {
    const card = document.createElement('div');
    card.className = 'file-card';
    const isVideo = (att.mimeType || '').startsWith('video/');
    const isImage = (att.mimeType || '').startsWith('image/');
    const fullUrl = att.downloadUrl ? `${appState.serverUrl}${att.downloadUrl}` : att.blobUrl;

    const header = document.createElement('div');
    header.className = 'file-card-header';
    header.innerHTML = `
      <div class="file-icon">${isVideo ? '🎬' : isImage ? '🖼️' : '📦'}</div>
      <div>
        <div class="file-name">${escapeHtml(att.fileName)}</div>
        <div class="file-size">${window.OmniTransfer.formatBytes(att.fileSize || 0)} · ${att.isP2P ? 'P2P trực tiếp' : 'Server riêng'}</div>
      </div>`;
    card.appendChild(header);

    if (isVideo && fullUrl) {
      const video = document.createElement('video');
      video.className = 'inline-video';
      video.controls = true;
      video.playsInline = true;
      video.setAttribute('playsinline', '');
      video.setAttribute('webkit-playsinline', '');
      video.preload = 'metadata';
      video.src = fullUrl;
      card.appendChild(video);
    } else if (isImage && fullUrl) {
      const img = document.createElement('img');
      img.src = fullUrl;
      img.style.maxWidth = '100%';
      img.style.borderRadius = '10px';
      card.appendChild(img);
    }

    const actions = document.createElement('div');
    actions.className = 'file-actions';
    if (att.savedPath && window.omniNative) {
      const btnOpen = document.createElement('button');
      btnOpen.className = 'btn-ghost-sm';
      btnOpen.textContent = 'Mở tệp';
      btnOpen.onclick = () => window.omniNative.openPath(att.savedPath);
      const btnFolder = document.createElement('button');
      btnFolder.className = 'btn-ghost-sm';
      btnFolder.textContent = 'Mở thư mục';
      btnFolder.onclick = () => window.omniNative.showInFolder(att.savedPath);
      actions.appendChild(btnOpen);
      actions.appendChild(btnFolder);
    } else if (att.downloadUrl) {
      const btnDl = document.createElement('button');
      btnDl.className = 'btn-ghost-sm';
      btnDl.textContent = 'Tải về (Hỗ trợ Resume)';
      btnDl.onclick = async () => {
        const saved = await transferMgr.downloadFromServer(att);
        if (saved && window.omniNative) {
          att.savedPath = saved;
          renderMessages();
        }
      };
      actions.appendChild(btnDl);
    } else if (att.blobUrl) {
      const a = document.createElement('a');
      a.href = att.blobUrl;
      a.download = att.fileName;
      a.className = 'btn-ghost-sm';
      a.style.textDecoration = 'none';
      a.textContent = 'Lưu tệp';
      actions.appendChild(a);
    }
    if (msgObj && msgObj.id) {
      const btnDelFile = document.createElement('button');
      btnDelFile.className = 'btn-danger-sm';
      btnDelFile.textContent = '🗑️ Xóa tệp';
      btnDelFile.onclick = () => requestDeleteMessage(msgObj);
      actions.appendChild(btnDelFile);
    }
    card.appendChild(actions);
    return card;
  }

  function renderTransferTray() {
    const items = Array.from(appState.transfers.values()).filter((t) => !t.dismissed);
    if (items.length === 0) {
      transferTray.classList.add('hidden');
      return;
    }
    transferTray.classList.remove('hidden');
    transferTray.innerHTML = '';

    for (const t of items) {
      const pct = t.fileSize > 0 ? Math.min(100, Math.round((t.transferred / t.fileSize) * 100)) : 100;
      const div = document.createElement('div');
      div.className = 'transfer-item';
      div.innerHTML = `
        <div class="transfer-row-top">
          <span><strong>${t.mode === 'p2p' ? 'P2P' : 'Server'}</strong> · ${escapeHtml(t.fileName)} (${window.OmniTransfer.formatBytes(t.transferred)} / ${window.OmniTransfer.formatBytes(t.fileSize)})</span>
          <span>${pct}% · ${window.OmniTransfer.formatBytes(t.speedBps || 0)}/s · ${escapeHtml(t.status)}</span>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${pct}%"></div></div>`;
      const ctrlRow = document.createElement('div');
      ctrlRow.style.marginTop = '6px';
      ctrlRow.style.display = 'flex';
      ctrlRow.style.gap = '6px';

      if (!t.done) {
        const btnToggle = document.createElement('button');
        btnToggle.className = 'btn-ghost-xs';
        btnToggle.textContent = t.paused ? 'Tiếp tục' : 'Tạm dừng';
        btnToggle.onclick = () => (t.paused ? transferMgr.resumeTransfer(t.id) : transferMgr.pauseTransfer(t.id));
        ctrlRow.appendChild(btnToggle);
      } else {
        if (t.savedPath && window.omniNative) {
          const btnShow = document.createElement('button');
          btnShow.className = 'btn-ghost-xs';
          btnShow.textContent = 'Mở thư mục';
          btnShow.onclick = () => window.omniNative.showInFolder(t.savedPath);
          ctrlRow.appendChild(btnShow);
        }
        const btnClose = document.createElement('button');
        btnClose.className = 'btn-ghost-xs';
        btnClose.textContent = 'Ẩn';
        btnClose.onclick = () => { t.dismissed = true; renderTransferTray(); };
        ctrlRow.appendChild(btnClose);
      }
      div.appendChild(ctrlRow);
      transferTray.appendChild(div);
    }
  }

  async function handleSendText() {
    if (!appState.activeRoom) return;
    const text = messageInput.value.trim();
    if (!text) return;
    messageInput.value = '';

    const key = await getKeyForRoom(appState.activeRoom.roomId, appState.activeRoom.peerUserId, appState.userId);
    if (!key) return alert('Chưa có khóa mã hóa cho cuộc trò chuyện này.');
    const { ciphertext, iv } = await cryptoMgr.encryptText(text, key);
    sendWs({
      type: 'chat-message',
      roomId: appState.activeRoom.roomId,
      targetUserId: appState.activeRoom.peerUserId || null,
      ciphertext,
      iv,
      e2ee: true,
      kind: 'text',
    });
  }

  async function handleSendFiles(fileDescriptors) {
    if (!appState.activeRoom || !fileDescriptors || fileDescriptors.length === 0) return;
    const mode = document.querySelector('input[name="transferMode"]:checked').value;

    for (const file of fileDescriptors) {
      if (mode === 'p2p') {
        if (appState.activeRoom.type !== 'dm') return alert('Chế độ P2P trực tiếp dùng cho chat 1-1.');
        const peer = findUser(appState.activeRoom.peerUserId);
        if (!peer || !peer.online) return alert('Người nhận đang ngoại tuyến — hãy dùng chế độ "Server riêng"!');
        await transferMgr.sendFileP2P({
          fileDescriptor: file,
          targetUserId: peer.userId,
          peerPublicKeyJwk: peer.publicKeyJwk,
        });
        appendRoomMessage(appState.activeRoom.roomId, {
          id: 'p2p_tx_' + Date.now(),
          roomId: appState.activeRoom.roomId,
          senderId: appState.userId,
          senderName: appState.displayName,
          kind: 'p2p-file',
          attachment: { fileName: file.name, fileSize: file.size, mimeType: file.mimeType || file.type, isP2P: true },
          timestamp: Date.now(),
          e2ee: true,
        });
      } else {
        try {
          const record = await transferMgr.uploadToServer({
            fileDescriptor: file,
            roomId: appState.activeRoom.roomId,
            senderId: appState.userId,
            chunkSizeMB: appState.chunkSizeMB,
          });
          const key = await getKeyForRoom(appState.activeRoom.roomId, appState.activeRoom.peerUserId, appState.userId);
          const { ciphertext, iv } = key
            ? await cryptoMgr.encryptText(`[Tệp đính kèm] ${record.fileName}`, key)
            : { ciphertext: null, iv: null };

          sendWs({
            type: 'chat-message',
            roomId: appState.activeRoom.roomId,
            targetUserId: appState.activeRoom.peerUserId || null,
            ciphertext,
            iv,
            e2ee: !!key,
            kind: 'server-file',
            attachment: {
              fileId: record.fileId,
              fileName: record.fileName,
              fileSize: record.fileSize,
              mimeType: record.mimeType,
              downloadUrl: record.downloadUrl,
              isP2P: false,
            },
          });
        } catch (err) {
          alert('Lỗi gửi tệp: ' + err.message);
        }
      }
    }
  }

  // ============================================================
  // Auto-Setup & Internet Sharing Control Center
  // ============================================================
  function showTunnelMsg(text) {
    tunnelStatusMsg.textContent = text;
    tunnelStatusMsg.classList.remove('hidden');
  }

  async function refreshEnvironmentCards() {
    if (!window.omniNative || !window.omniNative.checkEnvironment) return;
    badgeTailscale.className = 'badge-wait';
    badgeTailscale.textContent = 'Đang kiểm tra...';
    badgeCloudflare.className = 'badge-wait';
    badgeCloudflare.textContent = 'Đang kiểm tra...';

    const env = await window.omniNative.checkEnvironment();
    if (env.tailscaleInstalled) {
      badgeTailscale.className = 'badge-ok';
      badgeTailscale.textContent = 'Đã cài đặt';
      descTailscale.textContent = `Sẵn sàng (${env.tailscaleVersion || 'Tailscale'})`;
      btnInstallTailscale.classList.add('hidden');
    } else {
      badgeTailscale.className = 'badge-miss';
      badgeTailscale.textContent = 'Chưa cài';
      btnInstallTailscale.classList.remove('hidden');
    }

    if (env.cloudflaredInstalled) {
      badgeCloudflare.className = 'badge-ok';
      badgeCloudflare.textContent = 'Đã cài đặt';
      descCloudflare.textContent = 'Sẵn sàng mở link tức thì';
      btnInstallCloudflare.classList.add('hidden');
    } else {
      badgeCloudflare.className = 'badge-miss';
      badgeCloudflare.textContent = 'Chưa cài';
      btnInstallCloudflare.classList.remove('hidden');
    }
  }

  async function autoInstallTool(toolName, btnEl) {
    if (!window.omniNative) return;
    btnEl.disabled = true;
    btnEl.textContent = 'Đang tải & cài đặt...';
    installLogBox.textContent = '';
    installLogBox.classList.remove('hidden');

    const res = await window.omniNative.installTool(toolName);
    showTunnelMsg(res.message);
    btnEl.disabled = false;
    btnEl.textContent = toolName === 'tailscale' ? 'Tự động tải & cài Tailscale' : 'Tự động tải & cài Cloudflare';
    await refreshEnvironmentCards();
  }

  async function openShareHub() {
    shareHubModal.classList.remove('hidden');
    tunnelStatusMsg.classList.add('hidden');

    if (window.omniNative && window.omniNative.getHostInfo) {
      const info = await window.omniNative.getHostInfo();
      sharePublicUrl.value = info.publicUrl || '';
      shareStorageDir.value = info.storageDir || '';
      renderLanUrls(info.lanUrls || []);
      refreshEnvironmentCards();
    } else {
      sharePublicUrl.value = window.location.origin;
      shareStorageDir.value = 'Đang chạy trên trình duyệt (máy khách)';
      document.getElementById('tunnelButtonsRow').classList.add('hidden');
      document.getElementById('envCardsContainer').classList.add('hidden');
      try {
        const info = await (await fetch(`${appState.serverUrl}/api/network-info`)).json();
        if (info.publicUrl) sharePublicUrl.value = info.publicUrl;
        renderLanUrls(info.lanUrls || []);
      } catch (_) {}
    }
  }

  function renderLanUrls(urls) {
    shareLanList.innerHTML = '';
    if (!urls.length) {
      shareLanList.innerHTML = '<div class="muted-sm">Chưa phát hiện IP mạng LAN.</div>';
      return;
    }
    for (const u of urls) {
      const row = document.createElement('div');
      row.style.display = 'flex';
      row.style.justifyContent = 'space-between';
      row.style.alignItems = 'center';
      row.style.fontSize = '12px';
      row.innerHTML = `<code>${escapeHtml(u)}</code>`;
      const btn = document.createElement('button');
      btn.className = 'btn-ghost-xs';
      btn.textContent = 'Copy';
      btn.onclick = () => { navigator.clipboard.writeText(u); btn.textContent = 'Đã copy'; };
      row.appendChild(btn);
      shareLanList.appendChild(row);
    }
  }

  document.getElementById('navShareHub').addEventListener('click', openShareHub);
  document.getElementById('btnOpenShareTop').addEventListener('click', openShareHub);
  document.getElementById('btnCloseShareHub').addEventListener('click', () => shareHubModal.classList.add('hidden'));
  document.getElementById('btnRefreshEnv').addEventListener('click', refreshEnvironmentCards);

  btnInstallTailscale.addEventListener('click', () => autoInstallTool('tailscale', btnInstallTailscale));
  btnInstallCloudflare.addEventListener('click', () => autoInstallTool('cloudflared', btnInstallCloudflare));

  document.getElementById('btnCopyPublicUrl').addEventListener('click', () => {
    if (!sharePublicUrl.value) return;
    navigator.clipboard.writeText(sharePublicUrl.value);
    const btn = document.getElementById('btnCopyPublicUrl');
    btn.textContent = 'Đã copy!';
    setTimeout(() => (btn.textContent = 'Copy Link'), 1500);
  });

  document.getElementById('btnStartTailscale').addEventListener('click', async () => {
    if (!window.omniNative) return;
    showTunnelMsg('Đang bật Tailscale Funnel (link HTTPS cố định 0 đồng)...');
    const res = await window.omniNative.startTailscaleFunnel();
    if (res.ok) {
      sharePublicUrl.value = res.publicUrl;
      showTunnelMsg(`Đã bật link cố định: ${res.publicUrl}`);
    } else {
      showTunnelMsg(res.message || 'Không bật được Tailscale Funnel.');
    }
  });

  document.getElementById('btnStartCloudflare').addEventListener('click', async () => {
    if (!window.omniNative) return;
    showTunnelMsg('Đang tạo đường dẫn Cloudflare Tunnel miễn phí...');
    const res = await window.omniNative.startCloudflareTunnel();
    if (res.ok) {
      sharePublicUrl.value = res.publicUrl;
      showTunnelMsg(`Đã mở link nhanh: ${res.publicUrl}`);
    } else {
      showTunnelMsg(res.message || 'Không bật được Cloudflare Tunnel.');
    }
  });

  document.getElementById('btnStopTunnel').addEventListener('click', async () => {
    if (!window.omniNative) return;
    await window.omniNative.stopTunnel();
    sharePublicUrl.value = '';
    showTunnelMsg('Đã tắt đường link công khai.');
  });

  document.getElementById('btnPickStorageDir').addEventListener('click', async () => {
    if (!window.omniNative) return;
    const res = await window.omniNative.pickStorageDir();
    if (res && res.storageDir) {
      shareStorageDir.value = res.storageDir;
      showTunnelMsg('Đã đổi thư mục lưu trữ! Hãy tắt mở lại ứng dụng để áp dụng ổ đĩa mới.');
    }
  });

  // Theme Toggle
  document.getElementById('navTheme').addEventListener('click', () => {
    const cur = document.documentElement.getAttribute('data-theme') || 'dark';
    const next = cur === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', next);
    localStorage.setItem('omnichat_theme', next);
  });

  // Group Modal
  function openGroupModal() {
    inputGroupName.value = '';
    groupMemberCheckboxes.innerHTML = '';
    for (const u of appState.users) {
      if (u.userId === appState.userId) continue;
      const lbl = document.createElement('label');
      lbl.style.display = 'flex';
      lbl.style.alignItems = 'center';
      lbl.style.gap = '8px';
      lbl.style.fontSize = '13px';
      lbl.innerHTML = `<input type="checkbox" value="${escapeHtml(u.userId)}" checked /> <span>${escapeHtml(u.displayName)} (${escapeHtml(u.userId)})</span>`;
      groupMemberCheckboxes.appendChild(lbl);
    }
    groupModal.classList.remove('hidden');
  }

  async function confirmCreateGroup() {
    const name = inputGroupName.value.trim();
    if (!name) return alert('Nhập tên nhóm!');
    const selectedIds = Array.from(groupMemberCheckboxes.querySelectorAll('input:checked')).map((el) => el.value);
    const members = Array.from(new Set([appState.userId, ...selectedIds]));

    const groupKey = await cryptoMgr.generateGroupKey(null);
    const encryptedGroupKeys = {};
    for (const memberId of members) {
      const u = memberId === appState.userId ? { publicKeyJwk: cryptoMgr.publicKeyJwk } : findUser(memberId);
      if (u && u.publicKeyJwk) {
        encryptedGroupKeys[memberId] = await cryptoMgr.wrapGroupKeyForPeer(groupKey, memberId, u.publicKeyJwk);
      }
    }
    sendWs({ type: 'create-group', name, members, encryptedGroupKeys });
    groupModal.classList.add('hidden');
  }

  btnConnect.addEventListener('click', connectToServer);
  btnSend.addEventListener('click', handleSendText);
  messageInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendText();
    }
  });
  searchInput.addEventListener('input', renderSidebar);

  btnAttachFile.addEventListener('click', async () => {
    if (window.omniNative && window.omniNative.isElectron) {
      const files = await window.omniNative.pickFiles();
      if (files && files.length > 0) handleSendFiles(files);
    } else {
      hiddenFileInput.click();
    }
  });

  hiddenFileInput.addEventListener('change', () => {
    if (hiddenFileInput.files && hiddenFileInput.files.length > 0) {
      handleSendFiles(Array.from(hiddenFileInput.files));
      hiddenFileInput.value = '';
    }
  });

  window.addEventListener('dragover', (e) => {
    e.preventDefault();
    if (!appShell.classList.contains('hidden')) dropOverlay.classList.remove('hidden');
  });
  dropOverlay.addEventListener('dragleave', () => dropOverlay.classList.add('hidden'));
  dropOverlay.addEventListener('drop', (e) => {
    e.preventDefault();
    dropOverlay.classList.add('hidden');
    if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length > 0) {
      const files = Array.from(e.dataTransfer.files).map((f) =>
        f.path ? { path: f.path, name: f.name, size: f.size, mimeType: f.type, lastModified: f.lastModified } : f
      );
      handleSendFiles(files);
    }
  });

  document.getElementById('btnCreateGroup').addEventListener('click', openGroupModal);
  document.getElementById('navNewGroup').addEventListener('click', openGroupModal);
  document.getElementById('btnCancelGroup').addEventListener('click', () => groupModal.classList.add('hidden'));
  document.getElementById('btnConfirmGroup').addEventListener('click', confirmCreateGroup);

  function triggerCall(withVideo) {
    if (appState.activeRoom && appState.activeRoom.peerUserId) {
      callMgr.startCall(appState.activeRoom.peerUserId, appState.activeRoom.name, withVideo);
      return;
    }
    const onlineOthers = appState.users.filter((u) => u.userId !== appState.userId && u.online);
    if (onlineOthers.length === 1) {
      const peer = onlineOthers[0];
      selectDmUser(peer);
      callMgr.startCall(peer.userId, peer.displayName, withVideo);
    } else if (onlineOthers.length > 1) {
      appShell.classList.remove('mobile-chat-open');
      alert('Gọi thoại/Video là cuộc gọi 1-1. Vui lòng chọn trực tiếp người cần gọi ở mục NGƯỜI DÙNG (CHAT 1-1 & P2P).');
    } else {
      alert('Hiện chưa có người dùng nào khác đang trực tuyến để gọi.');
    }
  }

  btnVoiceCall.addEventListener('click', () => triggerCall(false));
  btnVideoCall.addEventListener('click', () => triggerCall(true));

  const btnMobileBack = document.getElementById('btnMobileBack');
  if (btnMobileBack) {
    btnMobileBack.addEventListener('click', () => {
      appShell.classList.remove('mobile-chat-open');
    });
  }
  document.getElementById('btnAcceptCall').addEventListener('click', () => {
    if (isPreviewingIncoming) {
      isPreviewingIncoming = false;
      if (window.MVTStudio && window.MVTStudio.audio) window.MVTStudio.audio.stopRingtone();
      incomingCallModal.classList.add('hidden');
      return;
    }
    callMgr.acceptIncomingCall();
  });
  document.getElementById('btnRejectCall').addEventListener('click', () => {
    if (isPreviewingIncoming) {
      isPreviewingIncoming = false;
      if (window.MVTStudio && window.MVTStudio.audio) window.MVTStudio.audio.stopRingtone();
      incomingCallModal.classList.add('hidden');
      return;
    }
    callMgr.rejectIncomingCall();
  });
  document.getElementById('btnEndCall').addEventListener('click', () => callMgr.endCall(true));
  document.getElementById('btnToggleMic').addEventListener('click', (e) => {
    e.currentTarget.classList.toggle('off', !callMgr.toggleMic());
  });
  document.getElementById('btnToggleCam').addEventListener('click', (e) => {
    e.currentTarget.classList.toggle('off', !callMgr.toggleCam());
  });
  document.getElementById('btnShareScreen').addEventListener('click', () => callMgr.shareScreen());

  // =========================================================================
  // Alert / Nudge Button (#5 Sound) + Dynamic Island Toast + Screen Shake
  // =========================================================================
  let alertToastTimer = null;
  let alert2RestoreTimer = null;
  function restoreFromAlert2Wallpaper() {
    if (alert2RestoreTimer) {
      clearTimeout(alert2RestoreTimer);
      alert2RestoreTimer = null;
    }
    const chatPane = document.querySelector('.chat-pane');
    if (chatPane && chatPane.getAttribute('data-wallpaper') === 'alert2_temp' && window.MVTStudio && window.MVTStudio.appearance) {
      window.MVTStudio.appearance.applyWallpaper(window.MVTStudio.appearance.getWallpaperId());
    }
  }

  function triggerIncomingAlertBanner(fromName, variant = 1) {
    if (variant === 2) {
      const chatPane = document.querySelector('.chat-pane');
      if (chatPane) {
        chatPane.setAttribute('data-wallpaper', 'alert2_temp');
        chatPane.style.removeProperty('--custom-chat-bg');
      }
      if (alert2RestoreTimer) clearTimeout(alert2RestoreTimer);
      // Fallback safety timer (~25.5s) in case audio is muted/blocked on device
      alert2RestoreTimer = setTimeout(restoreFromAlert2Wallpaper, 25500);
    }

    if (window.MVTStudio && window.MVTStudio.audio) {
      window.MVTStudio.audio.playAlertTone(variant, variant === 2 ? restoreFromAlert2Wallpaper : null);
    }
    const banner = document.getElementById('alertToastBanner');
    const titleEl = document.getElementById('alertToastTitle');
    const subEl = document.getElementById('alertToastSub');
    if (titleEl) {
      titleEl.textContent = variant === 2
        ? `⚡ Cảnh báo 2 từ ${fromName}!`
        : `🚨 Cảnh báo từ ${fromName}!`;
    }
    if (subEl) {
      subEl.textContent = variant === 2
        ? 'Chỉ có làm, chịu khó, cần cù thì bù siêng năng!'
        : 'Có tin nhắn quan trọng đang chờ bạn!';
    }
    if (banner) {
      banner.classList.remove('hidden');
      if (alertToastTimer) clearTimeout(alertToastTimer);
      alertToastTimer = setTimeout(() => banner.classList.add('hidden'), 5000);
    }
    document.body.classList.remove('mvt-shake');
    void document.body.offsetWidth;
    document.body.classList.add('mvt-shake');
    setTimeout(() => document.body.classList.remove('mvt-shake'), 1100);
  }

  const btnAlertNudge = document.getElementById('btnAlertNudge');
  if (btnAlertNudge) {
    btnAlertNudge.addEventListener('click', () => {
      if (!appState.activeRoom) return;
      sendWs({
        type: 'nudge-alert',
        variant: 1,
        roomId: appState.activeRoom.roomId,
        targetUserId: appState.activeRoom.peerUserId || null,
      });
    });
  }

  const btnAlertNudge2 = document.getElementById('btnAlertNudge2');
  if (btnAlertNudge2) {
    btnAlertNudge2.addEventListener('click', () => {
      if (!appState.activeRoom) return;
      sendWs({
        type: 'nudge-alert',
        variant: 2,
        roomId: appState.activeRoom.roomId,
        targetUserId: appState.activeRoom.peerUserId || null,
      });
    });
  }

  // =========================================================================
  // Emoji Picker (Smile Icon)
  // =========================================================================
  const btnEmoji = document.getElementById('btnEmoji');
  const emojiPicker = document.getElementById('emojiPicker');
  const emojiTabs = document.getElementById('emojiTabs');
  const emojiGrid = document.getElementById('emojiGrid');
  let activeEmojiCat = 0;

  function renderEmojiPicker() {
    if (!window.MVTStudio || !emojiTabs || !emojiGrid) return;
    const cats = window.MVTStudio.EMOJI_CATEGORIES;
    emojiTabs.innerHTML = '';
    cats.forEach((cat, i) => {
      const b = document.createElement('button');
      b.className = 'emoji-tab-btn' + (i === activeEmojiCat ? ' active' : '');
      b.textContent = cat.label;
      b.title = cat.title;
      b.onclick = (e) => {
        e.stopPropagation();
        activeEmojiCat = i;
        renderEmojiPicker();
      };
      emojiTabs.appendChild(b);
    });
    emojiGrid.innerHTML = '';
    (cats[activeEmojiCat].items || []).forEach((em) => {
      const btn = document.createElement('button');
      btn.className = 'emoji-item';
      btn.textContent = em;
      btn.onclick = (e) => {
        e.stopPropagation();
        const start = messageInput.selectionStart ?? messageInput.value.length;
        const end = messageInput.selectionEnd ?? messageInput.value.length;
        messageInput.value = messageInput.value.slice(0, start) + em + messageInput.value.slice(end);
        messageInput.focus();
        const pos = start + em.length;
        try { messageInput.setSelectionRange(pos, pos); } catch (_) {}
      };
      emojiGrid.appendChild(btn);
    });
  }

  if (btnEmoji && emojiPicker) {
    renderEmojiPicker();
    btnEmoji.addEventListener('click', (e) => {
      e.stopPropagation();
      emojiPicker.classList.toggle('hidden');
    });
    document.addEventListener('click', (e) => {
      if (!emojiPicker.classList.contains('hidden') && !emojiPicker.contains(e.target) && e.target !== btnEmoji) {
        emojiPicker.classList.add('hidden');
      }
    });
  }

  // =========================================================================
  // MVT Studio Modal (Ringtones, Message Tones, Telegram Wallpapers & Fonts)
  // =========================================================================
  const studioModal = document.getElementById('studioModal');
  const ringtoneList = document.getElementById('ringtoneList');
  const msgToneList = document.getElementById('msgToneList');
  const wallpaperGrid = document.getElementById('wallpaperGrid');
  const fontList = document.getElementById('fontList');

  function renderStudioModal() {
    if (!window.MVTStudio) return;
    const { RINGTONES, MESSAGE_TONES, WALLPAPERS, FONTS, audio, appearance } = window.MVTStudio;

    // 1. Ringtones grouped
    if (ringtoneList) {
      ringtoneList.innerHTML = '';
      const currentRing = audio.getSelectedRingtoneId();
      let lastGroup = '';
      RINGTONES.forEach((r) => {
        if (r.group !== lastGroup) {
          lastGroup = r.group;
          const div = document.createElement('div');
          div.className = 'group-divider';
          div.textContent = r.group;
          ringtoneList.appendChild(div);
        }
        const row = document.createElement('div');
        row.className = 'sound-row' + (r.id === currentRing ? ' active' : '');
        row.innerHTML = `
          <div class="sound-row-left">
            <span class="sound-check">${r.id === currentRing ? '✓' : ''}</span>
            <span class="sound-name">${escapeHtml(r.name)}</span>
          </div>
          <button class="btn-play-tone">▶ Nghe</button>`;
        row.onclick = () => {
          audio.setSelectedRingtoneId(r.id);
          renderStudioModal();
        };
        row.querySelector('.btn-play-tone').onclick = (e) => {
          e.stopPropagation();
          audio.setSelectedRingtoneId(r.id);
          audio.previewSound(r.src);
          renderStudioModal();
        };
        ringtoneList.appendChild(row);
      });
    }

    // 2. Message Tones
    if (msgToneList) {
      msgToneList.innerHTML = '';
      const currentMsg = audio.getSelectedMsgToneId();
      MESSAGE_TONES.forEach((m) => {
        const row = document.createElement('div');
        row.className = 'sound-row' + (m.id === currentMsg ? ' active' : '');
        row.innerHTML = `
          <div class="sound-row-left">
            <span class="sound-check">${m.id === currentMsg ? '✓' : ''}</span>
            <span class="sound-name">${escapeHtml(m.name)}</span>
          </div>
          <button class="btn-play-tone">▶ Nghe</button>`;
        row.onclick = () => {
          audio.setSelectedMsgToneId(m.id);
          renderStudioModal();
        };
        row.querySelector('.btn-play-tone').onclick = (e) => {
          e.stopPropagation();
          audio.setSelectedMsgToneId(m.id);
          audio.previewSound(m.src);
          renderStudioModal();
        };
        msgToneList.appendChild(row);
      });
    }

    // 3. Telegram Wallpapers
    if (wallpaperGrid) {
      wallpaperGrid.innerHTML = '';
      const curWp = appearance.getWallpaperId();
      WALLPAPERS.forEach((wp) => {
        const card = document.createElement('div');
        card.className = 'wp-card' + (curWp === wp.id ? ' active' : '');
        card.style.background = wp.preview;
        card.innerHTML = `<span class="wp-label">${escapeHtml(wp.name)}</span>`;
        card.onclick = () => {
          appearance.applyWallpaper(wp.id);
          renderStudioModal();
        };
        wallpaperGrid.appendChild(card);
      });
      const customImg = appearance.getCustomWallpaper();
      if (customImg) {
        const card = document.createElement('div');
        card.className = 'wp-card' + (curWp === 'custom' ? ' active' : '');
        card.style.backgroundImage = `url("${customImg}")`;
        card.style.backgroundSize = 'cover';
        card.style.backgroundPosition = 'center';
        card.innerHTML = `<span class="wp-label">Ảnh của bạn</span>`;
        card.onclick = () => {
          appearance.applyWallpaper('custom');
          renderStudioModal();
        };
        wallpaperGrid.appendChild(card);
      }
    }

    // 4. Fonts
    if (fontList) {
      fontList.innerHTML = '';
      const curFont = appearance.getFontId();
      FONTS.forEach((f) => {
        const row = document.createElement('div');
        row.className = 'font-row' + (curFont === f.id ? ' active' : '');
        row.innerHTML = `
          <div class="sound-row-left">
            <span class="sound-check">${curFont === f.id ? '✓' : ''}</span>
            <span class="sound-name" style="font-family:${escapeHtml(f.family)}">${escapeHtml(f.name)} — Xin chào MVT CHAT!</span>
          </div>`;
        row.onclick = () => {
          appearance.applyFont(f.id);
          renderStudioModal();
        };
        fontList.appendChild(row);
      });
    }
  }

  function openStudioModal() {
    renderStudioModal();
    if (studioModal) studioModal.classList.remove('hidden');
  }
  function closeStudioModal() {
    if (window.MVTStudio && window.MVTStudio.audio) window.MVTStudio.audio.stopPreview();
    if (studioModal) studioModal.classList.add('hidden');
  }

  const navStudio = document.getElementById('navStudio');
  const btnOpenStudioTop = document.getElementById('btnOpenStudioTop');
  const btnCloseStudio = document.getElementById('btnCloseStudio');
  const btnCloseStudioX = document.getElementById('btnCloseStudioX');
  if (navStudio) navStudio.addEventListener('click', openStudioModal);
  if (btnOpenStudioTop) btnOpenStudioTop.addEventListener('click', openStudioModal);
  if (btnCloseStudio) btnCloseStudio.addEventListener('click', closeStudioModal);
  if (btnCloseStudioX) btnCloseStudioX.addEventListener('click', closeStudioModal);

  const studioTabs = document.getElementById('studioTabs');
  if (studioTabs) {
    studioTabs.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        studioTabs.querySelectorAll('.seg-btn').forEach((b) => b.classList.remove('active'));
        btn.classList.add('active');
        const tab = btn.getAttribute('data-tab');
        document.getElementById('studioPaneSounds').classList.toggle('hidden', tab !== 'sounds');
        document.getElementById('studioPaneWallpapers').classList.toggle('hidden', tab !== 'wallpapers');
        document.getElementById('studioPaneFonts').classList.toggle('hidden', tab !== 'fonts');
        const pushPane = document.getElementById('studioPanePush');
        if (pushPane) pushPane.classList.toggle('hidden', tab !== 'push');
      });
    });
  }

  // =========================================================================
  // Official iOS / Web Push (PWA via Apple APNs & FCM — works when app closed!)
  // =========================================================================
  const btnEnableWebPush = document.getElementById('btnEnableWebPush');
  const btnTestWebPush = document.getElementById('btnTestWebPush');
  const webPushStatusMsg = document.getElementById('webPushStatusMsg');
  const iosPushQuickBar = document.getElementById('iosPushQuickBar');
  const btnQuickEnablePush = document.getElementById('btnQuickEnablePush');

  function urlBase64ToUint8Array(base64String) {
    const padding = '='.repeat((4 - (base64String.length % 4)) % 4);
    const base64 = (base64String + padding).replace(/-/g, '+').replace(/_/g, '/');
    const rawData = atob(base64);
    const outputArray = new Uint8Array(rawData.length);
    for (let i = 0; i < rawData.length; i++) outputArray[i] = rawData.charCodeAt(i);
    return outputArray;
  }

  function showWebPushStatus(text) {
    if (!webPushStatusMsg) return;
    webPushStatusMsg.textContent = text;
    webPushStatusMsg.classList.remove('hidden');
  }

  function isIosDevice() {
    return /iPad|iPhone|iPod/.test(navigator.userAgent) ||
      (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  }

  function isStandalonePwa() {
    return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  }

  async function syncExistingWebPush() {
    if (window.omniNative && window.omniNative.isElectron) return;
    if (!/^https?:/i.test(window.location.protocol)) return;

    const canPush = 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;
    if (!canPush) {
      if (isIosDevice() && !isStandalonePwa() && iosPushQuickBar) {
        iosPushQuickBar.classList.remove('hidden');
        if (btnQuickEnablePush) btnQuickEnablePush.textContent = '📲 Thêm ra MH chính để bật thông báo iOS';
      }
      return;
    }

    try {
      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      const existing = await reg.pushManager.getSubscription();
      if (existing && appState.userId) {
        await fetch(`${appState.serverUrl}/api/push/subscribe`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ userId: appState.userId, subscription: existing.toJSON() }),
        });
        if (iosPushQuickBar) iosPushQuickBar.classList.add('hidden');
        showWebPushStatus('✅ Thông báo iOS chính chủ đang BẬT! Bạn có thể vuốt thoát hẳn app mà vẫn nhận tin nhắn & cảnh báo.');
      } else if (iosPushQuickBar) {
        iosPushQuickBar.classList.remove('hidden');
      }
    } catch (_) {}
  }

  async function enableWebPushFlow() {
    if (window.omniNative && window.omniNative.isElectron) {
      showWebPushStatus('ℹ️ Trên Windows, MVT CHAT đã dùng thông báo hệ thống + chạy ngầm dưới khay Taskbar. Hãy bấm nút này trên iPhone!');
      return;
    }
    if (isIosDevice() && !isStandalonePwa()) {
      const msg = '📲 Trên iPhone, bạn cần bấm nút Chia sẻ (↑) ở dưới Safari → chọn "Thêm vào màn hình chính", sau đó mở biểu tượng MVT CHAT ngoài màn hình chính rồi bấm lại nút này!';
      showWebPushStatus(msg);
      alert(msg);
      return;
    }
    if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window)) {
      const msg = '⚠️ Trình duyệt hiện tại chưa hỗ trợ Web Push (trên iPhone cần iOS 16.4+ và mở qua link HTTPS từ màn hình chính).';
      showWebPushStatus(msg);
      alert(msg);
      return;
    }

    try {
      showWebPushStatus('⏳ Đang xin quyền thông báo iOS...');
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        showWebPushStatus('❌ Bạn chưa cấp quyền Thông báo. Vào Cài đặt iPhone → Thông báo → MVT CHAT để bật lại.');
        return;
      }

      const reg = await navigator.serviceWorker.register('/sw.js', { scope: '/' });
      await navigator.serviceWorker.ready;

      const keyRes = await fetch(`${appState.serverUrl}/api/push/vapid-public-key`);
      const keyData = await keyRes.json();
      if (!keyData.enabled || !keyData.publicKey) {
        showWebPushStatus('❌ Máy chủ Windows chưa bật Web Push (hãy cập nhật lại MVT CHAT trên Windows).');
        return;
      }

      let sub = await reg.pushManager.getSubscription();
      if (!sub) {
        sub = await reg.pushManager.subscribe({
          userVisibleOnly: true,
          applicationServerKey: urlBase64ToUint8Array(keyData.publicKey),
        });
      }

      const saveRes = await fetch(`${appState.serverUrl}/api/push/subscribe`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: appState.userId, subscription: sub.toJSON() }),
      });
      if (!saveRes.ok) throw new Error('Không lưu được đăng ký thông báo lên server');

      if (iosPushQuickBar) iosPushQuickBar.classList.add('hidden');
      showWebPushStatus('✅ Đã bật thông báo iOS chính chủ thành công! Đang gửi thử 1 thông báo...');

      await fetch(`${appState.serverUrl}/api/push/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: appState.userId }),
      });
    } catch (err) {
      showWebPushStatus('❌ Lỗi bật thông báo: ' + (err && err.message ? err.message : err));
    }
  }

  async function testWebPushFlow() {
    if (!appState.userId) return;
    showWebPushStatus('⏳ Đang gửi thông báo thử tới thiết bị đã đăng ký...');
    try {
      const r = await fetch(`${appState.serverUrl}/api/push/test`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId: appState.userId }),
      });
      const data = await r.json();
      if (data.ok) {
        showWebPushStatus(`✅ Đã gửi thành công tới ${data.sent} thiết bị! Nếu không thấy hiện, hãy vuốt ẩn app hoặc kiểm tra Cài đặt Thông báo iPhone.`);
      } else {
        showWebPushStatus('⚠️ Chưa có thiết bị nào đăng ký cho tài khoản này. Hãy bấm "🔔 Bật thông báo iOS ngay" trên iPhone trước!');
      }
    } catch (err) {
      showWebPushStatus('❌ Lỗi gửi thử: ' + (err && err.message ? err.message : err));
    }
  }

  if (btnEnableWebPush) btnEnableWebPush.addEventListener('click', enableWebPushFlow);
  if (btnQuickEnablePush) btnQuickEnablePush.addEventListener('click', enableWebPushFlow);
  if (btnTestWebPush) btnTestWebPush.addEventListener('click', testWebPushFlow);

  // =========================================================================
  // ntfy Push Notifications (iPhone alerts when app is closed / locked)
  // =========================================================================
  const inputNtfyTopic = document.getElementById('inputNtfyTopic');
  const chkNtfyAlways = document.getElementById('chkNtfyAlways');
  const ntfyStatusMsg = document.getElementById('ntfyStatusMsg');

  function syncNtfyInputsFromStorage() {
    if (inputNtfyTopic) inputNtfyTopic.value = localStorage.getItem('mvt_ntfy_topic') || '';
    if (chkNtfyAlways) chkNtfyAlways.checked = localStorage.getItem('mvt_ntfy_always') !== '0';
  }
  syncNtfyInputsFromStorage();

  function showNtfyStatus(text) {
    if (!ntfyStatusMsg) return;
    ntfyStatusMsg.textContent = text;
    ntfyStatusMsg.classList.remove('hidden');
  }

  const btnGenNtfyTopic = document.getElementById('btnGenNtfyTopic');
  if (btnGenNtfyTopic && inputNtfyTopic) {
    btnGenNtfyTopic.addEventListener('click', () => {
      const rand = Array.from(crypto.getRandomValues(new Uint8Array(5)))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
      const prefix = (appState.userId || 'mvt').replace(/[^a-zA-Z0-9]/g, '').toLowerCase().slice(0, 8) || 'mvt';
      inputNtfyTopic.value = `mvtchat-${prefix}-${rand}`;
      showNtfyStatus('🎲 Đã tạo mã kênh bí mật! Hãy bấm 📋 Copy để dán vào app ntfy trên iPhone, sau đó bấm 💾 Lưu.');
    });
  }

  const btnCopyNtfyTopic = document.getElementById('btnCopyNtfyTopic');
  if (btnCopyNtfyTopic && inputNtfyTopic) {
    btnCopyNtfyTopic.addEventListener('click', async () => {
      const val = inputNtfyTopic.value.trim();
      if (!val) return showNtfyStatus('⚠️ Chưa có tên kênh để copy. Hãy bấm 🎲 Tạo mã trước.');
      try {
        await navigator.clipboard.writeText(val);
        showNtfyStatus(`📋 Đã copy "${val}"! Mở app ntfy trên iPhone → bấm + → dán vào rồi Subscribe.`);
      } catch (_) {
        inputNtfyTopic.select();
        showNtfyStatus(`Hãy copy mã kênh: ${val}`);
      }
    });
  }

  const btnSaveNtfy = document.getElementById('btnSaveNtfy');
  if (btnSaveNtfy && inputNtfyTopic) {
    btnSaveNtfy.addEventListener('click', () => {
      const topic = inputNtfyTopic.value.trim().replace(/[^a-zA-Z0-9_-]/g, '');
      inputNtfyTopic.value = topic;
      const alwaysNotify = chkNtfyAlways ? chkNtfyAlways.checked : true;
      localStorage.setItem('mvt_ntfy_topic', topic);
      localStorage.setItem('mvt_ntfy_always', alwaysNotify ? '1' : '0');
      sendWs({ type: 'set-ntfy', topic, serverUrl: 'https://ntfy.sh', alwaysNotify });
      showNtfyStatus('⏳ Đang lưu cấu hình kênh ntfy lên máy chủ...');
    });
  }

  const btnTestNtfy = document.getElementById('btnTestNtfy');
  if (btnTestNtfy && inputNtfyTopic) {
    btnTestNtfy.addEventListener('click', () => {
      const topic = inputNtfyTopic.value.trim().replace(/[^a-zA-Z0-9_-]/g, '');
      if (!topic) return showNtfyStatus('⚠️ Hãy bấm 🎲 Tạo mã hoặc nhập tên kênh ntfy trước.');
      inputNtfyTopic.value = topic;
      const alwaysNotify = chkNtfyAlways ? chkNtfyAlways.checked : true;
      localStorage.setItem('mvt_ntfy_topic', topic);
      localStorage.setItem('mvt_ntfy_always', alwaysNotify ? '1' : '0');
      sendWs({ type: 'set-ntfy', topic, serverUrl: 'https://ntfy.sh', alwaysNotify });
      sendWs({ type: 'test-ntfy', topic, serverUrl: 'https://ntfy.sh' });
      showNtfyStatus('⏳ Đang gửi thông báo thử sang ntfy...');
    });
  }

  const btnPreviewAlertSound = document.getElementById('btnPreviewAlertSound');
  if (btnPreviewAlertSound) {
    btnPreviewAlertSound.addEventListener('click', () => {
      triggerIncomingAlertBanner(appState.displayName || 'MVT CHAT');
    });
  }

  const btnPreviewIncomingUI = document.getElementById('btnPreviewIncomingUI');
  if (btnPreviewIncomingUI) {
    btnPreviewIncomingUI.addEventListener('click', () => {
      closeStudioModal();
      isPreviewingIncoming = true;
      const audio = window.MVTStudio && window.MVTStudio.audio;
      const avatarEl = document.getElementById('incomingCallAvatar');
      if (avatarEl) avatarEl.textContent = 'MV';
      document.getElementById('incomingCallTitle').textContent = 'MVT CHAT (Xem thử)';
      document.getElementById('incomingCallSub').textContent = 'Cuộc gọi Video HD · MVT CHAT';
      const pill = document.getElementById('incomingRingtonePill');
      if (pill && audio) pill.textContent = '🎵 ' + audio.getRingtoneObj().name;
      incomingCallModal.classList.remove('hidden');
      if (audio) audio.startRingtone();
    });
  }

  const inputCustomWallpaper = document.getElementById('inputCustomWallpaper');
  if (inputCustomWallpaper) {
    inputCustomWallpaper.addEventListener('change', (e) => {
      const file = e.target.files && e.target.files[0];
      if (!file) return;
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === 'string' && window.MVTStudio) {
          window.MVTStudio.appearance.setCustomWallpaper(reader.result);
          renderStudioModal();
        }
      };
      reader.readAsDataURL(file);
    });
  }

  document.getElementById('navLogout').addEventListener('click', () => {
    localStorage.setItem('mvt_auto_login', '0');
    if (appState.ws) appState.ws.close();
    appShell.classList.add('hidden');
    loginModal.classList.remove('hidden');
    btnConnect.disabled = false;
    btnConnect.textContent = 'Vào MVT CHAT ngay';
  });

  // Auto-login on launch if already configured once (skip clicking Connect every time)
  if (
    localStorage.getItem('mvt_auto_login') !== '0' &&
    appState.displayName &&
    appState.userId &&
    appState.serverUrl
  ) {
    setTimeout(() => {
      connectToServer();
    }, 150);
  }
})();
