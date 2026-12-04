import { describe, expect, it, vi } from "vitest";

import { isWorking } from "../src/role/energy";
import { pickHarvesterSource, preferEnergyDelivery, run } from "../src/role/harvester";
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
    const state = { room: creep.room, structures: [], containers: [], constructionSites: [site], sources: [], spawns: [] } as unknown as RoomState;

    run(creep as unknown as Creep, state);

    expect(creep.build).toHaveBeenCalledWith(site);
    expect(creep.upgradeController).not.toHaveBeenCalled();
  });

  it("upgrades the controller when there is nothing to deliver to or build", () => {
    const { creep, controller } = makeCreep();
    const state = { room: creep.room, structures: [], containers: [], constructionSites: [], sources: [], spawns: [] } as unknown as RoomState;

    run(creep as unknown as Creep, state);

    expect(creep.upgradeController).toHaveBeenCalledWith(controller);
  });
});

describe("preferEnergyDelivery", () => {
  it("delivers when the delivery trip is no longer than the fallback trip", () => {
    // 基地旁：投递 8 + 回矿 8，去控制器 22 + 回矿 22。
    expect(preferEnergyDelivery({ toTarget: 8, targetToSource: 8, toFallback: 22, fallbackToSource: 22 })).toBe(true);
  });

  it("keeps the fallback when a far extension frees up next to the controller", () => {
    // 控制器旁：回 ext 22 + 回矿 8 = 30，就地升级后回矿 22。
    expect(preferEnergyDelivery({ toTarget: 22, targetToSource: 8, toFallback: 1, fallbackToSource: 22 })).toBe(false);
  });

  it("prefers delivery on a tie so spawn/extension buffers win", () => {
    expect(preferEnergyDelivery({ toTarget: 5, targetToSource: 5, toFallback: 5, fallbackToSource: 5 })).toBe(true);
  });
});

/** 切比雪夫距离的 RoomPosition 桩，兼容 RoomObject 目标。 */
function makePos(x: number, y: number) {
  return {
    x,
    y,
    getRangeTo(target: { x: number; y: number } | { pos: { x: number; y: number } }) {
      const other = "pos" in target ? target.pos : target;
      return Math.max(Math.abs(x - other.x), Math.abs(y - other.y));
    },
  };
}

function makeDeliveryCreep(x: number, y: number) {
  const controller = { pos: makePos(24, 10), ticksToDowngrade: 100_000 };
  const ext = { id: "ext", structureType: STRUCTURE_EXTENSION, pos: makePos(27, 32), store: { getFreeCapacity: () => 50 } };
  const source = { id: "source", pos: makePos(35, 32) };
  const transfer = vi.fn<() => number>(() => OK);
  const creep = {
    memory: { working: true, sourceId: "source" } as CreepMemory,
    store: { [RESOURCE_ENERGY]: 100, getFreeCapacity: () => 0 },
    pos: makePos(x, y),
    transfer,
    build: vi.fn<() => number>(() => OK),
    upgradeController: vi.fn<() => number>(() => OK),
    say: () => {},
    room: { controller },
  };
  const state = { room: creep.room, structures: [ext], containers: [], constructionSites: [], sources: [source], spawns: [] } as unknown as RoomState;
  return { creep, ext, controller, transfer, state };
}

describe("harvester delivery detour", () => {
  it("keeps upgrading at a far controller instead of returning for a freed extension", () => {
    const { creep, controller, transfer, state } = makeDeliveryCreep(24, 10);

    run(creep as unknown as Creep, state);

    expect(transfer).not.toHaveBeenCalled();
    expect(creep.upgradeController).toHaveBeenCalledWith(controller);
  });

  it("delivers to a nearby extension instead of walking to a far controller", () => {
    const { creep, ext, transfer, state } = makeDeliveryCreep(27, 32);

    run(creep as unknown as Creep, state);

    expect(transfer).toHaveBeenCalledWith(ext, RESOURCE_ENERGY);
    expect(creep.upgradeController).not.toHaveBeenCalled();
  });

  it("does not fill a container while an extension is still empty", () => {
    const { creep, transfer, state } = makeDeliveryCreep(24, 10);
    const container = { id: "container", structureType: STRUCTURE_CONTAINER, pos: makePos(26, 12), store: { getFreeCapacity: () => 2_000 } };
    const stateWithContainer = { ...state, containers: [container] } as unknown as RoomState;

    run(creep as unknown as Creep, stateWithContainer);

    expect(transfer).not.toHaveBeenCalled();
    expect(creep.upgradeController).toHaveBeenCalled();
  });

  it("fills a container even when a build site is closer than the container", () => {
    const controller = { pos: makePos(24, 10), ticksToDowngrade: 100_000 };
    const ext = { id: "ext", structureType: STRUCTURE_EXTENSION, pos: makePos(27, 32), store: { getFreeCapacity: () => 0 } };
    const container = { id: "container", structureType: STRUCTURE_CONTAINER, pos: makePos(27, 32), store: { getFreeCapacity: () => 2_000 } };
    const site = { id: "site", structureType: STRUCTURE_ROAD, pos: makePos(24, 10), progress: 0, progressTotal: 100 };
    const source = { id: "source", pos: makePos(35, 32) };
    const transfer = vi.fn<() => number>(() => OK);
    const creep = {
      memory: { working: true, sourceId: "source" } as CreepMemory,
      store: { [RESOURCE_ENERGY]: 100, getFreeCapacity: () => 0 },
      pos: makePos(24, 10),
      transfer,
      build: vi.fn<() => number>(() => OK),
      upgradeController: vi.fn<() => number>(() => OK),
      say: () => {},
      room: { controller },
    };
    const state = {
      room: creep.room,
      structures: [ext],
      containers: [container],
      constructionSites: [site],
      sources: [source],
      spawns: [],
    } as unknown as RoomState;

    run(creep as unknown as Creep, state);

    expect(transfer).toHaveBeenCalledWith(container, RESOURCE_ENERGY);
    expect(creep.build).not.toHaveBeenCalled();
    expect(creep.upgradeController).not.toHaveBeenCalled();
  });
});
