import { moveCreepTo } from "../utils/path.js";
import type { RoomState } from "./roomState.js";

/** road/container 低于该血量比例才修：只处理明显受损的目标，避免反复补 1%。 */
export const MAINTENANCE_PRIORITY_THRESHOLD = 0.8;

/** 其它己方结构（spawn/extension/tower/storage 等）的维修阈值。 */
export const MAINTENANCE_STRUCTURE_THRESHOLD = 0.9;

/** 维修目标的最小字段；测试可传普通对象。 */
export interface RepairTargetLike {
  structureType?: string;
  hits: number;
  hitsMax: number;
}

export interface RepairTargetOptions {
  /** 覆盖 road/container 的维修阈值。 */
  priorityThreshold?: number;
  /** 覆盖其它结构的维修阈值。 */
  structureThreshold?: number;
}

/**
 * 纯函数：选择 creep 的维修目标。
 * 先修低于 80% 的 road/container，再修低于 90% 的其它结构；组内 hits 比例最低者优先，同比例取更近。
 * wall/rampart 永远跳过（tower-only），满血结构跳过。
 * range 由调用方注入，便于脱离 RoomPosition 测试。
 */
export function pickRepairTarget<T extends RepairTargetLike>(
  structures: readonly T[],
  range: (target: T) => number,
  options: RepairTargetOptions = {},
): T | undefined {
  const priorityThreshold = options.priorityThreshold ?? MAINTENANCE_PRIORITY_THRESHOLD;
  const structureThreshold = options.structureThreshold ?? MAINTENANCE_STRUCTURE_THRESHOLD;

  let bestPriority: T | undefined;
  let bestPriorityRatio = Infinity;
  let bestPriorityRange = Infinity;
  let bestStructure: T | undefined;
  let bestStructureRatio = Infinity;
  let bestStructureRange = Infinity;

  for (const structure of structures) {
    // wall/rampart 只交给 tower：creep 修防御设施性价比极低。
    if (structure.structureType === STRUCTURE_WALL || structure.structureType === STRUCTURE_RAMPART) continue;
    if (structure.hitsMax <= 0 || structure.hits >= structure.hitsMax) continue;

    const ratio = structure.hits / structure.hitsMax;

    // 道路和容器是 creep 维护的第一优先级。
    if (structure.structureType === STRUCTURE_ROAD || structure.structureType === STRUCTURE_CONTAINER) {
      if (ratio >= priorityThreshold) continue;
      const distance = range(structure);
      if (ratio < bestPriorityRatio || (ratio === bestPriorityRatio && distance < bestPriorityRange)) {
        bestPriority = structure;
        bestPriorityRatio = ratio;
        bestPriorityRange = distance;
      }
      continue;
    }

    if (ratio >= structureThreshold) continue;
    const distance = range(structure);
    if (ratio < bestStructureRatio || (ratio === bestStructureRatio && distance < bestStructureRange)) {
      bestStructure = structure;
      bestStructureRatio = ratio;
      bestStructureRange = distance;
    }
  }

  return bestPriority ?? bestStructure;
}

const damagedStructureCache = new Map<string, { tick: number; structures: AnyStructure[] }>();

/** 没有 tower 的房间 state.damagedStructures 为空：每房每 tick 只扫描一次，供所有 builder 复用。 */
function findDamagedStructures(room: Room): readonly AnyStructure[] {
  const cached = damagedStructureCache.get(room.name);
  if (cached && cached.tick === Game.time) return cached.structures;
  const structures = room.find(FIND_STRUCTURES).filter((structure) => structure.hits < structure.hitsMax);
  damagedStructureCache.set(room.name, { tick: Game.time, structures });
  return structures;
}

/**
 * 让 creep 维修下一个受损结构：射程内直接修，否则走向 range 3。
 * 返回 true 表示本 tick 已处理（维修或移动）；没有可修目标返回 false。
 */
export function repairDamagedStructure(creep: Creep, state: RoomState): boolean {
  const structures = state.damagedStructures.length > 0 ? state.damagedStructures : findDamagedStructures(state.room);
  const target = pickRepairTarget(structures, (structure) => creep.pos.getRangeTo(structure));
  if (!target) return false;

  creep.say("🔧 repair");
  if (creep.repair(target) === ERR_NOT_IN_RANGE) {
    moveCreepTo(creep, target, { range: 3, visualizePathStyle: { stroke: "#ffff00" } });
  }
  return true;
}
