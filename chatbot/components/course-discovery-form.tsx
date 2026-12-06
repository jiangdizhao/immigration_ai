"use client";

import { Search } from "lucide-react";
import { type FormEvent, useState } from "react";

export function CourseDiscoveryForm({
  locale,
  busy,
  onSearch,
}: {
  locale: string;
  busy: boolean;
  onSearch: (question: string) => void;
}) {
  const zh = locale.startsWith("zh");
  const [criteria, setCriteria] = useState("");
  const [region, setRegion] = useState("");
  const [qualification, setQualification] = useState("");
  const [subject, setSubject] = useState("");
  const [budget, setBudget] = useState("");
  const [budgetBasis, setBudgetBasis] = useState("annual");

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!criteria.trim() || busy) {
      return;
    }
    const details = [
      criteria.trim(),
      region.trim() &&
        (zh ? `地区：${region.trim()}` : `Region ${region.trim()}`),
      qualification &&
        (zh ? `学历：${qualification}` : `Qualification ${qualification}`),
      subject.trim() &&
        (zh
          ? `专业方向：${subject.trim()}`
          : `Subject or specialisation ${subject.trim()}`),
      budget.trim() &&
        (zh
          ? `国际学生预算：${budget.trim()} 澳元${budgetBasis === "annual" ? "每年" : "全课程"}`
          : `International tuition budget AUD ${budget.trim()} ${budgetBasis === "annual" ? "per year" : "for the whole programme"}`),
    ].filter(Boolean);
    onSearch(details.join("\n"));
  }

  const inputClass =
    "min-h-9 w-full rounded-md border border-slate-300 bg-white px-2 text-sm";
  return (
    <form
      className="space-y-2 rounded-xl border border-blue-100 bg-blue-50/40 p-3"
      data-testid="course-discovery-form"
      onSubmit={submit}
    >
      <label className="grid gap-1 text-sm font-semibold text-slate-900">
        {zh ? "智能学校与课程搜索" : "Search for schools and courses"}
        <input
          className={inputClass}
          data-testid="course-discovery-query"
          maxLength={1600}
          onChange={(event) => setCriteria(event.target.value)}
          placeholder={
            zh
              ? "例如：新南威尔士州的人工智能硕士"
              : "For example, AI master’s programmes in NSW"
          }
          required
          value={criteria}
        />
      </label>
      <details>
        <summary className="min-h-8 cursor-pointer pt-1 text-xs font-semibold text-blue-950">
          {zh ? "添加或调整研究条件" : "Refine or expand research criteria"}
        </summary>
        <div className="grid gap-2 sm:grid-cols-2">
          <label className="grid gap-1 text-xs">
            {zh ? "地区或校区" : "Region or campus"}
            <input
              className={inputClass}
              maxLength={100}
              onChange={(event) => setRegion(event.target.value)}
              value={region}
            />
          </label>
          <label className="grid gap-1 text-xs">
            {zh ? "学历层级" : "Qualification"}
            <select
              className={inputClass}
              onChange={(event) => setQualification(event.target.value)}
              value={qualification}
            >
              <option value="">{zh ? "不限" : "Any"}</option>
              <option value="Master’s">{zh ? "硕士" : "Master’s"}</option>
              <option value="Bachelor’s">{zh ? "学士" : "Bachelor’s"}</option>
              <option value="Graduate diploma">
                {zh ? "研究生文凭" : "Graduate diploma"}
              </option>
            </select>
          </label>
          <label className="grid gap-1 text-xs">
            {zh ? "学科或专业方向" : "Subject or specialisation"}
            <input
              className={inputClass}
              maxLength={120}
              onChange={(event) => setSubject(event.target.value)}
              value={subject}
            />
          </label>
          <label className="grid gap-1 text-xs">
            {zh
              ? "国际学生学费预算（澳元）"
              : "International tuition budget (AUD)"}
            <input
              className={inputClass}
              max="99999999"
              min="1"
              onChange={(event) => setBudget(event.target.value)}
              type="number"
              value={budget}
            />
          </label>
          <label className="grid gap-1 text-xs">
            {zh ? "预算周期" : "Budget basis"}
            <select
              className={inputClass}
              onChange={(event) => setBudgetBasis(event.target.value)}
              value={budgetBasis}
            >
              <option value="annual">{zh ? "每年" : "Annual tuition"}</option>
              <option value="total">
                {zh ? "全课程" : "Total programme tuition"}
              </option>
            </select>
          </label>
        </div>
      </details>
      <div className="flex flex-wrap items-center gap-2">
        <button
          className="inline-flex min-h-9 items-center gap-2 rounded-lg bg-blue-700 px-3 text-xs font-semibold text-white disabled:opacity-50"
          data-testid="course-discovery-submit"
          disabled={busy || !criteria.trim()}
          type="submit"
        >
          <Search aria-hidden="true" className="size-4" />
          {busy
            ? zh
              ? "正在研究…"
              : "Researching…"
            : zh
              ? "开始课程研究"
              : "Research courses"}
        </button>
        <span className="text-xs text-slate-600">
          {zh ? "仅填写公开课程条件。" : "Use public course criteria only."}
        </span>
      </div>
    </form>
  );
}
