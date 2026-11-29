import { createHash } from "node:crypto";
import { z } from "zod";
import { canonicalJson } from "@/lib/managed-target/policy";

const cleanText = (maximum: number) => z.string().trim().min(1).max(maximum);
const uuid = z
  .string()
  .uuid()
  .transform((value) => value.toLowerCase());
const timestamp = z.string().datetime({ offset: true });
const actionFields = {
  operationKey: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$/u),
};

/** Public transport is metadata-only. Form bytes come from an injected resolver. */
export const commercialRegistryWriteSchema = z.discriminatedUnion("action", [
  z
    .object({
      ...actionFields,
      action: z.literal("create_partner"),
      kind: z.enum([
        "own_organization",
        "australian_first_tier",
        "domestic_intake",
      ]),
      displayName: cleanText(200),
      legalName: cleanText(200).nullable(),
    })
    .strict(),
  z
    .object({
      ...actionFields,
      action: z.literal("record_institution"),
      sourceInstitutionId: cleanText(128),
      displayName: cleanText(200),
      evidenceReference: cleanText(256),
    })
    .strict(),
  z
    .object({
      ...actionFields,
      action: z.literal("record_representation"),
      institutionId: uuid,
      organizationId: uuid,
      channel: z.enum(["managed_direct", "managed_first_tier"]),
      evidenceReference: cleanText(256),
      verification: z.enum(["operator_recorded", "authority_verified"]),
      validFrom: timestamp.nullable(),
      validUntil: timestamp.nullable(),
    })
    .strict(),
  z
    .object({
      ...actionFields,
      action: z.literal("record_form"),
      representationId: uuid,
      version: z.number().int().positive().safe(),
      applicability: z.enum(["required", "not_required", "unknown"]),
      accessClass: z.enum(["public", "channel_restricted"]),
      sourceReference: cleanText(256),
      validFrom: timestamp.nullable(),
      validUntil: timestamp.nullable(),
    })
    .strict(),
  z
    .object({
      ...actionFields,
      action: z.literal("deactivate"),
      entityKind: z.enum(["partner", "institution", "representation"]),
      entityId: uuid,
      expectedRevision: z.number().int().positive().safe(),
    })
    .strict(),
]);
export type CommercialRegistryWrite = z.infer<
  typeof commercialRegistryWriteSchema
>;
export type RegistryAuthorityAction =
  | CommercialRegistryWrite["action"]
  | "verify_institution"
  | "verify_representation"
  | "approve_form_not_required"
  | "list";
export type RegistryOperationCapability =
  | "list"
  | "create_partner"
  | "record_institution"
  | "verify_institution"
  | "record_representation"
  | "verify_representation"
  | "record_form"
  | "approve_form_not_required"
  | "deactivate";
export type RegistryCapabilityStatus = "available" | "denied" | "unavailable";
export type CommercialRegistryCapabilities = Readonly<
  Record<RegistryOperationCapability, RegistryCapabilityStatus>
>;
const UNAVAILABLE_REGISTRY_CAPABILITIES: CommercialRegistryCapabilities = {
  list: "unavailable",
  create_partner: "unavailable",
  record_institution: "unavailable",
  verify_institution: "unavailable",
  record_representation: "unavailable",
  verify_representation: "unavailable",
  record_form: "unavailable",
  approve_form_not_required: "unavailable",
  deactivate: "unavailable",
};
export type CommercialRegistryAuthority = {
  /** UI hint only. Every operation is re-authorized against its actual request. */
  capabilities?(actorUserId: string): CommercialRegistryCapabilities;
  decide(input: {
    actorUserId: string;
    action: RegistryAuthorityAction;
    requestSha256: string;
  }):
    | {
        status: "allowed";
        authorityCode: string;
        provenance: "synthetic_test" | "approved";
      }
    | { status: "denied" | "unavailable" };
};
export const unavailableCommercialRegistryAuthority: CommercialRegistryAuthority =
  { decide: () => ({ status: "unavailable" }) };
export type CommercialFormBytesResolver = {
  resolve(input: {
    representationId: string;
    sourceReference: string;
    version: number;
  }): Promise<
    { status: "available"; bytes: Uint8Array } | { status: "unavailable" }
  >;
};
export const unavailableCommercialFormBytes: CommercialFormBytesResolver = {
  resolve: async () => ({ status: "unavailable" }),
};
export type RegistryPreparedWrite = {
  actorUserId: string;
  request: CommercialRegistryWrite;
  requestSha256: string;
  authorityCode: string;
  verificationAuthorityCode: string | null;
  formBytes: { sha256: string; byteLength: number } | null;
  revalidate(): void;
};
export type CommercialRegistryStore = {
  /** Confirms the durable internal-admin identity; a browser role is insufficient. */
  assertAdmin(actorUserId: string): Promise<void>;
  /** Rechecks the actor's active internal-admin account and authoritative rows in a transaction. */
  write(
    input: RegistryPreparedWrite
  ): Promise<{ replayed: boolean; entityId: string; revision: number }>;
  list(input: {
    actorUserId: string;
    kind: "partner" | "institution" | "representation" | "form";
    revalidate(): void;
  }): Promise<readonly Record<string, unknown>[]>;
};
export class CommercialRegistryError extends Error {
  readonly code:
    | "invalid_request"
    | "authority_unavailable"
    | "authority_denied"
    | "identity_unavailable"
    | "state_conflict"
    | "revision_conflict"
    | "idempotency_conflict"
    | "limit_exceeded";
  constructor(code: CommercialRegistryError["code"]) {
    super(code);
    this.code = code;
  }
}

/** No role or feature flag alone can authorize a registry write. */
export function createCommercialRegistryService(input: {
  store: CommercialRegistryStore;
  authority: CommercialRegistryAuthority;
  bytes: CommercialFormBytesResolver;
}) {
  return {
    async capabilities(actorUserId: string) {
      if (!uuid.safeParse(actorUserId).success) {
        throw new CommercialRegistryError("invalid_request");
      }
      await input.store.assertAdmin(actorUserId);
      return (
        input.authority.capabilities?.(actorUserId) ??
        UNAVAILABLE_REGISTRY_CAPABILITIES
      );
    },
    async list(actorUserId: string, rawKind: unknown) {
      const kind = z
        .enum(["partner", "institution", "representation", "form"])
        .safeParse(rawKind);
      if (!kind.success || !uuid.safeParse(actorUserId).success) {
        throw new CommercialRegistryError("invalid_request");
      }
      const requestSha256 = createHash("sha256")
        .update(canonicalJson({ actorUserId, action: "list", kind: kind.data }))
        .digest("hex");
      const revalidate = () => {
        const decision = input.authority.decide({
          actorUserId,
          action: "list",
          requestSha256,
        });
        if (decision.status === "unavailable") {
          throw new CommercialRegistryError("authority_unavailable");
        }
        if (decision.status !== "allowed" || !decision.authorityCode.trim()) {
          throw new CommercialRegistryError("authority_denied");
        }
      };
      revalidate();
      return await input.store.list({
        actorUserId,
        kind: kind.data,
        revalidate,
      });
    },
    async write(actorUserId: string, raw: unknown) {
      const parsed = commercialRegistryWriteSchema.safeParse(raw);
      if (!parsed.success || !uuid.safeParse(actorUserId).success) {
        throw new CommercialRegistryError("invalid_request");
      }
      const request = parsed.data;
      if (
        "validFrom" in request &&
        request.validFrom !== null &&
        request.validUntil !== null &&
        Date.parse(request.validFrom) >= Date.parse(request.validUntil)
      ) {
        throw new CommercialRegistryError("invalid_request");
      }
      const requestSha256 = createHash("sha256")
        .update(canonicalJson({ actorUserId, request }))
        .digest("hex");
      const check = (action: RegistryAuthorityAction) => {
        const decision = input.authority.decide({
          actorUserId,
          action,
          requestSha256,
        });
        if (decision.status === "unavailable") {
          throw new CommercialRegistryError("authority_unavailable");
        }
        if (decision.status !== "allowed" || !decision.authorityCode.trim()) {
          throw new CommercialRegistryError("authority_denied");
        }
        return decision.authorityCode;
      };
      const authorityCode = check(request.action);
      let verificationAuthorityCode: string | null = null;
      if (request.action === "record_institution") {
        verificationAuthorityCode = check("verify_institution");
      }
      if (
        request.action === "record_representation" &&
        request.verification === "authority_verified"
      ) {
        verificationAuthorityCode = check("verify_representation");
      }
      if (
        request.action === "record_form" &&
        request.applicability === "not_required"
      ) {
        verificationAuthorityCode = check("approve_form_not_required");
      }
      let formBytes: RegistryPreparedWrite["formBytes"] = null;
      if (
        request.action === "record_form" &&
        request.applicability === "required"
      ) {
        const resolved = await input.bytes.resolve({
          representationId: request.representationId,
          sourceReference: request.sourceReference,
          version: request.version,
        });
        if (resolved.status === "available") {
          if (
            resolved.bytes.byteLength === 0 ||
            resolved.bytes.byteLength > 10 * 1024 * 1024
          ) {
            throw new CommercialRegistryError("limit_exceeded");
          }
          formBytes = {
            sha256: createHash("sha256").update(resolved.bytes).digest("hex"),
            byteLength: resolved.bytes.byteLength,
          };
        }
      }
      const revalidate = () => {
        if (check(request.action) !== authorityCode) {
          throw new CommercialRegistryError("authority_denied");
        }
        const verificationAction =
          request.action === "record_institution"
            ? "verify_institution"
            : request.action === "record_representation" &&
                request.verification === "authority_verified"
              ? "verify_representation"
              : request.action === "record_form" &&
                  request.applicability === "not_required"
                ? "approve_form_not_required"
                : null;
        if (
          verificationAction &&
          check(verificationAction) !== verificationAuthorityCode
        ) {
          throw new CommercialRegistryError("authority_denied");
        }
      };
      return input.store.write({
        actorUserId,
        request,
        requestSha256,
        authorityCode,
        verificationAuthorityCode,
        formBytes,
        revalidate,
      });
    },
  };
}
