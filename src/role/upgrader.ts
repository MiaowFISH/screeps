import { chooseMiningSource } from "../room/mining.js";
import type { RoomState } from "../room/roomState.js";

/**
 * Upgrader role - Upgrades the room controller
 * In early game, only upgrade when energy is abundant
 * @param creep
 * @param state 本房间本 tick 的共享快照
 */
export const run = (creep: Creep, state: RoomState): void => {
  if (creep.memory.upgrading && creep.store[RESOURCE_ENERGY] == 0) {
    creep.memory.upgrading = false;
    creep.say("🔄 harvest");
  }
  if (!creep.memory.upgrading && creep.store.getFreeCapacity() == 0) {
    creep.memory.upgrading = true;
    creep.say("⚡ upgrade");
  }

  if (creep.memory.upgrading) {
    const controller = creep.room.controller;
    if (controller && creep.upgradeController(controller) == ERR_NOT_IN_RANGE) {
      creep.moveTo(controller, { visualizePathStyle: { stroke: "#ffffff" } });
    }
  } else {
    const source = chooseMiningSource(creep, state);
    if (source && creep.harvest(source) == ERR_NOT_IN_RANGE) {
      creep.moveTo(source, { visualizePathStyle: { stroke: "#ffaa00" } });
    }
  }
};
