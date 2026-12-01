import { describe, expect, it } from "vitest";

import { isRoomEnabled } from "../src/room/config";

function memoryWith(partial: Partial<Memory> = {}): Memory {
  return { creeps: {}, powerCreeps: {}, flags: {}, rooms: {}, spawns: {}, ...partial };
}

describe("isRoomEnabled", () => {
  it("defaults to enabled when config or room entry is missing", () => {
    expect(isRoomEnabled(memoryWith(), "W9N9")).toBe(true);
    expect(isRoomEnabled(memoryWith({ config: {} }), "W9N9")).toBe(true);
    expect(isRoomEnabled(memoryWith({ config: { rooms: {} } }), "W9N9")).toBe(true);
    expect(isRoomEnabled(memoryWith({ config: { rooms: { W9N9: {} } } }), "W9N9")).toBe(true);
  });

  it("honours an explicit switch", () => {
    expect(isRoomEnabled(memoryWith({ config: { rooms: { W9N9: { enabled: true } } } }), "W9N9")).toBe(true);
    expect(isRoomEnabled(memoryWith({ config: { rooms: { W9N9: { enabled: false } } } }), "W9N9")).toBe(false);
  });

  it("only reads the requested room", () => {
    expect(isRoomEnabled(memoryWith({ config: { rooms: { W9N9: { enabled: false } } } }), "W8N9")).toBe(true);
  });
});
