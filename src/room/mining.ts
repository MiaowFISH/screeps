import type { RoomState } from "./roomState.js";
import { countSourceCapacity } from "./spawn.js";

export interface MiningPosition {
  x: number;
  y: number;
}

export interface MiningSource {
  id: string;
  pos: MiningPosition;
}

function rangeBetween(a: MiningPosition, b: MiningPosition): number {
  return Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
}

/**
 * 为 builder/upgrader 选择不拥挤的 source：
 * 1. 排除 crowd >= capacity 的 source；
 * 2. 剩余中最小化 crowd / capacity，并列取离 creep 更近的；
 * 3. 全部满（或 capacity 为 0）时回退到 crowd 最少，并列取更近的。
 */
export function pickMiningSource(
  creepPos: MiningPosition,
  sources: readonly MiningSource[],
  capacities: Readonly<Record<string, number>>,
  crowdCounts: Readonly<Record<string, number>>,
): string | undefined {
  let best: { id: string; ratio: number; distance: number } | undefined;

  for (const source of sources) {
    const capacity = capacities[source.id] ?? 0;
    const crowd = crowdCounts[source.id] ?? 0;
    if (capacity <= 0 || crowd >= capacity) continue;

    const ratio = crowd / capacity;
    const distance = rangeBetween(creepPos, source.pos);
    if (!best || ratio < best.ratio || (ratio === best.ratio && distance < best.distance)) {
      best = { id: source.id, ratio, distance };
    }
  }
  if (best) return best.id;

  let fallback: { id: string; crowd: number; distance: number } | undefined;
  for (const source of sources) {
    const crowd = crowdCounts[source.id] ?? 0;
    const distance = rangeBetween(creepPos, source.pos);
    if (!fallback || crowd < fallback.crowd || (crowd === fallback.crowd && distance < fallback.distance)) {
      fallback = { id: source.id, crowd, distance };
    }
  }
  return fallback?.id;
}

/**
 * 统计每个 source 的容量与当前 8 邻域内的己方 creep 数（排除自己），
 * 再交给纯函数选 source。
 */
export function chooseMiningSource(creep: Creep, state: RoomState): Source | undefined {
  const capacities: Record<string, number> = {};
  const crowdCounts: Record<string, number> = {};

  for (const source of state.sources) {
    capacities[source.id] = countSourceCapacity(state.room, source);
    crowdCounts[source.id] = 0;
  }

  for (const other of state.creeps) {
    if (other.name === creep.name) continue;
    for (const source of state.sources) {
      if (other.pos.getRangeTo(source.pos) === 1) crowdCounts[source.id] += 1;
    }
  }

  const id = pickMiningSource(creep.pos, state.sources, capacities, crowdCounts);
  return id ? state.sources.find((source) => source.id === id) : undefined;
}
