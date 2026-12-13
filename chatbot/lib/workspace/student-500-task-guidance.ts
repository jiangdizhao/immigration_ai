import { getProjectWorkflowCopy } from "./project-workflow-copy";
import type { Guidance, GuidanceDestination } from "./project-guidance";
import type { ProjectJourney, ProjectJourneyNode } from "./project-journey";
import {
  STUDENT_500_TASK_ORDER,
  type WorkflowTaskProjectionV1,
} from "./project-workflows";

type StudentTask = (typeof STUDENT_500_TASK_ORDER)[number];
type Operation = {
  title: Guidance["title"];
  control: string;
  revealControl?: string;
};

const circumstances: Partial<
  Record<StudentTask, readonly [string, Operation][]>
> = {
  visa_planning: [
    [
      "as_of_date",
      {
        title: ["Enter the planned application date", "填写申请日期"],
        control: "student500-edit-as-of-date",
      },
    ],
    [
      "application_place",
      {
        title: ["Confirm the application location", "确认递交地点"],
        control: "student500-edit-application-place",
      },
    ],
    [
      "current_visa_subclass",
      {
        title: ["Enter the current visa subclass", "填写当前签证类别"],
        control: "student500-edit-current-visa",
      },
    ],
    [
      "immigration_history",
      {
        title: ["Confirm visa history", "确认签证历史"],
        control: "student500-edit-history-declaration",
      },
    ],
  ],
  identity_contact_family: [
    [
      "applicant_age_band",
      {
        title: ["Confirm the applicant's age range", "确认申请人年龄范围"],
        control: "student500-edit-age-band",
      },
    ],
    [
      "dependants",
      {
        title: ["Confirm accompanying family", "确认随行家属"],
        control: "student500-edit-dependants",
      },
    ],
  ],
  study_evidence_coe: [
    [
      "study_evidence_route",
      {
        title: ["Confirm the study evidence route", "确认学习证据路径"],
        control: "student500-edit-entry-route",
      },
    ],
    [
      "linked_school_application",
      {
        title: ["Choose the related school application", "选择关联的学校申请"],
        control: "student500-edit-school-application-field",
      },
    ],
  ],
};

const detailOperations: Partial<
  Record<StudentTask, readonly [string, Operation][]>
> = {
  identity_contact_family: [
    [
      "identity_details",
      {
        title: ["Complete passport details", "补充护照资料"],
        control: "student500-gap-identity_details",
      },
    ],
  ],
  study_evidence_coe: [
    [
      "course_date_conflict",
      {
        title: ["Correct the course dates", "核对课程起止日期"],
        control: "student500-field-courseStart",
      },
    ],
    [
      "study_details",
      {
        title: ["Complete course and provider details", "补充课程与院校资料"],
        control: "student500-gap-study_details",
      },
    ],
    [
      "study_objective",
      {
        title: ["Enter the study objective", "填写学习目标"],
        control: "student500-field-studyObjective",
      },
    ],
  ],
  education_employment_history: [
    [
      "education_history",
      {
        title: ["Record your education", "填写教育经历"],
        control: "student500-field-educationHistory",
      },
    ],
    [
      "employment_history",
      {
        title: ["Record your employment history", "填写工作经历"],
        control: "student500-field-employmentHistory",
      },
    ],
    [
      "applicant_background",
      {
        title: ["Add applicant background", "补充申请人背景"],
        control: "student500-field-background",
      },
    ],
  ],
  english_evidence: [
    [
      "english_details",
      {
        title: [
          "Complete test details or record an exemption",
          "补充英语成绩或豁免依据",
        ],
        control: "student500-gap-english_details",
      },
    ],
  ],
  financial_capacity: [
    [
      "finance_details",
      {
        title: [
          "Complete the funding amounts and sources",
          "补充资金金额与来源",
        ],
        control: "student500-gap-finance_details",
      },
    ],
    [
      "finance_income_evidence",
      {
        title: [
          "Record the supporting income and contributor",
          "补充收入金额及资助人",
        ],
        control: "student500-funding-arrangements",
      },
    ],
    [
      "funding_clarification",
      {
        title: [
          "Check ownership and access to funds",
          "核对资金归属及支配条件",
        ],
        control: "student500-funding-arrangements",
      },
    ],
  ],
  conditional_supporting_requirements: [
    [
      "health_cover",
      {
        title: ["Record health cover details", "填写海外学生健康保险资料"],
        control: "student500-field-healthCover",
      },
    ],
  ],
};

const declarationOperations: Partial<
  Record<StudentTask, readonly [string, Guidance["title"]]>
> = {
  english_evidence: [
    "english_evidence",
    ["Confirm English evidence held", "确认英语材料持有情况"],
  ],
  financial_capacity: [
    "financial_evidence",
    ["Confirm financial evidence held", "确认资金材料持有情况"],
  ],
  conditional_supporting_requirements: [
    "oshc_evidence",
    ["Confirm health cover held", "确认保险材料持有情况"],
  ],
};

function taskGuide(
  journey: ProjectJourney,
  task: WorkflowTaskProjectionV1,
  node: ProjectJourneyNode
): Guidance {
  const step = task.stepKey as StudentTask;
  const record = node.record;
  if (!record || !("preparation" in record)) {
    return {
      category: "unavailable",
      title: ["Application unavailable", "申请暂不可用"],
      reason: ["Try opening the application again.", "请重新打开申请。"],
    };
  }
  const hasSource = (key: ProjectJourney["sources"][number]["key"]) =>
    journey.sources.some(
      (source) => source.key === key && source.state === "available"
    );
  const destination = (
    op: Pick<Operation, "control" | "revealControl">
  ): GuidanceDestination => ({
    view: "student500",
    nodeId: node.id,
    taskId: task.taskId,
    control: op.control,
    revealControl: op.revealControl,
  });
  const action = (
    op: Operation,
    reason: Guidance["reason"],
    category: Guidance["category"] = "resolve"
  ): Guidance => ({
    category,
    title: op.title,
    reason,
    destination: destination(op),
  });
  const missing = (code: string) =>
    record.missingInformationCodes.includes(code);
  const context = circumstances[step]?.find(([code]) => missing(code))?.[1];
  if (context) {
    return action({ ...context, revealControl: "student500-edit-open" }, [
      "Review the circumstances and save the information you can confirm.",
      "请核对申请情况，并保存您能确认的信息。",
    ]);
  }

  if (step === "genuine_student_preparation") {
    if (!hasSource("student500Preparation")) {
      return {
        category: "unavailable",
        title: ["GS preparation is unavailable", "GS 准备暂不可用"],
        reason: ["Other preparation can continue.", "您可以继续其他准备工作。"],
      };
    }
    const draft = record.preparation.drafts.reduce<
      (typeof record.preparation.drafts)[number] | undefined
    >(
      (latest, item) =>
        !latest || item.version > latest.version ? item : latest,
      undefined
    );
    return draft
      ? action(
          {
            title: draft.stale
              ? ["Review the GS draft after changes", "按最新资料核对 GS 草稿"]
              : ["Open saved GS responses", "查看已保存的 GS 回答"],
            control: "student500-gs-responses",
          },
          [
            "Check the applicable responses and save any changes.",
            "请核对适用的问题，修改后保存。",
          ],
          draft.stale ? "recover" : "review"
        )
      : action(
          {
            title: ["Open GS drafting", "打开 GS 草稿准备"],
            control: "student500-gs-information",
          },
          [
            "Use the drafting controls to prepare answers from the saved information.",
            "请使用草稿操作，根据已保存的资料准备回答。",
          ],
          "start"
        );
  }

  const progress = record.savedProgress;
  if (!progress && step !== "visa_planning") {
    return {
      category: "unavailable",
      title: ["Saved preparation is unavailable", "暂无法读取准备资料"],
      reason: [
        "Try refreshing this workspace or continue other preparation.",
        "可刷新此工作区，或继续其他准备工作。",
      ],
    };
  }
  if (
    step === "study_evidence_coe" &&
    record.coeStatus === "reported_not_held"
  ) {
    const wait: Guidance = {
      category: "wait",
      title: ["CoE is still outstanding", "CoE 尚待取得"],
      reason: [
        "Continue other preparation while you wait.",
        "等待材料期间，可继续其他准备工作。",
      ],
    };
    if (hasSource("projectDocuments")) {
      wait.upload = {
        label: ["Add study evidence when available", "有学习材料后添加"],
        destination: destination({
          control: "student500-step-upload",
        }),
      };
    }
    return wait;
  }
  const detail = detailOperations[step]?.find(([code]) =>
    progress?.detailGaps?.includes(code)
  )?.[1];
  if (detail) {
    return action(detail, [
      "Check the highlighted section and save your entries.",
      "请核对标出的位置，填写后保存。",
    ]);
  }
  const declaration = declarationOperations[step];
  if (declaration && missing(declaration[0])) {
    return action(
      { title: declaration[1], control: "student500-evidence-declaration" },
      [
        "Select whether you hold the evidence and save once with your details.",
        "请申报是否持有材料，并与资料一并保存。",
      ]
    );
  }
  if (step === "study_evidence_coe" && record.coeStatus === "unknown") {
    return action(
      {
        title: ["Confirm whether you hold a CoE", "确认 CoE 持有情况"],
        control: "student500-evidence-declaration",
      },
      [
        "Record what you currently hold. You can continue other preparation either way.",
        "请如实申报目前持有情况。其他准备工作可以继续。",
      ]
    );
  }
  if (step === "pre_lodgement") {
    return action(
      {
        title: ["Inspect outstanding preparation items", "查看待办事项"],
        control: "student500-review-items",
      },
      [
        "Check remaining entries, evidence and official requirements.",
        "请核对尚待补充的资料、材料和官方要求。",
      ],
      "review"
    );
  }
  if (step === "preparation_package") {
    return action(
      {
        title: ["Find the download button", "定位资料包下载"],
        control: "student500-download-package",
      },
      [
        "Review the selected materials and use the download button to save the preparation ZIP.",
        "请核对已选材料，使用下载按钮保存准备资料包。",
      ],
      "review"
    );
  }
  return {
    category: "review",
    title: ["Information recorded", "本步骤资料已记录"],
    reason: [
      "Check remaining external requirements in Final Preparation Review.",
      "外部要求请在最终检查中核对。",
    ],
  };
}

export function student500TaskGuidance(
  journey: ProjectJourney,
  node: ProjectJourneyNode | null,
  selected: WorkflowTaskProjectionV1 | null
): { current: Guidance; next?: Guidance } | null {
  const index = STUDENT_500_TASK_ORDER.findIndex(
    (key) => key === selected?.stepKey
  );
  if (
    index < 0 ||
    selected?.targetKind !== "student500_application" ||
    node?.kind !== "student500_application" ||
    selected.targetId !== node.targetId ||
    selected.projectId !== journey.project.id ||
    node.progress === "archived" ||
    journey.project.status !== "active" ||
    !journey.sources.some(
      (source) => source.key === node.sourceKey && source.state === "available"
    )
  ) {
    return null;
  }

  const current = taskGuide(journey, selected, node);
  for (const step of STUDENT_500_TASK_ORDER.slice(index + 1)) {
    const task = journey.workflowProjection.tasks.find(
      (entry) =>
        entry.stepKey === step &&
        entry.targetKind === selected.targetKind &&
        entry.targetId === selected.targetId &&
        entry.applicability !== "not_applicable"
    );
    if (!task) continue;
    const candidate = taskGuide(journey, task, node);
    if (
      !candidate.destination ||
      (candidate.category === "review" &&
        step !== "pre_lodgement" &&
        step !== "preparation_package")
    )
      continue;
    return {
      current,
      next: {
        ...candidate,
        title: [
          `Continue to ${getProjectWorkflowCopy("en").stepTitles[step]}`,
          `继续：${getProjectWorkflowCopy("zh-CN").stepTitles[step]}`,
        ],
      },
    };
  }
  return { current };
}
