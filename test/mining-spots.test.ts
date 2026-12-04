import { afterEach, describe, expect, it, vi } from "vitest";

import { harvestAtSpot, miningSpots, pickMiningSpot, pickMiningSwapSpot } from "../src/room/mining";
import type { RoomState } from "../src/room/roomState";
import { CreepRole } from "../src/types";

const source = { id: "source", pos: { x: 34, y: 39 } };
const plainTerrain = { get: () => 0 };

function swapCreep(name: string, x: number, y: number, freeCapacity: number, role = CreepRole.HARVESTER, fatigue = 0) {
  return {
    name,
    pos: { x, y },
    fatigue,
    memory: { role },
    store: { getFreeCapacity: () => freeCapacity },
  };
}

describe("miningSpots", () => {
  it("returns the eight walkable neighbors sorted by y then x", () => {
    const spots = miningSpots(source, plainTerrain, new Set());

    expect(spots).toHaveLength(8);
    expect(spots[0]).toEqual({ x: 33, y: 38 });
    expect(spots[7]).toEqual({ x: 35, y: 40 });
  });

  it("excludes terrain walls and blocked tiles", () => {
    const blocked = new Set(["35,38"]);
    const terrain = {
      get: (x: number, y: number) => (x === 34 && y === 38 ? TERRAIN_MASK_WALL : 0),
    };

    const spots = miningSpots(source, terrain, blocked);

    expect(spots).not.toContainEqual({ x: 35, y: 38 });
    expect(spots).not.toContainEqual({ x: 34, y: 38 });
    expect(spots).toHaveLength(6);
  });

  it("returns no spots when all eight neighbors are blocked", () => {
    const blocked = new Set<string>();
    for (let dx = -1; dx <= 1; dx++) {
      for (let dy = -1; dy <= 1; dy++) {
        if (dx === 0 && dy === 0) continue;
        blocked.add(`${source.pos.x + dx},${source.pos.y + dy}`);
      }
    }

    expect(miningSpots(source, plainTerrain, blocked)).toEqual([]);
    expect(pickMiningSpot({ x: 35, y: 37 }, [], new Set(), new Set())).toBeUndefined();
  });

  it("sorts swamp last, after plain and road tiles", () => {
    const swamp = new Set(["35,39"]);
    const terrain = {
      get: (x: number, y: number) => (swamp.has(`${x},${y}`) ? TERRAIN_MASK_SWAMP : 0),
    };

    const spots = miningSpots(source, terrain, new Set());

    expect(spots[spots.length - 1]).toEqual({ x: 35, y: 39 });
    expect(spots.slice(0, 7)).not.toContainEqual({ x: 35, y: 39 });
  });
});

describe("pickMiningSpot", () => {
  it("skips the tile occupied by another creep and picks the adjacent free tile", () => {
    const spots = miningSpots(source, plainTerrain, new Set());
    const occupied = new Set(["35,38"]);

    const spot = pickMiningSpot({ x: 36, y: 38 }, spots, occupied, new Set());

    expect(spot).toEqual({ x: 35, y: 39 });
  });

  it("gives two creeps working the same source different spots", () => {
    const spots = miningSpots(source, plainTerrain, new Set());
    const claimed = new Set<string>();

    const first = pickMiningSpot({ x: 35, y: 37 }, spots, new Set(), claimed);
    if (!first) throw new Error("expected the first mining spot");
    claimed.add(`${first.x},${first.y}`);

    const second = pickMiningSpot({ x: 35, y: 37 }, spots, new Set(), claimed);
    if (!second) throw new Error("expected a second mining spot");

    expect(second).not.toEqual(first);
  });

  it("breaks distance ties by y then x", () => {
    const spots = [
      { x: 32, y: 31 },
      { x: 31, y: 32 },
    ];

    expect(pickMiningSpot({ x: 30, y: 30 }, spots, new Set(), new Set())).toEqual({ x: 32, y: 31 });
  });

  it("reserves the entry spot for a later harvester", () => {
    const spots = [
      { x: 30, y: 39 },
      { x: 30, y: 40 },
    ];

    expect(
      pickMiningSpot({ x: 30, y: 38 }, spots, new Set(), new Set(), {
        reserveEntry: { x: 27, y: 32 },
      }),
    ).toEqual({ x: 30, y: 40 });
  });

  it("prefers plain over swamp when both are the same distance", () => {
    const swamp = new Set(["35,39"]);
    const terrain = {
      get: (x: number, y: number) => (swamp.has(`${x},${y}`) ? TERRAIN_MASK_SWAMP : 0),
    };
    const spots = miningSpots(source, terrain, new Set());
    const occupied = new Set(["35,38"]);

    expect(pickMiningSpot({ x: 36, y: 37 }, spots, occupied, new Set())).toEqual({ x: 34, y: 38 });
  });

  it("returns undefined when every spot is occupied or claimed", () => {
    const spots = miningSpots(source, plainTerrain, new Set());
    const occupied = new Set(spots.map((spot) => `${spot.x},${spot.y}`));

    expect(pickMiningSpot({ x: 35, y: 37 }, spots, occupied, new Set())).toBeUndefined();
  });
});

describe("pickMiningSwapSpot", () => {
  const swapSource = { id: "source", pos: { x: 31, y: 40 } };
  const spots = miningSpots(swapSource, plainTerrain, new Set());
  const base = { x: 27, y: 32 };

  it("swaps a full harvester into the yielding creep's spot", () => {
    const incoming = swapCreep("c1", 30, 40, 0);
    const waiting = swapCreep("c2", 30, 39, 50);

    expect(pickMiningSwapSpot(waiting, spots, [incoming, waiting], new Set(), base)).toEqual({ x: 30, y: 40 });
  });

  it("does not follow a full harvester that is already closer to the base", () => {
    const incoming = swapCreep("c1", 30, 39, 0);
    const waiting = swapCreep("c2", 30, 40, 50);

    expect(pickMiningSwapSpot(waiting, spots, [incoming, waiting], new Set(), base)).toBeUndefined();
  });

  it("swaps when both creeps are the same distance from the base", () => {
    const incoming = swapCreep("c1", 30, 39, 0);
    const waiting = swapCreep("c2", 29, 39, 50);

    expect(pickMiningSwapSpot(waiting, spots, [incoming, waiting], new Set(), base)).toEqual({ x: 30, y: 39 });
  });

  it("does not swap with a full builder", () => {
    const incoming = swapCreep("c1", 30, 40, 0, CreepRole.BUILDER);
    const waiting = swapCreep("c2", 30, 39, 50);

    expect(pickMiningSwapSpot(waiting, spots, [incoming, waiting], new Set(), base)).toBeUndefined();
  });

  it("does not swap with a creep that is not full", () => {
    const incoming = swapCreep("c1", 30, 40, 50);
    const waiting = swapCreep("c2", 30, 39, 50);

    expect(pickMiningSwapSpot(waiting, spots, [incoming, waiting], new Set(), base)).toBeUndefined();
  });

  it("does not swap when the target spot is claimed by a third creep", () => {
    const incoming = swapCreep("c1", 30, 40, 0);
    const waiting = swapCreep("c2", 30, 39, 50);

    expect(pickMiningSwapSpot(waiting, spots, [incoming, waiting], new Set(["30,40"]), base)).toBeUndefined();
  });

  it("does not swap when the target is outside the source neighborhood", () => {
    const incoming = swapCreep("c1", 30, 38, 0);
    const waiting = swapCreep("c2", 30, 39, 50);

    expect(pickMiningSwapSpot(waiting, spots, [incoming, waiting], new Set(), base)).toBeUndefined();
  });
});

describe("harvestAtSpot swap", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("moves the yielding creep into the full harvester's spot", () => {
    const swapSource = { id: "source", pos: { x: 31, y: 40 }, energy: 3000 };
    const incoming = {
      name: "c1",
      pos: { x: 30, y: 40 },
      fatigue: 0,
      spawning: false,
      memory: { role: CreepRole.HARVESTER },
      store: { getFreeCapacity: () => 0 },
    };
    const waiting = {
      name: "c2",
      pos: { x: 30, y: 39 },
      fatigue: 0,
      spawning: false,
      memory: { role: CreepRole.HARVESTER, miningSpot: { x: 30, y: 39, sourceId: "source" } },
      store: { getFreeCapacity: () => 50 },
      move: vi.fn<(direction: DirectionConstant) => number>(() => OK),
      harvest: vi.fn<(source: Source) => number>(() => OK),
      say: vi.fn<(message: string) => void>(),
    };

    vi.stubGlobal("Game", { time: 1 });
    vi.stubGlobal("FIND_STRUCTURES", 100);
    vi.stubGlobal("FIND_SOURCES", 101);
    vi.stubGlobal("FIND_MINERALS", 102);
    const room = {
      name: "W1N1",
      controller: null,
      find: (findType: number) => (findType === 101 ? [swapSource] : []),
      getTerrain: () => ({ get: () => 0 }),
    };
    const state = {
      room,
      creeps: [incoming, waiting],
      constructionSites: [],
      spawns: [{ pos: { x: 27, y: 32 } }],
      hostiles: [],
    } as unknown as RoomState;

    harvestAtSpot(waiting as unknown as Creep, swapSource as unknown as Source, state);

    expect(waiting.move).toHaveBeenCalledWith(5 as DirectionConstant);
    expect(waiting.harvest).not.toHaveBeenCalled();
    expect(waiting.memory.miningSpot).toEqual({ x: 30, y: 40, sourceId: "source" });
  });

  it("swaps before the yielding creep reaches the source", () => {
    const swapSource = { id: "source", pos: { x: 31, y: 40 }, energy: 3000 };
    const incoming = {
      name: "c1",
      pos: { x: 30, y: 39 },
      fatigue: 0,
      spawning: false,
      memory: { role: CreepRole.HARVESTER },
      store: { getFreeCapacity: () => 0 },
    };
    const waiting = {
      name: "c2",
      pos: { x: 30, y: 38 },
      fatigue: 0,
      spawning: false,
      memory: { role: CreepRole.HARVESTER, miningSpot: { x: 30, y: 39, sourceId: "source" } },
      store: { getFreeCapacity: () => 50 },
      move: vi.fn<(direction: DirectionConstant) => number>(() => OK),
      harvest: vi.fn<(source: Source) => number>(() => OK),
      say: vi.fn<(message: string) => void>(),
    };

    vi.stubGlobal("Game", { time: 1 });
    vi.stubGlobal("FIND_STRUCTURES", 100);
    vi.stubGlobal("FIND_SOURCES", 101);
    vi.stubGlobal("FIND_MINERALS", 102);
    const room = {
      name: "W1N1",
      controller: null,
      find: (findType: number) => (findType === 101 ? [swapSource] : []),
      getTerrain: () => ({ get: () => 0 }),
    };
    const state = {
      room,
      creeps: [incoming, waiting],
      constructionSites: [],
      spawns: [{ pos: { x: 27, y: 32 } }],
      hostiles: [],
    } as unknown as RoomState;

    harvestAtSpot(waiting as unknown as Creep, swapSource as unknown as Source, state);

    expect(waiting.move).toHaveBeenCalledWith(5 as DirectionConstant);
    expect(waiting.harvest).not.toHaveBeenCalled();
    expect(waiting.memory.miningSpot).toEqual({ x: 30, y: 39, sourceId: "source" });
  });
});

describe("harvestAtSpot entry relocation", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("moves the earlier harvester off the entry spot to the incoming harvester's claim", () => {
    const entrySource = { id: "source", pos: { x: 31, y: 40 }, energy: 3000 };
    const earlier = {
      name: "c1",
      pos: { x: 30, y: 39 },
      fatigue: 0,
      spawning: false,
      memory: {
        role: CreepRole.HARVESTER,
        sourceId: "source",
        miningSpot: { x: 30, y: 39, sourceId: "source" },
      },
      store: { getFreeCapacity: () => 50 },
      move: vi.fn<(direction: DirectionConstant) => number>(() => OK),
      harvest: vi.fn<(source: Source) => number>(() => OK),
      say: vi.fn<(message: string) => void>(),
    };
    const incoming = {
      name: "c2",
      pos: { x: 30, y: 38 },
      fatigue: 0,
      spawning: false,
      memory: {
        role: CreepRole.HARVESTER,
        sourceId: "source",
        miningSpot: { x: 30, y: 40, sourceId: "source" },
      },
      store: { getFreeCapacity: () => 50 },
    };

    vi.stubGlobal("Game", { time: 1 });
    vi.stubGlobal("FIND_STRUCTURES", 100);
    vi.stubGlobal("FIND_SOURCES", 101);
    vi.stubGlobal("FIND_MINERALS", 102);
    const room = {
      name: "W1N1",
      controller: null,
      find: (findType: number) => (findType === 101 ? [entrySource] : []),
      getTerrain: () => ({ get: () => 0 }),
    };
    const state = {
      room,
      creeps: [incoming, earlier],
      constructionSites: [],
      spawningMemories: [],
      spawns: [{ pos: { x: 27, y: 32 } }],
      hostiles: [],
    } as unknown as RoomState;

    harvestAtSpot(earlier as unknown as Creep, entrySource as unknown as Source, state);

    expect(earlier.move).toHaveBeenCalledWith(5 as DirectionConstant);
    expect(earlier.harvest).not.toHaveBeenCalled();
    expect(earlier.memory.miningSpot).toEqual({ x: 30, y: 40, sourceId: "source" });
  });

  it("keeps the earlier harvester on the entry spot while the incoming is still far", () => {
    const entrySource = { id: "source", pos: { x: 31, y: 40 }, energy: 3000 };
    const earlier = {
      name: "c1",
      pos: { x: 30, y: 39 },
      fatigue: 0,
      spawning: false,
      memory: {
        role: CreepRole.HARVESTER,
        sourceId: "source",
        miningSpot: { x: 30, y: 39, sourceId: "source" },
      },
      store: { getFreeCapacity: () => 50 },
      move: vi.fn<(direction: DirectionConstant) => number>(() => OK),
      harvest: vi.fn<(source: Source) => number>(() => OK),
      say: vi.fn<(message: string) => void>(),
    };
    const incoming = {
      name: "c2",
      pos: { x: 30, y: 37 },
      fatigue: 0,
      spawning: false,
      memory: {
        role: CreepRole.HARVESTER,
        sourceId: "source",
        miningSpot: { x: 30, y: 40, sourceId: "source" },
      },
      store: { getFreeCapacity: () => 50 },
    };

    vi.stubGlobal("Game", { time: 1 });
    vi.stubGlobal("FIND_STRUCTURES", 100);
    vi.stubGlobal("FIND_SOURCES", 101);
    vi.stubGlobal("FIND_MINERALS", 102);
    const room = {
      name: "W1N1",
      controller: null,
      find: (findType: number) => (findType === 101 ? [entrySource] : []),
      getTerrain: () => ({ get: () => 0 }),
    };
    const state = {
      room,
      creeps: [incoming, earlier],
      constructionSites: [],
      spawningMemories: [],
      spawns: [{ pos: { x: 27, y: 32 } }],
      hostiles: [],
    } as unknown as RoomState;

    harvestAtSpot(earlier as unknown as Creep, entrySource as unknown as Source, state);

    expect(earlier.move).not.toHaveBeenCalled();
    expect(earlier.harvest).toHaveBeenCalledWith(entrySource);
    expect(earlier.memory.miningSpot).toEqual({ x: 30, y: 39, sourceId: "source" });
  });
});
