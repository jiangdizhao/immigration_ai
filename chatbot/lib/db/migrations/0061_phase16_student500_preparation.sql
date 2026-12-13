ALTER TABLE "ProjectConversationStage" DROP CONSTRAINT "ProjectConversationStage_stage_key_check";
--> statement-breakpoint
ALTER TABLE "ProjectConversationStage" ADD CONSTRAINT "ProjectConversationStage_stage_key_check"
  CHECK ("stageKey" IN ('school_applications', 'school_admissions', 'student500',
    'student500_planning', 'student500_study', 'student500_english', 'student500_finance',
    'student500_gs', 'student500_other', 'student500_review', 'student500_package'));
--> statement-breakpoint
CREATE TABLE "Student500PreparationDetails" (
  "projectId" uuid NOT NULL,
  "applicationId" uuid NOT NULL,
  "revision" integer NOT NULL CHECK ("revision" > 0),
  "operationId" varchar(128) NOT NULL,
  "details" jsonb NOT NULL CHECK (jsonb_typeof("details") = 'object'),
  "createdAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("applicationId", "revision"),
  UNIQUE ("applicationId", "operationId"),
  FOREIGN KEY ("projectId", "applicationId") REFERENCES "Student500Application" ("projectId", "id") ON DELETE RESTRICT
);
--> statement-breakpoint
CREATE TRIGGER "Student500PreparationDetails_append_only" BEFORE UPDATE OR DELETE ON "Student500PreparationDetails"
  FOR EACH ROW EXECUTE FUNCTION "phase13_m6_1_append_only_guard"();
