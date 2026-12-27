/* ===== PATROL SYSTEM ===== */

/** @type {Patrol[]} Active enemy patrols on the map */
let patrols = [];

/** Patrol finite-state machine states */
const PATROL_STATE = {
  PATROLLING: 0,  // following waypoint route
  CHASING: 1,     // pursuing a detected runner
  SEARCHING: 2,   // wandering after losing target
};

/**
 * Enemy patrol that follows a waypoint route, chases runners it detects,
 * and searches briefly after losing a target.
 */
class Patrol {
  /**
   * @param {number} startRow Starting tile row
   * @param {number} startCol Starting tile column
   * @param {TilePos[]} route Ordered waypoints forming a loop
   */
  constructor(startRow, startCol, route) {
    /** @type {number} Tile-space x position */
    this.tileX = startCol;
    /** @type {number} Tile-space y position */
    this.tileY = startRow;
    /** @type {number} Facing direction (DIRS enum) */
    this.dir = DIRS.DOWN;
    /** @type {number} Current FSM state (PATROL_STATE) */
    this.state = PATROL_STATE.PATROLLING;
    /** @type {TilePos[]} Waypoint route (looped) */
    this.route = route || [];
    /** @type {number} Index into route array */
    this.routeIndex = 0;
    /** @type {Runner|null} Runner currently being chased */
    this.chaseTarget = null;
    /** @type {number} Seconds remaining in chase before giving up */
    this.chaseTimer = 0;
    /** @type {number} Seconds remaining in search behavior */
    this.searchTimer = 0;
    /** @type {{ x: number, y: number }} Center of current search area */
    this.searchCenter = { x: startCol, y: startRow };
    /** @type {number} Animation frame counter */
    this.animFrame = 0;
  }

  /**
   * Main update tick. Evaluates detection range, spots runners,
   * and dispatches to the current FSM state handler.
   * @param {number} dt Delta time in seconds
   */
   update(dt) {
     this.animFrame += dt * 10;

     const pRow = Math.round(this.tileY);
     const pCol = Math.round(this.tileX);
     const nearSH = isNearSafehouse(this.tileX, this.tileY);

     let detectRange = PATROL_DETECT_RANGE;
     if (isInForest(pRow, pCol)) {
       detectRange *= (1 - PATROL_FOREST_PENALTY);
     }
     if (nearSH) {
       detectRange *= (1 - PATROL_SAFEHOUSE_PENALTY);
     }

     let nearestRunner = null;
     let nearestDist = Infinity;
     for (const r of queryRunnersNear(this.tileX, this.tileY)) {
       if (r.state === RUNNER_STATE.HIDING) continue;
       const d = Math.sqrt(
         Math.pow(r.tileX - this.tileX, 2) + Math.pow(r.tileY - this.tileY, 2)
       );
       if (d < detectRange && d < nearestDist) {
         nearestDist = d;
         nearestRunner = r;
       }
     }

    if (nearestRunner && !this.chaseTarget) {
      this.state = PATROL_STATE.CHASING;
      this.chaseTarget = nearestRunner;
      this.chaseTimer = CFG.patrolChaseTimer;
    }

    switch (this.state) {
      case PATROL_STATE.PATROLLING:
        this._moveAlongRoute(dt, PATROL_SPEED);
        break;

      case PATROL_STATE.CHASING:
        this._handleChase(dt);
        break;

      case PATROL_STATE.SEARCHING:
        this.searchTimer -= dt;
        this._wanderAround(dt, this.searchCenter);
        if (this.searchTimer <= 0) {
          this.state = PATROL_STATE.PATROLLING;
          this._resumeRoute();
        }
        break;
    }
  }

  /* ---- PRIVATE METHODS ---- */

  /**
   * Move toward the next waypoint along the patrol route.
   * Skips to the next waypoint if blocked or arrived.
   * @param {number} dt Delta time in seconds
   * @param {number} speed Movement speed in tiles/sec
   */
  _moveAlongRoute(dt, speed) {
    if (this.route.length === 0) return;
    const target = this.route[this.routeIndex];
    const dx = target.col - this.tileX;
    const dy = target.row - this.tileY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < CFG.waypointArrivalThreshold) {
      this.routeIndex = (this.routeIndex + 1) % this.route.length;
      return;
    }
    const nx = dx / dist, ny = dy / dist;
    this.dir =
      Math.abs(nx) > Math.abs(ny)
        ? nx > 0
          ? DIRS.RIGHT
          : DIRS.LEFT
        : ny > 0
        ? DIRS.DOWN
        : DIRS.UP;
    let effSpeed = speed;
    if (worldMap[Math.round(this.tileY)]?.[Math.round(this.tileX)] === TILES.WATER) {
      effSpeed *= 0.25;
    }
    const newX = this.tileX + nx * effSpeed * dt;
    const newY = this.tileY + ny * effSpeed * dt;
    if (isWalkable(Math.round(newY), Math.round(newX))) {
      this.tileX = newX;
      this.tileY = newY;
    } else {
      this.routeIndex = (this.routeIndex + 1) % this.route.length;
    }
  }

  /**
   * Chase the current target runner. Transitions to SEARCHING if the runner
   * hides, gets caught, or the chase timer expires. Attempts catch on proximity.
   * @param {number} dt Delta time in seconds
   */
   _handleChase(dt) {
     if (this.chaseTarget && this.chaseTarget.state === RUNNER_STATE.HIDING) {
       this.state = PATROL_STATE.PATROLLING;
       this.chaseTarget = null;
       this._resumeRoute();
       return;
     }
    if (!this.chaseTarget ||
        this.chaseTarget.state === RUNNER_STATE.CAUGHT ||
        this.chaseTarget.state === RUNNER_STATE.FREED) {
      this.state = PATROL_STATE.SEARCHING;
      this.searchTimer = CFG.patrolSearchTimer;
      this.searchCenter = { x: this.tileX, y: this.tileY };
      this.chaseTarget = null;
      return;
    }
    this._chaseEntity(this.chaseTarget, dt);
    this.chaseTimer -= dt;
    if (this.chaseTimer <= 0 || !this.chaseTarget) {
      this.state = PATROL_STATE.SEARCHING;
      this.searchTimer = CFG.patrolSearchTimer;
      this.searchCenter = { x: this.tileX, y: this.tileY };
      this.chaseTarget = null;
    } else {
      const actualDist = Math.sqrt(
        Math.pow(this.chaseTarget.tileX - this.tileX, 2) +
        Math.pow(this.chaseTarget.tileY - this.tileY, 2)
      );
      if (actualDist < PATROL_CATCH_RANGE && Math.random() < PATROL_CATCH_CHANCE) {
        catchRunner(this.chaseTarget);
      }
    }
  }

  /**
   * Move toward a target entity at chase speed, with terrain penalties.
   * @param {{ tileX: number, tileY: number }} target The entity being chased
   * @param {number} dt Delta time in seconds
   */
  _chaseEntity(target, dt) {
    const dx = target.tileX - this.tileX;
    const dy = target.tileY - this.tileY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist < CFG.chaseAbortDist) return;
    const nx = dx / dist, ny = dy / dist;
    this.dir =
      Math.abs(nx) > Math.abs(ny)
        ? nx > 0
          ? DIRS.RIGHT
          : DIRS.LEFT
        : ny > 0
        ? DIRS.DOWN
        : DIRS.UP;
    const inForest = isInForest(Math.round(this.tileY), Math.round(this.tileX));
    const nearSH = isNearSafehouse(this.tileX, this.tileY);
    let chSpeed = PATROL_CHASE_SPEED;
    if (inForest) chSpeed *= CFG.chaseForestSpeedMult;
    if (nearSH) chSpeed *= (1 - PATROL_SAFEHOUSE_PENALTY);
    if (worldMap[Math.round(this.tileY)]?.[Math.round(this.tileX)] === TILES.WATER) {
      chSpeed *= 0.25;
    }
    const newX = this.tileX + nx * chSpeed * dt;
    const newY = this.tileY + ny * chSpeed * dt;
    if (isWalkable(Math.round(newY), Math.round(newX))) {
      this.tileX = newX;
      this.tileY = newY;
    }
  }

  /**
   * Wander in a circle around a center point during search behavior.
   * @param {number} dt Delta time in seconds
   * @param {{ x: number, y: number }} center Search area center
   */
  _wanderAround(dt, center) {
    const angle = Date.now() * 0.001 + patrols.indexOf(this) * 2;
    let wanderSpeed = PATROL_SPEED * 0.5;
    if (worldMap[Math.round(this.tileY)]?.[Math.round(this.tileX)] === TILES.WATER) {
      wanderSpeed *= 0.25;
    }
    const nx = Math.cos(angle) * wanderSpeed * dt;
    const ny = Math.sin(angle) * wanderSpeed * dt;
    const newX = this.tileX + nx;
    const newY = this.tileY + ny;
    if (Math.sqrt(
      Math.pow(newX - center.x, 2) + Math.pow(newY - center.y, 2)
    ) < CFG.patrolWanderRadius) {
      if (isWalkable(Math.round(newY), Math.round(newX))) {
        this.tileX = newX;
        this.tileY = newY;
      }
    }
  }

  /** Snap back to the nearest waypoint on the route after search or chase ends */
  _resumeRoute() {
    let minD = Infinity, idx = 0;
    this.route.forEach((wp, i) => {
      const d = Math.pow(wp.col - this.tileX, 2) + Math.pow(wp.row - this.tileY, 2);
      if (d < minD) { minD = d; idx = i; }
    });
    this.routeIndex = idx;
  }
}

/** Clear existing patrols and spawn a fixed set of patrol routes */
function initPatrols() {
  patrols = [];

  patrols.push(new Patrol(50, 5, [
    { row: 50, col: 5 }, { row: 50, col: MAP_COLS - 5 },
    { row: 46, col: MAP_COLS - 5 }, { row: 46, col: 5 },
  ]));

  patrols.push(new Patrol(35, Math.floor(MAP_COLS / 2), [
    { row: 35, col: Math.floor(MAP_COLS/2) },
    { row: 20, col: Math.floor(MAP_COLS/2) },
    { row: 20, col: 8 },
    { row: 30, col: 8 },
    { row: 30, col: Math.floor(MAP_COLS/2) },
  ]));

  patrols.push(new Patrol(25, MAP_COLS - 10, [
    { row: 25, col: MAP_COLS - 10 },
    { row: 15, col: MAP_COLS - 10 },
    { row: 15, col: MAP_COLS - 20 },
    { row: 25, col: MAP_COLS - 20 },
  ]));

  patrols.push(new Patrol(15, 10, [
    { row: 15, col: 10 },
    { row: 15, col: MAP_COLS - 10 },
    { row: 10, col: MAP_COLS - 10 },
    { row: 10, col: 10 },
  ]));

  patrols.push(new Patrol(42, riverColumn - 3, [
    { row: 42, col: riverColumn - 3 },
    { row: 30, col: riverColumn - 3 },
    { row: 30, col: riverColumn + 5 },
    { row: 42, col: riverColumn + 5 },
  ]));

  patrols.push(new Patrol(55, 20, [
    { row: 55, col: 20 },
    { row: 55, col: 40 },
    { row: 50, col: 40 },
    { row: 50, col: 20 },
  ]));
}

/**
 * Check if a patrol or player is within safehouse detection radius.
 * @param {number} px Tile-space x position
 * @param {number} py Tile-space y position
 * @returns {boolean}
 */
function isNearSafehouse(px, py) {
  for (const sh of safeHousePositions) {
    const d = Math.sqrt(Math.pow(sh.row - py, 2) + Math.pow(sh.col - px, 2));
    if (d < PATROL_SAFEHOUSE_RADIUS) return true;
  }
  return false;
}

/** Tick all patrols forward. Skips if the game is over. @param {number} dt */
function updatePatrols(dt) {
  if (gameOver) return;
  patrols.forEach(p => p.update(dt));
}

/**
 * Handle the capture of a runner by a patrol. 10% chance of death,
 * otherwise teleports to jail with a captivity countdown timer.
 * @param {Runner} runner The runner being caught
 */
function catchRunner(runner) {
  if (Math.random() < CFG.captureKillChance) {
    runner.state = RUNNER_STATE.KILLED;
    totalKilled++;
    spawnParticles(
      runner.tileX * TILE_SIZE + TILE_SIZE/2 - camera.x,
      runner.tileY * TILE_SIZE + TILE_SIZE/2 - camera.y,
      CFG.caughtParticleCount, '#ff0000', CFG.caughtParticleSpread
    );
    showToast('A freedom seeker was slain. The price of liberty is blood.', 'warning');
    morale = computeMorale();
    emitEvent('runner_killed', { count: totalKilled });
    return;
  }

  runner.state = RUNNER_STATE.CAUGHT;
  runner.captivityTimer = CFG.captivityDuration;
  if (jailPosition) {
    runner.tileX = jailPosition.col + (Math.random() - 0.5) * 0.5;
    runner.tileY = jailPosition.row + (Math.random() - 0.5) * 0.5;
  }
  totalCaptured++;
  morale = computeMorale();
  spawnParticles(
    runner.tileX * TILE_SIZE + TILE_SIZE/2 - camera.x,
    runner.tileY * TILE_SIZE + TILE_SIZE/2 - camera.y,
    CFG.caughtParticleCount, CFG.caughtParticleColor, CFG.caughtParticleSpread
  );
  showToast('A freedom seeker was recaptured and taken to the pen!', 'warning');
  emitEvent('runner_caught', { count: totalCaptured });
  emitEvent('runner_jailed', { count: totalCaptured });
}

/**
 * Check if any patrol is near the player. Accounts for 99% stealth bonus.
 * @param {number} px Player tile-space x
 * @param {number} py Player tile-space y
 * @returns {boolean}
 */
function isPatrolNearbyPlayer(px, py) {
  if (Math.random() > (1 - PLAYER_STEALTH)) return false;
  const alertRange = PATROL_DETECT_RANGE * 1.5;
  return patrols.some(p => {
    const d = Math.sqrt(Math.pow(p.tileX - px, 2) + Math.pow(p.tileY - py, 2));
    return d < alertRange;
  });
}
