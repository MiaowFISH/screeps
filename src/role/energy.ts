import { filterEnergyPickups, getWithdrawAmount } from "../room/energy.js";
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

export type EnergyDeliveryTarget = StructureSpawn | StructureExtension | StructureTower | StructureStorage;

export interface EnergyDeliveryLike {
  structureType: string;
  store: { getFreeCapacity(resource?: ResourceConstant): number | null };
}

/** 已建成且还有能量空间的可投递结构：spawn/extension/tower/storage。 */
export function isEnergyDeliveryTarget(structure: AnyOwnedStructure): structure is EnergyDeliveryTarget {
  return (
    (structure.structureType === STRUCTURE_SPAWN ||
      structure.structureType === STRUCTURE_EXTENSION ||
      structure.structureType === STRUCTURE_TOWER ||
      structure.structureType === STRUCTURE_STORAGE) &&
    structure.store.getFreeCapacity(RESOURCE_ENERGY) > 0
  );
}

/**
 * 纯函数：先选 spawn/extension/tower 中最近的，全部满/不存在时才选 storage。
 * range 由调用方注入，便于脱离 RoomPosition 测试。
 */
export function pickEnergyTarget<T extends EnergyDeliveryLike>(targets: readonly T[], range: (target: T) => number): T | undefined {
  const primary = targets.filter((target) => target.structureType !== STRUCTURE_STORAGE && (target.store.getFreeCapacity(RESOURCE_ENERGY) ?? 0) > 0);
  const storage = targets.filter((target) => target.structureType === STRUCTURE_STORAGE && (target.store.getFreeCapacity(RESOURCE_ENERGY) ?? 0) > 0);

  for (const group of [primary, storage]) {
    let best: T | undefined;
    for (const target of group) {
      if (best === undefined || range(target) < range(best)) best = target;
    }
    if (best !== undefined) return best;
  }
  return undefined;
}

/** 选一个能量投递目标；spawn/extension/tower 优先于 storage。 */
export function findEnergyTarget(creep: Creep, state: RoomState): EnergyDeliveryTarget | undefined {
  const targets = state.structures.filter(isEnergyDeliveryTarget);
  return pickEnergyTarget(targets, (target) => creep.pos.getRangeTo(target));
}

/**
 * 投递能量：有目标就 transfer，不在射程则移动过去。
 * 返回 true 表示本 tick 已处理（移动或 transfer 成功）；没有目标返回 false。
 */
export function deliverEnergy(creep: Creep, state: RoomState): boolean {
  const target = findEnergyTarget(creep, state);
  if (!target) return false;
  const result = creep.transfer(target, RESOURCE_ENERGY);
  if (result === ERR_NOT_IN_RANGE) {
    moveCreepTo(creep, target, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
    return true;
  }
  return result === OK;
}

/**
 * builder/upgrader 取能：只花房间超过产兵保留量的能量，从最近的可用 extension 支取。
 * 返回 true 表示本 tick 已处理（在移动或已取到能量）；没有额度或没有目标时交给采集。
 */
export function withdrawEnergy(creep: Creep, state: RoomState): boolean {
  const amount = getWithdrawAmount(creep.store.getFreeCapacity(RESOURCE_ENERGY), state.room.energyAvailable, state.spawnReserve);
  if (amount <= 0) return false;

  const targets = filterEnergyPickups(state.structures, amount);
  if (targets.length === 0) return false;

  // extension 通常簇拥在 spawn 周围，按距离取最近即可，避免每 tick PathFinder。
  const target = creep.pos.findClosestByRange(targets);
  if (!target) return false;

  const result = creep.withdraw(target, RESOURCE_ENERGY, amount);
  if (result === ERR_NOT_IN_RANGE) {
    moveCreepTo(creep, target, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
    return true;
  }
  // 同伴在本 tick 抢先取空时回退到采集。
  return result === OK;
}
