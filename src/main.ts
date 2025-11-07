import * as BuilderRole from "role/builder";
import * as HarvesterRole from "role/harvester";
import * as UpgraderRole from "role/upgrader";
import { CreepRole } from "types";

const Config = {
  // Early game: Focus on resource gathering
  EARLY_GAME_HARVESTERS: 2,
  EARLY_GAME_BUILDERS: 1,
  EARLY_GAME_UPGRADERS: 1,

  // Mid/Late game: More balanced workforce
  MAX_HARVESTERS: 3,
  MAX_BUILDERS: 2,
  MAX_UPGRADERS: 2,

  // Energy threshold to transition from early to mid game
  EARLY_GAME_ENERGY_THRESHOLD: 300
};

/**
 * Find the least occupied energy source in the room
 * @param room - The room to search in
 * @returns ID of the source with fewest assigned harvesters
 */
function findLeastOccupiedSource(room: Room): string | undefined {
  const sources = room.find(FIND_SOURCES);
  if (sources.length === 0) return undefined;

  // Count harvesters assigned to each source
  const sourceHarvesterCount: { [sourceId: string]: number } = {};
  for (const source of sources) {
    sourceHarvesterCount[source.id] = 0;
  }

  // Count existing harvesters per source
  for (const name in Game.creeps) {
    const creep = Game.creeps[name];
    if (creep.memory.role === CreepRole.HARVESTER && creep.memory.sourceId) {
      sourceHarvesterCount[creep.memory.sourceId] = (sourceHarvesterCount[creep.memory.sourceId] || 0) + 1;
    }
  }

  // Find source with fewest harvesters
  let leastOccupiedSource: Source | null = null;
  let minHarvesters = Infinity;

  for (const source of sources) {
    const harvesterCount = sourceHarvesterCount[source.id] || 0;
    if (harvesterCount < minHarvesters) {
      minHarvesters = harvesterCount;
      leastOccupiedSource = source;
    }
  }

  return leastOccupiedSource?.id;
}

/**
 * Generate creep body parts based on available energy
 * @param role - The role of the creep (harvester, builder, upgrader)
 * @param energy - Available energy in the room
 * @returns Array of body parts
 */
function getCreepBody(role: CreepRole, energy: number): BodyPartConstant[] {
  // Basic body for all roles when energy is low
  const basicBody: BodyPartConstant[] = [WORK, CARRY, MOVE];

  if (energy >= 550) {
    // Advanced body for high energy (550+)
    if (role === CreepRole.HARVESTER) {
      return [WORK, WORK, CARRY, CARRY, MOVE, MOVE, MOVE];
    } else if (role === CreepRole.BUILDER) {
      return [WORK, WORK, WORK, CARRY, CARRY, MOVE, MOVE, MOVE];
    } else if (role === CreepRole.UPGRADER) {
      return [WORK, WORK, WORK, WORK, CARRY, MOVE, MOVE];
    }
  } else if (energy >= 400) {
    // Medium body for moderate energy (400-549)
    if (role === CreepRole.HARVESTER) {
      return [WORK, WORK, CARRY, MOVE, MOVE];
    } else if (role === CreepRole.BUILDER) {
      return [WORK, WORK, CARRY, MOVE, MOVE];
    } else if (role === CreepRole.UPGRADER) {
      return [WORK, WORK, WORK, CARRY, MOVE];
    }
  } else if (energy >= 300) {
    // Improved basic body (300-399)
    return [WORK, WORK, CARRY, MOVE];
  }

  // Default basic body for low energy (< 300)
  return basicBody;
}

export const loop = () => {
  // Automatically delete memory of missing creeps
  for (const name in Memory.creeps) {
    if (!(name in Game.creeps)) {
      delete Memory.creeps[name];
    }
  }

  // Tower defense and repair logic
  let tower: StructureTower = Game.getObjectById("e3891982c47ea10bca1c19f1")!;
  if (tower) {
    // Priority 1: Attack hostile creeps
    let closestHostile = tower.pos.findClosestByRange(FIND_HOSTILE_CREEPS);
    if (closestHostile) {
      tower.attack(closestHostile);
    } else {
      // Priority 2: Repair damaged structures
      const damagedStructures = tower.room.find(FIND_STRUCTURES, {
        filter: structure => structure.hits < structure.hitsMax
      });

      if (damagedStructures.length > 0) {
        // Sort by hits percentage to prioritize critically damaged structures
        damagedStructures.sort((a, b) => a.hits / a.hitsMax - b.hits / b.hitsMax);
        tower.repair(damagedStructures[0]);
      }
    }
  }

  // Display room energy status
  const room = Game.spawns["Spawn1"].room;
  console.log("Room Energy: " + room.energyAvailable + "/" + room.energyCapacityAvailable);

  // Spawn management - only attempt if spawn is not busy
  const spawn = Game.spawns["Spawn1"];
  if (!spawn.spawning) {
    const harvesters = _.filter(Game.creeps, creep => creep.memory.role == CreepRole.HARVESTER);
    const builders = _.filter(Game.creeps, (creep: Creep) => creep.memory.role === CreepRole.BUILDER);
    const upgraders = _.filter(Game.creeps, (creep: Creep) => creep.memory.role === CreepRole.UPGRADER);

    console.log(`Creeps - H:${harvesters.length} B:${builders.length} U:${upgraders.length}`);

    // Determine if we're in early game (prioritize creep production over building/upgrading)
    const isEarlyGame = room.energyCapacityAvailable < Config.EARLY_GAME_ENERGY_THRESHOLD;

    // Dynamic targets based on game phase
    const targetHarvesters = isEarlyGame ? Config.EARLY_GAME_HARVESTERS : Config.MAX_HARVESTERS;
    const targetBuilders = isEarlyGame ? Config.EARLY_GAME_BUILDERS : Config.MAX_BUILDERS;
    const targetUpgraders = isEarlyGame ? Config.EARLY_GAME_UPGRADERS : Config.MAX_UPGRADERS;

    // Priority 1: Ensure minimum harvesters (critical for energy collection)
    if (harvesters.length < targetHarvesters) {
      const body = getCreepBody(CreepRole.HARVESTER, room.energyAvailable);
      // Pre-assign the least occupied source to balance harvester distribution
      const assignedSourceId = findLeastOccupiedSource(room);
      const result = spawn.spawnCreep(body, "Harvester" + Game.time, {
        memory: {
          role: CreepRole.HARVESTER,
          sourceId: assignedSourceId
        }
      });
      if (result === OK) {
        console.log(`✓ Spawning harvester (source: ${assignedSourceId?.substring(0, 5)}...)`);
      }
    }
    // Priority 2: Builders (only spawn if we have enough harvesters)
    else if (builders.length < targetBuilders) {
      const body = getCreepBody(CreepRole.BUILDER, room.energyAvailable);
      const result = spawn.spawnCreep(body, `Builder${Game.time}`, {
        memory: { role: CreepRole.BUILDER }
      });
      if (result === OK) {
        console.log("✓ Spawning builder");
      }
    }
    // Priority 3: Upgraders (lowest priority)
    else if (upgraders.length < targetUpgraders) {
      const body = getCreepBody(CreepRole.UPGRADER, room.energyAvailable);
      const result = spawn.spawnCreep(body, `Upgrader${Game.time}`, {
        memory: { role: CreepRole.UPGRADER }
      });
      if (result === OK) {
        console.log("✓ Spawning upgrader");
      }
    }
  }

  if (Game.spawns["Spawn1"].spawning) {
    var spawningCreep = Game.creeps[Game.spawns["Spawn1"].spawning.name];
    Game.spawns["Spawn1"].room.visual.text(
      "🛠️" + spawningCreep.memory.role,
      Game.spawns["Spawn1"].pos.x + 1,
      Game.spawns["Spawn1"].pos.y,
      { align: "left", opacity: 0.8 }
    );
  }

  for (let name in Game.creeps) {
    let creep = Game.creeps[name];
    if (creep.memory.role == CreepRole.HARVESTER) {
      HarvesterRole.run(creep);
    }
    if (creep.memory.role == CreepRole.UPGRADER) {
      UpgraderRole.run(creep);
    }
    if (creep.memory.role == CreepRole.BUILDER) {
      BuilderRole.run(creep);
    }
  }
};
