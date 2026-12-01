export interface CpuSnapshot {
  used: number;
  limit: number;
  bucket: number;
}

export interface RoomSnapshot {
  name: string;
  rcl: number;
  energyAvailable: number;
  energyCapacityAvailable: number;
}

/**
 * 构造 Memory.stats。每 tick 覆盖写，输入全部来自调用方，便于单测。
 */
export function buildMemoryStats(time: number, cpu: CpuSnapshot, creepCount: number, rooms: readonly RoomSnapshot[]): MemoryStats {
  const roomStats: Record<string, RoomStats> = {};
  for (const room of rooms) {
    roomStats[room.name] = {
      rcl: room.rcl,
      energyAvailable: room.energyAvailable,
      energyCapacityAvailable: room.energyCapacityAvailable,
    };
  }

  return {
    time,
    cpu: { used: cpu.used, limit: cpu.limit, bucket: cpu.bucket },
    creeps: creepCount,
    rooms: roomStats,
  };
}
