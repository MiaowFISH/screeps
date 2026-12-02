import { chooseMiningSource } from "../room/mining.js";
import type { RoomState } from "../room/roomState.js";
import { isWorking, withdrawEnergy } from "./energy.js";

/** 选出进度最高的建造点；没有建造点返回 undefined。 */
function pickConstructionSite(sites: readonly ConstructionSite[]): ConstructionSite | undefined {
  let best: ConstructionSite | undefined;
  for (const site of sites) {
    if (!best || site.progress > best.progress) best = site;
  }
  return best;
}

/** 建造优先，没有工地时升级 controller；直到能量耗尽。 */
function buildOrUpgrade(creep: Creep, state: RoomState): void {
  let target: ConstructionSite | null = null;

  // Try to continue building the assigned construction site
  if (creep.memory.targetConstructionSite) {
    target = Game.getObjectById(creep.memory.targetConstructionSite as Id<ConstructionSite>);
    // If target no longer exists, clear it
    if (!target) {
      creep.memory.targetConstructionSite = undefined;
    }
  }

  if (!target) {
    target = pickConstructionSite(state.constructionSites) ?? null;
    if (target) {
      creep.memory.targetConstructionSite = target.id;
    }
  }

  if (target) {
    if (creep.build(target) == ERR_NOT_IN_RANGE) {
      creep.moveTo(target, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
    }
  } else {
    // No construction sites, help upgrade controller instead
    const controller = creep.room.controller;
    if (controller && creep.upgradeController(controller) == ERR_NOT_IN_RANGE) {
      creep.moveTo(controller, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
    }
  }
}

/**
 * Builder role - Focuses on completing one construction site at a time
 * @param creep
 * @param state 本房间本 tick 的共享快照
 */
export const run = (creep: Creep, state: RoomState): void => {
  const building = isWorking(creep.memory.building === true, creep.store[RESOURCE_ENERGY], creep.store.getFreeCapacity());
  if (creep.memory.building && !building) {
    creep.memory.targetConstructionSite = undefined;
    creep.say("🔄 harvest");
  }
  if (!creep.memory.building && building) {
    creep.say("🚧 build");
  }
  creep.memory.building = building;

  if (building) {
    buildOrUpgrade(creep, state);
    return;
  }

  if (withdrawEnergy(creep, state)) {
    // 从 extension 取到的能量直接用于建造，不再回 source。
    creep.memory.building = true;
    return;
  }

  const source = chooseMiningSource(creep, state);
  if (!source) return;
  if (source.energy === 0) {
    // 空 source 不浪费行程：身上还有能量就直接去建造/升级。
    if (creep.store[RESOURCE_ENERGY] > 0) {
      creep.memory.building = true;
      buildOrUpgrade(creep, state);
    }
    return;
  }
  if (creep.harvest(source) == ERR_NOT_IN_RANGE) {
    creep.moveTo(source, { range: 1, visualizePathStyle: { stroke: "#ffaa00" } });
  }
};
