import { resolve, dirname } from "path";
import { zodToJsonSchema } from "zod-to-json-schema";
import type { Config, ProcedureInfo, JSONSchema } from "./types.js";

export async function introspectRouter(
  config: Config
): Promise<ProcedureInfo[]> {
  const routerPath = resolve(process.cwd(), config.router.path);

  // Use tsx to register TypeScript loader before importing
  const tsxPath = resolve(
    dirname(new URL(import.meta.url).pathname),
    "..",
    "node_modules",
    "tsx",
    "esm",
    "api.mjs"
  );
  // Register tsx so we can import .ts files
  try {
    const tsx = await import(tsxPath);
    if (tsx.register) {
      tsx.register();
    }
  } catch {
    // tsx may already be registered if running via tsx
  }

  const routerModule = await import(routerPath);
  const router = routerModule[config.router.export];

  if (!router) {
    throw new Error(
      `Export "${config.router.export}" not found in ${config.router.path}`
    );
  }

  const procedures = router._def.procedures as Record<string, any>;

  const results: ProcedureInfo[] = [];

  for (const endpoint of config.endpoints) {
    const procedure = procedures[endpoint.name];

    if (!procedure) {
      const available = Object.keys(procedures).join(", ");
      throw new Error(
        `Procedure "${endpoint.name}" not found in router. Available: ${available}`
      );
    }

    const procDef = procedure._def;
    const procedureType: "query" | "mutation" =
      procDef.type === "mutation" ? "mutation" : "query";

    // Extract input schema (tRPC v11 uses inputs array)
    let inputSchema: JSONSchema | null = null;
    const inputs: any[] = procDef.inputs;
    if (inputs && inputs.length > 0) {
      // If there's a single input, use it directly.
      // If multiple (from .input() chaining), merge them.
      if (inputs.length === 1) {
        inputSchema = zodToJsonSchema(inputs[0], {
          target: "jsonSchema7",
        }) as JSONSchema;
      } else {
        // Multiple inputs means they were chained — intersection
        const schemas = inputs.map(
          (i: any) =>
            zodToJsonSchema(i, { target: "jsonSchema7" }) as JSONSchema
        );
        inputSchema = mergeObjectSchemas(schemas);
      }
    }

    // Extract output schema
    let outputSchema: JSONSchema | null = null;
    if (procDef.output) {
      outputSchema = zodToJsonSchema(procDef.output, {
        target: "jsonSchema7",
      }) as JSONSchema;
    }

    results.push({
      name: endpoint.name,
      type: procedureType,
      inputSchema,
      outputSchema,
    });
  }

  return results;
}

/**
 * Merge multiple JSON Schemas (all assumed to be objects) into one
 * by combining their properties and required arrays.
 */
function mergeObjectSchemas(schemas: JSONSchema[]): JSONSchema {
  const merged: JSONSchema = {
    type: "object",
    properties: {},
    required: [],
  };

  for (const schema of schemas) {
    if (schema.properties) {
      Object.assign(merged.properties!, schema.properties);
    }
    if (schema.required) {
      merged.required!.push(...schema.required);
    }
  }

  if (merged.required!.length === 0) {
    delete merged.required;
  }

  return merged;
}
