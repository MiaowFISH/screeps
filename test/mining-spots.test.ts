import { describe, expect, it } from "vitest";

import { miningSpots, pickMiningSpot } from "../src/room/mining";

const source = { id: "source", pos: { x: 34, y: 39 } };
const plainTerrain = { get: () => 0 };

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
