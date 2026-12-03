import { filterEnergyPickups, getWithdrawAmount } from "../room/energy.js";
import type { RoomState } from "../room/roomState.js";

/**
 * 角色工作态：满仓才进入工作；一旦进入，身上有能量就继续用到 0。
 * @param wasWorking 上一 tick 是否处于工作态
 * @param energy 当前携带能量
 * @param freeCapacity 当前剩余容量
 */
export function isWorking(wasWorking: boolean, energy: number, freeCapacity: number): boolean {
  return energy > 0 && (wasWorking || freeCapacity === 0);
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
    creep.moveTo(target, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
    return true;
  }
  // 同伴在本 tick 抢先取空时回退到采集。
  return result === OK;
}
