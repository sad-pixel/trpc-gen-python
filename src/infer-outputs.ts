import { Project, Type, Symbol as MorphSymbol } from "ts-morph";
import { resolve, dirname } from "path";
import { accessSync } from "fs";
import type { JSONSchema } from "./types.js";

/**
 * Use the TypeScript compiler to infer output types for procedures
 * that don't have an explicit .output() Zod schema.
 *
 * Works by resolving `inferRouterOutputs<AppRouter>` and navigating
 * the resulting type to extract each procedure's output type,
 * then converting that TS type to JSON Schema.
 */
export function inferOutputTypes(
  routerPath: string,
  routerExport: string,
  procedureNames: string[]
): Map<string, JSONSchema> {
  const absRouterPath = resolve(process.cwd(), routerPath);

  // Find the user's tsconfig
  const tsConfigPath = findTsConfig(dirname(absRouterPath));

  const project = new Project({
    tsConfigFilePath: tsConfigPath,
    skipAddingFilesFromTsConfig: true,
  });

  // Add the router file so the project can resolve it
  project.addSourceFileAtPath(absRouterPath);

  // Create a virtual file that uses inferRouterOutputs
  const virtualSource = project.createSourceFile(
    "__trpc_gen_virtual__.ts",
    `
import type { inferRouterOutputs } from "@trpc/server";
import type { ${routerExport} } from "${absRouterPath.replace(/\.ts$/, "")}";
type _AppRouter = typeof ${routerExport};
type _Outputs = inferRouterOutputs<_AppRouter>;
`,
    { overwrite: true }
  );

  const outputsAlias = virtualSource.getTypeAliasOrThrow("_Outputs");
  const outputsType = outputsAlias.getType();

  const results = new Map<string, JSONSchema>();

  for (const procName of procedureNames) {
    // "calls.getById" → navigate type via ["calls"]["getById"]
    const segments = procName.split(".");
    let currentType = outputsType;
    let resolved = true;

    for (const segment of segments) {
      const prop = currentType.getProperty(segment);
      if (!prop) {
        resolved = false;
        break;
      }
      currentType = prop.getTypeAtLocation(virtualSource);
    }

    if (resolved) {
      const schema = tsTypeToJsonSchema(currentType, virtualSource, new Set());
      results.set(procName, schema);
    }
  }

  return results;
}

/**
 * Find the nearest tsconfig.json starting from a directory.
 */
function findTsConfig(startDir: string): string {
  let dir = startDir;
  while (true) {
    const candidate = resolve(dir, "tsconfig.json");
    try {
      accessSync(candidate);
      return candidate;
    } catch {
      const parent = dirname(dir);
      if (parent === dir) {
        throw new Error(
          `Could not find tsconfig.json starting from ${startDir}`
        );
      }
      dir = parent;
    }
  }
}

/**
 * Convert a TypeScript type to a JSON Schema representation.
 */
function tsTypeToJsonSchema(
  type: Type,
  location: any,
  seen: Set<string>
): JSONSchema {
  // Handle Promise<T> → unwrap to T
  if (type.getSymbol()?.getName() === "Promise" || type.getText().startsWith("Promise<")) {
    const typeArgs = type.getTypeArguments();
    if (typeArgs.length > 0) {
      return tsTypeToJsonSchema(typeArgs[0], location, seen);
    }
  }

  // Primitives
  if (type.isString() || type.isStringLiteral()) {
    return { type: "string" };
  }
  if (type.isNumber() || type.isNumberLiteral()) {
    return { type: "number" };
  }
  if (type.isBoolean() || type.isBooleanLiteral()) {
    return { type: "boolean" };
  }
  if (type.isNull()) {
    return { type: "null" };
  }
  if (type.isUndefined()) {
    return { type: "null" };
  }

  // Union types (but not boolean which shows as true | false)
  if (type.isUnion() && !type.isBoolean()) {
    const unionTypes = type.getUnionTypes();
    // Filter out undefined for optional handling
    const nonUndefined = unionTypes.filter((t) => !t.isUndefined());
    const hasUndefined = unionTypes.some((t) => t.isUndefined());

    if (nonUndefined.length === 1) {
      const inner = tsTypeToJsonSchema(nonUndefined[0], location, seen);
      if (hasUndefined) {
        return { anyOf: [inner, { type: "null" }] };
      }
      return inner;
    }

    const schemas = nonUndefined.map((t) =>
      tsTypeToJsonSchema(t, location, seen)
    );
    return { anyOf: schemas };
  }

  // Arrays
  if (type.isArray()) {
    const elementType = type.getArrayElementTypeOrThrow();
    return {
      type: "array",
      items: tsTypeToJsonSchema(elementType, location, seen),
    };
  }

  // Date → string
  if (type.getSymbol()?.getName() === "Date") {
    return { type: "string" };
  }

  // Object / interface types
  if (type.isObject() && !type.isArray()) {
    const typeText = type.getText();

    // Guard against infinite recursion for recursive types
    if (seen.has(typeText)) {
      return { type: "object" };
    }
    seen.add(typeText);

    const properties: Record<string, JSONSchema> = {};
    const required: string[] = [];

    for (const prop of type.getProperties()) {
      const propName = prop.getName();
      // Skip internal/private properties
      if (propName.startsWith("_")) continue;

      const propType = prop.getTypeAtLocation(location);
      const isOptional = prop.isOptional();

      let propSchema = tsTypeToJsonSchema(propType, location, new Set(seen));

      // If the prop type is a union with undefined (from optional), unwrap it
      if (isOptional && propSchema.anyOf) {
        const nonNull = propSchema.anyOf.filter((s) => s.type !== "null");
        if (nonNull.length === 1) {
          propSchema = nonNull[0];
        }
      }

      properties[propName] = propSchema;
      if (!isOptional) {
        required.push(propName);
      }
    }

    const schema: JSONSchema = { type: "object", properties };
    if (required.length > 0) {
      schema.required = required;
    }
    return schema;
  }

  // Fallback
  return {};
}
