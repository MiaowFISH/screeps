import { CreepRole } from "types";
import * as MinerRole from "role/miner"
import * as UpgraderRole from "role/upgrader"
import * as BuilderRole from "role/builder"


export const loop = () => {
  console.log(`Current game tick is ${Game.time}`);

  // Automatically delete memory of missing creeps
  for (const name in Memory.creeps) {
    if (!(name in Game.creeps)) {
      delete Memory.creeps[name];
    }
  }

    let tower: StructureTower = Game.getObjectById('e3891982c47ea10bca1c19f1')!;
    if(tower) {
        let closestHostile = tower.pos.findClosestByRange(FIND_HOSTILE_CREEPS);
        if(closestHostile) {
            tower.attack(closestHostile);
        }
    }

    const miners = _.filter(Game.creeps, (creep: Creep)=> Memory.creeps[creep.name].role === CreepRole.MINER)
    if (miners.length<2){
      Game.spawns["Spawn1"].spawnCreep([WORK,CARRY,MOVE], `Miner[${Math.floor(Math.random() * 100)}]`, {memory: { role: CreepRole.MINER }})
    }

    const builders = _.filter(Game.creeps, (creep: Creep)=> Memory.creeps[creep.name].role === CreepRole.BUILDER)
    if (builders.length<2){
      Game.spawns["Spawn1"].spawnCreep([WORK,CARRY,MOVE], `Builder[${Math.floor(Math.random() * 100)}]`, {memory: { role: CreepRole.BUILDER }})
    }

    const upgraders = _.filter(Game.creeps, (creep: Creep)=> Memory.creeps[creep.name].role === CreepRole.UPGRADER)
    if (upgraders.length<1){
      Game.spawns["Spawn1"].spawnCreep([WORK,CARRY,MOVE], `Upgrader[${Math.floor(Math.random() * 100)}]`, {memory: { role: CreepRole.UPGRADER }})
    }

    for(let name in Game.creeps) {
        let creep = Game.creeps[name];
        if(creep.memory.role == CreepRole.MINER) {
            MinerRole.run(creep);
        }
        if(creep.memory.role == CreepRole.UPGRADER) {
            UpgraderRole.run(creep);
        }
        if(creep.memory.role == CreepRole.BUILDER) {
            BuilderRole.run(creep);
        }
    }
};
