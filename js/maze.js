/* ==========================================================================
   js/maze.js — Infinite Deterministic Chunk-Streamed Fortress Maze
   - TILE = 36px (generous clearance for 26×24px tanks & corner-sliding)
   - CHUNK_TILES = 12 (432×432px per chunk), infinite in all 4 directions
   - Guaranteed 100% infinite connectivity: spanning-tree per chunk + 2
     deterministic border gateways per shared edge + braided tactical loops
     + occasional 3×3 torch-lit fortress chambers!
   - Pre-baked Nexus Tank Remastered masonry floor + normal-mapped beveled
     amber brick walls + per-chunk persistent decal canvas!
   ========================================================================== */

window.NM = window.NM || {};

window.NM.Maze = (() => {
  const TILE = 36;
  const CHUNK_TILES = 12;
  const CHUNK_PX = TILE * CHUNK_TILES; // 432
  const CELLS = CHUNK_TILES >> 1; // 6

  function hash32(a, b, c) {
    let h = (Math.imul(a | 0, 374761393) + Math.imul(b | 0, 668265263) + Math.imul(c | 0, 2147483647)) ^ 0x5bf03635;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) >>> 0;
  }

  function makeRng(seed) {
    let s = seed >>> 0;
    return () => {
      s = (s + 0x6d2b79f5) >>> 0;
      let t = Math.imul(s ^ (s >>> 15), 1 | s);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function floorDiv(n, d) {
    return Math.floor(n / d);
  }

  function posMod(n, d) {
    return ((n % d) + d) % d;
  }

  class InfiniteMaze {
    constructor(seed = 1337) {
      this.seed = seed >>> 0;
      this.chunks = new Map();
      this.explored = new Set(); // "tx,ty" of floor/wall tiles seen by raycast
      this.spawnPos = { x: 5.5 * TILE, y: 5.5 * TILE };
      this.maxLoadedChunks = 49;
    }

    reset(newSeed) {
      this.seed = (newSeed !== undefined ? newSeed : (Date.now() ^ (Math.random() * 0xffffffff))) >>> 0;
      this.chunks.clear();
      this.explored.clear();
      // Preload 3x3 around spawn so first frame is instant
      for (let cy = -1; cy <= 1; cy++) {
        for (let cx = -1; cx <= 1; cx++) {
          this.getChunk(cx, cy);
        }
      }
    }

    chunkKey(cx, cy) {
      return `${cx},${cy}`;
    }

    getChunk(cx, cy) {
      const key = this.chunkKey(cx, cy);
      let ch = this.chunks.get(key);
      if (ch) return ch;
      ch = this._generateChunk(cx, cy);
      this.chunks.set(key, ch);
      // Light LRU eviction far from active area if player travels huge distances
      if (this.chunks.size > this.maxLoadedChunks) {
        const firstKey = this.chunks.keys().next().value;
        if (firstKey && firstKey !== key) {
          this.chunks.delete(firstKey);
        }
      }
      return ch;
    }

    _generateChunk(cx, cy) {
      const tiles = new Uint8Array(CHUNK_TILES * CHUNK_TILES);
      tiles.fill(1); // Start all walls

      const rng = makeRng(hash32(this.seed, cx * 73856093, cy * 19349663));

      // 1) Carve all 6x6 macro corridor nodes (local even coordinates 2*gx, 2*gy)
      for (let gy = 0; gy < CELLS; gy++) {
        for (let gx = 0; gx < CELLS; gx++) {
          tiles[(gy * 2) * CHUNK_TILES + (gx * 2)] = 0;
        }
      }

      // 2) Randomized DFS spanning tree inside the 6x6 cells -> 100% internal connectivity!
      const visited = new Uint8Array(CELLS * CELLS);
      const stack = [[Math.floor(rng() * CELLS), Math.floor(rng() * CELLS)]];
      visited[stack[0][1] * CELLS + stack[0][0]] = 1;

      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      while (stack.length > 0) {
        const [gx, gy] = stack[stack.length - 1];
        const nbrs = [];
        for (let i = 0; i < 4; i++) {
          const nx = gx + dirs[i][0];
          const ny = gy + dirs[i][1];
          if (nx >= 0 && nx < CELLS && ny >= 0 && ny < CELLS && !visited[ny * CELLS + nx]) {
            nbrs.push([nx, ny]);
          }
        }
        if (nbrs.length === 0) {
          stack.pop();
        } else {
          const [nx, ny] = nbrs[Math.floor(rng() * nbrs.length)];
          visited[ny * CELLS + nx] = 1;
          // Carve connector tile between (gx, gy) and (nx, ny)
          const wx = gx + nx;
          const wy = gy + ny;
          tiles[wy * CHUNK_TILES + wx] = 0;
          stack.push([nx, ny]);
        }
      }

      // 3) Deterministic shared border gateways (2 east gateways + 2 south gateways)
      // Since local x=0 and y=0 are already open even nodes, opening x=11 and y=11
      // guarantees 100% seamless connectivity across every chunk edge forever!
      const eastSeed = hash32(this.seed ^ 0x1a2b3c4d, cx, cy);
      const eRow1 = eastSeed % CELLS;
      const eRow2 = (eRow1 + 2 + ((eastSeed >>> 4) % 3)) % CELLS;
      tiles[(eRow1 * 2) * CHUNK_TILES + (CHUNK_TILES - 1)] = 0;
      tiles[(eRow2 * 2) * CHUNK_TILES + (CHUNK_TILES - 1)] = 0;

      const southSeed = hash32(this.seed ^ 0x7f6e5d4c, cx, cy);
      const sCol1 = southSeed % CELLS;
      const sCol2 = (sCol1 + 2 + ((southSeed >>> 4) % 3)) % CELLS;
      tiles[(CHUNK_TILES - 1) * CHUNK_TILES + (sCol1 * 2)] = 0;
      tiles[(CHUNK_TILES - 1) * CHUNK_TILES + (sCol2 * 2)] = 0;

      // 4) Braiding: open ~26% of interior connector walls for tactical flanking loops
      for (let gy = 0; gy < CELLS; gy++) {
        for (let gx = 0; gx < CELLS; gx++) {
          if (gx < CELLS - 1) {
            const idx = (gy * 2) * CHUNK_TILES + (gx * 2 + 1);
            if (tiles[idx] === 1 && rng() < 0.26) tiles[idx] = 0;
          }
          if (gy < CELLS - 1) {
            const idx = (gy * 2 + 1) * CHUNK_TILES + (gx * 2);
            if (tiles[idx] === 1 && rng() < 0.26) tiles[idx] = 0;
          }
        }
      }

      const torches = [];
      const isSpawn = cx === 0 && cy === 0;

      if (isSpawn) {
        // Guaranteed clean 3x3 starting sanctuary courtyard at local (4..6, 4..6)
        for (let ly = 4; ly <= 6; ly++) {
          for (let lx = 4; lx <= 6; lx++) {
            tiles[ly * CHUNK_TILES + lx] = 0;
          }
        }
        // Open 4 clean exits around the courtyard so player can explore immediately in any direction
        tiles[3 * CHUNK_TILES + 5] = 0;
        tiles[7 * CHUNK_TILES + 5] = 0;
        tiles[5 * CHUNK_TILES + 3] = 0;
        tiles[5 * CHUNK_TILES + 7] = 0;
        // 4 warm sanctuary braziers on the courtyard corners
        torches.push(
          { x: 4.18 * TILE, y: 4.18 * TILE },
          { x: 6.82 * TILE, y: 4.18 * TILE },
          { x: 4.18 * TILE, y: 6.82 * TILE },
          { x: 6.82 * TILE, y: 6.82 * TILE }
        );
      } else {
        // ~48% of chunks contain a carved 3x3 ambush/torch chamber for awesome pacing!
        if (rng() < 0.48) {
          const rx = 2 + Math.floor(rng() * 3) * 2; // 2, 4, or 6
          const ry = 2 + Math.floor(rng() * 3) * 2;
          for (let dy = 0; dy <= 2; dy++) {
            for (let dx = 0; dx <= 2; dx++) {
              tiles[(ry + dy) * CHUNK_TILES + (rx + dx)] = 0;
            }
          }
          torches.push({
            x: (cx * CHUNK_TILES + rx + 1.5) * TILE,
            y: (cy * CHUNK_TILES + ry + 1.5) * TILE,
          });
        }
        // Add 1-2 atmospheric corridor torches
        for (let t = 0; t < 2; t++) {
          const gx = Math.floor(rng() * CELLS);
          const gy = Math.floor(rng() * CELLS);
          torches.push({
            x: (cx * CHUNK_TILES + gx * 2 + 0.5) * TILE,
            y: (cy * CHUNK_TILES + gy * 2 + 0.5) * TILE,
          });
        }
      }

      // Collect candidate enemy spawn floor tiles inside this chunk
      const spawnNodes = [];
      for (let ly = 0; ly < CHUNK_TILES; ly++) {
        for (let lx = 0; lx < CHUNK_TILES; lx++) {
          if (tiles[ly * CHUNK_TILES + lx] === 0) {
            const tx = cx * CHUNK_TILES + lx;
            const ty = cy * CHUNK_TILES + ly;
            // Keep spawn courtyard safe!
            if (isSpawn && lx >= 3 && lx <= 7 && ly >= 3 && ly <= 7) continue;
            spawnNodes.push({ tx, ty, x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE });
          }
        }
      }

      const chunk = {
        cx,
        cy,
        tiles,
        torches,
        spawnNodes,
        spawned: false,
        floorCanvas: document.createElement('canvas'),
        wallCanvas: document.createElement('canvas'),
        decalCanvas: document.createElement('canvas'),
        dctx: null,
      };
      chunk.floorCanvas.width = CHUNK_PX;
      chunk.floorCanvas.height = CHUNK_PX;
      chunk.wallCanvas.width = CHUNK_PX;
      chunk.wallCanvas.height = CHUNK_PX;
      chunk.decalCanvas.width = CHUNK_PX;
      chunk.decalCanvas.height = CHUNK_PX;
      chunk.dctx = chunk.decalCanvas.getContext('2d');
      chunk.dctx.imageSmoothingEnabled = false;

      this._bakeChunkVisuals(chunk, isSpawn);
      return chunk;
    }

    _bakeChunkVisuals(chunk, isSpawn) {
      const { cx, cy, tiles } = chunk;
      const fctx = chunk.floorCanvas.getContext('2d');
      const wctx = chunk.wallCanvas.getContext('2d');
      fctx.imageSmoothingEnabled = false;
      wctx.imageSmoothingEnabled = false;

      // 1) Rich Nexus Tank Masonry Floor (#231d2e mortar, staggered stone slabs, #352d46 top bevel)
      fctx.fillStyle = '#231d2e';
      fctx.fillRect(0, 0, CHUNK_PX, CHUNK_PX);

      const tileW = 18;
      const tileH = 12;
      const brickCols = ['#272133', '#292336', '#2c253a', '#2e273d'];

      for (let row = 0; row * tileH < CHUNK_PX; row++) {
        const y = row * tileH;
        const gRow = cy * (CHUNK_PX / tileH) + row;
        const xOff = (gRow & 1) ? 9 : 0;
        for (let col = -1; col * tileW < CHUNK_PX + tileW; col++) {
          const x = col * tileW + xOff;
          const h = hash32(cx * 31 + col + 17, cy * 37 + row + 31, this.seed);
          fctx.fillStyle = brickCols[h & 3];
          fctx.fillRect(x + 1, y + 1, tileW - 2, tileH - 2);
          // 1px crisp top highlight bevel
          fctx.fillStyle = '#352d46';
          fctx.fillRect(x + 1, y + 1, tileW - 2, 1);
          // Occasional tiny weathered stone chip
          if ((h & 15) === 0) {
            fctx.fillStyle = '#1f1929';
            fctx.fillRect(x + 3 + (h % 9), y + 4 + ((h >>> 4) % 4), 2, 2);
          }
        }
      }

      // Carved Sanctuary Nexus Seal on starting courtyard floor (homage to Nexus Tank!)
      if (isSpawn) {
        const ncx = Math.round(5.5 * TILE);
        const ncy = Math.round(5.5 * TILE);
        for (let dy = -26; dy <= 26; dy++) {
          for (let dx = -26; dx <= 26; dx++) {
            const d = Math.hypot(dx, dy);
            if (d > 25.5) continue;
            if (d > 23.5) fctx.fillStyle = '#191424';
            else if (d > 21.5) fctx.fillStyle = '#265c72';
            else if (d > 17.5) fctx.fillStyle = '#2e2940';
            else if (d > 16.0) fctx.fillStyle = '#224c60';
            else fctx.fillStyle = ((dx + dy) & 1) ? '#272338' : '#2d2840';
            fctx.fillRect(ncx + dx, ncy + dy, 1, 1);
          }
        }
        // Subtle glowing cyan diamond emblem in courtyard center
        fctx.fillStyle = '#2c94b4';
        for (let r = -6; r <= 6; r++) {
          const span = 6 - Math.abs(r);
          fctx.fillRect(ncx - span, ncy + r, span * 2 + 1, 1);
        }
        fctx.fillStyle = '#6ce4f8';
        fctx.fillRect(ncx - 2, ncy - 2, 5, 5);
        fctx.fillStyle = '#c8fbff';
        fctx.fillRect(ncx - 1, ncy - 1, 3, 3);
      }

      // 2) Crisp 3px floor drop shadows cast by solid maze walls + Normal-Mapped Amber Brick Walls
      const Sprites = window.NM.Sprites;
      const wallRamp = Sprites.RAMPS.amberWall;
      const ironRamp = Sprites.RAMPS.darkSteel;

      const wallImg = wctx.createImageData(CHUNK_PX, CHUNK_PX);
      const wd = wallImg.data;

      for (let ly = 0; ly < CHUNK_TILES; ly++) {
        for (let lx = 0; lx < CHUNK_TILES; lx++) {
          if (tiles[ly * CHUNK_TILES + lx] !== 1) continue;

          const wx0 = lx * TILE;
          const wy0 = ly * TILE;

          // Cast 4px floor shadow south & 3px east onto open floor tiles
          fctx.fillStyle = 'rgba(10, 6, 18, 0.46)';
          if (ly + 1 < CHUNK_TILES && tiles[(ly + 1) * CHUNK_TILES + lx] === 0) {
            fctx.fillRect(wx0 + 2, wy0 + TILE, TILE, 4);
          }
          if (lx + 1 < CHUNK_TILES && tiles[ly * CHUNK_TILES + (lx + 1)] === 0) {
            fctx.fillRect(wx0 + TILE, wy0 + 2, 3, TILE + 2);
          }

          // Check neighboring tiles within chunk for clean continuous masonry & iron pillar caps
          const nUp = ly > 0 ? tiles[(ly - 1) * CHUNK_TILES + lx] === 1 : ((lx & 1) === 1);
          const nDn = ly < CHUNK_TILES - 1 ? tiles[(ly + 1) * CHUNK_TILES + lx] === 1 : ((lx & 1) === 1);
          const nLt = lx > 0 ? tiles[ly * CHUNK_TILES + (lx - 1)] === 1 : ((ly & 1) === 1);
          const nRt = lx < CHUNK_TILES - 1 ? tiles[ly * CHUNK_TILES + (lx + 1)] === 1 : ((ly & 1) === 1);

          // Pillar intersections get reinforced dark-steel bastion corner caps!
          const isPillar = ((lx & 1) === 1) && ((ly & 1) === 1);

          for (let py = 0; py < TILE; py++) {
            for (let px = 0; px < TILE; px++) {
              const ox = wx0 + px;
              const oy = wy0 + py;
              const o = (oy * CHUNK_PX + ox) << 2;

              // 1px dark tinted outer wall outline only on exposed wall edges
              const edgeTop = !nUp && py === 0;
              const edgeBot = !nDn && py === TILE - 1;
              const edgeLeft = !nLt && px === 0;
              const edgeRight = !nRt && px === TILE - 1;
              if (edgeTop || edgeBot || edgeLeft || edgeRight) {
                wd[o] = 28; wd[o + 1] = 16; wd[o + 2] = 22; wd[o + 3] = 255;
                continue;
              }

              // Beveled stone normals on exposed wall faces
              let nx = 0;
              let ny = 0;
              let ao = 1.0;

              if (!nLt && px <= 3) nx = -0.78;
              else if (!nRt && px >= TILE - 4) nx = 0.78;
              if (!nUp && py <= 3) ny = -0.82;
              else if (!nDn && py >= TILE - 4) ny = 0.82;

              const gx = cx * CHUNK_PX + ox;
              const gy = cy * CHUNK_PX + oy;
              const mortarY = (posMod(gy, 9) === 0);
              const mortarX = (posMod(gx + floorDiv(gy, 9) * 9, 18) === 0);
              if (mortarY || mortarX) ao = 0.56;

              // Subtle iron corner cap inlay on intersection pillars (matches Nexus Tank corner bastions!)
              const inIronCap = isPillar && px >= 10 && px <= TILE - 11 && py >= 10 && py <= TILE - 11;
              if (isPillar && (px === 9 || px === TILE - 10 || py === 9 || py === TILE - 10) &&
                  px >= 9 && px <= TILE - 10 && py >= 9 && py <= TILE - 10) {
                ao = 0.45;
              }

              const useRamp = inIronCap ? ironRamp : wallRamp;
              if (inIronCap && ((px === 12 || px === TILE - 13) && (py === 12 || py === TILE - 13))) {
                ao = 1.25; // Brass/steel corner rivet
              }

              const nz = Math.sqrt(Math.max(0.15, 1 - nx * nx - ny * ny));
              const ndotl = Math.max(0, nx * -0.26 + ny * -0.68 + nz * 0.68);
              const v = (0.24 + ndotl * 0.74) * ao;
              const col = Sprites.pickDitheredRamp(useRamp.stops, v, gx, gy);
              wd[o] = col[0]; wd[o + 1] = col[1]; wd[o + 2] = col[2]; wd[o + 3] = 255;
            }
          }
        }
      }

      wctx.putImageData(wallImg, 0, 0);
    }

    // Fast O(1) tile query at any global integer tile coordinate (tx, ty)
    isWall(tx, ty) {
      const cx = floorDiv(tx, CHUNK_TILES);
      const cy = floorDiv(ty, CHUNK_TILES);
      const ch = this.getChunk(cx, cy);
      const lx = posMod(tx, CHUNK_TILES);
      const ly = posMod(ty, CHUNK_TILES);
      return ch.tiles[ly * CHUNK_TILES + lx] === 1;
    }

    isWorldWall(wx, wy) {
      return this.isWall(Math.floor(wx / TILE), Math.floor(wy / TILE));
    }

    // Stamp permanent pixel decals onto the appropriate chunk's decalCanvas!
    getDecalTarget(wx, wy) {
      const tx = Math.floor(wx / TILE);
      const ty = Math.floor(wy / TILE);
      const cx = floorDiv(tx, CHUNK_TILES);
      const cy = floorDiv(ty, CHUNK_TILES);
      const ch = this.getChunk(cx, cy);
      return {
        ctx: ch.dctx,
        lx: wx - cx * CHUNK_PX,
        ly: wy - cy * CHUNK_PX,
      };
    }

    // Smooth circle-vs-tile-AABB collision with buttery corner sliding!
    resolveCircleWalls(obj, r) {
      let hit = false;
      const minTx = Math.floor((obj.x - r - 1) / TILE);
      const maxTx = Math.floor((obj.x + r + 1) / TILE);
      const minTy = Math.floor((obj.y - r - 1) / TILE);
      const maxTy = Math.floor((obj.y + r + 1) / TILE);

      for (let ty = minTy; ty <= maxTy; ty++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
          if (!this.isWall(tx, ty)) continue;
          const bx = tx * TILE;
          const by = ty * TILE;
          const cx = Math.max(bx, Math.min(obj.x, bx + TILE));
          const cy = Math.max(by, Math.min(obj.y, by + TILE));
          const dx = obj.x - cx;
          const dy = obj.y - cy;
          const d2 = dx * dx + dy * dy;
          if (d2 < r * r) {
            hit = true;
            const d = Math.sqrt(d2);
            if (d > 0.0001) {
              const pen = r - d;
              obj.x += (dx / d) * pen;
              obj.y += (dy / d) * pen;
            } else {
              const dl = Math.abs(obj.x - bx);
              const dr = Math.abs(bx + TILE - obj.x);
              const dt = Math.abs(obj.y - by);
              const db = Math.abs(by + TILE - obj.y);
              const m = Math.min(dl, dr, dt, db);
              if (m === dl) obj.x = bx - r;
              else if (m === dr) obj.x = bx + TILE + r;
              else if (m === dt) obj.y = by - r;
              else obj.y = by + TILE + r;
            }
          }
        }
      }
      return hit;
    }

    pointHitsWall(x, y, r = 2) {
      const minTx = Math.floor((x - r) / TILE);
      const maxTx = Math.floor((x + r) / TILE);
      const minTy = Math.floor((y - r) / TILE);
      const maxTy = Math.floor((y + r) / TILE);
      for (let ty = minTy; ty <= maxTy; ty++) {
        for (let tx = minTx; tx <= maxTx; tx++) {
          if (this.isWall(tx, ty)) return true;
        }
      }
      return false;
    }

    // Lightweight bounded grid BFS so Spiders, TNT Walkers, & Enemy Tanks navigate corners smoothly!
    findNextStepWorld(fromX, fromY, toX, toY, maxNodes = 84) {
      const stx = Math.floor(fromX / TILE);
      const sty = Math.floor(fromY / TILE);
      const gtx = Math.floor(toX / TILE);
      const gty = Math.floor(toY / TILE);
      if (stx === gtx && sty === gty) return { x: toX, y: toY };

      const startKey = `${stx},${sty}`;
      const goalKey = `${gtx},${gty}`;
      const queue = [[stx, sty]];
      const parent = new Map();
      parent.set(startKey, null);

      let head = 0;
      let found = false;
      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];

      while (head < queue.length && head < maxNodes) {
        const [tx, ty] = queue[head++];
        const curKey = `${tx},${ty}`;
        if (curKey === goalKey) {
          found = true;
          break;
        }
        for (let i = 0; i < 4; i++) {
          const nx = tx + dirs[i][0];
          const ny = ty + dirs[i][1];
          const nk = `${nx},${ny}`;
          if (parent.has(nk) || this.isWall(nx, ny)) continue;
          parent.set(nk, [tx, ty]);
          queue.push([nx, ny]);
        }
      }

      if (!found) return null;

      // Backtrack from goal to find the immediate next tile after start
      let cur = [gtx, gty];
      let prev = parent.get(goalKey);
      while (prev && (prev[0] !== stx || prev[1] !== sty)) {
        cur = prev;
        prev = parent.get(`${cur[0]},${cur[1]}`);
      }
      return { x: (cur[0] + 0.5) * TILE, y: (cur[1] + 0.5) * TILE };
    }
  }

  return { InfiniteMaze, TILE, CHUNK_TILES, CHUNK_PX, floorDiv, posMod };
})();
