import { pickBuildTargetId } from "../room/build.js";
import { controllerNeedsTopUp } from "../room/controller.js";
import { harvestAtSpot, miningSpots } from "../room/mining.js";
import { collectBlockingStructureKeys, collectCountedMemories, findBlockingStructures, type RoomState } from "../room/roomState.js";
import { countSourceWork } from "../room/spawn.js";

import { collectBlockingConstructionSiteKeys, findStaticBlockerKeys, moveCreepTo } from "../utils/path.js";
import { deliverEnergy, isWorking, pickupLooseEnergy } from "./energy.js";

/** 纯函数用的 source 快照：负载按 WORK 部件算，不按人头。 */
export interface HarvesterSourceChoice {
  id: string;
  /** 已分配的 harvester WORK 部件数。 */
  work: number;
  energy: number;
  range: number;
  openSpots: number;
}

export interface HarvesterSourceOptions {
  /** 只考虑还有能量的 source（绑定 source 枯竭时的临时回退）。 */
  requireEnergy?: boolean;
  /** 只考虑还有空闲采矿位的 source。 */
  requireOpenSpot?: boolean;
}

/** 纯函数：source 负载（WORK）最低者优先，负载相同取更近；可要求有能量/有空位。 */
export function pickHarvesterSource(choices: readonly HarvesterSourceChoice[], options: HarvesterSourceOptions = {}): string | undefined {
  let best: HarvesterSourceChoice | undefined;

  for (const choice of choices) {
    if (options.requireEnergy && choice.energy <= 0) continue;
    if (options.requireOpenSpot && choice.openSpots <= 0) continue;
    if (!best || choice.work < best.work || (choice.work === best.work && choice.range < best.range)) best = choice;
  }

  return best?.id;
}

/** source 8 邻域内仍未被其他 creep / hostile 占用的采矿位数。 */
function countOpenSpots(creep: Creep, source: Source, state: RoomState): number {
  const blocked = new Set<string>();
  for (const key of collectBlockingStructureKeys(findBlockingStructures(state.room))) blocked.add(key);
  for (const key of collectBlockingConstructionSiteKeys(state.constructionSites)) blocked.add(key);
  for (const key of findStaticBlockerKeys(state.room)) blocked.add(key);

  let open = miningSpots(source, state.room.getTerrain(), blocked).length;
  for (const other of state.creeps) {
    if (other.name === creep.name) continue;
    if (Math.max(Math.abs(other.pos.x - source.pos.x), Math.abs(other.pos.y - source.pos.y)) === 1) open -= 1;
  }
  for (const hostile of state.hostiles) {
    if (Math.max(Math.abs(hostile.pos.x - source.pos.x), Math.abs(hostile.pos.y - source.pos.y)) === 1) open -= 1;
  }
  return open;
}

/**
 * Find the best available source for a harvester.
 * Considers assigned WORK parts and distance; optionally requires energy and a free mining spot.
 */
function findBestSource(creep: Creep, state: RoomState, options: HarvesterSourceOptions & { excludeId?: string } = {}): Source | null {
  const sources = state.sources;
  if (sources.length === 0) return null;

  const workBySource = countSourceWork(collectCountedMemories(state.creeps, state.spawningMemories));
  const choices: HarvesterSourceChoice[] = [];
  for (const source of sources) {
    if (source.id === options.excludeId) continue;
    choices.push({
      id: source.id,
      work: workBySource.get(source.id) ?? 0,
      energy: source.energy,
      range: creep.pos.getRangeTo(source),
      openSpots: options.requireOpenSpot ? countOpenSpots(creep, source, state) : 1,
    });
  }

  const id = pickHarvesterSource(choices, options);
  return id ? (sources.find((source) => source.id === id) ?? null) : null;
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
    // 空手时顺路拾取附近的掉落能量/墓碑能量，避免浪费。
    if (creep.store[RESOURCE_ENERGY] === 0 && pickupLooseEnergy(creep, state)) {
      delete creep.memory.miningSpot;
      return;
    }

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
        // 绑定 source 枯竭时临时换到有能量且有空位的 source，避免原地空转。
        const fallback = findBestSource(creep, state, { excludeId: source.id, requireEnergy: true, requireOpenSpot: true });
        if (fallback) {
          creep.say("↪️");
          harvestAtSpot(creep, fallback, state);
          return;
        }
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
        const targetId = pickBuildTargetId(constructionSites, { sources: state.sources, spawns: state.spawns });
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
