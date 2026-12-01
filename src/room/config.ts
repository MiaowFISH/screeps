/**
 * 房间开关：Memory.config.rooms[roomName] 缺省视为启用。
 * 只有显式 `enabled: false` 才会跳过该房间。
 */
export function isRoomEnabled(memory: Memory, roomName: string): boolean {
  return memory.config?.rooms?.[roomName]?.enabled !== false;
}
