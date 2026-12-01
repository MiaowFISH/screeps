import { describe, expect, it } from "vitest";

import { collectCountedMemories, collectSpawningMemories } from "../src/room/roomState";
import { pickLeastOccupiedSourceId } from "../src/room/spawn";
import { CreepRole } from "../src/types";

describe("collectSpawningMemories", () => {
  it("aligns spawning names with Memory.creeps and skips missing entries", () => {
    const spawns = [{ spawning: { name: "H1" } }, { spawning: null }, { spawning: { name: "H2" } }, { spawning: { name: "Missing" } }];
    const memories = {
      H1: { role: CreepRole.HARVESTER, sourceId: "a" },
      H2: { role: CreepRole.BUILDER },
    };

    expect(collectSpawningMemories(spawns, memories)).toEqual([memories.H1, memories.H2]);
  });

  it("returns an empty list when nothing is spawning", () => {
    expect(collectSpawningMemories([{ spawning: null }], {})).toEqual([]);
  });
});

describe("collectCountedMemories", () => {
  it("combines hatched creeps with spawning memories", () => {
    const hatched = [{ spawning: false, memory: { role: CreepRole.BUILDER } }];
    const pending = [{ role: CreepRole.HARVESTER, sourceId: "a" }];

    expect(collectCountedMemories(hatched, pending)).toEqual([hatched[0].memory, pending[0]]);
  });

  it("does not double count a spawning creep that already appears in Game.creeps", () => {
    const pendingMemory = { role: CreepRole.HARVESTER, sourceId: "a" };
    const creeps = [{ spawning: true, memory: pendingMemory }];

    expect(collectCountedMemories(creeps, [pendingMemory])).toEqual([pendingMemory]);
  });
});

describe("harvester source reservation across spawning", () => {
  it("puts the next harvester on a different source when one is still spawning", () => {
    const sources = [{ id: "a" }, { id: "b" }];
    const pending = collectSpawningMemories([{ spawning: { name: "Harvester1" } }], {
      Harvester1: { role: CreepRole.HARVESTER, sourceId: "a" },
    });

    expect(pickLeastOccupiedSourceId(sources, pending)).toBe("b");
  });
});
