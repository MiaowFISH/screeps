const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createRequire } = require("node:module");

// 从私有服安装目录加载引擎，场景全程在内存中运行。
const serverRequire = createRequire(`${process.cwd()}/package.json`);
process.env.DRIVER_MODULE = serverRequire.resolve("@screeps/driver");
const ivm = serverRequire("isolated-vm");
const vm = serverRequire("@screeps/driver/lib/runtime/user-vm");
const pathfinder = serverRequire("@screeps/driver/lib/path-finder");
const nativePathfinder = serverRequire("@screeps/driver/native/build/Release/native.node");
const bulk = serverRequire("@screeps/driver/lib/bulk");
const movement = serverRequire("@screeps/engine/dist/processor/intents/movement");
const creepIntents = serverRequire("@screeps/engine/dist/processor/intents/creeps/intents");
const fatigue = serverRequire("@screeps/engine/dist/processor/intents/creeps/_add-fatigue");

const code = fs.readFileSync(process.argv[2], "utf8");
const room = "E28S57";
const userId = "logistics-scenario";
const user = { _id: userId, username: userId, cpu: 100 };
const terrain = "0".repeat(2500);
const terrainBuffer = new SharedArrayBuffer(2500);
const mobileBody = ["work", "work", "work", "work", "carry", "carry", "carry", "carry", "move", "move", "move", "move"];

function creep(name, x, y, parts, energy) {
  return {
    name,
    type: "creep",
    user: userId,
    x,
    y,
    body: parts.map((type) => ({ type, hits: 100 })),
    hits: parts.length * 100,
    hitsMax: parts.length * 100,
    fatigue: 0,
    ageTime: 1500,
    store: { energy },
    storeCapacity: parts.filter((part) => part === "carry").length * 50,
  };
}

function container(x, y, energy) {
  return { type: "container", x, y, hits: 250000, hitsMax: 250000, store: { energy }, storeCapacity: 2000 };
}

function site(structureType, x, y, progress) {
  return { type: "constructionSite", structureType, user: userId, x, y, progress, progressTotal: 5000 };
}

function productionStructure(type, x, y, capacity) {
  return { type, x, y, user: userId, hits: 1000, hitsMax: 1000, store: { energy: capacity }, storeCapacityResource: { energy: capacity } };
}

function fixture() {
  const objects = {
    controller: { type: "controller", user: userId, x: 24, y: 10, level: 3 },
    spawn: { ...productionStructure("spawn", 27, 32, 300), name: "Spawn1" },
    hub: container(31, 32, 200),
    feed: container(25, 14, 0),
    west: { type: "source", x: 31, y: 40, energy: 3000, energyCapacity: 3000 },
    east: { type: "source", x: 34, y: 39, energy: 3000, energyCapacity: 3000 },
  };
  for (let index = 0; index < 10; index += 1) objects[`extension${index}`] = productionStructure("extension", 15 + index, 31, 50);
  for (let y = 15; y <= 27; y += 1) objects[`road${y}`] = { type: "road", x: 26, y, hits: 5000, hitsMax: 5000 };
  return objects;
}

function findBox(objects, x, y) {
  return Object.values(objects).find((object) => object.type === "container" && object.x === x && object.y === y);
}

async function run(roomObjects, memory, ticks, inspect) {
  let userMemory = { userId, data: JSON.stringify({ creeps: memory }) };
  const codeTimestamp = 1;
  await vm.create({ userId, staticTerrainData: { buffer: terrainBuffer, roomOffsets: { [room]: 0 } }, staticTerrainDataSize: 2500, codeTimestamp });
  const { start } = vm.get(userId);
  const totals = new Map();
  const stats = { inc: (key, owner, amount) => totals.set(`${owner}:${key}`, (totals.get(`${owner}:${key}`) ?? 0) + amount) };
  for (let index = 0; index < ticks; index += 1) {
    const time = 100 + index;
    for (const [id, object] of Object.entries(roomObjects)) Object.assign(object, { _id: id, room, actionLog: {} });
    const userObjects = Object.fromEntries(Object.entries(roomObjects).filter(([, object]) => object.user === userId && object.type !== "constructionSite"));
    const tick = await start.apply(undefined, [
      new ivm.ExternalCopy({
        time,
        user,
        users: { [userId]: user },
        userObjects,
        roomObjects,
        userMemory,
        userCode: { main: code },
        userCodeTimestamp: codeTimestamp,
        rooms: { [room]: { _id: room } },
        roomStatusData: {},
        roomEventLog: {},
        accessibleRooms: JSON.stringify([room]),
        flags: [],
        consoleCommands: [],
        cpu: 100,
        cpuBucket: 10000,
        userPowerCreeps: {},
        transactions: { incoming: [], outgoing: [] },
        market: { orders: {}, history: {}, myOrders: [] },
      }).copyInto({ release: true }),
    ]);
    const result = await tick.apply(undefined, [], { result: { copy: true } });
    tick.release();
    assert.equal(result.type, "done", result.error);
    userMemory = result.memory;

    const eventLog = [];
    const scope = { roomObjects, roomTerrain: terrain, roomController: roomObjects.controller, gameTime: time, bulk: bulk("rooms.objects"), stats, eventLog };
    const creeps = Object.values(userObjects).filter(({ type }) => type === "creep");
    movement.init(roomObjects, terrain);
    for (const object of creeps) creepIntents(object, result.intentsList[object._id] ?? {}, scope);
    movement.check();
    for (const object of creeps) {
      movement.execute(object, scope);
      fatigue(object, -2 * object.body.filter(({ type }) => type === "move").length, scope);
      delete object._fatigue;
      delete object._oldFatigue;
    }
    inspect(index, result.intentsList, JSON.parse(userMemory.data));
  }
  vm.clear(userId);
}

async function checkConstruction() {
  const objects = {
    ...fixture(),
    westBox: site("container", 30, 39, 4780),
    eastBox: site("container", 35, 38, 4779),
    tower: site("tower", 25, 21, 0),
    western: creep("western", 30, 40, mobileBody, 184),
    eastern: creep("eastern", 35, 39, mobileBody, 192),
    westHauler: creep("westHauler", 30, 32, mobileBody, 200),
    eastHauler: creep("eastHauler", 31, 33, mobileBody, 200),
    builder: creep("builder", 26, 22, ["work", "work", "work", "carry", "carry", "move"], 100),
  };
  const mobile = (sourceId) => ({ role: "Harvester", room, sourceId, workParts: 4 });
  const memory = {
    western: mobile("west"),
    eastern: mobile("east"),
    westHauler: mobile("west"),
    eastHauler: mobile("east"),
    builder: { role: "Builder", room },
  };
  let shortCarrierOrdered = false;
  await run(objects, memory, 90, (tick, intents, snapshot) => {
    if (tick === 0) {
      assert.equal(objects.westBox.progress, 4780, "半仓时应继续采矿");
      assert.equal(objects.western.store.energy, 192);
      assert.equal(objects.eastBox.progress, 4779, "西矿优先收尾");
      assert.equal(objects.tower.progress, 15, "Builder 应建 Tower");
      assert.equal(objects.hub.store.energy, 600, "其他矿工应继续给基地供能");
    }
    if (tick === 1) {
      assert.equal(objects.westBox.progress, 4780);
      assert.equal(objects.western.store.energy, 200, "矿工应先采满");
    }
    if (tick >= 2 && tick <= 11) {
      assert.equal(objects.westBox.progress, 4780 + 20 * (tick - 1), "满仓后每 tick 持续建造");
      assert.equal(objects.western.store.energy, 200 - 20 * (tick - 1));
    }
    if (tick === 12) {
      assert.equal(objects.westBox.progress, 4980);
      assert.equal(objects.western.store.energy, 8, "用完后应恢复采矿");
    }
    const order = intents.spawn?.createCreep;
    if (snapshot.creeps[order?.name]?.logisticsJob === "mine-carrier") shortCarrierOrdered = true;
  });
  assert.ok(findBox(objects, 30, 39) && findBox(objects, 35, 38), "两座矿箱应依次完工");
  assert.ok(shortCarrierOrdered, "矿箱建成后应下达短驳产兵指令");
  console.log("construction: local builds west then east, hub fed, Tower built by Builder, short carrier ordered");
}

async function checkDelivery(controllerEnergy) {
  const longBody = [...Array.from({ length: 8 }, () => "carry"), ...Array.from({ length: 4 }, () => "move")];
  const shortBody = [...Array.from({ length: 6 }, () => "carry"), ...Array.from({ length: 3 }, () => "move")];
  const objects = {
    ...fixture(),
    feed: container(25, 14, controllerEnergy),
    tower: productionStructure("tower", 25, 21, 1000),
    long: creep("long", 26, 22, longBody, 400),
    westBox: container(30, 39, 300),
    short: creep("short", 30, 38, shortBody, 0),
  };
  objects.tower.store.energy = 500;
  const memory = { long: { role: "Carrier", room, logisticsJob: "controller-carrier" }, short: { role: "Carrier", room, logisticsJob: "mine-carrier" } };
  await run(objects, memory, 16, (tick) => {
    if (tick === 0) {
      assert.equal(objects.short.store.energy, 300, "短驳应从矿箱取货");
      assert.notEqual(objects.long.y, 22, "长驳顺路投递时也应继续前行");
    }
  });
  const towerDelivery = controllerEnergy >= 350 ? 50 : 0;
  assert.equal(objects.tower.store.energy, 500 + towerDelivery, "长驳每趟最多给 Tower 50，紧急补给时给 0");
  assert.equal(objects.feed.store.energy, controllerEnergy + 400 - towerDelivery, "剩余能量应送到控制器箱");
  assert.equal(objects.hub.store.energy, 500, "短驳应把矿箱能量送到基地箱");
  console.log(`delivery: tower +${towerDelivery}, controller +${400 - towerDelivery}, hub +300`);
}

async function main() {
  pathfinder.init(nativePathfinder, [{ room, terrain }]);
  if (process.argv[3] !== "delivery") await checkConstruction();
  if (process.argv[3] !== "construction") {
    await checkDelivery(650);
    await checkDelivery(0);
  }
}

main();
