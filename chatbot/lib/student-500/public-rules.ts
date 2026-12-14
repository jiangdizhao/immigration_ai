import {
  baselineParameters,
  type RequirementParameters,
} from "./requirement-parameters";
import "server-only";
import { sql } from "drizzle-orm";
import { getLazyDatabase } from "@/lib/db/runtime-client";
import {
  inputDigest,
  type PublicRules,
  requirementBundle,
} from "./preparation-check";

export async function currentPublicRules(
  applicationDate: string | null,
  now = new Date()
): Promise<PublicRules> {
  const rows = await getLazyDatabase().execute<{
    topic: string;
    state: string;
    lastSuccess: string | null;
    version: string | null;
    parameters: Partial<RequirementParameters> | null;
  }>(sql`
    select r.topic,case when r.state='checking' and r."leaseUntil"<${now.toISOString()}::timestamptz then 'interrupted' else r.state end as state,r."sourceHash",r."lastSuccess"::text,v.version,v.parameters
    from "Student500PublicRefresh" r left join lateral (
      select version,parameters from "Student500RuleVersion" where topic=r.topic and status='published'
      and "effectiveFrom" <= ${applicationDate}::date and ("effectiveTo" is null or "effectiveTo">=${applicationDate}::date)
      order by "effectiveFrom" desc,"checkedAt" desc limit 1
    ) v on true order by r.topic
  `);
  const topics: Record<string, string> = {};
  for (const id of Object.keys(requirementBundle.sources)) {
    topics[id] = "not_checked";
  }
  const parameters = { ...baselineParameters };
  for (const row of rows) {
    topics[row.topic] =
      row.state === "checked"
        ? row.version
          ? !row.lastSuccess ||
            now.valueOf() - Date.parse(row.lastSuccess) >= 86_400_000
            ? "stale"
            : "checked"
          : "applicability_unconfirmed"
        : row.state;
    const fields =
      row.topic === "S13"
        ? (["gsWordLimit"] as const)
        : row.topic === "S11"
          ? (["standardIelts"] as const)
          : row.topic === "S12"
            ? ([
                "studentAnnualAud",
                "partnerAnnualAud",
                "childAnnualAud",
                "schoolAnnualAud",
              ] as const)
            : [];
    if (row.version && row.parameters) {
      for (const field of fields) {
        const value = row.parameters[field];
        if (typeof value === "number" && Number.isFinite(value) && value > 0) {
          parameters[field] = value;
        }
      }
    }
    if (topics[row.topic] === "checked" && row.lastSuccess) {
      if (row.topic === "S11") {
        parameters.englishCheckedThrough = row.lastSuccess.slice(0, 10);
      }
      if (row.topic === "S12") {
        parameters.fundsCheckedThrough = row.lastSuccess.slice(0, 10);
      }
    }
  }
  const state = Object.values(topics).every((s) => s === "checked")
    ? "checked"
    : Object.values(topics).includes("failed")
      ? "refresh_failed"
      : Object.values(topics).includes("review_required")
        ? "candidate_needs_review"
        : process.env.STUDENT500_REQUIREMENTS_SCHEDULE_ENABLED === "true"
          ? "pending_review"
          : "schedule_disabled";
  return {
    state,
    topics,
    version:
      requirementBundle.version +
      "-" +
      inputDigest([rows, topics]).slice(0, 16),
    checkedThrough: requirementBundle.reviewedOn,
    parameters,
    wordLimit: parameters.gsWordLimit,
  };
}

export async function queuePublicTopics(step: string, force = false) {
  if (process.env.STUDENT500_REQUIREMENTS_SCHEDULE_ENABLED !== "true") {
    return;
  }
  const ids = [
    ...new Set(
      requirementBundle.requirements
        .filter((r) => r.step === step)
        .flatMap((r) => r.sources)
    ),
  ];
  for (const topic of ids) {
    await getLazyDatabase().execute(sql`insert into "Student500PublicRefresh"(topic,state)
    values(${topic},'queued') on conflict(topic) do update set state='queued'
    where "Student500PublicRefresh".state not in ('queued','checking') and
      ("Student500PublicRefresh"."attemptedAt" is null or "Student500PublicRefresh"."attemptedAt"< now()-
        case when ${force} then interval '10 minutes' else interval '24 hours' end)`);
  }
}
