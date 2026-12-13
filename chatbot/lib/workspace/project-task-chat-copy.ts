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
    switch (step) {
      case "identity_contact_family":
        return zh
          ? ["身份和家庭资料还缺什么？"]
          : ["What identity or family information is missing?"];
      case "education_employment_history":
        return zh
          ? ["根据已上传的简历总结我的教育和工作经历。"]
          : ["Summarize my education and employment from my uploaded CV."];
      case "study_evidence_coe":
        return zh
          ? ["我的 CoE 还需要补充什么？", "帮我核对课程和开学日期。"]
          : [
              "What is missing from my CoE information?",
              "Help me check my course and start date.",
            ];
      case "english_evidence":
        return zh
          ? ["我还需要哪些英语证明？", "帮我看懂已上传的英语成绩。"]
          : [
              "What English evidence do I still need?",
              "Help me understand my uploaded English result.",
            ];
      case "financial_capacity":
        return zh
          ? ["我还需要补充哪些资金信息？", "怎样填写家人的资金支持？"]
          : [
              "What financial information is still missing?",
              "How should I record financial support from my family?",
            ];
      case "genuine_student_preparation":
        return zh
          ? ["帮我核对 GS 草稿。", "怎样结合我的经历说明课程选择？"]
          : [
              "Help me review my GS draft.",
              "How can I explain my course choice using my background?",
            ];
      case "conditional_supporting_requirements":
        return zh
          ? ["我还需要准备哪些保险或其他证明？"]
          : ["What cover or other supporting information is still needed?"];
      case "pre_lodgement":
        return zh
          ? ["递交前还有哪些资料要核对？"]
          : ["What should I check before applying?"];
      case "preparation_package":
        return zh
          ? ["下载资料包后，我应该怎样使用？"]
          : ["How do I use the preparation package after downloading it?"];
      default:
        break;
    }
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
