#!/usr/bin/env node

import { Command } from "commander";
import { loadConfig } from "./config.js";
import { introspectRouter } from "./introspect.js";
import { generatePythonClient } from "./codegen.js";

const program = new Command();

program
  .name("trpc-gen-python")
  .description("Generate Python clients from tRPC routers")
  .version("0.1.0");

program
  .command("generate")
  .description("Generate Python Pydantic models and httpx client from a tRPC router")
  .option("-c, --config <path>", "Path to config file (default: trpc-gen-python.toml)")
  .action(async (opts: { config?: string }) => {
    try {
      console.log("Loading config...");
      const config = loadConfig(opts.config);

      console.log(`Introspecting router at ${config.router.path}...`);
      const procedures = await introspectRouter(config);

      console.log(`Found ${procedures.length} procedure(s), generating Python client...`);
      generatePythonClient(config, procedures);

      console.log("Done!");
    } catch (err: unknown) {
      const message = err instanceof Error ? err.message : String(err);
      console.error(`Error: ${message}`);
      process.exit(1);
    }
  });

program.parse();
