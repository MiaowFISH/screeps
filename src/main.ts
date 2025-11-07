import { CreepRole } from "types";
import * as MinerRole from "role/miner";
import * as UpgraderRole from "role/upgrader";
import * as BuilderRole from "role/builder";

const Config = {
  MAX_HARVESTERS: 2,
  MAX_BUILDERS: 2,
  MAX_UPGRADERS: 2
};

export const loop = () => {
  // Automatically delete memory of missing creeps
  for (const name in Memory.creeps) {
    if (!(name in Game.creeps)) {
      delete Memory.creeps[name];
    }
  }

  let tower: StructureTower = Game.getObjectById("e3891982c47ea10bca1c19f1")!;
  if (tower) {
    let closestHostile = tower.pos.findClosestByRange(FIND_HOSTILE_CREEPS);
    if (closestHostile) {
      tower.attack(closestHostile);
    }
  }

  Game.resources

  const harvesters = _.filter(Game.creeps, (creep: Creep) => Memory.creeps[creep.name].role === CreepRole.HARVESTER);
  if (harvesters.length < Config.MAX_HARVESTERS) {
    Game.spawns["Spawn1"].spawnCreep([WORK, CARRY, MOVE], `Harvesters[${Math.floor(Math.random() * 100)}]`, {
      memory: { role: CreepRole.HARVESTER }
    });
  }

  const builders = _.filter(Game.creeps, (creep: Creep) => Memory.creeps[creep.name].role === CreepRole.BUILDER);
  if (builders.length < Config.MAX_BUILDERS) {
    Game.spawns["Spawn1"].spawnCreep([WORK, CARRY, MOVE], `Builder[${Math.floor(Math.random() * 100)}]`, {
      memory: { role: CreepRole.BUILDER }
    });
  }

  const upgraders = _.filter(Game.creeps, (creep: Creep) => Memory.creeps[creep.name].role === CreepRole.UPGRADER);
  if (upgraders.length < Config.MAX_UPGRADERS) {
    Game.spawns["Spawn1"].spawnCreep([WORK, CARRY, MOVE], `Upgrader[${Math.floor(Math.random() * 100)}]`, {
      memory: { role: CreepRole.UPGRADER }
    });
  }

  for (let name in Game.creeps) {
    let creep = Game.creeps[name];
    if (creep.memory.role == CreepRole.HARVESTER) {
      MinerRole.run(creep);
    }
    if (creep.memory.role == CreepRole.UPGRADER) {
      UpgraderRole.run(creep);
    }
    if (creep.memory.role == CreepRole.BUILDER) {
      BuilderRole.run(creep);
    }
  }
};
