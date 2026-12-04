import {
  MIN_PICKUP_ENERGY,
  LOOSE_ENERGY_PICKUP_RANGE,
  TOWER_ENERGY_PRIORITY_THRESHOLD,
  filterEnergyPickups,
  getWithdrawAmount,
  type EnergyPickup,
} from "../room/energy.js";
import type { RoomState } from "../room/roomState.js";
import { moveCreepTo } from "../utils/path.js";

/**
 * 角色工作态：满仓才进入工作；一旦进入，身上有能量就继续用到 0。
 * @param wasWorking 上一 tick 是否处于工作态
 * @param energy 当前携带能量
 * @param freeCapacity 当前剩余容量
 */
export function isWorking(wasWorking: boolean, energy: number, freeCapacity: number): boolean {
  return energy > 0 && (wasWorking || freeCapacity === 0);
}

export type EnergyDeliveryTarget = StructureSpawn | StructureExtension | StructureTower | StructureStorage | StructureContainer;

export interface EnergyDeliveryLike {
  id: string;
  structureType: string;
  store: {
    getFreeCapacity(resource?: ResourceConstant): number | null;
    /** tower 需要读取存量判断补能优先级；测试桩可省略。 */
    getUsedCapacity?(resource?: ResourceConstant): number | null;
  };
}

/** 已建成且还有能量空间的可投递结构：spawn/extension/tower/storage/container。 */
export function isEnergyDeliveryTarget(structure: AnyStructure): structure is EnergyDeliveryTarget {
  return (
    (structure.structureType === STRUCTURE_SPAWN ||
      structure.structureType === STRUCTURE_EXTENSION ||
      structure.structureType === STRUCTURE_TOWER ||
      structure.structureType === STRUCTURE_STORAGE ||
      structure.structureType === STRUCTURE_CONTAINER) &&
    structure.store.getFreeCapacity(RESOURCE_ENERGY) > 0
  );
}

/**
 * 投递优先级：0 spawn/extension（产兵缓冲），1 低于阈值的 tower，2 container，3 storage，4 其余 tower 余量。
 */
export function energyDeliveryPriority(target: EnergyDeliveryLike): number {
  if (target.structureType === STRUCTURE_SPAWN || target.structureType === STRUCTURE_EXTENSION) return 0;
  if (target.structureType === STRUCTURE_TOWER) {
    const energy = target.store.getUsedCapacity?.(RESOURCE_ENERGY) ?? 0;
    return energy < TOWER_ENERGY_PRIORITY_THRESHOLD ? 1 : 4;
  }
  if (target.structureType === STRUCTURE_CONTAINER) return 2;
  if (target.structureType === STRUCTURE_STORAGE) return 3;
  return 4;
}

export interface EnergyTargetOptions<T> {
  /** container 同 fill 时的稳定排序；通常传离 spawn 距离与固定坐标，保证多个 creep 填同一个容器。 */
  containerRank?: (target: T) => number;
}

/**
 * 纯函数：按投递优先级分组；container 先填已有能量最多的一个（fill），fill 相同按 containerRank，再按距离。
 * 其它结构组内取最近；同距离保持输入顺序。
 * range 由调用方注入，便于脱离 RoomPosition 测试；excluded 用于同 tick 失败后重试下一个目标。
 */
export function pickEnergyTarget<T extends EnergyDeliveryLike>(
  targets: readonly T[],
  range: (target: T) => number,
  excluded?: ReadonlySet<string>,
  options: EnergyTargetOptions<T> = {},
): T | undefined {
  let best: T | undefined;
  let bestPriority = Infinity;
  let bestFill = -1;
  let bestRank = Infinity;
  let bestRange = Infinity;

  for (const target of targets) {
    if (excluded?.has(target.id)) continue;
    if ((target.store.getFreeCapacity(RESOURCE_ENERGY) ?? 0) <= 0) continue;
    const priority = energyDeliveryPriority(target);
    const fill = target.structureType === STRUCTURE_CONTAINER ? (target.store.getUsedCapacity?.(RESOURCE_ENERGY) ?? 0) : 0;
    const rank = target.structureType === STRUCTURE_CONTAINER ? (options.containerRank?.(target) ?? 0) : 0;
    const distance = range(target);
    if (
      priority < bestPriority ||
      (priority === bestPriority && (fill > bestFill || (fill === bestFill && (rank < bestRank || (rank === bestRank && distance < bestRange)))))
    ) {
      best = target;
      bestPriority = priority;
      bestFill = fill;
      bestRank = rank;
      bestRange = distance;
    }
  }
  return best;
}

/** 选一个能量投递目标：spawn/extension → 低能量 tower → container（优先填满一个）→ storage → tower 余量。 */
export function findEnergyTarget(
  creep: Creep,
  state: RoomState,
  excluded?: ReadonlySet<string>,
  accept?: (target: EnergyDeliveryTarget) => boolean,
): EnergyDeliveryTarget | undefined {
  const spawn = state.spawns?.[0];
  const targets = [...state.structures, ...state.containers].filter(isEnergyDeliveryTarget).filter((target) => accept?.(target) ?? true);
  return pickEnergyTarget(targets, (target) => creep.pos.getRangeTo(target), excluded, {
    // fill 相同按离 spawn 距离，再用固定坐标顺序，保证所有 creep 选同一个容器。
    containerRank: (target) => (spawn ? spawn.pos.getRangeTo(target) : 0) * 10_000 + target.pos.x * 100 + target.pos.y,
  });
}

/**
 * 投递能量：有目标就 transfer，不在射程则移动过去。
 * 目标在快照之后被同伴填满时排除它并重试下一个候选，而不是直接放弃本 tick。
 * accept 在选目标阶段过滤候选项（例如“只为值得折返的目标掉头”）。
 * 返回 true 表示本 tick 已处理（移动或 transfer 成功）；没有目标返回 false。
 */
export function deliverEnergy(creep: Creep, state: RoomState, accept?: (target: EnergyDeliveryTarget) => boolean): boolean {
  const attempted = new Set<string>();
  for (;;) {
    const target = findEnergyTarget(creep, state, attempted, accept);
    if (!target) return false;
    const result = creep.transfer(target, RESOURCE_ENERGY);
    if (result === ERR_NOT_IN_RANGE) {
      moveCreepTo(creep, target, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
      return true;
    }
    if (result === OK) return true;
    if (result === ERR_FULL || result === ERR_NOT_ENOUGH_RESOURCES) {
      attempted.add(target.id);
      continue;
    }
    return false;
  }
}

function closestExcluding<T extends { id: string; pos: RoomPosition }>(creep: Creep, targets: readonly T[], excluded: ReadonlySet<string>): T | undefined {
  let best: T | undefined;
  let bestRange = Infinity;
  for (const target of targets) {
    if (excluded.has(target.id)) continue;
    const range = creep.pos.getRangeTo(target);
    if (range < bestRange) {
      best = target;
      bestRange = range;
    }
  }
  return best;
}

/**
 * 依次尝试一个取能组：最近目标失败（被同伴取空/自身已满）时排除并重试下一个。
 * 返回 true 表示本 tick 已处理（在移动或已取到能量）。
 */
function withdrawFromGroup<T extends EnergyPickup & Structure>(creep: Creep, targets: readonly T[], amount: number): boolean {
  const attempted = new Set<string>();
  for (;;) {
    const target = closestExcluding(creep, targets, attempted);
    if (!target) return false;
    // 一个 extension 只有 50 能量，而 2-CARRY creep 的计划支取量是 100：
    // 显式传入超过单个目标存量的 amount 会被引擎判定为 ERR_NOT_ENOUGH_RESOURCES。
    const available = target.store?.getUsedCapacity(RESOURCE_ENERGY) ?? amount;
    if (available <= 0) {
      attempted.add(target.id);
      continue;
    }
    const result = creep.withdraw(target, RESOURCE_ENERGY, Math.min(amount, available));
    if (result === ERR_NOT_IN_RANGE) {
      moveCreepTo(creep, target, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
      return true;
    }
    if (result === OK) return true;
    if (result === ERR_FULL || result === ERR_NOT_ENOUGH_RESOURCES) {
      attempted.add(target.id);
      continue;
    }
    return false;
  }
}

/**
 * builder/upgrader 取能：
 * - 容器建成后：只从 container/storage 取能，spawn/extension 留给产兵；
 * - 还没有容器：使用 extension 的产兵盈余（允许取零头），再 storage。
 * 组内最近目标失败时换下一个候选，不把本次 tick 让给采集。
 * 返回 true 表示本 tick 已处理（在移动或已取到能量）；没有额度或没有目标时交给采集。
 */
export function withdrawEnergy(creep: Creep, state: RoomState, acceptContainer?: (container: StructureContainer) => boolean): boolean {
  const freeCapacity = creep.store.getFreeCapacity(RESOURCE_ENERGY);
  if (freeCapacity <= 0) return false;

  // 容器建成后，worker 只吃 container/storage，ext 的能量全部留给 spawn 产兵。
  if (state.containers.length === 0) {
    const extensionAmount = getWithdrawAmount(freeCapacity, state.room.energyAvailable, state.spawnReserve);
    if (extensionAmount > 0) {
      const extensionTargets = filterEnergyPickups(
        state.structures.filter((structure) => structure.structureType === STRUCTURE_EXTENSION),
        extensionAmount,
      );
      if (withdrawFromGroup(creep, extensionTargets, extensionAmount)) return true;
    }
  }

  const containerTargets = filterEnergyPickups(acceptContainer ? state.containers.filter(acceptContainer) : state.containers, freeCapacity);
  if (withdrawFromGroup(creep, containerTargets, freeCapacity)) return true;

  const storageTargets = filterEnergyPickups(
    state.structures.filter((structure) => structure.structureType === STRUCTURE_STORAGE),
    freeCapacity,
  );
  return withdrawFromGroup(creep, storageTargets, freeCapacity);
}

/**
 * 空手时顺路可拿的掉落能量/墓碑：射程内、数量不低于 MIN_PICKUP_ENERGY，取最近者。
 * 资源取 drop.amount，墓碑取 store 里的能量。
 */
export function findLooseEnergy(creep: Creep, state: RoomState): Resource | Tombstone | undefined {
  let best: Resource | Tombstone | undefined;
  let bestRange = Infinity;

  for (const drop of state.droppedEnergy) {
    if (drop.resourceType !== RESOURCE_ENERGY || drop.amount < MIN_PICKUP_ENERGY) continue;
    const range = creep.pos.getRangeTo(drop);
    if (range > LOOSE_ENERGY_PICKUP_RANGE) continue;
    if (range < bestRange) {
      best = drop;
      bestRange = range;
    }
  }
  for (const tombstone of state.tombstones) {
    const energy = tombstone.store.getUsedCapacity(RESOURCE_ENERGY) ?? 0;
    if (energy < MIN_PICKUP_ENERGY) continue;
    const range = creep.pos.getRangeTo(tombstone);
    if (range > LOOSE_ENERGY_PICKUP_RANGE) continue;
    if (range < bestRange) {
      best = tombstone;
      bestRange = range;
    }
  }

  return best;
}

/**
 * 顺路拾取已有的掉落能量/墓碑能量，避免浪费。
 * 返回 true 表示本 tick 已处理（在移动或已拾取）；没有目标返回 false。
 */
export function pickupLooseEnergy(creep: Creep, state: RoomState): boolean {
  const target = findLooseEnergy(creep, state);
  if (!target) return false;
  const result = "store" in target ? creep.withdraw(target, RESOURCE_ENERGY) : creep.pickup(target);
  if (result === ERR_NOT_IN_RANGE) {
    moveCreepTo(creep, target, { range: 1, visualizePathStyle: { stroke: "#00ffff" } });
    return true;
  }
  return result === OK;
}
