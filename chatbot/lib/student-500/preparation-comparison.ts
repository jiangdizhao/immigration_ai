import type { Student500Context } from "./contracts";
import {
  type FundingContribution,
  preparationDetailGaps,
  type Student500PreparationDetails,
  student500FundsComparison,
} from "./preparation-details";
import { baselineParameters } from "./requirement-parameters";
import { compareStandardIelts } from "./workspace-requirements";

const providers = {
  self: ["Applicant", "申请人"],
  parent: ["Parent", "父母"],
  partner: ["Partner", "伴侣"],
  other_person: ["Other person", "其他个人"],
  institution: ["Institution", "机构"],
  unknown: ["Contributor unknown", "出资人待确认"],
} satisfies Record<FundingContribution["provider"], [string, string]>;
const sources = {
  salary: ["salary", "工资"],
  business: ["business funds", "经营所得"],
  savings: ["savings", "储蓄"],
  scholarship: ["scholarship", "奖学金"],
  loan: ["loan", "贷款"],
  other: ["other source", "其他来源"],
  unknown: ["source unknown", "来源待确认"],
} satisfies Record<FundingContribution["sources"][number], [string, string]>;
const accounts = {
  applicant: ["applicant-held account", "申请人账户"],
  contributor: ["contributor-held account", "出资人账户"],
  joint: ["joint account", "联名账户"],
  other: ["third-party account", "第三方账户"],
  unknown: ["account holder unknown", "账户持有人待确认"],
} satisfies Record<FundingContribution["accountHolder"], [string, string]>;
const access = {
  available: ["access reported available", "已申报可使用"],
  conditional: [
    "conditional access; confirm transfer/access arrangements",
    "有条件可用，待确认转账或使用安排",
  ],
  unknown: ["access unknown", "资金可用性待确认"],
} satisfies Record<FundingContribution["access"], [string, string]>;

export const preparationDeclarations = {
  coeStatus: {
    step: "student500_study",
    title: ["CoE or study evidence", "CoE 或学习证明"],
  },
  englishEvidence: {
    step: "student500_english",
    title: ["English evidence", "英语证明"],
  },
  financialEvidence: {
    step: "student500_finance",
    title: ["Financial evidence", "资金证明"],
  },
  oshcEvidence: {
    step: "student500_other",
    title: ["Health cover evidence", "医疗保险证明"],
  },
} as const;

const cents = (amount: string) => Math.round(Number(amount) * 100);

export function student500PreparationComparison(
  details: Student500PreparationDetails,
  context: Pick<
    Student500Context,
    "asOfDate" | "dependants" | keyof typeof preparationDeclarations
  >,
  parameters = baselineParameters
) {
  const contributions = details.fundingContributions ?? [];
  const comparison = student500FundsComparison(
    details,
    context.dependants,
    context.asOfDate,
    parameters
  );
  const referenceDate = context.asOfDate;
  const stayDays = details.stayDays
    ? Math.min(Number(details.stayDays), 365)
    : null;
  const reportedTotal =
    details.availableFunds && details.fundsCurrency
      ? { amount: details.availableFunds, currency: details.fundsCurrency }
      : null;
  const matchingContributions = reportedTotal
    ? contributions.filter(
        ({ amount, currency }) => amount && currency === reportedTotal.currency
      )
    : [];
  const itemizedDifference =
    reportedTotal && matchingContributions.length
      ? (cents(reportedTotal.amount) -
          matchingContributions.reduce(
            (sum, { amount }) => sum + cents(amount),
            0
          )) /
        100
      : null;
  const declarations = Object.entries(preparationDeclarations).map(
    ([name, item]) => ({
      ...item,
      state: context[name as keyof typeof preparationDeclarations],
    })
  );
  return {
    comparison,
    reportedTotal,
    standardIelts: parameters.standardIelts,
    itemizedDifference,
    contributions,
    referenceDate,
    stayDays,
    referenceIsLaterThanSourceCheck: Boolean(
      referenceDate && referenceDate > parameters.fundsCheckedThrough
    ),
    english: compareStandardIelts(details, referenceDate, parameters),
    coverSpansCourse:
      details.healthCoverStart &&
      details.healthCoverEnd &&
      details.courseStart &&
      details.courseEnd
        ? details.healthCoverStart <= details.courseStart &&
          details.healthCoverEnd >= details.courseEnd
        : null,
    declarations,
    detailGaps: preparationDetailGaps(details),
    fundingNarrative: details.fundingSource,
    fundingPath: details.fundingPath,
    annualIncomeAud: details.fundingAnnualIncomeAud,
  };
}

type PreparationComparison = ReturnType<typeof student500PreparationComparison>;

export function fundingPreparationLines(
  preparation: PreparationComparison,
  zh = false
) {
  const {
    reportedTotal,
    comparison,
    contributions,
    fundingNarrative,
    referenceDate,
    fundingPath,
    annualIncomeAud,
    itemizedDifference,
    stayDays,
  } = preparation;
  const language = zh ? 1 : 0;
  const cap = (value: string, limit: number) =>
    value.length > limit ? `${value.slice(0, limit).trimEnd()}…` : value;
  const format = (number: number) => number.toFixed(2);
  const lines = [
    reportedTotal
      ? zh
        ? `自报总额 ${reportedTotal.currency} ${reportedTotal.amount}（包含各笔资金，不另加）。`
        : `Applicant-reported aggregate: ${reportedTotal.currency} ${reportedTotal.amount} (includes its contributions).`
      : zh
        ? "未填可比较的资金总额和币种。"
        : "No aggregate with a currency is recorded.",
    comparison
      ? zh
        ? `参考日期 ${referenceDate}，按 ${stayDays} 天核对：资金参考 AUD ${format(comparison.target)}，自报总额差额 AUD ${format(comparison.difference)}。金额比较不代表签证审查结果。`
        : `Standard funds preparation comparison as of ${referenceDate} (${stayDays} days): AUD ${format(comparison.target)} reference; reported aggregate minus reference AUD ${format(comparison.difference)}. This does not establish legal sufficiency.`
      : zh
        ? "目前没有可比较的澳元参考结果。不同币种分别记录。"
        : "No applicable AUD comparison is available. Keep other currencies separate.",
    itemizedDifference !== null && itemizedDifference !== 0
      ? zh
        ? `同币种逐笔记录与总额相差 ${reportedTotal?.currency} ${format(itemizedDifference)}，请按已填说明及证据核对。`
        : `Reported aggregate less same-currency itemized rows: ${reportedTotal?.currency} ${format(itemizedDifference)}. Reconcile with the saved narrative and evidence.`
      : "",
    fundingPath === "annual_income"
      ? zh
        ? `亲属个人年收入路径，自报澳元年收入 ${annualIncomeAud || "待补充"}。`
        : `Personal annual-income route. Reported eligible relative's income in AUD: ${annualIncomeAud || "unrecorded"}.`
      : "",
    fundingNarrative
      ? `${zh ? "已保存资金说明" : "Saved funding narrative"}: ${cap(fundingNarrative, 310)}`
      : "",
    ...contributions.map((row) => {
      const amount =
        row.amount && row.currency
          ? `${row.currency} ${row.amount}`
          : !row.amount && !row.currency
            ? zh
              ? "金额及币种待补充"
              : "amount and currency unknown"
            : `${row.currency || (zh ? "币种待补充" : "currency unknown")} ${row.amount || (zh ? "金额待补充" : "amount unknown")}`;
      return [
        providers[row.provider][language],
        [...new Set(row.sources)]
          .map((source) => sources[source][language])
          .join(", ") || sources.unknown[language],
        amount,
        accounts[row.accountHolder][language],
        access[row.access][language],
        row.notes
          ? `${zh ? "已保存备注" : "Saved note"}: ${cap(row.notes, 120)}`
          : "",
      ]
        .filter(Boolean)
        .join(" · ");
    }),
  ];
  return lines.filter(Boolean);
}

export function financeContextFundingLines(
  preparation: PreparationComparison,
  expenses: Pick<Student500PreparationDetails, "tuitionDueAud" | "travelAud">
) {
  const [aggregate, ...funding] = fundingPreparationLines(preparation);
  const format = new Intl.NumberFormat("en-AU", { maximumFractionDigits: 2 });
  const expense = (amount?: string) =>
    amount ? `AUD ${format.format(cents(amount) / 100)}` : "not recorded";
  const subtotals = {
    available: new Map<string, number>(),
    conditional: new Map<string, number>(),
  };
  for (const { access, amount, currency } of preparation.contributions) {
    if (!amount || !currency || access === "unknown") continue;
    const totals = subtotals[access];
    totals.set(currency, (totals.get(currency) ?? 0) + cents(amount));
  }
  const byCurrency = (totals: Map<string, number>) =>
    Array.from(
      totals,
      ([currency, amount]) => `${currency} ${format.format(amount / 100)}`
    ).join(", ");
  const available = byCurrency(subtotals.available);
  const conditional = byCurrency(subtotals.conditional);
  return [
    aggregate,
    `Saved customer-reported expenses: applicable tuition due after evidenced payments ${expense(expenses.tuitionDueAud)}; estimated travel expenses ${expense(expenses.travelAud)}.`,
    ...(available
      ? [
          `Reportedly accessible funding (subtotal of recorded contribution amounts): ${available}.`,
        ]
      : []),
    ...(conditional
      ? [
          `Conditional funding (subtotal of recorded contribution amounts): ${conditional}.`,
        ]
      : []),
    ...funding,
  ];
}

export function recordedTestAndCoverLines(
  preparation: PreparationComparison,
  zh = false
) {
  return [
    preparation.english
      ? zh
        ? `已填雅思总分 ${preparation.english.score}，标准路径参考为 ${preparation.standardIelts.toFixed(1)}。考试日期${preparation.english.withinTwoYears ? "在" : "不在"}计划递交日期前两年内。`
        : `Reported IELTS ${preparation.english.score}; standard-route reference ${preparation.standardIelts.toFixed(1)}. Test date ${preparation.english.withinTwoYears ? "within" : "outside"} two years before the recorded reference date.`
      : "",
    preparation.coverSpansCourse !== null
      ? preparation.coverSpansCourse
        ? zh
          ? "保险日期覆盖所填课程；另核对完整停留期及随行人员。"
          : "Recorded cover spans the course dates. Check the entire stay and people covered."
        : zh
          ? "保险日期未覆盖全部课程；请核对日期或适用例外。"
          : "Recorded cover does not span the entire course. Check the dates or applicable exception."
      : "",
  ].filter(Boolean);
}

export function evidenceDeclarationLine(
  declaration: PreparationComparison["declarations"][number],
  zh = false
) {
  const { title, state } = declaration;
  return `${title[zh ? 1 : 0]}: ${
    state === "reported_held"
      ? zh
        ? "已申报持有"
        : "reported held"
      : state === "reported_not_held"
        ? zh
          ? "尚未持有，请准备适用的证明。"
          : "reported not held. Prepare applicable evidence."
        : zh
          ? "请确认目前是否持有。"
          : "Confirm whether you currently hold it."
  }`;
}

export function recordedRequirementLines(
  preparation: PreparationComparison,
  zh = false
) {
  return [
    ...(preparation.referenceDate
      ? [
          `${zh ? "记录的参考日期" : "Recorded reference date"}: ${preparation.referenceDate}`,
        ]
      : []),
    ...preparation.declarations.map((entry) =>
      evidenceDeclarationLine(entry, zh)
    ),
    ...recordedTestAndCoverLines(preparation, zh),
  ];
}

export function preparationSourceNotes(reasons: readonly string[], zh = false) {
  const legalGap =
    reasons.includes("as_of_date_outside_declared_coverage") ||
    reasons.includes("legal_source_not_verified");
  return [
    legalGap
      ? zh
        ? "部分要求在所填参考日期的适用性尚未核实。请在递交前核对官方依据。"
        : "Some legal requirements have not been verified for the recorded reference date. Check current applicability before lodging."
      : "",
    reasons.includes("official_checklist_unavailable")
      ? zh
        ? "尚未核实院校对应的官方材料清单。请用内政部工具核对。"
        : "The provider-specific official document checklist has not been verified. Check the Home Affairs tool."
      : "",
  ].filter(Boolean);
}
