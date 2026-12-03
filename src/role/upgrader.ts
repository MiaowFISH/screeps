import type { RoomState } from "../room/roomState.js";
import { moveCreepTo } from "../utils/path.js";
import { withdrawEnergy } from "./energy.js";

/**
 * 装填阶段没有可支取能量时的最长等待（tick）。
 * E28S57 的 controller 离 spawn 约 20 格，单程约 20 tick；50 tick 覆盖一次 harvester
 * 往返加投递余量，再等下去不如先带着偏载上去升级，避免永久待命。
 */
export const UPGRADER_FILL_TIMEOUT = 50;

/** upgradeController 的射程；射程内的偏载 creep 就地升级，不为补满折返。 */
const UPGRADE_RANGE = 3;

/** 升级 controller；不在射程内则移动过去。 */
function upgrade(creep: Creep): void {
  const controller = creep.room.controller;
  if (!controller) return;
  creep.say("⚡ upgrade");
  if (creep.upgradeController(controller) == ERR_NOT_IN_RANGE) {
    moveCreepTo(creep, controller, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
  }
}

/**
 * Upgrader role - 装满再出发：装填阶段只取产兵预留以上的盈余能量，装满或超时才去 controller。
 * 没有盈余时原地待命，不抢 spawn/extension 的产兵能量，也不自己采矿；出发后升级到空仓再回补。
 * @param creep
 * @param state 本房间本 tick 的共享快照
 */
export const run = (creep: Creep, state: RoomState): void => {
  // upgrader 不再采矿，清掉旧版本留下的矿位认领。
  delete creep.memory.miningSpot;

  const energy = creep.store[RESOURCE_ENERGY];
  const freeCapacity = creep.store.getFreeCapacity(RESOURCE_ENERGY);

  // 空仓：重新进入装填阶段，重新给这次补能计时。
  if (energy === 0) {
    creep.memory.filling = true;
    delete creep.memory.fillSince;
  }

  // 装满即出发：之后一直升级到空仓，不再回 extension 补能。
  if (energy > 0 && freeCapacity === 0) {
    creep.memory.filling = false;
    delete creep.memory.fillSince;
  }

  const controller = creep.room.controller;
  // 已在 controller 射程内的偏载 creep 就地升级，不为补满折返。
  if (controller && energy > 0 && freeCapacity > 0 && creep.pos.getRangeTo(controller) <= UPGRADE_RANGE) {
    creep.memory.filling = false;
    delete creep.memory.fillSince;
  }

  if (creep.memory.filling !== false && freeCapacity > 0) {
    creep.memory.filling = true;
    if (withdrawEnergy(creep, state)) {
      // 有进展（取到能量或正在移动过去），重新计时；本 tick 不升级。
      delete creep.memory.fillSince;
      return;
    }

    const fillSince = creep.memory.fillSince ?? Game.time;
    creep.memory.fillSince = fillSince;
    if (Game.time - fillSince < UPGRADER_FILL_TIMEOUT) {
      creep.say("⏳");
      return;
    }

    // 长时间没有可支取能量：带着偏载出发，避免永久待命。
    creep.memory.filling = false;
    delete creep.memory.fillSince;
  }

  if (energy > 0) {
    upgrade(creep);
  }
};
