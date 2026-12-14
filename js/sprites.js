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
    pinkTank: {
      stops: [[102, 22, 66], [168, 40, 108], [232, 74, 152], [255, 138, 198], [255, 222, 242]],
      outline: [42, 12, 32],
    },
    antRed: {
      stops: [[54, 14, 16], [96, 26, 22], [148, 42, 28], [204, 78, 44], [252, 152, 104]],
      outline: [22, 8, 12],
    },
    allyCyan: {
      stops: [[18, 66, 98], [28, 118, 164], [52, 188, 226], [124, 234, 254], [222, 252, 255]],
      outline: [14, 28, 44],
    },
    rivalAmber: {
      stops: [[108, 46, 16], [166, 76, 24], [224, 122, 38], [252, 178, 82], [255, 232, 168]],
      outline: [36, 16, 14],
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
  // 4. UNIT 4: SMALL PINK STRAFING BURST TANK (20x18 agile hull + burst turret)
  // =========================================================================
  function getPinkTankHullCanvas(treadFrame, light, angle) {
    const ll = toLocalLight(light, angle);
    const key = cacheKey('pinkHull', '0', treadFrame & 3, ll);
    return cacheGetOrSet(key, () => {
      const w = 20;
      const h = 18;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;

      const ramp = RAMPS.pinkTank;
      const steel = RAMPS.darkSteel;

      // Sleek compact side treads
      for (let x = 2; x <= w - 3; x++) {
        for (const ty0 of [1, h - 4]) {
          for (let y = ty0; y <= ty0 + 2; y++) {
            const cleat = ((x + treadFrame) & 3) === 0;
            const ny = ty0 === 1 ? -0.55 : 0.55;
            const v = shadeNormal(0, ny, 0.83, cleat ? 0.54 : 1.04, 0.25, ll);
            const col = pickDitheredRamp(steel.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
          }
        }
      }

      // Sleek beveled rose-pink chassis (x=3..16, y=4..13)
      for (let y = 4; y <= 13; y++) {
        for (let x = 3; x <= 16; x++) {
          let nx = ((x - 9.5) / 6.5) * 0.45;
          let ny = ((y - 8.5) / 4.5) * 0.45;
          let ao = 1.0;
          if (x === 3) nx = -0.84;
          else if (x === 16) nx = 0.84;
          if (y === 4) ny = -0.84;
          else if (y === 13) ny = 0.84;

          // Crisp white racing chevron on front nose
          if ((x === 14 && (y === 7 || y === 10)) || (x === 15 && (y === 8 || y === 9))) {
            setPx(data, w, h, x, y, 255, 238, 248, 255);
            continue;
          }
          // Rear neon-pink thruster vents
          if (x === 4 && (y === 6 || y === 11)) {
            setPx(data, w, h, x, y, 255, 168, 218, 255);
            continue;
          }

          const nz = Math.sqrt(Math.max(0.1, 1 - nx * nx - ny * ny));
          const v = shadeNormal(nx, ny, nz, ao, 0.68, ll);
          const col = pickDitheredRamp(ramp.stops, v, x, y);
          setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
        }
      }

      applyOutline(data, w, h, ramp.outline);
      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  function getPinkTankTurretCanvas(light, angle, bursting = false) {
    const ll = toLocalLight(light, angle);
    const key = cacheKey('pinkTurret', bursting ? 'B' : 'N', 0, ll);
    return cacheGetOrSet(key, () => {
      const w = 26;
      const h = 16;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;

      const ramp = RAMPS.pinkTank;
      const steel = RAMPS.steel;
      const cx = 8;
      const cy = 8;

      // Rapid-burst narrow plasma barrel (x = cx+3 .. cx+13)
      for (let x = cx + 3; x <= cx + 13; x++) {
        for (let dy = -1; dy <= 1; dy++) {
          const y = cy + dy;
          const ny = dy * 0.6;
          const v = shadeNormal(0.15, ny, 0.78, bursting && x > cx + 7 ? 1.35 : 1.02, 0.8, ll);
          const useRamp = (bursting && dy === 0 && x >= cx + 6) ? ramp : steel;
          const col = pickDitheredRamp(useRamp.stops, v, x, y);
          setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
        }
      }
      // Glowing muzzle tips
      setPx(data, w, h, cx + 14, cy, bursting ? 255 : 255, bursting ? 240 : 148, bursting ? 250 : 210, 255);

      // Sleek rounded pink cupola (r = 4.6)
      for (let y = cy - 5; y <= cy + 5; y++) {
        for (let x = cx - 5; x <= cx + 5; x++) {
          const dx = (x - cx) / 4.6;
          const dy = (y - cy) / 4.6;
          const d2 = dx * dx + dy * dy;
          if (d2 > 1) continue;
          const nz = Math.sqrt(Math.max(0.08, 1 - d2));
          const v = shadeNormal(dx, dy, nz, 1.04, 0.88, ll);
          const col = pickDitheredRamp(ramp.stops, v, x, y);
          setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
        }
      }
      // Bright optic dot
      setPx(data, w, h, cx + 2, cy, 255, 244, 252, 255);

      applyOutline(data, w, h, ramp.outline);
      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  // =========================================================================
  // 5. UNIT 5: SWARM ANT (Small 16x14 3-Segment Soldier Ant w/ 6 Skitter Legs)
  // =========================================================================
  function getAntCanvas(walkFrame, light, angle) {
    const ll = toLocalLight(light, angle);
    const wf = walkFrame & 3;
    const key = cacheKey('ant', '0', wf, ll);
    return cacheGetOrSet(key, () => {
      const w = 18;
      const h = 16;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;

      const ramp = RAMPS.antRed;
      const cx = 9;
      const cy = 8;
      const swing = wf === 0 ? -1 : wf === 1 ? 0 : wf === 2 ? 1 : 0;

      // 6 tripod-gait articulated tiny legs (3 per side)
      const legCol = pickDitheredRamp(ramp.stops, 0.45 * ll.intensity, 2, 2);
      const legs = [
        [1, 3, 5, 1],
        [0, 0, 6, -1],
        [-2, -4, 5, 1],
      ];
      for (const side of [-1, 1]) {
        for (let i = 0; i < legs.length; i++) {
          const [ax, fx, fy, ph] = legs[i];
          const off = swing * ph * side;
          drawPixelLine(data, w, h, cx + ax, cy + side, cx + fx + off, cy + side * fy, legCol, 1);
        }
      }

      // Twitching bent front antennae + mandibles (+X)
      const antWag = (wf & 1) ? 1 : 0;
      setPx(data, w, h, cx + 5, cy - 2 - antWag, 168, 56, 38, 255);
      setPx(data, w, h, cx + 7, cy - 3 - antWag, 214, 92, 58, 255);
      setPx(data, w, h, cx + 5, cy + 2 + antWag, 168, 56, 38, 255);
      setPx(data, w, h, cx + 7, cy + 3 + antWag, 214, 92, 58, 255);
      setPx(data, w, h, cx + 5, cy - 1, 255, 186, 134, 255);
      setPx(data, w, h, cx + 5, cy + 1, 255, 186, 134, 255);

      // 3 distinct normal-mapped ant segments: Abdomen (cx-4), Thorax (cx), Head (cx+3)
      const drawSeg = (sx, sy, rx, ry) => {
        for (let y = Math.floor(sy - ry); y <= Math.ceil(sy + ry); y++) {
          for (let x = Math.floor(sx - rx); x <= Math.ceil(sx + rx); x++) {
            const dx = (x - sx) / rx;
            const dy = (y - sy) / ry;
            const d2 = dx * dx + dy * dy;
            if (d2 > 1) continue;
            const nz = Math.sqrt(Math.max(0.08, 1 - d2));
            const v = shadeNormal(dx, dy, nz, 1.04, 0.85, ll);
            const col = pickDitheredRamp(ramp.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
          }
        }
      };

      drawSeg(cx - 4, cy, 3.1, 2.5); // Gaster abdomen
      drawSeg(cx - 0.5, cy, 1.8, 1.5); // Narrow thorax
      drawSeg(cx + 3, cy, 2.1, 2.0); // Soldier head

      applyOutline(data, w, h, ramp.outline);
      // Tiny glowing amber eyes
      setPx(data, w, h, cx + 4, cy - 1, 255, 224, 112, 255);
      setPx(data, w, h, cx + 4, cy + 1, 255, 224, 112, 255);

      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  // =========================================================================
  // 6. PROJECTILES & REPAIR KIT PICKUP
  // =========================================================================
  function getProjectileCanvas(kind = 'player') {
    const mode = typeof kind === 'boolean' ? (kind ? 'enemy' : 'player') : kind;
    const key = `proj_${mode}`;
    return cacheGetOrSet(key, () => {
      const w = mode === 'pink' ? 10 : 12;
      const h = mode === 'pink' ? 7 : 8;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;

      let core, mid, tail, out;
      if (mode === 'enemy') {
        core = [255, 232, 180]; mid = [255, 92, 58]; tail = [184, 34, 42]; out = [48, 14, 20];
      } else if (mode === 'pink') {
        core = [255, 242, 252]; mid = [255, 102, 188]; tail = [186, 36, 118]; out = [46, 12, 34];
      } else if (mode === 'rival') {
        core = [255, 246, 204]; mid = [255, 178, 62]; tail = [196, 98, 26]; out = [44, 20, 14];
      } else {
        core = [238, 254, 255]; mid = [76, 224, 255]; tail = [28, 124, 178]; out = [16, 30, 52];
      }

      const x1 = w - 3;
      const y1 = h - 3;
      for (let x = 2; x <= x1; x++) {
        for (let y = 2; y <= y1; y++) {
          if ((x === 2 || x === x1) && (y === 2 || y === y1)) continue;
          const col = (x >= x1 - 3 && y >= 3 && y <= y1 - 1) ? core : (x >= 4 ? mid : tail);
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
  // 7. UPGRADED INTERACTIVE PROPS: TNT BARREL, 3-STAGE CRATE & GLAZED URN
  // =========================================================================
  function getTntBarrelCanvas(ignitingFlash, light) {
    const ll = toLocalLight(light, 0);
    const key = cacheKey('tntBarrel2', ignitingFlash ? 'F' : 'N', 0, ll);
    return cacheGetOrSet(key, () => {
      const w = 22;
      const h = 24;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;

      const bodyRamp = ignitingFlash ? RAMPS.tntFlash : RAMPS.tntRed;
      const steel = RAMPS.darkSteel;
      const gold = RAMPS.gold;
      const cx = 10.5;

      for (let y = 3; y <= 20; y++) {
        const isCap = y <= 5;
        const bulge = (y >= 6 && y <= 18) ? 6.6 : 5.8;
        for (let x = 3; x <= 18; x++) {
          const dx = (x - cx) / bulge;
          if (Math.abs(dx) > 1) continue;
          if (y === 3 && Math.abs(dx) > 0.72) continue;
          if (y === 20 && Math.abs(dx) > 0.78) continue;

          if (isCap) {
            const dy = (y - 4.2) / 1.8;
            const nx = dx * 0.35;
            const ny = dy * 0.45;
            const nz = Math.sqrt(Math.max(0.15, 1 - nx * nx - ny * ny));
            const isRim = y === 3 || y === 5 || Math.abs(dx) > 0.82;
            const isPlug = y === 4 && (x === 12 || x === 13);
            const useRamp = isPlug ? gold : (isRim ? steel : bodyRamp);
            const v = shadeNormal(nx, ny, nz, isRim ? 1.08 : 0.76, 0.8, ll);
            const col = pickDitheredRamp(useRamp.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
            continue;
          }

          const nx = dx * 0.88;
          const ny = y === 20 ? 0.55 : 0.04;
          const nz = Math.sqrt(Math.max(0.1, 1 - nx * nx - ny * ny));

          // Ribbed iron reinforcement hoops
          if (y === 8 || y === 17) {
            const v = shadeNormal(nx, ny, nz, 1.12, 0.82, ll);
            const col = pickDitheredRamp(steel.stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
            continue;
          }

          // Bold yellow/black hazard chevron band (y = 10..15) with crisp flame diamond!
          if (y >= 10 && y <= 15) {
            if (y === 10 || y === 15) {
              const stripe = ((x + y) & 2) === 0;
              const col = stripe ? [28, 14, 22] : pickDitheredRamp(gold.stops, 0.85, x, y);
              setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
              continue;
            }
            const isDiamond =
              (y === 11 && (x === 10 || x === 11)) ||
              (y === 12 && x >= 9 && x <= 12) ||
              (y === 13 && x >= 9 && x <= 12) ||
              (y === 14 && (x === 10 || x === 11));
            const isCore = (y === 12 || y === 13) && (x === 10 || x === 11);
            if (isCore) setPx(data, w, h, x, y, 255, 240, 124, 255);
            else if (isDiamond) setPx(data, w, h, x, y, 26, 12, 20, 255);
            else {
              const v = shadeNormal(nx, ny, nz, 1.06, 0.5, ll);
              const col = pickDitheredRamp(gold.stops, v, x, y);
              setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
            }
            continue;
          }

          const v = shadeNormal(nx, ny, nz, 1.0, 0.72, ll);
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
    const st = Math.max(0, Math.min(2, damagedStage | 0));
    const key = cacheKey('crate2', String(st), 0, ll);
    return cacheGetOrSet(key, () => {
      const w = 22;
      const h = 22;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;

      const wood = RAMPS.crateWood;
      const steel = RAMPS.darkSteel;
      const brass = RAMPS.brass;

      for (let y = 2; y <= 19; y++) {
        for (let x = 2; x <= 19; x++) {
          const isOuterFrame = x <= 4 || x >= 17 || y <= 4 || y >= 17;
          const isCornerBracket = (x <= 4 || x >= 17) && (y <= 4 || y >= 17);
          const isDiag = !isOuterFrame && Math.abs((x - 2) - (y - 2)) <= 1;

          let nx = ((x - 10.5) / 8.5) * 0.35;
          let ny = ((y - 10.5) / 8.5) * 0.35;
          let ao = 1.0;

          if (x === 2) nx = -0.82;
          else if (x === 19) nx = 0.82;
          if (y === 2) ny = -0.82;
          else if (y === 19) ny = 0.82;

          // Subtle horizontal wood grain + inner plank seams
          if (!isOuterFrame) {
            const grain = (((x * 3 + y * 5) & 7) === 0) ? 0.92 : 1.0;
            ao = (isDiag ? 1.08 : 0.86) * grain;
            if (!isDiag && (y === 8 || y === 12 || y === 15)) ao = 0.46;
            if (x === 5 || x === 16 || y === 5 || y === 16) ao = 0.54;
          }

          if (isCornerBracket) {
            const isNail = (x === 3 || x === 18) && (y === 3 || y === 18);
            const nz = Math.sqrt(Math.max(0.15, 1 - nx * nx - ny * ny));
            const v = shadeNormal(nx, ny, nz, isNail ? 1.26 : 0.96, 0.72, ll);
            const col = pickDitheredRamp((isNail ? brass : steel).stops, v, x, y);
            setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
            continue;
          }

          const nz = Math.sqrt(Math.max(0.15, 1 - nx * nx - ny * ny));
          const v = shadeNormal(nx, ny, nz, ao, 0.34, ll);
          const col = pickDitheredRamp(wood.stops, v, x, y);
          setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
        }
      }

      if (st >= 1) {
        drawPixelLine(data, w, h, 4, 16, 10, 10, [26, 14, 16], 1);
        drawPixelLine(data, w, h, 10, 10, 16, 7, [26, 14, 16], 1);
        setPx(data, w, h, 11, 9, 234, 186, 118, 255);
      }
      if (st >= 2) {
        drawPixelLine(data, w, h, 6, 5, 11, 11, [26, 14, 16], 1);
        drawPixelLine(data, w, h, 10, 11, 14, 17, [26, 14, 16], 1);
        setPx(data, w, h, 9, 12, 246, 206, 142, 255);
      }

      applyOutline(data, w, h, wood.outline);
      ctx.putImageData(img, 0, 0);
      return c;
    });
  }

  function getPotCanvas(light) {
    const ll = toLocalLight(light, 0);
    const key = cacheKey('pot2', '0', 0, ll);
    return cacheGetOrSet(key, () => {
      const w = 16;
      const h = 18;
      const c = makeCanvas(w, h);
      const ctx = c.getContext('2d');
      const img = ctx.createImageData(w, h);
      const data = img.data;
      const ramp = RAMPS.ceramic;
      const cyan = RAMPS.nexusCyan;
      const gold = RAMPS.gold;
      const cx = 7.5;

      const halfWidths = [0, 0, 2.8, 2.2, 2.6, 4.4, 5.4, 5.8, 5.8, 5.5, 5.0, 4.3, 3.6, 2.9, 2.4, 0, 0, 0];
      for (let y = 2; y <= 14; y++) {
        const hw = halfWidths[y];
        if (hw <= 0) continue;
        for (let x = 1; x <= 14; x++) {
          const dx = (x - cx) / hw;
          if (Math.abs(dx) > 1) continue;
          const dy = (y - 8.5) / 6.0;
          const nx = dx * 0.85;
          const ny = dy * 0.55;
          const nz = Math.sqrt(Math.max(0.1, 1 - nx * nx - ny * ny));
          let useRamp = ramp;
          let ao = 1.0;
          if (y === 3) ao = 0.58;
          else if (y === 7 || y === 11) useRamp = gold;
          else if (y === 8 || y === 9) useRamp = cyan;
          const v = shadeNormal(nx, ny, nz, ao, 0.78, ll);
          const col = pickDitheredRamp(useRamp.stops, v, x, y);
          setPx(data, w, h, x, y, col[0], col[1], col[2], 255);
        }
      }
      setPx(data, w, h, 7, 2, 26, 16, 22, 255);
      setPx(data, w, h, 8, 2, 26, 16, 22, 255);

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
    getPinkTankHullCanvas,
    getPinkTankTurretCanvas,
    getTntWalkerCanvas,
    getSpiderCanvas,
    getAntCanvas,
    getProjectileCanvas,
    getRepairKitCanvas,
    getTntBarrelCanvas,
    getCrateCanvas,
    getPotCanvas,
  };
})();
