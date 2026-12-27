/* ===== GAME TIME MODULE ===== */
/*
 * Central authority for all game-time calculations.
 *
 * Convention:
 *   - A single monotonic counter `_elapsedPhysicalSeconds` accumulates real seconds.
 *   - Game time zero = midnight. One full cycle = CFG.dayNightCycleDuration physical seconds = 24 game hours.
 *   - The game visually starts at 6 AM (fraction 0.25 of the cycle).
 *   - All public APIs return game-time values, never raw physical elapsed seconds.
 */

// ── Constants derived from config ──────────────────────────────
const SECONDS_PER_GAME_HOUR   = CFG.dayNightCycleDuration / 24; // 20 physical sec = 1 game hour
const SECONDS_PER_GAME_MINUTE = SECONDS_PER_GAME_HOUR / 60;     // ~0.333 sec = 1 game minute
const START_FRACTION          = 0.25;                            // 6 AM as fraction of 24h cycle

// ── Internal state ─────────────────────────────────────────────
/** Monotonic accumulator of physical seconds since the last reset. Starts at 6 AM offset. */
let _elapsedPhysicalSeconds = CFG.dayNightCycleDuration * START_FRACTION;

// ── Core primitive ─────────────────────────────────────────────

/**
 * Fraction through the 24-hour cycle, where 0 = midnight, 0.25 = 6 AM, 0.5 = noon, 0.75 = 6 PM.
 * Always in [0, 1). Uses modulus so it wraps correctly across day boundaries.
 * @returns {number}
 */
function getDayFraction() {
  return ((_elapsedPhysicalSeconds % CFG.dayNightCycleDuration) + CFG.dayNightCycleDuration) % CFG.dayNightCycleDuration / CFG.dayNightCycleDuration;
}

// ── Public API: advancing time ─────────────────────────────────

/**
 * Advance the game clock by one frame of delta time (physical seconds).
 * @param {number} dt Physical seconds since last frame
 */
function tick(dt) {
  _elapsedPhysicalSeconds += dt;
}

/**
 * Reset the clock to the start-of-game time (6 AM). Called each new game.
 */
function resetToStartOfDay() {
  _elapsedPhysicalSeconds = CFG.dayNightCycleDuration * START_FRACTION;
}

// ── Public API: querying game time ─────────────────────────────

/**
 * Current game hour as a float from 0..23 (e.g., 6.5 = 6:30 AM, 14.25 = 2:15 PM).
 * @returns {number}
 */
function getGameHour() {
  return getDayFraction() * 24;
}

/**
 * Current game hour as an integer 0-23.
 * @returns {number}
 */
function getGameHourInt() {
  return Math.floor(getGameHour());
}

/**
 * Minutes within the current game hour (0-59).
 * @returns {number}
 */
function getGameMinute() {
  const totalMinutes = getDayFraction() * 24 * 60;
  return Math.floor(totalMinutes) % 60;
}

/**
 * Total game minutes since midnight (0-1439).
 * @returns {number}
 */
function getTotalGameMinutes() {
  return Math.floor(getDayFraction() * 24 * 60);
}

/**
 * Formatted clock string like "6:00 AM" or "3:45 PM".
 * @returns {{ hours12: number, minutes: number, ampm: string, display: string }}
 */
function getClockDisplay() {
  const totalMinutes = getDayFraction() * 24 * 60;
  const hour24 = Math.floor(totalMinutes / 60) % 24;
  const minute = Math.floor(totalMinutes) % 60;
  const ampm = hour24 >= 12 ? 'PM' : 'AM';
  const hours12 = hour24 === 0 ? 12 : hour24 > 12 ? hour24 - 12 : hour24;
  return {
    hours12,
    minutes: minute,
    ampm,
    display: `${hours12}:${String(minute).padStart(2, '0')} ${ampm}`
  };
}

// ── Public API: night/day logic ────────────────────────────────

/**
 * Darkness factor from 0 (full daylight at noon) to 1 (pitch black at midnight).
 * Cosine curve: cos(2π·frac) maps midnight→+1, noon→−1, remapped to [0, 1].
 * @returns {number} Value in [0, 1]
 */
function getDarknessFactor() {
  const frac = getDayFraction();
  return (Math.cos(frac * Math.PI * 2) + 1) / 2;
}

/**
 * Night overlay alpha for rendering, scaled by CFG.nightDarknessAlpha.
 * @returns {number} Alpha between 0 and CFG.nightDarknessAlpha
 */
function getNightOverlayAlpha() {
  return getDarknessFactor() * CFG.nightDarknessAlpha;
}

/**
 * Normalized night intensity 0..1 where 1 = midnight. Used for glow effects.
 * @returns {number}
 */
function getNightIntensity() {
  return getDarknessFactor();
}

// ── Public API: period checks ──────────────────────────────────

/**
 * Return true when the in-game time falls between 9 PM and 5 AM,
 * meaning the minimap should be blacked out ("regional intelligence unavailable").
 * Fraction 0 = midnight, so 9 PM = 21/24 and 5 AM = 5/24.
 * Window wraps across midnight: [21/24 .. 1.0) ∪ [0 .. 5/24).
 * @returns {boolean}
 */
function isMinimapBlackout() {
  const frac = getDayFraction();
  return frac >= 21 / 24 || frac < 5 / 24;
}

/**
 * Whether it is currently daytime (6 AM – 6 PM).
 * @returns {boolean}
 */
function isDaytime() {
  const frac = getDayFraction();
  return frac >= 0.25 && frac < 0.75;
}

/**
 * Whether it is currently nighttime (6 PM – 6 AM).
 * @returns {boolean}
 */
function isNighttime() {
  return !isDaytime();
}

/**
 * Whether it is dawn or dusk (twilight band ±1 hour around sunrise/sunset).
 * @returns {boolean}
 */
function isTwilight() {
  const h = getGameHour();
  return (h >= 5 && h < 7) || (h >= 17 && h < 19);
}
