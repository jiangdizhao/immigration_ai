CREATE TABLE "Student500CheckStamp" (
  "applicationId" uuid NOT NULL REFERENCES "Student500Application"(id),
  identity char(64) NOT NULL, "checkedAt" timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY ("applicationId",identity)
);
