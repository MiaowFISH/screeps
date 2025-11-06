declare global {
  interface Memory {

  }

  interface CreepMemory {
    role?: string;
    room?: string;
    building?: boolean;
    working?: boolean;
    upgrading?: boolean
  }
}



export enum CreepRole {
    MINER = "Miner",
  UPGRADER="Upgrader",
  BUILDER="Builder"
}
