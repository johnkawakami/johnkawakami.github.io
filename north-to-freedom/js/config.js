/* ===== GLOBAL CONFIGURATION ===== */
/**
 * All tunable game values live here. Change any value to adjust difficulty,
 * pacing, visuals, or world layout without touching game logic.
 *
 * Loaded first in index.html so every other module can reference CFG.
 */

const CFG = {

  /* ── Map & World ─────────────────────────────────────── */
  tileSize:           48,         // pixels per tile
  mapCols:            50,         // horizontal tile count
  mapRows:            50,         // vertical tile count (south → north)
  borderRows:         4,          // northern rows that count as freedom
  minimapWidth:       160,        // minimap canvas width in px
  minimapHeight:      200,        // minimap canvas height in px

  // Building placement (convertible to stations)
  totalHouses:        200,        // buildings scattered across the map that can become stations
  houseSpacing:       2,          // min Manhattan radius between buildings (checks 5x5 grid)

  // River (winds vertically through the middle)
  riverMinCol:        15,
  riverMaxCol:        35,         // riverColumn is randomized in this range
  riverDoubleChance:  0.5,        // chance each segment gets a second wide tile

  // Bridges (horizontal crossings over the river)
  bridgeRows:         [12, 25, 32, 42],
  bridgeWidth:        5,

  // Terrain noise (decorative variation near southern edge)
  sandStartRowOffset: 5,          // rows from bottom to start placing sand
  sandChance:         0.4,
  darkGrassChance:    0.2,

  /* ── Freedom Seekers ───────────────────────────────────── */
  runnerPoolSize:           100,        // total souls who can attempt escape
  runnerActiveMin:          3,          // minimum active freedom seekers on the map
  runnerActiveMax:          10,         // maximum active freedom seekers on the map
  runnerSpeed:              0.8,        // cautious walking pace (tiles/sec)
  runnerDashSpeed:          1.4,        // brief burst across open ground when safe
  runnerSprintSpeed:        2.0,        // panic sprint when fleeing slave catchers
  runnerFleeRadius:         6,          // tiles — seekers flee when catcher is within this range
  runnerCautionRadius:      10,         // tiles — seekers slow and scan when catcher is within this range
  runnerSafehouseStayTime:  4,          // seconds a seeker rests at a station before continuing
  runnerScanDuration:       0.8,        // seconds a seeker pauses to scan for danger
  runnerDashMax:            3.0,        // max seconds of continuous dashing before pausing

  // Freedom seeker spawning zone (southern edge band)
  runnerSpawnColMargin:     5,          // columns from edges to avoid when spawning
  runnerSpawnRowTop:        4,          // rows from bottom to start spawning band
  runnerSpawnRowHeight:     8,          // height of spawning band

  // Freedom check
  freedomRowThreshold:      4,          // row < this = seeker has reached liberty

  // Station interaction
  safehouseEntryRadius:     1.2,        // tiles — how close to enter a station
  safehouseReentryCooldown: 1.5,        // seconds before allowed to enter another station
  targetReevalInterval:     2,          // seconds between re-evaluating target station
  scanDelayBase:            3,          // base seconds between scans
  scanDelayVariance:        2,          // random addition to scan delay
  minRestBeforeEarlyLeave:  1,          // minimum seconds rested before considering early departure
  closerSafehouseRadius:    6,          // tiles — if unvisited station this close north, leave early
  hopThreatBuffer:          3,          // extra tiles added to hop distance for threat assessment
  coverSearchRadius:        4,          // tiles searched for nearest cover direction
  targetSHMaxDist:          20,         // max tiles to consider a station as a target

  // Speed modifiers by terrain type
  runnerSpeedVarLow:        0.85,       // baseSpeed multiplier floor
  runnerSpeedVarRange:      0.3,        // baseSpeed multiplier range
  waterSpeedMult:           0.35,
  denseForestSpeedMult:     0.65,
  forestSpeedMult:          0.85,
  cautiousMoveDrift:        -0.15,      // tiny northward drift while scanning

  // Leaving station
  stepNorthOnLeave:         1.5,        // tiles stepped north when leaving station
  restTimeFactorLow:        0.7,        // rest timer = stayTime * (this + rand * next)
  restTimeFactorRange:      0.6,        // rest timer variance range

  // Stuck runner safety net
  runnerStuckTimeout:       20,         // seconds of immobility before force-eject (~1 game hour)

  // Pruning dead/freed seekers from memory
  pruneInterval:            5,          // seconds between pruning sweeps
  initialRecruitDelay:      2,          // seconds before first recruits arrive

  /* ── Recruitment & Hope ───────────────────────────────── */
  recruitIntervalBase:      6,          // base seconds between recruitment checks
  freedBoost:               0.15,       // each freed seeker increases recruit chance by 15%
  capturedPenalty:          0.25,       // each recaptured seeker decreases recruit chance by 25%
  safehouseMoraleBoost:     0.04,       // each new station nudges hope up slightly
  runnerSafehouseMorale:    0.02,       // each seeker reaching a station boosts hope
  moraleNeutral:            0.5,        // starting hope (0..1 scale)
  moraleFloor:              0.05,       // absolute minimum hope

  /* ── Conductor (Player) ───────────────────────────────── */
  playerSpeed:              2.5,        // tiles/sec
  playerStealth:            0.99,       // 99% chance slave catchers ignore the conductor
  conversionRange:          3,          // tiles — max distance to click a building
  conversionTimer:          1.5,        // seconds the conversion animation takes
  conversionChanceBase:     0.78,       // base chance to convert a building into a station
  conversionNearbyRunnerRadius: 8,      // tiles — seekers within this boost conversion
  conversionPerRunnerBonus: 0.05,       // additive chance per nearby seeker
  conversionChanceCap:      0.95,       // maximum conversion chance

  // Combat (attacking arsonists)
  attackRange:              3,          // tiles — max distance to click an enemy
  attackTimer:              1.2,        // seconds the attack animation takes
  attackKillChance:         0.6,        // base chance to kill an arsonist in combat

  /* ── Slave Catchers ───────────────────────────────────── */
  patrolSpeed:              1.0,        // tiles/sec while patrolling
  patrolChaseSpeed:         2.0,        // tiles/sec while hunting
  patrolDetectRange:        7,          // tiles — how far catchers can see seekers
  patrolForestPenalty:      0.95,       // catchers are 95% less effective in forest
  patrolSafehouseRadius:    8,          // tiles — catchers weaken within this distance of a station
  patrolSafehousePenalty:   0.5,        // detection and chase speed reduced by 50% near stations
  patrolCatchRange:         0.6,        // tiles — catcher must be this close to recapture a seeker
  patrolCatchChance:        0.4,        // probability of recapturing even when in range
  captureKillChance:        0.1,        // 10% chance a recaptured seeker is slain outright
  captivityDuration:        60,         // seconds a recaptured seeker stays held before escaping

  // Slave catcher behavior timings
  patrolChaseTimer:         10,         // seconds a catcher hunts before giving up
  patrolSearchTimer:        3,          // seconds a catcher searches after losing target
  patrolWanderRadius:       5,          // tiles — max distance from search center while wandering
  waypointArrivalThreshold: 0.5,        // tiles — how close to count as reaching a waypoint
  chaseAbortDist:           0.3,        // tiles — if target this close, stop chasing

  // Chase speed modifiers
  chaseForestSpeedMult:     0.5,        // chase speed multiplier in forest

  /* ── Spatial Hash Grid ───────────────────────────────── */
  bucketSize: 8,              // tile size of each spatial hash bucket

  /* ── HUD & UI ────────────────────────────────────────── */
  hudUpdateInterval: 0.25,    // seconds between HUD DOM updates
  toastLifetime:    3500,     // ms — how long notification toasts stay visible
  cameraSmoothFactor: 0.08,   // lerp factor for camera follow (lower = smoother)

  // Morale bar color thresholds
  moraleGreenThreshold: 0.6,  // above this = green (hope strong)
  moraleYellowThreshold: 0.3, // below this = red; between = yellow

  // Minimap rendering
  minimapSampleRate: 2,       // draw every Nth tile row/col (higher = faster, coarser)
  minimapSafehouseDotRadius: 4,
  minimapPatrolDotRadius: 3,
  minimapPlayerDotRadius: 4,

  /* ── Particles ───────────────────────────────────────── */
  // Freed seeker celebration
  freedParticleCount: 8,
  freedParticleColor: '#ffd700',
  freedParticleSpread: 30,

  // Recaptured seeker
  caughtParticleCount: 12,
  caughtParticleColor: '#ff4444',
  caughtParticleSpread: 60,

  // Station conversion success
  convertSuccessParticleCount: 20,
  convertSuccessParticleColor: '#ffd700',
  convertSuccessParticleSpread: 80,

  // Conversion failure
  convertFailParticleCount: 6,
  convertFailParticleColor: '#cc3333',
  convertFailParticleSpread: 20,

  /* ── Day/Night Cycle ─────────────────────────────────── */
  dayNightCycleDuration: 480,   // full cycle in seconds (8 minutes)
  nightDarknessAlpha:    0.92,  // max overlay opacity at midnight — nearly pitch black

  /* ── Conductor Types ─────────────────────────────────── */
  npcConductorCount: 2,           // default; overridden by start-screen selection
  // Each named conductor draws from this pool on game start.
  // Add or remove entries freely; NPC_CONDUCTOR_COUNT controls how many spawn.
  // If count exceeds the pool, types are assigned randomly with repeats allowed.
  //
  //   name           — display name (shown above sprite, used in toasts)
  //   sashColor      — hex color worn across chest, distinguishes conductors visually
  //   speedMod       — multiplier on base NPC_CONDUCTOR_SPEED (1.0 = default)
  //   convertBonus   — flat addition to base NPC_CONDUCTOR_CONVERT_CHANCE (-0.1 to +0.2)
  //
  conductorTypes: [
    { name: 'Harriet',     sashColor: '#c8a84e', speedMod: 1.1,  convertBonus: 0.10 },
    { name: 'Sojourner',   sashColor: '#d4564e', speedMod: 0.95, convertBonus: 0.12 },
    { name: 'William',     sashColor: '#4eaad4', speedMod: 1.05, convertBonus: 0.05 },
    { name: 'Frederick',   sashColor: '#5ec46e', speedMod: 1.15, convertBonus: 0.00 },
    { name: 'Robert',      sashColor: '#b07ed4', speedMod: 0.90, convertBonus: 0.08 },
    { name: 'Thomas',      sashColor: '#d48e4e', speedMod: 1.00, convertBonus: 0.06 },
    { name: 'Margaret',    sashColor: '#d44e8a', speedMod: 0.85, convertBonus: 0.14 },
    { name: 'Jeremiah',    sashColor: '#4ec4b8', speedMod: 1.00, convertBonus: 0.04 },
  ],

  /* ── Overlay Triggers ────────────────────────────────── */
  // Each entry defines when an HTML overlay from overlays/ should appear.
  //
  // Shape:
  //   { event: '<event_name>', when: { count: N }, overlay: '<filename_without_html>' }
  //     Fires once when payload.count === N on the given event.
  //
  //   { event: '<event_name>', handler: (payload) => { ... } }
  //     Custom callback fired every time the event occurs.
  //
  // Available events:
  //   runner_freed        — payload: { count: N }  total freed so far
  //   runner_caught       — payload: { count: N }  total captured so far
  //   runner_killed       — payload: { count: N }  total killed so far
  //   runner_jailed       — payload: { count: N }  total sent to jail so far
  //   station_converted   — payload: { count: N }  total stations by player so far
  //   npc_station_created — payload: { count: N }  total stations by NPC conductor so far
  //   arsonist_killed     — payload: { count: N }  total arsonists slain by anyone
  //   patrol_eliminated   — payload: { count: N }  total patrols removed by fighters
  //   fighter_died        — payload: { count: N }  total fighters killed
  //   station_burned      — payload: { count: N }  total stations burned so far
  //   game_started        — payload: {}            game began
  //   game_over           — payload: {}            all runners accounted for
  //
  overlayTriggers: [
    { event: 'runner_freed',        when: { count: 5 },   overlay: 'five-freed' },
    { event: 'runner_freed',        when: { count: 20 },  overlay: 'twenty-freed' },
    { event: 'runner_freed',        when: { count: 50 },  overlay: 'fifty-freed' },
    { event: 'runner_freed',        when: { count: 70 },  overlay: 'seventy-freed' },
    { event: 'station_converted',   when: { count: 20 },  overlay: 'twentieth-station' },
    { event: 'station_converted',   when: { count: 50 },  overlay: 'fiftieth-station' },
    { event: 'station_burned',      when: { count: 2 },   overlay: 'second-station-burned' },
    { event: 'fighter_died',        when: { count: 10 },  overlay: 'tenth-fighter-killed' },
    { event: 'arsonist_killed',     when: { count: 1 },   overlay: 'first-arsonist-killed' },
    { event: 'patrol_eliminated',   when: { count: 5 },   overlay: 'fifth-patrol-killed' },
    { event: 'fighter_died',        when: { count: 1 },   overlay: 'first-fighter-killed' },
    { event: 'npc_station_created', when: { count: 1 },   overlay: 'first-npc-station' },
    { event: 'runner_jailed',       when: { count: 1 },   overlay: 'first-runner-jailed' },
    { event: 'runner_freed',        when: { count: 100 },   overlay: 'about-this-game' },
  ],
};
