import { describe, expect, it } from "vitest";

import { pickEnergyTarget } from "../src/role/energy";

function target(id: string, structureType: string, freeCapacity: number) {
  return { id, structureType, store: { getFreeCapacity: () => freeCapacity } };
}

describe("pickEnergyTarget", () => {
  it("prefers spawn/extension over a closer storage", () => {
    const storage = target("storage", STRUCTURE_STORAGE, 1000);
    const extension = target("extension", STRUCTURE_EXTENSION, 50);

    expect(pickEnergyTarget([storage, extension], (candidate) => (candidate === storage ? 1 : 5))).toBe(extension);
  });

  it("falls back to storage when spawn/extension are full", () => {
    const fullExtension = target("extension", STRUCTURE_EXTENSION, 0);
    const storage = target("storage", STRUCTURE_STORAGE, 1000);

    expect(pickEnergyTarget([fullExtension, storage], () => 1)).toBe(storage);
  });

  it("skips a full storage when nothing has capacity", () => {
    expect(pickEnergyTarget([target("storage", STRUCTURE_STORAGE, 0)], () => 1)).toBeUndefined();
  });
});
