export type ZotWeaveMode = "readwrite" | "readonly";

export interface ZotWeaveConfig {
  enabled: boolean;
  port: number;
  mode: ZotWeaveMode;
  allowTrash: boolean;
  authToken: string;
  maxContentChars: number;
  debug: boolean;
}

export type ToolCategory =
  | "library"
  | "search"
  | "read"
  | "citation"
  | "write"
  | "trash";

export interface ToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

export interface ToolContext {
  config: ZotWeaveConfig;
  pluginVersion: string;
}

export interface ToolDefinition {
  name: string;
  description: string;
  category: ToolCategory;
  annotations: ToolAnnotations;
  inputSchema: Record<string, unknown>;
  handler: (args: Record<string, unknown>, ctx: ToolContext) => Promise<unknown>;
}

export interface HttpRequestData {
  method: string;
  path: string;
  queryString: string;
  headers: Record<string, string>;
  body: string;
}

export interface HttpResponseData {
  status: number;
  statusText: string;
  headers: Record<string, string>;
  body: string;
}

export interface JsonRpcRequest {
  jsonrpc: string;
  id?: string | number | null;
  method: string;
  params?: Record<string, unknown>;
}
