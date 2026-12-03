import { describe, expect, it } from "vitest";

import { isWorking } from "../src/role/energy";
import { pickHarvesterSource } from "../src/role/harvester";

describe("isWorking", () => {
  it("does not start working with partial energy", () => {
    expect(isWorking(false, 0, 50)).toBe(false);
    expect(isWorking(false, 2, 48)).toBe(false);
  });

  it("starts working when the store is full", () => {
    expect(isWorking(false, 50, 0)).toBe(true);
  });

  it("keeps working while any energy remains", () => {
    expect(isWorking(true, 2, 48)).toBe(true);
  });

  it("stops working at exactly zero", () => {
    expect(isWorking(true, 0, 50)).toBe(false);
  });
});

describe("pickHarvesterSource", () => {
  const choices = [
    { id: "near", work: 4, energy: 3000, range: 1, openSpots: 2 },
    { id: "far", work: 1, energy: 3000, range: 8, openSpots: 2 },
  ];

  it("balances by assigned WORK parts instead of distance", () => {
    expect(pickHarvesterSource(choices)).toBe("far");
  });

  it("breaks a WORK tie by distance", () => {
    const tie = [
      { id: "near", work: 2, energy: 3000, range: 1, openSpots: 2 },
      { id: "far", work: 2, energy: 3000, range: 8, openSpots: 2 },
    ];

    expect(pickHarvesterSource(tie)).toBe("near");
  });

  it("skips depleted sources when requiring energy", () => {
    expect(pickHarvesterSource([{ id: "empty", work: 0, energy: 0, range: 1, openSpots: 2 }, ...choices], { requireEnergy: true })).toBe("far");
  });

  it("skips sources without a free mining spot when required", () => {
    expect(pickHarvesterSource([{ id: "full", work: 0, energy: 3000, range: 1, openSpots: 0 }, ...choices], { requireOpenSpot: true })).toBe("far");
  });

  it("returns undefined when no source satisfies the requirements", () => {
    expect(pickHarvesterSource([{ id: "empty", work: 0, energy: 0, range: 1, openSpots: 0 }], { requireEnergy: true, requireOpenSpot: true })).toBeUndefined();
  });
});
