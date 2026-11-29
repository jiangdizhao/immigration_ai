import { createHash } from "node:crypto";
import { z } from "zod";
import { canonicalJson } from "@/lib/managed-target/policy";
import { SchoolCommercialRouteError } from "./route-service";

const uuid = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());
const fields = {
  projectId: uuid,
  schoolApplicationId: uuid,
  expectedProjectRevision: z.number().int().positive().safe(),
  operationKey: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u),
};
export const schoolCommercialAssignmentWriteSchema = z.discriminatedUnion(
  "action",
  [
    z
      .object({
        ...fields,
        action: z.literal("propose"),
        workerUserId: uuid,
        organizationId: uuid,
        purpose: z.enum(["school_preparation", "school_handoff"]),
        expectedTargetRevision: z.number().int().positive().safe(),
      })
      .strict(),
    z
      .object({
        ...fields,
        action: z.literal("accept"),
        assignmentId: uuid,
        expectedAssignmentRevision: z.number().int().positive().safe(),
      })
      .strict(),
    z
      .object({
        ...fields,
        action: z.literal("revoke"),
        assignmentId: uuid,
        expectedAssignmentRevision: z.number().int().positive().safe(),
      })
      .strict(),
  ]
);
export type SchoolCommercialAssignmentWrite = z.infer<
  typeof schoolCommercialAssignmentWriteSchema
>;
export type SchoolCommercialAssignmentView = {
  assignmentId: string;
  projectId: string;
  schoolApplicationId: string;
  targetRevision: number;
  workerUserId: string;
  organizationId: string;
  purpose: "school_preparation" | "school_handoff";
  status: "pending" | "active" | "revoked";
  revision: number;
  projectRevision: number;
  sourceValidity: "current" | "stale" | "unavailable";
};
export type SchoolCommercialAssignmentStatus = Pick<
  SchoolCommercialAssignmentView,
  "purpose" | "status" | "revision" | "targetRevision" | "sourceValidity"
>;
export type SchoolCommercialAssignmentStore = {
  read(input: {
    actorUserId: string;
    projectId: string;
    schoolApplicationId: string;
    assignmentId: string;
  }): Promise<SchoolCommercialAssignmentView>;
  listForTarget(input: {
    actorUserId: string;
    projectId: string;
    schoolApplicationId: string;
  }): Promise<{
    items: readonly SchoolCommercialAssignmentStatus[];
    hasMore: boolean;
  }>;
  write(input: {
    actorUserId: string;
    request: SchoolCommercialAssignmentWrite;
    requestSha256: string;
  }): Promise<{
    replayed: boolean;
    assignment: SchoolCommercialAssignmentView;
  }>;
};
export function createSchoolCommercialAssignmentService(
  store: SchoolCommercialAssignmentStore
) {
  return {
    async read(input: {
      actorUserId: string;
      projectId: string;
      schoolApplicationId: string;
      assignmentId: string;
    }) {
      if (!Object.values(input).every((id) => uuid.safeParse(id).success)) {
        throw new SchoolCommercialRouteError("invalid_request");
      }
      return await store.read(input);
    },
    async listForTarget(input: {
      actorUserId: string;
      projectId: string;
      schoolApplicationId: string;
    }) {
      if (!Object.values(input).every((id) => uuid.safeParse(id).success)) {
        throw new SchoolCommercialRouteError("invalid_request");
      }
      return await store.listForTarget(input);
    },
    async write(actorUserId: string, body: unknown) {
      const parsed = schoolCommercialAssignmentWriteSchema.safeParse(body);
      if (!parsed.success || !uuid.safeParse(actorUserId).success) {
        throw new SchoolCommercialRouteError("invalid_request");
      }
      const requestSha256 = createHash("sha256")
        .update(canonicalJson({ actorUserId, request: parsed.data }))
        .digest("hex");
      return await store.write({
        actorUserId,
        request: parsed.data,
        requestSha256,
      });
    },
  };
}
