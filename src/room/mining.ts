import { CreepRole } from "../types.js";
import { collectBlockingConstructionSiteKeys, findStaticBlockerKeys, moveCreepTo } from "../utils/path.js";
import { collectBlockingStructureKeys, findBlockingStructures, type RoomState } from "./roomState.js";
import { countSourceCapacity } from "./spawn.js";

export interface MiningPosition {
  x: number;
  y: number;
}

export interface MiningSource {
  id: string;
  pos: MiningPosition;
}

/** 只读取地形掩码，测试可传入普通对象。 */
export interface MiningTerrain {
  get(x: number, y: number): number;
}

/** source 的 8 邻域内一个可站立的采集位。 */
export interface MiningSpot {
  x: number;
  y: number;
}

/** crowd 统计所需的最小 creep 契约：位置加上 Memory 里的角色归属。 */
export interface CrowdCreep {
  name: string;
  pos: MiningPosition;
  memory: CreepMemory;
  /** 私有服会把孵化中的 creep 放进 Game.creeps；它们已由 spawningMemories 统计。 */
  spawning?: boolean;
}

function rangeBetween(a: MiningPosition, b: MiningPosition): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

function miningKey(pos: MiningPosition): string {
  return `${pos.x},${pos.y}`;
}

/**
 * source 8 邻域内可站立的采集位。阻挡结构、不可走工地、controller/mineral
 * 等已由调用方放入 blocked；沼泽排在 plain/road 之后，再按 y、x 稳定排序。
 */
export function miningSpots(source: MiningSource, terrain: MiningTerrain, blocked: ReadonlySet<string>): MiningSpot[] {
  const spots: Array<MiningSpot & { cost: number }> = [];
  for (let dx = -1; dx <= 1; dx++) {
    for (let dy = -1; dy <= 1; dy++) {
      if (dx === 0 && dy === 0) continue;
      const x = source.pos.x + dx;
      const y = source.pos.y + dy;
      if (x < 1 || x > 48 || y < 1 || y > 48) continue;
      if (blocked.has(miningKey({ x, y }))) continue;
      const mask = terrain.get(x, y);
      if (mask & TERRAIN_MASK_WALL) continue;
      spots.push({ x, y, cost: mask & TERRAIN_MASK_SWAMP ? 10 : 2 });
    }
  }
  spots.sort((a, b) => a.cost - b.cost || a.y - b.y || a.x - b.x);
  return spots.map(({ x, y }) => ({ x, y }));
}

/**
 * 从可用矿位中选离 creep 最近的一个；距离相同按 y、x。
 * spots 由 miningSpots 按地形排序，因此同距离且同 y/x 时保持地形优先级。
 */
export function pickMiningSpot(
  creepPos: MiningPosition,
  spots: readonly MiningSpot[],
  occupiedKeys: ReadonlySet<string>,
  claimedKeys: ReadonlySet<string>,
): MiningSpot | undefined {
  let best: MiningSpot | undefined;
  let bestDistance = Infinity;

  for (const spot of spots) {
    const key = miningKey(spot);
    if (occupiedKeys.has(key) || claimedKeys.has(key)) continue;
    const distance = rangeBetween(creepPos, spot);
    // spots 已按地形成本、y、x 排序；等距时保留该顺序，避免沼泽抢在 plain/road 前。
    if (distance < bestDistance) {
      best = spot;
      bestDistance = distance;
    }
  }

  return best;
}

function isMiningSpotClaim(memory: CreepMemory, sourceId: string): boolean {
  const spot = memory.miningSpot;
  if (!spot || spot.sourceId !== sourceId) return false;
  // harvester 的 sourceId 是固定目标；builder/upgrader 只依赖 spot.sourceId。
  if (memory.sourceId !== undefined && memory.sourceId !== sourceId) return false;
  // 投递/建造/升级模式不再占矿位。
  if (memory.working === true || memory.building === true || memory.upgrading === true) return false;
  return true;
}

function collectMiningBlockedKeys(state: RoomState): Set<string> {
  const blocked = collectBlockingStructureKeys(findBlockingStructures(state.room));
  for (const key of collectBlockingConstructionSiteKeys(state.constructionSites)) {
    blocked.add(key);
  }
  for (const key of findStaticBlockerKeys(state.room)) {
    blocked.add(key);
  }
  return blocked;
}

/**
 * 统一采集入口：已在 source 旁就直接采，否则认领一个空闲矿位并走过去。
 * 没有空闲矿位时原地等待，不往其他 creep 身上挤。
 */
export function harvestAtSpot(creep: Creep, source: Source, state: RoomState): void {
  if (rangeBetween(creep.pos, source.pos) === 1) {
    creep.memory.miningSpot = { x: creep.pos.x, y: creep.pos.y, sourceId: source.id };
    creep.harvest(source);
    return;
  }

  const spots = miningSpots(source, state.room.getTerrain(), collectMiningBlockedKeys(state));
  const occupied = new Set<string>();
  const claimed = new Set<string>();
  for (const other of state.creeps) {
    if (other.name === creep.name) continue;
    occupied.add(miningKey(other.pos));
    const spot = other.memory.miningSpot;
    if (spot && isMiningSpotClaim(other.memory, source.id)) {
      claimed.add(miningKey(spot));
    }
  }
  for (const hostile of state.hostiles) {
    occupied.add(miningKey(hostile.pos));
  }

  const remembered = creep.memory.miningSpot;
  let spot: MiningSpot | undefined;
  if (remembered && remembered.sourceId === source.id) {
    const key = miningKey(remembered);
    if (!occupied.has(key) && !claimed.has(key) && spots.some((candidate) => candidate.x === remembered.x && candidate.y === remembered.y)) {
      spot = { x: remembered.x, y: remembered.y };
    }
  }
  if (!spot) spot = pickMiningSpot(creep.pos, spots, occupied, claimed);

  if (!spot) {
    delete creep.memory.miningSpot;
    creep.say("⏳");
    return;
  }

  creep.memory.miningSpot = { x: spot.x, y: spot.y, sourceId: source.id };
  moveCreepTo(creep, new RoomPosition(spot.x, spot.y, creep.room.name), {
    range: 0,
    visualizePathStyle: { stroke: "#ffaa00" },
  });
}

/**
 * 统计每个 source 的 crowd：
 * 1. 已绑定该 source 的 harvester 每个计 1，即使它当前离位送货；
 * 2. 其余己方 creep 按 8 邻域计数；
 * 3. 同一个 creep 只计一次，绑定 harvester 站在自己 source 旁不会重复。
 * 正在孵化的 harvester 只有 Memory，按 sourceId 计入(1)。
 * @param excludeName 调用者自己，不参与 crowd
 */
export function countSourceCrowd(
  creeps: readonly CrowdCreep[],
  spawningMemories: readonly CreepMemory[],
  sources: readonly MiningSource[],
  excludeName?: string,
): Record<string, number> {
  const crowd: Record<string, number> = {};
  const sourceIds = new Set<string>();
  for (const source of sources) {
    crowd[source.id] = 0;
    sourceIds.add(source.id);
  }

  const reservedNames = new Set<string>();
  for (const creep of creeps) {
    if (creep.spawning || creep.name === excludeName) continue;
    const memory = creep.memory;
    if (memory.role !== CreepRole.HARVESTER) continue;
    const sourceId = memory.sourceId;
    if (!sourceId || !sourceIds.has(sourceId)) continue;
    crowd[sourceId] += 1;
    reservedNames.add(creep.name);
  }
  for (const memory of spawningMemories) {
    if (memory.role !== CreepRole.HARVESTER) continue;
    const sourceId = memory.sourceId;
    if (sourceId && sourceIds.has(sourceId)) crowd[sourceId] += 1;
  }

  for (const creep of creeps) {
    if (creep.spawning || creep.name === excludeName) continue;
    for (const source of sources) {
      // 绑定 harvester 已按 sourceId 计过，站在自己 source 旁不再重复。
      if (reservedNames.has(creep.name) && creep.memory.sourceId === source.id) continue;
      if (rangeBetween(creep.pos, source.pos) === 1) crowd[source.id] += 1;
    }
  }

  return crowd;
}

/**
 * 为 builder/upgrader 选择不拥挤的 source：
 * 1. 排除 crowd >= capacity 的 source；
 * 2. 剩余中最小化 crowd / capacity，并列取离 creep 更近的；
 * 3. 全部满（或 capacity 为 0）时回退到 crowd 最少，并列取更近的。
 */
export function pickMiningSource(
  creepPos: MiningPosition,
  sources: readonly MiningSource[],
  capacities: Readonly<Record<string, number>>,
  crowdCounts: Readonly<Record<string, number>>,
): string | undefined {
  let best: { id: string; ratio: number; distance: number } | undefined;

  for (const source of sources) {
    const capacity = capacities[source.id] ?? 0;
    const crowd = crowdCounts[source.id] ?? 0;
    if (capacity <= 0 || crowd >= capacity) continue;

    const ratio = crowd / capacity;
    const distance = rangeBetween(creepPos, source.pos);
    if (!best || ratio < best.ratio || (ratio === best.ratio && distance < best.distance)) {
      best = { id: source.id, ratio, distance };
    }
  }
  if (best) return best.id;

  let fallback: { id: string; crowd: number; distance: number } | undefined;
  for (const source of sources) {
    const crowd = crowdCounts[source.id] ?? 0;
    const distance = rangeBetween(creepPos, source.pos);
    if (!fallback || crowd < fallback.crowd || (crowd === fallback.crowd && distance < fallback.distance)) {
      fallback = { id: source.id, crowd, distance };
    }
  }
  return fallback?.id;
}

/**
 * 统计每个 source 的容量与 crowd，再交给纯函数选 source。
 * crowd 会把已绑定 source 的 harvester 计入，避免 builder/upgrader 抢占固定采矿位。
 */
export function chooseMiningSource(creep: Creep, state: RoomState): Source | undefined {
  // 阻挡结构（constructedWall/spawn/extension 等）占用的邻格不能采矿，也不算容量。
  const blocked = collectBlockingStructureKeys(findBlockingStructures(state.room));
  const capacities: Record<string, number> = {};
  for (const source of state.sources) {
    capacities[source.id] = countSourceCapacity(state.room, source, blocked);
  }

  const crowdCounts = countSourceCrowd(state.creeps, state.spawningMemories, state.sources, creep.name);
  const id = pickMiningSource(creep.pos, state.sources, capacities, crowdCounts);
  return id ? state.sources.find((source) => source.id === id) : undefined;
}
