import { pickBuildTargetId } from "../room/build.js";
import { controllerNeedsTopUp } from "../room/controller.js";
import { harvestAtSpot } from "../room/mining.js";
import { collectCountedMemories, type RoomState } from "../room/roomState.js";
import { CreepRole } from "../types.js";
import { moveCreepTo } from "../utils/path.js";
import { deliverEnergy, isWorking } from "./energy.js";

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
      if (source.energy === 0) {
        delete creep.memory.miningSpot;
        creep.say("⏳ wait");
        return;
      }
      harvestAtSpot(creep, source, state);
    }
  } else {
    // 投递中不占矿位，回到采集态时重新认领。
    delete creep.memory.miningSpot;
    // 投递中：优先回充 spawn/extensions/towers，其次 storage；全部满时建造或升级，直到能量为 0。
    if (!deliverEnergy(creep, state)) {
      // Priority 2: 与 builder 共用同一目标：进度比例最高者，比例相同 extension → road → 其它。
      const constructionSites = state.constructionSites;
      if (constructionSites.length > 0) {
        const targetId = pickBuildTargetId(constructionSites);
        const target = targetId ? constructionSites.find((site) => site.id === targetId) : undefined;
        if (target) {
          creep.say("🚧 build");
          if (creep.build(target) == ERR_NOT_IN_RANGE) {
            moveCreepTo(creep, target, { range: 1, visualizePathStyle: { stroke: "#00ff00" } });
          }
          return;
        }
      }

      // Priority 3: 仅在控制器接近降级时充能，平时待命不消耗能量。
      const controller = creep.room.controller;
      if (controller && controllerNeedsTopUp(controller)) {
        creep.say("⚡ upgrade");
        if (creep.upgradeController(controller) == ERR_NOT_IN_RANGE) {
          moveCreepTo(creep, controller, { range: 1, visualizePathStyle: { stroke: "#00ff00" } });
        }
      }
    }
  }
};
