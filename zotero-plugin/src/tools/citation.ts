import type { ToolDefinition } from "../types";
import { getItemByKey, resolveLibraryID } from "./libraries";

declare const Zotero: any;

const TRANSLATOR_IDS = {
  betterBibTeX: "ca65189f-8815-4afe-8c8b-8c7c15f0edca",
  betterBibLaTeX: "f895aa0d-f28e-47fe-b247-2ea77c6ed583",
  betterCSLJSON: "f4b52ab0-f878-4556-85a0-c7aeedd09dfc",
  nativeBibTeX: "9cb70025-a888-4a29-a210-93ec52da40d4",
  nativeBibLaTeX: "b6e39b57-8942-4d11-8259-342c46ce395f",
  nativeCSLJSON: "bc03b4fe-436d-4a1f-ba59-de4d2d7a63f7",
};

async function runExportTranslator(items: any[], translatorID: string): Promise<string> {
  // Ensure every item (and its child notes/fields) is fully loaded before passing to Translate.Export.
  for (const item of items) {
    if (typeof item.loadAllData === "function") {
      await item.loadAllData();
    }
  }

  return new Promise<string>((resolve, reject) => {
    let settled = false;
    const finish = (err: Error | null, value?: string) => {
      if (settled) return;
      settled = true;
      if (err) reject(err);
      else resolve(value || "");
    };

    try {
      const translator = new Zotero.Translate.Export();
      // Pass a shallow copy because Zotero.Translate.Export mutates the array passed to setItems().
      translator.setItems(items.slice());
      translator.setTranslator(translatorID);
      if (typeof translator.setDisplayOptions === "function") {
        translator.setDisplayOptions({ exportNotes: false });
      }
      translator.setHandler("done", (obj: any, worked: boolean) => {
        if (worked) finish(null, String(obj?.string || translator.string || ""));
        else finish(new Error(`Export translator ${translatorID} returned worked=false`));
      });
      translator.setHandler("error", (_obj: any, err: any) => {
        const msg =
          typeof err === "string"
            ? err
            : err?.message || (err ? JSON.stringify(err) : "Export translator error");
        finish(new Error(msg));
      });
      const maybePromise = translator.translate();
      if (maybePromise && typeof maybePromise.catch === "function") {
        maybePromise.catch((err: any) => finish(err instanceof Error ? err : new Error(String(err))));
      }
    } catch (err: any) {
      finish(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

async function formatWithCSL(
  items: any[],
  styleID?: string,
  locale = "en-US",
  mode: "bibliography" | "citation" = "bibliography"
): Promise<{ styleID: string; styleTitle: string; output: string }> {
  const defaultStyle =
    styleID ||
    String(Zotero.Prefs.get("export.quickCopy.setting") || "")
      .replace(/^bibliography=/, "")
      .trim() ||
    "http://www.zotero.org/styles/apa";

  let style = Zotero.Styles.get(defaultStyle);
  if (!style && !defaultStyle.startsWith("http")) {
    style = Zotero.Styles.get(`http://www.zotero.org/styles/${defaultStyle}`);
  }
  if (!style) {
    style = Zotero.Styles.get("http://www.zotero.org/styles/apa");
  }
  if (!style) {
    throw new Error(`Citation style not found: '${defaultStyle}'`);
  }

  const citeproc = style.getCiteProc(locale, "text");
  try {
    const ids = items.map((it) => it.id);
    citeproc.updateItems(ids);
    let output = "";
    if (mode === "citation") {
      const citation = {
        citationItems: ids.map((id) => ({ id })),
        properties: { noteIndex: 0 },
      };
      output = citeproc.previewCitationCluster(citation, [], [], "text");
    } else {
      const bib = citeproc.makeBibliography();
      output = Array.isArray(bib) && Array.isArray(bib[1]) ? bib[1].map((s: string) => s.trim()).join("\n") : "";
    }
    return {
      styleID: String(style.styleID),
      styleTitle: String(style.title || style.styleID),
      output,
    };
  } finally {
    try {
      citeproc.free?.();
    } catch {
      // Ignore cleanup error
    }
  }
}

export function createCitationTools(): ToolDefinition[] {
  return [
    {
      name: "zotweave_export_citation",
      description:
        "Export one or more Zotero items as BibTeX, BibLaTeX, CSL-JSON (automatically leveraging Better BibTeX when installed, falling back to native Zotero exporters), or formatted bibliography/in-text citations via CSL.",
      category: "citation",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          itemKeys: {
            type: "array",
            items: { type: "string" },
            description: "List of Zotero itemKeys to export.",
          },
          format: {
            type: "string",
            enum: ["bibtex", "biblatex", "csljson", "bibliography", "in-text"],
            description: "Output format (default: bibtex).",
          },
          styleID: {
            type: "string",
            description: "CSL style ID or short name (e.g. 'apa', 'ieee', 'nature', 'china-national-standard-gb-t-7714-2015-numeric') for bibliography/in-text formats.",
          },
          locale: { type: "string", description: "Optional CSL locale (e.g. 'en-US', 'zh-CN')." },
          libraryID: { type: "integer", description: "Optional libraryID." },
        },
        required: ["itemKeys"],
        additionalProperties: false,
      },
      async handler(args) {
        const rawKeys = Array.isArray(args.itemKeys) ? args.itemKeys : [];
        if (rawKeys.length === 0) throw new Error("itemKeys must be a non-empty array");

        const libArg = args.libraryID !== undefined ? resolveLibraryID(args.libraryID) : undefined;
        const items = [];
        for (const key of rawKeys) {
          items.push(await getItemByKey(String(key), libArg));
        }

        const format = String(args.format || "bibtex").toLowerCase();
        const bbtInstalled = Boolean(Zotero.BetterBibTeX);

        if (format === "bibliography" || format === "in-text") {
          const res = await formatWithCSL(
            items,
            typeof args.styleID === "string" ? args.styleID : undefined,
            typeof args.locale === "string" ? args.locale : "en-US",
            format === "in-text" ? "citation" : "bibliography"
          );
          return {
            format,
            count: items.length,
            styleID: res.styleID,
            styleTitle: res.styleTitle,
            output: res.output,
          };
        }

        let engine = "zotero-native";
        let output = "";
        if (format === "bibtex") {
          try {
            if (bbtInstalled) {
              output = await runExportTranslator(items, TRANSLATOR_IDS.betterBibTeX);
              engine = "better-bibtex";
            }
          } catch {
            output = "";
          }
          if (!output) {
            output = await runExportTranslator(items, TRANSLATOR_IDS.nativeBibTeX);
            engine = "zotero-native";
          }
        } else if (format === "biblatex") {
          try {
            if (bbtInstalled) {
              output = await runExportTranslator(items, TRANSLATOR_IDS.betterBibLaTeX);
              engine = "better-biblatex";
            }
          } catch {
            output = "";
          }
          if (!output) {
            output = await runExportTranslator(items, TRANSLATOR_IDS.nativeBibLaTeX);
            engine = "zotero-native";
          }
        } else if (format === "csljson") {
          try {
            if (bbtInstalled) {
              output = await runExportTranslator(items, TRANSLATOR_IDS.betterCSLJSON);
              engine = "better-csljson";
            }
          } catch {
            output = "";
          }
          if (!output) {
            output = await runExportTranslator(items, TRANSLATOR_IDS.nativeCSLJSON);
            engine = "zotero-native";
          }
        } else {
          throw new Error(`Unsupported format: '${format}'`);
        }

        return {
          format,
          engine,
          count: items.length,
          output: output.trim(),
        };
      },
    },

    {
      name: "zotweave_list_citation_styles",
      description:
        "List available CSL citation styles installed in Zotero for use with zotweave_export_citation.",
      category: "citation",
      annotations: {
        readOnlyHint: true,
        destructiveHint: false,
        idempotentHint: true,
        openWorldHint: false,
      },
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Optional keyword filter on style ID or title." },
          limit: { type: "integer", description: "Max styles to return (default 30, max 100)." },
        },
        additionalProperties: false,
      },
      async handler(args) {
        const query = typeof args.query === "string" ? args.query.trim().toLowerCase() : "";
        const limit = Math.min(Math.max(Number(args.limit) || 30, 1), 100);
        const allStyles: any[] = Zotero.Styles.getVisible?.() || [];
        const matched = allStyles
          .filter(
            (s) =>
              !query ||
              String(s.title || "").toLowerCase().includes(query) ||
              String(s.styleID || "").toLowerCase().includes(query)
          )
          .slice(0, limit)
          .map((s) => ({
            styleID: String(s.styleID),
            title: String(s.title || ""),
          }));
        return { count: matched.length, styles: matched };
      },
    },
  ];
}
