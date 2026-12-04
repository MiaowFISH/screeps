import type { Coord } from "../room/build.js";
import { sameTile, withdrawFromHub, type LogisticsState } from "../room/logistics.js";
import { MINE_JOBS } from "../room/logisticsLayout.js";
import type { RoomState } from "../room/roomState.js";
import { CreepRole } from "../types.js";
import { moveCreepTo } from "../utils/path.js";
import { deliverEnergy } from "./energy.js";

export function moveToTile(creep: Creep, tile: Coord): boolean {
  if (sameTile(creep.pos, tile)) return true;
  moveCreepTo(creep, new RoomPosition(tile.x, tile.y, creep.room.name), { range: 0 });
  return false;
}

function fillProduction(creep: Creep, state: RoomState): boolean {
  return deliverEnergy(creep, state, ({ structureType }) => structureType === STRUCTURE_SPAWN || structureType === STRUCTURE_EXTENSION);
}

export function runControllerCarrier(creep: Creep, state: RoomState, logistics: LogisticsState): void {
  const { hub, controllerBox, controllerSite, layout } = logistics;
  const cargo = creep.store[RESOURCE_ENERGY];
  const emergency =
    state.room.energyAvailable < (state.spawnReserve ?? 300) &&
    !state.creeps.some(({ spawning, memory }) => !spawning && memory.role === CreepRole.HARVESTER && !memory.logisticsJob) &&
    !logistics.workers.has("mine-carrier");

  if (cargo > 0) {
    if (emergency && fillProduction(creep, state)) return;
    if (!controllerBox && !controllerSite) {
      if (hub && moveToTile(creep, layout.longLoad)) creep.transfer(hub, RESOURCE_ENERGY);
      return;
    }
    if (!moveToTile(creep, layout.longUnload)) return;
    if (controllerBox) {
      creep.transfer(controllerBox, RESOURCE_ENERGY);
    } else {
      const builder = logistics.builders.find(({ pos }) => sameTile(pos, layout.assemblyStand));
      if (builder) {
        const amount = Math.min(cargo, builder.store.getFreeCapacity(RESOURCE_ENERGY));
        if (amount > 0) creep.transfer(builder, RESOURCE_ENERGY, amount);
      }
    }
    return;
  }

  if (!hub || !moveToTile(creep, layout.longLoad)) return;
  const requestAt = (state.room.controller?.level ?? 0) >= 3 ? 800 : 700;
  const needsDelivery = controllerBox ? controllerBox.store[RESOURCE_ENERGY] <= requestAt : !!controllerSite;
  if (!needsDelivery && !emergency) return;
  if ((creep.ticksToLive ?? Infinity) < 19 && !emergency) return;
  const capacity = creep.store.getFreeCapacity(RESOURCE_ENERGY);
  const minimum = emergency || (controllerBox && controllerBox.store[RESOURCE_ENERGY] < 350) ? Math.min(100, capacity) : capacity;
  withdrawFromHub(creep, hub, logistics, minimum, emergency ? 0 : undefined);
}

export function runMineCarrier(creep: Creep, state: RoomState, logistics: LogisticsState): void {
  const { hub, layout, mines } = logistics;
  const needsProduction = state.room.energyAvailable < state.room.energyCapacityAvailable;
  if (creep.store[RESOURCE_ENERGY] > 0) {
    delete creep.memory.logisticsMine;
    if (needsProduction && fillProduction(creep, state)) return;
    if (hub && hub.store.getFreeCapacity(RESOURCE_ENERGY) > 0) {
      if (moveToTile(creep, layout.shortUnload)) creep.transfer(hub, RESOURCE_ENERGY);
    } else moveToTile(creep, layout.carrierWait);
    return;
  }

  const capacity = creep.store.getFreeCapacity(RESOURCE_ENERGY);
  let job = creep.memory.logisticsMine;
  if (!job || !mines[job]) {
    let most = 0;
    for (const candidate of MINE_JOBS) {
      const stock = mines[candidate]?.box.store[RESOURCE_ENERGY] ?? 0;
      const imminent = !hub || hub.store[RESOURCE_ENERGY] < 400 || needsProduction;
      const minimum = imminent ? Math.min(50, capacity) : Math.max(1, capacity - 50);
      if (stock >= minimum && stock > most) {
        most = stock;
        job = candidate;
      }
    }
  }
  const mine = job && mines[job];
  if (!job || !mine) {
    delete creep.memory.logisticsMine;
    moveToTile(creep, layout.carrierWait);
    return;
  }
  creep.memory.logisticsMine = job;
  if (moveToTile(creep, layout.mines[job].dock)) {
    const amount = Math.min(capacity, mine.box.store[RESOURCE_ENERGY]);
    if (amount > 0) creep.withdraw(mine.box, RESOURCE_ENERGY, amount);
    else delete creep.memory.logisticsMine;
  }
}
