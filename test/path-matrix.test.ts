import { afterEach, describe, expect, it, vi } from "vitest";

import { buildMovementMatrix, movementTileCost, tileTimeCost } from "../src/utils/path";

class FakeCostMatrix {
  private readonly costs = new Map<string, number>();

  set(x: number, y: number, value: number): void {
    this.costs.set(`${x},${y}`, value);
  }

  get(x: number, y: number): number {
    return this.costs.get(`${x},${y}`) ?? 0;
  }
}

const FIND_STRUCTURES = 101;
const FIND_CONSTRUCTION_SITES = 102;
const FIND_SOURCES = 103;
const FIND_MINERALS = 104;

function makeRoom(name: string): Room {
  const road = { structureType: "road", pos: { x: 1, y: 0 } };
  return {
    name,
    controller: undefined,
    getTerrain: () => ({ get: () => 0 }),
    find: (type: number) => (type === FIND_STRUCTURES ? [road] : []),
  } as unknown as Room;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("buildMovementMatrix road tie-break", () => {
  it("uses the discounted road cost while plain keeps its real time", () => {
    vi.stubGlobal("Game", { time: 1000, creeps: {} });
    vi.stubGlobal("PathFinder", { CostMatrix: FakeCostMatrix });
    vi.stubGlobal("FIND_STRUCTURES", FIND_STRUCTURES);
    vi.stubGlobal("FIND_CONSTRUCTION_SITES", FIND_CONSTRUCTION_SITES);
    vi.stubGlobal("FIND_SOURCES", FIND_SOURCES);
    vi.stubGlobal("FIND_MINERALS", FIND_MINERALS);

    const matrix = buildMovementMatrix(makeRoom("W1N1"), 2);

    expect(tileTimeCost(2, "road")).toBe(4);
    expect(matrix.get(1, 0)).toBe(movementTileCost(2, "road"));
    expect(matrix.get(1, 0)).toBe(3);
    expect(matrix.get(2, 0)).toBe(4);
    expect(matrix.get(1, 0)).toBeLessThan(matrix.get(2, 0));
  });
});
