/* ===== SPECIAL NPC AGENTS ===== */
/**
 * Three NPC types beyond runners, patrols, and the player Conductor:
 * - NPCConductor: ally who roams the map converting buildings into stations.
 * - Arsonist: wanders near stations and attempts to burn them down (low success rate).
 * - Fighter: travels with freedom seekers; ambushes patrols and Arsonists from cover to protect the line.
 */

// ── Milestone counters ────────────────────────────────────────
let totalArsonistsKilled = 0;   // arsonists slain by anyone (player, fighter, retaliation)
let totalFighterDeaths = 0;    // fighters killed in combat
let totalNPCStations = 0;      // stations created by NPC conductors
let totalPatrolsKilled = 0;    // patrols eliminated by fighters
let totalStationsBurned = 0;   // stations burned down by Arsonists
let arsonistEscalationDone = false; // tracks whether the second arsonist was already spawned

/* ── NPC CONDUCTOR ───────────────────────────────────────── */

const NPC_CONDUCTOR_SPEED = 1.8;                  // tiles/sec — brisk but slower than player
  const NPC_CONDUCTOR_CONVERT_RANGE = 2;            // tiles — must be this close to attempt conversion
  const NPC_CONDUCTOR_CONVERT_CHANCE = 0.55;        // base chance before conductor-type bonus
  const NPC_CONDUCTOR_CONVERT_TIMER = 3;            // seconds the conversion animation takes
  const NPC_CONDUCTOR_RECONSIDER_INTERVAL = 4;      // seconds between re-picking a target building

  /** @type {NPCConductor[]} Active NPC conductors on the map */
  let npcConductors = [];

  /**
   * Ally conductor who autonomously seeks unconverted buildings and tries
   * to turn them into stations, just like the player — only slower and with
   * lower persuasion odds. Each conductor has a unique identity drawn from
   * CFG.conductorTypes.
   * @param {{ name:string, sashColor:string, speedMod:number, convertBonus:number }} [typeDef]
   */
  class NPCConductor {
    constructor(typeDef) {
      /** @type {string} Display name */
      this.name = typeDef ? typeDef.name : 'Unknown';
      /** @type {string} Hex color for sash accent */
      this.sashColor = typeDef ? typeDef.sashColor : '#4a7a4a';
      /** @type {number} Effective movement speed */
      this.speed = NPC_CONDUCTOR_SPEED * (typeDef ? typeDef.speedMod : 1);
      /** @type {number} Effective conversion chance */
      this.convertChance = NPC_CONDUCTOR_CONVERT_CHANCE + (typeDef ? typeDef.convertBonus : 0);
      /** @type {number} Tile-space x */
      this.tileX = MAP_COLS * 0.3 + Math.random() * (MAP_COLS * 0.4);
      /** @type {number} Tile-space y — spawns in the southern third */
      this.tileY = MAP_ROWS * 0.5 + Math.random() * (MAP_ROWS * 0.35);
    /** @type {number} Facing direction */
    this.dir = DIRS.UP;
    /** @type {boolean} Currently mid-conversion at a building */
    this.converting = false;
    /** @type {number} Seconds remaining in current conversion attempt */
    this.convertTimer = 0;
    /** @type {{ row: number, col: number, idx: number }|null} Building being converted */
    this.pendingHouse = null;
    /** @type {{ row: number, col: number, idx: number }|null} Target building to walk toward */
    this.targetBuilding = null;
    /** @type {Set<number>} Indices of buildings already attempted (success or fail) */
    this.attemptedHouses = new Set();
    /** @type {number} Countdown until re-evaluating target */
    this.reconsiderTimer = NPC_CONDUCTOR_RECONSIDER_INTERVAL;
    /** @type {number} Animation frame offset */
    this.animOffset = Math.random() * 100;
    /** @type {number} Wander angle when idle */
    this.wanderAngle = Math.random() * Math.PI * 2;
  }

  /**
   * Main update tick. Converts buildings when in range, walks toward targets,
   * otherwise wanders northward seeking opportunity.
   * @param {number} dt Delta time in seconds
   */
  update(dt) {
    // Handle active conversion
    if (this.converting) {
      this.convertTimer -= dt;
      if (this.convertTimer <= 0) {
        this._resolveConversion();
      }
      return;
    }

    // Reconsider target periodically
    this.reconsiderTimer -= dt;
    if (this.reconsiderTimer <= 0 || this.targetBuilding === null) {
      this.targetBuilding = this._pickTargetBuilding();
      this.reconsiderTimer = NPC_CONDUCTOR_RECONSIDER_INTERVAL;
    }

    // If we have a target, walk toward it
    if (this.targetBuilding) {
      const dx = this.targetBuilding.col - this.tileX;
      const dy = this.targetBuilding.row - this.tileY;
      const dist = Math.sqrt(dx * dx + dy * dy);

      // Arrived — try conversion if in range
      if (dist < NPC_CONDUCTOR_CONVERT_RANGE) {
        this._attemptConversion(this.targetBuilding);
        return;
      }

      // Walk toward building
      if (dist > 0.3) {
        const nx = dx / dist, ny = dy / dist;
        this.dir = Math.abs(nx) > Math.abs(ny)
          ? nx > 0 ? DIRS.RIGHT : DIRS.LEFT
          : ny > 0 ? DIRS.DOWN : DIRS.UP;
        const newX = this.tileX + nx * this.speed * dt;
        const newY = this.tileY + ny * this.speed * dt;
        if (isWalkable(Math.round(newY), Math.round(newX))) {
          this.tileX = newX;
          this.tileY = newY;
        } else {
          // Blocked — abandon this target
          this.targetBuilding = null;
        }
      }
    } else {
      // No target — wander north slowly
      this._wanderNorth(dt);
    }

    // Clamp to map bounds
    this.tileX = Math.max(0.5, Math.min(MAP_COLS - 1.5, this.tileX));
    this.tileY = Math.max(0.5, Math.min(MAP_ROWS - 2, this.tileY));
  }

  /**
   * Pick the nearest unconverted, unattempted building to the north.
   * Prefers buildings closer to freedom (smaller row values).
   * @returns {{row:number,col:number,idx:number}|null}
   */
  _pickTargetBuilding() {
    let best = null, bestScore = Infinity;
    for (let i = 0; i < housePositions.length; i++) {
      if (this.attemptedHouses.has(i)) continue;
      const h = housePositions[i];
      // Skip if tile is no longer a house (may have been overwritten)
      if (worldMap[h.row][h.col] !== TILES.HOUSE) continue;
      const d = Math.sqrt(Math.pow(h.row - this.tileY, 2) + Math.pow(h.col - this.tileX, 2));
      // Score favors northern buildings (lower row = better) then proximity
      const score = h.row * 10 + d;
      if (score < bestScore) {
        bestScore = score;
        best = { row: h.row, col: h.col, idx: i };
      }
    }
    return best;
  }

  /** Begin converting the target building. */
  _attemptBuilding(b) {
    this.converting = true;
    this.convertTimer = NPC_CONDUCTOR_CONVERT_TIMER;
    this.pendingHouse = b;
  }

  /** Resolve the conversion after the timer expires. */
  _resolveConversion() {
    const h = this.pendingHouse;
    if (!h) { this.converting = false; return; }

    this.attemptedHouses.add(h.idx);

    let chance = this.convertChance;
    // Nearby seekers boost chances, same formula as player
    let nearbyRunners = 0;
    for (const r of runners) {
      if (r.state === RUNNER_STATE.CAUGHT || r.state === RUNNER_STATE.FREED) continue;
      const d = Math.sqrt(Math.pow(r.tileX - h.col, 2) + Math.pow(r.tileY - h.row, 2));
      if (d < CFG.conversionNearbyRunnerRadius) nearbyRunners++;
    }
    chance += nearbyRunners * CFG.conversionPerRunnerBonus;
    chance = Math.min(CFG.conversionChanceCap, chance);

    if (Math.random() < chance) {
      worldMap[h.row][h.col] = TILES.SAFEHOUSE;
      safeHousePositions.push({ row: h.row, col: h.col });
      morale = Math.min(1, morale + SAFEHOUSE_MORALE_BOOST);
      totalNPCStations++;
      showToast(`${this.name} established a station!`, 'success');
      spawnParticles(
        h.col * TILE_SIZE + TILE_SIZE / 2 - camera.x,
        h.row * TILE_SIZE + TILE_SIZE / 2 - camera.y,
        CFG.convertSuccessParticleCount, CFG.convertSuccessParticleColor, CFG.convertSuccessParticleSpread
      );
      emitEvent('npc_station_created', { count: totalNPCStations });
    } else {
      showToast(`${this.name} tried to convert a building… but was turned away.`, 'info');
      spawnParticles(
        h.col * TILE_SIZE + TILE_SIZE / 2 - camera.x,
        h.row * TILE_SIZE + TILE_SIZE / 2 - camera.y,
        CFG.convertFailParticleCount, CFG.convertFailParticleColor, CFG.convertFailParticleSpread
      );
    }

    this.converting = false;
    this.convertTimer = 0;
    this.pendingHouse = null;
    this.targetBuilding = null;
  }

  /** Alias used from update loop — starts conversion at arrived building. */
  _attemptConversion(b) {
    this._attemptBuilding(b);
  }

  /** Gentle northward wandering when no building target exists. */
  _wanderNorth(dt) {
    this.wanderAngle += (Math.random() - 0.5) * 0.2;
    const dx = Math.sin(this.wanderAngle) * 0.3;
    const dy = -0.6; // steady north bias
    const newX = this.tileX + dx * this.speed * dt;
    const newY = this.tileY + dy * this.speed * dt;
    if (isWalkable(Math.round(newY), Math.round(newX))) {
      this.tileX = newX;
      this.tileY = newY;
    }
    this.tileX = Math.max(0.5, Math.min(MAP_COLS - 1.5, this.tileX));
    this.tileY = Math.max(0.5, Math.min(MAP_ROWS - 2, this.tileY));
  }
}

/* ── ARSONIST ────────────────────────────────────────────── */

const ARSONIST_FIRE_CHANCE = 0.12;       // 12 % chance per attempt
const ARSONIST_ATTEMPT_COOLDOWN = 8;     // seconds between burn attempts
const ARSONIST_SPEED = 0.55;             // tiles/sec — slow, deliberate pace
const ARSONIST_CHASE_SPEED = 1.2;        // tiles/sec while pursuing a runner with patrol backup
const ARSONIST_CATCH_RANGE = 1.0;        // tiles — must be this close to catch a runner
const ARSONIST_CATCH_CHANCE = 0.35;      // 35 % chance per proximity check when chasing
const ARSONIST_ALLIED_PATROL_RADIUS = 6; // tiles — considers a patrol "ally present" within this range
const ARSONIST_FIGHTER_DETECT_RANGE = 5; // tiles — can sense a Freedom Fighter within this range
const ARSONIST_FIGHTER_ATTACK_RANGE = 2; // tiles — close enough to strike a Fighter
const ARSONIST_FIGHTER_STRIKE_CHANCE = 0.4; // 40% hit rate when attacking a Fighter
const ARSONIST_CONDUCTOR_DETECT_RANGE = 5; // tiles — can sense an NPC Conductor within this range
const ARSONIST_CONDUCTOR_KILL_RANGE = 1.2; // tiles — close enough to strike down a Conductor
const ARSONIST_RESPAWN_TIME = 60;        // seconds before a slain arsonist returns
const ARSONIST_DESPAWN_AFTER_BURN = false; // stays alive after burning a station
const ARSONIST_COUNT = 1;                // how many spawn per game (can grow dynamically)

/** @type {Arsonist[]} Active arsonists on the map */
let arsonists = [];

/**
 * Arsonist roams toward the nearest station and tries to set it ablaze.
 * If slain, respawns after ARSONIST_RESPAWN_TIME seconds.
 */
class Arsonist {
  constructor() {
    /** @type {number} Tile-space x */
    this.tileX = 5 + Math.random() * (MAP_COLS - 10);
    /** @type {number} Tile-space y — spawns south of center */
    this.tileY = MAP_ROWS * 0.4 + Math.random() * (MAP_ROWS * 0.4);
    /** @type {number} Facing direction */
    this.dir = DIRS.DOWN;
    /** @type {number} Cooldown until next burn attempt */
    this.attemptTimer = ARSONIST_ATTEMPT_COOLDOWN;
    /** @type {boolean} Currently walking toward a station target */
    this.hasTarget = false;
    /** @type {{ row: number, col: number }|null} Target station tile */
    this.targetStation = null;
    /** @type {number} Animation frame offset */
    this.animOffset = Math.random() * 100;
    /** @type {number} Wander angle when no target */
    this.wanderAngle = Math.random() * Math.PI * 2;
    /** @type {boolean} Currently dead, awaiting respawn */
    this.dead = false;
    /** @type {number} Seconds remaining until respawn */
    this.respawnTimer = 0;
    /** @type {Runner|null} Runner being chased (only when allied patrol is near) */
    this.chaseTarget = null;
    /** @type {number} Chase timer countdown */
    this.chaseTimer = 0;
    /** @type {Fighter|null} Fighter being attacked */
    this.fighterTarget = null;
    /** @type {NPCConductor|null} NPC Conductor being hunted */
    this.conductorTarget = null;
  }

  /**
   * Kill this arsonist. Marks them dead and schedules a respawn.
   * Callers should splice him out of the active array afterward.
   */
  kill() {
    this.dead = true;
    this.respawnTimer = ARSONIST_RESPAWN_TIME;
    this.tileX = 5 + Math.random() * (MAP_COLS - 10);
    this.tileY = MAP_ROWS * 0.4 + Math.random() * (MAP_ROWS * 0.4);
    totalArsonistsKilled++;
    emitEvent('arsonist_killed', { count: totalArsonistsKilled });
  }

  /**
   * Respawn a dead arsonist back into action.
   * @returns {boolean} True if this arsonist is now alive again
   */
  tryRespawn(dt) {
    if (!this.dead) return false;
    this.respawnTimer -= dt;
    if (this.respawnTimer <= 0) {
      this.dead = false;
      this.hasTarget = false;
      this.targetStation = null;
      this.chaseTarget = null;
      this.fighterTarget = null;
      this.chaseTimer = 0;
      this.attemptTimer = ARSONIST_ATTEMPT_COOLDOWN;
      showToast('Another Arsonist has appeared on the horizon…', 'warning');
      return true;
    }
    return false;
  }

  /**
   * Check if any patrol is within allied radius.
   * @returns {boolean}
   */
  _hasAllyPatrol() {
    for (const p of patrols) {
      const d = Math.sqrt(
        Math.pow(p.tileX - this.tileX, 2) + Math.pow(p.tileY - this.tileY, 2)
      );
      if (d < ARSONIST_ALLIED_PATROL_RADIUS) return true;
    }
    return false;
  }

  /**
   * Find the nearest live runner within detection range.
   * @returns {Runner|null}
   */
  _nearestRunner(range) {
    let best = null, bestDist = range;
    for (const r of queryRunnersNear(this.tileX, this.tileY)) {
      if (r.state === RUNNER_STATE.CAUGHT || r.state === RUNNER_STATE.FREED ||
          r.state === RUNNER_STATE.KILLED || r.state === RUNNER_STATE.HIDING) continue;
      const d = Math.sqrt(
        Math.pow(r.tileX - this.tileX, 2) + Math.pow(r.tileY - this.tileY, 2)
      );
      if (d < bestDist) { bestDist = d; best = r; }
    }
    return best;
  }

  /**
   * Main update tick. Three modes:
   * 1) Chasing a runner (when an allied patrol is nearby)
   * 2) Burn-seeking (default behavior, targets stations)
   * 3) Wandering (no stations available)
   * @param {number} dt Delta time in seconds
   */
  update(dt) {
    this.attemptTimer -= dt;

    // ── MODE 0: ENGAGING A FREEDOM FIGHTER ──
    const nearbyFighter = this._nearestLiveFighter(ARSONIST_FIGHTER_DETECT_RANGE);
    if (nearbyFighter) {
      this.fighterTarget = nearbyFighter;
      const fDist = Math.sqrt(
        Math.pow(nearbyFighter.tileX - this.tileX, 2) +
        Math.pow(nearbyFighter.tileY - this.tileY, 2)
      );
      if (fDist <= ARSONIST_FIGHTER_ATTACK_RANGE && this.attemptTimer <= 0) {
        this._attackFighter(nearbyFighter);
        this.attemptTimer = ARSONIST_ATTEMPT_COOLDOWN;
        if (nearbyFighter.removed) this.fighterTarget = null;
      } else {
        this._chaseFighter(dt);
      }
      this._clampToMap();
      return;
    }
    this.fighterTarget = null;

    // ── MODE 1: CHASING A RUNNER (patrol alliance) ──
    if (this.chaseTarget && this.chaseTarget.state !== RUNNER_STATE.CAUGHT &&
        this.chaseTarget.state !== RUNNER_STATE.FREED &&
        this.chaseTarget.state !== RUNNER_STATE.KILLED) {
      this._handleChase(dt);
      this._clampToMap();
      return;
    }
    this.chaseTarget = null;

    // If a patrol is nearby, look for runners to chase
    if (this._hasAllyPatrol()) {
      const runner = this._nearestRunner(PATROL_DETECT_RANGE);
      if (runner) {
        this.chaseTarget = runner;
        this.chaseTimer = CFG.patrolChaseTimer;
        showToast('An Arsonist is hunting a freedom seeker alongside patrols!', 'warning');
        this._handleChase(dt);
        this._clampToMap();
        return;
      }
    }

    // ── MODE 2: HUNTING AN NPC CONDUCTOR ──
    const nearbyConductor = this._nearestLiveConductor(ARSONIST_CONDUCTOR_DETECT_RANGE);
    if (nearbyConductor) {
      this.conductorTarget = nearbyConductor;
      const cDist = Math.sqrt(
        Math.pow(nearbyConductor.tileX - this.tileX, 2) +
        Math.pow(nearbyConductor.tileY - this.tileY, 2)
      );
      if (cDist <= ARSONIST_CONDUCTOR_KILL_RANGE && this.attemptTimer <= 0) {
        this._killConductor(nearbyConductor);
        this.attemptTimer = ARSONIST_ATTEMPT_COOLDOWN;
        this.conductorTarget = null;
      } else {
        this._chaseConductor(dt);
      }
      this._clampToMap();
      return;
    }
    this.conductorTarget = null;

    // ── MODE 3: BURN SEEKING ──
    if (safeHousePositions.length > 0) {
      if (!this.hasTarget || this.targetStation === null) {
        this.targetStation = this._nearestStation();
        this.hasTarget = !!this.targetStation;
      }

      if (this.hasTarget) {
        const sh = this.targetStation;
        const dx = sh.col - this.tileX;
        const dy = sh.row - this.tileY;
        const dist = Math.sqrt(dx * dx + dy * dy);

        // Arrived at station — try to burn it
        if (dist < 1.5 && this.attemptTimer <= 0) {
          this._attemptBurn(sh);
    this.attemptTimer = ARSONIST_ATTEMPT_COOLDOWN;
          this.hasTarget = false;
          this.targetStation = null;
          this._clampToMap();
          return;
        }

        // Walk toward station
        if (dist > 0.5) {
          const nx = dx / dist, ny = dy / dist;
          this.dir = Math.abs(nx) > Math.abs(ny)
            ? nx > 0 ? DIRS.RIGHT : DIRS.LEFT
            : ny > 0 ? DIRS.DOWN : DIRS.UP;
          const newX = this.tileX + nx * ARSONIST_SPEED * dt;
          const newY = this.tileY + ny * ARSONIST_SPEED * dt;
          if (isWalkable(Math.round(newY), Math.round(newX))) {
            this.tileX = newX;
            this.tileY = newY;
          }
        }
      }
    }

    // ── MODE 4: WANDERING ──
    this._wander(dt);
    this._clampToMap();
  }

  /**
   * Chase a runner toward capture. Drops chase if runner hides, gets caught,
   * or timer expires. Attempts catch on proximity.
   * @param {number} dt Delta time in seconds
   */
  _handleChase(dt) {
    const target = this.chaseTarget;
    if (!target || target.state === RUNNER_STATE.HIDING ||
        target.state === RUNNER_STATE.CAUGHT || target.state === RUNNER_STATE.FREED ||
        target.state === RUNNER_STATE.KILLED) {
      this.chaseTarget = null;
      return;
    }

    const dx = target.tileX - this.tileX;
    const dy = target.tileY - this.tileY;
    const dist = Math.sqrt(dx * dx + dy * dy);

    if (dist > 0.3) {
      const nx = dx / dist, ny = dy / dist;
      this.dir = Math.abs(nx) > Math.abs(ny)
        ? nx > 0 ? DIRS.RIGHT : DIRS.LEFT
        : ny > 0 ? DIRS.DOWN : DIRS.UP;
      const newX = this.tileX + nx * ARSONIST_CHASE_SPEED * dt;
      const newY = this.tileY + ny * ARSONIST_CHASE_SPEED * dt;
      if (isWalkable(Math.round(newY), Math.round(newX))) {
        this.tileX = newX;
        this.tileY = newY;
      }
    }

    this.chaseTimer -= dt;
    if (this.chaseTimer <= 0) {
      this.chaseTarget = null;
      return;
    }

    // Attempt catch if close enough
    if (dist < ARSONIST_CATCH_RANGE && Math.random() < ARSONIST_CATCH_CHANCE) {
      catchRunner(target);
      this.chaseTarget = null;
    }
  }

  /** Find the closest unburned station. @returns {{row,col}|null} */
  _nearestStation() {
    let best = null, bestDist = Infinity;
    for (const sh of safeHousePositions) {
      const d = Math.sqrt(Math.pow(sh.row - this.tileY, 2) + Math.pow(sh.col - this.tileX, 2));
      if (d < bestDist) { bestDist = d; best = sh; }
    }
    return best;
  }

  /** Attempt to burn the target station. Low odds of success. */
  _attemptBurn(sh) {
    if (Math.random() < ARSONIST_FIRE_CHANCE) {
      const idx = safeHousePositions.indexOf(sh);
      if (idx !== -1) safeHousePositions.splice(idx, 1);
      worldMap[sh.row][sh.col] = TILES.RUINS;
      burnedBuildings.push({ row: sh.row, col: sh.col, timer: BURNED_FLAME_DURATION });
      spawnParticles(
        sh.col * TILE_SIZE + TILE_SIZE / 2 - camera.x,
        sh.row * TILE_SIZE + TILE_SIZE / 2 - camera.y,
        25, '#ff6600', 35
      );
      showToast('A station was burned down! The line weakens.', 'warning');
      morale = Math.max(CFG.moraleFloor, morale - 0.08);
      totalStationsBurned++;
      emitEvent('station_burned', { count: totalStationsBurned });

      // Escalation: after the second burn, a second Arsonist joins the fray
      if (totalStationsBurned >= 2 && !arsonistEscalationDone) {
        arsonistEscalationDone = true;
        const extra = new Arsonist();
        arsonists.push(extra);
        showToast('Another Arsonist rides in from the south… reinforcements!', 'warning');
      }
    } else {
      spawnParticles(
        sh.col * TILE_SIZE + TILE_SIZE / 2 - camera.x,
        sh.row * TILE_SIZE + TILE_SIZE / 2 - camera.y,
        5, '#ccaa66', 10
      );
    }
  }

  /** Find nearest active (non-removed) Fighter within range. @returns {Fighter|null} */
  _nearestLiveFighter(range) {
    let best = null, bestDist = range;
    for (const f of fighters) {
      if (f.removed) continue;
      const d = Math.sqrt(
        Math.pow(f.tileX - this.tileX, 2) + Math.pow(f.tileY - this.tileY, 2)
      );
      if (d < bestDist) { bestDist = d; best = f; }
    }
    return best;
  }

  /** Dash after a Fighter. @param {number} dt */
  _chaseFighter(dt) {
    const target = this.fighterTarget;
    if (!target || target.removed) return;

    let dx = target.tileX - this.tileX;
    let dy = target.tileY - this.tileY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > 0) { dx /= dist; dy /= dist; }

    this.dir = Math.abs(dx) > Math.abs(dy)
      ? dx > 0 ? DIRS.RIGHT : DIRS.LEFT
      : dy > 0 ? DIRS.DOWN : DIRS.UP;

    const newX = this.tileX + dx * ARSONIST_CHASE_SPEED * dt;
    const newY = this.tileY + dy * ARSONIST_CHASE_SPEED * dt;
    if (isWalkable(Math.round(newY), Math.round(newX))) {
      this.tileX = newX;
      this.tileY = newY;
    }
  }

  /** Attack a Fighter at close range. Fighter retaliates immediately. @param {Fighter} target */
  _attackFighter(target) {
    if (Math.random() < ARSONIST_FIGHTER_STRIKE_CHANCE) {
      // Arsonist hits the Fighter
      showToast('An Arsonist struck a Freedom Fighter!', 'warning');
      spawnParticles(
        target.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
        target.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
        12, '#cc3333', 20
      );
      morale = Math.max(0, morale - 0.02);
      target.die();
    } else {
      // Miss — Fighter counter-attacks!
      target._retaliate(this);
    }
  }

  /** Find nearest alive NPC Conductor within range. @returns {NPCConductor|null} */
  _nearestLiveConductor(range) {
    let best = null, bestDist = range;
    for (const c of npcConductors) {
      const d = Math.sqrt(
        Math.pow(c.tileX - this.tileX, 2) + Math.pow(c.tileY - this.tileY, 2)
      );
      if (d < bestDist) { bestDist = d; best = c; }
    }
    return best;
  }

  /** Dash after an NPC Conductor. @param {number} dt */
  _chaseConductor(dt) {
    const target = this.conductorTarget;
    if (!target) return;
    let dx = target.tileX - this.tileX;
    let dy = target.tileY - this.tileY;
    const dist = Math.sqrt(dx * dx + dy * dy);
    if (dist > 0) { dx /= dist; dy /= dist; }
    this.dir = Math.abs(dx) > Math.abs(dy)
      ? dx > 0 ? DIRS.RIGHT : DIRS.LEFT
      : dy > 0 ? DIRS.DOWN : DIRS.UP;
    const newX = this.tileX + dx * ARSONIST_CHASE_SPEED * dt;
    const newY = this.tileY + dy * ARSONIST_CHASE_SPEED * dt;
    if (isWalkable(Math.round(newY), Math.round(newX))) {
      this.tileX = newX;
      this.tileY = newY;
    }
  }

  /** Strike down an NPC Conductor at close range. Removes them from the active array. @param {NPCConductor} target */
  _killConductor(target) {
    showToast(`An Arsonist murdered ${target.name}!`, 'warning');
    spawnParticles(
      target.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
      target.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
      15, '#cc3333', 25
    );
    morale = Math.max(CFG.moraleFloor, morale - 0.06);
    // Remove from active array so they stop updating/rendering
    const idx = npcConductors.indexOf(target);
    if (idx !== -1) npcConductors.splice(idx, 1);
  }

  /** Aimless wandering when no station is reachable */
  _wander(dt) {
    this.wanderAngle += (Math.random() - 0.5) * 0.3;
    const dx = Math.sin(this.wanderAngle) * 0.3;
    const dy = -0.2; // slight northward bias
    const newX = this.tileX + dx * ARSONIST_SPEED * dt;
    const newY = this.tileY + dy * ARSONIST_SPEED * dt;
    if (isWalkable(Math.round(newY), Math.round(newX))) {
      this.tileX = newX;
      this.tileY = newY;
    }
  }

  /** Clamp position to valid map bounds */
  _clampToMap() {
    this.tileX = Math.max(0.5, Math.min(MAP_COLS - 1.5, this.tileX));
    this.tileY = Math.max(0.5, Math.min(MAP_ROWS - 2, this.tileY));
  }
}

/* ── FIGHTER ─────────────────────────────────────────────── */

const FIGHTER_AMBUSH_CHANCE = 0.2;      // 20 % chance per strike attempt
const FIGHTER_AMBUSH_COOLDOWN = 12;     // seconds between attempts
const FIGHTER_ARSONIST_STRIKE_CHANCE = 0.45; // 45% hit rate when engaging an Arsonist directly
const FIGHTER_SPEED = RUNNER_SPEED;     // moves like a normal runner
const FIGHTER_ROAD_SPRINT_SPEED = 3.5;  // tiles/sec — fast dash along roads
const FIGHTER_DETECT_RANGE = 6;         // tiles — can sense patrols/arsonists
const FIGHTER_ARSONIST_PURSUIT_RANGE = 15; // tiles — Fighter hunts any Arsonist in range
const FIGHTER_ARSONIST_ATTACK_RANGE = 2;   // tiles — close enough to strike
const FIGHTER_ESCAPE_SCAN_RADIUS = 8;   // tiles scanned ahead when considering escape
const FIGHTER_OPEN_SPRINT_DISTANCE = 10;// tiles — how far north the fighter sprints into open ground
const FIGHTER_OPEN_SPRINT_CHANCE = 0.005; // per-frame chance while in cover to decide to sprint away
const FIGHTER_RESPAWN_TIME = 60;        // seconds before a dead/freed fighter returns
const FIGHTER_COUNT = 2;                // up to 2 fighters on the board

/** @type {Fighter[]} Active fighters on the map */
let fighters = [];

/**
 * Fighter travels alongside freedom seekers, protecting them by ambushing
 * patrols and Arsonists from cover. Sprints along roads, seeks forest when
 * no hostiles are nearby, and attempts to escape north when the coast is
 * clear. Removed for 60 s after death or escape, then respawns at bottom.
 */
class Fighter {
  constructor() {
    /** @type {number} Tile-space x — prefers spawning inside forest */
    this.tileX = CFG.runnerSpawnColMargin + Math.random() * (MAP_COLS - CFG.runnerSpawnColMargin * 2);
    /** @type {number} Tile-space y */
    this.tileY = MAP_ROWS - CFG.runnerSpawnRowTop - Math.random() * CFG.runnerSpawnRowHeight;
    // Try to relocate into nearby forest if spawned in the open
    if (!isInForest(Math.round(this.tileY), Math.round(this.tileX))) {
      const dir = this._nearestForestDirection();
      if (dir) {
        for (let step = 0; step < 8; step++) {
          const nx = this.tileX + dir.x;
          const ny = this.tileY + dir.y;
          if (isWalkable(Math.round(ny), Math.round(nx)) && isInForest(Math.round(ny), Math.round(nx))) {
            this.tileX = nx;
            this.tileY = ny;
            break;
          }
          this.tileX = nx;
          this.tileY = ny;
        }
      }
    }
    /** @type {number} Cooldown until next strike attempt */
    this.ambushTimer = FIGHTER_AMBUSH_COOLDOWN;
    /** @type {number} Animation frame offset */
    this.animOffset = Math.random() * 100;
    /** @type {number} Wander angle */
    this.wanderAngle = Math.random() * Math.PI * 2;
    /** @type {boolean} Briefly dashing across open ground */
    this.isDashing = false;
    /** @type {number} Seconds spent dashing */
    this.dashTimer = 0;
    /** @type {boolean} Paused to scan for threats */
    this.isScanning = false;
    /** @type {number} Scan countdown */
    this.scanTimer = 0;
    /** @type {number} Next scan delay accumulator */
    this.scanAccum = 0;
    /** @type {number} Next scan delay */
    this.nextScanDelay = CFG.scanDelayBase + Math.random() * CFG.scanDelayVariance;
    /** @type {boolean} Currently sprinting away from forest into open ground */
    this.isSprintingOpen = false;
    /** @type {number} Tiles remaining in current open sprint */
    this.sprintTilesLeft = 0;
    /** @type {number} Starting Y position when sprint began */
    this.sprintStartY = 0;
    /** @type {Patrol|Arsonist|null} Current hostile target */
    this.hostileTarget = null;
    /** @type {Arsonist|null} Specific Arsonist being pursued */
    this.arsonistTarget = null;
    /** @type {boolean} Fighter has been removed (died or escaped) */
    this.removed = false;
    /** @type {number} Countdown until respawn */
    this.respawnTimer = 0;
  }

  /**
   * Main update tick. Four behaviors in priority order:
   * 1) Ambush hostiles from cover
   * 2) Sprint along roads toward freedom
   * 3) Seek nearest forest when no hostiles and off-road
   * 4) Escape north when coast is clear near the top
   * @param {number} dt Delta time in seconds
   */
  update(dt) {
    this.ambushTimer -= dt;

    const row = Math.round(this.tileY);
    const col = Math.round(this.tileX);
    const currentTile = worldMap[row]?.[col];

    // ── CHECK ESCAPE TO FREEDOM ──
    if (row < CFG.freedomRowThreshold) {
      this._escapeToFreed();
      return;
    }

    // ── BEHAVIOR 0: PURSUE AND ENGAGE ARSONISTS ──
    const nearbyArsonist = this._nearestLiveArsonist(FIGHTER_ARSONIST_PURSUIT_RANGE);
    if (nearbyArsonist) {
      this.arsonistTarget = nearbyArsonist;
      const aDist = Math.sqrt(
        Math.pow(nearbyArsonist.tileX - this.tileX, 2) +
        Math.pow(nearbyArsonist.tileY - this.tileY, 2)
      );
      if (aDist <= FIGHTER_ARSONIST_ATTACK_RANGE && this.ambushTimer <= 0) {
        this._engageArsonist(nearbyArsonist);
        this.ambushTimer = FIGHTER_AMBUSH_COOLDOWN;
        if (nearbyArsonist.dead) this.arsonistTarget = null;
      } else {
        this._chaseArsonist(dt);
      }
      return;
    }
    this.arsonistTarget = null;

    // ── BEHAVIOR 1: AMBUSH HOSTILE FROM COVER ──
    if ((isInForest(row, col) || currentTile === TILES.DENSE_FOREST) && this.ambushTimer <= 0) {
      const target = this._findHostileTarget();
      if (target) {
        this._strikeHostile(target);
        this.ambushTimer = FIGHTER_AMBUSH_COOLDOWN;
        this.hostileTarget = null;
      }
    }

    // Track active hostile target if still nearby
    if (this.hostileTarget) {
      const d = Math.sqrt(
        Math.pow(this.hostileTarget.tileX - this.tileX, 2) +
        Math.pow(this.hostileTarget.tileY - this.tileY, 2)
      );
      if (d > FIGHTER_DETECT_RANGE * 2) {
        this.hostileTarget = null;
      }
    }

    // ── SCANNING PAUSE ──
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
    if (this.scanAccum >= this.nextScanDelay) {
      this.isScanning = true;
      this.scanTimer = RUNNER_SCAN_DURATION;
      this.isDashing = false;
      this.dashTimer = 0;
      this._move(0, CFG.cautiousMoveDrift, dt);
      return;
    }

    // ── BEHAVIOR 1b: OPEN SPRINT — break out of cover and dash north ──
    if (this.isSprintingOpen) {
      this._openSprint(dt);
      return;
    }

    // ── BEHAVIOR 2: SPRINT ON ROADS ──
    if (currentTile === TILES.ROAD || currentTile === TILES.PATH) {
      this._moveOnRoad(dt);
      return;
    }

    // ── BEHAVIOR 4: ESCAPE NORTH WHEN COAST IS CLEAR ──
    if (this._coastIsClear()) {
      this._moveEscapeNorth(dt);
      return;
    }

    // ── BEHAVIOR 3: SEEK FOREST COVER ──
    const inCover = isInForest(row, col);

    if (!inCover) {
      // Out in the open — steer toward nearest forest patch
      const forestDir = this._nearestForestDirection();
      if (forestDir) {
        let dx = forestDir.x;
        let dy = forestDir.y;
        if (this.dashTimer < RUNNER_DASH_MAX) {
          this.isDashing = true;
          this.dashTimer += dt;
          const spd = RUNNER_DASH_SPEED;
          dy -= 0.5;
          const len = Math.sqrt(dx * dx + dy * dy);
          if (len > 0) { dx /= len; dy /= len; }
          this._move(dx * spd, dy * spd, dt);
        } else {
          const len = Math.sqrt(dx * dx + dy * dy);
          if (len > 0) { dx /= len; dy /= len; }
          this._move(dx * FIGHTER_SPEED, dy * FIGHTER_SPEED, dt);
        }
      } else {
        // No forest nearby — move north cautiously
        let dy = -0.7;
        this.wanderAngle += (Math.random() - 0.5) * 0.3;
        let dx = Math.sin(this.wanderAngle) * 0.25;
        const len = Math.sqrt(dx * dx + dy * dy);
        if (len > 0) { dx /= len; dy /= len; }
        this._move(dx * FIGHTER_SPEED, dy * FIGHTER_SPEED, dt);
      }
    } else {
      // In cover — linger, small drifts north, rarely leave the woods
      this.isDashing = false;
      this.dashTimer = 0;

      // Occasionally break out and sprint into open ground
      if (!this.isSprintingOpen && Math.random() < FIGHTER_OPEN_SPRINT_CHANCE) {
        // Step one tile north out of the treeline first so the sprint isn't
        // immediately pulled back inward by the cover-bias code below.
        const stepR = Math.round(this.tileY) - 1;
        const stepC = Math.round(this.tileX);
        if (isWalkable(stepR, stepC)) {
          this.tileX = stepC;
          this.tileY = stepR;
        }
        this.isSprintingOpen = true;
        this.sprintTilesLeft = FIGHTER_OPEN_SPRINT_DISTANCE;
        this.sprintStartY = this.tileY;
        showToast('A fighter broke from the treeline and sprinted ahead!', 'info');
        return;
      }

      let dy = -0.3;
      this.wanderAngle += (Math.random() - 0.5) * 0.15;
      let dx = Math.sin(this.wanderAngle) * 0.15;

      // If about to step out of forest, bias back inward
      const testR = Math.round(this.tileY + dy * FIGHTER_SPEED * 0.1);
      const testC = Math.round(this.tileX + dx * FIGHTER_SPEED * 0.1);
      if (isWalkable(testR, testC) && !isInForest(testR, testC)) {
        dx = -dx * 2;
        dy *= 0.3;
      }

      const len = Math.sqrt(dx * dx + dy * dy);
      if (len > 0) { dx /= len; dy /= len; }
      this._move(dx * FIGHTER_SPEED, dy * FIGHTER_SPEED, dt);
    }
  }

  /**
   * Fighter reaches the northern border — escapes to freedom.
   * Removed from board for FIGHTER_RESPAWN_TIME seconds.
   */
  _escapeToFreed() {
    showToast('A fighter slipped across the border into freedom!', 'success');
    spawnParticles(
      this.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
      this.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
      CFG.freedParticleCount, CFG.freedParticleColor, CFG.freedParticleSpread
    );
    morale = Math.min(1, morale + 0.02);
    this.removed = true;
    this.respawnTimer = FIGHTER_RESPAWN_TIME;
  }

  /**
   * Mark fighter as dead and schedule respawn.
   */
   die() {
    this.removed = true;
    this.respawnTimer = FIGHTER_RESPAWN_TIME;
    totalFighterDeaths++;
    emitEvent('fighter_died', { count: totalFighterDeaths });
  }

  /**
   * Try to respawn after removal timer expires.
   * @param {number} dt Delta time in seconds
   * @returns {boolean} True if respawned this tick
   */
  tryRespawn(dt) {
    if (!this.removed) return false;
    this.respawnTimer -= dt;
    if (this.respawnTimer <= 0) {
      this.removed = false;
      this.tileX = CFG.runnerSpawnColMargin + Math.random() * (MAP_COLS - CFG.runnerSpawnColMargin * 2);
      this.tileY = MAP_ROWS - CFG.runnerSpawnRowTop - Math.random() * CFG.runnerSpawnRowHeight;
      this.ambushTimer = FIGHTER_AMBUSH_COOLDOWN;
      this.hostileTarget = null;
      this.arsonistTarget = null;
      this.isScanning = false;
      this.isDashing = false;
      this.isSprintingOpen = false;
      this.sprintTilesLeft = 0;
      this.dashTimer = 0;
      this.scanAccum = 0;
      this.nextScanDelay = CFG.scanDelayBase + Math.random() * CFG.scanDelayVariance;
      showToast('A fighter has returned to the cause.', 'info');
      return true;
    }
    return false;
  }

  /**
   * Sprint rapidly north along road/path tiles.
   * Drops off the road when it ends, resumes normal behavior.
   * @param {number} dt
   */
  _moveOnRoad(dt) {
    const row = Math.round(this.tileY);
    const col = Math.round(this.tileX);
    const tile = worldMap[row]?.[col];

    // Only sprint on actual road/path
    if (tile !== TILES.ROAD && tile !== TILES.PATH) return;

    // Scan ahead for hostiles — abort sprint if danger spotted
    if (this._findHostileTarget()) {
      this.isDashing = false;
      this.dashTimer = 0;
      return;
    }

    this.isDashing = true;
    let dx = 0, dy = -1; // straight north
    this.wanderAngle += (Math.random() - 0.5) * 0.1;
    dx = Math.sin(this.wanderAngle) * 0.15;

    // Bias slightly toward keeping road under feet
    const lookAhead = 2;
    const aheadRow = Math.max(0, row - lookAhead);
    const leftTile = worldMap[aheadRow]?.[col - 1];
    const rightTile = worldMap[aheadRow]?.[col + 1];
    if (leftTile === TILES.ROAD || leftTile === TILES.PATH) dx -= 0.2;
    if (rightTile === TILES.ROAD || rightTile === TILES.PATH) dx += 0.2;

    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 0) { dx /= len; dy /= len; }
    this._move(dx * FIGHTER_ROAD_SPRINT_SPEED, dy * FIGHTER_ROAD_SPRINT_SPEED, dt);
  }

  /**
   * Check if there are no hostiles within escape scan radius.
   * @returns {boolean}
   */
  _coastIsClear() {
    // Must be somewhat close to the top to consider escaping
    if (this.tileY > MAP_ROWS * 0.4) return false;

    for (const p of queryPatrolsNear(this.tileX, this.tileY)) {
      const d = Math.sqrt(Math.pow(p.tileX - this.tileX, 2) + Math.pow(p.tileY - this.tileY, 2));
      if (d < FIGHTER_ESCAPE_SCAN_RADIUS) return false;
    }
    for (const a of arsonists) {
      if (a.dead) continue;
      const d = Math.sqrt(Math.pow(a.tileX - this.tileX, 2) + Math.pow(a.tileY - this.tileY, 2));
      if (d < FIGHTER_ESCAPE_SCAN_RADIUS) return false;
    }
    return true;
  }

  /**
   * Move steadily north toward freedom.
   * @param {number} dt
   */
  _moveEscapeNorth(dt) {
    this.isDashing = true;
    let dx = 0, dy = -1;
    this.wanderAngle += (Math.random() - 0.5) * 0.2;
    dx = Math.sin(this.wanderAngle) * 0.2;

    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 0) { dx /= len; dy /= len; }
    this._move(dx * RUNNER_DASH_SPEED, dy * RUNNER_DASH_SPEED, dt);
  }

  /**
   * Find the nearest live Arsonist within the given range.
   * @param {number} range
   * @returns {Arsonist|null}
   */
  _nearestLiveArsonist(range) {
    let best = null, bestDist = range;
    for (const a of arsonists) {
      if (a.dead) continue;
      const d = Math.sqrt(
        Math.pow(a.tileX - this.tileX, 2) + Math.pow(a.tileY - this.tileY, 2)
      );
      if (d < bestDist) { bestDist = d; best = a; }
    }
    return best;
  }

  /**
   * Dash after an Arsonist relentlessly, ignoring terrain penalties.
   * @param {number} dt
   */
  _chaseArsonist(dt) {
    const target = this.arsonistTarget;
    if (!target || target.dead) return;

    this.isDashing = true;
    let dx = target.tileX - this.tileX;
    let dy = target.tileY - this.tileY;
    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 0) { dx /= len; dy /= len; }
    this._move(dx * RUNNER_DASH_SPEED, dy * RUNNER_DASH_SPEED, dt);
  }

  /**
   * Counter-attack when an Arsonist strikes first. Same odds as a direct
   * engagement but the Fighter fights back immediately rather than fleeing.
   * @param {Arsonist} attacker
   */
  _retaliate(attacker) {
    if (attacker.dead || this.removed) return;
    if (Math.random() < FIGHTER_ARSONIST_STRIKE_CHANCE) {
      attacker.kill();
      showToast('A Freedom Fighter fought back and killed the Arsonist!', 'success');
      spawnParticles(
        attacker.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
        attacker.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
        18, '#66bb44', 28
      );
      morale = Math.min(1, morale + 0.04);
    } else {
      spawnParticles(
        this.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
        this.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
        4, '#aaaa44', 8
      );
    }
  }

  /**
   * Close-range engagement with an Arsonist — no cover needed.
   * Higher hit chance than ambush since it's a direct confrontation.
   * @param {Arsonist} target
   */
  _engageArsonist(target) {
    if (Math.random() < FIGHTER_ARSONIST_STRIKE_CHANCE) {
      target.kill();
      showToast('A fighter confronted an Arsonist and struck them down!', 'success');
      spawnParticles(
        target.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
        target.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
        18, '#66bb44', 28
      );
      morale = Math.min(1, morale + 0.04);
    } else {
      // Arsonist fights back — 35% chance the fighter falls
      if (Math.random() < 0.35) {
        showToast('A fighter was overwhelmed by an Arsonist in combat...', 'danger');
        spawnParticles(
          this.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
          this.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
          12, '#cc3333', 20
        );
        morale = Math.max(0, morale - 0.02);
        this.die();
      } else {
        spawnParticles(
          this.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
          this.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
          4, '#aaaa44', 8
        );
      }
    }
  }

  /**
   * Return a unit vector pointing toward the nearest forest tile, or null if
   * already in forest or no forest is visible nearby. Scans a 12-tile radius.
   * @returns {{x:number,y:number}|null}
   */
  _nearestForestDirection() {
    const scanR = Math.round(this.tileY);
    const scanC = Math.round(this.tileX);
    const radius = 12;
    let bestDist = Infinity, bestDx = 0, bestDy = 0;
    for (let dr = -radius; dr <= radius; dr++) {
      for (let dc = -radius; dc <= radius; dc++) {
        const tr = scanR + dr;
        const tc = scanC + dc;
        if (tr < 0 || tr >= MAP_ROWS || tc < 0 || tc >= MAP_COLS) continue;
        if (isInForest(tr, tc)) {
          const d = dr * dr + dc * dc;
          if (d < bestDist) {
            bestDist = d;
            bestDx = dc;
            bestDy = dr;
          }
        }
      }
    }
    if (bestDist === Infinity) return null;
    const mag = Math.sqrt(bestDx * bestDx + bestDy * bestDy);
    if (mag === 0) return null;
    return { x: bestDx / mag, y: bestDy / mag };
  }

  /** Look for a hostile patrol or live arsonist within detect range. @returns {Patrol|Arsonist|null} */
  _findHostileTarget() {
    // Check patrols
    for (const p of queryPatrolsNear(this.tileX, this.tileY)) {
      const d = Math.sqrt(Math.pow(p.tileX - this.tileX, 2) + Math.pow(p.tileY - this.tileY, 2));
      if (d < FIGHTER_DETECT_RANGE) return p;
    }
    // Check live arsonists
    for (const a of arsonists) {
      if (a.dead) continue;
      const d = Math.sqrt(Math.pow(a.tileX - this.tileX, 2) + Math.pow(a.tileY - this.tileY, 2));
      if (d < FIGHTER_DETECT_RANGE) return a;
    }
    return null;
  }

  /** Strike a hostile target from cover. Moderate success rate. */
  _strikeHostile(target) {
    if (Math.random() < FIGHTER_AMBUSH_CHANCE) {
      // Success
      if (target instanceof Patrol) {
        const idx = patrols.indexOf(target);
        if (idx !== -1) patrols.splice(idx, 1);
        totalPatrolsKilled++;
        emitEvent('patrol_killed', { count: totalPatrolsKilled });
        showToast('A fighter struck down a slave catcher in the shadows!', 'success');
      } else if (target instanceof Arsonist) {
        target.kill(); // marks dead, schedules respawn
        showToast('A fighter took out an Arsonist before they could act.', 'success');
      }
      spawnParticles(
        target.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
        target.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
        15, '#66bb44', 25
      );
      morale = Math.min(1, morale + 0.03);
    } else {
      // Failed — the target may notice and retaliate
      if (Math.random() < 0.3) {
        // Hostile spotted the fighter and eliminated them
        if (target instanceof Patrol) {
          target.state = PATROL_STATE.SEARCHING;
          target.searchTimer = CFG.patrolSearchTimer;
          target.searchCenter = { x: target.tileX, y: target.tileY };
          target.chaseTarget = null;
        }
        showToast('A fighter was discovered and fell in combat...', 'danger');
        spawnParticles(
          this.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
          this.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
          12, '#cc3333', 20
        );
        morale = Math.max(0, morale - 0.02);
        this.die();
      } else {
        // Target alerted but fighter escaped into cover
        if (target instanceof Patrol) {
          target.state = PATROL_STATE.SEARCHING;
          target.searchTimer = CFG.patrolSearchTimer;
          target.searchCenter = { x: target.tileX, y: target.tileY };
          target.chaseTarget = null;
        }
        spawnParticles(
          this.tileX * TILE_SIZE + TILE_SIZE / 2 - camera.x,
          this.tileY * TILE_SIZE + TILE_SIZE / 2 - camera.y,
          4, '#aaaa44', 8
        );
      }
    }
  }

  /**
   * Sprint away from forest cover into open ground for a set distance,
   * then return to normal behavior. Moves steadily north at dash speed.
   * Aborts early if a hostile is spotted nearby.
   * @param {number} dt
   */
  _openSprint(dt) {
    // Abort if a hostile appears during the sprint
    if (this._findHostileTarget()) {
      this.isSprintingOpen = false;
      this.sprintTilesLeft = 0;
      return;
    }

    this.isDashing = true;
    let dx = 0, dy = -1;
    this.wanderAngle += (Math.random() - 0.5) * 0.2;
    dx = Math.sin(this.wanderAngle) * 0.3;

    const len = Math.sqrt(dx * dx + dy * dy);
    if (len > 0) { dx /= len; dy /= len; }
    this._move(dx * FIGHTER_ROAD_SPRINT_SPEED, dy * FIGHTER_ROAD_SPRINT_SPEED, dt);

    // Track how far north we've gone
    const tilesTraveled = this.sprintStartY - this.tileY;
    if (tilesTraveled >= this.sprintTilesLeft) {
      // Done sprinting — head back to cover
      this.isSprintingOpen = false;
      this.sprintTilesLeft = 0;
      this.isDashing = false;
      this.dashTimer = 0;
    }
  }

  /** Move with walkability check. @param {number} vx @param {number} vy @param {number} dt */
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
}

/* ── INITIALIZATION ──────────────────────────────────────── */

/** Spawn all special NPCs for a new game */
function initNPCs() {
  npcConductors = [];
  arsonists = [];
  fighters = [];
  totalArsonistsKilled = 0;
  totalFighterDeaths = 0;
  totalNPCStations = 0;
  totalPatrolsKilled = 0;
  totalStationsBurned = 0;
  arsonistEscalationDone = false;
  for (let i = 0; i < CFG.npcConductorCount; i++) {
    const pool = [...CFG.conductorTypes];
    // Shuffle and pop to avoid duplicates when count <= pool size
    for (let j = pool.length - 1; j > 0; j--) {
      const k = Math.floor(Math.random() * (j + 1));
      [pool[j], pool[k]] = [pool[k], pool[j]];
    }
    const typeDef = pool.length > 0 ? pool.pop() : null;
    npcConductors.push(new NPCConductor(typeDef));
  }
  for (let i = 0; i < ARSONIST_COUNT; i++) arsonists.push(new Arsonist());
  for (let i = 0; i < FIGHTER_COUNT; i++) fighters.push(new Fighter());
}

/** Tick all NPCs forward, including respawn handling for slain arsonists and removed fighters */
function updateNPCs(dt) {
  if (gameOver) return;
  npcConductors.forEach(c => c.update(dt));
  // Process arsonists: respawn dead ones, then update live ones
  for (const a of arsonists) {
    if (a.dead) {
      if (a.tryRespawn(dt)) {
        // Respawned — they're alive again this tick, but don't update movement yet
        // They'll move next frame
      }
    } else {
      a.update(dt);
    }
  }
  // Process fighters: respawn removed ones, then update active ones
  for (const f of fighters) {
    if (f.removed) {
      if (!f.tryRespawn(dt)) {
        // Still waiting — skip update
        continue;
      }
      // Just respawned — let it update this tick
    }
    f.update(dt);
  }
}
