/**
 * 选出最低 hits 比例的受损结构；已满血的结构忽略。
 * 与原逻辑一致：按 hits / hitsMax 升序取第一。
 */
export function pickRepairTarget<T extends { hits: number; hitsMax: number }>(structures: readonly T[]): T | undefined {
  let target: T | undefined;
  let lowestRatio = Infinity;
  for (const structure of structures) {
    if (structure.hits >= structure.hitsMax) continue;
    const ratio = structure.hits / structure.hitsMax;
    if (ratio < lowestRatio) {
      lowestRatio = ratio;
      target = structure;
    }
  }
  return target;
}

/**
 * 单个 tower 的行为，保持原优先级：
 * 1. 攻击最近的 hostile creep
 * 2. 否则维修本房 hits 比例最低的受损结构
 */
export function runTower(tower: StructureTower, hostiles: Creep[], damagedStructures: AnyStructure[]): void {
  const closestHostile = tower.pos.findClosestByRange(hostiles);
  if (closestHostile) {
    tower.attack(closestHostile);
    return;
  }

  const target = pickRepairTarget(damagedStructures);
  if (target) tower.repair(target);
}
