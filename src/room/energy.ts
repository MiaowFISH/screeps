/** spawn 为产兵保留的最低能量。 */
export const SPAWN_ENERGY_RESERVE = 300;

/** 单次取能的最小支取量；低于它不值得跑一趟，回退采集。 */
export const MIN_WITHDRAW_ENERGY = 50;

/** tower 低于该能量时排在 storage 之前补能；高于它只作为最后的余量仓库。 */
export const TOWER_ENERGY_PRIORITY_THRESHOLD = 600;

/** 顺路拾取掉落能量/墓碑能量的最小数量。 */
export const MIN_PICKUP_ENERGY = 50;

/** 拾取掉落能量/墓碑只考虑该射程内的目标，避免脱离采集路线。 */
export const LOOSE_ENERGY_PICKUP_RANGE = 5;

/**
 * builder 空手等待 harvester 投递的 tick 上限。
 * E28S57 的 source 到 spawn 约 8-9 格，1 MOVE 身体往返约 16-18 tick；
 * 25 tick 覆盖回程、投递和少量拥堵余量，超过后回退采矿，避免永久等待。
 */
export const ENERGY_WAIT_TICKS = 25;

export interface EnergyWaitInput {
  /** 本房存活 + 孵化中的 harvester 数量。 */
  harvesterCount: number;
  energyCapacityAvailable: number;
  waitTicks: number;
  freeCapacity: number;
}

/**
 * builder 空手时是否应停在 spawn/extension 附近等待投递。
 * 调用方保证 creep 当前能量为 0；freeCapacity 用于排除满仓。
 * 没有 harvester、没有 extension（容量 300）、等待超时或没有空位时返回 false。
 */
export function shouldWaitForEnergy(input: EnergyWaitInput): boolean {
  return input.harvesterCount > 0 && input.energyCapacityAvailable > SPAWN_ENERGY_RESERVE && input.freeCapacity > 0 && input.waitTicks < ENERGY_WAIT_TICKS;
}

/** 取能判定所需的最小结构契约：只有 extension/spawn 会命中。 */
export interface EnergyPickup {
  structureType: StructureConstant;
  store?: { getUsedCapacity(resource?: ResourceConstant): number | null };
  /** spawn 是否正在孵化；其他结构忽略。 */
  spawning?: unknown;
}

export interface PickupOptions {
  /** 允许从 spawn 取能；默认 false，产兵优先。 */
  allowSpawn?: boolean;
}

/** 房间层面的取能额度：只花超过产兵预留的能量，避免饿死产兵。 */
export function getWithdrawAllowance(roomEnergyAvailable: number, reserve: number = SPAWN_ENERGY_RESERVE): number {
  return Math.max(0, roomEnergyAvailable - reserve);
}

/**
 * 本 tick 实际支取量：受 creep 剩余容量与房间额度共同限制。
 * 支取量低于 MIN_WITHDRAW_ENERGY 时不取（回退采集），除非 creep 本身装不下更多。
 * @param reserve 产兵预留；spawn 攒大身体时会临时抬高
 */
export function getWithdrawAmount(freeCapacity: number, roomEnergyAvailable: number, reserve: number = SPAWN_ENERGY_RESERVE): number {
  const amount = Math.min(freeCapacity, getWithdrawAllowance(roomEnergyAvailable, reserve));
  if (amount < MIN_WITHDRAW_ENERGY && freeCapacity >= MIN_WITHDRAW_ENERGY) return 0;
  return amount;
}

/**
 * 结构能否作为 builder/upgrader 的取能来源：
 * - extension：存量至少覆盖本次计划支取量（计划量超过单目标能提供的 50 时按 50 要求），避免只取到零头就跑一趟；
 * - storage/container：不属于产兵缓冲，有足够存量即可取，调用方用房间产兵额度约束 extension/spawn；
 * - tower：永不，能量留给防御；
 * - spawn：默认不允许；allowSpawn 时要求空闲，且取走 withdrawAmount 后仍保留 SPAWN_ENERGY_RESERVE；
 * - 其他结构不参与。
 */
export function canWithdrawEnergy(structure: EnergyPickup, withdrawAmount: number, options: PickupOptions = {}): boolean {
  const energy = structure.store?.getUsedCapacity(RESOURCE_ENERGY) ?? 0;
  if (structure.structureType === STRUCTURE_EXTENSION) return energy >= Math.min(withdrawAmount, MIN_WITHDRAW_ENERGY);
  if (structure.structureType === STRUCTURE_STORAGE || structure.structureType === STRUCTURE_CONTAINER) {
    return energy >= Math.min(withdrawAmount, MIN_WITHDRAW_ENERGY);
  }
  if (structure.structureType === STRUCTURE_SPAWN) {
    if (!options.allowSpawn || structure.spawning) return false;
    return energy - Math.min(withdrawAmount, energy) >= SPAWN_ENERGY_RESERVE;
  }
  return false;
}

/** 过滤出本 tick 可取能的结构，保持输入顺序。 */
export function filterEnergyPickups<T extends EnergyPickup>(structures: readonly T[], withdrawAmount: number, options: PickupOptions = {}): T[] {
  return structures.filter((structure) => canWithdrawEnergy(structure, withdrawAmount, options));
}
