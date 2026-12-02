import { collectCountedMemories, type RoomState } from "../room/roomState.js";
import { CreepRole } from "../types.js";
import { isWorking } from "./energy.js";

/**
 * Find the best available source for a harvester
 * Considers distance and available harvesting positions
 */
function findBestSource(creep: Creep, state: RoomState): Source | null {
  const sources = state.sources;
  if (sources.length === 0) return null;

  // Count harvesters assigned to each source
  const sourceHarvesterCount: { [sourceId: string]: number } = {};
  for (const source of sources) {
    sourceHarvesterCount[source.id] = 0;
  }

  for (const memory of collectCountedMemories(state.creeps, state.spawningMemories)) {
    if (memory.role === CreepRole.HARVESTER && memory.sourceId) {
      sourceHarvesterCount[memory.sourceId] = (sourceHarvesterCount[memory.sourceId] || 0) + 1;
    }
  }

  // Find source with fewest harvesters, preferring closer ones
  let bestSource: Source | null = null;
  let minHarvesters = Infinity;

  for (const source of sources) {
    const harvesterCount = sourceHarvesterCount[source.id] || 0;
    if (harvesterCount < minHarvesters) {
      minHarvesters = harvesterCount;
      bestSource = source;
    } else if (harvesterCount === minHarvesters && bestSource) {
      const currentDistance = creep.pos.getRangeTo(source);
      const bestDistance = creep.pos.getRangeTo(bestSource);
      if (currentDistance < bestDistance) {
        bestSource = source;
      }
    }
  }

  return bestSource;
}

/** 可作为能量投递目标的己方结构：有剩余容量的 spawn / extension / tower。 */
function isEnergyTarget(structure: AnyOwnedStructure): structure is StructureSpawn | StructureExtension | StructureTower {
  return (
    (structure.structureType === STRUCTURE_SPAWN || structure.structureType === STRUCTURE_EXTENSION || structure.structureType === STRUCTURE_TOWER) &&
    structure.store.getFreeCapacity(RESOURCE_ENERGY) > 0
  );
}

/**
 * Harvester role - Collects energy from sources and delivers to spawn/extensions/towers
 * When energy storage is full, performs backup tasks (building or upgrading)
 * @param creep
 * @param state 本房间本 tick 的共享快照
 */
export const run = (creep: Creep, state: RoomState): void => {
  // 满仓才进入投递态，之后一直用到 0 才回采，避免升级/建造一 tick 就跑回去。
  const hauling = isWorking(creep.memory.working === true, creep.store[RESOURCE_ENERGY], creep.store.getFreeCapacity());
  creep.memory.working = hauling;

  if (!hauling) {
    let source: Source | null = null;

    if (creep.memory.sourceId) {
      source = Game.getObjectById(creep.memory.sourceId as Id<Source>);
      // If assigned source no longer exists, clear assignment
      if (!source) {
        creep.memory.sourceId = undefined;
      }
    }

    if (!source) {
      source = findBestSource(creep, state);
      if (source) {
        creep.memory.sourceId = source.id;
      }
    }

    if (source) {
      const result = creep.harvest(source);
      if (result === ERR_NOT_IN_RANGE) {
        creep.moveTo(source, { range: 1, visualizePathStyle: { stroke: "#ffaa00" } });
      } else if (result === ERR_NOT_ENOUGH_RESOURCES) {
        // Source is empty, wait or find another
        creep.say("⏳ wait");
      }
    }
  } else {
    // 投递中：优先回充 spawn/extensions/towers，全部满时建造或升级，直到能量为 0。
    const energyTargets = state.structures.filter(isEnergyTarget);

    if (energyTargets.length > 0) {
      const closestTarget = creep.pos.findClosestByPath(energyTargets);
      if (closestTarget) {
        if (creep.transfer(closestTarget, RESOURCE_ENERGY) == ERR_NOT_IN_RANGE) {
          creep.moveTo(closestTarget, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
        }
      }
    } else {
      // Priority 2: Build construction sites (helps speed up extension construction)
      const constructionSites = state.constructionSites;
      if (constructionSites.length > 0) {
        const closestSite = creep.pos.findClosestByPath(constructionSites);
        if (closestSite) {
          creep.say("🚧 build");
          if (creep.build(closestSite) == ERR_NOT_IN_RANGE) {
            creep.moveTo(closestSite, { range: 1, visualizePathStyle: { stroke: "#00ff00" } });
          }
          return;
        }
      }

      // Priority 3: Upgrade controller (if no construction sites)
      const controller = creep.room.controller;
      if (controller) {
        creep.say("⚡ upgrade");
        if (creep.upgradeController(controller) == ERR_NOT_IN_RANGE) {
          creep.moveTo(controller, { range: 1, visualizePathStyle: { stroke: "#00ff00" } });
        }
      }
    }
  }
};
