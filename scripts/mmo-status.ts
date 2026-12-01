/**
 * Screeps MMO status report.
 *
 * Reads the `default` entry of screeps.json, queries the official HTTP API, and
 * prints a read-only snapshot of the account, its shard, room and code state.
 *
 * Usage:
 *   bun scripts/mmo-status.ts          # human readable
 *   bun scripts/mmo-status.ts --json   # machine readable
 */

import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { gunzipSync } from "node:zlib";

interface ScreepsConfig {
  token?: string;
  email?: string;
  username?: string;
  password?: string;
  protocol: string;
  hostname: string;
  port: number;
  path: string;
  branch: string;
}

interface AuthMeResponse {
  ok: 1;
  _id: string;
  username: string;
  gcl: number;
  cpu: number;
  cpuShard?: Record<string, number>;
  credits?: number;
  money?: number;
  subscriptionTokens?: number;
  powerExperimentations?: number;
  powerExperimentationTime?: number;
}

interface MemoryResponse {
  ok: 1;
  data: string;
}

interface CodeResponse {
  ok: 1;
  branch: string;
  modules: Record<string, string>;
}

interface OverviewResponse {
  ok: 1;
  shards: Record<string, { rooms: unknown[]; gametimes: Array<number | null> }>;
}

interface RoomObjectsResponse {
  ok: 1;
  objects: RoomObject[];
}

interface RoomObject {
  type: string;
  x: number;
  y: number;
  level?: number;
  user?: string | null;
  user_id?: string | null;
  energyCapacity?: number;
  structureType?: string;
}

interface RoomOverviewResponse {
  ok: 1;
  owner: unknown;
  stats: Record<string, unknown>;
  totals: Record<string, unknown>;
}

interface ShardsInfoResponse {
  ok: 1;
  shards: Array<{ name: string; cpuLimit: number | null; rooms: number; users: number; tick: number }>;
}

interface WorldStartRoomResponse {
  ok: 1;
  room: string[];
}

interface StatusReport {
  generatedAt: string;
  host: string;
  branch: string;
  shard: string;
  account: {
    id: string;
    username: string;
    gcl: { points: number; level: number };
    cpu: number;
    cpuShard: Record<string, number>;
    credits: number | null;
    subscriptionTokens: number | null;
    powerExperimentations: number | null;
  };
  worldStartRoom: string | null;
  ownedRooms: OwnedRoomReport[];
  code: {
    branch: string;
    moduleNames: string[];
    mainBytes: number;
    markers: Record<string, boolean>;
    localDistBytes: number | null;
    localDistMatches: boolean | null;
  };
  memory: {
    encoding: "gzip" | "plain";
    decodedBytes: number;
    creeps: number;
    value: unknown;
  };
  shards: ShardsInfoResponse["shards"];
}

interface OwnedRoomReport {
  room: string;
  rcl: number | null;
  controllerLevel: number | null;
  spawns: number;
  sources: { count: number; capacity: number } | null;
  creeps: { total: number; owners: string[] };
  activity: { energyHarvested: number; energyControl: number };
}

const CODE_MARKERS: Record<string, string> = {
  towerId: "e3891982c47ea10bca1c19f1",
  spawn1: "Spawn1",
  harvesterRole: '"Harvester"',
  builderRole: '"Builder"',
  upgraderRole: '"Upgrader"',
  roomEnergyLog: "Room Energy: ",
};

const levelFromGclPoints = (points: number): number => {
  // Official formula (used by the game client): control_points = (level - 1)^1.8 * 1e6
  const level = Math.floor((points / 1_000_000) ** (1 / 1.8)) + 1;
  return Number.isFinite(level) && level >= 1 ? level : 1;
};

const configs = JSON.parse(await readFile("screeps.json", "utf8")) as Record<string, ScreepsConfig>;
const config = configs.default;
if (!config) throw new Error('screeps.json has no "default" destination');
if (!config.token) throw new Error('Destination "default" has no token');

const base = `${config.protocol}://${config.hostname}:${config.port}${config.path.endsWith("/") ? config.path : `${config.path}/`}`;
const defaultHeaders: Record<string, string> = {
  "X-Token": config.token,
  ...(config.username ? { "X-Username": config.username } : {}),
};

const request = async <T>(path: string, init?: RequestInit): Promise<T> => {
  const response = await fetch(`${base}${path.replace(/^\/+/, "")}`, {
    ...init,
    headers: { ...defaultHeaders, ...(init?.headers as Record<string, string> | undefined) },
    signal: AbortSignal.timeout(20_000),
  });
  const body = await response.text();
  if (!response.ok) {
    throw new Error(`${path} failed with HTTP ${response.status}: ${body.slice(0, 400)}`);
  }
  try {
    return JSON.parse(body) as T;
  } catch {
    throw new Error(`${path} returned non-JSON (HTTP ${response.status}): ${body.slice(0, 400)}`);
  }
};

const shardFromStartRoom = (room: string | undefined): string | undefined => {
  const shard = room?.split("/")[0];
  return shard?.startsWith("shard") ? shard : undefined;
};

const decodeMemory = (data: string): { encoding: "gzip" | "plain"; value: unknown; decodedBytes: number } => {
  if (data.startsWith("gz:")) {
    const buffer = gunzipSync(Buffer.from(data.slice(3), "base64"));
    return { encoding: "gzip", value: JSON.parse(buffer.toString("utf8")), decodedBytes: buffer.byteLength };
  }
  const buffer = Buffer.from(data, "utf8");
  return { encoding: "plain", value: JSON.parse(buffer.toString("utf8")), decodedBytes: buffer.byteLength };
};

const countCreeps = (value: unknown): number => {
  if (value && typeof value === "object" && "creeps" in value) {
    const creeps = (value as { creeps?: unknown }).creeps;
    if (creeps && typeof creeps === "object") return Object.keys(creeps).length;
  }
  return 0;
};

const sumStat = (stats: Record<string, unknown>, key: string): number => {
  const series = stats[key];
  if (!Array.isArray(series)) return 0;
  return series.reduce((total: number, point) => {
    const value = (point as { value?: unknown }).value;
    return total + (typeof value === "number" ? value : 0);
  }, 0);
};

const roomNameOf = (entry: unknown): string | null => {
  if (typeof entry === "string") return entry;
  if (entry && typeof entry === "object") {
    const record = entry as { room?: unknown; name?: unknown };
    if (typeof record.room === "string") return record.room;
    if (typeof record.name === "string") return record.name;
  }
  return null;
};

const levelOf = (entry: unknown): number | null => {
  if (entry && typeof entry === "object") {
    const level = (entry as { level?: unknown }).level;
    if (typeof level === "number") return level;
  }
  return null;
};

const formatNumber = (value: number): string => value.toLocaleString("en-US");

const me = await request<AuthMeResponse>("api/auth/me");
const worldStart = await request<WorldStartRoomResponse>("api/user/world-start-room");
const shardsInfo = await request<ShardsInfoResponse>("api/game/shards/info");

const startRoomEntry = worldStart.room?.[0];
const shard = shardFromStartRoom(startRoomEntry) ?? Object.keys(me.cpuShard ?? {})[0] ?? "shard0";

const [memoryResponse, codeResponse, overviewResponse] = await Promise.all([
  request<MemoryResponse>(`api/user/memory?shard=${encodeURIComponent(shard)}`),
  request<CodeResponse>(`api/user/code?branch=${encodeURIComponent(config.branch)}`),
  request<OverviewResponse>(`api/user/overview?shard=${encodeURIComponent(shard)}`),
]);

const memory = decodeMemory(memoryResponse.data);
const modules = codeResponse.modules ?? {};
const main = modules.main ?? "";
const markers = Object.fromEntries(Object.entries(CODE_MARKERS).map(([name, marker]) => [name, main.includes(marker)]));

let localDistBytes: number | null = null;
let localDistMatches: boolean | null = null;
if (existsSync("dist/main.cjs")) {
  const localDist = await readFile("dist/main.cjs", "utf8");
  localDistBytes = Buffer.byteLength(localDist);
  localDistMatches = localDist === main;
}

const overviewRooms = overviewResponse.shards[shard]?.rooms ?? [];
const ownedRooms: OwnedRoomReport[] = [];
for (const entry of overviewRooms) {
  const room = roomNameOf(entry);
  if (!room) continue;

  const [roomOverview, roomObjects] = await Promise.all([
    request<RoomOverviewResponse>(`api/game/room-overview?room=${encodeURIComponent(room)}&shard=${encodeURIComponent(shard)}&interval=1440`),
    request<RoomObjectsResponse>(`api/game/room-objects?room=${encodeURIComponent(room)}&shard=${encodeURIComponent(shard)}`),
  ]);

  const objects = roomObjects.objects ?? [];
  const controller = objects.find((object) => object.type === "controller");
  const sources = objects.filter((object) => object.type === "source");
  const creeps = objects.filter((object) => object.type === "creep");

  ownedRooms.push({
    room,
    rcl: levelOf(entry),
    controllerLevel: controller?.level ?? null,
    spawns: objects.filter((object) => object.type === "spawn").length,
    sources: sources.length > 0 ? { count: sources.length, capacity: sources.reduce((total, source) => total + (source.energyCapacity ?? 0), 0) } : null,
    creeps: {
      total: creeps.length,
      owners: [...new Set(creeps.map((creep) => creep.user).filter((user): user is string => typeof user === "string"))],
    },
    activity: {
      energyHarvested: sumStat(roomOverview.stats, "energyHarvested"),
      energyControl: sumStat(roomOverview.stats, "energyControl"),
    },
  });
}

const report: StatusReport = {
  generatedAt: new Date().toISOString(),
  host: config.hostname,
  branch: config.branch,
  shard,
  account: {
    id: me._id,
    username: me.username,
    gcl: { points: me.gcl, level: levelFromGclPoints(me.gcl) },
    cpu: me.cpu,
    cpuShard: me.cpuShard ?? {},
    credits: me.credits ?? null,
    subscriptionTokens: me.subscriptionTokens ?? null,
    powerExperimentations: me.powerExperimentations ?? null,
  },
  worldStartRoom: startRoomEntry ?? null,
  ownedRooms,
  code: {
    branch: codeResponse.branch ?? config.branch,
    moduleNames: Object.keys(modules),
    mainBytes: Buffer.byteLength(main),
    markers,
    localDistBytes,
    localDistMatches,
  },
  memory: {
    encoding: memory.encoding,
    decodedBytes: memory.decodedBytes,
    creeps: countCreeps(memory.value),
    value: memory.value,
  },
  shards: shardsInfo.shards,
};

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(report, null, 2));
} else {
  const lines: string[] = [];
  lines.push(`Screeps MMO status — ${report.host} / branch ${report.branch}`);
  lines.push(`Generated: ${report.generatedAt}`);
  lines.push("");
  lines.push("Account");
  lines.push(`  Username: ${report.account.username} (${report.account.id})`);
  lines.push(`  GCL: ${report.account.gcl.level} (${formatNumber(report.account.gcl.points)} control points; level derived from official formula)`);
  lines.push(
    `  CPU: ${report.account.cpu} (per shard: ${
      Object.entries(report.account.cpuShard)
        .map(([name, limit]) => `${name}=${limit}`)
        .join(", ") || "none"
    })`,
  );
  lines.push(`  Credits: ${report.account.credits ?? "n/a"}; subscription tokens: ${report.account.subscriptionTokens ?? "n/a"}`);
  lines.push(`  Shard: ${report.shard}`);
  lines.push(`  World start room: ${report.worldStartRoom ?? "none"}`);
  lines.push("");
  lines.push("Rooms");
  if (ownedRooms.length === 0) {
    lines.push("  Owned rooms: none");
  } else {
    for (const room of ownedRooms) {
      const sources = room.sources ? `${room.sources.count} source(s), ${formatNumber(room.sources.capacity)} capacity` : "no source data";
      lines.push(
        `  ${room.room}: RCL ${room.rcl ?? "?"} (controller ${room.controllerLevel ?? "?"}), ${room.spawns} spawn(s), ${sources}, ${room.creeps.total} creep(s), energy harvested(1440) ${formatNumber(room.activity.energyHarvested)}`,
      );
    }
  }
  lines.push("");
  lines.push("Code");
  lines.push(`  Branch: ${report.code.branch}; modules: ${report.code.moduleNames.join(", ") || "none"}; main: ${formatNumber(report.code.mainBytes)} bytes`);
  lines.push(
    `  Repo markers: ${Object.entries(report.code.markers)
      .map(([name, present]) => `${name}=${present ? "yes" : "no"}`)
      .join(", ")}`,
  );
  lines.push(
    `  Local dist/main.cjs: ${report.code.localDistBytes === null ? "missing" : `${formatNumber(report.code.localDistBytes)} bytes, matches deployed=${report.code.localDistMatches}`}`,
  );
  lines.push("");
  lines.push("Memory");
  lines.push(`  Encoding: ${report.memory.encoding}; decoded: ${formatNumber(report.memory.decodedBytes)} bytes; creeps: ${report.memory.creeps}`);
  lines.push(`  ${JSON.stringify(report.memory.value)}`);
  lines.push("");
  lines.push("Shards");
  for (const shardInfo of report.shards) {
    lines.push(
      `  ${shardInfo.name}: tick ${shardInfo.tick.toFixed(0)}, rooms ${shardInfo.rooms}, users ${shardInfo.users}, cpuLimit ${shardInfo.cpuLimit ?? "n/a"}`,
    );
  }
  console.log(lines.join("\n"));
}
