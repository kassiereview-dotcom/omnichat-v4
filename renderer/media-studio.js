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

  // Audio Manager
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
      this.unlocked = false;
      this.ringbackTimer = null;
      this.audioCtx = null;

      // Pre-assign valid sources so iOS Safari/PWA play()->pause() genuinely unlocks each element
      this.ringAudio.src = this.getRingtoneObj().src;
      this.fxAudio.src = this.getMsgToneObj().src;
      this.alertAudio.src = ALERT_SOUND_SRC;

      const unlock = () => {
        if (this.unlocked) return;
        let anyOk = false;
        [this.ringAudio, this.fxAudio, this.alertAudio].forEach((a) => {
          try {
            if (!a.src) a.src = ALERT_SOUND_SRC;
            a.muted = true;
            const p = a.play();
            if (p && typeof p.then === 'function') {
              p.then(() => {
                a.pause();
                a.currentTime = 0;
                a.muted = false;
                this.unlocked = true;
              }).catch(() => { a.muted = false; });
              anyOk = true;
            } else {
              a.muted = false;
            }
          } catch (_) {
            a.muted = false;
          }
        });
        try {
          const Ctx = window.AudioContext || window.webkitAudioContext;
          if (Ctx && !this.audioCtx) this.audioCtx = new Ctx();
          if (this.audioCtx && this.audioCtx.state === 'suspended') {
            this.audioCtx.resume().catch(() => {});
          }
        } catch (_) {}
        if (!anyOk) this.unlocked = true;
      };
      window.addEventListener('touchstart', unlock, { passive: true });
      window.addEventListener('pointerdown', unlock, { passive: true });
    }

    getSelectedRingtoneId() {
      return localStorage.getItem('mvt_ringtone_id') || RINGTONES[0].id;
    }

    setSelectedRingtoneId(id) {
      localStorage.setItem('mvt_ringtone_id', id);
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
    }

    getMsgToneObj(id) {
      const target = id || this.getSelectedMsgToneId();
      return MESSAGE_TONES.find((m) => m.id === target) || MESSAGE_TONES[0];
    }

    startRingtone() {
      this.stopPreview();
      const tone = this.getRingtoneObj();
      try {
        this.ringAudio.pause();
        this.ringAudio.src = tone.src;
        this.ringAudio.loop = true;
        this.ringAudio.currentTime = 0;
        this.ringAudio.volume = 1.0;
        this.ringAudio.play().catch(() => {});
      } catch (_) {}
    }

    stopRingtone() {
      try {
        this.ringAudio.pause();
        this.ringAudio.currentTime = 0;
      } catch (_) {}
    }

    _playRingbackPulse() {
      try {
        const Ctx = window.AudioContext || window.webkitAudioContext;
        if (!Ctx) return;
        if (!this.audioCtx) this.audioCtx = new Ctx();
        if (this.audioCtx.state === 'suspended') this.audioCtx.resume().catch(() => {});
        const now = this.audioCtx.currentTime;
        const gain = this.audioCtx.createGain();
        gain.gain.setValueAtTime(0.001, now);
        gain.gain.exponentialRampToValueAtTime(0.14, now + 0.03);
        gain.gain.setValueAtTime(0.14, now + 0.95);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 1.05);
        gain.connect(this.audioCtx.destination);
        [440, 480].forEach((freq) => {
          const osc = this.audioCtx.createOscillator();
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
      try {
        this.previewAudio.src = src;
        this.previewAudio.loop = false;
        this.previewAudio.currentTime = 0;
        this.previewAudio.volume = 1.0;
        this.previewAudio.play().catch(() => {});
      } catch (_) {}
    }

    stopPreview() {
      try {
        this.previewAudio.pause();
        this.previewAudio.currentTime = 0;
      } catch (_) {}
    }

    playMessageTone() {
      if (localStorage.getItem('mvt_mute_msg') === '1') return;
      const tone = this.getMsgToneObj();
      try {
        this.fxAudio.pause();
        this.fxAudio.src = tone.src;
        this.fxAudio.currentTime = 0;
        this.fxAudio.volume = 0.9;
        this.fxAudio.play().catch(() => {});
      } catch (_) {}
    }

    playAlertTone() {
      try {
        this.alertAudio.pause();
        this.alertAudio.src = ALERT_SOUND_SRC;
        this.alertAudio.currentTime = 0;
        this.alertAudio.volume = 1.0;
        this.alertAudio.play().catch(() => {});
      } catch (_) {}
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
    WALLPAPERS,
    FONTS,
    EMOJI_CATEGORIES,
    audio: new AudioEngine(),
    appearance: Appearance,
  };
})(window);
