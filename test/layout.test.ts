import { describe, expect, it } from "vitest";

import { buildLayoutKeySet, diamondLattice, isAdjacentToKeySet, isWithinDistance, mergeCorridorPaths, nodePairs, type LayoutPath } from "../src/room/layout";

describe("nodePairs", () => {
  it("pairs every node with every later node", () => {
    expect(nodePairs(["spawn", "source", "controller"])).toEqual([
      ["spawn", "source"],
      ["spawn", "controller"],
      ["source", "controller"],
    ]);
  });
});

describe("mergeCorridorPaths", () => {
  it("skips incomplete paths, dedupes crossings and excludes endpoints", () => {
    const paths: LayoutPath[] = [
      {
        path: [
          { x: 11, y: 10 },
          { x: 12, y: 10 },
        ],
        cost: 2,
        incomplete: false,
      },
      {
        path: [
          { x: 12, y: 10 },
          { x: 13, y: 10 },
        ],
        cost: 2,
        incomplete: false,
      },
      { path: [{ x: 5, y: 5 }], cost: 1, incomplete: true },
    ];

    const skeleton = mergeCorridorPaths(paths, [{ x: 11, y: 10 }], { x: 20, y: 20 });

    expect(skeleton).toEqual([
      { x: 12, y: 10 },
      { x: 13, y: 10 },
    ]);
  });

  it("orders cells by Chebyshev distance from spawn, then y and x", () => {
    const paths: LayoutPath[] = [
      {
        path: [
          { x: 30, y: 30 },
          { x: 21, y: 20 },
          { x: 21, y: 19 },
        ],
        cost: 3,
        incomplete: false,
      },
    ];

    expect(mergeCorridorPaths(paths, [], { x: 20, y: 20 })).toEqual([
      { x: 21, y: 19 },
      { x: 21, y: 20 },
      { x: 30, y: 30 },
    ]);
  });

  it("merges two diagonals into an X with a single shared centre", () => {
    const paths: LayoutPath[] = [
      {
        path: [
          { x: 1, y: 1 },
          { x: 2, y: 2 },
          { x: 3, y: 3 },
        ],
        cost: 3,
        incomplete: false,
      },
      {
        path: [
          { x: 3, y: 1 },
          { x: 2, y: 2 },
          { x: 1, y: 3 },
        ],
        cost: 3,
        incomplete: false,
      },
    ];

    const skeleton = mergeCorridorPaths(paths, [{ x: 2, y: 2 }], { x: 2, y: 2 });

    // 中心是节点（endpoint），不铺 road；四个臂都保留，且没有重复格。
    expect(skeleton.filter((cell) => cell.x === 2 && cell.y === 2)).toHaveLength(0);
    expect(skeleton).toHaveLength(4);
    expect(buildLayoutKeySet(skeleton)).toEqual(new Set(["1,1", "3,3", "3,1", "1,3"]));
  });
});

describe("isAdjacentToKeySet", () => {
  it("treats all eight neighbours as adjacent, but not the cell itself", () => {
    const keys = new Set(["10,10"]);

    expect(isAdjacentToKeySet({ x: 9, y: 9 }, keys)).toBe(true);
    expect(isAdjacentToKeySet({ x: 11, y: 10 }, keys)).toBe(true);
    expect(isAdjacentToKeySet({ x: 10, y: 10 }, keys)).toBe(false);
    expect(isAdjacentToKeySet({ x: 12, y: 10 }, keys)).toBe(false);
  });
});

describe("isWithinDistance", () => {
  it("uses Chebyshev distance, including diagonals", () => {
    const targets = [{ x: 10, y: 10 }];

    expect(isWithinDistance({ x: 13, y: 10 }, targets, 3)).toBe(true);
    expect(isWithinDistance({ x: 13, y: 13 }, targets, 3)).toBe(true);
    expect(isWithinDistance({ x: 14, y: 10 }, targets, 3)).toBe(false);
  });
});

describe("diamondLattice", () => {
  it("builds two families of 45-degree lines clipped to a diamond radius", () => {
    const cells = diamondLattice({ x: 20, y: 20 }, 6, 6, 3);

    expect(cells).not.toContainEqual({ x: 20, y: 20 });
    expect(cells.length).toBeGreaterThan(20);
    for (const cell of cells) {
      const dx = cell.x - 20;
      const dy = cell.y - 20;
      expect(Math.abs(dx) / 6 + Math.abs(dy) / 6).toBeLessThanOrEqual(1);
      expect((dx - dy) % 3 === 0 || (dx + dy) % 3 === 0).toBe(true);
    }
  });

  it("elongates along the long axis when the two radii differ", () => {
    const cells = diamondLattice({ x: 20, y: 20 }, 9, 6, 3);

    expect(Math.min(...cells.map((cell) => cell.x))).toBe(11);
    expect(Math.max(...cells.map((cell) => cell.x))).toBe(29);
    expect(Math.min(...cells.map((cell) => cell.y))).toBe(14);
    expect(Math.max(...cells.map((cell) => cell.y))).toBe(26);
  });

  it("intersects both diagonal families at degree-four cells", () => {
    const keys = buildLayoutKeySet(diamondLattice({ x: 20, y: 20 }, 6, 6, 3));

    // (3,0) 同时落在 x-y=3 与 x+y=3 两条线上，是菱形网格的交叉口。
    expect(keys.has("23,20")).toBe(true);
  });

  it("merges extra lattice cells, dedupes and still excludes endpoints", () => {
    const paths: LayoutPath[] = [{ path: [{ x: 12, y: 10 }], cost: 1, incomplete: false }];
    const skeleton = mergeCorridorPaths(paths, [{ x: 11, y: 11 }], { x: 12, y: 10 }, [
      { x: 12, y: 10 },
      { x: 11, y: 9 },
      { x: 11, y: 9 },
      { x: 11, y: 11 },
    ]);

    expect(skeleton).toEqual([
      { x: 12, y: 10 },
      { x: 11, y: 9 },
    ]);
  });
});
