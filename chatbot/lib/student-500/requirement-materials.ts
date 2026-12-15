/** Reviewed baseline groupings. Categories express relevance only; the check
 * does not infer evidentiary sufficiency from a file's category or filename. */
export const materials: Record<
  string,
  [
    string,
    string,
    "information" | "ordinary" | "conditional" | "support" | "output",
    string?,
  ]
> = {
  route: [
    "Lodgement circumstances",
    "Record location, planned date and principal course.",
    "information",
  ],
  current_visa: [
    "Current visa",
    "Confirm subclass, stream, holder status and onshore circumstances.",
    "conditional",
    "background",
  ],
  exceptions: [
    "Visa history and exceptions",
    "Record any relevant history and official decisions for individual review.",
    "conditional",
    "background",
  ],
  identity: [
    "Identity and contact",
    "Use the current passport and supporting name-change records where relevant.",
    "ordinary",
    "identity",
  ],
  family: [
    "Family relationships",
    "Record all family members and accompanying status. Check relationship evidence for the applicable route.",
    "conditional",
    "identity",
  ],
  minors: [
    "Under-18 arrangements",
    "Review parental identification, consent and applicable welfare arrangements.",
    "conditional",
    "identity",
  ],
  representative: [
    "Schooling and assistance",
    "Check schooling and authorized assistance where applicable.",
    "conditional",
  ],
  course: [
    "Courses and enrolment",
    "Compare each intended CRICOS course and its CoE or applicable alternative.",
    "ordinary",
    "study",
  ],
  special_course: [
    "Alternative study evidence",
    "Check any exchange, government sponsorship or research arrangements individually.",
    "conditional",
    "study",
  ],
  progression: [
    "Course change or research",
    "Check earlier and proposed courses and the specific basis for any exception.",
    "conditional",
    "study",
  ],
  education: [
    "Education history",
    "Record qualifications, institutions and periods of study.",
    "information",
  ],
  employment: [
    "Employment and gaps",
    "Record employment, self-employment, gaps or no work history.",
    "information",
  ],
  employment_support: [
    "Employment records",
    "Employment records may support relevant reported work.",
    "support",
    "background",
  ],
  english_route: [
    "English pathway",
    "Distinguish the visa pathway, the personal checklist and the institution’s admission requirements.",
    "information",
  ],
  test: [
    "English test result",
    "Check the applicable test, test date, delivery method and scores.",
    "conditional",
    "english",
  ],
  exemption: [
    "Exemption evidence",
    "Record the specific basis and exact supporting version. A possible exemption needs review.",
    "conditional",
    "english",
  ],
  budget: [
    "Funding and budget",
    "Record costs, funding sources, ownership and availability.",
    "information",
  ],
  funds: [
    "Funds route",
    "Review deposit, loan or scholarship evidence and access to funds.",
    "conditional",
    "finance",
  ],
  income: [
    "Annual income route",
    "Check the eligible relative and government income document for the relevant period.",
    "conditional",
    "finance",
  ],
  deductions: [
    "Special arrangements and payments",
    "Check special support and evidence of any tuition deductions.",
    "conditional",
    "finance",
  ],
  cover: [
    "Health cover",
    "Compare OSHC or an applicable exception with the planned stay and people covered.",
    "ordinary",
    "other",
  ],
  health: [
    "Health declarations",
    "Record declarations. Examination and referral documents depend on official requests.",
    "information",
  ],
  character: [
    "Character declarations",
    "Record applicable declarations and any case-specific police or court requests.",
    "information",
  ],
  gs_core: [
    "GS responses",
    "Prepare separate English responses to the four main questions.",
    "output",
  ],
  gs_extra: [
    "Additional visa history question",
    "Check prior Student visas and current onshore visa circumstances.",
    "conditional",
  ],
  gs_support: [
    "GS supporting evidence",
    "Reuse relevant academic, personal and employment evidence.",
    "support",
    "background",
  ],
  personal_list: [
    "Personal official checklist",
    "Check the actual ImmiAccount list and any subsequent requests.",
    "information",
  ],
  consistency: [
    "Consistency and translations",
    "Compare dates, facts, readable originals and corresponding translations.",
    "information",
  ],
  declarations: [
    "Applicant declarations",
    "Read and confirm the applicable declarations personally.",
    "information",
  ],
  scope: [
    "Export scope",
    "Confirm the saved versions and outstanding matters included in the package.",
    "information",
  ],
  package: [
    "Preparation package",
    "Download the summary, responses, evidence index and outstanding actions.",
    "output",
  ],
  handoff: [
    "Manual government handoff",
    "Attach individual supported files in ImmiAccount.",
    "information",
  ],
};

/** Examples from the reviewed groups, never a personal official checklist. */
export const materialExamples: Record<string, [string, string]> = {
  current_visa: [
    "Use your grant notice from ImmiAccount or email to check visa details.",
    "用 ImmiAccount 或邮件中的签证获批通知核对签证资料。",
  ],
  exceptions: [
    "For each reported event, check the decision letter from the issuing authority.",
    "就已申报的签证事件，核对签发机关的决定信。",
  ],
  identity: [
    "Use the photo page of your current passport. For a changed name, check the registry certificate.",
    "请提供现用护照资料页。曾更名的，请核对登记机关出具的更名证明。",
  ],
  family: [
    "Check birth or marriage certificates from the registry for declared relationships.",
    "用登记机关出具的出生证或结婚证核对家庭关系。",
  ],
  minors: [
    "Check parental consent and the welfare letter from your school or guardian.",
    "请核对监护人同意书和学校或监护人出具的照护安排。",
  ],
  education: [
    "List qualifications and dates. Your school can supply a transcript or completion certificate.",
    "填写学历和就读日期，可向学校索取成绩单或毕业证明。",
  ],
  employment_support: [
    "An employer reference, payslip or business record can support work dates.",
    "可用雇主证明、工资单或经营记录说明工作日期。",
  ],
  course: [
    "Check course and dates against each provider’s CoE or applicable alternative.",
    "用各院校签发的 CoE 或适用的替代材料核对课程和日期。",
  ],
  test: [
    "Use the score report from your test provider.",
    "请用考试机构出具的成绩单核对成绩。",
  ],
  funds: [
    "Use bank statements, loan terms or a scholarship letter to explain funding and access.",
    "用银行对账单、贷款合同或奖学金通知说明资金来源及使用权限。",
  ],
  income: [
    "Check the government income record for the relevant parent or partner.",
    "核对政府出具的父母或伴侣收入证明。",
  ],
  cover: [
    "Check dates and people on your insurer’s OSHC policy or document the exception.",
    "核对保险公司 OSHC 保单的日期和人员，或说明例外依据。",
  ],
};
export const materialQuestions: Record<string, [string, string]> = {
  current_visa: [
    "Where will you lodge the application?",
    "计划在澳洲境内还是境外递交？",
  ],
  exceptions: [
    "Any previous visa events to declare?",
    "有需要申报的过往签证事件吗？",
  ],
  family: ["Will any family members accompany you?", "有随行家属吗？"],
  minors: ["Is the applicant under 18?", "申请人未满18岁吗？"],
  representative: [
    "Is schooling or an authorized representative involved?",
    "是否涉及子女入学或委托代理？",
  ],
  special_course: [
    "Is this exchange, government sponsorship or research?",
    "是否属于交换、政府资助或研究项目？",
  ],
  progression: [
    "Are you changing course or research arrangements?",
    "是否变更课程或研究安排？",
  ],
  employment_support: [
    "Have you worked or been self-employed?",
    "有工作或自雇经历吗？",
  ],
  test: [
    "Will you use test results or an exemption?",
    "使用考试成绩还是豁免？",
  ],
  exemption: ["What is the basis for exemption?", "豁免依据是什么？"],
  funds: ["Which funding route will you use?", "打算采用哪种资金证明路径？"],
  income: [
    "Will you rely on a parent’s or partner’s income?",
    "会使用父母或伴侣的收入证明吗？",
  ],
  deductions: [
    "Are you claiming prepaid tuition or special support?",
    "是否涉及预付学费抵扣或特殊资助？",
  ],
  gs_extra: [
    "Confirm previous Student visas, application location and current visa.",
    "请确认曾持学生签证的情况、递交地点和当前签证。",
  ],
};
