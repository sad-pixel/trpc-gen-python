export interface EndpointConfig {
  name: string;
}

export interface RouterConfig {
  path: string;
  export: string;
  base_url: string;
}

export interface OutputConfig {
  dir: string;
  package_name: string;
}

export interface Config {
  router: RouterConfig;
  output: OutputConfig;
  endpoints: EndpointConfig[];
}

export interface JSONSchema {
  type?: string;
  properties?: Record<string, JSONSchema>;
  required?: string[];
  items?: JSONSchema;
  enum?: unknown[];
  $ref?: string;
  definitions?: Record<string, JSONSchema>;
  anyOf?: JSONSchema[];
  allOf?: JSONSchema[];
  oneOf?: JSONSchema[];
  default?: unknown;
  description?: string;
  additionalProperties?: boolean | JSONSchema;
  nullable?: boolean;
}

export interface ProcedureInfo {
  name: string;
  type: "query" | "mutation";
  inputSchema: JSONSchema | null;
  outputSchema: JSONSchema | null;
}
