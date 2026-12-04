-- Filename metadata remains separate from immutable storage and evidence identity.
CREATE TABLE "ProjectDocumentDisplayName" (
  "versionId" uuid PRIMARY KEY,
  "projectId" uuid NOT NULL,
  "displayName" varchar(255) NOT NULL CHECK (char_length("displayName") BETWEEN 1 AND 255),
  FOREIGN KEY ("projectId", "versionId") REFERENCES "ProjectDocumentVersion" ("projectId", "versionId") ON DELETE RESTRICT
);
--> statement-breakpoint
-- A bounded, private proposal for an exact extraction run. Source text and proof are not duplicated here.
CREATE TABLE "ProjectDocumentInterpretation" (
  "versionId" uuid NOT NULL,
  "projectId" uuid NOT NULL,
  "runId" uuid NOT NULL REFERENCES "ProjectDocumentProcessingRun" ("id") ON DELETE RESTRICT,
  "actorUserId" uuid NOT NULL REFERENCES "User" ("id") ON DELETE RESTRICT,
  "requestedAt" timestamptz NOT NULL DEFAULT now(),
  "attemptId" uuid NOT NULL,
  "status" varchar(16) NOT NULL CHECK ("status" IN ('pending','ready','failed')),
  "proposal" jsonb,
  "review" jsonb NOT NULL DEFAULT '[]'::jsonb,
  "reviewRevision" integer NOT NULL DEFAULT 0 CHECK ("reviewRevision" >= 0),
  PRIMARY KEY ("versionId", "runId", "actorUserId"),
  FOREIGN KEY ("projectId", "versionId") REFERENCES "ProjectDocumentVersion" ("projectId", "versionId") ON DELETE RESTRICT,
  CHECK (("status" = 'ready') = ("proposal" IS NOT NULL)),
  CHECK ("proposal" IS NULL OR (jsonb_typeof("proposal") = 'object' AND octet_length("proposal"::text) <= 65536)),
  CHECK (jsonb_typeof("review") = 'array' AND octet_length("review"::text) <= 20000)
);
