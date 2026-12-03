import { beforeEach, describe, expect, it, vi } from "vitest";

import { planConstruction } from "../src/room/build";
import type { RoomState } from "../src/room/roomState";

interface FakeStructure {
  id: string;
  structureType: string;
  pos: { x: number; y: number };
}

interface FakeSite extends FakeStructure {
  remove: () => number;
}

interface FakeRoom {
  name: string;
  controller: { level: number; my: boolean; pos: { x: number; y: number } };
  find: (type: number, options?: { filter?: (structure: FakeStructure) => boolean }) => FakeStructure[];
  getTerrain: () => { get: () => number };
  createConstructionSite: () => number;
}

const search = vi.fn<(from: unknown, to: unknown, options: unknown) => { path: Array<{ x: number; y: number }>; cost: number; incomplete: boolean }>();
let gameTime = 0;

function position(x: number, y: number): { x: number; y: number } {
  return { x, y };
}

function structure(structureType: string, x: number, y: number, id = `${structureType}-${x}-${y}`): FakeStructure {
  return { id, structureType, pos: position(x, y) };
}

function site(structureType: string, x: number, y: number, id = `site-${structureType}-${x}-${y}`): FakeSite {
  return { id, structureType, pos: position(x, y), remove: vi.fn<() => number>(() => OK) };
}

function makeRoom(name: string, structures: FakeStructure[], terrainGet: (x: number, y: number) => number = () => 0): FakeRoom {
  return {
    name,
    controller: { level: 3, my: true, pos: position(20, 20) },
    find: (type, options) => {
      if (type !== FIND_STRUCTURES) return [];
      return options?.filter ? structures.filter(options.filter) : structures;
    },
    getTerrain: () => ({ get: terrainGet }),
    createConstructionSite: vi.fn<() => number>(() => OK),
  };
}

function makeState(room: FakeRoom, structures: FakeStructure[], sites: FakeSite[] = []): RoomState {
  return {
    room: room as unknown as Room,
    creeps: [],
    sources: [{ id: "source-a", pos: position(30, 30) } as unknown as Source],
    structures: structures as unknown as AnyStructure[],
    constructionSites: sites as unknown as ConstructionSite[],
    hostiles: [],
    spawns: [{ id: "spawn-a", pos: position(10, 10) } as unknown as StructureSpawn],
    towers: [],
    damagedStructures: [],
    spawningMemories: [],
  };
}

/** RCL3 目标：10 extension + 1 tower；全部建成后 roadsUnlocked，每 tick 都会规划道路。 */
function builtTargets(): FakeStructure[] {
  const structures: FakeStructure[] = [];
  for (let index = 0; index < 10; index += 1) structures.push(structure(STRUCTURE_EXTENSION, 11 + index, 10));
  structures.push(structure(STRUCTURE_TOWER, 11, 12));
  return structures;
}

beforeEach(() => {
  gameTime += 1;
  Object.assign(globalThis, {
    FIND_STRUCTURES: 5,
    FIND_MINERALS: 6,
    STRUCTURE_STORAGE: "storage",
    STRUCTURE_ROAD: "road",
    TERRAIN_MASK_WALL: 1,
    TERRAIN_MASK_SWAMP: 2,
    OK: 0,
    ERR_RCL_NOT_ENOUGH: -14,
    ERR_INVALID_TARGET: -7,
    ERR_INVALID_ARGS: -10,
    Game: { time: gameTime },
    Memory: { config: {} },
    PathFinder: {
      CostMatrix: class {
        set(): void {
          // 测试不关心矩阵内容。
        }
      },
      search: search.mockReset().mockReturnValue({ path: [], cost: 0, incomplete: false }),
    },
  });
});

describe("planConstruction 输入未变时跳过重复规划", () => {
  it("同一输入下只在第一个 tick 跑 PathFinder", () => {
    const structures = builtTargets();
    const room = makeRoom("W1N1", structures);
    const state = makeState(room, structures);

    planConstruction(state);
    expect(search).toHaveBeenCalledTimes(2);
    expect(room.createConstructionSite).not.toHaveBeenCalled();

    planConstruction(state);
    expect(search).toHaveBeenCalledTimes(2);
  });

  it("结构数量变化后重新规划", () => {
    const structures = builtTargets();
    const room = makeRoom("W2N2", structures);
    const state = makeState(room, structures);

    planConstruction(state);
    expect(search).toHaveBeenCalledTimes(2);

    structures.push(structure(STRUCTURE_ROAD, 5, 5));
    planConstruction(state);
    expect(search).toHaveBeenCalledTimes(4);
  });

  it("结构数量不变但身份/位置变化后重新规划", () => {
    const structures = builtTargets();
    const room = makeRoom("W4N4", structures);
    const state = makeState(room, structures);

    planConstruction(state);
    expect(search).toHaveBeenCalledTimes(2);

    structures[0] = structure(STRUCTURE_EXTENSION, 25, 25, "extension-moved");
    planConstruction(state);
    expect(search).toHaveBeenCalledTimes(4);
  });

  it("工地数量不变但身份/位置变化后重新规划", () => {
    const structures = builtTargets();
    const sites = [site(STRUCTURE_EXTENSION, 40, 40)];
    const room = makeRoom("W5N5", structures);
    const state = makeState(room, structures, sites);

    planConstruction(state);
    expect(search).toHaveBeenCalledTimes(2);
    expect(room.createConstructionSite).not.toHaveBeenCalled();

    sites[0] = site(STRUCTURE_EXTENSION, 41, 41, "site-moved");
    planConstruction(state);
    expect(search).toHaveBeenCalledTimes(4);
    expect(room.createConstructionSite).not.toHaveBeenCalled();
  });

  it("成功创建工地后下一 tick 继续规划，不缓存", () => {
    const room = makeRoom("W3N3", []);
    room.controller.level = 2;
    const state = makeState(room, []);

    planConstruction(state);
    expect(room.createConstructionSite).toHaveBeenCalledTimes(1);
    expect(search).toHaveBeenCalledTimes(2);

    planConstruction(state);
    expect(room.createConstructionSite).toHaveBeenCalledTimes(2);
    expect(search).toHaveBeenCalledTimes(4);
  });
});

describe("planConstruction 工地可达性", () => {
  it("删掉四周无可站立邻格的 extension 工地", () => {
    const structures = builtTargets();
    const sites = [site(STRUCTURE_EXTENSION, 20, 20)];
    // 除工地自身外全部是墙：四周没有可站立的邻格，creep 永远无法靠近。
    const room = makeRoom("W6N6", structures, (x, y) => (x === 20 && y === 20 ? 0 : 1));
    const state = makeState(room, structures, sites);

    planConstruction(state);

    expect(sites[0].remove).toHaveBeenCalledTimes(1);
    expect(room.createConstructionSite).not.toHaveBeenCalled();
  });

  it("保留有可站立邻格的 extension 工地", () => {
    const structures = builtTargets();
    const sites = [site(STRUCTURE_EXTENSION, 20, 20)];
    const room = makeRoom("W7N7", structures);
    const state = makeState(room, structures, sites);

    planConstruction(state);

    expect(sites[0].remove).not.toHaveBeenCalled();
  });
});

describe("planConstruction tower 工地清理", () => {
  it("删掉落在禁止区（controller 8 邻域）的 tower 工地", () => {
    const structures = builtTargets()
      .filter((item) => item.structureType === STRUCTURE_EXTENSION)
      .slice(0, 9);
    const sites = [site(STRUCTURE_TOWER, 21, 20)];
    const room = makeRoom("W8N8", structures);
    const state = makeState(room, structures, sites);

    planConstruction(state);

    expect(sites[0].remove).toHaveBeenCalledTimes(1);
  });
});
