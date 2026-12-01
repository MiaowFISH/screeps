import { describe, expect, it } from "vitest";

import { buildMemoryStats } from "../src/stats";

describe("buildMemoryStats", () => {
  it("maps cpu, creep count and room snapshots into the Memory.stats shape", () => {
    const stats = buildMemoryStats(123, { used: 4.5, limit: 20, bucket: 9500 }, 7, [
      { name: "W9N9", rcl: 3, energyAvailable: 250, energyCapacityAvailable: 550 },
      { name: "W8N9", rcl: 4, energyAvailable: 0, energyCapacityAvailable: 800 },
    ]);

    expect(stats).toEqual({
      time: 123,
      cpu: { used: 4.5, limit: 20, bucket: 9500 },
      creeps: 7,
      rooms: {
        W9N9: { rcl: 3, energyAvailable: 250, energyCapacityAvailable: 550 },
        W8N9: { rcl: 4, energyAvailable: 0, energyCapacityAvailable: 800 },
      },
    });
  });

  it("produces an empty room map when no rooms are managed", () => {
    const stats = buildMemoryStats(1, { used: 0, limit: 20, bucket: 0 }, 0, []);

    expect(stats.rooms).toEqual({});
    expect(stats.creeps).toBe(0);
  });
});
