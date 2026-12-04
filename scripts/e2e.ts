import { spawnSync } from "node:child_process";
import { gunzipSync } from "node:zlib";

import { CURRENT_MEMORY_VERSION } from "../src/memory.ts";
import { isRecord } from "./guards.ts";
import { apiBase, loadDestination, uploadCode, type ScreepsConfig } from "./push.ts";

const ALLOWED_ROLES = ["Harvester", "Builder", "Upgrader", "Carrier"];
const ALLOWED_ROLE_SET = new Set(ALLOWED_ROLES);

interface Options {
  dest: string;
  ticks: number;
  pollMs: number;
  room?: string;
  help: boolean;
}

interface Check {
  name: string;
  ok: boolean;
  detail: string;
}

interface CreepCountSample {
  time: number;
  count: number;
}

interface RoomObject {
  type?: string;
  room?: string;
  name?: string;
  store?: { energy?: number };
  spawning?: { name?: string; needTime?: number; remainingTime?: number } | null;
}

interface SpawnEnergySample {
  time: number;
  energy: number | null;
  spawning: string | null;
}

interface E2eReport {
  ok: boolean;
  destination: string;
  branch?: string;
  ticksRequested: number;
  stage: string;
  error?: string;
  build?: { durationMs: number; output: string };
  upload?: { bytes: number };
  timing?: { startedAt: string; durationMs: number };
  game?: {
    startTime: number;
    endTime: number;
    elapsedTicks: number;
    samples: CreepCountSample[];
  };
  memory?: {
    creepCount: number;
    roles: Record<string, number>;
    rooms: string[];
    invalidRoles: Array<{ name: string; role?: string }>;
    version?: number;
    stats?: { time?: number; cpu?: { used?: number; limit?: number; bucket?: number }; creeps?: number; rooms?: Record<string, unknown> };
    bootstrap?: {
      room?: string;
      harvesters: Array<{ name: string; room?: string; sourceId?: string }>;
    };
  };
  spawn?: {
    found: boolean;
    rooms: string[];
    details: Array<{ room?: string; name?: string; spawning: string | null }>;
    energySamples?: SpawnEnergySample[];
  };
  checks: Check[];
}

interface MemoryLike {
  creeps?: Record<string, unknown>;
  rooms?: Record<string, unknown>;
  version?: unknown;
  stats?: unknown;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function parseOptions(argv: string[]): Options {
  const options: Options = { dest: "pserver", ticks: 30, pollMs: 500, help: false };
  for (let index = 0; index < argv.length; index += 1) {
    const argument = argv[index];
    if (argument === "--dest") {
      const value = argv[index + 1];
      if (!value) throw new Error("--dest requires a value");
      options.dest = value;
      index += 1;
    } else if (argument === "--room") {
      const value = argv[index + 1];
      if (!value) throw new Error("--room requires a value");
      options.room = value;
      index += 1;
    } else if (argument === "--ticks") {
      const value = argv[index + 1];
      const ticks = Number(value);
      if (!Number.isInteger(ticks) || ticks <= 0) throw new Error(`--ticks must be a positive integer, got: ${value}`);
      options.ticks = ticks;
      index += 1;
    } else if (argument === "--poll-ms") {
      const value = argv[index + 1];
      const pollMs = Number(value);
      if (!Number.isInteger(pollMs) || pollMs <= 0) throw new Error(`--poll-ms must be a positive integer, got: ${value}`);
      options.pollMs = pollMs;
      index += 1;
    } else if (argument === "--help" || argument === "-h") {
      options.help = true;
    } else {
      throw new Error(`Unknown argument: ${argument}`);
    }
  }
  return options;
}

function printUsage(): void {
  console.log(`Usage: bun scripts/e2e.ts [options]

Builds the bot, uploads it to a Screeps server, waits for Game.time to advance,
then asserts the live Memory state.

Options:
  --dest <name>   Destination from screeps.json (default: pserver)
  --ticks <n>     Ticks to wait for (default: 30)
  --poll-ms <n>   Poll interval in milliseconds (default: 500)
  --room <name>   Assert bootstrap state for this room (Memory.version/stats, harvester, spawn energy)
  --help, -h      Show this help`);
}

function requestHeaders(config: ScreepsConfig): Record<string, string> {
  if (!config.token) throw new Error("Destination has no persistent token; sign-in is not supported by e2e");
  return {
    "X-Token": config.token,
    ...(config.username ? { "X-Username": config.username } : {}),
  };
}

async function requestJson(config: ScreepsConfig, path: string): Promise<unknown> {
  const response = await fetch(`${apiBase(config)}${path}`, { headers: requestHeaders(config) });
  const text = await response.text();
  if (!response.ok) {
    throw new Error(`GET ${path} failed: HTTP ${response.status}: ${text.slice(0, 500)}`);
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    throw new Error(`GET ${path} returned non-JSON: ${text.slice(0, 500)}`);
  }
}

async function getGameTime(config: ScreepsConfig): Promise<number> {
  const payload = await requestJson(config, "api/game/time");
  if (!isRecord(payload) || payload.ok !== 1 || typeof payload.time !== "number") {
    throw new Error(`Game time API returned an unexpected payload: ${JSON.stringify(payload).slice(0, 500)}`);
  }
  return payload.time;
}

async function getMemory(config: ScreepsConfig): Promise<MemoryLike> {
  const payload = await requestJson(config, "api/user/memory");
  if (!isRecord(payload) || payload.ok !== 1) {
    throw new Error(`Memory API returned an unexpected payload: ${JSON.stringify(payload).slice(0, 500)}`);
  }

  let data = payload.data;
  if (typeof data === "string") {
    let text = data;
    if (text.startsWith("gz:")) {
      try {
        text = gunzipSync(Buffer.from(text.slice(3), "base64")).toString("utf8");
      } catch (error) {
        throw new Error(`Failed to gunzip Memory data: ${errorMessage(error)}; raw prefix: ${data.slice(0, 80)}`);
      }
    }
    try {
      data = JSON.parse(text) as unknown;
    } catch (error) {
      throw new Error(`Memory data is not JSON: ${errorMessage(error)}; prefix: ${text.slice(0, 200)}`);
    }
  }

  if (!isRecord(data)) {
    throw new Error(`Memory payload is not an object: ${JSON.stringify(data).slice(0, 300)}`);
  }
  return data;
}

async function getRoomObjects(config: ScreepsConfig, room: string): Promise<RoomObject[]> {
  const payload = await requestJson(config, `api/game/room-objects?room=${encodeURIComponent(room)}`);
  if (!isRecord(payload) || !Array.isArray(payload.objects)) {
    throw new Error(`Room objects API failed for ${room}: ${JSON.stringify(payload).slice(0, 500)}`);
  }
  return payload.objects as RoomObject[];
}

async function sampleSpawnEnergy(config: ScreepsConfig, room: string, time: number): Promise<SpawnEnergySample> {
  const objects = await getRoomObjects(config, room);
  const spawn = objects.find((object) => object.type === "spawn");
  const energy = spawn && isRecord(spawn.store) && typeof spawn.store.energy === "number" ? spawn.store.energy : null;
  return { time, energy, spawning: spawn?.spawning?.name ?? null };
}

function getCreeps(memory: MemoryLike): Record<string, unknown> {
  return isRecord(memory.creeps) ? memory.creeps : {};
}

function countCreeps(memory: MemoryLike): number {
  return Object.keys(getCreeps(memory)).length;
}

function countRoles(memory: MemoryLike): { roles: Record<string, number>; invalidRoles: Array<{ name: string; role?: string }> } {
  const roles: Record<string, number> = {};
  const invalidRoles: Array<{ name: string; role?: string }> = [];
  for (const [name, value] of Object.entries(getCreeps(memory))) {
    const role = isRecord(value) && typeof value.role === "string" ? value.role : undefined;
    if (role) {
      roles[role] = (roles[role] ?? 0) + 1;
    }
    if (!role || !ALLOWED_ROLE_SET.has(role)) {
      invalidRoles.push({ name, role });
    }
  }
  return { roles, invalidRoles };
}

function addRoom(rooms: Set<string>, value: unknown): void {
  if (typeof value === "string" && value.length > 0) rooms.add(value);
}

function collectRooms(memory: MemoryLike): string[] {
  const rooms = new Set<string>();
  for (const value of Object.values(getCreeps(memory))) {
    if (!isRecord(value)) continue;
    addRoom(rooms, value.room);
    const move = value._move;
    if (isRecord(move)) {
      addRoom(rooms, move.room);
      if (isRecord(move.dest)) addRoom(rooms, move.dest.room);
    }
  }
  if (isRecord(memory.rooms)) {
    for (const room of Object.keys(memory.rooms)) addRoom(rooms, room);
  }
  return [...rooms].sort();
}

async function collectObservedRooms(config: ScreepsConfig, memory: MemoryLike): Promise<string[]> {
  const rooms = collectRooms(memory);
  if (rooms.length > 0) return rooms;

  const payload = await requestJson(config, "api/user/world-start-room");
  if (!isRecord(payload) || payload.ok !== 1 || !Array.isArray(payload.room)) {
    throw new Error(`world-start-room API returned an unexpected payload: ${JSON.stringify(payload).slice(0, 500)}`);
  }
  const discovered = new Set<string>();
  for (const room of payload.room) addRoom(discovered, room);
  return [...discovered].sort();
}

function sleep(ms: number): Promise<void> {
  const { promise, resolve } = Promise.withResolvers<void>();
  setTimeout(resolve, ms);
  return promise;
}

function runBuild(report: E2eReport): void {
  const started = performance.now();
  const result = spawnSync(process.execPath, ["run", "build"], { encoding: "utf8" });
  const durationMs = Math.round(performance.now() - started);
  const output = `${result.stdout ?? ""}${result.stderr ?? ""}`.trim();
  if (result.error) {
    throw new Error(`Failed to start build: ${result.error.message}`);
  }
  if (result.status !== 0) {
    throw new Error(`Build failed with exit code ${result.status}:\n${output}`);
  }
  if (output) process.stderr.write(`${output}\n`);
  report.build = { durationMs, output };
  report.checks.push({ name: "build", ok: true, detail: `${durationMs} ms` });
}

function formatRoles(roles: Record<string, number>): string {
  const entries = Object.entries(roles).sort(([left], [right]) => left.localeCompare(right));
  return entries.length === 0 ? "none" : entries.map(([role, count]) => `${role}=${count}`).join(", ");
}

function printSummary(report: E2eReport): void {
  const verdict = report.ok ? "PASS" : "FAIL";
  console.log(`E2E ${verdict} dest=${report.destination}${report.branch ? ` branch=${report.branch}` : ""}`);
  for (const check of report.checks) {
    console.log(`  [${check.ok ? "PASS" : "FAIL"}] ${check.name}: ${check.detail}`);
  }
  if (report.game) {
    console.log(`  Game.time ${report.game.startTime} -> ${report.game.endTime} (+${report.game.elapsedTicks} ticks, requested ${report.ticksRequested})`);
  }
  if (report.memory) {
    console.log(`  Memory.creeps: ${report.memory.creepCount} (${formatRoles(report.memory.roles)})`);
    if (report.memory.version !== undefined) console.log(`  Memory.version: ${report.memory.version}`);
    if (report.memory.stats) console.log(`  Memory.stats: time=${String(report.memory.stats.time)} cpu.used=${String(report.memory.stats.cpu?.used)}`);
    if (report.memory.bootstrap) {
      console.log(`  Bootstrap ${report.memory.bootstrap.room ?? "?"}: ${JSON.stringify(report.memory.bootstrap.harvesters)}`);
    }
    if (report.memory.rooms.length > 0) console.log(`  Rooms: ${report.memory.rooms.join(", ")}`);
  }
  if (report.spawn) {
    if (report.spawn.found) {
      console.log(`  Spawns: ${report.spawn.details.map((spawn) => `${spawn.room}/${spawn.name ?? "?"} (${spawn.spawning ?? "idle"})`).join(", ")}`);
    } else {
      console.log("  Spawns: none found in observed rooms");
    }
    if (report.spawn.energySamples && report.spawn.energySamples.length > 0) {
      console.log(`  Spawn energy samples: ${JSON.stringify(report.spawn.energySamples)}`);
    }
  }
  if (report.error) console.log(`  Error: ${report.error}`);
}

async function main(): Promise<number> {
  let options: Options;
  try {
    options = parseOptions(process.argv.slice(2));
  } catch (error) {
    console.error(`Argument error: ${errorMessage(error)}`);
    printUsage();
    return 1;
  }
  if (options.help) {
    printUsage();
    return 0;
  }

  const startedAt = new Date();
  const startedMs = performance.now();
  const report: E2eReport = {
    ok: false,
    destination: options.dest,
    ticksRequested: options.ticks,
    stage: "load-config",
    checks: [],
  };

  try {
    const config = await loadDestination(options.dest);
    report.branch = config.branch;

    report.stage = "build";
    runBuild(report);

    report.stage = "upload";
    const upload = await uploadCode(options.dest);
    report.upload = { bytes: upload.bytes };
    report.checks.push({
      name: "upload",
      ok: true,
      detail: `${(upload.bytes / 1024).toFixed(1)} KiB to ${upload.destination} (${upload.branch})`,
    });

    report.stage = "observe";
    const startTime = await getGameTime(config);
    const initialMemory = await getMemory(config);
    const samples: CreepCountSample[] = [{ time: startTime, count: countCreeps(initialMemory) }];
    const spawnEnergySamples: SpawnEnergySample[] = [];
    if (options.room) spawnEnergySamples.push(await sampleSpawnEnergy(config, options.room, startTime));
    const deadline = Date.now() + Math.max(60_000, options.ticks * 2000);

    let endTime = startTime;
    let endMemory = initialMemory;
    while (endTime - startTime < options.ticks) {
      if (Date.now() > deadline) {
        throw new Error(`Timed out waiting for ${options.ticks} ticks (Game.time ${startTime} -> ${endTime}, samples: ${JSON.stringify(samples)})`);
      }
      await sleep(options.pollMs);
      endTime = await getGameTime(config);
      endMemory = await getMemory(config);
      samples.push({ time: endTime, count: countCreeps(endMemory) });
      if (options.room) spawnEnergySamples.push(await sampleSpawnEnergy(config, options.room, endTime));
    }

    report.game = { startTime, endTime, elapsedTicks: endTime - startTime, samples };

    report.stage = "assert-time";
    report.checks.push({
      name: "time-advance",
      ok: endTime - startTime >= options.ticks,
      detail: `${startTime} -> ${endTime} (+${endTime - startTime}, requested ${options.ticks})`,
    });

    report.stage = "assert-memory";
    const creepCount = countCreeps(endMemory);
    const { roles, invalidRoles } = countRoles(endMemory);
    const rooms = await collectObservedRooms(config, endMemory);
    const memoryVersion = typeof endMemory.version === "number" ? endMemory.version : undefined;
    const stats = isRecord(endMemory.stats) ? endMemory.stats : undefined;
    const statsCpu = stats && isRecord(stats.cpu) ? stats.cpu : undefined;
    const statsRooms = stats && isRecord(stats.rooms) ? stats.rooms : undefined;
    const statsSummary = stats
      ? {
          time: typeof stats.time === "number" ? stats.time : undefined,
          cpu: statsCpu
            ? {
                used: typeof statsCpu.used === "number" ? statsCpu.used : undefined,
                limit: typeof statsCpu.limit === "number" ? statsCpu.limit : undefined,
                bucket: typeof statsCpu.bucket === "number" ? statsCpu.bucket : undefined,
              }
            : undefined,
          creeps: typeof stats.creeps === "number" ? stats.creeps : undefined,
          rooms: statsRooms,
        }
      : undefined;

    const targetHarvesters: Array<{ name: string; room?: string; sourceId?: string }> = [];
    if (options.room) {
      for (const [name, value] of Object.entries(getCreeps(endMemory))) {
        if (!isRecord(value) || value.role !== "Harvester") continue;
        if (!name.includes(options.room)) continue;
        targetHarvesters.push({
          name,
          room: typeof value.room === "string" ? value.room : undefined,
          sourceId: typeof value.sourceId === "string" ? value.sourceId : undefined,
        });
      }
    }

    report.memory = {
      creepCount,
      roles,
      rooms,
      invalidRoles,
      version: memoryVersion,
      stats: statsSummary,
      bootstrap: options.room ? { room: options.room, harvesters: targetHarvesters } : undefined,
    };
    report.checks.push({
      name: "creeps-non-empty",
      ok: creepCount > 0,
      detail: `${creepCount} creep(s), roles: ${formatRoles(roles)}`,
    });
    report.checks.push({
      name: "memory-version",
      ok: memoryVersion === CURRENT_MEMORY_VERSION,
      detail: `Memory.version=${String(memoryVersion)} (expected ${CURRENT_MEMORY_VERSION})`,
    });
    report.checks.push({
      name: "memory-stats",
      ok:
        !!statsSummary &&
        typeof statsSummary.time === "number" &&
        !!statsSummary.cpu &&
        typeof statsSummary.cpu.used === "number" &&
        !!statsSummary.rooms &&
        (!options.room || options.room in statsSummary.rooms),
      detail: statsSummary
        ? `time=${String(statsSummary.time)} cpu.used=${String(statsSummary.cpu?.used)} rooms=${Object.keys(statsSummary.rooms ?? {}).join(",") || "none"}`
        : "Memory.stats missing",
    });
    if (options.room) {
      const validHarvesters = targetHarvesters.filter((harvester) => harvester.name.includes(options.room!) && harvester.sourceId);
      report.checks.push({
        name: "harvester-bootstrap",
        ok: validHarvesters.length > 0,
        detail:
          targetHarvesters.length === 0
            ? `no Harvester for ${options.room}`
            : `${validHarvesters.length}/${targetHarvesters.length} with sourceId: ${JSON.stringify(targetHarvesters)}`,
      });
    }

    report.stage = "assert-roles";
    report.checks.push({
      name: "creep-roles-valid",
      ok: invalidRoles.length === 0,
      detail:
        invalidRoles.length === 0
          ? `all roles in ${ALLOWED_ROLES.join("/")}`
          : `invalid: ${invalidRoles.map((creep) => `${creep.name}=${String(creep.role)}`).join(", ")}`,
    });

    report.stage = "assert-spawn";
    if (options.room && !rooms.includes(options.room)) rooms.push(options.room);
    const spawnDetails: Array<{ room?: string; name?: string; spawning: string | null }> = [];
    for (const room of rooms) {
      const objects = await getRoomObjects(config, room);
      for (const object of objects) {
        if (object.type !== "spawn") continue;
        const spawning = object.spawning ? `${object.spawning.name ?? "?"} (${object.spawning.remainingTime ?? "?"}/${object.spawning.needTime ?? "?"})` : null;
        spawnDetails.push({ room: object.room ?? room, name: object.name, spawning });
      }
    }
    report.spawn = { found: spawnDetails.length > 0, rooms, details: spawnDetails, energySamples: spawnEnergySamples };

    if (options.room) {
      const energyValues = spawnEnergySamples.map((sample) => sample.energy).filter((energy): energy is number => typeof energy === "number");
      const maximumEnergy = energyValues.length > 0 ? Math.max(...energyValues) : 0;
      const firstZeroIndex = spawnEnergySamples.findIndex((sample) => sample.energy === 0);
      const recoveredAfterZero =
        firstZeroIndex === -1 || spawnEnergySamples.slice(firstZeroIndex + 1).some((sample) => typeof sample.energy === "number" && sample.energy > 0);
      report.checks.push({
        name: "spawn-energy-positive",
        ok: energyValues.length > 0 && maximumEnergy > 0,
        detail: `min=${energyValues.length > 0 ? Math.min(...energyValues) : "none"} max=${maximumEnergy} samples=${JSON.stringify(spawnEnergySamples)}`,
      });
      report.checks.push({
        name: "spawn-energy-recovers",
        ok: recoveredAfterZero,
        detail:
          firstZeroIndex === -1
            ? "no zero sample observed"
            : `zero at Game.time ${spawnEnergySamples[firstZeroIndex].time}, recovered later: ${recoveredAfterZero}`,
      });
    }

    if (report.spawn.found) {
      const baseline = samples[0].count;
      const firstDrop = samples.find((sample) => sample.count < baseline);
      report.checks.push({
        name: "creeps-non-decreasing",
        ok: !firstDrop,
        detail: firstDrop
          ? `dropped from ${baseline} to ${firstDrop.count} at Game.time ${firstDrop.time} (samples: ${JSON.stringify(samples)})`
          : `stayed >= ${baseline} across ${samples.length} sample(s)`,
      });
    }

    report.ok = report.checks.every((check) => check.ok);
    report.stage = "done";
  } catch (error) {
    report.error = errorMessage(error);
    report.checks.push({ name: report.stage, ok: false, detail: report.error });
    report.ok = false;
  }

  report.timing = { startedAt: startedAt.toISOString(), durationMs: Math.round(performance.now() - startedMs) };
  console.log(JSON.stringify(report, null, 2));
  printSummary(report);
  return report.ok ? 0 : 1;
}

process.exitCode = await main();
