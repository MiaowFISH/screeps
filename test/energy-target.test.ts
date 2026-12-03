import { describe, expect, it, vi } from "vitest";

import { deliverEnergy, pickEnergyTarget, pickupLooseEnergy, withdrawEnergy } from "../src/role/energy";
import type { RoomState } from "../src/room/roomState";
import { TOWER_ENERGY_PRIORITY_THRESHOLD } from "../src/room/energy";

function target(id: string, structureType: string, freeCapacity: number, usedCapacity = 0) {
  return { id, structureType, store: { getFreeCapacity: () => freeCapacity, getUsedCapacity: () => usedCapacity } };
}

describe("pickEnergyTarget", () => {
  it("prefers spawn/extension over a closer storage", () => {
    const storage = target("storage", STRUCTURE_STORAGE, 1000);
    const extension = target("extension", STRUCTURE_EXTENSION, 50);

    expect(pickEnergyTarget([storage, extension], (candidate) => (candidate === storage ? 1 : 5))).toBe(extension);
  });

  it("fills a low tower before storage, then storage before the rest of the tower", () => {
    const lowTower = target("low-tower", STRUCTURE_TOWER, 900, TOWER_ENERGY_PRIORITY_THRESHOLD - 1);
    const storage = target("storage", STRUCTURE_STORAGE, 1000);
    const highTower = target("high-tower", STRUCTURE_TOWER, 100, TOWER_ENERGY_PRIORITY_THRESHOLD);

    // 低能量 tower 比更近的 storage 优先。
    expect(pickEnergyTarget([storage, lowTower], () => 1)).toBe(lowTower);
    // storage 优先于只需要补余量的 tower。
    expect(pickEnergyTarget([highTower, storage], () => 1)).toBe(storage);
  });

  it("prefers spawn/extension over a low tower", () => {
    const lowTower = target("low-tower", STRUCTURE_TOWER, 900, 100);
    const extension = target("extension", STRUCTURE_EXTENSION, 50, 0);

    expect(pickEnergyTarget([lowTower, extension], (candidate) => (candidate === lowTower ? 1 : 9))).toBe(extension);
  });

  it("falls back to storage when spawn/extension are full", () => {
    const fullExtension = target("extension", STRUCTURE_EXTENSION, 0);
    const storage = target("storage", STRUCTURE_STORAGE, 1000);

    expect(pickEnergyTarget([fullExtension, storage], () => 1)).toBe(storage);
  });

  it("skips a full storage when nothing has capacity", () => {
    expect(pickEnergyTarget([target("storage", STRUCTURE_STORAGE, 0)], () => 1)).toBeUndefined();
  });

  it("skips targets excluded after a same-tick failure", () => {
    const filled = target("filled", STRUCTURE_EXTENSION, 50);
    const next = target("next", STRUCTURE_EXTENSION, 50);

    expect(pickEnergyTarget([filled, next], () => 1, new Set(["filled"]))).toBe(next);
  });
});

describe("deliverEnergy retry", () => {
  it("skips a target that became full and tries the next candidate in the same tick", () => {
    const first = target("a", STRUCTURE_EXTENSION, 50);
    const second = target("b", STRUCTURE_EXTENSION, 50);
    const transfer = vi.fn<(structure: { id: string }) => number>((structure) => (structure.id === "a" ? ERR_FULL : OK));
    const creep = {
      pos: { getRangeTo: () => 1 },
      transfer,
    };
    const state = { structures: [first, second] };

    expect(deliverEnergy(creep as unknown as Creep, state as unknown as RoomState)).toBe(true);
    expect(transfer).toHaveBeenCalledTimes(2);
    expect(transfer.mock.calls[1][0]).toBe(second);
  });
});

describe("withdrawEnergy retry", () => {
  it("clamps the requested amount to what a single extension holds", () => {
    const extension = { id: "extension", structureType: STRUCTURE_EXTENSION, pos: { x: 1, y: 1 }, store: { getUsedCapacity: () => 50 } };
    const withdraw = vi.fn<(target: unknown, resourceType: string, amount?: number) => number>(() => OK);
    const creep = {
      store: { getFreeCapacity: () => 100 },
      pos: { getRangeTo: () => 1 },
      withdraw,
    };
    const state = { room: { energyAvailable: 550 }, structures: [extension], containers: [] };

    expect(withdrawEnergy(creep as unknown as Creep, state as unknown as RoomState)).toBe(true);
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(withdraw).toHaveBeenCalledWith(extension, RESOURCE_ENERGY, 50);
  });

  it("falls through to containers when the extension is drained by a teammate", () => {
    const extension = { id: "extension", structureType: STRUCTURE_EXTENSION, pos: { x: 1, y: 1 }, store: { getUsedCapacity: () => 50 } };
    const container = { id: "container", structureType: STRUCTURE_CONTAINER, pos: { x: 2, y: 2 }, store: { getUsedCapacity: () => 100 } };
    const withdraw = vi.fn<(structure: { id: string }) => number>((structure) => (structure.id === "extension" ? ERR_NOT_ENOUGH_RESOURCES : OK));
    const creep = {
      store: { getFreeCapacity: () => 50 },
      pos: { getRangeTo: () => 1 },
      withdraw,
    };
    const state = { room: { energyAvailable: 1000 }, structures: [extension], containers: [container] };

    expect(withdrawEnergy(creep as unknown as Creep, state as unknown as RoomState)).toBe(true);
    expect(withdraw).toHaveBeenCalledTimes(2);
    expect(withdraw.mock.calls[1][0]).toBe(container);
  });
});

describe("pickupLooseEnergy", () => {
  it("picks up nearby dropped energy when empty", () => {
    const drop = { resourceType: RESOURCE_ENERGY, amount: 80, pos: { x: 3, y: 3 } };
    const creep = { pos: { getRangeTo: () => 2 }, pickup: vi.fn<() => number>(() => OK), withdraw: vi.fn<() => number>(() => OK) };
    const state = { droppedEnergy: [drop], tombstones: [] };

    expect(pickupLooseEnergy(creep as unknown as Creep, state as unknown as RoomState)).toBe(true);
    expect(creep.pickup).toHaveBeenCalledWith(drop);
  });

  it("ignores dropped energy farther than the pickup range", () => {
    const drop = { resourceType: RESOURCE_ENERGY, amount: 80, pos: { x: 3, y: 3 } };
    const creep = { pos: { getRangeTo: () => 6 }, pickup: vi.fn<() => number>(() => OK) };
    const state = { droppedEnergy: [drop], tombstones: [] };

    expect(pickupLooseEnergy(creep as unknown as Creep, state as unknown as RoomState)).toBe(false);
    expect(creep.pickup).not.toHaveBeenCalled();
  });
});
