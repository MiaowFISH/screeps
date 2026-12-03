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
 * Upgrader role - 有能量就持续升级 controller；空手时只取产兵预留以上的盈余能量。
 * 没有盈余时待命，不抢 spawn/extension 的产兵能量，也不自己采矿。
 * @param creep
 * @param state 本房间本 tick 的共享快照
 */
export const run = (creep: Creep, state: RoomState): void => {
  // upgrader 不再采矿，清掉旧版本留下的矿位认领。
  delete creep.memory.miningSpot;

  if (creep.store[RESOURCE_ENERGY] === 0) {
    withdrawEnergy(creep, state);
  }

  if (creep.store[RESOURCE_ENERGY] > 0) {
    upgrade(creep);
  }
};
