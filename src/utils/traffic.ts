interface MovementStep {
  next: RoomPosition;
  recover?: () => void;
}

type Tile = Pick<RoomPosition, "x" | "y">;

const steps = new Map<string, MovementStep>();
const reservations = new Map<string, Tile>();
let trafficTick = -1;

function resetTrafficIfNewTick(): void {
  if (trafficTick === Game.time) return;
  trafficTick = Game.time;
  steps.clear();
  reservations.clear();
}

/** tick 开始时登记原地装货的站位。 */
export function reserveMovementTile(roomName: string, tile: Tile): void {
  resetTrafficIfNewTick();
  reservations.set(roomName, tile);
}

export function getMovementReservation(roomName: string): Tile | undefined {
  resetTrafficIfNewTick();
  return reservations.get(roomName);
}

export function registerMovementStep(creep: Creep, next: RoomPosition, recover?: () => void): void {
  resetTrafficIfNewTick();
  steps.set(creep.id, { next, recover });
}

/** 角色提交意图后，再决定哪些受阻的 creep 需要改走临时绕行。 */
export function flushMovement(): void {
  resetTrafficIfNewTick();
  for (const { recover } of steps.values()) recover?.();
}

/** 检查下一格的占用者是否已提交反向移动。互换由引擎结算。 */
export function shouldDetour(creep: Creep, next: RoomPosition): boolean {
  const [occupant] = next.lookFor(LOOK_CREEPS);
  if (!occupant) return next.lookFor(LOOK_POWER_CREEPS).length > 0;
  return !steps.get(occupant.id)?.next.isEqualTo(creep.pos);
}
