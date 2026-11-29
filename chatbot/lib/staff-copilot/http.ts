import { type createStaffCopilotService, StaffCopilotError } from "./service";

type Deps = {
  authenticate(): Promise<{
    userId: string;
    type: "guest" | "regular";
    role: string;
  } | null>;
  enabled(): boolean;
  schemaAvailable(): Promise<boolean>;
  rateLimit(actorUserId: string): Promise<boolean>;
  service: ReturnType<typeof createStaffCopilotService>;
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
      if (size > 4096) {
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

export function createStaffCopilotHandler(deps: Deps) {
  type Prepared =
    | {
        ok: true;
        session: { userId: string; type: "guest" | "regular"; role: string };
      }
    | { ok: false; response: Response };

  async function prepare(request: Request): Promise<Prepared> {
    const session = await deps.authenticate();
    if (!session) {
      return {
        ok: false,
        response: reply(401, { error: "authentication_required" }),
      };
    }
    if (
      session.type !== "regular" ||
      session.role !== "user" ||
      !deps.enabled()
    ) {
      return { ok: false, response: reply(404, { error: "not_found" }) };
    }
    if (
      request.method === "POST" &&
      request.headers.get("origin") !== null &&
      request.headers.get("origin") !== new URL(request.url).origin
    ) {
      return { ok: false, response: reply(403, { error: "origin_denied" }) };
    }
    if (request.method === "POST") {
      if (
        !/^application\/json(?:\s*;|$)/iu.test(
          request.headers.get("content-type") ?? ""
        )
      ) {
        return {
          ok: false,
          response: reply(400, { error: "invalid_request" }),
        };
      }
      const contentLength = request.headers.get("content-length");
      if (
        contentLength !== null &&
        (!/^\d+$/u.test(contentLength) || Number(contentLength) > 4096)
      ) {
        return {
          ok: false,
          response: reply(413, { error: "request_too_large" }),
        };
      }
    }
    if (!(await deps.rateLimit(session.userId))) {
      return { ok: false, response: reply(429, { error: "rate_limited" }) };
    }
    if (!(await deps.schemaAvailable())) {
      return {
        ok: false,
        response: reply(503, { error: "staff_copilot_unavailable" }),
      };
    }
    return { ok: true, session };
  }

  return {
    async getQueue(request: Request): Promise<Response> {
      if (request.method !== "GET") {
        return reply(405, { error: "invalid_request" });
      }
      const prepared = await prepare(request);
      if (!prepared.ok) {
        return prepared.response;
      }
      try {
        return reply(200, {
          queue: await deps.service.list(prepared.session.userId),
        });
      } catch (error) {
        if (error instanceof StaffCopilotError) {
          return reply(503, { error: error.code });
        }
        return reply(503, { error: "staff_copilot_unavailable" });
      }
    },

    async postDraft(request: Request): Promise<Response> {
      if (request.method !== "POST") {
        return reply(405, { error: "invalid_request" });
      }
      const prepared = await prepare(request);
      if (!prepared.ok) {
        return prepared.response;
      }
      try {
        const result = await deps.service.draft(
          prepared.session.userId,
          await readJson(request)
        );
        return reply(200, result);
      } catch (error) {
        if (error instanceof OversizedBody) {
          return reply(413, { error: "request_too_large" });
        }
        if (error instanceof InvalidBody || error instanceof SyntaxError) {
          return reply(400, { error: "invalid_request" });
        }
        if (error instanceof StaffCopilotError) {
          return reply(
            error.code === "invalid_request"
              ? 400
              : error.code === "assignment_unavailable"
                ? 404
                : 503,
            { error: error.code }
          );
        }
        return reply(503, { error: "staff_copilot_unavailable" });
      }
    },
  };
}
