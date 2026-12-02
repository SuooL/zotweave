import type { SemanticService } from "../semantic/indexer";
import type { ToolDefinition } from "../types";
import { createCitationTools } from "./citation";
import { createLibraryTools } from "./libraries";
import { createReadTools } from "./read";
import { createSearchTools } from "./search";
import { createSemanticTools } from "./semantic";
import { createWriteTools } from "./write";

export function createAllTools(getSemantic: () => SemanticService | null): ToolDefinition[] {
  return [
    ...createLibraryTools(),
    ...createSearchTools(),
    ...createReadTools(),
    ...createCitationTools(),
    ...createSemanticTools(getSemantic),
    ...createWriteTools(),
  ];
}
