import { describe, expect, it, vi } from "vitest";

import { isWorking } from "../src/role/energy";
import { pickHarvesterSource, run } from "../src/role/harvester";
import type { RoomState } from "../src/room/roomState";

describe("isWorking", () => {
  it("does not start working with partial energy", () => {
    expect(isWorking(false, 0, 50)).toBe(false);
    expect(isWorking(false, 2, 48)).toBe(false);
  });

  it("starts working when the store is full", () => {
    expect(isWorking(false, 50, 0)).toBe(true);
  });

  it("keeps working while any energy remains", () => {
    expect(isWorking(true, 2, 48)).toBe(true);
  });

  it("stops working at exactly zero", () => {
    expect(isWorking(true, 0, 50)).toBe(false);
  });
});

describe("pickHarvesterSource", () => {
  const choices = [
    { id: "near", work: 4, energy: 3000, range: 1, openSpots: 2 },
    { id: "far", work: 1, energy: 3000, range: 8, openSpots: 2 },
  ];

  it("balances by assigned WORK parts instead of distance", () => {
    expect(pickHarvesterSource(choices)).toBe("far");
  });

  it("breaks a WORK tie by distance", () => {
    const tie = [
      { id: "near", work: 2, energy: 3000, range: 1, openSpots: 2 },
      { id: "far", work: 2, energy: 3000, range: 8, openSpots: 2 },
    ];

    expect(pickHarvesterSource(tie)).toBe("near");
  });

  it("skips depleted sources when requiring energy", () => {
    expect(pickHarvesterSource([{ id: "empty", work: 0, energy: 0, range: 1, openSpots: 2 }, ...choices], { requireEnergy: true })).toBe("far");
  });

  it("skips sources without a free mining spot when required", () => {
    expect(pickHarvesterSource([{ id: "full", work: 0, energy: 3000, range: 1, openSpots: 0 }, ...choices], { requireOpenSpot: true })).toBe("far");
  });

  it("returns undefined when no source satisfies the requirements", () => {
    expect(pickHarvesterSource([{ id: "empty", work: 0, energy: 0, range: 1, openSpots: 0 }], { requireEnergy: true, requireOpenSpot: true })).toBeUndefined();
  });
});

function makeCreep() {
  const controller = { ticksToDowngrade: 100_000 };
  const creep = {
    memory: { working: true } as CreepMemory,
    store: { [RESOURCE_ENERGY]: 50, getFreeCapacity: () => 0 },
    pos: { getRangeTo: () => 1 },
    build: vi.fn<() => number>(() => OK),
    upgradeController: vi.fn<() => number>(() => OK),
    say: () => {},
    room: { controller },
  };
  return { creep, controller };
}

describe("harvester fallback", () => {
  it("builds before upgrading when a construction site exists", () => {
    const { creep } = makeCreep();
    const site = { id: "site", structureType: STRUCTURE_ROAD, pos: { x: 5, y: 5 }, progress: 0, progressTotal: 100 };
    const state = { room: creep.room, structures: [], constructionSites: [site], sources: [], spawns: [] } as unknown as RoomState;

    run(creep as unknown as Creep, state);

    expect(creep.build).toHaveBeenCalledWith(site);
    expect(creep.upgradeController).not.toHaveBeenCalled();
  });

  it("upgrades the controller when there is nothing to deliver to or build", () => {
    const { creep, controller } = makeCreep();
    const state = { room: creep.room, structures: [], constructionSites: [], sources: [], spawns: [] } as unknown as RoomState;

    run(creep as unknown as Creep, state);

    expect(creep.upgradeController).toHaveBeenCalledWith(controller);
  });
});
