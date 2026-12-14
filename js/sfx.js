/* ==========================================================================
   js/sfx.js — Real CC0 Foley Audio Engine (Nexus Tank Acoustic DNA)
   Pooled HTML5 <audio> recordings with preservesPitch = false tape pitch
   shifting — heavy tank cannon breeches, metallic wall ricochets, TNT fuse
   crackles & detonations, spider skitters, and Voronoi debris clinks.
   ========================================================================== */

window.NM = window.NM || {};

window.NM.SFX = (() => {
  let muted = false;
  let masterVolume = 0.85;
  let unlocked = false;

  const POOL_SIZE = 6;
  const pools = {};
  const lastPlayed = {};

  const GROUPS = {
    thump: ['thump.mp3'],
    boom: ['boom.mp3'],
    deep: ['deep.mp3'],
    anvil: ['anvil1.mp3', 'anvil4.mp3'],
    firecracker: ['firecracker.mp3'],
    crash: ['crash.mp3'],
    rumble: ['rumble.ogg'],
    metal: ['metal1.mp3', 'metal2.mp3'],
    clink: ['clink_1.mp3', 'clink_2.mp3', 'clink_3.mp3'],
    knock: ['knock_1.mp3', 'knock_2.mp3'],
    pop: ['pop_1.mp3', 'pop_2.mp3'],
    whoosh: ['whoosh_1.mp3', 'whoosh_2.mp3'],
    fire: ['fire.mp3'],
    chime: ['chime_1.mp3', 'chime_2.mp3'],
    click: ['click.ogg'],
    select: ['select.mp3'],
    bell: ['bell.mp3'],
  };

  function buildPools() {
    for (const [group, files] of Object.entries(GROUPS)) {
      pools[group] = files.map((file) => {
        const list = [];
        for (let i = 0; i < POOL_SIZE; i++) {
          const a = new Audio(`sounds/${file}`);
          a.preload = 'auto';
          a.preservesPitch = false;
          a.mozPreservesPitch = false;
          a.webkitPreservesPitch = false;
          list.push(a);
        }
        return { list, idx: 0 };
      });
    }
  }

  function play(group, { vol = 0.45, rate = 1.0, jitter = 0.08, minGap = 0.04 } = {}) {
    if (muted || masterVolume <= 0.001 || !pools[group]) return;
    const now = performance.now() * 0.001;
    const prev = lastPlayed[group] || 0;
    if (now - prev < minGap) return;
    lastPlayed[group] = now;

    const variants = pools[group];
    const variant = variants[Math.floor(Math.random() * variants.length)];
    const audio = variant.list[variant.idx];
    variant.idx = (variant.idx + 1) % variant.list.length;

    try {
      audio.pause();
      audio.currentTime = 0;
      const pitch = Math.max(0.35, Math.min(2.6, rate * (1 + (Math.random() * 2 - 1) * jitter)));
      audio.playbackRate = pitch;
      audio.preservesPitch = false;
      audio.mozPreservesPitch = false;
      audio.webkitPreservesPitch = false;
      audio.volume = Math.max(0, Math.min(1, vol * masterVolume));
      const p = audio.play();
      if (p && typeof p.catch === 'function') p.catch(() => {});
    } catch (_) {}
  }

  const api = {
    init() {
      buildPools();
      try {
        if (localStorage.getItem('nm_muted') === '1') muted = true;
        const savedVol = parseFloat(localStorage.getItem('nm_volume'));
        if (!Number.isNaN(savedVol)) masterVolume = Math.max(0, Math.min(1, savedVol));
      } catch (_) {}
    },
    unlock() {
      unlocked = true;
    },
    isMuted: () => muted,
    getVolume: () => masterVolume,
    setVolume(v) {
      masterVolume = Math.max(0, Math.min(1, Number(v) || 0));
      try { localStorage.setItem('nm_volume', String(masterVolume)); } catch (_) {}
      if (masterVolume > 0 && muted) {
        muted = false;
        try { localStorage.setItem('nm_muted', '0'); } catch (_) {}
      }
      return masterVolume;
    },
    setMuted(v) {
      muted = !!v;
      try { localStorage.setItem('nm_muted', muted ? '1' : '0'); } catch (_) {}
    },
    toggleMute() {
      api.setMuted(!muted);
      return muted;
    },

    // Player armored main cannon (heavy punchy Nexus Tank breech)
    playerShot() {
      play('thump', { vol: 0.48, rate: 0.84, jitter: 0.08, minGap: 0.05 });
      play('firecracker', { vol: 0.34, rate: 0.88, jitter: 0.1, minGap: 0.05 });
      play('anvil', { vol: 0.16, rate: 0.72, jitter: 0.1, minGap: 0.07 });
    },

    // Enemy Tank artillery blast (heavier, slightly deeper)
    enemyTankShot(distAtten = 1) {
      const a = Math.max(0.18, Math.min(1, distAtten));
      play('deep', { vol: 0.44 * a, rate: 0.76, jitter: 0.08, minGap: 0.08 });
      play('firecracker', { vol: 0.3 * a, rate: 0.78, jitter: 0.1, minGap: 0.08 });
    },

    // Shell impact on amber stone maze wall
    wallHit(distAtten = 1) {
      const a = Math.max(0.15, Math.min(1, distAtten));
      play('metal', { vol: 0.22 * a, rate: 1.5, jitter: 0.16, minGap: 0.045 });
      play('clink', { vol: 0.16 * a, rate: 1.3, jitter: 0.15, minGap: 0.05 });
    },

    // Armor hit vs soft chitin hit
    hit(armored = false) {
      if (armored) {
        play('anvil', { vol: 0.3, rate: 1.42, jitter: 0.12, minGap: 0.045 });
      } else {
        play('knock', { vol: 0.28, rate: 1.05, jitter: 0.15, minGap: 0.04 });
      }
    },

    // Unit destroyed
    kill(kind = 'spider') {
      if (kind === 'tank') {
        play('boom', { vol: 0.56, rate: 0.86, jitter: 0.08, minGap: 0.06 });
        play('crash', { vol: 0.42, rate: 0.94, jitter: 0.1, minGap: 0.06 });
      } else {
        play('thump', { vol: 0.3, rate: 1.15, jitter: 0.14, minGap: 0.04 });
        play('pop', { vol: 0.24, rate: 0.88, jitter: 0.16, minGap: 0.04 });
      }
    },

    // TNT Walker fuse arming hiss + tick!
    tntFuse(distAtten = 1) {
      const a = Math.max(0.2, Math.min(1, distAtten));
      play('fire', { vol: 0.46 * a, rate: 1.38, jitter: 0.1, minGap: 0.12 });
      play('firecracker', { vol: 0.32 * a, rate: 1.45, jitter: 0.12, minGap: 0.12 });
    },

    // TNT Walker massive detonation!
    tntExplode(distAtten = 1) {
      const a = Math.max(0.25, Math.min(1, distAtten));
      play('boom', { vol: 0.78 * a, rate: 0.68, jitter: 0.06, minGap: 0.06 });
      play('rumble', { vol: 0.56 * a, rate: 0.78, jitter: 0.06, minGap: 0.1 });
      play('crash', { vol: 0.44 * a, rate: 0.84, jitter: 0.08, minGap: 0.08 });
    },

    // Spider alert / lunge / bite
    spiderLunge(distAtten = 1) {
      const a = Math.max(0.18, Math.min(1, distAtten));
      play('whoosh', { vol: 0.28 * a, rate: 1.65, jitter: 0.14, minGap: 0.12 });
      play('clink', { vol: 0.2 * a, rate: 2.05, jitter: 0.14, minGap: 0.12 });
    },

    // Player took damage
    playerHurt() {
      play('deep', { vol: 0.58, rate: 0.7, jitter: 0.08, minGap: 0.08 });
      play('crash', { vol: 0.4, rate: 0.85, jitter: 0.1, minGap: 0.08 });
    },

    // Player died
    playerDead() {
      play('boom', { vol: 0.82, rate: 0.58, jitter: 0.03, minGap: 0.1 });
      play('crash', { vol: 0.72, rate: 0.7, jitter: 0.03, minGap: 0.1 });
      play('rumble', { vol: 0.62, rate: 0.64, jitter: 0.03, minGap: 0.1 });
    },

    // Armored Dash thruster
    dash() {
      play('whoosh', { vol: 0.42, rate: 1.26, jitter: 0.1, minGap: 0.08 });
      play('deep', { vol: 0.24, rate: 1.15, jitter: 0.08, minGap: 0.1 });
    },

    // Repair crate pickup
    heal() {
      play('chime', { vol: 0.46, rate: 1.24, jitter: 0.08, minGap: 0.06 });
    },

    // Debris bounce tick
    debrisBounce(vel) {
      if (vel < 42) return;
      const v = Math.min(0.16, ((vel - 42) / 140) * 0.16);
      play('clink', { vol: v, rate: 1.7, jitter: 0.2, minGap: 0.06 });
    },

    // Interactive map props (wooden crates, TNT barrels, ceramic urns)
    crateHit(distAtten = 1) {
      const a = Math.max(0.2, Math.min(1, distAtten));
      play('knock', { vol: 0.34 * a, rate: 0.86, jitter: 0.14, minGap: 0.045 });
    },
    crateBreak(distAtten = 1) {
      const a = Math.max(0.2, Math.min(1, distAtten));
      play('crash', { vol: 0.44 * a, rate: 1.18, jitter: 0.12, minGap: 0.04 });
      play('knock', { vol: 0.34 * a, rate: 0.78, jitter: 0.14, minGap: 0.04 });
    },
    potBreak(distAtten = 1) {
      const a = Math.max(0.2, Math.min(1, distAtten));
      play('clink', { vol: 0.36 * a, rate: 1.65, jitter: 0.16, minGap: 0.035 });
      play('pop', { vol: 0.24 * a, rate: 1.35, jitter: 0.14, minGap: 0.035 });
    },
    propSlide(isMetal = false) {
      play(isMetal ? 'metal' : 'knock', { vol: 0.14, rate: isMetal ? 0.68 : 0.72, jitter: 0.16, minGap: 0.13 });
    },

    // UI feedback
    uiClick() {
      play('click', { vol: 0.36, rate: 1.05, jitter: 0.06, minGap: 0.03 });
    },
    uiDeploy() {
      play('select', { vol: 0.46, rate: 0.96, jitter: 0.04, minGap: 0.05 });
      play('bell', { vol: 0.24, rate: 0.92, jitter: 0.02, minGap: 0.08 });
    },
  };

  return api;
})();
