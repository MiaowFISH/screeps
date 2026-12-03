import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { UPGRADER_FILL_TIMEOUT, run } from "../src/role/upgrader";
import type { RoomState } from "../src/room/roomState";

interface CreepOptions {
  capacity?: number;
  /** 到 controller 的距离；默认远到不算「已在 controller 旁」。 */
  controllerRange?: number;
  withdraw?: () => number;
  upgrade?: () => number;
}

/**
 * 只桩掉 role 路径实际用到的字段，不 mock 整个 Creep/RoomState。
 * 默认 2 CARRY（100）容量，取能成功时按 extension 的 50 能量增加携带量。
 */
function makeCreep(energy: number, options: CreepOptions = {}) {
  const capacity = options.capacity ?? 100;
  const controllerRange = options.controllerRange ?? 10;
  let carried = energy;

  const store = {
    get [RESOURCE_ENERGY]() {
      return carried;
    },
    getFreeCapacity: () => capacity - carried,
  };
  const controller = { ticksToDowngrade: 100_000 };
  const creep = {
    memory: {} as CreepMemory,
    store,
    pos: { getRangeTo: (target: unknown) => (target === controller ? controllerRange : 1) },
    withdraw: vi.fn<() => number>(() => {
      const result = options.withdraw ? options.withdraw() : OK;
      if (result === OK) carried = Math.min(capacity, carried + 50);
      return result;
    }),
    upgradeController: vi.fn<() => number>(() => (options.upgrade ? options.upgrade() : OK)),
    say: vi.fn<() => void>(),
    room: { energyAvailable: 550, controller },
  };
  return { creep, controller };
}

function makeState(room: unknown, extra: Partial<RoomState> = {}): RoomState {
  const extension = { id: "ext1", structureType: STRUCTURE_EXTENSION, store: { getUsedCapacity: () => 50 } };
  return { room, structures: [extension], containers: [], ...extra } as unknown as RoomState;
}

let game: { time: number };

beforeEach(() => {
  game = { time: 1000 };
  vi.stubGlobal("Game", game);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("upgrader run", () => {
  it("keeps filling instead of upgrading when a partial creep can withdraw again", () => {
    const { creep } = makeCreep(50);
    run(creep as unknown as Creep, makeState(creep.room));

    expect(creep.withdraw).toHaveBeenCalledWith(expect.anything(), RESOURCE_ENERGY, 50);
    expect(creep.upgradeController).not.toHaveBeenCalled();
    expect(creep.memory.filling).toBe(true);
    expect(creep.memory.fillSince).toBeUndefined();
  });

  it("upgrades once the store is full and never withdraws", () => {
    const { creep, controller } = makeCreep(100);
    creep.memory.filling = true;
    run(creep as unknown as Creep, makeState(creep.room));

    expect(creep.upgradeController).toHaveBeenCalledWith(controller);
    expect(creep.withdraw).not.toHaveBeenCalled();
    expect(creep.memory.filling).toBe(false);
  });

  it("keeps upgrading a partial creep already at the controller without returning for a top-up", () => {
    const { creep, controller } = makeCreep(50, { controllerRange: 2 });
    creep.memory.filling = true;
    run(creep as unknown as Creep, makeState(creep.room));

    expect(creep.upgradeController).toHaveBeenCalledWith(controller);
    expect(creep.withdraw).not.toHaveBeenCalled();
    expect(creep.memory.filling).toBe(false);
  });

  it("waits for surplus while filling, then departs with a partial load after the timeout", () => {
    const { creep, controller } = makeCreep(50);
    const state = makeState({ ...creep.room, energyAvailable: 350 }, { spawnReserve: 350 });

    run(creep as unknown as Creep, state);

    expect(creep.withdraw).not.toHaveBeenCalled();
    expect(creep.upgradeController).not.toHaveBeenCalled();
    expect(creep.say).toHaveBeenCalledWith("⏳");
    expect(creep.memory.fillSince).toBe(game.time);

    game.time = 1000 + UPGRADER_FILL_TIMEOUT - 1;
    run(creep as unknown as Creep, state);
    expect(creep.upgradeController).not.toHaveBeenCalled();
    expect(creep.memory.filling).toBe(true);

    game.time = 1000 + UPGRADER_FILL_TIMEOUT;
    run(creep as unknown as Creep, state);
    expect(creep.upgradeController).toHaveBeenCalledWith(controller);
    expect(creep.memory.filling).toBe(false);
    expect(creep.memory.fillSince).toBeUndefined();
  });

  it("does not withdraw energy reserved for spawning", () => {
    const { creep } = makeCreep(50);
    const state = makeState({ ...creep.room, energyAvailable: 300 }, { spawnReserve: 300 });

    run(creep as unknown as Creep, state);

    expect(creep.withdraw).not.toHaveBeenCalled();
    expect(creep.upgradeController).not.toHaveBeenCalled();
  });

  it("re-enters the filling phase when it runs empty", () => {
    const { creep } = makeCreep(0);
    creep.memory.filling = false;
    run(creep as unknown as Creep, makeState(creep.room));

    expect(creep.withdraw).toHaveBeenCalled();
    expect(creep.upgradeController).not.toHaveBeenCalled();
    expect(creep.memory.filling).toBe(true);
  });
});
