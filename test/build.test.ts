import { describe, expect, it } from "vitest";

import {
  type TerrainSnapshot,
  BUILD_PRIORITY,
  collectForbidden,
  collectOccupiedKeys,
  findExtensionPositions,
  findRoadPosition,
  findStoragePosition,
  collectReachableTiles,
  findTowerPosition,
  getStructureTargets,
  hasReachableNeighbor,
  shouldRemoveExtensionSite,
} from "../src/room/build";

function terrainWith(plain: string[], swamp: string[] = [], wall: string[] = []): TerrainSnapshot {
  return { plain: new Set(plain), swamp: new Set(swamp), wall: new Set(wall) };
}

function openTerrain(x0: number, x1: number, y0: number, y1: number): TerrainSnapshot {
  const plain = new Set<string>();
  for (let y = y0; y <= y1; y += 1) {
    for (let x = x0; x <= x1; x += 1) plain.add(`${x},${y}`);
  }
  return { plain, swamp: new Set(), wall: new Set() };
}

function key(x: number, y: number): { pos: { x: number; y: number } } {
  return { pos: { x, y } };
}

describe("getStructureTargets", () => {
  it("returns no targets below RCL2", () => {
    expect(getStructureTargets(1)).toEqual({ extension: 0, tower: 0, storage: 0 });
  });

  it("targets extensions at RCL2", () => {
    expect(getStructureTargets(2)).toEqual({ extension: 5, tower: 0, storage: 0 });
  });

  it("targets a tower and more extensions at RCL3", () => {
    expect(getStructureTargets(3)).toEqual({ extension: 10, tower: 1, storage: 0 });
  });

  it("targets storage and 20 extensions at RCL4", () => {
    expect(getStructureTargets(4)).toEqual({ extension: 20, tower: 1, storage: 1 });
  });

  it("follows the engine limits through RCL8", () => {
    expect(getStructureTargets(5)).toEqual({ extension: 30, tower: 2, storage: 1 });
    expect(getStructureTargets(6)).toEqual({ extension: 40, tower: 2, storage: 1 });
    expect(getStructureTargets(7)).toEqual({ extension: 50, tower: 3, storage: 1 });
    expect(getStructureTargets(8)).toEqual({ extension: 60, tower: 6, storage: 1 });
    // 超出 RCL8 按 RCL8 封顶，避免越界。
    expect(getStructureTargets(9)).toEqual({ extension: 60, tower: 6, storage: 1 });
  });
});

describe("collectOccupiedKeys", () => {
  it("unions structures, sites, roads, sources, controller and minerals", () => {
    const occupied = collectOccupiedKeys({
      blockingStructures: [key(1, 1)],
      structures: [key(2, 2)],
      constructionSites: [key(3, 3)],
      roads: [key(4, 4)],
      sources: [key(5, 5)],
      controller: key(6, 6),
      minerals: [key(7, 7)],
    });

    expect([...occupied].sort()).toEqual(["1,1", "2,2", "3,3", "4,4", "5,5", "6,6", "7,7"]);
  });

  it("tolerates a room without controller", () => {
    const occupied = collectOccupiedKeys({
      blockingStructures: [],
      structures: [],
      constructionSites: [],
      roads: [{ pos: { x: 4, y: 4 } }],
      sources: [],
      controller: undefined,
      minerals: [],
    });

    expect([...occupied]).toEqual(["4,4"]);
  });
});

describe("collectReachableTiles / hasReachableNeighbor", () => {
  it("finds the connected component and rejects a disconnected pocket", () => {
    const main = openTerrain(1, 5, 1, 5);
    const pocket = openTerrain(10, 12, 10, 12);
    const terrain: TerrainSnapshot = {
      plain: new Set([...main.plain, ...pocket.plain]),
      swamp: new Set(),
      wall: new Set(),
    };

    const reachable = collectReachableTiles(terrain, new Set(), { x: 3, y: 3 });

    expect(reachable.has("2,2")).toBe(true);
    expect(hasReachableNeighbor(reachable, { x: 3, y: 3 })).toBe(true);
    expect(hasReachableNeighbor(reachable, { x: 11, y: 11 })).toBe(false);
  });

  it("does not cross blocked tiles", () => {
    const terrain = openTerrain(1, 5, 1, 5);
    const blocked = new Set<string>();
    for (let y = 1; y <= 5; y += 1) blocked.add(`3,${y}`);

    const reachable = collectReachableTiles(terrain, blocked, { x: 2, y: 3 });

    expect(hasReachableNeighbor(reachable, { x: 2, y: 3 })).toBe(true);
    expect(hasReachableNeighbor(reachable, { x: 4, y: 3 })).toBe(false);
  });
});

describe("findExtensionPositions", () => {
  const spawn = { x: 25, y: 25 };

  it("sorts candidates by distance, then y and x", () => {
    const terrain = terrainWith(["25,23", "27,26", "22,25"]);

    expect(findExtensionPositions(terrain, new Set(), spawn, 3)).toEqual([
      { x: 25, y: 23 },
      { x: 27, y: 26 },
      { x: 22, y: 25 },
    ]);
  });

  it("only accepts plain tiles 2-3 tiles away", () => {
    const terrain = terrainWith(["25,23"], ["22,25"], ["27,26"]);

    expect(findExtensionPositions(terrain, new Set(), spawn, 5)).toEqual([{ x: 25, y: 23 }]);
  });

  it("filters occupied positions", () => {
    const terrain = terrainWith(["25,23", "27,26"]);

    expect(findExtensionPositions(terrain, new Set(["25,23"]), spawn, 2)).toEqual([{ x: 27, y: 26 }]);
  });

  it("skips candidates rejected by the accessibility predicate", () => {
    const terrain = terrainWith(["25,23", "27,26"]);

    expect(findExtensionPositions(terrain, new Set(), spawn, 2, new Set(), (pos) => pos.y === 26)).toEqual([{ x: 27, y: 26 }]);
  });

  it("returns an empty list for a non-positive limit", () => {
    expect(findExtensionPositions(terrainWith(["25,23"]), new Set(), spawn, 0)).toEqual([]);
  });

  it("excludes forbidden tiles and expands to range 4 when needed", () => {
    const terrain = terrainWith(["25,23", "27,26", "25,21"]);

    expect(findExtensionPositions(terrain, new Set(), spawn, 2, new Set(["25,23"]))).toEqual([
      { x: 27, y: 26 },
      { x: 25, y: 21 },
    ]);
  });

  it("expands to range 5 and 6, keeping range order deterministic", () => {
    const terrain = terrainWith(["25,23", "25,20", "25,19"]);

    // 25,23 是 range 2；25,20 是 range 5；25,19 是 range 6。
    expect(findExtensionPositions(terrain, new Set(), spawn, 3)).toEqual([
      { x: 25, y: 23 },
      { x: 25, y: 20 },
      { x: 25, y: 19 },
    ]);
  });
});

describe("collectForbidden", () => {
  it("unions source/controller neighborhoods with path cells", () => {
    const forbidden = collectForbidden([{ x: 10, y: 10 }], { x: 20, y: 20 }, [
      {
        path: [
          { x: 12, y: 10 },
          { x: 13, y: 11 },
        ],
        cost: 2,
        incomplete: false,
      },
    ]);

    expect(forbidden.has("9,9")).toBe(true);
    expect(forbidden.has("21,21")).toBe(true);
    expect(forbidden.has("12,10")).toBe(true);
    expect(forbidden.has("13,11")).toBe(true);
    expect(forbidden.has("10,10")).toBe(false);
    expect(forbidden.has("20,20")).toBe(false);
    expect(forbidden.has("12,12")).toBe(false);
  });

  it("works without a controller", () => {
    const forbidden = collectForbidden([{ x: 10, y: 10 }], undefined, []);

    expect(forbidden.size).toBe(8);
  });

  it("ignores cells from incomplete paths", () => {
    const forbidden = collectForbidden([], undefined, [
      { path: [{ x: 28, y: 40 }], cost: 56, incomplete: true },
      { path: [{ x: 30, y: 30 }], cost: 10, incomplete: false },
    ]);

    expect(forbidden.has("28,40")).toBe(false);
    expect(forbidden.has("30,30")).toBe(true);
  });
});

describe("shouldRemoveExtensionSite", () => {
  const forbidden = new Set(["39,43"]);

  it("removes only extension sites inside forbidden tiles", () => {
    expect(shouldRemoveExtensionSite({ structureType: "extension", pos: { x: 39, y: 43 } }, forbidden)).toBe(true);
    expect(shouldRemoveExtensionSite({ structureType: "extension", pos: { x: 40, y: 41 } }, forbidden)).toBe(false);
  });

  it("never removes tower or storage sites", () => {
    expect(shouldRemoveExtensionSite({ structureType: "tower", pos: { x: 39, y: 43 } }, forbidden)).toBe(false);
    expect(shouldRemoveExtensionSite({ structureType: "storage", pos: { x: 39, y: 43 } }, forbidden)).toBe(false);
  });
});

describe("BUILD_PRIORITY", () => {
  it("puts roads after capacity and defense targets", () => {
    expect(BUILD_PRIORITY).toEqual(["extension", "tower", "storage", "road"]);
  });
});

describe("findRoadPosition", () => {
  it("processes the highest-cost path first and returns only one coordinate", () => {
    const paths = [
      { path: [{ x: 10, y: 10 }], cost: 2, incomplete: false },
      { path: [{ x: 20, y: 20 }], cost: 41, incomplete: false },
    ];

    expect(findRoadPosition(paths, new Set(), new Set(), new Set())).toEqual({ x: 20, y: 20 });
  });

  it("dedupes overlapping path cells", () => {
    const paths = [
      { path: [{ x: 11, y: 10 }], cost: 41, incomplete: false },
      {
        path: [
          { x: 11, y: 10 },
          { x: 12, y: 10 },
        ],
        cost: 2,
        incomplete: false,
      },
    ];

    expect(findRoadPosition(paths, new Set(["11,10"]), new Set(), new Set())).toEqual({ x: 12, y: 10 });
  });

  it("skips endpoints, existing roads and occupied tiles", () => {
    const paths = [
      {
        path: [
          { x: 10, y: 10 },
          { x: 11, y: 10 },
          { x: 12, y: 10 },
          { x: 13, y: 10 },
        ],
        cost: 10,
        incomplete: false,
      },
    ];

    expect(findRoadPosition(paths, new Set(["11,10"]), new Set(["12,10"]), new Set(["10,10"]))).toEqual({ x: 13, y: 10 });
  });

  it("returns undefined when no path cell is buildable", () => {
    expect(findRoadPosition([{ path: [{ x: 10, y: 10 }], cost: 1, incomplete: false }], new Set(["10,10"]), new Set(), new Set())).toBeUndefined();
  });

  it("never paves an incomplete path", () => {
    const paths = [
      { path: [{ x: 28, y: 40 }], cost: 56, incomplete: true },
      { path: [{ x: 40, y: 32 }], cost: 20, incomplete: false },
    ];

    expect(findRoadPosition(paths, new Set(), new Set(), new Set())).toEqual({ x: 40, y: 32 });
  });

  it("returns undefined when every path is incomplete", () => {
    expect(
      findRoadPosition(
        [
          { path: [{ x: 28, y: 40 }], cost: 56, incomplete: true },
          { path: [{ x: 32, y: 39 }], cost: 50, incomplete: true },
        ],
        new Set(),
        new Set(),
        new Set(),
      ),
    ).toBeUndefined();
  });
});

describe("findTowerPosition", () => {
  const spawn = { x: 10, y: 10 };
  const controller = { x: 10, y: 20 };

  it("prefers the plain tile closest to the spawn-controller midpoint", () => {
    const terrain = terrainWith(["14,16", "10,15"]);

    expect(findTowerPosition(terrain, new Set(), spawn, controller)).toEqual({ x: 10, y: 15 });
  });

  it("skips occupied tiles", () => {
    const terrain = terrainWith(["10,15", "14,16"]);

    expect(findTowerPosition(terrain, new Set(["10,15"]), spawn, controller)).toEqual({ x: 14, y: 16 });
  });

  it("falls back to the next candidate without a walkable neighbor", () => {
    const terrain = terrainWith(["10,15", "14,16"]);

    expect(findTowerPosition(terrain, new Set(), spawn, controller, new Set(), (pos) => pos.x === 14)).toEqual({ x: 14, y: 16 });
  });

  it("skips forbidden tiles and still finds a legal position", () => {
    const terrain = terrainWith(["10,15", "14,16"]);

    expect(findTowerPosition(terrain, new Set(), spawn, controller, new Set(["10,15"]))).toEqual({ x: 14, y: 16 });
  });
});

describe("findStoragePosition", () => {
  const spawn = { x: 10, y: 10 };

  it("picks the closest plain free tile to spawn", () => {
    const terrain = terrainWith(["12,10", "10,13", "5,10"]);

    expect(findStoragePosition(terrain, new Set(), spawn)).toEqual({ x: 12, y: 10 });
  });

  it("skips occupied tiles", () => {
    const terrain = terrainWith(["12,10", "10,13"]);

    expect(findStoragePosition(terrain, new Set(["12,10"]), spawn)).toEqual({ x: 10, y: 13 });
  });

  it("skips a position without a walkable neighbor", () => {
    const terrain = terrainWith(["12,10", "10,13"]);

    expect(findStoragePosition(terrain, new Set(), spawn, new Set(), (pos) => pos.x === 10)).toEqual({ x: 10, y: 13 });
  });

  it("skips forbidden tiles and still finds a legal position", () => {
    const terrain = terrainWith(["12,10", "10,13"]);

    expect(findStoragePosition(terrain, new Set(), spawn, new Set(["12,10"]))).toEqual({ x: 10, y: 13 });
  });
});
