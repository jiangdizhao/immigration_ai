"use client";

import { Check, ChevronDown, Heart, Plus } from "lucide-react";
import { type ReactNode, useId, useState } from "react";
import { cn } from "@/lib/utils";

export const courseRowLinkClass =
  "inline-flex min-h-7 items-center text-xs font-medium text-blue-800 hover:underline disabled:cursor-not-allowed disabled:opacity-50";

type CourseRowFact = {
  icon: typeof ChevronDown;
  label: string;
  value: string;
};

export function CourseResultRow({
  testId,
  provider,
  course,
  subtitle,
  badge,
  facts,
  locale,
  shortlisted,
  compared,
  onShortlist,
  onCompare,
  preparation,
  children,
}: {
  testId: string;
  provider: string;
  course: string;
  subtitle?: string | null;
  badge: string;
  facts: readonly CourseRowFact[];
  locale: string;
  shortlisted: boolean;
  compared: boolean;
  onShortlist: () => void;
  onCompare: () => void;
  preparation?: ReactNode;
  children: ReactNode;
}) {
  const detailsId = useId();
  const [expanded, setExpanded] = useState(false);
  const zh = locale.startsWith("zh");
  const actionClass =
    "inline-flex min-h-7 min-w-0 items-center justify-center gap-1 rounded-md border px-1.5 py-0.5 text-xs font-medium leading-tight focus-visible:outline-2 focus-visible:outline-blue-600";

  return (
    <article
      className="@container/course rounded-xl border border-slate-200 bg-white shadow-sm"
      data-testid={testId}
    >
      <div
        className="grid min-w-0 grid-cols-[minmax(0,1fr)_5.75rem] items-start gap-x-2 gap-y-2 p-2.5 @[19rem]/course:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)_5.75rem] @[29rem]/course:gap-x-3 @[29rem]/course:p-3"
        data-testid="course-result-row"
      >
        <div className="min-w-0" data-testid="course-result-identity">
          <h4 className="break-words text-sm font-semibold leading-tight text-slate-950">
            {provider}
          </h4>
          <p className="mt-0.5 break-words text-xs font-medium leading-snug text-slate-700">
            {course}
          </p>
          {subtitle ? (
            <p className="mt-0.5 break-words text-xs leading-snug text-slate-500">
              {subtitle}
            </p>
          ) : null}
          <span className="mt-1 inline-block rounded-full bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium leading-tight text-blue-800">
            {badge}
          </span>
          {preparation ? <div className="mt-0.5">{preparation}</div> : null}
        </div>
        <dl
          className="col-span-2 row-start-2 grid min-w-0 grid-cols-2 gap-x-2 gap-y-0.5 border-t border-slate-100 pt-2 text-xs leading-4 text-slate-700 @[19rem]/course:col-span-1 @[19rem]/course:col-start-2 @[19rem]/course:row-start-1 @[19rem]/course:grid-cols-1 @[19rem]/course:border-t-0 @[19rem]/course:border-l @[19rem]/course:pt-0 @[19rem]/course:pl-2"
          data-testid="course-result-facts"
        >
          {facts.map(({ icon: Icon, label, value }) => (
            <div className="flex min-w-0 items-start gap-1" key={label}>
              <dt className="flex shrink-0 items-center gap-1 text-slate-600">
                <Icon aria-hidden="true" className="size-3.5 shrink-0" />
                {label}
              </dt>
              <dd className="line-clamp-2 min-w-0 break-words">{value}</dd>
            </div>
          ))}
        </dl>
        <div
          className="col-start-2 row-start-1 grid min-w-0 gap-1 @[19rem]/course:col-start-3"
          data-testid="course-result-actions"
        >
          <button
            aria-controls={detailsId}
            aria-expanded={expanded}
            className={cn(
              actionClass,
              "border-blue-300 bg-blue-50 font-semibold text-blue-800 hover:bg-blue-100"
            )}
            onClick={() => setExpanded((open) => !open)}
            type="button"
          >
            {zh ? "课程详情" : "Course details"}
            <ChevronDown
              aria-hidden="true"
              className={cn("size-3 shrink-0", expanded && "rotate-180")}
            />
          </button>
          <button
            aria-pressed={shortlisted}
            className={cn(
              actionClass,
              "border-slate-200 text-slate-700 hover:bg-slate-50",
              shortlisted && "border-blue-300 bg-blue-50 text-blue-800"
            )}
            onClick={onShortlist}
            type="button"
          >
            <Heart
              aria-hidden="true"
              className={cn("size-3 shrink-0", shortlisted && "fill-current")}
            />
            {shortlisted
              ? zh
                ? "已收藏"
                : "Shortlisted"
              : zh
                ? "收藏"
                : "Shortlist"}
          </button>
          <button
            aria-pressed={compared}
            className={cn(
              actionClass,
              "border-slate-200 text-slate-700 hover:bg-slate-50",
              compared && "border-blue-300 bg-blue-50 text-blue-800"
            )}
            onClick={onCompare}
            type="button"
          >
            {compared ? (
              <Check aria-hidden="true" className="size-3 shrink-0" />
            ) : (
              <Plus aria-hidden="true" className="size-3 shrink-0" />
            )}
            {compared
              ? zh
                ? "已比较"
                : "Comparing"
              : zh
                ? "加入对比"
                : "Compare"}
          </button>
        </div>
      </div>
      <div
        className="space-y-2 border-t border-slate-200 bg-slate-50/70 p-3"
        hidden={!expanded}
        id={detailsId}
      >
        {children}
      </div>
    </article>
  );
}
