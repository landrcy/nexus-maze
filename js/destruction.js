/* ==========================================================================
   js/destruction.js — Infinite-World Organic Voronoi Pixel Shard & Decal Engine
   Faithful to Nexus Tank Remastered:
   - Trig-jittered Voronoi slicing with 1px dark tinted fracture outlines
   - Full pre-break velocity & spin momentum inheritance + gravity hops
   - Settled shards bake permanently onto the owning infinite maze chunk's
     decalCanvas for O(1) rendering cost forever!
   - Persistent pixel scorch craters, tank tread tracks, spider ichor splats,
     and crisp 1–2px sparks/smoke/shell casings!
   ========================================================================== */

window.NM = window.NM || {};

window.NM.Destruction = (() => {
  const OUTLINE = [28, 16, 26];

  class DestructionEngine {
    constructor(maze) {
      this.maze = maze;
      this.shards = [];
      this.particles = [];
      this.shockwaves = [];
    }

    clear() {
      this.shards.length = 0;
      this.particles.length = 0;
      this.shockwaves.length = 0;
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

    // Stamp a persistent scorch crater onto the infinite maze chunk floor
    stampScorch(wx, wy, radius) {
      const r = Math.max(4, Math.round(radius));
      for (let dy = -r; dy <= r; dy++) {
        for (let dx = -r; dx <= r; dx++) {
          const d = Math.hypot(dx, dy);
          if (d > r) continue;
          const px = Math.round(wx + dx);
          const py = Math.round(wy + dy);
          if (this.maze.isWorldWall(px, py)) continue;
          const t = d / r;
          let style = null;
          if (t < 0.46) style = 'rgba(16, 10, 20, 0.58)';
          else if (t < 0.84 && (((px + py) & 1) === 0)) style = 'rgba(32, 20, 32, 0.45)';
          else if (t >= 0.84 && (((px) & 1) === 0 && ((py) & 1) === 0)) style = 'rgba(84, 44, 30, 0.36)';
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
      // 1) Update tumbling Voronoi shards -> bake onto owning maze chunk decalCanvas at rest!
      for (let i = this.shards.length - 1; i >= 0; i--) {
        const s = this.shards[i];
        s.age += dt;
        const prevX = s.x;
        const prevY = s.y;
        s.x += s.vx * dt;
        s.y += s.vy * dt;
        s.angle += s.omega * dt;

        // Bounce cleanly off maze walls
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

      // 2) Update crisp pixel particles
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

      // 3) Update pixel shockwave rings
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

    // Render live tumbling shards, shockwaves & particles (caller clips strictly to visPoly!)
    renderWorld(ctx, camX, camY, viewW, viewH) {
      ctx.imageSmoothingEnabled = false;

      // Pixel shockwaves (stepped pixel circle rings, zero blurry arcs!)
      for (let i = 0; i < this.shockwaves.length; i++) {
        const sw = this.shockwaves[i];
        const sx = Math.round(sw.x - camX);
        const sy = Math.round(sw.y - camY);
        const r = Math.round(sw.r);
        if (sx + r < 0 || sx - r > viewW || sy + r < 0 || sy - r > viewH) continue;
        ctx.fillStyle = sw.color;
        const steps = Math.max(20, Math.round(r * 2.4));
        for (let k = 0; k < steps; k++) {
          const a = (k / steps) * Math.PI * 2;
          const px = Math.round(sx + Math.cos(a) * r);
          const py = Math.round(sy + Math.sin(a) * r);
          ctx.fillRect(px, py, 2, 2);
        }
      }

      // Tumbling Voronoi shards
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

      // Crisp 1-2px sparks & smoke
      for (let i = 0; i < this.particles.length; i++) {
        const p = this.particles[i];
        const sx = p.x - camX;
        const sy = p.y - camY;
        if (sx < -4 || sx > viewW + 4 || sy < -4 || sy > viewH + 4) continue;
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(sx - p.size * 0.5), Math.round(sy - p.size * 0.5), p.size, p.size);
      }
    }
  }

  return { DestructionEngine };
})();
