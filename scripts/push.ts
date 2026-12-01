import { readFile } from "node:fs/promises";

export interface ScreepsConfig {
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

export interface UploadResult {
  destination: string;
  branch: string;
  bytes: number;
}

export function apiBase(config: ScreepsConfig): string {
  const path = config.path.endsWith("/") ? config.path : `${config.path}/`;
  return `${config.protocol}://${config.hostname}:${config.port}${path}`;
}

export async function loadDestination(destination: string): Promise<ScreepsConfig> {
  const configs = JSON.parse(await readFile("screeps.json", "utf8")) as Record<string, ScreepsConfig>;
  const config = configs[destination];
  if (!config) {
    throw new Error(`Unknown destination: ${destination}`);
  }
  return config;
}

export async function uploadCode(destination: string): Promise<UploadResult> {
  const config = await loadDestination(destination);
  const code = await readFile("dist/main.cjs", "utf8");
  const base = apiBase(config);

  let token = config.token;
  if (!token) {
    if (!config.email || !config.password) {
      throw new Error(`Destination "${destination}" has neither a token nor email/password`);
    }
    const response = await fetch(`${base}api/auth/signin`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: config.email, password: config.password }),
    });
    const result = (await response.json()) as { ok?: number; token?: string; error?: string };
    if (!response.ok || result.ok !== 1 || !result.token) {
      throw new Error(`Sign-in failed for "${destination}": ${result.error ?? response.statusText}`);
    }
    token = result.token;
  }

  const response = await fetch(`${base}api/user/code`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Token": token,
      ...(config.username ? { "X-Username": config.username } : {}),
    },
    body: JSON.stringify({
      branch: config.branch,
      modules: { main: code },
    }),
  });
  const result = (await response.json()) as { ok?: number; error?: string };
  if (!response.ok || result.ok !== 1) {
    throw new Error(`Upload failed for "${destination}": ${result.error ?? response.statusText}`);
  }

  return { destination, branch: config.branch, bytes: code.length };
}

if (import.meta.main) {
  const destination = process.argv[2] ?? "default";
  const result = await uploadCode(destination);
  console.log(`Uploaded ${(result.bytes / 1024).toFixed(1)} KiB to ${result.destination} (${result.branch})`);
}
