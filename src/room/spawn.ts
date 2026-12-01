import { CreepRole } from "../types.js";
import { getCreepBody } from "../utils/body.js";
import { collectCountedMemories, type RoomState } from "./roomState.js";

/**
 * 人口目标按 energyCapacityAvailable 分档：
 * <=300（RCL1）：2H/1B/1U；301-550（RCL2）：3H/1B/1U；>550（RCL3+）：3H/2B/2U。
 */
const SpawnConfig = {
  EARLY_HARVESTERS: 2,
  EARLY_BUILDERS: 1,
  EARLY_UPGRADERS: 1,

  MID_HARVESTERS: 3,
  MID_BUILDERS: 1,
  MID_UPGRADERS: 1,

  MAX_HARVESTERS: 3,
  MAX_BUILDERS: 2,
  MAX_UPGRADERS: 2,

  EARLY_ENERGY_THRESHOLD: 300,
  MID_ENERGY_THRESHOLD: 550,
};

export interface RoleTargets {
  harvester: number;
  builder: number;
  upgrader: number;
}

export type RoleCounts = Record<CreepRole, number>;

/** 根据房间能量容量决定人口目标。 */
export function getRoleTargets(energyCapacityAvailable: number): RoleTargets {
  if (energyCapacityAvailable <= SpawnConfig.EARLY_ENERGY_THRESHOLD) {
    return {
      harvester: SpawnConfig.EARLY_HARVESTERS,
      builder: SpawnConfig.EARLY_BUILDERS,
      upgrader: SpawnConfig.EARLY_UPGRADERS,
    };
  }
  if (energyCapacityAvailable <= SpawnConfig.MID_ENERGY_THRESHOLD) {
    return {
      harvester: SpawnConfig.MID_HARVESTERS,
      builder: SpawnConfig.MID_BUILDERS,
      upgrader: SpawnConfig.MID_UPGRADERS,
    };
  }
  return {
    harvester: SpawnConfig.MAX_HARVESTERS,
    builder: SpawnConfig.MAX_BUILDERS,
    upgrader: SpawnConfig.MAX_UPGRADERS,
  };
}

/** 统计一组 creep memory 的三个已知角色数量；未知角色忽略。 */
export function countRoles(memories: readonly CreepMemory[]): RoleCounts {
  const counts: RoleCounts = {
    [CreepRole.HARVESTER]: 0,
    [CreepRole.BUILDER]: 0,
    [CreepRole.UPGRADER]: 0,
  };
  for (const memory of memories) {
    if (memory.role === CreepRole.HARVESTER) counts[CreepRole.HARVESTER] += 1;
    else if (memory.role === CreepRole.BUILDER) counts[CreepRole.BUILDER] += 1;
    else if (memory.role === CreepRole.UPGRADER) counts[CreepRole.UPGRADER] += 1;
  }
  return counts;
}

/** 按优先级挑选下一个要生产的角色；人口已达标时返回 undefined。 */
export function pickRole(counts: RoleCounts, targets: RoleTargets): CreepRole | undefined {
  if (counts[CreepRole.HARVESTER] < targets.harvester) return CreepRole.HARVESTER;
  if (counts[CreepRole.BUILDER] < targets.builder) return CreepRole.BUILDER;
  if (counts[CreepRole.UPGRADER] < targets.upgrader) return CreepRole.UPGRADER;
  return undefined;
}

/** 返回第一个空闲 spawn；全部在孵化中时返回 undefined。 */
export function pickIdleSpawn<T extends { spawning: unknown }>(spawns: readonly T[]): T | undefined {
  for (const spawn of spawns) {
    if (!spawn.spawning) return spawn;
  }
  return undefined;
}

/** source 8 邻域的可走地形：只记录墙，未记录的格子视为可走。 */
export interface NeighborTerrain {
  wall: ReadonlySet<string>;
}

/** 统计 source 周围 8 邻域中非墙的格子数（即理论可采矿站位）。 */
export function countWalkableNeighbors(terrain: NeighborTerrain, source: { x: number; y: number }): number {
  let count = 0;
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const x = source.x + dx;
      const y = source.y + dy;
      if (x < 1 || x > 48 || y < 1 || y > 48) continue;
      if (terrain.wall.has(`${x},${y}`)) continue;
      count += 1;
    }
  }
  return count;
}

export interface SourceCandidate {
  id: string;
  cost: number;
  capacity: number;
  assigned: number;
}

/**
 * 选择下一个 harvester 的 source：
 * 1. 排除 assigned >= capacity 的 source；
 * 2. 在剩余中最小化 cost * (assigned + 1)，并列取第一个；
 * 3. 全部满时回退到 assigned 最少，并列取第一个。
 */
export function pickSource(candidates: readonly SourceCandidate[]): string | undefined {
  let best: SourceCandidate | undefined;
  let bestScore = Infinity;

  for (const candidate of candidates) {
    if (candidate.assigned >= candidate.capacity) continue;
    const score = candidate.cost * (candidate.assigned + 1);
    if (score < bestScore) {
      best = candidate;
      bestScore = score;
    }
  }
  if (best) return best.id;

  for (const candidate of candidates) {
    if (!best || candidate.assigned < best.assigned) best = candidate;
  }
  return best?.id;
}

/** 用 room.getTerrain() 计算 source 的可采矿站位数量。 */
export function countSourceCapacity(room: Room, source: Source): number {
  const terrain = room.getTerrain();
  const wall = new Set<string>();
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      const x = source.pos.x + dx;
      const y = source.pos.y + dy;
      if (x < 1 || x > 48 || y < 1 || y > 48) continue;
      if (terrain.get(x, y) & TERRAIN_MASK_WALL) wall.add(`${x},${y}`);
    }
  }
  return countWalkableNeighbors({ wall }, source.pos);
}

/** 仅在确实要产 harvester 时调用：每个 source 算一次 PathFinder 成本与站位容量。 */
function buildSourceCandidates(state: RoomState, spawn: StructureSpawn, memories: readonly CreepMemory[]): SourceCandidate[] {
  const assignedBySource = new Map<string, number>();
  for (const memory of memories) {
    if (memory.role !== CreepRole.HARVESTER) continue;
    const sourceId = memory.sourceId;
    if (sourceId) assignedBySource.set(sourceId, (assignedBySource.get(sourceId) ?? 0) + 1);
  }

  return state.sources.map((source) => ({
    id: source.id,
    cost: PathFinder.search(spawn.pos, source.pos, { plainCost: 1, swampCost: 5 }).cost,
    capacity: countSourceCapacity(state.room, source),
    assigned: assignedBySource.get(source.id) ?? 0,
  }));
}

/** 在 spawn 上方显示正在孵化的 creep 角色；Game.creeps 里还没有该 creep 时跳过。 */
function showSpawning(spawns: readonly StructureSpawn[]): void {
  for (const spawn of spawns) {
    const spawning = spawn.spawning;
    if (!spawning) continue;
    const spawningCreep = Game.creeps[spawning.name];
    if (!spawningCreep) continue;
    spawn.room.visual.text(`🛠️${spawningCreep.memory.role ?? "?"}`, spawn.pos.x + 1, spawn.pos.y, {
      align: "left",
      opacity: 0.8,
    });
  }
}

/**
 * 单个房间的产兵：每 tick 最多挑一个空闲 spawn 产一个 creep。
 * 没有空闲 spawn 或人口达标时不做任何事。
 */
export function runSpawn(state: RoomState): void {
  showSpawning(state.spawns);

  const spawn = pickIdleSpawn(state.spawns);
  if (!spawn) return;

  const memories = collectCountedMemories(state.creeps, state.spawningMemories);
  const role = pickRole(countRoles(memories), getRoleTargets(state.room.energyCapacityAvailable));
  if (!role) return;

  const memory: CreepMemory = { role, room: state.room.name };
  if (role === CreepRole.HARVESTER) {
    memory.sourceId = pickSource(buildSourceCandidates(state, spawn, memories));
  }

  const name = `${role}_${state.room.name}_${Game.time}`;
  const result = spawn.spawnCreep(getCreepBody(role, state.room.energyAvailable), name, { memory });
  if (result === OK) {
    console.log(`[spawn] ${state.room.name}/${spawn.name} -> ${name}`);
  } else if (result !== ERR_NOT_ENOUGH_ENERGY) {
    // 能量不足是常态，不刷屏；其他失败说明配置或状态异常，需要可见。
    console.log(`[spawn] ${state.room.name}/${spawn.name} -> ${name} failed: ${result}`);
  }
}
