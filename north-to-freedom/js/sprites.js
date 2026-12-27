/* ===== SPRITE DRAWING FUNCTIONS ===== */
/**
 * Procedural canvas rendering for tiles, entities, and particles.
 * All draw functions accept screen-space pixel coordinates (already camera-offset).
 * Tile images are loaded from the tiles/ directory; fallback colors render if unloaded.
 */

/** @type {HTMLCanvasElement} Main game canvas */
const canvas = document.getElementById('game-canvas');
/** @type {CanvasRenderingContext2D} 2D rendering context */
const ctx = canvas.getContext('2d');
/** @type {number} Global animation frame counter, incremented each frame */
let animFrame = 0;

/** Resize canvas to fill the browser window and set CSS dimensions */
function resizeGameCanvas() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
  canvas.style.width = window.innerWidth + 'px';
  canvas.style.height = window.innerHeight + 'px';
}
window.addEventListener('resize', resizeGameCanvas);
resizeGameCanvas();

/** @type {Record<number, HTMLImageElement>} Maps tile id to loaded Image */
const _tileImages = {};
const _tileNames = {
  [TILES.GRASS]:        'grass',
  [TILES.DARK_GRASS]:   'dark_grass',
  [TILES.FOREST]:       'forest',
  [TILES.DENSE_FOREST]: 'dense_forest',
  [TILES.ROAD]:         'road',
  [TILES.PATH]:         'path',
  [TILES.WATER]:        'water',
  [TILES.BRIDGE]:       'bridge',
  [TILES.HOUSE]:        'house',
  [TILES.SAFEHOUSE]:    'safehouse',
  [TILES.WALL]:         'wall',
  [TILES.BORDER]:       'border',
  [TILES.RUINS]:        'ruins',
  [TILES.SAND]:         'sand',
  [TILES.JAIL]:         'jail',
};

for (const [id, name] of Object.entries(_tileNames)) {
  const img = new Image();
  img.src = 'tiles/' + name + '.png';
  _tileImages[id] = img;
}

/**
 * Draw a solid-colored rectangle as fallback when a tile image hasn't loaded.
 * @param {number} tileId Tile id constant
 * @param {number} px Screen-space x
 * @param {number} py Screen-space y
 * @param {number} size Pixel width/height of the tile
 */
function _fallbackFill(tileId, px, py, size) {
  const info = TILE_INFO[tileId];
  if (info) {
    ctx.fillStyle = info.color;
    ctx.fillRect(px, py, size, size);
  }
}

/**
 * Draw a single tile: image if loaded, fallback color otherwise, plus animated overlays.
 * @param {number} tileId Tile id constant
 * @param {number} px Screen-space x (camera-offset)
 * @param {number} py Screen-space y (camera-offset)
 * @param {number} size Pixel width/height of the tile
 */
function drawTile(tileId, px, py, size) {
  const img = _tileImages[tileId];
  if (img && img.complete && img.naturalWidth > 0) {
    ctx.drawImage(img, px, py, size, size);
  } else {
    _fallbackFill(tileId, px, py, size);
  }

  if (tileId === TILES.WATER) {
    drawWaterOverlay(px, py, size);
  } else if (tileId === TILES.SAFEHOUSE) {
    drawStationOverlay(px, py, size);
  } else if (tileId === TILES.JAIL) {
    drawPenOverlay(px, py, size);
  }

  ctx.strokeStyle = 'rgba(0,0,0,0.06)';
  ctx.lineWidth = 0.5;
  ctx.strokeRect(px, py, size, size);
}

/**
 * Animated water ripple lines drawn over the water tile.
 * @param {number} x Screen-space x
 * @param {number} y Screen-space y
 * @param {number} s Tile size in pixels
 */
function drawWaterOverlay(x, y, s) {
  const t = Date.now() * 0.002;
  ctx.fillStyle = '#4a9cc5';
  for (let i = 0; i < 3; i++) {
    const wy = y + 8 + i * 14 + Math.sin(t + i) * 3;
    ctx.fillRect(x + 4, wy, s - 8, 2);
  }
}

/**
 * Warm candlelight glow drawn over station tiles — flickers gently.
 * @param {number} x Screen-space x
 * @param {number} y Screen-space y
 * @param {number} s Tile size in pixels
 */
function drawStationOverlay(x, y, s) {
  const alpha = 0.3 + Math.sin(Date.now() * 0.004) * 0.12;
  ctx.strokeStyle = `rgba(255, 200, 80, ${alpha})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(x + s / 2, y + s / 2, s * 0.48, 0, Math.PI * 2);
  ctx.stroke();
}

/**
 * Iron bars and ominous glow drawn over the pen tile.
 * @param {number} x Screen-space x
 * @param {number} y Screen-space y
 * @param {number} s Tile size in pixels
 */
function drawPenOverlay(x, y, s) {
  ctx.fillStyle = '#2a2018';
  ctx.fillRect(x, y, s, s);
  ctx.strokeStyle = '#5a4a3a';
  ctx.lineWidth = 2;
  for (let i = 1; i < 4; i++) {
    ctx.beginPath();
    ctx.moveTo(x + (s / 4) * i, y + 4);
    ctx.lineTo(x + (s / 4) * i, y + s - 4);
    ctx.stroke();
  }
  ctx.beginPath();
  ctx.moveTo(x + 4, y + s * 0.45);
  ctx.lineTo(x + s - 4, y + s * 0.45);
  ctx.stroke();
  const pulse = 0.15 + Math.sin(Date.now() * 0.005) * 0.08;
  ctx.fillStyle = `rgba(180, 40, 20, ${pulse})`;
  ctx.fillRect(x, y, s, s);
}

/**
 * Draw a freedom seeker sprite — person in roughspun period clothing.
 * @param {number} px Screen-space x (camera-offset)
 * @param {number} py Screen-space y (camera-offset)
 * @param {number} frame Animation frame counter
 * @param {'fleeing'|'dashing'|'scanning'|'cautious'} mode Current behavior mode
 * @param {boolean} atStation Dimmed if resting inside a station
 */
function drawRunnerSprite(px, py, frame, mode, atStation) {
  const speedMap = { fleeing: 1.4, dashing: 1.1, cautious: 0.7, scanning: 0.1 };
  const spd = speedMap[mode] || 0.7;
  const bobY = Math.sin(frame * spd) * (mode === 'fleeing' ? 3 : 1.5);
  const legSwing = Math.sin(frame * spd) * (mode === 'fleeing' ? 6 : mode === 'dashing' ? 5 : 2.5);

  ctx.save();
  ctx.translate(px, py + bobY);

  if (atStation) ctx.globalAlpha = 0.7;

  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.beginPath();
  ctx.ellipse(0, 9, 5, 2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#3a2a1a';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-2, 2); ctx.lineTo(-2 + legSwing, 9); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(2, 2); ctx.lineTo(2 - legSwing, 9); ctx.stroke();

  const bodyColors = ['#5a5a4a', '#6a5a4a', '#4a5a4a', '#6a5a5a', '#5a4a5a'];
  ctx.fillStyle = bodyColors[Math.floor(Math.abs(px * 7 + py * 13)) % bodyColors.length];
  ctx.fillRect(-4, -5, 8, 9);

  ctx.fillStyle = '#6B4226';
  ctx.beginPath();
  ctx.arc(0, -9, 4, 0, Math.PI * 2);
  ctx.fill();

  if (mode === 'scanning') {
    ctx.strokeStyle = 'rgba(200,180,140,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.arc(-3, -15, 2, 0, Math.PI * 2); ctx.stroke();
    ctx.beginPath(); ctx.arc(3, -15, 2, 0, Math.PI * 2); ctx.stroke();
  } else if (mode === 'fleeing') {
    ctx.fillStyle = 'rgba(255,150,50,' + (0.4 + Math.sin(Date.now() * 0.01) * 0.2) + ')';
    ctx.font = 'bold 8px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('!', 0, -18);
  } else if (mode === 'dashing') {
    ctx.fillStyle = 'rgba(180,160,120,0.15)';
    ctx.beginPath(); ctx.ellipse(-4, 0, 3, 6, 0, 0, Math.PI * 2); ctx.fill();
  }

  ctx.restore();
}

/**
 * Draw a slave catcher sprite — dark suit, bowler hat, carrying a whip.
 * Shows red hunting cone while pursuing a freedom seeker.
 * @param {number} px Screen-space x (camera-offset)
 * @param {number} py Screen-space y (camera-offset)
 * @param {number} facingDir Current facing direction (DIRS enum)
 * @param {number} frame Animation frame counter
 * @param {boolean} isChasing Whether actively pursuing a freedom seeker
 */
function drawPatrolSprite(px, py, facingDir, frame, isChasing) {
  const bobY = Math.sin(frame * 0.6) * 1.5;
  const legSwing = Math.sin(frame * 0.6) * 3;

  ctx.save();
  ctx.translate(px, py + bobY);

  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(0, 12, 8, 3, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#2a2a2a';
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-3, 4); ctx.lineTo(-3 + legSwing, 12); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(3, 4); ctx.lineTo(3 - legSwing, 12); ctx.stroke();

  ctx.fillStyle = '#3a3030';
  ctx.fillRect(-6, -8, 12, 14);
  ctx.fillStyle = '#2a2020';
  ctx.fillRect(-6, 2, 12, 2);

  ctx.fillStyle = '#c8b89a';
  ctx.fillRect(-4, -14, 8, 5);

  ctx.fillStyle = '#222';
  ctx.beginPath(); ctx.arc(-2, -12, 1, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(2, -12, 1, 0, Math.PI * 2); ctx.fill();

  ctx.fillStyle = '#1a1a1a';
  ctx.beginPath();
  ctx.ellipse(0, -17, 7, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(-4, -22, 8, 6);
  ctx.beginPath();
  ctx.ellipse(0, -22, 4, 2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#3a3030';
  ctx.fillRect(-6, -14, 12, 2);

  ctx.strokeStyle = '#6a4a2a';
  ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(6, -2); ctx.quadraticCurveTo(14, -6, 13, 2); ctx.stroke();

  if (isChasing) {
    const pulse = 0.3 + Math.sin(Date.now() * 0.008) * 0.15;
    ctx.fillStyle = `rgba(180, 30, 20, ${pulse})`;
    ctx.beginPath();
    ctx.moveTo(0, 0);
    const coneAngle = DIR_VECTORS[facingDir] || { x: 0, y: -1 };
    const angle = Math.atan2(coneAngle.y, coneAngle.x);
    ctx.arc(0, 0, TILE_SIZE * 2, angle - 0.5, angle + 0.5);
    ctx.closePath();
    ctx.fill();
  }

  ctx.restore();
}

/**
 * Draw the Conductor sprite — long duster coat, wide-brimmed hat, warm lantern glow.
 * Distinguished from freedom seekers by the flickering lantern light around them.
 * @param {number} px Screen-space x (camera-offset)
 * @param {number} py Screen-space y (camera-offset)
 * @param {number} frame Animation frame counter
 */
function drawPlayerSprite(px, py, frame) {
  const bobY = Math.sin(frame * 0.7) * 1.5;

  ctx.save();
  ctx.translate(px, py + bobY);

  const glowPulse = 0.35 + Math.sin(Date.now() * 0.005) * 0.15;
  ctx.strokeStyle = `rgba(255, 190, 60, ${glowPulse})`;
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(0, 0, 14, 0, Math.PI * 2);
  ctx.stroke();

  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.beginPath();
  ctx.ellipse(0, 10, 7, 3, 0, 0, Math.PI * 2);
  ctx.fill();

  const legSwing = Math.sin(frame * 0.7) * 3;
  ctx.strokeStyle = '#2a2a1a';
  ctx.lineWidth = 2.5;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-3, 3); ctx.lineTo(-3 + legSwing, 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(3, 3); ctx.lineTo(3 - legSwing, 10); ctx.stroke();

  ctx.fillStyle = '#4a3a2a';
  ctx.fillRect(-5, -6, 10, 13);

  ctx.fillStyle = '#3a2a1a';
  ctx.fillRect(-5, -6, 10, 2);

  ctx.fillStyle = '#6B4226';
  ctx.beginPath();
  ctx.arc(0, -10, 5, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#1a1a1a';
  ctx.beginPath();
  ctx.ellipse(0, -14, 9, 3, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(-5, -20, 10, 7);

  const lanternFlicker = 0.5 + Math.sin(Date.now() * 0.012) * 0.2;
  ctx.fillStyle = `rgba(255, 200, 80, ${lanternFlicker})`;
  ctx.beginPath();
  ctx.arc(7, -2, 3, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#5a4a2a';
  ctx.fillRect(6, -5, 2, 6);

  ctx.restore();
}

/**
 * Draw an NPC Conductor sprite — similar to the player but with a green
 * sash and no lantern. Smaller amber glow ring distinguishes from seekers.
 * Shows a "…" bubble while converting a building.
 * @param {number} px Screen-space x (camera-offset)
 * @param {number} py Screen-space y (camera-offset)
 * @param {number} frame Animation frame counter
 * @param {boolean} converting Whether mid-conversion at a building
 */
function drawNPCConductorSprite(px, py, frame, converting, name, sashColor) {
  const bobY = Math.sin(frame * 0.6) * 1.2;

  ctx.save();
  ctx.translate(px, py + bobY);

  // Softer amber glow ring (smaller than player's)
  const glowPulse = 0.25 + Math.sin(Date.now() * 0.004) * 0.1;
  ctx.strokeStyle = `rgba(200, 170, 80, ${glowPulse})`;
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(0, 0, 12, 0, Math.PI * 2);
  ctx.stroke();

  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.beginPath();
  ctx.ellipse(0, 10, 6, 3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Legs
  const legSwing = Math.sin(frame * 0.6) * 2.5;
  ctx.strokeStyle = '#2a2a1a';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-3, 3); ctx.lineTo(-3 + legSwing, 10); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(3, 3); ctx.lineTo(3 - legSwing, 10); ctx.stroke();

  // Duster coat (slightly lighter shade than player)
  ctx.fillStyle = '#5a4a3a';
  ctx.fillRect(-5, -6, 10, 12);

  // Colored sash across chest (unique per conductor type)
  ctx.fillStyle = sashColor || '#4a7a4a';
  ctx.fillRect(-5, -3, 10, 2);

  // Head
  ctx.fillStyle = '#6B4226';
  ctx.beginPath();
  ctx.arc(0, -10, 4.5, 0, Math.PI * 2);
  ctx.fill();

  // Wide-brimmed hat (slightly smaller than player's)
  ctx.fillStyle = '#2a2a2a';
  ctx.beginPath();
  ctx.ellipse(0, -13, 7, 2.5, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillRect(-4, -18, 8, 6);

  // Conversion bubble
  if (converting) {
    const bubbleAlpha = 0.6 + Math.sin(Date.now() * 0.006) * 0.2;
    ctx.fillStyle = `rgba(0,0,0,${bubbleAlpha * 0.7})`;
    ctx.beginPath();
    ctx.roundRect(-18, -38, 36, 18, 5);
    ctx.fill();
    ctx.fillStyle = `rgba(255, 215, 0, ${bubbleAlpha})`;
    ctx.font = 'bold 12px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('…', 0, -25);
  }

  // Name label above head
  if (name) {
    ctx.fillStyle = 'rgba(0,0,0,0.55)';
    const tw = ctx.measureText(name).width;
    const pad = 3;
    ctx.beginPath();
    ctx.roundRect(-tw / 2 - pad, -46, tw + pad * 2, 13, 3);
    ctx.fill();
    ctx.fillStyle = '#fff';
    ctx.font = 'bold 10px sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(name, 0, -39.5);
    ctx.textBaseline = 'alphabetic';
  }

  ctx.restore();
}

/** @typedef {{ x: number, y: number, vx: number, vy: number, life: number, decay: number, size: number, color: string }} Particle */

/** @type {Particle[]} Global particle array */
let particles = [];

/**
 * Emit a burst of colored particles at screen-space position.
 * @param {number} x Screen-space x
 * @param {number} y Screen-space y
 * @param {number} count Number of particles to emit
 * @param {string} color Hex color string
 * @param {number} spread Pixel radius of initial scatter
 */
function spawnParticles(x, y, count, color, spread) {
  for (let i = 0; i < count; i++) {
    particles.push({
      x: x + (Math.random() - 0.5) * spread,
      y: y + (Math.random() - 0.5) * spread,
      vx: (Math.random() - 0.5) * 3,
       vy: (Math.random() - 0.5) * 3 - 1,
      life: 1,
      decay: 0.02 + Math.random() * 0.03,
      size: 2 + Math.random() * 3,
      color: color,
    });
  }
}

/**
 * Advance all particles by dt seconds, draw alive ones, remove dead ones.
 * @param {number} dt Delta time in seconds
 */
function updateAndDrawParticles(dt) {
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
    p.life -= p.decay;
    if (p.life <= 0) { particles.splice(i, 1); continue; }
    ctx.globalAlpha = p.life;
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/* ── NPC SPRITES ─────────────────────────────────────────── */

/**
 * Draw an Arsonist sprite — white hooded robe, slow menacing stance.
 * Glowing orange aura when near a station target.
 * @param {number} px Screen-space x (camera-offset)
 * @param {number} py Screen-space y (camera-offset)
 * @param {number} frame Animation frame counter
 * @param {boolean} hasTarget Whether currently targeting a station
 */
function drawArsonistSprite(px, py, frame, hasTarget) {
  const bobY = Math.sin(frame * 0.4) * 1;

  ctx.save();
  ctx.translate(px, py + bobY);

  // Shadow
  ctx.fillStyle = 'rgba(0,0,0,0.3)';
  ctx.beginPath();
  ctx.ellipse(0, 12, 7, 3, 0, 0, Math.PI * 2);
  ctx.fill();

  // Boots and legs
  const legSwing = Math.sin(frame * 0.4) * 2;
  ctx.strokeStyle = '#2a1f1a';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-2, 6); ctx.lineTo(-2 + legSwing, 12); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(2, 6); ctx.lineTo(2 - legSwing, 12); ctx.stroke();

  // Dark coat body
  ctx.fillStyle = '#3a2a1e';
  ctx.beginPath();
  ctx.moveTo(-6, -5);
  ctx.lineTo(-7, 9);
  ctx.lineTo(7, 9);
  ctx.lineTo(6, -5);
  ctx.closePath();
  ctx.fill();

  // Coat collar
  ctx.fillStyle = '#4a3828';
  ctx.beginPath();
  ctx.moveTo(-5, -5);
  ctx.lineTo(-3, -2);
  ctx.lineTo(3, -2);
  ctx.lineTo(5, -5);
  ctx.closePath();
  ctx.fill();

  // Head
  ctx.fillStyle = '#6B4226';
  ctx.beginPath();
  ctx.arc(0, -9, 5, 0, Math.PI * 2);
  ctx.fill();

  // Face mask covering lower half
  ctx.fillStyle = '#1a1210';
  ctx.beginPath();
  ctx.arc(0, -8, 5, 0, Math.PI);
  ctx.fill();

  // Eyes — sharp, narrowed
  ctx.fillStyle = '#ddd';
  ctx.fillRect(-3, -11, 2, 1.5);
  ctx.fillRect(1, -11, 2, 1.5);

  // Red pupils
  ctx.fillStyle = '#aa2222';
  ctx.fillRect(-2.5, -10.8, 1, 1);
  ctx.fillRect(1.5, -10.8, 1, 1);

  // Tattered scarf/windblown effect
  ctx.strokeStyle = '#2a1a14';
  ctx.lineWidth = 1.5;
  const scarfWave = Math.sin(frame * 0.6) * 2;
  ctx.beginPath();
  ctx.moveTo(-4, -5);
  ctx.quadraticCurveTo(-8 + scarfWave, -3, -10 + scarfWave, 0);
  ctx.stroke();

  // Orange menace glow when targeting
  if (hasTarget) {
    const pulse = 0.2 + Math.sin(Date.now() * 0.006) * 0.1;
    ctx.strokeStyle = `rgba(255, 100, 20, ${pulse})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(0, 0, 16, 0, Math.PI * 2);
    ctx.stroke();
  }

  ctx.restore();
}

/**
 * Draw a Fighter sprite — looks like a freedom seeker with a green armband marking them as an ally
 * so they blend in. Only subtle tell: faint red eyes when scanning.
 * @param {number} px Screen-space x (camera-offset)
 * @param {number} py Screen-space y (camera-offset)
 * @param {number} frame Animation frame counter
 * @param {'moving'|'dashing'|'scanning'|'striking'} mode Current behavior mode
 */
function drawFighterSprite(px, py, frame, mode) {
  // Looks nearly identical to a freedom seeker, distinguished by a green armband
  const speedMap = { moving: 0.7, dashing: 1.1, scanning: 0.1, striking: 1.4 };
  const spd = speedMap[mode] || 0.7;
  const bobY = Math.sin(frame * spd) * (mode === 'striking' ? 3 : 1.5);
  const legSwing = Math.sin(frame * spd) * (mode === 'striking' ? 6 : mode === 'dashing' ? 5 : 2.5);

  ctx.save();
  ctx.translate(px, py + bobY);

  ctx.fillStyle = 'rgba(0,0,0,0.2)';
  ctx.beginPath();
  ctx.ellipse(0, 9, 5, 2, 0, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = '#3a2a1a';
  ctx.lineWidth = 2;
  ctx.lineCap = 'round';
  ctx.beginPath(); ctx.moveTo(-2, 2); ctx.lineTo(-2 + legSwing, 9); ctx.stroke();
  ctx.beginPath(); ctx.moveTo(2, 2); ctx.lineTo(2 - legSwing, 9); ctx.stroke();

  // Roughspun clothing same as freedom seekers
  const bodyColors = ['#5a5a4a', '#6a5a4a', '#4a5a4a', '#6a5a5a', '#5a4a5a'];
  ctx.fillStyle = bodyColors[Math.floor(Math.abs(px * 11 + py * 7)) % bodyColors.length];
  ctx.fillRect(-4, -5, 8, 9);

  // Green armband — the visual marker of an ally fighter
  ctx.fillStyle = '#4a8a4a';
  ctx.fillRect(-4, -3, 8, 2);

  ctx.fillStyle = '#6B4226';
  ctx.beginPath();
  ctx.arc(0, -9, 4, 0, Math.PI * 2);
  ctx.fill();

  // Visual feedback for different modes
  if (mode === 'scanning') {
    // Alert posture — subtle head tilt indicator
    ctx.fillStyle = 'rgba(100, 180, 100, 0.4)';
    ctx.beginPath(); ctx.arc(-2, -10, 1, 0, Math.PI * 2); ctx.fill();
    ctx.beginPath(); ctx.arc(2, -10, 1, 0, Math.PI * 2); ctx.fill();
  } else if (mode === 'striking') {
    // Combat burst effect
    const strikeAlpha = 0.5 + Math.sin(Date.now() * 0.015) * 0.3;
    ctx.fillStyle = `rgba(100, 200, 80, ${strikeAlpha})`;
    ctx.beginPath();
    ctx.arc(0, 0, 10, 0, Math.PI * 2);
    ctx.fill();
  } else if (mode === 'dashing') {
    ctx.fillStyle = 'rgba(180,160,120,0.15)';
    ctx.beginPath(); ctx.ellipse(-4, 0, 3, 6, 0, 0, Math.PI * 2); ctx.fill();
  }

  ctx.restore();
}
