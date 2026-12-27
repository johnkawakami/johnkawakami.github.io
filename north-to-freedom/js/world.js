/* ===== WORLD / MAP GENERATION ===== */
/**
 * Builds the game world procedurally: terrain, river, bridges, forests,
 * buildings (convertible to stations), ruins, sand, and the holding pen.
 * Called once at game start (and on reset).
 */

let worldMap = [];                // 2D grid of tile ids [row][col]
let housePositions = [];          // all buildings {row, col} — conductor can convert these
let safeHousePositions = [];      // converted stations — freedom seekers hide here
let riverColumn = -1;             // approximate center column of the river
let jailPosition = null;          // {row, col} of the holding pen
const TOTAL_HOUSES = CFG.totalHouses;

/** Generate the full map from scratch. Resets all globals. */
function generateWorld() {
  worldMap = [];
  housePositions = [];
  safeHousePositions = [];
  jailPosition = null;

  // Fill with grass
  for (let r = 0; r < MAP_ROWS; r++) {
    worldMap.push(new Array(MAP_COLS).fill(TILES.GRASS));
  }

  // Northern border — reaching this zone means liberty (Canada)
  for (let r = 0; r < CFG.borderRows; r++)
    for (let c = 0; c < MAP_COLS; c++)
      worldMap[r][c] = TILES.BORDER;

  // Southern wall — impassable boundary
  for (let c = 0; c < MAP_COLS; c++)
    worldMap[MAP_ROWS - 1][c] = TILES.WALL;

  // River — winds vertically through the middle with slight meandering
  riverColumn = CFG.riverMinCol + Math.floor(Math.random() * (CFG.riverMaxCol - CFG.riverMinCol));
  let col = riverColumn;
  for (let r = 4; r < MAP_ROWS - 1; r++) {
    col += Math.floor(Math.random() * 3) - 1; // drift ±1 each row
    col = Math.max(6, Math.min(MAP_COLS - 7, col));
    worldMap[r][col] = TILES.WATER;
    if (Math.random() < CFG.riverDoubleChance && col + 1 < MAP_COLS - 1)
      worldMap[r][col + 1] = TILES.WATER;
  }

  // Bridges — horizontal crossings at fixed rows
  CFG.bridgeRows.forEach(r => {
    for (let dc = 0; dc < CFG.bridgeWidth; dc++) {
      const bc = riverColumn - 1 + dc;
      if (bc >= 0 && bc < MAP_COLS && r >= 0 && r < MAP_ROWS)
        worldMap[r][bc] = TILES.BRIDGE;
    }
  });

  // Roads along bridge rows — connect east-west travel
  CFG.bridgeRows.forEach(r => {
    for (let c = 2; c < MAP_COLS - 2; c++) {
      if (worldMap[r][c] === TILES.GRASS || worldMap[r][c] === TILES.DARK_GRASS)
        worldMap[r][c] = TILES.ROAD;
    }
  });

  // Forest patches — dense woodland across the map for seeker cover
  placeForestPatch(6, 5, 8, 7);
  placeForestPatch(18, 35, 7, 6);
  placeForestPatch(30, 8, 9, 8);
  placeForestPatch(42, 30, 6, 7);
  placeForestPatch(55, 15, 5, 6);
  placeForestPatch(14, 20, 5, 5);
  placeForestPatch(48, 40, 6, 5);
  placeForestPatchCore(33, 11, 4, 4, true);
  placeForestPatchCore(20, 37, 3, 3, true);
  // Extended forest coverage along escape routes
  placeForestPatch(10, 38, 6, 5);
  placeForestPatch(22, 15, 7, 6);
  placeForestPatch(36, 42, 5, 5);
  placeForestPatch(50, 8, 6, 5);
  placeForestPatchCore(28, 35, 4, 3, true);
  // Second wave of forest patches — doubling total wooded area
  placeForestPatch(8, 25, 6, 5);
  placeForestPatch(16, 42, 5, 6);
  placeForestPatch(26, 20, 7, 5);
  placeForestPatch(38, 5, 6, 6);
  placeForestPatch(46, 22, 5, 5);
  placeForestPatch(56, 35, 5, 5);
  placeForestPatchCore(12, 30, 3, 4, true);
  placeForestPatchCore(40, 18, 4, 3, true);
  placeForestPatchCore(52, 42, 3, 3, true);
  // Third wave — expanding canopy along escape corridors
  placeForestPatch(6, 38, 7, 6);
  placeForestPatch(12, 10, 6, 7);
  placeForestPatch(20, 50, 6, 5);
  placeForestPatch(30, 25, 8, 7);
  placeForestPatch(40, 50, 5, 6);
  placeForestPatch(50, 50, 6, 5);
  placeForestPatch(15, 52, 5, 5);
  placeForestPatch(25, 5, 6, 6);
  placeForestPatch(35, 52, 5, 5);
  placeForestPatch(55, 5, 5, 6);
  placeForestPatchCore(8, 45, 4, 4, true);
  placeForestPatchCore(22, 48, 3, 3, true);
  placeForestPatchCore(34, 15, 4, 4, true);
  placeForestPatchCore(44, 55, 3, 3, true);
  placeForestPatchCore(54, 28, 4, 3, true);

  // Ruins — scattered abandoned structures providing cover
  placeRuins(25, 20, 3, 3);
  placeRuins(45, 35, 2, 2);

  // Holding pen — slave catcher prison near the bottom, slightly off-center
  const jailRow = MAP_ROWS - 8;
  const jailCol = Math.floor(MAP_COLS / 2) + (Math.random() > 0.5 ? 6 : -6);
  worldMap[jailRow][jailCol] = TILES.JAIL;
  jailPosition = { row: jailRow, col: jailCol };

  // Sand near southern edge
  for (let r = MAP_ROWS - CFG.sandStartRowOffset; r < MAP_ROWS - 1; r++)
    for (let c = 0; c < MAP_COLS; c++)
      if (worldMap[r][c] === TILES.GRASS && Math.random() < CFG.sandChance)
        worldMap[r][c] = TILES.SAND;

  // Dark grass variation for visual texture
  for (let r = CFG.borderRows; r < MAP_ROWS - 1; r++)
    for (let c = 0; c < MAP_COLS; c++)
      if (worldMap[r][c] === TILES.GRASS && Math.random() < CFG.darkGrassChance)
        worldMap[r][c] = TILES.DARK_GRASS;

  // Place buildings on walkable non-special tiles
  placeHouses(TOTAL_HOUSES);
}

/** Scatter buildings randomly, avoiding clustering and special tiles */
function placeHouses(count) {
  let placed = 0;
  let attempts = 0;
  while (placed < count && attempts < 10000) {
    attempts++;
    const r = 5 + Math.floor(Math.random() * (MAP_ROWS - 8));
    const c = 1 + Math.floor(Math.random() * (MAP_COLS - 2));
    const tile = worldMap[r][c];
    // Only place on grass/dark_grass/sand
    if (tile !== TILES.GRASS && tile !== TILES.DARK_GRASS && tile !== TILES.SAND) continue;
    // Minimum distance from other houses (avoid clustering)
    let tooClose = false;
    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const nr = r + dr, nc = c + dc;
        if (nr >= 0 && nr < MAP_ROWS && nc >= 0 && nc < MAP_COLS && worldMap[nr][nc] === TILES.HOUSE) {
          tooClose = true; break;
        }
      }
      if (tooClose) break;
    }
    if (tooClose) continue;

    worldMap[r][c] = TILES.HOUSE;
    housePositions.push({ row: r, col: c });
    placed++;
  }
}

/** Plant a rectangular forest patch with soft edges. Overwrites grass tiles. */
function placeForestPatch(sr, sc, rows, cols) {
  for (let r = sr; r < sr + rows && r < MAP_ROWS; r++)
    for (let c = sc; c < sc + cols && c < MAP_COLS; c++)
      if (worldMap[r][c] === TILES.GRASS || worldMap[r][c] === TILES.DARK_GRASS) {
        // Edge cells have 25% chance to stay open — forests are thick and dense
        const edge = Math.min(r - sr, sr + rows - 1 - r, c - sc, sc + cols - 1 - c);
        if (edge > 0 || Math.random() < 0.75)
          worldMap[r][c] = TILES.FOREST;
      }
}

/** Plant a solid core forest patch (optionally dense). Replaces existing forest/grass. */
function placeForestPatchCore(sr, sc, rows, cols, dense) {
  const type = dense ? TILES.DENSE_FOREST : TILES.FOREST;
  for (let r = sr; r < sr + rows && r < MAP_ROWS; r++)
    for (let c = sc; c < sc + cols && c < MAP_COLS; c++)
      if (worldMap[r][c] === TILES.FOREST || worldMap[r][c] === TILES.GRASS)
        worldMap[r][c] = type;
}

/** Scatter ruin tiles in a small rectangle (60% fill rate) */
function placeRuins(sr, sc, rows, cols) {
  for (let r = sr; r < sr + rows && r < MAP_ROWS; r++)
    for (let c = sc; c < sc + cols && c < MAP_COLS; c++)
      if ((worldMap[r][c] === TILES.GRASS || worldMap[r][c] === TILES.DARK_GRASS) && Math.random() < 0.6)
        worldMap[r][c] = TILES.RUINS;
}

/** Check if a tile can be walked on by any entity */
function isWalkable(row, col) {
  if (row < 0 || row >= MAP_ROWS || col < 0 || col >= MAP_COLS) return false;
  return TILE_INFO[worldMap[row][col]].walkable;
}

/** Check if a tile is forest or dense forest (slows catchers and seekers) */
function isInForest(row, col) {
  if (row < 0 || row >= MAP_ROWS || col < 0 || col >= MAP_COLS) return false;
  return worldMap[row][col] === TILES.FOREST || worldMap[row][col] === TILES.DENSE_FOREST;
}
