export type ZotWeaveMode = "readwrite" | "readonly";

export type ContentPreset = "minimal" | "preview" | "standard" | "complete" | "custom";

export interface ContentLimits {
  maxContentChars: number;
  defaultSearchLimit: number;
  maxAttachments: number;
  maxNotes: number;
  maxAnnotations: number;
  includeWebpageSnapshots: boolean;
  includeMetadata: boolean;
  compressWhitespace: boolean;
}

export interface SemanticConfig {
  enabled: boolean;
  baseUrl: string;
  apiKey: string;
  model: string;
  dimensions: number; // 0 = auto-detect from API
  timeoutSec: number;
  batchSize: number;
  rateLimitRpm: number;
  rateLimitTpm: number;
  costPerMillionTokens: number;
  autoUpdateIndex: boolean;
  chunkChars: number;
  chunkOverlap: number;
  maxChunksPerItem: number;
  indexDbPath: string;
  hybridSearchDefault: boolean;
}

export interface ZotWeaveConfig {
  enabled: boolean;
  port: number;
  allowRemote: boolean;
  requireAuthForRemote: boolean;
  mode: ZotWeaveMode;
  allowTrash: boolean;
  authToken: string;
  debug: boolean;
  contentPreset: ContentPreset;
  maxContentChars: number;
  defaultSearchLimit: number;
  maxAttachments: number;
  maxNotes: number;
  maxAnnotations: number;
  includeWebpageSnapshots: boolean;
  includeMetadata: boolean;
  compressWhitespace: boolean;
  semantic: SemanticConfig;
}

export const CONTENT_PRESETS: Record<Exclude<ContentPreset, "custom">, Pick<
  ContentLimits,
  "maxContentChars" | "defaultSearchLimit" | "maxAttachments" | "maxNotes" | "maxAnnotations"
>> = {
  minimal: {
    maxContentChars: 1500,
    defaultSearchLimit: 8,
    maxAttachments: 3,
    maxNotes: 3,
    maxAnnotations: 15,
  },
  preview: {
    maxContentChars: 4000,
    defaultSearchLimit: 12,
    maxAttachments: 5,
    maxNotes: 5,
    maxAnnotations: 25,
  },
  standard: {
    maxContentChars: 12000,
    defaultSearchLimit: 15,
    maxAttachments: 10,
    maxNotes: 10,
    maxAnnotations: 50,
  },
  complete: {
    maxContentChars: 60000,
    defaultSearchLimit: 30,
    maxAttachments: 50,
    maxNotes: 50,
    maxAnnotations: 200,
  },
};

export function resolveContentLimits(config: ZotWeaveConfig): ContentLimits {
  const presetKey = config.contentPreset;
  const preset =
    presetKey && presetKey !== "custom" && presetKey in CONTENT_PRESETS
      ? CONTENT_PRESETS[presetKey]
      : null;

  return {
    maxContentChars: preset ? preset.maxContentChars : Math.max(500, Math.min(config.maxContentChars || 12000, 120000)),
    defaultSearchLimit: preset ? preset.defaultSearchLimit : Math.max(1, Math.min(config.defaultSearchLimit || 15, 100)),
    maxAttachments: preset ? preset.maxAttachments : Math.max(1, Math.min(config.maxAttachments || 10, 100)),
    maxNotes: preset ? preset.maxNotes : Math.max(1, Math.min(config.maxNotes || 10, 100)),
    maxAnnotations: preset ? preset.maxAnnotations : Math.max(1, Math.min(config.maxAnnotations || 50, 500)),
    includeWebpageSnapshots: Boolean(config.includeWebpageSnapshots),
    includeMetadata: config.includeMetadata !== false,
    compressWhitespace: config.compressWhitespace !== false,
  };
}

export type ToolCategory =
  | "library"
  | "search"
  | "read"
  | "citation"
  | "semantic"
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
  limits: ContentLimits;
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
