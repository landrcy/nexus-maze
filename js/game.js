/* ==========================================================================
   js/game.js — Nexus Maze v3.0 (Online Giant Prebuilt-Room Tank Labyrinth)
   - Giant bounded 68×68 fortress with 7 prebuilt rooms + winding corridors
   - 1 Global Shared Online Server (Trystero 0.27 WebRTC + BroadcastChannel)
     with custom Callsign, random room spawn, PvP combat, & live Teaming
   - Transparent Tab Tactical Map Overlay (player dot, visible enemy dots,
     allied teammate dots, explored rooms & live coordinates!)
   - 5 Hostile Units: Enemy Tank, Smaller Pink Strafing 3-Burst Tank,
     TNT Walker, Stalker Spider, & Swarm Ants (5–8+ packs!)
   - Proximity Despawn/Respawn Director + Strong A* Pathfinding (stalk random
     point near player changing every 10s -> linger 5s -> random wander!)
   - Debug Console (` key) with full RESET ALL & live spawners
   ========================================================================== */

(() => {
  const { SFX, Sprites, Maze, Vision, Lighting, Destruction, Net } = window.NM;
  const { GiantFortressMaze, TILE, MAP_TILES, CHUNK_TILES, CHUNK_PX, GLOBAL_SEED, floorDiv } = Maze;

  const VERSION = 'v3.1';
  const VIEW_W = 480;
  const VIEW_H = 360;

  // Faction rules: Tanks <-> Bugs fight each other & Players; TNT runners hunt Players ONLY!
  const isTankUnit = (k) => k === 'tank' || k === 'pinkTank';
  const isBugUnit = (k) => k === 'spider' || k === 'ant';

  const canvas = document.getElementById('stage');
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;

  // Offscreen masks for glitch-free square wall reveal + world-locked Bayer lighting
  const wallMaskCanvas = document.createElement('canvas');
  wallMaskCanvas.width = VIEW_W;
  wallMaskCanvas.height = VIEW_H;
  const wallMaskCtx = wallMaskCanvas.getContext('2d');

  const lightLayerCanvas = document.createElement('canvas');
  lightLayerCanvas.width = VIEW_W;
  lightLayerCanvas.height = VIEW_H;
  const lightLayerCtx = lightLayerCanvas.getContext('2d');
  lightLayerCtx.imageSmoothingEnabled = false;

  // DOM References
  const el = {
    versionBadge: document.getElementById('versionBadge'),
    titleOverlay: document.getElementById('titleOverlay'),
    titleBestScore: document.getElementById('titleBestScore'),
    titleDecalLeft: document.getElementById('titleDecalLeft'),
    titleDecalRight: document.getElementById('titleDecalRight'),
    inputCallsign: document.getElementById('inputCallsign'),
    btnPlay: document.getElementById('btnPlay'),
    pauseModal: document.getElementById('pauseModal'),
    gameoverModal: document.getElementById('gameoverModal'),
    debugModal: document.getElementById('debugModal'),
    dbgStats: document.getElementById('dbgStats'),
    dbgResetAll: document.getElementById('dbgResetAll'),
    dbgSpawnTank: document.getElementById('dbgSpawnTank'),
    dbgSpawnPink: document.getElementById('dbgSpawnPink'),
    dbgSpawnTnt: document.getElementById('dbgSpawnTnt'),
    dbgSpawnSpider: document.getElementById('dbgSpawnSpider'),
    dbgSpawnAnts: document.getElementById('dbgSpawnAnts'),
    dbgRevealMap: document.getElementById('dbgRevealMap'),
    dbgGodMode: document.getElementById('dbgGodMode'),
    btnOpenDebug: document.getElementById('btnOpenDebug'),
    btnCloseDebug: document.getElementById('btnCloseDebug'),
    btnResume: document.getElementById('btnResume'),
    btnPauseMenu: document.getElementById('btnPauseMenu'),
    btnRetry: document.getElementById('btnRetry'),
    btnGoMenu: document.getElementById('btnGoMenu'),
    btnTabMap: document.getElementById('btnTabMap'),
    btnLeaveServer: document.getElementById('btnLeaveServer'),
    hudNetStatus: document.getElementById('hudNetStatus'),
    hudCoords: document.getElementById('hudCoords'),
    hudRoom: document.getElementById('hudRoom'),
    hudHp: document.getElementById('hudHp'),
    hudHpFill: document.getElementById('hudHpFill'),
    hudDashFill: document.getElementById('hudDashFill'),
    hudOnlineCount: document.getElementById('hudOnlineCount'),
    onlineRoster: document.getElementById('onlineRoster'),
    hudScore: document.getElementById('hudScore'),
    hudBest: document.getElementById('hudBest'),
    hudKillsTank: document.getElementById('hudKillsTank'),
    hudKillsPink: document.getElementById('hudKillsPink'),
    hudKillsTnt: document.getElementById('hudKillsTnt'),
    hudKillsSpider: document.getElementById('hudKillsSpider'),
    hudKillsAnt: document.getElementById('hudKillsAnt'),
    goKicker: document.getElementById('goKicker'),
    goScore: document.getElementById('goScore'),
    goRooms: document.getElementById('goRooms'),
    goKills: document.getElementById('goKills'),
    goBest: document.getElementById('goBest'),
    goBreakdown: document.getElementById('goBreakdown'),
    teamInviteBanner: document.getElementById('teamInviteBanner'),
    teamInviteText: document.getElementById('teamInviteText'),
    btnTeamAccept: document.getElementById('btnTeamAccept'),
    btnTeamDecline: document.getElementById('btnTeamDecline'),
    killfeed: document.getElementById('killfeed'),
    volumeSlider: document.getElementById('volumeSlider'),
    volumeVal: document.getElementById('volumeVal'),
    pauseVolumeSlider: document.getElementById('pauseVolumeSlider'),
    pauseVolumeVal: document.getElementById('pauseVolumeVal'),
    btnLamp: document.getElementById('btnLamp'),
    btnMute: document.getElementById('btnMute'),
    btnPause: document.getElementById('btnPause'),
    iconTank: document.getElementById('iconTank'),
    iconPink: document.getElementById('iconPink'),
    iconTnt: document.getElementById('iconTnt'),
    iconSpider: document.getElementById('iconSpider'),
    iconAnt: document.getElementById('iconAnt'),
  };

  if (el.versionBadge) el.versionBadge.textContent = VERSION;

  // Persistent Local Profile & Records
  const save = { bestScore: 0, callsign: '' };
  try {
    save.bestScore = parseInt(localStorage.getItem('nm_best_score') || '0', 10) || 0;
    save.callsign = localStorage.getItem('nm_callsign') || '';
  } catch (_) {}
  if (!save.callsign) {
    save.callsign = `Pilot-${Math.floor(10 + Math.random() * 89)}`;
  }
  el.inputCallsign.value = save.callsign;

  function persistSave() {
    try {
      localStorage.setItem('nm_best_score', String(save.bestScore));
      localStorage.setItem('nm_callsign', save.callsign);
    } catch (_) {}
  }

  // Core Subsystems
  const maze = new GiantFortressMaze(GLOBAL_SEED);
  const lighting = new Lighting.LightingEngine(VIEW_W, VIEW_H);
  const destruction = new Destruction.DestructionEngine(maze);
  const server = new Net.GlobalServer();

  // Main State
  const G = {
    mode: 'menu', // 'menu' | 'playing' | 'paused' | 'gameover'
    time: 0,
    hitstop: 0,
    shake: 0,
    hurtFlash: 0,
    score: 0,
    kills: { tank: 0, pinkTank: 0, tnt: 0, spider: 0, ant: 0, pvp: 0 },
    visitedRooms: new Set(),
    showTabMap: false,
    debugOpen: false,
    debugRevealAll: false,
    debugGodMode: false,

    camX: 0,
    camY: 0,
    mouseX: VIEW_W * 0.5 + 40,
    mouseY: VIEW_H * 0.5,
    mouseDown: false,
    keys: Object.create(null),

    player: null,
    enemies: [],
    props: [],
    bullets: [],
    pickups: [],
    floats: [],
    flashes: [],
    vis: null,

    // Multiplayer Global Server State
    netStatus: 'Offline',
    peers: new Map(), // peerId -> { id, name, x, y, tx, ty, hullAngle, turretAngle, hp, maxHp, alive, treadDist, lastSeen }
    allies: new Set(), // peerIds currently allied with local player!
    pendingInvite: null, // { fromId, fromName, expiresAt }
    nextEnemyId: 1,
    directorTimer: 0,
    netPosTimer: 0,
    netWorldTimer: 0,
    rosterDirty: true,
    killfeedItems: [],
  };

  function isWorldHost() {
    let minId = server.selfId;
    G.peers.forEach((_, pid) => {
      if (pid < minId) minId = pid;
    });
    return minId === server.selfId;
  }

  function getAllActivePlayerPositions() {
    const out = [];
    if (G.player && G.player.alive) out.push({ id: server.selfId, x: G.player.x, y: G.player.y });
    G.peers.forEach((peer) => {
      if (peer.alive) out.push({ id: peer.id, x: peer.x, y: peer.y });
    });
    return out;
  }

  function makePlayer(spawnXY) {
    const sp = spawnXY || maze.pickRandomSpawn([]);
    return {
      x: sp.x,
      y: sp.y,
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
      invuln: 1.0,
      alive: true,
    };
  }

  function angleLerp(cur, target, t) {
    const diff = ((target - cur + Math.PI * 3) % (Math.PI * 2)) - Math.PI;
    return cur + diff * Math.min(1, t);
  }

  function addFlash(x, y, r, intensity, channel = 'warm', life = 0.14) {
    G.flashes.push({ x, y, r, intensity, channel, life, maxLife: life });
  }

  function addFloat(x, y, text, color = '#fff2c4') {
    G.floats.push({ x, y, text, color, life: 0.85, maxLife: 0.85 });
  }

  function pushFeed(text, cls = '') {
    G.killfeedItems.push({ text, cls, expires: G.time + 5.2 });
    if (G.killfeedItems.length > 5) G.killfeedItems.shift();
    renderKillfeed();
  }

  function renderKillfeed() {
    const now = G.time;
    G.killfeedItems = G.killfeedItems.filter((it) => it.expires > now);
    el.killfeed.innerHTML = G.killfeedItems
      .map((it) => `<div class="kf-item ${it.cls}">${escHtml(it.text)}</div>`)
      .join('');
  }

  function escHtml(s) {
    return String(s || '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  }

  // =========================================================================
  // INTERACTIVE PROP FACTORY (Curated Sparse Props from Prebuilt Rooms!)
  // =========================================================================
  function createProp(kind, x, y, id = null) {
    const pid = id || `pr_${Math.round(x)}_${Math.round(y)}_${Math.random().toString(36).slice(2, 5)}`;
    if (kind === 'barrel') {
      return {
        id: pid, kind: 'barrel', x, y, vx: 0, vy: 0, r: 8.5, mass: 1.55,
        hp: 15, maxHp: 15, ignited: false, fuseTimer: 0.36, blastRadius: 68, hitFlash: 0, dead: false,
      };
    }
    if (kind === 'crate') {
      return {
        id: pid, kind: 'crate', x, y, vx: 0, vy: 0, r: 9.0, mass: 1.0,
        hp: 30, maxHp: 30, hitFlash: 0, dustDist: 0, dead: false,
      };
    }
    return {
      id: pid, kind: 'pot', x, y, vx: 0, vy: 0, r: 6.2, mass: 0.35,
      hp: 1, maxHp: 1, hitFlash: 0, dead: false,
    };
  }

  function populateCuratedProps() {
    G.props.length = 0;
    for (let i = 0; i < maze.initialProps.length; i++) {
      const ip = maze.initialProps[i];
      G.props.push(createProp(ip.kind, ip.x, ip.y, ip.id));
    }
  }

  // =========================================================================
  // 5-UNIT ENEMY FACTORY + STRONG A* STALK/LINGER/WANDER AI
  // =========================================================================
  function createEnemy(kind, x, y, id = null) {
    const eid = id || `e_${G.nextEnemyId++}`;
    const baseAI = {
      id: eid,
      x, y, vx: 0, vy: 0,
      hitFlash: 0,
      dead: false,
      // Strong pathfinding state machine: 'stalk' (retarget near player every 10s)
      // -> 'linger' (stay 5s once arrived) -> 'wander' (roam random points!)
      aiPhase: 'stalk',
      stalkTimer: 10.0,
      lingerTimer: 0,
      path: [],
      pathTargetX: x,
      pathTargetY: y,
      repathCd: Math.random() * 0.4,
      alertTimer: 0,
    };

    if (kind === 'tank') {
      return {
        ...baseAI,
        kind: 'tank', r: 10, hp: 30, maxHp: 30, speed: 54,
        hullAngle: Math.random() * Math.PI * 2,
        turretAngle: Math.random() * Math.PI * 2,
        treadDist: 0, treadStampDist: 0, recoil: 0,
        fireCd: 0.8 + Math.random() * 0.7, telegraph: 0, telegraphAngle: 0,
        score: 150,
      };
    }

    if (kind === 'pinkTank') {
      // Smaller agile rose-pink tank that strafes sideways while shooting 3-round bursts!
      return {
        ...baseAI,
        kind: 'pinkTank', r: 7.8, hp: 24, maxHp: 24, speed: 74,
        hullAngle: Math.random() * Math.PI * 2,
        turretAngle: Math.random() * Math.PI * 2,
        treadDist: 0, treadStampDist: 0, recoil: 0,
        strafeDir: Math.random() < 0.5 ? 1 : -1,
        strafeFlipTimer: 1.4 + Math.random() * 1.2,
        burstLeft: 0,
        burstGap: 0,
        burstCd: 1.1 + Math.random() * 0.6,
        score: 160,
      };
    }

    if (kind === 'tnt') {
      return {
        ...baseAI,
        kind: 'tnt', r: 9, hp: 20, maxHp: 20, speed: 82,
        walkDist: Math.random() * 10, sparkTimer: Math.random() * 0.4,
        armed: false, fuseTimer: 0.62, fuseMax: 0.62, blastRadius: 62,
        score: 120,
      };
    }

    if (kind === 'ant') {
      return {
        ...baseAI,
        kind: 'ant', r: 5.5, hp: 6, maxHp: 6, speed: 96,
        angle: Math.random() * Math.PI * 2,
        walkDist: Math.random() * 10,
        biteCd: 0,
        score: 25,
      };
    }

    // Stalker Spider
    return {
      ...baseAI,
      kind: 'spider', r: 8.5, hp: 16, maxHp: 16, speed: 108,
      angle: Math.random() * Math.PI * 2,
      walkDist: Math.random() * 10,
      lungeCd: 0.8 + Math.random() * 0.7, lungeTime: 0, lungeDirX: 1, lungeDirY: 0,
      biteCd: 0,
      score: 90,
    };
  }

  // Spawn a tight swarm of 5-8 Ants around (wx, wy)!
  function spawnAntSwarm(wx, wy, count = 6) {
    const created = [];
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const d = 6 + Math.random() * 12;
      const ax = wx + Math.cos(a) * d;
      const ay = wy + Math.sin(a) * d;
      if (!maze.isWorldWall(ax, ay)) {
        const ant = createEnemy('ant', ax, ay);
        maze.resolveCircleWalls(ant, ant.r);
        G.enemies.push(ant);
        created.push(ant);
      }
    }
    return created;
  }

  // Assign a strong A* path to a random open point around nearest player (or random point in maze)
  function assignEnemyPath(e, anchorX, anchorY, mode) {
    let target = null;
    if (mode === 'stalk') {
      target = maze.pickRandomOpenNear(anchorX, anchorY, 3, 8);
    } else {
      // Random point around current position or another room
      target = Math.random() < 0.65
        ? maze.pickRandomOpenNear(e.x, e.y, 6, 15)
        : maze.pickRandomOpenAnywhere();
    }
    if (!target) return;
    const path = maze.findPathWorld(e.x, e.y, target.x, target.y, 440);
    if (path && path.length > 0) {
      e.path = path;
      e.pathTargetX = target.x;
      e.pathTargetY = target.y;
    }
  }

  // =========================================================================
  // DYNAMIC PROXIMITY DESPAWN & RESPAWN DIRECTOR (Never Runs Dry Anywhere!)
  // =========================================================================
  function updateEnemyDirector(dt) {
    if (!isWorldHost()) return;
    G.directorTimer -= dt;
    if (G.directorTimer > 0) return;
    G.directorTimer = 1.25;

    const players = getAllActivePlayerPositions();
    if (!players.length) return;

    // 1) Despawn any enemy too far (> 470px) from ALL active players!
    const DESPAWN_DIST = 470;
    for (let i = G.enemies.length - 1; i >= 0; i--) {
      const e = G.enemies[i];
      if (e.dead) { G.enemies.splice(i, 1); continue; }
      let minD = 99999;
      for (let j = 0; j < players.length; j++) {
        const d = Math.hypot(e.x - players[j].x, e.y - players[j].y);
        if (d < minD) minD = d;
      }
      if (minD > DESPAWN_DIST) {
        G.enemies.splice(i, 1);
      }
    }

    // 2) Keep active enemies populated around EVERY player (spawning strictly outside LOS!)
    const MAX_GLOBAL_ENEMIES = Math.min(48, 16 + players.length * 10);
    const TARGET_NEAR_EACH = 10; // Weighted unit count (ants count 0.35 so swarms feel lively!)

    for (let pi = 0; pi < players.length; pi++) {
      if (G.enemies.length >= MAX_GLOBAL_ENEMIES) break;
      const pl = players[pi];

      let nearWeight = 0;
      for (let i = 0; i < G.enemies.length; i++) {
        const e = G.enemies[i];
        if (Math.hypot(e.x - pl.x, e.y - pl.y) < 430) {
          nearWeight += e.kind === 'ant' ? 0.32 : 1.0;
        }
      }

      if (nearWeight >= TARGET_NEAR_EACH) continue;

      // Try picking an open tile 200..400px away AND outside EVERY player's direct raycast LOS!
      for (let tries = 0; tries < 24; tries++) {
        const cand = maze.pickRandomOpenNear(pl.x, pl.y, 6, 11);
        if (!cand) continue;
        let blocked = false;
        for (let k = 0; k < players.length; k++) {
          const d = Math.hypot(cand.x - players[k].x, cand.y - players[k].y);
          if (d < 175 || Vision.hasLineOfSight(maze, players[k].x, players[k].y, cand.x, cand.y, 260)) {
            blocked = true;
            break;
          }
        }
        if (blocked) continue;

        // Bias enemy kind by room theme if inside a prebuilt room!
        const room = maze.getRoomAtTile(cand.tx, cand.ty);
        let pick;
        if (room && room.enemies && room.enemies.length && Math.random() < 0.72) {
          pick = room.enemies[Math.floor(Math.random() * room.enemies.length)];
        } else {
          const r = Math.random();
          pick = r < 0.22 ? 'tank' : r < 0.44 ? 'pinkTank' : r < 0.64 ? 'tnt' : r < 0.82 ? 'spider' : 'antSwarm';
        }

        if (pick === 'antSwarm') {
          const swarmSize = 5 + Math.floor(Math.random() * 4); // 5 to 8 ants!
          const swarm = spawnAntSwarm(cand.x, cand.y, swarmSize);
          for (const a of swarm) assignEnemyPath(a, pl.x, pl.y, 'stalk');
        } else {
          const e = createEnemy(pick, cand.x, cand.y);
          assignEnemyPath(e, pl.x, pl.y, 'stalk');
          G.enemies.push(e);
        }
        break;
      }
    }
  }

  // =========================================================================
  // GAME START, RANDOM SPAWN, RESET ALL & MULTIPLAYER HANDLERS
  // =========================================================================
  function spawnPlayerAtRandomRoom() {
    const avoid = [];
    G.peers.forEach((peer) => { if (peer.alive) avoid.push({ x: peer.x, y: peer.y }); });
    for (let i = 0; i < G.enemies.length; i++) avoid.push({ x: G.enemies[i].x, y: G.enemies[i].y });
    const sp = maze.pickRandomSpawn(avoid);
    G.player = makePlayer(sp);
    G.camX = G.player.x - VIEW_W * 0.5;
    G.camY = G.player.y - VIEW_H * 0.5;
    G.vis = Vision.computeVisibility(maze, G.player.x, G.player.y, 315);
    pushFeed(`Spawned in ${sp.roomName || 'FORTRESS'}`);
  }

  function joinGlobalGame() {
    const rawName = (el.inputCallsign.value || '').trim().slice(0, 14);
    save.callsign = rawName || save.callsign || `Pilot-${Math.floor(10 + Math.random() * 89)}`;
    el.inputCallsign.value = save.callsign;
    persistSave();

    maze.explored.clear();
    destruction.clear();
    G.bullets.length = 0;
    G.pickups.length = 0;
    G.floats.length = 0;
    G.flashes.length = 0;
    G.enemies.length = 0;
    G.visitedRooms.clear();
    G.score = 0;
    G.kills = { tank: 0, pinkTank: 0, tnt: 0, spider: 0, ant: 0, pvp: 0 };
    G.hitstop = 0;
    G.shake = 0;
    G.hurtFlash = 0;
    G.showTabMap = false;

    populateCuratedProps();
    spawnPlayerAtRandomRoom();

    // Connect to the 1 Global Shared Server!
    server.join();
    server.broadcast('hello', { name: save.callsign, x: G.player.x, y: G.player.y });

    // Seed initial enemies immediately outside LOS if solo/Host
    G.directorTimer = 0;
    for (let k = 0; k < 6; k++) {
      G.directorTimer = 0;
      updateEnemyDirector(0.1);
    }

    G.mode = 'playing';
    document.body.classList.remove('is-menu');
    el.titleOverlay.hidden = true;
    el.pauseModal.hidden = true;
    el.gameoverModal.hidden = true;
    G.rosterDirty = true;
    updateHudDom();
    renderOnlineRoster();
  }

  function respawnPlayer() {
    G.bullets.length = 0;
    G.hitstop = 0;
    G.shake = 0;
    G.hurtFlash = 0;
    G.score = 0;
    G.kills = { tank: 0, pinkTank: 0, tnt: 0, spider: 0, ant: 0, pvp: 0 };
    spawnPlayerAtRandomRoom();
    G.mode = 'playing';
    el.gameoverModal.hidden = true;
    G.directorTimer = 0;
    updateEnemyDirector(0.1);
    updateHudDom();
  }

  function showMenu() {
    server.leave();
    G.peers.clear();
    G.allies.clear();
    G.pendingInvite = null;
    el.teamInviteBanner.hidden = true;
    G.mode = 'menu';
    G.showTabMap = false;
    G.debugOpen = false;
    el.debugModal.hidden = true;
    document.body.classList.add('is-menu');
    el.titleOverlay.hidden = false;
    el.pauseModal.hidden = true;
    el.gameoverModal.hidden = true;
    el.titleBestScore.textContent = `Best Score ${save.bestScore}`;

    maze.explored.clear();
    destruction.clear();
    G.enemies.length = 0;
    G.bullets.length = 0;
    G.pickups.length = 0;
    populateCuratedProps();
    G.player = makePlayer(maze.spawnPos);
    G.camX = G.player.x - VIEW_W * 0.5;
    G.camY = G.player.y - VIEW_H * 0.5;
    G.vis = Vision.computeVisibility(maze, G.player.x, G.player.y, 315);
  }

  // Debug Console RESET ALL — clears save, fog, decals, props, enemies, kills, and respawns cleanly!
  function resetAll() {
    try {
      localStorage.removeItem('nm_best_score');
      localStorage.removeItem('nm_best_depth');
      localStorage.removeItem('nm_muted');
      localStorage.removeItem('nm_volume');
    } catch (_) {}
    save.bestScore = 0;
    SFX.setMuted(false);
    SFX.setVolume(0.85);
    syncAudioUi();

    G.debugRevealAll = false;
    G.debugGodMode = false;
    el.dbgRevealMap.textContent = 'Reveal Map: OFF';
    el.dbgGodMode.textContent = 'God Mode: OFF';

    // Reset full giant fortress visuals (wipes decals & explored fog!)
    maze.reset(GLOBAL_SEED);
    destruction.clear();
    G.enemies.length = 0;
    G.bullets.length = 0;
    G.pickups.length = 0;
    G.floats.length = 0;
    G.flashes.length = 0;
    G.visitedRooms.clear();
    G.allies.clear();
    G.pendingInvite = null;
    el.teamInviteBanner.hidden = true;
    G.score = 0;
    G.kills = { tank: 0, pinkTank: 0, tnt: 0, spider: 0, ant: 0, pvp: 0 };

    populateCuratedProps();
    spawnPlayerAtRandomRoom();
    for (let k = 0; k < 6; k++) {
      G.directorTimer = 0;
      updateEnemyDirector(0.1);
    }

    if (G.mode === 'gameover' || G.mode === 'paused') {
      G.mode = 'playing';
      el.pauseModal.hidden = true;
      el.gameoverModal.hidden = true;
    }

    G.rosterDirty = true;
    pushFeed('DEBUG: ALL DATA & WORLD RESET!', 'ally');
    addFloat(G.player.x, G.player.y - 16, 'RESET ALL!', '#38d8f0');
    SFX.uiDeploy();
    updateHudDom();
    renderOnlineRoster();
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

  function toggleDebugConsole() {
    if (G.mode === 'menu') return;
    G.debugOpen = !G.debugOpen;
    el.debugModal.hidden = !G.debugOpen;
    if (G.debugOpen && G.mode === 'paused') {
      G.mode = 'playing';
      el.pauseModal.hidden = true;
    }
    SFX.uiClick();
  }

  function triggerGameOver(killerLabel = 'Hull Breached') {
    const p = G.player;
    p.alive = false;
    G.mode = 'gameover';
    G.showTabMap = false;
    G.hitstop = 0.08;
    G.shake = 10;

    const light = lighting.sampleSpriteLight(p.x, p.y);
    const hullC = Sprites.getTankHullCanvas('emerald', 0, light, p.hullAngle, false);
    const turC = Sprites.getTankTurretCanvas('emerald', light, p.turretAngle, false, false);
    destruction.shatterSprite(hullC, p.x, p.y, 0, 0, 125, 7, (v) => SFX.debrisBounce(v));
    destruction.shatterSprite(turC, p.x, p.y, 0, 0, 145, 5);
    destruction.spawnPixelExplosion(p.x, p.y, 1.05);
    addFlash(p.x, p.y, 155, 1.65, 'warm', 0.34);
    SFX.playerDead();

    if (G.score > save.bestScore) {
      save.bestScore = G.score;
      persistSave();
    }

    const totalKills = G.kills.tank + G.kills.pinkTank + G.kills.tnt + G.kills.spider + G.kills.ant + G.kills.pvp;
    el.goKicker.textContent = killerLabel;
    el.goScore.textContent = `Score ${G.score}`;
    el.goRooms.textContent = String(G.visitedRooms.size);
    el.goKills.textContent = String(totalKills);
    el.goBest.textContent = String(save.bestScore);
    el.goBreakdown.textContent = `Tanks: ${G.kills.tank} · Pink: ${G.kills.pinkTank} · TNT: ${G.kills.tnt} · Spiders: ${G.kills.spider} · Ants: ${G.kills.ant}`;
    el.gameoverModal.hidden = false;
    updateHudDom();
  }

  // =========================================================================
  // COMBAT, EXPLOSIONS, PROPS & MULTIPLAYER PVP / TEAMING
  // =========================================================================
  function damagePlayer(amount, srcX, srcY, killerLabel = 'Hull Breached', killerPeerId = null) {
    const p = G.player;
    if (!p.alive || p.invuln > 0 || G.debugGodMode) return;
    p.hp = Math.max(0, p.hp - amount);
    p.invuln = 0.40;
    G.hurtFlash = 1.0;
    G.shake = Math.max(G.shake, Math.min(8, 3 + amount * 0.16));
    G.hitstop = 0.028;

    const a = Math.atan2(p.y - srcY, p.x - srcX);
    p.vx += Math.cos(a) * 110;
    p.vy += Math.sin(a) * 110;

    destruction.spawnBurst(p.x, p.y, 10, ['#ff6c64', '#ffdc78', '#aaf5ff'], 40, 110, 0.14, 0.35, 2);
    addFloat(p.x, p.y - 12, `-${amount}`, '#ff6870');
    SFX.playerHurt();

    if (p.hp <= 0) {
      if (killerPeerId) {
        server.broadcast('pvp-kill', { killerId: killerPeerId, victimName: save.callsign });
      }
      triggerGameOver(killerLabel);
    }
  }

  function applyBlastWave(bx, by, radius, enemyDmg, playerDmg, scale = 1.0, localOwner = true) {
    const p = G.player;
    const distP = Math.hypot(bx - p.x, by - p.y);
    const atten = Math.max(0.25, 1 - distP / 360);

    destruction.spawnPixelExplosion(bx, by, scale);
    addFlash(bx, by, Math.round(145 * scale), 1.65, 'warm', 0.32);
    SFX.tntExplode(atten);
    G.shake = Math.max(G.shake, Math.max(3.5, 10 * atten * scale));
    G.hitstop = Math.max(G.hitstop, 0.045);

    alertEnemiesBySound(bx, by, 240);

    if (p.alive && distP <= radius + p.r && Vision.hasLineOfSight(maze, bx, by, p.x, p.y, radius + 24)) {
      const dmg = Math.round(playerDmg * Math.max(0.45, 1 - (distP / (radius + p.r)) * 0.55));
      damagePlayer(dmg, bx, by, 'Blown Up by TNT');
    }

    if (localOwner && isWorldHost()) {
      for (let i = 0; i < G.enemies.length; i++) {
        const other = G.enemies[i];
        if (other.dead) continue;
        const d = Math.hypot(other.x - bx, other.y - by);
        if (d <= radius + other.r && Vision.hasLineOfSight(maze, bx, by, other.x, other.y, radius + 24)) {
          if (other.kind === 'tnt') {
            other.armed = true;
            other.fuseTimer = Math.min(other.fuseTimer, 0.11);
          } else {
            damageEnemy(other, enemyDmg, bx, by, true);
          }
        }
      }
    }

    for (let i = 0; i < G.props.length; i++) {
      const pr = G.props[i];
      if (pr.dead) continue;
      const d = Math.hypot(pr.x - bx, pr.y - by);
      if (d <= radius + pr.r && Vision.hasLineOfSight(maze, bx, by, pr.x, pr.y, radius + 24)) {
        const a = Math.atan2(pr.y - by, pr.x - bx);
        pr.vx += Math.cos(a) * 160;
        pr.vy += Math.sin(a) * 160;
        if (pr.kind === 'barrel') {
          pr.ignited = true;
          pr.fuseTimer = Math.min(pr.fuseTimer, 0.13);
        } else {
          damageProp(pr, enemyDmg, bx, by, true);
        }
      }
    }
  }

  function detonateTnt(e, triggeredByShot = false) {
    if (e.dead) return;
    e.dead = true;

    const light = lighting.sampleSpriteLight(e.x, e.y);
    const tntCanvas = Sprites.getTntWalkerCanvas(0, true, 1, light);
    destruction.shatterSprite(tntCanvas, e.x, e.y, e.vx, e.vy, 165, 8, (v) => SFX.debrisBounce(v));

    if (triggeredByShot) {
      G.kills.tnt++;
      G.score += e.score;
      addFloat(e.x, e.y - 14, `+${e.score} BOOM!`, '#ffca54');
      if (G.score > save.bestScore) { save.bestScore = G.score; persistSave(); }
    }

    if (isWorldHost()) {
      server.broadcast('blast', { x: e.x, y: e.y, r: e.blastRadius, scale: 1.05 });
    }
    applyBlastWave(e.x, e.y, e.blastRadius, 48, 34, 1.05, true);
  }

  function detonateBarrel(pr, byPlayer = true, broadcast = true) {
    if (pr.dead) return;
    pr.dead = true;

    const light = lighting.sampleSpriteLight(pr.x, pr.y);
    const bCanvas = Sprites.getTntBarrelCanvas(true, light);
    destruction.shatterSprite(bCanvas, pr.x, pr.y, pr.vx, pr.vy, 175, 8, (v) => SFX.debrisBounce(v));

    if (byPlayer) {
      G.score += 40;
      addFloat(pr.x, pr.y - 12, 'KABOOM!', '#ffbe48');
      if (G.score > save.bestScore) { save.bestScore = G.score; persistSave(); }
    }

    if (broadcast) {
      server.broadcast('prop-boom', { id: pr.id, x: pr.x, y: pr.y });
    }
    applyBlastWave(pr.x, pr.y, pr.blastRadius, 54, 32, 1.2, byPlayer);
  }

  function damageProp(pr, dmg, srcX, srcY, fromBlast = false, broadcast = true) {
    if (pr.dead) return;
    const p = G.player;
    const distP = Math.hypot(pr.x - p.x, pr.y - p.y);
    const atten = Math.max(0.2, 1 - distP / 320);

    pr.hp -= dmg;
    pr.hitFlash = 0.11;

    const a = Math.atan2(pr.y - srcY, pr.x - srcX);
    const kb = pr.kind === 'barrel' ? 42 : 72;
    pr.vx += Math.cos(a) * kb;
    pr.vy += Math.sin(a) * kb;

    if (pr.kind === 'barrel') {
      if (pr.hp <= 0 || fromBlast) {
        detonateBarrel(pr, true, broadcast);
      } else {
        pr.ignited = true;
        pr.fuseTimer = Math.min(pr.fuseTimer, 0.38);
        SFX.tntFuse(atten);
        destruction.spawnBurst(pr.x, pr.y - 8, 8, ['#fff8c4', '#ffaa38', '#ff482c'], 35, 110, 0.12, 0.32, 2);
      }
      return;
    }

    if (pr.kind === 'crate') {
      if (pr.hp > 0) {
        SFX.crateHit(atten);
        destruction.spawnBurst(pr.x, pr.y, 6, ['#e8ba74', '#a86a34', '#5c361c'], 35, 105, 0.12, 0.32, 2);
        return;
      }
      pr.dead = true;
      const light = lighting.sampleSpriteLight(pr.x, pr.y);
      const cCanvas = Sprites.getCrateCanvas(2, light);
      destruction.shatterSprite(cCanvas, pr.x, pr.y, pr.vx, pr.vy, 110, 6, (v) => SFX.debrisBounce(v));
      destruction.spawnBurst(pr.x, pr.y, 14, ['#f0c882', '#b87638', '#784824', '#8e9eba'], 40, 125, 0.16, 0.44, 2);
      SFX.crateBreak(atten);
      if (broadcast) server.broadcast('prop-break', { id: pr.id, x: pr.x, y: pr.y, kind: 'crate' });
      G.score += 25;
      addFloat(pr.x, pr.y - 10, '+25', '#f2be5c');
      if (G.score > save.bestScore) { save.bestScore = G.score; persistSave(); }

      const dropChance = p.hp < p.maxHp ? 0.32 : 0.10;
      if (Math.random() < dropChance) {
        G.pickups.push({ x: pr.x, y: pr.y, life: 24 });
      }
      return;
    }

    pr.dead = true;
    const light = lighting.sampleSpriteLight(pr.x, pr.y);
    const potC = Sprites.getPotCanvas(light);
    destruction.shatterSprite(potC, pr.x, pr.y, pr.vx, pr.vy, 95, 5, (v) => SFX.debrisBounce(v));
    destruction.spawnBurst(pr.x, pr.y, 8, ['#f2d6b6', '#38d8f0', '#f2be5c'], 30, 95, 0.14, 0.36, 1);
    SFX.potBreak(atten);
    if (broadcast) server.broadcast('prop-break', { id: pr.id, x: pr.x, y: pr.y, kind: 'pot' });
    G.score += 15;
    if (G.score > save.bestScore) { save.bestScore = G.score; persistSave(); }
  }

  function damageEnemy(e, dmg, srcX, srcY, fromBlast = false, awardPlayer = true) {
    if (e.dead) return;
    if (!isWorldHost()) {
      // Non-host sends hit to World Host & plays snappy local feedback!
      if (awardPlayer) {
        server.broadcast('enemy-hit', { id: e.id, dmg, srcX, srcY });
      }
      e.hitFlash = 0.12;
      SFX.hit(e.kind === 'tank' || e.kind === 'pinkTank');
      destruction.spawnBurst(e.x, e.y, 5, ['#fff6cc', '#ff9848', '#d43a44'], 35, 100, 0.12, 0.28, 2);
      return;
    }

    e.hp -= dmg;
    e.hitFlash = 0.12;
    e.alertTimer = 7.0;

    const a = Math.atan2(e.y - srcY, e.x - srcX);
    const kb = e.kind === 'tank' ? 26 : e.kind === 'pinkTank' ? 42 : 70;
    e.vx += Math.cos(a) * kb;
    e.vy += Math.sin(a) * kb;

    const distToMe = G.player ? Math.hypot(e.x - G.player.x, e.y - G.player.y) : 999;
    const nearMe = distToMe < 300;

    if (e.hp > 0) {
      if (awardPlayer || nearMe) SFX.hit(e.kind === 'tank' || e.kind === 'pinkTank');
      destruction.spawnBurst(
        e.x, e.y, 5,
        e.kind === 'pinkTank' ? ['#ffe2f4', '#ff74c4', '#b42c78'] :
        e.kind === 'tank' ? ['#fff6cc', '#ff9848', '#d43a44'] :
        e.kind === 'ant' ? ['#ffb478', '#d84a32', '#641c18'] :
        ['#d28cff', '#ff5268', '#543678'],
        35, 100, 0.12, 0.28, 2
      );
      return;
    }

    if (e.kind === 'tnt') {
      detonateTnt(e, awardPlayer);
      return;
    }

    e.dead = true;
    const light = lighting.sampleSpriteLight(e.x, e.y);

    if (e.kind === 'tank') {
      if (awardPlayer) { G.kills.tank++; G.score += e.score; }
      const hullC = Sprites.getTankHullCanvas('crimson', 0, light, e.hullAngle, true);
      const turC = Sprites.getTankTurretCanvas('crimson', light, e.turretAngle, true, false);
      destruction.shatterSprite(hullC, e.x, e.y, e.vx, e.vy, 125, 7, nearMe ? (v) => SFX.debrisBounce(v) : null);
      destruction.shatterSprite(turC, e.x, e.y, e.vx, e.vy, 140, 5);
      destruction.spawnPixelExplosion(e.x, e.y, 0.72);
      addFlash(e.x, e.y, 115, 1.3, 'warm', 0.24);
      if (awardPlayer) {
        G.shake = Math.max(G.shake, 5.2);
        G.hitstop = Math.max(G.hitstop, 0.036);
        addFloat(e.x, e.y - 12, `+${e.score}`, '#f2be5c');
      } else if (nearMe) {
        G.shake = Math.max(G.shake, 2.2);
      }
      if (awardPlayer || nearMe) SFX.kill('tank');
      if (G.player.hp < G.player.maxHp && Math.random() < 0.35) {
        G.pickups.push({ x: e.x, y: e.y, life: 22 });
      }
    } else if (e.kind === 'pinkTank') {
      if (awardPlayer) { G.kills.pinkTank++; G.score += e.score; }
      const hullC = Sprites.getPinkTankHullCanvas(0, light, e.hullAngle);
      const turC = Sprites.getPinkTankTurretCanvas(light, e.turretAngle, true);
      destruction.shatterSprite(hullC, e.x, e.y, e.vx, e.vy, 130, 6, nearMe ? (v) => SFX.debrisBounce(v) : null);
      destruction.shatterSprite(turC, e.x, e.y, e.vx, e.vy, 145, 4);
      destruction.spawnPixelExplosion(e.x, e.y, 0.62);
      addFlash(e.x, e.y, 96, 1.2, 'cool', 0.22);
      if (awardPlayer) {
        G.shake = Math.max(G.shake, 4.2);
        addFloat(e.x, e.y - 12, `+${e.score}`, '#ff94d4');
      } else if (nearMe) {
        G.shake = Math.max(G.shake, 1.8);
      }
      if (awardPlayer || nearMe) SFX.kill('tank');
      if (G.player.hp < G.player.maxHp && Math.random() < 0.3) {
        G.pickups.push({ x: e.x, y: e.y, life: 22 });
      }
    } else if (e.kind === 'ant') {
      if (awardPlayer) { G.kills.ant++; G.score += e.score; }
      const antC = Sprites.getAntCanvas(0, light, e.angle);
      destruction.shatterSprite(antC, e.x, e.y, e.vx, e.vy, 85, 4);
      destruction.stampIchor(e.x, e.y, 5, 'rgba(138, 42, 32, 0.42)');
      destruction.spawnBurst(e.x, e.y, 7, ['#ff9864', '#c83a28', '#521414'], 30, 95, 0.12, 0.30, 1);
      if (awardPlayer || nearMe) SFX.kill('spider');
      if (awardPlayer) addFloat(e.x, e.y - 8, `+${e.score}`, '#ffaa78');
    } else {
      if (awardPlayer) { G.kills.spider++; G.score += e.score; }
      const spC = Sprites.getSpiderCanvas(0, false, light, e.angle);
      destruction.shatterSprite(spC, e.x, e.y, e.vx, e.vy, 95, 6, nearMe ? (v) => SFX.debrisBounce(v) : null);
      destruction.stampIchor(e.x, e.y, 10);
      destruction.spawnBurst(e.x, e.y, 12, ['#b87cff', '#ff4862', '#4c346e'], 35, 115, 0.16, 0.42, 2);
      if (awardPlayer) {
        G.shake = Math.max(G.shake, 2.2);
        addFloat(e.x, e.y - 10, `+${e.score}${fromBlast ? '!' : ''}`, '#d6a4ff');
      }
      if (awardPlayer || nearMe) SFX.kill('spider');
    }

    if (awardPlayer && G.score > save.bestScore) {
      save.bestScore = G.score;
      persistSave();
    }
  }

  function alertEnemiesBySound(wx, wy, radius) {
    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      if (e.dead) continue;
      if (Math.hypot(e.x - wx, e.y - wy) <= radius) {
        e.alertTimer = Math.max(e.alertTimer, 6.0);
        e.aiPhase = 'stalk';
        e.stalkTimer = Math.min(e.stalkTimer, 2.0);
      }
    }
  }

  // =========================================================================
  // PLAYER ACTIONS & UPDATE
  // =========================================================================
  function firePlayerCannon() {
    const p = G.player;
    if (!p.alive || p.fireCd > 0) return;

    p.fireCd = 0.35;
    p.recoil = 3.8;

    const dirX = Math.cos(p.turretAngle);
    const dirY = Math.sin(p.turretAngle);
    const muzzleX = p.x + dirX * 15;
    const muzzleY = p.y + dirY * 15;

    p.vx -= dirX * 24;
    p.vy -= dirY * 24;

    G.bullets.push({
      ownerId: server.selfId,
      kind: 'player',
      fromEnemy: false,
      x: muzzleX,
      y: muzzleY,
      vx: dirX * 270,
      vy: dirY * 270,
      angle: p.turretAngle,
      dmg: 10,
      r: 3,
      life: 1.5,
    });

    server.broadcast('shoot', {
      x: Math.round(muzzleX),
      y: Math.round(muzzleY),
      a: Number(p.turretAngle.toFixed(3)),
    });

    destruction.spawnBurst(muzzleX, muzzleY, 6, ['#e8feff', '#58e2ff', '#ffdc78'], 35, 105, 0.08, 0.22, 2);
    destruction.spawnCasing(p.x, p.y, p.turretAngle);
    addFlash(muzzleX, muzzleY, 64, 0.92, 'cool', 0.10);
    G.shake = Math.max(G.shake, 1.8);
    SFX.playerShot();

    alertEnemiesBySound(p.x, p.y, 165);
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

    let ix = 0;
    let iy = 0;
    if (G.keys.KeyW || G.keys.ArrowUp) iy -= 1;
    if (G.keys.KeyS || G.keys.ArrowDown) iy += 1;
    if (G.keys.KeyA || G.keys.ArrowLeft) ix -= 1;
    if (G.keys.KeyD || G.keys.ArrowRight) ix += 1;

    const moveSpeed = 106;
    if (p.dashTime > 0) {
      p.dashTime = Math.max(0, p.dashTime - dt);
      p.vx = p.dashDirX * 270;
      p.vy = p.dashDirY * 270;
      if (Math.random() < 0.75) {
        destruction.spawnBurst(p.x, p.y, 1, ['#38d8f0', '#aaf5ff'], 10, 32, 0.12, 0.24, 2);
      }
    } else if (ix !== 0 || iy !== 0) {
      const len = Math.hypot(ix, iy);
      ix /= len;
      iy /= len;
      const accel = Math.min(1, dt * 13);
      p.vx += (ix * moveSpeed - p.vx) * accel;
      p.vy += (iy * moveSpeed - p.vy) * accel;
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

    const mouseWorldX = G.camX + G.mouseX;
    const mouseWorldY = G.camY + G.mouseY;
    p.turretAngle = Math.atan2(mouseWorldY - p.y, mouseWorldX - p.x);

    if (G.mouseDown) {
      firePlayerCannon();
    }

    // Track discovered prebuilt rooms
    const room = maze.getRoomAtTile(Math.floor(p.x / TILE), Math.floor(p.y / TILE));
    if (room) G.visitedRooms.add(room.id);
  }

  // =========================================================================
  // INTERACTIVE PROPS PHYSICS
  // =========================================================================
  function updateProps(dt) {
    const p = G.player;
    const pSpd = Math.hypot(p.vx, p.vy);

    for (let i = G.props.length - 1; i >= 0; i--) {
      const pr = G.props[i];
      if (pr.dead) { G.props.splice(i, 1); continue; }

      pr.hitFlash = Math.max(0, pr.hitFlash - dt);

      if (pr.kind === 'barrel' && pr.ignited) {
        pr.fuseTimer -= dt;
        if (Math.random() < 0.6) {
          destruction.spawnBurst(pr.x, pr.y - 9, 1, ['#fffbe0', '#ffba38', '#ff482c'], 15, 48, 0.08, 0.22, 1);
        }
        if (pr.fuseTimer <= 0) {
          detonateBarrel(pr, true, true);
          continue;
        }
      }

      const oldX = pr.x;
      const oldY = pr.y;
      pr.x += pr.vx * dt;
      pr.y += pr.vy * dt;
      if (maze.resolveCircleWalls(pr, pr.r)) {
        pr.vx *= 0.45;
        pr.vy *= 0.45;
      }

      const damp = Math.pow(pr.kind === 'barrel' ? 0.002 : 0.004, dt);
      pr.vx *= damp;
      pr.vy *= damp;

      const moved = Math.hypot(pr.x - oldX, pr.y - oldY);
      if (moved > 0.25 && pr.kind === 'crate') {
        pr.dustDist = (pr.dustDist || 0) + moved;
        if (pr.dustDist >= 10) {
          pr.dustDist = 0;
          destruction.spawnBurst(pr.x, pr.y + 5, 2, ['#725848', '#4c3a44'], 8, 26, 0.14, 0.28, 1);
        }
      }

      const prSpd = Math.hypot(pr.vx, pr.vy);
      if (pr.kind === 'crate' && prSpd > 115) {
        for (let j = 0; j < G.enemies.length; j++) {
          const e = G.enemies[j];
          if (e.dead) continue;
          if (Math.hypot(e.x - pr.x, e.y - pr.y) < e.r + pr.r) {
            damageEnemy(e, 12, pr.x, pr.y, false);
            pr.vx *= 0.35;
            pr.vy *= 0.35;
            break;
          }
        }
      }
    }

    // Player Tank pushing Crates & Barrels (and smashing Ceramic Urns!)
    if (p.alive) {
      for (let i = 0; i < G.props.length; i++) {
        const pr = G.props[i];
        if (pr.dead) continue;
        const dx = pr.x - p.x;
        const dy = pr.y - p.y;
        const minD = p.r + pr.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minD * minD || d2 < 0.0001) continue;

        if (pr.kind === 'pot') {
          damageProp(pr, 10, p.x, p.y, false);
          continue;
        }

        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const overlap = minD - d;

        const propShare = pr.kind === 'barrel' ? 0.68 : 0.80;
        pr.x += nx * overlap * propShare;
        pr.y += ny * overlap * propShare;
        p.x -= nx * overlap * (1 - propShare);
        p.y -= ny * overlap * (1 - propShare);

        const dashMul = p.dashTime > 0 ? 1.85 : 1.0;
        const pushSpd = Math.max(58, pSpd * 1.15) * dashMul / pr.mass;
        pr.vx = nx * pushSpd + p.vx * 0.35;
        pr.vy = ny * pushSpd + p.vy * 0.35;

        if (pSpd > 24) SFX.propSlide(pr.kind === 'barrel');

        const blocked = maze.resolveCircleWalls(pr, pr.r);
        if (blocked) {
          const dx2 = p.x - pr.x;
          const dy2 = p.y - pr.y;
          const dNow = Math.hypot(dx2, dy2) || 1;
          if (dNow < minD) {
            p.x = pr.x + (dx2 / dNow) * minD;
            p.y = pr.y + (dy2 / dNow) * minD;
            maze.resolveCircleWalls(p, p.r);
          }
        }
      }
    }

    // Prop-vs-Prop chain pushing
    for (let i = 0; i < G.props.length; i++) {
      const a = G.props[i];
      if (a.dead) continue;
      for (let j = i + 1; j < G.props.length; j++) {
        const b = G.props[j];
        if (b.dead) continue;
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const minD = a.r + b.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minD * minD || d2 < 0.0001) continue;

        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const pen = (minD - d) * 0.5;
        a.x -= nx * pen;
        a.y -= ny * pen;
        b.x += nx * pen;
        b.y += ny * pen;

        const vn = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (vn > 0) {
          const imp = vn * 0.65;
          a.vx -= nx * imp * 0.45;
          a.vy -= ny * imp * 0.45;
          b.vx += nx * imp * 0.85;
          b.vy += ny * imp * 0.85;
        }
        maze.resolveCircleWalls(a, a.r);
        maze.resolveCircleWalls(b, b.r);
      }
    }

    // Enemy-vs-Prop collision
    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      if (e.dead) continue;
      for (let j = 0; j < G.props.length; j++) {
        const pr = G.props[j];
        if (pr.dead) continue;
        const dx = pr.x - e.x;
        const dy = pr.y - e.y;
        const minD = e.r + pr.r;
        const d2 = dx * dx + dy * dy;
        if (d2 >= minD * minD || d2 < 0.0001) continue;

        if (pr.kind === 'pot' && (e.kind === 'tank' || e.kind === 'pinkTank')) {
          damageProp(pr, 10, e.x, e.y, false);
          continue;
        }
        const d = Math.sqrt(d2);
        const nx = dx / d;
        const ny = dy / d;
        const overlap = minD - d;
        const share = e.kind === 'tank' ? 0.65 : 0.22;
        pr.x += nx * overlap * share;
        pr.y += ny * overlap * share;
        e.x -= nx * overlap * (1 - share);
        e.y -= ny * overlap * (1 - share);
        maze.resolveCircleWalls(pr, pr.r);
        maze.resolveCircleWalls(e, e.r);
      }
    }
  }

  // =========================================================================
  // 5-UNIT AI UPDATE WITH STRONG A* PATHFINDING (Stalk 10s -> Linger 5s -> Wander!)
  // =========================================================================
  function steerToward(e, tx, ty, speed, dt) {
    const dx = tx - e.x;
    const dy = ty - e.y;
    const d = Math.hypot(dx, dy);
    if (d < 2) return Math.atan2(e.vy, e.vx);
    const accel = Math.min(1, dt * 11);
    e.vx += ((dx / d) * speed - e.vx) * accel;
    e.vy += ((dy / d) * speed - e.vy) * accel;
    return Math.atan2(dy, dx);
  }

  function followStrongPath(e, nearestPl, speed, dt) {
    // 1) 'stalk' phase: Strong A* pathfinding to a random point around the player (changes every 10s!)
    if (e.aiPhase === 'stalk') {
      e.stalkTimer -= dt;
      if (e.stalkTimer <= 0 || (!e.path || e.path.length === 0)) {
        if (e.path && e.path.length === 0 && Math.hypot(e.x - e.pathTargetX, e.y - e.pathTargetY) < 22 && e.stalkTimer > 0 && e.stalkTimer < 9.5) {
          // Arrived at the stalk point -> stay there for 5 seconds!
          e.aiPhase = 'linger';
          e.lingerTimer = 5.0;
          return null;
        }
        e.stalkTimer = 10.0;
        assignEnemyPath(e, nearestPl.x, nearestPl.y, 'stalk');
      }
    }
    // 2) 'linger' phase: Hold / prowl around arrived stalk point for 5 seconds, then switch to 'wander'!
    else if (e.aiPhase === 'linger') {
      e.lingerTimer -= dt;
      e.vx *= Math.pow(0.015, dt);
      e.vy *= Math.pow(0.015, dt);
      if (e.lingerTimer <= 0) {
        e.aiPhase = 'wander';
        assignEnemyPath(e, e.x, e.y, 'wander');
      }
      return null;
    }
    // 3) 'wander' phase: Move randomly from random point to random point using strong A*!
    else {
      if (!e.path || e.path.length === 0) {
        e.repathCd -= dt;
        e.vx *= Math.pow(0.02, dt);
        e.vy *= Math.pow(0.02, dt);
        if (e.repathCd <= 0) {
          e.repathCd = 0.7 + Math.random() * 1.1;
          assignEnemyPath(e, e.x, e.y, 'wander');
        }
        return null;
      }
    }

    if (e.path && e.path.length > 0) {
      const wp = e.path[0];
      if (Math.hypot(wp.x - e.x, wp.y - e.y) < 12) {
        e.path.shift();
        if (e.path.length === 0 && e.aiPhase === 'stalk') {
          e.aiPhase = 'linger';
          e.lingerTimer = 5.0;
          return null;
        }
      }
      if (e.path.length > 0) {
        return steerToward(e, e.path[0].x, e.path[0].y, speed, dt);
      }
    }
    return null;
  }

  function updateEnemies(dt) {
    if (!isWorldHost()) {
      // Guest smoothly interpolates host-synced enemies
      for (let i = 0; i < G.enemies.length; i++) {
        const e = G.enemies[i];
        e.hitFlash = Math.max(0, e.hitFlash - dt);
        if (e.tx !== undefined) {
          const oldX = e.x;
          const oldY = e.y;
          e.x += (e.tx - e.x) * Math.min(1, dt * 14);
          e.y += (e.ty - e.y) * Math.min(1, dt * 14);
          const mv = Math.hypot(e.x - oldX, e.y - oldY);
          if (e.walkDist !== undefined) e.walkDist += mv;
          if (e.treadDist !== undefined) e.treadDist += mv;
        }
        if (e.sparkTimer !== undefined) e.sparkTimer += dt * (e.armed ? 18 : 8);
      }
      return;
    }

    const players = getAllActivePlayerPositions();
    if (!players.length) return;

    // Faction target selector:
    // - Tanks (tank, pinkTank) fight Players AND Bugs (spider, ant)
    // - Bugs (spider, ant) fight Players AND Tanks (tank, pinkTank)
    // - TNT Runners (tnt) hunt Players ONLY!
    function pickCombatTarget(e, nearestPl, distPl, seesPl) {
      let best = seesPl ? nearestPl : null;
      let bestDist = seesPl ? distPl : 246;
      const wantBugs = isTankUnit(e.kind);
      const wantTanks = isBugUnit(e.kind);
      if (!wantBugs && !wantTanks) {
        return { target: best, dist: bestDist, sees: !!best };
      }
      for (let j = 0; j < G.enemies.length; j++) {
        const other = G.enemies[j];
        if (other === e || other.dead) continue;
        if (wantBugs && !isBugUnit(other.kind)) continue;
        if (wantTanks && !isTankUnit(other.kind)) continue;
        const d = Math.hypot(other.x - e.x, other.y - e.y);
        if (d < bestDist && Vision.hasLineOfSight(maze, e.x, e.y, other.x, other.y, 245)) {
          bestDist = d;
          best = other;
        }
      }
      return { target: best, dist: bestDist, sees: !!best };
    }

    for (let i = G.enemies.length - 1; i >= 0; i--) {
      const e = G.enemies[i];
      if (e.dead) { G.enemies.splice(i, 1); continue; }

      e.hitFlash = Math.max(0, e.hitFlash - dt);
      e.alertTimer = Math.max(0, e.alertTimer - dt);

      // Find closest active player (works seamlessly in solo AND multiplayer!)
      let targetPl = players[0];
      let distP = Math.hypot(targetPl.x - e.x, targetPl.y - e.y);
      for (let k = 1; k < players.length; k++) {
        const d = Math.hypot(players[k].x - e.x, players[k].y - e.y);
        if (d < distP) { distP = d; targetPl = players[k]; }
      }

      const seesPlayer = distP < 245 && Vision.hasLineOfSight(maze, e.x, e.y, targetPl.x, targetPl.y, 245);
      const { target: combatTgt, dist: combatDist, sees: seesTarget } = pickCombatTarget(e, targetPl, distP, seesPlayer);
      if (seesTarget) {
        e.alertTimer = 6.5;
      }

      const oldX = e.x;
      const oldY = e.y;

      // ---------------------------------------------------------------------
      // UNIT 1: CRIMSON ENEMY TANK (Attacks Players & Bugs!)
      // ---------------------------------------------------------------------
      if (e.kind === 'tank') {
        e.fireCd = Math.max(0, e.fireCd - dt);
        e.recoil = Math.max(0, e.recoil - dt * 16);

        if (e.telegraph > 0) {
          e.telegraph -= dt;
          e.vx *= Math.pow(0.01, dt);
          e.vy *= Math.pow(0.01, dt);
          if (seesTarget) e.telegraphAngle = angleLerp(e.telegraphAngle, Math.atan2(combatTgt.y - e.y, combatTgt.x - e.x), dt * 4.5);
          e.turretAngle = e.telegraphAngle;

          if (e.telegraph <= 0) {
            const dirX = Math.cos(e.turretAngle);
            const dirY = Math.sin(e.turretAngle);
            const mx = e.x + dirX * 15;
            const my = e.y + dirY * 15;
            e.recoil = 3.5;
            e.fireCd = 1.65 + Math.random() * 0.35;
            G.bullets.push({
              kind: 'enemy', fromEnemy: true,
              x: mx, y: my, vx: dirX * 185, vy: dirY * 185, angle: e.turretAngle, dmg: 18, r: 3.2, life: 2.0,
            });
            server.broadcast('enemy-shoot', { x: Math.round(mx), y: Math.round(my), a: Number(e.turretAngle.toFixed(3)), k: 'enemy' });
            destruction.spawnBurst(mx, my, 6, ['#fff2c4', '#ff7c44', '#e0343e'], 30, 95, 0.1, 0.25, 2);
            addFlash(mx, my, 58, 0.9, 'warm', 0.12);
            if (distP < 340) SFX.enemyTankShot(Math.max(0.15, 1 - distP / 340));
          }
        } else if (seesTarget) {
          const aimA = Math.atan2(combatTgt.y - e.y, combatTgt.x - e.x);
          e.turretAngle = angleLerp(e.turretAngle, aimA, dt * 6.5);
          if (combatDist > 125) {
            const ma = steerToward(e, combatTgt.x, combatTgt.y, e.speed, dt);
            e.hullAngle = angleLerp(e.hullAngle, ma, dt * 7);
          } else if (combatDist < 64) {
            const ba = steerToward(e, e.x - Math.cos(aimA) * 40, e.y - Math.sin(aimA) * 40, e.speed * 0.72, dt);
            e.hullAngle = angleLerp(e.hullAngle, ba, dt * 7);
          } else {
            e.vx *= Math.pow(0.02, dt);
            e.vy *= Math.pow(0.02, dt);
          }
          if (e.fireCd <= 0 && combatDist < 225) {
            e.telegraph = 0.48;
            e.telegraphAngle = aimA;
          }
        } else {
          const ma = followStrongPath(e, targetPl, e.speed * 0.88, dt);
          if (ma !== null) {
            e.hullAngle = angleLerp(e.hullAngle, ma, dt * 7);
            e.turretAngle = angleLerp(e.turretAngle, ma, dt * 5);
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
      // UNIT 2: SMALL PINK STRAFING 3-BURST TANK (Attacks Players & Bugs!)
      // ---------------------------------------------------------------------
      else if (e.kind === 'pinkTank') {
        e.burstCd = Math.max(0, e.burstCd - dt);
        e.burstGap = Math.max(0, e.burstGap - dt);
        e.recoil = Math.max(0, e.recoil - dt * 22);
        e.strafeFlipTimer -= dt;

        if (seesTarget) {
          const aimA = Math.atan2(combatTgt.y - e.y, combatTgt.x - e.x);
          e.turretAngle = angleLerp(e.turretAngle, aimA, dt * 11);

          // Sideways strafing perpendicular to target (+ gentle range keeping at ~95px!)
          if (e.strafeFlipTimer <= 0) {
            e.strafeDir = -e.strafeDir;
            e.strafeFlipTimer = 1.2 + Math.random() * 1.1;
          }
          const perpA = aimA + e.strafeDir * Math.PI * 0.5;
          const radialBias = combatDist > 120 ? 0.45 : combatDist < 65 ? -0.45 : 0;
          const sx = Math.cos(perpA) + Math.cos(aimA) * radialBias;
          const sy = Math.sin(perpA) + Math.sin(aimA) * radialBias;
          const slen = Math.hypot(sx, sy) || 1;
          const accel = Math.min(1, dt * 12);
          e.vx += ((sx / slen) * e.speed - e.vx) * accel;
          e.vy += ((sy / slen) * e.speed - e.vy) * accel;
          e.hullAngle = angleLerp(e.hullAngle, Math.atan2(e.vy, e.vx), dt * 10);

          // Trigger a rapid 3-round plasma burst!
          if (e.burstLeft === 0 && e.burstCd <= 0 && combatDist < 225) {
            e.burstLeft = 3;
            e.burstGap = 0;
          }
          if (e.burstLeft > 0 && e.burstGap <= 0) {
            e.burstLeft--;
            e.burstGap = 0.11;
            if (e.burstLeft === 0) e.burstCd = 1.45 + Math.random() * 0.4;

            const spread = (Math.random() - 0.5) * 0.08;
            const shotA = e.turretAngle + spread;
            const dirX = Math.cos(shotA);
            const dirY = Math.sin(shotA);
            const mx = e.x + dirX * 12;
            const my = e.y + dirY * 12;
            e.recoil = 2.6;

            G.bullets.push({
              kind: 'pink', fromEnemy: true,
              x: mx, y: my, vx: dirX * 215, vy: dirY * 215, angle: shotA, dmg: 9, r: 2.6, life: 1.7,
            });
            server.broadcast('enemy-shoot', { x: Math.round(mx), y: Math.round(my), a: Number(shotA.toFixed(3)), k: 'pink' });
            destruction.spawnBurst(mx, my, 4, ['#ffe8f6', '#ff78cc', '#e23a98'], 25, 85, 0.08, 0.2, 1);
            addFlash(mx, my, 42, 0.65, 'cool', 0.09);
            if (distP < 340) SFX.enemyTankShot(Math.max(0.14, 0.8 * (1 - distP / 340)));
          }
        } else {
          e.burstLeft = 0;
          const ma = followStrongPath(e, targetPl, e.speed * 0.92, dt);
          if (ma !== null) {
            e.hullAngle = angleLerp(e.hullAngle, ma, dt * 9);
            e.turretAngle = angleLerp(e.turretAngle, ma, dt * 7);
          }
        }

        e.x += e.vx * dt;
        e.y += e.vy * dt;
        if (maze.resolveCircleWalls(e, e.r) && seesTarget) {
          e.strafeDir = -e.strafeDir;
          e.strafeFlipTimer = 1.0 + Math.random() * 0.8;
        }
        e.treadDist += Math.hypot(e.x - oldX, e.y - oldY);
      }

      // ---------------------------------------------------------------------
      // UNIT 3: TNT RUNNER (Dynamite Block on 4 Legs — Attacks Players ONLY!)
      // ---------------------------------------------------------------------
      else if (e.kind === 'tnt') {
        e.sparkTimer += dt * (e.armed ? 18 : 8);
        if (Math.random() < (e.armed ? 0.55 : 0.16) && seesPlayer) {
          destruction.spawnBurst(e.x + 5, e.y - 12, 1, ['#fffbe0', '#ffba42', '#ff5228'], 12, 42, 0.08, 0.22, 1);
        }

        if (e.armed) {
          e.vx *= Math.pow(0.002, dt);
          e.vy *= Math.pow(0.002, dt);
          e.fuseTimer -= dt;
          if (e.fuseTimer <= 0) { detonateTnt(e, false); continue; }
        } else if (seesPlayer && distP < 38) {
          e.armed = true;
          e.fuseTimer = e.fuseMax;
          SFX.tntFuse(Math.max(0.25, 1 - distP / 260));
          addFloat(e.x, e.y - 16, 'HSSS!!', '#ffd454');
        } else if (seesPlayer) {
          steerToward(e, targetPl.x, targetPl.y, e.speed, dt);
        } else {
          followStrongPath(e, targetPl, e.speed * 0.86, dt);
        }

        e.x += e.vx * dt;
        e.y += e.vy * dt;
        maze.resolveCircleWalls(e, e.r);
        e.walkDist += Math.hypot(e.x - oldX, e.y - oldY);
      }

      // ---------------------------------------------------------------------
      // UNIT 4: SWARM ANTS (5-8+ Pack Swarmers — Attack Players & Tanks!)
      // ---------------------------------------------------------------------
      else if (e.kind === 'ant') {
        e.biteCd = Math.max(0, e.biteCd - dt);
        if (seesTarget) {
          const ma = steerToward(e, combatTgt.x, combatTgt.y, e.speed, dt);
          e.angle = angleLerp(e.angle, ma, dt * 15);
        } else {
          const ma = followStrongPath(e, targetPl, e.speed * 0.9, dt);
          if (ma !== null) e.angle = angleLerp(e.angle, ma, dt * 13);
        }
        e.x += e.vx * dt;
        e.y += e.vy * dt;
        maze.resolveCircleWalls(e, e.r);
        e.walkDist += Math.hypot(e.x - oldX, e.y - oldY);

        if (e.biteCd <= 0) {
          if (G.player.alive && Math.hypot(G.player.x - e.x, G.player.y - e.y) < e.r + G.player.r + 1) {
            damagePlayer(6, e.x, e.y, 'Overrun by Ant Swarm');
            e.biteCd = 0.55;
            const ba = Math.atan2(e.y - G.player.y, e.x - G.player.x);
            e.vx = Math.cos(ba) * 85;
            e.vy = Math.sin(ba) * 85;
          } else {
            // Swarm Ants bite enemy Crimson & Pink Tanks!
            for (let j = 0; j < G.enemies.length; j++) {
              const other = G.enemies[j];
              if (other.dead || !isTankUnit(other.kind)) continue;
              if (Math.hypot(other.x - e.x, other.y - e.y) < e.r + other.r + 2) {
                damageEnemy(other, 6, e.x, e.y, false, false);
                e.biteCd = 0.55;
                const ba = Math.atan2(e.y - other.y, e.x - other.x);
                e.vx = Math.cos(ba) * 85;
                e.vy = Math.sin(ba) * 85;
                break;
              }
            }
          }
        }
      }

      // ---------------------------------------------------------------------
      // UNIT 5: STALKER SPIDER (8-Legged Arachnid — Attacks Players & Tanks!)
      // ---------------------------------------------------------------------
      else {
        e.lungeCd = Math.max(0, e.lungeCd - dt);
        e.biteCd = Math.max(0, e.biteCd - dt);

        if (e.lungeTime > 0) {
          e.lungeTime = Math.max(0, e.lungeTime - dt);
          e.vx = e.lungeDirX * 185;
          e.vy = e.lungeDirY * 185;
        } else if (seesTarget) {
          const toA = Math.atan2(combatTgt.y - e.y, combatTgt.x - e.x);
          e.angle = angleLerp(e.angle, toA, dt * 14);
          steerToward(e, combatTgt.x, combatTgt.y, e.speed, dt);

          if (e.lungeCd <= 0 && combatDist < 74 && combatDist > 22) {
            e.lungeTime = 0.20;
            e.lungeCd = 1.35 + Math.random() * 0.4;
            e.lungeDirX = Math.cos(toA);
            e.lungeDirY = Math.sin(toA);
            if (distP < 260) SFX.spiderLunge(Math.max(0.15, 1 - distP / 260));
          }
        } else {
          const ma = followStrongPath(e, targetPl, e.speed * 0.9, dt);
          if (ma !== null) e.angle = angleLerp(e.angle, ma, dt * 12);
        }

        e.x += e.vx * dt;
        e.y += e.vy * dt;
        maze.resolveCircleWalls(e, e.r);
        e.walkDist += Math.hypot(e.x - oldX, e.y - oldY);

        if (e.biteCd <= 0) {
          if (G.player.alive && Math.hypot(G.player.x - e.x, G.player.y - e.y) < e.r + G.player.r + 1) {
            damagePlayer(14, e.x, e.y, 'Ambushed by Stalker Spider');
            e.biteCd = 0.65;
            const ba = Math.atan2(e.y - G.player.y, e.x - G.player.x);
            e.vx = Math.cos(ba) * 95;
            e.vy = Math.sin(ba) * 95;
            e.lungeTime = 0;
          } else {
            // Stalker Spiders lunge & bite enemy Crimson & Pink Tanks!
            for (let j = 0; j < G.enemies.length; j++) {
              const other = G.enemies[j];
              if (other.dead || !isTankUnit(other.kind)) continue;
              if (Math.hypot(other.x - e.x, other.y - e.y) < e.r + other.r + 2) {
                damageEnemy(other, 14, e.x, e.y, false, false);
                e.biteCd = 0.65;
                const ba = Math.atan2(e.y - other.y, e.x - other.x);
                e.vx = Math.cos(ba) * 95;
                e.vy = Math.sin(ba) * 95;
                e.lungeTime = 0;
                break;
              }
            }
          }
        }
      }
    }

    // Soft enemy-vs-enemy separation (keeps ant swarms crisp without overlapping!)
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
          maze.resolveCircleWalls(a, a.r);
          maze.resolveCircleWalls(b, b.r);
        }
      }
    }
  }

  // =========================================================================
  // BULLETS, PVP COLLISIONS & PICKUPS
  // =========================================================================
  function updateBulletsAndPickups(dt) {
    const p = G.player;

    for (let i = G.bullets.length - 1; i >= 0; i--) {
      const b = G.bullets[i];
      b.life -= dt;
      if (b.life <= 0) { G.bullets.splice(i, 1); continue; }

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
            b.kind === 'pink' ? ['#ffe8f6', '#ff74c4', '#b42c78'] :
            b.fromEnemy ? ['#ffd892', '#ff6c48', '#d88c32'] : ['#e8feff', '#4ce0ff', '#f2be5c'],
            35, 105, 0.09, 0.24, 1
          );
          addFlash(b.x, b.y, 32, 0.55, b.fromEnemy ? 'warm' : 'cool', 0.08);
          SFX.wallHit(Math.max(0.15, 1 - distP / 300));
          break;
        }

        // Hit props (crates, TNT barrels, ceramic urns!)
        for (let k = 0; k < G.props.length; k++) {
          const pr = G.props[k];
          if (pr.dead) continue;
          if (Math.hypot(b.x - pr.x, b.y - pr.y) < pr.r + b.r) {
            damageProp(pr, b.dmg, b.x, b.y, false, b.ownerId === server.selfId);
            hit = true;
            break;
          }
        }
        if (hit) break;

        if (b.fromEnemy) {
          if (p.alive && Math.hypot(b.x - p.x, b.y - p.y) < p.r + b.r) {
            const label = b.kind === 'pink' ? 'Downed by Pink Burst Tank' : 'Destroyed by Enemy Tank';
            damagePlayer(b.dmg, b.x, b.y, label);
            hit = true;
            break;
          }
          // Tank bullets also hit & destroy Bugs (Spiders & Swarm Ants)!
          for (let j = 0; j < G.enemies.length; j++) {
            const e = G.enemies[j];
            if (e.dead || !isBugUnit(e.kind)) continue;
            if (Math.hypot(b.x - e.x, b.y - e.y) < e.r + b.r + 1) {
              if (isWorldHost()) {
                damageEnemy(e, b.dmg, b.x, b.y, false, false);
              } else {
                e.hitFlash = 0.10;
                destruction.spawnBurst(b.x, b.y, 5, ['#ffb478', '#d28cff', '#ff5268'], 30, 95, 0.10, 0.24, 1);
              }
              hit = true;
              break;
            }
          }
          if (hit) break;
        } else if (b.ownerId === server.selfId) {
          // Local player bullet -> hits enemies AND non-allied Rival Online Players!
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

          // PvP check against non-allied remote players!
          G.peers.forEach((peer) => {
            if (hit || !peer.alive || G.allies.has(peer.id)) return;
            if (Math.hypot(b.x - peer.x, b.y - peer.y) < 10 + b.r) {
              hit = true;
              server.sendTo(peer.id, 'pvp-hit', { dmg: 14, srcX: Math.round(b.x), srcY: Math.round(b.y), by: save.callsign });
              destruction.spawnBurst(b.x, b.y, 7, ['#fff2c4', '#ffae44', '#ff5444'], 35, 110, 0.12, 0.28, 2);
              addFloat(peer.x, peer.y - 12, '-14', '#ffb854');
              SFX.hit(true);
            }
          });
          if (hit) break;
        } else {
          // Remote peer bullet visual -> disappears if hitting local player (damage comes cleanly from pvp-hit!)
          if (p.alive && !G.allies.has(b.ownerId) && Math.hypot(b.x - p.x, b.y - p.y) < p.r + b.r) {
            hit = true;
            break;
          }
        }
      }

      if (hit) G.bullets.splice(i, 1);
    }

    for (let i = G.pickups.length - 1; i >= 0; i--) {
      const pk = G.pickups[i];
      pk.life -= dt;
      if (pk.life <= 0) { G.pickups.splice(i, 1); continue; }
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

    for (let i = G.flashes.length - 1; i >= 0; i--) {
      G.flashes[i].life -= dt;
      if (G.flashes[i].life <= 0) G.flashes.splice(i, 1);
    }

    for (let i = G.floats.length - 1; i >= 0; i--) {
      const f = G.floats[i];
      f.life -= dt;
      f.y -= 18 * dt;
      if (f.life <= 0) G.floats.splice(i, 1);
    }
  }

  // =========================================================================
  // MULTIPLAYER GLOBAL SERVER SYNC & TEAMING HANDLERS
  // =========================================================================
  function bindServerEvents() {
    server.onStatusChange = (label) => {
      G.netStatus = label;
      el.hudNetStatus.textContent = label;
    };

    server.onPeerJoinSignal = () => {
      if (G.mode !== 'playing' && G.mode !== 'paused') return;
      server.broadcast('hello', { name: save.callsign, x: G.player.x, y: G.player.y });
    };

    server.onPeerDisconnect = (pid) => {
      const peer = G.peers.get(pid);
      if (peer) {
        pushFeed(`${peer.name} left server`);
        G.peers.delete(pid);
        G.allies.delete(pid);
        if (G.pendingInvite && G.pendingInvite.fromId === pid) {
          G.pendingInvite = null;
          el.teamInviteBanner.hidden = true;
        }
        G.rosterDirty = true;
      }
    };

    server.onMessage = (fromId, type, pl) => {
      if (!pl) return;

      if (type === 'hello' || type === 'state') {
        let peer = G.peers.get(fromId);
        const isNew = !peer;
        if (!peer) {
          peer = {
            id: fromId,
            name: String(pl.name || 'Pilot').slice(0, 14),
            x: pl.x || maze.spawnPos.x,
            y: pl.y || maze.spawnPos.y,
            tx: pl.x || maze.spawnPos.x,
            ty: pl.y || maze.spawnPos.y,
            hullAngle: pl.ha || 0,
            turretAngle: pl.ta || 0,
            hp: pl.hp ?? 100,
            maxHp: 100,
            alive: pl.al !== false,
            treadDist: 0,
            lastSeen: G.time,
          };
          G.peers.set(fromId, peer);
          G.rosterDirty = true;
          pushFeed(`${peer.name} joined server`);
          if (type === 'hello' && G.player) {
            server.sendTo(fromId, 'state', buildSelfNetState());
          }
        } else {
          if (pl.name) peer.name = String(pl.name).slice(0, 14);
          if (pl.x !== undefined) { peer.tx = pl.x; peer.ty = pl.y; }
          if (pl.ha !== undefined) peer.hullAngle = pl.ha;
          if (pl.ta !== undefined) peer.turretAngle = pl.ta;
          if (pl.hp !== undefined) peer.hp = pl.hp;
          if (pl.al !== undefined) peer.alive = !!pl.al;
          peer.lastSeen = G.time;
        }
        return;
      }

      if (type === 'shoot') {
        const isAlly = G.allies.has(fromId);
        G.bullets.push({
          ownerId: fromId,
          kind: isAlly ? 'player' : 'rival',
          fromEnemy: false,
          x: pl.x,
          y: pl.y,
          vx: Math.cos(pl.a) * 270,
          vy: Math.sin(pl.a) * 270,
          angle: pl.a,
          dmg: 10,
          r: 3,
          life: 1.4,
        });
        return;
      }

      if (type === 'enemy-shoot' && !isWorldHost()) {
        const spd = pl.k === 'pink' ? 215 : 185;
        G.bullets.push({
          kind: pl.k === 'pink' ? 'pink' : 'enemy',
          fromEnemy: true,
          x: pl.x,
          y: pl.y,
          vx: Math.cos(pl.a) * spd,
          vy: Math.sin(pl.a) * spd,
          angle: pl.a,
          dmg: pl.k === 'pink' ? 9 : 18,
          r: pl.k === 'pink' ? 2.6 : 3.2,
          life: 1.9,
        });
        return;
      }

      if (type === 'pvp-hit') {
        if (G.allies.has(fromId)) return; // Friendly fire OFF for allies!
        damagePlayer(pl.dmg || 14, pl.srcX || G.player.x, pl.srcY || G.player.y, `Eliminated by ${pl.by || 'Rival'}`, fromId);
        return;
      }

      if (type === 'pvp-kill') {
        if (pl.killerId === server.selfId) {
          G.kills.pvp++;
          G.score += 250;
          if (G.score > save.bestScore) { save.bestScore = G.score; persistSave(); }
          addFloat(G.player.x, G.player.y - 16, `+250 PVP KILL!`, '#ffd454');
        }
        const killerName = pl.killerId === server.selfId ? save.callsign : (G.peers.get(pl.killerId)?.name || 'Rival');
        pushFeed(`${killerName} eliminated ${pl.victimName}`, 'pvp');
        return;
      }

      if (type === 'team-req') {
        const sender = G.peers.get(fromId);
        const name = pl.name || sender?.name || 'Player';
        G.pendingInvite = { fromId, fromName: name, expiresAt: G.time + 15 };
        el.teamInviteText.textContent = `${name} wants to team up!`;
        el.teamInviteBanner.hidden = false;
        SFX.heal();
        return;
      }

      if (type === 'team-acc') {
        const sender = G.peers.get(fromId);
        const name = pl.name || sender?.name || 'Player';
        G.allies.add(fromId);
        G.rosterDirty = true;
        pushFeed(`Teamed up with ${name}!`, 'ally');
        SFX.heal();
        return;
      }

      if (type === 'team-leave') {
        const sender = G.peers.get(fromId);
        if (G.allies.delete(fromId)) {
          G.rosterDirty = true;
          pushFeed(`${sender?.name || 'Teammate'} left team`);
        }
        return;
      }

      if (type === 'prop-break') {
        const pr = G.props.find((q) => q.id === pl.id);
        if (pr && !pr.dead) damageProp(pr, 999, pl.x, pl.y, false, false);
        return;
      }

      if (type === 'prop-boom') {
        const pr = G.props.find((q) => q.id === pl.id);
        if (pr && !pr.dead) detonateBarrel(pr, false, false);
        else applyBlastWave(pl.x, pl.y, 68, 0, 32, 1.2, false);
        return;
      }

      if (type === 'blast' && !isWorldHost()) {
        applyBlastWave(pl.x, pl.y, pl.r || 62, 0, 34, pl.scale || 1.0, false);
        return;
      }

      if (type === 'enemy-hit' && isWorldHost()) {
        const e = G.enemies.find((q) => q.id === pl.id);
        if (e && !e.dead) damageEnemy(e, pl.dmg || 10, pl.srcX, pl.srcY, false);
        return;
      }

      if (type === 'world-sync' && !isWorldHost() && Array.isArray(pl.e)) {
        const liveIds = new Set();
        for (let i = 0; i < pl.e.length; i++) {
          const d = pl.e[i]; // [id, kind, x, y, hp, a1, a2, flag]
          liveIds.add(d[0]);
          let e = G.enemies.find((q) => q.id === d[0]);
          if (!e) {
            e = createEnemy(d[1], d[2], d[3], d[0]);
            G.enemies.push(e);
          }
          e.tx = d[2];
          e.ty = d[3];
          e.hp = d[4];
          if (e.kind === 'tank' || e.kind === 'pinkTank') {
            e.hullAngle = d[5];
            e.turretAngle = d[6];
            if (e.kind === 'tank') e.telegraph = d[7] ? 0.25 : 0;
            if (e.kind === 'pinkTank') e.burstLeft = d[7] ? 1 : 0;
          } else if (e.kind === 'tnt') {
            e.armed = !!d[7];
          } else {
            e.angle = d[5];
            if (e.kind === 'spider') e.lungeTime = d[7] ? 0.1 : 0;
          }
        }
        G.enemies = G.enemies.filter((e) => liveIds.has(e.id));
      }
    };
  }

  function buildSelfNetState() {
    const p = G.player;
    return {
      name: save.callsign,
      x: Math.round(p.x),
      y: Math.round(p.y),
      ha: Number(p.hullAngle.toFixed(2)),
      ta: Number(p.turretAngle.toFixed(2)),
      hp: Math.ceil(p.hp),
      al: p.alive,
    };
  }

  function updateNetworkTick(dt) {
    if (!server.connected || !G.player) return;

    // Smooth remote peer interpolation & stale peer timeout
    G.peers.forEach((peer, pid) => {
      if (G.time - peer.lastSeen > 12) {
        G.peers.delete(pid);
        G.allies.delete(pid);
        G.rosterDirty = true;
        return;
      }
      const oldX = peer.x;
      const oldY = peer.y;
      const jumpD = Math.hypot(peer.tx - peer.x, peer.ty - peer.y);
      if (jumpD > 96) {
        peer.x = peer.tx;
        peer.y = peer.ty;
      } else {
        peer.x += (peer.tx - peer.x) * Math.min(1, dt * 15);
        peer.y += (peer.ty - peer.y) * Math.min(1, dt * 15);
        peer.treadDist += Math.hypot(peer.x - oldX, peer.y - oldY);
      }
    });

    // Expire pending team invite
    if (G.pendingInvite && G.time > G.pendingInvite.expiresAt) {
      G.pendingInvite = null;
      el.teamInviteBanner.hidden = true;
    }

    // 20 Hz self state broadcast
    G.netPosTimer -= dt;
    if (G.netPosTimer <= 0) {
      G.netPosTimer = 0.05;
      server.broadcast('state', buildSelfNetState());
    }

    // 10 Hz World-Host enemy sync (only when at least 1 other peer is connected!)
    if (isWorldHost() && G.peers.size > 0) {
      G.netWorldTimer -= dt;
      if (G.netWorldTimer <= 0) {
        G.netWorldTimer = 0.10;
        const packed = G.enemies.map((e) => [
          e.id,
          e.kind,
          Math.round(e.x),
          Math.round(e.y),
          Math.ceil(e.hp),
          Number((e.hullAngle ?? e.angle ?? 0).toFixed(2)),
          Number((e.turretAngle ?? 0).toFixed(2)),
          (e.armed || e.telegraph > 0 || e.burstLeft > 0 || e.lungeTime > 0) ? 1 : 0,
        ]);
        server.broadcast('world-sync', { e: packed });
      }
    }

    if (G.rosterDirty) {
      G.rosterDirty = false;
      renderOnlineRoster();
    }
  }

  function sendTeamInvite(peerId) {
    const peer = G.peers.get(peerId);
    if (!peer) return;
    server.sendTo(peerId, 'team-req', { name: save.callsign });
    pushFeed(`Sent team invite to ${peer.name}`, 'ally');
    SFX.uiClick();
  }

  function acceptTeamInvite() {
    if (!G.pendingInvite) return;
    const { fromId, fromName } = G.pendingInvite;
    G.allies.add(fromId);
    server.sendTo(fromId, 'team-acc', { name: save.callsign });
    G.pendingInvite = null;
    el.teamInviteBanner.hidden = true;
    G.rosterDirty = true;
    pushFeed(`Teamed up with ${fromName}!`, 'ally');
    SFX.heal();
  }

  function declineTeamInvite() {
    G.pendingInvite = null;
    el.teamInviteBanner.hidden = true;
    SFX.uiClick();
  }

  function leaveTeamWith(peerId) {
    if (!G.allies.delete(peerId)) return;
    server.sendTo(peerId, 'team-leave', { name: save.callsign });
    G.rosterDirty = true;
    pushFeed('Left alliance (PvP active)');
    SFX.uiClick();
  }

  function renderOnlineRoster() {
    const total = 1 + G.peers.size;
    el.hudOnlineCount.textContent = `${total} online`;

    let html = `
      <div class="roster-row is-me">
        <span class="roster-dot" style="background:#46e874"></span>
        <span class="roster-name">${escHtml(save.callsign)}</span>
        <span class="roster-tag me">YOU</span>
      </div>`;

    if (G.peers.size === 0) {
      html += `<div class="roster-empty">Open another tab or share link to PvP / Team Up!</div>`;
    } else {
      G.peers.forEach((peer) => {
        const isAlly = G.allies.has(peer.id);
        html += `
          <div class="roster-row ${isAlly ? 'is-ally' : ''}">
            <span class="roster-dot" style="background:${isAlly ? '#38d8f0' : '#ff9838'}"></span>
            <span class="roster-name">${escHtml(peer.name)}</span>
            ${isAlly
              ? `<button type="button" class="btn btn-xs" data-unally="${peer.id}">Ally ✕</button>`
              : `<button type="button" class="btn btn-cyan btn-xs" data-team="${peer.id}">+ Team</button>`}
          </div>`;
      });
    }

    el.onlineRoster.innerHTML = html;
    el.onlineRoster.querySelectorAll('[data-team]').forEach((btn) => {
      btn.addEventListener('click', (ev) => { ev.currentTarget.blur(); sendTeamInvite(btn.dataset.team); });
    });
    el.onlineRoster.querySelectorAll('[data-unally]').forEach((btn) => {
      btn.addEventListener('click', (ev) => { ev.currentTarget.blur(); leaveTeamWith(btn.dataset.unally); });
    });
  }

  // =========================================================================
  // MAIN RAYCAST-OCCLUDED RENDERING PIPELINE + TRANSPARENT TAB MAP OVERLAY
  // =========================================================================
  function tracePoly(targetCtx, poly, camX, camY) {
    targetCtx.beginPath();
    if (!poly || poly.length < 3) return;
    targetCtx.moveTo(poly[0].x - camX, poly[0].y - camY);
    for (let i = 1; i < poly.length; i++) {
      targetCtx.lineTo(poly[i].x - camX, poly[i].y - camY);
    }
    targetCtx.closePath();
  }

  function renderTabMap() {
    // Truly transparent tactical glass overlay directly over live gameplay!
    ctx.save();
    ctx.fillStyle = 'rgba(10, 8, 20, 0.42)';
    ctx.fillRect(16, 12, VIEW_W - 32, VIEW_H - 24);
    ctx.strokeStyle = 'rgba(200, 131, 44, 0.88)';
    ctx.lineWidth = 2;
    ctx.strokeRect(16, 12, VIEW_W - 32, VIEW_H - 24);

    // Map scale: 68x68 tiles at 4px per tile = 272x272 centered cleanly
    const cell = 4;
    const mapPx = MAP_TILES * cell; // 272
    const ox = Math.floor((VIEW_W - mapPx) * 0.5);
    const oy = Math.floor((VIEW_H - mapPx) * 0.5) + 4;

    ctx.fillStyle = 'rgba(8, 6, 16, 0.30)';
    ctx.fillRect(ox - 2, oy - 2, mapPx + 4, mapPx + 4);
    ctx.strokeStyle = 'rgba(120, 100, 148, 0.55)';
    ctx.lineWidth = 1;
    ctx.strokeRect(ox - 2, oy - 2, mapPx + 4, mapPx + 4);

    const visWalls = G.vis ? G.vis.visibleWalls : null;
    const visFloors = G.vis ? G.vis.visibleFloors : null;

    for (let ty = 0; ty < MAP_TILES; ty++) {
      for (let tx = 0; tx < MAP_TILES; tx++) {
        const tk = `${tx},${ty}`;
        if (!G.debugRevealAll && !maze.explored.has(tk)) continue;
        const isW = maze.isWall(tx, ty);
        const live = isW ? (visWalls && visWalls.has(tk)) : (visFloors && visFloors.has(tk));
        if (isW) {
          ctx.fillStyle = live ? 'rgba(216, 144, 54, 0.90)' : 'rgba(136, 86, 36, 0.62)';
        } else {
          ctx.fillStyle = live ? 'rgba(66, 56, 98, 0.72)' : 'rgba(38, 30, 58, 0.54)';
        }
        ctx.fillRect(ox + tx * cell, oy + ty * cell, cell, cell);
      }
    }

    // Subtle room labels for discovered prebuilt rooms (placed near top of room so center stays clean!)
    ctx.font = 'bold 6px Silkscreen, monospace';
    ctx.textAlign = 'center';
    for (let i = 0; i < maze.rooms.length; i++) {
      const rm = maze.rooms[i];
      if (!G.debugRevealAll && !G.visitedRooms.has(rm.id)) continue;
      const rx = ox + (rm.x + rm.w * 0.5) * cell;
      const ry = oy + (rm.y + 1.8) * cell;
      const shortName = rm.kind === 'sanctuary' ? 'CORE' : rm.kind.toUpperCase().slice(0, 6);
      ctx.fillStyle = 'rgba(242, 190, 92, 0.62)';
      ctx.fillText(shortName, Math.round(rx), Math.round(ry));
    }

    const p = G.player;
    // ALL currently visible enemies as crisp glowing color-coded dots!
    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      if (e.dead) continue;
      if (!G.debugRevealAll && !Vision.isEntityVisible(maze, p.x, p.y, e.x, e.y, e.r)) continue;
      const ex = Math.round(ox + (e.x / TILE) * cell);
      const ey = Math.round(oy + (e.y / TILE) * cell);
      const sz = e.kind === 'ant' ? 2 : 3;
      ctx.fillStyle = '#0c0912';
      ctx.fillRect(ex - 2, ey - 2, sz + 2, sz + 2);
      ctx.fillStyle =
        e.kind === 'pinkTank' ? '#ff74c8' :
        e.kind === 'tnt' ? '#ffd24c' :
        e.kind === 'spider' ? '#c87eff' :
        e.kind === 'ant' ? '#ff7242' : '#ff4452';
      ctx.fillRect(ex - 1, ey - 1, sz, sz);
    }

    // Online Peers: Allies visible EVERYWHERE on Tab map (cyan); Rivals visible when in raycast LOS (amber)!
    G.peers.forEach((peer) => {
      if (!peer.alive) return;
      const isAlly = G.allies.has(peer.id);
      if (!isAlly && !G.debugRevealAll && !Vision.isEntityVisible(maze, p.x, p.y, peer.x, peer.y, 10)) return;
      const rx = Math.round(ox + (peer.x / TILE) * cell);
      const ry = Math.round(oy + (peer.y / TILE) * cell);
      ctx.fillStyle = '#0c0912';
      ctx.fillRect(rx - 3, ry - 3, 6, 6);
      ctx.fillStyle = isAlly ? '#38d8f0' : '#ff9838';
      ctx.fillRect(rx - 2, ry - 2, 4, 4);
    });

    // Local Player pulsing bright emerald dot + aim arrow!
    if (p) {
      const px = Math.round(ox + (p.x / TILE) * cell);
      const py = Math.round(oy + (p.y / TILE) * cell);
      const pulse = (Math.floor(G.time * 6) & 1);
      ctx.fillStyle = '#0f0c14';
      ctx.fillRect(px - 3, py - 3, 6, 6);
      ctx.fillStyle = pulse ? '#7eff9e' : '#36d864';
      ctx.fillRect(px - 2, py - 2, 4, 4);
      ctx.fillStyle = '#aaf5ff';
      ctx.fillRect(Math.round(px + Math.cos(p.turretAngle) * 4) - 1, Math.round(py + Math.sin(p.turretAngle) * 4) - 1, 2, 2);

      // Header Coordinates & Landmark Banner
      const ptx = Math.floor(p.x / TILE);
      const pty = Math.floor(p.y / TILE);
      const curRoom = maze.getRoomAtTile(ptx, pty);
      ctx.font = 'bold 9px Silkscreen, monospace';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#0c0912';
      ctx.fillText(`TACTICAL MAP  ·  X:${ptx} Y:${pty}  ·  ${curRoom ? curRoom.name : 'CORRIDOR'}`, VIEW_W * 0.5 + 1, 30);
      ctx.fillStyle = '#f2be5c';
      ctx.fillText(`TACTICAL MAP  ·  X:${ptx} Y:${pty}  ·  ${curRoom ? curRoom.name : 'CORRIDOR'}`, VIEW_W * 0.5, 29);
    }

    // Bottom Color Legend
    ctx.font = 'bold 7px Silkscreen, monospace';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#a298b4';
    ctx.fillText('GREEN: YOU · CYAN: ALLY · RED/PINK/YEL/PRP: VISIBLE ENEMIES · [TAB] CLOSE', VIEW_W * 0.5, VIEW_H - 18);
    ctx.restore();
  }

  function renderGame() {
    const p = G.player;
    const shakeX = G.shake > 0.1 ? (Math.random() * 2 - 1) * G.shake : 0;
    const shakeY = G.shake > 0.1 ? (Math.random() * 2 - 1) * G.shake : 0;
    const camX = Math.round(G.camX + shakeX);
    const camY = Math.round(G.camY + shakeY);

    G.vis = Vision.computeVisibility(maze, p.x, p.y, 315);
    const vis = G.vis;

    // 1) World-Locked 4×4 Bayer Dynamic Lights
    lighting.beginFrame(camX, camY);

    if (p.alive) {
      lighting.addLight(p.x, p.y, 94, lighting.duskMode ? 0.94 : 0.45, 'warm');
      lighting.addConeLight(p.x, p.y, p.turretAngle, 0.55, 220, lighting.duskMode ? 1.04 : 0.42, 'cool');
    }

    const minCx = Math.max(0, floorDiv(Math.floor(camX / TILE) - 1, CHUNK_TILES));
    const maxCx = Math.min(Math.ceil(MAP_TILES / CHUNK_TILES) - 1, floorDiv(Math.floor((camX + VIEW_W) / TILE) + 1, CHUNK_TILES));
    const minCy = Math.max(0, floorDiv(Math.floor(camY / TILE) - 1, CHUNK_TILES));
    const maxCy = Math.min(Math.ceil(MAP_TILES / CHUNK_TILES) - 1, floorDiv(Math.floor((camY + VIEW_H) / TILE) + 1, CHUNK_TILES));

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

    for (let i = 0; i < G.props.length; i++) {
      const pr = G.props[i];
      if (!pr.dead && pr.kind === 'barrel' && pr.ignited && Vision.hasLineOfSight(maze, p.x, p.y, pr.x, pr.y, 270)) {
        lighting.addLight(pr.x, pr.y - 6, 72, 0.95 + Math.sin(G.time * 46) * 0.35, 'warm');
      }
    }

    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      if (e.dead) continue;
      if (!Vision.isEntityVisible(maze, p.x, p.y, e.x, e.y, e.r)) continue;
      if (e.kind === 'tnt') {
        lighting.addLight(e.x + 4, e.y - 10, e.armed ? 72 : 42, e.armed ? (0.85 + Math.sin(G.time * 42) * 0.35) : (0.34 + flick * 0.5), 'warm');
      } else if (e.kind === 'tank' && e.telegraph > 0) {
        lighting.addLight(e.x, e.y, 44, 0.55, 'warm');
      }
    }

    for (let i = 0; i < G.bullets.length; i++) {
      const b = G.bullets[i];
      if (Vision.hasLineOfSight(maze, p.x, p.y, b.x, b.y, 290)) {
        lighting.addLight(b.x, b.y, 34, 0.52, (b.fromEnemy && b.kind !== 'pink') ? 'warm' : 'cool');
      }
    }

    for (let i = 0; i < G.flashes.length; i++) {
      const fl = G.flashes[i];
      if (Vision.hasLineOfSight(maze, p.x, p.y, fl.x, fl.y, 320)) {
        lighting.addLight(fl.x, fl.y, fl.r, fl.intensity * (fl.life / fl.maxLife), fl.channel);
      }
    }

    for (let i = 0; i < destruction.plumes.length; i++) {
      const pl = destruction.plumes[i];
      if (pl.delay > 0) continue;
      const t = pl.age / pl.life;
      if (t < 0.42 && Vision.hasLineOfSight(maze, p.x, p.y, pl.x, pl.y, 300)) {
        lighting.addLight(pl.x, pl.y, 58, (1 - t / 0.42) * 0.55, 'warm');
      }
    }

    // 2) Clear Viewport & Faint Explored Wall Memory
    ctx.fillStyle = '#090612';
    ctx.fillRect(0, 0, VIEW_W, VIEW_H);

    const startTx = Math.max(0, Math.floor(camX / TILE) - 1);
    const endTx = Math.min(MAP_TILES - 1, Math.floor((camX + VIEW_W) / TILE) + 1);
    const startTy = Math.max(0, Math.floor(camY / TILE) - 1);
    const endTy = Math.min(MAP_TILES - 1, Math.floor((camY + VIEW_H) / TILE) + 1);

    for (let ty = startTy; ty <= endTy; ty++) {
      for (let tx = startTx; tx <= endTx; tx++) {
        const tk = `${tx},${ty}`;
        if (!G.debugRevealAll && !maze.explored.has(tk)) continue;
        if (!maze.isWall(tx, ty)) continue;
        const sx = tx * TILE - camX;
        const sy = ty * TILE - camY;
        ctx.fillStyle = '#120d1c';
        ctx.fillRect(sx, sy, TILE, TILE);
        ctx.fillStyle = '#1b1428';
        ctx.fillRect(sx + 1, sy + 1, TILE - 2, 1);
      }
    }

    // 3) STRICT RAYCAST CLIPPED PASS
    ctx.save();
    tracePoly(ctx, vis.poly, camX, camY);
    ctx.clip();

    for (let cy = minCy; cy <= maxCy; cy++) {
      for (let cx = minCx; cx <= maxCx; cx++) {
        const ch = maze.getChunk(cx, cy);
        const dx = cx * CHUNK_PX - camX;
        const dy = cy * CHUNK_PX - camY;
        ctx.drawImage(ch.floorCanvas, dx, dy);
        ctx.drawImage(ch.decalCanvas, dx, dy);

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

    // Pickups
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

    // Upgraded Curated Props (TNT Barrels, 3-Stage Crates, Glazed Urns)
    for (let i = 0; i < G.props.length; i++) {
      const pr = G.props[i];
      if (pr.dead) continue;
      if (!Vision.isEntityVisible(maze, p.x, p.y, pr.x, pr.y, pr.r)) continue;
      const sx = Math.round(pr.x - camX);
      const sy = Math.round(pr.y - camY);
      if (sx < -24 || sx > VIEW_W + 24 || sy < -24 || sy > VIEW_H + 24) continue;

      let light = lighting.sampleSpriteLight(pr.x, pr.y);
      if (pr.hitFlash > 0) light = { ...light, intensity: 1.6 };

      if (pr.kind === 'barrel') {
        const flashOn = pr.ignited && ((Math.floor(G.time * 26) & 1) === 0);
        const jx = pr.ignited ? Math.round((Math.random() * 2 - 1) * 1.4) : 0;
        lighting.drawPixelShadow(ctx, sx, sy + 4, 8, 5, light);
        const bc = Sprites.getTntBarrelCanvas(flashOn, light);
        ctx.drawImage(bc, sx - (bc.width >> 1) + jx, sy - (bc.height >> 1) - 1);
      } else if (pr.kind === 'crate') {
        lighting.drawPixelShadow(ctx, sx, sy + 3, 9, 5, light);
        const dmgStage = pr.hp <= 10 ? 2 : pr.hp < pr.maxHp ? 1 : 0;
        const cc = Sprites.getCrateCanvas(dmgStage, light);
        ctx.drawImage(cc, sx - (cc.width >> 1), sy - (cc.height >> 1));
      } else {
        lighting.drawPixelShadow(ctx, sx, sy + 3, 5, 3, light);
        const pc = Sprites.getPotCanvas(light);
        ctx.drawImage(pc, sx - (pc.width >> 1), sy - (pc.height >> 1));
      }
    }

    // All 5 Hostile Units (STRICTLY LOS-gated + visPoly clipped!)
    for (let i = 0; i < G.enemies.length; i++) {
      const e = G.enemies[i];
      if (e.dead) continue;
      if (!Vision.isEntityVisible(maze, p.x, p.y, e.x, e.y, e.r)) continue;

      const sx = Math.round(e.x - camX);
      const sy = Math.round(e.y - camY);
      if (sx < -32 || sx > VIEW_W + 32 || sy < -32 || sy > VIEW_H + 32) continue;

      let light = lighting.sampleSpriteLight(e.x, e.y);
      if (e.hitFlash > 0) light = { ...light, intensity: 1.75 };

      if (e.kind === 'tank') {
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
        const tf = Math.floor(e.treadDist * 0.45) & 3;
        const hullC = Sprites.getTankHullCanvas('crimson', tf, light, e.hullAngle, true);
        const turC = Sprites.getTankTurretCanvas('crimson', light, e.turretAngle, true, e.telegraph > 0);
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(e.hullAngle);
        ctx.drawImage(hullC, -(hullC.width >> 1), -(hullC.height >> 1)); ctx.restore();
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(e.turretAngle);
        ctx.drawImage(turC, -11 - Math.round(e.recoil), -(turC.height >> 1)); ctx.restore();
      } else if (e.kind === 'pinkTank') {
        lighting.drawPixelShadow(ctx, sx, sy, 9, 7, light);
        const tf = Math.floor(e.treadDist * 0.55) & 3;
        const hullC = Sprites.getPinkTankHullCanvas(tf, light, e.hullAngle);
        const turC = Sprites.getPinkTankTurretCanvas(light, e.turretAngle, e.burstLeft > 0);
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(e.hullAngle);
        ctx.drawImage(hullC, -(hullC.width >> 1), -(hullC.height >> 1)); ctx.restore();
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(e.turretAngle);
        ctx.drawImage(turC, -8 - Math.round(e.recoil), -(turC.height >> 1)); ctx.restore();
      } else if (e.kind === 'tnt') {
        if (e.armed) {
          const prog = 1 - e.fuseTimer / e.fuseMax;
          const r = Math.round(e.blastRadius * (0.45 + prog * 0.55));
          ctx.fillStyle = (Math.floor(G.time * 24) & 1) ? '#ff5842' : '#ffe072';
          for (let k = 0; k < 36; k++) {
            const a = (k / 36) * Math.PI * 2;
            ctx.fillRect(Math.round(sx + Math.cos(a) * r), Math.round(sy + Math.sin(a) * r), 2, 2);
          }
        }
        lighting.drawPixelShadow(ctx, sx, sy + 5, 9, 5, light);
        const wf = e.armed ? 0 : (Math.floor(e.walkDist * 0.35) & 3);
        const sf = Math.floor(e.sparkTimer) & 1;
        const jx = e.armed ? ((Math.random() * 2 - 1) * 1.4) : 0;
        const tntC = Sprites.getTntWalkerCanvas(wf, e.armed, sf, light);
        ctx.drawImage(tntC, Math.round(sx - (tntC.width >> 1) + jx), Math.round(sy - (tntC.height >> 1) - 2));
      } else if (e.kind === 'ant') {
        lighting.drawPixelShadow(ctx, sx, sy, 5, 4, light);
        const wf = Math.floor(e.walkDist * 0.6) & 3;
        const antC = Sprites.getAntCanvas(wf, light, e.angle);
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(e.angle);
        ctx.drawImage(antC, -(antC.width >> 1), -(antC.height >> 1)); ctx.restore();
      } else {
        lighting.drawPixelShadow(ctx, sx, sy, 10, 7, light);
        const wf = Math.floor(e.walkDist * 0.42) & 3;
        const spC = Sprites.getSpiderCanvas(wf, e.lungeTime > 0, light, e.angle);
        ctx.save(); ctx.translate(sx, sy); ctx.rotate(e.angle);
        ctx.drawImage(spC, -(spC.width >> 1), -(spC.height >> 1)); ctx.restore();
      }

      if (e.hp < e.maxHp && e.hp > 0 && e.kind !== 'ant') {
        const bw = 18;
        ctx.fillStyle = '#0f0c14';
        ctx.fillRect(sx - 10, sy - 17, bw + 2, 4);
        ctx.fillStyle = e.kind === 'pinkTank' ? '#ff74c4' : '#e84e58';
        ctx.fillRect(sx - 9, sy - 16, Math.max(1, Math.round((e.hp / e.maxHp) * bw)), 2);
      }
    }

    // Remote Online Players (STRICTLY LOS-gated + visPoly clipped! Ally = Cyan, Rival = Amber!)
    G.peers.forEach((peer) => {
      if (!peer.alive) return;
      if (!Vision.isEntityVisible(maze, p.x, p.y, peer.x, peer.y, 10)) return;
      const sx = Math.round(peer.x - camX);
      const sy = Math.round(peer.y - camY);
      if (sx < -32 || sx > VIEW_W + 32 || sy < -32 || sy > VIEW_H + 32) return;

      const isAlly = G.allies.has(peer.id);
      const paint = isAlly ? 'allyCyan' : 'rivalAmber';
      const pLight = lighting.sampleSpriteLight(peer.x, peer.y);
      const tf = Math.floor(peer.treadDist * 0.45) & 3;

      lighting.drawPixelShadow(ctx, sx, sy, 11, 9, pLight);
      const hullC = Sprites.getTankHullCanvas(paint, tf, pLight, peer.hullAngle, false);
      const turC = Sprites.getTankTurretCanvas(paint, pLight, peer.turretAngle, false, false);

      ctx.save(); ctx.translate(sx, sy); ctx.rotate(peer.hullAngle);
      ctx.drawImage(hullC, -(hullC.width >> 1), -(hullC.height >> 1)); ctx.restore();
      ctx.save(); ctx.translate(sx, sy); ctx.rotate(peer.turretAngle);
      ctx.drawImage(turC, -11, -(turC.height >> 1)); ctx.restore();

      // Nameplate & HP bar above remote player tank
      ctx.font = 'bold 7px Silkscreen, monospace';
      ctx.textAlign = 'center';
      const tag = isAlly ? `[ALLY] ${peer.name}` : peer.name;
      ctx.fillStyle = '#0f0c14';
      ctx.fillText(tag, sx + 1, sy - 18);
      ctx.fillStyle = isAlly ? '#6ce8ff' : '#ffbe58';
      ctx.fillText(tag, sx, sy - 19);

      ctx.fillStyle = '#0f0c14';
      ctx.fillRect(sx - 10, sy - 15, 20, 3);
      ctx.fillStyle = isAlly ? '#38d8f0' : '#ff9238';
      ctx.fillRect(sx - 9, sy - 14, Math.max(1, Math.round((peer.hp / 100) * 18)), 1);
    });

    // Local Player Emerald Tank
    if (p.alive) {
      const psx = Math.round(p.x - camX);
      const psy = Math.round(p.y - camY);
      const pLight = lighting.sampleSpriteLight(p.x, p.y);
      const blinkHide = p.invuln > 0 && (Math.floor(G.time * 24) & 1) === 1;

      lighting.drawPixelShadow(ctx, psx, psy, 11, 9, pLight);
      const tf = Math.floor(p.treadDist * 0.45) & 3;
      const hullC = Sprites.getTankHullCanvas('emerald', tf, pLight, p.hullAngle, false);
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

    // Projectiles
    for (let i = 0; i < G.bullets.length; i++) {
      const b = G.bullets[i];
      const bx = Math.round(b.x - camX);
      const by = Math.round(b.y - camY);
      if (bx < -12 || bx > VIEW_W + 12 || by < -12 || by > VIEW_H + 12) continue;
      const spr = Sprites.getProjectileCanvas(b.kind || (b.fromEnemy ? 'enemy' : 'player'));
      ctx.save(); ctx.translate(bx, by); ctx.rotate(b.angle);
      ctx.drawImage(spr, -(spr.width >> 1), -(spr.height >> 1)); ctx.restore();
    }

    // Immersive Pixel Explosions, Voronoi Shards, Smoke & Embers
    destruction.renderWorld(ctx, camX, camY, VIEW_W, VIEW_H);

    ctx.restore(); // END STRICT visPoly CLIP

    // 4) EXACT CRISP ARCHITECTURAL WALL REVEAL (ZERO POPPING, ZERO CURVED BITES!)
    wallMaskCtx.clearRect(0, 0, VIEW_W, VIEW_H);
    tracePoly(wallMaskCtx, vis.poly, camX, camY);
    wallMaskCtx.fillStyle = '#ffffff';
    wallMaskCtx.fill();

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
      wallMaskCtx.fillRect(sx, sy, TILE, TILE);
    });

    // 5) WORLD-LOCKED 4×4 BAYER DYNAMIC LIGHTING OVERLAY
    lightLayerCtx.globalCompositeOperation = 'source-over';
    lightLayerCtx.clearRect(0, 0, VIEW_W, VIEW_H);
    lighting.renderOverlay(lightLayerCtx, G.hurtFlash);
    lightLayerCtx.globalCompositeOperation = 'destination-in';
    lightLayerCtx.drawImage(wallMaskCanvas, 0, 0);
    lightLayerCtx.globalCompositeOperation = 'source-over';
    ctx.drawImage(lightLayerCanvas, 0, 0);

    // 6) Floating Combat Numbers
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

    if (G.hurtFlash > 0.02 || (p.alive && p.hp <= 30)) {
      const lowPulse = (p.alive && p.hp <= 30) ? (0.14 + Math.sin(G.time * 7) * 0.08) : 0;
      const a = Math.min(0.45, G.hurtFlash * 0.35 + lowPulse);
      ctx.strokeStyle = `rgba(232, 68, 78, ${a.toFixed(2)})`;
      ctx.lineWidth = 6;
      ctx.strokeRect(3, 3, VIEW_W - 6, VIEW_H - 6);
    }

    // 7) Transparent Tab Tactical Map Overlay (when toggled via [Tab]!)
    if (G.showTabMap && G.mode === 'playing') {
      renderTabMap();
    }

    // 8) Crisp Pixel Crosshair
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
  // TITLE SCREEN DECALS (ALL 5 UNITS!) & SIDEBAR ICONS
  // =========================================================================
  function renderSidebarIcons() {
    const light = { lx: -0.35, ly: -0.55, lz: 0.76, intensity: 1.15 };

    const drawMini = (canvasEl, fn) => {
      if (!canvasEl) return;
      const c = canvasEl.getContext('2d');
      c.imageSmoothingEnabled = false;
      c.clearRect(0, 0, canvasEl.width, canvasEl.height);
      fn(c);
    };

    drawMini(el.iconTank, (c) => {
      const h = Sprites.getTankHullCanvas('crimson', 0, light, -0.4, true);
      const t = Sprites.getTankTurretCanvas('crimson', light, -0.4, true, false);
      c.save(); c.translate(10, 10); c.scale(0.65, 0.65); c.rotate(-0.4);
      c.drawImage(h, -(h.width >> 1), -(h.height >> 1));
      c.drawImage(t, -11, -(t.height >> 1)); c.restore();
    });
    drawMini(el.iconPink, (c) => {
      const h = Sprites.getPinkTankHullCanvas(0, light, -0.4);
      const t = Sprites.getPinkTankTurretCanvas(light, -0.4, true);
      c.save(); c.translate(10, 10); c.scale(0.75, 0.75); c.rotate(-0.4);
      c.drawImage(h, -(h.width >> 1), -(h.height >> 1));
      c.drawImage(t, -8, -(t.height >> 1)); c.restore();
    });
    drawMini(el.iconTnt, (c) => {
      const tnt = Sprites.getTntWalkerCanvas(1, false, 0, light);
      c.drawImage(tnt, 0, 0, tnt.width, tnt.height, 1, 0, 18, 20);
    });
    drawMini(el.iconSpider, (c) => {
      const sp = Sprites.getSpiderCanvas(0, false, light, -0.45);
      c.save(); c.translate(10, 10); c.scale(0.68, 0.68); c.rotate(-0.45);
      c.drawImage(sp, -(sp.width >> 1), -(sp.height >> 1)); c.restore();
    });
    drawMini(el.iconAnt, (c) => {
      const ant = Sprites.getAntCanvas(0, light, -0.35);
      c.save(); c.translate(10, 10); c.rotate(-0.35);
      c.drawImage(ant, -(ant.width >> 1), -(ant.height >> 1)); c.restore();
    });
  }

  function renderTitleDecals(t) {
    // Left Plaque: Emerald Player Tank
    const lc = el.titleDecalLeft;
    const lctx = lc.getContext('2d');
    lctx.imageSmoothingEnabled = false;
    lctx.fillStyle = '#151020';
    lctx.fillRect(0, 0, lc.width, lc.height);
    lctx.fillStyle = '#1d172c';
    for (let y = 0; y < lc.height; y += 16) lctx.fillRect(0, y, lc.width, 1);
    for (let x = 0; x < lc.width; x += 16) lctx.fillRect(x, 0, 1, lc.height);

    const lightL = { lx: Math.cos(t * 0.9) * 0.45, ly: -0.58, lz: 0.72, intensity: 1.18 };
    const hullA = -Math.PI * 0.5 + Math.sin(t * 0.7) * 0.25;
    const turA = -Math.PI * 0.5 + Math.sin(t * 1.45) * 0.75;
    const tf = Math.floor(t * 6) & 3;
    const hullC = Sprites.getTankHullCanvas('emerald', tf, lightL, hullA, false);
    const turC = Sprites.getTankTurretCanvas('emerald', lightL, turA, false, false);

    lctx.save();
    lctx.translate(70, 118);
    lctx.fillStyle = 'rgba(56, 216, 240, 0.14)';
    lctx.beginPath(); lctx.moveTo(0, 0); lctx.arc(0, 0, 72, turA - 0.42, turA + 0.42); lctx.closePath(); lctx.fill();
    lctx.scale(3, 3);
    lctx.save(); lctx.rotate(hullA); lctx.drawImage(hullC, -(hullC.width >> 1), -(hullC.height >> 1)); lctx.restore();
    lctx.save(); lctx.rotate(turA); lctx.drawImage(turC, -11, -(turC.height >> 1)); lctx.restore();
    lctx.restore();

    // Right Plaque: All 5 Hostile Units Live Showcase!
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

    // 1. Enemy Tank
    rctx.save(); rctx.translate(32, 24); rctx.scale(1.35, 1.35);
    const eHull = Sprites.getTankHullCanvas('crimson', wf, lightR, 0, true);
    const eTur = Sprites.getTankTurretCanvas('crimson', lightR, Math.sin(t * 1.3) * 0.35, true, false);
    rctx.drawImage(eHull, -(eHull.width >> 1), -(eHull.height >> 1));
    rctx.rotate(Math.sin(t * 1.3) * 0.35); rctx.drawImage(eTur, -11, -(eTur.height >> 1)); rctx.restore();

    // 2. Smaller Pink Burst Tank
    rctx.save(); rctx.translate(32, 66); rctx.scale(1.4, 1.4);
    const pHull = Sprites.getPinkTankHullCanvas(wf, lightR, 0);
    const pTur = Sprites.getPinkTankTurretCanvas(lightR, Math.sin(t * 2.1) * 0.4, (Math.floor(t * 4) & 1) === 0);
    rctx.drawImage(pHull, -(pHull.width >> 1), -(pHull.height >> 1));
    rctx.rotate(Math.sin(t * 2.1) * 0.4); rctx.drawImage(pTur, -8, -(pTur.height >> 1)); rctx.restore();

    // 3. TNT Walker
    rctx.save(); rctx.translate(32, 110); rctx.scale(1.45, 1.45);
    const tntC = Sprites.getTntWalkerCanvas(wf, false, sf, lightR);
    rctx.drawImage(tntC, -(tntC.width >> 1), -(tntC.height >> 1)); rctx.restore();

    // 4. Stalker Spider
    rctx.save(); rctx.translate(32, 154); rctx.scale(1.4, 1.4);
    const spC = Sprites.getSpiderCanvas(wf, false, lightR, Math.sin(t * 2.2) * 0.2);
    rctx.rotate(Math.sin(t * 2.2) * 0.2); rctx.drawImage(spC, -(spC.width >> 1), -(spC.height >> 1)); rctx.restore();

    // 5. Swarm Ants (mini 3-ant cluster!)
    for (let a = 0; a < 3; a++) {
      rctx.save();
      rctx.translate(22 + a * 11, 194 + (a === 1 ? -5 : 4));
      rctx.scale(1.25, 1.25);
      const antC = Sprites.getAntCanvas((wf + a) & 3, lightR, -0.2 + a * 0.15);
      rctx.drawImage(antC, -(antC.width >> 1), -(antC.height >> 1));
      rctx.restore();
    }

    rctx.font = 'bold 7px Silkscreen, monospace';
    rctx.textAlign = 'left';
    const labels = [
      ['TANK', '#ff727c', 26],
      ['PINK 3-BURST', '#ff82cc', 68],
      ['TNT WALKER', '#ffd254', 112],
      ['SPIDER', '#c88cff', 156],
      ['ANT SWARM', '#ff9468', 198],
    ];
    for (const [txt, col, y] of labels) {
      rctx.fillStyle = col;
      rctx.fillText(txt, 62, y);
    }
  }

  // =========================================================================
  // HUD DOM SYNC
  // =========================================================================
  function updateHudDom() {
    const p = G.player;
    if (!p) return;

    const ptx = Math.floor(p.x / TILE);
    const pty = Math.floor(p.y / TILE);
    el.hudCoords.textContent = `X: ${ptx}  Y: ${pty}`;
    const room = maze.getRoomAtTile(ptx, pty);
    el.hudRoom.textContent = room ? room.name : 'CORRIDOR';

    const hpPct = Math.max(0, Math.min(100, (p.hp / p.maxHp) * 100));
    el.hudHp.textContent = `${Math.ceil(p.hp)} / ${p.maxHp}`;
    el.hudHpFill.style.width = `${hpPct}%`;
    el.hudHpFill.classList.toggle('low', p.hp <= 30);

    const dashPct = Math.max(0, Math.min(100, (1 - p.dashCd / p.dashMaxCd) * 100));
    el.hudDashFill.style.width = `${dashPct}%`;

    el.hudScore.textContent = String(G.score);
    el.hudBest.textContent = String(save.bestScore);
    el.hudKillsTank.textContent = String(G.kills.tank);
    el.hudKillsPink.textContent = String(G.kills.pinkTank);
    el.hudKillsTnt.textContent = String(G.kills.tnt);
    el.hudKillsSpider.textContent = String(G.kills.spider);
    el.hudKillsAnt.textContent = String(G.kills.ant);

    if (G.debugOpen) {
      el.dbgStats.textContent = `E:${G.enemies.length} P:${G.props.length} NET:${1 + G.peers.size}${isWorldHost() ? '★' : ''}`;
    }
    if (G.killfeedItems.length > 0) renderKillfeed();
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
      updateNetworkTick(rawDt);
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
      updateEnemyDirector(rawDt);
      updateEnemies(rawDt);
      updateProps(rawDt);
      updateBulletsAndPickups(rawDt);
      destruction.update(rawDt);
      updateNetworkTick(rawDt);

      const p = G.player;
      const lookX = ((G.mouseX / VIEW_W) - 0.5) * 34;
      const lookY = ((G.mouseY / VIEW_H) - 0.5) * 26;
      const targetCamX = p.x - VIEW_W * 0.5 + lookX;
      const targetCamY = p.y - VIEW_H * 0.5 + lookY;
      const camLerp = Math.min(1, rawDt * 8.5);
      G.camX += (targetCamX - G.camX) * camLerp;
      G.camY += (targetCamY - G.camY) * camLerp;

      updateHudDom();
    } else if (G.mode === 'gameover') {
      destruction.update(rawDt);
      updateBulletsAndPickups(rawDt);
      updateNetworkTick(rawDt);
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
    // Allow typing callsign smoothly on Title Screen
    if (document.activeElement === el.inputCallsign) {
      if (ev.code === 'Enter') { SFX.unlock(); SFX.uiDeploy(); joinGlobalGame(); }
      return;
    }

    if (ev.code === 'Tab' && G.mode === 'playing') {
      ev.preventDefault();
      G.showTabMap = !G.showTabMap;
      SFX.uiClick();
      return;
    }

    G.keys[ev.code] = true;
    SFX.unlock();

    if (ev.code === 'ShiftLeft' || ev.code === 'ShiftRight') {
      if (G.mode === 'playing') triggerPlayerDash();
    } else if (ev.code === 'Backquote') {
      ev.preventDefault();
      toggleDebugConsole();
    } else if (ev.code === 'KeyP' || ev.code === 'Escape') {
      if (G.debugOpen) { toggleDebugConsole(); return; }
      if (G.mode === 'playing' || G.mode === 'paused') togglePause();
    } else if (ev.code === 'KeyK') {
      toggleLampMode();
    } else if (ev.code === 'KeyM') {
      toggleMute();
    } else if (ev.code === 'KeyY' && G.pendingInvite) {
      acceptTeamInvite();
    } else if (ev.code === 'KeyN' && G.pendingInvite) {
      declineTeamInvite();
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

  el.volumeSlider.addEventListener('input', (e) => { SFX.setVolume(Number(e.target.value) / 100); syncAudioUi(); });
  el.pauseVolumeSlider.addEventListener('input', (e) => { SFX.setVolume(Number(e.target.value) / 100); syncAudioUi(); });

  el.btnLamp.addEventListener('click', (e) => { e.currentTarget.blur(); toggleLampMode(); });
  el.btnMute.addEventListener('click', (e) => { e.currentTarget.blur(); toggleMute(); });
  el.btnPause.addEventListener('click', (e) => { e.currentTarget.blur(); togglePause(); });
  el.btnTabMap.addEventListener('click', (e) => { e.currentTarget.blur(); G.showTabMap = !G.showTabMap; SFX.uiClick(); });
  el.btnLeaveServer.addEventListener('click', (e) => { e.currentTarget.blur(); SFX.uiClick(); showMenu(); });

  el.btnPlay.addEventListener('click', () => { SFX.unlock(); SFX.uiDeploy(); joinGlobalGame(); });
  el.btnResume.addEventListener('click', () => togglePause());
  el.btnOpenDebug.addEventListener('click', () => toggleDebugConsole());
  el.btnCloseDebug.addEventListener('click', () => toggleDebugConsole());
  el.btnPauseMenu.addEventListener('click', () => { SFX.uiClick(); showMenu(); });
  el.btnRetry.addEventListener('click', () => { SFX.uiDeploy(); respawnPlayer(); });
  el.btnGoMenu.addEventListener('click', () => { SFX.uiClick(); showMenu(); });
  el.btnTeamAccept.addEventListener('click', () => acceptTeamInvite());
  el.btnTeamDecline.addEventListener('click', () => declineTeamInvite());

  // Debug Console Actions
  const debugSpawnNear = (kind) => {
    const p = G.player;
    if (!p) return;
    const spot = maze.pickRandomOpenNear(p.x, p.y, 2, 4) || { x: p.x + 56, y: p.y };
    if (kind === 'antSwarm') {
      spawnAntSwarm(spot.x, spot.y, 6);
    } else {
      G.enemies.push(createEnemy(kind, spot.x, spot.y));
    }
    SFX.uiClick();
  };

  el.dbgResetAll.addEventListener('click', (e) => { e.currentTarget.blur(); resetAll(); });
  el.dbgSpawnTank.addEventListener('click', (e) => { e.currentTarget.blur(); debugSpawnNear('tank'); });
  el.dbgSpawnPink.addEventListener('click', (e) => { e.currentTarget.blur(); debugSpawnNear('pinkTank'); });
  el.dbgSpawnTnt.addEventListener('click', (e) => { e.currentTarget.blur(); debugSpawnNear('tnt'); });
  el.dbgSpawnSpider.addEventListener('click', (e) => { e.currentTarget.blur(); debugSpawnNear('spider'); });
  el.dbgSpawnAnts.addEventListener('click', (e) => { e.currentTarget.blur(); debugSpawnNear('antSwarm'); });
  el.dbgRevealMap.addEventListener('click', (e) => {
    e.currentTarget.blur();
    G.debugRevealAll = !G.debugRevealAll;
    el.dbgRevealMap.textContent = `Reveal Map: ${G.debugRevealAll ? 'ON' : 'OFF'}`;
    SFX.uiClick();
  });
  el.dbgGodMode.addEventListener('click', (e) => {
    e.currentTarget.blur();
    G.debugGodMode = !G.debugGodMode;
    el.dbgGodMode.textContent = `God Mode: ${G.debugGodMode ? 'ON' : 'OFF'}`;
    SFX.uiClick();
  });

  // Expose clean DevTools & Test API (including window.NM.resetAll()!)
  window.NM.resetAll = resetAll;
  window.NM.Game = {
    VERSION,
    G,
    maze,
    lighting,
    destruction,
    server,
    joinGlobalGame,
    resetAll,
    createEnemy,
    spawnAntSwarm,
    createProp,
    detonateTnt,
    detonateBarrel,
    sendTeamInvite,
    acceptTeamInvite,
    toggleDebugConsole,
  };

  // Boot
  SFX.init();
  syncAudioUi();
  bindServerEvents();
  renderSidebarIcons();
  showMenu();
  requestAnimationFrame(frame);
})();
