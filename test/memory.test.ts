import { describe, expect, it } from "vitest";

import { CURRENT_MEMORY_VERSION, findDeadCreepMemoryNames, migrateMemory } from "../src/memory";

function memoryWith(partial: Partial<Memory> = {}): Memory {
  return { creeps: {}, powerCreeps: {}, flags: {}, rooms: {}, spawns: {}, ...partial };
}

describe("migrateMemory", () => {
  it("treats missing version as 0 and upgrades to the current version", () => {
    const memory = memoryWith();

    expect(migrateMemory(memory)).toBe(CURRENT_MEMORY_VERSION);
    expect(memory.version).toBe(CURRENT_MEMORY_VERSION);
    expect(memory.config).toEqual({});
  });

  it("is idempotent and preserves existing config", () => {
    const memory = memoryWith({
      version: CURRENT_MEMORY_VERSION,
      config: { rooms: { W9N9: { enabled: false } } },
    });

    migrateMemory(memory);
    migrateMemory(memory);

    expect(memory.version).toBe(CURRENT_MEMORY_VERSION);
    expect(memory.config?.rooms?.W9N9).toEqual({ enabled: false });
  });

  it("does not touch existing creep memory fields", () => {
    const memory = memoryWith({ creeps: { Harvester1: { role: "Harvester", sourceId: "abc" } } });

    migrateMemory(memory);

    expect(memory.creeps.Harvester1).toEqual({ role: "Harvester", sourceId: "abc" });
  });
});

describe("findDeadCreepMemoryNames", () => {
  it("keeps spawning-creep memory when Game.creeps does not contain it (MMO behaviour)", () => {
    const dead = findDeadCreepMemoryNames(["Harvester1", "Harvester2"], new Set(["Harvester1"]), new Set(["Harvester2"]));

    expect(dead).toEqual([]);
  });

  it("keeps spawning memory when the engine also lists it in Game.creeps (private server behaviour)", () => {
    const dead = findDeadCreepMemoryNames(["Harvester1", "Harvester2"], new Set(["Harvester1", "Harvester2"]), new Set(["Harvester2"]));

    expect(dead).toEqual([]);
  });

  it("returns only names that are neither live nor spawning", () => {
    const dead = findDeadCreepMemoryNames(["Harvester1", "Dead1", "Dead2"], new Set(["Harvester1"]), new Set());

    expect(dead).toEqual(["Dead1", "Dead2"]);
  });

  it("returns an empty list when Memory.creeps is empty", () => {
    expect(findDeadCreepMemoryNames([], new Set(), new Set())).toEqual([]);
  });
});
