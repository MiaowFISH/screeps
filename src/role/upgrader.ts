import { pickBuildTargetId } from "../room/build.js";
import { selectUpgraderMode } from "../room/controller.js";
import { chooseMiningSource, harvestAtSpot } from "../room/mining.js";
import type { RoomState } from "../room/roomState.js";
import { moveCreepTo } from "../utils/path.js";
import { deliverEnergy, isWorking, withdrawEnergy } from "./energy.js";

/** 升级 controller；不在射程内则移动过去。 */
function upgrade(creep: Creep): void {
  const controller = creep.room.controller;
  if (controller && creep.upgradeController(controller) == ERR_NOT_IN_RANGE) {
    moveCreepTo(creep, controller, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
  }
}

/** 控制器接近降级：保持原来的采集/升级循环。 */
function runUpgradeMode(creep: Creep, state: RoomState): void {
  const upgrading = isWorking(creep.memory.upgrading === true, creep.store[RESOURCE_ENERGY], creep.store.getFreeCapacity());
  if (creep.memory.upgrading && !upgrading) {
    creep.say("🔄 harvest");
  }
  if (!creep.memory.upgrading && upgrading) {
    creep.say("⚡ upgrade");
  }
  creep.memory.upgrading = upgrading;

  if (upgrading) {
    delete creep.memory.miningSpot;
    upgrade(creep);
    return;
  }

  if (withdrawEnergy(creep, state)) {
    // 从 extension 取到的能量直接用于升级，不再回 source。
    delete creep.memory.miningSpot;
    creep.memory.upgrading = true;
    return;
  }

  const source = chooseMiningSource(creep, state);
  if (!source) return;
  if (source.energy === 0) {
    delete creep.memory.miningSpot;
    // 空 source 不浪费行程：身上还有能量就直接去升级。
    if (creep.store[RESOURCE_ENERGY] > 0) {
      creep.memory.upgrading = true;
      upgrade(creep);
    }
    return;
  }
  harvestAtSpot(creep, source, state);
}

/**
 * 控制器安全时的 filler：满仓后优先填 spawn/extension/tower，其次 storage；
 * 全部满时按共享建造目标建路/工地，没有工地才待命。
 */
function runFillerMode(creep: Creep, state: RoomState): void {
  const filling = isWorking(creep.memory.working === true, creep.store[RESOURCE_ENERGY], creep.store.getFreeCapacity());
  creep.memory.working = filling;

  if (filling) {
    delete creep.memory.miningSpot;
    if (deliverEnergy(creep, state)) return;

    const constructionSites = state.constructionSites;
    const targetId = pickBuildTargetId(constructionSites, { sources: state.sources, spawns: state.spawns });
    const target = targetId ? constructionSites.find((site) => site.id === targetId) : undefined;
    if (target) {
      creep.say("🚧 build");
      if (creep.build(target) == ERR_NOT_IN_RANGE) {
        moveCreepTo(creep, target, { range: 1, visualizePathStyle: { stroke: "#00ff00" } });
      }
      return;
    }

    creep.say("😴");
    return;
  }

  const source = chooseMiningSource(creep, state);
  if (!source) return;
  if (source.energy === 0) {
    delete creep.memory.miningSpot;
    creep.say("⏳ wait");
    return;
  }
  harvestAtSpot(creep, source, state);
}

/**
 * Upgrader role - 控制器接近降级时升级；安全时作为 filler 采集并回填建筑。
 * @param creep
 * @param state 本房间本 tick 的共享快照
 */
export const run = (creep: Creep, state: RoomState): void => {
  const mode = selectUpgraderMode(creep.room.controller);
  if (mode === "upgrade") {
    delete creep.memory.working;
    runUpgradeMode(creep, state);
    return;
  }

  delete creep.memory.upgrading;
  runFillerMode(creep, state);
};
