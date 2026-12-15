ALTER TABLE "ProjectConversationStage" DROP CONSTRAINT "ProjectConversationStage_stage_key_check";
--> statement-breakpoint
ALTER TABLE "ProjectConversationStage" ADD CONSTRAINT "ProjectConversationStage_stage_key_check"
  CHECK ("stageKey" IN ('school_applications', 'school_admissions', 'student500',
    'student500_planning', 'student500_identity', 'student500_education', 'student500_study', 'student500_english', 'student500_finance',
    'student500_gs', 'student500_other', 'student500_review', 'student500_package'));
