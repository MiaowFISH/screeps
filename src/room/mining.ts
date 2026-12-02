import { CreepRole } from "../types.js";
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
