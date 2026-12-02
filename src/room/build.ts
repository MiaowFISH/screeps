import { collectBlockingStructureKeys, findBlockingStructures, type RoomState } from "./roomState.js";

/** 纯函数使用的坐标；与 RoomPosition 解耦，便于单测。 */
export interface Coord {
  x: number;
  y: number;
}

/** PathFinder 结果：路径格、成本与是否未找到完整路径。 */
export interface PathResult {
  path: readonly Coord[];
  cost: number;
  /** PathFinder 未找到完整路径时为 true；这类路径不能用于铺路或建造禁区。 */
  incomplete: boolean;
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

const EMPTY_KEYS: ReadonlySet<string> = new Set<string>();

function addNeighborKeys(target: Set<string>, pos: Coord): void {
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const x = pos.x + dx;
      const y = pos.y + dy;
      if (x < 1 || x > 48 || y < 1 || y > 48) continue;
      target.add(positionKey(x, y));
    }
  }
}

/**
 * 建造禁区：每个 source 与 controller 的 8 邻域，加上完整路径的路径格。
 * incomplete 路径只到不了目标，不能代表真实通道，直接忽略。
 */
export function collectForbidden(sources: readonly Coord[], controller: Coord | undefined, paths: readonly PathResult[]): Set<string> {
  const forbidden = new Set<string>();
  for (const source of sources) addNeighborKeys(forbidden, source);
  if (controller) addNeighborKeys(forbidden, controller);
  for (const result of paths) {
    if (result.incomplete) continue;
    for (const position of result.path) forbidden.add(positionKey(position.x, position.y));
  }
  return forbidden;
}

/**
 * extension 候选：距 spawn 2-3 格、plain、未占用、不在禁区。
 * 2-3 格内不够时扩到 4 格。按距离升序，其次 y、x，保证结果确定。
 */
export function findExtensionPositions(
  terrain: TerrainSnapshot,
  occupied: ReadonlySet<string>,
  spawn: Coord,
  limit: number,
  forbidden: ReadonlySet<string> = EMPTY_KEYS,
): Coord[] {
  if (limit <= 0) return [];

  const candidates: Array<Coord & { range: number }> = [];
  const collectRange = (minRange: number, maxRange: number) => {
    for (let dy = -maxRange; dy <= maxRange; dy += 1) {
      for (let dx = -maxRange; dx <= maxRange; dx += 1) {
        const x = spawn.x + dx;
        const y = spawn.y + dy;
        if (x < 1 || x > 48 || y < 1 || y > 48) continue;

        const range = Math.max(Math.abs(dx), Math.abs(dy));
        if (range < minRange || range > maxRange) continue;

        const key = positionKey(x, y);
        if (!terrain.plain.has(key) || occupied.has(key) || forbidden.has(key)) continue;

        candidates.push({ x, y, range });
      }
    }
  };

  collectRange(2, 3);
  if (candidates.length < limit) collectRange(4, 4);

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

export type BuildTarget = TargetType | "road";

/** 建造优先级：extension > tower > storage > road。 */
export const BUILD_PRIORITY: readonly BuildTarget[] = ["extension", "tower", "storage", "road"];

/** 意外失败（非 RCL 不足 / 非位置不可用）每个房间每种类型只记录一次。 */
const loggedBuildFailures = new Set<string>();

/**
 * 上次规划没有产出（没新建、没清理工地）时的输入签名。
 * 签名相同说明影响铺路与选址的输入没变，重算必然得到同样结果，直接跳过每 tick 的
 * 地形快照、PathFinder 与候选扫描。
 * 签名包含身份而非数量：阻挡结构的 type + 位置（排序）、己方结构与工地的 id（排序）、
 * spawn id 与各目标数量。只比数量会漏掉「工地完成 + 新工地创建」「结构拆了在别处重建」
 * 这类数量不变但位置/身份变化的输入。
 */
const planSignatures = new Map<string, string>();

function planSignature(state: RoomState, targets: StructureTargets): string {
  const blocking = findBlockingStructures(state.room)
    .map((structure) => `${structure.structureType}@${structure.pos.x},${structure.pos.y}`)
    .sort()
    .join("|");
  const structures = state.structures
    .map((structure) => structure.id)
    .sort()
    .join(",");
  const sites = state.constructionSites
    .map((site) => site.id)
    .sort()
    .join(",");
  const spawn = state.spawns[0]?.id ?? "";
  return `${blocking}#${structures}#${sites}#${spawn}#${targets.extension},${targets.tower},${targets.storage}`;
}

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

/** 只统计已建成结构，用于判断高优先级目标是否「建完」（road 排队条件）。 */
function countStructures(state: RoomState, type: TargetType): number {
  const structureType = structureConstant(type);
  let count = 0;
  for (const structure of state.structures) {
    if (structure.structureType === structureType) count += 1;
  }
  return count;
}

/** extension/tower/storage 都已建成后，才轮到 road。 */
function priorityTargetsBuilt(state: RoomState, targets: StructureTargets): boolean {
  return TARGET_ORDER.every((type) => countStructures(state, type) >= targets[type]);
}

/** 阻挡结构 + 己方 structures + construction sites 的占用坐标。 */
function collectOccupied(state: RoomState): Set<string> {
  const occupied = collectBlockingStructureKeys(findBlockingStructures(state.room));
  for (const structure of state.structures) {
    occupied.add(positionKey(structure.pos.x, structure.pos.y));
  }
  for (const site of state.constructionSites) {
    occupied.add(positionKey(site.pos.x, site.pos.y));
  }
  return occupied;
}

/**
 * spawn → 每个 source / controller 的 PathFinder 路径。
 * roomCallback 把墙与已有 structure 设为不可走；只在确实要建东西时调用。
 */
function computePaths(state: RoomState, spawn: StructureSpawn, terrain: TerrainSnapshot): PathResult[] {
  const matrix = new PathFinder.CostMatrix();
  for (const structure of findBlockingStructures(state.room)) {
    matrix.set(structure.pos.x, structure.pos.y, 255);
  }
  for (let y = 1; y <= 48; y += 1) {
    for (let x = 1; x <= 48; x += 1) {
      if (terrain.wall.has(positionKey(x, y))) matrix.set(x, y, 255);
    }
  }
  const roomCallback = (roomName: string): CostMatrix | boolean => (roomName === state.room.name ? matrix : false);

  const paths: PathResult[] = [];
  for (const source of state.sources) {
    // source 本体可能是墙；range 1 让终点落在相邻可站的采矿位（如 (32,39)）。
    const result = PathFinder.search(spawn.pos, { pos: source.pos, range: 1 }, { plainCost: 1, swampCost: 5, roomCallback });
    paths.push({ path: result.path, cost: result.cost, incomplete: result.incomplete });
  }
  const controller = state.room.controller;
  if (controller) {
    const result = PathFinder.search(spawn.pos, { pos: controller.pos, range: 1 }, { plainCost: 1, swampCost: 5, roomCallback });
    paths.push({ path: result.path, cost: result.cost, incomplete: result.incomplete });
  }
  return paths;
}

/** 已有 road 结构与 road 工地坐标。 */
function collectRoadPositions(state: RoomState): Set<string> {
  const roads = new Set<string>();
  const built = state.room.find(FIND_STRUCTURES, { filter: (structure) => structure.structureType === STRUCTURE_ROAD });
  for (const structure of built) {
    roads.add(positionKey(structure.pos.x, structure.pos.y));
  }
  for (const site of state.constructionSites) {
    if (site.structureType === STRUCTURE_ROAD) roads.add(positionKey(site.pos.x, site.pos.y));
  }
  return roads;
}

/** 路径端点：spawn、所有 source、controller 自身格不铺 road。 */
function collectEndpoints(state: RoomState, spawn: StructureSpawn): Set<string> {
  const endpoints = new Set<string>([positionKey(spawn.pos.x, spawn.pos.y)]);
  for (const source of state.sources) endpoints.add(positionKey(source.pos.x, source.pos.y));
  const controller = state.room.controller;
  if (controller) endpoints.add(positionKey(controller.pos.x, controller.pos.y));
  return endpoints;
}

/**
 * 从路径格中挑第一个可建 road 的坐标：路径按 cost 降序处理（先铺最长的路），
 * 格去重，排除端点、已有 road / road 工地、占用格。
 * 只返回一个坐标，保证每 tick 最多创建一个 road 工地。
 */
export function findRoadPosition(
  paths: readonly PathResult[],
  roads: ReadonlySet<string>,
  occupied: ReadonlySet<string>,
  endpoints: ReadonlySet<string>,
): Coord | undefined {
  const ordered = paths.filter((result) => !result.incomplete).sort((a, b) => b.cost - a.cost);
  const seen = new Set<string>();
  for (const { path } of ordered) {
    for (const position of path) {
      const key = positionKey(position.x, position.y);
      if (seen.has(key)) continue;
      seen.add(key);
      if (endpoints.has(key) || roads.has(key) || occupied.has(key)) continue;
      return { x: position.x, y: position.y };
    }
  }
  return undefined;
}

/**
 * 只清理落在建造禁区内的 extension 工地；tower/storage 工地不动。
 * "extension" 与 STRUCTURE_EXTENSION 同值，保持纯函数可在测试中调用。
 */
export function shouldRemoveExtensionSite(site: { structureType: string; pos: { x: number; y: number } }, forbidden: ReadonlySet<string>): boolean {
  return site.structureType === "extension" && forbidden.has(positionKey(site.pos.x, site.pos.y));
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
 * 每房每 tick 最多创建一个工地，优先级 extension → tower → storage → road。
 * road 要求高优先级目标已建成，路径取 spawn → source / controller；不规划 wall/rampart。
 */
export function planConstruction(state: RoomState): void {
  const targets = getStructureTargets(state.room.controller?.level ?? 0);
  const spawn = state.spawns[0];
  const controller = state.room.controller;
  if (!spawn) return;

  const roadsUnlocked = priorityTargetsBuilt(state, targets);
  const hasMissing = TARGET_ORDER.some((type) => targets[type] > countBuilt(state, type));
  const hasExtensionSite = state.constructionSites.some((site) => site.structureType === STRUCTURE_EXTENSION);
  if (!hasMissing && !hasExtensionSite && !roadsUnlocked) return;

  // 上 tick 没有任何产出且输入没变：重算只会得到同样的结果，直接跳过。
  const signature = planSignature(state, targets);
  if (planSignatures.get(state.room.name) === signature) return;

  // 只在需要放新工地或检查旧工地时计算地形、路径与禁区。
  const terrain = collectTerrainSnapshot(state.room);
  const paths = computePaths(state, spawn, terrain);
  const forbidden = collectForbidden(
    state.sources.map((source) => source.pos),
    controller?.pos,
    paths,
  );

  // 每 tick 最多清理 1 个落在禁区内的 extension 工地；tower/storage 工地不动。
  for (const site of state.constructionSites) {
    if (shouldRemoveExtensionSite(site, forbidden)) {
      site.remove();
      return;
    }
  }

  const occupied = collectOccupied(state);

  for (const type of BUILD_PRIORITY) {
    if (type === "road") {
      if (!roadsUnlocked) continue;
      const position = findRoadPosition(paths, collectRoadPositions(state), occupied, collectEndpoints(state, spawn));
      if (position && tryCreate(state.room, [position], STRUCTURE_ROAD)) return;
      continue;
    }

    const missing = targets[type] - countBuilt(state, type);
    if (missing <= 0) continue;

    let candidates: Coord[] = [];
    if (type === "extension") {
      candidates = findExtensionPositions(terrain, occupied, spawn.pos, missing, forbidden);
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

  // 本 tick 没有新建/清理工地：输入不变就不必重复计算。
  planSignatures.set(state.room.name, signature);
}
