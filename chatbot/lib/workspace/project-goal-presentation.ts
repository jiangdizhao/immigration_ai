import type { ProjectPurpose } from "../projects/project-goal";

const PREPARATION_VIEWS = ["applications", "admissions", "student500"] as const;

/** Intent orders the existing work. It never filters a record or decides applicability. */
export function projectPreparationOrder(purpose: ProjectPurpose) {
  return purpose.state === "recorded" && purpose.goal === "student_500"
    ? (["student500", "applications", "admissions"] as const)
    : PREPARATION_VIEWS;
}

const goalCopy = {
  en: {
    title: "Project goal",
    prompt: "What would you like to work on?",
    labels: {
      school: "Apply to Australian schools or courses",
      student_500: "Prepare a Student 500 visa application",
      school_and_student_500:
        "Apply to schools and prepare a Student 500 visa application",
      undecided: "Not sure yet — I would like help planning",
    },
    unset: "No goal set",
    choose: "Choose your goal",
    save: "Save goal",
    saving: "Saving…",
    change: "Change goal",
    conflict: "The project changed. Refresh before saving your goal.",
    failed: "We couldn’t confirm the save. Try again.",
    next: "Where to start",
    planning:
      "You can ask the Project assistant to help you explore your options.",
    actions: {
      applications: "Open school applications",
      admissions: "Open admissions or record an existing Offer or CoE",
      student500: "Open Student 500 preparation",
    },
  },
  zh: {
    title: "项目目标",
    prompt: "您希望先做什么？",
    labels: {
      school: "申请澳洲学校或课程",
      student_500: "申请学生签证",
      school_and_student_500: "申请学校及学生签证",
      undecided: "暂未确定，希望 AI 帮我规划",
    },
    unset: "尚未设置目标",
    choose: "请选择目标",
    save: "保存目标",
    saving: "正在保存…",
    change: "更改目标",
    conflict: "项目已更新。请刷新后再保存目标。",
    failed: "暂时无法确认是否已保存。请重试。",
    next: "从这里开始",
    planning: "您可以请项目 AI 助手帮助您了解不同选择。",
    actions: {
      applications: "打开学校申请",
      admissions: "打开入学准备或记录已有录取通知书或 CoE",
      student500: "打开学生签证准备",
    },
  },
  "zh-TW": {
    title: "專案目標",
    prompt: "您希望先做什麼？",
    labels: {
      school: "申請澳洲學校或課程",
      student_500: "申請學生簽證",
      school_and_student_500: "申請學校及學生簽證",
      undecided: "暫未確定，希望 AI 幫我規劃",
    },
    unset: "尚未設定目標",
    choose: "請選擇目標",
    save: "儲存目標",
    saving: "正在儲存…",
    change: "變更目標",
    conflict: "專案已更新。請重新整理後再儲存目標。",
    failed: "暫時無法確認是否已儲存。請重試。",
    next: "從這裡開始",
    planning: "您可以請專案 AI 助手幫助您了解不同選擇。",
    actions: {
      applications: "開啟學校申請",
      admissions: "開啟入學準備或記錄已有錄取通知書或 CoE",
      student500: "開啟學生簽證準備",
    },
  },
};

export function projectGoalCopy(locale: string) {
  const language = locale.toLowerCase();
  if (
    language === "zh-tw" ||
    language === "zh-hant" ||
    language.startsWith("zh-hant-")
  ) {
    return goalCopy["zh-TW"];
  }
  return language.startsWith("zh") ? goalCopy.zh : goalCopy.en;
}

export function projectGoalLabel(purpose: ProjectPurpose, locale: string) {
  const copy = projectGoalCopy(locale);
  return purpose.state === "recorded" ? copy.labels[purpose.goal] : copy.unset;
}
