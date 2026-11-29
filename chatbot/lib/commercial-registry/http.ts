import {
  CommercialRegistryError,
  commercialRegistryWriteSchema,
  type createCommercialRegistryService,
} from "./service";

type Service = ReturnType<typeof createCommercialRegistryService>;
type Deps = {
  authenticate(): Promise<{ userId: string; type: "guest" | "regular" } | null>;
  enabled(): boolean;
  schemaAvailable(): Promise<boolean>;
  rateLimit(actorUserId: string): Promise<boolean>;
  service: Pick<Service, "capabilities" | "write" | "list">;
};
const reply = (status: number, body: unknown) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
class BodyTooLarge extends Error {}
async function readBody(request: Request): Promise<unknown> {
  if (!request.body) {
    throw new SyntaxError("missing body");
  }
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      size += value.byteLength;
      if (size > 8192) {
        await reader.cancel().catch(() => undefined);
        throw new BodyTooLarge();
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  try {
    return JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new SyntaxError("invalid JSON");
  }
}

/** Internal-only metadata API; no customer data or file-byte upload. */
export function createCommercialRegistryHandler(deps: Deps) {
  return async (request: Request) => {
    const session = await deps.authenticate();
    if (!session) {
      return reply(401, { error: "authentication_required" });
    }
    if (session.type !== "regular" || !deps.enabled()) {
      return reply(404, { error: "not_found" });
    }
    const origin = request.headers.get("origin");
    if (origin !== null && origin !== new URL(request.url).origin) {
      return reply(403, { error: "origin_denied" });
    }
    if (request.method !== "GET" && request.method !== "POST") {
      return reply(405, { error: "invalid_request" });
    }
    if (
      request.method === "POST" &&
      !/^application\/json(?:\s*;|$)/iu.test(
        request.headers.get("content-type") ?? ""
      )
    ) {
      return reply(400, { error: "invalid_request" });
    }
    const length = request.headers.get("content-length");
    if (length !== null && (!/^\d+$/u.test(length) || Number(length) > 8192)) {
      return reply(413, { error: "request_too_large" });
    }
    try {
      if (!(await deps.rateLimit(session.userId))) {
        return reply(429, { error: "rate_limited" });
      }
      if (!(await deps.schemaAvailable())) {
        return reply(503, { error: "registry_unavailable" });
      }
      if (request.method === "GET") {
        const parameters = new URL(request.url).searchParams;
        if (
          [...parameters.keys()].some(
            (key) => key !== "kind" && key !== "capabilities"
          )
        ) {
          return reply(400, { error: "invalid_request" });
        }
        if (
          parameters.getAll("capabilities").length > 1 ||
          parameters.getAll("kind").length > 1
        ) {
          return reply(400, { error: "invalid_request" });
        }
        if (parameters.get("capabilities") === "1" && !parameters.has("kind")) {
          return reply(200, {
            capabilities: await deps.service.capabilities(session.userId),
          });
        }
        if (
          parameters.has("capabilities") ||
          parameters.getAll("kind").length !== 1
        ) {
          return reply(400, { error: "invalid_request" });
        }
        return reply(200, {
          items: await deps.service.list(
            session.userId,
            parameters.get("kind")
          ),
        });
      }
      const parsed = commercialRegistryWriteSchema.safeParse(
        await readBody(request)
      );
      if (!parsed.success) {
        return reply(400, { error: "invalid_request" });
      }
      const result = await deps.service.write(session.userId, parsed.data);
      return reply(result.replayed ? 200 : 201, result);
    } catch (error) {
      if (error instanceof BodyTooLarge) {
        return reply(413, { error: "request_too_large" });
      }
      if (error instanceof SyntaxError) {
        return reply(400, { error: "invalid_request" });
      }
      if (error instanceof CommercialRegistryError) {
        const status =
          error.code === "invalid_request"
            ? 400
            : error.code === "authority_denied"
              ? 403
              : error.code === "authority_unavailable" ||
                  error.code === "identity_unavailable"
                ? 503
                : error.code === "limit_exceeded"
                  ? 413
                  : 409;
        return reply(status, { error: error.code });
      }
      return reply(503, { error: "registry_unavailable" });
    }
  };
}
