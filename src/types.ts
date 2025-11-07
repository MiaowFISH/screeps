declare global {
  interface Memory {}

  interface CreepMemory {
    role?: string;
    room?: string;
    building?: boolean;
    working?: boolean;
    upgrading?: boolean;
  }
}

export enum CreepRole {
  BUILDER = "Builder",
  UPGRADER = "Upgrader",
  HARVESTER = "Harvester"
}
