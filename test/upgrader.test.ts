import { describe, expect, it, vi } from "vitest";

import { run } from "../src/role/upgrader";
import type { RoomState } from "../src/room/roomState";

interface CreepOptions {
  capacity?: number;
  withdraw?: () => number;
  upgrade?: () => number;
}

/**
 * 只桩掉 role 路径实际用到的字段，不 mock 整个 Creep/RoomState。
 * 默认 2 CARRY（100）容量，取能成功时按单次 50 能量增加携带量。
 */
function makeCreep(energy: number, options: CreepOptions = {}) {
  const capacity = options.capacity ?? 100;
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
    pos: { getRangeTo: () => 10 },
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

describe("upgrader run", () => {
  it("keeps filling instead of upgrading when a partial creep can withdraw again", () => {
    const { creep } = makeCreep(50);
    run(creep as unknown as Creep, makeState(creep.room));

    expect(creep.withdraw).toHaveBeenCalledWith(expect.anything(), RESOURCE_ENERGY, 50);
    expect(creep.upgradeController).not.toHaveBeenCalled();
    expect(creep.memory.filling).toBe(true);
  });

  it("upgrades once the store is full and never withdraws", () => {
    const { creep, controller } = makeCreep(100);
    creep.memory.filling = true;
    run(creep as unknown as Creep, makeState(creep.room));

    expect(creep.upgradeController).toHaveBeenCalledWith(controller);
    expect(creep.withdraw).not.toHaveBeenCalled();
    expect(creep.memory.filling).toBe(false);
  });

  it("keeps upgrading an already-departed partial creep without returning for a top-up", () => {
    const { creep, controller } = makeCreep(50);
    creep.memory.filling = false;
    run(creep as unknown as Creep, makeState(creep.room));

    expect(creep.upgradeController).toHaveBeenCalledWith(controller);
    expect(creep.withdraw).not.toHaveBeenCalled();
  });

  it("waits for a refill instead of departing with a partial load", () => {
    const { creep } = makeCreep(50);
    const state = makeState({ ...creep.room, energyAvailable: 350 }, { spawnReserve: 350 });

    for (let tick = 0; tick < 5; tick += 1) {
      run(creep as unknown as Creep, state);
      expect(creep.upgradeController).not.toHaveBeenCalled();
    }

    expect(creep.withdraw).not.toHaveBeenCalled();
    expect(creep.say).toHaveBeenCalledWith("⏳");
    expect(creep.memory.filling).toBe(true);
  });

  it("does not withdraw energy reserved for spawning", () => {
    const { creep } = makeCreep(50);
    const state = makeState({ ...creep.room, energyAvailable: 300 }, { spawnReserve: 300 });

    run(creep as unknown as Creep, state);

    expect(creep.withdraw).not.toHaveBeenCalled();
    expect(creep.upgradeController).not.toHaveBeenCalled();
  });

  it("fills from a container to capacity before departing", () => {
    let containerEnergy = 50;
    const container = { id: "container", structureType: STRUCTURE_CONTAINER, pos: { x: 1, y: 1 }, store: { getUsedCapacity: () => containerEnergy } };
    const { creep, controller } = makeCreep(0);
    const state = makeState(creep.room, { containers: [container] as unknown as StructureContainer[] });

    // 第一次只拿到 50：继续装填，不去 controller。
    run(creep as unknown as Creep, state);
    expect(creep.withdraw).toHaveBeenCalledTimes(1);
    expect(creep.upgradeController).not.toHaveBeenCalled();
    expect(creep.memory.filling).toBe(true);

    // 容器暂时被取空：原地等，不带着 50 出发。
    containerEnergy = 0;
    run(creep as unknown as Creep, state);
    expect(creep.withdraw).toHaveBeenCalledTimes(1);
    expect(creep.upgradeController).not.toHaveBeenCalled();

    // 补到 50 后取满 100；本 tick 仍在装填阶段，下一次 tick 才出发升级。
    containerEnergy = 50;
    run(creep as unknown as Creep, state);
    expect(creep.withdraw).toHaveBeenCalledTimes(2);
    expect(creep.upgradeController).not.toHaveBeenCalled();
    expect(creep.memory.filling).toBe(true);

    run(creep as unknown as Creep, state);
    expect(creep.upgradeController).toHaveBeenCalledWith(controller);
    expect(creep.memory.filling).toBe(false);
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
