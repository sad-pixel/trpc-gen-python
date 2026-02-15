import { resolve, dirname } from "path";
import { zodToJsonSchema } from "zod-to-json-schema";
import { inferOutputTypes } from "./infer-outputs.js";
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
  const allProcNames = Object.keys(procedures);

  // Resolve glob patterns against the full procedure list
  const matchedNames = resolveEndpointPatterns(config.endpoints, allProcNames);

  if (matchedNames.length === 0) {
    throw new Error(
      `No procedures matched the patterns: ${config.endpoints.join(", ")}. Available: ${allProcNames.join(", ")}`
    );
  }

  const results: ProcedureInfo[] = [];

  // First pass: extract runtime schemas and identify procedures missing output
  const needsInference: string[] = [];

  for (const name of matchedNames) {
    const procedure = procedures[name];
    const procDef = procedure._def;
    const procedureType: "query" | "mutation" =
      procDef.type === "mutation" ? "mutation" : "query";

    // Extract input schema (tRPC v11 uses inputs array)
    let inputSchema: JSONSchema | null = null;
    const inputs: any[] = procDef.inputs;
    if (inputs && inputs.length > 0) {
      if (inputs.length === 1) {
        inputSchema = zodToJsonSchema(inputs[0], {
          target: "jsonSchema7",
        }) as JSONSchema;
      } else {
        const schemas = inputs.map(
          (i: any) =>
            zodToJsonSchema(i, { target: "jsonSchema7" }) as JSONSchema
        );
        inputSchema = mergeObjectSchemas(schemas);
      }
    }

    // Extract output schema from explicit .output()
    let outputSchema: JSONSchema | null = null;
    if (procDef.output) {
      outputSchema = zodToJsonSchema(procDef.output, {
        target: "jsonSchema7",
      }) as JSONSchema;
    } else {
      needsInference.push(name);
    }

    results.push({
      name,
      type: procedureType,
      inputSchema,
      outputSchema,
    });
  }

  // Second pass: use TS compiler to infer output types for procedures without .output()
  if (needsInference.length > 0) {
    console.log(
      `Inferring output types via TypeScript compiler for: ${needsInference.join(", ")}`
    );
    const inferred = inferOutputTypes(
      config.router.path,
      config.router.export,
      needsInference
    );

    for (const result of results) {
      if (!result.outputSchema && inferred.has(result.name)) {
        result.outputSchema = inferred.get(result.name)!;
      }
    }
  }

  return results;
}

/**
 * Convert a glob-like endpoint pattern to a RegExp.
 * Supports:
 *   - "*" matches any characters within a single segment (between dots)
 *   - "**" matches any number of segments (including zero)
 *   - Exact names match literally
 *
 * Examples:
 *   "user.*"       → matches "user.getById", "user.create"
 *   "user.**"      → matches "user.getById", "user.profile.update"
 *   "*.list"       → matches "post.list", "comment.list"
 *   "**"           → matches everything
 *   "user.getById" → matches exactly "user.getById"
 */
function patternToRegex(pattern: string): RegExp {
  const escaped = pattern
    .replace(/[.+^${}()|[\]\\]/g, "\\$&") // escape regex chars (dot included)
    .replace(/\\\.\*\*/g, "(?:\\.[^.]+)*") // ".**" → zero or more .segments
    .replace(/\*\*/g, ".*")               // standalone "**" → anything
    .replace(/\*/g, "[^.]+");             // "*" → one segment (no dots)
  return new RegExp(`^${escaped}$`);
}

/**
 * Resolve an array of glob patterns against the full list of procedure names.
 * Returns a deduplicated list in stable order (matching the order procedures appear in the router).
 */
function resolveEndpointPatterns(
  patterns: string[],
  allNames: string[]
): string[] {
  const matched = new Set<string>();
  for (const pattern of patterns) {
    const regex = patternToRegex(pattern);
    let found = false;
    for (const name of allNames) {
      if (regex.test(name)) {
        matched.add(name);
        found = true;
      }
    }
    if (!found) {
      console.warn(`Warning: pattern "${pattern}" did not match any procedures`);
    }
  }
  // Return in the order they appear in the router
  return allNames.filter((name) => matched.has(name));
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
