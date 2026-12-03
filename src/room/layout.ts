import type { PathPoint } from "../utils/path.js";

/** 布局节点（spawn/source/controller）的最小坐标契约；与 build 的 Coord 结构兼容。 */
export interface LayoutPoint {
  x: number;
  y: number;
}

export interface LayoutPath {
  path: readonly LayoutPoint[];
  cost: number;
  incomplete: boolean;
}

/** 所有节点两两配对；顺序稳定，后续按 spawn 距离排序不依赖输入顺序。 */
export function nodePairs<T>(nodes: readonly T[]): Array<[T, T]> {
  const pairs: Array<[T, T]> = [];
  for (let first = 0; first < nodes.length; first += 1) {
    for (let second = first + 1; second < nodes.length; second += 1) {
      pairs.push([nodes[first], nodes[second]]);
    }
  }
  return pairs;
}

export function layoutKey(point: PathPoint): string {
  return `${point.x},${point.y}`;
}

export function buildLayoutKeySet(points: readonly PathPoint[]): Set<string> {
  const keys = new Set<string>();
  for (const point of points) keys.add(layoutKey(point));
  return keys;
}

function chebyshev(a: PathPoint, b: PathPoint): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

/**
 * 走廊骨架：所有节点对路径的并集。
 * - 跳过 incomplete 路径（否则会把不可达区域也铺成 road）；
 * - 排除端点（spawn/source/controller 所在格不可铺）；
 * - 去重后按「离 spawn 的 Chebyshev 距离升序、再 y,x」排序：
 *   建筑选址从中心向外扩散；road 已改由玩家手动创建。
 */
export function mergeCorridorPaths(
  paths: readonly LayoutPath[],
  endpoints: readonly LayoutPoint[],
  spawn: LayoutPoint,
  extraCells: readonly LayoutPoint[] = [],
): LayoutPoint[] {
  const endpointKeys = buildLayoutKeySet(endpoints);
  const seen = new Set<string>();
  const cells: LayoutPoint[] = [];

  for (const path of paths) {
    if (path.incomplete) continue;
    for (const point of path.path) {
      const key = layoutKey(point);
      if (seen.has(key) || endpointKeys.has(key)) continue;
      seen.add(key);
      cells.push(point);
    }
  }

  for (const point of extraCells) {
    const key = layoutKey(point);
    if (seen.has(key) || endpointKeys.has(key)) continue;
    seen.add(key);
    cells.push(point);
  }

  cells.sort((a, b) => chebyshev(a, spawn) - chebyshev(b, spawn) || a.y - b.y || a.x - b.x);
  return cells;
}

/** 8 邻域是否接触给定 key 集合；用于「建筑与 road 交错」的选址打分。 */
export function isAdjacentToKeySet(point: PathPoint, keys: ReadonlySet<string>): boolean {
  for (let dy = -1; dy <= 1; dy += 1) {
    for (let dx = -1; dx <= 1; dx += 1) {
      if ((dx !== 0 || dy !== 0) && keys.has(layoutKey({ x: point.x + dx, y: point.y + dy }))) return true;
    }
  }
  return false;
}

/**
 * 45° 菱形网格：两组斜线 x-y ≡ 0 与 x+y ≡ 0 (mod step)，裁剪到缩放菱形内。
 * 参考 W22N18 的斜向编织路网（71% 对角边、大量 4 度路口），但只覆盖 spawn 周边核心区，
 * 避免低 RCL 阶段把 2500 格全铺满。radiusX > radiusY 时主轴沿 E-W 拉长（出口在左右时），
 * 反之沿 N-S 拉长。中心节点自身不铺（spawn/结构占用）。
 */
export function diamondLattice(center: LayoutPoint, radiusX: number, radiusY: number, step: number): LayoutPoint[] {
  const cells: LayoutPoint[] = [];
  for (let dy = -radiusY; dy <= radiusY; dy += 1) {
    for (let dx = -radiusX; dx <= radiusX; dx += 1) {
      if (dx === 0 && dy === 0) continue;
      if (Math.abs(dx) / radiusX + Math.abs(dy) / radiusY > 1) continue;
      if ((dx - dy) % step !== 0 && (dx + dy) % step !== 0) continue;
      const x = center.x + dx;
      const y = center.y + dy;
      if (x < 1 || x > 48 || y < 1 || y > 48) continue;
      cells.push({ x, y });
    }
  }
  return cells;
}

/** 点与一组坐标的 Chebyshev 距离是否 ≤ distance；用于出口缓冲判断。 */
export function isWithinDistance(point: PathPoint, targets: readonly LayoutPoint[], distance: number): boolean {
  for (const target of targets) {
    if (chebyshev(point, target) <= distance) return true;
  }
  return false;
}
