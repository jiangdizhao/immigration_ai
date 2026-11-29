import "server-only";
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import {
  CommercialRegistryError,
  type CommercialRegistryStore,
  type RegistryPreparedWrite,
} from "@/lib/commercial-registry/service";
import { getLazyDatabase } from "./runtime-client";
import {
  commercialInstitutionIdentity,
  commercialPartnerOrganization,
  commercialRegistryOperation,
  commercialSchoolFormVersion,
  commercialSchoolRepresentation,
  user,
} from "./schema";

const db = getLazyDatabase();
type Database = typeof db;
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

function isUnique(error: unknown): boolean {
  for (
    let current = error, depth = 0;
    current && typeof current === "object" && depth < 4;
    depth += 1
  ) {
    const detail = current as { code?: unknown; cause?: unknown };
    if (detail.code === "23505") {
      return true;
    }
    current = detail.cause;
  }
  return false;
}

async function lockAdmin(tx: Transaction, actorUserId: string) {
  const [actor] = await tx
    .select({ id: user.id, role: user.role })
    .from(user)
    .where(eq(user.id, actorUserId))
    .for("update")
    .limit(1);
  if (!actor || actor.role !== "admin") {
    throw new CommercialRegistryError("authority_denied");
  }
}

/** Registry metadata does not authorize customer access or school representation. */
export function createPostgresCommercialRegistryStore(
  options: { database?: Database } = {}
): CommercialRegistryStore {
  const database = options.database ?? db;
  return {
    async assertAdmin(actorUserId) {
      await database.transaction(async (tx) => {
        await lockAdmin(tx, actorUserId);
      });
    },
    async list(input) {
      return await database.transaction(async (tx) => {
        await lockAdmin(tx, input.actorUserId);
        input.revalidate();
        const rows =
          input.kind === "partner"
            ? await tx
                .select({
                  id: commercialPartnerOrganization.id,
                  kind: commercialPartnerOrganization.kind,
                  displayName: commercialPartnerOrganization.displayName,
                  status: commercialPartnerOrganization.status,
                  revision: commercialPartnerOrganization.revision,
                })
                .from(commercialPartnerOrganization)
                .limit(101)
            : input.kind === "institution"
              ? await tx
                  .select({
                    id: commercialInstitutionIdentity.id,
                    sourceInstitutionId:
                      commercialInstitutionIdentity.sourceInstitutionId,
                    displayName: commercialInstitutionIdentity.displayName,
                    status: commercialInstitutionIdentity.status,
                    revision: commercialInstitutionIdentity.revision,
                  })
                  .from(commercialInstitutionIdentity)
                  .limit(101)
              : input.kind === "representation"
                ? await tx
                    .select({
                      id: commercialSchoolRepresentation.id,
                      institutionId:
                        commercialSchoolRepresentation.institutionId,
                      organizationId:
                        commercialSchoolRepresentation.organizationId,
                      channel: commercialSchoolRepresentation.channel,
                      status: commercialSchoolRepresentation.status,
                      verification: commercialSchoolRepresentation.verification,
                      validFrom: commercialSchoolRepresentation.validFrom,
                      validUntil: commercialSchoolRepresentation.validUntil,
                      revision: commercialSchoolRepresentation.revision,
                    })
                    .from(commercialSchoolRepresentation)
                    .limit(101)
                : await tx
                    .select({
                      id: commercialSchoolFormVersion.id,
                      institutionId: commercialSchoolFormVersion.institutionId,
                      representationId:
                        commercialSchoolFormVersion.representationId,
                      version: commercialSchoolFormVersion.version,
                      channel: commercialSchoolFormVersion.channel,
                      applicability: commercialSchoolFormVersion.applicability,
                      availability: commercialSchoolFormVersion.availability,
                      accessClass: commercialSchoolFormVersion.accessClass,
                      contentSha256: commercialSchoolFormVersion.contentSha256,
                      byteLength: commercialSchoolFormVersion.byteLength,
                      validFrom: commercialSchoolFormVersion.validFrom,
                      validUntil: commercialSchoolFormVersion.validUntil,
                    })
                    .from(commercialSchoolFormVersion)
                    .limit(101);
        if (rows.length > 100) {
          throw new CommercialRegistryError("limit_exceeded");
        }
        return rows;
      });
    },
    async write(input: RegistryPreparedWrite) {
      try {
        return await database.transaction(async (tx) => {
          await lockAdmin(tx, input.actorUserId);
          input.revalidate();
          const [existing] = await tx
            .select()
            .from(commercialRegistryOperation)
            .where(
              and(
                eq(commercialRegistryOperation.actorUserId, input.actorUserId),
                eq(
                  commercialRegistryOperation.operationKey,
                  input.request.operationKey
                )
              )
            )
            .for("update")
            .limit(1);
          if (existing) {
            if (existing.requestSha256 !== input.requestSha256) {
              throw new CommercialRegistryError("idempotency_conflict");
            }
            return {
              replayed: true,
              entityId: existing.entityId,
              revision: existing.entityRevision,
            };
          }
          const now = new Date();
          const operationId = randomUUID();
          const entityId =
            input.request.action === "deactivate"
              ? input.request.entityId
              : randomUUID();
          const entityKind =
            input.request.action === "create_partner"
              ? "partner"
              : input.request.action === "record_institution"
                ? "institution"
                : input.request.action === "record_representation"
                  ? "representation"
                  : input.request.action === "record_form"
                    ? "form"
                    : input.request.entityKind;
          const revision =
            input.request.action === "deactivate"
              ? input.request.expectedRevision + 1
              : 1;
          await tx.insert(commercialRegistryOperation).values({
            id: operationId,
            actorUserId: input.actorUserId,
            operationKey: input.request.operationKey,
            requestSha256: input.requestSha256,
            entityKind,
            entityId,
            entityRevision: revision,
            authorityCode: input.authorityCode,
            snapshot: { action: input.request.action, entityId, revision },
            createdAt: now,
          });
          if (input.request.action === "create_partner") {
            await tx.insert(commercialPartnerOrganization).values({
              id: entityId,
              kind: input.request.kind,
              displayName: input.request.displayName,
              legalName: input.request.legalName,
              status: "active",
              revision: 1,
              createdByUserId: input.actorUserId,
              lastOperationId: operationId,
              createdAt: now,
              updatedAt: now,
            });
          } else if (input.request.action === "record_institution") {
            if (!input.verificationAuthorityCode) {
              throw new CommercialRegistryError("identity_unavailable");
            }
            await tx.insert(commercialInstitutionIdentity).values({
              id: entityId,
              sourceInstitutionId: input.request.sourceInstitutionId,
              displayName: input.request.displayName,
              evidenceReference: input.request.evidenceReference,
              authorityCode: input.verificationAuthorityCode,
              status: "active",
              revision: 1,
              createdByUserId: input.actorUserId,
              lastOperationId: operationId,
              createdAt: now,
              updatedAt: now,
            });
          } else if (input.request.action === "record_representation") {
            const [institution] = await tx
              .select()
              .from(commercialInstitutionIdentity)
              .where(
                eq(
                  commercialInstitutionIdentity.id,
                  input.request.institutionId
                )
              )
              .for("update")
              .limit(1);
            const [organization] = await tx
              .select()
              .from(commercialPartnerOrganization)
              .where(
                eq(
                  commercialPartnerOrganization.id,
                  input.request.organizationId
                )
              )
              .for("update")
              .limit(1);
            if (
              !institution ||
              institution.status !== "active" ||
              !organization ||
              organization.status !== "active"
            ) {
              throw new CommercialRegistryError("identity_unavailable");
            }
            if (
              (input.request.channel === "managed_direct" &&
                organization.kind !== "own_organization") ||
              (input.request.channel === "managed_first_tier" &&
                organization.kind !== "australian_first_tier")
            ) {
              throw new CommercialRegistryError("state_conflict");
            }
            if (
              input.request.verification === "authority_verified" &&
              !input.verificationAuthorityCode
            ) {
              throw new CommercialRegistryError("authority_unavailable");
            }
            await tx.insert(commercialSchoolRepresentation).values({
              id: entityId,
              institutionId: institution.id,
              organizationId: organization.id,
              channel: input.request.channel,
              status: "active",
              verification: input.request.verification,
              validFrom: input.request.validFrom
                ? new Date(input.request.validFrom)
                : null,
              validUntil: input.request.validUntil
                ? new Date(input.request.validUntil)
                : null,
              evidenceReference: input.request.evidenceReference,
              authorityCode: input.verificationAuthorityCode,
              revision: 1,
              createdByUserId: input.actorUserId,
              lastOperationId: operationId,
              createdAt: now,
              updatedAt: now,
            });
          } else if (input.request.action === "record_form") {
            const [representation] = await tx
              .select()
              .from(commercialSchoolRepresentation)
              .where(
                eq(
                  commercialSchoolRepresentation.id,
                  input.request.representationId
                )
              )
              .for("update")
              .limit(1);
            if (!representation || representation.status !== "active") {
              throw new CommercialRegistryError("identity_unavailable");
            }
            if (
              input.request.applicability === "not_required" &&
              !input.verificationAuthorityCode
            ) {
              throw new CommercialRegistryError("authority_unavailable");
            }
            await tx.insert(commercialSchoolFormVersion).values({
              id: entityId,
              institutionId: representation.institutionId,
              representationId: representation.id,
              version: input.request.version,
              channel: representation.channel,
              applicability: input.request.applicability,
              availability: input.formBytes ? "available" : "unavailable",
              accessClass: input.request.accessClass,
              sourceReference: input.request.sourceReference,
              authorityCode: input.verificationAuthorityCode,
              contentSha256: input.formBytes?.sha256 ?? null,
              byteLength: input.formBytes?.byteLength ?? null,
              validFrom: input.request.validFrom
                ? new Date(input.request.validFrom)
                : null,
              validUntil: input.request.validUntil
                ? new Date(input.request.validUntil)
                : null,
              createdByUserId: input.actorUserId,
              operationId,
              createdAt: now,
            });
          } else {
            const table =
              input.request.entityKind === "partner"
                ? commercialPartnerOrganization
                : input.request.entityKind === "institution"
                  ? commercialInstitutionIdentity
                  : commercialSchoolRepresentation;
            const [record] = await tx
              .select({
                id: table.id,
                revision: table.revision,
                status: table.status,
              })
              .from(table)
              .where(eq(table.id, entityId))
              .for("update")
              .limit(1);
            if (!record || record.status !== "active") {
              throw new CommercialRegistryError("state_conflict");
            }
            if (record.revision !== input.request.expectedRevision) {
              throw new CommercialRegistryError("revision_conflict");
            }
            await tx
              .update(table)
              .set({
                status:
                  input.request.entityKind === "partner"
                    ? "inactive"
                    : "revoked",
                revision,
                lastOperationId: operationId,
                updatedAt: now,
              })
              .where(
                and(
                  eq(table.id, entityId),
                  eq(table.revision, input.request.expectedRevision)
                )
              );
          }
          return { replayed: false, entityId, revision };
        });
      } catch (error) {
        if (isUnique(error)) {
          throw new CommercialRegistryError("state_conflict");
        }
        throw error;
      }
    },
  };
}
