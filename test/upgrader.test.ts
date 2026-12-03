import { describe, expect, it, vi } from "vitest";

import { run } from "../src/role/upgrader";
import type { RoomState } from "../src/room/roomState";

/**
 * 只桩掉 role 路径实际用到的字段，不 mock 整个 Creep/RoomState。
 */
function makeCreep(energy: number, options: { withdraw?: () => number } = {}) {
  let carried = energy;
  const store = {
    get [RESOURCE_ENERGY]() {
      return carried;
    },
    getFreeCapacity: () => 50 - carried,
  };
  const controller = { ticksToDowngrade: 100_000 };
  const creep = {
    memory: {} as CreepMemory,
    store,
    pos: { getRangeTo: () => 1 },
    withdraw: vi.fn<() => number>(() => {
      const result = options.withdraw ? options.withdraw() : OK;
      if (result === OK) carried = 50;
      return result;
    }),
    upgradeController: vi.fn<() => number>(() => OK),
    say: () => {},
    room: { energyAvailable: 550, controller },
  };
  return { creep, controller };
}

function makeState(room: unknown, extra: Partial<RoomState> = {}): RoomState {
  const extension = { structureType: STRUCTURE_EXTENSION, store: { getUsedCapacity: () => 50 } };
  return { room, structures: [extension], containers: [], ...extra } as unknown as RoomState;
}

describe("upgrader run", () => {
  it("keeps upgrading whenever it carries energy, even far from downgrade", () => {
    const { creep, controller } = makeCreep(50);
    run(creep as unknown as Creep, makeState(creep.room));

    expect(creep.upgradeController).toHaveBeenCalledWith(controller);
    expect(creep.withdraw).not.toHaveBeenCalled();
  });

  it("withdraws surplus energy and upgrades in the same tick", () => {
    const { creep } = makeCreep(0);
    run(creep as unknown as Creep, makeState(creep.room));

    expect(creep.withdraw).toHaveBeenCalledWith(expect.anything(), RESOURCE_ENERGY, 50);
    expect(creep.upgradeController).toHaveBeenCalledTimes(1);
  });

  it("does not withdraw energy below the spawn reserve and idles", () => {
    const { creep } = makeCreep(0);
    const state = makeState({ ...creep.room, energyAvailable: 350 }, { spawnReserve: 350 });

    run(creep as unknown as Creep, state);

    expect(creep.withdraw).not.toHaveBeenCalled();
    expect(creep.upgradeController).not.toHaveBeenCalled();
  });
});
