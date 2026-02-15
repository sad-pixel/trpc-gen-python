#!/usr/bin/env node

import { spawn } from "child_process";
import { dirname, join } from "path";
import { fileURLToPath } from "url";

const __dirname = dirname(fileURLToPath(import.meta.url));

// Resolve tsx loader path using Node's module resolution
// tsx's main export points to loader.mjs, so resolving 'tsx' gives us the loader
let tsxLoader: string;
try {
  // Use import.meta.resolve (ESM native way)
  const tsxUrl = await import.meta.resolve("tsx");
  tsxLoader = fileURLToPath(tsxUrl);
} catch {
  // Fallback for older Node versions or if resolution fails
  // Try looking in parent node_modules (flat npm structure)
  const parentNodeModules = join(__dirname, "..", "..", "tsx", "dist", "loader.mjs");
  tsxLoader = parentNodeModules;
}

const cliPath = join(__dirname, "cli.js");

const child = spawn(
  process.execPath,
  ["--import", tsxLoader, cliPath, ...process.argv.slice(2)],
  {
    stdio: "inherit",
    env: process.env,
  }
);

child.on("exit", (code) => {
  process.exit(code || 0);
});
