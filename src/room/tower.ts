/** tower 维修的最低能量：低于它时把能量留给防御，不修路/墙。 */
export const TOWER_REPAIR_MIN_ENERGY = 300;

export type TowerAction = "attack" | "repair" | "idle";

/**
 * tower 决策，敌人永远优先：
 * 1. 有敌人：攻击；
 * 2. 没有敌人且有受损结构、能量达到维修下限：维修；
 * 3. 其他情况：待机。
 */
export function chooseTowerAction(towerEnergy: number, hasHostile: boolean, hasRepairTarget: boolean): TowerAction {
  if (hasHostile) return "attack";
  if (!hasRepairTarget) return "idle";
  return towerEnergy >= TOWER_REPAIR_MIN_ENERGY ? "repair" : "idle";
}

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
 * 单个 tower 的行为：
 * 1. 攻击最近的 hostile creep
 * 2. 否则在能量不低于 TOWER_REPAIR_MIN_ENERGY 时维修本房 hits 比例最低的受损结构
 */
export function runTower(tower: StructureTower, hostiles: Creep[], damagedStructures: AnyStructure[]): void {
  const closestHostile = tower.pos.findClosestByRange(hostiles);
  const target = closestHostile ? undefined : pickRepairTarget(damagedStructures);
  const action = chooseTowerAction(tower.store.getUsedCapacity(RESOURCE_ENERGY), !!closestHostile, !!target);

  if (action === "attack" && closestHostile) {
    tower.attack(closestHostile);
  } else if (action === "repair" && target) {
    tower.repair(target);
  }
}
