import { describe, expect, it } from "vitest";

import { pickMiningSource } from "../src/room/mining";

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
