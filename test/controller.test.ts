import { describe, expect, it } from "vitest";

import { CONTROLLER_TOPUP_THRESHOLD, controllerNeedsTopUp, selectUpgraderMode } from "../src/room/controller";

describe("controllerNeedsTopUp", () => {
  it("uses the 3000 tick boundary", () => {
    expect(CONTROLLER_TOPUP_THRESHOLD).toBe(3000);
    expect(controllerNeedsTopUp({ ticksToDowngrade: 3000 })).toBe(true);
    expect(controllerNeedsTopUp({ ticksToDowngrade: 3001 })).toBe(false);
  });
});

describe("selectUpgraderMode", () => {
  it("upgrades near downgrade and fills otherwise", () => {
    expect(selectUpgraderMode({ ticksToDowngrade: 3000 })).toBe("upgrade");
    expect(selectUpgraderMode({ ticksToDowngrade: 3001 })).toBe("filler");
    expect(selectUpgraderMode(undefined)).toBe("filler");
  });
});
