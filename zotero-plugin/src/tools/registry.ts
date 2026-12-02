import type { ToolDefinition } from "../types";
import { createCitationTools } from "./citation";
import { createLibraryTools } from "./libraries";
import { createReadTools } from "./read";
import { createSearchTools } from "./search";
import { createWriteTools } from "./write";

export function createAllTools(): ToolDefinition[] {
  return [
    ...createLibraryTools(),
    ...createSearchTools(),
    ...createReadTools(),
    ...createCitationTools(),
    ...createWriteTools(),
  ];
}
