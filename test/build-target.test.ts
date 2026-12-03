import { describe, expect, it } from "vitest";

import { pickBuildTargetId, type BuildTargetSite } from "../src/room/build";

function site(id: string, structureType: string, progress: number, progressTotal: number, x?: number, y?: number): BuildTargetSite {
  return { id, structureType, progress, progressTotal, ...(x !== undefined && y !== undefined ? { pos: { x, y } } : {}) };
}

describe("pickBuildTargetId", () => {
  it("picks the highest progress ratio, not the largest absolute progress", () => {
    const sites = [site("big-road", "road", 80, 3000), site("small-extension", "extension", 50, 100)];
    expect(pickBuildTargetId(sites)).toBe("small-extension");
  });

  it("prefers extension over road when ratios tie, then id order", () => {
    const tied = [site("road-a", "road", 50, 100), site("extension-b", "extension", 50, 100)];
    expect(pickBuildTargetId(tied)).toBe("extension-b");
    expect(pickBuildTargetId([site("extension-b", "extension", 50, 100), site("extension-a", "extension", 50, 100)])).toBe("extension-a");
  });

  it("returns the same shared target regardless of site order", () => {
    const sites = [site("road-2", "road", 100, 3000), site("extension-1", "extension", 200, 1000), site("road-1", "road", 20, 3000)];
    expect(pickBuildTargetId(sites)).toBe("extension-1");
    expect(pickBuildTargetId([...sites].reverse())).toBe("extension-1");
  });

  it("orders equal-progress roads from the source end instead of by id", () => {
    const controllerRoad = site("road-controller", "road", 0, 300, 25, 11);
    const sourceRoad = site("road-source", "road", 0, 300, 30, 35);
    const options = { sources: [{ pos: { x: 34, y: 39 } }], spawns: [{ pos: { x: 27, y: 32 } }] };

    // 无锚点保持旧的 id 顺序；提供锚点后从 source 端向外铺。
    expect(pickBuildTargetId([controllerRoad, sourceRoad])).toBe("road-controller");
    expect(pickBuildTargetId([controllerRoad, sourceRoad], options)).toBe("road-source");
  });

  it("finishes a partially built far site before an untouched near site", () => {
    const partial = site("road-partial", "road", 239, 300, 25, 11);
    const fresh = site("road-fresh", "road", 0, 300, 30, 35);
    const options = { sources: [{ pos: { x: 34, y: 39 } }], spawns: [{ pos: { x: 27, y: 32 } }] };

    expect(pickBuildTargetId([partial, fresh], options)).toBe("road-partial");
  });

  it("breaks a source-distance tie by spawn distance", () => {
    const fartherFromSpawn = site("road-a", "road", 0, 300, 35, 39);
    const nearerSpawn = site("road-b", "road", 0, 300, 34, 38);
    const options = { sources: [{ pos: { x: 34, y: 39 } }], spawns: [{ pos: { x: 27, y: 32 } }] };

    // 两者到 source 都是 1 格，spawn 更近的 (34,38) 优先。
    expect(pickBuildTargetId([fartherFromSpawn, nearerSpawn], options)).toBe("road-b");
  });

  it("returns undefined for no sites", () => {
    expect(pickBuildTargetId([])).toBeUndefined();
  });
});
