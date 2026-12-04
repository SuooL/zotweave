/**
 * Shared /api unary RPC routes for dsh-zotweave.
 * Speaks the DeepSeek Harness Connection RPC JSON envelope so Desktop and Web
 * settings cards can inspect live Zotero status, run searches, trigger semantic
 * index jobs, and export BibTeX citations.
 */

export const RPC_NAMESPACE = "dsh-zotweave";

export const RPC_ENDPOINTS = ["status", "search", "index", "export", "clear-activity"];

export function createRpcFetchHandler(endpoint, handleRpc) {
  const expectedMethod = `${RPC_NAMESPACE}/${endpoint}`;
  return async (request) => {
    const mediaType = request.headers.get("content-type")?.split(";", 1)[0]?.trim().toLowerCase();
    if (mediaType !== "application/json") {
      return new Response("content type must be application/json", { status: 415 });
    }
    let body;
    try {
      body = await request.json();
    } catch {
      return new Response("body is not JSON", { status: 400 });
    }
    const rpcId = typeof body?.rpcId === "string" ? body.rpcId : "invalid-request";
    if (body?.type !== "client-request" || typeof body?.rpcId !== "string" || body.method !== expectedMethod) {
      return Response.json({
        type: "server-response",
        rpcId,
        result: {
          ok: false,
          error: {
            code: "gateway/bad-request",
            message: `invalid client-request for ${JSON.stringify(expectedMethod)}`,
            details: {},
          },
        },
      });
    }
    try {
      const result = await handleRpc(endpoint, body.payload);
      return Response.json({ type: "server-response", rpcId, result });
    } catch (error) {
      return new Response(`handler failure: ${error instanceof Error ? error.message : String(error)}`, {
        status: 500,
      });
    }
  };
}

export function registerRpcRoutes(connection, handleRpc) {
  if (!connection?.fetch?.register) {
    return () => {};
  }
  const disposers = RPC_ENDPOINTS.map((endpoint) =>
    connection.fetch.register({
      path: `/api/${RPC_NAMESPACE}/${endpoint}`,
      methods: ["POST"],
      requestBody: "buffered",
      fetch: createRpcFetchHandler(endpoint, handleRpc),
    })
  );
  return async () => {
    await Promise.all(
      disposers.map((dispose) => {
        try {
          return dispose?.();
        } catch {
          return undefined;
        }
      })
    );
  };
}
