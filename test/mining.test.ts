import { describe, expect, it } from "vitest";

import { countSourceCrowd, pickMiningSource } from "../src/room/mining";
import { CreepRole } from "../src/types";

const creepPos = { x: 20, y: 20 };
const sources = [
  { id: "lower", pos: { x: 21, y: 20 } },
  { id: "upper", pos: { x: 15, y: 20 } },
];

describe("pickMiningSource", () => {
  it("prefers the source with the lower crowd/capacity ratio", () => {
    expect(pickMiningSource(creepPos, sources, { lower: 3, upper: 1 }, { lower: 2, upper: 0 })).toBe("upper");
  });

  it("compares ratios rather than raw crowd counts", () => {
    expect(pickMiningSource(creepPos, sources, { lower: 3, upper: 2 }, { lower: 2, upper: 1 })).toBe("upper");
  });

  it("breaks ratio ties by distance", () => {
    const nearby = [
      { id: "far", pos: { x: 30, y: 20 } },
      { id: "near", pos: { x: 21, y: 20 } },
    ];

    expect(pickMiningSource(creepPos, nearby, { far: 2, near: 2 }, { far: 0, near: 0 })).toBe("near");
  });

  it("excludes sources that are already full", () => {
    expect(pickMiningSource(creepPos, sources, { lower: 3, upper: 1 }, { lower: 1, upper: 1 })).toBe("lower");
  });

  it("falls back to the least crowded source when all are full", () => {
    expect(pickMiningSource(creepPos, sources, { lower: 3, upper: 1 }, { lower: 3, upper: 2 })).toBe("upper");
  });

  it("returns undefined when there are no sources", () => {
    expect(pickMiningSource(creepPos, [], {}, {})).toBeUndefined();
  });
});

describe("countSourceCrowd", () => {
  it("reserves a source for a harvester that is away delivering", () => {
    const crowd = countSourceCrowd([{ name: "Harvester1", pos: { x: 30, y: 30 }, memory: { role: CreepRole.HARVESTER, sourceId: "lower" } }], [], sources);

    expect(crowd).toEqual({ lower: 1, upper: 0 });
  });

  it("counts a bound harvester standing next to its own source only once", () => {
    const crowd = countSourceCrowd([{ name: "Harvester1", pos: { x: 21, y: 21 }, memory: { role: CreepRole.HARVESTER, sourceId: "lower" } }], [], sources);

    expect(crowd).toEqual({ lower: 1, upper: 0 });
  });

  it("still counts builders and upgraders by 8-neighborhood", () => {
    const crowd = countSourceCrowd(
      [
        { name: "Builder1", pos: { x: 22, y: 20 }, memory: { role: CreepRole.BUILDER } },
        { name: "Upgrader1", pos: { x: 15, y: 21 }, memory: { role: CreepRole.UPGRADER } },
        { name: "Builder2", pos: { x: 25, y: 25 }, memory: { role: CreepRole.BUILDER } },
      ],
      [],
      sources,
    );

    expect(crowd).toEqual({ lower: 1, upper: 1 });
  });

  it("counts spawning harvester memory against its source", () => {
    const crowd = countSourceCrowd([], [{ role: CreepRole.HARVESTER, sourceId: "upper" }], sources);

    expect(crowd).toEqual({ lower: 0, upper: 1 });
  });

  it("does not double count a spawning creep that also appears in Game.creeps", () => {
    const memory = { role: CreepRole.HARVESTER, sourceId: "upper" };
    const crowd = countSourceCrowd([{ name: "Harvester1", pos: { x: 15, y: 21 }, memory, spawning: true }], [memory], sources);

    expect(crowd).toEqual({ lower: 0, upper: 1 });
  });

  it("ignores the acting creep and unknown source ids", () => {
    const crowd = countSourceCrowd(
      [
        { name: "Builder1", pos: { x: 22, y: 20 }, memory: { role: CreepRole.BUILDER } },
        { name: "Harvester1", pos: { x: 21, y: 21 }, memory: { role: CreepRole.HARVESTER, sourceId: "lower" } },
        { name: "Builder2", pos: { x: 25, y: 25 }, memory: { role: CreepRole.BUILDER, sourceId: "gone" } },
      ],
      [],
      sources,
      "Builder1",
    );

    expect(crowd).toEqual({ lower: 1, upper: 0 });
  });
});
