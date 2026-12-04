import { blueprintRoadKeys } from "../room/blueprints.js";
import { pickBuildTargetId } from "../room/build.js";
import { hasRefillSupply, shouldWaitForEnergy } from "../room/energy.js";
import { repairDamagedStructure } from "../room/maintenance.js";
import { chooseMiningSource, harvestAtSpot } from "../room/mining.js";
import { collectBlockingStructureKeys, collectCountedMemories, findBlockingStructures, type RoomState } from "../room/roomState.js";
import { pickStandSpot } from "../room/standing.js";
import { CreepRole } from "../types.js";
import { collectBlockingConstructionSiteKeys, findBuiltRoadKeys, findStaticBlockerKeys, moveCreepTo } from "../utils/path.js";
import { isWorking, withdrawEnergy } from "./energy.js";

/** 建造/等待站位共用的本 tick 障碍、road 与占用快照。 */
function collectStandingContext(creep: Creep, state: RoomState) {
  const blocked = new Set<string>();
  for (const key of collectBlockingStructureKeys(findBlockingStructures(state.room))) blocked.add(key);
  for (const key of collectBlockingConstructionSiteKeys(state.constructionSites ?? [])) blocked.add(key);
  for (const key of findStaticBlockerKeys(state.room)) blocked.add(key);

  const occupied = new Set<string>();
  for (const other of state.creeps) {
    if (other.id !== creep.id) occupied.add(`${other.pos.x},${other.pos.y}`);
  }
  for (const hostile of state.hostiles ?? []) occupied.add(`${hostile.pos.x},${hostile.pos.y}`);

  return {
    blocked,
    roadKeys: findBuiltRoadKeys(state.room),
    plannedRoadKeys: blueprintRoadKeys(state.room.name),
    occupied,
    claimed: state.claimedStandKeys,
  };
}

/** 建造时先走到工地 8 邻域的非 road 站位，到位后再 build。 */
function buildAtStand(creep: Creep, target: ConstructionSite, state: RoomState): void {
  const context = collectStandingContext(creep, state);
  const spot = pickStandSpot({
    target: target.pos,
    terrain: state.room.getTerrain(),
    ...context,
    creepPos: creep.pos,
    mode: "build",
    constructionSites: state.constructionSites,
  });

  if (!spot) {
    // 工地周围没有可站格时退回引擎 range:1，避免完全不工作。
    if (creep.pos.getRangeTo(target) <= 1) {
      creep.build(target);
    } else {
      moveCreepTo(creep, target, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
    }
    return;
  }

  const key = `${spot.x},${spot.y}`;
  const atSpot = creep.pos.x === spot.x && creep.pos.y === spot.y;
  if (atSpot) {
    state.claimedStandKeys?.add(key);
    if (creep.build(target) == ERR_NOT_IN_RANGE) {
      moveCreepTo(creep, target, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
    }
    return;
  }
  if (context.occupied.has(key) || context.claimed?.has(key)) {
    // 所有候选站位都被占用：射程内直接建，否则靠近工地，下一 tick 再找位，不原地发呆。
    if (creep.pos.getRangeTo(target) <= 1) {
      creep.build(target);
    } else {
      moveCreepTo(creep, target, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
    }
    return;
  }

  state.claimedStandKeys?.add(key);
  moveCreepTo(creep, new RoomPosition(spot.x, spot.y, creep.room.name), { range: 0, visualizePathStyle: { stroke: "#ffffff" } });
}

/** 建造优先；没有工地时先维修受损道路/容器/建筑，没有可修目标再持续升级 controller。 */
function buildRepairOrUpgrade(creep: Creep, state: RoomState): void {
  const targetId = pickBuildTargetId(state.constructionSites, { sources: state.sources, spawns: state.spawns });
  const target = targetId ? state.constructionSites.find((site) => site.id === targetId) : undefined;

  if (target) {
    buildAtStand(creep, target, state);
    return;
  }

  if (repairDamagedStructure(creep, state)) return;

  const controller = creep.room.controller;
  if (!controller) return;
  if (creep.upgradeController(controller) == ERR_NOT_IN_RANGE) {
    moveCreepTo(creep, controller, { range: 1, visualizePathStyle: { stroke: "#ffffff" } });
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
    creep.say("🔄 harvest");
  }
  if (!creep.memory.building && building) {
    creep.say("🚧 build");
  }
  creep.memory.building = building;

  if (building) {
    delete creep.memory.miningSpot;
    delete creep.memory.energyWaitTicks;
    buildRepairOrUpgrade(creep, state);
    return;
  }

  if (withdrawEnergy(creep, state)) {
    // 取到的能量直接用于建造，不再回 source；没装满就继续取能，避免半载跑远路。
    delete creep.memory.miningSpot;
    delete creep.memory.energyWaitTicks;
    creep.memory.building = creep.store.getFreeCapacity(RESOURCE_ENERGY) === 0;
    return;
  }

  const harvesterCount = collectCountedMemories(state.creeps, state.spawningMemories).filter((memory) => memory.role === CreepRole.HARVESTER).length;
  const energy = creep.store[RESOURCE_ENERGY];
  const freeCapacity = creep.store.getFreeCapacity(RESOURCE_ENERGY);

  // 半载且还有补给：停在原地等容器/投递补满，绝不带着零头去工作或回采集点。
  if (
    energy > 0 &&
    hasRefillSupply({ harvesterCount, energyCapacityAvailable: state.room.energyCapacityAvailable, hasContainer: state.containers.length > 0 })
  ) {
    delete creep.memory.miningSpot;
    creep.say("⏳");
    return;
  }

  // 已经没有补给来源：半载就先把手上的能量用掉，空手回退采矿。
  if (energy > 0) {
    delete creep.memory.miningSpot;
    delete creep.memory.energyWaitTicks;
    creep.memory.building = true;
    buildRepairOrUpgrade(creep, state);
    return;
  }

  const waitTicks = creep.memory.energyWaitTicks ?? 0;
  if (
    shouldWaitForEnergy({
      harvesterCount,
      energyCapacityAvailable: state.room.energyCapacityAvailable,
      waitTicks,
      freeCapacity,
    })
  ) {
    creep.memory.energyWaitTicks = waitTicks + 1;
    const spawn = state.spawns?.[0];
    if (spawn) {
      const context = collectStandingContext(creep, state);
      const spot = pickStandSpot({
        target: spawn.pos,
        terrain: state.room.getTerrain(),
        ...context,
        creepPos: creep.pos,
        mode: "wait",
        constructionSites: state.constructionSites,
      });
      const atSpot = spot !== undefined && creep.pos.x === spot.x && creep.pos.y === spot.y;
      if (spot) {
        const key = `${spot.x},${spot.y}`;
        if (atSpot) {
          state.claimedStandKeys?.add(key);
        } else if (!context.occupied.has(key) && !context.claimed?.has(key)) {
          state.claimedStandKeys?.add(key);
          moveCreepTo(creep, new RoomPosition(spot.x, spot.y, creep.room.name), { range: 0, visualizePathStyle: { stroke: "#ffffff" } });
        }
      }
    }
    creep.say("⏳");
    return;
  }
  // 超时、没有 harvester 或没有 extension：不再等待，回退到采矿。
  delete creep.memory.energyWaitTicks;

  const source = chooseMiningSource(creep, state);
  if (!source) return;
  if (source.energy === 0) {
    delete creep.memory.miningSpot;
    return;
  }
  harvestAtSpot(creep, source, state);
};
