import "server-only";

import postgres from "postgres";

type ReadinessRow = {
  engagementTable: string | null;
  agreementTable: string | null;
  acceptanceTable: string | null;
  evidenceTable: string | null;
  grantTable: string | null;
  requiredColumns: number;
  requiredIndexes: number;
  requiredConstraints: number;
  requiredTriggers: number;
};

let catalogClient: ReturnType<typeof postgres> | null = null;

/**
 * Fail closed unless Migration 0043's complete M4-004 schema exists. Any missing
 * table, column, index, named constraint or guard trigger disables every M4-004
 * route without touching M4-002/M4-003 or customer Chat behavior.
 */
export async function serviceEngagementSchemaAvailable(): Promise<boolean> {
  const postgresUrl = process.env.POSTGRES_URL?.trim();
  if (!postgresUrl) {
    return false;
  }
  catalogClient ??= postgres(postgresUrl, {
    max: 1,
    idle_timeout: 20,
    connection: { TimeZone: "UTC" },
  });
  const rows = await catalogClient<ReadinessRow[]>`
    WITH expected_columns(table_name, column_name) AS (
      VALUES
        ('ServiceEngagement', 'id'), ('ServiceEngagement', 'projectId'),
        ('ServiceEngagement', 'customerOwnerUserId'), ('ServiceEngagement', 'serviceMode'),
        ('ServiceEngagement', 'scopeCodes'), ('ServiceEngagement', 'status'),
        ('ServiceEngagement', 'currentAgreementVersionId'), ('ServiceEngagement', 'revision'),
        ('ServiceEngagement', 'createdProjectRevision'), ('ServiceEngagement', 'lastProjectRevision'),
        ('ServiceEngagement', 'createdOperationRecordId'), ('ServiceEngagement', 'lastOperationRecordId'),
        ('ServiceEngagement', 'activatedProjectRevision'), ('ServiceEngagement', 'activatedAt'),
        ('ServiceEngagement', 'suspendedAt'), ('ServiceEngagement', 'terminatedAt'),
        ('ServiceEngagement', 'terminalReasonCode'), ('ServiceEngagement', 'createdAt'),
        ('ServiceEngagement', 'updatedAt'),
        ('ServiceAgreementVersion', 'id'), ('ServiceAgreementVersion', 'engagementId'),
        ('ServiceAgreementVersion', 'projectId'), ('ServiceAgreementVersion', 'versionNumber'),
        ('ServiceAgreementVersion', 'status'), ('ServiceAgreementVersion', 'termsSchemaVersion'),
        ('ServiceAgreementVersion', 'termsPayload'), ('ServiceAgreementVersion', 'termsSha256'),
        ('ServiceAgreementVersion', 'scopeCodes'), ('ServiceAgreementVersion', 'customerNoticeVersion'),
        ('ServiceAgreementVersion', 'customerNoticeSha256'), ('ServiceAgreementVersion', 'authoredByUserId'),
        ('ServiceAgreementVersion', 'authorityCode'), ('ServiceAgreementVersion', 'createdProjectRevision'),
        ('ServiceAgreementVersion', 'createdOperationRecordId'), ('ServiceAgreementVersion', 'issuedAt'),
        ('ServiceAgreementVersion', 'issuedProjectRevision'), ('ServiceAgreementVersion', 'issuedOperationRecordId'),
        ('ServiceAgreementVersion', 'supersedesAgreementVersionId'),
        ('ServiceAgreementVersion', 'supersededByAgreementVersionId'),
        ('ServiceAgreementVersion', 'supersededAt'),
        ('ServiceAgreementVersion', 'supersededOperationRecordId'),
        ('ServiceAgreementVersion', 'createdAt'),
        ('ServiceAgreementAcceptance', 'id'), ('ServiceAgreementAcceptance', 'engagementId'),
        ('ServiceAgreementAcceptance', 'projectId'), ('ServiceAgreementAcceptance', 'agreementVersionId'),
        ('ServiceAgreementAcceptance', 'termsSha256'), ('ServiceAgreementAcceptance', 'acceptedByUserId'),
        ('ServiceAgreementAcceptance', 'customerNoticeVersion'),
        ('ServiceAgreementAcceptance', 'customerNoticeSha256'),
        ('ServiceAgreementAcceptance', 'acceptedProjectRevision'), ('ServiceAgreementAcceptance', 'acceptedAt'),
        ('ServiceAgreementAcceptance', 'operationRecordId'),
        ('ServiceSignatureEvidence', 'id'), ('ServiceSignatureEvidence', 'engagementId'),
        ('ServiceSignatureEvidence', 'projectId'), ('ServiceSignatureEvidence', 'agreementVersionId'),
        ('ServiceSignatureEvidence', 'termsSha256'), ('ServiceSignatureEvidence', 'signerUserId'),
        ('ServiceSignatureEvidence', 'signerRole'), ('ServiceSignatureEvidence', 'evidenceRef'),
        ('ServiceSignatureEvidence', 'evidenceSha256'), ('ServiceSignatureEvidence', 'signaturePayloadSha256'),
        ('ServiceSignatureEvidence', 'declaredSignedAt'), ('ServiceSignatureEvidence', 'verificationStatus'),
        ('ServiceSignatureEvidence', 'verificationMethod'), ('ServiceSignatureEvidence', 'verificationProviderCode'),
        ('ServiceSignatureEvidence', 'verificationProvenance'), ('ServiceSignatureEvidence', 'submittedByUserId'),
        ('ServiceSignatureEvidence', 'submittedAt'), ('ServiceSignatureEvidence', 'submittedProjectRevision'),
        ('ServiceSignatureEvidence', 'submittedOperationRecordId'), ('ServiceSignatureEvidence', 'verifiedAt'),
        ('ServiceSignatureEvidence', 'verificationProjectRevision'),
        ('ServiceSignatureEvidence', 'verificationOperationRecordId'),
        ('ServiceSignatureEvidence', 'rejectionReasonCode'),
        ('ProjectResourceDisclosureGrant', 'id'), ('ProjectResourceDisclosureGrant', 'projectId'),
        ('ProjectResourceDisclosureGrant', 'resourceOwnerUserId'),
        ('ProjectResourceDisclosureGrant', 'recipientAssignmentId'),
        ('ProjectResourceDisclosureGrant', 'recipientUserId'),
        ('ProjectResourceDisclosureGrant', 'resourceCategory'),
        ('ProjectResourceDisclosureGrant', 'resourceId'),
        ('ProjectResourceDisclosureGrant', 'resourceVersion'),
        ('ProjectResourceDisclosureGrant', 'resourceFingerprint'),
        ('ProjectResourceDisclosureGrant', 'purposeCode'),
        ('ProjectResourceDisclosureGrant', 'noticeVersion'),
        ('ProjectResourceDisclosureGrant', 'noticeSha256'),
        ('ProjectResourceDisclosureGrant', 'status'),
        ('ProjectResourceDisclosureGrant', 'grantedByUserId'),
        ('ProjectResourceDisclosureGrant', 'grantedAt'),
        ('ProjectResourceDisclosureGrant', 'grantedProjectRevision'),
        ('ProjectResourceDisclosureGrant', 'createdOperationRecordId'),
        ('ProjectResourceDisclosureGrant', 'expiresAt'),
        ('ProjectResourceDisclosureGrant', 'revokedByUserId'),
        ('ProjectResourceDisclosureGrant', 'revokedAt'),
        ('ProjectResourceDisclosureGrant', 'revokedProjectRevision'),
        ('ProjectResourceDisclosureGrant', 'revokedOperationRecordId'),
        ('ProjectResourceDisclosureGrant', 'revocationReasonCode')
    )
    SELECT
      to_regclass('public."ServiceEngagement"')::text AS "engagementTable",
      to_regclass('public."ServiceAgreementVersion"')::text AS "agreementTable",
      to_regclass('public."ServiceAgreementAcceptance"')::text AS "acceptanceTable",
      to_regclass('public."ServiceSignatureEvidence"')::text AS "evidenceTable",
      to_regclass('public."ProjectResourceDisclosureGrant"')::text AS "grantTable",
      (SELECT count(*)::int FROM expected_columns expected
       JOIN information_schema.columns actual
         ON actual.table_schema = 'public'
        AND actual.table_name = expected.table_name
        AND actual.column_name = expected.column_name) AS "requiredColumns",
      (SELECT count(*)::int FROM pg_indexes WHERE schemaname = 'public' AND indexname IN (
        'ServiceEngagement_id_project_unique', 'ServiceEngagement_id_project_owner_unique',
        'ServiceEngagement_project_live_unique', 'ServiceEngagement_project_status_idx',
        'ServiceAgreementVersion_number_unique', 'ServiceAgreementVersion_engagement_identity_unique',
        'ServiceAgreementVersion_id_engagement_unique',
        'ServiceAgreementVersion_hash_identity_unique', 'ServiceAgreementVersion_issued_unique',
        'ServiceAgreementVersion_engagement_status_idx',
        'ServiceAgreementAcceptance_version_unique', 'ServiceAgreementAcceptance_operation_unique',
        'ServiceSignatureEvidence_evidence_unique', 'ServiceSignatureEvidence_verified_version_unique',
        'ServiceSignatureEvidence_submitted_operation_unique',
        'ServiceSignatureEvidence_verification_operation_unique',
        'ServiceSignatureEvidence_engagement_status_idx',
        'ProjectResourceDisclosureGrant_id_project_unique',
        'ProjectResourceDisclosureGrant_live_unique',
        'ProjectResourceDisclosureGrant_created_operation_unique',
        'ProjectResourceDisclosureGrant_revoked_operation_unique',
        'ProjectResourceDisclosureGrant_recipient_status_idx',
        'ProjectResourceDisclosureGrant_owner_status_idx'
      )) AS "requiredIndexes",

      (SELECT count(*)::int FROM pg_constraint
       WHERE connamespace = 'public'::regnamespace AND conname IN (
        'ServiceEngagement_mode_check', 'ServiceEngagement_scope_check',
        'ServiceEngagement_status_check', 'ServiceEngagement_revision_check',
        'ServiceEngagement_timestamps_check', 'ServiceEngagement_lifecycle_check',
        'ServiceAgreementVersion_status_check', 'ServiceAgreementVersion_version_check',
        'ServiceAgreementVersion_hash_check', 'ServiceAgreementVersion_terms_check',
        'ServiceAgreementVersion_scope_check', 'ServiceAgreementVersion_notice_check',
        'ServiceAgreementVersion_authority_check', 'ServiceAgreementVersion_lifecycle_check',
        'ServiceAgreementAcceptance_hash_check', 'ServiceAgreementAcceptance_notice_check',
        'ServiceAgreementAcceptance_revision_check',
        'ServiceSignatureEvidence_status_check', 'ServiceSignatureEvidence_signer_role_check',
        'ServiceSignatureEvidence_hash_check', 'ServiceSignatureEvidence_evidence_ref_check',
        'ServiceSignatureEvidence_method_check', 'ServiceSignatureEvidence_lifecycle_check',
        'ServiceSignatureEvidence_revision_check',
        'ProjectResourceDisclosureGrant_category_check', 'ProjectResourceDisclosureGrant_purpose_check',
        'ProjectResourceDisclosureGrant_status_check', 'ProjectResourceDisclosureGrant_hash_check',
        'ProjectResourceDisclosureGrant_notice_check',
        'ProjectResourceDisclosureGrant_fingerprint_check',
        'ProjectResourceDisclosureGrant_version_check',
        'ProjectResourceDisclosureGrant_owner_granted_by_check',
        'ProjectResourceDisclosureGrant_lifecycle_check',
        'ProjectEvent_service_engagement_subject_check',
        'ProjectOperation_type_check', 'ProjectOperation_result_kind_check',
        'ProjectOperation_actor_type_check'
      )) AS "requiredConstraints",
      (SELECT count(*)::int FROM pg_trigger WHERE NOT tgisinternal AND (
        (tgname = 'ServiceEngagement_guard' AND tgrelid = '"ServiceEngagement"'::regclass)
        OR (tgname = 'ServiceAgreementVersion_guard' AND tgrelid = '"ServiceAgreementVersion"'::regclass)
        OR (tgname = 'ServiceAgreementAcceptance_guard' AND tgrelid = '"ServiceAgreementAcceptance"'::regclass)
        OR (tgname = 'ServiceSignatureEvidence_guard' AND tgrelid = '"ServiceSignatureEvidence"'::regclass)
        OR (tgname = 'ProjectResourceDisclosureGrant_guard' AND tgrelid = '"ProjectResourceDisclosureGrant"'::regclass)
        OR (tgname = 'ServiceEngagementOperation_complete' AND tgrelid = '"ProjectOperation"'::regclass)
      )) AS "requiredTriggers"
  `;
  const row = rows[0];
  return Boolean(
    row?.engagementTable &&
      row.agreementTable &&
      row.acceptanceTable &&
      row.evidenceTable &&
      row.grantTable &&
      row.requiredColumns === 99 &&
      row.requiredIndexes === 23 &&
      row.requiredConstraints === 37 &&
      row.requiredTriggers === 6
  );
}

export async function closeServiceEngagementSchemaClient() {
  const client = catalogClient;
  catalogClient = null;
  if (client) {
    await client.end({ timeout: 5 });
  }
}

/** M4 v2 must not run against a partially applied reservation schema. */
export async function exactTargetEngagementSchemaAvailable(): Promise<boolean> {
  const postgresUrl = process.env.POSTGRES_URL?.trim();
  if (!postgresUrl) {
    return false;
  }
  catalogClient ??= postgres(postgresUrl, {
    max: 1,
    idle_timeout: 20,
    connection: { TimeZone: "UTC" },
  });
  const rows = await catalogClient<
    {
      columns: number;
      indexes: number;
      constraints: number;
      triggers: number;
    }[]
  >`
    SELECT
      (SELECT count(*)::int FROM information_schema.columns WHERE table_schema = 'public' AND ((table_name = 'ServiceEngagement' AND column_name IN ('scopeModel', 'initialTargets')) OR (table_name = 'ServiceEngagementTarget' AND column_name IN ('id','projectId','engagementId','targetKind','schoolApplicationId','student500ApplicationId','scopeCode','status','revision','createdOperationRecordId','releasedOperationRecordId','releaseKind','releasedProjectRevision','createdAt','releasedAt')) OR (table_name = 'ProjectServiceIntent' AND column_name IN ('id','projectId','ownerUserId','targetKind','schoolApplicationId','student500ApplicationId','intent','revision','createdProjectRevision','lastProjectRevision','createdOperationRecordId','lastOperationRecordId','createdAt','updatedAt')) OR (table_name = 'ProjectServiceIntentEvent' AND column_name IN ('id','projectId','intentId','revision','intent','actorUserId','operationRecordId','createdAt')))) AS columns,
      (SELECT count(*)::int FROM pg_indexes WHERE schemaname = 'public' AND ((tablename = 'ServiceEngagementTarget' AND indexname IN ('ServiceEngagementTarget_school_live_unique','ServiceEngagementTarget_student_live_unique','ServiceEngagementTarget_school_history_unique','ServiceEngagementTarget_student_history_unique','ServiceEngagementTarget_individual_release_unique')) OR (tablename = 'ProjectServiceIntent' AND indexname IN ('ProjectServiceIntent_school_unique','ProjectServiceIntent_student_unique','ProjectServiceIntent_id_project_unique')) OR (tablename = 'ProjectServiceIntentEvent' AND indexname IN ('ProjectServiceIntentEvent_intent_revision_unique','ProjectServiceIntentEvent_operation_unique')) OR (tablename = 'ServiceEngagement' AND indexname = 'ServiceEngagement_project_live_unique' AND indexdef LIKE '%legacy_project_v1%'))) AS indexes,
      (SELECT count(*)::int FROM pg_constraint WHERE connamespace = 'public'::regnamespace AND ((conrelid = to_regclass('public."ServiceEngagement"') AND conname = 'ServiceEngagement_scope_model_check') OR (conrelid = to_regclass('public."ServiceEngagementTarget"') AND conname IN ('ServiceEngagementTarget_target_check','ServiceEngagementTarget_lifecycle_check','ServiceEngagementTarget_engagement_fk','ServiceEngagementTarget_school_fk','ServiceEngagementTarget_student_fk')) OR (conrelid = to_regclass('public."ProjectServiceIntent"') AND conname IN ('ProjectServiceIntent_target_check','ProjectServiceIntent_intent_check','ProjectServiceIntent_project_owner_fk','ProjectServiceIntent_school_fk','ProjectServiceIntent_student_fk')) OR (conrelid = to_regclass('public."ProjectServiceIntentEvent"') AND conname IN ('ProjectServiceIntentEvent_shape_check','ProjectServiceIntentEvent_intent_project_fk')) OR (conrelid = to_regclass('public."ProjectEvent"') AND conname IN ('ProjectEvent_service_engagement_target_release_subject_check','ProjectEvent_project_service_intent_subject_check')))) AS constraints,
      (SELECT count(*)::int FROM pg_trigger WHERE NOT tgisinternal AND ((tgrelid = to_regclass('public."ServiceEngagement"') AND tgname IN ('ServiceEngagement_scope_immutable','ServiceEngagementTarget_complete','ServiceEngagementTarget_termination_complete')) OR (tgrelid = to_regclass('public."ServiceEngagementTarget"') AND tgname IN ('ServiceEngagementTarget_guard','ServiceEngagementTarget_release_row_complete')) OR (tgrelid = to_regclass('public."ServiceAgreementVersion"') AND tgname = 'ServiceAgreementVersion_exact_scope_guard') OR (tgrelid = to_regclass('public."ProjectServiceIntent"') AND tgname = 'ProjectServiceIntent_guard') OR (tgrelid = to_regclass('public."ProjectServiceIntentEvent"') AND tgname = 'ProjectServiceIntentEvent_guard') OR (tgrelid = to_regclass('public."SchoolAdmissionCase"') AND tgname = 'SchoolAdmissionCase_intent_reconcile') OR (tgrelid = to_regclass('public."ProjectOperation"') AND tgname IN ('ServiceEngagementTarget_release_complete','ProjectServiceIntent_operation_complete')))) AS triggers
  `;
  const row = rows[0];
  return Boolean(
    row &&
      row.columns === 39 &&
      row.indexes === 11 &&
      row.constraints === 15 &&
      row.triggers === 11
  );
}

/** Registry operations are unavailable when its complete audited schema is absent. */
export async function commercialRegistrySchemaAvailable(): Promise<boolean> {
  const postgresUrl = process.env.POSTGRES_URL?.trim();
  if (!postgresUrl) {
    return false;
  }
  catalogClient ??= postgres(postgresUrl, {
    max: 1,
    idle_timeout: 20,
    connection: { TimeZone: "UTC" },
  });
  const rows = await catalogClient<
    { tables: number; checks: number; indexes: number; triggers: number }[]
  >`
    select
      (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname in ('CommercialPartnerOrganization','CommercialInstitutionIdentity','CommercialSchoolRepresentation','CommercialSchoolFormVersion','CommercialRegistryOperation')) as tables,
      (select count(*)::int from pg_constraint where connamespace = 'public'::regnamespace and conname in ('CommercialPartnerOrganization_kind_check','CommercialPartnerOrganization_state_check','CommercialInstitutionIdentity_state_check','CommercialSchoolRepresentation_state_check','CommercialSchoolFormVersion_state_check','CommercialRegistryOperation_state_check')) as checks,
      (select count(*)::int from pg_indexes where schemaname = 'public' and indexname in ('CommercialInstitutionIdentity_source_unique','CommercialRegistryOperation_actor_key_unique','CommercialSchoolFormVersion_representation_version_unique','CommercialSchoolRepresentation_identity_unique')) as indexes,
      (select count(*)::int from pg_trigger where not tgisinternal and tgname in ('CommercialRegistryOperation_immutable','CommercialRegistryOperation_complete','CommercialPartnerOrganization_guard','CommercialInstitutionIdentity_guard','CommercialSchoolRepresentation_guard','CommercialSchoolFormVersion_guard')) as triggers
  `;
  return Boolean(
    rows[0] &&
      rows[0].tables === 5 &&
      rows[0].checks === 6 &&
      rows[0].indexes === 4 &&
      rows[0].triggers === 6
  );
}

export async function schoolCommercialRouteSchemaAvailable(): Promise<boolean> {
  if (
    !(await exactTargetEngagementSchemaAvailable()) ||
    !(await commercialRegistrySchemaAvailable()) ||
    !catalogClient
  ) {
    return false;
  }
  const rows = await catalogClient<
    { tables: number; indexes: number; checks: number; triggers: number }[]
  >`
    select
      (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname in ('SchoolCommercialRoute','SchoolCommercialRouteVersion')) as tables,
      (select count(*)::int from pg_indexes where schemaname = 'public' and indexname in ('SchoolCommercialRoute_target_unique','SchoolCommercialRoute_id_project_unique','SchoolCommercialRouteVersion_version_unique','SchoolCommercialRouteVersion_operation_unique')) as indexes,
      (select count(*)::int from pg_constraint where connamespace = 'public'::regnamespace and conname in ('SchoolCommercialRoute_revision_check','SchoolCommercialRouteVersion_shape_check','SchoolCommercialRoute_school_fk','SchoolCommercialRouteVersion_route_fk','SchoolCommercialRouteVersion_school_fk','ProjectEvent_school_commercial_route_subject_check')) as checks,
      (select count(*)::int from pg_trigger where not tgisinternal and tgname in ('SchoolCommercialRoute_head_guard','SchoolCommercialRouteVersion_guard','SchoolCommercialRoute_operation_complete')) as triggers
  `;
  return Boolean(
    rows[0] &&
      rows[0].tables === 2 &&
      rows[0].indexes === 4 &&
      rows[0].checks === 6 &&
      rows[0].triggers === 3
  );
}

export async function schoolCommercialAssignmentSchemaAvailable(): Promise<boolean> {
  if (!(await schoolCommercialRouteSchemaAvailable()) || !catalogClient) {
    return false;
  }
  const rows = await catalogClient<
    { tables: number; indexes: number; checks: number; triggers: number }[]
  >`
    select
      (select count(*)::int from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname = 'public' and c.relkind = 'r' and c.relname in ('SchoolCommercialAssignment','SchoolCommercialAssignmentEvent')) as tables,
      (select count(*)::int from pg_indexes where schemaname = 'public' and indexname in ('SchoolCommercialAssignment_id_project_unique','SchoolCommercialAssignment_current_unique','SchoolCommercialAssignmentEvent_revision_unique','SchoolCommercialAssignmentEvent_operation_unique')) as indexes,
      (select count(*)::int from pg_constraint where connamespace = 'public'::regnamespace and conname in ('SchoolCommercialAssignment_shape_check','SchoolCommercialAssignmentEvent_shape_check','SchoolCommercialAssignment_school_fk','SchoolCommercialAssignmentEvent_assignment_fk','ProjectEvent_school_commercial_assignment_subject_check')) as checks,
      (select count(*)::int from pg_trigger where not tgisinternal and tgname in ('SchoolCommercialAssignment_guard','SchoolCommercialAssignmentEvent_guard','SchoolCommercialAssignment_operation_complete')) as triggers
  `;
  return Boolean(
    rows[0] &&
      rows[0].tables === 2 &&
      rows[0].indexes === 4 &&
      rows[0].checks === 5 &&
      rows[0].triggers === 3
  );
}

export async function schoolCommercialPreparationSchemaAvailable(): Promise<boolean> {
  if (!(await schoolCommercialAssignmentSchemaAvailable()) || !catalogClient) {
    return false;
  }
  const rows = await catalogClient<
    { tables: number; indexes: number; checks: number; triggers: number }[]
  >`
    select
      (select count(*)::int from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r' and c.relname in ('SchoolCommercialPreparationConsent','SchoolCommercialPreparationConsentEvent','SchoolCommercialPreparationRequest')) as tables,
      (select count(*)::int from pg_indexes where schemaname='public' and indexname in ('SCPConsent_id_project_school_unique','SCPConsent_active_assignment_unique','SCPConsent_operation_unique','SCPConsentEvent_revision_unique','SCPConsentEvent_operation_unique','SCPRequest_operation_unique','SCPRequest_response_operation_unique','SCPRequest_assignment_created_idx')) as indexes,
      (select count(*)::int from pg_constraint where connamespace='public'::regnamespace and conname in ('SCPConsent_shape_check','SCPConsentEvent_shape_check','SCPRequest_shape_check')) as checks,
      (select count(*)::int from pg_trigger where not tgisinternal and tgname in ('SCPConsent_guard','SCPConsentEvent_guard','SCPConsent_operation_complete','SCPRequest_guard')) as triggers
  `;
  return Boolean(
    rows[0] &&
      rows[0].tables === 3 &&
      rows[0].indexes === 8 &&
      rows[0].checks === 3 &&
      rows[0].triggers === 4
  );
}
