declare global {
  interface Memory {}

  interface CreepMemory {
    role?: string;
    room?: string;
    building?: boolean;
    working?: boolean;
    upgrading?: boolean;
    targetConstructionSite?: string; // ID of the construction site being built
    sourceId?: string; // ID of the assigned energy source for harvesters
  }
}

export enum CreepRole {
  BUILDER = "Builder",
  UPGRADER = "Upgrader",
  HARVESTER = "Harvester",
}
