import type {
  ProjectWorkflowKind,
  ProjectWorkflowStepKey,
} from "./project-workflows";

export function taskQuestions(
  locale: string,
  kind: ProjectWorkflowKind,
  step: ProjectWorkflowStepKey
): string[] {
  const zh = locale.startsWith("zh");
  if (step === "school_discovery") {
    return zh
      ? ["帮我比较适合预算的课程。", "选择课程时我需要考虑什么？"]
      : [
          "Help me compare courses within my budget.",
          "What should I consider when choosing a course?",
        ];
  }
  if (kind === "school_admissions") {
    return zh
      ? ["我应该如何准备学校申请材料？", "Offer 和 CoE 有什么区别？"]
      : [
          "How should I prepare my school application?",
          "What is the difference between an Offer and a CoE?",
        ];
  }
  if (kind === "student_500") {
    return zh
      ? ["帮我检查已填写的签证准备信息。", "请解释 Genuine Student 材料准备。"]
      : [
          "Help me review my visa preparation information.",
          "Explain Genuine Student preparation.",
        ];
  }
  return zh
    ? ["我现在还需要补充哪些申请资料？", "请解释下一步需要做什么。"]
    : [
        "What information do I still need to provide?",
        "Please explain what I should do next.",
      ];
}

/** Suggestions prepare a draft only; an existing draft is never replaced. */
export function prepareTaskSuggestion(
  current: string,
  suggestion: string
): string {
  return current.trim() ? current : suggestion;
}
