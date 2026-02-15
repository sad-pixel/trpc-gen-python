import { readFileSync } from "fs";
import { resolve } from "path";
import TOML from "@iarna/toml";
import type { Config } from "./types.js";

export function loadConfig(configPath?: string): Config {
  const filePath = configPath
    ? resolve(configPath)
    : resolve(process.cwd(), "trpc-gen-python.toml");

  let raw: string;
  try {
    raw = readFileSync(filePath, "utf-8");
  } catch {
    throw new Error(`Config file not found: ${filePath}`);
  }

  const parsed = TOML.parse(raw) as unknown as Config;

  if (!parsed.router?.path) {
    throw new Error("Config missing required field: router.path");
  }
  if (!parsed.router?.base_url) {
    throw new Error("Config missing required field: router.base_url");
  }
  if (!parsed.output?.dir) {
    throw new Error("Config missing required field: output.dir");
  }
  if (!parsed.endpoints || parsed.endpoints.length === 0) {
    throw new Error("Config must specify at least one endpoint pattern in endpoints = [...]");
  }

  parsed.router.export = parsed.router.export || "appRouter";
  parsed.output.package_name = parsed.output.package_name || "trpc_client";

  return parsed;
}
