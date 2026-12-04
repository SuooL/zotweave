import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import test from "node:test";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { createDshActivityTracker, extractMcpText, parseToolPayload } from "../packages/dsh-zotweave/lib/activity.mjs";
import { createRpcFetchHandler, registerRpcRoutes, RPC_ENDPOINTS, RPC_NAMESPACE } from "../packages/dsh-zotweave/lib/rpc.mjs";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const dshPkgDir = path.resolve(__dirname, "../packages/dsh-zotweave");

test("dsh-zotweave package manifest, locales, icon, README, and Cordis patch are valid", () => {
  const pkg = JSON.parse(fs.readFileSync(path.join(dshPkgDir, "package.json"), "utf8"));
  assert.equal(pkg.name, "dsh-zotweave");
  assert.ok(pkg.engines?.dsh, "engines.dsh must be declared");
  assert.equal(pkg.icon, "./icon.svg");
  assert.equal(pkg.dsh?.bundle?.patch, "./cordis.patch.yml");
  assert.equal(pkg.dsh?.client?.platform, "web");
  assert.ok(Array.isArray(pkg.dsh?.client?.inject) && pkg.dsh.client.inject.length >= 4);
  assert.equal(pkg.exports?.["."], "./lib/index.js");
  assert.equal(pkg.exports?.["./client"], "./lib/client-ui.js");
  assert.equal(pkg.exports?.["./locale/*.json"], "./locale/*.json");
  assert.equal(pkg.exports?.["./cordis.patch.yml"], "./cordis.patch.yml");
  // Avoid peerDependencies so pnpm 11 auto-install-peers never pulls duplicate @deepseek-ai/* runtime packages
  assert.equal(pkg.peerDependencies, undefined);

  for (const rel of [
    "cordis.patch.yml",
    "icon.svg",
    "README.md",
    "locale/en.json",
    "locale/zh.json",
    "lib/index.js",
    "lib/client.mjs",
    "lib/activity.mjs",
    "lib/rpc.mjs",
    "lib/client-ui.js",
  ]) {
    assert.ok(fs.existsSync(path.join(dshPkgDir, rel)), `Missing expected file: ${rel}`);
  }

  const en = JSON.parse(fs.readFileSync(path.join(dshPkgDir, "locale/en.json"), "utf8"));
  const zh = JSON.parse(fs.readFileSync(path.join(dshPkgDir, "locale/zh.json"), "utf8"));
  assert.ok(en.meta?.title && en.meta?.description);
  assert.ok(zh.meta?.title && zh.meta?.description);

  const src = fs.readFileSync(path.join(dshPkgDir, "lib/index.js"), "utf8");
  assert.match(src, /export const name = "dsh-zotweave"/);
  assert.match(src, /export const Config = Schema\.object/);
  assert.match(src, /\.volatile\(\)/);
  assert.match(src, /export function apply\(ctx/);
  assert.match(src, /zotweave_search_fulltext/);
  assert.match(src, /zotweave_add_by_identifier/);
  assert.match(src, /zotweave_upsert_note/);
});

test("dsh-zotweave activity tracker counts calls, errors, unique papers, and resets cleanly", () => {
  const tracker = createDshActivityTracker(10);
  tracker.record({
    toolName: "zotweave_semantic_search",
    toolArgs: { query: "transformer attention" },
    result: {
      content: [
        {
          type: "text",
          text: JSON.stringify({
            results: [{ itemKey: "AAA111" }, { itemKey: "BBB222" }],
          }),
        },
      ],
    },
    durationMs: 42,
    source: "agent",
  });
  tracker.record({
    toolName: "zotweave_read_content",
    toolArgs: { itemKey: "AAA111" },
    result: { content: [{ type: "text", text: "Page 1" }] },
    durationMs: 18,
    source: "agent",
  });
  tracker.record({
    toolName: "zotweave_export_citation",
    toolArgs: { itemKeys: ["CCC333"] },
    result: null,
    durationMs: 10,
    isError: true,
    errorMessage: "offline",
    source: "ui",
  });

  const snap = tracker.snapshot();
  assert.equal(snap.totalCalls, 3);
  assert.equal(snap.errorCalls, 1);
  assert.equal(snap.uniquePapers, 3);
  assert.equal(snap.counts.semantic, 1);
  assert.equal(snap.counts.read, 1);
  assert.equal(snap.counts.cite, 1);
  assert.equal(snap.recentEvents.length, 3);
  assert.equal(snap.recentEvents[0].toolName, "zotweave_export_citation");
  assert.equal(extractMcpText({ content: [{ type: "text", text: "ok" }] }), "ok");
  assert.deepEqual(parseToolPayload({ content: [{ type: "text", text: '{"a":1}' }] }), { a: 1 });

  tracker.clear();
  assert.equal(tracker.snapshot().totalCalls, 0);
  assert.equal(tracker.snapshot().uniquePapers, 0);
});

test("dsh-zotweave RPC fetch handler validates envelope and dispatches routes", async () => {
  const handler = createRpcFetchHandler("status", async (endpoint, payload) => ({
    ok: true,
    value: { endpoint, ping: payload?.ping ?? true },
  }));

  // Reject non-JSON
  const badType = await handler(
    new Request("http://localhost/api/dsh-zotweave/status", {
      method: "POST",
      headers: { "content-type": "text/plain" },
      body: "hi",
    })
  );
  assert.equal(badType.status, 415);

  // Reject invalid JSON
  const badJson = await handler(
    new Request("http://localhost/api/dsh-zotweave/status", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{bad",
    })
  );
  assert.equal(badJson.status, 400);

  // Reject wrong RPC method
  const badMethodRes = await handler(
    new Request("http://localhost/api/dsh-zotweave/status", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ type: "client-request", rpcId: "r1", method: "wrong/status", payload: {} }),
    })
  );
  const badMethodBody = await badMethodRes.json();
  assert.equal(badMethodBody.result.ok, false);
  assert.equal(badMethodBody.result.error.code, "gateway/bad-request");

  // Accept valid request
  const okRes = await handler(
    new Request("http://localhost/api/dsh-zotweave/status", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        type: "client-request",
        rpcId: "r2",
        method: `${RPC_NAMESPACE}/status`,
        payload: { ping: "pong" },
      }),
    })
  );
  const okBody = await okRes.json();
  assert.equal(okBody.type, "server-response");
  assert.equal(okBody.rpcId, "r2");
  assert.equal(okBody.result.ok, true);
  assert.deepEqual(okBody.result.value, { endpoint: "status", ping: "pong" });

  // Verify registerRpcRoutes registers all endpoints and disposes cleanly
  const registered = [];
  let disposedCount = 0;
  const dispose = registerRpcRoutes(
    {
      fetch: {
        register(route) {
          registered.push(route.path);
          return () => {
            disposedCount += 1;
          };
        },
      },
    },
    async () => ({ ok: true, value: {} })
  );
  assert.equal(registered.length, RPC_ENDPOINTS.length);
  await dispose();
  assert.equal(disposedCount, RPC_ENDPOINTS.length);
});

test("dsh-zotweave client UI bundle loads in window.__ModuleLoader__ and registers bundle config slot", () => {
  const bundleCode = fs.readFileSync(path.join(dshPkgDir, "lib/client-ui.js"), "utf8");
  let loadedModule = null;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(entry) {
          loadedModule = entry;
        },
      },
    },
    setTimeout,
    clearTimeout,
  };
  vm.runInNewContext(bundleCode, sandbox);

  assert.ok(loadedModule, "window.__ModuleLoader__.load should be invoked");
  assert.equal(loadedModule.id, "dsh-zotweave");
  assert.equal(typeof loadedModule.factory, "function");

  const mockRequire = (id) => {
    if (id === "react") return { useState: (v) => [v, () => {}], useEffect: () => {} };
    if (id === "react/jsx-runtime") return { jsx: () => null, jsxs: () => null, Fragment: "Fragment" };
    if (id === "@deepseek-ai/dsh-client-ui-primitives") {
      return {
        Button: () => null,
        StateDot: () => null,
        Switch: () => null,
        Tag: () => null,
        writeClipboard: async () => true,
      };
    }
    throw new Error(`Unexpected external require: ${id}`);
  };

  const exportsObj = loadedModule.factory(mockRequire);
  assert.equal(exportsObj[Symbol.toStringTag], "Module");
  assert.deepEqual(Array.from(exportsObj.inject), ["slots", "locale", "connection", "remote", "configForms"]);
  assert.equal(typeof exportsObj.apply, "function");

  let registeredLocaleNs = null;
  let registeredSlotMeta = null;
  const mockCtx = {
    effect(fn) {
      fn();
    },
    get(svc) {
      if (svc === "connection") {
        return { rpc: { call: async () => ({ ok: true, value: { zoteroOnline: true, activity: { recentEvents: [] } } }) } };
      }
      return undefined;
    },
    locale: {
      register(ns, dicts) {
        registeredLocaleNs = ns;
        assert.ok(dicts.zh?.title && dicts.en?.title);
        return () => {};
      },
    },
    remote: {
      $on() {
        return () => {};
      },
    },
    configForms: {
      get(ns) {
        assert.equal(ns, "zotweave");
        return {
          getSnapshot: () => ({ value: {}, writable: true, status: "ready" }),
          subscribe: () => () => {},
          set: async () => {},
        };
      },
    },
    slots: {
      inject(name, fn) {
        assert.equal(name, "plugins.bundle.config");
        fn();
      },
      register(meta, component) {
        registeredSlotMeta = meta;
        assert.equal(typeof component, "function");
      },
    },
  };

  exportsObj.apply(mockCtx);
  assert.equal(registeredLocaleNs, "settings.zotweave");
  assert.equal(registeredSlotMeta?.key, "dsh-zotweave");
  assert.equal(registeredSlotMeta?.name, "plugins.bundle.config");
  assert.equal(typeof registeredSlotMeta?.inject, "function");
});
