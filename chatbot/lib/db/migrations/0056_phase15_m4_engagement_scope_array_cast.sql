-- Keep the exact-target completeness check's aggregated scope type aligned
-- with ServiceEngagement.scopeCodes (text[]). Migration 0055 remains immutable.
CREATE OR REPLACE FUNCTION "phase15_m4_engagement_target_complete"() RETURNS trigger LANGUAGE plpgsql AS $fn$
DECLARE actual_targets jsonb;
BEGIN
  IF NEW."scopeModel" = 'exact_targets_v2' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('targetKind', t."targetKind", 'scopeCode', t."scopeCode", 'targetId', coalesce(t."schoolApplicationId", t."student500ApplicationId")::text)), '[]'::jsonb)
      INTO actual_targets FROM "ServiceEngagementTarget" t WHERE t."engagementId" = NEW."id";
    IF jsonb_array_length(actual_targets) <> jsonb_array_length(NEW."initialTargets") OR NOT (actual_targets @> NEW."initialTargets" AND NEW."initialTargets" @> actual_targets)
      OR (SELECT count(*) FROM "ServiceEngagementTarget" WHERE "engagementId" = NEW."id" AND "targetKind" = 'managed_school_application') > 12
      OR (SELECT count(*) FROM "ServiceEngagementTarget" WHERE "engagementId" = NEW."id" AND "targetKind" = 'student_500_visa_application') > 1
      OR (SELECT array_agg(DISTINCT "scopeCode"::text ORDER BY "scopeCode"::text) FROM "ServiceEngagementTarget" WHERE "engagementId" = NEW."id") IS DISTINCT FROM NEW."scopeCodes"
    THEN
      RAISE EXCEPTION 'Engagement target set is incomplete' USING ERRCODE = '23514', CONSTRAINT = 'ServiceEngagementTarget_complete';
    END IF;
  END IF;
  RETURN NULL;
END;
$fn$;
