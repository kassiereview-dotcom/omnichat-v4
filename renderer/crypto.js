/**
 * OmniChat End-to-End Encryption (E2EE) Module
 * - Uses native Web Crypto API (SubtleCrypto)
 * - 1-1 Chats: ECDH P-256 key agreement -> AES-256-GCM shared secret
 * - Group Chats: 256-bit AES-GCM room key wrapped with each member's pairwise ECDH key
 * - Server NEVER receives private keys or plaintext messages
 */
(function (global) {
  const STORAGE_KEY_PREFIX = 'omnichat_e2ee_identity_v1_';

  function bufToBase64(buffer) {
    const bytes = new Uint8Array(buffer);
    let binary = '';
    const step = 0x8000;
    for (let i = 0; i < bytes.length; i += step) {
      binary += String.fromCharCode.apply(null, bytes.subarray(i, i + step));
    }
    return btoa(binary);
  }

  function base64ToBuf(base64) {
    const binary = atob(base64);
    const bytes = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) {
      bytes[i] = binary.charCodeAt(i);
    }
    return bytes.buffer;
  }

  class E2EEManager {
    constructor() {
      this.keyPair = null;
      this.publicKeyJwk = null;
      this.peerKeys = new Map();  // peerUserId -> CryptoKey (AES-256-GCM)
      this.groupKeys = new Map(); // roomId -> CryptoKey (AES-256-GCM)
    }

    async initIdentity(userId) {
      const storageKey = STORAGE_KEY_PREFIX + userId;
      const saved = localStorage.getItem(storageKey);

      if (saved) {
        try {
          const parsed = JSON.parse(saved);
          const privateKey = await crypto.subtle.importKey(
            'jwk',
            parsed.privateKeyJwk,
            { name: 'ECDH', namedCurve: 'P-256' },
            true,
            ['deriveKey']
          );
          const publicKey = await crypto.subtle.importKey(
            'jwk',
            parsed.publicKeyJwk,
            { name: 'ECDH', namedCurve: 'P-256' },
            true,
            []
          );
          this.keyPair = { privateKey, publicKey };
          this.publicKeyJwk = parsed.publicKeyJwk;
          return this.publicKeyJwk;
        } catch (err) {
          console.warn('[E2EE] Stored identity invalid, regenerating:', err);
        }
      }

      const kp = await crypto.subtle.generateKey(
        { name: 'ECDH', namedCurve: 'P-256' },
        true,
        ['deriveKey']
      );
      const privateKeyJwk = await crypto.subtle.exportKey('jwk', kp.privateKey);
      const publicKeyJwk = await crypto.subtle.exportKey('jwk', kp.publicKey);
      localStorage.setItem(storageKey, JSON.stringify({ privateKeyJwk, publicKeyJwk }));
      this.keyPair = kp;
      this.publicKeyJwk = publicKeyJwk;
      return publicKeyJwk;
    }

    async derivePeerKey(peerUserId, peerPublicKeyJwk) {
      if (!peerPublicKeyJwk) throw new Error('Thiếu khóa công khai của người nhận');
      const cacheKey = peerUserId + ':' + peerPublicKeyJwk.x;
      if (this.peerKeys.has(cacheKey)) return this.peerKeys.get(cacheKey);

      const peerPub = await crypto.subtle.importKey(
        'jwk',
        peerPublicKeyJwk,
        { name: 'ECDH', namedCurve: 'P-256' },
        false,
        []
      );

      const aesKey = await crypto.subtle.deriveKey(
        { name: 'ECDH', public: peerPub },
        this.keyPair.privateKey,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );

      this.peerKeys.set(cacheKey, aesKey);
      return aesKey;
    }

    async generateGroupKey(roomId) {
      const key = await crypto.subtle.generateKey(
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
      );
      if (roomId) this.groupKeys.set(roomId, key);
      return key;
    }

    async exportRawKeyBase64(aesKey) {
      const raw = await crypto.subtle.exportKey('raw', aesKey);
      return bufToBase64(raw);
    }

    async importRawKeyBase64(b64) {
      const raw = base64ToBuf(b64);
      return crypto.subtle.importKey(
        'raw',
        raw,
        { name: 'AES-GCM', length: 256 },
        true,
        ['encrypt', 'decrypt']
      );
    }

    async getDefaultGeneralRoomKey() {
      if (this.groupKeys.has('room_general')) return this.groupKeys.get('room_general');
      // Deterministic AES-256 key for the open lobby room_general
      const seed = new TextEncoder().encode('OmniChat-General-Room-E2EE-Key-v1');
      const hash = await crypto.subtle.digest('SHA-256', seed);
      const key = await crypto.subtle.importKey(
        'raw',
        hash,
        { name: 'AES-GCM', length: 256 },
        false,
        ['encrypt', 'decrypt']
      );
      this.groupKeys.set('room_general', key);
      return key;
    }

    async wrapGroupKeyForPeer(groupKey, peerUserId, peerPublicKeyJwk) {
      const rawB64 = await this.exportRawKeyBase64(groupKey);
      const peerKey = await this.derivePeerKey(peerUserId, peerPublicKeyJwk);
      return this.encryptText(rawB64, peerKey);
    }

    async unwrapGroupKeyFromPeer(roomId, encryptedPayload, senderUserId, senderPublicKeyJwk) {
      const peerKey = await this.derivePeerKey(senderUserId, senderPublicKeyJwk);
      const rawB64 = await this.decryptText(encryptedPayload.ciphertext, encryptedPayload.iv, peerKey);
      const groupKey = await this.importRawKeyBase64(rawB64);
      this.groupKeys.set(roomId, groupKey);
      return groupKey;
    }

    async encryptText(plainText, aesKey) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const encoded = new TextEncoder().encode(plainText);
      const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, encoded);
      return {
        ciphertext: bufToBase64(cipherBuf),
        iv: bufToBase64(iv),
      };
    }

    async decryptText(ciphertextB64, ivB64, aesKey) {
      const cipherBuf = base64ToBuf(ciphertextB64);
      const iv = new Uint8Array(base64ToBuf(ivB64));
      const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, cipherBuf);
      return new TextDecoder().decode(plainBuf);
    }

    async encryptBinary(uint8Array, aesKey) {
      const iv = crypto.getRandomValues(new Uint8Array(12));
      const cipherBuf = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, aesKey, uint8Array);
      const out = new Uint8Array(12 + cipherBuf.byteLength);
      out.set(iv, 0);
      out.set(new Uint8Array(cipherBuf), 12);
      return out;
    }

    async decryptBinary(packedUint8Array, aesKey) {
      const iv = packedUint8Array.subarray(0, 12);
      const cipher = packedUint8Array.subarray(12);
      const plainBuf = await crypto.subtle.decrypt({ name: 'AES-GCM', iv }, aesKey, cipher);
      return new Uint8Array(plainBuf);
    }
  }

  global.OmniCrypto = { E2EEManager, bufToBase64, base64ToBuf };
})(window);
