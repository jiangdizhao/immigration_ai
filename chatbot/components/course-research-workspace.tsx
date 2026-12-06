"use client";

import {
  CalendarDays,
  ChevronRight,
  Clock3,
  GraduationCap,
  Languages,
  MapPin,
  Scale,
  SlidersHorizontal,
  Wallet,
} from "lucide-react";

import {
  type FormEvent,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { z } from "zod";
import {
  type CatalogueMatch,
  catalogueScopeSchema,
} from "@/lib/course-catalogue/catalogue";
import {
  courseResearchWorkspaceContextKey,
  projectActionProposalContextKey,
} from "@/lib/workspace/action-proposal-context-key";
import {
  type BoundCourseResearchResultV1,
  type CourseResearchCandidateV1,
  type CourseResearchDiagnosticsV1,
  type CourseResearchFieldV1,
  courseResearchEmptyState,
  courseResearchFieldV1Schema,
  courseResearchResultIsCurrent,
  courseResearchSelection,
  courseResearchSourceV1Schema,
  isCourseResearchScope,
} from "@/lib/workspace/course-research";
import type {
  CourseReference,
  CourseSelection,
} from "@/lib/workspace/course-turn";
import { courseBatchEntries } from "@/lib/workspace/hybrid-course-collection";
import {
  type CourseGuideState,
  courseGuidePhase,
} from "@/lib/workspace/project-guidance";
import { bringWorkspaceControlIntoView } from "@/lib/workspace/project-guidance-navigation";
import type { WorkflowTaskProjectionV1 } from "@/lib/workspace/project-workflows";
import {
  CatalogueCourseCard,
  CourseCatalogueSearch,
  catalogueAmount,
  courseCatalogueRequest,
  queryFromCatalogueForm,
  useCourseCatalogue,
} from "./course-catalogue-search";
import { CourseDiscoveryForm } from "./course-discovery-form";
import { CourseResultRow, courseRowLinkClass } from "./course-result-row";

type ProposalDisplay = {
  targetLabel: string;
  changes: Array<{
    field: string;
    oldValue: string | null;
    proposedValue: string | null;
  }>;
  evidenceLabel: string;
  limitations: string[];
  packageNote: string;
};

const courseDraftSchema = z.object({
  candidateId: z.string().max(128),
  chatId: z.string().uuid().nullable(),
  destination: z.string().max(40),
  intendedIntake: z.string().max(120).optional(),
  catalogue: catalogueScopeSchema.optional(),
});

type ProposalResponse = {
  operation?: string;
  candidateId?: string;
  display?: ProposalDisplay;
  error?: string;
  confirmationToken?: string;
};

const FIELD_LABELS: Record<string, { en: string; zh: string }> = {
  qualification: { en: "Qualification", zh: "学历层级" },
  campus_location: { en: "Campus / location", zh: "校区 / 地点" },
  course_code: { en: "Course code", zh: "课程代码" },
  cricos_code: { en: "CRICOS code", zh: "CRICOS 代码" },
  duration: { en: "Duration", zh: "课程时长" },
  tuition_amount: { en: "Tuition amount", zh: "学费金额" },
  tuition_currency: { en: "Currency", zh: "币种" },
  tuition_fee_basis: { en: "Fee basis", zh: "费用周期" },
  intake: { en: "Intake", zh: "入学批次" },
  english_requirements: { en: "English requirements", zh: "英语要求" },
  subject_relationship: { en: "Subject relationship", zh: "专业方向" },
  entry_requirements_summary: {
    en: "Course entry requirements",
    zh: "课程入学要求",
  },
};

const RELATIONSHIPS: Record<string, { en: string; zh: string }> = {
  core_ai: { en: "Core AI", zh: "人工智能主修" },
  ai_specialisation: { en: "AI specialisation", zh: "人工智能方向" },
  related_programme: { en: "Related programme", zh: "相关交叉专业" },
};

type CatalogueCard = {
  candidateId: string;
  institutionName: string;
  courseTitle: string;
  catalogue: CatalogueMatch;
};
type DisplayCandidate = CourseResearchCandidateV1 | CatalogueCard;

function isCatalogueCard(
  candidate: DisplayCandidate
): candidate is CatalogueCard {
  return "catalogue" in candidate;
}

function field(candidate: DisplayCandidate, key: string) {
  return isCatalogueCard(candidate)
    ? undefined
    : candidate.fields.find((entry) => entry.key === key);
}

function fieldVerificationSource(
  candidate: CourseResearchCandidateV1,
  item: CourseResearchFieldV1
) {
  if (
    !(["qualification", "campus_location", "course_code"] as string[]).includes(
      item.key
    )
  ) {
    return null;
  }
  return (
    candidate.sources.find(
      (source) =>
        item.sourceIds.includes(source.sourceId) &&
        source.authority === "approved_institution_source" &&
        Boolean(source.manifestId)
    ) ?? null
  );
}

function fieldValue(candidate: DisplayCandidate, key: string): string | null {
  if (isCatalogueCard(candidate)) {
    const course = candidate.catalogue;
    if (key === "qualification") {
      return course.qualification;
    }
    if (key === "campus_location") {
      return (
        [
          ...new Set(
            course.locations.map(([, city, state]) =>
              [city, state].filter(Boolean).join(", ")
            )
          ),
        ].join(" · ") || null
      );
    }
    if (key === "duration" && course.weeks) {
      return String(course.weeks);
    }
    return null;
  }
  const value = field(candidate, key)?.value;
  return typeof value === "string" && value.trim() ? value : null;
}

function valueWithEvidence(
  fieldValue: CourseResearchFieldV1 | undefined,
  isChinese: boolean
) {
  if (!fieldValue?.value) {
    return isChinese ? "未知" : "Unknown";
  }
  const label =
    fieldValue.evidenceLevel === "independently_verified_field"
      ? isChinese
        ? "独立核验"
        : "Independently verified"
      : fieldValue.evidenceLevel === "official_source_referenced"
        ? isChinese
          ? "引用官方来源，字段未经独立核验"
          : "Official source cited; field not independently verified"
        : isChinese
          ? "AI 研究线索，未经核验"
          : "AI research lead; unverified";
  return `${fieldValue.value} · ${label}`;
}

function comparisonFee(candidate: DisplayCandidate) {
  const amount = fieldValue(candidate, "tuition_amount");
  if (!amount) {
    return null;
  }
  const currency = fieldValue(candidate, "tuition_currency");
  const basis = fieldValue(candidate, "tuition_fee_basis");
  const evidence =
    field(candidate, "tuition_amount")?.evidenceLevel ?? "model_research_lead";
  return {
    display: [amount, currency, basis].filter(Boolean).join(" · "),
    evidence,
  };
}

async function readJson(response: Response): Promise<ProposalResponse> {
  return (await response.json().catch(() => ({}))) as ProposalResponse;
}

export function CourseResearchWorkspace({
  result,
  diagnostics,
  projectId,
  chatId,
  task,
  locale,
  onApplied,
  onRefresh,
  onGuideChange,
  onRefine,
  onSelectionChange,
  onAnalyze,
  researchBusy = false,
  schools = [],
  catalogueViewerId,
  batches,
  onResearch,
  onAnalyzeQuery,
  openedResultId,
}: {
  result: BoundCourseResearchResultV1 | null;
  diagnostics: CourseResearchDiagnosticsV1 | null;
  projectId: string;
  chatId: string | null;
  task: WorkflowTaskProjectionV1;
  locale: string;
  onApplied: (targetId: string) => void;
  onRefresh?: () => void;
  onGuideChange?: (state: CourseGuideState | null) => void;
  onRefine?: () => void;
  onSelectionChange?: (selection: CourseSelection | null) => void;
  onAnalyze?: (selection: CourseSelection) => void;
  researchBusy?: boolean;
  schools?: readonly { id: string; label: string }[];
  catalogueViewerId?: string;
  batches?: readonly BoundCourseResearchResultV1[];
  onResearch?: (question: string, selection: CourseSelection | null) => void;
  onAnalyzeQuery?: (selection: CourseSelection) => void;
  openedResultId?: string | null;
}) {
  const isChinese = locale.toLowerCase().startsWith("zh");
  const catalogue = useCourseCatalogue(
    projectId,
    catalogueViewerId,
    task.taskId
  );
  const [showAiSearch, setShowAiSearch] = useState(false);
  const [history, setHistory] = useState<{
    chatId: string;
    batches: BoundCourseResearchResultV1[];
    nextOffset: number | null;
  } | null>(null);
  const [historyError, setHistoryError] = useState(false);
  useEffect(() => {
    if (!catalogueViewerId || !chatId) {
      return;
    }
    const controller = new AbortController();
    setHistoryError(false);
    courseCatalogueRequest<{
      batches: BoundCourseResearchResultV1[];
      nextOffset: number | null;
    }>(projectId, { action: "batches", chatId, offset: 0 }, controller.signal)
      .then((response) => {
        if (!controller.signal.aborted) {
          setHistory({ chatId, ...response });
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setHistoryError(true);
        }
      });
    return () => controller.abort();
  }, [catalogueViewerId, chatId, projectId]);

  const [showEarlierScopes, setShowEarlierScopes] = useState(false);
  const [cataloguePreview, setCataloguePreview] = useState<{
    course: CatalogueMatch;
    snapshotDate: string;
    intendedIntake: string | null;
    confirmationToken: string;
  } | null>(null);
  const cataloguePreviewRef = useRef<HTMLElement>(null);
  const current = Boolean(
    result &&
      chatId &&
      result.projectId === projectId &&
      result.chatId === chatId &&
      result.taskId === task.taskId &&
      result.targetId === task.targetId &&
      courseResearchResultIsCurrent({ result, task })
  );
  const emptyState = courseResearchEmptyState({
    result,
    resultIsCurrent: current,
    diagnostics,
  });
  const [destination, setDestination] = useState("");
  const [candidateId, setCandidateId] = useState<string | null>(null);
  const [intendedIntake, setIntendedIntake] = useState<string | undefined>();
  const exploratory = task.targetKind === "project";
  const [textFilter, setTextFilter] = useState("");
  const [researchView, setResearchView] = useState<
    "all" | "favourites" | "compare"
  >("all");
  const [subjectFilter, setSubjectFilter] = useState("");
  const previewRef = useRef<HTMLElement>(null);
  const formRef = useRef<HTMLFieldSetElement>(null);
  const [locationFilter, setLocationFilter] = useState("");
  const [qualificationFilter, setQualificationFilter] = useState("");
  const [includeUnknown, setIncludeUnknown] = useState(false);
  const [shortlist, setShortlist] = useState<Set<string>>(() => new Set());
  const [compareIds, setCompareIds] = useState<string[]>([]);
  const [busyCandidate, setBusyCandidate] = useState<string | null>(null);
  const [verificationOverrides, setVerificationOverrides] = useState<
    Record<string, CourseResearchFieldV1>
  >({});
  const [verificationSources, setVerificationSources] = useState<
    Record<string, CourseResearchCandidateV1["sources"]>
  >({});
  const [verificationAttestations, setVerificationAttestations] = useState<
    Record<string, string>
  >({});
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [previewFailed, setPreviewFailed] = useState(false);
  const [draftRestored, setDraftRestored] = useState(false);
  const [draftStorageReady, setDraftStorageReady] = useState(false);
  const [draftStorageUnavailable, setDraftStorageUnavailable] = useState(false);
  const [draftChatId, setDraftChatId] = useState<string | null>(null);
  const [proposal, setProposal] = useState<ProposalDisplay | null>(null);
  const [confirmationToken, setConfirmationToken] = useState<string | null>(
    null
  );
  const [confirming, setConfirming] = useState(false);
  const requestPending = useRef(false);
  const draftKey = catalogueViewerId
    ? JSON.stringify([
        "course-preparation-draft-v1",
        catalogueViewerId,
        projectId,
        task.taskId,
      ])
    : null;
  const loadCatalogue = catalogue.load;
  useEffect(() => {
    if (draftKey) {
      try {
        const draft = courseDraftSchema.safeParse(
          JSON.parse(localStorage.getItem(draftKey) ?? "null")
        );
        if (draft.success) {
          const saved = draft.data;
          setCandidateId(saved.candidateId);
          setDraftChatId(saved.chatId);
          setDestination(saved.destination);
          setIntendedIntake(saved.intendedIntake);
          setDraftRestored(true);
          if (saved.catalogue && saved.candidateId.startsWith("cricos:")) {
            loadCatalogue(saved.catalogue, 0, [
              saved.candidateId.slice("cricos:".length),
            ]).catch(() => undefined);
          } else {
            setShowEarlierScopes(true);
          }
        }
      } catch {
        setDraftStorageUnavailable(true);
      }
    }
    setDraftStorageReady(true);
  }, [draftKey, loadCatalogue]);

  const catalogueScope = catalogue.result?.scope;
  useEffect(() => {
    if (!draftKey || !draftStorageReady) {
      return;
    }
    try {
      if (candidateId) {
        if (candidateId.startsWith("cricos:") && !catalogueScope) {
          return;
        }
        localStorage.setItem(
          draftKey,
          JSON.stringify({
            candidateId,
            destination,
            intendedIntake,
            chatId: draftChatId,
            catalogue: candidateId.startsWith("cricos:")
              ? catalogueScope
              : undefined,
          })
        );
      } else {
        localStorage.removeItem(draftKey);
      }
    } catch {
      setDraftStorageUnavailable(true);
    }
  }, [
    candidateId,
    catalogueScope,
    destination,
    draftChatId,
    draftKey,
    draftStorageReady,
    intendedIntake,
  ]);
  const legacyScopeKey = courseResearchWorkspaceContextKey({
    chatId,
    projectId,
    task,
    researchAssistantMessageId: result?.assistantMessageId ?? null,
  });
  const scopeKey = catalogueViewerId
    ? projectActionProposalContextKey({ chatId, projectId, task })
    : legacyScopeKey;
  useEffect(() => {
    if (cataloguePreview && cataloguePreviewRef.current) {
      bringWorkspaceControlIntoView(cataloguePreviewRef.current);
      cataloguePreviewRef.current.focus({ preventScroll: true });
    }
  }, [cataloguePreview]);
  useEffect(() => {
    if (confirmationToken && previewRef.current) {
      bringWorkspaceControlIntoView(previewRef.current);
      previewRef.current.focus({ preventScroll: true });
    }
  }, [confirmationToken]);
  const scopeGeneration = useRef(0);
  const activeScopeKey = useRef(scopeKey);

  useLayoutEffect(() => {
    if (activeScopeKey.current !== scopeKey) {
      activeScopeKey.current = scopeKey;
      scopeGeneration.current += 1;
      setResearchView("all");
      setSubjectFilter("");
      if (!catalogueViewerId) {
        setCandidateId(null);
        setDestination("");
        setIntendedIntake(undefined);
      }
      setCataloguePreview(null);
      if (!catalogueViewerId) {
        setShortlist(new Set());
        setCompareIds([]);
      }
      setVerificationOverrides({});
      setVerificationSources({});
      setVerificationAttestations({});
      setProposal(null);
      setConfirmationToken(null);
      setBusyCandidate(null);
      setConfirming(false);
      setStatusMessage(null);
      setPreviewFailed(false);
      requestPending.current = false;
    }
    return () => {
      scopeGeneration.current += 1;
    };
  }, [scopeKey, catalogueViewerId]);

  const collectionBatches = useMemo(() => {
    if (!catalogueViewerId) {
      return result ? [result] : [];
    }
    const all = new Map(
      [
        ...(history?.chatId === chatId ? (history?.batches ?? []) : []),
        ...(batches ?? []),
      ]
        .filter(
          (batch) =>
            batch.chatId === chatId &&
            batch.taskId === task.taskId &&
            batch.projectId === projectId
        )
        .map((batch) => [batch.assistantMessageId, batch])
    );
    return Array.from(all.values())
      .sort((a, b) => a.observedAt.localeCompare(b.observedAt))
      .filter(
        (batch) =>
          showEarlierScopes ||
          batch.assistantMessageId === openedResultId ||
          batch.catalogueScopeKey === catalogue.result?.researchScope
      );
  }, [
    batches,
    catalogue.result?.researchScope,
    catalogueViewerId,
    chatId,
    history,
    openedResultId,
    projectId,
    result,
    showEarlierScopes,
    task.taskId,
  ]);
  const aiEntries = useMemo(
    () => courseBatchEntries(collectionBatches),
    [collectionBatches]
  );
  const batchByCandidate = useMemo(
    () =>
      new Map(aiEntries.map((entry) => [entry.candidate.candidateId, entry])),
    [aiEntries]
  );
  const visibleCatalogueId = useMemo(
    () => new Set(catalogue.result?.courses.map(({ id }) => id)),
    [catalogue.result]
  );
  const candidates = useMemo<DisplayCandidate[]>(
    () => [
      ...new Map(
        [
          ...(catalogue.result?.courses ?? []),
          ...(catalogue.result?.restored ?? []),
        ].map(
          (course) =>
            [
              course.id,
              {
                candidateId: `cricos:${course.id}`,
                institutionName: course.institution,
                courseTitle: course.title,
                catalogue: course,
              },
            ] as const
        )
      ).values(),
      ...aiEntries.map(({ candidate }) => ({
        ...candidate,
        sources: [
          ...candidate.sources,
          ...(verificationSources[candidate.candidateId] ?? []),
        ].filter(
          (source, index, entries) =>
            entries.findIndex((item) => item.sourceId === source.sourceId) ===
            index
        ),
        fields: candidate.fields.map(
          (entry) =>
            verificationOverrides[`${candidate.candidateId}:${entry.key}`] ??
            entry
        ),
      })),
    ],
    [aiEntries, catalogue.result, verificationOverrides, verificationSources]
  );
  const selectedCandidate = candidates.find(
    (candidate) => candidate.candidateId === candidateId
  );
  const selectedResearch =
    selectedCandidate &&
    !isCatalogueCard(selectedCandidate) &&
    draftChatId === chatId
      ? selectedCandidate
      : null;
  const resultId = result?.assistantMessageId;
  const isCurrentBatch = (batch: BoundCourseResearchResultV1 | undefined) =>
    Boolean(
      batch &&
        chatId &&
        batch.projectId === projectId &&
        batch.chatId === chatId &&
        batch.taskId === task.taskId &&
        batch.targetId === task.targetId &&
        courseResearchResultIsCurrent({ result: batch, task })
    );

  const hasCoursePicks = compareIds.length > 0 || shortlist.size > 0;
  const liveSelection = useMemo<CourseSelection | null>(() => {
    const ids = compareIds.length ? compareIds : [...shortlist];
    if (!catalogueViewerId) {
      return current && resultId && ids.length
        ? { assistantMessageId: resultId, candidateIds: ids.slice(0, 6) }
        : null;
    }
    const references: CourseReference[] = [];
    for (const id of ids.slice(0, 6)) {
      const candidate = candidates.find((item) => item.candidateId === id);
      if (!candidate) {
        continue;
      }
      if (isCatalogueCard(candidate) && catalogue.result) {
        references.push({ source: "catalogue", id: candidate.catalogue.id });
        continue;
      }
      const batch = batchByCandidate.get(id)?.batch;
      if (
        batch &&
        chatId === batch.chatId &&
        courseResearchResultIsCurrent({ result: batch, task })
      ) {
        references.push({
          source: "research",
          assistantMessageId: batch.assistantMessageId,
          candidateId: id,
        });
      }
    }
    if (ids.length > 6 || references.length !== ids.length) {
      return null;
    }
    return references.length || catalogue.result
      ? { collection: { catalogue: catalogue.result?.scope, references } }
      : null;
  }, [
    batchByCandidate,
    candidates,
    catalogue.result,
    catalogueViewerId,
    chatId,
    compareIds,
    current,
    resultId,
    shortlist,
    task,
  ]);

  useEffect(() => {
    onSelectionChange?.(liveSelection);
    return () => onSelectionChange?.(null);
  }, [liveSelection, onSelectionChange]);
  const candidateLabel = selectedCandidate
    ? [selectedCandidate.institutionName, selectedCandidate.courseTitle].join(
        " · "
      )
    : undefined;
  const validDestination =
    !exploratory ||
    destination === "new" ||
    schools.some((school) => school.id === destination);
  const phase = courseGuidePhase({
    current: current || Boolean(catalogue.result) || Boolean(selectedResearch),
    pending: confirming || busyCandidate !== null,
    preview: Boolean((proposal && confirmationToken) || cataloguePreview),
    candidate: Boolean(selectedCandidate),
    destination: validDestination,
    intakeReviewed: intendedIntake !== undefined,
    previewFailed,
  });
  useEffect(() => {
    if (resultId || (exploratory && (catalogueScope || candidateId))) {
      onGuideChange?.({
        resultId,
        scopeKey: legacyScopeKey,
        phase,
        candidateLabel,
      });
    } else {
      onGuideChange?.(null);
    }
  }, [
    candidateLabel,
    candidateId,
    catalogueScope,
    exploratory,
    legacyScopeKey,
    onGuideChange,
    phase,
    resultId,
  ]);
  const locations = [
    ...new Set(
      candidates
        .map((candidate) => fieldValue(candidate, "campus_location"))
        .filter((value): value is string => Boolean(value))
    ),
  ];
  const qualifications = [
    ...new Set(
      candidates
        .map((candidate) => fieldValue(candidate, "qualification"))
        .filter((value): value is string => Boolean(value))
    ),
  ];
  const visible = candidates.filter((candidate) => {
    if (
      isCatalogueCard(candidate) &&
      researchView === "all" &&
      !visibleCatalogueId.has(candidate.catalogue.id)
    ) {
      return false;
    }
    const query = textFilter.trim().toLocaleLowerCase();
    const matchesText =
      !query ||
      `${candidate.institutionName} ${candidate.courseTitle} ${isCatalogueCard(candidate) ? candidate.catalogue.courseCode : candidate.fields.map((item) => item.value ?? "").join(" ")}`
        .toLocaleLowerCase()
        .includes(query);
    const location = fieldValue(candidate, "campus_location");
    const qualification = fieldValue(candidate, "qualification");
    const matchesLocation =
      !locationFilter ||
      location === locationFilter ||
      (!location && includeUnknown);
    const matchesQualification =
      !qualificationFilter ||
      qualification === qualificationFilter ||
      (!qualification && includeUnknown);
    const subject = fieldValue(candidate, "subject_relationship");
    const matchesSubject =
      !subjectFilter ||
      subject === subjectFilter ||
      (!subject && includeUnknown);
    return (
      matchesText &&
      matchesLocation &&
      matchesQualification &&
      matchesSubject &&
      (researchView !== "favourites" || shortlist.has(candidate.candidateId))
    );
  });

  function toggleShortlist(candidateId: string) {
    setShortlist((existing) => {
      const next = new Set(existing);
      if (next.size >= 24 && !next.has(candidateId)) {
        return existing;
      }
      if (next.has(candidateId)) {
        next.delete(candidateId);
      } else {
        next.add(candidateId);
      }
      return next;
    });
  }

  function toggleCompare(candidateId: string) {
    if (compareIds.includes(candidateId)) {
      setCompareIds((existing) =>
        existing.filter((value) => value !== candidateId)
      );
      return;
    }
    if (compareIds.length >= 4) {
      setStatusMessage(
        isChinese
          ? "最多比较四个候选课程。"
          : "Compare up to four candidates at a time."
      );
      return;
    }
    setCompareIds((existing) => {
      return [...existing, candidateId];
    });
  }

  async function verifyField(
    candidate: CourseResearchCandidateV1,
    item: CourseResearchFieldV1
  ) {
    const sourceResult = batchByCandidate.get(candidate.candidateId)?.batch;
    if (
      requestPending.current ||
      !sourceResult ||
      !isCurrentBatch(sourceResult) ||
      !chatId ||
      !item.value ||
      item.sourceIds.length === 0
    ) {
      return;
    }
    const requestGeneration = scopeGeneration.current;
    setBusyCandidate(`${candidate.candidateId}:${item.key}`);
    setStatusMessage(null);
    try {
      const response = await fetch(
        `/api/projects/${projectId}/course-research/verify`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            chatId,
            selection: {
              schemaVersion: "phase15.active-step-selection.v1",
              projectId,
              taskId: task.taskId,
              workflowKind: task.workflowKind,
              definitionVersion: task.definitionVersion,
              stepKey: task.stepKey,
              targetKind: task.targetKind,
              targetId: task.targetId,
              sourceRevisions: task.sourceRevisions,
            },
            assistantMessageId: sourceResult.assistantMessageId,
            candidateId: candidate.candidateId,
            fieldKey: item.key,
          }),
        }
      );
      const body = (await response.json().catch(() => ({}))) as {
        field?: CourseResearchFieldV1;
        source?: CourseResearchCandidateV1["sources"][number];
        attestation?: string;
        error?: string;
        status?: string;
      };
      const verifiedField = courseResearchFieldV1Schema.safeParse(body.field);
      const verifiedSource = courseResearchSourceV1Schema.safeParse(
        body.source
      );
      if (scopeGeneration.current !== requestGeneration) {
        return;
      }
      if (
        !response.ok ||
        !verifiedField.success ||
        !verifiedSource.success ||
        !body.attestation
      ) {
        setStatusMessage(
          isChinese
            ? "当前来源没有通过已批准的独立核验流程。原研究结果仍保留。"
            : "No reviewed source manifest supports independent verification yet. The existing research result is retained."
        );
        return;
      }
      setVerificationOverrides((currentOverrides) => ({
        ...currentOverrides,
        [`${candidate.candidateId}:${item.key}`]: verifiedField.data,
      }));
      setVerificationSources((currentSources) => ({
        ...currentSources,
        [candidate.candidateId]: [
          ...(currentSources[candidate.candidateId] ?? []),
          verifiedSource.data,
        ].filter(
          (source, index, entries) =>
            entries.findIndex((entry) => entry.sourceId === source.sourceId) ===
            index
        ),
      }));
      setVerificationAttestations((current) => ({
        ...current,
        [`${candidate.candidateId}:${item.key}`]: body.attestation as string,
      }));
      setStatusMessage(
        isChinese
          ? "已更新该字段的核验状态。"
          : "Field verification state updated."
      );
    } catch {
      if (scopeGeneration.current === requestGeneration) {
        setStatusMessage(
          isChinese
            ? "核验暂不可用；原研究结果仍保留。"
            : "Verification is unavailable; the prior research result remains."
        );
      }
    } finally {
      if (scopeGeneration.current === requestGeneration) {
        setBusyCandidate(null);
      }
    }
  }

  function setCoursePreviewError(code: string) {
    setPreviewFailed(true);
    setStatusMessage(
      code === "same_origin_required"
        ? isChinese
          ? "此网站地址的预览请求被拒绝。请从您登录的网站重新进入项目，或联系支持。"
          : "The preview was rejected for this site address. Reopen the Project from the site where you signed in, or contact support."
        : code === "linked_matter_conflict"
          ? isChinese
            ? "该申请已关联其他事项。请选择新建申请。"
            : "This application is linked to another matter. Choose a new application."
          : [
                "active_step_selection_invalid",
                "active_step_selection_stale",
                "candidate_not_current_or_not_found",
                "target_revision_changed",
                "catalogue_snapshot_changed",
              ].includes(code)
            ? isChinese
              ? "项目或课程结果已更新。请刷新工作区并核对课程草稿。"
              : "The Project or course results have changed. Refresh the workspace and check the course draft."
            : isChinese
              ? "暂无法创建预览。课程草稿中的输入已保留。"
              : "A preview could not be created. Your course draft is still available."
    );
  }

  function clearDraft() {
    setCandidateId(null);
    setDestination("");
    setIntendedIntake(undefined);
    setDraftChatId(null);
    setDraftRestored(false);
    setPreviewFailed(false);
    setStatusMessage(null);
    setProposal(null);
    setConfirmationToken(null);
    setCataloguePreview(null);
    try {
      if (draftKey) {
        localStorage.removeItem(draftKey);
      }
    } catch {
      // The in-memory draft has already been cleared.
    }
  }

  function chooseCandidate(candidate: DisplayCandidate) {
    const fromCatalogue = isCatalogueCard(candidate);
    setCandidateId(candidate.candidateId);
    setDraftChatId(fromCatalogue ? null : chatId);
    if (fromCatalogue) {
      setDestination("new");
    }
    setDraftRestored(false);
    setPreviewFailed(false);
    setProposal(null);
    setConfirmationToken(null);
    setCataloguePreview(null);
    setStatusMessage(null);
    requestAnimationFrame(() => {
      if (formRef.current) {
        bringWorkspaceControlIntoView(formRef.current);
      }
    });
  }

  async function createSelectionPreview(candidate: CourseResearchCandidateV1) {
    const sourceResult = batchByCandidate.get(candidate.candidateId)?.batch;
    if (
      requestPending.current ||
      !sourceResult ||
      !isCurrentBatch(sourceResult) ||
      !chatId ||
      (exploratory && !destination)
    ) {
      return;
    }
    const requestGeneration = scopeGeneration.current;
    requestPending.current = true;
    setBusyCandidate(candidate.candidateId);
    setStatusMessage(null);
    setPreviewFailed(false);
    setProposal(null);
    setConfirmationToken(null);
    try {
      const response = await fetch(
        `/api/projects/${projectId}/action-proposals`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            ...courseResearchSelection({
              result: sourceResult,
              task,
              candidate,
            }),
            ...(exploratory
              ? {
                  destination:
                    destination === "new"
                      ? { kind: "new" }
                      : { kind: "existing", targetId: destination },
                }
              : {}),
            intendedIntake:
              intendedIntake === undefined
                ? undefined
                : intendedIntake.trim() || null,
            verificationAttestations: candidate.fields
              .flatMap((item) => {
                const attestation =
                  verificationAttestations[
                    `${candidate.candidateId}:${item.key}`
                  ];
                return attestation ? [attestation] : [];
              })
              .slice(0, 3),
          }),
        }
      );
      const body = await readJson(response);
      if (scopeGeneration.current !== requestGeneration) {
        return;
      }
      if (!response.ok || !body.display || !body.confirmationToken) {
        throw new Error(body.error ?? "proposal_unavailable");
      }
      setProposal(body.display);
      setConfirmationToken(body.confirmationToken);
    } catch (error) {
      if (scopeGeneration.current !== requestGeneration) {
        return;
      }
      const code =
        error instanceof Error ? error.message : "proposal_unavailable";
      setCoursePreviewError(code);
    } finally {
      if (scopeGeneration.current === requestGeneration) {
        requestPending.current = false;
        setBusyCandidate(null);
      }
    }
  }

  async function confirmSelection() {
    if (!confirmationToken || requestPending.current) {
      return;
    }
    const requestGeneration = scopeGeneration.current;
    requestPending.current = true;
    setConfirming(true);
    setStatusMessage(null);
    try {
      const response = await fetch(
        `/api/projects/${projectId}/action-proposals/confirm`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ confirmationToken }),
        }
      );
      const body = await response.json().catch(() => ({}));
      if (
        !response.ok ||
        body.status !== "applied" ||
        body.readback !== "verified" ||
        typeof body.targetId !== "string"
      ) {
        throw new Error("confirmation_failed");
      }
      if (scopeGeneration.current !== requestGeneration) {
        return;
      }
      clearDraft();
      setStatusMessage(
        isChinese
          ? "已保存并从业务服务重新读取。工作流正在刷新。"
          : "Saved and read back from the business service. Workflow state is refreshing."
      );
      onApplied(body.targetId);
    } catch {
      if (scopeGeneration.current === requestGeneration) {
        setStatusMessage(
          isChinese
            ? "未能确认保存结果。请先刷新并检查学校申请，再决定是否重新审核。"
            : "The save could not be verified. Refresh and check your applications before reviewing it again."
        );
      }
    } finally {
      if (scopeGeneration.current === requestGeneration) {
        requestPending.current = false;
        setConfirming(false);
      }
    }
  }

  async function submitCatalogueSearch(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const query = queryFromCatalogueForm(event.currentTarget);
    const pins = candidateId?.startsWith("cricos:")
      ? [candidateId.slice("cricos:".length)]
      : [];
    if (await catalogue.load({ query }, 0, pins)) {
      setResearchView("all");
      setTextFilter("");
      setSubjectFilter("");
      setLocationFilter("");
      setQualificationFilter("");
      setShowEarlierScopes(false);
      setShortlist(new Set());
      setCompareIds([]);
      setProposal(null);
      setConfirmationToken(null);
      setCataloguePreview(null);
    }
  }

  function cataloguePage(page: number) {
    if (!catalogue.result) {
      return;
    }
    const pins = [
      ...new Set([
        ...(candidateId ? [candidateId] : []),
        ...shortlist,
        ...compareIds,
      ]),
    ]
      .filter((key) => key.startsWith("cricos:"))
      .map((key) => key.slice("cricos:".length))
      .slice(0, 24);
    catalogue.load(catalogue.result.scope, page, pins).catch(() => undefined);
  }

  async function loadEarlierResearch() {
    if (!chatId || history?.chatId !== chatId || history.nextOffset === null) {
      return;
    }
    const offset = history.nextOffset;
    try {
      const earlier = await courseCatalogueRequest<{
        batches: BoundCourseResearchResultV1[];
        nextOffset: number | null;
      }>(projectId, { action: "batches", chatId, offset });
      setHistory((initial) =>
        initial?.chatId === chatId && initial.nextOffset === offset
          ? {
              chatId,
              batches: [...initial.batches, ...earlier.batches],
              nextOffset: earlier.nextOffset,
            }
          : initial
      );
    } catch {
      setHistoryError(true);
    }
  }

  async function cataloguePrepare(course: CatalogueMatch) {
    if (!catalogue.result || !exploratory || requestPending.current) {
      return;
    }
    const generation = scopeGeneration.current;
    requestPending.current = true;
    setPreviewFailed(false);
    setBusyCandidate(course.id);
    setStatusMessage(null);
    try {
      const preview = await courseCatalogueRequest<
        NonNullable<typeof cataloguePreview>
      >(projectId, {
        action: "preview",
        id: course.id,
        snapshot: catalogue.result.scope.snapshot,
        intendedIntake: intendedIntake?.trim() || null,
      });
      if (generation === scopeGeneration.current) {
        setCataloguePreview(preview);
      }
    } catch (error) {
      if (generation === scopeGeneration.current) {
        setCoursePreviewError(
          error instanceof Error ? error.message : "preview_unavailable"
        );
      }
    } finally {
      if (generation === scopeGeneration.current) {
        requestPending.current = false;
        setBusyCandidate(null);
      }
    }
  }

  async function confirmCataloguePreparation() {
    if (!cataloguePreview || requestPending.current) {
      return;
    }
    const generation = scopeGeneration.current;
    requestPending.current = true;
    setConfirming(true);
    try {
      const { targetId, readback } = await courseCatalogueRequest<{
        targetId: string;
        readback: string;
      }>(projectId, {
        action: "confirm",
        confirmationToken: cataloguePreview.confirmationToken,
      });
      if (readback !== "verified" || typeof targetId !== "string") {
        throw new Error("confirmation_failed");
      }
      if (generation === scopeGeneration.current) {
        clearDraft();
        onApplied(targetId);
      }
    } catch {
      if (generation === scopeGeneration.current) {
        setStatusMessage(
          isChinese
            ? "请刷新学校申请并检查保存状态。"
            : "Refresh the School Applications to check whether the draft was saved."
        );
      }
    } finally {
      if (generation === scopeGeneration.current) {
        requestPending.current = false;
        setConfirming(false);
      }
    }
  }

  if (!isCourseResearchScope(task)) {
    return null;
  }

  const comparison = compareIds.flatMap((id) =>
    candidates.filter((candidate) => candidate.candidateId === id)
  );
  const displayed = researchView === "compare" ? [] : visible;
  const hasFilters = Boolean(
    textFilter || locationFilter || qualificationFilter || subjectFilter
  );
  return (
    <section
      className="min-w-0 space-y-2.5"
      data-guidance-result={resultId}
      data-testid="course-research-workspace"
    >
      <h3 className="flex items-center gap-2 text-lg font-semibold leading-tight text-slate-950">
        <GraduationCap
          aria-hidden="true"
          className="size-5 shrink-0 text-blue-700"
        />
        {isChinese ? "学校与专业探索" : "School and course discovery"}
      </h3>
      {catalogueViewerId ? (
        <CourseCatalogueSearch
          catalogue={catalogue}
          locale={locale}
          onSearch={submitCatalogueSearch}
        />
      ) : null}
      {candidates.length > 0 || candidateId ? (
        <>
          <fieldset
            aria-label={isChinese ? "课程研究视图" : "Course research views"}
            className="sticky top-0 z-10 flex min-w-0 flex-wrap gap-x-1 border-b border-slate-200 bg-white"
          >
            {(["all", "favourites", "compare"] as const).map((view) => (
              <button
                aria-pressed={researchView === view}
                className={`min-h-9 border-b-2 px-2.5 text-xs font-semibold ${researchView === view ? "border-blue-700 text-blue-800" : "border-transparent text-slate-700 hover:bg-slate-50"}`}
                key={view}
                onClick={() => setResearchView(view)}
                type="button"
              >
                {view === "all"
                  ? (isChinese ? "全部结果" : "All results") +
                    ` (${(catalogue.result?.total ?? 0) + aiEntries.length})`
                  : view === "favourites"
                    ? (isChinese ? "我的收藏" : "My favourites") +
                      ` (${shortlist.size})`
                    : (isChinese ? "课程对比" : "Course comparison") +
                      ` (${compareIds.length})`}
              </button>
            ))}
          </fieldset>
          {aiEntries.some(({ batch }) => !isCurrentBatch(batch)) ? (
            <output className="block rounded-lg bg-amber-50 p-2 text-xs leading-5 text-amber-950">
              {isChinese
                ? "部分 AI 研究来自较早的目标版本。仍可查看和比较。"
                : "Some AI research comes from an earlier application version. You can still view and compare it."}
            </output>
          ) : null}
          {researchView !== "compare" ? (
            <details className="text-xs">
              <summary className="mb-1 inline-flex cursor-pointer items-center gap-1 rounded-md border border-slate-200 px-2 py-1 font-medium text-slate-700">
                <SlidersHorizontal aria-hidden="true" className="size-3.5" />
                {isChinese ? "筛选当前结果" : "Filter current results"}
                {hasFilters ? (
                  <span className="rounded-full bg-blue-50 px-1 text-blue-800">
                    {isChinese ? "已应用" : "Active"}
                  </span>
                ) : null}
              </summary>
              <fieldset
                className="relative grid gap-2 sm:grid-cols-2"
                data-testid="course-candidates"
              >
                <legend className="sr-only">
                  {isChinese ? "课程筛选" : "Course filters"}
                </legend>
                <label className="text-xs font-semibold text-slate-700 sm:col-span-2">
                  {isChinese
                    ? "筛选本次研究结果"
                    : "Filter these research results"}
                  <input
                    className="mt-1 min-h-9 w-full rounded-md border border-slate-300 px-2"
                    onChange={(event) => setTextFilter(event.target.value)}
                    value={textFilter}
                  />
                </label>
                <label className="text-xs text-slate-700">
                  {isChinese ? "地点" : "Location"}
                  <select
                    className="mt-1 min-h-9 w-full rounded-md border border-slate-300 px-2"
                    onChange={(event) => setLocationFilter(event.target.value)}
                    value={locationFilter}
                  >
                    <option value="">
                      {isChinese ? "所有地点" : "All locations"}
                    </option>
                    {locations.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-slate-700">
                  {isChinese ? "学历" : "Qualification"}
                  <select
                    className="mt-1 min-h-9 w-full rounded-md border border-slate-300 px-2"
                    onChange={(event) =>
                      setQualificationFilter(event.target.value)
                    }
                    value={qualificationFilter}
                  >
                    <option value="">
                      {isChinese ? "所有学历" : "All qualifications"}
                    </option>
                    {qualifications.map((value) => (
                      <option key={value} value={value}>
                        {value}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="text-xs text-slate-700">
                  {isChinese ? "专业方向" : "Subject"}
                  <select
                    className="mt-1 min-h-9 w-full rounded-md border border-slate-300 px-2"
                    onChange={(event) => setSubjectFilter(event.target.value)}
                    value={subjectFilter}
                  >
                    <option value="">
                      {isChinese ? "所有方向" : "All subjects"}
                    </option>
                    {Object.entries(RELATIONSHIPS)
                      .filter(([key]) =>
                        candidates.some(
                          (candidate) =>
                            fieldValue(candidate, "subject_relationship") ===
                            key
                        )
                      )
                      .map(([key, label]) => (
                        <option key={key} value={key}>
                          {isChinese ? label.zh : label.en}
                        </option>
                      ))}
                  </select>
                </label>
                <label className="flex items-end gap-2 pb-2 text-xs text-slate-700">
                  <input
                    checked={includeUnknown}
                    onChange={(event) =>
                      setIncludeUnknown(event.target.checked)
                    }
                    type="checkbox"
                  />
                  {isChinese
                    ? "筛选时包含未知值"
                    : "Include unknown values in filters"}
                </label>
              </fieldset>
            </details>
          ) : null}
          {researchView !== "compare" ? (
            <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-xs text-slate-600">
              <div className="font-semibold text-slate-800">
                {isChinese ? "发现的课程" : "Course results"}
                {catalogue.result ? (
                  <span className="ml-2 font-normal text-slate-500">
                    CRICOS · {catalogue.result.snapshotDate}
                  </span>
                ) : null}
              </div>
              <output
                data-testid={
                  catalogue.result ? "course-catalogue-count" : undefined
                }
              >
                {catalogue.result && researchView === "all" && !hasFilters
                  ? (isChinese
                      ? `目录结果 ${catalogue.result.total} 项`
                      : `${catalogue.result.total} catalogue matches`) +
                    (aiEntries.length
                      ? isChinese
                        ? ` · AI ${aiEntries.length} 项`
                        : ` · ${aiEntries.length} AI results`
                      : "")
                  : isChinese
                    ? `显示 ${displayed.length} 项`
                    : `Showing ${displayed.length} results`}
              </output>
            </div>
          ) : null}

          {researchView !== "compare" && displayed.length === 0 ? (
            <p className="text-xs text-slate-600">
              {isChinese
                ? "没有符合筛选条件的候选。"
                : "No candidates match these filters."}
            </p>
          ) : null}
          {statusMessage && !candidateId && catalogueViewerId ? (
            <output className="text-xs text-slate-700">{statusMessage}</output>
          ) : null}
          <div
            className="space-y-3"
            data-testid="course-result-choices"
            tabIndex={-1}
          >
            {displayed.map((candidate) => {
              const isShortlisted = shortlist.has(candidate.candidateId);
              const isCompared = compareIds.includes(candidate.candidateId);
              if (isCatalogueCard(candidate) && catalogue.result) {
                return (
                  <CatalogueCourseCard
                    compared={isCompared}
                    course={candidate.catalogue}
                    key={candidate.candidateId}
                    locale={locale}
                    onCompare={() => toggleCompare(candidate.candidateId)}
                    onPrepare={
                      exploratory ? () => chooseCandidate(candidate) : null
                    }
                    onShortlist={() => toggleShortlist(candidate.candidateId)}
                    prepareBusy={busyCandidate !== null || confirming}
                    searchLocation={catalogue.result.scope.query.location}
                    selectedForPreparation={
                      candidateId === candidate.candidateId
                    }
                    shortlisted={isShortlisted}
                    source={catalogue.result}
                  />
                );
              }
              if (isCatalogueCard(candidate)) {
                return null;
              }
              const entry = batchByCandidate.get(candidate.candidateId);
              const candidateCurrent = isCurrentBatch(entry?.batch);
              const linkedSource =
                candidate.sources.find(
                  (source) =>
                    source.association === "cited" &&
                    source.authority === "approved_institution_source" &&
                    candidate.identitySourceIds.includes(source.sourceId)
                ) ??
                candidate.sources.find(
                  (source) =>
                    source.association === "cited" &&
                    candidate.identitySourceIds.includes(source.sourceId)
                );
              const relationship =
                RELATIONSHIPS[
                  fieldValue(candidate, "subject_relationship") ?? ""
                ];
              const unknown = isChinese ? "待核实" : "Unverified";
              const evidenceLabel =
                candidate.identityEvidenceLevel === "official_source_referenced"
                  ? isChinese
                    ? "已引用官网"
                    : "Official source cited"
                  : isChinese
                    ? "AI 研究线索"
                    : "AI research lead";
              return (
                <CourseResultRow
                  badge={evidenceLabel}
                  compared={isCompared}
                  course={candidate.courseTitle}
                  facts={[
                    {
                      icon: Clock3,
                      label: isChinese ? "学制" : "Duration",
                      value: fieldValue(candidate, "duration") ?? unknown,
                    },
                    {
                      icon: MapPin,
                      label: isChinese ? "地点" : "Location",
                      value:
                        fieldValue(candidate, "campus_location") ?? unknown,
                    },
                    {
                      icon: Wallet,
                      label: isChinese ? "学费" : "Tuition",
                      value: comparisonFee(candidate)?.display ?? unknown,
                    },
                    {
                      icon: CalendarDays,
                      label: isChinese ? "入学" : "Intake",
                      value: fieldValue(candidate, "intake") ?? unknown,
                    },
                    {
                      icon: Languages,
                      label: isChinese ? "英语" : "English",
                      value:
                        fieldValue(candidate, "english_requirements") ??
                        unknown,
                    },
                  ]}
                  key={candidate.candidateId}
                  locale={locale}
                  onCompare={() => toggleCompare(candidate.candidateId)}
                  onShortlist={() => toggleShortlist(candidate.candidateId)}
                  preparation={
                    <button
                      aria-pressed={candidateId === candidate.candidateId}
                      className={courseRowLinkClass}
                      disabled={
                        !candidateCurrent ||
                        busyCandidate !== null ||
                        confirming ||
                        !chatId
                      }
                      onClick={() => chooseCandidate(candidate)}
                      type="button"
                    >
                      {candidateId === candidate.candidateId
                        ? isChinese
                          ? "已选择课程"
                          : "Course selected"
                        : isChinese
                          ? "选择此课程"
                          : "Choose this course"}
                    </button>
                  }
                  provider={candidate.institutionName}
                  shortlisted={isShortlisted}
                  subtitle={
                    relationship
                      ? isChinese
                        ? relationship.zh
                        : relationship.en
                      : fieldValue(candidate, "qualification")
                  }
                  testId="course-candidate-card"
                >
                  <p className="text-xs text-slate-600">
                    {candidate.identityEvidenceLevel ===
                    "official_source_referenced"
                      ? isChinese
                        ? "引用官方来源；课程身份未经独立核验"
                        : "Official source cited; course identity not independently verified"
                      : isChinese
                        ? "AI 研究线索；未经核验"
                        : "AI research lead; unverified"}
                  </p>
                  {linkedSource ? (
                    <a
                      className="mt-2 inline-flex min-h-8 items-center rounded-md bg-blue-50 px-2 text-xs font-semibold text-blue-950 underline"
                      href={linkedSource.url}
                      rel="noreferrer"
                      target="_blank"
                    >
                      {linkedSource.authority === "approved_institution_source"
                        ? isChinese
                          ? "学校官方课程详情"
                          : "Official course details"
                        : isChinese
                          ? "查看引用的课程来源"
                          : "Open cited course source"}
                    </a>
                  ) : null}
                  <dl className="mt-2 grid grid-cols-[minmax(7rem,0.8fr)_minmax(0,1.2fr)] gap-x-2 gap-y-1.5 text-xs">
                    {candidate.fields
                      .filter((item) => item.key !== "subject_relationship")
                      .map((item) => (
                        <div className="contents" key={item.key}>
                          <dt className="break-words text-slate-500">
                            {FIELD_LABELS[item.key]?.[
                              isChinese ? "zh" : "en"
                            ] ?? item.key}
                          </dt>
                          <dd className="min-w-0 break-words text-slate-800">
                            {valueWithEvidence(item, isChinese)}
                            {item.applicabilityNote ? (
                              <span className="block text-[10px] text-slate-500">
                                {item.applicabilityNote}
                              </span>
                            ) : null}
                            {item.value &&
                            fieldVerificationSource(candidate, item) &&
                            item.evidenceLevel !==
                              "independently_verified_field" ? (
                              <button
                                className="mt-1 block text-[10px] font-semibold text-blue-800 underline disabled:opacity-50"
                                disabled={Boolean(busyCandidate)}
                                onClick={async () => {
                                  await verifyField(candidate, item);
                                }}
                                type="button"
                              >
                                {isChinese
                                  ? "尝试独立核验此字段"
                                  : "Try independent field verification"}
                              </button>
                            ) : null}
                          </dd>
                        </div>
                      ))}
                  </dl>
                  <details className="mt-3 rounded-lg bg-slate-50 px-2.5 py-2">
                    <summary className="cursor-pointer text-xs font-semibold text-slate-700">
                      {isChinese ? "来源与限制" : "Sources and limitations"}
                    </summary>
                    <ul className="mt-2 space-y-2 text-xs">
                      {candidate.sources.map((source) => (
                        <li className="break-all" key={source.sourceId}>
                          <a
                            className="font-medium text-blue-800 underline"
                            href={source.url}
                            rel="noreferrer"
                            target="_blank"
                          >
                            {source.title}
                          </a>
                          <span className="block text-[10px] text-slate-600">
                            {source.authority === "unverified_source"
                              ? isChinese
                                ? "来源身份未确认"
                                : "Source identity not established"
                              : source.association === "cited"
                                ? isChinese
                                  ? "本次回答中实际引用"
                                  : "Cited in this response"
                                : isChinese
                                  ? "本次响应观察到，未形成字段引用"
                                  : "Observed in this response; not tied to a field citation"}
                            {" · "}
                            {isChinese ? "当前性未知" : "Currentness unknown"}
                          </span>
                          {source.authority !== "approved_institution_source" ||
                          !source.manifestId ? (
                            <span className="block text-[10px] text-slate-500">
                              {isChinese
                                ? "该来源目前没有已审核的独立核验清单。"
                                : "No reviewed independent-verification manifest is available for this source."}
                            </span>
                          ) : null}
                        </li>
                      ))}
                      {candidate.sources.length === 0 ? (
                        <li className="text-slate-600">
                          {isChinese
                            ? "没有已绑定的来源链接。"
                            : "No source link was bound to this candidate."}
                        </li>
                      ) : null}
                      {candidate.limitations.map((limitation) => (
                        <li className="text-slate-600" key={limitation}>
                          {limitation}
                        </li>
                      ))}
                      {entry?.dates.map((date) => (
                        <li className="text-slate-600" key={date}>
                          {isChinese ? "研究日期" : "Research date"} ·{" "}
                          {new Date(date).toLocaleString(locale)}
                        </li>
                      ))}
                      {(entry?.batch.limitations ?? []).map((limitation) => (
                        <li className="text-slate-600" key={limitation}>
                          {limitation}
                        </li>
                      ))}
                    </ul>
                  </details>
                </CourseResultRow>
              );
            })}
          </div>

          {catalogue.result &&
          researchView === "all" &&
          catalogue.result.total > catalogue.result.pageSize ? (
            <nav
              aria-label={isChinese ? "目录分页" : "Catalogue pages"}
              className="flex gap-2 text-xs"
            >
              <button
                className="rounded border px-2 py-1.5 disabled:opacity-40"
                disabled={catalogue.busy || catalogue.page === 0}
                onClick={() => cataloguePage(catalogue.page - 1)}
                type="button"
              >
                {isChinese ? "上一页" : "Previous page"}
              </button>
              <button
                className="rounded border px-2 py-1.5 disabled:opacity-40"
                disabled={
                  catalogue.busy ||
                  (catalogue.page + 1) * catalogue.result.pageSize >=
                    catalogue.result.total
                }
                onClick={() => cataloguePage(catalogue.page + 1)}
                type="button"
              >
                {isChinese ? "下一页" : "Next page"}
              </button>
            </nav>
          ) : null}

          {researchView === "compare" && comparison.length < 2 ? (
            <p className="text-xs text-slate-600">
              {isChinese
                ? "请在结果中选至少两门课程。"
                : "Select at least two courses from the results to compare them."}
            </p>
          ) : null}
          {researchView === "compare" && comparison.length >= 2 ? (
            <section
              className="min-w-0 overflow-x-auto rounded-lg border border-slate-200 p-2"
              data-testid="course-comparison"
            >
              <h4 className="mb-2 text-xs font-semibold text-slate-900">
                {isChinese ? "课程对比" : "Course comparison"}
              </h4>
              <table className="w-full min-w-[34rem] border-collapse text-left text-xs">
                <thead>
                  <tr>
                    <th className="p-2">{isChinese ? "字段" : "Field"}</th>
                    {comparison.map((candidate) => (
                      <th className="p-2 align-top" key={candidate.candidateId}>
                        {candidate.courseTitle}
                        <span className="block font-normal">
                          {candidate.institutionName}
                        </span>
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      "qualification",
                      "campus_location",
                      "duration",
                      "intake",
                      "tuition_amount",
                      "entry_requirements_summary",
                    ] as const
                  ).map((key) => (
                    <tr className="border-t border-slate-200" key={key}>
                      <th className="p-2 font-medium">
                        {FIELD_LABELS[key]?.[isChinese ? "zh" : "en"]}
                      </th>
                      {comparison.map((candidate) => {
                        if (isCatalogueCard(candidate)) {
                          const course = candidate.catalogue;
                          const display =
                            key === "tuition_amount"
                              ? `${catalogueAmount(course.tuition, locale)} · ${isChinese ? "全课程学费" : "whole-course tuition"}`
                              : key === "duration" && course.weeks
                                ? `${course.weeks} ${isChinese ? "周" : "weeks"}`
                                : (fieldValue(candidate, key) ??
                                  (isChinese ? "未知" : "Unknown"));
                          return (
                            <td
                              className="max-w-48 p-2 align-top break-words"
                              key={candidate.candidateId}
                            >
                              {display}
                            </td>
                          );
                        }
                        const item = field(candidate, key);
                        const fee =
                          key === "tuition_amount"
                            ? comparisonFee(candidate)
                            : null;
                        return (
                          <td
                            className="max-w-48 p-2 align-top break-words"
                            key={candidate.candidateId}
                          >
                            {fee
                              ? `${fee.display || "Unknown"} · ${fee.evidence === "independently_verified_field" ? (isChinese ? "独立核验" : "independently verified") : fee.evidence === "official_source_referenced" ? (isChinese ? "引用官方来源，未独立核验" : "official source cited; not independently verified") : (isChinese ? "AI 线索" : "AI lead")}`
                              : valueWithEvidence(item, isChinese)}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
              <p className="mt-2 text-[10px] leading-4 text-slate-500">
                {isChinese
                  ? "不同币种、费用周期或课程期间的费用不可直接等同；此表不折算或排序。"
                  : "Fees with different currencies, fee bases or program periods are not equivalent. Values are not converted or ranked."}
              </p>
            </section>
          ) : null}
          {candidateId || current ? (
            <fieldset
              className="grid gap-2 rounded-lg border border-slate-200 p-3"
              ref={formRef}
            >
              <legend className="text-xs font-semibold">
                {isChinese ? "课程选择草稿" : "Course selection draft"}
              </legend>
              <p
                className="text-xs text-slate-600"
                data-testid="course-draft-status"
              >
                {draftStorageUnavailable
                  ? isChinese
                    ? "此浏览器无法保留草稿。离开前请确认保存。"
                    : "This browser cannot keep this draft. Confirm and save before leaving."
                  : draftRestored
                    ? isChinese
                      ? "已从此浏览器恢复未保存的草稿。请核对课程和保存位置。"
                      : "Unconfirmed draft recovered from this browser. Check the course and destination."
                    : isChinese
                      ? "确认前，这只是此浏览器上的草稿。"
                      : "This is a draft on this browser until you confirm and save."}
              </p>
              {candidateId && !selectedCandidate ? (
                <output className="text-xs text-amber-800">
                  {isChinese
                    ? "正在核对已选择的课程。如仍不可用，请重新选择。"
                    : "Checking the draft course. Choose it again if it remains unavailable."}
                </output>
              ) : null}
              {exploratory ? (
                <label className="grid gap-1 text-xs">
                  {isChinese ? "保存到" : "Save to"}
                  <select
                    className="min-h-9 rounded border px-2"
                    data-testid="course-save-destination"
                    disabled={
                      busyCandidate !== null ||
                      confirming ||
                      Boolean(
                        selectedCandidate && isCatalogueCard(selectedCandidate)
                      )
                    }
                    onChange={(event) => {
                      setDestination(event.target.value);
                      setPreviewFailed(false);
                      setProposal(null);
                      setConfirmationToken(null);
                    }}
                    value={destination}
                  >
                    <option value="">
                      {isChinese ? "请选择目标" : "Choose a destination"}
                    </option>
                    <option value="new">
                      {isChinese ? "新建学校申请" : "New School Application"}
                    </option>
                    {schools.map((school) => (
                      <option key={school.id} value={school.id}>
                        {school.label}
                      </option>
                    ))}
                  </select>
                </label>
              ) : null}
              <label className="grid gap-1 text-xs" data-testid="course-intake">
                {isChinese
                  ? "您计划的入学时间（可选）"
                  : "Your intended intake (optional)"}
                <input
                  className="min-h-9 rounded border px-2"
                  disabled={busyCandidate !== null || confirming}
                  maxLength={120}
                  onChange={(event) => {
                    setIntendedIntake(event.target.value);
                    setCataloguePreview(null);
                    setPreviewFailed(false);
                    setProposal(null);
                    setConfirmationToken(null);
                  }}
                  value={intendedIntake ?? ""}
                />
              </label>
              <button
                className="justify-self-start rounded-md border px-2 py-1.5 text-xs font-semibold"
                disabled={busyCandidate !== null || confirming}
                onClick={() => {
                  setIntendedIntake("");
                  setCataloguePreview(null);
                  setPreviewFailed(false);
                  setProposal(null);
                  setConfirmationToken(null);
                }}
                type="button"
              >
                {isChinese ? "暂不确定入学时间" : "Leave intake unresolved"}
              </button>
              <output className="block text-sm font-medium">
                {candidateLabel ??
                  (isChinese ? "尚未选择课程" : "No course selected")}
              </output>
              <button
                className="min-h-9 justify-self-start rounded-md bg-blue-900 px-3 text-sm font-semibold text-white disabled:opacity-50"
                data-testid="course-preview-action"
                disabled={
                  !(selectedCandidate && isCatalogueCard(selectedCandidate)
                    ? catalogueScope && exploratory
                    : selectedResearch &&
                      isCurrentBatch(
                        batchByCandidate.get(selectedResearch.candidateId)
                          ?.batch
                      )) ||
                  !validDestination ||
                  intendedIntake === undefined ||
                  busyCandidate !== null ||
                  confirming
                }
                onClick={() => {
                  if (selectedCandidate && isCatalogueCard(selectedCandidate)) {
                    cataloguePrepare(selectedCandidate.catalogue).catch(
                      () => undefined
                    );
                  } else if (selectedResearch) {
                    createSelectionPreview(selectedResearch).catch(
                      () => undefined
                    );
                  }
                }}
                type="button"
              >
                {isChinese ? "预览申请修改" : "Preview application changes"}
              </button>
              {statusMessage ? (
                <output className="text-xs text-amber-900">
                  {statusMessage}
                </output>
              ) : null}
              <div className="flex flex-wrap gap-3 text-xs">
                {previewFailed && onRefresh ? (
                  <button
                    className="text-blue-800 underline"
                    onClick={onRefresh}
                    type="button"
                  >
                    {isChinese ? "刷新工作区" : "Refresh workspace"}
                  </button>
                ) : null}
                {candidateId ? (
                  <button
                    className="text-blue-800 underline disabled:opacity-50"
                    disabled={confirming || busyCandidate !== null}
                    onClick={clearDraft}
                    type="button"
                  >
                    {isChinese ? "丢弃草稿" : "Discard draft"}
                  </button>
                ) : null}
              </div>
              <p className="text-xs text-slate-600">
                {isChinese
                  ? "研究显示的时间仅供参考。更换学校或课程时，如未填写计划，入学时间将留待确认。"
                  : "Research dates are for comparison. When you change school or course, leave this blank if you want to decide the intake later."}
              </p>
            </fieldset>
          ) : null}
          {statusMessage && !candidateId && !catalogueViewerId ? (
            <output className="block rounded-lg bg-slate-50 p-2 text-xs leading-5 text-slate-700">
              {statusMessage}
            </output>
          ) : null}
          {cataloguePreview ? (
            <section
              className="rounded-lg border border-blue-300 p-3 text-sm"
              data-testid="course-selection-preview"
              ref={cataloguePreviewRef}
              tabIndex={-1}
            >
              <h4 className="font-semibold">
                {isChinese
                  ? "审核新学校申请草稿"
                  : "Review new School Application draft"}
              </h4>
              <p>
                {cataloguePreview.course.institution} ·{" "}
                {cataloguePreview.course.title}
              </p>
              <p className="text-xs">
                CRICOS {cataloguePreview.course.courseCode} ·{" "}
                {cataloguePreview.snapshotDate}
              </p>
              <p className="text-xs" data-testid="catalogue-preview-intake">
                {isChinese ? "计划入学时间" : "Intended intake"} ·{" "}
                {cataloguePreview.intendedIntake ??
                  (isChinese ? "暂不确定" : "Unresolved")}
              </p>
              <p className="text-xs">
                {isChinese
                  ? "将作为客户确认的草稿保存。"
                  : "This saves a customer-confirmed draft for preparation."}
              </p>
              <div className="mt-2 flex gap-2">
                <button
                  className="rounded border px-2.5 py-1.5"
                  disabled={confirming}
                  onClick={() => setCataloguePreview(null)}
                  type="button"
                >
                  {isChinese ? "取消" : "Cancel"}
                </button>
                <button
                  className="rounded bg-blue-800 px-2.5 py-1.5 text-white disabled:opacity-50"
                  disabled={confirming}
                  onClick={confirmCataloguePreparation}
                  type="button"
                >
                  {isChinese ? "确认并保存" : "Confirm and save"}
                </button>
              </div>
            </section>
          ) : null}
          {proposal && confirmationToken ? (
            <section
              className="space-y-2 rounded-xl border-2 border-blue-700 bg-blue-50 p-3"
              data-testid="course-selection-preview"
              ref={previewRef}
              tabIndex={-1}
            >
              <h4 className="text-sm font-semibold text-slate-950">
                {isChinese ? "审核课程修改" : "Review course change"}
              </h4>
              <p className="text-xs font-semibold">{proposal.targetLabel}</p>
              <dl className="space-y-2 text-xs">
                {proposal.changes.map((change) => (
                  <div
                    className="grid grid-cols-[6rem_minmax(0,1fr)] gap-2 border-t border-blue-100 pt-2"
                    key={change.field}
                  >
                    <dt className="font-medium text-slate-600">
                      {change.field}
                    </dt>
                    <dd className="break-words">
                      {change.oldValue ?? (isChinese ? "未知" : "Unknown")} →{" "}
                      {change.proposedValue ?? (isChinese ? "未知" : "Unknown")}
                    </dd>
                  </div>
                ))}
              </dl>
              <p className="text-xs leading-5 text-slate-700">
                {proposal.evidenceLabel}
              </p>
              {proposal.limitations.map((item) => (
                <p className="text-xs leading-5 text-amber-950" key={item}>
                  {item}
                </p>
              ))}
              <p className="text-xs leading-5 text-slate-700">
                {proposal.packageNote}
              </p>
              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  className="min-h-10 rounded-lg border border-slate-400 bg-white px-3 text-xs font-semibold"
                  disabled={confirming}
                  onClick={() => {
                    setProposal(null);
                    setConfirmationToken(null);
                  }}
                  type="button"
                >
                  {isChinese ? "取消" : "Cancel"}
                </button>
                <button
                  className="min-h-10 rounded-lg bg-blue-800 px-3 text-xs font-semibold text-white disabled:opacity-50"
                  disabled={confirming}
                  onClick={async () => {
                    await confirmSelection();
                  }}
                  type="button"
                >
                  {confirming
                    ? isChinese
                      ? "正在保存…"
                      : "Saving…"
                    : isChinese
                      ? "确认并保存"
                      : "Confirm and save"}
                </button>
              </div>
            </section>
          ) : null}
          {shortlist.size > 0 ? (
            <p
              className="text-[10px] text-slate-500"
              data-testid="course-shortlist-count"
            >
              {isChinese
                ? `本次工作区收藏：${shortlist.size} 项（仅保留在当前页面）`
                : `Shortlisted in this workspace: ${shortlist.size} (session only)`}
            </p>
          ) : null}
        </>
      ) : (
        <div
          className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-xs leading-5 text-slate-600"
          data-testid="course-research-empty"
        >
          {catalogue.result && catalogue.result.total === 0
            ? isChinese
              ? "没有符合条件的课程。请调整搜索条件。"
              : "No catalogue courses match. Adjust your search filters."
            : isChinese
              ? {
                  not_started: "尚无可比较的课程。可以从上方开始研究。",
                  not_performed:
                    "本轮没有进行课程研究。可以在上方填写公开课程条件。",
                  completed_without_candidates:
                    "课程研究已完成，但没有找到适合的具体课程候选。需要时可调整条件后再次研究。",
                  structured_result_unavailable:
                    "答复已保留，但本轮无法生成可比较的课程卡片。您可查阅对话中的来源，或手动创建已选课程的学校申请。",
                  historical_results_stale:
                    "这些候选基于较早的任务版本。请重新研究后再使用。",
                }[emptyState]
              : {
                  not_started:
                    "No courses to compare yet. Start a search above.",
                  not_performed:
                    "This turn did not include course research. Enter public course criteria above to search.",
                  completed_without_candidates:
                    "Research completed, but no suitable concrete course candidates were returned. Refine the criteria if needed.",
                  structured_result_unavailable:
                    "The answer was saved, but course cards could not be prepared. Review its sources in the conversation, or manually start a School Application for a course you choose.",
                  historical_results_stale:
                    "The application information has changed since these candidates were generated. Run the research again before relying on them.",
                }[emptyState]}
          {(onRefine || (catalogueViewerId && onResearch)) &&
          emptyState !== "not_started" &&
          emptyState !== "not_performed" ? (
            <button
              className="mt-2 block rounded-md border border-blue-200 bg-white px-2.5 py-1.5 font-semibold text-blue-800"
              onClick={onRefine ?? (() => setShowAiSearch(true))}
              type="button"
            >
              {isChinese ? "调整条件，重新研究" : "Refine the research"}
            </button>
          ) : null}
        </div>
      )}
      {catalogue.result && candidates.length === 0 ? (
        <output
          className="block text-xs text-slate-600"
          data-testid="course-catalogue-count"
        >
          {isChinese ? "目录结果 0 项" : "0 catalogue matches"}
        </output>
      ) : null}
      {catalogueViewerId ? (
        <div className="space-y-2 rounded-lg border border-slate-200 bg-slate-50 p-2.5">
          <div className="flex flex-wrap gap-1.5 text-xs">
            {onResearch ? (
              <button
                aria-expanded={showAiSearch}
                className="rounded-md border border-blue-200 px-2.5 py-2 font-semibold text-blue-950"
                onClick={() => setShowAiSearch((open) => !open)}
                type="button"
              >
                {aiEntries.length
                  ? isChinese
                    ? "用 AI 继续研究"
                    : "Find more with AI"
                  : isChinese
                    ? "用 AI 研究"
                    : "Research with AI"}
              </button>
            ) : null}
            {catalogue.result && onAnalyzeQuery ? (
              <button
                className="rounded-md border px-2.5 py-2"
                disabled={researchBusy}
                onClick={() =>
                  onAnalyzeQuery({
                    collection: {
                      catalogue: catalogue.result?.scope,
                      references: [],
                    },
                  })
                }
                type="button"
              >
                {isChinese
                  ? "用 AI 分析全部目录匹配项"
                  : "Ask AI about all catalogue matches"}
              </button>
            ) : null}
            {batches?.some(
              (batch) =>
                batch.catalogueScopeKey !== catalogue.result?.researchScope
            ) ? (
              <button
                aria-pressed={showEarlierScopes}
                className="rounded-md border px-2.5 py-2"
                onClick={() => setShowEarlierScopes((open) => !open)}
                type="button"
              >
                {isChinese ? "其他范围的研究" : "Research from other searches"}
              </button>
            ) : null}
            {history?.chatId === chatId && history?.nextOffset != null ? (
              <button
                className="rounded-md border px-2.5 py-2"
                onClick={loadEarlierResearch}
                type="button"
              >
                {isChinese ? "读取更早研究" : "Load earlier research"}
              </button>
            ) : null}
          </div>
          {historyError ? (
            <p className="text-xs text-amber-900">
              {isChinese
                ? "部分历史研究暂不可用。"
                : "Some saved research is temporarily unavailable."}
            </p>
          ) : null}
          {hasCoursePicks && !liveSelection ? (
            <p className="text-xs text-amber-900">
              {isChinese
                ? "请选择当前结果中的最多六门课程，或分析完整目录。"
                : "Choose up to six current courses for AI comparison, or ask about all catalogue matches."}
            </p>
          ) : null}
          {showAiSearch && onResearch ? (
            <CourseDiscoveryForm
              busy={researchBusy}
              locale={locale}
              onSearch={(question) => onResearch(question, liveSelection)}
            />
          ) : null}
        </div>
      ) : null}
      {compareIds.length || (liveSelection && onAnalyze && shortlist.size) ? (
        <div className="sticky bottom-0 z-10 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-blue-200 bg-blue-50 px-2.5 py-1.5 text-xs text-blue-900 shadow-sm">
          {compareIds.length ? (
            <button
              className="inline-flex min-h-7 items-center gap-1 font-semibold hover:underline"
              onClick={() => setResearchView("compare")}
              type="button"
            >
              <Scale aria-hidden="true" className="size-4" />
              {isChinese
                ? `已加入对比 ${compareIds.length} 门课程`
                : `Compare ${compareIds.length} courses`}
              <ChevronRight aria-hidden="true" className="size-3.5" />
            </button>
          ) : null}
          {liveSelection &&
          onAnalyze &&
          (compareIds.length || shortlist.size) ? (
            <button
              className="min-h-7 rounded-md border border-blue-300 bg-white px-2 text-xs font-semibold text-blue-900 disabled:opacity-50"
              data-testid="course-analyze-selection"
              disabled={researchBusy}
              onClick={() => onAnalyze(liveSelection)}
              type="button"
            >
              {isChinese
                ? "让 AI 分析所选课程"
                : "Ask AI to compare selected courses"}
            </button>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}
