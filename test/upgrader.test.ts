import { describe, expect, it, vi } from "vitest";

import { run } from "../src/role/upgrader";
import type { RoomState } from "../src/room/roomState";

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
    room: { energyAvailable: 550, controller: { ticksToDowngrade: 3000 } },
  };
  return { creep, state: { room: creep.room, structures: [pile], containers: [] } as unknown as RoomState };
}

describe("upgrader run", () => {
  it("enters upgrading after withdrawing from an extension", () => {
    const { creep, state } = setup();
    run(creep as unknown as Creep, state);
    expect(creep.memory.upgrading).toBe(true);
  });

  it("fills storage instead of upgrading when the controller is safe", () => {
    const storage = { structureType: STRUCTURE_STORAGE, store: { getFreeCapacity: () => 1000 } };
    const creep = {
      memory: {} as CreepMemory,
      store: { [RESOURCE_ENERGY]: 50, getFreeCapacity: () => 0 },
      pos: { getRangeTo: () => 1 },
      transfer: vi.fn<() => number>(() => OK),
      say: () => {},
      room: { energyAvailable: 550, controller: { ticksToDowngrade: 10000 } },
    };
    const state = { room: creep.room, structures: [storage], constructionSites: [] } as unknown as RoomState;

    run(creep as unknown as Creep, state);

    expect(creep.transfer).toHaveBeenCalledWith(storage, RESOURCE_ENERGY);
    expect(creep.memory.working).toBe(true);
    expect(creep.memory.upgrading).toBeUndefined();
  });
});
