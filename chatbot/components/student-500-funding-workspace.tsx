"use client";

import {
  type FundingContribution,
  type Student500PreparationDetails,
  fundingAccessOptions,
  fundingAccountHolders,
  fundingProviders,
  fundingSources,
} from "@/lib/student-500/preparation-details";

const labels: Record<string, [string, string]> = {
  self: ["Applicant", "申请人"],
  parent: ["Parent", "父母"],
  partner: ["Spouse or partner", "配偶或伴侣"],
  other_person: ["Other person", "其他个人"],
  institution: ["Institution", "机构"],
  unknown: ["Not yet known", "待确认"],
  salary: ["Salary or wages", "工资"],
  business: ["Business or self-employment", "经营或自雇"],
  savings: ["Savings or accumulated assets", "存款或累积资产"],
  scholarship: ["Scholarship", "奖学金"],
  loan: ["Loan", "贷款"],
  other: ["Other", "其他"],
  applicant: ["Applicant", "申请人"],
  contributor: ["Funding provider", "资助人"],
  joint: ["Joint account", "联名账户"],
  available: ["Available to the applicant", "申请人可支配"],
  conditional: ["Conditional or pending transfer", "有条件或待转账"],
  funds: ["Available funds", "可用资金"],
  annual_income: ["Parent or partner annual income", "父母或伴侣年收入"],
  unsure: ["Decide after checking the requirements", "核对要求后再决定"],
};

const inputClass =
  "w-full rounded border border-slate-300 bg-white p-1.5 text-sm";

export function Student500FundingWorkspace({
  draft,
  onChange,
  zh,
  disabled,
}: {
  draft: Student500PreparationDetails;
  onChange: (details: Student500PreparationDetails) => void;
  zh: boolean;
  disabled: boolean;
}) {
  const items = draft.fundingContributions ?? [];
  const text = (en: string, chinese: string) => (zh ? chinese : en);
  const pick = (value: string) => labels[value]?.[zh ? 1 : 0] ?? value;
  const selectedSources = new Set(items.flatMap(({ sources }) => sources));
  const sponsorUsed = items.some(
    ({ provider }) => provider !== "unknown" && provider !== "self"
  );
  const needsAccount = items.some(
    ({ accountHolder, access, currency }) =>
      accountHolder === "unknown" || access !== "available" || !currency
  );
  function update(id: string, patch: Partial<FundingContribution>) {
    onChange({
      ...draft,
      fundingContributions: items.map((item) =>
        item.id === id ? { ...item, ...patch } : item
      ),
    });
  }
  return (
    <section
      className="space-y-3 border-y border-slate-200 py-3 text-sm"
      data-testid="student500-funding-arrangements"
    >
      <h4 className="font-semibold">
        {text("Funding arrangements", "资金安排")}
      </h4>
      <label className="block">
        {text("Evidence route to prepare", "拟准备的证明路径")}
        <select
          className={inputClass}
          disabled={disabled}
          onChange={(event) =>
            onChange({
              ...draft,
              fundingPath: event.target
                .value as Student500PreparationDetails["fundingPath"],
            })
          }
          aria-label={text("Evidence route to prepare", "拟准备的证明路径")}
          value={draft.fundingPath ?? "unsure"}
        >
          {["unsure", "funds", "annual_income"].map((item) => (
            <option key={item} value={item}>
              {pick(item)}
            </option>
          ))}
        </select>
      </label>
      {draft.fundingPath === "annual_income" ? (
        <div className="space-y-2">
          <p>
            {text(
              "Check official government evidence of a parent’s, spouse’s or de facto partner’s personal income. The reference is AUD 87,856 without secondary applicants or AUD 102,500 with them. The documents and stated income must meet the 12-month rules.",
              "请核对父母、配偶或事实伴侣的政府个人收入证明。没有副申请人时参考 87,856 澳元，有副申请人时参考 102,500 澳元。证明签发及收入期间须符合 12 个月规则。"
            )}
          </p>
          <label className="block">
            {text(
              "Reported personal annual income (AUD)",
              "自报个人年收入（澳元）"
            )}
            <input
              className={inputClass}
              disabled={disabled}
              inputMode="decimal"
              onChange={(event) =>
                onChange({
                  ...draft,
                  fundingAnnualIncomeAud: event.target.value,
                })
              }
              value={draft.fundingAnnualIncomeAud ?? ""}
            />
          </label>
        </div>
      ) : null}
      <p>
        {text(
          "List contributors separately. Record who provides the money, who holds it and how you can access it.",
          "分别记录每项资金的提供者、账户持有人和资金支配方式。"
        )}
      </p>
      {items.map((item, index) => (
        <fieldset
          className="space-y-2 rounded border border-slate-200 p-2"
          disabled={disabled}
          key={item.id}
        >
          <legend className="px-1 font-medium">
            {text("Funding contribution", "资金来源")} {index + 1}
          </legend>
          <label className="block">
            {text("Funding provider", "资金提供者")}
            <select
              className={inputClass}
              onChange={(event) =>
                update(item.id, {
                  provider: event.target
                    .value as FundingContribution["provider"],
                })
              }
              aria-label={text("Funding provider", "资金提供者")}
              value={item.provider}
            >
              {fundingProviders.map((value) => (
                <option key={value} value={value}>
                  {pick(value)}
                </option>
              ))}
            </select>
          </label>
          <div>
            <p>{text("Source of this money", "资金取得方式")}</p>
            <div className="grid grid-cols-2 gap-1">
              {fundingSources.map((value) => (
                <label className="flex items-start gap-1" key={value}>
                  <input
                    checked={item.sources.includes(value)}
                    className="mt-1"
                    onChange={(event) =>
                      update(item.id, {
                        sources: event.target.checked
                          ? [
                              ...item.sources.filter(
                                (source) =>
                                  source !== "unknown" && value !== "unknown"
                              ),
                              value,
                            ]
                          : item.sources.filter((source) => source !== value),
                      })
                    }
                    type="checkbox"
                  />
                  {pick(value)}
                </label>
              ))}
            </div>
          </div>
          <label className="block">
            {text("Account holder", "账户持有人")}
            <select
              className={inputClass}
              onChange={(event) =>
                update(item.id, {
                  accountHolder: event.target
                    .value as FundingContribution["accountHolder"],
                })
              }
              aria-label={text("Account holder", "账户持有人")}
              value={item.accountHolder}
            >
              {fundingAccountHolders.map((value) => (
                <option key={value} value={value}>
                  {pick(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            {text("Financial institution", "金融机构")}
            <input
              className={inputClass}
              maxLength={240}
              onChange={(event) =>
                update(item.id, { institution: event.target.value })
              }
              value={item.institution}
            />
          </label>
          <div className="grid grid-cols-2 gap-2">
            <label>
              {text("Amount", "金额")}
              <input
                className={inputClass}
                inputMode="decimal"
                onChange={(event) =>
                  update(item.id, { amount: event.target.value })
                }
                value={item.amount}
              />
            </label>
            <label>
              {text("Currency", "币种")}
              <input
                className={inputClass}
                maxLength={3}
                onChange={(event) =>
                  update(item.id, {
                    currency: event.target.value.toUpperCase(),
                  })
                }
                value={item.currency}
              />
            </label>
          </div>
          <label className="block">
            {text("Access to funds", "资金可支配性")}
            <select
              className={inputClass}
              onChange={(event) =>
                update(item.id, {
                  access: event.target.value as FundingContribution["access"],
                })
              }
              aria-label={text("Access to funds", "资金可支配性")}
              value={item.access}
            >
              {fundingAccessOptions.map((value) => (
                <option key={value} value={value}>
                  {pick(value)}
                </option>
              ))}
            </select>
          </label>
          <label className="block">
            {text("Support, transfers or conditions", "资助、转账或使用条件")}
            <textarea
              className={inputClass}
              maxLength={500}
              onChange={(event) =>
                update(item.id, { notes: event.target.value })
              }
              value={item.notes}
            />
          </label>
          <button
            className="text-blue-800 underline"
            onClick={() =>
              onChange({
                ...draft,
                fundingContributions: items.filter(({ id }) => id !== item.id),
              })
            }
            type="button"
          >
            {text("Remove contribution", "移除此项")}
          </button>
        </fieldset>
      ))}
      {items.length < 6 ? (
        <button
          className="rounded border px-2 py-1 font-medium text-blue-900"
          disabled={disabled}
          onClick={() =>
            onChange({
              ...draft,
              fundingContributions: [
                ...items,
                {
                  id: crypto.randomUUID(),
                  provider: "unknown",
                  sources: [],
                  accountHolder: "unknown",
                  institution: "",
                  amount: "",
                  currency: "",
                  access: "unknown",
                  notes: "",
                },
              ],
            })
          }
          type="button"
        >
          {text("Add funding contribution", "添加资金来源")}
        </button>
      ) : null}
      <div
        className="space-y-2 rounded bg-slate-50 p-2"
        data-testid="student500-funding-guidance"
      >
        <p className="font-medium">
          {text("Supporting material to consider", "可准备的支持材料")}
        </p>
        {items.length === 0 ? (
          <p>
            {text(
              "Add your funding arrangements to see suggestions for your sources.",
              "填写资金安排后可查看针对性材料建议。"
            )}
          </p>
        ) : null}
        {selectedSources.has("salary") ? (
          <p data-testid="student500-funding-salary">
            {text(
              "Salary: consider payslips, employment or income records, tax evidence and bank entries that show income and savings.",
              "工资：可准备工资单、工作或收入证明、税务材料，以及反映工资入账和储蓄过程的银行记录。"
            )}
          </p>
        ) : null}
        {selectedSources.has("business") ? (
          <p data-testid="student500-funding-business">
            {text(
              "Business or self-employment: consider registration, trading records, tax or profit records and evidence of how income became personally available to fund the study. Establish the amount you can draw from the business.",
              "经营或自雇：可准备登记、经营、税务或利润材料，并说明经营收入如何转为个人可用于留学的资金。请明确个人可动用的金额。"
            )}
          </p>
        ) : null}
        {selectedSources.has("savings") ? (
          <p>
            {text(
              "Savings: consider transaction records showing how funds accumulated and whether they can be accessed when needed.",
              "存款：可准备反映资金积累过程和实际可支配性的账户记录。"
            )}
          </p>
        ) : null}
        {selectedSources.has("scholarship") || selectedSources.has("loan") ? (
          <p>
            {text(
              "Scholarship or loan: record the award or loan terms, disbursement schedule and any conditions.",
              "奖学金或贷款：记录资助或贷款条件、放款时间和限制。"
            )}
          </p>
        ) : null}
        {sponsorUsed ? (
          <p>
            {text(
              "Third-party funding: consider evidence of the relationship, support arrangement and any transfer or account access.",
              "他人资助：可提供关系、资助安排及转账或账户使用权证明。"
            )}
          </p>
        ) : null}
        {needsAccount ? (
          <p className="text-amber-950">
            {text(
              "Clarify the account holder, currency and actual access before comparing funds.",
              "比较资金前，请确认账户持有人、币种及实际支配权限。"
            )}
          </p>
        ) : null}
      </div>
    </section>
  );
}
