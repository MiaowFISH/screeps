import type { Coord } from "./build.js";

/**
 * 固定房间蓝图：由玩家用 room planner 导出，代码只负责按顺序补齐工地。
 * 只包含需要本模块创建的 extension/road；constructedWall 与 spawn 是已有对象，不在此处理。
 * containers 暂留空数组，后续由玩家补位；不要为了未来提前生成 container。
 */
export interface RoomBlueprint {
  rcl: number;
  /** 房间 spawn 位置：用于 road 排序的次级距离；施工本身不创建 spawn。 */
  spawn: Coord;
  /** 房间 source 位置：用于 road 优先从离资源点近的一端开始。 */
  sources: Coord[];
  extensions: Coord[];
  roads: Coord[];
  containers?: Coord[];
}

export const ROOM_BLUEPRINTS: Record<string, RoomBlueprint> = {
  E28S57: {
    rcl: 2,
    spawn: { x: 27, y: 32 },
    sources: [
      { x: 34, y: 39 },
      { x: 31, y: 40 },
    ],
    // planner 导出顺序：先 extension，后 road；road 的执行顺序在 nextBlueprintAction 中按 source 距离重排。
    extensions: [
      { x: 29, y: 32 },
      { x: 28, y: 31 },
      { x: 27, y: 30 },
      { x: 26, y: 31 },
      { x: 28, y: 33 },
    ],
    roads: [
      { x: 35, y: 39 },
      { x: 35, y: 38 },
      { x: 35, y: 37 },
      { x: 34, y: 36 },
      { x: 33, y: 35 },
      { x: 32, y: 34 },
      { x: 25, y: 11 },
      { x: 26, y: 12 },
      { x: 26, y: 13 },
      { x: 26, y: 14 },
      { x: 26, y: 15 },
      { x: 26, y: 16 },
      { x: 26, y: 17 },
      { x: 26, y: 18 },
      { x: 26, y: 19 },
      { x: 26, y: 20 },
      { x: 26, y: 21 },
      { x: 26, y: 22 },
      { x: 26, y: 23 },
      { x: 26, y: 24 },
      { x: 26, y: 25 },
      { x: 26, y: 26 },
      { x: 26, y: 27 },
      { x: 26, y: 28 },
      { x: 30, y: 40 },
      { x: 30, y: 39 },
      { x: 30, y: 38 },
      { x: 30, y: 37 },
      { x: 30, y: 34 },
      { x: 30, y: 35 },
      { x: 30, y: 36 },
      { x: 26, y: 29 },
      { x: 27, y: 31 },
      { x: 28, y: 32 },
      { x: 29, y: 33 },
      { x: 31, y: 34 },
      { x: 26, y: 30 },
    ],
    containers: [],
  },
};

export interface BlueprintTerrain {
  plain: ReadonlySet<string>;
  swamp: ReadonlySet<string>;
  wall: ReadonlySet<string>;
}

export interface BlueprintSite {
  id: string;
  structureType: string;
  x: number;
  y: number;
}

export type BlueprintAction =
  | { kind: "build"; structureType: "extension" | "road"; x: number; y: number }
  | { kind: "remove"; siteId: string; x: number; y: number; structureType: string }
  | { kind: "none" };

/** 引擎允许的玩家工地上限；planConstruction 用房间内己方工地数与此比较。 */
export const CONSTRUCTION_SITE_LIMIT = 100;

/**
 * 先建 2 个 extension 提高能量上限，再全力修路，最后补满剩余 extension。
 * 前 2 个按 extensions 数组原顺序取。
 */
export const EARLY_EXTENSION_COUNT = 2;

function blueprintKey(point: Coord): string {
  return `${point.x},${point.y}`;
}

const blueprintRoadKeyCache = new Map<string, ReadonlySet<string>>();
const EMPTY_BLUEPRINT_ROADS: ReadonlySet<string> = new Set<string>();

/** 蓝图规划的全部 road 格（含未建）；没有蓝图的房间返回空集合。 */
export function blueprintRoadKeys(roomName: string): ReadonlySet<string> {
  const blueprint = ROOM_BLUEPRINTS[roomName];
  if (!blueprint) return EMPTY_BLUEPRINT_ROADS;
  const cached = blueprintRoadKeyCache.get(roomName);
  if (cached) return cached;
  const keys = new Set(blueprint.roads.map((point) => blueprintKey(point)));
  blueprintRoadKeyCache.set(roomName, keys);
  return keys;
}

function chebyshev(a: Coord, b: Coord): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function nearestSourceDistance(point: Coord, sources: readonly Coord[]): number {
  let nearest = Infinity;
  for (const source of sources) nearest = Math.min(nearest, chebyshev(point, source));
  return nearest;
}

interface BlueprintPlan {
  /** 蓝图规划的全部格（extension + road），用于识别蓝图外工地。 */
  plannedKeys: ReadonlySet<string>;
  /** road 的建造顺序：source 距离 → spawn 距离 → 蓝图内原顺序；建造期间不变。 */
  orderedRoads: readonly Coord[];
}

const blueprintPlanCache = new WeakMap<RoomBlueprint, BlueprintPlan>();

/** 蓝图的静态部分按对象缓存：修建过程中每 tick 都要排序的话纯属重复计算。 */
function blueprintPlan(blueprint: RoomBlueprint): BlueprintPlan {
  const cached = blueprintPlanCache.get(blueprint);
  if (cached) return cached;

  const plannedKeys = new Set<string>();
  for (const point of blueprint.extensions) plannedKeys.add(blueprintKey(point));
  for (const point of blueprint.roads) plannedKeys.add(blueprintKey(point));

  const orderedRoads = blueprint.roads
    .map((point, index) => ({
      point,
      index,
      sourceDistance: nearestSourceDistance(point, blueprint.sources),
      spawnDistance: chebyshev(point, blueprint.spawn),
    }))
    .sort((a, b) => {
      const sourceDifference = a.sourceDistance - b.sourceDistance;
      if (sourceDifference !== 0) return sourceDifference;
      const spawnDifference = a.spawnDistance - b.spawnDistance;
      if (spawnDifference !== 0) return spawnDifference;
      return a.index - b.index;
    })
    .map(({ point }) => point);

  const plan: BlueprintPlan = { plannedKeys, orderedRoads };
  blueprintPlanCache.set(blueprint, plan);
  return plan;
}

/**
 * 纯函数：决定蓝图模式下的下一个动作（每 tick 只执行一个）。
 * 先清理不在蓝图内的旧 extension/road 工地，再按前 2 个 extension → 全部 road → 剩余 extension 补建；
 * 已建成/已有工地/墙格/占用格跳过，达到引擎工地上限后只允许清理。
 */
export function nextBlueprintAction(
  blueprint: RoomBlueprint,
  built: ReadonlySet<string>,
  sites: readonly BlueprintSite[],
  terrain: BlueprintTerrain,
  siteCount: number,
): BlueprintAction {
  const { plannedKeys, orderedRoads } = blueprintPlan(blueprint);

  for (const site of sites) {
    if (site.structureType !== "extension" && site.structureType !== "road") continue;
    const key = `${site.x},${site.y}`;
    if (!plannedKeys.has(key)) return { kind: "remove", siteId: site.id, x: site.x, y: site.y, structureType: site.structureType };
  }

  if (siteCount >= CONSTRUCTION_SITE_LIMIT) return { kind: "none" };

  const siteKeys = new Set(sites.map((site) => `${site.x},${site.y}`));
  const earlyExtensions = blueprint.extensions.slice(0, EARLY_EXTENSION_COUNT);
  const remainingExtensions = blueprint.extensions.slice(EARLY_EXTENSION_COUNT);

  for (const point of earlyExtensions) {
    const key = blueprintKey(point);
    if (built.has(key) || siteKeys.has(key)) continue;
    if (terrain.wall.has(key) || !terrain.plain.has(key)) continue;
    return { kind: "build", structureType: "extension", x: point.x, y: point.y };
  }

  for (const point of orderedRoads) {
    const key = blueprintKey(point);
    if (built.has(key) || siteKeys.has(key)) continue;
    if (terrain.wall.has(key)) continue;
    if (!terrain.plain.has(key) && !terrain.swamp.has(key)) continue;
    return { kind: "build", structureType: "road", x: point.x, y: point.y };
  }

  for (const point of remainingExtensions) {
    const key = blueprintKey(point);
    if (built.has(key) || siteKeys.has(key)) continue;
    if (terrain.wall.has(key) || !terrain.plain.has(key)) continue;
    return { kind: "build", structureType: "extension", x: point.x, y: point.y };
  }

  return { kind: "none" };
}
