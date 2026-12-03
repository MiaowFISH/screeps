import { describe, expect, it } from "vitest";

import { MAINTENANCE_PRIORITY_THRESHOLD, MAINTENANCE_STRUCTURE_THRESHOLD, pickRepairTarget } from "../src/room/maintenance";

interface Candidate {
  id: string;
  structureType: string;
  hits: number;
  hitsMax: number;
}

function rangeFrom(ranges: Record<string, number>) {
  return (target: Candidate) => ranges[target.id] ?? 10;
}

describe("pickRepairTarget", () => {
  it("repairs roads/containers before even more damaged owned structures", () => {
    const road: Candidate = { id: "road", structureType: STRUCTURE_ROAD, hits: 3000, hitsMax: 5000 };
    const spawn: Candidate = { id: "spawn", structureType: STRUCTURE_SPAWN, hits: 100, hitsMax: 1000 };

    expect(pickRepairTarget([spawn, road], rangeFrom({ road: 5, spawn: 1 }))).toBe(road);
  });

  it("picks the lowest hits ratio, then the nearest on a tie", () => {
    const worse: Candidate = { id: "worse", structureType: STRUCTURE_ROAD, hits: 2000, hitsMax: 5000 };
    const tiedFar: Candidate = { id: "tied-far", structureType: STRUCTURE_ROAD, hits: 2500, hitsMax: 5000 };
    const tiedNear: Candidate = { id: "tied-near", structureType: STRUCTURE_ROAD, hits: 2500, hitsMax: 5000 };

    expect(pickRepairTarget([tiedFar, tiedNear, worse], rangeFrom({ worse: 8, "tied-far": 6, "tied-near": 2 }))).toBe(worse);
    expect(pickRepairTarget([tiedFar, tiedNear], rangeFrom({ "tied-far": 6, "tied-near": 2 }))).toBe(tiedNear);
  });

  it("skips roads at the 80% threshold and repairs an owned structure below 90%", () => {
    const road80: Candidate = { id: "road-80", structureType: STRUCTURE_ROAD, hits: 4000, hitsMax: 5000 };
    const road90: Candidate = { id: "road-90", structureType: STRUCTURE_ROAD, hits: 4500, hitsMax: 5000 };
    const extension: Candidate = { id: "extension", structureType: STRUCTURE_EXTENSION, hits: 400, hitsMax: 500 };

    expect(pickRepairTarget([road80, road90, extension], () => 1)).toBe(extension);
  });

  it("skips walls and ramparts even when critically damaged", () => {
    const wall: Candidate = { id: "wall", structureType: STRUCTURE_WALL, hits: 1, hitsMax: 1_000_000 };
    const rampart: Candidate = { id: "rampart", structureType: STRUCTURE_RAMPART, hits: 1, hitsMax: 1_000_000 };

    expect(pickRepairTarget([wall, rampart], () => 1)).toBeUndefined();
  });

  it("ignores full-hp structures and returns undefined when nothing is damaged", () => {
    const road: Candidate = { id: "road", structureType: STRUCTURE_ROAD, hits: 5000, hitsMax: 5000 };
    const spawn: Candidate = { id: "spawn", structureType: STRUCTURE_SPAWN, hits: 5000, hitsMax: 5000 };

    expect(pickRepairTarget([road, spawn], () => 1)).toBeUndefined();
    expect(pickRepairTarget([], () => 1)).toBeUndefined();
  });

  it("uses the 90% boundary for owned structures and honors overrides", () => {
    const at90: Candidate = { id: "at-90", structureType: STRUCTURE_SPAWN, hits: 900, hitsMax: 1000 };
    const below90: Candidate = { id: "below-90", structureType: STRUCTURE_SPAWN, hits: 899, hitsMax: 1000 };

    expect(pickRepairTarget([at90], () => 1)).toBeUndefined();
    expect(pickRepairTarget([below90], () => 1)).toBe(below90);
    expect(pickRepairTarget([{ ...at90, hits: 700 }], () => 1, { structureThreshold: 0.6 })).toBeUndefined();
    expect(pickRepairTarget([at90], () => 1, { structureThreshold: 0.95 })).toBe(at90);
  });

  it("exposes the documented thresholds", () => {
    expect(MAINTENANCE_PRIORITY_THRESHOLD).toBe(0.8);
    expect(MAINTENANCE_STRUCTURE_THRESHOLD).toBe(0.9);
  });
});
