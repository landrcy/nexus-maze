/* ==========================================================================
   js/maze.js — Giant Fixed-Size (68×68) Prebuilt-Room Fortress Labyrinth
   - Giant bounded map (68×68 tiles = 2,448×2,448 px) with steel outer wall
   - 7 handcrafted prebuilt room archetypes stamped across all quadrants:
       1. Grand Sanctuary  (central Nexus cyan seal + 4 archways)
       2. Munitions Depot  (steel floor grates + tactical barrels & crates)
       3. Pillar Hall      (symmetrical amber-iron colonnade sightlines)
       4. Brood Nest       (cracked violet brood stone — Ant Swarms & Spiders)
       5. Tank Garage      (armored concrete vehicle bays — Crimson & Pink Tanks)
       6. Crossroads Plaza (open square stone courtyard + central plinth)
       7. Treasury Vault   (golden stone floor trim + glazed urns & supply)
   - Connected via Prim's MST + 45% tactical loop corridors (randomly carved
     winding paths) -> mathematically 100% connected across the entire map!
   - Curated sparse placeables (~60 props across entire giant map, never jammed!)
   ========================================================================== */

window.NM = window.NM || {};

window.NM.Maze = (() => {
  const TILE = 36;
  const MAP_TILES = 68;
  const CHUNK_TILES = 12;
  const CHUNK_PX = TILE * CHUNK_TILES; // 432
  const GLOBAL_SEED = 20261214;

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

  // Handcrafted Prebuilt Room Blueprints (interior grid; surrounding border carved by doorways)
  // Legend: . floor | # pillar | T torch | C crate | B TNT barrel | P ceramic urn | N sanctuary seal
  const ROOM_BLUEPRINTS = {
    sanctuary: {
      name: 'GRAND SANCTUARY',
      theme: 'sanctuary',
      enemies: ['tank', 'spider'],
      rows: [
        'T.C...B.T',
        '.........',
        '..#...#..',
        '.........',
        '....N....',
        '.........',
        '..#...#..',
        '.........',
        'T.P...C.T',
      ],
    },
    depot: {
      name: 'MUNITIONS DEPOT',
      theme: 'depot',
      enemies: ['tnt', 'tank', 'pinkTank'],
      rows: [
        'T..C.B..T',
        '.........',
        '..#...#..',
        '.B.....C.',
        '..#...#..',
        '.........',
        'T..P....T',
      ],
    },
    pillars: {
      name: 'PILLAR HALL',
      theme: 'pillars',
      enemies: ['pinkTank', 'tank', 'spider'],
      rows: [
        'T.........T',
        '..#..#..#..',
        '.....C.....',
        '.P.......B.',
        '...........',
        '..#..#..#..',
        'T.........T',
      ],
    },
    nest: {
      name: 'BROOD NEST',
      theme: 'nest',
      enemies: ['antSwarm', 'spider'],
      rows: [
        'T.......T',
        '..P...B..',
        '.........',
        '...#.#...',
        '.........',
        '...#.#...',
        '.........',
        '..C...P..',
        'T.......T',
      ],
    },
    garage: {
      name: 'TANK GARAGE',
      theme: 'garage',
      enemies: ['tank', 'pinkTank', 'tnt'],
      rows: [
        'T..C...C..T',
        '...........',
        '.#.......#.',
        '.....B.....',
        '...........',
        '.#.......#.',
        'T....P....T',
      ],
    },
    courtyard: {
      name: 'CROSSROADS PLAZA',
      theme: 'courtyard',
      enemies: ['pinkTank', 'antSwarm', 'tnt'],
      rows: [
        'T.....T',
        '.C...P.',
        '.......',
        '...#...',
        '.......',
        '.B...C.',
        'T.....T',
      ],
    },
    vault: {
      name: 'TREASURY VAULT',
      theme: 'vault',
      enemies: ['tnt', 'spider', 'antSwarm'],
      rows: [
        'T.P.P.T',
        '.......',
        '.C...C.',
        '.......',
        '...B...',
        '.......',
        'T.P...T',
      ],
    },
  };

  const ROOM_POOL = ['depot', 'pillars', 'nest', 'garage', 'courtyard', 'vault'];

  class GiantFortressMaze {
    constructor(seed = GLOBAL_SEED) {
      this.seed = seed >>> 0;
      this.tiles = new Uint8Array(MAP_TILES * MAP_TILES);
      this.roomGrid = new Int16Array(MAP_TILES * MAP_TILES);
      this.rooms = [];
      this.torches = [];
      this.initialProps = [];
      this.chunks = new Map();
      this.explored = new Set();
      this.spawnPos = { x: 34.5 * TILE, y: 34.5 * TILE };
      this.reset(this.seed);
    }

    reset(newSeed = GLOBAL_SEED) {
      this.seed = (newSeed >>> 0);
      this.tiles.fill(1); // Start solid fortress stone
      this.roomGrid.fill(-1);
      this.rooms = [];
      this.torches = [];
      this.initialProps = [];
      this.chunks.clear();
      this.explored.clear();

      this._buildGiantFortress();
      this._prebakeAllChunks();
    }

    _setTile(tx, ty, val) {
      if (tx <= 0 || ty <= 0 || tx >= MAP_TILES - 1 || ty >= MAP_TILES - 1) return;
      this.tiles[ty * MAP_TILES + tx] = val;
    }

    _buildGiantFortress() {
      const rng = makeRng(this.seed);

      const canPlaceRoom = (x0, y0, w, h) => {
        if (x0 < 2 || y0 < 2 || x0 + w >= MAP_TILES - 2 || y0 + h >= MAP_TILES - 2) return false;
        // Leave >= 2 solid tiles margin around every room so connecting corridors feel distinct
        for (let y = y0 - 2; y < y0 + h + 2; y++) {
          for (let x = x0 - 2; x < x0 + w + 2; x++) {
            if (this.roomGrid[y * MAP_TILES + x] !== -1) return false;
          }
        }
        return true;
      };

      const stampRoom = (kind, x0, y0) => {
        const bp = ROOM_BLUEPRINTS[kind];
        const h = bp.rows.length;
        const w = bp.rows[0].length;
        const id = this.rooms.length;
        const room = {
          id,
          kind,
          name: bp.name,
          theme: bp.theme,
          enemies: bp.enemies,
          x: x0,
          y: y0,
          w,
          h,
          cx: Math.floor(x0 + w * 0.5),
          cy: Math.floor(y0 + h * 0.5),
          openTiles: [],
        };

        for (let ry = 0; ry < h; ry++) {
          const row = bp.rows[ry];
          for (let rx = 0; rx < w; rx++) {
            const ch = row[rx];
            const tx = x0 + rx;
            const ty = y0 + ry;
            this.roomGrid[ty * MAP_TILES + tx] = id;

            if (ch === '#') {
              this._setTile(tx, ty, 1);
            } else {
              this._setTile(tx, ty, 0);
              room.openTiles.push({ tx, ty, x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE });
              const wx = (tx + 0.5) * TILE;
              const wy = (ty + 0.5) * TILE;

              if (ch === 'T') {
                this.torches.push({ x: wx, y: wy, tx, ty });
              } else if (ch === 'C') {
                this.initialProps.push({ id: `p_${tx}_${ty}`, kind: 'crate', x: wx, y: wy });
              } else if (ch === 'B') {
                this.initialProps.push({ id: `p_${tx}_${ty}`, kind: 'barrel', x: wx, y: wy });
              } else if (ch === 'P') {
                this.initialProps.push({ id: `p_${tx}_${ty}`, kind: 'pot', x: wx, y: wy });
              } else if (ch === 'N') {
                this.spawnPos = { x: wx, y: wy };
              }
            }
          }
        }

        this.rooms.push(room);
        return room;
      };

      // 1) Stamp Grand Sanctuary right in the heart of the 68x68 fortress!
      stampRoom('sanctuary', 30, 30);

      // 2) Distribute handcrafted prebuilt rooms across a jittered 4×4 sector grid + extra fills
      const sectorSize = 15;
      let poolCursor = 0;
      const shuffledPool = [...ROOM_POOL];
      for (let i = shuffledPool.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        [shuffledPool[i], shuffledPool[j]] = [shuffledPool[j], shuffledPool[i]];
      }

      for (let sy = 0; sy < 4; sy++) {
        for (let sx = 0; sx < 4; sx++) {
          const baseX = 3 + sx * sectorSize;
          const baseY = 3 + sy * sectorSize;
          for (let tries = 0; tries < 14; tries++) {
            const kind = shuffledPool[(poolCursor + tries) % shuffledPool.length];
            const bp = ROOM_BLUEPRINTS[kind];
            const w = bp.rows[0].length;
            const h = bp.rows.length;
            const rx = baseX + Math.floor(rng() * Math.max(1, sectorSize - w - 1));
            const ry = baseY + Math.floor(rng() * Math.max(1, sectorSize - h - 1));
            if (canPlaceRoom(rx, ry, w, h)) {
              stampRoom(kind, rx, ry);
              poolCursor++;
              break;
            }
          }
        }
      }

      // Try fitting 4 bonus rooms in any remaining spacious gaps
      for (let attempt = 0; attempt < 90 && this.rooms.length < 19; attempt++) {
        const kind = ROOM_POOL[Math.floor(rng() * ROOM_POOL.length)];
        const bp = ROOM_BLUEPRINTS[kind];
        const w = bp.rows[0].length;
        const h = bp.rows.length;
        const rx = 3 + Math.floor(rng() * (MAP_TILES - w - 6));
        const ry = 3 + Math.floor(rng() * (MAP_TILES - h - 6));
        if (canPlaceRoom(rx, ry, w, h)) {
          stampRoom(kind, rx, ry);
        }
      }

      // 3) Connect ALL prebuilt rooms using Prim's Minimum Spanning Tree + 45% tactical loop paths!
      const n = this.rooms.length;
      const connected = new Set([0]);
      const edges = [];

      while (connected.size < n) {
        let bestA = -1;
        let bestB = -1;
        let bestD = 1e9;
        for (const a of connected) {
          for (let b = 0; b < n; b++) {
            if (connected.has(b)) continue;
            const d = Math.hypot(this.rooms[a].cx - this.rooms[b].cx, this.rooms[a].cy - this.rooms[b].cy);
            if (d < bestD) { bestD = d; bestA = a; bestB = b; }
          }
        }
        if (bestB === -1) break;
        connected.add(bestB);
        edges.push([bestA, bestB]);
      }

      // Add extra cycle loop edges between nearby rooms so there are flanking routes everywhere!
      const edgeKeys = new Set(edges.map(([a, b]) => (a < b ? `${a}-${b}` : `${b}-${a}`)));
      for (let a = 0; a < n; a++) {
        // Find 2 nearest rooms not yet directly linked
        const cands = [];
        for (let b = 0; b < n; b++) {
          if (a === b) continue;
          const key = a < b ? `${a}-${b}` : `${b}-${a}`;
          if (edgeKeys.has(key)) continue;
          const d = Math.hypot(this.rooms[a].cx - this.rooms[b].cx, this.rooms[a].cy - this.rooms[b].cy);
          if (d < 28) cands.push({ b, d, key });
        }
        cands.sort((u, v) => u.d - v.d);
        if (cands.length > 0 && rng() < 0.58) {
          edges.push([a, cands[0].b]);
          edgeKeys.add(cands[0].key);
        }
      }

      // Helper: carve a winding random path from (x1, y1) to (x2, y2) with dogleg bends!
      const carveLine = (x0, y0, x1, y1, wide = false) => {
        let x = x0;
        let y = y0;
        while (x !== x1) {
          this._setTile(x, y, 0);
          if (wide) this._setTile(x, y + 1, 0);
          x += x < x1 ? 1 : -1;
        }
        while (y !== y1) {
          this._setTile(x, y, 0);
          if (wide) this._setTile(x + 1, y, 0);
          y += y < y1 ? 1 : -1;
        }
        this._setTile(x1, y1, 0);
      };

      const carveWindingCorridor = (roomA, roomB) => {
        const ax = roomA.cx;
        const ay = roomA.cy;
        const bx = roomB.cx;
        const by = roomB.cy;
        const wide = rng() < 0.25; // Occasional 2-tile wide main boulevard!

        if (rng() < 0.55) {
          // Z-bend winding corridor (adds awesome maze corners & raycast peek spots!)
          const midX = Math.max(2, Math.min(MAP_TILES - 3, Math.round((ax + bx) * 0.5 + (rng() - 0.5) * 6)));
          carveLine(ax, ay, midX, ay, wide);
          carveLine(midX, ay, midX, by, wide);
          carveLine(midX, by, bx, by, wide);
        } else {
          // Vertical Z-bend winding corridor
          const midY = Math.max(2, Math.min(MAP_TILES - 3, Math.round((ay + by) * 0.5 + (rng() - 0.5) * 6)));
          carveLine(ax, ay, ax, midY, wide);
          carveLine(ax, midY, bx, midY, wide);
          carveLine(bx, midY, bx, by, wide);
        }

        // Occasional corridor wall torch at midpoint
        if (rng() < 0.45) {
          const mx = Math.round((ax + bx) * 0.5);
          const my = Math.round((ay + by) * 0.5);
          if (!this.isWall(mx, my)) {
            this.torches.push({ x: (mx + 0.5) * TILE, y: (my + 0.5) * TILE, tx: mx, ty: my });
          }
        }
      };

      for (let i = 0; i < edges.length; i++) {
        carveWindingCorridor(this.rooms[edges[i][0]], this.rooms[edges[i][1]]);
      }

      // 4) Carve 4 clean cardinal archways out of Grand Sanctuary center so all 4 directions open immediately!
      const s = this.rooms[0];
      carveLine(s.cx, s.y - 1, s.cx, Math.max(3, s.y - 7), false);
      carveLine(s.cx, s.y + s.h, s.cx, Math.min(MAP_TILES - 4, s.y + s.h + 6), false);
      carveLine(s.x - 1, s.cy, Math.max(3, s.x - 7), s.cy, false);
      carveLine(s.x + s.w, s.cy, Math.min(MAP_TILES - 4, s.x + s.w + 6), s.cy, false);

      // Keep solid outer perimeter intact (tx = 0, MAP_TILES - 1, ty = 0, MAP_TILES - 1)
      for (let i = 0; i < MAP_TILES; i++) {
        this.tiles[i] = 1;
        this.tiles[(MAP_TILES - 1) * MAP_TILES + i] = 1;
        this.tiles[i * MAP_TILES] = 1;
        this.tiles[i * MAP_TILES + (MAP_TILES - 1)] = 1;
      }

      // Remove any initial prop that accidentally sits on a wall tile
      this.initialProps = this.initialProps.filter((pr) => !this.isWorldWall(pr.x, pr.y));
    }

    _prebakeAllChunks() {
      const numChunks = Math.ceil(MAP_TILES / CHUNK_TILES); // 6x6 visual chunks
      for (let cy = 0; cy < numChunks; cy++) {
        for (let cx = 0; cx < numChunks; cx++) {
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

      ch = {
        cx,
        cy,
        torches: [],
        floorCanvas: document.createElement('canvas'),
        wallCanvas: document.createElement('canvas'),
        decalCanvas: document.createElement('canvas'),
        dctx: null,
      };
      ch.floorCanvas.width = CHUNK_PX;
      ch.floorCanvas.height = CHUNK_PX;
      ch.wallCanvas.width = CHUNK_PX;
      ch.wallCanvas.height = CHUNK_PX;
      ch.decalCanvas.width = CHUNK_PX;
      ch.decalCanvas.height = CHUNK_PX;
      ch.dctx = ch.decalCanvas.getContext('2d');
      ch.dctx.imageSmoothingEnabled = false;

      // Attach torches located in this chunk
      const minTx = cx * CHUNK_TILES;
      const maxTx = minTx + CHUNK_TILES - 1;
      const minTy = cy * CHUNK_TILES;
      const maxTy = minTy + CHUNK_TILES - 1;
      for (let i = 0; i < this.torches.length; i++) {
        const tr = this.torches[i];
        if (tr.tx >= minTx && tr.tx <= maxTx && tr.ty >= minTy && tr.ty <= maxTy) {
          ch.torches.push(tr);
        }
      }

      this._bakeChunkVisuals(ch);
      this.chunks.set(key, ch);
      return ch;
    }

    _bakeChunkVisuals(chunk) {
      const { cx, cy } = chunk;
      const fctx = chunk.floorCanvas.getContext('2d');
      const wctx = chunk.wallCanvas.getContext('2d');
      fctx.imageSmoothingEnabled = false;
      wctx.imageSmoothingEnabled = false;

      // 1) Base Nexus Tank Masonry Floor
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
          fctx.fillStyle = '#352d46';
          fctx.fillRect(x + 1, y + 1, tileW - 2, 1);
          if ((h & 15) === 0) {
            fctx.fillStyle = '#1f1929';
            fctx.fillRect(x + 3 + (h % 9), y + 4 + ((h >>> 4) % 4), 2, 2);
          }
        }
      }

      // 2) Prebuilt Room Architectural Floor Accents (Sanctuary Seal, Depot Grates, Brood Veins, Vault Trim!)
      const baseTx = cx * CHUNK_TILES;
      const baseTy = cy * CHUNK_TILES;

      for (let ly = 0; ly < CHUNK_TILES; ly++) {
        for (let lx = 0; lx < CHUNK_TILES; lx++) {
          const tx = baseTx + lx;
          const ty = baseTy + ly;
          if (tx < 0 || ty < 0 || tx >= MAP_TILES || ty >= MAP_TILES) continue;
          const rid = this.roomGrid[ty * MAP_TILES + tx];
          if (rid < 0 || this.isWall(tx, ty)) continue;
          const room = this.rooms[rid];
          const px = lx * TILE;
          const py = ly * TILE;

          if (room.theme === 'depot' && ((tx + ty) & 1) === 0) {
            // Subtle riveted iron floor grate plate
            fctx.fillStyle = 'rgba(18, 22, 34, 0.45)';
            fctx.fillRect(px + 4, py + 4, TILE - 8, TILE - 8);
            fctx.fillStyle = 'rgba(72, 82, 108, 0.35)';
            for (let gy = 6; gy < TILE - 6; gy += 6) {
              fctx.fillRect(px + 6, py + gy, TILE - 12, 2);
            }
          } else if (room.theme === 'nest') {
            // Subtle dark-violet organic brood resin veins
            const h = hash32(tx, ty, 77);
            if ((h & 3) === 0) {
              fctx.fillStyle = 'rgba(84, 34, 108, 0.34)';
              fctx.fillRect(px + 6 + (h % 12), py + 6 + ((h >>> 4) % 12), 10, 4);
              fctx.fillStyle = 'rgba(142, 64, 178, 0.25)';
              fctx.fillRect(px + 8 + (h % 12), py + 7 + ((h >>> 4) % 12), 6, 2);
            }
          } else if (room.theme === 'garage') {
            // Armored bay caution stripes along room borders
            if (tx === room.x || tx === room.x + room.w - 1 || ty === room.y || ty === room.y + room.h - 1) {
              fctx.fillStyle = 'rgba(200, 131, 44, 0.22)';
              fctx.fillRect(px + 2, py + 2, TILE - 4, 3);
            }
          } else if (room.theme === 'vault') {
            // Golden inlay border carpet
            fctx.fillStyle = 'rgba(218, 162, 54, 0.16)';
            fctx.fillRect(px + 2, py + 2, TILE - 4, TILE - 4);
            fctx.fillStyle = '#261f34';
            fctx.fillRect(px + 5, py + 5, TILE - 10, TILE - 10);
          }
        }
      }

      // Stamp Grand Sanctuary Nexus Cyan Seal onto the chunk containing (34.5, 34.5)!
      const sOffX = this.spawnPos.x - cx * CHUNK_PX;
      const sOffY = this.spawnPos.y - cy * CHUNK_PX;
      if (sOffX > -36 && sOffX < CHUNK_PX + 36 && sOffY > -36 && sOffY < CHUNK_PX + 36) {
        const ncx = Math.round(sOffX);
        const ncy = Math.round(sOffY);
        for (let dy = -30; dy <= 30; dy++) {
          for (let dx = -30; dx <= 30; dx++) {
            const d = Math.hypot(dx, dy);
            if (d > 29.5) continue;
            if (d > 27.5) fctx.fillStyle = '#191424';
            else if (d > 25.0) fctx.fillStyle = '#265c72';
            else if (d > 20.5) fctx.fillStyle = '#2e2940';
            else if (d > 18.8) fctx.fillStyle = '#224c60';
            else fctx.fillStyle = ((dx + dy) & 1) ? '#272338' : '#2d2840';
            fctx.fillRect(ncx + dx, ncy + dy, 1, 1);
          }
        }
        fctx.fillStyle = '#2c94b4';
        for (let r = -7; r <= 7; r++) {
          const span = 7 - Math.abs(r);
          fctx.fillRect(ncx - span, ncy + r, span * 2 + 1, 1);
        }
        fctx.fillStyle = '#6ce4f8';
        fctx.fillRect(ncx - 2, ncy - 2, 5, 5);
        fctx.fillStyle = '#c8fbff';
        fctx.fillRect(ncx - 1, ncy - 1, 3, 3);
      }

      // 3) Crisp 4px Floor Drop Shadows + Normal-Mapped Amber Fortress Walls
      const Sprites = window.NM.Sprites;
      const wallRamp = Sprites.RAMPS.amberWall;
      const ironRamp = Sprites.RAMPS.darkSteel;

      const wallImg = wctx.createImageData(CHUNK_PX, CHUNK_PX);
      const wd = wallImg.data;

      for (let ly = 0; ly < CHUNK_TILES; ly++) {
        for (let lx = 0; lx < CHUNK_TILES; lx++) {
          const tx = baseTx + lx;
          const ty = baseTy + ly;
          if (!this.isWall(tx, ty)) continue;

          const wx0 = lx * TILE;
          const wy0 = ly * TILE;

          // Cast 4px floor shadow south & 3px east onto adjacent open floor tiles
          fctx.fillStyle = 'rgba(10, 6, 18, 0.46)';
          if (!this.isWall(tx, ty + 1) && ly + 1 < CHUNK_TILES) {
            fctx.fillRect(wx0 + 2, wy0 + TILE, TILE, 4);
          }
          if (!this.isWall(tx + 1, ty) && lx + 1 < CHUNK_TILES) {
            fctx.fillRect(wx0 + TILE, wy0 + 2, 3, TILE + 2);
          }

          const nUp = this.isWall(tx, ty - 1);
          const nDn = this.isWall(tx, ty + 1);
          const nLt = this.isWall(tx - 1, ty);
          const nRt = this.isWall(tx + 1, ty);

          const isOuterBorder = tx <= 0 || ty <= 0 || tx >= MAP_TILES - 1 || ty >= MAP_TILES - 1;
          // Reinforced iron bastion caps on pillars & room corners
          const isPillar = (!nUp && !nDn && !nLt && !nRt) || (((tx & 1) === 1) && ((ty & 1) === 1) && (!nUp || !nDn || !nLt || !nRt));

          for (let py = 0; py < TILE; py++) {
            for (let px = 0; px < TILE; px++) {
              const ox = wx0 + px;
              const oy = wy0 + py;
              const o = (oy * CHUNK_PX + ox) << 2;

              const edgeTop = !nUp && py === 0;
              const edgeBot = !nDn && py === TILE - 1;
              const edgeLeft = !nLt && px === 0;
              const edgeRight = !nRt && px === TILE - 1;
              if (edgeTop || edgeBot || edgeLeft || edgeRight) {
                wd[o] = 28; wd[o + 1] = 16; wd[o + 2] = 22; wd[o + 3] = 255;
                continue;
              }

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

              const inIronCap = isOuterBorder || (isPillar && px >= 10 && px <= TILE - 11 && py >= 10 && py <= TILE - 11);
              if (!isOuterBorder && isPillar && (px === 9 || px === TILE - 10 || py === 9 || py === TILE - 10) &&
                  px >= 9 && px <= TILE - 10 && py >= 9 && py <= TILE - 10) {
                ao = 0.45;
              }

              const useRamp = inIronCap ? ironRamp : wallRamp;
              if (inIronCap && ((px === 12 || px === TILE - 13) && (py === 12 || py === TILE - 13))) {
                ao = 1.25;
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

    isWall(tx, ty) {
      if (tx < 0 || ty < 0 || tx >= MAP_TILES || ty >= MAP_TILES) return true;
      return this.tiles[ty * MAP_TILES + tx] === 1;
    }

    isWorldWall(wx, wy) {
      return this.isWall(Math.floor(wx / TILE), Math.floor(wy / TILE));
    }

    getRoomAtTile(tx, ty) {
      if (tx < 0 || ty < 0 || tx >= MAP_TILES || ty >= MAP_TILES) return null;
      const rid = this.roomGrid[ty * MAP_TILES + tx];
      return rid >= 0 ? this.rooms[rid] : null;
    }

    // Pick a random open room tile across the giant fortress (maximizing distance from threats/players!)
    pickRandomSpawn(avoidList = []) {
      let best = this.spawnPos;
      let bestScore = -1;

      for (let tries = 0; tries < 24; tries++) {
        const room = this.rooms[Math.floor(Math.random() * this.rooms.length)];
        if (!room || !room.openTiles.length) continue;
        const t = room.openTiles[Math.floor(Math.random() * room.openTiles.length)];
        let minD = 9999;
        for (let i = 0; i < avoidList.length; i++) {
          const d = Math.hypot(t.x - avoidList[i].x, t.y - avoidList[i].y);
          if (d < minD) minD = d;
        }
        // Score prefers safe spacing (>160px) plus randomness across the whole giant map!
        const score = Math.min(360, minD) + Math.random() * 140;
        if (score > bestScore) {
          bestScore = score;
          best = { x: t.x, y: t.y, roomName: room.name };
        }
      }
      return best;
    }

    getDecalTarget(wx, wy) {
      const tx = Math.max(0, Math.min(MAP_TILES - 1, Math.floor(wx / TILE)));
      const ty = Math.max(0, Math.min(MAP_TILES - 1, Math.floor(wy / TILE)));
      const cx = floorDiv(tx, CHUNK_TILES);
      const cy = floorDiv(ty, CHUNK_TILES);
      const ch = this.getChunk(cx, cy);
      return {
        ctx: ch.dctx,
        lx: wx - cx * CHUNK_PX,
        ly: wy - cy * CHUNK_PX,
      };
    }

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

    findNextStepWorld(fromX, fromY, toX, toY, maxNodes = 96) {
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

      let cur = [gtx, gty];
      let prev = parent.get(goalKey);
      while (prev && (prev[0] !== stx || prev[1] !== sty)) {
        cur = prev;
        prev = parent.get(`${cur[0]},${cur[1]}`);
      }
      return { x: (cur[0] + 0.5) * TILE, y: (cur[1] + 0.5) * TILE };
    }

    // Strong bounded A* Grid Pathfinding returning array of world waypoint centers!
    findPathWorld(fromX, fromY, toX, toY, maxNodes = 460) {
      const stx = Math.floor(fromX / TILE);
      const sty = Math.floor(fromY / TILE);
      const gtx = Math.floor(toX / TILE);
      const gty = Math.floor(toY / TILE);
      if (this.isWall(gtx, gty)) return null;
      if (stx === gtx && sty === gty) return [{ x: toX, y: toY }];

      const startIdx = sty * MAP_TILES + stx;
      const goalIdx = gty * MAP_TILES + gtx;
      const gScore = new Map([[startIdx, 0]]);
      const parent = new Map([[startIdx, -1]]);
      const closed = new Uint8Array(MAP_TILES * MAP_TILES);

      // Lightweight binary min-heap on [fScore, tileIdx]
      const heap = [[Math.abs(gtx - stx) + Math.abs(gty - sty), startIdx]];
      const pushHeap = (f, idx) => {
        heap.push([f, idx]);
        let i = heap.length - 1;
        while (i > 0) {
          const p = (i - 1) >> 1;
          if (heap[p][0] <= heap[i][0]) break;
          const tmp = heap[p]; heap[p] = heap[i]; heap[i] = tmp;
          i = p;
        }
      };
      const popHeap = () => {
        const top = heap[0];
        const last = heap.pop();
        if (heap.length > 0) {
          heap[0] = last;
          let i = 0;
          const len = heap.length;
          while (true) {
            let sm = i;
            const l = (i << 1) + 1;
            const r = l + 1;
            if (l < len && heap[l][0] < heap[sm][0]) sm = l;
            if (r < len && heap[r][0] < heap[sm][0]) sm = r;
            if (sm === i) break;
            const tmp = heap[i]; heap[i] = heap[sm]; heap[sm] = tmp;
            i = sm;
          }
        }
        return top;
      };

      const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      let expanded = 0;
      let found = false;

      while (heap.length > 0 && expanded++ < maxNodes) {
        const [, curIdx] = popHeap();
        if (curIdx === goalIdx) { found = true; break; }
        if (closed[curIdx]) continue;
        closed[curIdx] = 1;

        const cx = curIdx % MAP_TILES;
        const cy = (curIdx / MAP_TILES) | 0;
        const curG = gScore.get(curIdx);

        for (let i = 0; i < 4; i++) {
          const nx = cx + dirs[i][0];
          const ny = cy + dirs[i][1];
          if (nx <= 0 || ny <= 0 || nx >= MAP_TILES - 1 || ny >= MAP_TILES - 1) continue;
          const nIdx = ny * MAP_TILES + nx;
          if (closed[nIdx] || this.tiles[nIdx] === 1) continue;
          const ng = curG + 1;
          const oldG = gScore.get(nIdx);
          if (oldG === undefined || ng < oldG) {
            gScore.set(nIdx, ng);
            parent.set(nIdx, curIdx);
            const h = Math.abs(gtx - nx) + Math.abs(gty - ny);
            pushHeap(ng + h, nIdx);
          }
        }
      }

      if (!found) return null;

      const rev = [];
      let cur = goalIdx;
      while (cur !== -1 && cur !== startIdx) {
        const tx = cur % MAP_TILES;
        const ty = (cur / MAP_TILES) | 0;
        rev.push({ x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE });
        cur = parent.get(cur);
      }
      rev.reverse();
      return rev;
    }

    // Pick a random open floor tile within [minTiles..maxTiles] of world (wx, wy)
    pickRandomOpenNear(wx, wy, minTiles = 3, maxTiles = 9) {
      const cx = Math.floor(wx / TILE);
      const cy = Math.floor(wy / TILE);
      for (let tries = 0; tries < 36; tries++) {
        const a = Math.random() * Math.PI * 2;
        const d = minTiles + Math.random() * (maxTiles - minTiles);
        const tx = Math.max(1, Math.min(MAP_TILES - 2, Math.round(cx + Math.cos(a) * d)));
        const ty = Math.max(1, Math.min(MAP_TILES - 2, Math.round(cy + Math.sin(a) * d)));
        if (!this.isWall(tx, ty)) {
          return { tx, ty, x: (tx + 0.5) * TILE, y: (ty + 0.5) * TILE };
        }
      }
      return null;
    }

    // Pick a random open tile in any prebuilt room across the giant fortress
    pickRandomOpenAnywhere() {
      const room = this.rooms[Math.floor(Math.random() * this.rooms.length)];
      if (room && room.openTiles.length) {
        return room.openTiles[Math.floor(Math.random() * room.openTiles.length)];
      }
      return { tx: 34, ty: 34, x: this.spawnPos.x, y: this.spawnPos.y };
    }
  }

  return {
    GiantFortressMaze,
    InfiniteMaze: GiantFortressMaze,
    TILE,
    MAP_TILES,
    CHUNK_TILES,
    CHUNK_PX,
    GLOBAL_SEED,
    floorDiv,
    posMod,
  };
})();
