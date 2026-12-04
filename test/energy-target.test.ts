import { describe, expect, it, vi } from "vitest";

import { deliverEnergy, pickEnergyTarget, pickupLooseEnergy, withdrawEnergy } from "../src/role/energy";
import { TOWER_ENERGY_PRIORITY_THRESHOLD } from "../src/room/energy";
import type { RoomState } from "../src/room/roomState";

function target(id: string, structureType: string, freeCapacity: number, usedCapacity = 0) {
  return { id, structureType, pos: { x: 0, y: 0 }, store: { getFreeCapacity: () => freeCapacity, getUsedCapacity: () => usedCapacity } };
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

  it("fills one container at a time, preferring the one with the most energy", () => {
    const empty = target("empty", STRUCTURE_CONTAINER, 2000, 0);
    const partial = target("partial", STRUCTURE_CONTAINER, 1900, 100);

    expect(pickEnergyTarget([empty, partial], () => 1)).toBe(partial);
  });

  it("uses a stable container order when every container is empty", () => {
    const first = target("first", STRUCTURE_CONTAINER, 2000, 0);
    const second = target("second", STRUCTURE_CONTAINER, 2000, 0);

    // creep 离 first 更近，但 containerRank 让所有 creep 统一选 second。
    expect(
      pickEnergyTarget([first, second], (candidate) => (candidate === first ? 1 : 9), undefined, {
        containerRank: (candidate) => (candidate === first ? 2 : 1),
      }),
    ).toBe(second);
  });

  it("prefers spawn/extension over containers, and containers over storage", () => {
    const extension = target("extension", STRUCTURE_EXTENSION, 50);
    const container = target("container", STRUCTURE_CONTAINER, 2000);
    const storage = target("storage", STRUCTURE_STORAGE, 1000);

    expect(pickEnergyTarget([container, extension], (candidate) => (candidate === container ? 1 : 9))).toBe(extension);
    expect(pickEnergyTarget([storage, container], () => 1)).toBe(container);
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
    const state = { structures: [first, second], containers: [] };

    expect(deliverEnergy(creep as unknown as Creep, state as unknown as RoomState)).toBe(true);
    expect(transfer).toHaveBeenCalledTimes(2);
    expect(transfer.mock.calls[1][0]).toBe(second);
  });

  it("delivers to a container when spawn/extensions are full", () => {
    const extension = target("extension", STRUCTURE_EXTENSION, 0);
    const container = target("container", STRUCTURE_CONTAINER, 2000, 0);
    const transfer = vi.fn<(structure: { id: string }) => number>(() => OK);
    const creep = { pos: { getRangeTo: () => 1 }, transfer };
    const state = { structures: [extension], containers: [container] };

    expect(deliverEnergy(creep as unknown as Creep, state as unknown as RoomState)).toBe(true);
    expect(transfer).toHaveBeenCalledWith(container, RESOURCE_ENERGY);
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

  it("uses containers instead of extensions once a container exists", () => {
    const extension = { id: "extension", structureType: STRUCTURE_EXTENSION, pos: { x: 1, y: 1 }, store: { getUsedCapacity: () => 50 } };
    const container = { id: "container", structureType: STRUCTURE_CONTAINER, pos: { x: 2, y: 2 }, store: { getUsedCapacity: () => 100 } };
    const withdraw = vi.fn<(target: unknown, resourceType: string, amount?: number) => number>(() => OK);
    const creep = {
      store: { getFreeCapacity: () => 50 },
      pos: { getRangeTo: () => 1 },
      withdraw,
    };
    const state = { room: { energyAvailable: 1000 }, structures: [extension], containers: [container] };

    expect(withdrawEnergy(creep as unknown as Creep, state as unknown as RoomState)).toBe(true);
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(withdraw).toHaveBeenCalledWith(container, RESOURCE_ENERGY, 50);
  });

  it("takes the remaining extension energy when no container exists", () => {
    const extension = { id: "extension", structureType: STRUCTURE_EXTENSION, pos: { x: 1, y: 1 }, store: { getUsedCapacity: () => 26 } };
    const withdraw = vi.fn<(target: unknown, resourceType: string, amount?: number) => number>(() => OK);
    const creep = {
      store: { getFreeCapacity: () => 50 },
      pos: { getRangeTo: () => 1 },
      withdraw,
    };
    const state = { room: { energyAvailable: 326 }, structures: [extension], containers: [] };

    expect(withdrawEnergy(creep as unknown as Creep, state as unknown as RoomState)).toBe(true);
    expect(withdraw).toHaveBeenCalledTimes(1);
    expect(withdraw).toHaveBeenCalledWith(extension, RESOURCE_ENERGY, 26);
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
