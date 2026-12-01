import { CreepRole } from "../types.js";
import { getCreepBody } from "../utils/body.js";
import { collectCountedMemories, type RoomState } from "./roomState.js";

/** 人口目标。数值与阈值保持原有行为不变。 */
const SpawnConfig = {
  EARLY_GAME_HARVESTERS: 2,
  EARLY_GAME_BUILDERS: 1,
  EARLY_GAME_UPGRADERS: 1,

  MAX_HARVESTERS: 3,
  MAX_BUILDERS: 2,
  MAX_UPGRADERS: 2,

  EARLY_GAME_ENERGY_THRESHOLD: 300,
};

export interface RoleTargets {
  harvester: number;
  builder: number;
  upgrader: number;
}

export type RoleCounts = Record<CreepRole, number>;

/** 根据房间能量容量决定早期/中期人口目标。 */
export function getRoleTargets(energyCapacityAvailable: number): RoleTargets {
  const isEarlyGame = energyCapacityAvailable < SpawnConfig.EARLY_GAME_ENERGY_THRESHOLD;
  return {
    harvester: isEarlyGame ? SpawnConfig.EARLY_GAME_HARVESTERS : SpawnConfig.MAX_HARVESTERS,
    builder: isEarlyGame ? SpawnConfig.EARLY_GAME_BUILDERS : SpawnConfig.MAX_BUILDERS,
    upgrader: isEarlyGame ? SpawnConfig.EARLY_GAME_UPGRADERS : SpawnConfig.MAX_UPGRADERS,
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

/** 选择已分配 harvester 最少的 source；并列时取第一个。 */
export function pickLeastOccupiedSourceId(sources: ReadonlyArray<{ id: string }>, memories: readonly CreepMemory[]): string | undefined {
  if (sources.length === 0) return undefined;

  const counts = new Map<string, number>();
  for (const memory of memories) {
    if (memory.role !== CreepRole.HARVESTER) continue;
    const sourceId = memory.sourceId;
    if (sourceId) counts.set(sourceId, (counts.get(sourceId) ?? 0) + 1);
  }

  let best = sources[0];
  let bestCount = counts.get(best.id) ?? 0;
  for (const source of sources) {
    const count = counts.get(source.id) ?? 0;
    if (count < bestCount) {
      best = source;
      bestCount = count;
    }
  }
  return best.id;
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
    memory.sourceId = pickLeastOccupiedSourceId(state.sources, memories);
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
