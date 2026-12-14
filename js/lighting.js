/* ==========================================================================
   js/lighting.js — World-Locked 4×4 Bayer-Dithered Dynamic Lighting Engine
   Exact Nexus Tank Remastered lighting aesthetic, world-grid locked so the
   4×4 Bayer dither pattern NEVER swims, boils, or shimmers as the camera
   scrolls across the infinite maze!
   - Crisp 2×2 pixel Bayer ordered dither stepping (zero blurry gradients)
   - Dual-channel additive light buffers (warm amber + cool cyan)
   - Directional tank turret headlamp beam (sweeps corridors as you aim!)
   - World-space normal-map light sampling for every unit & prop sprite
   ========================================================================== */

window.NM = window.NM || {};

window.NM.Lighting = (() => {
  const BAYER_4X4 = new Uint8Array([
     0,  8,  2, 10,
    12,  4, 14,  6,
     3, 11,  1,  9,
    15,  7, 13,  5,
  ]);

  const STEP = 2;

  class LightingEngine {
    constructor(width, height) {
      this.w = width;
      this.h = height;
      // +1 cell padding so world-locked sub-step alignment covers 100% of viewport
      this.gw = Math.ceil(width / STEP) + 1;
      this.gh = Math.ceil(height / STEP) + 1;
      this.len = this.gw * this.gh;

      this.lightBuf = new Float32Array(this.len);
      this.warmBuf = new Float32Array(this.len);
      this.coolBuf = new Float32Array(this.len);

      this.canvas = document.createElement('canvas');
      this.canvas.width = this.gw;
      this.canvas.height = this.gh;
      this.ctx = this.canvas.getContext('2d', { willReadFrequently: false });
      this.img = this.ctx.createImageData(this.gw, this.gh);

      this.duskMode = true;
      this.camX = 0;
      this.camY = 0;
      this.cellOffX = 0;
      this.cellOffY = 0;
      this.gridOriginX = 0;
      this.gridOriginY = 0;
      this.lights = [];
    }

    beginFrame(camX, camY) {
      this.camX = camX;
      this.camY = camY;
      // Lock 2x2 lighting grid strictly to world STEP multiples -> ZERO shimmer!
      this.cellOffX = Math.floor(camX / STEP);
      this.cellOffY = Math.floor(camY / STEP);
      this.gridOriginX = this.cellOffX * STEP;
      this.gridOriginY = this.cellOffY * STEP;
      this.lights.length = 0;

      const ambient = this.duskMode ? 0.24 : 0.72;
      this.lightBuf.fill(ambient);
      this.warmBuf.fill(0);
      this.coolBuf.fill(0);
    }

    // Add an omnidirectional point light in WORLD coordinates
    addLight(wx, wy, radius, intensity, channel = 'warm') {
      if (intensity <= 0.01 || radius <= 2) return;
      this.lights.push({ x: wx, y: wy, r: radius, intensity, channel });

      const sx = wx - this.gridOriginX;
      const sy = wy - this.gridOriginY;
      if (sx + radius < 0 || sx - radius > this.gw * STEP || sy + radius < 0 || sy - radius > this.gh * STEP) {
        return;
      }

      const cx = sx / STEP;
      const cy = sy / STEP;
      const r = radius / STEP;
      const x0 = Math.max(0, Math.floor(cx - r));
      const x1 = Math.min(this.gw - 1, Math.ceil(cx + r));
      const y0 = Math.max(0, Math.floor(cy - r));
      const y1 = Math.min(this.gh - 1, Math.ceil(cy + r));
      const r2 = r * r;
      const invR = 1 / r;
      const gw = this.gw;
      const lBuf = this.lightBuf;
      const cBuf = channel === 'cool' ? this.coolBuf : this.warmBuf;
      const tintMul = channel === 'cool' ? 0.74 : 0.76;

      for (let py = y0; py <= y1; py++) {
        const dy = py - cy;
        const dy2 = dy * dy;
        const row = py * gw;
        for (let px = x0; px <= x1; px++) {
          const dx = px - cx;
          const d2 = dx * dx + dy2;
          if (d2 >= r2) continue;
          const t = 1 - Math.sqrt(d2) * invR;
          const fall = t * t;
          const idx = row + px;
          lBuf[idx] += fall * intensity;
          cBuf[idx] += fall * intensity * tintMul;
        }
      }
    }

    // Add a crisp directional tank headlamp cone in WORLD coordinates!
    addConeLight(wx, wy, angle, halfSpreadRad, radius, intensity, channel = 'cool') {
      if (intensity <= 0.01 || radius <= 4) return;
      const dirX = Math.cos(angle);
      const dirY = Math.sin(angle);
      this.lights.push({
        x: wx + dirX * 26,
        y: wy + dirY * 26,
        r: radius * 0.9,
        intensity: intensity * 0.85,
        channel,
      });

      const sx = wx - this.gridOriginX;
      const sy = wy - this.gridOriginY;
      const cx = sx / STEP;
      const cy = sy / STEP;
      const r = radius / STEP;
      const x0 = Math.max(0, Math.floor(cx - r));
      const x1 = Math.min(this.gw - 1, Math.ceil(cx + r));
      const y0 = Math.max(0, Math.floor(cy - r));
      const y1 = Math.min(this.gh - 1, Math.ceil(cy + r));
      const r2 = r * r;
      const invR = 1 / r;
      const minDot = Math.cos(halfSpreadRad);
      const invConeSpan = 1 / Math.max(0.05, 1 - minDot);

      const gw = this.gw;
      const lBuf = this.lightBuf;
      const cBuf = channel === 'cool' ? this.coolBuf : this.warmBuf;
      const tintMul = channel === 'cool' ? 0.40 : 0.56;

      for (let py = y0; py <= y1; py++) {
        const dy = py - cy;
        const dy2 = dy * dy;
        const row = py * gw;
        for (let px = x0; px <= x1; px++) {
          const dx = px - cx;
          const d2 = dx * dx + dy2;
          if (d2 >= r2 || d2 < 0.25) continue;
          const dist = Math.sqrt(d2);
          const dot = (dx * dirX + dy * dirY) / dist;
          if (dot <= minDot) continue;

          const radial = 1 - dist * invR;
          const angular = Math.min(1, (dot - minDot) * invConeSpan * 1.45);
          const fall = radial * (0.4 + 0.6 * radial) * angular;
          const idx = row + px;
          lBuf[idx] += fall * intensity;
          cBuf[idx] += fall * intensity * tintMul;
        }
      }
    }

    // Sample world light vector for normal-mapped sprites at world (wx, wy)
    sampleSpriteLight(wx, wy) {
      let lx = -0.18;
      let ly = -0.62;
      let lz = 0.76;
      let weightSum = this.duskMode ? 0.55 : 1.05;
      lx *= weightSum;
      ly *= weightSum;
      lz *= weightSum;

      let strongest = this.duskMode ? 0.62 : 0.96;
      const list = this.lights;
      for (let i = 0; i < list.length; i++) {
        const lt = list[i];
        const dx = lt.x - wx;
        const dy = lt.y - wy;
        const d2 = dx * dx + dy * dy;
        const maxR = lt.r * 1.45;
        if (d2 > maxR * maxR) continue;
        const dist = Math.sqrt(d2) || 1;
        const fall = Math.max(0, 1 - dist / maxR);
        const w = fall * fall * lt.intensity * 1.4;
        if (w < 0.04) continue;
        const inv = 1 / Math.hypot(dx, dy, 48);
        lx += dx * inv * w;
        ly += dy * inv * w;
        lz += 48 * inv * w;
        weightSum += w;
        strongest += w * 0.55;
      }

      const len = Math.hypot(lx, ly, lz) || 1;
      return {
        lx: lx / len,
        ly: ly / len,
        lz: lz / len,
        intensity: Math.min(1.35, Math.max(0.48, strongest)),
      };
    }

    // Render world-locked 4×4 Bayer-dithered darkness + stepped glow
    renderOverlay(ctx, alertFlash = 0) {
      const { gw, gh, lightBuf, warmBuf, coolBuf, cellOffX, cellOffY } = this;
      const data = this.img.data;
      const maxDarkAlpha = this.duskMode ? 194 : 64;

      for (let y = 0; y < gh; y++) {
        const row = y * gw;
        const bRow = ((y + cellOffY) & 3) << 2;
        for (let x = 0; x < gw; x++) {
          const idx = row + x;
          const bayer = (BAYER_4X4[bRow | ((x + cellOffX) & 3)] + 0.5) / 16;

          const l = lightBuf[idx];
          const warm = warmBuf[idx];
          const cool = coolBuf[idx];
          const o = idx << 2;

          // Stepped additive pixel glow (cool cyan headlamp/shots or warm amber fire/blasts)
          const glowStrength = Math.max(warm, cool);
          if (glowStrength > 0.34 && l > 0.55) {
            const gLevel = Math.min(1, (glowStrength - 0.28) * 0.92);
            const steps = Math.floor(gLevel * 3 + bayer);
            if (steps >= 1) {
              const a = steps === 1 ? 24 : steps === 2 ? 48 : 74;
              if (cool >= warm) {
                data[o] = 56;
                data[o + 1] = 220;
                data[o + 2] = 255;
                data[o + 3] = a;
              } else {
                data[o] = 255;
                data[o + 1] = 178;
                data[o + 2] = 74;
                data[o + 3] = a;
              }
              continue;
            }
          }

          // Crisp 4-level world-locked Bayer-dithered darkness (#090612)
          const darkness = Math.max(0, Math.min(1, 1 - l));
          const level = Math.floor(darkness * 4 + bayer);
          if (level <= 0) {
            data[o + 3] = 0;
          } else {
            const stepped = Math.min(4, level) * 0.25;
            data[o] = 9 + Math.round(alertFlash * 28);
            data[o + 1] = 6;
            data[o + 2] = 18;
            data[o + 3] = Math.round(stepped * maxDarkAlpha);
          }
        }
      }

      this.ctx.putImageData(this.img, 0, 0);
      ctx.imageSmoothingEnabled = false;
      ctx.drawImage(
        this.canvas,
        this.gridOriginX - this.camX,
        this.gridOriginY - this.camY,
        this.gw * STEP,
        this.gh * STEP
      );
    }

    drawPixelShadow(ctx, sx, sy, rx, ry, light) {
      const offX = Math.round(-(light ? light.lx : -0.2) * 3.5);
      const offY = Math.round(ry * 0.55 + 2);
      const cx = Math.round(sx + offX);
      const cy = Math.round(sy + offY);
      const irx = Math.max(2, Math.round(rx));
      const iry = Math.max(1, Math.round(ry * 0.48));
      ctx.fillStyle = 'rgba(12, 8, 22, 0.46)';
      for (let dy = -iry; dy <= iry; dy++) {
        const span = Math.round(irx * Math.sqrt(Math.max(0, 1 - (dy * dy) / ((iry + 0.5) * (iry + 0.5)))));
        if (span > 0) {
          ctx.fillRect(cx - span, cy + dy, span * 2, 1);
        }
      }
    }
  }

  return { LightingEngine, BAYER_4X4 };
})();
