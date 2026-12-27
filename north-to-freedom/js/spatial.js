/* ===== SPATIAL HASH GRID ===== */
/**
 * Optimizes neighbor queries for patrol-runner detection.
 * Divides the map into fixed-size buckets; each entity goes into the bucket
 * matching its current tile position. Queries check the entity's bucket plus
 * the 8 surrounding buckets, reducing O(N*M) scans to constant-time lookups.
 * Two independent grids: one for patrols, one for runners, rebuilt once per frame.
 */

const BUCKET_SIZE = CFG.bucketSize;
const BUCKET_COLS = Math.ceil(MAP_COLS / BUCKET_SIZE);
const BUCKET_ROWS = Math.ceil(MAP_ROWS / BUCKET_SIZE);
const _bucketCount = BUCKET_COLS * BUCKET_ROWS;

/** @type {Array<Array<any>>} Flat bucket grid for patrols */
let _patrolGrid = new Array(_bucketCount);
/** @type {Array<Array<any>>} Flat bucket grid for runners */
let _runnerGrid = new Array(_bucketCount);

/**
 * Clear and repopulate a single grid from an entity array.
 * @param {Array<Array<any>>} grid The target bucket grid
 * @param {Array<{ tileX: number, tileY: number }>} entities Entities to insert
 */
function _fill(grid, entities) {
  for (let i = 0; i < _bucketCount; i++) grid[i] = [];
  for (const e of entities) {
    const bx = Math.floor(e.tileX / BUCKET_SIZE);
    const by = Math.floor(e.tileY / BUCKET_SIZE);
    if (bx >= 0 && bx < BUCKET_COLS && by >= 0 && by < BUCKET_ROWS) {
      grid[by * BUCKET_COLS + bx].push(e);
    }
  }
}

/** Rebuild both grids — call once per frame before any AI updates */
function rebuildSpatialGrids() {
  _fill(_patrolGrid, patrols);
  _fill(_runnerGrid, runners);
}

/**
 * Return all patrols in the same bucket or neighboring buckets as (tx, ty).
 * @param {number} tx Tile-space x
 * @param {number} ty Tile-space y
 * @returns {Patrol[]}
 */
function queryPatrolsNear(tx, ty) {
  return _query(_patrolGrid, tx, ty);
}

/**
 * Return all runners in the same bucket or neighboring buckets as (tx, ty).
 * @param {number} tx Tile-space x
 * @param {number} ty Tile-space y
 * @returns {Runner[]}
 */
function queryRunnersNear(tx, ty) {
  return _query(_runnerGrid, tx, ty);
}

/**
 * Internal: collect entities from the 3x3 bucket neighborhood around (tx, ty).
 * @param {Array<Array<any>>} grid The source bucket grid
 * @param {number} tx Tile-space x
 * @param {number} ty Tile-space y
 * @returns {any[]} Matching entities
 */
function _query(grid, tx, ty) {
  const bx = Math.floor(tx / BUCKET_SIZE);
  const by = Math.floor(ty / BUCKET_SIZE);
  const results = [];
  for (let dy = -1; dy <= 1; dy++) {
    for (let dx = -1; dx <= 1; dx++) {
      const nbx = bx + dx, nby = by + dy;
      if (nbx >= 0 && nbx < BUCKET_COLS && nby >= 0 && nby < BUCKET_ROWS) {
        const bucket = grid[nby * BUCKET_COLS + nbx];
        for (let i = 0; i < bucket.length; i++) {
          results.push(bucket[i]);
        }
      }
    }
  }
  return results;
}
