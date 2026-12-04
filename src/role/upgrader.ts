import type { RoomState } from "../room/roomState.js";
import { moveCreepTo } from "../utils/path.js";
import { withdrawEnergy } from "./energy.js";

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
 * Upgrader role - 装满再出发：装填阶段只取产兵预留以上的盈余能量，装满才去 controller。
 * 没有可支取能量时原地待命，不抢 spawn/extension 的产兵能量，也不自己采矿；出发后升级到空仓再回补。
 * @param creep
 * @param state 本房间本 tick 的共享快照
 */
export const run = (creep: Creep, state: RoomState): void => {
  // upgrader 不再采矿，清掉旧版本留下的矿位认领。
  delete creep.memory.miningSpot;

  const energy = creep.store[RESOURCE_ENERGY];
  const freeCapacity = creep.store.getFreeCapacity(RESOURCE_ENERGY);

  // 空仓：重新进入装填阶段；装满：出发后一直升级到空仓。
  if (energy === 0) creep.memory.filling = true;
  if (freeCapacity === 0) creep.memory.filling = false;

  if (creep.memory.filling !== false && freeCapacity > 0) {
    creep.memory.filling = true;
    const logistics = state.logistics;
    if (withdrawEnergy(creep, state, logistics?.hub ? (container) => container.id === logistics.hub?.id : undefined)) return;
    // 容器/extension 暂时没有能量：就地等补满，绝不带着零头出发。
    creep.say("⏳");
    return;
  }

  if (energy > 0) upgrade(creep);
};
