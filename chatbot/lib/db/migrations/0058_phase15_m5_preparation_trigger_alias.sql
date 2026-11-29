CREATE OR REPLACE FUNCTION "phase15_m5_preparation_request_guard"() RETURNS trigger LANGUAGE plpgsql AS $fn$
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
      OR EXISTS (SELECT 1 FROM "SchoolCommercialPreparationRequest" prior_request WHERE prior_request."assignmentId"=NEW."assignmentId" AND prior_request."targetRevision"=NEW."targetRevision" AND prior_request."consentId"=NEW."consentId" AND prior_request."category"=NEW."category" AND prior_request."status"='open')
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
