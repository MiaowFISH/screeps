import { describe, expect, it } from "vitest";

import { type RoleCounts, countRoles, getRoleTargets, pickIdleSpawn, pickLeastOccupiedSourceId, pickRole } from "../src/room/spawn";
import { CreepRole } from "../src/types";

function zeroCounts(): RoleCounts {
  return {
    [CreepRole.HARVESTER]: 0,
    [CreepRole.BUILDER]: 0,
    [CreepRole.UPGRADER]: 0,
  };
}

describe("getRoleTargets", () => {
  it("uses early-game targets below 300 capacity", () => {
    expect(getRoleTargets(299)).toEqual({ harvester: 2, builder: 1, upgrader: 1 });
  });

  it("uses max targets at 300 capacity and above", () => {
    expect(getRoleTargets(300)).toEqual({ harvester: 3, builder: 2, upgrader: 2 });
    expect(getRoleTargets(550)).toEqual({ harvester: 3, builder: 2, upgrader: 2 });
  });
});

describe("countRoles", () => {
  it("counts the three known roles and ignores unknown ones", () => {
    const counts = countRoles([
      { role: CreepRole.HARVESTER },
      { role: CreepRole.HARVESTER },
      { role: CreepRole.BUILDER },
      { role: CreepRole.UPGRADER },
      { role: "Scout" },
      {},
    ]);

    expect(counts).toEqual({
      [CreepRole.HARVESTER]: 2,
      [CreepRole.BUILDER]: 1,
      [CreepRole.UPGRADER]: 1,
    });
  });
});

describe("pickRole", () => {
  it("fills harvesters before builders and upgraders", () => {
    const targets = { harvester: 2, builder: 1, upgrader: 1 };

    expect(pickRole(zeroCounts(), targets)).toBe(CreepRole.HARVESTER);
    expect(pickRole({ ...zeroCounts(), [CreepRole.HARVESTER]: 2 }, targets)).toBe(CreepRole.BUILDER);
    expect(pickRole({ ...zeroCounts(), [CreepRole.HARVESTER]: 2, [CreepRole.BUILDER]: 1 }, targets)).toBe(CreepRole.UPGRADER);
    expect(pickRole({ ...zeroCounts(), [CreepRole.HARVESTER]: 2, [CreepRole.BUILDER]: 1, [CreepRole.UPGRADER]: 1 }, targets)).toBeUndefined();
  });
});

describe("pickIdleSpawn", () => {
  it("returns the first spawn that is not spawning", () => {
    const spawns = [
      { name: "Spawn1", spawning: { name: "Harvester1" } },
      { name: "Spawn2", spawning: null },
      { name: "Spawn3", spawning: null },
    ];

    expect(pickIdleSpawn(spawns)?.name).toBe("Spawn2");
  });

  it("returns undefined when every spawn is busy or none exist", () => {
    expect(pickIdleSpawn([{ spawning: { name: "Harvester1" } }])).toBeUndefined();
    expect(pickIdleSpawn([])).toBeUndefined();
  });
});

describe("pickLeastOccupiedSourceId", () => {
  it("picks the source with the fewest assigned harvesters", () => {
    const sources = [{ id: "a" }, { id: "b" }];
    const creeps = [
      { role: CreepRole.HARVESTER, sourceId: "a" },
      { role: CreepRole.HARVESTER, sourceId: "a" },
      { role: CreepRole.HARVESTER, sourceId: "b" },
    ];

    expect(pickLeastOccupiedSourceId(sources, creeps)).toBe("b");
  });

  it("ignores non-harvesters and keeps the first source on a tie", () => {
    const sources = [{ id: "a" }, { id: "b" }];
    const creeps = [
      { role: CreepRole.BUILDER, sourceId: "a" },
      { role: CreepRole.UPGRADER, sourceId: "b" },
    ];

    expect(pickLeastOccupiedSourceId(sources, creeps)).toBe("a");
  });

  it("returns undefined for a room without sources", () => {
    expect(pickLeastOccupiedSourceId([], [])).toBeUndefined();
  });
});
