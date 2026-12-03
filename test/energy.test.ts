import { describe, expect, it } from "vitest";

import {
  MIN_WITHDRAW_ENERGY,
  SPAWN_ENERGY_RESERVE,
  canWithdrawEnergy,
  filterEnergyPickups,
  getWithdrawAllowance,
  getWithdrawAmount,
  ENERGY_WAIT_TICKS,
  shouldWaitForEnergy,
} from "../src/room/energy";

function structure(structureType: StructureConstant, energy: number, spawning: unknown = null) {
  return { structureType, store: { getUsedCapacity: () => energy }, spawning };
}

describe("shouldWaitForEnergy", () => {
  const base = { harvesterCount: 1, energyCapacityAvailable: 350, waitTicks: 0, freeCapacity: 50 };

  it("waits when a harvester can deliver and extensions exist", () => {
    expect(shouldWaitForEnergy(base)).toBe(true);
  });

  it("does not wait without a harvester or without extensions", () => {
    expect(shouldWaitForEnergy({ ...base, harvesterCount: 0 })).toBe(false);
    expect(shouldWaitForEnergy({ ...base, energyCapacityAvailable: SPAWN_ENERGY_RESERVE })).toBe(false);
  });

  it("stops waiting at the timeout or when there is no free capacity", () => {
    expect(shouldWaitForEnergy({ ...base, waitTicks: ENERGY_WAIT_TICKS })).toBe(false);
    expect(shouldWaitForEnergy({ ...base, waitTicks: ENERGY_WAIT_TICKS - 1 })).toBe(true);
    expect(shouldWaitForEnergy({ ...base, freeCapacity: 0 })).toBe(false);
  });
});

describe("canWithdrawEnergy", () => {
  it("requires an extension to cover the planned withdraw", () => {
    expect(canWithdrawEnergy(structure(STRUCTURE_EXTENSION, 10), 50)).toBe(false);
    expect(canWithdrawEnergy(structure(STRUCTURE_EXTENSION, 50), 50)).toBe(true);
    expect(canWithdrawEnergy(structure(STRUCTURE_EXTENSION, 20), 20)).toBe(true);
    // RCL2 extension 容量 50，2C creep 的空位可能是 100；按单次最小支取量 50 接受。
    expect(canWithdrawEnergy(structure(STRUCTURE_EXTENSION, 50), 100)).toBe(true);
  });

  it("rejects empty extensions and structures without a store", () => {
    expect(canWithdrawEnergy(structure(STRUCTURE_EXTENSION, 0), 50)).toBe(false);
    expect(canWithdrawEnergy({ structureType: STRUCTURE_EXTENSION }, 50)).toBe(false);
  });

  it("never takes energy from a tower", () => {
    expect(canWithdrawEnergy(structure(STRUCTURE_TOWER, 500), 50)).toBe(false);
    expect(canWithdrawEnergy(structure(STRUCTURE_TOWER, 500), 50, { allowSpawn: true })).toBe(false);
  });

  it("allows storage and containers as energy sources", () => {
    expect(canWithdrawEnergy(structure(STRUCTURE_STORAGE, 1000), 50)).toBe(true);
    expect(canWithdrawEnergy(structure(STRUCTURE_CONTAINER, 50), 50)).toBe(true);
    expect(canWithdrawEnergy(structure(STRUCTURE_CONTAINER, 10), 50)).toBe(false);
    // 空位不足 50 时按实际空位要求，取到零头也比跑空趟强。
    expect(canWithdrawEnergy(structure(STRUCTURE_STORAGE, 10), 10)).toBe(true);
  });

  it("excludes spawn by default", () => {
    expect(canWithdrawEnergy(structure(STRUCTURE_SPAWN, 300), 50)).toBe(false);
  });

  it("only uses an idle spawn that keeps the reserve", () => {
    expect(canWithdrawEnergy(structure(STRUCTURE_SPAWN, 500), 100, { allowSpawn: true })).toBe(true);
    expect(canWithdrawEnergy(structure(STRUCTURE_SPAWN, SPAWN_ENERGY_RESERVE), 50, { allowSpawn: true })).toBe(false);
    expect(canWithdrawEnergy(structure(STRUCTURE_SPAWN, 500, { name: "Harvester1" }), 100, { allowSpawn: true })).toBe(false);
  });
});

describe("filterEnergyPickups", () => {
  it("keeps only extensions that can cover the planned withdraw, in input order", () => {
    const extensionA = structure(STRUCTURE_EXTENSION, 50);
    const tower = structure(STRUCTURE_TOWER, 900);
    const emptyExtension = structure(STRUCTURE_EXTENSION, 0);
    const extensionB = structure(STRUCTURE_EXTENSION, 25);
    const smallExtension = structure(STRUCTURE_EXTENSION, 10);

    expect(filterEnergyPickups([extensionA, tower, emptyExtension, extensionB, smallExtension], 20)).toEqual([extensionA, extensionB]);
  });

  it("includes storage and containers as valid sources", () => {
    const storage = structure(STRUCTURE_STORAGE, 1000);
    const container = structure(STRUCTURE_CONTAINER, 60);

    expect(filterEnergyPickups([storage, container], 50)).toEqual([storage, container]);
  });
});

describe("getWithdrawAllowance", () => {
  it("keeps 300 energy for spawning", () => {
    expect(getWithdrawAllowance(300)).toBe(0);
    expect(getWithdrawAllowance(299)).toBe(0);
  });

  it("allows only the energy above the reserve", () => {
    expect(getWithdrawAllowance(350)).toBe(50);
    expect(getWithdrawAllowance(550)).toBe(250);
  });

  it("honors a temporary larger reserve while saving for a body", () => {
    expect(getWithdrawAllowance(799, 800)).toBe(0);
    expect(getWithdrawAllowance(850, 800)).toBe(50);
  });
});

describe("getWithdrawAmount", () => {
  it("takes nothing at or below the reserve", () => {
    expect(getWithdrawAmount(100, 300)).toBe(0);
  });

  it("skips a trip below the minimum withdraw", () => {
    expect(getWithdrawAmount(100, SPAWN_ENERGY_RESERVE + MIN_WITHDRAW_ENERGY - 1)).toBe(0);
    expect(getWithdrawAmount(100, SPAWN_ENERGY_RESERVE + MIN_WITHDRAW_ENERGY)).toBe(MIN_WITHDRAW_ENERGY);
  });

  it("caps the amount at the room allowance", () => {
    expect(getWithdrawAmount(300, 550)).toBe(250);
  });

  it("takes the full free capacity when it is below the minimum", () => {
    expect(getWithdrawAmount(20, SPAWN_ENERGY_RESERVE + MIN_WITHDRAW_ENERGY)).toBe(20);
  });
});
