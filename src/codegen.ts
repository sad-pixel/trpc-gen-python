import { mkdirSync, writeFileSync } from "fs";
import { resolve, join } from "path";
import type { Config, ProcedureInfo, JSONSchema } from "./types.js";

/**
 * Convert a tRPC procedure name like "user.getById" to a PascalCase class name
 * like "UserGetById"
 */
function toPascalCase(procedureName: string): string {
  return procedureName
    .split(".")
    .map((segment) =>
      segment
        .split(/[-_]/)
        .map((word) => word.charAt(0).toUpperCase() + word.slice(1))
        .join("")
    )
    .join("");
}

/**
 * Convert a tRPC procedure name like "user.getById" to a snake_case method name
 * like "user_get_by_id"
 */
function toSnakeCase(procedureName: string): string {
  return procedureName
    .split(".")
    .map((segment) =>
      segment
        .replace(/([a-z])([A-Z])/g, "$1_$2")
        .replace(/[-]/g, "_")
        .toLowerCase()
    )
    .join("_");
}

interface GeneratedModel {
  name: string;
  code: string;
}

/**
 * Map a JSON Schema type to a Python type string.
 */
function jsonSchemaTypeToPython(
  schema: JSONSchema,
  modelPrefix: string,
  models: GeneratedModel[]
): string {
  if (schema.anyOf) {
    const types = schema.anyOf.map((s) =>
      jsonSchemaTypeToPython(s, modelPrefix, models)
    );
    // If one of the types is None, it's Optional
    const nonNone = types.filter((t) => t !== "None");
    const hasNone = types.some((t) => t === "None");
    if (hasNone && nonNone.length === 1) {
      return `Optional[${nonNone[0]}]`;
    }
    return `Union[${types.join(", ")}]`;
  }

  if (schema.enum) {
    // Generate a string literal union — for simplicity, use str
    return "str";
  }

  const type = schema.type;

  if (type === "string") return "str";
  if (type === "number") return "float";
  if (type === "integer") return "int";
  if (type === "boolean") return "bool";
  if (type === "null") return "None";

  if (type === "array") {
    if (schema.items) {
      const itemType = jsonSchemaTypeToPython(schema.items, modelPrefix, models);
      return `List[${itemType}]`;
    }
    return "List[Any]";
  }

  if (type === "object") {
    if (schema.properties) {
      // Generate a nested model
      const nestedName = modelPrefix;
      const nestedCode = generateModelClass(nestedName, schema, models);
      models.push({ name: nestedName, code: nestedCode });
      return nestedName;
    }
    return "Dict[str, Any]";
  }

  return "Any";
}

/**
 * Generate a Pydantic model class from a JSON Schema object.
 */
function generateModelClass(
  className: string,
  schema: JSONSchema,
  models: GeneratedModel[]
): string {
  const lines: string[] = [];
  lines.push(`class ${className}(BaseModel):`);

  const properties = schema.properties;
  if (!properties || Object.keys(properties).length === 0) {
    lines.push("    pass");
    return lines.join("\n");
  }

  const required = new Set(schema.required || []);

  for (const [propName, propSchema] of Object.entries(properties)) {
    const nestedPrefix = `${className}${propName.charAt(0).toUpperCase() + propName.slice(1)}`;
    let pyType = jsonSchemaTypeToPython(propSchema, nestedPrefix, models);

    const isRequired = required.has(propName);

    if (!isRequired && !pyType.startsWith("Optional[")) {
      pyType = `Optional[${pyType}]`;
    }

    const safeName = pythonSafeName(propName);
    const alias = safeName !== propName ? `, alias="${propName}"` : "";

    if (!isRequired) {
      lines.push(`    ${safeName}: ${pyType} = Field(None${alias})`);
    } else if (alias) {
      lines.push(`    ${safeName}: ${pyType} = Field(...${alias})`);
    } else {
      lines.push(`    ${safeName}: ${pyType}`);
    }
  }

  return lines.join("\n");
}

/**
 * Ensure a property name is a valid Python identifier.
 */
function pythonSafeName(name: string): string {
  // Replace hyphens/dots with underscores
  let safe = name.replace(/[-.\s]/g, "_");
  // If it starts with a digit, prefix with underscore
  if (/^\d/.test(safe)) {
    safe = "_" + safe;
  }
  // Reserved words
  const reserved = new Set([
    "class",
    "def",
    "return",
    "import",
    "from",
    "if",
    "else",
    "for",
    "while",
    "type",
    "input",
    "list",
    "dict",
    "set",
    "str",
    "int",
    "float",
    "bool",
    "None",
    "True",
    "False",
    "and",
    "or",
    "not",
    "in",
    "is",
    "lambda",
    "with",
    "as",
    "try",
    "except",
    "finally",
    "raise",
    "pass",
    "break",
    "continue",
    "global",
    "nonlocal",
    "del",
    "yield",
    "assert",
    "async",
    "await",
  ]);
  if (reserved.has(safe)) {
    safe = safe + "_";
  }
  return safe;
}

/**
 * Check if a JSON Schema represents an object type (i.e. should become a Pydantic model).
 */
function isObjectSchema(schema: JSONSchema): boolean {
  const core = extractCoreSchema(schema);
  return core.type === "object" && !!core.properties;
}

/**
 * Get the Python type for a non-object (primitive/array) JSON Schema.
 */
function primitiveSchemaToPythonType(
  schema: JSONSchema,
  models: GeneratedModel[]
): string {
  const core = extractCoreSchema(schema);
  return jsonSchemaTypeToPython(core, "Anon", models);
}

/**
 * Info about how a procedure's input/output maps to Python types.
 */
interface ProcTypeInfo {
  name: string;
  inputIsModel: boolean;
  inputPyType: string; // model name or primitive type like "str"
  outputIsModel: boolean;
  outputPyType: string; // model name, primitive type, or "dict"
}

/**
 * Generate the models.py content, and return type info for each procedure.
 */
function generateModelsFile(procedures: ProcedureInfo[]): {
  content: string;
  typeInfo: ProcTypeInfo[];
} {
  const lines: string[] = [
    "from __future__ import annotations",
    "",
    "from pydantic import BaseModel, Field",
    "from typing import Any, Dict, List, Optional, Union",
    "",
    "",
  ];

  const allModels: GeneratedModel[] = [];
  const typeInfo: ProcTypeInfo[] = [];

  for (const proc of procedures) {
    const pascal = toPascalCase(proc.name);
    const info: ProcTypeInfo = {
      name: proc.name,
      inputIsModel: false,
      inputPyType: "",
      outputIsModel: false,
      outputPyType: "dict",
    };

    if (proc.inputSchema) {
      if (isObjectSchema(proc.inputSchema)) {
        const inputName = `${pascal}Input`;
        const coreSchema = extractCoreSchema(proc.inputSchema);
        const code = generateModelClass(inputName, coreSchema, allModels);
        allModels.push({ name: inputName, code });
        info.inputIsModel = true;
        info.inputPyType = inputName;
      } else {
        info.inputIsModel = false;
        info.inputPyType = primitiveSchemaToPythonType(
          proc.inputSchema,
          allModels
        );
      }
    }

    if (proc.outputSchema) {
      if (isObjectSchema(proc.outputSchema)) {
        const outputName = `${pascal}Output`;
        const coreSchema = extractCoreSchema(proc.outputSchema);
        const code = generateModelClass(outputName, coreSchema, allModels);
        allModels.push({ name: outputName, code });
        info.outputIsModel = true;
        info.outputPyType = outputName;
      } else {
        info.outputIsModel = false;
        info.outputPyType = primitiveSchemaToPythonType(
          proc.outputSchema,
          allModels
        );
      }
    }

    typeInfo.push(info);
  }

  for (const model of allModels) {
    lines.push(model.code);
    lines.push("");
    lines.push("");
  }

  return { content: lines.join("\n").trimEnd() + "\n", typeInfo };
}

/**
 * Extract the core schema from a zod-to-json-schema output,
 * which may wrap the actual schema in definitions/$ref.
 */
function extractCoreSchema(schema: JSONSchema): JSONSchema {
  if (schema.$ref && schema.definitions) {
    const refName = schema.$ref.replace("#/definitions/", "");
    return schema.definitions[refName] || schema;
  }
  return schema;
}

/**
 * Generate the client.py content.
 */
function generateClientFile(
  procedures: ProcedureInfo[],
  typeInfo: ProcTypeInfo[],
  baseUrl: string
): string {
  const lines: string[] = [
    "import httpx",
    "import json",
    "from urllib.parse import quote",
    "from .models import *",
    "",
    "",
    "class TRPCClient:",
    '    def __init__(self, base_url: str = "' + baseUrl + '"):',
    '        self.base_url = base_url.rstrip("/")',
    "        self.http = httpx.Client()",
    "",
  ];

  for (let i = 0; i < procedures.length; i++) {
    const proc = procedures[i];
    const info = typeInfo[i];
    const snake = toSnakeCase(proc.name);
    const hasInput = proc.inputSchema !== null;

    const inputParam = hasInput ? `input: ${info.inputPyType}` : "";
    const returnType = ` -> ${info.outputPyType}`;

    lines.push(`    def ${snake}(self, ${inputParam})${returnType}:`);
    lines.push(`        url = f"{self.base_url}/${proc.name}"`);

    // Serialize input — models use .model_dump(), primitives are used directly
    const inputExpr = hasInput
      ? info.inputIsModel
        ? "input.model_dump(by_alias=True)"
        : "input"
      : null;

    if (proc.type === "query") {
      if (inputExpr) {
        lines.push(`        encoded = quote(json.dumps(${inputExpr}))`);
        lines.push(
          `        resp = self.http.get(url, params={"input": encoded})`
        );
      } else {
        lines.push(`        resp = self.http.get(url)`);
      }
    } else {
      if (inputExpr) {
        lines.push(
          `        resp = self.http.post(url, json={"json": ${inputExpr}})`
        );
      } else {
        lines.push(`        resp = self.http.post(url)`);
      }
    }

    lines.push(`        resp.raise_for_status()`);
    lines.push(`        data = resp.json()["result"]["data"]`);

    if (info.outputIsModel) {
      lines.push(`        return ${info.outputPyType}(**data)`);
    } else {
      lines.push(`        return data`);
    }

    lines.push("");
  }

  return lines.join("\n").trimEnd() + "\n";
}

/**
 * Generate the __init__.py content.
 */
function generateInitFile(): string {
  return `from .models import *\nfrom .client import TRPCClient\n`;
}

/**
 * Main codegen function — writes the generated Python package to disk.
 */
export function generatePythonClient(
  config: Config,
  procedures: ProcedureInfo[]
): void {
  const outputDir = resolve(process.cwd(), config.output.dir);
  const packageDir = join(outputDir, config.output.package_name);

  mkdirSync(packageDir, { recursive: true });

  const { content: modelsContent, typeInfo } = generateModelsFile(procedures);
  writeFileSync(join(packageDir, "models.py"), modelsContent);

  const clientContent = generateClientFile(procedures, typeInfo, config.router.base_url);
  writeFileSync(join(packageDir, "client.py"), clientContent);

  const initContent = generateInitFile();
  writeFileSync(join(packageDir, "__init__.py"), initContent);

  console.log(`Generated Python client at ${packageDir}/`);
  console.log(`  - models.py  (${procedures.length} procedure(s))`);
  console.log(`  - client.py`);
  console.log(`  - __init__.py`);
}
