"use client";

import { useEffect, useState } from "react";
import type { Student500WorkspaceStep } from "@/lib/projects/stage-keys";
import type {
  Finding,
  PreparationCheck,
} from "@/lib/student-500/optimization-contracts";
import { materials } from "@/lib/student-500/requirement-materials";
import baseline from "@/lib/student-500/requirements-baseline.json";

export function notifySavedStep(
  projectId: string,
  applicationId: string,
  step: string
) {
  const endpoint = `/api/projects/${projectId}/student-500-applications/${applicationId}`;
  void fetch(`${endpoint}/check?step=${step}`, {
    method: "POST",
    cache: "no-store",
  })
    .catch(() => undefined)
    .finally(() =>
      window.dispatchEvent(
        new CustomEvent("student500-preparation-checked", { detail: endpoint })
      )
    );
}

export function usePreparationCheck(
  endpoint: string | null,
  step: string,
  revision: string
) {
  const [result, setResult] = useState<{
    key: string;
    check: PreparationCheck;
  } | null>(null);
  const [failed, setFailed] = useState(false);
  const key = JSON.stringify([endpoint, step, revision]);
  useEffect(() => {
    if (!endpoint) {
      return;
    }
    let request: AbortController | null = null;
    function load() {
      request?.abort();
      const controller = new AbortController();
      request = controller;
      setFailed(false);
      fetch(`${endpoint}/check?step=${step}`, {
        cache: "no-store",
        signal: controller.signal,
      })
        .then(async (r) => {
          if (!r.ok) {
            throw new Error("unavailable");
          }
          const { check } = await r.json();
          if (!controller.signal.aborted) {
            setResult({ key, check });
          }
        })
        .catch(() => {
          if (!controller.signal.aborted) {
            setResult(null);
            setFailed(true);
          }
        });
    }
    function onSaved(event: Event) {
      if ((event as CustomEvent).detail === endpoint) {
        load();
      }
    }
    window.addEventListener("student500-preparation-checked", onSaved);
    load();
    window.addEventListener("focus", load);
    return () => {
      request?.abort();
      window.removeEventListener("focus", load);
      window.removeEventListener("student500-preparation-checked", onSaved);
    };
  }, [endpoint, step, key]);
  return { check: result?.key === key ? result.check : null, failed };
}
const principal: Record<string, [string, string, string, string]> = {
  identity: [
    "Passport",
    "护照",
    "Issued by your passport authority; identifies the applicant.",
    "由护照签发机关签发，用于核对申请人身份。",
  ],
  family: [
    "Relationship evidence",
    "家庭关系证明",
    "Obtain relevant certificates from the issuing authority to support recorded relationships.",
    "向签发机关取得相关证明，用于核对所填家庭关系。",
  ],
  course: [
    "Confirmation of Enrolment (CoE)",
    "入学确认书（CoE）",
    "The education provider issues the CoE; compare the course and dates.",
    "由教育机构签发，用于核对课程及日期。",
  ],
  test: [
    "English test report",
    "英语考试成绩单",
    "Obtain the report from the test provider; it records the test and result.",
    "由考试机构出具，用于核对考试及成绩。",
  ],
  exemption: [
    "Exemption evidence",
    "豁免证明",
    "Use the official decision or supporting record for the claimed exemption.",
    "提供正式决定或支持所述豁免的记录。",
  ],
  funds: [
    "Financial evidence",
    "资金证明",
    "Bank, loan or scholarship records can support the reported funding source.",
    "银行、贷款或奖学金记录可支持所填资金来源。",
  ],
  income: [
    "Government income record",
    "政府收入证明",
    "The relevant government income document supports the selected income route.",
    "相关政府收入文件用于支持所选收入路径。",
  ],
  cover: [
    "OSHC policy",
    "海外学生健康保险（OSHC）保单",
    "The insurer issues the policy; check the covered people and dates.",
    "由保险公司出具，请核对投保人员及日期。",
  ],
};
const fieldNames: Record<string, [string, string]> = {
  passportNumber: ["Passport number", "护照号码"],
  passportExpiry: ["Passport expiry", "护照到期日"],
  passport_number: ["Passport number", "护照号码"],
  passport_name: ["Passport name", "护照姓名"],
  passport_expiry: ["Passport expiry", "护照到期日"],
  provider: ["Education provider", "教育机构"],
  course: ["Course", "课程"],
  courseCricos: ["CRICOS code", "CRICOS 编号"],
  coe_provider: ["Education provider", "教育机构"],
  coe_course: ["Course", "课程"],
  course_cricos: ["CRICOS code", "CRICOS 编号"],
  courseStart: ["Course start", "开课日期"],
  courseEnd: ["Course end", "结束日期"],
  course_start: ["Course start", "开课日期"],
  course_end: ["Course end", "结束日期"],
  coe_reference: ["CoE reference", "CoE 编号"],
  englishScore: ["Overall score", "总分"],
  englishDate: ["Test date", "考试日期"],
  english_overall: ["Overall score", "总分"],
  english_date: ["Test date", "考试日期"],
  english_test: ["Test type", "考试类型"],
  english_listening: ["Listening", "听力"],
  english_reading: ["Reading", "阅读"],
  english_writing: ["Writing", "写作"],
  english_speaking: ["Speaking", "口语"],
  education_record: ["Education record", "学历记录"],
  education_institution: ["Previous institution", "以往就读机构"],
  qualification: ["Qualification", "学历"],
  education_period: ["Study period", "学习期间"],
  major: ["Field of study", "专业"],
  employment_record: ["Employment record", "工作经历记录"],
  employer: ["Employer", "雇主"],
  employment_role: ["Role", "工作岗位"],
  employment_period: ["Employment period", "工作期间"],
  applicationCircumstances: ["Application circumstances", "申请情况"],
  educationHistory: ["Education history", "教育经历"],
  employmentHistory: ["Employment history", "工作经历"],
  health: ["Health information", "健康信息"],
  character: ["Character information", "品行信息"],
  personalChecklistReference: ["Personal checklist reference", "个人清单参考"],
  englishRoute: ["English pathway", "英语证明路径"],
  available_funds: ["Reported funds", "所报资金"],
  availableFunds: ["Reported funds", "所报资金"],
  applicationDate: ["Planned application date", "计划递交日期"],
  travelAud: ["Travel expenses", "预计旅费"],
  stayDays: ["Stay duration", "拟停留天数"],
  fundsCurrency: ["Currency", "币种"],
  fundingSource: ["Funding source", "资金来源"],
  fundingPath: ["Funding pathway", "资金路径"],
  useStandardFundsBasis: ["Standard funds basis", "标准资金计算依据"],
  dependants: ["Accompanying family", "随行家庭成员"],
  englishTest: ["Test type", "考试类型"],
  tuitionDueAud: ["Outstanding tuition", "应付学费"],
  family_relationship: ["Relationship", "家庭关系"],
  sponsor_relationship: ["Sponsor relationship", "资助人关系"],
  oshc_policy: ["Policy", "保单"],
  oshc_provider: ["Insurer", "保险公司"],
};
function nameForField(key: string | undefined, zh: boolean) {
  return key
    ? (fieldNames[key]?.[zh ? 1 : 0] ??
        (zh ? "相关资料" : "Relevant information"))
    : zh
      ? "相关资料"
      : "Relevant information";
}
export function preparationFindingText(f: Finding, zh: boolean) {
  if (!zh) {
    if (f.id.startsWith("document_conflict_"))
      return `Saved ${nameForField(f.fields[0], false).toLowerCase()} differs from the supported document. Compare it with the original and correct or confirm it.`;
    if (f.id === "public_sources")
      return "Some official requirements have not been verified as current. Review the applicable sources before lodgement.";
    const short: Record<string, string> = {
      english_pathway: "Confirm whether you will use a test or an exemption.",
      english_rule_pending:
        "English requirements need verification; check the official source.",
      funding_pathway: "Select a funding pathway.",
      funds_rule_pending:
        "Funding requirements need verification; check the official source.",
      document_funds_access: "Confirm access to funds and provide evidence.",
      document_cover_stay:
        "Confirm cover for the full stay and everyone included.",
    };
    return short[f.id] ?? `${f.basis} ${f.action}`;
  }
  if (
    ["finance_details", "english_details", "funds_comparison_inputs"].includes(
      f.id
    ) &&
    f.fields.length
  )
    return `请填写或确认：${f.fields.map((field) => nameForField(field, true)).join("、")}。`;
  if (f.id.startsWith("document_conflict_"))
    return `已保存的${nameForField(f.fields[0], true)}与文件中识别的信息不一致。请对照原件更正或确认。`;
  const text: Record<string, string> = {
    course_dates: "结束日期早于开课日期。请对照 CoE 核对两个日期。",
    cover_dates: "所填保险日期未覆盖课程。请核对保单和计划停留期。",
    english_pathway:
      "已提供考试成绩，但英语证明路径尚未确认。请选择使用考试成绩还是豁免。",
    english_standard_reference:
      "成绩或考试日期未达到所选标准路径参考。请核对日期、成绩及适用路径。",
    english_rule_pending:
      "适用的英语要求尚未核实为当前版本。请等待官方来源核验，或查看适用的官方规则。",
    english_comparison_unavailable:
      "目前无法按标准参考比较成绩。请确认考试类型、总分、考试日期、计划递交日期和适用路径。",
    exemption_basis:
      "豁免依据或支持文件尚待确认。请核对正式决定和对应文件版本。",
    funds_reference:
      "所报资金低于所选标准路径参考。请核对金额、证据及适用路径。",
    funding_rows: "所报总额与逐笔金额不同。请核对金额及其证明。",
    funding_pathway: "请选择资金路径或年度收入路径。",
    funds_rule_pending:
      "资金参考尚未核实为当前版本。请等待官方来源核验或查看适用规则。",
    document_funds_access: "请确认出资人能否使用所报资金，并提供相应证明。",
    document_cover_stay: "请确认保险覆盖完整拟停留期及所有相关人员。",
    gs_review: "请核对当前 GS 回答及待补充信息。",
    personal_checklist:
      "尚未确认个人官方清单。请核对 ImmiAccount 中的实际清单并记录参考。",
    public_sources: "相关官方要求尚待核实。请在递交前查看适用的官方来源。",
    identity_details: "请填写护照资料。",
    education_history: "请填写学历、机构及学习日期。",
    employment_history: "请填写工作经历或确认没有工作经历。",
    applicant_background: "请说明申请人的个人情况。",
    study_objective: "请填写学习目标。",
    study_details: "请填写院校、课程及日期。",
    english_details: "请填写适用的英语证明资料。",
    finance_details: "请填写预算、资金及币种。",
    finance_income_evidence: "请填写收入路径及符合要求的出资人。",
    funding_clarification: "请说明资金来源及使用权限。",
    health_cover: "请填写健康保险安排或适用例外。",
  };
  if (text[f.id]) return text[f.id];
  if (f.id.startsWith("document_"))
    return f.classification === "missing"
      ? "待上传所需材料，或记录适用的替代证明。"
      : "请将已保存资料与对应原件核对，并确认该材料适用。";
  if (f.id.startsWith("gs_limit_"))
    return "某项回答超过字数限制，请修改并保存。";
  if (f.id.startsWith("gs_answer_"))
    return "请填写该问题的回答，或如实说明没有其他信息。";
  return f.classification === "issue"
    ? "发现资料不一致，请核对并更正。"
    : f.classification === "missing"
      ? "请补充此步骤所需资料。"
      : "请核对相关资料和适用情况。";
}
const kindLabel = {
  information: ["Information to enter", "需要填写的信息"],
  ordinary: ["Required evidence", "所需证明"],
  conditional: [
    "Conditional evidence or alternative",
    "视情况需要的证明或替代材料",
  ],
  support: ["Optional supporting material", "可选支持材料"],
  output: ["System-generated output", "系统生成的资料"],
} as const;
function applicabilityLabel(value: string | undefined, zh: boolean) {
  return value === "applicable"
    ? zh
      ? "适用于已填情况"
      : "Applies to recorded circumstances"
    : value === "not_applicable"
      ? zh
        ? "已填情况不适用"
        : "Not applicable to recorded circumstances"
      : zh
        ? "尚需确认是否适用"
        : "Applicability needs confirmation";
}
function positiveText(
  p: import("@/lib/student-500/optimization-contracts").PositivePreparationCheck,
  check: PreparationCheck,
  zh: boolean
) {
  const name = nameForField(p.field, zh);
  if (p.kind === "evidence_provided")
    return zh
      ? `已关联相关文件${p.documentName ? `：${p.documentName}` : ""}。`
      : `Relevant file linked${p.documentName ? `: ${p.documentName}` : ""}.`;
  if (p.kind === "supported_field")
    return zh
      ? `文件中已识别并核对${name}${p.value ? `：${p.value}` : ""}。`
      : `Source-supported ${name.toLowerCase()} identified${p.value ? `: ${p.value}` : ""}.`;
  if (p.kind === "consistent_field")
    return zh
      ? `${name}与已保存资料一致${p.value ? `：${p.value}` : ""}。`
      : `${name} matches saved information${p.value ? `: ${p.value}` : ""}.`;
  if (p.kind === "confirmed_information") {
    if (p.field === "englishRoute")
      return zh
        ? "已由申请人选择使用考试成绩路径。"
        : "The applicant selected the test-result pathway.";
    if (p.field === "personalChecklistReference")
      return zh
        ? "已保存申请人提供的个人清单参考；仍需核对实际清单。"
        : "The applicant's checklist reference was saved; the actual list still needs checking.";
    return zh
      ? `已保存申请人填写的${name}。`
      : `${name} was saved from the applicant's information.`;
  }
  if (p.field === "coverCourseDates")
    return zh
      ? "已比较所填保险和课程日期，保险日期覆盖课程；完整停留期仍须核对。"
      : "The saved cover dates span the saved course dates; the full stay still needs review.";
  if (p.field === "gsWords" || p.field === "gsExtraWords")
    return zh
      ? `已检查已保存回答的字数，按已审阅的每题 ${p.value} 词参考比较。`
      : `The saved response word count was compared with the reviewed ${p.value}-word reference per question.`;
  if (p.field === "englishScore")
    return zh
      ? `已将所填总分 ${p.value} 与标准路径参考分 ${check.parameters.standardIelts} 比较，并核对所填考试日期；实际适用路径另行确认。`
      : `Saved overall score ${p.value} and test date were compared with the standard-route reference of ${check.parameters.standardIelts}; pathway applicability remains separate.`;
  return zh
    ? `所填资金与参考金额的差额：澳元 ${p.value}。`
    : `Saved funds compared with reference: difference AUD ${p.value}.`;
}

export function StepCheckResult({
  check,
  failed,
  step,
  zh,
  onSelect,
  mode = "summary",
  onOpenFiles,
}: {
  check: PreparationCheck | null;
  failed: boolean;
  step: Student500WorkspaceStep;
  zh: boolean;
  onSelect?: (step: Student500WorkspaceStep) => void;
  mode?: "requirements" | "summary";
  onOpenFiles?: () => void;
}) {
  if (!check) {
    if (mode === "requirements")
      return (
        <section
          className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm"
          data-testid="student500-requirements-list"
        >
          <h4 className="font-semibold">
            {zh ? "需要提供什么" : "What you need to provide"}
          </h4>
          <p className="text-xs">
            {zh
              ? "以下为已审阅的基础要求；当前适用性暂不可用。"
              : "These are reviewed baseline requirements; current applicability is unavailable."}
          </p>
          {baseline.requirements
            .filter((r) => r.step === step)
            .map((r) => {
              const material = materials[r.id];
              const label = principal[r.id];
              return (
                <div className="rounded-md bg-slate-50 p-2" key={r.id}>
                  <p className="font-medium">
                    {label ? label[zh ? 1 : 0] : zh ? r.title : material[0]}
                  </p>
                  <p className="text-xs">
                    {kindLabel[material[2]][zh ? 1 : 0]} ·{" "}
                    {zh
                      ? "尚需确认是否适用"
                      : "Applicability needs confirmation"}
                  </p>
                  <p className="text-xs">
                    {label
                      ? label[zh ? 3 : 2]
                      : zh
                        ? r.information
                        : material[1]}
                  </p>
                  {material[3] && onOpenFiles && (
                    <button
                      className="text-xs text-blue-800 underline"
                      onClick={onOpenFiles}
                      type="button"
                    >
                      {zh ? "查看项目文件" : "Open Project files"}
                    </button>
                  )}
                </div>
              );
            })}
        </section>
      );
    return (
      <p role="status">
        {failed
          ? zh
            ? "检查暂不可用，请稍后重试。"
            : "Check unavailable; please try again."
          : zh
            ? "正在核对当前版本…"
            : "Checking the current version…"}
      </p>
    );
  }
  const review = ["student500_review", "student500_package"].includes(step);
  const definitions = baseline.requirements.filter((r) => r.step === step);
  const findings = check.findings.filter((f) => review || f.step === step);
  const positives = (check.positiveChecks ?? []).filter(
    (p) =>
      (review || p.step === step) &&
      p.kind !== "evidence_provided" &&
      (!["supported_field", "consistent_field"].includes(p.kind) ||
        !materials[p.requirementId]?.[3] ||
        materials[p.requirementId]?.[2] === "support")
  );
  const pendingSources = [
    ...new Set(definitions.flatMap((r) => r.sources)),
  ].filter((id) => check.topicStates[id] !== "checked");
  const goTo = (f: Finding) => {
    if (f.step !== step) {
      onSelect?.(f.step);
      return;
    }
    const field = f.fields[0];
    if (field === "applicationDate" || field === "dependants") {
      onSelect?.("student500_planning");
      return;
    }
    const element = field
      ? document.querySelector<HTMLElement>(
          `[data-testid="student500-field-${field}"], [data-guidance-control="student500-${field}"]`
        )
      : null;
    element?.scrollIntoView({ behavior: "smooth", block: "center" });
    element?.focus();
  };
  const manageFiles = () => {
    const details = document.querySelector<HTMLDetailsElement>(
      '[data-testid="student500-document-management"]'
    );
    if (details) {
      details.open = true;
      details.scrollIntoView({ behavior: "smooth", block: "start" });
    } else onOpenFiles?.();
  };
  if (mode === "requirements")
    return (
      <section
        className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm"
        data-testid="student500-requirements-list"
      >
        <h4 className="font-semibold">
          {zh ? "需要提供什么" : "What you need to provide"}
        </h4>
        {definitions.map((r) => {
          const material = materials[r.id];
          const label = principal[r.id];
          const applicable = check.requirements.find(
            (v) => v.id === r.id
          )?.applicability;
          const linked = check.evidence.filter(
            (e) =>
              e.requirementIds?.includes(r.id) &&
              e.authorization.startsWith("available:") &&
              !e.authorization.endsWith(":no-ai-grant")
          );
          const pending = check.evidence.some(
            (e) =>
              material[3] &&
              e.category === material[3] &&
              !e.requirementIds?.includes(r.id) &&
              e.uploadState === "scanning"
          );
          const unclassified = check.evidence.filter(
            (e) =>
              material[3] &&
              e.category === material[3] &&
              !e.requirementIds?.length &&
              e.authorization.startsWith("available")
          );
          const unavailable = check.evidence.some(
            (e) =>
              material[3] &&
              e.category === material[3] &&
              (!e.requirementIds?.length || e.requirementIds.includes(r.id)) &&
              e.authorization === "unavailable" &&
              e.uploadState !== "scanning"
          );
          const withoutAiGrant = check.evidence.some(
            (e) =>
              material[3] &&
              e.category === material[3] &&
              (!e.requirementIds?.length || e.requirementIds.includes(r.id)) &&
              e.authorization.startsWith("available:") &&
              e.authorization.endsWith(":no-ai-grant")
          );
          const relevantPositive = (check.positiveChecks ?? []).filter(
            (p) => p.requirementId === r.id
          );
          const relevantIssues = check.findings.filter((f) => {
            const fields: Record<string, string[]> = {
              identity: ["currentName", "passportNumber", "passportExpiry"],
              course: [
                "provider",
                "course",
                "courseCricos",
                "courseStart",
                "courseEnd",
              ],
              test: ["englishTest", "englishScore", "englishDate"],
              funds: ["availableFunds", "tuitionDueAud"],
              cover: ["healthCoverStart", "healthCoverEnd"],
            };
            return (
              f.classification === "issue" &&
              f.fields.some((field) => fields[r.id]?.includes(field))
            );
          });
          const unknownReason: Record<string, [string, string]> = {
            current_visa: [
              "Confirm where the application will be lodged.",
              "请确认计划在境内还是境外递交。",
            ],
            family: [
              "Confirm whether family members are included.",
              "请确认是否包含家庭成员。",
            ],
            minors: [
              "Confirm the applicant's age group.",
              "请确认申请人的年龄组。",
            ],
            funds: ["Select the funding pathway.", "请选择资金路径。"],
            income: ["Select the funding pathway.", "请选择资金路径。"],
            gs_extra: [
              "Confirm prior Student visas and where you will apply.",
              "请确认曾持学生签证及计划递交地点。",
            ],
          };
          const content = (
            <div
              className="space-y-1 rounded-md bg-slate-50 p-2"
              data-testid={`student500-requirement-${r.id}`}
            >
              <p className="font-medium">
                {label ? label[zh ? 1 : 0] : zh ? r.title : material[0]}
              </p>
              <p className="text-xs">
                {kindLabel[material[2]][zh ? 1 : 0]} ·{" "}
                {applicabilityLabel(applicable, zh)}
              </p>
              <details className="text-xs text-slate-600">
                <summary className="cursor-pointer">
                  {zh ? "要求详情" : "Requirement details"}
                </summary>
                <p>
                  {label ? label[zh ? 3 : 2] : zh ? r.information : material[1]}
                </p>
              </details>
              {applicable === "unknown" && unknownReason[r.id] && (
                <p className="text-xs text-amber-900">
                  {unknownReason[r.id][zh ? 1 : 0]}
                </p>
              )}
              {material[3] && material[2] !== "support" && (
                <>
                  <p className="text-xs font-medium">
                    <span aria-hidden="true">
                      {linked.length ? "✓ " : "○ "}
                    </span>
                    {applicable === "not_applicable"
                      ? zh
                        ? "不适用"
                        : "Not required"
                      : linked.length
                        ? zh
                          ? "已上传"
                          : "Uploaded"
                        : pending
                          ? zh
                            ? "处理中"
                            : "Processing"
                          : withoutAiGrant
                            ? zh
                              ? "同类文件已关联；未授权 AI 核对"
                              : "File linked; AI checking not authorized"
                            : unclassified.length
                              ? zh
                                ? "同类文件已关联；请确认是否相关"
                                : "File linked; confirm relevance"
                              : unavailable
                                ? zh
                                  ? "文件不可用；请检查访问权限"
                                  : "File unavailable; check access"
                                : zh
                                  ? "尚未上传相关文件"
                                  : "No relevant file uploaded"}
                  </p>
                  {linked.map((e) => {
                    const values = relevantPositive.filter(
                      (p) =>
                        p.kind === "supported_field" &&
                        p.value &&
                        p.versionId === e.versionId
                    );
                    return (
                      <div key={e.versionId}>
                        <p className="truncate text-xs text-slate-600">
                          {e.displayName ?? (zh ? "已关联文件" : "Linked file")}
                        </p>
                        {values.length > 0 && (
                          <dl
                            className="grid grid-cols-2 gap-x-3 gap-y-0.5 rounded bg-white px-2 py-1 text-xs"
                            aria-label={
                              zh ? "识别的信息" : "Extracted information"
                            }
                          >
                            {values.map((p) => (
                              <div
                                className="flex flex-wrap gap-x-1"
                                key={p.id}
                              >
                                <dt className="text-slate-600">
                                  {nameForField(p.field, zh)}:
                                </dt>
                                <dd className="font-medium">{p.value}</dd>
                              </div>
                            ))}
                          </dl>
                        )}
                      </div>
                    );
                  })}
                  <p className="text-xs">
                    <span className="font-medium">
                      {zh ? "核对：" : "Check: "}
                    </span>
                    {applicable === "not_applicable"
                      ? zh
                        ? "无需核对"
                        : "Not required"
                      : relevantIssues.length
                        ? zh
                          ? "⚠ 资料不一致，请核对"
                          : "⚠ Information differs; review it"
                        : relevantPositive.some(
                              (p) => p.kind === "consistent_field"
                            )
                          ? zh
                            ? "✓ 已比较保存资料"
                            : "✓ Saved details compared"
                          : linked.length
                            ? zh
                              ? "待比较保存资料"
                              : "Saved details not yet compared"
                            : zh
                              ? "等待相关材料"
                              : "Awaiting relevant evidence"}
                  </p>
                  {relevantPositive.some(
                    (p) => p.kind === "consistent_field"
                  ) && (
                    <p className="text-xs text-slate-600">
                      {zh ? "一致：" : "Matched: "}
                      {relevantPositive
                        .filter((p) => p.kind === "consistent_field")
                        .map((p) => nameForField(p.field, zh))
                        .join(zh ? "、" : ", ")}
                    </p>
                  )}
                  <button
                    className="text-xs font-medium text-blue-800 underline"
                    onClick={manageFiles}
                    type="button"
                  >
                    {linked.length
                      ? zh
                        ? "管理文件"
                        : "Manage files"
                      : zh
                        ? "上传或关联文件"
                        : "Upload or link file"}
                  </button>
                </>
              )}
            </div>
          );
          return applicable === "not_applicable" ||
            material[2] === "support" ||
            (applicable === "unknown" &&
              ["exemption", "income"].includes(r.id)) ? (
            <details key={r.id}>
              <summary className="text-xs">
                {label ? label[zh ? 1 : 0] : zh ? r.title : material[0]} ·{" "}
                {material[2] === "support"
                  ? kindLabel.support[zh ? 1 : 0]
                  : applicabilityLabel(applicable, zh)}
              </summary>
              {content}
            </details>
          ) : (
            <div key={r.id}>{content}</div>
          );
        })}
      </section>
    );
  return (
    <section
      className="space-y-2 rounded-lg border border-slate-200 p-3 text-sm"
      data-testid="student500-check-summary"
    >
      <h4 className="font-semibold">
        {zh ? "本次准备检查" : "Current preparation check"}
      </h4>
      {positives.length > 0 && (
        <details className="text-xs">
          <summary className="cursor-pointer font-medium">
            {zh
              ? `已完成的检查（${positives.length}）`
              : `Completed checks (${positives.length})`}
          </summary>
          <ul className="list-disc pl-4">
            {positives.map((p) => (
              <li key={p.id}>{positiveText(p, check, zh)}</li>
            ))}
          </ul>
        </details>
      )}
      {(["issue", "missing", "review"] as const).map((kind) => {
        const items = findings.filter(
          (f) =>
            f.classification === kind &&
            !(
              kind === "issue" &&
              f.id ===
                findings.find(
                  (v) => v.classification === "issue" && v.step === step
                )?.id
            )
        );
        if (!items.length) return null;
        return (
          <div key={kind}>
            <p className="font-medium">
              {kind === "issue"
                ? zh
                  ? "需修改的问题"
                  : "Problems to correct"
                : kind === "missing"
                  ? zh
                    ? "仍需提供"
                    : "Still needed"
                  : zh
                    ? "需要进一步确认"
                    : "Further confirmation"}
            </p>
            <ul className="list-disc pl-4">
              {items.map((f) => (
                <li key={f.id}>
                  <button
                    className="text-left underline"
                    onClick={() => goTo(f)}
                    type="button"
                  >
                    {preparationFindingText(f, zh)}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        );
      })}
      {pendingSources.length > 0 && (
        <p className="text-xs text-amber-900">
          {zh
            ? "部分官方要求待核实；查看来源详情。"
            : "Some official requirements need verification; see source details."}
        </p>
      )}
      <details className="text-xs">
        <summary className="cursor-pointer">
          {zh ? "来源及检查详情" : "Sources and check details"}
        </summary>
        <p>
          {zh ? "已审阅的基线日期" : "Reviewed baseline date"}:{" "}
          {baseline.reviewedOn} · {zh ? "本次检查" : "This check"}:{" "}
          {check.checkedAt}
        </p>
        <p>
          {zh ? "保存版本" : "Saved revisions"}: {check.applicationRevision}/
          {check.detailsRevision} · {check.ruleVersion}
        </p>
        {step === "student500_english" &&
          check.topicStates.S11 === "checked" && (
            <p>
              {zh ? "标准路径雅思参考总分" : "Standard-path IELTS reference"}:{" "}
              {check.parameters.standardIelts} ·{" "}
              {zh ? "来源核验至" : "Source checked through"}:{" "}
              {check.parameters.englishCheckedThrough}
            </p>
          )}
        {step === "student500_finance" &&
          check.topicStates.S12 === "checked" && (
            <p>
              {zh
                ? "申请人年度生活费参考（澳元）"
                : "Annual applicant living-cost reference (AUD)"}
              : {check.parameters.studentAnnualAud} ·{" "}
              {zh ? "来源核验至" : "Source checked through"}:{" "}
              {check.parameters.fundsCheckedThrough}
            </p>
          )}
        {definitions
          .flatMap((r) => r.sources)
          .filter((v, i, a) => a.indexOf(v) === i)
          .map((id) => (
            <p key={id}>
              <a
                className="underline"
                href={baseline.sources[id as keyof typeof baseline.sources].url}
                rel="noreferrer"
                target="_blank"
              >
                {baseline.sources[id as keyof typeof baseline.sources].title}
              </a>{" "}
              ·{" "}
              {check.topicStates[id] === "checked"
                ? zh
                  ? "已刷新并核对适用版本"
                  : "Refreshed and applicable version checked"
                : zh
                  ? "当前适用要求尚待核实"
                  : "Current applicability needs verification"}
            </p>
          ))}
      </details>
    </section>
  );
}

export function StepIssueNotice({
  endpoint,
  step,
  ready,
  epoch,
  zh = false,
}: {
  endpoint: string | null;
  step: string | undefined;
  ready: boolean;
  epoch: number | string;
  zh?: boolean;
}) {
  const [notice, setNotice] = useState<{
    scope: string;
    issue: Finding;
  } | null>(null);
  const scope = JSON.stringify([endpoint, step]);
  useEffect(() => {
    if (!ready || !endpoint || !step) {
      return;
    }
    let active = true;
    fetch(`${endpoint}/check?step=${step}&notice=1`, {
      method: "POST",
      cache: "no-store",
    })
      .then(async (r) => {
        if (!r.ok) {
          return;
        }
        const { issue } = await r.json();
        if (active) {
          setNotice(issue ? { scope, issue } : null);
        }
      })
      .catch(() => {});
    return () => {
      active = false;
    };
  }, [scope, ready, endpoint, step, epoch]);
  return ready && notice?.scope === scope ? (
    <p className="rounded bg-amber-50 p-2 text-sm" role="status">
      {preparationFindingText(notice.issue, zh)}
    </p>
  ) : null;
}
