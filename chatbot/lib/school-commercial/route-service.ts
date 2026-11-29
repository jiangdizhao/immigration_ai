import { createHash } from "node:crypto";
import { z } from "zod";
import { canonicalJson } from "@/lib/managed-target/policy";

const uuid = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());
const fields = {
  projectId: uuid,
  schoolApplicationId: uuid,
  expectedProjectRevision: z.number().int().positive().safe(),
  expectedTargetRevision: z.number().int().positive().safe(),
  expectedRouteRevision: z.number().int().nonnegative().safe(),
  operationKey: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u),
};
export const schoolCommercialRouteWriteSchema = z.discriminatedUnion("mode", [
  z.object({ ...fields, mode: z.literal("diy") }).strict(),
  z.object({ ...fields, mode: z.literal("managed_unselected") }).strict(),
  z
    .object({
      ...fields,
      mode: z.literal("managed_direct"),
      institutionId: uuid,
      representationId: uuid,
      expectedRepresentationRevision: z.number().int().positive().safe(),
      domesticIntakeOrganizationId: uuid.nullable(),
      formVersionId: uuid.nullable(),
    })
    .strict(),
  z
    .object({
      ...fields,
      mode: z.literal("managed_first_tier"),
      institutionId: uuid,
      representationId: uuid,
      expectedRepresentationRevision: z.number().int().positive().safe(),
      domesticIntakeOrganizationId: uuid.nullable(),
      formVersionId: uuid.nullable(),
    })
    .strict(),
]);
export type SchoolCommercialRouteWrite = z.infer<
  typeof schoolCommercialRouteWriteSchema
>;
export type SchoolCommercialRouteView = {
  routeId: string;
  versionId: string;
  revision: number;
  targetRevision: number;
  mode: SchoolCommercialRouteWrite["mode"];
  institutionId: string | null;
  representationId: string | null;
  representationRevision: number | null;
  domesticIntakeOrganizationId: string | null;
  formVersionId: string | null;
  recipientOrganizationId: string | null;
  formApplicability: "required" | "not_required" | "unknown" | "not_applicable";
  formAvailability: "available" | "unavailable" | "unknown" | "not_applicable";
  formVersion: number | null;
  projectRevision: number;
  sourceValidity: "current" | "stale" | "unavailable";
  sourceReason: string | null;
};
export class SchoolCommercialRouteError extends Error {
  readonly code:
    | "invalid_request"
    | "not_found"
    | "revision_conflict"
    | "idempotency_conflict"
    | "state_conflict"
    | "identity_unavailable"
    | "authority_unavailable";
  constructor(code: SchoolCommercialRouteError["code"]) {
    super(code);
    this.code = code;
  }
}
export type SchoolCommercialRouteStore = {
  read(input: {
    actorUserId: string;
    projectId: string;
    schoolApplicationId: string;
  }): Promise<SchoolCommercialRouteView | null>;
  set(input: {
    actorUserId: string;
    request: SchoolCommercialRouteWrite;
    requestSha256: string;
  }): Promise<{ replayed: boolean; route: SchoolCommercialRouteView }>;
};
export function createSchoolCommercialRouteService(
  store: SchoolCommercialRouteStore
) {
  return {
    async read(
      actorUserId: string,
      projectId: string,
      schoolApplicationId: string
    ) {
      if (
        ![actorUserId, projectId, schoolApplicationId].every(
          (id) => uuid.safeParse(id).success
        )
      ) {
        throw new SchoolCommercialRouteError("invalid_request");
      }
      return await store.read({
        actorUserId,
        projectId: projectId.toLowerCase(),
        schoolApplicationId: schoolApplicationId.toLowerCase(),
      });
    },
    async set(actorUserId: string, body: unknown) {
      const result = schoolCommercialRouteWriteSchema.safeParse(body);
      if (!result.success || !uuid.safeParse(actorUserId).success) {
        throw new SchoolCommercialRouteError("invalid_request");
      }
      const requestSha256 = createHash("sha256")
        .update(canonicalJson({ actorUserId, request: result.data }))
        .digest("hex");
      return await store.set({
        actorUserId,
        request: result.data,
        requestSha256,
      });
    },
  };
}
