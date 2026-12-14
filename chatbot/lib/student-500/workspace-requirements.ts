import type { Student500WorkspaceStep } from "@/lib/projects/stage-keys";
import { baselineParameters } from "./requirement-parameters";

const homeAffairs =
  "https://immi.homeaffairs.gov.au/visas/getting-a-visa/visa-listing/student-500";
export const student500Checklist =
  "https://immi.homeaffairs.gov.au/visas/web-evidentiary-tool";
export const immiAccountLoginUrl = "https://online.immi.gov.au/lusc/login";
export const immiAccountAttachmentsUrl =
  "https://immi.homeaffairs.gov.au/help-support/applying-online-or-on-paper/online/attach-documents-to-your-application";

import baseline from "./requirements-baseline.json";
export const student500SourceChecked = baseline.reviewedOn;

export const student500StepNames: Record<
  Student500WorkspaceStep,
  [string, string]
> = {
  student500_planning: [
    "Planning and visa circumstances",
    "申请规划与签证情况",
  ],
  student500_identity: ["Identity, contact and family", "身份、联系及家庭"],
  student500_education: ["Education and employment history", "教育与工作经历"],
  student500_study: ["Study and CoE", "课程与 CoE"],
  student500_english: ["English evidence", "英语证明"],
  student500_finance: ["Financial capacity", "资金能力"],
  student500_gs: ["Genuine Student", "真实学生（GS）"],
  student500_other: ["Insurance, health and character", "保险、健康与品行"],
  student500_review: ["Final preparation review", "最终检查"],
  student500_package: ["Application package", "申请资料包"],
};

export const student500WorkspaceSources: Record<
  Student500WorkspaceStep,
  { url: string; role: "guidance" | "instrument"; en: string; zh: string }
> = {
  student500_planning: {
    url: homeAffairs,
    role: "guidance",
    en: "Check where you can lodge based on your current visa and circumstances. Record your planned application location, visa history and study objective.",
    zh: "根据当前签证及个人情况核对递交地点限制，记录拟递交地点、签证历史及学习目标。",
  },
  student500_identity: {
    url: homeAffairs,
    role: "guidance",
    en: "Use your current passport and record any previous names. Provide evidence of family relationships where relevant. List accompanying and non-accompanying family members as requested in ImmiAccount.",
    zh: "请使用现有护照并记录曾用名。按实际情况准备亲属关系证明，并按 ImmiAccount 要求填写随行及不随行的家庭成员。",
  },
  student500_education: {
    url: homeAffairs,
    role: "guidance",
    en: "Record qualifications and dates alongside employment, self-employment and any gaps. Transcripts, completion records and employment evidence may support the Genuine Student responses.",
    zh: "记录学历及日期，以及雇佣、自雇和空档情况。成绩单、毕业证明及工作材料可支持 GS 回答。",
  },
  student500_study: {
    url: homeAffairs,
    role: "guidance",
    en: "The usual enrolment evidence is a valid CoE for every intended full-time CRICOS course. Home Affairs lists specific alternatives for some applicants. Check the recorded details against the actual evidence.",
    zh: "通常每门拟就读的 CRICOS 全日制课程都需要有效 CoE。澳洲内政部列出了部分申请人可用的替代证明。请与实际文件核对。",
  },
  student500_english: {
    url: "https://www.legislation.gov.au/F2025L00906/asmade/text",
    role: "instrument",
    en: "If test evidence applies, use the instrument's table for your test date and pathway. Reduced thresholds and exemptions depend on circumstances. The two-year period can run to lodgement or decision depending on when evidence is provided.",
    zh: "需要考试证明时，按考试日期和课程路径核对法规表格。降分及豁免取决于实际条件。两年期限的截止日取决于证明何时提供。",
  },
  student500_finance: {
    url: "https://www.legislation.gov.au/F2019L01366/latest",
    role: "instrument",
    en: "Under the standard funds route, check travel, tuition after evidenced payments and living costs. Use the amounts in the dated preparation check for the relevant household members. Check shorter stays, any fee exception and actual access to funds separately.",
    zh: "标准资金路径需核对旅费、扣除有凭证付款后的学费及生活费。各家庭成员的参考金额以本次准备检查中的适用版本为准。另需核对短期停留、费用例外及资金实际支配权限。",
  },
  student500_gs: {
    url: `${homeAffairs}/genuine-student-requirement`,
    role: "guidance",
    en: "Prepare English responses about current circumstances, the course and provider, expected benefits and other relevant information. Check the word limit shown beside each response. An additional question may apply based on past visas or an onshore application.",
    zh: "请以英文准备现状、选择课程及院校的原因、课程带来的益处及其他情况。请核对每题旁显示的词数上限。签证历史或澳洲境内递交情况可能触发额外问题。",
  },
  student500_other: {
    url: homeAffairs,
    role: "guidance",
    en: "Check OSHC and any exception for everyone included in the application. Review health, character, under-18 welfare and family documentation according to your circumstances.",
    zh: "核对所有申请人的海外学生健康保险及可能的例外情况，并按个人情况核对健康、品行、未成年福利及家庭成员材料。",
  },
  student500_review: {
    url: student500Checklist,
    role: "guidance",
    en: "Check the official document list for your provider and circumstances. Review outstanding fields, source changes and working drafts before relying on the package.",
    zh: "按院校和个人情况核对官方材料清单，检查缺失字段、材料变化及草稿。",
  },
  student500_package: {
    url: immiAccountAttachmentsUrl,
    role: "guidance",
    en: "Download and extract the preparation package. Check the live form, copy responses and attach the required individual files in ImmiAccount.",
    zh: "请下载并解压资料包。在 ImmiAccount 中核对实际表格、填写答复并逐个上传所需材料。",
  },
};

/** Accept an unambiguous overall band, including the saved component-score format. */
export function parseIeltsOverall(value?: string): number | null {
  const text = value?.trim() ?? "";
  const plain = /^(?:[0-8](?:\.[05])?|9(?:\.0)?)$/.exec(text);
  const labelled = [
    ...text.matchAll(
      /(?:^|[·;,\n])\s*(?:overall|总分)\s*[:：]?\s*([0-8](?:\.[05])?|9(?:\.0)?)(?=\s*(?:[·;,\n]|$))/gi
    ),
  ];
  if (plain) return Number(plain[0]);
  return labelled.length === 1 ? Number(labelled[0][1]) : null;
}

/** Compare the stated score to the public standard-route reference only. */
export function compareStandardIelts(
  details: {
    englishTest?: string;
    englishScore?: string;
    englishDate?: string;
  },
  applicationDate: string | null,
  parameters = baselineParameters
) {
  if (
    !applicationDate ||
    applicationDate > parameters.englishCheckedThrough ||
    !details.englishDate ||
    details.englishDate < "2025-08-07" ||
    details.englishDate > applicationDate ||
    !/^IELTS(?: Academic| General Training)?$/i.test(
      details.englishTest?.trim() ?? ""
    )
  ) {
    return null;
  }
  const value = parseIeltsOverall(details.englishScore);
  if (value === null) {
    return null;
  }
  const earliest = new Date(`${applicationDate}T00:00:00Z`);
  earliest.setUTCFullYear(earliest.getUTCFullYear() - 2);
  return {
    score: value,
    withinTwoYears: details.englishDate >= earliest.toISOString().slice(0, 10),
  };
}
