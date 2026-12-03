import { describe, expect, it } from "vitest";

import { CreepRole } from "../src/types";
import { getBodyCost, getCreepBody } from "../src/utils/body";

const basicBody: BodyPartConstant[] = ["work", "carry", "move"];
const fullBody: BodyPartConstant[] = ["work", "work", "work", "work", "carry", "carry", "carry", "carry", "move", "move", "move", "move"];

describe("getBodyCost", () => {
  it("matches the engine body part costs", () => {
    expect(getBodyCost(basicBody)).toBe(200);
    expect(getBodyCost(["work", "work", "carry", "move"])).toBe(300);
    expect(getBodyCost(fullBody)).toBe(800);
  });
});

describe("getCreepBody", () => {
  it("returns the basic body below 300 energy", () => {
    expect(getCreepBody(CreepRole.HARVESTER, 0)).toEqual(basicBody);
    expect(getCreepBody(CreepRole.UPGRADER, 299)).toEqual(basicBody);
  });

  it("returns the 300 tier at exactly 300 energy", () => {
    expect(getCreepBody(CreepRole.BUILDER, 300)).toEqual(["work", "work", "carry", "move"]);
  });

  it("returns role-specific bodies at the 400 tier", () => {
    expect(getCreepBody(CreepRole.HARVESTER, 400)).toEqual(["work", "work", "carry", "move", "move"]);
    expect(getCreepBody(CreepRole.BUILDER, 400)).toEqual(["work", "work", "carry", "move", "move"]);
    expect(getCreepBody(CreepRole.UPGRADER, 400)).toEqual(["work", "work", "work", "carry", "move"]);
  });

  it("keeps the 400 tier just below 550", () => {
    expect(getCreepBody(CreepRole.HARVESTER, 549)).toEqual(["work", "work", "carry", "move", "move"]);
  });

  it("returns role-specific bodies at the 550 tier", () => {
    expect(getCreepBody(CreepRole.HARVESTER, 550)).toEqual(["work", "work", "work", "carry", "carry", "move", "move", "move"]);
    expect(getCreepBody(CreepRole.BUILDER, 550)).toEqual(["work", "work", "work", "carry", "carry", "move", "move", "move"]);
    expect(getCreepBody(CreepRole.UPGRADER, 550)).toEqual(["work", "work", "work", "carry", "carry", "move", "move", "move"]);
    expect(getCreepBody(CreepRole.UPGRADER, 799)).toEqual(["work", "work", "work", "carry", "carry", "move", "move", "move"]);
  });

  it("returns the 12-part 800 body for every role at 800 energy", () => {
    for (const role of [CreepRole.HARVESTER, CreepRole.BUILDER, CreepRole.UPGRADER]) {
      const body = getCreepBody(role, 800);
      expect(body).toEqual(fullBody);
      expect(getBodyCost(body)).toBe(800);
      // 2 * MOVE >= 非 MOVE 部件数，满速移动。
      expect(body.filter((part) => part === "move").length * 2).toBeGreaterThanOrEqual(body.filter((part) => part !== "move").length);
    }
    expect(getCreepBody(CreepRole.UPGRADER, 1300)).toEqual(fullBody);
  });
});
