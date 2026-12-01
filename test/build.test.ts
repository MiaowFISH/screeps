import { describe, expect, it } from "vitest";

import { type TerrainSnapshot, findExtensionPositions, findStoragePosition, findTowerPosition, getStructureTargets } from "../src/room/build";

function terrainWith(plain: string[], swamp: string[] = [], wall: string[] = []): TerrainSnapshot {
  return { plain: new Set(plain), swamp: new Set(swamp), wall: new Set(wall) };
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

  it("returns an empty list for a non-positive limit", () => {
    expect(findExtensionPositions(terrainWith(["25,23"]), new Set(), spawn, 0)).toEqual([]);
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
});
