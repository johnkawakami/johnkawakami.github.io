/* ===== RUNNER AI AGENTS + RECRUITMENT POOL ===== */

/** @typedef {{ row: number, col: number }} TilePos */
/** @typedef {'fleeing'|'dashing'|'scanning'|'cautious'} RunnerMode */

/** @type {Runner[]} Active runners currently on the map */
let runners = [];
/** @type {number} Total runners who reached freedom */
let totalFreed = 0;
/** @type {number} Lifetime count of captured runners (includes released) */
let totalCaptured = 0;
/** @type {number} Runners killed on capture */
let totalKilled = 0;
/** @type {number} Total runners recruited from pool so far */
let totalRecruited = 0;
/** @type {number} Current morale value [0..1] */
let morale = MORALE_NEUTRAL;
/** @type {number} Countdown until next recruitment attempt */
let recruitmentTimer = CFG.initialRecruitDelay;

/** Runner lifecycle states */
const RUNNER_STATE = {
  FLEEING: 0,
  HIDING:  1,
  CAUGHT:  2,
  FREED:   3,
  KILLED:  4,
};

/**
 * Check if a tile provides cover from patrol detection.
 * @param {number} tile Tile id constant
 * @returns {boolean}
 */
function isCoverTile(tile) {
  return tile === TILES.FOREST || tile === TILES.DENSE_FOREST ||
         tile === TILES.HOUSE || tile === TILES.SAFEHOUSE || tile === TILES.RUINS;
}

/**
 * Count how many of the 8 neighboring tiles are cover.
 * @param {number} row Tile row
 * @param {number} col Tile column
 * @returns {number} Cover tile count (0-8)
 */
function coverAround(row, col) {
  let count = 0;
  for (let dr = -1; dr <= 1; dr++) {
    for (let dc = -1; dc <= 1; dc++) {
      if (dr === 0 && dc === 0) continue;
      const r = row + dr, c = col + dc;
      if (r >= 0 && r < MAP_ROWS && c >= 0 && c < MAP_COLS) {
        if (isCoverTile(worldMap[r][c])) count++;
      }
    }
  }
  return count;
}

/**
 * Compute current morale from freed/captured/killed history.
 * @returns {number} Morale value clamped to [moraleFloor, 1]
 */
function computeMorale() {
  let m = MORALE_NEUTRAL;
  m += totalFreed * FREED_BOOST;
  m -= totalCaptured * CAPTURED_PENALTY;
  return Math.max(CFG.moraleFloor, Math.min(1, m));
}

/**
 * Attempt to spawn a new runner from the pool. Respects dynamic active cap,
 * morale gating, and total pool size.
 * @returns {boolean} True if a runner was spawned
 */
function recruitRunner() {
  const remaining = RUNNER_POOL_SIZE - totalRecruited;
  if (remaining <= 0) return false;

  const activeAlive = runners.filter(r =>
    r.state !== RUNNER_STATE.CAUGHT && r.state !== RUNNER_STATE.FREED && r.state !== RUNNER_STATE.KILLED
  ).length;

  const targetActive = Math.round(RUNNER_ACTIVE_MIN +
    (RUNNER_ACTIVE_MAX - RUNNER_ACTIVE_MIN) * morale);

  if (activeAlive >= targetActive) return false;

  if (Math.random() > morale) return false;

  const r = new Runner(totalRecruited);
  runners.push(r);
  totalRecruited++;
  return true;
}

/**
 * Autonomous villager fleeing north toward freedom.
 * Each runner navigates the map, seeks safehouses, reacts to patrols,
 * and eventually reaches the border or gets caught.
 */
class Runner {
  /** @param {number} id Unique identifier within the pool */
  constructor(id) {
    /** @type {number} */
    this.id = id;
    /** @type {number} Tile-space x position */
    this.tileX = CFG.runnerSpawnColMargin + Math.random() * (MAP_COLS - CFG.runnerSpawnColMargin * 2);
    /** @type {number} Tile-space y position */
    this.tileY = MAP_ROWS - CFG.runnerSpawnRowTop - Math.random() * CFG.runnerSpawnRowHeight;
    /** @type {number} One of RUNNER_STATE values */
    this.state = RUNNER_STATE.FLEEING;
    /** @type {number} Base walking speed, varies per runner */
    this.baseSpeed = RUNNER_SPEED * (CFG.runnerSpeedVarLow + Math.random() * CFG.runnerSpeedVarRange);
    /** @type {boolean} Panic sprinting away from a nearby patrol */
    this.isFleeing = false;
    /** @type {boolean} Paused to scan surroundings for danger */
    this.isScanning = false;
    /** @type {number} Seconds remaining in current scan */
    this.scanTimer = 0;
    /** @type {boolean} Brief dash across open ground when no patrols nearby */
    this.isDashing = false;
    /** @type {number} Seconds spent dashing continuously */
    this.dashTimer = 0;
    /** @type {TilePos|null} Current safehouse tile, or null if not hiding */
    this.safehouseTile = null;
    /** @type {number} Seconds remaining before leaving safehouse */
    this.restTimer = 0;
    /** @type {number} Tiles remaining in exit sprint from safehouse */
    this.sprintBurst = 0;
    /** @type {Set<number>} Safehouse indices already visited (avoids backtracking) */
    this.visitedSH = new Set();
    /** @type {TilePos|null} Next safehouse heading toward */
    this.targetSH = null;
    /** @type {number} Countdown until re-evaluating target safehouse */
    this.targetSHTimer = 0;
    /** @type {number} Cooldown before entering another safehouse after leaving one */
    this.reentryCooldown = 0;
    /** @type {number} Random wander angle for lateral movement */
    this.wanderAngle = Math.random() * Math.PI * 2;
    /** @type {number} Offset into global animFrame for staggered animation */
    this.animOffset = Math.random() * 100;
    /** @type {number} Delay before next scan triggers */
    this.nextScanDelay = CFG.scanDelayBase + Math.random() * CFG.scanDelayVariance;
    /** @type {number} Accumulator toward next scan delay */
    this.scanAccum = 0;
    /** @type {number} Set by catchRunner() — countdown until escape from jail */
    this.captivityTimer = 0;
    /** @type {number} Previous tile position for stuck detection */
    this._prevTileX = this.tileX;
    this._prevTileY = this.tileY;
    /** @type {number} Seconds runner has been effectively immobile */
    this.stuckTimer = 0;
  }

  /**
   * Main update tick. Handles state machine transitions, patrol awareness,
   * safehouse logic, and movement decisions.
   * @param {number} dt Delta time in seconds
   */
  update(dt) {
    if (this.state === RUNNER_STATE.CAUGHT) {
      this.captivityTimer -= dt;
      if (this.captivityTimer <= 0) {
        this.state = RUNNER_STATE.FLEEING;
        totalCaptured--;
        morale = computeMorale();
        this.tileX = CFG.runnerSpawnColMargin + Math.random() * (MAP_COLS - CFG.runnerSpawnColMargin * 2);
        this.tileY = MAP_ROWS - CFG.runnerSpawnRowTop - Math.random() * CFG.runnerSpawnRowHeight;
        spawnParticles(
          this.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
          this.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
          6, '#88ffaa', 15
        );
      }
      return;
    }

    if (this.state === RUNNER_STATE.KILLED || this.state === RUNNER_STATE.FREED) return;

    // ── STUCK DETECTION ──
    // Track whether the runner has moved meaningfully. If immobile for more than
    // one game hour (~20 real seconds), force them out of hiding and push north.
    const moved = Math.abs(this.tileX - this._prevTileX) > 0.05 ||
                  Math.abs(this.tileY - this._prevTileY) > 0.05;
    if (!moved) {
      this.stuckTimer += dt;
    } else {
      this.stuckTimer = Math.max(0, this.stuckTimer - dt * 2); // recover gradually when moving
    }
    this._prevTileX = this.tileX;
    this._prevTileY = this.tileY;

    if (this.stuckTimer >= CFG.runnerStuckTimeout) {
      if (this.state === RUNNER_STATE.HIDING) {
        this._leaveSafehouse(false);
      } else {
        this.isScanning = false;
        this.scanTimer = 0;
        this.scanAccum = 0;
      }
      this.isFleeing = true;
      this.isDashing = true;
      this.dashTimer = 0;
      this.stuckTimer = 0;
      showToast('A freedom seeker shook off exhaustion and pushed onward!', 'info');
    }

    const row = Math.round(this.tileY);
    const col = Math.round(this.tileX);

    if (row < CFG.freedomRowThreshold) {
      this.state = RUNNER_STATE.FREED;
      totalFreed++;
      morale = computeMorale();
      spawnParticles(
        this.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
        this.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
        CFG.freedParticleCount, CFG.freedParticleColor, CFG.freedParticleSpread
      );
      emitEvent('runner_freed', { count: totalFreed });
      return;
    }

    let nearestPatrolDist = Infinity;
    let nearestP = null;
    for (const p of queryPatrolsNear(this.tileX, this.tileY)) {
      const d = Math.sqrt(Math.pow(p.tileX - this.tileX, 2) + Math.pow(p.tileY - this.tileY, 2));
      if (d < nearestPatrolDist) { nearestPatrolDist = d; nearestP = p; }
    }

    const patrolNearby = nearestPatrolDist < RUNNER_CAUTION_RADIUS;

    if (this.state === RUNNER_STATE.HIDING) {
      this.restTimer -= dt;
      const timeRested = RUNNER_SAFEHOUSE_STAY_TIME - this.restTimer;

      this.targetSHTimer -= dt;
      if (this.targetSHTimer <= 0 || this.targetSH === null) {
        this.targetSH = this._findTargetSafehouse();
        this.targetSHTimer = 2;
      }

      const hopDistance = this.targetSH
        ? Math.sqrt(Math.pow(this.targetSH.row - this.tileY, 2) + Math.pow(this.targetSH.col - this.tileX, 2))
        : Infinity;

      const hopThreatened = nearestPatrolDist < hopDistance + CFG.hopThreatBuffer;

      if (this.restTimer <= 0) {
        this._leaveSafehouse(hopThreatened);
        return;
      }

      if (timeRested < CFG.minRestBeforeEarlyLeave) return;

      if (hopThreatened) return;

      let closerNorthSH = false;
      for (let i = 0; i < safeHousePositions.length; i++) {
        if (this.visitedSH.has(i)) continue;
        const sh = safeHousePositions[i];
        if (sh.row >= this.tileY - 0.5) continue;
        const d = Math.sqrt(Math.pow(sh.row - this.tileY, 2) + Math.pow(sh.col - this.tileX, 2));
        if (d < CFG.closerSafehouseRadius) { closerNorthSH = true; break; }
      }
      if (closerNorthSH) {
        this._leaveSafehouse(hopThreatened);
        return;
      }
    }
    this.isFleeing = nearestPatrolDist < RUNNER_FLEE_RADIUS;

    if (this.reentryCooldown > 0) this.reentryCooldown -= dt;

    if (this.reentryCooldown <= 0) {
      for (const sh of safeHousePositions) {
        const d = Math.sqrt(Math.pow(sh.row - this.tileY, 2) + Math.pow(sh.col - this.tileX, 2));
        if (d < CFG.safehouseEntryRadius) {
          this.state = RUNNER_STATE.HIDING;
          this.safehouseTile = sh;
          this.restTimer = RUNNER_SAFEHOUSE_STAY_TIME * (CFG.restTimeFactorLow + Math.random() * CFG.restTimeFactorRange);
          this.tileX = sh.col;
          this.tileY = sh.row;
          this.isFleeing = false;
          this.isDashing = false;
          this.dashTimer = 0;
          const shIdx = safeHousePositions.indexOf(sh);
          if (shIdx >= 0) this.visitedSH.add(shIdx);
          morale = Math.min(1, morale + RUNNER_SAFEHOUSE_MORALE);
          return;
        }
      }
    }

    this.targetSHTimer -= dt;
    if (this.targetSHTimer <= 0 || this.targetSH === null) {
      this.targetSH = this._findTargetSafehouse();
      this.targetSHTimer = 2;
    }
    const targetSH = this.targetSH;

    if (this.isScanning) {
      this.scanTimer -= dt;
      if (this.scanTimer <= 0) {
        this.isScanning = false;
        this.nextScanDelay = CFG.scanDelayBase + Math.random() * CFG.scanDelayVariance;
        this.scanAccum = 0;
      }
      this._move(0, CFG.cautiousMoveDrift, dt);
      return;
    }

    this.scanAccum += dt;
    if (this.scanAccum >= this.nextScanDelay && !this.isFleeing) {
      this.isScanning = true;
      this.scanTimer = RUNNER_SCAN_DURATION * (patrolNearby ? 1.5 : 1);
      this.isDashing = false;
      this.dashTimer = 0;
      this._move(0, CFG.cautiousMoveDrift, dt);
      return;
    }

    let dx = 0, dy = 0;
    let spd = this.baseSpeed;
    const currentTile = worldMap[row]?.[col];
    const hasCover = isCoverTile(currentTile);
    const surroundCover = coverAround(row, col);

    if (this.isFleeing) {
      spd = RUNNER_SPRINT_SPEED;
      dy = -1;
      if (nearestP) {
        const awayX = this.tileX - nearestP.tileX;
        dx = Math.sign(awayX) * 0.6;
      }
      this.isDashing = false;
      this.dashTimer = 0;
    } else if (targetSH) {
      spd = this.baseSpeed;
      const shDx = targetSH.col - this.tileX;
      const shDy = targetSH.row - this.tileY;
      dx = shDx;
      dy = shDy;
      this.isDashing = false;
      this.dashTimer = 0;
    } else if (hasCover || surroundCover >= 3) {
      spd = this.baseSpeed * 0.6;
      dy = -0.7;
      this.wanderAngle += (Math.random() - 0.5) * 0.3;
      dx = Math.sin(this.wanderAngle) * 0.25;
      this.isDashing = false;
      this.dashTimer = 0;
    } else if (!patrolNearby && !hasCover) {
      if (this.dashTimer < RUNNER_DASH_MAX) {
        spd = RUNNER_DASH_SPEED;
        this.isDashing = true;
        this.dashTimer += dt;
        dy = -1;
        this.wanderAngle += (Math.random() - 0.5) * 0.2;
        dx = Math.sin(this.wanderAngle) * 0.2;
      } else {
        this.isDashing = false;
        this.dashTimer = 0;
        this.isScanning = true;
        this.scanTimer = 1 + Math.random() * 1.5;
        this._move(0, CFG.cautiousMoveDrift, dt);
        return;
      }
    } else {
      spd = this.baseSpeed * 0.8;
      dy = -0.8;
      const coverBias = this._findCoverDirection(row, col);
      dx = coverBias.x * 0.4;
      this.wanderAngle += (Math.random() - 0.5) * 0.4;
      dx += Math.sin(this.wanderAngle) * 0.2;
      this.isDashing = false;
      this.dashTimer = 0;
    }

    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 0) { dx /= len; dy /= len; }

    if (currentTile === TILES.WATER) spd *= CFG.waterSpeedMult;
    else if (currentTile === TILES.DENSE_FOREST) spd *= CFG.denseForestSpeedMult;
    else if (currentTile === TILES.FOREST) spd *= CFG.forestSpeedMult;

    this._move(dx * spd, dy * spd, dt);
  }

  /**
   * Exit the current safehouse and resume fleeing.
   * @param {boolean} hopThreatened Whether a patrol threatens the next leg
   */
  _leaveSafehouse(hopThreatened) {
    this.state = RUNNER_STATE.FLEEING;
    const shIdx = this.safehouseTile != null ? safeHousePositions.indexOf(this.safehouseTile) : -1;
    if (shIdx >= 0) this.visitedSH.add(shIdx);
    this.safehouseTile = null;
    this.tileY -= CFG.stepNorthOnLeave;
    this.reentryCooldown = CFG.safehouseReentryCooldown;
    if (!hopThreatened && this.targetSH) {
      this.isScanning = false;
    } else {
      this.isScanning = true;
      this.scanTimer = RUNNER_SCAN_DURATION;
    }
  }

  /**
   * Move the runner by velocity vector, clamping to map bounds and walkable tiles.
   * Falls back to axis-independent movement if diagonal is blocked.
   * @param {number} vx Velocity in tiles/sec (x-axis)
   * @param {number} vy Velocity in tiles/sec (y-axis)
   * @param {number} dt Delta time in seconds
   */
  _move(vx, vy, dt) {
    const newX = this.tileX + vx * dt;
    const newY = this.tileY + vy * dt;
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
   * Search for the nearest cover tile (forest, house, ruins) within radius.
   * @param {number} row Current tile row
   * @param {number} col Current tile column
   * @returns {{ x: number, y: number }} Direction vector toward best cover
   */
  _findCoverDirection(row, col) {
    let bestDir = { x: 0, y: -1 };
    let bestDist = Infinity;
    const radius = CFG.coverSearchRadius;
    for (let dr = -radius; dr <= 0; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        const r = row + dr, c = col + dc;
        if (r >= 0 && r < MAP_ROWS && c >= 0 && c < MAP_COLS) {
          if (isCoverTile(worldMap[r][c])) {
            const dist = Math.abs(dr) + Math.abs(dc);
            if (dist < bestDist) {
              bestDist = dist;
              bestDir = { x: Math.sign(dc), y: Math.sign(dr) || -1 };
            }
          }
        }
      }
    }
    return bestDir;
  }

  /**
   * Pick the closest unvisited safehouse to the north, within max distance.
   * @returns {TilePos|null} Target safehouse position, or null if none available
   */
  _findTargetSafehouse() {
    let best = null;
    let bestDist = Infinity;
    for (let i = 0; i < safeHousePositions.length; i++) {
      const sh = safeHousePositions[i];
      if (this.visitedSH.has(i)) continue;
      if (sh.row >= this.tileY - 0.5) continue;
      const d = Math.sqrt(Math.pow(sh.row - this.tileY, 2) + Math.pow(sh.col - this.tileX, 2));
      if (d < bestDist && d < CFG.targetSHMaxDist) {
        bestDist = d;
        best = sh;
      }
    }
    return best;
  }
}

/** @type {number} Seconds until next pruning sweep */
let pruneTimer = 0;

/**
 * Called each frame. Ticks recruitment timer, spawns runners if pool allows,
 * and prunes freed/killed runners periodically to keep arrays small.
 * @param {number} dt Delta time in seconds
 */
function updateRecruitment(dt) {
  recruitmentTimer -= dt;
  if (recruitmentTimer <= 0) {
    recruitRunner();
    recruitmentTimer = RECRUIT_INTERVAL_BASE * (1.5 - morale);
  }

  pruneTimer += dt;
  if (pruneTimer >= CFG.pruneInterval) {
    pruneTimer = 0;
    runners = runners.filter(r => r.state !== RUNNER_STATE.FREED && r.state !== RUNNER_STATE.KILLED);
  }
}

/** Reset runner state and seed the initial group of active runners */
function initRunners() {
  runners = [];
  totalFreed = 0;
  totalCaptured = 0;
  totalKilled = 0;
  totalRecruited = 0;
  morale = MORALE_NEUTRAL;
  recruitmentTimer = CFG.initialRecruitDelay;

  for (let i = 0; i < RUNNER_ACTIVE_MIN; i++) {
    const r = new Runner(i);
    runners.push(r);
    totalRecruited++;
  }
}

/**
 * Gather current runner statistics for the HUD.
 * @returns {{ fleeing: number, hiding: number, caught: number, freed: number,
 *             totalFreed: number, totalCaptured: number, totalKilled: number,
 *             totalRecruited: number, remaining: number, currentlyHeld: number,
 *             morale: number }}
 */
function getRunnerStats() {
  let fleeing = 0, hiding = 0, caught = 0, freed = 0;
  runners.forEach(r => {
    switch (r.state) {
      case RUNNER_STATE.FLEEING: fleeing++; break;
      case RUNNER_STATE.HIDING:  hiding++; break;
      case RUNNER_STATE.CAUGHT:  caught++; break;
      case RUNNER_STATE.FREED:   freed++; break;
    }
  });
  return {
    fleeing, hiding, caught, freed,
    totalFreed, totalCaptured, totalKilled, totalRecruited,
    remaining: RUNNER_POOL_SIZE - totalRecruited,
    currentlyHeld: caught,
    morale
  };
}
