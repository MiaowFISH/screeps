import type { RoomState } from "./roomState.js";

/** 纯函数使用的坐标；与 RoomPosition 解耦，便于单测。 */
export interface Coord {
  x: number;
  y: number;
}

/** 房间地形快照：以 "x,y" 为键。 */
export interface TerrainSnapshot {
  plain: ReadonlySet<string>;
  swamp: ReadonlySet<string>;
  wall: ReadonlySet<string>;
}

export interface StructureTargets {
  extension: number;
  tower: number;
  storage: number;
}

type TargetType = keyof StructureTargets;

/** 各 RCL 的目标建筑数量；RCL1 不规划任何建筑。 */
export function getStructureTargets(rcl: number): StructureTargets {
  if (rcl >= 4) return { extension: 20, tower: 1, storage: 1 };
  if (rcl === 3) return { extension: 10, tower: 1, storage: 0 };
  if (rcl === 2) return { extension: 5, tower: 0, storage: 0 };
  return { extension: 0, tower: 0, storage: 0 };
}

/** 与 RoomPosition.getRangeTo 一致：切比雪夫距离。 */
function rangeBetween(a: Coord, b: Coord): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function positionKey(x: number, y: number): string {
  return `${x},${y}`;
}

function isBuildable(terrain: TerrainSnapshot, occupied: ReadonlySet<string>, x: number, y: number): boolean {
  const key = positionKey(x, y);
  return terrain.plain.has(key) && !occupied.has(key);
}

/**
 * extension 候选：距 spawn 2-3 格、plain、未占用。
 * 按距离升序，其次 y、x，保证结果确定。
 */
export function findExtensionPositions(terrain: TerrainSnapshot, occupied: ReadonlySet<string>, spawn: Coord, limit: number): Coord[] {
  if (limit <= 0) return [];

  const candidates: Array<Coord & { range: number }> = [];
  for (let dy = -3; dy <= 3; dy += 1) {
    for (let dx = -3; dx <= 3; dx += 1) {
      const x = spawn.x + dx;
      const y = spawn.y + dy;
      if (x < 1 || x > 48 || y < 1 || y > 48) continue;

      const range = Math.max(Math.abs(dx), Math.abs(dy));
      if (range < 2 || range > 3) continue;
      if (!isBuildable(terrain, occupied, x, y)) continue;

      candidates.push({ x, y, range });
    }
  }

  candidates.sort((a, b) => a.range - b.range || a.y - b.y || a.x - b.x);
  return candidates.slice(0, limit).map(({ x, y }) => ({ x, y }));
}

/** tower 候选：plain、未占用，优先靠近 spawn 与 controller 连线的中点。 */
export function findTowerPosition(terrain: TerrainSnapshot, occupied: ReadonlySet<string>, spawn: Coord, controller: Coord): Coord | undefined {
  const midX = (spawn.x + controller.x) / 2;
  const midY = (spawn.y + controller.y) / 2;

  let best: Coord | undefined;
  let bestScore = Infinity;
  let bestSpawnRange = Infinity;

  for (let y = 1; y <= 48; y += 1) {
    for (let x = 1; x <= 48; x += 1) {
      if (!isBuildable(terrain, occupied, x, y)) continue;

      const score = (x - midX) ** 2 + (y - midY) ** 2;
      const spawnRange = rangeBetween({ x, y }, spawn);
      if (score < bestScore || (score === bestScore && spawnRange < bestSpawnRange)) {
        best = { x, y };
        bestScore = score;
        bestSpawnRange = spawnRange;
      }
    }
  }

  return best;
}

/** storage 候选：plain、未占用，离 spawn 最近。 */
export function findStoragePosition(terrain: TerrainSnapshot, occupied: ReadonlySet<string>, spawn: Coord): Coord | undefined {
  let best: Coord | undefined;
  let bestRange = Infinity;

  for (let y = 1; y <= 48; y += 1) {
    for (let x = 1; x <= 48; x += 1) {
      if (!isBuildable(terrain, occupied, x, y)) continue;

      const range = rangeBetween({ x, y }, spawn);
      if (range < bestRange) {
        best = { x, y };
        bestRange = range;
      }
    }
  }

  return best;
}

/** 采集房间地形快照；只在确实需要放新工地时调用。 */
export function collectTerrainSnapshot(room: Room): TerrainSnapshot {
  const terrain = room.getTerrain();
  const plain = new Set<string>();
  const swamp = new Set<string>();
  const wall = new Set<string>();

  for (let y = 1; y <= 48; y += 1) {
    for (let x = 1; x <= 48; x += 1) {
      const key = positionKey(x, y);
      const mask = terrain.get(x, y);
      if (mask & TERRAIN_MASK_WALL) wall.add(key);
      else if (mask & TERRAIN_MASK_SWAMP) swamp.add(key);
      else plain.add(key);
    }
  }

  return { plain, swamp, wall };
}

const TARGET_ORDER: readonly TargetType[] = ["extension", "tower", "storage"];

/** 意外失败（非 RCL 不足 / 非位置不可用）每个房间每种类型只记录一次。 */
const loggedBuildFailures = new Set<string>();

function structureConstant(type: TargetType): BuildableStructureConstant {
  if (type === "extension") return STRUCTURE_EXTENSION;
  if (type === "tower") return STRUCTURE_TOWER;
  return STRUCTURE_STORAGE;
}

function countBuilt(state: RoomState, type: TargetType): number {
  const structureType = structureConstant(type);
  let count = 0;
  for (const structure of state.structures) {
    if (structure.structureType === structureType) count += 1;
  }
  for (const site of state.constructionSites) {
    if (site.structureType === structureType) count += 1;
  }
  return count;
}

/** structures + construction sites 的占用坐标。 */
function collectOccupied(state: RoomState): Set<string> {
  const occupied = new Set<string>();
  for (const structure of state.structures) {
    occupied.add(positionKey(structure.pos.x, structure.pos.y));
  }
  for (const site of state.constructionSites) {
    occupied.add(positionKey(site.pos.x, site.pos.y));
  }
  return occupied;
}

/** 依次尝试候选坐标，成功创建一个工地即返回；每 tick 最多一个。 */
function tryCreate(room: Room, positions: readonly Coord[], structureType: BuildableStructureConstant): boolean {
  let unexpected: ScreepsReturnCode | undefined;

  for (const position of positions) {
    const result = room.createConstructionSite(position.x, position.y, structureType);
    if (result === OK) return true;

    // RCL 不足与位置不可用（已被占用/重复）是预期内的，不记录。
    if (result !== ERR_RCL_NOT_ENOUGH && result !== ERR_INVALID_TARGET && result !== ERR_INVALID_ARGS && unexpected === undefined) {
      unexpected = result;
    }
  }

  if (unexpected !== undefined) {
    const key = `${room.name}:${structureType}:${unexpected}`;
    if (!loggedBuildFailures.has(key)) {
      loggedBuildFailures.add(key);
      console.log(`[build] ${room.name} ${structureType} failed: ${unexpected}`);
    }
  }
  return false;
}

/**
 * 每房每 tick 最多创建一个工地：目标未满时按 extension → tower → storage 补齐。
 * 只规划 extension/tower/storage，不规划 road/rampart/wall。
 */
export function planConstruction(state: RoomState): void {
  const targets = getStructureTargets(state.room.controller?.level ?? 0);
  const spawn = state.spawns[0];
  const controller = state.room.controller;
  if (!spawn) return;

  let terrain: TerrainSnapshot | undefined;
  let occupied: ReadonlySet<string> | undefined;

  for (const type of TARGET_ORDER) {
    const missing = targets[type] - countBuilt(state, type);
    if (missing <= 0) continue;

    terrain ??= collectTerrainSnapshot(state.room);
    occupied ??= collectOccupied(state);

    let candidates: Coord[] = [];
    if (type === "extension") {
      candidates = findExtensionPositions(terrain, occupied, spawn.pos, missing);
    } else if (type === "tower") {
      if (!controller) continue;
      const position = findTowerPosition(terrain, occupied, spawn.pos, controller.pos);
      if (position) candidates = [position];
    } else {
      const position = findStoragePosition(terrain, occupied, spawn.pos);
      if (position) candidates = [position];
    }

    if (candidates.length > 0 && tryCreate(state.room, candidates, structureConstant(type))) return;
  }
}
