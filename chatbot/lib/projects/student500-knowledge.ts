import { requirementBundle } from "@/lib/student-500/preparation-check";
import {
  financeContextFundingLines,
  fundingPreparationLines,
  recordedRequirementLines,
  student500PreparationComparison,
} from "@/lib/student-500/preparation-comparison";
import "server-only";

import { sql } from "drizzle-orm";
import { projectFoundationRepository } from "@/lib/db/project-foundation";
import { getLazyDatabase } from "@/lib/db/runtime-client";
import {
  projectDocumentCatalogReadiness,
  projectDocuments,
} from "@/lib/project-documents/configured-runtime";
import { schoolAdmissionsService } from "@/lib/school-admissions/runtime";
import { currentPreparationCheck } from "@/lib/student-500/current-preparation-check";
import {
  student500PreparationDetailsForOwner,
  student500PreparationDetailsRevision,
} from "@/lib/student-500/postgres-repository";
import { student500PreparationService } from "@/lib/student-500/preparation/runtime";
import { student500Service } from "@/lib/student-500/runtime";
import {
  student500SourceChecked,
  student500WorkspaceSources,
} from "@/lib/student-500/workspace-requirements";
import type { AuthorizedProjectDocumentEvidence } from "./project-context";
import { listStageChatBindings } from "./stage-chat-repository";
import { isStudent500WorkspaceStep } from "./stage-keys";

const privatePreparationFields = new Set([
  "currentName",
  "previousNames",
  "passportNumber",
  "passportExpiry",
  "contactEmail",
  "contactPhone",
  "contactAddress",
  "representative",
]);

type KnowledgeScope = {
  actorUserId: string;
  projectId: string;
  chatId?: string;
  question?: string;
};

export function projectSearchTerms(question: string) {
  const segmenter = new Intl.Segmenter(undefined, { granularity: "word" });
  const ignored = new Set([
    "about",
    "what",
    "does",
    "have",
    "with",
    "your",
    "from",
    "please",
    "this",
    "that",
    "我的",
    "什么",
    "这个",
  ]);
  return [
    ...new Set(
      Array.from(segmenter.segment(question.toLocaleLowerCase().slice(0, 2400)))
        .filter(
          ({ isWordLike, segment }) =>
            isWordLike && segment.length >= 2 && !ignored.has(segment)
        )
        .map(({ segment }) => segment)
    ),
  ].slice(0, 18);
}

export async function projectStudent500DocumentExcerpts(scope: KnowledgeScope) {
  if (
    !projectDocuments ||
    (await projectDocumentCatalogReadiness()) !== "available"
  ) {
    return [];
  }
  return projectDocuments.persistence.findProjectAiExcerpts({
    ...scope,
    terms: projectSearchTerms(scope.question ?? ""),
  });
}

function earlierCustomerMessages(scope: KnowledgeScope, terms: string[]) {
  return getLazyDatabase().execute<{
    text: string;
    stageKey: string | null;
    current: boolean;
  }>(sql`
    select left(p.part->>'text', 1150) as text, s."stageKey", c."chatId"::text = ${scope.chatId ?? ""} as current
    from "ProjectConversation" c
    join "Chat" h on h.id = c."chatId" and h."userId" = ${scope.actorUserId}
    left join "ProjectConversationStage" s on s."chatId" = c."chatId" and s."createdByUserId" = ${scope.actorUserId}
    join "Message_v2" m on m."chatId" = c."chatId" and m.role = 'user'
    cross join lateral json_array_elements(case when json_typeof(m.parts) = 'array' then m.parts else '[]'::json end) as p(part)
    where c."projectId" = ${scope.projectId} and c."createdByUserId" = ${scope.actorUserId}
      and p.part->>'type' = 'text' and length(p.part->>'text') > 0
      and (c."chatId"::text <> ${scope.chatId ?? ""} or p.part->>'text' <> ${scope.question ?? ""})
    order by (select count(*) from jsonb_array_elements_text(${JSON.stringify(terms)}::jsonb) as term(value)
      where position(term.value in lower(p.part->>'text')) > 0) desc, m."createdAt" desc, m.id desc
    limit 12
  `);
}

export async function readStudent500Knowledge(scope: KnowledgeScope): Promise<{
  excerpts: AuthorizedProjectDocumentEvidence[];
  preparation: string[];
  validateBeforeDispatch(): Promise<boolean>;
}> {
  const project = await projectFoundationRepository.authorizeProjectRead(scope);
  const terms = projectSearchTerms(scope.question ?? "");
  const [excerpts, earlier, applications, stages, reviewed] = await Promise.all(
    [
      projectStudent500DocumentExcerpts(scope).catch(() => []),
      earlierCustomerMessages(scope, terms).catch(() => []),
      student500Service.list(scope).catch(() => []),
      listStageChatBindings(scope).catch(() => []),
      projectDocuments?.application
        .reviewedInformation?.({ ...scope, requireProjectAiConsent: true })
        .catch(() => []) ?? [],
    ]
  );
  const candidates: { value: string; relevance: number }[] = [];
  const append = (label: string, raw: string, priority = 0) => {
    if (!raw.trim()) {
      return;
    }
    const value = `${label} | ${raw}`;
    const searchable = value.toLocaleLowerCase();
    candidates.push({
      value: value.slice(0, 1300),
      relevance:
        priority + terms.filter((term) => searchable.includes(term)).length,
    });
  };
  for (const row of earlier) {
    append(
      `Own customer statement, ${row.current ? "current conversation" : (row.stageKey ?? "other Project conversation")}`,
      row.text
    );
  }
  const stage = stages.find(({ chatId }) => chatId === scope.chatId);
  if (stage) {
    append("Current conversation focus", stage.stageKey, 50);
    if (isStudent500WorkspaceStep(stage.stageKey)) {
      const source = student500WorkspaceSources[stage.stageKey];
      append(
        `Public official ${source.role}, reviewed baseline ${student500SourceChecked}`,
        `${source.en} ${source.url}`,
        30
      );
    }
  }
  for (const field of reviewed) {
    append(
      `Customer-reviewed document field ${field.key} (${field.corrected ? "customer correction" : "customer accepted"}; ${field.document.versionId} section ${field.document.ordinal})`,
      String(field.value)
    );
  }
  const interpreted = new Set<string>();
  for (const excerpt of excerpts.slice(0, 4)) {
    if (interpreted.has(excerpt.runId)) {
      continue;
    }
    interpreted.add(excerpt.runId);
    const [document] = await getLazyDatabase()
      .execute<{ assetId: string }>(sql`
      select "assetId" from "ProjectDocumentVersion" where "projectId" = ${scope.projectId}
        and "versionId" = ${excerpt.versionId} and "uploadedByUserId" = ${scope.actorUserId}
    `)
      .catch(() => []);
    const interpretedDocument = document
      ? await projectDocuments?.persistence
          .readInterpretation({
            ...scope,
            assetId: document.assetId,
            versionId: excerpt.versionId,
            runId: excerpt.runId,
            requireProjectAiConsent: true,
          })
          .catch(() => null)
      : null;
    if (
      interpretedDocument?.status === "ready" &&
      interpretedDocument.proposal.subject !== "other_or_unclear"
    ) {
      for (const [
        index,
        field,
      ] of interpretedDocument.proposal.fields.entries()) {
        if (
          !interpretedDocument.review.some((entry) => entry.index === index) &&
          !interpretedDocument.proposal.uncertainFields.includes(field.key)
        ) {
          append(
            `Unconfirmed AI interpretation ${field.key} (${excerpt.versionId})`,
            field.value
          );
        }
      }
    }
  }
  const checks = new Map<string, string>();
  const detailsRevisions = new Map<string, number>();
  for (const application of applications.filter(
    ({ status }) => status !== "archived"
  )) {
    const ownerScope = { ...scope, applicationId: application.applicationId };
    const [saved, preparation] = await Promise.all([
      student500PreparationDetailsForOwner(ownerScope).catch(() => null),
      student500PreparationService.get(ownerScope).catch(() => null),
    ]);
    const latest = saved?.versions[0];
    const savedRevision = latest?.revision ?? 0;
    if (
      (preparation &&
        preparation.preparationDetailsRevision !== savedRevision) ||
      (saved && application.revision !== saved.applicationRevision) ||
      (preparation && application.revision !== preparation.applicationRevision)
    ) {
      continue;
    }
    const check = await currentPreparationCheck(ownerScope).catch(() => null);
    if (
      check &&
      saved &&
      check.applicationRevision === saved.applicationRevision &&
      check.detailsRevision === savedRevision
    ) {
      checks.set(application.applicationId, check.identity);
      const issues = check.findings.filter(
        (f) =>
          !stage ||
          ["student500_review", "student500_package"].includes(
            stage.stageKey
          ) ||
          f.step === stage.stageKey
      );
      append(
        "Saved preparation check (use when asked; unknown applicability is not a missing document)",
        [
          check.ruleVersion,
          check.refreshState === "checked"
            ? "Official requirements have been checked against published versions."
            : "Some official requirements are stale, pending, unavailable or require review; do not describe them as current.",
          `Dated preparation references (use only when the relevant source is checked): ${JSON.stringify(check.parameters)}`,
          ...check.requirements
            .filter(
              (r) =>
                r.applicability !== "applicable" &&
                (!stage ||
                  requirementBundle.requirements.find((b) => b.id === r.id)
                    ?.step === stage.stageKey)
            )
            .map((r) => `${r.id}: ${r.applicability}`),
        ].join("\n"),
        52
      );
      const completed = check.positiveChecks.filter(
        (p) =>
          !stage ||
          ["student500_review", "student500_package"].includes(
            stage.stageKey
          ) ||
          p.step === stage.stageKey
      );
      const boundedLines = (lines: string[]) => {
        const kept: string[] = [];
        let length = 0;
        for (const line of lines) {
          if (length + line.length + 1 > 1000) continue;
          kept.push(line);
          length += line.length + 1;
        }
        const omitted = lines.length - kept.length;
        return (
          kept.join("\n") +
          (omitted
            ? `\n${omitted} additional items are available in the workspace.`
            : "")
        );
      };
      if (completed.length) {
        append(
          "Completed preparation checks (specific scope only; not legal sufficiency)",
          boundedLines(
            completed.map(
              (p) =>
                `${p.kind} (${p.step}) · ${p.requirementId}${p.field ? ` · ${p.field}` : ""}${p.value ? `: ${p.value}` : ""}${p.documentName ? ` · ${p.documentName}` : ""}`
            )
          ),
          20
        );
      }
      for (const kind of ["issue", "missing", "review"] as const) {
        const group = issues.filter((f) => f.classification === kind);
        if (group.length)
          append(
            `Preparation check ${kind} findings`,
            boundedLines(group.map((f) => `${f.step}: ${f.basis} ${f.action}`)),
            kind === "issue" ? 54 : kind === "missing" ? 25 : 22
          );
      }
    }
    detailsRevisions.set(application.applicationId, savedRevision);
    append(
      `Student 500 application ${application.applicationId}, customer-reported circumstances`,
      JSON.stringify(application.context)
    );
    const financialStage = stage?.stageKey === "student500_finance";
    for (const [field, value] of Object.entries(latest?.details ?? {})) {
      if (
        financialStage &&
        (field === "tuitionDueAud" ||
          field === "travelAud" ||
          (latest?.details.fundingContributions?.length &&
            (field === "fundingSource" || field === "fundingIntentions")))
      ) {
        continue;
      }
      if (typeof value === "string" && !privatePreparationFields.has(field)) {
        append(
          `Current applicant preparation ${field} (saved revision ${latest?.revision})`,
          value
        );
      }
    }
    if (latest) {
      const rawRecorded =
        check?.comparison ??
        student500PreparationComparison(latest.details, application.context);
      const recorded = {
        ...rawRecorded,
        comparison:
          check?.topicStates.S12 === "checked" &&
          check.requirements.some(
            (r) => r.id === "funds" && r.applicability === "applicable"
          )
            ? rawRecorded.comparison
            : null,
        english:
          check?.topicStates.S11 === "checked" &&
          check.requirements.some(
            (r) => r.id === "test" && r.applicability === "applicable"
          )
            ? rawRecorded.english
            : null,
      };
      if (
        stage &&
        [
          "student500_study",
          "student500_english",
          "student500_other",
          "student500_review",
        ].includes(stage.stageKey)
      ) {
        append(
          "Current recorded preparation (reported evidence and standard comparisons)",
          recordedRequirementLines(recorded).join("\n"),
          42
        );
      }
      if (
        financialStage ||
        recorded.contributions.length ||
        recorded.reportedTotal ||
        recorded.fundingNarrative
      ) {
        const lines = financialStage
          ? financeContextFundingLines(recorded, latest.details)
          : fundingPreparationLines(recorded);
        const fundingLabel =
          "Current saved funding (customer-reported; use this arrangement for current sources, owners and access; flag discrepancies with other records without merging them)";
        let packet = "";
        // The first Finance packet contains the saved amounts. Keep it ahead of
        // the task focus and supplemental context if dispatch trims the tail.
        let priority = financialStage ? 70 : 1;
        for (const line of lines) {
          if (packet.length + line.length > 1110) {
            append(fundingLabel, packet, priority);
            packet = "";
            if (financialStage) priority = 45;
          }
          packet = packet ? `${packet}\n${line}` : line;
        }
        if (packet) {
          append(fundingLabel, packet, priority);
        }
      }
    }
    const draft = preparation?.latestDraft;
    if (draft?.stale) {
      append(
        "Genuine Student working draft",
        "The saved draft needs review against current application information."
      );
    } else if (draft && !draft.redactedSectionCount) {
      for (const section of draft.sections) {
        append(
          `Current Genuine Student working draft v${draft.version}, ${section.heading}`,
          section.text
        );
      }
    }
    if (preparation?.schoolContext?.current) {
      append(
        "Current linked study context",
        JSON.stringify(preparation.schoolContext)
      );
      if (preparation.schoolContext.admissionCaseId) {
        const admission = await schoolAdmissionsService
          .get({ ...scope, caseId: preparation.schoolContext.admissionCaseId })
          .catch(() => null);
        const work = admission?.case.preparation;
        if (work && !work.stale) {
          for (const section of work.sections) {
            append(
              `Current Admissions preparation v${work.version}`,
              JSON.stringify(section)
            );
          }
        }
      }
    }
    const snapshot = preparation?.latestSnapshot;
    if (snapshot?.stale) {
      append(
        "Preparation summary",
        "The saved summary needs review against current application information and legal sources."
      );
    } else if (snapshot?.legalCurrentness === "current") {
      for (const [key, value] of Object.entries(snapshot.content ?? {})) {
        append(
          `Current preparation summary v${snapshot.version} ${key}`,
          JSON.stringify(value) ?? ""
        );
      }
    }
  }
  return {
    excerpts,
    async validateBeforeDispatch() {
      for (const [applicationId, identity] of checks) {
        if (
          (await currentPreparationCheck({ ...scope, applicationId }))
            .identity !== identity
        )
          return false;
      }
      const [revisionsMatch, currentApplications] = await Promise.all([
        Promise.all(
          [...detailsRevisions].map(
            async ([applicationId, expected]) =>
              (await student500PreparationDetailsRevision({
                ...scope,
                applicationId,
              })) === expected
          )
        ),
        applications.length ? student500Service.list(scope) : [],
      ]);
      if (
        !revisionsMatch.every(Boolean) ||
        applications.length !== currentApplications.length ||
        !applications.every((application) =>
          currentApplications.some(
            (current) =>
              current.applicationId === application.applicationId &&
              current.revision === application.revision
          )
        )
      ) {
        return false;
      }
      const current =
        await projectFoundationRepository.authorizeProjectRead(scope);
      return (
        current.status === "active" && current.revision === project.revision
      );
    },
    preparation: candidates
      .sort((left, right) => right.relevance - left.relevance)
      .slice(0, 8)
      .map(({ value }) => value),
  };
}
