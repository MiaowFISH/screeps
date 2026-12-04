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

function pointKeys(points: ReadonlyArray<{ x: number; y: number }>): string[] {
  return points.map(({ x, y }) => key(x, y));
}

function blueprintTerrain(target: RoomBlueprint): BlueprintTerrain {
  const plain = new Set<string>();
  for (const point of [
    ...target.extensions,
    ...target.roads,
    ...(target.containers ?? []),
    ...(target.rcl3Extensions ?? []),
    ...(target.rcl3Roads ?? []),
    ...(target.rcl3Containers ?? []),
    ...(target.removedContainers ?? []),
  ]) {
    plain.add(key(point.x, point.y));
  }
  return { plain, swamp: new Set(), wall: new Set() };
}

function site(id: string, x: number, y: number, structureType: string): BlueprintSite {
  return { id, x, y, structureType };
}

function allBlueprintSites(): BlueprintSite[] {
  return [
    ...blueprint.extensions.map((point, index) => site(`ext-${index}`, point.x, point.y, "extension")),
    ...blueprint.roads.map((point, index) => site(`road-${index}`, point.x, point.y, "road")),
    ...(blueprint.containers ?? []).map((point, index) => site(`container-${index}`, point.x, point.y, "container")),
  ];
}

describe("nextBlueprintAction / E28S57", () => {
  it("builds the first two extensions, then roads, then the remaining extensions, then containers", () => {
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

    // 剩余 extension 全部有工地后，才轮到 container。
    for (const [index, point] of blueprint.extensions.slice(EARLY_EXTENSION_COUNT).entries()) {
      if (built.has(key(point.x, point.y))) continue;
      if (sites.some((existing) => existing.x === point.x && existing.y === point.y)) continue;
      sites.push(site(`remaining-ext-${index}`, point.x, point.y, "extension"));
    }
    const firstContainer = blueprint.containers?.[0];
    if (!firstContainer) throw new Error("missing blueprint container");
    expect(nextBlueprintAction(blueprint, built, sites, terrain, sites.length)).toEqual({
      kind: "build",
      structureType: "container",
      x: firstContainer.x,
      y: firstContainer.y,
    });

    sites.push(site("container-0", firstContainer.x, firstContainer.y, "container"));
    expect(nextBlueprintAction(blueprint, built, sites, terrain, sites.length)).toEqual({ kind: "build", structureType: "container", x: 25, y: 14 });
    sites.push(site("controller-box", 25, 14, "container"));
    expect(nextBlueprintAction(blueprint, built, sites, terrain, sites.length)).toEqual({ kind: "none" });
  });

  it("plans RCL3 capacity and restores mine containers and roads independently on shared tiles", () => {
    const roads = new Set(pointKeys(blueprint.roads));
    const containers = new Set(pointKeys(blueprint.containers ?? []));
    const built = new Set([...roads, ...containers, ...pointKeys(blueprint.extensions)]);
    const terrain = blueprintTerrain(blueprint);
    expect(nextBlueprintAction(blueprint, built, [], terrain, 0, { rcl: 2, roads, containers })).toEqual({ kind: "none" });
    expect(nextBlueprintAction(blueprint, built, [], terrain, 0, { rcl: 3, roads, containers })).toEqual({
      kind: "build",
      structureType: "extension",
      x: 28,
      y: 29,
    });
    for (const extension of pointKeys(blueprint.rcl3Extensions ?? [])) built.add(extension);
    expect(nextBlueprintAction(blueprint, built, [], terrain, 0, { rcl: 3, roads, containers })).toEqual({
      kind: "build",
      structureType: "road",
      x: 27,
      y: 27,
    });
    for (const tile of pointKeys(blueprint.rcl3Roads ?? [])) {
      built.add(tile);
      roads.add(tile);
    }
    expect(nextBlueprintAction(blueprint, built, [], terrain, 0, { rcl: 3, roads, containers })).toEqual({
      kind: "build",
      structureType: "container",
      x: 35,
      y: 38,
    });
    containers.add("35,38");
    roads.delete("35,38");
    expect(nextBlueprintAction(blueprint, built, [], terrain, 0, { rcl: 3, roads, containers })).toEqual({
      kind: "build",
      structureType: "road",
      x: 35,
      y: 38,
    });
  });

  it("replaces the obsolete extension sites on the new branch and keeps the old building until four replacements are built", () => {
    const roads = new Set(pointKeys(blueprint.roads));
    const containers = new Set(pointKeys(blueprint.containers ?? []));
    const builtExtensions = new Map(pointKeys(blueprint.extensions).map((tile) => [tile, tile]));
    builtExtensions.set("29,29", "old-extension");
    const occupied = new Set([...roads, ...containers, ...builtExtensions.keys()]);
    const terrain = blueprintTerrain(blueprint);
    const runtime = { rcl: 3, roads, containers, extensionSlots: { limit: 10, built: builtExtensions } };
    const stale = site("stale-extension-site", 31, 31, "extension");
    expect(nextBlueprintAction(blueprint, occupied, [stale], terrain, 1, runtime)).toEqual({
      kind: "remove",
      siteId: stale.id,
      x: 31,
      y: 31,
      structureType: "extension",
    });

    const replacements = blueprint.rcl3Extensions!.slice(0, 4);
    const pending = replacements.map(({ x, y }) => site(key(x, y), x, y, "extension"));
    expect(nextBlueprintAction(blueprint, occupied, pending, terrain, pending.length, runtime)).toEqual({
      kind: "build",
      structureType: "road",
      x: 27,
      y: 27,
    });
    for (const tile of pointKeys(replacements)) {
      occupied.add(tile);
      builtExtensions.set(tile, tile);
    }
    expect(nextBlueprintAction(blueprint, occupied, [], terrain, 0, runtime)).toEqual({ kind: "retireExtension", structureId: "old-extension", x: 29, y: 29 });
    occupied.delete("29,29");
    builtExtensions.delete("29,29");
    expect(nextBlueprintAction(blueprint, occupied, [], terrain, 0, runtime)).toEqual({ kind: "build", structureType: "extension", x: 30, y: 33 });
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

  it("keeps container sites outside the blueprint", () => {
    const sites = [site("source-container", 34, 40, "container")];

    // 蓝图外 container 可能用于 source 采集，不能按“蓝图外工地”清掉。
    expect(nextBlueprintAction(blueprint, new Set(), sites, blueprintTerrain(blueprint), sites.length).kind).toBe("build");
  });

  it("removes container sites that were removed from the blueprint", () => {
    const active = blueprint.containers?.[0];
    const retired = blueprint.removedContainers?.[0];
    if (!active || !retired) throw new Error("missing blueprint containers");
    const sites = [
      site("active-container", active.x, active.y, "container"),
      site("retired-container", retired.x, retired.y, "container"),
      site("source-container", 34, 40, "container"),
    ];

    expect(nextBlueprintAction(blueprint, new Set(), sites, blueprintTerrain(blueprint), sites.length)).toEqual({
      kind: "remove",
      siteId: "retired-container",
      x: retired.x,
      y: retired.y,
      structureType: "container",
    });

    // 撤掉的工地清完后，蓝图外 source container 与唯一活跃 container 都保留。
    const afterRemoval = [sites[0], sites[2]];
    expect(nextBlueprintAction(blueprint, new Set(), afterRemoval, blueprintTerrain(blueprint), afterRemoval.length).kind).toBe("build");
  });

  it("builds containers on swamp and skips wall or occupied cells", () => {
    const custom: RoomBlueprint = {
      rcl: 2,
      spawn: { x: 1, y: 1 },
      sources: [{ x: 9, y: 9 }],
      extensions: [],
      roads: [],
      containers: [
        { x: 2, y: 2 },
        { x: 3, y: 3 },
        { x: 4, y: 4 },
      ],
    };
    const terrain: BlueprintTerrain = {
      plain: new Set([key(4, 4)]),
      swamp: new Set([key(3, 3)]),
      wall: new Set([key(2, 2)]),
    };

    expect(nextBlueprintAction(custom, new Set(), [], terrain, 0)).toEqual({
      kind: "build",
      structureType: "container",
      x: 3,
      y: 3,
    });

    expect(nextBlueprintAction(custom, new Set([key(3, 3)]), [], terrain, 0)).toEqual({
      kind: "build",
      structureType: "container",
      x: 4,
      y: 4,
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
