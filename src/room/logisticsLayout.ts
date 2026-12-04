import type { Coord } from "./build.js";

export type MineJob = "mine-east" | "mine-west";
export type UpgradeJob = "upgrade-west" | "upgrade-east";
export type LogisticsJob = MineJob | UpgradeJob | "controller-carrier" | "mine-carrier";

interface MineLayout {
  source: Coord;
  box: Coord;
  dock: Coord;
}

export interface LogisticsLayout {
  hub: Coord;
  controllerBox: Coord;
  longLoad: Coord;
  longUnload: Coord;
  shortUnload: Coord;
  builderStand: Coord;
  builderWait: Coord;
  assemblyStand: Coord;
  carrierWait: Coord;
  upgrades: Record<UpgradeJob, Coord>;
  mines: Record<MineJob, MineLayout>;
}

export const E28S57_LOGISTICS: LogisticsLayout = {
  hub: { x: 31, y: 32 },
  controllerBox: { x: 25, y: 14 },
  longLoad: { x: 30, y: 32 },
  longUnload: { x: 26, y: 15 },
  shortUnload: { x: 31, y: 33 },
  builderStand: { x: 30, y: 31 },
  builderWait: { x: 28, y: 29 },
  assemblyStand: { x: 26, y: 14 },
  carrierWait: { x: 30, y: 33 },
  upgrades: {
    "upgrade-west": { x: 24, y: 13 },
    "upgrade-east": { x: 25, y: 13 },
  },
  mines: {
    "mine-east": { source: { x: 34, y: 39 }, box: { x: 35, y: 38 }, dock: { x: 35, y: 37 } },
    "mine-west": { source: { x: 31, y: 40 }, box: { x: 30, y: 39 }, dock: { x: 30, y: 38 } },
  },
};

export const LOGISTICS_LAYOUTS: Readonly<Partial<Record<string, LogisticsLayout>>> = { E28S57: E28S57_LOGISTICS };
export const MINE_JOBS: readonly MineJob[] = ["mine-east", "mine-west"];
export const UPGRADE_JOBS: readonly UpgradeJob[] = ["upgrade-west", "upgrade-east"];
