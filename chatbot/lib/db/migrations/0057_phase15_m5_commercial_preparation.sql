CREATE TABLE IF NOT EXISTS "SchoolCommercialPreparationConsent" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"projectId" uuid NOT NULL,
	"schoolApplicationId" uuid NOT NULL,
	"assignmentId" uuid NOT NULL,
	"ownerUserId" uuid NOT NULL,
	"workerUserId" uuid NOT NULL,
	"targetRevision" integer NOT NULL,
	"assignmentRevision" integer NOT NULL,
	"aiContextAllowed" boolean DEFAULT false NOT NULL,
	"noticeVersion" varchar(32) NOT NULL,
	"noticeSha256" varchar(64) NOT NULL,
	"status" varchar(16) NOT NULL,
	"revision" integer NOT NULL,
	"lastActorUserId" uuid NOT NULL,
	"lastOperationKey" uuid NOT NULL,
	"lastRequestSha256" varchar(64) NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"updatedAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "SchoolCommercialPreparationConsentEvent" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"consentId" uuid NOT NULL,
	"projectId" uuid NOT NULL,
	"schoolApplicationId" uuid NOT NULL,
	"revision" integer NOT NULL,
	"eventType" varchar(16) NOT NULL,
	"actorUserId" uuid NOT NULL,
	"operationKey" uuid NOT NULL,
	"requestSha256" varchar(64) NOT NULL,
	"createdAt" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "SchoolCommercialPreparationRequest" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"consentId" uuid NOT NULL,
	"assignmentId" uuid NOT NULL,
	"projectId" uuid NOT NULL,
	"schoolApplicationId" uuid NOT NULL,
	"targetRevision" integer NOT NULL,
	"requesterUserId" uuid NOT NULL,
	"category" varchar(32) NOT NULL,
	"requestText" text NOT NULL,
	"status" varchar(24) NOT NULL,
	"operationKey" uuid NOT NULL,
	"requestSha256" varchar(64) NOT NULL,
	"responseText" text,
	"responseOperationKey" uuid,
	"responseSha256" varchar(64),
	"respondedByUserId" uuid,
	"createdAt" timestamp DEFAULT now() NOT NULL,
	"respondedAt" timestamp
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialPreparationConsent" ADD CONSTRAINT "SchoolCommercialPreparationConsent_ownerUserId_User_id_fk" FOREIGN KEY ("ownerUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialPreparationConsent" ADD CONSTRAINT "SchoolCommercialPreparationConsent_workerUserId_User_id_fk" FOREIGN KEY ("workerUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialPreparationConsent" ADD CONSTRAINT "SchoolCommercialPreparationConsent_lastActorUserId_User_id_fk" FOREIGN KEY ("lastActorUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialPreparationConsent" ADD CONSTRAINT "SCPConsent_assignment_fk" FOREIGN KEY ("assignmentId","projectId") REFERENCES "public"."SchoolCommercialAssignment"("id","projectId") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialPreparationConsent" ADD CONSTRAINT "SCPConsent_school_fk" FOREIGN KEY ("projectId","schoolApplicationId") REFERENCES "public"."SchoolApplication"("projectId","id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SCPConsent_id_project_school_unique" ON "SchoolCommercialPreparationConsent" USING btree ("id","projectId","schoolApplicationId");--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialPreparationConsentEvent" ADD CONSTRAINT "SchoolCommercialPreparationConsentEvent_actorUserId_User_id_fk" FOREIGN KEY ("actorUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialPreparationConsentEvent" ADD CONSTRAINT "SCPConsentEvent_consent_fk" FOREIGN KEY ("consentId","projectId","schoolApplicationId") REFERENCES "public"."SchoolCommercialPreparationConsent"("id","projectId","schoolApplicationId") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialPreparationRequest" ADD CONSTRAINT "SchoolCommercialPreparationRequest_requesterUserId_User_id_fk" FOREIGN KEY ("requesterUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialPreparationRequest" ADD CONSTRAINT "SchoolCommercialPreparationRequest_respondedByUserId_User_id_fk" FOREIGN KEY ("respondedByUserId") REFERENCES "public"."User"("id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialPreparationRequest" ADD CONSTRAINT "SCPRequest_consent_fk" FOREIGN KEY ("consentId","projectId","schoolApplicationId") REFERENCES "public"."SchoolCommercialPreparationConsent"("id","projectId","schoolApplicationId") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialPreparationRequest" ADD CONSTRAINT "SCPRequest_assignment_fk" FOREIGN KEY ("assignmentId","projectId") REFERENCES "public"."SchoolCommercialAssignment"("id","projectId") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "SchoolCommercialPreparationRequest" ADD CONSTRAINT "SCPRequest_school_fk" FOREIGN KEY ("projectId","schoolApplicationId") REFERENCES "public"."SchoolApplication"("projectId","id") ON DELETE restrict ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SCPConsent_active_assignment_unique" ON "SchoolCommercialPreparationConsent" USING btree ("assignmentId") WHERE "SchoolCommercialPreparationConsent"."status" = 'active';--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SCPConsent_operation_unique" ON "SchoolCommercialPreparationConsent" USING btree ("lastOperationKey");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SCPConsentEvent_revision_unique" ON "SchoolCommercialPreparationConsentEvent" USING btree ("consentId","revision");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SCPConsentEvent_operation_unique" ON "SchoolCommercialPreparationConsentEvent" USING btree ("operationKey");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SCPRequest_operation_unique" ON "SchoolCommercialPreparationRequest" USING btree ("operationKey");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "SCPRequest_response_operation_unique" ON "SchoolCommercialPreparationRequest" USING btree ("responseOperationKey");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "SCPRequest_assignment_created_idx" ON "SchoolCommercialPreparationRequest" USING btree ("assignmentId","createdAt");
--> statement-breakpoint
ALTER TABLE "SchoolCommercialPreparationConsent" ADD CONSTRAINT "SCPConsent_shape_check" CHECK ("targetRevision" > 0 AND "assignmentRevision" > 0 AND "status" IN ('active','withdrawn') AND "revision" > 0 AND "noticeSha256" ~ '^[0-9a-f]{64}$' AND "lastRequestSha256" ~ '^[0-9a-f]{64}$' AND "updatedAt" >= "createdAt");
--> statement-breakpoint
ALTER TABLE "SchoolCommercialPreparationConsentEvent" ADD CONSTRAINT "SCPConsentEvent_shape_check" CHECK ("eventType" IN ('granted','withdrawn') AND "revision" > 0 AND "requestSha256" ~ '^[0-9a-f]{64}$');
--> statement-breakpoint
ALTER TABLE "SchoolCommercialPreparationRequest" ADD CONSTRAINT "SCPRequest_shape_check" CHECK ("targetRevision" > 0 AND "category" IN ('intake_clarification','application_information','business_owner_review') AND char_length("requestText") BETWEEN 1 AND 1600 AND "status" IN ('open','response_received') AND "requestSha256" ~ '^[0-9a-f]{64}$' AND (("status" = 'open' AND "responseText" IS NULL AND "responseOperationKey" IS NULL AND "responseSha256" IS NULL AND "respondedByUserId" IS NULL AND "respondedAt" IS NULL) OR ("status" = 'response_received' AND "responseText" IS NOT NULL AND char_length("responseText") BETWEEN 1 AND 2000 AND "responseOperationKey" IS NOT NULL AND "responseSha256" ~ '^[0-9a-f]{64}$' AND "respondedByUserId" IS NOT NULL AND "respondedAt" IS NOT NULL)));
--> statement-breakpoint
CREATE FUNCTION "phase15_m5_preparation_consent_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE p "StudyJourneyProject"%ROWTYPE; s "SchoolApplication"%ROWTYPE; a "SchoolCommercialAssignment"%ROWTYPE; o "CommercialPartnerOrganization"%ROWTYPE; w "User"%ROWTYPE; owner_row "User"%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Preparation consent history is retained' USING ERRCODE='23514', CONSTRAINT='SCPConsent_immutable'; END IF;
  SELECT * INTO p FROM "StudyJourneyProject" WHERE "id"=NEW."projectId";
  SELECT * INTO s FROM "SchoolApplication" WHERE "id"=NEW."schoolApplicationId" AND "projectId"=NEW."projectId";
  SELECT * INTO a FROM "SchoolCommercialAssignment" WHERE "id"=NEW."assignmentId" AND "projectId"=NEW."projectId" AND "schoolApplicationId"=NEW."schoolApplicationId";
  SELECT * INTO o FROM "CommercialPartnerOrganization" WHERE "id"=a."organizationId";
  SELECT * INTO w FROM "User" WHERE "id"=NEW."workerUserId";
  SELECT * INTO owner_row FROM "User" WHERE "id"=NEW."lastActorUserId";
  IF p."id" IS NULL OR s."id" IS NULL OR a."id" IS NULL OR o."id" IS NULL OR w."id" IS NULL OR owner_row."id" IS NULL
    OR s."ownerUserId" IS DISTINCT FROM p."ownerUserId" OR NEW."ownerUserId" IS DISTINCT FROM p."ownerUserId"
    OR NEW."workerUserId" IS DISTINCT FROM a."workerUserId" OR NEW."targetRevision" IS DISTINCT FROM a."targetRevision"
    OR a."purpose" <> 'school_preparation' OR o."kind" <> 'domestic_intake'
    OR w."role" <> 'user' OR w."emailVerifiedAt" IS NULL OR btrim(w."email") = ''
    OR w."email" ~* '^guest-[0-9]+(-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})?$'
    OR owner_row."id" <> p."ownerUserId" OR owner_row."role" <> 'user' OR owner_row."emailVerifiedAt" IS NULL
    OR owner_row."email" ~* '^guest-[0-9]+(-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})?$'
    OR NEW."noticeVersion" <> 'm5-school-preparation-consent-v1'
    OR NEW."noticeSha256" <> '28f4459bfc350cd5e532fa8b6de2b8f80befeaa168084eca2501c64930b6a776'
    OR NEW."lastRequestSha256" !~ '^[0-9a-f]{64}$'
  THEN RAISE EXCEPTION 'Preparation consent identity is invalid' USING ERRCODE='23514', CONSTRAINT='SCPConsent_identity_guard'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'active' OR NEW."revision" <> 1 OR NEW."lastActorUserId" <> p."ownerUserId"
      OR p."status" <> 'active' OR s."status" = 'archived' OR s."revision" <> NEW."targetRevision"
      OR a."status" <> 'active' OR a."revision" <> NEW."assignmentRevision" OR o."status" <> 'active'
      OR NEW."updatedAt" < NEW."createdAt"
    THEN RAISE EXCEPTION 'Preparation consent grant is stale or unauthorized' USING ERRCODE='23514', CONSTRAINT='SCPConsent_grant_guard'; END IF;
  ELSE
    IF OLD."status" <> 'active' OR NEW."status" <> 'withdrawn' OR NEW."revision" <> OLD."revision" + 1
      OR NEW."id" <> OLD."id" OR NEW."projectId" <> OLD."projectId" OR NEW."schoolApplicationId" <> OLD."schoolApplicationId"
      OR NEW."assignmentId" <> OLD."assignmentId" OR NEW."ownerUserId" <> OLD."ownerUserId" OR NEW."workerUserId" <> OLD."workerUserId"
      OR NEW."targetRevision" <> OLD."targetRevision" OR NEW."assignmentRevision" <> OLD."assignmentRevision"
      OR NEW."aiContextAllowed" <> OLD."aiContextAllowed" OR NEW."noticeVersion" <> OLD."noticeVersion" OR NEW."noticeSha256" <> OLD."noticeSha256"
      OR NEW."createdAt" <> OLD."createdAt" OR NEW."lastOperationKey" = OLD."lastOperationKey"
      OR NEW."lastActorUserId" <> p."ownerUserId" OR NEW."updatedAt" <= OLD."updatedAt"
    THEN RAISE EXCEPTION 'Preparation consent transition is invalid' USING ERRCODE='23514', CONSTRAINT='SCPConsent_transition_guard'; END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "SCPConsent_guard" BEFORE INSERT OR UPDATE OR DELETE ON "SchoolCommercialPreparationConsent" FOR EACH ROW EXECUTE FUNCTION "phase15_m5_preparation_consent_guard"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m5_preparation_consent_event_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE c "SchoolCommercialPreparationConsent"%ROWTYPE;
BEGIN
  IF TG_OP <> 'INSERT' THEN RAISE EXCEPTION 'Preparation consent events are immutable' USING ERRCODE='23514', CONSTRAINT='SCPConsentEvent_immutable'; END IF;
  SELECT * INTO c FROM "SchoolCommercialPreparationConsent" WHERE "id"=NEW."consentId" AND "projectId"=NEW."projectId" AND "schoolApplicationId"=NEW."schoolApplicationId";
  IF c."id" IS NULL OR NEW."revision" <> c."revision" OR NEW."operationKey" <> c."lastOperationKey"
    OR NEW."requestSha256" <> c."lastRequestSha256" OR NEW."actorUserId" <> c."lastActorUserId"
    OR NOT ((NEW."eventType"='granted' AND c."status"='active' AND NEW."revision"=1)
      OR (NEW."eventType"='withdrawn' AND c."status"='withdrawn' AND NEW."revision">1))
  THEN RAISE EXCEPTION 'Preparation consent event does not match its state' USING ERRCODE='23514', CONSTRAINT='SCPConsentEvent_binding'; END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "SCPConsentEvent_guard" BEFORE INSERT OR UPDATE OR DELETE ON "SchoolCommercialPreparationConsentEvent" FOR EACH ROW EXECUTE FUNCTION "phase15_m5_preparation_consent_event_guard"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m5_preparation_consent_operation_complete"() RETURNS trigger LANGUAGE plpgsql AS $fn$
BEGIN
  IF (SELECT count(*) FROM "SchoolCommercialPreparationConsentEvent" e WHERE e."consentId"=NEW."id" AND e."revision"=NEW."revision" AND e."operationKey"=NEW."lastOperationKey" AND e."requestSha256"=NEW."lastRequestSha256" AND e."actorUserId"=NEW."lastActorUserId") <> 1
  THEN RAISE EXCEPTION 'Preparation consent state lacks exact audit event' USING ERRCODE='23514', CONSTRAINT='SCPConsent_operation_complete'; END IF;
  RETURN NULL;
END;
$fn$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER "SCPConsent_operation_complete" AFTER INSERT OR UPDATE ON "SchoolCommercialPreparationConsent" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION "phase15_m5_preparation_consent_operation_complete"();
--> statement-breakpoint
CREATE FUNCTION "phase15_m5_preparation_request_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE p "StudyJourneyProject"%ROWTYPE; s "SchoolApplication"%ROWTYPE; a "SchoolCommercialAssignment"%ROWTYPE; o "CommercialPartnerOrganization"%ROWTYPE; c "SchoolCommercialPreparationConsent"%ROWTYPE; requester "User"%ROWTYPE; respondent "User"%ROWTYPE;
BEGIN
  IF TG_OP = 'DELETE' THEN RAISE EXCEPTION 'Preparation request history is retained' USING ERRCODE='23514', CONSTRAINT='SCPRequest_immutable'; END IF;
  SELECT * INTO p FROM "StudyJourneyProject" WHERE "id"=NEW."projectId";
  SELECT * INTO s FROM "SchoolApplication" WHERE "id"=NEW."schoolApplicationId" AND "projectId"=NEW."projectId";
  SELECT * INTO a FROM "SchoolCommercialAssignment" WHERE "id"=NEW."assignmentId" AND "projectId"=NEW."projectId" AND "schoolApplicationId"=NEW."schoolApplicationId";
  SELECT * INTO o FROM "CommercialPartnerOrganization" WHERE "id"=a."organizationId";
  SELECT * INTO c FROM "SchoolCommercialPreparationConsent" WHERE "id"=NEW."consentId" AND "projectId"=NEW."projectId" AND "schoolApplicationId"=NEW."schoolApplicationId";
  SELECT * INTO requester FROM "User" WHERE "id"=NEW."requesterUserId";
  IF p."id" IS NULL OR s."id" IS NULL OR a."id" IS NULL OR o."id" IS NULL OR c."id" IS NULL OR requester."id" IS NULL
    OR p."status" <> 'active' OR s."status" = 'archived' OR s."ownerUserId" <> p."ownerUserId"
    OR a."status" <> 'active' OR a."purpose" <> 'school_preparation' OR a."targetRevision" <> s."revision" OR a."targetRevision" <> NEW."targetRevision"
    OR o."kind" <> 'domestic_intake' OR o."status" <> 'active'
    OR c."status" <> 'active' OR c."ownerUserId" <> p."ownerUserId" OR c."workerUserId" <> a."workerUserId"
    OR c."assignmentRevision" <> a."revision" OR c."targetRevision" <> s."revision"
    OR c."assignmentId" <> a."id" OR c."id" <> NEW."consentId"
    OR requester."id" <> a."workerUserId" OR requester."role" <> 'user' OR requester."emailVerifiedAt" IS NULL OR btrim(requester."email") = ''
    OR requester."email" ~* '^guest-[0-9]+(-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})?$'
  THEN RAISE EXCEPTION 'Preparation request authority is unavailable' USING ERRCODE='23514', CONSTRAINT='SCPRequest_authority_guard'; END IF;
  IF TG_OP = 'INSERT' THEN
    IF NEW."status" <> 'open' OR NEW."requestSha256" !~ '^[0-9a-f]{64}$' OR NEW."requesterUserId" <> a."workerUserId"
      OR EXISTS (SELECT 1 FROM "SchoolCommercialPreparationRequest" old WHERE old."assignmentId"=NEW."assignmentId" AND old."targetRevision"=NEW."targetRevision" AND old."consentId"=NEW."consentId" AND old."category"=NEW."category" AND old."status"='open')
    THEN RAISE EXCEPTION 'Duplicate or invalid preparation request' USING ERRCODE='23514', CONSTRAINT='SCPRequest_open_unique'; END IF;
  ELSE
    SELECT * INTO respondent FROM "User" WHERE "id"=NEW."respondedByUserId";
    IF OLD."status" <> 'open' OR NEW."status" <> 'response_received'
      OR NEW."id" <> OLD."id" OR NEW."consentId" <> OLD."consentId" OR NEW."assignmentId" <> OLD."assignmentId"
      OR NEW."projectId" <> OLD."projectId" OR NEW."schoolApplicationId" <> OLD."schoolApplicationId" OR NEW."targetRevision" <> OLD."targetRevision"
      OR NEW."requesterUserId" <> OLD."requesterUserId" OR NEW."category" <> OLD."category" OR NEW."requestText" <> OLD."requestText"
      OR NEW."operationKey" <> OLD."operationKey" OR NEW."requestSha256" <> OLD."requestSha256" OR NEW."createdAt" <> OLD."createdAt"
      OR NEW."responseOperationKey" IS NULL OR NEW."responseSha256" !~ '^[0-9a-f]{64}$'
      OR respondent."id" <> p."ownerUserId" OR respondent."role" <> 'user' OR respondent."emailVerifiedAt" IS NULL
      OR respondent."email" ~* '^guest-[0-9]+(-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})?$'
      OR NEW."respondedAt" IS NULL OR NEW."responseText" IS NULL OR char_length(NEW."responseText") NOT BETWEEN 1 AND 2000
    THEN RAISE EXCEPTION 'Preparation response is unauthorized or immutable' USING ERRCODE='23514', CONSTRAINT='SCPRequest_response_guard'; END IF;
  END IF;
  RETURN NEW;
END;
$fn$;
--> statement-breakpoint
CREATE TRIGGER "SCPRequest_guard" BEFORE INSERT OR UPDATE OR DELETE ON "SchoolCommercialPreparationRequest" FOR EACH ROW EXECUTE FUNCTION "phase15_m5_preparation_request_guard"();
