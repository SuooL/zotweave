/**
 * Controller for the dsh-zotweave browser plugin card.
 * Bridges DSH configForms ("zotweave") and host RPC routes ("/api" -> "dsh-zotweave/*").
 */

const RPC_CHANNEL = "/api";
const RPC_NAMESPACE = "dsh-zotweave";
const SETTINGS_NS = "zotweave";

function messageOf(error) {
  return error instanceof Error ? error.message : String(error);
}

export function createZotWeaveController(ctx) {
  const connection = ctx.get("connection");
  const settings = ctx.configForms.get(SETTINGS_NS);

  let snapshot = {
    settingsValue: {},
    writable: false,
    settingsStatus: "loading",
    status: null,
    search: {
      query: "",
      mode: "hybrid",
      busy: false,
      ran: false,
      durationMs: 0,
      results: [],
      error: undefined,
    },
    busy: false,
    notice: undefined,
    error: undefined,
  };

  const listeners = new Set();
  let statusGeneration = 0;
  let pendingOperations = 0;

  const view = {
    getSnapshot: () => snapshot,
    subscribe: (listener) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };

  function publish() {
    const settingsSnap = settings.getSnapshot();
    snapshot = {
      ...snapshot,
      settingsValue: settingsSnap.value || {},
      writable: Boolean(settingsSnap.writable),
      settingsStatus: settingsSnap.status || "ready",
      busy: pendingOperations > 0,
    };
    for (const listener of listeners) listener();
  }

  async function call(endpoint, payload = {}) {
    const result = await connection.rpc.call(RPC_CHANNEL, `${RPC_NAMESPACE}/${endpoint}`, payload);
    if (!result?.ok) {
      throw new Error(result?.error?.message || `RPC ${endpoint} failed`);
    }
    return result.value;
  }

  async function whileBusy(action) {
    pendingOperations += 1;
    publish();
    try {
      await action();
    } finally {
      pendingOperations -= 1;
      publish();
    }
  }

  function refresh() {
    const generation = ++statusGeneration;
    return whileBusy(async () => {
      try {
        const status = await call("status", {});
        if (generation !== statusGeneration) return;
        snapshot = {
          ...snapshot,
          status,
          error: undefined,
        };
      } catch (err) {
        if (generation !== statusGeneration) return;
        snapshot = {
          ...snapshot,
          error: messageOf(err),
        };
      }
    });
  }

  function updateField(field, value) {
    return whileBusy(async () => {
      try {
        await settings.set(field, value);
        snapshot = { ...snapshot, error: undefined };
        await refresh();
      } catch (err) {
        snapshot = { ...snapshot, error: messageOf(err), notice: undefined };
      }
    });
  }

  function saveConnection({ endpoint, mode, token }) {
    return whileBusy(async () => {
      try {
        await settings.set("endpoint", String(endpoint || "").trim() || "http://127.0.0.1:23121/mcp");
        await settings.set("mode", mode === "readonly" ? "readonly" : "readwrite");
        if (typeof token === "string") {
          await settings.set("token", token);
        }
        snapshot = { ...snapshot, error: undefined, notice: "saved" };
        await refresh();
      } catch (err) {
        snapshot = { ...snapshot, error: messageOf(err), notice: undefined };
      }
    });
  }

  async function runSearch(query, mode = "hybrid") {
    const clean = String(query || "").trim();
    if (!clean) return;
    snapshot = {
      ...snapshot,
      search: {
        ...snapshot.search,
        query: clean,
        mode,
        busy: true,
        error: undefined,
      },
    };
    publish();
    try {
      const res = await call("search", { query: clean, mode, limit: 10 });
      snapshot = {
        ...snapshot,
        search: {
          query: clean,
          mode,
          busy: false,
          ran: true,
          durationMs: res.durationMs || 0,
          results: Array.isArray(res.results) ? res.results : [],
          error: undefined,
        },
      };
      publish();
      void refresh();
    } catch (err) {
      snapshot = {
        ...snapshot,
        search: {
          ...snapshot.search,
          query: clean,
          mode,
          busy: false,
          ran: true,
          results: [],
          error: messageOf(err),
        },
      };
      publish();
    }
  }

  function triggerIndex(action) {
    return whileBusy(async () => {
      try {
        await call("index", { action });
        snapshot = { ...snapshot, error: undefined };
        await refresh();
      } catch (err) {
        snapshot = { ...snapshot, error: messageOf(err) };
      }
    });
  }

  async function exportBibtex(itemKey) {
    const res = await call("export", { itemKey, format: "bibtex" });
    return String(res?.citation || "");
  }

  function clearActivity() {
    return whileBusy(async () => {
      try {
        await call("clear-activity", {});
        await refresh();
      } catch (err) {
        snapshot = { ...snapshot, error: messageOf(err) };
      }
    });
  }

  ctx.effect(() => settings.subscribe(publish), "dsh-zotweave: settings mirror");
  ctx.effect(
    () =>
      ctx.remote.$on("settings/document-updated", (namespace) => {
        if (namespace === undefined || namespace === SETTINGS_NS) {
          void refresh();
        }
      }),
    "dsh-zotweave: settings invalidations"
  );

  publish();
  void refresh();

  return {
    face: () => ({
      hooks: { view },
      refresh,
      updateField,
      saveConnection,
      runSearch,
      triggerIndex,
      exportBibtex,
      clearActivity,
    }),
  };
}
