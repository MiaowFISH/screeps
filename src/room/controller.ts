/**
 * RCL2 控制器约 10000 tick 不充能会降级；3000 tick 留足提前量。
 * 低于阈值时才让 upgrader 升级，避免平时把能量耗在控制器上。
 */
export const CONTROLLER_TOPUP_THRESHOLD = 3000;

export interface ControllerDowngradeLike {
  ticksToDowngrade: number;
}

/** 纯函数：控制器是否接近降级，需要充能。 */
export function controllerNeedsTopUp(controller: ControllerDowngradeLike): boolean {
  return controller.ticksToDowngrade <= CONTROLLER_TOPUP_THRESHOLD;
}

export type UpgraderMode = "upgrade" | "filler";

/** 纯函数：需要 topup 时升级控制器，否则转为采集/填充建筑。 */
export function selectUpgraderMode(controller: ControllerDowngradeLike | undefined): UpgraderMode {
  return controller !== undefined && controllerNeedsTopUp(controller) ? "upgrade" : "filler";
}
