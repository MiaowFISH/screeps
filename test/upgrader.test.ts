import { describe, expect, it } from "vitest";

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
    pos: { findClosestByRange: (targets: unknown[]) => targets[0] },
    withdraw: () => 0, // OK
    say: () => {},
    room: { energyAvailable: 550, controller: null },
  };
  return { creep, state: { room: creep.room, structures: [pile] } as unknown as RoomState };
}

describe("upgrader run", () => {
  it("enters upgrading after withdrawing from an extension", () => {
    const { creep, state } = setup();
    run(creep as unknown as Creep, state);
    expect(creep.memory.upgrading).toBe(true);
  });
});
