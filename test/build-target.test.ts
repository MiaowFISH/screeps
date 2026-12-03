import { describe, expect, it } from "vitest";

import { pickBuildTargetId, type BuildTargetSite } from "../src/room/build";

function site(id: string, structureType: string, progress: number, progressTotal: number): BuildTargetSite {
  return { id, structureType, progress, progressTotal };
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

  it("returns undefined for no sites", () => {
    expect(pickBuildTargetId([])).toBeUndefined();
  });
});
