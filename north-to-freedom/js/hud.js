/* ===== HUD RENDERING & MINIMAP ===== */

/** @type {HTMLCanvasElement} Minimap offscreen canvas */
const minimapCanvas = document.getElementById('minimap-canvas');
/** @type {CanvasRenderingContext2D} 2D context for minimap drawing */
const mctx = minimapCanvas.getContext('2d');
minimapCanvas.width = MINIMAP_W;
minimapCanvas.height = MINIMAP_H;

/**
 * Thin wrapper delegating to the time module for clock display formatting.
 */
function getGameClock() {
  return getClockDisplay();
}

// Note: isMinimapBlackout() is provided by time.js and available globally.
// No redefinition needed here.

/** Refresh all DOM elements in the HUD panel with current game stats */
function updateHUD() {
  const stats = getRunnerStats();

  document.getElementById('pool-total').textContent = RUNNER_POOL_SIZE;
  document.getElementById('active-count').textContent = stats.fleeing + stats.hiding;
  document.getElementById('recruited-count').textContent = stats.totalRecruited;
  document.getElementById('freed-count').textContent = stats.totalFreed;
  document.getElementById('captured-count').textContent = stats.currentlyHeld;
  document.getElementById('killed-count').textContent = stats.totalKilled;
  document.getElementById('remaining-count').textContent = stats.remaining;

  const moralePct = Math.round(stats.morale * 100);
  document.getElementById('morale-text').textContent = moralePct + '%';
  const moraleBar = document.getElementById('morale-bar');
  moraleBar.textContent = ''.padStart(Math.round(stats.morale * 20), '#') + ''.padStart(20 - Math.round(stats.morale * 20), '.');
  if (stats.morale > CFG.moraleGreenThreshold) moraleBar.style.color = '#4eff80';
  else if (stats.morale > CFG.moraleYellowThreshold) moraleBar.style.color = '#ffcc00';
  else moraleBar.style.color = '#ff4444';

  document.getElementById('sh-current').textContent = safeHousePositions.length;

  const remainingHouses = housePositions.length - safeHousePositions.length;
  document.getElementById('houses-remaining').textContent = remainingHouses;

  const convStatus = document.getElementById('conversion-status');
  if (player.attacking) {
    convStatus.textContent = 'Fighting an Arsonist…';
    convStatus.style.color = '#ff6644';
  } else if (player.converting) {
    convStatus.textContent = 'Persuading...';
    convStatus.style.color = '#ffd700';
  } else {
    convStatus.textContent = 'Approach a nearby building';
    convStatus.style.color = '#aaa';
  }

  const objText = document.getElementById('objective-text');
  if (stats.morale < 0.2) {
    objText.textContent = 'Hope is fading — establish stations before no one dares to flee!';
  } else if (safeHousePositions.length === 0) {
    objText.textContent = 'No stations yet! Approach buildings and recruit allies.';
  } else {
    objText.textContent = `${safeHousePositions.length} stations active. ${stats.fleeing + stats.hiding} freedom seekers on the line.`;
  }

  const alertBanner = document.getElementById('alert-banner');
  if (isPatrolNearbyPlayer(player.tileX, player.tileY)) {
    alertBanner.classList.remove('hidden');
    document.getElementById('alert-text').textContent = 'SLAVE CATCHERS NEARBY! Hold still or retreat into the woods.';
  } else {
    alertBanner.classList.add('hidden');
  }

  // Update game clock display
  const clockEl = document.getElementById('clock-time');
  if (clockEl) {
    clockEl.textContent = getGameClock().display;
  }
}

/** Render the minimap: terrain, entities, safehouses, jail, camera viewport */
function drawMinimap() {
  // No regional intelligence from 9 PM to 5 AM — minimap goes dark
  if (isMinimapBlackout()) {
    mctx.clearRect(0, 0, MINIMAP_W, MINIMAP_H);
    mctx.fillStyle = '#02051c';
    mctx.fillRect(0, 0, MINIMAP_W, MINIMAP_H);
    return;
  }

  const mw = MINIMAP_W;
  const mh = MINIMAP_H;
  const sx = mw / MAP_COLS;
  const sy = mh / MAP_ROWS;

  mctx.clearRect(0, 0, mw, mh);
  mctx.fillStyle = '#1a2a1a';
  mctx.fillRect(0, 0, mw, mh);

  for (let r = 0; r < MAP_ROWS; r += CFG.minimapSampleRate) {
    for (let c = 0; c < MAP_COLS; c += CFG.minimapSampleRate) {
      const tile = worldMap[r]?.[c];
      if (tile === undefined) continue;
      mctx.fillStyle = TILE_INFO[tile].color;
      mctx.fillRect(c * sx, r * sy, sx * 2 + 1, sy * 2 + 1);
    }
  }

  mctx.fillStyle = 'rgba(255, 215, 0, 0.4)';
  mctx.fillRect(0, 0, mw, CFG.borderRows * sy);

  safeHousePositions.forEach(sh => {
    mctx.fillStyle = '#4eff80';
    mctx.beginPath();
    mctx.arc(sh.col * sx + sx/2, sh.row * sy + sy/2, CFG.minimapSafehouseDotRadius, 0, Math.PI * 2);
    mctx.fill();
  });

  if (jailPosition) {
    mctx.fillStyle = '#aa55aa';
    mctx.fillRect(jailPosition.col * sx - 2, jailPosition.row * sy - 2, 4, 4);
  }

  runners.forEach(r => {
    if (r.state === RUNNER_STATE.CAUGHT || r.state === RUNNER_STATE.FREED) return;
    mctx.fillStyle = '#ff9900';
    mctx.fillRect(r.tileX * sx - 1, r.tileY * sy - 1, 2, 2);
  });

  patrols.forEach(p => {
    mctx.fillStyle = '#ffffff';
    mctx.beginPath();
    mctx.arc(p.tileX * sx, p.tileY * sy, CFG.minimapPatrolDotRadius, 0, Math.PI * 2);
    mctx.fill();
  });

  // NPC Conductors on minimap — colored squares (allies), color per conductor type
  npcConductors.forEach(c => {
    mctx.fillStyle = c.sashColor || '#66cc44';
    mctx.fillRect(c.tileX * sx - 2, c.tileY * sy - 2, 4, 4);
  });

  // Arsonists on minimap — yellow triangles (skip dead ones)
  arsonists.forEach(a => {
    if (a.dead) return;
    mctx.fillStyle = '#ffdd44';
    const ax = a.tileX * sx;
    const ay = a.tileY * sy;
    mctx.beginPath();
    mctx.moveTo(ax, ay - 3);
    mctx.lineTo(ax - 3, ay + 3);
    mctx.lineTo(ax + 3, ay + 3);
    mctx.closePath();
    mctx.fill();
  });

  // Fighters on minimap — bright green circles (allies)
  fighters.forEach(f => {
    if (f.removed) return;
    mctx.fillStyle = '#44dd44';
    mctx.beginPath();
    mctx.arc(f.tileX * sx, f.tileY * sy, 2, 0, Math.PI * 2);
    mctx.fill();
  });

  mctx.fillStyle = '#ffd700';
  mctx.beginPath();
    mctx.arc(player.tileX * sx, player.tileY * sy, CFG.minimapPlayerDotRadius, 0, Math.PI * 2);
  mctx.fill();
  mctx.strokeStyle = 'white';
  mctx.lineWidth = 1;
  mctx.stroke();

  const vl = camera.x / TILE_SIZE * sx;
  const vt = camera.y / TILE_SIZE * sy;
  const vw = canvas.width / TILE_SIZE * sx;
  const vh = canvas.height / TILE_SIZE * sy;
  mctx.strokeStyle = 'rgba(255,255,255,0.5)';
  mctx.lineWidth = 1;
  mctx.strokeRect(vl, vt, vw, vh);
}
