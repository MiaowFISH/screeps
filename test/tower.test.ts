import { describe, expect, it } from "vitest";

import { pickRepairTarget } from "../src/room/tower";

describe("pickRepairTarget", () => {
  it("picks the structure with the lowest hits ratio", () => {
    const structures = [
      { id: "healthy", hits: 100, hitsMax: 100 },
      { id: "half", hits: 50, hitsMax: 100 },
      { id: "critical", hits: 10, hitsMax: 100 },
      { id: "mostly", hits: 90, hitsMax: 100 },
    ];

    expect(pickRepairTarget(structures)?.id).toBe("critical");
  });

  it("ignores undamaged structures and returns undefined when all are full", () => {
    expect(pickRepairTarget([{ id: "a", hits: 100, hitsMax: 100 }])).toBeUndefined();
    expect(pickRepairTarget([])).toBeUndefined();
  });

  it("compares ratios, not absolute hits", () => {
    const structures = [
      { id: "big", hits: 1000, hitsMax: 5000 },
      { id: "small", hits: 200, hitsMax: 500 },
    ];

    expect(pickRepairTarget(structures)?.id).toBe("big");
  });
});
