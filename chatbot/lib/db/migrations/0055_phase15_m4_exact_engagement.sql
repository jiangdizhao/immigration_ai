CREATE TABLE IF NOT EXISTS "ServiceEngagementTarget" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"projectId" uuid NOT NULL,
	"engagementId" uuid NOT NULL,
	"targetKind" varchar(48) NOT NULL,
	"schoolApplicationId" uuid,
	"student500ApplicationId" uuid,
	"scopeCode" varchar(32) NOT NULL,
	"status" varchar(16) DEFAULT 'reserved' NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"createdOperationRecordId" uuid NOT NULL,
	"releasedOperationRecordId" uuid,
	"releaseKind" varchar(16),
	"releasedProjectRevision" integer,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"releasedAt" timestamp
);
--> statement-breakpoint
DROP INDEX IF EXISTS "ServiceEngagement_project_live_unique";--> statement-breakpoint
ALTER TABLE "ServiceEngagement" ADD COLUMN "scopeModel" varchar(32) DEFAULT 'legacy_project_v1' NOT NULL;--> statement-breakpoint
ALTER TABLE "ServiceEngagement" ADD COLUMN "initialTargets" jsonb;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ServiceEngagementTarget" ADD CONSTRAINT "SGT_created_op_fk" FOREIGN KEY ("createdOperationRecordId") REFERENCES "public"."ProjectOperation"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ServiceEngagementTarget" ADD CONSTRAINT "SGT_released_op_fk" FOREIGN KEY ("releasedOperationRecordId") REFERENCES "public"."ProjectOperation"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ServiceEngagementTarget" ADD CONSTRAINT "ServiceEngagementTarget_engagement_fk" FOREIGN KEY ("engagementId","projectId") REFERENCES "public"."ServiceEngagement"("id","projectId") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ServiceEngagementTarget" ADD CONSTRAINT "ServiceEngagementTarget_school_fk" FOREIGN KEY ("projectId","schoolApplicationId") REFERENCES "public"."SchoolApplication"("projectId","id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ServiceEngagementTarget" ADD CONSTRAINT "ServiceEngagementTarget_student_fk" FOREIGN KEY ("projectId","student500ApplicationId") REFERENCES "public"."Student500Application"("projectId","id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ServiceEngagementTarget_school_live_unique" ON "ServiceEngagementTarget" USING btree ("projectId","schoolApplicationId") WHERE "ServiceEngagementTarget"."status" = 'reserved' and "ServiceEngagementTarget"."schoolApplicationId" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ServiceEngagementTarget_student_live_unique" ON "ServiceEngagementTarget" USING btree ("projectId","student500ApplicationId") WHERE "ServiceEngagementTarget"."status" = 'reserved' and "ServiceEngagementTarget"."student500ApplicationId" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ServiceEngagementTarget_school_history_unique" ON "ServiceEngagementTarget" USING btree ("engagementId","schoolApplicationId") WHERE "ServiceEngagementTarget"."schoolApplicationId" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ServiceEngagementTarget_student_history_unique" ON "ServiceEngagementTarget" USING btree ("engagementId","student500ApplicationId") WHERE "ServiceEngagementTarget"."student500ApplicationId" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ServiceEngagementTarget_individual_release_unique" ON "ServiceEngagementTarget" USING btree ("releasedOperationRecordId") WHERE "releaseKind" = 'individual';--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ServiceEngagement_project_live_unique" ON "ServiceEngagement" USING btree ("projectId") WHERE "ServiceEngagement"."status" <> 'terminated' and "ServiceEngagement"."scopeModel" = 'legacy_project_v1';
--> statement-breakpoint
ALTER TABLE "ServiceEngagement" ADD CONSTRAINT "ServiceEngagement_scope_model_check" CHECK (
  ("scopeModel" = 'legacy_project_v1' AND "initialTargets" IS NULL)
  OR ("scopeModel" = 'exact_targets_v2' AND "serviceMode" = 'managed' AND CASE WHEN jsonb_typeof("initialTargets") = 'array' THEN jsonb_array_length("initialTargets") BETWEEN 1 AND 13 ELSE false END)
);
--> statement-breakpoint
ALTER TABLE "ServiceEngagementTarget" ADD CONSTRAINT "ServiceEngagementTarget_target_check" CHECK (
  ("targetKind" = 'managed_school_application' AND "scopeCode" = 'school_admissions' AND "schoolApplicationId" IS NOT NULL AND "student500ApplicationId" IS NULL)
  OR ("targetKind" = 'student_500_visa_application' AND "scopeCode" = 'student_500_visa' AND "student500ApplicationId" IS NOT NULL AND "schoolApplicationId" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "ServiceEngagementTarget" ADD CONSTRAINT "ServiceEngagementTarget_lifecycle_check" CHECK (
  ("status" = 'reserved' AND "revision" = 1 AND "releasedAt" IS NULL AND "releasedOperationRecordId" IS NULL AND "releasedProjectRevision" IS NULL AND "releaseKind" IS NULL)
  OR ("status" = 'released' AND "revision" = 2 AND "releasedAt" IS NOT NULL AND "releasedAt" >= "createdAt" AND "releasedOperationRecordId" IS NOT NULL AND "releasedProjectRevision" IS NOT NULL AND "releasedProjectRevision" > 0 AND "releaseKind" IS NOT NULL AND "releaseKind" IN ('individual', 'termination'))
);
--> statement-breakpoint
ALTER TABLE "ProjectEvent" ADD CONSTRAINT "ProjectEvent_service_engagement_target_release_subject_check" CHECK (
  "eventType" <> 'service_engagement_target_released' OR ("subjectKind" IS NOT NULL AND "subjectKind" = 'service_engagement')
);
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_engagement_scope_immutable"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF OLD."scopeModel" IS DISTINCT FROM NEW."scopeModel" OR OLD."initialTargets" IS DISTINCT FROM NEW."initialTargets" THEN
    RAISE EXCEPTION 'Engagement target set is immutable' USING ERRCODE = '23514', CONSTRAINT = 'ServiceEngagement_target_set_immutable';
  END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "ServiceEngagement_scope_immutable" BEFORE UPDATE ON "ServiceEngagement" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_engagement_scope_immutable"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_agreement_scope_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE e "ServiceEngagement"%ROWTYPE; terms jsonb;
BEGIN
  SELECT * INTO e FROM "ServiceEngagement" WHERE "id" = NEW."engagementId" AND "projectId" = NEW."projectId";
  IF e."scopeModel" = 'exact_targets_v2' THEN
    BEGIN
      terms := NEW."termsPayload"::jsonb;
    EXCEPTION WHEN invalid_text_representation THEN
      RAISE EXCEPTION 'Agreement terms are invalid JSON' USING ERRCODE = '23514', CONSTRAINT = 'ServiceAgreementVersion_exact_scope_guard';
    END;
    IF NEW."termsSchemaVersion" <> 'phase15.service-agreement-terms.v2'
      OR terms->>'schemaVersion' IS DISTINCT FROM NEW."termsSchemaVersion"
      OR terms->>'projectId' IS DISTINCT FROM NEW."projectId"::text
      OR terms->>'serviceMode' IS DISTINCT FROM e."serviceMode"
      OR terms->'scopeCodes' IS DISTINCT FROM to_jsonb(e."scopeCodes")
      OR terms->'targets' IS DISTINCT FROM e."initialTargets"
      OR encode(sha256(convert_to(NEW."termsPayload", 'UTF8')), 'hex') IS DISTINCT FROM NEW."termsSha256"
    THEN RAISE EXCEPTION 'Agreement terms do not bind exact scope' USING ERRCODE = '23514', CONSTRAINT = 'ServiceAgreementVersion_exact_scope_guard'; END IF;
  ELSIF e."scopeModel" = 'legacy_project_v1' AND NEW."termsSchemaVersion" = 'phase15.service-agreement-terms.v2' THEN
    RAISE EXCEPTION 'Legacy engagement cannot accept exact-target terms' USING ERRCODE = '23514', CONSTRAINT = 'ServiceAgreementVersion_exact_scope_guard';
  END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "ServiceAgreementVersion_exact_scope_guard" BEFORE INSERT ON "ServiceAgreementVersion" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_agreement_scope_guard"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_engagement_target_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE
  e "ServiceEngagement"%ROWTYPE;
  p "StudyJourneyProject"%ROWTYPE;
  op "ProjectOperation"%ROWTYPE;
  target_json jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'Engagement target history cannot be deleted' USING ERRCODE = '23514', CONSTRAINT = 'ServiceEngagementTarget_delete_protected';
  END IF;
  SELECT * INTO e FROM "ServiceEngagement" WHERE "id" = NEW."engagementId" AND "projectId" = NEW."projectId";
  SELECT * INTO p FROM "StudyJourneyProject" WHERE "id" = NEW."projectId";
  target_json := jsonb_build_object('targetKind', NEW."targetKind", 'scopeCode', NEW."scopeCode", 'targetId', coalesce(NEW."schoolApplicationId", NEW."student500ApplicationId")::text);
  IF e."id" IS NULL OR e."scopeModel" <> 'exact_targets_v2' OR NOT (e."initialTargets" @> jsonb_build_array(target_json)) THEN
    RAISE EXCEPTION 'Target is outside original engagement scope' USING ERRCODE = '23514', CONSTRAINT = 'ServiceEngagementTarget_scope_binding';
  END IF;
  IF TG_OP = 'INSERT' THEN
    SELECT * INTO op FROM "ProjectOperation" WHERE "id" = NEW."createdOperationRecordId";
    IF NEW."status" <> 'reserved' OR NEW."revision" <> 1 OR e."createdOperationRecordId" IS DISTINCT FROM op."id"
      OR op."operationType" <> 'service_engagement_create' OR op."resultId" IS DISTINCT FROM e."id"
      OR op."actorUserId" IS DISTINCT FROM p."ownerUserId" OR p."status" <> 'active'
      OR (NEW."schoolApplicationId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "SchoolApplication" s WHERE s."id" = NEW."schoolApplicationId" AND s."projectId" = NEW."projectId" AND s."ownerUserId" = p."ownerUserId" AND s."status" <> 'archived'))
      OR (NEW."student500ApplicationId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Student500Application" s WHERE s."id" = NEW."student500ApplicationId" AND s."projectId" = NEW."projectId" AND s."ownerUserId" = p."ownerUserId" AND s."status" <> 'archived'))
    THEN RAISE EXCEPTION 'Target reservation is invalid' USING ERRCODE = '23514', CONSTRAINT = 'ServiceEngagementTarget_reservation_guard'; END IF;
    RETURN NEW;
  END IF;
  IF OLD."id" IS DISTINCT FROM NEW."id" OR OLD."projectId" IS DISTINCT FROM NEW."projectId"
    OR OLD."engagementId" IS DISTINCT FROM NEW."engagementId" OR OLD."targetKind" IS DISTINCT FROM NEW."targetKind"
    OR OLD."schoolApplicationId" IS DISTINCT FROM NEW."schoolApplicationId" OR OLD."student500ApplicationId" IS DISTINCT FROM NEW."student500ApplicationId"
    OR OLD."scopeCode" IS DISTINCT FROM NEW."scopeCode" OR OLD."createdAt" IS DISTINCT FROM NEW."createdAt"
    OR OLD."createdOperationRecordId" IS DISTINCT FROM NEW."createdOperationRecordId" OR OLD."status" <> 'reserved' OR NEW."status" <> 'released' OR NEW."revision" <> OLD."revision" + 1
  THEN RAISE EXCEPTION 'Target history is immutable' USING ERRCODE = '23514', CONSTRAINT = 'ServiceEngagementTarget_history_immutable'; END IF;
  SELECT * INTO op FROM "ProjectOperation" WHERE "id" = NEW."releasedOperationRecordId";
  IF op."id" IS NULL OR op."operationType" NOT IN ('service_engagement_target_release', 'service_engagement_terminate')
    OR NEW."releaseKind" IS DISTINCT FROM (CASE op."operationType" WHEN 'service_engagement_target_release' THEN 'individual' ELSE 'termination' END)
    OR op."resultKind" <> 'service_engagement' OR op."resultId" IS DISTINCT FROM e."id" OR op."actorUserId" IS DISTINCT FROM p."ownerUserId" OR p."status" <> 'active'
    OR e."status" = 'terminated' OR p."revision" IS DISTINCT FROM NEW."releasedProjectRevision"
  THEN RAISE EXCEPTION 'Target release authority is invalid' USING ERRCODE = '23514', CONSTRAINT = 'ServiceEngagementTarget_release_guard'; END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "ServiceEngagementTarget_guard" BEFORE INSERT OR UPDATE OR DELETE ON "ServiceEngagementTarget" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_engagement_target_guard"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_engagement_target_complete"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE actual_targets jsonb;
BEGIN
  IF NEW."scopeModel" = 'exact_targets_v2' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('targetKind', t."targetKind", 'scopeCode', t."scopeCode", 'targetId', coalesce(t."schoolApplicationId", t."student500ApplicationId")::text)), '[]'::jsonb)
      INTO actual_targets FROM "ServiceEngagementTarget" t WHERE t."engagementId" = NEW."id";
    IF jsonb_array_length(actual_targets) <> jsonb_array_length(NEW."initialTargets") OR NOT (actual_targets @> NEW."initialTargets" AND NEW."initialTargets" @> actual_targets)
      OR (SELECT count(*) FROM "ServiceEngagementTarget" WHERE "engagementId" = NEW."id" AND "targetKind" = 'managed_school_application') > 12
      OR (SELECT count(*) FROM "ServiceEngagementTarget" WHERE "engagementId" = NEW."id" AND "targetKind" = 'student_500_visa_application') > 1
      OR (SELECT array_agg(DISTINCT "scopeCode" ORDER BY "scopeCode") FROM "ServiceEngagementTarget" WHERE "engagementId" = NEW."id") IS DISTINCT FROM NEW."scopeCodes"
    THEN
      RAISE EXCEPTION 'Engagement target set is incomplete' USING ERRCODE = '23514', CONSTRAINT = 'ServiceEngagementTarget_complete';
    END IF;
  END IF;
  RETURN NULL;
END;
$fn$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "ServiceEngagementTarget_complete" AFTER INSERT ON "ServiceEngagement" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "phase15_m4_engagement_target_complete"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_target_release_complete"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE target_row "ServiceEngagementTarget"%ROWTYPE;
BEGIN
  IF NEW."operationType" <> 'service_engagement_target_release' THEN RETURN NULL; END IF;
  SELECT * INTO target_row FROM "ServiceEngagementTarget" WHERE "releasedOperationRecordId" = NEW."id";
  IF target_row."id" IS NULL OR NEW."resultKind" <> 'service_engagement' OR NEW."resultId" IS DISTINCT FROM target_row."engagementId"
    OR (SELECT count(*) FROM "ServiceEngagementTarget" WHERE "releasedOperationRecordId" = NEW."id") <> 1
    OR (SELECT count(*) FROM "ProjectEvent" WHERE "operationRecordId" = NEW."id" AND "projectId" = target_row."projectId" AND "projectRevision" = target_row."releasedProjectRevision" AND "eventType" = 'service_engagement_target_released' AND "subjectKind" = 'service_engagement' AND "subjectId" = target_row."engagementId" AND "actorUserId" = NEW."actorUserId") <> 1
    OR (SELECT count(*) FROM "ProjectEvent" WHERE "operationRecordId" = NEW."id") <> 1
    OR NOT EXISTS (SELECT 1 FROM "ServiceEngagement" e WHERE e."id" = target_row."engagementId" AND e."projectId" = target_row."projectId" AND e."lastOperationRecordId" = NEW."id" AND e."lastProjectRevision" = target_row."releasedProjectRevision")
  THEN RAISE EXCEPTION 'Target release operation lacks evidence' USING ERRCODE = '23514', CONSTRAINT = 'ServiceEngagementTarget_release_complete'; END IF;
  RETURN NULL;
END;
$fn$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "ServiceEngagementTarget_release_complete" AFTER INSERT ON "ProjectOperation" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "phase15_m4_target_release_complete"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_target_release_row_complete"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE op "ProjectOperation"%ROWTYPE; e "ServiceEngagement"%ROWTYPE;
BEGIN
  IF NEW."status" <> 'released' THEN RETURN NULL; END IF;
  SELECT * INTO op FROM "ProjectOperation" WHERE "id" = NEW."releasedOperationRecordId";
  SELECT * INTO e FROM "ServiceEngagement" WHERE "id" = NEW."engagementId" AND "projectId" = NEW."projectId";
  IF op."id" IS NULL OR op."actorUserId" IS DISTINCT FROM e."customerOwnerUserId" OR op."resultKind" <> 'service_engagement' OR op."resultId" IS DISTINCT FROM e."id"
    OR e."lastOperationRecordId" IS DISTINCT FROM op."id" OR e."lastProjectRevision" IS DISTINCT FROM NEW."releasedProjectRevision"
    OR (NEW."releaseKind" = 'individual' AND (op."operationType" <> 'service_engagement_target_release' OR (SELECT count(*) FROM "ServiceEngagementTarget" WHERE "releasedOperationRecordId" = op."id") <> 1))
    OR (NEW."releaseKind" = 'termination' AND (op."operationType" <> 'service_engagement_terminate' OR e."status" <> 'terminated'))
    OR (SELECT count(*) FROM "ProjectEvent" WHERE "operationRecordId" = op."id" AND "projectId" = NEW."projectId" AND "projectRevision" = NEW."releasedProjectRevision" AND "eventType" = CASE NEW."releaseKind" WHEN 'individual' THEN 'service_engagement_target_released' ELSE 'service_engagement_terminated' END AND "subjectKind" = 'service_engagement' AND "subjectId" = e."id" AND "actorUserId" = op."actorUserId") <> 1
    OR (SELECT count(*) FROM "ProjectEvent" WHERE "operationRecordId" = op."id") <> 1
  THEN RAISE EXCEPTION 'Target release lacks exact audit binding' USING ERRCODE = '23514', CONSTRAINT = 'ServiceEngagementTarget_release_row_complete'; END IF;
  RETURN NULL;
END;
$fn$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "ServiceEngagementTarget_release_row_complete" AFTER UPDATE ON "ServiceEngagementTarget" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "phase15_m4_target_release_row_complete"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_termination_releases_targets"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW."scopeModel" = 'exact_targets_v2' AND NEW."status" <> 'terminated' AND EXISTS (
    SELECT 1 FROM "ProjectOperation" op WHERE op."id" = NEW."lastOperationRecordId" AND op."operationType" = 'service_engagement_terminate'
  ) THEN
    RAISE EXCEPTION 'Termination operation did not terminate engagement' USING ERRCODE = '23514', CONSTRAINT = 'ServiceEngagementTarget_termination_complete';
  END IF;
  IF NEW."scopeModel" = 'exact_targets_v2' AND NEW."status" = 'terminated' AND EXISTS (
    SELECT 1 FROM "ServiceEngagementTarget" t WHERE t."engagementId" = NEW."id" AND t."status" = 'reserved'
  ) THEN
    RAISE EXCEPTION 'Terminated engagement retains reservations' USING ERRCODE = '23514', CONSTRAINT = 'ServiceEngagementTarget_termination_complete';
  END IF;
  RETURN NULL;
END;
$fn$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "ServiceEngagementTarget_termination_complete" AFTER UPDATE ON "ServiceEngagement" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "phase15_m4_termination_releases_targets"();
--> statement-breakpoint
ALTER TABLE "ProjectOperation" DROP CONSTRAINT "ProjectOperation_type_check";
--> statement-breakpoint
ALTER TABLE "ProjectOperation" ADD CONSTRAINT "ProjectOperation_type_check" CHECK ("operationType" IN ('project_create','project_close','membership_invite','membership_accept','membership_revoke','project_chat_create','project_document_upload_intent','project_document_import_intent','project_document_storage_finalize','project_document_storage_fail','project_document_scan_finalize','project_document_grant_create','project_document_grant_revoke','project_document_withdraw','project_requirement_state_change','project_evidence_extract','project_fact_mutation','project_staff_assignment_propose','project_staff_assignment_owner_approve','project_staff_assignment_owner_decline','project_staff_assignment_lawyer_accept','project_staff_assignment_lawyer_decline','project_staff_assignment_owner_revoke','project_staff_assignment_lawyer_resign','project_staff_assignment_admin_withdraw','project_staff_assignment_admin_revoke','project_thread_participation_consent_create','project_thread_participation_consent_withdraw','project_human_message_send','service_engagement_create','service_engagement_agreement_draft','service_engagement_agreement_issue','service_engagement_agreement_accept','service_engagement_signature_submit','service_engagement_signature_verify','service_engagement_activate','service_engagement_suspend','service_engagement_resume','service_engagement_terminate','project_resource_disclosure_grant_create','project_resource_disclosure_grant_revoke','service_payment_condition_record','service_payment_evidence_submit','service_payment_evidence_verify','service_payment_resolution_record','project_rename','service_engagement_target_release','project_service_intent_set','school_commercial_route_set','school_commercial_assignment_propose','school_commercial_assignment_accept','school_commercial_assignment_revoke'));
--> statement-breakpoint
ALTER TABLE "ProjectOperation" DROP CONSTRAINT "ProjectOperation_actor_type_check";
--> statement-breakpoint
ALTER TABLE "ProjectOperation" ADD CONSTRAINT "ProjectOperation_actor_type_check" CHECK (("operationType" IN ('project_create','project_close','membership_invite','membership_accept','membership_revoke','project_chat_create','project_document_upload_intent','project_document_import_intent','project_document_grant_create','project_document_grant_revoke','project_document_withdraw','project_requirement_state_change','project_evidence_extract','project_fact_mutation','project_staff_assignment_propose','project_staff_assignment_owner_approve','project_staff_assignment_owner_decline','project_staff_assignment_lawyer_accept','project_staff_assignment_lawyer_decline','project_staff_assignment_owner_revoke','project_staff_assignment_lawyer_resign','project_staff_assignment_admin_withdraw','project_staff_assignment_admin_revoke','project_thread_participation_consent_create','project_thread_participation_consent_withdraw','project_human_message_send','service_engagement_create','service_engagement_agreement_draft','service_engagement_agreement_issue','service_engagement_agreement_accept','service_engagement_signature_submit','service_engagement_signature_verify','service_engagement_activate','service_engagement_suspend','service_engagement_resume','service_engagement_terminate','project_resource_disclosure_grant_create','project_resource_disclosure_grant_revoke','service_payment_condition_record','service_payment_evidence_submit','service_payment_evidence_verify','service_payment_resolution_record','project_rename','service_engagement_target_release','project_service_intent_set','school_commercial_route_set','school_commercial_assignment_propose','school_commercial_assignment_accept','school_commercial_assignment_revoke') AND "actorKind" = 'user') OR ("operationType" IN ('project_document_storage_finalize','project_document_storage_fail') AND "actorKind" = 'service' AND "servicePrincipalCode" = 'project_document_storage_worker' AND "operationId" ~ '^[0-9a-f]{64}$') OR ("operationType" = 'project_document_scan_finalize' AND "actorKind" = 'service' AND "servicePrincipalCode" = 'project_document_scan_worker' AND "operationId" ~ '^[0-9a-f]{64}$'));
--> statement-breakpoint
ALTER TABLE "ProjectEvent" DROP CONSTRAINT "ProjectEvent_type_check";
--> statement-breakpoint
ALTER TABLE "ProjectEvent" ADD CONSTRAINT "ProjectEvent_type_check" CHECK ("eventType" IN ('project_created','membership_state_changed','project_chat_created','project_closed','project_document_intent_created','project_document_storage_changed','project_document_security_changed','project_document_grant_changed','project_document_withdrawn','project_requirement_state_changed','project_evidence_extraction_completed','project_fact_changed','project_staff_assignment_proposed','project_staff_assignment_owner_approved','project_staff_assignment_owner_declined','project_staff_assignment_lawyer_accepted','project_staff_assignment_lawyer_declined','project_staff_assignment_owner_revoked','project_staff_assignment_lawyer_resigned','project_staff_assignment_admin_withdrawn','project_staff_assignment_admin_revoked','project_thread_participation_consent_created','project_thread_participation_consent_withdrawn','service_engagement_created','service_engagement_agreement_version_drafted','service_engagement_agreement_version_issued','service_engagement_agreement_accepted','service_engagement_signature_evidence_recorded','service_engagement_signature_evidence_verified','service_engagement_signature_evidence_rejected','service_engagement_activated','service_engagement_suspended','service_engagement_resumed','service_engagement_terminated','project_resource_disclosure_granted','project_resource_disclosure_revoked','service_payment_condition_recorded','service_payment_evidence_recorded','service_payment_evidence_verified','service_payment_evidence_rejected','service_payment_resolution_recorded','project_renamed','service_engagement_target_released','project_service_intent_changed','school_commercial_route_changed','school_commercial_assignment_changed'));

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ProjectServiceIntent" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"projectId" uuid NOT NULL,
	"ownerUserId" uuid NOT NULL,
	"targetKind" varchar(48) NOT NULL,
	"schoolApplicationId" uuid,
	"student500ApplicationId" uuid,
	"intent" varchar(32) NOT NULL,
	"revision" integer DEFAULT 1 NOT NULL,
	"createdProjectRevision" integer NOT NULL,
	"lastProjectRevision" integer NOT NULL,
	"createdOperationRecordId" uuid NOT NULL,
	"lastOperationRecordId" uuid NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ProjectServiceIntent" ADD CONSTRAINT "SET_created_op_fk" FOREIGN KEY ("createdOperationRecordId") REFERENCES "public"."ProjectOperation"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ProjectServiceIntent" ADD CONSTRAINT "SET_last_op_fk" FOREIGN KEY ("lastOperationRecordId") REFERENCES "public"."ProjectOperation"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ProjectServiceIntent" ADD CONSTRAINT "ProjectServiceIntent_project_owner_fk" FOREIGN KEY ("projectId","ownerUserId") REFERENCES "public"."StudyJourneyProject"("id","ownerUserId") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ProjectServiceIntent" ADD CONSTRAINT "ProjectServiceIntent_school_fk" FOREIGN KEY ("projectId","schoolApplicationId") REFERENCES "public"."SchoolApplication"("projectId","id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ProjectServiceIntent" ADD CONSTRAINT "ProjectServiceIntent_student_fk" FOREIGN KEY ("projectId","student500ApplicationId") REFERENCES "public"."Student500Application"("projectId","id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ProjectServiceIntent_school_unique" ON "ProjectServiceIntent" USING btree ("projectId","schoolApplicationId") WHERE "ProjectServiceIntent"."schoolApplicationId" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ProjectServiceIntent_student_unique" ON "ProjectServiceIntent" USING btree ("projectId","student500ApplicationId") WHERE "ProjectServiceIntent"."student500ApplicationId" is not null;
--> statement-breakpoint
ALTER TABLE "ProjectOperation" DROP CONSTRAINT "ProjectOperation_result_kind_check";
--> statement-breakpoint
ALTER TABLE "ProjectOperation" ADD CONSTRAINT "ProjectOperation_result_kind_check" CHECK ("resultKind" IN ('project','membership','chat','document_asset','document_version','document_scan_run','document_grant','project_requirement_state','document_extraction_run','project_fact_assertion','project_staff_assignment','project_thread_participation_consent','project_human_message','service_engagement','service_agreement_version','service_agreement_acceptance','service_signature_evidence','project_resource_disclosure_grant','service_payment_condition','service_payment_evidence','service_payment_resolution','project_service_intent','school_commercial_route','school_commercial_assignment'));

--> statement-breakpoint
ALTER TABLE "ProjectEvent" DROP CONSTRAINT "ProjectEvent_subject_check";
--> statement-breakpoint
ALTER TABLE "ProjectEvent" ADD CONSTRAINT "ProjectEvent_subject_check" CHECK (("subjectKind" IS NULL AND "subjectId" IS NULL) OR ("subjectKind" IN ('project','membership','chat','document_asset','document_version','document_scan_run','document_grant','requirement_state','document_extraction_run','project_fact_assertion','project_staff_assignment','project_thread_participation_consent','service_engagement','service_agreement_version','service_agreement_acceptance','service_signature_evidence','project_resource_disclosure_grant','service_payment_condition','service_payment_evidence','service_payment_resolution','project_service_intent','school_commercial_route','school_commercial_assignment') AND "subjectId" IS NOT NULL));
--> statement-breakpoint
ALTER TABLE "ProjectServiceIntent" ADD CONSTRAINT "ProjectServiceIntent_target_check" CHECK (
  ("targetKind" = 'managed_school_application' AND "schoolApplicationId" IS NOT NULL AND "student500ApplicationId" IS NULL)
  OR ("targetKind" = 'student_500_visa_application' AND "student500ApplicationId" IS NOT NULL AND "schoolApplicationId" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "ProjectServiceIntent" ADD CONSTRAINT "ProjectServiceIntent_intent_check" CHECK (
  "intent" IN ('self_service', 'managed_requested') AND "revision" > 0 AND "createdProjectRevision" > 0
  AND "lastProjectRevision" >= "createdProjectRevision" AND "updatedAt" >= "createdAt"
);
--> statement-breakpoint
ALTER TABLE "ProjectEvent" ADD CONSTRAINT "ProjectEvent_project_service_intent_subject_check" CHECK (
  "eventType" <> 'project_service_intent_changed' OR ("subjectKind" IS NOT NULL AND "subjectKind" = 'project_service_intent')
);
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_intent_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE p "StudyJourneyProject"%ROWTYPE; op "ProjectOperation"%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Service intent history cannot be deleted' USING ERRCODE = '23514', CONSTRAINT = 'ProjectServiceIntent_delete_protected'; END IF;
  SELECT * INTO p FROM "StudyJourneyProject" WHERE "id" = NEW."projectId";
  SELECT * INTO op FROM "ProjectOperation" WHERE "id" = NEW."lastOperationRecordId";
  IF p."id" IS NULL OR p."status" <> 'active' OR p."ownerUserId" IS DISTINCT FROM NEW."ownerUserId"
    OR op."id" IS NULL OR op."operationType" <> 'project_service_intent_set' OR op."resultKind" <> 'project_service_intent'
    OR op."resultId" IS DISTINCT FROM NEW."id" OR op."actorUserId" IS DISTINCT FROM NEW."ownerUserId"
    OR p."revision" <> NEW."lastProjectRevision"
    OR (NEW."schoolApplicationId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "SchoolApplication" s WHERE s."projectId" = NEW."projectId" AND s."id" = NEW."schoolApplicationId" AND s."ownerUserId" = NEW."ownerUserId" AND s."status" <> 'archived'))
    OR (NEW."student500ApplicationId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "Student500Application" s WHERE s."projectId" = NEW."projectId" AND s."id" = NEW."student500ApplicationId" AND s."ownerUserId" = NEW."ownerUserId" AND s."status" <> 'archived'))
    OR (NEW."schoolApplicationId" IS NOT NULL AND EXISTS (SELECT 1 FROM "SchoolAdmissionCase" c WHERE c."projectId" = NEW."projectId" AND c."applicationId" = NEW."schoolApplicationId"))
  THEN RAISE EXCEPTION 'Service intent target or actor is invalid' USING ERRCODE = '23514', CONSTRAINT = 'ProjectServiceIntent_authority_guard'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."revision" <> 1 OR NEW."createdProjectRevision" <> NEW."lastProjectRevision" OR NEW."createdOperationRecordId" IS DISTINCT FROM NEW."lastOperationRecordId" THEN
      RAISE EXCEPTION 'Service intent creation is invalid' USING ERRCODE = '23514', CONSTRAINT = 'ProjectServiceIntent_revision_guard';
    END IF;
    RETURN NEW;
  END IF;
  IF OLD."id" IS DISTINCT FROM NEW."id" OR OLD."projectId" IS DISTINCT FROM NEW."projectId" OR OLD."ownerUserId" IS DISTINCT FROM NEW."ownerUserId"
    OR OLD."targetKind" IS DISTINCT FROM NEW."targetKind" OR OLD."schoolApplicationId" IS DISTINCT FROM NEW."schoolApplicationId"
    OR OLD."student500ApplicationId" IS DISTINCT FROM NEW."student500ApplicationId" OR OLD."createdAt" IS DISTINCT FROM NEW."createdAt"
    OR OLD."createdProjectRevision" IS DISTINCT FROM NEW."createdProjectRevision" OR OLD."createdOperationRecordId" IS DISTINCT FROM NEW."createdOperationRecordId"
    OR NEW."revision" <> OLD."revision" + 1 OR NEW."lastProjectRevision" <= OLD."lastProjectRevision" OR NEW."lastOperationRecordId" IS NOT DISTINCT FROM OLD."lastOperationRecordId"
  THEN RAISE EXCEPTION 'Service intent update is invalid' USING ERRCODE = '23514', CONSTRAINT = 'ProjectServiceIntent_revision_guard'; END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "ProjectServiceIntent_guard" BEFORE INSERT OR UPDATE OR DELETE ON "ProjectServiceIntent" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_intent_guard"();
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ProjectServiceIntent_id_project_unique" ON "ProjectServiceIntent" USING btree ("id","projectId");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "ProjectServiceIntentEvent" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"projectId" uuid NOT NULL,
	"intentId" uuid NOT NULL,
	"revision" integer NOT NULL,
	"intent" varchar NOT NULL,
	"actorUserId" uuid NOT NULL,
	"operationRecordId" uuid NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ProjectServiceIntentEvent" ADD CONSTRAINT "ProjectServiceIntentEvent_actorUserId_User_id_fk" FOREIGN KEY ("actorUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ProjectServiceIntentEvent" ADD CONSTRAINT "SET_event_op_fk" FOREIGN KEY ("operationRecordId") REFERENCES "public"."ProjectOperation"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ProjectServiceIntentEvent" ADD CONSTRAINT "ProjectServiceIntentEvent_intent_project_fk" FOREIGN KEY ("intentId","projectId") REFERENCES "public"."ProjectServiceIntent"("id","projectId") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ProjectServiceIntentEvent_intent_revision_unique" ON "ProjectServiceIntentEvent" USING btree ("intentId","revision");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "ProjectServiceIntentEvent_operation_unique" ON "ProjectServiceIntentEvent" USING btree ("operationRecordId");--> statement-breakpoint
ALTER TABLE "ProjectServiceIntentEvent" ADD CONSTRAINT "ProjectServiceIntentEvent_shape_check" CHECK ("revision" > 0 AND "intent" in ('self_service', 'managed_requested'));
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_intent_operation_complete"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE intent_row "ProjectServiceIntent"%ROWTYPE;
BEGIN
  IF NEW."operationType" <> 'project_service_intent_set' THEN RETURN NULL; END IF;
  SELECT * INTO intent_row FROM "ProjectServiceIntent" WHERE "id" = NEW."resultId" AND "lastOperationRecordId" = NEW."id";
  IF intent_row."id" IS NULL OR NEW."resultKind" <> 'project_service_intent'
    OR NOT EXISTS (SELECT 1 FROM "ProjectServiceIntentEvent" WHERE "intentId" = intent_row."id" AND "projectId" = intent_row."projectId" AND "revision" = intent_row."revision" AND "intent" = intent_row."intent" AND "actorUserId" = NEW."actorUserId" AND "operationRecordId" = NEW."id")
    OR (SELECT count(*) FROM "ProjectEvent" WHERE "operationRecordId" = NEW."id") <> 1
    OR NOT EXISTS (SELECT 1 FROM "ProjectEvent" WHERE "operationRecordId" = NEW."id" AND "projectId" = intent_row."projectId" AND "projectRevision" = intent_row."lastProjectRevision" AND "eventType" = 'project_service_intent_changed' AND "subjectKind" = 'project_service_intent' AND "subjectId" = intent_row."id" AND "actorUserId" = NEW."actorUserId")
  THEN RAISE EXCEPTION 'Service intent operation lacks evidence' USING ERRCODE = '23514', CONSTRAINT = 'ProjectServiceIntent_operation_complete'; END IF;
  RETURN NULL;
END;
$fn$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "ProjectServiceIntent_operation_complete" AFTER INSERT ON "ProjectOperation" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "phase15_m4_intent_operation_complete"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_admission_intent_reconcile"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE saved_intent text;
BEGIN
  IF NEW."applicationId" IS NULL THEN RETURN NEW; END IF;
  SELECT "intent" INTO saved_intent FROM "ProjectServiceIntent" WHERE "projectId" = NEW."projectId" AND "schoolApplicationId" = NEW."applicationId" FOR UPDATE;
  IF saved_intent IS NOT NULL AND NEW."serviceMode" IS DISTINCT FROM (CASE saved_intent WHEN 'managed_requested' THEN 'managed_service' ELSE 'self_service' END) THEN
    RAISE EXCEPTION 'Admissions mode must match recorded pre-case intent' USING ERRCODE = '23514', CONSTRAINT = 'SchoolAdmissionCase_intent_reconcile';
  END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "SchoolAdmissionCase_intent_reconcile" BEFORE INSERT ON "SchoolAdmissionCase" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_admission_intent_reconcile"();

--> statement-breakpoint
CREATE FUNCTION "phase15_m4_intent_event_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP <> 'INSERT' THEN
    RAISE EXCEPTION 'Service intent events are append-only' USING ERRCODE = '23514', CONSTRAINT = 'ProjectServiceIntentEvent_append_only';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM "ProjectServiceIntent" i JOIN "ProjectOperation" o ON o."id" = NEW."operationRecordId" WHERE i."id" = NEW."intentId" AND i."projectId" = NEW."projectId" AND i."revision" = NEW."revision" AND i."intent" = NEW."intent" AND i."lastOperationRecordId" = o."id" AND i."ownerUserId" = NEW."actorUserId" AND o."actorUserId" = NEW."actorUserId" AND o."operationType" = 'project_service_intent_set' AND o."resultId" = i."id") THEN
    RAISE EXCEPTION 'Service intent event lacks matching operation' USING ERRCODE = '23514', CONSTRAINT = 'ProjectServiceIntentEvent_operation_guard';
  END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "ProjectServiceIntentEvent_guard" BEFORE INSERT OR UPDATE OR DELETE ON "ProjectServiceIntentEvent" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_intent_event_guard"();

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "CommercialInstitutionIdentity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"sourceInstitutionId" varchar(128) NOT NULL,
	"displayName" varchar(200) NOT NULL,
	"status" varchar(16) NOT NULL,
	"revision" integer NOT NULL,
	"evidenceReference" varchar(256) NOT NULL,
	"authorityCode" varchar(128) NOT NULL,
	"createdByUserId" uuid NOT NULL,
	"lastOperationId" uuid NOT NULL,
	"createdAt" timestamp NOT NULL,
	"updatedAt" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "CommercialPartnerOrganization" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"kind" varchar(32) NOT NULL,
	"displayName" varchar(200) NOT NULL,
	"legalName" varchar(200),
	"status" varchar(16) NOT NULL,
	"revision" integer NOT NULL,
	"createdByUserId" uuid NOT NULL,
	"lastOperationId" uuid NOT NULL,
	"createdAt" timestamp NOT NULL,
	"updatedAt" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "CommercialRegistryOperation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actorUserId" uuid NOT NULL,
	"operationKey" varchar(128) NOT NULL,
	"requestSha256" varchar(64) NOT NULL,
	"entityKind" varchar(24) NOT NULL,
	"entityId" uuid NOT NULL,
	"entityRevision" integer NOT NULL,
	"authorityCode" varchar(128) NOT NULL,
	"snapshot" jsonb NOT NULL,
	"createdAt" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "CommercialSchoolFormVersion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institutionId" uuid NOT NULL,
	"representationId" uuid NOT NULL,
	"version" integer NOT NULL,
	"channel" varchar(24) NOT NULL,
	"applicability" varchar(16) NOT NULL,
	"availability" varchar(16) NOT NULL,
	"accessClass" varchar(24) NOT NULL,
	"sourceReference" varchar(256) NOT NULL,
	"authorityCode" varchar(128),
	"contentSha256" varchar(64),
	"byteLength" integer,
	"validFrom" timestamp,
	"validUntil" timestamp,
	"createdByUserId" uuid NOT NULL,
	"operationId" uuid NOT NULL,
	"createdAt" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "CommercialSchoolRepresentation" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"institutionId" uuid NOT NULL,
	"organizationId" uuid NOT NULL,
	"channel" varchar(24) NOT NULL,
	"status" varchar(16) NOT NULL,
	"verification" varchar(32) NOT NULL,
	"validFrom" timestamp,
	"validUntil" timestamp,
	"evidenceReference" varchar(256) NOT NULL,
	"authorityCode" varchar(128),
	"revision" integer NOT NULL,
	"createdByUserId" uuid NOT NULL,
	"lastOperationId" uuid NOT NULL,
	"createdAt" timestamp NOT NULL,
	"updatedAt" timestamp NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "CommercialInstitutionIdentity" ADD CONSTRAINT "CommercialInstitutionIdentity_createdByUserId_User_id_fk" FOREIGN KEY ("createdByUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "CommercialPartnerOrganization" ADD CONSTRAINT "CommercialPartnerOrganization_createdByUserId_User_id_fk" FOREIGN KEY ("createdByUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "CommercialRegistryOperation" ADD CONSTRAINT "CommercialRegistryOperation_actorUserId_User_id_fk" FOREIGN KEY ("actorUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "CommercialSchoolFormVersion" ADD CONSTRAINT "CSF_inst_fk" FOREIGN KEY ("institutionId") REFERENCES "public"."CommercialInstitutionIdentity"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "CommercialSchoolFormVersion" ADD CONSTRAINT "CSF_rep_fk" FOREIGN KEY ("representationId") REFERENCES "public"."CommercialSchoolRepresentation"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "CommercialSchoolFormVersion" ADD CONSTRAINT "CommercialSchoolFormVersion_createdByUserId_User_id_fk" FOREIGN KEY ("createdByUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "CommercialSchoolRepresentation" ADD CONSTRAINT "CSR_inst_fk" FOREIGN KEY ("institutionId") REFERENCES "public"."CommercialInstitutionIdentity"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "CommercialSchoolRepresentation" ADD CONSTRAINT "CSR_org_fk" FOREIGN KEY ("organizationId") REFERENCES "public"."CommercialPartnerOrganization"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "CommercialSchoolRepresentation" ADD CONSTRAINT "CommercialSchoolRepresentation_createdByUserId_User_id_fk" FOREIGN KEY ("createdByUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "CommercialInstitutionIdentity_source_unique" ON "CommercialInstitutionIdentity" USING btree ("sourceInstitutionId") WHERE "status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "CommercialRegistryOperation_actor_key_unique" ON "CommercialRegistryOperation" USING btree ("actorUserId","operationKey");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "CommercialSchoolFormVersion_representation_version_unique" ON "CommercialSchoolFormVersion" USING btree ("representationId","version");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "CommercialSchoolRepresentation_identity_unique" ON "CommercialSchoolRepresentation" USING btree ("institutionId","organizationId","channel") WHERE "status" = 'active';--> statement-breakpoint
ALTER TABLE "CommercialPartnerOrganization" ADD CONSTRAINT "CommercialPartnerOrganization_kind_check" CHECK ("kind" IN ('own_organization','australian_first_tier','domestic_intake'));
--> statement-breakpoint
ALTER TABLE "CommercialPartnerOrganization" ADD CONSTRAINT "CommercialPartnerOrganization_state_check" CHECK ("status" IN ('active','inactive') AND "revision" > 0 AND length(trim("displayName")) BETWEEN 1 AND 200 AND "updatedAt" >= "createdAt");
--> statement-breakpoint
ALTER TABLE "CommercialInstitutionIdentity" ADD CONSTRAINT "CommercialInstitutionIdentity_state_check" CHECK ("status" IN ('active','revoked') AND "revision" > 0 AND length(trim("sourceInstitutionId")) BETWEEN 1 AND 128 AND length(trim("evidenceReference")) BETWEEN 1 AND 256 AND length(trim("authorityCode")) BETWEEN 1 AND 128 AND "updatedAt" >= "createdAt");
--> statement-breakpoint
ALTER TABLE "CommercialSchoolRepresentation" ADD CONSTRAINT "CommercialSchoolRepresentation_state_check" CHECK ("channel" IN ('managed_direct','managed_first_tier') AND "status" IN ('active','revoked') AND "verification" IN ('operator_recorded','authority_verified') AND "revision" > 0 AND ("validFrom" IS NULL OR "validUntil" IS NULL OR "validFrom" < "validUntil") AND ("verification" <> 'authority_verified' OR ("authorityCode" IS NOT NULL AND length(trim("authorityCode")) > 0)) AND "updatedAt" >= "createdAt");
--> statement-breakpoint
ALTER TABLE "CommercialSchoolFormVersion" ADD CONSTRAINT "CommercialSchoolFormVersion_state_check" CHECK ("version" > 0 AND "channel" IN ('managed_direct','managed_first_tier') AND "applicability" IN ('required','not_required','unknown') AND "availability" IN ('available','unavailable') AND "accessClass" IN ('public','channel_restricted') AND ("validFrom" IS NULL OR "validUntil" IS NULL OR "validFrom" < "validUntil") AND (("contentSha256" IS NULL AND "byteLength" IS NULL) OR ("contentSha256" IS NOT NULL AND "contentSha256" ~ '^[0-9a-f]{64}$' AND "byteLength" IS NOT NULL AND "byteLength" > 0)) AND ("applicability" <> 'required' OR "availability" <> 'available' OR "contentSha256" IS NOT NULL) AND ("applicability" <> 'not_required' OR ("authorityCode" IS NOT NULL AND length(trim("authorityCode")) > 0)));
--> statement-breakpoint
ALTER TABLE "CommercialRegistryOperation" ADD CONSTRAINT "CommercialRegistryOperation_state_check" CHECK ("entityKind" IN ('partner','institution','representation','form') AND "entityRevision" > 0 AND "requestSha256" ~ '^[0-9a-f]{64}$' AND length(trim("operationKey")) BETWEEN 1 AND 128 AND length(trim("authorityCode")) BETWEEN 1 AND 128);
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_registry_operation_immutable"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  RAISE EXCEPTION 'Commercial registry operation is immutable' USING ERRCODE = '23514', CONSTRAINT = 'CommercialRegistryOperation_immutable';
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "CommercialRegistryOperation_immutable" BEFORE UPDATE OR DELETE ON "CommercialRegistryOperation" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_registry_operation_immutable"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_registry_entry_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE op "CommercialRegistryOperation"%ROWTYPE; expected_kind text; entry_revision integer; operation_id uuid;
BEGIN
  IF TG_OP = 'DELETE' OR (TG_TABLE_NAME = 'CommercialSchoolFormVersion' AND TG_OP = 'UPDATE') THEN
    RAISE EXCEPTION 'Commercial registry history cannot be rewritten' USING ERRCODE = '23514', CONSTRAINT = 'CommercialRegistryEntry_immutable';
  END IF;
  expected_kind := CASE TG_TABLE_NAME WHEN 'CommercialPartnerOrganization' THEN 'partner' WHEN 'CommercialInstitutionIdentity' THEN 'institution' WHEN 'CommercialSchoolRepresentation' THEN 'representation' ELSE 'form' END;
  IF expected_kind = 'form' THEN
    operation_id := NEW."operationId";
    entry_revision := 1;
  ELSE
    operation_id := NEW."lastOperationId";
    entry_revision := NEW."revision";
  END IF;
  SELECT * INTO op FROM "CommercialRegistryOperation" WHERE "id" = operation_id;
  IF op."id" IS NULL OR op."entityKind" IS DISTINCT FROM expected_kind OR op."entityId" IS DISTINCT FROM NEW."id" OR op."entityRevision" IS DISTINCT FROM entry_revision
    OR NOT EXISTS (SELECT 1 FROM "User" u WHERE u."id" = op."actorUserId" AND u."role" = 'admin')
  THEN RAISE EXCEPTION 'Commercial registry entry lacks matching operation' USING ERRCODE = '23514', CONSTRAINT = 'CommercialRegistryEntry_operation_guard'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF entry_revision <> 1 OR op."actorUserId" IS DISTINCT FROM NEW."createdByUserId" THEN
      RAISE EXCEPTION 'Invalid registry creation' USING ERRCODE = '23514', CONSTRAINT = 'CommercialRegistryEntry_revision_guard';
    END IF;
    IF expected_kind = 'form' THEN
      IF NOT EXISTS (SELECT 1 FROM "CommercialSchoolRepresentation" r WHERE r."id" = NEW."representationId" AND r."institutionId" = NEW."institutionId" AND r."channel" = NEW."channel") THEN
        RAISE EXCEPTION 'Form channel does not match representation' USING ERRCODE = '23514', CONSTRAINT = 'CommercialSchoolFormVersion_identity_guard';
      END IF;
    END IF;
    IF expected_kind = 'representation' THEN
      IF NOT EXISTS (SELECT 1 FROM "CommercialInstitutionIdentity" i JOIN "CommercialPartnerOrganization" o ON o."id" = NEW."organizationId" WHERE i."id" = NEW."institutionId" AND i."status" = 'active' AND o."status" = 'active' AND ((NEW."channel" = 'managed_direct' AND o."kind" = 'own_organization') OR (NEW."channel" = 'managed_first_tier' AND o."kind" = 'australian_first_tier'))) THEN
        RAISE EXCEPTION 'Representation organization or institution is invalid' USING ERRCODE = '23514', CONSTRAINT = 'CommercialSchoolRepresentation_identity_guard';
      END IF;
    END IF;
    RETURN NEW;
  END IF;
  IF (to_jsonb(OLD) - 'status' - 'revision' - 'lastOperationId' - 'updatedAt') IS DISTINCT FROM (to_jsonb(NEW) - 'status' - 'revision' - 'lastOperationId' - 'updatedAt')
    OR OLD."status" <> 'active' OR NEW."status" NOT IN ('inactive','revoked') OR NEW."revision" <> OLD."revision" + 1 OR NEW."lastOperationId" IS NOT DISTINCT FROM OLD."lastOperationId"
  THEN RAISE EXCEPTION 'Invalid registry transition' USING ERRCODE = '23514', CONSTRAINT = 'CommercialRegistryEntry_revision_guard'; END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "CommercialPartnerOrganization_guard" BEFORE INSERT OR UPDATE OR DELETE ON "CommercialPartnerOrganization" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_registry_entry_guard"();
--> statement-breakpoint
CREATE TRIGGER "CommercialInstitutionIdentity_guard" BEFORE INSERT OR UPDATE OR DELETE ON "CommercialInstitutionIdentity" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_registry_entry_guard"();
--> statement-breakpoint
CREATE TRIGGER "CommercialSchoolRepresentation_guard" BEFORE INSERT OR UPDATE OR DELETE ON "CommercialSchoolRepresentation" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_registry_entry_guard"();
--> statement-breakpoint
CREATE TRIGGER "CommercialSchoolFormVersion_guard" BEFORE INSERT OR UPDATE OR DELETE ON "CommercialSchoolFormVersion" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_registry_entry_guard"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_registry_operation_complete"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE matched integer;
BEGIN
  IF NEW."entityKind" = 'partner' THEN
    SELECT count(*) INTO matched FROM "CommercialPartnerOrganization" WHERE "id" = NEW."entityId" AND "revision" = NEW."entityRevision" AND "lastOperationId" = NEW."id";
  ELSIF NEW."entityKind" = 'institution' THEN
    SELECT count(*) INTO matched FROM "CommercialInstitutionIdentity" WHERE "id" = NEW."entityId" AND "revision" = NEW."entityRevision" AND "lastOperationId" = NEW."id";
  ELSIF NEW."entityKind" = 'representation' THEN
    SELECT count(*) INTO matched FROM "CommercialSchoolRepresentation" WHERE "id" = NEW."entityId" AND "revision" = NEW."entityRevision" AND "lastOperationId" = NEW."id";
  ELSIF NEW."entityKind" = 'form' THEN
    SELECT count(*) INTO matched FROM "CommercialSchoolFormVersion" WHERE "id" = NEW."entityId" AND NEW."entityRevision" = 1 AND "operationId" = NEW."id";
  END IF;
  IF matched IS DISTINCT FROM 1 THEN RAISE EXCEPTION 'Registry operation lacks matching entry' USING ERRCODE = '23514', CONSTRAINT = 'CommercialRegistryOperation_complete'; END IF;
  RETURN NULL;
END;
$fn$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "CommercialRegistryOperation_complete" AFTER INSERT ON "CommercialRegistryOperation" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "phase15_m4_registry_operation_complete"();

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "SchoolCommercialRoute" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"projectId" uuid NOT NULL,
	"schoolApplicationId" uuid NOT NULL,
	"revision" integer NOT NULL,
	"currentVersionId" uuid NOT NULL,
	"lastProjectRevision" integer NOT NULL,
	"lastOperationRecordId" uuid NOT NULL,
	"createdAt" timestamp NOT NULL,
	"updatedAt" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "SchoolCommercialRouteVersion" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"routeId" uuid NOT NULL,
	"projectId" uuid NOT NULL,
	"schoolApplicationId" uuid NOT NULL,
	"version" integer NOT NULL,
	"targetRevision" integer NOT NULL,
	"mode" varchar(32) NOT NULL,
	"institutionId" uuid,
	"representationId" uuid,
	"representationRevision" integer,
	"domesticIntakeOrganizationId" uuid,
	"formVersionId" uuid,
	"recipientOrganizationId" uuid,
	"operationRecordId" uuid NOT NULL,
	"actorUserId" uuid NOT NULL,
	"createdAt" timestamp NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SchoolCommercialRoute_id_project_unique" ON "SchoolCommercialRoute" USING btree ("id","projectId");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialRoute" ADD CONSTRAINT "SCR_last_op_fk" FOREIGN KEY ("lastOperationRecordId") REFERENCES "public"."ProjectOperation"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialRoute" ADD CONSTRAINT "SchoolCommercialRoute_school_fk" FOREIGN KEY ("projectId","schoolApplicationId") REFERENCES "public"."SchoolApplication"("projectId","id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialRouteVersion" ADD CONSTRAINT "SCRV_inst_fk" FOREIGN KEY ("institutionId") REFERENCES "public"."CommercialInstitutionIdentity"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialRouteVersion" ADD CONSTRAINT "SCRV_rep_fk" FOREIGN KEY ("representationId") REFERENCES "public"."CommercialSchoolRepresentation"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialRouteVersion" ADD CONSTRAINT "SCRV_domestic_fk" FOREIGN KEY ("domesticIntakeOrganizationId") REFERENCES "public"."CommercialPartnerOrganization"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialRouteVersion" ADD CONSTRAINT "SCRV_form_fk" FOREIGN KEY ("formVersionId") REFERENCES "public"."CommercialSchoolFormVersion"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialRouteVersion" ADD CONSTRAINT "SCRV_recipient_fk" FOREIGN KEY ("recipientOrganizationId") REFERENCES "public"."CommercialPartnerOrganization"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialRouteVersion" ADD CONSTRAINT "SCRV_operation_fk" FOREIGN KEY ("operationRecordId") REFERENCES "public"."ProjectOperation"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialRouteVersion" ADD CONSTRAINT "SchoolCommercialRouteVersion_actorUserId_User_id_fk" FOREIGN KEY ("actorUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialRouteVersion" ADD CONSTRAINT "SchoolCommercialRouteVersion_route_fk" FOREIGN KEY ("routeId","projectId") REFERENCES "public"."SchoolCommercialRoute"("id","projectId") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialRouteVersion" ADD CONSTRAINT "SchoolCommercialRouteVersion_school_fk" FOREIGN KEY ("projectId","schoolApplicationId") REFERENCES "public"."SchoolApplication"("projectId","id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SchoolCommercialRoute_target_unique" ON "SchoolCommercialRoute" USING btree ("projectId","schoolApplicationId");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SchoolCommercialRouteVersion_version_unique" ON "SchoolCommercialRouteVersion" USING btree ("routeId","version");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SchoolCommercialRouteVersion_operation_unique" ON "SchoolCommercialRouteVersion" USING btree ("operationRecordId");
--> statement-breakpoint
ALTER TABLE "SchoolCommercialRoute" ADD CONSTRAINT "SchoolCommercialRoute_revision_check" CHECK ("revision" > 0 AND "lastProjectRevision" > 0 AND "updatedAt" >= "createdAt");
--> statement-breakpoint
ALTER TABLE "SchoolCommercialRouteVersion" ADD CONSTRAINT "SchoolCommercialRouteVersion_shape_check" CHECK ("version" > 0 AND "targetRevision" > 0 AND (("mode" IN ('diy','managed_unselected') AND "institutionId" IS NULL AND "representationId" IS NULL AND "representationRevision" IS NULL AND "domesticIntakeOrganizationId" IS NULL AND "formVersionId" IS NULL AND "recipientOrganizationId" IS NULL) OR ("mode" IN ('managed_direct','managed_first_tier') AND "institutionId" IS NOT NULL AND "representationId" IS NOT NULL AND "representationRevision" IS NOT NULL AND "representationRevision" > 0 AND "recipientOrganizationId" IS NOT NULL)));
--> statement-breakpoint
ALTER TABLE "ProjectEvent" ADD CONSTRAINT "ProjectEvent_school_commercial_route_subject_check" CHECK ("eventType" <> 'school_commercial_route_changed' OR ("subjectKind" IS NOT NULL AND "subjectKind" = 'school_commercial_route'));
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_school_route_head_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE op "ProjectOperation"%ROWTYPE; p "StudyJourneyProject"%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Route head cannot be deleted' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialRoute_history_guard'; END IF;
  SELECT * INTO op FROM "ProjectOperation" WHERE "id" = NEW."lastOperationRecordId";
  SELECT * INTO p FROM "StudyJourneyProject" WHERE "id" = NEW."projectId";
  IF op."id" IS NULL OR op."operationType" <> 'school_commercial_route_set' OR op."resultKind" <> 'school_commercial_route' OR op."resultId" IS DISTINCT FROM NEW."id" OR op."actorUserId" IS DISTINCT FROM p."ownerUserId" OR p."status" <> 'active' OR p."revision" IS DISTINCT FROM NEW."lastProjectRevision"
    OR NOT EXISTS (SELECT 1 FROM "SchoolApplication" s WHERE s."projectId" = NEW."projectId" AND s."id" = NEW."schoolApplicationId" AND s."ownerUserId" = p."ownerUserId" AND s."status" <> 'archived')
  THEN RAISE EXCEPTION 'Route head lacks owner and operation' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialRoute_authority_guard'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."revision" <> 1 THEN RAISE EXCEPTION 'Invalid initial route revision' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialRoute_revision_guard'; END IF;
    RETURN NEW;
  END IF;
  IF OLD."id" IS DISTINCT FROM NEW."id" OR OLD."projectId" IS DISTINCT FROM NEW."projectId" OR OLD."schoolApplicationId" IS DISTINCT FROM NEW."schoolApplicationId" OR OLD."createdAt" IS DISTINCT FROM NEW."createdAt" OR NEW."revision" <> OLD."revision" + 1 OR NEW."lastProjectRevision" <= OLD."lastProjectRevision" OR NEW."lastOperationRecordId" IS NOT DISTINCT FROM OLD."lastOperationRecordId" OR NEW."currentVersionId" IS NOT DISTINCT FROM OLD."currentVersionId"
  THEN RAISE EXCEPTION 'Invalid route head update' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialRoute_revision_guard'; END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "SchoolCommercialRoute_head_guard" BEFORE INSERT OR UPDATE OR DELETE ON "SchoolCommercialRoute" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_school_route_head_guard"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_school_route_version_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE route_row "SchoolCommercialRoute"%ROWTYPE; target "SchoolApplication"%ROWTYPE; op "ProjectOperation"%ROWTYPE; rep "CommercialSchoolRepresentation"%ROWTYPE; inst "CommercialInstitutionIdentity"%ROWTYPE; recipient "CommercialPartnerOrganization"%ROWTYPE; form_row "CommercialSchoolFormVersion"%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Route versions are immutable' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialRouteVersion_immutable'; END IF;
  SELECT * INTO route_row FROM "SchoolCommercialRoute" WHERE "id" = NEW."routeId" AND "projectId" = NEW."projectId";
  SELECT * INTO target FROM "SchoolApplication" WHERE "id" = NEW."schoolApplicationId" AND "projectId" = NEW."projectId";
  SELECT * INTO op FROM "ProjectOperation" WHERE "id" = NEW."operationRecordId";
  IF route_row."id" IS NULL OR target."id" IS NULL OR route_row."schoolApplicationId" IS DISTINCT FROM target."id" OR route_row."currentVersionId" IS DISTINCT FROM NEW."id" OR route_row."revision" IS DISTINCT FROM NEW."version" OR route_row."lastOperationRecordId" IS DISTINCT FROM op."id" OR op."actorUserId" IS DISTINCT FROM NEW."actorUserId" OR target."revision" IS DISTINCT FROM NEW."targetRevision"
  THEN RAISE EXCEPTION 'Route version is outside current target' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialRouteVersion_identity_guard'; END IF;
  IF EXISTS (SELECT 1 FROM "SchoolAdmissionCase" c WHERE c."projectId" = NEW."projectId" AND c."applicationId" = NEW."schoolApplicationId" AND ((NEW."mode" = 'diy' AND c."serviceMode" <> 'self_service') OR (NEW."mode" <> 'diy' AND c."serviceMode" <> 'managed_service'))) THEN
    RAISE EXCEPTION 'Route conflicts with Admissions service mode' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialRouteVersion_service_mode_guard';
  END IF;
  IF NEW."mode" IN ('managed_direct','managed_first_tier') THEN
    SELECT * INTO inst FROM "CommercialInstitutionIdentity" WHERE "id" = NEW."institutionId";
    SELECT * INTO rep FROM "CommercialSchoolRepresentation" WHERE "id" = NEW."representationId";
    SELECT * INTO recipient FROM "CommercialPartnerOrganization" WHERE "id" = NEW."recipientOrganizationId";
    IF inst."id" IS NULL OR inst."status" <> 'active' OR target."institutionId" IS DISTINCT FROM inst."sourceInstitutionId" OR rep."id" IS NULL OR rep."institutionId" IS DISTINCT FROM inst."id" OR rep."organizationId" IS DISTINCT FROM recipient."id" OR rep."channel" IS DISTINCT FROM NEW."mode" OR rep."revision" IS DISTINCT FROM NEW."representationRevision" OR rep."status" <> 'active' OR rep."verification" <> 'authority_verified' OR rep."authorityCode" IS NULL OR rep."validFrom" IS NULL OR rep."validUntil" IS NULL OR NOT (rep."validFrom" <= NEW."createdAt" AND NEW."createdAt" < rep."validUntil") OR recipient."status" <> 'active' OR (NEW."mode" = 'managed_direct' AND recipient."kind" <> 'own_organization') OR (NEW."mode" = 'managed_first_tier' AND recipient."kind" <> 'australian_first_tier')
    THEN RAISE EXCEPTION 'Route representation is unavailable' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialRouteVersion_representation_guard'; END IF;
    IF NEW."domesticIntakeOrganizationId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "CommercialPartnerOrganization" o WHERE o."id" = NEW."domesticIntakeOrganizationId" AND o."kind" = 'domestic_intake' AND o."status" = 'active') THEN
      RAISE EXCEPTION 'Domestic intake organization is unavailable' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialRouteVersion_domestic_guard';
    END IF;
    IF NEW."formVersionId" IS NOT NULL THEN
      SELECT * INTO form_row FROM "CommercialSchoolFormVersion" WHERE "id" = NEW."formVersionId";
      IF form_row."id" IS NULL OR form_row."institutionId" IS DISTINCT FROM inst."id" OR form_row."representationId" IS DISTINCT FROM rep."id" OR form_row."channel" IS DISTINCT FROM NEW."mode" OR EXISTS (SELECT 1 FROM "CommercialSchoolFormVersion" newer WHERE newer."representationId" = rep."id" AND newer."version" > form_row."version") OR form_row."validFrom" IS NULL OR form_row."validUntil" IS NULL OR NOT (form_row."validFrom" <= NEW."createdAt" AND NEW."createdAt" < form_row."validUntil") OR (form_row."applicability" = 'required' AND (form_row."availability" <> 'available' OR form_row."contentSha256" IS NULL OR form_row."byteLength" IS NULL)) OR (form_row."applicability" = 'not_required' AND form_row."authorityCode" IS NULL)
      THEN RAISE EXCEPTION 'Route form is unavailable' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialRouteVersion_form_guard'; END IF;
    END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "SchoolCommercialRouteVersion_guard" BEFORE INSERT OR UPDATE OR DELETE ON "SchoolCommercialRouteVersion" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_school_route_version_guard"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_school_route_operation_complete"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE r "SchoolCommercialRoute"%ROWTYPE;
BEGIN
  IF NEW."operationType" <> 'school_commercial_route_set' THEN RETURN NULL; END IF;
  SELECT * INTO r FROM "SchoolCommercialRoute" WHERE "id" = NEW."resultId" AND "lastOperationRecordId" = NEW."id";
  IF r."id" IS NULL OR NEW."resultKind" <> 'school_commercial_route' OR NOT EXISTS (SELECT 1 FROM "SchoolCommercialRouteVersion" v WHERE v."id" = r."currentVersionId" AND v."routeId" = r."id" AND v."projectId" = r."projectId" AND v."version" = r."revision" AND v."operationRecordId" = NEW."id" AND v."actorUserId" = NEW."actorUserId")
    OR (SELECT count(*) FROM "ProjectEvent" WHERE "operationRecordId" = NEW."id") <> 1 OR NOT EXISTS (SELECT 1 FROM "ProjectEvent" WHERE "operationRecordId" = NEW."id" AND "projectId" = r."projectId" AND "projectRevision" = r."lastProjectRevision" AND "eventType" = 'school_commercial_route_changed' AND "subjectKind" = 'school_commercial_route' AND "subjectId" = r."id" AND "actorUserId" = NEW."actorUserId")
  THEN RAISE EXCEPTION 'Route operation lacks exact revision event' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialRoute_operation_complete'; END IF;
  RETURN NULL;
END;
$fn$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "SchoolCommercialRoute_operation_complete" AFTER INSERT ON "ProjectOperation" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "phase15_m4_school_route_operation_complete"();

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "SchoolCommercialAssignment" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"projectId" uuid NOT NULL,
	"schoolApplicationId" uuid NOT NULL,
	"targetRevision" integer NOT NULL,
	"workerUserId" uuid NOT NULL,
	"organizationId" uuid NOT NULL,
	"purpose" varchar(24) NOT NULL,
	"status" varchar(16) NOT NULL,
	"revision" integer NOT NULL,
	"lastProjectRevision" integer NOT NULL,
	"lastOperationRecordId" uuid NOT NULL,
	"createdAt" timestamp NOT NULL,
	"updatedAt" timestamp NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "SchoolCommercialAssignmentEvent" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"projectId" uuid NOT NULL,
	"assignmentId" uuid NOT NULL,
	"revision" integer NOT NULL,
	"eventType" varchar(16) NOT NULL,
	"actorUserId" uuid NOT NULL,
	"operationRecordId" uuid NOT NULL,
	"projectRevision" integer NOT NULL,
	"createdAt" timestamp NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SchoolCommercialAssignment_id_project_unique" ON "SchoolCommercialAssignment" USING btree ("id","projectId");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialAssignment" ADD CONSTRAINT "SchoolCommercialAssignment_workerUserId_User_id_fk" FOREIGN KEY ("workerUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialAssignment" ADD CONSTRAINT "SCA_org_fk" FOREIGN KEY ("organizationId") REFERENCES "public"."CommercialPartnerOrganization"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialAssignment" ADD CONSTRAINT "SCA_last_op_fk" FOREIGN KEY ("lastOperationRecordId") REFERENCES "public"."ProjectOperation"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialAssignment" ADD CONSTRAINT "SchoolCommercialAssignment_school_fk" FOREIGN KEY ("projectId","schoolApplicationId") REFERENCES "public"."SchoolApplication"("projectId","id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialAssignmentEvent" ADD CONSTRAINT "SchoolCommercialAssignmentEvent_actorUserId_User_id_fk" FOREIGN KEY ("actorUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialAssignmentEvent" ADD CONSTRAINT "SCAE_operation_fk" FOREIGN KEY ("operationRecordId") REFERENCES "public"."ProjectOperation"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialAssignmentEvent" ADD CONSTRAINT "SchoolCommercialAssignmentEvent_assignment_fk" FOREIGN KEY ("assignmentId","projectId") REFERENCES "public"."SchoolCommercialAssignment"("id","projectId") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SchoolCommercialAssignment_current_unique" ON "SchoolCommercialAssignment" USING btree ("projectId","schoolApplicationId","workerUserId","purpose") WHERE "SchoolCommercialAssignment"."status" <> 'revoked';--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SchoolCommercialAssignmentEvent_revision_unique" ON "SchoolCommercialAssignmentEvent" USING btree ("assignmentId","revision");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SchoolCommercialAssignmentEvent_operation_unique" ON "SchoolCommercialAssignmentEvent" USING btree ("operationRecordId");
--> statement-breakpoint
ALTER TABLE "SchoolCommercialAssignment" ADD CONSTRAINT "SchoolCommercialAssignment_shape_check" CHECK ("purpose" IN ('school_preparation','school_handoff') AND "status" IN ('pending','active','revoked') AND "targetRevision" > 0 AND "revision" > 0 AND "lastProjectRevision" > 0 AND "updatedAt" >= "createdAt");
--> statement-breakpoint
ALTER TABLE "SchoolCommercialAssignmentEvent" ADD CONSTRAINT "SchoolCommercialAssignmentEvent_shape_check" CHECK ("eventType" IN ('proposed','accepted','revoked') AND "revision" > 0 AND "projectRevision" > 0);
--> statement-breakpoint
ALTER TABLE "ProjectEvent" ADD CONSTRAINT "ProjectEvent_school_commercial_assignment_subject_check" CHECK ("eventType" <> 'school_commercial_assignment_changed' OR ("subjectKind" IS NOT NULL AND "subjectKind" = 'school_commercial_assignment'));
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_school_assignment_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE p "StudyJourneyProject"%ROWTYPE; op "ProjectOperation"%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Assignment history cannot be deleted' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialAssignment_delete_guard'; END IF;
  SELECT * INTO p FROM "StudyJourneyProject" WHERE "id" = NEW."projectId";
  SELECT * INTO op FROM "ProjectOperation" WHERE "id" = NEW."lastOperationRecordId";
  IF p."id" IS NULL OR p."status" <> 'active' OR p."revision" IS DISTINCT FROM NEW."lastProjectRevision" OR op."id" IS NULL OR op."resultKind" <> 'school_commercial_assignment' OR op."resultId" IS DISTINCT FROM NEW."id" OR NEW."workerUserId" = p."ownerUserId" OR NOT EXISTS (SELECT 1 FROM "SchoolApplication" s WHERE s."id" = NEW."schoolApplicationId" AND s."projectId" = NEW."projectId" AND s."ownerUserId" = p."ownerUserId" AND s."status" <> 'archived')
  THEN RAISE EXCEPTION 'Assignment scope is invalid' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialAssignment_scope_guard'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'pending' OR NEW."revision" <> 1 OR op."operationType" <> 'school_commercial_assignment_propose' OR op."actorUserId" IS DISTINCT FROM p."ownerUserId" OR NOT EXISTS (SELECT 1 FROM "SchoolApplication" s WHERE s."id" = NEW."schoolApplicationId" AND s."projectId" = NEW."projectId" AND s."revision" = NEW."targetRevision") OR NOT EXISTS (SELECT 1 FROM "CommercialPartnerOrganization" o WHERE o."id" = NEW."organizationId" AND o."status" = 'active' AND (NEW."purpose" <> 'school_handoff' OR o."kind" <> 'domestic_intake'))
    THEN RAISE EXCEPTION 'Assignment proposal is invalid' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialAssignment_proposal_guard'; END IF;
    RETURN NEW;
  END IF;
  IF OLD."id" IS DISTINCT FROM NEW."id" OR OLD."projectId" IS DISTINCT FROM NEW."projectId" OR OLD."schoolApplicationId" IS DISTINCT FROM NEW."schoolApplicationId" OR OLD."targetRevision" IS DISTINCT FROM NEW."targetRevision" OR OLD."workerUserId" IS DISTINCT FROM NEW."workerUserId" OR OLD."organizationId" IS DISTINCT FROM NEW."organizationId" OR OLD."purpose" IS DISTINCT FROM NEW."purpose" OR OLD."createdAt" IS DISTINCT FROM NEW."createdAt" OR NEW."revision" <> OLD."revision" + 1 OR NEW."lastProjectRevision" <= OLD."lastProjectRevision" OR NEW."lastOperationRecordId" IS NOT DISTINCT FROM OLD."lastOperationRecordId"
    OR NOT ((OLD."status" = 'pending' AND NEW."status" = 'active' AND op."operationType" = 'school_commercial_assignment_accept' AND op."actorUserId" = NEW."workerUserId" AND EXISTS (SELECT 1 FROM "SchoolApplication" s WHERE s."id" = NEW."schoolApplicationId" AND s."projectId" = NEW."projectId" AND s."revision" = NEW."targetRevision") AND EXISTS (SELECT 1 FROM "CommercialPartnerOrganization" o WHERE o."id" = NEW."organizationId" AND o."status" = 'active')) OR (OLD."status" IN ('pending','active') AND NEW."status" = 'revoked' AND op."operationType" = 'school_commercial_assignment_revoke' AND op."actorUserId" = p."ownerUserId"))
  THEN RAISE EXCEPTION 'Assignment transition is invalid' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialAssignment_transition_guard'; END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "SchoolCommercialAssignment_guard" BEFORE INSERT OR UPDATE OR DELETE ON "SchoolCommercialAssignment" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_school_assignment_guard"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_school_assignment_event_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Assignment events are immutable' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialAssignmentEvent_immutable'; END IF;
  IF NOT EXISTS (SELECT 1 FROM "SchoolCommercialAssignment" a JOIN "ProjectOperation" op ON op."id" = NEW."operationRecordId" WHERE a."id" = NEW."assignmentId" AND a."projectId" = NEW."projectId" AND a."revision" = NEW."revision" AND a."lastProjectRevision" = NEW."projectRevision" AND a."lastOperationRecordId" = op."id" AND op."actorUserId" = NEW."actorUserId" AND ((a."status" = 'pending' AND NEW."eventType" = 'proposed') OR (a."status" = 'active' AND NEW."eventType" = 'accepted') OR (a."status" = 'revoked' AND NEW."eventType" = 'revoked'))) THEN
    RAISE EXCEPTION 'Assignment event lacks matching operation' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialAssignmentEvent_operation_guard';
  END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "SchoolCommercialAssignmentEvent_guard" BEFORE INSERT OR UPDATE OR DELETE ON "SchoolCommercialAssignmentEvent" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_school_assignment_event_guard"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_school_assignment_operation_complete"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE a "SchoolCommercialAssignment"%ROWTYPE;
BEGIN
  IF NEW."operationType" NOT IN ('school_commercial_assignment_propose','school_commercial_assignment_accept','school_commercial_assignment_revoke') THEN RETURN NULL; END IF;
  SELECT * INTO a FROM "SchoolCommercialAssignment" WHERE "id" = NEW."resultId" AND "lastOperationRecordId" = NEW."id";
  IF a."id" IS NULL OR NEW."resultKind" <> 'school_commercial_assignment' OR NOT EXISTS (SELECT 1 FROM "SchoolCommercialAssignmentEvent" e WHERE e."assignmentId" = a."id" AND e."projectId" = a."projectId" AND e."revision" = a."revision" AND e."projectRevision" = a."lastProjectRevision" AND e."operationRecordId" = NEW."id" AND e."actorUserId" = NEW."actorUserId") OR (SELECT count(*) FROM "ProjectEvent" WHERE "operationRecordId" = NEW."id") <> 1 OR NOT EXISTS (SELECT 1 FROM "ProjectEvent" WHERE "operationRecordId" = NEW."id" AND "projectId" = a."projectId" AND "projectRevision" = a."lastProjectRevision" AND "eventType" = 'school_commercial_assignment_changed' AND "subjectKind" = 'school_commercial_assignment' AND "subjectId" = a."id" AND "actorUserId" = NEW."actorUserId")
  THEN RAISE EXCEPTION 'Assignment operation lacks exact audit event' USING ERRCODE = '23514', CONSTRAINT = 'SchoolCommercialAssignment_operation_complete'; END IF;
  RETURN NULL;
END;
$fn$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "SchoolCommercialAssignment_operation_complete" AFTER INSERT ON "ProjectOperation" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "phase15_m4_school_assignment_operation_complete"();

--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "SchoolSubmissionAuthorizationBinding" (
	"authorizationId" uuid PRIMARY KEY NOT NULL,
	"projectId" uuid NOT NULL,
	"schoolApplicationId" uuid NOT NULL,
	"packageVersionId" uuid NOT NULL,
	"manifestSha256" varchar(64) NOT NULL,
	"bindingPayload" text NOT NULL,
	"bindingSha256" varchar(64) NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolSubmissionAuthorizationBinding" ADD CONSTRAINT "SchoolSubmissionAuthorizationBinding_school_fk" FOREIGN KEY ("projectId","schoolApplicationId") REFERENCES "public"."SchoolApplication"("projectId","id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
ALTER TABLE "SchoolSubmissionAuthorizationBinding" ADD CONSTRAINT "SchoolSubmissionAuthorizationBinding_auth_fk" FOREIGN KEY ("projectId","authorizationId") REFERENCES "SubmissionAuthorization"("projectId","id") ON DELETE restrict ON UPDATE no action;
--> statement-breakpoint
ALTER TABLE "SchoolSubmissionAuthorizationBinding" ADD CONSTRAINT "SchoolSubmissionAuthorizationBinding_digest_check" CHECK ("manifestSha256" ~ '^[0-9a-f]{64}$' AND "bindingSha256" ~ '^[0-9a-f]{64}$');
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_school_authorization_binding_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE a "SubmissionAuthorization"%ROWTYPE; payload jsonb;
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'School authorization binding is immutable' USING ERRCODE = '23514', CONSTRAINT = 'SchoolSubmissionAuthorizationBinding_immutable'; END IF;
  SELECT * INTO a FROM "SubmissionAuthorization" WHERE "id" = NEW."authorizationId" AND "projectId" = NEW."projectId";
  BEGIN payload := NEW."bindingPayload"::jsonb; EXCEPTION WHEN invalid_text_representation THEN RAISE EXCEPTION 'Invalid school binding' USING ERRCODE = '23514', CONSTRAINT = 'SchoolSubmissionAuthorizationBinding_identity'; END;
  IF a."id" IS NULL OR a."targetKind" <> 'managed_school_application' OR a."authorizationType" <> 'managed_service_professional_handoff' OR a."targetId" IS DISTINCT FROM NEW."schoolApplicationId" OR a."packageVersionId" IS DISTINCT FROM NEW."packageVersionId" OR a."manifestSha256" IS DISTINCT FROM NEW."manifestSha256" OR encode(sha256(convert_to(NEW."bindingPayload", 'UTF8')), 'hex') IS DISTINCT FROM NEW."bindingSha256" OR payload->>'schemaVersion' IS DISTINCT FROM 'phase15.school-channel-binding.v2' OR payload->>'projectId' IS DISTINCT FROM NEW."projectId"::text OR payload->>'targetId' IS DISTINCT FROM NEW."schoolApplicationId"::text OR payload->>'packageVersionId' IS DISTINCT FROM NEW."packageVersionId"::text OR payload->>'manifestSha256' IS DISTINCT FROM NEW."manifestSha256"
  THEN RAISE EXCEPTION 'School authorization binding does not match its parent' USING ERRCODE = '23514', CONSTRAINT = 'SchoolSubmissionAuthorizationBinding_identity'; END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "SchoolSubmissionAuthorizationBinding_guard" BEFORE INSERT OR UPDATE OR DELETE ON "SchoolSubmissionAuthorizationBinding" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_school_authorization_binding_guard"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_school_authorization_binding_complete"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF NEW."targetKind" = 'managed_school_application' AND NEW."authorizationType" = 'managed_service_professional_handoff' AND NOT EXISTS (SELECT 1 FROM "SchoolSubmissionAuthorizationBinding" b WHERE b."authorizationId" = NEW."id" AND b."projectId" = NEW."projectId" AND b."schoolApplicationId" = NEW."targetId" AND b."packageVersionId" = NEW."packageVersionId" AND b."manifestSha256" = NEW."manifestSha256") THEN
    RAISE EXCEPTION 'School authorization lacks exact channel binding' USING ERRCODE = '23514', CONSTRAINT = 'SchoolSubmissionAuthorizationBinding_complete';
  END IF;
  RETURN NULL;
END;
$fn$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "SchoolSubmissionAuthorizationBinding_complete" AFTER INSERT ON "SubmissionAuthorization" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "phase15_m4_school_authorization_binding_complete"();

--> statement-breakpoint
-- Existing M8 rows remain unchanged. New managed-school records carry the exact
-- authorized channel and recipient; no stage represents an automatic transfer.
ALTER TABLE "SubmissionExternalRecord"
  ADD COLUMN "schoolStage" varchar(40),
  ADD COLUMN "schoolRecipientKind" varchar(20),
  ADD COLUMN "schoolRecipientId" uuid,
  ADD COLUMN "schoolBindingSha256" varchar(64),
  ADD COLUMN "schoolOutcomeId" uuid REFERENCES "SchoolAdmissionOutcome"("id") ON DELETE RESTRICT,
  ADD CONSTRAINT "SubmissionExternalRecord_school_stage_check" CHECK (COALESCE((
    ("schoolStage" IS NULL AND "schoolRecipientKind" IS NULL AND "schoolRecipientId" IS NULL AND "schoolBindingSha256" IS NULL AND "schoolOutcomeId" IS NULL)
    OR ("schoolStage" IN ('first_tier_dispatch','first_tier_acknowledgement','school_dispatch','school_acknowledgement','school_outcome')
      AND "targetKind" = 'managed_school_application' AND "handoffId" IS NOT NULL
      AND "schoolRecipientKind" IS NOT NULL AND "schoolRecipientId" IS NOT NULL
      AND "schoolBindingSha256" IS NOT NULL AND "schoolBindingSha256" ~ '^[0-9a-f]{64}$'
      AND "provenance" <> 'customer_reported'
      AND (("schoolStage" IN ('first_tier_dispatch','school_dispatch') AND "kind" = 'external_submission' AND "channel" IS NOT NULL AND "outcomeCode" IS NULL)
        OR ("schoolStage" IN ('first_tier_acknowledgement','school_acknowledgement') AND "kind" = 'external_outcome' AND "channel" IS NULL AND "outcomeCode" IN ('acknowledgement_received','receipt_received'))
        OR ("schoolStage" = 'school_outcome' AND "kind" = 'external_outcome' AND "channel" IS NULL AND "outcomeCode" = 'decision_received'))
      AND (("schoolStage" = 'school_outcome' AND "schoolOutcomeId" IS NOT NULL) OR ("schoolStage" <> 'school_outcome' AND "schoolOutcomeId" IS NULL)))), false)) NOT VALID;
--> statement-breakpoint
ALTER TABLE "SubmissionExternalRecord" VALIDATE CONSTRAINT "SubmissionExternalRecord_school_stage_check";
--> statement-breakpoint
CREATE FUNCTION "phase15_m4_school_external_record_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE h "SubmissionHandoff"%ROWTYPE; b "SchoolSubmissionAuthorizationBinding"%ROWTYPE; payload jsonb; first_tier boolean;
BEGIN
  IF NEW."schoolStage" IS NULL THEN RETURN NEW; END IF;
  SELECT * INTO h FROM "SubmissionHandoff" WHERE "id" = NEW."handoffId" AND "projectId" = NEW."projectId" FOR UPDATE;
  SELECT * INTO b FROM "SchoolSubmissionAuthorizationBinding" WHERE "authorizationId" = h."authorizationId" AND "projectId" = NEW."projectId";
  IF h."id" IS NULL OR b."authorizationId" IS NULL OR h."status" <> 'accepted' OR h."targetKind" <> 'managed_school_application' OR h."targetId" IS DISTINCT FROM NEW."targetId" OR h."packageVersionId" IS DISTINCT FROM NEW."packageVersionId" OR h."recipientUserId" IS DISTINCT FROM NEW."reportedByUserId" OR b."schoolApplicationId" IS DISTINCT FROM NEW."targetId" OR b."packageVersionId" IS DISTINCT FROM NEW."packageVersionId" OR b."bindingSha256" IS DISTINCT FROM NEW."schoolBindingSha256" THEN
    RAISE EXCEPTION 'External record lacks bound accepted handoff' USING ERRCODE = '23514', CONSTRAINT = 'SubmissionExternalRecord_school_binding';
  END IF;
  payload := b."bindingPayload"::jsonb;
  first_tier := NEW."schoolStage" IN ('first_tier_dispatch','first_tier_acknowledgement');
  IF (first_tier AND (payload->>'routeMode' IS DISTINCT FROM 'managed_first_tier' OR NEW."schoolRecipientKind" IS DISTINCT FROM 'first_tier' OR payload->>'recipientOrganizationId' IS DISTINCT FROM NEW."schoolRecipientId"::text)) OR (NOT first_tier AND (NEW."schoolRecipientKind" IS DISTINCT FROM 'institution' OR payload->>'institutionId' IS DISTINCT FROM NEW."schoolRecipientId"::text)) THEN
    RAISE EXCEPTION 'External record recipient differs from channel binding' USING ERRCODE = '23514', CONSTRAINT = 'SubmissionExternalRecord_school_recipient';
  END IF;
  IF NEW."schoolOutcomeId" IS NOT NULL AND NOT EXISTS (SELECT 1 FROM "SchoolAdmissionOutcome" o JOIN "SchoolAdmissionCase" c ON c."projectId" = o."projectId" AND c."id" = o."caseId" WHERE o."id" = NEW."schoolOutcomeId" AND o."projectId" = NEW."projectId" AND c."applicationId" = NEW."targetId" AND o."supersededById" IS NULL) THEN
    RAISE EXCEPTION 'Outcome does not belong to this school application' USING ERRCODE = '23514', CONSTRAINT = 'SubmissionExternalRecord_school_outcome';
  END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "SubmissionExternalRecord_school_guard" BEFORE INSERT ON "SubmissionExternalRecord" FOR EACH ROW EXECUTE FUNCTION "phase15_m4_school_external_record_guard"();
