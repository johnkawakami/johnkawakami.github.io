/* ===== MAIN GAME LOOP & RENDERING ===== */

/** @type {number} Timestamp of last frame in ms */
let lastTime = 0;
/** @type {number} Accumulator for periodic HUD refresh */
let hudTimer = 0;
/** @type {{ row: number, col: number, timer: number }[]} Recently burned buildings with countdown timers */
let burnedBuildings = [];
const BURNED_FLAME_DURATION = 10; // seconds the flame animation plays
/** @type {boolean} Game paused — updates frozen, rendering continues */
let gamePaused = false;

/** Toggle game pause. Freezes all entity updates while keeping render active. */
function togglePause() {
  if (gameOver || !gameRunning) return;
  gamePaused = !gamePaused;
  if (gamePaused) {
    showOverlay('pause');
  } else {
    hideOverlay();
  }
}

document.addEventListener('keydown', e => {
  if (e.key === 'Escape') {
    // If a dismissible overlay is shown, close it; otherwise toggle pause
    if (_currentOverlayType && _currentOverlayType !== 'pause') {
      hideOverlay();
    } else {
      togglePause();
    }
  }
});

/** Draw only the visible portion of the tile map (viewport culling) */
function renderMap() {
  const sc = Math.max(0, Math.floor(camera.x / TILE_SIZE));
  const ec = Math.min(MAP_COLS - 1, Math.ceil((camera.x + canvas.width) / TILE_SIZE));
  const sr = Math.max(0, Math.floor(camera.y / TILE_SIZE));
  const er = Math.min(MAP_ROWS - 1, Math.ceil((camera.y + canvas.height) / TILE_SIZE));

  for (let r = sr; r <= er; r++)
    for (let c = sc; c <= ec; c++)
      drawTile(worldMap[r][c], c * TILE_SIZE - camera.x, r * TILE_SIZE - camera.y, TILE_SIZE);
}

/** Draw the compass rose in the top-right corner */
function drawCompass() {
  const cx = canvas.width - 50, cy = 60, r = 20;
  ctx.save();
  ctx.globalAlpha = 0.7;
  ctx.fillStyle = 'rgba(10,10,18,0.6)';
  ctx.beginPath(); ctx.arc(cx, cy, r + 4, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ff4444';
  ctx.beginPath(); ctx.moveTo(cx, cy - r); ctx.lineTo(cx - 5, cy - 3); ctx.lineTo(cx + 5, cy - 3); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#aaa';
  ctx.beginPath(); ctx.moveTo(cx, cy + r); ctx.lineTo(cx - 5, cy + 3); ctx.lineTo(cx + 5, cy + 3); ctx.closePath(); ctx.fill();
  ctx.fillStyle = '#ff4444';
  ctx.font = 'bold 10px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('N', cx, cy - r - 5);
  ctx.restore();
}

/** Draw radial vignette overlay for atmospheric lighting */
function drawLighting() {
  const g = ctx.createRadialGradient(canvas.width/2, canvas.height/2, canvas.width*0.2, canvas.width/2, canvas.height/2, canvas.width*0.7);
  g.addColorStop(0, 'rgba(0,0,0,0)');
  g.addColorStop(1, 'rgba(0,0,0,0.3)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

/**
 * Draw the day/night sky overlay. At deep night the map is fully obscured;
 * during dawn/dusk a smooth dimming lets terrain peek through.
 */
function drawDayNightOverlay() {
  const alpha = getNightOverlayAlpha();
  if (alpha < 0.005) return;

  // Above ~85% darkness, clamp to full opaque — no map bleed-through at night
  const effectiveAlpha = alpha >= CFG.nightDarknessAlpha * 0.85 ? 1 : alpha;
  ctx.fillStyle = `rgba(2, 5, 28, ${effectiveAlpha})`;
  ctx.fillRect(0, 0, canvas.width, canvas.height);
}

/**
 * Draw safehouse glows on top of the night overlay so they shine like stars
 * against the dark sky. Brightness scales with how dark it is — barely visible
 * at noon, brilliant at midnight.
 */
function drawSafeHouseGlows() {
  const nightAlpha = getNightIntensity(); // 0..1 where 1 = midnight
  if (nightAlpha < 0.05) return; // skip during full daylight

  const now = Date.now();
  safeHousePositions.forEach(sh => {
    const px = sh.col * TILE_SIZE - camera.x + TILE_SIZE / 2;
    const py = sh.row * TILE_SIZE - camera.y + TILE_SIZE / 2;

    // Skip if off-screen
    if (px < -60 || px > canvas.width + 60 || py < -60 || py > canvas.height + 60) return;

    // Pulsing intensity tied to night darkness
    const pulse = 0.7 + Math.sin(now * 0.004 + sh.col * 3.7 + sh.row * 2.1) * 0.3;
    const brightness = nightAlpha * pulse;

    // Outer soft glow
    const gradient = ctx.createRadialGradient(px, py, 0, px, py, 35);
    gradient.addColorStop(0, `rgba(180, 255, 160, ${brightness * 0.6})`);
    gradient.addColorStop(0.4, `rgba(120, 255, 140, ${brightness * 0.25})`);
    gradient.addColorStop(1, `rgba(80, 200, 100, 0)`);
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(px, py, 35, 0, Math.PI * 2);
    ctx.fill();

    // Inner bright core — the "star" itself
    const coreGrad = ctx.createRadialGradient(px, py, 0, px, py, 8);
    coreGrad.addColorStop(0, `rgba(255, 255, 240, ${brightness * 0.95})`);
    coreGrad.addColorStop(0.5, `rgba(200, 255, 180, ${brightness * 0.5})`);
    coreGrad.addColorStop(1, `rgba(140, 255, 120, 0)`);
    ctx.fillStyle = coreGrad;
    ctx.beginPath();
    ctx.arc(px, py, 8, 0, Math.PI * 2);
    ctx.fill();
  });
}

/**
 * Draw animated flames on top of recently burned buildings.
 * Timers tick down each frame; expired entries are pruned.
 */
function drawBurnedFlames(dt) {
  for (let i = burnedBuildings.length - 1; i >= 0; i--) {
    const b = burnedBuildings[i];
    b.timer -= dt;
    if (b.timer <= 0) {
      burnedBuildings.splice(i, 1);
      continue;
    }

    const px = b.col * TILE_SIZE - camera.x + TILE_SIZE / 2;
    const py = b.row * TILE_SIZE - camera.y + TILE_SIZE / 2;

    // Skip if off-screen
    if (px < -50 || px > canvas.width + 50 || py < -80 || py > canvas.height + 50) continue;

    const t = Date.now() * 0.01;
    const fadeRatio = Math.min(1, b.timer / 2); // full brightness first 8s, fade last 2s

    // Flickering orange glow around the ruins
    const flickerSize = 28 + Math.sin(t * 3.7 + b.col) * 6;
    const glowGrad = ctx.createRadialGradient(px, py - 5, 0, px, py - 5, flickerSize);
    glowGrad.addColorStop(0, `rgba(255, 140, 20, ${0.35 * fadeRatio})`);
    glowGrad.addColorStop(0.5, `rgba(255, 80, 10, ${0.15 * fadeRatio})`);
    glowGrad.addColorStop(1, `rgba(200, 40, 0, 0)`);
    ctx.fillStyle = glowGrad;
    ctx.beginPath();
    ctx.arc(px, py - 5, flickerSize, 0, Math.PI * 2);
    ctx.fill();

    // Flame emoji centered above the tile, wobbling
    ctx.save();
    ctx.globalAlpha = fadeRatio;
    ctx.font = '22px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const wobble = Math.sin(t * 5 + b.row * 2) * 3;
    const rise = Math.abs(Math.sin(t * 3)) * 4;
    ctx.fillText('🔥', px + wobble, py - 14 - rise);
    ctx.restore();
  }
}

/** Draw a small sun or moon icon near the compass to show time of day */
function drawSunMoonIndicator() {
  const cx = canvas.width - 50;
  const cy = 95;
  const alpha = getNightIntensity(); // 0..1 where 1 = midnight

  ctx.save();
  ctx.globalAlpha = 0.75;

  // Sun arc (visible during day, fades at night)
  const sunAlpha = Math.max(0, 1 - alpha);
  if (sunAlpha > 0.01) {
    ctx.globalAlpha = 0.75 * sunAlpha;
    ctx.strokeStyle = '#ffcc33';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(cx, cy, 10, Math.PI, 0);
    ctx.stroke();
    ctx.fillStyle = '#ffee66';
    ctx.beginPath();
    ctx.arc(cx, cy, 6, 0, Math.PI * 2);
    ctx.fill();
  }

  // Moon crescent (visible at night, fades during day)
  const moonAlpha = alpha;
  if (moonAlpha > 0.01) {
    ctx.globalAlpha = 0.75 * moonAlpha;
    ctx.fillStyle = '#ddeeff';
    ctx.beginPath();
    ctx.arc(cx, cy, 7, 0, Math.PI * 2);
    ctx.fill();
    // Cut out crescent with background-colored circle
    ctx.globalCompositeOperation = 'destination-out';
    ctx.beginPath();
    ctx.arc(cx + 3, cy - 2, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
  }

  ctx.restore();
}

/** Full render pass: map tiles, entities, particles, UI overlays */
function render() {
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  renderMap();

  runners.forEach(r => {
    if (r.state === RUNNER_STATE.CAUGHT || r.state === RUNNER_STATE.FREED) return;
    const rx = r.tileX * TILE_SIZE - camera.x + TILE_SIZE/2;
    const ry = r.tileY * TILE_SIZE - camera.y + TILE_SIZE/2;
    if (rx > -TILE_SIZE && rx < canvas.width + TILE_SIZE && ry > -TILE_SIZE && ry < canvas.height + TILE_SIZE) {
      let mode = 'cautious';
      if (r.isFleeing) mode = 'fleeing';
      else if (r.isScanning) mode = 'scanning';
      else if (r.isDashing) mode = 'dashing';
      drawRunnerSprite(rx, ry, animFrame + r.animOffset, mode, r.state === RUNNER_STATE.HIDING);
    }
  });

  if (jailPosition) {
    const jailed = runners.filter(r => r.state === RUNNER_STATE.CAUGHT);
    jailed.forEach((r, i) => {
      const offsetX = (i % 5 - 2) * 10;
      const offsetY = Math.floor(i / 5) * 10;
      const jx = jailPosition.col * TILE_SIZE - camera.x + TILE_SIZE/2 + offsetX;
      const jy = jailPosition.row * TILE_SIZE - camera.y + TILE_SIZE/2 + offsetY;
      if (jx > -TILE_SIZE && jx < canvas.width + TILE_SIZE && jy > -TILE_SIZE && jy < canvas.height + TILE_SIZE) {
        ctx.globalAlpha = 0.5;
        drawRunnerSprite(jx, jy, animFrame, 'scanning', false);
        ctx.globalAlpha = 1;
      }
    });
  }

  patrols.forEach(p => {
    const px = p.tileX * TILE_SIZE - camera.x + TILE_SIZE/2;
    const py = p.tileY * TILE_SIZE - camera.y + TILE_SIZE/2;
    if (px > -TILE_SIZE && px < canvas.width + TILE_SIZE && py > -TILE_SIZE && py < canvas.height + TILE_SIZE) {
      drawPatrolSprite(px, py, p.dir, p.animFrame, p.state === PATROL_STATE.CHASING);
      if (p.state === PATROL_STATE.SEARCHING) {
        ctx.strokeStyle = 'rgba(255,200,0,0.4)'; ctx.lineWidth = 1;
        ctx.setLineDash([3,3]); ctx.beginPath(); ctx.arc(px, py, 20, 0, Math.PI*2); ctx.stroke(); ctx.setLineDash([]);
      }
      if (isInForest(Math.round(p.tileY), Math.round(p.tileX))) {
        ctx.strokeStyle = 'rgba(100, 255, 100, 0.3)'; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.arc(px, py, 12, 0, Math.PI*2); ctx.stroke();
      }
    }
  });

  // NPC Conductors (allies)
  npcConductors.forEach(c => {
    const cx = c.tileX * TILE_SIZE - camera.x + TILE_SIZE / 2;
    const cy = c.tileY * TILE_SIZE - camera.y + TILE_SIZE / 2;
    if (cx > -TILE_SIZE && cx < canvas.width + TILE_SIZE && cy > -TILE_SIZE && cy < canvas.height + TILE_SIZE) {
      drawNPCConductorSprite(cx, cy, animFrame + c.animOffset, c.converting, c.name, c.sashColor);
    }
  });

  // Arsonists (skip dead ones awaiting respawn)
  arsonists.forEach(a => {
    if (a.dead) return;
    const ax = a.tileX * TILE_SIZE - camera.x + TILE_SIZE/2;
    const ay = a.tileY * TILE_SIZE - camera.y + TILE_SIZE/2;
    if (ax > -TILE_SIZE && ax < canvas.width + TILE_SIZE && ay > -TILE_SIZE && ay < canvas.height + TILE_SIZE) {
      drawArsonistSprite(ax, ay, animFrame + a.animOffset, a.hasTarget || !!a.chaseTarget);
    }
  });

  // Fighters (allies — look like runners with green armbands)
  fighters.forEach(f => {
    if (f.removed) return;
    const fx = f.tileX * TILE_SIZE - camera.x + TILE_SIZE/2;
    const fy = f.tileY * TILE_SIZE - camera.y + TILE_SIZE/2;
    if (fx > -TILE_SIZE && fx < canvas.width + TILE_SIZE && fy > -TILE_SIZE && fy < canvas.height + TILE_SIZE) {
      let mode = 'moving';
      if (f.isScanning) mode = 'scanning';
      else if (f.isDashing) mode = 'dashing';
      drawFighterSprite(fx, fy, animFrame + f.animOffset, mode);
    }
  });

  const plx = player.tileX * TILE_SIZE - camera.x + TILE_SIZE/2;
  const ply = player.tileY * TILE_SIZE - camera.y + TILE_SIZE/2;
  drawPlayerSprite(plx, ply, animFrame);

  if (player.converting) {
    const cr = player._pendingHouseRow;
    const cc = player._pendingHouseCol;
    const hx = cc * TILE_SIZE - camera.x + TILE_SIZE/2;
    const hy = cr * TILE_SIZE - camera.y;
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.beginPath();
    ctx.roundRect(hx - 40, hy - 40, 80, 24, 6);
    ctx.fill();
    ctx.fillStyle = '#ffd700';
    ctx.font = '11px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('...', hx, hy - 23);
  }

  if (player.attacking && player._attackTarget) {
    const tk = player._attackTarget;
    const ax = tk.tileX * TILE_SIZE - camera.x + TILE_SIZE/2;
    const ay = tk.tileY * TILE_SIZE - camera.y + TILE_SIZE/2;
    // Clash sparks between player and target
    const midX = (plx + ax) / 2;
    const midY = (ply + ay) / 2;
    spawnParticles(midX, midY, 2, '#ffaa44', 8);
    // Attack label above target
    ctx.fillStyle = 'rgba(0,0,0,0.7)';
    ctx.beginPath();
    ctx.roundRect(ax - 45, ay - 50, 90, 22, 6);
    ctx.fill();
    ctx.fillStyle = '#ff6644';
    ctx.font = 'bold 11px sans-serif'; ctx.textAlign = 'center';
    ctx.fillText('⚔ Fighting…', ax, ay - 33);
  }

  updateAndDrawParticles(1/60);
  drawLighting();
  drawDayNightOverlay();
  drawSafeHouseGlows();
  drawBurnedFlames(1 / 60);
  drawCompass();
  drawSunMoonIndicator();

  ctx.fillStyle = 'rgba(255,215,0,0.6)';
  ctx.font = '12px sans-serif'; ctx.textAlign = 'center';
  ctx.fillText('\u2B50 LIBERTY \u2B50', canvas.width / 2, 25);
}

/**
 * Spawn a toast notification in the notifications container.
 * @param {string} message Text to display
 * @param {'info'|'warning'|'success'} [type='info'] Toast style variant
 */
function showToast(message, type) {
  type = type || 'info';
  const container = document.getElementById('notifications');
  const toast = document.createElement('div');
  toast.className = `toast ${type}`;
  toast.textContent = message;
  container.appendChild(toast);
  setTimeout(() => toast.remove(), CFG.toastLifetime);
}

/** Trigger end-game state and populate the victory screen with final stats */
function showEndScreen() {
  gameOver = true; gameRunning = false;
  gamePaused = false;
  hideOverlay(); // dismiss pause or any interstitial
  const vs = document.getElementById('victory-screen');
  vs.classList.remove('hidden');
  document.querySelector('#victory-screen h1').textContent = '⭐ Journey Complete';
  const stats = getRunnerStats();
  document.getElementById('victory-message').textContent =
    `${stats.totalFreed} of ${RUNNER_POOL_SIZE} souls reached Canada. ` +
    `${stats.totalCaptured} were recaptured, ${stats.totalKilled} lost along the way. ` +
    `${safeHousePositions.length} stations stood strong on the line.`;
  emitEvent('game_over', {});
}

/** Reset all game state, regenerate the world, hide screens, start fresh */
function resetGame() {
  // Read conductor count from start-screen selector (if present)
  const selected = document.querySelector('input[name="npc-conductors"]:checked');
  if (selected) {
    CFG.npcConductorCount = parseInt(selected.value, 10);
  }

  gameOver = false; gameRunning = true;
  gamePaused = false;
  hideOverlay(); // dismiss pause or any interstitial
  particles = []; animFrame = 0; resetToStartOfDay(); burnedBuildings = [];
  generateWorld();
  player.init();
  initRunners();
  initPatrols();
  initNPCs();
  const goScreen = document.getElementById('game-over-screen');
  if (goScreen) goScreen.classList.add('hidden');
  const vs = document.getElementById('victory-screen');
  vs.classList.add('hidden');
  document.querySelector('#victory-screen h1').textContent = '⭐ Liberty!';
  document.getElementById('start-screen').classList.add('hidden');
  showToast(`${RUNNER_POOL_SIZE} souls seek freedom. Establish stations on the line!`, 'success');

  // Bootstrap config-driven overlay triggers and emit game_started event
  bootstrapOverlays();
  emitEvent('game_started', {});
}

document.getElementById('start-btn').addEventListener('click', resetGame);
const retryBtn = document.getElementById('retry-btn');
if (retryBtn) retryBtn.addEventListener('click', resetGame);
document.getElementById('play-again-btn').addEventListener('click', resetGame);

// Pre-select the radio matching CFG.npcConductorCount on page load
(function () {
  const defaultVal = String(CFG.npcConductorCount);
  const radio = document.querySelector(`input[name="npc-conductors"][value="${defaultVal}"]`);
  if (radio) radio.checked = true;
})();

/**
 * Main game loop. Updates spatial grids, ticks all entity systems,
 * manages HUD refresh cadence, checks end conditions, renders frame.
 * @param {number} timestamp Performance.now()-style monotonic timestamp in ms
 */
function gameLoop(timestamp) {
  const dt = Math.min((timestamp - lastTime) / 1000, 0.05);
  lastTime = timestamp;

  if (gameRunning && !gamePaused) {
    tick(dt);
    rebuildSpatialGrids();
    player.update(dt);
    runners.forEach(r => r.update(dt));
    updatePatrols(dt);
    updateNPCs(dt);
    updateRecruitment(dt);
    updateCamera();

    hudTimer += dt;
    if (hudTimer > CFG.hudUpdateInterval) {
      hudTimer = 0;
      updateHUD();
    }

    if (!gameOver) {
      const stats = getRunnerStats();
      if (stats.remaining <= 0 && stats.fleeing === 0 && stats.hiding === 0) {
        showEndScreen();
      }
    }

    animFrame++;
  }

  if (gameRunning || gameOver) {
    render();
    drawMinimap();
  }

  requestAnimationFrame(gameLoop);
}

requestAnimationFrame(gameLoop);
