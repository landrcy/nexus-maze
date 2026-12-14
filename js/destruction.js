/* ==========================================================================
   js/destruction.js — Immersive Pixel Explosions, Voronoi Shards & Decals
   Pure pixel-art discipline (zero blurry radial gradients or soft alpha):
   - Multi-stage clustered thermal pixel fireball & rising Bayer-dissolve smoke
   - Blinding jagged sunburst core flash + wall-bouncing glowing spark streaks
   - Slow rising hot embers drifting out of lingering smoke plumes
   - Organic trig-jittered Voronoi pixel shard slicing w/ 1px dark outlines
   - Settled shards & radial blast craters bake permanently onto chunk decals
   ========================================================================== */

window.NM = window.NM || {};

window.NM.Destruction = (() => {
  const OUTLINE = [28, 16, 26];
  const BAYER_4X4 = [
     0,  8,  2, 10,
    12,  4, 14,  6,
     3, 11,  1,  9,
    15,  7, 13,  5,
  ];

  // Thermal explosion palette (white-hot -> gold -> molten orange -> crimson -> soot -> ash)
  const FIRE_STAGES = [
    { core: '#fffef2', mid: '#fff0a4', edge: '#ffba38', out: '#4a1c1a' }, // Stage 0: White-hot ignition
    { core: '#fff4aa', mid: '#ffba38', edge: '#f05c22', out: '#3a161a' }, // Stage 1: Blazing fireball
    { core: '#ffae34', mid: '#e84824', edge: '#8a1e26', out: '#28121c' }, // Stage 2: Molten billow
    { core: '#cc3a28', mid: '#5a323e', edge: '#342232', out: '#1a121e' }, // Stage 3: Cooling flame -> smoke
    { core: '#46384c', mid: '#322638', edge: '#231a2a', out: '#150f1c' }, // Stage 4: Thick pixel smoke
    { core: '#342a3c', mid: '#251d2e', edge: '#1b1424', out: '#120d18' }, // Stage 5: Dissolving ash plume
  ];

  // Draw a crisp pixel-art thermal fireball / Bayer-dissolving smoke puff!
  function drawPixelPuff(ctx, cx, cy, r, stageIdx, dissolve) {
    const ir = Math.max(1, Math.round(r));
    const ix = Math.round(cx);
    const iy = Math.round(cy);
    const pal = FIRE_STAGES[Math.min(FIRE_STAGES.length - 1, stageIdx)];
    const r2 = (ir + 0.35) * (ir + 0.35);
    const inner2 = (ir * 0.48) * (ir * 0.48);
    const mid2 = (ir * 0.80) * (ir * 0.80);
    const out2 = (ir + 1.15) * (ir + 1.15);
    const isSmoke = stageIdx >= 4;

    for (let dy = -ir - 1; dy <= ir + 1; dy++) {
      const py = iy + dy;
      const bRow = ((py & 3) << 2);
      const dy2 = dy * dy;
      for (let dx = -ir - 1; dx <= ir + 1; dx++) {
        const d2 = dx * dx + dy2;
        if (d2 > out2) continue;
        const px = ix + dx;

        // Crisp 4x4 Bayer pixel erosion as smoke dissipates (zero smooth alpha!)
        if (dissolve > 0) {
          const threshold = (BAYER_4X4[bRow | (px & 3)] + 0.5) / 16;
          if (threshold < dissolve) continue;
        }

        if (d2 > r2) {
          if (!isSmoke || dissolve < 0.35) {
            ctx.fillStyle = pal.out;
            ctx.fillRect(px, py, 1, 1);
          }
          continue;
        }

        // Offset hot core slightly top-left for chunky 3D pixel volume!
        const cdx = dx + ir * 0.16;
        const cdy = dy + ir * 0.18;
        const cd2 = cdx * cdx + cdy * cdy;
        const check = ((px + py) & 1) === 0;

        if (cd2 < inner2) {
          ctx.fillStyle = pal.core;
        } else if (cd2 < mid2) {
          ctx.fillStyle = (cd2 > inner2 * 1.45 || !check) ? pal.mid : pal.core;
        } else {
          ctx.fillStyle = check ? pal.edge : pal.mid;
        }
        ctx.fillRect(px, py, 1, 1);
      }
    }
  }

  class DestructionEngine {
    constructor(maze) {
      this.maze = maze;
      this.shards = [];
      this.particles = [];
      this.shockwaves = [];
      this.plumes = [];
      this.streaks = [];
      this.embers = [];
      this.sunbursts = [];
    }

    clear() {
      this.shards.length = 0;
      this.particles.length = 0;
      this.shockwaves.length = 0;
      this.plumes.length = 0;
      this.streaks.length = 0;
      this.embers.length = 0;
      this.sunbursts.length = 0;
    }

    // Immersive multi-stage pure pixel-art explosion!
    // scale: 0.65 (Enemy Tank) | 1.0 (TNT Walker) | 1.15 (TNT Barrel)
    spawnPixelExplosion(wx, wy, scale = 1.0) {
      const s = Math.max(0.45, scale);

      // 1) Frame-0 blinding jagged sunburst star flash!
      this.sunbursts.push({
        x: wx,
        y: wy,
        r: Math.round(22 * s),
        life: 0.085,
        maxLife: 0.085,
        rot: Math.random() * Math.PI,
      });

      // 2) Dual crisp pixel shockwaves (inner hot ring + outer blast ring)
      this.spawnShockwave(wx, wy, Math.round(58 * s), '#ffbc48', 0.28);
      this.spawnShockwave(wx, wy, Math.round(36 * s), '#fff6d0', 0.18);

      // 3) Multi-cluster expanding fireball -> billow -> lingering Bayer-dissolve smoke!
      // Core fireball
      this.plumes.push({
        x: wx,
        y: wy,
        vx: 0,
        vy: -3,
        delay: 0,
        age: 0,
        life: 0.85 + Math.random() * 0.25,
        startR: 6 * s,
        maxR: 18 * s,
        isSmokeHeavy: false,
      });

      // Ring of rolling fireballs bursting outward into corridors
      const puffCount = Math.round(9 + s * 5);
      for (let i = 0; i < puffCount; i++) {
        const a = (i / puffCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
        const speed = (28 + Math.random() * 64) * s;
        const dist0 = (3 + Math.random() * 7) * s;
        const isOuterSmoke = i % 3 === 0;
        this.plumes.push({
          x: wx + Math.cos(a) * dist0,
          y: wy + Math.sin(a) * dist0,
          vx: Math.cos(a) * speed,
          vy: Math.sin(a) * speed,
          delay: Math.random() * 0.075,
          age: 0,
          life: (isOuterSmoke ? 1.05 : 0.68) + Math.random() * 0.42,
          startR: (3.5 + Math.random() * 3) * s,
          maxR: (9.0 + Math.random() * 6.5) * s,
          isSmokeHeavy: isOuterSmoke,
        });
      }

      // 4) Wall-bouncing streaking incandescent sparks!
      const streakCount = Math.round(14 + s * 8);
      const streakCols = ['#fffef0', '#ffe066', '#ff9436', '#ff5430'];
      for (let i = 0; i < streakCount; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = (120 + Math.random() * 190) * s;
        this.streaks.push({
          x: wx,
          y: wy,
          px: wx,
          py: wy,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          life: 0.16 + Math.random() * 0.26,
          maxLife: 0.42,
          color: streakCols[i % streakCols.length],
        });
      }

      // 5) Slow drifting glowing embers hovering out of the charred smoke cloud!
      const emberCount = Math.round(10 + s * 6);
      for (let i = 0; i < emberCount; i++) {
        const a = Math.random() * Math.PI * 2;
        const dist = Math.random() * 16 * s;
        this.embers.push({
          x: wx + Math.cos(a) * dist,
          y: wy + Math.sin(a) * dist,
          vx: (Math.random() - 0.5) * 18,
          vy: -8 - Math.random() * 18,
          phase: Math.random() * Math.PI * 2,
          life: 0.7 + Math.random() * 0.9,
          maxLife: 1.6,
        });
      }

      // 6) Deep multi-layered radial scorch crater baked permanently onto maze floor!
      this.stampScorch(wx, wy, Math.round(24 * s));
    }

    // Slice any pixel-art sprite canvas into organic Voronoi shards in world coordinates!
    shatterSprite(srcCanvas, wx, wy, baseVx = 0, baseVy = 0, burstSpeed = 95, numPieces = 6, bounceFn = null) {
      if (!srcCanvas) return;
      const sw = srcCanvas.width;
      const sh = srcCanvas.height;
      const sctx = srcCanvas.getContext('2d');
      const src = sctx.getImageData(0, 0, sw, sh).data;

      const seeds = [];
      for (let i = 0; i < numPieces; i++) {
        const a = (i / numPieces) * Math.PI * 2 + Math.random() * 0.7;
        const rad = Math.min(sw, sh) * (0.18 + Math.random() * 0.22);
        seeds.push({
          x: sw * 0.5 + Math.cos(a) * rad,
          y: sh * 0.5 + Math.sin(a) * rad,
          pixels: [],
          sumX: 0,
          sumY: 0,
        });
      }

      const owner = new Int8Array(sw * sh);
      owner.fill(-1);

      for (let y = 0; y < sh; y++) {
        for (let x = 0; x < sw; x++) {
          const idx = y * sw + x;
          if (src[(idx << 2) + 3] < 40) continue;
          const jx = x + Math.sin(y * 0.9 + x * 0.4) * 1.4;
          const jy = y + Math.cos(x * 0.8 - y * 0.5) * 1.4;
          let best = 0;
          let bestD = 1e9;
          for (let s = 0; s < seeds.length; s++) {
            const dx = jx - seeds[s].x;
            const dy = jy - seeds[s].y;
            const d = dx * dx + dy * dy;
            if (d < bestD) { bestD = d; best = s; }
          }
          owner[idx] = best;
          seeds[best].pixels.push(idx);
          seeds[best].sumX += x;
          seeds[best].sumY += y;
        }
      }

      const halfW = sw * 0.5;
      const halfH = sh * 0.5;

      for (let s = 0; s < seeds.length; s++) {
        const sd = seeds[s];
        if (sd.pixels.length < 3) continue;

        let minX = sw, maxX = 0, minY = sh, maxY = 0;
        for (let k = 0; k < sd.pixels.length; k++) {
          const p = sd.pixels[k];
          const px = p % sw;
          const py = (p / sw) | 0;
          if (px < minX) minX = px;
          if (px > maxX) maxX = px;
          if (py < minY) minY = py;
          if (py > maxY) maxY = py;
        }

        const pw = maxX - minX + 3;
        const ph = maxY - minY + 3;
        const pieceCanvas = document.createElement('canvas');
        pieceCanvas.width = pw;
        pieceCanvas.height = ph;
        const pctx = pieceCanvas.getContext('2d');
        const pimg = pctx.createImageData(pw, ph);
        const pdata = pimg.data;

        for (let k = 0; k < sd.pixels.length; k++) {
          const p = sd.pixels[k];
          const px = p % sw;
          const py = (p / sw) | 0;

          const border =
            (px > 0 && owner[p - 1] !== s && owner[p - 1] !== -1) ||
            (px < sw - 1 && owner[p + 1] !== s && owner[p + 1] !== -1) ||
            (py > 0 && owner[p - sw] !== s && owner[p - sw] !== -1) ||
            (py < sh - 1 && owner[p + sw] !== s && owner[p + sw] !== -1);

          const dstIdx = ((py - minY + 1) * pw + (px - minX + 1)) << 2;
          if (border) {
            pdata[dstIdx] = OUTLINE[0];
            pdata[dstIdx + 1] = OUTLINE[1];
            pdata[dstIdx + 2] = OUTLINE[2];
            pdata[dstIdx + 3] = 255;
          } else {
            const si = p << 2;
            pdata[dstIdx] = src[si];
            pdata[dstIdx + 1] = src[si + 1];
            pdata[dstIdx + 2] = src[si + 2];
            pdata[dstIdx + 3] = src[si + 3];
          }
        }
        pctx.putImageData(pimg, 0, 0);

        const comX = sd.sumX / sd.pixels.length;
        const comY = sd.sumY / sd.pixels.length;
        const ox = comX - halfW;
        const oy = comY - halfH;
        const dirA = Math.atan2(oy, ox) + (Math.random() - 0.5) * 0.6;
        const spd = burstSpeed * (0.55 + Math.random() * 0.85);

        this.shards.push({
          canvas: pieceCanvas,
          x: wx + ox,
          y: wy + oy,
          z: 3 + Math.random() * 5,
          vx: baseVx * 0.65 + Math.cos(dirA) * spd,
          vy: baseVy * 0.65 + Math.sin(dirA) * spd,
          vz: 44 + Math.random() * 70,
          angle: (Math.random() - 0.5) * 0.5,
          omega: (Math.random() - 0.5) * 14,
          age: 0,
          onBounce: bounceFn,
        });
      }
    }

    // Stamp a radial charred blast crater onto the infinite maze chunk floor
    stampScorch(wx, wy, radius) {
      const r = Math.max(4, Math.round(radius));
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const d = Math.hypot(dx, dy);
          if (d > r) continue;
          const px = Math.round(wx + dx);
          const py = Math.round(wy + dy);
          if (this.maze.isWorldWall(px, py)) continue;
          const ang = Math.atan2(dy, dx);
          // Starburst blast streak modulation around crater rim!
          const rayNoise = Math.sin(ang * 7 + wx * 0.1) * 0.12 + Math.cos(ang * 11 - wy * 0.1) * 0.08;
          const t = d / r + rayNoise;
          let style = null;
          if (t < 0.44) style = 'rgba(14, 9, 18, 0.66)';
          else if (t < 0.78 && (((px + py) & 1) === 0)) style = 'rgba(28, 18, 28, 0.52)';
          else if (t < 1.0 && (((px) & 1) === 0 && ((py) & 1) === 0)) style = 'rgba(92, 46, 28, 0.40)';
          if (style) {
            const tgt = this.maze.getDecalTarget(px, py);
            tgt.ctx.fillStyle = style;
            tgt.ctx.fillRect(Math.floor(tgt.lx), Math.floor(tgt.ly), 1, 1);
          }
        }
      }
    }

    stampIchor(wx, wy, radius, color = 'rgba(104, 52, 138, 0.45)') {
      const r = Math.max(3, Math.round(radius));
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const d = Math.hypot(dx, dy);
          if (d > r) continue;
          const px = Math.round(wx + dx);
          const py = Math.round(wy + dy);
          if (this.maze.isWorldWall(px, py)) continue;
          if (d < r * 0.65 || (((px * 3 + py * 7) & 3) === 0)) {
            const tgt = this.maze.getDecalTarget(px, py);
            tgt.ctx.fillStyle = color;
            tgt.ctx.fillRect(Math.floor(tgt.lx), Math.floor(tgt.ly), 1, 1);
          }
        }
      }
    }

    stampTread(wx, wy, angle, tint = 'rgba(16, 12, 24, 0.28)') {
      const spread = 7;
      const perpX = -Math.sin(angle) * spread;
      const perpY = Math.cos(angle) * spread;
      for (const s of [-1, 1]) {
        const px = Math.round(wx + perpX * s);
        const py = Math.round(wy + perpY * s);
        if (this.maze.isWorldWall(px, py)) continue;
        const tgt = this.maze.getDecalTarget(px, py);
        tgt.ctx.fillStyle = tint;
        tgt.ctx.fillRect(Math.floor(tgt.lx), Math.floor(tgt.ly), 2, 2);
      }
    }

    spawnShockwave(wx, wy, maxRadius, color = '#ffbc54', life = 0.28) {
      this.shockwaves.push({ x: wx, y: wy, r: 4, maxR: maxRadius, color, life, maxLife: life });
    }

    spawnBurst(wx, wy, count, colors, speedMin = 30, speedMax = 125, lifeMin = 0.16, lifeMax = 0.52, size = 2) {
      for (let i = 0; i < count; i++) {
        const a = Math.random() * Math.PI * 2;
        const spd = speedMin + Math.random() * (speedMax - speedMin);
        this.particles.push({
          x: wx,
          y: wy,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          life: lifeMin + Math.random() * (lifeMax - lifeMin),
          maxLife: lifeMax,
          color: colors[i % colors.length],
          size: Math.random() < 0.42 ? Math.max(1, size - 1) : size,
          drag: 0.90,
        });
      }
    }

    spawnCasing(wx, wy, turretAngle) {
      const ejectA = turretAngle + Math.PI * 0.55 + (Math.random() - 0.5) * 0.35;
      const spd = 34 + Math.random() * 24;
      this.particles.push({
        x: wx,
        y: wy,
        vx: Math.cos(ejectA) * spd,
        vy: Math.sin(ejectA) * spd,
        life: 0.42,
        maxLife: 0.42,
        color: '#f2c85b',
        size: 2,
        drag: 0.88,
      });
    }

    update(dt) {
      // 1) Sunbursts
      for (let i = this.sunbursts.length - 1; i >= 0; i--) {
        this.sunbursts[i].life -= dt;
        if (this.sunbursts[i].life <= 0) this.sunbursts.splice(i, 1);
      }

      // 2) Fireball / smoke plumes
      for (let i = this.plumes.length - 1; i >= 0; i--) {
        const pl = this.plumes[i];
        if (pl.delay > 0) {
          pl.delay -= dt;
          continue;
        }
        pl.age += dt;
        if (pl.age >= pl.life) {
          this.plumes.splice(i, 1);
          continue;
        }
        const nx = pl.x + pl.vx * dt;
        const ny = pl.y + pl.vy * dt;
        if (this.maze.isWorldWall(nx, ny)) {
          pl.vx *= -0.3;
          pl.vy *= -0.3;
        } else {
          pl.x = nx;
          pl.y = ny;
        }
        const drag = Math.pow(0.08, dt);
        pl.vx *= drag;
        pl.vy *= drag;
        // Subtle rising smoke buoyancy in later stages
        if (pl.age / pl.life > 0.42) {
          pl.y -= 8 * dt;
        }
      }

      // 3) Wall-bouncing hot spark streaks
      for (let i = this.streaks.length - 1; i >= 0; i--) {
        const st = this.streaks[i];
        st.life -= dt;
        if (st.life <= 0) {
          this.streaks.splice(i, 1);
          continue;
        }
        st.px = st.x;
        st.py = st.y;
        const nx = st.x + st.vx * dt;
        const ny = st.y + st.vy * dt;
        if (this.maze.isWorldWall(nx, ny)) {
          if (!this.maze.isWorldWall(st.x, ny)) st.vx = -st.vx * 0.55;
          else if (!this.maze.isWorldWall(nx, st.y)) st.vy = -st.vy * 0.55;
          else { st.vx *= -0.5; st.vy *= -0.5; }
        } else {
          st.x = nx;
          st.y = ny;
        }
        const damp = Math.pow(0.16, dt);
        st.vx *= damp;
        st.vy *= damp;
      }

      // 4) Drifting hot embers
      for (let i = this.embers.length - 1; i >= 0; i--) {
        const em = this.embers[i];
        em.life -= dt;
        if (em.life <= 0) {
          this.embers.splice(i, 1);
          continue;
        }
        em.phase += dt * 7;
        em.x += (em.vx + Math.sin(em.phase) * 14) * dt;
        em.y += em.vy * dt;
        em.vx *= Math.pow(0.4, dt);
      }

      // 5) Tumbling Voronoi shards -> bake permanently onto chunk decalCanvas at rest!
      for (let i = this.shards.length - 1; i >= 0; i--) {
        const s = this.shards[i];
        s.age += dt;
        const prevX = s.x;
        const prevY = s.y;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.angle += s.omega * dt;

        if (this.maze.isWorldWall(s.x, s.y)) {
          if (!this.maze.isWorldWall(prevX, s.y)) {
            s.x = prevX;
            s.vx = -s.vx * 0.55;
          } else if (!this.maze.isWorldWall(s.x, prevY)) {
            s.y = prevY;
            s.vy = -s.vy * 0.55;
          } else {
            s.x = prevX;
            s.y = prevY;
            s.vx = -s.vx * 0.5;
            s.vy = -s.vy * 0.5;
          }
        }

        s.vz -= 290 * dt;
        s.z += s.vz * dt;
        if (s.z <= 0) {
          s.z = 0;
          if (Math.abs(s.vz) > 26) {
            s.vz = -s.vz * 0.42;
            s.vx *= 0.72;
            s.vy *= 0.72;
            s.omega *= 0.65;
            if (s.onBounce) s.onBounce(Math.abs(s.vz));
          } else {
            s.vz = 0;
            s.vx *= Math.pow(0.06, dt);
            s.vy *= Math.pow(0.06, dt);
            s.omega *= Math.pow(0.04, dt);
          }
        } else {
          s.vx *= Math.pow(0.45, dt);
          s.vy *= Math.pow(0.45, dt);
        }

        const speedSq = s.vx * s.vx + s.vy * s.vy;
        if (s.z === 0 && speedSq < 18 && Math.abs(s.omega) < 0.8 && s.age > 0.25) {
          if (!this.maze.isWorldWall(s.x, s.y)) {
            const tgt = this.maze.getDecalTarget(s.x, s.y);
            const dctx = tgt.ctx;
            dctx.save();
            dctx.imageSmoothingEnabled = false;
            dctx.globalAlpha = 0.78;
            dctx.translate(Math.round(tgt.lx), Math.round(tgt.ly));
            dctx.rotate(s.angle);
            dctx.drawImage(s.canvas, -(s.canvas.width >> 1), -(s.canvas.height >> 1));
            dctx.restore();
          }
          this.shards.splice(i, 1);
        } else if (s.age > 4.0) {
          this.shards.splice(i, 1);
        }
      }

      // 6) Crisp pixel particles
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
          continue;
        }
        const nx = p.x + p.vx * dt;
        const ny = p.y + p.vy * dt;
        if (this.maze.isWorldWall(nx, ny)) {
          p.vx *= -0.45;
          p.vy *= -0.45;
        } else {
          p.x = nx;
          p.y = ny;
        }
        const damp = Math.pow(p.drag, dt * 60);
        p.vx *= damp;
        p.vy *= damp;
      }

      // 7) Pixel shockwave rings
      for (let i = this.shockwaves.length - 1; i >= 0; i--) {
        const sw = this.shockwaves[i];
        sw.life -= dt;
        if (sw.life <= 0) {
          this.shockwaves.splice(i, 1);
          continue;
        }
        const t = 1 - sw.life / sw.maxLife;
        sw.r = 4 + (sw.maxR - 4) * (1 - (1 - t) * (1 - t));
      }
    }

    // Render Voronoi shards, shockwaves, thermal fireball/smoke plumes, streaks & sunbursts!
    renderWorld(ctx, camX, camY, viewW, viewH) {
      ctx.imageSmoothingEnabled = false;

      // 1) Pixel shockwaves
      for (let i = 0; i < this.shockwaves.length; i++) {
        const sw = this.shockwaves[i];
        const sx = Math.round(sw.x - camX);
        const sy = Math.round(sw.y - camY);
        const r = Math.round(sw.r);
        if (sx + r < 0 || sx - r > viewW || sy + r < 0 || sy - r > viewH) continue;
        ctx.fillStyle = sw.color;
        const steps = Math.max(24, Math.round(r * 2.6));
        for (let k = 0; k < steps; k++) {
          const a = (k / steps) * Math.PI * 2;
          ctx.fillRect(Math.round(sx + Math.cos(a) * r), Math.round(sy + Math.sin(a) * r), 2, 2);
        }
      }

      // 2) Tumbling Voronoi debris shards
      for (let i = 0; i < this.shards.length; i++) {
        const s = this.shards[i];
        const sx = s.x - camX;
        const sy = s.y - camY;
        if (sx < -24 || sx > viewW + 24 || sy < -24 || sy > viewH + 24) continue;
        if (s.z > 0.8) {
          ctx.fillStyle = 'rgba(12, 8, 22, 0.36)';
          ctx.fillRect(Math.round(sx - 2), Math.round(sy + 1), 4, 2);
        }
        ctx.save();
        ctx.translate(Math.round(sx), Math.round(sy - s.z));
        ctx.rotate(s.angle);
        ctx.drawImage(s.canvas, -(s.canvas.width >> 1), -(s.canvas.height >> 1));
        ctx.restore();
      }

      // 3) Crisp pixel particles (sparks, wood chips, casings)
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        const sx = p.x - camX;
        const sy = p.y - camY;
        if (sx < -4 || sx > viewW + 4 || sy < -4 || sy > viewH + 4) continue;
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(sx - p.size * 0.5), Math.round(sy - p.size * 0.5), p.size, p.size);
      }

      // 4) Clustered Thermal Fireball & Bayer-Dissolving Smoke Plumes (smoke behind hot cores!)
      // Pass A: Cooler smoke plumes (stages 3..5)
      for (let pass = 0; pass < 2; pass++) {
        for (let i = 0; i < this.plumes.length; i++) {
          const pl = this.plumes[i];
          if (pl.delay > 0) continue;
          const sx = pl.x - camX;
          const sy = pl.y - camY;
          if (sx < -30 || sx > viewW + 30 || sy < -30 || sy > viewH + 30) continue;

          const t = Math.min(1, pl.age / pl.life);
          const stageFloat = pl.isSmokeHeavy ? (1.6 + t * 4.4) : (t * 5.8);
          const stageIdx = Math.min(5, Math.floor(stageFloat));
          const isHot = stageIdx <= 2;
          if ((pass === 0 && isHot) || (pass === 1 && !isHot)) continue;

          // Rapid expansion early, gentle billow shrink late
          const grow = t < 0.25 ? (t / 0.25) : 1 - (t - 0.25) * 0.22;
          const r = pl.startR + (pl.maxR - pl.startR) * grow;
          const dissolve = t > 0.58 ? ((t - 0.58) / 0.42) : 0;
          drawPixelPuff(ctx, sx, sy, r, stageIdx, dissolve);
        }
      }

      // 5) Wall-bouncing streaking hot sparks (pixel Bresenham streaks!)
      for (let i = 0; i < this.streaks.length; i++) {
        const st = this.streaks[i];
        const sx = Math.round(st.x - camX);
        const sy = Math.round(st.y - camY);
        if (sx < -8 || sx > viewW + 8 || sy < -8 || sy > viewH + 8) continue;
        const dx = st.x - st.px;
        const dy = st.y - st.py;
        ctx.fillStyle = st.color;
        ctx.fillRect(sx, sy, 2, 2);
        ctx.fillStyle = '#ff842c';
        ctx.fillRect(Math.round(sx - dx * 0.7), Math.round(sy - dy * 0.7), 1, 1);
        ctx.fillRect(Math.round(sx - dx * 1.4), Math.round(sy - dy * 1.4), 1, 1);
      }

      // 6) Blinding Frame-0 Jagged Pixel Sunburst Core!
      for (let i = 0; i < this.sunbursts.length; i++) {
        const sb = this.sunbursts[i];
        const sx = Math.round(sb.x - camX);
        const sy = Math.round(sb.y - camY);
        const k = sb.life / sb.maxLife;
        const r = Math.round(sb.r * (0.65 + 0.45 * k));
        // 8 jagged star spikes
        for (let ray = 0; ray < 8; ray++) {
          const a = sb.rot + (ray / 8) * Math.PI * 2;
          const len = (ray & 1) ? r * 0.72 : r * 1.25;
          const c = Math.cos(a);
          const s = Math.sin(a);
          for (let d = 2; d <= len; d += 2) {
            ctx.fillStyle = d < len * 0.45 ? '#ffffff' : (d < len * 0.78 ? '#fff09c' : '#ff9834');
            ctx.fillRect(Math.round(sx + c * d) - 1, Math.round(sy + s * d) - 1, 2, 2);
          }
        }
        drawPixelPuff(ctx, sx, sy, Math.max(4, r * 0.55), 0, 0);
      }

      // 7) Slow rising hot embers drifting out of lingering smoke
      for (let i = 0; i < this.embers.length; i++) {
        const em = this.embers[i];
        const sx = Math.round(em.x - camX);
        const sy = Math.round(em.y - camY);
        if (sx < -4 || sx > viewW + 4 || sy < -4 || sy > viewH + 4) continue;
        const blink = (Math.floor(em.phase * 2) & 1) === 0;
        ctx.fillStyle = blink ? '#ffdc64' : '#ff682c';
        ctx.fillRect(sx, sy, 1, 1);
      }
    }
  }

  return { DestructionEngine };
})();
