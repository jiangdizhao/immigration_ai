import type { ProjectJourney, ProjectJourneyNode } from "./project-journey";
import { businessKindForView } from "./project-task-target";
import type {
  ProjectWorkflowStepKey,
  WorkflowTaskProjectionV1,
} from "./project-workflows";
import type { ProjectWorkspaceView } from "./project-workspace-view";

export type GuidanceDestination = {
  view: ProjectWorkspaceView;
  nodeId?: string;
  taskId?: string;
  control?: string;
  openForm?: true;
  revealControl?: string;
  linkedSchoolId?: string;
  resultId?: string;
  materialReturn?: boolean;
  openCourseChat?: true;
  documentVersionId?: string;
  materialDocument?: { assetId: string; versionId: string };
};

export type CourseGuideState = {
  resultId?: string;
  scopeKey: string;
  phase:
    | "review"
    | "candidate"
    | "destination"
    | "intake"
    | "preview"
    | "preview_failed"
    | "confirm"
    | "pending";
  candidateLabel?: string;
};

export type MaterialProgress = {
  phase:
    | "uploading"
    | "pending"
    | "scanning"
    | "clean"
    | "rejected"
    | "failed"
    | "extracting"
    | "extraction_failed"
    | "choose"
    | "permission"
    | "complete"
    | "partial"
    | "unsupported"
    | "review";
  assetId?: string;
  versionId?: string;
  inspectContent?: boolean;
};

export function documentFactsDestination(
  versionId: string
): GuidanceDestination {
  return {
    view: "documents",
    control: `project-facts-review-${versionId}`,
    documentVersionId: versionId,
  };
}

export type GuidanceInteraction = {
  view: ProjectWorkspaceView;
  course?: CourseGuideState;
  material?: MaterialProgress | null;
  returnToMaterialOrigin?: GuidanceDestination;
};

export type BusinessSave = {
  kind:
    | "school_application"
    | "school_admission_case"
    | "student500_application";
  targetId: string;
  artifactId?: string;
  artifactKind?: "draft" | "snapshot";
  preparationGaps?: readonly string[];
  operation:
    | "details"
    | "package"
    | "school_preparation_package"
    | "course"
    | "evidence"
    | "preparation"
    | "review"
    | "authorization"
    | "collaboration";
};

export function currentBusinessSave(
  journey: ProjectJourney,
  node: ProjectJourneyNode | null,
  saved?: BusinessSave | null
): BusinessSave | null {
  if (
    !saved ||
    journey.project.status !== "active" ||
    !node ||
    node.kind === "route_entry" ||
    node.progress === "archived" ||
    node.targetId !== saved.targetId ||
    node.targetKind !== saved.kind ||
    !journey.sources.some(
      (source) => source.key === node.sourceKey && source.state === "available"
    )
  ) {
    return null;
  }

  const record = node.record;
  if (saved.operation === "school_preparation_package") {
    const current = record && "institution" in record ? record.package : null;
    return current?.usable &&
      current.staleReasonCodes.length === 0 &&
      current.packageId === saved.artifactId
      ? saved
      : null;
  }
  if (saved.operation === "preparation") {
    const prep = record && "preparation" in record ? record.preparation : null;
    if (prep?.state !== "available" || !saved.artifactId) {
      return null;
    }
    if (saved.artifactKind === "snapshot") {
      return isCurrentPreparationVersion(
        prep.snapshots,
        prep.snapshots.find((entry) => entry.snapshotId === saved.artifactId)
      )
        ? saved
        : null;
    }
    if (saved.artifactKind === "draft") {
      return isCurrentPreparationVersion(
        prep.drafts,
        prep.drafts.find((entry) => entry.draftId === saved.artifactId)
      )
        ? saved
        : null;
    }
    return null;
  }
  if (
    (saved.operation === "package" || saved.operation === "authorization") &&
    (!saved.artifactId ||
      !journey.sources.some(
        (source) =>
          source.key === "submissionPackages" && source.state === "available"
      ))
  ) {
    return null;
  }
  return saved;
}

function isCurrentPreparationVersion(
  versions: readonly { version: number }[],
  saved: { stale: boolean; version: number } | undefined
): boolean {
  return (
    saved !== undefined &&
    !saved.stale &&
    !versions.some((entry) => entry.version > saved.version)
  );
}

type Copy = [en: string, zh: string];
export type Guidance = {
  category:
    | "start"
    | "continue"
    | "resolve"
    | "review"
    | "wait"
    | "recover"
    | "unavailable";
  title: Copy;
  reason: Copy;
  destination?: GuidanceDestination;
  alternative?: GuidanceAlternative;
  assistance?: GuidanceAlternative;
  upload?: GuidanceAlternative;
  parallel?: GuidanceAlternative;
  returnToSchool?: GuidanceAlternative;
};

type GuidanceAlternative = {
  label: Copy;
  description?: Copy;
  destination: GuidanceDestination;
};

const courseGuideCopy = {
  review: [
    "Review these course results",
    "查看本次课程结果",
    "Compare courses and sources. Earlier results are available for review.",
    "可比较课程与来源，并查看历史研究结果。",
    "course-research-workspace",
  ],
  candidate: [
    "Compare and choose a course",
    "比较并选择课程",
    "Use Compare to review your shortlist, then choose the course you want to prepare for.",
    "可使用「比较」查看候选课程，再选择想申请的课程。",
    "course-result-choices",
  ],
  destination: [
    "Choose where to save the course",
    "选择保存位置",
    "Choose New School Application, or select an eligible application to update.",
    "请选择「新建学校申请」，或选择可更新的现有申请。",
    "course-save-destination",
  ],
  intake: [
    "Review your intended intake",
    "核对计划入学时间",
    "Enter your intended intake if known, or choose to leave it unresolved. Research dates are for comparison.",
    "如已知道计划入学时间，请填写。也可选择暂不确定。研究日期仅供比较。",
    "course-intake",
  ],
  preview: [
    "Go to the preview button",
    "前往预览按钮",
    "Use Preview application changes in the course draft to request a preview before saving.",
    "请在课程草稿中点击「预览申请修改」，查看实际预览后再保存。",
    "course-preview-action",
  ],
  preview_failed: [
    "Course preview needs attention",
    "课程预览需要处理",
    "Your draft is still available. Check the message attached to the draft before trying again.",
    "您的草稿仍保留。请先查看草稿旁的错误说明。",
    null,
  ],
  confirm: [
    "Go to the preview to review and confirm",
    "前往预览以审核并确认",
    "Read the preview and choose Confirm and save when it is correct. You can also cancel and make changes.",
    "核对预览后点击「确认并保存」，也可取消后调整。",
    "course-selection-preview",
  ],
  pending: [
    "Checking the course change",
    "正在核对课程修改",
    "Wait for the operation to finish. A save is confirmed after the application is read back.",
    "请等待操作结束。重新读取申请后才会确认保存。",
    null,
  ],
} as const;

export function courseGuidePhase(input: {
  current: boolean;
  pending: boolean;
  preview: boolean;
  candidate: boolean;
  destination: boolean;
  intakeReviewed: boolean;
  previewFailed?: boolean;
}): CourseGuideState["phase"] {
  if (!input.current) {
    return "review";
  }
  if (input.pending) {
    return "pending";
  }
  if (input.preview) {
    return "confirm";
  }
  if (input.previewFailed) {
    return "preview_failed";
  }
  if (!input.candidate) {
    return "candidate";
  }
  if (!input.destination) {
    return "destination";
  }
  return input.intakeReviewed ? "preview" : "intake";
}

function next(
  category: Guidance["category"],
  title: Copy,
  reason: Copy,
  destination?: GuidanceDestination
): Guidance {
  return { category, title, reason, destination };
}

function focus(
  node: ProjectJourneyNode,
  view: ProjectWorkspaceView,
  control?: string
): GuidanceDestination {
  return { nodeId: node.id, view, control };
}

function schoolGuidance(
  journey: ProjectJourney,
  node: ProjectJourneyNode,
  step?: ProjectWorkflowStepKey,
  saved?: BusinessSave | null
): Guidance | null {
  const school = node.record;
  if (!school || !("institution" in school)) {
    return null;
  }
  const here = (control: string) => focus(node, "applications", control);
  if (school.invalidReferenceRecordId) {
    return next(
      "recover",
      ["Resolve unavailable supporting material", "处理不可用的支持材料"],
      [
        "Remove the unavailable or changed reference. Add an eligible replacement if needed, then rebuild the preparation package.",
        "请移除不可用或已变更的引用，按需添加可用的替代材料，再更新准备材料包。",
      ],
      here(`school-reference-${school.invalidReferenceRecordId}`)
    );
  }
  const linked = journey.nodes.find(
    (entry) =>
      entry.kind === "admission_case" &&
      entry.progress !== "archived" &&
      entry.targetId === school.linkedAdmissionsCase?.caseId
  );
  const canOpenAdmissions = journey.sources.some(
    (source) =>
      source.key === "schoolAdmissions" && source.state === "available"
  );
  const admissions =
    canOpenAdmissions && linked
      ? focus(linked, "admissions", "admissions-detail")
      : canOpenAdmissions &&
          !school.linkedAdmissionsCase &&
          node.actions.some(
            (action) =>
              action.code === "open_admissions_workflow" &&
              action.actionability === "executable"
          )
        ? {
            nodeId: node.id,
            view: "admissions" as const,
            linkedSchoolId: node.targetId,
            control: "admissions-application",
          }
        : undefined;
  const admissionsContinuation =
    school.package?.usable &&
    admissions &&
    (!linked ||
      saved?.operation === "school_preparation_package" ||
      (linked.record &&
        "preparationConfirmed" in linked.record &&
        (!linked.record.preparationConfirmed ||
          linked.record.preparationStale)))
      ? next(
          "continue",
          linked
            ? ["Continue linked Admissions", "继续关联的入学流程"]
            : ["Start linked Admissions", "开始关联的入学流程"],
          [
            "The preparation package is saved. Continue with Admissions requirements. Record an Offer or CoE only if you already have it.",
            "准备材料包已保存。请继续准备入学所需材料。已收到 Offer 或 CoE 时再记录。",
          ],
          admissions
        )
      : null;
  if (
    saved?.operation === "school_preparation_package" &&
    admissionsContinuation
  ) {
    return admissionsContinuation;
  }
  if (step === "school_discovery" && saved?.operation !== "course") {
    const skipped = journey.workflowProjection.tasks.some(
      (entry) =>
        entry.targetId === node.targetId &&
        entry.targetKind === node.targetKind &&
        entry.stepKey === step &&
        entry.applicability === "not_applicable"
    );
    if (skipped && admissions) {
      return next(
        "continue",
        ["Continue the recorded Admissions route", "继续已记录的入学路径"],
        [
          "The available evidence already records a current outcome for this application. You can research another application independently.",
          "已有证据记录了此申请当前的入学结果。您仍可单独研究其他申请。",
        ],
        admissions
      );
    }
    if (!skipped) {
      return {
        ...next(
          "review",
          ["Compare courses for this application", "比较此申请的课程选项"],
          [
            "Inspect the current results and sources. If you need more options, ask a follow-up in this conversation.",
            "请查看当前研究结果及来源。如需更多选项，可在当前对话中继续提问。",
          ]
        ),
        alternative: {
          label: ["Open the saved application", "打开已保存的申请"],
          destination: focus(node, "applications"),
        },
      };
    }
  }
  if (step === "academic_readiness" || step === "language_preparation") {
    return next(
      "unavailable",
      ["Check current school requirements", "核实学校当前要求"],
      [
        "The application does not establish current academic or language requirements. Check the course source or ask in Chat while you prepare known materials.",
        "此申请尚不能确定学校当前的学术或语言要求。您可以查阅课程来源或在对话中询问，同时准备已明确的材料。",
      ]
    );
  }
  if (node.actions.some((action) => action.code === "select_intake")) {
    return {
      ...next(
        "resolve",
        ["Record your intended intake", "记录计划入学时间"],
        [
          "This helps you prepare for the right period. An intended intake can remain unverified.",
          "这样可以按计划时间准备。您填写的时间仍有待核实。",
        ],
        here("school-application-edit-open")
      ),
      alternative:
        school.package?.usable && admissions
          ? {
              label: ["Open Admissions", "打开入学流程"],
              destination: admissions,
            }
          : undefined,
    };
  }
  if (school.package && !school.package.usable) {
    return next(
      "recover",
      ["Rebuild the preparation package", "更新准备材料包"],
      [
        "The saved version has stale or unusable inputs. Review its issues before rebuilding.",
        "已保存版本的依据已变化或不可用。更新前请查看具体问题。",
      ],
      here("school-application-build-package")
    );
  }
  if (admissionsContinuation) {
    return admissionsContinuation;
  }
  if (school.package?.usable) {
    const parallelVisa = journey.nodes.find(
      (entry) =>
        entry.kind === "student500_application" &&
        entry.progress !== "archived" &&
        entry.record &&
        "preparation" in entry.record &&
        entry.record.preparation.state === "available"
    );
    return {
      ...next(
        "wait",
        ["School preparation package is current", "学校准备材料包为当前版本"],
        [
          "Check any open evidence requirements separately. Record external outcomes only when received.",
          "请单独核对仍缺少的证据，收到外部结果后再记录。",
        ]
      ),
      alternative: parallelVisa
        ? {
            label: [
              "Continue Student 500 preparation",
              "继续 Student 500 准备",
            ],
            destination: focus(parallelVisa, "student500", "student500-detail"),
          }
        : undefined,
      assistance: {
        label: ["View the saved package", "查看已保存的材料包"],
        destination: here("school-application-detail"),
      },
    };
  }
  const result = next(
    "continue",
    ["Prepare the school package", "准备学校材料包"],
    [
      "Review the saved course and intake, then build the package. If supporting Project materials are unavailable, the package can show what is still missing.",
      "核对已保存的课程和入学时间，再生成材料包。无法使用项目支持资料时，材料包会显示仍缺少的内容。",
    ],
    here("school-application-build-package")
  );
  return admissions
    ? {
        ...result,
        alternative: {
          label: ["Open Admissions", "打开入学流程"],
          destination: admissions,
        },
      }
    : result;
}

function admissionGuidance(
  journey: ProjectJourney,
  node: ProjectJourneyNode,
  step?: ProjectWorkflowStepKey
): Guidance {
  const admission = node.record;
  const linkedSchool =
    admission && "linkedSchoolApplicationId" in admission
      ? journey.nodes.find(
          (entry) =>
            entry.kind === "school_application" &&
            entry.progress !== "archived" &&
            entry.targetId === admission.linkedSchoolApplicationId
        )
      : undefined;
  const support = linkedSchool
    ? {
        label: [
          "Explore professional assistance",
          "查看专业协助选项",
        ] satisfies Copy,
        description: [
          "Check available assistance or record a service preference for this School. The panel shows whether any collaboration is available.",
          "查看该学校申请是否可获得协助，或记录服务意向。面板会显示当前协作是否可用。",
        ] satisfies Copy,
        destination: focus(
          linkedSchool,
          "applications",
          "project-service-disclosure"
        ),
      }
    : undefined;
  const here = (control: string) => focus(node, "admissions", control);
  const available = admission && "outcomes" in admission ? admission : null;
  if (available?.schoolApplicationLinkState === "unavailable") {
    return {
      ...next(
        "recover",
        ["Review the linked application", "查看关联的学校申请"],
        [
          "The linked School Application cannot currently be read. Review this case without assuming its school record is missing.",
          "暂时无法读取关联的学校申请。仍可查看本记录，请勿据此判断学校申请不存在。",
        ],
        focus(node, "admissions")
      ),
      alternative: support,
    };
  }
  if (step === "external_handoff" && support) {
    return next(
      "review",
      support.label,
      [
        "Check what help is currently available for the linked school. Selecting managed service records a preference.",
        "查看关联学校目前可提供的协助。选择代办服务只记录您的服务意向。",
      ],
      support.destination
    );
  }
  const school = linkedSchool?.record;
  if (linkedSchool && school && "institution" in school) {
    if (school.invalidReferenceRecordId) {
      return next(
        "recover",
        ["Resolve unavailable School material", "处理学校申请中不可用的材料"],
        [
          "A linked School reference is no longer usable. Remove or replace it before preparing a new Admissions draft.",
          "关联学校申请中的一项引用已不可用。请先移除或替换，再生成新的入学准备草稿。",
        ],
        focus(
          linkedSchool,
          "applications",
          `school-reference-${school.invalidReferenceRecordId}`
        )
      );
    }
    if (
      available?.preparationStale &&
      school.package &&
      !school.package.usable
    ) {
      return next(
        "recover",
        ["Update the linked School package", "更新关联的学校准备材料包"],
        [
          "Save a current School package before regenerating the Admissions draft.",
          "请先保存最新的学校准备材料包，再重新生成入学准备草稿。",
        ],
        focus(linkedSchool, "applications", "school-application-build-package")
      );
    }
  }
  if (available?.preparationStale) {
    return next(
      "recover",
      ["Regenerate the Admissions draft", "重新生成入学准备草稿"],
      [
        "The saved draft uses earlier inputs. Generate a new version and review it before confirming.",
        "已保存草稿所用的资料已变更。请生成新版本，审核后再确认。",
      ],
      here("admissions-prepare")
    );
  }
  if (
    available?.preparationVersion &&
    available.preparationConfirmed === false
  ) {
    return next(
      "review",
      ["Review and confirm the current draft", "审核并确认当前草稿"],
      [
        `Review version ${available.preparationVersion} and confirm it when it reflects your information.`,
        `请审核第 ${available.preparationVersion} 版，并在内容符合您的情况后确认。`,
      ],
      here("admissions-draft")
    );
  }
  const independent =
    available?.originKind === "existing_coe" ||
    available?.originKind === "existing_offer" ||
    available?.originKind === "claimed_exception";
  const submissionRecorded = available?.externalActions.some((entry) =>
    [
      "school_portal_submission",
      "email_submission",
      "paper_form_submission",
      "agent_submission",
    ].includes(entry.actionKind)
  );
  const outstanding =
    available?.requirements.filter(
      (entry) =>
        entry.required !== false &&
        (!entry.appliesTo ||
          entry.appliesTo === "both" ||
          entry.appliesTo === available.serviceMode) &&
        ["missing", "conflicting", "unknown", "unverified"].includes(
          entry.status
        )
    ) ?? [];
  const issue = (code: string) =>
    outstanding.find((entry) => entry.code === code);
  const sourceAvailable = (key: "projectDocuments" | "projectFacts") =>
    journey.sources.some(
      (source) => source.key === key && source.state === "available"
    );
  const documentAvailable = sourceAvailable("projectDocuments");
  const factAvailable = sourceAvailable("projectFacts");
  const parallelVisa = journey.nodes.find(
    (entry) =>
      entry.kind === "student500_application" &&
      entry.progress !== "archived" &&
      entry.record &&
      "preparation" in entry.record &&
      entry.record.preparation.state === "available"
  );
  const confirmedDraft =
    available?.preparationConfirmed ??
    available?.preparationState === "customer_confirmed";
  const savedDraftLink =
    available?.preparationVersion || confirmedDraft
      ? {
          label: [
            "View the saved Admissions draft",
            "查看已保存的入学草稿",
          ] as Copy,
          destination: here("admissions-draft"),
        }
      : undefined;
  const continuePreparation = confirmedDraft
    ? undefined
    : available?.preparationVersion ||
        available?.preparationState === "ready_for_customer_review"
      ? {
          label: [
            "Review and confirm the current draft",
            "审核并确认当前草稿",
          ] as Copy,
          destination: here("admissions-draft"),
        }
      : {
          label: ["Prepare the Admissions draft", "准备入学草稿"] as Copy,
          destination: here("admissions-prepare"),
        };
  const visaAlternative = parallelVisa
    ? {
        label: [
          "Continue Student 500 preparation",
          "继续 Student 500 准备",
        ] as Copy,
        destination: focus(parallelVisa, "student500", "student500-detail"),
      }
    : undefined;
  if (
    step !== "offer_coe_evidence" &&
    confirmedDraft &&
    outstanding.length === 0
  ) {
    return {
      ...next(
        "wait",
        ["Admissions draft is confirmed", "入学准备草稿已确认"],
        [
          "Check any remaining independent verification and record an external outcome only when received.",
          "请按需完成独立核验，并在收到外部结果后再记录。",
        ]
      ),
      alternative: visaAlternative,
      assistance: savedDraftLink,
    };
  }
  if (outstanding.length > 0 && !independent && step !== "offer_coe_evidence") {
    if (
      linkedSchool &&
      issue("application_target_complete")?.status === "missing"
    ) {
      return next(
        "resolve",
        [
          "Complete the linked School application details",
          "补全关联学校申请资料",
        ],
        [
          "Check the institution, course and intended intake on the linked School.",
          "请核对关联学校申请的学校、课程和计划入学时间。",
        ],
        focus(linkedSchool, "applications", "school-application-edit-open")
      );
    }
    if (
      linkedSchool &&
      issue("preparation_package_usable")?.status === "missing"
    ) {
      return next(
        "resolve",
        ["Prepare the linked School package", "准备关联学校材料包"],
        [
          "Review the saved School details and build the package before preparing Admissions.",
          "核对已保存的学校申请资料并生成材料包，然后继续入学准备。",
        ],
        focus(linkedSchool, "applications", "school-application-build-package")
      );
    }
    const missingDocument =
      issue("evidence_document_available")?.status === "missing";
    const factIssue = issue("evidence_fact_available");
    if (factIssue?.status === "conflicting" && factAvailable) {
      return {
        ...next(
          "resolve",
          ["Review conflicting Project facts", "核对冲突的项目事实"],
          [
            "Resolve the conflicting facts before using them in Admissions preparation.",
            "请先核对并处理冲突的事实，再用于入学准备。",
          ],
          { view: "documents", control: "project-facts-panel" }
        ),
        alternative: visaAlternative,
      };
    }
    if (missingDocument) {
      if (documentAvailable && linkedSchool) {
        return {
          ...next(
            "resolve",
            [
              "Associate an authorized document with the linked School",
              "为关联学校申请添加已授权文件",
            ],
            [
              "Select an eligible current document from this Project. The Admissions requirement updates after the reference is saved.",
              "选择项目中当前合格的文件。保存关联后会更新入学要求。",
            ],
            focus(linkedSchool, "applications", "school-supporting-materials")
          ),
          upload: {
            label: ["Upload supporting materials", "上传支持材料"],
            destination: {
              view: "documents",
              nodeId: node.id,
              control: "project-document-upload",
            },
          },
          alternative: continuePreparation,
        };
      }
      return {
        ...next(
          "unavailable",
          [
            "An authorized supporting document is still missing",
            "仍缺少已授权的支持文件",
          ],
          [
            continuePreparation || visaAlternative
              ? "Trusted Project document processing is unavailable for this case. The requirement stays open while you continue other preparation."
              : "Trusted Project document processing is unavailable. The document requirement remains open. You can edit your preparation while you obtain the required documents.",
            continuePreparation || visaAlternative
              ? "此个案暂无法使用受信任的项目文件处理。您可继续其他准备工作，文件要求仍待处理。"
              : "此个案暂无法使用受信任的项目文件处理。文件要求仍待处理，您可以在取得所需文件期间编辑准备草稿。",
          ]
        ),
        alternative: continuePreparation ?? visaAlternative,
        assistance: confirmedDraft ? savedDraftLink : visaAlternative,
      };
    }
    if (factIssue?.status === "missing" && linkedSchool && factAvailable) {
      return {
        ...next(
          "resolve",
          [
            "Associate reviewed information with the linked School",
            "为关联学校申请添加已核对的信息",
          ],
          [
            "Use a relevant authorized Project fact, or continue preparing the draft with the information you have.",
            "可添加相关且已授权的项目事实，或使用现有信息继续准备草稿。",
          ],
          focus(linkedSchool, "applications", "school-supporting-materials")
        ),
        alternative: continuePreparation,
      };
    }
    if (
      continuePreparation &&
      issue("customer_confirmation_recorded")?.status === "missing"
    ) {
      return next(
        "continue",
        continuePreparation.label,
        [
          "Check the recorded information. Confirm a draft only after reviewing it.",
          "请核对记录的信息，审核草稿后再确认。",
        ],
        continuePreparation.destination
      );
    }
    if (
      issue("education_source_resolved") ||
      issue("outcome_pathway_present")
    ) {
      return {
        ...next(
          "wait",
          [
            "Check the remaining information directly with the school",
            "向学校核实其余资料",
          ],
          [
            "The recorded evidence does not establish this requirement or outcome. You can still work on other available preparation.",
            "当前记录的证据尚不能确定此项要求或结果。您仍可继续其他可用的准备工作。",
          ]
        ),
        alternative: visaAlternative ?? continuePreparation,
      };
    }
    return {
      ...next(
        "wait",
        [
          "An Admissions requirement still needs verification",
          "仍有入学要求待核实",
        ],
        [
          "Review what is known and continue with available preparation. The outstanding requirement remains open.",
          "请核对已知信息并继续可用的准备工作，尚未核实的要求仍待处理。",
        ]
      ),
      alternative: visaAlternative ?? continuePreparation,
      assistance: confirmedDraft ? savedDraftLink : undefined,
    };
  }
  const hasOutcome = available?.outcomes.some((outcome) => !outcome.superseded);
  if (
    independent ||
    hasOutcome ||
    submissionRecorded ||
    step === "offer_coe_evidence"
  ) {
    const recordedCoe = available?.outcomes.some(
      (outcome) => outcome.kind === "coe" && !outcome.superseded
    );
    const control =
      available?.originKind === "claimed_exception"
        ? "admissions-claim-exception"
        : available?.originKind === "existing_coe"
          ? "admissions-record-coe"
          : "admissions-record-offer";
    const visa = journey.nodes.find(
      (entry) =>
        entry.kind === "student500_application" &&
        journey.edges.some(
          (edge) =>
            edge.kind === "student_admissions_dependency" &&
            edge.fromNodeId === node.id &&
            edge.toNodeId === entry.id
        )
    );
    const result =
      recordedCoe && visa
        ? next(
            "continue",
            ["Review study evidence for Student 500", "查看学生签证学习证据"],
            [
              "Check whether the recorded CoE is current and verified for this visa preparation.",
              "请检查记录的 CoE 对此签证准备是否有效并已核实。",
            ],
            focus(visa, "student500", "prep-school-summary")
          )
        : next(
            submissionRecorded ? "wait" : "review",
            ["Review or record an outcome", "查看或记录入学结果"],
            [
              submissionRecorded
                ? "A customer-reported submission is on file. Record an outcome only when you receive it."
                : "Record an Offer, CoE or exception when you have information to report. Preparation and admission outcomes are recorded separately.",
              submissionRecorded
                ? "已记录您自报的递交情况。收到结果后再记录。"
                : "有资料后再记录 Offer、CoE 或例外情况。入学结果与准备情况分别记录。",
            ],
            here(control)
          );
    return { ...result, alternative: support };
  }
  const draftReady =
    available?.preparationState === "ready_for_customer_review";
  return {
    ...next(
      "continue",
      draftReady
        ? ["Review the preparation draft", "审核入学准备草稿"]
        : available?.preparationState === "customer_confirmed"
          ? [
              "Review the confirmed draft and next preparation steps",
              "查看已确认草稿与后续准备",
            ]
          : ["Check admissions requirements", "查看入学准备要求"],
      [
        "Review missing or unverified items and confirm a draft only when its details are correct.",
        "请查看缺失或未核实的资料，确认草稿信息无误后再保存。",
      ],
      here(
        draftReady
          ? "admissions-draft"
          : available?.preparationState === "customer_confirmed"
            ? "admissions-draft"
            : "admissions-prepare"
      )
    ),
    alternative: support,
  };
}

const circumstanceLabels: Record<string, Copy> = {
  application_place: ["Application location", "申请地点"],
  as_of_date: ["Reference date", "参考日期"],
  current_visa_subclass: ["Current visa subclass", "当前签证类别"],
  immigration_history: ["Visa history declaration", "签证历史声明"],
  applicant_age_band: ["Applicant age band", "申请人年龄范围"],
  dependants: ["Accompanying family members", "随行家庭成员"],
  english_evidence: ["English evidence", "英语材料"],
  financial_evidence: ["Financial evidence", "财务材料"],
  oshc_evidence: [
    "Overseas Student Health Cover (self-reported)",
    "海外学生健康保险（您自述）",
  ],
  study_evidence_route: ["Study evidence route", "学习证据路径"],
  linked_school_application: ["Linked School Application", "关联的学校申请"],
};

const circumstanceTask: Partial<Record<string, ProjectWorkflowStepKey>> = {
  applicant_age_band: "identity_contact_family",
  dependants: "identity_contact_family",
  study_evidence_route: "study_evidence_coe",
  linked_school_application: "study_evidence_coe",
  english_evidence: "english_evidence",
  financial_evidence: "financial_capacity",
  oshc_evidence: "conditional_supporting_requirements",
};
const evidenceControls: Partial<Record<ProjectWorkflowStepKey, string>> = {
  english_evidence: "student500-step-student500_english",
  financial_capacity: "student500-step-student500_finance",
  conditional_supporting_requirements: "student500-step-student500_other",
};
function circumstancesGuidance(
  journey: ProjectJourney,
  node: ProjectJourneyNode
): Guidance {
  const first = node.missingInformationCodes.find(
    (code) => circumstanceLabels[code]
  );
  const taskKey = (first && circumstanceTask[first]) || "visa_planning";
  const taskId = journey.workflowProjection.tasks.find(
    (task) => task.targetId === node.targetId && task.stepKey === taskKey
  )?.taskId;
  const control = evidenceControls[taskKey];
  const missing = node.missingInformationCodes
    .filter((code) => (circumstanceTask[code] ?? "visa_planning") === taskKey)
    .map((code) => circumstanceLabels[code])
    .filter((label): label is Copy => Boolean(label));
  const destination: GuidanceDestination = {
    ...focus(node, "student500", control ?? "student500-edit-open"),
    taskId,
    ...(control ? {} : { openForm: true }),
  };
  const visa = node.record;
  if (missing.length) {
    return next(
      "resolve",
      ["Complete the missing preparation information", "补充所需申请资料"],
      [
        `Still to record: ${missing.map((label) => label[0]).join(", ")}. Open the relevant task and save the information you can confirm.`,
        `尚需填写：${missing.map((label) => label[1]).join("、")}。打开对应步骤，确认并保存资料。`,
      ],
      destination
    );
  }
  const oshcNotHeld =
    visa && "oshcEvidence" in visa && visa.oshcEvidence === "reported_not_held";
  return next(
    "review",
    ["Visa circumstances are recorded", "签证情况已记录"],
    [
      oshcNotHeld
        ? "You reported that you do not hold OSHC. Your declaration is recorded. Legal and professional verification remains separate."
        : "The current screening has no further basic declarations to request. Legal and professional verification remains separate.",
      oshcNotHeld
        ? "您已申报尚未持有海外学生健康保险。此声明已记录，法律核验和专业审查仍需另行处理。"
        : "当前初步筛查暂无需要填写的基本声明，法律核验和专业审查仍需另行处理。",
    ],
    destination
  );
}

function visaGuidance(
  journey: ProjectJourney,
  node: ProjectJourneyNode,
  step?: ProjectWorkflowStepKey,
  saved?: BusinessSave | null
): Guidance {
  const visa = node.record;
  const here = (control: string) => focus(node, "student500", control);
  const go = (stepKey: ProjectWorkflowStepKey, control?: string) => ({
    ...here(control ?? ""),
    taskId: journey.workflowProjection.tasks.find(
      (task) => task.targetId === node.targetId && task.stepKey === stepKey
    )?.taskId,
  });
  const packageAvailable = journey.sources.some(
    (source) =>
      source.key === "submissionPackages" && source.state === "available"
  );
  if (saved?.operation === "preparation") {
    return saved.artifactKind === "snapshot"
      ? next(
          "review",
          ["Open the saved preparation summary", "查看已保存的准备摘要"],
          [
            "Review the saved coverage and remaining work.",
            "查看已保存的准备情况及待办事项。",
          ],
          go("genuine_student_preparation", `prep-artifact-${saved.artifactId}`)
        )
      : next(
          "review",
          ["Review current preparation", "查看当前准备情况"],
          [
            "Your draft version is saved. Check other requirements or review your application materials.",
            "草稿版本已保存。请核对其余要求或检查申请材料。",
          ],
          go("pre_lodgement", "prep-current-overview")
        );
  }
  if (saved?.operation === "package" || saved?.operation === "authorization") {
    return next(
      "review",
      ["Review the current package and authorization", "查看当前材料包与授权"],
      [
        "Check what was confirmed and whether further acknowledgements or information are needed.",
        "请查看已确认的内容，以及是否还需确认或补充信息。",
      ],
      here("submission-authorization-section")
    );
  }
  const prep = visa && "preparation" in visa ? visa.preparation : null;
  const preparationAvailable =
    prep?.state === "available" ||
    (prep?.state === "not_recorded" &&
      journey.sources.some(
        (source) =>
          source.key === "student500Preparation" && source.state === "available"
      ));
  const studyMissing =
    !prep?.schoolContext ||
    prep.schoolContext.kind === "none" ||
    !prep.schoolContext.current;
  if (
    saved?.operation === "evidence" &&
    prep?.schoolContext?.current &&
    !studyMissing
  ) {
    return next(
      "continue",
      ["Review facts for your GS preparation", "核对 GS 准备所用的事实"],
      [
        "Your study record is linked. Review the facts this application can use, then prepare a Genuine Student draft when you are ready.",
        "就学记录已关联。请核对本申请可使用的事实，然后按需准备真实学生（GS）草稿。",
      ],
      here("prep-facts")
    );
  }
  if (step === "lodgement_events") {
    return next(
      "unavailable",
      ["Review preparation and authorization", "查看准备情况与授权"],
      [
        "This workspace can show recorded preparation. Government lodgement or receipt requires its own evidence.",
        "此工作区可查看准备记录。政府递交或收件需要单独的证据。",
      ],
      packageAvailable ? here("submission-authorization-section") : undefined
    );
  }
  if (step === "financial_capacity" || step === "english_evidence") {
    const finance = step === "financial_capacity";
    const recorded = saved?.preparationGaps;
    const fieldGap = finance ? "finance_details" : "english_details";
    const evidenceGap = finance ? "finance_evidence" : "english_evidence";
    const reason: Copy =
      recorded && !recorded.includes(fieldGap)
        ? recorded.includes(evidenceGap)
          ? [
              "Your details are saved. Add the relevant supporting original and check whether the official requirements apply.",
              "资料已保存。请补充相应原件并核对适用的官方要求。",
            ]
          : [
              "Your details and selected evidence are recorded. Review remaining preparation work and verify applicable requirements.",
              "资料及选定证明已记录。请查看剩余准备工作并核对适用要求。",
            ]
        : finance
          ? [
              "Record tuition due, available funds, currency and funding source. Check supporting evidence and applicability separately.",
              "请记录待付学费、可用资金、币种及资金来源，并核对证明及适用条件。",
            ]
          : [
              "Record the completed test, score and date or the basis for an exemption. Keep a planned test separate.",
              "请记录已完成的考试、成绩和日期或豁免依据。计划中的考试请单独记录。",
            ];
    return next(
      recorded && !recorded.includes(fieldGap) ? "review" : "resolve",
      finance
        ? ["Review financial information", "核对资金资料"]
        : ["Review English evidence", "核对英语证明"],
      reason,
      go(
        step,
        finance
          ? "student500-step-student500_finance"
          : "student500-step-student500_english"
      )
    );
  }
  if (step === "pre_lodgement") {
    return {
      ...next(
        "review",
        ["Review current preparation", "查看当前准备情况"],
        [
          "Check draft versions, selected originals and remaining requirements.",
          "请检查草稿版本、选定原件及剩余要求。",
        ],
        go("pre_lodgement", "prep-current-overview")
      ),
      alternative: {
        label: ["Open application package", "打开申请资料包"],
        destination: go(
          "preparation_package",
          "student500-step-student500_package"
        ),
      },
    };
  }
  if (step === "preparation_package") {
    return next(
      "review",
      ["Download the preparation ZIP", "下载申请准备资料包"],
      [
        "Review the checklist and export the authorized files for manual use in ImmiAccount.",
        "请核对清单并导出已授权文件，以便在 ImmiAccount 手动使用。",
      ],
      go("preparation_package", "student500-step-student500_package")
    );
  }
  if (step === "conditional_supporting_requirements") {
    return {
      ...next(
        "review",
        ["Check requirements and evidence gaps", "查看要求与证据缺口"],
        [
          "Review current source coverage and the information still needed for your circumstances.",
          "请查看当前来源覆盖范围，并确认您的情况还需补充哪些资料。",
        ],
        here("student500-missing")
      ),
      alternative: {
        label: [
          "Edit applicant and supporting information",
          "编辑申请人与支持资料",
        ],
        description: [
          "Open the edit form to update the evidence or circumstances you can report.",
          "打开编辑表单，更新您能提供的证据或情况。",
        ],
        destination: go(
          "conditional_supporting_requirements",
          "student500-step-student500_other"
        ),
      },
    };
  }
  if (
    step === "study_evidence_coe" ||
    (!step &&
      studyMissing &&
      prep?.state === "available" &&
      !node.missingInformationCodes.length &&
      journey.nodes.some(
        (candidate) =>
          (candidate.kind === "school_application" ||
            candidate.kind === "admission_case") &&
          candidate.progress !== "archived" &&
          journey.sources.some(
            (source) =>
              source.key === candidate.sourceKey && source.state === "available"
          )
      ))
  ) {
    if (!preparationAvailable) {
      return next(
        "unavailable",
        ["Study evidence linking is unavailable", "暂无法关联就学证据"],
        [
          "You can review the applicant and study information already recorded in the visa details.",
          "您仍可查看或修改签证记录中的申请人与学习情况。",
        ],
        here("student500-edit-open")
      );
    }
    const records = journey.nodes.filter(
      (entry) =>
        (entry.kind === "school_application" ||
          entry.kind === "admission_case") &&
        entry.progress !== "archived" &&
        journey.sources.some(
          (source) =>
            source.key === entry.sourceKey && source.state === "available"
        )
    );
    if (studyMissing && records.length) {
      const dependency =
        visa && "schoolDependency" in visa ? visa.schoolDependency : null;
      const related =
        dependency?.state === "linked"
          ? records.find((record) =>
              "admissionCaseId" in dependency
                ? record.kind === "admission_case" &&
                  record.targetId === dependency.admissionCaseId
                : record.kind === "school_application" &&
                  record.targetId === dependency.schoolApplicationId
            )
          : undefined;
      const candidate =
        related ?? (records.length === 1 ? records[0] : undefined);
      const record = candidate
        ? [candidate.title, candidate.subtitle].filter(Boolean).join(" · ")
        : null;
      return next(
        "resolve",
        ["Choose a study record to link", "选择要关联的就学记录"],
        [
          (record
            ? `Available record: ${record}. `
            : "This Project has " +
              records.length +
              " available School or Admissions records. ") +
            "Choose the relevant record and save the association. A School Application alone does not establish an Offer or CoE.",
          (record
            ? `可选择：${record}。`
            : `本项目有 ${records.length} 条可用的学校申请或入学记录。`) +
            "请选择相关记录并保存关联。学校申请本身不能证明已有 Offer 或 CoE。",
        ],
        here("prep-study-evidence")
      );
    }
    const verified =
      prep?.schoolContext?.independentlyVerified &&
      prep.schoolContext.studyEvidenceKind === "coe_independently_verified" &&
      prep.schoolContext.current;
    const evidenceReview = next(
      verified ? "review" : "wait",
      ["Review study evidence", "查看学习证据"],
      verified
        ? [
            "The linked association records independent CoE verification. Check the scope of that evidence here.",
            "关联记录包含 CoE 独立核验。请查看证据及其适用范围。",
          ]
        : studyMissing
          ? [
              "No current study association is recorded. Add evidence when you have it. Other preparation can continue.",
              "目前没有有效的就学关联。有材料后再添加，其他准备工作可以继续。",
            ]
          : [
              "The study association is recorded. An independently verified CoE requires separate evidence.",
              "就学关联已记录。独立核验的 CoE 仍需单独的证据。",
            ],
      here("prep-study-evidence")
    );
    return verified
      ? evidenceReview
      : {
          ...evidenceReview,
          alternative: {
            label: ["Continue GS preparation", "继续 GS 准备"],
            destination: go(
              "genuine_student_preparation",
              prep?.drafts.length ? "prep-draft-editor" : "prep-draft-create"
            ),
          },
        };
  }
  if (
    step === "visa_planning" ||
    (!step &&
      node.missingInformationCodes.some((code) => code in circumstanceLabels))
  ) {
    const circumstances = circumstancesGuidance(journey, node);
    return preparationAvailable
      ? {
          ...circumstances,
          parallel: {
            label: ["Continue GS preparation", "继续 GS 准备"],
            description: [
              "You can prepare a draft while other circumstances are still unknown.",
              "部分情况尚未确定时，仍可以先准备草稿。",
            ],
            destination: go(
              "genuine_student_preparation",
              prep?.drafts.length ? "prep-draft-editor" : "prep-draft-create"
            ),
          },
        }
      : circumstances;
  }
  if (
    step === "genuine_student_preparation" ||
    (!step && preparationAvailable)
  ) {
    if (!preparationAvailable) {
      return next(
        "unavailable",
        ["GS preparation is currently unavailable", "暂无法使用 GS 准备"],
        [
          "You can still review the information recorded for this visa.",
          "您仍可查看此签证已记录的资料。",
        ],
        here("student500-detail")
      );
    }
    const latest = prep?.drafts.at(-1);
    const summary = prep?.snapshots.at(-1);
    const summaryAction = summary
      ? {
          alternative: {
            label: [
              "Open the saved preparation summary",
              "查看已保存的准备摘要",
            ] as Copy,
            destination: go(
              "genuine_student_preparation",
              `prep-artifact-${summary.snapshotId}`
            ),
          },
        }
      : {};
    const hasLinkedStudy =
      !!prep?.schoolContext?.current && prep.schoolContext.kind !== "none";
    const verifiedCoe =
      hasLinkedStudy &&
      prep?.schoolContext?.independentlyVerified &&
      prep.schoolContext.studyEvidenceKind === "coe_independently_verified";
    const dependency: Copy = verifiedCoe
      ? ["", ""]
      : hasLinkedStudy
        ? [
            " A study record is linked; separately verified CoE evidence is not recorded.",
            " 已关联就学记录；目前尚无单独核验的 CoE 证据。",
          ]
        : [
            " You can continue this work while waiting for study evidence or an external outcome.",
            " 等待就学证据或外部结果期间，仍可继续此项准备。",
          ];
    if (latest?.stale) {
      return {
        ...next(
          "recover",
          ["Review the previous GS draft", "核对已有 GS 草稿"],
          [
            "An input changed. Review the saved wording and updated information before you explicitly save a new version." +
              dependency[0],
            "草稿依据已变更。请对照当前资料核对已存文字，再明确保存新版本。" +
              dependency[1],
          ],
          here("prep-draft-editor")
        ),
        ...summaryAction,
      };
    }
    if (!step && latest && summary?.stale) {
      return {
        ...next(
          "recover",
          ["Review current preparation", "查看当前准备情况"],
          [
            "The earlier summary needs review after an input change." +
              dependency[0],
            `资料变更后，需核对早期摘要。${dependency[1]}`,
          ],
          go("pre_lodgement", "prep-current-overview")
        ),
        ...summaryAction,
      };
    }
    if (!step && latest && summary && !summary.stale) {
      return {
        ...next(
          "wait",
          ["Preparation is recorded", "准备工作已记录"],
          [
            "Circumstances, a GS draft and a preparation summary are recorded. Check any outstanding external documents and legal or professional verification separately." +
              dependency[0],
            "已记录签证情况、GS 草稿和准备摘要。尚待外部材料及法律或专业核验的事项应另行处理。" +
              dependency[1],
          ]
        ),
        ...summaryAction,
      };
    }
    return {
      ...next(
        "continue",
        latest
          ? ["Review the working GS draft", "核对 GS 工作草稿"]
          : ["Prepare a current GS draft", "准备当前 GS 草稿"],
        [
          "Use authorized information and review gaps or conflicts before using your draft." +
            dependency[0],
          "请使用已授权的资料，并在采用草稿前查看资料缺口或矛盾。" +
            dependency[1],
        ],
        go(
          "genuine_student_preparation",
          latest ? "prep-draft-editor" : "prep-draft-create"
        )
      ),
      ...summaryAction,
    };
  }
  return circumstancesGuidance(journey, node);
}

export type MaterialOrigin = {
  projectId: string;
  nodeId: string;
  taskId?: string;
};

export function materialReturnDestination(
  journey: ProjectJourney | null,
  origin?: MaterialOrigin
): GuidanceDestination | undefined {
  if (
    !journey ||
    !origin ||
    journey.project.id !== origin.projectId ||
    journey.project.status !== "active"
  ) {
    return undefined;
  }
  const readable = (node: ProjectJourneyNode) =>
    node.progress !== "archived" &&
    journey.sources.some(
      (source) => source.key === node.sourceKey && source.state === "available"
    );
  const node = journey.nodes.find(
    (entry) => entry.id === origin.nodeId && readable(entry)
  );
  if (!node?.record) {
    return undefined;
  }
  const taskId = journey.workflowProjection.tasks.some(
    (task) =>
      task.taskId === origin.taskId &&
      task.targetKind === node.targetKind &&
      task.targetId === node.targetId
  )
    ? origin.taskId
    : undefined;
  if (node.kind === "school_application") {
    return {
      view: "applications",
      nodeId: node.id,
      taskId,
      control: "school-supporting-materials",
    };
  }
  if (node.kind === "student500_application") {
    return {
      view: "student500",
      nodeId: node.id,
      taskId,
      control: "prep-facts",
    };
  }
  if (
    node.kind === "admission_case" &&
    "linkedSchoolApplicationId" in node.record
  ) {
    const caseRecord = node.record;
    const school = journey.nodes.find(
      (entry) =>
        entry.kind === "school_application" &&
        entry.targetId === caseRecord.linkedSchoolApplicationId &&
        readable(entry)
    );
    return school && caseRecord.schoolApplicationLinkState === "available"
      ? {
          view: "applications",
          nodeId: school.id,
          control: "school-supporting-materials",
        }
      : {
          view: "admissions",
          nodeId: node.id,
          taskId,
          control: "admissions-detail",
        };
  }
  return undefined;
}

function documentsGuidance(
  journey: ProjectJourney,
  material?: MaterialProgress | null,
  returnToOrigin?: GuidanceDestination
): Guidance {
  const available = journey.sources.find(
    (source) => source.key === "projectDocuments"
  );
  if (available?.state !== "available") {
    return next(
      "unavailable",
      ["Project files are unavailable", "项目文件暂不可用"],
      [
        available?.reasonCode === "project_documents_scanner_unavailable"
          ? "File safety checks are unavailable. You can continue with information already recorded."
          : "Upload is unavailable. You can continue with information already recorded.",
        available?.reasonCode === "project_documents_scanner_unavailable"
          ? "暂无法执行文件安全检查。您仍可继续使用已记录的资料。"
          : "暂无法上传。您仍可继续使用已记录的资料。",
      ]
    );
  }
  const here = (control: string): GuidanceDestination => ({
    view: "documents",
    control,
  });
  const back = returnToOrigin
    ? {
        label: [
          "Return to application materials",
          "返回申请材料",
        ] satisfies Copy,
        destination: { ...returnToOrigin, materialReturn: true },
      }
    : undefined;
  const id = material?.versionId;
  if (id && material?.inspectContent) {
    return {
      ...next(
        "review",
        ["View extracted content", "查看提取内容"],
        [
          "Check the text against the original. Review any suggested Facts or use the original file where your application supports it.",
          "请与原文件核对提取内容，再查看待确认信息，或在申请允许时使用原文件。",
        ],
        here(`project-document-view-content-${id}`)
      ),
      alternative: back,
    };
  }
  switch (material?.phase) {
    case "uploading":
    case "scanning":
    case "extracting":
      return next(
        "wait",
        ["File preparation is in progress", "正在准备文件"],
        ["Wait for the current step to finish.", "请等待当前操作完成。"]
      );
    case "pending":
      return next(
        "continue",
        ["Check the saved file", "检查已保存的文件"],
        [
          "The file is stored privately. Run the safety check before using it.",
          "文件已私密保存。使用前请进行安全检查。",
        ],
        here(`project-document-scan-${id}`)
      );
    case "permission":
      return next(
        "unavailable",
        ["This file is unavailable for preparation", "此文件暂不可用于准备"],
        [
          "The file needs current permission and a valid safety check. You can choose another file.",
          "此文件需要有效授权和安全检查结果。您可选择其他文件。",
        ],
        here("project-document-upload")
      );
    case "rejected":
    case "failed":
      return next(
        "recover",
        ["Choose another supporting file", "选择其他支持文件"],
        [
          "This file cannot be used. Select a different file to continue.",
          "此文件不可使用。请选择其他文件继续。",
        ],
        here("project-document-upload")
      );
    case "clean":
      return {
        ...next(
          "continue",
          ["Extract information for review", "提取资料以供核对"],
          [
            "The file passed its safety check. Extract readable content, or use the original file where the application permits.",
            "文件已通过安全检查。可提取可读内容，或在申请支持时使用原文件。",
          ],
          here(`project-document-extract-${id}`)
        ),
        alternative: back,
      };
    case "review":
      return {
        ...next(
          "review",
          ["Review extracted information", "查看并确认提取的信息"],
          [
            "Confirm only details you recognize. You can then return to the application and select the authorized material.",
            "请仅确认您认可的资料。之后可返回申请并选择已授权的材料。",
          ],
          id ? documentFactsDestination(id) : undefined
        ),
        alternative: back,
      };
    case "complete":
    case "partial":
    case "unsupported":
    case "extraction_failed":
      return next(
        "continue",
        ["Continue preparing your application", "继续准备申请"],
        [
          material.phase === "unsupported"
            ? "Text extraction is unavailable for this file. You can use the original where the application supports it."
            : material.phase === "extraction_failed"
              ? "Extraction failed. You can use the original file where the application supports it."
              : material.phase === "partial"
                ? "Only part of this file could be read. Check the original before relying on the extracted text."
                : "The file was processed. Attach it through the relevant application control.",
          material.phase === "unsupported"
            ? "暂无法提取此文件的文字。申请允许时仍可使用原文件。"
            : material.phase === "extraction_failed"
              ? "提取失败。申请允许时仍可使用原文件。"
              : material.phase === "partial"
                ? "只能读取部分内容。使用提取资料前请核对原文件。"
                : "文件已处理。请通过相应的申请控件添加。",
        ],
        back?.destination
      );
    case "choose":
      return next(
        "continue",
        ["Choose a supporting file", "选择支持文件"],
        [
          "Select a saved file to check its processing results and continue.",
          "选择已保存的文件，查看处理结果并继续。",
        ],
        here("project-document-card-list")
      );
    default:
      return next(
        "start",
        ["Upload supporting materials", "上传支持材料"],
        [
          "Choose a PDF, DOCX, JPG or PNG and authorize its use for preparation in this Project.",
          "选择 PDF、DOCX、JPG 或 PNG，并授权在本项目中用于申请准备。",
        ],
        here("project-document-upload")
      );
  }
}

export function projectGuidance(
  journey: ProjectJourney,
  node: ProjectJourneyNode | null,
  task: WorkflowTaskProjectionV1 | null,
  saved?: BusinessSave | null,
  interaction?: GuidanceInteraction
): Guidance | null {
  if (journey.project.status === "closed" || node?.progress === "archived") {
    return null;
  }
  if (interaction?.view === "documents") {
    return documentsGuidance(
      journey,
      interaction.material,
      interaction.returnToMaterialOrigin
    );
  }
  if (
    journey.project.purpose.state === "unknown" &&
    (!node || node.kind === "route_entry") &&
    (!task || task.stepKey === "project_goal") &&
    (!interaction || interaction.view === "home")
  ) {
    const goal = journey.workflowProjection.tasks.find(
      (entry) =>
        entry.stepKey === "project_goal" &&
        entry.targetId === journey.project.id
    );
    return next(
      "start",
      ["Choose your Project goal", "选择项目目标"],
      [
        "Choose what you want to prepare first. Select Undecided if you want help planning.",
        "请先选择您要准备的事项。如果需要规划帮助，可以选择暂未确定。",
      ],
      journey.project.canEditGoal && goal
        ? { view: "home", taskId: goal.taskId, control: "project-goal-choice" }
        : undefined
    );
  }
  const course = interaction?.course;
  if (
    interaction?.view === "home" &&
    course &&
    task?.stepKey === "school_discovery"
  ) {
    const [en, zh, reasonEn, reasonZh, control] = courseGuideCopy[course.phase];
    return next(
      "review",
      [en, zh],
      [reasonEn, reasonZh],
      control
        ? {
            view: "home",
            nodeId: node?.id,
            taskId: task.taskId,
            resultId: course.resultId,
            control,
          }
        : undefined
    );
  }
  const view = interaction?.view;
  if (
    view === "applications" ||
    view === "admissions" ||
    view === "student500"
  ) {
    const expected = businessKindForView(view);
    if (node?.targetKind !== expected) {
      const source =
        view === "applications"
          ? "schoolApplications"
          : view === "admissions"
            ? "schoolAdmissions"
            : "student500";
      if (
        !journey.sources.some(
          (entry) => entry.key === source && entry.state === "available"
        )
      ) {
        return next(
          "unavailable",
          ["This workflow is currently unavailable", "此流程暂不可用"],
          [
            "Preparation can continue in other available Project tasks.",
            "您可继续处理项目中其他可用的任务。",
          ]
        );
      }
      if (view === "student500") {
        return next(
          "start",
          ["Start Student 500 preparation", "开始学生签证准备"],
          [
            "Open the form, record the applicant and study details you know, then save. You can add supporting evidence afterward. Chat can discuss the Project while this record is being created.",
            "打开表单，填写已知的申请人和学习情况后保存。之后可补充学习证据。创建记录前，对话可讨论整个项目。",
          ],
          { view, control: "student500-create-open" }
        );
      }
      if (view === "admissions") {
        return next(
          "start",
          ["Complete the Admissions form", "填写入学流程表单"],
          [
            "Choose the origin of this case, check the linked School if shown, then save. You can also start with an Offer or CoE you already hold.",
            "请选择记录来源，核对所显示的关联学校，再保存。已有 Offer 或 CoE 也可单独开始。",
          ],
          {
            view,
            nodeId: node?.kind === "school_application" ? node.id : undefined,
            control:
              node?.kind === "school_application"
                ? "admissions-application"
                : "admissions-create-open",
            linkedSchoolId:
              node?.kind === "school_application" ? node.targetId : undefined,
          }
        );
      }
      return next(
        "start",
        ["Start a School Application", "新建学校申请"],
        [
          "Record the institution and course. Leave the intended intake open if you are still deciding.",
          "请填写学校和课程。如仍在考虑，可暂不填写计划入学时间。",
        ],
        { view, control: "school-application-create-open" }
      );
    }
  }
  if (node) {
    if (
      journey.sources.some(
        (source) =>
          source.key === node.sourceKey && source.state !== "available"
      )
    ) {
      return next(
        "unavailable",
        ["This work is temporarily unavailable", "当前工作暂不可用"],
        [
          "Refresh the project or continue other work that is available.",
          "请刷新项目，或继续处理当前可用的其他事项。",
        ]
      );
    }
    const currentSave = currentBusinessSave(journey, node, saved);
    const recommendation =
      node.kind === "school_application"
        ? schoolGuidance(
            journey,
            node,
            interaction?.view === "applications" &&
              task?.stepKey === "school_discovery"
              ? undefined
              : task?.stepKey,
            currentSave
          )
        : node.kind === "admission_case"
          ? admissionGuidance(journey, node, task?.stepKey)
          : node.kind === "student500_application"
            ? visaGuidance(journey, node, task?.stepKey, currentSave)
            : null;
    if (recommendation) {
      const canStartParallelVisa =
        (node.kind === "admission_case" ||
          node.kind === "school_application") &&
        journey.project.purpose.state === "recorded" &&
        journey.project.purpose.goal === "school_and_student_500" &&
        journey.sources.some(
          (source) =>
            source.key === "student500" && source.state === "available"
        ) &&
        !journey.nodes.some(
          (entry) =>
            entry.kind === "student500_application" &&
            entry.progress !== "archived"
        );
      const guidance = canStartParallelVisa
        ? {
            ...recommendation,
            parallel: {
              label: [
                "Start Student 500 preparation",
                "开始学生签证准备",
              ] as Copy,
              description: [
                "You can record your circumstances and draft GS while waiting for school evidence.",
                "等待学校材料期间，您可以先记录个人情况并起草 GS。",
              ] as Copy,
              destination: {
                view: "student500" as const,
                control: "student500-create-open",
              },
            },
          }
        : recommendation;
      if (
        node.kind === "admission_case" &&
        node.record &&
        "preparationVersion" in node.record &&
        node.record.preparationVersion &&
        !node.record.preparationStale
      ) {
        guidance.returnToSchool = {
          label: ["Edit Admissions preparation", "编辑入学准备草稿"],
          description: [
            "Add information you know. Your entries remain customer-reported and requirements remain subject to verification.",
            "请填写您所知道的情况。您填写的资料仍为客户陈述，要求仍需核实。",
          ],
          destination: focus(node, "admissions", "admissions-edit-open"),
        };
      }
      if (
        node.kind === "student500_application" &&
        node.record &&
        "schoolDependency" in node.record &&
        node.record.schoolDependency.state === "linked" &&
        "schoolApplicationId" in node.record.schoolDependency
      ) {
        const schoolId = node.record.schoolDependency.schoolApplicationId;
        const school = journey.nodes.find(
          (entry) =>
            entry.kind === "school_application" &&
            entry.targetId === schoolId &&
            entry.progress !== "archived"
        );
        if (
          school &&
          journey.sources.some(
            (source) =>
              source.key === "schoolApplications" &&
              source.state === "available"
          )
        ) {
          guidance.returnToSchool = {
            label: [
              "Return to linked School Application",
              "返回关联的学校申请",
            ],
            destination: focus(
              school,
              "applications",
              "school-application-detail"
            ),
          };
        }
      }
      const needsMaterials =
        recommendation.destination?.control === "school-supporting-materials" ||
        recommendation.destination?.control === "admissions-requirements" ||
        recommendation.destination?.control === "student500-missing" ||
        recommendation.destination?.control === "prep-study-evidence" ||
        recommendation.destination?.control === "prep-facts";
      if (
        needsMaterials &&
        journey.sources.some(
          (source) =>
            source.key === "projectDocuments" && source.state === "available"
        )
      ) {
        return {
          ...guidance,
          upload: {
            label: ["Upload supporting materials", "上传支持材料"],
            description: [
              "Open Project files and return to this application after processing.",
              "打开项目文件，处理后返回此申请。",
            ],
            destination: {
              view: "documents",
              nodeId: node.id,
              control: "project-document-upload",
            },
          },
        };
      }
      return guidance;
    }
  }
  if (task?.stepKey === "school_discovery") {
    const recorded = journey.nodes.find(
      (entry) =>
        entry.kind === "school_application" && entry.progress !== "archived"
    );
    if (recorded) {
      return {
        ...next(
          "continue",
          ["Review a saved School choice", "查看已保存的学校选择"],
          [
            "A course choice is saved in this Project. Check its source and intake in the application. The saved choice does not independently verify course details or admission.",
            "此项目已有保存的课程选择。请在学校申请中检查课程来源和计划入学时间。保存选择不代表课程信息已经独立核实或已获录取。",
          ],
          focus(recorded, "applications", "school-application-detail")
        ),
        alternative: {
          label: [
            "Research courses in this conversation",
            "在当前对话中研究课程",
          ],
          destination: { view: "home", openCourseChat: true },
        },
      };
    }
    return {
      ...next(
        "start",
        ["Research courses in this conversation", "在当前对话中研究课程"],
        [
          "Ask this Project conversation to research public courses. You can also enter a course you already know.",
          "在当前项目对话中研究公开课程。您也可以直接录入已知课程。",
        ],
        { view: "home", openCourseChat: true }
      ),
      alternative: journey.sources.some(
        (source) =>
          source.key === "schoolApplications" && source.state === "available"
      )
        ? {
            label: ["Enter a course you already know", "录入已知课程"],
            destination: {
              view: "applications",
              control: "school-application-create-open",
            },
          }
        : undefined,
    };
  }
  const goal = journey.project.purpose;
  const research = journey.workflowProjection.tasks.find(
    (entry) =>
      entry.targetKind === "project" &&
      entry.stepKey === "school_discovery" &&
      entry.applicability === "applicable"
  );
  const visaFirst = goal.state === "recorded" && goal.goal === "student_500";
  const eligible = journey.nodes.filter(
    (entry) =>
      entry.record &&
      entry.progress !== "archived" &&
      journey.sources.some(
        (source) =>
          source.key === entry.sourceKey && source.state === "available"
      )
  );
  const resume = visaFirst
    ? eligible.find((entry) => entry.kind === "student500_application")
    : (eligible.find(
        (entry) =>
          entry.kind === "school_application" || entry.kind === "admission_case"
      ) ?? eligible[0]);
  if (resume) {
    return next(
      "continue",
      [`Continue ${resume.title}`, `继续 ${resume.title}`],
      [
        "Open the recorded matter and see the next action for it. You can also choose another matter in the workflow list.",
        "打开已记录的事项查看下一步，或在流程列表中选择其他事项。",
      ],
      { nodeId: resume.id, view: "home" }
    );
  }
  if (
    visaFirst &&
    journey.sources.some(
      (source) => source.key === "student500" && source.state === "available"
    )
  ) {
    return next(
      "start",
      ["Start Student 500 preparation", "开始学生签证准备"],
      [
        "Record your current circumstances and study route. A school application is optional.",
        "请记录您的当前情况和学习路径。您可以独立准备签证。",
      ],
      { view: "student500", control: "student500-create-open" }
    );
  }
  return research
    ? next(
        "start",
        ["Explore courses", "探索课程"],
        [
          "Compare courses and save your choice only once you decide what to prepare.",
          "请先比较课程，确定后再保存您的选择。",
        ],
        {
          view: "home",
          taskId: research.taskId,
          control: "course-research-workspace",
        }
      )
    : null;
}

/** Select outstanding work across authorized matters independently of the viewed task. */
export function recommendedProjectGuidance(
  journey: ProjectJourney
): Guidance | null {
  if (journey.project.status === "closed") {
    return null;
  }
  const ranked = journey.nodes
    .flatMap((node) => {
      if (
        node.kind === "route_entry" ||
        !node.record ||
        node.progress === "archived"
      ) {
        return [];
      }
      const guidance = projectGuidance(journey, node, null);
      if (!guidance) {
        return [];
      }
      const categoryPriority: Record<Guidance["category"], number> = {
        recover: 4,
        resolve: 3,
        start: 2,
        continue: 2,
        review: 0,
        wait: 0,
        unavailable: 0,
      };
      // A current Admissions draft still needs affirmative confirmation.
      const rank =
        guidance.destination?.control === "admissions-draft" &&
        guidance.category === "review"
          ? 3
          : categoryPriority[guidance.category];
      return [{ guidance, rank }];
    })
    .sort((a, b) => b.rank - a.rank);
  if (ranked[0]?.rank) {
    return ranked[0].guidance;
  }
  if (ranked.length) {
    return (
      ranked.find(({ guidance }) => guidance.category === "wait")?.guidance ??
      next(
        "wait",
        [
          "Review recorded preparation or outstanding dependencies",
          "查看已记录的准备工作或待处理事项",
        ],
        [
          "There is no new required action identified here. Open a matter to check its preparation, external evidence or professional verification.",
          "当前未识别出新增必做事项。可打开具体事项查看准备记录、外部材料或专业核验。",
        ]
      )
    );
  }
  return projectGuidance(journey, null, null);
}
