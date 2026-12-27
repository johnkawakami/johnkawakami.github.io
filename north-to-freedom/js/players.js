/* ===== PLAYER CHARACTER (THE CONVINCER) ===== */

/** @type {number} Stations the player has personally converted */
let totalPlayerStations = 0;

/**
 * The player-controlled agent who walks the map and convinces villagers
 * to turn their homes into safehouses for fleeing runners.
 */
class Player {
  constructor() {
    /** @type {number} Tile-space x position */
    this.tileX = 0;
    /** @type {number} Tile-space y position */
    this.tileY = 0;
    /** @type {number} Facing direction (DIRS enum) */
    this.dir = DIRS.UP;
    /** @type {number} Walking speed in tiles/sec */
    this.speed = CFG.playerSpeed;
    /** @type {boolean} Currently mid-conversation with a household */
    this.converting = false;
    /** @type {number} Seconds remaining in current conversion attempt */
    this.conversionTimer = 0;
    /** @type {number} Index of last house converted (prevents repeat attempts) */
    this.lastConvertedHouse = -1;
    /** @type {number} Row of house being converted */
    this._pendingHouseRow = 0;
    /** @type {number} Column of house being converted */
    this._pendingHouseCol = 0;
    /** @type {number} Index in housePositions of pending house */
    this._pendingHouseIdx = -1;
    /** @type {boolean} Currently mid-attack animation */
    this.attacking = false;
    /** @type {number} Seconds remaining in current attack */
    this.attackTimer = 0;
    /** @type {Arsonist|null} Target arsonist being attacked */
    this._attackTarget = null;
  }

  /** Place player at starting position and reset state */
  init() {
    this.tileX = MAP_COLS / 2;
    this.tileY = MAP_ROWS - 6;
    this.dir = DIRS.UP;
    this.converting = false;
    this.conversionTimer = 0;
    this.lastConvertedHouse = -1;
    this.attacking = false;
    this.attackTimer = 0;
    this._attackTarget = null;
    totalPlayerStations = 0;
  }

  /**
   * Main update tick. Handles conversion timer, keyboard movement,
   * collision detection, and map-boundary clamping.
   * @param {number} dt Delta time in seconds
   */
  update(dt) {
    if (gameOver) return;

    if (this.converting) {
      this.conversionTimer -= dt;
      if (this.conversionTimer <= 0) {
        this._completeConversion();
      }
      return;
    }

    if (this.attacking) {
      this.attackTimer -= dt;
      if (this.attackTimer <= 0) {
        this._resolveAttack();
      }
      return;
    }

    let dx = 0, dy = 0;
    if (keys['w'] || keys['arrowup'])    { dy -= 1; this.dir = DIRS.UP; }
    if (keys['s'] || keys['arrowdown'])   { dy += 1; this.dir = DIRS.DOWN; }
    if (keys['a'] || keys['arrowleft'])   { dx -= 1; this.dir = DIRS.LEFT; }
    if (keys['d'] || keys['arrowright'])  { dx += 1; this.dir = DIRS.RIGHT; }

    if (dx !== 0 && dy !== 0) {
      const len = Math.sqrt(dx * dx + dy * dy);
      dx /= len; dy /= len;
    }

    if (dx === 0 && dy === 0) return;

    let effectiveSpeed = this.speed;
    const curR = Math.round(this.tileY);
    const curC = Math.round(this.tileX);
    if (worldMap[curR]?.[curC] === TILES.WATER) {
      effectiveSpeed *= 0.25; // wading through water is slow going
    }

    const newX = this.tileX + dx * effectiveSpeed * dt;
    const newY = this.tileY + dy * effectiveSpeed * dt;
    const newR = Math.round(newY);
    const newC = Math.round(newX);

    if (isWalkable(newR, newC)) {
      this.tileX = newX;
      this.tileY = newY;
    } else {
      if (isWalkable(Math.round(this.tileY), newC)) this.tileX = newX;
      if (isWalkable(newR, Math.round(this.tileX))) this.tileY = newY;
    }

    this.tileX = Math.max(0.5, Math.min(MAP_COLS - 1.5, this.tileX));
    this.tileY = Math.max(0.5, Math.min(MAP_ROWS - 2, this.tileY));
  }

  /**
   * Start a conversion attempt on the given house tile.
   * Validates proximity and checks for duplicate attempts.
   * @param {number} row House tile row
   * @param {number} col House tile column
   */
  attemptConversion(row, col) {
    const houseIdx = housePositions.findIndex(h => h.row === row && h.col === col);
    if (houseIdx === -1) return;

    if (this.lastConvertedHouse === houseIdx) {
      showToast('Already tried this building.', 'info');
      return;
    }

    this.converting = true;
    this.conversionTimer = CFG.conversionTimer;
    this._pendingHouseRow = row;
    this._pendingHouseCol = col;
    this._pendingHouseIdx = houseIdx;

    showToast('Speaking with the household...', 'info');
  }

  /**
   * Resolve the conversion attempt after the timer expires.
   * Converts house to safehouse on success, shows toast either way.
   */
  _completeConversion() {
    const row = this._pendingHouseRow;
    const col = this._pendingHouseCol;

    let chance = CFG.conversionChanceBase;
    let nearbyRunners = 0;
    for (const r of runners) {
      if (r.state === RUNNER_STATE.CAUGHT || r.state === RUNNER_STATE.FREED) continue;
      const d = Math.sqrt(Math.pow(r.tileX - col, 2) + Math.pow(r.tileY - row, 2));
      if (d < CFG.conversionNearbyRunnerRadius) nearbyRunners++;
    }
    chance += nearbyRunners * CFG.conversionPerRunnerBonus;
    chance = Math.min(CFG.conversionChanceCap, chance);

    if (Math.random() < chance) {
      worldMap[row][col] = TILES.SAFEHOUSE;
      safeHousePositions.push({ row, col });
      this.lastConvertedHouse = this._pendingHouseIdx;
      morale = Math.min(1, morale + SAFEHOUSE_MORALE_BOOST);
      showToast('They agreed! This building is now a station on the line.', 'success');
      spawnParticles(
        col * TILE_SIZE + TILE_SIZE/2 - camera.x,
        row * TILE_SIZE + TILE_SIZE/2 - camera.y,
        CFG.convertSuccessParticleCount, CFG.convertSuccessParticleColor, CFG.convertSuccessParticleSpread
      );
      totalPlayerStations++;
      emitEvent('station_converted', { count: totalPlayerStations });
    } else {
      showToast('They refused... perhaps try another building.', 'warning');
      spawnParticles(
        col * TILE_SIZE + TILE_SIZE/2 - camera.x,
        row * TILE_SIZE + TILE_SIZE/2 - camera.y,
        CFG.convertFailParticleCount, CFG.convertFailParticleColor, CFG.convertFailParticleSpread
      );
    }

    this.converting = false;
    this.conversionTimer = 0;
  }

  /** Start an attack on an arsonist. Validates proximity. */
  attemptAttack(target) {
    if (this.attacking || this.converting) return;
    const dist = Math.sqrt(
      Math.pow(target.tileX - this.tileX, 2) +
      Math.pow(target.tileY - this.tileY, 2)
    );
    if (dist > CFG.attackRange) {
      showToast('Too far away. Walk closer to confront them.', 'warning');
      return;
    }
    this.attacking = true;
    this.attackTimer = CFG.attackTimer;
    this._attackTarget = target;
    showToast('Confronting the Arsonist…', 'warning');
  }

  /** Resolve the attack after the timer expires. */
  _resolveAttack() {
    const target = this._attackTarget;
    if (Math.random() < CFG.attackKillChance) {
      target.kill(); // marks dead, schedules respawn; also emits arsonist_killed
      spawnParticles(
        target.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
        target.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
        20, '#ff8844', 30
      );
      showToast('The Arsonist has been driven off!', 'success');
      morale = Math.min(1, morale + 0.05);
    } else {
      spawnParticles(
        this.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
        this.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
        6, '#ccaa66', 12
      );
      showToast('The Arsonist fought back — they escaped into the night.', 'warning');
    }
    this.attacking = false;
    this.attackTimer = 0;
    this._attackTarget = null;
  }
}

/** @type {Player} Singleton player instance */
const player = new Player();

/** @type {{ x: number, y: number }} Camera scroll offsets in pixels */
const camera = { x: 0, y: 0 };

/** @type {Record<string, boolean>} Currently pressed keys */
const keys = {};

document.addEventListener('keydown', e => {
  keys[e.key.toLowerCase()] = true;
  if (['arrowup','arrowdown','arrowleft','arrowright',' '].includes(e.key.toLowerCase()))
    e.preventDefault();
});
document.addEventListener('keyup', e => {
  keys[e.key.toLowerCase()] = false;
});

/** Canvas click handler for conversions and attacks */
canvas.addEventListener('click', e => {
  if (!gameRunning || gameOver) return;

  const rect = canvas.getBoundingClientRect();
  const mx = e.clientX - rect.left + camera.x;
  const my = e.clientY - rect.top + camera.y;
  const col = Math.floor(mx / TILE_SIZE);
  const row = Math.floor(my / TILE_SIZE);

  if (row < 0 || row >= MAP_ROWS || col < 0 || col >= MAP_COLS) return;

   // Check if clicked on a live arsonist first
  for (const a of arsonists) {
    if (a.dead) continue;
    const aDist = Math.sqrt(
      Math.pow(a.tileX - col, 2) + Math.pow(a.tileY - row, 2)
    );
    if (aDist < 1.5) {
      player.attemptAttack(a);
      return;
    }
  }

  // Only attempt interaction on clickable tiles — ignore bare ground
  const tile = worldMap[row][col];
  if (tile !== TILES.HOUSE && tile !== TILES.SAFEHOUSE) return;

  const dist = Math.sqrt(Math.pow(col - player.tileX, 2) + Math.pow(row - player.tileY, 2));
  if (dist > CFG.conversionRange) {
    showToast('Too far away. Walk closer to the building.', 'warning');
    return;
  }

  if (tile === TILES.HOUSE) {
    player.attemptConversion(row, col);
  } else {
    showToast('Already a station!', 'info');
  }
});

/** Smoothly interpolate camera position toward player, clamped to map bounds */
function updateCamera() {
  const cw = canvas.width;
  const ch = canvas.height;
  const tx = player.tileX * TILE_SIZE + TILE_SIZE/2 - cw/2;
  const ty = player.tileY * TILE_SIZE + TILE_SIZE/2 - ch/2;
  camera.x += (tx - camera.x) * CFG.cameraSmoothFactor;
  camera.y += (ty - camera.y) * CFG.cameraSmoothFactor;
  camera.x = Math.max(0, Math.min(MAP_COLS * TILE_SIZE - cw, camera.x));
  camera.y = Math.max(0, Math.min(MAP_ROWS * TILE_SIZE - ch, camera.y));
}
