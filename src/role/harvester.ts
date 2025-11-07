/**
 * Find the best available source for a harvester
 * Considers distance and available harvesting positions
 * @param creep
 * @returns The best source to harvest from
 */
function findBestSource(creep: Creep): Source | null {
  const sources = creep.room.find(FIND_SOURCES);
  if (sources.length === 0) return null;

  // Count harvesters assigned to each source
  const sourceHarvesterCount: { [sourceId: string]: number } = {};
  for (const source of sources) {
    sourceHarvesterCount[source.id] = 0;
  }

  // Count existing harvesters per source
  for (const name in Game.creeps) {
    const otherCreep = Game.creeps[name];
    if (otherCreep.memory.role === "harvester" && otherCreep.memory.sourceId) {
      sourceHarvesterCount[otherCreep.memory.sourceId] = (sourceHarvesterCount[otherCreep.memory.sourceId] || 0) + 1;
    }
  }

  // Find source with fewest harvesters, preferring closer ones
  let bestSource: Source | null = null;
  let minHarvesters = Infinity;

  for (const source of sources) {
    const harvesterCount = sourceHarvesterCount[source.id] || 0;
    // Prefer sources with fewer harvesters
    if (harvesterCount < minHarvesters) {
      minHarvesters = harvesterCount;
      bestSource = source;
    } else if (harvesterCount === minHarvesters && bestSource) {
      // If tied, choose closer source
      const currentDistance = creep.pos.getRangeTo(source);
      const bestDistance = creep.pos.getRangeTo(bestSource);
      if (currentDistance < bestDistance) {
        bestSource = source;
      }
    }
  }

  return bestSource;
}

/**
 * Harvester role - Collects energy from sources and delivers to spawn/extensions/towers
 * When energy storage is full, performs backup tasks (building or upgrading)
 * Dynamically assigns harvesters to different sources to avoid congestion
 * @param creep
 */
export const run = (creep: Creep) => {
  // Switch between harvesting and working based on cargo
  if (creep.store.getFreeCapacity() > 0) {
    // Reset working flag when empty
    creep.memory.working = false;

    // Assign or retrieve assigned source
    let source: Source | null = null;

    if (creep.memory.sourceId) {
      source = Game.getObjectById(creep.memory.sourceId as Id<Source>);
      // If assigned source no longer exists, clear assignment
      if (!source) {
        creep.memory.sourceId = undefined;
      }
    }

    // If no source assigned, find the best one
    if (!source) {
      source = findBestSource(creep);
      if (source) {
        creep.memory.sourceId = source.id;
      }
    }

    // Harvest from assigned source
    if (source) {
      const result = creep.harvest(source);
      if (result === ERR_NOT_IN_RANGE) {
        creep.moveTo(source, { visualizePathStyle: { stroke: "#ffaa00" } });
      } else if (result === ERR_NOT_ENOUGH_RESOURCES) {
        // Source is empty, wait or find another
        creep.say("⏳ wait");
      }
    }
  } else {
    // Creep is full of energy
    // Priority 1: Transfer to spawn/extensions/towers
    const energyTargets = creep.room.find(FIND_STRUCTURES, {
      filter: structure => {
        return (
          (structure.structureType == STRUCTURE_EXTENSION ||
            structure.structureType == STRUCTURE_SPAWN ||
            structure.structureType == STRUCTURE_TOWER) &&
          structure.store.getFreeCapacity(RESOURCE_ENERGY) > 0
        );
      }
    });

    if (energyTargets.length > 0) {
      // Primary task: deliver energy
      creep.memory.working = false;
      const closestTarget = creep.pos.findClosestByPath(energyTargets);
      if (closestTarget) {
        if (creep.transfer(closestTarget, RESOURCE_ENERGY) == ERR_NOT_IN_RANGE) {
          creep.moveTo(closestTarget, { visualizePathStyle: { stroke: "#ffffff" } });
        }
      }
    } else {
      // All energy storage is full - perform backup tasks
      creep.memory.working = true;

      // Priority 2: Build construction sites (helps speed up extension construction)
      const constructionSites = creep.room.find(FIND_CONSTRUCTION_SITES);
      if (constructionSites.length > 0) {
        const closestSite = creep.pos.findClosestByPath(constructionSites);
        if (closestSite) {
          creep.say("🚧 build");
          if (creep.build(closestSite) == ERR_NOT_IN_RANGE) {
            creep.moveTo(closestSite, { visualizePathStyle: { stroke: "#00ff00" } });
          }
          return;
        }
      }

      // Priority 3: Upgrade controller (if no construction sites)
      const controller = creep.room.controller;
      if (controller) {
        creep.say("⚡ upgrade");
        if (creep.upgradeController(controller) == ERR_NOT_IN_RANGE) {
          creep.moveTo(controller, { visualizePathStyle: { stroke: "#00ff00" } });
        }
      }
    }
  }
};
