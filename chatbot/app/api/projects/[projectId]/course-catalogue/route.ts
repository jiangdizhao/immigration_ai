import { randomUUID } from "node:crypto";
import { z } from "zod";
import { auth } from "@/app/(auth)/auth";
import {
  CATALOGUE_PAGE_SIZE,
  catalogueIdSchema,
  catalogueQuerySchema,
  catalogueSnapshotSchema,
} from "@/lib/course-catalogue/catalogue";
import { readCourseResearchHistory } from "@/lib/course-catalogue/research-history";
import {
  catalogueManifest,
  catalogueScopeKey,
  readCatalogue,
} from "@/lib/course-catalogue/runtime";
import { projectFoundationRepository } from "@/lib/db/project-foundation";
import { schoolApplicationSchemaAvailable } from "@/lib/db/school-application-schema-availability";
import { projectChatWritesEnabled } from "@/lib/projects/chat-policy";
import {
  SCHOOL_APPLICATION_MAX_TEXT,
  SchoolApplicationError,
  schoolApplicationsEnabled,
} from "@/lib/school-applications/contracts";
import { schoolApplicationService } from "@/lib/school-applications/runtime";
import {
  ACTION_PROPOSAL_TTL_MS,
  issueCatalogueCourseToken,
  verifyCatalogueCourseToken,
} from "@/lib/workspace/action-proposals";

const requestSchema = z.discriminatedUnion("action", [
  z
    .object({
      action: z.literal("batches"),
      chatId: z.string().uuid(),
      offset: z.number().int().min(0).max(12_000),
    })
    .strict(),
  z
    .object({
      action: z.literal("search"),
      query: catalogueQuerySchema,
      page: z.number().int().min(0).max(2500),
      snapshot: catalogueSnapshotSchema.optional(),
      restore: z.array(catalogueIdSchema).max(24).optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("preview"),
      snapshot: catalogueSnapshotSchema,
      id: catalogueIdSchema,
      intendedIntake: z.string().trim().max(120).nullable().optional(),
    })
    .strict(),
  z
    .object({
      action: z.literal("confirm"),
      confirmationToken: z.string().min(1).max(2000),
    })
    .strict(),
]);

function respond(value: unknown, status = 200) {
  return Response.json(value, {
    status,
    headers: { "Cache-Control": "private, no-store" },
  });
}

export async function POST(
  request: Request,
  context: { params: Promise<{ projectId: string }> }
) {
  const session = await auth();
  if (!session?.user?.id) {
    return respond({ error: "authentication_required" }, 401);
  }
  const { projectId } = await context.params;
  if (
    session.user.role !== "user" ||
    session.user.type === "guest" ||
    !z.string().uuid().safeParse(projectId).success
  ) {
    return respond({ error: "workspace_unavailable" }, 404);
  }

  try {
    const actorUserId = session.user.id;
    const project = await projectFoundationRepository.getProjectForActor({
      actorUserId,
      projectId,
    });
    if (!project) {
      return respond({ error: "workspace_unavailable" }, 404);
    }
    if (
      !schoolApplicationsEnabled() ||
      !(await schoolApplicationSchemaAvailable())
    ) {
      return respond({ error: "catalogue_unavailable" }, 503);
    }

    if (
      !/^application\/json(?:\s*;|$)/iu.test(
        request.headers.get("content-type") ?? ""
      )
    ) {
      return respond({ error: "invalid_request" }, 415);
    }
    const reader = request.body?.getReader();
    if (!reader) {
      return respond({ error: "invalid_request" }, 400);
    }
    const bytes = new Uint8Array(4096);
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) {
        break;
      }
      if (size + value.byteLength > bytes.byteLength) {
        await reader.cancel();
        return respond({ error: "invalid_request" }, 413);
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    const raw = new TextDecoder().decode(bytes.subarray(0, size));
    let value: unknown;
    try {
      value = JSON.parse(raw);
    } catch {
      return respond({ error: "invalid_request" }, 400);
    }
    const parsed = requestSchema.safeParse(value);
    if (!parsed.success) {
      return respond({ error: "invalid_request" }, 400);
    }
    const payload = parsed.data;
    if (payload.action === "batches") {
      return respond(
        await readCourseResearchHistory({
          actorUserId,
          projectId,
          chatId: payload.chatId,
          offset: payload.offset,
        })
      );
    }
    const snapshot = catalogueManifest.artifactSha256;
    if (
      "snapshot" in payload &&
      payload.snapshot &&
      payload.snapshot !== snapshot
    ) {
      return respond({ error: "catalogue_snapshot_changed" }, 409);
    }

    const catalogue = await readCatalogue();
    if (payload.action === "search") {
      const matches = catalogue.all(payload.query);
      const start = payload.page * CATALOGUE_PAGE_SIZE;
      const matchIds = payload.restore?.length
        ? new Set(payload.restore)
        : null;
      return respond({
        scope: { snapshot, query: payload.query },
        researchScope: catalogueScopeKey({ snapshot, query: payload.query }),
        snapshotDate: catalogueManifest.snapshotDate,
        attribution: catalogueManifest.attribution,
        catalogueUrl: catalogueManifest.dataset,
        registerUrl: catalogueManifest.registerUrl,
        licence: catalogueManifest.licence,
        total: matches.length,
        pageSize: CATALOGUE_PAGE_SIZE,
        courses: matches.slice(start, start + CATALOGUE_PAGE_SIZE),
        restored: matchIds ? matches.filter(({ id }) => matchIds.has(id)) : [],
        qualifications: catalogue.qualifications,
        fields: catalogue.fields,
      });
    }

    const secret = process.env.AUTH_SECRET;
    if (!projectChatWritesEnabled() || !secret?.trim()) {
      return respond({ error: "preparation_unavailable" }, 503);
    }
    if (payload.action === "preview") {
      const course = catalogue.byId.get(payload.id);
      if (
        !course ||
        course.title.length > SCHOOL_APPLICATION_MAX_TEXT ||
        course.institution.length > SCHOOL_APPLICATION_MAX_TEXT
      ) {
        return respond({ error: "course_unavailable" }, 404);
      }
      // Run the existing business authority check before issuing confirmation.
      await schoolApplicationService.listProjectState({
        actorUserId,
        projectId,
      });
      const issuedAt = Date.now();
      return respond({
        course,
        snapshotDate: catalogueManifest.snapshotDate,
        intendedIntake: payload.intendedIntake ?? null,
        confirmationToken: issueCatalogueCourseToken(
          {
            kind: "create_school_from_cricos",
            actorUserId,
            projectId,
            snapshot,
            courseId: course.id,
            intendedIntake: payload.intendedIntake ?? null,
            operationId: randomUUID(),
            issuedAt,
            expiresAt: issuedAt + ACTION_PROPOSAL_TTL_MS,
          },
          secret
        ),
      });
    }

    const claims = verifyCatalogueCourseToken({
      token: payload.confirmationToken,
      secret,
      actorUserId,
    });
    if (
      !claims ||
      claims.projectId !== projectId ||
      claims.snapshot !== snapshot
    ) {
      return respond({ error: "preview_unavailable" }, 409);
    }
    const course = catalogue.byId.get(claims.courseId);
    if (!course) {
      return respond({ error: "course_unavailable" }, 409);
    }
    const saved = await schoolApplicationService.create({
      actorUserId,
      projectId,
      operationId: claims.operationId,
      courseTitle: course.title,
      institutionName: course.institution,
      ...(claims.intendedIntake === undefined
        ? {}
        : { intakeLabel: claims.intendedIntake }),
    });
    const readback = await schoolApplicationService.getProjectState({
      actorUserId,
      projectId,
      applicationId: saved.application.applicationId,
    });
    if (
      readback.course.title !== course.title ||
      readback.institution.name !== course.institution ||
      readback.intake.label !== (claims.intendedIntake ?? null)
    ) {
      return respond({ error: "readback_unavailable" }, 409);
    }
    return respond({
      targetId: readback.applicationId,
      readback: "verified",
      replayed: saved.replayed,
    });
  } catch (error) {
    if (error instanceof SchoolApplicationError) {
      const conflict = [
        "limit_exceeded",
        "project_closed",
        "state_conflict",
        "idempotency_conflict",
      ].includes(error.code);
      return respond(
        { error: conflict ? "preparation_changed" : "workspace_unavailable" },
        conflict ? 409 : 404
      );
    }
    return respond({ error: "catalogue_unavailable" }, 503);
  }
}
