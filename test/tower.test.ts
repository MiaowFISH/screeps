import { describe, expect, it } from "vitest";

import { TOWER_REPAIR_MIN_ENERGY, chooseTowerAction, pickRepairTarget } from "../src/room/tower";

describe("chooseTowerAction", () => {
  it("always attacks when a hostile exists", () => {
    expect(chooseTowerAction(0, true, true)).toBe("attack");
    expect(chooseTowerAction(1000, true, false)).toBe("attack");
  });

  it("repairs only at or above the energy floor", () => {
    expect(chooseTowerAction(TOWER_REPAIR_MIN_ENERGY - 1, false, true)).toBe("idle");
    expect(chooseTowerAction(TOWER_REPAIR_MIN_ENERGY, false, true)).toBe("repair");
    expect(chooseTowerAction(1000, false, true)).toBe("repair");
  });

  it("idles without a repair target", () => {
    expect(chooseTowerAction(1000, false, false)).toBe("idle");
  });
});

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
