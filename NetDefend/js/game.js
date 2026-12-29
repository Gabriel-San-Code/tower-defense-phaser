const game = new Phaser.Game({
  type: Phaser.AUTO,
  width: GAME_CONFIG.width,
  height: GAME_CONFIG.height,
  parent: 'game-container',
  backgroundColor: '#111827',
  scene: { create, update }
});

let state;
let packetList = [];
let towerList = [];
let shotList = [];
let enemyShotList = [];
let occupiedCells = new Set();

let hoverCellRect;
let hoverRangeCircle;
let selectedRing;
let gameOverText;
let consumableFxGraphics;
let serverPos;

function create() {
  state = {
    bandwidth: GAME_CONFIG.startBandwidth,
    integrity: GAME_CONFIG.startIntegrity,
    maxIntegrity: GAME_CONFIG.startIntegrity,
    serverDefense: 0,
    wave: 1,
    waveSpawnsLeft: 0,
    waveAdvancing: false,
    bossWaveActive: false,
    bossSpawnedInWave: false,
    bossCountdown: 0,
    selectedTower: 'firewall',
    inspectedTower: null,
    paused: false,
    speedMult: 1,
    gameOver: false,
    serverUpgrades: { filter: 0, cap: 0, bounty: 0, hp: 0, def: 0 },
    consumables: {
      overclock_dmg: { level: 0, activeUntil: 0 },
      turbo_rate:    { level: 0, activeUntil: 0 },
      srv_patch:     { level: 0, activeUntil: 0, lastTick: 0 },
      srv_shield:    { level: 0, activeUntil: 0 }
    }
  };

  packetList = [];
  towerList = [];
  shotList = [];
  enemyShotList = [];
  occupiedCells = new Set();

  this.time.paused = false;
  this.time.timeScale = 1;

  drawGridAndRoute(this);
  consumableFxGraphics = this.add.graphics().setDepth(25);
  bindControlsAndButtons(this);
  bindServerUpgrades();
  renderConsumables();

  const ts = GAME_CONFIG.tileSize;
  hoverCellRect = this.add.rectangle(0, 0, ts - 2, ts - 2, 0x22c55e, 0.2)
    .setStrokeStyle(1.5, 0x22c55e, 0.85)
    .setVisible(false);

  hoverRangeCircle = this.add.circle(0, 0, 10, 0x38bdf8, 0.1)
    .setStrokeStyle(1, 0x38bdf8, 0.45)
    .setVisible(false);

  selectedRing = this.add.circle(0, 0, 21, 0xffffff, 0)
    .setStrokeStyle(2, 0xfacc15, 0.95)
    .setVisible(false);

  this.input.on('pointermove', (pointer) => {
    if (state.gameOver || state.paused) {
      hoverCellRect.setVisible(false);
      hoverRangeCircle.setVisible(false);
      return;
    }
    updateHoverPreview(pointer.x, pointer.y);
  });

  this.input.on('gameout', () => {
    hoverCellRect.setVisible(false);
    hoverRangeCircle.setVisible(false);
  });

  this.input.on('pointerdown', (pointer) => {
    if (state.gameOver || state.paused) return;
    handleBoardClick(this, pointer.x, pointer.y);
  });

  prepareWave(this, 1);

  this.time.addEvent({
    delay: GAME_CONFIG.spawnIntervalMs || 1150,
    loop: true,
    callback: () => {
      if (!state.gameOver && !state.paused && state.waveSpawnsLeft > 0) {
        spawnWavePacket(this);
      }
    }
  });

  gameOverText = this.add.text(
    GAME_CONFIG.width / 2,
    GAME_CONFIG.height / 2,
    'SERVIDOR COMPROMETIDO\nClique para reiniciar',
    {
      fontSize: '22px',
      fontStyle: 'bold',
      color: '#f87171',
      backgroundColor: '#090d16',
      padding: { x: 18, y: 12 },
      align: 'center'
    }
  )
    .setOrigin(0.5)
    .setInteractive({ useHandCursor: true })
    .setVisible(false)
    .setDepth(50);

  gameOverText.on('pointerdown', () => this.scene.restart());
  updateHud();
}

function update(time) {
  if (state.gameOver || state.paused) return;

  const dtScale = state.speedMult;
  processConsumableRegen(time);
  renderConsumableCanvasEffects(time);
  movePackets(dtScale);
  applyCommAura();
  processTowers(this, time);
  processSaboteurAttacks(this, time);
  moveShots(dtScale);
  moveEnemyShots(dtScale);
  checkWaveCompletion(this);
  updateHud();
}

function bindControlsAndButtons(scene) {
  const btnPause = document.getElementById('btn-pause');
  btnPause.textContent = 'Pausar';
  btnPause.classList.remove('active');
  btnPause.onclick = () => {
    if (state.gameOver) return;
    state.paused = !state.paused;
    scene.time.paused = state.paused;
    btnPause.textContent = state.paused ? 'Retomar' : 'Pausar';
    btnPause.classList.toggle('active', state.paused);
    if (state.paused) {
      hoverCellRect.setVisible(false);
      hoverRangeCircle.setVisible(false);
    }
    updateHud();
    renderConsumables();
  };

  const btnSpeed = document.getElementById('btn-speed');
  btnSpeed.textContent = 'Velocidade: 1x';
  btnSpeed.classList.remove('active');
  btnSpeed.onclick = () => {
    if (state.paused || state.gameOver) return;
    state.speedMult = state.speedMult === 1 ? 2 : 1;
    scene.time.timeScale = state.speedMult;
    btnSpeed.textContent = `Velocidade: ${state.speedMult}x`;
    btnSpeed.classList.toggle('active', state.speedMult === 2);
  };

  document.getElementById('btn-restart').onclick = () => scene.scene.restart();

  document.querySelectorAll('.tower-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tower === state.selectedTower);
    btn.onclick = () => {
      if (state.paused || state.gameOver) return;
      const clicked = btn.dataset.tower;
      if (state.selectedTower === clicked) {
        state.selectedTower = null;
        btn.classList.remove('active');
        hoverCellRect.setVisible(false);
        hoverRangeCircle.setVisible(false);
        return;
      }
      document.querySelectorAll('.tower-btn').forEach((b) => b.classList.remove('active'));
      btn.classList.add('active');
      state.selectedTower = clicked;
    };
  });
}

function drawGridAndRoute(scene) {
  const ts = GAME_CONFIG.tileSize;
  const g = scene.add.graphics();

  g.lineStyle(1, 0x1e293b, 0.85);
  for (let x = 0; x <= GAME_CONFIG.width; x += ts) {
    g.beginPath();
    g.moveTo(x, 0);
    g.lineTo(x, GAME_CONFIG.height);
    g.strokePath();
  }
  for (let y = 0; y <= GAME_CONFIG.height; y += ts) {
    g.beginPath();
    g.moveTo(0, y);
    g.lineTo(GAME_CONFIG.width, y);
    g.strokePath();
  }

  const pts = GAME_CONFIG.route;
  g.lineStyle(28, 0x334155, 1);
  g.beginPath();
  g.moveTo(pts[0].x, pts[0].y);
  for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
  g.strokePath();

  serverPos = pts[pts.length - 1];
  scene.add.rectangle(serverPos.x, serverPos.y, 46, 46, 0x0f766e).setStrokeStyle(2, 0x2dd4bf);
  scene.add.text(serverPos.x, serverPos.y, 'SRV', {
    fontSize: '12px',
    fontStyle: 'bold',
    color: '#f0fdfa'
  }).setOrigin(0.5);
}

function snapToGrid(x, y) {
  const ts = GAME_CONFIG.tileSize;
  const col = Math.floor(x / ts);
  const row = Math.floor(y / ts);
  if (col < 0 || row < 0 || col * ts >= GAME_CONFIG.width || row * ts >= GAME_CONFIG.height) {
    return null;
  }
  return {
    col,
    row,
    key: `${col},${row}`,
    centerX: col * ts + ts / 2,
    centerY: row * ts + ts / 2
  };
}

function isCellOnRoute(cx, cy) {
  const pts = GAME_CONFIG.route;
  const threshold = GAME_CONFIG.tileSize * 0.65;
  for (let i = 0; i < pts.length - 1; i++) {
    const seg = new Phaser.Geom.Line(pts[i].x, pts[i].y, pts[i + 1].x, pts[i + 1].y);
    const closest = Phaser.Geom.Line.GetNearestPoint(seg, { x: cx, y: cy });
    if (Phaser.Math.Distance.Between(cx, cy, closest.x, closest.y) < threshold) return true;
  }
  return false;
}

function getTowerCap() {
  return (GAME_CONFIG.baseTowerCap || 7) + state.serverUpgrades.cap * 2;
}

function canBuildAt(cell) {
  if (!cell) return false;
  if (occupiedCells.has(cell.key)) return false;
  if (isCellOnRoute(cell.centerX, cell.centerY)) return false;
  if (towerList.length >= getTowerCap()) return false;
  return true;
}

function updateHoverPreview(x, y) {
  if (!state.selectedTower || state.paused || state.gameOver) {
    hoverCellRect.setVisible(false);
    hoverRangeCircle.setVisible(false);
    return;
  }
  const cell = snapToGrid(x, y);
  if (!cell) {
    hoverCellRect.setVisible(false);
    hoverRangeCircle.setVisible(false);
    return;
  }

  const spec = TOWERS[state.selectedTower];
  const valid = canBuildAt(cell) && state.bandwidth >= spec.cost;

  hoverCellRect
    .setPosition(cell.centerX, cell.centerY)
    .setFillStyle(valid ? 0x22c55e : 0xef4444, 0.22)
    .setStrokeStyle(1.5, valid ? 0x22c55e : 0xef4444, 0.85)
    .setVisible(true);

  const r = spec.auraRadius > 0 ? spec.auraRadius : spec.range;
  hoverRangeCircle
    .setPosition(cell.centerX, cell.centerY)
    .setRadius(r)
    .setVisible(r > 0);
}

function handleBoardClick(scene, x, y) {
  if (state.paused || state.gameOver) return;
  const cell = snapToGrid(x, y);
  if (!cell) return;

  const existing = towerList.find((t) => t.active && t.cellKey === cell.key);
  if (existing) {
    inspectTower(existing);
    return;
  }

  if (!state.selectedTower) {
    inspectTower(null);
    return;
  }

  const spec = TOWERS[state.selectedTower];
  if (!canBuildAt(cell) || state.bandwidth < spec.cost) return;

  state.bandwidth -= spec.cost;
  occupiedCells.add(cell.key);

  const sprite = scene.add.rectangle(cell.centerX, cell.centerY, 28, 28, spec.color)
    .setStrokeStyle(2, 0xe5e7eb);

  const hpBg = scene.add.rectangle(cell.centerX, cell.centerY - 20, 28, 4, 0x1f2937);
  const hpFill = scene.add.rectangle(cell.centerX, cell.centerY - 20, 28, 4, 0x22c55e);

  sprite.spec = spec;
  sprite.typeKey = state.selectedTower;
  sprite.cellKey = cell.key;
  sprite.level = 0;
  sprite.invested = spec.cost;
  sprite.maxHp = spec.hp;
  sprite.hp = spec.hp;
  sprite.defense = spec.defense;
  sprite.range = spec.range;
  sprite.fireRate = spec.fireRate;
  sprite.damage = spec.damage;
  sprite.knowsLegit = false;
  sprite.lastShot = 0;
  sprite.hpBg = hpBg;
  sprite.hpFill = hpFill;

  towerList.push(sprite);
  inspectTower(sprite);
  updateHud();
}

function inspectTower(tower) {
  state.inspectedTower = tower && tower.active ? tower : null;
  if (!state.inspectedTower) {
    selectedRing.setVisible(false);
  } else {
    selectedRing.setPosition(tower.x, tower.y).setVisible(true);
  }
  renderInspector();
}

function renderInspector() {
  const t = state.inspectedTower;
  const info = document.getElementById('inspector-info');
  const btnUpg = document.getElementById('btn-upg');
  const btnRep = document.getElementById('btn-rep');
  const btnSell = document.getElementById('btn-sell');
  const blocked = state.paused || state.gameOver;

  if (!t || !t.active) {
    info.textContent = 'Clique em uma torre colocada para ver stats, upar (até Nv. 5), reparar ou vender.';
    btnUpg.style.display = 'none';
    btnRep.style.display = 'none';
    btnSell.style.display = 'none';
    return;
  }

  info.textContent =
    `${t.spec.name} (Nv.${t.level}/5) | HP: ${Math.ceil(t.hp)}/${t.maxHp} | Def: ${t.defense}` +
    (t.damage > 0 ? ` | Dano: ${t.damage} | Cad: ${t.fireRate}ms` : '');

  btnUpg.style.display = 'inline-block';
  btnRep.style.display = 'inline-block';
  btnSell.style.display = 'inline-block';

  const upgCost = Math.round(t.spec.cost * (0.8 + t.level * 0.5));
  btnUpg.textContent = t.level >= 5 ? 'Máx (5/5)' : `Upgrade (${upgCost})`;
  btnUpg.disabled = blocked || t.level >= 5 || state.bandwidth < upgCost;
  btnUpg.onclick = () => {
    if (blocked || t.level >= 5 || state.bandwidth < upgCost) return;
    state.bandwidth -= upgCost;
    t.invested += upgCost;
    t.level += 1;
    t.maxHp += 30;
    t.hp = Math.min(t.maxHp, t.hp + 30);
    t.defense += 2;
    if (t.damage > 0) {
      t.damage = Math.round(t.damage * 1.22);
      t.fireRate = Math.max(260, Math.round(t.fireRate * 0.91));
    }
    updateTowerHpBar(t);
    updateHud();
  };

  const missing = t.maxHp - t.hp;
  const repCost = Math.max(12, Math.ceil(missing * 0.3));
  btnRep.textContent = missing > 0 ? `Reparar (${repCost})` : 'HP Cheio';
  btnRep.disabled = blocked || missing <= 0 || state.bandwidth < repCost;
  btnRep.onclick = () => {
    if (blocked || missing <= 0 || state.bandwidth < repCost) return;
    state.bandwidth -= repCost;
    t.hp = t.maxHp;
    updateTowerHpBar(t);
    updateHud();
  };

  const refund = Math.round(t.invested * 0.6);
  btnSell.textContent = `Vender (+${refund})`;
  btnSell.disabled = blocked;
  btnSell.onclick = () => {
    if (blocked) return;
    state.bandwidth += refund;
    destroyTower(t);
    inspectTower(null);
    updateHud();
  };
}

function updateTowerHpBar(t) {
  if (!t.active) return;
  const ratio = Math.max(0, t.hp / t.maxHp);
  t.hpFill.width = 28 * ratio;
  t.hpFill.fillColor = ratio > 0.5 ? 0x22c55e : ratio > 0.25 ? 0xfacc15 : 0xef4444;
}

function destroyTower(t) {
  occupiedCells.delete(t.cellKey);
  const idx = towerList.indexOf(t);
  if (idx !== -1) towerList.splice(idx, 1);
  if (t.hpBg) t.hpBg.destroy();
  if (t.hpFill) t.hpFill.destroy();
  if (t.active) t.destroy();
}

function prepareWave(scene, waveNum) {
  state.wave = waveNum;
  state.waveAdvancing = false;
  state.bossWaveActive = waveNum % 5 === 0;
  state.bossSpawnedInWave = false;

  const badge = document.getElementById('hud-boss');

  if (state.bossWaveActive) {
    const bossTier = waveNum / 5;
    const swarmCount = 9 + bossTier * 5;
    state.waveSpawnsLeft = swarmCount + 1;
    state.bossCountdown = 7;

    badge.style.display = 'inline-block';
    badge.textContent = `ENXAME (${swarmCount}) + BOSS EM ${state.bossCountdown}s`;

    const timer = scene.time.addEvent({
      delay: 1000,
      repeat: state.bossCountdown - 1,
      callback: () => {
        if (state.gameOver) {
          timer.remove();
          return;
        }
        state.bossCountdown -= 1;
        if (state.bossCountdown > 0) {
          badge.textContent = `BOSS EM ${state.bossCountdown}s`;
        } else {
          badge.textContent = `BOSS ATIVO (Tier ${bossTier})`;
          if (!state.bossSpawnedInWave) {
            state.bossSpawnedInWave = true;
            spawnPacketByType(scene, 'boss_leviathan', 1 + (bossTier - 1) * 0.65);
            state.waveSpawnsLeft = Math.max(0, state.waveSpawnsLeft - 1);
          }
        }
      }
    });
  } else {
    badge.style.display = 'none';
    state.waveSpawnsLeft = 8 + waveNum * 3;
  }
}

function spawnWavePacket(scene) {
  if (state.waveSpawnsLeft <= 0) return;

  if (state.bossWaveActive) {
    const bossTier = state.wave / 5;
    if (state.waveSpawnsLeft === 1 && !state.bossSpawnedInWave) {
      state.bossCountdown = 0;
      state.bossSpawnedInWave = true;
      state.waveSpawnsLeft = 0;
      spawnPacketByType(scene, 'boss_leviathan', 1 + (bossTier - 1) * 0.65);
      return;
    }
    state.waveSpawnsLeft -= 1;
    const key = Phaser.Utils.Array.GetRandom(['ddos', 'saboteur', 'trojan']);
    spawnPacketByType(scene, key, 1 + bossTier * 0.3);
    return;
  }

  state.waveSpawnsLeft -= 1;
  const pool = ['http_legit', 'ddos', 'trojan'];
  if (state.wave >= 2) pool.push('saboteur', 'ddos');
  if (state.wave >= 3) pool.push('ransomware', 'saboteur', 'trojan');

  const key = Phaser.Utils.Array.GetRandom(pool);
  spawnPacketByType(scene, key, 1 + (state.wave - 1) * 0.18);
}

function checkWaveCompletion(scene) {
  if (state.waveAdvancing) return;
  const allSpawned = state.waveSpawnsLeft <= 0;
  const bossReady = !state.bossWaveActive || state.bossSpawnedInWave;
  const threatsAlive = packetList.some((p) => p.active && p.hp > 0 && !p.spec.isLegitimate);

  if (allSpawned && bossReady && !threatsAlive) {
    state.waveAdvancing = true;
    const nextWave = state.wave + 1;
    scene.time.delayedCall(GAME_CONFIG.waveClearDelayMs || 1800, () => {
      if (!state.gameOver) prepareWave(scene, nextWave);
    });
  }
}

function spawnPacketByType(scene, key, mult) {
  const spec = PACKETS[key];
  const start = GAME_CONFIG.route[0];
  const color = spec.masked ? spec.disguiseColor : spec.color;

  const sprite = scene.add.circle(start.x, start.y, spec.radius, color)
    .setStrokeStyle(spec.isBoss ? 3 : 2, 0xffffff, 0.45);

  sprite.spec = spec;
  sprite.revealed = !spec.masked;
  sprite.hp = spec.isLegitimate ? spec.hp : Math.round(spec.hp * mult);
  sprite.speed = spec.speed;
  sprite.wpIndex = 1;
  sprite.lastTowerAttack = 0;

  packetList.push(sprite);
}

function renderConsumableCanvasEffects(time) {
  consumableFxGraphics.clear();
  const now = performance.now();

  if (now < state.consumables.overclock_dmg.activeUntil) {
    const r = 18 + Math.sin(time * 0.012) * 3;
    consumableFxGraphics.lineStyle(2, 0xf97316, 0.8);
    for (const t of towerList) {
      if (t.active && t.damage > 0) consumableFxGraphics.strokeCircle(t.x, t.y, r);
    }
  }

  if (now < state.consumables.turbo_rate.activeUntil) {
    const rot = time * 0.008;
    consumableFxGraphics.lineStyle(2, 0x38bdf8, 0.85);
    for (const t of towerList) {
      if (!t.active || t.damage <= 0) continue;
      consumableFxGraphics.beginPath();
      consumableFxGraphics.arc(t.x, t.y, 23, rot, rot + Math.PI * 0.85);
      consumableFxGraphics.strokePath();
    }
  }

  if (now < state.consumables.srv_patch.activeUntil && serverPos) {
    const r = 34 + Math.sin(time * 0.008) * 4;
    consumableFxGraphics.lineStyle(2.5, 0x4ade80, 0.85);
    consumableFxGraphics.strokeCircle(serverPos.x, serverPos.y, r);
    consumableFxGraphics.lineBetween(serverPos.x - 8, serverPos.y, serverPos.x + 8, serverPos.y);
    consumableFxGraphics.lineBetween(serverPos.x, serverPos.y - 8, serverPos.x, serverPos.y + 8);
  }

  if (now < state.consumables.srv_shield.activeUntil && serverPos) {
    consumableFxGraphics.lineStyle(3, 0x60a5fa, 0.9);
    consumableFxGraphics.strokeRect(serverPos.x - 30, serverPos.y - 30, 60, 60);
  }
}

function applyCommAura() {
  const comms = towerList.filter((t) => t.active && t.typeKey === 'comm');
  for (const t of towerList) {
    if (!t.active) continue;
    t.knowsLegit = state.serverUpgrades.filter > 0;
    if (!t.knowsLegit) {
      for (const cm of comms) {
        if (Phaser.Math.Distance.Between(t.x, t.y, cm.x, cm.y) <= cm.spec.auraRadius) {
          t.knowsLegit = true;
          break;
        }
      }
    }
  }
}

function processConsumableRegen(time) {
  const patch = state.consumables.srv_patch;
  if (performance.now() < patch.activeUntil && time - patch.lastTick >= 1000) {
    patch.lastTick = time;
    state.integrity = Math.min(state.maxIntegrity, state.integrity + 2);
  }
}

function getEffectiveServerDefense() {
  const shield = performance.now() < state.consumables.srv_shield.activeUntil ? 15 : 0;
  return state.serverDefense + shield;
}

function processTowers(scene, time) {
  const now = performance.now();
  const dmgMult = now < state.consumables.overclock_dmg.activeUntil ? 1.45 : 1;
  const rateMult = now < state.consumables.turbo_rate.activeUntil ? 0.65 : 1;

  for (const t of towerList) {
    if (!t.active) continue;

    const scanRadius = t.spec.auraRadius > 0 ? t.spec.auraRadius : t.range;
    if (t.spec.canReveal && scanRadius > 0) {
      for (const p of packetList) {
        if (p.active && !p.revealed && Phaser.Math.Distance.Between(t.x, t.y, p.x, p.y) <= scanRadius) {
          p.revealed = true;
          p.setFillStyle(p.spec.color);
        }
      }
    }

    const effRate = t.fireRate * rateMult;
    if (t.damage <= 0 || time - t.lastShot < effRate) continue;

    let target = null;
    let bestDist = t.range;

    for (const p of packetList) {
      if (!p.active || p.hp <= 0) continue;
      if (t.knowsLegit && p.spec.isLegitimate) continue;

      const d = Phaser.Math.Distance.Between(t.x, t.y, p.x, p.y);
      if (d <= bestDist) {
        bestDist = d;
        target = p;
      }
    }

    if (target) {
      t.lastShot = time;
      const shot = scene.add.circle(t.x, t.y, 4, t.spec.color);
      shot.target = target;
      shot.damage = t.damage * dmgMult;
      shot.speed = 8;
      shotList.push(shot);
    }
  }
}

function processSaboteurAttacks(scene, time) {
  for (const p of packetList) {
    if (!p.active || p.hp <= 0 || !p.spec.attacksTowers) continue;
    if (time - p.lastTowerAttack < p.spec.towerAttackRate) continue;

    let nearest = null;
    let bestDist = p.spec.towerAttackRange;

    for (const t of towerList) {
      if (!t.active) continue;
      const d = Phaser.Math.Distance.Between(p.x, p.y, t.x, t.y);
      if (d <= bestDist) {
        bestDist = d;
        nearest = t;
      }
    }

    if (nearest) {
      p.lastTowerAttack = time;
      const eShot = scene.add.circle(p.x, p.y, 4, 0xf97316);
      eShot.target = nearest;
      eShot.damage = p.spec.towerDamage;
      eShot.speed = 5.5;
      enemyShotList.push(eShot);
    }
  }
}

function moveShots(dtScale) {
  for (let i = shotList.length - 1; i >= 0; i--) {
    const s = shotList[i];
    if (!s.target || !s.target.active || s.target.hp <= 0) {
      s.destroy();
      shotList.splice(i, 1);
      continue;
    }

    const angle = Phaser.Math.Angle.Between(s.x, s.y, s.target.x, s.target.y);
    s.x += Math.cos(angle) * s.speed * dtScale;
    s.y += Math.sin(angle) * s.speed * dtScale;

    if (Phaser.Math.Distance.Between(s.x, s.y, s.target.x, s.target.y) < 10) {
      hitPacket(s.target, s);
      s.destroy();
      shotList.splice(i, 1);
    }
  }
}

function moveEnemyShots(dtScale) {
  for (let i = enemyShotList.length - 1; i >= 0; i--) {
    const s = enemyShotList[i];
    if (!s.target || !s.target.active || s.target.hp <= 0) {
      s.destroy();
      enemyShotList.splice(i, 1);
      continue;
    }

    const angle = Phaser.Math.Angle.Between(s.x, s.y, s.target.x, s.target.y);
    s.x += Math.cos(angle) * s.speed * dtScale;
    s.y += Math.sin(angle) * s.speed * dtScale;

    if (Phaser.Math.Distance.Between(s.x, s.y, s.target.x, s.target.y) < 12) {
      const t = s.target;
      const mitigated = Math.max(3, s.damage - t.defense);
      t.hp -= mitigated;
      updateTowerHpBar(t);

      if (t.hp <= 0) {
        if (state.inspectedTower === t) inspectTower(null);
        destroyTower(t);
      }
      s.destroy();
      enemyShotList.splice(i, 1);
      updateHud();
    }
  }
}

function hitPacket(p, shot) {
  p.hp -= shot.damage;
  if (p.hp <= 0) {
    if (p.spec.isLegitimate) {
      state.bandwidth = Math.max(0, state.bandwidth + p.spec.bandwidthOnError);
    } else {
      const mult = 1 + state.serverUpgrades.bounty * 0.15;
      state.bandwidth += Math.max(2, Math.round(p.spec.bandwidthReward * mult));
    }
    const idx = packetList.indexOf(p);
    if (idx !== -1) packetList.splice(idx, 1);
    if (p.active) p.destroy();
    updateHud();
  }
}

function movePackets(dtScale) {
  for (let i = packetList.length - 1; i >= 0; i--) {
    const p = packetList[i];
    if (!p.active || p.hp <= 0) continue;

    const wp = GAME_CONFIG.route[p.wpIndex];
    if (!wp) continue;

    const angle = Phaser.Math.Angle.Between(p.x, p.y, wp.x, wp.y);
    p.x += Math.cos(angle) * p.speed * dtScale;
    p.y += Math.sin(angle) * p.speed * dtScale;

    if (Phaser.Math.Distance.Between(p.x, p.y, wp.x, wp.y) < 4) {
      p.wpIndex += 1;

      if (p.wpIndex >= GAME_CONFIG.route.length) {
        if (p.spec.isLegitimate) {
          state.bandwidth += p.spec.bandwidthOnServer;
        } else {
          const dmg = Math.max(3, p.spec.serverDamage - getEffectiveServerDefense());
          state.integrity = Math.max(0, state.integrity - dmg);
        }

        p.destroy();
        packetList.splice(i, 1);
        updateHud();

        if (state.integrity <= 0) {
          state.gameOver = true;
          consumableFxGraphics.clear();
          gameOverText.setVisible(true);
          renderConsumables();
          return;
        }
      }
    }
  }
}

function bindServerUpgrades() {
  document.getElementById('btn-srv-filter').onclick = () => {
    if (state.paused || state.gameOver || state.serverUpgrades.filter >= 1 || state.bandwidth < 190) return;
    state.bandwidth -= 190;
    state.serverUpgrades.filter = 1;
    updateHud();
  };

  document.getElementById('btn-srv-cap').onclick = () => {
    const lv = state.serverUpgrades.cap;
    const cost = 95 + lv * 50;
    if (state.paused || state.gameOver || lv >= 5 || state.bandwidth < cost) return;
    state.bandwidth -= cost;
    state.serverUpgrades.cap += 1;
    updateHud();
  };

  document.getElementById('btn-srv-bounty').onclick = () => {
    const lv = state.serverUpgrades.bounty;
    const cost = 90 + lv * 45;
    if (state.paused || state.gameOver || lv >= 5 || state.bandwidth < cost) return;
    state.bandwidth -= cost;
    state.serverUpgrades.bounty += 1;
    updateHud();
  };

  document.getElementById('btn-srv-hp').onclick = () => {
    const lv = state.serverUpgrades.hp;
    const cost = 90 + lv * 45;
    if (state.paused || state.gameOver || lv >= 5 || state.bandwidth < cost) return;
    state.bandwidth -= cost;
    state.serverUpgrades.hp += 1;
    state.maxIntegrity += 25;
    state.integrity = Math.min(state.maxIntegrity, state.integrity + 25);
    updateHud();
  };

  document.getElementById('btn-srv-def').onclick = () => {
    const lv = state.serverUpgrades.def;
    const cost = 90 + lv * 45;
    if (state.paused || state.gameOver || lv >= 5 || state.bandwidth < cost) return;
    state.bandwidth -= cost;
    state.serverUpgrades.def += 1;
    state.serverDefense += 3;
    updateHud();
  };
}

function renderConsumables() {
  const box = document.getElementById('consumables-bar');
  box.innerHTML = '';

  Object.entries(CONSUMABLES_CONFIG).forEach(([key, cfg]) => {
    const card = document.createElement('div');
    card.className = 'cons-box';
    card.innerHTML = `
      <strong id="cons-title-${key}"></strong>
      <small>${cfg.desc}</small>
      <button type="button" id="use-${key}"></button>
      <button type="button" id="upg-${key}"></button>
    `;
    box.appendChild(card);

    const btnUse = card.querySelector(`#use-${key}`);
    btnUse.addEventListener('click', () => {
      const blocked = state.paused || state.gameOver;
      const c = state.consumables[key];
      const dur = 10 + c.level * 4;
      if (blocked || state.bandwidth < cfg.useCost) return;

      state.bandwidth -= cfg.useCost;
      c.activeUntil = performance.now() + dur * 1000;
      if (key === 'srv_patch') {
        state.integrity = Math.min(state.maxIntegrity, state.integrity + 20);
      }
      updateHud();
    });

    const btnUpg = card.querySelector(`#upg-${key}`);
    btnUpg.addEventListener('click', () => {
      const blocked = state.paused || state.gameOver;
      const c = state.consumables[key];
      const upgCost = cfg.upgBaseCost + c.level * 40;
      if (blocked || c.level >= 5 || state.bandwidth < upgCost) return;

      state.bandwidth -= upgCost;
      c.level += 1;
      updateHud();
    });
  });

  updateConsumablesHud();
}

function updateConsumablesHud() {
  const blocked = state.paused || state.gameOver;
  const now = performance.now();

  Object.entries(CONSUMABLES_CONFIG).forEach(([key, cfg]) => {
    const c = state.consumables[key];
    const dur = 10 + c.level * 4;
    const upgCost = cfg.upgBaseCost + c.level * 40;
    const remainingSec = Math.max(0, Math.ceil((c.activeUntil - now) / 1000));

    const titleEl = document.getElementById(`cons-title-${key}`);
    const btnUse = document.getElementById(`use-${key}`);
    const btnUpg = document.getElementById(`upg-${key}`);
    if (!titleEl || !btnUse || !btnUpg) return;

    titleEl.textContent = `${cfg.name} (Nv.${c.level}/5 • ${dur}s)`;
    btnUse.textContent = remainingSec > 0 ? `Ativo (${remainingSec}s)` : `Usar (${cfg.useCost})`;
    btnUse.disabled = blocked || state.bandwidth < cfg.useCost;

    btnUpg.textContent = c.level >= 5 ? 'Máx' : `+4s (${upgCost})`;
    btnUpg.disabled = blocked || c.level >= 5 || state.bandwidth < upgCost;
  });
}

function updateHud() {
  const blocked = state.paused || state.gameOver;
  const u = state.serverUpgrades;

  document.getElementById('hud-bandwidth').textContent = `Banda: ${state.bandwidth} MB/s`;
  document.getElementById('hud-integrity').textContent = `Servidor: ${state.integrity} / ${state.maxIntegrity} HP`;
  document.getElementById('hud-def').textContent = `Defesa SRV: ${getEffectiveServerDefense()}`;
  document.getElementById('hud-towers').textContent = `Torres: ${towerList.length} / ${getTowerCap()}`;
  document.getElementById('hud-wave').textContent = `Onda: ${state.wave}`;

  const btnFilter = document.getElementById('btn-srv-filter');
  btnFilter.textContent = u.filter >= 1 ? 'Filtro: Ativo' : 'Filtro Global (580)';
  btnFilter.disabled = blocked || u.filter >= 1 || state.bandwidth < 580;

  const capCost = 95 + u.cap * 50;
  const btnCap = document.getElementById('btn-srv-cap');
  btnCap.textContent = u.cap >= 5 ? 'Limite: Máx' : `+2 Torres (${capCost})`;
  btnCap.disabled = blocked || u.cap >= 5 || state.bandwidth < capCost;

  const bountyCost = 90 + u.bounty * 45;
  const btnBounty = document.getElementById('btn-srv-bounty');
  btnBounty.textContent = u.bounty >= 5 ? 'Abate: Máx' : `+15% Abate (${bountyCost})`;
  btnBounty.disabled = blocked || u.bounty >= 5 || state.bandwidth < bountyCost;

  const hpCost = 90 + u.hp * 45;
  const btnHp = document.getElementById('btn-srv-hp');
  btnHp.textContent = u.hp >= 5 ? 'HP SRV: Máx' : `+25 HP SRV (${hpCost})`;
  btnHp.disabled = blocked || u.hp >= 5 || state.bandwidth < hpCost;

  const defCost = 90 + u.def * 45;
  const btnDef = document.getElementById('btn-srv-def');
  btnDef.textContent = u.def >= 5 ? 'Def SRV: Máx' : `+3 Def SRV (${defCost})`;
  btnDef.disabled = blocked || u.def >= 5 || state.bandwidth < defCost;

  updateConsumablesHud();
  if (state.inspectedTower) renderInspector();
}