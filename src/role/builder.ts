import { chooseMiningSource } from "../room/mining.js";
import type { RoomState } from "../room/roomState.js";

/** 选出进度最高的建造点；没有建造点返回 undefined。 */
function pickConstructionSite(sites: readonly ConstructionSite[]): ConstructionSite | undefined {
  let best: ConstructionSite | undefined;
  for (const site of sites) {
    if (!best || site.progress > best.progress) best = site;
  }
  return best;
}

/**
 * Builder role - Focuses on completing one construction site at a time
 * @param creep
 * @param state 本房间本 tick 的共享快照
 */
export const run = (creep: Creep, state: RoomState): void => {
  // Switch between building and harvesting
  if (creep.memory.building && creep.store[RESOURCE_ENERGY] == 0) {
    creep.memory.building = false;
    creep.memory.targetConstructionSite = undefined;
    creep.say("🔄 harvest");
  }
  if (!creep.memory.building && creep.store.getFreeCapacity() == 0) {
    creep.memory.building = true;
    creep.say("🚧 build");
  }

  if (creep.memory.building) {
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
        creep.moveTo(target, { visualizePathStyle: { stroke: "#ffffff" } });
      }
    } else {
      // No construction sites, help upgrade controller instead
      const controller = creep.room.controller;
      if (controller && creep.upgradeController(controller) == ERR_NOT_IN_RANGE) {
        creep.moveTo(controller, { visualizePathStyle: { stroke: "#ffffff" } });
      }
    }
  } else {
    const source = chooseMiningSource(creep, state);
    if (source && creep.harvest(source) == ERR_NOT_IN_RANGE) {
      creep.moveTo(source, { visualizePathStyle: { stroke: "#ffaa00" } });
    }
  }
};
