import { CreepRole } from "../types.js";

/** 身体部件成本；与引擎常量 BODYPART_COST 一致，放在这里便于纯函数单测。 */
const BODY_PART_COST: Readonly<Record<BodyPartConstant, number>> = {
  tough: 10,
  move: 50,
  work: 100,
  carry: 50,
  attack: 80,
  ranged_attack: 150,
  heal: 250,
  claim: 600,
};

/** 满编身体：4W/4C/4M，成本 800，4 个 MOVE 足以满速移动 8 个非 MOVE 部件。 */
const FULL_BODY: readonly BodyPartConstant[] = [WORK, WORK, WORK, WORK, CARRY, CARRY, CARRY, CARRY, MOVE, MOVE, MOVE, MOVE];

/** 满编身体成本；800 能量档的判定阈值。 */
export const FULL_BODY_ENERGY = getBodyCost(FULL_BODY);

export function getBodyCost(body: readonly BodyPartConstant[]): number {
  let cost = 0;
  for (const part of body) cost += BODY_PART_COST[part];
  return cost;
}

export function getCarrierBody(carry: number, move: number, energy: number): BodyPartConstant[] {
  const parts = Math.min(carry + move, Math.floor(energy / 50));
  if (parts < 2) return [];
  const cargo = Math.min(carry, Math.floor((parts * 2) / 3));
  return [...Array.from({ length: cargo }, () => CARRY), ...Array.from({ length: parts - cargo }, () => MOVE)];
}

export function getCreepBody(role: CreepRole, energy: number): BodyPartConstant[] {
  if (role === CreepRole.CARRIER) return getCarrierBody(energy >= 600 ? 8 : 7, 4, energy);
  const basicBody: BodyPartConstant[] = [WORK, CARRY, MOVE];

  if (energy >= FULL_BODY_ENERGY) {
    // 三个角色统一满编：800 能量是 RCL3 满 extension 的上限，继续堆部件也无法全速。
    return [...FULL_BODY];
  }
  if (energy >= 550) {
    if (role === CreepRole.HARVESTER) {
      return [WORK, WORK, WORK, CARRY, CARRY, MOVE, MOVE, MOVE];
    }
    if (role === CreepRole.BUILDER) {
      return [WORK, WORK, WORK, CARRY, CARRY, MOVE, MOVE, MOVE];
    }
    if (role === CreepRole.UPGRADER) {
      return [WORK, WORK, WORK, CARRY, CARRY, MOVE, MOVE, MOVE];
    }
  } else if (energy >= 400) {
    if (role === CreepRole.HARVESTER) {
      return [WORK, WORK, CARRY, MOVE, MOVE];
    }
    if (role === CreepRole.BUILDER) {
      return [WORK, WORK, CARRY, MOVE, MOVE];
    }
    if (role === CreepRole.UPGRADER) {
      return [WORK, WORK, WORK, CARRY, MOVE];
    }
  } else if (energy >= 300) {
    return [WORK, WORK, CARRY, MOVE];
  }

  return basicBody;
}
