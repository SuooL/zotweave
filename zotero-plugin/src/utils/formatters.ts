import { htmlToPlainText } from "./markdown.ts";

export interface CompactItemSummary {
  itemKey: string;
  libraryID: number;
  itemType: string;
  title: string;
  creators: string[];
  year: string | null;
  date: string;
  publication: string;
  doi: string;
  citationKey: string | null;
  tags: string[];
  collections: string[];
  hasPdf: boolean;
  noteCount: number;
  dateAdded: string;
}

export function extractYear(dateStr: string): string | null {
  if (!dateStr) return null;
  const m = /\b(1[5-9]\d{2}|20\d{2}|21\d{2})\b/.exec(dateStr);
  return m ? m[1] : null;
}

export function tokenizeQuery(query: string): string[] {
  if (!query) return [];
  return query
    .toLowerCase()
    .split(/[\s,;:()[\]{}"']+/)
    .map((t) => t.trim())
    .filter((t) => t.length > 0);
}

/**
 * Weighted relevance scoring for fast local search ranking.
 */
export function computeRelevanceScore(
  fields: {
    title?: string;
    creators?: string[];
    abstract?: string;
    tags?: string[];
    doi?: string;
    year?: string | null;
    publication?: string;
  },
  query: string
): number {
  const q = query.trim().toLowerCase();
  if (!q) return 1;
  const tokens = tokenizeQuery(q);
  if (tokens.length === 0) return 1;

  const title = (fields.title || "").toLowerCase();
  const creators = (fields.creators || []).join(" ").toLowerCase();
  const abstract = (fields.abstract || "").toLowerCase();
  const tags = (fields.tags || []).join(" ").toLowerCase();
  const doi = (fields.doi || "").toLowerCase();
  const pub = (fields.publication || "").toLowerCase();
  const year = (fields.year || "").toLowerCase();

  let score = 0;

  if (doi && (doi === q || doi.includes(q))) score += 120;
  if (title === q) score += 100;
  else if (title.includes(q)) score += 60;

  for (const tok of tokens) {
    if (title.includes(tok)) score += 18;
    if (creators.includes(tok)) score += 12;
    if (tags.includes(tok)) score += 10;
    if (pub.includes(tok)) score += 6;
    if (year && year === tok) score += 8;
    if (abstract.includes(tok)) score += 4;
  }

  return score;
}

/**
 * Extract readable context snippets around matches in full-text documents.
 */
export function extractSnippets(
  text: string,
  query: string,
  maxSnippets = 3,
  radius = 150
): string[] {
  if (!text) return [];
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];

  const lower = normalized.toLowerCase();
  const q = query.trim().toLowerCase();
  const tokens = tokenizeQuery(q);
  const terms = q.length >= 2 ? [q, ...tokens.filter((t) => t !== q)] : tokens;

  const positions: number[] = [];
  for (const term of terms) {
    if (!term) continue;
    let idx = lower.indexOf(term);
    while (idx !== -1 && positions.length < maxSnippets * 3) {
      const tooClose = positions.some((p) => Math.abs(p - idx) < radius);
      if (!tooClose) {
        positions.push(idx);
      }
      idx = lower.indexOf(term, idx + term.length);
    }
    if (positions.length >= maxSnippets) break;
  }

  positions.sort((a, b) => a - b);
  return positions.slice(0, maxSnippets).map((pos) => {
    const start = Math.max(0, pos - radius);
    const end = Math.min(normalized.length, pos + radius);
    const prefix = start > 0 ? "…" : "";
    const suffix = end < normalized.length ? "…" : "";
    return `${prefix}${normalized.slice(start, end).trim()}${suffix}`;
  });
}

/**
 * Lookup Better BibTeX citation key if BBT is installed, otherwise check Extra field.
 */
export function getCitationKey(item: any): string | null {
  try {
    const g = globalThis as any;
    const bbt = g.Zotero?.BetterBibTeX;
    if (bbt?.KeyManager?.get) {
      const entry = bbt.KeyManager.get(item.id);
      if (entry?.citationKey) return String(entry.citationKey);
    }
  } catch {
    // Ignore BBT lookup errors
  }

  try {
    const extra = String(item.getField?.("extra") || "");
    const m = /^Citation Key:\s*(.+)$/im.exec(extra);
    if (m) return m[1].trim();
  } catch {
    // Ignore
  }

  return null;
}

export function formatCreator(creator: any): string {
  if (!creator) return "";
  if (creator.name) return String(creator.name);
  const parts = [creator.firstName, creator.lastName].filter(Boolean);
  return parts.join(" ").trim();
}

export function getItemCreators(item: any): string[] {
  try {
    const creators = item.getCreators?.() || [];
    return creators.map(formatCreator).filter(Boolean);
  } catch {
    return [];
  }
}

export function getItemTags(item: any): string[] {
  try {
    const tags = item.getTags?.() || [];
    return tags.map((t: any) => String(t.tag || "")).filter(Boolean);
  } catch {
    return [];
  }
}

export function safeGetField(item: any, field: string): string {
  try {
    return String(item.getField?.(field) || "");
  } catch {
    return "";
  }
}

export function serializeItemCompact(item: any): CompactItemSummary {
  const Z = (globalThis as any).Zotero;
  const itemType =
    typeof item.itemType === "string"
      ? item.itemType
      : Z?.ItemTypes?.getName?.(item.itemTypeID) || "unknown";
  const date = safeGetField(item, "date");
  const creators = getItemCreators(item);
  const tags = getItemTags(item);

  let collections: string[] = [];
  try {
    const colIds: number[] = item.getCollections?.() || [];
    collections = colIds
      .map((cid) => {
        try {
          const c = Z?.Collections?.get?.(cid);
          return c ? c.key : null;
        } catch {
          return null;
        }
      })
      .filter((k): k is string => Boolean(k));
  } catch {
    collections = [];
  }

  let hasPdf = false;
  let noteCount = 0;
  try {
    if (item.isRegularItem?.()) {
      const attIds: number[] = item.getAttachments?.() || [];
      for (const attId of attIds) {
        const att = Z?.Items?.get?.(attId);
        if (att && (att.attachmentContentType === "application/pdf" || /\.pdf$/i.test(att.attachmentFilename || ""))) {
          hasPdf = true;
          break;
        }
      }
      noteCount = (item.getNotes?.() || []).length;
    }
  } catch {
    // Ignore
  }

  return {
    itemKey: String(item.key),
    libraryID: Number(item.libraryID),
    itemType,
    title:
      safeGetField(item, "title") ||
      (item.isNote?.() ? htmlToPlainText(item.getNote?.() || "").split("\n")[0]?.slice(0, 120) : "") ||
      "(Untitled)",
    creators: creators.length > 6 ? [...creators.slice(0, 5), `et al. (${creators.length} total)`] : creators,
    year: extractYear(date),
    date,
    publication:
      safeGetField(item, "publicationTitle") ||
      safeGetField(item, "proceedingsTitle") ||
      safeGetField(item, "bookTitle") ||
      safeGetField(item, "websiteTitle") ||
      "",
    doi: safeGetField(item, "DOI"),
    citationKey: getCitationKey(item),
    tags,
    collections,
    hasPdf,
    noteCount,
    dateAdded: String(item.dateAdded || ""),
  };
}

export async function serializeItemDetailed(
  item: any,
  opts: { maxAttachments?: number; maxNotes?: number; includeMetadata?: boolean } = {}
): Promise<Record<string, unknown>> {
  const Z = (globalThis as any).Zotero;
  const compact = serializeItemCompact(item);
  const maxAttachments = Math.max(1, opts.maxAttachments ?? 10);
  const maxNotes = Math.max(1, opts.maxNotes ?? 10);
  const includeMetadata = opts.includeMetadata !== false;

  const fields = [
    "abstractNote",
    "url",
    "DOI",
    "ISBN",
    "ISSN",
    "volume",
    "issue",
    "pages",
    "publisher",
    "place",
    "language",
    "extra",
    "archive",
    "archiveLocation",
    "callNumber",
  ];

  const metadata: Record<string, string> = {};
  if (includeMetadata) {
    for (const f of fields) {
      const val = safeGetField(item, f);
      if (val) metadata[f] = val;
    }
  }

  let collectionsDetailed: Array<{ key: string; name: string }> = [];
  try {
    const colIds: number[] = item.getCollections?.() || [];
    collectionsDetailed = colIds
      .map((cid) => {
        const c = Z?.Collections?.get?.(cid);
        return c ? { key: String(c.key), name: String(c.name) } : null;
      })
      .filter((x): x is { key: string; name: string } => Boolean(x));
  } catch {
    collectionsDetailed = [];
  }

  const attachments: Array<Record<string, unknown>> = [];
  const notes: Array<Record<string, unknown>> = [];
  let totalAttachments = 0;
  let totalNotes = 0;

  if (item.isRegularItem?.()) {
    const attIds: number[] = item.getAttachments?.() || [];
    totalAttachments = attIds.length;
    const loadedAtts: any[] = attIds.length ? (await Z?.Items?.getAsync?.(attIds.slice(0, maxAttachments))) || [] : [];
    for (const att of loadedAtts) {
      if (!att || att.deleted) continue;
      let filePath: string | null = null;
      try {
        filePath = (await att.getFilePathAsync?.()) || null;
      } catch {
        filePath = null;
      }
      let indexedState: number | null = null;
      try {
        indexedState = Z?.Fulltext?.getIndexedState ? Z.Fulltext.getIndexedState(att) : null;
      } catch {
        indexedState = null;
      }
      attachments.push({
        itemKey: String(att.key),
        title: safeGetField(att, "title") || String(att.attachmentFilename || "(Attachment)"),
        contentType: String(att.attachmentContentType || ""),
        linkMode: att.attachmentLinkMode,
        filename: String(att.attachmentFilename || ""),
        hasLocalFile: Boolean(filePath),
        indexedState,
      });
    }

    const noteIds: number[] = item.getNotes?.() || [];
    totalNotes = noteIds.length;
    const loadedNotes: any[] = noteIds.length ? (await Z?.Items?.getAsync?.(noteIds.slice(0, maxNotes))) || [] : [];
    for (const note of loadedNotes) {
      if (!note || note.deleted) continue;
      const plain = htmlToPlainText(note.getNote?.() || "");
      notes.push({
        itemKey: String(note.key),
        title: plain.split("\n")[0]?.slice(0, 120) || "(Note)",
        preview: plain.slice(0, 300),
        charLength: plain.length,
        tags: getItemTags(note),
      });
    }
  }

  return {
    ...compact,
    creators: getItemCreators(item),
    ...(includeMetadata ? { metadata } : {}),
    collections: collectionsDetailed,
    totalAttachments,
    attachments,
    totalNotes,
    notes,
    dateModified: String(item.dateModified || ""),
  };
}
