import type { createSchoolCommercialAssignmentService } from "./assignment-service";
import { SchoolCommercialRouteError } from "./route-service";

type Deps = {
  authenticate(): Promise<{ userId: string; type: "guest" | "regular" } | null>;
  enabled(): boolean;
  schemaAvailable(): Promise<boolean>;
  rateLimit(actorUserId: string): Promise<boolean>;
  service: ReturnType<typeof createSchoolCommercialAssignmentService>;
};
const reply = (status: number, body: unknown) =>
  Response.json(body, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
class BodyTooLarge extends Error {}
async function body(request: Request): Promise<unknown> {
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
export function createSchoolCommercialAssignmentHandler(deps: Deps) {
  return async (
    request: Request,
    projectId: string,
    schoolApplicationId: string
  ) => {
    const session = await deps.authenticate();
    if (!session) {
      return reply(401, { error: "authentication_required" });
    }
    if (session.type !== "regular" || !deps.enabled()) {
      return reply(404, { error: "not_found" });
    }
    if (request.method !== "GET" && request.method !== "POST") {
      return reply(405, { error: "invalid_request" });
    }
    const origin = request.headers.get("origin");
    if (origin !== null && origin !== new URL(request.url).origin) {
      return reply(403, { error: "origin_denied" });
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
        return reply(503, { error: "assignment_unavailable" });
      }
      if (request.method === "GET") {
        const query = new URL(request.url).searchParams;
        if (
          [...query.keys()].some((key) => key !== "assignmentId") ||
          query.getAll("assignmentId").length !== 1
        ) {
          return reply(400, { error: "invalid_request" });
        }
        return reply(200, {
          assignment: await deps.service.read({
            actorUserId: session.userId,
            projectId,
            schoolApplicationId,
            assignmentId: query.get("assignmentId") ?? "",
          }),
        });
      }
      const value = await body(request);
      if (
        !value ||
        typeof value !== "object" ||
        Array.isArray(value) ||
        "projectId" in value ||
        "schoolApplicationId" in value
      ) {
        return reply(400, { error: "invalid_request" });
      }
      const result = await deps.service.write(session.userId, {
        ...value,
        projectId,
        schoolApplicationId,
      });
      return reply(result.replayed ? 200 : 201, result);
    } catch (error) {
      if (error instanceof BodyTooLarge) {
        return reply(413, { error: "request_too_large" });
      }
      if (error instanceof SyntaxError) {
        return reply(400, { error: "invalid_request" });
      }
      if (error instanceof SchoolCommercialRouteError) {
        return reply(
          error.code === "invalid_request"
            ? 400
            : error.code === "not_found"
              ? 404
              : error.code === "identity_unavailable" ||
                  error.code === "authority_unavailable"
                ? 503
                : 409,
          { error: error.code }
        );
      }
      return reply(503, { error: "assignment_unavailable" });
    }
  };
}
