This is a playing field called a "room". In the real game, rooms are connected to each other with exits, but in the simulation mode only one room is available to you.

The object in the center of the screen is your first spawn, your colony center.

Documentation:

- [Game world](http://docs.screeps.com/introduction.html#Game-world)

Your spawn creates new units called "creeps" by its method spawnCreep. Usage of this method is described in the documentation. Each creep has a name and certain body parts that give it various skills.

You can address your spawn by its name the following way: Game.spawns

Documentation:

- [Your colony](http://docs.screeps.com/introduction.html#Your-colony)
- [Creeps](http://docs.screeps.com/creeps.html)
- [Game object](http://docs.screeps.com/global-objects.html#Game-object)
- [StructureSpawn.spawnCreep](http://docs.screeps.com/api/#StructureSpawn.spawnCreep)

`Game.spawns['Spawn1'].spawnCreep( [WORK, CARRY, MOVE], 'Harvester1' );`

To send a creep to harvest energy, you need to use the methods described in the documentation section below. Commands will be passed each game tick. The harvest method requires that the energy source is adjacent to the creep.

You give orders to a creep by its name this way: Game.creeps['Harvester1']. Use the FIND_SOURCES constant as an argument to the Room.find method.

Documentation:

- [Game.creeps](http://docs.screeps.com/api/#Game.creeps)
- [RoomObject.room](http://docs.screeps.com/api/#RoomObject.room)
- [Room.find](http://docs.screeps.com/api/#Room.find)
- [Creep.moveTo](http://docs.screeps.com/api/#Creep.moveTo)
- [Creep.harvest](http://docs.screeps.com/api/#Creep.harvest)

To make the creep transfer energy back to the spawn, you need to use the method Creep.transfer. However, remember that it should be done when the creep is next to the spawn, so the creep needs to walk back.

If you modify the code by adding the check .store.getFreeCapacity() > 0 to the creep, it will be able to go back and forth on its own, giving energy to the spawn and returning to the source.

Documentation:

- [Creep.transfer](http://docs.screeps.com/api/#Creep.transfer)
- [Creep.store](http://docs.screeps.com/api/#Creep.store)

===

In this Tutorial section we’ll talk about a key strategic object in your room: Room Controller. By controlling this invincible structure you can build facilities in the room. The higher the controller level, the more structures available to build.

===

The second Controller level has 5 extensions available for you to build. This number increases with each new level.

You can place extensions at any spot in your room, and a spawn can use them regardless of the distance. In this Tutorial we have already placed corresponding construction sites for your convenience.

As before, let’s move this role into a separate module role.builder. The building is carried out by applying the method Creep.build to the construction sites searchable by Room.find(FIND_CONSTRUCTION_SITES). The structure requires energy which your creep can harvest on its own.

To avoid having the creep run back and forth too often but make it deplete the cargo, let’s complicate our logic by creating a new Boolean variable creep.memory.building which will tell the creep when to switch tasks. We'll also add new creep.say call and visualizePathStyle option to the moveTo method to visualize the creep's intentions.

Documentation:

- [RoomObject.room](<>)
- [Room.find](<>)
- [Creep.build](<>)
- [Creep.say](<>)

Maintaining extensions requires you to teach your harvesters to carry energy not just to a spawn but also to extensions. To do this, you can either use the Game.structures object or search within the room with the help of Room.find(FIND_STRUCTURES). In both cases, you will need to filter the list of items on the condition structure.structureType == STRUCTURE_EXTENSION (or, alternatively, structure instanceof StructureExtension) and also check them for energy load, as before.

Documentation:

- [Game.structures](http://docs.screeps.com/api/#Game.structures)
- [Room.find](http://docs.screeps.com/api/#Room.find)
- [StructureExtension](http://docs.screeps.com/api/#StructureExtension)

To know the total amount of energy in the room, you can use the property Room.energyAvailable. Let’s add the output of this property into the console in order to track it during the filling of extensions.

Documentation:

- [Room.energyAvailable](http://docs.screeps.com/api/#Room.energyAvailable)

In total, we have 550 energy units in our spawn and extensions. It is enough to build a creep with the body [WORK,WORK,WORK,WORK,CARRY,MOVE,MOVE]. This creep will work 4 times faster than a regular worker creep. Its body is heavier, so we’ll add another MOVE to it. However, two parts are still not enough to move it at the speed of a small fast creep which would require 4xMOVEs or building a road.

Hence, by upgrading your Controller, constructing new extensions and more powerful creeps, you considerably improve the effectiveness of your colony work. Also, by replacing a lot of small creeps with fewer large ones, you save CPU resources on controlling them which is an important prerequisite to play in the online mode.

In the next section, we’ll talk about how to set up the automatic manufacturing of new creeps.

===

Until now, we have created new creeps directly in the console. It’s not a good idea to do it constantly since the very idea of Screeps is making your colony control itself. You will do well if you teach your spawn to produce creeps in the room on its own.

This is a rather complicated topic and many players spend months perfecting and refining their auto-spawning code. But let’s try at least something simple and master some basic principles to start with.

You will have to create new creeps when old ones die from age or some other reasons. Since there are no events in the game to report death of a particular creep, the easiest way is to just count the number of required creeps, and if it becomes less than a defined value, to start spawning.

There are several ways to count the number of creeps of the required type. One of them is filtering Game.creeps with the help of the \_.filter function and using the role in their memory. Let’s try to do that and bring the number of creeps into the console.

Documentation:

- [Game.creeps](http://docs.screeps.com/api/#Game.creeps)
- [lodash.filter](https://lodash.com/docs#filter)

Let’s say we want to have at least two harvesters at any time. The easiest way to achieve this is to run StructureSpawn.spawnCreep each time we discover it’s less than this number. You may not define its name (it will be given automatically in this case), but don’t forget to define the needed role.

An important point here is that the memory of dead creeps is not erased but kept for later reuse. If you create creeps with random names each time it may lead to memory overflow, so you should clear it in the beginning of each tick (prior to the creep creation code).

===

The world of Screeps is not the safest place. Other players may have claims on your territory. Besides, your room may be raided by neutral NPC creeps occasionally. So you ought to think about your colony defense in order to develop it successfully.

Documentation:

- [Defending your room](http://docs.screeps.com/defense.html)

A tower uses energy, so let’s set the harvester role to bring energy to the tower along with other structures. To do this, you need to add the constant STRUCTURE_TOWER to the filter of structures your harvester is aimed at.

Like a creep, a tower has several similar methods: attack, heal, and repair. Each action spends 10 energy units. We need to use attack on the closest enemy creep upon its discovery. Remember that distance is vital: the effect can be several times stronger with the same energy cost!

To get the tower object directly you can use its ID from the right panel and the method Game.getObjectById.

Documentation:

- [Game.getObjectById](http://docs.screeps.com/api/#Game.getObjectById)
- [RoomObject.pos](http://docs.screeps.com/api/#RoomObject.pos)
- [RoomPosition.findClosestByRange](http://docs.screeps.com/api/#RoomPosition.findClosestByRange)
- [StructureTower.attack](http://docs.screeps.com/api/#StructureTower.attack)

Damaged structures can be repaired by both creeps and towers. Let’s try to use a tower for that. We’ll need the method repair. You will also need the method Room.find and a filter to locate the damaged walls.

Note that since walls don’t belong to any player, finding them requires the constant FIND_STRUCTURES rather than FIND_MY_STRUCTURES.
