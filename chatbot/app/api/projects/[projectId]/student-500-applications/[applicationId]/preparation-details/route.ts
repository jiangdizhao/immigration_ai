import { z } from "zod";
import { student500ContextSchema } from "@/lib/student-500/http";
import { automaticEvidence } from "@/lib/student-500/automatic-evidence-runtime";
import { student500PreparationDetailsForOwner } from "@/lib/student-500/postgres-repository";
import { student500PreparationDetailsSchema } from "@/lib/student-500/preparation-details";
import {
  preparationFailure,
  preparationResponse,
  preparationScope,
} from "@/lib/student-500/preparation-details-http";
import { student500PreparationPrefill } from "@/lib/student-500/preparation-prefill";

type RouteContext = {
  params: Promise<{ projectId: string; applicationId: string }>;
};

const changeSchema = z
  .object({
    expectedRevision: z.number().int().nonnegative().safe(),
    operationId: z.string().uuid(),
    details: student500PreparationDetailsSchema,
    applicationContext: z
      .object({
        expectedApplicationRevision: z.number().int().positive().safe(),
        context: student500ContextSchema,
      })
      .strict()
      .optional(),
    adoptPrefill: z.record(z.string(), z.string().max(2000)).optional(),
    evidenceDeclaration: z
      .object({
        key: z.enum([
          "coeStatus",
          "englishEvidence",
          "financialEvidence",
          "oshcEvidence",
        ]),
        value: z.enum(["unknown", "reported_held", "reported_not_held"]),
        expectedApplicationRevision: z.number().int().nonnegative().safe(),
      })
      .strict()
      .optional(),
  })
  .strict();

export async function GET(_request: Request, context: RouteContext) {
  const scope = await preparationScope(await context.params);
  if (scope instanceof Response) {
    return scope;
  }
  try {
    const result = await student500PreparationDetailsForOwner(scope);
    if (!result) {
      return preparationResponse({ status: "unavailable" }, 503);
    }
    const [suggestedEvidence, prefill] = await Promise.all([
      automaticEvidence(scope).catch(() => []),
      student500PreparationPrefill(
        scope,
        result.versions[0]?.details ?? {},
        true
      ),
    ]);
    return preparationResponse({ ...result, suggestedEvidence, prefill });
  } catch (error) {
    return preparationFailure(error);
  }
}

export async function PUT(request: Request, context: RouteContext) {
  const scope = await preparationScope(await context.params);
  if (scope instanceof Response) {
    return scope;
  }
  if (
    request.headers.get("sec-fetch-site") === "cross-site" ||
    !request.headers.get("content-type")?.startsWith("application/json")
  ) {
    return preparationResponse({ status: "invalid_request" }, 400);
  }
  const reader = request.body?.getReader();
  if (!reader) {
    return preparationResponse({ status: "invalid_request" }, 400);
  }
  let parsed: ReturnType<typeof changeSchema.safeParse>;
  try {
    const decoder = new TextDecoder();
    let length = 0;
    let body = "";
    for (;;) {
      const result = await reader.read();
      if (result.done) {
        break;
      }
      length += result.value.byteLength;
      if (length > 32_768) {
        await reader.cancel();
        return preparationResponse({ status: "request_too_large" }, 413);
      }
      body += decoder.decode(result.value, { stream: true });
    }
    parsed = changeSchema.safeParse(JSON.parse(body + decoder.decode()));
  } catch {
    return preparationResponse({ status: "invalid_request" }, 400);
  } finally {
    reader.releaseLock();
  }
  if (!parsed.success) {
    return preparationResponse(
      {
        status: "invalid_request",
        fields: parsed.error.issues.map((issue) => issue.path.join(".")),
      },
      400
    );
  }
  try {
    const { adoptPrefill, ...change } = parsed.data;
    if (adoptPrefill && Object.keys(adoptPrefill).length) {
      const saved = await student500PreparationDetailsForOwner(scope);
      if (!saved) {
        return preparationResponse({ status: "unavailable" }, 503);
      }
      const initial = saved.versions[0]?.details ?? {};
      const prefill = await student500PreparationPrefill(scope, initial);
      for (const [key, value] of Object.entries(adoptPrefill)) {
        const field = prefill[key as keyof typeof prefill];
        if (
          !Object.hasOwn(prefill, key) ||
          field?.value !== value ||
          Object.hasOwn(change.details, key)
        ) {
          return preparationResponse({ status: "sources_changed" }, 409);
        }
      }
      change.details = student500PreparationDetailsSchema.parse({
        ...change.details,
        ...adoptPrefill,
      });
    }
    const result = await student500PreparationDetailsForOwner(scope, change);
    return result
      ? preparationResponse({
          versions: result.versions,
          applicationRevision: result.applicationRevision,
          context: result.context,
        })
      : preparationResponse({ status: "unavailable" }, 503);
  } catch (error) {
    return preparationFailure(error);
  }
}
