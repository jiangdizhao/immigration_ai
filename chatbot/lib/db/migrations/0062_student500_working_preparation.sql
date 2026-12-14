CREATE TABLE "Student500WorkingDraft" (
  "projectId" uuid NOT NULL REFERENCES "StudyJourneyProject"(id),
  "actorUserId" uuid NOT NULL REFERENCES "User"(id),
  "applicationKey" text NOT NULL,
  "applicationId" uuid,
  step text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('basic','preparation','gs','chat')),
  revision integer NOT NULL CHECK (revision > 0),
  "baseVersion" text NOT NULL,
  "operationId" uuid NOT NULL,
  "acknowledgedAt" timestamptz NOT NULL DEFAULT clock_timestamp(),
  content jsonb CHECK (jsonb_typeof(content) = 'object'),
  PRIMARY KEY ("projectId","actorUserId","applicationKey",step,kind),
  CHECK ("applicationKey" = coalesce("applicationId"::text,'new') AND ("applicationId" IS NOT NULL OR kind='basic')),
  FOREIGN KEY ("projectId","applicationId") REFERENCES "Student500Application"("projectId",id)
);
--> statement-breakpoint
CREATE TABLE "Student500RuleVersion" (
  version text PRIMARY KEY, topic text NOT NULL, status text NOT NULL CHECK (status IN ('published','candidate')),
  "effectiveFrom" date, "effectiveTo" date, "checkedAt" timestamptz,
  support jsonb NOT NULL, parameters jsonb NOT NULL
);
--> statement-breakpoint
CREATE TABLE "Student500PublicRefresh" (
  topic text PRIMARY KEY, state text NOT NULL, "leaseId" uuid, "leaseUntil" timestamptz,
  "attemptedAt" timestamptz, "lastSuccess" timestamptz, "sourceHash" text
);
--> statement-breakpoint
CREATE TABLE "Student500PublicSource" (
  topic text NOT NULL, url text NOT NULL, digest text NOT NULL, excerpt text NOT NULL,
  "fetchedAt" timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(topic,url,digest)
);
--> statement-breakpoint
CREATE TABLE "Student500IssueReceipt" (
  "projectId" uuid NOT NULL, "applicationId" uuid NOT NULL, "actorUserId" uuid NOT NULL REFERENCES "User"(id),
  fingerprint text NOT NULL, "seenAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY("applicationId","actorUserId",fingerprint),
  FOREIGN KEY ("projectId","applicationId") REFERENCES "Student500Application"("projectId",id)
);
