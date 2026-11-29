import {
  CommercialPreparationError,
  type createCommercialPreparationService,
} from "./service";

type Session = { userId: string; type: "guest" | "regular"; role: string };
type Deps = {
  authenticate(): Promise<Session | null>;
  enabled(): boolean;
  schemaAvailable(): Promise<boolean>;
  rateLimit(actorUserId: string): Promise<boolean>;
  service: ReturnType<typeof createCommercialPreparationService>;
};

const reply = (status: number, body: unknown) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });

class InvalidBody extends Error {}
class OversizedBody extends Error {}

async function readJson(request: Request): Promise<unknown> {
  if (!request.body) {
    throw new InvalidBody();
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
        throw new OversizedBody();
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
    throw new InvalidBody();
  }
}

function errorResponse(error: unknown): Response {
  if (error instanceof InvalidBody || error instanceof SyntaxError) {
    return reply(400, { error: "invalid_request" });
  }
  if (error instanceof OversizedBody) {
    return reply(413, { error: "request_too_large" });
  }
  if (error instanceof CommercialPreparationError) {
    const status =
      error.code === "invalid_request"
        ? 400
        : error.code === "not_found"
          ? 404
          : error.code === "consent_required"
            ? 403
            : error.code === "revision_conflict" ||
                error.code === "state_conflict" ||
                error.code === "idempotency_conflict" ||
                error.code === "duplicate_outstanding_request"
              ? 409
              : 503;
    return reply(status, { error: error.code });
  }
  return reply(503, { error: "commercial_preparation_unavailable" });
}

export function createCommercialPreparationHandler(deps: Deps) {
  async function prepare(request: Request) {
    const session = await deps.authenticate();
    if (!session) {
      return {
        ok: false as const,
        response: reply(401, { error: "authentication_required" }),
      };
    }
    if (
      session.type !== "regular" ||
      session.role !== "user" ||
      !deps.enabled()
    ) {
      return {
        ok: false as const,
        response: reply(404, { error: "not_found" }),
      };
    }
    if (request.method === "POST") {
      if (
        request.headers.get("origin") !== null &&
        request.headers.get("origin") !== new URL(request.url).origin
      ) {
        return {
          ok: false as const,
          response: reply(403, { error: "origin_denied" }),
        };
      }
      if (
        !/^application\/json(?:\s*;|$)/iu.test(
          request.headers.get("content-type") ?? ""
        )
      ) {
        return {
          ok: false as const,
          response: reply(400, { error: "invalid_request" }),
        };
      }
      const length = request.headers.get("content-length");
      if (
        length !== null &&
        (!/^\d+$/u.test(length) || Number(length) > 8192)
      ) {
        return {
          ok: false as const,
          response: reply(413, { error: "request_too_large" }),
        };
      }
    }
    if (!(await deps.rateLimit(session.userId))) {
      return {
        ok: false as const,
        response: reply(429, { error: "rate_limited" }),
      };
    }
    if (!(await deps.schemaAvailable())) {
      return {
        ok: false as const,
        response: reply(503, { error: "commercial_preparation_unavailable" }),
      };
    }
    return { ok: true as const, session };
  }

  return {
    async customerGet(
      request: Request,
      projectId: string,
      schoolApplicationId: string
    ) {
      if (request.method !== "GET") {
        return reply(405, { error: "invalid_request" });
      }
      const prepared = await prepare(request);
      if (!prepared.ok) {
        return prepared.response;
      }
      try {
        const view = await deps.service.readForCustomer(
          prepared.session.userId,
          projectId,
          schoolApplicationId
        );
        return reply(200, { preparation: view });
      } catch (error) {
        return errorResponse(error);
      }
    },
    async customerPost(
      request: Request,
      projectId: string,
      schoolApplicationId: string
    ) {
      if (request.method !== "POST") {
        return reply(405, { error: "invalid_request" });
      }
      const prepared = await prepare(request);
      if (!prepared.ok) {
        return prepared.response;
      }
      try {
        const result = await deps.service.customerAction(
          prepared.session.userId,
          projectId,
          schoolApplicationId,
          await readJson(request)
        );
        return reply(200, result);
      } catch (error) {
        return errorResponse(error);
      }
    },
    async workerGet(request: Request) {
      if (request.method !== "GET") {
        return reply(405, { error: "invalid_request" });
      }
      const prepared = await prepare(request);
      if (!prepared.ok) {
        return prepared.response;
      }
      try {
        const assignmentId = new URL(request.url).searchParams.get(
          "assignmentId"
        );
        const preparation = await deps.service.workerRead(
          prepared.session.userId,
          { assignmentId }
        );
        return reply(200, { preparation });
      } catch (error) {
        return errorResponse(error);
      }
    },
    async workerPost(request: Request) {
      if (request.method !== "POST") {
        return reply(405, { error: "invalid_request" });
      }
      const prepared = await prepare(request);
      if (!prepared.ok) {
        return prepared.response;
      }
      try {
        const result = await deps.service.workerAction(
          prepared.session.userId,
          await readJson(request)
        );
        return reply(200, result);
      } catch (error) {
        return errorResponse(error);
      }
    },
    async suggestionPost(request: Request) {
      if (request.method !== "POST") {
        return reply(405, { error: "invalid_request" });
      }
      const prepared = await prepare(request);
      if (!prepared.ok) {
        return prepared.response;
      }
      try {
        const suggestion = await deps.service.suggestRequest(
          prepared.session.userId,
          await readJson(request)
        );
        return reply(200, { suggestion });
      } catch (error) {
        return errorResponse(error);
      }
    },
  };
}
