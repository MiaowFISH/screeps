import { pickBuildTargetId } from "../room/build.js";
import { harvestAtSpot, miningSpots } from "../room/mining.js";
import { collectBlockingStructureKeys, collectCountedMemories, findBlockingStructures, type RoomState } from "../room/roomState.js";
import { countSourceWork } from "../room/spawn.js";
import { collectBlockingConstructionSiteKeys, findStaticBlockerKeys, moveCreepTo } from "../utils/path.js";
import { deliverEnergy, isWorking, pickupLooseEnergy, type EnergyDeliveryTarget } from "./energy.js";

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

/** 投递与 fallback 的完整行程；两者都以回矿点为终点，只比较前半段。 */
export interface DeliveryDetour {
  /** 当前位置 → 投递目标。 */
  toTarget: number;
  /** 投递目标 → 投递后的回矿点。 */
  targetToSource: number;
  /** 当前位置 → fallback（工地或控制器）。 */
  toFallback: number;
  /** fallback → 回矿点。 */
  fallbackToSource: number;
}

/**
 * 纯函数：投递的总行程不高于 fallback 时才值得折返。
 * 满载 harvester 在远处控制器旁时，扩展被同伴抽空不能把它拉回基地；
 * 目标与 fallback 等距时仍选投递，产兵缓冲优先于升级。
 */
export function preferEnergyDelivery(detour: DeliveryDetour): boolean {
  return detour.toTarget + detour.targetToSource <= detour.toFallback + detour.fallbackToSource;
}

/** 投递后的回矿点：优先已绑定 source，未绑定时取最近的 source。 */
function findReturnSource(creep: Creep, state: RoomState): Source | undefined {
  if (creep.memory.sourceId) {
    const bound = state.sources.find((source) => source.id === creep.memory.sourceId);
    if (bound) return bound;
  }
  let nearest: Source | undefined;
  let nearestRange = Infinity;
  for (const source of state.sources) {
    const range = creep.pos.getRangeTo(source);
    if (range < nearestRange) {
      nearest = source;
      nearestRange = range;
    }
  }
  return nearest;
}

/**
 * Harvester role - Collects energy from sources and delivers to spawn/extensions/towers
 * When energy storage is full, builds first and otherwise upgrades the controller
 * @param creep
 * @param state 本房间本 tick 的共享快照
 */
export const run = (creep: Creep, state: RoomState): void => {
  if (creep.memory.building !== undefined) delete creep.memory.building;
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

    // Priority 2: 与 builder 共用同一目标：进度比例最高者，比例相同 extension → road → 其它。
    // 先选出 fallback，投递时用完整行程比较是否值得折返，而不是有空位就掉头。
    const constructionSites = state.logistics?.hub ? state.logistics.builderSites : state.constructionSites;
    const buildTargetId = constructionSites.length > 0 ? pickBuildTargetId(constructionSites, { sources: state.sources, spawns: state.spawns }) : undefined;
    const buildTarget = buildTargetId ? constructionSites.find((site) => site.id === buildTargetId) : undefined;
    const controller = creep.room.controller;
    const fallbackPos = buildTarget?.pos ?? controller?.pos;
    const returnSource = findReturnSource(creep, state);
    const hasFreeProductionStructure = state.structures.some(
      (structure) =>
        (structure.structureType === STRUCTURE_SPAWN || structure.structureType === STRUCTURE_EXTENSION) &&
        structure.store.getFreeCapacity(RESOURCE_ENERGY) > 0,
    );
    const accept =
      fallbackPos && returnSource
        ? (target: EnergyDeliveryTarget) => {
            // spawn/ext 没满时先填产兵结构；容器/存储只接收多余能量。
            if (target.structureType === STRUCTURE_CONTAINER || target.structureType === STRUCTURE_STORAGE) {
              return !hasFreeProductionStructure;
            }
            return preferEnergyDelivery({
              toTarget: creep.pos.getRangeTo(target),
              targetToSource: target.pos.getRangeTo(returnSource.pos),
              toFallback: creep.pos.getRangeTo(fallbackPos),
              fallbackToSource: fallbackPos.getRangeTo(returnSource.pos),
            });
          }
        : undefined;

    // 投递中：spawn/extensions 优先；低 tower 用于防御可插队；container/storage 只在产兵结构全满后接收。
    // 远处 ext 被抽空时，只有投递行程不超过就地 fallback 才折返，避免控制器与基地间长途往返。
    const logistics = state.logistics;
    if (
      !deliverEnergy(creep, state, (target) => {
        if (logistics?.hub) return target.structureType !== STRUCTURE_CONTAINER || target.id === logistics.hub.id;
        return accept?.(target) ?? true;
      })
    ) {
      if (logistics?.hub) {
        if (buildTarget && creep.pos.inRangeTo(buildTarget, 3)) creep.build(buildTarget);
        return;
      }
      if (buildTarget) {
        creep.say("🚧 build");
        if (creep.build(buildTarget) == ERR_NOT_IN_RANGE) {
          moveCreepTo(creep, buildTarget, { range: 1, visualizePathStyle: { stroke: "#00ff00" } });
        }
        return;
      }

      // Priority 3: 没有工地时把剩余能量持续投入控制器，直到能量为 0。
      if (controller) {
        creep.say("⚡ upgrade");
        if (creep.upgradeController(controller) == ERR_NOT_IN_RANGE) {
          moveCreepTo(creep, controller, { range: 1, visualizePathStyle: { stroke: "#00ff00" } });
        }
      }
    }
  }
};
