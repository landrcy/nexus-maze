/* ==========================================================================
   js/vision.js — Exact 2D Analytic Ray-Casting Vision & Line-of-Sight Engine
   - Extracts & merges collinear exposed wall edges into minimal line segments
   - Casts triple-offset corner rays (θ - ε, θ, θ + ε) for razor-sharp shadows
     with zero stair-stepping or corner jitter
   - Fast Amanatides-Woo DDA grid raycaster for exact entity line-of-sight
   - Tracks directly-seen wall tiles + explored maze memory for the minimap
   ========================================================================== */

window.NM = window.NM || {};

window.NM.Vision = (() => {
  const EPS = 0.00018;

  // Exact Amanatides-Woo 2D grid DDA line-of-sight check between two world points
  function hasLineOfSight(maze, x0, y0, x1, y1, maxDist = 420) {
    const TILE = window.NM.Maze.TILE;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const dist = Math.hypot(dx, dy);
    if (dist > maxDist) return false;
    if (dist < 1) return true;

    let tx = Math.floor(x0 / TILE);
    let ty = Math.floor(y0 / TILE);
    const endTx = Math.floor(x1 / TILE);
    const endTy = Math.floor(y1 / TILE);

    if (maze.isWall(tx, ty)) return false;

    const stepX = dx >= 0 ? 1 : -1;
    const stepY = dy >= 0 ? 1 : -1;

    const tDeltaX = dx !== 0 ? Math.abs(TILE / dx) : 1e9;
    const tDeltaY = dy !== 0 ? Math.abs(TILE / dy) : 1e9;

    const nextBoundX = stepX > 0 ? (tx + 1) * TILE : tx * TILE;
    const nextBoundY = stepY > 0 ? (ty + 1) * TILE : ty * TILE;

    let tMaxX = dx !== 0 ? Math.abs((nextBoundX - x0) / dx) : 1e9;
    let tMaxY = dy !== 0 ? Math.abs((nextBoundY - y0) / dy) : 1e9;

    let steps = 0;
    const maxSteps = Math.ceil(dist / TILE) * 3 + 4;

    while ((tx !== endTx || ty !== endTy) && steps++ < maxSteps) {
      if (tMaxX < tMaxY) {
        tx += stepX;
        if (tMaxX > 1.0001) break;
        tMaxX += tDeltaX;
      } else {
        ty += stepY;
        if (tMaxY > 1.0001) break;
        tMaxY += tDeltaY;
      }
      if (maze.isWall(tx, ty)) {
        // Reaching the target wall tile itself doesn't block checking up to its surface,
        // but for entity LOS any wall tile in between blocks vision strictly!
        return false;
      }
    }
    return true;
  }

  // Cast a single ray in direction (rx, ry) and return exact hit point against walls
  function castRayGrid(maze, ox, oy, dirX, dirY, maxDist = 300) {
    const TILE = window.NM.Maze.TILE;
    const len = Math.hypot(dirX, dirY) || 1;
    const dx = dirX / len;
    const dy = dirY / len;

    let tx = Math.floor(ox / TILE);
    let ty = Math.floor(oy / TILE);
    if (maze.isWall(tx, ty)) {
      return { x: ox, y: oy, dist: 0, hit: true, tx, ty };
    }

    const stepX = dx >= 0 ? 1 : -1;
    const stepY = dy >= 0 ? 1 : -1;
    const tDeltaX = Math.abs(dx) > 1e-8 ? Math.abs(TILE / dx) : 1e9;
    const tDeltaY = Math.abs(dy) > 1e-8 ? Math.abs(TILE / dy) : 1e9;

    const nextBoundX = stepX > 0 ? (tx + 1) * TILE : tx * TILE;
    const nextBoundY = stepY > 0 ? (ty + 1) * TILE : ty * TILE;
    let tMaxX = Math.abs(dx) > 1e-8 ? Math.abs((nextBoundX - ox) / dx) : 1e9;
    let tMaxY = Math.abs(dy) > 1e-8 ? Math.abs((nextBoundY - oy) / dy) : 1e9;

    let dist = 0;
    let steps = 0;
    while (dist < maxDist && steps++ < 48) {
      if (tMaxX < tMaxY) {
        dist = tMaxX;
        tMaxX += tDeltaX;
        tx += stepX;
      } else {
        dist = tMaxY;
        tMaxY += tDeltaY;
        ty += stepY;
      }
      if (dist >= maxDist) {
        return { x: ox + dx * maxDist, y: oy + dy * maxDist, dist: maxDist, hit: false, tx, ty };
      }
      if (maze.isWall(tx, ty)) {
        return { x: ox + dx * dist, y: oy + dy * dist, dist, hit: true, tx, ty };
      }
    }
    return { x: ox + dx * maxDist, y: oy + dy * maxDist, dist: maxDist, hit: false, tx, ty };
  }

  // Extract & merge collinear exposed wall segments within radius of (ox, oy)
  function buildMergedSegments(maze, ox, oy, range) {
    const TILE = window.NM.Maze.TILE;
    const minTx = Math.floor((ox - range) / TILE) - 1;
    const maxTx = Math.floor((ox + range) / TILE) + 1;
    const minTy = Math.floor((oy - range) / TILE) - 1;
    const maxTy = Math.floor((oy + range) / TILE) + 1;

    const segments = [];

    // Horizontal top & bottom wall faces (merged per row)
    for (let ty = minTy; ty <= maxTy; ty++) {
      // Top faces of solid tiles (facing north into floor at ty - 1)
      let runStart = null;
      for (let tx = minTx; tx <= maxTx + 1; tx++) {
        const exposed = tx <= maxTx && maze.isWall(tx, ty) && !maze.isWall(tx, ty - 1);
        if (exposed) {
          if (runStart === null) runStart = tx;
        } else if (runStart !== null) {
          segments.push([runStart * TILE, ty * TILE, tx * TILE, ty * TILE]);
          runStart = null;
        }
      }
      // Bottom faces of solid tiles (facing south into floor at ty + 1)
      runStart = null;
      for (let tx = minTx; tx <= maxTx + 1; tx++) {
        const exposed = tx <= maxTx && maze.isWall(tx, ty) && !maze.isWall(tx, ty + 1);
        if (exposed) {
          if (runStart === null) runStart = tx;
        } else if (runStart !== null) {
          segments.push([runStart * TILE, (ty + 1) * TILE, tx * TILE, (ty + 1) * TILE]);
          runStart = null;
        }
      }
    }

    // Vertical left & right wall faces (merged per column)
    for (let tx = minTx; tx <= maxTx; tx++) {
      // Left faces of solid tiles (facing west into floor at tx - 1)
      let runStart = null;
      for (let ty = minTy; ty <= maxTy + 1; ty++) {
        const exposed = ty <= maxTy && maze.isWall(tx, ty) && !maze.isWall(tx - 1, ty);
        if (exposed) {
          if (runStart === null) runStart = ty;
        } else if (runStart !== null) {
          segments.push([tx * TILE, runStart * TILE, tx * TILE, ty * TILE]);
          runStart = null;
        }
      }
      // Right faces of solid tiles (facing east into floor at tx + 1)
      runStart = null;
      for (let ty = minTy; ty <= maxTy + 1; ty++) {
        const exposed = ty <= maxTy && maze.isWall(tx, ty) && !maze.isWall(tx + 1, ty);
        if (exposed) {
          if (runStart === null) runStart = ty;
        } else if (runStart !== null) {
          segments.push([(tx + 1) * TILE, runStart * TILE, (tx + 1) * TILE, ty * TILE]);
          runStart = null;
        }
      }
    }

    // Add outer bounding box around vision range so every ray terminates cleanly
    const x0 = ox - range;
    const y0 = oy - range;
    const x1 = ox + range;
    const y1 = oy + range;
    segments.push([x0, y0, x1, y0]);
    segments.push([x1, y0, x1, y1]);
    segments.push([x1, y1, x0, y1]);
    segments.push([x0, y1, x0, y0]);

    return segments;
  }

  // Compute exact 2D raycast visibility polygon + directly visible wall tiles
  function computeVisibility(maze, ox, oy, range = 300) {
    const TILE = window.NM.Maze.TILE;
    const segments = buildMergedSegments(maze, ox, oy, range);

    const wrapAngle = (ang) => {
      let a = ang;
      while (a < -Math.PI) a += Math.PI * 2;
      while (a >= Math.PI) a -= Math.PI * 2;
      return a;
    };

    // Collect unique corner angles (normalized into [-PI, PI) so zero wraparound tears!)
    const angles = [];
    const seenPts = new Set();
    for (let i = 0; i < segments.length; i++) {
      const s = segments[i];
      for (let k = 0; k < 2; k++) {
        const vx = k === 0 ? s[0] : s[2];
        const vy = k === 0 ? s[1] : s[3];
        const pKey = `${Math.round(vx)},${Math.round(vy)}`;
        if (seenPts.has(pKey)) continue;
        seenPts.add(pKey);
        const a = Math.atan2(vy - oy, vx - ox);
        angles.push(wrapAngle(a - EPS), wrapAngle(a), wrapAngle(a + EPS));
      }
    }

    // Cast every ray against all merged segments
    const hits = [];
    const segCount = segments.length;
    const wallSegCount = segCount - 4; // Last 4 segments are outer bounding box

    for (let i = 0; i < angles.length; i++) {
      const a = angles[i];
      const rdx = Math.cos(a);
      const rdy = Math.sin(a);

      let bestT = range * 1.5;
      let hitWall = false;
      for (let j = 0; j < segCount; j++) {
        const s = segments[j];
        const sx = s[0];
        const sy = s[1];
        const sdx = s[2] - sx;
        const sdy = s[3] - sy;

        const denom = rdx * sdy - rdy * sdx;
        if (Math.abs(denom) < 1e-9) continue;

        const qpx = sx - ox;
        const qpy = sy - oy;
        const t = (qpx * sdy - qpy * sdx) / denom;
        if (t <= 0 || t >= bestT) continue;

        const u = (qpx * rdy - qpy * rdx) / denom;
        if (u >= -1e-6 && u <= 1 + 1e-6) {
          bestT = t;
          hitWall = j < wallSegCount;
        }
      }

      hits.push({
        x: ox + rdx * bestT,
        y: oy + rdy * bestT,
        a,
        dist: bestT,
        hitWall,
      });
    }

    hits.sort((p, q) => p.a - q.a);

    // 100% Analytic Wall Tile Discovery: walk every wall-aligned edge (h0 -> h1)
    // of the exact visibility polygon so ZERO exposed wall tiles can EVER pop or flicker!
    const visibleWalls = new Set();
    const visibleFloors = new Set();
    const ptx = Math.floor(ox / TILE);
    const pty = Math.floor(oy / TILE);
    const pKey = `${ptx},${pty}`;
    visibleFloors.add(pKey);
    maze.explored.add(pKey);

    const nHits = hits.length;
    const maxWallDist = range + 16;
    for (let i = 0; i < nHits; i++) {
      const h0 = hits[i];
      const h1 = hits[(i + 1) % nHits];
      if (!h0.hitWall && !h1.hitWall) continue;
      if (Math.min(h0.dist, h1.dist) > maxWallDist) continue;

      // Vertical wall face on grid column gx * TILE
      if (Math.abs(h0.x - h1.x) < 0.15) {
        const gx = Math.round(h0.x / TILE);
        if (Math.abs(h0.x - gx * TILE) < 0.25) {
          const wallCol = ox < h0.x ? gx : gx - 1;
          const yMin = Math.min(h0.y, h1.y);
          const yMax = Math.max(h0.y, h1.y);
          if (yMax - yMin > 0.2) {
            const ty0 = Math.floor((yMin + 0.1) / TILE);
            const ty1 = Math.floor((yMax - 0.1) / TILE);
            for (let ty = ty0; ty <= ty1; ty++) {
              if (maze.isWall(wallCol, ty)) {
                const wk = `${wallCol},${ty}`;
                visibleWalls.add(wk);
                maze.explored.add(wk);
              }
            }
          }
        }
      }

      // Horizontal wall face on grid row gy * TILE
      if (Math.abs(h0.y - h1.y) < 0.15) {
        const gy = Math.round(h0.y / TILE);
        if (Math.abs(h0.y - gy * TILE) < 0.25) {
          const wallRow = oy < h0.y ? gy : gy - 1;
          const xMin = Math.min(h0.x, h1.x);
          const xMax = Math.max(h0.x, h1.x);
          if (xMax - xMin > 0.2) {
            const tx0 = Math.floor((xMin + 0.1) / TILE);
            const tx1 = Math.floor((xMax - 0.1) / TILE);
            for (let tx = tx0; tx <= tx1; tx++) {
              if (maze.isWall(tx, wallRow)) {
                const wk = `${tx},${wallRow}`;
                visibleWalls.add(wk);
                maze.explored.add(wk);
              }
            }
          }
        }
      }
    }

    // Tag explored floor tiles inside live sightline for the Raycast Radar minimap
    const sweepCount = 144;
    const maxExploreDist = 280;
    for (let i = 0; i < sweepCount; i++) {
      const a = (i / sweepCount) * Math.PI * 2;
      const dx = Math.cos(a);
      const dy = Math.sin(a);

      let tx = ptx;
      let ty = pty;
      const stepX = dx >= 0 ? 1 : -1;
      const stepY = dy >= 0 ? 1 : -1;
      const tDeltaX = Math.abs(dx) > 1e-8 ? Math.abs(TILE / dx) : 1e9;
      const tDeltaY = Math.abs(dy) > 1e-8 ? Math.abs(TILE / dy) : 1e9;
      const nextBoundX = stepX > 0 ? (tx + 1) * TILE : tx * TILE;
      const nextBoundY = stepY > 0 ? (ty + 1) * TILE : ty * TILE;
      let tMaxX = Math.abs(dx) > 1e-8 ? Math.abs((nextBoundX - ox) / dx) : 1e9;
      let tMaxY = Math.abs(dy) > 1e-8 ? Math.abs((nextBoundY - oy) / dy) : 1e9;

      let dist = 0;
      let steps = 0;
      while (dist < maxExploreDist && steps++ < 22) {
        if (tMaxX < tMaxY) {
          dist = tMaxX;
          tMaxX += tDeltaX;
          tx += stepX;
        } else {
          dist = tMaxY;
          tMaxY += tDeltaY;
          ty += stepY;
        }
        if (dist > maxExploreDist) break;
        const tk = `${tx},${ty}`;
        if (maze.isWall(tx, ty)) {
          visibleWalls.add(tk);
          maze.explored.add(tk);
          break;
        } else {
          visibleFloors.add(tk);
          maze.explored.add(tk);
        }
      }
    }

    return {
      poly: hits,
      visibleWalls,
      visibleFloors,
      segments,
    };
  }

  // Check if an enemy/entity is genuinely visible (inside raycast line-of-sight!)
  // Checks center plus 4 slight radius offsets so enemies peeking around a corner appear smoothly
  // while enemies fully behind a wall are 100% invisible!
  function isEntityVisible(maze, px, py, ex, ey, er = 6, maxDist = 290) {
    const d = Math.hypot(ex - px, ey - py);
    if (d > maxDist) return false;
    if (hasLineOfSight(maze, px, py, ex, ey, maxDist)) return true;
    const r = er * 0.55;
    if (hasLineOfSight(maze, px, py, ex + r, ey, maxDist)) return true;
    if (hasLineOfSight(maze, px, py, ex - r, ey, maxDist)) return true;
    if (hasLineOfSight(maze, px, py, ex, ey + r, maxDist)) return true;
    if (hasLineOfSight(maze, px, py, ex, ey - r, maxDist)) return true;
    return false;
  }

  return {
    hasLineOfSight,
    castRayGrid,
    computeVisibility,
    isEntityVisible,
  };
})();
