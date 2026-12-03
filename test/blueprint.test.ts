import { describe, expect, it } from "vitest";

import {
  type BlueprintSite,
  type BlueprintTerrain,
  CONSTRUCTION_SITE_LIMIT,
  EARLY_EXTENSION_COUNT,
  ROOM_BLUEPRINTS,
  nextBlueprintAction,
  type RoomBlueprint,
} from "../src/room/blueprints";

const blueprint = ROOM_BLUEPRINTS.E28S57;
if (!blueprint) throw new Error("missing E28S57 blueprint");

function key(x: number, y: number): string {
  return `${x},${y}`;
}

function blueprintTerrain(target: RoomBlueprint): BlueprintTerrain {
  const plain = new Set<string>();
  for (const point of [...target.extensions, ...target.roads]) plain.add(key(point.x, point.y));
  return { plain, swamp: new Set(), wall: new Set() };
}

function site(id: string, x: number, y: number, structureType: string): BlueprintSite {
  return { id, x, y, structureType };
}

function allBlueprintSites(): BlueprintSite[] {
  return [
    ...blueprint.extensions.map((point, index) => site(`ext-${index}`, point.x, point.y, "extension")),
    ...blueprint.roads.map((point, index) => site(`road-${index}`, point.x, point.y, "road")),
  ];
}

describe("nextBlueprintAction / E28S57", () => {
  it("builds the first two extensions, then roads, then the remaining extensions", () => {
    expect(EARLY_EXTENSION_COUNT).toBe(2);
    // 与线上一致的已建成 road：跳过这些后第一条缺失 road 才是 (35,39)。
    const built = new Set(["29,34", "30,39", "35,38", "30,38", "30,37", "35,37", "30,36", "31,36", "34,36", "32,36", "30,35", "28,33", "33,36"]);
    const sites: BlueprintSite[] = [];
    const terrain = blueprintTerrain(blueprint);

    for (const [index, expected] of blueprint.extensions.slice(0, EARLY_EXTENSION_COUNT).entries()) {
      expect(nextBlueprintAction(blueprint, built, sites, terrain, sites.length)).toEqual({
        kind: "build",
        structureType: "extension",
        x: expected.x,
        y: expected.y,
      });
      sites.push(site(`ext-${index}`, expected.x, expected.y, "extension"));
    }

    expect(nextBlueprintAction(blueprint, built, sites, terrain, sites.length)).toMatchObject({
      kind: "build",
      structureType: "road",
      x: 35,
      y: 39,
    });

    // 全部 road 已有工地后，才回到剩余的 3 个 extension。
    for (const [index, point] of blueprint.roads.entries()) {
      if (sites.some((existing) => existing.x === point.x && existing.y === point.y)) continue;
      sites.push(site(`road-${index}`, point.x, point.y, "road"));
    }
    expect(nextBlueprintAction(blueprint, built, sites, terrain, sites.length)).toEqual({
      kind: "build",
      structureType: "extension",
      x: 27,
      y: 30,
    });
  });

  it("skips blueprint cells that already have a built structure or a construction site", () => {
    const built = new Set([key(29, 32)]);
    const sites = [site("site-28-31", 28, 31, "extension")];
    const terrain = blueprintTerrain(blueprint);

    // 前 2 个 extension 都已建成/在工地中后，下一位进入 road 阶段。
    expect(nextBlueprintAction(blueprint, built, sites, terrain, sites.length)).toMatchObject({
      kind: "build",
      structureType: "road",
    });
  });

  it("removes an extension/road site outside the blueprint and keeps blueprint sites", () => {
    const terrain = blueprintTerrain(blueprint);
    const sites = [site("old-extension", 25, 29, "extension"), site("keep-extension", 29, 32, "extension")];

    expect(nextBlueprintAction(blueprint, new Set(), sites, terrain, sites.length)).toEqual({
      kind: "remove",
      siteId: "old-extension",
      x: 25,
      y: 29,
      structureType: "extension",
    });

    const afterRemoval = [sites[1]];
    expect(nextBlueprintAction(blueprint, new Set(), afterRemoval, terrain, afterRemoval.length)).toEqual({
      kind: "build",
      structureType: "extension",
      x: 28,
      y: 31,
    });
  });

  it("removes stale road sites too", () => {
    const terrain = blueprintTerrain(blueprint);
    const sites = [site("keep-road", 35, 39, "road"), site("old-road", 20, 24, "road")];

    expect(nextBlueprintAction(blueprint, new Set(), sites, terrain, sites.length)).toEqual({
      kind: "remove",
      siteId: "old-road",
      x: 20,
      y: 24,
      structureType: "road",
    });
  });

  it("skips wall and occupied cells, and allows a road on swamp", () => {
    const custom: RoomBlueprint = {
      rcl: 2,
      spawn: { x: 1, y: 1 },
      sources: [{ x: 4, y: 4 }],
      extensions: [
        { x: 1, y: 1 },
        { x: 2, y: 2 },
        { x: 3, y: 3 },
      ],
      roads: [{ x: 4, y: 4 }],
    };
    const terrain: BlueprintTerrain = {
      plain: new Set([key(2, 2), key(4, 4)]),
      swamp: new Set([key(3, 3)]),
      wall: new Set([key(1, 1)]),
    };

    expect(nextBlueprintAction(custom, new Set([key(2, 2)]), [], terrain, 0)).toEqual({
      kind: "build",
      structureType: "road",
      x: 4,
      y: 4,
    });

    const swampRoad: BlueprintTerrain = { plain: new Set(), swamp: new Set([key(4, 4)]), wall: new Set() };
    expect(nextBlueprintAction(custom, new Set([key(1, 1), key(2, 2), key(3, 3)]), [], swampRoad, 0)).toEqual({
      kind: "build",
      structureType: "road",
      x: 4,
      y: 4,
    });
  });

  it("orders roads from the nearest source first, then spawn distance, then JSON order", () => {
    const sites = blueprint.extensions.map((point, index) => site(`ext-${index}`, point.x, point.y, "extension"));
    const terrain = blueprintTerrain(blueprint);
    // E28S57 现阶段已建成的 road：这些不会被重复创建，顺序测试只看缺失的蓝图 road。
    const built = new Set(["29,34", "30,39", "35,38", "30,38", "30,37", "35,37", "30,36", "31,36", "34,36", "32,36", "30,35", "28,33", "33,36"]);
    const sourceDistance = (point: { x: number; y: number }) =>
      Math.min(...blueprint.sources.map((source) => Math.max(Math.abs(point.x - source.x), Math.abs(point.y - source.y))));
    const roads: Array<{ x: number; y: number }> = [];

    for (let index = 0; index < 5; index += 1) {
      const action = nextBlueprintAction(blueprint, built, sites, terrain, sites.length);
      expect(action.kind).toBe("build");
      if (action.kind !== "build") throw new Error("expected road build");
      expect(action.structureType).toBe("road");
      roads.push({ x: action.x, y: action.y });
      sites.push(site(`road-${index}`, action.x, action.y, "road"));
    }

    expect(roads[0]).toEqual({ x: 35, y: 39 });
    const distances = roads.map(sourceDistance);
    expect(distances).toEqual([...distances].sort((a, b) => a - b));
  });

  it("returns none when every blueprint cell already has a site", () => {
    const sites = allBlueprintSites();
    expect(nextBlueprintAction(blueprint, new Set(), sites, blueprintTerrain(blueprint), sites.length)).toEqual({ kind: "none" });
  });

  it("does not create past the engine construction-site limit", () => {
    expect(nextBlueprintAction(blueprint, new Set(), [], blueprintTerrain(blueprint), CONSTRUCTION_SITE_LIMIT)).toEqual({ kind: "none" });
  });
});
