import { describe, expect, it } from "vitest";

import { CreepRole } from "../src/types";
import { getCreepBody } from "../src/utils/body";

const basicBody = ["work", "carry", "move"];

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
    expect(getCreepBody(CreepRole.UPGRADER, 1200)).toEqual(["work", "work", "work", "carry", "carry", "move", "move", "move"]);
  });
});
