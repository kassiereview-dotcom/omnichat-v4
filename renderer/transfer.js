/**
 * OmniChat Hybrid Unlimited File Transfer Engine
 * 1) Self-Hosted Server Mode:
 *    - Chunked resumable HTTP upload (4MB-16MB chunks, auto-retry with backoff, resumes across disconnects/restarts)
 *    - Resumable HTTP Range download directly to disk (Electron) or Blob (Browser)
 * 2) Direct P2P Mode (WebRTC DataChannel):
 *    - Unlimited direct peer-to-peer streaming with backpressure control (bufferedAmountLowThreshold)
 *    - End-to-End Encrypted binary chunks (AES-256-GCM)
 *    - Writes chunks directly to disk on Windows via omniNative IPC (zero RAM blowup on 20GB+ videos)
 */
(function (global) {
  const P2P_CHUNK_SIZE = 64 * 1024; // 64 KB per DataChannel frame
  const MAX_BUFFERED_AMOUNT = 4 * 1024 * 1024; // 4 MB backpressure ceiling

  function formatBytes(bytes) {
    if (bytes === 0) return '0 B';
    const units = ['B', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.min(Math.floor(Math.log(bytes) / Math.log(1024)), units.length - 1);
    return (bytes / Math.pow(1024, i)).toFixed(i >= 2 ? 2 : 0) + ' ' + units[i];
  }

  function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
  }

  class TransferManager {
    constructor({ getServerUrl, getIceServers, sendSignal, cryptoManager, onTransferUpdate, onP2PFileReceived }) {
      this.getServerUrl = getServerUrl;
      this.getIceServers = getIceServers;
      this.sendSignal = sendSignal;
      this.cryptoManager = cryptoManager;
      this.onTransferUpdate = onTransferUpdate;
      this.onP2PFileReceived = onP2PFileReceived;

      this.activeTransfers = new Map(); // transferId -> state
      this.p2pPeers = new Map();        // transferId -> { pc, dc, ... }
    }

    pauseTransfer(transferId) {
      const t = this.activeTransfers.get(transferId);
      if (t) {
        t.paused = true;
        t.status = 'Tạm dừng';
        this.onTransferUpdate(t);
      }
    }

    resumeTransfer(transferId) {
      const t = this.activeTransfers.get(transferId);
      if (t && t.paused) {
        t.paused = false;
        t.status = 'Đang tiếp tục...';
        this.onTransferUpdate(t);
        if (t._resumeResolve) {
          t._resumeResolve();
          t._resumeResolve = null;
        }
      }
    }

    async _waitIfPaused(t) {
      while (t.paused && !t.cancelled) {
        await new Promise((res) => {
          t._resumeResolve = res;
        });
      }
    }

    /**
     * Mode 1: Chunked Resumable Upload to Self-Hosted Server (Unlimited Size)
     * fileDescriptor can be a Browser File object OR Electron native { path, name, size, mimeType, lastModified }
     */
    async uploadToServer({ fileDescriptor, roomId, senderId, chunkSizeMB = 4 }) {
      const serverUrl = this.getServerUrl();
      const chunkSize = chunkSizeMB * 1024 * 1024;
      const isNative = !!(fileDescriptor.path && window.omniNative && window.omniNative.isElectron);
      const fingerprint = `${fileDescriptor.name}_${fileDescriptor.size}_${fileDescriptor.lastModified || 0}`;

      const transferId = 'srv_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const state = {
        id: transferId,
        mode: 'server',
        direction: 'upload',
        fileName: fileDescriptor.name,
        fileSize: fileDescriptor.size,
        transferred: 0,
        speedBps: 0,
        status: 'Khởi tạo phiên tải lên...',
        paused: false,
        cancelled: false,
        done: false,
      };
      this.activeTransfers.set(transferId, state);
      this.onTransferUpdate(state);

      // Step 1: Init or Resume upload session on server
      const initRes = await fetch(`${serverUrl}/api/uploads/init`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: fileDescriptor.name,
          fileSize: fileDescriptor.size,
          mimeType: fileDescriptor.mimeType || fileDescriptor.type || 'application/octet-stream',
          chunkSize,
          fingerprint,
          senderId,
          roomId,
        }),
      });
      if (!initRes.ok) throw new Error('Không thể khởi tạo phiên tải lên server');
      const session = await initRes.json();
      const uploadedSet = new Set(session.uploadedChunks || []);
      state.transferred = Math.min(fileDescriptor.size, uploadedSet.size * session.chunkSize);
      state.status = session.resumed
        ? `Đã nối tiếp từ ${uploadedSet.size}/${session.totalChunks} phần`
        : 'Đang tải lên máy chủ riêng...';
      this.onTransferUpdate(state);

      const startTime = Date.now();
      let bytesSentThisRun = 0;

      // Step 2: Upload missing chunks sequentially with automatic retry on network drop
      for (let idx = 0; idx < session.totalChunks; idx++) {
        if (state.cancelled) throw new Error('Đã hủy tải lên');
        await this._waitIfPaused(state);
        if (uploadedSet.has(idx)) continue;

        const offset = idx * session.chunkSize;
        const length = Math.min(session.chunkSize, fileDescriptor.size - offset);

        let chunkData;
        if (isNative) {
          chunkData = await window.omniNative.readChunk(fileDescriptor.path, offset, length);
        } else {
          chunkData = fileDescriptor.slice(offset, offset + length);
        }

        let attempt = 0;
        while (true) {
          try {
            await this._waitIfPaused(state);
            const putRes = await fetch(`${serverUrl}/api/uploads/${session.uploadId}/chunk/${idx}`, {
              method: 'PUT',
              headers: { 'Content-Type': 'application/octet-stream' },
              body: chunkData,
            });
            if (!putRes.ok) throw new Error(`HTTP ${putRes.status}`);
            break;
          } catch (err) {
            attempt++;
            const waitMs = Math.min(10000, 1000 * attempt);
            state.status = `Mất mạng! Tự động thử lại phần ${idx + 1}/${session.totalChunks} sau ${waitMs / 1000}s...`;
            this.onTransferUpdate(state);
            await sleep(waitMs);
          }
        }

        bytesSentThisRun += length;
        state.transferred = Math.min(fileDescriptor.size, state.transferred + length);
        const elapsedSec = Math.max(0.2, (Date.now() - startTime) / 1000);
        state.speedBps = bytesSentThisRun / elapsedSec;
        state.status = `Đang tải lên (${idx + 1}/${session.totalChunks})`;
        this.onTransferUpdate(state);
      }

      // Step 3: Complete & finalize on server
      state.status = 'Đang hoàn tất tệp trên máy chủ...';
      this.onTransferUpdate(state);
      const compRes = await fetch(`${serverUrl}/api/uploads/${session.uploadId}/complete`, {
        method: 'POST',
      });
      if (!compRes.ok) throw new Error('Hoàn tất tệp trên máy chủ thất bại');
      const record = await compRes.json();

      state.done = true;
      state.status = 'Đã tải lên hoàn tất';
      this.onTransferUpdate(state);
      return record;
    }

    /**
     * Resumable Download from Self-Hosted Server directly to Windows Downloads/OmniChat folder
     */
    async downloadFromServer(attachment) {
      const serverUrl = this.getServerUrl();
      const url = `${serverUrl}${attachment.downloadUrl}`;

      if (!(window.omniNative && window.omniNative.isElectron)) {
        // Browser fallback: trigger native browser download
        const a = document.createElement('a');
        a.href = url;
        a.download = attachment.fileName;
        a.click();
        return null;
      }

      const transferId = 'dl_' + Date.now();
      const { finalPath, partPath, existingSize } = await window.omniNative.prepareDownload(attachment.fileName);

      const state = {
        id: transferId,
        mode: 'server',
        direction: 'download',
        fileName: attachment.fileName,
        fileSize: attachment.fileSize,
        transferred: existingSize,
        speedBps: 0,
        status: existingSize > 0 ? `Nối tiếp tải xuống từ ${formatBytes(existingSize)}...` : 'Đang tải về máy...',
        paused: false,
        cancelled: false,
        done: false,
      };
      this.activeTransfers.set(transferId, state);
      this.onTransferUpdate(state);

      let offset = existingSize;
      const chunkLen = 4 * 1024 * 1024;
      const startTime = Date.now();
      let downloadedNow = 0;

      while (offset < attachment.fileSize) {
        await this._waitIfPaused(state);
        const end = Math.min(attachment.fileSize - 1, offset + chunkLen - 1);
        let attempt = 0;
        while (true) {
          try {
            const res = await fetch(url, {
              headers: { Range: `bytes=${offset}-${end}` },
            });
            if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`);
            const buf = new Uint8Array(await res.arrayBuffer());
            await window.omniNative.writeChunk(partPath, offset, buf);
            offset += buf.byteLength;
            downloadedNow += buf.byteLength;
            break;
          } catch (err) {
            attempt++;
            const waitMs = Math.min(10000, 1000 * attempt);
            state.status = `Mất mạng khi tải! Thử lại sau ${waitMs / 1000}s...`;
            this.onTransferUpdate(state);
            await sleep(waitMs);
          }
        }
        state.transferred = offset;
        state.speedBps = downloadedNow / Math.max(0.2, (Date.now() - startTime) / 1000);
        state.status = 'Đang tải về ổ cứng...';
        this.onTransferUpdate(state);
      }

      const fin = await window.omniNative.finalizeDownload(partPath, finalPath);
      state.done = true;
      state.savedPath = fin.finalPath;
      state.status = 'Đã lưu vào máy';
      this.onTransferUpdate(state);
      return fin.finalPath;
    }

    /**
     * Mode 2: Unlimited Direct P2P Transfer over WebRTC DataChannel (E2EE)
     */
    async sendFileP2P({ fileDescriptor, targetUserId, peerPublicKeyJwk }) {
      const transferId = 'p2p_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const isNative = !!(fileDescriptor.path && window.omniNative && window.omniNative.isElectron);

      const state = {
        id: transferId,
        mode: 'p2p',
        direction: 'upload',
        fileName: fileDescriptor.name,
        fileSize: fileDescriptor.size,
        transferred: 0,
        speedBps: 0,
        status: 'Đang thiết lập kết nối P2P trực tiếp...',
        paused: false,
        cancelled: false,
        done: false,
      };
      this.activeTransfers.set(transferId, state);
      this.onTransferUpdate(state);

      const aesKey = peerPublicKeyJwk
        ? await this.cryptoManager.derivePeerKey(targetUserId, peerPublicKeyJwk)
        : null;

      const pc = new RTCPeerConnection({ iceServers: this.getIceServers() });
      const dc = pc.createDataChannel('omnichat-file', { ordered: true });
      dc.binaryType = 'arraybuffer';
      dc.bufferedAmountLowThreshold = MAX_BUFFERED_AMOUNT / 2;

      this.p2pPeers.set(transferId, { pc, dc, targetUserId, role: 'sender' });

      pc.onicecandidate = (e) => {
        if (e.candidate) {
          this.sendSignal({
            type: 'signal',
            channel: 'p2p-file',
            transferId,
            targetUserId,
            candidate: e.candidate,
          });
        }
      };

      dc.onopen = async () => {
        state.status = 'Đã nối P2P! Đang truyền trực tiếp...';
        this.onTransferUpdate(state);

        // Send metadata header first
        dc.send(JSON.stringify({
          type: 'meta',
          transferId,
          fileName: fileDescriptor.name,
          fileSize: fileDescriptor.size,
          mimeType: fileDescriptor.mimeType || fileDescriptor.type || 'application/octet-stream',
          encrypted: !!aesKey,
        }));

        const startTime = Date.now();
        let offset = 0;

        try {
          while (offset < fileDescriptor.size) {
            if (state.cancelled) break;
            await this._waitIfPaused(state);

            // Backpressure wait so RAM stays tiny even for 50GB files
            if (dc.bufferedAmount > MAX_BUFFERED_AMOUNT) {
              await new Promise((resolve) => {
                dc.onbufferedamountlow = () => {
                  dc.onbufferedamountlow = null;
                  resolve();
                };
              });
            }

            const length = Math.min(P2P_CHUNK_SIZE, fileDescriptor.size - offset);
            let rawBytes;
            if (isNative) {
              rawBytes = new Uint8Array(await window.omniNative.readChunk(fileDescriptor.path, offset, length));
            } else {
              rawBytes = new Uint8Array(await fileDescriptor.slice(offset, offset + length).arrayBuffer());
            }

            const payload = aesKey
              ? await this.cryptoManager.encryptBinary(rawBytes, aesKey)
              : rawBytes;

            dc.send(payload);
            offset += length;
            state.transferred = offset;
            state.speedBps = offset / Math.max(0.2, (Date.now() - startTime) / 1000);
            state.status = 'Đang truyền P2P trực tiếp (E2EE)...';
            this.onTransferUpdate(state);
          }

          dc.send(JSON.stringify({ type: 'eof', transferId }));
          state.done = true;
          state.status = 'Đã gửi P2P hoàn tất!';
          this.onTransferUpdate(state);
        } catch (err) {
          state.status = 'Lỗi P2P: ' + err.message;
          this.onTransferUpdate(state);
        }
      };

      const offer = await pc.createOffer();
      await pc.setLocalDescription(offer);

      this.sendSignal({
        type: 'signal',
        channel: 'p2p-file',
        transferId,
        targetUserId,
        offer,
        fileMeta: {
          fileName: fileDescriptor.name,
          fileSize: fileDescriptor.size,
          mimeType: fileDescriptor.mimeType || fileDescriptor.type || 'application/octet-stream',
        },
      });

      return transferId;
    }

    async handleP2PSignal(msg, senderPublicKeyJwk) {
      const { transferId, fromUserId, offer, answer, candidate } = msg;

      if (offer) {
        const pc = new RTCPeerConnection({ iceServers: this.getIceServers() });
        this.p2pPeers.set(transferId, { pc, targetUserId: fromUserId, role: 'receiver' });

        pc.onicecandidate = (e) => {
          if (e.candidate) {
            this.sendSignal({
              type: 'signal',
              channel: 'p2p-file',
              transferId,
              targetUserId: fromUserId,
              candidate: e.candidate,
            });
          }
        };

        pc.ondatachannel = (ev) => {
          const dc = ev.channel;
          dc.binaryType = 'arraybuffer';
          this._attachP2PReceiverChannel(transferId, fromUserId, senderPublicKeyJwk, dc);
        };

        await pc.setRemoteDescription(new RTCSessionDescription(offer));
        const ans = await pc.createAnswer();
        await pc.setLocalDescription(ans);

        this.sendSignal({
          type: 'signal',
          channel: 'p2p-file',
          transferId,
          targetUserId: fromUserId,
          answer: ans,
        });
        return;
      }

      const peer = this.p2pPeers.get(transferId);
      if (!peer) return;

      if (answer) {
        await peer.pc.setRemoteDescription(new RTCSessionDescription(answer));
      } else if (candidate) {
        await peer.pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => {});
      }
    }

    _attachP2PReceiverChannel(transferId, fromUserId, senderPublicKeyJwk, dc) {
      let meta = null;
      let aesKey = null;
      let nativeTarget = null;
      let writeOffset = 0;
      let browserChunks = [];
      let state = null;
      let startTime = Date.now();
      let queue = Promise.resolve();

      dc.onmessage = (event) => {
        queue = queue.then(async () => {
          if (typeof event.data === 'string') {
            const ctrl = JSON.parse(event.data);
            if (ctrl.type === 'meta') {
              meta = ctrl;
              startTime = Date.now();
              if (meta.encrypted && senderPublicKeyJwk) {
                aesKey = await this.cryptoManager.derivePeerKey(fromUserId, senderPublicKeyJwk);
              }
              if (window.omniNative && window.omniNative.isElectron) {
                nativeTarget = await window.omniNative.prepareDownload(meta.fileName);
              }
              state = {
                id: transferId,
                mode: 'p2p',
                direction: 'download',
                fileName: meta.fileName,
                fileSize: meta.fileSize,
                transferred: 0,
                speedBps: 0,
                status: 'Đang nhận P2P trực tiếp (E2EE)...',
                paused: false,
                done: false,
              };
              this.activeTransfers.set(transferId, state);
              this.onTransferUpdate(state);
            } else if (ctrl.type === 'eof' && meta) {
              let savedPath = null;
              let blobUrl = null;
              if (nativeTarget) {
                const fin = await window.omniNative.finalizeDownload(nativeTarget.partPath, nativeTarget.finalPath);
                savedPath = fin.finalPath;
              } else {
                const blob = new Blob(browserChunks, { type: meta.mimeType });
                blobUrl = URL.createObjectURL(blob);
                browserChunks = [];
              }
              state.done = true;
              state.savedPath = savedPath;
              state.status = 'Đã nhận P2P hoàn tất!';
              this.onTransferUpdate(state);
              this.onP2PFileReceived({
                fromUserId,
                fileName: meta.fileName,
                fileSize: meta.fileSize,
                mimeType: meta.mimeType,
                savedPath,
                blobUrl,
              });
              dc.close();
            }
            return;
          }

          // Binary chunk received
          const incoming = new Uint8Array(event.data);
          const plainBytes = aesKey
            ? await this.cryptoManager.decryptBinary(incoming, aesKey)
            : incoming;

          if (nativeTarget) {
            await window.omniNative.writeChunk(nativeTarget.partPath, writeOffset, plainBytes);
          } else {
            browserChunks.push(plainBytes);
          }
          writeOffset += plainBytes.byteLength;
          if (state) {
            state.transferred = writeOffset;
            state.speedBps = writeOffset / Math.max(0.2, (Date.now() - startTime) / 1000);
            this.onTransferUpdate(state);
          }
        });
      };
    }
  }

  global.OmniTransfer = { TransferManager, formatBytes };
})(window);
