import { describe, expect, it, vi } from "vitest";

import { run } from "../src/role/builder";
import type { RoomState } from "../src/room/roomState";
import { CreepRole } from "../src/types";

/**
 * 只桩掉 withdrawEnergy 路径实际用到的字段，不 mock 整个 Creep/RoomState。
 */
function setup() {
  const pile = { structureType: STRUCTURE_EXTENSION, store: { getUsedCapacity: () => 50 } };
  const creep = {
    memory: {} as CreepMemory,
    store: { [RESOURCE_ENERGY]: 0, getFreeCapacity: () => 50 },
    pos: { findClosestByRange: (targets: unknown[]) => targets[0], getRangeTo: () => 1 },
    withdraw: () => 0, // OK
    say: () => {},
    room: { energyAvailable: 550, controller: null },
  };
  return { creep, state: { room: creep.room, structures: [pile], containers: [] } as unknown as RoomState };
}

describe("builder run", () => {
  it("enters building after withdrawing from an extension", () => {
    const { creep, state } = setup();
    run(creep as unknown as Creep, state);
    expect(creep.memory.building).toBe(true);
  });

  it("waits near extensions until a harvester delivers, then clears the counter", () => {
    let extensionEnergy = 0;
    const pile = { structureType: STRUCTURE_EXTENSION, store: { getUsedCapacity: () => extensionEnergy } };
    const creep = {
      memory: {} as CreepMemory,
      store: { [RESOURCE_ENERGY]: 0, getFreeCapacity: () => 50 },
      pos: { findClosestByRange: (targets: unknown[]) => targets[0], getRangeTo: () => 1 },
      withdraw: () => OK,
      say: vi.fn<() => void>(),
      room: { energyAvailable: 350, energyCapacityAvailable: 350, controller: null },
    };
    const state = {
      room: creep.room,
      structures: [pile],
      containers: [],
      creeps: [{ spawning: false, memory: { role: CreepRole.HARVESTER } }],
      spawningMemories: [],
    } as unknown as RoomState;

    run(creep as unknown as Creep, state);
    expect(creep.memory.energyWaitTicks).toBe(1);
    expect(creep.memory.building).not.toBe(true);
    expect(creep.say).toHaveBeenCalledWith("⏳");

    run(creep as unknown as Creep, state);
    expect(creep.memory.energyWaitTicks).toBe(2);

    extensionEnergy = 50;
    run(creep as unknown as Creep, state);
    expect(creep.memory.energyWaitTicks).toBeUndefined();
    expect(creep.memory.building).toBe(true);
  });

  it("repairs a damaged road instead of upgrading when there are no sites", () => {
    const road = { structureType: STRUCTURE_ROAD, hits: 3000, hitsMax: 5000 };
    const controller = { ticksToDowngrade: 100_000 };
    const creep = {
      memory: { building: true } as CreepMemory,
      store: { [RESOURCE_ENERGY]: 50, getFreeCapacity: () => 0 },
      pos: { getRangeTo: () => 1 },
      repair: vi.fn<() => number>(() => OK),
      upgradeController: vi.fn<() => number>(() => OK),
      say: vi.fn<() => void>(),
      room: { controller },
    };
    const state = {
      room: creep.room,
      constructionSites: [],
      sources: [],
      spawns: [],
      damagedStructures: [road],
    } as unknown as RoomState;

    run(creep as unknown as Creep, state);

    expect(creep.repair).toHaveBeenCalledWith(road);
    expect(creep.upgradeController).not.toHaveBeenCalled();
    expect(creep.say).toHaveBeenCalledWith("🔧 repair");
  });

  it("upgrades continuously when there is no site and nothing a creep can repair", () => {
    const wall = { structureType: STRUCTURE_WALL, hits: 100, hitsMax: 100_000 };
    const controller = { ticksToDowngrade: 100_000 };
    const creep = {
      memory: { building: true } as CreepMemory,
      store: { [RESOURCE_ENERGY]: 50, getFreeCapacity: () => 0 },
      pos: { getRangeTo: () => 1 },
      repair: vi.fn<() => number>(() => OK),
      upgradeController: vi.fn<() => number>(() => OK),
      say: () => {},
      room: { controller },
    };
    const state = {
      room: creep.room,
      constructionSites: [],
      sources: [],
      spawns: [],
      damagedStructures: [wall],
    } as unknown as RoomState;

    run(creep as unknown as Creep, state);

    expect(creep.upgradeController).toHaveBeenCalledWith(controller);
    expect(creep.repair).not.toHaveBeenCalled();
  });
});
