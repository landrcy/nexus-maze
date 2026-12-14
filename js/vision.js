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

    // Collect unique corner angles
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
        angles.push(a - EPS, a, a + EPS);
      }
    }

    // Cast every ray against all merged segments
    const hits = [];
    const segCount = segments.length;

    for (let i = 0; i < angles.length; i++) {
      const a = angles[i];
      const rdx = Math.cos(a);
      const rdy = Math.sin(a);

      let bestT = range * 1.5;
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
        }
      }

      hits.push({
        x: ox + rdx * bestT,
        y: oy + rdy * bestT,
        a,
        dist: bestT,
      });
    }

    hits.sort((p, q) => p.a - q.a);

    // Determine directly-seen wall tiles & mark explored floor/wall tiles!
    // Uses fast angular sweep of 96 DDA rays across 360° (microseconds!) to tag
    // every single wall block touched by light and every floor tile seen.
    const visibleWalls = new Set();
    const visibleFloors = new Set();
    const ptx = Math.floor(ox / TILE);
    const pty = Math.floor(oy / TILE);
    const pKey = `${ptx},${pty}`;
    visibleFloors.add(pKey);
    maze.explored.add(pKey);

    const sweepCount = 180;
    const maxExploreDist = 305;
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

    // Also include corner-adjacent walls right next to visible floors where ray passes diagonal
    for (let i = 0; i < hits.length; i++) {
      const h = hits[i];
      if (h.dist > maxExploreDist) continue;
      // Nudge 2px further along ray direction into the struck wall block!
      const wx = h.x + Math.cos(h.a) * 2;
      const wy = h.y + Math.sin(h.a) * 2;
      const wtx = Math.floor(wx / TILE);
      const wty = Math.floor(wy / TILE);
      if (maze.isWall(wtx, wty)) {
        const wk = `${wtx},${wty}`;
        visibleWalls.add(wk);
        maze.explored.add(wk);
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
