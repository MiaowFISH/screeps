import { describe, expect, it } from "vitest";

import {
  collectBlockingConstructionSiteKeys,
  collectRoadKeys,
  countBodyParts,
  countMoveParts,
  countNonMoveParts,
  countTurns,
  creepTileCost,
  expandWaypoints,
  isWalkableConstructionSiteType,
  linePoints,
  movementTileCost,
  pathCost,
  pathRemainder,
  pickEscapeDirection,
  ROAD_TIE_BREAK_DISCOUNT,
  straightenPath,
  straightenWaypoints,
  tileTimeCost,
  updateStuckMemory,
} from "../src/utils/path";

function chainCost(
  points: ReadonlyArray<{ x: number; y: number }>,
  moveParts: number,
  kindAt: (point: { x: number; y: number }) => "road" | "plain" | "swamp",
): number {
  // PathFinder 的 cost 不含起点；这里同样只累加实际移动经过的格。
  return pathCost(points.slice(1), (point) => tileTimeCost(moveParts, kindAt(point)));
}

function matrixChainCost(
  points: ReadonlyArray<{ x: number; y: number }>,
  moveParts: number,
  kindAt: (point: { x: number; y: number }) => "road" | "plain" | "swamp",
): number {
  return pathCost(points.slice(1), (point) => movementTileCost(moveParts, kindAt(point)));
}

function roadDetourKindAt(point: { x: number; y: number }): "road" | "plain" | "swamp" {
  if (point.y === 1) return "road";
  if (point.x >= 1 && point.x <= 2 && point.y === 0) return "swamp";
  return "plain";
}

function swampCornerKindAt(point: { x: number; y: number }): "road" | "plain" | "swamp" {
  if (point.x === 1 && point.y === 1) return "swamp";
  if (point.x === 2 && point.y === 2) return "plain";
  return "road";
}

describe("countMoveParts / countNonMoveParts / countBodyParts", () => {
  it("counts MOVE parts in both body constant and creep.body shapes", () => {
    expect(countMoveParts(["work", "carry", "move", "move"])).toBe(2);
    expect(countMoveParts([{ type: "move" }, { type: "work" }])).toBe(1);
    expect(countMoveParts([])).toBe(0);
  });

  it("counts every non-MOVE part as fatigue-generating", () => {
    expect(countNonMoveParts(["work", "carry", "move", "move"])).toBe(2);
    expect(countNonMoveParts([{ type: "move" }, { type: "work" }])).toBe(1);
    expect(countNonMoveParts([])).toBe(0);
  });

  it("returns both counts from a single pass", () => {
    expect(countBodyParts(["work", "carry", "move"])).toEqual({ moveParts: 1, nonMoveParts: 2 });
    expect(countBodyParts([{ type: "move" }, { type: "work" }])).toEqual({ moveParts: 1, nonMoveParts: 1 });
    expect(countBodyParts([])).toEqual({ moveParts: 0, nonMoveParts: 0 });
  });
});

describe("tileTimeCost", () => {
  it("scales by the creep's MOVE parts with a backward-compatible single non-MOVE default", () => {
    expect([tileTimeCost(1, "road"), tileTimeCost(1, "plain"), tileTimeCost(1, "swamp")]).toEqual([2, 2, 10]);
    // 2 MOVE / 1 非 MOVE：road/plain 都是 1 tick，swamp 需要 ceil(10/4)=3 tick。
    expect([tileTimeCost(2, "road"), tileTimeCost(2, "plain"), tileTimeCost(2, "swamp")]).toEqual([4, 4, 12]);
    expect([tileTimeCost(5, "road"), tileTimeCost(5, "plain"), tileTimeCost(5, "swamp")]).toEqual([10, 10, 10]);
  });

  it("accounts for all non-MOVE parts (4W/4C/4M)", () => {
    // 8 非 MOVE / 4 MOVE：road 1 tick、plain 2 tick、swamp 10 tick。
    expect([tileTimeCost(4, "road", 8), tileTimeCost(4, "plain", 8), tileTimeCost(4, "swamp", 8)]).toEqual([8, 16, 80]);
  });

  it("reflects a poor MOVE ratio that the old max(2m, fatigue) model hid", () => {
    // 6 非 MOVE / 1 MOVE：road 3 tick、plain 6 tick、swamp 30 tick；旧模型只有 1 tick。
    expect([tileTimeCost(1, "road", 6), tileTimeCost(1, "plain", 6), tileTimeCost(1, "swamp", 6)]).toEqual([6, 12, 60]);
  });

  it("treats a body without non-MOVE parts as one tick on every terrain", () => {
    expect([tileTimeCost(1, "road", 0), tileTimeCost(1, "plain", 0), tileTimeCost(1, "swamp", 0)]).toEqual([2, 2, 2]);
  });
});

describe("matrix road tie-break", () => {
  it("discounts road by exactly one matrix point without changing tile time", () => {
    expect(tileTimeCost(2, "road")).toBe(4);
    expect(movementTileCost(2, "road")).toBe(3);
    expect(movementTileCost(2, "plain")).toBe(4);
    expect(movementTileCost(2, "road")).toBe(Math.max(1, tileTimeCost(2, "road") - ROAD_TIE_BREAK_DISCOUNT));
  });

  it("applies the body's non-MOVE parts to matrix terrain costs", () => {
    // 4W/4C/4M：road 8-1=7，plain 16，swamp 80。
    expect(movementTileCost(4, "road", 8)).toBe(7);
    expect(movementTileCost(4, "plain", 8)).toBe(16);
    expect(movementTileCost(4, "swamp", 8)).toBe(80);
    // 6 非 MOVE / 1 MOVE：poor ratio 在矩阵里同样体现。
    expect(movementTileCost(1, "plain", 6)).toBe(12);
    expect(movementTileCost(1, "swamp", 6)).toBe(60);
  });

  it("makes an equal-travel-time road path cheaper than the plain path", () => {
    const path = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 3, y: 0 },
    ];

    expect(matrixChainCost(path, 2, () => "road")).toBe(9);
    expect(matrixChainCost(path, 2, () => "plain")).toBe(12);
    expect(matrixChainCost(path, 2, () => "road")).toBeLessThan(matrixChainCost(path, 2, () => "plain"));
  });

  it("does not let a road detour beat a much shorter plain route", () => {
    const directPlain = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
    ];
    const longRoadDetour = [
      { x: 0, y: 0 },
      { x: 0, y: 1 },
      { x: 1, y: 1 },
      { x: 2, y: 1 },
      { x: 3, y: 1 },
      { x: 4, y: 1 },
      { x: 5, y: 1 },
    ];

    expect(matrixChainCost(longRoadDetour, 2, () => "road")).toBe(18);
    expect(matrixChainCost(directPlain, 2, () => "plain")).toBe(8);
    expect(matrixChainCost(directPlain, 2, () => "plain")).toBeLessThan(matrixChainCost(longRoadDetour, 2, () => "road"));
  });
});

describe("pathRemainder", () => {
  const path = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 1 },
  ];

  it("returns the cached path from the creep's current tile", () => {
    expect(pathRemainder(path, { x: 1, y: 0 })).toEqual([
      { x: 1, y: 0 },
      { x: 2, y: 1 },
    ]);
    expect(pathRemainder(path, { x: 0, y: 0 })).toEqual(path);
  });

  it("returns undefined when the creep was pushed off the path", () => {
    expect(pathRemainder(path, { x: 9, y: 9 })).toBeUndefined();
  });
});

describe("creepTileCost", () => {
  it("keeps both creep tiers below plain and never treats a creep as a wall", () => {
    expect(creepTileCost(4)).toBeLessThan(255);
    expect(creepTileCost(0)).toBeLessThan(255);
    expect(creepTileCost(4)).toBeLessThanOrEqual(creepTileCost(0));

    // 直穿一个 creep 的单格成本必须低于绕一格 plain 的额外成本。
    const plainCost = tileTimeCost(1, "plain");
    expect(creepTileCost(4)).toBeLessThan(plainCost);
    expect(creepTileCost(0)).toBeLessThan(plainCost);
  });
});

describe("road preference by total travel time", () => {
  const direct = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
    { x: 3, y: 0 },
  ];
  const detour = [
    { x: 0, y: 0 },
    { x: 0, y: 1 },
    { x: 1, y: 1 },
    { x: 2, y: 1 },
    { x: 3, y: 1 },
    { x: 3, y: 0 },
  ];

  it("chooses a longer road detour when it takes fewer ticks than cutting through swamp", () => {
    // 1 MOVE（1 tick = 2 单位）：直穿 10+10+2=22，绕 road 2+2+2+2+2=10。
    expect(chainCost(direct, 1, roadDetourKindAt)).toBe(22);
    expect(chainCost(detour, 1, roadDetourKindAt)).toBe(10);
    expect(chainCost(detour, 1, roadDetourKindAt) < chainCost(direct, 1, roadDetourKindAt)).toBe(true);
  });

  it("prefers the shorter direct line for a high-MOVE creep when swamp no longer slows it", () => {
    // 5 MOVE: 每格都是 10，直穿 3 格必然比 5 格的绕行便宜。
    expect(chainCost(direct, 5, roadDetourKindAt)).toBe(30);
    expect(chainCost(detour, 5, roadDetourKindAt)).toBe(50);
  });
});

describe("linePoints", () => {
  it("includes both endpoints and moves at most one tile per step", () => {
    const points = linePoints({ x: 2, y: 2 }, { x: 6, y: 5 });

    expect(points[0]).toEqual({ x: 2, y: 2 });
    expect(points.at(-1)).toEqual({ x: 6, y: 5 });
    for (let index = 1; index < points.length; index += 1) {
      expect(Math.max(Math.abs(points[index].x - points[index - 1].x), Math.abs(points[index].y - points[index - 1].y))).toBe(1);
    }
  });

  it("uses one diagonal run plus one straight run for a shallow slope", () => {
    const points = linePoints({ x: 0, y: 0 }, { x: 3, y: 6 });

    expect(points).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 1 },
      { x: 2, y: 2 },
      { x: 3, y: 3 },
      { x: 3, y: 4 },
      { x: 3, y: 5 },
      { x: 3, y: 6 },
    ]);
    expect(countTurns(points)).toBe(1);
  });
});

describe("stuck detection", () => {
  it("counts consecutive zero-fatigue ticks on the same tile", () => {
    const previous = { x: 5, y: 5, ticks: 2, attempts: 1 };

    expect(updateStuckMemory(previous, { x: 5, y: 5 }, 0)).toEqual({ x: 5, y: 5, ticks: 3, attempts: 1 });
    expect(updateStuckMemory(previous, { x: 5, y: 6 }, 0).ticks).toBe(0);
    expect(updateStuckMemory(previous, { x: 5, y: 5 }, 4).ticks).toBe(0);
  });

  it("picks a random walkable neighbour and reports none when boxed in", () => {
    expect(
      pickEscapeDirection(
        { x: 5, y: 5 },
        () => true,
        undefined,
        () => 0,
      ),
    ).toBe(1);
    expect(
      pickEscapeDirection(
        { x: 5, y: 5 },
        () => true,
        undefined,
        () => 0.99,
      ),
    ).toBe(8);
    expect(pickEscapeDirection({ x: 5, y: 5 }, () => false)).toBeUndefined();
  });

  it("prefers a diagonal step toward the goal", () => {
    expect(pickEscapeDirection({ x: 5, y: 5 }, () => true, { x: 10, y: 10 })).toBe(4);
    // 两个方向都能缩短 Chebyshev 时，斜向步的曼哈顿距离更小。
    expect(pickEscapeDirection({ x: 5, y: 5 }, () => true, { x: 10, y: 7 })).toBe(4);
  });

  it("falls back to random walkable neighbours when the diagonal is occupied", () => {
    const occupied = new Set(["6,6"]);
    expect(
      pickEscapeDirection(
        { x: 5, y: 5 },
        (point) => !occupied.has(`${point.x},${point.y}`),
        { x: 10, y: 10 },
        () => 0,
      ),
    ).toBe(1);
  });
});

describe("straightenWaypoints / straightenPath", () => {
  const staircase = [
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 1, y: 1 },
    { x: 2, y: 1 },
    { x: 2, y: 2 },
    { x: 3, y: 2 },
    { x: 3, y: 3 },
  ];

  it("removes staircase turns without increasing cost", () => {
    const waypoints = straightenWaypoints(
      staircase,
      () => true,
      () => 1,
    );

    expect(waypoints).toEqual([
      { x: 0, y: 0 },
      { x: 3, y: 3 },
    ]);
    const path = straightenPath(
      staircase,
      () => true,
      () => 1,
      (x, y) => ({ x, y }),
    );
    expect(countTurns(staircase)).toBeGreaterThan(0);
    expect(countTurns(path)).toBe(0);
    expect(pathCost(path, () => 1)).toBeLessThanOrEqual(pathCost(staircase, () => 1));
  });

  it("prefers fewer turns when every shortcut has the same cost", () => {
    const path = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 2, y: 2 },
    ];

    const waypoints = straightenWaypoints(
      path,
      () => true,
      () => 0,
    );

    expect(waypoints).toEqual([
      { x: 0, y: 0 },
      { x: 2, y: 2 },
    ]);
    expect(countTurns(expandWaypoints(waypoints, (x, y) => ({ x, y })))).toBe(0);
  });

  it("does not shortcut through a 255 tile", () => {
    const blocked = new Set(["2,2"]);
    const waypoints = straightenWaypoints(
      staircase,
      (point) => !blocked.has(`${point.x},${point.y}`),
      () => 1,
    );

    expect(waypoints.length).toBeGreaterThan(2);
    const path = straightenPath(
      staircase,
      (point) => !blocked.has(`${point.x},${point.y}`),
      () => 1,
      (x, y) => ({ x, y }),
    );
    expect(path.some((point) => point.x === 2 && point.y === 2)).toBe(false);
  });

  it("keeps a road path when cutting the corner would enter swamp", () => {
    const roadPath = [
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 2, y: 2 },
    ];
    const kindAt = swampCornerKindAt;

    const waypoints = straightenWaypoints(
      roadPath,
      () => true,
      (point) => tileTimeCost(1, kindAt(point)),
    );
    const path = expandWaypoints(waypoints, (x, y) => ({ x, y }));

    // 直线 (0,0)->(2,2) 会穿过 (1,1) 沼泽（10 单位），成本高于原路，不允许为拉直绕进沼泽。
    expect(path.some((point) => point.x === 1 && point.y === 1)).toBe(false);
    expect(pathCost(path, (point) => tileTimeCost(1, kindAt(point)))).toBeLessThanOrEqual(pathCost(roadPath, (point) => tileTimeCost(1, kindAt(point))));
  });
});

describe("expandWaypoints", () => {
  it("turns waypoints into a contiguous 8-direction path", () => {
    const path = expandWaypoints(
      [
        { x: 0, y: 0 },
        { x: 2, y: 0 },
        { x: 2, y: 2 },
      ],
      (x, y) => ({ x, y }),
    );

    expect(path).toEqual([
      { x: 0, y: 0 },
      { x: 1, y: 0 },
      { x: 2, y: 0 },
      { x: 2, y: 1 },
      { x: 2, y: 2 },
    ]);
  });
});

describe("construction site walkability", () => {
  it("matches the built walkable structure set", () => {
    for (const type of ["road", "container", "rampart", "extractor"]) {
      expect(isWalkableConstructionSiteType(type)).toBe(true);
    }
    for (const type of ["extension", "tower", "spawn", "storage", "constructedWall", "lab"]) {
      expect(isWalkableConstructionSiteType(type)).toBe(false);
    }
  });

  it("only collects sites that block after completion", () => {
    const keys = collectBlockingConstructionSiteKeys([
      { structureType: "road", pos: { x: 1, y: 1 } },
      { structureType: "container", pos: { x: 2, y: 2 } },
      { structureType: "rampart", pos: { x: 3, y: 3 } },
      { structureType: "extractor", pos: { x: 4, y: 4 } },
      { structureType: "extension", pos: { x: 5, y: 5 } },
      { structureType: "tower", pos: { x: 6, y: 6 } },
      { structureType: "spawn", pos: { x: 7, y: 7 } },
      { structureType: "storage", pos: { x: 8, y: 8 } },
    ]);

    expect([...keys]).toEqual(["5,5", "6,6", "7,7", "8,8"]);
  });
});

describe("collectRoadKeys", () => {
  it("only counts built roads, not other walkable structures", () => {
    const keys = collectRoadKeys([
      { structureType: "road", pos: { x: 1, y: 1 } },
      { structureType: "container", pos: { x: 2, y: 2 } },
      { structureType: "constructedWall", pos: { x: 3, y: 3 } },
    ]);

    expect([...keys]).toEqual(["1,1"]);
  });
});
