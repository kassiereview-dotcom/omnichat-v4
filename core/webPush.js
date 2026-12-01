/**
 * MVT CHAT Official Web Push (VAPID / Apple APNs Web Push) Manager
 * Works natively on iOS 16.4+ Home Screen PWA even when app is swiped closed!
 */
const fs = require('fs');
const path = require('path');

let webpush = null;
try {
  webpush = require('web-push');
} catch (err) {
  console.warn('[WebPush] web-push package not available:', err && err.message);
}

class WebPushManager {
  constructor(dataDir) {
    this.dataDir = dataDir;
    this.keysPath = path.join(dataDir, 'vapid-keys.json');
    this.logPath = path.join(dataDir, 'webpush.log');
    this.keys = null;
    this.enabled = false;
    this._init();
  }

  _log(line) {
    try {
      fs.appendFileSync(this.logPath, `[${new Date().toISOString()}] ${line}\n`, 'utf8');
    } catch (_) {}
  }

  _init() {
    if (!webpush) return;
    try {
      fs.mkdirSync(this.dataDir, { recursive: true });
      if (fs.existsSync(this.keysPath)) {
        this.keys = JSON.parse(fs.readFileSync(this.keysPath, 'utf8'));
      }
      if (!this.keys || !this.keys.publicKey || !this.keys.privateKey) {
        this.keys = webpush.generateVAPIDKeys();
        fs.writeFileSync(this.keysPath, JSON.stringify(this.keys, null, 2), 'utf8');
      }
      webpush.setVapidDetails('mailto:mvtchat@toanthainguyen.local', this.keys.publicKey, this.keys.privateKey);
      this.enabled = true;
    } catch (err) {
      this._log('INIT_ERR ' + (err && err.message));
    }
  }

  getPublicKey() {
    return this.enabled && this.keys ? this.keys.publicKey : null;
  }

  async sendToSubscription(subscription, payload, { urgent = false } = {}) {
    if (!this.enabled || !subscription || !subscription.endpoint) {
      return { ok: false, expired: false, error: 'WebPush chưa sẵn sàng' };
    }
    const jsonPayload = JSON.stringify(payload);
    const options = {
      TTL: 3600,
      urgency: urgent ? 'high' : 'high',
    };
    const delays = [0, 800];
    let lastErr = null;
    for (let i = 0; i < delays.length; i++) {
      if (delays[i] > 0) await new Promise((r) => setTimeout(r, delays[i]));
      try {
        const res = await webpush.sendNotification(subscription, jsonPayload, options);
        this._log(`OK status=${res.statusCode} endpoint=${subscription.endpoint.slice(0, 48)} title=${payload.title}`);
        return { ok: true, status: res.statusCode, expired: false };
      } catch (err) {
        const status = err && err.statusCode;
        lastErr = err;
        this._log(`FAIL status=${status || 'net'} try=${i + 1} err=${err && err.message}`);
        if (status === 404 || status === 410) {
          return { ok: false, expired: true, status, error: 'Subscription expired' };
        }
      }
    }
    return { ok: false, expired: false, error: lastErr ? lastErr.message : 'Push failed' };
  }
}

module.exports = { WebPushManager };
