/**
 * Builder role - Focuses on completing one construction site at a time
 * @param creep
 */
export const run = (creep: Creep) => {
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

    // If no target assigned, find a new one
    if (!target) {
      const sites = creep.room.find(FIND_CONSTRUCTION_SITES);
      if (sites.length > 0) {
        // Sort by progress (descending) to prioritize nearly complete structures
        sites.sort((a, b) => b.progress - a.progress);
        target = sites[0];
        creep.memory.targetConstructionSite = target.id;
      }
    }

    // Build the target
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
    // Harvest energy
    const sources = creep.room.find(FIND_SOURCES);
    if (creep.harvest(sources[0]) == ERR_NOT_IN_RANGE) {
      creep.moveTo(sources[0], { visualizePathStyle: { stroke: "#ffaa00" } });
    }
  }
};
