import { describe, expect, it, vi } from "vitest";

import { run } from "../src/role/builder";
import type { RoomState } from "../src/room/roomState";
import { CreepRole } from "../src/types";

/**
 * 只桩掉 withdrawEnergy 路径实际用到的字段，不 mock 整个 Creep/RoomState。
 * 每次 withdraw 成功按 extension 的 50 能量增加携带量，用于区分半载与满仓。
 */
function makeBuilder(energy: number, capacity: number) {
  let carried = energy;
  const extension = { id: "ext1", structureType: STRUCTURE_EXTENSION, store: { getUsedCapacity: () => 50 } };
  const creep = {
    memory: {} as CreepMemory,
    store: {
      get [RESOURCE_ENERGY]() {
        return carried;
      },
      getFreeCapacity: () => capacity - carried,
    },
    pos: { findClosestByRange: (targets: unknown[]) => targets[0], getRangeTo: () => 1 },
    withdraw: vi.fn<() => number>(() => {
      carried = Math.min(capacity, carried + 50);
      return OK;
    }),
    build: vi.fn<() => number>(() => OK),
    upgradeController: vi.fn<() => number>(() => OK),
    repair: vi.fn<() => number>(() => OK),
    say: vi.fn<() => void>(),
    room: { energyAvailable: 550, controller: null },
  };
  const state = { room: creep.room, structures: [extension], containers: [] } as unknown as RoomState;
  return { creep, state };
}

describe("builder run", () => {
  it("enters building after withdrawing a full load from an extension", () => {
    const { creep, state } = makeBuilder(0, 50);
    run(creep as unknown as Creep, state);
    expect(creep.memory.building).toBe(true);
  });

  it("keeps filling instead of departing when a 2-CARRY builder withdraws only half a load", () => {
    const { creep, state } = makeBuilder(0, 100);

    run(creep as unknown as Creep, state);

    expect(creep.withdraw).toHaveBeenCalledTimes(1);
    expect(creep.memory.building).toBe(false);
    expect(creep.build).not.toHaveBeenCalled();
    expect(creep.upgradeController).not.toHaveBeenCalled();

    run(creep as unknown as Creep, state);

    expect(creep.withdraw).toHaveBeenCalledTimes(2);
    expect(creep.memory.building).toBe(true);
  });

  it("waits with a partial load while harvesters can still deliver", () => {
    const source = { id: "source1", energy: 3000, pos: { x: 35, y: 32 } };
    const creep = {
      memory: {} as CreepMemory,
      store: { [RESOURCE_ENERGY]: 50, getFreeCapacity: () => 50 },
      pos: { getRangeTo: () => 1 },
      repair: vi.fn<() => number>(() => OK),
      upgradeController: vi.fn<() => number>(() => OK),
      harvest: vi.fn<() => number>(() => OK),
      moveTo: vi.fn<() => number>(() => OK),
      say: vi.fn<() => void>(),
      room: { controller: null, energyAvailable: 300, energyCapacityAvailable: 350 },
    };
    const state = {
      room: creep.room,
      structures: [],
      containers: [],
      constructionSites: [],
      sources: [source],
      spawns: [],
      damagedStructures: [],
      creeps: [{ spawning: false, memory: { role: CreepRole.HARVESTER } }],
      spawningMemories: [],
    } as unknown as RoomState;

    run(creep as unknown as Creep, state);

    expect(creep.memory.building).not.toBe(true);
    expect(creep.repair).not.toHaveBeenCalled();
    expect(creep.harvest).not.toHaveBeenCalled();
    expect(creep.say).toHaveBeenCalledWith("⏳");
  });

  it("uses the partial load only when no harvester can deliver", () => {
    const road = { structureType: STRUCTURE_ROAD, hits: 3000, hitsMax: 5000 };
    const creep = {
      memory: {} as CreepMemory,
      store: { [RESOURCE_ENERGY]: 50, getFreeCapacity: () => 50 },
      pos: { getRangeTo: () => 1 },
      repair: vi.fn<() => number>(() => OK),
      upgradeController: vi.fn<() => number>(() => OK),
      harvest: vi.fn<() => number>(() => OK),
      moveTo: vi.fn<() => number>(() => OK),
      say: vi.fn<() => void>(),
      room: { controller: null, energyAvailable: 300, energyCapacityAvailable: 350 },
    };
    const state = {
      room: creep.room,
      structures: [],
      containers: [],
      constructionSites: [],
      sources: [],
      spawns: [],
      damagedStructures: [road],
      creeps: [],
      spawningMemories: [],
    } as unknown as RoomState;

    run(creep as unknown as Creep, state);

    expect(creep.memory.building).toBe(true);
    expect(creep.repair).toHaveBeenCalledWith(road);
    expect(creep.harvest).not.toHaveBeenCalled();
  });

  it("waits near extensions until a harvester delivers, then clears the counter", () => {
    let extensionEnergy = 0;
    let carried = 0;
    const pile = { structureType: STRUCTURE_EXTENSION, store: { getUsedCapacity: () => extensionEnergy } };
    const creep = {
      memory: {} as CreepMemory,
      store: {
        get [RESOURCE_ENERGY]() {
          return carried;
        },
        getFreeCapacity: () => 50 - carried,
      },
      pos: { findClosestByRange: (targets: unknown[]) => targets[0], getRangeTo: () => 1 },
      withdraw: () => {
        carried = 50;
        return OK;
      },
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
