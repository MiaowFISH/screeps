import { CreepRole } from "../types.js";

export function getCreepBody(role: CreepRole, energy: number): BodyPartConstant[] {
  const basicBody: BodyPartConstant[] = [WORK, CARRY, MOVE];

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
