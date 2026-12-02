import { chooseMiningSource } from "../room/mining.js";
import type { RoomState } from "../room/roomState.js";
import { isWorking, withdrawEnergy } from "./energy.js";

/** 升级 controller；不在射程内则移动过去。 */
function upgrade(creep: Creep): void {
  const controller = creep.room.controller;
  if (controller && creep.upgradeController(controller) == ERR_NOT_IN_RANGE) {
    creep.moveTo(controller, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
  }
}

/**
 * Upgrader role - Upgrades the room controller
 * @param creep
 * @param state 本房间本 tick 的共享快照
 */
export const run = (creep: Creep, state: RoomState): void => {
  const upgrading = isWorking(creep.memory.upgrading === true, creep.store[RESOURCE_ENERGY], creep.store.getFreeCapacity());
  if (creep.memory.upgrading && !upgrading) {
    creep.say("🔄 harvest");
  }
  if (!creep.memory.upgrading && upgrading) {
    creep.say("⚡ upgrade");
  }
  creep.memory.upgrading = upgrading;

  if (upgrading) {
    upgrade(creep);
    return;
  }

  if (withdrawEnergy(creep, state)) {
    // 从 extension 取到的能量直接用于升级，不再回 source。
    creep.memory.upgrading = true;
    return;
  }

  const source = chooseMiningSource(creep, state);
  if (!source) return;
  if (source.energy === 0) {
    // 空 source 不浪费行程：身上还有能量就直接去升级。
    if (creep.store[RESOURCE_ENERGY] > 0) {
      creep.memory.upgrading = true;
      upgrade(creep);
    }
    return;
  }
  if (creep.harvest(source) == ERR_NOT_IN_RANGE) {
    creep.moveTo(source, { range: 1, visualizePathStyle: { stroke: "#ffaa00" } });
  }
};
