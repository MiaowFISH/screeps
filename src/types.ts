declare global {
  /** 单房间配置；缺省视为启用。 */
  interface RoomConfig {
    enabled?: boolean;
  }

  /** Memory.config：只放运行期真正读取的配置。 */
  interface MemoryConfig {
    /** 按房间开关，例如 config.rooms["W9N9"] = { enabled: false }。 */
    rooms?: Record<string, RoomConfig>;
  }

  /** Memory.stats 里的单房间快照。 */
  interface RoomStats {
    rcl: number;
    energyAvailable: number;
    energyCapacityAvailable: number;
  }

  /** Memory.stats：每 tick 覆盖写的 CPU / 经济快照。 */
  interface MemoryStats {
    time: number;
    cpu: {
      used: number;
      limit: number;
      bucket: number;
    };
    /** 清理后 Memory.creeps 的条目数：含正在孵化的 creep，与 Game.creeps 的数量可能不同。 */
    creeps: number;
    rooms: Record<string, RoomStats>;
  }

  /** 单房间运行期状态；缺省视为空。 */
  interface RoomMemory {
    /** spawn 开始等待目标身体成本的 tick；undefined 表示未在等待。 */
    spawnWaitSince?: number;
  }

  interface Memory {
    /** Memory 结构版本；旧 Memory 视为 0，由 migrateMemory 升级。 */
    version?: number;
    config?: MemoryConfig;
    stats?: MemoryStats;
  }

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
