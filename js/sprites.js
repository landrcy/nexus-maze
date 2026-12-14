/* ==========================================================================
   js/sprites.js — Procedural 3D Normal-Mapped Pixel-Art Sprite Engine
   Inherits exact Nexus Tank Remastered visual craft:
   - Local-space Blinn-Phong lighting transform (toLocalLight)
   - Ordered 2×2 checkerboard ramp shading (pickDitheredRamp)
   - Quantized LRU offscreen light caching (cacheGetOrSet)
   - 1px dark tinted ink outlines (never pure flat #000000)
   - Bespoke animated normal-mapped sprites for:
     1) Player Emerald Tank (Hull + Turret)
     2) Enemy Tank (Crimson Ironclad Hull + Optic Turret)
     3) TNT Walker (Chunky "TNT" Dynamite Crate + Sizzling Fuse + 4 Walking Legs)
     4) Stalker Spider (8-Legged Articulated Skittering Arachnid + 4 Glowing Eyes)
   ========================================================================== */

window.NM = window.NM || {};

window.NM.Sprites = (() => {
  const RAMPS = {
    emerald: {
      stops: [[18, 74, 38], [28, 128, 52], [54, 188, 72], [116, 232, 108], [198, 252, 184]],
      outline: [16, 36, 24],
    },
    crimson: {
      stops: [[92, 18, 30], [148, 28, 42], [204, 48, 52], [244, 92, 74], [255, 174, 146]],
      outline: [36, 14, 22],
    },
    tntRed: {
      stops: [[116, 20, 24], [176, 32, 34], [228, 52, 42], [252, 106, 74], [255, 186, 144]],
      outline: [38, 14, 18],
    },
    tntFlash: {
      stops: [[196, 86, 24], [240, 142, 38], [255, 202, 78], [255, 242, 166], [255, 255, 244]],
      outline: [54, 24, 14],
    },
    spiderChitin: {
      stops: [[20, 16, 30], [38, 28, 56], [64, 46, 92], [106, 78, 146], [174, 148, 214]],
      outline: [11, 8, 18],
    },
    steel: {
      stops: [[34, 39, 54], [60, 68, 90], [94, 106, 134], [142, 156, 186], [206, 218, 240]],
      outline: [18, 18, 30],
    },
    darkSteel: {
      stops: [[22, 24, 34], [38, 42, 56], [58, 64, 84], [92, 100, 124], [142, 152, 178]],
      outline: [14, 14, 22],
    },
    brass: {
      stops: [[96, 62, 26], [150, 104, 42], [206, 156, 66], [248, 212, 118], [255, 246, 198]],
      outline: [28, 18, 22],
    },
    amberWall: {
      stops: [[92, 48, 20], [142, 78, 28], [192, 116, 38], [232, 156, 56], [255, 204, 106]],
      outline: [34, 18, 22],
    },
    nexusCyan: {
      stops: [[16, 74, 108], [24, 134, 174], [52, 204, 236], [138, 244, 255], [234, 254, 255]],
      outline: [14, 28, 46],
    },
    bone: {
      stops: [[132, 120, 112], [178, 166, 154], [218, 208, 194], [242, 236, 222], [255, 252, 244]],
      outline: [30, 20, 24],
    },
    gold: {
      stops: [[124, 78, 20], [182, 122, 32], [236, 176, 52], [255, 220, 102], [255, 248, 204]],
      outline: [34, 20, 18],
    },
    healerJade: {
      stops: [[18, 84, 58], [30, 138, 92], [58, 198, 136], [126, 242, 184], [214, 255, 232]],
      outline: [14, 30, 24],
    },
    crateWood: {
      stops: [[72, 42, 24], [112, 68, 36], [156, 98, 52], [198, 136, 74], [234, 186, 118]],
      outline: [28, 16, 18],
    },
    ceramic: {
      stops: [[112, 74, 58], [156, 108, 82], [202, 148, 112], [234, 194, 158], [252, 236, 212]],
      outline: [32, 18, 22],
    },
  };

  function toLocalLight(light, angle) {
    const wlx = light ? light.lx : -0.2;
    const wly = light ? light.ly : -0.62;
    const wlz = light ? light.lz : 0.76;
    const intensity = light ? light.intensity : 1.0;

    const c = Math.cos(-angle);
    const s = Math.sin(-angle);
    const lx = wlx * c - wly * s;
    const ly = wlx * s + wly * c;
    const lz = wlz;

    const hx = lx;
    const hy = ly;
    const hz = lz + 1.0;
    const hLen = Math.hypot(hx, hy, hz) || 1;
    return { lx, ly, lz, hx: hx / hLen, hy: hy / hLen, hz: hz / hLen, intensity };
  }

  function pickDitheredRamp(stops, val, x, y) {
    const clamped = Math.max(0, Math.min(1, val));
    const scaled = clamped * (stops.length - 1);
    let idx = Math.floor(scaled);
    const frac = scaled - idx;
    if (idx < stops.length - 1) {
      if (frac > 0.72) idx += 1;
      else if (frac > 0.28 && ((x + y) & 1) === 0) idx += 1;
    }
    return stops[idx];
  }

  const spriteCache = new Map();
  const MAX_CACHE = 480;

  function cacheKey(id, variant, stage, ll) {
    return `${id}|${variant}|${stage}|${Math.round(ll.lx * 6)},${Math.round(ll.ly * 6)},${Math.round(Math.min(1.35, ll.intensity) * 8)}`;
  }

  function cacheGetOrSet(key, buildFn) {
    let val = spriteCache.get(key);
    if (val) return val;
    val = buildFn();
    if (spriteCache.size >= MAX_CACHE) {
      spriteCache.delete(spriteCache.keys().next().value);
    }
    spriteCache.set(key, val);
    return val;
  }

  function makeCanvas(w, h) {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    return c;
  }

  function setPx(data, w, h, x, y, r, g, b, a = 255) {
    const ix = Math.round(x);
    const iy = Math.round(y);
    if (ix < 0 || iy < 0 || ix >= w || iy >= h) return;
    const o = (iy * w + ix) << 2;
    data[o] = r;
    data[o + 1] = g;
    data[o + 2] = b;
    data[o + 3] = a;
  }

  function drawPixelLine(data, w, h, x0, y0, x1, y1, rgb, thick = 1) {
    let ix0 = Math.round(x0);
    let iy0 = Math.round(y0);
    const ix1 = Math.round(x1);
    const iy1 = Math.round(y1);
    const dx = Math.abs(ix1 - ix0);
    const dy = Math.abs(iy1 - iy0);
    const sx = ix0 < ix1 ? 1 : -1;
    const sy = iy0 < iy1 ? 1 : -1;
    let err = dx - dy;

    while (true) {
      setPx(data, w, h, ix0, iy0, rgb[0], rgb[1], rgb[2], 255);
      if (thick >= 2) {
        setPx(data, w, h, ix0 + 1, iy0, rgb[0], rgb[1], rgb[2], 255);
        setPx(data, w, h, ix0, iy0 + 1, rgb[0], rgb[1], rgb[2], 255);
      }
      if (ix0 === ix1 && iy0 === iy1) break;
      const e2 = err * 2;
      if (e2 > -dy) { err -= dy; ix0 += sx; }
      if (e2 < dx) { err += dx; iy0 += sy; }
    }
  }

  function applyOutline(data, w, h, outlineRgb) {
    const mask = new Uint8Array(w * h);
    for (let i = 0; i < w * h; i++) {
      if (data[(i << 2) + 3] > 32) mask[i] = 1;
    }
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const idx = y * w + x;
        if (mask[idx]) continue;
        const hit =
          (x > 0 && mask[idx - 1]) ||
          (x < w - 1 && mask[idx + 1]) ||
          (y > 0 && mask[idx - w]) ||
          (y < h - 1 && mask[idx + w]);
        if (hit) {
          setPx(data, w, h, x, y, outlineRgb[0], outlineRgb[1], outlineRgb[2], 255);
        }
      }
    }
  }

  function shadeNormal(nx, ny, nz, ao, gloss, ll) {
    const ndotl = Math.max(0, nx * ll.lx + ny * ll.ly + nz * ll.lz);
    let val = (0.22 + ndotl * 0.76) * ao * Math.min(1.28, ll.intensity);
    if (gloss > 0) {
      const ndoth = Math.max(0, nx * ll.hx + ny * ll.hy + nz * ll.hz);
      if (ndoth > 0.945 - gloss * 0.03) val = Math.max(val, 0.96);
    }
    return val;
  }

  // =========================================================================
  // 1. PLAYER EMERALD TANK HULL & TURRET (Exact Nexus Tank Craft)
  // =========================================================================
  function getTankHullCanvas(paintId, treadFrame, light, angle, isEnemy = false) {
    const ll = toLocalLight(light, angle);
    const key = cacheKey('tankHull', `${paintId}_${isEnemy ? 'e' : 'p'}`, treadFrame & 3, ll);
    return cacheGetOrSet(key, () => {
      const w = 26;
      const h = 24;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;

      const ramp = RAMPS[paintId] || RAMPS.emerald;
      const steel = RAMPS.darkSteel;
      const brass = isEnemy ? RAMPS.steel : RAMPS.brass;

      const pad = 2;
      const bodyTop = pad + 3;
      const bodyBot = h - pad - 4;
      const bodyLeft = pad + 2;
      const bodyRight = w - pad - 3;

      // Side treads (top & bottom of tank facing +X)
      for (let x = pad + 1; x <= w - pad - 2; x++) {
        for (const side of [0, 1]) {
          const ty0 = side === 0 ? pad : h - pad - 4;
          const ty1 = ty0 + 3;
          for (let y = ty0; y <= ty1; y++) {
            const cleat = ((x + treadFrame) & 3) === 0;
            const ny = side === 0 ? -0.52 : 0.52;
            const nz = 0.85;
            const ao = cleat ? 0.54 : 1.04;
            const v = shadeNormal(0, ny, nz, ao, 0.22, ll);
            const col = pickDitheredRamp(steel.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
          }
        }
      }

      // Armored beveled hull
      const bw = bodyRight - bodyLeft;
      const bh = bodyBot - bodyTop;
      const cx = (bodyLeft + bodyRight) * 0.5;
      const cy = (bodyTop + bodyBot) * 0.5;

      for (let y = bodyTop; y <= bodyBot; y++) {
        for (let x = bodyLeft; x <= bodyRight; x++) {
          let nx = ((x - cx) / (bw * 0.5)) * 0.44;
          let ny = ((y - cy) / (bh * 0.5)) * 0.44;
          let ao = 1.0;

          if (x === bodyLeft) nx = -0.84;
          else if (x === bodyRight) nx = 0.84;
          if (y === bodyTop) ny = -0.84;
          else if (y === bodyBot) ny = 0.84;

          // Panel seam & rear louver vents
          if (x === bodyLeft + 4 && y > bodyTop + 1 && y < bodyBot - 1) ao = 0.56;
          if (x >= bodyLeft + 1 && x <= bodyLeft + 3 && ((y - bodyTop) & 1) === 1 && y > bodyTop && y < bodyBot) {
            ao = 0.46;
          }

          // Enemy armor diagonal warning stripe on shoulders
          if (isEnemy && x >= bodyRight - 3 && (y === bodyTop + 1 || y === bodyBot - 1)) {
            const v = shadeNormal(nx, ny, 0.72, 1.15, 0.4, ll);
            const col = pickDitheredRamp(RAMPS.gold.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
            continue;
          }

          // Corner rivets
          const isRivet =
            (x === bodyLeft + 2 || x === bodyRight - 2) &&
            (y === bodyTop + 2 || y === bodyBot - 2);
          if (isRivet) ao = 1.24;

          const nz = Math.sqrt(Math.max(0.08, 1 - nx * nx - ny * ny));
          const v = shadeNormal(nx, ny, nz, ao, 0.52, ll);
          const col = pickDitheredRamp(ramp.stops, v, x, y);
          setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
        }
      }

      if (isEnemy) {
        // Enemy Ironclad twin front steel ram fangs
        for (const yOff of [-3, 3]) {
          const py = Math.round(cy + yOff);
          for (let dx = 1; dx <= 2; dx++) {
            const x = bodyRight + dx;
            const v = shadeNormal(0.76, 0, 0.64, dx === 2 ? 1.2 : 0.95, 0.8, ll);
            const col = pickDitheredRamp(brass.stops, v, x, py);
            setPx(data, w, h, x, py, col[0], col[1], col[2], 255);
            if (dx === 1) setPx(data, w, h, x, py + (yOff < 0 ? 1 : -1), col[0], col[1], col[2], 255);
          }
        }
      } else {
        // Player front brass bumper + cyan headlamp lens dots!
        for (let y = bodyTop + 2; y <= bodyBot - 2; y++) {
          const x = bodyRight + 1;
          const isLamp = (y === bodyTop + 3 || y === bodyBot - 3);
          if (isLamp) {
            setPx(data, w, h, x, y, 168, 250, 255, 255);
          } else {
            const v = shadeNormal(0.7, 0, 0.71, 1.06, 0.62, ll);
            const col = pickDitheredRamp(brass.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
          }
        }
      }

      applyOutline(data, w, h, ramp.outline);
      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  function getTankTurretCanvas(paintId, light, angle, isEnemy = false, telegraphing = false) {
    const ll = toLocalLight(light, angle);
    const key = cacheKey('turret', `${paintId}_${isEnemy ? 'e' : 'p'}`, telegraphing ? 1 : 0, ll);
    return cacheGetOrSet(key, () => {
      const w = 34;
      const h = 22;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;

      const ramp = RAMPS[paintId] || RAMPS.emerald;
      const steel = isEnemy ? RAMPS.darkSteel : RAMPS.steel;
      const cx = 11;
      const cy = 11;

      // Barrel
      const barrelLen = isEnemy ? 13 : 14;
      for (let x = cx + 3; x <= cx + 3 + barrelLen; x++) {
        for (let dy = -1; dy <= 1; dy++) {
          const y = cy + dy;
          const ny = (dy / 1.4) * 0.82;
          const nx = x === cx + 3 + barrelLen ? 0.65 : 0.1;
          const nz = Math.sqrt(Math.max(0.1, 1 - nx * nx - ny * ny));
          let ao = (x === cx + 3 + barrelLen - 1) ? 1.18 : 1.0;
          if (telegraphing && x > cx + 8) ao += 0.35;
          const v = shadeNormal(nx, ny, nz, ao, 0.76, ll);
          const col = pickDitheredRamp(steel.stops, v, x, y);
          setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
        }
      }

      // Muzzle ring / enemy muzzle brake
      const mx = cx + 3 + barrelLen;
      for (let y = cy - 2; y <= cy + 2; y++) {
        const useRamp = telegraphing ? RAMPS.tntFlash : (isEnemy ? RAMPS.steel : steel);
        const v = shadeNormal(0.55, (y - cy) * 0.25, 0.75, 1.18, 0.82, ll);
        const col = pickDitheredRamp(useRamp.stops, v, mx, y);
        setPx(data, w, h, mx, y, col[0], col[1], col[2], 255);
      }

      if (isEnemy) {
        // Angular hexagonal enemy armored turret cupola
        for (let y = cy - 6; y <= cy + 6; y++) {
          for (let x = cx - 6; x <= cx + 6; x++) {
            const dx = (x - cx) / 6.1;
            const dy = (y - cy) / 5.7;
            // Octagonal beveled hull shape
            if (Math.abs(dx) + Math.abs(dy) * 0.65 > 1.08 || Math.abs(dy) > 0.96 || Math.abs(dx) > 0.98) continue;
            const nx = dx * 0.72;
            const ny = dy * 0.72;
            const nz = Math.sqrt(Math.max(0.12, 1 - nx * nx - ny * ny));
            let ao = 1.0;
            if (Math.abs(x - cx) <= 2 && Math.abs(y - cy) <= 2) ao = 0.76;
            const v = shadeNormal(nx, ny, nz, ao, 0.78, ll);
            const col = pickDitheredRamp(ramp.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
          }
        }
        // Glowing menacing targeting optic visor on turret front
        const visCol = telegraphing ? [255, 244, 150] : [255, 96, 62];
        for (let dy = -2; dy <= 2; dy++) {
          setPx(data, w, h, cx + 4, cy + dy, visCol[0], visCol[1], visCol[2], 255);
        }
        setPx(data, w, h, cx + 4, cy, 255, 246, 200, 255);
      } else {
        // Player domed turret cupola (classic Nexus Tank silhouette)
        const r = 6.2;
        for (let y = cy - 7; y <= cy + 7; y++) {
          for (let x = cx - 7; x <= cx + 7; x++) {
            const dx = (x - cx) / r;
            const dy = (y - cy) / r;
            const d2 = dx * dx + dy * dy;
            if (d2 > 1) continue;
            const nz = Math.sqrt(Math.max(0, 1 - d2));
            let ao = 1.0;
            if (Math.abs(Math.sqrt(d2) - 0.56) < 0.12) ao = 0.68;
            const v = shadeNormal(dx, dy, nz, ao, 0.85, ll);
            const col = pickDitheredRamp(ramp.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
          }
        }
      }

      applyOutline(data, w, h, ramp.outline);
      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  // =========================================================================
  // 2. UNIT 2: TNT WALKER — Chunky "TNT" Block + Sizzling Fuse + 4 Walking Legs
  // =========================================================================
  function getTntWalkerCanvas(walkFrame, armedState, sparkFrame, light) {
    // Upright 3/4 view so the "TNT" letters, fuse, and scuttling legs read unmistakably!
    const ll = toLocalLight(light, 0);
    const wf = walkFrame & 3;
    const af = armedState ? ((sparkFrame & 1) ? 2 : 1) : 0;
    const sf = sparkFrame & 1;
    const key = cacheKey('tntWalker', `${af}_${sf}`, wf, ll);

    return cacheGetOrSet(key, () => {
      const w = 28;
      const h = 30;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;

      const bodyRamp = af === 2 ? RAMPS.tntFlash : RAMPS.tntRed;
      const bandRamp = af === 2 ? RAMPS.tntFlash : RAMPS.bone;
      const legRamp = RAMPS.darkSteel;
      const jointRamp = RAMPS.brass;

      // Subtle bounce bob when sprinting!
      const bob = (wf === 1 || wf === 3) ? -1 : 0;
      const swell = af > 0 ? 1 : 0;

      // 1) Draw 4 animated articulated legs sticking out beneath/flanking the TNT block!
      // Alternating stride offsets for crisp stomping run cycle
      const strideA = wf === 0 ? -2 : wf === 1 ? 0 : wf === 2 ? 2 : 0;
      const strideB = -strideA;
      const liftA = wf === 1 ? -2 : 0;
      const liftB = wf === 3 ? -2 : 0;

      const legSteelCol = pickDitheredRamp(legRamp.stops, 0.55 * ll.intensity, 4, 4);
      const legHiCol = pickDitheredRamp(legRamp.stops, 0.85 * ll.intensity, 6, 6);
      const jointCol = pickDitheredRamp(jointRamp.stops, 0.8 * ll.intensity, 5, 5);

      const drawLeg = (hipX, hipY, kneeX, kneeY, footX, footY) => {
        drawPixelLine(data, w, h, hipX, hipY, kneeX, kneeY, legSteelCol, 2);
        drawPixelLine(data, w, h, kneeX, kneeY, footX, footY, legHiCol, 2);
        // Brass knee joint + little toe pad
        setPx(data, w, h, kneeX, kneeY, jointCol[0], jointCol[1], jointCol[2], 255);
        setPx(data, w, h, footX, footY, jointCol[0], jointCol[1], jointCol[2], 255);
      };

      const hipY = 19 + bob;
      // Outer left leg (pair A)
      drawLeg(8, hipY, 4, hipY + 3 + liftA, 3 + Math.round(strideA * 0.5), 26 + liftA);
      // Inner left leg (pair B)
      drawLeg(11, hipY + 1, 9, hipY + 4 + liftB, 9 + Math.round(strideB * 0.5), 27 + liftB);
      // Inner right leg (pair A)
      drawLeg(16, hipY + 1, 18, hipY + 4 + liftA, 18 + Math.round(strideA * 0.5), 27 + liftA);
      // Outer right leg (pair B)
      drawLeg(19, hipY, 23, hipY + 3 + liftB, 24 + Math.round(strideB * 0.5), 26 + liftB);

      // 2) Draw the chunky bundled red TNT crate block (normal-mapped 3 dynamite sticks!)
      const bx0 = 6 - swell;
      const bx1 = 21 + swell;
      const by0 = 7 + bob - swell;
      const by1 = 21 + bob + swell;
      const bandY0 = 11 + bob;
      const bandY1 = 17 + bob;

      for (let y = by0; y <= by1; y++) {
        for (let x = bx0; x <= bx1; x++) {
          let nx = ((x - 13.5) / 8) * 0.55;
          let ny = ((y - (14 + bob)) / 7.5) * 0.45;
          let ao = 1.0;

          if (x === bx0) nx = -0.85;
          else if (x === bx1) nx = 0.85;
          if (y === by0) ny = -0.88;
          else if (y === by1) ny = 0.82;

          // Subtle vertical seams showing 3 bundled dynamite sticks
          const stickSeam = (x === 11 || x === 16) && (y < bandY0 || y > bandY1);
          if (stickSeam) ao = 0.52;

          // Dark iron crate cap bands top & bottom
          const isStrap = (y === by0 + 1 || y === by1 - 1);
          if (isStrap) {
            const nz = Math.sqrt(Math.max(0.1, 1 - nx * nx - ny * ny));
            const v = shadeNormal(nx, ny, nz, 0.9, 0.5, ll);
            const col = pickDitheredRamp(legRamp.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
            continue;
          }

          // Center cream paper label band
          if (y >= bandY0 && y <= bandY1) {
            const nz = Math.sqrt(Math.max(0.1, 1 - nx * nx - ny * ny));
            const bandAo = (y === bandY0 || y === bandY1) ? 0.78 : 1.06;
            const v = shadeNormal(nx, ny, nz, bandAo, 0.2, ll);
            const col = pickDitheredRamp(bandRamp.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
            continue;
          }

          const nz = Math.sqrt(Math.max(0.1, 1 - nx * nx - ny * ny));
          const v = shadeNormal(nx, ny, nz, ao, 0.48, ll);
          const col = pickDitheredRamp(bodyRamp.stops, v, x, y);
          setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
        }
      }

      // 3) Crisp pixel "TNT" lettering across the cream label band (3×5 T, 4×5 N, 3×5 T)
      const ink = af === 2 ? [168, 34, 18] : [26, 14, 24];
      const ly = bandY0 + 1;
      const LETTERS = [
        '###.#..#.###',
        '.#..##.#..#.',
        '.#..####..#.',
        '.#..#.##..#.',
        '.#..#..#..#.',
      ];
      for (let r = 0; r < LETTERS.length; r++) {
        for (let col = 0; col < LETTERS[r].length; col++) {
          if (LETTERS[r][col] === '#') {
            setPx(data, w, h, 8 + col, ly + r, ink[0], ink[1], ink[2], 255);
          }
        }
      }

      // 4) Twisted hemp fuse sticking out of the top + glowing animated spark star!
      const fusePts = [
        [14, by0 - 1], [14, by0 - 2], [15, by0 - 3], [16, by0 - 4], [18, by0 - 4],
      ];
      for (let i = 0; i < fusePts.length; i++) {
        const [fx, fy] = fusePts[i];
        setPx(data, w, h, fx, fy, 178, 146, 102, 255);
        setPx(data, w, h, fx, fy + 1, 118, 88, 56, 255);
      }

      // Apply 1px dark ink outline around crate + legs + fuse BEFORE additive spark star
      applyOutline(data, w, h, bodyRamp.outline);

      // Bright sizzling spark star at fuse tip (emissive — un-outlined for crisp glow!)
      const sx = 19;
      const sy = by0 - 4;
      setPx(data, w, h, sx, sy, 255, 255, 232, 255);
      if (sf === 0) {
        setPx(data, w, h, sx - 1, sy, 255, 212, 76, 255);
        setPx(data, w, h, sx + 1, sy, 255, 212, 76, 255);
        setPx(data, w, h, sx, sy - 1, 255, 212, 76, 255);
        setPx(data, w, h, sx, sy + 1, 255, 212, 76, 255);
        setPx(data, w, h, sx + 2, sy - 1, 255, 96, 38, 255);
      } else {
        setPx(data, w, h, sx - 1, sy - 1, 255, 198, 68, 255);
        setPx(data, w, h, sx + 1, sy - 1, 255, 198, 68, 255);
        setPx(data, w, h, sx - 1, sy + 1, 255, 198, 68, 255);
        setPx(data, w, h, sx + 1, sy + 1, 255, 198, 68, 255);
        setPx(data, w, h, sx, sy - 2, 255, 108, 42, 255);
      }

      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  // =========================================================================
  // 3. UNIT 3: STALKER SPIDER — 8 Articulated Skittering Legs + 4 Glowing Eyes
  // =========================================================================
  function getSpiderCanvas(walkFrame, lunging, light, angle) {
    const ll = toLocalLight(light, angle);
    const wf = walkFrame & 3;
    const key = cacheKey('spider', lunging ? 'L' : 'N', wf, ll);

    return cacheGetOrSet(key, () => {
      const w = 30;
      const h = 30;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;

      const ramp = RAMPS.spiderChitin;
      const cx = 15;
      const cy = 15;

      // 1) Draw 8 articulated jointed pixel legs (4 per side, alternating tetrapod gait!)
      const legDark = pickDitheredRamp(ramp.stops, 0.34 * ll.intensity, 2, 2);
      const legMid = pickDitheredRamp(ramp.stops, 0.62 * ll.intensity, 3, 3);
      const kneeHi = pickDitheredRamp(ramp.stops, 0.88 * ll.intensity, 4, 4);

      const swing = (wf === 0 ? -1 : wf === 1 ? 0 : wf === 2 ? 1 : 0);
      // Leg definitions facing +X: [anchorX, kneeOffX, kneeOffY, footOffX, footOffY, phaseSign]
      const legSpecs = [
        [2, 5, 6, 9, 10, 1],   // Front-most pair
        [1, 2, 8, 4, 12, -1],  // Front-mid pair
        [-1, -2, 8, -4, 12, 1],// Rear-mid pair
        [-2, -6, 7, -10, 11, -1], // Rear pair
      ];

      for (const side of [-1, 1]) {
        for (let i = 0; i < legSpecs.length; i++) {
          const [ax, kx, ky, fx, fy, phase] = legSpecs[i];
          const sOff = swing * phase * side * 2;
          const lungeBoost = lunging && i === 0 ? 2 : 0;

          const hx = cx + ax;
          const hy = cy + side * 2;
          const midX = cx + kx + Math.round(sOff * 0.5) + lungeBoost;
          const midY = cy + side * ky;
          const tipX = cx + fx + sOff + lungeBoost;
          const tipY = cy + side * fy;

          drawPixelLine(data, w, h, hx, hy, midX, midY, legMid, 1);
          drawPixelLine(data, w, h, midX, midY, tipX, tipY, legDark, 1);
          setPx(data, w, h, midX, midY, kneeHi[0], kneeHi[1], kneeHi[2], 255);
        }
      }

      // 2) Twin curved venomous mandibles at front (+X)
      const fangSpread = lunging ? 3 : 2;
      for (const side of [-1, 1]) {
        drawPixelLine(
          data, w, h,
          cx + 5, cy + side * 2,
          cx + 9 + (lunging ? 1 : 0), cy + side * fangSpread,
          [238, 108, 92], 1
        );
        setPx(data, w, h, cx + 10, cy + side * (fangSpread - 1), 255, 224, 194, 255);
      }

      // 3) Plump normal-mapped rear abdomen (centered at cx - 4, cy)
      const abX = cx - 4;
      const abY = cy;
      const abRx = 5.6;
      const abRy = 5.0;
      for (let y = abY - 6; y <= abY + 6; y++) {
        for (let x = abX - 6; x <= abX + 6; x++) {
          const dx = (x - abX) / abRx;
          const dy = (y - abY) / abRy;
          const d2 = dx * dx + dy * dy;
          if (d2 > 1) continue;
          const nz = Math.sqrt(Math.max(0.05, 1 - d2));
          // Glossy chitin specular highlight
          const v = shadeNormal(dx, dy, nz, 1.0, 0.9, ll);
          // Distinct glowing crimson hourglass marking on spider back!
          const isMark = (Math.abs(x - abX) <= 1 && Math.abs(y - abY) <= 1) ||
                         (Math.abs(x - abX) === 2 && y === abY);
          if (isMark) {
            setPx(data, w, h, x, y, 232, 48, 66, 255);
          } else {
            const col = pickDitheredRamp(ramp.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
          }
        }
      }

      // 4) Compact armored cephalothorax head (centered at cx + 3, cy)
      const hdX = cx + 3;
      const hdY = cy;
      const hdR = 3.8;
      for (let y = hdY - 4; y <= hdY + 4; y++) {
        for (let x = hdX - 4; x <= hdX + 4; x++) {
          const dx = (x - hdX) / hdR;
          const dy = (y - hdY) / hdR;
          const d2 = dx * dx + dy * dy;
          if (d2 > 1) continue;
          const nz = Math.sqrt(Math.max(0.08, 1 - d2));
          const v = shadeNormal(dx, dy, nz, 1.08, 0.85, ll);
          const col = pickDitheredRamp(ramp.stops, v, x, y);
          setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
        }
      }

      // 1px dark chitin outline
      applyOutline(data, w, h, ramp.outline);

      // 5) 4 Blazing crimson arachnid eyes gleaming on head front!
      const eyeBright = lunging ? [255, 242, 134] : [255, 64, 78];
      setPx(data, w, h, hdX + 2, hdY - 1, eyeBright[0], eyeBright[1], eyeBright[2], 255);
      setPx(data, w, h, hdX + 2, hdY + 1, eyeBright[0], eyeBright[1], eyeBright[2], 255);
      setPx(data, w, h, hdX + 1, hdY - 2, 255, 138, 92, 255);
      setPx(data, w, h, hdX + 1, hdY + 2, 255, 138, 92, 255);

      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  // =========================================================================
  // 4. PROJECTILES & REPAIR KIT PICKUP
  // =========================================================================
  function getProjectileCanvas(isEnemy = false) {
    const key = isEnemy ? 'proj_enemy' : 'proj_player';
    return cacheGetOrSet(key, () => {
      const w = 12;
      const h = 8;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;

      const core = isEnemy ? [255, 232, 180] : [238, 254, 255];
      const mid = isEnemy ? [255, 92, 58] : [76, 224, 255];
      const tail = isEnemy ? [184, 34, 42] : [28, 124, 178];
      const out = isEnemy ? [48, 14, 20] : [16, 30, 52];

      // Elongated glowing shell
      for (let x = 2; x <= 9; x++) {
        for (let y = 2; y <= 5; y++) {
          if ((x === 2 || x === 9) && (y === 2 || y === 5)) continue;
          const col = (x >= 6 && y >= 3 && y <= 4) ? core : (x >= 4 ? mid : tail);
          setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
        }
      }
      applyOutline(data, w, h, out);
      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  function getRepairKitCanvas(pulseFrame) {
    const key = `medkit_${pulseFrame & 1}`;
    return cacheGetOrSet(key, () => {
      const w = 14;
      const h = 14;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;
      const hi = (pulseFrame & 1) ? 1.15 : 0.95;

      for (let y = 2; y <= 11; y++) {
        for (let x = 2; x <= 11; x++) {
          const isCross =
            (x >= 6 && x <= 7 && y >= 4 && y <= 9) ||
            (y >= 6 && y <= 7 && x >= 4 && x <= 9);
          if (isCross) {
            setPx(data, w, h, x, y, 226, 255, 236, 255);
          } else {
            const v = (0.65 - (y - 2) * 0.04) * hi;
            const col = pickDitheredRamp(RAMPS.healerJade.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
          }
        }
      }
      applyOutline(data, w, h, RAMPS.healerJade.outline);
      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  // =========================================================================
  // 5. INTERACTIVE MAP PROPS: TNT BARREL, WOODEN CRATE & CERAMIC URN
  // =========================================================================
  function getTntBarrelCanvas(ignitingFlash, light) {
    const ll = toLocalLight(light, 0);
    const key = cacheKey('tntBarrel', ignitingFlash ? 'F' : 'N', 0, ll);
    return cacheGetOrSet(key, () => {
      const w = 20;
      const h = 24;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;

      const bodyRamp = ignitingFlash ? RAMPS.tntFlash : RAMPS.tntRed;
      const steel = RAMPS.darkSteel;
      const gold = RAMPS.gold;
      const cx = 9.5;

      // Cylindrical red hazard drum (x = 4..15, y = 3..20)
      for (let y = 3; y <= 20; y++) {
        const isCap = y <= 5;
        const bulge = (y >= 6 && y <= 18) ? 6.2 : 5.5;
        for (let x = 3; x <= 16; x++) {
          const dx = (x - cx) / bulge;
          if (Math.abs(dx) > 1) continue;
          // Rounded top & bottom barrel silhouette
          if (y === 3 && Math.abs(dx) > 0.72) continue;
          if (y === 20 && Math.abs(dx) > 0.76) continue;

          if (isCap) {
            // Recessed metallic top lid + brass filler plug
            const dy = (y - 4.2) / 1.8;
            const nx = dx * 0.35;
            const ny = dy * 0.45;
            const nz = Math.sqrt(Math.max(0.15, 1 - nx * nx - ny * ny));
            const isRim = y === 3 || y === 5 || Math.abs(dx) > 0.82;
            const isPlug = y === 4 && (x === 11 || x === 12);
            const useRamp = isPlug ? gold : (isRim ? steel : bodyRamp);
            const v = shadeNormal(nx, ny, nz, isRim ? 1.05 : 0.78, 0.75, ll);
            const col = pickDitheredRamp(useRamp.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
            continue;
          }

          const nx = dx * 0.88;
          const ny = y === 20 ? 0.55 : 0.05;
          const nz = Math.sqrt(Math.max(0.1, 1 - nx * nx - ny * ny));

          // Iron hoops at y = 8 and y = 17
          if (y === 8 || y === 17) {
            const v = shadeNormal(nx, ny, nz, 1.08, 0.75, ll);
            const col = pickDitheredRamp(steel.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
            continue;
          }

          // Yellow/amber hazard waist band (y = 11..14) with dark explosive diamond
          if (y >= 11 && y <= 14) {
            const isDiamond =
              (y === 11 && (x === 9 || x === 10)) ||
              (y === 12 && x >= 8 && x <= 11) ||
              (y === 13 && x >= 8 && x <= 11) ||
              (y === 14 && (x === 9 || x === 10));
            const isCore = (y === 12 || y === 13) && (x === 9 || x === 10);
            if (isCore) {
              setPx(data, w, h, x, y, 255, 224, 98, 255);
            } else if (isDiamond) {
              setPx(data, w, h, x, y, 30, 14, 22, 255);
            } else {
              const v = shadeNormal(nx, ny, nz, 1.04, 0.45, ll);
              const col = pickDitheredRamp(gold.stops, v, x, y);
              setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
            }
            continue;
          }

          const v = shadeNormal(nx, ny, nz, 1.0, 0.68, ll);
          const col = pickDitheredRamp(bodyRamp.stops, v, x, y);
          setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
        }
      }

      applyOutline(data, w, h, bodyRamp.outline);
      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  function getCrateCanvas(damagedStage, light) {
    const ll = toLocalLight(light, 0);
    const key = cacheKey('crate', damagedStage ? 'D' : 'I', 0, ll);
    return cacheGetOrSet(key, () => {
      const w = 20;
      const h = 20;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;

      const wood = RAMPS.crateWood;
      const steel = RAMPS.darkSteel;
      const brass = RAMPS.brass;

      for (let y = 2; y <= 17; y++) {
        for (let x = 2; x <= 17; x++) {
          const isOuterFrame = x <= 4 || x >= 15 || y <= 4 || y >= 15;
          const isCornerBracket =
            ((x <= 4 || x >= 15) && (y <= 4 || y >= 15));
          const isDiag = !isOuterFrame && Math.abs((x - 2) - (y - 2)) <= 1;

          let nx = ((x - 9.5) / 8) * 0.35;
          let ny = ((y - 9.5) / 8) * 0.35;
          let ao = 1.0;

          if (x === 2) nx = -0.82;
          else if (x === 17) nx = 0.82;
          if (y === 2) ny = -0.82;
          else if (y === 17) ny = 0.82;

          // Recessed inner plank seams
          if (!isOuterFrame) {
            ao = isDiag ? 1.06 : 0.84;
            if (!isDiag && (y === 8 || y === 12)) ao = 0.48;
            if (x === 5 || x === 14 || y === 5 || y === 14) ao = 0.56;
          }

          // Corner iron brackets & brass nails
          if (isCornerBracket) {
            const isNail = (x === 3 || x === 16) && (y === 3 || y === 16);
            const nz = Math.sqrt(Math.max(0.15, 1 - nx * nx - ny * ny));
            const v = shadeNormal(nx, ny, nz, isNail ? 1.24 : 0.96, 0.7, ll);
            const col = pickDitheredRamp((isNail ? brass : steel).stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
            continue;
          }

          const nz = Math.sqrt(Math.max(0.15, 1 - nx * nx - ny * ny));
          const v = shadeNormal(nx, ny, nz, ao, 0.32, ll);
          const col = pickDitheredRamp(wood.stops, v, x, y);
          setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
        }
      }

      // Jagged crack splinters when damaged!
      if (damagedStage) {
        drawPixelLine(data, w, h, 4, 15, 9, 10, [28, 16, 18], 1);
        drawPixelLine(data, w, h, 9, 10, 14, 7, [28, 16, 18], 1);
        drawPixelLine(data, w, h, 9, 10, 11, 14, [28, 16, 18], 1);
        setPx(data, w, h, 10, 9, 234, 186, 118, 255);
      }

      applyOutline(data, w, h, wood.outline);
      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  function getPotCanvas(light) {
    const ll = toLocalLight(light, 0);
    const key = cacheKey('pot', '0', 0, ll);
    return cacheGetOrSet(key, () => {
      const w = 14;
      const h = 16;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;
      const ramp = RAMPS.ceramic;
      const cx = 6.5;

      // Terracotta amphora urn silhouette
      const halfWidths = [0, 0, 2.5, 2.0, 2.5, 4.0, 4.8, 5.0, 5.0, 4.8, 4.3, 3.6, 2.8, 2.2, 0, 0];
      for (let y = 2; y <= 13; y++) {
        const hw = halfWidths[y];
        if (hw <= 0) continue;
        for (let x = 1; x <= 12; x++) {
          const dx = (x - cx) / hw;
          if (Math.abs(dx) > 1) continue;
          const dy = (y - 8) / 5.5;
          const nx = dx * 0.85;
          const ny = dy * 0.55;
          const nz = Math.sqrt(Math.max(0.1, 1 - nx * nx - ny * ny));
          let ao = 1.0;
          if (y === 3) ao = 0.55;
          if (y === 7 || y === 10) ao = 0.62; // Decorative glaze band
          const v = shadeNormal(nx, ny, nz, ao, 0.72, ll);
          const col = pickDitheredRamp(ramp.stops, v, x, y);
          setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
        }
      }
      // Dark interior opening at rim
      setPx(data, w, h, 6, 2, 26, 16, 22, 255);
      setPx(data, w, h, 7, 2, 26, 16, 22, 255);

      applyOutline(data, w, h, ramp.outline);
      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  return {
    RAMPS,
    toLocalLight,
    pickDitheredRamp,
    getTankHullCanvas,
    getTankTurretCanvas,
    getTntWalkerCanvas,
    getSpiderCanvas,
    getProjectileCanvas,
    getRepairKitCanvas,
    getTntBarrelCanvas,
    getCrateCanvas,
    getPotCanvas,
  };
})();
