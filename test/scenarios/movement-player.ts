import { buildMovementMatrix, moveCreepTo } from "../../src/utils/path.js";
import { flushMovement, reserveMovementTile } from "../../src/utils/traffic.js";

export function loop(): void {
  const room = Game.rooms.W8N8;
  const a = Game.creeps.a;
  const b = Game.creeps.b;
  const scenario = (Memory as Memory & { scenario: string }).scenario;
  const east = new RoomPosition(24, 20, room.name);
  const west = new RoomPosition(10, 20, room.name);

  if (scenario === "terrain") {
    const matrix = buildMovementMatrix(room, 2, 2);
    if (matrix.get(17, 20) !== 3 || matrix.get(18, 19) !== 4) throw new Error("Creep occupancy changed the road or plain cost");
  } else if (scenario === "swap" || scenario === "stalled-swap" || scenario === "reverse-swap") {
    const bIsMoving = Game.time >= (scenario === "swap" ? 101 : 103);
    if (bIsMoving && scenario === "reverse-swap") moveCreepTo(b, west);
    moveCreepTo(a, east);
    if (bIsMoving && scenario !== "reverse-swap") moveCreepTo(b, west);
  } else if (scenario === "vacated") {
    moveCreepTo(a, east);
    if (Game.time === 104) {
      const exitDirection = a.pos.y < 20 ? BOTTOM : TOP;
      for (const creep of Object.values(Game.creeps)) {
        if (creep.name !== "a") creep.move(exitDirection);
      }
    }
  } else if (scenario === "reserved") {
    if (Game.time === 100) reserveMovementTile(room.name, b.pos);
    moveCreepTo(a, east);
    b.move(TOP);
  } else {
    throw new Error(`Unknown movement scenario: ${scenario}`);
  }
  flushMovement();
}
