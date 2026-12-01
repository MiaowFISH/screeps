/** 当前 Memory 结构版本；没有 version 字段的旧 Memory 视为 0。 */
export const CURRENT_MEMORY_VERSION = 1;

/**
 * 版本号 -> 从上一版升级到该版本的迁移。
 * 只搭骨架：不重命名现有字段，只补齐本轮需要的新结构。
 */
const migrations: Record<number, (memory: Memory) => void> = {
  1: (memory) => {
    memory.config = memory.config ?? {};
  },
};

/**
 * 返回 Memory.creeps 中应删除的 creep 名。
 * 正在孵化的名字一律保留：官方 MMO 引擎的 Game.creeps 不包含孵化中的 creep，
 * 若只看 liveCreepNames 会在 spawnCreep 后第一 tick 删掉待孵化 creep 的 role。
 */
export function findDeadCreepMemoryNames(
  creepMemoryNames: readonly string[],
  liveCreepNames: ReadonlySet<string>,
  spawningNames: ReadonlySet<string>,
): string[] {
  const deadNames: string[] = [];
  for (const name of creepMemoryNames) {
    if (liveCreepNames.has(name) || spawningNames.has(name)) continue;
    deadNames.push(name);
  }
  return deadNames;
}

/**
 * 幂等迁移：重复调用不会重复应用。
 * @returns 迁移后的版本号
 */
export function migrateMemory(memory: Memory): number {
  let version = memory.version ?? 0;
  while (version < CURRENT_MEMORY_VERSION) {
    const next = version + 1;
    migrations[next]?.(memory);
    version = next;
    memory.version = version;
  }
  memory.version = version;
  return version;
}
