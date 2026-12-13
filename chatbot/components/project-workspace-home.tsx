"use client";

import { FolderLock } from "lucide-react";
import { useCallback, useState } from "react";
import type { Student500WorkspaceStep } from "@/lib/projects/stage-keys";
import type { SiteLocale } from "@/lib/site-locale";
import type {
  ProjectArtifactReference,
  ProjectArtifactsSummary,
} from "@/lib/workspace/project-artifacts";
import { projectDisplayLabel } from "@/lib/workspace/project-entry";
import type { ProjectFactsView } from "@/lib/workspace/project-facts-view";
import type {
  BusinessSave,
  GuidanceDestination,
  MaterialProgress,
} from "@/lib/workspace/project-guidance";
import {
  PROJECT_WORKSPACE_VIEWS,
  type ProjectWorkspaceView,
} from "@/lib/workspace/project-workspace-view";
import type { WorkspaceCopy } from "@/lib/workspace-copy";
import { ProjectDocumentsCenter } from "./project-documents-center";
import { ProjectDocumentsPanel } from "./project-documents-panel";
import { ProjectFactsPanel } from "./project-facts-panel";
import { ProjectGuidedJourney } from "./project-guided-journey";
import { ProjectReviewPanel } from "./project-review-panel";
import { SchoolAdmissionsWorkflowPanel } from "./school-admissions-workflow-panel";
import { SchoolApplicationsPanel } from "./school-applications-panel";
import { Student500Panel } from "./student-500-panel";

type ProjectHomeCopy = WorkspaceCopy["projectEntry"];

const TAB_LABEL_KEYS = {
  home: "projectHomeTab",
  applications: "projectSchoolApplicationsTab",
  admissions: "projectSchoolAdmissionsTab",
  student500: "projectStudent500Tab",
  documents: "projectDocumentsTab",
  review: "projectReviewTab",
} as const satisfies Record<ProjectWorkspaceView, keyof ProjectHomeCopy>;

/**
 * The main-content Project home shown when a Project is selected and no Project
 * Chat is open. It replaces the former neutral placeholder and gives the M5
 * panels the width they need; the left rail keeps only navigation.
 *
 * Every section reuses the existing authorized panels, so draft/version/
 * archived/error/permission semantics stay exactly as the M5 APIs define them.
 * Nothing here invents stage progress, Offer, CoE or approval states.
 */
export function ProjectWorkspaceHome({
  copy,
  locale,
  project,
  view,
  onSelectView,
  navigationBusy = false,
  temporaryGuestProject = false,
  schoolPreparationRestricted = false,
  schoolApplicationsEnabled = false,
  schoolApplicationsCopy,
  schoolAdmissionsEnabled = false,
  schoolAdmissionsCopy,
  student500Enabled = false,
  student500Copy,
  projectDocumentsEnabled = false,
  projectFactsEnabled = false,
  projectReviewEnabled = false,
  projectReviewCopy,
  summaryState = "ready",
  onReturnToPreviousView,
  returnToPreviousViewLabel,
  onOpenArtifactOwner,
  artifacts = null,
  presentation = "full",
  initialTarget,
  onBusinessChanged,
  onBusinessDirtyChange,
  onBusinessTargetChange,
  onBusinessSaved,
  linkedSchoolToPrepare,
  onMaterialProgress,
  onMaterialNavigate,
  returnToMaterialOrigin,
  documentReviewVersionId,
  materialSelection,
  customerStatements,
  student500Step,
  onOpenStudentTask,
}: {
  copy: ProjectHomeCopy;
  locale: string;
  project: {
    id: string;
    /** Phase 14: null keeps the legacy localized date + short-ID label. */
    displayName: string | null;
    createdAt: string;
    revision: number;
    status: string;
  };
  view: ProjectWorkspaceView;
  onSelectView: (view: ProjectWorkspaceView) => void;
  /**
   * Mirrors the workspace navigation-busy contract: while a turn or a
   * conversation load is running, section changes are not offered.
   */
  navigationBusy?: boolean;
  temporaryGuestProject?: boolean;
  schoolPreparationRestricted?: boolean;
  schoolApplicationsEnabled?: boolean;
  schoolApplicationsCopy: WorkspaceCopy["schoolApplications"];
  schoolAdmissionsEnabled?: boolean;
  schoolAdmissionsCopy: WorkspaceCopy["schoolAdmissions"];
  /** Phase 13 M6.1 Student 500 preparation: capability + eligibility. */
  student500Enabled?: boolean;
  student500Copy: WorkspaceCopy["student500"];
  /** Remains false until the separate document privacy/scan gates open. */
  projectDocumentsEnabled?: boolean;
  /** Phase 14-B: Project basic information (candidate facts + AI-use authorization). */
  projectFactsEnabled?: boolean;
  /** Phase 13 M9-B exact-version review surface (server keeps the real gate). */
  projectReviewEnabled?: boolean;
  projectReviewCopy: WorkspaceCopy["projectReview"];
  summaryState?: "idle" | "loading" | "ready" | "failed";
  /**
   * Phase 13 M9-A R1-04: the document centre returns to the view the customer came
   * from. No document→step association is claimed, because none is authorized.
   */
  onReturnToPreviousView?: () => void;
  returnToPreviousViewLabel?: string;
  /** Navigation into the workspace view that owns a generated artifact. */
  onOpenArtifactOwner?: (
    view: ProjectWorkspaceView,
    target?: {
      targetId: string | null;
      kind: string;
      referenceId: string;
    }
  ) => void;
  /** Metadata-only generated-artifact references (R1-05). */
  artifacts?: ProjectArtifactsSummary | null;
  /** Project sections can also render inside the M3-E1 Task region. */
  presentation?: "full" | "section";
  initialTarget?: {
    kind:
      | "school_application"
      | "school_admission_case"
      | "student500_application";
    id: string;
  } | null;
  onBusinessChanged?: () => void;
  onBusinessDirtyChange?: (dirty: boolean) => void;
  onBusinessTargetChange?: (
    kind: BusinessSave["kind"],
    id: string | null
  ) => boolean | undefined;
  onBusinessSaved?: (save: BusinessSave) => void;
  linkedSchoolToPrepare?: string;
  onMaterialProgress?: (progress: MaterialProgress | null) => void;
  onMaterialNavigate?: (destination: GuidanceDestination) => void;
  returnToMaterialOrigin?: GuidanceDestination;
  documentReviewVersionId?: string;
  customerStatements?: readonly { id: string; text: string }[];
  student500Step?: Student500WorkspaceStep;
  onOpenStudentTask?: (
    step: Student500WorkspaceStep,
    applicationId: string
  ) => void;
  materialSelection?: {
    applicationId: string;
    assetId: string;
    versionId: string;
  };
}) {
  const [factsRefresh, setFactsRefresh] = useState(0);
  const [factsProjection, setFactsProjection] = useState<{
    projectId: string;
    revision: number;
    view: ProjectFactsView | null;
  } | null>(null);
  const receiveFacts = useCallback(
    (view: ProjectFactsView | null) => {
      setFactsProjection({
        projectId: project.id,
        revision: project.revision,
        view,
      });
    },
    [project.id, project.revision]
  );
  const documentFacts =
    projectFactsEnabled &&
    factsProjection?.projectId === project.id &&
    factsProjection.revision === project.revision
      ? factsProjection.view
      : null;
  const created = new Intl.DateTimeFormat(locale, {
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).format(new Date(project.createdAt));
  const label = projectDisplayLabel(project, locale, copy);
  const statusLabel =
    project.status === "closed"
      ? copy.projectStatusClosed
      : copy.projectStatusActive;
  const applicationsReady = schoolApplicationsEnabled;
  const admissionsReady = schoolAdmissionsEnabled;
  const student500Ready = student500Enabled;

  return (
    <div
      className={
        presentation === "section"
          ? "min-w-0 space-y-4 bg-white p-1"
          : "flex min-w-0 flex-1 flex-col bg-[linear-gradient(180deg,#ffffff_0%,#f8fafc_100%)] px-4 py-4 sm:px-6 xl:min-h-0 xl:overflow-y-auto xl:overscroll-contain"
      }
      data-presentation={presentation}
      data-testid="project-workspace-home"
    >
      {/*
        Layout correction: this container used to stop at `max-w-3xl` (768px), so the
        Project content stayed narrow even when the centre column was much wider. It now
        fills the available width; only genuinely long-form prose keeps a reading limit.
      */}
      <div className="w-full min-w-0 max-w-none space-y-4">
        {presentation === "full" ? (
          <header className="space-y-1">
            <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">
              {copy.selectedProject}
            </p>
            <h2
              className="break-words text-2xl font-semibold text-slate-950"
              data-testid="project-home-title"
            >
              {label}
            </h2>
            <p className="break-all font-mono text-xs text-slate-500">
              {copy.projectId}: {project.id}
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-slate-600">
              <span
                className="inline-flex items-center rounded-full bg-blue-100 px-2 py-0.5 font-semibold text-blue-900"
                data-testid="project-home-status"
              >
                {statusLabel}
              </span>
              <span>
                {copy.projectCreatedOn} {created}
              </span>
            </div>
            <p className="max-w-4xl pt-1 text-[15px] leading-6 text-slate-600">
              {copy.projectHomeSubtitle}
            </p>
          </header>
        ) : null}

        {presentation === "full" && temporaryGuestProject ? (
          <p
            className="rounded-xl border border-slate-200 bg-white p-3 text-[15px] leading-6 text-slate-600"
            data-testid="project-home-guest-notice"
            role="note"
          >
            {copy.guestTemporaryProject}
          </p>
        ) : null}

        {presentation === "full" ? (
          <div
            aria-label={copy.projectHomeTitle}
            className="flex flex-wrap gap-1 border-b border-slate-200 pb-1"
            data-testid="project-home-tabs"
            role="tablist"
          >
            {PROJECT_WORKSPACE_VIEWS.map((tab) => (
              <button
                aria-selected={view === tab}
                className={
                  view === tab
                    ? "rounded-t-lg border-b-2 border-blue-800 px-3.5 py-2 text-sm font-semibold text-blue-950"
                    : "rounded-t-lg border-b-2 border-transparent px-3.5 py-2 text-sm font-semibold text-slate-600 hover:bg-slate-100"
                }
                data-testid={`project-view-tab-${tab}`}
                disabled={navigationBusy}
                key={tab}
                onClick={() => onSelectView(tab)}
                role="tab"
                type="button"
              >
                {copy[TAB_LABEL_KEYS[tab]]}
              </button>
            ))}
          </div>
        ) : null}

        {view === "home" ? (
          <ProjectGuidedJourney
            copy={copy.projectJourney}
            enabledSections={{
              applications: applicationsReady,
              admissions: admissionsReady,
              student500: student500Ready,
            }}
            key={project.id}
            locale={locale}
            navigationBusy={navigationBusy}
            onSelectView={onSelectView}
            projectId={project.id}
          />
        ) : null}

        {view === "applications" ? (
          <div data-testid="project-home-applications">
            {applicationsReady ? (
              <SchoolApplicationsPanel
                copy={schoolApplicationsCopy}
                enabled={schoolApplicationsEnabled}
                initialTargetId={
                  initialTarget?.kind === "school_application"
                    ? initialTarget.id
                    : null
                }
                locale={locale}
                materialSelection={materialSelection}
                onChanged={onBusinessChanged}
                onDirtyChange={onBusinessDirtyChange}
                onSaved={onBusinessSaved}
                onSelectedTargetChange={(id) =>
                  onBusinessTargetChange?.("school_application", id)
                }
                projectId={project.id}
              />
            ) : (
              <p className="rounded-xl border border-slate-200 bg-white p-4 text-[15px] leading-6 text-slate-600">
                <FolderLock
                  aria-hidden="true"
                  className="mr-1 inline size-3.5 text-slate-500"
                />
                {schoolPreparationRestricted
                  ? copy.schoolPreparationRestricted
                  : copy.projectHomeApplicationsUnavailable}
              </p>
            )}
          </div>
        ) : null}

        {view === "student500" ? (
          <div data-testid="project-home-student500">
            {student500Ready ? (
              <Student500Panel
                copy={student500Copy}
                customerStatements={customerStatements}
                enabled={student500Enabled}
                fileUpload={
                  projectDocumentsEnabled
                    ? {
                        projectRevision: project.revision,
                        copy: copy.documents,
                      }
                    : undefined
                }
                initialTargetId={
                  initialTarget?.kind === "student500_application"
                    ? initialTarget.id
                    : null
                }
                locale={locale}
                onChanged={onBusinessChanged}
                onDirtyChange={onBusinessDirtyChange}
                onOpenFiles={() => onSelectView("documents")}
                onOpenTask={onOpenStudentTask}
                onSaved={onBusinessSaved}
                onSelectedTargetChange={(id) =>
                  onBusinessTargetChange?.("student500_application", id)
                }
                projectId={project.id}
                workflowStep={student500Step}
              />
            ) : (
              <p className="rounded-xl border border-slate-200 bg-white p-4 text-[15px] leading-6 text-slate-600">
                <FolderLock
                  aria-hidden="true"
                  className="mr-1 inline size-3.5 text-slate-500"
                />
                {schoolPreparationRestricted
                  ? copy.projectHomeStudent500Restricted
                  : copy.projectHomeStudent500Unavailable}
              </p>
            )}
          </div>
        ) : null}

        {view === "admissions" ? (
          <div data-testid="project-home-admissions">
            {admissionsReady ? (
              <SchoolAdmissionsWorkflowPanel
                copy={schoolAdmissionsCopy}
                enabled={schoolAdmissionsEnabled}
                initialTargetId={
                  initialTarget?.kind === "school_admission_case"
                    ? initialTarget.id
                    : null
                }
                linkedSchoolToPrepare={linkedSchoolToPrepare}
                locale={locale as SiteLocale}
                onChanged={onBusinessChanged}
                onDirtyChange={onBusinessDirtyChange}
                onSaved={onBusinessSaved}
                onSelectedTargetChange={(id) =>
                  onBusinessTargetChange?.("school_admission_case", id)
                }
                projectId={project.id}
              />
            ) : (
              <p className="rounded-xl border border-slate-200 bg-white p-4 text-[15px] leading-6 text-slate-600">
                <FolderLock
                  aria-hidden="true"
                  className="mr-1 inline size-3.5 text-slate-500"
                />
                {schoolPreparationRestricted
                  ? copy.schoolPreparationRestricted
                  : copy.projectHomeAdmissionsUnavailable}
              </p>
            )}
          </div>
        ) : null}
        {view === "review" ? (
          <div className="space-y-3" data-testid="project-home-review">
            {/*
              Phase 13 M9-B: the exact-version review surface. It reads only what the
              M9-A/M8.1/M4-006 services already authorized for this actor, and every
              dimension it shows is a server-reported state. When lawyer review is
              fail-closed the panel says so instead of offering a request that would fail.
            */}
            {projectReviewEnabled ? null : (
              <p className="rounded-lg border p-3 text-xs text-slate-700">
                {locale.startsWith("zh")
                  ? "当前无法在项目中发起审阅。您可以继续完善申请资料。"
                  : "Project review is currently unavailable. You can continue preparing your application."}
              </p>
            )}
            <ProjectReviewPanel
              copy={projectReviewCopy}
              enabled={projectReviewEnabled}
              onOpenOwnerView={(next, item) =>
                onOpenArtifactOwner?.(next as ProjectWorkspaceView, {
                  targetId: item.exactVersion.targetId,
                  kind: item.artifactKind,
                  referenceId: item.referenceId,
                })
              }
              projectId={project.id}
            />
          </div>
        ) : null}

        {view === "documents" ? (
          <div className="space-y-3" data-testid="project-home-documents">
            {projectDocumentsEnabled ? null : (
              <p className="rounded-lg border p-3 text-xs text-slate-700">
                {locale.startsWith("zh")
                  ? "当前无法上传项目文件。您仍可查看这里列出的已保存材料，并继续准备申请。"
                  : "Project uploads are currently unavailable. You can still open saved preparation materials listed here."}
              </p>
            )}
            {/*
              Upload/import stay in the same authorized panel the M2 contracts already
              define. They are only offered while the document capability is open, so a
              closed gate never renders two conflicting "unavailable" blocks.
            */}
            {projectDocumentsEnabled ? (
              <ProjectDocumentsPanel
                copy={copy.documents}
                documentFacts={documentFacts}
                enabled={projectDocumentsEnabled}
                factLabels={copy.facts.keyLabels}
                factsAvailable={projectFactsEnabled}
                local
                locale={locale}
                onChanged={onBusinessChanged}
                onFactsRefresh={() => {
                  setFactsProjection(null);
                  setFactsRefresh((current) => current + 1);
                }}
                onMaterialProgress={onMaterialProgress}
                onNavigate={onMaterialNavigate}
                projectId={project.id}
                projectRevision={project.revision}
                returnToOrigin={returnToMaterialOrigin}
              />
            ) : null}
            {/*
              Phase 14-B Project basic information. It lives beside the document
              library because that is where the candidates come from, and it is only
              mounted when the capability is open, so a closed gate adds no noise to
              the existing Phase 13/14-A surface.
            */}
            {projectFactsEnabled ? (
              <div data-testid="project-document-facts">
                <ProjectFactsPanel
                  copy={copy.facts}
                  documentVersionId={documentReviewVersionId}
                  enabled={projectFactsEnabled}
                  key={project.id}
                  locale={locale}
                  onChanged={onBusinessChanged}
                  onExitDocumentReview={
                    onMaterialNavigate
                      ? () =>
                          onMaterialNavigate({
                            view: "documents",
                            control: "project-document-facts",
                          })
                      : undefined
                  }
                  onProjection={receiveFacts}
                  projectId={project.id}
                  refreshKey={factsRefresh}
                  reloadRevision={project.revision}
                />
              </div>
            ) : null}
            <ProjectDocumentsCenter
              artifactSourceState={summaryState}
              artifacts={artifacts}
              centreCopy={copy.projectWorkspace}
              copy={copy.documents}
              enabled={projectDocumentsEnabled}
              local={projectDocumentsEnabled}
              locale={locale}
              onOpenArtifactOwner={(
                view,
                reference: ProjectArtifactReference
              ) => onOpenArtifactOwner?.(view, reference)}
              onReturnToPrevious={onReturnToPreviousView}
              projectId={project.id}
              projectRevision={project.revision}
              returnLabel={returnToPreviousViewLabel}
            />
          </div>
        ) : null}
      </div>
    </div>
  );
}
