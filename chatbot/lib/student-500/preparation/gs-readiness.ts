import type { Student500PreparationDetails } from "../preparation-details";
import type {
  Applicability,
  Finding,
  PositivePreparationCheck,
} from "../optimization-contracts";

export const gsInputs = {
  background: ["Current circumstances and ties", "目前情况及个人联系"],
  educationHistory: ["Education and qualifications", "教育与学历"],
  employmentHistory: [
    "Work history or confirm no employment",
    "工作经历或确认无工作经历",
  ],
  provider: ["Education provider", "院校"],
  course: ["Course", "课程"],
  studyObjective: [
    "Personal reasons for Australia, this course and provider",
    "选择澳洲、该课程和院校的个人原因",
  ],
  gsUnderstanding: [
    "Course requirements and study arrangements",
    "课程要求及学习安排",
  ],
  gsBenefits: ["How this course will benefit you", "课程对你的具体帮助"],
  gsFutureUse: [
    "Identify how the plan uses your studies",
    "确认毕业计划中如何运用所学",
  ],
  gsFuture: ["Your plans after studying", "毕业后的个人计划"],
  gsOther: ["Other information or confirm none", "其他信息或确认没有"],
  previousStudentVisa: [
    "Previous Student visas, application location and current visa",
    "曾持学生签证情况、递交地点和当前签证",
  ],
  gsVisaExplanation: [
    "Explain your visa history or change of visa",
    "说明签证经历或转签原因",
  ],
  otherConflict: [
    "Clear the extra notes or select additional information",
    "清空其他内容，或选择有其他信息",
  ],
  workConflict: [
    "Check the no-work choice against work entries or evidence",
    "核对无工作经历选项与已填信息或工作证明",
  ],
  conflict: ["Resolve conflicting study details", "核对并更正冲突的课程资料"],
  confirmation: ["Confirm your notes and save", "确认所填内容并保存"],
  funding: ["Funding arrangements", "资金安排"],
  ties: ["Family and community ties", "家庭及社区联系"],
  dates: ["Course dates", "课程日期"],
} as const;
type Key = keyof typeof gsInputs;
export type GsReadiness = {
  ready: boolean;
  questions: {
    applicability: Applicability;
    available: Key[];
    missing: Key[];
    optional: Key[];
  }[];
};
function usable(input?: string) {
  const v = input?.normalize("NFKC").trim().toLowerCase();
  return (
    !!v &&
    /\p{L}/u.test(v) &&
    !/^(?:n\/?a|none|no|tbd|tbc|nil|unknown|test|todo|pending|placeholder|not applicable|not sure|something|asdf|无|不适用|待定|暂无|不知道|测试|待补充|未填写|没有|待填写|待确认|略)[.!?。…\s]*$/iu.test(
      v
    ) &&
    !/^(.)\1+$/u.test(v) &&
    !/^https?:\/\//i.test(v)
  );
}
/** Uses saved, specifically confirmed notes. Text syntax alone cannot establish intent. */
export function assessGs(
  d: Student500PreparationDetails,
  extra: Applicability,
  findings: Finding[],
  positives: PositivePreparationCheck[]
): GsReadiness {
  const questions: GsReadiness["questions"] = Array.from(
    { length: 5 },
    (_, i) => ({
      applicability: i === 4 ? extra : "applicable",
      available: [],
      missing: [],
      optional: [],
    })
  );
  function record(i: number, k: Key, ok: boolean, optional = false) {
    const q = questions[i];
    (ok ? q.available : optional ? q.optional : q.missing).push(k);
  }
  const has = (id: string, fields: string[]) =>
    positives.some(
      (p) =>
        p.requirementId === id &&
        p.kind === "supported_field" &&
        fields.includes(p.field ?? "") &&
        usable(p.value)
    );
  record(0, "background", usable(d.background));
  record(
    0,
    "educationHistory",
    usable(d.educationHistory) ||
      has("education", ["education_record", "qualification"])
  );
  record(
    0,
    "employmentHistory",
    d.employmentStatus === "no_work" ||
      usable(d.employmentHistory) ||
      has("employment_support", ["employment_record", "employment_role"])
  );
  record(0, "ties", usable(d.dependants), true);
  record(
    0,
    "funding",
    usable(d.fundingSource) ||
      usable(d.fundingIntentions) ||
      !!d.fundingContributions?.some((f) => !!f.amount && !!f.currency),
    true
  );
  record(1, "provider", usable(d.provider));
  record(1, "course", usable(d.course));
  record(1, "dates", !!d.courseStart && !!d.courseEnd, true);
  if (
    findings.some(
      (f) => f.classification === "issue" && f.step === "student500_study"
    )
  )
    questions[1].missing.push("conflict");
  const seen = new Set(
    [
      d.course,
      d.provider,
      d.background,
      d.educationHistory,
      d.employmentHistory,
    ]
      .map((v) => v?.trim().toLowerCase())
      .filter(Boolean)
  );
  function note(
    index: number,
    key:
      | "studyObjective"
      | "gsUnderstanding"
      | "gsBenefits"
      | "gsFuture"
      | "gsOther"
      | "gsVisaExplanation"
  ) {
    const value = d[key]?.trim().toLowerCase();
    record(index, key, usable(value) && !seen.has(value));
    if (value) seen.add(value);
  }
  note(1, "studyObjective");
  note(1, "gsUnderstanding");
  note(2, "gsBenefits");
  note(2, "gsFuture");
  record(2, "gsFutureUse", !!d.gsFutureUse);
  if (d.gsOtherStatus === "none" && d.gsOther?.trim())
    questions[3].missing.push("otherConflict");
  else if (d.gsOtherStatus === "none") record(3, "gsOther", true);
  else note(3, "gsOther");
  if (extra === "unknown") record(4, "previousStudentVisa", false);
  if (extra === "applicable") note(4, "gsVisaExplanation");
  if (
    d.employmentStatus === "no_work" &&
    (usable(d.employmentHistory) ||
      has("employment_support", ["employment_role", "employment_record"]))
  )
    questions[0].missing.push("workConflict");
  if (d.gsNotesConfirmed !== "confirmed")
    questions[0].missing.push("confirmation");
  return { ready: questions.every((q) => !q.missing.length), questions };
}
