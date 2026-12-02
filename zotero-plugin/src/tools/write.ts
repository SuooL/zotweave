import type { ToolDefinition } from "../types";
import { getItemTags, safeGetField, serializeItemCompact } from "../utils/formatters";
import { htmlToPlainText, markdownToZoteroHtml } from "../utils/markdown";
import { getItemByKey, resolveLibraryID } from "./libraries";

declare const Zotero: any;

function normalizeCreators(rawCreators: unknown): Array<Record<string, string>> {
  if (!Array.isArray(rawCreators)) return [];
  const out: Array<Record<string, string>> = [];
  for (const c of rawCreators) {
    if (typeof c === "string" && c.trim()) {
      const parts = c.trim().split(/\s+/);
      if (parts.length === 1) {
        out.push({ creatorType: "author", name: parts[0] });
      } else {
        out.push({
          creatorType: "author",
          firstName: parts.slice(0, -1).join(" "),
          lastName: parts[parts.length - 1],
        });
      }
    } else if (c && typeof c === "object") {
      const obj = c as Record<string, unknown>;
      const creatorType = typeof obj.creatorType === "string" ? obj.creatorType : "author";
      if (typeof obj.name === "string" && obj.name.trim()) {
        out.push({ creatorType, name: obj.name.trim() });
      } else {
        out.push({
          creatorType,
          firstName: String(obj.firstName || "").trim(),
          lastName: String(obj.lastName || "").trim(),
        });
      }
    }
  }
  return out;
}

async function applyCollectionsAndTags(
  item: any,
  libraryID: number,
  collectionKeys?: unknown,
  tags?: unknown
): Promise<void> {
  if (Array.isArray(collectionKeys)) {
    for (const rawKey of collectionKeys) {
      const col = Zotero.Collections.getByLibraryAndKey(libraryID, String(rawKey).trim());
      if (col) item.addToCollection(col.id);
    }
  }
  if (Array.isArray(tags)) {
    for (const t of tags) {
      const tagStr = String(t || "").trim();
      if (tagStr) item.addTag(tagStr);
    }
  }
}

export function createWriteTools(): ToolDefinition[] {
  return [
    {
      name: "zotweave_add_by_identifier",
      description:
        "Add one or more papers to Zotero by DOI, arXiv ID, PMID, ISBN, or ADS bibcode using Zotero's official translators (same pipeline as 'Add Item by Identifier'). Prefer this over zotweave_create_item whenever an identifier is available.",
      category: "write",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: true,
      },
      inputSchema: {
        type: "object",
        properties: {
          identifiers: {
            type: "array",
            items: { type: "string" },
            description: "List of DOIs, arXiv IDs, PMIDs, ISBNs, or ADS bibcodes (recommended 1–5 per call).",
          },
          libraryID: { type: "integer", description: "Target libraryID (defaults to user My Library)." },
          collectionKeys: {
            type: "array",
            items: { type: "string" },
            description: "Optional collection keys to add imported items into.",
          },
          tags: {
            type: "array",
            items: { type: "string" },
            description: "Optional tags to attach to imported items.",
          },
          skipDuplicates: {
            type: "boolean",
            description: "Check existing DOI match in target library before importing (default true).",
          },
        },
        required: ["identifiers"],
        additionalProperties: false,
      },
      async handler(args) {
        const rawList = Array.isArray(args.identifiers) ? args.identifiers : [];
        if (rawList.length === 0) throw new Error("identifiers must be a non-empty array");
        if (rawList.length > 10) throw new Error("Maximum 10 identifiers per call");

        const libraryID = resolveLibraryID(args.libraryID);
        const skipDuplicates = args.skipDuplicates !== false;
        const results: Array<Record<string, unknown>> = [];

        for (const rawId of rawList) {
          const input = String(rawId || "").trim();
          if (!input) continue;

          const extracted = Zotero.Utilities?.extractIdentifiers?.(input) || [];
          const identifierObj = extracted[0];
          if (!identifierObj) {
            results.push({ identifier: input, status: "error", error: "Unrecognized identifier format" });
            continue;
          }

          // Optional DOI duplicate check
          if (skipDuplicates && identifierObj.DOI) {
            const dupSearch = new Zotero.Search({ libraryID });
            dupSearch.addCondition("deleted", "false");
            dupSearch.addCondition("DOI", "is", identifierObj.DOI);
            const existingIds: number[] = await dupSearch.search();
            if (existingIds.length > 0) {
              const existing = await Zotero.Items.getAsync(existingIds[0]);
              if (existing) {
                await applyCollectionsAndTags(existing, libraryID, args.collectionKeys, args.tags);
                if (Array.isArray(args.collectionKeys) || Array.isArray(args.tags)) {
                  await existing.saveTx();
                }
                results.push({
                  identifier: input,
                  status: "duplicate-existing",
                  item: serializeItemCompact(existing),
                });
                continue;
              }
            }
          }

          try {
            const search = new Zotero.Translate.Search();
            search.setIdentifier(identifierObj);
            const translators = await search.getTranslators();
            if (!translators || translators.length === 0) {
              results.push({
                identifier: input,
                status: "error",
                error: "No Zotero translator could resolve this identifier",
              });
              continue;
            }
            search.setTranslator(translators);
            const savedItems: any[] = (await search.translate(libraryID)) || [];
            const savedSummaries = [];
            for (const saved of savedItems) {
              if (!saved) continue;
              if (Array.isArray(args.collectionKeys) || Array.isArray(args.tags)) {
                await applyCollectionsAndTags(saved, libraryID, args.collectionKeys, args.tags);
                await saved.saveTx();
              }
              savedSummaries.push(serializeItemCompact(saved));
            }
            results.push({
              identifier: input,
              status: "added",
              items: savedSummaries,
            });
          } catch (err: any) {
            results.push({
              identifier: input,
              status: "error",
              error: err?.message || String(err),
            });
          }
        }

        return { libraryID, results };
      },
    },

    {
      name: "zotweave_create_item",
      description:
        "Create a new Zotero regular item with explicit metadata, or import a local file (e.g. PDF or Markdown) as an attachment (standalone or attached to parentItemKey).",
      category: "write",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          itemType: {
            type: "string",
            description: "Zotero item type (default: journalArticle; or 'attachment' when only importing filePath).",
          },
          fields: {
            type: "object",
            description: "Map of Zotero metadata fields (e.g. title, date, publicationTitle, DOI, url, abstractNote).",
          },
          creators: {
            type: "array",
            description: "Array of author strings ('First Last') or { creatorType, firstName, lastName } objects.",
          },
          collectionKeys: { type: "array", items: { type: "string" } },
          tags: { type: "array", items: { type: "string" } },
          filePath: {
            type: "string",
            description: "Optional absolute local file path to import as an attachment.",
          },
          parentItemKey: {
            type: "string",
            description: "Optional existing parent itemKey when importing filePath as a child attachment.",
          },
          libraryID: { type: "integer" },
        },
        additionalProperties: false,
      },
      async handler(args) {
        const libraryID = resolveLibraryID(args.libraryID);
        const filePath = typeof args.filePath === "string" ? args.filePath.trim() : "";
        const parentItemKey = typeof args.parentItemKey === "string" ? args.parentItemKey.trim() : "";

        // Attachment-only import onto existing parent (or standalone attachment)
        if (filePath && (args.itemType === "attachment" || (parentItemKey && !args.fields))) {
          let parentItemID: number | undefined;
          if (parentItemKey) {
            const parent = await getItemByKey(parentItemKey, libraryID);
            parentItemID = parent.id;
          }
          const att = await Zotero.Attachments.importFromFile({
            file: filePath,
            libraryID,
            parentItemID,
          });
          return {
            status: "attachment-imported",
            attachmentKey: String(att.key),
            parentItemKey: parentItemKey || null,
            filename: String(att.attachmentFilename || ""),
          };
        }

        const itemType = typeof args.itemType === "string" && args.itemType.trim() ? args.itemType.trim() : "journalArticle";
        const item = new Zotero.Item(itemType);
        item.libraryID = libraryID;

        const fields = (args.fields && typeof args.fields === "object" ? args.fields : {}) as Record<string, unknown>;
        for (const [k, v] of Object.entries(fields)) {
          if (v !== undefined && v !== null) {
            item.setField(k, String(v));
          }
        }

        const creators = normalizeCreators(args.creators);
        if (creators.length > 0) {
          item.setCreators(creators);
        }

        await applyCollectionsAndTags(item, libraryID, args.collectionKeys, args.tags);
        await item.saveTx();

        let importedAttachment: Record<string, unknown> | null = null;
        if (filePath) {
          const att = await Zotero.Attachments.importFromFile({
            file: filePath,
            libraryID,
            parentItemID: item.id,
          });
          importedAttachment = {
            attachmentKey: String(att.key),
            filename: String(att.attachmentFilename || ""),
          };
        }

        return {
          status: "created",
          item: serializeItemCompact(item),
          attachment: importedAttachment,
        };
      },
    },

    {
      name: "zotweave_update_item",
      description:
        "Update metadata fields and/or creators on an existing regular Zotero item. Returns a before/after diff of changed fields.",
      category: "write",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          itemKey: { type: "string", description: "Zotero item key to update." },
          libraryID: { type: "integer" },
          fields: {
            type: "object",
            description: "Fields to set (e.g. title, date, DOI, url, publicationTitle, abstractNote, extra).",
          },
          creators: {
            type: "array",
            description: "Optional replacement list of creators.",
          },
        },
        required: ["itemKey"],
        additionalProperties: false,
      },
      async handler(args) {
        const libArg = args.libraryID !== undefined ? resolveLibraryID(args.libraryID) : undefined;
        const item = await getItemByKey(String(args.itemKey || ""), libArg);
        if (!item.isRegularItem?.()) {
          throw new Error("zotweave_update_item only supports regular bibliographic items (use zotweave_upsert_note for notes).");
        }

        const changes: Record<string, { before: string; after: string }> = {};
        const fields = (args.fields && typeof args.fields === "object" ? args.fields : {}) as Record<string, unknown>;
        for (const [k, v] of Object.entries(fields)) {
          if (v === undefined) continue;
          const before = safeGetField(item, k);
          const after = v === null ? "" : String(v);
          if (before !== after) {
            item.setField(k, after);
            changes[k] = { before, after };
          }
        }

        let creatorsUpdated = false;
        if (args.creators !== undefined) {
          item.setCreators(normalizeCreators(args.creators));
          creatorsUpdated = true;
        }

        if (Object.keys(changes).length > 0 || creatorsUpdated) {
          await item.saveTx();
        }

        return {
          status: "updated",
          itemKey: String(item.key),
          changedFields: changes,
          creatorsUpdated,
          item: serializeItemCompact(item),
        };
      },
    },

    {
      name: "zotweave_manage_tags",
      description:
        "Add, remove, or replace tags on one or more Zotero items. Returns before/after tag lists for verification.",
      category: "write",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          itemKeys: { type: "array", items: { type: "string" }, description: "Target item keys." },
          action: { type: "string", enum: ["add", "remove", "replace"], description: "Tag operation." },
          tags: { type: "array", items: { type: "string" }, description: "Tags to add, remove, or replace with." },
          libraryID: { type: "integer" },
        },
        required: ["itemKeys", "action", "tags"],
        additionalProperties: false,
      },
      async handler(args) {
        const keys = Array.isArray(args.itemKeys) ? args.itemKeys : [];
        const tags = Array.isArray(args.tags) ? args.tags.map((t) => String(t).trim()).filter(Boolean) : [];
        const action = String(args.action || "");
        if (keys.length === 0) throw new Error("itemKeys must be non-empty");
        if (!["add", "remove", "replace"].includes(action)) throw new Error("action must be add, remove, or replace");

        const libArg = args.libraryID !== undefined ? resolveLibraryID(args.libraryID) : undefined;
        const results: Array<Record<string, unknown>> = [];

        for (const key of keys) {
          const item = await getItemByKey(String(key), libArg);
          const before = getItemTags(item);
          if (action === "add") {
            for (const t of tags) item.addTag(t);
          } else if (action === "remove") {
            for (const t of tags) item.removeTag(t);
          } else if (action === "replace") {
            item.setTags(tags.map((tag) => ({ tag })));
          }
          await item.saveTx();
          results.push({
            itemKey: String(item.key),
            before,
            after: getItemTags(item),
          });
        }

        return { action, count: results.length, results };
      },
    },

    {
      name: "zotweave_upsert_note",
      description:
        "Create a child note (attached to parentItemKey) or standalone note, or update/append an existing noteKey. Markdown is cleanly converted to Zotero HTML.",
      category: "write",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          content: { type: "string", description: "Note body in Markdown (or HTML)." },
          parentItemKey: { type: "string", description: "Parent itemKey when creating a child note." },
          noteKey: { type: "string", description: "Existing note key when updating or appending." },
          mode: {
            type: "string",
            enum: ["create", "replace", "append"],
            description: "Operation mode (default: 'replace' when noteKey is supplied, else 'create').",
          },
          tags: { type: "array", items: { type: "string" }, description: "Optional tags to attach to the note." },
          libraryID: { type: "integer" },
        },
        required: ["content"],
        additionalProperties: false,
      },
      async handler(args) {
        const content = String(args.content || "");
        if (!content.trim()) throw new Error("content is required");

        const libArg = args.libraryID !== undefined ? resolveLibraryID(args.libraryID) : undefined;
        const noteKey = typeof args.noteKey === "string" ? args.noteKey.trim() : "";
        const parentItemKey = typeof args.parentItemKey === "string" ? args.parentItemKey.trim() : "";
        const mode = String(args.mode || (noteKey ? "replace" : "create"));

        let note: any;
        if (noteKey) {
          note = await getItemByKey(noteKey, libArg);
          if (!note.isNote?.()) throw new Error(`Item '${noteKey}' is not a note`);
          const newHtml = markdownToZoteroHtml(content);
          if (mode === "append") {
            const existing = String(note.getNote?.() || "").trim();
            const merged = existing
              ? existing.replace(/<\/div>\s*$/i, "") + `<hr/>${newHtml.replace(/^<div[^>]*>|<\/div>$/gi, "")}</div>`
              : newHtml;
            note.setNote(merged);
          } else {
            note.setNote(newHtml);
          }
        } else {
          const libraryID = resolveLibraryID(args.libraryID);
          note = new Zotero.Item("note");
          note.libraryID = libraryID;
          if (parentItemKey) {
            const parent = await getItemByKey(parentItemKey, libraryID);
            note.libraryID = parent.libraryID;
            note.parentID = parent.id;
          }
          note.setNote(markdownToZoteroHtml(content));
        }

        if (Array.isArray(args.tags)) {
          for (const t of args.tags) {
            const tagStr = String(t || "").trim();
            if (tagStr) note.addTag(tagStr);
          }
        }

        await note.saveTx();
        const plain = htmlToPlainText(note.getNote?.() || "");
        return {
          status: noteKey ? (mode === "append" ? "appended" : "updated") : "created",
          noteKey: String(note.key),
          libraryID: Number(note.libraryID),
          parentItemKey: parentItemKey || null,
          preview: plain.slice(0, 240),
        };
      },
    },

    {
      name: "zotweave_manage_collection",
      description:
        "Create, rename, or move a Zotero collection, or add/remove items from a collection.",
      category: "write",
      annotations: {
        readOnlyHint: false,
        destructiveHint: false,
        idempotentHint: false,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          action: {
            type: "string",
            enum: ["create", "rename", "move", "add_items", "remove_items"],
            description: "Collection action to perform.",
          },
          name: { type: "string", description: "Collection name (required for create/rename)." },
          collectionKey: { type: "string", description: "Target collection key (required except for create)." },
          parentKey: {
            type: "string",
            description: "Parent collection key for create/move (empty string moves to top level).",
          },
          itemKeys: {
            type: "array",
            items: { type: "string" },
            description: "Item keys for add_items / remove_items.",
          },
          libraryID: { type: "integer" },
        },
        required: ["action"],
        additionalProperties: false,
      },
      async handler(args) {
        const libraryID = resolveLibraryID(args.libraryID);
        const action = String(args.action || "");

        if (action === "create") {
          const name = String(args.name || "").trim();
          if (!name) throw new Error("name is required for action='create'");
          const col = new Zotero.Collection();
          col.libraryID = libraryID;
          col.name = name;
          if (typeof args.parentKey === "string" && args.parentKey.trim()) {
            const parent = Zotero.Collections.getByLibraryAndKey(libraryID, args.parentKey.trim());
            if (!parent) throw new Error(`Parent collection not found: '${args.parentKey}'`);
            col.parentID = parent.id;
          }
          await col.saveTx();
          return { status: "created", collectionKey: String(col.key), name: String(col.name), libraryID };
        }

        const collectionKey = String(args.collectionKey || "").trim();
        if (!collectionKey) throw new Error(`collectionKey is required for action='${action}'`);
        const col = Zotero.Collections.getByLibraryAndKey(libraryID, collectionKey);
        if (!col) throw new Error(`Collection not found: '${collectionKey}'`);

        if (action === "rename") {
          const name = String(args.name || "").trim();
          if (!name) throw new Error("name is required for action='rename'");
          const previousName = String(col.name);
          col.name = name;
          await col.saveTx();
          return { status: "renamed", collectionKey, previousName, name };
        }

        if (action === "move") {
          const parentKey = typeof args.parentKey === "string" ? args.parentKey.trim() : "";
          if (!parentKey) {
            col.parentID = false;
          } else {
            const parent = Zotero.Collections.getByLibraryAndKey(libraryID, parentKey);
            if (!parent) throw new Error(`Parent collection not found: '${parentKey}'`);
            col.parentID = parent.id;
          }
          await col.saveTx();
          return { status: "moved", collectionKey, parentKey: parentKey || null };
        }

        if (action === "add_items" || action === "remove_items") {
          const keys = Array.isArray(args.itemKeys) ? args.itemKeys : [];
          if (keys.length === 0) throw new Error("itemKeys must be non-empty");
          const updated: string[] = [];
          for (const key of keys) {
            const item = await getItemByKey(String(key), libraryID);
            if (action === "add_items") item.addToCollection(col.id);
            else item.removeFromCollection(col.id);
            await item.saveTx();
            updated.push(String(item.key));
          }
          return { status: action, collectionKey, collectionName: String(col.name), itemKeys: updated };
        }

        throw new Error(`Unsupported action: '${action}'`);
      },
    },

    {
      name: "zotweave_trash_items",
      description:
        "Move one or more Zotero items to the Trash (recoverable until user empties Trash; permanent deletion is never performed). Requires 'Allow moving items to Trash' enabled in Zotero Preferences → ZotWeave.",
      category: "trash",
      annotations: {
        readOnlyHint: false,
        destructiveHint: true,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          itemKeys: { type: "array", items: { type: "string" }, description: "Item keys to move to Zotero Trash." },
          libraryID: { type: "integer" },
        },
        required: ["itemKeys"],
        additionalProperties: false,
      },
      async handler(args) {
        const keys = Array.isArray(args.itemKeys) ? args.itemKeys : [];
        if (keys.length === 0) throw new Error("itemKeys must be non-empty");

        const libArg = args.libraryID !== undefined ? resolveLibraryID(args.libraryID) : undefined;
        const trashed: Array<{ itemKey: string; title: string }> = [];
        const idsToTrash: number[] = [];

        for (const key of keys) {
          const item = await getItemByKey(String(key), libArg);
          idsToTrash.push(item.id);
          trashed.push({
            itemKey: String(item.key),
            title: safeGetField(item, "title") || "(Note/Attachment)",
          });
        }

        await Zotero.Items.trashTx(idsToTrash);
        return {
          status: "moved-to-trash",
          recoverable: true,
          count: trashed.length,
          items: trashed,
        };
      },
    },
  ];
}
