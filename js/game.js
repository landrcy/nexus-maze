/* ==========================================================================
   js/game.js — Nexus Maze Main Simulation, 3-Unit AI & Raycast Pipeline
   - Infinite deterministic chunk-streamed fortress maze
   - True 2D analytic ray-casting vision (zero visibility past walls!)
   - 4×4 Bayer-dithered dynamic lighting + directional turret headlamp
   - 3 distinct handcrafted enemy units:
       1. Enemy Tank     — Armored ranged artillery with laser sight telegraph
       2. TNT Walker     — Dynamite "TNT" block on 4 animated legs + chain blasts
       3. Stalker Spider — Fast 8-legged arachnid that hunts corners & lunges
   - Voronoi pixel shard destruction & persistent per-chunk floor decals
   ========================================================================== */

(() => {
  const { SFX, Sprites, Maze, Vision, Lighting, Destruction } = window.NM;
  const { InfiniteMaze, TILE, CHUNK_TILES, CHUNK_PX, floorDiv } = Maze;

  const VIEW_W = 480;
  const VIEW_H = 360;

  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  const miniCanvas = document.getElementById('minimap');
  const miniCtx = miniCanvas.getContext('2d');
  miniCtx.imageSmoothingEnabled = false;

  // DOM References
  const el = {
    titleOverlay: document.getElementById('titleOverlay'),
    titleBestScore: document.getElementById('titleBestScore'),
    titleBestDepth: document.getElementById('titleBestDepth'),
    titleDecalLeft: document.getElementById('titleDecalLeft'),
    titleDecalRight: document.getElementById('titleDecalRight'),
    btnPlay: document.getElementById('btnPlay'),
    pauseModal: document.getElementById('pauseModal'),
    gameoverModal: document.getElementById('gameoverModal'),
    btnResume: document.getElementById('btnResume'),
    btnPauseRestart: document.getElementById('btnPauseRestart'),
    btnPauseMenu: document.getElementById('btnPauseMenu'),
    btnRetry: document.getElementById('btnRetry'),
    btnGoMenu: document.getElementById('btnGoMenu'),
    hudSector: document.getElementById('hudSector'),
    hudHp: document.getElementById('hudHp'),
    hudHpFill: document.getElementById('hudHpFill'),
    hudDashFill: document.getElementById('hudDashFill'),
    hudScore: document.getElementById('hudScore'),
    hudBest: document.getElementById('hudBest'),
    hudDepth: document.getElementById('hudDepth'),
    hudTiles: document.getElementById('hudTiles'),
    hudKillsTank: document.getElementById('hudKillsTank'),
    hudKillsTnt: document.getElementById('hudKillsTnt'),
    hudKillsSpider: document.getElementById('hudKillsSpider'),
    goScore: document.getElementById('goScore'),
    goDepth: document.getElementById('goDepth'),
    goKills: document.getElementById('goKills'),
    goBest: document.getElementById('goBest'),
    goBreakdown: document.getElementById('goBreakdown'),
    volumeSlider: document.getElementById('volumeSlider'),
    volumeVal: document.getElementById('volumeVal'),
    pauseVolumeSlider: document.getElementById('pauseVolumeSlider'),
    pauseVolumeVal: document.getElementById('pauseVolumeVal'),
    btnLamp: document.getElementById('btnLamp'),
    btnMute: document.getElementById('btnMute'),
    btnPause: document.getElementById('btnPause'),
    btnNewMaze: document.getElementById('btnNewMaze'),
    iconTank: document.getElementById('iconTank'),
    iconTnt: document.getElementById('iconTnt'),
    iconSpider: document.getElementById('iconSpider'),
  };

  // Persistent High Scores
  const save = { bestScore: 0, bestDepth: 0 };
  try {
    save.bestScore = parseInt(localStorage.getItem('nm_best_score') || '0', 10) || 0;
    save.bestDepth = parseInt(localStorage.getItem('nm_best_depth') || '0', 10) || 0;
  } catch (_) {}

  function persistSave() {
    try {
      localStorage.setItem('nm_best_score', String(save.bestScore));
      localStorage.setItem('nm_best_depth', String(save.bestDepth));
    } catch (_) {}
  }

  // Core Subsystems
  const maze = new InfiniteMaze(1337);
  const lighting = new Lighting.LightingEngine(VIEW_W, VIEW_H);
  const destruction = new Destruction.DestructionEngine(maze);

  // Main Game State
  const G = {
    mode: 'menu', // 'menu' | 'playing' | 'paused' | 'gameover'
    time: 0,
    hitstop: 0,
    shake: 0,
    hurtFlash: 0,
    score: 0,
    maxDepthM: 0,
    kills: { tank: 0, tnt: 0, spider: 0 },

    camX: 0,
    camY: 0,
    mouseX: VIEW_W * 0.5 + 40,
    mouseY: VIEW_H * 0.5,
    mouseDown: false,
    keys: Object.create(null),

    player: null,
    enemies: [],
    bullets: [],
    pickups: [],
    floats: [],
    flashes: [], // { x, y, r, intensity, channel, life, maxLife }
    vis: null,
    minimapTimer: 0,
  };

  function makePlayer() {
    return {
      x: maze.spawnPos.x,
      y: maze.spawnPos.y,
      vx: 0,
      vy: 0,
      r: 9.5,
      hp: 100,
      maxHp: 100,
      hullAngle: 0,
      turretAngle: 0,
      treadDist: 0,
      treadStampDist: 0,
      recoil: 0,
      fireCd: 0,
      dashCd: 0,
      dashMaxCd: 1.5,
      dashTime: 0,
      dashDirX: 1,
      dashDirY: 0,
      invuln: 0,
      alive: true,
    };
  }

  function angleLerp(cur, target, t) {
    let diff = ((target - cur + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    return cur + diff * Math.min(1, t);
  }

  function addFlash(x, y, r, intensity, channel = 'warm', life = 0.14) {
    G.flashes.push({ x, y, r, intensity, channel, life, maxLife: life });
  }

  function addFloat(x, y, text, color = '#fff2c4') {
    G.floats.push({ x, y, text, color, life: 0.85, maxLife: 0.85 });
  }

  // =========================================================================
  // ENEMY FACTORY (3 Distinct Units: Enemy Tank, TNT Walker, Stalker Spider)
  // =========================================================================
  function createEnemy(kind, x, y) {
    if (kind === 'tank') {
      return {
        kind: 'tank',
        x,
        y,
        vx: 0,
        vy: 0,
        r: 10,
        hp: 30,
        maxHp: 30,
        speed: 54,
        hullAngle: Math.random() * Math.PI * 2,
        turretAngle: Math.random() * Math.PI * 2,
        treadDist: 0,
        treadStampDist: 0,
        recoil: 0,
        fireCd: 0.8 + Math.random() * 0.7,
        telegraph: 0, // >0 while charging laser sight before firing!
        telegraphAngle: 0,
        hitFlash: 0,
        alertTimer: 0,
        lastKnownX: x,
        lastKnownY: y,
        patrolTarget: null,
        patrolWait: Math.random() * 1.2,
        pathStep: null,
        pathTimer: Math.random() * 0.3,
        score: 150,
      };
    }

    if (kind === 'tnt') {
      return {
        kind: 'tnt',
        x,
        y,
        vx: 0,
        vy: 0,
        r: 9,
        hp: 20,
        maxHp: 20,
        speed: 82,
        walkDist: Math.random() * 10,
        sparkTimer: Math.random() * 0.4,
        armed: false,
        fuseTimer: 0.62,
        fuseMax: 0.62,
        blastRadius: 62,
        hitFlash: 0,
        alertTimer: 0,
        lastKnownX: x,
        lastKnownY: y,
        patrolTarget: null,
        patrolWait: Math.random() * 0.8,
        pathStep: null,
        pathTimer: Math.random() * 0.3,
        score: 120,
      };
    }

    // Default: Stalker Spider
    return {
      kind: 'spider',
      x,
      y,
      vx: 0,
      vy: 0,
      r: 8.5,
      hp: 16,
      maxHp: 16,
      speed: 108,
      angle: Math.random() * Math.PI * 2,
      walkDist: Math.random() * 10,
      lungeCd: 0.8 + Math.random() * 0.7,
      lungeTime: 0,
      lungeDirX: 1,
      lungeDirY: 0,
      biteCd: 0,
      hitFlash: 0,
      alertTimer: 0,
      lastKnownX: x,
      lastKnownY: y,
      patrolTarget: null,
      patrolWait: Math.random() * 0.8,
      pathStep: null,
      pathTimer: Math.random() * 0.25,
      score: 90,
    };
  }

  // Populate newly approached maze chunks deterministically with all 3 hostile units!
  function populateNearbyChunks() {
    const p = G.player;
    const pcx = floorDiv(Math.floor(p.x / TILE), CHUNK_TILES);
    const pcy = floorDiv(Math.floor(p.y / TILE), CHUNK_TILES);

    for (let cy = pcy - 2; cy <= pcy + 2; cy++) {
      for (let cx = pcx - 2; cx <= pcx + 2; cx++) {
        const ch = maze.getChunk(cx, cy);
        if (ch.spawned) continue;
        ch.spawned = true;

        const nodes = ch.spawnNodes;
        if (!nodes.length) continue;

        const distFromOrigin = Math.hypot(cx, cy);
        // Spawn chunk guarantees 1 of each unit down surrounding corridors so player meets all 3 early!
        let plan;
        if (cx === 0 && cy === 0) {
          plan = ['spider', 'tnt', 'tank'];
        } else {
          const count = Math.min(7, 3 + Math.floor(distFromOrigin * 0.85) + (Math.random() < 0.45 ? 1 : 0));
          plan = [];
          // Guarantee balanced variety of all 3 units
          const baseCycle = ['tank', 'tnt', 'spider'];
          for (let i = 0; i < count; i++) {
            if (i < 3) plan.push(baseCycle[i]);
            else {
              const r = Math.random();
              plan.push(r < 0.34 ? 'tank' : r < 0.65 ? 'tnt' : 'spider');
            }
          }
        }

        const used = new Set();
        for (let i = 0; i < plan.length; i++) {
          let chosen = null;
          for (let tries = 0; tries < 18; tries++) {
            const idx = Math.floor(Math.random() * nodes.length);
            if (used.has(idx)) continue;
            const n = nodes[idx];
            // Never spawn right on top of the player or inside current direct LOS near player
            const dPlayer = Math.hypot(n.x - p.x, n.y - p.y);
            if (dPlayer < 138) continue;
            if (cx === 0 && cy === 0 && dPlayer < 145) continue;
            used.add(idx);
            chosen = n;
            break;
          }
          if (chosen) {
            G.enemies.push(createEnemy(plan[i], chosen.x, chosen.y));
          }
        }
      }
    }

    // Despawn very distant enemies (>760px away) & re-arm far unvisited chunks cleanly
    for (let i = G.enemies.length - 1; i >= 0; i--) {
      const e = G.enemies[i];
      if (Math.hypot(e.x - p.x, e.y - p.y) > 760) {
        G.enemies.splice(i, 1);
      }
    }
  }

  // =========================================================================
  // GAME START / RESET / UI TRANSITIONS
  // =========================================================================
  function startNewRun(customSeed) {
    maze.reset(customSeed);
    destruction.clear();
    G.enemies.length = 0;
    G.bullets.length = 0;
    G.pickups.length = 0;
    G.floats.length = 0;
    G.flashes.length = 0;
    G.player = makePlayer();
    G.score = 0;
    G.maxDepthM = 0;
    G.kills = { tank: 0, tnt: 0, spider: 0 };
    G.hitstop = 0;
    G.shake = 0;
    G.hurtFlash = 0;
    G.camX = G.player.x - VIEW_W * 0.5;
    G.camY = G.player.y - VIEW_H * 0.5;
    G.vis = Vision.computeVisibility(maze, G.player.x, G.player.y, 310);

    populateNearbyChunks();

    G.mode = 'playing';
    document.body.classList.remove('is-menu');
    el.titleOverlay.hidden = true;
    el.pauseModal.hidden = true;
    el.gameoverModal.hidden = true;
    updateHudDom();
    renderMinimap();
  }

  function showMenu() {
    G.mode = 'menu';
    document.body.classList.add('is-menu');
    el.titleOverlay.hidden = false;
    el.pauseModal.hidden = true;
    el.gameoverModal.hidden = true;
    el.titleBestScore.textContent = `Best Score ${save.bestScore}`;
    el.titleBestDepth.textContent = `Deepest ${save.bestDepth}m`;

    // Setup fresh live showcase maze behind title screen
    maze.reset(4242);
    destruction.clear();
    G.enemies.length = 0;
    G.bullets.length = 0;
    G.pickups.length = 0;
    G.floats.length = 0;
    G.flashes.length = 0;
    G.player = makePlayer();
    G.camX = G.player.x - VIEW_W * 0.5;
    G.camY = G.player.y - VIEW_H * 0.5;
    G.vis = Vision.computeVisibility(maze, G.player.x, G.player.y, 310);
  }

  function togglePause() {
    if (G.mode === 'playing') {
      G.mode = 'paused';
      el.pauseModal.hidden = false;
      SFX.uiClick();
    } else if (G.mode === 'paused') {
      G.mode = 'playing';
      el.pauseModal.hidden = true;
      SFX.uiClick();
    }
  }

  function triggerGameOver() {
    const p = G.player;
    p.alive = false;
    G.mode = 'gameover';
    G.hitstop = 0.08;
    G.shake = 10;

    // Shatter player tank into emerald Voronoi shards!
    const light = lighting.sampleSpriteLight(p.x, p.y);
    const hullC = Sprites.getTankHullCanvas('emerald', 0, light, p.hullAngle, false);
    const turC = Sprites.getTankTurretCanvas('emerald', light, p.turretAngle, false, false);
    destruction.shatterSprite(hullC, p.x, p.y, 0, 0, 125, 7, (v) => SFX.debrisBounce(v));
    destruction.shatterSprite(turC, p.x, p.y, 0, 0, 145, 5);
    destruction.stampScorch(p.x, p.y, 20);
    destruction.spawnShockwave(p.x, p.y, 52, '#38d8f0', 0.34);
    destruction.spawnBurst(p.x, p.y, 26, ['#fff6cc', '#ffae44', '#38d8f0', '#46c864'], 40, 150, 0.25, 0.7, 2);
    addFlash(p.x, p.y, 130, 1.4, 'warm', 0.28);
    SFX.playerDead();

    if (G.score > save.bestScore) save.bestScore = G.score;
    if (G.maxDepthM > save.bestDepth) save.bestDepth = G.maxDepthM;
    persistSave();

    const totalKills = G.kills.tank + G.kills.tnt + G.kills.spider;
    el.goScore.textContent = `Score ${G.score}`;
    el.goDepth.textContent = `${G.maxDepthM}m`;
    el.goKills.textContent = String(totalKills);
    el.goBest.textContent = String(save.bestScore);
    el.goBreakdown.textContent = `Tanks: ${G.kills.tank} · TNT Walkers: ${G.kills.tnt} · Spiders: ${G.kills.spider}`;
    el.gameoverModal.hidden = false;
    updateHudDom();
  }

  // =========================================================================
  // COMBAT ACTIONS: DAMAGE, EXPLOSIONS, KILLS
  // =========================================================================
  function damagePlayer(amount, srcX, srcY) {
    const p = G.player;
    if (!p.alive || p.invuln > 0) return;
    p.hp = Math.max(0, p.hp - amount);
    p.invuln = 0.45;
    G.hurtFlash = 1.0;
    G.shake = Math.max(G.shake, Math.min(8, 3 + amount * 0.16));
    G.hitstop = 0.03;

    // Knockback impulse away from source
    const a = Math.atan2(p.y - srcY, p.x - srcX);
    p.vx += Math.cos(a) * 110;
    p.vy += Math.sin(a) * 110;

    destruction.spawnBurst(p.x, p.y, 10, ['#ff6c64', '#ffdc78', '#aaf5ff'], 40, 110, 0.14, 0.35, 2);
    addFloat(p.x, p.y - 12, `-${amount}`, '#ff6870');
    SFX.playerHurt();

    if (p.hp <= 0) {
      triggerGameOver();
    }
  }

  // Massive TNT Walker detonation (damages player AND friendly-fire chain kills nearby enemies!)
  function detonateTnt(e, triggeredByShot = false) {
    if (e.dead) return;
    e.dead = true;

    const p = G.player;
    const distP = Math.hypot(e.x - p.x, e.y - p.y);
    const atten = Math.max(0.25, 1 - distP / 340);

    // Shatter TNT block sprite into crisp Voronoi fragments!
    const light = lighting.sampleSpriteLight(e.x, e.y);
    const tntCanvas = Sprites.getTntWalkerCanvas(0, true, 1, light);
    destruction.shatterSprite(tntCanvas, e.x, e.y, e.vx, e.vy, 155, 8, (v) => SFX.debrisBounce(v));
    destruction.stampScorch(e.x, e.y, 26);
    destruction.spawnShockwave(e.x, e.y, e.blastRadius, '#ffba48', 0.30);
    destruction.spawnShockwave(e.x, e.y, e.blastRadius * 0.62, '#fff4cc', 0.20);
    destruction.spawnBurst(
      e.x, e.y, 32,
      ['#fffbe0', '#ffd254', '#ff7a2e', '#d6322c', '#3c2a3a'],
      50, 195, 0.2, 0.68, 2
    );
    addFlash(e.x, e.y, 140, 1.55, 'warm', 0.28);
    SFX.tntExplode(atten);

    G.shake = Math.max(G.shake, Math.max(3, 9.5 * atten));
    G.hitstop = Math.max(G.hitstop, 0.045);

    if (triggeredByShot) {
      G.kills.tnt++;
      G.score += e.score;
      addFloat(e.x, e.y - 14, `+${e.score} BOOM!`, '#ffca54');
    }

    // Blast damage to player (only if not shielded by a solid maze wall!)
    if (p.alive && distP <= e.blastRadius + p.r && Vision.hasLineOfSight(maze, e.x, e.y, p.x, p.y, e.blastRadius + 24)) {
      const dmg = Math.round(35 * Math.max(0.45, 1 - (distP / (e.blastRadius + p.r)) * 0.55));
      damagePlayer(dmg, e.x, e.y);
    }

    // Chain-reaction blast damage to ALL other nearby enemies in LOS!
    for (let i = 0; i < G.enemies.length; i++) {
      const other = G.enemies[i];
      if (other === e || other.dead) continue;
      const d = Math.hypot(other.x - e.x, other.y - e.y);
      if (d <= e.blastRadius + other.r && Vision.hasLineOfSight(maze, e.x, e.y, other.x, other.y, e.blastRadius + 24)) {
        if (other.kind === 'tnt') {
          // Chain-detonate neighboring TNT Walkers rapidly!
          other.armed = true;
          other.fuseTimer = Math.min(other.fuseTimer, 0.12);
        } else {
          damageEnemy(other, 45, e.x, e.y, true);
        }
      }
    }
  }

  function damageEnemy(e, dmg, srcX, srcY, fromBlast = false) {
    if (e.dead) return;
    e.hp -= dmg;
    e.hitFlash = 0.14;
    e.alertTimer = 7.0;
    e.lastKnownX = G.player.x;
    e.lastKnownY = G.player.y;

    const a = Math.atan2(e.y - srcY, e.x - srcX);
    const kb = e.kind === 'tank' ? 28 : 65;
    e.vx += Math.cos(a) * kb;
    e.vy += Math.sin(a) * kb;

    if (e.hp > 0) {
      SFX.hit(e.kind === 'tank');
      destruction.spawnBurst(
        e.x, e.y, 5,
        e.kind === 'tank' ? ['#fff2c0', '#ff8c44', '#c8343e'] :
        e.kind === 'tnt' ? ['#fff4cc', '#ffae38', '#e4342a'] :
        ['#d28cff', '#ff5268', '#543678'],
        35, 95, 0.12, 0.28, 2
      );
      return;
    }

    // Enemy killed!
    if (e.kind === 'tnt') {
      detonateTnt(e, true);
      return;
    }

    e.dead = true;
    const light = lighting.sampleSpriteLight(e.x, e.y);

    if (e.kind === 'tank') {
      G.kills.tank++;
      G.score += e.score;
      const hullC = Sprites.getTankHullCanvas('crimson', 0, light, e.hullAngle, true);
      const turC = Sprites.getTankTurretCanvas('crimson', light, e.turretAngle, true, false);
      destruction.shatterSprite(hullC, e.x, e.y, e.vx, e.vy, 115, 7, (v) => SFX.debrisBounce(v));
      destruction.shatterSprite(turC, e.x, e.y, e.vx, e.vy, 130, 5);
      destruction.stampScorch(e.x, e.y, 16);
      destruction.spawnShockwave(e.x, e.y, 34, '#ff8e48', 0.24);
      destruction.spawnBurst(e.x, e.y, 18, ['#fff2c0', '#ff9844', '#e03c48', '#525a72'], 40, 140, 0.2, 0.55, 2);
      addFlash(e.x, e.y, 92, 1.15, 'warm', 0.20);
      G.shake = Math.max(G.shake, 4.5);
      G.hitstop = Math.max(G.hitstop, 0.032);
      SFX.kill('tank');
      addFloat(e.x, e.y - 12, `+${e.score}`, '#f2be5c');

      // Occasional survival repair crate from destroyed Enemy Tanks when player is wounded
      if (G.player.hp < G.player.maxHp && Math.random() < 0.35) {
        G.pickups.push({ x: e.x, y: e.y, life: 22 });
      }
    } else {
      // Stalker Spider death
      G.kills.spider++;
      G.score += e.score;
      const spC = Sprites.getSpiderCanvas(0, false, light, e.angle);
      destruction.shatterSprite(spC, e.x, e.y, e.vx, e.vy, 95, 6, (v) => SFX.debrisBounce(v));
      destruction.stampIchor(e.x, e.y, 10);
      destruction.spawnBurst(e.x, e.y, 12, ['#b87cff', '#ff4862', '#4c346e'], 35, 115, 0.16, 0.42, 2);
      G.shake = Math.max(G.shake, 2.2);
      SFX.kill('spider');
      addFloat(e.x, e.y - 10, `+${e.score}${fromBlast ? '!' : ''}`, '#d6a4ff');
    }

    if (G.score > save.bestScore) {
      save.bestScore = G.score;
      persistSave();
    }
  }

  // Alert nearby enemies when a loud shot or explosion rings through the corridors
  function alertEnemiesBySound(wx, wy, radius) {
    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      if (e.dead) continue;
      if (Math.hypot(e.x - wx, e.y - wy) <= radius) {
        e.alertTimer = Math.max(e.alertTimer, 5.5);
        e.lastKnownX = G.player.x;
        e.lastKnownY = G.player.y;
      }
    }
  }

  // =========================================================================
  // PLAYER UPDATE
  // =========================================================================
  function firePlayerCannon() {
    const p = G.player;
    if (!p.alive || p.fireCd > 0) return;

    p.fireCd = 0.36;
    p.recoil = 3.8;

    const dirX = Math.cos(p.turretAngle);
    const dirY = Math.sin(p.turretAngle);
    const muzzleX = p.x + dirX * 15;
    const muzzleY = p.y + dirY * 15;

    // Tiny recoil pushback on tank hull
    p.vx -= dirX * 26;
    p.vy -= dirY * 26;

    G.bullets.push({
      fromEnemy: false,
      x: muzzleX,
      y: muzzleY,
      vx: dirX * 265,
      vy: dirY * 265,
      angle: p.turretAngle,
      dmg: 10,
      r: 3,
      life: 1.5,
    });

    destruction.spawnBurst(muzzleX, muzzleY, 6, ['#e8feff', '#58e2ff', '#ffdc78'], 35, 105, 0.08, 0.22, 2);
    destruction.spawnCasing(p.x, p.y, p.turretAngle);
    addFlash(muzzleX, muzzleY, 64, 0.92, 'cool', 0.10);
    G.shake = Math.max(G.shake, 1.8);
    SFX.playerShot();

    alertEnemiesBySound(p.x, p.y, 155);
  }

  function triggerPlayerDash() {
    const p = G.player;
    if (!p.alive || p.dashCd > 0) return;
    let dx = 0;
    let dy = 0;
    if (G.keys.KeyW || G.keys.ArrowUp) dy -= 1;
    if (G.keys.KeyS || G.keys.ArrowDown) dy += 1;
    if (G.keys.KeyA || G.keys.ArrowLeft) dx -= 1;
    if (G.keys.KeyD || G.keys.ArrowRight) dx += 1;

    if (dx === 0 && dy === 0) {
      dx = Math.cos(p.turretAngle);
      dy = Math.sin(p.turretAngle);
    } else {
      const len = Math.hypot(dx, dy);
      dx /= len;
      dy /= len;
    }

    p.dashDirX = dx;
    p.dashDirY = dy;
    p.dashTime = 0.16;
    p.dashCd = p.dashMaxCd;
    p.invuln = Math.max(p.invuln, 0.18);
    p.hullAngle = Math.atan2(dy, dx);

    destruction.spawnBurst(p.x - dx * 8, p.y - dy * 8, 12, ['#aaf5ff', '#38d8f0', '#74e86c'], 35, 120, 0.14, 0.34, 2);
    addFlash(p.x, p.y, 58, 0.72, 'cool', 0.16);
    SFX.dash();
  }

  function updatePlayer(dt) {
    const p = G.player;
    if (!p.alive) return;

    p.fireCd = Math.max(0, p.fireCd - dt);
    p.dashCd = Math.max(0, p.dashCd - dt);
    p.invuln = Math.max(0, p.invuln - dt);
    p.recoil = Math.max(0, p.recoil - dt * 18);

    // Movement input
    let ix = 0;
    let iy = 0;
    if (G.keys.KeyW || G.keys.ArrowUp) iy -= 1;
    if (G.keys.KeyS || G.keys.ArrowDown) iy += 1;
    if (G.keys.KeyA || G.keys.ArrowLeft) ix -= 1;
    if (G.keys.KeyD || G.keys.ArrowRight) ix += 1;

    const moveSpeed = 104;
    if (p.dashTime > 0) {
      p.dashTime = Math.max(0, p.dashTime - dt);
      p.vx = p.dashDirX * 265;
      p.vy = p.dashDirY * 265;
      if (Math.random() < 0.75) {
        destruction.spawnBurst(p.x, p.y, 1, ['#38d8f0', '#aaf5ff'], 10, 32, 0.12, 0.24, 2);
      }
    } else if (ix !== 0 || iy !== 0) {
      const len = Math.hypot(ix, iy);
      ix /= len;
      iy /= len;
      const targetVx = ix * moveSpeed;
      const targetVy = iy * moveSpeed;
      const accel = Math.min(1, dt * 13);
      p.vx += (targetVx - p.vx) * accel;
      p.vy += (targetVy - p.vy) * accel;
      p.hullAngle = angleLerp(p.hullAngle, Math.atan2(iy, ix), dt * 12);
    } else {
      const damp = Math.pow(0.0008, dt);
      p.vx *= damp;
      p.vy *= damp;
    }

    const oldX = p.x;
    const oldY = p.y;
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    maze.resolveCircleWalls(p, p.r);

    const moved = Math.hypot(p.x - oldX, p.y - oldY);
    p.treadDist += moved;
    p.treadStampDist += moved;
    if (p.treadStampDist >= 5) {
      p.treadStampDist = 0;
      destruction.stampTread(p.x, p.y, p.hullAngle);
    }

    // Turret aims smoothly at mouse world position
    const mouseWorldX = G.camX + G.mouseX;
    const mouseWorldY = G.camY + G.mouseY;
    p.turretAngle = Math.atan2(mouseWorldY - p.y, mouseWorldX - p.x);

    if (G.mouseDown) {
      firePlayerCannon();
    }

    // Track deepest distance from Sanctuary spawn (in meters!)
    const distM = Math.floor(Math.hypot(p.x - maze.spawnPos.x, p.y - maze.spawnPos.y) / (TILE * 0.5));
    if (distM > G.maxDepthM) {
      G.maxDepthM = distM;
      if (G.maxDepthM > save.bestDepth) {
        save.bestDepth = G.maxDepthM;
        persistSave();
      }
    }
  }

  // =========================================================================
  // 3-UNIT AI UPDATE (Enemy Tank, TNT Walker, Stalker Spider)
  // =========================================================================
  function pickNearbyPatrolTile(e) {
    const tx = Math.floor(e.x / TILE);
    const ty = Math.floor(e.y / TILE);
    const dirs = [[1, 0], [-1, 0], [0, 1], [0, -1]];
    const open = [];
    for (let i = 0; i < 4; i++) {
      const nx = tx + dirs[i][0];
      const ny = ty + dirs[i][1];
      if (!maze.isWall(nx, ny)) open.push({ x: (nx + 0.5) * TILE, y: (ny + 0.5) * TILE });
    }
    if (!open.length) return null;
    return open[Math.floor(Math.random() * open.length)];
  }

  function steerToward(e, tx, ty, speed, dt) {
    const dx = tx - e.x;
    const dy = ty - e.y;
    const d = Math.hypot(dx, dy);
    if (d < 2) return 0;
    const accel = Math.min(1, dt * 10);
    e.vx += ((dx / d) * speed - e.vx) * accel;
    e.vy += ((dy / d) * speed - e.vy) * accel;
    return Math.atan2(dy, dx);
  }

  function updateEnemies(dt) {
    const p = G.player;

    for (let i = G.enemies.length - 1; i >= 0; i--) {
      const e = G.enemies[i];
      if (e.dead) {
        G.enemies.splice(i, 1);
        continue;
      }

      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.alertTimer = Math.max(0, e.alertTimer - dt);
      e.pathTimer -= dt;

      const distP = Math.hypot(p.x - e.x, p.y - e.y);
      const seesPlayer = p.alive && distP < 245 && Vision.hasLineOfSight(maze, e.x, e.y, p.x, p.y, 245);
      if (seesPlayer) {
        e.alertTimer = 6.5;
        e.lastKnownX = p.x;
        e.lastKnownY = p.y;
      }

      // Compute corner-navigating chase target via bounded BFS when hunting around walls
      let chaseX = e.lastKnownX;
      let chaseY = e.lastKnownY;
      if (!seesPlayer && e.alertTimer > 0) {
        if (e.pathTimer <= 0) {
          e.pathTimer = 0.32 + Math.random() * 0.14;
          e.pathStep = maze.findNextStepWorld(e.x, e.y, e.lastKnownX, e.lastKnownY, 88);
        }
        if (e.pathStep) {
          chaseX = e.pathStep.x;
          chaseY = e.pathStep.y;
        }
      }

      const oldX = e.x;
      const oldY = e.y;

      // ---------------------------------------------------------------------
      // UNIT 1: ENEMY TANK (Armored Tactical Artillery + Laser Telegraph)
      // ---------------------------------------------------------------------
      if (e.kind === 'tank') {
        e.fireCd = Math.max(0, e.fireCd - dt);
        e.recoil = Math.max(0, e.recoil - dt * 16);

        if (e.telegraph > 0) {
          // Locking on & telegraphing crisp red laser sight before firing!
          e.telegraph -= dt;
          e.vx *= Math.pow(0.01, dt);
          e.vy *= Math.pow(0.01, dt);
          if (seesPlayer) {
            e.telegraphAngle = angleLerp(e.telegraphAngle, Math.atan2(p.y - e.y, p.x - e.x), dt * 4.5);
          }
          e.turretAngle = e.telegraphAngle;

          if (e.telegraph <= 0) {
            // Fire Crimson Artillery Shell!
            const dirX = Math.cos(e.turretAngle);
            const dirY = Math.sin(e.turretAngle);
            const mx = e.x + dirX * 15;
            const my = e.y + dirY * 15;
            e.recoil = 3.5;
            e.fireCd = 1.65 + Math.random() * 0.35;
            G.bullets.push({
              fromEnemy: true,
              x: mx,
              y: my,
              vx: dirX * 185,
              vy: dirY * 185,
              angle: e.turretAngle,
              dmg: 18,
              r: 3.2,
              life: 2.0,
            });
            destruction.spawnBurst(mx, my, 6, ['#fff2c4', '#ff7c44', '#e0343e'], 30, 95, 0.1, 0.25, 2);
            addFlash(mx, my, 58, 0.9, 'warm', 0.12);
            SFX.enemyTankShot(Math.max(0.2, 1 - distP / 340));
          }
        } else if (seesPlayer) {
          const aimA = Math.atan2(p.y - e.y, p.x - e.x);
          e.turretAngle = angleLerp(e.turretAngle, aimA, dt * 6.5);

          // Maintain ideal mid-range corridor firing distance (75..130px)
          if (distP > 125) {
            const moveA = steerToward(e, p.x, p.y, e.speed, dt);
            e.hullAngle = angleLerp(e.hullAngle, moveA, dt * 7);
          } else if (distP < 64) {
            const backA = steerToward(e, e.x - Math.cos(aimA) * 40, e.y - Math.sin(aimA) * 40, e.speed * 0.72, dt);
            e.hullAngle = angleLerp(e.hullAngle, backA, dt * 7);
          } else {
            e.vx *= Math.pow(0.02, dt);
            e.vy *= Math.pow(0.02, dt);
          }

          if (e.fireCd <= 0 && distP < 225) {
            e.telegraph = 0.48;
            e.telegraphAngle = aimA;
          }
        } else if (e.alertTimer > 0 && Math.hypot(e.lastKnownX - e.x, e.lastKnownY - e.y) > 14) {
          const moveA = steerToward(e, chaseX, chaseY, e.speed * 0.95, dt);
          e.hullAngle = angleLerp(e.hullAngle, moveA, dt * 7);
          e.turretAngle = angleLerp(e.turretAngle, moveA, dt * 5);
        } else {
          // Calm corridor patrol
          e.patrolWait -= dt;
          if (!e.patrolTarget || Math.hypot(e.patrolTarget.x - e.x, e.patrolTarget.y - e.y) < 8) {
            e.vx *= Math.pow(0.01, dt);
            e.vy *= Math.pow(0.01, dt);
            if (e.patrolWait <= 0) {
              e.patrolTarget = pickNearbyPatrolTile(e);
              e.patrolWait = 0.9 + Math.random() * 1.4;
            }
          } else {
            const moveA = steerToward(e, e.patrolTarget.x, e.patrolTarget.y, e.speed * 0.55, dt);
            e.hullAngle = angleLerp(e.hullAngle, moveA, dt * 6);
            e.turretAngle = angleLerp(e.turretAngle, moveA, dt * 4);
          }
        }

        e.x += e.vx * dt;
        e.y += e.vy * dt;
        maze.resolveCircleWalls(e, e.r);
        const mv = Math.hypot(e.x - oldX, e.y - oldY);
        e.treadDist += mv;
        e.treadStampDist += mv;
        if (e.treadStampDist >= 6) {
          e.treadStampDist = 0;
          destruction.stampTread(e.x, e.y, e.hullAngle, 'rgba(34, 14, 24, 0.25)');
        }
      }

      // ---------------------------------------------------------------------
      // UNIT 2: TNT WALKER (TNT Block with Animated Legs + Armed Detonation!)
      // ---------------------------------------------------------------------
      else if (e.kind === 'tnt') {
        e.sparkTimer += dt * (e.armed ? 18 : 8);

        // Emit tiny orange-gold fuse sparks as it runs!
        if (Math.random() < (e.armed ? 0.55 : 0.16) && seesPlayer) {
          destruction.spawnBurst(e.x + 5, e.y - 12, 1, ['#fffbe0', '#ffba42', '#ff5228'], 12, 42, 0.08, 0.22, 1);
        }

        if (e.armed) {
          // Crouches & vibrates rapidly with loud fuse hiss before exploding!
          e.vx *= Math.pow(0.002, dt);
          e.vy *= Math.pow(0.002, dt);
          e.fuseTimer -= dt;
          if (e.fuseTimer <= 0) {
            detonateTnt(e, false);
            continue;
          }
        } else if (seesPlayer && distP < 38) {
          // Close enough! Lock legs & ignite armed fuse countdown!
          e.armed = true;
          e.fuseTimer = e.fuseMax;
          SFX.tntFuse(Math.max(0.25, 1 - distP / 260));
          addFloat(e.x, e.y - 16, 'HSSS!!', '#ffd454');
        } else if (seesPlayer) {
          steerToward(e, p.x, p.y, e.speed, dt);
        } else if (e.alertTimer > 0 && Math.hypot(e.lastKnownX - e.x, e.lastKnownY - e.y) > 12) {
          steerToward(e, chaseX, chaseY, e.speed * 0.92, dt);
        } else {
          // Restless scuttle patrol
          e.patrolWait -= dt;
          if (!e.patrolTarget || Math.hypot(e.patrolTarget.x - e.x, e.patrolTarget.y - e.y) < 8) {
            e.vx *= Math.pow(0.01, dt);
            e.vy *= Math.pow(0.01, dt);
            if (e.patrolWait <= 0) {
              e.patrolTarget = pickNearbyPatrolTile(e);
              e.patrolWait = 0.5 + Math.random() * 0.9;
            }
          } else {
            steerToward(e, e.patrolTarget.x, e.patrolTarget.y, e.speed * 0.52, dt);
          }
        }

        e.x += e.vx * dt;
        e.y += e.vy * dt;
        maze.resolveCircleWalls(e, e.r);
        e.walkDist += Math.hypot(e.x - oldX, e.y - oldY);
      }

      // ---------------------------------------------------------------------
      // UNIT 3: STALKER SPIDER (Fast 8-Legged Corridor Hunter + Pounce Lunge!)
      // ---------------------------------------------------------------------
      else {
        e.lungeCd = Math.max(0, e.lungeCd - dt);
        e.biteCd = Math.max(0, e.biteCd - dt);

        if (e.lungeTime > 0) {
          e.lungeTime = Math.max(0, e.lungeTime - dt);
          e.vx = e.lungeDirX * 185;
          e.vy = e.lungeDirY * 185;
        } else if (seesPlayer) {
          const toA = Math.atan2(p.y - e.y, p.x - e.x);
          e.angle = angleLerp(e.angle, toA, dt * 14);
          steerToward(e, p.x, p.y, e.speed, dt);

          // Explosive forward pounce lunge when closing the gap!
          if (e.lungeCd <= 0 && distP < 74 && distP > 22) {
            e.lungeTime = 0.20;
            e.lungeCd = 1.35 + Math.random() * 0.4;
            e.lungeDirX = Math.cos(toA);
            e.lungeDirY = Math.sin(toA);
            SFX.spiderLunge(Math.max(0.2, 1 - distP / 260));
          }
        } else if (e.alertTimer > 0 && Math.hypot(e.lastKnownX - e.x, e.lastKnownY - e.y) > 12) {
          const moveA = steerToward(e, chaseX, chaseY, e.speed * 0.94, dt);
          e.angle = angleLerp(e.angle, moveA, dt * 12);
        } else {
          // Skittering dark corridor patrol
          e.patrolWait -= dt;
          if (!e.patrolTarget || Math.hypot(e.patrolTarget.x - e.x, e.patrolTarget.y - e.y) < 8) {
            e.vx *= Math.pow(0.01, dt);
            e.vy *= Math.pow(0.01, dt);
            if (e.patrolWait <= 0) {
              e.patrolTarget = pickNearbyPatrolTile(e);
              e.patrolWait = 0.35 + Math.random() * 0.8;
            }
          } else {
            const moveA = steerToward(e, e.patrolTarget.x, e.patrolTarget.y, e.speed * 0.62, dt);
            e.angle = angleLerp(e.angle, moveA, dt * 10);
          }
        }

        e.x += e.vx * dt;
        e.y += e.vy * dt;
        maze.resolveCircleWalls(e, e.r);
        e.walkDist += Math.hypot(e.x - oldX, e.y - oldY);

        // Melee bite contact against Player Tank!
        if (p.alive && e.biteCd <= 0 && Math.hypot(p.x - e.x, p.y - e.y) < e.r + p.r + 1) {
          damagePlayer(14, e.x, e.y);
          e.biteCd = 0.65;
          // Spider recoils slightly off armored hull
          const bounceA = Math.atan2(e.y - p.y, e.x - p.x);
          e.vx = Math.cos(bounceA) * 95;
          e.vy = Math.sin(bounceA) * 95;
          e.lungeTime = 0;
        }
      }
    }

    // Gentle enemy-vs-enemy separation so units don't overlap on the same pixel
    for (let i = 0; i < G.enemies.length; i++) {
      const a = G.enemies[i];
      if (a.dead) continue;
      for (let j = i + 1; j < G.enemies.length; j++) {
        const b = G.enemies[j];
        if (b.dead) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minD = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 > 0.01 && d2 < minD * minD) {
          const d = Math.sqrt(d2);
          const push = (minD - d) * 0.45;
          const nx = dx / d;
          const ny = dy / d;
          a.x -= nx * push;
          a.y -= ny * push;
          b.x += nx * push;
          b.y += ny * push;
        }
      }
    }
  }

  // =========================================================================
  // BULLETS, PICKUPS & TRANSIENT EFFECTS UPDATE
  // =========================================================================
  function updateBulletsAndPickups(dt) {
    const p = G.player;

    for (let i = G.bullets.length - 1; i >= 0; i--) {
      const b = G.bullets[i];
      b.life -= dt;
      if (b.life <= 0) {
        G.bullets.splice(i, 1);
        continue;
      }

      // Sub-step high-speed shells so they never tunnel through thin corners
      const steps = 2;
      const sdt = dt / steps;
      let hit = false;

      for (let s = 0; s < steps; s++) {
        b.x += b.vx * sdt;
        b.y += b.vy * sdt;

        if (maze.pointHitsWall(b.x, b.y, 2)) {
          hit = true;
          const distP = Math.hypot(b.x - p.x, b.y - p.y);
          destruction.spawnBurst(
            b.x, b.y, 6,
            b.fromEnemy ? ['#ffd892', '#ff6c48', '#d88c32'] : ['#e8feff', '#4ce0ff', '#f2be5c'],
            35, 105, 0.09, 0.24, 1
          );
          addFlash(b.x, b.y, 32, 0.55, b.fromEnemy ? 'warm' : 'cool', 0.08);
          SFX.wallHit(Math.max(0.15, 1 - distP / 300));
          break;
        }

        if (b.fromEnemy) {
          if (p.alive && Math.hypot(b.x - p.x, b.y - p.y) < p.r + b.r) {
            damagePlayer(b.dmg, b.x, b.y);
            hit = true;
            break;
          }
        } else {
          for (let j = 0; j < G.enemies.length; j++) {
            const e = G.enemies[j];
            if (e.dead) continue;
            if (Math.hypot(b.x - e.x, b.y - e.y) < e.r + b.r + 1) {
              damageEnemy(e, b.dmg, b.x, b.y, false);
              hit = true;
              break;
            }
          }
          if (hit) break;
        }
      }

      if (hit) G.bullets.splice(i, 1);
    }

    // Repair Crates
    for (let i = G.pickups.length - 1; i >= 0; i--) {
      const pk = G.pickups[i];
      pk.life -= dt;
      if (pk.life <= 0) {
        G.pickups.splice(i, 1);
        continue;
      }
      if (p.alive && Math.hypot(p.x - pk.x, p.y - pk.y) < p.r + 9) {
        const healAmt = Math.min(20, p.maxHp - p.hp);
        if (healAmt > 0) {
          p.hp += healAmt;
          addFloat(p.x, p.y - 12, `+${healAmt} HP`, '#68f294');
          destruction.spawnBurst(pk.x, pk.y, 10, ['#c8ffe0', '#46c864', '#38d8f0'], 25, 85, 0.16, 0.36, 2);
          SFX.heal();
          G.pickups.splice(i, 1);
        }
      }
    }

    // Transient light flashes
    for (let i = G.flashes.length - 1; i >= 0; i--) {
      G.flashes[i].life -= dt;
      if (G.flashes[i].life <= 0) G.flashes.splice(i, 1);
    }

    // Floating combat numbers
    for (let i = G.floats.length - 1; i >= 0; i--) {
      const f = G.floats[i];
      f.life -= dt;
      f.y -= 18 * dt;
      if (f.life <= 0) G.floats.splice(i, 1);
    }
  }

  // =========================================================================
  // MAIN RAYCAST-OCCLUDED RENDERING PIPELINE (ZERO VISION PAST WALLS!)
  // =========================================================================
  function buildVisibilityClipPath(poly, camX, camY) {
    ctx.beginPath();
    if (!poly || poly.length < 3) return;
    ctx.moveTo(poly[0].x - camX, poly[0].y - camY);
    for (let i = 1; i < poly.length; i++) {
      ctx.lineTo(poly[i].x - camX, poly[i].y - camY);
    }
    ctx.closePath();
  }

  function renderGame() {
    const p = G.player;
    const shakeX = G.shake > 0.1 ? (Math.random() * 2 - 1) * G.shake : 0;
    const shakeY = G.shake > 0.1 ? (Math.random() * 2 - 1) * G.shake : 0;
    const camX = Math.round(G.camX + shakeX);
    const camY = Math.round(G.camY + shakeY);

    // Compute exact raycast visibility polygon from Player Tank center!
    G.vis = Vision.computeVisibility(maze, p.x, p.y, 315);
    const vis = G.vis;

    // -----------------------------------------------------------------------
    // 1) Prepare 4×4 Bayer Dynamic Lights (STRICTLY LOS-checked!)
    // -----------------------------------------------------------------------
    lighting.beginFrame(camX, camY);

    if (p.alive) {
      // Warm close lantern aura around tank + directional cyan-white turret headlamp beam!
      lighting.addLight(p.x, p.y, 92, lighting.duskMode ? 0.92 : 0.45, 'warm');
      lighting.addConeLight(p.x, p.y, p.turretAngle, 0.54, 215, lighting.duskMode ? 1.02 : 0.42, 'cool');
    }

    // Add flickering wall braziers ONLY if inside player's live line of sight!
    const minCx = floorDiv(Math.floor(camX / TILE) - 1, CHUNK_TILES);
    const maxCx = floorDiv(Math.floor((camX + VIEW_W) / TILE) + 1, CHUNK_TILES);
    const minCy = floorDiv(Math.floor(camY / TILE) - 1, CHUNK_TILES);
    const maxCy = floorDiv(Math.floor((camY + VIEW_H) / TILE) + 1, CHUNK_TILES);

    const flick = Math.sin(G.time * 13.7) * 0.08 + Math.cos(G.time * 22.9) * 0.05;
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const ch = maze.getChunk(cx, cy);
        for (let t = 0; t < ch.torches.length; t++) {
          const torch = ch.torches[t];
          if (Vision.hasLineOfSight(maze, p.x, p.y, torch.x, torch.y, 260)) {
            lighting.addLight(torch.x, torch.y, 74, 0.56 + flick * ((t & 1) ? 1 : -1), 'warm');
          }
        }
      }
    }

    // Add visible enemy light emitters (TNT sizzling fuse glow + Enemy Tank telegraph glow)
    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      if (e.dead) continue;
      if (!Vision.isEntityVisible(maze, p.x, p.y, e.x, e.y, e.r)) continue;
      if (e.kind === 'tnt') {
        const pulse = e.armed ? (0.85 + Math.sin(G.time * 42) * 0.35) : (0.34 + flick * 0.5);
        lighting.addLight(e.x + 4, e.y - 10, e.armed ? 68 : 42, pulse, 'warm');
      } else if (e.kind === 'tank' && e.telegraph > 0) {
        lighting.addLight(e.x, e.y, 44, 0.55, 'warm');
      }
    }

    // Visible bullet lights
    for (let i = 0; i < G.bullets.length; i++) {
      const b = G.bullets[i];
      if (Vision.hasLineOfSight(maze, p.x, p.y, b.x, b.y, 290)) {
        lighting.addLight(b.x, b.y, 34, 0.52, b.fromEnemy ? 'warm' : 'cool');
      }
    }

    // Visible muzzle / explosion flashes
    for (let i = 0; i < G.flashes.length; i++) {
      const fl = G.flashes[i];
      if (Vision.hasLineOfSight(maze, p.x, p.y, fl.x, fl.y, 310)) {
        const k = fl.life / fl.maxLife;
        lighting.addLight(fl.x, fl.y, fl.r, fl.intensity * k, fl.channel);
      }
    }

    // -----------------------------------------------------------------------
    // 2) Clear Viewport to Pure Unseen Darkness (#090612)
    // -----------------------------------------------------------------------
    ctx.fillStyle = '#090612';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    // Subtle dim static memory silhouette of previously-explored walls ONLY
    // (Zero enemy info, zero floor info — just faint spatial orientation!)
    const startTx = Math.floor(camX / TILE) - 1;
    const endTx = Math.floor((camX + VIEW_W) / TILE) + 1;
    const startTy = Math.floor(camY / TILE) - 1;
    const endTy = Math.floor((camY + VIEW_H) / TILE) + 1;

    for (let ty = startTy; ty <= endTy; ty++) {
      for (let tx = startTx; tx <= endTx; tx++) {
        const tk = `${tx},${ty}`;
        if (!maze.explored.has(tk) || vis.visibleWalls.has(tk)) continue;
        if (!maze.isWall(tx, ty)) continue;
        const sx = tx * TILE - camX;
        const sy = ty * TILE - camY;
        ctx.fillStyle = '#130e1d';
        ctx.fillRect(sx, sy, TILE, TILE);
        ctx.fillStyle = '#1d152a';
        ctx.fillRect(sx + 1, sy + 1, TILE - 2, 1);
      }
    }

    // -----------------------------------------------------------------------
    // 3) STRICT RAYCAST CLIPPED PASS: Floor, Decals, Pickups, Enemies, Player, Bullets!
    //    NOTHING outside vis.poly can EVER render — impossible to see past walls!
    // -----------------------------------------------------------------------
    ctx.save();
    buildVisibilityClipPath(vis.poly, camX, camY);
    ctx.clip();

    // 3a. Masonry floor & persistent chunk decals
    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const ch = maze.getChunk(cx, cy);
        const dx = cx * CHUNK_PX - camX;
        const dy = cy * CHUNK_PX - camY;
        ctx.drawImage(ch.floorCanvas, dx, dy);
        ctx.drawImage(ch.decalCanvas, dx, dy);

        // Render wall/floor braziers (glowing flame ember on torch positions)
        for (let t = 0; t < ch.torches.length; t++) {
          const tr = ch.torches[t];
          const tx = Math.round(tr.x - camX);
          const ty = Math.round(tr.y - camY);
          if (tx < -8 || tx > VIEW_W + 8 || ty < -8 || ty > VIEW_H + 8) continue;
          ctx.fillStyle = '#362634';
          ctx.fillRect(tx - 3, ty - 2, 6, 5);
          ctx.fillStyle = '#c8832c';
          ctx.fillRect(tx - 2, ty - 2, 4, 2);
          const flk = ((Math.floor(G.time * 12) + t) & 1);
          ctx.fillStyle = '#ff8c2c';
          ctx.fillRect(tx - 2, ty - 4 - flk, 4, 3);
          ctx.fillStyle = '#fff2a4';
          ctx.fillRect(tx - 1, ty - 4, 2, 2);
        }
      }
    }

    // 3b. Repair Kit Pickups
    const pulseFrame = Math.floor(G.time * 5) & 1;
    const medCanvas = Sprites.getRepairKitCanvas(pulseFrame);
    for (let i = 0; i < G.pickups.length; i++) {
      const pk = G.pickups[i];
      if (!Vision.hasLineOfSight(maze, p.x, p.y, pk.x, pk.y, 280)) continue;
      const sx = Math.round(pk.x - camX);
      const sy = Math.round(pk.y - camY + Math.sin(G.time * 5 + i) * 1.5);
      lighting.drawPixelShadow(ctx, sx, pk.y - camY + 3, 6, 4, null);
      ctx.drawImage(medCanvas, sx - 7, sy - 7);
    }

    // 3c. 3 Distinct Enemy Units (STRICTLY LOS-gated + visPoly clipped!)
    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      if (e.dead) continue;
      if (!Vision.isEntityVisible(maze, p.x, p.y, e.x, e.y, e.r)) continue;

      const sx = Math.round(e.x - camX);
      const sy = Math.round(e.y - camY);
      if (sx < -32 || sx > VIEW_W + 32 || sy < -32 || sy > VIEW_H + 32) continue;

      const light = lighting.sampleSpriteLight(e.x, e.y);

      if (e.kind === 'tank') {
        // Crisp pure-pixel red laser sight telegraph (stops cleanly at maze walls!)
        if (e.telegraph > 0) {
          const dirX = Math.cos(e.telegraphAngle);
          const dirY = Math.sin(e.telegraphAngle);
          const hit = Vision.castRayGrid(maze, e.x, e.y, dirX, dirY, 240);
          const blink = (Math.floor(G.time * 28) & 1) === 0;
          ctx.fillStyle = blink ? '#ff5850' : '#ffda74';
          const phase = (Math.floor(G.time * 40) % 4);
          for (let d = 12 + phase; d < hit.dist; d += 4) {
            ctx.fillRect(Math.round(e.x + dirX * d - camX), Math.round(e.y + dirY * d - camY), 2, 2);
          }
        }

        lighting.drawPixelShadow(ctx, sx, sy, 11, 9, light);
        const treadFrame = Math.floor(e.treadDist * 0.45) & 3;
        const hullC = Sprites.getTankHullCanvas('crimson', treadFrame, light, e.hullAngle, true);
        const turC = Sprites.getTankTurretCanvas('crimson', light, e.turretAngle, true, e.telegraph > 0);

        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(e.hullAngle);
        ctx.drawImage(hullC, -(hullC.width >> 1), -(hullC.height >> 1));
        ctx.restore();

        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(e.turretAngle);
        ctx.drawImage(turC, -11 - Math.round(e.recoil), -(turC.height >> 1));
        ctx.restore();
      } else if (e.kind === 'tnt') {
        // Draw crisp pixel blast-radius warning ring when armed!
        if (e.armed) {
          const progress = 1 - e.fuseTimer / e.fuseMax;
          const r = Math.round(e.blastRadius * (0.45 + progress * 0.55));
          const flashCol = (Math.floor(G.time * 24) & 1) ? '#ff5842' : '#ffe072';
          ctx.fillStyle = flashCol;
          for (let k = 0; k < 36; k++) {
            const a = (k / 36) * Math.PI * 2;
            ctx.fillRect(Math.round(sx + Math.cos(a) * r), Math.round(sy + Math.sin(a) * r), 2, 2);
          }
        }

        lighting.drawPixelShadow(ctx, sx, sy + 5, 9, 5, light);
        const wf = e.armed ? 0 : (Math.floor(e.walkDist * 0.35) & 3);
        const sf = Math.floor(e.sparkTimer) & 1;
        const jitterX = e.armed ? ((Math.random() * 2 - 1) * 1.4) : 0;
        const tntC = Sprites.getTntWalkerCanvas(wf, e.armed, sf, light);
        ctx.drawImage(tntC, Math.round(sx - (tntC.width >> 1) + jitterX), Math.round(sy - (tntC.height >> 1) - 2));
      } else {
        // Stalker Spider
        lighting.drawPixelShadow(ctx, sx, sy, 10, 7, light);
        const wf = Math.floor(e.walkDist * 0.42) & 3;
        const spC = Sprites.getSpiderCanvas(wf, e.lungeTime > 0, light, e.angle);
        ctx.save();
        ctx.translate(sx, sy);
        ctx.rotate(e.angle);
        ctx.drawImage(spC, -(spC.width >> 1), -(spC.height >> 1));
        ctx.restore();
      }

      // Brief crisp white hit flash ring + miniature HP bar when damaged
      if (e.hitFlash > 0) {
        ctx.fillStyle = 'rgba(255, 252, 232, 0.55)';
        ctx.fillRect(sx - 6, sy - 6, 12, 12);
      }
      if (e.hp < e.maxHp && e.hp > 0) {
        const bw = 18;
        const bx = sx - 9;
        const by = sy - 16;
        ctx.fillStyle = '#0f0c14';
        ctx.fillRect(bx - 1, by - 1, bw + 2, 4);
        ctx.fillStyle = '#e84e58';
        ctx.fillRect(bx, by, Math.max(1, Math.round((e.hp / e.maxHp) * bw)), 2);
      }
    }

    // 3d. Player Emerald Tank
    if (p.alive) {
      const psx = Math.round(p.x - camX);
      const psy = Math.round(p.y - camY);
      const pLight = lighting.sampleSpriteLight(p.x, p.y);
      const blinkHide = p.invuln > 0 && (Math.floor(G.time * 24) & 1) === 1;

      lighting.drawPixelShadow(ctx, psx, psy, 11, 9, pLight);
      const treadFrame = Math.floor(p.treadDist * 0.45) & 3;
      const hullC = Sprites.getTankHullCanvas('emerald', treadFrame, pLight, p.hullAngle, false);
      const turC = Sprites.getTankTurretCanvas('emerald', pLight, p.turretAngle, false, false);

      ctx.save();
      if (blinkHide) ctx.globalAlpha = 0.55;
      ctx.translate(psx, psy);
      ctx.rotate(p.hullAngle);
      ctx.drawImage(hullC, -(hullC.width >> 1), -(hullC.height >> 1));
      ctx.restore();

      ctx.save();
      if (blinkHide) ctx.globalAlpha = 0.55;
      ctx.translate(psx, psy);
      ctx.rotate(p.turretAngle);
      ctx.drawImage(turC, -11 - Math.round(p.recoil), -(turC.height >> 1));
      ctx.restore();
    }

    // 3e. Projectiles (strictly inside visPoly)
    const pProj = Sprites.getProjectileCanvas(false);
    const eProj = Sprites.getProjectileCanvas(true);
    for (let i = 0; i < G.bullets.length; i++) {
      const b = G.bullets[i];
      const bx = Math.round(b.x - camX);
      const by = Math.round(b.y - camY);
      if (bx < -12 || bx > VIEW_W + 12 || by < -12 || by > VIEW_H + 12) continue;
      const spr = b.fromEnemy ? eProj : pProj;
      ctx.save();
      ctx.translate(bx, by);
      ctx.rotate(b.angle);
      ctx.drawImage(spr, -(spr.width >> 1), -(spr.height >> 1));
      ctx.restore();
    }

    // 3f. Voronoi Shards, Shockwaves & Sparks (strictly inside visPoly!)
    destruction.renderWorld(ctx, camX, camY, VIEW_W, VIEW_H);

    ctx.restore(); // END STRICT visPoly CLIP

    // -----------------------------------------------------------------------
    // 4) Draw Directly-Seen Exposed Wall Blocks (Crisp Normal-Mapped Amber Bricks!)
    //    Only wall tiles bounding your live sightline appear — nothing past them!
    // -----------------------------------------------------------------------
    vis.visibleWalls.forEach((tk) => {
      const parts = tk.split(',');
      const tx = Number(parts[0]);
      const ty = Number(parts[1]);
      const sx = tx * TILE - camX;
      const sy = ty * TILE - camY;
      if (sx + TILE < 0 || sx > VIEW_W || sy + TILE < 0 || sy > VIEW_H) return;

      const cx = floorDiv(tx, CHUNK_TILES);
      const cy = floorDiv(ty, CHUNK_TILES);
      const ch = maze.getChunk(cx, cy);
      const lx = ((tx % CHUNK_TILES) + CHUNK_TILES) % CHUNK_TILES;
      const ly = ((ty % CHUNK_TILES) + CHUNK_TILES) % CHUNK_TILES;
      ctx.drawImage(ch.wallCanvas, lx * TILE, ly * TILE, TILE, TILE, sx, sy, TILE, TILE);
    });

    // -----------------------------------------------------------------------
    // 5) Crisp 4×4 Bayer-Dithered Dynamic Lighting Overlay (clipped to sight + exposed walls!)
    // -----------------------------------------------------------------------
    ctx.save();
    ctx.beginPath();
    if (vis.poly && vis.poly.length >= 3) {
      ctx.moveTo(vis.poly[0].x - camX, vis.poly[0].y - camY);
      for (let i = 1; i < vis.poly.length; i++) {
        ctx.lineTo(vis.poly[i].x - camX, vis.poly[i].y - camY);
      }
      ctx.closePath();
    }
    vis.visibleWalls.forEach((tk) => {
      const parts = tk.split(',');
      const sx = Number(parts[0]) * TILE - camX;
      const sy = Number(parts[1]) * TILE - camY;
      if (sx + TILE >= 0 && sx <= VIEW_W && sy + TILE >= 0 && sy <= VIEW_H) {
        ctx.rect(sx, sy, TILE, TILE);
      }
    });
    ctx.clip();
    lighting.renderOverlay(ctx, G.hurtFlash);
    ctx.restore();

    // -----------------------------------------------------------------------
    // 6) Crisp Floating Combat Numbers & Pixel Reticle
    // -----------------------------------------------------------------------
    if (G.floats.length > 0) {
      ctx.font = 'bold 8px Silkscreen, monospace';
      ctx.textAlign = 'center';
      for (let i = 0; i < G.floats.length; i++) {
        const f = G.floats[i];
        const fx = Math.round(f.x - camX);
        const fy = Math.round(f.y - camY);
        ctx.fillStyle = '#0f0c14';
        ctx.fillText(f.text, fx + 1, fy + 1);
        ctx.fillStyle = f.color;
        ctx.fillText(f.text, fx, fy);
      }
    }

    // Hurt vignette flash border
    if (G.hurtFlash > 0.02 || (p.alive && p.hp <= 30)) {
      const lowPulse = (p.alive && p.hp <= 30) ? (0.14 + Math.sin(G.time * 7) * 0.08) : 0;
      const a = Math.min(0.45, G.hurtFlash * 0.35 + lowPulse);
      ctx.strokeStyle = `rgba(232, 68, 78, ${a.toFixed(2)})`;
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, VIEW_W - 6, VIEW_H - 6);
    }

    // Crisp Pixel Aim Reticle during active play
    if (G.mode === 'playing' && p.alive) {
      const mx = Math.round(G.mouseX);
      const my = Math.round(G.mouseY);
      ctx.fillStyle = '#0f0c14';
      ctx.fillRect(mx - 6, my - 1, 4, 3);
      ctx.fillRect(mx + 3, my - 1, 4, 3);
      ctx.fillRect(mx - 1, my - 6, 3, 4);
      ctx.fillRect(mx - 1, my + 3, 3, 4);
      ctx.fillStyle = '#aaf5ff';
      ctx.fillRect(mx - 5, my, 3, 1);
      ctx.fillRect(mx + 3, my, 3, 1);
      ctx.fillRect(mx, my - 5, 1, 3);
      ctx.fillRect(mx, my + 3, 1, 3);
      ctx.fillStyle = '#f2be5c';
      ctx.fillRect(mx, my, 1, 1);
    }
  }

  // =========================================================================
  // RAYCAST-ONLY EXPLORED RADAR MINIMAP (NEVER CHEATS PAST WALLS!)
  // =========================================================================
  function renderMinimap() {
    const p = G.player;
    if (!p) return;

    const mw = miniCanvas.width;
    const mh = miniCanvas.height;
    miniCtx.fillStyle = '#090612';
    miniCtx.fillRect(0, 0, mw, mh);

    const cell = 4; // 4px per maze tile -> shows 45x30 tiles around player!
    const ptx = Math.floor(p.x / TILE);
    const pty = Math.floor(p.y / TILE);
    const halfCols = Math.ceil(mw / (cell * 2)) + 1;
    const halfRows = Math.ceil(mh / (cell * 2)) + 1;

    const visWalls = G.vis ? G.vis.visibleWalls : null;
    const visFloors = G.vis ? G.vis.visibleFloors : null;

    for (let dy = -halfRows; dy <= halfRows; dy++) {
      for (let dx = -halfCols; dx <= halfCols; dx++) {
        const tx = ptx + dx;
        const ty = pty + dy;
        const tk = `${tx},${ty}`;
        if (!maze.explored.has(tk)) continue;

        const sx = (mw >> 1) + dx * cell - (cell >> 1);
        const sy = (mh >> 1) + dy * cell - (cell >> 1);
        if (sx + cell < 0 || sx > mw || sy + cell < 0 || sy > mh) continue;

        const isW = maze.isWall(tx, ty);
        const inLiveSight = isW ? (visWalls && visWalls.has(tk)) : (visFloors && visFloors.has(tk));

        if (isW) {
          miniCtx.fillStyle = inLiveSight ? '#c8832c' : '#58381c';
        } else {
          miniCtx.fillStyle = inLiveSight ? '#352d48' : '#1b1526';
        }
        miniCtx.fillRect(sx, sy, cell, cell);
      }
    }

    // Sanctuary Origin subtle cyan dot
    const ox = (mw >> 1) + (5 - ptx) * cell;
    const oy = (mh >> 1) + (5 - pty) * cell;
    if (ox >= 0 && ox < mw && oy >= 0 && oy < mh) {
      miniCtx.fillStyle = '#38d8f0';
      miniCtx.fillRect(ox - 1, oy - 1, 3, 3);
    }

    // ONLY show enemies currently in direct live raycast LOS! (Zero radar cheating!)
    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      if (e.dead) continue;
      if (!Vision.isEntityVisible(maze, p.x, p.y, e.x, e.y, e.r)) continue;
      const ex = (mw >> 1) + ((e.x - p.x) / TILE) * cell;
      const ey = (mh >> 1) + ((e.y - p.y) / TILE) * cell;
      if (ex < 0 || ex >= mw || ey < 0 || ey >= mh) continue;
      miniCtx.fillStyle = e.kind === 'tnt' ? '#ffd24c' : e.kind === 'spider' ? '#c87eff' : '#ff4e58';
      miniCtx.fillRect(Math.round(ex) - 1, Math.round(ey) - 1, 3, 3);
    }

    // Player emerald marker + crisp aim direction tick
    const cx = mw >> 1;
    const cy = mh >> 1;
    miniCtx.fillStyle = '#46e874';
    miniCtx.fillRect(cx - 2, cy - 2, 4, 4);
    miniCtx.fillStyle = '#aaf5ff';
    miniCtx.fillRect(
      Math.round(cx + Math.cos(p.turretAngle) * 4) - 1,
      Math.round(cy + Math.sin(p.turretAngle) * 4) - 1,
      2, 2
    );
  }

  // =========================================================================
  // TITLE SCREEN LIVE PIXEL-ART DECAL PLAQUES & SIDEBAR UNIT ICONS
  // =========================================================================
  function renderSidebarIcons() {
    const light = { lx: -0.35, ly: -0.55, lz: 0.76, intensity: 1.15 };

    // 1. Enemy Tank icon
    const ict = el.iconTank.getContext('2d');
    ict.imageSmoothingEnabled = false;
    ict.clearRect(0, 0, 24, 24);
    const eh = Sprites.getTankHullCanvas('crimson', 0, light, -0.4, true);
    const et = Sprites.getTankTurretCanvas('crimson', light, -0.4, true, false);
    ict.save();
    ict.translate(12, 12);
    ict.scale(0.76, 0.76);
    ict.rotate(-0.4);
    ict.drawImage(eh, -(eh.width >> 1), -(eh.height >> 1));
    ict.drawImage(et, -11, -(et.height >> 1));
    ict.restore();

    // 2. TNT Walker icon
    const icn = el.iconTnt.getContext('2d');
    icn.imageSmoothingEnabled = false;
    icn.clearRect(0, 0, 24, 24);
    const tnt = Sprites.getTntWalkerCanvas(1, false, 0, light);
    icn.drawImage(tnt, 0, 0, tnt.width, tnt.height, 1, 0, 22, 24);

    // 3. Stalker Spider icon
    const ics = el.iconSpider.getContext('2d');
    ics.imageSmoothingEnabled = false;
    ics.clearRect(0, 0, 24, 24);
    const sp = Sprites.getSpiderCanvas(0, false, light, -0.45);
    ics.save();
    ics.translate(12, 12);
    ics.scale(0.82, 0.82);
    ics.rotate(-0.45);
    ics.drawImage(sp, -(sp.width >> 1), -(sp.height >> 1));
    ics.restore();
  }

  function renderTitleDecals(t) {
    // Left Plaque: Animated Normal-Mapped Player Tank
    const lc = el.titleDecalLeft;
    const lctx = lc.getContext('2d');
    lctx.imageSmoothingEnabled = false;
    lctx.fillStyle = '#151020';
    lctx.fillRect(0, 0, lc.width, lc.height);

    // Subtle stone grid background
    lctx.fillStyle = '#1d172c';
    for (let y = 0; y < lc.height; y += 16) lctx.fillRect(0, y, lc.width, 1);
    for (let x = 0; x < lc.width; x += 16) lctx.fillRect(x, 0, 1, lc.height);

    const lightL = { lx: Math.cos(t * 0.9) * 0.45, ly: -0.58, lz: 0.72, intensity: 1.18 };
    const hullA = -Math.PI * 0.5 + Math.sin(t * 0.7) * 0.25;
    const turA = -Math.PI * 0.5 + Math.sin(t * 1.45) * 0.75;
    const tf = Math.floor(t * 6) & 3;
    const hullC = Sprites.getTankHullCanvas('emerald', tf, lightL, hullA, false);
    const turC = Sprites.getTankTurretCanvas('emerald', lightL, turA, false, false);

    // Cyan vision cone preview radiating from tank turret!
    lctx.save();
    lctx.translate(70, 118);
    lctx.fillStyle = 'rgba(56, 216, 240, 0.14)';
    lctx.beginPath();
    lctx.moveTo(0, 0);
    lctx.arc(0, 0, 72, turA - 0.42, turA + 0.42);
    lctx.closePath();
    lctx.fill();
    lctx.scale(3, 3);
    lctx.save();
    lctx.rotate(hullA);
    lctx.drawImage(hullC, -(hullC.width >> 1), -(hullC.height >> 1));
    lctx.restore();
    lctx.save();
    lctx.rotate(turA);
    lctx.drawImage(turC, -11, -(turC.height >> 1));
    lctx.restore();
    lctx.restore();

    // Right Plaque: Live Animated Showcase of ALL 3 Hostile Units!
    const rc = el.titleDecalRight;
    const rctx = rc.getContext('2d');
    rctx.imageSmoothingEnabled = false;
    rctx.fillStyle = '#151020';
    rctx.fillRect(0, 0, rc.width, rc.height);

    rctx.fillStyle = '#1d172c';
    for (let y = 0; y < rc.height; y += 16) rctx.fillRect(0, y, rc.width, 1);
    for (let x = 0; x < rc.width; x += 16) rctx.fillRect(x, 0, 1, rc.height);

    const lightR = { lx: -0.35, ly: -0.58, lz: 0.74, intensity: 1.18 };
    const wf = Math.floor(t * 7) & 3;
    const sf = Math.floor(t * 10) & 1;

    // Slot 1: Enemy Tank
    rctx.save();
    rctx.translate(38, 38);
    rctx.scale(1.85, 1.85);
    const eHull = Sprites.getTankHullCanvas('crimson', wf, lightR, 0, true);
    const eTur = Sprites.getTankTurretCanvas('crimson', lightR, Math.sin(t * 1.3) * 0.4, true, (Math.floor(t * 2) & 1) === 0);
    rctx.drawImage(eHull, -(eHull.width >> 1), -(eHull.height >> 1));
    rctx.rotate(Math.sin(t * 1.3) * 0.4);
    rctx.drawImage(eTur, -11, -(eTur.height >> 1));
    rctx.restore();

    // Slot 2: TNT Walker (TNT with animated legs!)
    rctx.save();
    rctx.translate(38, 110);
    rctx.scale(2, 2);
    const tntC = Sprites.getTntWalkerCanvas(wf, false, sf, lightR);
    rctx.drawImage(tntC, -(tntC.width >> 1), -(tntC.height >> 1));
    rctx.restore();

    // Slot 3: Stalker Spider
    rctx.save();
    rctx.translate(38, 180);
    rctx.scale(1.95, 1.95);
    const spC = Sprites.getSpiderCanvas(wf, (Math.floor(t * 2.5) & 3) === 0, lightR, Math.sin(t * 2.2) * 0.2);
    rctx.rotate(Math.sin(t * 2.2) * 0.2);
    rctx.drawImage(spC, -(spC.width >> 1), -(spC.height >> 1));
    rctx.restore();

    // Crisp unit labels
    rctx.font = 'bold 8px Silkscreen, monospace';
    rctx.textAlign = 'left';
    rctx.fillStyle = '#ff727c';
    rctx.fillText('TANK', 75, 36);
    rctx.fillStyle = '#a298b4';
    rctx.fillText('ARMOR', 75, 48);

    rctx.fillStyle = '#ffd254';
    rctx.fillText('TNT', 75, 108);
    rctx.fillStyle = '#a298b4';
    rctx.fillText('WALKER', 75, 120);

    rctx.fillStyle = '#c88cff';
    rctx.fillText('SPIDER', 75, 178);
    rctx.fillStyle = '#a298b4';
    rctx.fillText('RUSHER', 75, 190);
  }

  // =========================================================================
  // HUD DOM SYNC
  // =========================================================================
  function updateHudDom() {
    const p = G.player;
    if (!p) return;

    const pcx = floorDiv(Math.floor(p.x / TILE), CHUNK_TILES);
    const pcy = floorDiv(Math.floor(p.y / TILE), CHUNK_TILES);
    el.hudSector.textContent = `SECTOR ${pcx},${pcy}`;

    const hpPct = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100));
    el.hudHp.textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
    el.hudHpFill.style.width = `${hpPct}%`;
    el.hudHpFill.classList.toggle('low', p.hp <= 30);

    const dashPct = Math.max(0, Math.min(100, (1 - p.dashCd / p.dashMaxCd) * 100));
    el.hudDashFill.style.width = `${dashPct}%`;

    el.hudScore.textContent = String(G.score);
    el.hudBest.textContent = String(save.bestScore);
    el.hudDepth.textContent = `${G.maxDepthM}m`;
    el.hudTiles.textContent = String(maze.explored.size);

    el.hudKillsTank.textContent = String(G.kills.tank);
    el.hudKillsTnt.textContent = String(G.kills.tnt);
    el.hudKillsSpider.textContent = String(G.kills.spider);
  }

  // =========================================================================
  // MAIN LOOP
  // =========================================================================
  let lastTs = 0;

  function frame(ts) {
    requestAnimationFrame(frame);
    const rawDt = lastTs ? Math.min(0.05, (ts - lastTs) * 0.001) : 1 / 60;
    lastTs = ts;
    G.time += rawDt;

    if (G.mode === 'menu') {
      // Gentle live raycast turret sweep in sanctuary behind title screen!
      const p = G.player;
      p.turretAngle = Math.sin(G.time * 0.55) * 1.8;
      p.hullAngle = Math.cos(G.time * 0.35) * 0.25;
      G.camX = p.x - VIEW_W * 0.5 + Math.cos(p.turretAngle) * 20;
      G.camY = p.y - VIEW_H * 0.5 + Math.sin(p.turretAngle) * 20;
      renderGame();
      renderTitleDecals(G.time);
      return;
    }

    if (G.mode === 'paused') {
      return;
    }

    G.shake = Math.max(0, G.shake - rawDt * 22);
    G.hurtFlash = Math.max(0, G.hurtFlash - rawDt * 2.8);

    if (G.hitstop > 0) {
      G.hitstop = Math.max(0, G.hitstop - rawDt);
      renderGame();
      return;
    }

    if (G.mode === 'playing') {
      updatePlayer(rawDt);
      populateNearbyChunks();
      updateEnemies(rawDt);
      updateBulletsAndPickups(rawDt);
      destruction.update(rawDt);

      // Smooth camera tracking player with slight mouse-look peek (tactile corner peeking!)
      const p = G.player;
      const lookX = ((G.mouseX / VIEW_W) - 0.5) * 34;
      const lookY = ((G.mouseY / VIEW_H) - 0.5) * 26;
      const targetCamX = p.x - VIEW_W * 0.5 + lookX;
      const targetCamY = p.y - VIEW_H * 0.5 + lookY;
      const camLerp = Math.min(1, rawDt * 8.5);
      G.camX += (targetCamX - G.camX) * camLerp;
      G.camY += (targetCamY - G.camY) * camLerp;

      updateHudDom();
      G.minimapTimer += rawDt;
      if (G.minimapTimer >= 0.08) {
        G.minimapTimer = 0;
        renderMinimap();
      }
    } else if (G.mode === 'gameover') {
      destruction.update(rawDt);
      updateBulletsAndPickups(rawDt);
    }

    renderGame();
  }

  // =========================================================================
  // INPUT & UI WIRING
  // =========================================================================
  function updateMouseCoords(ev) {
    const rect = canvas.getBoundingClientRect();
    G.mouseX = Math.max(0, Math.min(VIEW_W, ((ev.clientX - rect.left) / rect.width) * VIEW_W));
    G.mouseY = Math.max(0, Math.min(VIEW_H, ((ev.clientY - rect.top) / rect.height) * VIEW_H));
  }

  canvas.addEventListener('mousemove', updateMouseCoords);
  canvas.addEventListener('mousedown', (ev) => {
    SFX.unlock();
    updateMouseCoords(ev);
    if (G.mode !== 'playing') return;
    if (ev.button === 0) {
      G.mouseDown = true;
      firePlayerCannon();
    } else if (ev.button === 2) {
      triggerPlayerDash();
    }
  });
  window.addEventListener('mouseup', (ev) => {
    if (ev.button === 0) G.mouseDown = false;
  });
  canvas.addEventListener('contextmenu', (ev) => ev.preventDefault());

  window.addEventListener('keydown', (ev) => {
    G.keys[ev.code] = true;
    SFX.unlock();

    if (ev.code === 'ShiftLeft' || ev.code === 'ShiftRight') {
      if (G.mode === 'playing') triggerPlayerDash();
    } else if (ev.code === 'KeyP' || ev.code === 'Escape') {
      if (G.mode === 'playing' || G.mode === 'paused') togglePause();
    } else if (ev.code === 'KeyK') {
      toggleLampMode();
    } else if (ev.code === 'KeyM') {
      toggleMute();
    } else if (ev.code === 'KeyR' && G.mode === 'playing') {
      SFX.uiDeploy();
      startNewRun();
    }
  });

  window.addEventListener('keyup', (ev) => {
    G.keys[ev.code] = false;
  });

  window.addEventListener('blur', () => {
    G.mouseDown = false;
    for (const k of Object.keys(G.keys)) G.keys[k] = false;
  });

  function syncAudioUi() {
    const pct = Math.round(SFX.getVolume() * 100);
    el.volumeSlider.value = String(pct);
    el.volumeVal.textContent = `${pct}%`;
    el.pauseVolumeSlider.value = String(pct);
    el.pauseVolumeVal.textContent = `${pct}%`;
    el.btnMute.textContent = SFX.isMuted() ? 'SFX Off [M]' : 'SFX On [M]';
  }

  function toggleLampMode() {
    lighting.duskMode = !lighting.duskMode;
    el.btnLamp.textContent = lighting.duskMode ? 'Dusk [K]' : 'Bright [K]';
    SFX.uiClick();
  }

  function toggleMute() {
    SFX.toggleMute();
    syncAudioUi();
  }

  el.volumeSlider.addEventListener('input', (e) => {
    SFX.setVolume(Number(e.target.value) / 100);
    syncAudioUi();
  });
  el.pauseVolumeSlider.addEventListener('input', (e) => {
    SFX.setVolume(Number(e.target.value) / 100);
    syncAudioUi();
  });

  el.btnLamp.addEventListener('click', (e) => { e.currentTarget.blur(); toggleLampMode(); });
  el.btnMute.addEventListener('click', (e) => { e.currentTarget.blur(); toggleMute(); });
  el.btnPause.addEventListener('click', (e) => { e.currentTarget.blur(); togglePause(); });
  el.btnNewMaze.addEventListener('click', (e) => { e.currentTarget.blur(); SFX.uiDeploy(); startNewRun(); });

  el.btnPlay.addEventListener('click', () => { SFX.unlock(); SFX.uiDeploy(); startNewRun(); });
  el.btnResume.addEventListener('click', () => togglePause());
  el.btnPauseRestart.addEventListener('click', () => { SFX.uiDeploy(); startNewRun(); });
  el.btnPauseMenu.addEventListener('click', () => { SFX.uiClick(); showMenu(); });
  el.btnRetry.addEventListener('click', () => { SFX.uiDeploy(); startNewRun(); });
  el.btnGoMenu.addEventListener('click', () => { SFX.uiClick(); showMenu(); });

  // Expose clean inspection API for automated verification
  window.NM.Game = {
    G,
    maze,
    lighting,
    destruction,
    startNewRun,
    createEnemy,
    detonateTnt,
  };

  // Boot
  SFX.init();
  syncAudioUi();
  renderSidebarIcons();
  showMenu();
  requestAnimationFrame(frame);
})();
