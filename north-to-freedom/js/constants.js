/* ===== CONSTANTS & TILE DEFINITIONS ===== */
/**
 * Structural enums and derived aliases.
 * All tunable values come from CFG (js/config.js).
 * Constants here are computed once at load time for convenience.
 */

const TILE_SIZE = CFG.tileSize;
const MAP_COLS  = CFG.mapCols;
const MAP_ROWS  = CFG.mapRows;
const MINIMAP_W = CFG.minimapWidth;
const MINIMAP_H = CFG.minimapHeight;

/** Tile type identifiers — numeric ids stored in the world map grid */
const TILES = {
  GRASS:        0,   // open grassland, default terrain
  DARK_GRASS:   1,   // darker variant for visual texture
  FOREST:       2,   // woodland cover, slows slave catchers' detection
  DENSE_FOREST: 3,   // thick woods, even harder to navigate
  ROAD:         4,   // worn road along bridge routes
  PATH:         5,   // dirt trail
  WATER:        6,   // river, walkable but slow
  BRIDGE:       7,   // crosses the river
  HOUSE:        8,   // normal building — conductor can convert to station
  SAFEHOUSE:    9,   // converted station — protects freedom seekers inside
  WALL:         10,  // impassable barrier (southern edge)
  BORDER:       11,  // northern border = liberty zone (Canada)
  RUINS:        12,  // abandoned structures, provide cover
  SAND:         13,  // sandy terrain near southern edge
  JAIL:         14,  // holding pen — holds recaptured seekers
};

/** Per-tile metadata: color for minimap/fallback rendering, walkability, stealth modifier */
const TILE_INFO = {
  [TILES.GRASS]:        { color: '#4a7c59', walkable: true, stealth: 0 },
  [TILES.DARK_GRASS]:   { color: '#3d6b4e', walkable: true, stealth: 0 },
  [TILES.FOREST]:       { color: '#2d5a3f', walkable: true, stealth: 0.6 },
  [TILES.DENSE_FOREST]: { color: '#1e4432', walkable: true, stealth: 0.9 },
  [TILES.ROAD]:         { color: '#8a8078', walkable: true, stealth: -0.3 },
  [TILES.PATH]:         { color: '#9e8e7e', walkable: true, stealth: -0.2 },
  [TILES.WATER]:        { color: '#3a7ca5', walkable: true, stealth: 0.4 },
  [TILES.BRIDGE]:       { color: '#7a6a55', walkable: true, stealth: -0.2 },
  [TILES.HOUSE]:        { color: '#6a5a4a', walkable: true, stealth: 0.3 },
  [TILES.SAFEHOUSE]:    { color: '#4a6a5a', walkable: true, stealth: 1 },
  [TILES.WALL]:         { color: '#6a6a6a', walkable: false, stealth: 0 },
  [TILES.BORDER]:       { color: '#ffd700', walkable: true, stealth: 0 },
  [TILES.RUINS]:        { color: '#6b635b', walkable: true, stealth: 0.3 },
  [TILES.SAND]:         { color: '#c4a96a', walkable: true, stealth: -0.1 },
  [TILES.JAIL]:         { color: '#5a4a5a', walkable: false, stealth: 0 },
};

/** Cardinal directions used by entity facing and movement */
const DIRS = { NONE: 0, UP: 1, DOWN: 2, LEFT: 3, RIGHT: 4 };

/** Direction vectors for navigation and chase cone rendering */
const DIR_VECTORS = {
  [DIRS.NONE]:  { x: 0, y: 0 },
  [DIRS.UP]:    { x: 0, y: -1 },
  [DIRS.DOWN]:  { x: 0, y: 1 },
  [DIRS.LEFT]:  { x: -1, y: 0 },
  [DIRS.RIGHT]: { x: 1, y: 0 },
};

// ── Freedom Seeker AI (derived from CFG) ──────────────────────
const RUNNER_POOL_SIZE           = CFG.runnerPoolSize;
const RUNNER_ACTIVE_MIN          = CFG.runnerActiveMin;
const RUNNER_ACTIVE_MAX          = CFG.runnerActiveMax;
const RUNNER_SPEED               = CFG.runnerSpeed;
const RUNNER_DASH_SPEED          = CFG.runnerDashSpeed;
const RUNNER_SPRINT_SPEED        = CFG.runnerSprintSpeed;
const RUNNER_FLEE_RADIUS         = CFG.runnerFleeRadius;
const RUNNER_CAUTION_RADIUS      = CFG.runnerCautionRadius;
const RUNNER_SAFEHOUSE_STAY_TIME = CFG.runnerSafehouseStayTime;
const RUNNER_SCAN_DURATION       = CFG.runnerScanDuration;
const RUNNER_DASH_MAX            = CFG.runnerDashMax;

// ── Recruitment & hope (derived from CFG) ─────────────────────
const RECRUIT_INTERVAL_BASE      = CFG.recruitIntervalBase;
const FREED_BOOST                = CFG.freedBoost;
const CAPTURED_PENALTY           = CFG.capturedPenalty;
const SAFEHOUSE_MORALE_BOOST     = CFG.safehouseMoraleBoost;
const RUNNER_SAFEHOUSE_MORALE    = CFG.runnerSafehouseMorale;
const MORALE_NEUTRAL             = CFG.moraleNeutral;

// ── Conductor stealth (derived from CFG) ──────────────────────
const PLAYER_STEALTH             = CFG.playerStealth;

// ── Slave Catchers (derived from CFG) ─────────────────────────
const PATROL_SPEED               = CFG.patrolSpeed;
const PATROL_CHASE_SPEED         = CFG.patrolChaseSpeed;
const PATROL_DETECT_RANGE        = CFG.patrolDetectRange;
const PATROL_FOREST_PENALTY      = CFG.patrolForestPenalty;
const PATROL_SAFEHOUSE_RADIUS    = CFG.patrolSafehouseRadius;
const PATROL_SAFEHOUSE_PENALTY   = CFG.patrolSafehousePenalty;
const PATROL_CATCH_RANGE         = CFG.patrolCatchRange;
const PATROL_CATCH_CHANCE        = CFG.patrolCatchChance;

// ── Game state flags ──────────────────────────────────────────
let gameRunning = false;  // set true when conductor begins the journey
let gameOver = false;      // set true when all seekers have reached liberty or fallen
