/**
 * MVT CHAT — Audio Engine (Ringtones, Alert #5, Message #6),
 * Telegram Wallpapers, Font Manager & Emoji Catalog
 */
(function (global) {
  const RINGTONES = [
    { id: 'ring_user_1', group: 'Của bạn (Đã tải lên)', name: 'Nhạc chuông #1 · DJ Remix', src: 'sounds/ring_user_1.mp3' },
    { id: 'ring_user_2', group: 'Của bạn (Đã tải lên)', name: 'Nhạc chuông #2 · iPhone EDM Remix', src: 'sounds/ring_user_2.mp3' },
    { id: 'ring_user_3', group: 'Của bạn (Đã tải lên)', name: 'Nhạc chuông #3 · iPhone Reflection', src: 'sounds/ring_user_3.mp3' },
    { id: 'ring_user_4', group: 'Của bạn (Đã tải lên)', name: 'Nhạc chuông #4 · Có Làm Mới Có Ăn', src: 'sounds/ring_user_4.mp3' },
    { id: 'ring_iphone_opening', group: 'iPhone', name: 'iPhone · Opening', src: 'sounds/ring_iphone_opening.mp3' },
    { id: 'ring_iphone_marimba', group: 'iPhone', name: 'iPhone · Marimba Classic', src: 'sounds/ring_iphone_marimba.mp3' },
    { id: 'ring_iphone_radial', group: 'iPhone', name: 'iPhone · Radial Crystal', src: 'sounds/ring_iphone_radial.mp3' },
    { id: 'ring_oppo_calm', group: 'OPPO (ColorOS)', name: 'OPPO · ColorOS Calm', src: 'sounds/ring_oppo_calm.mp3' },
    { id: 'ring_oppo_breeze', group: 'OPPO (ColorOS)', name: 'OPPO · Breeze', src: 'sounds/ring_oppo_breeze.mp3' },
    { id: 'ring_oppo_rhythm', group: 'OPPO (ColorOS)', name: 'OPPO · Rhythm', src: 'sounds/ring_oppo_rhythm.mp3' },
    { id: 'ring_vivo_blue', group: 'Vivo (OriginOS)', name: 'Vivo · Blue', src: 'sounds/ring_vivo_blue.mp3' },
    { id: 'ring_vivo_ripple', group: 'Vivo (OriginOS)', name: 'Vivo · Ripple', src: 'sounds/ring_vivo_ripple.mp3' },
    { id: 'ring_vivo_horizon', group: 'Vivo (OriginOS)', name: 'Vivo · Horizon', src: 'sounds/ring_vivo_horizon.mp3' },
  ];

  const MESSAGE_TONES = [
    { id: 'msg_default', name: 'Âm tin nhắn của bạn (#6)', src: 'sounds/msg_default.mp3' },
    { id: 'msg_iphone_tritone', name: 'iPhone · Tri-Tone', src: 'sounds/msg_iphone_tritone.mp3' },
    { id: 'msg_oppo_drop', name: 'OPPO · Giọt nước', src: 'sounds/msg_oppo_drop.mp3' },
    { id: 'msg_vivo_crystal', name: 'Vivo · Pha lê', src: 'sounds/msg_vivo_crystal.mp3' },
  ];

  const ALERT_SOUND_SRC = 'sounds/alert_nudge.mp3';
  const ALERT_SOUND_2_SRC = 'sounds/alert_nudge_2.mp3';

  const WALLPAPERS = [
    { id: 'telegram_night', name: 'Telegram Đêm', preview: 'linear-gradient(135deg, #0b192c 0%, #16324f 45%, #184e68 100%)' },
    { id: 'telegram_classic', name: 'Telegram Cổ Điển', preview: 'linear-gradient(135deg, #2b5876 0%, #4e4376 50%, #2c7744 100%)' },
    { id: 'aurora_ios', name: 'Cực Quang iOS', preview: 'linear-gradient(135deg, #0f172a 0%, #312e81 45%, #0ea5e9 100%)' },
    { id: 'ocean_deep', name: 'Đại Dương', preview: 'linear-gradient(135deg, #042f2e 0%, #0e7490 55%, #1e3a8a 100%)' },
    { id: 'sakura_sunset', name: 'Hoàng Hôn', preview: 'linear-gradient(135deg, #3b0764 0%, #9d174d 50%, #ea580c 100%)' },
    { id: 'emerald_forest', name: 'Ngọc Lục Bảo', preview: 'linear-gradient(135deg, #052e16 0%, #065f46 50%, #0f766e 100%)' },
    { id: 'minimal_ios', name: 'Tối Giản iOS', preview: 'linear-gradient(135deg, #111827 0%, #1f2937 100%)' },
  ];

  const FONTS = [
    { id: 'ios', name: 'iOS SF Pro (Mặc định)', family: '-apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", Roboto, sans-serif' },
    { id: 'bevietnam', name: 'Be Vietnam Pro', family: '"Be Vietnam Pro", -apple-system, sans-serif' },
    { id: 'nunito', name: 'Nunito (Bo tròn)', family: '"Nunito", -apple-system, sans-serif' },
    { id: 'inter', name: 'Inter (Hiện đại)', family: '"Inter", -apple-system, sans-serif' },
    { id: 'quicksand', name: 'Quicksand (Trẻ trung)', family: '"Quicksand", -apple-system, sans-serif' },
    { id: 'merriweather', name: 'Merriweather (Serif)', family: '"Merriweather", Georgia, serif' },
    { id: 'patrick', name: 'Patrick Hand (Viết tay)', family: '"Patrick Hand", cursive, sans-serif' },
    { id: 'jetbrains', name: 'JetBrains Mono', family: '"JetBrains Mono", Consolas, monospace' },
  ];

  const EMOJI_CATEGORIES = [
    {
      label: '😀',
      title: 'Cười & Cảm xúc',
      items: [
        '😀','😃','😄','😁','😆','😅','🤣','😂','🙂','😉','😊','😇','🥰','😍','🤩','😘',
        '😋','😛','😜','🤪','😝','🤑','🤗','🤭','🤫','🤔','🤐','🤨','😐','😏','😒','🙄',
        '😬','😮‍💨','😌','😔','😪','😴','😷','🤒','🤕','🤢','🤮','🤧','🥵','🥶','🥴','😵',
        '🤯','🤠','🥳','😎','🤓','🧐','😕','😟','🙁','😮','😯','😲','😳','🥺','😦','😢',
        '😭','😱','😖','😣','😞','😓','😩','😫','🥱','😤','😡','😠','🤬','😈','💀','🤡',
      ],
    },
    {
      label: '❤️',
      title: 'Tim & Cử chỉ',
      items: [
        '❤️','🧡','💛','💚','💙','💜','🖤','🤍','🤎','💔','❣️','💕','💞','💓','💗','💖',
        '💘','💝','🔥','✨','⭐','🌟','💫','💥','💯','👍','👎','👏','🙌','👐','🤲','🤝',
        '🙏','✌️','🤞','🤟','🤘','👌','🤌','🤏','👈','👉','👆','👇','☝️','✋','🤚','👋',
        '💪','🫶','🎉','🎊','🎁','🎈','🏆','🥇',
      ],
    },
    {
      label: '🐶',
      title: 'Động vật & Thiên nhiên',
      items: [
        '🐶','🐱','🐭','🐹','🐰','🦊','🐻','🐼','🐨','🐯','🦁','🐮','🐷','🐸','🐵','🐔',
        '🐧','🐦','🦆','🦅','🦉','🦇','🐺','🐴','🦄','🐝','🦋','🐢','🐍','🦖','🐳','🐬',
        '🌸','🌺','🌻','🌹','🌷','🍀','🌴','🌵','🌈','☀️','🌙','⚡','❄️','🌊',
      ],
    },
    {
      label: '🍔',
      title: 'Đồ ăn & Đồ uống',
      items: [
        '🍕','🍔','🍟','🌭','🍿','🥓','🥚','🍳','🥞','🧇','🥐','🍞','🥖','🧀','🥗','🍜',
        '🍲','🍛','🍣','🍱','🥟','🍤','🍦','🍧','🍨','🍩','🍪','🎂','🍰','🧁','🍫','🍬',
        '☕','🍵','🧋','🥤','🍺','🍻','🥂','🍷','🥃','🍸',
      ],
    },
  ];

  // Audio Manager (Web Audio API AudioBuffer primary + HTMLAudio fallback for 100% reliable iOS playback)
  class AudioEngine {
    constructor() {
      this.ringAudio = new Audio();
      this.ringAudio.loop = true;
      this.ringAudio.preload = 'auto';
      this.previewAudio = new Audio();
      this.fxAudio = new Audio();
      this.fxAudio.preload = 'auto';
      this.alertAudio = new Audio();
      this.alertAudio.preload = 'auto';

      this.audioCtx = null;
      this.bufferCache = new Map(); // src -> AudioBuffer
      this.loadingPromises = new Map();
      this.activeRingSource = null;
      this.activePreviewSource = null;
      this.ringbackTimer = null;
      this.unlocked = false;

      const resumeAudio = () => {
        try {
          const Ctx = window.AudioContext || window.webkitAudioContext;
          if (Ctx && !this.audioCtx) this.audioCtx = new Ctx();
          if (this.audioCtx && this.audioCtx.state === 'suspended') {
            this.audioCtx.resume().catch(() => {});
          }
          // Play 1-sample silent WebAudio buffer once to hard-unlock iOS Safari audio session
          if (this.audioCtx && !this.unlocked) {
            const silent = this.audioCtx.createBuffer(1, 1, 22050);
            const src = this.audioCtx.createBufferSource();
            src.buffer = silent;
            src.connect(this.audioCtx.destination);
            src.start(0);
            this.unlocked = true;
            // Preload core sounds into AudioBuffer cache in background
            this._loadBuffer(this.getRingtoneObj().src);
            this._loadBuffer(this.getMsgToneObj().src);
            this._loadBuffer(ALERT_SOUND_SRC);
          }
        } catch (_) {}
      };

      window.addEventListener('touchstart', resumeAudio, { passive: true });
      window.addEventListener('pointerdown', resumeAudio, { passive: true });
      window.addEventListener('click', resumeAudio, { passive: true });
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible' && this.audioCtx && this.audioCtx.state === 'suspended') {
          this.audioCtx.resume().catch(() => {});
        }
      });
    }

    _ensureCtx() {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return null;
      if (!this.audioCtx) this.audioCtx = new Ctx();
      if (this.audioCtx.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      return this.audioCtx;
    }

    async _loadBuffer(src) {
      if (!src) return null;
      if (this.bufferCache.has(src)) return this.bufferCache.get(src);
      if (this.loadingPromises.has(src)) return this.loadingPromises.get(src);
      const ctx = this._ensureCtx();
      if (!ctx) return null;

      const p = fetch(src)
        .then((r) => {
          if (!r.ok) throw new Error('HTTP ' + r.status);
          return r.arrayBuffer();
        })
        .then((ab) => new Promise((resolve, reject) => {
          // Callback form works on both older and modern Safari/WebKit
          const maybePromise = ctx.decodeAudioData(ab.slice(0), resolve, reject);
          if (maybePromise && typeof maybePromise.then === 'function') {
            maybePromise.then(resolve, reject);
          }
        }))
        .then((buf) => {
          this.bufferCache.set(src, buf);
          this.loadingPromises.delete(src);
          return buf;
        })
        .catch(() => {
          this.loadingPromises.delete(src);
          return null;
        });

      this.loadingPromises.set(src, p);
      return p;
    }

    async _playViaWebAudio(src, { loop = false, channel = 'fx', onEnded = null } = {}) {
      const ctx = this._ensureCtx();
      if (!ctx) return false;
      try {
        if (ctx.state === 'suspended') await ctx.resume().catch(() => {});
        const buf = await this._loadBuffer(src);
        if (!buf) return false;

        if (channel === 'ring') this._stopWebAudioRing();
        if (channel === 'preview') this._stopWebAudioPreview();

        const source = ctx.createBufferSource();
        source.buffer = buf;
        source.loop = !!loop;
        const gain = ctx.createGain();
        gain.gain.value = 1.0;
        source.connect(gain);
        gain.connect(ctx.destination);
        if (typeof onEnded === 'function') {
          source.onended = () => {
            try { onEnded(); } catch (_) {}
          };
        }
        source.start(0);

        if (channel === 'ring') this.activeRingSource = source;
        if (channel === 'preview') this.activePreviewSource = source;
        return true;
      } catch (_) {
        return false;
      }
    }

    _stopWebAudioRing() {
      if (this.activeRingSource) {
        try { this.activeRingSource.stop(); } catch (_) {}
        try { this.activeRingSource.disconnect(); } catch (_) {}
        this.activeRingSource = null;
      }
    }

    _stopWebAudioPreview() {
      if (this.activePreviewSource) {
        try { this.activePreviewSource.stop(); } catch (_) {}
        try { this.activePreviewSource.disconnect(); } catch (_) {}
        this.activePreviewSource = null;
      }
    }

    getSelectedRingtoneId() {
      return localStorage.getItem('mvt_ringtone_id') || RINGTONES[0].id;
    }

    setSelectedRingtoneId(id) {
      localStorage.setItem('mvt_ringtone_id', id);
      const t = this.getRingtoneObj(id);
      if (t) this._loadBuffer(t.src);
    }

    getRingtoneObj(id) {
      const target = id || this.getSelectedRingtoneId();
      return RINGTONES.find((r) => r.id === target) || RINGTONES[0];
    }

    getSelectedMsgToneId() {
      return localStorage.getItem('mvt_msg_tone_id') || MESSAGE_TONES[0].id;
    }

    setSelectedMsgToneId(id) {
      localStorage.setItem('mvt_msg_tone_id', id);
      const t = this.getMsgToneObj(id);
      if (t) this._loadBuffer(t.src);
    }

    getMsgToneObj(id) {
      const target = id || this.getSelectedMsgToneId();
      return MESSAGE_TONES.find((m) => m.id === target) || MESSAGE_TONES[0];
    }

    _safePlay(audioEl, src, loop = false, onEnded = null) {
      try {
        audioEl.pause();
        const absTarget = new URL(src, window.location.href).href;
        if (audioEl.src !== absTarget) {
          audioEl.src = src;
        }
        audioEl.loop = !!loop;
        audioEl.volume = 1.0;
        audioEl.onended = typeof onEnded === 'function' ? () => { try { onEnded(); } catch (_) {} } : null;
        try {
          if (audioEl.readyState > 0) audioEl.currentTime = 0;
        } catch (_) {}
        const p = audioEl.play();
        if (p && typeof p.catch === 'function') {
          p.catch(() => {
            if (typeof onEnded === 'function') setTimeout(onEnded, 5000);
          });
        }
      } catch (_) {
        if (typeof onEnded === 'function') setTimeout(onEnded, 5000);
      }
    }

    _safeStop(audioEl) {
      try {
        audioEl.pause();
        if (audioEl.readyState > 0) audioEl.currentTime = 0;
      } catch (_) {}
    }

    startRingtone() {
      this.stopPreview();
      this.stopRingtone();
      const tone = this.getRingtoneObj();
      this._playViaWebAudio(tone.src, { loop: true, channel: 'ring' }).then((ok) => {
        if (!ok) this._safePlay(this.ringAudio, tone.src, true);
      });
    }

    stopRingtone() {
      this._stopWebAudioRing();
      this._safeStop(this.ringAudio);
    }

    _playRingbackPulse() {
      try {
        const ctx = this._ensureCtx();
        if (!ctx) return;
        const now = ctx.currentTime;
        const gain = ctx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.14, now + 0.03);
        gain.gain.setValueAtTime(0.14, now + 0.95);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
        gain.connect(ctx.destination);
        [440, 480].forEach((freq) => {
          const osc = ctx.createOscillator();
          osc.type = 'sine';
          osc.frequency.value = freq;
          osc.connect(gain);
          osc.start(now);
          osc.stop(now + 1.08);
        });
      } catch (_) {}
    }

    startRingback() {
      this.stopRingback();
      this._playRingbackPulse();
      this.ringbackTimer = setInterval(() => this._playRingbackPulse(), 2600);
    }

    stopRingback() {
      if (this.ringbackTimer) {
        clearInterval(this.ringbackTimer);
        this.ringbackTimer = null;
      }
    }

    previewSound(src) {
      this.stopPreview();
      this._playViaWebAudio(src, { loop: false, channel: 'preview' }).then((ok) => {
        if (!ok) this._safePlay(this.previewAudio, src, false);
      });
    }

    stopPreview() {
      this._stopWebAudioPreview();
      this._safeStop(this.previewAudio);
    }

    playMessageTone() {
      if (localStorage.getItem('mvt_mute_msg') === '1') return;
      const tone = this.getMsgToneObj();
      this._playViaWebAudio(tone.src, { loop: false, channel: 'fx' }).then((ok) => {
        if (!ok) this._safePlay(this.fxAudio, tone.src, false);
      });
    }

    playAlertTone(variant = 1, onEnded = null) {
      const src = variant === 2 ? ALERT_SOUND_2_SRC : ALERT_SOUND_SRC;
      let called = false;
      const doneOnce = () => {
        if (called) return;
        called = true;
        if (typeof onEnded === 'function') onEnded();
      };
      this._playViaWebAudio(src, { loop: false, channel: 'fx', onEnded: doneOnce }).then((ok) => {
        if (!ok) this._safePlay(this.alertAudio, src, false, doneOnce);
      });
    }
  }

  // Appearance Manager (Wallpaper + Font)
  const Appearance = {
    WALLPAPERS,
    FONTS,

    getWallpaperId() {
      return localStorage.getItem('mvt_wallpaper_id') || 'telegram_night';
    },

    getCustomWallpaper() {
      return localStorage.getItem('mvt_custom_wallpaper') || '';
    },

    applyWallpaper(id) {
      const wpId = id || this.getWallpaperId();
      localStorage.setItem('mvt_wallpaper_id', wpId);
      const chatPane = document.querySelector('.chat-pane');
      if (!chatPane) return;
      chatPane.setAttribute('data-wallpaper', wpId);
      const custom = this.getCustomWallpaper();
      if (wpId === 'custom' && custom) {
        chatPane.style.setProperty('--custom-chat-bg', `url("${custom}")`);
      } else {
        chatPane.style.removeProperty('--custom-chat-bg');
      }
    },

    setCustomWallpaper(dataUrl) {
      localStorage.setItem('mvt_custom_wallpaper', dataUrl);
      this.applyWallpaper('custom');
    },

    getFontId() {
      return localStorage.getItem('mvt_font_id') || 'ios';
    },

    applyFont(id) {
      const fontId = id || this.getFontId();
      localStorage.setItem('mvt_font_id', fontId);
      const found = FONTS.find((f) => f.id === fontId) || FONTS[0];
      document.documentElement.style.setProperty('--app-font', found.family);
    },

    init() {
      this.applyWallpaper(this.getWallpaperId());
      this.applyFont(this.getFontId());
    },
  };

  global.MVTStudio = {
    RINGTONES,
    MESSAGE_TONES,
    ALERT_SOUND_SRC,
    ALERT_SOUND_2_SRC,
    WALLPAPERS,
    FONTS,
    EMOJI_CATEGORIES,
    audio: new AudioEngine(),
    appearance: Appearance,
  };
})(window);
